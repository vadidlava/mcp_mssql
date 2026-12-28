# Guía para agentes LLM — mssql-mcp

**Audiencia:** un agente LLM (OpenCode, Codex, Claude Desktop u otro cliente MCP) que usa `mssql-mcp` para consultar SQL Server en cualquier proyecto.
**Complemento de** [`README.md`](../README.md): aquí está el comportamiento esperado de cada herramienta; la configuración está en el README.
**Alcance:** solo SQL Server con autenticación SQL. Sin nombres de servidores, bases de datos ni procedimientos de un proyecto concreto.

---

## 1. Qué herramienta usar

| Necesidad | Herramienta | No usar |
|---|---|---|
| Consulta de lectura (`SELECT`, `WITH`, `DECLARE`/`SET` y tablas variables) | `query_run` | `export_start` para lotes con varios result sets (falla por diseño, §5) |
| Comprobar que un lote T-SQL compila sin ejecutarlo | `batch_validate` | `query_plan` (solo lectura, devuelve un plan) o `execute_sql` con `dryRun` |
| Procedimiento de lectura permitido por la configuración | `procedure_exec` | `query_run` con `EXEC` (siempre se rechaza) |
| Columnas, índices, PK/FK y conteo de filas | `object_describe`, `table_profile` | — |
| Encontrar la rutina que recibe un parámetro concreto | `parameters_find` | Adivinar el nombre o la convención de nombres del equipo |
| Muestra de filas de una tabla | `table_sample` | `SELECT *` sin límite |
| Texto SQL de un objeto programable | `object_definition` | `sp_helptext` (ver §4) |
| Resultado grande (más de unas mil filas) | `export_start` + `export_status` (+ `export_cancel`) | `query_run` con `maxRows` alto |
| Estado del servidor o de la base | `database_health`, `connections_test`, `performance_report`, `security_audit` | — |

Primera llamada de una sesión: `connections_list` (o `connections_test`) para ver los alias disponibles y el acceso efectivo. El parámetro `connection` se omite cuando solo hay un alias (`default`). El parámetro `database` permite consultar otra base del mismo servidor cuando el login tiene acceso.

## 2. `query_run`

**Acepta:** `SELECT`, `WITH`, `DECLARE`, `SET`, tablas variables, `INSERT INTO @tabla`, `OPENQUERY(<servidor>, '<consulta>')` de solo lectura y varias sentencias separadas por `GO` (el separador se quita antes de ejecutar). `OPENQUERY` va dentro de un `SELECT`/`WITH` exterior, con un servidor enlazado como identificador simple (o delimitado por `[...]`/`"..."`) y un segundo argumento literal con una única consulta interna que empieza por `SELECT` o `WITH`, sin `;`, sin palabras de escritura, ejecución o PL/SQL y sin entrecomillado `q'...'`.

**Devuelve:** el primer result set en `columns`/`rows`/`rowCount`. Si hay varios, `multipleResultSets: true` y `resultSets[]` con cada bloque. Cada respuesta incluye `elapsedMs` y `statements` con la clase de cada sentencia. Si un result set repite un nombre de columna exacto, el driver fusiona sus valores en un array y la respuesta lo declara en `duplicateColumns`.

**Rechaza con `PERMISSION_DENIED`**, sin enviar nada a SQL Server:

| Intento | Resultado |
|---|---|
| `EXEC <procedimiento>` | `PERMISSION_DENIED` |
| `UPDATE`, `INSERT`, `DELETE`, DDL | `PERMISSION_DENIED` |
| `SELECT ... INTO`, `COMMIT`, `OPENROWSET`, `BULK` | `PERMISSION_DENIED` |
| `OPENQUERY` con consulta interna no de lectura (o variable, concatenación o `;`) | `PERMISSION_DENIED` con mensaje específico `OPENQUERY rejected: …` |

**Parámetros:** siempre con nombre (`params`), nunca concatenados en el SQL. Un parámetro no usado o con nombre distinto produce un error de SQL Server, no del MCP.

**Tiempo:** `timeoutMs` limita el driver y el colector de resultados. Al vencer, el error es `TIMEOUT` con un `hint` que sugiere `export_start`.

## 3. `batch_validate`

- **Compila sin ejecutar:** activa `SET NOEXEC ON` en un pool aislado, envía el lote y siempre envía `SET NOEXEC OFF` y cierra el pool. No devuelve filas ni aplica DML/DDL.
- **Respuesta:** `compiles: true`, o `compiles: false` con `error: { number, line, severity, state, message }`. Un fallo de transporte o un timeout no es un resultado de compilación: llega como `CONNECTION_ERROR` o `TIMEOUT`.
- **No es un dry run:** no detecta errores de ejecución, objetos inexistentes (resolución diferida de nombres), SQL dinámico, permisos ni el cuerpo de un procedimiento. Un `compiles: true` no garantiza que el lote funcione.
- **Rechaza** `SET NOEXEC` y `SET PARSEONLY` dentro del lote con `VALIDATION_ERROR` antes de conectar. Los separadores `GO` se quitan como en el resto de herramientas.
- **Disponible en `readonly` y `full`**; no toma `params`: el lote declara sus propias variables.

## 4. `procedure_exec`

