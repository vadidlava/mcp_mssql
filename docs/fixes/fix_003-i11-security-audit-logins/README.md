# fix_003 · Issue I-11 — `security_audit` con `scope: "logins"` falla siempre

> **fix_003** · Issue original: I-11 · **Prioridad:** P2 (herramienta inutilizable, pero no toca
> datos ni bloquea al agente) · **Proyecto:** `<repo>`
> **Estado:** CERRADO · Reportado 2026-10-29 · Corregido 2026-10-29 · Verificado 2026-11-10 · Release v0.1.0
> **Verificación:** 2026-11-10, en vivo contra `mssql` (54 filas = 54 principals) y `mssql-certi`
> (38 = 38), 9 columnas, logins de Windows con las dos columnas de política en `null`; `npm test`
> 15/132 y `npm run qa:live` 18/18 sobre ese mismo `dist/`.
> **Reportado por:** sesión de QA de *FE Acreedores*, en la re-verificación del MCP tras los
> cambios del 2026-10-28 18:23 (ver [`HANDOFF-2026-10-28.md`](../../history/HANDOFF-2026-10-28.md) §15).

---

## 1. Resumen

`security_audit` con `scope: "logins"` **nunca responde con datos**: devuelve siempre el mismo
error de SQL. No es intermitente, no depende del login ni del permiso, y ocurre igual en
`mssql` (Desarrollo) y `mssql-certi` (Certificación). Los otros cinco scopes
(`users`, `roles`, `permissions`, `object_permissions`, `server_permissions`) funcionan.

| Llamada | Resultado |
|---|---|
| `security_audit {scope:"logins"}` | **`QUERY_ERROR` 207**, 0 filas |
| `security_audit {scope:"users"}` | OK |
| `security_audit {scope:"roles"}` | OK |
| `security_audit {scope:"permissions"}` | OK |
| `security_audit {scope:"object_permissions"}` | OK |
| `security_audit {scope:"server_permissions"}` | OK |

## 2. Reproducción exacta

Contra `mssql-certi` (`SCD2010177`/`VisorFE`, perfil `readonly`):

```json
{"tool":"security_audit","arguments":{"scope":"logins"}}
```

**Observado** (idéntico en `mssql`):

```json
{"error":{"code":"QUERY_ERROR","message":"Invalid column name 'is_policy_checked'.","hint":"SQL Server error number: 207"}}
```

**Esperado:** `rows` con los logins del servidor (nombre, tipo, estado, base por defecto, etc.).

## 3. Causa

`src/features/security/queries.ts:1-15`, constante `LOGINS_SQL`:

```sql
SELECT
  sp.name, sp.type_desc, sp.is_disabled, sp.create_date, sp.modify_date,
  sp.default_database_name, sp.default_language_name,
  sp.is_policy_checked,          -- ← no existe en sys.server_principals
  sp.is_expiration_checked       -- ← no existe en sys.server_principals
FROM sys.server_principals AS sp
WHERE sp.type IN ('S', 'U', 'G') AND sp.name NOT LIKE '##%'
ORDER BY sp.name
```

`is_policy_checked` e `is_expiration_checked` son columnas de **`sys.sql_logins`**, no de
`sys.server_principals`. La consulta no compila, así que el error es determinista (207).

Es un defecto de la consulta, no del motor: `sys.server_principals` tiene `name`, `type_desc`,
`is_disabled`, `create_date`, `modify_date`, `default_database_name` y
`default_language_name`; los dos campos de política sólo aplican a logins SQL.

## 4. Corrección propuesta

`src/features/security/queries.ts`, sustituir `LOGINS_SQL` por:

```sql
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
ORDER BY sp.name
```

- **`LEFT JOIN` obligatorio:** los logins de Windows (`U`) y de grupo (`G`) no tienen fila en
  `sys.sql_logins`; con `INNER JOIN` desaparecerían del informe. Sus dos campos quedan `NULL`,
  que es la respuesta correcta.
- Mantener el `ORDER BY sp.name` y el filtro `NOT LIKE '##%'`.

