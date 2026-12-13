import { z } from "zod";
import { targetSchema } from "../../mcp/schemas.js";

export const securityAuditSchema = z.object({
    connection: targetSchema.shape.connection,
    database: z
        .string()
        .optional()
        .describe(
            "Database to audit. Omit to use the connection's default database.",
        ),
    scope: z
        .enum([
            "logins",
            "users",
            "roles",
            "permissions",
            "object_permissions",
            "server_permissions",
        ])
        .describe("Security area to inspect."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe("Maximum rows (default 200)."),
});

export type SecurityScope = z.infer<typeof securityAuditSchema>["scope"];
export type SecurityInput = z.infer<typeof securityAuditSchema>;
