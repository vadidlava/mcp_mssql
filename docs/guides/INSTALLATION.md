# Installation and configuration

Step-by-step setup of `mssql-mcp`: prerequisites, install, configuration, client wiring and
verification. The exhaustive variable table lives in the [user guide](../README.md#configuration).

The server has no interface of its own: it speaks MCP over stdin/stdout and logs to stderr. There
are two ways to consume it, and this guide covers both:

- **Mode 1 — installed in a harness**: the client starts the process and passes the environment.
  Build it as in §2, then wire it as in §4.
- **Mode 2 — used locally**: run it from a checkout (`npm ci`, `npm run build`,
  `node dist/index.js`) or from the packed/global package (§6).

---

## 1. Prerequisites

| Requirement | Why |
| --- | --- |
| Node.js **22 or newer** (developed on 24) | The server refuses to install on older versions (`engine-strict=true`) |
| `npm` (bundled with Node 22+) | `npm ci` with the committed lockfile |
| Network access to SQL Server | One SQL login, or Windows authentication |
| `msnodesqlv8` + an ODBC driver (optional) | Only for Windows authentication; SQL authentication needs nothing extra |

---

## 2. Install from source

```shell
npm ci          # exact tree from package-lock.json
npm run build   # tsc -> dist/
```

`npm ci` is deliberate: dependencies are pinned, so it installs exactly what was tested and fails
if `package.json` and `package-lock.json` disagree.

Run it:

```shell
node dist/index.js
```

The process speaks MCP over `stdin`/`stdout` and logs to `stderr`. It is **not** an HTTP server:
a client must start it. With no connection configured it exits with `CONFIG_ERROR` instead of
serving `initialize`.

```
+--------------------+
| configuration      |
| .env or client env |
+--------------------+
           |
           v
+--------------------+
| npm ci             |
| npm run build      |
+--------------------+
           |
           v
+--------------------+
| node dist/index.js |
| stdio + stderr     |
+--------------------+
```

---

## 3. Configure

Configuration is environment-only: there is no `connections.json`. Values come from the client
environment and, optionally, from a `.env` file in the working directory. Real environment
variables always win over the file; a missing `MSSQL_PASSWORD` is a `CONFIG_ERROR`, never an
empty-password login.

### 3.1 Minimum: one connection

```ini
MSSQL_SERVER=sql.example.local
MSSQL_PORT=1433
MSSQL_DATABASE=YourDatabase
MSSQL_USER=your_login
MSSQL_PASSWORD=change_me
```

That block becomes the alias `default`, so tool calls may omit `connection`.

### 3.2 Several connections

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
```

Aliases are `erp` and `archive`; tools then require the `connection` field. To load only a subset,
set `MSSQL_MCP_CONNECTIONS=default,erp`.

### 3.3 Access and profile

Two independent gates:

| Setting | Default | Effect |
| --- | --- | --- |
| `MSSQL_ACCESS` (per alias: `MSSQL_CONN_<ALIAS>_ACCESS`) | `readonly` | `readwrite` is required for any write on that connection |
| `MSSQL_MCP_PROFILE` | derived | `readonly` hides `execute_sql`; `full` registers it. Derived as `full` only when explicit or when some connection is `readwrite` |
| `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL` | `true` | Global; `false` skips the `execute_sql` human approval for destructive statements and dynamic `EXEC` (the response reports `destructiveApproval: "disabled"`; `confirm:true` is still required) |
| `MSSQL_ALLOW_UNMANAGED_BATCH` (per alias: `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH`) | `false` | Per connection opt-in: allow `execute_sql` with `transaction:false` for writing batches; no inheritance from the simple block |

Writes also need `confirm:true` on the call; `DELETE`, `TRUNCATE`, `DROP` and a dynamic `EXEC`
(`EXEC(<expression>)` or `EXEC @variable`) also require human approval through MCP elicitation,
unless `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false`. `dryRun:true` runs in a transaction that is rolled
back, and `maxAffectedRows` rolls back when the affected count is too high.
`MSSQL_MCP_MAX_AFFECTED_ROWS` is a hard ceiling: a call may lower it, never raise it.
`transaction:false` runs a batch without the managed transaction and needs the connection's
`MSSQL_ALLOW_UNMANAGED_BATCH` opt-in; it has no rollback and no row ceiling.

### 3.4 Timeouts and limits

```ini
MSSQL_QUERY_TIMEOUT_MS=30000
MSSQL_CONNECT_TIMEOUT_MS=15000
MSSQL_MCP_MAX_ROWS=500
MSSQL_MCP_MAX_RESPONSE_CHARS=50000
MSSQL_MCP_MAX_CELL_CHARS=8000
```

Per connection, use the same suffix with the alias prefix, for example
`MSSQL_CONN_ERP_MAX_ROWS=1000`. Legacy second-based variables (`MSSQL_TIMEOUT`,
`MSSQL_CONNECTION_TIMEOUT`) are accepted as fallbacks only. The full list, including export
limits and the procedure allow-list, is in the [user guide](../README.md#important-environment-variables).

### 3.5 Environment file

`.env` is loaded from the working directory when present. To point at another file:

```ini
MSSQL_MCP_ENV_FILE=C:\secure\mssql-mcp.env  # ruta de Windows
```

Never commit a file with credentials; `.gitignore` already blocks `.env` and `*.env`.

---

## 4. Wire a client

This is **mode 1**: the client starts the process and passes the environment. The server has no
port and no interface of its own, so "installing" it means declaring it in the harness. Only the
file, the root key and the command shape change, and a wrong root key makes the client ignore the
server silently.

| Harness | Configuration file | Root key |
| --- | --- | --- |
| Claude Desktop | `claude_desktop_config.json` | `mcpServers` |
| Claude Code | `.mcp.json` at the project root, or `claude mcp add` | `mcpServers` |
| VS Code with GitHub Copilot | `mcp-config.json` in the Copilot home, or `.mcp.json` at the workspace root | `mcpServers` |
| Cursor | `.cursor/mcp.json` | `mcpServers` |
| Codex | `config.toml` | `[mcp_servers.*]` |
| OpenCode | `opencode.json` | `mcp.servers` |
| Gemini CLI | `settings.json` | `mcpServers` |

The complete per-harness examples live in the [user guide's client configuration
section](../README.md#mcp-client-configuration); this section shows only the shape they share. With
a repository-relative command:

```json
{
    "mcp": {
        "servers": {
            "mssql": {
                "type": "local",
                "command": ["node", "dist/index.js"],
                "cwd": ".",
                "environment": {
                    "MSSQL_SERVER": "sql.example.local",
                    "MSSQL_DATABASE": "YourDatabase",
                    "MSSQL_USER": "your_login",
                    "MSSQL_PASSWORD": "{env:MSSQL_PASSWORD}",
                    "MSSQL_ACCESS": "readonly",
                    "MSSQL_ENCRYPT": "true",
                    "MSSQL_TRUST_SERVER_CERTIFICATE": "false"
                }
            }
        }
    }
}
```

- `cwd: "."` is resolved against the workspace, so `dist/` must exist there (`npm run build`).
- Only some clients accept a working directory; when yours does not, the path to the executable
  (`node`) and to `dist/index.js` must be **absolute**.
- `{env:NAME}` keeps secrets out of the file; a missing variable is a `CONFIG_ERROR`.
- The shortest command is `npx -y @vadidlava/mssql-mcp` (split into the client's `command`/`args`
  form when it needs one). `npx` downloads the package from npm on first use; the checkout, the
  global install (§6) and the packed tarball remain valid.

---

## 5. Verify

| Check | How |
| --- | --- |
| The client sees the server | The harness server list shows `mssql` (for example `claude mcp list`) and 27 tools in the `readonly` profile (28 with `full`, which adds `execute_sql`), and the process starts without `CONFIG_ERROR`; an absent entry means the root key of §4 is wrong |
| The server answers | `connections_test` in the client: version, database, login, TLS |
| Config is what you think | `connections_list`: aliases, hosts, access and configured TLS (never passwords) |
| The build matches the live process | `npm run qa:live` prints `distLastWrite`; a newer `dist/index.js` than the running PIDs means the tools are stale |
| End-to-end read-only checks | Point `MSSQL_QA_CONFIG` at the client config, then run `npm run qa:live` (also needs `MSSQL_PASSWORD` when the config uses `{env:...}`) |

Registering a tool is not proof it works against a server; the first useful call after install is
`connections_test`, then `schemas_list`. A harness reads its configuration at launch, so restart or
reload the client after adding or changing the server entry.

---

## 6. Global install (use from any project)

```shell
npm run build
npm pack
npm install -g ./vadidlava-mssql-mcp-0.1.10.tgz
npm ls -g @vadidlava/mssql-mcp   # confirms the package is installed
```

`npm pack` names the tarball `<scope>-<name>-<version>.tgz`, so a scoped package produces
`vadidlava-mssql-mcp-0.1.10.tgz` for version 0.1.10. To install from the checkout itself instead, use
`npm install -g .`.

Then clients use `"command": ["mssql-mcp"]` (or the client's `command`/`args` split) and need no
knowledge of the repository. Uninstall with `npm uninstall -g @vadidlava/mssql-mcp`.

No install is needed: a client can run `npx -y @vadidlava/mssql-mcp`. `npx` downloads the package
from npm on first use; the checkout, the global install and the tarball remain valid.

The optional `msnodesqlv8` package may require approved install scripts; SQL authentication only
needs the bundled `tedious` driver. Windows authentication adds an ODBC driver and a native
toolchain, so those prerequisites apply wherever it is used.

---

## 7. Troubleshooting

| Symptom | Check |
| --- | --- |
| `CONFIG_ERROR` at startup | No connection configured, or `{env:MSSQL_PASSWORD}` is unset |
| `ELOGIN` / login failed | Credentials, database access, SQL authentication enabled on the server |
| TLS or certificate error | `MSSQL_TRUST_SERVER_CERTIFICATE=true` on an isolated lab, or a valid certificate |
| `EXECUTE_SQL` missing | Profile is `readonly` or no connection has `readwrite` access |
| Destructive write fails with `PERMISSION_DENIED` | The client does not declare form elicitation, the user declined, or `confirm:true` is missing; set `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` only if skipping human approval is accepted |
| Tools behave like an old version | `npm run build` was run without restarting the client process |
| Export path not writable | Set `MSSQL_MCP_EXPORT_DIR` to a writable directory |
| Response truncated | Raise `MSSQL_MCP_MAX_RESPONSE_CHARS`, narrow the query, or use `export_start` |

The expanded list is in the [user guide](../README.md#troubleshooting).

---

## 8. Upgrade

1. `git pull` on the release branch.
2. `npm ci` and `npm run build`.
3. Restart or reload the MCP client so it launches the new `dist/`.
4. `connections_test` and `npm run qa:live`.

Dependency upgrades are a reviewed change (see [process/BRANCHING.md](../process/BRANCHING.md)),
not something an install picks up on its own.
