import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const config = JSON.parse(readFileSync('wrangler.worker.jsonc', 'utf8'));
const schema = readFileSync('migrations/0001_cloud_storage.sql', 'utf8');
const storageApi = readFileSync('cloudflare/storage-api.ts', 'utf8');
const worker = readFileSync('cloudflare/worker.ts', 'utf8');
const migrationClient = readFileSync('src/firebase/cloudflareMigration.ts', 'utf8');
const migrationPanel = readFileSync('src/components/CloudflareMigrationPanel.tsx', 'utf8');
const settingsDrawer = readFileSync('src/components/ProviderSettingsDrawer.tsx', 'utf8');
const deployScript = readFileSync('scripts/deploy-cloudflare-worker.mjs', 'utf8');

assert.equal(config.name, 'kantor-ai-3d');
assert.equal(config.d1_databases?.[0]?.binding, 'DB');
assert.equal(config.d1_databases?.[0]?.database_name, 'kantor-ai-3d-prod');
assert.equal(config.d1_databases?.[0]?.database_id, '055000c0-dfa4-47d5-8928-f7bd64c6b1c0');
assert.equal(config.d1_databases?.[0]?.migrations_dir, './migrations');
assert.ok(packageJson.scripts['db:migrate:remote']?.includes('migrations apply DB --remote'));
assert.equal(packageJson.scripts.deploy, 'node scripts/deploy-cloudflare-worker.mjs');
assert.equal(packageJson.scripts['deploy:cloudflare:worker'], 'node scripts/deploy-cloudflare-worker.mjs');
assert.ok(packageJson.scripts['deploy:cloudflare:worker:raw']?.includes('wrangler deploy --config wrangler.worker.jsonc'));
assert.ok(deployScript.includes("['run', 'deploy:cloudflare:worker:raw']"));
assert.ok(deployScript.includes("branch === 'main'"));
assert.ok(deployScript.includes("process.env.APPLY_REMOTE_D1_MIGRATIONS === 'true'"));
assert.ok(deployScript.includes("['run', 'db:migrate:remote']"));

assert.equal(config.r2_buckets, undefined, 'R2 must not be required for Worker deployment when the account cannot create buckets.');

assert.equal(
  config.queues?.producers?.find((entry) => entry.binding === 'JOBS_QUEUE')?.queue,
  'kantor-ai-3d-jobs'
);
const consumer = config.queues?.consumers?.find((entry) => entry.queue === 'kantor-ai-3d-jobs');
assert.ok(consumer, 'The jobs Queue must have a consumer.');
assert.equal(consumer.dead_letter_queue, 'kantor-ai-3d-jobs-dlq');
assert.equal(consumer.max_retries, 5);

for (const table of [
  'cloud_documents',
  'cloud_assets',
  'cloud_jobs',
  'cloud_job_events',
  'cloud_migration_runs',
  'cloud_worker_status'
]) {
  assert.ok(
    schema.includes('CREATE TABLE IF NOT EXISTS ' + table + ' ('),
    'Missing D1 table schema: ' + table
  );
}

assert.ok(storageApi.includes('verifyFirebaseIdToken'));
assert.ok(storageApi.includes("sign_in_provider !== 'google.com'"));
assert.ok(storageApi.includes('owner_uid = ?'));
assert.ok(storageApi.includes('R2_BUCKET?: R2Bucket'));
assert.ok(storageApi.includes('if (!env.R2_BUCKET)'));
assert.ok(storageApi.includes('Penyimpanan file Cloudflare belum aktif'));
assert.ok(storageApi.includes('JOBS_QUEUE.send'));
assert.ok(worker.includes('handleCloudStorageRequest'));
assert.ok(worker.includes('consumeCloudJobs'));

// Secrets and OAuth credential collections are deliberately excluded until a
// dedicated encrypted migration path is implemented.
assert.ok(!storageApi.includes("'providerSecrets'"));
assert.ok(!storageApi.includes("'youtubeConnections'"));
assert.ok(migrationClient.includes('user.getIdToken(true)'));
assert.ok(migrationClient.includes("'profiles', ...COLLECTIONS"));
assert.ok(migrationClient.includes("'/migrations/' + runId + '/fail'"));
assert.ok(!migrationClient.includes("'providerSecrets'"));
assert.ok(!migrationClient.includes("'youtubeConnections'"));
assert.ok(!migrationClient.includes('deleteDoc('));
assert.ok(migrationPanel.includes('migrateFirestoreToCloudflare'));
assert.ok(migrationPanel.includes('Firestore lama tidak akan dihapus'));
assert.ok(settingsDrawer.includes("id: 'cloudflare', label: 'Cloudflare Storage'"));

console.log(
  'Cloudflare storage configuration verified: D1 binding/schema, optional R2 with safe disabled fallback, Queue producer/consumer/DLQ, Firebase Google auth, and owner-scoped APIs.'
);
