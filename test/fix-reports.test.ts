import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const fixesDir = resolve(import.meta.dirname, "..", "docs", "fixes");

// fix_<NNN>-<slug>: three digits, ASCII kebab-case slug, never renumbered.
const FOLDER = /^fix_\d{3}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STATUS =
    /\*\*Estado:\*\*\s+(abierto|resuelto|verificado|cerrado|descartado)/i;

function fixFolders(): string[] {
    return readdirSync(fixesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
}

describe("fix reports", () => {
    // Renaming a folder, adding one without a row or forgetting the header would
    // silently break the only place that tracks what is open and what shipped.
    it("keeps every fix folder named fix_<NNN>-<slug>", () => {
        expect(fixFolders().filter((name) => !FOLDER.test(name))).toEqual([]);
    });

    it("lists every fix folder in the index and nothing else", () => {
        const index = readFileSync(join(fixesDir, "README.md"), "utf8");
        const folders = fixFolders();
        const listed = [
            ...index.matchAll(/^\|\s*\[[^\]]+\]\((fix_\d{3}-[a-z0-9-]+)\/\)/gm),
        ].map((match) => match[1]);
        expect({
            missing: folders.filter((name) => !listed.includes(name)),
            orphaned: listed.filter((name) => !folders.includes(name)),
        }).toEqual({ missing: [], orphaned: [] });
    });

    it("gives every fix report a status header", () => {
        const withoutStatus = fixFolders().filter((name) => {
            const report = readFileSync(
                join(fixesDir, name, "README.md"),
                "utf8",
            );
            return !STATUS.test(report);
        });
        expect(withoutStatus).toEqual([]);
    });
});
