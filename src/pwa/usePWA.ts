import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { CANONICAL_UPDATE_URL, compareBuildVersions, detectDeviceInstallContext, isRunningOnCanonicalHost, parseRemoteVersionPayload, type DeviceInstallPlatform } from './pwaConfig';
import { isPwaReloadSafe } from './updateSafety';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}
export type PwaUpdateCheckStatus = 'idle' | 'checking' | 'up-to-date' | 'sw-update-ready' | 'remote-update-ready' | 'offline' | 'error';
export interface UsePWAResult {
  isInstallable: boolean; isInstalled: boolean; platform: DeviceInstallPlatform; isIOS: boolean; isAndroid: boolean;
  isOnline: boolean; needRefresh: boolean; offlineReady: boolean; remoteUpdateAvailable: boolean;
  updateStatus: PwaUpdateCheckStatus; updateMessage: string | null; lastCheckedAt: string | null;
  appVersion: string; buildId: string; canonicalUrl: string; isOnCanonicalHost: boolean;
  install: () => Promise<boolean>; checkForUpdates: () => Promise<void>;
  applyUpdate: () => Promise<void>; dismissUpdateBanner: () => void;
}
const UPDATE_POLL_INTERVAL_MS = 5 * 60 * 1000;
const AUTO_RELOAD_KEY = 'kantor-ai-pwa-auto-reload-build';

