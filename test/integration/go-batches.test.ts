import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import { LoggerFactory } from "../../src/core/logger.js";
import type { ExportJobManager } from "../../src/features/export/jobs.js";
import { McpServerFactory } from "../../src/server.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    queryNumber,
    runSql,
    serverName,
} from "./localdb.js";

async function call(
    client: Client,
    name: string,
    args: Record<string, unknown>,
) {
    const result = await client.callTool({ name, arguments: args });
    const text =
        result.content.find((item) => item.type === "text")?.text ?? "";
    return {
        isError: result.isError === true,
        value: JSON.parse(text) as Record<string, unknown>,
    };
}

/**
 * `execute_sql` on a script split by `GO`: each segment is classified on its own
 * in the tool layer and the script is sent over one connection, so a `#temp`
 * table and the approved segments stay together. Every object here lives in a
 * disposable database created by this file: never point MSSQL_TEST_SERVER at a
 * shared, lab or production server.
 */
describe.skipIf(!enabled)(
    "execute_sql GO batches on disposable LocalDB",
    () => {
        const database = disposableDatabaseName("mcp_it_go_batches");
        let created = false;
        let server: McpServer | undefined;
        let jobs: ExportJobManager | undefined;
        let registry: PoolRegistry | undefined;
        let client: Client | undefined;

        function countRows(id: number): number {
            return queryNumber(
                `SET NOCOUNT ON; SELECT COUNT_BIG(*) FROM dbo.mcp_it_go_rows WHERE id = ${id}`,
                database,
            );
        }

        beforeAll(async () => {
            runSql(`CREATE DATABASE [${database}]`);
            created = true;
            runSql(
                "CREATE TABLE dbo.mcp_it_go_rows (id int NOT NULL)",
                database,
            );

            const config = ConfigLoader.load({
                MSSQL_SERVER: serverName,
                MSSQL_DATABASE: database,
                MSSQL_WINDOWS_AUTH: "true",
                MSSQL_DRIVER: driver,
                MSSQL_ENCRYPT: "false",
                MSSQL_ACCESS: "readwrite",
                MSSQL_MCP_PROFILE: "full",
                MSSQL_ALLOW_UNMANAGED_BATCH: "true",
                MSSQL_MCP_LOG_LEVEL: "error",
                MSSQL_MCP_EXPORT_DIR: process.env.MSSQL_MCP_EXPORT_DIR ?? ".",
            });
            const logger = LoggerFactory.create("error");
            registry = new PoolRegistry(
                config,
                new ConnectionFactory(),
                logger,
            );
            const context: AppContext = { config, registry, logger };
            const bundle = McpServerFactory.create(context);
            server = bundle.server;
            jobs = bundle.jobs;

            const [serverTransport, clientTransport] =
                InMemoryTransport.createLinkedPair();
            await server.connect(serverTransport);
            client = new Client({ name: "integration", version: "1.0.0" });
            await client.connect(clientTransport);
        }, 60000);

        afterAll(async () => {
            await client?.close();
            await server?.close();
            await jobs?.closeAll();
            await registry?.closeAll();
            if (created) {
                dropDatabase(database);
            }
        }, 60000);

        it("runs two SELECT batches separated by GO in one call", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "SELECT 1 AS a\nGO\nSELECT 2 AS b",
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                transaction: false,
                rolledBack: false,
                columns: ["a"],
                multipleResultSets: true,
                resultSetCount: 2,
            });
        }, 60000);

        it("asks for confirmation when a later GO segment writes", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "SELECT 1 AS a\nGO\nINSERT INTO dbo.mcp_it_go_rows (id) VALUES (2)",
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: false,
                confirmationRequired: true,
            });
            expect(countRows(2)).toBe(0);
        }, 60000);

        it("keeps the same connection across segments so a #temp survives", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "CREATE TABLE #go_t (x int); INSERT INTO #go_t VALUES (1), (2);\nGO\nSELECT COUNT(*) AS n FROM #go_t",
                confirm: true,
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                transaction: true,
                columns: ["n"],
                rows: [{ n: 2 }],
            });
        }, 60000);

        it("rolls back the first segment when the second fails", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "INSERT INTO dbo.mcp_it_go_rows (id) VALUES (1)\nGO\nINSERT INTO dbo.mcp_it_go_missing (id) VALUES (2)",
                confirm: true,
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "NOT_FOUND",
            );
            expect(countRows(1)).toBe(0);
        }, 60000);

        it("enforces maxAffectedRows across GO segments and rolls back", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "INSERT INTO dbo.mcp_it_go_rows (id) VALUES (100)\nGO\nINSERT INTO dbo.mcp_it_go_rows (id) VALUES (101)",
                confirm: true,
                maxAffectedRows: 1,
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "LIMIT_EXCEEDED",
            );
            expect(countRows(100)).toBe(0);
            expect(countRows(101)).toBe(0);
        }, 60000);

        it("runs a two-segment script without a managed transaction", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "INSERT INTO dbo.mcp_it_go_rows (id) VALUES (5)\nGO\nSELECT COUNT(*) AS n FROM dbo.mcp_it_go_rows WHERE id = 5",
                confirm: true,
                transaction: false,
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                transaction: false,
                rolledBack: false,
                columns: ["n"],
                rows: [{ n: 1 }],
            });
            expect(countRows(5)).toBe(1);
        }, 60000);

        it("does not split on a GO that sits inside a block comment", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "/*\nGO\n*/\nSELECT 1 AS a",
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                transaction: false,
                rolledBack: false,
                columns: ["a"],
                rows: [{ a: 1 }],
            });
        }, 60000);

        it("keeps a GO that sits inside a string literal", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "SELECT 'a\nGO\nb' AS s",
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                columns: ["s"],
                rows: [{ s: "a\nGO\nb" }],
            });
        }, 60000);

        it("creates a view and a procedure in their own batches after GO", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "CREATE VIEW dbo.mcp_it_go_view AS SELECT 42 AS answer\nGO\nCREATE PROCEDURE dbo.mcp_it_go_proc AS SELECT 7 AS seven\nGO\nSELECT answer FROM dbo.mcp_it_go_view",
                confirm: true,
            });
            expect(result.isError).toBe(false);
            expect(result.value).toMatchObject({
                executed: true,
                transaction: false,
                rolledBack: false,
                columns: ["answer"],
                rows: [{ answer: 42 }],
            });
        }, 60000);

        it("rejects params when the script is split into batches", async () => {
            const result = await call(client!, "execute_sql", {
                sql: "SELECT @p AS a\nGO\nSELECT @p AS b",
                params: { p: 1 },
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "VALIDATION_ERROR",
            );
        }, 60000);
    },
);
