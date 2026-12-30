import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, Save, ShieldCheck, Unplug, Youtube } from 'lucide-react';
import { auth } from '../firebase/client';
import type { LightingPreset } from '../office/types';
import type { ShortsChannelId } from '../office/shortsFactory';

import { beginPwaUpdateBlocker } from '../pwa/updateSafety';

type PrivacyStatus = 'private' | 'unlisted' | 'public';
interface ChannelConnection {
  channelId: ShortsChannelId;
  connected: boolean;
  autoUploadEnabled: boolean;
  privacyStatus: PrivacyStatus;
  targetChannelLabel: string;
  googleEmail: string;
  connectedAt?: string;
  lastUploadAt?: string;
}
interface YoutubeSettingsPanelProps {
  lighting: LightingPreset;
  signedIn: boolean;
}
const CHANNELS: Array<{ id: ShortsChannelId; name: string; hint: string }> = [
  { id: 'daily-faith-inspiration', name: 'Daily Faith & Inspiration', hint: 'Lantai 1' },
  { id: 'bible-stories-3d', name: 'Bible Stories 3D', hint: 'Lantai 2' },
  { id: 'bible-facts-mysteries', name: 'Bible Facts & Mysteries', hint: 'Lantai 3' },
];

async function youtubeApiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi login Kantor AI sudah berakhir. Silakan masuk kembali.');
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

