import {
  extractIndonesianBibleReferences,
  lookupLocalBibleReference,
  parseLocalBibleJson,
  PROTESTANT_BIBLE_BOOKS,
  resolveIndonesianBook,
  type LocalBibleDatabase,
} from './shortsFactory';

export interface MasterBiblePolicyResult {
  policyBlock: string;
  extractedReferences: string[];
  matchedVerses: Array<{ ref: string; text: string }>;
  masterActive: boolean;
}

const DAILY_DEVOTIONAL_REFERENCE_POOL = [
  'Mazmur 27:14',
  'Filipi 4:6',
  '1 Petrus 5:7',
  'Yesaya 40:31',
  'Yohanes 14:27',
  'Amsal 3:5',
  'Roma 15:13',
  'Matius 11:28',
  'Yosua 1:9',
  'Ratapan 3:22',
  '1 Tesalonika 5:18',
  'Mazmur 34:18',
  'Filipi 4:7',
  '2 Korintus 12:9',
  '1 Yohanes 4:19',
  'Roma 12:12',
] as const;

const DEVOTIONAL_TOPIC_REFERENCES: Array<{ terms: string[]; references: string[] }> = [
  { terms: ['pengharapan', 'harapan', 'berharap', 'menanti', 'menunggu'], references: ['Mazmur 27:14', 'Roma 15:13', 'Yesaya 40:31'] },
  { terms: ['doa', 'berdoa', 'permohonan'], references: ['Filipi 4:6', 'Matius 6:6', '1 Tesalonika 5:17'] },
  { terms: ['cemas', 'kecemasan', 'khawatir', 'kekhawatiran', 'gelisah'], references: ['Filipi 4:6', '1 Petrus 5:7', 'Matius 6:34'] },
  { terms: ['damai', 'ketenangan', 'tenang'], references: ['Yohanes 14:27', 'Filipi 4:7', 'Roma 15:13'] },
  { terms: ['iman', 'percaya', 'kepercayaan'], references: ['Amsal 3:5', 'Ibrani 11:1', 'Markus 11:22'] },
  { terms: ['syukur', 'bersyukur', 'ucapan syukur', 'terima kasih'], references: ['1 Tesalonika 5:18', 'Mazmur 100:4', 'Kolose 3:15'] },
  { terms: ['kasih', 'cinta', 'mengasihi'], references: ['1 Korintus 13:4', 'Yohanes 13:34', '1 Yohanes 4:19'] },
  { terms: ['ampun', 'pengampunan', 'mengampuni', 'maaf'], references: ['Efesus 4:32', 'Kolose 3:13', '1 Yohanes 1:9'] },
  { terms: ['takut', 'ketakutan', 'berani'], references: ['Yesaya 41:10', 'Yosua 1:9', 'Mazmur 56:4'] },
  { terms: ['sedih', 'kesedihan', 'duka', 'berdukacita', 'kehilangan'], references: ['Matius 5:4', 'Mazmur 34:18', 'Wahyu 21:4'] },
  { terms: ['keluarga', 'rumah tangga', 'anak', 'orang tua'], references: ['Yosua 24:15', 'Efesus 6:1', 'Kolose 3:13'] },
  { terms: ['kekuatan', 'lelah', 'kelelahan', 'lemah', 'ketekunan'], references: ['Yesaya 40:31', 'Filipi 4:13', '2 Korintus 12:9'] },
  { terms: ['sabar', 'kesabaran', 'menunggu jawaban'], references: ['Roma 12:12', 'Galatia 5:22', 'Yakobus 1:4'] },
];

function normalizeDevotionalSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('id-ID')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jakartaDayIndex(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '01';
  const dateKey = part('year') + '-' + part('month') + '-' + part('day');
  return Math.abs(Math.floor(Date.parse(dateKey + 'T00:00:00Z') / 86_400_000));
}

/**
 * Selects up to three exact verses from the owner's Firestore Master Bible.
 * The function never generates Bible wording: every returned text is copied
 * unchanged from LocalBibleDatabase.versesMap.
 */
