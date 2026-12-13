import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { Writable } from "node:stream";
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
        let resolveDone: (() => void) | undefined;
        const donePromise = new Promise<void>((resolve) => {
            resolveDone = resolve;
        });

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
        request.on("error", () => {
            if (!done) {
                done = true;
                resolveDone?.();
            }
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
            readable.destroy(new Error("Export cancelled."));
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
            readable.destroy(new Error("Export timed out."));
        }, input.timeoutMs);

        const readable = request.toReadableStream({ highWaterMark: 128 });
        input.signal.addEventListener("abort", onAbort, { once: true });
        const queryPromise = request.query(input.sql);
        const querySettled = queryPromise.then(
            () => undefined,
            () => undefined,
        );
        queryPromise.catch((error: unknown) => {
            readable.destroy(
                error instanceof Error ? error : new Error(String(error)),
            );
        });

        if (input.signal.aborted) {
            aborted = true;
            try {
                request.cancel();
            } catch {
                // Ignore cancellation races.
            }
            readable.destroy(new Error("Export cancelled."));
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
                for await (const rawRow of readable) {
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
                if (!(
                    (truncated || aborted || timedOut) &&
                    isCancelError(error)
                )) {
                    throw error;
                }
            }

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
                readable.destroy();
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
                readable.destroy(new Error("Export request did not settle."));
                context.logger.warn(
                    "Export request did not settle after cancellation",
                    {
                        filePath: input.filePath,
                        timeoutMs: input.timeoutMs,
                    },
                );
            }

            if (
                input.format === "csv" &&
                !headerWritten &&
                columns.length > 0
            ) {
                await writeChunk(file, ResultFormatter.csvHeader(columns));
            }

            file.end();
            await once(file, "finish");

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
            try {
                readable.destroy();
            } catch {
                // Ignore stream close errors.
            }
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
