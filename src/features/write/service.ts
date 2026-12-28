import sql from "mssql";
import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import {
    SqlGuard,
    type ClassifyOptions,
    type SqlClassification,
} from "../../core/guard.js";
import { Limits } from "../../core/limits.js";
import { SqlText } from "../../core/sql.js";
import {
    RowStream,
    type QuerySummary,
    type RequestOptions,
    type ResultSetSummary,
} from "../../core/stream.js";
import {
    TransactionRunner,
    type TransactionState,
} from "../../core/transactions.js";
import type { ExecuteSqlInput } from "./contracts.js";

/** Everything a multi-batch script response carries that only the caller decides. */
interface BatchResponseExtras {
    executed: boolean;
    dryRun: boolean;
    transaction: boolean;
    rolledBack: boolean;
    connection: string;
    database: string;
    statements: SqlClassification["statements"];
    maxAffectedRows: number | null;
    elapsedMs: number;
}

/**
 * Classifies each already-split segment (`SqlText.splitBatches`) and composes
 * one result, because a script is not one unit: each segment runs as its own
 * batch, so joining the text hides what a later segment does. Empty segments
 * and segments that hold only comments or semicolons carry no SQL and are
 * skipped; the options (including `allowOpenQuery`) are forwarded unchanged.
 */
export function classifyScript(
    segments: string[],
    options: ClassifyOptions = {},
): SqlClassification {
    const parts: SqlClassification[] = [];
    for (const segment of segments) {
        if (segment.trim().length === 0) continue;
        try {
            parts.push(SqlGuard.classify(segment, options));
        } catch (error) {
            if (
                error instanceof AppError &&
                error.code === "VALIDATION_ERROR" &&
                error.message === "SQL text cannot be empty."
            ) {
                continue;
            }
            throw error;
        }
    }
    if (parts.length === 0) return SqlGuard.classify("", options);
    return {
        statements: parts.flatMap((part) => part.statements),
        isReadOnly: parts.every((part) => part.isReadOnly),
        hasWrites: parts.some((part) => part.hasWrites),
        hasDataModification: parts.some((part) => part.hasDataModification),
        hasPhysicalDelete: parts.some((part) => part.hasPhysicalDelete),
        hasTransactionControl: parts.some((part) => part.hasTransactionControl),
        hasExec: parts.some((part) => part.hasExec),
        hasDynamicExec: parts.some((part) => part.hasDynamicExec),
        hasNoCount: parts.some((part) => part.hasNoCount),
        destructive: parts.some((part) => part.destructive),
        nonTransactional: parts.some((part) => part.nonTransactional),
    };
}

export class WriteService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async executeSql(input: ExecuteSqlInput) {
        const context = this.context;
        // One segment is the common case and keeps the single-request path below;
        // two or more are separate batches that must still share one connection.
        const segments = SqlText.splitBatches(input.sql);
        const batch = segments.join("\n");
        const batches = segments.length > 0 ? segments : [batch];
        const multiBatch = batches.length > 1;
        const classification = classifyScript(batches);
        const spec = context.registry.getSpec(input.connection);

        // Pooled sessions are reused: leaving NOEXEC or PARSEONLY on would
        // make a later request compile without executing. Compile-only work
        // belongs in batch_validate, which owns the setting and closes its
        // pool.
        SqlGuard.assertNoCompileOverride(
            batch,
            "Use batch_validate to compile a batch without executing it.",
        );

        if (context.config.profile === "readonly") {
            throw new AppError(
                "PERMISSION_DENIED",
                "Write tools are disabled by MSSQL_MCP_PROFILE=readonly.",
                {
                    hint: "Set MSSQL_MCP_PROFILE=full and MSSQL_ACCESS=readwrite to enable execute_sql.",
                },
            );
        }

        if (classification.hasWrites && spec.access !== "readwrite") {
            throw new AppError(
                "PERMISSION_DENIED",
                `Connection \"${spec.alias}\" is configured as read-only.`,
                {
                    hint: "Set MSSQL_ACCESS=readwrite (or the corresponding MSSQL_CONN_<ALIAS>_ACCESS) to allow writes.",
                },
            );
        }

        if (input.dryRun === true && input.transaction === false) {
            throw new AppError(
                "VALIDATION_ERROR",
                "dryRun:true and transaction:false contradict each other.",
                {
                    hint: "Use dryRun:true to test inside a transaction that is rolled back, or transaction:false to run the batch exactly as sent.",
                },
            );
        }

