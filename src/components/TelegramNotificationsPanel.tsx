import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { auth } from '../firebase/client';
import { TELEGRAM_NOTIFICATIONS_STORAGE_KEY } from '../office/telegramNotifications';
import type { LightingPreset } from '../office/types';

interface TelegramEnvironmentStatus {
  source?: string;
  botTokenConfigured?: boolean;
  chatIdConfigured?: boolean;
  webhookConfigured?: boolean;
  geminiConfigured?: boolean;
  firestoreAdminConfigured?: boolean;
}

async function telegramApiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk dengan akun Google Kantor AI 3D terlebih dahulu.');
  const token = await user.getIdToken();
  return fetch(path, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

export function TelegramNotificationsPanel({ lighting }: { lighting: LightingPreset }) {
  const [enabled, setEnabled] = useState(() => {
    try {
      return window.localStorage.getItem(TELEGRAM_NOTIFICATIONS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [status, setStatus] = useState<TelegramEnvironmentStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isDark = lighting === 'malam';
  const panel = isDark ? 'border-slate-700 bg-[#0f1c31]/85' : 'border-slate-200 bg-white';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const ready = Boolean(status?.botTokenConfigured && status?.chatIdConfigured);

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await telegramApiRequest('/api/telegram/status');
      const data = await response.json() as TelegramEnvironmentStatus & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal membaca status Telegram.');
      setStatus(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat membaca status Telegram.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleTest = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await refreshStatus();
      const response = await telegramApiRequest('/api/telegram/notify', {
        method: 'POST',
        body: JSON.stringify({
          agent: 'Pengaturan Telegram',
          status: 'TES KIRIM',
          detail: 'Koneksi Bot Telegram Kantor AI 3D berhasil diuji.',
        }),
      });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || 'Telegram tidak berhasil mengirim pesan tes.');
      setMessage('Pesan tes berhasil dikirim. Periksa chat Telegram kamu.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tes Telegram gagal.');
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = () => {
    const next = !enabled;
    if (next && !ready) {
      setError('Notifikasi belum bisa diaktifkan. Isi TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID di Netlify Environment Variables terlebih dahulu.');
      return;
    }
    try {
      window.localStorage.setItem(TELEGRAM_NOTIFICATIONS_STORAGE_KEY, String(next));
    } catch {
      setError('Browser tidak dapat menyimpan status Notifikasi Telegram.');
      return;
    }
    setEnabled(next);
    setMessage(next ? 'Notifikasi keluar diaktifkan pada browser ini.' : 'Notifikasi keluar dinonaktifkan pada browser ini.');
    setError('');
  };

  const statusRow = (label: string, configured: boolean | undefined) => (
    <div className="flex items-center justify-between gap-3 rounded-md border border-slate-500/20 px-3 py-2">
      <span className="text-[11px] font-medium">{label}</span>
      <span className={'text-[10px] font-semibold ' + (configured ? 'text-emerald-500' : 'text-amber-500')}>
        {configured ? 'Tersedia' : 'Belum diatur'}
      </span>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className={'rounded-lg border p-3 ' + panel}>
        <div className="flex items-start gap-2">
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-bold">Telegram · Kontrol Dua Arah</h3>
            <p className={'mt-1 text-[11px] leading-relaxed ' + muted}>
              Semua Bot Token, Chat ID, Gemini API Key, dan kredensial Firebase untuk webhook dibaca dari Environment Variables Netlify. Tidak ada kredensial Telegram yang disimpan di browser atau Firestore.
            </p>
          </div>
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {statusRow('TELEGRAM_BOT_TOKEN', status?.botTokenConfigured)}
          {statusRow('TELEGRAM_CHAT_ID / ALLOWED_CHAT_ID', status?.chatIdConfigured)}
          {statusRow('Webhook secret + allowed chat', status?.webhookConfigured)}
          {statusRow('GEMINI_API_KEY', status?.geminiConfigured)}
          {statusRow('Firebase Admin + Owner UID', status?.firestoreAdminConfigured)}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void refreshStatus()}
            disabled={loading || busy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-500/30 px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={'h-3.5 w-3.5 ' + (loading ? 'animate-spin' : '')} />
            Periksa Status
          </button>
          <button
            type="button"
            onClick={() => void handleTest()}
            disabled={busy || loading || !ready}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Tes Kirim Pesan
          </button>
          <button
            type="button"
            onClick={toggleEnabled}
            disabled={busy}
            aria-pressed={enabled}
            className={'inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold ' + (enabled ? 'border-emerald-500/40 text-emerald-600' : 'border-slate-500/30')}
          >
            {enabled ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
            {enabled ? 'Notifikasi Keluar Aktif' : 'Notifikasi Keluar Nonaktif'}
          </button>
        </div>
      </div>

      <div className={'rounded-lg border p-3 ' + panel}>
        <p className="text-xs font-semibold">Perintah yang dapat dikirim dari Telegram</p>
        <div className={'mt-2 space-y-1 text-[11px] ' + muted}>
          <p><code>/status</code> — status AI Cloud dan antrean tugas.</p>
          <p><code>/renungan [tema]</code> — buat draf Daily Faith dan judul SEO ID/EN/ES.</p>
          <p><code>/ide [nama_channel]</code> — buat lima ide judul video.</p>
          <p><code>/setujui [id_tugas]</code> — setujui draf agar masuk tahap Dalam Produksi.</p>
          <p><code>/bantu</code> — daftar perintah.</p>
        </div>
        <p className={'mt-3 text-[10px] leading-relaxed ' + muted}>
          Untuk mengatur token dan webhook, buka Netlify → Site configuration → Environment variables. Lihat panduan Telegram Webhook di dokumentasi repository.
        </p>
        <a
          href="https://app.netlify.com/"
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex text-[11px] font-semibold text-sky-500 hover:underline"
        >
          Buka Netlify Environment Variables
        </a>
      </div>

      {message && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] text-emerald-600">
          <CheckCircle2 className="h-4 w-4 shrink-0" />{message}
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/5 p-2.5 text-[11px] text-rose-600">
          <AlertCircle className="h-4 w-4 shrink-0" />{error}
        </div>
      )}
    </div>
  );
}
