import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import {
    activitySnapshotSchema,
    databaseHealthSchema,
    performanceReportSchema,
    serverInfoSchema,
} from "./contracts.js";
import type { DiagnosticsService } from "./service.js";

export class DiagnosticsToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: DiagnosticsService,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "server_info",
            {
                title: "Server information",
                description:
                    "Return SQL Server edition, version, uptime, CPU and memory information. Some fields require VIEW SERVER STATE.",
                inputSchema: serverInfoSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.serverInfo(args),
        );

        this.registrar.register(
            server,
            "database_health",
            {
                title: "Database health",
                description:
                    "Report database state, recovery model, log reuse wait, data/log files, size and last backup time. Backup history requires access to msdb.",
                inputSchema: databaseHealthSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.databaseHealth(args),
        );

        this.registrar.register(
            server,
            "activity_snapshot",
            {
                title: "Activity snapshot",
                description:
                    "Show current user sessions and requests with CPU, waits, blocking session and current statement. Requires VIEW SERVER STATE.",
                inputSchema: activitySnapshotSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.activitySnapshot(args),
        );

        this.registrar.register(
            server,
            "performance_report",
            {
                title: "Performance report",
                description:
                    "Return top queries by CPU/elapsed/reads/writes/executions, top waits, missing-index recommendations or index usage. Requires VIEW SERVER STATE.",
                inputSchema: performanceReportSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.performanceReport(args),
        );
    }
}
