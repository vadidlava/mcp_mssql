/**
 * Pure comparison of two object catalogs, extracted from the service so it can
 * be unit tested without a SQL Server connection.
 *
 * Scope: object existence, object type and module definition. It does not diff
 * table columns or indexes; use object_describe for those.
 */

/** Object types whose body lives in sys.sql_modules. */
const MODULE_TYPES = new Set(["V", "P", "PC", "FN", "IF", "TF", "TR"]);

export interface CatalogRow {
    object_id?: unknown;
    schema_name?: unknown;
    name?: unknown;
    type?: unknown;
    type_desc?: unknown;
    has_definition?: unknown;
    definition_hash?: unknown;
}

export interface CatalogEntry {
    schema: string;
    name: string;
    type: string;
    typeDesc: string;
    objectId: number | null;
    hash: string | null;
    hasDefinition: boolean;
}

export interface ObjectDiffResult {
    same: number;
    onlyInSource: CatalogEntry[];
    onlyInTarget: CatalogEntry[];
    different: Array<{ source: CatalogEntry; target: CatalogEntry }>;
    /** Modules whose definition cannot be read (for example WITH ENCRYPTION). */
    unverifiable: CatalogEntry[];
    counts: {
        onlyInSource: number;
        onlyInTarget: number;
        different: number;
        unverifiable: number;
    };
    truncated: boolean;
}

function toEntry(row: CatalogRow): CatalogEntry | undefined {
    const schema = String(row.schema_name ?? "");
    const name = String(row.name ?? "");
    if (!schema || !name) return undefined;
    const objectId = Number(row.object_id);
    return {
        schema,
        name,
        type: String(row.type ?? "").trim(),
        typeDesc: String(row.type_desc ?? ""),
        objectId: Number.isFinite(objectId) ? objectId : null,
        hash:
            typeof row.definition_hash === "string"
                ? row.definition_hash
                : null,
        hasDefinition: Number(row.has_definition ?? 0) === 1,
    };
}

function entryKey(entry: CatalogEntry): string {
    return `${entry.schema.toLowerCase()}.${entry.name.toLowerCase()}`;
}

function index(rows: CatalogRow[]): Map<string, CatalogEntry> {
    const map = new Map<string, CatalogEntry>();
    for (const row of rows) {
        const entry = toEntry(row);
        if (entry) map.set(entryKey(entry), entry);
    }
    return map;
}

function isUnverifiable(entry: CatalogEntry): boolean {
    return MODULE_TYPES.has(entry.type) && !entry.hasDefinition;
}

function byName(source: CatalogEntry, target: CatalogEntry): number {
    return entryKey(source).localeCompare(entryKey(target));
}

function bounded<T>(
    items: T[],
    limit: number,
): { items: T[]; truncated: boolean } {
    return items.length > limit
        ? { items: items.slice(0, limit), truncated: true }
        : { items, truncated: false };
}

export function compareObjectCatalogs(
    sourceRows: CatalogRow[],
    targetRows: CatalogRow[],
    limit: number,
): ObjectDiffResult {
    const source = index(sourceRows);
    const target = index(targetRows);
    const onlyInSource: CatalogEntry[] = [];
    const onlyInTarget: CatalogEntry[] = [];
    const different: Array<{ source: CatalogEntry; target: CatalogEntry }> = [];
    const unverifiable: CatalogEntry[] = [];
    let same = 0;

    for (const [key, sourceEntry] of source) {
        const targetEntry = target.get(key);
        if (!targetEntry) {
            onlyInSource.push(sourceEntry);
            continue;
        }
        if (isUnverifiable(sourceEntry) || isUnverifiable(targetEntry)) {
            unverifiable.push(sourceEntry);
            continue;
        }
        if (
            sourceEntry.type !== targetEntry.type ||
            sourceEntry.hash !== targetEntry.hash
        ) {
            different.push({ source: sourceEntry, target: targetEntry });
            continue;
        }
        same += 1;
    }

    for (const [key, targetEntry] of target) {
        if (!source.has(key)) onlyInTarget.push(targetEntry);
    }

    onlyInSource.sort(byName);
    onlyInTarget.sort(byName);
    unverifiable.sort(byName);
    different.sort((left, right) => byName(left.source, right.source));

    const sourcePage = bounded(onlyInSource, limit);
    const targetPage = bounded(onlyInTarget, limit);
    const differentPage = bounded(different, limit);
    const unverifiablePage = bounded(unverifiable, limit);

    return {
        same,
        onlyInSource: sourcePage.items,
        onlyInTarget: targetPage.items,
        different: differentPage.items,
        unverifiable: unverifiablePage.items,
        counts: {
            onlyInSource: onlyInSource.length,
            onlyInTarget: onlyInTarget.length,
            different: different.length,
            unverifiable: unverifiable.length,
        },
        truncated:
            sourcePage.truncated ||
            targetPage.truncated ||
            differentPage.truncated ||
            unverifiablePage.truncated,
    };
}
