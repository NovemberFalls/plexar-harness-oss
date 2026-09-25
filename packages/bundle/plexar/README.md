# @plexar/dsh-plexar

The Plexar coding profile for DeepSeek Harness. One patch file, applied over
`dsh-base` and `dsh-headless`; no upstream file is edited. Trimming means
composing a smaller tree, not deleting code.

## Web UI (interactive)

Profile `plexar-web` = base + web-app + this bundle, plus a profile patch disabling
`account-controller` and `ui-settings-account` (they hard-inject the DeepSeek account
service). Needs a built tree: `pnpm run build` (Node 24). Then `pnpm dsh --profile plexar-web`
opens `http://127.0.0.1:3080`.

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

`PLEXAR_RIG_URL` overrides `https://llm.plexar.tech`; `PLEXAR_MODEL` overrides `Qwen/Qwen3.6-35B-A3B`.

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
- **Rig key.** Off-loopback the rig requires a bearer. `PLEXAR_HARNESS_KEY` is minted (2026-09-22): rig key `key_9dfcca42cccd49db`, label
  "Plexar Harness", scope guest, models `*`, visible in the plexar-llm console key table.
  Stored in Len's Windows user env; new shells pick it up, existing ones need a restart.
- **WireGuard.** The work VPN hijacks `192.168.2.0/24`; if the rig times out, drop the tunnel.

## Studio (ACP over stdio, contract v2)

Profile `plexar-acp` = base + acp-app + this bundle, plus `profiles/plexar-acp.patch.yml`.
Create or refresh all four profiles with `powershell -File packages/bundle/plexar/profiles/install.ps1`.
Contract: `docs/plexar/07-studio-api-contract.md`. Client Studio vendors: `studio/plexar_harness_client.py`
(start, stop, list, resume, prompt, cancel, close, model, effort, approvals). After every upstream merge
run `python packages/bundle/plexar/studio/check_api_drift.py`; exit 1 means the wire moved.

## Skills

`skills/<name>/SKILL.md` bundles mount through the `skill-filesystem` `customSkillDirs` row. The ten
`orch-*` skills are ported from Claude Code with a harness tool map on top; build new ones here.

## Effort

Qwen declares `off` and `high`, sent as vLLM's `enable_thinking` via `thinkingFormat: qwen-chat-template`.
