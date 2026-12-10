# Plexar Harness — continuation (2026-09-22)

Read this first. It is the complete state of the Plexar fork; everything it points to is in this repo.

## Continuation prompt

Paste this to start the next session from `C:\Code\Personal\plexar-harness`:

```
Continue Plexar Harness. Read CONTINUATION.md, then docs/plexar/07-studio-api-contract.md.
Verify before building:
  1. python packages/bundle/plexar/studio/check_api_drift.py            -> "in sync"
  2. python packages/bundle/plexar/studio/plexar_harness_client.py <any scratch dir>
                                                                        -> "answer: PLEXAR_OK"
Then take the top open item under "Next work" in CONTINUATION.md. Our code lives only in
packages/bundle/plexar/ and packages/client/ui-brand-plexar/ — compose, never carve upstream.
Commit per node locally and update CONTINUATION.md before ending. Nothing is pushed until Len
declares it stable after QA (plexar-coord/QA-2026-09-24.md §C).
```

## What this is

A fork of `deepseek-ai/deepseek-harness` ("dsh", MIT, TypeScript pnpm monorepo on the Cordis plugin
kernel), composed into a **coding-only harness routed to the Plexar rig**. Everything in dsh is a plugin,
so "trimming" means mounting a smaller plugin tree. About 70% of upstream's code is surfaces we don't
mount. Measured faster than Claude Code and Codex on the same tasks: local rig, small prompt.

- GitHub: `NovemberFalls/plexar-harness` (private). Branch `plexar` is ours and the default; `master` mirrors upstream.
- Remote `upstream` = deepseek. Merge with `git fetch upstream && git merge upstream/master`, then run the drift check.

## Decisions (binding unless revisited)

1. **Compose, don't carve.** New behavior is a plugin or a patch row. Upstream edits are listed below and kept to one line each.
2. **Studio talks ACP** to the `plexar-acp` profile over stdio (contract v2). The SDK JSON-RPC surface (v1) was dropped: it cannot list, resume, cancel or close sessions.
3. **Skills are in-house**, in `packages/bundle/plexar/skills/`. `~/.claude` skills are deliberately not loaded.
4. **The harness owns every tool that touches no host** (superseded 2026-09-24 by chat-DEC-397 in plexar-coord/Plexar-Watch.md; this reverses the earlier "plexar-chat owns document code"). `chat/office` and Chat's file tools (`read_file`, `find_in_file`, `query_sheet`, `convert_document`) move here and are served as one MCP server that Chat and the harness both use. A shared tool receives only bytes/text and arguments, never a user identity (no sub, bucket, R2 key or conversation id). Results carry Chat's ToolResult fields verbatim (`ok`, `content`, `detail`, `extra`), so Chat's wording reaches the model unchanged. Agent loops, personas and prompts stay per product.
5. **Single-tenant.** The harness runs shell and writes files on its host; it is never exposed to strangers.
6. **One rig key per consumer**, so usage attribution stays honest.

## Where everything is

