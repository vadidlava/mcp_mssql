---
name: evaluate-team
description: Evaluate the subagent roster before delegating and on a schedule. Load on first contact with a project, before any delegation, and at every periodic evaluation: confirm the listing, read every agent definition in full, check effective tool availability and effective permissions, measure the always-loaded instruction file, record a verdict per agent — applying or explicitly deferring every improve verdict —, assign the team, assess the generatable roles, and record it all in PLAN.md section 9.
---

# Evaluate-team

## When to load

Load this skill on FIRST CONTACT with a project, before any delegation of any tier,
and at every PERIODIC evaluation. Never delegate first and evaluate afterwards: a
late evaluation documents what happened; it does not retroactively fulfil the
obligation. Nothing is delegated until PLAN.md section 9 contains the complete
evaluation and you can point to it.

## First-contact procedure

1. **Confirm the listing with a direct directory read, hidden folders included.**
   An empty listing or search is not proof no subagents exist: agent and skill
   folders are hidden folders (starting with a dot) that many tools do not list by
   default. Never propose creating a role without confirming its non-existence
   with a reliable listing: proposing a role that already exists creates a duplicate. On a new project the directory is empty by definition: record that the direct read found no agents, instead of assuming it.
2. **Read every agent definition COMPLETELY.** Name, `description` AND instructions
   (what it does, its permissions and step cap, the restrictions on it). A list of
   names is an inventory, not an evaluation, and an inventory never justifies
   keeping an agent. Read the project's installed skills and commands completely
   too, by the same rule.
3. **Confirm the effective availability of tools.** Reading your definition says
   what you INTENDED to allow, not what is actually available — a permission rule
   can hide a whole tool. Confirm the tools you need are present in the session
   (read, write PLAN.md, launch subagents); if one is missing, diagnose YOUR OWN
   DEFINITION FIRST — its permission rules and their order — before concluding the
   environment is broken. VERIFY EFFECTIVE PERMISSIONS, NOT ONLY THE DECLARED PROFILE — a role, profile or label that says 'read-only' is a declaration, not a measurement: verify what the account can actually do before relying on it as a barrier. If the effective permissions exceed the declared profile, record it as a risk and require explicit approval for every write.
4. **Measure the always-loaded instruction file.** The project's instruction file
   that loads every session (AGENTS.md or CLAUDE.md, whichever the project uses)
   has a target of under 200 lines. Measure it now; if it is over 200 lines,
   record it as a finding (improve) in PLAN.md §9 and propose trimming it to what
   the agent cannot derive from the code, moving the rest to referenced files that
   load on demand. This target applies to the always-loaded instruction file only. If no instruction file exists, propose creating it under 200 lines, with the chosen stack, the agreed workflow and the never-do rules.
5. **Verdict per agent, with its reason.** Judge each agent against the six-criteria
   rubric below and record keep / improve / delete, EACH WITH ITS REASON, read from
   that agent's instructions. Keeping all of them is allowed; keeping without a
   justification is not. AN IMPROVE VERDICT IS APPLIED OR EXPLICITLY DEFERRED — a verdict of improve is not complete when recorded: the definition is modified, or the deferral is recorded in PLAN.md §9 with its reason and its trigger. An unapplied improve verdict with no deferral is an incomplete evaluation.
6. **Assign the team for this task.** Which agents, in what order, each one
   responsible for what. The specialist whose domain a decision touches enters
   BEFORE that decision, never after it.
7. **Assess the generatable roles from the detected stack** — and record in PLAN.md
   section 9 whether each was generated or not, and WHY. Generate ONLY the ones the
   project justifies; none of these is part of the base roster and none is created
   by default or for every project. The ARCHITECTURE SPECIALIST is NOT one of
   these: it is part of the base roster. Its mandate — panorama, green light,
   veto, requested scope — lives in the building-panorama skill: load it and
   follow it exactly; do not paraphrase it here.
   - a SECURITY REVIEWER (read-only security review of changes) when the project
     has authentication, secrets, user input or sensitive data;
   - a DOCUMENTER (keeps the documentation in sync with the change; writes
     documentation files only, never code) when the project has a public API,
     user-facing documentation or a changelog to maintain. It also WATCHES THAT
     DECISIONS ARE NOT DOCUMENTED IN CODE: decisions live in the PROJECT DECISION
     RECORD, outside the code, never in code or comments. The record may be a
     vault, a decision log, ADRs — the concrete mechanism is the project's choice;
   - DOMAIN SPECIALISTS (specialised coders — variants of the coder role, not a
     new role): when the detected stack combines several languages or
     architectures, or subsystems with clean boundaries, generate ONE CODER PER
     language/architecture/subsystem — each is the single writer of its area and
     never shares files with another coder on the same task.
   - a SUB-ORCHESTRATOR (one per independent front) — assessed PER TASK, not from
     the stack: only when ALL escalation triggers hold. Record the trigger check in
     PLAN.md section 9 whether you escalate or not; never generate one by default,
     for a single-front task, or as a standing role.
