# mssql-mcp

`mssql-mcp` is a Model Context Protocol (MCP) server for Microsoft SQL Server. It has no interface of
its own: it does not open a window, a web page or an HTTP port. A client — an AI coding assistant or
any other MCP host — starts the server process and talks to it.

## What it lets you do

- Explore a database without guessing names: schemas, tables, views, procedures, functions,
  definitions, dependencies, parameters and columns.
- Run parameterized read-only queries with bounded rows, cells and response size.
- Inspect server health and security: editions and versions, database files and backups, activity,
  waits, top queries, missing indexes, logins, users, roles and permissions.
- Export large results asynchronously to CSV or JSONL, then poll or cancel the job.
- Write only when you allow it: DML and DDL need a read-write connection, the full profile and
  `confirm:true`, and destructive statements ask for explicit human approval.
- Run allow-listed procedures on an isolated connection inside a transaction the server rolls back; if the procedure commits or ends the transaction itself, the call fails and says so.

## Requirements

- Node.js **22 or newer**.
- Network access to SQL Server and either a SQL login or Windows authentication.
- Only for Windows authentication: the optional `msnodesqlv8` package and an installed ODBC driver.
  SQL authentication needs neither.

## Install from npm

Run the published package with `npx` from a working directory outside this repository.

```shell
npx -y @vadidlava/mssql-mcp
```

`npx` downloads the package on first use. The `-y` flag skips the installation prompt so an MCP
client can start the server automatically.

Use `npm install` for a global installation.

```shell
npm install -g @vadidlava/mssql-mcp
```

