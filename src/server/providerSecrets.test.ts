import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeProviderSecretMap,
  encodeProviderSecretMap,
  getProviderSecretStatus,
  PROVIDER_SECRET_KEYS,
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
  };
  const encoded = encodeProviderSecretMap(secrets);
  assert.deepEqual(decodeProviderSecretMap(encoded), secrets);
  assert.equal(JSON.stringify(encoded).includes('GEMINI_API_KEY'), true);
  assert.equal(PROVIDER_SECRET_KEYS.length, 8);
});

test('status reports only whether each key is saved, never its value', () => {
  const secret = 'AIza-private-test-key';
  const status = getProviderSecretStatus({ GEMINI_API_KEY: secret });
  assert.deepEqual(status.GEMINI_API_KEY, { configured: true, source: 'app' });
  assert.deepEqual(status.ELEVENLABS_API_KEY, { configured: false, source: 'missing' });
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

test('new Firestore credential format does not require a Netlify encryption key', () => {
  const original = process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
  try {
    delete process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
    const payload = encodeProviderSecretMap({ GEMINI_API_KEY: 'AIza-no-env-needed' });
    assert.deepEqual(decodeProviderSecretMap(payload), {
      GEMINI_API_KEY: 'AIza-no-env-needed',
    });
  } finally {
    if (original === undefined) delete process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
    else process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = original;
  }
});
