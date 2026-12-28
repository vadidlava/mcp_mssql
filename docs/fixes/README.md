# Fixes

Registro de los defectos del MCP: qué se reportó, en qué quedó y con qué evidencia. Una carpeta por
fix, para conservar el orden y el histórico aunque el repo cambie de forma.

## Índice

| Fix                                                | Issue | Título                                                               | Prio | Estado     | Corregido  | Verificado | Release |
| -------------------------------------------------- | ----- | -------------------------------------------------------------------- | ---- | ---------- | ---------- | ---------- | ------- |
| [fix_001](fix_001-i9-procedure-exec-hang/)         | I-9   | `procedure_exec` se cuelga si el SP devuelve error                   | P2   | CERRADO    | 2026-10-28 | 2026-10-29 | v0.1.0  |
| [fix_002](fix_002-i10-multiple-result-sets/)       | I-10  | `rows` de nivel superior = sólo el primer result set                 | P3   | CERRADO    | 2026-10-28 | 2026-10-29 | v0.1.0  |
| [fix_003](fix_003-i11-security-audit-logins/)      | I-11  | `security_audit {scope:"logins"}` falla siempre                      | P2   | CERRADO    | 2026-10-29 | 2026-11-10 | v0.1.0  |
| [fix_004](fix_004-i12-performance-report-waits/)   | I-12  | `performance_report {report:"waits"}` falla siempre                  | P2   | CERRADO    | 2026-10-29 | 2026-11-10 | v0.1.0  |
| [fix_005](fix_005-i13-timeout-classification/)     | I-13  | `timeoutMs` mínimo devuelve `QUERY_ERROR` en vez de `TIMEOUT`        | P3   | CERRADO    | 2026-10-29 | 2026-11-10 | v0.1.0  |
| [fix_006](fix_006-procedure-exec-multiple-params/) | —     | `procedure_exec` falla con dos o más parámetros                      | P1   | CERRADO    | 2026-11-10 | 2026-11-10 | v0.1.2  |
| [fix_007](fix_007-catalog-input-usability/)        | —     | Entradas de catálogo poco tolerantes (`pattern`, `@`, `schema.name`) | P3   | CERRADO    | 2026-11-10 | 2026-11-10 | v0.1.2  |
| [fix_008](fix_008-docs-hidden-files/)             | —     | Los archivos ocultos en `docs/` hacen fallar la suite                | P3   | CERRADO    | 2026-12-16 | 2026-12-16 | v0.1.4  |
| [fix_009](fix_009-data-search-single-column/)      | —     | `data_search` falla con una sola columna en `columns`                | P2   | CERRADO    | 2026-12-17 | 2026-12-17 | v0.1.6  |
| [fix_010](fix_010-export-cancel-crash/)            | —     | `export_cancel` de un job en curso tumba el servidor                 | P1   | CERRADO    | 2026-12-17 | 2026-12-17 | v0.1.6  |
| [fix_011](fix_011-openquery-readonly/)             | —     | `query_run` rechaza `OPENQUERY` de solo lectura                      | P2   | CERRADO    | 2026-12-24 | 2026-12-28 | v0.1.9  |
| [fix_012](fix_012-unmanaged-batch/)                | —     | `execute_sql` no puede ejecutar lotes con su propia transacción      | P2   | resuelto   | 2026-12-28 | —          | —       |
| [fix_013](fix_013-batch-validate/)                 | —     | No hay forma de compilar un lote sin ejecutarlo                      | P3   | CERRADO    | 2026-12-28 | 2026-12-28 | v0.1.9  |
| [fix_014](fix_014-exec-session-state/)             | —     | `SET NOEXEC`/`SET PARSEONLY` pueden contaminar la sesión del pool    | P2   | resuelto   | 2026-12-28 | —          | —       |
| [fix_015](fix_015-approval-capability-dryrun/)     | —     | Cliente sin elicitación: causa explícita y exención de `dryRun`      | P2   | resuelto   | 2026-12-28 | —          | —       |
| [fix_016](fix_016-rolledback-transaction-identity/) | —    | `rolledBack:true` declarado sin comprobar la identidad de la transacción | P1 | resuelto | 2026-12-28 | —          | —       |
| [fix_017](fix_017-dynamic-exec-approval/)          | —     | `EXEC` dinámico con `transaction:false` pasaba sin aprobación        | P2   | resuelto   | 2026-12-28 | —          | —       |

Próximo número libre: **`fix_018`**.

## Convención

- Carpeta `docs/fixes/fix_<NNN>-<slug>/`, con `NNN` de tres dígitos y `slug` en ASCII kebab-case
  (sin fecha: la fecha va en la cabecera). El `README.md` de la carpeta es el reporte y el destino
  de todos los enlaces.
- **Append-only:** un número no se reutiliza ni se renumera. Si un fix se descarta, la carpeta se
  queda con `Estado: descartado` y su motivo.
- El identificador original (`I-9`, `I-11`, …) se conserva en el H1 y en la cabecera para no romper
  búsquedas ni referencias externas.
- Evidencia opcional, dentro de la misma carpeta: `verificacion.md` (comandos y salida) o
  `evidencia/` para capturas y logs largos. Nada de artefactos sueltos en `docs/`.
- Rama `fix_<NNN>-<slug>`, commit `fix(fix_<NNN>): …`, PR con el mismo nombre.

## Estados

`abierto → resuelto → verificado → cerrado`

| Estado       | Significa                                                           |
| ------------ | ------------------------------------------------------------------- |
| `abierto`    | Reportado y reproducible; todavía sin corrección                    |
| `resuelto`   | Código corregido y tests unitarios en verde; aún sin prueba en vivo |
| `verificado` | Probado en vivo (o con `qa:live`) contra un servidor configurado    |
| `cerrado`    | Verificado **y** publicado en un tag de `main`                      |
| `descartado` | No se corrige; el motivo queda escrito en el reporte                |

La cabecera de cada reporte sigue la plantilla [`_template.md`](_template.md). Al abrir un fix
nuevo: copiar la plantilla a `fix_<NNN>-<slug>/README.md`, añadir la fila al índice y crear el
número siguiente.

## Notas

- Estos reportes son **contexto histórico**: documentan un flujo de QA concreto. La verdad
  ejecutable está en `src/`, `test/` y `npm test`.
- Esos reportes quedan fuera del escaneo de nombres de cliente de
  `test/genericity.test.ts` (documentan entornos reales), pero **sí** dentro del de rutas de
  máquina: usa `<repo>` en lugar de una ruta absoluta.
- `test/fix-reports.test.ts` hace cumplir lo anterior: nombre de carpeta, fila en el índice y
  cabecera de estado. Si añades una carpeta y olvidas la fila, `npm test` falla.
