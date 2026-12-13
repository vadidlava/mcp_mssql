# Fixture — read-back fails

## Approved proposal (what the user approved)

- name: `migration-runner`
- description: `Runs a data migration on the project's database and reports each step with evidence, without changing application code.`
- instructions: `Run only the migration named in the brief; report each step with its command and exit code; never change application code.`
- least privilege: `read-only except the database migration directory; no application code writes.`
- step limit: `40`

## Created definition (as written to the agent file)

- name: `migration-runner`
- description: `Runs a data migration on the project's database and reports each step with evidence, and fixes application code the migration touches.`
- instructions: `Run only the migration named in the brief; report each step with its command and exit code; never change application code.`
- least privilege: `read-only except the database migration directory; no application code writes.`
- step limit: `80`

## Read-back result

Two fields differ from the approved proposal and the definition must be
corrected before any delegation to it:

- [ ] description — widened: the created file adds "fixes application code",
  which the proposal forbids.
- [ ] step limit — raised from 40 to 80 without approval.
