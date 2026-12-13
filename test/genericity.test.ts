import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

// Names of one team's databases, servers, procedures and projects. The product
// must stay general-purpose: these belong in per-client configuration only.
const FORBIDDEN = [
    "visorfe",
    "visor_fe",
    "sdd2010177",
    "scd2010177",
    "spsel_",
    "spins_",
    "spset_",
    "po_hdr",
    "catparametro",
    "acreed",
    "eq4992607",
];

// Absolute paths that belong to a developer machine. Placeholders such as
// "C:\path\to\project" or "C:\secure\file.env" stay allowed: they leak nothing.
const MACHINE_PATH = [
    /[A-Za-z]:\\{1,2}Users\\{1,2}/i,
    /[A-Za-z]:[\\/]{1,2}Users(?=[\\/]|$)/i,
    /\bDocuments[\\/]{1,2}/i,
    /\/(?:Users|home)\/[A-Za-z0-9._-]+\//,
];

// Files that must never carry a customer name: product code, tests and the user guide.
const NAMED_SURFACES = [
    ".env.example",
    "README.md",
    "CHANGELOG.md",
    join("docs", "README.md"),
    join("docs", "architecture", "README.md"),
    join("docs", "architecture", "components.md"),
    join("docs", "guides", "GUIA-PARA-AGENTES.md"),
    join("docs", "guides", "INSTALLATION.md"),
    join("docs", "process", "BRANCHING.md"),
    join("docs", "fixes", "README.md"),
    join("docs", "fixes", "_template.md"),
];

function walk(dir: string, extensions: string[]): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return walk(full, extensions);
        return extensions.some((ext) => entry.name.endsWith(ext)) ? [full] : [];
    });
}

function selfFile(): string {
    return resolve(import.meta.dirname, "genericity.test.ts");
}

// Every versioned note, at any depth: fix reports live one folder down and carry
// the same risk of leaking a machine path as the notes at the top level.
function docsNotes(): string[] {
    return walk(join(root, "docs"), [".md"]);
}

/** Files where a customer or project name is forbidden. */
function namedFiles(): string[] {
    return [
        ...new Set([
            ...walk(join(root, "src"), [".ts"]),
            ...walk(join(root, "scripts"), [".mjs"]),
            ...walk(join(root, "test"), [".ts"]).filter(
                (file) => file !== selfFile(),
            ),
            ...NAMED_SURFACES.map((file) => join(root, file)),
        ]),
    ];
}

/**
 * Files where a machine path is forbidden. Configuration and the historical notes are
 * included on purpose: they are versioned too, so an absolute path leaks a user profile.
 */
function pathFiles(): string[] {
    return [
        ...new Set([
            ...namedFiles(),
            ...docsNotes(),
            join(root, "opencode.json"),
        ]),
    ];
}

describe("general-purpose product", () => {
    it("scans every documented surface", () => {
        // A missing file would make the guards silently narrower.
        const missing = [...NAMED_SURFACES, "opencode.json"].filter((file) => {
            try {
                readFileSync(join(root, file));
                return false;
            } catch {
                return true;
            }
        });
        expect(missing).toEqual([]);
    });

    it("keeps project and team names out of code, scripts, tests and the user guide", () => {
        const hits: string[] = [];
        for (const file of namedFiles()) {
            const text = readFileSync(file, "utf8").toLowerCase();
            for (const token of FORBIDDEN) {
                if (text.includes(token))
                    hits.push(`${relative(root, file)}: ${token}`);
            }
        }
        expect(hits).toEqual([]);
    });

    it("keeps machine paths out of versioned files", () => {
        const hits: string[] = [];
        for (const file of pathFiles()) {
            const text = readFileSync(file, "utf8");
            for (const pattern of MACHINE_PATH) {
                const match = pattern.exec(text);
                if (match) hits.push(`${relative(root, file)}: ${match[0]}`);
            }
        }
        expect(hits).toEqual([]);
    });

    it("keeps a client procedure convention out of the versioned QA config", () => {
        // opencode.json holds hosts and database names on purpose, so it cannot be
        // scanned for client names as a whole. A procedure allowlist tied to one
        // team's naming convention is different: it belongs to a local variable.
        const config = readFileSync(join(root, "opencode.json"), "utf8");
        expect(config).not.toContain("MSSQL_MCP_ALLOWED_PROCEDURES");
        expect(config).not.toMatch(/\bsp(?:Sel|Ins|Set)_/i);
    });
});
