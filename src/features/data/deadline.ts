import type sql from "mssql";
import { AppError } from "../../core/errors.js";
import type { Logger } from "../../core/logger.js";
import { TransactionRunner } from "../../core/transactions.js";

/**
 * Bounded wait for one phase of a request on an isolated connection. It reuses
 * the transaction deadline helper, rethrows the original error so callers keep
 * their existing classification, and cancels the request when the driver never
 * settles, so the caller's `finally` can always close the isolated pool.
 */
export class RequestDeadline {
    static async settle<T>(
        logger: Logger,
        request: sql.Request,
        promise: Promise<T>,
        ms: number,
        operation: string,
    ): Promise<T> {
        const result = await TransactionRunner.settleWithin(promise, ms);
        if (result.settled) return await promise;
        if (result.reason === "error") throw result.error;
        // The return value is not ignored: a cancel that never left is logged by
        // the helper, and the `TIMEOUT` below stays the caller's only failure.
        RequestDeadline.cancelRequest(request, logger);
        throw new AppError("TIMEOUT", `${operation} exceeded ${ms} ms.`);
    }

    /**
     * Sends the driver's cancellation packet. The result is captured so a cancel
     * that never left is not dropped: `false` means the driver refused to send
     * it and is recorded as a debug line, while a throw is a real failure and is
     * warned with its message. Either way the caller's flow does not change.
     */
    private static cancelRequest(request: sql.Request, logger: Logger): void {
        try {
            // The bundled `@types/mssql` declares `cancel(): void`, while the
            // drivers answer `true`/`false`; capturing through `unknown` reads the
            // real result without trusting the declaration.
            const sent: unknown = request.cancel();
            if (sent === false) {
                logger.debug("SQL request cancel was not sent", {
                    sent: false,
                });
            }
        } catch (cancelError) {
            logger.warn("SQL request cancellation failed", {
                error:
                    cancelError instanceof Error
                        ? cancelError.message
                        : String(cancelError),
            });
        }
    }
}
