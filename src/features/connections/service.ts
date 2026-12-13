import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper } from "../../core/errors.js";

export class ConnectionsService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    listConnections() {
        return {
            profile: this.context.config.profile,
            defaultConnection: this.context.config.defaultAlias ?? null,
            connections: this.context.registry.list().map((spec) => ({
                alias: spec.alias,
                server: spec.server,
                port: spec.port,
                database: spec.database,
                auth: spec.auth.type,
                access: spec.access,
                effectiveAccess:
                    this.context.config.profile === "readonly"
                        ? "readonly"
                        : spec.access,
                encrypt: spec.encrypt,
                trustServerCertificate: spec.trustServerCertificate,
                isDefault: spec.alias === this.context.config.defaultAlias,
            })),
        };
    }

    async testConnections(alias?: string) {
        const aliases = alias
            ? [this.context.registry.getSpec(alias).alias]
            : this.context.registry.list().map((spec) => spec.alias);

        const results = await Promise.all(
            aliases.map(async (currentAlias) => {
                const startedAt = Date.now();
                const spec = this.context.registry.getSpec(currentAlias);
                const tls = {
                    encrypt: spec.encrypt,
                    trustServerCertificate: spec.trustServerCertificate,
                };
                try {
                    const result = await this.deps.reader.read(
                        currentAlias,
                        undefined,
                        `SELECT
             CAST(@@VERSION AS nvarchar(4000)) AS version,
             DB_NAME() AS database_name,
             SUSER_SNAME() AS login_name,
             GETUTCDATE() AS server_utc`,
                        undefined,
                        { maxRows: 1 },
                    );
                    return {
                        alias: currentAlias,
                        ok: true,
                        elapsedMs: Date.now() - startedAt,
                        ...tls,
                        ...(result.rows[0] ?? {}),
                    };
                } catch (error) {
                    return {
                        alias: currentAlias,
                        ok: false,
                        elapsedMs: Date.now() - startedAt,
                        ...tls,
                        error: ErrorMapper.mapSqlError(error).message,
                    };
                }
            }),
        );

        return { connections: results };
    }

    async listDatabases(alias?: string) {
        const sql = `
    SELECT
      d.name,
      d.database_id,
      d.state_desc,
      d.recovery_model_desc,
      CAST(SUM(CAST(mf.size AS bigint)) * 8.0 / 1024 AS decimal(18, 2)) AS size_mb
    FROM sys.databases AS d
    LEFT JOIN sys.master_files AS mf ON mf.database_id = d.database_id
    GROUP BY d.name, d.database_id, d.state_desc, d.recovery_model_desc
    ORDER BY d.name`;
        const result = await this.deps.reader.read(
            alias,
            undefined,
            sql,
            undefined,
            { maxRows: 500 },
        );
        return {
            connection: result.alias,
            databases: result.rows,
            truncated: result.truncated,
        };
    }
}