export function usePWA(): UsePWAResult {
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
  const buildId = typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';
  const canonicalUrl = typeof __CANONICAL_UPDATE_URL__ !== 'undefined' ? __CANONICAL_UPDATE_URL__ : CANONICAL_UPDATE_URL;
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [platform, setPlatform] = useState<DeviceInstallPlatform>('desktop');
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [remoteUpdateAvailable, setRemoteUpdateAvailable] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<PwaUpdateCheckStatus>('idle');
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const checkBusyRef = useRef(false);
  const applyingRef = useRef(false);
  const pendingRef = useRef(false);
  const controllerReadyRef = useRef(false);
  const needRefreshRef = useRef(false);
  const remoteBuildRef = useRef<string | null>(null);
  const isOnCanonicalHost = typeof window !== 'undefined' ? isRunningOnCanonicalHost(window.location.hostname) : false;

  const applyUpdate = useCallback(async () => {
    pendingRef.current = true;
    if (!isPwaReloadSafe() || applyingRef.current) {
      setUpdateMessage('Pembaruan tersedia · menunggu render, upload, penyimpanan, atau pengeditan selesai.');
      return;
    }
    applyingRef.current = true;
    try {
      if (needRefreshRef.current && updateSwRef.current) {
        await updateSwRef.current(false);
        setUpdateMessage('Pembaruan worker diterapkan. Memuat ulang setelah browser mengaktifkan versi baru.');
        return;
      }
      if (remoteBuildRef.current && typeof window !== 'undefined') {
        const targetBuild = remoteBuildRef.current;
        let previous = '';
        try { previous = window.sessionStorage.getItem(AUTO_RELOAD_KEY) || ''; } catch { /* storage disabled */ }
        if (previous !== targetBuild) {
          try { window.sessionStorage.setItem(AUTO_RELOAD_KEY, targetBuild); } catch { /* storage disabled */ }
          window.location.reload();
        }
      }
    } catch {
      applyingRef.current = false;
      setUpdateMessage('Pembaruan tertunda. Browser akan mencoba kembali saat aplikasi idle.');
    }
  }, []);

  const checkForUpdates = useCallback(async () => {
    if (checkBusyRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setUpdateStatus('offline');
      return;
    }
    checkBusyRef.current = true;
    setUpdateStatus('checking');
    try {
      const registration = registrationRef.current;
      if (registration) {
        try { await registration.update(); } catch { /* manifest fallback below */ }
        if (registration.installing && !registration.waiting) {
          setUpdateStatus('checking');
          setUpdateMessage('Service Worker sedang memasang pembaruan; halaman tidak akan dimuat ulang sebelum aman.');
          return;
        }
        if (registration.waiting || needRefreshRef.current) {
          needRefreshRef.current = true;
          setNeedRefresh(true);
          setUpdateStatus('sw-update-ready');
          setUpdateMessage('Versi baru siap · pemasangan otomatis menunggu aplikasi idle.');
          pendingRef.current = true;
          void applyUpdate();
          return;
        }
      }
      const response = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' });
      if (response.ok) {
        const payload = parseRemoteVersionPayload((await response.json()) as unknown);
        const comparison = compareBuildVersions(buildId, payload);
        if (comparison.hasRemoteUpdate) {
          remoteBuildRef.current = comparison.remoteBuildId;
          setRemoteUpdateAvailable(true);
          setUpdateStatus('remote-update-ready');
          setUpdateMessage('Versi baru tersedia · akan diterapkan otomatis setelah aplikasi idle.');
          pendingRef.current = true;
          void applyUpdate();
          return;
        }
        remoteBuildRef.current = null;
        setRemoteUpdateAvailable(false);
      }
      setUpdateStatus('up-to-date');
      setUpdateMessage('Sinkron otomatis · aplikasi menggunakan versi terbaru.');
      setLastCheckedAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch {
      setUpdateStatus('error');
      setUpdateMessage('Pemeriksaan versi tertunda · akan dicoba kembali saat online.');
    } finally {
      checkBusyRef.current = false;
    }
  }, [applyUpdate, buildId]);

  const install = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') { setIsInstalled(true); setDeferredPrompt(null); return true; }
    return false;
  }, [deferredPrompt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const context = detectDeviceInstallContext({
      userAgent: navigator.userAgent,
      displayModeStandalone: window.matchMedia('(display-mode: standalone)').matches,
      navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    });
    setPlatform(context.platform);
    setIsInstalled(context.isInstalled);
    const media = window.matchMedia('(display-mode: standalone)');
    const display = (event: MediaQueryListEvent) => { if (event.matches) setIsInstalled(true); };
    const beforeInstall = (event: Event) => { event.preventDefault(); setDeferredPrompt(event as BeforeInstallPromptEvent); };
    const installed = () => { setIsInstalled(true); setDeferredPrompt(null); };
    const online = () => { setIsOnline(true); void checkForUpdates(); };
    const offline = () => setIsOnline(false);
    media.addEventListener?.('change', display);
    window.addEventListener('beforeinstallprompt', beforeInstall);
    window.addEventListener('appinstalled', installed);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      media.removeEventListener?.('change', display);
      window.removeEventListener('beforeinstallprompt', beforeInstall);
      window.removeEventListener('appinstalled', installed);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [checkForUpdates]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let pollTimer: number | undefined;
    const onControllerChange = () => {
      if (!pendingRef.current) return;
      controllerReadyRef.current = true;
      applyingRef.current = false;
      if (isPwaReloadSafe()) {
        pendingRef.current = false;
        window.location.reload();
      } else {
        setUpdateMessage('Pembaruan siap · muat ulang ditunda sampai aktivitas aktif selesai.');
      }
    };
    const attemptPending = () => {
      if (!pendingRef.current || !isPwaReloadSafe()) return;
      if (controllerReadyRef.current) {
        pendingRef.current = false;
        window.location.reload();
        return;
      }
      if (!applyingRef.current) void applyUpdate();
    };
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        needRefreshRef.current = true;
        setNeedRefresh(true);
        setUpdateStatus('sw-update-ready');
        setUpdateMessage('Versi baru siap · pemasangan otomatis menunggu aplikasi idle.');
        pendingRef.current = true;
        attemptPending();
      },
      onOfflineReady() { setOfflineReady(true); },
      onRegisteredSW(_url, registration) {
        if (!registration) return;
        registrationRef.current = registration;
        void checkForUpdates();
        pollTimer = window.setInterval(() => {
          if (navigator.onLine && document.visibilityState === 'visible') void checkForUpdates();
        }, UPDATE_POLL_INTERVAL_MS);
      },
    });
    updateSwRef.current = updateSW;
    const visible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) { void checkForUpdates(); attemptPending(); }
    };
    const focus = () => { if (navigator.onLine) { void checkForUpdates(); attemptPending(); } };
    const focusout = () => window.setTimeout(attemptPending, 0);
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', focus);
    document.addEventListener('focusout', focusout, true);
    window.addEventListener('pwa-update-idle', attemptPending);
    void checkForUpdates();
    return () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', focus);
      document.removeEventListener('focusout', focusout, true);
      window.removeEventListener('pwa-update-idle', attemptPending);
    };
  }, [applyUpdate, buildId, checkForUpdates]);

  const dismissUpdateBanner = useCallback(() => undefined, []);
  return {
    isInstallable: Boolean(deferredPrompt), isInstalled, platform,
    isIOS: platform === 'ios', isAndroid: platform === 'android', isOnline,
    needRefresh, offlineReady, remoteUpdateAvailable, updateStatus, updateMessage,
    lastCheckedAt, appVersion, buildId, canonicalUrl, isOnCanonicalHost,
    install, checkForUpdates, applyUpdate, dismissUpdateBanner,
  };
}
