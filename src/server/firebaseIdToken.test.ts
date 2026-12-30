import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedFirebaseUid, verifyFirebaseIdToken } from './firebaseIdToken';

test('Firebase ID token verifier rejects unsupported JWT algorithms before trusting claims', async () => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = [
    encode({ alg: 'HS256', kid: 'not-a-google-key', typ: 'JWT' }),
    encode({ aud: 'kantor-ai-3d-8ba51', sub: 'owner-uid' }),
    'signature',
  ].join('.');
  await assert.rejects(verifyFirebaseIdToken(token), /Unsupported Firebase ID token signature/);
});

test('backend API allowlist accepts only the configured Owner UID', () => {
  const previousOwner = process.env.KANTOR_OWNER_UID;
  try {
    process.env.KANTOR_OWNER_UID = 'google-owner-uid';
    assert.equal(isAllowedFirebaseUid('google-owner-uid'), true);
    assert.equal(isAllowedFirebaseUid('another-authenticated-user'), false);
    assert.equal(isAllowedFirebaseUid(''), false);
    assert.equal(isAllowedFirebaseUid('   '), false);
    delete process.env.KANTOR_OWNER_UID;
    assert.equal(isAllowedFirebaseUid('google-owner-uid'), false);
  } finally {
    if (previousOwner === undefined) delete process.env.KANTOR_OWNER_UID;
    else process.env.KANTOR_OWNER_UID = previousOwner;
  }
});
