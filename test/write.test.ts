import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../src/core/context";
import type { ConnectionSpec } from "../src/core/config";
import type { ServiceDependencies } from "../src/core/dependencies";
import { Limits } from "../src/core/limits";
import { RowStream } from "../src/core/stream";
import {
    TransactionRunner,
    type TransactionState,
} from "../src/core/transactions";
import { APPROVAL_DETAIL_LIMIT } from "../src/mcp/approval";
import type { ToolRegistrar } from "../src/mcp/registrar";
import { WriteService } from "../src/features/write/service";
import { WriteToolFactory } from "../src/features/write/tools";

function summary() {
    return {
        rows: [],
        columns: [],
        resultSets: [],
        rowsAffected: 0,
        truncated: false,
        cellsTruncated: 0,
        messages: [],
        elapsedMs: 1,
    };
}

function service(
    options: {
        profile?: "readonly" | "full";
        access?: "readonly" | "readwrite";
        alias?: string;
        allowUnmanagedBatch?: boolean;
    } = {},
) {
    const spec = {
        alias: options.alias ?? "default",
        access: options.access ?? "readwrite",
        maxAffectedRows: 1000,
        queryTimeoutMs: 30000,
        allowUnmanagedBatch: options.allowUnmanagedBatch ?? false,
    } as ConnectionSpec;
    const acquired = {
        alias: spec.alias,
        database: "Demo",
        pool: {},
    };
    const acquire = vi.fn(async () => acquired);
    const close = vi.fn(async () => undefined);
    const isolated = { ...acquired, pool: {}, close };
    const acquireIsolated = vi.fn(async () => isolated);
    const context = {
        config: {
            profile: options.profile ?? "full",
            limits: { maxCellChars: 8000, maxMemoryMb: 512 },
        },
        registry: { getSpec: () => spec, acquire, acquireIsolated },
        logger: {
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    } as unknown as AppContext;
    const deps: ServiceDependencies = {
        reader: undefined as unknown as ServiceDependencies["reader"],
    };
    return {
        context,
        service: new WriteService(context, deps),
        spec,
        acquire,
        acquireIsolated,
        isolated,
        close,
    };
}

describe("execute_sql", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("treats the configured affected-row limit as a hard ceiling", () => {
        expect(Limits.affectedRows(999_999, 1000)).toBe(1000);
        expect(Limits.affectedRows(50, 1000)).toBe(50);
        expect(Limits.affectedRows(undefined, 1000)).toBe(1000);
        expect(Limits.affectedRows(10, 0)).toBe(0);
    });

    it("does not pretend a row ceiling exists without a transaction", () => {
        expect(Limits.unmanagedAffectedRows(undefined)).toBe(0);
        expect(Limits.unmanagedAffectedRows(0)).toBe(0);
        expect(() => Limits.unmanagedAffectedRows(10)).toThrowError(
            /without a managed transaction/,
        );
    });

    it("keeps timeout, rows and chars within their configured ceilings", () => {
        expect(Limits.timeout(undefined, 900_000)).toBe(600_000);
        expect(Limits.timeout(5_000, 900_000)).toBe(5_000);
        expect(Limits.timeout(900_000, 30_000)).toBe(30_000);
        expect(Limits.rows(50, 500)).toBe(50);
        expect(Limits.rows(900, 500)).toBe(500);
        expect(Limits.rows(undefined, 500)).toBe(500);
        expect(Limits.chars(undefined, 8_000, 1_000, 200_000)).toBe(8_000);
        expect(Limits.chars(500, 8_000, 1_000, 200_000)).toBe(1_000);
        expect(Limits.chars(999_999, 8_000, 1_000, 200_000)).toBe(200_000);
    });

    it("requires confirmation for writes", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({ sql: "UPDATE dbo.T SET a = 1" }),
        ).resolves.toMatchObject({
            confirmationRequired: true,
        });
    });

    it("rejects write tools in readonly profile", async () => {
        const { service: write } = service({ profile: "readonly" });
        await expect(
            write.executeSql({ sql: "UPDATE dbo.T SET a = 1", confirm: true }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
    });

    it.each(["COMMIT", "ROLLBACK", "SAVE TRAN"])(
        "rejects %s inside a managed transaction",
        async (statement) => {
            const { service: write } = service();
            await expect(
                write.executeSql({
                    sql: `SELECT 1; ${statement}`,
                    confirm: true,
                    dryRun: true,
                }),
            ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        },
    );

    it("rejects transaction control hidden inside IF", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "DELETE FROM dbo.T; IF @@TRANCOUNT > 0 COMMIT;",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("rejects transaction control outside an unmanaged batch", async () => {
        const { service: write, acquire } = service();
        const caught = await write
            .executeSql({ sql: "SELECT 1; COMMIT;", confirm: true })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toMatchObject({ code: "VALIDATION_ERROR" });
        expect((caught as { hint?: string }).hint).toContain(
            "transaction:false",
        );
        expect((caught as { hint?: string }).hint).toContain(
            "MSSQL_ALLOW_UNMANAGED_BATCH",
        );
        expect(acquire).not.toHaveBeenCalled();
    });

    it("rejects EXEC and SET NOCOUNT in managed transactions", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "EXEC('COMMIT')",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
        await expect(
            write.executeSql({
                sql: "SET NOCOUNT ON; UPDATE dbo.T SET a = 1",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it.each(["SET NOEXEC ON", "SET PARSEONLY ON"])(
        "rejects %s in a batch sent to execute_sql",
        async (statement) => {
            const { service: write, acquire } = service();
            await expect(
                write.executeSql({
                    sql: `${statement}; SELECT 1`,
                    confirm: true,
                }),
            ).rejects.toMatchObject({
                code: "VALIDATION_ERROR",
                message: "SET NOEXEC and SET PARSEONLY are not allowed here.",
            });
            expect(acquire).not.toHaveBeenCalled();
        },
    );

    it("points EXEC in a managed transaction at the unmanaged opt-in", async () => {
        const { service: write, acquire } = service();
        const caught = await write
            .executeSql({ sql: "EXEC dbo.usp_example", confirm: true })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toMatchObject({ code: "VALIDATION_ERROR" });
        expect((caught as { hint?: string }).hint).toContain(
            "MSSQL_ALLOW_UNMANAGED_BATCH",
        );
        expect((caught as { hint?: string }).hint).not.toContain(
            "maxAffectedRows:0",
        );
        expect(acquire).not.toHaveBeenCalled();
    });

    it("does not allow disabling an active affected-row ceiling from a call", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "SELECT 1",
                dryRun: true,
                maxAffectedRows: 0,
            }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects dryRun combined with transaction:false", async () => {
        const { service: write, acquire } = service({
            allowUnmanagedBatch: true,
        });
        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                dryRun: true,
                transaction: false,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(acquire).not.toHaveBeenCalled();
    });

    it("rejects transaction:false writes unless the connection opts in", async () => {
        const { service: write, acquire } = service();
        const caught = await write
            .executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
            })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toMatchObject({ code: "PERMISSION_DENIED" });
        expect((caught as { hint?: string }).hint).toContain(
            "MSSQL_ALLOW_UNMANAGED_BATCH",
        );
        expect((caught as { hint?: string }).hint).not.toContain("MSSQL_CONN_");
        expect(acquire).not.toHaveBeenCalled();
    });

    it("uses the per-connection variable name for a named alias", async () => {
        const { service: write, acquire } = service({ alias: "reports" });
        const caught = await write
            .executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
            })
            .then(
                () => undefined,
                (error: unknown) => error,
            );
        expect(caught).toMatchObject({ code: "PERMISSION_DENIED" });
        expect((caught as { hint?: string }).hint).toContain(
            "MSSQL_CONN_REPORTS_ALLOW_UNMANAGED_BATCH",
        );
        expect(acquire).not.toHaveBeenCalled();
    });

    it("lets a read-only batch run with transaction:false without the opt-in", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        await expect(
            write.executeSql({ sql: "SELECT 1 AS value", transaction: false }),
        ).resolves.toMatchObject({ transaction: false });
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("runs writes without a managed transaction when the connection opts in", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write, context } = service({
            allowUnmanagedBatch: true,
        });
        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
            }),
        ).resolves.toMatchObject({
            executed: true,
            transaction: false,
            rolledBack: false,
            maxAffectedRows: null,
        });
        expect(collectRows).toHaveBeenCalledOnce();
        expect(context.logger.warn).toHaveBeenCalledWith(
            "execute_sql running without a managed transaction",
            expect.objectContaining({ database: "Demo" }),
        );
    });

    it("runs transaction control in an unmanaged batch", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        await expect(
            write.executeSql({
                sql: "BEGIN TRAN; DELETE FROM dbo.T; COMMIT;",
                confirm: true,
                transaction: false,
            }),
        ).resolves.toMatchObject({ transaction: false });
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("rejects a row ceiling it cannot enforce in an unmanaged batch", async () => {
        const { service: write, acquire } = service({
            allowUnmanagedBatch: true,
        });
        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
                maxAffectedRows: 10,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(acquire).not.toHaveBeenCalled();
    });

    it("accepts maxAffectedRows 0 with transaction:false", async () => {
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                transaction: false,
                maxAffectedRows: 0,
            }),
        ).resolves.toMatchObject({
            transaction: false,
            maxAffectedRows: null,
        });
    });
});

