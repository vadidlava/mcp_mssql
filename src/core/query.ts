import type { AppContext } from "./context.js";
import { ConfigProvider } from "./config.js";
import { RowStream, type QueryParams, type QuerySummary } from "./stream.js";

export interface ReadOptions {
    maxRows?: number;
    timeoutMs?: number;
    maxCellChars?: number;
}

export interface ReadResult extends QuerySummary {
    alias: string;
    database: string;
}

/**
 * Read path shared by the features: acquires a pooled connection, applies the
 * configured limits and returns the aggregated summary.
 */
export class SqlReader {
    private readonly provider: ConfigProvider;

    constructor(private readonly context: AppContext) {
        this.provider = new ConfigProvider(context.config);
    }

    async read(
        alias: string | undefined,
        database: string | undefined,
        sqlText: string,
        params?: QueryParams,
        options: ReadOptions = {},
    ): Promise<ReadResult> {
        const acquired = await this.context.registry.acquire(alias, database);
        const summary = await RowStream.collectRows(
            acquired.pool,
            sqlText,
            params,
            {
                maxRows:
                    options.maxRows ??
                    this.provider.effectiveMaxRows(acquired.spec),
                timeoutMs: options.timeoutMs ?? acquired.spec.queryTimeoutMs,
                maxCellChars:
                    options.maxCellChars ??
                    this.context.config.limits.maxCellChars,
                maxMemoryBytes:
                    this.context.config.limits.maxMemoryMb * 1024 * 1024,
                logger: this.context.logger,
            },
        );
        return {
            ...summary,
            alias: acquired.alias,
            database: acquired.database,
        };
    }
}
