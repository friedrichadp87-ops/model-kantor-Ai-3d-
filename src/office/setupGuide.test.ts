import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SETUP_GUIDE_STEPS,
  computeChecklistProgress,
  shouldAutoOpenSetupGuide,
} from './setupGuide';

test('shouldAutoOpenSetupGuide opens on first launch, respects dismissal and ?autostart=1', () => {
  assert.equal(shouldAutoOpenSetupGuide({ dismissedFlag: null, searchQuery: '' }), true);
  assert.equal(shouldAutoOpenSetupGuide({ dismissedFlag: 'false', searchQuery: '' }), true);
  assert.equal(shouldAutoOpenSetupGuide({ dismissedFlag: 'true', searchQuery: '' }), false);
  assert.equal(
    shouldAutoOpenSetupGuide({ dismissedFlag: null, searchQuery: '?autostart=1' }),
    false
  );
  assert.equal(
    shouldAutoOpenSetupGuide({ dismissedFlag: null, searchQuery: '?floor=1&autostart=1' }),
    false
  );
});

test('computeChecklistProgress tracks unique valid step IDs accurately', () => {
  assert.deepEqual(computeChecklistProgress([]), { completed: 0, total: 3, percent: 0 });
  assert.deepEqual(computeChecklistProgress(['get-gemini-key']), {
    completed: 1,
    total: 3,
    percent: 33,
  });
  assert.deepEqual(
    computeChecklistProgress(['get-gemini-key', 'set-secrets', 'get-gemini-key', 'unknown']),
    { completed: 2, total: 3, percent: 67 }
  );
  assert.deepEqual(
    computeChecklistProgress(['get-gemini-key', 'set-secrets', 'sync-firebase']),
    { completed: 3, total: 3, percent: 100 }
  );
});

test('setup guide directs users to one in-app API Key Manager without Netlify secrets', () => {
  assert.equal(SETUP_GUIDE_STEPS.length, 3);
  const apiStep = SETUP_GUIDE_STEPS.find((step) => step.id === 'set-secrets');
  assert.ok(apiStep);
  assert.match(apiStep.title, /Pengaturan Kantor AI 3D/);
  assert.match(apiStep.summary, /Tidak perlu/);
  assert.ok(apiStep.bullets.some((item) => item.includes('API Key Manager')));
  assert.ok(apiStep.bullets.some((item) => item.includes('ElevenLabs')));
});
