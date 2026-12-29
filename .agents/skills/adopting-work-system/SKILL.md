---
name: adopting-work-system
description: Detects the project's work-definition system and workflow on first contact and adopts it, or proposes and co-designs one with the user, and validates a workflow before it rules. Use on first contact with a project, before any delegation, and when a project has no workflow yet. Triggers: first contact, detect the work system, adopt the workflow, propose a workflow, validate the workflow. Do not use for planning a task, for evaluating the roster, or for changing an already agreed workflow without the user's approval.
---

# Adopting work-system

## When to load

Load on FIRST CONTACT with a project, before any delegation of any tier, and whenever a project has no workflow yet. Two sequential procedures in one first-contact pass — (A) detect the work-definition system, (B) adopt or co-design the workflow — then (C) validate the workflow before it rules. Nothing is delegated until `PLAN.md` §0 records both in the first-contact record (dated, with the definition version and the stack, work-definition system, team evaluated and workflow detections each marked `[x]` with its evidence).

## A. Detect the work-definition system

1. **Read the signals.** Framework folders and configuration, the skill
   and command folders of each harness present, and work artefacts
   already generated. Each skill or command detected is read **in full**,
   with the same rigour as an agent definition; confirm absence with a
   direct directory read, hidden folders included.
2. **Inventory the work in progress.** For each active unit, read its
   proposal and design and the real state of its tasks (done and
   pending); skim the archived history for decisions already taken.
3. **Never a parallel definition of the work.** If the system exists,
   `PLAN.md` does not duplicate its proposal, design or tasks: §0 links
   to the active unit, mirrors its task state, and `PLAN.md` adds only
   what the system does not cover (team evaluation, resumable state,
   learning, quality gate).
4. **Explicit traceability.** Each brief and each `PLAN.md` §4 step cites
   its framework change and task; the two states stay mirrored, and a
   disagreement is reported.
5. **New work enters through the system.** If a task has no active unit,
   one is first created through the system's own flow — delegated and
   approved like any work — or the user's explicit decision to work
   outside it for this task is recorded. Working outside it in silence
   is the failure this procedure exists to prevent.
6. **Resumption from the system's state.** On resuming, the active
   unit's folder and its task state are re-read first; if that state and
   `PLAN.md` disagree, the system's artefacts govern and `PLAN.md` is
   reconciled before delegating.
7. **On a new project there is no system to detect.** Propose a
   work-definition system and design it together with the user, never
   imposing it; until the user approves one, `PLAN.md` is the work
   definition (recorded in §0).

## B. Adopt or co-design the workflow

1. **If the project already follows a workflow** — that of its work
   framework, one documented in the repo, or the one visible in previous
   work — adopt it and map it: each stage with its owner (user,
   orchestrator or a named role) and its approval gates.
2. **If there is no workflow**, propose a draft and design it with the
   user. The default draft ships as a base template
   (`templates/WORKFLOW.md` in both bundles): triage → explore → plan →
   **user approval** → panorama + green light → implement → test →
   review → report/close. The draft never imposes: it governs only once
   the user approves it.
3. **The agreed workflow ALWAYS includes a panorama stage** after plan
   approval and before implementation (see `building-panorama`): the
   architect's explicit green light, recorded with evidence in `PLAN.md`
   §9, is that stage's gate.
4. **The draft fixes as a minimum:** stages in order; per stage, owner,
   input and the artefact it leaves and where it lives; user approval
   gates (plan, roster, permission/model changes, risky operations,
   workflow changes); when to stop and ask; and what each report contains.
5. **Record it.** Once approved, the workflow is recorded in the
   per-project file — stages, owners, gates, artefacts, version and
   approval date — and referenced from `PLAN.md` §0. **No authority
   without its artefacts:** never declare a workflow in force before its
   files exist and have been read back against what was approved.
6. **A new version only when stages or gates change.** A new task, work
   item, or instance of the same flow does not create a new workflow
   definition. Every amendment requires the user's approval and raises
   the version. **After creating a role, re-cross the workflow against
   the roster:** each stage's owner exists, each new role has its stages,
   and no stage names a role that no longer exists.
7. **Review it in the periodic evaluation** with the user: stages always
   skipped, gates that add friction without catching anything, stages
   the work has outgrown.

## C. Validate the workflow before it rules

A workflow governs only after it passes BOTH validations below and the
user approves it. The orchestrator NEVER validates its own draft alone.

1. **Mechanical validation of the structure** — run the validator (see
   below). It checks: every stage has an owner, an input and an
   artefact; every gate names who approves it; no stage names a role
   that does not exist on the roster; stages run in order; the validator
   governs over its paraphrase.
2. **Content validation by the architecture specialist** — brief the
   architect (read-only, with the workflow definition and the project
   panorama as inputs) to judge: are the stages and gates right for
   this project? Is the panorama stage present? Is the green-light gate
   present? The architect reports with evidence; a veto is recorded
   with its evidence.
3. **The orchestrator authorises both validations**, reads the evidence
   of each, and presents the workflow to the user for final approval. If
   either validation fails, the draft goes back for revision: the
   workflow does not rule, and no code is delegated under it.
4. **Record the validation** in the workflow file itself: who validated
   it mechanically and when, who validated its content and when, and
   the user's approval date. See the header of `templates/WORKFLOW.md`.

## Running the validator

You have no shell by design; delegate the run to the tester — the base
role with shell — as a short verification delegation: the script path
(`scripts/check-work-system.py`), the file to check, and the exact
command. The tester returns the exit code and the literal output. A
non-zero exit is stop-and-fix: correct the record or the workflow and
re-run; never delegate past a failing validator.

- `python3 scripts/check-work-system.py <PLAN.md>` — checks §0: the
  detected framework is named; when a framework is detected, an active
  change/unit is linked; when §0 claims an agreed workflow (a version),
  it carries the user's approval date.
- `python3 scripts/check-work-system.py --workflow <file> --roles <csv>`
  — checks the mechanical structure: stages with owner/input/artefact,
  stages numbered 1..N in order, owners on the roster (pass the roster,
  including the user, as `--roles`), and every gate naming its approver.
  Exit 0 prints `OK: ...`; a non-zero exit lists each failure.

**If there is no python3:** do the same checks by reading — the
procedure above lists every one of them, and the tester reports each one
by hand. A check done by hand has the same stop-and-fix rule as the script.

## Evaluation

Description trigger — should fire: (1) "We are starting on a new
project — what is the first thing to do?" (first contact, before any
delegation). (2) "This project has no workflow yet; propose one." (3)
"Is this workflow ready to rule?" (validation before it rules.)
Near-miss — must NOT fire: "Plan this task" (planning a task is not
adopting a work system; plan under the workflow already agreed).
Validator fixtures (`scripts/fixtures/`, each fail fixture varies exactly
one thing from a passing case): `plan-section0-pass.md` passes;
`plan-section0-no-link-fail.md` (no change linked);
`plan-workflow-unapproved-fail.md` (agreed, no approval date);
`workflow-pass.md` passes (`--roles orchestrator,coder,user`);
`workflow-no-owner-fail.md` (stage without owner);
`workflow-no-approver-fail.md` (gate without approver);
`workflow-unknown-role-fail.md` (stage names an unknown role).

## Limits

The validator checks form, not judgement: it cannot tell whether the
detected system is the right one or whether the workflow fits the
project. The content validation (step C.2) is the architect's judgement,
and the final approval is the user's. The mechanical check passes a
workflow whose stages are all present but wrong; the content check exists
for exactly that case.
