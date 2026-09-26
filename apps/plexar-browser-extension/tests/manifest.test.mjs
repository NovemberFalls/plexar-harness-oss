// Copyright (c) Plexar contributors. Licensed under Apache-2.0.
//
// Verifies dist/manifest.json (built via `pnpm build`): identity fields, the
// pinned developer key, and that the extension id Chrome derives from that
// key (sha256 of the DER-decoded key, first 32 hex nibbles mapped 0-f to
// a-p) is the pinned id cnfgenfphpnhddlefhminclbbjdgkbbd.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(here, '../dist/manifest.json');

const PINNED_EXTENSION_ID = 'cnfgenfphpnhddlefhminclbbjdgkbbd';

function extensionIdFromKey(base64Key) {
  const der = Buffer.from(base64Key, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  const first32 = hash.slice(0, 32);
  return first32
      .split('')
      .map(c => String.fromCharCode(97 + parseInt(c, 16)))
      .join('');
}

test('dist/manifest.json has the expected identity fields', async () => {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

  assert.equal(manifest.name, 'Plexar Browser Bridge');
  assert.equal(manifest.version, '0.1.0');
  assert.deepEqual(
      [...manifest.permissions].sort(),
      ['activeTab', 'debugger', 'tabGroups', 'tabs'].sort(),
  );
  assert.equal(typeof manifest.key, 'string');
  assert.ok(manifest.key.length > 0);
});

test('the manifest key derives the pinned extension id', async () => {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(extensionIdFromKey(manifest.key), PINNED_EXTENSION_ID);
});
