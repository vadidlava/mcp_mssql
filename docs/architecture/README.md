# Architecture

How `mssql-mcp` is built, why it is shaped this way and where each responsibility lives.
For the tool reference see the [user guide](../README.md); for a component-by-component
catalogue see [components.md](components.md).

---

## 1. Purpose

`mssql-mcp` gives an MCP-capable agent bounded, auditable access to SQL Server over `stdio`.
One process serves one client session; the client decides what to ask, the server decides what
is allowed and how much comes back.

| Goal | How it is met |
| --- | --- |
| Explore without guessing | Catalog and schema tools: objects, columns, definitions, dependencies, diffs |
| Read safely | `query_run` accepts only reads, streams rows and enforces row, cell and response limits |
| Write deliberately | Three independent gates: connection `access`, server `profile` and per-call `confirm:true` |
| Diagnose | Server info, database health, activity snapshot, waits, top queries, missing indexes, index usage |
| Audit | Logins, users, roles and permissions from the catalog views |
| Handle large results | Asynchronous CSV/JSONL exports with concurrency, size and retention limits |

**Non-goals.** It is not an HTTP service, an ORM, a credential store, a full T-SQL parser, or a
replacement for database permissions. The guard reduces accidents; SQL Server grants remain the
final control.

**Audiences.** Coding agents that read the tool descriptions (see
[the agent guide](../guides/GUIA-PARA-AGENTES.md)), and maintainers who extend the server
(section 9).

---

## 2. Design principles

1. **Environment-only configuration.** One process, one config, no `connections.json`, no Docker.
   The same build runs in every environment; only variables change.
2. **One path for every tool.** `ToolRegistrar` serialises results, maps errors and logs. Feature
   tool factories declare a contract and a handler, nothing else.
3. **Fail closed.** Anything that cannot be verified (a procedure definition that cannot be read,
   a client that cannot show an approval prompt) is denied, never assumed safe.
4. **Bounded by default.** Rows, cell size, response size, memory, export size and time all have
   limits. Where a ceiling is a policy — `MSSQL_MCP_MAX_AFFECTED_ROWS` — a call may lower it but
   never raise it; row limits can also be tuned per connection by configuration.
5. **Stream, do not buffer.** The driver stream is consumed row by row, so a large table does not
   become a large heap allocation.
6. **Compose at the edge.** `index.ts` owns the process (signals, `.env`, shutdown);
   `ApplicationFactory` builds the graph; nothing else calls `process.exit`.

---

## 3. System context

```
+---------------------------------------+
|               MCP client              |
|       OpenCode, Claude, IDE, ...      |
+---------------------------------------+
                    |
stdio: JSON-RPC 2.0 - one process per client session
                    |
+---------------------------------------+
|                mssql-mcp              |
|           node dist/index.js          |
+-------------------+-------------------+
                    |
        +-----------+-----------+
        |                       |
        v                       v
        SQL Server pools        export files
        one per alias::db       CSV / JSONL, OS temp
```

The process never listens on the network: no port, no HTTP. It speaks MCP on `stdin`/`stdout`,
writes logs to `stderr` only, and opens outbound SQL pools lazily on the first call that needs one.

---

## 4. Layers

```
+---------------------------------------------------------------------------+
| index.ts      stdio transport, .env loading, signals and shutdown         |
+---------------------------------------------------------------------------+
| server.ts     McpServerFactory: builds services, wires tool factories     |
+---------------------------------------------------------------------------+
| features/     service + contracts + queries + tools, one folder per area  |
+---------------------------------------------------------------------------+
| mcp/          ToolRegistrar, ToolAnnotationsCatalog, human approval       |
+---------------------------------------------------------------------------+
| core/         config, guard, stream, format, errors, transactions, pools  |
+---------------------------------------------------------------------------+
| drivers       mssql + tedious (SQL auth), msnodesqlv8 (optional, Windows) |
+---------------------------------------------------------------------------+
```

