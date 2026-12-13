# WORKFLOW — default draft

> DEFAULT DRAFT — proposed and co-designed with the user, never imposed.
> This file is the starting draft the orchestrator proposes when the project
> follows no workflow yet. It governs only once the user approves it, and it is
> then recorded in the per-project file (stages, owners, gates, artefacts,
> version and approval date) and referenced from `PLAN.md` §0. If the project
> already follows a workflow, the orchestrator adopts that one instead and
> does not use this draft. A new version of the workflow exists only when a
> stage or a gate changes.

- **Version:** 1 — **Approved by the user on:** <date> — **Recorded in:** the per-project file.
- **Validation:** mechanically validated by <who, e.g. `check-work-system.py`> on <date> — content validated by the architecture specialist on <date> — approved by the user on <date>. The orchestrator authorised both validations; it never validated its own draft alone. This workflow rules only after both validations and the user's approval.

## Stages

| # | Stage | Owner | Input | Artefact (where it lives) |
|---|---|---|---|---|
| 1 | Triage | Orchestrator | The request | Triage decision (proceed / explore / clarify) — recorded in `PLAN.md` §0 |
| 2 | Explore, if needed | Explorer (built-in) | An unknown area | Findings with file:line citations — `PLAN.md` §3 |
| 3 | Plan | Orchestrator | Findings, stack, conventions | `PLAN.md` (§§0–12) |
| 4 | User approval | User | `PLAN.md` | Approval (or edits) — recorded in `PLAN.md` §0 |
| 5 | Panorama + green light | Architecture specialist | Approved plan | Complete panorama + EXPLICIT GREEN LIGHT, with evidence — `PLAN.md` §9 |
| 6 | Implement | Coder | Approved plan + green light | Diff (only the files in the brief) |
| 7 | Test | Tester | Diff + `PLAN.md` §6 | Evidence report (commands, exit codes, failures) |
| 8 | Review | Reviewer | Diff + acceptance criteria + evidence | Findings by severity (Critical / High / Medium / Low) |
| 9 | Report and close | Orchestrator | Evidence + findings | Report; `PLAN.md` §10 (resumable state) and §11 (learning) updated |

## Gates (user approval required)

- The plan (Tier 2/3) — stage 4, approved by: User. No code is delegated before it.
- The architecture specialist's explicit green light — stage 5, approved by: Architecture specialist. No code is delegated or generated without it, at any tier (at Tier 0 scoped to the changed files and their immediate surroundings).
- Roster changes, permission or model changes, risky or irreversible operations, and changes to this workflow itself — approved by: User.

## Rules of this draft

- Each `PLAN.md` §4 step names its workflow stage.
- Deviating silently — skipping a gate, adding a stage, doing another stage's work — is a named failure. If a task needs a deviation, it is said and agreed for that task.
- In the periodic evaluation the workflow is reviewed with the user: stages always skipped, gates that add friction without catching anything, stages the work has outgrown. Every amendment requires the user's approval and is recorded with its reason.
