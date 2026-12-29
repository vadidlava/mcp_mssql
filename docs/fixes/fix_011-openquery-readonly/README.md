# fix_011 · `query_run` rechaza `OPENQUERY` de solo lectura

> **fix_011** · Issue original: — · **Prioridad:** P2 (consulta de solo lectura rechazada) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-12-24 · Corregido 2026-12-24 · Verificado 2026-12-28 · Release v0.1.9
> **Verificación:** suite unitaria y build del 2026-12-24 (Windows, PowerShell 7.7.1, Node v24.20.0): `npm run typecheck` 0; `npm run format:check` 0; `npm test` 19/19 archivos, 218/218 pruebas; `npm run build` 0; `npm pack --dry-run` 106 archivos con `dist/index.js`; `npm run qa:battery` con `MSSQL_QA_CONFIG=opencode.json` 29 pass, 0 fail, 7 skipped, N12–N14 PASS. Verificación en vivo del 2026-12-28 sobre `@vadidlava/mssql-mcp@0.1.9` instalado desde npm y con la configuración del cliente recargada: `query_run` con `SELECT 1 AS X FROM OPENQUERY(<servidor>, 'SELECT 1 AS x FROM DUAL')` devolvió 1 fila `x:1` (709 ms) desde el servidor enlazado real del entorno reportado (ver §9).
> **Reportado por:** informe de un cliente LLM (2026-12-24).

---

## 1. Resumen

`query_run` rechaza como escritura una lectura con `OPENQUERY` sobre un servidor enlazado, aunque la consulta interna sea un simple `SELECT`. Es determinista: toda llamada que use `OPENQUERY` se rechaza igual, así que cualquier lectura remota de solo lectura queda fuera del MCP.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `query_run` con `SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')` | `PERMISSION_DENIED — This tool only accepts read-only SQL.` | La fila `X = 1` devuelta por el servidor enlazado. |

## 2. Reproducción

Sobre un alias configurado apuntando a `mydb`, con un servidor enlazado de solo lectura llamado `REMOTE` (alias de ejemplo del entorno reportado; en otro entorno será el que corresponda), ejecutar:

```json
{
  "tool": "query_run",
  "arguments": {
    "database": "mydb",
    "sql": "SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')"
  }
}
```

El perfil no influye: el rechazo ocurre en el guard, antes de enviar la consulta a SQL Server.

## 3. Causa

- [`src/core/guard.ts`](../../../src/core/guard.ts), línea 52: `OPENQUERY` está en el conjunto `OTHER_WRITE` (`src/core/guard.ts:41-64`), junto a `OPENROWSET` (`:51`) y `OPENDATASOURCE` (`:53`). Cualquier sentencia que contenga esa palabra se trata como escritura.
- [`src/core/guard.ts`](../../../src/core/guard.ts), líneas 648-662: `firstWriteKeyword` busca en las palabras del texto cualquiera de `DML`, `DDL`, `SECURITY`, `OTHER_WRITE` o `INTO`. En `SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')` encuentra `OPENQUERY` y la sentencia queda clasificada como `kind: "other"`.
- [`src/core/guard.ts`](../../../src/core/guard.ts), líneas 551-637: `sanitize` sustituye cada literal de cadena por un espacio, de modo que el texto interno `'SELECT 1 AS X FROM DUAL'` desaparece antes de clasificar y el guard nunca llega a inspeccionarlo.
- [`src/core/guard.ts`](../../../src/core/guard.ts), líneas 176-194: como la clasificación no es de solo lectura, `assertReadOnly` lanza `PERMISSION_DENIED` con el mensaje «This tool only accepts read-only SQL.» (`src/core/guard.ts:184`). `query_run` lo invoca con `{ allowVariables: true }` en [`src/features/data/service.ts`](../../../src/features/data/service.ts), líneas 136-140.

## 4. Corrección

Implementado en [`src/core/guard.ts`](../../../src/core/guard.ts) y [`src/features/data/service.ts`](../../../src/features/data/service.ts):

