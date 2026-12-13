import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import type { ServiceDependencies } from "../../src/core/dependencies.js";
import { ErrorMapper } from "../../src/core/errors.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { SqlReader } from "../../src/core/query.js";
import { CatalogQueries } from "../../src/features/catalog/queries.js";
import { DiagnosticsQueries } from "../../src/features/diagnostics/queries.js";
import { DiagnosticsService } from "../../src/features/diagnostics/service.js";
import { SecurityQueries } from "../../src/features/security/queries.js";
import { SecurityService } from "../../src/features/security/service.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    queryNumber,
    runSql,
    serverName,
} from "./localdb.js";

interface QueryCase {
    name: string;
    sql: string;
    params?: Record<string, string | number | boolean | null>;
}

function buildCases(objectId: number): QueryCase[] {
    const fullName = "dbo.mcp_it_target";
    return [
        { name: "LIST_SCHEMAS_SQL", sql: CatalogQueries.LIST_SCHEMAS_SQL },
        {
            name: "listObjectsSql",
            sql: CatalogQueries.listObjectsSql(),
            params: {
                includeSystem: 0,
                schema: null,
                pattern: null,
                offset: 0,
                limit: 10,
            },
        },
        {
            name: "searchObjectsSql",
            sql: CatalogQueries.searchObjectsSql(),
            params: {
                includeSystem: 0,
                schema: null,
                pattern: "%",
                searchDefinitions: 0,
                limit: 10,
            },
        },
        {
            name: "LIST_TYPES_SQL",
            sql: CatalogQueries.LIST_TYPES_SQL,
            params: { schema: null, pattern: null, offset: 0, limit: 10 },
        },
        {
            name: "SEARCH_TYPES_SQL",
            sql: CatalogQueries.SEARCH_TYPES_SQL,
            params: { schema: null, pattern: "%", limit: 10 },
        },
        {
            name: "LIST_TABLE_TYPES_SQL",
            sql: CatalogQueries.LIST_TABLE_TYPES_SQL,
            params: { schema: null, pattern: null, offset: 0, limit: 10 },
        },
        {
            name: "SEARCH_TABLE_TYPES_SQL",
            sql: CatalogQueries.SEARCH_TABLE_TYPES_SQL,
            params: { schema: null, pattern: "%", limit: 10 },
        },
        {
            name: "listObjectsSql constraint",
            sql: CatalogQueries.listObjectsSql("constraint"),
            params: {
                includeSystem: 0,
                schema: null,
                pattern: null,
                offset: 0,
                limit: 10,
            },
        },
        {
            name: "listObjectsSql table_type",
            sql: CatalogQueries.listObjectsSql("table_type"),
            params: { schema: null, pattern: null, offset: 0, limit: 10 },
        },
        {
            name: "OBJECT_INFO_SQL",
            sql: CatalogQueries.OBJECT_INFO_SQL,
            params: { fullName },
        },
        {
            name: "COLUMNS_SQL",
            sql: CatalogQueries.COLUMNS_SQL,
            params: { objectId },
        },
        {
            name: "PRIMARY_KEY_SQL",
            sql: CatalogQueries.PRIMARY_KEY_SQL,
            params: { objectId },
        },
        {
            name: "FOREIGN_KEYS_SQL",
            sql: CatalogQueries.FOREIGN_KEYS_SQL,
            params: { objectId },
        },
        {
            name: "INDEXES_SQL",
            sql: CatalogQueries.INDEXES_SQL,
            params: { objectId },
        },
        {
            name: "ROW_COUNT_SQL",
            sql: CatalogQueries.ROW_COUNT_SQL,
            params: { objectId },
        },
        {
            name: "DEFINITION_SQL",
            sql: CatalogQueries.DEFINITION_SQL,
            params: { objectId },
        },
        {
            name: "CONSTRAINT_DEFINITION_SQL",
            sql: CatalogQueries.CONSTRAINT_DEFINITION_SQL,
            params: { objectId },
        },
        {
            name: "DEPENDENCIES_SQL",
            sql: CatalogQueries.DEPENDENCIES_SQL,
            params: { objectId },
        },
        {
            name: "COLUMNS_FIND_SQL",
            sql: CatalogQueries.COLUMNS_FIND_SQL,
            params: { pattern: "%", dataType: null, limit: 10 },
        },
        {
            name: "TABLE_OBJECT_SQL",
            sql: CatalogQueries.TABLE_OBJECT_SQL,
            params: { fullName },
        },
        {
            name: "TABLE_COLUMNS_SQL",
            sql: CatalogQueries.TABLE_COLUMNS_SQL,
            params: { objectId },
        },
        {
            name: "PARAMETERS_SQL",
            sql: CatalogQueries.PARAMETERS_SQL,
            params: { objectId },
        },
        {
            name: "PARAMETERS_FIND_SQL",
            sql: CatalogQueries.PARAMETERS_FIND_SQL,
            params: {
                pattern: "%",
                schema: null,
                objectName: null,
                dataType: null,
                limit: 10,
            },
        },
        {
            name: "signaturesSql",
            sql: CatalogQueries.signaturesSql(1),
            params: { id0: objectId },
        },
        {
            name: "OBJECT_CATALOG_SQL",
            sql: CatalogQueries.OBJECT_CATALOG_SQL,
            params: { includeSystem: 0, schema: "dbo", pattern: null },
        },
        {
            name: "SERVER_PROPERTIES_SQL",
            sql: DiagnosticsQueries.SERVER_PROPERTIES_SQL,
        },
        { name: "SERVER_DMV_SQL", sql: DiagnosticsQueries.SERVER_DMV_SQL },
        {
            name: "DATABASE_HEALTH_SQL",
            sql: DiagnosticsQueries.DATABASE_HEALTH_SQL,
            params: { database: null },
        },
        {
            name: "LAST_BACKUP_SQL",
            sql: DiagnosticsQueries.LAST_BACKUP_SQL,
            params: { database: null },
        },
        {
            name: "ACTIVITY_SQL",
            sql: DiagnosticsQueries.ACTIVITY_SQL,
            params: { limit: 10, includeIdle: 1 },
        },
        { name: "BLOCKING_SQL", sql: DiagnosticsQueries.BLOCKING_SQL },
        {
            name: "topQueriesSql",
            sql: DiagnosticsQueries.topQueriesSql("qs.total_worker_time"),
            params: { limit: 10, database: null },
        },
        {
            name: "WAITS_SQL",
            sql: DiagnosticsQueries.WAITS_SQL,
            params: { limit: 10 },
        },
        {
            name: "MISSING_INDEXES_SQL",
            sql: DiagnosticsQueries.MISSING_INDEXES_SQL,
            params: { limit: 10, database: null },
        },
        {
            name: "INDEX_USAGE_SQL",
            sql: DiagnosticsQueries.INDEX_USAGE_SQL,
            params: { limit: 10 },
        },
        { name: "LOGINS_SQL", sql: SecurityQueries.LOGINS_SQL },
        { name: "USERS_SQL", sql: SecurityQueries.USERS_SQL },
        { name: "DATABASE_ROLES_SQL", sql: SecurityQueries.DATABASE_ROLES_SQL },
        { name: "SERVER_ROLES_SQL", sql: SecurityQueries.SERVER_ROLES_SQL },
        {
            name: "DATABASE_PERMISSIONS_SQL",
            sql: SecurityQueries.DATABASE_PERMISSIONS_SQL,
        },
        {
            name: "OBJECT_PERMISSIONS_SQL",
            sql: SecurityQueries.OBJECT_PERMISSIONS_SQL,
        },
        {
            name: "SERVER_PERMISSIONS_SQL",
            sql: SecurityQueries.SERVER_PERMISSIONS_SQL,
        },
    ];
}

