import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { RowStream } from "../src/core/stream";

function fakeRequest(stream: PassThrough, query: () => Promise<void>) {
    const request = Object.assign(new EventEmitter(), {
        query,
        cancel: vi.fn(),
        input: vi.fn(),
    });
    request.toReadableStream = () => {
        request.on("row", (row: unknown) => stream.push(row));
        request.on("done", () => stream.push(null));
        return stream;
    };
    return request;
}

describe("collectRowsFromRequest", () => {
    it("does not hang when the request errors without a done event", async () => {
        const stream = new PassThrough({ objectMode: true });
        let queryResolved = false;
        const request = fakeRequest(
            stream,
            () =>
                new Promise<void>((resolve) => {
                    setTimeout(() => {
                        queryResolved = true;
                        resolve();
                    }, 30);
                }),
        );

        const promise = RowStream.collectRowsFromRequest(
            request as never,
            "SELECT 1",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 500,
            },
        );
        setTimeout(() => request.emit("error", new Error("boom")), 10);

        await expect(promise).rejects.toThrow("boom");
        expect(queryResolved).toBe(true);
        expect(stream.destroyed).toBe(true);
    });

    it("keeps rows associated with their result set", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, async () => {
            setTimeout(() => {
                request.emit("recordset", { a: { name: "a" } });
                request.emit("row", { a: 1 });
                request.emit("recordset", { b: { name: "b" } });
                request.emit("row", { b: 2 });
                stream.end();
            }, 0);
        });

        const result = await RowStream.collectRowsFromRequest(
            request as never,
            "SELECT 1; SELECT 2",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 100,
            },
        );

        expect(result.columns).toEqual(["a"]);
        expect(result.rows).toEqual([{ a: 1 }, { b: 2 }]);
        expect(result.resultSets).toEqual([
            { columns: ["a"], rows: [{ a: 1 }] },
            { columns: ["b"], rows: [{ b: 2 }] },
        ]);
    });

    it("preserves the original error when the query promise does not settle", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, () => new Promise<void>(() => {}));

        const promise = RowStream.collectRowsFromRequest(
            request as never,
            "SELECT 1",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 50,
            },
        );
        setTimeout(
            () => request.emit("error", new Error("original SQL error")),
            10,
        );

        await expect(promise).rejects.toThrow("original SQL error");
    });

    it("enforces a hard deadline when the stream never ends", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, () => new Promise<void>(() => {}));

        await expect(
            RowStream.collectRowsFromRequest(request as never, "SELECT 1", {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 100,
                cleanupMs: 100,
            }),
        ).rejects.toMatchObject({ code: "TIMEOUT" });
        expect(stream.destroyed).toBe(true);
    });
});

type CollectSource = Parameters<typeof collectRowsFromRequest>[0];

function abortError(
    number = 3980,
    message = "The request failed to run because the batch is aborted",
) {
    return Object.assign(new Error(message), { code: "EREQUEST", number });
}

describe("aborted batches", () => {
    it("reports a driver abort with SQL Server error 3980 as TIMEOUT", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, () => new Promise<void>(() => {}));

        const promise = RowStream.collectRowsFromRequest(
            request as unknown as CollectSource,
            "SELECT 1",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 50,
            },
        );
        setTimeout(() => request.emit("error", abortError()), 10);

        await expect(promise).rejects.toMatchObject({ code: "TIMEOUT" });
    });

    it("keeps other EREQUEST errors classified as QUERY_ERROR", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, () => new Promise<void>(() => {}));

        const promise = RowStream.collectRowsFromRequest(
            request as unknown as CollectSource,
            "SELECT 1",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 50,
            },
        );
        setTimeout(
            () =>
                request.emit(
                    "error",
                    Object.assign(new Error("Invalid column name 'x'."), {
                        code: "EREQUEST",
                        number: 207,
                    }),
                ),
            10,
        );

        await expect(promise).rejects.toMatchObject({ code: "QUERY_ERROR" });
    });

    it("does not fail when an intentional row-limit cancel is reported as an abort", async () => {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, async () => {
            stream.push({ big: "x".repeat(200) });
            await new Promise((resolve) => setTimeout(resolve, 10));
            throw abortError();
        });

        const result = await RowStream.collectRowsFromRequest(
            request as unknown as CollectSource,
            "SELECT 1",
            {
                maxRows: 10,
                timeoutMs: 1000,
                deadlineMs: 1000,
                cleanupMs: 50,
                maxMemoryBytes: 1,
                cancelOnLimit: false,
            },
        );

        expect(result.truncated).toBe(true);
        expect(result.rows).toEqual([]);
    });
});

