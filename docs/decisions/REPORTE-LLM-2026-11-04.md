# Reporte para el LLM que modifica el MCP — 2026-11-04

**Para:** LLM/desarrollador que continúe los cambios en `mssql_mcp`.
**Alcance:** servidor MCP de propósito general para SQL Server. El producto no contiene características de un cliente ni de un equipo. Visor_FE y los servidores de laboratorio son configuración de cliente y de pruebas QA.
**Este documento reemplaza** cualquier instrucción de `HANDOFF-2026-10-28.md` o `PENDIENTES-2026-10-28.md` que contradiga lo de aquí. Esos documentos son históricos.

---

## 1. Decisiones vigentes

- **Autenticación: solo login SQL** (`MSSQL_AUTH=sql`, valor por defecto). No se amplía ni se prueba la autenticación de Windows (`msnodesqlv8`). El código de Windows auth puede seguir existiendo, pero no se toca por ahora.
- **Sin dependencias nativas** (Smart App Control bloquea DLL de `pymssql`). Solo JavaScript puro con `mssql`/`tedious`.
- **Perfil `readonly` por defecto.** `execute_sql` no se registra en `readonly`. No se habilitan escrituras en las bases de laboratorio desde este MCP. Las escrituras, si algún día se necesitan, van en una entrada aparte (`mssql-write`).
- **No cambiar nombres de herramientas existentes** (`query_run`, `procedure_exec`, `export_start`, …). Se pueden ampliar comportamientos, no renombrar.
- **Los mensajes de error son API:** código estable (`PERMISSION_DENIED`, `TIMEOUT`, `NOT_FOUND`, …) y texto claro.
- **Propósito general.** `src/`, `scripts/`, `test/`, `.env.example` y `docs/README.md` no contienen nombres de bases, servidores, tablas, procedimientos, logins ni proyectos de un equipo. Valores por defecto, ejemplos y textos de error son neutrales (`dbo.usp_example`, `mydb`). `test/genericity.test.ts` lo verifica en `npm test`. Los valores de un equipo viven solo en la configuración del cliente (`opencode.json`, variables de entorno).
- **Pruebas QA.** La batería (`scripts/mcp-battery.mjs`) y `scripts/qa-live-checks.mjs` forman parte de las pruebas del subagente QA. Están documentadas en `docs/README.md`, sección "QA en vivo".
- **Allowlist de procedimientos (opción A+B).** La allowlist (`MSSQL_MCP_ALLOWED_PROCEDURES`) solo limita `procedure_exec` y viene cerrada por defecto. La lectura de objetos, incluidos los procedimientos (`objects_search`, `object_definition`, `object_dependencies`), no depende de ella. Para ejecutar procedimientos fuera de la lista, el operador activa `MSSQL_MCP_ALLOW_ALL_PROCEDURES=true`; por defecto está desactivado. Un cliente que necesite ejecutar otros procedimientos debe listarlos en su configuración. La denylist (`xp_*`, SQL dinámico como `sp_executesql`, `sp_OA*`) es permanente: `MSSQL_MCP_ALLOW_ALL_PROCEDURES` no la abre. `dbo.xp_cmdshell` responde `PERMISSION_DENIED` con o sin la variable.

## 2. Estado verificado (2026-11-04)

Todo lo siguiente se ejecutó en la sesión de verificación. Nada se afirma sin evidencia.

| Comprobación | Resultado |
|---|---|
| `npm run typecheck` | Limpio |
| `npm run format:check` | Limpio |
| `npx vitest run` | 122 de 122 pruebas en 14 archivos, sin base de datos (incluye `test/genericity.test.ts`) |
| `npm run build` | Limpio |
| `npm run qa:live` | 18 de 18 PASS en `mssql` y `mssql-certi` |
| `npm run qa:battery` con `MSSQL_QA_TABLE=Po_hdr` y `MSSQL_QA_PROCEDURE=spSel_catParametro` | 66 de 66 PASS (22 positivos y 11 negativos por servidor). `mslearn` se omite por ser remoto. |
| `npm run qa:battery` sin variables de tabla y procedimiento | 26 PASS y 7 SKIPPED en `mssql`, cada uno con su motivo |
| Herramientas expuestas en `readonly` (`tools/list`) | 25; `execute_sql` no aparece |
| `connections_test` | OK en ambos servidores, `encrypt=true`, `trustServerCertificate=true` |

**Batería en vivo.** Se ejecuta por protocolo MCP (stdio), solo con lecturas y con casos negativos que el guard rechaza. Sus objetos (tabla y procedimiento) vienen de variables de entorno; no hay nombres fijos en el script. Los servidores vienen de `opencode.json`.

