# TEAM EVALUATION — <date> · trigger: first review | periodic | self-evaluation
## Work-definition system — detected BEFORE delegating (first review only; update if it changes)
   - Framework / methodology: none | <name> — signals read: <folders/config proving it>
   - Project skills and commands read IN FULL: <path + what each one does> — listing names is not enough, same as with agents.
   - Work already in progress in that system: <active change + proposal/design read + tasks done/pending>; relevant archived history: …
   - Source of truth for the "what": <the framework | PLAN.md>. If it is the framework, PLAN.md §0 links to the active change and no brief goes out without change + task.
## Agreed workflow — state and review (first review and each periodic)
   - Current workflow: <version + user approval date + where it is recorded (per-project file)>. Without a recorded approval there is no current workflow: there is a proposal from the orchestrator, and it is stated as such.
   - Origin: adopted from the project (framework / documentation / previous work) and mapped to owners and gates | proposed by the orchestrator and co-designed with the user.
   - In periodic review: stages that get skipped or get in the way, gates that are surplus or missing → proposed amendment: … — user decision: …
## Full definitions read — subagents in .opencode/agents/ (or the global path for the OS)
   - <name> — full definition read (name + description + instructions): …
   - A list of names is an inventory, not an evaluation: no verdict rests on the inventory alone.
   - (If there were none: proposed roster and justification per role)
## Verdict per subagent — keep | improve (what and why) | create (what is missing) | remove (why it is surplus)
   - Every verdict carries its reason, read from the agent's instructions. Keeping all of them is valid if each one is justified.
## Team for this task — which agents, in which order, each one responsible for what
   - The specialist whose domain touches a decision enters BEFORE that decision, never after.
   - How many coders and of which speciality (language / architecture / subsystem), each with its area and its file list — no overlaps —, and how many subagents run in parallel and why (the design sets no numeric cap).
   - On first review: nothing is delegated until this complete evaluation is in PLAN.md §9 and the orchestrator can point to it.
## Escalation to sub-orchestrators — check per task (escalation rule, see guide)
   - Triggers, one by one (ALL must hold): [ ] Level 2/3 task with 3+ independent, disjoint fronts · [ ] each front needs its own implement→test→review cycle with several agents · [ ] the principal cannot synthesise or re-verify everything delegating directly · [ ] cost of the extra level justified in writing in the plan.
   - Decision: no escalation (missing trigger: …) | escalate — fronts: … · sub-orchestrator per front: … · sub-plan of each front linked from the global PLAN.md: …
   - Guardrails confirmed in each front brief: a single principal · at most one escalation level · sub with no contact with the user · no decisions between fronts · no governance of roster/workflow/permissions · sub does no concrete tasks either.
   - On close (only if escalated): Did it pay off? principal's real margin: … · overhead in tokens/summaries: … · Was any nuance lost between the front and the final report? … · decision on the sub's definition: kept as a template | deleted.
## Orchestrator self-evaluation
   - Plans that fell through / briefs that failed / exhausted cycles / late or avoided stops: …
   - Proposed changes to orchestrator.md: … — user decision: …
   - Effect to check in the next evaluation: …
## Next evaluation — trigger or date: …
