import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_DIVISIONS,
  computeWorkspaceAnalytics,
  createDefaultWeeklySchedule,
  getDivisionById,
  getNextReadyPublicationQueueItem,
  getNextWeeklyOccurrence,
  isSlotInsideSundayRest,
  isTimeInsideSundayRest,
  migrateWeeklySchedule,
  validateChurchSourceInput,
} from './workspaceDivisions.ts';
import { createInitialShortsQueue } from './shortsFactory.ts';
import { createInitialSimulationState } from './simulation.ts';

describe('Workspace Divisions & Division Tools', () => {
  it('defines all 16 workspace divisions including Lantai 1, Lantai 2, and Lantai 3 workflow menus', () => {
    assert.equal(WORKSPACE_DIVISIONS.length, 16);
    assert.deepEqual(
      WORKSPACE_DIVISIONS.map((d) => d.label),
      [
        'Dashboard',
        'Performa & Tugas',
        'Kontrol Kantor 3D',
        'L1 · Daily Faith',
        'L2 · Stories 3D',
        'L3 · Bible Facts',
        'Channel YouTube',
        'AI Agent',
        'Guardian & Komunitas',
        'Bible Series',
        'Church Shorts',
        'Video Editor',
        'Produksi Konten',
        'Jadwal Publikasi',
        'Analitik & Laporan',
        'Pengaturan',
      ]
    );
    assert.equal(getDivisionById('performa-lantai').cameraZone, 'overview');
    assert.equal(getDivisionById('kontrol-3d').cameraZone, 'overview');
    assert.equal(getDivisionById('lantai-1').cameraZone, 'overview');
    assert.equal(getDivisionById('lantai-2').cameraZone, 'overview');
    assert.equal(getDivisionById('lantai-3').cameraZone, 'overview');
    assert.equal(getDivisionById('analitik-laporan').cameraZone, 'server');
    assert.equal(getDivisionById('video-editor').cameraZone, 'kode');
  });

  it('validates Church Shorts sermon source input accurately', () => {
    assert.equal(
      validateChurchSourceInput({ sermonTitle: 'X', transcript: 'terlalu pendek' }).ok,
      false
    );
    assert.equal(
      validateChurchSourceInput({
        sermonTitle: 'Khotbah Minggu: Pengharapan di Tengah Badai',
        transcript:
          'Hari ini kita merenungkan Mazmur 23 tentang Tuhan sebagai Gembala yang Baik yang menuntun langkah kita meski melewati lembah kekelaman.',
      }).ok,
      true
    );
  });

  it('builds 21 enabled weekly publication slots with fixed daily times for all three floors', () => {
    const schedule = createDefaultWeeklySchedule(createInitialShortsQueue());
    assert.equal(schedule.length, 21);

    for (const channelId of ['daily-faith-inspiration', 'bible-stories-3d', 'bible-facts-mysteries']) {
      assert.equal(schedule.filter((slot) => slot.channelId === channelId).length, 7);
      assert.ok(schedule.filter((slot) => slot.channelId === channelId).every((slot) => slot.enabled));
    }

    assert.ok(schedule.filter((slot) => slot.floorId === 'L1').every((slot) => slot.timeWib === '05:00' && slot.priorityDaily));
    assert.ok(schedule.filter((slot) => slot.floorId === 'L2').every((slot) => slot.timeWib === '17:00'));
    assert.ok(schedule.filter((slot) => slot.floorId === 'L3').every((slot) => slot.timeWib === '20:00'));

    const sundayL1 = schedule.find((slot) => slot.day === 'minggu' && slot.floorId === 'L1');
    assert.ok(sundayL1);
    assert.equal(sundayL1.sundayRestProtected, true);
    assert.equal(isTimeInsideSundayRest('09:30 WIB'), true);
    assert.equal(isTimeInsideSundayRest('14:59 WIB'), true);
    assert.equal(isTimeInsideSundayRest('15:00 WIB'), false);
    assert.equal(isTimeInsideSundayRest('17:00 WIB'), false);
    assert.equal(isSlotInsideSundayRest({ day: 'minggu', timeWib: '06:00' }), true);
    assert.equal(isSlotInsideSundayRest({ day: 'senin', timeWib: '09:00' }), false);
  });

  it('migrates the former seven-slot calendar into 21 slots and preserves each old day/channel choice', () => {
    const legacy = [
      { id: 'slot-senin', day: 'senin', channelId: 'daily-faith-inspiration', timeWib: '06:30 WIB', queueItemId: 'renungan-1' },
      { id: 'slot-selasa', day: 'selasa', channelId: 'bible-stories-3d', timeWib: '16:00 WIB', queueItemId: null },
      { id: 'slot-rabu', day: 'rabu', channelId: 'bible-facts-mysteries', timeWib: '19:00 WIB', queueItemId: 'facts-1' },
      { id: 'slot-kamis', day: 'kamis', channelId: 'daily-faith-inspiration', timeWib: '07:15 WIB', queueItemId: null },
      { id: 'slot-jumat', day: 'jumat', channelId: 'bible-stories-3d', timeWib: '16:30 WIB', queueItemId: null },
      { id: 'slot-sabtu', day: 'sabtu', channelId: 'bible-facts-mysteries', timeWib: '18:30 WIB', queueItemId: null },
      { id: 'slot-minggu', day: 'minggu', channelId: 'daily-faith-inspiration', timeWib: '17:00 WIB (setelah jeda 06:00–15:00)', queueItemId: null },
    ];
    const migrated = migrateWeeklySchedule(legacy);

    assert.equal(migrated.length, 21);
    assert.equal(migrated.find((slot) => slot.day === 'senin' && slot.floorId === 'L1')?.timeWib, '06:30');
    assert.equal(migrated.find((slot) => slot.day === 'senin' && slot.floorId === 'L1')?.queueItemId, 'renungan-1');
    assert.equal(migrated.find((slot) => slot.day === 'selasa' && slot.floorId === 'L2')?.timeWib, '16:00');
    assert.equal(migrated.find((slot) => slot.day === 'rabu' && slot.floorId === 'L3')?.queueItemId, 'facts-1');
    assert.equal(migrated.find((slot) => slot.day === 'selasa' && slot.floorId === 'L1')?.timeWib, '05:00');
    assert.ok(migrated.every((slot) => slot.enabled));
  });

  it('selects the oldest ready-and-Guardian-approved queue item for automatic scheduling', () => {
    const seeds = createInitialShortsQueue();
    const dailyFaithSeed = seeds.find((item) => item.channelId === 'daily-faith-inspiration');
    const storySeed = seeds.find((item) => item.channelId === 'bible-stories-3d');
    assert.ok(dailyFaithSeed);
    assert.ok(storySeed);
    const queue = [
      { ...dailyFaithSeed, id: 'daily-newer', stage: 'Siap Publikasi' as const, guardianStatus: 'LULUS' as const, updatedAt: '2026-12-30T10:00:00.000Z' },
      { ...dailyFaithSeed, id: 'daily-older', stage: 'Siap Publikasi' as const, guardianStatus: 'LULUS' as const, updatedAt: '2026-12-29T10:00:00.000Z' },
      { ...storySeed, id: 'story-ready', stage: 'Siap Publikasi' as const, guardianStatus: 'LULUS' as const },
      { ...dailyFaithSeed, id: 'daily-blocked', stage: 'Siap Publikasi' as const, guardianStatus: 'PERLU REVISI' as const, updatedAt: '2026-12-28T10:00:00.000Z' },
    ];
    assert.equal(getNextReadyPublicationQueueItem(queue, 'daily-faith-inspiration')?.id, 'daily-older');
    assert.equal(getNextReadyPublicationQueueItem(queue, 'bible-stories-3d')?.id, 'story-ready');
    assert.equal(getNextReadyPublicationQueueItem(queue, 'bible-facts-mysteries'), null);
  });

  it('calculates the next weekly occurrence in WIB, advancing a past same-day time by seven days', () => {
    const now = new Date('2026-12-30T00:00:00.000Z'); // Wednesday, 07:00 WIB
    const nextThursday = getNextWeeklyOccurrence('kamis', '05:00', now);
    assert.equal(nextThursday.toISOString(), '2026-12-30T22:00:00.000Z');
    const nextWednesday = getNextWeeklyOccurrence('rabu', '05:00', now);
    assert.equal(nextWednesday.toISOString(), '2027-01-05T22:00:00.000Z');
  });

  it('computes real-time analytics across all 3 YouTube channels and Guardian verdicts', () => {
    const queue = createInitialShortsQueue();
    queue[0] = { ...queue[0], stage: 'Siap Publikasi', guardianStatus: 'LULUS' };
    queue[1] = { ...queue[1], stage: 'Dalam Produksi', guardianStatus: 'PERLU REVISI' };

    const simState = createInitialSimulationState();
    const summary = computeWorkspaceAnalytics({ queue, simState, mediaItems: [] });

    assert.equal(summary.totalQueueItems, 3);
    assert.equal(summary.readyToPublishCount, 1);
    assert.equal(summary.guardianPassRatePercent, 50);
    assert.equal(summary.channels.length, 3);
    assert.equal(summary.channels[0].guardianPassedCount, 1);
    assert.equal(summary.channels[1].guardianBlockedCount, 1);
  });
});
