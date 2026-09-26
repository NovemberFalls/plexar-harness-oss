// Copyright (c) Plexar contributors. Licensed under Apache-2.0.
//
// Packs the built dist/ directory into a .zip suitable for Chrome Web Store
// upload. Run `pnpm build` first; this script does not rebuild.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDirectory } from './zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = resolve(root, 'dist');

async function main() {
  if (!existsSync(dist))
    throw new Error(`dist/ not found at ${dist}; run "pnpm build" first.`);
  const manifest = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'));
  const outPath = resolve(dist, `plexar-browser-bridge-${manifest.version}.zip`);
  await zipDirectory(dist, outPath);
  console.log(`Packed ${outPath}`);
}

await main();
