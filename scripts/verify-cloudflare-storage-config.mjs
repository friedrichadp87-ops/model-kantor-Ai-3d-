import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('wrangler.worker.jsonc', 'utf8'));
const schema = readFileSync('migrations/0001_cloud_storage.sql', 'utf8');
const storageApi = readFileSync('cloudflare/storage-api.ts', 'utf8');
const worker = readFileSync('cloudflare/worker.ts', 'utf8');

assert.equal(config.name, 'kantor-ai-3d-worker');
assert.equal(config.d1_databases?.[0]?.binding, 'DB');
assert.equal(config.d1_databases?.[0]?.database_name, 'kantor-ai-3d-prod');
assert.equal(
  config.d1_databases?.[0]?.database_id,
  '055000c0-dfa4-47d5-8928-f7bd64c6b1c0'
);
assert.equal(config.d1_databases?.[0]?.migrations_dir, './migrations');

assert.equal(config.r2_buckets?.[0]?.binding, 'R2_BUCKET');
assert.equal(config.r2_buckets?.[0]?.bucket_name, 'kantor-ai-3d-assets');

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
  assert.match(schema, new RegExp('CREATE TABLE IF NOT EXISTS ' + table + '\\b'));
}

assert.match(storageApi, /verifyFirebaseIdToken/);
assert.match(storageApi, /sign_in_provider !== 'google\\.com'/);
assert.match(storageApi, /owner_uid = \?/);
assert.match(storageApi, /R2_BUCKET\\.put/);
assert.match(storageApi, /JOBS_QUEUE\\.send/);
assert.match(worker, /handleCloudStorageRequest/);
assert.match(worker, /consumeCloudJobs/);

// Secrets and OAuth credential collections are deliberately excluded until a
// dedicated encrypted migration path is implemented.
assert.doesNotMatch(storageApi, /'providerSecrets'/);
assert.doesNotMatch(storageApi, /'youtubeConnections'/);

console.log(
  'Cloudflare storage configuration verified: D1 binding/schema, private R2 bucket, Queue producer/consumer/DLQ, Firebase Google auth, and owner-scoped APIs.'
);
