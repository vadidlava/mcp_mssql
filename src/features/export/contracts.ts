import { z } from "zod";
import { paramsSchema, targetSchema } from "../../mcp/schemas.js";

export const exportStartSchema = targetSchema.extend({
    sql: z
        .string()
        .min(1)
        .describe("Read-only SELECT or WITH ... SELECT query."),
    params: paramsSchema,
    format: z
        .enum(["csv", "jsonl"])
        .optional()
        .describe("Output format (default csv)."),
    maxRows: z
        .number()
        .int()
        .min(1)
        .max(10000000)
        .optional()
        .describe("Maximum rows to export."),
    maxBytes: z
        .number()
        .int()
        .min(1024)
        .max(1073741824)
        .optional()
        .describe("Maximum output bytes."),
    waitMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .optional()
        .describe(
            "Wait up to this many milliseconds for completion before returning (default 2000).",
        ),
});

export const exportStatusSchema = z.object({
    jobId: z
        .string()
        .min(1)
        .optional()
        .describe("Export job ID. Omit to list recent jobs."),
});

export const exportCancelSchema = z.object({
    jobId: z.string().min(1).describe("Export job ID."),
});

export type ExportStartInput = z.infer<typeof exportStartSchema>;
export type ExportStatusInput = z.infer<typeof exportStatusSchema>;
export type ExportCancelInput = z.infer<typeof exportCancelSchema>;
