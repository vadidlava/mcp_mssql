import type sql from "mssql";
import { AppError, ErrorMapper } from "./errors.js";
import type { Logger } from "./logger.js";
import { RowStream } from "./stream.js";

type SettleResult =
    | { settled: true }
    | { settled: false; reason: "timeout" | "error"; error?: unknown };

export interface TransactionState {
    tranCount: number;
    xactState: number;
    transactionId: string;
}

/**
 * Transaction and resource lifecycle with hard timeouts.
 *
 * Nothing here keeps state, so the class is a namespace; the value is that
 * begin/commit/rollback and their failure semantics live in one file.
 */
export class TransactionRunner {
    /** A managed transaction must still be the same open transaction at the end. */
    static changed(
        initial: TransactionState,
        final: TransactionState,
    ): boolean {
        return (
            final.transactionId !== initial.transactionId ||
            final.tranCount !== initial.tranCount ||
            final.xactState !== initial.xactState ||
            final.xactState !== 1
        );
    }

    /**
     * Reads the transaction identity on the connection. A driver that never
     * answers is cancelled before failing with `TIMEOUT`: a request left running
     * on the transaction makes the later `rollback` fail with `EREQINPROG` and
     * keeps the session open until the server kills it.
     */
    static async readState(
        transaction: sql.Transaction,
        timeoutMs: number,
        logger?: Pick<Logger, "warn" | "debug">,
    ): Promise<TransactionState> {
        const request = RowStream.createRequest(transaction, timeoutMs);
        const pending = request.query(
            "SELECT @@TRANCOUNT AS tran_count, XACT_STATE() AS xact_state, CURRENT_TRANSACTION_ID() AS transaction_id",
        );
        // A cancelled request answers afterwards with `ECANCEL`. The race below already
        // lost, so the rejection has no other consumer: swallowing it here keeps it out
        // of the unhandled-rejection path and records why the query ended.
        void pending.catch((error: unknown) => {
            logger?.debug("Transaction state request failed", {
                error: error instanceof Error ? error.message : String(error),
            });
        });
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(
                () => {
                    TransactionRunner.cancelRequest(request, logger);
                    reject(
                        new AppError(
                            "TIMEOUT",
                            "Transaction state check did not complete in time.",
                        ),
                    );
                },
                Math.max(timeoutMs + 3000, 5000),
            );
        });
        try {
            const result = await Promise.race([pending, timeout]);
            const row = result.recordset?.[0];
            return {
                tranCount: Number(row?.tran_count ?? 0),
                xactState: Number(row?.xact_state ?? -1),
                transactionId: String(row?.transaction_id ?? ""),
            };
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /**
     * Sends the driver's cancellation packet. The result is captured so a cancel
     * that never left is not dropped: `false` means the driver refused to send
     * it and is recorded as a debug line, while a throw is a real failure and is
     * warned with its message. Either way the caller's flow does not change.
     */
    private static cancelRequest(
        request: sql.Request,
        logger?: Pick<Logger, "warn" | "debug">,
    ): void {
        try {
            // The bundled `@types/mssql` declares `cancel(): void`, while the
            // drivers answer `true`/`false`; capturing through `unknown` reads the
            // real result without trusting the declaration.
            const sent: unknown = request.cancel();
            if (sent === false) {
                logger?.debug("SQL request cancel was not sent", {
                    sent: false,
                });
            }
        } catch (cancelError) {
            logger?.warn("SQL request cancellation failed", {
                error:
                    cancelError instanceof Error
                        ? cancelError.message
                        : String(cancelError),
            });
        }
    }

    /**
     * Waits for a promise but never lets a rejected promise become unhandled.
     * The caller receives the reason instead of an empty catch block.
     */
    static async settleWithin(
        promise: Promise<unknown>,
        ms: number,
    ): Promise<SettleResult> {
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<SettleResult>((resolve) => {
            timer = setTimeout(
                () => resolve({ settled: false, reason: "timeout" }),
                ms,
            );
        });
        try {
            return await Promise.race([
                promise.then(
                    (): SettleResult => ({ settled: true }),
                    (error): SettleResult => ({
                        settled: false,
                        reason: "error",
                        error,
                    }),
                ),
                timeout,
            ]);
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    static async begin(transaction: sql.Transaction, ms = 5000): Promise<void> {
        const result = await TransactionRunner.settleWithin(
            Promise.resolve().then(() => transaction.begin()),
            ms,
        );
        if (result.settled) return;
        throw TransactionRunner.failureFrom(
            result,
            "Transaction begin did not complete in time.",
        );
    }

    static async commit(
        transaction: sql.Transaction,
        ms = 5000,
    ): Promise<void> {
        const result = await TransactionRunner.settleWithin(
            Promise.resolve().then(() => transaction.commit()),
            ms,
        );
        if (result.settled) return;
        if (result.reason === "timeout") {
            throw new AppError(
                "TXN_UNCERTAIN",
                "Transaction commit did not complete in time; the commit may or may not have been applied.",
                {
                    hint: "Verify the database state before retrying. Do not automatically retry a write with an uncertain commit.",
                },
            );
        }
        throw ErrorMapper.mapSqlError(result.error);
    }

    static async rollback(
        transaction: sql.Transaction,
        ms = 5000,
    ): Promise<void> {
        const result = await TransactionRunner.settleWithin(
            Promise.resolve().then(() => transaction.rollback()),
            ms,
        );
        if (result.settled) return;
        throw TransactionRunner.failureFrom(
            result,
            "Transaction rollback did not complete in time.",
        );
    }

    /**
     * Best-effort rollback for an error path. It preserves the original error but
     * records a cleanup failure instead of hiding it in an empty catch.
     */
    static async rollbackQuietly(
        transaction: sql.Transaction,
        logger: Logger,
        operation: string,
        ms = 5000,
    ): Promise<boolean> {
        const result = await TransactionRunner.settleWithin(
            Promise.resolve().then(() => transaction.rollback()),
            ms,
        );
        if (result.settled) return true;
        logger.warn("Transaction rollback failed", {
            operation,
            ...ErrorMapper.toPublicError(
                TransactionRunner.failureFrom(
                    result,
                    "Transaction rollback did not complete in time.",
                ),
            ),
        });
        return false;
    }

    /**
     * Best-effort close for pools/files. Failures are logged with context.
     */
    static async closeQuietly(
        close: () => Promise<void>,
        logger: Logger,
        operation: string,
        ms = 5000,
    ): Promise<boolean> {
        const result = await TransactionRunner.settleWithin(
            Promise.resolve().then(close),
            ms,
        );
        if (result.settled) return true;
        logger.warn("Resource close failed", {
            operation,
            ...ErrorMapper.toPublicError(
                TransactionRunner.failureFrom(
                    result,
                    "Resource close did not complete in time.",
                ),
            ),
        });
        return false;
    }

    private static timeoutError(message: string): AppError {
        return new AppError("TIMEOUT", message);
    }

    private static failureFrom(
        result: SettleResult,
        message: string,
    ): AppError {
        if (result.settled)
            return new AppError(
                "INTERNAL_ERROR",
                "Unexpected transaction state.",
            );
        return result.reason === "error"
            ? ErrorMapper.mapSqlError(result.error)
            : TransactionRunner.timeoutError(message);
    }
}