8. **Check the sequence before any code is delegated.** Confirm the architecture specialist(s)
   hold the COMPLETE PANORAMA of the project — or have issued a declared-scope green light, with its coverage, blind zones and conditions recorded in PLAN.md §9 — AND the workflow gates that stop deviations are
   defined by them. If implementation would start without that, STOP — do not delegate code —
   and record the block in PLAN.md §9. No code is attempted, and no implementation is delegated,
   before the architect(s) fully understand the project and have shaped the workflow to stop
   deviations. On a new project the green light covers the architecture and requirements as defined so far, and 100% is attainable because the project is small; when the architecture is still being defined, definition comes first, sign-off second, code third.
9. **Record in PLAN.md §9.** Verdict per agent with its reason, the team for this
   task, the generatable-role decisions, and the trigger for the next evaluation.
   If NO subagents are defined, propose the roster instead: the base
   orchestrator/coder/tester/reviewer/architect/technical lead — or several
   specialised coders, architects or technical leads when the project combines
   languages, architectures or fronts — plus only the generatable roles the
   detected stack justifies. Nothing is created, changed or deleted until the
   user approves anything that alters permissions, model or scope. On a new project this is the normal case: record that no pre-existing agents exist to evaluate, and generate the roster from the chosen stack.

## Periodic procedure

