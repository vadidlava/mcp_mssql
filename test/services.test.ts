import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AppContext } from "../src/core/context";
import type { ServiceDependencies } from "../src/core/dependencies";
import { CatalogService } from "../src/features/catalog/service";
import { ConnectionsService } from "../src/features/connections/service";
import { DataService } from "../src/features/data/service";
import { ProcedureService } from "../src/features/data/procedure";
import { AppError, ErrorMapper } from "../src/core/errors";
import { RowStream } from "../src/core/stream";
import { DiagnosticsService } from "../src/features/diagnostics/service";
import {
    ExportJobManager,
    type ExportJobRequest,
} from "../src/features/export/jobs";
import { ExportService } from "../src/features/export/service";
import { ExportToolFactory } from "../src/features/export/tools";
import { SecurityService } from "../src/features/security/service";
import { ToolRegistrar } from "../src/mcp/registrar";
import { WriteService } from "../src/features/write/service";

const { readRows } = vi.hoisted(() => ({ readRows: vi.fn() }));

type ToolResult = {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
};

type FakeToolHandler = (args: { sql: string }) => Promise<ToolResult>;

// The services depend on the SqlReader abstraction, not on a module-level
// function, so the fake replaces the class and keeps the call assertion.
vi.mock("../src/core/query.js", () => ({
    SqlReader: class {
        read = readRows;
    },
}));

import { SqlReader } from "../src/core/query";

