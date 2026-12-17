import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { ResultFormatter } from "../../core/format.js";
import { SqlGuard } from "../../core/guard.js";
import { RowStream, type QueryParams } from "../../core/stream.js";

export interface ExportRequest {
    connection?: string;
    database?: string;
    sql: string;
    params?: QueryParams;
    format: "csv" | "jsonl";
    filePath: string;
    maxRows: number;
    maxBytes: number;
    timeoutMs: number;
    csvBom: boolean;
    signal: AbortSignal;
    onProgress?: (rows: number, bytes: number) => void;
}

export interface ExportResult {
    filePath: string;
    rowCount: number;
    bytes: number;
    columns: string[];
    truncated: boolean;
    elapsedMs: number;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isCancelError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const candidate = error as { code?: unknown; message?: unknown };
    return (
        candidate.code === "ECANCEL" ||
        candidate.code === "ECANCELED" ||
        candidate.message === "Canceled." ||
        candidate.message === "Cancelled."
    );
}

function writeChunk(stream: Writable, chunk: string): Promise<void> {
    return new Promise((resolve, reject) => {
        stream.write(chunk, (error?: Error | null) => {
            if (error) reject(error);
            else resolve();
        });
    });
}

export class ExportService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async exportToFile(input: ExportRequest): Promise<ExportResult> {
        const context = this.context;
        SqlGuard.assertReadOnly(input.sql);
        const exportRoot = path.resolve(context.config.export.directory);
        const resolvedPath = path.resolve(input.filePath);
        if (
            resolvedPath !== exportRoot &&
            !resolvedPath.startsWith(`${exportRoot}${path.sep}`)
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Export path must be inside MSSQL_MCP_EXPORT_DIR.",
            );
        }
        const acquired = await context.registry.acquire(
            input.connection,
            input.database,
        );
        const startedAt = Date.now();
        const file = createWriteStream(input.filePath, {
            flags: "wx",
            encoding: "utf8",
            mode: 0o600,
        });
        // Keep stream errors from becoming uncaught; write callbacks and once() surface them.
        file.on("error", (error) => {
            context.logger.warn("Export file stream error", {
                filePath: input.filePath,
                error: error.message,
            });
        });
        const request = RowStream.createRequest(acquired.pool, input.timeoutMs);
        try {
            RowStream.bindParams(request, input.params);
        } catch (error) {
            file.destroy();
            throw ErrorMapper.mapSqlError(error);
        }

        let columns: string[] = [];
        let rowCount = 0;
        let bytes = 0;
        let fileCreated = false;
        let truncated = false;
        let resultSetCount = 0;
        let multipleResultSets = false;
        let aborted = false;
        let timedOut = false;
        let done = false;
        let failed = false;
        let failure: unknown;
        let resolveDone: (() => void) | undefined;
        const donePromise = new Promise<void>((resolve) => {
            resolveDone = resolve;
        });

        const throwIfFailed = () => {
            if (!failed) return;
            const suppressed =
                (truncated || aborted || timedOut) && isCancelError(failure);
            if (!suppressed) throw failure;
        };

        let readable: Readable | undefined;
        const destroyReadable = (error?: unknown) => {
            const stream = readable;
            if (!stream) return;
            // Destroying a stream with an error only emits an 'error' event, and an
            // 'error' event nobody listens to ends up as an uncaught exception. Two
            // moments have no consumer yet: a stream that already ended has no one
            // left to fail, and between `toReadableStream` and the start of the
            // `for await` the export still opens the file, so the loop has not
            // attached its own listener. A destroyed stream is not failed again
            // either. In all three `destroy()` without the error closes the stream
            // silently; the failure is not lost, it stays in `failed`/`failure` and
            // surfaces through `throwIfFailed` after the row loop.
            try {
                if (
                    error === undefined ||
                    stream.readableEnded ||
                    stream.destroyed ||
                    stream.listenerCount("error") === 0
                ) {
                    stream.destroy();
                    return;
                }
                stream.destroy(
                    error instanceof Error ? error : new Error(String(error)),
                );
            } catch (destroyError) {
                context.logger.debug("Export stream destroy failed", {
                    error:
                        destroyError instanceof Error
                            ? destroyError.message
                            : String(destroyError),
                });
            }
        };

        request.on("recordset", (metadata: unknown) => {
            resultSetCount++;
            if (resultSetCount > 1) {
                multipleResultSets = true;
            }
            if (columns.length === 0) {
                columns = RowStream.columnNames(metadata);
            }
        });
        request.on("done", () => {
            if (!done) {
                done = true;
                resolveDone?.();
            }
        });
        request.on("error", (error: unknown) => {
            // Recorded, never treated as completion: the failure surfaces through
            // the row loop or through `throwIfFailed`, and both paths delete the
            // partial file.
            if (!failed) {
                failed = true;
                failure = error;
            }
            if (!done) {
                done = true;
                resolveDone?.();
            }
            destroyReadable(error);
        });

        const onAbort = () => {
            aborted = true;
            try {
                request.cancel();
            } catch {
                // Ignore cancellation races.
            }
            try {
                file.destroy(new Error("Export cancelled."));
            } catch {
                // The file may not be open yet.
            }
            destroyReadable(new Error("Export cancelled."));
        };

        const timer = setTimeout(() => {
            timedOut = true;
            try {
                request.cancel();
            } catch {
                // Ignore cancellation races.
            }
            try {
                file.destroy(new Error("Export timed out."));
            } catch {
                // The file may not be open yet.
            }
            destroyReadable(new Error("Export timed out."));
        }, input.timeoutMs);

        const rowStream = request.toReadableStream({ highWaterMark: 128 });
        readable = rowStream;
        input.signal.addEventListener("abort", onAbort, { once: true });
        const queryPromise = request.query(input.sql);
        const querySettled = queryPromise.then(
            () => undefined,
            () => undefined,
        );
        queryPromise.catch((error: unknown) => {
            // The rejection can arrive before the row loop attaches its listener,
            // and `destroyReadable` then closes the stream silently; without
            // recording it here `throwIfFailed` would not see the failure and the
            // job would report success with zero rows.
            if (!failed) {
                failed = true;
                failure = error;
            }
            destroyReadable(error);
        });

        if (input.signal.aborted) {
            aborted = true;
            try {
                request.cancel();
            } catch {
                // Ignore cancellation races.
            }
            destroyReadable(new Error("Export cancelled."));
        }

        let headerWritten = false;
        try {
            await once(file, "open");
            fileCreated = true;

            if (input.format === "csv" && input.csvBom) {
                await writeChunk(file, "\ufeff");
                bytes += 3;
            }

            try {
                for await (const rawRow of rowStream) {
                    if (aborted || timedOut) break;
                    if (multipleResultSets) {
                        throw new AppError(
                            "VALIDATION_ERROR",
                            "export_start supports a single result set. Use query_run for multi-statement scripts.",
                        );
                    }
                    if (rowCount >= input.maxRows) {
                        truncated = true;
                        try {
                            request.cancel();
                        } catch {
                            // Ignore cancellation races.
                        }
                        break;
                    }

                    const row = ResultFormatter.jsonSafe(rawRow, {
                        bufferMode: "base64",
                    }) as Record<string, unknown>;
                    if (columns.length === 0) columns = Object.keys(row);

                    if (input.format === "csv" && !headerWritten) {
                        await writeChunk(
                            file,
                            ResultFormatter.csvHeader(columns),
                        );
                        headerWritten = true;
                    }

                    const chunk =
                        input.format === "csv"
                            ? ResultFormatter.csvRow(columns, row)
                            : JSON.stringify(row) + "\n";
                    const chunkBytes = Buffer.byteLength(chunk, "utf8");
                    if (bytes + chunkBytes > input.maxBytes) {
                        truncated = true;
                        try {
                            request.cancel();
                        } catch {
                            // Ignore cancellation races.
                        }
                        break;
                    }

                    await writeChunk(file, chunk);
                    bytes += chunkBytes;
                    rowCount++;
                    input.onProgress?.(rowCount, bytes);
                }
            } catch (error) {
                const suppressed =
                    (truncated || aborted || timedOut) && isCancelError(error);
                if (!suppressed) {
                    // A destroyed stream makes the iterator reject with its own
                    // artifact while the driver failure is already recorded: the
                    // real failure must win.
                    throwIfFailed();
                    throw error;
                }
            }

            // A recorded driver failure outranks a stream that ended on its own:
            // the rows captured so far are not a finished export.
            throwIfFailed();

            if (multipleResultSets) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "export_start supports a single result set. Use query_run for multi-statement scripts.",
                );
            }

            if (truncated || aborted || timedOut) {
                try {
                    request.cancel();
                } catch {
                    // Ignore cancellation races.
                }
                destroyReadable();
            }

            await Promise.race([donePromise, delay(3000)]);

            // A stream ending is not proof that the driver released the request.
            // Do not report a complete export while the request is still active.
            const settled = await Promise.race([
                querySettled.then(() => true),
                delay(2000).then(() => false),
            ]);
            if (!settled) {
                if (!aborted) timedOut = true;
                try {
                    request.cancel();
                } catch {
                    // Ignore cancellation races.
                }
                destroyReadable(new Error("Export request did not settle."));
                context.logger.warn(
                    "Export request did not settle after cancellation",
                    {
                        filePath: input.filePath,
                        timeoutMs: input.timeoutMs,
                    },
                );
            }

            // A failure can also arrive after the stream ended, while waiting for
            // the request to settle: it must not be reported as a finished file.
            throwIfFailed();

            if (
                input.format === "csv" &&
                !headerWritten &&
                columns.length > 0
            ) {
                await writeChunk(file, ResultFormatter.csvHeader(columns));
            }

            file.end();
            await once(file, "finish");

            // A failure can still arrive while the file is being flushed, after the
            // last check: it must not be reported as a finished export either.
            throwIfFailed();

            if (aborted) {
                throw new AppError("CANCELLED", "Export was cancelled.");
            }
            if (timedOut) {
                throw new AppError("TIMEOUT", "Export exceeded its timeout.", {
                    hint: "Reduce the query scope or increase MSSQL_MCP_EXPORT_TIMEOUT_MS.",
                });
            }

            const fileStats = await stat(input.filePath);
            return {
                filePath: input.filePath,
                rowCount,
                bytes: fileStats.size,
                columns,
                truncated,
                elapsedMs: Date.now() - startedAt,
            };
        } catch (error) {
            try {
                request.cancel();
            } catch {
                // Ignore cancellation races.
            }
            destroyReadable();
            try {
                file.destroy();
                if (!file.closed) {
                    await once(file, "close");
                }
            } catch (cleanupError) {
                context.logger.warn("Export file close failed", {
                    filePath: input.filePath,
                    error:
                        cleanupError instanceof Error
                            ? cleanupError.message
                            : String(cleanupError),
                });
            }
            if (fileCreated) {
                try {
                    await unlink(input.filePath);
                } catch (cleanupError) {
                    context.logger.warn("Export partial file cleanup failed", {
                        filePath: input.filePath,
                        error:
                            cleanupError instanceof Error
                                ? cleanupError.message
                                : String(cleanupError),
                    });
                }
            }
            if (aborted)
                throw new AppError("CANCELLED", "Export was cancelled.");
            if (timedOut) {
                throw new AppError("TIMEOUT", "Export exceeded its timeout.", {
                    hint: "Reduce the query scope or increase MSSQL_MCP_EXPORT_TIMEOUT_MS.",
                });
            }
            throw ErrorMapper.mapSqlError(error);
        } finally {
            clearTimeout(timer);
            input.signal.removeEventListener("abort", onAbort);
        }
    }
}
