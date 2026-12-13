import { AppError } from "./errors.js";

export type StatementKind = "read" | "dml" | "ddl" | "security" | "other";

export interface StatementInfo {
    keyword: string;
    kind: StatementKind;
    destructive: boolean;
    nonTransactional: boolean;
}

export interface SqlClassification {
    statements: StatementInfo[];
    isReadOnly: boolean;
    hasWrites: boolean;
    hasDataModification: boolean;
    hasPhysicalDelete: boolean;
    hasTransactionControl: boolean;
    hasExec: boolean;
    hasNoCount: boolean;
    destructive: boolean;
    nonTransactional: boolean;
}

export interface ClassifyOptions {
    /**
     * Read-only script mode: allow DECLARE/SET of variables and INSERT INTO a table
     * variable. Dynamic SQL stays blocked because EXEC is still forbidden.
     */
    allowVariables?: boolean;
}

const DML = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);
const DDL = new Set(["CREATE", "ALTER", "DROP", "TRUNCATE"]);
const SECURITY = new Set(["GRANT", "REVOKE", "DENY"]);
const OTHER_WRITE = new Set([
    "EXEC",
    "EXECUTE",
    "BACKUP",
    "RESTORE",
    "DBCC",
    "KILL",
    "SHUTDOWN",
    "RECONFIGURE",
    "BULK",
    "OPENROWSET",
    "OPENQUERY",
    "OPENDATASOURCE",
    "WAITFOR",
    "SET",
    "DECLARE",
    "BEGIN",
    "COMMIT",
    "ROLLBACK",
    "SAVE",
    "PRINT",
    "RAISERROR",
    "THROW",
]);

type VariableStatement = "declare" | "set" | "insert-into-variable";

/**
 * Statement classifier used by every execution path. It is a token/lexical
 * guard, not a T-SQL parser: database permissions remain the final control.
 */
export class SqlGuard {
    static classify(
        sql: string,
        options: ClassifyOptions = {},
    ): SqlClassification {
        if (!sql || sql.trim().length === 0) {
            throw new AppError("VALIDATION_ERROR", "SQL text cannot be empty.");
        }

        const sanitized = SqlGuard.sanitize(sql);
        const statements = sanitized
            .split(";")
            .map((statement) => statement.trim())
            .filter(Boolean)
            .map((statement) => SqlGuard.classifyStatement(statement, options));

        if (statements.length === 0) {
            throw new AppError("VALIDATION_ERROR", "SQL text cannot be empty.");
        }

        const tokens = SqlGuard.words(sanitized);
        const hasDataModification = tokens.some((token) => DML.has(token));
        const hasPhysicalDelete = tokens.some((token) =>
            ["DELETE", "TRUNCATE", "DROP", "REMOVE"].includes(token),
        );
        const hasTransactionControl = tokens.some((token) =>
            ["COMMIT", "ROLLBACK", "SAVE"].includes(token),
        );
        const hasExec = tokens.some(
            (token) => token === "EXEC" || token === "EXECUTE",
        );
        const hasNoCount = /\bSET\s+NOCOUNT\b/i.test(sanitized);

        return {
            statements,
            isReadOnly: statements.every(
                (statement) => statement.kind === "read",
            ),
            hasWrites: statements.some(
                (statement) => statement.kind !== "read",
            ),
            hasDataModification,
            hasPhysicalDelete,
            hasTransactionControl,
            hasExec,
            hasNoCount,
            destructive: statements.some((statement) => statement.destructive),
            nonTransactional: statements.some(
                (statement) => statement.nonTransactional,
            ),
        };
    }

    static assertReadOnly(
        sql: string,
        options: ClassifyOptions = {},
    ): SqlClassification {
        const classification = SqlGuard.classify(sql, options);
        if (!classification.isReadOnly) {
            throw new AppError(
                "PERMISSION_DENIED",
                "This tool only accepts read-only SQL.",
                {
                    hint: options.allowVariables
                        ? "Allowed: SELECT, WITH ... SELECT, and DECLARE/SET of variables or INSERT INTO a table variable. EXEC, DML and DDL are rejected."
                        : "Allowed: SELECT or WITH ... SELECT. EXEC, DML and DDL are rejected.",
                    details: { statements: classification.statements },
                },
            );
        }
        return classification;
    }

