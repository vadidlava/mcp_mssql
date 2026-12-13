import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper } from "../../core/errors.js";
import { Numbers } from "../../core/numbers.js";
import type { SecurityInput } from "./contracts.js";
import { SecurityQueries } from "./queries.js";

export class SecurityService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async securityAudit(input: SecurityInput) {
        const limit = Numbers.clamp(input.limit, 200, 1, 1000);
        const warnings: string[] = [];

        const read = async (sql: string, database?: string) =>
            this.deps.reader.read(input.connection, database, sql, undefined, {
                maxRows: limit,
            });

        if (input.scope === "logins") {
            const result = await read(
                SecurityQueries.LOGINS_SQL,
                input.database,
            );
            return {
                connection: result.alias,
                database: result.database,
                scope: input.scope,
                rows: result.rows,
                truncated: result.truncated,
                warnings,
            };
        }

        if (input.scope === "users") {
            const result = await read(
                SecurityQueries.USERS_SQL,
                input.database,
            );
            return {
                connection: result.alias,
                database: result.database,
                scope: input.scope,
                rows: result.rows,
                truncated: result.truncated,
                warnings,
            };
        }

        if (input.scope === "roles") {
            const databaseRoles = await read(
                SecurityQueries.DATABASE_ROLES_SQL,
                input.database,
            );
            let serverRoles: Array<Record<string, unknown>> = [];
            let serverRolesTruncated = false;
            try {
                const result = await read(
                    SecurityQueries.SERVER_ROLES_SQL,
                    input.database,
                );
                serverRoles = result.rows;
                serverRolesTruncated = result.truncated;
            } catch (error) {
                warnings.push(
                    `Server role membership is unavailable: ${ErrorMapper.mapSqlError(error).message}`,
                );
            }
            return {
                connection: databaseRoles.alias,
                database: databaseRoles.database,
                scope: input.scope,
                databaseRoles: databaseRoles.rows,
                serverRoles,
                truncated: databaseRoles.truncated || serverRolesTruncated,
                warnings,
            };
        }

        if (input.scope === "permissions") {
            const result = await read(
                SecurityQueries.DATABASE_PERMISSIONS_SQL,
                input.database,
            );
            return {
                connection: result.alias,
                database: result.database,
                scope: input.scope,
                rows: result.rows,
                truncated: result.truncated,
                warnings,
            };
        }

        if (input.scope === "object_permissions") {
            const result = await read(
                SecurityQueries.OBJECT_PERMISSIONS_SQL,
                input.database,
            );
            return {
                connection: result.alias,
                database: result.database,
                scope: input.scope,
                rows: result.rows,
                truncated: result.truncated,
                warnings,
            };
        }

        const result = await read(
            SecurityQueries.SERVER_PERMISSIONS_SQL,
            input.database,
        );
        return {
            connection: result.alias,
            database: result.database,
            scope: input.scope,
            rows: result.rows,
            truncated: result.truncated,
            warnings,
        };
    }
}
