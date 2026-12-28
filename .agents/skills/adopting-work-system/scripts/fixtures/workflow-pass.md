# WORKFLOW — agreed

> Agreed workflow, version 1, approved by the user on 2026-12-09.
> Validated mechanically on 2026-12-09 and in content by the architect on
> 2026-12-09; the orchestrator authorised both validations and presented
> the workflow to the user for final approval.

## Stages

| # | Stage | Owner | Input | Artefact (where it lives) |
|---|---|---|---|---|
| 1 | Triage | Orchestrator | The request | Triage decision — recorded in `PLAN.md` §0 |
| 2 | Plan | Orchestrator | Findings, stack, conventions | `PLAN.md` (§§0–12) |
| 3 | Implement | Coder | Approved plan + green light | Diff (only the files in the brief) |

## Gates (user approval required)

- The plan — approved by: User. No code is delegated before it.
- Roster changes — approved by: User.
- Changes to this workflow itself — approved by: User.
