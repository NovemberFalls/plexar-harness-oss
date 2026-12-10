/**
 * `plexar-harness doctor`: what this install is talking to and which credentials it can resolve,
 * reported without printing a secret. It exists so that diagnosing a rig or sign-in problem never
 * requires `env | grep`, which is how seven secrets reached a transcript on 2026-12-09.
 *
 * Three rules this command keeps, each learned from a wrong diagnosis that day:
 * - A credential is reported as `set` or `unset`, never by value, prefix, suffix or length.
 * - Liveness comes from the rig's own verdict field (`authenticated` on `/api/me`), never from an
 *   HTTP status: `/api/me` answers 200 for a dead key, and a 401 from `/v1/*` can come from a
 *   perfectly live credential that the gateway refuses on that path.
 * - Presence is not liveness and liveness is not entitlement, so the three are separate lines.
 * - Every credential line names the store it was read from. A process environment block is fixed at
 *   spawn, so a long-lived process holds whatever was deployed when it started: on Windows this
 *   command compares its own block against the USER registry scope and says when they disagree,
 *   because a verdict about a stale value is a true verdict about the wrong key.
 *
 * It speaks for this host only. A credential whose authoritative copy lives elsewhere -- the chat
 * service's key in `/home/len/.plexar-chat/chat.env` on the rig is the standing example -- is not
 * what this reads, and a clean report here says nothing about that copy.
 */
import { spawnSync } from 'node:child_process';
import { rigUrl } from './auth.mjs';
import { byoConfig, loadKey } from './credentials.mjs';
import { style } from './render.mjs';

/**
 * The value a variable holds in the Windows USER registry scope, which is what a newly spawned
 * process would inherit, as opposed to this process's own block. Read through `reg query` rather
 * than PowerShell to keep the startup cost of a diagnostic low.
 * @param {string} name - the variable to read.
 * @returns {{available: false} | {available: true, value: string | undefined}} `available: false`
 *   off Windows, or when `reg` cannot be run: the comparison is then simply not offered.
 */
export function userScopeValue(name) {
  if (process.platform !== 'win32') return { available: false };
  const result = spawnSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', windowsHide: true });
  if (result.error) return { available: false };
  // `reg` exits non-zero when the value simply does not exist, which is an answer, not a failure.
  if (result.status !== 0) return { available: true, value: undefined };
  const match = /^\s*\S+\s+REG_(?:EXPAND_)?SZ\s+(.*)$/m.exec(result.stdout ?? '');
  return { available: true, value: match ? match[1].trim() || undefined : undefined };
}

/**
 * Credentials this install may read, in the order a reader cares about. `optional` names the ones
 * whose absence is normal, so an unset row is not dressed as a problem.
 */
const CREDENTIAL_VARS = [
  { name: 'PLEXAR_HARNESS_KEY', note: 'rig key for the ACP/Studio launch path' },
  { name: 'PLEXAR_BYO_API_KEY', note: 'bring-your-own endpoint key', optional: true },
  { name: 'DEEPSEEK_API_KEY', note: 'upstream DeepSeek key, tests and demos only', optional: true },
];

/** Settings that change where or how this install talks to a model, none of them secret. */
const SETTING_VARS = ['PLEXAR_RIG_URL', 'PLEXAR_BYO_BASE_URL', 'PLEXAR_BYO_MODEL', 'PLEXAR_HARNESS_ROOT', 'DSH_HOME'];

/** @returns {'set' | 'unset'} whether `name` holds a non-empty value, which is all a reader is told. */
function presence(name, env) {
  return env[name] ? 'set' : 'unset';
}

/**
 * How a variable's value in this process compares with the one a new process would inherit.
 * Compares the values and reports only the comparison, never any part of either value.
 * @param {string} name - the variable to compare.
 * @param {NodeJS.ProcessEnv} env - this process's environment.
 * @param {typeof userScopeValue} readStored - injected for tests.
 * @returns {{compared: false} | {compared: true, stored: 'set' | 'unset', matchesProcess: boolean}}
 */
function storedComparison(name, env, readStored) {
  const stored = readStored(name);
  if (!stored.available) return { compared: false };
  return {
    compared: true,
    stored: stored.value ? 'set' : 'unset',
    matchesProcess: (stored.value ?? undefined) === (env[name] || undefined),
  };
}