| Path | What |
|---|---|
| `packages/bundle/plexar/src/rename.ts` | `/rename <title>` harness command (export `@plexar/dsh-plexar/rename`, inserted by the patch); needs `tsc -b packages/bundle/plexar` after edits |
| `packages/bundle/plexar/cordis.patch.yml` | The bundle: rig route, default model, persona, Qwen effort levels, skills folder, every DeepSeek-cloud row disabled |
| `packages/bundle/plexar/profiles/install.ps1` | Creates or refreshes all four profiles; idempotent |
| `packages/bundle/plexar/profiles/*.patch.yml` | Per-profile layers (`plexar-acp`, `plexar-web`) |
| `packages/bundle/plexar/studio/plexar_harness_client.py` | The client Studio vendors (`HarnessRuntime`); also the live smoke test |
| `packages/bundle/plexar/cli/` | `plexar-harness` terminal client (ACP over `plexar-acp`), launchers, knight banner; reference `docs/plexar/08-cli.md` |
| `packages/bundle/plexar/cli/acp-launch.mjs` | `plexar-harness acp`: Studio's launcher; pre-ACP checks exit 10-14, creates plexar-acp on first run |
| `packages/bundle/plexar/studio/fake_rig.py`, `ci_smoke.py` | Rigless CI: fake OpenAI-compatible rig and the Studio client smoke |
| `packages/bundle/plexar/studio/check_api_drift.py` | Drift gate; fingerprint `6531d90f466fa00c` |
| `packages/bundle/plexar/skills/` | Seven `orch-*` skills as `<name>/SKILL.md` (mega, adversarial and clean cut 2026-09-23 per `plexar-coord/SKILLS-VALUE-REVIEW.md`) |
| `packages/client/ui-brand-plexar/` | Sidebar brand plugin for the Web UI |
| `docs/plexar/00-README.md` | Doc index and reading order |
| `docs/plexar/01-surfaces.md` … `docs/plexar/05-persistence-ops-and-quality.md` | Digest of upstream: surfaces, kernel, tools, config, persistence |
| `docs/plexar/06-plexar-integration-and-gaps.md` | Capability matrix and gap list |
| `docs/plexar/07-studio-api-contract.md` | **The Studio contract (v2).** Binding |
| `docs/plexar/08-cli.md` | The `plexar-harness` terminal client reference |
| `docs/plexar/09-session-export.md` | `plexar-harness export`: session transcripts for `plexar slice` |
| `C:\Code\Personal\plexar-framework\HANDOFF-plexar-harness.md` | Framework-team handoff (predates v2; this file supersedes it) |

## Profiles (`%USERPROFILE%\.dsh\profiles\`)

| Profile | Bundles | Use |
|---|---|---|
| `plexar` | base + headless + plexar | One-shot tasks: `pnpm dsh --profile plexar "task"`, `--json` for events |
| `plexar-web` | base + web-app + plexar + brand | Interactive Web UI on `http://127.0.0.1:3080` |
| `plexar-acp` | base + acp-app + plexar | **Studio.** Sessions over ACP |
| `plexar-sdk` | base + sdk-app + plexar | v1 surface; kept, not used by Studio |

## Rig and key

- Route `plexar` → `https://llm.plexar.tech/v1` (public; default since 2026-09-23, because the LAN address `http://192.168.2.228:8760` only answers on Len's LAN), model `qwen3.8-27b`. Overrides: `PLEXAR_RIG_URL`, `PLEXAR_MODEL`.
- Per-person sign-in (contract §10p, live 2026-09-24): `plexar-harness login` or the desktop app's Sign in with Google stores a personal key in Windows Credential Manager ("Plexar Harness"); every launch checks `/api/harness/me`. `PLEXAR_HARNESS_KEY` remains a developer override only. The shared key `key_9dfcca42cccd49db` ("Plexar Harness") is PAUSED and will be revoked after QA.
- `PLEXAR_HARNESS_KEY` currently holds `key_1531037422da5b5b`, label "lenboord@gmail.com (harness 2)", scope `guest`, models `*`, in Len's Windows USER env. Rotated 2026-12-09 via `POST /api/keys/self/rotate` (authenticated by the key itself, no owner access, replacement secret returned once) after the previous secret was printed in terminal output. Verify with `/api/me`: it returns 200 even for a dead key and gives the verdict as `authenticated` in the body. A 401 from `/v1/models` proves nothing -- a delegating credential (chat's) is refused on `/v1/*` by design unless it sends `X-Plexar-On-Behalf-Of`, so `curl` always sees 401 for one. The Credential Manager sign-in key is a separate credential and was not affected.
- The rig owner credential never leaves the rig. Mint keys over `ssh -b 192.168.2.23 len@192.168.2.228` against `127.0.0.1:8760`.
- The work VPN (WireGuard) hijacks `192.168.2.0/24`; drop it if the rig times out.

## How the basics work

