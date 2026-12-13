# fix_001 · Issue I-9 — `procedure_exec` se cuelga cuando el procedimiento devuelve un error

> **fix_001** · Issue original: I-9 · **Prioridad:** P2 (no corrompe datos; bloquea al agente
> hasta el timeout del cliente) · **Proyecto:** `<repo>`
> **Estado:** CERRADO · Reportado 2026-10-28 · Corregido 2026-10-28 · Verificado 2026-10-29 · Release v0.1.0
> **Verificación:** 2026-10-29, sobre el `dist/` recompilado y con un cliente MCP nuevo por `stdio`
> contra `mssql` y `mssql-certi` (`npm test` 108 y `npm run test:integration` 7 limpios ese día).
> No se ha vuelto a ejecutar en vivo desde entonces.
> **Reportado por:** sesión de QA de *FE Acreedores*. Corrección y tests de regresión:
> [`HANDOFF-2026-10-28.md`](../../history/HANDOFF-2026-10-28.md) §12-§13.

---

## 1. Resumen

`procedure_exec` **nunca responde** cuando el procedimiento invocado termina con un error de
SQL en lugar de devolver filas. No devuelve el error: la llamada queda pendiente hasta que
la corta el cliente (**300 s**, el `timeout` de `opencode.json`). El `timeoutMs` que recibe la
herramienta **no se respeta**.

Reproducido con `sp_helptext` (está en el allowlist) sobre un objeto que no tiene texto:

| Llamada | Resultado |
|---|---|
| `sp_helptext @objname='dbo.spSel_catParametro'` | **OK en 866 ms**, filas + `rolledBack: true` |
| `sp_helptext @objname='dbo.NoExisteXYZ'` | **sin respuesta** (cortada a los 12 s) |
| `sp_helptext @objname='dbo.Area'` (tabla) | **sin respuesta**; por OpenCode, `Request timed out` a los **300 019 ms** |

Cualquier procedimiento del allowlist que falle de esta forma deja el servidor MCP con una
llamada viva y al agente esperando. No hay daño en la base: el `activity_snapshot` posterior
muestra **0 transacciones abiertas** y la sesión de SQL ya cerrada. El problema es del proceso
Node, no del servidor.

## 2. Workaround (usar mientras no se corrija)

- Para definiciones, usar **`object_definition`**, no `sp_helptext`. Falla rápido y con mensaje
  claro:
  - `object_definition {schema:"dbo", name:"spSel_catParametro"}` → 301 caracteres.
  - `object_definition {schema:"dbo", name:"Area"}` → `NOT_FOUND` "No definition is available".
  - `object_definition {schema:"dbo", name:"NoExisteXYZ"}` → `NOT_FOUND` "Object was not found".
- No invocar `sp_helptext` sobre tablas ni sobre nombres que puedan no existir.
- Si una llamada se cuelga, el cliente la corta a los 300 s; **no** hay que reintentar en bucle.

## 3. Reproducción exacta

Contra `mssql-certi` (`SCD2010177`/`VisorFE`, perfil `readonly`):

```json
{"tool":"procedure_exec","arguments":{"procedure":"sp_helptext","params":{"objname":"dbo.Area"},"maxRows":2}}
```

**Observado:** ninguna respuesta. Con el cliente de OpenCode:

```
Area: ERROR a los 300019 ms -> MCP tool "procedure_exec" on server "mssql-certi" failed: Request timed out
```

**Esperado:** un error (`NOT_FOUND` o `QUERY_ERROR`) en menos de un segundo, como hace
`object_definition`.

Reproducción sin OpenCode (12 s de corte del cliente, `timeoutMs: 5000` en la llamada):

```
== sp_helptext dbo.spSel_catParametro (control OK) (866 ms) ==
   {"columns":["Text"],"rows":[...],"rolledBack":true,...}
== sp_helptext dbo.NoExisteXYZ (objeto inexistente) (12002 ms) ==
   SIN RESPUESTA (corte del cliente a los 12000 ms)
== sp_helptext dbo.Area (tabla) (12011 ms) ==
   SIN RESPUESTA (corte del cliente a los 12000 ms)
```

## 4. Causa

`src/core/stream.ts`, `collectRows()` (líneas 87-231). Hay un **bloqueo mutuo** entre el
listener de error y el bucle de lectura:

```ts
// 142-153
request.on("done",  () => { if (!done) { done = true; resolveDone?.(); } });
request.on("error", () => { if (!done) { done = true; resolveDone?.(); } });

// 155-162
const readable = request.toReadableStream({ highWaterMark: 64 });
const queryPromise = request.query(sqlText);
queryPromise.catch((error) => { readable.destroy(...); });

for await (const rawRow of readable) { ... }   // ← sólo sale si el stream termina o falla

// 205-215
} finally {
  ...
  await Promise.race([donePromise, delay(5000)]);   // ← nunca se alcanza
}
```

1. El request emite `error` (o sólo `errorMessage`, según el caso) pero **el stream legible no
   se cierra ni se destruye**.
2. El handler de `error` resuelve `donePromise`, pero esa promesa se espera **después** del
   `for await`, en el `finally`. Como el bucle no termina, el `finally` nunca corre: resolverla
   no sirve de nada.
