# fix_004 · Issue I-12 — `performance_report` con `report: "waits"` falla siempre

> **fix_004** · Issue original: I-12 · **Prioridad:** P2 (herramienta inutilizable, pero no toca
> datos ni bloquea al agente) · **Proyecto:** `<repo>`
> **Estado:** CERRADO · Reportado 2026-10-29 · Corregido 2026-10-29 · Verificado 2026-11-10 · Release v0.1.0
> **Verificación:** 2026-11-10, en vivo en `mssql` y `mssql-certi`: `waits` devuelve `percent`
> numérico (`typeof number`, 99.99) y los otros tres informes responden; `npm test` 15/132 y
> `npm run qa:live` 18/18.
> **Reportado por:** sesión de QA de *FE Acreedores*, en la re-verificación del MCP tras los
> cambios del 2026-10-28 18:23 (ver [`HANDOFF-2026-10-28.md`](../../history/HANDOFF-2026-10-28.md) §15).

---

## 1. Resumen

`performance_report` con `report: "waits"` **nunca devuelve filas**: la consulta no compila por
usar una palabra reservada como alias. Es determinista y ocurre igual en `mssql` (Desarrollo) y
`mssql-certi` (Certificación). Los otros tres informes (`top_queries`, `missing_indexes`,
`index_usage`) funcionan.

| Llamada | Resultado |
|---|---|
| `performance_report {report:"waits"}` | **`QUERY_ERROR` 156**, 0 filas |
| `performance_report {report:"top_queries"}` | OK (6 filas) |
| `performance_report {report:"missing_indexes"}` | OK (6 filas) |
| `performance_report {report:"index_usage"}` | OK (5 filas) |

## 2. Reproducción exacta

Contra `mssql-certi` (`SCD2010177`/`VisorFE`, perfil `readonly`):

```json
{"tool":"performance_report","arguments":{"report":"waits","limit":3}}
```

**Observado** (idéntico en `mssql`):

```json
{"error":{"code":"QUERY_ERROR","message":"Incorrect syntax near the keyword 'percent'.","hint":"SQL Server error number: 156"}}
```

**Esperado:** `rows` con `wait_type`, contadores, `percent`, `max_wait_time_ms` y
`signal_wait_time_ms`.

Reproducción mínima del defecto (sin la herramienta):

```sql
SELECT 1 AS percent;   -- error 156: Incorrect syntax near the keyword 'percent'
SELECT 1 AS [percent]; -- OK, columna llamada "percent"
```

## 3. Causa

`src/features/diagnostics/queries.ts:122`, dentro de `WAITS_SQL` (líneas 117-148):

```sql
CAST(wait_time_ms * 100.0 / NULLIF(SUM(wait_time_ms) OVER (), 0) AS decimal(5, 2)) AS percent,
```

`PERCENT` es **palabra reservada** de T-SQL (se usa en `TOP n PERCENT` y en `PERCENTILE_*`), así
que no puede usarse como alias sin delimitarla. El parser falla en tiempo de compilación del
lote, antes de ejecutar: no depende de permisos ni de datos.

## 4. Corrección propuesta

Delimitar el alias **conservando el nombre de la columna** (así no cambia el contrato de salida
ni la documentación de `docs/README.md`):

```sql
CAST(wait_time_ms * 100.0 / NULLIF(SUM(wait_time_ms) OVER (), 0) AS decimal(5, 2)) AS [percent],
```

Igual de válido, si se prefiere evitar identificadores delimitados:

```sql
CAST(wait_time_ms * 100.0 / NULLIF(SUM(wait_time_ms) OVER (), 0) AS decimal(5, 2)) AS wait_percent,
```

pero entonces hay que actualizar el README y cualquier consumidor que espere `percent`.
Recomendado: **`[percent]`**, cambio de un solo carácter de comportamiento nulo.

**Verificado.** Por `query_run` contra `mssql-certi`:

```
sin corchetes: Error 156 "Incorrect syntax near the keyword 'percent'"
con corchetes: OK -> [{"wait_type":"MISCELLANEOUS","percent":0},{"wait_type":"LCK_M_SCH_S","percent":0}]
```

## 5. Criterios de aceptación

1. `performance_report {report:"waits"}` devuelve `rows` (sin `error`) en `mssql` y
   `mssql-certi`.
2. La columna sigue llamándose `percent` y viene como número (no como texto).
3. `top_queries`, `missing_indexes` e `index_usage` sin cambios.
4. `npm run typecheck` limpio, `npm run build` OK, `npm test` verde **con un test nuevo**.
5. Si se corre `npm run test:integration` con LocalDB, el SQL se ejecuta contra un servidor real
   sin fallar.

## 6. Test de regresión sugerido

Hoy **no hay ningún test que ejecute `WAITS_SQL`**: los servicios se prueban con contexto
mockeado, así que un error de sintaxis pasa inadvertido.

**A. Test de texto (rápido).** En `test/queries.test.ts`:

```ts
it("WAITS_SQL no usa palabras reservadas sin delimitar como alias", () => {
  expect(WAITS_SQL).not.toMatch(/AS\s+percent\b/i);
  expect(WAITS_SQL).toMatch(/AS\s+\[percent\]/i);
});
```

**B. Test de integración (el que lo demuestra de verdad).** En `test/integration/`, siguiendo el
patrón de `procedure-transaction.test.ts` (se omite si
`process.env.MSSQL_TEST_SERVER !== "(localdb)\\MSSQLLocalDB"`), ejecutar **todas** las constantes
de `src/features/diagnostics/queries.ts` contra la LocalDB desechable. Esto habría cazado I-12 y
también futuras consultas rotas del mismo archivo.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Luego **volver a lanzar los servidores MCP** (reabrir OpenCode o tocar `opencode.json`): los
procesos `mssql` y `mssql-certi` son de larga vida y siguen con el `dist/` anterior. Comprobar:

```
performance_report {report:"waits", limit:3}   → rows, sin error, en los dos alias
```

## 8. Notas

- **Impacto en el flujo de *FE Acreedores*: ninguno.** El QA usa `query_run`, `procedure_exec`,
  `object_definition` y `export_start`; `performance_report` no participa.
- Observación de diseño, **no** parte de este issue: el denominador
  `SUM(wait_time_ms) OVER ()` incluye *todos* los `wait_type` que sobreviven al `NOT IN`, de modo
  que `percent` no suma 100 sobre el top devuelto (es porcentaje del total **filtrado** del
  servidor, excluidas las esperas idle de la lista `NOT IN`, no del top). Es correcto si se
  documenta así; si se busca "% del top", habría que normalizar por la suma de las filas devueltas.

## 9. Resultado (2026-10-29)

- `WAITS_SQL` usa `AS [percent]`; el alias sigue llamándose `percent`.
- Tests: `test/queries.test.ts` (guarda de texto que falla con `AS percent` sin delimitar).
- Verificado en vivo con un cliente MCP nuevo sobre el `dist/` recompilado:
  `performance_report {report:"waits", limit:3}` devuelve 3 filas en `mssql` y en `mssql-certi`,
  sin error, con `percent` numérico; `top_queries`, `missing_indexes` e `index_usage` siguen
  respondiendo en ambos.
- `npm run typecheck`, `npm run build`, `npm test` (108) y `npm run test:integration` (7) limpios.
