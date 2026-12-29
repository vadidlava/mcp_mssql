# mssql-mcp

An MCP (Model Context Protocol) server for Microsoft SQL Server, designed for coding agents such as OpenCode, Codex, Claude Desktop and other MCP clients...

## Documentation map

| Folder | What lives here |
| --- | --- |
| `docs/README.md` | This guide: tools, exports, security and the full environment table |
| `architecture/` | Purpose, layers, request flow, safety pipeline and component catalogue |
| `guides/` | [Installation and configuration](guides/INSTALLATION.md) and the agent guide |
| `process/` | Branches, releases, roadmap and dependency policy |
| `decisions/` | Decision records with their rationale |
| `fixes/` | One folder per reported defect, with state and evidence |
| `history/` | Historical session context; verify it against code, not prose |

> **Guía para agentes LLM:** [`guides/GUIA-PARA-AGENTES.md`](guides/GUIA-PARA-AGENTES.md) — qué herramienta usar, guardas (`PERMISSION_DENIED`), rollback de `procedure_exec`, quirks de `export_start` y una verificación rápida para conectar un cliente nuevo. Complementa este README.

---


This server uses **stdio only**, writes logs to **stderr only**, supports **multiple connections**, and is safe for exploring schemas, querying data, running diagnostics, auditing security, controlled writes and large exports.

No Docker, no `connections.json`: configuration is environment-only.

## Why this server

- Explore databases without guessing names: schemas, objects, definitions, dependencies and columns.
- Run parameterized read-only queries with bounded rows and response sizes.
- Run DML/DDL only when explicitly allowed: `readwrite` connection + `full` profile + `confirm:true`.
- Never load an entire table into memory: streaming, row limits, byte limits and cancellation.
- Export large results asynchronously to CSV/JSONL, then poll or cancel the job.
- Inspect DBA health: server info, database files/backups, activity, waits, top queries, missing indexes and index usage.
- Audit logins, users, roles and permissions.

## Requirements

- Node.js **22 or newer** (developed with Node 24).
- Network access to SQL Server and a SQL login (or Windows authentication).
- Optional for Windows authentication: `msnodesqlv8` and an installed ODBC driver (for example, ODBC Driver 18 for SQL Server).

## Architecture

The code is deliberately layered and feature-oriented, using **classes plus factories**, not a
hexagonal/ports-and-adapters design. The full description — purpose, layers, the lifecycle of a
tool call, the write-safety pipeline and the component catalogue — is in
[`architecture/README.md`](architecture/README.md) and
[`architecture/components.md`](architecture/components.md).

In one line: `index.ts` owns the process, `ApplicationFactory` builds the graph,
`McpServerFactory` wires seven feature services, `ToolRegistrar` is the only tool registration
path, and `core/` holds configuration, the SQL guard, streaming, formatting, errors and the pool
registry. Connections are created by `ConnectionFactory` (SQL login via `tedious`, or Windows auth
via `msnodesqlv8`) and cached per `alias::database` by `PoolRegistry`, opened lazily on first use.

## Install and build

The server has no interface of its own: it is a process that speaks MCP over stdin/stdout. There are two ways to consume it:

