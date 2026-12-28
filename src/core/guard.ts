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
    /**
     * Some statement runs a batch the guard cannot read: `EXEC(<expression>)`,
     * `EXEC @variable` or the delimited variable `EXEC [@variable]`, with or
     * without a space, and an `EXEC` whose target is a never-callable procedure
     * (`EXEC sp_executesql @s`, `EXEC xp_cmdshell ...`). The guard sees the `EXEC`
     * token but not the string the statement will run, so the form alone turns
     * this on (fail closed, like every other opaque construct). A literal
     * qualified name (`EXEC dbo.usp_example`) keeps its identity visible and
     * stays out. A delimited literal name (`EXEC [usp_example]`) is
     * indistinguishable from a delimited variable after `sanitize`, so it fires
     * too — an accepted false positive.
     */
    hasDynamicExec: boolean;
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
    /**
     * Allow OPENQUERY(server, 'query') inside SELECT/WITH when the inner query is a
     * single read-only statement. Defaults to false.
     */
    allowOpenQuery?: boolean;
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

/**
 * Procedures that are never callable: the dynamic SQL entry points, the metadata
 * cursors that run a statement once per database or table, and the OLE Automation
 * and shell helpers that reach the operating system. An `EXEC` whose target is one
 * of them reads as opaque: the batch it will run cannot be inspected, so it drives
 * `hasDynamicExec`.
 */
export const NEVER_CALLABLE_PROCEDURES = new Set([
    "sp_execute",
    "sp_execute_external_script",
    "sp_executesql",
    "sp_msforeachdb",
    "sp_msforeachtable",
    "sp_oacreate",
    "sp_oadestroy",
    "sp_oagetproperty",
    "sp_oamethod",
    "sp_oasetproperty",
    "sp_prepare",
    "sp_prepexec",
    "sp_prepexecrpc",
    "sp_unprepare",
    "xp_cmdshell",
]);

type VariableStatement = "declare" | "set" | "insert-into-variable";

type GuardToken =
    | { type: "word"; value: string; start: number; end: number }
    | { type: "quoted"; value: string; start: number; end: number }
    | { type: "string"; value: string; start: number; end: number }
    | { type: "punct"; value: string; start: number; end: number }
    | { type: "other"; value: string; start: number; end: number };

/**
 * Words that make an OPENQUERY inner query anything other than a single read.
 * Checked as whole identifiers outside literals and comments.
 */