| Need | How |
|---|---|
| Sessions | Stored at `%USERPROFILE%\.dsh\sessions\<encoded cwd>\<id>\session.v4.jsonl.zstd` |
| Resume | ACP `session/resume` (Studio); Web sidebar; headless `--session-id` |
| Rename | Web sidebar only. Not on ACP: Studio keeps its own labels |
| Model | ACP `set_config_option` `model`; Web `/model` |
| Effort | ACP `set_config_option` `reasoning_effort`: `off` or `high` (vLLM `enable_thinking`) |
| Skills | The model loads them through its `skill` tool; there is no typed `/orch-code-anth` |
| Approvals | ACP `session/request_permission`; only fires when the sandbox must escalate. `DSH_PERMISSION_MODE=read-only` asks on every write |
| Slash commands | `/compact`, `/goal`, `/model`, `/feedback`, Web UI only |

## Proven live on 2026-09-22

| Check | Result |
|---|---|
| Headless one-shot and tool-driven file write | Pass |
| Web UI, Plexar-branded, no DeepSeek onboarding | Pass |
| ACP: new, prompt, effort, list, resume after runtime restart (memory kept), cancel, close | Pass |
| ACP approval in read-only mode | One prompt, answered, file written |
| All ten orch skills visible to the model | Pass |
| Drift check green, fails on a tampered pin | Pass |
| `plexar-harness` CLI: banner, one-shot, tools, read-only approval, resume, continue (15-check gate) | Pass |

## Upstream lines we touch

- `tsconfig.host.json`: one reference to `packages/bundle/plexar`.
- `tsconfig.client.json`: one reference to `packages/client/ui-brand-plexar`.
- `pnpm-lock.yaml`: regenerated for the two workspace packages.
- `packages/llm/llm-pi-ai/src/adapter.ts` (+ README, one test): the provider-level `reasoning` default is not sent to a model with no reasoning levels (Gemma on the rig route failed every turn with UNSUPPORTED_REASONING_EFFORT). Candidate for an upstream PR.
- `packages/acp/acp/src/session.ts` (+ optional `dsh-commands` peer in its `package.json`, `tsconfig.json`, and a type import in `src/index.ts`): `runCommand` routes one-line `/command` prompts to the harness command registry, so `/permission`, `/compact` and `/goal` work over ACP. Candidate for an upstream PR.
- `packages/boot/app-boot/src/index.ts` (+ README) and `packages/bundle/web-app/src/index.ts` (+ README): N68 — `addHarnessSourceSection` takes a `productName` argument (default `'DeepSeek Harness'`), and `dsh-web-app`'s `Config` gains `productName` and `developerContext` so a Plexar session's prompt names Plexar Harness and drops the harness-source checkout section plus the HMR / `pnpm run dev:web` / apps/web Vite sentences; unset options reproduce upstream's byte-identical text. Candidate for an upstream PR.
- `packages/sdk/server/src/server.ts` (+ `src/index.ts`, README, README.zh.md, one test): N72 — `HarnessSdkJsonRpcServerOptions` and `dsh-sdk-jsonrpc-server`'s `Config` gain `productName` (default `'DeepSeek Harness'`) rendered in the `unknown <productName> SDK runtime method` JSON-RPC error; set to `Plexar Harness` for the `sdk-jsonrpc-server` row in `packages/bundle/plexar/cordis.patch.yml`. Unset reproduces upstream's byte-identical error text. Candidate for an upstream PR.
- `packages/sdk/server/src/server.ts` (+ `src/index.ts`, README, README.zh.md, two tests) and `packages/sdk/protocol/src/types.ts`: N93 — `HarnessSdkJsonRpcServerOptions` and `dsh-sdk-jsonrpc-server`'s `Config` gain `serverName` (default `'deepseek-harness-sdk-runtime'`), the `initialize` response `serverInfo.name`; needs `serverName: plexar-harness-sdk-runtime` on the `sdk-jsonrpc-server` row in `packages/bundle/plexar/cordis.patch.yml` (W19-owned, exact line left in W22's NOTES). Unset reproduces upstream's byte-identical wire identity. Candidate for an upstream PR.
- `packages/acp/acp/src/index.ts` (+ README, README.zh.md, one test): N93 — `AcpConfig` gains `agentName` (default `'deepseek-harness-acp'`), used for both the `initialize` response `agentInfo.name` and the ACP connection's own `createAcpAgentApp({ name })`; needs `agentName: plexar-harness-acp` on the `acp` row in `packages/bundle/plexar/cordis.patch.yml` (W19-owned, exact line left in W22's NOTES). Unset reproduces upstream's byte-identical wire identity. Candidate for an upstream PR.
- `packages/experimental/browser-use-runtime/src/mcp.ts`: N89 — `SessionMcpLaunch.env`, merged over `SessionMcpOptions.env`, so a per-Session prepare hook can hand the child values off argv. Unset: upstream behaviour unchanged.
- `packages/experimental/browser-use-playwright-mcp/src/index.ts` (+ one test): N89 — `CDP_ENDPOINT_ENV` and `playwrightMcpLaunch(config, { endpointInEnv })`: in attach mode the endpoint goes to the child as `PLAYWRIGHT_MCP_CDP_ENDPOINT` instead of `--cdp-endpoint`, keeping the relay token out of process listings. Default unchanged.
- `packages/client/ui-sidebar-browser/` (`src/client/index.ts`, `browser/BrowserController.ts`, `browser/BrowserPage.ts`, `view/BrowserBody.tsx`, new `src/client/native/*`, README, README.zh.md, README.i18n.yaml, tests): a third Browser carrier, a native pane in the Plexar desktop shell. `apply` picks it when `globalThis.__TAURI__` has `core.invoke` and `event.listen`; the Browser tab param map gains `pane`; `keepMounted` is also on for the native carrier. With `__TAURI__` absent, the Electron and iframe paths and their specs are unchanged. Candidate for an upstream PR only if upstream wants a Tauri shell.
- `packages/experimental/browser-use-runtime/src/mcp.ts` and `packages/experimental/browser-use-playwright-mcp/src/index.ts`: N81 — `SessionMcpOptions` gains an optional `prepare(agent, signal)` hook returning one Session's server `args` plus an optional `close`, run before that Session's MCP server starts (the `SessionMcpLaunch` type is new); omitted, `args` is used exactly as before. The provider's argument building moves into an exported `playwrightMcpLaunch(config)` that `apply` calls, with identical arguments and environment. `@plexar/dsh-plexar/browser-bridge` uses both to choose, per Session, between the person's Chrome through the Plexar Browser Bridge relay and a launched window.

