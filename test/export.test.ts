import { EventEmitter } from "node:events";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../src/core/context";
import type { ServiceDependencies } from "../src/core/dependencies";
import { RowStream, type SqlDriver } from "../src/core/stream";
import { ExportJobManager } from "../src/features/export/jobs";
import {
    ExportService,
    type ExportRequest,
} from "../src/features/export/service";

type FakeRequest = EventEmitter & {
    cancel: ReturnType<typeof vi.fn>;
    input: ReturnType<typeof vi.fn>;
    toReadableStream: () => PassThrough;
};

interface ProcessFailures {
    uncaught: unknown[];
    unhandled: unknown[];
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function fakeRequest(
    stream: PassThrough,
    query: () => Promise<void>,
): FakeRequest {
    const request = Object.assign(new EventEmitter(), {
        query,
        cancel: vi.fn(),
        input: vi.fn(),
    }) as FakeRequest;
    request.toReadableStream = () => {
        request.on("row", (row: unknown) => stream.push(row));
        request.on("done", () => stream.push(null));
        return stream;
    };
    return request;
}

function attachDriver(pool: object, request: FakeRequest): void {
    // `createRequest` builds the request with `new driver.Request(source, options)`,
    // so the fake must be constructible; returning the object makes `new` yield it.
    class FakeDriverRequest {
        constructor() {
            return request;
        }
    }
    RowStream.attachDriver(pool, {
        Request: FakeDriverRequest as unknown as SqlDriver["Request"],
        Transaction: class {} as unknown as SqlDriver["Transaction"],
    });
}

function makeLogger() {
    return {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    };
}

type JobLogger = ReturnType<typeof makeLogger>;

function makeContext(dir: string, pool: object): AppContext {
    return {
        config: {
            export: { directory: dir, retentionHours: 1, csvBom: false },
            limits: { maxConcurrentExports: 2 },
        },
        registry: {
            acquire: vi.fn(async () => {
                return { alias: "default", database: "Demo", pool };
            }),
            getSpec: () => ({ alias: "default", database: "Demo" }),
        },
        logger: makeLogger(),
    } as unknown as AppContext;
}

function makeService(dir: string, pool: object) {
    const context = makeContext(dir, pool);
    const deps: ServiceDependencies = {
        reader: undefined as unknown as ServiceDependencies["reader"],
    };
    return { context, service: new ExportService(context, deps) };
}

function makeManager(dir: string, pool: object) {
    const context = makeContext(dir, pool);
    const deps: ServiceDependencies = {
        reader: undefined as unknown as ServiceDependencies["reader"],
    };
    const manager = new ExportJobManager(
        context,
        new ExportService(context, deps),
    );
    return { context, manager };
}

function makeJobContext(
    dir: string,
    logger: JobLogger,
    options: { limits?: unknown; exportConfig?: unknown } = {},
): AppContext {
    return {
        config: {
            export: options.exportConfig ?? {
                directory: dir,
                retentionHours: 1,
                csvBom: false,
            },
            limits: options.limits ?? { maxConcurrentExports: 2 },
        },
        registry: {
            getSpec: () => ({ alias: "default", database: "Demo" }),
        },
        logger,
    } as unknown as AppContext;
}

/**
 * Polls the job view until it leaves the queued/running/cancelling states.
 */
async function waitForTerminal(manager: ExportJobManager, jobId: string) {
    for (let attempt = 0; attempt < 200; attempt++) {
        const view = manager.get(jobId);
        if (
            view.state !== "queued" &&
            view.state !== "running" &&
            view.state !== "cancelling"
        ) {
            return view;
        }
        await delay(5);
    }
    return manager.get(jobId);
}

async function waitFor(check: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 200 && !check(); attempt++) {
        await delay(5);
    }
}

function guardProcess() {
    const failures: ProcessFailures = { uncaught: [], unhandled: [] };
    const onUncaught = (error: unknown) => {
        failures.uncaught.push(error);
    };
    const onUnhandled = (reason: unknown) => {
        failures.unhandled.push(reason);
    };
    process.on("uncaughtException", onUncaught);
    process.on("unhandledRejection", onUnhandled);
    const restore = () => {
        process.off("uncaughtException", onUncaught);
        process.off("unhandledRejection", onUnhandled);
    };
    return { failures, restore };
}

