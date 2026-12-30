import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, RefreshCw, Save, Trash2 } from 'lucide-react';
import { auth } from '../firebase/client';
import type { LightingPreset } from '../office/types';

type SecretKey =
  | 'GEMINI_API_KEY'
  | 'GEMINI_API_KEY_DAILY_FAITH'
  | 'GEMINI_API_KEY_STORIES_3D'
  | 'GEMINI_API_KEY_FACTS_MYSTERIES'
  | 'ELEVENLABS_API_KEY'
  | 'ELEVENLABS_API_KEY_DAILY_FAITH'
  | 'ELEVENLABS_API_KEY_STORIES_3D'
  | 'ELEVENLABS_API_KEY_FACTS_MYSTERIES'
  | 'OPENAI_API_KEY'
  | 'OPENAI_API_KEY_DAILY_FAITH'
  | 'OPENAI_API_KEY_STORIES_3D'
  | 'OPENAI_API_KEY_FACTS_MYSTERIES'
  | 'OPENROUTER_API_KEY'
  | 'GROQ_API_KEY';

type SecretStatus = Record<SecretKey, {
  configured: boolean;
  source: 'app' | 'environment' | 'missing';
}>;

import { beginPwaUpdateBlocker } from '../pwa/updateSafety';

interface StatusResponse {
  storageReady?: boolean;
  storage?: 'account-firestore';
  secrets: SecretStatus;
  error?: string;
}

const groups: Array<{
  title: string;
  description: string;
  link: string;
  linkLabel: string;
  fields: Array<{ key: SecretKey; label: string; helper: string }>;
}> = [
  {
    title: 'Gemini API',
    description: 'Kunci Gemini untuk penulisan, riset, perencanaan, dan pekerjaan agen AI.',
    link: 'https://aistudio.google.com/apikey',
    linkLabel: 'Ambil Gemini API Key',
    fields: [
      { key: 'GEMINI_API_KEY', label: 'Kunci utama / global', helper: 'Dipakai sebagai cadangan untuk semua lantai.' },
      { key: 'GEMINI_API_KEY_DAILY_FAITH', label: 'Lantai 1 · Daily Faith & Inspiration', helper: 'Opsional, memisahkan kuota Lantai 1.' },
      { key: 'GEMINI_API_KEY_STORIES_3D', label: 'Lantai 2 · Bible Stories 3D', helper: 'Opsional, memisahkan kuota Lantai 2.' },
      { key: 'GEMINI_API_KEY_FACTS_MYSTERIES', label: 'Lantai 3 · Bible Facts & Mysteries', helper: 'Opsional, memisahkan kuota Lantai 3.' },
    ],
  },
  {
    title: 'OpenAI API',
    description: 'Kunci OpenAI untuk fallback penulisan dan suara TTS cadangan jika Gemini atau ElevenLabs sedang limit.',
    link: 'https://platform.openai.com/api-keys', linkLabel: 'Ambil OpenAI API Key',
    fields: [
      { key: 'OPENAI_API_KEY', label: 'Kunci utama / global', helper: 'Dipakai sebagai fallback seluruh lantai.' },
      { key: 'OPENAI_API_KEY_DAILY_FAITH', label: 'Lantai 1 · Daily Faith & Inspiration', helper: 'Opsional, kuota terpisah.' },
      { key: 'OPENAI_API_KEY_STORIES_3D', label: 'Lantai 2 · Bible Stories 3D', helper: 'Opsional, kuota terpisah.' },
      { key: 'OPENAI_API_KEY_FACTS_MYSTERIES', label: 'Lantai 3 · Bible Facts & Mysteries', helper: 'Opsional, kuota terpisah.' },
    ],
  },
  {
    title: 'OpenRouter API',
    description: 'Fallback provider kedua setelah Gemini untuk orkestrasi agen.',
    link: 'https://openrouter.ai/keys',
    linkLabel: 'Ambil OpenRouter API Key',
    fields: [
      { key: 'OPENROUTER_API_KEY', label: 'Kunci OpenRouter', helper: 'Fallback cloud AI jika Gemini tidak tersedia.' },
    ],
  },
  {
    title: 'Groq API',
    description: 'Fallback provider ketiga setelah Gemini dan OpenRouter.',
    link: 'https://console.groq.com/keys',
    linkLabel: 'Ambil Groq API Key',
    fields: [
      { key: 'GROQ_API_KEY', label: 'Kunci Groq', helper: 'Fallback terakhir untuk tugas teks agen.' },
    ],
  },
  {
    title: 'ElevenLabs API',
    description: 'Kunci ElevenLabs sebagai provider suara utama Cloud TTS. OpenAI TTS menjadi cadangan otomatis.',
    link: 'https://elevenlabs.io/app/settings/api-keys',
    linkLabel: 'Ambil ElevenLabs API Key',
    fields: [
      { key: 'ELEVENLABS_API_KEY', label: 'Kunci utama / global', helper: 'Dipakai sebagai cadangan untuk semua lantai.' },
      { key: 'ELEVENLABS_API_KEY_DAILY_FAITH', label: 'Lantai 1 · Daily Faith & Inspiration', helper: 'Opsional, memisahkan kuota Lantai 1.' },
      { key: 'ELEVENLABS_API_KEY_STORIES_3D', label: 'Lantai 2 · Bible Stories 3D', helper: 'Opsional, memisahkan kuota Lantai 2.' },
      { key: 'ELEVENLABS_API_KEY_FACTS_MYSTERIES', label: 'Lantai 3 · Bible Facts & Mysteries', helper: 'Opsional, memisahkan kuota Lantai 3.' },
    ],
  },
];