/**
 * Ask the rig who the key is, reading its verdict field rather than the HTTP status.
 * @param {string} key - the resolved key; never echoed back into the result.
 * @param {string} base - the rig base URL.
 * @param {typeof fetch} [fetchFn] - injected for tests.
 * @returns {Promise<{reachable: boolean, authenticated?: boolean, identity?: object, status?: number, error?: string}>}
 */
export async function probeKey(key, base, fetchFn = fetch) {
  let response;
  try {
    response = await fetchFn(new URL('/api/me', base), { headers: { authorization: `Bearer ${key}` } });
  } catch (error) {
    return { reachable: false, error: error.message };
  }
  const body = await response.json().catch(() => ({}));
  // `authenticated` is the rig's verdict. A 200 with `authenticated: false` is a dead key, and a
  // non-200 says nothing about the key, so it is reported as an unanswered check, not as dead.
  if (response.status !== 200 || typeof body.authenticated !== 'boolean') {
    return { reachable: true, status: response.status };
  }
  return { reachable: true, status: response.status, authenticated: body.authenticated, identity: body.identity };
}

/**
 * Collect the report. Takes no secret in or out: the resolved key is used for the probe and
 * dropped, and only its source, the rig's verdict and the non-secret identity fields survive.
 * @param {{env?: NodeJS.ProcessEnv, fetchFn?: typeof fetch, loadKeyFn?: typeof loadKey, readStoredFn?: typeof userScopeValue}} [deps] - injected for tests.
 * @returns {Promise<object>} the report, also the shape `--json` prints.
 */
export async function collect({ env = process.env, fetchFn = fetch, loadKeyFn = loadKey, readStoredFn = userScopeValue } = {}) {
  const base = env.PLEXAR_RIG_URL ?? rigUrl();
  const report = {
    rig: { url: base, source: env.PLEXAR_RIG_URL ? 'PLEXAR_RIG_URL' : 'default' },
    credentials: CREDENTIAL_VARS.map(v => ({ ...v, state: presence(v.name, env), ...storedComparison(v.name, env, readStoredFn) })),
    settings: SETTING_VARS.map(name => ({ name, state: presence(name, env) })),
  };

  let byo;
  try {
    byo = byoConfig(env);
  } catch (error) {
    report.byo = { active: true, error: error.message };
  }
  if (byo) {
    // With BYO on, no keyring lookup and no rig call happen in the real gate either, so the
    // report must not make one here and imply the rig is in the path when it is not.
    report.byo = { active: true, baseURL: byo.baseURL, model: byo.model };
    return report;
  }

  let stored;
  try {
    stored = loadKeyFn();
    report.keyring = { readable: true, holdsKey: Boolean(stored) };
  } catch (error) {
    report.keyring = { readable: false, error: error.message };
  }
  const key = stored || env.PLEXAR_HARNESS_KEY || undefined;
  report.key = {
    resolved: Boolean(key),
    source: stored ? 'keyring' : key ? 'env' : undefined,
    // The asymmetry worth knowing before trusting this line: the terminal client and desktop app
    // resolve the keyring first, while the ACP/Studio launch reads PLEXAR_HARNESS_KEY only.
    envShadowed: Boolean(stored && env.PLEXAR_HARNESS_KEY),
  };
  if (key) report.key.probe = await probeKey(key, base, fetchFn);
  // Reading the key out of this process's environment means reading whatever was deployed when the
  // process started. When the USER scope now holds something else, the verdict above is a true
  // verdict about a key that is no longer deployed, so the deployed one is probed and both are shown.
  if (report.key.source === 'env') {
    const stored = readStoredFn('PLEXAR_HARNESS_KEY');
    if (stored.available && stored.value && stored.value !== key) {
      report.key.processStale = true;
      report.key.deployedProbe = await probeKey(stored.value, base, fetchFn);
    }
  }
  return report;
}

