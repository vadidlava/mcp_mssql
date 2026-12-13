# Validation gap — managing-roster

## The gap

This skill has no executable validator. The approved proposal for a
create/modify/delete lives in the conversation with the user, not in a file,
so no script can compare a created agent definition against it. This is the
only skill of the v43 set without a mechanical feedback loop (a validator
script plus fixtures that fail first), and the gap is recorded here rather
than hidden.

## Compensation

The mandatory read-back in step 4 of `SKILL.md` is the validation: after
creating a definition, the orchestrator reads the file back field by field
against the approved proposal — name, description, instructions, least
privilege, step limit — using the checklist in
`assets/agent-definition-template.md`, before any delegation to the created
role. A file that differs from its proposal is corrected first.

## Worked fixtures

`assets/fixtures/` holds the two worked cases the read-back is exercised
against:

- `definition-pass.md` — the created definition matches its approved proposal
  on all five fields; the read-back passes.
- `definition-mismatch.md` — the created definition differs from its approved
  proposal (description widened, step limit raised); the read-back fails on
  those two fields and the definition must be corrected before use.

## What would close the gap

A machine-readable proposal: if the approved proposal were written to a file
(e.g. the template filled in and stored with the plan) before the definition
is created, a validator could compare the two files field by field. Until the
design adopts that, the read-back stays manual and this note stays.
