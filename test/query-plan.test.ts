import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../src/core/context";
import type { ServiceDependencies } from "../src/core/dependencies";
import { AppError } from "../src/core/errors";
import { RowStream } from "../src/core/stream";
import { CatalogService } from "../src/features/catalog/service";
import { DataService } from "../src/features/data/service";

const mocked = vi.hoisted(() => ({
    request: {
        input: vi.fn(),
        batch: vi.fn(async () => ({})),
        query: vi.fn(async () => ({
            recordset: [
                {
                    "Microsoft SQL Server 2005 XML Showplan":
                        "<ShowPlanXML>plan</ShowPlanXML>",
                },
            ],
        })),
    },
}));

function fakeContext() {
    const request = mocked.request;
    request.input.mockClear();
    request.batch.mockClear();
    request.query.mockReset();
    request.query.mockResolvedValue({
        recordset: [
            {
                "Microsoft SQL Server 2005 XML Showplan":
                    "<ShowPlanXML>plan</ShowPlanXML>",
            },
        ],
    });
    const close = vi.fn(async () => undefined);
    const context = {
        config: { limits: { maxCellChars: 8000, maxMemoryMb: 512 } },
        registry: {
            getSpec: vi.fn(() => ({ queryTimeoutMs: 30000 })),
            acquireIsolated: vi.fn(async () => ({
                alias: "default",
                database: "Demo",
                pool: { request: () => request },
                close,
            })),
        },
        logger: {
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    } as unknown as AppContext;
    vi.spyOn(RowStream, "createRequest").mockReturnValue(
        request as unknown as ReturnType<typeof RowStream.createRequest>,
    );
    const deps: ServiceDependencies = {
        reader: undefined as unknown as ServiceDependencies["reader"],
    };
    const service = new DataService(
        context,
        deps,
        new CatalogService(context, deps),
    );
    return { context, request, close, service };
}

describe("query_plan", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("reuses one request for SHOWPLAN ON, the query and SHOWPLAN OFF", async () => {
        const { request, close, service } = fakeContext();
        const result = await service.queryPlan({ sql: "SELECT 1 AS x" });

        expect(request.batch).toHaveBeenNthCalledWith(1, "SET SHOWPLAN_XML ON");
        expect(request.query).toHaveBeenCalledWith("SELECT 1 AS x");
        expect(request.batch).toHaveBeenNthCalledWith(
            2,
            "SET SHOWPLAN_XML OFF",
        );
        expect(result.planXml).toContain("<ShowPlanXML>");
        expect(close).toHaveBeenCalledOnce();
    });

    it("binds parameters on the same request", async () => {
        const { request, service } = fakeContext();
        await service.queryPlan({ sql: "SELECT @p AS p", params: { p: 7 } });

        expect(request.input).toHaveBeenCalledWith("p", 7);
        expect(request.query).toHaveBeenCalledWith("SELECT @p AS p");
    });

    it("still turns SHOWPLAN OFF and closes the pool when the query fails", async () => {
        const { request, close, service } = fakeContext();
        request.query.mockRejectedValueOnce(new Error("query failed"));

        await expect(
            service.queryPlan({ sql: "SELECT 1" }),
        ).rejects.toMatchObject({
            code: "QUERY_ERROR",
        });
        expect(request.batch).toHaveBeenNthCalledWith(
            2,
            "SET SHOWPLAN_XML OFF",
        );
        expect(close).toHaveBeenCalledOnce();
    });

    it("accepts a read-only OPENQUERY query", async () => {
        const { request, service } = fakeContext();
        const sql =
            "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')";

        await service.queryPlan({ sql });

        expect(request.query).toHaveBeenCalledWith(sql);
        expect(request.batch).toHaveBeenNthCalledWith(1, "SET SHOWPLAN_XML ON");
    });

    it("rejects a non-read OPENQUERY inner query before creating a request", async () => {
        const { request, service } = fakeContext();
        const sql = "SELECT 1 AS X FROM OPENQUERY(REMOTE,'DELETE FROM dbo.T')";

        const caught = await service.queryPlan({ sql }).then(
            () => undefined,
            (error: unknown) => error,
        );

        expect(caught).toBeInstanceOf(AppError);
        expect((caught as AppError).code).toBe("PERMISSION_DENIED");
        expect((caught as AppError).message).not.toBe(
            "This tool only accepts read-only SQL.",
        );
        expect(request.batch).not.toHaveBeenCalled();
        expect(request.query).not.toHaveBeenCalled();
    });
});
