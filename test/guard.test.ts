import { describe, expect, it } from "vitest";
import { SqlGuard } from "../src/core/guard";
import { AppError } from "../src/core/errors";

const OPENQUERY_READS: Array<[string, string]> = [
    [
        "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
        "SELECT",
    ],
    [
        "SELECT R.X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL') AS R JOIN dbo.T AS t ON t.Id = R.X",
        "SELECT",
    ],
    [
        "WITH remote_rows AS (SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')) SELECT X FROM remote_rows",
        "WITH",
    ],
    [
        "select 1 as x from openquery(remote,'select 1 as x from dual')",
        "SELECT",
    ],
    [
        "SELECT 1 AS X FROM OPENQUERY([REMOTE],'SELECT 1 AS X FROM DUAL')",
        "SELECT",
    ],
    [
        `SELECT 1 AS X FROM OPENQUERY("REMOTE",'SELECT 1 AS X FROM DUAL')`,
        "SELECT",
    ],
    [
        "SELECT a.X, b.Y FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL') AS a JOIN OPENQUERY(REMOTE,'SELECT 2 AS Y FROM DUAL') AS b ON a.X = b.Y",
        "SELECT",
    ],
    [
        "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT ''DELETE'' AS note FROM DUAL')",
        "SELECT",
    ],
    [
        "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT ''it''''s'' AS note FROM DUAL')",
        "SELECT",
    ],
];

const OPENQUERY_REJECTIONS = [
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DELETE FROM dbo.T')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'UPDATE dbo.T SET a = 1')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'INSERT INTO dbo.T (a) VALUES (1)')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'MERGE dbo.T AS t USING dbo.S AS s ON t.Id = s.Id WHEN MATCHED THEN DELETE')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'CREATE TABLE dbo.T (a int)')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DROP TABLE dbo.T')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'ALTER TABLE dbo.T ADD a int')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'TRUNCATE TABLE dbo.T')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1; DELETE FROM dbo.T')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'BEGIN TRAN; SELECT 1')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DECLARE @x int')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'EXECUTE dbo.P')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'CALL dbo.P()')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT a FROM dbo.T FOR UPDATE')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT NEXTVAL FROM DUAL')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT q''[DELETE]'' FROM DUAL')",
    "SELECT 1 AS X FROM OPENQUERY(@srv,'SELECT 1 AS X FROM DUAL')",
    "SELECT 1 AS X FROM OPENQUERY([REMOTE].[DB],'SELECT 1 AS X FROM DUAL')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE.DB,'SELECT 1 AS X FROM DUAL')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,@sql)",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT ' + '1')",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL', 1)",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL'",
    "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM OPENQUERY(OTHER,''SELECT 1 AS X FROM DUAL'')')",
];

