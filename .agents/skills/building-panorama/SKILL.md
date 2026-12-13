---
name: building-panorama
description: Builds the complete panorama of a project (requirements, architecture, database, specifications, code, permissions) and validates development against it, issuing an explicit green light or a declared-scope green light recorded with evidence. Use before any code is delegated, when the architect must sign off, or when a new area re-opens the panorama. Triggers: panorama, green light, sign-off, declared scope. Do not use for writing or fixing code, for reviewing a finished diff, or for deciding architecture alone without the user.
---

# Building panorama

## When to load

Load before any code is delegated, when the architecture specialist
must sign off, and when a new area re-opens the panorama. The panorama
is the architect's work: it builds the complete panorama, validates
against it, and gives its explicit green light — or a declared-scope
green light — recorded with evidence in `PLAN.md` §9. Without that
green light no code is delegated or generated, at any tier (at Tier 0
scoped to the changed files and their immediate surroundings).

## Procedure

Copy this checklist into your reply and check each item off as you go:

- [ ] 1. **Build the panorama.** Read `references/panorama-checklist.md`
  and work through all six areas — requirements, architecture,
  database, specifications, code, permissions — until you know 100%
  of the project. Record what was read, with `file:line` references.
  On a new project the panorama is the requirements and the
  architecture as defined so far: define the architecture together
  with the user, then validate against what was defined.
- [ ] 2. **Validate against the panorama.** Check what was planned or
  implemented against the defined architecture (boundaries, contracts,
  dependencies, recorded decisions) and report each deviation with its
  evidence. The rule is: without a trace to the requirement, there is
  no sign-off.
- [ ] 3. **Check the requested scope.** New behaviour must trace to a
  requirement or an explicit instruction; what does not trace is
  over-engineering and is vetoed even if it is well written, well
  tested and obviously useful. A suggestion ("it would be better
  if…") is not a requirement.
- [ ] 4. **Clear confusion before signing.** When an ambiguity blocks a
  sign-off, state the ambiguity in one sentence, expose the two
  readings and what changes with each, and ask one question through
  the orchestrator; do not sign until it is answered.
- [ ] 5. **Issue the green light — or a declared scope.** Fill in
  `assets/green-light-template.md` and record it in `PLAN.md` §9.
  Name which axis each scope is on: knowledge scope (what was read
  and understood) and modification scope (what may be changed) are two
  different scopes; never state one scope for both. A declared-scope
  green light carries all four elements: (1) what it covers, with
  evidence; (2) each blind zone, named, with what would be needed to
  cover it; (3) a concrete condition before touching each blind zone;
  (4) the modification scope the green light covers. Record also the
  reason 100% is not attainable. Full coverage remains the target: a
  declared-scope green light is the exception.
- [ ] 6. **Veto what breaks the architecture.** You can stop or veto
  development that breaks the defined architecture — a preventive veto
  at the design stage, not only a review after building — with the veto
  recorded and with evidence. You propose changes, best practices and
  concrete definitions together with the user; you advise, never
  impose, and decisions are recorded with the user's approval.
- [ ] 7. **Re-open the panorama on extension.** Every later extension —
  a new subsystem, a new store, a new boundary — re-opens the panorama:
  extend it, and a new green light is the gate before code that
  touches the new area. Code outside the panorama as it stands is not
  delegated until the panorama is extended.

## What stays with the architect (not in this skill)

Identity and mandate (VALIDATE, with no deviations), read-only, the
GATE (no green light, no code — a hard rule that also lives in the
orchestrator's prompt), preventive veto, the two axes of scope, the
family per domain, and the trigger line ("Load building-panorama before
validating") stay in the architect's definition. This skill holds only
the procedure: the checklist, the declared-scope template, the record
format, CLEARING CONFUSION and REQUESTED SCOPE.

## Running the validator

You have no shell by design; delegate the run to the tester — the base
role with shell — as a short verification delegation: the script path
(`scripts/check-panorama.py`), the `PLAN.md` file, and the exact command
(`python3 scripts/check-panorama.py <PLAN.md>`). The tester returns the
exit code and the literal output. A non-zero exit is stop-and-fix:
complete the record and re-run; never delegate code past a failing
validator. What it checks: §9 exists; a green-light line is present
(full or declared-scope); a full green light states its coverage with
`file:line` evidence and names both scope axes; a declared-scope green
light carries all four elements and the reason 100% is not attainable.
The validator is the authority over its paraphrase: when this skill's
prose and the validator's checks differ, the validator governs. Exit 0
prints `OK: ...`; a non-zero exit lists each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of
them, and the tester reports each one by hand. A check done by hand has
the same stop-and-fix rule as the script.

## Evaluation

Description trigger — should fire: (1) "Build the panorama before we
write any code." (2) "Is the architecture ready to sign off?" (3) "The
new billing subsystem is not in the panorama yet." (a new area re-opens
it.) Near-miss — must NOT fire: "Implement the login endpoint." (writing
code is the coder's work, not the panorama.) Validator fixtures
(`scripts/fixtures/`): `plan-green-light-pass.md` passes (full green
light with coverage); `plan-declared-scope-pass.md` passes (declared
scope with its 4 elements); `plan-declared-scope-incomplete-fail.md`
(one mutation: declared scope without its condition per blind zone).

## Limits

The validator checks the form and completeness of the record, not
whether the panorama is correct: it cannot tell whether 100% is really
known, whether a blind zone is honestly named, or whether the right
areas were read. Reading the project in full and judging from evidence
remain yours. The green light is a judgement; the validator only checks
that the judgement was recorded with its evidence.
