import { auth } from '../firebase/client';

export const TELEGRAM_NOTIFICATIONS_STORAGE_KEY = 'kantor-ai.telegram.enabled';

/**
 * Reports an office event through the authenticated server proxy.
 * The Telegram bot token is never loaded into browser code or localStorage.
 * Notification failures are intentionally swallowed so they cannot stop a job.
 */
export async function laporKantorAI(agen: string, status: string, detail: string): Promise<void> {
  try {
    if (typeof window === 'undefined') return;
    if (window.localStorage.getItem(TELEGRAM_NOTIFICATIONS_STORAGE_KEY) !== 'true') return;

    const user = auth.currentUser;
    if (!user) return;
    const firebaseToken = await user.getIdToken();
    const response = await fetch('/api/telegram/notify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + firebaseToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        agent: String(agen || 'Agen Kantor AI').slice(0, 120),
        status: String(status || 'INFO').slice(0, 80),
        detail: String(detail || '').slice(0, 1200),
      }),
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      // A notification endpoint failure must never interrupt production work.
      return;
    }
  } catch {
    // Telegram is an optional side channel; never propagate its errors.
  }
}
