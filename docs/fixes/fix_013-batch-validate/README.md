# fix_013 · No hay forma de compilar un lote sin ejecutarlo

> **fix_013** · Issue original: — · **Prioridad:** P3 (diagnóstico, sin riesgo de escritura) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado 2026-12-28 · Release v0.1.9
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo el 2026-12-28 sobre `@vadidlava/mssql-mcp@0.1.9`: `batch_validate` con `SELECT 1 AS x` devolvió `compiles:true` en los perfiles `full` y `readonly` (412 ms / 401 ms); el perfil `readonly` expone 27 herramientas (sin `execute_sql`) y `full` 28.
> **Reportado por:** reconciliación 0.1.9; origen en la línea privada `../mcp-mssql`, `fix_012`.

---

## 1. Resumen

El servidor no tenía ninguna operación que compilara un lote sin ejecutarlo. `query_plan` solo
acepta SQL de lectura y devuelve un plan, no un diagnóstico de compilación del script completo.
`SET NOEXEC ON` en el mismo lote no sirve: los separadores `GO` se eliminan, así que la instrucción
y el script viajan en el mismo batch y NOEXEC no protege lo que sigue.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `query_plan {sql:"INSERT INTO dbo.T VALUES (1)"}` | `PERMISSION_DENIED` | Un diagnóstico de compilación, sin ejecutar |
| `query_run {sql:"SET NOEXEC ON; DELETE FROM dbo.T"}` | `PERMISSION_DENIED` | Lo mismo, sin ejecutar |

## 2. Reproducción

```json
{ "tool": "query_plan", "arguments": { "sql": "INSERT INTO dbo.T (id) VALUES (1)" } }
```

## 3. Causa

No existía una herramienta de compilación. El guard léxico rechaza DML, DDL y `EXEC` en las rutas
de lectura, y `SET NOEXEC` se clasifica como sentencia `SET` no permitida; habilitarlo dentro del
mismo lote tampoco protegería al resto del batch.

## 4. Corrección

Nueva herramienta `batch_validate` (`src/features/data/validator.ts`, clase `BatchValidator`) y
registro `READ_ONLY` en `src/features/data/tools.ts:92-103` y `src/server.ts:51,60`:

- Adquiere un pool aislado (`acquireIsolated`), envía `SET NOEXEC ON`, envía el lote normalizado y
  envía `SET NOEXEC OFF` en `finally`; el pool se cierra siempre
  (`src/features/data/validator.ts:25-103`).
- Devuelve `compiles:true`, o `compiles:false` con
  `error: {number, line, severity, state, message}`. Un diagnóstico de SQL Server es un resultado;
  un fallo de transporte o de timeout sigue siendo un error mapeado (`CONNECTION_ERROR`, `TIMEOUT`).
- Rechaza `SET NOEXEC` y `SET PARSEONLY` dentro del lote, que desactivarían la protección.
- Sin `params`: el lote declara sus propias variables y no hay sustitución de parámetros.
- Disponible también en el perfil `readonly`, donde es más útil.
- `ErrorMapper.sqlErrorDetails` (`src/core/errors.ts:112-153`) expone `number`, `line`, `severity` y
  `state`, que antes se descartaban.
- El lote pasa por `SqlText.normalizeBatch`, de modo que los separadores `GO` se eliminan como en el
  resto de rutas.

Alternativas descartadas: conservar `GO` y ejecutar por lotes (rompe el lote único y el rollback en
todas las rutas), aceptar `SET NOEXEC ON` en `query_run` (el script podría desactivarlo y escribir)
o reutilizar `query_plan` (SHOWPLAN_XML compila, pero solo lectura y devuelve un plan, no el error).

## 5. Criterios de aceptación

1. Un lote con error de sintaxis devuelve `compiles:false` con número y línea, sin ejecutar.
2. Un lote válido con DML o DDL devuelve `compiles:true` y no deja rastro.
3. `batch_validate` aparece en el perfil `readonly`.
4. `SET NOEXEC` o `SET PARSEONLY` en el lote devuelven `VALIDATION_ERROR` antes de conectar.
5. Un fallo de transporte o un timeout no se presentan como diagnóstico de compilación.
6. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/validate.test.ts`: orden `NOEXEC ON` → script → `NOEXEC OFF` → cierre, diagnóstico
  estructurado, rechazo de los overrides, `GO` eliminado y transporte/timeout que no se confunden
  con compilación.
- `test/integration/validate.test.ts`: contra LocalDB desechable, un error de sintaxis devuelve 102
  con línea, DML y DDL no se aplican, y un `EXEC` que escribe compila sin ejecutarse.
- `test/tools.test.ts:23`: la herramienta está en el perfil `readonly` (recuento de herramientas
  `READ_ONLY_TOOLS`).
- `test/services.test.ts:646-692`: contrato de `ErrorMapper.sqlErrorDetails`.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

## 8. Notas

- No es un dry run: no detecta errores de runtime, objetos inexistentes (resolución diferida de
  nombres), SQL dinámico, permisos ni el cuerpo de un procedimiento. Un `compiles:true` no garantiza
  que el lote funcione.
- Origen: el fix privado `fix_012` de `../mcp-mssql`; en este registro ocupa `fix_013` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- No se corrigen aquí: lectura de `OPENQUERY`, conservación de `GO`, `maxAffectedRows:0` por llamada
  ni el nombre del parámetro `sql`.

## 9. Resultado

- Cambios importados: `src/core/errors.ts`, `src/core/guard.ts`, `src/features/data/validator.ts`
  (nuevo), `src/features/data/contracts.ts`, `src/features/data/tools.ts`, `src/server.ts`.
- Tests: `test/validate.test.ts` (nuevo), `test/integration/validate.test.ts` (nuevo),
  `test/tools.test.ts`, `test/services.test.ts`.
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_013`, `cerrado` con
  `Release v0.1.9`. Verificación en vivo el 2026-12-28 sobre `@vadidlava/mssql-mcp@0.1.9`:
  `batch_validate` con `SELECT 1 AS x` devolvió `compiles:true` en los perfiles `full` y
  `readonly` (412 ms / 401 ms); el perfil `readonly` expone 27 herramientas (sin `execute_sql`) y
  `full` 28.