    static assertWritable(sql: string): SqlClassification {
        return SqlGuard.classify(sql);
    }

    private static writeWords(text: string): string[] {
        return SqlGuard.words(text).filter(
            (token) =>
                DML.has(token) ||
                DDL.has(token) ||
                SECURITY.has(token) ||
                OTHER_WRITE.has(token) ||
                token === "INTO",
        );
    }

    private static variableStatement(
        text: string,
    ): VariableStatement | undefined {
        if (/^DECLARE\s+@/i.test(text)) return "declare";
        if (/^SET\s+@/i.test(text)) return "set";
        if (/^INSERT\s+INTO\s+@/i.test(text)) return "insert-into-variable";
        return undefined;
    }

    private static realIntoCount(text: string): number {
        // Ignore table-variable names such as @into; count actual INTO clauses.
        return (text.match(/(?<!@)\bINTO\b/gi) ?? []).length;
    }

    private static isVariableOnlyStatement(
        text: string,
        kind: VariableStatement,
    ): boolean {
        const allowed =
            kind === "insert-into-variable"
                ? new Set(["INSERT", "INTO"])
                : new Set([kind === "declare" ? "DECLARE" : "SET"]);

        if (kind === "insert-into-variable") {
            // OUTPUT ... INTO can target a real table even when the INSERT target is a
            // table variable. A second INTO can also hide a SELECT INTO. Neither is
            // needed for the read-only script use case, so reject them conservatively.
            if (/\bOUTPUT\b/i.test(text)) return false;
            if (SqlGuard.realIntoCount(text) !== 1) return false;
        }

        return SqlGuard.writeWords(text).every((token) => allowed.has(token));
    }

    private static isNonTransactional(text: string): boolean {
        const tokens = SqlGuard.words(text);
        const first = tokens[0];
        if (!first) return false;
        if (
            [
                "BACKUP",
                "RESTORE",
                "RECONFIGURE",
                "KILL",
                "SHUTDOWN",
                "DBCC",
            ].includes(first)
        ) {
            return true;
        }
        if (!["CREATE", "ALTER", "DROP"].includes(first)) return false;
        const second = tokens[1];
        if (second === "DATABASE" || second === "LOGIN") return true;
        if (
            second === "SERVER" &&
            ["ROLE", "AUDIT", "CONFIGURATION"].includes(tokens[2] ?? "")
        ) {
            return true;
        }
        if (second === "AVAILABILITY" && tokens[2] === "GROUP") return true;
        if (second === "ENDPOINT") return true;
        return false;
    }

    private static sanitize(sql: string): string {
        let out = "";
        let index = 0;

        while (index < sql.length) {
            const current = sql[index]!;
            const next = sql[index + 1];

            if (current === "-" && next === "-") {
                index += 2;
                while (index < sql.length && sql[index] !== "\n") index++;
                out += " ";
                continue;
            }

            if (current === "/" && next === "*") {
                index += 2;
                let depth = 1;
                while (index < sql.length && depth > 0) {
                    if (sql[index] === "/" && sql[index + 1] === "*") {
                        depth++;
                        index += 2;
                    } else if (sql[index] === "*" && sql[index + 1] === "/") {
                        depth--;
                        index += 2;
                    } else {
                        index++;
                    }
                }
                out += " ";
                continue;
            }

            if (current === "'") {
                index++;
                while (index < sql.length) {
                    if (sql[index] === "'" && sql[index + 1] === "'") {
                        index += 2;
                    } else if (sql[index] === "'") {
                        index++;
                        break;
                    } else {
                        index++;
                    }
                }
                out += " ";
                continue;
            }

            if (current === "[") {
                index++;
                while (index < sql.length) {
                    if (sql[index] === "]" && sql[index + 1] === "]") {
                        index += 2;
                    } else if (sql[index] === "]") {
                        index++;
                        break;
                    } else {
                        index++;
                    }
                }
                out += " __IDENT__ ";
                continue;
            }

            if (current === '"') {
                index++;
                while (index < sql.length) {
                    if (sql[index] === '"' && sql[index + 1] === '"') {
                        index += 2;
                    } else if (sql[index] === '"') {
                        index++;
                        break;
                    } else {
                        index++;
                    }
                }
                out += " __IDENT__ ";
                continue;
            }

            out += current;
            index++;
        }

        return out;
    }

