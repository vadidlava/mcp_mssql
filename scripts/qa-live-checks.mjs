#!/usr/bin/env node
/**
 * Live regression checks for the MCP tools behind security_audit, performance_report and query_run timeouts. Each check names the behaviour it protects.
 *
 * Starts a fresh MCP process for every server from MSSQL_QA_CONFIG (any MCP client
 * configuration file) or, when it is unset, from the MSSQL_* variables, so it
 * always exercises the current `dist/`. Read-only: it never writes to SQL Server.
 *
 * Usage: npm run qa:live
 * Expanded `{env:NAME}` values must be set in the environment (for example MSSQL_PASSWORD).
 */

import { statSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { loadQaServers, repoRoot as root } from "./lib/qa-servers.mjs";

const servers = loadQaServers();
const connectionTimeoutMs = Number(process.env.QA_CONNECT_TIMEOUT_MS ?? 20000);

const results = [];
let failures = 0;
let blocked = 0;

function record(alias, check, status, detail) {
    results.push({ alias, check, status, detail });
    if (status === "FAIL") failures += 1;
    if (status === "BLOCKED") blocked += 1;
}

function textOf(result) {
    return result?.content?.find((item) => item.type === "text")?.text ?? "";
}

function parse(text) {
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

async function call(client, name, args) {
    try {
        const result = await client.callTool({ name, arguments: args });
        return {
            isError: result.isError === true,
            value: parse(textOf(result)),
        };
    } catch (error) {
        return { isError: true, value: parse(String(error?.message ?? error)) };
    }
}

function errorCode(result) {
    return result?.value?.error?.code ?? (result?.isError ? "UNKNOWN" : "OK");
}

async function withServer(alias, server, fn) {
    if (server.unresolved.length > 0) {
        record(
            alias,
            "connection",
            "BLOCKED",
            `Unset environment variables: ${server.unresolved.join(", ")}`,
        );
        return;
    }

    const transport = new StdioClientTransport({
        command: server.command,
        args: server.args,
        cwd: root,
        env: { ...process.env, ...server.env },
        stderr: "pipe",
    });
    const client = new Client({ name: "qa-live-checks", version: "1.0.0" });
    try {
        await client.connect(transport);
        await fn(client);
    } catch (error) {
        record(
            alias,
            "connection",
            "BLOCKED",
            `Could not start or use the MCP server: ${String(error?.message ?? error)}`,
        );
    } finally {
        await client.close().catch(() => undefined);
    }
}

async function checkLogins(client, alias) {
    const audit = await call(client, "security_audit", { scope: "logins" });
    if (audit.isError) {
        record(
            alias,
            "security_audit logins reads the password policy",
            "FAIL",
            JSON.stringify(audit.value),
        );
        return;
    }
    const rows = Array.isArray(audit.value?.rows) ? audit.value.rows : [];
    const windows = rows.filter(
        (row) =>
            row?.type_desc === "WINDOWS_LOGIN" ||
            row?.type_desc === "WINDOWS_GROUP",
    );
    const policyOk = windows.every(
        (row) =>
            row.is_policy_checked === null &&
            row.is_expiration_checked === null,
    );

    const count = await call(client, "query_run", {
        sql: "SELECT COUNT(*) AS principals FROM sys.server_principals WHERE type IN ('S','U','G') AND name NOT LIKE '##%'",
    });
    const expected = Array.isArray(count.value?.rows)
        ? Number(count.value.rows[0]?.principals)
        : Number.NaN;

    const status =
        policyOk &&
        rows.length > 0 &&
        (Number.isNaN(expected) || rows.length === expected)
            ? "PASS"
            : "FAIL";
    record(alias, "security_audit logins reads the password policy", status, {
        rows: rows.length,
        expectedPrincipals: Number.isNaN(expected) ? "unknown" : expected,
        windowsLogins: windows.length,
        windowsPolicyNull: policyOk,
    });
}

async function checkWaits(client, alias) {
    const waits = await call(client, "performance_report", {
        report: "waits",
        limit: 3,
    });
    if (waits.isError) {
        record(
            alias,
            "performance_report waits returns a numeric percent",
            "FAIL",
            JSON.stringify(waits.value),
        );
        return;
    }
    const rows = Array.isArray(waits.value?.rows) ? waits.value.rows : [];
    const first = rows[0] ?? {};
    record(
        alias,
        "performance_report waits returns a numeric percent",
        rows.length > 0 && typeof first.percent === "number" ? "PASS" : "FAIL",
        {
            rows: rows.length,
            percentType: typeof first.percent,
            columns: Object.keys(first),
        },
    );

    for (const report of ["top_queries", "missing_indexes", "index_usage"]) {
        const other = await call(client, "performance_report", {
            report,
            limit: 2,
        });
        record(
            alias,
            `performance_report ${report}`,
            other.isError ? "FAIL" : "PASS",
            errorCode(other),
        );
    }
}

async function checkTimeouts(client, alias) {
    const codes = {};
    let worstMs = 0;
    for (let i = 0; i < 20; i++) {
        const startedAt = Date.now();
        const result = await call(client, "query_run", {
            sql: "SELECT 1 AS a",
            timeoutMs: 1,
        });
        worstMs = Math.max(worstMs, Date.now() - startedAt);
        const code = errorCode(result);
        codes[code] = (codes[code] ?? 0) + 1;
    }
    const status = codes.TIMEOUT === 20 && worstMs < 5000 ? "PASS" : "FAIL";
    record(
        alias,
        "query_run timeoutMs=1 is classified as TIMEOUT (20x)",
        status,
        { codes, worstMs },
    );

    const realError = await call(client, "query_run", {
        sql: "SELECT * FROM sys.columns WHERE nope = 1",
    });
    record(
        alias,
        "control: a real SQL error stays QUERY_ERROR",
        errorCode(realError) === "QUERY_ERROR" ? "PASS" : "FAIL",
        { code: errorCode(realError), hint: realError.value?.error?.hint },
    );

    if (process.env.QA_SKIP_PROCEDURE !== "1") {
        const proc = await call(client, "procedure_exec", {
            procedure: "sp_help",
            timeoutMs: 1,
        });
        record(
            alias,
            "procedure_exec timeoutMs=1 is classified as TIMEOUT",
            errorCode(proc) === "TIMEOUT" ? "PASS" : "FAIL",
            {
                code: errorCode(proc),
                message: proc.value?.error?.message,
            },
        );

        // Two arguments exercise the separator between them: without the comma the
        // batch fails with "Incorrect syntax near '@table_owner'" (error 102).
        const multi = await call(client, "procedure_exec", {
            procedure: "sp_columns",
            params: { table_name: "objects", table_owner: "sys" },
            maxRows: 5,
            timeoutMs: 20000,
        });
        record(
            alias,
            "procedure_exec accepts two parameters",
            errorCode(multi) === "OK" ? "PASS" : "FAIL",
            {
                code: errorCode(multi),
                message: multi.value?.error?.message,
                rows: multi.value?.rowCount,
            },
        );
    }
}

const startedAt = new Date().toISOString();
for (const [alias, server] of Object.entries(servers)) {
    if (server.disabled === true) continue;
    // This script validates stdio servers built from dist/index.js. Remote MCP
    // servers (for example the Microsoft Learn documentation server) cannot be
    // spawned locally, so they are out of scope here.
    if (server.remote) {
        record(
            alias,
            "connection",
            "SKIPPED",
            "Remote MCP server; qa:live only starts local stdio servers.",
        );
        continue;
    }
    await withServer(alias, server, async (client) => {
        const { tools } = await client.listTools();
        if (!tools.some((tool) => tool.name === "query_run")) {
            record(
                alias,
                "connection",
                "SKIPPED",
                "Not an mssql-mcp server (no query_run tool).",
            );
            return;
        }
        const test = await call(client, "connections_test", {});
        const connection = test.value?.connections?.[0];
        record(
            alias,
            "connections_test",
            !test.isError && connection?.ok === true ? "PASS" : "FAIL",
            test.isError
                ? test.value
                : {
                      alias: connection?.alias,
                      elapsedMs: connection?.elapsedMs,
                  },
        );
        if (test.isError || connection?.ok !== true) return;

        await checkLogins(client, alias);
        await checkWaits(client, alias);
        await checkTimeouts(client, alias);
    });
}

const summary = {
    startedAt,
    distLastWrite: statSync(resolve(root, "dist/index.js")).mtime.toISOString(),
    results,
    totals: {
        pass: results.filter((item) => item.status === "PASS").length,
        fail: failures,
        blocked,
    },
};

for (const item of results) {
    const detail =
        typeof item.detail === "string"
            ? item.detail
            : JSON.stringify(item.detail);
    console.log(
        `${item.status.padEnd(7)} ${item.alias.padEnd(12)} ${item.check} :: ${detail}`,
    );
}
console.log(JSON.stringify(summary.totals));

process.exitCode = failures > 0 ? 1 : blocked > 0 ? 2 : 0;