3. `queryPromise.catch` (línea 157) destruiría el stream, pero en estos casos la promesa del
   driver **no se rechaza**: el servidor cierra la sesión y el cliente Node queda con un stream
   abierto.
4. `requestTimeout` (`createRequest`, línea 94) tampoco dispara, así que `timeoutMs` no acota
   nada. El único límite real es el `timeout: 300000` del cliente MCP.

El mismo camino lo usa `query_run`, así que el riesgo no es exclusivo de `procedure_exec`: es
el colector común.

## 5. Corrección propuesta

**A. Cerrar el stream desde el handler (arreglo principal).** Declarar `readable` antes de los
listeners y destruirlo en cuanto llegue un error o un `errorMessage` con severidad ≥ 11:

```ts
let readable: NodeJS.ReadableStream | undefined;
let failure: unknown;

request.on("error", (err: unknown) => {
  failure ??= err;
  if (!done) { done = true; resolveDone?.(); }
  readable?.destroy(err instanceof Error ? err : new Error(String(err)));
});
request.on("errorMessage", (msg: { message?: string; class?: number }) => {
  if ((msg.class ?? 0) >= 11) {
    failure ??= new AppError("QUERY_ERROR", msg.message ?? "SQL error");
    if (!done) { done = true; resolveDone?.(); }
    readable?.destroy(failure instanceof Error ? failure : new Error(String(failure)));
  } else if (msg.message && messages.length < 20) {
    messages.push(String(msg.message).slice(0, 2000));
  }
});
```

**B. Fecha límite dura (defensa en profundidad).** Envolver el cuerpo de `collectRows` y
correrlo contra un temporizador derivado de `timeoutMs`; al vencer, `request.cancel()` y
`AppError("TIMEOUT", ...)`. Así ningún camino futuro (driver, stream, transacción) puede volver
a colgar la herramienta:

```ts
const deadline = Math.max(options.timeoutMs + 5000, 5000);
const result = await Promise.race([run(), timer(deadline, () => {
  try { request.cancel(); } catch {}
  throw new AppError("TIMEOUT", `Query exceeded ${deadline} ms.`);
})]);
```

**C. Opcional, en `procedure.ts`.** Rechazar `sp_helptext` sobre objetos no programables antes
de llamar (resolver el tipo con `sys.objects` y permitir sólo `P`, `FN`, `IF`, `TF`, `V`, `TR`).
Mejora el mensaje, pero **no sustituye** a A y B: el cuelgue puede venir de cualquier SP.

## 6. Criterios de aceptación

1. `procedure_exec {procedure:"sp_helptext", params:{objname:"dbo.Area"}}` → error claro
   (`NOT_FOUND` o `QUERY_ERROR`) en **< 5 s**.
2. Igual con `dbo.NoExisteXYZ`.
3. Control sin regresión: `dbo.spSel_catParametro` → filas y `rolledBack: true` (≈ 1 s).
4. `timeoutMs: 3000` en un caso que se cuelga → `TIMEOUT` en **≈ 3-8 s**, nunca 300 s.
5. `query_run` sin regresión: `SELECT`, `WITH`, `DECLARE`/tabla variable y `GO` siguen bien.
6. `procedure_exec` sigue rechazando `spIns_*`, `spSet_*`, `xp_cmdshell` y `sp_executesql`.
7. `npm run typecheck` limpio, `npm run build` OK, `npm test` verde **con un test nuevo**.

## 7. Test de regresión sugerido

En `test/` (sin SQL Server), con un `EventEmitter` que simule el request:

```ts
// El stream nunca emite 'done'; sólo 'error'. Debe rechazar, no colgarse.
const fake = Object.assign(new EventEmitter(), {
  toReadableStream: () => new PassThrough(),   // nunca termina
  query: () => { setTimeout(() => fake.emit("error", new Error("boom")), 10); return Promise.resolve(); },
  cancel: () => {},
  input: () => {},
});
await expect(collectRows(fake as never, "SELECT 1", undefined, { maxRows: 10, timeoutMs: 1000 }))
  .rejects.toThrow();
```

Y un caso para la fecha límite: request que no emite nada → rechaza con `TIMEOUT` en el plazo.

## 8. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Luego **reabrir OpenCode** (o tocar `opencode.json`): los procesos `mssql` y `mssql-certi` son
de larga vida y siguen con el `dist/` anterior hasta que se vuelvan a lanzar. Comprobar con
`procedure_exec dbo.spSel_catParametro` que responde y con `sp_helptext dbo.Area` que **falla
rápido**.

## 9. Hallazgos relacionados (no se corrigen aquí)

- **I-8** (resuelto después, §11 de `HANDOFF-2026-10-28.md`): `columns` reflejaba sólo el primer
  result set.
- El allowlist por defecto incluye `sp_helptext`, `sp_help`, `sp_columns`, etc., que son
  procedimientos del sistema con salida irregular (filas + mensajes). Vale la pena revisar si
  conviene mantenerlos, o dejarlos sólo detrás de `object_definition`.
- El `hint` de `PERMISSION_DENIED` ya no menciona `execute_sql` (I-4 verificado).
