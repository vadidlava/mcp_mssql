/**
 * MCP tool annotations. They are declarative hints for clients: read-only tools
 * do not mutate state, destructive tools do, and open-world tools can reach
 * systems the server does not control. All SQL Server tools here stay closed.
 */
export class ToolAnnotationsCatalog {
    static readonly READ_ONLY = {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
    } as const;

    static readonly WRITE = {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    } as const;

    /**
     * procedure_exec is intended for reviewed read-only procedures, but the MCP
     * cannot prove that an allowlisted procedure has no side effects.
     */
    static readonly PROCEDURE = {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
    } as const;

    static readonly EXPORT = {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
    } as const;
}
