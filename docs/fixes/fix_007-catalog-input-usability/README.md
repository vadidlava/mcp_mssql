# fix_007 · Ajustes de usabilidad en las entradas de las herramientas de catálogo

> **fix_007** · Issue original: observaciones de la sesión de testing · **Prioridad:** P3
> (no impide operar; cada caso tiene una invocación válida) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-11-10 · Corregido 2026-11-10 · Verificado 2026-11-10 · Release v0.1.2
> **Verificación:** `npm test` 18 archivos / 152 tests · `npm run test:integration` 11 tests ·
> `npm run qa:live` 20/20 · en vivo, listar por `objectName`, `contains:false` con `@` y
> `object_describe` con `schema.name`.
> **Reportado por:** sesión de testing del MCP.

---

## 1. Resumen

Tres observaciones de uso, ninguna con pérdida de datos ni bloqueo:

| # | Observación | Antes | Después |
| - | ----------- | ----- | ------- |
| 1 | `parameters_find` exigía `pattern` | No se podía listar los parámetros de una rutina solo con `objectName` | `pattern` es opcional; se exige **al menos un filtro** (`pattern`, `objectName`, `schema` o `dataType`) con mensaje y hint claros |
| 2 | El filtro exacto comparaba con `@` | `{pattern:"FechaInicial", contains:false}` daba 0 resultados; `"@FechaInicial"` funcionaba | El `@` inicial se ignora: ambas formas devuelven lo mismo |
| 3 | Nombres y tipos poco tolerantes | `name:"dbo.sp_x"` se resolvía como `dbo.dbo.sp_x`; el tipo era solo `type` | `schema.name` se acepta en `name`; `user_defined_type` es alias de `type` |

## 2. Reproducción

```json
{ "tool": "parameters_find", "arguments": { "objectName": "FacturasByAreaSubArea" } }
```

**Antes:** `VALIDATION_ERROR` «pattern is required for parameters_find».

```json
{ "tool": "parameters_find", "arguments": { "pattern": "FechaInicial", "contains": false } }
```

**Antes:** 0 filas (la columna compara `@FechaInicial`).

```json
{ "tool": "object_describe", "arguments": { "name": "dbo.sp_help" } }
```

**Antes:** buscaba `dbo.dbo.sp_help` y respondía `NOT_FOUND`.

## 3. Causa

- `parameters_find` declaraba `pattern` obligatorio y el servicio rechazaba sin él.
- `PARAMETERS_FIND_SQL` comparaba `p.name LIKE @pattern`, y `sys.parameters.name` incluye la `@`.
- `SqlText.normalizeObjectName()` concatenaba esquema + nombre sin mirar si el nombre ya traía
  esquema, y el enum de tipos no tenía alias.

## 4. Corrección

- `contracts.ts`: `pattern` opcional.
- `service.ts`: exige al menos un filtro y quita la `@` inicial del patrón antes de construir el
  `LIKE`.
- `queries.ts`: `REPLACE(p.name, '@', '') LIKE @pattern`, de modo que el filtro funciona con y sin
  `@`.
- `SqlText.normalizeObjectName()`: acepta `schema.name`, rechaza tres partes y avisa si el esquema
  del nombre contradice al parámetro `schema`.
- Enum de tipos: `user_defined_type` como alias de `type`, en listado y búsqueda.

## 5. Criterios de aceptación

1. `parameters_find {objectName}` lista los parámetros de esa rutina.
2. `parameters_find` sin ningún filtro → `VALIDATION_ERROR` con hint.
3. `parameters_find {pattern:"X"}` y `{pattern:"@X"}` dan el mismo resultado.
4. `object_describe`/`object_definition`/`object_dependencies` aceptan `schema.name`.
5. Un nombre de tres partes se rechaza con mensaje claro.
6. `objects_list {type:"user_defined_type"}` se comporta como `type`.
7. `npm run typecheck`, `npm run build` y `npm test` limpios.

## 6. Test de regresión

- `test/sql.test.ts`: `normalizeObjectName` con uno, dos y tres niveles, y esquema contradictorio.
- `test/services.test.ts`: `findParameters` sin filtros, con `objectName` y con `@` inicial.
- `test/queries.test.ts`: el SQL de parámetros compara sin `@`; `table_type` sigue leyendo
  `sys.table_types`.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm test; npm run build
```

Reiniciar o recargar los servidores MCP antes de probar en vivo.

## 8. Notas

- Ninguno de los tres casos era un fallo del motor ni de los datos: la herramienta se comportaba
  como estaba declarada. El coste era de ergonomía y de mensajes.
- `parameters_find` sigue leyendo `sys.parameters`; no se apoya en ninguna convención de nombres.

## 9. Resultado

- Cambios en `contracts.ts`, `queries.ts`, `service.ts` (catálogo) y `core/sql.ts`.
- Tests nuevos en `test/sql.test.ts` y `test/services.test.ts`; guarda de texto en
  `test/queries.test.ts`.
- Evidencia en vivo 2026-11-10: listado por `objectName` sin `pattern`, filtro exacto con y sin `@`,
  `object_describe {name:"dbo.<rutina>"}` sin `NOT_FOUND`, y `type:"user_defined_type"` sin error,
  en los dos alias.
- Pendiente de release: se cerrará cuando entre en un tag de `main`.
