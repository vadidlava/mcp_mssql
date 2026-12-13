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

function countRows(database: string, note: string): number {
    return queryNumber(
        `SET NOCOUNT ON; SELECT COUNT(*) FROM dbo.mcp_it_probe WHERE note = N'${note}'`,
        database,
    );
}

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

describe.skipIf(!enabled)(
    "procedure_exec transaction guards on disposable LocalDB",
    () => {
        const database = disposableDatabaseName();
        let created = false;
        let server: McpServer | undefined;
        let jobs: ExportJobManager | undefined;
        let registry: PoolRegistry | undefined;
        let client: Client | undefined;

        beforeAll(async () => {
            runSql(`CREATE DATABASE [${database}]`);
            created = true;
            runSql(
                `CREATE TABLE dbo.mcp_it_probe (
                id int identity(1,1) primary key,
                note nvarchar(50) not null
            )`,
                database,
            );
            runSql(
                `CREATE OR ALTER PROCEDURE dbo.mcp_it_plain
            AS
            BEGIN
                SET NOCOUNT ON;
                SELECT 1 AS ok;
            END`,
                database,
            );
            runSql(
                `CREATE OR ALTER PROCEDURE dbo.mcp_it_commit
            AS
            BEGIN
                SET NOCOUNT ON;
                INSERT INTO dbo.mcp_it_probe(note) VALUES (N'commit');
                COMMIT TRANSACTION;
            END`,
                database,
            );
            runSql(
                `CREATE OR ALTER PROCEDURE dbo.mcp_it_begin
            AS
            BEGIN
                SET NOCOUNT ON;
                BEGIN TRANSACTION;
                INSERT INTO dbo.mcp_it_probe(note) VALUES (N'begin');
            END`,
                database,
            );
            runSql(
                `CREATE OR ALTER PROCEDURE dbo.mcp_it_rollback
            AS
            BEGIN
                SET NOCOUNT ON;
                INSERT INTO dbo.mcp_it_probe(note) VALUES (N'rollback');
                ROLLBACK TRANSACTION;
            END`,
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
                MSSQL_MCP_ALLOWED_PROCEDURES: "mcp_it_*",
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

        it("runs an allowlisted procedure and rolls it back", async () => {
            const result = await call(client!, "procedure_exec", {
                procedure: "dbo.mcp_it_plain",
            });
            expect(result.isError).toBe(false);
            expect(result.value.rolledBack).toBe(true);
        });

        it("rejects a procedure that commits the managed transaction and keeps the committed row", async () => {
            const result = await call(client!, "procedure_exec", {
                procedure: "dbo.mcp_it_commit",
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "QUERY_ERROR",
            );
            expect(countRows(database, "commit")).toBe(1);
        });

        it("rejects a procedure that starts a transaction and rolls back its work", async () => {
            const result = await call(client!, "procedure_exec", {
                procedure: "dbo.mcp_it_begin",
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "QUERY_ERROR",
            );
            expect(countRows(database, "begin")).toBe(0);
        });

        it("rejects a procedure that rolls back the managed transaction", async () => {
            const result = await call(client!, "procedure_exec", {
                procedure: "dbo.mcp_it_rollback",
            });
            expect(result.isError).toBe(true);
            expect((result.value.error as { code?: string }).code).toBe(
                "QUERY_ERROR",
            );
            expect(countRows(database, "rollback")).toBe(0);
        });
    },
);