- **Installed in a harness** — the client starts the process and passes the environment. This is the normal mode for daily use; see [MCP client configuration](#mcp-client-configuration).
- **Used locally** — start it from a checkout, or from the packed/global package, for development, QA or a client that only accepts a command line.

For a step-by-step setup — prerequisites, client wiring and verification — see
[`guides/INSTALLATION.md`](guides/INSTALLATION.md). The short version:

```shell
npm ci
npm run build
```

Dependencies are pinned to exact versions in `package.json` and resolved in `package-lock.json`;
`npm ci` installs that tree and fails if the two disagree. Upgrading a package is a deliberate,
reviewed change, not something an install does in the background (see `docs/process/BRANCHING.md`).

Run the server locally:

```shell
node dist/index.js
```

The process speaks MCP over stdin/stdout. It is not an HTTP server.

### Global install (use from any project)

Install the package once, then clients can start it with the `mssql-mcp` command. No project needs to know where the repository lives:

```shell
npm run build
npm install -g .
```

Or install a packed tarball, which is the same package npm publishes:

```shell
npm pack
npm install -g ./vadidlava-mssql-mcp-0.1.10.tgz
```

Verify the global package is installed with `npm ls -g @vadidlava/mssql-mcp`; the `mssql-mcp` command is then on `PATH` on every platform.

No install is needed: a client can run it with `npx -y @vadidlava/mssql-mcp` (or
`"command": "npx", "args": ["-y", "@vadidlava/mssql-mcp"]`). `npx` downloads the package from npm
on first use; the checkout and the tarball remain valid for development.

Then configure clients with `"command": ["mssql-mcp"]` (see "MCP client configuration"). Uninstall with `npm uninstall -g @vadidlava/mssql-mcp`.

> The optional `msnodesqlv8` native package may require approved install scripts. If Windows authentication is needed and the package did not build, run `npm install msnodesqlv8` in an environment that allows native builds. SQL authentication only needs the bundled `tedious` driver.

## Configuration

This section is the exhaustive reference. For copy-paste recipes (single connection, several
aliases, a client entry point), see [`guides/INSTALLATION.md`](guides/INSTALLATION.md).

### Single connection

```ini
MSSQL_SERVER=sql.example.local
MSSQL_PORT=1433
MSSQL_DATABASE=YourDatabase
MSSQL_USER=your_login
MSSQL_PASSWORD=change_me
MSSQL_ACCESS=readonly
MSSQL_ENCRYPT=true
```

If only one connection exists, tools can omit `connection`. The alias is `default`.

For a local development server with a self-signed certificate, either trust the certificate or disable encryption:

```ini
MSSQL_TRUST_SERVER_CERTIFICATE=true
# or, for a closed lab only:
MSSQL_ENCRYPT=false
```

### Multiple connections

```ini
MSSQL_CONN_ERP_SERVER=erp-sql.example.local
MSSQL_CONN_ERP_DATABASE=ERP
MSSQL_CONN_ERP_USER=report_reader
MSSQL_CONN_ERP_PASSWORD=change_me
MSSQL_CONN_ERP_ACCESS=readonly

MSSQL_CONN_ARCHIVE_SERVER=archive-sql.example.local
MSSQL_CONN_ARCHIVE_DATABASE=Archive
MSSQL_CONN_ARCHIVE_USER=archive_reader
MSSQL_CONN_ARCHIVE_PASSWORD=change_me
MSSQL_CONN_ARCHIVE_ACCESS=readonly
```

Aliases are available as `erp` and `archive`. Add `connection` to a tool call when more than one alias exists.

To load only a subset:

```ini
MSSQL_MCP_CONNECTIONS=default,erp
```

If `MSSQL_MCP_CONNECTIONS` is set, only listed aliases are loaded. Include `default` to load the simple `MSSQL_*` connection. Omit the variable to load the simple connection (if configured) plus every discovered alias.

### Read-only versus read-write

- `MSSQL_ACCESS=readonly` (default) rejects all writes on that connection.
- `MSSQL_ACCESS=readwrite` allows writes on that connection.
- `MSSQL_MCP_PROFILE=readonly` hides `execute_sql` from the tool list (27 tools).
- `MSSQL_MCP_PROFILE=full` exposes `execute_sql` (28 tools, including `batch_validate`).

For backwards compatibility, `MSSQL_COMMAND=execute_sql` implies readwrite when `MSSQL_ACCESS` is not set. Prefer explicit `MSSQL_ACCESS`.

Even with readwrite access, non-read SQL requires `confirm:true`. `dryRun:true` executes in a transaction and rolls it back. `maxAffectedRows` rolls back DML if the affected row count is too high; DML is automatically wrapped in a transaction while that limit is nonzero. The configured `MSSQL_MCP_MAX_AFFECTED_ROWS` is a hard ceiling: a call can lower it but cannot raise it, and `maxAffectedRows:0` is rejected while the ceiling is active. Only `MSSQL_MCP_MAX_AFFECTED_ROWS=0` disables the limit globally. When the MCP manages the transaction, `COMMIT`, `ROLLBACK`, `SAVE TRAN`, `EXEC` and `SET NOCOUNT` are rejected.

`transaction:false` is an explicit opt-in per connection: it runs a batch exactly as sent, with no MCP-managed transaction, no rollback and no affected-row ceiling. For a writing batch it requires `MSSQL_ALLOW_UNMANAGED_BATCH=true` on the simple block or `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH=true` on an alias; a read-only batch may use it without the flag. Both default to `false` and do not inherit from one another. With `transaction:false`, `EXEC`, `BEGIN TRAN`/`COMMIT`/`ROLLBACK`/`SAVE TRAN` and `SET NOCOUNT` are allowed; a positive `maxAffectedRows` is rejected (the response reports `maxAffectedRows:null`) and `dryRun:true` with `transaction:false` is a `VALIDATION_ERROR`.

`GO` is an SSMS client separator and is stripped before sending. `GO;` and `GO n` with `n` other than 1 are rejected. In `execute_sql` each `GO`-separated segment is classified on its own, so a later segment cannot hide a write or an opaque call; the script is still sent as one batch.

### Timeouts

```ini
# milliseconds (preferred)
MSSQL_QUERY_TIMEOUT_MS=30000
MSSQL_CONNECT_TIMEOUT_MS=15000

# legacy seconds, accepted as a fallback
MSSQL_TIMEOUT=30
MSSQL_CONNECTION_TIMEOUT=15
```

Per-connection aliases accept `MSSQL_CONN_<ALIAS>_QUERY_TIMEOUT_MS`, `MSSQL_CONN_<ALIAS>_CONNECT_TIMEOUT_MS`, `MSSQL_CONN_<ALIAS>_TIMEOUT` and `MSSQL_CONN_<ALIAS>_CONNECTION_TIMEOUT` as well. Windows authentication uses `MSSQL_WINDOWS_AUTH=true` for the simple connection or `MSSQL_CONN_<ALIAS>_WINDOWS_AUTH=true` for an alias; `MSSQL_AUTH=windows` / `MSSQL_CONN_<ALIAS>_AUTH=windows` is equivalent.

### Environment files

The server loads `.env` from its working directory when present. It does not overwrite variables already set by the MCP client. To choose a different file:

```ini
MSSQL_MCP_ENV_FILE=C:\secure\mssql-mcp.env  # ruta de Windows
```

Passwords may be plaintext in the harness configuration for closed development environments, but they are never returned by a tool or written to logs. The logger redacts keys containing `password`, `pwd`, `secret`, `token` or `credential`.

### Important environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `MSSQL_SERVER` | — | Server host for the simple connection. |
| `MSSQL_PORT` | `1433` | TCP port. |
| `MSSQL_DATABASE` | — | Default database. |
| `MSSQL_USER` / `MSSQL_PASSWORD` | — | SQL authentication credentials. |
| `MSSQL_WINDOWS_AUTH` | `false` | Use Windows authentication (requires `msnodesqlv8`). |
| `MSSQL_AUTH` | `sql` | `sql` or `windows`. |
| `MSSQL_ACCESS` | `readonly` | `readonly` or `readwrite`. |
| `MSSQL_MCP_PROFILE` | derived | `readonly` or `full`. |
| `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL` | `true` | Global. When `false`, `execute_sql` skips human approval for destructive statements and dynamic `EXEC`; the response reports `destructiveApproval: "disabled"` and `confirm:true` is still required. |
| `MSSQL_ALLOW_UNMANAGED_BATCH` | `false` | Per connection: allow `execute_sql` with `transaction:false` for writing batches. Named connections use `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH`; no inheritance from the simple block. |
| `MSSQL_ENCRYPT` | `true` | Encrypt the SQL connection. |
| `MSSQL_TRUST_SERVER_CERTIFICATE` | `false` | Trust a self-signed certificate. |
| `MSSQL_INSTANCE` | — | Named instance, used instead of a port. |
| `MSSQL_MCP_CONNECTIONS` | auto | Allow-list of aliases. |
| `MSSQL_MCP_ALLOWED_PROCEDURES` | `sp_help,sp_helpdb,sp_helptext,...` | CSV allow-list for `procedure_exec`; a trailing `*` is supported. Reading object definitions does not depend on it. |
| `MSSQL_MCP_ALLOW_ALL_PROCEDURES` | `false` | When `true`, `procedure_exec` may run any procedure. The denylist, rollback, `COMMIT` detection and approval for destructive definitions still apply. |
| `MSSQL_MCP_MAX_ROWS` | `500` | Default maximum rows per tool response. |
| `MSSQL_MCP_MAX_RESPONSE_CHARS` | `50000` | Maximum serialized response size. |
| `MSSQL_MCP_MAX_CELL_CHARS` | `8000` | Truncate long string cells in query responses. |
| `MSSQL_MCP_MAX_AFFECTED_ROWS` | `1000` | Default DML safety limit. |
| `MSSQL_MCP_MAX_MEMORY_MB` | `512` | Approximate memory cap for buffered query rows. |
| `MSSQL_MCP_MAX_EXPORT_ROWS` | `1000000` | Hard export row cap. |
| `MSSQL_MCP_MAX_EXPORT_BYTES` | `1073741824` | Hard export byte cap. |
| `MSSQL_MCP_EXPORT_TIMEOUT_MS` | `600000` | Maximum export duration. |
| `MSSQL_MCP_MAX_CONCURRENT_EXPORTS` | `2` | Parallel export jobs. |
| `MSSQL_MCP_EXPORT_RETENTION_HOURS` | `24` | Cleanup age for finished jobs. |
| `MSSQL_MCP_EXPORT_DIR` | OS temp | Destination directory. |
| `MSSQL_MCP_CSV_BOM` | `false` | Add a UTF-8 BOM to CSV files. |
| `MSSQL_MCP_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. |

Per-connection overrides use the same suffix, for example `MSSQL_CONN_ERP_MAX_ROWS=1000`.

## Tools

### Connections

| Tool | Description |
| --- | --- |
| `connections_list` | List aliases, server, database, auth type, effective access and configured TLS settings. Never connects or returns passwords. |
| `connections_test` | Open a connection and return version, current database, login and configured TLS settings. Tests all aliases if omitted. |
| `databases_list` | List visible databases with state, recovery model and size. |

### Catalog and schema

| Tool | Description |
| --- | --- |
| `schemas_list` | List schemas. |
| `objects_list` | List tables, views, procedures, functions, triggers, synonyms, sequences, constraints, user-defined types (`type` or `user_defined_type`) and table types with paging. With `signature:true`, procedures and functions also carry their parameters. |
| `objects_search` | Search object names and optionally module definitions. |
| `object_describe` | Columns, parameters (procedures and functions, including `has_default_value`), primary key, foreign keys, indexes, estimated and optional exact row count. |
| `object_definition` | T-SQL definition of a view, procedure, function, trigger or constraint. |
| `object_dependencies` | Incoming and outgoing dependencies. |
| `object_diff` | Compare objects and module definitions between two connections or databases (development vs certification). Read-only; it does not diff table columns or indexes. |
| `columns_find` | Find columns by name and/or data type. |
| `parameters_find` | Find parameters by name or data type across procedures and functions, optionally filtered by routine name or schema. All filters are optional, but at least one is required; a leading `@` in `pattern` is ignored. Use it to locate a routine by what it accepts instead of guessing its name. |

`object_diff` compares object existence, object type and a SHA-256 hash of the module definition on both sides. `definitions:true` also returns both bodies for the first 20 differing objects. Modules whose definition cannot be read (for example `WITH ENCRYPTION`) are reported under `unverifiable`, never as equal. It needs SQL Server 2016 or later for `HASHBYTES` over `nvarchar(max)`.

Both sides of `object_diff` must be connections of the **same MCP server**. Each MCP process has its own set of connections. To compare development against certification in one call, add both connections to a single server with `MSSQL_CONN_<ALIAS>_*` variables.

`object_describe` lists procedure and function parameters (`name`, `data_type`, `is_output`, `is_readonly`, `is_cursor_ref`, `has_default_value`). SQL Server only maintains `has_default_value`/`default_value` in `sys.parameters` for CLR objects, so T-SQL defaults are not reported; read them from `object_definition` when needed ([sys.parameters](https://learn.microsoft.com/sql/relational-databases/system-catalog-views/sys-parameters-transact-sql)).

### Reading objects versus running procedures

Discovery is unrestricted: the catalog tools read the `sys.*` views of whatever database the connection points at, so nothing depends on a naming convention. To find a routine, search by object name, by the parameters it accepts (`parameters_find`) or by its definition (`objects_search` with `searchDefinitions`), then read it with `object_definition`.

Executing a procedure is the operator's decision: `procedure_exec` runs only what `MSSQL_MCP_ALLOWED_PROCEDURES` matches (system procedures by default), or anything when `MSSQL_MCP_ALLOW_ALL_PROCEDURES=true`. In both cases the call uses an isolated connection, runs inside a transaction the server rolls back unless the procedure commits or ends it, blocks `xp_*` and the dynamic-SQL entry points, and does not inspect the body of an allow-listed procedure and asks for human approval when the definition may delete data or objects.

### Data

| Tool | Description |
| --- | --- |
| `query_run` | Read-only batch: `SELECT`/`WITH ... SELECT`, plus `DECLARE`/`SET` of variables and `INSERT INTO` a table variable. Accepts and strips SSMS `GO` separators. Parameterized, bounded rows. In multi-set batches, `columns`/`rows` describe the first set, `resultSets`/`resultSetCount` contain every set, and `multipleResultSets:true` warns consumers to read all sets. |
| `procedure_exec` | Calls a procedure allowed by `MSSQL_MCP_ALLOWED_PROCEDURES` inside a transaction that is rolled back, on an isolated connection. Procedures with destructive definitions require explicit human approval through MCP elicitation; trusted metadata procedures and procedures without destructive tokens do not prompt. It rejects procedures that commit, end or replace the MCP-managed transaction. Dynamic SQL and OS procedures are blocked. Three-part names must match the selected database. It is not a sandbox: review the allowlist and use a least-privilege login. |
| `table_sample` | First N rows of a table or view, optionally selected columns. |
| `table_profile` | Row count, nulls, distinct values, min/max and top values for up to 20 scalar columns. |
| `data_search` | Search an exact value or substring across up to 10 tables. |
| `query_plan` | Estimated XML plan using `SET SHOWPLAN_XML`; the query is not executed. |
| `batch_validate` | Compile a batch with `SET NOEXEC ON` on an isolated connection without executing it. Returns `compiles:true`, or `compiles:false` with `error: { number, line, severity, state, message }`. Rejects `SET NOEXEC`/`SET PARSEONLY` in the batch. Not a dry run: runtime errors, missing objects (deferred name resolution), dynamic SQL, permissions and procedure bodies are not evaluated. Available in the readonly and full profiles. |

When a result set repeats a column name exactly, the driver merges those values into a single array and the response lists the names under `duplicateColumns` (`query_run`, `procedure_exec` and `execute_sql`).

`query_run` and `query_plan` reject DML, DDL, `EXEC`, `SELECT INTO`, `OPENROWSET`, `BULK`, `WAITFOR` and other unsafe statements. `query_run` additionally accepts `DECLARE @v`, `SET @v = ...` and `INSERT INTO @v` so read-only scripts with table variables work. The variable mode still rejects `OUTPUT ... INTO`, a second `INTO` clause and `NEXT VALUE FOR`, because those can write to a real table or advance a sequence. This guard is defense in depth; the SQL login's permissions are the real boundary.

`query_run` and `query_plan` also accept read-only `OPENQUERY`: only in those two tools, inside an outer `SELECT`/`WITH` statement, with a simple linked-server identifier (or one delimited by `[...]`/`"..."`) and a string-literal second argument holding a single inner query that starts with `SELECT` or `WITH`. The inner query must not contain `;`, write, execution or PL-SQL keywords (`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, `GRANT`, `REVOKE`, `DENY`, `EXEC`, `EXECUTE`, `CALL`, `BEGIN`, `DECLARE`, `COMMIT`, `ROLLBACK`, `SAVE`, `SAVEPOINT`, `INTO`, `WAITFOR`, `OPENQUERY`, `OPENROWSET`, `OPENDATASOURCE`, `BULK`, `NEXTVAL`) or Oracle alternative quoting `q'...'`; a nested `OPENQUERY` is rejected. `export_start`, `execute_sql` and `procedure_exec` are unchanged; `OPENROWSET` and `OPENDATASOURCE` remain rejected. A rejected `OPENQUERY` returns `PERMISSION_DENIED` with the specific message `OPENQUERY rejected: <reason>` and a `hint`.

