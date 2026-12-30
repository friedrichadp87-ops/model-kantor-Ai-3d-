export interface RateLimitRetryOptions { maxRetries?: number; baseDelayMs?: number; maxDelayMs?: number; sleep?: (milliseconds: number, signal?: AbortSignal | null) => Promise<void>; }
function wait(milliseconds: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Request aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, milliseconds);
    function done() { signal?.removeEventListener('abort', abort); resolve(); }
    function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new DOMException('Request aborted', 'AbortError')); }
    signal?.addEventListener('abort', abort, { once: true });
  });
}
/** Retry only HTTP 429 responses, which explicitly indicate that the request was rejected. */
export async function fetchWithRateLimitRetry(input: RequestInfo | URL, init: RequestInit = {}, options: RateLimitRetryOptions = {}): Promise<Response> {
  const maxRetries = Math.max(0, Math.min(3, Math.floor(options.maxRetries ?? 2)));
  const baseDelayMs = Math.max(250, options.baseDelayMs ?? 1000);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 8000);
  const sleep = options.sleep ?? wait;
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(input, init);
    if (response.status !== 429 || attempt >= maxRetries) return response;
    await response.body?.cancel().catch(() => undefined);
    const retryAfter = response.headers.get('Retry-After');
    const retrySeconds = retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter) ? Number(retryAfter) : 0;
    await sleep(Math.min(maxDelayMs, Math.max(baseDelayMs * (2 ** attempt), retrySeconds * 1000)), init.signal);
  }
}
