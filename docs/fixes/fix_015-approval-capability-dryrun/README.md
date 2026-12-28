# fix_015 · Cliente sin elicitación: causa explícita y exención de `dryRun`

> **fix_015** · Issue original: — · **Prioridad:** P2 (contrato ambiguo y `dryRun` bloqueado; sin pérdida de datos) · **Proyecto:** `<repo>`
> **Estado:** resuelto · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado — · Release —
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo no realizada.
> **Reportado por:** reconciliación 0.2.0; origen en la línea privada `../mcp-mssql`, `fix_014`.

---

## 1. Resumen

Un cliente que no declara `capabilities.elicitation.form` recibía un `PERMISSION_DENIED` genérico
(«rejected or not approved» o «could not be asked») que no distinguía entre capacidad ausente,
rechazo humano, cancelación y fallo del cliente. Además `dryRun:true` pedía una aprobación
imposible de dar, aunque la transacción siempre se revierte.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `DELETE` + `confirm:true`, cliente sin `elicitation.form` | `PERMISSION_DENIED` genérico | `PERMISSION_DENIED` que nombra la capacidad ausente, con hint de alternativas |
| Igual con `dryRun:true` | `PERMISSION_DENIED` | Ejecuta en transacción administrada y revierte: `executed:false`, `dryRun:true`, `rolledBack:true` |
| Igual con un procedimiento sin `EXEC` y `dryRun:true` | No pedía aprobación | Pide aprobación y falla cerrado sin capacidad |
| Lote con `SET NOCOUNT` | `VALIDATION_ERROR` | **Se mantiene** el rechazo; el hint explica el motivo y la única vía |

## 2. Reproducción

Precondición: el cliente no declara `capabilities.elicitation.form`. Alias `mssql`, base `mydb`,
conexión `readwrite`, perfil `full`.

```json
{ "tool": "execute_sql", "arguments": { "sql": "DELETE FROM dbo.example_table WHERE Id = 1", "confirm": true } }
```

Variante que pedía aprobación sin poder darla nunca:

```json
{ "tool": "execute_sql", "arguments": { "sql": "DELETE FROM dbo.example_table WHERE Id = 1", "confirm": true, "dryRun": true } }
```

## 3. Causa

- `src/mcp/approval.ts` llamaba a `elicitInput` sin comprobar la capacidad declarada. El SDK rechaza
  una elicitación de formulario sin `elicitation.form`, así que el fallo llegaba como excepción de
  transporte y el `catch` lo mapeaba a un mensaje genérico.
- El mismo archivo mapeaba todo resultado distinto de `accept` + `approve:true` a un único mensaje,
  de modo que una cancelación y un rechazo humano eran indistinguibles, y ninguno nombraba la
  capacidad ausente.
- `src/features/write/tools.ts` decidía pedir aprobación según `confirm === true` sin mirar
  `dryRun`, aunque la ruta de `dryRun` fuerza transacción administrada y siempre revierte.
- `src/features/write/contracts.ts` dejaba ambiguo qué garantía cubre `confirm`, lo que invitaba a
  creerlo un sustituto de la aprobación.

## 4. Corrección

- **Pre-chequeo de capacidad** (`src/mcp/approval.ts:19-27`): antes de enviar nada se lee
  `getClientCapabilities()?.elicitation?.form`; si falta, se lanza `PERMISSION_DENIED` nombrando la
  capacidad ausente y con alternativas en el hint.
- **Cuatro mensajes distintos** en `src/mcp/approval.ts`: capacidad ausente (`:19-27`), fallo del
  cliente al responder (`:45-54`, que conserva la causa), cancelación (`:56-64`) y rechazo del
  usuario (`:66-74`). Sin código de error nuevo: todos siguen siendo `PERMISSION_DENIED`.
- **Exención de `dryRun` acotada** (`src/features/write/tools.ts:45-57`): la aprobación no se pide
  para un `dryRun` destructivo sólo si todas las sentencias son visibles (`uninspectable` falso);
  una llamada a procedimiento sin `EXEC` tiene un cuerpo que el guard no inspecciona y puede
  terminar la transacción, así que sigue pidiendo aprobación. La clasificación es por segmento
  `GO` (`classifyScript`, `src/features/write/service.ts:44-78`, usado en
  `src/features/write/tools.ts:35-37`), de modo que un segmento posterior no esconde su `other`.
