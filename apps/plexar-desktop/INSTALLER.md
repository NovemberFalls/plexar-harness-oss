# N91 — Windows installer with bundled Node and auto-update

Today `plexar-desktop.exe` requires a harness git checkout (`pnpm install && pnpm run build`) and a
system `node` on `PATH` (`spawn_host_process` in `src-tauri/src/main.rs`). This is the design for an
NSIS installer a person can download and run with no git, no pnpm and no Node pre-installed, that
keeps itself current.

## What ships

Not the source tree. Three things staged into the Tauri bundle's resource directory
(`$RESOURCE\plexar-runtime\`) by a new release script (`scripts/plexar-release/stage-windows-bundle.mjs`,
implemented) and packaged by `tauri build` through `tauri.conf.json`'s `bundle.resources`:

1. **A pinned win-x64 Node runtime** — `node.exe` (+ its DLLs on Windows, none today) at
   `plexar-runtime\node\node.exe`. Pinned by exact version and a published SHA-256 in the release
   script, not "latest".
2. **The built Harness runtime**, staged at the same repo-relative paths it has in a checkout (so
   `main.rs`'s existing `harness_root().join("packages/bundle/plexar/cli/plexar-harness.mjs")` and
   every other repo-relative join need no special-casing for the installed case) —
   `plexar-runtime\harness\packages\bundle\plexar\{lib,cordis.patch.yml,profiles,skills,package.json,cli}`,
   plus every workspace `devDependencies`/`peerDependencies` package's own built `lib/` output at its
   own `packages/<group>/<pkg>/lib` path (the same closure `pnpm run build` produces), and their
   third-party `node_modules` — i.e. what `pnpm run build` plus a production install produce, not the
   `.ts` sources.
3. **A `plexar-harness.cmd` PATH shim** written by the installer's NSIS script into
   `$INSTDIR\plexar-harness.cmd`, calling the bundled Node against the bundled CLI
   (`"%~dp0resources\plexar-runtime\node\node.exe" "%~dp0resources\plexar-runtime\harness\packages\bundle\plexar\cli\plexar-harness.mjs" %*`)
   so a terminal `plexar-harness` command works after install without depending on system Node. NSIS
   adds `$INSTDIR` to the user `PATH` on install and removes it on uninstall (`nsis.installerHooks` in
   `tauri.conf.json`, not yet written — needs the hook script; tracked as follow-up, not blocking
   Desktop launch which never depends on PATH).

## Installed layout

```
$INSTDIR\                          (NSIS default: %LOCALAPPDATA%\plexar-desktop\)
  plexar-desktop.exe
  plexar-harness.cmd
  resources\
    plexar-runtime\
      node\node.exe
      harness\                     mirrors the repo layout Tauri's resource_dir join expects
        packages\bundle\plexar\lib\...
        packages\bundle\plexar\cordis.patch.yml
        packages\bundle\plexar\profiles\...
        packages\bundle\plexar\cli\plexar-harness.mjs, update.mjs, ...
        packages\<group>\<pkg>\lib\...           (every workspace dependency the bundle needs, built)
```

Session data, settings and installed profiles still live under `$env:USERPROFILE\.dsh` — the
installer never touches that; `profiles\install.ps1`'s profile-creation logic keeps running, but
against `plexar-runtime\harness` instead of a checkout (`harnessRoot()` in `main.rs` resolves it; see
below), so `dsh-plexar` and `dsh-plexar-web` resolve as `link:` plugins to files that now live inside
`$INSTDIR` rather than a git worktree. A first launch runs `install.ps1`'s profile-creation steps
in-process (already idempotent) before starting the Host, same as today's dev flow, just pointed at
the bundled tree.

## How the Host is launched

`harness_root()` today is `PLEXAR_HARNESS_ROOT`, else the checkout the exe was built from
(`CARGO_MANIFEST_DIR/../../..`). Extended (implemented in `main.rs`) with one more fallback, checked
before the compile-time checkout path: `$RESOURCE_DIR\plexar-runtime\harness`, found through Tauri's
`app.path().resource_dir()`. Precedence, highest first:

1. `PLEXAR_HARNESS_ROOT` env — unchanged, a developer/test override.
2. `resource_dir()/plexar-runtime/harness`, when it exists — the installed case.
3. the compile-time checkout path — unchanged, the source-launch/dev case.

`spawn_host_process` resolves the Node executable the same way: `resource_dir()/plexar-runtime/node/node.exe`
when present, else `"node"` off `PATH` (dev case, matches today). Both resolutions are pure functions
of "does this path exist", added as small testable helpers alongside `harness_root()`, so the existing
dev workflow (`cargo build` inside a checkout, no resources staged) is unchanged — this is why `README.md`'s
"Node is not bundled" line becomes conditional on which way the exe was produced, not deleted.

## Updates

`tauri-plugin-updater` needs two things this task cannot supply — see **Needs Len** below. Until both
exist, the updater plugin is **not wired in** (no `tauri-plugin-updater` dependency, no `updater` key
in `tauri.conf.json`, no update-check UI). `RESTART_EXIT_CODE`/`plexarUpdate` in `main.rs` already
implement the *in-Host* restart contract (Host asks the shell to relaunch a new Host process after
`plexarUpdate.apply()`); the Tauri updater is the outer layer that would replace `plexar-desktop.exe`
and the staged `plexar-runtime\` tree itself, and is additive once the two blockers clear — no
redesign of the existing restart contract is implied.

## Needs Len (updater stays off until answered)

1. **Update host URL.** `tauri-plugin-updater` polls a manifest URL for `{version, url, signature}`.
   GitHub Releases only serves this publicly from a **public** repo; this repo is private
   (`README.md` in the project root / memory note "API docs first" — repo stays private for now).
   Options: (a) make a separate public releases-only repo/bucket Len owns, (b) a small proxy Len
   deploys (e.g. on the existing rig infra) that serves signed release manifests without exposing
   source, (c) keep updates manual (`plexar-harness update`-style check, no auto-apply) until the repo
   goes public. Which one?
2. **Updater signing keypair.** `tauri-plugin-updater` requires an Ed25519 keypair generated by
   `tauri signer generate`; the public key goes in `tauri.conf.json`, the private key signs each
   release and must **never** be committed or stored in this repo (CLAUDE.md: "Never commit
   credentials"). Len needs to generate it locally/in a secrets manager and hand this task (or CI) the
   public key plus a secure channel for the private key at release time. Not generated here.
3. **Code signing.** `apps/desktop/README.md`'s "Windows EV signing" section documents the DeepSeek
   Desktop (Electron) hardware-token signing pipeline (SafeNet USB token, `.env.windows`, a dedicated
   signing CMD). Does Plexar Desktop (Tauri) sign with the **same** EV certificate/token, or does it
   ship unsigned/self-signed for now (SmartScreen will warn)? If the same token: is it available for a
   Tauri `nsis` bundle target (electron-builder's hook script does not apply here; NSIS signing needs
   its own `signCommand` in `tauri.conf.json`'s `bundle.windows.nsis` or a post-bundle SignTool pass)?

## Not decided here

- Whether the staged `harness\` closure vendors third-party `node_modules` verbatim (simplest, larger
  installer) or runs a production-only prune (smaller, more moving parts). The release script
  implements the verbatim copy first; pruning is a follow-up once installer size is measured.
- Auto-adding `$INSTDIR` to `PATH` via an NSIS installer hook script — not yet written (tracked in
  this file, not blocking; `plexar-harness.cmd` already exists once installed, a person can invoke it
  by full path or add it to PATH by hand meanwhile).
