# fix_016 · `rolledBack:true` declarado sin comprobar la identidad de la transacción

> **fix_016** · Issue original: — · **Prioridad:** P1 (promesa de rollback falsa: la respuesta puede declarar deshecho un cambio que persistió) · **Proyecto:** `<repo>`
> **Estado:** resuelto · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado — · Release —
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo no realizada.
> **Reportado por:** reconciliación 0.1.9; origen en la línea privada `../mcp-mssql`, `fix_015`.

---

## 1. Resumen

En `execute_sql` con transacción administrada, la respuesta declaraba `rolledBack:true` para
cualquier `dryRun` por bandera, sin comprobar que la transacción MCP seguía siendo la misma al
terminar el lote. Un lote cuyo cuerpo cambia o termina la transacción (por ejemplo una llamada a
procedimiento sin `EXEC` que hace `COMMIT`) podía persistir cambios mientras la respuesta afirmaba
lo contrario, y el `catch` podía intentar un rollback contra una transacción que la llamada ya no
poseía.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `dryRun:true` cuyo lote cambia o termina la transacción MCP | `rolledBack:true` (y el `catch` desharía una transacción ajena si algo fallaba después) | `QUERY_ERROR` «The batch changed or ended the MCP-managed transaction…», sin `rolledBack:true`, sin rollback ajeno |
| Camino del techo con la transacción cambiada | rollback y `limitExceeded` decididos sobre una transacción que ya no es la de la llamada | el mismo error de transacción, antes de cualquier decisión de rollback |
| `dryRun:true` normal | `rolledBack:true` | **Se mantiene** (sin regresión) |

## 2. Reproducción

Precondición: conexión `readwrite`, perfil `full`, cliente con `elicitation.form`, y
`dbo.usp_example` con un `COMMIT` en su cuerpo (una llamada escrita sin `EXEC`, cuyo cuerpo el
guard no inspecciona; con `dryRun` pide aprobación y, aprobada, ejecuta).

```json
{ "tool": "execute_sql", "arguments": { "sql": "dbo.usp_example", "confirm": true, "dryRun": true } }
```

Observado antes del fix: `executed:false, dryRun:true, rolledBack:true`, aunque el procedimiento
hubiera cerrado la transacción MCP y persistido sus cambios.

## 3. Causa

- `src/features/write/service.ts` devolvía `rolledBack: input.dryRun === true`: la promesa se
  declaraba por bandera, sin leer el estado de la transacción en ningún momento.
- El `catch` decidía el rollback solo por `begun`/`beginAttempted`, que no dejan de ser ciertos
  aunque el cuerpo haya hecho `COMMIT` y abierto otra transacción; un error posterior desharía una
  transacción ajena.
- El patrón correcto ya existía en `procedure_exec`: estado de transacción antes y después, más
  `TransactionRunner.changed`, que compara `transactionId`, `tranCount` y `xactState`, y exige
  además `xactState === 1`.

## 4. Corrección

- **`TransactionRunner.readState`** (`src/core/transactions.ts:42-85`): lee `@@TRANCOUNT`,
  `XACT_STATE()` y `CURRENT_TRANSACTION_ID()` sobre la transacción, con cancelación de la petición
  ante timeout (una sonda colgada haría fallar el rollback posterior con `EREQINPROG`).
- **`TransactionRunner.changed`** (`src/core/transactions.ts:24-34`): compara identidad y estado
  final; cualquier diferencia o `xactState !== 1` invalida la transacción administrada.
- **Camino administrado de un lote** (`src/features/write/service.ts:330-413`): estado inicial tras
  `begin` (`:341-345`) y estado final tras el lote (`:356-372`); si se detecta otra identidad, se
  marca `begun = false` y `beginAttempted = false` (para que el `catch` no deshaga una transacción
  ajena) y se lanza `QUERY_ERROR` «The batch changed or ended the MCP-managed transaction; its
  changes cannot be guaranteed to have been rolled back.» con hint de mínimo privilegio
  (`:378-384`). El chequeo corre antes de la decisión del techo (`:387`) y del rollback de `dryRun`
  (`:404`): ninguna promesa de rollback se evalúa sobre una transacción cambiada.
- **`procedure_exec`** usa el mismo helper compartido para sus promesas de rollback.

En esta base reconciliada los segmentos `GO` se clasifican y se envían por separado dentro de la
misma transacción administrada; la comparación de identidad cubre cada segmento de ese lote
administrado.

Alternativas descartadas: comparar solo `@@TRANCOUNT` (un `COMMIT` seguido de `BEGIN TRAN` vuelve
al mismo recuento con otra transacción; `CURRENT_TRANSACTION_ID()` es lo que distingue), declarar
`rolledBack:false` y continuar (ocultaría que los cambios pueden haber persistido; fail-closed es
rechazar con el error explícito) o mantener una función privada duplicada en `procedure.ts`.

## 5. Criterios de aceptación

1. `dryRun` normal: `rolledBack:true` se mantiene, con dos lecturas de identidad y una sola
   transacción (sin regresión).
2. `dryRun` cuyo lote termina la transacción MCP: `QUERY_ERROR` con el mensaje de transacción
   cambiada, respuesta sin `rolledBack:true`, y el `catch` sin rollback contra una transacción ajena.
3. Camino del techo con transacción cambiada: el error de transacción se lanza antes de
   `limitExceeded` y no se ejecuta ningún rollback sobre la transacción abierta por el lote.
4. Lectura de identidad fallida se reporta como `QUERY_ERROR`, no como éxito del lote.
5. `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/write.test.ts` (`TransactionRunner transaction identity`, líneas 551-709): «detects a
  changed or ended managed transaction», «reads the transaction identity from the server», «still
  claims the dryRun rollback when the transaction stayed the same», «refuses a dryRun whose batch
  ended the managed transaction», «reports a replaced managed transaction before committing» y
  «reports a failed transaction identity read as a QUERY_ERROR».
- La suite anterior no lo cubría porque el harness ni siquiera modelaba el estado de la transacción:
  la forma de la respuesta se asertaba por bandera y ningún test hacía que la identidad final fuera
  distinta de la inicial.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run format:check; npm run typecheck; npm test; npm run build
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

Verificación en vivo: no realizada; el caso exige una conexión `readwrite` y un procedimiento cuyo
cuerpo cambie la transacción.

## 8. Notas

- Límite conocido: `readState` añade un ida y vuelta por lote. Latencia aceptada; precedente:
  `procedure_exec` ya la pagaba.
- `procedure_exec` mantiene su contrato; comparte el helper de estado de transacción.
- Origen: el fix privado `fix_015` de `../mcp-mssql`; en este registro ocupa `fix_016` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- Sigue abierto el preludio `DECLARE`/`SET`/`PRINT`/`BEGIN TRY` en `dryRun` destructivo que pide
  aprobación porque la puerta no clasifica con `allowVariables` (documentado en `fix_015` §8).

## 9. Resultado

- Cambios importados: `src/core/transactions.ts` (`readState`, `changed`),
  `src/features/write/service.ts` (camino administrado), `src/features/data/procedure.ts`
  (unificación al helper).
- Tests: `test/write.test.ts` (6 casos de identidad de transacción).
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_016`, `resuelto` y sin
  release. Verificación en vivo pendiente por exceder el alcance de esta reconciliación.