function verdictLine(probe) {
  if (!probe) return style.dim('not checked');
  if (!probe.reachable) return style.yellow(`rig unreachable (${probe.error})`);
  if (probe.authenticated === true) return style.green('live');
  if (probe.authenticated === false) return style.red('rejected by the rig');
  return style.yellow(`no verdict (HTTP ${probe.status}; liveness unknown, not dead)`);
}

function row(label, value) {
  return `  ${label.padEnd(22)}${value}\n`;
}

/** Render the report as the text the command prints. @returns {string} */
export function format(report) {
  let out = '\n';
  out += row('rig', `${report.rig.url} ${style.dim(`(${report.rig.source})`)}`);

  if (report.byo?.active) {
    out += report.byo.error
      ? row('bring-your-own', style.red(report.byo.error))
      : row('bring-your-own', `${report.byo.baseURL} ${style.dim(`model ${report.byo.model}`)}`);
    out += `\n${style.dim('  PLEXAR_BYO_BASE_URL is set, so no keyring lookup or rig call is made.')}\n`;
    return out;
  }

  if (report.keyring?.readable === false) out += row('keyring', style.yellow(`unreadable (${report.keyring.error})`));
  else out += row('keyring', report.keyring?.holdsKey ? 'holds a key' : 'empty');

  if (!report.key?.resolved) {
    out += row('key', style.red('none resolved — run: plexar-harness login'));
  } else {
    const store = report.key.source === 'keyring'
      ? 'the OS credential store'
      : "PLEXAR_HARNESS_KEY, from this process's environment block";
    out += row('key', `${store} ${style.dim('·')} ${verdictLine(report.key.probe)}`);
    const identity = report.key.probe?.identity;
    if (identity) {
      if (identity.key_id) out += row('key id', identity.key_id);
      if (identity.label) out += row('label', identity.label);
      if (identity.scope) out += row('scope', identity.scope);
      if (Array.isArray(identity.products)) out += row('products', identity.products.join(', ') || style.dim('none'));
    }
    if (report.key.processStale) {
      out += `
${style.red('  This process was started before PLEXAR_HARNESS_KEY last changed.')}
`;
      out += `${style.dim('  The verdict above is about the value this process holds. The deployed value')}
`;
      out += `${style.dim(`  (USER scope) answers: ${verdictLine(report.key.deployedProbe)}. Restart to pick it up.`)}
`;
    }
    if (report.key.envShadowed) {
      out += `\n${style.yellow('  PLEXAR_HARNESS_KEY is also set, and the keyring key above wins here.')}\n`;
      out += `${style.dim('  The ACP/Studio launch path reads the env var instead, so the two can disagree.')}\n`;
    }
  }

  out += `\n${style.dim('  credentials')}\n`;
  for (const c of report.credentials) {
    const state = c.state === 'set' ? style.green('set') : c.optional ? style.dim('unset') : style.yellow('unset');
    // A disagreement with the USER scope means this process is holding a superseded value.
    const drift = c.compared && !c.matchesProcess
      ? ` ${style.red(c.stored === 'set' ? 'stale: the USER scope holds a different value' : 'stale: unset in the USER scope')}`
      : '';
    out += row(`  ${c.name}`, `${state}${drift} ${style.dim(c.note)}`);
  }
  out += `\n${style.dim('  settings')}\n`;
  for (const s of report.settings) out += row(`  ${s.name}`, s.state === 'set' ? 'set' : style.dim('unset'));

  out += `\n${style.dim('  No value above is a secret: credentials are reported as set or unset only.')}\n`;
  out += `${style.dim('  Liveness is the rig\'s own `authenticated` verdict, never an HTTP status.')}\n`;
  out += `${style.dim('  This host only: a credential deployed on the rig is not read here.')}\n`;
  return out;
}

/**
 * `plexar-harness doctor [--json]`.
 * @param {string[]} argv - arguments after the subcommand.
 * @returns {Promise<number>} the exit code: 0 unless no key resolved or the rig rejected it.
 */
export async function runDoctor(argv = []) {
  const report = await collect();
  process.stdout.write(argv.includes('--json') ? `${JSON.stringify(report, null, 2)}\n` : format(report));
  if (report.byo?.active) return report.byo.error ? 1 : 0;
  if (!report.key?.resolved) return 1;
  if (report.key.probe?.authenticated === false) return 1;
  return 0;
}
