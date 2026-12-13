import { SqlText } from "../../core/sql.js";

/**
 * T-SQL text for this feature. It is static data, so the class is a namespace:
 * the SQL stays byte-identical while call sites share one spelling.
 */
export class CatalogQueries {
    static readonly LIST_SCHEMAS_SQL = `
  SELECT s.name AS schema_name, p.name AS owner_name
  FROM sys.schemas AS s
  LEFT JOIN sys.database_principals AS p ON p.principal_id = s.principal_id
  WHERE s.schema_id < 16384
    AND s.name NOT IN ('sys', 'INFORMATION_SCHEMA')
  ORDER BY s.name`;

    static readonly OBJECT_TYPES =
        "('U','V','P','PC','FN','IF','TF','FS','FT','TR','SN','SO','C','D','F','PK','UQ')";

    /**
     * object_diff compares module-bearing objects. Constraints and table types have
     * no sys.sql_modules row, so including them would report them as unverifiable.
     */
    static readonly DIFF_OBJECT_TYPES =
        "('U','V','P','PC','FN','IF','TF','FS','FT','TR','SN','SO')";

    static listObjectsSql(type?: string): string {
        if (type === "type" || type === "user_defined_type")
            return CatalogQueries.LIST_TYPES_SQL;
        if (type === "table_type") return CatalogQueries.LIST_TABLE_TYPES_SQL;
        return `
    SELECT o.object_id, s.name AS schema_name, o.name, o.type, o.type_desc,
           o.create_date, o.modify_date
    FROM sys.objects AS o
    JOIN sys.schemas AS s ON s.schema_id = o.schema_id
    WHERE (@includeSystem = 1 OR o.is_ms_shipped = 0)
      AND o.type IN ${CatalogQueries.OBJECT_TYPES}
      ${SqlText.typeCodeSql(type)}
      AND (@schema IS NULL OR s.name = @schema)
      AND (@pattern IS NULL OR o.name LIKE @pattern)
    ORDER BY s.name, o.name
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;
    }

    static searchObjectsSql(type?: string): string {
        if (type === "type" || type === "user_defined_type")
            return CatalogQueries.SEARCH_TYPES_SQL;
        if (type === "table_type") return CatalogQueries.SEARCH_TABLE_TYPES_SQL;
        return `
    SELECT DISTINCT TOP (@limit)
           o.object_id, s.name AS schema_name, o.name, o.type, o.type_desc,
           o.create_date, o.modify_date
    FROM sys.objects AS o
    JOIN sys.schemas AS s ON s.schema_id = o.schema_id
    LEFT JOIN sys.sql_modules AS m ON m.object_id = o.object_id
    WHERE (@includeSystem = 1 OR o.is_ms_shipped = 0)
      AND o.type IN ${CatalogQueries.OBJECT_TYPES}
      ${SqlText.typeCodeSql(type)}
      AND (@schema IS NULL OR s.name = @schema)
      AND (o.name LIKE @pattern OR (@searchDefinitions = 1 AND m.definition LIKE @pattern))
    ORDER BY s.name, o.name`;
    }

    /**
     * User-defined types live in sys.types, not sys.objects, so they need their
     * own statement. Table types are excluded here and listed as `table_type`.
     */
    static readonly LIST_TYPES_SQL = `
    SELECT CAST(NULL AS int) AS object_id,
           s.name AS schema_name,
           t.name,
           'UDT' AS type,
           CASE WHEN t.is_assembly_type = 1 THEN 'CLR_USER_DEFINED_TYPE' ELSE 'USER_DEFINED_TYPE' END AS type_desc,
           CAST(NULL AS datetime2(3)) AS create_date,
           CAST(NULL AS datetime2(3)) AS modify_date
    FROM sys.types AS t
    JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    WHERE t.is_user_defined = 1
      AND t.is_table_type = 0
      AND (@schema IS NULL OR s.name = @schema)
      AND (@pattern IS NULL OR t.name LIKE @pattern)
    ORDER BY s.name, t.name
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;

    static readonly SEARCH_TYPES_SQL = `
    SELECT DISTINCT TOP (@limit)
           CAST(NULL AS int) AS object_id,
           s.name AS schema_name,
           t.name,
           'UDT' AS type,
           CASE WHEN t.is_assembly_type = 1 THEN 'CLR_USER_DEFINED_TYPE' ELSE 'USER_DEFINED_TYPE' END AS type_desc,
           CAST(NULL AS datetime2(3)) AS create_date,
           CAST(NULL AS datetime2(3)) AS modify_date
    FROM sys.types AS t
    JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    WHERE t.is_user_defined = 1
      AND t.is_table_type = 0
      AND (@schema IS NULL OR s.name = @schema)
      AND t.name LIKE @pattern
    ORDER BY s.name, t.name`;

    /**
     * Table types are exposed by sys.table_types. Their sys.objects row is an
     * internal entry named TT_<name>_<hash> in the sys schema, marked as shipped,
     * so listing by type code would show the wrong name.
     */
    static readonly LIST_TABLE_TYPES_SQL = `
    SELECT tt.type_table_object_id AS object_id,
           s.name AS schema_name,
           tt.name,
           'TT' AS type,
           'TABLE_TYPE' AS type_desc,
           CAST(NULL AS datetime2(3)) AS create_date,
           CAST(NULL AS datetime2(3)) AS modify_date
    FROM sys.table_types AS tt
    JOIN sys.schemas AS s ON s.schema_id = tt.schema_id
    WHERE (@schema IS NULL OR s.name = @schema)
      AND (@pattern IS NULL OR tt.name LIKE @pattern)
    ORDER BY s.name, tt.name
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;

    static readonly SEARCH_TABLE_TYPES_SQL = `
    SELECT DISTINCT TOP (@limit)
           tt.type_table_object_id AS object_id,
           s.name AS schema_name,
           tt.name,
           'TT' AS type,
           'TABLE_TYPE' AS type_desc,
           CAST(NULL AS datetime2(3)) AS create_date,
           CAST(NULL AS datetime2(3)) AS modify_date
    FROM sys.table_types AS tt
    JOIN sys.schemas AS s ON s.schema_id = tt.schema_id
    WHERE (@schema IS NULL OR s.name = @schema)
      AND tt.name LIKE @pattern
    ORDER BY s.name, tt.name`;

    static readonly OBJECT_INFO_SQL = `
  SELECT o.object_id, s.name AS schema_name, o.name, o.type, o.type_desc,
         o.create_date, o.modify_date
  FROM sys.objects AS o
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  WHERE o.object_id = OBJECT_ID(@fullName)`;

    static readonly COLUMNS_SQL = `
  SELECT c.column_id, c.name, t.name AS data_type,
         TYPE_NAME(CASE WHEN c.system_type_id = 240 THEN c.user_type_id ELSE c.system_type_id END) AS base_data_type,
         c.max_length, c.precision, c.scale,
         c.is_nullable, c.is_identity, c.is_computed, c.collation_name,
         dc.definition AS default_definition
  FROM sys.columns AS c
  JOIN sys.types AS t ON t.user_type_id = c.user_type_id
  LEFT JOIN sys.default_constraints AS dc
    ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
  WHERE c.object_id = @objectId
  ORDER BY c.column_id`;

    static readonly PRIMARY_KEY_SQL = `
  SELECT kc.name AS constraint_name,
         STUFF((
           SELECT ', ' + c.name
           FROM sys.index_columns AS ic
           JOIN sys.columns AS c
             ON c.object_id = ic.object_id AND c.column_id = ic.column_id
           WHERE ic.object_id = kc.parent_object_id
             AND ic.index_id = kc.unique_index_id
             AND ic.is_included_column = 0
           ORDER BY ic.key_ordinal
           FOR XML PATH(''), TYPE
         ).value('.', 'nvarchar(max)'), 1, 2, '') AS columns
  FROM sys.key_constraints AS kc
  WHERE kc.parent_object_id = @objectId AND kc.type = 'PK'`;

    static readonly FOREIGN_KEYS_SQL = `
  SELECT fk.name AS constraint_name,
         OBJECT_SCHEMA_NAME(fk.parent_object_id) AS parent_schema,
         OBJECT_NAME(fk.parent_object_id) AS parent_table,
         OBJECT_SCHEMA_NAME(fk.referenced_object_id) AS referenced_schema,
         OBJECT_NAME(fk.referenced_object_id) AS referenced_table,
         fk.delete_referential_action_desc AS on_delete,
         fk.update_referential_action_desc AS on_update,
         pc.name AS parent_column,
         rc.name AS referenced_column,
         fkc.constraint_column_id
  FROM sys.foreign_keys AS fk
  JOIN sys.foreign_key_columns AS fkc ON fkc.constraint_object_id = fk.object_id
  JOIN sys.columns AS pc
    ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id
  JOIN sys.columns AS rc
    ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
  WHERE fk.parent_object_id = @objectId OR fk.referenced_object_id = @objectId
  ORDER BY fk.name, fkc.constraint_column_id`;

    static readonly INDEXES_SQL = `
  SELECT i.name, i.type_desc, i.is_unique, i.is_primary_key, i.is_unique_constraint,
         STUFF((
           SELECT ', ' + c.name
           FROM sys.index_columns AS ic
           JOIN sys.columns AS c
             ON c.object_id = ic.object_id AND c.column_id = ic.column_id
           WHERE ic.object_id = i.object_id
             AND ic.index_id = i.index_id
             AND ic.is_included_column = 0
             AND ic.key_ordinal > 0
           ORDER BY ic.key_ordinal
           FOR XML PATH(''), TYPE
         ).value('.', 'nvarchar(max)'), 1, 2, '') AS key_columns,
         STUFF((
           SELECT ', ' + c.name
           FROM sys.index_columns AS ic
           JOIN sys.columns AS c
             ON c.object_id = ic.object_id AND c.column_id = ic.column_id
           WHERE ic.object_id = i.object_id
             AND ic.index_id = i.index_id
             AND ic.is_included_column = 1
           ORDER BY ic.index_column_id
           FOR XML PATH(''), TYPE
         ).value('.', 'nvarchar(max)'), 1, 2, '') AS included_columns
  FROM sys.indexes AS i
  WHERE i.object_id = @objectId AND i.index_id > 0
  ORDER BY i.is_primary_key DESC, i.name`;

    static readonly ROW_COUNT_SQL = `
  SELECT SUM(p.rows) AS row_count
  FROM sys.partitions AS p
  WHERE p.object_id = @objectId AND p.index_id IN (0, 1)`;

    static readonly DEFINITION_SQL = `
  SELECT m.definition
  FROM sys.sql_modules AS m
  WHERE m.object_id = @objectId`;

    static readonly CONSTRAINT_DEFINITION_SQL = `
  SELECT definition FROM sys.check_constraints WHERE object_id = @objectId
  UNION ALL
  SELECT definition FROM sys.default_constraints WHERE object_id = @objectId`;

    static readonly DEPENDENCIES_SQL = `
  SELECT sed.referencing_id,
         OBJECT_SCHEMA_NAME(sed.referencing_id) AS referencing_schema,
         OBJECT_NAME(sed.referencing_id) AS referencing_name,
         sed.referenced_id,
         OBJECT_SCHEMA_NAME(sed.referenced_id) AS referenced_schema,
         OBJECT_NAME(sed.referenced_id) AS referenced_name,
         sed.referenced_database_name,
         sed.referenced_schema_name,
         sed.referenced_entity_name,
         sed.is_ambiguous
  FROM sys.sql_expression_dependencies AS sed
  WHERE sed.referencing_id = @objectId OR sed.referenced_id = @objectId
  ORDER BY referencing_schema, referencing_name, referenced_schema, referenced_name`;

    static readonly COLUMNS_FIND_SQL = `
  SELECT TOP (@limit)
         s.name AS schema_name,
         o.name AS object_name,
         o.type_desc,
         c.name AS column_name,
         t.name AS data_type,
         c.max_length,
         c.is_nullable
  FROM sys.columns AS c
  JOIN sys.objects AS o ON o.object_id = c.object_id
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  JOIN sys.types AS t ON t.user_type_id = c.user_type_id
  WHERE o.is_ms_shipped = 0
    AND (@pattern IS NULL OR c.name LIKE @pattern)
    AND (@dataType IS NULL OR t.name = @dataType)
  ORDER BY s.name, o.name, c.column_id`;

    static readonly TABLE_OBJECT_SQL = `
  SELECT o.object_id, s.name AS schema_name, o.name, o.type, o.type_desc
  FROM sys.objects AS o
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  WHERE o.object_id = OBJECT_ID(@fullName) AND o.type IN ('U', 'V')`;

    static readonly TABLE_COLUMNS_SQL = `
  SELECT c.column_id, c.name, t.name AS data_type,
         TYPE_NAME(CASE WHEN c.system_type_id = 240 THEN c.user_type_id ELSE c.system_type_id END) AS base_data_type,
         c.max_length, c.precision, c.scale,
         c.is_nullable, c.is_identity, c.is_computed
  FROM sys.columns AS c
  JOIN sys.types AS t ON t.user_type_id = c.user_type_id
  WHERE c.object_id = @objectId
  ORDER BY c.column_id`;

    static readonly PARAMETERS_SQL = `
  SELECT p.parameter_id,
         p.name,
         t.name AS data_type,
         p.max_length,
         p.precision,
         p.scale,
         p.is_output,
         p.is_readonly,
         p.has_default_value,
         p.is_cursor_ref
  FROM sys.parameters AS p
  JOIN sys.types AS t ON t.user_type_id = p.user_type_id
  WHERE p.object_id = @objectId
  ORDER BY p.parameter_id`;

    static readonly PARAMETERS_FIND_SQL = `
  SELECT TOP (@limit)
         s.name AS schema_name,
         o.name AS object_name,
         o.type_desc AS object_type,
         p.parameter_id,
         p.name AS parameter_name,
         t.name AS data_type,
         p.max_length,
         p.precision,
         p.scale,
         p.is_output,
         p.is_readonly,
         p.has_default_value
  FROM sys.parameters AS p
  JOIN sys.objects AS o ON o.object_id = p.object_id
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  JOIN sys.types AS t ON t.user_type_id = p.user_type_id
  WHERE p.parameter_id > 0
    AND o.is_ms_shipped = 0
    AND o.type IN ('P', 'FN', 'IF', 'TF')
    AND (@pattern IS NULL OR REPLACE(p.name, '@', '') LIKE @pattern)
    AND (@schema IS NULL OR s.name = @schema)
    AND (@objectName IS NULL OR o.name LIKE @objectName)
    AND (@dataType IS NULL OR t.name = @dataType)
  ORDER BY s.name, o.name, p.parameter_id`;

    /**
     * Parameters of an explicit set of objects. The caller passes one parameter
     * per object id, so the list is still a bound parameter and never concatenated
     * user input.
     */
    static signaturesSql(count: number): string {
        const ids = Array.from(
            { length: count },
            (_, index) => `@id${index}`,
        ).join(", ");
        return `
  SELECT p.object_id,
         p.parameter_id,
         p.name,
         t.name AS data_type,
         p.max_length,
         p.precision,
         p.scale,
         p.is_output,
         p.is_readonly,
         p.has_default_value
  FROM sys.parameters AS p
  JOIN sys.types AS t ON t.user_type_id = p.user_type_id
  WHERE p.object_id IN (${ids})
    AND p.parameter_id > 0
  ORDER BY p.object_id, p.parameter_id`;
    }

    static readonly OBJECT_CATALOG_SQL = `
  SELECT o.object_id,
         s.name AS schema_name,
         o.name,
         o.type,
         o.type_desc,
         CASE WHEN m.definition IS NULL THEN 0 ELSE 1 END AS has_definition,
         CONVERT(varchar(64), HASHBYTES('SHA2_256', COALESCE(m.definition, '')), 2) AS definition_hash
  FROM sys.objects AS o
  JOIN sys.schemas AS s ON s.schema_id = o.schema_id
  LEFT JOIN sys.sql_modules AS m ON m.object_id = o.object_id
  WHERE o.type IN ${CatalogQueries.DIFF_OBJECT_TYPES}
    AND (@includeSystem = 1 OR o.is_ms_shipped = 0)
    AND (@schema IS NULL OR s.name = @schema)
    AND (@pattern IS NULL OR o.name LIKE @pattern)
  ORDER BY s.name, o.name`;
}