describe.skipIf(!enabled)(
    "feature queries compile on a disposable LocalDB",
    () => {
        const database = disposableDatabaseName();
        let created = false;
        let registry: PoolRegistry | undefined;
        let context: AppContext | undefined;

        function app(): AppContext {
            if (!context)
                throw new Error("Integration context was not initialised.");
            return context;
        }

        function deps(target: AppContext): ServiceDependencies {
            return { reader: new SqlReader(target) };
        }

        beforeAll(async () => {
            runSql(`CREATE DATABASE [${database}]`);
            created = true;
            runSql(
                `CREATE TABLE dbo.mcp_it_target (
                id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_mcp_it_target PRIMARY KEY,
                code nvarchar(20) NOT NULL CONSTRAINT DF_mcp_it_target_code DEFAULT (N''),
                amount decimal(18,2) NULL
            );
            CREATE INDEX IX_mcp_it_target_code ON dbo.mcp_it_target(code);
            INSERT INTO dbo.mcp_it_target(code, amount) VALUES (N'A', 1.50);`,
                database,
            );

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
            registry = new PoolRegistry(
                config,
                new ConnectionFactory(),
                logger,
            );
            context = { config, registry, logger };
        }, 60000);

        afterAll(async () => {
            await registry?.closeAll();
            if (created) {
                dropDatabase(database);
            }
        }, 60000);

        it("executes every exported query without a SQL error", async () => {
            const objectId = queryNumber(
                "SET NOCOUNT ON; SELECT OBJECT_ID('dbo.mcp_it_target')",
                database,
            );
            expect(objectId).toBeGreaterThan(0);

            const failures: string[] = [];
            for (const testCase of buildCases(objectId)) {
                try {
                    const result = await deps(app()).reader.read(
                        undefined,
                        undefined,
                        testCase.sql,
                        testCase.params,
                        {
                            maxRows: 50,
                            // Catalog-wide DMVs can be slow on a LocalDB instance that is
                            // still cleaning up databases dropped by a previous test file.
                            timeoutMs: 60000,
                        },
                    );
                    if (result.columns.length === 0) {
                        failures.push(`${testCase.name}: no columns returned`);
                    }
                } catch (error) {
                    failures.push(
                        `${testCase.name}: ${ErrorMapper.mapSqlError(error).message}`,
                    );
                }
            }

            expect(failures).toEqual([]);
        }, 120000);

        it("security_audit logins returns rows and NULL policy columns for Windows logins", async () => {
            const result = await new SecurityService(
                app(),
                deps(app()),
            ).securityAudit({ scope: "logins" });
            expect(result.rows.length).toBeGreaterThan(0);

            const windowsLogins = result.rows.filter(
                (row) => String(row.type_desc) === "WINDOWS_LOGIN",
            );
            expect(windowsLogins.length).toBeGreaterThan(0);
            for (const row of windowsLogins) {
                expect(row.is_policy_checked).toBeNull();
                expect(row.is_expiration_checked).toBeNull();
            }

            const sqlLogin = result.rows.find(
                (row) => String(row.type_desc) === "SQL_LOGIN",
            );
            expect(sqlLogin).toBeDefined();
            expect(typeof sqlLogin?.is_policy_checked).toBe("boolean");
        }, 60000);

        it("performance_report waits returns rows with a numeric percent column", async () => {
            const result = await new DiagnosticsService(
                app(),
                deps(app()),
            ).performanceReport({
                report: "waits",
                limit: 3,
            });
            expect(result.rows.length).toBeGreaterThan(0);
            const first = result.rows[0] ?? {};
            expect(first).toHaveProperty("percent");
            expect(typeof first.percent).toBe("number");
        }, 60000);
    },
);
