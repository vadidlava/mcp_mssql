---
name: briefing
description: Write a delegation brief a subagent can execute as written. Load before writing any delegation brief: read the pieces first, contrast sources with code winning over docs, cite the design, cite only current state, name third-party components and their docs, write the 7 elements, keep at most 6 verifiable items, and validate the brief through the tester before launching it.
---

# Briefing

## When to load

Load this skill BEFORE writing any delegation brief — for a coder, tester, reviewer,
specialist, or sub-orchestrator front brief. Do not write the brief first and load the
skill afterwards: the checks below shape the brief while it is written.

## Procedure

0. **Check this skill's tool demands against your permissions before using it.**
   This skill asks you to write the brief file and have the tester run the
   validator on it. If writing the file, or any other step of this skill,
   requires a tool, a write, or a path outside your permission scope, do not
   silently degrade to a manual check: route the write through the role that
   owns that scope, or record the conflict and ask the user. A silent
   downgrade from a validated check to an unverified manual one is a named
   failure.
1. **Read the pieces first.** Before writing one line of the brief, read what the task
   touches: the middleware, the error handlers, the routes, the models, the design or
   contract, the per-project file, and the conventions the project actually follows. On a new project the pieces may be the requirements and the architecture as defined so far, not code.
   Name every piece you read in the brief's "Pieces read" block, as `file:line`.
   TRANSCRIBE, DON'T DELEGATE DISCOVERY — the brief transcribes what you read
   here, with `file:line` citations. A brief that asks the subagent to read a
   large body to find out what to do is an uncalibrated brief: either read it
   first and then brief the implementation, or split the work so the discovery
   is its own briefed step. Discovery disguised as implementation exhausts the
   step budget without writing anything.
2. **Contrast the sources: code wins over docs.** If the docs and the code disagree,
   the code is what runs. Never follow the doc silently: record the conflict in PLAN.md
   (what the doc says, what the code does, which one the brief follows) and brief from
   the code. When the project is new and there is no code yet, the defined requirements and architecture are the source: brief from them, and code wins only once code exists.
3. **Cite the design verbatim in the brief.** Quote the contract, the status codes and
   the rules the task must follow — in the brief's "Design cited" block — instead of
   paraphrasing them. A rule the brief only alludes to is a rule the subagent will guess.
4. **Name the third-party components and their docs.** Each brief names the components
   the task touches, with their versions, and requires the implementer to read their
   official documentation for that version before writing code. If the documentation
   cannot be found, the subagent reports the gap instead of inventing, and you ask the
   user which documentation to follow.
5. **Cite the exact convention.** When the project has a convention for this kind of
   change, cite it exactly (file:line in the per-project file or in the code) instead
   of describing it from memory.
6. **Never cite stale state in a brief.** Never cite repository or task-list state from memory or
   from before a write in the same task; cite the most recent evidence with its moment, or require
   the specialist to derive the state itself and declare it.
7. **Write the 7 elements.** Every brief carries all seven, every time: (1) TASK — one
   objective; (2) EXPECTED OUTCOME; (3) REQUIRED SKILLS; (4) REQUIRED TOOLS — an
   explicit whitelist; (5) MUST DO; (6) MUST NOT DO; (7) CONTEXT (files, patterns,
   references — including the plan's accumulated learnings from PLAN.md section 11).
   A brief missing an element goes back to drafting, never launched as-is. Use the
   template in `assets/brief-template.md` as the skeleton.
8. **Verifiable items: at most 6 — count before launching.** Each item is one line
   `- [ ] ...` in the "Verifiable items (max 6)" block, and each one must be checkable
   against evidence (a command, a diff, a finding) rather than against an opinion.
   Count the items before launching: if there are more than 6, split the work into
   phases or trim the checks — never overload one call. A brief's checks must fit the
   subagent's step budget with margin. A brief that asks the subagent to read a
   large body to find out what to do is uncalibrated, however few its items: the
   discovery test is step 1, not the item count.
9. **Run the validator through the tester before launching.** See below. A validator
   that fails is stop-and-fix, never launch.

## The brief template

`assets/brief-template.md` is the skeleton: the 7 element headings, a
"Verifiable items (max 6)" block where each item is one `- [ ] ...` line, a
"Pieces read" block (`file:line` per piece), and a "Design cited" block. Fill it in;
do not invent extra sections that hide a missing element.

## Running the validator

You have no shell by design, so you do not run the validator yourself. Delegate the
run to the tester — the base role with shell — as a short verification delegation:
the script path (`scripts/validate-brief.py`), the brief file to check, and the exact
command (`python3 scripts/validate-brief.py <brief-file>`; the script also accepts the
brief on stdin). The tester returns the exit code and the literal output. Wait for
that evidence before launching the brief. A non-zero exit is stop-and-fix: correct
the brief and re-run; never launch past a failing validator.

What the validator checks:

- (a) The "Verifiable items" block exists and its `- [ ]` lines number at most 6.
  It fails if the block is missing, and fails if the count is over 6.
- (b) Every `file:line` citation in the brief exists: the file exists and has at
  least that line. Paths resolve against the working directory first, then against
  the brief file's own directory.
- (c) The brief contains all 7 element headings. It fails listing which one is missing.
- (d) The brief does not ask for discovery: every file the brief asks the subagent
  to read appears in the brief's "Pieces read" block (already read by you). A file
  asked to be read that is not listed there is flagged as discovery, not transcription.

The validator is the authority over its paraphrase: when this skill's prose and
the validator's checks differ, the validator governs — prose describes the check;
the executable check decides it.

Exit 0 prints `OK: N verifiable items, M citations verified`. A non-zero exit lists
each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them, and the
tester reports each one by hand: count the `- [ ]` lines in the "Verifiable items"
block (at most 6, block present); read each cited file at its cited line and confirm
the file exists and reaches that line; confirm all 7 element headings are present;
confirm every file the brief asks the subagent to read is listed in the brief's
"Pieces read" block.
A check done by hand has the same stop-and-fix rule as the script.

## Limits

The validator checks form, not judgement. It counts items; it does not judge whether
the work is well split into those items. It checks that a cited `file:line` exists;
it does not check that the claim made about that line is true, or that the right
pieces were read. Its discovery check is form too: it flags a file asked to be
read that is not in "Pieces read"; it does not judge whether the body asked to be
read is large. Choosing the pieces, resolving a code-versus-docs conflict, and
splitting the work remain yours.
