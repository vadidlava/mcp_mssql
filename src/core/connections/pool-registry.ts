import type sql from "mssql";
import type { AppConfig, ConnectionSpec } from "../config.js";
import { ConfigProvider } from "../config.js";
import { AppError, ErrorMapper } from "../errors.js";
import type { Logger } from "../logger.js";
import { TransactionRunner } from "../transactions.js";
import type { ConnectionFactory } from "./connection-factory.js";

export interface AcquiredConnection {
    alias: string;
    database: string;
    key: string;
    spec: ConnectionSpec;
    pool: sql.ConnectionPool;
}

export class PoolRegistry {
    private readonly pools = new Map<string, Promise<sql.ConnectionPool>>();
    private readonly isolatedPools = new Set<sql.ConnectionPool>();
    private readonly provider: ConfigProvider;
    private closed = false;

    constructor(
        private readonly config: AppConfig,
        private readonly factory: ConnectionFactory,
        private readonly logger: Logger,
    ) {
        this.provider = new ConfigProvider(config);
    }

    list(): ConnectionSpec[] {
        return Object.values(this.config.connections);
    }

    getSpec(alias?: string): ConnectionSpec {
        return this.provider.resolve(alias);
    }

    async acquire(
        alias?: string,
        database?: string,
    ): Promise<AcquiredConnection> {
        if (this.closed)
            throw new AppError(
                "CONNECTION_ERROR",
                "The connection registry is shutting down.",
            );
        const spec = this.getSpec(alias);
        const selectedDatabase = database?.trim() || spec.database;
        const key = `${spec.alias}::${selectedDatabase}`;

        let entry = this.pools.get(key);
        if (!entry) {
            this.logger.debug("Creating SQL pool", {
                connection: spec.alias,
                database: selectedDatabase,
            });
            entry = this.factory
                .create(spec, selectedDatabase)
                .catch((error) => {
                    this.pools.delete(key);
                    throw ErrorMapper.mapSqlError(error);
                });
            this.pools.set(key, entry);
        }

        const pool = await entry;
        return {
            alias: spec.alias,
            database: selectedDatabase,
            key,
            spec,
            pool,
        };
    }

    async acquireIsolated(
        alias?: string,
        database?: string,
    ): Promise<AcquiredConnection & { close: () => Promise<void> }> {
        if (this.closed)
            throw new AppError(
                "CONNECTION_ERROR",
                "The connection registry is shutting down.",
            );
        const spec = this.getSpec(alias);
        const selectedDatabase = database?.trim() || spec.database;
        const isolatedSpec: ConnectionSpec = {
            ...spec,
            pool: {
                ...spec.pool,
                max: 1,
                min: 0,
            },
        };
        const pool = await this.factory.create(isolatedSpec, selectedDatabase);
        this.isolatedPools.add(pool);
        return {
            alias: spec.alias,
            database: selectedDatabase,
            key: `${spec.alias}::${selectedDatabase}::isolated`,
            spec: isolatedSpec,
            pool,
            close: async () => {
                this.isolatedPools.delete(pool);
                await TransactionRunner.closeQuietly(
                    () => pool.close(),
                    this.logger,
                    `isolated pool ${spec.alias}::${selectedDatabase}`,
                );
            },
        };
    }

    async closeAll(): Promise<void> {
        this.closed = true;
        const entries = Array.from(this.pools.entries());
        const isolated = Array.from(this.isolatedPools);
        this.isolatedPools.clear();
        await Promise.allSettled([
            ...entries.map(async ([key, promise]) => {
                try {
                    const pool = await promise;
                    await TransactionRunner.closeQuietly(
                        () => pool.close(),
                        this.logger,
                        `pool ${key}`,
                    );
                } catch (error) {
                    this.logger.warn("Pool acquisition failed", {
                        key,
                        ...ErrorMapper.toPublicError(error),
                    });
                }
            }),
            ...isolated.map((pool) =>
                TransactionRunner.closeQuietly(
                    () => pool.close(),
                    this.logger,
                    "isolated pool",
                ),
            ),
        ]);
        this.pools.clear();
    }
}