export function selectRelevantMasterBibleVerses(
  database: LocalBibleDatabase | null,
  topicHint: string,
  maxVerses = 3,
  now = new Date()
): Array<{ ref: string; text: string }> {
  if (!database?.versesMap || database.report?.indexedVerseCount <= 0) return [];

  const limit = Math.min(3, Math.max(1, Math.floor(maxVerses) || 3));
  const topic = normalizeDevotionalSearchText(topicHint);
  const references: string[] = [];

  if (topic) {
    for (const group of DEVOTIONAL_TOPIC_REFERENCES) {
      if (group.terms.some((term) => topic.includes(normalizeDevotionalSearchText(term)))) {
        references.push(...group.references);
      }
    }
  }

  const selected: Array<{ ref: string; text: string }> = [];
  const seen = new Set<string>();
  const addReference = (reference: string) => {
    if (selected.length >= limit) return;
    const lookup = lookupLocalBibleReference(database.versesMap, reference);
    for (const verse of lookup.verses) {
      if (!seen.has(verse.ref) && verse.text) {
        seen.add(verse.ref);
        selected.push({ ref: verse.ref, text: verse.text });
        if (selected.length >= limit) return;
      }
    }
  };

  for (const reference of references) addReference(reference);

  if (topic && selected.length < limit) {
    const searchTerms = topic
      .split(/\s+/)
      .filter((word) => word.length >= 4 && ![
        'yang', 'dari', 'untuk', 'dengan', 'dalam', 'pada', 'saat',
        'ketika', 'agar', 'supaya', 'tentang', 'hari', 'hidup',
      ].includes(word));
    if (searchTerms.length > 0) {
      const bookNames = new Map(PROTESTANT_BIBLE_BOOKS.map((book) => [book.id, book.name]));
      const lexicalMatches = Object.entries(database.versesMap)
        .flatMap(([key, text]) => {
          const match = /^(.+):(\d+):(\d+)$/.exec(key);
          if (!match || !text) return [];
          const bookName = bookNames.get(match[1]);
          if (!bookName) return [];
          const normalizedVerse = normalizeDevotionalSearchText(text);
          const score = searchTerms.reduce((sum, word) => sum + (normalizedVerse.includes(word) ? 1 : 0), 0);
          return score > 0
            ? [{ score, ref: bookName + ' ' + match[2] + ':' + match[3], text }]
            : [];
        })
        .sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref, 'id'));
      for (const match of lexicalMatches) {
        if (selected.length >= limit) break;
        if (!seen.has(match.ref)) {
          seen.add(match.ref);
          selected.push({ ref: match.ref, text: match.text });
        }
      }
    }
  }

  if (selected.length < limit) {
    const dailyStart = jakartaDayIndex(now) % DAILY_DEVOTIONAL_REFERENCE_POOL.length;
    for (let offset = 0; offset < DAILY_DEVOTIONAL_REFERENCE_POOL.length && selected.length < limit; offset += 1) {
      const reference = DAILY_DEVOTIONAL_REFERENCE_POOL[(dailyStart + offset) % DAILY_DEVOTIONAL_REFERENCE_POOL.length];
      addReference(reference);
    }
  }

  return selected.slice(0, limit);
}

export type MasterBibleSyncMode = 'firebase-synced' | 'server-synced' | 'local-only';

export interface MasterBibleSyncOutcome {
  mode: MasterBibleSyncMode;
  notice: string | null;
}

export interface MasterBibleSyncResponseInput {
  ok: boolean;
  status: number;
  contentType: string | null;
  jsonBody?: { ok?: boolean; loaded?: boolean; error?: string } | null;
  networkError?: boolean;
}

/**
 * Classifies the response from POST /api/bible/master so static hosts (such as Netlify
 * returning 404/405 or 200 text/html SPA fallback) or offline sessions gracefully keep
 * the parsed Master Alkitab active in browser IndexedDB without showing a blocking error.
 */
export function classifyMasterBibleSyncResponse(
  input: MasterBibleSyncResponseInput
): MasterBibleSyncOutcome {
  const ct = (input.contentType ?? '').toLowerCase();
  const isJson = ct.includes('application/json');

  if (!input.networkError && input.ok && isJson && input.jsonBody?.ok === true) {
    return {
      mode: 'server-synced',
      notice: null,
    };
  }

  if (input.status === 413) {
    return {
      mode: 'local-only',
      notice:
        'Alkitab aktif & tersimpan di browser (IndexedDB). Ukuran file melebihi batas pengiriman server saat ini.',
    };
  }

  if (
    input.networkError ||
    !isJson ||
    input.status === 404 ||
    input.status === 405 ||
    input.status === 502 ||
    input.status === 503 ||
    input.status === 504
  ) {
    return {
      mode: 'local-only',
      notice:
        'Alkitab aktif & tersimpan di browser untuk L1–L3 (Mode Lokal/Netlify). Sinkronisasi server aktif otomatis saat terhubung ke backend.',
    };
  }

  const detail =
    typeof input.jsonBody?.error === 'string' && input.jsonBody.error.trim()
      ? input.jsonBody.error.trim()
      : `HTTP ${input.status}`;

  return {
    mode: 'local-only',
    notice: `Alkitab tetap aktif di browser (IndexedDB). Sinkronisasi server tertunda (${detail}).`,
  };
}

