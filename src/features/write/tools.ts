import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SqlGuard } from "../../core/guard.js";
import { SqlText } from "../../core/sql.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import { requestHumanApproval } from "../../mcp/approval.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import { executeSqlSchema } from "./contracts.js";
import type { WriteService } from "./service.js";

export class WriteToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: WriteService,
    ) {}

    register(server: McpServer): void {
        if (this.registrar.context.config.profile !== "full") return;

        this.registrar.register(
            server,
            "execute_sql",
            {
                title: "Execute SQL with confirmation",
                description:
                    "Run DML or DDL when the connection has readwrite access. Non-read SQL requires confirm:true. DELETE, TRUNCATE, DROP, ALTER DROP/REMOVE, MERGE DELETE and destructive dynamic EXEC additionally require explicit human approval through MCP elicitation; without approval nothing is executed. Use dryRun:true to execute inside a transaction and roll it back; maxAffectedRows limits DML changes.",
                inputSchema: executeSqlSchema.shape,
                annotations: ToolAnnotationsCatalog.WRITE,
            },
            async (args, runtime) => {
                const batch = SqlText.normalizeBatch(args.sql);
                const classification = SqlGuard.classify(batch);
                const destructiveExec =
                    classification.hasExec &&
                    /\b(?:DELETE|TRUNCATE|DROP|REMOVE)\b/i.test(batch);
                if (
                    (classification.hasPhysicalDelete || destructiveExec) &&
                    args.confirm === true
                ) {
                    await requestHumanApproval(
                        runtime.server,
                        "execute_sql",
                        batch,
                    );
                }
                return this.service.executeSql({ ...args, sql: batch });
            },
        );
    }
}
