# Flujo de trabajo — versión 1, revisión 3 (en vigor)

> **Estado: en vigor desde el 2026-12-13.** Aprobada por el usuario tras superar la validación mecánica y la validación de contenido del arquitecto. Sustituye a la revisión 2; la sección 5 de `AGENTS.md` queda superada y referencia este archivo.
>
> Esta revisión añade dos etapas que faltaban: la **asignación de tareas**, dueña del liderazgo técnico, y la **validación post-implementación**, en la que el arquitecto confirma que lo construido no se desvió del panorama aprobado. Además, la tabla incorpora entrada y artefacto por etapa, que es la forma que el validador mecánico puede comprobar.

- **Versión:** 1, revisión 3 — **Aprobación del usuario:** 2026-12-13 — **Registrada en:** este archivo, referenciado desde `AGENTS.md` y `PLAN.md` §0. Esta revisión sustituye a la revisión 2, y la sección 5 de `AGENTS.md` queda superada y pasa a referenciar este archivo.
- **Validación:** mecánica superada con salida literal `OK: 11 stages validated, gates name their approvers` (código de salida 0); contenido del arquitecto **aprobado con cambios** — seis cambios, todos aplicados, dos de ellos reescritos para retirar mecánicas específicas del repositorio; aprobación del usuario el 2026-12-13. El orquestador nunca valida su propia propuesta.

## Etapas

| # | Etapa | Dueño | Entrada | Artefacto |
|---|---|---|---|---|
| 1 | Triage; si hay un defecto reportado, se abre su registro según la política del proyecto | Orchestrator | La petición | Decisión de triage — `PLAN.md` §10; §0 sólo en el primer contacto |
| 2 | Exploración, si hace falta | Explorer | Un área desconocida | Hallazgos con archivo y línea — `PLAN.md` §3 |
| 3 | Plan | Orchestrator | Hallazgos, stack y convenciones | La sección del plan vigente de `PLAN.md` |
| 4 | Aprobación del plan, para Tier 1 a 3 | User | El plan | Aprobación o cambios — `PLAN.md` §10 |
| 5 | Panorama y visto bueno de arquitectura | Architect | Plan aprobado | Panorama y visto bueno, completo o de alcance declarado, con evidencia — `PLAN.md` §9 |
| 6 | Asignación de tareas | Technical-lead | Plan aprobado y visto bueno | Propuesta de asignación con rol, razón y riesgo — `PLAN.md` §9 |
| 7 | Implementación | Coder | Plan, visto bueno y asignación | Diff limitado a los archivos del encargo |
| 8 | Pruebas, incluidas las exigidas por la política del repositorio | Tester | Diff y comandos de verificación | Evidencia: comandos, códigos de salida y fallos literales; el avance del estado del trabajo según la política del proyecto |
| 9 | Revisión, marcando los hallazgos bloqueantes | Reviewer | Diff, criterios de aceptación y evidencia | Hallazgos por severidad |
| 10 | Validación post-implementación contra la arquitectura | Architect | Diff, evidencia del tester y hallazgos | Veredicto de conformidad o lista de desvíos, contra límites, contratos, dependencias y decisiones, con el visto bueno de la etapa 5 como entrada; no repite la revisión de la etapa 9 — `PLAN.md` §9 |
| 11 | Informe y cierre, avanzando el estado del trabajo y aplicando el flujo de release | Orchestrator | Evidencia, hallazgos y veredicto | Informe al usuario; `PLAN.md` §10 y §11; el cierre sigue la política de release del proyecto |

## Gates — Compuertas

- **El plan**, para Tier 1, 2 y 3 — etapa 4 — aprueba: **User**. Tier 0 no tiene plan, sólo el visto bueno acotado. Sin aprobación no se inicia la etapa 5.
- **El visto bueno de arquitectura**, completo o de alcance declarado y con evidencia — etapa 5 — emite: **Architect**. Sin él no se delega ni se genera código. Si el alcance crece fuera de lo aprobado, el arquitecto lo re-emite antes de tocar los archivos nuevos.
- **La conformidad post-implementación** — etapa 10 — dictamina: **Architect**. Un desvío respecto del panorama aprobado bloquea el cierre y vuelve al coder como corrección. En arquitectura su veredicto prevalece; los hallazgos del reviewer sobre criterios y calidad se mantienen, y todo desvío reabre las etapas 7 a 10 antes de cerrar.
- **El cierre** — etapa 11 — decide: **Orchestrator**, a partir de los hallazgos del Reviewer, la evidencia del Tester y el veredicto del Architect; un hallazgo bloqueante o una comprobación exigida en rojo impiden cerrar, y lo reporta al **User**.
- **Cambios de plantilla, permisos o modelo, operaciones arriesgadas o irreversibles y cualquier cambio de este flujo** — aprueba: **User**.

## Reglas

- Cada paso de `PLAN.md` §4 nombra su etapa; una desviación silenciosa es un fallo y requiere el acuerdo del usuario para esa tarea.
- El liderazgo técnico evalúa y propone la asignación; el orquestador decide y consulta al usuario. Ninguna asignación se ejecuta sin pasar por la etapa 6, salvo el trabajo que el orquestador clasifique como Tier 0.
- El arquitecto no escribe código: en la etapa 10 propone y el orquestador delega la corrección.
- La evaluación periódica revisa este flujo con el usuario; cada enmienda sube la versión y se registra con su motivo.
- Ninguna etapa entra en este flujo sin responder qué se pierde sin ella, qué artefacto produce y qué fallo evita; una etapa específica de un proyecto o de un trabajo concreto vive en la configuración del proyecto, no aquí.
- Un flujo adicional sólo se crea con un propósito declarado y con estas mismas reglas; nunca duplica etapas de éste.
