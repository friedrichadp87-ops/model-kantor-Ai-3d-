export const DEVOTIONAL_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;

export interface DevotionalMasterVerse {
  ref: string;
  text: string;
}

export interface DevotionalResearchPromptInput {
  topicHint: string;
  dateLabel: string;
  sourceName: string;
  verses: DevotionalMasterVerse[];
}

export interface ParsedDevotionalDraft {
  title: string;
  contextExplanation: string;
  coreSummary: string;
  reflection: string;
  narrationDraft: string;
  closingPrayer: string;
  visualMood: string;
}

const REQUIRED_LABELS = [
  'JUDUL',
  'KONTEKS_AYAT',
  'PESAN_INTI',
  'REFLEKSI',
  'NARASI_RENUNGAN',
  'DOA_PENUTUP',
  'MOOD_ANIMASI',
] as const;

export function buildDevotionalResearchPrompts(input: DevotionalResearchPromptInput): {
  systemInstruction: string;
  userPrompt: string;
} {
  const verses = input.verses.slice(0, 3);
  const verseBlock = verses
    .map((verse) => verse.ref + ': "' + verse.text + '"')
    .join('\n');

  const systemInstruction = [
    'Kamu adalah penulis renungan Kristen Protestan untuk channel Daily Faith & Inspiration milik Kantor AI 3D.',
    'Tanggal renungan: ' + input.dateLabel + '.',
    'Sumber ayat satu-satunya: Master Alkitab Terjemahan Baru (TB) yang tersinkronisasi dari Firestore milik pemilik studio.',
    'Nama sumber data: ' + input.sourceName + '.',
    '',
    'TEKS MASTER ALKITAB TB YANG WAJIB DIGUNAKAN:',
    verseBlock,
    '',
    'ATURAN KITAB SUCI — TIDAK BOLEH DILANGGAR:',
    '1. Kutip teks ayat hanya dari blok Master Alkitab TB di atas. Salin karakter demi karakter; jangan memperbaiki ejaan, menyederhanakan, memparafrasekan, atau mengubah tanda baca dalam kutipan.',
    '2. Jangan membuat kutipan ayat baru, jangan mengutip ayat yang tidak diberikan, dan jangan menciptakan referensi Alkitab lain.',
    '3. Referensi yang disebut di seluruh draf harus berasal dari daftar ayat yang diberikan.',
    '4. Bedakan dengan jelas kutipan TB (verbatim) dari penjelasan dan refleksi orisinalmu. Jangan menyajikan refleksi sebagai teks Alkitab.',
    '5. Apabila teks ayat tidak cukup mendukung suatu klaim, jangan membuat klaim tersebut.',
    '6. NARASI_RENUNGAN WAJIB memuat setidaknya satu kutipan langsung lengkap dari salah satu ayat yang diberikan, disertai referensi, dan disalin persis karakter demi karakter. Jika tidak dapat mempertahankan teks ayat persis, jangan keluarkan draf.',
    '',
    'TUGAS RENUNGAN:',
    'Buat renungan orisinal untuk pendengar Indonesia, hangat, alkitabiah, pastoral, mudah dipahami, dan relevan dengan kehidupan sehari-hari.',
    'Target narasi lisan sekitar 2 menit 50 detik (170 detik), kira-kira 340–420 kata Bahasa Indonesia.',
    'Bahas konteks ayat secara sederhana dan hati-hati, lalu tarik refleksi praktis untuk kehidupan sehari-hari, dan tutup dengan doa singkat.',
    'Jangan mengklaim renungan ini berasal dari LAI, Sabda, atau situs eksternal. Sumber teks ayat adalah Master Alkitab TB internal.',
    '',
    'FORMAT KELUARAN WAJIB — gunakan label berikut satu kali masing-masing, tanpa markdown code fence:',
    'JUDUL: judul renungan menarik',
    'KONTEKS_AYAT: konteks singkat ayat dan latar pesan yang relevan',
    'PESAN_INTI: ringkasan pesan utama dalam 2–3 kalimat',
    'REFLEKSI: penerapan dalam kehidupan sehari-hari',
    'NARASI_RENUNGAN: naskah lengkap untuk dibacakan sekitar 340–420 kata',
    'DOA_PENUTUP: doa penutup singkat',
    'MOOD_ANIMASI: saran animasi latar lembut yang selaras dengan pesan',
  ].join('\n');

  const userPrompt = input.topicHint.trim()
    ? 'Susun renungan untuk tanggal ' + input.dateLabel + ' dengan tema "' + input.topicHint.trim().slice(0, 180) + '". Gunakan 1–3 ayat Master TB yang diberikan sebagai dasar. Pastikan konteks, refleksi sehari-hari, naskah 2 menit 50 detik, dan doa penutup tersusun utuh.'
    : 'Pilih fokus renungan harian yang paling sesuai dengan 1–3 ayat Master TB yang diberikan untuk tanggal ' + input.dateLabel + '. Susun konteks, refleksi kehidupan sehari-hari, naskah sekitar 2 menit 50 detik, dan doa penutup.';

  return { systemInstruction, userPrompt };
}