        // Each segment travels through the driver's batch command, which takes no
        // parameters; degrading to `query` instead would change session semantics.
        if (
            multiBatch &&
            input.params &&
            Object.keys(input.params).length > 0
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Parameters cannot be bound to a script split into batches.",
                {
                    hint: "Remove the GO separators (one batch per call) to bind parameters, or run the script without params.",
                },
            );
        }

        // A batch that manages its own transaction (EXEC, BEGIN TRAN/COMMIT, SET
        // NOCOUNT) cannot run inside the MCP transaction. The escape hatch is
        // explicit, per connection, and closed by default.
        const unmanaged = input.transaction === false;
        if (
            unmanaged &&
            classification.hasWrites &&
            !spec.allowUnmanagedBatch
        ) {
            throw new AppError(
                "PERMISSION_DENIED",
                `Connection "${spec.alias}" does not allow batches without a managed transaction.`,
                {
                    hint: `Set ${WriteService.allowUnmanagedVariable(spec.alias)} to enable transaction:false on this connection.`,
                },
            );
        }

        // Transaction control only makes sense in a batch that owns its transaction.
        // Outside `transaction:false` the MCP is the owner, so the batch would either
        // commit the managed transaction or reach the server without one.
        if (classification.hasTransactionControl && !unmanaged) {
            throw new AppError(
                "VALIDATION_ERROR",
                "The batch contains COMMIT, ROLLBACK or SAVE, which only apply to a batch that manages its own transaction.",
                {
                    hint: `Pass transaction:false with ${WriteService.allowUnmanagedVariable(spec.alias)} to run a batch that controls its own transaction.`,
                },
            );
        }

        if (classification.hasWrites && input.confirm !== true) {
            return {
                executed: false,
                confirmationRequired: true,
                destructive: classification.destructive,
                statements: classification.statements,
                hint: "No SQL was executed. Review the statements, then call execute_sql again with confirm:true. Use dryRun:true to test inside a transaction that is rolled back.",
            };
        }

        // The configured value is a hard ceiling, not merely a default. A caller
        // may lower the limit for one batch, but never raise it above policy. Out
        // of a managed transaction there is no rollback, so the ceiling cannot be
        // enforced: a positive value is rejected rather than silently ignored.
        const maxAffectedRows = unmanaged
            ? Limits.unmanagedAffectedRows(input.maxAffectedRows)
            : Limits.affectedRows(input.maxAffectedRows, spec.maxAffectedRows);
        const timeoutMs = Limits.timeout(input.timeoutMs, spec.queryTimeoutMs);
        const needsTransaction =
            !unmanaged &&
            (input.dryRun === true ||
                input.transaction === true ||
                ((classification.hasDataModification ||
                    classification.hasExec) &&
                    maxAffectedRows > 0));

        if (needsTransaction) {
            if (classification.hasExec) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "EXEC cannot run inside an MCP-managed transaction.",
                    {
                        hint: `Use procedure_exec to run a stored procedure, or set ${WriteService.allowUnmanagedVariable(spec.alias)} and pass transaction:false.`,
                    },
                );
            }
            if (classification.hasNoCount) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "SET NOCOUNT is not allowed in a batch with an MCP-managed transaction.",
                    {
                        hint: "Remove SET NOCOUNT so maxAffectedRows can count affected rows reliably; dryRun also runs inside the MCP transaction. The only mode that accepts it is transaction:false, which requires the connection's unmanaged-batch opt-in and gives up the row ceiling.",
                    },
                );
            }
        }

        if (needsTransaction && classification.nonTransactional) {
            throw new AppError(
                "VALIDATION_ERROR",
                "This batch contains a statement that cannot run inside a user transaction.",
                {
                    hint: `Set ${WriteService.allowUnmanagedVariable(spec.alias)} and pass transaction:false for server-level or non-transactional statements.`,
                    details: { statements: classification.statements },
                },
            );
        }

        const commandOptions = {
            maxRows: 200,
            timeoutMs,
            maxCellChars: context.config.limits.maxCellChars,
            maxMemoryBytes: context.config.limits.maxMemoryMb * 1024 * 1024,
            cancelOnLimit: false,
            logger: context.logger,
        } as const;

        if (multiBatch) {
            // The route follows the same decision a single batch would take: a
            // script that needs no managed transaction runs on an isolated pool.
            return unmanaged || !needsTransaction
                ? await this.executeBatchScriptWithoutTransaction(
                      input,
                      batches,
                      classification,
                      maxAffectedRows,
                      commandOptions,
                  )
                : await this.executeBatchScriptInTransaction(
                      input,
                      batches,
                      classification,
                      maxAffectedRows,
                      commandOptions,
                  );
        }

        const acquired = await context.registry.acquire(
            input.connection,
            input.database,
        );
        const startedAt = Date.now();
        context.logger.debug("execute_sql started", {
            connection: acquired.alias,
            database: acquired.database,
            statements: classification.statements,
            dryRun: input.dryRun === true,
            transaction: input.transaction === true,
            unmanaged,
            maxAffectedRows,
            timeoutMs,
        });

        if (unmanaged) {
            context.logger.warn(
                "execute_sql running without a managed transaction",
                {
                    connection: acquired.alias,
                    database: acquired.database,
                    statements: classification.statements,
                },
            );
        }

        if (!needsTransaction) {
            const summary = await RowStream.collectRows(
                acquired.pool,
                batch,
                input.params,
                commandOptions,
            );
            context.logger.debug("execute_sql completed", {
                connection: acquired.alias,
                transaction: false,
                rowsAffected: summary.rowsAffected,
                elapsedMs: Date.now() - startedAt,
            });
            return {
                executed: true,
                dryRun: false,
                transaction: false,
                rolledBack: false,
                connection: acquired.alias,
                database: acquired.database,
                statements: classification.statements,
                rowsAffected: summary.rowsAffected,
                ...RowStream.primaryResult(summary),
                ...(summary.duplicateColumns
                    ? { duplicateColumns: summary.duplicateColumns }
                    : {}),
                outputTruncated: summary.truncated,
                messages: summary.messages,
                maxAffectedRows: maxAffectedRows || null,
                elapsedMs: Date.now() - startedAt,
            };
        }

        const transaction = RowStream.createTransaction(acquired.pool);
        RowStream.inheritDriver(acquired.pool, transaction);
        let begun = false;
        let beginAttempted = false;
        try {
            beginAttempted = true;
            await TransactionRunner.begin(transaction);
            begun = true;
            // Record the identity this call opened: the batch may COMMIT, ROLLBACK
            // or start a fresh transaction, and the rollback promise below is only
            // honest while the transaction is still the same one.
            const initialState = await TransactionRunner.readState(
                transaction,
                timeoutMs,
                context.logger,
            );
            const summary = await RowStream.collectRows(
                transaction,
                batch,
                input.params,
                commandOptions,
            );

            // Compare the transaction identity, not just @@TRANCOUNT, before
            // claiming that a rollback is safe or that the ceiling's rollback undid
            // the batch: a COMMIT in the batch can end it and open another.
            let finalState: TransactionState;
            try {
                finalState = await TransactionRunner.readState(
                    transaction,
                    timeoutMs,
                    context.logger,
                );
            } catch (error) {
                throw new AppError(
                    "QUERY_ERROR",
                    "The batch changed or ended the MCP-managed transaction; its changes cannot be guaranteed to have been rolled back.",
                    {
                        hint: "Use a least-privilege login; a batch that commits cannot be undone by this server.",
                        cause: error,
                    },
                );
            }
            if (TransactionRunner.changed(initialState, finalState)) {
                // The transaction is no longer the one this call opened: the catch
                // must not attempt a rollback that would target someone else's.
                begun = false;
                beginAttempted = false;
                throw new AppError(
                    "QUERY_ERROR",
                    "The batch changed or ended the MCP-managed transaction; its changes cannot be guaranteed to have been rolled back.",
                    {
                        hint: "Use a least-privilege login; a batch that commits cannot be undone by this server.",
                    },
                );
            }

            if (maxAffectedRows > 0 && summary.rowsAffected > maxAffectedRows) {
                try {
                    await TransactionRunner.rollback(transaction);
                } finally {
                    begun = false;
                    // The rollback already happened: the catch must not repeat it.
                    beginAttempted = false;
                }
                throw new AppError(
                    "LIMIT_EXCEEDED",
                    `The batch affected ${summary.rowsAffected} rows, above maxAffectedRows=${maxAffectedRows}. The transaction was rolled back.`,
                    {
                        hint: "Increase maxAffectedRows only after reviewing the statement, or add a more selective WHERE clause.",
                    },
                );
            }

            if (input.dryRun === true) {
                try {
                    await TransactionRunner.rollback(transaction);
                } finally {
                    begun = false;
                }
            } else {
                begun = false;
                await TransactionRunner.commit(transaction);
            }

            context.logger.debug("execute_sql completed", {
                connection: acquired.alias,
                transaction: true,
                dryRun: input.dryRun === true,
                rowsAffected: summary.rowsAffected,
                elapsedMs: Date.now() - startedAt,
            });

            return {
                executed: input.dryRun !== true,
                dryRun: input.dryRun === true,
                transaction: true,
                rolledBack: input.dryRun === true,
                connection: acquired.alias,
                database: acquired.database,
                statements: classification.statements,
                rowsAffected: summary.rowsAffected,
                ...RowStream.primaryResult(summary),
                ...(summary.duplicateColumns
                    ? { duplicateColumns: summary.duplicateColumns }
                    : {}),
                outputTruncated: summary.truncated,
                messages: summary.messages,
                maxAffectedRows: maxAffectedRows || null,
                elapsedMs: Date.now() - startedAt,
            };
        } catch (error) {
            if (begun) {
                await TransactionRunner.rollbackQuietly(
                    transaction,
                    context.logger,
                    "execute_sql",
                );
            } else if (beginAttempted) {
                await TransactionRunner.rollbackQuietly(
                    transaction,
                    context.logger,
                    "execute_sql (begin uncertain)",
                );
            }
            context.logger.warn("execute_sql failed", {
                connection: spec.alias,
                database: acquired.database,
                ...ErrorMapper.toPublicError(error),
            });
            throw ErrorMapper.mapSqlError(error);
        }
    }

    /**
     * A script split by `GO` runs segment by segment inside the managed
     * transaction, so `#temp` tables and session settings survive between
     * segments and a failure rolls back all of them. `timeoutMs` is the budget
     * for the whole call: each segment gets what is left, and the row ceiling is
     * checked after each segment and stops the ones after it.
     */
    private async executeBatchScriptInTransaction(
        input: ExecuteSqlInput,
        batches: string[],
        classification: SqlClassification,
        maxAffectedRows: number,
        options: RequestOptions,
    ) {
        const context = this.context;
        const acquired = await context.registry.acquire(
            input.connection,
            input.database,
        );
        const startedAt = Date.now();
        const deadlineAt = startedAt + options.timeoutMs;
        context.logger.debug("execute_sql started", {
            connection: acquired.alias,
            database: acquired.database,
            statements: classification.statements,
            dryRun: input.dryRun === true,
            transaction: input.transaction === true,
            unmanaged: false,
            maxAffectedRows,
            timeoutMs: options.timeoutMs,
            batches: batches.length,
        });

        const transaction = RowStream.createTransaction(acquired.pool);
        RowStream.inheritDriver(acquired.pool, transaction);
        const summaries: QuerySummary[] = [];
        let begun = false;
        let beginAttempted = false;
        // The segment a failure came from. It is cleared once a segment finished,
        // so a failure of begin, commit or the row ceiling is not blamed on one.
        let failingIndex: number | undefined;

        try {
            beginAttempted = true;
            await TransactionRunner.begin(transaction);
            begun = true;
            // The identity this call opened; each segment is compared against it,
            // because any segment may COMMIT, ROLLBACK or start a fresh transaction.
            const initialState = await TransactionRunner.readState(
                transaction,
                options.timeoutMs,
                context.logger,
            );

            let affected = 0;
            for (const [index, segment] of batches.entries()) {
                const deadlineMs = WriteService.remainingBudget(deadlineAt);
                failingIndex = index;
                const summary = await RowStream.collectBatch(
                    transaction,
                    segment,
                    { ...options, deadlineMs },
                );
                failingIndex = undefined;
                summaries.push(summary);
                affected += summary.rowsAffected;

                // Same identity check as the single-batch path, before every
                // rollback decision: the ceiling's rollback and the dryRun
                // rollback must only run while the transaction is still the one
                // this call opened.
                const finalState = await TransactionRunner.readState(
                    transaction,
                    options.timeoutMs,
                    context.logger,
                );
                if (TransactionRunner.changed(initialState, finalState)) {
                    begun = false;
                    beginAttempted = false;
                    throw new AppError(
                        "QUERY_ERROR",
                        "The batch changed or ended the MCP-managed transaction; its changes cannot be guaranteed to have been rolled back.",
                        {
                            hint: "Use a least-privilege login; a batch that commits cannot be undone by this server.",
                        },
                    );
                }

                if (maxAffectedRows > 0 && affected > maxAffectedRows) {
                    try {
                        await TransactionRunner.rollback(transaction);
                    } finally {
                        begun = false;
                        // The rollback already happened: the catch must not repeat it.
                        beginAttempted = false;
                    }
                    throw new AppError(
                        "LIMIT_EXCEEDED",
                        `The batch affected ${affected} rows, above maxAffectedRows=${maxAffectedRows}. The transaction was rolled back.`,
                        {
                            hint: "Increase maxAffectedRows only after reviewing the statement, or add a more selective WHERE clause.",
                        },
                    );
                }
            }

            if (input.dryRun === true) {
                try {
                    await TransactionRunner.rollback(transaction);
                } finally {
                    begun = false;
                }
            } else {
                begun = false;
                await TransactionRunner.commit(transaction);
            }

            const response = WriteService.buildBatchResponse(summaries, {
                executed: input.dryRun !== true,
                dryRun: input.dryRun === true,
                transaction: true,
                rolledBack: input.dryRun === true,
                connection: acquired.alias,
                database: acquired.database,
                statements: classification.statements,
                maxAffectedRows: maxAffectedRows || null,
                elapsedMs: Date.now() - startedAt,
            });
            context.logger.debug("execute_sql completed", {
                connection: acquired.alias,
                transaction: true,
                dryRun: input.dryRun === true,
                rowsAffected: response.rowsAffected,
                batches: batches.length,
                elapsedMs: Date.now() - startedAt,
            });
            return response;
        } catch (error) {
            if (begun) {
                await TransactionRunner.rollbackQuietly(
                    transaction,
                    context.logger,
                    "execute_sql",
                );
            } else if (beginAttempted) {
                await TransactionRunner.rollbackQuietly(
                    transaction,
                    context.logger,
                    "execute_sql (begin uncertain)",
                );
            }
            context.logger.warn("execute_sql failed", {
                connection: acquired.alias,
                database: acquired.database,
                ...ErrorMapper.toPublicError(error),
            });
            if (failingIndex === undefined)
                throw ErrorMapper.mapSqlError(error);
            throw WriteService.batchFailure(
                error,
                failingIndex,
                batches.length,
            );
        }
    }

    /**
     * A script split by `GO` without a managed transaction runs segment by
     * segment over one isolated connection (`max:1`), which is what keeps
     * `#temp` tables and session settings alive between segments. `timeoutMs` is
     * the budget for the whole call, counted from the moment the connection is
     * acquired. The pool is closed on every outcome and nothing is rolled back.
     */
    private async executeBatchScriptWithoutTransaction(
        input: ExecuteSqlInput,
        batches: string[],
        classification: SqlClassification,
        maxAffectedRows: number,
        options: RequestOptions,
    ) {
        const context = this.context;
        const isolated = await context.registry.acquireIsolated(
            input.connection,
            input.database,
        );
        const startedAt = Date.now();
        const deadlineAt = startedAt + options.timeoutMs;
        const summaries: QuerySummary[] = [];
        let failingIndex: number | undefined;

        try {
            context.logger.debug("execute_sql started", {
                connection: isolated.alias,
                database: isolated.database,
                statements: classification.statements,
                dryRun: false,
                transaction: false,
                unmanaged: input.transaction === false,
                maxAffectedRows,
                timeoutMs: options.timeoutMs,
                batches: batches.length,
            });
            // The single-batch path only warns when the caller asked for
            // `transaction:false`; a script that simply needs no transaction (DDL,
            // a read) must not claim it is running unmanaged.
            if (input.transaction === false) {
                context.logger.warn(
                    "execute_sql running without a managed transaction",
                    {
                        connection: isolated.alias,
                        database: isolated.database,
                        statements: classification.statements,
                    },
                );
            }

            for (const [index, segment] of batches.entries()) {
                const deadlineMs = WriteService.remainingBudget(deadlineAt);
                failingIndex = index;
                summaries.push(
                    await RowStream.collectBatch(isolated.pool, segment, {
                        ...options,
                        deadlineMs,
                    }),
                );
                failingIndex = undefined;
            }

            const response = WriteService.buildBatchResponse(summaries, {
                executed: true,
                dryRun: false,
                transaction: false,
                rolledBack: false,
                connection: isolated.alias,
                database: isolated.database,
                statements: classification.statements,
                maxAffectedRows: maxAffectedRows || null,
                elapsedMs: Date.now() - startedAt,
            });
            context.logger.debug("execute_sql completed", {
                connection: isolated.alias,
                transaction: false,
                rowsAffected: response.rowsAffected,
                batches: batches.length,
                elapsedMs: Date.now() - startedAt,
            });
            return response;
        } catch (error) {
            context.logger.warn("execute_sql failed", {
                connection: isolated.alias,
                database: isolated.database,
                ...ErrorMapper.toPublicError(error),
            });
            if (failingIndex === undefined)
                throw ErrorMapper.mapSqlError(error);
            throw WriteService.batchFailure(
                error,
                failingIndex,
                batches.length,
            );
        } finally {
            await isolated.close();
        }
    }

    /**
     * One response for a whole script: every non-empty set in order, counts
     * summed, messages under the 20 cap, and `columns`/`rows` folded by the same
     * rule a single batch uses. A segment that produced no result set (DDL, a
     * comment-only part) contributes nothing, so `{ columns: [], rows: [] }` is
     * never a set and a script of DDL only announces no result-set markers.
     */
    private static buildBatchResponse(
        summaries: QuerySummary[],
        extras: BatchResponseExtras,
    ) {
        const allSets: ResultSetSummary[] = summaries
            .flatMap((summary) => summary.resultSets)
            .filter((set) => set.columns.length > 0 || set.rows.length > 0);
        const duplicateColumns: string[] = [];
        for (const summary of summaries) {
            for (const name of summary.duplicateColumns ?? []) {
                if (!duplicateColumns.includes(name))
                    duplicateColumns.push(name);
            }
        }
        const combined: QuerySummary = {
            rows: allSets[0]?.rows ?? [],
            columns: allSets[0]?.columns ?? [],
            resultSets: allSets,
            rowsAffected: summaries.reduce(
                (total, summary) => total + summary.rowsAffected,
                0,
            ),
            truncated: summaries.some((summary) => summary.truncated),
            cellsTruncated: summaries.reduce(
                (total, summary) => total + summary.cellsTruncated,
                0,
            ),
            messages: summaries
                .flatMap((summary) => summary.messages)
                .slice(0, 20),
            elapsedMs: extras.elapsedMs,
            ...(duplicateColumns.length > 0 ? { duplicateColumns } : {}),
        };
        return {
            executed: extras.executed,
            dryRun: extras.dryRun,
            transaction: extras.transaction,
            rolledBack: extras.rolledBack,
            connection: extras.connection,
            database: extras.database,
            statements: extras.statements,
            rowsAffected: combined.rowsAffected,
            ...RowStream.primaryResult(combined),
            ...(duplicateColumns.length > 0 ? { duplicateColumns } : {}),
            outputTruncated: combined.truncated,
            messages: combined.messages,
            maxAffectedRows: extras.maxAffectedRows,
            elapsedMs: extras.elapsedMs,
        };
    }

    /**
     * Names the segment a failure came from while keeping the code and hint the
     * single-batch path reports. `CANCELLED` keeps its mapped `AppError` and gets
     * no batch prefix: a cancel is the caller's own signal, and wrapping it would
     * hand the caller an unmapped driver error instead.
     */
    private static batchFailure(
        error: unknown,
        index: number,
        total: number,
    ): AppError {
        const mapped = ErrorMapper.mapSqlError(error);
        if (mapped.code === "CANCELLED") return mapped;
        return new AppError(
            mapped.code,
            `Batch ${index + 1} of ${total} failed: ${mapped.message}`,
            {
                ...(mapped.hint ? { hint: mapped.hint } : {}),
                cause: error,
            },
        );
    }

    /**
     * Milliseconds left for the next segment of a script, never below 1, and the
     * one place an exhausted budget is refused. It is checked before naming a
     * segment: a budget failure belongs to the call, not to the batch that did
     * not get its turn.
     */
    private static remainingBudget(deadlineAt: number): number {
        const remaining = deadlineAt - Date.now();
        if (remaining <= 0) {
            throw new AppError(
                "TIMEOUT",
                "The script exceeded its timeout before every batch ran.",
                {
                    hint: "Reduce the number of batches, or raise timeoutMs.",
                },
            );
        }
        return Math.max(remaining, 1);
    }

    /**
     * Environment variable that unlocks `transaction:false` for one connection.
     * The simple `MSSQL_*` block uses alias `default` and its own prefix.
     */
    private static allowUnmanagedVariable(alias: string): string {
        return alias === "default"
            ? "MSSQL_ALLOW_UNMANAGED_BATCH"
            : `MSSQL_CONN_${alias.toUpperCase()}_ALLOW_UNMANAGED_BATCH`;
    }
}
