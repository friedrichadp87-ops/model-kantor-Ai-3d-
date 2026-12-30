import type { AgentId, OfficeSimulationState, OfficeZoneId } from './types';
import {
  YOUTUBE_CHANNELS,
  type ShortsChannelId,
  type ShortsDuration,
  type ShortsQueueItem,
} from './shortsFactory';
import type { GeneratedMediaItem } from './mediaStudio';

export type WorkspaceDivisionId =
  | 'dashboard'
  | 'performa-lantai'
  | 'kontrol-3d'
  | 'lantai-1'
  | 'lantai-2'
  | 'lantai-3'
  | 'channel-youtube'
  | 'ai-agent'
  | 'guardian-komunitas'
  | 'bible-series'
  | 'church-shorts'
  | 'video-editor'
  | 'produksi-konten'
  | 'jadwal-publikasi'
  | 'analitik-laporan'
  | 'pengaturan';

export interface WorkspaceDivisionConfig {
  id: WorkspaceDivisionId;
  label: string;
  divisionName: string;
  description: string;
  cameraZone: OfficeZoneId;
  leadAgents: AgentId[];
}

export const WORKSPACE_DIVISIONS: WorkspaceDivisionConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    divisionName: 'Pusat Komando 3D',
    description: 'Tampilan bersih penuh Menara Kantor AI 3D 3 lantai dengan 39 karyawan AI.',
    cameraZone: 'overview',
    leadAgents: ['ceo', 'bible-researcher', 'theological-guardian'],
  },
  {
    id: 'performa-lantai',
    label: 'Performa & Tugas',
    divisionName: 'Utilisasi & Penugasan 3 Lantai',
    description: 'Pantau utilisasi 39 karyawan AI dan tugaskan spesifik ke Lantai 1, Lantai 2, dan Lantai 3.',
    cameraZone: 'overview',
    leadAgents: ['ceo', 'scriptwriter', 'bible-researcher'],
  },
  {
    id: 'kontrol-3d',
    label: 'Kontrol Kantor 3D',
    divisionName: 'Kamera, Lantai & Simulasi 3D',
    description: 'Atur tampilan 3 lantai cutaway, sudut kamera, pencahayaan, kecepatan simulasi, dan aksi rutin tim.',
    cameraZone: 'overview',
    leadAgents: ['ceo', 'storyboard-artist', 'video-composer'],
  },
  {
    id: 'lantai-1',
    label: 'L1 · Daily Faith',
    divisionName: 'Alur Lantai 1 · Daily Faith & Inspiration',
    description: 'Alur kerja produksi akun YouTube Daily Faith & Inspiration beserta 13 agen Lantai 1.',
    cameraZone: 'overview',
    leadAgents: ['trend-researcher', 'scriptwriter', 'pastoral-checker'],
  },
  {
    id: 'lantai-2',
    label: 'L2 · Stories 3D',
    divisionName: 'Alur Lantai 2 · Bible Stories 3D',
    description: 'Alur kerja seri animasi akun YouTube Bible Stories 3D (Kejadian → Wahyu) beserta 13 agen Lantai 2.',
    cameraZone: 'overview',
    leadAgents: ['bible-researcher', 'storyboard-artist', 'video-composer'],
  },
  {
    id: 'lantai-3',
    label: 'L3 · Bible Facts',
    divisionName: 'Alur Lantai 3 · Bible Facts & Mysteries',
    description: 'Alur kerja dokumenter akun YouTube Bible Facts & Mysteries beserta 13 agen Lantai 3.',
    cameraZone: 'overview',
    leadAgents: ['bible-researcher', 'theological-guardian', 'video-editor'],
  },
  {
    id: 'channel-youtube',
    label: 'Channel YouTube',
    divisionName: 'Divisi Portofolio 3 Channel',
    description: 'Kelola antrean 3 channel YouTube Shorts dan gerbang publikasi Guardian.',
    cameraZone: 'riset',
    leadAgents: ['trend-researcher', 'bible-researcher'],
  },
  {
    id: 'ai-agent',
    label: 'AI Agent',
    divisionName: 'Divisi 13 Agen AI',
    description: 'Lihat nama, jabatan, dan tanggung jawab 13 karakter 3D agen AI serta tugaskan langsung.',
    cameraZone: 'overview',
    leadAgents: ['ceo', 'scriptwriter', 'storyboard-artist'],
  },
  {
    id: 'guardian-komunitas',
    label: 'Guardian & Komunitas',
    divisionName: 'Divisi Teologi & Pastoral',
    description: 'Audit Theological Guardian, Pastoral Checker, dan balasan doa pemirsa.',
    cameraZone: 'riset',
    leadAgents: ['theological-guardian', 'pastoral-checker', 'community-prayer'],
  },
  {
    id: 'bible-series',
    label: 'Bible Series',
    divisionName: 'Divisi Kanon 66 Kitab',
    description: 'Rencanakan seri Alkitab 66 kitab (1.189 pasal) dan verifikasi indo_tb.json lokal.',
    cameraZone: 'riset',
    leadAgents: ['bible-researcher', 'theological-guardian'],
  },
  {
    id: 'church-shorts',
    label: 'Church Shorts',
    divisionName: 'Divisi Klip Khotbah & Gereja',
    description: 'Ekstrak potongan Shorts vertikal 9:16 dari catatan khotbah atau warta gereja.',
    cameraZone: 'rapat',
    leadAgents: ['voice-artist', 'video-editor'],
  },
  {
    id: 'video-editor',
    label: 'Video Editor',
    divisionName: 'Divisi Visual & Video 9:16',
    description: 'Buat video 9:16/16:9, olah gambar AI, dan proyeksikan ke layar kantor 3D.',
    cameraZone: 'kode',
    leadAgents: ['video-editor', 'visual-curator', 'video-composer'],
  },
  {
    id: 'produksi-konten',
    label: 'Produksi Konten',
    divisionName: 'Divisi Naskah & Storyboard',
    description: 'Jalankan pipeline multi-agen 3D untuk naskah, storyboard 9:16, SEO, dan SRT.',
    cameraZone: 'kode',
    leadAgents: ['scriptwriter', 'storyboard-artist', 'theological-guardian'],
  },
  {
    id: 'jadwal-publikasi',
    label: 'Jadwal Publikasi',
    divisionName: 'Divisi Operasional WIB',
    description: 'Atur jadwal tayang mingguan 3 channel dengan jeda Istirahat Minggu 06:00–15:00 WIB.',
    cameraZone: 'server',
    leadAgents: ['seo-publisher', 'ceo'],
  },
  {
    id: 'analitik-laporan',
    label: 'Analitik & Laporan',
    divisionName: 'Divisi Data & Kualitas',
    description: 'Pantau metrik produksi per channel, kelulusan Guardian, dan ekspor laporan.',
    cameraZone: 'server',
    leadAgents: ['seo-publisher', 'theological-guardian'],
  },
  {
    id: 'pengaturan',
    label: 'Pengaturan',
    divisionName: 'Koneksi AI & Template',
    description: 'Sambungkan Ollama localhost, pantau koneksi Gemini API & ElevenLabs, serta atur template channel.',
    cameraZone: 'server',
    leadAgents: ['ceo', 'voice-artist', 'video-composer'],
  },
];

