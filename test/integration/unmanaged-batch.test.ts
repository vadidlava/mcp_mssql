import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import type { ServiceDependencies } from "../../src/core/dependencies.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { SqlReader } from "../../src/core/query.js";
import { WriteService } from "../../src/features/write/service.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    queryNumber,
    runSql,
    serverName,
} from "./localdb.js";

describe.skipIf(!enabled)(
    "execute_sql unmanaged batches on disposable LocalDB",
    () => {
        const database = disposableDatabaseName("mcp_it_unmanaged");
        let created = false;
        const registries: PoolRegistry[] = [];

        function service(allowUnmanagedBatch = true): WriteService {
            const config = ConfigLoader.load({
                MSSQL_SERVER: serverName,
                MSSQL_DATABASE: database,
                MSSQL_WINDOWS_AUTH: "true",
                MSSQL_DRIVER: driver,
                MSSQL_ENCRYPT: "false",
                MSSQL_ACCESS: "readwrite",
                MSSQL_MCP_PROFILE: "full",
                MSSQL_ALLOW_UNMANAGED_BATCH: allowUnmanagedBatch
                    ? "true"
                    : "false",
                MSSQL_MCP_LOG_LEVEL: "error",
                MSSQL_MCP_EXPORT_DIR: process.env.MSSQL_MCP_EXPORT_DIR ?? ".",
            });
            const logger = LoggerFactory.create("error");
            // The flag lives in the connection spec, so each configuration
            // needs its own registry; reusing one would keep the first value.
            const pools = new PoolRegistry(
                config,
                new ConnectionFactory(),
                logger,
            );
            registries.push(pools);
            const context = {
                config,
                registry: pools,
                logger,
            } satisfies AppContext;
            const deps: ServiceDependencies = {
                reader: new SqlReader(context),
            };
            return new WriteService(context, deps);
        }

        function countRows(id: number): number {
            return queryNumber(
                `SET NOCOUNT ON; SELECT COUNT_BIG(*) FROM dbo.mcp_it_unmanaged_target WHERE id = ${id}`,
                database,
            );
        }

        beforeAll(() => {
            runSql(`CREATE DATABASE [${database}]`);
            created = true;
            runSql(
                `CREATE TABLE dbo.mcp_it_unmanaged_target (
                    id int NOT NULL CONSTRAINT PK_mcp_it_unmanaged_target PRIMARY KEY
                )`,
                database,
            );
            runSql(
                `CREATE PROCEDURE dbo.mcp_it_unmanaged_sp
                AS
                BEGIN
                    BEGIN TRAN;
                    INSERT INTO dbo.mcp_it_unmanaged_target (id) VALUES (2);
                    COMMIT;
                END`,
                database,
            );
        }, 60000);

        afterAll(async () => {
            await Promise.all(registries.map((pools) => pools.closeAll()));
            if (created) {
                dropDatabase(database);
            }
        }, 60000);

        it("runs a batch with its own transaction and keeps the changes", async () => {
            const result = await service().executeSql({
                sql: "BEGIN TRAN; INSERT INTO dbo.mcp_it_unmanaged_target (id) VALUES (1); COMMIT;",
                confirm: true,
                transaction: false,
            });

            expect(result).toMatchObject({
                executed: true,
                transaction: false,
                rolledBack: false,
            });
            expect(countRows(1)).toBe(1);
        }, 60000);

        it("runs a procedure that commits, without the MCP rejecting the transaction change", async () => {
            const result = await service().executeSql({
                sql: "EXEC dbo.mcp_it_unmanaged_sp",
                confirm: true,
                transaction: false,
            });

            expect(result).toMatchObject({
                executed: true,
                transaction: false,
            });
            expect(countRows(2)).toBe(1);
        }, 60000);

        it("rejects the same batch when the connection does not enable the mode", async () => {
            await expect(
                service(false).executeSql({
                    sql: "EXEC dbo.mcp_it_unmanaged_sp",
                    confirm: true,
                    transaction: false,
                }),
            ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
        }, 60000);

        it("rejects dryRun together with transaction:false", async () => {
            await expect(
                service().executeSql({
                    sql: "INSERT INTO dbo.mcp_it_unmanaged_target (id) VALUES (3)",
                    confirm: true,
                    dryRun: true,
                    transaction: false,
                }),
            ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        }, 60000);

        it("rejects a positive maxAffectedRows without a managed transaction", async () => {
            await expect(
                service().executeSql({
                    sql: "INSERT INTO dbo.mcp_it_unmanaged_target (id) VALUES (4)",
                    confirm: true,
                    transaction: false,
                    maxAffectedRows: 5,
                }),
            ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
            expect(countRows(4)).toBe(0);
        }, 60000);
    },
);