/** The identity both state reads return unless a test stacks overrides on the spy. */
const UNCHANGED_STATE: TransactionState = {
    tranCount: 1,
    xactState: 1,
    transactionId: "mcp-managed",
};

/** A transaction stand-in for the mocked driver; keeps begin/commit/rollback observable. */
function fakeTransaction() {
    const commit = vi.fn().mockResolvedValue(undefined);
    const rollback = vi.fn().mockResolvedValue(undefined);
    const transaction = {
        begin: vi.fn().mockResolvedValue(undefined),
        commit,
        rollback,
    } as unknown as ReturnType<typeof RowStream.createTransaction>;
    // The managed route reads the transaction identity before and after the
    // batch; the default is the unchanged pair, and a test that needs a change
    // stacks two `mockResolvedValueOnce` states on the returned spy.
    const readState = vi
        .spyOn(TransactionRunner, "readState")
        .mockResolvedValue(UNCHANGED_STATE);
    return { transaction, commit, rollback, readState };
}

describe("execute_sql GO batches", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("sends each GO segment as its own batch in order over one transaction", async () => {
        const { transaction, commit } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectBatch = vi
            .spyOn(RowStream, "collectBatch")
            .mockResolvedValue(summary());
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write } = service();

        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1\nGO\nUPDATE dbo.T SET a = 2",
                confirm: true,
            }),
        ).resolves.toMatchObject({
            executed: true,
            transaction: true,
        });
        expect(collectRows).not.toHaveBeenCalled();
        expect(collectBatch).toHaveBeenCalledTimes(2);
        expect(collectBatch.mock.calls[0]?.[0]).toBe(transaction);
        expect(collectBatch.mock.calls[0]?.[1]).toBe("UPDATE dbo.T SET a = 1");
        expect(collectBatch.mock.calls[1]?.[0]).toBe(transaction);
        expect(collectBatch.mock.calls[1]?.[1]).toBe("UPDATE dbo.T SET a = 2");
        expect(commit).toHaveBeenCalledOnce();
    });

    it("sends each GO segment over one isolated connection without a transaction", async () => {
        const collectBatch = vi
            .spyOn(RowStream, "collectBatch")
            .mockResolvedValue(summary());
        const {
            service: write,
            acquire,
            acquireIsolated,
            isolated,
            close,
        } = service();

        await expect(
            write.executeSql({
                sql: "SELECT 1 AS a\nGO\nSELECT 2 AS b",
            }),
        ).resolves.toMatchObject({
            executed: true,
            transaction: false,
            rolledBack: false,
        });
        expect(acquire).not.toHaveBeenCalled();
        expect(acquireIsolated).toHaveBeenCalledOnce();
        expect(collectBatch).toHaveBeenCalledTimes(2);
        expect(collectBatch.mock.calls[0]?.[0]).toBe(isolated.pool);
        expect(collectBatch.mock.calls[0]?.[1]).toBe("SELECT 1 AS a");
        expect(collectBatch.mock.calls[1]?.[0]).toBe(isolated.pool);
        expect(collectBatch.mock.calls[1]?.[1]).toBe("SELECT 2 AS b");
        expect(close).toHaveBeenCalledOnce();
    });

    it("rejects params when the script is split into two or more batches", async () => {
        const { service: write, acquire, acquireIsolated } = service();

        await expect(
            write.executeSql({
                sql: "SELECT @value AS a\nGO\nSELECT @value AS b",
                params: { value: 1 },
            }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
            message:
                "Parameters cannot be bound to a script split into batches.",
        });
        expect(acquire).not.toHaveBeenCalled();
        expect(acquireIsolated).not.toHaveBeenCalled();
    });

    it("still binds params on a single batch", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write, acquire } = service();

        await expect(
            write.executeSql({
                sql: "SELECT @value AS value",
                params: { value: 1 },
            }),
        ).resolves.toMatchObject({
            executed: true,
            transaction: false,
        });
        expect(acquire).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledWith(
            expect.anything(),
            "SELECT @value AS value",
            { value: 1 },
            expect.anything(),
        );
    });
});

