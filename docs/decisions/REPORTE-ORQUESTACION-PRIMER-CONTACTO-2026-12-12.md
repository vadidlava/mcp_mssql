# Reporte de diagnóstico — orquestación del primer contacto (2026-12-12)

## 1. Título y alcance

Diagnóstico del primer contacto del orquestador **v44** en el proyecto `mcp_mssql`, con fecha **2026-12-12**.

El orquestador v44 es la definición primaria del arnés que detecta el sistema de trabajo del repositorio, evalúa al equipo, registra el estado en `PLAN.md` y delega trabajo a subagentes especializados; no escribe código de producto.

Este documento es un diagnóstico para otro agente que deba retomar la coordinación. No es un plan de trabajo, no es un registro de defectos del producto y no sustituye la coordinación vigente, que vive en `PLAN.md`.

Todo lo aquí descrito se obtuvo por lectura de archivos del repositorio y por la evidencia registrada en `PLAN.md`. Salvo los dos comandos de la sección 5, nada se ejecutó.

## 2. Resumen

El primer contacto **no se completó**. La causa inmediata fue un **bloqueo procedimental**: se exigía validar el primer encargo del tester antes de poder enviárselo, sin que existiera una ruta de arranque autorizada para ese primer envío.

- **No hubo rechazo del tester.** El tester nunca declinó un encargo.
- **El primer envío no ocurrió.** El orquestador no llegó a despachar el primer encargo; por tanto, no existe ejecución que medir en ese punto.
- Los dos validadores de la sección 5 sí se ejecutaron después, mediante una excepción limitada aprobada por el usuario, y ambos devolvieron exit 0.
- Esos dos exit 0 no cierran el primer contacto ni aprueban el flujo de trabajo.

## 3. Cronología de hitos

1. **Detecciones.** El orquestador detectó el sistema de trabajo del repositorio y las capacidades declaradas por los agentes mediante lectura de archivos y listados.
2. **Evaluación registrada.** La evaluación del equipo quedó registrada en `PLAN.md`, sección 9, con un veredicto por rol y la asignación del equipo para la tarea.
3. **Bloqueo por validación previa sin ruta de arranque.** La regla exigía validar cada encargo con el tester antes de despacharlo, incluido el primer encargo dirigido al propio tester; no había excepción registrada. El orquestador no despachó.
4. **Petición indebida al usuario y su retirada.** El orquestador pidió al usuario ejecutar los validadores de `PLAN.md`, sección 6. Esa petición no resolvía el bloqueo de envío y fue retirada cuando el usuario preguntó por qué se le pedía.
5. **Aprobación del encargo fijo.** El usuario aprobó una excepción limitada: una verificación fija del tester, de solo lectura, con comandos exactos y sin edición, red, tests de aplicación ni nueva delegación.
6. **Ejecución de los dos validadores con exit 0.** El tester ejecutó los dos comandos locales de la sección 5 y devolvió sus salidas literales y exit 0.
7. **Detección de defectos en validadores y en la descripción de un rol.** Se identificaron el contador obsoleto del validador de evaluación (FC-06a), el mensaje de éxito equívoco del validador del sistema de trabajo (FC-06b) y la activación del tester descrita solo para después del coder (FC-07).
8. **Corrección del texto del tester y relectura.** Con aprobación explícita del usuario se corrigió la descripción e instrucción del tester para cubrir los dos puntos de uso; se releyó el archivo corregido. No se probó en ejecución.

## 4. Tabla de bloqueos

| ID | Bloqueo | Estado |
|---|---|---|
| FC-01 | Validación circular: el primer encargo del tester debía validarse antes de enviarse. | **Desbloqueado para el encargo fijo.** La excepción aprobada permitió la verificación local; la validación previa sigue vigente para encargos ordinarios. |
| FC-02 | Verificación trasladada al usuario: se le pidió ejecutar validadores que no resolvían el bloqueo. | **Petición retirada.** El tester ejecuta; el usuario decide sobre alcance o reglas. |
| FC-03 | Capacidades efectivas parcialmente verificadas: no se midieron shell, modelo del hijo ni el resto de permisos. | **Parcial.** Lo observado y lo declarado se mantienen separados. |
| FC-04 | Primer contacto sin cerrar: no hay flujo aprobado ni archivo raíz de instrucciones del proyecto. | **Pendiente.** Requiere mapeo del flujo, validación de arquitecto y decisión del usuario. |
| FC-05 | Conflicto Tier 0 con el coder: se le pide verificación, pero su definición deniega shell y reserva la suite al tester. | **Diferido.** Resolver antes de una tarea Tier 0, sin ampliar permisos por defecto. |
| FC-06a | Contador obsoleto del validador de evaluación: leyó `0` en lugar del `1 / 10` vigente. | **Abierto.** El validador no se modificó. |
| FC-06b | Mensaje de éxito que sugiere un flujo aprobado inexistente. | **Abierto.** El validador no se modificó. |
| FC-07 | Activación del tester mal descrita: anunciaba solo la verificación posterior al coder. | **Texto corregido y releído**, sin prueba de ejecución. |
| FC-08 | Requisitos de tests ausentes en este checkout: `test/docs.test.ts` exige un `AGENTS.md` raíz y `test/genericity.test.ts` un `opencode.json` raíz. | **Observado por lectura.** No se ejecutó la suite. |
| FC-09 | Validador de briefs que trunca rutas con segmentos con guion y omite citas con segmentos iniciales punteados. | **Observado.** Corrección fuera del alcance autorizado. |

