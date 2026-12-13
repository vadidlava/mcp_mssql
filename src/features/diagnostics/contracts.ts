import { z } from "zod";
import { databaseSchema, targetSchema } from "../../mcp/schemas.js";

export const serverInfoSchema = targetSchema;
export const databaseHealthSchema = z.object({
    connection: targetSchema.shape.connection,
    database: databaseSchema.describe(
        "Database to report. Omit for all visible databases.",
    ),
});
export const activitySnapshotSchema = targetSchema.extend({
    includeIdle: z
        .boolean()
        .optional()
        .describe("Include idle sessions (default false)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe("Maximum sessions (default 50)."),
});
export const performanceReportSchema = targetSchema.extend({
    report: z
        .enum(["top_queries", "waits", "missing_indexes", "index_usage"])
        .describe("Report to run."),
    metric: z
        .enum(["cpu", "elapsed", "reads", "writes", "executions"])
        .optional()
        .describe("Ordering metric for top_queries (default cpu)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Maximum rows (default 20)."),
});

export type DiagnosticsTarget = z.infer<typeof serverInfoSchema>;
export type ActivityInput = z.infer<typeof activitySnapshotSchema>;
export type PerformanceReport = z.infer<
    typeof performanceReportSchema
>["report"];
export type PerformanceMetric = NonNullable<
    z.infer<typeof performanceReportSchema>["metric"]
>;
export type PerformanceInput = z.infer<typeof performanceReportSchema>;