`GO` is an SSMS separator, not T-SQL. It is removed before execution, so a script with `GO` is sent as one batch. `GO n` with `n > 1` is rejected because executing it once is not equivalent to SSMS; use separate calls if repetition is required. A `GO` inside a multi-line string literal is not supported.

`procedure_exec` uses a transaction and an isolated connection, but a rollback cannot undo a `COMMIT` or a non-transactional side effect performed inside the procedure. Use a least-privilege login and review the allowed procedures.

### Writes

| Tool | Description |
| --- | --- |
| `execute_sql` | DML/DDL with `confirm:true`, optional `dryRun`, explicit `transaction` (`true` managed; `false` unmanaged with the connection's `ALLOW_UNMANAGED_BATCH` opt-in) and `maxAffectedRows`. Hidden in readonly profile. |

Workflow:

1. Call with the SQL and no `confirm` → gets `confirmationRequired: true` and the classified statements.
2. Call with `dryRun: true, confirm: true` → executes in a transaction and rolls it back.
3. Call with `confirm: true` → commits (or rolls back if the affected-row limit is exceeded).

`DELETE`, `TRUNCATE`, `DROP`, `ALTER ... DROP/REMOVE`, `MERGE ... DELETE` and a dynamic `EXEC` (`EXEC(<expression>)` or `EXEC @variable`, whose body the tool cannot inspect) have an additional safeguard: the server sends an MCP elicitation request and waits for explicit user approval. `procedure_exec` requests approval only when the procedure definition contains destructive tokens or cannot be inspected; trusted metadata procedures (`sp_help`, `sp_helpdb`, `sp_helptext`, `sp_columns`, `sp_pkeys`, `sp_fkeys`, `sp_statistics`) do not prompt. If the user declines or the client cannot request approval, **nothing is executed**; a client that does not declare `capabilities.elicitation.form` fails with `PERMISSION_DENIED` naming the missing capability. `confirm:true` from the LLM is not sufficient for these operations. `dryRun:true` does not request approval because the transaction is always rolled back, unless the batch calls a procedure without `EXEC` or runs a dynamic `EXEC`. Setting `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` disables this gate for `execute_sql`; the response then reports `destructiveApproval: "disabled"` and `confirm:true` is still required.

### Diagnostics and security

| Tool | Description |
| --- | --- |
| `server_info` | Edition, version, uptime, CPU and memory (some fields need `VIEW SERVER STATE`). |
| `database_health` | State, recovery model, log reuse wait, files, size and last backup. |
| `activity_snapshot` | User sessions, requests, waits, blocking session and current statement. |
| `performance_report` | `top_queries`, `waits`, `missing_indexes` or `index_usage`. |
| `security_audit` | `logins`, `users`, `roles`, `permissions`, `object_permissions` or `server_permissions`. |

### Exports

| Tool | Description |
| --- | --- |
| `export_start` | Start an async read-only CSV/JSONL export. Returns a job ID and may wait briefly. |
| `export_status` | Get a job by ID, or list recent jobs when `jobId` is omitted. |
| `export_cancel` | Cancel a queued/running job and delete the partial file. |

Exports stream rows to disk with backpressure. They honor row/byte/time limits and can be cancelled. Finished files are kept for `MSSQL_MCP_EXPORT_RETENTION_HOURS`, then cleaned up on a later job start. Jobs themselves are in memory, so a server restart loses job state (files remain until cleanup).

Response shapes:

- `export_start`, `export_status` with `jobId` and `export_cancel` return the job under `job`: `{ "job": { "jobId": "...", "state": "...", ... } }`. The same fields are also copied at the top level (`jobId`, `state`, `filePath`, …) for compatibility. Top-level copies will be removed in a later version; read `job`.
- `export_status` without `jobId` returns `{ "jobs": [ ... ] }` (most recent 20).

Clients and LLMs should read the job from `job` and use `job.jobId` for `export_status` and `export_cancel`.

## MCP client configuration

This section is **mode 1: the server installed in a harness**. Every client starts the same local process and passes the environment; the server has no port and no interface of its own. Only the file, the root key and the command shape change — a wrong root key makes the client ignore the server silently.

| Harness | Configuration file | Root key |
| --- | --- | --- |
| Claude Desktop | `claude_desktop_config.json` | `mcpServers` |
| Claude Code | `.mcp.json` at the project root, or `claude mcp add` | `mcpServers` |
| VS Code with GitHub Copilot | `mcp-config.json` in the Copilot home, or `.mcp.json` at the workspace root | `mcpServers` |
| Cursor | `.cursor/mcp.json` | `mcpServers` |
| Codex | `config.toml` | `[mcp_servers.*]` |
| OpenCode | `opencode.json` | `mcp.servers` |
| Gemini CLI | `settings.json` | `mcpServers` |

Unless a client resolves a working directory (`cwd`), the command needs an **absolute** path to
`dist/index.js`. After a global install use the `mssql-mcp` command with no arguments. The shortest
form is `npx -y @vadidlava/mssql-mcp` (see "Global install").

### OpenCode

Add a local MCP server to your OpenCode configuration:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "mssql": {
        "type": "local",
        "command": ["node", "dist/index.js"],
        "cwd": ".",
        "environment": {
          "MSSQL_SERVER": "sql.example.local",
          "MSSQL_PORT": "1433",
          "MSSQL_DATABASE": "YourDatabase",
          "MSSQL_USER": "your_login",
          "MSSQL_PASSWORD": "{env:MSSQL_PASSWORD}",
          "MSSQL_ACCESS": "readonly",
          "MSSQL_ENCRYPT": "true",
          "MSSQL_MCP_ALLOWED_PROCEDURES": "sp_help,sp_helptext,sp_columns"
        },
        "timeout": {
          "execution": 300000
        }
      }
    }
  }
}
```

For a local lab server with a self-signed certificate, add `"MSSQL_TRUST_SERVER_CERTIFICATE": "true"`. `{env:NAME}` is resolved by OpenCode inside `environment`; keep the actual secret in the environment or a secret manager. Use `disabled: true` only when a server should remain configured but disconnected.

After a global install, replace the `command` with `["mssql-mcp"]`. Every example below follows the same rule: use `mssql-mcp` (or `command = "mssql-mcp"`) with no `args` instead of `node` plus a path.

`cwd` is resolved against the workspace, so `dist/index.js` is portable. Clients without a working-directory option need the absolute path to `dist/index.js` in `command`/`args` instead.

### Codex

```toml
[mcp_servers.mssql]
command = "node"
args = ["/absolute/path/to/repo/dist/index.js"]
startup_timeout_sec = 20
tool_timeout_sec = 60
default_tools_approval_mode = "writes"