## Gotchas

- **Node ≥ 22.19 or 24.** Older Node exits 0 with no output (`import.meta.main`). Node 24.19 is installed.
- **Source mode from another folder** needs `TSX_TSCONFIG_PATH` and the absolute tsx loader; the client and `install.ps1` do this.
- **Build:** `pnpm run build` under Node 24, with `DSH_CLIENT_TITLE="Plexar Harness"` for the Web title. A new client package needs `pnpm run build:lib:client` once first, plus its own `tsdown.config.ts`.
- **Hooks:** lefthook pre-push runs a 3-minute typecheck; pre-commit rejects CRLF and trailing blank lines. We push with `LEFTHOOK=0` after typecheck has passed once on the same tree.
- **`!!js` in patches is ESM:** no `require`; use plain expressions.
- **"1 entry did not activate"** from `typert-loader` in source mode is harmless noise.
- **The Web welcome notice** is still DeepSeek copy in upstream locales; shown once, then acknowledged.

## Next work, in order

1. **Wire Studio** (`C:\Code\Personal\plexar-studio`): vendor `plexar_harness_client.py`, add session kind `plexar-harness` beside `claude-code` and `codex`, per `docs/plexar/07-studio-api-contract.md` "What Studio must build". Studio's existing `web/plexar_client.py` is the rig client; do not merge them.
2. ~~**Titles and rename over ACP:**~~ Rename done: `/rename <title>` over ACP (2026-09-23). Still open: titles in `session/list` rows, so Studio's list and `/sessions` can show names.
3. **Typed skill commands:** a plugin turning `user-invocable` skills into slash commands, so `/orch-code-anth` works in the Web UI.
4. **Port the orch skills properly.** They run today through a tool-map header; the ledger and lane logic still assume Claude Code.
5. **MCP server over plexar-chat `chat/office`** for PDF and Office work.
6. ~~**Launcher**~~ Done: `plexar-harness` CLI on the user PATH via `install.ps1` (`plexar` is the Plexar Framework CLI). Studio can host it as a terminal session like `claude`.
7. **Per-turn `X-Plexar-Orch-*` headers** for rig-lane orchestration (`llm-pi-ai` has static headers only).
11. **First-boot key onboarding (later).** On first launch with no `PLEXAR_HARNESS_KEY`, the CLI asks for the Plexar-issued key, checks it against the rig (`GET /v1/models`), and stores it for next time instead of requiring a user env var. Open design points: where the key lives (Windows Credential Manager via the harness `credentials` package, not a plain file); how a user gets a key (a "request/issue a harness key" flow in the plexar-llm dashboard, one key per consumer per decision 6); what the CLI shows when the rig refuses the key or is unreachable. Needs plexar-llm dashboard work; coordinate with that team before building. (Len, 2026-09-23.) Studio confirmed (2026-09-23) this, not install packaging, is what blocks people other than Len. Studio CI cannot clone this private repo; a published drift fingerprint (or a public mirror of `studio/`) would let it check drift in CI.
9. **Windows sandbox write grant fails in this repo.** A live CLI session in `C:\Code\Personal\plexar-harness` got `pwsh` → `SetNamedSecurityInfoW failed (Win32 5): grantWrite(C:\Code\Personal\plexar-harness)` under `workspace-write` (2026-09-23). Access denied setting the folder ACL, so model shell commands fail in auto-edit mode here. Reproduce, then find why (`packages/sandbox/sandbox-windows-acl`).
10. **Compaction backend** (`compaction-plexar`): rules-first pruning, a summary pass over user turns and decisions, chunked labelling of what to keep versus drop, instructions pinned, plus the `tool-session-query` search tool mounted so compacted-away history stays one search away. Gate: a recall test that plants facts early and asks for them after compaction.
8. **Observe `config_option_update`** and mark it in the contract. `agent_thought_chunk` is observed.

