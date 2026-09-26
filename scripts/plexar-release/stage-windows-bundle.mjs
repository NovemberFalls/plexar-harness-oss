/**
 * Stages a built Plexar Harness runtime into `apps/plexar-desktop/src-tauri/plexar-runtime/` so
 * `tauri build` packages it as an NSIS installer resource. See `apps/plexar-desktop/INSTALLER.md`
 * for the design (no source checkout, no system Node or pnpm required after install).
 *
 * Stages, at repo-relative paths matching a checkout (so `main.rs`'s `harness_root().join(...)`
 * calls need no installed-case special-casing):
 *
 *   plexar-runtime/harness/packages/bundle/plexar/{lib,cordis.patch.yml,profiles,skills,package.json,cli}
 *   plexar-runtime/harness/packages/<group>/<pkg>/{lib,package.json}   (the workspace closure)
 *   plexar-runtime/node/node.exe                                       (a pinned win-x64 Node)
 *
 * Requires `pnpm run build` already run (reads `lib/` output; does not build).
 *
 * Usage:
 *   node scripts/plexar-release/stage-windows-bundle.mjs [--dry-run] [--node-zip <path>]
 *
 * `--dry-run` prints the staging plan (every source/destination pair and the resolved Node
 * source) without copying anything or requiring a Node archive; a real run needs `--node-zip`
 * (an already-downloaded win-x64 Node archive matching `PINNED_NODE_SHA256`) since fetching and
 * verifying the pinned Node build needs network access this script does not assume.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, cpSync, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(import.meta.url), '../../..');
const desktopRoot = join(repoRoot, 'apps/plexar-desktop/src-tauri/plexar-runtime');

/** Pinned win-x64 Node build. Update both together; never stage an unverified archive. */
const PINNED_NODE_VERSION = 'v22.19.0';
const PINNED_NODE_SHA256 = undefined; // TODO(N91 follow-up): pin once a release-owned mirror is chosen (see INSTALLER.md "Needs Len").

const BUNDLE_PKG = 'packages/bundle/plexar';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Every `workspace:*`/`workspace:~` dependency name reachable from the bundle's own manifest. */
function workspaceClosure() {
  const seen = new Set();
  const queue = [BUNDLE_PKG];
  const nameToDir = new Map();
  for (const group of ['bundle', 'core', 'api', 'typert', 'llm', 'shell', 'subprocess', 'ssh', 'terminal', 'ptc-runtime', 'sandbox',
    'deliverables', 'fs', 'lsp', 'skill', 'web', 'computer-use', 'browser-use', 'compaction', 'context', 'subagent', 'jobs', 'bundle',
    'workflow', 'webhook', 'todo', 'plan', 'goal', 'schedule', 'preset', 'guard', 'extensions', 'hooks', 'session', 'session-query',
    'attachment', 'spill', 'storage', 'workspace', 'feedback', 'identity', 'settings', 'credentials', 'acp', 'interaction', 'boot',
    'sdk', 'host', 'client', 'mcp', 'experimental', 'test-support', 'runtime-diagnostics', 'util']) {
    const groupDir = join(repoRoot, 'packages', group);
    if (!existsSync(groupDir)) continue;
    for (const pkg of readdirSafe(groupDir)) {
      const manifestPath = join(groupDir, pkg, 'package.json');
      if (existsSync(manifestPath)) nameToDir.set(readJson(manifestPath).name, join('packages', group, pkg));
    }
  }

  const dirs = [];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    dirs.push(rel);
    const manifest = readJson(join(repoRoot, rel, 'package.json'));
    const deps = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies };
    for (const [name, range] of Object.entries(deps)) {
      if (!range.startsWith('workspace:')) continue;
      const depDir = nameToDir.get(name);
      if (depDir && !seen.has(depDir)) queue.push(depDir);
    }
  }
  return dirs;
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The (source, dest) copy pairs this run would perform, without touching the filesystem. */
function plan() {
  const pairs = [];
  for (const rel of workspaceClosure()) {
    const src = join(repoRoot, rel);
    const dest = join(desktopRoot, 'harness', rel);
    for (const entry of ['lib', 'package.json']) {
      const entrySrc = join(src, entry);
      if (existsSync(entrySrc)) pairs.push({ src: entrySrc, dest: join(dest, entry) });
    }
    if (rel === BUNDLE_PKG) {
      for (const entry of ['cordis.patch.yml', 'profiles', 'skills', 'cli']) {
        const entrySrc = join(src, entry);
        if (existsSync(entrySrc)) pairs.push({ src: entrySrc, dest: join(dest, entry) });
      }
    }
  }
  return pairs;
}

function stageNode(nodeZip) {
  if (!nodeZip) {
    throw new Error(
      'no --node-zip given: download the pinned win-x64 Node build for ' + PINNED_NODE_VERSION +
      ' and pass its path with --node-zip (the script does not fetch it; see INSTALLER.md "Needs Len").',
    );
  }
  if (extname(nodeZip) !== '.zip') throw new Error(`--node-zip expects a .zip archive, got ${nodeZip}`);
  if (PINNED_NODE_SHA256) {
    const hash = createHash('sha256');
    return new Promise((res, rej) => {
      const stream = createReadStream(nodeZip);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => {
        const digest = hash.digest('hex');
        if (digest !== PINNED_NODE_SHA256) return rej(new Error(`--node-zip digest ${digest} does not match the pinned ${PINNED_NODE_SHA256}`));
        res();
      });
      stream.on('error', rej);
    });
  }
  throw new Error('PINNED_NODE_SHA256 is not set yet; see the TODO beside it before staging a real build.');
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const nodeZipIndex = args.indexOf('--node-zip');
  const nodeZip = nodeZipIndex >= 0 ? args[nodeZipIndex + 1] : undefined;

  const pairs = plan();
  if (dryRun) {
    process.stdout.write(`Staging plan (${pairs.length} entries) into ${desktopRoot}:\n`);
    for (const { src, dest } of pairs) process.stdout.write(`  ${src} -> ${dest}\n`);
    process.stdout.write(`  Node ${PINNED_NODE_VERSION} (win-x64) -> ${join(desktopRoot, 'node/node.exe')}` +
      (nodeZip ? ` (from ${nodeZip})\n` : ' (no --node-zip given; a real run would fail here)\n'));
    return;
  }

  if (pairs.length === 0) {
    throw new Error(`nothing to stage: run "pnpm run build" first so ${BUNDLE_PKG}/lib exists`);
  }

  rmSync(join(desktopRoot, 'harness'), { recursive: true, force: true });
  for (const { src, dest } of pairs) {
    mkdirSync(join(dest, '..'), { recursive: true });
    cpSync(src, dest, { recursive: true });
  }
  await stageNode(nodeZip);
  process.stdout.write(`Staged ${pairs.length} entries into ${desktopRoot}.\n`);
}

main().catch((error) => {
  process.stderr.write(`stage-windows-bundle: ${error.message}\n`);
  process.exitCode = 1;
});
