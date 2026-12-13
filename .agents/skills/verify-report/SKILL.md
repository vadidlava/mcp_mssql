---
name: verify-report
description: Re-verify a subagent's report from evidence before ticking any PLAN.md box. Load when a subagent returns a report, and before marking any PLAN.md box: re-read the diff, have the tester re-run the affected tests, check every file:line citation, recount every number from the artifact, measure when two sources contradict, read both files when a claim asserts a relation between them, and report discrepancies with evidence.
---

# Verify-report

## When to load

Load this skill BEFORE ticking any PLAN.md box, and whenever a subagent returns a
report — a coder's "done", a tester's evidence, a reviewer's findings, or a
sub-orchestrator's evidence pack. A report is a claim until this procedure has
checked it; no box is ever ticked on a claim alone.

## Procedure

1. **Re-read the diff.** Read the actual change yourself, in full, against the
   requirements. The diff is the work; the report is only a story about the work.
2. **Have the tester re-run the affected tests and read the literal output.** Ask
   the tester to run the affected commands again and return the exact command, the
   exit code, the pass/fail counts and the literal failures. Read that output
   yourself — never accept "tests pass" without it.
3. **Check every `file:line` citation by reading the file at that line.** Open each
   cited file and read the cited line. A citation whose file or line does not exist
   is a failed check, not a detail. Use the validator's `citations` mode for the
   mechanical part of this step (see below); the reading itself is yours.
4. **Recount every number from the artifact or the CLI — never repeat a subagent's
   count.** If the report says "25 of 38 tasks done", count the tasks in the task
   list yourself. If it says "3 failures", count them in the test output. Use the
   validator's `recount` mode for the mechanical part of this step.
5. **Compare the report's claims with what you read.** For each claim — contract,
   status code, behaviour, count — ask: does the diff, the test output, or the cited
   line actually say this? A claim that matches its citation in form but not in
   meaning still fails. WHEN TWO SOURCES CONTRADICT, MEASURE — do not resolve a contradiction between documents by choosing the more plausible one; run the check that decides it and record the measurement. When a claim asserts a relation between two files — copy, duplicate, supersedes, backup — read both files; a third document's word about the relation is not evidence. A re-verification that finds a PLAN.md row rewritten in place — instead of corrected by a correction entry citing the old row — reports it as a discrepancy: recorded evidence is never rewritten in place or deleted. Compare the plan against itself: every requirement the plan states in one section appears in the section that implements it, with the same artifact and the same terms — a requirement named in one section and absent, or different, in another is a failed conformance pass, corrected before the plan is presented to the user. Run the mechanical part of this check through the validator's `self-conformance` mode (see below); the semantic reading — same artifact, same terms — is still yours.
6. **Report discrepancies with evidence.** Each discrepancy names the `file:line`
   and the real value found there (for example: the report cites
   `src/definition/codestatus.js:9` for "SUCCESS = 3", but line 9 reads
   `UNKNOWN: 9` and SUCCESS is 0 on another line). No discrepancy is reported
   without the evidence next to it.
7. **Never tick a box on a claim alone.** If the evidence does not settle a point,
   re-delegate that check — to the tester for a command or a count, to the reviewer
   for a finding — instead of running it yourself or marking the box. You have no
   shell; running the check is the tester's concrete task.

## Running the validators

You have no shell by design, so you do not run the validator yourself. Delegate the
run to the tester — the base role with shell — as a short verification delegation:
the script path (`scripts/validate-report.py`), the file to check, and the exact
command. The tester returns the exit code and the literal output. Wait for that
evidence before ticking anything. A non-zero exit is stop-and-fix: correct the
report or re-delegate the check; never tick past a failing validator.

The script has four modes:

- `citations <report-file>` — extracts every `file:line` citation from the report and
  checks that each one exists (the file exists and has at least that line). It
  fails if the report has no citations at all: a report without `file:line`
  evidence cannot be verified. Exit 0 prints how many citations were verified;
  a non-zero exit lists each missing citation.
- `recount --artifact <file> --pattern <regex> --reported <n>
  [--checked-pattern <regex>]` — counts the lines of the artifact matching the
  pattern and compares the count with the reported number. With `--checked-pattern`
  it counts the marked subset too, and the reported number is compared against
  that subset (the main pattern count is printed as the total for context).
  How to choose the pattern: count matching LINES, one per item. For a task list,
  all tasks are `^- \[[ x]\]` and done tasks are `^- \[x\]`; for a test run, one
  pattern per outcome you need to recount. The pattern is a regular expression;
  quote it so the shell does not expand it.
- `plan-guard --before <file> --after <file>` — compares a PLAN.md before and
  after an edit and fails if any existing line outside the new append changed
  without a correction entry citing the old row. New entries are appended; an
  existing row is corrected only by adding a correction entry that cites the old
  row. Exit 0 prints that the plan is append-only; a non-zero exit lists each
  changed row with no citing correction entry.
- `self-conformance <plan-file>` — checks a PLAN.md against itself, mechanically, using only the template's own structure and rules: sections 0–12 present in order with the template's headers; every §4 step naming its workflow stage (`stage:`) and owner (`owner:`) with a `Done when:` clause; every file path named in §4 appearing in §3 Evidence; every §5 criterion covering the §4 steps it checks (`covers:` — a step's ID is its number, e.g. 4.1); and, when §0 detects a framework, every §4 step carrying its framework change and task (`change: <slug> task: <slug>`), with the cited change matching the §0 link; §0 carrying the first-contact record (a `First contact:` line with its date and the definition version, and the stack, work-definition system, team evaluated and workflow detections each marked `[x]`); and §10 carrying a valid latest task state (`pending` / `in progress` / `blocked` / `done`) with its `updated:` date. It is the mechanical subset of check (5) in step 5: it does not check the semantic reading (same artifact, same terms) — that stays your reading — and it does not judge whether a cited change/task are the right ones, or whether a criterion's wording matches its steps. Exit 0 prints how many sections, steps and criteria were checked; a non-zero exit lists each failure.

The validator is the authority over its paraphrase: when this skill's prose and
the validator's checks differ, the validator governs — prose describes the check;
the executable check decides it.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them, and
the tester reports each one by hand: read each cited file at its cited line; count
the matching lines in the artifact yourself and compare with the reported number;
diff the PLAN.md before and after an edit and confirm no existing row changed
without a correction entry citing the old row; check the plan against itself by hand: sections 0–12 present in order, every §4 step naming its stage and owner with a Done when clause, every file named in §4 appearing in §3, every §5 criterion covering the §4 steps it checks (covers:), and, when §0 detects a framework, every §4 step carrying its framework change and task (change: / task:) with the cited change matching the §0 link; §0 carrying the first-contact record (dated, with the definition version and the four detections marked [x]); and §10 carrying a valid latest task state with its updated: date.
A check done by hand has the same stop-and-fix rule as the script.

## Limits

The validator checks that a cited `file:line` exists, not that the claim about it
is true; a plausible invention with a real citation still needs your reading in
steps 1 and 5. It counts matching lines; it does not judge whether the pattern you
chose counts the right thing — a wrong pattern gives a confidently wrong count, so
choose the pattern from the artifact's actual format. Whether a test failure
invalidates a report is judgement, not counting.
