import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const packageJson = readJson('package.json');
const pagesConfig = readJson('wrangler.jsonc');
const workerConfig = readJson('wrangler.worker.jsonc');

assert.equal(
  packageJson.scripts.deploy,
  'npm run db:migrate:remote && npm run deploy:cloudflare:worker',
  'The generic deploy script must apply remote D1 migrations before deploying the dedicated Worker config.'
);

assert.ok(
  (packageJson.scripts['deploy:cloudflare:worker'] ?? '').includes(
    'wrangler deploy --config wrangler.worker.jsonc'
  ),
  'Worker deploy must explicitly select wrangler.worker.jsonc.'
);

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
  'kantor-ai-3d-worker',
  'Pages must retain the private KANTOR_API Service Binding.'
);
assert.equal(
  'main' in pagesConfig,
  false,
  'Do not mix a Worker entrypoint into the Pages configuration.'
);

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
