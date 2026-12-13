import { AppError } from "./errors.js";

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
     * Removes SSMS batch separators (`GO`, `GO 5`, `GO -- note`) so a script can be sent
     * as a single T-SQL batch. A `GO` inside a string literal is not supported.
     */
    static normalizeBatch(sqlText: string): string {
        const lines: string[] = [];
        for (const line of sqlText.split(/\r?\n/)) {
            const separator = /^\s*GO(?:\s+(\d+))?\s*(?:--.*)?$/i.exec(line);
            if (!separator) {
                lines.push(line);
                continue;
            }
            if (Number(separator[1] ?? 1) > 1) {
                throw new AppError(
                    "VALIDATION_ERROR",
                    "GO n with n greater than 1 is not supported. Use separate tool calls for repeated batches.",
                );
            }
        }
        return lines.join("\n").trim();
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
