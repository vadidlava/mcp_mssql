/**
 * T-SQL text for this feature. It is static data, so the class is a namespace:
 * the SQL stays byte-identical while call sites share one spelling.
 */
export class SecurityQueries {
    static readonly LOGINS_SQL = `
  SELECT
    sp.name,
    sp.type_desc,
    sp.is_disabled,
    sp.create_date,
    sp.modify_date,
    sp.default_database_name,
    sp.default_language_name,
    sl.is_policy_checked,
    sl.is_expiration_checked
  FROM sys.server_principals AS sp
  LEFT JOIN sys.sql_logins AS sl ON sl.principal_id = sp.principal_id
  WHERE sp.type IN ('S', 'U', 'G')
    AND sp.name NOT LIKE '##%'
  ORDER BY sp.name`;

    static readonly USERS_SQL = `
  SELECT
    dp.name,
    dp.type_desc,
    dp.authentication_type_desc,
    dp.default_schema_name,
    dp.create_date,
    dp.modify_date
  FROM sys.database_principals AS dp
  WHERE dp.type IN ('S', 'U', 'G')
    AND dp.principal_id > 4
  ORDER BY dp.name`;

    static readonly DATABASE_ROLES_SQL = `
  SELECT
    r.name AS role_name,
    r.type_desc AS role_type,
    m.name AS member_name,
    m.type_desc AS member_type
  FROM sys.database_role_members AS rm
  JOIN sys.database_principals AS r ON r.principal_id = rm.role_principal_id
  JOIN sys.database_principals AS m ON m.principal_id = rm.member_principal_id
  ORDER BY r.name, m.name`;

    static readonly SERVER_ROLES_SQL = `
  SELECT
    r.name AS role_name,
    r.type_desc AS role_type,
    m.name AS member_name,
    m.type_desc AS member_type
  FROM sys.server_role_members AS rm
  JOIN sys.server_principals AS r ON r.principal_id = rm.role_principal_id
  JOIN sys.server_principals AS m ON m.principal_id = rm.member_principal_id
  ORDER BY r.name, m.name`;

    static readonly DATABASE_PERMISSIONS_SQL = `
  SELECT
    dp.name AS principal_name,
    dp.type_desc AS principal_type,
    perm.permission_name,
    perm.state_desc,
    perm.class_desc,
    OBJECT_SCHEMA_NAME(perm.major_id) AS object_schema,
    OBJECT_NAME(perm.major_id) AS object_name,
    perm.major_id,
    perm.minor_id
  FROM sys.database_permissions AS perm
  JOIN sys.database_principals AS dp ON dp.principal_id = perm.grantee_principal_id
  ORDER BY dp.name, perm.permission_name, perm.major_id, perm.minor_id`;

    static readonly OBJECT_PERMISSIONS_SQL = `
  SELECT
    dp.name AS principal_name,
    dp.type_desc AS principal_type,
    perm.permission_name,
    perm.state_desc,
    OBJECT_SCHEMA_NAME(perm.major_id) AS object_schema,
    OBJECT_NAME(perm.major_id) AS object_name,
    CASE WHEN perm.minor_id = 0 THEN NULL ELSE COL_NAME(perm.major_id, perm.minor_id) END AS column_name
  FROM sys.database_permissions AS perm
  JOIN sys.database_principals AS dp ON dp.principal_id = perm.grantee_principal_id
  WHERE perm.class = 1
  ORDER BY dp.name, object_schema, object_name, perm.permission_name`;

    static readonly SERVER_PERMISSIONS_SQL = `
  SELECT
    sp.name AS principal_name,
    sp.type_desc AS principal_type,
    perm.permission_name,
    perm.state_desc,
    perm.class_desc
  FROM sys.server_permissions AS perm
  JOIN sys.server_principals AS sp ON sp.principal_id = perm.grantee_principal_id
  ORDER BY sp.name, perm.permission_name`;
}
