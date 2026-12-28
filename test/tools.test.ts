import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { AppContext } from "../src/core/context";
import { McpServerFactory } from "../src/server";

const READ_ONLY_TOOLS = [
    "schemas_list",
    "objects_list",
    "objects_search",
    "object_describe",
    "object_diff",
    "object_definition",
    "object_dependencies",
    "columns_find",
    "parameters_find",
    "query_run",
    "table_sample",
    "table_profile",
    "data_search",
    "query_plan",
    "batch_validate",
    "procedure_exec",
    "server_info",
    "database_health",
    "activity_snapshot",
    "performance_report",
    "security_audit",
    "export_start",
    "export_status",
    "export_cancel",
    "connections_list",
    "connections_test",
    "databases_list",
];

function makeContext(profile: "readonly" | "full"): AppContext {
    const spec = {
        alias: "default",
        server: "localhost",
        port: 1433,
        database: "Demo",
        auth: { type: "sql", user: "user", password: "secret" },
        access: "readonly",
        encrypt: true,
        trustServerCertificate: false,
        packetSize: 32768,
        pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
        queryTimeoutMs: 30000,
        connectTimeoutMs: 15000,
        maxAffectedRows: 1000,
        appName: "mssql-mcp",
    };
    return {
        config: {
            profile,
            defaultAlias: "default",
            connections: { default: spec },
            limits: {
                maxRows: 500,
                maxResponseChars: 50000,
                maxCellChars: 8000,
                queryTimeoutMs: 30000,
                maxExportRows: 1000,
                maxExportBytes: 1024 * 1024,
                exportTimeoutMs: 10000,
                maxConcurrentExports: 2,
                maxMemoryMb: 512,
                maxAffectedRows: 1000,
            },
            export: { directory: ".", retentionHours: 24, csvBom: false },
            allowedProcedures: ["usp_*"],
            logLevel: "error",
        },
        registry: {
            list: () => [spec],
            getSpec: () => spec,
            acquire: () =>
                Promise.reject(new Error("no database in this test")),
            acquireIsolated: () =>
                Promise.reject(new Error("no database in this test")),
        },
        logger: {
            debug: () => {},
            info: () => {},
            warn: () => {},
            error: () => {},
        },
    } as unknown as AppContext;
}

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
    while (cleanup.length > 0) {
        await cleanup.pop()?.();
    }
});

async function toolNames(profile: "readonly" | "full"): Promise<string[]> {
    const { server } = McpServerFactory.create(makeContext(profile));
    const [serverTransport, clientTransport] =
        InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "tool-registry-test", version: "1.0.0" });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    cleanup.push(async () => {
        await client.close();
        await server.close();
    });
    const { tools } = await client.listTools();
    return tools.map((tool) => tool.name).sort();
}

async function serverVersion(): Promise<string | undefined> {
    const { server } = McpServerFactory.create(makeContext("readonly"));
    const [serverTransport, clientTransport] =
        InMemoryTransport.createLinkedPair();
    const client = new Client({
        name: "server-version-test",
        version: "1.0.0",
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    cleanup.push(async () => {
        await client.close();
        await server.close();
    });
    return client.getServerVersion()?.version;
}

describe("tool factories", () => {
    it("exposes every read-only tool and hides execute_sql", async () => {
        const names = await toolNames("readonly");
        expect(names).toEqual([...READ_ONLY_TOOLS].sort());
        expect(names).not.toContain("execute_sql");
    });

    it("adds execute_sql in the full profile", async () => {
        const names = await toolNames("full");
        expect(names).toEqual([...READ_ONLY_TOOLS, "execute_sql"].sort());
    });

    it("reports the version declared in package.json", async () => {
        const manifest = JSON.parse(
            readFileSync(new URL("../package.json", import.meta.url), "utf8"),
        ) as {
            version: string;
        };
        expect(await serverVersion()).toBe(manifest.version);
    });
});