Dependencies point downwards: `features` use `core` and `mcp`; nothing in `core/` imports a feature
at runtime. The one deliberate exception is `application.ts`, which composes the whole graph. A
feature may use another when the semantics require it — `DataService` receives `CatalogService` to
resolve object metadata before sampling or profiling a table.

---

## 5. Lifecycle of a tool call

```
+-----------------------------------------------------------------------------------+
| 1  SDK validates the payload against the Zod contract (features/*/contracts.ts)   |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
| 2  Tool handler runs its safety pre-checks, then calls one service method         |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
| 3  Service resolves the alias, then reads catalog metadata or builds SQL text     |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
| 4  SqlGuard classifies the statement before anything is executed                  |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
| 5  RowStream executes with a hard deadline and collects bounded rows              |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
| 6  ResultFormatter serialises within MSSQL_MCP_MAX_RESPONSE_CHARS                 |
+-----------------------------------------------------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
|    ToolRegistrar returns content[], or { error: { code, message, hint } }         |
+-----------------------------------------------------------------------------------+
```

1. The SDK validates the payload against the Zod contract in `features/<area>/contracts.ts`.
2. The tool handler calls one service method. No SQL and no branching logic live in the tool.
3. The service resolves the alias through `PoolRegistry`, then either reads catalog metadata or
   hands SQL text to `SqlReader`.
4. `SqlGuard` classifies the statement before execution; `RowStream` executes it with a hard
   deadline and collects bounded rows (all result sets, not only the first).
5. `ResultFormatter` serialises the result within `MSSQL_MCP_MAX_RESPONSE_CHARS`.
6. Any thrown `AppError` becomes `{ error: { code, message, hint? } }` with `isError: true`.

Error codes are the public contract: `CONFIG_ERROR`, `CONNECTION_ERROR`, `PERMISSION_DENIED`,
`VALIDATION_ERROR`, `QUERY_ERROR`, `TIMEOUT`, `CANCELLED`, `NOT_FOUND`, `LIMIT_EXCEEDED`,
`TXN_UNCERTAIN`, `INTERNAL_ERROR`. A driver message is mapped to one of them by `ErrorMapper`; the
raw SQL text and stack traces stay in the logs.

---

## 6. Safety pipeline

Three gates stand between an agent and a write — the profile, the connection access and the
per-call confirmation — and a destructive statement adds a fourth: human approval. The checks run
in the order below.

```
+---------------------------------------------------------------------------+
| profile == "full"                                                         |
|   no -> execute_sql is not registered at all in the readonly profile      |
+---------------------------------------------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| destructive statement and confirm == true                                 |
|   yes -> MCP elicitation; denied or unavailable -> PERMISSION_DENIED      |
+---------------------------------------------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| connection access == "readwrite"                                          |
|   no -> PERMISSION_DENIED                                                 |
+---------------------------------------------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| confirm == true, for any statement that is not a read                     |
|   no -> { executed: false, confirmationRequired: true }; nothing runs     |
+---------------------------------------------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| dryRun / transaction / maxAffectedRows set?                               |
|   yes -> managed transaction: reject COMMIT, ROLLBACK, SAVE TRAN, EXEC,   |
|          SET NOCOUNT; roll back when the affected count is too high       |
+---------------------------------------------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| execution                                                                 |
+---------------------------------------------------------------------------+
```

Two details worth knowing:

- A missing `confirm` is a **normal response, not an error**: `execute_sql` returns the classified
  statements with `executed: false` and `confirmationRequired: true` so the agent can decide.
- Approval is requested in the write tool before the access check runs, so a destructive call with
  `confirm:true` on a read-only connection may prompt and then be denied. Nothing executes either
  way.

`procedure_exec` follows a parallel path on an isolated connection: the allow-list is checked
first, then the procedure runs inside a transaction the server rolls back unless the procedure
commits or ends it, which the server detects and reports as an error. A procedure that issues
`COMMIT` or ends the managed transaction is detected afterwards, and the call fails without a
guarantee that its changes were rolled back. A procedure whose definition cannot be read instead
asks for explicit human approval and runs only if the user approves. Rollback is not a sandbox:
it cannot undo non-transactional side effects, so the allow-list stays closed by default.

