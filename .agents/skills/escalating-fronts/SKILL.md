---
name: escalating-fronts
description: Escalates a Tier 2/3 multi-front task to sub-orchestrators, one per independent front, when all four triggers hold, and closes the escalation recording whether it paid off. Use only for Tier 2/3 tasks with 3 or more independent, disjoint fronts that exceed the principal's capacity to synthesise and re-verify, when the cost is justified in writing. Triggers: escalate, multi-front, sub-orchestrator, 3+ fronts. Do not use for single-front tasks, for ordinary delegation, for a large project alone, or as a standing role.
---

# Escalating-fronts

## When to load

Load this skill when a task looks too multi-front to delegate directly, and
before generating any sub-orchestrator. Never generate a sub-orchestrator
without this procedure: adopting the escalation rule is not creating the role.

## Procedure

0. **Check this skill's tool demands against your permissions before using it.**
   This skill asks you to write front briefs and evidence packs and to have the
   tester run the validator on them. If a write, or any other step, requires a
   tool or a path outside your permission scope, do not silently degrade to a
   manual check: route the write through the role that owns that scope, or
   record the conflict and ask the user. A silent downgrade from a validated
   check to an unverified manual one is a named failure.
1. **Check the four triggers — all must hold.** Record the check in PLAN.md §9
   whether or not you escalate:
   - (1) Tier 2/3 task with **3 or more independent fronts**: subsystems,
     languages or areas with clean boundaries and disjoint files between fronts.
   - (2) Each front needs **its own cycle** implement → test → review, with
     several worker agents. A front that fits in a direct brief needs a brief,
     not a sub-orchestrator.
   - (3) Delegating directly **would overflow the principal's real capacity**
     to synthesise and re-verify everything launched — the same third
     condition that bounds parallelism.
   - (4) The **cost of the extra level is justified in writing** in the plan:
     fronts, number of subs and why the margin gained outweighs the overhead
     of summaries and the state mirrored at two levels.
   Neither Tier 3 alone nor a large project alone is a trigger.
2. **Get the user's approval before creating any sub-orchestrator**, like any
   scope change. A sub-orchestrator is a generated role, never part of the base
   roster, never kept as a fixed role between tasks.
3. **Write the guardrails into every front brief:**
   - One principal only: only the principal talks to the user and owns the
     global PLAN.md, the roster, the agreed workflow and the final report.
   - At most one escalation level: principal → sub-orchestrator → worker
     agents; a sub never creates or launches another sub-orchestrator.
   - No contact with the user: a sub asks, approves and passes nothing —
     everything needing the user returns to the principal.
   - No cross-front boundaries: contracts, interfaces and any decision
     touching two fronts are decided by the principal, with the architect
     involved before the decision.
   - No governance: a sub creates, modifies or deletes no agents beyond the
     front workers the approved plan already names, changes nobody's
     permissions, model or scope, changes no workflow, never edits the global
     PLAN.md — it carries only its front's sub-plan, linked and mirrored.
   - No concrete tasks: a sub plans, delegates and verifies inside its front;
     implementing, testing and fixing belong to its worker agents.
4. **Brief each front.** The principal plans globally: fronts, boundaries and
   acceptance criteria for the whole task in PLAN.md. Each sub receives a front
   brief — the 7 elements (see the `briefing` skill), plus the exact boundaries
   of its front, the change + task if a work-definition system is in use, and
   the link to its sub-plan — and delegates inside its front with normal briefs.
5. **Demand an evidence pack, not a summary.** A sub returns its synthesis
   PLUS the tester's literal evidence (commands, exit codes, exact failures),
   the reviewer's findings with their original severity, every checkbox still
   open and every deviation from the plan, uncompressed. Use the template in
   `assets/evidence-pack-template.md`. The known failure mode of this level is
   the summary that loses a nuance, and compressing evidence away is how it
   happens.
6. **Re-verify without shrinking.** Cross-check each front's pack against the
   global criteria and read the critical evidence directly — failures and High
   findings — instead of trusting the sub's synthesis. If a pack does not
   settle a point, ask for the evidence, not for another conclusion. See the
   `verify-report` skill.
7. **Close the escalation.** At task close, record in PLAN.md §9 whether
   escalating paid off: the margin actually gained, the overhead in tokens and
   summaries, and any nuance lost between a front and the final report. With
   the user's approval decide whether each sub's definition is saved as a
   reusable template or deleted. A task where it did not pay off is evidence
   against escalating the next similar one.

## Running the validator

You have no shell by design, so you do not run the validator yourself. Delegate
the run to the tester — the base role with shell — as a short verification
delegation: the script path (`scripts/check-escalation.py`), the PLAN.md file
to check, and the exact command
(`python3 scripts/check-escalation.py <plan-file> [--pack <pack-file>]`).
The tester returns the exit code and the literal output. Wait for that evidence
before creating a sub-orchestrator. A non-zero exit is stop-and-fix: complete
the record and re-run; never escalate past a failing validator.

What the validator checks:

- (a) PLAN.md §9 records the escalation check: the four triggers, each with
  its evidence, and the decision whether to escalate.
- (b) When escalating: the fronts are named, one sub-orchestrator per front, a
  sub-plan link per front, and the guardrails are in the record.
- (c) With `--pack`: the evidence pack is complete — synthesis, tester
  evidence (commands and exit codes), reviewer findings with severity, open
  checkboxes, and deviations from the plan.

The validator is the authority over its paraphrase: when this skill's prose and
the validator's checks differ, the validator governs — prose describes the
check; the executable check decides it.

Exit 0 prints what was verified. A non-zero exit lists each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them,
and the tester reports each one by hand: the four triggers with their evidence
in PLAN.md §9 and the decision; when escalating, fronts, one sub per front,
sub-plan links and guardrails; for a pack, synthesis, tester evidence,
reviewer findings with severity, open checkboxes and deviations. A check done
by hand has the same stop-and-fix rule as the script.

## Evaluation

- Should fire: a Tier 3 task with 3 disjoint fronts, each needing its own
  implement → test → review cycle, where direct delegation would overflow
  synthesis capacity and the cost is justified in writing.
- Should fire: a Tier 2 task with 4 independent subsystems and a written
  cost justification, where the principal cannot re-verify all fronts directly.
- Should fire: closing a task that escalated — record whether it paid off,
  what it cost and what nuance was lost.
- Near-miss (must NOT fire): a large Tier 3 project with a single front, or a
  task with 3 fronts where one front fits in a single direct brief — escalate
  nothing; delegate directly.

## Limits

The validator checks the form and completeness of the record, not whether the
triggers are truly met: it cannot tell a genuinely independent front from a
merely large one, or whether the cost justification is honest. Judging the
fronts, the capacity and the payoff remains yours.
