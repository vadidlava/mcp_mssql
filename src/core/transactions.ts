import type sql from "mssql";
import { AppError, ErrorMapper } from "./errors.js";
import type { Logger } from "./logger.js";

type SettleResult =
    | { settled: true }
    | { settled: false; reason: "timeout" | "error"; error?: unknown };

/**
 * Transaction and resource lifecycle with hard timeouts.
 *
 * Nothing here keeps state, so the class is a namespace; the value is that
 * begin/commit/rollback and their failure semantics live in one file.
 */
export class TransactionRunner {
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
