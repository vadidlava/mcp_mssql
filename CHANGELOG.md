# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.8] - 2026-12-27

### Fixed

- `query_run` and `query_plan` accept read-only `OPENQUERY(server, 'SELECT ...')` inside an
  outer `SELECT`/`WITH`, rejecting non-read, variable, concatenated, semicolon or nested forms
  with a specific `OPENQUERY rejected: ...` `PERMISSION_DENIED`; `export_start`, `execute_sql`
  and `procedure_exec` stay strict and `OPENROWSET`/`OPENDATASOURCE` remain blocked (`fix_011`).

## [0.1.7] - 2026-12-19

### Changed

- The README starts with a three-step quick start, expandable setup examples for seven MCP
  clients, and links to tools, security defaults, and documentation.

## [0.1.6] - 2026-12-17

### Fixed

- `data_search` with a single column in `columns` generates valid SQL and returns the
  matching rows instead of a SQL Server `CONCAT` error (`fix_009`).
- `export_cancel` on a running job reaches the terminal `cancelled` state without
  `uncaughtException` or `unhandledRejection` (`fix_010`).

## [0.1.5] - 2026-12-16

### Removed

- `.agents/` and `.opencode/` from the release branch. Development tooling remains available on `develop`.

## [0.1.4] - 2026-12-16

### Added

- GitHub Actions publishes tagged releases to npm using Trusted Publishing (OIDC).
- The README documents how to install the package from npm with `npx` or `npm install -g`.

### Fixed

- The documentation layout test ignores hidden files such as `.DS_Store` (`fix_008`).

### Removed

- The project-specific `opencode.json`. OpenCode server entries can be stored in the user's configuration.

## [0.1.2] - 2026-12-13

### Added

- npm distribution identity `@vadidlava/mssql-mcp`, installed with `npx @vadidlava/mssql-mcp`;
  `package.json` carries `mcpName`, `repository`, `license`, `keywords`,
  `publishConfig.access: public` and a `prepack` build step, and the binary stays `mssql-mcp`.
- `server.json`: MCP Registry manifest for `io.github.vadidlava/mssql-mcp`, with the npm package,
  exact version, stdio transport and the required `MSSQL_*` variables (`MSSQL_PASSWORD` marked as a
  secret).
- `.github/workflows/ci.yml`: GitHub Actions `ci` job on Node.js 22 that runs `npm ci`,
  `npm run typecheck`, `npm run format:check`, `npm test` and `npm run build` on pushes and pull
  requests to `develop` and `main`.
- `CONTRIBUTING.md`: branch flow from `develop`, the four required checks, local setup and test
  commands, the defect register under `docs/fixes/`, and the repository rules.
- Root `README.md`: product overview, requirements, `npx` install, one configuration block per
  harness, tools summary, security defaults, first verification and troubleshooting.
- `docs/decisions/DECISION-DISTRIBUCION-2026-12-13.md`: npm identity, verified name collision,
  first-commit scope, authentication method and lockfile limitation.

### Changed

- `docs/README.md` and `docs/guides/INSTALLATION.md` document the `npx` path and the supported
  harnesses with OS-neutral commands; `docs/README.md` also marks the deprecated VS Code format.
- `AGENTS.md` §7 now records the measured repository state: the lockfile and `opencode.json` exist,
  and `npm test` passes.
- Prettier (4-space indentation) applied to `src/`, `test/` and `scripts/`, so `npm run
  format:check` exits 0 without a semantic change.
- `docs/process/BRANCHING.md`: the release steps now describe the flow the remote permits — the
  version bump is prepared in `develop`, and the tag is created on `main` after the merge.

### Fixed

- `fix_006` and `fix_007`: `procedure_exec` with two or more parameters, and tolerant catalog
  inputs. Both were verified in November 2026 and are closed by this release's tag.

## [0.1.1] - 2026-11-10

### Added

- `parameters_find`: find the procedures and functions that accept a given parameter name or data
  type, so a routine can be located without knowing a naming convention.
