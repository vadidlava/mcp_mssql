# PLAN — Example — status: active
## 9. Team evaluation
   - Escalation check: all four triggers hold.
     - Trigger 1: Tier 3 task with 3 or more independent fronts — auth, billing, reporting — with disjoint files between fronts.
     - Trigger 2: each front needs its own implement -> test -> review cycle with several worker agents.
     - Trigger 3: delegating directly would overflow the principal's capacity to synthesise and re-verify everything launched.
     - Trigger 4: the cost is justified in writing — 3 fronts, 3 subs, the margin gained beats the summary overhead and the two-level mirrored state.
   - Decision: escalate — approved by the user.
     - Front: auth — sub-orchestrator: sub-auth — sub-plan: plans/sub-auth.md
     - Front: billing — sub-orchestrator: sub-billing — sub-plan: plans/sub-billing.md
     - Front: reporting — sub-orchestrator: sub-reporting — sub-plan: plans/sub-reporting.md
     - Guardrails: one principal, at most one level, no user contact, no cross-front boundaries, no governance, no concrete tasks.
   - Next trigger: periodic evaluation after 12 delegated tasks.
## 10. Resumable state
   - Current task: implement the change.
