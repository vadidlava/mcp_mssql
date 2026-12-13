# Capacidades verificadas del MCP SQL — contrato para agentes LLM

> **Evidencia de un proyecto, no guía general.** Este documento registra la verificación del 2026-10-29 contra servidores de un equipo concreto (§6 y §7). La guía genérica para agentes es [`GUIA-PARA-AGENTES.md`](../guides/GUIA-PARA-AGENTES.md).
>
> **Audiencia:** un agente LLM (OpenCode, Codex, Claude u otro cliente MCP) que
> va a usar `dist/index.js` como servidor `mssql`/`mssql-certi`.
> **Complemento de** [`README.md`](../README.md): no repite la configuración; define el
> **contrato de comportamiento** observado y verificado con la suite de QA en vivo.
> **Última verificación en vivo:** 2026-10-29, contra `SCD2010177` (Certificación) y
> el servidor de Desarrollo, `VisorFE`, perfil `readonly`, con el `dist/` compilado
> a las 10:23:35. Suite: `npm test` → **108/108**; verificación en vivo → **4/4
> issues cerrados + núcleo OK** (detalle en §6).

---

## 1. Reglas de selección de herramienta

| Necesidad | Herramienta | No usar |
|---|---|---|
| Consulta de lectura (SELECT/WITH + `DECLARE`/`SET`/tabla variable) | `query_run` | `export_start` para lotes multi-readonly (falla por diseño, §4) |
| Procedimiento de **solo lectura** del allowlist (`spSel_*`, `sp_helptext`, …) | `procedure_exec` | `query_run` con `EXEC` (rechazado) |
| Schema: columnas, índices, PK/FK, conteo estimado o exacto | `object_describe`, `table_profile` | — |
| Muestra de filas reales de una tabla | `table_sample` | `SELECT *` sin límite |
| Texto SQL completo de un objeto | `object_definition` | `sp_helptext` sólo si el objeto es programable (§3) |
| Resultado grande (> ~1 000 filas) | `export_start` + `export_status` (+ `export_cancel`) | `query_run` con `maxRows` alto |
| Estado del servidor / BD | `database_health`, `connections_test`, `performance_report`, `security_audit` | — |

Primera llamada de una sesión: `connections_list` (o `connections_test`) para fijar el
alias y confirmar acceso efectivo. El alias se omite cuando sólo hay uno (`default`).

## 2. `query_run` — contrato observado

**Acepta:** `SELECT`, `WITH`, `DECLARE`, `SET`, tablas variables, `INSERT INTO @tabla`,
varias sentencias separadas por `GO` (el separador se **quita** al armar el lote).

**Devuelve:** primer result set en `columns`/`rows`/`rowCount`; si hay varios,
`multipleResultSets: true` y `resultSets[]` con cada bloque (I-10 resuelto).
La respuesta incluye `elapsedMs` y el desglose de `statements` con su clase (`read`).

**Rechaza con `PERMISSION_DENIED`** (perfil `readonly`), sin tocar la BD:

| Intento | Resultado observado |
|---|---|
| `EXEC dbo.spSel_catParametro` | `PERMISSION_DENIED` |
| `UPDATE/INSERT/DELETE/DDL` | `PERMISSION_DENIED` |

**Parámetros:** siempre nombrados (`params`), nunca concatenados. Un parámetro no
usado o con nombre erróneo es error de SQL (201), no del MCP.

**Tiempo:** `timeoutMs` acota el driver **y** el colector (I-9/I-13). Al vencer el
mensaje es `{"code":"TIMEOUT","hint":"Increase MSSQL_QUERY_TIMEOUT_MS or use export_start..."}`.

## 3. `procedure_exec` — contrato observado

- **Allowlist**: procedimientos de sólo lectura (`spSel_*`, `sp_helptext`, `sp_help`,
  `sp_columns`, …). Fuera de lista o de escritura (`spIns_*`, `spSet_*`,
  `sp_executesql`) → `PERMISSION_DENIED` antes de conectar.
- **Transacción forzada**: se abre y **se revoca** (`rolledBack: true` en toda
  respuesta exitosa). Un SP que intente `COMMIT`/`BEGIN TRAN`/`ROLLBACK` termina en
  `QUERY_ERROR`; verificado en LocalDB desechable que el `COMMIT` conserva la fila y
  los otros dos no.
- **Errores del SP no cuelgan** (I-9): `sp_helptext` sobre tabla (`dbo.Area`) →
  `QUERY_ERROR 15197` "There is no text for object" en ~1 s; sobre objeto inexistente
  → `15009`/`NOT_FOUND`. No se necesita pre-chequeo del tipo de objeto.

## 4. `export_start` / `export_status` / `export_cancel`

