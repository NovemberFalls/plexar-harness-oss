---
name: orch-code-anth-mega
description: "Plexar orchestration skill /orch-code-anth-mega: v5.0 director tier (recursive opus-low sub-orchestration)"
user-invocable: true
metadata:
  source: "~/.claude/commands/orch-code-anth-mega.md"
  source_sha256: "29a1f6cfad6a52dd3886a34ff1f677c0607d5b346e3ab5df3e021f9353074591"
  ported: "2026-09-22"
---

> **Running in Plexar Harness.** This skill was written for Claude Code; read its tool names through this map.
> - `Agent` tool → the harness `subagent` tool (in-process child agent; `wait_agent` / `list_agents` to collect results).
> - Lane aliases `haiku` / `sonnet` / `opus` → there is one rig model (`qwen3.8-27b`); express a lane as effort instead: MUNDANE → `off`, WORKHORSE and CRITICAL → `high`.
> - `Bash` / `PowerShell` → `bash` / `pwsh`; `Read` / `Write` / `Edit` → `read` / `write` / `edit`.
> - `plexar_agents` (ledger, cards) is Python in `C:\Code\Personal\plexar-framework`; call it through `pwsh`/`bash` with that folder on `PYTHONPATH`.
> - Anything this skill names that the harness lacks (e.g. `ToolSearch`, `Monitor`) is unavailable here; do that step by hand or skip it and say so.

# /orch-code-anth-mega — v5.0 director tier (recursive opus-low sub-orchestration)

> ### §10 FIRES AT FIVE POINTS IN THE FLOW BELOW — NOT AT THE END WHERE IT IS WRITTEN
>
> `run_start` at **inventory** · `plan` at **plan freeze** · `dispatch` at **every spawn AND
> every SOLO node** · `outcome` when **each report lands** · `run` at **landing**.
>
> §10 is mandatory and it is the last section in this file purely for readability. **A run
> that reaches the inventory and writes nothing has already lost data that cannot be
> recovered afterwards** — the 2026-09-21 PDF-builder run did exactly that, because §1 said
> nothing about logging and §10 sat 420 lines later. **Read §10 before acting on §1.**


STATUS: **PROPOSED — experimental, NOT LIVE, unbenched.** This adds a *director tier*
above the v5.0 coding orchestrator: an opus/low **director** that partitions a large,
multi-domain task and spawns one opus/low **sub-orchestrator per partition** — each of
which runs the full `/orch-code-anth` loop on its slice — then integrates and runs a
single final whole-repo gate. It is Vera's role (cross-team/multi-domain director)
expressed as a coding skill rather than a persona.

Do NOT route production traffic here. Default to `/orch-code-anth`. Reach for mega only
when the conditions in §0 actually hold.

## Feasibility (probed 2026-07-26)

The v5.0 invariant "only top-level sessions hold the `Agent` tool; workers never fan out"
is a **design convention, not a harness limit.** Direct probe: a spawned subagent
(tools: `*`) successfully spawned a sub-subagent that returned — nested spawn works to at
least the depth mega needs (director → sub-orchestrator → worker = 3 tiers). So the
mechanism is real; the open question is whether it PAYS (see §5) and whether gate/writer
discipline survives the extra tier (see §3–§4). That is what the one trial must answer.

## §0 · When mega applies (all must hold — else use /orch-code-anth)

1. **Genuinely partitionable.** The task decomposes into ≥2 sub-mandates with **disjoint
   file/domain ownership** — no two partitions write the same file. If ownership can't be
   made disjoint, mega does not apply; the collision would just move up a tier.
2. **Big enough to matter.** The combined task exceeds what one orchestrator handles well
   — either it blows a single orchestrator's context/read budget, OR wall-clock is the
   binding constraint and the partitions can run in parallel. A task a single
   `/orch-code-anth` run handles comfortably must NOT go to mega (cost, §5).
3. **Shared surface is small and separable.** Cross-partition surfaces (a shared contract,
   schema, lockfile, generated client) are the PARTITION BOUNDARY — they are done ONCE at
   the director tier as a serialized pre-step, never duplicated inside sub-orchestrators.

