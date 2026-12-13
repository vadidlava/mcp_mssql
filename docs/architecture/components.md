# Components

Catalogue of the modules, classes and files that make up `mssql-mcp`, with the responsibility each
one owns. Architecture and flows are in [README.md](README.md).

---

## 1. Module map

```
src/
  index.ts                     process entry point: .env, stdio, signals, shutdown
  server.ts                    McpServerFactory: builds services and tool factories
  core/
    application.ts             ApplicationFactory: the object graph
    context.ts                 AppContext = { config, registry, logger }
    dependencies.ts            ServiceDependencies = { reader }
    config.ts                  ConfigLoader / ConfigProvider
    errors.ts                  AppError / ErrorMapper
    guard.ts                   SqlGuard
    sql.ts                     SqlText
    format.ts                  ResultFormatter
    numbers.ts                 Numbers
    logger.ts                  ConsoleLogger / LoggerFactory
    query.ts                   SqlReader
    stream.ts                  RowStream
    transactions.ts            TransactionRunner
    connections/
      connection-factory.ts    picks a strategy
      strategies.ts            SqlLoginStrategy / WindowsAuthStrategy
      pool-registry.ts         pool cache keyed by alias::database
  mcp/
    registrar.ts               ToolRegistrar
    annotations.ts             ToolAnnotationsCatalog
    approval.ts                requestHumanApproval (MCP elicitation)
    schemas.ts                 shared Zod fragments (connection, database)
  features/
    connections/               service + contracts + tools
    catalog/                   service + contracts + queries + tools + diff
    data/                      service + procedure + contracts + tools
    write/                     service + contracts + tools
    diagnostics/               service + contracts + queries + tools
    security/                  service + contracts + queries + tools
    export/                    service + jobs + contracts + tools
```

Every feature folder exposes a `*ToolFactory` with a single `register(server)` method. A feature
without SQL of its own has no `queries.ts`; SQL lives in `queries.ts` as exported `*_SQL`
constants so the integration suite can execute it.

---

## 2. `core/` — infrastructure

| Component | File | Responsibility |
| --- | --- | --- |
| `ConfigLoader` | `config.ts` | Parses the environment: simple `MSSQL_*` block, `MSSQL_CONN_<ALIAS>_*` blocks, limits, TLS, timeouts; derives the profile |
| `ConfigProvider` | `config.ts` | Resolves a connection spec, reports effective values and default alias |
| `AppError` / `ErrorMapper` | `errors.ts` | Public error contract (`code`, `message`, `hint`) and driver error translation |
| `SqlGuard` | `guard.ts` | Classifies statements (read, DML, DDL, security, other) and flags destructive or non-transactional ones |
| `SqlText` | `sql.ts` | Identifier quoting, qualification and statement normalisation; pure functions |
| `RowStream` | `stream.ts` | Executes a request, consumes the driver stream row by row, enforces row/cell/memory limits and a hard deadline, aggregates result sets |
| `SqlReader` | `query.ts` | Read path shared by features: acquires a pooled connection, applies configured limits, returns the summary |
| `TransactionRunner` | `transactions.ts` | Transaction primitives with hard timeouts: begin/commit/rollback, quiet rollback and close helpers, `settleWithin`. The policy (`dryRun`, `maxAffectedRows`) lives in `WriteService` |
| `ResultFormatter` | `format.ts` | JSON serialisation within a character budget; cell truncation; CSV/JSONL row rendering |
| `Numbers` | `numbers.ts` | `clamp` for numeric options: one implementation instead of a per-feature copy |
| `ConsoleLogger` / `LoggerFactory` | `logger.ts` | stderr-only logging with key redaction (`password`, `secret`, `token`, `credential`) |
| `ConnectionFactory` + strategies | `connections/` | Chooses `SqlLoginStrategy` (tedious) or `WindowsAuthStrategy` (msnodesqlv8) |
| `PoolRegistry` | `connections/pool-registry.ts` | Lazy pools keyed by `alias::database`; `closeAll()` on shutdown |
| `ApplicationFactory` | `application.ts` | Composes config, logger, registry, context, server and jobs; never exits the process |

---

## 3. `mcp/` — protocol surface