- **Hint de `SET NOCOUNT`** (`src/features/write/service.ts:219-227`): el rechazo no cambia; el hint
  dice por qué se prohíbe y que `transaction:false`, con el opt-in de la conexión, es la única vía.
- **Contrato visible** (`src/features/write/contracts.ts:12-23`): `confirm` declara que no sustituye
  la aprobación humana y `dryRun` declara que no elicita porque la transacción se revierte, salvo
  que el lote llame a un procedimiento sin `EXEC` o ejecute un `EXEC` dinámico.
- El operador puede desactivar la aprobación con `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false`
  (`src/core/config.ts:276-280`, `src/features/write/tools.ts:58-86`): la respuesta lleva
  `destructiveApproval:"disabled"`, se registra un aviso y `confirm:true` sigue siendo obligatorio.

Alternativas descartadas: usar `confirm:true` como respaldo de la aprobación (dejaría al agente
autorizarse a sí mismo), un `allowUnattendedDml` por conexión (abre una vía que el usuario rechazó)
o eliminar `SET NOCOUNT` automáticamente del lote (cambiaría el script en silencio).

## 5. Criterios de aceptación

1. Lote destructivo visible + `confirm:true` + `dryRun:true` con un cliente sin `elicitation.form`:
   responde `executed:false`, `dryRun:true`, `rolledBack:true`; no pide elicitación y no hay commit.
2. El mismo lote sin `dryRun`: `PERMISSION_DENIED` con el mensaje de capacidad ausente y hint con
   alternativas; no se envía elicitación y no se adquiere conexión.
3. Cliente con capacidad y `action:"decline"`: `PERMISSION_DENIED` con el mensaje de rechazo del
   usuario, distinto del de capacidad ausente.
4. Cliente con capacidad y `action:"accept", approve:true`: ejecuta y hace commit.
5. `UPDATE` no destructivo + `confirm:true`, con y sin `dryRun`: no elicita y ejecuta.
6. DML sin `confirm`: `confirmationRequired:true`, sin elicitación y sin ejecutar.
7. Un lote o segmento destructivo con `dryRun` que llama a un procedimiento sin `EXEC` sigue pidiendo
   aprobación y falla cerrado sin capacidad.
8. `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/approval.test.ts`: «rejects before asking when the client does not declare form
  elicitation», «names a rejection by the user», «names a cancelled request, which is not a
  rejection», «resolves when the human accepts» y el caso adaptado que conserva la causa del fallo.
- `test/write.test.ts`: rechazo de sentencia destructiva sin capacidad declarada, ausencia de
  elicitación en `dryRun` destructivo o `UPDATE` no destructivo, aprobación obligatoria cuando un
  `dryRun` llama a un procedimiento en el mismo lote o en un segmento posterior, y la puerta con
  `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false`.

La suite anterior simulaba `decline` y una petición que lanza, pero nunca la capacidad ausente: el
pre-chequeo no existía y el mensaje genérico era el único esperado. Tampoco ejercitaba la puerta del
tool con `dryRun` sobre una sentencia destructiva.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run format:check; npm run typecheck; npm test; npm run build
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

Verificación en vivo: no realizada; el caso exige un cliente sin elicitación contra una base con
escritura.

## 8. Notas

- Limitación de cliente: el DML destructivo persistente sigue necesitando un cliente que soporte
  elicitación o una ejecución manual. El servidor no puede ceder esa garantía.
- `SET NOCOUNT` se mantiene rechazado porque oculta los recuentos de filas afectadas y el techo
  dejaría de poder medirse.
- Origen: el fix privado `fix_014` de `../mcp-mssql`; en este registro ocupa `fix_015` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- Pendientes de su propio fix (documentados en el origen privado): la identidad de transacción al
  declarar `rolledBack` y la aprobación del `EXEC` dinámico con `transaction:false`, registrados
  aquí como `fix_016` y `fix_017`.

## 9. Resultado

- Cambios importados: `src/mcp/approval.ts`, `src/features/write/tools.ts`,
  `src/features/write/contracts.ts`, `src/features/write/service.ts` (hint de `SET NOCOUNT`),
  `src/core/config.ts` y `src/features/write/tools.ts` (aprobación desactivable).
- Tests: `test/approval.test.ts`, `test/write.test.ts`.
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_015`, `resuelto` y sin
  release. Verificación en vivo pendiente por exceder el alcance de esta reconciliación.
