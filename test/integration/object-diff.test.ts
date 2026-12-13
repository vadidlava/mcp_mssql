import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { SqlReader } from "../../src/core/query.js";
import { CatalogService } from "../../src/features/catalog/service.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    runSql,
    serverName,
} from "./localdb.js";

describe.skipIf(!enabled)(
    "object_diff and object parameters on disposable LocalDB",
    () => {
        const sourceDatabase = disposableDatabaseName("mcp_it_diff_src");
        const targetDatabase = disposableDatabaseName("mcp_it_diff_tgt");
        const databases: string[] = [];
        let registry: PoolRegistry | undefined;

        function service(): CatalogService {
            const config = ConfigLoader.load({
                MSSQL_SERVER: serverName,
                MSSQL_DATABASE: sourceDatabase,
                MSSQL_WINDOWS_AUTH: "true",
                MSSQL_DRIVER: driver,
                MSSQL_ENCRYPT: "false",
                MSSQL_ACCESS: "readonly",
                MSSQL_MCP_PROFILE: "readonly",
                MSSQL_MCP_LOG_LEVEL: "error",
                MSSQL_MCP_EXPORT_DIR: process.env.MSSQL_MCP_EXPORT_DIR ?? ".",
            });
            const logger = LoggerFactory.create("error");
            const pools =
                registry ??
                new PoolRegistry(config, new ConnectionFactory(), logger);
            registry ??= pools;
            const context = {
                config,
                registry: pools,
                logger,
            } satisfies AppContext;
            return new CatalogService(context, {
                reader: new SqlReader(context),
            });
        }

        beforeAll(() => {
            for (const database of [sourceDatabase, targetDatabase]) {
                runSql(`CREATE DATABASE [${database}]`);
                databases.push(database);
                runSql(
                    `CREATE TABLE dbo.mcp_it_diff_target (
                    id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_mcp_it_diff_target PRIMARY KEY,
                    note nvarchar(50) NULL
                )`,
                    database,
                );
                runSql(
                    `CREATE PROCEDURE dbo.mcp_it_diff_same
                 AS
                 BEGIN
                     SET NOCOUNT ON;
                     SELECT 1 AS ok;
                 END`,
                    database,
                );
            }

            runSql(
                `CREATE PROCEDURE dbo.mcp_it_diff_changed
             AS
             BEGIN
                 SET NOCOUNT ON;
                 SELECT 1 AS version;
             END`,
                sourceDatabase,
            );
            runSql(
                `CREATE PROCEDURE dbo.mcp_it_diff_changed
             AS
             BEGIN
                 SET NOCOUNT ON;
                 SELECT 2 AS version;
             END`,
                targetDatabase,
            );
            runSql(
                `CREATE PROCEDURE dbo.mcp_it_diff_only_source
             AS
             BEGIN
                 SET NOCOUNT ON;
                 SELECT 'source' AS origin;
             END`,
                sourceDatabase,
            );
            runSql(
                `CREATE TABLE dbo.mcp_it_diff_only_target (id int NOT NULL)`,
                targetDatabase,
            );
            runSql(
                `CREATE PROCEDURE dbo.mcp_it_params_probe
                 @id int,
                 @name nvarchar(50) = N'x',
                 @total int OUTPUT
             AS
             BEGIN
                 SET NOCOUNT ON;
                 SET @total = @id;
                 SELECT @name AS name;
             END`,
                sourceDatabase,
            );
        }, 60000);

        afterAll(async () => {
            await registry?.closeAll();
            for (const database of databases) {
                dropDatabase(database);
            }
        }, 60000);

        it("diffs module definitions between two databases and keeps the full counts", async () => {
            const result = await service().diffObjects({
                source: {},
                target: { database: targetDatabase },
                schema: "dbo",
                pattern: "mcp_it_diff",
            });

            expect(result.source.database).toBe(sourceDatabase);
            expect(result.target.database).toBe(targetDatabase);
            expect(result.onlyInSource.map((entry) => entry.name)).toEqual([
                "mcp_it_diff_only_source",
            ]);
            expect(result.onlyInTarget.map((entry) => entry.name)).toEqual([
                "mcp_it_diff_only_target",
            ]);
            expect(result.different.map((entry) => entry.name)).toEqual([
                "mcp_it_diff_changed",
            ]);
            expect(result.same).toBe(2);
            expect(result.counts).toEqual({
                onlyInSource: 1,
                onlyInTarget: 1,
                different: 1,
                unverifiable: 0,
            });
            expect(result.truncated).toBe(false);
        }, 60000);

        it("returns both definitions for differing objects when asked", async () => {
            const result = await service().diffObjects({
                source: {},
                target: { database: targetDatabase },
                pattern: "mcp_it_diff_changed",
                definitions: true,
            });

            const changed = result.different[0];
            expect(changed?.sourceDefinition).toContain("SELECT 1 AS version");
            expect(changed?.targetDefinition).toContain("SELECT 2 AS version");
        }, 60000);

        it("describes procedure parameters and OUTPUT flags", async () => {
            const described = await service().describeObject({
                schema: "dbo",
                name: "mcp_it_params_probe",
            });
            const parameters = described.parameters as Array<
                Record<string, unknown>
            >;

            expect(parameters).toHaveLength(3);
            expect(
                parameters.map((parameter) => String(parameter.name)),
            ).toEqual(["@id", "@name", "@total"]);

            const name = parameters.find(
                (parameter) => parameter.name === "@name",
            );
            expect(String(name?.data_type)).toBe("nvarchar");
            expect(name?.is_output).toBe(false);

            const total = parameters.find(
                (parameter) => parameter.name === "@total",
            );
            expect(total?.is_output).toBe(true);
            expect(String(total?.data_type)).toBe("int");
        }, 60000);

        it("rejects comparing a database with itself", async () => {
            await expect(
                service().diffObjects({ source: {}, target: {} }),
            ).rejects.toMatchObject({
                code: "VALIDATION_ERROR",
            });
        }, 60000);
    },
);
