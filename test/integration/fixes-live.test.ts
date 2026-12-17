import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigLoader } from "../../src/core/config.js";
import { ConnectionFactory } from "../../src/core/connections/connection-factory.js";
import { PoolRegistry } from "../../src/core/connections/pool-registry.js";
import type { AppContext } from "../../src/core/context.js";
import type { ServiceDependencies } from "../../src/core/dependencies.js";
import { LoggerFactory } from "../../src/core/logger.js";
import { SqlReader } from "../../src/core/query.js";
import { CatalogService } from "../../src/features/catalog/service.js";
import { DataService } from "../../src/features/data/service.js";
import { ExportJobManager } from "../../src/features/export/jobs.js";
import { ExportService } from "../../src/features/export/service.js";
import {
    disposableDatabaseName,
    driver,
    dropDatabase,
    enabled,
    runSql,
    serverName,
} from "./localdb.js";

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Polls the job view until it leaves the queued/running/cancelling states,
 * giving up after roughly `timeoutMs`.
 */
async function waitForTerminal(
    manager: ExportJobManager,
    jobId: string,
    timeoutMs = 15000,
) {
    const deadline = Date.now() + timeoutMs;
    let view = manager.get(jobId);
    while (
        (view.state === "queued" ||
            view.state === "running" ||
            view.state === "cancelling") &&
        Date.now() < deadline
    ) {
        await delay(50);
        view = manager.get(jobId);
    }
    return view;
}

describe.skipIf(!enabled)(
    "fix_009 data_search and fix_010 export cancel on disposable LocalDB",
    () => {
        const database = disposableDatabaseName();
        let created = false;
        let exportDirectory: string | undefined;
        let registry: PoolRegistry | undefined;
        let context: AppContext | undefined;
        let deps: ServiceDependencies | undefined;
        let jobs: ExportJobManager | undefined;

        beforeAll(async () => {
            exportDirectory = await mkdtemp(
                path.join(os.tmpdir(), "mcp-it-export-"),
            );
            runSql(`CREATE DATABASE [${database}]`);
            created = true;
            runSql(
                `CREATE TABLE dbo.mcp_it_probe (
                note nvarchar(50) not null,
                code nvarchar(10) null
            )`,
                database,
            );
            runSql(
                `INSERT INTO dbo.mcp_it_probe(note, code)
             VALUES (N'alpha', N'A1'), (N'beta', N'B2')`,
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
                MSSQL_MCP_EXPORT_DIR: exportDirectory,
            });
            const logger = LoggerFactory.create("error");
            registry = new PoolRegistry(
                config,
                new ConnectionFactory(),
                logger,
            );
            context = { config, registry, logger };
            deps = { reader: new SqlReader(context) };
            jobs = new ExportJobManager(
                context,
                new ExportService(context, deps),
            );
        }, 60000);

        afterAll(async () => {
            await jobs?.closeAll();
            await registry?.closeAll();
            if (created) {
                dropDatabase(database);
            }
            if (exportDirectory) {
                await rm(exportDirectory, {
                    recursive: true,
                    force: true,
                    maxRetries: 5,
                    retryDelay: 20,
                });
            }
        }, 60000);

        it("data_search with a single column returns the matching row without a SQL error", async () => {
            const catalog = new CatalogService(context!, deps!);
            const data = new DataService(context!, deps!, catalog);
            const result = await data.dataSearch({
                tables: [{ schema: "dbo", name: "mcp_it_probe" }],
                value: "alpha",
                columns: ["note"],
                mode: "contains",
            });

            const match = result.matches[0];
            expect(match?.error).toBeUndefined();
            const rows = match?.rows as Array<Record<string, unknown>>;
            expect(rows).toHaveLength(1);
            expect(rows[0]?.note).toBe("alpha");
        }, 60000);

        it("cancelling a running export reaches cancelled without process failures", async () => {
            const uncaught: unknown[] = [];
            const unhandled: unknown[] = [];
            const onUncaught = (error: unknown) => {
                uncaught.push(error);
            };
            const onUnhandled = (reason: unknown) => {
                unhandled.push(reason);
            };
            process.on("uncaughtException", onUncaught);
            process.on("unhandledRejection", onUnhandled);
            try {
                const job = await jobs!.start(
                    {
                        sql: "SELECT TOP (200000) a.object_id, b.object_id FROM sys.all_objects a CROSS JOIN sys.all_objects b",
                        format: "jsonl",
                        maxRows: 100000,
                        maxBytes: 1048576,
                        timeoutMs: 30000,
                    },
                    0,
                );
                jobs!.cancel(job.jobId);
                const view = await waitForTerminal(jobs!, job.jobId);
                expect(view.state).toBe("cancelled");
                expect(uncaught).toEqual([]);
                expect(unhandled).toEqual([]);
                expect(jobs!.get(job.jobId).state).toBe("cancelled");
            } finally {
                process.off("uncaughtException", onUncaught);
                process.off("unhandledRejection", onUnhandled);
            }
        }, 60000);
    },
);