| Component | File | Responsibility |
| --- | --- | --- |
| `ToolRegistrar` | `registrar.ts` | The only registration path: serialises results, maps errors to the public contract and logs failures |
| `ToolAnnotationsCatalog` | `annotations.ts` | Read-only / procedure / write annotations advertised to clients |
| `requestHumanApproval` | `approval.ts` | MCP elicitation prompt for destructive operations; fails closed when the client cannot ask |
| Shared schemas | `schemas.ts` | `connection` and `database` fields reused by several contracts |

Adding a tool means declaring a contract and a handler; serialisation and error mapping are
already handled here.

---

## 4. `features/` — capabilities

| Feature | Tools | Service | Notes |
| --- | --- | --- | --- |
| **connections** | `connections_list`, `connections_test`, `databases_list` | `ConnectionsService` | Never opens a connection for `connections_list`; never returns passwords |
| **catalog** | `schemas_list`, `objects_list`, `objects_search`, `object_describe`, `object_definition`, `object_dependencies`, `object_diff`, `columns_find`, `parameters_find` | `CatalogService` (+ `diff.ts`) | Catalog views only; `object_diff` compares existence, type and the SHA-256 of module definitions, not columns or indexes |
| **data** | `query_run`, `table_sample`, `table_profile`, `data_search`, `query_plan`, `procedure_exec` | `DataService` + `ProcedureService` | `query_run` is read-only by contract; `procedure_exec` runs allow-listed procedures in a transaction the server rolls back unless the procedure commits or ends it |
| **write** | `execute_sql` | `WriteService` | Registered only in the `full` profile; requires `readwrite` access and `confirm:true` |
| **diagnostics** | `server_info`, `database_health`, `activity_snapshot`, `performance_report` | `DiagnosticsService` | DMVs; requires `VIEW SERVER STATE` for the server-wide reports |
| **security** | `security_audit` | `SecurityService` | Six scopes: logins, users, roles, permissions, object permissions, server permissions |
| **export** | `export_start`, `export_status`, `export_cancel` | `ExportService` + `ExportJobManager` | In-process queue, CSV/JSONL, bounded by rows, bytes, duration and concurrency |

Twenty-seven tools in total. Each tool's inputs are Zod contracts in its `contracts.ts`; the
descriptions are written for an LLM to choose between them.

---

## 5. Dependency rules

```
index.ts
  |
  v
core/application.ts  (ApplicationFactory)
  |            |
  |            +--> core/config.ts, core/logger.ts, core/connections/pool-registry.ts
  v
server.ts  (McpServerFactory)
  |            |
  |            +--> mcp/registrar.ts, mcp/annotations.ts
  v
features/<area>/{service,tools}
  |
  v
core/{query,guard,stream,format,errors,sql,transactions,connections}
  |
  v
mssql / tedious / msnodesqlv8
```

Rules that keep the graph acyclic and testable:

- `core/` stays independent of the feature layer; the single exception is `application.ts`, which
  composes the whole graph (`server.ts` and the export job manager) on purpose.
- Tool factories stay thin: contract plus a call into one service method. The safety tools are the
  deliberate exception — `write` and `export` classify the batch (and `write` requests approval)
  before delegating.
- Services receive `AppContext` and `ServiceDependencies` through the constructor; nothing reaches
  for `process.env` or a global pool.
- A feature may depend on another only for semantics — `DataService` takes `CatalogService` to
  resolve table metadata before sampling or profiling.
- `index.ts` is the only file allowed to call `process.exit`.

---

## 6. Where to change what

| Change | Files |
| --- | --- |
| A new tool in an existing area | `features/<area>/contracts.ts` → `service.ts` → `tools.ts` |
| A new catalog query | `features/<area>/queries.ts` (exported `*_SQL`), plus `test/queries.test.ts` and `test/integration/feature-queries.test.ts` |
| A new limit or environment variable | `core/config.ts` (default and bounds), `docs/README.md` table, `.env.example` |
| A new error classification | `core/errors.ts`, with a case in `test/stream.test.ts` or `test/guard.test.ts` |
| Write-safety behaviour | `core/guard.ts`, `core/transactions.ts`, `features/write/service.ts` |
| A new feature area | `features/<area>/` (service, contracts, queries, tools), wired in `server.ts` |
