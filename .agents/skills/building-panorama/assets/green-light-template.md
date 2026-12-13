# Green light — <project / task>

Fill in ONE of the two blocks and record it in `PLAN.md` §9 with
evidence. Delete the block that does not apply.

## Full green light

- GREEN LIGHT — full coverage. The architecture specialist knows 100%
  of the project.
- Coverage (what was read, with `file:line` evidence):
  - Requirements: <file:line>
  - Architecture: <file:line>
  - Database: <file:line>
  - Specifications: <file:line>
  - Code: <file:line>
  - Permissions: <file:line>
- Knowledge scope: <what was read and understood>
- Modification scope: <what may be changed>
- Date: <date> — Architect: <name / instance>

## Declared-scope green light

Use only when 100% is not attainable. Full coverage remains the target;
a declared-scope green light is the exception.

- DECLARED-SCOPE GREEN LIGHT — full coverage is not attainable.
- Reason 100% is not attainable: <why>
- (1) Coverage (what it covers, with `file:line` evidence):
  - Requirements: <file:line>
  - Architecture: <file:line>
  - Database: <file:line>
  - Specifications: <file:line>
  - Code: <file:line>
  - Permissions: <file:line>
- (2) Blind zones (each one named, with what would be needed to cover it):
  - <blind zone>: <what would be needed to cover it>
- (3) Condition per blind zone (a concrete condition before touching it):
  - <blind zone>: <condition>
- (4) Modification scope: <what the green light covers>
- Date: <date> — Architect: <name / instance>

Code outside the declared scope is not delegated until the scope is
extended with a new panorama and a new green light.
