import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { BatchValidator } from "../../src/features/data/validator.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    queryNumber,
    runSql,
    serverName,
} from "./localdb.js";

describe.skipIf(!enabled)("batch_validate on disposable LocalDB", () => {
    const database = disposableDatabaseName("mcp_it_validate");
    let created = false;
    let registry: PoolRegistry | undefined;

    function validator(): BatchValidator {
        const config = ConfigLoader.load({
            MSSQL_SERVER: serverName,
            MSSQL_DATABASE: database,
            MSSQL_WINDOWS_AUTH: "true",
            MSSQL_DRIVER: driver,
            MSSQL_ENCRYPT: "false",
            MSSQL_ACCESS: "readonly",
            MSSQL_MCP_PROFILE: "readonly",
            MSSQL_MCP_LOG_LEVEL: "error",
            MSSQL_MCP_EXPORT_DIR: process.env.MSSQL_MCP_EXPORT_DIR ?? ".",
        });
        const logger = LoggerFactory.create("error");
        registry ??= new PoolRegistry(config, new ConnectionFactory(), logger);
        const context = { config, registry, logger } satisfies AppContext;
        return new BatchValidator(context);
    }

    function targetRows(): number {
        return queryNumber(
            "SET NOCOUNT ON; SELECT COUNT_BIG(*) FROM dbo.mcp_it_validate_target",
            database,
        );
    }

    beforeAll(() => {
        runSql(`CREATE DATABASE [${database}]`);
        created = true;
        runSql(
            `CREATE TABLE dbo.mcp_it_validate_target (
                id int NOT NULL CONSTRAINT PK_mcp_it_validate_target PRIMARY KEY,
                note nvarchar(50) NULL
            )`,
            database,
        );
        runSql(
            `CREATE PROCEDURE dbo.mcp_it_validate_sp
            AS
            BEGIN
                INSERT INTO dbo.mcp_it_validate_target (id) VALUES (1);
            END`,
            database,
        );
    }, 60000);

    afterAll(async () => {
        await registry?.closeAll();
        if (created) {
            dropDatabase(database);
        }
    }, 60000);

    it("compiles a valid batch without returning rows", async () => {
        await expect(
            validator().validate({
                sql: "SELECT id, note FROM dbo.mcp_it_validate_target",
            }),
        ).resolves.toMatchObject({
            connection: "default",
            compiles: true,
            database,
        });
    }, 60000);

    it("returns the server diagnostic and its line for a syntax error", async () => {
        const result = await validator().validate({
            sql: "SELECT 1\nFORM dbo.mcp_it_validate_target",
        });
        expect(result.compiles).toBe(false);
        if (result.compiles) {
            throw new Error("expected a compile error");
        }
        expect(result.error.number).toBe(102);
        expect(result.error.line).toBe(2);
        expect(result.error.severity).toBeGreaterThan(0);
    }, 60000);

    it("compiles a script with GO separators as a single batch", async () => {
        await expect(
            validator().validate({ sql: "SELECT 1 AS a\nGO\nSELECT 2 AS b" }),
        ).resolves.toMatchObject({ compiles: true });
    }, 60000);

    it("compiles DML without executing it", async () => {
        await expect(
            validator().validate({
                sql: "INSERT INTO dbo.mcp_it_validate_target (id) VALUES (42)",
            }),
        ).resolves.toMatchObject({ compiles: true });
        expect(targetRows()).toBe(0);
    }, 60000);

    it("compiles DDL without executing it", async () => {
        await expect(
            validator().validate({
                sql: "CREATE TABLE dbo.mcp_it_validate_probe (id int)",
            }),
        ).resolves.toMatchObject({ compiles: true });
        expect(
            queryNumber(
                "SET NOCOUNT ON; SELECT COUNT_BIG(*) FROM sys.objects WHERE name = 'mcp_it_validate_probe'",
                database,
            ),
        ).toBe(0);
    }, 60000);

    it("compiles an EXEC of a writing procedure without running it", async () => {
        await expect(
            validator().validate({ sql: "EXEC dbo.mcp_it_validate_sp" }),
        ).resolves.toMatchObject({ compiles: true });
        expect(targetRows()).toBe(0);
    }, 60000);

    it("rejects a batch that tries to turn NOEXEC off", async () => {
        await expect(
            validator().validate({
                sql: "SET NOEXEC OFF; INSERT INTO dbo.mcp_it_validate_target (id) VALUES (7)",
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(targetRows()).toBe(0);
    }, 60000);

    it("rejects a batch that tries to enable PARSEONLY", async () => {
        await expect(
            validator().validate({
                sql: "SET PARSEONLY ON; SELECT 1 AS a",
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }, 60000);
});
