# Agent Team Playbook · Self-Evolving Multi-Agent Collaboration Workflow

[中文](README.md) | English

> [![npm version](https://img.shields.io/npm/v/dsh-agent-team-playbook)](https://www.npmjs.com/package/dsh-agent-team-playbook)
> [![license](https://img.shields.io/npm/l/dsh-agent-team-playbook)](LICENSE)
> ![DSH](https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.1%20%3C0.4.0-2f6f4f)

A collaboration protocol for a team of one Lead plus several AI teammates.

**At its core is a feedback-driven self-evolution loop**: keep collecting feedback while working, then use it (negative, positive, improvement directions — and more) to remove or weaken obstacles, adjust the approach, and codify what worked — for both *the project* and *the workflow itself*. Tiers, pipeline, audit gates and the experience library are merely how that loop is executed, not the goal.

Not a prompt collection — **executable process and gates**: every rule maps to a checkable action and a file where its result lands, and the rules themselves keep being revised by feedback.

```
dsh plugin --profile web add dsh-agent-team-playbook   # command + web panel (writes nothing)
npx dsh-agent-team-playbook init                       # or install as resident context (writes AGENTS.md + docs/)
```

## What it fixes

Multi-agent work rarely fails because the model is not smart enough. It fails because:

- no completion criteria were set, so the work is discovered to be wrong only at the end
- no write-scope exclusivity, so two teammates overwrite each other's file
- auditing is skipped and the debugging cost is pushed onto real hardware
- conclusions live only in the chat and are gone by the next round
- the same pit is stepped in three times because nobody did a root-cause pass

This repository turns those lessons into clauses, templates and checklists.

## Structure

```
AGENTS.md                     resident core (<=25k chars): charter, iron rules, event→task→self-evolving scheduler, hard clauses, index
docs/workflow/rules/          detail volumes, read on demand (9 of them)
docs/workflow/practices/      experience library, organised by problem type
```

Design rule: **the core file only does three things — state principles, give quick reference, point the way**. Low-frequency detail moves down into volumes, the core keeps a trigger line.

### Volumes

| # | Contents |
|---|---|
| 01 | Charter in detail |
| 02 | Scheduling and pacing |
| 03 | Pipeline S0–S6 (incl. S1 investigation, S4 severity and reflow), audit checklist, incident aftermath |
| 04 | Task brief template |
| 05 | Task board |
| 06 | Collaboration rules (Lead/teammate duties, communication) |
| 07 | User interaction and metrics |
| 08 | Anti-patterns and quick reference |
| 09 | Environment adaptation and change log |

## Core mechanics

1. **Charter: feedback-driven** — keep collecting feedback while working, then remove or weaken obstacles, adjust and improve according to it; the object includes both *the project* and *the workflow itself*; plan first, then execute.
2. **Event → task → self-evolving scheduler** — events (user, audit, failed verification, retro, blocker) are not work; they spawn tasks, and **every task goes through the scheduler** first. It decides the *plan*: which stage to enter, which stages to cover, how deep to audit, how broadly to verify, and the timebox. Principle: **smallest sufficient plan + risk add-ons** (touching data, breaking a contract, shared files, failing twice in the same place, new dependency, unknown cause → the plan must be stricter). **The scheduler itself can self-optimize**: rows, rules and tables are added or changed from real feedback, so it fits the project better over time.
3. **Three kinds of feedback** — negative: find the root cause and remove it; positive: distil and amplify (into templates, checklist items, tests); direction: weigh value against cost.
4. **Six-stage pipeline** — S0 goal and acceptance → S1 investigation and planning → S2 review (five questions) → S3 implementation → S4 audit (systematic + root cause, issues graded high/medium/low) → S5 CI gate and real-device verification (parallel, AND-joined) → S6 retro and codification.
5. **Experience must land** — route by frequency into core clauses / volumes / experience library; every entry must name *where it was codified*.
6. **Fight forgetting, cut rework** — re-read the relevant volume about every 7 **turns** (a turn is one user interaction, not a tool step; never answer details from memory); audits **collect all findings first, then fix in one pass**; prioritise by **dependencies / enabling relations / size**.
7. **Parameters are adjustable in the panel** — re-read interval, injection role/position/content, byte cap, plus two scope switches (apply to subagents / apply to Team teammates), eight in total, under "Playbook → Settings" on both Web and mobile — **the panel only configures the current workspace**: saving applies immediately and projects do not affect each other; projects without an override use the built-in defaults, and "Reset" clears this workspace's override. The position (`systemOrder`) is picked from presets and is also per project. Defaults: reminder on · every 7 turns · injection system · order 100 · content core · cap 64 KiB · subagents and teammates enabled (legacy installed workspaces without a saved override keep off on first read). **It only applies to workspaces where the playbook is installed** (projects without it keep running exactly as your own DSH is organised).
8. **A rule that cannot be found is a rule that is not followed** — if the moment it matters you cannot reach it through existing pointers (it sits in a topical doc, the experience library, a script comment or a decision record), it **must** be referenced from the core file.
9. **Injection is configurable** — DSH injects `AGENTS.md` as one user message at a fixed position. This plugin adds an optional injection layer: `injectMode: user | system` picks the **role**, `systemOrder` sets **where it sits in the system prompt**, `injectContent: core | summary` picks **full text or just the index**. **System by default** (stronger constraint; legacy installed workspaces without a saved override keep off on first read). To use system position without duplicating the native loader, saving system mode **automatically** renames the workspace core to `AGENTS.playbook.md` (the native loader no longer matches the filename, while this plugin's injection reads the workspace core, falling back to the packaged copy); `~/.dsh/AGENTS.md`, `CLAUDE.md` etc. still come from the native loader. Switching back to a non-system mode restores `AGENTS.md` automatically. `/atp system on|off` remains available as a manual fallback.

> **All of the above are defaults, not mandatory process**: adapt, trim or deviate for your project; if a mechanism itself is a poor fit, change it — the rules keep evolving from feedback (that is part of the self-evolution loop).

Details live in [`AGENTS.md`](AGENTS.md) and its §8 index.

## Architecture

![Architecture](https://cdn.jsdelivr.net/gh/ChongCyrus/agent-team-playbook@playbook-v1.89/docs/assets/architecture.en.svg)

> Served through the jsDelivr CDN: raw.githubusercontent is often unreachable from mainland China, and npm does not resolve relative image paths. The file itself is [`docs/assets/architecture.en.svg`](docs/assets/architecture.en.svg).

One picture: the **self-feedback evolution loop** (top, the highest principle) → **three-layer structure and artefacts** (middle) → **six-stage pipeline S0–S6** (bottom) → **issue reflow and failure loops** (dashed).

## When it fits, when it does not

**Fits**: multi-file changes, parallel teammates, data or release risk, work handed across rounds.

**Does not fit**: one-off scripts and exploratory spikes — use the smallest sufficient plan and do not add process for its own sake.

## Install

### Option A: DSH plugin (command + panel, writes nothing)

```bash
dsh plugin --profile web add dsh-agent-team-playbook
```

Adds an `/atp` command; on web and desktop there is also a panel.

| Command | Purpose |
|---|---|
| `/atp` | Protocol summary (scheduling, five review questions, three retro questions) plus install options |
| `/atp core` | Print the full core text and follow it for the current turn |
| `/atp paths` | Absolute paths of the volumes, to read on demand |
| `/atp install` | Install the playbook into the current workspace, atomically |
| `/atp install force` | Overwrite same-name content and install |
| `/atp apply 1=overwrite 2=backup 3=rename:x` | Decide conflicts item by item (rename renames *your* file, content preserved) |
| `/atp polish` | Extra stage "continuous polishing": real UX feel, systematic negative-feedback collection and iteration (exit condition must be confirmed first) |
| `/atp arena` | Extra stage "arena / adversarial mode": multiple candidates compete, best combined and ranked with scores |
| `/atp audit-refine` | Extra stage "macro-design audit → feedback capture → refine": audit and diagnose, capture feedback, then optimize after the user decides |
| `/atp help` | Usage |

Three directly invocable skills are bundled as well: `/playbook-polish` (continuous polishing), `/playbook-arena` (arena / adversarial mode), and `/playbook-audit-refine` (macro-design audit → feedback capture → refine) — see `docs/workflow/extras.md`.

**Panel** (web / desktop): a “Playbook” chip on the home row (with a count when conflicts exist, including a “Settings…” menu item), a persistent “Playbook” entry below the composer once a conversation starts (opens the panel dialog), and Settings → Playbook. Parameter settings apply to the current workspace only.

The panel endpoint `/api/agent-team-playbook/status` goes through DSH's admission check (same-origin, loopback and host authentication); cross-site requests get 403: GET reads status and parameters, POST `/config` saves the **current workspace's** parameters (applied immediately; install/conflicts still go through `/atp` commands, visible and auditable).

Existing files are never overwritten silently: you get a conflict list and choose **overwrite / back up / rename** per item (rename renames *your* file, keeping its content; the playbook installs under its actual core name — `AGENTS.playbook.md` on a fresh install, `AGENTS.md` for existing workspaces — plus `docs/`), and the run is applied after you finish.
**The dsh-go mobile app is covered by the same package**: after installing, a "Playbook" capsule appears above the composer with native panels for install, conflict inspection and item-by-item resolution — no second package needed.

### Option B: install as resident context (writes files, the real payoff)

```bash
npx dsh-agent-team-playbook init --dry-run               # see the plan first
npx dsh-agent-team-playbook init                         # install into the current project
npx dsh-agent-team-playbook init --global                # user-global: managed block (pointer)
npx dsh-agent-team-playbook init --global --inline-core  # user-global: inlined core (truly resident)
```

| Mode | Effect | Resident cost |
|---|---|---|
| `init` (project) | New installs default to system: writes `<project>/AGENTS.playbook.md` + `docs/` + a layout marker (no duplicate native injection) | ~16.4k chars/turn |
| `init --global` | Copies to `$DSH_HOME/agent-team-playbook/`, maintains a managed block in `$DSH_HOME/AGENTS.md` (pointer) | ~300 chars/turn |
| `init --global --inline-core` | Same, but the block inlines the core text | ~16.4k chars/turn |

When a same-name file exists you are asked **item by item** (overwrite / back up with a suffix / rename your file / skip / all overwrite / abort); nothing is overwritten silently, and non-interactive contexts abort by default. "Rename" keeps your original content and only changes its name. New installs default to system (core `AGENTS.playbook.md`); existing workspaces are untouched on upgrade and keep `AGENTS.md`. When switching modes, if the target core filename is occupied the panel first asks you to choose overwrite / back up / rename.

### Which option to use

| You want | Use |
|---|---|
| Look up the protocol now and then, without paying context | Option A (zero context cost) |
| The agent to **follow it every turn** | Option B (truly resident) |
| It applied globally, not per project | `init --global` |

## Quick start

1. Install (Option A or B)
2. Adjust environment-specific parts per `docs/workflow/rules/09-环境适配与变更记录.md`
3. Start the first task on the Standard tier; after one round, trim or tighten based on the retro
4. Read volumes on demand through the `AGENTS.md` §8 index — full reading is not required

## More

| | |
|---|---|
| Version history | [CHANGELOG](CHANGELOG.md) · [Releases](https://github.com/ChongCyrus/agent-team-playbook/releases) |
| Development | [CONTRIBUTING](CONTRIBUTING.md) (self-check, compatibility range, release flow) |
| Full protocol | [`AGENTS.md`](AGENTS.md) · [`docs/workflow/`](docs/workflow/) |

## License

MIT, see [LICENSE](LICENSE).
