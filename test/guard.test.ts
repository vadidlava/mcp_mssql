import { describe, expect, it } from "vitest";
import { SqlGuard } from "../src/core/guard";
import { AppError } from "../src/core/errors";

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
});
