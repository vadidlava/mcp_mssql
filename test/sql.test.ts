import { describe, expect, it } from "vitest";
import { SqlText } from "../src/core/sql";

describe("normalizeBatch", () => {
    it("removes GO separators and keeps the statements", () => {
        const script =
            "SELECT 1 AS a\nGO\nSELECT 2 AS b\nGO 1\nSELECT 3 AS c\n";
        const batch = SqlText.normalizeBatch(script);
        expect(batch).not.toMatch(/^GO/m);
        expect(batch.split("\n")).toHaveLength(3);
    });

    it("rejects GO n with n greater than one", () => {
        expect(() =>
            SqlText.normalizeBatch("SELECT 1\nGO 5\nSELECT 2"),
        ).toThrow(/GO n/);
    });

    it("accepts GO with a trailing comment and surrounding spaces", () => {
        expect(
            SqlText.normalizeBatch(
                "SELECT 1\r\n   GO   -- next batch\r\nSELECT 2",
            ),
        ).toBe("SELECT 1\nSELECT 2");
    });

    it("does not touch GO when it is not alone on the line", () => {
        expect(SqlText.normalizeBatch("SELECT 'GO' AS mark")).toBe(
            "SELECT 'GO' AS mark",
        );
        expect(SqlText.normalizeBatch("SELECT GOTO FROM dbo.T")).toBe(
            "SELECT GOTO FROM dbo.T",
        );
    });

    it("trims the result", () => {
        expect(SqlText.normalizeBatch("\n\n  SELECT 1  \n\n")).toBe("SELECT 1");
    });
});

describe("normalizeObjectName", () => {
    it("accepts schema.name in the name field", () => {
        expect(
            SqlText.normalizeObjectName(undefined, "dbo.usp_example"),
        ).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(SqlText.normalizeObjectName("dbo", "usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(SqlText.normalizeObjectName(undefined, "usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
    });

    it("rejects a contradictory or three-part name", () => {
        expect(() =>
            SqlText.normalizeObjectName("sales", "dbo.usp_example"),
        ).toThrow(/says schema/);
        expect(() =>
            SqlText.normalizeObjectName(undefined, "db.dbo.usp_example"),
        ).toThrow(/more than two parts/);
    });
});