## 5. Evidencia ejecutada

Los dos comandos siguientes se ejecutaron desde la raíz del repositorio, por el tester, sin ediciones, instalaciones, red ni tests de aplicación.

| Comando exacto | Exit | Salida literal |
|---|---:|---|
| `python3 .agents/skills/evaluate-team/scripts/validate-evaluation.py PLAN.md` | 0 | `OK: section 9 present, 5 verdict line(s), team assigned, next trigger set, sequence entry present, periodic trigger 10 delegated tasks, 0 delegations since last evaluation` |
| `python3 .agents/skills/adopting-work-system/scripts/check-work-system.py PLAN.md` | 0 | `OK: section 0 links the work system and the agreed workflow` |

Los dos códigos 0 prueban que los comandos se ejecutaron, **no** que el flujo esté aprobado ni que el contador vigente se haya validado. La segunda salida menciona un «flujo acordado» aunque `PLAN.md`, sección 0, declara que no hay ninguno en vigor; la primera imprime un contador histórico (`0`) distinto del vigente registrado en `PLAN.md`, sección 10 (`1 / 10`). Ambas discrepancias están registradas como FC-06a y FC-06b.

## 6. Hallazgos del repositorio

Se separan de los hallazgos de orquestación. **Nada de esta sección se ejecutó: son lecturas.**

- No se encontró `package-lock.json` en la raíz de este checkout, aunque la documentación prescribe `npm ci`.
- `fix_006` y `fix_007` figuran sin release en el índice `docs/fixes/README.md`, mientras que sus cambios aparecen bajo `0.1.1` en el changelog.
- `test/docs.test.ts` requiere un `AGENTS.md` en la raíz y `test/genericity.test.ts` requiere un `opencode.json` en la raíz; ninguno de los dos existe en este checkout. Por ello la suite no puede pasar aquí por razones ajenas a la orquestación.
- La ausencia del lockfile y de esos dos archivos raíz se comprobó por lectura del árbol de archivos, no por ejecución de comandos.

## 7. Causa raíz

1. **Regla de validación previa sin ruta de arranque.** Se exigía validar el primer encargo con el tester antes de enviarlo, sin excepción registrada para el primer envío; el procedimiento se bloqueaba a sí mismo.
2. **Activación del tester incompatible con la verificación de primer contacto.** La definición del tester describía su activación solo después de que el coder terminara, mientras la verificación inicial debía ocurrir antes de cualquier implementación.
3. **Traslado de trabajo de verificación al usuario.** Ante el bloqueo, el orquestador derivó al usuario la ejecución de validadores de rutina en lugar de reportar el límite y pedir una decisión de alcance.
4. **Validadores que no distinguen registro válido de flujo aprobado ni leen el contador más reciente.** Uno confunde la presencia de un registro con la aprobación de un flujo; el otro lee la primera entrada histórica en vez de la última.
5. **Validadores que fallan al resolver sus propias citas.** El validador de briefs trunca rutas cuyo primer segmento contiene un guion y omite citas cuyos segmentos empiezan con punto, produciendo falsos fallos y omisiones silenciosas.

## 8. Lo que no se pudo verificar

- La identidad del shell utilizado en la ejecución.
- El modelo efectivo del subagente hijo (solo consta el modelo declarado, sin override).
- Los permisos efectivos distintos de los declarados.
- Causas a nivel de proveedor o de modelo que pudieran afectar la ejecución.
- Los tags publicados del producto.
- La presencia del lockfile en otra rama del repositorio.

Estos puntos se mantienen como desconocidos; las declaraciones de permisos o de modelo no se tratan como evidencia de ejecución.

## 9. Recomendaciones