function exportRequest(
    filePath: string,
    overrides: Partial<ExportRequest> = {},
): ExportRequest {
    return {
        sql: "SELECT 1 AS a",
        format: "jsonl",
        filePath,
        maxRows: 10,
        maxBytes: 4096,
        timeoutMs: 5000,
        csvBom: false,
        signal: new AbortController().signal,
        ...overrides,
    };
}

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(path.join(tmpdir(), "mcp-export-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 20,
        });
    }
}

describe("ExportService cancellation", () => {
    it("rejects CANCELLED and leaves the job cancelled when cancelled mid-stream", async () => {
        await withTempDir(async (dir) => {
            const guard = guardProcess();
            const stream = new PassThrough({ objectMode: true });
            const request = fakeRequest(
                stream,
                () => new Promise<void>(() => {}),
            );
            const pool = {};
            attachDriver(pool, request);
            const { manager } = makeManager(dir, pool);
            let rowTimer: ReturnType<typeof setTimeout> | undefined;
            let cancelTimer: ReturnType<typeof setTimeout> | undefined;
            try {
                const job = await manager.start(
                    {
                        sql: "SELECT 1 AS a",
                        format: "jsonl",
                        maxRows: 10,
                        maxBytes: 4096,
                        timeoutMs: 5000,
                    },
                    0,
                );
                rowTimer = setTimeout(() => {
                    request.emit("recordset", { a: { name: "a" } });
                    request.emit("row", { a: 1 });
                }, 5);
                const cancel = () => manager.cancel(job.jobId);
                cancelTimer = setTimeout(cancel, 15);
                const view = await waitForTerminal(manager, job.jobId);
                expect(view.state).toBe("cancelled");
                expect(view.cancelRequested).toBe(true);
                expect(request.cancel).toHaveBeenCalled();
                expect(stream.destroyed).toBe(true);
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
            } finally {
                if (rowTimer) clearTimeout(rowTimer);
                if (cancelTimer) clearTimeout(cancelTimer);
                guard.restore();
            }
        });
    });

    it("does not raise uncaughtException when aborted before the row loop listens", async () => {
        await withTempDir(async (dir) => {
            const stream = new PassThrough({ objectMode: true });
            const controller = new AbortController();
            const request = fakeRequest(stream, async () => {
                // `query` runs synchronously after the readable exists and
                // before the `for await` attaches its error listener.
                controller.abort();
            });
            const pool = {};
            attachDriver(pool, request);
            const { service } = makeService(dir, pool);
            const filePath = path.join(dir, "out.jsonl");
            const guard = guardProcess();
            try {
                const promise = service.exportToFile(
                    exportRequest(filePath, { signal: controller.signal }),
                );
                await expect(promise).rejects.toMatchObject({
                    code: "CANCELLED",
                });
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
                expect(request.cancel).toHaveBeenCalled();
                expect(stream.destroyed).toBe(true);
            } finally {
                guard.restore();
            }
        });
    });

    it("rejects TIMEOUT without uncaughtException when the timeout fires", async () => {
        await withTempDir(async (dir) => {
            const stream = new PassThrough({ objectMode: true });
            const request = fakeRequest(
                stream,
                () => new Promise<void>(() => {}),
            );
            const pool = {};
            attachDriver(pool, request);
            const { service } = makeService(dir, pool);
            const filePath = path.join(dir, "out.jsonl");
            const guard = guardProcess();
            try {
                const promise = service.exportToFile(
                    exportRequest(filePath, { timeoutMs: 10 }),
                );
                await expect(promise).rejects.toMatchObject({
                    code: "TIMEOUT",
                });
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
                expect(request.cancel).toHaveBeenCalled();
                expect(stream.destroyed).toBe(true);
            } finally {
                guard.restore();
            }
        });
    });
});

describe("ExportService request failures", () => {
    it("rejects and deletes the partial file when the request errors without done", async () => {
        await withTempDir(async (dir) => {
            const stream = new PassThrough({ objectMode: true });
            let request!: FakeRequest;
            let errored = false;
            request = fakeRequest(stream, async () => {
                request.emit("recordset", { a: { name: "a" } });
                request.emit("row", { a: 1 });
            });
            const pool = {};
            attachDriver(pool, request);
            const { service } = makeService(dir, pool);
            const filePath = path.join(dir, "out.jsonl");
            const guard = guardProcess();
            try {
                const promise = service.exportToFile(
                    exportRequest(filePath, {
                        onProgress: () => {
                            if (errored) return;
                            errored = true;
                            request.emit("error", new Error("boom"));
                        },
                    }),
                );
                await expect(promise).rejects.toMatchObject({
                    code: "QUERY_ERROR",
                    message: "boom",
                });
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
                expect(stream.destroyed).toBe(true);
                await expect(stat(filePath)).rejects.toMatchObject({
                    code: "ENOENT",
                });
            } finally {
                guard.restore();
            }
        });
    });
});

