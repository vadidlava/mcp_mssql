import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const docs = join(root, "docs");

function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith(".md") ? [full] : [];
    });
}

describe("documentation layout", () => {
    // docs/ is grouped by purpose: a loose note at the top level grows back into
    // the flat pile this layout replaced.
    it("keeps the docs root to the entry point and folders", () => {
        const loose = readdirSync(docs, { withFileTypes: true })
            .filter(
                (entry) =>
                    !entry.isDirectory() &&
                    entry.name !== "README.md" &&
                    !entry.name.startsWith("."),
            )
            .map((entry) => entry.name);
        expect(loose).toEqual([]);
    });

    // Moving a file without repointing its links fails silently in a browser-less
    // workflow, so the check lives in the suite instead of in a review.
    it("resolves every relative markdown link", () => {
        const files = [
            join(root, "README.md"),
            join(root, "AGENTS.md"),
            join(root, "CHANGELOG.md"),
            ...walk(docs),
        ];
        const broken: string[] = [];
        for (const file of files) {
            const text = readFileSync(file, "utf8");
            for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
                const target = match[1];
                if (/^(?:https?:|mailto:|#)/.test(target)) continue;
                const path = target.split("#")[0];
                if (!path) continue;
                const resolved = resolve(dirname(file), path);
                const hit = existsSync(resolved) ? resolved : null;
                if (
                    !hit ||
                    (statSync(hit).isDirectory() &&
                        !existsSync(join(hit, "README.md")))
                ) {
                    broken.push(`${file.slice(root.length + 1)} -> ${target}`);
                }
            }
        }
        expect(broken).toEqual([]);
    });
});