describe("RowStream.collectBatch", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("sends the segment through the driver's batch command", async () => {
        const stream = new PassThrough({ objectMode: true });
        const batch = vi.fn(async () => {
            stream.end();
        });
        const query = vi.fn(async () => undefined);
        const request = Object.assign(new EventEmitter(), {
            query,
            batch,
            cancel: vi.fn(),
            input: vi.fn(),
        });
        request.toReadableStream = () => stream;
        vi.spyOn(RowStream, "createRequest").mockReturnValue(request as never);

        const result = await RowStream.collectBatch(
            {} as never,
            "CREATE VIEW dbo.v AS SELECT 1 AS a",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 100,
            },
        );

        expect(batch).toHaveBeenCalledWith(
            "CREATE VIEW dbo.v AS SELECT 1 AS a",
        );
        expect(query).not.toHaveBeenCalled();
        expect(result.rowsAffected).toBe(0);
    });
});

describe("TransactionRunner transaction identity", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("detects a changed or ended managed transaction", () => {
        const initial: TransactionState = {
            transactionId: "100",
            tranCount: 1,
            xactState: 1,
        };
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

    it("reads the transaction identity from the server", async () => {
        const request = {
            query: vi.fn().mockResolvedValue({
                recordset: [
                    { tran_count: 1, xact_state: 1, transaction_id: 42 },
                ],
            }),
            cancel: vi.fn(),
        };
        const createRequest = vi
            .spyOn(RowStream, "createRequest")
            .mockReturnValue(request as never);

        const state = await TransactionRunner.readState({} as never, 1000);

        expect(createRequest).toHaveBeenCalledOnce();
        expect(request.query.mock.calls[0]?.[0]).toContain("@@TRANCOUNT");
        expect(request.query.mock.calls[0]?.[0]).toContain("XACT_STATE()");
        expect(state).toEqual({
            tranCount: 1,
            xactState: 1,
            transactionId: "42",
        });
    });

    it("still claims the dryRun rollback when the transaction stayed the same", async () => {
        const { transaction, commit, rollback, readState } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();

        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
                dryRun: true,
            }),
        ).resolves.toMatchObject({ rolledBack: true });
        expect(readState).toHaveBeenCalledTimes(2);
        expect(rollback).toHaveBeenCalledOnce();
        expect(commit).not.toHaveBeenCalled();
    });

    it("refuses a dryRun whose batch ended the managed transaction", async () => {
        const { transaction, commit, rollback, readState } = fakeTransaction();
        readState
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "mcp-open",
            })
            .mockResolvedValueOnce({
                tranCount: 0,
                xactState: 0,
                transactionId: "",
            });
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();

        await expect(
            write.executeSql({
                sql: "DELETE FROM dbo.T WHERE Id = 1",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({
            code: "QUERY_ERROR",
            message: expect.stringContaining(
                "changed or ended the MCP-managed transaction",
            ),
        });
        expect(rollback).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
    });

    it("reports a replaced managed transaction before committing", async () => {
        const { transaction, commit, rollback, readState } = fakeTransaction();
        readState
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "mcp-open",
            })
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "batch-owned",
            });
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();

        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
            }),
        ).rejects.toMatchObject({ code: "QUERY_ERROR" });
        expect(commit).not.toHaveBeenCalled();
        expect(rollback).not.toHaveBeenCalled();
    });

    it("reports a failed transaction identity read as a QUERY_ERROR", async () => {
        const { transaction, commit, readState } = fakeTransaction();
        readState
            .mockResolvedValueOnce({
                tranCount: 1,
                xactState: 1,
                transactionId: "mcp-open",
            })
            .mockRejectedValueOnce(new Error("driver reset"));
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();

        await expect(
            write.executeSql({
                sql: "UPDATE dbo.T SET a = 1",
                confirm: true,
            }),
        ).rejects.toMatchObject({
            code: "QUERY_ERROR",
            message: expect.stringContaining(
                "changed or ended the MCP-managed transaction",
            ),
        });
        expect(commit).not.toHaveBeenCalled();
    });
});

