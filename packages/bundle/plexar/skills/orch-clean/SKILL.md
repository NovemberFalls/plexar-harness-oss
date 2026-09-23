---
name: orch-clean
description: "Plexar orchestration skill /orch-clean: BUILT, unproven (hash-scoped change-tracing cleanup)"
user-invocable: true
metadata:
  source: "~/.claude/commands/orch-clean.md"
  source_sha256: "e9951a7e7de51c9f6cdc539079355eef8ad26786c6b0c70424511748c0b10bf2"
  ported: "2026-09-22"
---

> **Running in Plexar Harness.** This skill was written for Claude Code; read its tool names through this map.
> - `Agent` tool → the harness `subagent` tool (in-process child agent; `wait_agent` / `list_agents` to collect results).
> - Lane aliases `haiku` / `sonnet` / `opus` → there is one rig model (`qwen3.8-27b`); express a lane as effort instead: MUNDANE → `off`, WORKHORSE and CRITICAL → `high`.
> - `Bash` / `PowerShell` → `bash` / `pwsh`; `Read` / `Write` / `Edit` → `read` / `write` / `edit`.
> - `plexar_agents` (ledger, cards) is Python in `C:\Code\Personal\plexar-framework`; call it through `pwsh`/`bash` with that folder on `PYTHONPATH`.
> - Anything this skill names that the harness lacks (e.g. `ToolSearch`, `Monitor`) is unavailable here; do that step by hand or skip it and say so.

# /orch-clean — BUILT, unproven (hash-scoped change-tracing cleanup)

STATUS: **BUILT and dogfooded 2026-07-31; NOT yet arena-proven.** The engine lives in
`team/tools/clean/` (210 tests green, stdlib only). The arena fixture + oracle exist at
`bench/fixtures/arena_cleanup/`. What remains is the run at k — this is still the
lifecycle's most *measurable* command, so it earns its crown the same way v5.0 did.

**Install once, then it works in every repo** (the skill is global; the engine must be too):

```
python tools/clean/install.py                      # from the team/ checkout
python ~/.claude/tools/clean/clean.py --root . --apply --smoke "<gate cmd>"
```

Exit `0` clean · `1` debt · `2` error. `install.py --check` verifies the installed copy
still matches source and exits 1 on drift. Full design notes in `tools/clean/README.md`.

### What the build changed about the design

- **No hash manifest was written.** Git already is one — per-file blob SHAs, correct
  `.gitignore`, correct rename detection. A parallel manifest would be a second source of
  truth that drifts from the first, and shipping a redundant reimplementation of git as
  the opening move of a bloat-fighting tool is self-refuting. The ONLY persisted fact is
  the one git does not record: *when did clean last run, and against what content*, kept
  in `~/.claude/state/clean/` — **outside the repo**, so the hygiene tool never dirties
  the tree it grades.
- **The dependency graph is derived, never stored.** A stale graph yields confidently
  wrong deletions ("nothing references this" when the reference landed after the last
  index). Deletion failures are silent and land in production. Same lesson as *a bad diff
  is worse than no diff*, with worse blast radius.
- **Two tiers**, because an interlock that fires on every run gets rubber-stamped:
  AUTO (`unused_import`, `commented_code`) applies via the deterministic applier;
  PLAN-ONLY (`unresolved_ref`, `dead_symbol`, `orphan_module`) is reported with sites and
  **never** auto-applied.

## Thesis

The same principle that made v5.0 win — **deterministic scoping to kill wasted tokens** —
applied to cleanup. Do not re-read the whole repo. Hash it, look only at what *changed*
since the last clean, trace each change through its blast radius, and realign the debt the
change left behind (dead code, orphaned refs, stale docs, half-migrated patterns) — the
cleanup that *should* happen during coding but is routinely skipped.

## The loop

1. **Manifest.** Maintain a hash manifest (path → content hash) in a scratch state file
   OUTSIDE the repo. On first run, seed it and report "baseline only."
2. **Diff by hash.** Re-hash the tree; the **changed set** = files whose hash moved plus
   new/deleted paths. Everything else is untouched and costs zero tokens to consider.
3. **Trace the blast radius (per changed file).** For each change, identify *what*
   changed (symbols added/removed/renamed), then grep the repo for the dependents:
   call sites, imports/exports, string refs, docs, tests. A rename that updated the
   definition but not the callers; a deleted function still imported; a new pattern
   applied to 9 of 12 sites — these are what the diff *implies* but the coder missed.
4. **Realign.** Fix the traced debt: update or remove stale dependents, delete orphans,
   propagate the pattern to the missed sites. Mechanical realignments use the v5.0
   apply-tier (verbatim SEARCH/REPLACE → deterministic apply); judgment realignments are
   implemented directly.
5. **Deterministic gate (the evidence).** Post-clean: no unresolved references, no
   orphaned files, tests/typecheck/build green, and the manifest re-hashes stable on a
   second pass (a clean run is idempotent — running it again changes nothing).
6. **Update the manifest** to the new hashes; report the debt found + removed.

## Invariants

- Scope is THE CHANGED SET, never a whole-repo crusade. If nothing changed, do nothing.
- Deterministic-first: tooling (ruff/eslint/knip/vulture/tsc-unused) on the changed
  surface before any model reasoning; the model only handles what tooling can't see.
- The gate, not the model's report, is the evidence — same as every skill in this line.
- Idempotence is the success test: a second `/orch-clean` on a clean tree is a no-op.
- Destructive interlock applies (deleting files/refs is a diff with rollback, human-approved).

## The arena fixture (BUILT)

`bench/fixtures/arena_cleanup/` — a rename left debt behind. The critical design point:
the stale references live in a **string-dispatch table and in docs**, so the seed tree
imports cleanly and its test suite is **GREEN with the debt present**. The debt is
invisible to both the type checker and the smoke gate — which is precisely the gap this
skill exists to close.

`history/` holds the pre-rename tree; `setup.py` commits it first so the changed-set
resolver has a real BEFORE to diff against.

Oracle = 16 checks, deliberately half restraint:
- 8 × debt removed (unused import, commented-out code, dead symbol, stale string-dispatch
  ref, stale doc ref, no dangling reference anywhere, orphan module)
- 8 × **nothing else touched** (re-exports, prose comments, private helper with a caller,
  test-only constant, behavior preserved)

Seed baseline scores **9/16**. Scoring well on removal while failing restraint is the
dangerous failure mode, so the halves are weighted equally.

**Dogfood result (single run, 2026-07-31):** all 5 debt items detected, zero false
positives on the negative controls; AUTO tier applied 2/2 blocks clean (nomatch=0,
nonunique=0), idempotent, smoke green pre and post.

## Open questions for the arena (pre-registered)

1. Does hash-scoping actually save tokens vs a whole-repo hygiene pass, and by how much?
2. Does blast-radius tracing catch the debt a coder skipped without false-positive deletions?
3. Idempotence: does a second pass reliably no-op, or does it churn?
4. Fleet drift: does one computed realignment stay correct across drifted targets?
5. NEW — false-positive rate of the PLAN-ONLY tier on real repos. Three FPs were found by
   dogfooding the sweep on `team/` and pinned as regression tests; the lesson generalizes:
   **parsing is necessary but not sufficient — prose parses too.**
