# fix_009 · `data_search` falla con una sola columna en `columns`

> **fix_009** · Issue original: — · **Prioridad:** P2 (error interno de SQL en un caso de uso) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-12-17 · Corregido 2026-12-17 · Verificado 2026-12-17 · Release v0.1.6
> **Verificación:** suite unitaria (19/19 archivos, 161/161 pruebas) y ejecución en vivo dirigida de `test/integration/fixes-live.test.ts` contra una instancia LocalDB desechable (1 archivo, 2 pruebas superadas) el 2026-12-17.
> **Reportado por:** informe de pruebas del paquete npm 0.1.5 (2026-12-17).

---

## 1. Resumen

`data_search` devuelve un error de SQL Server en lugar de filas cuando `columns` contiene una única columna. Es determinista: cualquier llamada con una sola columna reproduce el fallo.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
| `data_search` con una sola columna en `columns` | `matches[0].error = "The concat function requires 2 to 254 arguments."` | Filas coincidentes devueltas, sin error, con `__matched_columns` calculado. |

## 2. Reproducción

Sobre un alias configurado apuntando a `mydb`, con una tabla `dbo.example` que tenga una columna de texto (`name`), ejecutar:

```json
{
  "tool": "data_search",
  "arguments": {
    "database": "mydb",
    "tables": [{ "schema": "dbo", "name": "example" }],
    "value": "abc",
    "mode": "contains",
    "columns": ["name"]
  }
}
```

El perfil no influye; el fallo aparece en cualquier perfil con acceso de lectura a la tabla.

## 3. Causa

[`src/features/data/service.ts`](../../../src/features/data/service.ts), líneas 476-481: la expresión de columnas coincidentes se construye siempre como `CONCAT(<ramas CASE separadas por comas>)`. Cuando `searchColumns.length === 1`, el `map` produce una sola rama y la llamada queda como `CONCAT(<una rama>)`; SQL Server exige entre 2 y 254 argumentos en `CONCAT` y devuelve el error «The concat function requires 2 to 254 arguments.».

## 4. Corrección

Implementada en [`src/features/data/service.ts`](../../../src/features/data/service.ts), líneas 476-485: la expresión de columnas coincidentes construye `matchedClauses` con una rama `CASE WHEN ... THEN ... ELSE N'' END` por columna buscada y elige la expresión final por longitud. Con una sola columna se usa directamente la única rama `CASE`; con dos o más se conserva `CONCAT(...)` con todas las ramas. Alternativa descartada: añadir un argumento vacío a `CONCAT` de forma incondicional, que cambiaría el SQL de todos los casos sin necesidad.

## 5. Criterios de aceptación

1. `data_search` con una única columna en `columns` genera SQL válido (sin `CONCAT` de un solo argumento) y devuelve las filas coincidentes.
2. Control sin regresión: la búsqueda con dos o más columnas sigue devolviendo las mismas filas y `__matched_columns`.
3. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios, con test nuevo.
4. No aplica a `src/features/**/queries.ts`: el cambio previsto está en `src/features/data/service.ts`.

## 6. Test de regresión

Dos tests unitarios nuevos en `test/services.test.ts` sobre un lector falso:

- `DataService.dataSearch searches one column without a one-argument CONCAT` (`test/services.test.ts:206`): llama a `data_search` con una sola columna y comprueba el resultado devuelto y que el SQL generado no contiene `CONCAT(`.
- `DataService.dataSearch keeps CONCAT for two or more searched columns` (`test/services.test.ts:254`): control con dos columnas que comprueba que el SQL sigue usando `CONCAT(`.

Solo falla antes del arreglo el primer test, porque el SQL generado contiene un `CONCAT` con un único argumento (la aserción `expect(searchSql).not.toContain("CONCAT(")` en `test/services.test.ts:250`); el control de dos columnas ya pasaba antes del arreglo y sigue pasando después. Caso en vivo: `test/integration/fixes-live.test.ts:123` ejecuta `dataSearch` con una sola columna sobre una base LocalDB desechable y comprueba que `matches[0]` no trae `error` y devuelve la fila coincidente. La suite existente no cubría `data_search` con una única columna en `columns`.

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

- El fallo viene del informe de pruebas del paquete npm 0.1.5 (2026-12-17). El repositorio padre 0.2.0 tiene exactamente el mismo código en `src/features/data/service.ts:351-353`, así que no hay corrección que portar: se corrige aquí.
- Impacto en el flujo que lo reportó: la búsqueda de un valor por una sola columna era inservible y obligaba a ampliar `columns` o usar SQL manual.

## 9. Resultado

Corregido y verificado el 2026-12-17.

- Cambio: `src/features/data/service.ts:476-485` usa la única rama `CASE` cuando hay una sola columna buscada y conserva `CONCAT(...)` con dos o más.
- Tests: dos unitarios en `test/services.test.ts` (una columna sin `CONCAT(` y control de dos columnas) y el caso en vivo en `test/integration/fixes-live.test.ts:123`.
- Evidencia: `npm run typecheck` 0, `npm run format:check` 0, `npm test` 19/19 archivos y 161/161 pruebas, `npm run build` 0; ejecución dirigida de `test/integration/fixes-live.test.ts` contra LocalDB con `MSSQL_TEST_ALLOW_WRITES=1` con salida 0 (1 archivo, 2 pruebas superadas). La suite de integración completa sale 1 por la caída del worker de `test/integration/feature-queries.test.ts` (código 3221225477), fallo previo fuera de este fix.
