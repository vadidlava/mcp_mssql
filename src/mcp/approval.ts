import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AppError } from "../core/errors.js";

/**
 * Ask the human user for explicit approval through MCP elicitation.
 * The operation must fail closed if the client cannot ask.
 */
export async function requestHumanApproval(
    server: McpServer,
    operation: string,
    detail: string,
): Promise<void> {
    let result;
    try {
        result = await server.server.elicitInput({
            message: `Aprobación humana requerida para una operación destructiva (${operation}):\n\n${detail.slice(0, 1500)}`,
            requestedSchema: {
                type: "object" as const,
                properties: {
                    approve: {
                        type: "boolean" as const,
                        title: "Aprobar operación destructiva",
                        description: `Autorizo ${operation}. Entiendo que puede eliminar datos u objetos de la base.`,
                    },
                },
                required: ["approve"],
            },
        });
    } catch (error) {
        throw new AppError(
            "PERMISSION_DENIED",
            "La operación destructiva no se ejecutó porque no fue posible solicitar aprobación al usuario.",
            {
                hint: "El cliente MCP debe soportar elicitation. Si no lo soporta, ejecuta la operación manualmente.",
                cause: error,
            },
        );
    }

    if (result.action !== "accept" || result.content?.approve !== true) {
        throw new AppError(
            "PERMISSION_DENIED",
            "La operación destructiva fue rechazada o no aprobada por el usuario.",
            {
                hint: "No se ejecutó ninguna sentencia.",
            },
        );
    }
}