describe("primaryResult", () => {
    it("marks multi-result-set responses and keeps the first set as the primary view", () => {
        const summary = {
            rows: [{ a: 1 }, { b: 2 }],
            columns: ["a"],
            resultSets: [
                { columns: ["a"], rows: [{ a: 1 }] },
                { columns: ["b"], rows: [{ b: 2 }] },
            ],
            rowsAffected: 2,
            truncated: false,
            cellsTruncated: 0,
            messages: [],
            elapsedMs: 1,
        };
        expect(RowStream.primaryResult(summary)).toMatchObject({
            columns: ["a"],
            rows: [{ a: 1 }],
            resultSetCount: 2,
            multipleResultSets: true,
        });
    });

    it("does not add the multi-set marker for a single set", () => {
        const summary = {
            rows: [{ a: 1 }],
            columns: ["a"],
            resultSets: [{ columns: ["a"], rows: [{ a: 1 }] }],
            rowsAffected: 1,
            truncated: false,
            cellsTruncated: 0,
            messages: [],
            elapsedMs: 1,
        };
        expect(
            RowStream.primaryResult(summary).multipleResultSets,
        ).toBeUndefined();
    });
});

describe("columnNames", () => {
    it("reads mssql object-style recordset metadata", () => {
        expect(
            RowStream.columnNames({
                id: { name: "id" },
                name: { name: "name" },
            }),
        ).toEqual(["id", "name"]);
    });

    it("reads array-style recordset metadata", () => {
        expect(
            RowStream.columnNames([{ name: "id" }, { name: "name" }]),
        ).toEqual(["id", "name"]);
    });

    it("returns an empty list for unknown metadata", () => {
        expect(RowStream.columnNames(undefined)).toEqual([]);
    });
});

describe("duplicateColumns", () => {
    async function collectWithRow(metadata: unknown, emitted: unknown[]) {
        const stream = new PassThrough({ objectMode: true });
        const request = fakeRequest(stream, async () => {
            setTimeout(() => {
                request.emit("recordset", metadata);
                for (const row of emitted) request.emit("row", row);
                stream.end();
            }, 0);
        });
        return RowStream.collectRowsFromRequest(request as never, "SELECT 1", {
            maxRows: 10,
            timeoutMs: 1000,
            deadlineMs: 1000,
            cleanupMs: 100,
        });
    }

    it("reports the name whose values the driver merged into one array", async () => {
        // Measured shape of `SELECT 1 AS a, 2 AS a`: one metadata key and `{ a: [1, 2] }`.
        const result = await collectWithRow({ a: { name: "a" } }, [
            { a: [1, 2] },
        ]);
        expect(result.duplicateColumns).toEqual(["a"]);
        expect(result.rows).toEqual([{ a: [1, 2] }]);
    });

    it("stays quiet for names that differ only in case, because both values survive", async () => {
        // Measured shape of `SELECT 1 AS Id, 2 AS id`: two keys, two scalar values.
        const result = await collectWithRow(
            { Id: { name: "Id" }, id: { name: "id" } },
            [{ Id: 1, id: 2 }],
        );
        expect(result).not.toHaveProperty("duplicateColumns");
        expect(result.rows).toEqual([{ Id: 1, id: 2 }]);
    });

    it("omits the property when no value arrives merged", async () => {
        const result = await collectWithRow({ a: { name: "a" } }, [{ a: 1 }]);
        expect(result).not.toHaveProperty("duplicateColumns");
    });

    it("lists a merged name once even when every row repeats it", async () => {
        const result = await collectWithRow({ a: { name: "a" } }, [
            { a: [1, 2] },
            { a: [3, 4] },
        ]);
        expect(result.duplicateColumns).toEqual(["a"]);
    });
});

describe("mergedColumnNames", () => {
    it("returns the keys whose raw value is an array", () => {
        expect(
            RowStream.mergedColumnNames({ a: [1, 2], b: 2, c: null }),
        ).toEqual(["a"]);
    });

    it("ignores the driver markers and array rows", () => {
        expect(
            RowStream.mergedColumnNames({ ___return___: [1], a: [1, 2] }),
        ).toEqual(["a"]);
        expect(RowStream.mergedColumnNames([1, 2])).toEqual([]);
    });

    it("reports a user column whose name starts with a marker-like prefix", () => {
        // `SELECT 1 AS [___user], 2 AS [___user]` is a legal bracketed name.
        expect(
            RowStream.mergedColumnNames({ ___return___: [1], ___user: [1, 2] }),
        ).toEqual(["___user"]);
    });

    it("returns nothing when the value is not a row object", () => {
        expect(RowStream.mergedColumnNames(undefined)).toEqual([]);
    });
});