export async function syncMasterBibleToBackend(
  database: LocalBibleDatabase
): Promise<MasterBibleSyncOutcome> {
  try {
    const res = await fetch('/api/bible/master', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ database }),
    });
    const contentType = res.headers.get('content-type');
    let jsonBody: { ok?: boolean; loaded?: boolean; error?: string } | null = null;
    if (contentType && contentType.toLowerCase().includes('application/json')) {
      jsonBody = (await res.json().catch(() => null)) as {
        ok?: boolean;
        loaded?: boolean;
        error?: string;
      } | null;
    }
    return classifyMasterBibleSyncResponse({
      ok: res.ok,
      status: res.status,
      contentType,
      jsonBody,
    });
  } catch {
    return classifyMasterBibleSyncResponse({
      ok: false,
      status: 0,
      contentType: null,
      networkError: true,
    });
  }
}

export function formatDurationLabelId(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) {
    return `${safe} detik`;
  }
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (rem === 0) {
    return `${mins} menit (${safe}d)`;
  }
  return `${mins}m ${rem}d (${safe} detik)`;
}

/**
 * Parses an Indonesian Terjemahan Baru (TB) Bible upload in multiple common formats:
 * 1. Standard indo_tb.json ({ metadata, verses: [{ book_name, chapter, verse, text }] })
 * 2. Flat JSON array ([{ kitab/book_name, pasal/chapter, ayat/verse, teks/text }])
 * 3. Nested JSON object ({ "Kejadian": { "1": { "1": "Pada mulanya..." } } })
 * 4. Nested JSON book array ([{ name/kitab, chapters: [["Pada mulanya...", ...]] }])
 * 5. Plain-text .txt lines ("Kejadian 1:1 Pada mulanya..." or "Kej 1:1\tPada mulanya...")
 */
