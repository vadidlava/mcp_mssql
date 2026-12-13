# Review criteria

Contents: severity rubric (team convention) · Google's priority order ·
the five quality criteria · best-practices checklist · the gaps reviewers
most often miss · what is mechanizable and what stays judgement.

## Severity rubric — TEAM CONVENTION, not a standard

No official output-format standard exists. Google standardises only the
comment labels `Nit:` / `Optional:` / `FYI:` (see below). OWASP prescribes
no report format. Critical / High / Medium / Low are this team's convention
for the report; never present them as Google's or OWASP's.

- **Critical** — will cause data loss, a security breach or an outage in
  production; must fix before merge (injection, auth bypass, hardcoded
  secret, unhandled exception on the happy path, data-corrupting migration).
- **High** — a correctness bug or vulnerability under realistic conditions;
  fix before merge (off-by-one on a boundary, null dereference on common
  input, race on shared state, missing input validation).
- **Medium** — a bug under uncommon conditions or a real maintainability
  problem; fix soon (edge case on empty input, N+1 query, missing test for
  a new branch).
- **Low** — minor, low blast radius (inconsistent naming, redundant code,
  missing documentation).
- **Nit** — style or preference, non-blocking. Google's labels for
  non-blocking comments: `Nit:` (minor, author may ignore), `Optional:` /
  `Consider:` (a good idea, not required), `FYI:` (no action expected in
  this change).

Every finding needs exactly one severity, a `file:line`, a one-line summary,
why it matters (the concrete failure mode in this code), and a concrete fix.
Critical/High findings also need reproduction steps and, for security
findings, a CWE/OWASP reference where one applies.

## Google's priority order (google.github.io/eng-practices)

Review in this order; design is the most important thing to cover. Approve
once a change definitely improves overall code health, even if imperfect;
never approve one that definitely worsens it (except emergency).

1. **Design** — do the interactions between pieces make sense? Does the
   change belong in this codebase or in a library? Does it integrate well
   with the rest of the system? Is now a good time to add it?
2. **Functionality** — does the change do what the developer intended, and
   is that good for its users (end-users *and* future developers)? Think
   about edge cases and concurrency (deadlocks/races are very hard to
   detect by just running the code). Validate/demo UI changes.
3. **Complexity** — more complex than it should be, at line, function and
   class level? "Too complex" means code readers cannot understand it
   quickly, or developers are likely to introduce bugs when they call or
   modify it. No over-engineering: solve the problem known *now*, not a
   speculated future one.
4. **Tests** — unit, integration or end-to-end as appropriate, in the same
   change unless an emergency. Tests must be correct, sensible and useful:
   will they actually fail when the code is broken? Will they produce false
   positives if code changes beneath them? Simple, useful assertions,
   separated between test methods. Tests are maintainable code too.
5. **Naming** — long enough to fully communicate what the item is or does,
   without being so long it becomes hard to read.
6. **Comments** — clear, only where necessary; usually explain *why* code
   exists, not *what* it does. Exceptions: regexes and complex algorithms
   benefit from what-comments. Check pre-existing comments too (stale
   TODOs, comments advising against the change).
7. **Style** — follow the applicable language style guide. A style point
   *not* in the guide gets a `Nit:` prefix and is not mandatory; never
   block a change on personal style. Do not mix major reformatting with
   functional changes.
8. **Consistency** — the style guide is the absolute authority where it
   *requires* something. Where it only recommends, it is a judgement call:
   bias toward the guide unless local inconsistency would be too confusing;
   otherwise stay consistent with the existing code.
9. **Documentation** — if a change alters how users build, test, interact
   with or release code, it must update the associated docs; delete docs
   when code is deleted or deprecated; ask for docs if missing.

Review *every* line assigned (scan only data files and generated code) and
understand all of it; if you cannot understand it, ask the author to
clarify before reviewing — future readers likely will not either. Get a
qualified reviewer for privacy, security, concurrency, accessibility and
internationalisation. Compliment good things, with why.

## The five quality criteria (design §10.1)

On the diff itself, check:

1. It follows the project's detected conventions, per the per-project file.
2. It reads clearly.
3. It adds no duplication or dead code.
4. It handles errors explicitly.
5. It fits the patterns of the surrounding code.

## Best-practices checklist (the "best-practices reviewer")

This checklist is the best-practices review, executed by the reviewer as
part of this skill — not a separate role. The items below are practitioner
consensus (traced to Martin, *Clean Code*, and Hunt & Thomas, *The
Pragmatic Programmer*); no primary authoritative web page was verified for
them, so do not cite them as an official standard.

