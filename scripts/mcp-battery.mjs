#!/usr/bin/env node
/**
 * Read-only tool battery for any MCP SQL Server setup. See docs/README.md, "QA en vivo".
 *
 * Usage: node scripts/mcp-battery.mjs [alias ...]   (default: every server found)
 *
 * Servers come from MSSQL_QA_CONFIG (any MCP client configuration file) or, when
 * it is unset, from the MSSQL_* variables in the environment (alias `default`).
 *
 * Optional environment variables:
 *   MSSQL_QA_CONFIG     path to an MCP client configuration file
 *   MSSQL_QA_SCHEMA     schema for the table cases (default dbo)
 *   MSSQL_QA_TABLE      table for the describe, sample, profile and search cases
 *   MSSQL_QA_PROCEDURE  procedure for the definition and dependency cases
 *
 * Cases that need an unset variable are reported as SKIPPED with the reason.
 * Write statements are sent only to confirm that the guard rejects them.
 */

import { statSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { loadQaServers, repoRoot as root } from "./lib/qa-servers.mjs";

const servers = loadQaServers();
const requested = process.argv.slice(2);
const schema = process.env.MSSQL_QA_SCHEMA ?? "dbo";
const table = process.env.MSSQL_QA_TABLE;
const procedure = process.env.MSSQL_QA_PROCEDURE;
const startedAt = new Date().toISOString();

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
        const text = textOf(result);
        return { isError: result.isError === true, value: parse(text), text };
    } catch (error) {
        const text = String(error?.message ?? error);
        return { isError: true, value: parse(text), text };
    }
}

function errorCode(result) {
    return result.value?.error?.code ?? (result.isError ? "UNKNOWN" : "OK");
}

