# fix_017 · `EXEC` dinámico con `transaction:false` pasaba sin aprobación humana

> **fix_017** · Issue original: — · **Prioridad:** P2 (hueco de autorización detrás del opt-in `transaction:false`; sin pérdida de datos por sí mismo) · **Proyecto:** `<repo>`
> **Estado:** resuelto · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado — · Release —
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo no realizada.
> **Reportado por:** reconciliación 0.2.0; origen en la línea privada `../mcp-mssql`, `fix_016`.

---

## 1. Resumen

La puerta de aprobación destructiva de `execute_sql` solo miraba tokens destructivos visibles. Un
`EXEC` dinámico — `EXEC(<expresión>)` o `EXEC @variable` — con el cuerpo ofuscado
(`EXEC('DE' + 'LETE …')`) no encendía ninguna rama de la puerta y, con `transaction:false` + el
opt-in de la conexión + `confirm:true`, se enviaba al servidor sin aprobación humana: es la única
vía donde un `EXEC` llega a ejecutarse, y ahí no hay rollback ni techo de filas que lo frene.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `EXEC('DE' + 'LETE FROM dbo.T')` + `transaction:false` + opt-in + `confirm:true` | Sin elicitación; el lote se envía | Pide aprobación; sin ella, nada ejecuta |
| `EXEC @var` + `transaction:false` + `confirm:true` | Sin elicitación | Pide aprobación (el cuerpo que la variable contiene es ilegible) |
| `EXEC dbo.usp_example` + `transaction:false` + `confirm:true` | Sin aprobación | **Se mantiene**: el destino es visible, solo el cuerpo es opaco |

## 2. Reproducción

Precondición: conexión con `<ALIAS>_ALLOW_UNMANAGED_BATCH=true`, perfil `full`, `confirm:true`,
cliente con `elicitation.form`.

```json
{ "tool": "execute_sql", "arguments": { "sql": "EXEC('DE' + 'LETE FROM dbo.T')", "confirm": true, "transaction": false } }
```

Observado antes del fix: la llamada ejecutaba el lote dinámico sin pedir elicitación. El opt-in es
necesario porque sin él el `EXEC` dinámico no alcanza el servidor por otra vía (dentro de la
transacción MCP el `EXEC` se rechaza de raíz).

## 3. Causa

- `src/features/write/tools.ts` construía `destructiveExec` con los tokens `DELETE|TRUNCATE|DROP|REMOVE`
  sobre el texto crudo, y la condición de la puerta solo los miraba junto a `confirm` y la regla de
  `dryRun`.
- Un `EXEC('DE' + 'LETE …')` no contiene ningún token destructivo contiguo: ni borrado físico ni
  `destructiveExec`, y por tanto ninguna aprobación. Con `transaction:false` el lote corre sin
  transacción MCP ni techo, así que nada más lo contenía.
- La doctrina del guard ya trataba lo opaco como escritor de filas fail-closed, pero esa marca
  (`kind:"other"`) solo llegaba a la puerta en la ruta de `dryRun`.

## 4. Corrección

- **Bandera léxica `hasDynamicExec`** (`src/core/guard.ts:32`, `src/core/guard.ts:199,289-297`):
  `hasDynamicExecForm` escanea el texto sanitizado —donde comentarios, literales e identificadores
  entre corchetes ya se eliminaron— y dispara con `EXEC`/`EXECUTE` junto a `(`, `@`, `__IDENT__`
  (variable delimitada `EXEC [@variable]`) o un destino nunca llamable de
  `NEVER_CALLABLE_PROCEDURES` (`src/core/guard.ts:86-102`, por ejemplo `sp_executesql`, `xp_*`).
  Dispara por la forma, nunca por el contenido del string: la forma basta porque el lote que
  ejecutará es ilegible. No toca `destructive`, `canModifyRows` ni el techo de filas.
- **Puerta** (`src/features/write/tools.ts:54-59`): `hasDynamicExec` entra en la condición de
  aprobación junto a `hasPhysicalDelete` y `destructiveExec`, con `confirm:true` y la regla de
  `dryRun` de `fix_015` intactas. `classifySegments` (`src/features/write/tools.ts:124-157`) une la
  bandera por segmento `GO`, de modo que un dinámico posterior no se esconde tras un segmento visible.
- **Prefijo de aprobación** (`src/features/write/tools.ts:114-115`): cuando no hay token destructivo
  visible, el mensaje que ve el aprobador es `[destructive: dynamic EXEC]`, porque el cuerpo es
  invisible.