export function parseMasterBibleContent(rawText: string, fileName = ''): LocalBibleDatabase {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new Error('File Alkitab kosong. Unggah file Terjemahan Baru (.json atau .txt).');
  }

  const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  if (looksJson) {
    try {
      return parseLocalBibleJson(trimmed);
    } catch {
      // Fall through to nested JSON parser variants below
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Format JSON Alkitab tidak valid. Pastikan file .json tidak terpotong.');
    }

    const versesMap: Record<string, string> = {};
    const booksFound = new Set<string>();
    const chaptersFound = new Set<string>();

    const addVerse = (
      bookNameRaw: unknown,
      chapterRaw: unknown,
      verseRaw: unknown,
      textRaw: unknown
    ) => {
      const book = resolveIndonesianBook(String(bookNameRaw ?? ''));
      const chapter = Number(chapterRaw);
      const verse = Number(verseRaw);
      const text = String(textRaw ?? '').trim();
      if (
        !book ||
        !Number.isFinite(chapter) ||
        !Number.isFinite(verse) ||
        chapter < 1 ||
        verse < 1 ||
        !text
      ) {
        return;
      }
      versesMap[`${book.id}:${chapter}:${verse}`] = text;
      booksFound.add(book.id);
      chaptersFound.add(`${book.id}:${chapter}`);
    };

    const parseBookArray = (items: unknown[]) => {
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const bookName = obj.name ?? obj.book_name ?? obj.book ?? obj.kitab ?? obj.abbrev;
        if (Array.isArray(obj.chapters)) {
          obj.chapters.forEach((chapterItem, chIdx) => {
            if (Array.isArray(chapterItem)) {
              chapterItem.forEach((verseText, vIdx) => {
                if (typeof verseText === 'string') {
                  addVerse(bookName, chIdx + 1, vIdx + 1, verseText);
                } else if (verseText && typeof verseText === 'object') {
                  const vo = verseText as Record<string, unknown>;
                  addVerse(
                    bookName,
                    vo.chapter ?? chIdx + 1,
                    vo.verse ?? vo.ayat ?? vIdx + 1,
                    vo.text ?? vo.teks
                  );
                }
              });
            } else if (chapterItem && typeof chapterItem === 'object') {
              const chObj = chapterItem as Record<string, unknown>;
              const chNum = Number(chObj.chapter ?? chObj.pasal ?? chIdx + 1);
              if (Array.isArray(chObj.verses)) {
                chObj.verses.forEach((vItem, vIdx) => {
                  if (typeof vItem === 'string') {
                    addVerse(bookName, chNum, vIdx + 1, vItem);
                  } else if (vItem && typeof vItem === 'object') {
                    const vo = vItem as Record<string, unknown>;
                    addVerse(
                      bookName,
                      chNum,
                      vo.verse ?? vo.ayat ?? vIdx + 1,
                      vo.text ?? vo.teks
                    );
                  }
                });
              }
            }
          });
        }
      }
    };

    if (Array.isArray(parsed)) {
      // Variant 4: [{ name/book/kitab, chapters: [[verse1, verse2, ...]] }]
      parseBookArray(parsed);
    } else if (parsed && typeof parsed === 'object') {
      // Variant 3: { "Kejadian": { "1": { "1": "Pada mulanya..." } } } or { "Kejadian": [["..."]] }
      // Also supports wrapper objects like { books: [...] } / { data: [...] } / { bible: [...] }
      const root = parsed as Record<string, unknown>;
      const wrappedArray = Array.isArray(root.books)
        ? root.books
        : Array.isArray(root.data)
        ? root.data
        : Array.isArray(root.bible)
        ? root.bible
        : null;
      if (wrappedArray) {
        parseBookArray(wrappedArray);
      }

      for (const [bookKey, bookVal] of Object.entries(root)) {
        if (bookKey === 'metadata' || bookKey === 'books' || bookKey === 'data' || bookKey === 'bible') {
          continue;
        }
        const book = resolveIndonesianBook(bookKey);
        if (!book || !bookVal || typeof bookVal !== 'object') continue;

        if (Array.isArray(bookVal)) {
          bookVal.forEach((chArr, chIdx) => {
            if (Array.isArray(chArr)) {
              chArr.forEach((vText, vIdx) => addVerse(book.name, chIdx + 1, vIdx + 1, vText));
            }
          });
        } else {
          for (const [chKey, chVal] of Object.entries(bookVal as Record<string, unknown>)) {
            const chNum = Number(chKey);
            if (!Number.isFinite(chNum) || !chVal || typeof chVal !== 'object') continue;
            if (Array.isArray(chVal)) {
              chVal.forEach((vText, vIdx) => addVerse(book.name, chNum, vIdx + 1, vText));
            } else {
              for (const [vKey, vText] of Object.entries(chVal as Record<string, unknown>)) {
                addVerse(book.name, chNum, Number(vKey), vText);
              }
            }
          }
        }
      }
    }

    const indexedVerseCount = Object.keys(versesMap).length;
    if (indexedVerseCount === 0) {
      throw new Error(
        'Tidak ditemukan ayat Alkitab pada file JSON. Gunakan format indo_tb.json, array { kitab, pasal, ayat, teks }, atau struktur kitab -> pasal -> ayat.'
      );
    }

    return {
      versesMap,
      report: {
        indexedVerseCount,
        bookCount: booksFound.size,
        chapterCount: chaptersFound.size,
        missingBookCount: Math.max(0, 66 - booksFound.size),
        sourceName: fileName
          ? `Alkitab Terjemahan Baru (${fileName})`
          : 'Alkitab Terjemahan Baru (Master Upload)',
        publisher: 'Lembaga Alkitab Indonesia (LAI) — Unggahan Pemilik Studio',
        year: 'TB',
        copyrightStatement:
          'Sumber utama internal Kantor AI 3D (Lantai 1, 2 & 3) untuk verifikasi teks Alkitab lokal.',
      },
    };
  }

  // Variant 5: Plain text (.txt) lines such as "Kejadian 1:1 Pada mulanya..."
  const versesMap: Record<string, string> = {};
  const booksFound = new Set<string>();
  const chaptersFound = new Set<string>();
  const lines = trimmed.split(/\r?\n/);

  const lineRegex = /^([1-3]?\s*[A-Za-zÀ-ÿ-]+(?:\s+[A-Za-zÀ-ÿ-]+){0,2})\s+(\d{1,3}):(\d{1,3})[\s\t\-:|]+(.+)$/;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const match = lineRegex.exec(line);
    if (!match) continue;
    const book = resolveIndonesianBook(match[1]);
    if (!book) continue;
    const chapter = Number(match[2]);
    const verse = Number(match[3]);
    const text = match[4].trim();
    if (!Number.isFinite(chapter) || !Number.isFinite(verse) || chapter < 1 || verse < 1 || !text) {
      continue;
    }
    versesMap[`${book.id}:${chapter}:${verse}`] = text;
    booksFound.add(book.id);
    chaptersFound.add(`${book.id}:${chapter}`);
  }

  const indexedVerseCount = Object.keys(versesMap).length;
  if (indexedVerseCount === 0) {
    throw new Error(
      'Tidak ditemukan baris ayat pada file teks. Gunakan format seperti "Kejadian 1:1 Pada mulanya Allah menciptakan langit dan bumi." atau unggah file .json.'
    );
  }

  return {
    versesMap,
    report: {
      indexedVerseCount,
      bookCount: booksFound.size,
      chapterCount: chaptersFound.size,
      missingBookCount: Math.max(0, 66 - booksFound.size),
      sourceName: fileName
        ? `Alkitab Terjemahan Baru (${fileName})`
        : 'Alkitab Terjemahan Baru (Teks Lokal)',
      publisher: 'Lembaga Alkitab Indonesia (LAI) — Unggahan Pemilik Studio',
      year: 'TB',
      copyrightStatement:
        'Sumber utama internal Kantor AI 3D (Lantai 1, 2 & 3) untuk verifikasi teks Alkitab lokal.',
    },
  };
}

