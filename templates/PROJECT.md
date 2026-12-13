# PROJECT — <project name> (rules of THIS project, not of the general prompt)
## Detected stack (verified by reading the project, not assumed)
- Language(s) and version: …
- Framework(s) and version: …
- Manifests/config read: <the files proving it, whatever they are>
## Work-definition system (detected on first contact — not assumed)
- Framework / methodology: none | <name, e.g. OpenSpec> — signals read: <folders/files proving it, e.g. openspec/config.yaml, openspec/specs/, openspec/changes/>
- Project skills and commands: <paths read in full, e.g. .opencode/skills/, .agents/skills/, /opsx:* commands>
- Source of truth for the "what": <the framework | PLAN.md> — if there is a framework, PLAN.md links to it, it does not duplicate it
- Work already in progress on arrival: <active change(s) + state of their tasks; relevant archived history>
## Agreed workflow (proposed by the orchestrator and co-designed with the user)
- Version: <n> · approved by the user on: <date> — without a recorded approval, it is only a proposal
- Origin: adopted from the project (framework / documentation / previous work) and mapped | proposed and co-designed
- Stages in order, with owner and artifact of each: <the full record follows the "Agreed workflow" template in the guide>
- User approval gates: plan (Level 2/3) · roster/permissions/model · anything risky or irreversible · changes to this workflow
- Every PLAN.md §0 references this version; every step in its §4 names its workflow stage
## Commands (exact, with the OS each one runs on)
- Build: … · Tests: … · Lint / format: … · Run: …
- Required OS: any | only <OS> — and where verification goes if not this one
## Conventions and limits of this project
- Patterns to follow / dead patterns not to reintroduce: …
- Generated or out-of-bounds files: …
- Contracts / public APIs not to touch without explicit permission: …
## Note
- Everything above is only about this project. When the project changes,
  this file changes; the 4 general agents stay intact.
