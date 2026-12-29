# Contributing

Thanks for improving `mssql-mcp`. This project keeps a small, reviewable workflow: one branch per
change, one pull request into `develop`, and a `main` that only receives pull requests. The full policy — branches,
releases, versioning and dependency rules — lives in
[docs/process/BRANCHING.md](docs/process/BRANCHING.md).

## Branches and pull requests

- Work happens on `develop`. `main` only receives release merges (`develop` -> `main`), process
  merges (orchestration and process paths only, see [docs/process/BRANCHING.md](docs/process/BRANCHING.md)) or hotfixes,
  and every release commit on `main` is tagged.
- Branch `feature/<name>` from `develop` for a change, or `fix_<NNN>-<slug>` for a reported defect.
  A fix branch matches its `docs/fixes/fix_<NNN>-<slug>/` folder.
- Open the pull request into `develop` with a short description and the checks you ran.
- Every pull request must pass the four required checks, which the CI workflow runs on Node.js 22:
  1. `npm run typecheck`
  2. `npm run format:check`
  3. `npm test`
  4. `npm run build`

## Local setup and tests

```shell
npm ci
npm run build
npm test
```

- `npm ci` installs the exact dependency tree from `package-lock.json` and refuses Node.js older
  than 22. Dependencies are pinned to exact versions; an upgrade is its own change.
- `npm test` runs the unit suite with Vitest. It does not need a SQL Server.
- `npm run test:integration` is opt-in and needs a disposable LocalDB instance. Never point it at a
  shared, lab or production database.
- `npm run format` applies Prettier with the repository's 4-space indentation.
- `npm run typecheck` and `npm run build` match the corresponding required checks.

The long-form documentation, including configuration and client wiring, is in
[docs/README.md](docs/README.md).

## Defect reports

Every reported defect has its own folder under `docs/fixes/`, named `fix_<NNN>-<slug>/`, with a
`README.md` based on the template and a row in the index. Numbers are sequential and append-only:
never reuse or renumber one. The status moves forward through `abierto -> resuelto -> verificado ->
cerrado`. See [docs/fixes/README.md](docs/fixes/README.md) for the index, the template and the
states.

## Repository rules

- Keep the product general-purpose: no customer database or project names, machine paths or
  credentials in versioned files. Use placeholders such as `sql.example.local` and `your_login`.
- Decisions and their rationale are recorded in `docs/decisions/`.
- Record notable changes under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md), using the same terms
  as the change.
- Do not commit `dist/`; build it before starting the server or packing the release.