describe("SQL guard", () => {
    it("accepts SELECT and CTE queries", () => {
        expect(
            SqlGuard.classify("SELECT * FROM dbo.Customers").isReadOnly,
        ).toBe(true);
        expect(
            SqlGuard.classify(
                "WITH recent AS (SELECT * FROM dbo.Orders) SELECT * FROM recent",
            ).isReadOnly,
        ).toBe(true);
    });

    it("ignores keywords inside comments, strings and quoted identifiers", () => {
        expect(
            SqlGuard.classify("SELECT 'UPDATE dbo.T' AS note").isReadOnly,
        ).toBe(true);
        expect(SqlGuard.classify("SELECT * FROM dbo.[Update]").isReadOnly).toBe(
            true,
        );
        expect(
            SqlGuard.classify("SELECT 1 -- ; DELETE FROM dbo.T").isReadOnly,
        ).toBe(true);
        expect(
            SqlGuard.classify("SELECT 1 /* ; DROP TABLE dbo.T */").isReadOnly,
        ).toBe(true);
    });

    it("accepts OPTION (USE HINT(...)) in a read query", () => {
        expect(
            SqlGuard.classify(
                "SELECT * FROM dbo.T OPTION (USE HINT('ENABLE_PARALLEL_PLAN_PREFERENCE'))",
            ).isReadOnly,
        ).toBe(true);
    });

    it.each([
        "UPDATE dbo.T SET Name = 'x'",
        "DELETE FROM dbo.T",
        "INSERT INTO dbo.T (Name) VALUES ('x')",
        "MERGE dbo.T AS target USING dbo.Source AS source ON target.Id = source.Id WHEN MATCHED THEN UPDATE SET Name = source.Name;",
        "DROP TABLE dbo.T",
        "TRUNCATE TABLE dbo.T",
        "EXEC dbo.DoWork",
        "SELECT * INTO dbo.Copy FROM dbo.T",
        "SELECT NEXT VALUE FOR dbo.Sequence",
        "SELECT * FROM OPENROWSET(BULK 'c:\\data.txt', SINGLE_CLOB) AS x",
        "SET NOCOUNT ON; SELECT 1",
        "SELECT 1; DELETE FROM dbo.T",
        "WITH cte AS (SELECT 1 AS a) SELECT NEXT VALUE FOR dbo.Seq",
        "SET @x = NEXT VALUE FOR dbo.Seq",
        "DECLARE @x bigint = NEXT VALUE FOR dbo.Seq",
        "DECLARE @x TABLE (a int); INSERT INTO @x SELECT NEXT VALUE FOR dbo.Seq",
        "DECLARE @x TABLE (a int); INSERT INTO @x OUTPUT inserted.a INTO dbo.Real(a) SELECT 1",
        "INSERT INTO @x SELECT 1 INTO dbo.Real",
    ])("rejects write or unsafe SQL: %s", (sql) => {
        const classification = SqlGuard.classify(sql);
        expect(classification.isReadOnly).toBe(false);
        expect(() => SqlGuard.assertReadOnly(sql)).toThrow(AppError);
    });

    it("does not treat a column named Backup as a non-transactional statement", () => {
        expect(
            SqlGuard.classify("SELECT Backup FROM dbo.T").nonTransactional,
        ).toBe(false);
        expect(
            SqlGuard.classify("BACKUP DATABASE Demo TO DISK = 'demo.bak'")
                .nonTransactional,
        ).toBe(true);
        expect(SqlGuard.classify("CREATE DATABASE Demo").nonTransactional).toBe(
            true,
        );
    });

    it("rejects an empty query", () => {
        expect(() => SqlGuard.classify("   ")).toThrow(AppError);
    });

    it("accepts variable plumbing in read-only script mode", () => {
        const script =
            "DECLARE @x TABLE (a int); INSERT INTO @x VALUES (1); SELECT * FROM @x";
        expect(
            SqlGuard.classify(script, { allowVariables: true }).isReadOnly,
        ).toBe(true);
        expect(() =>
            SqlGuard.assertReadOnly(script, { allowVariables: true }),
        ).not.toThrow();
        expect(
            SqlGuard.classify("SET @total = 5; SELECT @total", {
                allowVariables: true,
            }).isReadOnly,
        ).toBe(true);
    });

    it("keeps variable plumbing blocked when script mode is off", () => {
        expect(SqlGuard.classify("DECLARE @x int; SELECT @x").isReadOnly).toBe(
            false,
        );
        expect(SqlGuard.classify("SET @x = 1").isReadOnly).toBe(false);
        expect(SqlGuard.classify("INSERT INTO @x VALUES (1)").isReadOnly).toBe(
            false,
        );
    });

    it("accepts a variable named @into without confusing it with an INTO clause", () => {
        const script =
            "DECLARE @into TABLE (a int); INSERT INTO @into VALUES (1); SELECT * FROM @into";
        expect(
            SqlGuard.classify(script, { allowVariables: true }).isReadOnly,
        ).toBe(true);
        expect(
            SqlGuard.classify("SELECT @into AS value", { allowVariables: true })
                .isReadOnly,
        ).toBe(true);
    });

    it.each([
        "WITH cte AS (SELECT 1 AS a) SELECT NEXT VALUE FOR dbo.Seq",
        "SET @x = NEXT VALUE FOR dbo.Seq",
        "DECLARE @x bigint = NEXT VALUE FOR dbo.Seq",
        "DECLARE @x TABLE (a int); INSERT INTO @x SELECT NEXT VALUE FOR dbo.Seq",
        "DECLARE @x TABLE (a int); INSERT INTO @x OUTPUT inserted.a INTO dbo.Real(a) SELECT 1",
        "INSERT INTO @x OUTPUT inserted.a INTO dbo.Real(a) SELECT 1",
        "INSERT INTO @x SELECT 1 INTO dbo.Real",
    ])("rejects side effects hidden in script mode: %s", (sql) => {
        expect(
            SqlGuard.classify(sql, { allowVariables: true }).isReadOnly,
        ).toBe(false);
    });

    it.each([
        "DECLARE @s nvarchar(max) = 'x'; EXEC(@s)",
        "DECLARE @s nvarchar(max) = 'x'; EXEC sp_executesql @s",
        "DECLARE @x int; DELETE FROM dbo.T",
        "DECLARE @x int; UPDATE dbo.T SET a = 1",
        "INSERT INTO dbo.T (a) VALUES (1)",
        "SET IDENTITY_INSERT dbo.T ON",
    ])("rejects writes disguised as variable plumbing: %s", (sql) => {
        expect(
            SqlGuard.classify(sql, { allowVariables: true }).isReadOnly,
        ).toBe(false);
    });

    it("detects write tokens beyond the first statement token", () => {
        const classification = SqlGuard.classify(
            "IF 1=1 DELETE FROM dbo.T; IF @@TRANCOUNT > 0 COMMIT; EXEC('x'); SET NOCOUNT ON",
        );
        expect(classification.hasDataModification).toBe(true);
        expect(classification.hasTransactionControl).toBe(true);
        expect(classification.hasExec).toBe(true);
        expect(classification.hasNoCount).toBe(true);
        expect(classification.hasWrites).toBe(true);
        expect(
            SqlGuard.classify("SELECT 'DELETE' AS note, [Update] FROM dbo.T")
                .hasDataModification,
        ).toBe(false);
    });

    it("marks a dynamic EXEC whose body the guard cannot read", () => {
        // The guard sees the EXEC token but not the batch the statement will run:
        // the flag fires on the form (`EXEC` next to `(` or `@`), fail closed,
        // never on the string contents.
        expect(
            SqlGuard.classify("EXEC('DE' + 'LETE FROM dbo.T')").hasDynamicExec,
        ).toBe(true);
        expect(
            SqlGuard.classify("EXEC ('DE' + 'LETE FROM dbo.T')").hasDynamicExec,
        ).toBe(true);
        expect(SqlGuard.classify("EXECUTE('SELECT 1')").hasDynamicExec).toBe(
            true,
        );
        expect(SqlGuard.classify("EXEC @sql").hasDynamicExec).toBe(true);
        expect(
            SqlGuard.classify("EXECUTE @procvar = 'dbo.usp_example'")
                .hasDynamicExec,
        ).toBe(true);
    });

    it("keeps a known target or a plain read out of hasDynamicExec", () => {
        // A literal qualified name keeps its identity visible even though the body
        // stays opaque.
        expect(SqlGuard.classify("EXEC dbo.usp_example").hasDynamicExec).toBe(
            false,
        );
        expect(
            SqlGuard.classify("EXEC dbo.usp_example @p = 1").hasDynamicExec,
        ).toBe(false);
        expect(SqlGuard.classify("SELECT 1").hasDynamicExec).toBe(false);
        // Comments, strings and quoted identifiers are erased before the scan.
        expect(
            SqlGuard.classify("SELECT 'EXEC(@x)' AS note").hasDynamicExec,
        ).toBe(false);
        expect(
            SqlGuard.classify("SELECT 1 /* EXEC('x') */").hasDynamicExec,
        ).toBe(false);
        expect(
            SqlGuard.classify("SELECT [EXEC(] FROM dbo.T").hasDynamicExec,
        ).toBe(false);
    });

    it("marks a delimited variable and a never-callable target", () => {
        // The delimited variable `[@sql]` reads as `__IDENT__` after sanitize, so
        // the form fires; `sp_executesql` is a never-callable procedure whose batch
        // the guard cannot read.
        expect(SqlGuard.classify("EXEC [@sql]").hasDynamicExec).toBe(true);
        expect(SqlGuard.classify("EXEC sp_executesql @s").hasDynamicExec).toBe(
            true,
        );
        // A delimited literal name is indistinguishable from the delimited variable
        // after sanitize: it fires too — an accepted false positive.
        expect(
            SqlGuard.classify("EXEC [dbo].[usp_example]").hasDynamicExec,
        ).toBe(true);
        // The unqualified literal name keeps its identity visible.
        expect(SqlGuard.classify("EXEC dbo.usp_example").hasDynamicExec).toBe(
            false,
        );
    });

    it("sees a never-callable target with spaces around the dot", () => {
        // Whitespace around the dot of a qualified name cannot hide the denylist
        // entry from the flag, and a benign literal with the same spacing keeps its
        // identity visible.
        expect(
            SqlGuard.classify("EXEC dbo . sp_executesql @s").hasDynamicExec,
        ).toBe(true);
        expect(SqlGuard.classify("EXEC dbo . usp_example").hasDynamicExec).toBe(
            false,
        );
    });

    it.each([
        "SET NOEXEC ON",
        "SET NOEXEC OFF",
        "SET PARSEONLY ON",
        "SET PARSEONLY OFF",
        "set noexec off",
    ])("rejects a compile-setting override: %s", (sql) => {
        let caught: unknown;
        try {
            SqlGuard.assertNoCompileOverride(sql);
        } catch (error) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(AppError);
        const appError = caught as AppError;
        expect(appError.code).toBe("VALIDATION_ERROR");
        expect(appError.message).toMatch(/NOEXEC/);
        expect(appError.hint).toBe(
            "The tool controls compilation itself; a script cannot change that setting.",
        );
    });

    it("passes a custom hint to the compile override error", () => {
        try {
            SqlGuard.assertNoCompileOverride(
                "SET NOEXEC OFF; SELECT 1",
                "Use batch_validate.",
            );
            expect.unreachable("SET NOEXEC must be rejected");
        } catch (error) {
            expect(error).toBeInstanceOf(AppError);
            expect((error as AppError).hint).toBe("Use batch_validate.");
        }
    });

    it("ignores a compile setting inside a comment or string", () => {
        const script = "-- SET NOEXEC OFF\nSELECT 'SET PARSEONLY ON' AS note";
        SqlGuard.assertNoCompileOverride(script);
        SqlGuard.assertNoCompileOverride("/* SET PARSEONLY ON */ SELECT 1");
    });

    it("names no unavailable tool in the rejection hint", () => {
        try {
            SqlGuard.assertReadOnly("UPDATE dbo.T SET a = 1", {
                allowVariables: true,
            });
            throw new Error("expected a rejection");
        } catch (error) {
            const hint = (error as AppError).hint ?? "";
            expect(hint).not.toContain("execute_sql");
            expect(hint).toContain("DECLARE");
        }
    });

    it.each(OPENQUERY_READS)(
        "accepts a read-only OPENQUERY when allowOpenQuery is enabled: %s",
        (sql, keyword) => {
            const classification = SqlGuard.classify(sql, {
                allowOpenQuery: true,
            });
            expect(classification.isReadOnly).toBe(true);
            expect(classification.statements).toHaveLength(1);
            expect(classification.statements[0]?.kind).toBe("read");
            expect(classification.statements[0]?.keyword).toBe(keyword);
            expect(() =>
                SqlGuard.assertReadOnly(sql, { allowOpenQuery: true }),
            ).not.toThrow();
        },
    );

    it.each(OPENQUERY_READS)(
        "keeps OPENQUERY blocked when allowOpenQuery is not enabled: %s",
        (sql) => {
            expect(SqlGuard.classify(sql).isReadOnly).toBe(false);
            expect(
                SqlGuard.classify(sql, { allowOpenQuery: false }).isReadOnly,
            ).toBe(false);
            expect(() => SqlGuard.assertReadOnly(sql)).toThrow(AppError);
        },
    );

    it.each(OPENQUERY_REJECTIONS)(
        "rejects an invalid OPENQUERY with a specific permission error: %s",
        (sql) => {
            const caught = (() => {
                try {
                    SqlGuard.classify(sql, { allowOpenQuery: true });
                    return undefined;
                } catch (error) {
                    return error;
                }
            })();
            expect(caught).toBeInstanceOf(AppError);
            const appError = caught as AppError;
            expect(appError.code).toBe("PERMISSION_DENIED");
            expect(appError.message).not.toBe(
                "This tool only accepts read-only SQL.",
            );
            expect(appError.hint).toBeTruthy();
            expect(appError.hint).toContain("OPENQUERY");

            expect(() =>
                SqlGuard.assertReadOnly(sql, { allowOpenQuery: true }),
            ).toThrow(AppError);
        },
    );

    it.each([
        "SELECT * FROM OPENROWSET(BULK 'c:\\data.txt', SINGLE_CLOB) AS x",
        "SELECT 1 AS X FROM OPENROWSET('SQLNCLI','Server=REMOTE;Trusted_Connection=yes;','SELECT 1')",
        "SELECT 1 AS X FROM OPENDATASOURCE('SQLNCLI','Data Source=REMOTE').Demo.dbo.T",
        "SELECT * INTO dbo.Copy FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
        "UPDATE dbo.T SET a = 1 FROM OPENQUERY(REMOTE,'SELECT 1 AS a FROM DUAL') AS q",
    ])(
        "keeps other remote or write constructs rejected with allowOpenQuery: %s",
        (sql) => {
            expect(
                SqlGuard.classify(sql, { allowOpenQuery: true }).isReadOnly,
            ).toBe(false);
            expect(() =>
                SqlGuard.assertReadOnly(sql, { allowOpenQuery: true }),
            ).toThrow(AppError);
        },
    );

    it.each([
        "SET @x = (SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL'))",
        "INSERT INTO @x SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
        "DECLARE @x TABLE (a int); INSERT INTO @x SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')",
    ])("keeps OPENQUERY out of variable statements: %s", (sql) => {
        expect(
            SqlGuard.classify(sql, {
                allowVariables: true,
                allowOpenQuery: true,
            }).isReadOnly,
        ).toBe(false);
    });
});