export function YoutubeSettingsPanel({ lighting, signedIn }: YoutubeSettingsPanelProps) {
  const isDark = lighting === 'malam';
  const [configured, setConfigured] = useState(false);
  const [redirectUri, setRedirectUri] = useState(() => window.location.origin + '/');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [channels, setChannels] = useState<ChannelConnection[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastStatusCheck, setLastStatusCheck] = useState<string | null>(null);
  const refreshInFlightRef = useRef(false);
  const operationBusyRef = useRef(false);
  useEffect(() => { operationBusyRef.current = savingCredentials || Boolean(busy); }, [savingCredentials, busy]);
  useEffect(() => {
    if (!savingCredentials && !busy) return;
    return beginPwaUpdateBlocker('youtube-settings-operation');
  }, [savingCredentials, busy]);

  const panel = isDark ? 'border-slate-700 bg-slate-900/70' : 'border-slate-200 bg-white';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const refresh = useCallback(async (silent = true) => {
    if (!signedIn || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const response = await youtubeApiRequest('/api/youtube/status', { cache: 'no-store' });
      const data = await response.json() as { configured?: boolean; channels?: ChannelConnection[]; redirectUri?: string; error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal memeriksa koneksi YouTube.');
      setConfigured(data.configured === true);
      setRedirectUri(data.redirectUri ?? '');
      setChannels(data.channels ?? []);
      setLastStatusCheck(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
      if (silent) setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Tidak dapat memeriksa koneksi YouTube.');
    } finally { refreshInFlightRef.current = false; }
  }, [signedIn]);

  useEffect(() => {
    void refresh(false);
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible' && !operationBusyRef.current) void refresh(true); }, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible' && !operationBusyRef.current) void refresh(true); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(poll); window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  const saveCredentials = async () => {
    setSavingCredentials(true);
    setError(null);
    setNotice(null);
    try {
      const response = await youtubeApiRequest('/api/youtube/oauth/config', {
        method: 'POST',
        body: JSON.stringify({ clientId, clientSecret }),
      });
      const data = await response.json() as { ok?: boolean; reconnectRequired?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan OAuth Client ID dan Secret.');
      setClientSecret('');
      setConfigured(true);
      setNotice(
        data.reconnectRequired
          ? 'Konfigurasi diperbarui. Hubungkan ulang channel YouTube agar token lama diperbarui.'
          : 'Google OAuth Client ID dan Secret berhasil disimpan di Firestore akun Anda.'
      );
      await refresh(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi OAuth.');
    } finally {
      setSavingCredentials(false);
    }
  };

  const connect = async (channelId: ShortsChannelId) => {
    setBusy(channelId); setError(null); setNotice(null);
    try {
      const response = await youtubeApiRequest('/api/youtube/oauth/start', {
        method: 'POST',
        body: JSON.stringify({ channelId }),
      });
      const data = await response.json() as { authorizationUrl?: string; error?: string };
      if (!response.ok || !data.authorizationUrl) throw new Error(data.error || 'Tidak dapat memulai login YouTube.');
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai koneksi YouTube.');
      setBusy(null);
    }
  };

  const update = async (channel: ChannelConnection, patch: Partial<ChannelConnection>) => {
    setBusy(channel.channelId); setError(null); setNotice(null);
    try {
      const response = await youtubeApiRequest('/api/youtube/connections/config', {
        method: 'POST',
        body: JSON.stringify({ channelId: channel.channelId, ...patch }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal menyimpan pengaturan channel.');
      setNotice('Pengaturan channel tersimpan.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan channel.');
    } finally { setBusy(null); }
  };

  const disconnect = async (channelId: ShortsChannelId) => {
    if (!window.confirm('Putuskan koneksi YouTube untuk channel ini? Agen tidak dapat mengunggah lagi sampai akun dihubungkan ulang.')) return;
    setBusy(channelId); setError(null);
    try {
      const response = await youtubeApiRequest('/api/youtube/connections/disconnect', {
        method: 'POST',
        body: JSON.stringify({ channelId }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal memutus koneksi YouTube.');
      setNotice('Koneksi YouTube telah diputus.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memutus koneksi.');
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <div className={`rounded-lg border p-3 ${panel}`}>
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" aria-hidden="true" />
          <div>
            <h3 className="text-xs font-bold">Google OAuth · YouTube Data API v3</h3>
            <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>
              Refresh token disimpan terenkripsi AES-256-GCM di Firestore. Token rahasia tidak pernah dikirim ke browser.
              Izin yang diminta dibatasi pada upload video (youtube.upload) dan identitas email Google.
            </p>
          </div>
        </div>
        {!signedIn && <p className="mt-3 text-xs text-amber-500">Masuk ke Kantor AI terlebih dahulu untuk menghubungkan kanal.</p>}
        {signedIn && (
          <div className="mt-3 space-y-2 rounded-md border border-slate-500/25 p-3">
            <div>
              <h4 className="text-xs font-semibold">Pengaturan Google OAuth (cukup sekali)</h4>
              <p className={`mt-1 text-[10px] leading-relaxed ${muted}`}>
                Masukkan Web application Client ID dan Client Secret dari Google Cloud. Nilai disimpan pada Firestore privat akun ini; tidak perlu membuat variabel OAuth di Netlify.
              </p>
            </div>
            <label className={`block text-[11px] ${muted}`}>
              Google OAuth Web Client ID
              <input
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={configured ? "Client ID sudah tersimpan · isi untuk mengganti" : "123456789-....apps.googleusercontent.com"}
                className={`mt-1 w-full rounded-md border px-2 py-2 text-xs ${panel}`}
              />
            </label>
            <label className={`block text-[11px] ${muted}`}>
              Google OAuth Client Secret
              <div className="mt-1 flex gap-1.5">
                <input
                  value={clientSecret}
                  onChange={(event) => setClientSecret(event.target.value)}
                  type={showClientSecret ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={configured ? 'Client Secret sudah tersimpan · isi hanya jika ingin mengganti' : 'Tempel Client Secret di sini'}
                  className={`min-w-0 flex-1 rounded-md border px-2 py-2 font-mono text-xs ${panel}`}
                />
                <button
                  type="button"
                  onClick={() => setShowClientSecret((value) => !value)}
                  aria-label={showClientSecret ? 'Sembunyikan Client Secret' : 'Tampilkan Client Secret'}
                  className="rounded-md border border-slate-500/30 px-2"
                >
                  {showClientSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </label>
            <div className={`rounded-md border border-slate-500/25 p-2 text-[10px] ${muted}`}>
              <div className="font-semibold">Authorized redirect URI</div>
              <div className="mt-1 break-all font-mono">{redirectUri || 'Memeriksa alamat aplikasi...'}</div>
              <button
                type="button"
                disabled={!redirectUri}
                onClick={() => {
                  void navigator.clipboard?.writeText(redirectUri);
                  setNotice('Redirect URI disalin. Tempelkan pada Google Cloud → OAuth Client → Authorized redirect URIs.');
                }}
                className="mt-1 text-sky-500 underline disabled:opacity-40"
              >
                Salin Redirect URI
              </button>
              <p className="mt-1">Masukkan alamat ini satu kali di Google Cloud → Credentials → OAuth 2.0 Client ID → Authorized redirect URIs.</p>
            </div>
            <button
              type="button"
              onClick={() => void saveCredentials()}
              disabled={savingCredentials || !clientId.trim() || !clientSecret.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              {savingCredentials ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Simpan Pengaturan Google OAuth
            </button>
            {configured && <span className="ml-2 text-[10px] text-emerald-500">● Konfigurasi tersimpan di akun</span>}
          </div>
        )}
        {signedIn && !configured && (
          <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[10px]">
            Setelah Client ID dan Secret disimpan, tombol Hubungkan YouTube akan aktif.
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className={`text-[11px] ${configured ? 'text-emerald-500' : 'text-amber-500'}`}>
            {configured ? 'Konfigurasi server terdeteksi' : 'Belum dikonfigurasi'}
          </span>
          <span className={`text-[11px] ${muted}`}>Sinkron otomatis{lastStatusCheck ? ' · ' + lastStatusCheck : ''}</span>
          <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-sky-500 underline">
            Buat / kelola OAuth Client di Google Cloud <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {CHANNELS.map((item) => {
        const channel = channels.find((entry) => entry.channelId === item.id) ?? {
          channelId: item.id, connected: false, autoUploadEnabled: false, privacyStatus: 'private' as const,
          targetChannelLabel: '', googleEmail: '',
        };
        const loading = busy === item.id;
        return (
          <div key={item.id} className={`rounded-lg border p-3 ${panel}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold">{item.name}</p>
                <p className={`text-[10px] ${muted}`}>{item.hint}</p>
                <p className={`mt-1 text-[11px] ${channel.connected ? 'text-emerald-500' : muted}`}>
                  {channel.connected ? `Terhubung · ${channel.googleEmail || 'Google account'}` : 'Belum terhubung'}
                </p>
              </div>
              {channel.connected ? (
                <button type="button" disabled={loading} onClick={() => void disconnect(item.id)} className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 px-2.5 py-1.5 text-[11px] text-rose-500 disabled:opacity-50">
                  {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Unplug className="h-3 w-3" />} Putuskan
                </button>
              ) : (
                <button type="button" disabled={!signedIn || !configured || loading} onClick={() => void connect(item.id)} className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">
                  {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Youtube className="h-3 w-3" />} Hubungkan YouTube
                </button>
              )}
            </div>
            {channel.connected && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className={`text-[11px] ${muted}`}>
                  Nama kanal (label)
                  <input value={channel.targetChannelLabel} maxLength={120} onChange={(event) => setChannels((prev) => prev.map((entry) => entry.channelId === item.id ? { ...entry, targetChannelLabel: event.target.value } : entry))} onBlur={(event) => void update(channel, { targetChannelLabel: event.target.value })} className={`mt-1 w-full rounded-md border px-2 py-1.5 text-xs ${panel}`} placeholder="Nama kanal YouTube" />
                </label>
                <label className={`text-[11px] ${muted}`}>
                  Privasi default upload
                  <select value={channel.privacyStatus} onChange={(event) => void update(channel, { privacyStatus: event.target.value as PrivacyStatus })} className={`mt-1 w-full rounded-md border px-2 py-1.5 text-xs ${panel}`}>
                    <option value="private">Private (disarankan)</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </label>
                <label className={`flex items-center gap-2 text-[11px] sm:col-span-2 ${muted}`}>
                  <input type="checkbox" checked={channel.autoUploadEnabled} onChange={(event) => void update(channel, { autoUploadEnabled: event.target.checked })} />
                  Izinkan agen mengunggah otomatis setelah QC lulus
                </label>
                <p className={`text-[10px] ${muted} sm:col-span-2`}>
                  {channel.lastUploadAt ? `Upload terakhir: ${new Date(channel.lastUploadAt).toLocaleString('id-ID')}` : 'Belum ada riwayat upload.'}
                </p>
              </div>
            )}
          </div>
        );
      })}
      {error && <p role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 p-2 text-xs text-rose-500">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2 text-xs text-emerald-500">{notice}</p>}
      <p className={`text-[10px] leading-relaxed ${muted}`}>
        Catatan: satu koneksi Google mengunggah ke kanal YouTube default dari akun tersebut. Jika tiga kanal berbeda, hubungkan akun Google yang sesuai pada setiap lantai. OAuth aplikasi yang masih berstatus Testing memiliki keterbatasan masa berlaku refresh token.
      </p>
    </div>
  );
}
