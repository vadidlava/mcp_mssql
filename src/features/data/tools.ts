import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import { requestHumanApproval } from "../../mcp/approval.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import {
    batchValidateSchema,
    dataSearchSchema,
    procedureExecSchema,
    queryPlanSchema,
    queryRunSchema,
    tableProfileSchema,
    tableSampleSchema,
} from "./contracts.js";
import type { ProcedureService } from "./procedure.js";
import type { DataService } from "./service.js";
import type { BatchValidator } from "./validator.js";

export class DataToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: DataService,
        private readonly procedureService: ProcedureService,
        private readonly validator: BatchValidator,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "query_run",
            {
                title: "Run a read-only query",
                description:
                    "Run a read-only T-SQL batch and return bounded rows. Accepts SELECT and WITH ... SELECT, plus DECLARE/SET of variables and INSERT INTO a table variable (SSMS GO separators are stripped). Multi-set batches expose resultSets/resultSetCount. Rejects EXEC, DML on real tables, DDL, SELECT INTO and NEXT VALUE FOR. Use parameters instead of string concatenation.",
                inputSchema: queryRunSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.queryRun(args),
        );

        this.registrar.register(
            server,
            "table_sample",
            {
                title: "Sample table rows",
                description:
                    "Return the first N rows of a table or view, optionally selecting specific columns. Use this to inspect data safely before writing a query.",
                inputSchema: tableSampleSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.tableSample(args),
        );

        this.registrar.register(
            server,
            "table_profile",
            {
                title: "Profile table columns",
                description:
                    "Compute row count, nulls, distinct values, min/max and top values for up to 20 scalar columns. Uses the table's current data; may be slow on large tables.",
                inputSchema: tableProfileSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.tableProfile(args),
        );

        this.registrar.register(
            server,
            "data_search",
            {
                title: "Search table data",
                description:
                    "Search an exact value or substring across selected tables. Searches up to 12 scalar columns per table and returns matching rows plus the matched column names.",
                inputSchema: dataSearchSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.dataSearch(args),
        );

        this.registrar.register(
            server,
            "query_plan",
            {
                title: "Get XML query plan",
                description:
                    "Return the estimated XML execution plan for a read-only query using SET SHOWPLAN_XML. The query is not executed.",
                inputSchema: queryPlanSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.queryPlan(args),
        );

        this.registrar.register(
            server,
            "batch_validate",
            {
                title: "Compile a batch without executing it",
                description:
                    "Compile a T-SQL batch with SET NOEXEC ON on an isolated connection and return compiles:true or the first server diagnostic (number, line, severity, state). Nothing is executed: no rows, no DML, no DDL. It does not detect runtime errors, missing objects (deferred name resolution), dynamic SQL, permission problems or the body of a procedure.",
                inputSchema: batchValidateSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.validator.validate(args),
        );

        this.registrar.register(
            server,
            "procedure_exec",
            {
                title: "Run an allowlisted stored procedure",
                description:
                    "Call a stored procedure that matches MSSQL_MCP_ALLOWED_PROCEDURES (default: sp_help*, sp_columns, sp_pkeys, sp_fkeys, sp_statistics). If the server sets MSSQL_MCP_ALLOW_ALL_PROCEDURES=true, any procedure is allowed. The call runs inside a transaction that is rolled back, on an isolated connection. A procedure that commits, ends or replaces the managed transaction is rejected. Procedures whose definition may delete data or objects require explicit human approval through MCP elicitation; metadata procedures and procedures without destructive tokens run without an extra prompt. If the definition cannot be inspected, approval is required. Dynamic SQL and OS procedures are blocked outright; a three-part name must match the selected database.",
                inputSchema: procedureExecSchema.shape,
                annotations: ToolAnnotationsCatalog.PROCEDURE,
            },
            async (args, runtime) => {
                const shortName =
                    args.procedure.split(".").pop() ?? args.procedure;
                const trustedMetadata =
                    /^(sp_help|sp_helpdb|sp_helptext|sp_columns|sp_pkeys|sp_fkeys|sp_statistics)$/i.test(
                        shortName,
                    );
                if (
                    !trustedMetadata &&
                    (await this.procedureService.requiresApproval(args))
                ) {
                    await requestHumanApproval(
                        runtime.server,
                        "procedure_exec",
                        `Procedimiento: ${args.procedure}\nParámetros: ${JSON.stringify(args.params ?? {})}`,
                    );
                }
                return this.procedureService.execute(args);
            },
        );
    }
}
