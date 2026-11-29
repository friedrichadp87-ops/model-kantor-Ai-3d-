import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, CirclePower, Laptop, Loader2, Plus, RefreshCw, Server, Trash2, Wifi, WifiOff } from 'lucide-react';
import { auth } from '../firebase/client';
import { normalizeEdgeTtsWorkerUrl, type OllamaDeviceConfig } from '../office/providerConfig';
import type { LightingPreset } from '../office/types';

interface DeviceStatus {
  workerOnline: boolean;
  deviceId?: string;
  hostname?: string;
  platform?: string;
  ollamaRunning?: boolean;
  models?: Array<{ name: string; size?: number; modifiedAt?: string }>;
  checkedAt?: string;
  error?: string;
}

type DeviceAction = 'start' | 'stop' | 'restart';

async function callDevice(workerUrl: string, path: string, method: 'GET' | 'POST' = 'GET'): Promise<DeviceStatus> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk ke Firebase terlebih dahulu.');
  const token = await user.getIdToken();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(workerUrl.replace(/\/+$/, '') + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as DeviceStatus & { detail?: string };
    if (!response.ok) {
      throw new Error(data.error || data.detail || 'Worker perangkat merespons HTTP ' + response.status + '.');
    }
    return data;
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new Error('Waktu pemeriksaan Worker habis (7 detik).');
    }
    throw cause;
  } finally {
    window.clearTimeout(timer);
  }
}

