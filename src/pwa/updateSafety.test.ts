import test from 'node:test';
import assert from 'node:assert/strict';
import { beginPwaUpdateBlocker, getPwaUpdateBlockerCount } from './updateSafety';
import { fetchWithRateLimitRetry } from '../office/retry';

test('PWA update blockers are reference-counted and release idempotently', () => {
  const initial = getPwaUpdateBlockerCount();
  const releaseRender = beginPwaUpdateBlocker('render');
  const releaseUpload = beginPwaUpdateBlocker('upload');
  assert.equal(getPwaUpdateBlockerCount(), initial + 2);
  releaseRender(); releaseRender();
  assert.equal(getPwaUpdateBlockerCount(), initial + 1);
  releaseUpload();
  assert.equal(getPwaUpdateBlockerCount(), initial);
});

test('429 retry uses bounded exponential delays and returns final response', async () => {
  const originalFetch = globalThis.fetch;
  const delays: number[] = [];
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response('{}', { status: calls < 3 ? 429 : 200 }); };
  try {
    const response = await fetchWithRateLimitRetry('/test', {}, { maxRetries: 2, baseDelayMs: 500, sleep: async (ms) => { delays.push(ms); } });
    assert.equal(response.status, 200); assert.equal(calls, 3); assert.deepEqual(delays, [500, 1000]);
  } finally { globalThis.fetch = originalFetch; }
});

test('429 retry stops after configured maximum', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response('{}', { status: 429 }); };
  try {
    const response = await fetchWithRateLimitRetry('/test', {}, { maxRetries: 2, sleep: async () => undefined });
    assert.equal(response.status, 429); assert.equal(calls, 3);
  } finally { globalThis.fetch = originalFetch; }
});