export function getDivisionById(id: WorkspaceDivisionId): WorkspaceDivisionConfig {
  return WORKSPACE_DIVISIONS.find((d) => d.id === id) ?? WORKSPACE_DIVISIONS[0];
}

export interface ChurchShortClipIdea {
  clipNumber: number;
  title: string;
  hook: string;
  highlightQuote: string;
  bibleReference: string;
  suggestedChannelId: ShortsChannelId;
  durationSeconds: ShortsDuration;
  visualDirection: string;
}

export function validateChurchSourceInput(input: {
  sermonTitle: string;
  transcript: string;
}): { ok: true } | { ok: false; error: string } {
  const sermonTitle = input.sermonTitle.trim();
  const transcript = input.transcript.trim();
  if (sermonTitle.length < 3 || sermonTitle.length > 140) {
    return { ok: false, error: 'Judul khotbah / ibadah harus 3–140 karakter.' };
  }
  if (transcript.length < 30 || transcript.length > 6000) {
    return {
      ok: false,
      error: 'Masukkan ringkasan atau transkrip khotbah minimal 30 karakter (maks. 6.000).',
    };
  }
  return { ok: true };
}

export type WeekdayKey = 'senin' | 'selasa' | 'rabu' | 'kamis' | 'jumat' | 'sabtu' | 'minggu';
export type PublicationFloorId = 'L1' | 'L2' | 'L3';
export type PublicationQueueMode = 'auto-next' | 'manual';

export interface PublicationDayConfig {
  key: WeekdayKey;
  label: string;
  jsDay: number;
}

export const PUBLICATION_DAYS: readonly PublicationDayConfig[] = [
  { key: 'senin', label: 'Senin', jsDay: 1 },
  { key: 'selasa', label: 'Selasa', jsDay: 2 },
  { key: 'rabu', label: 'Rabu', jsDay: 3 },
  { key: 'kamis', label: 'Kamis', jsDay: 4 },
  { key: 'jumat', label: 'Jumat', jsDay: 5 },
  { key: 'sabtu', label: 'Sabtu', jsDay: 6 },
  { key: 'minggu', label: 'Minggu', jsDay: 0 },
];