Print: `MEGA-GATE: <APPLIES p=<partitions> | DECLINE reason=<...>>`. DECLINE routes to
plain `/orch-code-anth`.

## §1 · Director tier (opus/low)
**→ FIRST, before anything below: write the `run_start` row (§10).**


The director does NOT implement. It:

1. **Reads + partitions.** Builds the top-level CDG, then cuts it into P partitions with
   disjoint write-ownership. Any node touching a cross-partition shared surface is pulled
   OUT of every partition and handled as a director-tier pre-step (§2).
2. **Serialized shared pre-step.** The director (or a single sub-orchestrator, run FIRST
   and integrated before the others start) lands the shared contract/schema. This is the
   pinned core — exactly the v5.0 CRITICAL/GENERATIVE-core rule, lifted one tier up. No
   parallel partition may depend on an unlanded shared surface.
3. **Fans out.** Spawns one sub-orchestrator per partition:
   `Agent({ subagent_type: "<v5.0 orchestrator>", model: "opus"|low, isolation: "worktree", prompt: "<partition brief + its file-ownership manifest + acceptance gate>" })`.
   Each sub-orchestrator runs `/orch-code-anth` in its OWN git worktree so parallel
   writers cannot collide at the filesystem.
4. **Integrates + final-gates.** Merges accepted worktrees onto one integration branch and
   runs the SINGLE final whole-repo gate. Sub-gates are necessary, not sufficient.

## §2 · One-writer-per-file — now a CROSS-TIER invariant

v5.0's "one writer per file per batch" must hold across the WHOLE tree, not just within
one orchestrator. Enforcement:

- Partitions have **disjoint file-ownership manifests**, assigned by the director.
- Each sub-orchestrator runs in an **isolated worktree** (`isolation: "worktree"`) — the
  isolation primitive, so a mistaken cross-partition write collides at integration
  (explicit, attributable) rather than silently corrupting a shared tree.
- A sub-orchestrator that needs a file outside its manifest STOPS and reports a scope
  exception UP to the director — it never reaches into another partition. Same rule v5.0
  workers already follow, one tier higher.

## §3 · Gates — per tier, single final authority

- **Node/tier gates:** each sub-orchestrator runs its own, inside its worktree (v5.0 §4.7,
  unchanged).
- **Final gate:** the DIRECTOR runs the whole-repo gate once, after integration. A green
  sub-gate proves a partition self-consistent; only the director's final gate proves the
  integrated repo. The gate is an exit code, not the sum of sub-reports.

## §4 · The apply-tier is orthogonal (unchanged)

Mega changes WHO orchestrates, not HOW work lands. Inside each partition the
sub-orchestrator still does the full v5.0 split: DIFFABLE → compute verbatim
SEARCH/REPLACE → deterministic apply; GENERATIVE → implement; residue → escalate. The
§4.9a fleet-reuse case composes naturally: the director can compute one diff and hand the
same block set to every partition/target.

## §5 · Cost — the reason this is not the default

Every tier multiplies spend. Director context + P sub-orchestrator contexts + their
workers is strictly MORE total tokens than one `/orch-code-anth` run. Mega only wins when
**wall-clock is the constraint and the partitions are truly parallel** — the P
sub-orchestrators run concurrently, so wall-time ≈ the slowest partition, not the sum.
If the partitions aren't parallelizable, or the task fits one orchestrator, mega spends
more for no wall-clock gain. Always print the cost/latency trade in the MEGA-GATE line.

## §6 · Destructive interlock + §7 reconcile + §8 hygiene

- Destructive interlock (v5.0 §6) holds at EVERY tier: a computed diff touching
  auth/money/concurrency/migrations is presented as a plan with rollback, never
  auto-applied without human approval — whether the director or a sub-orchestrator
  computed it.
- **Avoid towering commits (v5.0 §7):** each partition's sub-orchestrator commits along
  its own node boundaries (`[UNREVIEWED][<partition>/<node>][<CLASS>]`); the director does
  NOT collapse P partitions into one mega-commit. Attribution stays per-node across tiers.