- Nueva opción `allowOpenQuery` en `ClassifyOptions` (`src/core/guard.ts:31-35`), con valor por defecto `false`: sin ella la clasificación y el rechazo no cambian.
- `query_run` (`src/features/data/service.ts:138-141`) y `query_plan` (`src/features/data/service.ts:543-546`) invocan `SqlGuard.assertReadOnly` con `{ allowVariables: true, allowOpenQuery: true }`.
- El análisis recorre el SQL original con un tokenizador propio (`tokenize`, `src/core/guard.ts:275-391`, que respeta comentarios, literales de cadena, identificadores delimitados por `[...]`/`"..."` y `;`) y valida cada llamada `OPENQUERY(...)` (`validateOpenQueryCalls`, `src/core/guard.ts:417-504`) y su cuerpo interno (`validateOpenQueryBody`, `src/core/guard.ts:506-549`).
- El cuerpo interno debe empezar por `SELECT` o `WITH` (`src/core/guard.ts:536-548`), no puede contener `;` ni palabras prohibidas de `OPENQUERY_BODY_FORBIDDEN` (`src/core/guard.ts:79-108`, incluidas `NEXTVAL` y `UPDATE` para `FOR UPDATE`), ni `OPENQUERY` anidado, ni entrecomillado alternativo `q'...'` (`src/core/guard.ts:514-522`). El servidor debe ser un identificador simple (o delimitado por `[...]`/`"..."`) y el segundo argumento un literal de cadena único, sin variables, concatenación ni argumentos extra (`src/core/guard.ts:429-499`).
- El rechazo específico es un `AppError` con código `PERMISSION_DENIED`, mensaje `OPENQUERY rejected: <motivo>` y `hint` (`openQueryError`, `src/core/guard.ts:407-415`).
- Con `allowOpenQuery` activo, `firstWriteKeyword` deja de tratar `OPENQUERY` como escritura (`src/core/guard.ts:648-662`) en las ramas `SELECT`/`WITH` (`src/core/guard.ts:710-752`); el resto de caminos sigue igual.
- Sin la opción todo sigue igual: `export_start`/`ExportService`/`ExportJobManager`, `execute_sql` y `procedure_exec` no cambian y siguen rechazando `OPENQUERY`.

## 5. Criterios de aceptación

1. AC-1: con la opción activada, `SELECT 1 AS X FROM OPENQUERY(REMOTE,'SELECT 1 AS X FROM DUAL')` y sus variantes (alias y JOIN, CTE `WITH`, minúsculas, servidor `[REMOTE]` o `"REMOTE"`, varias llamadas en una sentencia, literales internos con palabras prohibidas o `''` escapado) clasifican `isReadOnly: true`; con la opción desactivada, `assertReadOnly` las rechaza. (Plan §17.5, AC-1.)
2. AC-2: se rechazan con `PERMISSION_DENIED` y un mensaje específico distinto del genérico: internas que empiezan por `DELETE`, `UPDATE`, `INSERT`, `MERGE`, `CREATE`, `DROP`, `ALTER` o `TRUNCATE`; internas con `;`, `BEGIN`, `DECLARE`, `EXECUTE`, `CALL`, `FOR UPDATE`, `NEXTVAL` o entrecomillado `q'...'`; servidor variable o calificado; segundo argumento variable o concatenado; argumentos extra o paréntesis sin cerrar; `OPENQUERY` anidado en el texto interno. Siguen rechazados `OPENROWSET`, `OPENDATASOURCE`, `SELECT ... INTO` y `UPDATE ... FROM OPENQUERY(...)`. (Plan §17.5, AC-2.)
3. AC-3: `export_start` (y `ExportService`/`ExportJobManager`) sigue rechazando `OPENQUERY`; solo `query_run` y `query_plan` lo aceptan, y una prueba de cableado falla si otro llamador activa la opción. (Plan §17.5, AC-3.)
4. AC-4: existe este reporte conforme a la plantilla, con fila en el índice [`docs/fixes/README.md`](../README.md) y siguiente número libre `fix_012`; al cerrar la corrección el estado queda `resuelto` (no `verificado`), sin credenciales ni rutas absolutas. (Plan §17.5, AC-4.)
5. AC-5: la documentación y el changelog describen el comportamiento nuevo con los términos del contrato; `npm run format:check` y `npm test` salen 0 (incluidas `docs.test.ts`, `fix-reports.test.ts` y `genericity.test.ts`); si se ejecuta la batería, los casos negativos nuevos pasan. (Plan §17.5, AC-5.)
6. AC-6: `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build` y `npm pack --dry-run` salen 0 con evidencia literal, y `dist/` refleja el cambio tras el build. (Plan §17.5, AC-6.)
7. AC-7: la revisión no deja hallazgos Critical/High abiertos y la conformidad del arquitecto es favorable; el informe de cierre distingue lo verificado por tests de lo no verificado en vivo contra un servidor enlazado real. (Plan §17.5, AC-7.)

## 6. Test de regresión

Tests unitarios añadidos:

- `test/guard.test.ts` (5 bloques, 50 casos): `OPENQUERY_READS` (9 consultas) en dos `it.each` —aceptadas con `allowOpenQuery: true` y bloqueadas sin la opción—; `OPENQUERY_REJECTIONS` (24 consultas) con `PERMISSION_DENIED` específico y `hint`; 5 casos que mantienen rechazados otros constructos remotos o de escritura con `allowOpenQuery`; y 3 casos que mantienen `OPENQUERY` fuera de las sentencias de variables.
- `test/services.test.ts` (5 pruebas): `DataService.queryRun accepts a read-only OPENQUERY query`, `DataService.queryRun rejects a non-read OPENQUERY inner query`, `ExportService.exportToFile still rejects OPENQUERY SQL`, `ExportJobManager.start still rejects OPENQUERY SQL without creating a job` y `export_start handler still rejects OPENQUERY SQL`.
- `test/query-plan.test.ts` (2 pruebas): `accepts a read-only OPENQUERY query` y `rejects a non-read OPENQUERY inner query before creating a request`.