export interface PublicationFloorConfig {
  floorId: PublicationFloorId;
  floorLabel: string;
  channelId: ShortsChannelId;
  channelLabel: string;
  defaultTimeWib: string;
  priorityDaily: boolean;
}

export const PUBLICATION_FLOORS: readonly PublicationFloorConfig[] = [
  {
    floorId: 'L1',
    floorLabel: 'Daily Faith',
    channelId: 'daily-faith-inspiration',
    channelLabel: 'Daily Faith (Renungan Harian)',
    defaultTimeWib: '05:00',
    priorityDaily: true,
  },
  {
    floorId: 'L2',
    floorLabel: 'Stories 3D',
    channelId: 'bible-stories-3d',
    channelLabel: 'Bible Stories 3D',
    defaultTimeWib: '17:00',
    priorityDaily: false,
  },
  {
    floorId: 'L3',
    floorLabel: 'Facts & Mysteries',
    channelId: 'bible-facts-mysteries',
    channelLabel: 'Bible Facts & Mysteries',
    defaultTimeWib: '20:00',
    priorityDaily: false,
  },
];

export interface PublicationSlot {
  id: string;
  day: WeekdayKey;
  dayLabel: string;
  floorId: PublicationFloorId;
  floorLabel: string;
  channelId: ShortsChannelId;
  timeWib: string;
  enabled: boolean;
  priorityDaily: boolean;
  queueMode: PublicationQueueMode;
  queueItemId: string | null;
  sundayRestProtected: boolean;
}

export const WEEKLY_PUBLICATION_SCHEDULE_STORAGE_KEY = 'kantor-ai-3d.weekly-publication-schedule.v2';
export const LEGACY_WEEKLY_PUBLICATION_SCHEDULE_KEYS = [
  'kantor-ai-3d.weekly-publication-schedule',
  'kantor-ai-3d.weeklySchedule',
  'weeklySchedule',
] as const;

export function getWeeklyPublicationSlotId(day: WeekdayKey, channelId: ShortsChannelId): string {
  return 'weekly-' + day + '-' + channelId;
}

function normalizeWibTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const match = /^\s*(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return fallback;
  }
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

export function createDefaultWeeklySchedule(_queue: ShortsQueueItem[] = []): PublicationSlot[] {
  return PUBLICATION_DAYS.flatMap((day) =>
    PUBLICATION_FLOORS.map((floor) => ({
      id: getWeeklyPublicationSlotId(day.key, floor.channelId),
      day: day.key,
      dayLabel: day.label,
      floorId: floor.floorId,
      floorLabel: floor.floorLabel,
      channelId: floor.channelId,
      timeWib: floor.defaultTimeWib,
      enabled: true,
      priorityDaily: floor.priorityDaily,
      queueMode: 'auto-next' as const,
      queueItemId: null,
      sundayRestProtected: day.key === 'minggu',
    }))
  );
}

/**
 * Migrates the former seven-slot calendar and partially-written v2 calendars
 * into the complete 21-slot model. Existing day/channel choices are retained
 * where they map to one of the three supported channels.
 */
export function migrateWeeklySchedule(saved: unknown): PublicationSlot[] {
  const defaults = createDefaultWeeklySchedule();
  if (!Array.isArray(saved)) return defaults;

  const byId = new Map(defaults.map((slot) => [slot.id, slot]));
  for (const raw of saved) {
    if (!raw || typeof raw !== 'object') continue;
    const candidate = raw as Record<string, unknown>;
    const day = PUBLICATION_DAYS.find((item) => item.key === candidate.day);
    const floor = PUBLICATION_FLOORS.find((item) => item.channelId === candidate.channelId);
    if (!day || !floor) continue;

    const id = getWeeklyPublicationSlotId(day.key, floor.channelId);
    const fallback = byId.get(id);
    if (!fallback) continue;

    const queueItemId =
      typeof candidate.queueItemId === 'string' && candidate.queueItemId.trim()
        ? candidate.queueItemId.trim().slice(0, 128)
        : null;
    const queueMode: PublicationQueueMode =
      candidate.queueMode === 'manual' || candidate.queueMode === 'auto-next'
        ? candidate.queueMode
        : queueItemId
          ? 'manual'
          : 'auto-next';

    byId.set(id, {
      ...fallback,
      timeWib: normalizeWibTime(candidate.timeWib, fallback.timeWib),
      enabled:
        typeof candidate.enabled === 'boolean'
          ? candidate.enabled
          : typeof candidate.active === 'boolean'
            ? candidate.active
            : true,
      queueMode,
      queueItemId: queueMode === 'manual' ? queueItemId : null,
    });
  }

  return defaults.map((slot) => byId.get(slot.id) ?? slot);
}

