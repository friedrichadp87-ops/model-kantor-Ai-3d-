import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDevotionalFailureMessage,
  buildDevotionalProductionCommand,
  buildDevotionalResearchPrompts,
  DEVOTIONAL_GEMINI_MODELS,
  describeProviderFailure,
  isGeminiQuotaOrCapacityError,
  parseDevotionalDraft,
} from './devotionalResearch';

const verses = [
  {
    ref: 'Mazmur 27:14',
    text: 'TB EXACT TEXT — Nantikanlah TUHAN! Kuatkanlah dan teguhkanlah hatimu!',
  },
  {
    ref: 'Roma 15:13',
    text: 'TB EXACT TEXT — Allah sumber pengharapan memenuhi kamu.',
  },
];

const modelOutput = [
  'JUDUL: Tetap Berharap kepada Tuhan',
  'KONTEKS_AYAT: Pemazmur mengajak umat menantikan pertolongan Tuhan dengan hati yang teguh.',
  'PESAN_INTI: Pengharapan bertumbuh saat kita terus percaya kepada Tuhan.',
  'REFLEKSI: Dalam masa menunggu, kita tetap melakukan bagian kita dan berdoa.',
  'NARASI_RENUNGAN: Mazmur 27:14 berkata, "' + verses[0].text + '" Ketika jawaban belum terlihat, jangan menyerah. Tuhan menguatkan hati kita.',
  'Doa dan kesetiaan menolong kita menjalani satu hari demi satu hari.',
  'DOA_PENUTUP: Tuhan, teguhkan hati kami dan ajar kami menantikan-Mu. Amin.',
  'MOOD_ANIMASI: Cahaya fajar yang perlahan menerangi bukit yang tenang.',
].join('\n');

test('default devotional Flash model and lightweight alternative are explicitly ordered', () => {
  assert.equal(DEVOTIONAL_GEMINI_MODELS[0], 'gemini-3.5-flash-lite');
  assert.equal(DEVOTIONAL_GEMINI_MODELS[1], 'gemini-3.1-flash-lite');
});

test('prompt sends the exact Master TB text and forbids rewriting or inventing verses', () => {
  const prompts = buildDevotionalResearchPrompts({
    topicHint: 'pengharapan saat menunggu',
    dateLabel: 'Sabtu, 5 Desember 2026',
    sourceName: 'Alkitab Terjemahan Baru (Master Firestore)',
    verses,
  });
  assert.ok(prompts.systemInstruction.includes(verses[0].text));
  assert.ok(prompts.systemInstruction.includes(verses[1].text));
  assert.match(prompts.systemInstruction, /Salin karakter demi karakter/);
  assert.match(prompts.systemInstruction, /Jangan membuat kutipan ayat baru/);
  assert.match(prompts.systemInstruction, /340–420 kata/);
  assert.match(prompts.userPrompt, /pengharapan saat menunggu/);
});

test('prompt supports daily devotional when no topic was entered', () => {
  const prompts = buildDevotionalResearchPrompts({
    topicHint: '',
    dateLabel: 'Sabtu, 5 Desember 2026',
    sourceName: 'Master TB',
    verses,
  });
  assert.match(prompts.userPrompt, /fokus renungan harian/);
  assert.ok(prompts.systemInstruction.includes(verses[0].text));
});

test('parses all devotional sections including multiline narration', () => {
  const draft = parseDevotionalDraft(modelOutput);
  assert.equal(draft.title, 'Tetap Berharap kepada Tuhan');
  assert.ok(draft.narrationDraft.includes(verses[0].text));
  assert.equal(draft.contextExplanation.length > 0, true);
  assert.equal(draft.reflection.length > 0, true);
  assert.match(draft.narrationDraft, /satu hari demi satu hari/);
  assert.match(draft.closingPrayer, /teguhkan hati kami/);
});

test('rejects a devotional narration that paraphrases instead of quoting an exact Master TB verse', () => {
  const paraphrased = modelOutput.replace(verses[0].text, 'Tuhan meminta kita tetap kuat saat menunggu.');
  assert.throws(
    () => parseDevotionalDraft(paraphrased, verses),
    /kutipan verbatim dari Master Alkitab TB/i
  );
});

test('rejects incomplete devotional response rather than silently inventing missing sections', () => {
  assert.throws(
    () => parseDevotionalDraft('JUDUL: Judul saja'),
    /draf renungan tidak lengkap/i
  );
});

test('production command embeds exact TB verse wording as an uneditable source block', () => {
  const draft = parseDevotionalDraft(modelOutput);
  const command = buildDevotionalProductionCommand(draft, verses, '5 Desember 2026');
  for (const verse of verses) {
    assert.ok(command.includes(verse.ref + ': "' + verse.text + '"'));
  }
  assert.match(command, /KUTIPAN VERBATIM/);
  assert.match(command, /Dilarang mengubah/);
});

test('detects Gemini quota, rate limit, and capacity failures for automatic model fallback', () => {
  assert.equal(isGeminiQuotaOrCapacityError({ status: 429, message: 'RESOURCE_EXHAUSTED' }), true);
  assert.equal(isGeminiQuotaOrCapacityError(new Error('Quota exceeded for metric')), true);
  assert.equal(isGeminiQuotaOrCapacityError({ code: 'UNAVAILABLE', statusCode: 503 }), false);
  assert.equal(isGeminiQuotaOrCapacityError(new Error('Invalid API key')), false);
  assert.equal(isGeminiQuotaOrCapacityError(new Error('Request timeout after 6000ms')), false);
  assert.equal(isGeminiQuotaOrCapacityError({ code: 'ETIMEDOUT' }), false);
});

test('provider errors preserve useful diagnostic detail and redact API keys', () => {
  const message = describeProviderFailure(new Error('HTTP 429 quota exhausted AIza123456789012345678901234567890'));
  assert.match(message, /429/);
  assert.match(message, /quota exhausted/);
  assert.doesNotMatch(message, /AIza123456789012345678901234567890/);
  assert.match(message, /API KEY DIHAPUS/);
});

test('final fallback error explains quota cause and OpenAI availability', () => {
  const response = buildDevotionalFailureMessage(
    [{ provider: 'Gemini', model: 'gemini-3.5-flash-lite', error: new Error('429 RESOURCE_EXHAUSTED') }],
    false
  );
  assert.equal(response.statusCode, 429);
  assert.match(response.message, /kuota atau kapasitas Gemini/i);
  assert.match(response.message, /OPENAI_API_KEY belum tersedia/);
  assert.match(response.message, /RESOURCE_EXHAUSTED/);
});
