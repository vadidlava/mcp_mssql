export type ErrorCode =
    | "CONFIG_ERROR"
    | "CONNECTION_ERROR"
    | "PERMISSION_DENIED"
    | "VALIDATION_ERROR"
    | "QUERY_ERROR"
    | "TIMEOUT"
    | "CANCELLED"
    | "NOT_FOUND"
    | "LIMIT_EXCEEDED"
    | "TXN_UNCERTAIN"
    | "INTERNAL_ERROR";

export interface PublicError {
    code: ErrorCode;
    message: string;
    hint?: string;
}

export class AppError extends Error {
    readonly code: ErrorCode;
    readonly hint?: string;
    readonly details?: unknown;

    constructor(
        code: ErrorCode,
        message: string,
        options?: { hint?: string; details?: unknown; cause?: unknown },
    ) {
        super(
            message,
            options?.cause === undefined ? undefined : { cause: options.cause },
        );
        this.name = "AppError";
        this.code = code;
        this.hint = options?.hint;
        this.details = options?.details;
    }
}

interface SqlErrorInfo {
    code?: string;
    number?: number;
    message?: string;
}

/** Structured SQL Server diagnostic for tools that report an error as a result. */
export interface SqlErrorDetails {
    number?: number;
    message: string;
    line?: number;
    severity?: number;
    state?: number;
}

/**
 * Translates driver and SQL Server failures into the public error contract.
 * Pure and stateless: the class only groups the mapping rules in one place.
 */
export class ErrorMapper {
    static isAppError(error: unknown): error is AppError {
        return error instanceof AppError;
    }

    private static sqlErrorInfo(error: unknown): SqlErrorInfo {
        if (!error || typeof error !== "object") return {};
        const candidate = error as {
            code?: unknown;
            number?: unknown;
            message?: unknown;
            originalError?: { info?: { message?: unknown; number?: unknown } };
        };
        return {
            code:
                typeof candidate.code === "string" ? candidate.code : undefined,
            number:
                typeof candidate.number === "number"
                    ? candidate.number
                    : typeof candidate.originalError?.info?.number === "number"
                      ? candidate.originalError.info.number
                      : undefined,
            message:
                typeof candidate.message === "string"
                    ? candidate.message
                    : typeof candidate.originalError?.info?.message === "string"
                      ? candidate.originalError.info.message
                      : undefined,
        };
    }

    /**
     * Detects the error a driver raises when it aborts a batch because the client
     * sent an attention. SQL Server answers with error 3980 ("The request failed
     * to run because the batch is aborted"); the message is matched as a fallback
     * for drivers/servers that do not surface the number.
     */
    static isAbortError(error: unknown): boolean {
        const info = ErrorMapper.sqlErrorInfo(error);
        if (info.code !== undefined && info.code !== "EREQUEST") return false;
        if (info.number === 3980) return true;
        return (
            info.message !== undefined &&
            /batch is aborted|operation cancel/i.test(info.message)
        );
    }

    /**
     * Structured server diagnostic (`number`, `line`, `severity`, `state`) for tools
     * that return a compile error instead of throwing. Transport and timeout failures
     * carry no error number, so the caller must still map those with `mapSqlError`.
     */
    static sqlErrorDetails(error: unknown): SqlErrorDetails {
        const candidate =
            error && typeof error === "object"
                ? (error as {
                      number?: unknown;
                      lineNumber?: unknown;
                      class?: unknown;
                      state?: unknown;
                      message?: unknown;
                      originalError?: {
                          info?: {
                              number?: unknown;
                              lineNumber?: unknown;
                              class?: unknown;
                              state?: unknown;
                              message?: unknown;
                          };
                      };
                  })
                : {};
        const info = candidate.originalError?.info;
        const number = ErrorMapper.firstNumber(candidate.number, info?.number);
        const line = ErrorMapper.firstNumber(
            candidate.lineNumber,
            info?.lineNumber,
        );
        const severity = ErrorMapper.firstNumber(candidate.class, info?.class);
        const state = ErrorMapper.firstNumber(candidate.state, info?.state);
        const message =
            typeof candidate.message === "string"
                ? candidate.message
                : typeof info?.message === "string"
                  ? info.message
                  : "SQL Server returned an error.";
        return {
            ...(number === undefined ? {} : { number }),
            message,
            ...(line === undefined ? {} : { line }),
            ...(severity === undefined ? {} : { severity }),
            ...(state === undefined ? {} : { state }),
        };
    }

    static mapSqlError(error: unknown): AppError {
        if (ErrorMapper.isAppError(error)) return error;

        const info = ErrorMapper.sqlErrorInfo(error);
        const code = info.code;
        const message = info.message ?? "SQL Server returned an error.";
        const number = info.number;

        if (code === "ECANCEL" || code === "ECANCELED") {
            return new AppError("CANCELLED", "The SQL request was cancelled.", {
                cause: error,
            });
        }
        if (code === "ETIMEOUT" || code === "ETIMEDOUT") {
            return new AppError(
                "TIMEOUT",
                "The SQL request exceeded its timeout.",
                {
                    hint: "Increase MSSQL_QUERY_TIMEOUT_MS or use export_start for long-running reads.",
                    cause: error,
                },
            );
        }
        // The only source of a client-side abort in this server is the driver
        // requestTimeout (or an intentional row-limit cancel, suppressed by the
        // caller). Report it as TIMEOUT, not as a SQL error.
        if (ErrorMapper.isAbortError(error)) {
            return new AppError(
                "TIMEOUT",
                "The SQL request exceeded its timeout.",
                {
                    hint: "Increase MSSQL_QUERY_TIMEOUT_MS or use export_start for long-running reads.",
                    cause: error,
                },
            );
        }
        if (
            code === "ELOGIN" ||
            code === "EINSTLOOKUP" ||
            code === "ENOTOPEN" ||
            code === "ECONNCLOSED" ||
            code === "ESOCKET" ||
            code === "ECONNREFUSED" ||
            code === "ECONNRESET" ||
            code === "ENOTFOUND" ||
            code === "EHOSTUNREACH"
        ) {
            return new AppError("CONNECTION_ERROR", message, {
                hint: "Check the server, port, database, credentials and TLS settings.",
                cause: error,
            });
        }
        if (number === 4060) {
            return new AppError("CONNECTION_ERROR", message, {
                hint: "The login cannot open the requested database. Check the database name and permissions.",
                cause: error,
            });
        }
        if (
            number === 229 ||
            number === 230 ||
            number === 262 ||
            number === 300
        ) {
            return new AppError("PERMISSION_DENIED", message, {
                hint: "The SQL login does not have permission for this operation.",
                cause: error,
            });
        }
        if (number === 208 || number === 2812) {
            return new AppError("NOT_FOUND", message, {
                hint: "Check the schema and object name, or use objects_search.",
                cause: error,
            });
        }

        return new AppError("QUERY_ERROR", message, {
            hint: number ? `SQL Server error number: ${number}` : undefined,
            cause: error,
        });
    }

    private static firstNumber(...values: unknown[]): number | undefined {
        return values.find(
            (value): value is number => typeof value === "number",
        );
    }

    static toPublicError(error: unknown): PublicError {
        const mapped = ErrorMapper.isAppError(error)
            ? error
            : ErrorMapper.mapSqlError(error);
        return {
            code: mapped.code,
            message: mapped.message,
            ...(mapped.hint ? { hint: mapped.hint } : {}),
        };
    }
}