**Corrección de la versión anterior de la batería.** La versión que vivía en `%TEMP%` fallaba 4 de 32 casos por cuatro causas: dos errores del script (P21 pasaba `tables` como texto y P22 leía `state` en el nivel equivocado), una expectativa mal escrita (N08 esperaba `TOOL_NOT_FOUND` y el MCP responde el error de protocolo `-32602`) y un defecto real (N06, `master.dbo.xp_cmdshell` devolvía `VALIDATION_ERROR`). Los tres primeros ya están corregidos en `scripts/mcp-battery.mjs`. N06 se corrigió en el código (tarea 2) y pasa tras recompilar.

**Rendimiento observado.** Consultas típicas de 80 a 1 200 ms. `table_profile` sobre una tabla de unas 369 mil filas tardó entre 7,7 y 12,1 s. El timeout de consulta configurado en los clientes es de 300 s, así que no hay fallo, pero conviene documentarlo.

## 3. Riesgo de seguridad conocido

El login de la base de laboratorio tiene CONTROL sobre la base. **La restricción de solo lectura la hace únicamente el MCP** (`guard.ts` y `procedure.ts`). Si el guard tuviera un hueco, el login podría escribir.

- Esto es aceptable para desarrollo y certificación mientras el MCP sea el único cliente.
- Para uso general se necesita un login SQL dedicado de solo lectura: `db_datareader` + `VIEW DEFINITION` + `VIEW DATABASE STATE`. Hay un borrador en `docs/03-base-datos/_setup/01-login-readonly.sql` (en Visor_FE; no verificado desde este repo).
- **Crear ese login requiere aprobación explícita** de quien administra la base, y debe ejecutarlo `sql-server-senior` o un DBA. Este MCP no debe crear logins por su cuenta.
- No guardar contraseñas en código, documentación ni logs. El logger ya redacta claves sensibles, pero no el contenido arbitrario de strings.

## 4. Restricciones de trabajo

1. Solo `SELECT`, metadatos y `EXEC` de procedimientos permitidos por allowlist, siempre con rollback.
2. No ejecutar escrituras contra bases de laboratorio, certificación ni producción durante pruebas. Las pruebas de escritura solo se hacen contra una base desechable (`test/integration/**` con `MSSQL_TEST_ALLOW_WRITES=1`).
3. No usar bases compartidas, de producción ni de laboratorio en pruebas de integración.
4. Antes de dar un cambio por terminado: `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build`, `npm run qa:live` y `npm run qa:battery`.
5. No editar `dist/` a mano. Después de `npm run build`, recargar los clientes (en OpenCode: `/reload`) y confirmar que el inventario de herramientas corresponde al `dist/` nuevo.

## 5. Estado de las tareas

**1. Allowlist genérica (P1). Hecha.**
- `src/core/config.ts`: el valor por defecto ya no incluye `spSel_*`. Queda `sp_help`, `sp_helpdb`, `sp_helptext`, `sp_columns`, `sp_pkeys`, `sp_fkeys`, `sp_statistics`.
- Ejemplos y textos de error en `src/features/data/tools.ts`, `contracts.ts` y `procedure.ts` usan `dbo.usp_example`.
- Tests y fixtures usan `usp_*` y `mydb`. `test/config.test.ts` comprueba que el valor por defecto no contiene `usp_*`.

**2. Orden de validación en `procedure_exec` (P2). Hecha.**
- En `src/features/data/procedure.ts`, la denylist (`xp_*`, SQL dinámico) se comprueba antes que el nombre de base de datos.
- Tests en `test/services.test.ts`: `master.dbo.xp_cmdshell` y `dbo.xp_cmdshell` → `PERMISSION_DENIED`; un procedimiento fuera de la allowlist → `PERMISSION_DENIED`.

**3. Forma de respuesta de exportación (P3). Decidido: opción D (transición).**
- `export_start`, `export_status` con `jobId` y `export_cancel` devuelven el job bajo `job`, y además copian los mismos campos en el nivel superior por compatibilidad. La lista devuelve `{ jobs }`.
- Las copias del nivel superior se eliminarán en una versión posterior. Documentado en `docs/README.md`, sección "Exports", y en las descripciones de las herramientas que lee el LLM.
- Motivo: el consumidor puede ser cualquier LLM o cliente, y no todos son verificables desde este repo.

**4. Instalación independiente de la ruta (P3). Fuera de alcance por decisión del equipo.**
- `package.json` ya define `bin: mssql-mcp`. Falta documentar y probar `npm install -g` (o `npm pack`).

**5. Documentación histórica (P3). Decidido: se conserva.**
- `docs/history/HANDOFF-2026-10-28.md`, `docs/history/PENDIENTES-2026-10-28.md`, los reportes de `docs/fixes/` y `docs/history/CAPACIDADES-AGENTES-2026-10-29.md` describen el uso del MCP por un flujo concreto de QA. Se conservan como contexto de ese flujo. No afectan al propósito general mientras `src/` y `scripts/` no los usen.
- `AGENTS.md` marca como históricos `HANDOFF`, `PENDIENTES` y `CAPACIDADES-AGENTES`. Los demás documentos siguen la misma lógica: son contexto de uso, no reglas del producto.

