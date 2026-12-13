---
name: authoring-fixtures
description: Authors test fixtures for a skill's or workflow's validator, one fixture per new rule or case, each varying exactly one thing from a passing case, and records its expected outcome in the self-test manifest. Use when a new validator rule or case needs a fixture, or when the coder repeatedly fails at authoring fixtures. Triggers: new fixture, test fixture, self-test manifest. Do not use for writing the rule, the skill prose, the workflow definition or the validator's code, and never change the validator to make a fixture pass.
---

# Authoring-fixtures

## When to load

Load this skill when a validator gains a new rule or case and needs its
fixture, or when fixture authoring is the work itself. The fixture-author
role uses it when generated; when the role does not exist, the coder uses it.
It does not judge whether the rule is correct, only whether the case tests it.

## Procedure

0. **Check this skill's tool demands against your permissions before using it.**
   This skill asks you to write fixture files and manifest entries and to have
   the tester run the validators on them. If a write requires a tool or a path
   outside your permission scope, do not silently degrade to an unverified
   check: route it through the role that owns that scope, or record the
   conflict and ask the user.
1. **Start from a passing case.** Copy the nearest fixture that passes and
   vary exactly one thing from it: one missing field, one extra item, one
   changed value. One mutation per test case — a fixture that varies two
   things cannot say which one the validator caught.
2. **Name what the fixture tests.** The fixture file names the rule or case it
   covers, in its first lines, so a failing run points at the rule, not at a
   filename.
3. **Record its expected outcome in the self-test manifest.** Every fixture
   gets one manifest entry with its expected result — `pass` or `fail` — and
   what it tests. The manifest entry format is:
   `- <fixture-path> — expected: pass|fail — <rule or case it tests>`
   A fixture without a manifest entry does not exist as a test.
4. **Run the validator suite, through the tester.** The main validation of a
   fixture is the existing validator suites: run each fixture through its
   validator and confirm it produces exactly its registered result — a
   passing fixture passes, a failing fixture fails with the expected failure.
   If fixture and validator disagree, report the disagreement to the
   orchestrator with the evidence; never change the validator to make a
   fixture pass, and never change the fixture to hide a real failure.
5. **Run the manifest checker.** See below. A manifest entry with no expected
   result, or pointing at a file that does not exist, is stop-and-fix.
6. **Write only fixture files and manifest entries.** Never write or change
   the rule, the skill's prose, the workflow definition, or the validator's
   code. The coder writes the validator and the skill; the tester runs the
   tests and reports; the fixture-author only writes the cases.

## Running the validators

You have no shell by design, so you do not run a validator yourself. Delegate
each run to the tester — the base role with shell — as a short verification
delegation: the script path, the file to check, and the exact command. The
tester returns the exit code and the literal output. Wait for that evidence
before recording a fixture as done. A non-zero exit where a pass was expected
is stop-and-fix; a zero exit where a fail was expected is stop-and-fix too.

- Manifest checker: `python3 scripts/check-manifest.py <manifest-file>`
  (fixture paths in the manifest resolve against the manifest's directory
  first, then the working directory). It checks that every manifest entry has
  an expected result (`pass` or `fail`) and that the fixture file exists.
- The skill's own validators: run each existing validator over its fixtures
  (for example the `briefing`, `verify-report` and `evaluate-team` validators
  over their `scripts/fixtures/`), and confirm every fixture produces its
  registered result.

The validator is the authority over its paraphrase: when this skill's prose and
a validator's checks differ, the validator governs — prose describes the
check; the executable check decides it.

Exit 0 prints what was verified. A non-zero exit lists each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them,
and the tester reports each one by hand: every manifest entry carries an
expected result and its fixture file exists; every fixture run through its
validator produces its registered result. A check done by hand has the same
stop-and-fix rule as the script.

## Evaluation

- Should fire: a validator gains a new rule (for example a new check on a
  brief) and needs one fixture per new case, each varying one thing from a
  passing case.
- Should fire: the coder repeatedly fails at authoring fixtures — the work
  moves to a fixture-author using this skill.
- Should fire: a fixture and its validator disagree — record the disagreement
  with evidence instead of changing either side to force agreement.
- Near-miss (must NOT fire): writing the validator itself, changing a skill's
  prose, or fixing a rule the fixture exposed — that is the coder's work, not
  fixture authoring.

## Limits

The manifest checker verifies form — an expected result recorded, a file that
exists — not whether the fixture actually tests its rule, or whether it varies
exactly one thing from a passing case. That judgement is the author's. The
suites are the real test: a fixture that produces the wrong result when run
has failed, whatever the manifest says.
