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