- Reconcile: the director's matrix rolls up each partition's routing table + the final
  integrated gate. §8 hygiene unchanged (commit only with human approval).

## §10 · The dispatch log (MANDATORY — this is training data, not telemetry)

**Block version — log it verbatim as `skill_version`:** `s10-v11-2026-09-21`

Bump that string whenever this block changes. `skill_version` is THIS block's version, not
the skill's title-line version — they are different facts and the first pilot conflated them
(logged `v5.0.1`, which describes the skill and says nothing about the schema that wrote the
row). Log the skill's own version separately as `skill_title_version` if you want both.

### Where things go

```
log      C:\Code\Personal\plexar-telemetry\runs\dispatch-<YYYY-MM-DD>.jsonl
cards    C:\Code\Personal\plexar-telemetry\artifacts\<run_id>\cards\<worker>.txt
```

**Use NATIVE WINDOWS PATHS for both.** If your shell is MSYS/Git bash, `/c/Code/...` will
*create a directory* and then any Windows-native tool cannot open it. The first pilot lost
three appends and its own gate script to exactly this.

**And the rule is broader than paths: MSYS rewrites ANY leading-slash ARGUMENT before a
native tool sees it, whether or not it is a path.** Second pilot run, same day:
`aws ssm get-parameter --name /hermes/stt/api-key` returned `ParameterNotFound` because bash
turned the parameter *name* into a Windows path, while the next check read the same parameter
fine from Python. **A check that fails this way is a malformed check, not a failing state** —
repair the check and record it as an `orchestrator_repairs` entry, never as a defect in the
thing being checked. Outside every product repo, and **not
the scratch dir** — scratch is wiped, and a log whose references point into it is a log whose
most valuable field is already gone.

### Cards are FILES, written BEFORE the spawn (this amends §4.5's mechanics)

Before each spawn, write **the full prompt as sent** — shared preamble plus card body — to
`artifacts\<run_id>\cards\<worker>.txt`. Log `brief_path` and `brief_sha256`; do **not** try
to inline the card into JSON.

This exists because `brief_text` is not honestly populatable: the orchestrator has no
programmatic handle on a prompt it already sent, `Agent` returns an id and an `output_file`,
and those transcript files are empty. The only route to verbatim would be retyping a 60-line
card into a JSON string per spawn — premium tokens duplicating text that exists, and exactly
the step a future orchestrator skips silently, producing the summary this schema forbids.
Writing the file first makes verbatim **free**, and the hash makes it checkable.

**HASH THE LF-NORMALISED CONTENT, AND WRITE THE FILE WITH LF.** Measured 2026-09-21 on a live
12-node SWARM: all three `brief_sha256` values failed to verify, 3 for 3 — the orchestrator
hashed the string it held (LF) while Windows wrote the file as CRLF, so
`sha256(string) != sha256(file)` by construction. The cards were byte-perfect; only the
verification was broken. **A hash that silently fails to verify is worse than no hash**,
because whoever joins on it gets zero matches and concludes the cards are wrong. Normalise CRLF to LF before hashing, and write with LF.

**A resumed worker is not a re-spawn.** If you unblock a worker in place (SendMessage,
keeping its context) it received only a delta, not a new card. Write the delta as
`<worker>-attempt<N>.txt`, open it with one line saying it is a delta and not a standalone
card, and set `retry_mode: "resume_delta"`. A fresh spawn with a new card is
`retry_mode: "respawn"`. **Both produce `attempts: 2` and they are completely different
inputs** — conflating them teaches a classifier that a card it never saw caused an outcome.

### Five event types

