---
description: "The Plexar coding profile for DeepSeek Harness: one patch file over dsh-base and dsh-headless that routes the agent to the Plexar rig, trims the tool set, fences the workspace, and adds the browser, document and skill rows Plexar ships."
kind: "package-bundle"
---

# @plexar/dsh-plexar

## Summary

This bundle is the Plexar coding profile: one `cordis.patch.yml` applied over `dsh-base` and `dsh-headless`, with no upstream file edited. It routes the agent to the Plexar rig (`Qwen/Qwen4-35B-A3B`) or a bring-your-own endpoint, switches off the DeepSeek cloud model, account, web search, telemetry, marketplace and ralph rows, and adds Plexar's own: a lean tool profile, a workspace fence, the `browse` tool and its browser agent, the `plexar_tools` document MCP server, and the bundled `orch-*` skills. It composes four profiles — `plexar`, `plexar-web`, `plexar-acp` and the desktop runtime.

## Table of Contents

- [Web UI (interactive)](#web-ui-interactive)
- [Install (once)](#install-once)
- [Run](#run)
- [What is switched off](#what-is-switched-off)
- [Plugins](#plugins)
- [Bring your own endpoint](#bring-your-own-endpoint)
- [Eval and timings](#eval-and-timings)
- [Diagnostics (`doctor`)](#diagnostics-doctor)
- [Rebase](#rebase)
- [Updates](#updates)
- [Studio (ACP over stdio, contract v2)](#studio-acp-over-stdio-contract-v2)
- [Browser routes](#browser-routes)
- [Skills](#skills)
- [Document tools](#document-tools)
- [Effort](#effort)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="web-ui-interactive"></a>
## Web UI (interactive)

Profile `plexar-web` = base + web-app + this bundle, plus a profile patch disabling `account-controller` and `ui-settings-account` (they hard-inject the DeepSeek account service). Needs a built tree: `pnpm run build` (Node 24). Then `pnpm dsh --profile plexar-web` opens `http://127.0.0.1:3080`.

<a id="install-once"></a>
## Install (once)

```sh
pnpm dsh --profile plexar --from-default-profile headless --help   # creates $DSH_HOME/profiles/plexar
pnpm dsh plugin --profile plexar add link:<abs path>/packages/bundle/plexar
```

<a id="run"></a>
## Run

```sh
export PLEXAR_HARNESS_KEY=<rig bearer key>
pnpm dsh --profile plexar "run the tests"
pnpm dsh --profile plexar --json "summarize this repo" > events.jsonl
```

`PLEXAR_RIG_URL` overrides `https://llm.plexar.tech`; `PLEXAR_MODEL` overrides `Qwen/Qwen4-35B-A3B`.

`--patch <file>` layers a cordis overlay over the profile for one run, repeatable, and reaches the profile as `dsh --patch` on all three entry points: the interactive client (`plexar-harness --patch <file>`), `plexar-harness acp --patch <file>`, and `plexar-harness web --patch <file>`. A relative path resolves against the workspace, not the process working directory. Before 0.5.3 only `web` forwarded it: `acp` built its profile arguments as exactly `--profile <name>` and dropped the overlay without an error, and the interactive client's strict `parseArgs` rejected the flag outright, so mounting an overlay meant invoking `apps/cli/lib/bin.js` directly.

An overlay is a top-level YAML array of loader patch entries, and a patch entry replaces each key it names instead of merging into it, so an overlay that sets one field under `config:` drops the rest of that row's config. Grammar and the measured case: `docs/plexar/08-cli.md`.

<a id="what-is-switched-off"></a>
## What is switched off

DeepSeek cloud model + account + web search + telemetry; plugin marketplace; ralph loop. Everything else in base stays: bash/pwsh sandbox, fs tools, skills, plan mode, compaction, subagents, MCP, web fetch.

<a id="plugins"></a>
## Plugins

- `plexar-tool-scaffold` (`src/tool-scaffold.ts`): `toolProfile` (`lean` in the bundle row, from `PLEXAR_TOOL_PROFILE`; `full` restores every tool), `leanDeny`, `repairHints`, `schemaHintMaxChars`. Lean hides the subagent, workflow, goal and job tools; repair hints append the parameter schema to invalid-argument errors.
- `plexar-workspace-fence` (`src/workspace-fence.ts`): `enabled`, `outside` (`ask` or `deny`), `extraRoots`, `tools`. File tools outside the session workspace ask or are denied in every permission mode; shell tools are not fenced.

  `extraRoots` is the read-root grant, and it ships empty. Each entry is a directory the file tools may read and write without asking, in addition to the session workspace. A headless caller has nobody to answer the prompt `outside: ask` raises, so every path outside the workspace auto-denies: an agent that must read a brief, a source tree or a report directory elsewhere needs those directories named here, through a `--patch` overlay, and needs no harness release to get them. A Windows junction pointing into the workspace is not a substitute: links that alias a granted path to one outside it are refused deliberately (`packages/sandbox/sandbox-local/src/index.ts`).

<a id="bring-your-own-endpoint"></a>
## Bring your own endpoint

`PLEXAR_BYO_BASE_URL` (a full `/v1` base) plus `PLEXAR_BYO_MODEL` selects the `byo` provider and skips Plexar sign-in and the rig. Optional: `PLEXAR_BYO_API_KEY`, `PLEXAR_BYO_CONTEXT` (131072), `PLEXAR_BYO_MAX_TOKENS` (32768). `plexar-auth`, `plexar-models` and `plexar-revocation` are disabled.

```sh
export PLEXAR_BYO_BASE_URL=http://localhost:8080/v1
export PLEXAR_BYO_MODEL=qwen3-27b
plexar-harness -p "list the TODOs in this folder"
```

<a id="eval-and-timings"></a>
## Eval and timings

`plexar-harness eval` runs `evals/<id>/task.json` tasks and appends a pass-rate line to `~/.dsh/plexar-evals/<date>.jsonl`; `--timings` shows startup phases and per-turn first-token time and rate. Details: `docs/plexar/08-cli.md`.

<a id="diagnostics-doctor"></a>
## Diagnostics (`doctor`)

`plexar-harness doctor` prints the resolved rig URL, which store the key came from, the rig's verdict on that key, and which credentials are set. `--json` prints the same report as data. It is gate-exempt, so it answers while signed out, and it exists so that diagnosing a key problem never means running `env | grep`.

Three rules it keeps, and that anything replacing it must keep:

- A credential is reported `set` or `unset` only -- never a value, prefix, suffix or length.
- Liveness is the rig's own `authenticated` field from `/api/me`, never an HTTP status. `/api/me` answers 200 for a dead key, and a 401 from `/v1/*` can come from a live credential the gateway refuses on that path (a delegating credential must send `X-Plexar-On-Behalf-Of`). A non-200 is reported as no verdict, not as a dead key.
- Presence, liveness and entitlement are three separate facts. A variable that is merely non-empty proves none of them, and a credential spent only on demand is invisible to any check that does not exercise it.

When the keyring holds a key and `PLEXAR_HARNESS_KEY` is also set, the report says so: the keyring wins here and on the desktop app, while the ACP/Studio launch reads the env var only, so the two can disagree. A rotation also never reaches a running process, whose environment block was fixed at spawn; `doctor` reports what this process can see, so run it from a fresh shell after rotating.

`doctor` names the store each value came from, and on Windows compares its own environment block against the USER registry scope. A process environment block is fixed at spawn, so a long-lived process holds whatever was deployed when it started: reading `PLEXAR_HARNESS_KEY` out of it gives a true verdict about a key that may no longer be deployed. When the two disagree the report marks the variable `stale` and probes the deployed value too, so both answers appear side by side.

`doctor` speaks for this host only. A credential whose authoritative copy lives elsewhere -- the chat service reads its key from `/home/len/.plexar-chat/chat.env` on the rig -- is not what this reads, and a clean report here says nothing about that copy.

<a id="rebase"></a>
## Rebase

`git fetch upstream && git rebase upstream/main` — this bundle lives only in `packages/bundle/plexar/`, which upstream never touches.

<a id="updates"></a>
## Updates

In a git checkout, the CLI's launch notice and Settings' `plexarUpdate` Remote (`src/update.ts`) check `origin` via `git ls-remote`. An installed copy (the Windows installer's runtime, no `.git`) has no `origin`, so both instead poll the release manifest (`PLEXAR_RELEASE_MANIFEST`, default `https://downloads.plexar.tech/harness/latest.json`) and compare its `version` against the local `package.json` version; any failure (offline, non-200, invalid JSON, timeout) means no notice. On an installed copy, `plexar-harness update` and `apply()` never run git or pnpm — they point at the desktop app's own updater or `https://harness.plexar.tech` instead.

<a id="studio-acp-over-stdio-contract-v2"></a>
## Studio (ACP over stdio, contract v2)

Profile `plexar-acp` = base + acp-app + this bundle, plus `profiles/plexar-acp.patch.yml`. Create or refresh all four profiles with `powershell -File packages/bundle/plexar/profiles/install.ps1`. Contract: `docs/plexar/07-studio-api-contract.md`. Client Studio vendors: `studio/plexar_harness_client.py` (start, stop, list, resume, prompt, cancel, close, model, effort, approvals). After every upstream merge run `python packages/bundle/plexar/studio/check_api_drift.py`; exit 1 means the wire moved.

<a id="browser-routes"></a>
## Browser routes

With `delegate` on (the default), the browser agent picks the route per `browse` call: see "The browser agent" below. The order here is the `delegate: false` behaviour.

The `plexar-browser-playwright` row loads `src/browser-bridge`, which serves the Playwright browser tools through one of three routes, chosen per Session in this order: (1) the person's own Chrome or Edge, through the Plexar Browser Bridge extension (`apps/plexar-browser-extension`; Settings > Features `useMyChrome`); (2) the in-app browser, a native pane inside the Plexar desktop app's window (`inAppBrowser`); (3) a browser window of the agent's own. The model sees the same tools on every route. Both switches on means automatic: the extension first, then the pane. `useMyChrome` off leaves the in-app pane (desktop app only); `inAppBrowser` off leaves today's behaviour.

Config: `connectTimeoutMs` (default 20000; the Plexar row sets 60000 so a person has time to read the approval page and pick a tab) is how long the process's first Session waits for the extension to connect; `extensionIds` (default: the Chrome Web Store id `gnjeciecdiicngbfdancnklpnnmcekll`, then the load-unpacked development id `cnfgenfphpnhddlefhminclbbjdgkbbd`; each 32 letters a-p) lists the extensions in preference order: the first one installed is the one whose connect page is opened and whose `chrome-extension://` origin alone may use the relay's `/extension` path; `inAppTimeoutMs` (default 15000) is how long a Session waits for the desktop app to bring an in-app pane up; `headless` (from `PLEXAR_BROWSER_HEADLESS=1`), `chromePath`, and `toolCallTimeoutMs` are optional.

Per Session, while the Settings > Features switch `useMyChrome` is on, the plugin first checks every Chrome and Edge profile under the standard user-data directories for a `Preferences` or `Secure Preferences` file listing one of `extensionIds` under `extensions.settings` (store and load-unpacked installs). Not installed: it opens nothing, does not wait, and launches its own window. Installed: the process shares one relay on 127.0.0.1. The first Session starts it, opens the connect page once, and the extension shows the process as one colored tab group titled after the working directory. Every Session then attaches through its own relay client with its own random token, sees only the tabs it opened (the first connected Session also gets the connect page's tab and tabs the person drags into the group), and closes those tabs when it ends. When the process exits, is killed, or unloads the plugin, the extension closes every tab the agent opened and ungroups the person's own. If the extension disconnects, the next Session opens a new connect page. A miss (not installed, no browser found, or no connection in time) launches the agent's own window, logs one install hint to the person per activation, and is final for the process, so later Sessions open no further connect pages. `plexar-harness -p` sets `PLEXAR_UNATTENDED=1`, which skips the person's browser entirely and runs the agent's own browser headless.

Upstream seams: `mountSessionMcp` in `@deepseek-ai/dsh-experimental-browser-use-runtime/mcp` accepts a per-Session `prepare` that picks the server arguments and a `close`, and `playwrightMcpLaunch` in `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp` builds launch or attach arguments. Both changes are listed in `CONTINUATION.md` under "Upstream lines we touch".

### Route 2: the in-app browser

Offered only when the Session is attended (not `plexar-harness -p`), the Features switch `inAppBrowser` is on, the extension route did not attach, and the Host runs under the desktop app, which sets `PLEXAR_INAPP_BROWSER_CDP` to `http://127.0.0.1:<port>` (Windows only; any other value is ignored). The Host writes `plexar shell: {"op":"browser.ensure","session":"<id>"}` on its stdout, where `<id>` is the Session id when the agent exposes one, else a random UUID. It then polls `<endpoint>/json/list` every 250 ms until it lists a page, and attaches Playwright to that endpoint. If no page appears within `inAppTimeoutMs` it writes `browser.release` and launches the agent's own window. When the Session ends the Host writes `browser.release` once, and the app closes the pane unless the person adopted it into a Browser tab. A pane attached this way logs no extension install hint.

Limits, stated plainly: the agent cannot open a new tab itself on this route (WebView2 has no `Target.createTarget`); every Session's agent sees every in-app pane (one shared profile, no per-Session scoping, unlike the extension relay); the pane's CDP port is loopback only but unauthenticated, so any local process of the same user can attach while a pane is open; Windows only. The app side is described in `apps/plexar-desktop/README.md`. The route has unit tests for the endpoint check, the attach handshake and the route order; it has not been exercised against a live desktop window by an automated test.

### The browser agent

Browser tools are held by one dedicated agent, not by every agent. The top-level Session agent has a `browse` tool (a second `tool-subagent` row, `plexar-browse`, in `cordis.patch.yml`): "Hand a browsing goal to the browser agent." It starts a child with its own persona and `agentRole: browser`, and only that child gets the `mcp__playwright-mcp__*` tools. The top-level agent and children spawned through `subagent` or `subagent_fork` get none, and no browser process, relay session or `browser.ensure` line is started for them. The browser agent holds only its browser tools (`toolFilter: { allow: [] }` hides everything inherited), so it cannot spawn agents and has no `browse` tool (`maxDepth: 1`). `browse` stays visible under `toolProfile: 'lean'`.

`browse` is one-shot: each call starts a fresh browser agent. The page survives between calls because the in-app pane is keyed by the top-level Session's id and released when that Session's agent is disposed.

Which browser: `browse` takes an optional `browser` argument, `in_app` (default) or `my_chrome`. The default goes to the in-app pane, else a launched browser, and never contacts the extension relay. `my_chrome` uses the extension only when the Features switch "Use my Chrome when I ask" (`useMyChrome`) is on and the extension attaches; otherwise the call fails with a message and there is no fallback. This replaces the route order in "Browser routes" above, which still describes `delegate: false`.

Config `delegate: boolean` on the `plexar-browser-playwright` row, default `true`. `false` restores the old behaviour exactly: every agent gets the browser tools, the old route order applies, and `browse` is denied for every agent, so the `plexar-browse` row can stay mounted.

Page snapshots go to `<os tmp>/plexar-playwright-mcp/<Session id>`, never the workspace, and are not cleaned up. In `feature-toggles`, `useMyChrome` and `inAppBrowser` are always known ids, and an unknown `off` id is logged, not fatal.

Limits: the mark is an agent option, not a tool filter by name, because the filter rejects names it does not know and the browser tools are registered per agent. Covered by `tests/browser-agent.spec.ts` with fakes. Live: see "Live smoke" in `CONTINUATION.md`; the agent acting inside the pane over CDP was not verified.

### The Browser tab

The bundle's own `cordis.patch.yml` carries a row `ui-sidebar-browser` with `disabled: false`, applied on every launch below the user's own patch. `web-app` leaves that tab off except for the `desktop` profile, and `profiles/plexar-web.patch.yml` is copied only on a profile's first install, so existing `plexar-web` profiles had no Browser tab. The profile patch keeps its two lines.

The Web UI saves the default model into the `plexar-web` profile patch, which updates keep. On every launch, `cli/setup.mjs` resets a saved `plexar` default model that the bundle's model table no longer lists to the table's first model, so a model the rig retires cannot strand updated installs on a 404.

<a id="skills"></a>
## Skills

`skills/<name>/SKILL.md` bundles mount through the `skill-filesystem` `customSkillDirs` row. The ten `orch-*` skills are ported from Claude Code with a harness tool map on top; build new ones here.

<a id="document-tools"></a>
## Document tools

`cordis.patch.yml`'s `plexar-document-tools` row mounts `python/tools`' `plexar_tools` MCP server (`python -m plexar_tools.harness_mcp`, chat-DEC-397) over stdio, giving the model `mcp__plexar-doc__*` read/find/query/convert/extract/create tools that take a file `path` (resolved inside the folder the harness process started in, which refuses anything outside it; `plexar-workspace-fence` also asks before any `path` or `sources` value outside the session workspace) instead of inline bytes. `PLEXAR_PYTHON` overrides the interpreter; `failOnStartupError: false` means a machine without a usable Python 3.12+ still starts Harness, just without these six tools. See [python/tools/README.md](../../../python/tools/README.md).

<a id="effort"></a>
## Effort

Qwen declares `off` and `high`, sent as vLLM's `enable_thinking` via `thinkingFormat: qwen-chat-template`.

<a id="model-experience"></a>
## Model Experience

### Lean tool profile

#### What the model sees

Under `toolProfile: 'lean'` — the bundle row's default, overridable with `PLEXAR_TOOL_PROFILE=full` — the subagent, workflow, goal and job tools are absent from the tool list the request carries, so the model cannot call them and is never told they exist; `browse` stays visible. When a call fails argument validation, `repairHints` appends that tool's parameter schema to the error result, truncated to `schemaHintMaxChars`, so the model reads the schema it violated instead of a bare rejection.

#### Token effect

Lean removes those tool schemas from every request for the life of the process; a repair hint adds at most `schemaHintMaxChars` characters, and only to the one tool result that failed validation.

#### KV Cache effect

The tool list is fixed when the process loads, so the cached prefix is stable for every turn of every session. Changing `PLEXAR_TOOL_PROFILE` or `leanDeny` changes the schema list and invalidates the prefix on the next launch.

### Workspace fence denials

#### What the model sees

A file tool whose `path` falls outside the session workspace and the `extraRoots` grant comes back denied, in every permission mode, with the refused path named in the result; shell tools are not fenced. `outside: ask` raises an approval prompt instead, which a headless caller has nobody to answer, so the model reads the same denial. The fence registers no prompt text: the model learns the boundary only from a result it already received.

#### Token effect

One short denial result per refused call, and nothing at all when every path stays inside the workspace.

#### KV Cache effect

None of this reaches the prefix — denials are tool results in the turn's tail, so the cached prefix is unchanged.

### The `browse` tool and the browser agent

#### What the model sees

The top-level agent holds one `browse` tool described as handing a browsing goal to the browser agent; the `mcp__playwright-mcp__*` Playwright tools never appear in its list. Only the delegated child, which carries `agentRole: browser`, sees those tools, and it sees no `browse` and no other inherited tool. Every route — the viewer's own Chrome through the extension, the desktop app's in-app pane, or a browser the agent launches — presents the same tool names, so the route never reaches the model.

#### Token effect

One tool schema in the top-level request. The browser tools' schemas and page snapshots are charged to the browser agent's own context, not the caller's, and each `browse` call starts a fresh one.

#### KV Cache effect

`browse` is present or absent for the process, not per turn, so the top-level prefix is stable. The browser agent starts from a fresh prefix on every call by design.

### Document tools over MCP

#### What the model sees

Six `mcp__plexar-doc__*` tools (read, find, query, convert, extract, create) that take a file `path` rather than inline bytes, served by the `plexar_tools` Python MCP server over stdio. A machine with no usable Python 3.12+ starts Harness without them (`failOnStartupError: false`), and the model's tool list is then six tools shorter with no other symptom.

#### Token effect

Six tool schemas per request when the server starts, none when it does not. Results carry extracted text bounded by the server's own per-tool ceiling, never whole files.

#### KV Cache effect

Whether the server started is decided once at launch, so the prefix is stable per process — but the same profile on a machine without Python produces a different prefix, and no cache is shared between the two.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These are current constraints of the bundle and the host it runs on, measured where dated. Ordinary cleanup lives in `CONTINUATION.md`.

- **Node ≥ 22.19 or 24.** The CLI entry guards on `import.meta.main`; older Node exits 0 silently with no output. This box runs 24.19.
- **Source mode needs the repo tsconfig.** `pnpm dsh` resolves `@deepseek-ai/*` to `src/` through tsconfig paths. Running from another cwd (your real workspace) requires `TSX_TSCONFIG_PATH=C:/Code/Personal/plexar-harness/tsconfig.json` and the absolute loader: `node --import file:///C:/Code/Personal/plexar-harness/node_modules/tsx/dist/esm/index.mjs C:/Code/Personal/plexar-harness/apps/cli/src/bin.ts --profile plexar "<task>"`.
- **`typert-loader` warns "1 entry did not activate"** in source mode because `lib/typert.host.js` is unbuilt. Harmless for headless runs; goes away with a built `lib/`.
- **Rig key.** Off-loopback the rig requires a bearer. `PLEXAR_HARNESS_KEY` holds rig key `key_1531037422da5b5b`, label "lenboord@gmail.com (harness 2)", scope guest, models `*`, visible in the plexar-llm console key table. Stored in Len's Windows USER env; new shells pick it up, existing ones need a restart. Rotated 2026-12-09 after the previous secret was printed in terminal output. This key superseded the earlier shared key `key_9dfcca42cccd49db` ("Plexar Harness"), whose paused-or-revoked state on the rig is recorded in `CONTINUATION.md` and has not been re-verified here.
- **Rotating the rig key.** `POST https://llm.plexar.tech/api/keys/self/rotate` with the current key as the bearer returns the replacement secret once, as top-level `plaintext`, and needs no owner access. Write it to the USER env var and read the stored value back from a fresh process before trusting it: rotation revokes the old secret immediately, so a failed write with the plaintext still only in a shell variable locks you out. Verify with both endpoints: `/api/me` answers HTTP 200 even for a dead key and reports the real verdict as `authenticated` in the body, while a 401 from `/v1/models` does not mean dead at all. A delegating credential -- one that acts for a user, such as `plexar-chat`'s -- is refused on every `/v1/*` path by design unless it names whom the request is for (`X-Plexar-On-Behalf-Of`), so `curl` always sees 401 for one. A key is dead only when `/api/me` reports `authenticated: false`.
- **The keyring outranks this env var, except on the ACP path.** `resolveKey` in `cli/credentials.mjs` and `resolve_startup_key` in `apps/plexar-desktop/src-tauri/src/main.rs` both read the keyring ("Plexar Harness" / "default") first and fall back to `PLEXAR_HARNESS_KEY` only when the store is empty, so a signed-in terminal client or desktop app is unaffected by an env-var rotation. `launchKey` in `cli/acp-launch.mjs` does **not** consult the keyring: the Studio/ACP launch reads `PLEXAR_HARNESS_KEY` out of its inherited environment and nothing else.
- **A rotation does not reach already-running processes.** Environment blocks are fixed at spawn, so a Studio (or any other) process started before a rotation still hands its children the old secret, and ACP sessions it launches then fail preflight with `key_rejected`. Restart the spawning process after rotating; the terminal client and desktop app need no restart because they resolve the keyring first.
- **WireGuard.** The work VPN hijacks `192.168.2.0/24`; if the rig times out, drop the tunnel.
- **No Features switch.** Settings > Features turns plugins off by package, and every stdio MCP server in the bundle is the same package (`@deepseek-ai/dsh-mcp-client`), so a switch for these tools would also turn off every other MCP server. To turn off only the document tools, add `- id: plexar-document-tools` with `disabled: true` to the profile's `cordis.patch.yml`. A per-row switch needs the Features catalog to toggle by row id.
- **Python is required.** Until the Windows installer bundles its own Python, the tools need Python 3.12+ on PATH or at `PLEXAR_PYTHON`.
- **One folder per host.** The allowed folder (`PLEXAR_TOOLS_ROOT`) is the host process's working folder when it starts. The CLI starts one host per folder, so this matches the session. In the Web UI and desktop app, one host serves every session, so sessions opened in other folders still resolve paths against the host's starting folder.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
