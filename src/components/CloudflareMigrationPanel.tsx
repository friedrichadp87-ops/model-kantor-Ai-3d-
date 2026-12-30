import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, Database, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  migrateFirestoreToCloudflare,
  type CloudflareMigrationProgress,
  type CloudflareMigrationResult
} from '../firebase/cloudflareMigration';
import type { LightingPreset } from '../office/types';

interface CloudflareMigrationPanelProps {
  lighting: LightingPreset;
  userEmail: string | null;
}

interface StorageHealth {
  ok: boolean;
  database?: string;
  schemaVersion?: number;
  objectStorage?: string;
  error?: string;
  missingTables?: string[];
}

export function CloudflareMigrationPanel({
  lighting,
  userEmail
}: CloudflareMigrationPanelProps) {
  const isDark = lighting === 'malam';
  const surface = isDark
    ? 'border-slate-700 bg-[#0e1a2e] text-slate-100'
    : 'border-slate-200 bg-white text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<CloudflareMigrationProgress | null>(null);
  const [result, setResult] = useState<CloudflareMigrationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkStorage = async () => {
    setChecking(true);
    try {
      const response = await fetch('/api/cloud-storage/v1/health', {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const data = await response.json().catch(() => ({})) as StorageHealth;
      setHealth(response.ok ? data : { ...data, ok: false });
    } catch {
      setHealth({
        ok: false,
        error: 'Endpoint Cloudflare tidak dapat dijangkau dari domain aplikasi ini.'
      });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void checkStorage();
  }, []);

  const handleMigration = async () => {
    if (!health?.ok || running) return;
    const accepted = window.confirm(
      'Salin dokumen non-rahasia milik akun Google ini dari Firestore ke Cloudflare D1? Data Firestore lama tidak akan dihapus atau diubah.'
    );
    if (!accepted) return;

    setRunning(true);
    setError(null);
    setResult(null);
    setProgress({
      phase: 'starting',
      processedDocuments: 0,
      totalCollections: 0,
      message: 'Menyiapkan migrasi.'
    });
    try {
      const migrated = await migrateFirestoreToCloudflare(setProgress);
      setResult(migrated);
    } catch (migrationError) {
      setError(
        migrationError instanceof Error
          ? migrationError.message
          : 'Migrasi ke Cloudflare gagal.'
      );
    } finally {
      setRunning(false);
    }
  };

  const total = result?.processedDocuments ?? progress?.processedDocuments ?? 0;

  return (
    <div className="space-y-3">
      <div className={`rounded-lg border p-3 ${surface}`}>
        <div className="flex items-start gap-2.5">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-bold">Cloudflare Storage · D1 &amp; Queues</h3>
            <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>
              Firebase tetap menangani login Google. Tab ini menyalin dokumen non-rahasia dari Firestore ke D1;
              tidak menghapus sumber lama dan belum mengalihkan aplikasi dari Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void checkStorage()}
            disabled={checking || running}
            aria-label="Periksa koneksi Cloudflare Storage"
            className={`rounded-md border p-1.5 ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'} disabled:opacity-60`}
          >
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className={`mt-3 grid gap-2 sm:grid-cols-2 ${muted}`}>
          <div className={`rounded-md border p-2 ${isDark ? 'border-slate-800 bg-[#091321]' : 'border-slate-200 bg-slate-50'}`}>
            <p className="text-[10px] uppercase tracking-wide">Akun Firebase</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-current">{userEmail || 'Belum login'}</p>
          </div>
          <div className={`rounded-md border p-2 ${isDark ? 'border-slate-800 bg-[#091321]' : 'border-slate-200 bg-slate-50'}`}>
            <p className="text-[10px] uppercase tracking-wide">D1 Database</p>
            <p className={`mt-0.5 text-xs font-semibold ${health?.ok ? 'text-emerald-500' : 'text-amber-500'}`}>
              {checking ? 'Memeriksa...' : health?.ok ? 'Schema siap · v' + (health.schemaVersion ?? 1) : health?.database === 'schema_pending' ? 'Schema belum diterapkan' : 'Belum terhubung'}
            </p>
          </div>
        </div>

        <div role="note" className={`mt-2 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${isDark ? 'border-slate-700 bg-slate-900/60 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
          Penyimpanan file Cloudflare (R2) sengaja tidak diaktifkan karena bucket tidak tersedia pada akun ini.
          Deploy Worker tetap menggunakan D1 dan Queue. Endpoint upload aset Cloudflare akan memberi status 503;
          file media tetap memakai jalur penyimpanan lama atau Worker PC lokal.
        </div>

        {!health?.ok && (
          <div role="status" className={`mt-2 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${isDark ? 'border-amber-500/30 bg-amber-950/30 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
            {health?.missingTables?.length
              ? 'Tabel D1 belum lengkap: ' + health.missingTables.join(', ') + '. Terapkan migration 0001 ke database remote terlebih dahulu.'
              : health?.error || 'Endpoint Cloudflare Storage belum siap. Pastikan Worker sudah dideploy dan D1 migration sudah diterapkan.'}
          </div>
        )}

        <div className={`mt-3 flex items-start gap-2 text-[11px] leading-relaxed ${muted}`}>
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
          <p>
            Migrasi dibatasi oleh Firebase UID akun yang sedang login. API Key Vault dan kredensial YouTube OAuth
            sengaja tidak disalin oleh migrasi umum karena memerlukan jalur enkripsi khusus.
          </p>
        </div>
      </div>

      <div className={`rounded-lg border p-3 ${surface}`}>
        <h4 className="text-xs font-bold">Salin Firestore ke Cloudflare D1</h4>
        <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>
          Data profil, workspace, antrean, tugas, histori, Master Alkitab, dan metadata produksi akan disalin dalam batch.
          File media Windows tetap lokal. Salinan file ke Cloudflare belum aktif karena akun ini tidak menyediakan bucket R2.
        </p>
        <button
          type="button"
          onClick={() => void handleMigration()}
          disabled={!health?.ok || !userEmail || running || checking}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
          {running ? 'Menyalin data...' : 'Mulai Salin Data Non-Rahasia'}
        </button>
      </div>

      {(running || progress) && (
        <div role="status" aria-live="polite" className={`rounded-lg border p-3 text-xs ${surface}`}>
          <div className="flex items-start gap-2">
            {running
              ? <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-sky-500" />
              : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />}
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{progress?.message || 'Migrasi berjalan.'}</p>
              <p className={`mt-1 ${muted}`}>{total.toLocaleString('id-ID')} dokumen diproses</p>
              {progress?.collection && <p className={`mt-0.5 font-mono text-[10px] ${muted}`}>{progress.collection}</p>}
            </div>
          </div>
        </div>
      )}

      {result && (
        <div className={`rounded-lg border p-3 text-xs ${isDark ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-100' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4" />
            Salinan berhasil dibuat di Cloudflare D1
          </div>
          <p className="mt-1">Run ID: <code className="font-mono">{result.runId}</code></p>
          <p className="mt-1">Total: {result.processedDocuments.toLocaleString('id-ID')} dokumen.</p>
          <div className="mt-2 max-h-36 space-y-1 overflow-auto">
            {Object.entries(result.counts).map(([name, count]) => (
              <div key={name} className="flex justify-between gap-2">
                <span>{name}</span><strong className="font-mono">{count.toLocaleString('id-ID')}</strong>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px]">Firestore lama tetap utuh. Lakukan verifikasi data sebelum mengubah jalur baca/tulis aplikasi.</p>
        </div>
      )}

      {error && (
        <div role="alert" className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${isDark ? 'border-rose-500/30 bg-rose-950/30 text-rose-200' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <p className={`text-[10px] leading-relaxed ${muted}`}>
        PC Worker tetap memakai SQLite lokal untuk tugas offline. Queue Cloudflare hanya digunakan saat koneksi tersedia;
        sinkronisasi dua arah dan pemindahan kredensial rahasia merupakan tahap berikutnya.
      </p>
    </div>
  );
}