type ToolHandler = (
    args: Record<string, unknown>,
    runtime: { server: McpServer },
) => Promise<unknown>;

/**
 * Registers the real factory and returns the registered execute_sql handler. The
 * registrar owns its own logger, so the tool layer writes through it, not through
 * the service context: hand both back to keep the warning observable.
 */
function executeSqlTool(
    write: WriteService,
    profile: "readonly" | "full" = "full",
    requireDestructiveApproval = true,
): { handler: ToolHandler; logger: { warn: ReturnType<typeof vi.fn> } } {
    const handlers = new Map<string, ToolHandler>();
    const logger = { warn: vi.fn() };
    const registrar = {
        context: { config: { profile, requireDestructiveApproval }, logger },
        register: (
            _server: unknown,
            name: string,
            _config: unknown,
            handler: ToolHandler,
        ) => handlers.set(name, handler),
    } as unknown as ToolRegistrar;
    new WriteToolFactory(registrar, write).register({} as McpServer);

    const handler = handlers.get("execute_sql");
    if (!handler) throw new Error('tool "execute_sql" was not registered');
    return { handler, logger };
}

/** Client capabilities the SDK reads before sending; only `elicitation.form` matters here. */
const FORM_CAPABILITY = { elicitation: { form: {} } };

/**
 * `null` means "the client declared nothing". An explicit `undefined` would
 * re-trigger the default of the parameter, so the no-capability case needs a
 * sentinel that is not `undefined`.
 */