- `objects_list` accepts `signature:true` and returns the parameters of each procedure or function
  in the same call; `object_describe` now reports `has_default_value` (only maintained for CLR
  routines) and `is_cursor_ref` per parameter.
- `objects_list` also lists constraints, table types and user-defined types. User-defined types come
  from `sys.types`, table types from `sys.table_types` (their `sys.objects` row is an internal entry
  with a generated name), and constraints from `sys.objects` type codes.
- `parameters_find` no longer requires `pattern`: any one of `pattern`, `objectName`, `schema` or
  `dataType` is enough, and a leading `@` in `pattern` is ignored.
- `object_describe`, `object_definition` and `object_dependencies` accept `schema.name` in `name`,
  and `objects_list`/`objects_search` accept `user_defined_type` as an alias of `type`.

### Fixed

- The MCP `initialize` response reported a hardcoded version. It now reads `version` from
  `package.json`, so a release tag and the version clients see cannot drift.

- `procedure_exec` joined stored procedure arguments without commas, so any procedure called with
  two or more parameters failed with SQL error 102 ("Incorrect syntax near '@parameter'"). The
  batch is now built by `buildProcedureCall()`; covered by a unit test and a `qa:live` check
  (`fix_006`).

### Changed

- The QA configuration in `opencode.json` no longer pins a procedure allow-list; the generic
  default (system procedures only) applies. A team-specific list belongs to a local, unversioned
  environment variable, and `test/genericity.test.ts` now rejects both that override and a client
  procedure prefix in the file.
- Dependencies are pinned to exact versions in `package.json` (no `^`/`~`), mirrored in
  `package-lock.json`. The versioned `.npmrc` sets `save-exact=true` and `engine-strict=true`, so a
  new install keeps writing exact versions and refuses Node older than 22; it must never carry
  credentials. `test/dependencies.test.ts` enforces all three rules.
- Issue reports moved from loose files in `docs/` to `docs/fixes/fix_<NNN>-<slug>/`, with an index
  (`docs/fixes/README.md`), a template and a forward-only status (`abierto`, `resuelto`,
  `verificado`, `cerrado`). Existing reports keep their original id and are numbered `fix_001` to
  `fix_005`.
- `test/genericity.test.ts` now scans every note under `docs/` (not just the top level) for machine
  paths, and checks that the fix index and template exist.
- New `test/fix-reports.test.ts`: every folder in `docs/fixes/` is named `fix_<NNN>-<slug>`, has a
  row in the index and carries a `**Estado:**` header.
- `docs/` is grouped by purpose (`guides/`, `process/`, `decisions/`, `fixes/`, `history/`), with the
  map in `docs/README.md` and the root `README.md`. `test/docs.test.ts` fails if a note lands back in
  the `docs/` root or if a relative markdown link no longer resolves.
- New `docs/architecture/README.md` (purpose, principles, layers, tool-call lifecycle, write-safety
  pipeline, exports, extension points) and `docs/architecture/components.md` (module map, class
  catalogue, dependency rules), plus `docs/guides/INSTALLATION.md` (prerequisites, install,
  configuration recipes, client wiring, verification, upgrade). Diagrams are plain ASCII, no
  external renderer. The duplicate architecture section in `docs/README.md` collapsed into a summary
  plus links, and its tail points to the new documents.

## [0.1.0] - 2026-11-10

### Added

- Initial baseline of the MCP server: catalog exploration, bounded read-only queries, controlled
  writes, diagnostics, security auditing and asynchronous exports.
- Environment-only configuration, multiple named connections, read-only profile by default and a
  procedure allow-list.
- Unit test suite (no SQL Server required), opt-in LocalDB integration suite and live QA scripts.
- Repository hygiene: `.gitattributes`, a block-based `.gitignore` and a general-purpose guard in
  `test/genericity.test.ts` extended with a machine-path rule.

### Changed

- MCP server entries use a repository-relative command (`node dist/index.js` with `cwd: "."`)
  instead of absolute paths.
