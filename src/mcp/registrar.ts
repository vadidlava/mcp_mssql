import type {
    CallToolResult,
    ToolAnnotations,
} from "@modelcontextprotocol/sdk/types.js";
import type {
    McpServer,
    ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
    ShapeOutput,
    ZodRawShapeCompat,
} from "@modelcontextprotocol/sdk/server/zod-compat.js";
import type { AppContext } from "../core/context.js";
import { ErrorMapper } from "../core/errors.js";
import { ResultFormatter } from "../core/format.js";

export interface ToolDefinition<Shape extends ZodRawShapeCompat> {
    title: string;
    description: string;
    inputSchema: Shape;
    annotations?: ToolAnnotations;
}

type ToolArgs<Shape extends ZodRawShapeCompat> = ShapeOutput<Shape>;
type ToolHandler<Shape extends ZodRawShapeCompat> = (
    args: ToolArgs<Shape>,
    runtime: { server: McpServer },
) => Promise<unknown>;

/**
 * Single registration path for every tool: one place that serialises successful
 * results, maps failures to the public error contract and logs them. Feature
 * tool factories only declare the tool contract and its handler.
 */
export class ToolRegistrar {
    private readonly formatter: ResultFormatter;

    constructor(readonly context: AppContext) {
        this.formatter = new ResultFormatter(
            context.config.limits.maxResponseChars,
        );
    }

    register<Shape extends ZodRawShapeCompat>(
        server: McpServer,
        name: string,
        config: ToolDefinition<Shape>,
        handler: ToolHandler<Shape>,
    ): void {
        const callback = async (
            args: ShapeOutput<Shape>,
        ): Promise<CallToolResult> => {
            try {
                return this.successResult(await handler(args, { server }));
            } catch (error) {
                return this.errorResult(error);
            }
        };
        // TypeScript cannot resolve the SDK conditional callback type for a generic
        // raw shape, so this single cast keeps the public handler fully typed.
        server.registerTool<never, Shape>(
            name,
            config,
            callback as unknown as ToolCallback<Shape>,
        );
    }

    private successResult(data: unknown): CallToolResult {
        return ToolRegistrar.textResult(this.formatter.serialize(data));
    }

    private errorResult(error: unknown): CallToolResult {
        const publicError = ErrorMapper.toPublicError(error);
        this.context.logger.error("Tool call failed", publicError);
        return ToolRegistrar.textResult(
            JSON.stringify({ error: publicError }),
            true,
        );
    }

    private static textResult(text: string, isError = false): CallToolResult {
        return {
            content: [{ type: "text", text }],
            ...(isError ? { isError: true } : {}),
        };
    }
}
