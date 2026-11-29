import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedFirebaseUid, verifyFirebaseIdToken } from './firebaseIdToken';

test('Firebase ID token verifier rejects unsupported JWT algorithms before trusting claims', async () => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = [
    encode({ alg: 'HS256', kid: 'not-a-google-key', typ: 'JWT' }),
    encode({ aud: 'kantor-ai-agent-creator', sub: 'owner-uid' }),
    'signature',
  ].join('.');
  await assert.rejects(verifyFirebaseIdToken(token), /Unsupported Firebase ID token signature/);
});

test('verified Firebase accounts need no Netlify UID allowlist', () => {
  const previousAllowed = process.env.FIREBASE_ALLOWED_UIDS;
  try {
    delete process.env.FIREBASE_ALLOWED_UIDS;
    assert.equal(isAllowedFirebaseUid('google-owner-uid'), true);
    assert.equal(isAllowedFirebaseUid('another-authenticated-user'), true);
    assert.equal(isAllowedFirebaseUid(''), false);
    assert.equal(isAllowedFirebaseUid('   '), false);
  } finally {
    if (previousAllowed === undefined) delete process.env.FIREBASE_ALLOWED_UIDS;
    else process.env.FIREBASE_ALLOWED_UIDS = previousAllowed;
  }
});