export function parseDevotionalDraft(
  rawText: string,
  requiredVerses: DevotionalMasterVerse[] = []
): ParsedDevotionalDraft {
  const cleaned = String(rawText || '')
    .replace(/^\x60{3}(?:text|markdown)?\s*/i, '')
    .replace(/\s*\x60{3}$/, '')
    .trim();

  const values: Record<string, string[]> = {};
  let currentLabel = '';
  for (const line of cleaned.split(/\r?\n/)) {
    const match = /^([A-Z_]+)\s*:\s*(.*)$/i.exec(line.trim());
    if (match) {
      const label = match[1].toUpperCase();
      if ((REQUIRED_LABELS as readonly string[]).includes(label)) {
        currentLabel = label;
        values[currentLabel] = [match[2].trim()];
        continue;
      }
    }
    if (currentLabel) values[currentLabel].push(line.trim());
  }

  const get = (label: (typeof REQUIRED_LABELS)[number]) =>
    (values[label] || []).join('\n').trim();

  const draft: ParsedDevotionalDraft = {
    title: get('JUDUL'),
    contextExplanation: get('KONTEKS_AYAT'),
    coreSummary: get('PESAN_INTI'),
    reflection: get('REFLEKSI'),
    narrationDraft: get('NARASI_RENUNGAN'),
    closingPrayer: get('DOA_PENUTUP'),
    visualMood: get('MOOD_ANIMASI'),
  };

  const missing = REQUIRED_LABELS.filter((label) => !get(label));
  if (missing.length > 0) {
    throw new Error('Format draf renungan tidak lengkap. Bagian yang belum ada: ' + missing.join(', ') + '.');
  }
  if (
    requiredVerses.length > 0 &&
    !requiredVerses.some((verse) => verse.text && draft.narrationDraft.includes(verse.text))
  ) {
    throw new Error('Naskah renungan tidak memuat kutipan verbatim dari Master Alkitab TB. Model wajib mengulang ayat persis seperti teks sumber.');
  }
  return draft;
}

export function buildDevotionalProductionCommand(
  draft: ParsedDevotionalDraft,
  verses: DevotionalMasterVerse[],
  dateLabel: string
): string {
  const exactVerseBlock = verses.slice(0, 3)
    .map((verse) => verse.ref + ': "' + verse.text + '"')
    .join('\n');

  return [
    'Buat video renungan Kristen Daily Faith & Inspiration berdurasi tepat sekitar 2 menit 50 detik (170 detik) untuk ' + dateLabel + '.',
    'Judul: ' + draft.title,
    'SUMBER AYAT MASTER TB — KUTIPAN VERBATIM, WAJIB DIPERTAHANKAN TANPA PERUBAHAN:',
    exactVerseBlock,
    'Dilarang mengubah, memotong, memperbaiki, atau mengarang teks kutipan ayat di atas. Jangan memasukkan kutipan Alkitab lain.',
    'Konteks ayat: ' + draft.contextExplanation,
    'Pesan inti: ' + draft.coreSummary,
    'Refleksi kehidupan sehari-hari: ' + draft.reflection,
    'Naskah narasi: ' + draft.narrationDraft,
    'Doa penutup: ' + draft.closingPrayer,
    'Mood animasi latar: ' + draft.visualMood,
    'Pastikan kutipan TB ditampilkan/dibacakan persis dari Master Alkitab; seluruh narasi penjelas dan refleksi harus dibedakan dari teks ayat.',
  ].join('\n\n');
}

export function isGeminiQuotaOrCapacityError(error: unknown): boolean {
  const candidate = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const details = [
    candidate.message,
    candidate.status,
    candidate.statusCode,
    candidate.code,
    candidate.error,
    error instanceof Error ? error.message : String(error ?? ''),
  ].map((value) => typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .join(' ')
    .toLowerCase();

  return /429|resource_exhausted|quota|rate.?limit|503|unavailable|overloaded|high demand|timeout|deadline_exceeded|econnreset|etimedout|model.{0,24}(not found|unavailable)/i.test(details);
}

export function describeProviderFailure(error: unknown): string {
  const candidate = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const raw = [
    error instanceof Error ? error.message : '',
    typeof candidate.status === 'string' || typeof candidate.status === 'number' ? 'status=' + candidate.status : '',
    typeof candidate.code === 'string' || typeof candidate.code === 'number' ? 'code=' + candidate.code : '',
    typeof candidate.statusCode === 'string' || typeof candidate.statusCode === 'number' ? 'statusCode=' + candidate.statusCode : '',
  ].filter(Boolean).join(' · ') || String(error ?? 'Penyebab tidak tersedia.');

  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[API KEY DIHAPUS]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[API KEY DIHAPUS]')
    .slice(0, 900);
}

export function buildDevotionalFailureMessage(
  failures: Array<{ provider: string; model: string; error: unknown }>,
  openAiAvailable: boolean
): { statusCode: number; message: string } {
  const lines = failures.slice(-4).map((failure) =>
    failure.provider + ' (' + failure.model + '): ' + describeProviderFailure(failure.error)
  );
  const combined = lines.join('\n');
  const quota = failures.some((failure) => isGeminiQuotaOrCapacityError(failure.error));
  const statusCode = quota ? 429 : 503;
  const nextStep = openAiAvailable
    ? 'OpenAI fallback juga tidak berhasil. Periksa kuota/provider OpenAI.'
    : 'OPENAI_API_KEY belum tersedia sebagai fallback. Periksa kuota Gemini atau atur OPENAI_API_KEY.';

  return {
    statusCode,
    message: [
      quota
        ? 'Kuota atau kapasitas Gemini sedang penuh pada model Flash yang dicoba.'
        : 'Layanan AI Cloud belum dapat menyusun renungan saat ini.',
      nextStep,
      'Detail penyebab:',
      combined || 'Tidak ada detail respons provider.',
    ].join('\n'),
  };
}
