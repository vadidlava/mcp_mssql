import sql from "mssql";
import type { Readable } from "node:stream";
import { AppError, ErrorMapper } from "./errors.js";
import { ResultFormatter } from "./format.js";
import type { Logger } from "./logger.js";

export type QueryParams = Record<string, string | number | boolean | null>;

export interface RequestOptions {
    maxRows: number;
    timeoutMs: number;
    maxCellChars?: number;
    maxMemoryBytes?: number;
    cancelOnLimit?: boolean;
    /** Internal/test override; defaults to timeoutMs + 3s, never less than 5s. */
    deadlineMs?: number;
    /** Internal/test override for waiting on query settlement; defaults to 2s. */
    cleanupMs?: number;
    logger?: Pick<Logger, "warn" | "debug">;
}

export interface ResultSetSummary {
    columns: string[];
    rows: Record<string, unknown>[];
}

export interface QuerySummary {
    rows: Record<string, unknown>[];
    columns: string[];
    resultSets: ResultSetSummary[];
    rowsAffected: number;
    truncated: boolean;
    cellsTruncated: number;
    messages: string[];
    elapsedMs: number;
    /**
     * Column names whose values the driver delivered merged into a single array,
     * which is what it does when one result set repeats a name exactly:
     * `SELECT 1 AS a, 2 AS a` arrives as `{ a: [1, 2] }`. Exact names,
     * deduplicated, accumulated across sets in first-seen order. Names that
     * differ only in case keep their own keys and are not listed, because no
     * value is lost. Absent when no value arrived merged.
     */
    duplicateColumns?: string[];
}

export type RequestSource = sql.ConnectionPool | sql.Transaction;

export interface SqlDriver {
    Request: new (
        source: RequestSource,
        options?: { requestTimeout?: number },
    ) => sql.Request;
    Transaction: new (pool: sql.ConnectionPool) => sql.Transaction;
}

/**
 * Drives one T-SQL batch over the streaming API and aggregates rows, result
 * sets, messages and truncation.
 *
 * The driver registry is a WeakMap keyed by pool/transaction: the top-level
 * `sql.Request` always selects tedious, which breaks msnodesqlv8 pools, so the
 * request constructor must travel with the connection that created it.
 */
export class RowStream {
    static #drivers = new WeakMap<object, SqlDriver>();

    static primaryResult(summary: QuerySummary) {
        const resultSets =
            summary.resultSets.length > 1 ? summary.resultSets : undefined;
        return {
            columns: resultSets?.[0]?.columns ?? summary.columns,
            rows: resultSets?.[0]?.rows ?? summary.rows,
            ...(resultSets
                ? {
                      resultSets,
                      resultSetCount: resultSets.length,
                      multipleResultSets: true,
                      note: "Multiple result sets; read resultSets for every block.",
                  }
                : {}),
        };
    }

    static attachDriver(target: object, driver: SqlDriver): void {
        RowStream.#drivers.set(target, driver);
    }

    static inheritDriver(source: object, target: object): void {
        const driver = RowStream.#drivers.get(source);
        if (driver) RowStream.#drivers.set(target, driver);
    }

    static createTransaction(pool: sql.ConnectionPool): sql.Transaction {
        const driver = RowStream.#drivers.get(pool);
        return driver
            ? new driver.Transaction(pool)
            : new sql.Transaction(pool);
    }

    static createRequest(
        source: RequestSource,
        timeoutMs: number,
    ): sql.Request {
        // Use the driver attached to the pool/transaction. The top-level sql.Request
        // always selects tedious, which breaks msnodesqlv8 pools.
        const driver = RowStream.#drivers.get(source);
        if (driver)
            return new driver.Request(source, { requestTimeout: timeoutMs });
        const RequestCtor = sql.Request as unknown as new (
            source: RequestSource,
            options?: { requestTimeout?: number },
        ) => sql.Request;
        return new RequestCtor(source, { requestTimeout: timeoutMs });
    }

    static columnNames(metadata: unknown): string[] {
        if (Array.isArray(metadata)) {
            return metadata
                .map((column) =>
                    String((column as { name?: unknown }).name ?? ""),
                )
                .filter(Boolean);
        }
        if (metadata && typeof metadata === "object") {
            return Object.keys(metadata as Record<string, unknown>);
        }
        return [];
    }

