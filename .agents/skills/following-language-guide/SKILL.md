---
name: following-language-guide
description: Consults the official coding guide of the project's language and version before writing code, and writes with its current features instead of legacy patterns. Use when a coder is about to write code in a named language and version, or when a reviewer must check code against that guide. Triggers: language guide, coding guide, ES6+, current language features. Do not use for choosing the language or version, for architecture decisions, or when no language and version are fixed in the brief.
---

# Following-language-guide

## When to load

Load this skill before writing code, when the brief or PLAN.md fixes a
language and a version — for example JavaScript ES6+ — and the code must use
that version's current features. The language and version are decided
elsewhere (the brief, the plan, the per-project file); this skill only says
how to follow the guide for them.

## Procedure

0. **Check this skill's tool demands against your permissions before using it.**
   This skill asks you to read the language's official documentation and to
   have the tester run the validator on the brief. If a read or a run requires
   a tool or a path outside your permission scope, do not silently degrade to
   an unverified check: route it through the role that owns that scope, or
   record the conflict and ask the user.
1. **Read the language and version from the brief or PLAN.md.** The brief must
   name both — the language (for example JavaScript) and the version the
   project uses (for example ES2022, ES6+ as the floor). If either is missing,
   stop: the brief goes back to drafting. No language or version is guessed
   from the code or from memory.
2. **Locate the language's official guide for that version.** The official
   documentation of the language itself — its own documentation site or its
   specification — for the version fixed in step 1. How to find it, for any
   language: start from the reference the brief or the per-project file gives;
   otherwise use the documentation published by the language's own project or
   standards body, found through its official site. Never invent a URL and
   never cite a guide you have not read: no canonical URL is fixed here,
   because the language and the version change per project. If no official
   guide can be found for that version, stop and report the gap — the
   orchestrator asks the user which documentation to follow — instead of
   writing code from a remembered pattern.
3. **Read the relevant sections before writing code.** Read the guide's
   sections for the features the task touches (syntax, standard library,
   idioms, deprecated patterns). A feature the guide marks deprecated or
   superseded is not used where the guide provides a current one.
4. **Write with the version's current features, not legacy patterns.** Use
   what the guide offers for this version; do not fall back to an older
   pattern because it is familiar. When the guide and the project's detected
   conventions disagree, the code wins over the guide only where the project
   has an explicit, recorded convention — record the conflict in the brief.
5. **Let the reviewer verify against the same guide.** The reviewer checks the
   result against the language guide named in the brief — the same guide, the
   same version — as part of the code review (see the `reviewing-code` skill,
   which holds the review procedure; this skill does not duplicate its
   criteria). A finding that the code uses a legacy pattern where the guide
   provides a current one is a review finding with its evidence.

## Running the validator

You have no shell by design, so you do not run the validator yourself. Delegate
the run to the tester — the base role with shell — as a short verification
delegation: the script path (`scripts/check-language-guide.py`), the brief or
PLAN.md file to check, and the exact command
(`python3 scripts/check-language-guide.py <brief-or-plan-file>`). The tester
returns the exit code and the literal output. Wait for that evidence before
launching the brief. A non-zero exit is stop-and-fix: complete the brief and
re-run; never launch past a failing validator.

What the validator checks in the file's "Language guide" block:

- (a) The block exists and names the language.
- (b) It names the version the project uses.
- (c) It references the language's official documentation for that version.

The validator is the authority over its paraphrase: when this skill's prose and
the validator's checks differ, the validator governs — prose describes the
check; the executable check decides it.

Exit 0 prints what was verified. A non-zero exit lists each failure.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them,
and the tester reports each one by hand: the "Language guide" block names the
language, names the version, and references the official documentation for
that version. A check done by hand has the same stop-and-fix rule as the
script.

## Evaluation

- Should fire: a coder is about to write JavaScript and the brief fixes
  ES2022 with a reference to the official guide — read it first, then write
  with ES2022 features.
- Should fire: a reviewer checks a diff and the brief names the language,
  version and guide — verify the code against that guide.
- Should fire: the brief names a language and version but no official guide
  can be found — stop and report the gap instead of inventing a URL.
- Near-miss (must NOT fire): choosing which language or version the project
  should use, or deciding the architecture — that is planning, not following
  a guide.

## Limits

The validator checks form — language named, version named, official
documentation referenced — not whether the guide was actually read, whether
the URL is the right one, or whether the code follows it. Reading the guide
and judging the code against it remain the coder's and the reviewer's work.
