import { describe, expect, it } from "vitest";
import {
    dataSearchSchema,
    procedureExecSchema,
    queryRunSchema,
} from "../src/features/data/contracts";
import { executeSqlSchema } from "../src/features/write/contracts";
import { securityAuditSchema } from "../src/features/security/contracts";

describe("tool input contracts", () => {
    it("accepts a minimal query_run and keeps optional fields undefined", () => {
        const parsed = queryRunSchema.parse({ sql: "SELECT 1" });
        expect(parsed.sql).toBe("SELECT 1");
        expect(parsed.connection).toBeUndefined();
        expect(parsed.maxRows).toBeUndefined();
    });

    it("rejects query_run without sql", () => {
        expect(queryRunSchema.safeParse({}).success).toBe(false);
    });

    it("rejects more than ten tables in data_search", () => {
        const tables = Array.from({ length: 11 }, (_, index) => ({
            name: `t${index}`,
        }));
        expect(dataSearchSchema.safeParse({ tables, value: "1" }).success).toBe(
            false,
        );
    });

    it("accepts data_search with ten tables", () => {
        const tables = Array.from({ length: 10 }, (_, index) => ({
            name: `t${index}`,
        }));
        expect(dataSearchSchema.safeParse({ tables, value: "1" }).success).toBe(
            true,
        );
    });

    it("validates procedure names and security scopes", () => {
        expect(procedureExecSchema.safeParse({ procedure: "" }).success).toBe(
            false,
        );
        expect(
            procedureExecSchema.safeParse({ procedure: "dbo.usp_demo" })
                .success,
        ).toBe(true);
        expect(securityAuditSchema.safeParse({ scope: "logins" }).success).toBe(
            true,
        );
        expect(
            securityAuditSchema.safeParse({ scope: "unknown" }).success,
        ).toBe(false);
    });

    it("accepts maxAffectedRows zero in the schema; the service enforces the ceiling", () => {
        expect(
            executeSqlSchema.safeParse({
                sql: "DELETE FROM dbo.T",
                maxAffectedRows: 0,
            }).success,
        ).toBe(true);
    });
});