- **Contratos alineados** (`src/features/write/contracts.ts:16-22`; descripción de la herramienta
  en `src/features/write/tools.ts:29`): `confirm` y `dryRun` declaran que un `EXEC` dinámico pide
  aprobación.
- **Aprobación desactivable** (`src/features/write/tools.ts:60-90`): con
  `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` el lote ejecuta sin elicitación y la respuesta lleva
  `destructiveApproval:"disabled"`; `confirm:true` sigue siendo obligatorio.
- Decisiones fail-closed asumidas: `EXECUTE @var` cuenta como dinámico; `EXEC dbo.usp_example (@p = 1)`
  y un nombre literal entre corchetes (`EXEC [dbo].[usp_example]`, indistinguible de una variable
  delimitada tras `sanitize`) también disparan la bandera, falso positivo aceptado.

Alternativas descartadas: un parser que lea la expresión del `EXEC` (contradice la doctrina léxica
del guard), rechazar el `EXEC` dinámico por completo con `transaction:false` (perdería el caso
legítimo que el opt-in existe para permitir) o exigir un token destructivo dentro del string (la
ofuscación `'DE' + 'LETE'` lo evade por definición).

## 5. Criterios de aceptación

1. `EXEC('DE' + 'LETE …')` + `transaction:false` + opt-in + `confirm:true`: pide aprobación; un
   cliente que no puede elicitar recibe `PERMISSION_DENIED` y no se ejecuta nada.
2. Con `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false`: ejecuta sin elicitación, la respuesta lleva
   `destructiveApproval:"disabled"` y el log registra el aviso.
3. `EXEC dbo.usp_example` (literal, sin `(` ni variable) + `transaction:false` + `confirm:true`:
   **sin** aprobación (contrato previo intacto).
4. `EXEC [@sql]` y un destino nunca llamable (`EXEC sp_executesql @s`) piden aprobación; su causa
   es `[destructive: dynamic EXEC]` cuando no hay token destructivo visible.
5. `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/guard.test.ts:228-260`: «marks a dynamic EXEC whose body the guard cannot read» cubre
  `EXEC(`, `EXEC (`, `EXECUTE(`, `EXEC @var`, `EXECUTE @procvar` y un script con el dinámico tras
  `GO`; el caso de control no marca un procedimiento literal ni una lectura, y no dispara con
  `EXEC(@x)` dentro de un string, un comentario o un identificador entre corchetes.
- `test/write.test.ts:944-1138,1181-1213`: aprobación para un `EXEC` dinámico con token destructivo
  o con el cuerpo ofuscado, fallo cerrado sin capacidad, causa `[destructive: dynamic EXEC]` con
  `EXEC @sql` y `EXEC [@sql]`, control sin elicitación para un procedimiento literal y ejecución con
  la marca cuando el operador desactivó la aprobación.
- La suite anterior no lo cubría porque ninguna prueba hacía pasar un `EXEC` dinámico por la puerta
  con `transaction:false`: la bandera no existía y `destructiveExec` solo miraba tokens visibles.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run format:check; npm run typecheck; npm test; npm run build
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

Verificación en vivo: no realizada; los casos exigen una conexión `readwrite` y un cliente con
elicitación.

## 8. Notas

- Fricción aceptada: el SQL dinámico legítimo ahora pide aprobación cada vez. Mitigación del
  operador: `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` (marca `destructiveApproval:"disabled"` y
  exige `confirm:true`; no cambia `dryRun`, el techo ni el rechazo de `EXEC` en la transacción MCP).
- En este base se conserva la allowlist de `procedure_exec` de la línea pública; el `EXEC` dinámico
  se aprueba en `execute_sql` con `transaction:false`, no abre `procedure_exec`.
- Origen: el fix privado `fix_016` de `../mcp-mssql`; en este registro ocupa `fix_017` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- Sigue abierto el preludio `DECLARE`/`BEGIN TRY` en `dryRun` destructivo, documentado en `fix_015`
  §8.

## 9. Resultado

- Cambios importados: `src/core/guard.ts` (`hasDynamicExec`), `src/features/write/tools.ts` (puerta
  y prefijo), `src/features/write/contracts.ts` (descripciones de `confirm` y `dryRun`).
- Tests: `test/guard.test.ts` (casos de `EXEC` dinámico), `test/write.test.ts` (casos sobre la
  puerta del `EXEC` dinámico y el camino desactivable).
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_017`, `resuelto` y sin
  release. Verificación en vivo pendiente por exceder el alcance de esta reconciliación.
