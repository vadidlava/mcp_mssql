import { z } from "zod";
import { targetSchema } from "../../mcp/schemas.js";

const objectTypes = z
    .enum([
        "all",
        "table",
        "view",
        "procedure",
        "function",
        "trigger",
        "synonym",
        "sequence",
        "constraint",
        "type",
        "user_defined_type",
        "table_type",
    ])
    .optional();

export const schemasListSchema = targetSchema;

export const objectsListSchema = targetSchema.extend({
    schema: z
        .string()
        .optional()
        .describe("Filter by schema, for example dbo."),
    type: objectTypes,
    pattern: z
        .string()
        .optional()
        .describe(
            "Optional name filter. By default it is treated as a substring.",
        ),
    contains: z
        .boolean()
        .optional()
        .describe("Treat pattern as a substring (default true)."),
    includeSystem: z
        .boolean()
        .optional()
        .describe("Include system objects (default false)."),
    signature: z
        .boolean()
        .optional()
        .describe(
            "Include the parameter list of procedures and functions (default false).",
        ),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Maximum rows (default 100)."),
    offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Pagination offset (default 0)."),
});

export const objectsSearchSchema = targetSchema.extend({
    pattern: z
        .string()
        .min(1)
        .describe("Search text. By default it is treated as a substring."),
    schema: z.string().optional().describe("Filter by schema."),
    type: objectTypes,
    contains: z
        .boolean()
        .optional()
        .describe("Treat pattern as a substring (default true)."),
    includeSystem: z
        .boolean()
        .optional()
        .describe("Include system objects (default false)."),
    searchDefinitions: z
        .boolean()
        .optional()
        .describe("Also search module definitions (default true)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Maximum rows (default 100)."),
});

export const objectDescribeSchema = targetSchema.extend({
    schema: z.string().optional().describe("Schema name (default dbo)."),
    name: z.string().min(1).describe("Object name."),
    exactCount: z
        .boolean()
        .optional()
        .describe(
            "Run COUNT_BIG(*) for an exact row count. May be slow on large tables.",
        ),
});

export const objectDefinitionSchema = targetSchema.extend({
    schema: z.string().optional().describe("Schema name (default dbo)."),
    name: z.string().min(1).describe("Object name."),
    maxChars: z
        .number()
        .int()
        .min(1000)
        .max(200000)
        .optional()
        .describe("Maximum definition characters (default 20000)."),
});

export const objectDependenciesSchema = targetSchema.extend({
    schema: z.string().optional().describe("Schema name (default dbo)."),
    name: z.string().min(1).describe("Object name."),
    direction: z
        .enum(["both", "outgoing", "incoming"])
        .optional()
        .describe("Dependency direction (default both)."),
});

export const columnsFindSchema = targetSchema.extend({
    pattern: z.string().min(1).describe("Column name search text."),
    dataType: z
        .string()
        .optional()
        .describe("Optional SQL data type filter, for example nvarchar."),
    contains: z
        .boolean()
        .optional()
        .describe("Treat pattern as a substring (default true)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe("Maximum rows (default 200)."),
});

export const parametersFindSchema = targetSchema.extend({
    pattern: z
        .string()
        .min(1)
        .optional()
        .describe(
            "Parameter name search text. By default it is treated as a substring; a leading @ is ignored.",
        ),
    objectName: z
        .string()
        .optional()
        .describe("Filter by routine name. Substring by default."),
    schema: z
        .string()
        .optional()
        .describe("Filter by schema, for example dbo."),
    dataType: z
        .string()
        .optional()
        .describe("Optional SQL data type filter, for example int."),
    contains: z
        .boolean()
        .optional()
        .describe("Treat pattern as a substring (default true)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Maximum rows (default 200)."),
});

export const objectDiffSchema = z.object({
    source: targetSchema,
    target: targetSchema,
    schema: z
        .string()
        .optional()
        .describe("Compare only objects in this schema."),
    pattern: z
        .string()
        .optional()
        .describe(
            "Compare only objects whose name matches. Substring by default.",
        ),
    contains: z
        .boolean()
        .optional()
        .describe("Treat pattern as a substring (default true)."),
    includeSystem: z
        .boolean()
        .optional()
        .describe("Include system objects (default false)."),
    definitions: z
        .boolean()
        .optional()
        .describe(
            "Return both definitions for differing objects (default false, first 20 differences).",
        ),
    maxChars: z
        .number()
        .int()
        .min(1000)
        .max(200000)
        .optional()
        .describe(
            "Maximum definition characters per side when definitions is true (default 8000).",
        ),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Maximum entries per list (default 200)."),
});

export type SchemasListInput = z.infer<typeof schemasListSchema>;
export type ListObjectsInput = z.infer<typeof objectsListSchema>;
export type SearchObjectsInput = z.infer<typeof objectsSearchSchema>;
export type DescribeObjectInput = z.infer<typeof objectDescribeSchema>;
export type DefinitionInput = z.infer<typeof objectDefinitionSchema>;
export type DependenciesInput = z.infer<typeof objectDependenciesSchema>;
export type FindColumnsInput = z.infer<typeof columnsFindSchema>;
export type FindParametersInput = z.infer<typeof parametersFindSchema>;
export type ObjectDiffInput = z.infer<typeof objectDiffSchema>;