Antes del arreglo, la prueba de aceptación de `OPENQUERY` (`accepts a read-only OPENQUERY when allowOpenQuery is enabled` y sus variantes en `test/guard.test.ts`) falla con el guard anterior, que devuelve `isReadOnly: false`; la suite existente no tenía ningún caso con `OPENQUERY` (solo `OPENROWSET`), así que el defecto no estaba cubierto.

Total: 57 pruebas unitarias nuevas en 12 bloques (50 en `test/guard.test.ts`, 5 en `test/services.test.ts`, 2 en `test/query-plan.test.ts`). Batería: casos negativos N12–N14 en `scripts/mcp-battery.mjs` (`OPENQUERY` con consulta interna de escritura, `SELECT ... INTO` sobre `OPENQUERY` y `OPENROWSET` rechazado), sin caso positivo.

Medición del 2026-12-24 (tras el ciclo de revisión 1): `npm run typecheck` terminó en 0; `npm run format:check` terminó en 0 (`All matched files use Prettier code style!`); `npm test` terminó en 0 con 19/19 archivos y 218/218 pruebas; `npm run build` terminó en 0; `npm pack --dry-run` terminó en 0 (106 archivos con `dist/index.js`); `npm run qa:battery` con `MSSQL_QA_CONFIG=opencode.json` terminó en 0 (29 pass, 0 fail, 7 skipped, N12–N14 PASS).

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run format:check; npm test; npm run build; npm pack --dry-run
```

Recordatorio: tras `npm run build` hay que reiniciar o recomponer el cliente MCP; si no, las herramientas en vivo siguen sirviendo el `dist/` anterior y el rechazo persiste.

El 2026-12-28 se probó en vivo contra el servidor enlazado real del entorno reportado, con `@vadidlava/mssql-mcp@0.1.9` instalado desde npm y la configuración del cliente recargada: `query_run` con `SELECT 1 AS X FROM OPENQUERY(<servidor>, 'SELECT 1 AS x FROM DUAL')` devolvió 1 fila `x:1` en 709 ms.

## 8. Notas

- El guard es léxico, no un parser del dialecto del proveedor: es defensa en profundidad y el login de SQL Server sigue siendo el límite real. Una consulta de lectura remota puede invocar constructos con efectos laterales que el análisis no enumera.
- `OPENQUERY` exige literal en el segundo argumento: variables, concatenaciones y expresiones siguen rechazadas.
- `SET @x = (SELECT … OPENQUERY …)` e `INSERT INTO @x SELECT … OPENQUERY` siguen rechazados: el modo variables no admite `OPENQUERY`.
- `normalizeBatch` quita las líneas `GO` también dentro de un literal de cadena (`src/core/sql.ts:36-56`).
- `export_start` sigue estricto; `execute_sql` y `procedure_exec` no cambian.
- El alias del servidor enlazado solo existe en el entorno reportado: aquí se usa `REMOTE` como nombre de ejemplo y no se valida que el servidor exista ni que sea de solo lectura (eso es de SQL Server y del login).
- El informe original citaba líneas y nombres de herramientas de otro checkout; este reporte recoge solo lo medido en este repositorio.

## 9. Resultado

- **Archivos:** `src/core/guard.ts`, `src/features/data/service.ts`, `test/guard.test.ts`, `test/services.test.ts`, `test/query-plan.test.ts`, `scripts/mcp-battery.mjs`, `docs/guides/GUIA-PARA-AGENTES.md`, `docs/README.md`, `docs/architecture/README.md`, `CHANGELOG.md`, este reporte y `docs/fixes/README.md`.
- **Tests añadidos:** 57 pruebas unitarias nuevas en 12 bloques (50 en `test/guard.test.ts`, 5 en `test/services.test.ts` —incluidas las dos de cableado de `ExportJobManager.start` y `export_start`— y 2 en `test/query-plan.test.ts`); casos N12–N14 de la batería.
- **Evidencia literal del 2026-12-24** (Windows, PowerShell 7.7.1, Node v24.20.0): `npm run typecheck` 0; `npm run format:check` 0 (`All matched files use Prettier code style!`); `npm test` 0 con 19/19 archivos y 218/218 pruebas; `npm run build` 0; `npm pack --dry-run` 0 con 106 archivos y `dist/index.js`; `npm run qa:battery` con `MSSQL_QA_CONFIG=opencode.json` 0 con 29 pass, 0 fail, 0 blocked, 7 skipped y N12–N14 PASS; `distLastWrite` `2026-12-24T17:16:35.690Z`. Los casos P16–P22 quedan SKIPPED por variables de tabla y de procedimiento no definidas en el entorno de la batería.
- **Verificación en vivo (2026-12-28):** `@vadidlava/mssql-mcp@0.1.9` instalado desde npm y configuración del cliente recargada; `query_run` con `SELECT 1 AS X FROM OPENQUERY(<servidor>, 'SELECT 1 AS x FROM DUAL')` devolvió 1 fila `x:1` (709 ms) desde el servidor enlazado real del entorno reportado. Con la etiqueta `v0.1.9` publicada en `main`, el fix queda `cerrado` (ver §7).
