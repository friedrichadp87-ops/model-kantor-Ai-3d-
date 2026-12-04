import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Bell, CheckCircle2, Eye, EyeOff, Loader2, Save, Send, ShieldCheck, ToggleLeft, ToggleRight } from 'lucide-react';
import { auth } from '../firebase/client';
import { TELEGRAM_NOTIFICATIONS_STORAGE_KEY } from '../office/telegramNotifications';
import type { LightingPreset } from '../office/types';

interface SecretItemStatus {
  configured: boolean;
  source: 'app' | 'environment' | 'missing';
}
interface TelegramStatusResponse {
  storageReady?: boolean;
  secrets?: {
    TELEGRAM_BOT_TOKEN?: SecretItemStatus;
    TELEGRAM_CHAT_ID?: SecretItemStatus;
  };
  ok?: boolean;
  error?: string;
}
interface ApiResult {
  ok?: boolean;
  error?: string;
  secrets?: TelegramStatusResponse['secrets'];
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
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [enabled, setEnabled] = useState(() => {
    try { return window.localStorage.getItem(TELEGRAM_NOTIFICATIONS_STORAGE_KEY) === 'true'; }
    catch { return false; }
  });
  const [status, setStatus] = useState<TelegramStatusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isDark = lighting === 'malam';
  const panel = isDark ? 'border-slate-700 bg-[#0f1c31]/85' : 'border-slate-200 bg-white';
  const input = isDark
    ? 'border-slate-700 bg-[#0e1a2e] text-slate-100 placeholder:text-slate-500'
    : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const botConfigured = status?.secrets?.TELEGRAM_BOT_TOKEN?.configured === true;
  const chatConfigured = status?.secrets?.TELEGRAM_CHAT_ID?.configured === true;
  const ready = botConfigured && chatConfigured;

  const refreshStatus = useCallback(async () => {
    try {
      const response = await telegramApiRequest('/api/providers/secrets/status');
      const data = await response.json() as TelegramStatusResponse;
      if (!response.ok) throw new Error(data.error || 'Gagal membaca status pengaturan Telegram.');
      setStatus(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat membaca status Telegram.');
    }
  }, []);

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);

  const saveCredentials = async (): Promise<void> => {
    const secrets: Record<string, string> = {};
    if (botToken.trim()) secrets.TELEGRAM_BOT_TOKEN = botToken.trim();
    if (chatId.trim()) secrets.TELEGRAM_CHAT_ID = chatId.trim();
    if (Object.keys(secrets).length === 0) return;

    const response = await telegramApiRequest('/api/providers/secrets', {
      method: 'POST',
      body: JSON.stringify({ secrets }),
    });
    const data = await response.json() as ApiResult;
    if (!response.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi Telegram.');
    setStatus({ storageReady: true, secrets: data.secrets });
    setBotToken('');
    setChatId('');
  };

  const handleSave = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (!botToken.trim() && !chatId.trim()) {
        setMessage('Tidak ada perubahan. Token yang tersimpan tidak ditampilkan kembali demi keamanan.');
      } else {
        await saveCredentials();
        await refreshStatus();
        setMessage('Konfigurasi Telegram disimpan di Firestore privat akun Google.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan konfigurasi Telegram.');
    } finally { setBusy(false); }
  };

