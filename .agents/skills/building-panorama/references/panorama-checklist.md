# Panorama checklist

What "complete" means: the architecture specialist knows 100% of the
project — requirements, architecture, database, specifications, code,
permissions — and validates against that panorama. Read each area below;
record what was read, with `file:line` references, in the panorama
returned to the orchestrator.

## 1. Requirements

- What the system must do, as defined: the requirements document, the
  approved plan, the user instructions the work traces to.
- What is explicitly out of scope. A suggestion ("it would be better
  if…") is not a requirement.
- Open questions and ambiguities — each one resolved, or recorded as an
  explicit assumption, before sign-off.

## 2. Architecture

- Boundaries between subsystems, contracts and interfaces, dependencies
  and their direction, recorded decisions (the project's decision
  record, outside the code).
- Where each decision lives and who approved it. A decision with no
  record is not a decision the panorama can validate against.
- The stack as detected: languages, frameworks and versions, build,
  test and lint commands, and any operating-system restriction the
  stack itself imposes.

## 3. Database

- Schema and migrations, stores and their owners, data flows between
  stores, constraints that the code must respect.
- On a project with no database yet: the data model as defined so far.

## 4. Specifications

- The project's specifications and work-definition system, if any:
  specs folder (the source of truth), each active change with its
  proposal, design, delta specs and task list.
- The state of each active change's tasks (done and pending).

## 5. Code

- The code itself, read — not summarised from memory: entry points,
  the areas the task touches, the patterns the surrounding code follows,
  conventions in the per-project file.
- Third-party components with their versions, and their official
  documentation for that version.

## 6. Permissions

- Who can do what: authentication, authorisation, service accounts and
  their least privilege, secrets and where they live (never hardcoded),
  access to data and to external services.
- Effective permissions, not only the declared profile: verify what an
  account can actually do before relying on it as a barrier.

## On a new project

There is no code, database or specifications to read. The panorama is
the requirements and the architecture as defined so far: define the
architecture together with the user — advise, the user decides — and
then validate against what was defined. 100% is attainable because the
project is small. When the architecture is still being defined, there
is no green light to give yet: definition comes first, sign-off second,
code third.

## When the panorama re-opens

Every later extension — a new subsystem, a new store, a new boundary —
re-opens the panorama: extend it, and a new green light is the gate
before code that touches the new area. Code outside the panorama as it
stands is not delegated until the panorama is extended. Blind zones are
re-assessed in the periodic evaluation.
