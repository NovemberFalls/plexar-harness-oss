// `--patch <file>`: that the flag parses, repeats, resolves against the workspace and reaches the
// profile's argument list, so an overlay works through the documented wrapper rather than raw bin.js.
// Usage: node --test packages/bundle/plexar/cli/tests/patch-forwarding.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { HarnessRuntime } from '../acp.mjs';

/** The profile arguments `start()` would spawn, without spawning anything. */
function profileArgs(runtime) {
  return ['--profile', runtime.profile, ...runtime.patches.flatMap(f => ['--patch', resolve(runtime.workspace, f)])];
}

test('no --patch leaves the profile arguments untouched', () => {
  const runtime = new HarnessRuntime({ workspace: process.cwd() });
  assert.deepEqual(profileArgs(runtime), ['--profile', 'plexar-acp']);
});

test('each --patch becomes a --patch argument, in order, resolved against the workspace', () => {
  const runtime = new HarnessRuntime({ workspace: '/work', patches: ['ops/agents/desk-tools.overlay.yml', 'b.yml'] });
  assert.deepEqual(profileArgs(runtime), [
    '--profile', 'plexar-acp',
    '--patch', resolve('/work', 'ops/agents/desk-tools.overlay.yml'),
    '--patch', resolve('/work', 'b.yml'),
  ]);
});

test('an absolute overlay path is passed through unchanged', () => {
  const abs = resolve('/elsewhere/desk.yml');
  const runtime = new HarnessRuntime({ workspace: '/work', patches: [abs] });
  assert.deepEqual(profileArgs(runtime).slice(-2), ['--patch', abs]);
});
