import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createYoutubeOAuthState,
  decryptYoutubeRefreshToken,
  encryptYoutubeRefreshToken,
  getYoutubeOAuthConfig,
  getYoutubeOAuthClientCredentials,
  getYoutubeRedirectUri,
  saveYoutubeOAuthClientCredentials,
  validateYoutubeOAuthClientCredentials,
  isYoutubeChannelId,
  isYoutubePrivacyStatus,
  sanitizeYoutubeConnection,
  verifyYoutubeOAuthState,
} from './youtubeOAuth';

const secret = 'unit-test-state-secret-that-is-longer-than-32-characters';
const key = Buffer.from('0123456789abcdef0123456789abcdef');

test('YouTube OAuth state is signed, UID-bound, and expires after ten minutes', () => {
  const state = createYoutubeOAuthState('owner-uid', 'bible-stories-3d', secret, 1_000_000);
  const parsed = verifyYoutubeOAuthState(state, secret, 1_000_000 + 60_000);
  assert.equal(parsed.uid, 'owner-uid');
  assert.equal(parsed.channelId, 'bible-stories-3d');
  assert.throws(() => verifyYoutubeOAuthState(state, secret + '-tampered', 1_000_000 + 60_000));
  assert.throws(() => verifyYoutubeOAuthState(state, secret, 1_000_000 + 11 * 60_000));
});

test('YouTube OAuth state rejects tampering and unknown channel IDs', () => {
  const state = createYoutubeOAuthState('owner-uid', 'daily-faith-inspiration', secret, 2_000_000);
  const [payload, signature] = state.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      version: 1,
      uid: 'other-user',
      channelId: 'daily-faith-inspiration',
      issuedAt: 2_000_000,
      nonce: '12345678901234567890',
    })
  ).toString('base64url');
  assert.notEqual(payload, tamperedPayload);
  assert.throws(() => verifyYoutubeOAuthState(`${tamperedPayload}.${signature}`, secret, 2_000_000));
  assert.equal(isYoutubeChannelId('bible-facts-mysteries'), true);
  assert.equal(isYoutubeChannelId('unknown-channel'), false);
  assert.equal(isYoutubePrivacyStatus('private'), true);
  assert.equal(isYoutubePrivacyStatus('everyone'), false);
});

test('YouTube refresh tokens are encrypted with authenticated AES-256-GCM and round-trip', () => {
  const encoded = encryptYoutubeRefreshToken('refresh-token-secret', key);
  assert.ok(!encoded.includes('refresh-token-secret'));
  assert.equal(decryptYoutubeRefreshToken(encoded, key), 'refresh-token-secret');
  assert.throws(() => decryptYoutubeRefreshToken(encoded, Buffer.alloc(32, 7)));
});

test('connection response never exposes encrypted refresh token or internal fields', () => {
  const result = sanitizeYoutubeConnection('bible-stories-3d', {
    status: 'connected',
    encryptedRefreshToken: 'must-never-return',
    autoUploadEnabled: true,
    privacyStatus: 'unlisted',
    googleEmail: 'channel@example.com',
    targetChannelLabel: 'Bible Stories',
    connectedAt: '2026-11-28T00:00:00.000Z',
  });
  assert.equal(result.connected, true);
  assert.equal(result.autoUploadEnabled, true);
  assert.equal(result.privacyStatus, 'unlisted');
  assert.equal('encryptedRefreshToken' in result, false);
});


test('YouTube Web OAuth credentials require a valid Web Client ID and non-empty secret', () => {
  const credentials = {
    clientId: '123456789012-abcdef0123456789.apps.googleusercontent.com',
    clientSecret: 'GOCSPX-test-client-secret-value',
  };
  assert.deepEqual(validateYoutubeOAuthClientCredentials(credentials), credentials);
  assert.throws(
    () => validateYoutubeOAuthClientCredentials({ clientId: 'desktop-client-id', clientSecret: 'GOCSPX-test-client-secret-value' }),
    /Web application Client ID/
  );
  assert.throws(
    () => validateYoutubeOAuthClientCredentials({ clientId: credentials.clientId, clientSecret: 'short' }),
    /Client Secret tidak valid/
  );
});

test('YouTube OAuth redirect URI is derived from the deployed site URL, not a custom Netlify variable', () => {
  const previousUrl = process.env.URL;
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.URL = 'https://officecontent.netlify.app';
    process.env.NODE_ENV = 'production';
    assert.equal(getYoutubeRedirectUri(), 'https://officecontent.netlify.app/');
  } finally {
    if (previousUrl === undefined) delete process.env.URL;
    else process.env.URL = previousUrl;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('YouTube OAuth credentials are stored in the signed-in owner document and never need a Netlify secret variable', async () => {
  const originalFetch = globalThis.fetch;
  const originalProjectId = process.env.FIREBASE_PROJECT_ID;
  process.env.FIREBASE_PROJECT_ID = 'kantor-ai-agent-creator';
  const calls: Array<{ url: string; method: string; authorization: string; body?: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      method: String(init?.method ?? 'GET').toUpperCase(),
      authorization: headers.get('authorization') ?? '',
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(JSON.stringify({ name: 'youtubeOAuth' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const saved = await saveYoutubeOAuthClientCredentials(
      'google-owner-uid',
      'firebase-id-token',
      {
        clientId: '123456789012-abcdef0123456789.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-test-client-secret-value',
      }
    );
    assert.equal(saved.clientId, '123456789012-abcdef0123456789.apps.googleusercontent.com');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'PATCH');
    assert.equal(calls[0].authorization, 'Bearer firebase-id-token');
    assert.ok(calls[0].url.includes('/users/google-owner-uid/providerSecrets/youtubeOAuth'));
    const body = JSON.parse(calls[0].body ?? '{}') as {
      fields?: { clientId?: { stringValue?: string }; clientSecret?: { stringValue?: string }; updatedAt?: { timestampValue?: string } };
    };
    assert.equal(body.fields?.clientId?.stringValue, saved.clientId);
    assert.equal(body.fields?.clientSecret?.stringValue, 'GOCSPX-test-client-secret-value');
    assert.ok(body.fields?.updatedAt?.timestampValue);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = originalProjectId;
  }
});

test('YouTube OAuth config derives state and refresh-token keys from the account Client Secret', async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.URL;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    fields: {
      clientId: { stringValue: '123456789012-abcdef0123456789.apps.googleusercontent.com' },
      clientSecret: { stringValue: 'GOCSPX-test-client-secret-value' },
    },
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })) as typeof fetch;
  process.env.URL = 'https://officecontent.netlify.app';
  try {
    const config = await getYoutubeOAuthConfig('google-owner-uid', 'firebase-id-token');
    assert.equal(config.redirectUri, 'https://officecontent.netlify.app/');
    assert.ok(config.stateSecret.length >= 32);
    assert.equal(config.encryptionKey.length, 32);
    const stored = await getYoutubeOAuthClientCredentials('google-owner-uid', 'firebase-id-token');
    assert.equal(stored?.clientId, config.clientId);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.URL;
    else process.env.URL = originalUrl;
  }
});