function makeContext(profile: "readonly" | "full" = "readonly"): AppContext {
    const spec = {
        alias: "default",
        server: "localhost",
        port: 1433,
        database: "Demo",
        auth: { type: "sql", user: "user", password: "secret" },
        access: profile === "full" ? "readwrite" : "readonly",
        encrypt: true,
        trustServerCertificate: false,
        packetSize: 32768,
        pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
        queryTimeoutMs: 30000,
        connectTimeoutMs: 15000,
        maxAffectedRows: 1000,
        appName: "mssql-mcp",
    };
    return {
        config: {
            profile,
            defaultAlias: "default",
            connections: { default: spec },
            limits: {
                maxRows: 500,
                maxResponseChars: 50000,
                maxCellChars: 8000,
                queryTimeoutMs: 30000,
                maxExportRows: 1000,
                maxExportBytes: 1024 * 1024,
                exportTimeoutMs: 10000,
                maxConcurrentExports: 2,
                maxMemoryMb: 512,
                maxAffectedRows: 1000,
            },
            export: { directory: ".", retentionHours: 24, csvBom: false },
            allowedProcedures: ["usp_*"],
            allowAllProcedures: false,
            logLevel: "error",
        },
        registry: {
            list: () => [spec],
            getSpec: () => spec,
            acquire: vi.fn(),
            acquireIsolated: vi.fn(),
        },
        logger: {
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    } as unknown as AppContext;
}

function deps(): ServiceDependencies {
    return { reader: new SqlReader(makeContext()) };
}

function rowsResult(
    rows: Array<Record<string, unknown>>,
    columns = Object.keys(rows[0] ?? {}),
) {
    return {
        alias: "default",
        database: "Demo",
        columns,
        rows,
        resultSets: [{ columns, rows }],
        rowsAffected: 0,
        truncated: false,
        cellsTruncated: 0,
        messages: [],
        elapsedMs: 1,
    };
}

describe("feature services own their logic", () => {
    beforeEach(() => {
        readRows.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("ConnectionsService lists configured aliases", () => {
        const result = new ConnectionsService(
            makeContext(),
            deps(),
        ).listConnections();
        expect(result.defaultConnection).toBe("default");
        expect(result.connections[0]?.alias).toBe("default");
    });

    it("CatalogService.listSchemas uses its reader and returns rows", async () => {
        readRows.mockResolvedValue(rowsResult([{ name: "dbo" }]));
        const result = await new CatalogService(
            makeContext(),
            deps(),
        ).listSchemas({});
        expect(result.schemas).toEqual([{ name: "dbo" }]);
        expect(readRows).toHaveBeenCalledOnce();
    });

    it("CatalogService.findParameters searches the catalog for a parameter", async () => {
        readRows.mockResolvedValue(
            rowsResult([
                {
                    schema_name: "dbo",
                    object_name: "usp_example",
                    parameter_name: "@id",
                },
            ]),
        );
        const result = await new CatalogService(
            makeContext(),
            deps(),
        ).findParameters({ pattern: "id" });
        expect(result.parameters).toHaveLength(1);
        const params = readRows.mock.calls[0]?.[3] as Record<string, unknown>;
        expect(params.pattern).toBe("%id%");
    });

    it("CatalogService.findParameters accepts objectName without pattern and ignores a leading @", async () => {
        readRows.mockResolvedValue(rowsResult([{ parameter_name: "@id" }]));
        const service = new CatalogService(makeContext(), deps());
        await service.findParameters({ objectName: "usp_example" });
        const first = readRows.mock.calls[0]?.[3] as Record<string, unknown>;
        expect(first.pattern).toBeNull();
        expect(first.objectName).toBe("%usp_example%");

        readRows.mockClear();
        await service.findParameters({ pattern: "@id" });
        const second = readRows.mock.calls[0]?.[3] as Record<string, unknown>;
        expect(second.pattern).toBe("%id%");
    });

    it("CatalogService.findParameters requires at least one filter", async () => {
        await expect(
            new CatalogService(makeContext(), deps()).findParameters({}),
        ).rejects.toThrow(/at least one filter/);
    });

    it("CatalogService.listObjects attaches signatures in one extra read", async () => {
        readRows
            .mockResolvedValueOnce(
                rowsResult([
                    { object_id: 42, schema_name: "dbo", name: "usp_example" },
                ]),
            )
            .mockResolvedValueOnce(
                rowsResult([
                    {
                        object_id: 42,
                        parameter_id: 1,
                        name: "@id",
                        data_type: "int",
                    },
                ]),
            );
        const result = await new CatalogService(
            makeContext(),
            deps(),
        ).listObjects({ signature: true, limit: 1 });
        expect(readRows).toHaveBeenCalledTimes(2);
        expect(result.objects[0]?.parameterCount).toBe(1);
        expect(result.objects[0]?.parameters).toEqual([
            { parameter_id: 1, name: "@id", data_type: "int" },
        ]);
    });

    it("DataService.queryRun applies the read-only guard", async () => {
        readRows.mockResolvedValue(rowsResult([{ a: 1 }]));
        const context = makeContext();
        const serviceDeps = deps();
        const catalog = new CatalogService(context, serviceDeps);
        const result = await new DataService(
            context,
            serviceDeps,
            catalog,
        ).queryRun({ sql: "SELECT 1 AS a" });
        expect(result.rowCount).toBe(1);
        expect(result.multipleResultSets).toBeUndefined();
    });

    it("DataService.queryRun reports duplicated column names", async () => {
        readRows.mockResolvedValue({
            ...rowsResult([{ id: 2 }], ["id"]),
            duplicateColumns: ["id"],
        });
        const context = makeContext();
        const serviceDeps = deps();
        const result = await new DataService(
            context,
            serviceDeps,
            new CatalogService(context, serviceDeps),
        ).queryRun({ sql: "SELECT 1 AS id, 2 AS id" });
        expect(result.duplicateColumns).toEqual(["id"]);
    });

    it("DataService.queryRun keeps duplicated names in the multi-result-set response", async () => {
        readRows.mockResolvedValue({
            ...rowsResult([{ id: 1 }], ["id"]),
            resultSets: [
                { columns: ["id", "id"], rows: [{ id: 2 }] },
                { columns: ["id"], rows: [{ id: 3 }] },
            ],
            duplicateColumns: ["id"],
        });
        const context = makeContext();
        const serviceDeps = deps();
        const result = await new DataService(
            context,
            serviceDeps,
            new CatalogService(context, serviceDeps),
        ).queryRun({ sql: "SELECT 1 AS id" });
        expect(result.multipleResultSets).toBe(true);
        expect(result.duplicateColumns).toEqual(["id"]);
    });

    it("DataService.queryRun omits duplicateColumns when no name repeats", async () => {
        readRows.mockResolvedValue(rowsResult([{ id: 1 }], ["id"]));
        const context = makeContext();
        const serviceDeps = deps();
        const result = await new DataService(
            context,
            serviceDeps,
            new CatalogService(context, serviceDeps),
        ).queryRun({ sql: "SELECT 1 AS id" });
        expect("duplicateColumns" in result).toBe(false);
    });

    it("DataService.queryRun accepts a read-only OPENQUERY query", async () => {
        readRows.mockResolvedValue(rowsResult([{ X: 1 }]));
        const context = makeContext();
        const serviceDeps = deps();
        const catalog = new CatalogService(context, serviceDeps);
        const sql =
            "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')";
        const result = await new DataService(
            context,
            serviceDeps,
            catalog,
        ).queryRun({ sql });
        expect(result.rowCount).toBe(1);
        expect(result.statements[0]?.kind).toBe("read");
        expect(readRows).toHaveBeenCalledOnce();
        expect(readRows.mock.calls[0]?.[2]).toBe(sql);
    });

    it("DataService.queryRun rejects a non-read OPENQUERY inner query", async () => {
        const context = makeContext();
        const serviceDeps = deps();
        const catalog = new CatalogService(context, serviceDeps);
        const sql = "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DELETE FROM dbo.T')";
        const caught = await new DataService(context, serviceDeps, catalog)
            .queryRun({ sql })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toBeInstanceOf(AppError);
        expect((caught as AppError).code).toBe("PERMISSION_DENIED");
        expect((caught as AppError).message).not.toBe(
            "This tool only accepts read-only SQL.",
        );
        expect(readRows).not.toHaveBeenCalled();
    });

    it("ExportService.exportToFile still rejects OPENQUERY SQL", async () => {
        const context = makeContext();
        const serviceDeps = deps();
        const service = new ExportService(context, serviceDeps);
        const caught = await service
            .exportToFile({
                sql: "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
                format: "jsonl",
                filePath: "out.jsonl",
                maxRows: 10,
                maxBytes: 4096,
                timeoutMs: 1000,
                csvBom: false,
                signal: new AbortController().signal,
            })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toBeInstanceOf(AppError);
        expect((caught as AppError).code).toBe("PERMISSION_DENIED");
        expect((caught as AppError).message).toBe(
            "This tool only accepts read-only SQL.",
        );
    });

    it("ExportJobManager.start still rejects OPENQUERY SQL without creating a job", async () => {
        const context = makeContext();
        const serviceDeps = deps();
        const manager = new ExportJobManager(
            context,
            new ExportService(context, serviceDeps),
        );
        const request: ExportJobRequest = {
            sql: "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
            format: "jsonl",
            maxRows: 10,
            maxBytes: 4096,
            timeoutMs: 1000,
        };
        const caught = await manager.start(request, 0).then(
            () => undefined,
            (error: unknown) => error,
        );
        expect(caught).toBeInstanceOf(AppError);
        expect((caught as AppError).code).toBe("PERMISSION_DENIED");
        expect((caught as AppError).message).toBe(
            "This tool only accepts read-only SQL.",
        );
        expect(manager.list()).toHaveLength(0);
        expect(context.registry.acquire).not.toHaveBeenCalled();
        expect(readRows).not.toHaveBeenCalled();
    });

    it("export_start handler still rejects OPENQUERY SQL", async () => {
        const context = makeContext();
        const serviceDeps = deps();
        const jobs = new ExportJobManager(
            context,
            new ExportService(context, serviceDeps),
        );
        const startSpy = vi.spyOn(jobs, "start");
        const handlers = new Map<string, FakeToolHandler>();
        const server = {
            registerTool: (
                name: string,
                _config: unknown,
                callback: FakeToolHandler,
            ) => {
                handlers.set(name, callback);
            },
        } as unknown as McpServer;
        const registrar = new ToolRegistrar(context);
        const factory = new ExportToolFactory(registrar, jobs);
        factory.register(server);
        const handler = handlers.get("export_start");
        expect(handler).toBeDefined();
        if (!handler) {
            throw new Error("export_start handler was not registered");
        }
        const sql =
            "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')";
        const result = await handler({ sql });
        expect(result.isError).toBe(true);
        const content = result.content[0];
        expect(content?.type).toBe("text");
        const body = JSON.parse(content?.text ?? "{}") as {
            error?: { code?: string; message?: string };
        };
        expect(body.error?.code).toBe("PERMISSION_DENIED");
        expect(body.error?.message).toBe(
            "This tool only accepts read-only SQL.",
        );
        expect(startSpy).not.toHaveBeenCalled();
        expect(jobs.list()).toHaveLength(0);
        expect(readRows).not.toHaveBeenCalled();
    });

    it("DataService.dataSearch searches one column without a one-argument CONCAT", async () => {
        readRows
            .mockResolvedValueOnce(
                rowsResult([
                    {
                        object_id: 42,
                        schema_name: "dbo",
                        name: "example",
                        type: "U",
                        type_desc: "USER_TABLE",
                    },
                ]),
            )
            .mockResolvedValueOnce(
                rowsResult([
                    {
                        column_id: 1,
                        name: "name",
                        data_type: "nvarchar",
                        base_data_type: "nvarchar",
                    },
                ]),
            )
            .mockResolvedValueOnce(
                rowsResult([{ name: "alpha", __matched_columns: "name;" }]),
            );
        const context = makeContext();
        const serviceDeps = deps();
        const catalog = new CatalogService(context, serviceDeps);
        const result = await new DataService(
            context,
            serviceDeps,
            catalog,
        ).dataSearch({
            tables: [{ schema: "dbo", name: "example" }],
            value: "alpha",
            columns: ["name"],
        });
        expect(result.totalRows).toBe(1);
        expect(result.matches[0]?.rows).toEqual([
            { name: "alpha", __matched_columns: "name;" },
        ]);
        expect(readRows).toHaveBeenCalledTimes(3);
        const searchSql = readRows.mock.calls[2]?.[2] as string;
        expect(searchSql).not.toContain("CONCAT(");
        expect(searchSql).toContain("CASE WHEN [name] = @value");
    });

    it("DataService.dataSearch keeps CONCAT for two or more searched columns", async () => {
        readRows
            .mockResolvedValueOnce(
                rowsResult([
                    {
                        object_id: 42,
                        schema_name: "dbo",
                        name: "example",
                        type: "U",
                        type_desc: "USER_TABLE",
                    },
                ]),
            )
            .mockResolvedValueOnce(
                rowsResult([
                    {
                        column_id: 1,
                        name: "name",
                        data_type: "nvarchar",
                        base_data_type: "nvarchar",
                    },
                    {
                        column_id: 2,
                        name: "code",
                        data_type: "nvarchar",
                        base_data_type: "nvarchar",
                    },
                ]),
            )
            .mockResolvedValueOnce(
                rowsResult([
                    { name: "alpha", __matched_columns: "name;code;" },
                ]),
            );
        const context = makeContext();
        const serviceDeps = deps();
        const catalog = new CatalogService(context, serviceDeps);
        const result = await new DataService(
            context,
            serviceDeps,
            catalog,
        ).dataSearch({
            tables: [{ schema: "dbo", name: "example" }],
            value: "alpha",
            columns: ["name", "code"],
        });
        expect(result.totalRows).toBe(1);
        expect(result.matches[0]?.rows).toEqual([
            { name: "alpha", __matched_columns: "name;code;" },
        ]);
        const searchSql = readRows.mock.calls[2]?.[2] as string;
        expect(searchSql).toContain("CONCAT(");
        expect(searchSql).toContain("CASE WHEN [name] = @value");
        expect(searchSql).toContain("CASE WHEN [code] = @value");
    });

    it("DiagnosticsService.serverInfo reads server properties", async () => {
        readRows.mockResolvedValue(rowsResult([{ edition: "Developer" }]));
        const result = await new DiagnosticsService(
            makeContext(),
            deps(),
        ).serverInfo({});
        expect(result.server.edition).toBe("Developer");
    });

    it("SecurityService.securityAudit reads the requested scope", async () => {
        readRows.mockResolvedValue(rowsResult([{ name: "sa" }]));
        const result = await new SecurityService(
            makeContext(),
            deps(),
        ).securityAudit({ scope: "logins" });
        expect(result.scope).toBe("logins");
        expect(result.rows).toEqual([{ name: "sa" }]);
    });

    it("WriteService.executeSql asks for confirmation before any write", async () => {
        const result = await new WriteService(
            makeContext("full"),
            deps(),
        ).executeSql({
            sql: "DELETE FROM dbo.T",
        });
        expect(result).toMatchObject({
            executed: false,
            confirmationRequired: true,
        });
        expect(readRows).not.toHaveBeenCalled();
    });

    it("WriteService.executeSql rejects dryRun with transaction:false", async () => {
        await expect(
            new WriteService(makeContext("full"), deps()).executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                dryRun: true,
                transaction: false,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("WriteService.executeSql requires the unmanaged opt-in for transaction:false writes", async () => {
        await expect(
            new WriteService(makeContext("full"), deps()).executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
            }),
        ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    });

    it("WriteService.executeSql reports duplicated column names", async () => {
        const context = makeContext("full");
        context.registry.acquire = vi.fn().mockResolvedValue({
            alias: "default",
            database: "Demo",
            pool: {},
        });
        vi.spyOn(RowStream, "collectRows").mockResolvedValue({
            ...rowsResult([{ value: [1, 2] }], ["value"]),
            duplicateColumns: ["value"],
        });
        const result = await new WriteService(context, deps()).executeSql({
            sql: "SELECT 1 AS value",
            transaction: false,
        });
        expect(result).toMatchObject({ duplicateColumns: ["value"] });
    });

    it("WriteService.executeSql omits duplicateColumns when no name repeats", async () => {
        const context = makeContext("full");
        context.registry.acquire = vi.fn().mockResolvedValue({
            alias: "default",
            database: "Demo",
            pool: {},
        });
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(
            rowsResult([{ value: 1 }], ["value"]),
        );
        const result = await new WriteService(context, deps()).executeSql({
            sql: "SELECT 1 AS value",
            transaction: false,
        });
        expect(result).not.toHaveProperty("duplicateColumns");
    });

    it("ProcedureService denies xp_ procedures before checking the database name", async () => {
        const service = new ProcedureService(makeContext(), deps());
        await expect(
            service.execute({ procedure: "master.dbo.xp_cmdshell" }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
        await expect(
            service.execute({ procedure: "dbo.xp_cmdshell" }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
    });

    it("ProcedureService rejects procedures outside the allow-list", async () => {
        const service = new ProcedureService(makeContext(), deps());
        await expect(
            service.execute({ procedure: "dbo.other_procedure" }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
    });

    it("ProcedureService skips the allow-list when MSSQL_MCP_ALLOW_ALL_PROCEDURES is set, but keeps the denylist", async () => {
        const context = makeContext();
        context.config.allowAllProcedures = true;
        context.registry.acquireIsolated = vi
            .fn()
            .mockRejectedValue(
                new AppError("CONNECTION_ERROR", "reached pool"),
            );
        const service = new ProcedureService(context, deps());
        await expect(
            service.execute({ procedure: "dbo.other_procedure" }),
        ).rejects.toMatchObject({
            code: "CONNECTION_ERROR",
        });
        await expect(
            service.execute({ procedure: "master.dbo.xp_cmdshell" }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
    });
});

describe("ErrorMapper.sqlErrorDetails", () => {
    it("returns the structured fields of a SQL Server error", () => {
        expect(
            ErrorMapper.sqlErrorDetails({
                number: 208,
                lineNumber: 3,
                class: 16,
                state: 1,
                message: "Invalid object name 'dbo.missing'.",
            }),
        ).toEqual({
            number: 208,
            message: "Invalid object name 'dbo.missing'.",
            line: 3,
            severity: 16,
            state: 1,
        });
    });

    it("unwraps the driver originalError info and omits missing fields", () => {
        expect(
            ErrorMapper.sqlErrorDetails({
                originalError: {
                    info: {
                        number: 102,
                        lineNumber: 5,
                        class: 15,
                        state: 1,
                        message: "Incorrect syntax near 'FROM'.",
                    },
                },
            }),
        ).toEqual({
            number: 102,
            message: "Incorrect syntax near 'FROM'.",
            line: 5,
            severity: 15,
            state: 1,
        });
    });

    it("falls back to a generic message when no message is present", () => {
        expect(ErrorMapper.sqlErrorDetails(null)).toEqual({
            message: "SQL Server returned an error.",
        });
        expect(ErrorMapper.sqlErrorDetails({ number: 50000 })).toEqual({
            number: 50000,
            message: "SQL Server returned an error.",
        });
    });
});
