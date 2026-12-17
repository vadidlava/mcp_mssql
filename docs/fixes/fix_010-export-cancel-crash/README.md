# fix_010 · `export_cancel` de un job en curso tumba el servidor

> **fix_010** · Issue original: — · **Prioridad:** P1 (caída del proceso servidor) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-12-17 · Corregido 2026-12-17 · Verificado 2026-12-17 · Release v0.1.6
> **Verificación:** suite unitaria (19/19 archivos, 161/161 pruebas) y ejecución en vivo dirigida de `test/integration/fixes-live.test.ts` contra una instancia LocalDB desechable (1 archivo, 2 pruebas superadas) el 2026-12-17.
> **Reportado por:** informe de pruebas del paquete npm 0.1.5 (2026-12-17).

---

## 1. Resumen

Cancelar un export en curso mata el proceso del servidor y deja el job atascado. El fallo es determinista si la cancelación llega mientras el stream todavía no tiene oyente de `error`.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `export_cancel` sobre un job en curso | El job queda en `cancelling`; el servidor registra `Uncaught exception` con `{"code":"QUERY_ERROR","message":"Export cancelled."}` y el proceso sale con código 1. | El job alcanza el estado terminal `cancelled`, sin excepción no capturada, y el proceso sigue vivo. |
| `export_status` posterior | La llamada se queda colgada. | Devuelve el job en estado `cancelled`. |

## 2. Reproducción

Sobre un alias configurado apuntando a `mydb`, con una consulta lo bastante lenta para que el job siga en curso al cancelarlo (`dbo.example` como ejemplo):

```json
{
  "tool": "export_start",
  "arguments": {
    "database": "mydb",
    "sql": "SELECT * FROM dbo.example",
    "format": "csv",
    "waitMs": 0
  }
}
```

Inmediatamente después, con el `jobId` devuelto:

```json
{ "tool": "export_cancel", "arguments": { "jobId": "<jobId>" } }
```

Y a continuación `export_status` con el mismo `jobId`. El perfil no influye.

## 3. Causa

- [`src/features/export/service.ts`](../../../src/features/export/service.ts), líneas 155 y 170: en la cancelación y en el timeout se llama a `readable.destroy(new Error("Export cancelled."))` y `readable.destroy(new Error("Export timed out."))` sin comprobar si el stream tiene oyente de `error`. Entre la creación del stream (línea 173) y el `for await` (línea 207) no hay ningún oyente, y tras el bucle tampoco. Node convierte un evento `error` sin oyente en excepción no capturada.
- [`src/index.ts`](../../../src/index.ts), líneas 71-74: el manejador de `uncaughtException` registra `Uncaught exception` mediante `ErrorMapper.toPublicError` y apaga el proceso con código 1. `ErrorMapper.mapSqlError` ([`src/core/errors.ts`](../../../src/core/errors.ts), líneas 174-177) clasifica un `Error` plano como `QUERY_ERROR` y conserva el mensaje, de ahí el literal `{"code":"QUERY_ERROR","message":"Export cancelled."}`.
- [`src/features/export/jobs.ts`](../../../src/features/export/jobs.ts), líneas 169-181: `cancel` deja el job en curso en `state: "cancelling"`; solo el `catch` de `run()` (líneas 258-267) lo llevaría a `finish(job, "cancelled")`, pero el proceso muere antes.
- El `export_status` posterior se cuelga como consecuencia de lo anterior: el proceso que lo atendía ya no existe.

## 4. Corrección

Implementada en [`src/features/export/service.ts`](../../../src/features/export/service.ts) y [`src/features/export/jobs.ts`](../../../src/features/export/jobs.ts):

- [`src/features/export/service.ts`](../../../src/features/export/service.ts), líneas 130-164: el helper `destroyReadable` centraliza la destrucción del stream. Solo pasa un error a `destroy(error)` cuando el stream existe, no ha terminado (`readableEnded`), no está ya destruido y tiene al menos un oyente de `error` (`listenerCount("error") > 0`); en cualquier otro caso llama a `destroy()` sin error y cierra el stream en silencio. La cancelación, el timeout y el error de la petición pasan por ese helper en lugar de destruir con error directamente.
- [`src/features/export/service.ts`](../../../src/features/export/service.ts), líneas 115-128 y 181-244: la petición y la promesa de `query` registran el fallo en `failed`/`failure` aunque el bucle de filas todavía no tenga oyente; `throwIfFailed()` vuelve a lanzar el fallo después del bucle para que el job no se dé por completado con cero filas y se borre el archivo parcial. Los errores de cancelación o timeout ya registrados como tales quedan suprimidos.
- [`src/features/export/jobs.ts`](../../../src/features/export/jobs.ts), líneas 151-165: `.catch` sobre la tarea de `run` que registra el error mapeado en el job y lo cierra como `failed`, cubriendo una promesa rechazada fuera del manejador interno (un rechazo sin capturar llegaría a `unhandledRejection` y tumbaría el servidor). Líneas 287-291: `.catch` sobre `cleanup()` que solo registra un aviso si el borrado del archivo falla tras terminar el job.

No se copian módulos ausentes en este repo; el arreglo es un backport acotado del repositorio padre 0.2.0 adaptado a este código.

## 5. Criterios de aceptación

