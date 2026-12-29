# Evidence pack — <front name>

A sub-orchestrator returns this pack, not a summary. Every section is
required; an empty section is written as "none", never omitted. Do not
compress evidence away: the summary that loses a nuance is this level's
known failure mode.

## Synthesis

<What the front achieved, in the sub-orchestrator's own words, against the
front brief's acceptance criteria.>

## Tester evidence

<The tester's literal evidence, verbatim: each command run, its exit code,
and its literal failures. Not "tests pass".>

- Command: `<command>` — exit code: <n>
- Failures (literal): <exact failure output, or "none">

## Reviewer findings

<The reviewer's findings with their original severity, uncompressed.>

- <severity: Critical / High / Medium / Low> — <file:line> — <finding>

## Open checkboxes

<Every checkbox still open in the front's sub-plan, with its step id.>

- [ ] <step id> — <what is still open>

## Deviations from the plan

<Every deviation from the front brief and the global plan, with its evidence.
Write "none" when there are none — do not leave the section out.>

- <deviation> — evidence: <file:line or command output>
