import { describe, expect, it } from "vitest";
import { ResultFormatter } from "../src/core/format";

describe("format helpers", () => {
    it("normalizes dates, buffers, bigints and non-finite numbers", () => {
        expect(
            ResultFormatter.jsonSafe(new Date("2026-01-02T03:04:05.000Z")),
        ).toBe("2026-01-02T03:04:05.000Z");
        expect(ResultFormatter.jsonSafe(Buffer.from("hi"))).toBe("aGk=");
        expect(ResultFormatter.jsonSafe(10n)).toBe("10");
        expect(ResultFormatter.jsonSafe(Number.NaN)).toBeNull();
        expect(ResultFormatter.jsonSafe(undefined)).toBeNull();
    });

    it("truncates long cells and counts truncations", () => {
        const normalized = ResultFormatter.normalizeRow(
            { text: "abcdef", n: 1 },
            3,
        );
        expect(normalized.row.text).toBe("abc…[truncated]");
        expect(normalized.truncatedCells).toBe(1);
    });

    it("escapes CSV values", () => {
        expect(ResultFormatter.csvEscape('a,"b"\n')).toBe('"a,""b""\n"');
        expect(ResultFormatter.csvEscape(null)).toBe("");
        expect(ResultFormatter.csvEscape(42)).toBe("42");
    });

    it("fits rows to a character budget", () => {
        const rows = Array.from({ length: 100 }, (_, index) => ({
            index,
            text: "x".repeat(50),
        }));
        const fitted = ResultFormatter.fitRowsToChars(
            rows,
            1000,
            (selected, truncated) => ({
                rows: selected,
                truncated,
            }),
        );
        expect(fitted.rows.length).toBeLessThan(rows.length);
        expect(fitted.truncated).toBe(true);
    });

    it("returns valid JSON when a result is truncated", () => {
        const text = new ResultFormatter(100).serialize({
            value: "x".repeat(500),
        });
        const parsed = JSON.parse(text) as { truncated?: boolean };
        expect(parsed.truncated).toBe(true);
    });

    it("serializes without truncation when the payload fits", () => {
        const text = new ResultFormatter(1000).serialize({ ok: true });
        expect(text).toBe('{"ok":true}');
    });
});