**6. Batería en vivo dentro del repositorio (P2). Hecha.**
- `scripts/mcp-battery.mjs` (`npm run qa:battery`): objetos por variables de entorno (`MSSQL_QA_SCHEMA`, `MSSQL_QA_TABLE`, `MSSQL_QA_PROCEDURE`); casos sin su variable se omiten con motivo.
- `scripts/qa-live-checks.mjs` (`npm run qa:live`): ampliado y renombrado por comportamiento (por ejemplo, "performance_report waits returns a numeric percent") en lugar de por ticket.
- Regla de solo lectura: `UPDATE`, `DELETE`, `EXEC` y `SELECT INTO` aparecen solo como texto que el guard rechaza (`WHERE 1 = 0` o consultas sin efecto). Nada se ejecuta.

**7. Rendimiento de `table_profile` (P4, opcional). Fuera de alcance por decisión del equipo.**
- Documentado en la sección 2. Falta valorar muestreo por defecto. No es un defecto.

**Pendiente fuera de este repositorio o sin decidir:**
- `opencode.json` (raíz) se conserva como configuración de los servidores de pruebas QA. Está documentado en `docs/README.md`. No está en `.gitignore`: si el repo se versiona, la configuración queda publicada.
- `.opencode/agents/qa.md` (agente QA, ignorado por git): sin decisión de ubicación. Sus textos todavía citan `VisorFE` y los servidores del laboratorio.

## 6. Criterios de aceptación generales

- `npm run typecheck`, `npm run format:check`, `npm run build` y `npm test` sin errores (122 pruebas en 14 archivos).
- `npm run qa:live` sin fallos (18 de 18).
- `npm run qa:battery` sin fallos contra `SDD2010177` y `SCD2010177`, con las variables de tabla y procedimiento del laboratorio.
- `mssql-mcp` arranca sin variables de cliente y responde `initialize`.
- Ninguna herramienta nueva ni renombrada.
- Ningún cambio en `dist/` escrito a mano.
- `test/genericity.test.ts` pasa.

## 7. Pendientes fuera de este repositorio

- Login SQL de solo lectura: requiere aprobación y ejecución por un DBA (ver §3).
- Configuración de clientes (Visor_FE `.opencode/opencode.jsonc`): contiene la contraseña de desarrollo en texto plano. Es local, ignorado por git, y se aceptó así para entorno de desarrollo. No copiar esa configuración a archivos versionados.
- Agente `sql-server-senior` en Visor_FE: sus permisos y documentación todavía mencionan `execute_sql` para lecturas. Hay que actualizarlos a `query_run`.

---

## 8. Actualización 2026-11-10 — versionado y rutas

- `opencode.json` **queda versionado** en el repo. Contiene los alias `mssql` y `mssql-certi`
  apuntando a entornos de prueba aislados y en `readonly`; la contraseña sigue siendo
  `{env:MSSQL_PASSWORD}` y nunca se escribe en el archivo. Si la variable no existe, la conexión se
  rechaza con `CONFIG_ERROR` al construirla (`ConfigLoader.requiredSecret`): no hay intento de
  autenticación con contraseña vacía ni se registra el valor.
- Decisión del equipo: publicar los nombres de host, base y login de esos entornos aislados se
  acepta como riesgo. Son valores de configuración de cliente, no del producto; `src/`, `scripts/`,
  `test/`, `.env.example` y `docs/README.md` siguen siendo neutros.
- Rutas **relativas**: ambos servidores usan `"command": ["node", "dist/index.js"]` con
  `"cwd": "."`. Ya no se apunta a la copia antigua del proyecto; el proceso arranca el `dist/` de
  este repo, que es el que `scripts/qa-live-checks.mjs` informa como `distLastWrite`. Requisito:
  `npm ci && npm run build` antes de conectar el MCP.
- `.opencode/` sigue ignorado por git: los subagentes son herramientas locales.
- `test/genericity.test.ts` se amplía con una regla de rutas de máquina (rutas absolutas del perfil
  personal y de la carpeta Documents) para que la estandarización no se degrade.
- Los reportes de issue se reorganizan en `docs/fixes/`: una carpeta `fix_<NNN>-<slug>` por defecto
  reportado, con índice en `docs/fixes/README.md`, plantilla `_template.md` y estados
  `abierto → resuelto → verificado → cerrado`. La numeración es retroactiva (I-9..I-13 →
  `fix_001`..`fix_005`) y append-only. El barrido de rutas de máquina pasa a recorrer `docs/**`.
- Los dos puntos que este informe dejaba abiertos (líneas 91-92) quedan resueltos por lo anterior.

