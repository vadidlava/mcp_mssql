import { describe, expect, it } from "vitest";
import type { AppContext } from "../src/core/context";
import type { ConnectionSpec } from "../src/core/config";
import type { ServiceDependencies } from "../src/core/dependencies";
import {
    capMaxAffectedRows,
    WriteService,
} from "../src/features/write/service";

function service(
    options: {
        profile?: "readonly" | "full";
        access?: "readonly" | "readwrite";
    } = {},
) {
    const spec = {
        alias: "default",
        access: options.access ?? "readwrite",
        maxAffectedRows: 1000,
        queryTimeoutMs: 30000,
    } as ConnectionSpec;
    const context = {
        config: { profile: options.profile ?? "full" },
        registry: { getSpec: () => spec },
    } as unknown as AppContext;
    const deps: ServiceDependencies = {
        reader: undefined as unknown as ServiceDependencies["reader"],
    };
    return { context, service: new WriteService(context, deps), spec };
}

describe("execute_sql", () => {
    it("treats the configured affected-row limit as a hard ceiling", () => {
        expect(capMaxAffectedRows(999_999, 1000)).toBe(1000);
        expect(capMaxAffectedRows(50, 1000)).toBe(50);
        expect(capMaxAffectedRows(undefined, 1000)).toBe(1000);
        expect(capMaxAffectedRows(10, 0)).toBe(0);
    });

    it("requires confirmation for writes", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({ sql: "UPDATE dbo.T SET a = 1" }),
        ).resolves.toMatchObject({
            confirmationRequired: true,
        });
    });

    it("rejects write tools in readonly profile", async () => {
        const { service: write } = service({ profile: "readonly" });
        await expect(
            write.executeSql({ sql: "UPDATE dbo.T SET a = 1", confirm: true }),
        ).rejects.toMatchObject({
            code: "PERMISSION_DENIED",
        });
    });

    it.each(["COMMIT", "ROLLBACK", "SAVE TRAN"])(
        "rejects %s inside a managed transaction",
        async (statement) => {
            const { service: write } = service();
            await expect(
                write.executeSql({
                    sql: `SELECT 1; ${statement}`,
                    confirm: true,
                    dryRun: true,
                }),
            ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        },
    );

    it("rejects transaction control hidden inside IF", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "DELETE FROM dbo.T; IF @@TRANCOUNT > 0 COMMIT;",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("rejects EXEC and SET NOCOUNT in managed transactions", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "EXEC('COMMIT')",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
        await expect(
            write.executeSql({
                sql: "SET NOCOUNT ON; UPDATE dbo.T SET a = 1",
                confirm: true,
                dryRun: true,
            }),
        ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("does not allow disabling an active affected-row ceiling from a call", async () => {
        const { service: write } = service();
        await expect(
            write.executeSql({
                sql: "SELECT 1",
                dryRun: true,
                maxAffectedRows: 0,
            }),
        ).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
    });
});
