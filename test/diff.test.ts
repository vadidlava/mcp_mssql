import { describe, expect, it } from "vitest";
import {
    compareObjectCatalogs,
    type CatalogRow,
} from "../src/features/catalog/diff";

function row(
    name: string,
    hash: string | null,
    options: {
        schema?: string;
        type?: string;
        typeDesc?: string;
        hasDefinition?: number;
        objectId?: number;
    } = {},
): CatalogRow {
    return {
        object_id: options.objectId ?? 1,
        schema_name: options.schema ?? "dbo",
        name,
        type: options.type ?? "P ",
        type_desc: options.typeDesc ?? "SQL_STORED_PROCEDURE",
        has_definition: options.hasDefinition ?? 1,
        definition_hash: hash,
    };
}

describe("compareObjectCatalogs", () => {
    it("reports identical objects as same", () => {
        const result = compareObjectCatalogs(
            [row("a", "AA")],
            [row("a", "AA")],
            200,
        );
        expect(result.same).toBe(1);
        expect(result.counts).toEqual({
            onlyInSource: 0,
            onlyInTarget: 0,
            different: 0,
            unverifiable: 0,
        });
        expect(result.different).toEqual([]);
    });

    it("separates objects that exist on one side only", () => {
        const result = compareObjectCatalogs(
            [row("a", "AA"), row("b", "BB")],
            [row("b", "BB"), row("c", "CC")],
            200,
        );
        expect(result.onlyInSource.map((entry) => entry.name)).toEqual(["a"]);
        expect(result.onlyInTarget.map((entry) => entry.name)).toEqual(["c"]);
        expect(result.same).toBe(1);
    });

    it("marks objects with a different definition hash as different", () => {
        const result = compareObjectCatalogs(
            [row("a", "AA")],
            [row("a", "BB")],
            200,
        );
        expect(result.different).toHaveLength(1);
        expect(result.different[0]?.source.hash).toBe("AA");
        expect(result.different[0]?.target.hash).toBe("BB");
        expect(result.counts.different).toBe(1);
    });

    it("marks a type change as different even when the hash matches", () => {
        const result = compareObjectCatalogs(
            [row("a", "AA", { type: "P " })],
            [row("a", "AA", { type: "FN", typeDesc: "SQL_SCALAR_FUNCTION" })],
            200,
        );
        expect(result.different).toHaveLength(1);
        expect(result.different[0]?.target.typeDesc).toBe(
            "SQL_SCALAR_FUNCTION",
        );
    });

    it("does not compare modules whose definition is unreadable", () => {
        const result = compareObjectCatalogs(
            [row("secret", "AA", { hasDefinition: 0 })],
            [row("secret", "BB", { hasDefinition: 0 })],
            200,
        );
        expect(result.different).toEqual([]);
        expect(result.unverifiable.map((entry) => entry.name)).toEqual([
            "secret",
        ]);
        expect(result.same).toBe(0);
    });

    it("matches names case-insensitively and keeps the source casing", () => {
        const result = compareObjectCatalogs(
            [row("MiProc", "AA")],
            [row("miproc", "AA")],
            200,
        );
        expect(result.same).toBe(1);
        expect(result.different).toEqual([]);
    });

    it("truncates long lists but keeps the full counts", () => {
        const source = Array.from({ length: 5 }, (_, index) =>
            row(`only_${index}`, "AA"),
        );
        const result = compareObjectCatalogs(source, [], 2);
        expect(result.onlyInSource).toHaveLength(2);
        expect(result.counts.onlyInSource).toBe(5);
        expect(result.truncated).toBe(true);
    });

    it("returns an empty comparison for two empty catalogs", () => {
        const result = compareObjectCatalogs([], [], 200);
        expect(result.same).toBe(0);
        expect(result.truncated).toBe(false);
    });
});
