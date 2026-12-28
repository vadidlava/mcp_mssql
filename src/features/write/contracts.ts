import { z } from "zod";
import { paramsSchema, targetSchema } from "../../mcp/schemas.js";

export const executeSqlSchema = targetSchema.extend({
    sql: z
        .string()
        .min(1)
        .describe(
            "T-SQL batch or script to execute. A GO on its own line separates batches: each one is sent as its own batch, in order, over one connection. A script with two or more batches cannot be combined with params.",
        ),
    params: paramsSchema,
    confirm: z
        .boolean()
        .optional()
        .describe(
            "Must be true to run any DML or DDL statement. Without it, the tool returns a confirmation request. It does not replace the human approval that destructive statements and a dynamic EXEC (`EXEC(<expression>)` or `EXEC @variable`) require.",
        ),
    dryRun: z
        .boolean()
        .optional()
        .describe(
            "Run inside a transaction and roll it back. DDL/DML is not persisted. A destructive statement needs no MCP elicitation in this mode because the transaction is always rolled back, unless the batch calls a procedure without EXEC or uses a dynamic EXEC (`EXEC(<expression>)` or `EXEC @variable`): a body the guard cannot inspect can end the transaction, so approval is still required. confirm:true is always required.",
        ),
    transaction: z
        .boolean()
        .optional()
        .describe(
            "true wraps the batch in an explicit transaction and commits on success. false runs it exactly as sent, with no MCP-managed transaction, and requires the connection to allow unmanaged batches. Omit for the default behaviour.",
        ),
    maxAffectedRows: z
        .number()
        .int()
        .min(0)
        .max(1000000)
        .optional()
        .describe(
            "Roll back DML if the affected row count exceeds this value. Cannot be enforced with transaction:false. Omit to use the connection default.",
        ),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Command timeout in milliseconds."),
});

export type ExecuteSqlInput = z.infer<typeof executeSqlSchema>;
