import type { ShortsChannelId } from '../office/shortsFactory';
import { auth } from './client';
import type { PipelineYoutubeMetadata } from '../office/productionPipeline';
import { validateSrtContent } from '../office/youtubeLocalization';
import { laporKantorAI } from '../office/telegramNotifications';

export interface YoutubeUploadOptions {
  channelId: ShortsChannelId;
  videoDataUrl: string;
  metadata: PipelineYoutubeMetadata;
  privacyStatus: 'private' | 'unlisted' | 'public';
  runId: string;
  workerBaseUrl: string;
  automatic: boolean;
  onProgress?: (percent: number) => void;
}

export interface YoutubeUploadResult {
  videoId: string;
  videoUrl: string;
  title: string;
  subtitleStatuses: Record<string, { status: string; error?: string }>;
  warnings: string[];
  historyWarning?: string;
}

interface WorkerUploadResponse {
  status?: string;
  upload?: {
    videoId?: string;
    videoUrl?: string;
    title?: string;
    subtitleStatuses?: Record<string, { status: string; error?: string }>;
    warnings?: string[];
  };
  message?: string;
  warnings?: string[];
}

async function readWorkerJson(response: Response): Promise<WorkerUploadResponse> {
  return response.json().catch(() => ({})) as Promise<WorkerUploadResponse>;
}

export async function uploadVideoToYoutube(options: YoutubeUploadOptions): Promise<YoutubeUploadResult> {
  void laporKantorAI('SEO Publisher / YouTube Uploader', 'DIMULAI', 'Upload YouTube dimulai untuk kanal ' + options.channelId + ' · Run ' + options.runId);
  try {
  const languages = options.metadata.multilingualEnabled ? ['id', 'en', 'es'] as const : [options.metadata.defaultLanguage];
  for (const language of languages) {
    const localized = options.metadata.localizations[language];
    if (!localized?.title?.trim() || !localized.description?.trim()) {
      throw new Error(`Judul dan deskripsi ${language.toUpperCase()} wajib diisi sebelum upload.`);
    }
    const srt = options.metadata.subtitles[language] ?? '';
    const validation = validateSrtContent(srt);
    if (!validation.valid) throw new Error(`Subtitle ${language.toUpperCase()} tidak valid: ${validation.error}`);
  }
  const videoBlob = await (await fetch(options.videoDataUrl)).blob();
  if (!videoBlob.size || !videoBlob.type.startsWith('video/')) {
    throw new Error('File video final tidak valid atau kosong.');
  }
  if (videoBlob.size > 2 * 1024 * 1024 * 1024) {
    throw new Error('Ukuran video melebihi batas transfer Windows Production Worker 2 GB.');
  }

  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Kantor AI berakhir. Masuk kembali sebelum upload YouTube.');
  const firebaseToken = await user.getIdToken();
  const workerBase = options.workerBaseUrl.trim().replace(/\/+$/, '');
  if (!workerBase) {
    throw new Error('Alamat Windows Production Worker belum diatur. Masukkan URL Worker pada Pengaturan Provider / Edge-TTS.');
  }
  let parsedWorkerUrl: URL;
  try {
    parsedWorkerUrl = new URL(workerBase);
  } catch {
    throw new Error('Alamat Windows Production Worker tidak valid.');
  }
  if (parsedWorkerUrl.protocol !== 'https:' && parsedWorkerUrl.hostname !== 'localhost' && parsedWorkerUrl.hostname !== '127.0.0.1') {
    throw new Error('Koneksi Windows Production Worker jarak jauh harus menggunakan HTTPS.');
  }

  const authHeaders = { Authorization: 'Bearer ' + firebaseToken };
  options.onProgress?.(5);
  const stageResponse = await fetch(workerBase + '/api/youtube/upload/file', {
    method: 'POST',
    mode: 'cors',
    headers: { ...authHeaders, 'Content-Type': videoBlob.type || 'video/mp4' },
    body: videoBlob,
  });
  const stageData = await readWorkerJson(stageResponse);
  const videoPath = typeof (stageData as { videoPath?: unknown }).videoPath === 'string'
    ? String((stageData as { videoPath: string }).videoPath)
    : '';
  if (!stageResponse.ok || !videoPath) {
    throw new Error(stageData.message || 'Windows Worker tidak berhasil menerima file MP4.');
  }

  options.onProgress?.(55);
  const uploadPayload = {
    channelId: options.channelId,
    videoPath,
    privacyStatus: options.privacyStatus,
    defaultLanguage: options.metadata.defaultLanguage,
    defaultAudioLanguage: options.metadata.defaultAudioLanguage,
    tags: options.metadata.tags,
    localizations: options.metadata.localizations,
    subtitles: options.metadata.subtitles,
    madeForKids: options.metadata.madeForKids,
    runId: options.runId,
    automatic: options.automatic,
  };
  const uploadResponse = await fetch(workerBase + '/api/youtube/upload', {
    method: 'POST',
    mode: 'cors',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(uploadPayload),
  });
  const uploadData = await readWorkerJson(uploadResponse);
  const upload = uploadData.upload;
  if (!uploadResponse.ok || uploadData.status !== 'uploaded' || !upload?.videoId) {
    throw new Error(uploadData.message || 'Windows Worker gagal mengunggah video ke YouTube.');
  }

  options.onProgress?.(90);
  const title = String(upload.title || options.metadata.seoTitle).slice(0, 100);
  const videoUrl = String(upload.videoUrl || `https://www.youtube.com/watch?v=${upload.videoId}`);
  const subtitleStatuses = upload.subtitleStatuses || {};
  const warnings = Array.isArray(upload.warnings) ? upload.warnings.map(String) : [];
  const historyResponse = await fetch('/api/youtube/uploads/record', {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channelId: options.channelId,
      videoId: upload.videoId,
      title,
      description: options.metadata.localizations[options.metadata.defaultLanguage]?.description || options.metadata.description,
      privacyStatus: options.privacyStatus,
      status: warnings.length ? 'uploaded_with_warnings' : 'uploaded',
      runId: options.runId,
      localizations: options.metadata.localizations,
      defaultLanguage: options.metadata.defaultLanguage,
      defaultAudioLanguage: options.metadata.defaultAudioLanguage,
      subtitleStatuses,
      warnings,
    }),
  });
  let historyWarning: string | undefined;
  if (!historyResponse.ok) {
    const historyError = await historyResponse.json().catch(() => ({})) as { error?: string };
    historyWarning = 'Video sudah terunggah, tetapi riwayat Firestore gagal disimpan: ' + (historyError.error || historyResponse.statusText);
  }
  options.onProgress?.(100);
  void laporKantorAI('SEO Publisher / YouTube Uploader', 'SELESAI', 'Video berhasil diunggah: ' + videoUrl + ' · ' + title);
  return {
    videoId: upload.videoId,
    videoUrl,
    title,
    subtitleStatuses,
    warnings,
    historyWarning,
  };
  } catch (error) {
    void laporKantorAI('SEO Publisher / YouTube Uploader', 'GAGAL', error instanceof Error ? error.message : 'Upload YouTube gagal karena kesalahan yang tidak diketahui.');
    throw error;
  }
}
