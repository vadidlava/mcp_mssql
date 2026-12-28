import { z } from "zod";
import { paramsSchema, targetSchema } from "../../mcp/schemas.js";

export const queryRunSchema = targetSchema.extend({
    sql: z
        .string()
        .min(1)
        .describe(
            "Read-only T-SQL batch. GO separators are allowed and removed.",
        ),
    params: paramsSchema,
    maxRows: z
        .number()
        .int()
        .min(1)
        .max(100000)
        .optional()
        .describe("Maximum rows to return."),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Query timeout in milliseconds."),
});

export const tableSampleSchema = targetSchema.extend({
    schema: z.string().optional().describe("Schema name (default dbo)."),
    table: z.string().min(1).describe("Table or view name."),
    columns: z
        .array(z.string().min(1))
        .max(100)
        .optional()
        .describe("Columns to return. Omit for all columns."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Number of rows (default 20)."),
});

export const tableProfileSchema = targetSchema.extend({
    schema: z.string().optional().describe("Schema name (default dbo)."),
    table: z.string().min(1).describe("Table or view name."),
    columns: z
        .array(z.string().min(1))
        .max(50)
        .optional()
        .describe("Columns to profile. Omit for up to 20 scalar columns."),
    topValues: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .describe("Top values per column (default 5)."),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Per-query timeout in milliseconds."),
});

export const dataSearchSchema = targetSchema.extend({
    tables: z
        .array(
            z.object({
                schema: z
                    .string()
                    .optional()
                    .describe("Schema name (default dbo)."),
                name: z.string().min(1).describe("Table or view name."),
            }),
        )
        .min(1)
        .max(10)
        .describe("Tables or views to search."),
    value: z.string().min(1).describe("Value to search for."),
    mode: z
        .enum(["exact", "contains"])
        .optional()
        .describe("Exact match (default) or substring match."),
    columns: z
        .array(z.string().min(1))
        .max(50)
        .optional()
        .describe("Optional column names to search."),
    maxRowsPerTable: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("Rows per table (default 5)."),
    maxTotalRows: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe("Total rows across tables (default 50)."),
});

export const batchValidateSchema = targetSchema.extend({
    sql: z
        .string()
        .min(1)
        .describe("T-SQL batch to compile. Nothing is executed."),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Compile timeout in milliseconds."),
});

export const queryPlanSchema = targetSchema.extend({
    sql: z.string().min(1).describe("Read-only T-SQL query."),
    params: paramsSchema,
    maxChars: z
        .number()
        .int()
        .min(1000)
        .max(500000)
        .optional()
        .describe("Maximum XML characters (default 50000)."),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Query timeout in milliseconds."),
});

export const procedureExecSchema = targetSchema.extend({
    procedure: z
        .string()
        .min(1)
        .describe(
            "Procedure name: name, schema.name or database.schema.name. Example: dbo.usp_example.",
        ),
    params: paramsSchema,
    maxRows: z
        .number()
        .int()
        .min(1)
        .max(100000)
        .optional()
        .describe("Maximum rows to return."),
    timeoutMs: z
        .number()
        .int()
        .min(1)
        .max(600000)
        .optional()
        .describe("Command timeout in milliseconds."),
});

export type QueryRunInput = z.infer<typeof queryRunSchema>;
export type TableSampleInput = z.infer<typeof tableSampleSchema>;
export type TableProfileInput = z.infer<typeof tableProfileSchema>;
export type DataSearchTable = z.infer<
    typeof dataSearchSchema
>["tables"][number];
export type DataSearchInput = z.infer<typeof dataSearchSchema>;
export type BatchValidateInput = z.infer<typeof batchValidateSchema>;
export type QueryPlanInput = z.infer<typeof queryPlanSchema>;
export type ProcedureExecInput = z.infer<typeof procedureExecSchema>;
