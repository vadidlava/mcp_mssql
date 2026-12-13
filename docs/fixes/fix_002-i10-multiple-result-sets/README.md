# fix_002 · Issue I-10 — `rows` de nivel superior representa sólo el primer result set

> **fix_002** · Issue original: I-10 · **Prioridad:** P3 (riesgo de lectura parcial, sin daño en
> los datos) · **Proyecto:** `<repo>`
> **Estado:** CERRADO · Reportado 2026-10-28 · Corregido 2026-10-28 · Verificado 2026-10-29 · Release v0.1.0
> **Verificación:** 2026-10-29, sobre el `dist/` recompilado (`npm test` 108 y
> `npm run test:integration` 7 limpios ese día). No se ha vuelto a ejecutar en vivo desde entonces.
> **Reportado por:** sesión de QA de *FE Acreedores*. Corrección y detalle: ver
> [`HANDOFF-2026-10-28.md`](../../history/HANDOFF-2026-10-28.md) §15.

---

## 1. Resumen

En un lote con varios `SELECT`, la respuesta traía:

```json
{
    "columns": ["a"],
    "rows": [{ "a": 1 }],
    "rowCount": 1,
    "resultSets": [{ "columns": ["a"], "rows": [{ "a": 1 }] }, { "columns": ["b"], "rows": [{ "b": 2 }] }],
    "resultSetCount": 2
}
```

`columns`, `rows` y `rowCount` son del **primer** set; los demás sólo están en `resultSets`. Esto
era una trampa para el consumidor.

## 2. Estado actual

La respuesta ahora incluye `multipleResultSets: true` y
`note: "Multiple result sets; read resultSets for every block."` cuando hay más de un set. Los
lotes de un solo set conservan el formato anterior.

## 3. Por qué importa aquí

Un script con varios bloques separados por `GO` (por ejemplo, unas precondiciones de entorno) puede
tener 8 bloques. Un agente que lea sólo `rows` ve el bloque 1 (la verificación de conexión) y puede
concluir que el entorno está bien sin haber mirado el resto.

## 4. Reproducción

```json
{ "tool": "query_run", "arguments": { "sql": "SELECT 1 AS a\nGO\nSELECT 2 AS b" } }
```

## 5. Corrección aplicada

En vez de vaciar `rows`/`columns`, se añadió un indicador explícito cuando `resultSetCount > 1`
(`multipleResultSets: true` más un `note`), sin cambiar la forma de `resultSets`: hay consumidores
que ya lo usan. Un lote de un solo set no cambia.

## 6. Criterios de aceptación

1. `SELECT 1 AS a` `GO` `SELECT 2 AS b` sigue devolviendo los dos sets en `resultSets`.
2. La respuesta incluye el indicador cuando `resultSetCount > 1`.
3. Los lotes de un solo set no cambian.
4. Los scripts de un set y de ocho sets siguen ejecutándose.
5. `npm run typecheck`, `npm run build` y `npm test` limpios, con test nuevo.
