import { describe, expect, it } from "vitest";
import { AppError } from "../src/core/errors";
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

describe("splitBatches", () => {
    // The scanner is lexical with state, not a parser: one left-to-right pass per
    // line keeps `normal`, block-comment depth, single quote, bracket and double
    // quote open across lines, and the separator rule is only tried on a line that
    // starts in `normal`. Still unsupported by design: a `GO` in the middle of a
    // line never separates, a `]]` escape inside a bracket identifier is not
    // modelled (the first `]` closes it), and `GO n` with n other than 1 is
    // rejected instead of repeated. A `GO;` line is rejected with a diagnostic,
    // because Microsoft forbids the semicolon after `GO` and the server would only
    // answer 2812 ("procedure GO").
    it("returns one trimmed batch without a separator", () => {
        expect(SqlText.splitBatches("\n  SELECT 1 AS a  \n")).toEqual([
            "SELECT 1 AS a",
        ]);
    });

    it("splits two DDL batches in order", () => {
        const script =
            "CREATE VIEW dbo.v1 AS SELECT 1 AS a\nGO\nCREATE VIEW dbo.v2 AS SELECT 2 AS b";
        expect(SqlText.splitBatches(script)).toEqual([
            "CREATE VIEW dbo.v1 AS SELECT 1 AS a",
            "CREATE VIEW dbo.v2 AS SELECT 2 AS b",
        ]);
    });

    it("accepts a trailing comment and spaces in the separator", () => {
        const script =
            "SELECT 1\n   GO   -- next batch\nSELECT 2\n   GO   \nSELECT 3";
        expect(SqlText.splitBatches(script)).toEqual([
            "SELECT 1",
            "SELECT 2",
            "SELECT 3",
        ]);
    });

    it("does not split when GO is not alone on the line", () => {
        expect(SqlText.splitBatches("SELECT GOTO FROM dbo.T")).toEqual([
            "SELECT GOTO FROM dbo.T",
        ]);
        expect(SqlText.splitBatches("SELECT 'GO' AS mark")).toEqual([
            "SELECT 'GO' AS mark",
        ]);
    });

    it("rejects GO n with n greater than one", () => {
        expect(() => SqlText.splitBatches("SELECT 1\nGO 5\nSELECT 2")).toThrow(
            /GO n/,
        );
    });

    it("drops empty segments", () => {
        expect(SqlText.splitBatches("SELECT 1\nGO\n\nGO\nSELECT 2")).toEqual([
            "SELECT 1",
            "SELECT 2",
        ]);
        expect(SqlText.splitBatches("GO\nGO")).toEqual([]);
    });

    it.each([
        {
            name: "keeps a multiline block comment with GO inside in one batch",
            script: "/*\nGO\n*/\nDROP TABLE dbo.t;",
            batches: ["/*\nGO\n*/\nDROP TABLE dbo.t;"],
        },
        {
            name: "counts nested block comments before letting GO separate",
            script: "/* a /* anidado\nGO\n*/ b */\nGO\nSELECT 1",
            batches: ["/* a /* anidado\nGO\n*/ b */", "SELECT 1"],
        },
        {
            name: "does not treat -- inside a block comment as a line comment",
            script: "/* a -- b\nGO\n*/ c\nGO\nSELECT 1",
            batches: ["/* a -- b\nGO\n*/ c", "SELECT 1"],
        },
        {
            name: "keeps a multiline string literal with GO inside whole",
            script: "SELECT 'a\nGO\nb' AS s",
            batches: ["SELECT 'a\nGO\nb' AS s"],
        },
        {
            name: "keeps a VALUES literal containing a GO line whole",
            script: "INSERT INTO dbo.t (c) VALUES ('\nGO\n');\nGO\nSELECT 1",
            batches: ["INSERT INTO dbo.t (c) VALUES ('\nGO\n');", "SELECT 1"],
        },
        {
            name: "reads '' as an escaped quote and separates after it closes",
            script: "SELECT 'it''s' AS s\nGO\nSELECT 2",
            batches: ["SELECT 'it''s' AS s", "SELECT 2"],
        },
        {
            name: "keeps a multiline bracket identifier with GO inside whole",
            script: "SELECT x FROM dbo.[a\nGO\nb]\nGO\nSELECT 1",
            batches: ["SELECT x FROM dbo.[a\nGO\nb]", "SELECT 1"],
        },
        {
            name: "keeps a multiline double-quoted identifier with GO whole",
            script: 'SELECT "a\nGO\nb" AS c\nGO\nSELECT 1',
            batches: ['SELECT "a\nGO\nb" AS c', "SELECT 1"],
        },
        {
            name: "does not treat a commented-out GO as a separator",
            script: "-- GO\nSELECT 1",
            batches: ["-- GO\nSELECT 1"],
        },
        {
            name: "separates on GO followed by a block comment",
            script: "SELECT 1\nGO /* nota */\nSELECT 2",
            batches: ["SELECT 1", "SELECT 2"],
        },
        {
            name: "separates when a block comment closes on the same line",
            script: "/* nota */ SELECT 1\nGO\nSELECT 2",
            batches: ["/* nota */ SELECT 1", "SELECT 2"],
        },
        {
            name: "does not separate on GO in the middle of a line",
            script: "SELECT 1 GO\nSELECT 2",
            batches: ["SELECT 1 GO\nSELECT 2"],
        },
        {
            name: "does not separate on words that only start with GO",
            script: "SELECT GOTO, GOE FROM dbo.T",
            batches: ["SELECT GOTO, GOE FROM dbo.T"],
        },
    ])("$name", ({ script, batches }) => {
        expect(SqlText.splitBatches(script)).toEqual(batches);
    });

    it.each([
        { name: "zero repetitions", script: "SELECT 1\nGO 0\nSELECT 2" },
        {
            name: "a repetition count above one",
            script: "SELECT 1\nGO 12\nSELECT 2",
        },
    ])("rejects GO n for $name", ({ script }) => {
        expect(() => SqlText.splitBatches(script)).toThrow(/GO n/);
    });

    it.each([
        { name: "alone", script: "SELECT 1\nGO;\nSELECT 2" },
        {
            name: "after a repetition count",
            script: "SELECT 1\nGO 5;\nSELECT 2",
        },
        {
            name: "with a trailing comment",
            script: "SELECT 1\nGO; -- nota\nSELECT 2",
        },
    ])("rejects a semicolon after GO $name", ({ script }) => {
        try {
            SqlText.splitBatches(script);
            expect.unreachable(
                "GO; must be rejected instead of reaching the server",
            );
        } catch (error) {
            expect(error).toBeInstanceOf(AppError);
            const appError = error as AppError;
            expect(appError.code).toBe("VALIDATION_ERROR");
            expect(appError.message).toMatch(/semicolon/);
            expect(appError.hint).toMatch(/client command/);
        }
    });

    it("keeps GO; inside a string literal whole", () => {
        expect(SqlText.splitBatches("SELECT 'GO;' AS s")).toEqual([
            "SELECT 'GO;' AS s",
        ]);
        expect(SqlText.splitBatches("SELECT 'GO 5;' AS s")).toEqual([
            "SELECT 'GO 5;' AS s",
        ]);
    });

    it("keeps GO; inside a block comment whole", () => {
        expect(SqlText.splitBatches("/*\nGO;\n*/\nSELECT 1")).toEqual([
            "/*\nGO;\n*/\nSELECT 1",
        ]);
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
