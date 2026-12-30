import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const packageJson = readJson('package.json');
const pagesConfig = readJson('wrangler.jsonc');
const workerConfig = readJson('wrangler.worker.jsonc');
const deployScript = readFileSync('scripts/deploy-cloudflare-worker.mjs', 'utf8');

assert.equal(
  packageJson.scripts.deploy,
  'node scripts/deploy-cloudflare-worker.mjs',
  'The generic deploy script must use the production-safe deploy runner.'
);

assert.ok(deployScript.includes("process.env.WORKERS_CI === '1'"));
assert.ok(deployScript.includes("branch === 'main'"));
assert.ok(deployScript.includes("process.env.APPLY_REMOTE_D1_MIGRATIONS === 'true'"));
assert.ok(deployScript.includes("['run', 'db:migrate:remote']"));
assert.ok(deployScript.includes("['run', 'deploy:cloudflare:worker:raw']"));

assert.equal(
  packageJson.scripts['deploy:cloudflare:worker'],
  'node scripts/deploy-cloudflare-worker.mjs',
  'The named Worker deploy script must also use the production-safe runner.'
);
assert.ok(
  (packageJson.scripts['deploy:cloudflare:worker:raw'] ?? '').includes(
    'wrangler deploy --config wrangler.worker.jsonc'
  ),
  'The guarded raw Worker deploy must explicitly select wrangler.worker.jsonc.'
);
assert.ok(deployScript.includes("['run', 'deploy:cloudflare:worker:raw']"));

assert.ok(
  (packageJson.scripts['deploy:cloudflare:pages'] ?? '').includes(
    'wrangler pages deploy dist'
  ),
  'Pages deploy must use the Wrangler Pages command and dist directory.'
);

assert.equal(
  pagesConfig.pages_build_output_dir,
  './dist',
  'Root wrangler.jsonc is the Cloudflare Pages configuration.'
);
assert.equal(
  pagesConfig.services?.find((binding) => binding.binding === 'KANTOR_API')?.service,
  'kantor-ai-3d',
  'Pages must retain the private KANTOR_API Service Binding to the actual Worker.'
);
assert.equal(
  'main' in pagesConfig,
  false,
  'Do not mix a Worker entrypoint into the Pages configuration.'
);

assert.equal(workerConfig.name, 'kantor-ai-3d');
assert.equal(
  workerConfig.main,
  './cloudflare/worker.ts',
  'Worker configuration must point to the Cloudflare Worker adapter.'
);
assert.equal(
  workerConfig.assets?.directory,
  './dist',
  'Worker configuration must serve the Vite build from dist/.'
);
assert.ok(
  workerConfig.assets?.run_worker_first?.includes('/api/*'),
  'API routes must execute in the Worker before static asset fallback.'
);

console.log(
  'Cloudflare deployment targets verified: Workers Builds -> wrangler.worker.jsonc; Pages -> wrangler.jsonc.'
);