**Verificado que compila.** Este SQL se ejecutó tal cual por `query_run` contra `mssql-certi` y
`mssql`, y devolvió las 9 columnas y filas en ambos:

```
certi: OK rows=5 cols=name,type_desc,is_disabled,create_date,modify_date,default_database_name,default_language_name,is_policy_checked,is_expiration_checked
dev  : OK rows=5 cols=name,type_desc,is_disabled,create_date,modify_date,default_database_name,default_language_name,is_policy_checked,is_expiration_checked
```

## 5. Criterios de aceptación

1. `security_audit {scope:"logins"}` devuelve `rows` (sin `error`) en `mssql` y `mssql-certi`.
2. El resultado incluye logins de Windows/grupo con `is_policy_checked: null`, sin perder filas
   respecto a `SELECT COUNT(*) FROM sys.server_principals WHERE type IN ('S','U','G')`.
3. `users`, `roles`, `permissions`, `object_permissions` y `server_permissions` sin cambios.
4. `npm run typecheck` limpio, `npm run build` OK, `npm test` verde **con un test nuevo**.
5. Si se corre `npm run test:integration` con LocalDB, el SQL se ejecuta contra un servidor real
   y no falla.

## 6. Test de regresión sugerido

El test actual (`test/services.test.ts:114-120`) **no puede detectar esto**: mockea el contexto,
así que sólo valida el enrutamiento por `scope`. Dos opciones complementarias:

**A. Test de texto (rápido, sin servidor).** En `test/queries.test.ts`:

```ts
it("LOGINS_SQL lee las columnas de política desde sys.sql_logins", () => {
  expect(LOGINS_SQL).toMatch(/sys\.sql_logins/);
  expect(LOGINS_SQL).not.toMatch(/sp\.is_policy_checked/);
  expect(LOGINS_SQL).not.toMatch(/sp\.is_expiration_checked/);
});
```

**B. Test de integración (el que de verdad lo demuestra).** En `test/integration/`, siguiendo el
patrón de `procedure-transaction.test.ts` (`describe.skipIf(process.env.MSSQL_TEST_SERVER !== "(localdb)\\MSSQLLocalDB")`),
ejecutar cada `*_SQL` exportado por `src/features/security/queries.ts` contra la LocalDB
desechable y exigir que no lance. Esto cubre también futuras consultas de catálogo que hoy nadie
valida contra un motor real.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Luego **volver a lanzar los servidores MCP** (reabrir OpenCode o tocar `opencode.json`): los
procesos `mssql` y `mssql-certi` son de larga vida y siguen con el `dist/` anterior. Comprobar:

```
security_audit {scope:"logins"}   → rows, sin error, en los dos alias
```

## 8. Notas

- No hay riesgo de datos: la herramienta es de sólo lectura y el error ocurre antes de devolver
  nada.
- Impacto en el flujo de *FE Acreedores*: **ninguno**. La verificación de QA usa
  `query_run`/`procedure_exec`, no `security_audit`.
- Si en el futuro se quiere evitar la clase de error, conviene que el test de integración
  ejecute **todas** las constantes `*_SQL` de `src/features/**/queries.ts`; hoy sólo se prueba
  el enrutamiento.

## 9. Resultado (2026-10-29)

- `LOGINS_SQL` usa `LEFT JOIN sys.sql_logins AS sl ON sl.principal_id = sp.principal_id`.
- Tests: `test/queries.test.ts` (guarda de texto) y `test/integration/feature-queries.test.ts`
  (ejecuta todas las constantes `*_SQL` y las dos herramientas contra LocalDB desechable).
- Verificado en vivo con un cliente MCP nuevo sobre el `dist/` recompilado:
  `security_audit {scope:"logins"}` devuelve 54 filas en `mssql` y 38 en `mssql-certi`, sin error;
  34 y 23 son `WINDOWS_LOGIN` con `is_policy_checked`/`is_expiration_checked` a `null`; el conteo
  coincide con `SELECT COUNT(*)` sobre los mismos principios, así que no se pierde ninguna fila.
- `npm run typecheck`, `npm run build`, `npm test` (108) y `npm run test:integration` (7) limpios.