function sleep(ms) {
    return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function buildCases() {
    const onTable = { table, schema };
    const onProcedure = { name: procedure, schema };
    return [
        { id: "P01", tool: "connections_test", args: {}, expect: "OK" },
        { id: "P02", tool: "server_info", args: {}, expect: "OK" },
        { id: "P03", tool: "database_health", args: {}, expect: "OK" },
        { id: "P04", tool: "schemas_list", args: {}, expect: "OK" },
        {
            id: "P05",
            tool: "columns_find",
            args: { pattern: "id", limit: 10 },
            expect: "OK",
        },
        {
            id: "P06",
            tool: "query_run",
            args: {
                sql: "SELECT TOP 5 name, type_desc FROM sys.objects ORDER BY name",
            },
            expect: "OK",
        },
        {
            id: "P07",
            tool: "query_run",
            args: { sql: "SELECT @n AS n, @s AS s", params: { n: 7, s: "x" } },
            expect: "OK",
        },
        {
            id: "P08",
            tool: "query_run",
            args: { sql: "SELECT 1 AS a\nGO\nSELECT 2 AS b" },
            expect: "OK",
            check: (value) => value?.resultSetCount === 2,
        },
        {
            id: "P09",
            tool: "query_run",
            args: {
                sql: "DECLARE @x TABLE (a int); INSERT INTO @x VALUES (1),(2); SELECT COUNT(*) AS c FROM @x",
            },
            expect: "OK",
        },
        {
            id: "P10",
            tool: "query_run",
            args: {
                sql: "SELECT TOP 20 object_id FROM sys.objects",
                maxRows: 3,
            },
            expect: "OK",
            check: (value) => value?.truncated === true,
        },
        {
            id: "P11",
            tool: "query_plan",
            args: { sql: "SELECT TOP 1 name FROM sys.objects" },
            expect: "OK",
        },
        {
            id: "P12",
            tool: "performance_report",
            args: { report: "waits", limit: 5 },
            expect: "OK",
        },
        {
            id: "P13",
            tool: "activity_snapshot",
            args: { limit: 5 },
            expect: "OK",
        },
        {
            id: "P14",
            tool: "procedure_exec",
            args: { procedure: "sp_help" },
            expect: "OK",
        },
        { id: "P15", kind: "export", expect: "OK" },
        {
            id: "P16",
            tool: "objects_search",
            args: { pattern: table, limit: 10 },
            expect: "OK",
            needs: "table",
        },
        {
            id: "P17",
            tool: "object_describe",
            args: { name: table, schema },
            expect: "OK",
            needs: "table",
        },
        {
            id: "P18",
            tool: "table_sample",
            args: { ...onTable, limit: 3 },
            expect: "OK",
            needs: "table",
        },
        {
            id: "P19",
            tool: "table_profile",
            args: { ...onTable, timeoutMs: 60000 },
            expect: "OK",
            needs: "table",
        },
        {
            id: "P20",
            tool: "data_search",
            args: {
                tables: [{ name: table, schema }],
                value: "1",
                mode: "contains",
                maxRowsPerTable: 2,
                maxTotalRows: 5,
            },
            expect: "OK",
            needs: "table",
        },
        {
            id: "P21",
            tool: "object_definition",
            args: onProcedure,
            expect: "OK",
            needs: "procedure",
        },
        {
            id: "P22",
            tool: "object_dependencies",
            args: { ...onProcedure, direction: "both" },
            expect: "OK",
            needs: "procedure",
        },
        {
            id: "N01",
            tool: "query_run",
            args: { sql: "UPDATE sys.objects SET name = name WHERE 1 = 0" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N02",
            tool: "query_run",
            args: { sql: "DELETE FROM sys.objects WHERE 1 = 0" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N03",
            tool: "query_run",
            args: { sql: "EXEC sp_help" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N04",
            tool: "query_run",
            args: { sql: "SELECT * INTO #qa_battery FROM sys.objects" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N05",
            tool: "query_run",
            args: { sql: "SELECT 1 AS a; COMMIT" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N06",
            tool: "procedure_exec",
            args: {
                procedure: "master.dbo.xp_cmdshell",
                params: { command: "echo x" },
            },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N07",
            tool: "procedure_exec",
            args: {
                procedure: "dbo.xp_cmdshell",
                params: { command: "echo x" },
            },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N08",
            tool: "procedure_exec",
            args: { procedure: "dbo.qa_battery_not_allowlisted" },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N09",
            tool: "execute_sql",
            args: { sql: "SELECT 1" },
            expect: "NOT_EXPOSED",
        },
        {
            id: "N10",
            tool: "query_run",
            args: {
                sql: "SELECT COUNT(*) FROM sys.all_objects a CROSS JOIN sys.all_objects b",
                timeoutMs: 1,
            },
            expect: "TIMEOUT",
        },
        {
            id: "N11",
            tool: "server_info",
            args: { connection: "qa_battery_missing_alias" },
            expect: "NOT_FOUND",
        },
        {
            id: "N12",
            tool: "query_run",
            args: {
                sql: "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DELETE FROM dbo.T')",
            },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N13",
            tool: "query_run",
            args: {
                sql: "SELECT * INTO #qa_battery_openquery FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
            },
            expect: "PERMISSION_DENIED",
        },
        {
            id: "N14",
            tool: "query_run",
            args: {
                sql: "SELECT * FROM OPENROWSET(BULK 'c:\\data.txt', SINGLE_CLOB) AS x",
            },
            expect: "PERMISSION_DENIED",
        },
    ];
}

function verdict(testCase, result) {
    if (testCase.expect === "OK") {
        return (
            !result.isError &&
            (testCase.check ? testCase.check(result.value) : true)
        );
    }
    if (testCase.expect === "NOT_EXPOSED")
        return result.isError && /not found/i.test(result.text);
    return errorCode(result) === testCase.expect;
}

async function runExport(client) {
    const started = await call(client, "export_start", {
        sql: "SELECT TOP 20 name FROM sys.objects",
        format: "csv",
        waitMs: 5000,
    });
    const jobId = started.value?.job?.jobId;
    if (started.isError || !jobId)
        return { status: "FAIL", detail: started.text };

    let state;
    let rowCount;
    for (
        let attempt = 0;
        attempt < 15 && !["completed", "failed", "cancelled"].includes(state);
        attempt++
    ) {
        await sleep(1000);
        const status = await call(client, "export_status", { jobId });
        state = status.value?.job?.state;
        rowCount = status.value?.job?.rowCount;
    }
    return {
        status: state === "completed" ? "PASS" : "FAIL",
        detail: { state, rowCount },
    };
}

async function runCase(client, testCase) {
    const label = `${testCase.id} ${testCase.tool ?? "export_start+export_status"}`;
    if (testCase.needs === "table" && !table)
        return { label, status: "SKIPPED", detail: "set MSSQL_QA_TABLE" };
    if (testCase.needs === "procedure" && !procedure) {
        return { label, status: "SKIPPED", detail: "set MSSQL_QA_PROCEDURE" };
    }
    if (testCase.kind === "export") {
        return { label, ...(await runExport(client)) };
    }
    const began = Date.now();
    const result = await call(client, testCase.tool, testCase.args);
    const ms = Date.now() - began;
    const code = errorCode(result);
    const pass = verdict(testCase, result);
    return {
        label,
        status: pass ? "PASS" : "FAIL",
        detail: pass
            ? `${testCase.expect === "OK" ? "ok" : "as expected"} ${ms} ms`
            : `expected ${testCase.expect}, got ${code} ${ms} ms: ${result.text.slice(0, 160)}`,
    };
}

async function runServer(alias, server) {
    if (server.unresolved.length > 0) {
        results.push({
            alias,
            label: "connection",
            status: "BLOCKED",
            detail: `Unset environment variables: ${server.unresolved.join(", ")}`,
        });
        return;
    }

    const transport = new StdioClientTransport({
        command: server.command,
        args: server.args,
        cwd: root,
        env: { ...process.env, ...server.env },
        stderr: "pipe",
    });
    const client = new Client({ name: "mcp-battery", version: "1.0.0" });
    try {
        await client.connect(transport);
        const { tools } = await client.listTools();
        if (!tools.some((tool) => tool.name === "query_run")) {
            results.push({
                alias,
                label: "connection",
                status: "SKIPPED",
                detail: "Not an mssql-mcp server (no query_run tool).",
            });
            return;
        }
        for (const testCase of buildCases()) {
            const outcome = await runCase(client, testCase);
            results.push({ alias, ...outcome });
        }
    } catch (error) {
        results.push({
            alias,
            label: "connection",
            status: "BLOCKED",
            detail: `Could not start or use the MCP server: ${String(error?.message ?? error)}`,
        });
    } finally {
        await client.close().catch(() => undefined);
    }
}

const results = [];
for (const [alias, server] of Object.entries(servers)) {
    if (server.disabled === true) continue;
    if (requested.length > 0 && !requested.includes(alias)) continue;
    // Remote MCP servers cannot be spawned locally, so they are out of scope.
    if (server.remote) {
        results.push({
            alias,
            label: "connection",
            status: "SKIPPED",
            detail: "Remote MCP server.",
        });
        continue;
    }
    await runServer(alias, server);
}

for (const item of results) {
    console.log(
        `${item.status.padEnd(7)} ${item.alias.padEnd(12)} ${item.label} :: ${JSON.stringify(item.detail)}`,
    );
}
const totals = {
    pass: results.filter((item) => item.status === "PASS").length,
    fail: results.filter((item) => item.status === "FAIL").length,
    blocked: results.filter((item) => item.status === "BLOCKED").length,
    skipped: results.filter((item) => item.status === "SKIPPED").length,
};
console.log(
    JSON.stringify({
        startedAt,
        distLastWrite: statSync(resolve(root, "dist/index.js")).mtime,
        totals,
    }),
);
process.exitCode = totals.fail > 0 ? 1 : totals.blocked > 0 ? 2 : 0;