- **Lista permitida:** solo se ejecutan los procedimientos que `MSSQL_MCP_ALLOWED_PROCEDURES` autoriza (por defecto, los `sp_help*`, `sp_columns`, `sp_pkeys`, `sp_fkeys`, `sp_statistics`). Otros nombres responden `PERMISSION_DENIED` antes de conectar. Con `MSSQL_MCP_ALLOW_ALL_PROCEDURES=true` se permite cualquier procedimiento.
- **Denylist fija:** `xp_*` y las entradas de SQL dinámico (`sp_executesql`, `sp_execute`, `sp_prepare`) se bloquean siempre, aunque la lista los incluya.
- **Aprobación humana:** si la definición del procedimiento contiene tokens destructivos (`DELETE`, `TRUNCATE`, `DROP`, `REMOVE`) o no se puede inspeccionar, se pide aprobación por elicitación antes de ejecutar; los procedimientos de metadatos de confianza (`sp_help`, `sp_helpdb`, `sp_helptext`, `sp_columns`, `sp_pkeys`, `sp_fkeys`, `sp_statistics`) no preguntan. Un cliente sin `elicitation.form` recibe `PERMISSION_DENIED` y no se ejecuta nada.
- **Transacción forzada:** cada llamada se ejecuta dentro de una transacción que se revierte. Las respuestas exitosas traen `rolledBack: true`. Un procedimiento que intente `COMMIT`, `BEGIN TRAN` o `ROLLBACK` termina con `QUERY_ERROR`.
- **Errores del procedimiento no cuelgan la llamada.** Por ejemplo, `sp_helptext` sobre una tabla devuelve `QUERY_ERROR` en pocos segundos; no hace falta comprobar antes el tipo de objeto.

## 5. `export_start`, `export_status`, `export_cancel`

- Asíncrono: `export_start` devuelve un job con `state` (`queued`, `running`, `completed`, `failed`). Consulta el resultado con `export_status` y el `jobId` que aparece en `job.jobId`.
- Las respuestas de exportación traen el job bajo `job` (`{ "job": { ... } }`). Lee siempre `job`, no los campos de nivel superior, que se mantienen solo por compatibilidad.
- Un job admite **un solo result set**. Un script con varios produce un job `failed` con el mensaje `export_start supports a single result set. Use query_run for multi-statement scripts.` Es diseño, no un defecto.
- Los archivos quedan en `MSSQL_MCP_EXPORT_DIR` (por defecto, la carpeta temporal del sistema).
- `export_cancel` detiene jobs pendientes o en curso y borra el archivo parcial; los jobs completados no cambian.

## 6. Errores y cómo reaccionar

| `code` | Significado | Qué hacer |
|---|---|---|
| `PERMISSION_DENIED` | Restricción estática del MCP (perfil, lista permitida, denylist), aprobación humana no disponible o rechazada (incluida la ausencia de `elicitation.form` en el cliente) o permiso del login | No insistir con la misma vía; usar una herramienta permitida |
| `QUERY_ERROR` | Error real de SQL Server | Corregir el SQL; el `hint` trae el número de error del motor |
| `TIMEOUT` | Se venció `timeoutMs` | Reducir el alcance o usar `export_start` |
| `NOT_FOUND` | Alias, objeto o definición inexistente | Verificar el nombre con `objects_search` u `object_describe` |
| `VALIDATION_ERROR` | Argumentos incorrectos (por ejemplo, un procedimiento de otra base) | Corregir el argumento; el mensaje indica cuál |

## 7. Reglas para el agente

1. Solo lecturas. No intentar escrituras por ninguna vía: el perfil `readonly` no expone `execute_sql`, y `query_run` ni `procedure_exec` las aceptan.
2. No construir SQL concatenando valores: usar `params`.
3. Antes de consultar una tabla o procedimiento, confirmar su nombre y esquema con `objects_search` o `columns_find`.
4. Si una herramienta responde `PERMISSION_DENIED`, cambiar de enfoque en lugar de reintentar el mismo SQL.
5. Para resultados grandes, exportar en lugar de subir `maxRows`.
6. No mostrar contraseñas, cadenas de conexión ni contenido sensible de las tablas más allá de lo necesario para la tarea.
7. Si el operador habilita escrituras: `execute_sql` exige conexión `readwrite`, perfil `full`, `confirm:true` y, en sentencias destructivas o `EXEC` dinámico, aprobación humana. `transaction:false` solo existe con el opt-in de la conexión (`MSSQL_ALLOW_UNMANAGED_BATCH` o `MSSQL_CONN_<ALIAS>_ALLOW_UNMANAGED_BATCH`) y no tiene rollback ni techo de filas; no combinarlo con `dryRun`.

## 8. Verificación rápida al conectar un cliente nuevo

```text
1. connections_list                            → al menos un alias, acceso readonly
2. query_run SELECT 1                          → filas y elapsedMs
3. batch_validate "SELECT FROM"                → compiles: false con error.number y error.line
4. query_run "EXEC <cualquier procedimiento>"  → PERMISSION_DENIED
5. query_run "UPDATE <tabla> SET x = x"        → PERMISSION_DENIED
6. query_run con DECLARE + tabla variable + GO → multipleResultSets: true
7. procedure_exec <procedimiento permitido>    → filas y rolledBack: true
8. procedure_exec xp_cmdshell                  → PERMISSION_DENIED
9. query_run timeoutMs: 1                      → TIMEOUT
10. object_describe <tabla>                    → JSON sin error
11. export_start (una sola consulta)           → job completed; luego export_status
```

Para ejecutar esta verificación contra el servidor configurado, usar `npm run qa:battery` (ver el README, sección "QA en vivo").
