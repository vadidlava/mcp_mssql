import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadQaServers } from "../scripts/lib/qa-servers.mjs";

describe("QA server discovery", () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "qa-servers-"));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function writeConfig(document: unknown): string {
        const file = join(dir, "client.json");
        writeFileSync(file, JSON.stringify(document), "utf8");
        return file;
    }

    it("builds a single default server from MSSQL_* variables when no config is given", () => {
        const servers = loadQaServers({ MSSQL_SERVER: "example-sql" });
        expect(Object.keys(servers)).toEqual(["default"]);
        expect(servers.default?.args.at(-1)).toMatch(/dist[\\/]index\.js$/);
        expect(servers.default?.unresolved).toEqual([]);
    });

    it("fails with guidance when neither a config nor MSSQL_SERVER is set", () => {
        expect(() => loadQaServers({})).toThrow(/MSSQL_QA_CONFIG/);
    });

    it("reads OpenCode servers, expands {env:NAME} and flags remote and disabled entries", () => {
        const file = writeConfig({
            mcp: {
                servers: {
                    local: {
                        type: "local",
                        command: ["node", "server.js"],
                        environment: { DB_PASSWORD: "{env:QA_SECRET}" },
                    },
                    remote: { type: "remote", url: "https://example.test/mcp" },
                    off: {
                        type: "local",
                        command: ["node", "off.js"],
                        disabled: true,
                    },
                },
                timeout: { execution: 300000 },
            },
        });
        const servers = loadQaServers({
            MSSQL_QA_CONFIG: file,
            QA_SECRET: "value-from-env",
        });

        expect(Object.keys(servers).sort()).toEqual(["local", "off", "remote"]);
        expect(servers.local).toMatchObject({
            command: "node",
            args: ["server.js"],
            env: { DB_PASSWORD: "value-from-env" },
            unresolved: [],
        });
        expect(servers.remote?.remote).toBe(true);
        expect(servers.off?.disabled).toBe(true);
    });

    it("reports unset {env:NAME} references so callers can block instead of connecting", () => {
        const file = writeConfig({
            mcp: {
                servers: {
                    db: {
                        type: "local",
                        command: ["node", "x.js"],
                        environment: { P: "{env:MISSING_VAR}" },
                    },
                },
            },
        });
        expect(loadQaServers({ MSSQL_QA_CONFIG: file }).db?.unresolved).toEqual(
            ["MISSING_VAR"],
        );
    });

    it("reads mcpServers entries that use command, args and env", () => {
        const file = writeConfig({
            mcpServers: {
                plain: { command: "node", args: ["plain.js"], env: { K: "v" } },
            },
        });
        expect(loadQaServers({ MSSQL_QA_CONFIG: file }).plain).toMatchObject({
            command: "node",
            args: ["plain.js"],
            env: { K: "v" },
        });
    });
});
