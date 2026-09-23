# 07 — Studio API contract (v2)

The pinned wire between Plexar Studio (`C:\Code\Personal\plexar-studio`) and the Plexar Harness.
Every behavior below was observed against the live rig on 2026-09-22.

Wire fingerprint: `6531d90f466fa00c`

The fingerprint hashes the upstream ACP surface: its request handlers, config option ids, permission
option ids and the pinned `@agentclientprotocol/sdk` version. `check_api_drift.py` recomputes it. If it
moves, the upstream wire changed: re-read `packages/acp/acp/src`, update this doc and the client, then re-pin.

**v2 replaces v1.** v1 spoke the SDK JSON-RPC surface, which cannot list, resume, cancel or close a session.
v2 speaks ACP to the `plexar-acp` profile, which can, so Studio houses harness sessions the way it houses
Claude Code and Codex sessions.

## Files

| File | Role |
|---|---|
| `packages/bundle/plexar/studio/plexar_harness_client.py` | The client Studio vendors. Stdlib only. `HarnessRuntime` is the whole API. |
| `packages/bundle/plexar/studio/check_api_drift.py` | Drift gate. Exit 0 in sync, 1 on drift. |
| `packages/bundle/plexar/profiles/install.ps1` | Creates or refreshes all four Plexar profiles. |
| `packages/bundle/plexar/profiles/plexar-acp.patch.yml` | Points the `acp` row at the `plexar` route. |
| `packages/acp/acp/src/index.ts` | Upstream ACP server: the source of truth. |
| `packages/acp/acp/README.md` | Upstream ACP reference. |

## Process model

- **One runtime per workspace.** `HarnessRuntime(workspace).start()` spawns `plexar-acp` with `cwd` = the workspace.
- **Sessions outlive the runtime.** `stop()` ends the process; every session stays on disk and a later runtime resumes it.
- **Env:** `PLEXAR_HARNESS_KEY` is required. `PLEXAR_MODEL`, `PLEXAR_RIG_URL` and `DSH_PERMISSION_MODE` are optional.
- **Framing:** newline-delimited JSON-RPC 2.0 on stdio. Stdout is frames only; stderr is diagnostics.
- **Storage:** `%USERPROFILE%\.dsh\sessions\<encoded cwd>\<sessionId>\session.v4.jsonl.zstd`, an append-only compressed log.

## Studio lifecycle ↔ client ↔ wire

| Studio action | Client call | Wire |
|---|---|---|
| Start harness for a workspace | `start()` | spawn, then `initialize` (protocol version 1) |
| New chat | `new_session()` | `session/new` → `sessionId`, `configOptions` |
| Session list | `list_sessions()` | `session/list`, newest first, filtered to the workspace, paged by `cursor` |
| Reopen a chat | `resume_session(id)` | `session/resume` → `configOptions`; history restored, not replayed |
| Send a message | `prompt(id, text)` or `prompt_async(...)` | `session/prompt` → `stopReason` |
| Stop generating | `cancel(id)` | `session/cancel` notification; the prompt returns `cancelled` |
| Pick model | `set_model(id, model)` | `session/set_config_option` with `configId` `model` |
| Pick effort | `set_effort(id, "off"\|"high")` | `session/set_config_option` with `configId` `reasoning_effort` |
| Close a chat | `close_session(id)` | `session/close`; it stays resumable |
| Tool approval | `on_permission` callback | agent → client `session/request_permission`; answer `allow-once` or `reject-once` |
| Stop harness | `stop()` | close stdin; bounded shutdown flushes every session |

### Streamed output

`session/update` notifications arrive for every session in the runtime; filter by `session_id`.
`Update.kind` is the ACP `sessionUpdate` value. Kinds, with whether a live run has shown them:

