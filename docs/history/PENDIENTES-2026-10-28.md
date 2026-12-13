# Pendientes documentados — MCP SQL Server

**Fecha:** 2026-10-28 · **Contexto:** verificación de capacidades (§14 de
[`HANDOFF-2026-10-28.md`](HANDOFF-2026-10-28.md)).

Estado general: **sin bloqueos de funcionalidad para el flujo de QA**. I-1 a I-13 resueltos y
verificados por protocolo contra `mssql` y `mssql-certi`. I-11 e I-12 eran dos herramientas de
diagnóstico rotas de forma determinista; I-13 era una clasificación de error cosmética. Ninguna
participaba en el flujo de facturas.

**Última verificación:** 2026-10-29, sobre `dist/` compilado tras el arreglo (typecheck, build,
108 tests unitarios y 7 tests de integración limpios), con un cliente MCP nuevo por `stdio`
contra `mssql` y `mssql-certi`. El 2026-11-10 se re-verificaron en vivo **I-11, I-12 e I-13**
(132 tests en 15 archivos, `npm run qa:live` 18/18; hoy la suite son 135 en 16 tras añadir
`test/fix-reports.test.ts`); **I-9 e I-10 no se han vuelto a ejecutar** desde el 2026-10-29. Los
procesos MCP de OpenCode siguen siendo de larga vida: hasta reiniciarlos, las herramientas en vivo
conservan el `dist/` anterior.

---

## 1. Issues reportados — movidos a `docs/fixes/`

Los reportes completos (reproducción, causa, corrección, criterios de aceptación, tests y
evidencia) viven ahora en `docs/fixes/fix_NNN-<slug>/README.md`. Este documento queda como
índice de lo que salió de la verificación de capacidades; el detalle no se duplica aquí.

| Issue | Tema                                                                                                      | Fix                                                               | Estado                            |
| ----- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------- |
| I-10  | `rows`/`rowCount` de nivel superior = primer result set (riesgo de lectura parcial)                       | [`fix_002`](../fixes/fix_002-i10-multiple-result-sets/README.md)     | CERRADO 2026-10-29                |
| I-11  | `security_audit {scope:"logins"}` falla siempre: `is_policy_checked` no existe en `sys.server_principals` | [`fix_003`](../fixes/fix_003-i11-security-audit-logins/README.md)    | CERRADO, re-verificado 2026-11-10 |
| I-12  | `performance_report {report:"waits"}` falla siempre: alias `AS percent` sin delimitar                     | [`fix_004`](../fixes/fix_004-i12-performance-report-waits/README.md) | CERRADO, re-verificado 2026-11-10 |
| I-13  | Con `timeoutMs` de 1-2 ms el código alterna entre `TIMEOUT` y `QUERY_ERROR` (cosmético)                   | [`fix_005`](../fixes/fix_005-i13-timeout-classification/README.md)   | CERRADO, re-verificado 2026-11-10 |

Índice completo, con la convención y los estados, en [`docs/fixes/README.md`](../fixes/README.md).

---

## 2. Comportamiento verificado que conviene no “arreglar”

- **`export_start` con varios result sets** devuelve `jobId` y el job termina en
  `state: "failed"` con `"export_start supports a single result set. Use query_run for
  multi-statement scripts."` (`src/features/export/service.ts:183-188`, `230-235`). Es
  asíncrono: hay que mirar `export_status`, no el retorno inmediato. **No es un defecto.**
- **`sp_helptext` sobre tabla o inexistente** responde `QUERY_ERROR 15197`/`15009` en ~1 s
  (I-9, cerrado). No volver a “mejorarlo” con un pre-chequeo que lo haga más lento.

## 3. Cobertura restante

| Comportamiento                                                          | Estado                                                                                                                                                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rechazo de procedimientos que hacen `COMMIT` / `BEGIN TRAN`             | **Verificado** en LocalDB desechable con `npm run test:integration`: `COMMIT`, `BEGIN TRAN` y `ROLLBACK` devuelven `QUERY_ERROR`; el `COMMIT` conserva la fila y los otros dos no |
| Elicitación de aprobación humana (`DELETE`, `DROP`, `EXEC` destructivo) | **Verificado** en perfil `full`: aprobación aceptada con `dryRun` y rechazo con `PERMISSION_DENIED`                                                                               |
| Rechazo de `spIns_*`/`spSet_*`                                          | **Verificado** por allowlist; no se solicita aprobación porque se rechazan antes                                                                                                  |

Los tests de integración viven en `test/integration/**` y solo se ejecutan con `npm run test:integration` y variables
`MSSQL_TEST_*`. Nunca usan `VisorFE` ni los servidores de laboratorio.

TLS con CA/huella queda **pausado/deprecado por decisión del usuario**. `MSSQL_TRUST_SERVER_CERTIFICATE=true`
se mantiene como riesgo aceptado; no debe usarse en redes no confiables.
