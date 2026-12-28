import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AppError } from "../core/errors.js";

/** Characters of the detail shown to the approver before the text is cut. */
export const APPROVAL_DETAIL_LIMIT = 1500;

/**
 * Ask the human user for explicit approval through MCP elicitation.
 * The operation must fail closed if the client cannot ask.
 */
export async function requestHumanApproval(
    server: McpServer,
    operation: string,
    detail: string,
): Promise<void> {
    // The SDK rejects a form elicitation when the client did not declare
    // `elicitation.form`; checking first names that cause instead of letting
    // the generic transport error speak for it.
    if (!server.server.getClientCapabilities()?.elicitation?.form) {
        throw new AppError(
            "PERMISSION_DENIED",
            "El cliente MCP no declaró soporte de elicitation de formulario, por lo que no se pudo pedir aprobación humana para esta operación destructiva.",
            {
                hint: "No se ejecutó nada. Usa un cliente MCP que soporte elicitation, ejecuta la sentencia manualmente o limita el lote a sentencias no destructivas (INSERT, UPDATE o MERGE sin DELETE).",
            },
        );
    }

    let result;
    try {
        result = await server.server.elicitInput({
            message: `Aprobación humana requerida para una operación destructiva (${operation}):\n\n${requestApprovalDetail(detail)}`,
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
            "El cliente no respondió la solicitud de aprobación.",
            {
                hint: "No se ejecutó nada. Revisa los registros del cliente MCP; si no soporta elicitation, ejecuta la operación manualmente.",
                cause: error,
            },
        );
    }

    if (result.action === "cancel") {
        throw new AppError(
            "PERMISSION_DENIED",
            "La solicitud de aprobación fue cancelada antes de que el usuario respondiera.",
            {
                hint: "No se ejecutó ninguna sentencia.",
            },
        );
    }

    if (result.action !== "accept" || result.content?.approve !== true) {
        throw new AppError(
            "PERMISSION_DENIED",
            "La operación destructiva fue rechazada por el usuario.",
            {
                hint: "No se ejecutó ninguna sentencia.",
            },
        );
    }
}

/**
 * The detail exactly as the approver must see it. Long statements are cut,
 * and the cut is declared: approving a silent 1500-character prefix would
 * hide the tail the human is authorising.
 */
function requestApprovalDetail(detail: string): string {
    if (detail.length <= APPROVAL_DETAIL_LIMIT) return detail;
    const hidden = detail.length - APPROVAL_DETAIL_LIMIT;
    return `${detail.slice(0, APPROVAL_DETAIL_LIMIT)}…[truncado: ${hidden} caracteres ocultos]`;
}
