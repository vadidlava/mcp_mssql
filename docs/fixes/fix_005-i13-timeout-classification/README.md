# fix_005 · Issue I-13 — Con `timeoutMs` muy bajo, la llamada a veces devuelve `QUERY_ERROR` en vez de `TIMEOUT`

> **fix_005** · Issue original: I-13 · **Prioridad:** P3 (cosmético: la llamada responde rápido y
> no se cuelga; sólo cambia la etiqueta del error) · **Proyecto:** `<repo>`
> **Estado:** CERRADO · Reportado 2026-10-29 · Corregido 2026-10-29 · Verificado 2026-11-10 · Release v0.1.0
> **Verificación:** 2026-11-10, en vivo en los dos alias: 10/10 `TIMEOUT` con `timeoutMs:1` por
> alias, `procedure_exec` con timeout mínimo también `TIMEOUT`, y un error real (207) sigue siendo
> `QUERY_ERROR`; `npm test` 15/132 y `npm run qa:live` 18/18.
> **Reportado por:** sesión de QA de *FE Acreedores*, en la re-verificación del MCP tras los
> cambios del 2026-10-28 18:23 (ver [`HANDOFF-2026-10-28.md`](../../history/HANDOFF-2026-10-28.md) §15).

---

## 1. Resumen

Cuando el `requestTimeout` del driver vence **antes** que la fecha límite interna del colector,
el error de aborto se clasifica como `QUERY_ERROR` en lugar de `TIMEOUT`. Se manifiesta sólo con
`timeoutMs` absurdamente bajo (1-2 ms), es **intermitente** y no afecta la funcionalidad: la
llamada regresa en ~85 ms y nunca se cuelga.

Medición contra `mssql-certi`, 12 llamadas idénticas:

```json
{"tool":"query_run","arguments":{"sql":"SELECT 1 AS a","timeoutMs":1}}
```

```
{"TIMEOUT":6,"QUERY_ERROR":6}
```

Mensaje en los casos `QUERY_ERROR`:

```json
{"error":{"code":"QUERY_ERROR","message":"The request failed to run because the batch is aborted, this can be caused by abort signal sent from client, or another request is running in the same session, which makes the session busy."}}
```

Con valores realistas el código es correcto y estable:

| `timeoutMs` | Consulta | Resultado |
|---|---|---|
| 1 | `SELECT 1` | 6 `TIMEOUT` / 6 `QUERY_ERROR` |
| 100 | `CROSS JOIN` pesado | `TIMEOUT` 4/4 |
| 300 | `CROSS JOIN` pesado | `TIMEOUT` 4/4 |
| 1000 | `CROSS JOIN` pesado | OK 4/4 (termina antes) |

## 2. Reproducción exacta

```json
{"tool":"query_run","arguments":{"sql":"SELECT 1 AS a","timeoutMs":1}}
```

Repetir 10-15 veces: alterna entre `TIMEOUT` y `QUERY_ERROR`. Igual en `mssql`.

## 3. Causa

Hay dos relojes en juego:

1. **`requestTimeout` del driver** = `timeoutMs` (lo pasa `createRequest`, `src/core/stream.ts:77-86`).
   Al vencer, el driver aborta el lote y emite un error con código `EREQUEST` y el mensaje
   «batch is aborted».
2. **Fecha límite del colector** = `Math.max(timeoutMs + 3000, 5000)` (`src/core/stream.ts:234`),
   que pone `timedOut = true` y destruye el stream con `timeoutError`.

Como (1) siempre vence antes que (2), el error que llega al `catch` es el del driver, con
`timedOut === false`:

```ts
// src/core/stream.ts:290-295
} catch (error) {
    if (timedOut) {
        failure = timeoutError;
    } else if (!(truncated && isCancelError(error))) {
        failure = mapSqlError(error);   // ← EREQUEST "batch is aborted"
    }
}
```

`mapSqlError` (`src/core/errors.ts:63-...`) sólo traduce a `TIMEOUT` los códigos `ETIMEOUT` /
`ETIMEDOUT`; `EREQUEST` no tiene rama y cae al `QUERY_ERROR` genérico. De ahí que el resultado
dependa de qué evento gane la carrera: si el temporizador de la línea 238 llega a ejecutarse
antes de que el `catch` vea el error (posible con timeouts de 1-2 ms, donde todo ocurre en el
mismo tick), sale `TIMEOUT`; si no, `QUERY_ERROR`.

## 4. Corrección propuesta

**Opción A (recomendada): clasificar el aborto por timeout en `mapSqlError`.**