[mcp_servers.mssql.env]
MSSQL_SERVER = "sql.example.local"
MSSQL_PORT = "1433"
MSSQL_DATABASE = "YourDatabase"
MSSQL_USER = "your_login"
MSSQL_PASSWORD = "REPLACE_ME"
MSSQL_ACCESS = "readonly"
MSSQL_ENCRYPT = "true"
```

Codex has a 60-second default tool timeout, which is why large exports are asynchronous. Keep `tool_timeout_sec` at 60 and use `export_status` to poll.

If your client supports tool allow-lists, start with:

```text
connections_list, connections_test, databases_list, schemas_list, objects_list,
objects_search, object_describe, object_definition, columns_find, parameters_find, query_run,
batch_validate, procedure_exec, table_sample, table_profile, data_search, query_plan, export_start,
export_status, export_cancel
```

Add `execute_sql`, diagnostics and security tools only when needed.

### Claude Desktop

Edit `claude_desktop_config.json` — in `%APPDATA%\Claude\` on Windows, `~/Library/Application Support/Claude/` on macOS or `~/.config/Claude/` on Linux — under the `mcpServers` key, then restart the app:

```json
{
  "mcpServers": {
    "mssql": {
      "command": "node",
      "args": ["/absolute/path/to/repo/dist/index.js"],
      "env": {
        "MSSQL_SERVER": "sql.example.local",
        "MSSQL_DATABASE": "YourDatabase",
        "MSSQL_USER": "your_login",
        "MSSQL_PASSWORD": "REPLACE_ME",
        "MSSQL_ACCESS": "readonly",
        "MSSQL_ENCRYPT": "true"
      }
    }
  }
}
```

### Claude Code

Register the server with the CLI from the project directory. `--scope project` writes `.mcp.json` at the repository root (committed with the project); the default scope is private to you:

```shell
claude mcp add --scope project mssql \
  -e MSSQL_SERVER=sql.example.local \
  -e MSSQL_DATABASE=YourDatabase \
  -e MSSQL_USER=your_login \
  -e MSSQL_PASSWORD=REPLACE_ME \
  -e MSSQL_ACCESS=readonly \
  -- node /absolute/path/to/repo/dist/index.js