export function isTimeInsideSundayRest(timeWib: string): boolean {
  const normalized = normalizeWibTime(timeWib, '');
  if (!normalized) return false;
  const [hour, minute] = normalized.split(':').map(Number);
  const minuteOfDay = hour * 60 + minute;
  return minuteOfDay >= 6 * 60 && minuteOfDay < 15 * 60;
}

export function isSlotInsideSundayRest(slot: Pick<PublicationSlot, 'day' | 'timeWib'>): boolean {
  return slot.day === 'minggu' && isTimeInsideSundayRest(slot.timeWib);
}

/** Returns the next future occurrence of a weekly slot as an absolute Date. */
export function getNextWeeklyOccurrence(
  day: WeekdayKey,
  timeWib: string,
  now: Date = new Date()
): Date {
  const normalized = normalizeWibTime(timeWib, '05:00');
  const [hour, minute] = normalized.split(':').map(Number);
  const targetDay = PUBLICATION_DAYS.find((item) => item.key === day)?.jsDay ?? 1;
  const offsetMs = 7 * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const nowWib = new Date(nowMs + offsetMs);
  const currentDay = nowWib.getUTCDay();
  const dayOffset = (targetDay - currentDay + 7) % 7;
  let candidate = new Date(
    Date.UTC(
      nowWib.getUTCFullYear(),
      nowWib.getUTCMonth(),
      nowWib.getUTCDate() + dayOffset,
      hour - 7,
      minute,
      0,
      0
    )
  );
  if (candidate.getTime() <= nowMs) {
    candidate = new Date(candidate.getTime() + 7 * 24 * 60 * 60 * 1000);
  }
  return candidate;
}

export function formatDateAsWibTime(value: Date): string {
  const wib = new Date(value.getTime() + 7 * 60 * 60 * 1000);
  return String(wib.getUTCHours()).padStart(2, '0') + ':' +
    String(wib.getUTCMinutes()).padStart(2, '0');
}

export function getNextReadyPublicationQueueItem(
  queue: ShortsQueueItem[],
  channelId: ShortsChannelId
): ShortsQueueItem | null {
  return queue
    .filter(
      (item) =>
        item.channelId === channelId &&
        item.stage === 'Siap Publikasi' &&
        item.guardianStatus === 'LULUS'
    )
    .slice()
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))[0] ?? null;
}

export interface ChannelAnalyticsRow {
  channelId: ShortsChannelId;
  channelName: string;
  accentHex: string;
  totalJobs: number;
  readyCount: number;
  publishedCount: number;
  guardianPassedCount: number;
  guardianBlockedCount: number;
}

export interface WorkspaceAnalyticsSummary {
  totalQueueItems: number;
  readyToPublishCount: number;
  publishedCount: number;
  guardianPassRatePercent: number;
  completedAgentTasks: number;
  generatedMediaCount: number;
  channels: ChannelAnalyticsRow[];
}

export function computeWorkspaceAnalytics(params: {
  queue: ShortsQueueItem[];
  simState: OfficeSimulationState;
  mediaItems: GeneratedMediaItem[];
}): WorkspaceAnalyticsSummary {
  const { queue, simState, mediaItems } = params;
  const checkedItems = queue.filter((q) => q.guardianStatus !== 'BELUM DICEK');
  const passedItems = checkedItems.filter((q) => q.guardianStatus === 'LULUS');
  const guardianPassRatePercent =
    checkedItems.length > 0 ? Math.round((passedItems.length / checkedItems.length) * 100) : 100;

  const channels: ChannelAnalyticsRow[] = YOUTUBE_CHANNELS.map((ch) => {
    const items = queue.filter((q) => q.channelId === ch.id);
    return {
      channelId: ch.id,
      channelName: ch.name,
      accentHex: ch.accentHex,
      totalJobs: items.length,
      readyCount: items.filter((q) => q.stage === 'Siap Publikasi').length,
      publishedCount: items.filter((q) => q.stage === 'Sudah Terbit (manual)').length,
      guardianPassedCount: items.filter((q) => q.guardianStatus === 'LULUS').length,
      guardianBlockedCount: items.filter(
        (q) => q.guardianStatus === 'PERLU REVISI' || q.guardianStatus === 'DITOLAK'
      ).length,
    };
  });

  return {
    totalQueueItems: queue.length,
    readyToPublishCount: queue.filter((q) => q.stage === 'Siap Publikasi').length,
    publishedCount: queue.filter((q) => q.stage === 'Sudah Terbit (manual)').length,
    guardianPassRatePercent,
    completedAgentTasks: simState.completedTaskCount,
    generatedMediaCount: mediaItems.length,
    channels,
  };
}
