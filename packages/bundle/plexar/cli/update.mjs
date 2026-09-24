/**
 * Update checks and `plexar-harness update` for a git-checkout install.
 *
 * The check runs at most once a day, in the background, and never delays launch: it compares the
 * checkout's HEAD with the tip of the same branch on `origin` (`git ls-remote`, 5 s timeout) and
 * stores the answer in the settings file. The next launch reads the stored answer and prints one
 * notice line. `PLEXAR_HARNESS_UPDATE_CHECK=0` turns the check off.
 *
 * `update` refuses a checkout with uncommitted changes to tracked files, then runs
 * `git pull --ff-only`, `pnpm install` and the Plexar bundle build, and prints the old and new commit.
 */
import { spawn, spawnSync } from 'node:child_process';
import { harnessRoot } from './acp.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/**
 * The stored update notice, and a background refresh when the stored answer is older than a day.
 * @param {object} settings - loaded settings; `update` is read and, after a refresh, rewritten.
 * @param {(settings: object) => void} save - persists settings after a refresh.
 * @returns {string | undefined} the notice line when a newer commit is known to exist.
 */
export function updateNotice(settings, save) {
  if (process.env.PLEXAR_HARNESS_UPDATE_CHECK === '0') return undefined;
  const root = harnessRoot();
  const head = git(root, ['rev-parse', 'HEAD']);
  const known = settings.update;
  if (!known || Date.now() - known.checkedAt > DAY_MS) refresh(root, settings, save);
  if (!known?.remote || !head || known.remote === head) return undefined;
  // A remote commit the checkout already contains is not an update (local is ahead or equal).
  if (git(root, ['merge-base', '--is-ancestor', known.remote, 'HEAD']) !== undefined) return undefined;
  return `Update available (${known.remote.slice(0, 10)} on ${known.branch}). Run: plexar-harness update`;
}

function refresh(root, settings, save) {
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!branch || branch === 'HEAD') return;
  const child = spawn('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const timer = setTimeout(() => child.kill(), 5000);
  timer.unref();
  child.unref();
  child.stdout.unref?.();
  child.on('close', (code) => {
    clearTimeout(timer);
    const remote = code === 0 ? out.split(/\s/)[0] : undefined;
    if (!remote) return;
    settings.update = { checkedAt: Date.now(), branch, remote };
    save(settings);
  });
}

/**
 * `plexar-harness update`: fast-forward the checkout, reinstall, rebuild the bundle.
 * @returns {number} process exit code.
 */
export function runUpdate() {
  const root = harnessRoot();
  const step = (label, cmd, args) => {
    process.stdout.write(`› ${label}\n`);
    const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true });
    if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status})`);
  };
  try {
    if (git(root, ['status', '--porcelain', '--untracked-files=no'])) {
      throw new Error(`${root} has uncommitted changes; commit or stash them, then run plexar-harness update again`);
    }
    const before = git(root, ['rev-parse', '--short=10', 'HEAD']);
    step('git pull --ff-only', 'git', ['pull', '--ff-only']);
    const after = git(root, ['rev-parse', '--short=10', 'HEAD']);
    if (before === after) {
      process.stdout.write(`Already up to date (${after}).\n`);
      return 0;
    }
    step('pnpm install', 'pnpm', ['install']);
    step('build the Plexar bundle', 'npx', ['tsc', '-b', 'packages/bundle/plexar']);
    process.stdout.write(`Updated ${before} → ${after}.\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`plexar-harness update: ${error.message}\n`);
    return 1;
  }
}