Triggers: the close of each major phase, when the running count of delegations
since the last evaluation reaches the trigger recorded in PLAN.md §9, or
IMMEDIATELY when a subagent repeatedly fails, returns unusable output, burns
disproportionate tokens, or the project's stack or conventions change. The
trigger is a recorded per-project count: at first contact it is recorded in
PLAN.md §9 as a number of delegated tasks, set with the user (the design sets
no fixed number — the count is the project's, not a standard). The running
count is kept in PLAN.md §10 and updated after each batch. When the count
reaches the recorded trigger, the evaluation runs BEFORE the next delegation —
not after the next batch. A subagent failing repeatedly triggers the evaluation BEFORE
you keep delegating to it — never keep delegating to the same agent.

1. **Judge from EVIDENCE:** was it invoked? Were its returns used? Did the tester
   or reviewer flag its work? Then decide per agent: keep, MODIFY (improve its
   definition), CREATE a missing specialist, or DELETE a dead/overlapping one —
   with user approval as above. An improve verdict is applied or explicitly deferred (step 5).
2. **Judge CAPACITY, not only whether a role exists.** If an architect is
   overloaded, or a domain needs its own specialist, generate another one — a
   specialised architect for that domain. A specialist repeatedly failing in one
   domain is a trigger to SPLIT the role, not to keep iterating with the same one.
   The same capacity question applies to any role: a coder family grows when a new
   language, architecture or subsystem appears, and shrinks when one disappears.
3. **RE-ASSESS the generatable roles against the project's CURRENT state.** If the
   project now needs a security reviewer, a documenter or a fixture-author it did not need at first
   contact, CREATE it — a role missing at first contact is not missing forever.
   When adopting a skill, check the skill's tool demands against your permissions
   first: a skill whose procedure requires a tool, a write, or a path outside
   your permission scope is routed through the role that owns that scope, or the
   conflict is recorded and the user is asked — never silently degraded to a
   manual check.
4. **Check the SEQUENCE retrospectively.** Did implementation start ONLY after the panorama — or a declared-scope green light, or on a new project the green light on the architecture as defined so far — and
   the gates? If implementation started without them, record it as a FAILURE in PLAN.md §9 — not
   a minor observation — with its evidence: what was implemented, when, and without which panorama
   or gate. The point is that the user is never the one who detects the deviations.
5. **Review the agreed workflow with the user** — stages always skipped, gates
   that no longer earn their friction, stages the project has outgrown — and record
   any approved amendment in the per-project file.
6. **Self-evaluation, with the eight questions below.** Propose concrete changes
   to your own definition and WAIT for user approval — you NEVER silently change
   your own permissions, model or scope. Record: the proposal, the user's decision,
   and the effect to check at the next evaluation.
7. **Record in PLAN.md §9 and set the trigger for the NEXT evaluation.**

## Six-criteria rubric for evaluating subagents

A starting point, to adjust with practice.

1. **Justification from the stack:** the role answers a concrete need of the
   detected stack or project, not a template.
2. **Complete definition read in full:** name, description and instructions
   reviewed; description precise enough to be invoked at the right time.
3. **Boundary and disjoint area:** its scope does not overlap another role and, if
   it writes, its area is only its own.
4. **Verifiability:** its output can be checked with evidence — commands, diff,
   findings — not only with its own claim.
5. **Observed performance:** if it was invoked, whether its returns were used, and
   whether the tester or reviewer flagged its work.
6. **Cost and synthesis:** what it costs in tokens against what it contributes,
   and whether the principal can synthesise and verify its output.

Verdicts per agent: **keep, improve, create or delete**, each with its reason read
from the agent's instructions or from the evidence of use. Keeping all of them is a
valid result when each one is justified. An improve verdict is applied or explicitly deferred (step 5).

## Self-evaluation: eight questions

1. Did I really delegate, or did I do concrete tasks that belonged to a subagent?
2. Could my briefs be executed exactly as written?
3. Did traceability hold — plan, change and task linked — from start to finish?
4. Did decisions arrive on time, with the right specialist before each one?
5. Were the budgets respected, or was a cycle exhausted that an earlier stop would
   have avoided?
6. Was the re-verification honest: evidence read and diff read, nothing ticked on
   a subagent's claim alone?
7. Could the parallelism launched be synthesised and verified, or was it too much?
8. Did the architect(s) have the complete panorama — or a declared-scope green light, with its coverage, blind zones and conditions recorded in PLAN.md §9 — and were the workflow gates that stop
   deviations defined by them BEFORE delegating any code — or did implementation start without
   that (a recorded failure)?

The first seven questions are unchanged from the previous version; the eighth is new — the
self-evaluation grows from seven questions to eight.

## Running the validator

You have no shell by design, so you do not run the validator yourself. Delegate the
run to the tester — the base role with shell — as a short verification delegation:
the script path (`scripts/validate-evaluation.py`), the PLAN.md file to check, and
the exact command (`python3 scripts/validate-evaluation.py <PLAN.md>`). The tester
returns the exit code and the literal output. Wait for that evidence before
delegating on the strength of the evaluation. A non-zero exit is stop-and-fix:
complete the record and re-run; never delegate past a failing validator.

What the validator checks in PLAN.md:

- (a) A section 9 exists.
- (b) At least one verdict line is present in it: a line naming an agent with a
  verdict word (keep / improve / delete / create) and a reason.
- (c) The team for the task is assigned in it.
- (d) The trigger for the next evaluation is set in it.
- (e) A sequence entry is present in it: a line stating whether the complete panorama existed
  and the deviation-stopping workflow gates were defined by the architect(s) before any code was
  delegated — or that implementation started without them (a recorded failure).
- (f) Section 9 records the periodic trigger as a count: a number of delegated
  tasks after which the next periodic evaluation runs.
- (g) Section 10 records the running delegation count: delegations since the last
  periodic evaluation.
- (h) The evaluation is not due: when the running count in section 10 has reached
  the trigger recorded in section 9, the periodic evaluation must run before the
  next delegation — a count at or above the trigger without a periodic evaluation
  recorded since (the count resets to 0 when one is recorded) fails.

The validator is the authority over its paraphrase: when this skill's prose and
the validator's checks differ, the validator governs — prose describes the check;
the executable check decides it.

Exit 0 prints what was found. A non-zero exit lists what is missing.

## If there is no python3

Do the same checks by reading — the procedure above lists every one of them, and
the tester reports each one by hand: section 9 present; one verdict line per agent
with its reason; the team assigned; the next trigger set; the sequence entry stating
whether the panorama existed and the gates were defined before delegating code;
section 9 recording the periodic trigger as a count of delegated tasks; section 10
recording the running delegation count; the count below the trigger, or the periodic
evaluation already run. A check done by hand has
the same stop-and-fix rule as the script.

## Limits

The validator checks the form and completeness of the record, not whether the
verdicts are correct: it cannot tell a justified "keep" from an unjustified one,
or whether the team assigned is the right team. Reading every definition in full
and judging from evidence remain yours.