const OPENQUERY_BODY_FORBIDDEN = new Set([
    "INSERT",
    "UPDATE",
    "DELETE",
    "MERGE",
    "CREATE",
    "ALTER",
    "DROP",
    "TRUNCATE",
    "RENAME",
    "GRANT",
    "REVOKE",
    "DENY",
    "EXEC",
    "EXECUTE",
    "CALL",
    "BEGIN",
    "DECLARE",
    "COMMIT",
    "ROLLBACK",
    "SAVE",
    "SAVEPOINT",
    "INTO",
    "WAITFOR",
    "OPENQUERY",
    "OPENROWSET",
    "OPENDATASOURCE",
    "BULK",
    "NEXTVAL",
]);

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
        const originalStatements =
            options.allowOpenQuery === true
                ? SqlGuard.splitStatements(sql)
                : [];
        const statements = sanitized
            .split(";")
            .map((statement, index) => ({
                statement: statement.trim(),
                original: originalStatements[index] ?? statement,
            }))
            .filter(({ statement }) => statement.length > 0)
            .map(({ statement, original }) =>
                SqlGuard.classifyStatement(statement, original, options),
            );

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
        // Same lexical discipline as hasExec above: one scan over the sanitized
        // text, where comments, literals and quoted identifiers are already gone.
        // It fires on the form (`EXEC` next to `(`, `@` or a delimited identifier
        // such as `[@sql]`) and on a never-callable target (`EXEC sp_executesql`),
        // never on the string contents, so the split `EXEC('DE' + 'LETE ...')` and
        // the invisible `EXEC @sql` both count, while the string `'EXEC(@x)'` in a
        // SELECT does not.
        const hasDynamicExec = SqlGuard.hasDynamicExecForm(sanitized);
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
            hasDynamicExec,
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

    /**
     * A tool that enables SET NOEXEC or SET PARSEONLY before sending the batch
     * must not let the script turn it off. Comments and literals are ignored,
     * like every other guard decision.
     */
    static assertNoCompileOverride(
        sql: string,
        hint = "The tool controls compilation itself; a script cannot change that setting.",
    ): void {
        if (/\bSET\s+(?:NOEXEC|PARSEONLY)\b/i.test(SqlGuard.sanitize(sql))) {
            throw new AppError(
                "VALIDATION_ERROR",
                "SET NOEXEC and SET PARSEONLY are not allowed here.",
                { hint },
            );
        }
    }

    /**
     * True for a procedure name the guard never treats as a visible target: an
     * exact entry of the never-callable denylist or the `xp_*` prefix.
     */
    static isNeverCallable(name: string): boolean {
        const lower = name.toLowerCase();
        return NEVER_CALLABLE_PROCEDURES.has(lower) || lower.startsWith("xp_");
    }

    /**
     * A dynamic `EXEC` runs a batch the guard cannot read, so the flag fires on
     * the form, fail closed, never on the string contents. The scan runs over the
     * sanitized text, where comments and literals are gone and a delimited
     * identifier `[...]` or `"..."` is `__IDENT__`: that covers `EXEC(<expression>)`,
     * `EXEC @variable` and the delimited variable `EXEC [@variable]` with the same
     * view the rest of the guard uses. A delimited literal name (`EXEC [usp_example]`)
     * is indistinguishable from the variable at this layer, so it fires too — an
     * accepted false positive. An `EXEC` whose target is a never-callable procedure
     * (`EXEC sp_executesql @s`, `EXEC xp_cmdshell ...`) is opaque the same way: the
     * target is visible but the batch it will run is not. The scan of that target
     * also tolerates whitespace around the dot of a qualified name (`EXEC dbo .
     * sp_executesql @s` fires exactly like the compact spelling), so spacing cannot
     * hide the denylist entry from the flag.
     */
    private static hasDynamicExecForm(sanitized: string): boolean {
        if (/\bEXEC(?:UTE)?\s*(?:\(|@|__IDENT__)/i.test(sanitized)) return true;
        for (const match of sanitized.matchAll(
            /\bEXEC(?:UTE)?\s+((?:[A-Za-z_][A-Za-z0-9_]*\s*\.\s*)*)?([A-Za-z_][A-Za-z0-9_]*)/gi,
        )) {
            if (SqlGuard.isNeverCallable(match[2]!)) return true;
        }
        return false;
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

    private static tokenize(sql: string): GuardToken[] {
        const tokens: GuardToken[] = [];
        let index = 0;

        while (index < sql.length) {
            const current = sql[index]!;
            const next = sql[index + 1];

            if (/\s/.test(current)) {
                index++;
                continue;
            }

            if (current === "-" && next === "-") {
                index += 2;
                while (index < sql.length && sql[index] !== "\n") index++;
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
                continue;
            }

            if (current === "'") {
                const start = index;
                index++;
                let value = "";
                while (index < sql.length) {
                    if (sql[index] === "'" && sql[index + 1] === "'") {
                        value += "'";
                        index += 2;
                    } else if (sql[index] === "'") {
                        index++;
                        break;
                    } else {
                        value += sql[index];
                        index++;
                    }
                }
                tokens.push({ type: "string", value, start, end: index });
                continue;
            }

            if (current === "[" || current === '"') {
                const start = index;
                const closer = current === "[" ? "]" : '"';
                index++;
                let value = "";
                while (index < sql.length) {
                    if (sql[index] === closer && sql[index + 1] === closer) {
                        value += closer;
                        index += 2;
                    } else if (sql[index] === closer) {
                        index++;
                        break;
                    } else {
                        value += sql[index];
                        index++;
                    }
                }
                tokens.push({ type: "quoted", value, start, end: index });
                continue;
            }

            if (/[A-Za-z_@]/.test(current)) {
                const start = index;
                index++;
                while (
                    index < sql.length &&
                    /[A-Za-z0-9_@]/.test(sql[index]!)
                ) {
                    index++;
                }
                tokens.push({
                    type: "word",
                    value: sql.slice(start, index),
                    start,
                    end: index,
                });
                continue;
            }

            if ("(),;".includes(current)) {
                tokens.push({
                    type: "punct",
                    value: current,
                    start: index,
                    end: index + 1,
                });
                index++;
                continue;
            }

            tokens.push({
                type: "other",
                value: current,
                start: index,
                end: index + 1,
            });
            index++;
        }

        return tokens;
    }

    private static splitStatements(sql: string): string[] {
        const tokens = SqlGuard.tokenize(sql);
        const statements: string[] = [];
        let start = 0;
        for (const token of tokens) {
            if (token.type === "punct" && token.value === ";") {
                statements.push(sql.slice(start, token.start));
                start = token.end;
            }
        }
        statements.push(sql.slice(start));
        return statements;
    }

    private static openQueryError(reason: string): AppError {
        return new AppError(
            "PERMISSION_DENIED",
            `OPENQUERY rejected: ${reason}.`,
            {
                hint: "Allowed form: OPENQUERY(server, '<single SELECT or WITH query>') with a simple linked-server name and a string literal. Variables, concatenation and ';' are not allowed; OPENROWSET and OPENDATASOURCE remain rejected.",
            },
        );
    }

    private static validateOpenQueryCalls(statement: string): void {
        const tokens = SqlGuard.tokenize(statement);

        for (let index = 0; index < tokens.length; index++) {
            const token = tokens[index]!;
            if (
                token.type !== "word" ||
                token.value.toUpperCase() !== "OPENQUERY"
            ) {
                continue;
            }

            const open = tokens[index + 1];
            if (open?.type !== "punct" || open.value !== "(") {
                throw SqlGuard.openQueryError(
                    "OPENQUERY must be called as OPENQUERY(server, 'query')",
                );
            }

            const server = tokens[index + 2];
            if (!server) {
                throw SqlGuard.openQueryError("unterminated OPENQUERY call");
            }
            const serverIsIdentifier =
                (server.type === "word" &&
                    /^[A-Za-z_][A-Za-z0-9_]*$/.test(server.value)) ||
                (server.type === "quoted" && server.value.length > 0);
            if (!serverIsIdentifier) {
                throw SqlGuard.openQueryError(
                    "linked server must be a simple unqualified identifier",
                );
            }

            const afterServer = tokens[index + 3];
            if (!afterServer) {
                throw SqlGuard.openQueryError("unterminated OPENQUERY call");
            }
            if (afterServer.type !== "punct" || afterServer.value !== ",") {
                if (
                    (afterServer.type === "other" &&
                        afterServer.value === ".") ||
                    (afterServer.type === "punct" && afterServer.value === "(")
                ) {
                    throw SqlGuard.openQueryError(
                        "linked server must be a simple unqualified identifier",
                    );
                }
                throw SqlGuard.openQueryError(
                    "expected two arguments: OPENQUERY(server, 'query')",
                );
            }

            const query = tokens[index + 4];
            if (!query) {
                throw SqlGuard.openQueryError("unterminated OPENQUERY call");
            }
            if (query.type !== "string") {
                throw SqlGuard.openQueryError(
                    "inner query must be a single string literal, not a variable or expression",
                );
            }

            const close = tokens[index + 5];
            if (!close) {
                throw SqlGuard.openQueryError(
                    "unterminated OPENQUERY call (missing closing parenthesis)",
                );
            }
            if (close.type === "punct" && close.value === ",") {
                throw SqlGuard.openQueryError(
                    "OPENQUERY accepts exactly two arguments",
                );
            }
            if (close.type === "other" && close.value === "+") {
                throw SqlGuard.openQueryError(
                    "inner query must be a single string literal (no concatenation)",
                );
            }
            if (close.type !== "punct" || close.value !== ")") {
                throw SqlGuard.openQueryError(
                    "expected a closing parenthesis after the inner query",
                );
            }

            SqlGuard.validateOpenQueryBody(query.value);
            index += 5;
        }
    }

    private static validateOpenQueryBody(body: string): void {
        const tokens = SqlGuard.tokenize(body);

        for (let index = 0; index < tokens.length; index++) {
            const token = tokens[index]!;
            if (token.type === "word") {
                const upper = token.value.toUpperCase();
                const following = tokens[index + 1];
                if (
                    (upper === "Q" || upper === "NQ") &&
                    following?.type === "string" &&
                    following.start === token.end
                ) {
                    throw SqlGuard.openQueryError(
                        "Oracle alternative quoting (q'...') is not supported",
                    );
                }
                if (OPENQUERY_BODY_FORBIDDEN.has(upper)) {
                    throw SqlGuard.openQueryError(
                        `forbidden keyword ${upper} in the inner query`,
                    );
                }
            }
            if (token.type === "punct" && token.value === ";") {
                throw SqlGuard.openQueryError(
                    "semicolons (;) are not allowed in the inner query",
                );
            }
        }

        const first = tokens[0];
        if (!first) {
            throw SqlGuard.openQueryError("the inner query is empty");
        }
        if (
            first.type !== "word" ||
            (first.value.toUpperCase() !== "SELECT" &&
                first.value.toUpperCase() !== "WITH")
        ) {
            throw SqlGuard.openQueryError(
                "the inner query must start with SELECT or WITH",
            );
        }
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

    private static firstWriteKeyword(
        text: string,
        allowOpenQuery = false,
    ): string | undefined {
        const tokens = SqlGuard.words(text);
        return tokens.find(
            (token) =>
                DML.has(token) ||
                DDL.has(token) ||
                SECURITY.has(token) ||
                (OTHER_WRITE.has(token) &&
                    !(allowOpenQuery && token === "OPENQUERY")) ||
                token === "INTO",
        );
    }

    private static classifyStatement(
        text: string,
        original: string,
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
        const allowOpenQuery = options.allowOpenQuery === true;

        if (allowOpenQuery && (first === "SELECT" || first === "WITH")) {
            SqlGuard.validateOpenQueryCalls(original);
        }

        if (first === "SELECT") {
            if (SqlGuard.realIntoCount(trimmed) > 0) {
                return {
                    keyword: "SELECT INTO",
                    kind: "ddl",
                    destructive: false,
                    nonTransactional: false,
                };
            }
            const forbidden = SqlGuard.firstWriteKeyword(
                trimmed,
                allowOpenQuery,
            );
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
            const forbidden = SqlGuard.firstWriteKeyword(
                trimmed,
                allowOpenQuery,
            );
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