    private static words(text: string): string[] {
        // Ignore variable references such as @x or @into; their names are not SQL
        // keywords. This also keeps a table variable named @into from looking like
        // an INTO clause.
        return (text.match(/(?<!@)\b[A-Za-z_][A-Za-z0-9_]*/g) ?? []).map(
            (word) => word.toUpperCase(),
        );
    }

    private static firstWriteKeyword(text: string): string | undefined {
        const tokens = SqlGuard.words(text);
        return tokens.find(
            (token) =>
                DML.has(token) ||
                DDL.has(token) ||
                SECURITY.has(token) ||
                OTHER_WRITE.has(token) ||
                token === "INTO",
        );
    }

    private static classifyStatement(
        text: string,
        options: ClassifyOptions = {},
    ): StatementInfo {
        const trimmed = text.trim();
        const first = SqlGuard.words(trimmed)[0] ?? "";

        if (!first) {
            return {
                keyword: "UNKNOWN",
                kind: "other",
                destructive: true,
                nonTransactional: false,
            };
        }

        // NEXT VALUE FOR advances a sequence even when it appears inside SET,
        // DECLARE, a CTE or an INSERT INTO a table variable.
        if (/\bNEXT\s+VALUE\s+FOR\b/i.test(trimmed)) {
            return {
                keyword: "NEXT VALUE FOR",
                kind: "dml",
                destructive: false,
                nonTransactional: false,
            };
        }

        if (options.allowVariables === true) {
            const variable = SqlGuard.variableStatement(trimmed);
            if (
                variable &&
                SqlGuard.isVariableOnlyStatement(trimmed, variable)
            ) {
                return {
                    keyword: first,
                    kind: "read",
                    destructive: false,
                    nonTransactional: false,
                };
            }
        }

        const nonTransactional = SqlGuard.isNonTransactional(trimmed);

        if (first === "SELECT") {
            if (SqlGuard.realIntoCount(trimmed) > 0) {
                return {
                    keyword: "SELECT INTO",
                    kind: "ddl",
                    destructive: false,
                    nonTransactional: false,
                };
            }
            const forbidden = SqlGuard.firstWriteKeyword(trimmed);
            if (forbidden) {
                return SqlGuard.classifyWrite(forbidden, nonTransactional);
            }
            return {
                keyword: "SELECT",
                kind: "read",
                destructive: false,
                nonTransactional: false,
            };
        }

        if (first === "WITH") {
            const forbidden = SqlGuard.firstWriteKeyword(trimmed);
            if (forbidden) {
                return SqlGuard.classifyWrite(forbidden, nonTransactional);
            }
            return {
                keyword: "WITH",
                kind: "read",
                destructive: false,
                nonTransactional: false,
            };
        }

        return SqlGuard.classifyWrite(first, nonTransactional);
    }

    private static classifyWrite(
        keyword: string,
        nonTransactional: boolean,
    ): StatementInfo {
        if (DML.has(keyword)) {
            return {
                keyword,
                kind: "dml",
                destructive: keyword !== "INSERT",
                nonTransactional,
            };
        }
        if (DDL.has(keyword)) {
            return {
                keyword,
                kind: "ddl",
                destructive: keyword !== "CREATE",
                nonTransactional,
            };
        }
        if (SECURITY.has(keyword)) {
            return {
                keyword,
                kind: "security",
                destructive: true,
                nonTransactional,
            };
        }
        return { keyword, kind: "other", destructive: true, nonTransactional };
    }
}
