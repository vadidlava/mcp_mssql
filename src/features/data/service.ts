import { ConfigProvider } from "../../core/config.js";
import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { ResultFormatter } from "../../core/format.js";
import { SqlGuard } from "../../core/guard.js";
import { Numbers } from "../../core/numbers.js";
import { SqlText } from "../../core/sql.js";
import { RowStream, type QueryParams } from "../../core/stream.js";
import { TransactionRunner } from "../../core/transactions.js";
import { CatalogService } from "../catalog/service.js";
import type {
    DataSearchInput,
    QueryPlanInput,
    QueryRunInput,
    TableProfileInput,
    TableSampleInput,
} from "./contracts.js";

interface ColumnInfo {
    name: string;
    dataType: string;
    baseType: string;
}

function validateColumns(
    requested: string[] | undefined,
    available: Record<string, unknown>[],
): ColumnInfo[] {
    const all = available.map((column) => ({
        name: String(column.name),
        dataType: String(column.data_type ?? ""),
        baseType: String(column.base_data_type ?? column.data_type ?? ""),
    }));
    if (!requested || requested.length === 0) return all;
    const byLowerName = new Map(
        all.map((column) => [column.name.toLowerCase(), column]),
    );
    return requested.map((name) => {
        const match = byLowerName.get(name.toLowerCase());
        if (!match) {
            throw new AppError(
                "VALIDATION_ERROR",
                `Column "${name}" was not found on the selected object.`,
                {
                    hint: `Available columns: ${all.map((column) => column.name).join(", ")}.`,
                },
            );
        }
        return match;
    });
}

function profileable(column: ColumnInfo): boolean {
    const skipped = new Set([
        "text",
        "ntext",
        "image",
        "xml",
        "varbinary",
        "binary",
        "timestamp",
        "rowversion",
        "geography",
        "geometry",
        "hierarchyid",
        "sql_variant",
    ]);
    return !skipped.has(column.baseType.toLowerCase());
}

function textLike(dataType: string): boolean {
    return ["char", "varchar", "nchar", "nvarchar", "text", "ntext"].includes(
        dataType.toLowerCase(),
    );
}

const EXACT_CAST_TYPES: Record<string, string> = {
    int: "int",
    bigint: "bigint",
    smallint: "smallint",
    tinyint: "tinyint",
    bit: "bit",
    decimal: "decimal(38,10)",
    numeric: "decimal(38,10)",
    money: "money",
    smallmoney: "smallmoney",
    float: "float",
    real: "real",
    date: "date",
    datetime: "datetime",
    datetime2: "datetime2",
    smalldatetime: "smalldatetime",
    datetimeoffset: "datetimeoffset",
    time: "time",
    uniqueidentifier: "uniqueidentifier",
};

function exactCondition(column: ColumnInfo): string | undefined {
    const identifier = SqlText.quoteIdent(column.name);
    if (textLike(column.baseType)) return `${identifier} = @value`;
    const castType = EXACT_CAST_TYPES[column.baseType.toLowerCase()];
    if (!castType) return undefined;
    return `${identifier} = TRY_CONVERT(${castType}, @value)`;
}

function searchable(dataType: string): boolean {
    const skipped = new Set([
        "image",
        "varbinary",
        "binary",
        "timestamp",
        "rowversion",
        "geography",
        "geometry",
        "hierarchyid",
    ]);
    return !skipped.has(dataType.toLowerCase());
}