  const handleTest = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (botToken.trim() || chatId.trim()) {
        await saveCredentials();
        await refreshStatus();
      }
      const response = await telegramApiRequest('/api/telegram/notify', {
        method: 'POST',
        body: JSON.stringify({
          agent: 'Pengaturan Telegram',
          status: 'TES KIRIM',
          detail: 'Koneksi Bot Telegram Kantor AI 3D berhasil diuji.',
        }),
      });
      const data = await response.json() as ApiResult;
      if (!response.ok || !data.ok) throw new Error(data.error || 'Telegram tidak berhasil mengirim pesan tes.');
      setMessage('Pesan tes berhasil dikirim. Periksa chat Telegram kamu.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tes Telegram gagal.');
    } finally { setBusy(false); }
  };

  const toggleEnabled = () => {
    const next = !enabled;
    if (next && !ready) {
      setError('Simpan Bot Token dan Chat ID terlebih dahulu, atau pastikan keduanya sudah tersedia dari Environment Netlify.');
      return;
    }
    try { window.localStorage.setItem(TELEGRAM_NOTIFICATIONS_STORAGE_KEY, String(next)); }
    catch { setError('Browser tidak dapat menyimpan status Notifikasi Telegram.'); return; }
    setEnabled(next);
    setMessage(next ? 'Notifikasi Telegram diaktifkan pada browser ini.' : 'Notifikasi Telegram dinonaktifkan pada browser ini.');
    setError('');
  };

  const sourceLabel = (item?: SecretItemStatus) =>
    item?.source === 'app' ? 'Tersimpan di Firestore privat' :
    item?.source === 'environment' ? 'Environment Netlify' : 'Belum diatur';

  return (
    <div className="space-y-3">
      <div className={'rounded-lg border p-3 ' + panel}>
        <div className="flex items-start gap-2">
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-bold">Notifikasi Telegram · Laporan Aktivitas Kantor</h3>
            <p className={'mt-1 text-[11px] leading-relaxed ' + muted}>
              Bot Token disimpan di vault Firestore privat akun Google. Token tidak disimpan di localStorage, tidak ditampilkan kembali, dan tidak dimasukkan ke source code atau GitHub. Status aktif/nonaktif disimpan lokal pada browser ini.
            </p>
          </div>
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-md border border-slate-500/20 p-2">
            <div className="text-[11px] font-semibold">Bot Token</div>
            <div className={'mt-1 text-[10px] ' + muted}>{sourceLabel(status?.secrets?.TELEGRAM_BOT_TOKEN)}</div>
          </div>
          <div className="rounded-md border border-slate-500/20 p-2">
            <div className="text-[11px] font-semibold">Chat ID</div>
            <div className={'mt-1 text-[10px] ' + muted}>{sourceLabel(status?.secrets?.TELEGRAM_CHAT_ID)}</div>
          </div>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-[11px] font-semibold">Bot Token</span>
          <span className="flex gap-1.5">
            <input
              type={showToken ? 'text' : 'password'}
              autoComplete="new-password"
              value={botToken}
              onChange={(event) => setBotToken(event.target.value)}
              placeholder={botConfigured ? 'Token sudah tersimpan · isi hanya jika ingin mengganti' : 'Tempel Bot Token dari BotFather'}
              className={'min-w-0 flex-1 rounded-md border px-2.5 py-2 text-xs ' + input}
            />
            <button type="button" onClick={() => setShowToken((value) => !value)} className="rounded-md border border-slate-500/30 px-2" aria-label={showToken ? 'Sembunyikan token' : 'Tampilkan token'}>
              {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </span>
        </label>
        <label className="mt-2 block">
          <span className="mb-1 block text-[11px] font-semibold">Chat ID</span>
          <input
            value={chatId}
            onChange={(event) => setChatId(event.target.value)}
            placeholder={chatConfigured ? 'Chat ID sudah tersimpan · isi hanya jika ingin mengganti' : 'Contoh: 123456789 atau -100123456789'}
            className={'w-full rounded-md border px-2.5 py-2 text-xs ' + input}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleSave()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Simpan
          </button>
          <button type="button" onClick={() => void handleTest()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md border border-slate-500/30 px-3 py-2 text-xs font-semibold disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Tes Kirim Pesan
          </button>
          <button type="button" onClick={toggleEnabled} disabled={busy} aria-pressed={enabled} className={'inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold ' + (enabled ? 'border-emerald-500/40 text-emerald-600' : 'border-slate-500/30')}>
            {enabled ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
            {enabled ? 'Notifikasi Aktif' : 'Notifikasi Nonaktif'}
          </button>
        </div>
      </div>
      {message && <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] text-emerald-600"><CheckCircle2 className="h-4 w-4 shrink-0" />{message}</div>}
      {error && <div className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/5 p-2.5 text-[11px] text-rose-600"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      <div className={'text-[10px] leading-relaxed ' + muted}>
        Laporan dikirim ketika pekerjaan dijalankan melalui aplikasi yang sedang masuk ke akun Google ini. Matikan toggle untuk menghentikan laporan dari browser ini. Untuk Edge-TTS Worker lama, pengaturan environment dijelaskan pada dokumen Telegram Notifications.
      </div>
    </div>
  );
}
