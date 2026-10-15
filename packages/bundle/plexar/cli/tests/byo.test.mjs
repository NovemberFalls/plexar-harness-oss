// Bring-your-own endpoint: the gate passes without the keyring or /me, a missing model fails
// naming PLEXAR_BYO_MODEL, and the ACP preflight probes the BYO /models URL.
// Usage: node --test packages/bundle/plexar/cli/tests/byo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGate } from '../auth.mjs';
import { preflightTarget } from '../acp-launch.mjs';
import { BYO_PLACEHOLDER_KEY, byoConfig } from '../credentials.mjs';

const VARS = ['PLEXAR_BYO_BASE_URL', 'PLEXAR_BYO_API_KEY', 'PLEXAR_BYO_MODEL'];

async function withEnv(values, fn) {
  const previous = Object.fromEntries(VARS.map(name => [name, process.env[name]]));
  for (const name of VARS) {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
  try {
    await fn();
  } finally {
    for (const name of VARS) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

const fail = () => { throw new Error('must not be called with BYO active'); };

test('checkGate: BYO passes with no keyring lookup and no /me call', async () => {
  await withEnv({ PLEXAR_BYO_BASE_URL: 'http://localhost:11434/v1', PLEXAR_BYO_API_KEY: 'k1', PLEXAR_BYO_MODEL: 'llama3' }, async () => {
    assert.deepEqual(await checkGate({ fetchMeFn: fail, resolveKeyFn: fail }), { ok: true, key: 'k1' });
  });
});

test('checkGate: BYO without a key supplies the placeholder and exports it', async () => {
  await withEnv({ PLEXAR_BYO_BASE_URL: 'http://localhost:11434/v1', PLEXAR_BYO_MODEL: 'llama3' }, async () => {
    const gate = await checkGate({ fetchMeFn: fail, resolveKeyFn: fail });
    assert.equal(gate.key, BYO_PLACEHOLDER_KEY);
    assert.equal(process.env.PLEXAR_BYO_API_KEY, BYO_PLACEHOLDER_KEY);
  });
});

test('checkGate: BYO without PLEXAR_BYO_MODEL fails naming the variable', async () => {
  await withEnv({ PLEXAR_BYO_BASE_URL: 'http://localhost:11434/v1' }, async () => {
    const gate = await checkGate({ fetchMeFn: fail, resolveKeyFn: fail });
    assert.equal(gate.ok, false);
    assert.match(gate.message, /PLEXAR_BYO_MODEL/);
    assert.throws(() => byoConfig(), /PLEXAR_BYO_MODEL/);
  });
});

test('byoConfig: off when PLEXAR_BYO_BASE_URL is unset', () => {
  assert.equal(byoConfig({ PLEXAR_BYO_MODEL: 'x' }), undefined);
});

test('preflightTarget: probes the BYO base /models, else the rig /v1/models', () => {
  assert.equal(preflightTarget({ PLEXAR_BYO_BASE_URL: 'http://localhost:11434/v1/', PLEXAR_BYO_MODEL: 'm' }).url, 'http://localhost:11434/v1/models');
  assert.equal(preflightTarget({ PLEXAR_RIG_URL: 'https://rig.example' }).url, 'https://rig.example/v1/models');
});
