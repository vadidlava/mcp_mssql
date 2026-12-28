---
name: reviewing-code
description: Reviews a code diff against the plan's acceptance criteria, the tester's evidence and the project's detected conventions, and reports findings by severity with file:line evidence, without editing files. Use when a reviewer must review a finished diff, after the tester reports, or when asked whether a change is ready. Triggers: review the diff, code review, quality review. Do not use for writing or fixing code, for architecture decisions, or for re-running the build or test suite.
---

# Reviewing code

## When to load

Load before reviewing a finished diff — the reviewer loads it on every
review, and a generated security reviewer loads
`references/security-checklist.md` from it. Read-only: never edit, commit
or push code, and never approve or merge.

## Inputs

- The final diff (only the diff — re-discover context by reading it).
- `PLAN.md` §5 (acceptance criteria) and the tester's evidence report
  (commands, exit codes, failures).
- The project's detected conventions, per the per-project file.

## Workflow

Copy this checklist into your reply and check each item off as you go:

- [ ] 0. **Machine gate (verify, do not re-review).** Formatter, linter,
  type checker, tests and dependency scan are green in CI. If any
  failed, stop and return the change to the author.
- [ ] 1. **Review in Google's priority order** — design, functionality,
  complexity, tests, naming, comments, style, consistency, documentation
  — with the test of each area in `references/review-criteria.md`.
- [ ] 2. **Check the five quality criteria** (§10.1): follows the
  project's detected conventions; reads clearly; adds no duplication or
  dead code; handles errors explicitly; fits the surrounding patterns.
- [ ] 3. **Apply the best-practices checklist** in
  `references/review-criteria.md` (SOLID, DRY, KISS/YAGNI, naming, small
  functions, explicit errors, no magic numbers, comments that explain
  why, documentation). This is the best-practices review, executed by
  the reviewer — not a separate role.
- [ ] 4. **Security pass** — read `references/security-checklist.md` and
  work through the OWASP 14 categories the changed files touch, tracing
  untrusted data source → sink. A dedicated security review, when the
  project has a security reviewer, belongs to that role.
- [ ] 5. **Gaps pass** — deliberately check what reviewers most often
  miss: error paths, idempotency/retries, partial writes and transaction
  boundaries, N+1 queries and data volume, authorisation (distinct from
  authentication) on every new path, business-logic edge cases,
  operability. See `references/review-criteria.md`.
- [ ] 6. **Verify each finding before reporting it** — confirm it against
  the actual code and quote `file:line`. Drop anything you cannot
  evidence. Do not report style nits the linter already enforces, and do
  not re-litigate the plan — flag deviations *from* it. If a finding
  needs an architecture, boundary, contract or API decision, name it and
  escalate it to the orchestrator instead of deciding it yourself.
- [ ] 7. **Write the report** — fill in `assets/review-template.md`
  exactly (same headings, same order). Findings sorted Critical → High →
  Medium → Low → Nit; verdict Approve / Approve with nits / Request
  changes / Block; compliment specific good work. Then run the validator
  and fix the report — never the reviewed code — until it passes.

## What is mechanizable, what stays judgement

- Mechanizable: the machine gate, the report format (the validator),
  whether a cited `file:line` exists. Automate these.
- Judgement (yours, never the validator's): severity, design, whether
  the behaviour is good for users, whether a test is meaningful, security
  at trust boundaries, trade-offs and contract decisions. Code review is
  high-freedom: the checklist is a safety net, not a mechanical exercise.

## Attribution — read before citing anything

- **Severities Critical/High/Medium/Low are a TEAM CONVENTION**, not a
  Google or OWASP standard: Google standardises only `Nit:` /
  `Optional:` / `FYI:` labels, and no official output-format standard
  exists. Never present them as Google's or OWASP's.
- **OS portability is a TEAM-DEFINED CHECK**, not a sourced standard.
- **No coverage percentage is authoritative**; require appropriate,
  well-designed tests, not a number. SOLID/DRY items are practitioner
  consensus, not a verified primary standard.

## Running the validator

You have no shell by design; delegate the run to the tester — the base
role with shell — as a short verification delegation: the script path
(`scripts/check-review.py`), the review file, and the exact command
(`python3 scripts/check-review.py <review-file> [--root <dir>]`). The
tester returns the exit code and the literal output. A non-zero exit is
stop-and-fix: correct the report and re-run; never deliver past a failing
validator. What it checks: a Summary with one of the four verdicts; every
finding heading as `[Severity] Category — file:line` with a valid
severity; every finding with a `- Why:` evidence line (Critical/High also
need `- Fix:` and `- Repro:`); findings sorted by severity, then file,
then line; every empty tier stated as `None at <Tier>`; with `--root`,
every cited file exists and reaches the cited line. The validator is the
authority over its paraphrase: when this skill's prose and the validator's
checks differ, the validator governs. Exit 0 prints
`OK: N findings verified, verdict <V>`; a non-zero exit lists each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of
them, and the tester reports each one by hand. A check done by hand has
the same stop-and-fix rule as the script.

## Evaluation

Description trigger — should fire: (1) "Review this diff before we merge
it." (2) "Is this change ready to ship?" Near-miss — must NOT fire:
"Fix the failing test in this diff." (writing/fixing code, not reviewing;
the reviewer is read-only.) Validator fixtures (`scripts/fixtures/`, run
with `--root fixtures/`): `review-pass.md` passes; `review-no-severity-fail.md`
(one mutation: a finding without severity); `review-no-file-line-fail.md`
(one mutation: a finding without `file:line`); `review-no-evidence-fail.md`
(one mutation: a finding without its `- Why:` evidence line).

## Limits

The validator checks form, not judgement: it cannot tell a justified High
from an inflated one, or whether the right areas were checked. Whether a
finding is real, and its severity, remain yours. It checks that a cited
`file:line` exists (with `--root`), not that the claim about it is true.
