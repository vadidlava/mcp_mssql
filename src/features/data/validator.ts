import type { AppContext } from "../../core/context.js";
import { ErrorMapper } from "../../core/errors.js";
import { SqlGuard } from "../../core/guard.js";
import { Limits } from "../../core/limits.js";
import { SqlText } from "../../core/sql.js";
import { RowStream } from "../../core/stream.js";
import { TransactionRunner } from "../../core/transactions.js";
import { RequestDeadline } from "./deadline.js";
import type { BatchValidateInput } from "./contracts.js";

/** A hung driver must not delay the isolated-pool close: reset, then close. */
const NOEXEC_RESET_TIMEOUT_MS = 2000;

/**
 * Compiles a batch without executing it. SET NOEXEC is enabled before the script
 * is sent, on an isolated connection, so a script cannot run part of itself and
 * cannot leave the session in NOEXEC mode.
 *
 * A compile is not a dry run: runtime errors, missing objects (deferred name
 * resolution), dynamic SQL, permissions and procedure bodies are not evaluated.
 */
export class BatchValidator {
    constructor(private readonly context: AppContext) {}

    async validate(input: BatchValidateInput) {
        const batch = SqlText.normalizeBatch(input.sql);
        SqlGuard.assertNoCompileOverride(batch);
        const spec = this.context.registry.getSpec(input.connection);
        const timeoutMs = Limits.timeout(input.timeoutMs, spec.queryTimeoutMs);
        const acquired = await this.context.registry.acquireIsolated(
            input.connection,
            input.database,
        );
        const startedAt = Date.now();
        const request = RowStream.createRequest(acquired.pool, timeoutMs);

        try {
            try {
                await RequestDeadline.settle(
                    this.context.logger,
                    request,
                    request.batch("SET NOEXEC ON"),
                    timeoutMs,
                    "SET NOEXEC ON",
                );
            } catch (error) {
                throw ErrorMapper.mapSqlError(error);
            }

            try {
                await RequestDeadline.settle(
                    this.context.logger,
                    request,
                    request.query(batch),
                    timeoutMs,
                    "batch_validate",
                );
            } catch (error) {
                if (ErrorMapper.isAppError(error)) throw error;
                const details = ErrorMapper.sqlErrorDetails(error);
                // Only a server diagnostic is a compile result; connection, timeout
                // and cancellation failures have no error number and must surface.
                if (details.number === undefined) {
                    throw ErrorMapper.mapSqlError(error);
                }
                return {
                    connection: acquired.alias,
                    database: acquired.database,
                    compiles: false,
                    error: details,
                    elapsedMs: Date.now() - startedAt,
                };
            }

            return {
                connection: acquired.alias,
                database: acquired.database,
                compiles: true,
                elapsedMs: Date.now() - startedAt,
            };
        } finally {
            try {
                await RequestDeadline.settle(
                    this.context.logger,
                    request,
                    request.batch("SET NOEXEC OFF"),
                    NOEXEC_RESET_TIMEOUT_MS,
                    "SET NOEXEC OFF",
                );
            } catch (error) {
                this.context.logger.warn("NOEXEC reset failed", {
                    connection: acquired.alias,
                    database: acquired.database,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
            }
            await TransactionRunner.closeQuietly(
                () => acquired.close(),
                this.context.logger,
                "batch_validate isolated pool",
            );
        }
    }
}
