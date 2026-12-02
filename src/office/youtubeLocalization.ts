export const PUBLISHING_LANGUAGES = ['id', 'en', 'es'] as const;

export type PublishingLanguage = (typeof PUBLISHING_LANGUAGES)[number];
export type DefaultPublishingLanguage = 'id' | 'en';

export interface YoutubeLocalizedText {
  title: string;
  description: string;
}

export type YoutubeLocalizations = Partial<Record<PublishingLanguage, YoutubeLocalizedText>>;
export type YoutubeSubtitleTracks = Partial<Record<PublishingLanguage, string>>;

export interface TimedNarrationScene {
  startSec: number;
  endSec: number;
  narrationText: string;
}

function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const secs = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return [hours, minutes, secs].map((value) => String(value).padStart(2, '0')).join(':') +
    ',' + String(millis).padStart(3, '0');
}

function splitIntoCueChunks(value: string, maxChars = 84): string[] {
  const words = value.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > maxChars) {
      if (current) chunks.push(current);
      current = '';
      for (let offset = 0; offset < word.length; offset += maxChars) {
        chunks.push(word.slice(offset, offset + maxChars));
      }
      continue;
    }
    const candidate = current ? current + ' ' + word : word;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function wrapCue(value: string, lineLength = 42): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > lineLength) {
      if (current) lines.push(current);
      current = '';
      for (let offset = 0; offset < word.length; offset += lineLength) {
        lines.push(word.slice(offset, offset + lineLength));
      }
      continue;
    }
    const candidate = current ? current + ' ' + word : word;
    if (candidate.length > lineLength && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  // splitIntoCueChunks keeps each cue <= 84 characters, so no cue needs more than 2 lines.
  return lines.slice(0, 2);
}

/**
 * Build UTF-8 SubRip tracks from translations aligned to the same scene timeline.
 * Long scene translations are split into additional cues inside that scene interval,
 * preserving every word while keeping each cue to at most two ~42-character lines.
 */
export function buildLocalizedSrt(
  scenes: TimedNarrationScene[],
  translations: Partial<Record<PublishingLanguage, string[]>>,
): YoutubeSubtitleTracks {
  const result: YoutubeSubtitleTracks = {};
  for (const language of PUBLISHING_LANGUAGES) {
    const segments = translations[language];
    if (!Array.isArray(segments) || segments.length === 0) continue;
    const cues: string[] = [];
    let cueNumber = 1;
    scenes.forEach((scene, index) => {
      const text = String(segments[index] ?? scene.narrationText ?? '').trim();
      if (!text) return;
      const chunks = splitIntoCueChunks(text);
      const sceneStart = Math.max(0, Number(scene.startSec) || 0);
      const sceneEnd = Math.max(sceneStart + 0.1, Number(scene.endSec) || sceneStart + 1);
      const interval = (sceneEnd - sceneStart) / Math.max(1, chunks.length);
      chunks.forEach((chunk, chunkIndex) => {
        const start = sceneStart + interval * chunkIndex;
        const end = chunkIndex === chunks.length - 1 ? sceneEnd : sceneStart + interval * (chunkIndex + 1);
        cues.push(
          String(cueNumber++) + '\n' +
          formatSrtTimestamp(start) + ' --> ' + formatSrtTimestamp(end) + '\n' +
          wrapCue(chunk).join('\n')
        );
      });
    });
    if (cues.length > 0) result[language] = cues.join('\n\n') + '\n';
  }
  return result;
}

export interface SrtValidationResult {
  valid: boolean;
  error?: string;
}

export function validateSrtContent(input: string): SrtValidationResult {
  const normalized = input.replace(/\\r\\n?/g, '\\n').trim();
  if (!normalized) return { valid: false, error: 'Isi subtitle kosong.' };
  const blocks = normalized.split(/\\n{2,}/);
  let previousEnd = -1;
  for (let index = 0; index < blocks.length; index += 1) {
    const lines = blocks[index].split('\\n');
    if (lines.length < 3 || !/^\\d+$/.test(lines[0].trim())) {
      return { valid: false, error: `Cue SRT nomor ${index + 1} tidak memiliki nomor dan timestamp yang benar.` };
    }
    const match = /^(\\d{2}):(\\d{2}):(\\d{2}),(\\d{3}) --> (\\d{2}):(\\d{2}):(\\d{2}),(\\d{3})$/.exec(lines[1].trim());
    if (!match) return { valid: false, error: `Timestamp pada cue ${index + 1} tidak valid.` };
    const start = (((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000) + Number(match[4]);
    const end = (((Number(match[5]) * 60 + Number(match[6])) * 60 + Number(match[7])) * 1000) + Number(match[8]);
    if (end <= start || start < previousEnd) return { valid: false, error: `Urutan waktu cue ${index + 1} tidak valid atau tumpang tindih.` };
    previousEnd = end;
    const textLines = lines.slice(2);
    if (textLines.length < 1 || textLines.length > 2 || textLines.some((line) => !line.trim() || line.length > 42)) {
      return { valid: false, error: `Cue ${index + 1} harus berisi maksimal dua baris, masing-masing sekitar 42 karakter.` };
    }
  }
  return { valid: true };
}

export function getDefaultLocalization(
  localizations: YoutubeLocalizations,
  language: DefaultPublishingLanguage,
): YoutubeLocalizedText | null {
  const entry = localizations[language];
  if (!entry) return null;
  const title = String(entry.title ?? '').trim().slice(0, 100);
  const description = String(entry.description ?? '').trim().slice(0, 5000);
  return title && description ? { title, description } : null;
}
