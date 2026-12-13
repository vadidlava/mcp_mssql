---
name: managing-roster
description: Creates, modifies or deletes subagent definitions for a project, with the user's approval, reading each created definition back against its approved proposal and re-crossing the workflow against the roster. Use when a task needs a specialist the roster does not cover, when an agent no longer fits, or when one is dead or overlapping. Triggers: create a subagent, modify an agent, delete an agent, new role. Do not use for ordinary delegation, for evaluating the roster, or for changing the orchestrator's own permissions without approval.
---

# Managing-roster

## When to load

Load this skill when the roster itself must change — create, modify or delete
a subagent definition — never for an ordinary delegation. A roster change is
decided by an evaluation (see the `evaluate-team` skill), never improvised
mid-task.

## Procedure

0. **Check this skill's tool demands against your permissions before using it.**
   This skill asks you to write or delete agent definition files. If a write
   or a delete requires a tool or a path outside your permission scope, do not
   silently degrade to an unverified change: route it through the role that
   owns that scope, or record the conflict and ask the user.
1. **Propose the definition first.** Before creating or modifying anything,
   write the proposal: name, a precise `description` (so the harness knows
   when to invoke it), instructions, least-privilege permissions, and the step
   limit. Use the template in `assets/agent-definition-template.md`. Never
   create an agent without a concrete project need it answers.
2. **Get the user's approval before it takes effect.** Any create, modify or
   delete that changes permissions, model or scope needs user approval BEFORE
   it takes effect. For a delete, the approval must be explicit: never delete
   a base role (coder, tester, reviewer, architect, technical lead) or an
   agent another workflow still invokes without explicit user confirmation.
3. **Create or modify the file.** One agent per file, in the harness's agent
   directory (`.opencode/agents/<name>.md` in OpenCode,
   `.codex/agents/<name>.toml` in Codex CLI). A modification edits the existing
   file instead of duplicating it under a new name. Announce what changed and
   why before applying it, so the roster stays auditable in git.
4. **Read the created definition back against its approved proposal — before
   it enters the flow.** Read the file you just wrote and check it field by
   field against the proposal the user approved: name, description,
   instructions, least privilege, step limit. A file that differs from its
   proposal is corrected before any delegation to it. The read-back checklist
   is in `assets/agent-definition-template.md`; the worked fixtures are in
   `assets/fixtures/` (one matching definition, one that differs).
5. **Record why it exists.** Record in PLAN.md and the per-project file why
   the role exists and which tasks use it; for a deletion, record what was
   removed and why it was no longer needed.
6. **Re-cross the agreed workflow against the roster.** After creating or
   deleting a role, check the workflow again against the new roster: every
   stage still has its role, no stage invokes a deleted agent, no new role is
   left without a stage that uses it.
7. **New agents inherit the same agnostic rules.** No hardcoded language,
   model provider or operating system — project specifics live in the
   per-project file, not in the new agent. Least privilege by default
   (read-only unless the role must write). An ordinary agent never launches
   other subagents; the only exception is a sub-orchestrator generated under
   the escalation rule (see the `escalating-fronts` skill).

## Validation

This skill has no executable validator: the approved proposal lives in the
conversation, not in a file, so no script can compare a created definition
against it. That gap is recorded in `VALIDATION.md`. The compensation is the
mandatory read-back in step 4, done before any delegation to the created role,
with the checklist in the template and the two fixtures in `assets/fixtures/`
as the worked examples.

## Evaluation

- Should fire: a task needs a data-migration specialist the base roster does
  not cover — propose the definition, get approval, create it, read it back.
- Should fire: an existing coder no longer fits the project's conventions —
  edit its definition instead of duplicating it, announce the change.
- Should fire: a generated role has served its purpose and overlaps another —
  delete it with explicit user confirmation and re-cross the workflow.
- Near-miss (must NOT fire): delegating a coding task to the existing coder,
  or evaluating whether the roster is right — that is ordinary delegation and
  the `evaluate-team` skill, not a roster change.

## Limits

The read-back is a manual check: it catches a definition that differs from its
approved proposal, but it cannot judge whether the proposal itself was the
right role. The proposal, the approval and the evaluation behind them remain
yours.
