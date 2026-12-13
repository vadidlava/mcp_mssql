import sql from "mssql";
import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { SqlGuard } from "../../core/guard.js";
import { Numbers } from "../../core/numbers.js";
import { SqlText } from "../../core/sql.js";
import { RowStream } from "../../core/stream.js";
import { TransactionRunner } from "../../core/transactions.js";
import type { ExecuteSqlInput } from "./contracts.js";

export function capMaxAffectedRows(
    requested: number | undefined,
    configured: number,
): number {
    if (configured === 0) return 0;
    if (requested === undefined) return configured;
    if (requested <= 0) {
        throw new AppError(
            "VALIDATION_ERROR",
            "maxAffectedRows cannot be zero while a configured ceiling is active.",
            {
                hint: "Omit maxAffectedRows or use a positive value. Only MSSQL_MCP_MAX_AFFECTED_ROWS=0 disables the limit globally.",
            },
        );
    }
    return Math.min(requested, configured);
}

export class WriteService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async executeSql(input: ExecuteSqlInput) {
        const context = this.context;
        const batch = SqlText.normalizeBatch(input.sql);
        const classification = SqlGuard.classify(batch);
        const spec = context.registry.getSpec(input.connection);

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
        // may lower the limit for one batch, but never raise it above policy.
        const maxAffectedRows = capMaxAffectedRows(
            input.maxAffectedRows,
            spec.maxAffectedRows,
        );
        const timeoutMs = Numbers.clamp(
            input.timeoutMs,
            spec.queryTimeoutMs,
            1,
            600000,
        );
        const needsTransaction =
            input.dryRun === true ||
            input.transaction === true ||
            ((classification.hasDataModification || classification.hasExec) &&
                maxAffectedRows > 0);

        if (needsTransaction) {
            if (classification.hasTransactionControl) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "The batch contains COMMIT, ROLLBACK or SAVE, which conflicts with the MCP-managed transaction.",
                    {
                        hint: "Remove transaction-control statements when using dryRun, transaction:true or maxAffectedRows.",
                    },
                );
            }
            if (classification.hasExec) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "EXEC cannot run inside an MCP-managed transaction.",
                    {
                        hint: "Use procedure_exec for allowlisted procedures, or run with dryRun:false, transaction:false and maxAffectedRows:0.",
                    },
                );
            }
            if (classification.hasNoCount) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "SET NOCOUNT is not allowed in a batch with an MCP-managed transaction.",
                    {
                        hint: "Remove SET NOCOUNT so maxAffectedRows can count affected rows reliably.",
                    },
                );
            }
        }

        if (needsTransaction && classification.nonTransactional) {
            throw new AppError(
                "VALIDATION_ERROR",
                "This batch contains a statement that cannot run inside a user transaction.",
                {
                    hint: "Use dryRun:false, transaction:false and maxAffectedRows:0 for server-level or non-transactional statements.",
                    details: { statements: classification.statements },
                },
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
            maxAffectedRows,
            timeoutMs,
        });

        const commandOptions = {
            maxRows: 200,
            timeoutMs,
            maxCellChars: context.config.limits.maxCellChars,
            maxMemoryBytes: context.config.limits.maxMemoryMb * 1024 * 1024,
            cancelOnLimit: false,
            logger: context.logger,
        } as const;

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
            const summary = await RowStream.collectRows(
                transaction,
                batch,
                input.params,
                commandOptions,
            );

            if (maxAffectedRows > 0 && summary.rowsAffected > maxAffectedRows) {
                try {
                    await TransactionRunner.rollback(transaction);
                } finally {
                    begun = false;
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
}
