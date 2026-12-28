import { describe, expect, it } from "vitest";
import { ConfigLoader } from "../src/core/config";
import { AppError } from "../src/core/errors";

const base = {
    MSSQL_SERVER: "localhost",
    MSSQL_DATABASE: "Demo",
    MSSQL_USER: "demo_user",
    MSSQL_PASSWORD: "secret",
};

describe("loadConfig", () => {
    it("loads a simple connection as the default alias", () => {
        const config = ConfigLoader.load(base);
        expect(config.defaultAlias).toBe("default");
        expect(config.connections.default?.server).toBe("localhost");
        expect(config.connections.default?.access).toBe("readonly");
        expect(config.profile).toBe("readonly");
    });

    it("maps legacy timeout seconds to milliseconds", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_TIMEOUT: "300",
            MSSQL_CONNECTION_TIMEOUT: "200",
        });
        expect(config.connections.default?.queryTimeoutMs).toBe(300_000);
        expect(config.connections.default?.connectTimeoutMs).toBe(200_000);
    });

    it("prefers millisecond timeout variables", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_QUERY_TIMEOUT_MS: "45000",
            MSSQL_CONNECT_TIMEOUT_MS: "12000",
            MSSQL_TIMEOUT: "999",
        });
        expect(config.connections.default?.queryTimeoutMs).toBe(45_000);
        expect(config.connections.default?.connectTimeoutMs).toBe(12_000);
    });

    it("derives a full profile from a readwrite connection", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_ACCESS: "readwrite",
        });
        expect(config.connections.default?.access).toBe("readwrite");
        expect(config.profile).toBe("full");
    });

    it("lets an explicit profile hide write tools", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_ACCESS: "readwrite",
            MSSQL_MCP_PROFILE: "readonly",
        });
        expect(config.profile).toBe("readonly");
    });

    it("uses MSSQL_COMMAND=execute_sql as a readwrite fallback", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_COMMAND: "execute_sql",
        });
        expect(config.connections.default?.access).toBe("readwrite");
    });

    it("preserves whitespace in SQL credentials", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_USER: " demo_user ",
            MSSQL_PASSWORD: " secret ",
        });
        const auth = config.connections.default?.auth;
        expect(auth?.type).toBe("sql");
        if (auth?.type === "sql") {
            expect(auth.user).toBe(" demo_user ");
            expect(auth.password).toBe(" secret ");
        }
    });

    it("supports Windows authentication without user credentials", () => {
        const config = ConfigLoader.load({
            MSSQL_SERVER: "localhost",
            MSSQL_DATABASE: "Demo",
            MSSQL_WINDOWS_AUTH: "true",
        });
        expect(config.connections.default?.auth.type).toBe("windows");
    });

    it("loads aliases from the allow-list", () => {
        const config = ConfigLoader.load({
            MSSQL_MCP_CONNECTIONS: "erp",
            MSSQL_CONN_ERP_SERVER: "erp-sql",
            MSSQL_CONN_ERP_DATABASE: "ERP",
            MSSQL_CONN_ERP_USER: "reader",
            MSSQL_CONN_ERP_PASSWORD: "secret",
            MSSQL_CONN_ERP_ACCESS: "readonly",
        });
        expect(config.connections.default).toBeUndefined();
        expect(config.connections.erp?.server).toBe("erp-sql");
        expect(config.defaultAlias).toBe("erp");
    });

    it("rejects an allow-list that includes default without MSSQL_SERVER", () => {
        expect(() =>
            ConfigLoader.load({ MSSQL_MCP_CONNECTIONS: "default" }),
        ).toThrow(AppError);
    });

    it("rejects duplicate case-insensitive environment keys with different values", () => {
        expect(() =>
            ConfigLoader.load({
                ...base,
                mssql_server: "other-host",
            }),
        ).toThrow(AppError);
    });

    it("inherits ENCRYPT and TRUST_SERVER_CERTIFICATE for aliases from the global variables", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_ENCRYPT: "true",
            MSSQL_TRUST_SERVER_CERTIFICATE: "true",
            MSSQL_CONN_CERTI_SERVER: "certi-sql",
            MSSQL_CONN_CERTI_DATABASE: "mydb",
            MSSQL_CONN_CERTI_USER: "reader",
            MSSQL_CONN_CERTI_PASSWORD: "secret",
        });
        expect(config.connections.certi?.encrypt).toBe(true);
        expect(config.connections.certi?.trustServerCertificate).toBe(true);
    });

    it("lets an alias override the inherited TLS settings", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_TRUST_SERVER_CERTIFICATE: "true",
            MSSQL_CONN_CERTI_SERVER: "certi-sql",
            MSSQL_CONN_CERTI_DATABASE: "mydb",
            MSSQL_CONN_CERTI_USER: "reader",
            MSSQL_CONN_CERTI_PASSWORD: "secret",
            MSSQL_CONN_CERTI_TRUST_SERVER_CERTIFICATE: "false",
        });
        expect(config.connections.certi?.trustServerCertificate).toBe(false);
    });

    it("keeps unmanaged batches off by default", () => {
        const defaults = ConfigLoader.load(base);
        expect(defaults.connections.default?.allowUnmanagedBatch).toBe(false);
        const enabled = ConfigLoader.load({
            ...base,
            MSSQL_ALLOW_UNMANAGED_BATCH: "true",
        });
        expect(enabled.connections.default?.allowUnmanagedBatch).toBe(true);
    });

    it("enables unmanaged batches per alias without leaking", () => {
        const config = ConfigLoader.load({
            MSSQL_MCP_CONNECTIONS: "alpha,beta",
            MSSQL_CONN_ALPHA_SERVER: "alpha-sql",
            MSSQL_CONN_ALPHA_DATABASE: "mydb",
            MSSQL_CONN_ALPHA_USER: "reader",
            MSSQL_CONN_ALPHA_PASSWORD: "secret",
            MSSQL_CONN_ALPHA_ALLOW_UNMANAGED_BATCH: "true",
            MSSQL_CONN_BETA_SERVER: "beta-sql",
            MSSQL_CONN_BETA_DATABASE: "mydb",
            MSSQL_CONN_BETA_USER: "reader",
            MSSQL_CONN_BETA_PASSWORD: "secret",
        });
        expect(config.connections.alpha?.allowUnmanagedBatch).toBe(true);
        expect(config.connections.beta?.allowUnmanagedBatch).toBe(false);
    });

    it("does not let the simple-connection flag unlock aliases", () => {
        const config = ConfigLoader.load({
            MSSQL_ALLOW_UNMANAGED_BATCH: "true",
            MSSQL_CONN_ALPHA_SERVER: "alpha-sql",
            MSSQL_CONN_ALPHA_DATABASE: "mydb",
            MSSQL_CONN_ALPHA_USER: "reader",
            MSSQL_CONN_ALPHA_PASSWORD: "secret",
            MSSQL_CONN_ALPHA_ACCESS: "readwrite",
        });
        expect(config.connections.alpha?.allowUnmanagedBatch).toBe(false);
    });

    it("exposes the default procedure allow-list and lets it be overridden", () => {
        const config = ConfigLoader.load(base);
        expect(config.allowedProcedures).toEqual([
            "sp_help",
            "sp_helpdb",
            "sp_helptext",
            "sp_columns",
            "sp_pkeys",
            "sp_fkeys",
            "sp_statistics",
        ]);
        expect(config.allowedProcedures).not.toContain("usp_*");
        const custom = ConfigLoader.load({
            ...base,
            MSSQL_MCP_ALLOWED_PROCEDURES: "usp_example, sp_help",
        });
        expect(custom.allowedProcedures).toEqual(["usp_example", "sp_help"]);
    });

    it("keeps allow-all procedures off unless explicitly enabled", () => {
        expect(ConfigLoader.load(base).allowAllProcedures).toBe(false);
        expect(
            ConfigLoader.load({
                ...base,
                MSSQL_MCP_ALLOW_ALL_PROCEDURES: "true",
            }).allowAllProcedures,
        ).toBe(true);
    });
});
