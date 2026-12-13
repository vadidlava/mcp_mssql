import { z } from "zod";

export const connectionSchema = z
    .string()
    .optional()
    .describe("Connection alias. Omit to use the default connection.");

export const databaseSchema = z
    .string()
    .optional()
    .describe(
        "Database to use. Omit to use the connection's default database.",
    );

export const paramsSchema = z
    .record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean(), z.null()]),
    )
    .optional()
    .describe(
        "Named SQL parameters, without the @ prefix. Example: { customerId: 42 }.",
    );

export const connectionOnlySchema = z.object({
    connection: connectionSchema,
});

export const targetSchema = z.object({
    connection: connectionSchema,
    database: databaseSchema,
});
