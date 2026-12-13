import { z } from "zod";
import { connectionOnlySchema, targetSchema } from "../../mcp/schemas.js";

export const connectionsListSchema = z.object({});
export const connectionTestSchema = connectionOnlySchema;
export const databasesListSchema = connectionOnlySchema;

export type ConnectionOnlyInput = z.infer<typeof connectionOnlySchema>;
export type TargetInput = z.infer<typeof targetSchema>;