Then set your MCP client's command to `mssql-mcp` with no arguments. With either method, pass the
SQL Server connection settings as environment variables using the client examples below. The
package is available on [npm](https://www.npmjs.com/package/@vadidlava/mssql-mcp).

## Use it from a client (harness mode)

Your client starts the server as a local process and passes the environment shown below. Each
example uses `npx` and the same six variables.

### OpenCode

Add the server under `mcp.servers` in your OpenCode configuration:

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

### Claude Desktop

Claude Desktop reads `mcpServers` from `claude_desktop_config.json` under
`~/Library/Application Support/Claude/` on macOS or `%APPDATA%\Claude\` on Windows:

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

### Claude Code

Add the server with `claude mcp add` and pass the variables with `--env`, or declare it under
`mcpServers` in the project's `.mcp.json` file:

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

### VS Code (GitHub Copilot)

Copilot reads a top-level `mcpServers` object from `mcp-config.json`, for example
`$COPILOT_HOME/mcp-config.json` or `~/.copilot/mcp-config.json` when `COPILOT_HOME` is unset:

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

> The older `.vscode/mcp.json` file with a top-level `servers` object is **deprecated** and is retired
> in February 2027. Use a `mcpServers` file as shown above for new setups.

### Cursor

Cursor reads `mcpServers` from `.cursor/mcp.json`; every entry needs `type`:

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

### Codex

Codex uses TOML. Declare the server under `[mcp_servers.<name>]` and its variables under the
matching `env` table:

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

### Gemini CLI

Gemini CLI reads a top-level `mcpServers` object:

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

## Run it locally

From a checkout of the repository:

```shell
npm ci
npm run build
node dist/index.js
```

The process speaks MCP over `stdin`/`stdout` and writes its logs to `stderr`; it is not an HTTP
server. Starting it by hand does not give you a prompt: it waits for a client to send MCP messages,
and it exits when the input stream closes.

This local build is the alternative when you are working on the package itself, or when `npx` is
not available. Keep the same six variables and change the launch command:

```json
"command": "node",
"args": ["<path-to-checkout>/dist/index.js"]
```

In OpenCode the command is an array: `"command": ["node", "<path-to-checkout>/dist/index.js"]`. In
Codex, use `command = "node"` and put the same path in `args`.

## Configuration

Configuration is environment-only; there is no `connections.json` and no Docker. The minimum for one
connection is:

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
| `MSSQL_ACCESS` | `readonly` | `readonly` rejects writes; `readwrite` allows them. |
| `MSSQL_ENCRYPT` | `true` | Encrypt the SQL connection. |

`MSSQL_PORT` defaults to `1433`. Named instances, Windows authentication, several connections and
every limit are documented in the
[full environment table](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md#important-environment-variables).
The server also reads a `.env` file from its working directory; variables set by the client take
precedence.

## Tools

| Family | Tools |
| --- | --- |
| Connections | `connections_list`, `connections_test`, `databases_list` |
| Catalog and schema | `schemas_list`, `objects_list`, `objects_search`, `object_describe`, `object_definition`, `object_dependencies`, `object_diff`, `columns_find`, `parameters_find` |
| Data (read-only) | `query_run`, `procedure_exec`, `table_sample`, `table_profile`, `data_search`, `query_plan` |
| Writes | `execute_sql` |
| Diagnostics and security | `server_info`, `database_health`, `activity_snapshot`, `performance_report`, `security_audit` |
| Exports | `export_start`, `export_status`, `export_cancel` |

There are 26 tools by default and 27 with the full profile. `query_run` and `query_plan` reject DML, DDL and `EXEC`. `execute_sql` is hidden
unless the profile is `full`. `procedure_exec` only runs procedures matched by the allow-list and is
not a sandbox.

## Security defaults

- **Read-only by default.** `MSSQL_ACCESS` defaults to `readonly`, and `MSSQL_MCP_PROFILE=readonly`
  hides `execute_sql`.
- **Writes need three things.** A `readwrite` connection, the `full` profile and `confirm:true` on
  the call. `DELETE`, `TRUNCATE`, `DROP` and similar statements also require explicit human approval
  through MCP elicitation; if the client cannot ask, nothing runs.
- **Rows and responses are bounded.** Defaults are `MSSQL_MCP_MAX_ROWS=500` rows per response,
  `MSSQL_MCP_MAX_RESPONSE_CHARS=50000` serialized characters and `MSSQL_MCP_MAX_CELL_CHARS=8000` per
  string cell. `MSSQL_MCP_MAX_AFFECTED_ROWS=1000` caps DML.
- **Procedures are contained.** `procedure_exec` uses an isolated connection and a transaction that
  is rolled back, blocks `xp_*` and the dynamic-SQL entry points (`sp_executesql`, `sp_execute`,
  `sp_prepare`), does not inspect the body of an allow-listed procedure, and needs an allow-list entry.
- **Nothing is inferred from configuration.** Use a least-privilege SQL login: the SQL guard is
  defense in depth, not a replacement for database permissions. The server never returns passwords.

## Verify the client sees it

1. Restart the client after saving its configuration.
2. Open its MCP servers or tools view. A healthy connection lists 26 tools in `readonly`, or 27 with the full profile.
3. Call `connections_list`; it lists the configured aliases and never opens a connection.
4. Call `connections_test`; it opens the connection and returns the server version, current
   database, login and configured TLS settings.

If the server is missing, its `stderr` log explains why: a missing build, an unset password variable
or a malformed configuration file.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The client does not list the server, or it exits immediately | Node.js 22+, `npm run build` was run, `<path-to-checkout>/dist/index.js` exists, and the client file is valid JSON or TOML. |
| `CONFIG_ERROR` at startup | No connection is configured, or `MSSQL_PASSWORD` is missing. |
| TLS or certificate error | Use a valid certificate, or set `MSSQL_TRUST_SERVER_CERTIFICATE=true` on an isolated lab server. |
| `ELOGIN` / login failed | Credentials, database access, and whether SQL authentication is enabled. Windows authentication also needs `msnodesqlv8`, an ODBC driver and `MSSQL_WINDOWS_AUTH=true`. |

More cases, including timeouts and truncated responses, are in the
[user guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md#troubleshooting).

## Documentation

| Document | Contents |
| --- | --- |
| [User guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/README.md) | Every tool, exports, security notes and the complete environment table |
| [Installation and configuration](https://github.com/vadidlava/mcp_mssql/blob/main/docs/guides/INSTALLATION.md) | Step-by-step setup, client wiring and verification |
| [Agent guide](https://github.com/vadidlava/mcp_mssql/blob/main/docs/guides/GUIA-PARA-AGENTES.md) | Which tool a model should choose, guards, rollback and export quirks |
| [Architecture](https://github.com/vadidlava/mcp_mssql/blob/main/docs/architecture/README.md) | Layers, request lifecycle and the write-safety pipeline |
| [Branches and releases](https://github.com/vadidlava/mcp_mssql/blob/main/docs/process/BRANCHING.md) | `develop`, release-only `main`, versioning and dependency rules |
| [Defect register](https://github.com/vadidlava/mcp_mssql/blob/main/docs/fixes/README.md) | One folder per reported defect, with states and evidence |
| [Contributing](https://github.com/vadidlava/mcp_mssql/blob/main/CONTRIBUTING.md) | Branch flow, required checks, local setup and defect reports |
| [Changelog](https://github.com/vadidlava/mcp_mssql/blob/main/CHANGELOG.md) | Notable changes per release |

The links are absolute so they keep working on the npm package page, where only this root README is
rendered.

## License and contributing

Released under the [Apache License 2.0](https://github.com/vadidlava/mcp_mssql/blob/main/LICENSE).

Contributions are welcome. Work happens on `develop` behind a pull request, and every pull request
must pass `npm run typecheck`, `npm run format:check`, `npm test` and `npm run build` on Node.js 22.
Read [CONTRIBUTING.md](https://github.com/vadidlava/mcp_mssql/blob/main/CONTRIBUTING.md) before
opening one, and report defects through the
[defect register](https://github.com/vadidlava/mcp_mssql/blob/main/docs/fixes/README.md).
