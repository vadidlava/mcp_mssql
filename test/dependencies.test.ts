import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
// An exact version: no range, tag, URL or workspace protocol.
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

describe("pinned dependencies", () => {
    // A caret silently changes what runs after the next install; the build that
    // shipped is the only one that was tested.
    it("declares every dependency as an exact version", () => {
        const ranged = SECTIONS.flatMap((section) =>
            Object.entries(manifest[section] ?? {})
                .filter(([, version]) => !EXACT.test(String(version)))
                .map(([name, version]) => `${section}: ${name}@${version}`),
        );
        expect(ranged).toEqual([]);
    });

    it("keeps package-lock.json in sync with package.json", () => {
        const locked = lock.packages[""];
        const mismatched = SECTIONS.flatMap((section) =>
            Object.entries(manifest[section] ?? {})
                .filter(
                    ([name, version]) => locked[section]?.[name] !== version,
                )
                .map(
                    ([name, version]) =>
                        `${section}: ${name}@${version} != lock ${locked[section]?.[name]}`,
                ),
        );
        expect(mismatched).toEqual([]);
    });

    // `.npmrc` is versioned so the exact-version policy survives a fresh clone,
    // which is only safe while it holds settings and not credentials.
    it("keeps credentials out of the versioned .npmrc", () => {
        const npmrc = readFileSync(join(root, ".npmrc"), "utf8");
        expect(npmrc).toMatch(/^save-exact\s*=\s*true$/m);
        expect(npmrc).not.toMatch(/_(?:auth|password|token)/i);
    });
});
