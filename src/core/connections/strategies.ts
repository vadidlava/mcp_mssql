import sql from "mssql";
import type { ConnectionSpec } from "../config.js";
import { AppError, ErrorMapper } from "../errors.js";
import { RowStream, type SqlDriver } from "../stream.js";

type MsNodeSqlModule = SqlDriver & {
    ConnectionPool: new (config: unknown) => sql.ConnectionPool;
};

/**
 * One authentication strategy per login type. Each one builds and connects a
 * pool and registers the driver that the pool must use for later requests.
 */
export interface ConnectionStrategy {
    create(spec: ConnectionSpec, database: string): Promise<sql.ConnectionPool>;
}

export class WindowsAuthStrategy implements ConnectionStrategy {
    async create(
        spec: ConnectionSpec,
        database: string,
    ): Promise<sql.ConnectionPool> {
        if (spec.auth.type !== "windows") {
            throw new AppError(
                "INTERNAL_ERROR",
                "WindowsAuthStrategy received a non-Windows connection spec.",
            );
        }

        let module: MsNodeSqlModule;
        try {
            const moduleName = "mssql/msnodesqlv8.js";
            const loaded = (await import(moduleName)) as unknown as
                MsNodeSqlModule | { default: MsNodeSqlModule };
            module = "default" in loaded ? loaded.default : loaded;
        } catch (error) {
            throw new AppError(
                "CONNECTION_ERROR",
                "Windows authentication requires the optional msnodesqlv8 package.",
                {
                    hint: "Run npm install msnodesqlv8 and make sure ODBC Driver 18 for SQL Server is installed.",
                    cause: error,
                },
            );
        }

        const config = {
            server: spec.server,
            port: spec.port,
            database,
            driver: spec.auth.driver ?? spec.odbcDriver,
            connectionTimeout: spec.connectTimeoutMs,
            requestTimeout: spec.queryTimeoutMs,
            pool: spec.pool,
            options: {
                trustedConnection: true,
                encrypt: spec.encrypt,
                trustServerCertificate: spec.trustServerCertificate,
                ...(spec.instance ? { instanceName: spec.instance } : {}),
            },
        };

        try {
            const pool = new module.ConnectionPool(config);
            await pool.connect();
            RowStream.attachDriver(pool, {
                Request: module.Request,
                Transaction: module.Transaction,
            });
            return pool;
        } catch (error) {
            throw ErrorMapper.mapSqlError(error);
        }
    }
}

export class SqlLoginStrategy implements ConnectionStrategy {
    async create(
        spec: ConnectionSpec,
        database: string,
    ): Promise<sql.ConnectionPool> {
        if (spec.auth.type !== "sql") {
            throw new AppError(
                "INTERNAL_ERROR",
                "SqlLoginStrategy received a non-SQL connection spec.",
            );
        }

        const config: sql.config = {
            server: spec.server,
            port: spec.port,
            database,
            user: spec.auth.user,
            password: spec.auth.password,
            connectionTimeout: spec.connectTimeoutMs,
            requestTimeout: spec.queryTimeoutMs,
            pool: {
                max: spec.pool.max,
                min: spec.pool.min,
                idleTimeoutMillis: spec.pool.idleTimeoutMillis,
            },
            options: {
                encrypt: spec.encrypt,
                trustServerCertificate: spec.trustServerCertificate,
                packetSize: spec.packetSize,
                appName: spec.appName,
                enableArithAbort: true,
                ...(spec.instance ? { instanceName: spec.instance } : {}),
            },
        };

        try {
            const pool = new sql.ConnectionPool(config);
            await pool.connect();
            RowStream.attachDriver(pool, {
                Request: sql.Request as unknown as SqlDriver["Request"],
                Transaction: sql.Transaction,
            });
            return pool;
        } catch (error) {
            throw ErrorMapper.mapSqlError(error);
        }
    }
}

export class ConnectionStrategyFactory {
    static for(spec: ConnectionSpec): ConnectionStrategy {
        return spec.auth.type === "windows"
            ? new WindowsAuthStrategy()
            : new SqlLoginStrategy();
    }
}
