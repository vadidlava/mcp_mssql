import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import { securityAuditSchema } from "./contracts.js";
import type { SecurityService } from "./service.js";

export class SecurityToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: SecurityService,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "security_audit",
            {
                title: "Security audit",
                description:
                    "Audit logins, database users, role membership, database permissions, object permissions or server permissions. Read-only.",
                inputSchema: securityAuditSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.securityAudit(args),
        );
    }
}
