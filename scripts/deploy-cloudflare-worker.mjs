import { spawnSync } from 'node:child_process';

const isWorkersBuild = process.env.WORKERS_CI === '1';
const branch = process.env.WORKERS_CI_BRANCH?.trim() ?? '';
const commitSha = process.env.WORKERS_CI_COMMIT_SHA?.trim() ?? '';
const buildUuid = process.env.WORKERS_CI_BUILD_UUID?.trim() ?? '';

console.log('[Deploy] Source branch: ' + (branch || '(not provided)'));
console.log('[Deploy] Source commit: ' + (commitSha || '(not provided)'));
console.log('[Deploy] Build UUID: ' + (buildUuid || '(not provided)'));

if (isWorkersBuild && !branch) {
  console.error(
    'WORKERS_CI_BRANCH is missing. Refusing to guess whether this is a production or preview deployment.'
  );
  process.exit(1);
}

const shouldApplyRemoteMigrations = isWorkersBuild
  ? branch === 'main'
  : process.env.APPLY_REMOTE_D1_MIGRATIONS === 'true';
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runNpm(args) {
  const result = spawnSync(npmCommand, args, {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32'
  });

  if (result.error) {
    console.error('Failed to start npm:', result.error.message);
    process.exit(1);
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (shouldApplyRemoteMigrations) {
  console.log('Production deploy: applying unapplied remote D1 migrations before Worker deploy.');
  runNpm(['run', 'db:migrate:remote']);
} else {
  console.log(
    isWorkersBuild
      ? 'Preview deploy for branch "' + branch + '": skipping remote D1 migrations to protect production data.'
      : 'Local/non-Workers-Build deploy: skipping remote D1 migrations. Set APPLY_REMOTE_D1_MIGRATIONS=true to opt in.'
  );
}

runNpm(['run', 'deploy:cloudflare:worker:raw']);
