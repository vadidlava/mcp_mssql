import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { Numbers } from "../../core/numbers.js";
import type {
    ActivityInput,
    DiagnosticsTarget,
    PerformanceInput,
    PerformanceMetric,
    PerformanceReport,
} from "./contracts.js";
import { DiagnosticsQueries } from "./queries.js";

function permissionError(error: unknown, hint: string): AppError {
    const mapped = ErrorMapper.mapSqlError(error);
    if (mapped.code === "PERMISSION_DENIED") {
        return new AppError("PERMISSION_DENIED", mapped.message, {
            hint,
            cause: error,
        });
    }
    return mapped;
}

export class DiagnosticsService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async serverInfo(input: DiagnosticsTarget) {
        const base = await this.deps.reader.read(
            input.connection,
            input.database,
            DiagnosticsQueries.SERVER_PROPERTIES_SQL,
            undefined,
            {
                maxRows: 1,
            },
        );
        const warnings: string[] = [];
        let dmv: Record<string, unknown> = {};
        try {
            const result = await this.deps.reader.read(
                input.connection,
                input.database,
                DiagnosticsQueries.SERVER_DMV_SQL,
                undefined,
                {
                    maxRows: 1,
                },
            );
            dmv = result.rows[0] ?? {};
        } catch (error) {
            warnings.push(
                `${ErrorMapper.mapSqlError(error).message} (sys.dm_os_sys_info requires VIEW SERVER STATE)`,
            );
        }

        return {
            connection: base.alias,
            database: base.database,
            server: { ...(base.rows[0] ?? {}), ...dmv },
            warnings,
        };
    }

    async databaseHealth(input: DiagnosticsTarget) {
        const database = input.database?.trim() || null;
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            DiagnosticsQueries.DATABASE_HEALTH_SQL,
            { database },
            { maxRows: 2000 },
        );

        if (database && result.rows.length === 0) {
            throw new AppError(
                "NOT_FOUND",
                `Database "${database}" was not found or is not visible.`,
            );
        }

        const grouped = new Map<
            string,
            Record<string, unknown> & { files: Array<Record<string, unknown>> }
        >();
        for (const row of result.rows) {
            const name = String(row.name);
            let entry = grouped.get(name);
            if (!entry) {
                entry = {
                    name,
                    database_id: row.database_id,
                    state_desc: row.state_desc,
                    recovery_model_desc: row.recovery_model_desc,
                    log_reuse_wait_desc: row.log_reuse_wait_desc,
                    is_read_only: row.is_read_only,
                    create_date: row.create_date,
                    compatibility_level: row.compatibility_level,
                    files: [],
                };
                grouped.set(name, entry);
            }
            entry.files.push({
                file_id: row.file_id,
                file_type: row.file_type,
                logical_name: row.logical_name,
                physical_name: row.physical_name,
                size_mb: row.size_mb,
                used_mb: row.used_mb,
            });
        }

        const warnings: string[] = [];
        let lastBackups: Array<Record<string, unknown>> = [];
        try {
            const backups = await this.deps.reader.read(
                input.connection,
                input.database,
                DiagnosticsQueries.LAST_BACKUP_SQL,
                { database },
                { maxRows: 2000 },
            );
            lastBackups = backups.rows;
        } catch (error) {
            warnings.push(
                `Backup history is unavailable: ${ErrorMapper.mapSqlError(error).message}`,
            );
        }

        return {
            connection: result.alias,
            database: result.database,
            databases: Array.from(grouped.values()),
            lastBackups,
            warnings,
        };
    }

    async activitySnapshot(input: ActivityInput) {
        const limit = Numbers.clamp(input.limit, 50, 1, 200);
        try {
            const sessions = await this.deps.reader.read(
                input.connection,
                input.database,
                DiagnosticsQueries.ACTIVITY_SQL,
                {
                    limit: limit + 1,
                    includeIdle: input.includeIdle === true ? 1 : 0,
                },
                { maxRows: limit + 1 },
            );
            const blocking = await this.deps.reader.read(
                input.connection,
                input.database,
                DiagnosticsQueries.BLOCKING_SQL,
                undefined,
                {
                    maxRows: 201,
                },
            );
            return {
                connection: sessions.alias,
                database: sessions.database,
                sessions: sessions.rows.slice(0, limit),
                blocking: blocking.rows.slice(0, 200),
                truncated:
                    sessions.rows.length > limit ||
                    sessions.truncated ||
                    blocking.rows.length > 200 ||
                    blocking.truncated,
            };
        } catch (error) {
            throw permissionError(
                error,
                "activity_snapshot requires VIEW SERVER STATE.",
            );
        }
    }

    async performanceReport(input: PerformanceInput) {
        const limit = Numbers.clamp(input.limit, 20, 1, 100);
        const queryLimit = limit + 1;
        const database = input.database?.trim() || null;
        const metric: PerformanceMetric = input.metric ?? "cpu";
        const orderBy = {
            cpu: "qs.total_worker_time",
            elapsed: "qs.total_elapsed_time",
            reads: "qs.total_logical_reads",
            writes: "qs.total_logical_writes",
            executions: "qs.execution_count",
        }[metric];
        if (!orderBy) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Unknown performance metric "${String(metric)}".`,
            );
        }

        let sql: string;
        let params: Record<string, string | number | boolean | null>;
        switch (input.report) {
            case "top_queries":
                sql = DiagnosticsQueries.topQueriesSql(orderBy);
                params = { limit: queryLimit, database };
                break;
            case "waits":
                sql = DiagnosticsQueries.WAITS_SQL;
                params = { limit: queryLimit };
                break;
            case "missing_indexes":
                sql = DiagnosticsQueries.MISSING_INDEXES_SQL;
                params = { limit: queryLimit, database };
                break;
            case "index_usage":
                sql = DiagnosticsQueries.INDEX_USAGE_SQL;
                params = { limit: queryLimit };
                break;
            default:
                throw new AppError(
                    "VALIDATION_ERROR",
                    `Unknown performance report "${String(input.report)}".`,
                );
        }

        try {
            const result = await this.deps.reader.read(
                input.connection,
                input.database,
                sql,
                params,
                {
                    maxRows: queryLimit,
                    timeoutMs: 30000,
                },
            );
            const rows = result.rows.slice(0, limit);
            return {
                connection: result.alias,
                database: result.database,
                report: input.report,
                ...(input.report === "top_queries" ? { metric } : {}),
                rows,
                truncated: result.rows.length > limit || result.truncated,
                ...(input.report === "missing_indexes"
                    ? {
                          note: "Missing-index recommendations are advisory; review write cost and existing indexes before creating any.",
                      }
                    : {}),
            };
        } catch (error) {
            throw permissionError(
                error,
                "performance_report requires VIEW SERVER STATE (and VIEW DATABASE STATE for database-scoped reports).",
            );
        }
    }
}