function escapeLike(value: string): string {
    return value.replace(/[\\%_\[]/g, "\\$&");
}

export class DataService {
    private readonly provider: ConfigProvider;

    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
        private readonly catalog: CatalogService,
    ) {
        this.provider = new ConfigProvider(context.config);
    }

    async queryRun(input: QueryRunInput) {
        const batch = SqlText.normalizeBatch(input.sql);
        const classification = SqlGuard.assertReadOnly(batch, {
            allowVariables: true,
            allowOpenQuery: true,
        });
        const spec = this.context.registry.getSpec(input.connection);
        const maxRows = Numbers.clamp(
            input.maxRows,
            this.provider.effectiveMaxRows(spec),
            1,
            this.provider.effectiveMaxRows(spec),
        );
        const timeoutMs = Numbers.clamp(
            input.timeoutMs,
            spec.queryTimeoutMs,
            1,
            600000,
        );
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            batch,
            input.params,
            {
                maxRows,
                timeoutMs,
            },
        );

        const resultSets =
            result.resultSets.length > 1 ? result.resultSets : undefined;
        const primaryColumns = resultSets?.[0]?.columns ?? result.columns;
        const primaryRows = resultSets?.[0]?.rows ?? result.rows;
        const base = {
            connection: result.alias,
            database: result.database,
            columns: primaryColumns,
            rows: primaryRows,
            rowCount: primaryRows.length,
            truncated: result.truncated,
            cellsTruncated: result.cellsTruncated,
            rowsAffected: result.rowsAffected,
            elapsedMs: result.elapsedMs,
            statements: classification.statements,
            ...(result.duplicateColumns
                ? { duplicateColumns: result.duplicateColumns }
                : {}),
        };
        if (resultSets) {
            const fitted = ResultFormatter.fitResultSetsToChars(
                resultSets,
                this.context.config.limits.maxResponseChars,
                (sets, truncated) => ({
                    ...base,
                    columns: sets[0]?.columns ?? base.columns,
                    rows: sets[0]?.rows ?? [],
                    rowCount: sets[0]?.rows.length ?? 0,
                    resultSets: sets,
                    resultSetCount: sets.length,
                    truncated: truncated || base.truncated,
                }),
            );
            const first = fitted.sets[0];
            return {
                ...base,
                columns: first?.columns ?? base.columns,
                rows: first?.rows ?? [],
                rowCount: first?.rows.length ?? 0,
                truncated: fitted.truncated || base.truncated,
                resultSets: fitted.sets,
                resultSetCount: fitted.sets.length,
                multipleResultSets: true,
                note: "Multiple result sets; read resultSets for every block.",
            };
        }

        const fitted = ResultFormatter.fitRowsToChars(
            primaryRows,
            this.context.config.limits.maxResponseChars,
            (rows, truncated) => ({
                ...base,
                rows,
                rowCount: rows.length,
                truncated: truncated || base.truncated,
            }),
        );

        return {
            ...base,
            rows: fitted.rows,
            rowCount: fitted.rows.length,
            truncated: fitted.truncated || base.truncated,
        };
    }

    async tableSample(input: TableSampleInput) {
        const metadata = await this.catalog.getTableColumns(
            input.connection,
            input.database,
            input.schema,
            input.table,
        );
        const columns = validateColumns(input.columns, metadata.columns);
        if (columns.length === 0) {
            throw new AppError(
                "VALIDATION_ERROR",
                "The selected object has no columns.",
            );
        }
        const limit = Numbers.clamp(input.limit, 20, 1, 500);
        const selected = columns
            .map((column) => SqlText.quoteIdent(column.name))
            .join(", ");
        const query = `SELECT TOP (@limit) ${selected} FROM ${metadata.fullName}`;
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            query,
            { limit },
            { maxRows: limit },
        );
        const base = {
            connection: result.alias,
            database: result.database,
            object: metadata.object,
            columns: columns.map((column) => column.name),
            rows: result.rows,
            rowCount: result.rows.length,
            truncated: result.truncated,
            elapsedMs: result.elapsedMs,
        };
        const fitted = ResultFormatter.fitRowsToChars(
            result.rows,
            this.context.config.limits.maxResponseChars,
            (rows, truncated) => ({
                ...base,
                rows,
                rowCount: rows.length,
                truncated: truncated || base.truncated,
            }),
        );
        return {
            ...base,
            rows: fitted.rows,
            rowCount: fitted.rows.length,
            truncated: fitted.truncated || base.truncated,
        };
    }

    async tableProfile(input: TableProfileInput) {
        const metadata = await this.catalog.getTableColumns(
            input.connection,
            input.database,
            input.schema,
            input.table,
        );
        const requested = validateColumns(
            input.columns,
            metadata.columns,
        ).filter((column) => profileable(column));
        const selected = requested.slice(0, 20);
        if (selected.length === 0) {
            throw new AppError(
                "VALIDATION_ERROR",
                "No profileable columns were selected.",
                {
                    hint: "Provide columns, or choose a table with scalar columns (not only LOB, XML or spatial columns).",
                },
            );
        }

        const topValues = Numbers.clamp(input.topValues, 5, 1, 20);
        const timeoutMs = Numbers.clamp(
            input.timeoutMs,
            this.context.registry.getSpec(input.connection).queryTimeoutMs,
            1,
            600000,
        );
        const startedAt = Date.now();
        let totalRows: number | string | null = null;
        const columns: Array<Record<string, unknown>> = [];

        for (const column of selected) {
            const identifier = SqlText.quoteIdent(column.name);
            const bit = column.baseType.toLowerCase() === "bit";
            const minExpression = bit
                ? `MIN(CAST(${identifier} AS int))`
                : `MIN(${identifier})`;
            const maxExpression = bit
                ? `MAX(CAST(${identifier} AS int))`
                : `MAX(${identifier})`;
            const aggregateSql = `
      SELECT COUNT_BIG(*) AS row_count,
             COUNT_BIG(${identifier}) AS non_null_count,
             COUNT_BIG(DISTINCT ${identifier}) AS distinct_count,
             ${minExpression} AS min_value,
             ${maxExpression} AS max_value
      FROM ${metadata.fullName}`;

            try {
                const aggregate = await this.deps.reader.read(
                    input.connection,
                    input.database,
                    aggregateSql,
                    undefined,
                    { maxRows: 1, timeoutMs },
                );
                const stats = aggregate.rows[0] ?? {};
                totalRows =
                    (stats.row_count as number | string | undefined) ??
                    totalRows;

                const topSql = `
        SELECT TOP (@top) ${identifier} AS value, COUNT_BIG(*) AS count
        FROM ${metadata.fullName}
        WHERE ${identifier} IS NOT NULL
        GROUP BY ${identifier}
        ORDER BY COUNT_BIG(*) DESC`;
                const top = await this.deps.reader.read(
                    input.connection,
                    input.database,
                    topSql,
                    { top: topValues },
                    { maxRows: topValues, timeoutMs },
                );

                columns.push({
                    name: column.name,
                    dataType: column.dataType,
                    rowCount: stats.row_count ?? null,
                    nonNullCount: stats.non_null_count ?? null,
                    distinctCount: stats.distinct_count ?? null,
                    min: stats.min_value ?? null,
                    max: stats.max_value ?? null,
                    topValues: top.rows,
                });
            } catch (error) {
                columns.push({
                    name: column.name,
                    dataType: column.dataType,
                    error: ErrorMapper.mapSqlError(error).message,
                });
            }
        }

        return {
            connection: metadata.connection,
            database: metadata.database,
            object: metadata.object,
            rowCount: totalRows,
            columns,
            columnsTruncated: requested.length > selected.length,
            elapsedMs: Date.now() - startedAt,
        };
    }

    async dataSearch(input: DataSearchInput) {
        if (!input.tables?.length) {
            throw new AppError(
                "VALIDATION_ERROR",
                "At least one table is required for data_search.",
            );
        }
        if (input.tables.length > 10) {
            throw new AppError(
                "VALIDATION_ERROR",
                "data_search accepts at most 10 tables per call.",
            );
        }
        if (!input.value?.length) {
            throw new AppError(
                "VALIDATION_ERROR",
                "value is required for data_search.",
            );
        }

        const mode = input.mode ?? "exact";
        const perTable = Numbers.clamp(input.maxRowsPerTable, 5, 1, 50);
        const maxTotal = Numbers.clamp(input.maxTotalRows, 50, 1, 200);
        const matches: Array<Record<string, unknown>> = [];
        let totalRows = 0;
        let stopped = false;
        let anyHasMore = false;

        for (const table of input.tables) {
            if (totalRows >= maxTotal) {
                stopped = true;
                break;
            }
            const remaining = Math.max(0, maxTotal - totalRows);
            const tableLimit = Math.min(perTable, remaining);
            if (tableLimit === 0) {
                stopped = true;
                break;
            }

            try {
                const metadata = await this.catalog.getTableColumns(
                    input.connection,
                    input.database,
                    table.schema,
                    table.name,
                );
                const available = validateColumns(
                    input.columns,
                    metadata.columns,
                ).filter((column) => searchable(column.baseType));
                const candidates =
                    !input.columns || input.columns.length === 0
                        ? available
                              .sort(
                                  (left, right) =>
                                      Number(textLike(right.baseType)) -
                                      Number(textLike(left.baseType)),
                              )
                              .slice(0, 12)
                        : available.slice(0, 12);

                const searchColumns: ColumnInfo[] = [];
                const patterns: string[] = [];
                for (const column of candidates) {
                    const condition =
                        mode === "contains"
                            ? textLike(column.baseType)
                                ? `${SqlText.quoteIdent(column.name)} LIKE @pattern ESCAPE '\\'`
                                : undefined
                            : exactCondition(column);
                    if (condition) {
                        searchColumns.push(column);
                        patterns.push(condition);
                    }
                }

                if (searchColumns.length === 0) {
                    matches.push({
                        schema: String(metadata.object.schema_name),
                        table: String(metadata.object.name),
                        rows: [],
                        error: "No columns support the requested search mode.",
                    });
                    continue;
                }

                const matchedClauses = searchColumns.map(
                    (column, index) =>
                        `CASE WHEN ${patterns[index]} THEN ${SqlText.quoteLiteral(column.name + ";")} ELSE N'' END`,
                );
                // CONCAT requires at least two arguments in T-SQL; one searched
                // column is already a complete expression on its own.
                const matchedExpression =
                    matchedClauses.length === 1
                        ? matchedClauses[0]!
                        : `CONCAT(${matchedClauses.join(", ")})`;
                const query = `
        SELECT TOP (@limitPlusOne) *, ${matchedExpression} AS __matched_columns
        FROM ${metadata.fullName}
        WHERE ${patterns.join(" OR ")}`;

                const params: QueryParams =
                    mode === "contains"
                        ? {
                              pattern: `%${escapeLike(input.value)}%`,
                              limitPlusOne: tableLimit + 1,
                          }
                        : { value: input.value, limitPlusOne: tableLimit + 1 };
                const result = await this.deps.reader.read(
                    input.connection,
                    input.database,
                    query,
                    params,
                    {
                        maxRows: tableLimit + 1,
                    },
                );
                const rows = result.rows.slice(0, tableLimit);
                const hasMore =
                    result.rows.length > tableLimit || result.truncated;
                anyHasMore = anyHasMore || hasMore;
                totalRows += rows.length;
                matches.push({
                    schema: String(metadata.object.schema_name),
                    table: String(metadata.object.name),
                    columnsSearched: searchColumns.map((column) => column.name),
                    rows,
                    hasMore,
                    elapsedMs: result.elapsedMs,
                });
            } catch (error) {
                matches.push({
                    schema: table.schema ?? "dbo",
                    table: table.name,
                    rows: [],
                    error: ErrorMapper.mapSqlError(error).message,
                });
            }
        }

        return {
            connection: this.context.registry.getSpec(input.connection).alias,
            value: input.value,
            mode,
            totalRows,
            matches,
            truncated: stopped || anyHasMore,
        };
    }

    async queryPlan(input: QueryPlanInput) {
        const batch = SqlText.normalizeBatch(input.sql);
        SqlGuard.assertReadOnly(batch, {
            allowVariables: true,
            allowOpenQuery: true,
        });
        const spec = this.context.registry.getSpec(input.connection);
        const timeoutMs = Numbers.clamp(
            input.timeoutMs,
            spec.queryTimeoutMs,
            1,
            600000,
        );
        const acquired = await this.context.registry.acquireIsolated(
            input.connection,
            input.database,
        );
        const maxChars = Numbers.clamp(input.maxChars, 50000, 1000, 500000);
        const startedAt = Date.now();

        const request = RowStream.createRequest(acquired.pool, timeoutMs);
        try {
            // mssql releases the connection after each request. A second request can
            // therefore receive a reset session where SHOWPLAN_XML is no longer ON.
            // Reuse one Request object for ON, the query and OFF.
            await request.batch("SET SHOWPLAN_XML ON");
            RowStream.bindParams(request, input.params);
            const result = await request.query(batch);
            const planRows = result.recordset ?? [];
            const planTexts = planRows
                .map((row) => Object.values(row)[0])
                .filter(
                    (value): value is string =>
                        typeof value === "string" && value.length > 0,
                )
                .map((value) => ResultFormatter.truncate(value, maxChars));

            const firstPlan = planTexts[0];
            if (!firstPlan) {
                throw new AppError(
                    "NOT_FOUND",
                    "SQL Server did not return an XML query plan.",
                );
            }

            return {
                connection: acquired.alias,
                database: acquired.database,
                planXml: firstPlan.text,
                ...(planTexts.length > 1
                    ? { plans: planTexts.map((plan) => plan.text) }
                    : {}),
                truncated: planTexts.some((plan) => plan.truncated),
                elapsedMs: Date.now() - startedAt,
            };
        } catch (error) {
            throw ErrorMapper.mapSqlError(error);
        } finally {
            try {
                await request.batch("SET SHOWPLAN_XML OFF");
            } catch (error) {
                this.context.logger.warn("SHOWPLAN_XML reset failed", {
                    connection: acquired.alias,
                    database: acquired.database,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
            }
            await TransactionRunner.closeQuietly(
                () => acquired.close(),
                this.context.logger,
                "query_plan isolated pool",
            );
        }
    }
}