`query_run` never reaches this pipeline: it accepts only reads plus `DECLARE`/`SET` of variables
and `INSERT` into a table variable, and rejects `EXEC`, `SELECT INTO`, `OPENROWSET`, `BULK`,
`WAITFOR`, `OUTPUT ... INTO` and `NEXT VALUE FOR`. `query_run` and `query_plan` also accept
read-only `OPENQUERY` with the same prior validation (a literal inner query starting with
`SELECT`/`WITH`, no `;`, no write/execution/PL-SQL keyword, no `q'...'`); no other path
(`export_start`, `execute_sql`, `procedure_exec` or the variable-statement mode) enables it.

---

## 7. Connections and pooling

```
config (environment)
        |
        v
ConnectionFactory
        |
        +--> SqlLoginStrategy      mssql / tedious
        |
        +--> WindowsAuthStrategy   msnodesqlv8 (optional)
        |
        v
PoolRegistry ...... key: alias::database (lazy, cached)
```

- The simple `MSSQL_*` block becomes the alias `default`; `MSSQL_CONN_<ALIAS>_*` blocks add
  aliases. `MSSQL_MCP_CONNECTIONS` can restrict which ones load.
- A pool is opened on first use and cached per `alias::database`. A tool omits `connection` only
  when a single alias exists.
- TLS settings are resolved per alias and reported by `connections_list`; passwords never leave
  the process.

---

## 8. Export jobs

Exports are asynchronous so a slow read never blocks the agent.

```
export_start
     |
     v
  queued ------> running ------> completed
     |              |
     |              +----------> failed
     +-------------------------> cancelled   (export_cancel or shutdown)
```

- `ExportJobManager` is an in-process queue limited by `MSSQL_MCP_MAX_CONCURRENT_EXPORTS`.
- A job writes to a UUID-named file under `MSSQL_MCP_EXPORT_DIR` (OS temp by default), capped by
  `MSSQL_MCP_MAX_EXPORT_ROWS`, `MSSQL_MCP_MAX_EXPORT_BYTES` and `MSSQL_MCP_EXPORT_TIMEOUT_MS`.
- Finished jobs are forgotten after `MSSQL_MCP_EXPORT_RETENTION_HOURS`; partial files are deleted
  on cancel and failure.
- Only a single result set can be exported; the job fails with an explicit message otherwise.

---

## 9. Extending the server

Add a tool (the common case):

1. Describe the input in `features/<area>/contracts.ts` (Zod).
2. Add the SQL as an exported `*_SQL` constant if it reads catalog views, so the integration suite
   can execute it.
3. Implement the method on the feature service. The tool factory declares the contract, runs any
   safety pre-check (guard, approval) and calls the service; it does not build SQL or results.
4. Register it in `features/<area>/tools.ts` through `ToolRegistrar`, with annotations from
   `ToolAnnotationsCatalog`.
5. Add unit coverage, and integration coverage in `test/integration/feature-queries.test.ts` when
   a query constant is new.

Add a feature area: create `features/<area>/` with the same shape (`contracts.ts`, `service.ts`,
`tools.ts`, plus `queries.ts` when it owns SQL), build the service in `McpServerFactory`, and
register its tool factory there. Nothing else changes.

---

## 10. Related documents

| Document | Contents |
| --- | --- |
| [components.md](components.md) | Module and class catalogue with responsibilities |
| [Installation and configuration](../guides/INSTALLATION.md) | Prerequisites, install, client wiring, verification |
| [User guide](../README.md) | Tool reference and the full environment variable table |
| [Agent guide](../guides/GUIA-PARA-AGENTES.md) | Which tool an LLM should choose and why |
| [Decisions](../decisions/REPORTE-LLM-2026-11-04.md) | Why the current behaviour is what it is |
