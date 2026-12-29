# mssql-mcp

**A Model Context Protocol (MCP) server for Microsoft SQL Server.** Browse schemas, run
parameterized queries, inspect performance and export results to CSV or JSONL.

[Package on npm](https://www.npmjs.com/package/@vadidlava/mssql-mcp) ·
[Build status](https://github.com/vadidlava/mcp_mssql/actions/workflows/ci.yml) ·
[Apache 2.0](https://github.com/vadidlava/mcp_mssql/blob/main/LICENSE)

[Quick start](#quick-start) · [Client setup](#client-setup) · [Tools](#tools) ·
[Security](#security-defaults) · [Documentation](#documentation)

## Quick start

You need **Node.js 22+**, network access to SQL Server and a SQL login or Windows authentication.
Windows authentication also requires `msnodesqlv8` and an ODBC driver.

### 1. Set the launch command

```shell
npx -y @vadidlava/mssql-mcp
```

Use this command in your MCP client, with a working directory outside this repository. On first
launch, `npx` downloads the package and `-y` skips the install prompt. The client starts the server
as a local process and communicates over standard input and output (`stdio`).

### 2. Add your SQL Server connection

Open the [example for your client](#client-setup). Replace the server, database and login values,
and supply the password locally. The examples start with read-only access and TLS encryption.

### 3. Verify the connection

Restart the client and open its MCP tools view. The server exposes **27 tools** with the default
`readonly` profile and **28** with the `full` profile.

- Run `connections_list` to check the configured aliases without opening a SQL connection.
- Run `connections_test` to connect and see the SQL Server version, database, login and configured
  TLS settings.

## Client setup

Expand your client to copy its configuration. Each example launches the published package with
`npx` and supplies the same [connection variables](#configuration).

<details>
<summary>OpenCode</summary>

Add the server under `mcp.servers` in `opencode.json` (OpenCode V2).

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "mssql": {
        "type": "local",
        "command": ["npx", "-y", "@vadidlava/mssql-mcp"],
        "environment": {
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
}
```

</details>

<details>
<summary>Claude Desktop</summary>

Claude Desktop reads `mcpServers` from `claude_desktop_config.json` under
`~/Library/Application Support/Claude/` on macOS or `%APPDATA%\Claude\` on Windows.

```json
{
  "mcpServers": {
    "mssql": {
      "command": "npx",
      "args": ["-y", "@vadidlava/mssql-mcp"],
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

</details>

<details>
<summary>Claude Code</summary>

Add the server with `claude mcp add` and pass the variables with `--env`, or declare it under
`mcpServers` in the project's `.mcp.json` file.

```json
{
  "mcpServers": {
    "mssql": {
      "command": "npx",
      "args": ["-y", "@vadidlava/mssql-mcp"],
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

</details>

<details>
<summary>VS Code (GitHub Copilot)</summary>

Copilot reads `mcpServers` from `$COPILOT_HOME/mcp-config.json` or
`~/.copilot/mcp-config.json` when `COPILOT_HOME` is unset.
See the [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

```json
{
  "mcpServers": {
    "mssql": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@vadidlava/mssql-mcp"],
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

The Local harness that uses `.vscode/mcp.json` and a top-level `servers` object is scheduled
for removal in February 2027. Use the Copilot configuration above for new setups.

</details>

<details>
<summary>Cursor</summary>

Add a server with `"type": "stdio"` under `mcpServers` in `.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "mssql": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@vadidlava/mssql-mcp"],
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

</details>

<details>
<summary>Codex</summary>

Codex uses TOML. Declare the server under `[mcp_servers.<name>]` and its variables under the
matching `env` table.

```toml
[mcp_servers.mssql]
command = "npx"
args = ["-y", "@vadidlava/mssql-mcp"]

[mcp_servers.mssql.env]
MSSQL_SERVER = "sql.example.local"
MSSQL_DATABASE = "YourDatabase"
MSSQL_USER = "your_login"
MSSQL_PASSWORD = "REPLACE_ME"
MSSQL_ACCESS = "readonly"
MSSQL_ENCRYPT = "true"
```

</details>

<details>
<summary>Gemini CLI</summary>

Gemini CLI reads `mcpServers` from its `settings.json` file.

```json
{
  "mcpServers": {
    "mssql": {
      "command": "npx",
      "args": ["-y", "@vadidlava/mssql-mcp"],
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

</details>

## Capabilities

| What you can do | Start with |
| --- | --- |
| Browse schemas, tables, views, procedures, definitions and dependencies | `schemas_list`, `objects_list`, `object_dependencies` |
| Run parameterized reads with row, cell and response limits | `query_run`, `table_sample` |
| Compile a batch without executing it and read SQL Server diagnostics | `batch_validate` |
| Inspect database health, waits, expensive queries, logins and permissions | `database_health`, `performance_report`, `security_audit` |
| Start, poll or cancel asynchronous CSV or JSONL exports | `export_start`, `export_status`, `export_cancel` |
| Run allow-listed procedures or enable controlled writes | `procedure_exec`, `execute_sql` |

## Configuration

The server reads connection settings from the client environment and from an optional `.env` file
in its working directory. Values set by the client take precedence. A single SQL login uses the
following settings.

```ini
MSSQL_SERVER=sql.example.local
MSSQL_DATABASE=YourDatabase
MSSQL_USER=your_login
MSSQL_PASSWORD=change_me
MSSQL_ACCESS=readonly
MSSQL_ENCRYPT=true
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `MSSQL_SERVER` | — | Server host for the default connection. |
| `MSSQL_DATABASE` | — | Default database. |
| `MSSQL_USER` / `MSSQL_PASSWORD` | — | SQL authentication credentials. |
| `MSSQL_ACCESS` | `readonly` | Switch to `readwrite` to allow writes when the other safeguards are met. |
| `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL` | `true` | Set to `false` to skip MCP elicitation for destructive statements and dynamic `EXEC` in `execute_sql`; `confirm:true` is still required and the response reports `destructiveApproval: "disabled"`. |
| `MSSQL_ALLOW_UNMANAGED_BATCH` | `false` | Per connection: allow `execute_sql` with `transaction:false` for writing batches. Named connections use `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH`; it does not inherit from the simple block. |
| `MSSQL_ENCRYPT` | `true` | Encrypt the SQL connection. |

`MSSQL_PORT` defaults to `1433`. Named instances, Windows authentication, several connections and
every limit are documented in the
[full environment table](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md#important-environment-variables).

## Tools

| Family | Tools |
| --- | --- |
| Connections | `connections_list`, `connections_test`, `databases_list` |
| Catalog and schema | `schemas_list`, `objects_list`, `objects_search`, `object_describe`, `object_definition`, `object_dependencies`, `object_diff`, `columns_find`, `parameters_find` |
| Data (read-only) | `query_run`, `procedure_exec`, `table_sample`, `table_profile`, `data_search`, `query_plan`, `batch_validate` |
| Writes | `execute_sql` |
| Diagnostics and security | `server_info`, `database_health`, `activity_snapshot`, `performance_report`, `security_audit` |
| Exports | `export_start`, `export_status`, `export_cancel` |

`query_run` and `query_plan` reject DML, DDL and `EXEC`. `batch_validate` compiles any batch with
`SET NOEXEC ON` on an isolated connection without executing it and returns `compiles:true` or the
first server diagnostic; it is not a dry run. When a result set repeats a column name, responses
report `duplicateColumns`. See the [user guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md) for tool inputs and examples.

## Security defaults

- **Read-only by default.** `MSSQL_ACCESS` defaults to `readonly`, and `MSSQL_MCP_PROFILE=readonly`
  hides `execute_sql`.
- **Writes need three things.** A `readwrite` connection, the `full` profile and `confirm:true` on
  the call. `DELETE`, `TRUNCATE`, `DROP` and similar statements, and a dynamic `EXEC`
  (`EXEC(<expression>)` or `EXEC @variable`), also require explicit human approval through MCP
  elicitation. The server denies the call if the client cannot ask for approval. Setting
  `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` skips that approval and marks the response
  `destructiveApproval: "disabled"`; `confirm:true` is still required.
- **Unmanaged transactions are opt-in.** `execute_sql` wraps DML and `EXEC` in a managed
  transaction that can roll back. `transaction:false` runs a batch exactly as sent, without
  rollback or affected-row ceiling, and requires `MSSQL_ALLOW_UNMANAGED_BATCH` (or
  `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH`) on the connection. `COMMIT`, `ROLLBACK`, `EXEC` and
  `SET NOCOUNT` are rejected in a managed transaction.
- **Rows and responses are bounded.** Defaults are `MSSQL_MCP_MAX_ROWS=500` rows per response,
  `MSSQL_MCP_MAX_RESPONSE_CHARS=50000` serialized characters and `MSSQL_MCP_MAX_CELL_CHARS=8000` per
  string cell. `MSSQL_MCP_MAX_AFFECTED_ROWS=1000` caps DML.
- **Procedures are allow-listed with rollback.** `procedure_exec` runs only procedures matched by
  `MSSQL_MCP_ALLOWED_PROCEDURES` (system procedures by default), or any procedure when
  `MSSQL_MCP_ALLOW_ALL_PROCEDURES=true`, and blocks `xp_*` and the dynamic-SQL entry points
  (`sp_executesql`, `sp_execute`, `sp_prepare`). Procedures whose definition may delete data or
  objects require human approval. It runs on an isolated connection in a transaction that is rolled
  back; a procedure that commits or otherwise ends its transaction is rejected.
- **SQL Server permissions remain in force.** Use a least-privilege SQL login. The server never
  returns passwords.

## Other installation options

### Global npm installation

```shell
npm install -g @vadidlava/mssql-mcp
```

Set `mssql-mcp` as the client command with no arguments and keep the same connection variables.

### Build from source

From a checkout, install dependencies and build the server.

```shell
npm ci
npm run build
```

Point your client at `node` with `<repo>/dist/index.js` as its argument and keep the same connection
variables. In OpenCode set `"command": ["node", "<repo>/dist/index.js"]`. In Codex set
`command = "node"` and `args = ["<repo>/dist/index.js"]`.

The server speaks MCP over `stdin`/`stdout` and logs to `stderr`. A manual `node dist/index.js`
launch waits for MCP messages and exits when its input stream closes.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The client does not list the server, or it exits immediately | Check the `stderr` log, Node.js version and client JSON or TOML. For a source build, confirm `<repo>/dist/index.js` exists. |
| `CONFIG_ERROR` at startup | No connection is configured, or `MSSQL_PASSWORD` is missing. |
| TLS or certificate error | Use a valid certificate, or set `MSSQL_TRUST_SERVER_CERTIFICATE=true` on an isolated lab server. |
| `ELOGIN` / login failed | Check the credentials, database access and authentication mode. For Windows authentication, check `msnodesqlv8`, the ODBC driver and `MSSQL_WINDOWS_AUTH=true`. |

More cases, including timeouts and truncated responses, are in the
[user guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md#troubleshooting).

## Documentation

| Document | Contents |
| --- | --- |
| [User guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md) | Every tool, exports, security notes and the complete environment table |
| [Installation and configuration](https://github.com/vadidlava/mcp_mssql/blob/main/docs/guides/INSTALLATION.md) | Step-by-step setup, client wiring and verification |
| [Agent guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/guides/GUIA-PARA-AGENTES.md) | Which tool a model should choose, guards, rollback and export quirks |
| [Architecture](https://github.com/vadidlava/mcp_mssql/blob/main/docs/architecture/README.md) | Layers, request lifecycle and the write-safety pipeline |
| [Branches and releases](https://github.com/vadidlava/mcp_mssql/blob/main/docs/process/BRANCHING.md) | `develop`, release and process PRs to `main`, versioning and dependency rules |
| [Defect register](https://github.com/vadidlava/mcp_mssql/blob/main/docs/fixes/README.md) | One folder per reported defect, with states and evidence |
| [Contributing](https://github.com/vadidlava/mcp_mssql/blob/main/CONTRIBUTING.md) | Branch flow, required checks, local setup and defect reports |
| [Changelog](https://github.com/vadidlava/mcp_mssql/blob/main/CHANGELOG.md) | Notable changes per release |

## Contributing

Open pull requests against `develop`. CI runs these checks on Node.js 22.

```shell
npm run typecheck
npm run format:check
npm test
npm run build
```
