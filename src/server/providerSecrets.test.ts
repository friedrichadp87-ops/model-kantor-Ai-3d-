import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  decodeProviderSecretMap,
  encodeProviderSecretMap,
  getProviderSecretStatus,
  PROVIDER_SECRET_KEYS,
  saveProviderSecrets,
  validateProviderSecretInput,
} from './providerSecrets';

test('all provider slots round-trip through Firestore map values', () => {
  const secrets = {
    GEMINI_API_KEY: 'AIza-global-test-key',
    GEMINI_API_KEY_DAILY_FAITH: 'AIza-daily-faith-test-key',
    GEMINI_API_KEY_STORIES_3D: 'AIza-stories-test-key',
    GEMINI_API_KEY_FACTS_MYSTERIES: 'AIza-facts-test-key',
    ELEVENLABS_API_KEY: 'eleven-global-test-key',
    ELEVENLABS_API_KEY_DAILY_FAITH: 'eleven-daily-test-key',
    ELEVENLABS_API_KEY_STORIES_3D: 'eleven-stories-test-key',
    ELEVENLABS_API_KEY_FACTS_MYSTERIES: 'eleven-facts-test-key',
  };
  const encoded = encodeProviderSecretMap(secrets);
  assert.deepEqual(decodeProviderSecretMap(encoded), secrets);
  assert.equal(PROVIDER_SECRET_KEYS.length, 12);
});

test('status reports configuration only and never exposes secret values', () => {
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

test('saveProviderSecrets migrates the legacy vault and writes separate floor documents using a service account', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['FIREBASE_PROJECT_ID', 'KANTOR_OWNER_UID', 'FIREBASE_SERVICE_ACCOUNT_JSON'] as const;
  const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const serviceAccount = {
    type: 'service_account',
    project_id: 'kantor-ai-3d-8ba51',
    client_email: 'worker-test@kantor-ai-3d-8ba51.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
  process.env.FIREBASE_PROJECT_ID = serviceAccount.project_id;
  process.env.KANTOR_OWNER_UID = 'test-owner-uid';
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(serviceAccount);

  const docs = new Map<string, any>();
  const legacyKeys = {
    GEMINI_API_KEY: 'AIza-legacy-global-key',
    GEMINI_API_KEY_DAILY_FAITH: 'AIza-legacy-floor1-key',
  };
  docs.set('users/test-owner-uid/providerSecrets/apiKeys', {
    fields: { apiKeys: { mapValue: { fields: encodeProviderSecretMap(legacyKeys) } } },
  });
  const calls: Array<{ path: string; method: string; authorization: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') {
      const form = new URLSearchParams(String(init?.body ?? ''));
      assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      assert.ok(form.get('assertion'));
      return new Response(JSON.stringify({ access_token: 'test-worker-access-token', expires_in: 3600 }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    const path = url.pathname.split('/documents/')[1] ?? '';
    const method = String(init?.method ?? 'GET').toUpperCase();
    const authorization = new Headers(init?.headers).get('authorization') ?? '';
    calls.push({ path, method, authorization });
    if (method === 'GET') {
      const found = docs.get(path);
      if (!found) return new Response(null, { status: 404 });
      return new Response(JSON.stringify(found), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (method === 'PATCH') {
      docs.set(path, JSON.parse(String(init?.body ?? '{}')));
      return new Response(JSON.stringify({ name: path }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(null, { status: 405 });
  }) as typeof fetch;

  try {
    const saved = await saveProviderSecrets('test-owner-uid', 'not-used-firebase-id-token', {
      ELEVENLABS_API_KEY: 'eleven-floor2-test-key',
      OPENAI_API_KEY_FACTS_MYSTERIES: 'sk-floor3-test-key',
    });
    assert.deepEqual(saved, {
      ...legacyKeys,
      ELEVENLABS_API_KEY: 'eleven-floor2-test-key',
      OPENAI_API_KEY_FACTS_MYSTERIES: 'sk-floor3-test-key',
    });
    assert.ok(calls.every((call) => call.authorization === 'Bearer test-worker-access-token'));
    for (const id of ['global', 'floor-1', 'floor-2', 'floor-3']) {
      assert.ok(calls.some((call) => call.path === 'floorSecrets/' + id && call.method === 'PATCH'));
    }
    assert.ok(!calls.some((call) => call.path === 'users/test-owner-uid/providerSecrets/apiKeys' && call.method === 'PATCH'));
    const floor1Doc = docs.get('floorSecrets/floor-1');
    assert.equal(floor1Doc.fields.apiKeys.mapValue.fields.GEMINI_API_KEY_DAILY_FAITH.stringValue, 'AIza-legacy-floor1-key');
    const floor3Doc = docs.get('floorSecrets/floor-3');
    assert.equal(floor3Doc.fields.apiKeys.mapValue.fields.OPENAI_API_KEY_FACTS_MYSTERIES.stringValue, 'sk-floor3-test-key');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      const oldValue = previousEnv[key];
      if (oldValue === undefined) delete process.env[key];
      else process.env[key] = oldValue;
    }
  }
});