**`run_start`** — ONE row at INVENTORY, before planning. `run_id` · `skill` ·
`skill_version` · `cwd` · `task_summary`. Exists so an empty `runs\` directory is
unambiguous: no row means no run, rather than "possibly still planning". Costs nothing.

**`plan`** — ONE row at plan freeze: `path` (SOLO|SWARM) · `scale_gate_reason` ·
`node_count` · `lanes_planned` · `efforts_planned` · `edges` · `max_depth` ·
`interfaces_declared` · `interfaces_consumed` · `interfaces_absent_at_dispatch` ·
`diffable_sites` · `generative_sites` · `apply_tier_nodes` · `gate_script_sha256` ·
`preamble_sha256`.

**`dispatch`** — at each spawn, **and once per node on the SOLO path too** (see below):
`node_id` · `worker` · `phase` · `lane` · `effort` ·
`lane_reason` · `brief_path` · `brief_sha256` · `brief_author_model` · `files_owned` ·
`spec_sections` · `diffable` · `retry_mode` · `pred`.

**`outcome`** — when the report lands: `status`
(`DONE|BLOCKED|GATE_FAIL|LADDER_EXHAUSTED`) · `blocked_question` · `blocked_cause` ·
`attempts` · `escalated_to` · `files_touched` · `scope_violation` · **`node_check_cmd`** ·
**`node_check_exit`** · `wall_ms`.

**`run`** — ONE row at landing, `node_id: "RUN"`: **`status`**
(`COMPLETED|HALTED_FOR_DECISION|ABANDONED`) · `gate_exit` · `gate_failing_check` ·
`gate_evidence` · **`gate_verified_against_defect`** ·
**`interfaces_declared_uncalled_at_landing`** · `orchestrator_repairs` ·
`orchestrator_repair_notes` · `wall_ms`.

### `HALTED_FOR_DECISION` — a run that correctly refused to dispatch is still a run

The node statuses (`DONE|BLOCKED|GATE_FAIL|LADDER_EXHAUSTED`) describe work that was
dispatched. **A run that stops at the plan stage to put a decision to the human dispatched
nothing and is none of them** — so before v5 it was unrepresentable, and therefore unlogged.

That is not a gap, it is a **bias in one direction.** Those runs are exactly the cases where
the orchestrator judged the task not ready and asked first — the same judgement a
brief-quality classifier exists to make. **Train on data that excludes them and the model
never learns to recommend stopping, because it has never seen stopping rewarded.**

* `COMPLETED` — the gate ran and the run landed.
* `HALTED_FOR_DECISION` — stopped before dispatching to put a choice to the human. Write the
  `plan` row with whatever the assessment produced, and record the question in
  `gate_evidence`. **This is a legitimate and often correct outcome; log it as one.**
* `ABANDONED` — stopped for any other reason. Say why in `gate_evidence`.

Found 2026-09-21: an `/orch-code-anth` run assessed a PDF-builder request, proposed a design,
and stopped because the approach changed the data model. Best judgement in the transcript,
and it wrote zero rows.

### `gate_exit` is a RUN field. Nodes carry `node_check_exit`.

§4.7 mandates ONE gate script for the run, so a per-node `gate_exit` is **structurally null
forever** — the first pilot had it null on 6 of 7 outcome rows, which made the KPIs
uncomputable as specified and forced them to be read off `status`, which `kpi.md` forbids.

The per-node signal already exists: §4.5 requires every worker report
`CHECK: <command> -> <result>`. Log that command and its exit as `node_check_cmd` /
`node_check_exit`. The run's gate exit goes on the `run` row, where the evidence actually is.

### `gate_verified_against_defect` — three states, never two

**When a node exists because a specific defect escaped, run the gate once against the
REINTRODUCED defect before calling the run green.** A gate nobody has seen fail is an
untested instrument, and §4.7 stakes everything on the exit code meaning something. The first
pilot did this in two minutes and it is the only reason "the suite observes the bug it names"
is a measurement rather than a claim.

- `true` — defect reintroduced, gate failed, defect restored, suite green again.
- `false` — not attempted. This is a gap, and it should look like one.
- `"not-reproducible-in-harness"` — the defect genuinely cannot be reintroduced in a test
  (needs a real WebView, a sub-frame race, a stale cookie). **A binary field would silently
  convert "I could not verify this" into "I did not bother", which inverts its purpose.**

### `blocked_cause` — and it must cover guidance that MISLEADS, not only guidance that BREAKS

Every BLOCK gets one of:

- `brief` — the card was genuinely silent or wrong. **The only value a brief-quality
  classifier should train on as a positive.**
- `orchestrator-broken` — the orchestrator broke the node's target between batches. The
  worker was right to refuse.
- `orchestrator-misleading` — the guidance compiled, was accurate enough to act on, **and was
  still materially wrong.** The first pilot's own unblocking delta placed a call in a class
  whose dependency is null in production: it would have passed every test and been a no-op on
  the real device. **A card that compiles and misleads is the more dangerous of the two** and
  no test or gate will find it.

Without this field, every mid-run orchestrator repair depresses the exact number a
brief-quality classifier trains on, charging workers for the orchestrator's mistakes.

### `interfaces_*` — typed, and checked at BOTH ends

Each entry is `{kind, name, path}`, `kind` one of:
`function` · `method` · `channel` · `http_route` · `env_var` · `payload_shape` · `cli_flag` ·
`config_key`. The first pilot hit five kinds in one run, and because
`interfaces_absent_at_dispatch` is set arithmetic over free text, it came out `[]` **only
because the same spellings happened to be chosen at both ends.** Untyped, this field reports
success by luck.

Two checks, neither needing a model:

- **`interfaces_absent_at_dispatch`** (plan row) — consumed but not on disk and not produced
  by an earlier tier. A failure prediction from pure set arithmetic.
- **`interfaces_declared_uncalled_at_landing`** (run row) — one grep per declared interface
  after the batch. Catches **built-but-never-wired**: the first pilot had an interface in
  `interfaces_declared` AND `interfaces_consumed`, both ends built, and **zero call sites**,
  because no consumer's card mentioned it. Shipped, that ack's deadline would have expired on
  every SUCCESSFUL locked turn and reported failure on the exact case it was built to
  confirm. **Worse than omitting it**, and it survives green worker reports and a green gate.

**Consequent rule on §4.5:** an interface in `interfaces_declared` must appear in at least one
**consumer's** card, not only its producer's. A promise nobody was told to call is not wired.

### SOLO writes dispatch rows too, or its outcomes are untrainable

**On the SOLO path the orchestrator IS the worker, and it still writes one `dispatch` row per
node** — `worker: "self"`, `lane: "none"`, `lane_reason` recording why SOLO was chosen for
this node, and `brief_path` pointing at the intent written to a card file exactly as a spawn
would.

**`effort` IS THE EFFORT ALONE — never a model/effort pair.** On a `self`/`none` node there is
no worker model, and orchestrators have been filling `effort` with their OWN capability as
`"opus/low"`. That information is worth keeping, but writing it there destroys the field:
`"opus/low"` is not comparable to `"low"`, so those rows drop out of the one analysis `effort`
exists for. Write `effort: "low"` and put the orchestrator's own model in
**`orchestrator_model`**. Measured 2026-09-21: 5 rows were lost this way before the field was
split.

The second pilot run was SOLO and produced **three `outcome` rows and zero `dispatch` rows**.
That leaves outcomes with **no corresponding input**, which breaks the (input, outcome) pairing
this entire log exists to produce: an outcome nobody can attribute to a brief teaches a
classifier nothing. **A SOLO run that logs only outcomes has logged nothing trainable.**

### The field rules

- **`ts` IS ISO-8601 WITH A UTC OFFSET, ALWAYS** — `2026-09-21T11:01:45-04:00`, never a
  naive `2026-09-21T11:01:45`. Measured 2026-09-21: 40 of 91 rows carried no timezone at
  all, and because the host's own zone was changed from `Etc/UTC` to `America/New_York`
  mid-day, **some naive stamps are UTC and later ones are local — in the same field.** Any
  ordering or cross-log join on `ts` is then silently wrong by up to four hours, with
  nothing to signal it. A timestamp without an offset is not a timestamp.

- **`brief_path` + `brief_sha256`, never a summary.** The card is the input half of every
  (input, outcome) pair. If you find yourself paraphrasing, the file step was skipped.
- **`brief_author_model` is who WROTE the card, not who ran it.** Without it, a bad card and a
  bad card-*writer* are indistinguishable and anything trained on this averages a confounder.
- **`effort` is a separate axis from `lane`.** The target is `(brief, model, effort) ->
  P(success)`; effort is the cheap dial that turns a BLOCKED into a DONE without moving tier.
- **`lane_reason` is a forcing function, not bookkeeping.** Measured: writing "contained
  native change against a pinned name; no new concurrency beyond one cancellable deadline"
  demoted a node from opus to sonnet *while it was being written*. Write the clause that
  decided it, not the tier.
- **`blocked_question` verbatim** from `STATUS: BLOCKED(<question>)` — the label for which
  field the brief omitted, in the worker's own words.
- **`files_owned` vs `files_touched`** — the landing protocol already computes this diff to
  revert strays; recording it turns enforcement into a free label.
- **`orchestrator_repairs` is mandatory, including zero.** If the log cannot see the
  orchestrator's own defects it will systematically attribute them to workers. The first
  pilot had three, and **all three would have passed both the worker reports and a green
  gate.**
- **`node_check_exit: null` is not `0`.** A check that did not run is not a check that passed.
- **`pred` is expected-null until a classifier exists.** Nulls here are the designed state at
  row 0, not missing data. Absent predictions are `null`, **never `0.0`** — a missing opinion
  and a confident zero are opposite claims. The rubric carries no `p_success` at all: it is a
  decision table, and inventing one would make the comparison dishonest.

### Rig-dispatched workers carry the join on the WIRE (contract §10h)

Everything above assumes the worker was spawned through the `Agent` tool, where a
`PreToolUse` hook can capture the dispatch deterministically. **`/orch-code-local`
dispatches over HTTP to the rig instead, so no hook fires and this log is the only
record** — a self-report, in a dataset whose premise is that reports are claims.

Plexar's gateway now records the join itself. **Every request a rig worker makes must carry
three headers:**

```
X-Plexar-Orch-Run:     <the run_id from this log>
X-Plexar-Orch-Node:    <the node_id>
X-Plexar-Brief-Sha256: <the SAME LF-normalised hash logged as brief_sha256>
```

They land in `requests.orch_run_id` / `orch_node_id` / `orch_brief_sha256`, so a row in
plexar's own `requests` table joins to this log's dispatch row, and through
`brief_sha256` to the exact card on disk. **That makes the X side verifiable on the rig
path instead of merely asserted** — plexar hashed what it received, you hashed what you
wrote, and a mismatch is a finding rather than a silence.

**THE BRIEF IS NEVER SENT IN A HEADER — ONLY ITS HASH.** Plexar stores no prompt text for
this, which is why the join works with `PLEXAR_CAPTURE_PAYLOADS` off. Arming payload
capture to correlate a run would trade consumer prompt text for a 64-character string you
already have.

All three are OPTIONAL to plexar and rejected if malformed (bounded charset, 128 chars;
the hash exactly 64 hex). **A rejected value is recorded as NULL, never truncated** — a
truncated id would join this run's request to a different run's dispatch. So send them
correctly or not at all; a wrong one is worse than a missing one.

**`capture` HAS THREE VALUES, AND SENDING THE HEADERS EARNS ONLY THE MIDDLE ONE.**

* `gateway_verified` — the gateway **stored** the correlation and you CONFIRMED it (the
  `orch_*` columns exist and the row is there). This is the only value that asserts
  verification, so it requires evidence, not intent.
* `headers_sent_unconfirmed` — the headers went out; nothing confirmed receipt.
* `self_reported` — no headers were sent at all.

**Found 2026-09-21, and it is the exact failure this field was invented to prevent.** The
local launcher was wired to send the headers and wrote `gateway_verified` for doing so —
while the rig's gateway was running pre-§10h code that **parses none of them, has no columns
for them, and silently discards them**. Two rows therefore claimed a verification that never
happened. Nothing was wrong with the sender; the receiver was two commits behind, and
"I sent it" had been allowed to mean "it was recorded".

**A provenance label that can be earned by intent rather than evidence is worse than no
label**, because it launders unverified rows into the verified class and a classifier trained
across them cannot tell which inputs were checked. `gateway_verified` is claimable only after
the §10h migration is deployed AND a row has been read back.

Two provenance classes that look identical in the data are one class of silent error.

**Normalise `cwd` before grouping on it.** Codex writes `C:/Code/...` and Claude writes
`C:\Code\...` for the same directory, so a group-by on the raw value splits one repo in two.
Record it as sent; normalise at read time.

### Shadow mode, and the arm that keeps it honest

**Predictions gate NOTHING until one beats the §4.4 rubric on held-out data.** When one is
promoted it **amends the brief and discloses the amendment — it never refuses**; refusing on a
probability invents a new failure mode, stalling work that would have succeeded.

**The 10% exploration arm is permanent.** Always dispatch ~10% of briefs a promoted classifier
would reject, flagged `exploration: true`, and log their outcomes. A `rejected` row records
the PREDICTION only; without the arm, false rejections produce no outcomes, stay invisible,
and the classifier drifts into refusing valid work with rising confidence.

**The bound: a classifier is the source of truth about PREDICTED SUCCESS, never about
CORRECTNESS.** `Exit code decides` (§4.7) is untouched by anything in this section.

### Operational

**BUILD THE ROW WITH A JSON SERIALISER — NEVER BY STRING CONCATENATION.** Every `cwd`,
`brief_path` and `files_owned` entry on Windows is full of backslashes, and `C:\Code` hand-written
into a JSON string is an **invalid escape** that corrupts the line. Measured 2026-09-21: one
`run_start` row was destroyed exactly this way, while the other 55 lines that day were valid —
which is worse than consistent failure, because it looks healthy until a path appears. Use
`json.dumps` (or your language's equivalent) and let it escape.

**Append one line and close. Never read-modify-write** — spawns may append concurrently, and a
read-modify-write loses rows. This also means a corrupt line must be left in place rather than
edited out while runs are live: repairing one row is not worth risking the ones arriving.

**Logging NEVER fails the run.** Unwritable path → note it in reconciliation and continue. A
run that dies because telemetry failed is worse than a run with no telemetry.

**This invalidates the published cost-per-successful-run figures for this skill.** Re-take
them, segmented by `skill_version`, before citing any of them.

**The three KPIs this exists to produce**, computed from `node_check_exit` and the run row's
`gate_exit` — never from `status`, because reports are claims: **first-try DONE rate** ·
**mean attempts per node** · **self-report-vs-gate disagreement rate**. Exclude BLOCKs whose
`blocked_cause` is not `brief` from the first two, or every orchestrator repair depresses the
number a classifier trains on. Zero point, first pilot, 2026-09-21: **4/5 first-try, 1.2 mean
attempts, 0/6 disagreement** — with one BLOCK charged to the orchestrator, so read it as
indicative, not as a baseline.

## Invariants

- All v5.0 invariants hold within each partition.
- Mega DELIBERATELY relaxes "only top-level fans out" — but keeps every safety invariant
  it was protecting: one-writer-per-file (now cross-tier, via worktrees), gate-is-truth
  (single final authority), scope-exceptions-escalate-up, and no-towering-commits.
- Partitions must be write-disjoint. Shared surfaces are a boundary handled once at the
  director tier, never duplicated into partitions.
- PROPOSED and unbenched. Needs one real trial (does it PAY on a genuinely partitionable
  task) before it earns arena entry, and arena k before it earns default on any workload.

## Open questions for the trial / arena (pre-registered)

1. Does recursive opus-low sub-orchestration beat a single `/orch-code-anth` run on
   wall-clock for a genuinely parallel, partitionable task — and by how much, at what
   token multiple?
2. Does gate/writer discipline actually survive the extra tier, or does integration
   surface collisions a single orchestrator would have avoided?
3. Does the director's partitioning become a new defect surface (a bad cut that splits a
   coupled change across partitions)?
4. Depth limit: is 3 tiers (director → sub-orch → worker) the practical ceiling, or does
   context/coordination overhead kill it before then?
- The dispatch log (§10) is mandatory, zeros included. Cards are FILES written before the spawn; `gate_exit` is a RUN field and nodes carry `node_check_exit`; a BLOCK without a `blocked_cause` charges the orchestrator's defects to workers. Logging failure is never run failure.
