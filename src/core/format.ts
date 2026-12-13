import { once } from "node:events";
import type { Writable } from "node:stream";

export interface JsonSafeOptions {
    maxStringChars?: number;
    bufferMode?: "truncate" | "base64";
}

const TRUNCATION_SUFFIX = "…[truncated]";

/**
 * Serialisation and size fitting for tool responses and exports.
 *
 * Pure transforms are static. The instance holds the response character budget,
 * so `serialize`/`truncate` cannot drift from the configured limit.
 */
export class ResultFormatter {
    constructor(private readonly maxChars: number) {}

    static jsonSafe(value: unknown, options: JsonSafeOptions = {}): unknown {
        const { maxStringChars, bufferMode = "truncate" } = options;

        if (typeof value === "string") {
            if (maxStringChars !== undefined && value.length > maxStringChars) {
                return value.slice(0, maxStringChars) + TRUNCATION_SUFFIX;
            }
            return value;
        }

        if (typeof value === "bigint") return value.toString();
        if (typeof value === "number")
            return Number.isFinite(value) ? value : null;
        if (value === undefined) return null;
        if (value === null) return null;
        if (typeof value === "boolean") return value;
        if (value instanceof Date) return value.toISOString();

        if (Buffer.isBuffer(value)) {
            if (bufferMode === "base64") return value.toString("base64");
            if (value.length <= 4096) return value.toString("base64");
            return {
                type: "binary",
                length: value.length,
                base64Omitted: true,
            };
        }

        if (value instanceof Uint8Array) {
            return ResultFormatter.jsonSafe(Buffer.from(value), options);
        }

        if (Array.isArray(value)) {
            return value.map((item) => ResultFormatter.jsonSafe(item, options));
        }

        if (typeof value === "object") {
            const result: Record<string, unknown> = Object.create(
                null,
            ) as Record<string, unknown>;
            for (const [key, item] of Object.entries(
                value as Record<string, unknown>,
            )) {
                result[key] = ResultFormatter.jsonSafe(item, options);
            }
            return result;
        }

        return String(value);
    }

    static normalizeRow(
        row: Record<string, unknown>,
        maxCellChars?: number,
    ): { row: Record<string, unknown>; truncatedCells: number } {
        let truncatedCells = 0;
        const normalized: Record<string, unknown> = Object.create(
            null,
        ) as Record<string, unknown>;

        for (const [key, value] of Object.entries(row)) {
            if (
                typeof value === "string" &&
                maxCellChars !== undefined &&
                value.length > maxCellChars
            ) {
                normalized[key] =
                    value.slice(0, maxCellChars) + TRUNCATION_SUFFIX;
                truncatedCells++;
            } else {
                normalized[key] = ResultFormatter.jsonSafe(value, {
                    maxStringChars: maxCellChars,
                });
            }
        }

        return { row: normalized, truncatedCells };
    }

    static fitRowsToChars<T>(
        rows: T[],
        maxChars: number,
        wrap: (rows: T[], truncated: boolean) => unknown,
    ): { rows: T[]; truncated: boolean } {
        let low = 0;
        let high = rows.length;
        let best = 0;

        while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            const candidate = JSON.stringify(
                ResultFormatter.jsonSafe(
                    wrap(rows.slice(0, middle), middle < rows.length),
                ),
            );
            if (candidate.length <= maxChars) {
                best = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return { rows: rows.slice(0, best), truncated: best < rows.length };
    }

    static fitResultSetsToChars<TSet extends { rows: unknown[] }>(
        sets: TSet[],
        maxChars: number,
        wrap: (sets: TSet[], truncated: boolean) => unknown,
    ): { sets: TSet[]; truncated: boolean } {
        const total = sets.reduce((sum, set) => sum + set.rows.length, 0);
        const build = (count: number): TSet[] => {
            let remaining = count;
            return sets.map((set) => {
                const take = Math.min(set.rows.length, remaining);
                remaining -= take;
                return { ...set, rows: set.rows.slice(0, take) };
            });
        };

        let low = 0;
        let high = total;
        let best = 0;
        while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            const candidate = JSON.stringify(
                ResultFormatter.jsonSafe(wrap(build(middle), middle < total)),
            );
            if (candidate.length <= maxChars) {
                best = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return { sets: build(best), truncated: best < total };
    }

    static fitRows<T>(
        rows: T[],
        maxChars: number,
        wrap: (rows: T[], truncated: boolean) => unknown,
    ): { rows: T[]; truncated: boolean; text: string } {
        let low = 0;
        let high = rows.length;
        let best = 0;

        while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            const candidate = JSON.stringify(
                ResultFormatter.jsonSafe(
                    wrap(rows.slice(0, middle), middle < rows.length),
                ),
            );
            if (candidate.length <= maxChars) {
                best = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        const selected = rows.slice(0, best);
        const truncated = best < rows.length;
        return {
            rows: selected,
            truncated,
            text: JSON.stringify(
                ResultFormatter.jsonSafe(wrap(selected, truncated)),
            ),
        };
    }

    static csvEscape(value: unknown): string {
        if (value === null || value === undefined) return "";
        let text: string;
        if (typeof value === "string") {
            text = value;
        } else if (typeof value === "object" && !(value instanceof Date)) {
            text = JSON.stringify(
                ResultFormatter.jsonSafe(value, { bufferMode: "base64" }),
            );
        } else {
            text = String(
                ResultFormatter.jsonSafe(value, { bufferMode: "base64" }) ?? "",
            );
        }
        if (/[",\r\n]/.test(text)) {
            return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
    }

    static csvHeader(columns: string[]): string {
        return (
            columns
                .map((column) => ResultFormatter.csvEscape(column))
                .join(",") + "\r\n"
        );
    }

    static csvRow(columns: string[], row: Record<string, unknown>): string {
        return (
            columns
                .map((column) => ResultFormatter.csvEscape(row[column]))
                .join(",") + "\r\n"
        );
    }

    static async writeWithBackpressure(
        stream: Writable,
        chunk: string,
    ): Promise<void> {
        if (!stream.write(chunk)) {
            await once(stream, "drain");
        }
    }

    static truncate(
        text: string,
        maxChars: number,
    ): { text: string; truncated: boolean } {
        if (text.length <= maxChars) return { text, truncated: false };
        return {
            text: text.slice(0, maxChars) + TRUNCATION_SUFFIX,
            truncated: true,
        };
    }

    serialize(data: unknown): string {
        const text = JSON.stringify(ResultFormatter.jsonSafe(data));
        if (text.length <= this.maxChars) return text;
        return JSON.stringify({
            truncated: true,
            note: `Response exceeded ${this.maxChars} characters. Narrow the query or use export_start.`,
            preview: text.slice(0, Math.max(0, this.maxChars - 200)),
        });
    }
}
