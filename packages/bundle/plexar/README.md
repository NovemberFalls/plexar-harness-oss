# @plexar/dsh-plexar

The Plexar coding profile for DeepSeek Harness. One patch file, applied over
`dsh-base` and `dsh-headless`; no upstream file is edited. Trimming means
composing a smaller tree, not deleting code.

## Install (once)

```sh
pnpm dsh --profile plexar --from-default-profile headless --help   # creates $DSH_HOME/profiles/plexar
pnpm dsh plugin --profile plexar add link:<abs path>/packages/bundle/plexar
```

## Run

```sh
export PLEXAR_HARNESS_KEY=<rig bearer key>
pnpm dsh --profile plexar "run the tests"
pnpm dsh --profile plexar --json "summarize this repo" > events.jsonl
```

`PLEXAR_RIG_URL` overrides `http://192.168.2.228:8760`; `PLEXAR_MODEL` overrides `qwen3.8-27b`.

## What is switched off

DeepSeek cloud model + account + web search + telemetry; plugin marketplace;
ralph loop. Everything else in base stays: bash/pwsh sandbox, fs tools,
skills, plan mode, compaction, subagents, MCP, web fetch.

## Rebase

`git fetch upstream && git rebase upstream/main` — this bundle lives only in
`packages/bundle/plexar/`, which upstream never touches.

## Gotchas (measured 2026-09-22)

- **Node ≥ 22.19 or 24.** The CLI entry guards on `import.meta.main`; older Node exits 0
  silently with no output. This box runs 24.19.
- **Source mode needs the repo tsconfig.** `pnpm dsh` resolves `@deepseek-ai/*` to `src/`
  through tsconfig paths. Running from another cwd (your real workspace) requires
  `TSX_TSCONFIG_PATH=C:/Code/Personal/plexar-harness/tsconfig.json` and the absolute loader:
  `node --import file:///C:/Code/Personal/plexar-harness/node_modules/tsx/dist/esm/index.mjs C:/Code/Personal/plexar-harness/apps/cli/src/bin.ts --profile plexar "<task>"`.
- **`typert-loader` warns "1 entry did not activate"** in source mode because `lib/typert.host.js`
  is unbuilt. Harmless for headless runs; goes away with a built `lib/`.
- **Rig key.** Off-loopback the rig requires a bearer. Mint a dedicated `PLEXAR_HARNESS_KEY`
  from the rig owner console; the gate ran on `PLEXAR_BENCH_KEY` as a stand-in.
- **WireGuard.** The work VPN hijacks `192.168.2.0/24`; if the rig times out, drop the tunnel.
