import { useEffect, useState } from 'react';
import { AlertCircle, Clapperboard, Loader2 } from 'lucide-react';
import { renderSingleImageNarration } from '../office/browserVideoRenderer';
import type { AssembledVideoArtifact } from '../office/productionPipeline';

import { beginPwaUpdateBlocker } from '../pwa/updateSafety';

interface BrowserVideoRendererProps {
  imageDataUrl?: string;
  audioDataUrl?: string;
  title: string;
  verseText: string;
  durationSeconds: number;
  disabled?: boolean;
  onRendered: (artifact: AssembledVideoArtifact) => void;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Browser gagal membaca hasil video.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('File video tidak valid.'));
    reader.readAsDataURL(blob);
  });
}

export function BrowserVideoRenderer({
  imageDataUrl, audioDataUrl, title, verseText, durationSeconds, disabled = false, onRendered,
}: BrowserVideoRendererProps) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) return;
    return beginPwaUpdateBlocker('browser-video-render');
  }, [busy]);

  const render = async () => {
    if (!imageDataUrl) { setError('Gambar latar renungan belum tersedia.'); return; }
    if (!audioDataUrl) { setError('Audio narasi Cloud belum tersedia.'); return; }
    setBusy(true); setProgress(0); setError(null);
    try {
      const blob = await renderSingleImageNarration({
        imageDataUrl, audioDataUrl, title, verseText,
        onProgress: setProgress,
      });
      const dataUrl = await blobToDataUrl(blob);
      onRendered({
        dataUrl, mimeType: blob.type || 'video/webm',
        totalDurationSec: durationSeconds, sceneCount: 1, hasAudio: true,
        fileSizeBytes: blob.size, createdAt: new Date().toISOString(),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Browser Video Renderer gagal.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold">Browser Video Renderer · Daily Faith</p>
          <p className="mt-0.5 text-[10px] opacity-70">Canvas + MediaRecorder · 1 gambar latar + audio narasi + teks ayat</p>
        </div>
        <button type="button" onClick={() => void render()} disabled={disabled || busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clapperboard className="h-3.5 w-3.5" />}
          {busy ? 'Merender ' + progress + '%' : 'Render Ulang di Browser'}
        </button>
      </div>
      {busy && <div className="h-1.5 overflow-hidden rounded-full bg-slate-500/20"><div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: progress + '%' }} /></div>}
      {error && <p role="alert" className="flex items-start gap-1.5 text-[11px] text-rose-500"><AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />{error}</p>}
    </div>
  );
}
