import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SqlClassification } from "../../core/guard.js";
import { SqlText } from "../../core/sql.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import { requestHumanApproval } from "../../mcp/approval.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import { executeSqlSchema } from "./contracts.js";
import { classifyScript, type WriteService } from "./service.js";

/** Tokens that make a batch destructive and therefore require human approval. */
const DESTRUCTIVE_KEYWORDS = new Set(["DELETE", "TRUNCATE", "DROP", "REMOVE"]);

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
                    "Run DML or DDL when the connection has readwrite access. Non-read SQL requires confirm:true. DELETE, TRUNCATE, DROP, ALTER DROP/REMOVE, MERGE DELETE and a dynamic EXEC additionally require explicit human approval through MCP elicitation: both `EXEC(<expression>)` and `EXEC @variable` run a body the tool cannot inspect, so they ask first no matter which tokens the text shows; without approval nothing is executed, unless the operator disabled it with `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false`, in which case the response reports `destructiveApproval` as `disabled` and `confirm:true` is still required. A client that does not declare form elicitation support cannot approve, so the call fails with `PERMISSION_DENIED` and nothing executes, unless the approval is disabled as above; `confirm:true` is never a substitute. dryRun:true does not request approval: the transaction is always rolled back, unless the batch calls a procedure without EXEC or runs a dynamic EXEC, whose body cannot be inspected and can end the transaction; then approval is still required. Use dryRun:true to execute inside a transaction and roll it back; maxAffectedRows limits DML changes.",
                inputSchema: executeSqlSchema.shape,
                annotations: ToolAnnotationsCatalog.WRITE,
            },
            async (args, runtime) => {
                // Each GO segment is classified on its own, so a later segment
                // cannot hide its write or opaque call behind the text before it.
                const segments = SqlText.splitBatches(args.sql);
                const batch = segments.join("\n");
                const classification = classifyScript(segments);
                const destructiveExec =
                    classification.hasExec &&
                    /\b(?:DELETE|TRUNCATE|DROP|REMOVE)\b/i.test(batch);
                // A procedure call without EXEC is the one construction whose body the
                // guard cannot inspect, and that body can end the transaction the dry
                // run relies on. The dry-run exemption only holds while every statement
                // is visible, so an opaque call still asks a human.
                const uninspectable = classification.statements.some(
                    (statement) => statement.kind === "other",
                );
                // A dynamic EXEC (`EXEC(<expression>)` or `EXEC @variable`) runs a batch
                // the guard cannot read at all, destructive tokens or not: with
                // transaction:false nothing rolls back and no ceiling applies, so the
                // approval fails closed on the form of the statement, not on its text.
                const approvalGate =
                    (classification.hasPhysicalDelete ||
                        destructiveExec ||
                        classification.hasDynamicExec) &&
                    args.confirm === true &&
                    (args.dryRun !== true || uninspectable);
                const approvalDisabled =
                    approvalGate &&
                    this.registrar.context.config.requireDestructiveApproval ===
                        false;
                if (approvalDisabled) {
                    // The operator turned approval off globally: say so instead of
                    // pretending the destructive statement was approved. Only the
                    // connection and the classification are logged, never the SQL.
                    this.registrar.context.logger.warn(
                        "execute_sql skipped the human approval for a destructive statement",
                        {
                            connection: args.connection,
                            statements: classification.statements,
                        },
                    );
                } else if (approvalGate) {
                    await requestHumanApproval(
                        runtime.server,
                        "execute_sql",
                        WriteToolFactory.approvalDetail(batch, classification),
                    );
                }
                const result = await this.service.executeSql({ ...args });
                // A plain dry run never reaches the gate (approvalGate is false), so it
                // keeps its shape and carries no mark. A dry run with an opaque statement
                // does reach it, and a disabled approval must stay visible there too.
                return approvalDisabled
                    ? { ...result, destructiveApproval: "disabled" }
                    : result;
            },
        );
    }

    /**
     * Detail shown to the approver. The classification marker leads the text so
     * the human sees why the batch is destructive even when the batch is cut.
     */
    private static approvalDetail(
        batch: string,
        classification: SqlClassification,
    ): string {
        const keywords = classification.statements.map(
            (statement) => statement.keyword,
        );
        const tokens = [...new Set(keywords)].filter((keyword) =>
            DESTRUCTIVE_KEYWORDS.has(keyword),
        );
        if (tokens.length > 0)
            return `[destructive: ${tokens.join(", ")}]\n\n${batch}`;
        // A dynamic EXEC carries no destructive keyword the guard can read: the
        // approval names the form, because the body it will run is invisible.
        if (classification.hasDynamicExec)
            return `[destructive: dynamic EXEC]\n\n${batch}`;
        return `[destructive]\n\n${batch}`;
    }
}
