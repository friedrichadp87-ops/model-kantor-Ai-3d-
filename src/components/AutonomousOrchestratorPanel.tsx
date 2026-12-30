import { useEffect, useMemo, useState } from 'react';
import { Activity, Loader2, Play, Square, Workflow } from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase/client';
import { BUILDING_FLOORS, type FloorId } from '../office/buildingFloors';
import type { LightingPreset } from '../office/types';

interface AutonomousJob {
  jobId: string;
  ownerUid: string;
  floorId: FloorId;
  channelName: string;
  topic: string;
  status: string;
  currentStep: number;
  revisionCount: number;
  activeEmployee?: { name?: string; role?: string; step?: number } | null;
  updatedAt?: string;
  errorMessage?: string | null;
}

interface AutonomousOrchestratorPanelProps {
  floorId: FloorId;
  lighting: LightingPreset;
  firebaseSignedIn?: boolean;
}

const STATUS_LABELS: Record<string, string> = {
  RUNNING: 'Berjalan',
  PAUSED: 'Dihentikan',
  WAITING_SCHEDULE: 'Menunggu jam kerja',
  WAITING_EXTERNAL: 'Menunggu layanan eksternal',
  READY_FOR_STUDIO_RENDER: 'Siap render di Studio Media',
  READY_FOR_YOUTUBE_PUBLISH: 'Siap publikasi YouTube',
  NEEDS_HUMAN_REVIEW: 'Perlu tinjauan manusia',
  PUBLISHED: 'Sudah terbit',
  COMPLETED: 'Selesai',
  FAILED: 'Gagal',
};

function formatTime(value?: string): string {
  if (!value) return 'Belum diperbarui';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Belum diperbarui'
    : date.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
}

