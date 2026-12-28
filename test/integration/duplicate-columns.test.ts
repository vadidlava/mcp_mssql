import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { SqlReader } from "../../src/core/query.js";
import {
    RowStream,
    type QuerySummary,
    type RequestOptions,
} from "../../src/core/stream.js";
import { WriteService } from "../../src/features/write/service.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    runSql,
    serverName,
} from "./localdb.js";

/**
 * The measured matrix behind `duplicateColumns`, run through the real driver
 * instead of a fake row: only an exactly repeated column name reaches the row
 * object as an array, and none of the scalar paths measured here does.
 */
describe.skipIf(!enabled)("duplicateColumns on disposable LocalDB", () => {
    const database = disposableDatabaseName("mcp_it_duplicate_columns");
    let created = false;
    let context: AppContext | undefined;
    let registry: PoolRegistry | undefined;

    function app(): AppContext {
        if (context) return context;
        const config = ConfigLoader.load({
            MSSQL_SERVER: serverName,
            MSSQL_DATABASE: database,
            MSSQL_WINDOWS_AUTH: "true",
            MSSQL_DRIVER: driver,
            MSSQL_ENCRYPT: "false",
            MSSQL_ACCESS: "readwrite",
            MSSQL_MCP_PROFILE: "full",
            MSSQL_MCP_LOG_LEVEL: "error",
            MSSQL_MCP_EXPORT_DIR: process.env.MSSQL_MCP_EXPORT_DIR ?? ".",
        });
        const logger = LoggerFactory.create("error");
        registry = new PoolRegistry(config, new ConnectionFactory(), logger);
        context = { config, registry, logger };
        return context;
    }

    beforeAll(() => {
        runSql(`CREATE DATABASE [${database}]`);
        created = true;
    }, 60000);

    afterAll(async () => {
        await registry?.closeAll();
        if (created) {
            dropDatabase(database);
        }
    }, 60000);

    async function collect(sqlText: string): Promise<QuerySummary> {
        const target = app();
        const acquired = await target.registry.acquire();
        const options: RequestOptions = {
            maxRows: 10,
            timeoutMs: 5000,
            maxCellChars: 4000,
            maxMemoryBytes: 8 * 1024 * 1024,
            cancelOnLimit: true,
            logger: target.logger,
        };
        return RowStream.collectRows(
            acquired.pool,
            sqlText,
            undefined,
            options,
        );
    }

    it("reports the name the driver merged when a set repeats it exactly", async () => {
        const result = await collect("SELECT 1 AS a, 2 AS a");

        expect(result.columns).toEqual(["a"]);
        expect(result.rows[0]).toEqual({ a: [1, 2] });
        expect(result.duplicateColumns).toEqual(["a"]);
    }, 60000);

    it("stays quiet when the names differ only in case, because both values survive", async () => {
        const result = await collect("SELECT 1 AS Id, 2 AS id");

        expect(result.columns).toEqual(["Id", "id"]);
        expect(result.rows[0]).toEqual({ Id: 1, id: 2 });
        expect(result).not.toHaveProperty("duplicateColumns");
    }, 60000);

    it("does not mistake a binary value for a merged column", async () => {
        const result = await collect(
            "SELECT CAST(0x00 AS varbinary(1)) AS b, 1 AS c",
        );

        expect(result.rows[0]).toEqual({ b: "AA==", c: 1 });
        expect(result).not.toHaveProperty("duplicateColumns");
    }, 60000);

    it("does not mistake text that looks like a JSON array for a merged column", async () => {
        const result = await collect(
            "SELECT CAST(N'[1,2]' AS nvarchar(20)) AS j",
        );

        expect(result.rows[0]).toEqual({ j: "[1,2]" });
        expect(result).not.toHaveProperty("duplicateColumns");
    }, 60000);

    it("exposes duplicateColumns in execute_sql responses", async () => {
        const target = app();
        const write = new WriteService(target, {
            reader: new SqlReader(target),
        });
        const result = await write.executeSql({
            sql: "SELECT 1 AS a, 2 AS a",
        });

        expect(result).toMatchObject({
            columns: ["a"],
            rows: [{ a: [1, 2] }],
            duplicateColumns: ["a"],
        });
    }, 60000);
});
