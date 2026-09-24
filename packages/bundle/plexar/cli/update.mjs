/**
 * Update checks and `plexar-harness update` for a git-checkout install.
 *
 * Every interactive launch checks in the background and never waits for it: it compares the
 * checkout's HEAD with the tip of the same branch on `origin` (`git ls-remote`, 5 s timeout). A
 * notice appears under the header at once when the last stored answer already names a newer commit,
 * and as soon as the check finds one otherwise. The answer is stored in the settings file.
 * `PLEXAR_HARNESS_UPDATE_CHECK=0` turns the check off.
 *
 * `update` refuses a checkout with uncommitted changes to tracked files, then runs
 * `git pull --ff-only`, `pnpm install` and the Plexar bundle build, and prints the old and new commit.
 */
import { spawn, spawnSync } from 'node:child_process';
import { harnessRoot } from './acp.mjs';

function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** The notice for a stored answer, or undefined when the checkout already has that commit. */
function noticeFor(root, known) {
  const head = git(root, ['rev-parse', 'HEAD']);
  if (!known?.remote || !head || known.remote === head) return undefined;
  // A remote commit the checkout already contains is not an update (local is ahead or equal).
  if (git(root, ['merge-base', '--is-ancestor', known.remote, 'HEAD']) !== undefined) return undefined;
  return `Update available (${known.remote.slice(0, 10)} on ${known.branch}). Run: plexar-harness update`;
}

/**
 * The stored update notice now, and a background check that reports a newer commit when it lands.
 * @param {object} settings - loaded settings; `update` is read and, after the check, rewritten.
 * @param {(settings: object) => void} save - persists settings after the check.
 * @param {(notice: string) => void} [onNotice] - called when the check finds a newer commit.
 * @returns {string | undefined} the notice line when the stored answer names a newer commit.
 */
export function updateNotice(settings, save, onNotice = () => {}) {
  if (process.env.PLEXAR_HARNESS_UPDATE_CHECK === '0') return undefined;
  const root = harnessRoot();
  refresh(root, settings, save, (known) => {
    const notice = noticeFor(root, known);
    if (notice) onNotice(notice);
  });
  return noticeFor(root, settings.update);
}

function refresh(root, settings, save, onDone) {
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
    onDone(settings.update);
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
