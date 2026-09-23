---
name: orch-adversarial
description: "Plexar orchestration skill /orch-adversarial: PROPOSED (red-team → attack backlog → loop)"
user-invocable: true
metadata:
  source: "~/.claude/commands/orch-adversarial.md"
  source_sha256: "930caba08e3b419c87dab8b5f7300eb7cf9e68e95d59500e06efef75f2662c39"
  ported: "2026-09-22"
---

> **Running in Plexar Harness.** This skill was written for Claude Code; read its tool names through this map.
> - `Agent` tool → the harness `subagent` tool (in-process child agent; `wait_agent` / `list_agents` to collect results).
> - Lane aliases `haiku` / `sonnet` / `opus` → there is one rig model (`qwen3.8-27b`); express a lane as effort instead: MUNDANE → `off`, WORKHORSE and CRITICAL → `high`.
> - `Bash` / `PowerShell` → `bash` / `pwsh`; `Read` / `Write` / `Edit` → `read` / `write` / `edit`.
> - `plexar_agents` (ledger, cards) is Python in `C:\Code\Personal\plexar-framework`; call it through `pwsh`/`bash` with that folder on `PYTHONPATH`.
> - Anything this skill names that the harness lacks (e.g. `ToolSearch`, `Monitor`) is unavailable here; do that step by hand or skip it and say so.

# /orch-adversarial — PROPOSED (red-team → attack backlog → loop)

STATUS: **PROPOSED, use-validated.** Like plan, no hidden oracle — its proof is the bugs
and weaknesses it surfaces that the deterministic gate didn't. Refined by dogfooding.

## Role in the lifecycle

The **hardening** phase. Once a thing is built and clean, assume it will be attacked,
torn down, or discredited — and build the backlog of *how*, before someone else does. Its
output loops back to `/orch-plan` and `/orch-code-anth` to resolve.

## What it does

1. **Adopt the adversary's seat.** Not "review for correctness" (the gate did that) —
   *attack*. How would a hostile engineer, a security researcher, a skeptical reviewer,
   or a competitor tear this down, break it, or discredit the claim behind it?
2. **Sweep the attack surface, multi-lens.** Security (auth, input, secrets, injection);
   correctness under adversarial inputs and edge/boundary conditions; concurrency and
   race windows; failure modes and blast radius; the *claims* themselves (what evidence
   would refute them, where's the weakest assumption); reputational/discredit angles.
3. **Build the attack backlog.** Each finding = a concrete attack + how it lands + severity
   + the fix direction. Ranked by exploitability × impact. This is a backlog, not prose.
4. **Loop.** Feed it back to `/orch-plan` (re-prioritize) and `/orch-code-anth` (fix),
   then re-run `/orch-adversarial` on the hardened result. Iterate until the surviving
   attacks are ones you accept.

## Relationship to existing reviewers

Complements, does not replace, the standing security read (`zara`) and the deterministic
gate. Where the gate proves "it works," adversarial asks "how does it break, and who
benefits from breaking it." The `zara` security pass remains mandatory on auth/secrets
diffs regardless.

## Open questions

- Does an explicit adversarial pass surface real defects the correctness gate misses,
  at a rate that justifies the tokens? (validated by use)
- Diverse lenses vs redundant ones — which attack angles actually pay.
