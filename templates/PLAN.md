# PLAN — <short name> — status: draft | approved | active | done — orchestrator definition version: v44
## 0. Work-definition system (fill in on FIRST contact, before delegating)
   - Framework detected: none | <name, e.g. OpenSpec> — signals: <folders/config read>
   - Project skills/commands read in full: <list with path>
   - If there is a framework, IT is the source of truth for the "what": this plan does NOT duplicate it.
     Active change linked: <change id/path, e.g. openspec/changes/<name>/>
     · proposal/design read: yes/no · tasks in its tasks.md: <done>/<total>
   - Every step in §4 cites its framework change + task in the machine-readable form `change: <slug> task: <slug>` (e.g. `change: add-login task: T1`). On resume, the
     active change folder is re-read first; this §0 and §10 point to it.
   - Orchestrator definition version: v44 — the version this plan was written under; the orchestrator states it on first contact.
   - First contact: <YYYY-MM-DD HH:MM> — definition version: v44
     - [x] Stack detected: <stack + versions> — evidence: <files read>
     - [x] Work-definition system: <framework or none> — evidence: <signals/folders read>
     - [x] Team evaluated: <verdicts recorded in §9> — evidence: <definitions read in full>
     - [x] Workflow: <adopted | co-designed>, version <n>, approved by the user on <date> — evidence: per-project file
   - Agreed workflow: version <n>, approved by the user on <date> — recorded
     in the per-project file. Every step in §4 names its workflow stage. If there is
     no approved workflow yet, this Level 2 plan is not approved: approval of both is requested together.
## 1. Objective (1–2 sentences, outcome visible to the user)
## 2. Out of scope (explicit — cuts scope creep)
## 3. Evidence — files/APIs actually read (path:line + what was found)
   - Every file/API named in §4 must appear here. Without a read, there is no claim.
   - What is unverified is marked: [NOT VERIFIED — still to read]
## 4. Steps (ordered; each one: what / files it touches / when it is done / stage: <workflow stage> / owner: <role> — and a Done when: <observable state> clause)
   Each step is numbered 4.N — that number is its step ID. When a framework is detected (§0), each step also carries `change: <slug> task: <slug>`.
   - [ ] 4.1 … — stage: <workflow stage> · owner: <role> — Done when: <observable state, e.g. the project build passes>
## 5. Acceptance criteria (checkable without human judgement)
   Each criterion cites the §4 steps it covers: `covers: 4.1, 4.2`.
   - [ ] <a test that passes / an exit code / a concrete response> — covers: 4.1
## 6. Verification (exact commands and which OS they run on)
   - Build: … · Tests: … · Manual check: …
   - Commands come from the per-project file, not from memory: build+test+run run on the OS that file states; if they do not run on the current OS, report "NOT VERIFIED ON THIS OS" + the exact command for the required OS, a VM/remote machine or CI, without inventing a result.
## 7. Risks and open questions (incl. what would invalidate this plan)
## 8. Rollback (how to undo each step)
   - Operations that open an intermediate state (merge, migration): the abort
     command is written HERE before starting, and the full sequence (branch + merge +
     resolution + build) runs in a single stretch — never leave the repo half-done
     between calls.
## 9. Team evaluation — record with verdict per subagent + next evaluation (template in templates/EVALUATION.md)
   - First review on arriving at the project: FULL definition read of each subagent in
     .opencode/agents/ (name + description + instructions — a list of names is an
     inventory, not an evaluation) and verdict per subagent (keep/improve/create/remove)
     with its reason read from its instructions — or proposed roster if there was none.
   - Team for this task: which agents, in which order, each one responsible for what; the
     specialist whose domain touches a decision enters BEFORE that decision.
   - Parallelism for this task: how many subagents run at once and why the work
     justifies it (the design sets no numeric cap) — always disjoint areas and one
     sole writer per area: if there are several coders, each one specialised by language,
     architecture or subsystem, with its exact file list.
   - Escalation (per task — full template in templates/EVALUATION.md): check of
     the 4 triggers recorded, whether escalation happens or not. If escalating: fronts, sub-orchestrator
     per front, its sub-plan linked from this plan and the guardrails in its brief
     (a single principal, at most one level, no contact with the user, no cross-front
     boundaries). On close: whether it paid off, what it cost and whether any nuance was lost in the summaries.
   - Nothing is delegated until this section holds that complete evaluation and the
     orchestrator can point to it; a late evaluation documents what happened, it does not meet
     the obligation retroactively.
   - Periodic re-evaluations and orchestrator self-evaluation, with the next date/trigger.
   - Next trigger: periodic evaluation after <n> delegated tasks (per-project count, set with the user; the design sets no fixed number) — the running count is kept in §10.
   - Did it really delegate? Real delegations vs. operations the orchestrator did
     itself in domains with a specialist — with the count of each.