describe("ExportJobManager task guards", () => {
    it("marks the job failed when exportToFile rejects", async () => {
        await withTempDir(async (dir) => {
            const logger = makeLogger();
            const context = makeJobContext(dir, logger);
            const exportToFile = vi.fn(async () => {
                throw new Error("export failed");
            });
            const service = { exportToFile } as unknown as ExportService;
            const manager = new ExportJobManager(context, service);
            const guard = guardProcess();
            try {
                const job = await manager.start(
                    {
                        sql: "SELECT 1",
                        format: "jsonl",
                        maxRows: 10,
                        maxBytes: 4096,
                        timeoutMs: 5000,
                    },
                    0,
                );
                const view = await waitForTerminal(manager, job.jobId);
                expect(view.state).toBe("failed");
                expect(view.error).toBe("export failed");
                expect(view.errorCode).toBe("QUERY_ERROR");
                expect(logger.error).not.toHaveBeenCalled();
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
            } finally {
                guard.restore();
            }
        });
    });

    it("marks the job failed when the run task itself rejects", async () => {
        await withTempDir(async (dir) => {
            const logger = makeLogger();
            const limits = {
                get maxConcurrentExports(): number {
                    throw new Error("limits unavailable");
                },
            };
            const context = makeJobContext(dir, logger, { limits });
            const exportToFile = vi.fn();
            const service = { exportToFile } as unknown as ExportService;
            const manager = new ExportJobManager(context, service);
            const guard = guardProcess();
            try {
                const job = await manager.start(
                    {
                        sql: "SELECT 1",
                        format: "jsonl",
                        maxRows: 10,
                        maxBytes: 4096,
                        timeoutMs: 5000,
                    },
                    0,
                );
                const view = await waitForTerminal(manager, job.jobId);
                expect(view.state).toBe("failed");
                expect(view.error).toBe("limits unavailable");
                expect(view.errorCode).toBe("QUERY_ERROR");
                expect(exportToFile).not.toHaveBeenCalled();
                expect(logger.error).toHaveBeenCalledWith(
                    "Export job task failed",
                    {
                        jobId: job.jobId,
                        code: "QUERY_ERROR",
                        message: "limits unavailable",
                    },
                );
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
            } finally {
                guard.restore();
            }
        });
    });

    it("logs a warning when cleanup rejects after the job finishes", async () => {
        await withTempDir(async (dir) => {
            const logger = makeLogger();
            const exportConfig = {
                directory: dir,
                get retentionHours(): number {
                    throw new Error("retention unavailable");
                },
                csvBom: false,
            };
            const context = makeJobContext(dir, logger, { exportConfig });
            const exportToFile = vi.fn(async () => {
                return {
                    filePath: path.join(dir, "out.jsonl"),
                    rowCount: 1,
                    bytes: 8,
                    columns: ["a"],
                    truncated: false,
                    elapsedMs: 1,
                };
            });
            const service = { exportToFile } as unknown as ExportService;
            const manager = new ExportJobManager(context, service);
            const guard = guardProcess();
            try {
                const job = await manager.start(
                    {
                        sql: "SELECT 1",
                        format: "jsonl",
                        maxRows: 10,
                        maxBytes: 4096,
                        timeoutMs: 5000,
                    },
                    0,
                );
                const view = await waitForTerminal(manager, job.jobId);
                expect(view.state).toBe("completed");
                const warned = () => {
                    return logger.warn.mock.calls.some((call) => {
                        return call[0] === "Export cleanup failed";
                    });
                };
                await waitFor(warned);
                expect(logger.warn).toHaveBeenCalledWith(
                    "Export cleanup failed",
                    {
                        code: "QUERY_ERROR",
                        message: "retention unavailable",
                    },
                );
                await delay(20);
                expect(guard.failures.uncaught).toEqual([]);
                expect(guard.failures.unhandled).toEqual([]);
            } finally {
                guard.restore();
            }
        });
    });
});
