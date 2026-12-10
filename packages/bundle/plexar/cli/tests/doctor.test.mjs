// `plexar-harness doctor`: that no report or rendering can print a credential, that liveness comes
// from the rig's `authenticated` field rather than the HTTP status, and that BYO mode makes no rig call.
// Usage: node --test packages/bundle/plexar/cli/tests/doctor.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, format, probeKey } from '../doctor.mjs';

const SECRET = 'plx_this_value_must_never_be_printed_0123456789';
const BASE = 'https://rig.invalid';

/** A `fetch` stand-in answering `/api/me` with a fixed status and body, recording every call. */
function meFetch(status, body, calls = []) {
  const fn = async (url, init) => {
    calls.push({ url: String(url), authorization: init?.headers?.authorization });
    return { status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test('a live key reports live, and neither the report nor the rendering contains the secret', async () => {
  const fetchFn = meFetch(200, { authenticated: true, identity: { key_id: 'key_abc', label: 'someone', scope: 'guest', products: ['llm'] } });
  const report = await collect({ env: { PLEXAR_RIG_URL: BASE }, fetchFn, loadKeyFn: () => SECRET });

  assert.equal(report.key.probe.authenticated, true);
  assert.equal(report.key.source, 'keyring');
  assert.ok(!JSON.stringify(report).includes(SECRET), 'the report must not carry the key');
  assert.ok(!format(report).includes(SECRET), 'the rendering must not carry the key');
  // The key is still sent to the rig, since presence alone proves nothing.
  assert.equal(fetchFn.calls[0].authorization, `Bearer ${SECRET}`);
});

test('a 200 with authenticated:false is dead, and exits non-zero territory', async () => {
  const report = await collect({ env: { PLEXAR_RIG_URL: BASE }, fetchFn: meFetch(200, { authenticated: false }), loadKeyFn: () => SECRET });
  assert.equal(report.key.probe.authenticated, false);
  assert.match(format(report), /rejected by the rig/);
});

test('a non-200 is reported as no verdict, never as dead', async () => {
  const report = await collect({ env: { PLEXAR_RIG_URL: BASE }, fetchFn: meFetch(401, {}), loadKeyFn: () => SECRET });
  assert.equal(report.key.probe.authenticated, undefined);
  assert.equal(report.key.probe.status, 401);
  const text = format(report);
  assert.match(text, /liveness unknown, not dead/);
  assert.doesNotMatch(text, /rejected by the rig/);
});

test('an env key is used only when the keyring is empty, and the shadowing is reported', async () => {
  const fromEnv = await collect({ env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET }, fetchFn: meFetch(200, { authenticated: true }), loadKeyFn: () => undefined });
  assert.equal(fromEnv.key.source, 'env');
  assert.equal(fromEnv.key.envShadowed, false);

  const shadowed = await collect({ env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: 'plx_stale' }, fetchFn: meFetch(200, { authenticated: true }), loadKeyFn: () => SECRET });
  assert.equal(shadowed.key.source, 'keyring');
  assert.equal(shadowed.key.envShadowed, true);
  assert.match(format(shadowed), /ACP\/Studio launch path reads the env var/);
});

test('credentials are reported as set or unset only', async () => {
  const report = await collect({ env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET, DEEPSEEK_API_KEY: 'sk-secret' }, fetchFn: meFetch(200, { authenticated: true }), loadKeyFn: () => undefined });
  for (const credential of report.credentials) assert.ok(credential.state === 'set' || credential.state === 'unset');
  const text = format(report);
  assert.ok(!text.includes('sk-secret'));
  assert.match(text, /DEEPSEEK_API_KEY/);
});

test('BYO mode makes no keyring lookup and no rig call', async () => {
  const fetchFn = meFetch(200, { authenticated: true });
  let keyringReads = 0;
  const report = await collect({
    env: { PLEXAR_BYO_BASE_URL: 'http://127.0.0.1:1/v1', PLEXAR_BYO_MODEL: 'local', PLEXAR_BYO_API_KEY: SECRET },
    fetchFn,
    loadKeyFn: () => { keyringReads += 1; return SECRET; },
  });
  assert.equal(report.byo.active, true);
  assert.equal(keyringReads, 0);
  assert.equal(fetchFn.calls.length, 0);
  assert.ok(!format(report).includes(SECRET));
});

test('an unreachable rig is reported as unreachable, not as a dead key', async () => {
  const probe = await probeKey(SECRET, BASE, async () => { throw new Error('ENOTFOUND'); });
  assert.equal(probe.reachable, false);
  assert.equal(probe.authenticated, undefined);
});

test('a process block holding a superseded key is reported stale, with the deployed verdict beside it', async () => {
  // The Session 23 case: the process started before the rotation, so its own value is dead while
  // the value a new process would inherit is live.
  const fetchFn = async (url, init) => ({
    status: 200,
    json: async () => ({ authenticated: init.headers.authorization === 'Bearer plx_deployed' }),
  });
  const report = await collect({
    env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET },
    fetchFn,
    loadKeyFn: () => undefined,
    readStoredFn: name => ({ available: true, value: name === 'PLEXAR_HARNESS_KEY' ? 'plx_deployed' : undefined }),
  });

  assert.equal(report.key.probe.authenticated, false, 'the value this process holds is dead');
  assert.equal(report.key.processStale, true);
  assert.equal(report.key.deployedProbe.authenticated, true, 'the deployed value is live');
  const text = format(report);
  assert.match(text, /started before PLEXAR_HARNESS_KEY last changed/);
  assert.match(text, /stale: the USER scope holds a different value/);
  assert.ok(!text.includes(SECRET) && !text.includes('plx_deployed'), 'neither value may be printed');
});

test('agreement with the USER scope raises nothing, and an unavailable comparison is simply absent', async () => {
  const agreeing = await collect({
    env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET },
    fetchFn: meFetch(200, { authenticated: true }),
    loadKeyFn: () => undefined,
    readStoredFn: name => ({ available: true, value: name === 'PLEXAR_HARNESS_KEY' ? SECRET : undefined }),
  });
  assert.equal(agreeing.key.processStale, undefined);
  assert.doesNotMatch(format(agreeing), /stale/);

  const offWindows = await collect({
    env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET },
    fetchFn: meFetch(200, { authenticated: true }),
    loadKeyFn: () => undefined,
    readStoredFn: () => ({ available: false }),
  });
  assert.equal(offWindows.credentials[0].compared, false);
  assert.doesNotMatch(format(offWindows), /stale/);
});

test('the report names which store the key was read from', async () => {
  const fromKeyring = await collect({ env: { PLEXAR_RIG_URL: BASE }, fetchFn: meFetch(200, { authenticated: true }), loadKeyFn: () => SECRET, readStoredFn: () => ({ available: false }) });
  assert.match(format(fromKeyring), /the OS credential store/);
  const fromEnv = await collect({ env: { PLEXAR_RIG_URL: BASE, PLEXAR_HARNESS_KEY: SECRET }, fetchFn: meFetch(200, { authenticated: true }), loadKeyFn: () => undefined, readStoredFn: () => ({ available: false }) });
  assert.match(format(fromEnv), /from this process's environment block/);
});