function elicitServer(
    result: unknown | Promise<unknown>,
    capabilities: typeof FORM_CAPABILITY | null = FORM_CAPABILITY,
): { server: McpServer; elicitInput: ReturnType<typeof vi.fn> } {
    const elicitInput = vi.fn().mockReturnValue(result);
    const getClientCapabilities = vi.fn(() => capabilities ?? undefined);
    return {
        server: {
            server: { elicitInput, getClientCapabilities },
        } as unknown as McpServer,
        elicitInput,
    };
}

describe("execute_sql requires human approval for destructive statements", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("executes a DELETE after the human approves through elicitation", async () => {
        const { transaction, commit } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                { sql: "DELETE FROM dbo.T WHERE Id = 1", confirm: true },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: true,
            transaction: true,
        });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(commit).toHaveBeenCalledOnce();
    });

    it("executes nothing when the human rejects the operation", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service();
        const { server, elicitInput } = elicitServer({
            action: "decline",
            content: { approve: false },
        });

        await expect(
            executeSqlTool(write).handler(
                { sql: "DROP TABLE dbo.T", confirm: true },
                { server },
            ),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message: "La operación destructiva fue rechazada por el usuario.",
        });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("fails closed without executing when the client cannot elicit", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service();
        const { server, elicitInput } = elicitServer(
            Promise.reject(new Error("client does not support elicitation")),
        );

        await expect(
            executeSqlTool(write).handler(
                { sql: "DELETE FROM dbo.T WHERE Id = 1", confirm: true },
                { server },
            ),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message: "El cliente no respondió la solicitud de aprobación.",
        });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("rejects a destructive statement when the client never declared elicitation", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service();
        const { server, elicitInput } = elicitServer(
            { action: "accept", content: { approve: true } },
            null,
        );

        await expect(
            executeSqlTool(write).handler(
                { sql: "DELETE FROM dbo.T WHERE Id = 1", confirm: true },
                { server },
            ),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message:
                "El cliente MCP no declaró soporte de elicitation de formulario, por lo que no se pudo pedir aprobación humana para esta operación destructiva.",
            hint: "No se ejecutó nada. Usa un cliente MCP que soporte elicitation, ejecuta la sentencia manualmente o limita el lote a sentencias no destructivas (INSERT, UPDATE o MERGE sin DELETE).",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("does not elicit for a destructive dryRun, which always rolls back", async () => {
        const { transaction, commit, rollback } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer(
            { action: "accept", content: { approve: true } },
            null,
        );

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "DELETE FROM dbo.T WHERE Id = 1",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: false,
            dryRun: true,
            rolledBack: true,
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(rollback).toHaveBeenCalledOnce();
        expect(commit).not.toHaveBeenCalled();
    });

    it("asks for approval for a destructive dryRun that calls a procedure in the same batch", async () => {
        const { transaction, commit, rollback } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "DELETE FROM dbo.T; dbo.usp_commit",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: false,
            dryRun: true,
            rolledBack: true,
        });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(rollback).toHaveBeenCalledOnce();
        expect(commit).not.toHaveBeenCalled();
    });

    it("asks for approval when a later batch of a destructive dryRun calls a procedure", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service();
        const { server, elicitInput } = elicitServer(
            { action: "accept", content: { approve: true } },
            null,
        );

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "DELETE FROM dbo.T\nGO\ndbo.usp_commit",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message:
                "El cliente MCP no declaró soporte de elicitation de formulario, por lo que no se pudo pedir aprobación humana para esta operación destructiva.",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("skips a comment-only GO segment without breaking the dryRun exemption", async () => {
        const { transaction, rollback } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectBatch = vi
            .spyOn(RowStream, "collectBatch")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer(
            { action: "accept", content: { approve: true } },
            null,
        );

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "DELETE FROM dbo.T\nGO\n-- note",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).resolves.toMatchObject({ dryRun: true, rolledBack: true });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectBatch).toHaveBeenCalledTimes(2);
        expect(rollback).toHaveBeenCalledOnce();
    });

    it("does not elicit for a non-destructive UPDATE dryRun", async () => {
        const { transaction, commit } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "UPDATE dbo.T SET a = 1",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: false,
            dryRun: true,
            rolledBack: true,
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
    });

    it("does not elicit for a non-destructive UPDATE", async () => {
        const { transaction } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                { sql: "UPDATE dbo.T SET a = 1", confirm: true },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true });
        expect(elicitInput).not.toHaveBeenCalled();
    });

    it("declares the destructive classification in the detail shown to the approver", async () => {
        const { transaction } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await executeSqlTool(write).handler(
            { sql: "DELETE FROM dbo.T WHERE Id = 1", confirm: true },
            { server },
        );

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("[destructive: DELETE]");
        expect(message).toContain("DELETE FROM dbo.T WHERE Id = 1");
    });

    it("lists every destructive statement keyword the batch carries", async () => {
        const { transaction } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await executeSqlTool(write).handler(
            { sql: "DROP TABLE dbo.A; DELETE FROM dbo.B", confirm: true },
            { server },
        );

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("[destructive: DROP, DELETE]");
    });

    it("keeps the destructive marker visible when the batch is cut", async () => {
        const { transaction } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        vi.spyOn(RowStream, "collectRows").mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const padding = `SELECT '${"x".repeat(APPROVAL_DETAIL_LIMIT + 200)}'`;

        await executeSqlTool(write).handler(
            {
                sql: `DELETE FROM dbo.T WHERE Id = 1; ${padding}`,
                confirm: true,
            },
            { server },
        );

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("[destructive: DELETE]");
        expect(message).toContain("[truncado:");
    });

    it("asks for approval when a later segment deletes rows", async () => {
        const { transaction, commit } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectBatch = vi
            .spyOn(RowStream, "collectBatch")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "SELECT 1\nGO\nDELETE FROM dbo.T",
                    confirm: true,
                    maxAffectedRows: 1,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: true });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectBatch).toHaveBeenCalledTimes(2);
        expect(commit).toHaveBeenCalledOnce();
    });

    it("asks for approval for a dynamic EXEC that names a destructive keyword", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC('DROP TABLE dbo.T')",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("asks for approval for a dynamic EXEC whose body hides the destructive tokens", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC('DE' + 'LETE FROM dbo.T')",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("fails closed for a dynamic EXEC when the client cannot elicit", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service({
            allowUnmanagedBatch: true,
        });
        const { server, elicitInput } = elicitServer(
            Promise.reject(new Error("client does not support elicitation")),
        );

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC('DE' + 'LETE FROM dbo.T')",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message: "El cliente no respondió la solicitud de aprobación.",
        });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("names the dynamic EXEC as the approval cause when no destructive token is visible", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                { sql: "EXEC @sql", confirm: true, transaction: false },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("[destructive: dynamic EXEC]");
    });

    it("does not elicit for a literal procedure call without destructive tokens", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC dbo.usp_example",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("asks for approval for a delimited dynamic EXEC variable", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                { sql: "EXEC [@sql]", confirm: true, transaction: false },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("asks for approval for an EXEC targeting a never-callable procedure", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC sp_executesql @s",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();
    });

    it("names the dynamic EXEC cause for a delimited literal procedure name", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            executeSqlTool(write).handler(
                {
                    sql: "EXEC [dbo].[usp_example]",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({ executed: true, transaction: false });
        expect(elicitInput).toHaveBeenCalledOnce();
        expect(collectRows).toHaveBeenCalledOnce();

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("[destructive: dynamic EXEC]");
    });
});