## 10. Resumable state (update when closing each phase)
   - Task state: pending | in progress | blocked | done — updated: <YYYY-MM-DD HH:MM> — next step: <next step, or none>
   - State changes are appended as new lines (append-only); the last state line is the current one; the previous line is never rewritten.
   - Current task: … · Session: … · Verified up to: <step + evidence proving it>
   - Delegations since last periodic evaluation: <n> / trigger <n> (update after each batch; when the count reaches the trigger, the periodic evaluation runs BEFORE the next delegation).
   - PRE-DELEGATION CHECKLIST (run before each batch, record the run here):
     [ ] Main function restated: plan, delegate, verify, report — and operational work is delegated, never attempted (detect operational work → delegate → verify → report; never attempt it first).
     [ ] Team-vs-boundaries check: the specialist of each domain the batch's boundary decisions touch is in the team, or the reason no specialist is needed is recorded.
     [ ] Brief-calibration question: does any brief ask the subagent to read a large body to find out what to do (discovery) instead of transcribing what was already read?
     [ ] Count vs. trigger: delegations since the last periodic evaluation are below the recorded trigger, or the periodic evaluation runs first.
     [ ] Conformance self-check: the plan against itself — every requirement stated in one section appears in the section that implements it, with the same artifact and the same terms (see §12, check 5).
   - If there is a framework (§0): active change + next pending task from its tasks.md —
     resuming starts by re-reading THAT folder, not this plan alone or memory.
     Mirrored state: no checkbox in §4/§5 marked here stays open in tasks.md.
   - If there is escalation: state per front — each front's sub-plan + its current task +
     open checkboxes; resuming re-reads this global plan first and then the
     sub-plan of the front being resumed. No sub-orchestrator resumes with the user:
     every resumption goes through the principal.
   - This is the minimum for a new session to resume WITHOUT replanning: if it is missing, fill it in
     before closing the session, not when opening the next one.
## 11. Learning from this plan (per-plan notebook — re-read before delegating the next task)
   - learnings: conventions discovered and successes to repeat
   - decisions: decisions taken and why · issues: open problems
   - verification: what was checked and how · problems: failures and gotchas and their fix
   - NOTE: this is learning WITHIN a plan, not evaluation of the roster (§9).
     They are two different persistences and are not mixed.
## 12. Quality gate and gap-check (BEFORE approving the plan)
   - GAP-CHECK first: hidden intentions, ambiguities, over-engineering, missing acceptance
     criteria and edge cases — each one resolved, or recorded as an explicit
     assumption in §7. Without this, the plan is not approved.
   - GATE (all must hold): [ ] 100% of the files/APIs named in §4
     verified by reading them (§3) · [ ] ≥80% of the steps with a clear
     reference source · [ ] ≥90% of the §5 criteria concrete and checkable · [ ] ZERO
     business logic assumed without verification · [ ] ZERO open critical red flags.
   - CONFORMANCE PASS (before presenting the plan to the user): [ ] every requirement traces to
     its source · [ ] no artifact contradicts a recorded user decision · [ ] every step names its
     owner role · [ ] every step respects orchestrator-only files · [ ] the plan against itself:
     every requirement stated in one section appears in the section that implements it, with the
     same artifact and the same terms. (Mechanical part: the verify-report validator's self-conformance mode, run through the tester.)
   - If the gate fails: revise and resubmit — MAX 2–3 rounds; once exhausted, escalate to the user.
   - VERIFY BEFORE CHECKING: a §4/§5 checkbox is only checked by the orchestrator, and only
     after re-verifying itself in read-only mode and from the evidence (the diagnostics and
     build/test results the tester ran and reported, the actual diff read by it,
     the contrast against the criteria — without running the suite itself or judging code
     quality: that judgement is the reviewer's code review). A subagent's claim
     NEVER suffices to check [x].
