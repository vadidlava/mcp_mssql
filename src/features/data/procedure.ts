import sql from "mssql";
import { ConfigProvider } from "../../core/config.js";
import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { Numbers } from "../../core/numbers.js";
import { SqlText } from "../../core/sql.js";
import { RowStream } from "../../core/stream.js";
import { TransactionRunner } from "../../core/transactions.js";
import type { ProcedureExecInput } from "./contracts.js";

/**
 * Procedures that are never callable, regardless of the allowlist. The first one
 * enables dynamic SQL; the rest reach the operating system.
 */
const HARD_DENY = new Set([
    "sp_executesql",
    "sp_execute",
    "sp_prepare",
    "sp_prepexec",
    "sp_prepexecrpc",
    "sp_unprepare",
    "sp_oacreate",
    "sp_oamethod",
    "sp_oadestroy",
    "sp_oasetproperty",
    "sp_oagetproperty",
    "xp_cmdshell",
]);

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_@$#]*$/;

export interface TransactionState {
    tranCount: number;
    xactState: number;
    transactionId: string;
}

/**
 * Builds `EXEC [schema].[name] @p1 = @p1, @p2 = @p2`. The comma between arguments
 * is not optional: without it SQL Server reports "Incorrect syntax near '@p2'".
 */
export function buildProcedureCall(
    schema: string,
    name: string,
    paramNames: string[],
): string {
    const args = paramNames
        .map((paramName) => `@${paramName} = @${paramName}`)
        .join(", ");
    return `EXEC ${SqlText.qualify(schema, name)}${args ? ` ${args}` : ""}`;
}

