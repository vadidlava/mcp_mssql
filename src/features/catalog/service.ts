import type { AppContext } from "../../core/context.js";
import type { ServiceDependencies } from "../../core/dependencies.js";
import { ErrorMapper, AppError } from "../../core/errors.js";
import { ResultFormatter } from "../../core/format.js";
import { Numbers } from "../../core/numbers.js";
import { SqlText } from "../../core/sql.js";
import type {
    DefinitionInput,
    DependenciesInput,
    DescribeObjectInput,
    FindColumnsInput,
    FindParametersInput,
    ListObjectsInput,
    ObjectDiffInput,
    SchemasListInput,
    SearchObjectsInput,
} from "./contracts.js";
import { compareObjectCatalogs, type CatalogEntry } from "./diff.js";
import { CatalogQueries } from "./queries.js";

function likePattern(
    pattern: string | undefined,
    contains = true,
): string | undefined {
    if (pattern === undefined) return undefined;
    const trimmed = pattern.trim();
    if (!trimmed) return undefined;
    return contains ? `%${trimmed}%` : trimmed;
}

export class CatalogService {
    constructor(
        private readonly context: AppContext,
        private readonly deps: ServiceDependencies,
    ) {}

    async listSchemas(input: SchemasListInput) {
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.LIST_SCHEMAS_SQL,
            undefined,
            {
                maxRows: 1000,
            },
        );
        return {
            connection: result.alias,
            database: result.database,
            schemas: result.rows,
            truncated: result.truncated,
        };
    }

    async listObjects(input: ListObjectsInput) {
        const limit = Numbers.clamp(input.limit, 100, 1, 500);
        const offset = Numbers.clamp(input.offset, 0, 0, 1_000_000);
        const params: Record<string, string | number | boolean | null> = {
            schema: input.schema?.trim() || null,
            pattern:
                likePattern(input.pattern, input.contains !== false) ?? null,
            offset,
            limit: limit + 1,
        };
        // User-defined types and table types come from sys.types/sys.table_types,
        // which have no is_ms_shipped column.
        if (
            input.type !== "type" &&
            input.type !== "user_defined_type" &&
            input.type !== "table_type"
        ) {
            params.includeSystem = input.includeSystem === true ? 1 : 0;
        }
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.listObjectsSql(input.type),
            params,
            { maxRows: limit + 1 },
        );
        const objects = result.rows.slice(0, limit);
        const withSignature =
            input.signature === true && objects.length > 0
                ? await this.attachSignatures(
                      input.connection,
                      input.database,
                      objects,
                  )
                : objects;
        return {
            connection: result.alias,
            database: result.database,
            objects: withSignature,
            limit,
            offset,
            hasMore: result.rows.length > limit || result.truncated,
        };
    }

    /**
     * Loads the parameters of one page of procedures or functions in a single
     * extra query, so the caller gets the signature without an N+1 loop.
     */
    private async attachSignatures(
        connection: string | undefined,
        database: string | undefined,
        objects: Record<string, unknown>[],
    ): Promise<Record<string, unknown>[]> {
        const ids = objects.map((object) => Number(object.object_id));
        const params: Record<string, number> = {};
        ids.forEach((id, index) => {
            params[`id${index}`] = id;
        });
        const result = await this.deps.reader.read(
            connection,
            database,
            CatalogQueries.signaturesSql(ids.length),
            params,
            { maxRows: 5000 },
        );
        const grouped = new Map<number, Record<string, unknown>[]>();
        for (const row of result.rows) {
            const { object_id, ...parameter } = row;
            const key = Number(object_id);
            const list = grouped.get(key) ?? [];
            list.push(parameter);
            grouped.set(key, list);
        }
        return objects.map((object) => {
            const parameters = grouped.get(Number(object.object_id)) ?? [];
            return { ...object, parameterCount: parameters.length, parameters };
        });
    }

    async searchObjects(input: SearchObjectsInput) {
        const limit = Numbers.clamp(input.limit, 100, 1, 500);
        if (!input.pattern?.trim()) {
            throw new AppError(
                "VALIDATION_ERROR",
                "pattern is required for objects_search.",
            );
        }
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.searchObjectsSql(input.type),
            {
                ...(input.type === "type" ||
                input.type === "user_defined_type" ||
                input.type === "table_type"
                    ? {}
                    : {
                          includeSystem: input.includeSystem === true ? 1 : 0,
                          searchDefinitions:
                              input.searchDefinitions === false ? 0 : 1,
                      }),
                schema: input.schema?.trim() || null,
                pattern: likePattern(input.pattern, input.contains !== false)!,
                limit: limit + 1,
            },
            { maxRows: limit + 1 },
        );
        const objects = result.rows.slice(0, limit);
        return {
            connection: result.alias,
            database: result.database,
            objects,
            hasMore: result.rows.length > limit || result.truncated,
        };
    }

    async getObjectInfo(
        connection: string | undefined,
        database: string | undefined,
        schema: string | undefined,
        name: string,
    ) {
        const objectName = SqlText.normalizeObjectName(schema, name);
        const result = await this.deps.reader.read(
            connection,
            database,
            CatalogQueries.OBJECT_INFO_SQL,
            { fullName: SqlText.qualify(objectName.schema, objectName.name) },
            { maxRows: 1 },
        );
        const object = result.rows[0];
        if (!object) {
            throw new AppError(
                "NOT_FOUND",
                `Object ${objectName.schema}.${objectName.name} was not found.`,
                {
                    hint: "Use objects_list or objects_search to find the correct schema and name.",
                },
            );
        }
        return {
            connection: result.alias,
            database: result.database,
            object,
            objectId: Number(object.object_id),
            fullName: SqlText.qualify(objectName.schema, objectName.name),
        };
    }

    async getTableColumns(
        connection: string | undefined,
        database: string | undefined,
        schema: string | undefined,
        table: string,
    ) {
        const objectName = SqlText.normalizeObjectName(schema, table);
        const fullName = SqlText.qualify(objectName.schema, objectName.name);
        const objectResult = await this.deps.reader.read(
            connection,
            database,
            CatalogQueries.TABLE_OBJECT_SQL,
            { fullName },
            { maxRows: 1 },
        );
        const object = objectResult.rows[0];
        if (!object) {
            throw new AppError(
                "NOT_FOUND",
                `Table or view ${objectName.schema}.${objectName.name} was not found.`,
                {
                    hint: "Use objects_list with type table or view to find the correct name.",
                },
            );
        }
        const objectId = Number(object.object_id);
        const columns = await this.deps.reader.read(
            connection,
            database,
            CatalogQueries.TABLE_COLUMNS_SQL,
            { objectId },
            { maxRows: 1100 },
        );
        return {
            connection: objectResult.alias,
            database: objectResult.database,
            object,
            objectId,
            fullName,
            columns: columns.rows,
        };
    }

    async describeObject(input: DescribeObjectInput) {
        const info = await this.getObjectInfo(
            input.connection,
            input.database,
            input.schema,
            input.name,
        );
        const params = { objectId: info.objectId };
        const [
            columns,
            parameters,
            primaryKey,
            foreignKeys,
            indexes,
            rowCount,
        ] = await Promise.all([
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.COLUMNS_SQL,
                params,
                {
                    maxRows: 1100,
                },
            ),
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.PARAMETERS_SQL,
                params,
                {
                    maxRows: 2100,
                },
            ),
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.PRIMARY_KEY_SQL,
                params,
                {
                    maxRows: 5,
                },
            ),
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.FOREIGN_KEYS_SQL,
                params,
                {
                    maxRows: 1000,
                },
            ),
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.INDEXES_SQL,
                params,
                {
                    maxRows: 1000,
                },
            ),
            this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.ROW_COUNT_SQL,
                params,
                {
                    maxRows: 1,
                },
            ),
        ]);

        const groupedForeignKeys = new Map<
            string,
            {
                name: string;
                parentSchema: string;
                parentTable: string;
                referencedSchema: string;
                referencedTable: string;
                onDelete: string;
                onUpdate: string;
                columns: Array<{
                    parentColumn: string;
                    referencedColumn: string;
                }>;
            }
        >();

        for (const row of foreignKeys.rows) {
            const key = `${String(row.parent_schema ?? "")}.${String(row.parent_table ?? "")}.${String(row.constraint_name)}`;
            let entry = groupedForeignKeys.get(key);
            if (!entry) {
                entry = {
                    name: String(row.constraint_name),
                    parentSchema: String(row.parent_schema ?? ""),
                    parentTable: String(row.parent_table ?? ""),
                    referencedSchema: String(row.referenced_schema ?? ""),
                    referencedTable: String(row.referenced_table ?? ""),
                    onDelete: String(row.on_delete ?? ""),
                    onUpdate: String(row.on_update ?? ""),
                    columns: [],
                };
                groupedForeignKeys.set(key, entry);
            }
            entry.columns.push({
                parentColumn: String(row.parent_column ?? ""),
                referencedColumn: String(row.referenced_column ?? ""),
            });
        }

        let exactCount: number | string | null = null;
        let exactCountError: string | undefined;
        if (input.exactCount === true) {
            try {
                const count = await this.deps.reader.read(
                    input.connection,
                    input.database,
                    `SELECT COUNT_BIG(*) AS row_count FROM ${info.fullName}`,
                    undefined,
                    { maxRows: 1 },
                );
                exactCount =
                    (count.rows[0]?.row_count as number | string | undefined) ??
                    0;
            } catch (error) {
                exactCountError = ErrorMapper.mapSqlError(error).message;
            }
        }

        return {
            connection: info.connection,
            database: info.database,
            object: info.object,
            columns: columns.rows,
            parameters: parameters.rows,
            primaryKey: primaryKey.rows[0] ?? null,
            foreignKeys: Array.from(groupedForeignKeys.values()),
            indexes: indexes.rows,
            rowCountEstimate: rowCount.rows[0]?.row_count ?? null,
            ...(input.exactCount === true
                ? {
                      exactCount,
                      ...(exactCountError ? { exactCountError } : {}),
                  }
                : {}),
        };
    }

    async getDefinition(input: DefinitionInput) {
        const info = await this.getObjectInfo(
            input.connection,
            input.database,
            input.schema,
            input.name,
        );
        const maxChars = Numbers.clamp(input.maxChars, 20000, 1000, 200000);
        const definitions = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.DEFINITION_SQL,
            { objectId: info.objectId },
            { maxRows: 1, maxCellChars: maxChars },
        );

        let definition = definitions.rows[0]?.definition as string | undefined;
        if (!definition) {
            const constraints = await this.deps.reader.read(
                input.connection,
                input.database,
                CatalogQueries.CONSTRAINT_DEFINITION_SQL,
                { objectId: info.objectId },
                { maxRows: 10, maxCellChars: maxChars },
            );
            definition =
                constraints.rows
                    .map((row) => String(row.definition))
                    .join("\n\n") || undefined;
        }

        if (!definition) {
            throw new AppError(
                "NOT_FOUND",
                `No definition is available for ${info.fullName}.`,
                {
                    hint: "Definitions exist for views, procedures, functions, triggers, check constraints and default constraints.",
                },
            );
        }

        const truncated = ResultFormatter.truncate(definition, maxChars);
        return {
            connection: info.connection,
            database: info.database,
            object: info.object,
            definition: truncated.text,
            truncated: truncated.truncated,
        };
    }

    async getDependencies(input: DependenciesInput) {
        const info = await this.getObjectInfo(
            input.connection,
            input.database,
            input.schema,
            input.name,
        );
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.DEPENDENCIES_SQL,
            { objectId: info.objectId },
            { maxRows: 2000 },
        );

        const outgoing = result.rows.filter(
            (row) => Number(row.referencing_id) === info.objectId,
        );
        const incoming = result.rows.filter(
            (row) => Number(row.referenced_id) === info.objectId,
        );
        const direction = input.direction ?? "both";

        return {
            connection: info.connection,
            database: info.database,
            object: info.object,
            ...(direction !== "incoming" ? { outgoing } : {}),
            ...(direction !== "outgoing" ? { incoming } : {}),
            truncated: result.truncated,
        };
    }

    async findColumns(input: FindColumnsInput) {
        const limit = Numbers.clamp(input.limit, 200, 1, 1000);
        if (!input.pattern?.trim()) {
            throw new AppError(
                "VALIDATION_ERROR",
                "pattern is required for columns_find.",
            );
        }
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.COLUMNS_FIND_SQL,
            {
                pattern: likePattern(input.pattern, input.contains !== false)!,
                dataType: input.dataType?.trim() || null,
                limit: limit + 1,
            },
            { maxRows: limit + 1 },
        );
        const columns = result.rows.slice(0, limit);
        return {
            connection: result.alias,
            database: result.database,
            columns,
            hasMore: result.rows.length > limit || result.truncated,
        };
    }

    async findParameters(input: FindParametersInput) {
        const limit = Numbers.clamp(input.limit, 200, 1, 500);
        const pattern = input.pattern?.trim();
        const objectName = input.objectName?.trim();
        const schema = input.schema?.trim();
        const dataType = input.dataType?.trim();
        if (!pattern && !objectName && !schema && !dataType) {
            throw new AppError(
                "VALIDATION_ERROR",
                "parameters_find needs at least one filter: pattern, objectName, schema or dataType.",
                {
                    hint: "To list the parameters of one routine, pass objectName (and schema when needed). A leading @ in pattern is optional.",
                },
            );
        }
        const result = await this.deps.reader.read(
            input.connection,
            input.database,
            CatalogQueries.PARAMETERS_FIND_SQL,
            {
                // A leading @ is part of sys.parameters.name but not of how people type it.
                pattern: pattern
                    ? likePattern(
                          pattern.replace(/^@/, ""),
                          input.contains !== false,
                      )!
                    : null,
                schema: schema || null,
                objectName:
                    likePattern(objectName, input.contains !== false) ?? null,
                dataType: dataType || null,
                limit: limit + 1,
            },
            { maxRows: limit + 1 },
        );
        const parameters = result.rows.slice(0, limit);
        return {
            connection: result.alias,
            database: result.database,
            parameters,
            hasMore: result.rows.length > limit || result.truncated,
        };
    }

    async diffObjects(input: ObjectDiffInput) {
        const limit = Numbers.clamp(input.limit, 200, 1, 500);
        const maxChars = Numbers.clamp(input.maxChars, 8000, 1000, 200000);
        const maxDefinitionPairs = 20;
        const params = {
            includeSystem: input.includeSystem === true ? 1 : 0,
            schema: input.schema?.trim() || null,
            pattern:
                likePattern(input.pattern, input.contains !== false) ?? null,
        };

        const [source, target] = await Promise.all([
            this.deps.reader.read(
                input.source.connection,
                input.source.database,
                CatalogQueries.OBJECT_CATALOG_SQL,
                params,
                {
                    maxRows: 5000,
                },
            ),
            this.deps.reader.read(
                input.target.connection,
                input.target.database,
                CatalogQueries.OBJECT_CATALOG_SQL,
                params,
                {
                    maxRows: 5000,
                },
            ),
        ]);

        if (
            source.alias.toLowerCase() === target.alias.toLowerCase() &&
            source.database.toLowerCase() === target.database.toLowerCase()
        ) {
            throw new AppError(
                "VALIDATION_ERROR",
                "source and target resolve to the same connection and database.",
                {
                    hint: "Use two aliases, or the same alias with two different databases.",
                },
            );
        }

        const diff = compareObjectCatalogs(source.rows, target.rows, limit);
        const warnings: string[] = [];
        if (source.truncated || target.truncated) {
            warnings.push(
                "The object catalog was truncated at 5000 objects; narrow it with schema or pattern.",
            );
        }

        const publicEntry = (entry: CatalogEntry) => ({
            schema: entry.schema,
            name: entry.name,
            typeDesc: entry.typeDesc,
        });

        const definitions = new Map<
            string,
            { sourceDefinition?: string; targetDefinition?: string }
        >();
        if (input.definitions === true && diff.different.length > 0) {
            if (diff.different.length > maxDefinitionPairs) {
                warnings.push(
                    `Only the first ${maxDefinitionPairs} differing objects include definitions.`,
                );
            }
            const pairs = diff.different.slice(0, maxDefinitionPairs);
            await Promise.all(
                pairs.map(async ({ source: left, target: right }) => {
                    const [leftDefinition, rightDefinition] = await Promise.all(
                        [
                            left.objectId === null
                                ? undefined
                                : this.deps.reader.read(
                                      input.source.connection,
                                      input.source.database,
                                      CatalogQueries.DEFINITION_SQL,
                                      { objectId: left.objectId },
                                      { maxRows: 1, maxCellChars: maxChars },
                                  ),
                            right.objectId === null
                                ? undefined
                                : this.deps.reader.read(
                                      input.target.connection,
                                      input.target.database,
                                      CatalogQueries.DEFINITION_SQL,
                                      { objectId: right.objectId },
                                      { maxRows: 1, maxCellChars: maxChars },
                                  ),
                        ],
                    );
                    definitions.set(`${left.schema}.${left.name}`, {
                        ...(typeof leftDefinition?.rows[0]?.definition ===
                        "string"
                            ? {
                                  sourceDefinition:
                                      leftDefinition.rows[0].definition,
                              }
                            : {}),
                        ...(typeof rightDefinition?.rows[0]?.definition ===
                        "string"
                            ? {
                                  targetDefinition:
                                      rightDefinition.rows[0].definition,
                              }
                            : {}),
                    });
                }),
            );
        }

        return {
            source: { connection: source.alias, database: source.database },
            target: { connection: target.alias, database: target.database },
            same: diff.same,
            counts: diff.counts,
            onlyInSource: diff.onlyInSource.map(publicEntry),
            onlyInTarget: diff.onlyInTarget.map(publicEntry),
            different: diff.different.map(({ source: left, target: right }) => {
                const entry = definitions.get(`${left.schema}.${left.name}`);
                return {
                    schema: left.schema,
                    name: left.name,
                    sourceType: left.typeDesc,
                    targetType: right.typeDesc,
                    sourceHash: left.hash,
                    targetHash: right.hash,
                    ...(entry?.sourceDefinition !== undefined
                        ? { sourceDefinition: entry.sourceDefinition }
                        : {}),
                    ...(entry?.targetDefinition !== undefined
                        ? { targetDefinition: entry.targetDefinition }
                        : {}),
                };
            }),
            unverifiable: diff.unverifiable.map(publicEntry),
            truncated: diff.truncated || source.truncated || target.truncated,
            warnings,
        };
    }
}
