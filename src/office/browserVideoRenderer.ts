export interface BrowserVideoRenderOptions {
  imageDataUrl: string;
  audioDataUrl: string;
  title?: string;
  verseText?: string;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export const VIDEO_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export function pickSupportedVideoMimeType(isSupported: (mimeType: string) => boolean): string | null {
  return VIDEO_MIME_CANDIDATES.find((candidate) => isSupported(candidate)) ?? null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gambar latar tidak dapat dibuka di browser.'));
    image.src = src;
  });
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? line + ' ' + word : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines.slice(0, 5);
}

export async function renderSingleImageNarration(options: BrowserVideoRenderOptions): Promise<Blob> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Browser ini belum mendukung MediaRecorder untuk merakit video.');
  }
  const image = await loadImage(options.imageDataUrl);
  const audio = new Audio(options.audioDataUrl);
  audio.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    if (audio.readyState >= 1 && Number.isFinite(audio.duration)) return resolve();
    audio.onloadedmetadata = () => resolve();
    audio.onerror = () => reject(new Error('Audio narasi tidak dapat dibaca browser.'));
  });
  const durationSec = audio.duration;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('Durasi audio narasi tidak valid.');
  if (durationSec > 240) throw new Error('Renderer renungan membatasi durasi hingga 4 menit agar tidak membebani perangkat.');
  if (options.signal?.aborted) throw new Error('Proses render dibatalkan.');

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas browser tidak tersedia.');
  const canvasStream = canvas.captureStream(30);
  const AudioContextClass = window.AudioContext;
  const audioContext = new AudioContextClass();
  const source = audioContext.createMediaElementSource(audio);
  const audioDestination = audioContext.createMediaStreamDestination();
  source.connect(audioDestination);
  source.connect(audioContext.destination);
  audioDestination.stream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));

  const mimeType = pickSupportedVideoMimeType((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    await audioContext.close();
    throw new Error('Browser tidak mendukung format MP4/WebM yang diperlukan untuk merekam video.');
  }
  const recorder = new MediaRecorder(canvasStream, { mimeType });
  const chunks: BlobPart[] = [];
  let raf = 0;
  let ended = false;
  let rejectRender: (reason?: unknown) => void = () => undefined;
  const stopTracks = () => canvasStream.getTracks().forEach((track) => track.stop());

  const draw = (elapsed: number) => {
    const width = canvas.width;
    const height = canvas.height;
    const scale = Math.max(width / image.width, height / image.height) * (1 + Math.min(0.035, elapsed / durationSec * 0.035));
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const offsetX = (width - drawWidth) / 2;
    const offsetY = (height - drawHeight) / 2;
    ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
    const shade = ctx.createLinearGradient(0, height * 0.48, 0, height);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.78)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, height * 0.45, width, height * 0.55);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 6;
    const title = (options.title || 'Renungan Hari Ini').slice(0, 100);
    ctx.font = '600 34px Arial, sans-serif';
    ctx.fillText(title, width / 2, height * 0.72, width - 90);
    ctx.font = '26px Arial, sans-serif';
    const verseLines = wrapCanvasText(ctx, options.verseText || '', width - 100);
    verseLines.forEach((line, index) => ctx.fillText(line, width / 2, height * 0.72 + 52 + index * 38, width - 90));
    ctx.shadowBlur = 0;
  };

  return new Promise<Blob>((resolve, reject) => {
    rejectRender = reject;
    const onAbort = () => {
      if (recorder.state !== 'inactive') recorder.stop();
      reject(new Error('Proses render dibatalkan.'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => {
      ended = true;
      cancelAnimationFrame(raf);
      stopTracks();
      void audioContext.close();
      reject(new Error('MediaRecorder gagal menyatukan gambar dan audio.'));
    };
    recorder.onstop = () => {
      ended = true;
      cancelAnimationFrame(raf);
      options.signal?.removeEventListener('abort', onAbort);
      stopTracks();
      void audioContext.close();
      if (chunks.length === 0) return reject(new Error('Browser tidak menghasilkan file video.'));
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    };
    const start = performance.now();
    const animate = () => {
      if (ended) return;
      const elapsed = Math.max(0, (performance.now() - start) / 1000);
      draw(elapsed);
      options.onProgress?.(Math.min(99, Math.round((elapsed / durationSec) * 100)));
      raf = requestAnimationFrame(animate);
    };
    draw(0);
    raf = requestAnimationFrame(animate);
    void audioContext.resume().then(() => {
      recorder.start(1000);
      return audio.play();
    }).catch((error) => {
      if (recorder.state !== 'inactive') recorder.stop();
      rejectRender(error instanceof Error ? error : new Error('Audio browser tidak dapat diputar.'));
    });
    audio.onended = () => {
      options.onProgress?.(100);
      if (recorder.state !== 'inactive') recorder.stop();
    };
  });
}
