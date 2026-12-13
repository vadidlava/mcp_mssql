# PLAN — Example conformance with framework — status: draft
## 0. Work-definition system (fill in on FIRST contact, before delegating)
   - Framework detected: OpenSpec — signals: openspec/ folder read
   - Active change linked: openspec/changes/add-login/
     · proposal/design read: yes · tasks in its tasks.md: 1/2
   - Project skills/commands read in full: none
   - Agreed workflow: version 1, approved by the user on 2026-12-08 — recorded in the per-project file. Every step in §4 names its workflow stage.
   - First contact: 2026-12-08 11:15 — definition version: v44
     - [x] Stack detected: TypeScript 5 — evidence: package.json read
     - [x] Work-definition system: OpenSpec — evidence: openspec/ folder read
     - [x] Team evaluated: verdicts recorded in §9 — evidence: definitions read in full
     - [x] Workflow: adopted, version 1, approved by the user on 2026-12-08 — evidence: per-project file
## 1. Objective (1–2 sentences, outcome visible to the user)
   - Ship the example change behind the agreed workflow.
## 2. Out of scope (explicit — cuts scope creep)
   - No changes to the deploy pipeline.
## 3. Evidence — files/APIs actually read (path:line + what was found)
   - src/auth/login.ts:42 — reads the login handler
   - src/auth/session.ts:10 — reads the session store
   - What is unverified is marked: [NOT VERIFIED — still to read]
## 4. Steps (ordered; each one: what / files it touches / when it is done / stage: <workflow stage> / owner: <role> — and a Done when: <observable state> clause)
   - [ ] 4.1 Implement the login change in src/auth/login.ts — change: other-change task: T1 — stage: implement · owner: coder — Done when: the build passes
   - [ ] 4.2 Run the tests for src/auth/session.ts — change: add-login task: T2 — stage: test · owner: tester — Done when: the test run is green
## 5. Acceptance criteria (checkable without human judgement)
   - [ ] The login test passes with exit code 0 — covers: 4.1, 4.2
## 6. Verification (exact commands and which OS they run on)
   - Build: npm run build · Tests: npm test · Manual check: none
## 7. Risks and open questions (incl. what would invalidate this plan)
   - None known.
## 8. Rollback (how to undo each step)
   - Revert the commit.
## 9. Team evaluation — record with verdict per subagent + next evaluation (template in templates/EVALUATION.md)
   - First review recorded; team for this task: coder, tester.
   - Next trigger: periodic evaluation after 10 delegated tasks — the running count is kept in §10.
## 10. Resumable state (update when closing each phase)
   - Current task: implement the login change. · Session: example.
   - Delegations since last periodic evaluation: 0 / trigger 10 (update after each batch; when the count reaches the trigger, the periodic evaluation runs BEFORE the next delegation).
   - Task state: in progress — updated: 2026-12-11 11:15 — next step: run the test suite
## 11. Learning from this plan (per-plan notebook — re-read before delegating the next task)
   - learnings: none yet
## 12. Quality gate and gap-check (BEFORE approving the plan)
   - GAP-CHECK first: no hidden intentions recorded.
   - GATE (all must hold): [ ] 100% of the files/APIs named in §4 verified by reading them (§3).
   - CONFORMANCE PASS (before presenting the plan to the user): [ ] the plan against itself: every requirement stated in one section appears in the section that implements it, with the same artifact and the same terms.
