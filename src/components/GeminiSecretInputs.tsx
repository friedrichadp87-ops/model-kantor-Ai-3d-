import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Save,
} from 'lucide-react';
import { auth } from '../firebase/client';
import { GEMINI_SECRET_VARIABLES } from '../office/setupGuide';

type GeminiSecretKey =
  | 'GEMINI_API_KEY'
  | 'GEMINI_API_KEY_DAILY_FAITH'
  | 'GEMINI_API_KEY_STORIES_3D'
  | 'GEMINI_API_KEY_FACTS_MYSTERIES';

type SecretSource = 'app' | 'environment' | 'missing';

interface GeminiSecretStatus {
  configured: boolean;
  source: SecretSource;
}

interface GeminiSecretStatusResponse {
  encryptionConfigured: boolean;
  secrets: Partial<Record<GeminiSecretKey, GeminiSecretStatus>>;
  ok?: boolean;
  error?: string;
}

interface GeminiSecretInputsProps {
  isDark: boolean;
  firebaseUser: boolean;
}

async function authenticatedApiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk ke Firebase terlebih dahulu untuk memuat atau menyimpan API key.');
  }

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

export function GeminiSecretInputs({ isDark, firebaseUser }: GeminiSecretInputsProps) {
  const [values, setValues] = useState<Partial<Record<GeminiSecretKey, string>>>({});
  const [visible, setVisible] = useState<Partial<Record<GeminiSecretKey, boolean>>>({});
  const [status, setStatus] = useState<GeminiSecretStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const panel = isDark ? 'border-slate-700 bg-[#0e1a2e]' : 'border-slate-200 bg-white';
  const input = isDark
    ? 'border-slate-700 bg-[#0a1322] text-slate-100 placeholder:text-slate-500'
    : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const refreshStatus = useCallback(async () => {
    if (!firebaseUser) {
      setStatus(null);
      setError('Masuk ke akun Firebase Google terlebih dahulu untuk membaca status penyimpanan API key.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await authenticatedApiRequest('/api/providers/secrets/status');
      const data = (await response.json()) as GeminiSecretStatusResponse;
      if (!response.ok) {
        throw new Error(data.error || 'Gagal membaca status API key dari Firestore.');
      }
      setStatus(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat membaca status API key.');
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const save = async () => {
    const supplied: Partial<Record<GeminiSecretKey, string>> = {};
    for (const field of GEMINI_SECRET_VARIABLES) {
      const key = field.key as GeminiSecretKey;
      const value = values[key]?.trim();
      if (value) supplied[key] = value;
    }

    if (Object.keys(supplied).length === 0) {
      setError('Tempel minimal satu Gemini API Key terlebih dahulu.');
      return;
    }

    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await authenticatedApiRequest('/api/providers/secrets', {
        method: 'POST',
        body: JSON.stringify({ secrets: supplied }),
      });
      const data = (await response.json()) as GeminiSecretStatusResponse;
      if (!response.ok || !data.ok) {
        throw new Error(data.error || 'Gagal menyimpan Gemini API Key.');
      }

      setStatus(data);
      setValues({});
      setVisible({});
      setMessage('Gemini API Key berhasil dienkripsi dan disimpan ke Firestore. Kunci asli tidak dikirim kembali ke browser.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan Gemini API Key.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-2.5" data-testid="gemini-firestore-key-form">
      <div className={'flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 ' + panel}>
        <div className="flex min-w-0 items-center gap-2">
          {status?.encryptionConfigured
            ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
            : <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />}
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold">
              {status?.encryptionConfigured ? 'Penyimpanan Firestore siap' : 'Enkripsi server perlu disiapkan'}
            </p>
            <p className={'text-[10px] ' + muted}>
              {firebaseUser
                ? 'Status kunci dimuat dari penyimpanan akun Firebase.'
                : 'Login Firebase diperlukan untuk membaca dan menyimpan kunci.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshStatus()}
          disabled={loading || !firebaseUser}
          className={'inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold disabled:opacity-50 ' + input}
        >
          <RefreshCw className={'h-3 w-3 ' + (loading ? 'animate-spin' : '')} aria-hidden="true" />
          Periksa status
        </button>
      </div>

      {!status?.encryptionConfigured && firebaseUser && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[10.5px] leading-relaxed text-amber-700 dark:text-amber-300">
          Sebelum menyimpan, tambahkan <code className="font-mono font-semibold">PROVIDER_SECRETS_ENCRYPTION_KEY</code> pada Environment Variables Netlify. Gunakan Base64 dari tepat 32 byte acak; jangan masukkan nilai rahasia tersebut ke GitHub atau browser.
        </p>
      )}

      {GEMINI_SECRET_VARIABLES.map((field) => {
        const key = field.key as GeminiSecretKey;
        const keyStatus = status?.secrets?.[key];
        const isVisible = visible[key] === true;
        const storedInFirestore = keyStatus?.configured && keyStatus.source === 'app';
        const availableFromEnvironment = keyStatus?.configured && keyStatus.source === 'environment';

        return (
          <div key={field.key} className={'rounded-md border px-2.5 py-2 ' + panel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <code className="break-all font-mono text-[10.5px] font-bold">{field.key}</code>
                <span className={'text-[10px] font-semibold ' + (field.required ? 'text-emerald-500' : muted)}>
                  · {field.required ? 'Wajib' : 'Opsional'}
                </span>
              </div>
              <span className="text-[10px] font-semibold">
                {storedInFirestore
                  ? <span className="text-emerald-500">● Tersimpan di Firestore</span>
                  : availableFromEnvironment
                    ? <span className="text-sky-500">● Aktif dari Environment</span>
                    : <span className={muted}>○ Belum tersimpan</span>}
              </span>
            </div>

            <p className={'mt-0.5 text-[10px] leading-relaxed ' + muted}>{field.scope}</p>

            <div className="mt-1.5 flex gap-1.5">
              <input
                type={isVisible ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                value={values[key] ?? ''}
                onChange={(event) => {
                  setValues((previous) => ({ ...previous, [key]: event.target.value }));
                  setError(null);
                  setMessage(null);
                }}
                placeholder={
                  storedInFirestore
                    ? 'Kunci sudah tersimpan · tempel kunci baru untuk mengganti'
                    : availableFromEnvironment
                      ? 'Kunci aktif dari Environment · tempel untuk menyimpan ke Firestore'
                      : 'Tempel Gemini API Key di sini'
                }
                aria-label={'Tempel ' + field.key}
                data-testid={'gemini-secret-input-' + field.key}
                className={'min-w-0 flex-1 rounded-md border px-2 py-1.5 font-mono text-[10.5px] outline-none focus:border-sky-500 ' + input}
              />
              <button
                type="button"
                onClick={() => setVisible((previous) => ({ ...previous, [key]: !isVisible }))}
                aria-label={isVisible ? 'Sembunyikan API key' : 'Tampilkan API key'}
                title={isVisible ? 'Sembunyikan' : 'Tampilkan'}
                className={'rounded-md border px-2 ' + input}
              >
                {isVisible
                  ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>
        );
      })}

      {error && <p role="alert" className="rounded-md bg-rose-500/10 p-2 text-[10.5px] text-rose-500">{error}</p>}
      {message && <p role="status" className="rounded-md bg-emerald-500/10 p-2 text-[10.5px] text-emerald-600">{message}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <p className={'text-[10px] ' + muted}>
          Kunci dienkripsi server-side (AES-256-GCM); nilainya tidak pernah ditampilkan kembali.
        </p>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || loading || !firebaseUser || !status?.encryptionConfigured}
          data-testid="save-gemini-firestore-keys"
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-[10.5px] font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving
            ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
          Simpan Semua API Key
        </button>
      </div>
    </div>
  );
}
