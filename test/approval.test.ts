import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { ConfigLoader } from "../src/core/config";
import {
    APPROVAL_DETAIL_LIMIT,
    requestHumanApproval,
} from "../src/mcp/approval";

const base = {
    MSSQL_SERVER: "localhost",
    MSSQL_DATABASE: "Demo",
    MSSQL_USER: "demo_user",
    MSSQL_PASSWORD: "secret",
};

describe("MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL", () => {
    it("requires human approval for destructive statements by default", () => {
        expect(ConfigLoader.load(base).requireDestructiveApproval).toBe(true);
    });

    it("lets the operator disable destructive approval globally", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL: "false",
        });
        expect(config.requireDestructiveApproval).toBe(false);
    });

    it("accepts an explicit true value", () => {
        const config = ConfigLoader.load({
            ...base,
            MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL: "true",
        });
        expect(config.requireDestructiveApproval).toBe(true);
    });

    it("rejects an invalid destructive-approval value", () => {
        expect(() =>
            ConfigLoader.load({
                ...base,
                MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL: "maybe",
            }),
        ).toThrow(/MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL/);
    });
});

/** Client capabilities the SDK reads before sending; only `elicitation.form` matters here. */
const FORM_CAPABILITY = { elicitation: { form: {} } };

/**
 * `null` means "the client declared nothing". An explicit `undefined` would
 * re-trigger the default of the parameter, so the no-capability case needs a
 * sentinel that is not `undefined`.
 */
function elicitServer(
    result: unknown | Promise<unknown>,
    capabilities: typeof FORM_CAPABILITY | null = FORM_CAPABILITY,
): { server: McpServer; elicitInput: ReturnType<typeof vi.fn> } {
    const elicitInput = vi.fn().mockReturnValue(result);
    const getClientCapabilities = vi.fn(() => capabilities ?? undefined);
    return {
        server: {
            server: { elicitInput, getClientCapabilities },
        } as unknown as McpServer,
        elicitInput,
    };
}

describe("requestHumanApproval declares a truncated detail", () => {
    it("marks the cut with the number of hidden characters when the detail exceeds the limit", async () => {
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await requestHumanApproval(
            server,
            "execute_sql",
            "x".repeat(APPROVAL_DETAIL_LIMIT + 400),
        );

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("x".repeat(APPROVAL_DETAIL_LIMIT));
        expect(message).not.toContain("x".repeat(APPROVAL_DETAIL_LIMIT + 1));
        expect(message).toContain("…[truncado: 400 caracteres ocultos]");
    });

    it("adds no marker when the detail fits", async () => {
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });
        const detail = "x".repeat(APPROVAL_DETAIL_LIMIT);

        await requestHumanApproval(server, "execute_sql", detail);

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain(detail);
        expect(message).not.toContain("[truncado");
    });

    it("keeps the operation name and detail in the message", async () => {
        const { server, elicitInput } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await requestHumanApproval(
            server,
            "procedure_exec",
            "Procedimiento: dbo.usp_example",
        );

        const message = (elicitInput.mock.calls[0][0] as { message: string })
            .message;
        expect(message).toContain("procedure_exec");
        expect(message).toContain("Procedimiento: dbo.usp_example");
    });
});

describe("requestHumanApproval fails closed", () => {
    it("rejects before asking when the client does not declare form elicitation", async () => {
        const { server, elicitInput } = elicitServer(
            { action: "accept", content: { approve: true } },
            null,
        );

        await expect(
            requestHumanApproval(server, "execute_sql", "detalle"),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message:
                "El cliente MCP no declaró soporte de elicitation de formulario, por lo que no se pudo pedir aprobación humana para esta operación destructiva.",
            hint: "No se ejecutó nada. Usa un cliente MCP que soporte elicitation, ejecuta la sentencia manualmente o limita el lote a sentencias no destructivas (INSERT, UPDATE o MERGE sin DELETE).",
        });
        expect(elicitInput).not.toHaveBeenCalled();
    });

    it("maps an elicitation failure to PERMISSION_DENIED and keeps the cause", async () => {
        const failure = new Error("unsupported");
        const { server } = elicitServer(Promise.reject(failure));
        let caught: unknown;
        try {
            await requestHumanApproval(server, "procedure_exec", "detalle");
        } catch (error) {
            caught = error;
        }

        expect(caught).toMatchObject({
            code: "PERMISSION_DENIED",
            message: "El cliente no respondió la solicitud de aprobación.",
            hint: "No se ejecutó nada. Revisa los registros del cliente MCP; si no soporta elicitation, ejecuta la operación manualmente.",
        });
        expect((caught as { cause?: unknown }).cause).toBe(failure);
    });

    it("names a rejection by the user", async () => {
        const { server } = elicitServer({
            action: "decline",
            content: { approve: false },
        });

        await expect(
            requestHumanApproval(server, "execute_sql", "detalle"),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message: "La operación destructiva fue rechazada por el usuario.",
            hint: "No se ejecutó ninguna sentencia.",
        });
    });

    it("names a cancelled request, which is not a rejection", async () => {
        const { server } = elicitServer({ action: "cancel" });

        await expect(
            requestHumanApproval(server, "execute_sql", "detalle"),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message:
                "La solicitud de aprobación fue cancelada antes de que el usuario respondiera.",
            hint: "No se ejecutó ninguna sentencia.",
        });
    });

    it("rejects an accepted elicitation without explicit approve true", async () => {
        const { server } = elicitServer({
            action: "accept",
            content: { approve: false },
        });

        await expect(
            requestHumanApproval(server, "execute_sql", "detalle"),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
            message: "La operación destructiva fue rechazada por el usuario.",
        });
    });

    it("resolves when the human accepts", async () => {
        const { server } = elicitServer({
            action: "accept",
            content: { approve: true },
        });

        await expect(
            requestHumanApproval(server, "execute_sql", "detalle"),
        ).resolves.toBeUndefined();
    });
});
