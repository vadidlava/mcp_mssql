import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const repoRoot = resolve(import.meta.dirname, "..", "..");
const distEntry = resolve(repoRoot, "dist/index.js");

export function expandEnv(value, env = process.env) {
    const unresolved = [];
    const text = String(value).replace(
        /\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g,
        (_, name) => {
            if (env[name] === undefined) unresolved.push(name);
            return env[name] ?? "";
        },
    );
    return { text, unresolved };
}

function isServerSpec(value) {
    return (
        value !== null &&
        typeof value === "object" &&
        ("command" in value || "type" in value || "url" in value)
    );
}

function normalize(alias, spec, env) {
    const command = Array.isArray(spec.command)
        ? spec.command[0]
        : spec.command;
    const rawArgs = Array.isArray(spec.command)
        ? spec.command.slice(1)
        : (spec.args ?? []);
    const unresolved = new Set();
    const args = rawArgs.map((arg) => {
        const expanded = expandEnv(arg, env);
        expanded.unresolved.forEach((name) => unresolved.add(name));
        return expanded.text;
    });
    const values = {};
    for (const [key, value] of Object.entries(
        spec.environment ?? spec.env ?? {},
    )) {
        const expanded = expandEnv(value, env);
        expanded.unresolved.forEach((name) => unresolved.add(name));
        values[key] = expanded.text;
    }
    return {
        alias,
        disabled: spec.disabled === true,
        remote:
            spec.type === "remote" ||
            spec.type === "sse" ||
            spec.url !== undefined,
        command,
        args,
        env: values,
        unresolved: [...unresolved],
    };
}

/**
 * Lists the MCP servers that the QA scripts should start.
 *
 * - MSSQL_QA_CONFIG=<path>: any MCP client configuration file. Accepted shapes:
 *   OpenCode (`mcp.servers`, or the flat `mcp` map) and `mcpServers`
 *   (Claude Desktop, Codex-style clients). `{env:NAME}` values are expanded.
 * - Without MSSQL_QA_CONFIG: one server named `default` built from the MSSQL_*
 *   variables already in the environment, using this repository's dist/index.js.
 */
export function loadQaServers(env = process.env) {
    const configPath = env.MSSQL_QA_CONFIG?.trim();
    if (!configPath) {
        if (!env.MSSQL_SERVER) {
            throw new Error(
                "Set MSSQL_QA_CONFIG to an MCP client configuration file, or MSSQL_SERVER (with MSSQL_* variables) for a single server.",
            );
        }
        return {
            default: normalize(
                "default",
                { command: process.execPath, args: [distEntry] },
                env,
            ),
        };
    }

    const document = JSON.parse(readFileSync(resolve(configPath), "utf8"));
    const declared =
        document?.mcp?.servers ?? document?.mcpServers ?? document?.mcp ?? {};
    const servers = {};
    for (const [alias, spec] of Object.entries(declared)) {
        if (isServerSpec(spec)) servers[alias] = normalize(alias, spec, env);
    }
    return servers;
}
