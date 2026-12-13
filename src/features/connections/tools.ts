import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import {
    connectionTestSchema,
    connectionsListSchema,
    databasesListSchema,
} from "./contracts.js";
import type { ConnectionsService } from "./service.js";

export class ConnectionsToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: ConnectionsService,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "connections_list",
            {
                title: "List SQL Server connections",
                description:
                    "List the configured SQL Server connections (aliases, server, default database, access mode and effective TLS settings). Never returns passwords and does not open a connection.",
                inputSchema: connectionsListSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async () => this.service.listConnections(),
        );

        this.registrar.register(
            server,
            "connections_test",
            {
                title: "Test SQL Server connections",
                description:
                    "Open a connection and return the server version, current database, login and effective TLS settings. If connection is omitted, tests every configured connection.",
                inputSchema: connectionTestSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.testConnections(args.connection),
        );

        this.registrar.register(
            server,
            "databases_list",
            {
                title: "List databases",
                description:
                    "List the databases visible to the SQL login, including state, recovery model and size in MB.",
                inputSchema: databasesListSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.listDatabases(args.connection),
        );
    }
}