export function AutonomousOrchestratorPanel({
  floorId,
  lighting,
  firebaseSignedIn = false,
}: AutonomousOrchestratorPanelProps) {
  const isDark = lighting === 'malam';
  const floor = BUILDING_FLOORS[floorId];
  const [topic, setTopic] = useState('');
  const [jobs, setJobs] = useState<AutonomousJob[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!firebaseSignedIn || !uid) {
      setJobs([]);
      setLoadingJobs(false);
      return;
    }
    setLoadingJobs(true);
    const jobsQuery = query(
      collection(db, 'production_jobs'),
      where('ownerUid', '==', uid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      jobsQuery,
      (snapshot) => {
        const next = snapshot.docs
          .map((item) => ({ ...item.data(), jobId: item.id }) as AutonomousJob)
          .filter((job) => job.ownerUid === uid)
          .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        setJobs(next);
        setLoadingJobs(false);
        setError(null);
      },
      () => {
        setError('Tidak dapat membaca progres job. Periksa publikasi Firestore Rules untuk production_jobs.');
        setLoadingJobs(false);
      }
    );
    return unsubscribe;
  }, [firebaseSignedIn]);

  const floorJobs = useMemo(
    () => jobs.filter((job) => Number(job.floorId) === floorId).slice(0, 6),
    [jobs, floorId]
  );

  const activeJob = floorJobs.find((job) =>
    ['RUNNING', 'WAITING_SCHEDULE', 'WAITING_EXTERNAL', 'READY_FOR_STUDIO_RENDER', 'READY_FOR_YOUTUBE_PUBLISH', 'PAUSED', 'NEEDS_HUMAN_REVIEW'].includes(job.status)
  );

  const callApi = async (path: string, body?: Record<string, unknown>) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
    const token = await user.getIdToken();
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({})) as {
      ok?: boolean;
      error?: string;
      jobs?: unknown[];
    };
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || 'Permintaan orchestrator gagal.');
    }
    return payload;
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await callApi('/api/orchestrator/start', {
        floorId,
        topic: topic.trim(),
      });
      setNotice('Job produksi dibuat. Progres akan diperbarui langsung dari Firestore.');
      setTopic('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat memulai produksi otomatis.');
    } finally {
      setBusy(false);
    }
  };

  const stop = async (jobId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await callApi('/api/orchestrator/stop', { jobId });
      setNotice('Rem darurat diterima. Tidak ada tahap berikutnya yang akan diantrekan.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat menghentikan job.');
    } finally {
      setBusy(false);
    }
  };

  const resume = async (jobId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await callApi('/api/orchestrator/resume', { jobId });
      setNotice('Job dilanjutkan dari tahap yang tertunda.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tidak dapat melanjutkan job.');
    } finally {
      setBusy(false);
    }
  };

  const shell = isDark
    ? 'border-slate-700/80 bg-slate-950/65 text-slate-100'
    : 'border-slate-200 bg-white text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const secondaryButton = isDark
    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
    : 'border-slate-300 text-slate-700 hover:bg-slate-100';

  return (
    <section
      data-testid={`autonomous-orchestrator-floor-${floorId}`}
      className={'mx-4 mt-3 rounded-xl border p-3 ' + shell}
      aria-label={`Orkestrator produksi otomatis ${floor.label}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: floor.accentHex + '22', color: floor.accentHex }}
          >
            <Workflow className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-bold">Autonomous Workflow · 1 Perintah</h3>
            <p className={'mt-0.5 text-[11px] ' + muted}>
              13 peran otomatis · Queue + Firestore · {floor.channelName}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px]">
          <Activity className="h-3 w-3" style={{ color: floor.accentHex }} />
          {floorJobs.length} job tersimpan
        </span>
      </div>

      {!firebaseSignedIn ? (
        <p className={'mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] ' + muted}>
          Masuk ke akun Google Kantor AI 3D untuk memulai dan memantau produksi.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              maxLength={600}
              placeholder="Topik produksi (opsional — biarkan AI memilih ide)"
              aria-label="Topik produksi otomatis"
              className={
                'min-w-0 flex-1 rounded-lg border px-3 py-2 text-xs outline-none focus:border-sky-500 ' +
                (isDark
                  ? 'border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500'
                  : 'border-slate-300 bg-slate-50 text-slate-900 placeholder:text-slate-400')
              }
            />
            <button
              type="button"
              data-testid={`orchestrator-start-floor-${floorId}`}
              onClick={() => void start()}
              disabled={busy || Boolean(activeJob && ['RUNNING', 'WAITING_SCHEDULE', 'WAITING_EXTERNAL', 'READY_FOR_STUDIO_RENDER', 'READY_FOR_YOUTUBE_PUBLISH', 'NEEDS_HUMAN_REVIEW'].includes(activeJob.status))}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
              style={{ backgroundColor: floor.accentHex }}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              Mulai Produksi Otomatis (1 Klik)
            </button>
          </div>

          {activeJob && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold">
                  {STATUS_LABELS[activeJob.status] || activeJob.status} · Tahap {activeJob.currentStep}/13
                </p>
                <p className={'mt-0.5 truncate text-[10px] ' + muted}>
                  {activeJob.activeEmployee?.name || 'Menunggu'} · {activeJob.jobId}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(activeJob.status === 'PAUSED' || activeJob.status === 'WAITING_EXTERNAL' || activeJob.status === 'NEEDS_HUMAN_REVIEW') && (
                  <button
                    type="button"
                    onClick={() => void resume(activeJob.jobId)}
                    disabled={busy}
                    className={'rounded-md border px-2 py-1 text-[10px] ' + secondaryButton}
                  >
                    {activeJob.status === 'NEEDS_HUMAN_REVIEW' ? 'Setujui & lanjutkan' : 'Lanjutkan'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void stop(activeJob.jobId)}
                  disabled={busy || activeJob.status === 'PAUSED'}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 px-2 py-1 text-[10px] text-rose-500 disabled:opacity-40"
                >
                  <Square className="h-3 w-3" /> Stop
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 space-y-1.5">
            {loadingJobs ? (
              <p className={'text-[10px] ' + muted}>Memuat progres dari Firestore…</p>
            ) : floorJobs.length === 0 ? (
              <p className={'text-[10px] ' + muted}>Belum ada job untuk lantai ini.</p>
            ) : floorJobs.map((job) => (
              <div key={job.jobId} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-500/15 pt-1.5">
                <div className="min-w-0">
                  <p className="truncate text-[10px] font-medium">{job.topic || 'Produksi tanpa topik'}</p>
                  <p className={'truncate text-[10px] ' + muted}>
                    {job.activeEmployee?.name || '—'} · {STATUS_LABELS[job.status] || job.status} · {formatTime(job.updatedAt)}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] tabular-nums">L{floorId} · {Math.min(13, Math.max(0, Number(job.currentStep || 1)))}/13</span>
              </div>
            ))}
          </div>
        </>
      )}

      {error && <p role="alert" className="mt-2 rounded-md bg-rose-500/10 p-2 text-[10px] text-rose-500">{error}</p>}
      {notice && <p role="status" className="mt-2 rounded-md bg-emerald-500/10 p-2 text-[10px] text-emerald-600">{notice}</p>}
    </section>
  );
}
