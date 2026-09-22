# 07 — Studio API contract (v1)

The pinned wire between Plexar Studio (`C:\Code\Personal\claude-cockpit`) and the Plexar Harness.
Everything here was observed on a live turn against the rig on 2026-09-22, not inferred.

Wire fingerprint: `dce1b9b80504dadf`

The fingerprint is a hash of every upstream protocol type below. `check_api_drift.py` recomputes it.
If it moves, the upstream wire changed: re-read the types, update this doc and the client, then re-pin.

## Files

| File | Role |
|---|---|
| `packages/bundle/plexar/studio/plexar_harness_client.py` | Reference client. Stdlib only. Studio vendors it as-is. |
| `packages/bundle/plexar/studio/check_api_drift.py` | Drift gate. Exit 0 in sync, 1 on drift. |
| `packages/sdk/protocol/src/types.ts` | Upstream source of truth for every shape below. |
| `packages/sdk/server/src/server.ts` | Upstream dispatcher. |
| `docs/plexar/01-surfaces.md` | Full surface inventory this contract narrows. |

## Process model

- **One runtime process hosts many sessions.** Studio starts one per workspace, not one per chat.
- **Launch:** `node --import <tsx loader> apps/cli/src/bin.ts --profile plexar-sdk`, with `cwd` set to the workspace and `TSX_TSCONFIG_PATH` pointing at the harness `tsconfig.json`. The client's `command()` builds this.
- **Profile `plexar-sdk`** = `@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-sdk-app` + `@plexar/dsh-plexar`. It lives in `%USERPROFILE%\.dsh\profiles\plexar-sdk`.
- **Env:** `PLEXAR_HARNESS_KEY` is required. `PLEXAR_RIG_URL` and `PLEXAR_MODEL` are optional overrides.
- **Framing:** newline-delimited JSON-RPC 2.0. Stdout carries only frames. Stderr carries diagnostics and is never parsed.
- **Shutdown:** send `shutdown`, then close stdin. Stdin EOF alone is also a bounded, successful shutdown.

## Requests (Studio → harness)

| Method | Params | Result | Notes |
|---|---|---|---|
| `initialize` | `cwd`, `provider`, `model`, optional `reasoningEffort`, `maxTokens` | `serverInfo { name, version }` | Must complete before any prompt. Use `provider: "plexar"`, `model: "qwen3.8-27b"`. |
| `session/prompt` | `sessionId`, `contentBlocks[]` | `messageId` | Returns on enqueue, not on completion. An unknown `sessionId` creates the session. |
| `shutdown` | none | `{}` | Idempotent. Disposes every session in the process. |

Content blocks are upstream `ContentBlock` values (`{type:"text", text}`) or inline images `{type:"image", data, mimeType}` with PNG, JPEG, WebP or GIF.

## Notifications (harness → Studio)

| Method | Payload | Meaning |
|---|---|---|
| `session.status` | `sessionId`, `status` = `running` or `idle` | Turn lifecycle. A turn is done at `running` → `idle`. |
| `session.event` | `sessionId`, `event` | One durable session-log event, as it is recorded. |
| `subagent.started` | `parentSessionId`, `childSessionId` | An in-process child session began. |
| `subagent.finished` | `provider`, `agentId`, `parentSessionId`, `childSessionId`, `status` (`ok`/`error`), `stopReason`, `lastAssistantMessage?` | Local child finished. |

**Every notification is process-wide.** Studio must filter by `sessionId`; the client's `run_turn` does.

### `session.event` types seen on one turn

`turn/start`, `step/start`, `system/message`, `user/message`, `request/header`, `request/context`,
`agent/inbox/spliced`, `approval/policy`, `permission/preset`, `sandbox/mode`, `session/title`,
`assistant/message`, `step/end`, `turn/end`. Tool-using turns add `tool/call` and `tool/result`.

Every event is `{ type, seq, time, data }`. The ones Studio renders:

| Event | Where the payload is |
|---|---|
| `assistant/message` | `data.message.content[]` — blocks of `type` `reasoning` (the model's thinking) and `text` (the answer). `data.usage` has `inputTokens`, `outputTokens`, `totalTokens`. `data.message.source` names provider and model. |
| `turn/end` | `data.reason.kind` — `completed` is success. Anything else is a failed or aborted turn. |
| `tool/call`, `tool/result` | Tool name, arguments and output for the tool cards. |

**Success is `turn/end` with reason `completed`.** A status flip to `idle` only says the turn stopped.

## Measured on the live turn

| Measure | Value |
|---|---|
| Notifications for a one-line reply | 18 |
| Input tokens, first turn | 7,751 |
| Output tokens | 40 |
| Answer | `PLEXAR_OK`, reason `completed` |

## What Studio must build

1. **A third session kind, `plexar-harness`,** beside `claude-code` and `codex`. It is not a PTY: no ConPTY, no replay polling, no transcript scraping.
2. **One runtime per workspace,** kept alive across chats; Studio's existing port-holder and hung-sidecar lessons apply to this child process too.
3. **Session scoping** by `sessionId`, because notifications are process-wide.
4. **Event rendering** from `session.event`: reasoning, answer text, tool cards, usage.
5. **Its own session list.** The SDK has no list, resume or close call; sessions live until the process exits.

## Cannot / does not (v1)

- **No approval channel.** Nothing on this wire asks Studio to approve a tool call. Prompts that need approval are decided by the profile's sandbox policy. This is gap G3 in `docs/plexar/06-plexar-integration-and-gaps.md`.
- **No cancel.** There is no per-prompt cancel or per-session close; `shutdown` stops everything.
- **No resume across restarts.** A new process starts with no live sessions.
- **No streaming tokens.** Text arrives per committed message, not per token.

## Keeping it current

1. After every `git merge upstream/master`, run `python packages/bundle/plexar/studio/check_api_drift.py`.
2. On drift, the output names what moved: a request, a notification, or the fingerprint.
3. Update the client and this doc together, bump `CONTRACT_VERSION` if Studio must change, and re-pin with `--print-fingerprint`.
4. Re-run the live smoke: `python packages/bundle/plexar/studio/plexar_harness_client.py <workspace>`.

## Plexar notes

- The rig route is set in the bundle, so Studio never sends a key or URL over this wire.
- Studio needs no Node knowledge beyond the launch command; the client owns framing.
- If Studio later needs resume or approvals over the wire, ACP (`docs/plexar/01-surfaces.md` section 4) has them; that would be contract v2.
