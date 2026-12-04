import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeProviderSecretMap,
  encodeProviderSecretMap,
  getProviderSecretStatus,
  PROVIDER_SECRET_KEYS,
  saveProviderSecrets,
  validateProviderSecretInput,
} from './providerSecrets';

test('all Gemini and ElevenLabs API key slots round-trip through Firestore map values', () => {
  const secrets = {
    GEMINI_API_KEY: 'AIza-global-test-key',
    GEMINI_API_KEY_DAILY_FAITH: 'AIza-daily-faith-test-key',
    GEMINI_API_KEY_STORIES_3D: 'AIza-stories-test-key',
    GEMINI_API_KEY_FACTS_MYSTERIES: 'AIza-facts-test-key',
    ELEVENLABS_API_KEY: 'eleven-global-test-key',
    ELEVENLABS_API_KEY_DAILY_FAITH: 'eleven-daily-test-key',
    ELEVENLABS_API_KEY_STORIES_3D: 'eleven-stories-test-key',
    ELEVENLABS_API_KEY_FACTS_MYSTERIES: 'eleven-facts-test-key',
    TELEGRAM_BOT_TOKEN: '123456789:telegram-test-token',
    TELEGRAM_CHAT_ID: '1234567',
  };
  const encoded = encodeProviderSecretMap(secrets);
  assert.deepEqual(decodeProviderSecretMap(encoded), secrets);
  assert.equal(JSON.stringify(encoded).includes('GEMINI_API_KEY'), true);
  assert.equal(PROVIDER_SECRET_KEYS.length, 14);
});

test('status reports only whether each key is saved, never its value', () => {
  const secret = 'AIza-private-test-key';
  const status = getProviderSecretStatus({ GEMINI_API_KEY: secret });
  assert.deepEqual(status.GEMINI_API_KEY, { configured: true, source: 'app' });
  assert.deepEqual(status.ELEVENLABS_API_KEY, { configured: false, source: 'missing' });
  const envStatus = getProviderSecretStatus({}, { OPENAI_API_KEY: 'sk-test-env-secret-123' });
  assert.deepEqual(envStatus.OPENAI_API_KEY, { configured: true, source: 'environment' });
  assert.equal(JSON.stringify(envStatus).includes('sk-test-env-secret-123'), false);
  assert.equal(JSON.stringify(status).includes(secret), false);
});

test('provider key inputs reject unknown slots, short keys, and non-text values', () => {
  assert.throws(() => validateProviderSecretInput({ UNKNOWN_API_KEY: 'some-long-key' }), /tidak dikenal/);
  assert.throws(() => validateProviderSecretInput({ GEMINI_API_KEY: 'short' }), /terlalu pendek/);
  assert.throws(() => validateProviderSecretInput({ ELEVENLABS_API_KEY: 123 }), /harus berupa teks/);
  assert.deepEqual(validateProviderSecretInput({ GEMINI_API_KEY: '  AIza-valid-test-key  ' }), {
    GEMINI_API_KEY: 'AIza-valid-test-key',
  });
});

test('account key map is a plain Firestore map with only supported provider slots', () => {
  const payload = encodeProviderSecretMap({
    GEMINI_API_KEY: 'AIza-account-only-key',
    ELEVENLABS_API_KEY: 'eleven-account-only-key',
  });
  assert.deepEqual(Object.keys(payload).sort(), ['ELEVENLABS_API_KEY', 'GEMINI_API_KEY']);
  assert.equal(payload.GEMINI_API_KEY.stringValue, 'AIza-account-only-key');
  assert.deepEqual(decodeProviderSecretMap(payload), {
    GEMINI_API_KEY: 'AIza-account-only-key',
    ELEVENLABS_API_KEY: 'eleven-account-only-key',
  });
});


test('saveProviderSecrets writes keys to the authenticated account Firestore document', async () => {
  const originalFetch = globalThis.fetch;
  const originalProjectId = process.env.FIREBASE_PROJECT_ID;
  const calls: Array<{ url: string; method: string; authorization: string; body?: string }> = [];
  process.env.FIREBASE_PROJECT_ID = 'kantor-ai-agent-creator';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method,
      authorization: headers.get('authorization') ?? '',
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    if (method === 'GET') return new Response(null, { status: 404 });
    if (method === 'PATCH') return new Response(JSON.stringify({ name: 'apiKeys' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    return new Response(null, { status: 405 });
  }) as typeof fetch;

  try {
    const saved = await saveProviderSecrets(
      'test-google-owner-uid',
      'test-firebase-id-token',
      {
        GEMINI_API_KEY: 'AIza-account-test-key',
        ELEVENLABS_API_KEY: 'eleven-account-test-key',
      }
    );

    assert.deepEqual(saved, {
      GEMINI_API_KEY: 'AIza-account-test-key',
      ELEVENLABS_API_KEY: 'eleven-account-test-key',
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[1].method, 'PATCH');
    assert.ok(calls.every((call) => call.authorization === 'Bearer test-firebase-id-token'));
    assert.ok(calls.every((call) => call.url.includes('/users/test-google-owner-uid/providerSecrets/apiKeys')));
    const patchBody = JSON.parse(calls[1].body ?? '{}') as {
      fields?: { apiKeys?: { mapValue?: { fields?: Record<string, { stringValue?: string }> } } };
    };
    assert.equal(patchBody.fields?.apiKeys?.mapValue?.fields?.GEMINI_API_KEY?.stringValue, 'AIza-account-test-key');
    assert.equal(patchBody.fields?.apiKeys?.mapValue?.fields?.ELEVENLABS_API_KEY?.stringValue, 'eleven-account-test-key');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = originalProjectId;
  }
});

test('provider secret store accepts Telegram bot token and short numeric chat ids', () => {
  const value = validateProviderSecretInput({
    TELEGRAM_BOT_TOKEN: '123456789:telegram-test-token',
    TELEGRAM_CHAT_ID: '1234567',
  });
  assert.equal(value.TELEGRAM_BOT_TOKEN, '123456789:telegram-test-token');
  assert.equal(value.TELEGRAM_CHAT_ID, '1234567');
  const status = getProviderSecretStatus(value);
  assert.equal(status.TELEGRAM_BOT_TOKEN.configured, true);
  assert.equal(status.TELEGRAM_CHAT_ID.configured, true);
});