export function OllamaDeviceManager({
  devices,
  onChange,
  activeDeviceId,
  onActiveDeviceChange,
  lighting,
}: {
  devices: OllamaDeviceConfig[];
  onChange: (devices: OllamaDeviceConfig[]) => void;
  activeDeviceId: string | null;
  onActiveDeviceChange: (deviceId: string | null) => void;
  lighting: LightingPreset;
}) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://127.0.0.1:8765');
  const [statuses, setStatuses] = useState<Record<string, DeviceStatus>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);

  const isDark = lighting === 'malam';
  const panel = isDark ? 'border-slate-700 bg-[#0f1c31]/85' : 'border-slate-200 bg-white';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const input = isDark
    ? 'border-slate-700 bg-[#0e1a2e] text-slate-100'
    : 'border-slate-300 bg-white text-slate-900';

  const refreshAll = useCallback(async () => {
    if (devices.length === 0) {
      setStatuses({});
      return;
    }
    setPolling(true);
    const results = await Promise.all(devices.map(async (device) => {
      try {
        return [device.id, await callDevice(device.workerUrl, '/api/device/status')] as const;
      } catch (cause) {
        return [device.id, {
          workerOnline: false,
          error: cause instanceof Error ? cause.message : 'Perangkat tidak dapat dihubungi.',
        }] as const;
      }
    }));
    setStatuses(Object.fromEntries(results));
    setPolling(false);
  }, [devices]);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => void refreshAll(), 20_000);
    return () => window.clearInterval(timer);
  }, [refreshAll]);

  const summary = useMemo(() => {
    const online = devices.filter((device) => statuses[device.id]?.workerOnline).length;
    const running = devices.filter((device) => statuses[device.id]?.ollamaRunning).length;
    return { online, running };
  }, [devices, statuses]);

  const addDevice = () => {
    setError(null);
    setMessage(null);
    const cleanName = name.trim();
    const urlCheck = normalizeEdgeTtsWorkerUrl(url);
    if (!cleanName) {
      setError('Nama perangkat harus diisi.');
      return;
    }
    if (!urlCheck.ok) {
      setError(urlCheck.error);
      return;
    }
    if (devices.length >= 12) {
      setError('Maksimal 12 perangkat Ollama dapat didaftarkan.');
      return;
    }
    const duplicate = devices.some((item) => item.workerUrl === urlCheck.url);
    if (duplicate) {
      setError('URL Worker tersebut sudah terdaftar.');
      return;
    }
    const id = 'ollama-device-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    onChange([...devices, { id, name: cleanName.slice(0, 80), workerUrl: urlCheck.url }]);
    setName('');
    setMessage('Perangkat ditambahkan. Simpan Pengaturan Provider agar daftar tersimpan di Firestore.');
  };

  const runAction = async (device: OllamaDeviceConfig, action: DeviceAction) => {
    if (action !== 'start' && !window.confirm(
      (action === 'stop' ? 'Matikan' : 'Restart') + ' Ollama pada perangkat ' + device.name + '?'
    )) return;
    setBusy((prev) => ({ ...prev, [device.id]: action }));
    setError(null);
    setMessage(null);
    try {
      const result = await callDevice(device.workerUrl, '/api/device/ollama/' + action, 'POST');
      setMessage(result.error || 'Perintah ' + action + ' dikirim ke ' + device.name + '. Status diperbarui otomatis.');
      await refreshAll();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Perintah ke perangkat gagal.');
    } finally {
      setBusy((prev) => ({ ...prev, [device.id]: '' }));
    }
  };

  return (
    <div className="space-y-3">
      <section className={'rounded-lg border p-3 ' + panel}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold">AI Server Manager · Perangkat Ollama</h3>
            <p className={'mt-1 text-[11px] leading-relaxed ' + muted}>
              Daftarkan PC, mini PC, laptop, atau server yang menjalankan Kantor AI Device Agent. Dashboard memeriksa status otomatis setiap 20 detik.
            </p>
          </div>
          <button type="button" onClick={() => void refreshAll()} disabled={polling} className="inline-flex items-center gap-1 rounded-md border border-slate-500/30 px-2 py-1 text-[10px]">
            <RefreshCw className={'h-3 w-3 ' + (polling ? 'animate-spin' : '')} /> Periksa semua
          </button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-md bg-slate-500/10 p-2">
            <p className="text-[10px] text-slate-500">Terdaftar</p>
            <p className="text-lg font-bold tabular-nums">{devices.length}</p>
          </div>
          <div className="rounded-md bg-slate-500/10 p-2">
            <p className="text-[10px] text-slate-500">Worker online</p>
            <p className="text-lg font-bold tabular-nums">{summary.online}</p>
          </div>
          <div className="rounded-md bg-slate-500/10 p-2">
            <p className="text-[10px] text-slate-500">Ollama aktif</p>
            <p className="text-lg font-bold tabular-nums">{summary.running}</p>
          </div>
        </div>
      </section>

      <section className={'space-y-2 rounded-lg border p-3 ' + panel}>
        <h3 className="text-xs font-bold">Tambah perangkat</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold" htmlFor="ollama-device-name">Nama perangkat</label>
            <input id="ollama-device-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Contoh: Mini PC Server" className={'w-full rounded-md border px-2 py-1.5 text-xs ' + input} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold" htmlFor="ollama-device-url">URL Worker</label>
            <input id="ollama-device-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://nama-perangkat.ts.net" className={'w-full rounded-md border px-2 py-1.5 font-mono text-xs ' + input} />
          </div>
        </div>
        <button type="button" onClick={addDevice} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white">
          <Plus className="h-3.5 w-3.5" /> Tambah perangkat
        </button>
        <p className={'text-[10px] leading-relaxed ' + muted}>
          URL localhost hanya bisa dipakai dari browser pada komputer yang sama. Untuk mengelola perangkat lain dari internet, gunakan URL HTTPS melalui Tailscale Funnel. Jangan membuka port Ollama 11434 ke internet.
        </p>
      </section>

      <section className={'space-y-1 rounded-lg border p-3 ' + panel}>
        <label htmlFor="active-ollama-device" className="text-xs font-bold">Perangkat Ollama untuk pekerjaan agen</label>
        <select
          id="active-ollama-device"
          value={activeDeviceId ?? ''}
          onChange={(event) => onActiveDeviceChange(event.target.value || null)}
          className={'w-full rounded-md border px-2 py-1.5 text-xs ' + input}
        >
          <option value="">Gunakan URL Ollama dasar dari tab Ollama</option>
          {devices.map((device) => (
            <option key={device.id} value={device.id}>{device.name}</option>
          ))}
        </select>
        <p className={'text-[10px] leading-relaxed ' + muted}>
          Pilihan ini mengarahkan tugas agen ke Ollama pada perangkat terdaftar melalui Worker. Pastikan status Worker dan Ollama sama-sama aktif.
        </p>
      </section>

      {devices.length === 0 && (
        <div className={'rounded-lg border border-dashed p-4 text-center ' + muted}>
          <Server className="mx-auto mb-2 h-6 w-6 opacity-50" />
          <p className="text-xs font-semibold">Belum ada perangkat terdaftar.</p>
          <p className="mt-1 text-[11px]">Pasang Worker pada PC atau mini PC, lalu tambahkan URL-nya di atas.</p>
        </div>
      )}

      {devices.map((device) => {
        const status = statuses[device.id];
        const isOnline = status?.workerOnline === true;
        const running = status?.ollamaRunning === true;
        return (
          <section key={device.id} className={'space-y-2 rounded-lg border p-3 ' + panel}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
                <div className="min-w-0">
                  <h3 className="truncate text-xs font-bold">{device.name}</h3>
                  <p className={'truncate font-mono text-[10px] ' + muted}>{device.workerUrl}</p>
                  <p className={'mt-1 text-[10px] ' + muted}>
                    {status?.hostname ? status.hostname + ' · ' + status.platform : 'Menunggu pemeriksaan perangkat'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-[10px]">
                {isOnline ? <Wifi className="h-3.5 w-3.5 text-emerald-500" /> : <WifiOff className="h-3.5 w-3.5 text-amber-500" />}
                <span className={isOnline ? 'text-emerald-500' : 'text-amber-600'}>{isOnline ? 'Worker online' : 'Offline'}</span>
                {status && isOnline && (
                  <span className={running ? 'ml-1 text-emerald-500' : 'ml-1 text-slate-500'}>
                    · {running ? 'Ollama aktif' : 'Ollama mati'}
                  </span>
                )}
              </div>
            </div>
            {status?.error && <p className="text-[10px] text-amber-600">{status.error}</p>}
            {status?.models && status.models.length > 0 && (
              <p className={'text-[10px] ' + muted}>Model terpasang: {status.models.map((model) => model.name).join(', ')}</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => void refreshAll()} disabled={polling} className="inline-flex items-center gap-1 rounded-md border border-slate-500/30 px-2 py-1 text-[10px]">
                <Activity className="h-3 w-3" /> Status
              </button>
              <button type="button" onClick={() => void runAction(device, 'start')} disabled={!isOnline || !!busy[device.id] || running} className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 px-2 py-1 text-[10px] text-emerald-600 disabled:opacity-40">
                {busy[device.id] === 'start' ? <Loader2 className="h-3 w-3 animate-spin" /> : <CirclePower className="h-3 w-3" />} Aktifkan
              </button>
              <button type="button" onClick={() => void runAction(device, 'stop')} disabled={!isOnline || !!busy[device.id] || !running} className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 px-2 py-1 text-[10px] text-rose-600 disabled:opacity-40">
                {busy[device.id] === 'stop' ? <Loader2 className="h-3 w-3 animate-spin" /> : <CirclePower className="h-3 w-3" />} Matikan
              </button>
              <button type="button" onClick={() => void runAction(device, 'restart')} disabled={!isOnline || !!busy[device.id]} className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 px-2 py-1 text-[10px] text-sky-600 disabled:opacity-40">
                {busy[device.id] === 'restart' ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Restart
              </button>
              <button type="button" onClick={() => {
                if (window.confirm('Hapus ' + device.name + ' dari daftar perangkat?')) {
                  onChange(devices.filter((item) => item.id !== device.id));
                  if (activeDeviceId === device.id) onActiveDeviceChange(null);
                  setStatuses((prev) => { const next = { ...prev }; delete next[device.id]; return next; });
                }
              }} className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-500/30 px-2 py-1 text-[10px]">
                <Trash2 className="h-3 w-3" /> Hapus
              </button>
            </div>
          </section>
        );
      })}

      {error && <p role="alert" className="rounded-md bg-rose-500/10 p-2 text-[11px] text-rose-500">{error}</p>}
      {message && <p role="status" className="rounded-md bg-emerald-500/10 p-2 text-[11px] text-emerald-600">{message}</p>}
      <p className={'text-[10px] leading-relaxed ' + muted}>
        Simpan perubahan pada tombol Simpan Pengaturan Provider. Perintah aktif/matikan hanya ditujukan kepada proses Ollama, bukan untuk mematikan atau me-restart komputer.
      </p>
    </div>
  );
}