1. `export_cancel` sobre un job en curso no produce `uncaughtException` ni `unhandledRejection`, y el job alcanza el estado terminal `cancelled`.
2. `export_status` responde tras la cancelación (el proceso sigue vivo).
3. Control sin regresión: un export normal completa `completed` y el timeout de un export no tumba el proceso.
4. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios, con tests nuevos.
5. No aplica a `src/features/**/queries.ts`: el cambio previsto está en `src/features/export/service.ts` y `src/features/export/jobs.ts`.

## 6. Test de regresión

Tests unitarios nuevos en `test/export.test.ts` con fakes del driver:

- `rejects CANCELLED and leaves the job cancelled when cancelled mid-stream` (`test/export.test.ts:203`): cancela un job en curso y comprueba que alcanza `cancelled`.
- `does not raise uncaughtException when aborted before the row loop listens` (`test/export.test.ts:249`): provoca el abort con el stream todavía sin oyente de `error` y comprueba que no hay excepción no capturada.
- `rejects TIMEOUT without uncaughtException when the timeout fires` (`test/export.test.ts:281`): cubre el timeout sin caída del proceso.
- `rejects and deletes the partial file when the request errors without done` (`test/export.test.ts:313`): un error de la petición rechaza el export y borra el archivo parcial.
- `marks the job failed when exportToFile rejects` (`test/export.test.ts:356`), `marks the job failed when the run task itself rejects` (`test/export.test.ts:391`) y `logs a warning when cleanup rejects after the job finishes` (`test/export.test.ts:437`): cubren las guardas de la tarea y del cleanup en el gestor de jobs.

Antes del arreglo fallaban los tests de cancelación (`test/export.test.ts:203`), abort sin oyente (`test/export.test.ts:249`), timeout (`test/export.test.ts:281`) y rechazo de la tarea (`test/export.test.ts:391`), porque el stream emite `error` sin oyente y el job se queda en `cancelling`; pasan después. Los tests de `exportToFile` rechazado (`test/export.test.ts:356`) y de aviso de cleanup (`test/export.test.ts:437`) ya pasaban antes del arreglo y siguen pasando después, porque la ruta de fallo interno y el cleanup ya existían. Caso en vivo: `test/integration/fixes-live.test.ts:140` lanza un export largo contra una base LocalDB desechable, lo cancela y comprueba que el job llega a `cancelled` sin `uncaughtException` ni `unhandledRejection`. El repo no tenía suite de export, por eso la suite existente no lo cubría.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run format:check; npm test; npm run build
# Integración dirigida (LocalDB desechable)
$env:MSSQL_TEST_SERVER = "(localdb)\MSSQLLocalDB"; $env:MSSQL_TEST_ALLOW_WRITES = "1"
npm run test:integration -- test/integration/fixes-live.test.ts
```

Resultados medidos el 2026-12-17:

- `npm run typecheck`: salida 0.
- `npm run format:check`: salida 0.
- `npm test`: salida 0, 19/19 archivos y 161/161 pruebas.
- `npm run build`: salida 0.
- Ejecución dirigida de `test/integration/fixes-live.test.ts` contra LocalDB con `MSSQL_TEST_ALLOW_WRITES=1`: salida 0, 1 archivo y 2 pruebas superadas.
- La suite `npm run test:integration` completa sale 1 por la caída del worker de `test/integration/feature-queries.test.ts` (código 3221225477), fallo previo ajeno a este fix.

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP; si no, las herramientas en vivo siguen sirviendo el `dist/` anterior.

## 8. Notas

- El fallo viene del informe de pruebas del paquete npm 0.1.5 (2026-12-17). La ruta de cancelación es crítica: un error puede colgar exports, así que se cubre con tests unitarios y revisión.
- Hallazgos relacionados que no se corrigen aquí: el `export_status` demorado o colgado es consecuencia de este mismo fallo, no un defecto independiente; `object_diff` con origen igual a destino y respuesta `VALIDATION_ERROR` es validación deliberada ([`src/features/catalog/service.ts`](../../../src/features/catalog/service.ts), línea 591), no un defecto; la entrada `_npx` incompleta del informe corresponde a la caché de npm del entorno de prueba, sin cambio en el repo.
- Impacto en el flujo que lo reportó: una cancelación obligaba a reiniciar el servidor MCP y perdía el estado de los jobs.

## 9. Resultado

Corregido y verificado el 2026-12-17.

- Cambios: `src/features/export/service.ts` (helper `destroyReadable` con destrucción segura del stream, `failed`/`failure` y `throwIfFailed()` para errores de petición y de `query`) y `src/features/export/jobs.ts` (`.catch` sobre la tarea de `run` y sobre `cleanup()`).
- Tests: unitarios en `test/export.test.ts` (cancelación a `cancelled`, abort sin oyente sin `uncaughtException`, timeout, fallo de la tarea y error de petición que borra el archivo parcial) y el caso en vivo en `test/integration/fixes-live.test.ts:140`.
- Evidencia: `npm run typecheck` 0, `npm run format:check` 0, `npm test` 19/19 archivos y 161/161 pruebas, `npm run build` 0; ejecución dirigida de `test/integration/fixes-live.test.ts` contra LocalDB con `MSSQL_TEST_ALLOW_WRITES=1` con salida 0 (1 archivo, 2 pruebas superadas). La suite de integración completa sale 1 por la caída del worker de `test/integration/feature-queries.test.ts` (código 3221225477), fallo previo fuera de este fix.