/**
 * Builds the mandatory building-wide Bible-First directive injected into EVERY AI agent
 * across Lantai 1, Lantai 2, and Lantai 3, including exact verbatim verses from the
 * uploaded Terjemahan Baru Master Bible whenever references appear in contextText.
 */
export function buildMasterBibleSystemPolicy(
  db: LocalBibleDatabase | null,
  contextText: string
): MasterBiblePolicyResult {
  const extractedReferences = extractIndonesianBibleReferences(contextText);
  const matchedVerses: Array<{ ref: string; text: string }> = [];

  if (db && extractedReferences.length > 0) {
    for (const ref of extractedReferences.slice(0, 6)) {
      const lookup = lookupLocalBibleReference(db.versesMap, ref);
      for (const verse of lookup.verses) {
        if (!matchedVerses.some((m) => m.ref === verse.ref)) {
          matchedVerses.push(verse);
        }
      }
    }
  }

  const baseRule = [
    'ATURAN MUTLAK SUMBER UTAMA ALKITAB (BERLAKU DI SELURUH LANTAI 1, 2 & 3 KANTOR AI 3D):',
    '1. Alkitab Terjemahan Baru (TB) adalah SATU-SATUNYA sumber utama dan otoritas tertinggi untuk setiap tindakan, naskah, riset, narasi, dan keputusan konten seluruh agen AI.',
    '2. DILARANG KERAS mengarang ayat, mengubah makna firman, mengambil ajaran di luar Alkitab, atau bertindak tanpa dasar teks Alkitab yang sah.',
    '3. Setiap kutipan ayat wajib setia pada Terjemahan Baru (TB) dan selalu cantumkan referensi kitab, pasal, serta ayat yang jelas.',
  ];

  if (db) {
    baseRule.push(
      `4. Master Alkitab Terjemahan Baru AKTIF di server: "${db.report.sourceName}" (${db.report.bookCount} kitab · ${db.report.indexedVerseCount.toLocaleString('id-ID')} ayat terindeks).`
    );
  }

  if (matchedVerses.length > 0) {
    baseRule.push(
      '',
      'KUTIPAN VERBATIM DARI MASTER ALKITAB TERJEMAHAN BARU (WAJIB DIGUNAKAN APA ADANYA):',
      ...matchedVerses.slice(0, 12).map((v) => `- ${v.ref}: "${v.text}"`)
    );
  }

  return {
    policyBlock: baseRule.join('\n'),
    extractedReferences,
    matchedVerses,
    masterActive: Boolean(db && db.report.indexedVerseCount > 0),
  };
}
