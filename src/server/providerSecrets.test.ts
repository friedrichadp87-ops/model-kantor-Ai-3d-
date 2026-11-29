import test from 'node:test';
import assert from 'node:assert/strict';
import {\n  decryptProviderSecrets,\n  encryptProviderSecrets,\n  getProviderSecretStatus,\n  PROVIDER_SECRET_KEYS,\n} from './providerSecrets';

const originalKey = process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;

test('provider secrets are encrypted and can be decrypted with the server key', () => {
  process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  const secrets = {
    GEMINI_API_KEY: 'AIza-test-provider-key',
    ELEVENLABS_API_KEY: 'eleven-test-provider-key',
  };
  const encrypted = encryptProviderSecrets(secrets);
  assert.equal(JSON.stringify(encrypted).includes(secrets.GEMINI_API_KEY), false);
  assert.deepEqual(decryptProviderSecrets(encrypted), secrets);
  if (originalKey === undefined) delete process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
  else process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = originalKey;
});

test('provider secret decryption fails closed when ciphertext is altered', () => {
  process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  const encrypted = encryptProviderSecrets({ GEMINI_API_KEY: 'AIza-test-provider-key' });
  encrypted.ciphertext = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptProviderSecrets(encrypted));
  if (originalKey === undefined) delete process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
  else process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = originalKey;
});

test('all four Gemini floor keys are supported by the encrypted Firestore vault and status API', () => {
  process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  const envKeys = [
    'GEMINI_API_KEY',
    'GEMINI_API_KEY_DAILY_FAITH',
    'GEMINI_API_KEY_STORIES_3D',
    'GEMINI_API_KEY_FACTS_MYSTERIES',
  ] as const;
  const previousValues = new Map(envKeys.map((key) => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];

  try {
    const secrets = {
      GEMINI_API_KEY: 'AIza-global-test-key',
      GEMINI_API_KEY_DAILY_FAITH: 'AIza-daily-faith-test-key',
      GEMINI_API_KEY_STORIES_3D: 'AIza-stories-test-key',
      GEMINI_API_KEY_FACTS_MYSTERIES: 'AIza-facts-test-key',
    };
    const encrypted = encryptProviderSecrets(secrets);
    const serialized = JSON.stringify(encrypted);

    for (const key of Object.values(secrets)) {
      assert.equal(serialized.includes(key), false, 'plaintext key must not appear in Firestore ciphertext');
    }

    const restored = decryptProviderSecrets(encrypted);
    assert.deepEqual(restored, secrets);

    for (const name of envKeys) {
      assert.ok((PROVIDER_SECRET_KEYS as readonly string[]).includes(name));
      assert.deepEqual(getProviderSecretStatus(restored)[name], {
        configured: true,
        source: 'app',
      });
    }

    assert.deepEqual(getProviderSecretStatus({})['GEMINI_API_KEY_DAILY_FAITH'], {
      configured: false,
      source: 'missing',
    });
  } finally {
    for (const key of envKeys) {
      const value = previousValues.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (originalKey === undefined) delete process.env.PROVIDER_SECRETS_ENCRYPTION_KEY;
    else process.env.PROVIDER_SECRETS_ENCRYPTION_KEY = originalKey;
  }
});
