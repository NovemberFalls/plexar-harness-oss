# plexar-harness CLI — QA Master

**Round:** 1 · **Under test:** `plexar-harness` terminal client (`packages/bundle/plexar/cli/`)

**Build under test:** `4eb79f03ae` (branch `plexar`) · **Generated:** 2026-09-23

**Authority:** client logic AUTO (proposed by the harness session; no `PLAN.md` grant exists yet, so Len confirms or withdraws it) · terminal visuals OWNER

The ledger of passes is [`QA_PASSED.md`](QA_PASSED.md). This table is the registrar: an item's state is whatever this table says.

| ID | Section | Test | Class | Auth | Status | Last result | Commit | What & how to test |
|----|---------|------|-------|------|--------|-------------|--------|--------------------|
| A.1 | Live gate | 24 end-to-end checks against the rig: one-shot, header, in-place mode switch, approval, memory across switch and resume, bare `exit`, continue, export | MACHINE | AUTO | PASS | 2026-09-23 | `4eb79f03ae` | `python packages/bundle/plexar/cli/tests/live_gate.py` → exit 0, last line `GATE PASS`. Needs `PLEXAR_HARNESS_KEY` and the rig. |
| A.2 | Terminal UI | Composer and select redraw leave exactly one frame at 60 columns; rows never exceed the window; `!` only on permission prompts | MACHINE | AUTO | PASS | 2026-09-23 | `4eb79f03ae` | `node packages/bundle/plexar/cli/tests/tui.test.mjs` → exit 0, `GATE PASS`. Keyless. |
| B.1 | Launch | Header: orange-gradient `!` mark, title, model · effort · mode line, folder | HUMAN | OWNER | PASS | 2026-09-23 | `ba8f30776c` | Run `plexar-harness` in a trusted folder. Expect the mark and title in the orange gradient, no stray lines. Owner verdict: "that was sexy". |
| B.2 | Composer | Typing in a narrow window keeps one frame (no stacked top borders) | HUMAN | OWNER | RETEST | 2026-09-23 FAIL | `ba8f30776c` | Make the window about 60 columns wide, run `plexar-harness`, type `exit` slowly and backspace a few times. Expect one box and one status line, nothing above it. Previously: the status line wrapped, every redraw landed a row short and old borders stacked. Fixed in `4eb79f03ae` (rows clipped to the window width; A.2 reproduces the old failure). |
| B.3 | Composer | `/` opens a filtered menu with descriptions; ↑/↓ select; Tab completes; Enter runs | HUMAN | OWNER | PENDING | — | — | Type `/`, then `mo`. Expect `/mode` and `/model` with descriptions, the selected row in orange. ↓ then Enter runs `/model`. |
| B.4 | Working line | Spinner animates with an orange shimmer; the fantasy line changes every few seconds; it gets out of the way of streamed text | HUMAN | OWNER | PENDING | — | — | Ask for something that takes 10+ seconds. Expect a moving spinner, a sweeping colour band, a new phrase every ~3 s, elapsed seconds; answer text never overwritten. |
| B.5 | Launch | Folder trust shows the `!` mark and an arrow-key choice marked `!` | HUMAN | OWNER | PENDING | — | — | Run in a folder never trusted before (or remove it from `~/.dsh/plexar-harness.json`). Expect the orange `!` hexagon beside the question, then `! Trust this folder?` with Yes/No; ↑/↓ and Enter work. |
| B.6 | Approvals | Tool approval is an arrow-key choice marked `!` naming the tool | HUMAN | OWNER | PENDING | — | — | Shift+Tab to `ask mode`, ask it to create a file. Expect `! Allow write?` with the options; ↑/↓/Enter; the file appears after approving. |
| B.7 | Modes | Shift+Tab cycles auto-edit → full access → ask mode and the status line follows | HUMAN | OWNER | PENDING | — | — | At the empty prompt press Shift+Tab three times. Expect `›› full access on`, then `ask mode on`, then `auto-edit on`. |
| B.9 | Commands | `/rename <title>` sets the session title; `/rename` alone shows it | HUMAN | OWNER | PENDING | — | — | Type `/rename My work`, Enter. Expect `Renamed to "My work".` Then `/rename` alone: expect `Title: My work`. |
| B.10 | Answers | Answers sit under an orange `●` and wrap indented; no row falls back to column 0 | HUMAN | OWNER | PENDING | — | — | Ask a question with a long answer in a ~60-column window. Expect every continuation row indented two columns under the bullet, and one blank line before the input box. |
| B.11 | Composer | Long input wraps inside the box, which grows; the sent line echoes wrapped under `›` | HUMAN | OWNER | PENDING | — | — | Type a sentence longer than the window. Expect new rows inside the box, not sideways scrolling; after Enter, continuation rows indented under `›`. |
| B.12 | Launch | With no key, the client explains how to request one and exits | HUMAN | OWNER | PENDING | — | — | In a terminal run `set PLEXAR_HARNESS_KEY=` (cmd) or `env -u PLEXAR_HARNESS_KEY plexar-harness` (bash). Expect "No Plexar key found", the three steps, exit without starting. |
| B.13 | Launch | Header is three text lines, no mark; model in a reversed orange badge; no mode (the status line has it) | HUMAN | OWNER | PENDING | — | — | Run `plexar-harness` in a trusted folder. Expect `Plexar Harness v…`, then the model name as dark text on light orange followed by `· effort …`, then the folder. No logo, no mode on these lines. |
| B.8 | Exit | A bare `exit` (or `/exit`, or Ctrl-D) quits and prints the resume line | HUMAN | OWNER | PENDING | — | — | Type `exit`, Enter. Expect the CLI to close within a second with `resume with: plexar-harness --resume <id>`. |
