import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('node_modules');
let patched = 0;
let inspected = 0;

async function visit(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (entry.name === '.bin') continue;
      await visit(fullPath);
      continue;
    }

    if (entry.name !== 'package.json') continue;
    let pkg;
    try {
      pkg = JSON.parse(await readFile(fullPath, 'utf8'));
    } catch {
      continue;
    }

    if (pkg.name !== 'iconv-lite') continue;
    inspected += 1;

    // iconv-lite's browser map disables Node's stream module. Wrangler then
    // bundles the disabled browser stub into Express -> raw-body on Workers.
    // The Cloudflare runtime needs the real node:stream compatibility module.
    if (
      pkg.browser &&
      typeof pkg.browser === 'object' &&
      (Object.hasOwn(pkg.browser, 'stream') ||
        Object.hasOwn(pkg.browser, './lib/streams') ||
        Object.hasOwn(pkg.browser, './lib/extend-node'))
    ) {
      delete pkg.browser;
      await writeFile(fullPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
      patched += 1;
    }
  }
}

await visit(root);
console.log(
  `Cloudflare iconv-lite compatibility patch: inspected ${inspected}, modified ${patched} package(s).`
);
