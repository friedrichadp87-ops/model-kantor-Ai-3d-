import { spawnSync } from 'node:child_process';

const isWorkersBuild = process.env.WORKERS_CI === '1';
const branch = process.env.WORKERS_CI_BRANCH?.trim() ?? '';

if (isWorkersBuild && !branch) {
  console.error(
    'WORKERS_CI_BRANCH is missing. Refusing to guess whether this is a production or preview deployment.'
  );
  process.exit(1);
}

const shouldApplyRemoteMigrations = !isWorkersBuild || branch === 'main';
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
    'Preview deploy for branch "' + branch + '": skipping remote D1 migrations to protect production data.'
  );
}

runNpm(['run', 'deploy:cloudflare:worker']);
