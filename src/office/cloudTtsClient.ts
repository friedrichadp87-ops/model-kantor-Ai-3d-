import { auth } from '../firebase/client';
import type { ShortsChannelId } from './shortsFactory';

export interface CloudTtsOptions {
  channelId: ShortsChannelId;
  voiceId?: string;
  modelId?: 'eleven_multilingual_v2' | 'eleven_flash_v2_5';
  stability?: number;
  similarityBoost?: number;
  gender?: 'male' | 'female' | 'neutral';
  openAiTtsModel?: 'tts-1' | 'gpt-4o-mini-tts';
}

interface CloudTtsResponse {
  dataUrl?: string;
  error?: string;
  providerUsed?: string;
  modelUsed?: string;
}

/** Split long narration into API-safe chunks, preferring sentence boundaries. */
export function splitCloudTtsText(input: string, maxLength = 3800): string[] {
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text) return [];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > maxLength) {
    let cut = Math.max(
      rest.lastIndexOf('. ', maxLength),
      rest.lastIndexOf('! ', maxLength),
      rest.lastIndexOf('? ', maxLength),
      rest.lastIndexOf('; ', maxLength),
    );
    if (cut < Math.floor(maxLength * 0.55)) cut = rest.lastIndexOf(' ', maxLength);
    if (cut < 1) cut = maxLength;
    else if (/[.!?;]/.test(rest[cut])) cut += 1;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function asDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Browser gagal menyiapkan file audio Cloud.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Format audio Cloud tidak dapat dibaca.'));
    reader.readAsDataURL(blob);
  });
}

export async function generateCloudNarration(
  text: string,
  options: CloudTtsOptions,
): Promise<{ dataUrl: string; providerUsed: string[]; chunkCount: number }> {
  const chunks = splitCloudTtsText(text);
  if (!chunks.length) throw new Error('Naskah narasi kosong.');
  const audioBlobs: Blob[] = [];
  const providers = new Set<string>();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk ke Firebase terlebih dahulu untuk menggunakan Cloud TTS.');
  const token = await user.getIdToken();
  for (let index = 0; index < chunks.length; index += 1) {
    const response = await fetch('/api/cloud-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...options, text: chunks[index] }),
    });
    const data = await response.json() as CloudTtsResponse;
    if (!response.ok || !data.dataUrl) {
      throw new Error(data.error || 'Provider Cloud TTS gagal menghasilkan audio pada bagian ' + (index + 1) + '.');
    }
    providers.add(data.providerUsed || 'cloud-tts');
    const part = await fetch(data.dataUrl);
    if (!part.ok) throw new Error('Browser gagal membaca bagian audio ke-' + (index + 1) + '.');
    audioBlobs.push(await part.blob());
  }
  const combined = new Blob(audioBlobs, { type: 'audio/mpeg' });
  return { dataUrl: await asDataUrl(combined), providerUsed: Array.from(providers), chunkCount: chunks.length };
}