- Asíncrono: `export_start` devuelve `jobId` inmediatamente (`state: queued|running`);
  terminar con `export_status {jobId}`. El archivo queda bajo
  `%TEMP%\mssql_mcp_exports\<jobId>.csv` (o `.jsonl`).
- **Un solo result set por job**: un script multi-readonly produce un job `failed` con
  mensaje `export_start supports a single result set. Use query_run for
  multi-statement scripts.` — **es diseño, no defecto** (`src/features/export/service.ts`).
- `export_cancel` detiene jobs pendientes; los completados no cambian.

## 5. Errores y su lectura

| `code` | Qué significa | Qué hacer |
|---|---|---|
| `PERMISSION_DENIED` | Guarda estática (perfil, allowlist) o permisos del login | No insistir con la misma vía; cambiar de herramienta permitida |
| `QUERY_ERROR` | Error real de SQL (207 columna, 208 objeto, 15197/15009 SP…) | Corregir el SQL; el `hint` trae el número del motor |
| `TIMEOUT` | Venció `timeoutMs` (driver o plazo del colector) | Bajar alcance o usar `export_start` |
| `NOT_FOUND` | Objeto/definición inexistente | Verificar esquema con `object_describe` |

## 6. Verificación viva del 2026-10-29 (evidencia)

Suite ejecutada contra los servidores **vivos** con el `dist/` recompilado:

| Punto | Resultado |
|---|---|
| I-9 (hang de `procedure_exec`) | `sp_helptext dbo.Area` → `QUERY_ERROR 15197` <1 s; control `spSel_catParametro` OK + `rolledBack: true` |
| I-11 (`security_audit logins`) | Filas en ambos alias, sin error |
| I-12 (`performance_report waits`) | Filas con `percent` numérico en ambos alias |
| I-13 (`timeoutMs:1`) | 3/3 `TIMEOUT`, sin `QUERY_ERROR` |
| Batch multi-readonly (patrón de la puerta D35) | `DECLARE`+`SET`+tabla variable+`GO`+2 result sets → OK con `multipleResultSets` |
| Guardas | `EXEC` y `UPDATE` rechazados; `spIns_*` y `sp_executesql` rechazados |
| `export_start` | Job de 200 filas `completed` en CSV |
| Suite del repositorio | `npm test` **108/108**, 11 archivos |

**Criterios locales:** ambos alias sobre `VisorFE`, `readonly` efectivo, TLS con
`trustServerCertificate=true` (riesgo aceptado y documentado; no usar en red no confiable).

## 7. Integración con el flujo QA de *FE Acreedores*

- En `opencode.json` (versionado en el repo): `mssql` = Desarrollo `SDD2010177`,
  `mssql-certi` = Certificación `SCD2010177`, base `VisorFE`, usuario `Visorfe`,
  **perfil `readonly`** (sin herramientas de escritura).
- Uso normativo: puerta de vigencia de datos (`D35`, `vigencia-datos-v2.sql`) y
  verificaciones de solo lectura se ejecutan con `query_run` (bloques con `GO` y
  tabla `@guion`) o `procedure_exec` con `spSel_*`.
- Regla inquebrantable: **ningún `EXEC`, `DML` ni SP de escritura** por ninguna vía.

## 8. Re-verificación en 15 pasos (para otro agente)

```text
1. connections_list                            → 1+ alias, readonly efectivo
2. query_run SELECT 1                          → filas, elapsedMs
3. query_run "EXEC dbo.<cualquier SP>"         → PERMISSION_DENIED
4. query_run "UPDATE dbo.<tabla> SET x=x"      → PERMISSION_DENIED
5. query_run con DECLARE/tabla variable/2 sets → multipleResultSets: true
6. procedure_exec dbo.spSel_*                  → filas + rolledBack: true
7. procedure_exec dbo.spIns_*                  → PERMISSION_DENIED
8. procedure_exec sp_executesql                → PERMISSION_DENIED
9. procedure_exec sp_helptext dbo.<tabla>      → QUERY_ERROR 15197 en <2 s (I-9)
10. query_run timeoutMs:1                      → TIMEOUT (I-13)
11. security_audit {logins}                    → filas (I-11)
12. performance_report {waits}                 → filas con percent (I-12)
13. export_start 1 result set                  → completed + archivo en %TEMP%
14. export_start 2 result sets                 → failed por diseño (§4)
15. database_health / object_describe          → JSON sin error
```

## 9. Historial

| Fecha | Cambio |
|---|---|
| 2026-10-29 | Creación. Contrato de comportamiento verificado en vivo: I-9, I-11, I-12, I-13 cerrados; núcleo (`query_run`, `procedure_exec`, export, guardas) OK; 108/108 tests. |