describe("execute_sql with the destructive approval disabled", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("does not elicit when the operator disabled the destructive approval", async () => {
        const { transaction, commit } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const { handler, logger } = executeSqlTool(write, "full", false);

        await expect(
            handler(
                { sql: "DELETE FROM dbo.T WHERE Id = 1", confirm: true },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: true,
            destructiveApproval: "disabled",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(commit).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledWith(
            "execute_sql skipped the human approval for a destructive statement",
            expect.objectContaining({ statements: expect.any(Array) }),
        );
        // The SQL may carry data: only the connection and the classification log.
        expect(JSON.stringify(logger.warn.mock.calls[0]?.[1])).not.toContain(
            "dbo.T",
        );
    });

    it("executes a dynamic EXEC with the mark when the operator disabled the approval", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const { handler, logger } = executeSqlTool(write, "full", false);

        await expect(
            handler(
                {
                    sql: "EXEC('DE' + 'LETE FROM dbo.T')",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: true,
            transaction: false,
            destructiveApproval: "disabled",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledWith(
            "execute_sql skipped the human approval for a destructive statement",
            expect.objectContaining({ statements: expect.any(Array) }),
        );
    });

    it("executes a delimited never-callable EXEC with the mark when the approval is disabled", async () => {
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service({ allowUnmanagedBatch: true });
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const { handler, logger } = executeSqlTool(write, "full", false);

        await expect(
            handler(
                {
                    sql: "EXEC sp_executesql @s",
                    confirm: true,
                    transaction: false,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: true,
            transaction: false,
            destructiveApproval: "disabled",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledWith(
            "execute_sql skipped the human approval for a destructive statement",
            expect.objectContaining({ statements: expect.any(Array) }),
        );
    });

    it("marks an opaque dryRun when the approval is disabled", async () => {
        const { transaction } = fakeTransaction();
        vi.spyOn(RowStream, "createTransaction").mockReturnValue(transaction);
        const collectRows = vi
            .spyOn(RowStream, "collectRows")
            .mockResolvedValue(summary());
        const { service: write } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const { handler, logger } = executeSqlTool(write, "full", false);

        await expect(
            handler(
                {
                    sql: "DELETE FROM dbo.T; dbo.usp_commit",
                    confirm: true,
                    dryRun: true,
                },
                { server },
            ),
        ).resolves.toMatchObject({
            executed: false,
            dryRun: true,
            rolledBack: true,
            destructiveApproval: "disabled",
        });
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).toHaveBeenCalledOnce();
        expect(logger.warn).toHaveBeenCalledOnce();
    });

    it("keeps requiring confirm when the approval is disabled", async () => {
        const collectRows = vi.spyOn(RowStream, "collectRows");
        const { service: write, acquire } = service();
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const { handler } = executeSqlTool(write, "full", false);

        const result = await handler(
            { sql: "DELETE FROM dbo.T WHERE Id = 1" },
            { server },
        );

        expect(result).toMatchObject({
            executed: false,
            confirmationRequired: true,
        });
        expect(result).not.toHaveProperty("destructiveApproval");
        expect(elicitInput).not.toHaveBeenCalled();
        expect(collectRows).not.toHaveBeenCalled();
        expect(acquire).not.toHaveBeenCalled();
    });

    it("hides execute_sql entirely in the readonly profile", () => {
        const handlers = new Map<string, ToolHandler>();
        const registrar = {
            context: {
                config: {
                    profile: "readonly",
                    requireDestructiveApproval: true,
                },
                logger: { warn: vi.fn() },
            },
            register: (
                _server: unknown,
                name: string,
                _config: unknown,
                handler: ToolHandler,
            ) => handlers.set(name, handler),
        } as unknown as ToolRegistrar;
        const factory = new WriteToolFactory(registrar, service().service);
        factory.register({} as McpServer);
        expect(handlers.has("execute_sql")).toBe(false);
    });
});