```

The same file uses the `mcpServers` key when written by hand:

```json
{
  "mcpServers": {
    "mssql": {
      "command": "node",
      "args": ["/absolute/path/to/repo/dist/index.js"],
      "env": {
        "MSSQL_SERVER": "sql.example.local",
        "MSSQL_DATABASE": "YourDatabase",
        "MSSQL_USER": "your_login",
        "MSSQL_PASSWORD": "REPLACE_ME",
        "MSSQL_ACCESS": "readonly"
      }
    }
  }
}
```

Claude Code asks once before trusting a project server; `claude mcp list` shows whether it loaded.

### VS Code with GitHub Copilot

Use the portable `mcpServers` format. For every workspace, edit `mcp-config.json` in the Copilot home (`~/.copilot/mcp-config.json`, or `%USERPROFILE%\.copilot\mcp-config.json` on Windows; `$COPILOT_HOME` overrides the folder). For one workspace, use `.mcp.json` at its root:

```json
{
  "mcpServers": {
    "mssql": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/repo/dist/index.js"],
      "env": {
        "MSSQL_SERVER": "sql.example.local",
        "MSSQL_DATABASE": "YourDatabase",
        "MSSQL_USER": "your_login",
        "MSSQL_PASSWORD": "REPLACE_ME",
        "MSSQL_ACCESS": "readonly"
      }
    }
  }
}
```

The workspace-root `.mcp.json` has no working-directory field, so keep the absolute path; the workspace-root file may need the experimental `chat.mcp.workspaceRootConfig.enabled` setting.

> **Deprecated:** `.vscode/mcp.json` and the profile `mcp.json` use a top-level `servers` key and the Local harness. VS Code marks that harness deprecated and removes it in **February 2027**; new Copilot configurations use `mcpServers`.

### Cursor

Cursor reads `~/.cursor/mcp.json` for every workspace or `.cursor/mcp.json` inside one. It requires `type`:

```json
{
  "mcpServers": {
    "mssql": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/repo/dist/index.js"],
      "env": {
        "MSSQL_SERVER": "sql.example.local",
        "MSSQL_DATABASE": "YourDatabase",
        "MSSQL_USER": "your_login",
        "MSSQL_PASSWORD": "REPLACE_ME",
        "MSSQL_ACCESS": "readonly"
      }
    }
  }
}
```

### Gemini CLI

Gemini CLI reads `mcpServers` from `settings.json`, normally `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "mssql": {
      "command": "node",
      "args": ["/absolute/path/to/repo/dist/index.js"],
      "env": {
        "MSSQL_SERVER": "sql.example.local",
        "MSSQL_DATABASE": "YourDatabase",
        "MSSQL_USER": "your_login",
        "MSSQL_PASSWORD": "REPLACE_ME",
        "MSSQL_ACCESS": "readonly"
      }
    }
  }
}
```

Google replaced Gemini CLI with **Antigravity CLI** for unpaid and Google One accounts in June 2026. Check the vendor's migration guide before relying on the legacy client; the server side is unchanged.

## Usage examples

Conceptual tool arguments:

```json
{ "connection": "erp", "schema": "dbo", "type": "table", "pattern": "invoice" }
```

```json
{
  "connection": "erp",
  "sql": "SELECT TOP (20) InvoiceId, CustomerId, Total FROM dbo.Invoices WHERE CustomerId = @customerId",
  "params": { "customerId": 42 },
  "maxRows": 20
}
```

```json
{
  "connection": "erp",
  "sql": "UPDATE dbo.Invoices SET Status = @status WHERE InvoiceId = @id",
  "params": { "status": "Paid", "id": 1001 },
  "confirm": true,
  "dryRun": true,
  "maxAffectedRows": 1
}
```

```json
{
  "connection": "erp",
  "sql": "SELECT * FROM dbo.AuditLog",
  "format": "csv",
  "maxRows": 500000,
  "maxBytes": 209715200,
  "waitMs": 2000
}
```

Then:

```json
{ "jobId": "the-job-id-from-export_start" }
```

## Security notes

- Use **least-privilege SQL logins**. The readonly profile and SQL guard are not a replacement for database permissions.
- Use `MSSQL_MCP_PROFILE=readonly` and `MSSQL_ACCESS=readonly` for exploratory analysis.
- Enable `MSSQL_ACCESS=readwrite` only on development databases, and keep `maxAffectedRows` low.
- Prefer TLS. Trust a self-signed certificate only on isolated lab servers.
- Do not commit `.env` or harness configs containing passwords.
- Rotate any credential that has been shared in chat or committed.
- The server never returns passwords. `connections_list` exposes only alias, host, database, auth type, access and configured TLS settings.
- `procedure_exec` uses rollback and an isolated connection, but a rollback cannot undo a procedure that issues `COMMIT` or performs non-transactional work. The tool rejects changes to the managed transaction and is not advertised as read-only to MCP clients. Grant `EXECUTE` only on reviewed procedures.
- `execute_sql` with `transaction:false` gives up the managed transaction, rollback and the affected-row ceiling; the connection must opt in with `MSSQL_ALLOW_UNMANAGED_BATCH`. Reserve it for disposable or development databases with a least-privilege login.
- `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` skips human approval for destructive statements in `execute_sql`; keep the default unless the client cannot use elicitation and the risk is accepted.
- Export files are written to the configured local directory with UUID filenames. Protect that directory and clean it up if it contains sensitive data.

## Development

```shell
npm run typecheck
npm test
npm run build
npm run format
npm run test:integration
npm run dev
```

Formatting uses Prettier with 4-space indentation, pinned by the `prettier` key (`tabWidth: 4`) in `package.json`, so `npm run format` and `npm run format:check` share the same configuration.

Optional interactive inspection:

```shell
npm run inspector
```

The unit tests cover configuration parsing, SQL classification/safety, procedure allow-list helpers, Zod contracts, service methods and serialization/CSV helpers. They do not require SQL Server. `npm test` excludes `test/integration/**`.

The integration suite is opt-in and Windows-only. It runs against a disposable LocalDB database and creates/drops `mcp_it_*` databases:

```powershell
$env:MSSQL_TEST_SERVER='(localdb)\MSSQLLocalDB'
$env:MSSQL_TEST_ALLOW_WRITES='1'
npm run test:integration
```

It covers `procedure_exec` with `COMMIT`, `BEGIN TRAN` and `ROLLBACK`, plus one test that executes every exported `*_SQL` constant and the `security_audit`/`performance_report` paths against the disposable database. Never point it at a shared, production or lab database. TLS with CA or a pinned certificate is paused by user decision; the current lab config keeps `MSSQL_TRUST_SERVER_CERTIFICATE=true` as an accepted risk.

### QA en vivo

The live checks are read-only. Each one starts a fresh MCP process from the current `dist/`, so they validate the build even when a long-lived client still holds an older one.

Where the servers come from:

- `MSSQL_QA_CONFIG=<path>`: a client configuration file in strict JSON with OpenCode `mcp.servers`, flat `mcp`, or `mcpServers`. The check runs against enabled local SQL Server entries. `{env:NAME}` values are expanded from the environment.
- Without `MSSQL_QA_CONFIG`: one server named `default`, built from `MSSQL_SERVER`, `MSSQL_PORT`, `MSSQL_DATABASE`, `MSSQL_USER`, `MSSQL_PASSWORD` and the other `MSSQL_*` variables already in the environment.

Example for a project that keeps its client configuration in `opencode.json`: set `MSSQL_QA_CONFIG` to the file, set `MSSQL_PASSWORD` only if the configuration references `{env:MSSQL_PASSWORD}`, then run:

```shell
npm run qa:battery
```

Any `{env:NAME}` that is not set is reported as `BLOCKED` with the variable name, so nothing is started with an empty credential.

| Command | What it runs |
| --- | --- |
| `npm run qa:live` | Regression checks for `security_audit {scope:"logins"}`, `performance_report` (all four reports), 20 timeouts at `timeoutMs:1`, a real SQL error as control and `procedure_exec {timeoutMs:1}`. |
| `npm run qa:battery [alias ...]` | 22 positive and 14 negative tool calls covering connections, catalog, `query_run` (parameters, `GO` batches, table variables, `maxRows`), plan, diagnostics, `procedure_exec` with rollback, exports, and rejections (writes, `EXEC` in `query_run`, `SELECT INTO`, `COMMIT`, `xp_cmdshell`, procedures outside the allow-list, `execute_sql` not exposed, timeouts, unknown alias, `OPENQUERY` with a write inner query, `SELECT ... INTO` over `OPENQUERY`, `OPENROWSET`). |

Optional variables for `npm run qa:battery`. Cases that need an unset variable are reported as `SKIPPED` with the reason:

| Variable | Used by |
| --- | --- |
| `MSSQL_QA_CONFIG` | Path to an MCP client configuration file. Without it, the `MSSQL_*` variables define one `default` server. |
| `MSSQL_QA_SCHEMA` | Table cases (default `dbo`). |
| `MSSQL_QA_TABLE` | Describe, sample, profile, search and object cases. |
| `MSSQL_QA_PROCEDURE` | Definition and dependency cases. |

Exit codes: `0` all checks pass; `1` at least one check fails; `2` at least one server is blocked (for example, the password is missing). The QA subagent reports PASS, FAIL or BLOCKED with evidence and runs these scripts with the unit and integration suites.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `ELOGIN` / login failed | User/password, database access, SQL authentication enabled. |
| TLS/certificate error | Set `MSSQL_TRUST_SERVER_CERTIFICATE=true` for a lab, or install a valid certificate. |
| Connection timeout | Host/port, firewall, `MSSQL_CONNECT_TIMEOUT_MS`, named instance settings. |
| Query timeout | `MSSQL_QUERY_TIMEOUT_MS`; for long reads use `export_start`. A `TIMEOUT` with "batch is aborted" is the driver cancelling the batch when the timeout expires, not a server fault. |
| Windows auth fails | Install `msnodesqlv8`, approve native build scripts, install an ODBC driver, set `MSSQL_WINDOWS_AUTH=true`. |
| Permission denied on diagnostics | Grant `VIEW SERVER STATE` / `VIEW DATABASE STATE` to the login. |
| `execute_sql` is missing | Profile is readonly or no connection has `readwrite` access. |
| Export path not writable | Set `MSSQL_MCP_EXPORT_DIR` to a writable directory. |
| Response truncated | Increase `MSSQL_MCP_MAX_RESPONSE_CHARS`, narrow the query, or export. |

## Further reading

The SQL guard classifies statements before execution; it does not parse full T-SQL, so database
permissions remain the final control (see [Security notes](#security-notes)).

| Document | Contents |
| --- | --- |
| [`architecture/README.md`](architecture/README.md) | Purpose, layers, request lifecycle, safety pipeline, exports |
| [`architecture/components.md`](architecture/components.md) | Component and class catalogue, dependency rules |
| [`guides/INSTALLATION.md`](guides/INSTALLATION.md) | Prerequisites, install, configuration, client wiring, verification |
| [`guides/GUIA-PARA-AGENTES.md`](guides/GUIA-PARA-AGENTES.md) | Which tool an LLM should choose and why |
| [`decisions/REPORTE-LLM-2026-11-04.md`](decisions/REPORTE-LLM-2026-11-04.md) | Decision records and their rationale |
| [`fixes/README.md`](fixes/README.md) | Defect register: state, dates, release and evidence |
| [`history/HANDOFF-2026-10-28.md`](history/HANDOFF-2026-10-28.md) | Historical session context |
