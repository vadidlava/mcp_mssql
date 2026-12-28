import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../src/core/context";
import { RowStream } from "../src/core/stream";
import { batchValidateSchema } from "../src/features/data/contracts";
import { BatchValidator } from "../src/features/data/validator";

const mocked = vi.hoisted(() => ({
    request: {
        batch: vi.fn(async () => ({})),
        query: vi.fn(async () => ({ recordset: [] })),
        cancel: vi.fn(() => true),
    },
}));

function context() {
    const request = mocked.request;
    request.batch.mockReset();
    request.batch.mockResolvedValue({});
    request.query.mockReset();
    request.query.mockResolvedValue({ recordset: [] });
    request.cancel.mockReset();
    request.cancel.mockReturnValue(true);
    const close = vi.fn(async () => undefined);
    const acquireIsolated = vi.fn(async () => ({
        alias: "default",
        database: "Demo",
        pool: {},
        close,
    }));
    const logger = {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    };
    const app = {
        registry: {
            getSpec: vi.fn(() => ({ queryTimeoutMs: 30000 })),
            acquireIsolated,
        },
        logger,
    } as unknown as AppContext;
    vi.spyOn(RowStream, "createRequest").mockReturnValue(
        request as unknown as ReturnType<typeof RowStream.createRequest>,
    );
    return {
        request,
        close,
        acquireIsolated,
        logger,
        validator: new BatchValidator(app),
    };
}

describe("batch_validate", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("enables NOEXEC before the script, disables it after and closes the pool", async () => {
        const { request, close, validator } = context();
        const result = await validator.validate({ sql: "SELECT 1 AS x" });

        expect(request.batch).toHaveBeenNthCalledWith(1, "SET NOEXEC ON");
        expect(request.query).toHaveBeenCalledWith("SELECT 1 AS x");
        expect(request.batch).toHaveBeenNthCalledWith(2, "SET NOEXEC OFF");
        expect(result).toMatchObject({
            compiles: true,
            connection: "default",
            database: "Demo",
        });
        expect(close).toHaveBeenCalledOnce();
    });

    it("returns the server diagnostic instead of throwing on a compile error", async () => {
        const { request, close, validator } = context();
        request.query.mockRejectedValueOnce(
            Object.assign(new Error("Incorrect syntax near 'FORM'."), {
                number: 102,
                lineNumber: 3,
                class: 15,
                state: 1,
            }),
        );

        const result = await validator.validate({
            sql: "SELECT 1\nFORM dbo.T",
        });

        expect(result).toMatchObject({
            compiles: false,
            error: {
                number: 102,
                line: 3,
                severity: 15,
                state: 1,
                message: "Incorrect syntax near 'FORM'.",
            },
        });
        expect(request.batch).toHaveBeenNthCalledWith(2, "SET NOEXEC OFF");
        expect(close).toHaveBeenCalledOnce();
    });

    it("rejects a script that changes the compile setting before connecting", async () => {
        const { acquireIsolated, validator } = context();
        await expect(
            validator.validate({ sql: "SET NOEXEC OFF; DELETE FROM dbo.T" }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
        expect(acquireIsolated).not.toHaveBeenCalled();
    });

    it.each(["SET NOEXEC OFF", "SET PARSEONLY ON"])(
        "rejects %s",
        async (statement) => {
            const { validator } = context();
            await expect(
                validator.validate({ sql: `${statement}\nSELECT 1` }),
            ).rejects.toMatchObject({
                code: "VALIDATION_ERROR",
            });
        },
    );

    it("ignores a compile setting inside a comment or a string", async () => {
        const { validator } = context();
        await expect(
            validator.validate({
                sql: "-- SET NOEXEC OFF\nSELECT 'SET PARSEONLY ON' AS note",
            }),
        ).resolves.toMatchObject({
            compiles: true,
        });
    });

    it("does not report a transport failure as a compile result", async () => {
        const { request, close, validator } = context();
        request.query.mockRejectedValueOnce(
            Object.assign(new Error("socket closed"), { code: "ESOCKET" }),
        );

        await expect(
            validator.validate({ sql: "SELECT 1" }),
        ).rejects.toMatchObject({
            code: "CONNECTION_ERROR",
        });
        expect(request.batch).toHaveBeenNthCalledWith(2, "SET NOEXEC OFF");
        expect(close).toHaveBeenCalledOnce();
    });

    it("does not report a timeout as a compile result", async () => {
        const { request, validator } = context();
        request.query.mockRejectedValueOnce(
            Object.assign(new Error("Timeout"), { code: "ETIMEOUT" }),
        );

        await expect(
            validator.validate({ sql: "SELECT 1", timeoutMs: 1 }),
        ).rejects.toMatchObject({ code: "TIMEOUT" });
    });

    it("cancels a request that never settles and fails with TIMEOUT", async () => {
        vi.useFakeTimers();
        try {
            const { request, close, validator } = context();
            request.query.mockImplementationOnce(
                () => new Promise<never>(() => undefined),
            );
            const pending = expect(
                validator.validate({ sql: "SELECT 1", timeoutMs: 1 }),
            ).rejects.toMatchObject({ code: "TIMEOUT" });
            await vi.runAllTimersAsync();
            await pending;
            expect(request.cancel).toHaveBeenCalledOnce();
            expect(close).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it("strips GO separators like every other execution path", async () => {
        const { request, validator } = context();
        await validator.validate({ sql: "SELECT 1\nGO\nSELECT 2" });
        expect(request.query).toHaveBeenCalledWith("SELECT 1\nSELECT 2");
    });

    it("still closes the pool when SET NOEXEC ON fails", async () => {
        const { request, close, validator } = context();
        request.batch.mockRejectedValueOnce(
            Object.assign(new Error("socket closed"), { code: "ESOCKET" }),
        );

        await expect(
            validator.validate({ sql: "SELECT 1" }),
        ).rejects.toMatchObject({
            code: "CONNECTION_ERROR",
        });
        expect(close).toHaveBeenCalledOnce();
    });

    it("logs a failed NOEXEC reset without hiding the compile result", async () => {
        const { request, close, logger, validator } = context();
        request.batch
            .mockResolvedValueOnce({})
            .mockRejectedValueOnce(
                Object.assign(new Error("socket closed"), { code: "ESOCKET" }),
            );

        await expect(
            validator.validate({ sql: "SELECT 1 AS x" }),
        ).resolves.toMatchObject({ compiles: true });
        expect(logger.warn).toHaveBeenCalledWith(
            "NOEXEC reset failed",
            expect.objectContaining({
                connection: "default",
                database: "Demo",
            }),
        );
        expect(close).toHaveBeenCalledOnce();
    });
});

describe("batch_validate contract", () => {
    it("accepts a batch and an optional compile timeout", () => {
        const parsed = batchValidateSchema.parse({ sql: "SELECT 1" });
        expect(parsed.sql).toBe("SELECT 1");
        expect(parsed.connection).toBeUndefined();
        expect(parsed.timeoutMs).toBeUndefined();
        expect(
            batchValidateSchema.safeParse({ sql: "SELECT 1", timeoutMs: 1000 })
                .success,
        ).toBe(true);
    });

    it("rejects an empty batch and an out-of-range timeout", () => {
        expect(batchValidateSchema.safeParse({ sql: "" }).success).toBe(false);
        expect(
            batchValidateSchema.safeParse({ sql: "SELECT 1", timeoutMs: 0 })
                .success,
        ).toBe(false);
        expect(
            batchValidateSchema.safeParse({
                sql: "SELECT 1",
                timeoutMs: 600001,
            }).success,
        ).toBe(false);
    });
});
