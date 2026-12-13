import { describe, expect, it } from "vitest";
import { SqlText } from "../src/core/sql";
import { CatalogQueries } from "../src/features/catalog/queries";
import { DiagnosticsQueries } from "../src/features/diagnostics/queries";
import { SecurityQueries } from "../src/features/security/queries";

/**
 * Text-level guards for SQL that is never executed by the mocked service
 * tests. They are intentionally cheap; the integration suite executes the same
 * statements against a real server.
 */
describe("security queries", () => {
    it("reads password policy columns from sys.sql_logins, not sys.server_principals", () => {
        expect(SecurityQueries.LOGINS_SQL).toMatch(
            /LEFT JOIN sys\.sql_logins/i,
        );
        expect(SecurityQueries.LOGINS_SQL).toMatch(/sl\.is_policy_checked/);
        expect(SecurityQueries.LOGINS_SQL).toMatch(/sl\.is_expiration_checked/);
        expect(SecurityQueries.LOGINS_SQL).not.toMatch(/sp\.is_policy_checked/);
        expect(SecurityQueries.LOGINS_SQL).not.toMatch(
            /sp\.is_expiration_checked/,
        );
    });

    it("keeps the server principal filter and ordering", () => {
        expect(SecurityQueries.LOGINS_SQL).toMatch(
            /sp\.type IN \('S', 'U', 'G'\)/,
        );
        expect(SecurityQueries.LOGINS_SQL).toMatch(/NOT LIKE '##%'/);
        expect(SecurityQueries.LOGINS_SQL).toMatch(/ORDER BY sp\.name/);
    });
});

describe("catalog queries", () => {
    it("finds routine parameters in the catalog, not from a fixed list", () => {
        expect(CatalogQueries.PARAMETERS_FIND_SQL).toMatch(
            /FROM sys\.parameters AS p/,
        );
        expect(CatalogQueries.PARAMETERS_FIND_SQL).toMatch(
            /o\.is_ms_shipped = 0/,
        );
        expect(CatalogQueries.PARAMETERS_FIND_SQL).toMatch(
            /o\.type IN \('P', 'FN', 'IF', 'TF'\)/,
        );
        expect(CatalogQueries.PARAMETERS_FIND_SQL).toMatch(
            /p\.has_default_value/,
        );
    });

    it("binds one placeholder per object when loading signatures", () => {
        const sql = CatalogQueries.signaturesSql(3);
        expect(sql).toMatch(/p\.object_id IN \(@id0, @id1, @id2\)/);
        expect(sql).toMatch(/p\.parameter_id > 0/);
    });

    it("maps constraint and table-type filters to catalog type codes", () => {
        expect(SqlText.typeCodeSql("constraint")).toBe(
            "AND o.type IN ('C', 'D', 'F', 'PK', 'UQ')",
        );
        expect(CatalogQueries.OBJECT_TYPES).toContain("'PK'");
        // Table types must not come from sys.objects: their row there is internal.
        expect(CatalogQueries.OBJECT_TYPES).not.toContain("'TT'");
        expect(CatalogQueries.listObjectsSql("table_type")).toMatch(
            /FROM sys\.table_types AS tt/,
        );
        expect(CatalogQueries.searchObjectsSql("table_type")).toMatch(
            /FROM sys\.table_types AS tt/,
        );
    });

    it("reads user-defined types from sys.types, not sys.objects", () => {
        expect(CatalogQueries.listObjectsSql("type")).toMatch(
            /FROM sys\.types AS t/,
        );
        expect(CatalogQueries.listObjectsSql("type")).toMatch(
            /t\.is_user_defined = 1/,
        );
        expect(CatalogQueries.listObjectsSql("type")).toMatch(
            /t\.is_table_type = 0/,
        );
        expect(CatalogQueries.searchObjectsSql("type")).toMatch(
            /FROM sys\.types AS t/,
        );
    });
});

describe("diagnostics queries", () => {
    it("delimits the percent alias because PERCENT is a T-SQL reserved word", () => {
        expect(DiagnosticsQueries.WAITS_SQL).toMatch(/AS \[percent\]/i);
        expect(DiagnosticsQueries.WAITS_SQL).not.toMatch(/\bAS\s+percent\b/i);
    });
});