async function apiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk ke Firebase terlebih dahulu.');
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

export function ProviderSecretsManager({ lighting }: { lighting: LightingPreset }) {
  const [values, setValues] = useState<Partial<Record<SecretKey, string>>>({});
  const [visible, setVisible] = useState<Partial<Record<SecretKey, boolean>>>({});
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<SecretKey | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastStatusCheck, setLastStatusCheck] = useState<string | null>(null);
  const refreshInFlightRef = useRef(false);
  const operationBusyRef = useRef(false);
  useEffect(() => { operationBusyRef.current = busy || Boolean(busyKey); }, [busy, busyKey]);

  useEffect(() => {
    if (!busy && !busyKey) return;
    return beginPwaUpdateBlocker('provider-secret-operation');
  }, [busy, busyKey]);

  const isDark = lighting === 'malam';
  const panel = isDark ? 'border-slate-700 bg-[#0f1c31]/85' : 'border-slate-200 bg-white';
  const input = isDark
    ? 'border-slate-700 bg-[#0e1a2e] text-slate-100 placeholder:text-slate-500'
    : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const refreshStatus = useCallback(async () => {
    if (refreshInFlightRef.current || operationBusyRef.current) return;
    refreshInFlightRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const response = await apiRequest('/api/providers/secrets/status');
      const data = (await response.json()) as StatusResponse;
      if (!response.ok) throw new Error(data.error || 'Gagal membaca status API key.');
      setStatus(data);
      setLastStatusCheck(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat membaca status API key.');
    } finally {
      refreshInFlightRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible' && !operationBusyRef.current && !refreshInFlightRef.current) void refreshStatus(); }, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible' && !operationBusyRef.current) void refreshStatus(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(poll); window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible); };
  }, [refreshStatus]);

  const save = async () => {
    const supplied = Object.fromEntries(
      Object.entries(values).filter(([, value]) => typeof value === 'string' && value.trim())
    );
    if (Object.keys(supplied).length === 0) {
      setError('Tempel minimal satu API key terlebih dahulu.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiRequest('/api/providers/secrets', {
        method: 'POST',
        body: JSON.stringify({ secrets: supplied }),
      });
      const data = (await response.json()) as StatusResponse & { ok?: boolean };
      if (!response.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan API key.');
      setValues({});
      setStatus(data);
      setMessage('API key berhasil disimpan di Firestore privat akun Anda.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan API key.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (key: SecretKey) => {
    if (!window.confirm('Hapus API key ' + key + ' dari penyimpanan Kantor AI 3D?')) return;
    setBusyKey(key);
    setError(null);
    setMessage(null);
    try {
      const response = await apiRequest('/api/providers/secrets/delete', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      const data = (await response.json()) as StatusResponse & { ok?: boolean };
      if (!response.ok || !data.ok) throw new Error(data.error || 'Gagal menghapus API key.');
      setStatus(data);
      setMessage('API key berhasil dihapus dari akun Anda.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menghapus API key.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className={'rounded-lg border p-3 ' + panel}>
        <div className="flex items-start gap-2">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-bold">API Provider Manager · Pusat Kunci API</h3>
            <p className={'mt-1 text-[11px] leading-relaxed ' + muted}>
              Tempel kunci di sini untuk menyimpannya pada Firestore privat akun Google Anda, atau atur melalui Environment Variables Netlify. Status akan menunjukkan sumber kunci tanpa pernah menampilkan nilainya.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px]">
                {status?.storageReady
                  ? <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                  : <AlertCircle className="h-3 w-3 text-amber-500" />}
                {status?.storageReady ? 'Penyimpanan akun siap' : 'Memeriksa penyimpanan akun'}
              </span>
              <span className="text-[10px] text-slate-400">Sinkron otomatis{lastStatusCheck ? ' · ' + lastStatusCheck : ''}</span>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              API key dibatasi untuk akun Google yang sedang masuk. Nilai kunci tidak dikirim kembali ke tampilan setelah disimpan.
            </p>
          </div>
        </div>
      </div>

      {groups.map((group) => (
        <section key={group.title} className={'space-y-2 rounded-lg border p-3 ' + panel}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold">{group.title}</h3>
              <p className={'mt-0.5 text-[11px] ' + muted}>{group.description}</p>
            </div>
            <a href={group.link} target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-sky-500 underline">
              {group.linkLabel}
            </a>
          </div>
          <div className="space-y-2">
            {group.fields.map((field) => {
              const itemStatus = status?.secrets?.[field.key];
              const isVisible = visible[field.key] === true;
              return (
                <div key={field.key} className="rounded-md border border-slate-500/20 p-2">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                    <label htmlFor={'secret-' + field.key} className="text-[11px] font-semibold">{field.label}</label>
                    <span className="text-[10px]">
                      {itemStatus?.source === 'app'
                        ? <span className="text-emerald-500">● Tersimpan di akun</span>
                        : itemStatus?.source === 'environment'
                        ? <span className="text-sky-500">● Environment Netlify</span>
                        : <span className={muted}>○ Belum diisi</span>}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      id={'secret-' + field.key}
                      type={isVisible ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={values[field.key] ?? ''}
                      onChange={(event) => setValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
                      placeholder={itemStatus?.source === 'environment' ? 'Kunci di Environment Netlify · opsional tempel untuk menimpa di akun' : itemStatus?.configured ? 'Kunci sudah tersimpan · tempel kunci baru untuk mengganti' : 'Tempel API key di sini'}
                      className={'min-w-0 flex-1 rounded-md border px-2 py-1.5 font-mono text-[11px] ' + input}
                    />
                    <button
                      type="button"
                      onClick={() => setVisible((prev) => ({ ...prev, [field.key]: !isVisible }))}
                      aria-label={isVisible ? 'Sembunyikan API key' : 'Tampilkan API key'}
                      className="rounded-md border border-slate-500/30 px-2"
                    >
                      {isVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(field.key)}
                      disabled={itemStatus?.source !== 'app' || busyKey === field.key}
                      title={itemStatus?.source === 'app' ? 'Hapus API key dari akun' : 'API key belum disimpan'}
                      className="rounded-md border border-rose-500/30 px-2 text-rose-500 disabled:opacity-30"
                    >
                      {busyKey === field.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <p className={'mt-1 text-[10px] ' + muted}>{field.helper}</p>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {error && <p role="alert" className="rounded-md bg-rose-500/10 p-2 text-[11px] text-rose-500">{error}</p>}
      {message && <p role="status" className="rounded-md bg-emerald-500/10 p-2 text-[11px] text-emerald-600">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setValues({})} className="rounded-lg border border-slate-500/30 px-3 py-2 text-[11px]">Kosongkan formulir</button>
        <button type="button" onClick={() => void save()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Simpan Semua API Key
        </button>
      </div>
    </div>
  );
}
