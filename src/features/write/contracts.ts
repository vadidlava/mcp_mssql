import { z } from "zod";
import { paramsSchema, targetSchema } from "../../mcp/schemas.js";

export const executeSqlSchema = targetSchema.extend({
    sql: z.string().min(1).describe("T-SQL batch to execute."),
    params: paramsSchema,
    confirm: z
        .boolean()
        .optional()
        .describe(
            "Must be true to run any DML or DDL statement. Without it, the tool returns a confirmation request.",
        ),
    dryRun: z
        .boolean()
        .optional()
        .describe(
            "Run inside a transaction and roll it back. DDL/DML is not persisted.",
        ),
    transaction: z
        .boolean()
        .optional()
        .describe(
            "Run the whole batch in an explicit transaction and commit on success.",
        ),
    maxAffectedRows: z
        .number()
        .int()
        .min(0)
        .max(1000000)
        .optional()
        .describe(
            "Roll back DML if the affected row count exceeds this value. Omit to use the connection default.",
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