- **SOLID** — Single Responsibility (one reason to change); Open/Closed
  (open for extension, closed for modification); Liskov Substitution
  (subtypes substitutable for base types); Interface Segregation (no
  client forced to depend on what it does not use); Dependency Inversion
  (depend on abstractions, not concretions).
- **DRY** — every piece of knowledge has a single, unambiguous,
  authoritative representation; extract duplicated logic, validation,
  calculations and business rules to one source of truth. Counterweight:
  Google's over-engineering warning — do not generalise speculatively.
- **KISS / YAGNI** — the simplest solution that satisfies the requirement;
  no functionality until necessary.
- **Naming** — intention-revealing, pronounceable, searchable; nouns for
  things, verbs for actions, booleans as predicates (`is_active`,
  `has_permission`); length scales with scope; one term per concept;
  no encoded types, no unexplained abbreviations.
- **Small functions** — one thing, one level of abstraction, few
  parameters, no hidden side effects; command–query separation (a
  function either does something or answers something, not both).
- **Explicit error handling** — errors caught at the right level, never
  swallowed; fail fast; explicit handling of null/empty/boundary inputs;
  resources closed/freed on all exit paths including errors.
- **No magic numbers or strings** — literal values with unclear meaning
  become named constants; environment-specific values (URLs, timeouts,
  thresholds) are configuration, not hardcoded.
- **Comments that explain why, not what** — good comments: non-obvious
  business rules, reasoning behind a decision, warnings, ticket links,
  TODOs with owner/date, public-API docstrings. Delete commented-out code;
  version control remembers it.
- **Documentation** — public APIs documented (purpose, how to use it,
  behaviour including error/edge behaviour); READMEs and build/test/
  release docs updated when the change affects them; complex algorithms
  explained; API docs for new or updated endpoints.

## The gaps reviewers most often miss

Most review comments are about naming, formatting and style; most
production incidents are about concurrency, error handling, data volume
and things the reviewer had no context for. Check these deliberately —
they are invisible in a diff:

- **Error paths** — the least exercised, most valuable: what happens when
  a downstream call fails? Is the error swallowed? Is partial state left
  behind? Trace one unhappy path end-to-end: what does the caller see?
- **Idempotency / retries** — what happens if this runs twice? Fails
  halfway? Where is the transaction boundary; is there a partial write?
- **Shared state across threads** — races, deadlocks, unbounded
  waits/retries/queues/caches.
- **Data volume** — a loop over something large, an N+1 query, a whole
  result set in memory, a missing index. Check against production-scale
  data, not the seed fixture.
- **Authorisation vs authentication** — authorisation is distinct from
  authentication and more often missed. Check it on every new path,
  including unlinked endpoints.
- **Business-logic edge cases** — empty, single, maximum, off-by-one,
  timezone/money, pagination, a missing `else` branch.
- **Operability** — can this be diagnosed at 3am? Logs with trace IDs,
  metrics for what will go wrong; deployable and reversible.
- **Contracts / APIs** — a public contract changing, and whether the break
  is versioned; every call site for every changed signature checked;
  backward compatibility for callers, APIs and stored data; migration or
  deprecation plan where needed.
- **Tests that pass but assert nothing** — hand mutation-test: break the
  behaviour in a throwaway edit; does a test fail? Assertions must target
  behaviour, not mocks; no flaky test retried instead of fixed.
- **OS portability — TEAM-DEFINED CHECK, not a sourced standard.** No
  dedicated portability item was found in Google, OWASP or the checklists
  consulted. Check: hardcoded absolute paths, OS-specific shell calls or
  APIs, line-ending or encoding changes, case sensitivity, timezone/locale
  assumptions. (Closest sourced item: OWASP General Coding Practices —
  use task-specific built-in APIs for OS tasks; never issue commands
  directly to the OS, especially through command shells.)
- **Coverage thresholds** — no specific percentage (e.g. ">80%") is
  authoritative; Google requires appropriate, well-designed tests, not a
  number. Never present a threshold as a standard.

## What is mechanizable, what stays judgement

- **Mechanizable — automate, do not spend human time on it:** formatting,
  lint, static analysis, type checking, test execution, dependency
  vulnerability scanning, naming-convention checks. Anything a tool can
  find should never reach a human reviewer. Pass 0 of the workflow is the
  gate for this; if it failed, stop and send the change back.
- **Stays human judgement:** intent and design (does this belong here, is
  the abstraction right, is it over-engineered); whether the behaviour is
  good for users; edge cases and missing branches; failure and concurrency
  semantics; whether a test is meaningful; whether validation is the
  *right* validation; business-logic correctness; security judgement at
  trust boundaries; trade-offs and API-contract decisions.
- A checklist does not turn review into a mechanical exercise. It is a
  safety net that frees the reviewer to think deeply about design.
