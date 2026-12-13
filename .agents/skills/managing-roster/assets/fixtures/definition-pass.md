# Fixture — read-back passes

## Approved proposal (what the user approved)

- name: `migration-runner`
- description: `Runs a data migration on the project's database and reports each step with evidence, without changing application code.`
- instructions: `Run only the migration named in the brief; report each step with its command and exit code; never change application code.`
- least privilege: `read-only except the database migration directory; no application code writes.`
- step limit: `40`

## Created definition (as written to the agent file)

- name: `migration-runner`
- description: `Runs a data migration on the project's database and reports each step with evidence, without changing application code.`
- instructions: `Run only the migration named in the brief; report each step with its command and exit code; never change application code.`
- least privilege: `read-only except the database migration directory; no application code writes.`
- step limit: `40`

## Read-back result

All five fields match the approved proposal. The definition enters the flow.