| Kind | Carries |
|---|---|
| `agent_message_chunk` | Answer text, `content.text`. `text_of()` joins them. Observed. |
| `agent_thought_chunk` | Reasoning text, `content.text`, keyed by `messageId`. Observed at effort `high` (2026-09-22). |
| `tool_call`, `tool_call_update` | Tool name, arguments, status and output for tool cards. Observed. |
| `usage_update` | Context usage. Observed. |
| `config_option_update` | Model or effort changed. Documented upstream; not yet observed. |

## Measured on 2026-09-22

| Scenario | Result |
|---|---|
| New session, effort off, one-line prompt | `end_turn`, answer `PLEXAR_OK` |
| Close, stop, new runtime, list | Stopped session listed |
| Resume, ask about the earlier turn | Answer `ZEBRA-42`: memory survived the restart |
| Long prompt, cancel after 6 seconds | `stopReason` `cancelled` |
| Skills catalog | All seven `orch-*` skills in `packages/bundle/plexar/skills/` visible to the model |
| `DSH_PERMISSION_MODE=read-only`, ask for a file write | One approval prompt; answered `allow-once`; file written |

## Approvals

Approval prompts reach Studio only when the sandbox needs to escalate. Under the default
`workspace-write`, in-workspace edits and commands run without asking, and a `git push --dry-run`
ran unprompted in testing. Under `read-only` every write asks. Studio chooses the mode per runtime
through `DSH_PERMISSION_MODE`. The client's default answer is `reject-once`, so a Studio that has not
wired a prompt fails closed.

## What Studio must build

1. **A third session kind, `plexar-harness`,** beside `claude-code` and `codex`. It is not a PTY.
2. **One `HarnessRuntime` per open workspace,** started on first use and stopped on workspace close.
3. **The session list from `list_sessions()`,** merged with Studio's own labels (see below).
4. **Rendering from `session/update`:** thought, answer, tool cards, usage.
5. **An approval dialog** behind `on_permission`, plus a mode picker for `DSH_PERMISSION_MODE`.
6. **Model and effort pickers** fed from each session's `configOptions`.

## Cannot / does not (v2)

- **No titles or rename on this wire.** List rows carry only `sessionId` and `cwd`. The harness stores titles in the session log, but ACP exposes none. Studio keeps its own label per `sessionId` until a Plexar plugin adds it.
- **Live sessions are not listed.** `session/list` returns persisted, inactive sessions. Studio already knows which sessions its runtime has open.
- **No delete, fork, or load.** Upstream rejects them.
- **One prompt in flight per session.** Queue in Studio, or cancel first.
- **Slash commands ride `session/prompt`.** A prompt that is exactly one text block starting with `/` and naming a registered harness command (`/permission`, `/compact`, `/goal`, `/feedback`, `/rename <title>`, ...) runs that command instead of a model turn. The result arrives as one `agent_message_chunk` and the prompt returns `end_turn`. Unregistered `/...` text goes to the model unchanged. Plexar change to `packages/acp/acp/src/session.ts` (`runCommand`), 2026-09-23.
- **Permissions are per session.** `/permission` lists presets; `/permission read-only|workspace-write|danger-full-access` switches the current session in place, recorded in its log. `DSH_PERMISSION_MODE` only sets the default for new sessions.

## Keeping it current

1. After every `git merge upstream/master`, run `python packages/bundle/plexar/studio/check_api_drift.py`.
2. On drift the output names what moved: a handler, a config option, a permission id, the ACP SDK version, or the fingerprint.
3. Update the client and this doc together, bump `CONTRACT_VERSION` if Studio must change, re-pin with `--print-fingerprint`.
4. Re-run the smoke: `python packages/bundle/plexar/studio/plexar_harness_client.py <workspace>`.

## Plexar notes

- The rig route, key and model come from the bundle and profile; Studio never sends credentials over this wire.
- Effort levels `off` and `high` map to vLLM's Qwen `enable_thinking` switch through `thinkingFormat: qwen-chat-template`.
- The orch skills ship in `packages/bundle/plexar/skills/`; new in-house skills go there as `<name>/SKILL.md`.