## Browser agent, Environment rail, Browser tab (2026-11-25, branch feat/in-app-browser, uncommitted)

What landed:

- **Browser tab for existing installs.** `packages/bundle/plexar/cordis.patch.yml` enables `ui-sidebar-browser` on every launch; the profile patch keeps its two lines.
- **Browser agent.** New `browse` tool (`plexar-browse` row, spawn, one-shot, `maxDepth 1`, `agentRole: browser`, `toolFilter: { allow: [] }`, persona in the row). Only that child gets the Playwright tools, and it holds nothing else; the top-level agent and `subagent` children start no browser. `browse` takes `browser`: `in_app` (default: pane, else a launched browser, never the extension relay) or `my_chrome` (extension only if "Use my Chrome when I ask" is on and it attaches, else the call fails, no fallback). Snapshots go to `<os tmp>/plexar-playwright-mcp/<Session id>`, not cleaned up. `delegate` on the bridge row (default true) restores the old behaviour when false and hides `browse`. The in-app pane is keyed by the root Session id. Code: `packages/bundle/plexar/src/browser-agent.ts`, `src/browser-bridge/index.ts`.
- **Environment rail.** `ui-layout` gains the `envbar` slot, a fourth 280px track, `envbarShown` and `openEnvbar`/`closeEnvbar`/`toggleEnvbar`. New package `packages/client/ui-environment` (workspace, branch via a Host method that resolves the folder from the Session id, context, background tasks), enabled in `web-app`. Toggle in the Session header; the choice is kept in `localStorage` key `plexar.envbar.shown`.

Upstream lines touched, beyond the bundle and the two packages:

