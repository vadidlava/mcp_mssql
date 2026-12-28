# fix_014 · `SET NOEXEC`/`SET PARSEONLY` pueden contaminar la sesión del pool

> **fix_014** · Issue original: — · **Prioridad:** P2 (riesgo de que consultas posteriores no se ejecuten) · **Proyecto:** `<repo>`
> **Estado:** resuelto · Reportado 2026-12-28 · Corregido 2026-12-28 · Verificado — · Release —
> **Verificación:** suite unitaria de la reconciliación en verde; verificación en vivo no realizada.
> **Reportado por:** reconciliación 0.1.9; origen en la línea privada `../mcp-mssql`, `fix_013`.

---

## 1. Resumen

Las directivas `SET NOEXEC` y `SET PARSEONLY` cambian el estado de compilación de la sesión y
sobreviven al final de la petición. Como el pool reutiliza conexiones y los separadores `GO` se
eliminan antes de enviar el lote, un `SET NOEXEC OFF` posterior puede quedar fuera de la ejecución
y la conexión devuelta al pool conserva el modo: las peticiones siguientes se compilan pero no se
ejecutan. En esta base la corrección importada aplica el rechazo en `batch_validate`.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `batch_validate {sql:"SET NOEXEC ON\nGO\nCREATE TABLE ..."}` | La directiva podía alterar la sesión | `VALIDATION_ERROR` antes de conectar |
| `batch_validate {sql:"SET PARSEONLY ON; SELECT 1"}` | La sesión podía quedar en modo parse-only | `VALIDATION_ERROR` antes de conectar |

## 2. Reproducción

```json
{ "tool": "batch_validate", "arguments": { "sql": "SET NOEXEC ON\nGO\nSELECT 1 AS a" } }
```

Perfil `full` o `readonly`; el lote contiene una directiva que cambia el estado de compilación de la
sesión.

## 3. Causa

- `SET NOEXEC` y `SET PARSEONLY` son estado de sesión y sobreviven al final de la petición.
- `batch_validate` activa `SET NOEXEC ON` antes del script; si el script pudiera cambiarlo, la
  protección se desactivaría en la misma sesión.
- Un `GO` eliminado impide confiar en un `SET NOEXEC OFF` que viaje en el mismo texto.

## 4. Corrección

- `SqlGuard.assertNoCompileOverride` (`src/core/guard.ts:252-263`): rechaza `SET NOEXEC` y
  `SET PARSEONLY` con `VALIDATION_ERROR`, ignorando comentarios y literales (el regex corre sobre
  `SqlGuard.sanitize`). Acepta un `hint` para que el mensaje diga qué usar en lugar de la directiva.
- `BatchValidator.validate` (`src/features/data/validator.ts:27`) invoca la comprobación antes de
  adquirir el pool, de modo que un script no puede desactivar el `SET NOEXEC ON` ni dejar la sesión
  contaminada; el pool aislado se cierra siempre (`src/features/data/validator.ts:81-103`).
- `batch_validate` mantiene su propio rechazo con el mensaje de `assertNoCompileOverride`.

En esta base reconciliada el rechazo importado queda aplicado en `batch_validate`; la integración en
`execute_sql` no forma parte de este reporte y se atiende en la fase C7a.

Alternativas descartadas: restablecer la sesión con `sp_reset_connection` tras cada lote (el driver
no lo expone y no se puede garantizar desde el request), cerrar el pool tras cada lote con la
directiva (costoso y no cubre la transacción administrada) o documentarlo sin bloquearlo (el estado
se filtra entre llamadas y el fallo sería silencioso).

## 5. Criterios de aceptación

1. `SET NOEXEC` o `SET PARSEONLY` en un lote de `batch_validate` devuelve `VALIDATION_ERROR` sin
   conectar.
2. El rechazo no se dispara con un comentario o un literal que contenga esas palabras.
3. El pool aislado se cierra siempre, incluso si falla `SET NOEXEC ON`.
4. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios.

## 6. Test de regresión

- `test/guard.test.ts:301-340`: `assertNoCompileOverride` rechaza `SET NOEXEC ON/OFF` y
  `SET PARSEONLY ON/OFF`, con `hint` propio, y respeta comentarios y literales.
- `test/validate.test.ts:104-135`: `batch_validate` rechaza un script que cambia el ajuste de
  compilación antes de conectar, y lo ignora dentro de un comentario o una cadena.
- `test/integration/validate.test.ts:136-151`: contra LocalDB, un lote que intenta desactivar NOEXEC
  o activar PARSEONLY se rechaza.

Antes del arreglo, `batch_validate` no tenía comprobación de directivas y la única forma de
detectarlo era observar el estado de la sesión.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP.

## 8. Notas

- No se reprodujo contaminación del pool en la comprobación original: el riesgo era real por diseño
  (estado de sesión en conexiones reutilizadas), no confirmado en la práctica.
- Origen: el fix privado `fix_013` de `../mcp-mssql`; en este registro ocupa `fix_014` por la
  numeración propia decidida en `PLAN.md` §20.5 (D7). El texto es propio de este repositorio.
- No se corrigen aquí: `USE <base>` también cambia el estado de la conexión del pool; se documenta
  como limitación y para cambiar de base se usa el argumento `database` de la herramienta.

## 9. Resultado

- Cambios importados: `src/core/guard.ts` (`assertNoCompileOverride`) y su uso en
  `src/features/data/validator.ts` y en `src/features/write/service.ts:101` (`execute_sql`).
- Tests: `test/guard.test.ts`, `test/validate.test.ts`, `test/integration/validate.test.ts`.
- Estado en el índice: [`docs/fixes/README.md`](../README.md), fila `fix_014`, `resuelto` y sin
  release. La comprobación en `execute_sql` se añadió en la fase C7a
  (`src/features/write/service.ts:101`), fuera del alcance original de este reporte.
