import os from "node:os";
import path from "node:path";
import { AppError } from "./errors.js";

export type AccessMode = "readonly" | "readwrite";
export type Profile = "readonly" | "full";
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface SqlAuthConfig {
    type: "sql";
    user: string;
    password: string;
}

export interface WindowsAuthConfig {
    type: "windows";
    driver?: string;
}

export interface ConnectionSpec {
    alias: string;
    server: string;
    port: number;
    instance?: string;
    database: string;
    auth: SqlAuthConfig | WindowsAuthConfig;
    access: AccessMode;
    encrypt: boolean;
    trustServerCertificate: boolean;
    packetSize: number;
    pool: {
        max: number;
        min: number;
        idleTimeoutMillis: number;
    };
    queryTimeoutMs: number;
    connectTimeoutMs: number;
    maxRows?: number;
    maxAffectedRows: number;
    allowUnmanagedBatch: boolean;
    appName: string;
    odbcDriver?: string;
}

export interface Limits {
    maxRows: number;
    maxResponseChars: number;
    maxCellChars: number;
    queryTimeoutMs: number;
    maxExportRows: number;
    maxExportBytes: number;
    exportTimeoutMs: number;
    maxConcurrentExports: number;
    maxMemoryMb: number;
    maxAffectedRows: number;
}

export interface ExportConfig {
    directory: string;
    retentionHours: number;
    csvBom: boolean;
}

export interface AppConfig {
    profile: Profile;
    requireDestructiveApproval: boolean;
    connections: Record<string, ConnectionSpec>;
    defaultAlias?: string;
    limits: Limits;
    export: ExportConfig;
    allowedProcedures: string[];
    allowAllProcedures: boolean;
    logLevel: LogLevel;
}

export type Env = Record<string, string | undefined>;

const DEFAULT_ALLOWED_PROCEDURES = [
    "sp_help",
    "sp_helpdb",
    "sp_helptext",
    "sp_columns",
    "sp_pkeys",
    "sp_fkeys",
    "sp_statistics",
];

const ALIAS_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

/**
 * Environment parsing. Configuration is environment-only: there is no
 * `connections.json` and no runtime mutation of a loaded config.
 */
