import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalizedSrt, getDefaultLocalization, validateSrtContent } from './youtubeLocalization';

test('buildLocalizedSrt creates three aligned SubRip tracks with valid timestamps and at most two short lines per cue', () => {
  const scenes = [
    { startSec: 0, endSec: 3.5, narrationText: 'Kalimat utama Indonesia.' },
    { startSec: 3.5, endSec: 7, narrationText: 'Mari tetap berharap kepada Tuhan.' },
  ];
  const tracks = buildLocalizedSrt(scenes, {
    id: ['Saat hidup terasa berat, tetaplah berharap kepada Tuhan.', 'Dia selalu menyertai langkahmu.'],
    en: ['When life feels hard, keep trusting in God.', 'He is always with you.'],
    es: ['Cuando la vida sea difícil, sigue confiando en Dios.', 'Él siempre está contigo.'],
  });
  const timelines = (['id', 'en', 'es'] as const).map((language) =>
    (tracks[language] ?? '').trim().split(/\n\s*\n/).map((cue) => cue.split('\n')[1])
  );
  assert.deepEqual(timelines[0], timelines[1]);
  assert.deepEqual(timelines[1], timelines[2]);
  for (const language of ['id', 'en', 'es'] as const) {
    const srt = tracks[language] ?? '';
    assert.match(srt, /^1\n00:00:00,000 --> 00:00:03,500/m);
    assert.match(srt, /00:00:03,500 --> 00:00:07,000/);
    const cues = srt.trim().split(/\n\s*\n/);
    assert.ok(cues.length >= 2);
    for (const cue of cues) {
      const lines = cue.split('\n');
      assert.match(lines[1] ?? '', /^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/);
      assert.ok(lines.length <= 4, 'cue must contain a number, timestamp, and no more than two text lines');
      assert.ok((lines[2] ?? '').length <= 42);
      assert.ok((lines[3] ?? '').length <= 42);
    }
  }
});

test('buildLocalizedSrt splits a long translation into multiple cues without dropping words', () => {
  const longText = Array.from({ length: 24 }, (_, index) => `kata${index + 1}`).join(' ');
  const srt = buildLocalizedSrt(
    [{ startSec: 0, endSec: 8, narrationText: 'Fallback scene.' }],
    { id: [longText] }
  ).id ?? '';
  assert.ok(srt.trim().split(/\n\s*\n/).length > 1);
  for (let index = 1; index <= 24; index++) assert.ok(srt.includes(`kata${index}`));
});

test('generated SRT uses real SubRip line breaks and passes strict manual-edit validation', () => {
  const srt = buildLocalizedSrt(
    [{ startSec: 0, endSec: 3, narrationText: 'Kalimat Indonesia.' }],
    { id: ['Kalimat ini harus menjadi subtitle dengan baris yang benar.'] }
  ).id ?? '';
  assert.ok(srt.includes('\n'));
  assert.ok(!srt.includes('\\n'));
  assert.deepEqual(validateSrtContent(srt), { valid: true });
  assert.equal(validateSrtContent('1\\n00:00:00,000 --> 00:00:01,000\\nBaris\\nlebih\\npanjang').valid, false);
});

test('getDefaultLocalization validates the chosen primary locale and caps YouTube lengths', () => {
  const localizations = {
    id: { title: '  Judul Indonesia  ', description: ' Deskripsi Indonesia ' },
    en: { title: 'English title', description: 'English description' },
  };
  assert.deepEqual(getDefaultLocalization(localizations, 'id'), {
    title: 'Judul Indonesia',
    description: 'Deskripsi Indonesia',
  });
  assert.equal(getDefaultLocalization({ id: localizations.id }, 'en'), null);
  const capped = getDefaultLocalization({
    en: { title: 'x'.repeat(140), description: 'd'.repeat(6000) },
  }, 'en');
  assert.equal(capped?.title.length, 100);
  assert.equal(capped?.description.length, 5000);
});
