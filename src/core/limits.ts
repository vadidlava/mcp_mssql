import { AppError } from "./errors.js";
import { Numbers } from "./numbers.js";

/**
 * Numeric policy shared by the tools: one place for ceilings that must not drift
 * between features. Pure, so the class is a namespace.
 */
export class Limits {
    /** Upper bound for a single query, in milliseconds. */
    static readonly MAX_TIMEOUT_MS = 600_000;

    /**
     * A per-call timeout may lower the configured value, never raise it, and a
     * configured value above the hard cap is capped too (it is not silently ignored).
     */
    static timeout(requested: number | undefined, configured: number): number {
        const ceiling = Math.min(
            Math.max(configured, 1),
            Limits.MAX_TIMEOUT_MS,
        );
        return Numbers.clamp(requested, ceiling, 1, ceiling);
    }

    /** Rows default to the connection limit and can only be reduced. */
    static rows(requested: number | undefined, configured: number): number {
        const ceiling = Math.max(configured, 1);
        return Numbers.clamp(requested, ceiling, 1, ceiling);
    }

    static chars(
        requested: number | undefined,
        fallback: number,
        min: number,
        max: number,
    ): number {
        return Numbers.clamp(requested, fallback, min, max);
    }

    /**
     * `MSSQL_MCP_MAX_AFFECTED_ROWS` is a hard ceiling, not a default. A call may
     * lower it, never raise it; only a configured 0 disables the limit.
     */
    static affectedRows(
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

    /**
     * Without a managed transaction there is nothing to roll back, so a row ceiling
     * cannot be enforced. A positive request is therefore contradictory, not a
     * ceiling to honour: the caller must drop it instead of trusting a limit that
     * would never fire.
     */
    static unmanagedAffectedRows(requested: number | undefined): number {
        if (requested === undefined || requested === 0) return 0;
        throw new AppError(
            "VALIDATION_ERROR",
            "maxAffectedRows cannot be enforced without a managed transaction.",
            {
                hint: "Omit maxAffectedRows or pass 0 when using transaction:false.",
            },
        );
    }
}