    /**
     * Column names whose raw row value is an `Array`, which is the measured
     * trace of a lost column: the driver's row builder merges columns that share
     * the same name exactly into one array (`node_modules/mssql/lib/tedious/request.js:694-710`),
     * while its recordset metadata is already keyed by name and keeps one entry
     * per name (`:122-161`), so the metadata cannot report the loss. The driver's
     * single marker key, `___return___`, is not a column and is skipped; a column
     * whose name merely starts with `___` is a legitimate user column and is
     * reported. An array row (the driver's `arrayRowMode`, which this server never
     * enables) yields nothing.
     *
     * Measured limit of the ODBC driver (`node_modules/mssql/lib/msnodesqlv8/request.js:818-827`):
     * it merges only when the previous value is not null (`exi != null`), so a
     * repeated name whose first value is `NULL` is overwritten with no array and
     * that loss is not reported. The TDS driver keeps it as `[null, value]`
     * (`node_modules/mssql/lib/tedious/request.js:700-706`).
     */
    static mergedColumnNames(row: unknown): string[] {
        if (!row || typeof row !== "object" || Array.isArray(row)) return [];
        const merged: string[] = [];
        for (const [name, value] of Object.entries(
            row as Record<string, unknown>,
        )) {
            if (name === "___return___") continue;
            if (Array.isArray(value)) merged.push(name);
        }
        return merged;
    }