export class ConfigLoader {
    static load(env: Env = process.env): AppConfig {
        const map = ConfigLoader.envMap(env);

        const limits: Limits = {
            maxRows: ConfigLoader.readInt(map, "MSSQL_MCP_MAX_ROWS", 500, 1),
            maxResponseChars: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_RESPONSE_CHARS",
                50000,
                1000,
                2_000_000,
            ),
            maxCellChars: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_CELL_CHARS",
                8000,
                100,
                2_000_000,
            ),
            queryTimeoutMs: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_QUERY_TIMEOUT_MS",
                30000,
                1,
            ),
            maxExportRows: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_EXPORT_ROWS",
                1_000_000,
                1,
            ),
            maxExportBytes: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_EXPORT_BYTES",
                1_073_741_824,
                1024,
            ),
            exportTimeoutMs: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_EXPORT_TIMEOUT_MS",
                600_000,
                1000,
            ),
            maxConcurrentExports: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_CONCURRENT_EXPORTS",
                2,
                1,
                20,
            ),
            maxMemoryMb: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_MEMORY_MB",
                512,
                64,
                32768,
            ),
            maxAffectedRows: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_MAX_AFFECTED_ROWS",
                1000,
                0,
            ),
        };

        const exportConfig: ExportConfig = {
            directory: ConfigLoader.resolvePath(
                ConfigLoader.readString(map, "MSSQL_MCP_EXPORT_DIR") ??
                    path.join(os.tmpdir(), "mssql_mcp_exports"),
            ),
            retentionHours: ConfigLoader.readInt(
                map,
                "MSSQL_MCP_EXPORT_RETENTION_HOURS",
                24,
                1,
                24 * 30,
            ),
            csvBom: ConfigLoader.readBool(map, "MSSQL_MCP_CSV_BOM", false),
        };

        const logLevel = ConfigLoader.readEnum(
            map,
            "MSSQL_MCP_LOG_LEVEL",
            ["debug", "info", "warn", "error"] as const,
            "info",
        );
        const allowList = ConfigLoader.readList(map, "MSSQL_MCP_CONNECTIONS");
        const connections: Record<string, ConnectionSpec> = {};

        const simpleAccess = ConfigLoader.readEnum(
            map,
            "MSSQL_ACCESS",
            ["readonly", "readwrite"] as const,
            ConfigLoader.readString(map, "MSSQL_COMMAND")?.toLowerCase() ===
                "execute_sql"
                ? "readwrite"
                : "readonly",
        );

        const shouldLoadSimple = allowList
            ? allowList.some((alias) => alias.toLowerCase() === "default")
            : true;
        if (
            shouldLoadSimple &&
            allowList &&
            ConfigLoader.readString(map, "MSSQL_SERVER") === undefined
        ) {
            throw new AppError(
                "CONFIG_ERROR",
                'MSSQL_MCP_CONNECTIONS includes "default" but MSSQL_SERVER is not set.',
            );
        }
        if (
            shouldLoadSimple &&
            ConfigLoader.readString(map, "MSSQL_SERVER") !== undefined
        ) {
            const spec: ConnectionSpec = {
                ...ConfigLoader.parseConnection(
                    map,
                    "default",
                    "MSSQL",
                    limits,
                ),
                access: simpleAccess,
            };
            connections[spec.alias] = spec;
        }

        const aliases = allowList
            ? allowList
                  .map((alias) => alias.trim())
                  .filter((alias) => alias.toLowerCase() !== "default")
            : Array.from(map.keys())
                  .map(
                      (key) =>
                          /^MSSQL_CONN_([A-Z0-9_]+)_SERVER$/.exec(key)?.[1],
                  )
                  .filter((alias): alias is string => Boolean(alias));

        const seen = new Set<string>();
        for (const alias of aliases) {
            const normalized = alias.toLowerCase();
            if (!ALIAS_PATTERN.test(alias)) {
                throw new AppError(
                    "CONFIG_ERROR",
                    `Invalid connection alias "${alias}". Use letters, numbers and underscores, starting with a letter.`,
                );
            }
            if (seen.has(normalized)) continue;
            seen.add(normalized);
            if (normalized === "default") {
                throw new AppError(
                    "CONFIG_ERROR",
                    'The alias "default" is reserved for the simple MSSQL_* configuration.',
                );
            }
            const prefix = `MSSQL_CONN_${alias.toUpperCase()}`;
            connections[normalized] = ConfigLoader.parseConnection(
                map,
                normalized,
                prefix,
                limits,
            );
        }

        if (Object.keys(connections).length === 0) {
            throw new AppError(
                "CONFIG_ERROR",
                "No SQL Server connection configured.",
                {
                    hint: "Set MSSQL_SERVER, MSSQL_DATABASE and credentials, or define MSSQL_CONN_<ALIAS>_* variables.",
                },
            );
        }

        const defaultAlias = connections.default
            ? "default"
            : Object.keys(connections).length === 1
              ? Object.keys(connections)[0]
              : undefined;

        const requireDestructiveApproval = ConfigLoader.readBool(
            map,
            "MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL",
            true,
        );

        const explicitProfile = ConfigLoader.readString(
            map,
            "MSSQL_MCP_PROFILE",
        );
        const profile: Profile = explicitProfile
            ? ConfigLoader.readEnum(
                  map,
                  "MSSQL_MCP_PROFILE",
                  ["readonly", "full"] as const,
                  "readonly",
              )
            : Object.values(connections).some(
                    (connection) => connection.access === "readwrite",
                )
              ? "full"
              : "readonly";

        return {
            profile,
            requireDestructiveApproval,
            connections,
            ...(defaultAlias ? { defaultAlias } : {}),
            limits,
            export: exportConfig,
            allowedProcedures:
                ConfigLoader.readList(map, "MSSQL_MCP_ALLOWED_PROCEDURES") ??
                DEFAULT_ALLOWED_PROCEDURES,
            allowAllProcedures: ConfigLoader.readBool(
                map,
                "MSSQL_MCP_ALLOW_ALL_PROCEDURES",
                false,
            ),
            logLevel,
        };
    }

    private static envMap(env: Env): Map<string, string> {
        const map = new Map<string, string>();
        for (const [rawKey, value] of Object.entries(env)) {
            if (value === undefined) continue;
            const key = rawKey.toUpperCase();
            const previous = map.get(key);
            if (previous !== undefined && previous !== value) {
                throw new AppError(
                    "CONFIG_ERROR",
                    `Environment variable ${key} is defined more than once with different values.`,
                );
            }
            map.set(key, value);
        }
        return map;
    }

    private static readString(
        env: Map<string, string>,
        name: string,
    ): string | undefined {
        const value = env.get(name);
        if (value === undefined || value.trim() === "") return undefined;
        return value.trim();
    }

    private static requiredString(
        env: Map<string, string>,
        name: string,
    ): string {
        const value = ConfigLoader.readString(env, name);
        if (value === undefined) {
            throw new AppError(
                "CONFIG_ERROR",
                `Missing required environment variable ${name}.`,
            );
        }
        return value;
    }

    private static requiredSecret(
        env: Map<string, string>,
        name: string,
    ): string {
        const value = env.get(name);
        if (value === undefined || value.length === 0) {
            throw new AppError(
                "CONFIG_ERROR",
                `Missing required environment variable ${name}.`,
            );
        }
        return value;
    }

    private static readInt(
        env: Map<string, string>,
        name: string,
        fallback: number,
        min = 0,
        max = Number.MAX_SAFE_INTEGER,
    ): number {
        const raw = ConfigLoader.readString(env, name);
        if (raw === undefined) return fallback;
        const value = Number(raw);
        if (!Number.isInteger(value) || value < min || value > max) {
            throw new AppError(
                "CONFIG_ERROR",
                `${name} must be an integer between ${min} and ${max}.`,
            );
        }
        return value;
    }

    private static readSecondsAsMs(
        env: Map<string, string>,
        name: string,
        fallback: number,
    ): number {
        const raw = ConfigLoader.readString(env, name);
        if (raw === undefined) return fallback;
        const seconds = Number(raw);
        if (!Number.isFinite(seconds) || seconds <= 0) {
            throw new AppError(
                "CONFIG_ERROR",
                `${name} must be a positive number of seconds.`,
            );
        }
        return Math.round(seconds * 1000);
    }

    private static readBool(
        env: Map<string, string>,
        name: string,
        fallback: boolean,
    ): boolean {
        const raw = ConfigLoader.readString(env, name)?.toLowerCase();
        if (raw === undefined) return fallback;
        if (["1", "true", "yes", "on"].includes(raw)) return true;
        if (["0", "false", "no", "off"].includes(raw)) return false;
        throw new AppError("CONFIG_ERROR", `${name} must be true or false.`);
    }

    /**
     * For prefixed connections, fall back to the global MSSQL_* value when the
     * alias-specific variable is absent. Without this, an alias silently inherits
     * `TRUST_SERVER_CERTIFICATE=false` and fails the TLS handshake on self-signed servers.
     */
    private static readBoolScoped(
        env: Map<string, string>,
        prefix: string,
        name: string,
        fallback: boolean,
    ): boolean {
        if (
            prefix !== "MSSQL" &&
            ConfigLoader.readString(env, `${prefix}_${name}`) === undefined
        ) {
            return ConfigLoader.readBool(env, `MSSQL_${name}`, fallback);
        }
        return ConfigLoader.readBool(env, `${prefix}_${name}`, fallback);
    }

    private static readEnum<T extends string>(
        env: Map<string, string>,
        name: string,
        values: readonly T[],
        fallback: T,
    ): T {
        const raw = ConfigLoader.readString(env, name)?.toLowerCase();
        if (raw === undefined) return fallback;
        if (!values.includes(raw as T)) {
            throw new AppError(
                "CONFIG_ERROR",
                `${name} must be one of: ${values.join(", ")}.`,
            );
        }
        return raw as T;
    }

    private static readList(
        env: Map<string, string>,
        name: string,
    ): string[] | undefined {
        const raw = ConfigLoader.readString(env, name);
        if (raw === undefined) return undefined;
        const items = raw
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
        return items.length > 0 ? items : undefined;
    }

    private static resolvePath(value: string): string {
        if (value === "~") return os.homedir();
        if (value.startsWith("~/") || value.startsWith("~\\")) {
            return path.join(os.homedir(), value.slice(2));
        }
        return path.resolve(value);
    }

    private static timeoutMs(
        env: Map<string, string>,
        msName: string,
        secondsName: string,
        fallback: number,
    ): number {
        if (ConfigLoader.readString(env, msName) !== undefined)
            return ConfigLoader.readInt(env, msName, fallback, 1);
        return ConfigLoader.readSecondsAsMs(env, secondsName, fallback);
    }

    private static parseConnection(
        env: Map<string, string>,
        alias: string,
        prefix: string,
        defaults: Limits,
    ): ConnectionSpec {
        const upperAlias = alias.toUpperCase();
        const server = ConfigLoader.requiredString(env, `${prefix}_SERVER`);
        const database = ConfigLoader.requiredString(env, `${prefix}_DATABASE`);
        const windowsAuth = ConfigLoader.readBool(
            env,
            prefix === "MSSQL"
                ? "MSSQL_WINDOWS_AUTH"
                : `${prefix}_WINDOWS_AUTH`,
            false,
        );
        const authType = windowsAuth
            ? "windows"
            : ConfigLoader.readEnum(
                  env,
                  `${prefix}_AUTH`,
                  ["sql", "windows"],
                  "sql",
              );
        const access = ConfigLoader.readEnum(
            env,
            `${prefix}_ACCESS`,
            ["readonly", "readwrite"],
            "readonly",
        );

        const auth: SqlAuthConfig | WindowsAuthConfig =
            authType === "windows"
                ? {
                      type: "windows",
                      ...(ConfigLoader.readString(env, `${prefix}_DRIVER`)
                          ? {
                                driver: ConfigLoader.readString(
                                    env,
                                    `${prefix}_DRIVER`,
                                )!,
                            }
                          : {}),
                  }
                : {
                      type: "sql",
                      user: ConfigLoader.requiredSecret(env, `${prefix}_USER`),
                      password: ConfigLoader.requiredSecret(
                          env,
                          `${prefix}_PASSWORD`,
                      ),
                  };

        const instance = ConfigLoader.readString(env, `${prefix}_INSTANCE`);
        const queryTimeout = ConfigLoader.timeoutMs(
            env,
            `${prefix}_QUERY_TIMEOUT_MS`,
            `${prefix}_TIMEOUT`,
            defaults.queryTimeoutMs,
        );
        const connectTimeout = ConfigLoader.timeoutMs(
            env,
            `${prefix}_CONNECT_TIMEOUT_MS`,
            `${prefix}_CONNECTION_TIMEOUT`,
            15000,
        );

        return {
            alias: upperAlias.toLowerCase(),
            server,
            port: ConfigLoader.readInt(env, `${prefix}_PORT`, 1433, 1, 65535),
            ...(instance ? { instance } : {}),
            database,
            auth,
            access,
            encrypt: ConfigLoader.readBoolScoped(env, prefix, "ENCRYPT", true),
            trustServerCertificate: ConfigLoader.readBoolScoped(
                env,
                prefix,
                "TRUST_SERVER_CERTIFICATE",
                false,
            ),
            packetSize: ConfigLoader.readInt(
                env,
                `${prefix}_PACKET_SIZE`,
                32768,
                512,
                32768,
            ),
            pool: {
                max: ConfigLoader.readInt(
                    env,
                    `${prefix}_POOL_MAX`,
                    10,
                    1,
                    100,
                ),
                min: ConfigLoader.readInt(env, `${prefix}_POOL_MIN`, 0, 0, 100),
                idleTimeoutMillis: ConfigLoader.readInt(
                    env,
                    `${prefix}_POOL_IDLE_TIMEOUT_MS`,
                    30000,
                    1000,
                ),
            },
            queryTimeoutMs: queryTimeout,
            connectTimeoutMs: connectTimeout,
            ...(ConfigLoader.readString(env, `${prefix}_MAX_ROWS`) !== undefined
                ? {
                      maxRows: ConfigLoader.readInt(
                          env,
                          `${prefix}_MAX_ROWS`,
                          defaults.maxRows,
                          1,
                      ),
                  }
                : {}),
            maxAffectedRows: ConfigLoader.readInt(
                env,
                `${prefix}_MAX_AFFECTED_ROWS`,
                defaults.maxAffectedRows,
                0,
            ),
            allowUnmanagedBatch: ConfigLoader.readBool(
                env,
                `${prefix}_ALLOW_UNMANAGED_BATCH`,
                false,
            ),
            appName:
                ConfigLoader.readString(env, `${prefix}_APP_NAME`) ??
                "mssql-mcp",
            ...(ConfigLoader.readString(env, `${prefix}_DRIVER`)
                ? {
                      odbcDriver: ConfigLoader.readString(
                          env,
                          `${prefix}_DRIVER`,
                      )!,
                  }
                : {}),
        };
    }
}

/**
 * Resolves aliases and effective limits for an already validated config, so
 * feature code never re-reads the environment.
 */
export class ConfigProvider {
    constructor(readonly config: AppConfig) {}

    resolve(alias?: string): ConnectionSpec {
        if (alias) {
            const spec = this.config.connections[alias.toLowerCase()];
            if (!spec) {
                throw new AppError(
                    "NOT_FOUND",
                    `Unknown connection alias "${alias}".`,
                    {
                        hint: `Available connections: ${Object.keys(this.config.connections).join(", ")}.`,
                    },
                );
            }
            return spec;
        }
        if (this.config.defaultAlias)
            return this.config.connections[this.config.defaultAlias]!;
        throw new AppError(
            "VALIDATION_ERROR",
            "This operation needs a connection alias.",
            {
                hint: `Available connections: ${Object.keys(this.config.connections).join(", ")}.`,
            },
        );
    }

    effectiveMaxRows(spec: ConnectionSpec): number {
        return spec.maxRows ?? this.config.limits.maxRows;
    }
}
