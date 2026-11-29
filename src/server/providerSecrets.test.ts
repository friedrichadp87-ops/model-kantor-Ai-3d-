import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptProviderSecrets, encryptProviderSecrets } from './providerSecrets';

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
