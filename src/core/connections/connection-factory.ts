import type sql from "mssql";
import type { ConnectionSpec } from "../config.js";
import { ConnectionStrategyFactory } from "./strategies.js";

/**
 * Entry point used by the pool registry: selects the authentication strategy
 * for the connection spec and delegates pool creation to it.
 */
export class ConnectionFactory {
    async create(
        spec: ConnectionSpec,
        database: string,
    ): Promise<sql.ConnectionPool> {
        return ConnectionStrategyFactory.for(spec).create(spec, database);
    }
}
