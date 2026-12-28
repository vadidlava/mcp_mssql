import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFileSync } from "node:fs";
import type { AppContext } from "./core/context.js";
import type { ServiceDependencies } from "./core/dependencies.js";
import { SqlReader } from "./core/query.js";
import { CatalogService } from "./features/catalog/service.js";
import { CatalogToolFactory } from "./features/catalog/tools.js";
import { ConnectionsService } from "./features/connections/service.js";
import { ConnectionsToolFactory } from "./features/connections/tools.js";
import { ProcedureService } from "./features/data/procedure.js";
import { DataService } from "./features/data/service.js";
import { DataToolFactory } from "./features/data/tools.js";
import { BatchValidator } from "./features/data/validator.js";
import { DiagnosticsService } from "./features/diagnostics/service.js";
import { DiagnosticsToolFactory } from "./features/diagnostics/tools.js";
import { ExportJobManager } from "./features/export/jobs.js";
import { ExportService } from "./features/export/service.js";
import { ExportToolFactory } from "./features/export/tools.js";
import { SecurityService } from "./features/security/service.js";
import { SecurityToolFactory } from "./features/security/tools.js";
import { WriteService } from "./features/write/service.js";
import { WriteToolFactory } from "./features/write/tools.js";
import { ToolRegistrar } from "./mcp/registrar.js";

const SERVER_INSTRUCTIONS =
    "SQL Server MCP. Start with connections_list. Inspect schemas and objects before writing SQL. query_run is read-only and accepts SELECT/WITH plus DECLARE/SET of variables and table variables (SSMS GO separators are stripped). batch_validate compiles a batch with SET NOEXEC ON without executing it. procedure_exec calls allowlisted procedures in a transaction that is rolled back; procedures that commit are rejected. execute_sql runs DML/DDL only with confirm:true and is hidden in readonly profile. Use params, not string concatenation. For large results use export_start then export_status; export_cancel stops a job. Pass connection only when multiple aliases exist. Never echo credentials.";

export interface McpServerBundle {
    server: McpServer;
    jobs: ExportJobManager;
}

/**
 * Composition of the MCP surface: builds the services once, wires the shared
 * dependencies and lets each feature tool factory register its own tools.
 */
export class McpServerFactory {
    static create(context: AppContext): McpServerBundle {
        const version = McpServerFactory.packageVersion(context);
        const server = new McpServer(
            { name: "mssql-mcp", version },
            { instructions: SERVER_INSTRUCTIONS },
        );
        const registrar = new ToolRegistrar(context);
        const deps: ServiceDependencies = { reader: new SqlReader(context) };

        const connections = new ConnectionsService(context, deps);
        const catalog = new CatalogService(context, deps);
        const data = new DataService(context, deps, catalog);
        const procedure = new ProcedureService(context, deps);
        const validator = new BatchValidator(context);
        const diagnostics = new DiagnosticsService(context, deps);
        const security = new SecurityService(context, deps);
        const write = new WriteService(context, deps);
        const exportService = new ExportService(context, deps);
        const jobs = new ExportJobManager(context, exportService);

        new ConnectionsToolFactory(registrar, connections).register(server);
        new CatalogToolFactory(registrar, catalog).register(server);
        new DataToolFactory(registrar, data, procedure, validator).register(
            server,
        );
        new WriteToolFactory(registrar, write).register(server);
        new DiagnosticsToolFactory(registrar, diagnostics).register(server);
        new SecurityToolFactory(registrar, security).register(server);
        new ExportToolFactory(registrar, jobs).register(server);

        return { server, jobs };
    }

    /**
     * Clients see this version in the MCP initialize response, so it has to be the
     * published one. src/server.ts and dist/server.js are both one level below the
     * repository root, which keeps the relative path stable.
     */
    private static packageVersion(context: AppContext): string {
        try {
            const manifest = JSON.parse(
                readFileSync(
                    new URL("../package.json", import.meta.url),
                    "utf8",
                ),
            ) as {
                version?: unknown;
            };
            return typeof manifest.version === "string"
                ? manifest.version
                : "0.0.0";
        } catch (error) {
            context.logger.warn("Could not read package.json version", {
                message: error instanceof Error ? error.message : String(error),
            });
            return "0.0.0";
        }
    }
}
