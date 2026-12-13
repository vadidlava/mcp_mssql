# fix_006 · `procedure_exec` falla con dos o más parámetros

> **fix_006** · Issue original: reporte externo de un usuario del MCP · **Prioridad:** P1
> (cualquier procedimiento con más de un parámetro es inejecutable) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-11-10 · Corregido 2026-11-10 · Verificado 2026-11-10 · Release v0.1.2
> **Verificación:** `npm test` 18 archivos / 141 tests · `npm run qa:live` 20/20 en `mssql` y
> `mssql-certi` · en vivo, `sp_columns` con dos parámetros devuelve filas en ambos alias.
> **Reportado por:** usuario del MCP (caso ajeno a la ruta de facturas).

---

## 1. Resumen

`procedure_exec` construye la llamada `EXEC` concatenando los argumentos **sin comas**. Con un solo
parámetro el lote es válido por casualidad; con dos o más, SQL Server rechaza el lote con el error
102 antes de ejecutar nada.

| Llamada | Observado | Esperado |
| --- | --- | --- |
| `procedure_exec {procedure:"sp_columns", params:{table_name:"objects", table_owner:"sys"}}` | `QUERY_ERROR` 102 «Incorrect syntax near '@table_owner'» | filas con las columnas del objeto |
| `procedure_exec {procedure:"sp_help", params:{objname:"sys.objects"}}` | filas (control, un solo parámetro) | filas |

Cualquier procedimiento con más de un argumento queda inutilizable, que es el caso normal de los
procedimientos de negocio con varios parámetros.

## 2. Reproducción

```json
{
    "tool": "procedure_exec",
    "arguments": {
        "procedure": "sp_columns",
        "params": { "table_name": "objects", "table_owner": "sys" }
    }
}
```

Lote generado por el servidor (antes del arreglo):

```sql
EXEC [dbo].[sp_columns] @table_name = @table_name @table_owner = @table_owner
```

**Observado:** `QUERY_ERROR`, mensaje «Incorrect syntax near '@table_owner'.», hint «SQL Server
error number: 102».

## 3. Causa

`src/features/data/procedure.ts`, construcción de la llamada:

```ts
const call = `EXEC ${SqlText.qualify(schema, name)}${paramNames
    .map((paramName) => ` @${paramName} = @${paramName}`)
    .join("")}`; // ← falta el separador entre argumentos
```

`join("")` une los argumentos con la cadena vacía. T-SQL exige una coma entre ellos. Los
procedimientos por defecto del allowlist (`sp_help`, `sp_helptext`, …) se usan con un solo
argumento, así que el defecto no aparecía en las pruebas habituales; `sp_columns` con
`table_name` + `table_owner` es el primer caso de dos parámetros del allowlist.

No hay problema de seguridad asociado: los nombres de parámetro se validan con `IDENTIFIER` y los
valores viajan como parámetros del driver, nunca interpolados.

## 4. Corrección

La construcción del lote pasa a una función pura, exportada para poder probarla:

```ts
export function buildProcedureCall(schema: string, name: string, paramNames: string[]): string {
    const args = paramNames.map((paramName) => `@${paramName} = @${paramName}`).join(", ");
    return `EXEC ${SqlText.qualify(schema, name)}${args ? ` ${args}` : ""}`;
}
```

- Separador `", "` entre argumentos.
- Sin argumentos no se añade un espacio final.
- Los nombres siguen citándose con `SqlText.qualify` y validándose con `IDENTIFIER`.

## 5. Criterios de aceptación

1. `procedure_exec` con dos parámetros ejecuta y devuelve filas.
2. Con un parámetro el resultado no cambia (control sin regresión).
3. Sin parámetros sigue siendo válido (`EXEC [dbo].[sp_help]`).
4. Los nombres de parámetro inválidos siguen rechazándose con `VALIDATION_ERROR`.
5. `npm run typecheck`, `npm run build` y `npm test` limpios, con test nuevo.

## 6. Test de regresión

- `test/procedure.test.ts` → «separates stored procedure arguments with commas»: cero, uno, dos y
  tres argumentos, con la coma exigida y sin doble espacio.
- `scripts/qa-live-checks.mjs` → «procedure_exec accepts two parameters» (`sp_columns` con
  `table_name` + `table_owner`), que se ejecuta en cada alias con `npm run qa:live`.

Por qué no lo detectaba la suite: el test unitario de `procedure_exec` validaba el allowlist y el
nombre, no el texto del lote, y la batería en vivo solo usaba `sp_help` con un argumento.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm test; npm run build
```

Tras el `build`, reiniciar o recargar los servidores MCP antes de probar en vivo (las herramientas
en vivo conservan el `dist/` anterior).

## 8. Notas

- Impacto mientras estuvo abierto: alto para procedimientos de negocio con varios parámetros,
  nulo para el allowlist de un solo argumento.
- El mismo patrón no aparece en otra parte del código: es la única concatenación de argumentos SQL
  que carecía de separador.

## 9. Resultado

- `src/features/data/procedure.ts`: `buildProcedureCall()` con `join(", ")`, usado por
  `ProcedureService.execute`.
- `test/procedure.test.ts`: caso de regresión con 0, 1, 2 y 3 argumentos.
- `scripts/qa-live-checks.mjs`: comprobación en vivo de dos parámetros por alias.
- Evidencia 2026-11-10: en vivo en `mssql` y `mssql-certi`, `sp_columns {table_name:"objects",
  table_owner:"sys"}` → 3 filas y 19 columnas, `rolledBack: true`; control `sp_help {objname}`
  → filas. `npm run qa:live` 20/20, 0 fail, 0 bloqueados.
- Pendiente de release: se cerrará cuando entre en un tag de `main`.