    static bindParams(request: sql.Request, params?: QueryParams): void {
        if (!params) return;
        for (const [rawName, value] of Object.entries(params)) {
            const name = rawName.replace(/^@/, "");
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    `Invalid parameter name "${rawName}".`,
                    {
                        hint: "Use letters, numbers and underscores, for example p1 or customerId.",
                    },
                );
            }
            if (value === null) {
                request.input(name, sql.NVarChar, null);
            } else if (
                typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean"
            ) {
                request.input(name, value);
            } else {
                throw new AppError(
                    "VALIDATION_ERROR",
                    `Parameter "${rawName}" must be a string, number, boolean or null.`,
                );
            }
        }
    }

    static async collectRows(
        source: RequestSource,
        sqlText: string,
        params: QueryParams | undefined,
        options: RequestOptions,
    ): Promise<QuerySummary> {
        const request = RowStream.createRequest(source, options.timeoutMs);
        RowStream.bindParams(request, params);
        return RowStream.collectRowsFromRequest(request, sqlText, options);
    }

    /**
     * Runs a T-SQL batch through the driver's real batch command (`execSqlBatch`),
     * not `sp_executesql`: that is what lets a `CREATE VIEW`/`CREATE PROCEDURE`
     * open its own batch. It binds no parameters, so callers with parameters must
     * use `collectRows`.
     */
    static async collectBatch(
        source: RequestSource,
        sqlText: string,
        options: RequestOptions,
    ): Promise<QuerySummary> {
        const request = RowStream.createRequest(source, options.timeoutMs);
        return RowStream.consume(
            request,
            () => request.batch(sqlText),
            options,
        );
    }

    /**
     * Collects rows from an existing request. Public because tests simulate
     * driver errors without a SQL Server connection.
     */
    static async collectRowsFromRequest(
        request: sql.Request,
        sqlText: string,
        options: RequestOptions,
    ): Promise<QuerySummary> {
        return RowStream.consume(
            request,
            () => request.query(sqlText),
            options,
        );
    }

    /**
     * Shared driver loop: rows, result sets, messages, row ceiling, memory
     * ceiling, hard deadline and cleanup. `run` starts the request (`query` for a
     * batch, `batch` for a script segment) after every listener is attached.
     */
    private static async consume(
        request: sql.Request,
        run: () => Promise<unknown>,
        options: RequestOptions,
    ): Promise<QuerySummary> {
        const startedAt = Date.now();
        const rows: Record<string, unknown>[] = [];
        const columns: string[] = [];
        const resultSets: ResultSetSummary[] = [];
        const rowSetIndex = new WeakMap<object, number>();
        let currentResultSet: ResultSetSummary | undefined;
        let currentResultSetIndex: number | undefined;
        const messages: string[] = [];
        const duplicateColumns: string[] = [];
        const listedDuplicates = new Set<string>();
        let columnsCaptured = false;
        let rowsAffected = 0;
        let truncated = false;
        let cellsTruncated = 0;
        let memoryBytes = 0;
        let timedOut = false;
        let loopFinished = false;
        let deadline: NodeJS.Timeout | undefined;
        let readable: Readable | undefined;

        request.on("recordset", (metadata: unknown) => {
            const names = RowStream.columnNames(metadata);
            currentResultSet = { columns: names, rows: [] };
            currentResultSetIndex = resultSets.length;
            resultSets.push(currentResultSet);
            if (!columnsCaptured) {
                columns.push(...names);
                columnsCaptured = true;
            }
        });
        request.on("row", (row: unknown) => {
            // mssql emits row events before the async iterator consumes them. Mark
            // each raw row at event time so it stays associated with the correct set.
            if (
                row &&
                typeof row === "object" &&
                currentResultSetIndex !== undefined
            ) {
                rowSetIndex.set(row, currentResultSetIndex);
            }
            // The metadata cannot report a lost column (the driver already keyed it
            // by name); the merged array in the raw row is the only trace. Exact
            // names, listed once, in first-seen order.
            for (const name of RowStream.mergedColumnNames(row)) {
                if (listedDuplicates.has(name)) continue;
                listedDuplicates.add(name);
                duplicateColumns.push(name);
            }
        });
        request.on("rowsaffected", (count: number) => {
            if (typeof count === "number" && Number.isFinite(count)) {
                rowsAffected += count;
            }
        });
        request.on("info", (info: { message?: string }) => {
            if (info.message && messages.length < 20) {
                messages.push(String(info.message).slice(0, 2000));
            }
        });
        request.on(
            "errorMessage",
            (info: { class?: number; message?: string }) => {
                // Do not destroy the stream here: SQL Server emits errorMessage for
                // errors handled inside TRY/CATCH. The fatal `error` event and the hard
                // deadline handle real failures.
                if (info.message && messages.length < 20) {
                    messages.push(String(info.message).slice(0, 2000));
                }
            },
        );
        request.on("error", (error: unknown) => {
            RowStream.destroyStream(
                readable,
                RowStream.asError(error),
                options.logger,
            );
        });

        readable = request.toReadableStream({ highWaterMark: 64 });
        const queryPromise = run();
        const querySettled = queryPromise.then(
            () => undefined,
            () => undefined,
        );
        queryPromise.catch((error: unknown) => {
            RowStream.destroyStream(
                readable,
                RowStream.asError(error),
                options.logger,
            );
        });

        const deadlineMs =
            options.deadlineMs ?? Math.max(options.timeoutMs + 3000, 5000);
        const cleanupMs = options.cleanupMs ?? 2000;
        const timeoutError = new AppError(
            "TIMEOUT",
            `Query exceeded ${deadlineMs} ms.`,
        );
        let failure: AppError | undefined;
        deadline = setTimeout(() => {
            if (loopFinished) return;
            timedOut = true;
            try {
                request.cancel();
            } catch (cancelError) {
                options.logger?.debug("SQL request cancellation failed", {
                    error:
                        cancelError instanceof Error
                            ? cancelError.message
                            : String(cancelError),
                });
            }
            RowStream.destroyStream(readable, timeoutError, options.logger);
        }, deadlineMs);

        try {
            for await (const rawRow of readable) {
                if (rows.length < options.maxRows) {
                    const normalized = ResultFormatter.normalizeRow(
                        rawRow as Record<string, unknown>,
                        options.maxCellChars,
                    );
                    const rowBytes = Buffer.byteLength(
                        JSON.stringify(normalized.row),
                        "utf8",
                    );
                    if (
                        options.maxMemoryBytes !== undefined &&
                        memoryBytes + rowBytes > options.maxMemoryBytes
                    ) {
                        truncated = true;
                        if (options.cancelOnLimit !== false) {
                            try {
                                request.cancel();
                            } catch (cancelError) {
                                options.logger?.debug(
                                    "SQL request cancellation failed",
                                    {
                                        error:
                                            cancelError instanceof Error
                                                ? cancelError.message
                                                : String(cancelError),
                                    },
                                );
                            }
                            break;
                        }
                        continue;
                    }
                    memoryBytes += rowBytes;
                    rows.push(normalized.row);
                    const setIndex =
                        rawRow && typeof rawRow === "object"
                            ? rowSetIndex.get(rawRow)
                            : undefined;
                    (setIndex === undefined
                        ? currentResultSet
                        : resultSets[setIndex]
                    )?.rows.push(normalized.row);
                    cellsTruncated += normalized.truncatedCells;
                } else {
                    truncated = true;
                    if (options.cancelOnLimit !== false) {
                        try {
                            request.cancel();
                        } catch (cancelError) {
                            options.logger?.debug(
                                "SQL request cancellation failed",
                                {
                                    error:
                                        cancelError instanceof Error
                                            ? cancelError.message
                                            : String(cancelError),
                                },
                            );
                        }
                        break;
                    }
                }
            }
            loopFinished = true;
        } catch (error) {
            if (timedOut) {
                failure = timeoutError;
            } else if (!(
                truncated &&
                (RowStream.isCancelError(error) ||
                    ErrorMapper.isAbortError(error))
            )) {
                failure = ErrorMapper.mapSqlError(error);
            }
        } finally {
            if (deadline) clearTimeout(deadline);
            if (timedOut) {
                try {
                    request.cancel();
                } catch (cancelError) {
                    options.logger?.debug("SQL request cancellation failed", {
                        error:
                            cancelError instanceof Error
                                ? cancelError.message
                                : String(cancelError),
                    });
                }
                RowStream.destroyStream(readable, timeoutError, options.logger);
            }

            // A request is not necessarily released when its stream emits an error.
            // Wait for the query promise before returning; otherwise a transaction
            // rollback sees "There is a request in progress" and pool.close() hangs.
            const settled = await Promise.race([
                querySettled.then(() => true),
                RowStream.delay(cleanupMs).then(() => false),
            ]);
            if (!settled) {
                timedOut = true;
                try {
                    request.cancel();
                } catch (cancelError) {
                    options.logger?.debug("SQL request cancellation failed", {
                        error:
                            cancelError instanceof Error
                                ? cancelError.message
                                : String(cancelError),
                    });
                }
                RowStream.destroyStream(readable, timeoutError, options.logger);
                options.logger?.warn(
                    "SQL request did not settle after cancellation",
                    {
                        cleanupMs,
                        timeoutMs: options.timeoutMs,
                    },
                );
            }
            // Never let a cleanup timeout replace the real SQL error.
            if (timedOut && failure === undefined) failure = timeoutError;
        }

        if (failure) throw failure;

        if (resultSets.length === 0) {
            resultSets.push({ columns: [...columns], rows: [...rows] });
        }

        const summary: QuerySummary = {
            rows,
            columns,
            resultSets,
            rowsAffected,
            truncated,
            cellsTruncated,
            messages,
            elapsedMs: Date.now() - startedAt,
        };
        if (duplicateColumns.length > 0)
            summary.duplicateColumns = duplicateColumns;
        return summary;
    }

    private static delay(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private static isCancelError(error: unknown): boolean {
        if (!error || typeof error !== "object") return false;
        const candidate = error as { code?: unknown; message?: unknown };
        return (
            candidate.code === "ECANCEL" ||
            candidate.code === "ECANCELED" ||
            candidate.message === "Canceled." ||
            candidate.message === "Cancelled."
        );
    }

    private static asError(value: unknown): Error {
        return value instanceof Error ? value : new Error(String(value));
    }

    private static destroyStream(
        stream: Readable | undefined,
        error: Error,
        logger?: Pick<Logger, "debug">,
    ): void {
        try {
            stream?.destroy(error);
        } catch (destroyError) {
            logger?.debug("SQL stream destroy failed", {
                error:
                    destroyError instanceof Error
                        ? destroyError.message
                        : String(destroyError),
            });
        }
    }
}
