import { AppError } from "./errors.js";

/**
 * Lexical state at the start of a line of T-SQL. Only `normal` allows a batch
 * separator; the other states mean a comment, string or quoted identifier is open.
 */
type SqlLineState =
    | { kind: "normal" }
    | { kind: "blockComment"; depth: number }
    | { kind: "singleQuote" }
    | { kind: "bracket" }
    | { kind: "doubleQuote" };

/**
 * T-SQL text building and normalisation. Pure functions, so the class is a
 * namespace with a single spelling rather than a place to hold state.
 */
export class SqlText {
    static quoteIdent(name: string): string {
        if (typeof name !== "string" || name.trim().length === 0) {
            throw new AppError(
                "VALIDATION_ERROR",
                "SQL identifier cannot be empty.",
            );
        }
        if (name.length > 128 || name.includes("\0")) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Invalid SQL identifier "${name}".`,
            );
        }
        return `[${name.replace(/]/g, "]]")}]`;
    }

    static qualify(schema: string | undefined, name: string): string {
        return `${SqlText.quoteIdent(schema ?? "dbo")}.${SqlText.quoteIdent(name)}`;
    }

    static objectIdLiteral(schema: string | undefined, name: string): string {
        return SqlText.qualify(schema, name);
    }

    static quoteLiteral(value: string): string {
        return `N'${value.replace(/'/g, "''")}'`;
    }

    /**
     * The SSMS batch separator, alone on its line: `GO`, `GO 5`, `GO -- note`, or `GO`
     * followed by one closed block comment. It is only tried while the scanner is in
     * the `normal` state, so a `GO` inside a comment, a string literal or a quoted
     * identifier never separates batches.
     */
    private static readonly BATCH_SEPARATOR =
        /^\s*GO(?:\s+(\d+))?\s*(?:(?:--.*)|(?:\/\*.*?\*\/))?\s*$/i;

    /**
     * `GO;` and `GO n;` are not separators: Microsoft documents the semicolon as invalid
     * after `GO` ("Do not use a semicolon as a statement terminator after GO"), so they
     * are rejected instead of being sent, where the server would report the missing
     * procedure `GO` (error 2812) and hide the real mistake. The repetition count is
     * accepted here only so its semicolon is caught too; `GO n` with n other than 1 is
     * still rejected by `assertSingleBatch`.
     */
    private static readonly SEMICOLON_AFTER_GO = /^\s*GO(?:\s+\d+)?\s*;/i;

    /**
     * Splits a script on SSMS batch separators (`GO`, `GO -- note`, `GO` plus a closed
     * block comment) into the batches that must be sent one by one: a `CREATE VIEW` or
     * `CREATE PROCEDURE` has to open its own batch. The separator rule is the same one
     * `normalizeBatch` uses; empty segments are dropped. A separator line only counts
     * when the scanner reaches it in the `normal` state, so `GO` inside a block comment,
     * a string literal or a quoted identifier stays in its batch. `GO n` with n other
     * than 1 stays rejected because repeating a batch changes the affected-row count and
     * the caller cannot see it. A `GO;` or `GO n;` line is rejected with a hint that
     * cites the rule, because Microsoft forbids the semicolon there.
     */
    static splitBatches(sqlText: string): string[] {
        const batches: string[] = [];
        let lines: string[] = [];
        let state: SqlLineState = { kind: "normal" };
        for (const line of sqlText.split(/\r?\n/)) {
            // Only a line that starts outside a comment or literal can hold the client
            // command, so the check shares the separator's `normal` gate. It runs first
            // so `GO;` and `GO n;` never reach the server as the unknown procedure `GO`.
            if (
                state.kind === "normal" &&
                SqlText.SEMICOLON_AFTER_GO.test(line)
            ) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "GO must not be followed by a semicolon.",
                    {
                        hint: "Write GO on its own line. Microsoft documents the semicolon as invalid after GO; the batch separator is a client command, not a T-SQL statement.",
                    },
                );
            }
            // The rule is the whole line, so a separator is only possible when the
            // previous lines left no comment or literal open.
            const separator =
                state.kind === "normal"
                    ? SqlText.BATCH_SEPARATOR.exec(line)
                    : null;
            if (separator) {
                SqlText.assertSingleBatch(separator);
                SqlText.collectBatch(batches, lines);
                lines = [];
                // A separator line holds at most a closed comment, so the state stays
                // `normal`; it is dropped instead of being scanned.
                continue;
            }
            lines.push(line);
            state = SqlText.nextLineState(line, state);
        }
        SqlText.collectBatch(batches, lines);
        return batches;
    }

    /**
     * Removes SSMS batch separators (`GO`, `GO 5`, `GO -- note`, `GO` plus a closed block
     * comment) so a script can be sent as a single T-SQL batch. A `GO` inside a comment,
     * a string literal or a quoted identifier is not a separator and is kept as written.
     */
    static normalizeBatch(sqlText: string): string {
        // Trimming happens per segment inside `splitBatches`, so the joined result is
        // trimmed too and both methods share one separator rule.
        return SqlText.splitBatches(sqlText).join("\n");
    }

    /**
     * One left-to-right pass over a line. The returned state carries to the next line,
     * so a comment or literal left open continues there: T-SQL allows both to span
     * lines. `--` only ends the line outside a comment or literal.
     */
    private static nextLineState(
        line: string,
        state: SqlLineState,
    ): SqlLineState {
        let index = 0;
        while (index < line.length) {
            const char = line[index] ?? "";
            const next = line[index + 1] ?? "";
            switch (state.kind) {
                case "normal":
                    if (char === "-" && next === "-") return state;
                    if (char === "/" && next === "*") {
                        state = { kind: "blockComment", depth: 1 };
                        index += 2;
                        continue;
                    }
                    if (char === "'") state = { kind: "singleQuote" };
                    else if (char === "[") state = { kind: "bracket" };
                    else if (char === '"') state = { kind: "doubleQuote" };
                    index += 1;
                    continue;
                case "blockComment":
                    // T-SQL block comments nest, so the depth counts opens minus closes.
                    if (char === "/" && next === "*") {
                        state = {
                            kind: "blockComment",
                            depth: state.depth + 1,
                        };
                        index += 2;
                        continue;
                    }
                    if (char === "*" && next === "/") {
                        state =
                            state.depth > 1
                                ? {
                                      kind: "blockComment",
                                      depth: state.depth - 1,
                                  }
                                : { kind: "normal" };
                        index += 2;
                        continue;
                    }
                    index += 1;
                    continue;
                case "singleQuote":
                    // `''` is one literal quote and keeps the string open.
                    if (char === "'" && next === "'") {
                        index += 2;
                        continue;
                    }
                    if (char === "'") state = { kind: "normal" };
                    index += 1;
                    continue;
                case "bracket":
                    if (char === "]") state = { kind: "normal" };
                    index += 1;
                    continue;
                case "doubleQuote":
                    if (char === '"') state = { kind: "normal" };
                    index += 1;
                    continue;
            }
        }
        return state;
    }

    private static assertSingleBatch(separator: RegExpExecArray): void {
        // `GO 0` would run the batch zero times and silently drop it, so anything but
        // an explicit 1 is rejected.
        if (Number(separator[1] ?? 1) !== 1) {
            throw new AppError(
                "VALIDATION_ERROR",
                "GO n with n other than 1 is not supported. Use separate tool calls for repeated batches.",
            );
        }
    }

    private static collectBatch(batches: string[], lines: string[]): void {
        const batch = lines.join("\n").trim();
        if (batch.length > 0) {
            batches.push(batch);
        }
    }

    static normalizeObjectName(
        schema: string | undefined,
        name: string,
    ): { schema: string; name: string } {
        const cleanName = name.trim();
        if (!cleanName) {
            throw new AppError("VALIDATION_ERROR", "Object name is required.");
        }
        // Clients usually write "schema.name" in one field; accept it instead of
        // resolving it against the default schema and reporting NOT_FOUND later.
        const parts = cleanName.split(".");
        if (parts.length > 2) {
            throw new AppError(
                "VALIDATION_ERROR",
                `"${cleanName}" has more than two parts.`,
                {
                    hint: "Pass schema and name separately; the database is chosen with the database argument.",
                },
            );
        }
        const explicitSchema = schema?.trim();
        const hasPrefix = parts.length === 2;
        const prefixedSchema = hasPrefix ? (parts[0] ?? "").trim() : "";
        const resolvedSchema = (
            hasPrefix ? prefixedSchema : explicitSchema || "dbo"
        ).trim();
        const resolvedName = (hasPrefix ? (parts[1] ?? "") : cleanName).trim();
        if (!resolvedSchema || !resolvedName) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Schema and object name are required.",
            );
        }
        if (
            hasPrefix &&
            explicitSchema &&
            explicitSchema.toLowerCase() !== resolvedSchema.toLowerCase()
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                `name says schema "${resolvedSchema}" but schema is "${explicitSchema}".`,
                {
                    hint: "Drop the schema prefix from name, or pass the same schema.",
                },
            );
        }
        if (resolvedSchema.includes("\0") || resolvedName.includes("\0")) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Schema and object name cannot contain null characters.",
            );
        }
        return { schema: resolvedSchema, name: resolvedName };
    }

    static typeCodeSql(type: string | undefined): string {
        if (!type || type === "all") return "";
        const map: Record<string, string[]> = {
            table: ["U"],
            view: ["V"],
            procedure: ["P", "PC"],
            function: ["FN", "IF", "TF", "FS", "FT"],
            trigger: ["TR"],
            synonym: ["SN"],
            sequence: ["SO"],
            constraint: ["C", "D", "F", "PK", "UQ"],
        };
        const codes = map[type];
        if (!codes) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Unknown object type "${type}".`,
            );
        }
        return `AND o.type IN (${codes.map((code) => `'${code}'`).join(", ")})`;
    }
}
