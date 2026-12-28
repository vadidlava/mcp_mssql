import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../src/core/context";
import type { ServiceDependencies } from "../src/core/dependencies";
import { RowStream, type QuerySummary } from "../src/core/stream";
import { TransactionRunner } from "../src/core/transactions";
import {
    ProcedureService,
    buildProcedureCall,
    isProcedureAllowed,
    matchesAllowlist,
    splitProcedure,
} from "../src/features/data/procedure";
import { AppError } from "../src/core/errors";

describe("procedure_exec helpers", () => {
    it("separates stored procedure arguments with commas", () => {
        expect(
            buildProcedureCall("dbo", "sp_columns", [
                "table_name",
                "table_owner",
            ]),
        ).toBe(
            "EXEC [dbo].[sp_columns] @table_name = @table_name, @table_owner = @table_owner",
        );
        expect(buildProcedureCall("dbo", "sp_help", ["objname"])).toBe(
            "EXEC [dbo].[sp_help] @objname = @objname",
        );
        expect(buildProcedureCall("dbo", "sp_help", [])).toBe(
            "EXEC [dbo].[sp_help]",
        );
        expect(
            buildProcedureCall("dbo", "usp_example", ["a", "b", "c"]),
        ).toContain("@a = @a, @b = @b, @c = @c");
    });

    it("splits one, two and three part procedure names", () => {
        expect(splitProcedure("usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(splitProcedure("dbo.usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(splitProcedure("mydb.dbo.usp_example")).toEqual({
            database: "mydb",
            schema: "dbo",
            name: "usp_example",
        });
    });

    it("rejects names with too many parts", () => {
        expect(() => splitProcedure("a.b.c.d")).toThrow(AppError);
    });

    it("matches name-only and schema-qualified allow-list patterns", () => {
        expect(matchesAllowlist("dbo", "usp_example", ["usp_*"])).toBe(true);
        expect(matchesAllowlist("dbo", "usp_example", ["dbo.usp_*"])).toBe(
            true,
        );
        expect(matchesAllowlist("other", "usp_example", ["dbo.usp_*"])).toBe(
            false,
        );
        expect(matchesAllowlist("dbo", "usp_example", ["usp_write_*"])).toBe(
            false,
        );
    });

    it("allows any procedure only when allow-all is enabled", () => {
        const closed = {
            allowAllProcedures: false,
            allowedProcedures: ["sp_help"],
        };
        const open = {
            allowAllProcedures: true,
            allowedProcedures: ["sp_help"],
        };
        expect(isProcedureAllowed("dbo", "usp_example", closed)).toBe(false);
        expect(isProcedureAllowed("dbo", "sp_help", closed)).toBe(true);
        expect(isProcedureAllowed("dbo", "usp_example", open)).toBe(true);
    });

    it("detects a changed or ended managed transaction", () => {
        const initial = { transactionId: "100", tranCount: 1, xactState: 1 };
        expect(TransactionRunner.changed(initial, { ...initial })).toBe(false);
        expect(
            TransactionRunner.changed(initial, {
                ...initial,
                transactionId: "101",
            }),
        ).toBe(true);
        expect(
            TransactionRunner.changed(initial, { ...initial, tranCount: 2 }),
        ).toBe(true);
        expect(
            TransactionRunner.changed(initial, { ...initial, xactState: 0 }),
        ).toBe(true);
        expect(
            TransactionRunner.changed(initial, { ...initial, xactState: -1 }),
        ).toBe(true);
    });
});

describe("procedure_exec duplicate columns", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function procedureContext() {
        const spec = {
            alias: "default",
            database: "Demo",
            access: "readonly",
            queryTimeoutMs: 30000,
            maxRows: 500,
        };
        const close = vi.fn().mockResolvedValue(undefined);
        const context = {
            config: {
                profile: "full",
                defaultAlias: "default",
                connections: { default: spec },
                limits: {
                    maxRows: 500,
                    maxResponseChars: 50000,
                    maxCellChars: 8000,
                    queryTimeoutMs: 30000,
                    maxMemoryMb: 512,
                },
                allowedProcedures: ["usp_*"],
                allowAllProcedures: false,
            },
            registry: {
                getSpec: () => spec,
                acquire: vi.fn(),
                acquireIsolated: vi.fn().mockResolvedValue({
                    alias: "default",
                    database: "Demo",
                    pool: {},
                    close,
                }),
            },
            logger: {
                debug: vi.fn(),
                info: vi.fn(),
                warn: vi.fn(),
                error: vi.fn(),
            },
        } as unknown as AppContext;
        const deps = { reader: {} as never } as ServiceDependencies;
        return { context, deps, close };
    }

    function procedureSummary(duplicateColumns?: string[]): QuerySummary {
        return {
            rows: [{ id: [1, 2] }],
            columns: ["id"],
            resultSets: [{ columns: ["id"], rows: [{ id: [1, 2] }] }],
            rowsAffected: 0,
            truncated: false,
            cellsTruncated: 0,
            messages: [],
            elapsedMs: 1,
            ...(duplicateColumns ? { duplicateColumns } : {}),
        };
    }

    async function runProcedure(summary: QuerySummary) {
        const { context, deps, close } = procedureContext();
        const transaction = {
            begin: vi.fn().mockResolvedValue(undefined),
            rollback: vi.fn().mockResolvedValue(undefined),
            commit: vi.fn().mockResolvedValue(undefined),
        };
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(
            transaction as never,
        );
        vi.spyOn(RowStream, "createRequest").mockReturnValue({
            query: vi.fn().mockResolvedValue({
                recordset: [
                    {
                        tran_count: 1,
                        xact_state: 1,
                        transaction_id: "42",
                    },
                ],
            }),
        } as never);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary);
        const result = await new ProcedureService(context, deps).execute({
            procedure: "dbo.usp_example",
        });
        expect(close).toHaveBeenCalledOnce();
        return result;
    }

    it("exposes duplicateColumns from the procedure result", async () => {
        const result = await runProcedure(procedureSummary(["id"]));
        expect(result).toMatchObject({ duplicateColumns: ["id"] });
    });

    it("omits duplicateColumns when no name repeats", async () => {
        const result = await runProcedure(procedureSummary());
        expect(result).not.toHaveProperty("duplicateColumns");
    });

    it("does not roll back a transaction replaced by the procedure", async () => {
        const { context, deps } = procedureContext();
        const transaction = {
            begin: vi.fn().mockResolvedValue(undefined),
            rollback: vi.fn().mockResolvedValue(undefined),
            commit: vi.fn().mockResolvedValue(undefined),
        };
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(
            transaction as never,
        );
        vi.spyOn(TransactionRunner, "readState")
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "mcp-open",
            })
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "procedure-owned",
            });
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(
            procedureSummary(),
        );

        await expect(
            new ProcedureService(context, deps).execute({
                procedure: "dbo.usp_example",
            }),
        ).rejects.toMatchObject({
            code: "QUERY_ERROR",
            message: expect.stringContaining(
                "changed or ended the MCP-managed transaction",
            ),
        });
        expect(transaction.rollback).not.toHaveBeenCalled();
        expect(transaction.commit).not.toHaveBeenCalled();
    });
});
