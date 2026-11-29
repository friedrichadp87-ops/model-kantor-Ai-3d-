export const SETUP_GUIDE_STORAGE_KEY = 'kantor_ai_setup_guide_dismissed_v1';
export const AI_STUDIO_API_KEY_URL = 'https://aistudio.google.com/apikey';
export const FIREBASE_CONSOLE_BASE_URL = 'https://console.firebase.google.com';

export interface SetupGuideStep {
  id: 'get-gemini-key' | 'set-secrets' | 'sync-firebase';
  stepNumber: number;
  title: string;
  summary: string;
  bullets: string[];
}

export const SETUP_GUIDE_STEPS: readonly SetupGuideStep[] = [
  {
    id: 'get-gemini-key',
    stepNumber: 1,
    title: 'Dapatkan Gemini API Key dari Google AI Studio',
    summary: 'Buat kunci API gratis atau berbayar yang terhubung ke project Google Cloud / Firebase Anda.',
    bullets: [
      'Buka halaman Google AI Studio API Keys (aistudio.google.com/apikey) lalu login menggunakan akun Google Anda.',
      'Klik tombol "Create API key", lalu pilih project Google Cloud yang terhubung dengan Firebase Anda (misal: kantor-ai-agent-creator).',
      'Salin kunci API yang tampil (diawali huruf AIza...) dan simpan di tempat aman — jangan dibagikan ke publik atau dimasukkan ke kode browser.',
    ],
  },
  {
    id: 'set-secrets',
    stepNumber: 2,
    title: 'Masukkan API Key di Pengaturan Kantor AI 3D',
    summary: 'Kelola semua API Key dari satu menu aplikasi. Tidak perlu membuat Environment Variables Netlify atau mengisi AI Studio Secrets.',
    bullets: [
      'Buka Pengaturan → API Key Manager. Masukkan Gemini API Key utama; tiga kolom khusus lantai boleh dikosongkan bila memakai satu key untuk semua lantai.',
      'Masukkan ElevenLabs API Key pada bagian ElevenLabs bila ingin memakai layanan suara tersebut. Edge-TTS dan Ollama lokal tidak memerlukan API Key.',
      'Tekan Simpan Semua API Key. Kunci disimpan di ruang Firestore milik akun Google Anda; status tersimpan ditampilkan tanpa menyalin kembali nilai kuncinya ke layar.',
    ],
  },
  {
    id: 'sync-firebase',
    stepNumber: 3,
    title: 'Sinkronkan Akun Firebase & Uji Koneksi di Kantor AI',
    summary: 'Hubungkan akun Anda ke project Firebase agar Master Alkitab TB, template, dan antrean konten tersimpan di cloud.',
    bullets: [
      'Klik tombol "Masuk Firebase" di bagian bawah sidebar kiri, lalu login dengan akun Google yang terdaftar pada project Firebase Anda.',
      'Buka Pengaturan → API Key Manager untuk memastikan status Gemini sudah Tersimpan, lalu buka tab Gemini API untuk menguji koneksi.',
      'Setelah terhubung, unggah 1 file Master Alkitab Terjemahan Baru (.json/.txt) di menu Lantai 1–3 agar otomatis tersimpan di Cloud Firestore untuk semua perangkat.',
    ],
  },
] as const;

export function shouldAutoOpenSetupGuide(options: {
  dismissedFlag: string | null;
  searchQuery: string;
}): boolean {
  const params = new URLSearchParams(options.searchQuery || '');
  if (params.get('autostart') === '1') {
    return false;
  }
  return options.dismissedFlag !== 'true';
}

export function computeChecklistProgress(
  checkedIds: readonly string[],
  totalSteps = SETUP_GUIDE_STEPS.length
): { completed: number; total: number; percent: number } {
  const safeTotal = Math.max(1, totalSteps);
  const uniqueValid = new Set(
    checkedIds.filter((id) => SETUP_GUIDE_STEPS.some((step) => step.id === id))
  );
  const completed = Math.min(safeTotal, uniqueValid.size);
  return {
    completed,
    total: safeTotal,
    percent: Math.round((completed / safeTotal) * 100),
  };
}

export function readSetupGuideDismissed(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(SETUP_GUIDE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeSetupGuideDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (dismissed) {
      window.localStorage.setItem(SETUP_GUIDE_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(SETUP_GUIDE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}
