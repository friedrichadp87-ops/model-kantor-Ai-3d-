import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const packageJson = readJson('package.json');
const pagesConfig = readJson('wrangler.jsonc');
const workerConfig = readJson('wrangler.worker.jsonc');

assert.equal(packageJson.scripts.deploy, 'npm run deploy:cloudflare:worker');
assert.ok(
  packageJson.scripts['deploy:cloudflare:worker'].includes('wrangler deploy --config wrangler.worker.jsonc'),
  'Worker deploy must explicitly select wrangler.worker.jsonc.'
);
assert.ok(
  packageJson.scripts['deploy:cloudflare:pages'].includes('wrangler pages deploy dist'),
  'Pages deploy must use the Wrangler Pages command and dist directory.'
);

assert.equal(pagesConfig.pages_build_output_dir, './dist');
assert.equal(
  pagesConfig.services?.find((binding) => binding.binding === 'KANTOR_API')?.service,
  'kantor-ai-3d',
  'Pages must retain the private KANTOR_API Service Binding.'
);
assert.equal('main' in pagesConfig, false, 'Pages config must not declare a Worker entrypoint.');

assert.equal(workerConfig.name, 'kantor-ai-3d');
assert.equal(workerConfig.main, './cloudflare/worker.ts');
assert.equal(workerConfig.assets?.directory, './dist');
assert.ok(workerConfig.assets?.run_worker_first?.includes('/api/*'));
assert.equal(workerConfig.vars?.FIREBASE_PROJECT_ID, 'kantor-ai-3d-8ba51');
assert.equal('d1_databases' in workerConfig, false, 'Application data must remain in Firebase Firestore, not D1.');
assert.equal(workerConfig.queues?.producers?.find((item) => item.binding === 'AGENT_QUEUE')?.queue, 'kantor-ai-agent-queue');
const queueConsumer = workerConfig.queues?.consumers?.find((item) => item.queue === 'kantor-ai-agent-queue');
assert.ok(queueConsumer, 'Autonomous orchestrator Queue consumer must be configured.');
assert.equal(queueConsumer.max_batch_size, 1);
assert.equal(queueConsumer.max_retries, 3);
assert.equal(queueConsumer.dead_letter_queue, 'kantor-ai-agent-dlq');
assert.ok(workerConfig.triggers?.crons?.includes('*/15 * * * *'));
assert.equal('queues' in pagesConfig, false, 'Pages configuration must not be changed by the Worker queue setup.');
assert.equal('r2_buckets' in workerConfig, false, 'Binary media storage is not configured on Cloudflare R2.');

console.log('Cloudflare deployment verified: Worker/Pages hosting only; application data and auth use Firebase.');