- `packages/subagent/tool-subagent/src/index.ts` (+ test): `agentRole` config, set as `AgentOptions.subagentRole` on the child.
- `packages/experimental/browser-use-runtime/src/mcp.ts` (+ test): `admit` option on `mountSessionMcp`; an agent not admitted starts no server.
- `packages/llm/token-meter/src/client.ts` and new `context-occupancy.ts`: `contextOccupancy` moved here; `packages/client/ui-conversation/src/client/context-occupancy.ts` re-exports it.
- Root `tsconfig.base.json`, `tsconfig.client.json`, `tsconfig.host.json`, `scripts/verify-package-readme-model-experience.ts`, `packages/api/remotes`, `pnpm-lock.yaml`: register the new package. `slot-catalog.ts` was regenerated and also picked up unrelated drift.

Limits and decisions:

- `browse` is one-shot, so no browser agent is resumed; the page survives between calls through the pane keyed by the root Session.
- `feature-toggles`: `useMyChrome` and `inAppBrowser` are always known ids; an unknown `off` id is logged, not fatal. Shell panes are created with `focused(false)`. ui-environment resolves git from absolute PATH entries only and depends on zod.
- Running the branch: the debug exe uses a staged runtime under `target/debug/plexar-runtime` when present; set `PLEXAR_HARNESS_ROOT` to the checkout to run its code (`apps/plexar-desktop/README.md`).
- The Changes and Outputs sections are not in the rail: no client store holds them per Session.
- The rail takes its 280px before the right panel, so the right panel shrinks first; when the window is too narrow the rail hides and `envbarShown` is unchanged. Branch refreshes on Session change and every 30 s while shown.
- `pnpm run typecheck` needs `NODE_OPTIONS=--max-old-space-size=8192` on this machine (the default heap runs out in tsdown host). Do not run `pnpm run build` while others edit the tree.
- Tests pass with fakes (vitest: ui-layout, ui-environment, plexar bundle, browser-use-runtime, subagent). Nothing was exercised against a live browser or the desktop window by an automated test.

Left for human QA: the browser agent acting inside the pane over CDP (see Live smoke); `browser: my_chrome`; Browser tab appears on an existing `plexar-web` profile; the rail opens, closes and survives reload; `browse` opens a page and reports back; a second `browse` call finds the same pane in the desktop app; the other agents show no browser.

## Live smoke

Result: pass, with one step left for human QA. Driven in the real desktop window (debug build, `PLEXAR_HARNESS_ROOT` = the checkout, local Qwen model).

Passed live:

- The Web UI loads with all work built; the Browser card is on the Start page without editing the saved profile.
- The native pane renders in place; example.com and iana.org load; back, forward and the address bar follow.
- The pane refuses the app's own address and shows the error line.
- ACL: the Web UI can call the pane commands; `host_status` is refused for it.
- Environment rail: toggle in the Session header, 280px rail with Workspace, Branch (master) and Context; with the right Sidebar open all three columns show and the centre keeps its 400px minimum.
- A pane opened while the window is minimised loads (after the `focused(false)` fix).
- `browse`: the main agent delegates, the Session shows "1 subagent", the answer comes back.
- Default `browse` call with "Use my Chrome" on: the shell gets `browser.ensure`, an agent pane is created for the root Session within 4 s, the agent-opened event arrives and a Browser tab appears. The extension relay is not used.

Bugs the smoke found, all fixed and re-checked: the Web UI failed to load (zod missing from ui-environment); Branch was always empty; the pane was dead when created minimised; the Features plugin failed on an unknown `off` id with a stale saved feature table (which silently sent `browse` turns to the person's Chrome).

Not verified live (human QA): the browser agent attaching to the pane over CDP and acting inside it. The test rig gives the main webview a debugging port through `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, and WebView2 applies that to the panes too, so in the rig the pane has no port of its own and the agent falls back to a launched browser after 15 s. Also not exercised: `browser: my_chrome`, tab switching hiding the pane, popups, sign-out and sign-in from the loading page.

## Telemetry

Every run today is in `C:\Code\Personal\plexar-telemetry\runs\dispatch-2026-09-22.jsonl` under run ids starting
`orch-2026-09-22-plexar-harness`, `-harness-`, `-plexar-skills-sdk-sessions`, and `-framework-rename`.
