import { describe, expect, it } from "vitest";
import {
    buildProcedureCall,
    isProcedureAllowed,
    matchesAllowlist,
    splitProcedure,
    transactionChanged,
} from "../src/features/data/procedure";
import { AppError } from "../src/core/errors";

describe("procedure_exec helpers", () => {
    it("separates stored procedure arguments with commas", () => {
        expect(
            buildProcedureCall("dbo", "sp_columns", [
                "table_name",
                "table_owner",
            ]),
        ).toBe(
            "EXEC [dbo].[sp_columns] @table_name = @table_name, @table_owner = @table_owner",
        );
        expect(buildProcedureCall("dbo", "sp_help", ["objname"])).toBe(
            "EXEC [dbo].[sp_help] @objname = @objname",
        );
        expect(buildProcedureCall("dbo", "sp_help", [])).toBe(
            "EXEC [dbo].[sp_help]",
        );
        expect(
            buildProcedureCall("dbo", "usp_example", ["a", "b", "c"]),
        ).toContain("@a = @a, @b = @b, @c = @c");
    });

    it("splits one, two and three part procedure names", () => {
        expect(splitProcedure("usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(splitProcedure("dbo.usp_example")).toEqual({
            schema: "dbo",
            name: "usp_example",
        });
        expect(splitProcedure("mydb.dbo.usp_example")).toEqual({
            database: "mydb",
            schema: "dbo",
            name: "usp_example",
        });
    });

    it("rejects names with too many parts", () => {
        expect(() => splitProcedure("a.b.c.d")).toThrow(AppError);
    });

    it("matches name-only and schema-qualified allow-list patterns", () => {
        expect(matchesAllowlist("dbo", "usp_example", ["usp_*"])).toBe(true);
        expect(matchesAllowlist("dbo", "usp_example", ["dbo.usp_*"])).toBe(
            true,
        );
        expect(matchesAllowlist("other", "usp_example", ["dbo.usp_*"])).toBe(
            false,
        );
        expect(matchesAllowlist("dbo", "usp_example", ["usp_write_*"])).toBe(
            false,
        );
    });

    it("allows any procedure only when allow-all is enabled", () => {
        const closed = {
            allowAllProcedures: false,
            allowedProcedures: ["sp_help"],
        };
        const open = {
            allowAllProcedures: true,
            allowedProcedures: ["sp_help"],
        };
        expect(isProcedureAllowed("dbo", "usp_example", closed)).toBe(false);
        expect(isProcedureAllowed("dbo", "sp_help", closed)).toBe(true);
        expect(isProcedureAllowed("dbo", "usp_example", open)).toBe(true);
    });

    it("detects a changed or ended managed transaction", () => {
        const initial = { transactionId: "100", tranCount: 1, xactState: 1 };
        expect(transactionChanged(initial, { ...initial })).toBe(false);
        expect(
            transactionChanged(initial, { ...initial, transactionId: "101" }),
        ).toBe(true);
        expect(transactionChanged(initial, { ...initial, tranCount: 2 })).toBe(
            true,
        );
        expect(transactionChanged(initial, { ...initial, xactState: 0 })).toBe(
            true,
        );
        expect(transactionChanged(initial, { ...initial, xactState: -1 })).toBe(
            true,
        );
    });
});