1. **Mantener el encargo fijo limitado a validadores locales**, con comandos exactos, sin edición, red, tests de aplicación ni nueva delegación.
2. **Prohibir trasladar verificaciones de rutina al usuario**; el usuario decide sobre cambios de alcance o reglas, no ejecuta validadores.
3. **Alinear la activación del tester con los dos puntos de uso**: verificación fija antes de implementar y verificación posterior a una fase del coder, ambas con rol de solo evidencia.
4. **Corregir los tres validadores citados** —contador de evaluación, mensaje del sistema de trabajo y resolución de citas del validador de briefs— con pruebas de regresión de una sola mutación por caso.
5. **Cerrar el primer contacto** creando el archivo raíz de instrucciones del proyecto y validando el flujo con arquitecto y usuario antes de marcarlo en vigor.
6. **Resolver la asignación de Tier 0** antes de delegar cualquier tarea de esa categoría, sin ampliar permisos por defecto.
7. **Obtener evidencia de proveedor antes de atribuir un bloqueo al arnés**: registrar el proveedor y el modelo resueltos por sesión, los errores de proveedor y las interrupciones a mitad de herramienta; sin esa evidencia, una causa declarada se registra como declarada, nunca como causa medida.

## 10. Anexo

- Las salidas completas y los códigos de salida de los validadores constan en `PLAN.md`, sección 6; este documento las transcribe sin alterarlas.
- La versión revisada de la definición del tester **aún no se probó en ejecución**: la corrección se comprobó solo por relectura, y los dos exit 0 corresponden a la definición anterior.
- Los identificadores FC-01 a FC-09 corresponden al registro consolidado de `PLAN.md`, sección 9.

## 11. Causa declarada por el usuario: arnés y modelos de OpenAI

El usuario declaró el **2026-12-12** que los bloqueos repetidos de la sesión fueron un problema del arnés con modelos de OpenAI. Esta sección registra esa declaración con el estado **declarado, no verificado por el orquestador**: no se midió el proveedor ni el modelo efectivo de ninguna sesión, y esta sección no convierte lo declarado en hecho medido.

La declaración **no explica** cuatro de los bloqueos registrados. FC-06a (contador obsoleto del validador de evaluación), FC-06b (mensaje de éxito equívoco del validador del sistema de trabajo) y FC-09 (resolución de citas del validador de briefs) son defectos demostrables en el código de los validadores. FC-01 es un bloqueo procedimental de la regla de validación previa. Ninguno de los cuatro depende del proveedor ni del modelo.

La evidencia que resolvería la pregunta sería: el proveedor y el modelo realmente resueltos por sesión; los códigos de error devueltos por el proveedor, como límite de tasa o errores de servidor; y si algún turno se interrumpió a mitad de una herramienta. Esa evidencia se buscaría en los registros locales del arnés, bajo `~/.local/share/opencode/log/`.

Una primera búsqueda de solo lectura en ese directorio no encontró errores de proveedor para esta sesión. Esa ausencia **no permite concluir nada**: no distingue entre un problema del arnés, un registro incompleto y una causa distinta.

### 11.1 Estado corregido: sostenido por el almacén de sesiones, con límites

El origen de la afirmación sigue siendo la declaración del usuario del **2026-12-12**; lo que cambia es su estado. Tras revisar el almacén de sesiones en `~/.local/share/opencode/opencode.db`, la declaración pasa de **declarado, no verificado por el orquestador** a **sostenido por el almacén de sesiones, con límites**: el registro local respalda el relato, pero no basta para fijar la causa exacta.

Evidencia recogida en el almacén:

- La sesión `ses_d9441e413ffeEiC6aqvNdjkALx` contiene mensajes de agente con el rol `orchestrator`, registrados con `providerID` `openai`, id de modelo `gpt-6.2-sol` y variante `high`.
- Varios de esos mensajes tienen `content` vacío y `finish` `stop`: ni texto ni llamada a herramienta, pese a haber gastado tokens. Dos casos concretos registran salida 145 con razonamiento 367, y salida 105 con razonamiento 77.
- En la misma sesión, al menos un mensaje tiene `finish` `tool-calls`, de modo que las herramientas funcionaron de forma intermitente y no estuvieron caídas en todo momento.
- Cada mensaje vacío lleva un identificador `native.responseId`, por lo que el proveedor sí respondió y la ausencia está en el contenido de la respuesta.

Con ese registro **no puede distinguirse** entre una respuesta vacía del proveedor, una petición truncada y una negativa del modelo a emitir herramientas. La evidencia sostiene que hubo turnos vacíos con el proveedor de OpenAI actuando, no cuál de esas tres causas los produjo.

Corrección de la afirmación anterior sobre la configuración: la configuración global no declara un bloque de OpenAI, pero el proveedor está disponible mediante la credencial OAuth registrada el **2026-12-11**. La ausencia del bloque en la configuración no equivale a ausencia del proveedor.

Los cuatro bloqueos de la primera parte de esta sección siguen siendo independientes del proveedor: FC-06a, FC-06b, FC-09 y FC-01 no dependen del proveedor ni del modelo, y esta evidencia no los explica.