```ts
// src/core/errors.ts, antes de la rama genérica
if (code === "EREQUEST" && /batch is aborted|cancel/i.test(message)) {
    return new AppError("TIMEOUT", "The SQL request exceeded its timeout.", {
        hint: "Increase MSSQL_QUERY_TIMEOUT_MS or use export_start for long-running reads.",
        cause: error,
    });
}
```

Justificación: un `EREQUEST` con «batch is aborted» sólo lo produce una cancelación del cliente,
y en este servidor la única fuente de cancelación por tiempo es el `requestTimeout`. Ojo: **no**
mapear todo `EREQUEST` a `TIMEOUT` (también aparece en fallos de ejecución no temporales).

**Opción B: decidirlo en el colector.** En el `catch`, si el error es de aborto y
`!timedOut`, tratarlo como `timeoutError` cuando `options.timeoutMs` sea finito:

```ts
} else if (isAbortError(error)) {
    failure = timeoutError;   // el driver abortó por requestTimeout
}
```

**Opción C (complementaria):** no pasar `requestTimeout` al driver cuando `timeoutMs` es
irrisorio (<50 ms) y dejar que la fecha límite del colector haga el trabajo. Evita el doble
reloj, pero añade una condición arbitraria; menos clara que A.

## 5. Criterios de aceptación

1. `query_run {sql:"SELECT 1", timeoutMs:1}` → **siempre** `TIMEOUT` (20/20 intentos), nunca
   `QUERY_ERROR`.
2. La latencia se mantiene (< 1 s); no se introduce espera hasta la fecha límite.
3. `procedure_exec {timeoutMs:1}` sigue devolviendo `TIMEOUT`.
4. Un error real de SQL (p. ej. `sp_helptext` sobre tabla) sigue devolviendo `QUERY_ERROR` 15197
   y **no** se convierte en `TIMEOUT`.
5. `npm run typecheck` limpio, `npm run build` OK, `npm test` verde **con un test nuevo**.

## 6. Test de regresión sugerido

En `test/` con un request falso (sin SQL Server), siguiendo el patrón descrito en
[`fix_001`](../fix_001-i9-procedure-exec-hang/README.md) §7:

```ts
// Emite un error EREQUEST "batch is aborted" sin que venza la fecha límite interna.
const fake = Object.assign(new EventEmitter(), {
  toReadableStream: () => new PassThrough(),
  query: () => Promise.reject(Object.assign(new Error("The request failed to run because the batch is aborted"), { code: "EREQUEST" })),
  cancel: () => {},
  input: () => {},
});
await expect(collectRows(fake as never, "SELECT 1", undefined, { maxRows: 10, timeoutMs: 1 }))
  .rejects.toMatchObject({ code: "TIMEOUT" });
```

Y el caso contrario (control): `EREQUEST` con un mensaje que **no** sea de aborto debe seguir
saliendo como `QUERY_ERROR`.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Luego **volver a lanzar los servidores MCP** (reabrir OpenCode o tocar `opencode.json`) y repetir
la llamada 20 veces; debe salir `TIMEOUT` las 20.

## 8. Notas

- **Impacto en el flujo de *FE Acreedores*: nulo.** Nunca se usan timeouts de 1-2 ms; con los
  valores del perfil (`MSSQL_QUERY_TIMEOUT_MS` de decenas de segundos) la clasificación es
  correcta.
- Se documenta porque un `QUERY_ERROR` con «batch is aborted» despista al diagnosticar: parece
  un problema del servidor cuando es el cliente cancelando.

## 9. Resultado (2026-10-29)

Se aplicó la **opción A**, pero clasificando por **número de error** además del texto:

- `src/core/errors.ts`: `isAbortError()` reconoce `EREQUEST` con número **3980** (estable e
  independiente del idioma del servidor) o mensaje `/batch is aborted|operation cancel/i`.
  `mapSqlError()` lo traduce a `TIMEOUT` con el mismo `hint` que `ETIMEOUT`.
- `src/core/stream.ts`: cuando la lectura se truncó por límite de filas, el aborto se trata como
  cancelación benigna (no se convierte en `TIMEOUT`).
- Cubre también `procedure_exec` y `query_plan`, que pasan por `mapSqlError`.
- Tests: `test/stream.test.ts` (aborto 3980 → `TIMEOUT`; `EREQUEST` 207 → `QUERY_ERROR`;
  truncado + aborto → filas parciales sin error).
- Verificado en vivo con un cliente MCP nuevo sobre el `dist/` recompilado: 20/20 `TIMEOUT` con
  `query_run {timeoutMs:1}`; `procedure_exec {timeoutMs:1}` → `TIMEOUT`; un error real
  (`Invalid column name`, 207) sigue devolviendo `QUERY_ERROR`.
- `npm run typecheck`, `npm run build`, `npm test` (108) y `npm run test:integration` (7) limpios.