export function transactionChanged(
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

async function readTransactionState(
    transaction: sql.Transaction,
    timeoutMs: number,
): Promise<TransactionState> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () =>
                reject(
                    new AppError(
                        "TIMEOUT",
                        "Transaction state check did not complete in time.",
                    ),
                ),
            Math.max(timeoutMs + 3000, 5000),
        );
    });
    try {
        const result = await Promise.race([
            RowStream.createRequest(transaction, timeoutMs).query(
                "SELECT @@TRANCOUNT AS tran_count, XACT_STATE() AS xact_state, CURRENT_TRANSACTION_ID() AS transaction_id",
            ),
            timeout,
        ]);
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

export function splitProcedure(procedure: string): {
    database?: string;
    schema: string;
    name: string;
} {
    const parts = procedure
        .trim()
        .split(".")
        .map((part) => part.trim());
    if (parts.length === 1) return { schema: "dbo", name: parts[0] ?? "" };
    if (parts.length === 2)
        return { schema: parts[0] ?? "", name: parts[1] ?? "" };
    if (parts.length === 3) {
        return {
            database: parts[0] ?? "",
            schema: parts[1] ?? "",
            name: parts[2] ?? "",
        };
    }
    throw new AppError(
        "VALIDATION_ERROR",
        `Invalid procedure name "${procedure}".`,
        {
            hint: "Use name, schema.name or database.schema.name.",
        },
    );
}

export function isProcedureAllowed(
    schema: string,
    name: string,
    config: { allowAllProcedures: boolean; allowedProcedures: string[] },
): boolean {
    return (
        config.allowAllProcedures ||
        matchesAllowlist(schema, name, config.allowedProcedures)
    );
}

export function matchesAllowlist(
    schema: string,
    name: string,
    patterns: string[],
): boolean {
    const target = name.toLowerCase();
    const qualified = `${schema}.${name}`.toLowerCase();
    return patterns.some((pattern) => {
        const candidate = pattern.trim().toLowerCase();
        if (!candidate) return false;
        const hasSchema = candidate.includes(".");
        const value = hasSchema ? qualified : target;
        if (candidate.endsWith("*"))
            return value.startsWith(candidate.slice(0, -1));
        return value === candidate;
    });
}

export class ProcedureService {
    private readonly provider: ConfigProvider;

    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {
        this.provider = new ConfigProvider(context.config);
    }

    async requiresApproval(input: ProcedureExecInput): Promise<boolean> {
        const target = splitProcedure(input.procedure);
        const spec = this.context.registry.getSpec(input.connection);
        const selectedDatabase = input.database?.trim() || spec.database;
        if (
            target.database &&
            target.database.toLowerCase() !== selectedDatabase.toLowerCase()
        )
            return false;
        const lowerName = target.name.toLowerCase();
        if (HARD_DENY.has(lowerName) || lowerName.startsWith("xp_"))
            return false;
        if (
            !isProcedureAllowed(target.schema, target.name, this.context.config)
        )
            return false;

        const fullName = SqlText.qualify(target.schema, target.name);
        try {
            const result = await this.deps.reader.read(
                input.connection,
                input.database,
                `SELECT CASE
                   WHEN definition IS NULL THEN 1
                   WHEN definition LIKE '%DELETE%' OR definition LIKE '%TRUNCATE%'
                     OR definition LIKE '%DROP%' OR definition LIKE '%REMOVE%' THEN 1
                   ELSE 0
                 END AS requires_approval
                 FROM sys.sql_modules
                 WHERE object_id = OBJECT_ID(@fullName)`,
                { fullName },
                { maxRows: 1 },
            );
            return (
                result.rows.length === 0 ||
                Number(result.rows[0]?.requires_approval ?? 1) === 1
            );
        } catch (error) {
            this.context.logger.warn(
                "Could not inspect procedure definition; requiring approval",
                {
                    procedure: fullName,
                    error:
                        error instanceof Error ? error.message : String(error),
                },
            );
            return true;
        }
    }

    async execute(input: ProcedureExecInput) {
        const context = this.context;
        const spec = context.registry.getSpec(input.connection);
        const target = splitProcedure(input.procedure);
        const { database, schema, name } = target;
        if (
            !IDENTIFIER.test(schema) ||
            !IDENTIFIER.test(name) ||
            (database !== undefined && !IDENTIFIER.test(database))
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Invalid procedure name "${input.procedure}".`,
                {
                    hint: "Use letters, numbers and underscores, for example dbo.usp_example.",
                },
            );
        }

        const lowerName = name.toLowerCase();
        if (HARD_DENY.has(lowerName) || lowerName.startsWith("xp_")) {
            throw new AppError(
                "PERMISSION_DENIED",
                `Procedure "${name}" is never callable from this tool.`,
                {
                    hint: "Dynamic SQL and operating-system procedures are blocked outright.",
                },
            );
        }

        const selectedDatabase = input.database?.trim() || spec.database;
        if (
            database &&
            database.toLowerCase() !== selectedDatabase.toLowerCase()
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Procedure database "${database}" does not match the selected database "${selectedDatabase}".`,
                {
                    hint: "Select the database with the database argument, or use a two-part procedure name.",
                },
            );
        }

        if (!isProcedureAllowed(schema, name, context.config)) {
            throw new AppError(
                "PERMISSION_DENIED",
                `Procedure "${schema}.${name}" is not in MSSQL_MCP_ALLOWED_PROCEDURES.`,
                {
                    hint: `Currently allowed patterns: ${context.config.allowedProcedures.join(", ")}.`,
                },
            );
        }

        const paramNames = Object.entries(input.params ?? {}).map(([rawName]) =>
            rawName.replace(/^@/, ""),
        );
        for (const paramName of paramNames) {
            if (!IDENTIFIER.test(paramName)) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    `Invalid parameter name "${paramName}".`,
                    {
                        hint: "Use letters, numbers and underscores, for example p1 or fechaInicial.",
                    },
                );
            }
        }

        const call = buildProcedureCall(schema, name, paramNames);

        const maxRows = Numbers.clamp(
            input.maxRows,
            this.provider.effectiveMaxRows(spec),
            1,
            this.provider.effectiveMaxRows(spec),
        );
        const timeoutMs = Numbers.clamp(
            input.timeoutMs,
            spec.queryTimeoutMs,
            1,
            600000,
        );

        // The pool is closed in `finally`, so a failed rollback can never return a
        // connection with an open transaction to the shared pool.
        const acquired = await context.registry.acquireIsolated(
            input.connection,
            input.database,
        );
        const operation = `procedure_exec ${schema}.${name}`;
        let transaction: sql.Transaction | undefined;
        let begun = false;
        let beginAttempted = false;
        context.logger.debug("procedure_exec started", {
            connection: acquired.alias,
            database: acquired.database,
            procedure: `${schema}.${name}`,
            maxRows,
            timeoutMs,
        });

        try {
            transaction = RowStream.createTransaction(acquired.pool);
            RowStream.inheritDriver(acquired.pool, transaction);
            beginAttempted = true;
            await TransactionRunner.begin(transaction);
            begun = true;
            const initialState = await readTransactionState(
                transaction,
                timeoutMs,
            );
            const summary = await RowStream.collectRows(
                transaction,
                call,
                input.params,
                {
                    maxRows,
                    timeoutMs,
                    maxCellChars: context.config.limits.maxCellChars,
                    maxMemoryBytes:
                        context.config.limits.maxMemoryMb * 1024 * 1024,
                    cancelOnLimit: false,
                    logger: context.logger,
                },
            );

            // A procedure can COMMIT or ROLLBACK the caller's transaction, or commit
            // and start a fresh one. Compare the transaction identity, not just
            // @@TRANCOUNT, before claiming that a rollback is safe.
            let finalState: TransactionState;
            try {
                finalState = await readTransactionState(transaction, timeoutMs);
            } catch (error) {
                throw new AppError(
                    "QUERY_ERROR",
                    "The procedure changed or ended the MCP-managed transaction; its changes cannot be guaranteed to have been rolled back.",
                    {
                        hint: "Use a least-privilege read-only login or restrict the allowlist to reviewed read-only procedures.",
                        cause: error,
                    },
                );
            }
            if (transactionChanged(initialState, finalState)) {
                begun = false;
                throw new AppError(
                    "QUERY_ERROR",
                    "The procedure changed or ended the MCP-managed transaction; its changes cannot be guaranteed to have been rolled back.",
                    {
                        hint: "Use a least-privilege read-only login or restrict the allowlist to reviewed read-only procedures.",
                    },
                );
            }

            try {
                await TransactionRunner.rollback(transaction);
            } finally {
                begun = false;
            }

            const primary = RowStream.primaryResult(summary);
            context.logger.debug("procedure_exec completed", {
                connection: acquired.alias,
                procedure: `${schema}.${name}`,
                rowCount: primary.rows.length,
                rolledBack: true,
                elapsedMs: summary.elapsedMs,
            });

            return {
                connection: acquired.alias,
                database: acquired.database,
                procedure: `${schema}.${name}`,
                rolledBack: true,
                ...primary,
                rowCount: primary.rows.length,
                truncated: summary.truncated,
                rowsAffected: summary.rowsAffected,
                messages: summary.messages,
                elapsedMs: summary.elapsedMs,
            };
        } catch (error) {
            if (begun || beginAttempted) {
                await TransactionRunner.rollbackQuietly(
                    transaction!,
                    context.logger,
                    operation,
                );
            }
            context.logger.warn("procedure_exec failed", {
                procedure: `${schema}.${name}`,
                ...ErrorMapper.toPublicError(error),
            });
            throw ErrorMapper.mapSqlError(error);
        } finally {
            await TransactionRunner.closeQuietly(
                () => acquired.close(),
                context.logger,
                `${operation} isolated pool`,
            );
        }
    }
}
