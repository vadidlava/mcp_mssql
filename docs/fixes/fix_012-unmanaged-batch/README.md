# fix_012 · `execute_sql` no puede ejecutar lotes con su propia transacción

> **fix_012** · Issue original: — · **Prioridad:** P2 (bloquea ejecutar `EXEC` y lotes con `BEGIN TRAN`) · **Proyecto:** `<repo>`
> **Estado:** resuelto · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado — · Release —
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo no realizada.
> **Reportado por:** reconciliación 0.2.0; origen en la línea privada `../mcp-mssql`, `fix_011`.

---

## 1. Resumen

Con el techo de filas por defecto mayor que cero, `execute_sql` envuelve todo lote con DML o `EXEC`
en una transacción administrada. Cualquier `EXEC` termina rechazado y el `hint` recomendaba
`maxAffectedRows:0`, que el propio servidor rechaza. No existía ninguna combinación para ejecutar
un lote con `EXEC`, `BEGIN TRAN`/`COMMIT` o `SET NOCOUNT`.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `execute_sql {sql:"EXEC dbo.usp_example", confirm:true}` | `VALIDATION_ERROR`: `EXEC cannot run inside an MCP-managed transaction.` | Ejecutar con `transaction:false` y el opt-in de la conexión |
| `execute_sql {sql:"EXEC dbo.usp_example", confirm:true, maxAffectedRows:0}` | `VALIDATION_ERROR` por techo activo | El hint anterior debe nombrar la variable de la conexión |
| `execute_sql {sql:"BEGIN TRAN; ...; COMMIT;", confirm:true}` | Conflicto con la transacción administrada | Modo no administrado explícito |

## 2. Reproducción

```json
{ "tool": "execute_sql", "arguments": { "sql": "EXEC dbo.usp_example", "confirm": true } }
```

Con una conexión `readwrite`, perfil `full` y `MSSQL_MCP_MAX_AFFECTED_ROWS` sin definir (1000).

## 3. Causa

- `src/features/write/service.ts`: `needsTransaction` era verdadero para cualquier lote con
  modificación de datos o `hasExec` mientras el techo fuera mayor que cero.
- `src/core/limits.ts`: `affectedRows(0, 1000)` lanza `VALIDATION_ERROR`, así que el valor propuesto
  por el hint no habilitaba el modo sin transacción.
- El hint nombraba una combinación imposible y el cliente no tenía salida.

## 4. Corrección

`transaction:false` pasa a ser un modo real y explícito, adaptado al modelo de la base pública con
opt-in por conexión:

- `ConnectionSpec.allowUnmanagedBatch` (`src/core/config.ts:40,612-616`), leído de
  `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH` y de `MSSQL_ALLOW_UNMANAGED_BATCH` para el bloque
  simple. Apagado por defecto y sin herencia entre el bloque simple y los alias.
- Sólo se exige cuando el lote escribe (`src/features/write/service.ts:155-168`); un lote de lectura
  puede usar `transaction:false` sin la bandera. Con la bandera activa el lote se envía sin
  transacción administrada: `EXEC`, `COMMIT`, `ROLLBACK`, `SAVE TRAN` y `SET NOCOUNT` dejan de
  rechazarse.
- Fuera de ese modo, `COMMIT`, `ROLLBACK` y `SAVE TRAN` se rechazan siempre
  (`src/features/write/service.ts:170-181`).
- Sigue exigiendo perfil `full`, `access=readwrite`, `confirm:true` y la elicitación de siempre.
- Sin transacción no hay rollback: `Limits.unmanagedAffectedRows` (`src/core/limits.ts:67-76`) acepta
  omitido o `0` y rechaza un valor positivo; la respuesta declara `maxAffectedRows:null`.
- `dryRun:true` con `transaction:false` se rechaza por contradictorio
  (`src/features/write/service.ts:126-134`).
- Los hints que proponían `maxAffectedRows:0` nombran ahora la variable de la conexión
  (`WriteService.allowUnmanagedVariable`, `src/features/write/service.ts:834-838`).

Alternativas descartadas: interpretar `maxAffectedRows:0` como «sin transacción» (rompe el
invariante del techo), una bandera global (habilita todas las conexiones a la vez) o una herramienta
nueva (duplica la superficie de escritura).

## 5. Criterios de aceptación

1. `{sql:"EXEC dbo.usp_example", confirm:true, transaction:false}` ejecuta con la bandera activa y
   responde `transaction:false`.
2. El mismo input sin bandera responde `PERMISSION_DENIED` y nombra la variable.
3. Un lote con `BEGIN TRAN`/`COMMIT` se ejecuta en modo no administrado y se rechaza fuera de él.
4. Sin `transaction:false`, el comportamiento es idéntico al anterior.
5. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/config.test.ts:147-184`: opt-in por defecto apagado, activación por alias y ausencia de
  herencia desde el bloque simple.
- `test/write.test.ts`: rechazo sin bandera, ejecución con bandera, techo positivo rechazado,
  `dryRun` contradictorio, lote de lectura sin bandera, control de transacción fuera de modo
  administrado y hint que nombra la variable y no `maxAffectedRows:0`.
- `test/services.test.ts:545-564`: cableado del servicio con `transaction:false`.
- `test/integration/unmanaged-batch.test.ts`: lote real contra LocalDB desechable; confirma que el
  cambio persiste y que un procedimiento que commitea no se rechaza.

Antes de la corrección la ruta con bandera no existía y el hint apuntaba a un valor imposible.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

## 8. Notas

- El modo no es un sandbox: el cuerpo de un `EXEC` o de un procedimiento no se inspecciona y no hay
  rollback. La bandera es por conexión, apagada por defecto, y debe reservarse para bases
  desechables o de desarrollo con un login de mínimo privilegio.
- Origen: el fix privado `fix_011` de `../mcp-mssql`; en este registro ocupa `fix_012` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- No se corrigen aquí: lectura de `OPENQUERY`, conservación de `GO`, subida del timeout por llamada
  ni el nombre del parámetro `sql`.

## 9. Resultado

- Cambios importados: `src/core/config.ts`, `src/core/limits.ts`, `src/features/write/service.ts`,
  `src/features/write/contracts.ts`, `src/features/write/tools.ts`.
- Tests: `test/config.test.ts`, `test/write.test.ts`, `test/services.test.ts`,
  `test/integration/unmanaged-batch.test.ts`.
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_012`, `resuelto` y sin
  release. Verificación en vivo pendiente por exceder el alcance de esta reconciliación.
