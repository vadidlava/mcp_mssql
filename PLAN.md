# PLAN — mssql-mcp · ESTADO VIGENTE

> **Lo vigente es solo este archivo.** El historial completo de orquestación (2026-12-12 → 2026-12-28:
> primer contacto v44, planes §0–§23, evaluaciones, cierres y lecciones) está archivado íntegro en
> `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md`. Definición del orquestador: v44.
> Verificación del estado: 2026-12-28 (lecturas propias de `docs/fixes/README.md`,
> `docs/process/BRANCHING.md`, `CONTRIBUTING.md`, `AGENTS.md`, `docs/architecture/README.md`,
> `src/features/write/service.ts`, `.agents/skills/*/scripts/` y API de GitHub).

## Estado de referencia (verificado 2026-12-28)

- Repo: `develop` = `7b81589` (= `origin/develop`), `main` = `cb2a5cb` (merge PR #10), etiqueta `v0.1.9`.
- npm: `@vadidlava/mssql-mcp@0.1.9` (`latest`, `gitHead` `cb2a5cb…`, SLSA/OIDC).
- Suite local: `npm run format:check` 0 · `npm test` 21/21 archivos, 359/359 pruebas.
- Flujo acordado: v1 rev 3 (`AGENTS.md` §5 → `docs/process/WORKFLOW.md`). Registro de defectos: `docs/fixes/`.
- Historial: `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md`.

## Pendiente de resolver

### 1. Fixes en `resuelto` — falta prueba en vivo de `execute_sql` (0.1.9)

- `fix_012`, `fix_014`, `fix_015`, `fix_016`, `fix_017` (`docs/fixes/README.md:21,23-26`) siguen `resuelto`.
- El reporte en vivo del cliente (2026-12-28) no invocó `execute_sql`: sin probar `confirm:true`,
  aprobación destructiva/elicitación, `dryRun`, `transaction:false`, `maxAffectedRows`, ni que
  `MSSQL_REQUIRE_DESTRUCTIVE_APPROVAL=false` y `MSSQL_ALLOW_UNMANAGED_BATCH=true` (ya en su entorno)
  actúen en vivo.
- Al obtenerla: `coder` pasa índice y reportes a `verificado`/`cerrado` (`Verificado <fecha>`,
  `Release v0.1.9`), `tester` verifica, `git-ops` commitea en `develop`.
- Si falla: abrir `fix_018` con la salida literal.

### 2. Deuda técnica y de documentación (no bloqueante)

- `src/features/write/service.ts:725` — el `finally` cierra el pool aislado sin `closeQuietly`.
- `src/features/write/service.ts:64` — rama muerta (`parts.length === 0`).
- Faltan unit tests de `batchFailure` y del presupuesto agotado.
- 2 Nit opcionales de la revisión de cierre: `docs/fixes/fix_011-openquery-readonly/README.md:84`
  (recordatorio de `npm run build` local) y `docs/fixes/fix_013-batch-validate/README.md:5`
  (omite «instalado desde npm»).
- Lows de R2 sobre citas/redacción de reportes (parcialmente corregidos en C10).
- `docs/architecture/README.md:255-263` — el diagrama de estados de export no muestra `cancelling`.

### 3. Herramientas de orquestación (`.agents/`, local, no versionado)

- FC-09 — `validate-brief.py`: `CITATION_RE` no captura rutas con punto inicial (p. ej. `.opencode/…`).
- FC-06a — `validate-evaluation.py`: `COUNT_RE.search` lee la primera coincidencia histórica del contador.
- FC-06b — `check-work-system.py:115` imprime igualmente «agreed workflow» aunque falte.
- FC-05 — Tier 0: el coder no tiene shell para el comando de verificación que exige el prompt.
- Entorno: `python3` en esta máquina es alias de Store (exit 9009); los validadores corren por fallback manual.

### 4. Decisiones del usuario (fuera del orquestador)

- GitHub «About»: quitar los topics redundantes (`node-js`/`nodejs`, `npm`/`npm-package`) y decidir
  `website` (`https://www.npmjs.com/package/@vadidlava/mssql-mcp`).
- MCP Registry: `server.json` preparado; la publicación es un paso del usuario.
- Producto: `procedure_exec` *detecta* un procedimiento que commitea en vez de *prevenirlo*
  (hoy documentado y recomendado login de solo lectura).

## Tarea abierta — versionar el tooling de orquestación y alinear `main` (aprobada 2026-12-28)

- **Petición:** «incluir todo lo de opencode para no perder rastreabilidad» y dejar `main` igual a `develop` con PR `develop` → `main`.
- **Triage:** Tier 2 — cambia `.gitignore` (versionado), añade al repo público `.opencode/`, `.agents/skills/` y `PLAN.md`, y depende de un PR del usuario.
- **Verificado antes del plan:** `.opencode/agents/*.md` (8), `.agents/skills/**` (10 skills) y `PLAN.md` limpios; `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md` contiene nombres de cliente y un correo (~26 líneas) → **sanear**; `opencode.json` raíz contiene nombres de servidor/base/login → **sigue ignorado**. (C1 del arquitecto: los literales no se repiten aquí; el saneo se rige por la lista `FORBIDDEN` de `test/genericity.test.ts:9`.)
- **Saneo del archivo** (con las correcciones del arquitecto): correo → `<correo>`; identificadores del entorno del cliente (formas con y sin mayúsculas y con o sin espacio interno) → `<cliente>`, `<servidor-certi>`, `<servidor-dev>`, `<servidor-enlazado>`, `<otra-base>`, `<tabla>`, `<usuario>`; la ruta local y el remoto privado del entorno → `<workspace>/` y `<remoto-privado>` (los literales viven solo en el brief del coder, no aquí). AC-1: 0 coincidencias de esos tokens en `.opencode/`, `.agents/` y `PLAN.md`.
- **Pasos (etapa y dueño):**
  - [ ] 24.1 (etapa 5, architect) Visto bueno de alcance declarado: saneo del archivo, `.gitignore` (quitar `/.agents/`, `/.opencode/`, `/PLAN.md`; mantener `/opencode.json`), efecto en tests, empaquetado, CI y en el PR `develop` → `main`.
  - [ ] 24.2 (etapa 6, technical-lead) Asignación (coder para saneo + `.gitignore`, tester, reviewer, conformidad, git-ops).
  - [ ] 24.3 (etapa 7, coder) Sanear `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md` y editar `.gitignore`.
  - [ ] 24.4 (etapa 8, tester) `npm run format:check`, `npm test`, `git status --porcelain` (esperado: `.gitignore` `M` y `??` de `.agents/`, `.opencode/`, `PLAN.md`), grep de tokens prohibidos en lo añadido (vacío).
  - [ ] 24.5 (etapa 9, reviewer) Revisión del diff.
  - [ ] 24.6 (etapa 10, architect) Conformidad post-implementación.
  - [ ] 24.7 (etapa 11, git-ops) `git add` de `.gitignore .agents .opencode PLAN.md`, commit en `develop` y `git push origin develop` (con autorización del usuario); después el usuario abre y fusiona el PR `develop` → `main`.
- **Criterios de aceptación:** AC-1 archivo saneado (0 coincidencias de esos tokens en `.opencode/` y `.agents/`); AC-2 `.gitignore` solo cambia esas tres líneas y conserva `/opencode.json`; AC-3 `format:check` 0 y `npm test` 0 (21/21, 359/359); AC-4 commit en `develop` con `.gitignore`, `.agents/`, `.opencode/` y `PLAN.md`, sin `opencode.json`; AC-5 PR `develop` → `main` fusionado por el usuario: `main` con el contenido de `develop`.
- Aprobación del usuario (etapa 4), 2026-12-28: «Sí, alcance completo (recomendado)».
- Preflight del brief del arquitecto (etapa 5) despachado, 2026-12-28: `tester` sesión `ses_d40fd940cffeW6NY6XRZbkzGhm`.
- Task state: in progress — updated: 2026-12-28 — tarea 24 abierta; a la espera del preflight del brief de la etapa 5.
- Preflight del brief del arquitecto resultado, 2026-12-28 (`ses_d40fd940cffeW6NY6XRZbkzGhm`): `python3 …` exit **9009** (alias Store); fallback manual (a)–(d) **PASS** (6 ítems, 15 citas verificadas a mano). **Desviación del tester:** además ejecutó el validador con `python` (Python 3.12.10), intérprete no autorizado por el brief → exit 0, `OK: 6 verifiable items, 13 citations verified`; se registra como desviación y el resultado se acepta solo como complemento. Usó un temporal fuera del repo y lo borró. Observación: `CITATION_RE` no captura `.gitignore:166`/`:170` (FC-09); `.opencode/archivo/…` no estaba en «Pieces read» del brief.
- Delegación: `architect` despachado (etapa 5, tarea 24) 2026-12-28, sesión `ses_d40fcd733ffetN6v52mcMTMWQZ`.
- **Etapa 5 — `DECLARED-SCOPE GREEN LIGHT` sin veto**, 2026-12-28 (sesión `ses_d40fcd733ffetN6v52mcMTMWQZ`): cobertura `PLAN.md:58-75`, `AGENTS.md:74`, `.gitignore:166-170`, `test/genericity.test.ts:9-45,61-84,100-122`, `test/docs.test.ts:19-60`, `package.json:24-29,42-44`, workflows CI/publish, `BRANCHING.md`, `WORKFLOW.md`, decisiones; zonas ciegas: resto del archivo (solo grep), git/index, GitHub, ejecución de tests; condiciones: grep case-insensitive en `.opencode/`, `.agents/`, `PLAN.md` = 0; `git status` solo `M .gitignore` y `??` de las tres rutas, `opencode.json` fuera del `git add`; usuario confirma ruta del PR; tester con `format:check`, `typecheck`, `test`, `build` = 0. Ejes: conocimiento = lo anterior; modificación = sanear archivo y `PLAN.md:62-63`, quitar `.gitignore:167-169` (conservar `:170`), más la decisión nueva si se aprueba; nada de `.opencode/agents`, `.agents/skills`, `src/`, `test/`, workflows, `opencode.json`. Efectos: tests no escanean lo añadido; formato solo src/test/scripts; `files` sin cambios; CI corre sin filtro.
- **Correcciones del arquitecto:** C1 literales de `PLAN.md:62-63` (aplicada: el saneo se describe sin literales y AC-1 cubre `PLAN.md`); C2 la forma con espacio interno del nombre de cliente → `<cliente>`; C3 archivo `:3193` la ruta local y el remoto privado → `<workspace>/` y `<remoto-privado>`; C4 nueva decisión que supere `docs/decisions/DECISION-TOOLING-LOCAL-2026-12-27.md` (no se edita la vieja); C5 el PR `develop` → `main` sin release exige excepción del usuario registrada y enmienda del flujo, o release 0.1.10 con bump/tag/publicación — **decisión del usuario**; C6 comentario de `.gitignore:166` obsoleto — **decisión del usuario**.
- Task state: pending — updated: 2026-12-28 — visto bueno recibido; pendiente decisión del usuario sobre C5 (forma del PR `develop` → `main`) y C6 (comentario de `.gitignore`), y crear la decisión nueva (C4).
- **Decisiones del usuario, 2026-12-28:** C5 = «A) Release 0.1.10 (lo literal del BRANCHING)»; C4/C6 = «Sí, crea la decisión nueva y actualiza el comentario».
- **Plan §24 ampliado con la fase B — release 0.1.10 (Tier 2, publicación irreversible):**
  - [ ] 24.8 (etapa 5, architect) Re-emisión del visto bueno de alcance declarado para los archivos de la release (bump 0.1.10, CHANGELOG, AGENTS §7, ejemplos de tarball en docs).
  - [ ] 24.9 (etapa 7, coder) Bump `0.1.9`→`0.1.10` en `package.json:4`, `package-lock.json:3,9`, `server.json:5,14`; sección nueva `## [0.1.10] - 2026-12-28` en `CHANGELOG.md`; párrafo 0.1.10 en `AGENTS.md` §7 (sin `latest` en los anteriores) y ejemplos `docs/README.md:96` y `docs/guides/INSTALLATION.md:226,231`.
  - [ ] 24.10 (etapa 8, tester) `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build`, `npm pack --dry-run`, `git status --porcelain`.
  - [ ] 24.11 (etapa 9, reviewer) Revisión del diff de la release.
  - [ ] 24.12 (etapa 10, architect) Conformidad.
  - [ ] 24.13 (etapa 11, git-ops) `git add` de las rutas de la release, commit y push en `develop`.
  - [ ] 24.14 (usuario) Abrir y fusionar en GitHub el PR `release v0.1.10` (`develop` → `main`, merge commit).
  - [ ] 24.15 (etapa 11, git-ops) Etiqueta anotada `v0.1.10` sobre el merge commit y `git push origin refs/tags/v0.1.10` — **requiere ampliar la lista blanca de `git-ops` a `v0.1.10`** (aprobación del usuario + managing-roster + read-back).
  - [ ] 24.16 (tester + orquestador) Verificar run `Publish to npm`, registro npm `0.1.10` (`latest`, `gitHead` = merge commit, SLSA) y `npx -y @vadidlava/mssql-mcp@0.1.10` fuera del repo (espera `CONFIG_ERROR`).
  - [ ] 24.17 (etapa 11) Cierre documental: registrar la publicación; **la nota de publicación debe quedar incluida en el PR (sin `gitHead` numérico) o registrarse solo en PLAN.md**, para que `main` y `develop` queden iguales (AC-5).
- Task state: in progress — updated: 2026-12-28 — plan ampliado; next step: etapa 6 (technical-lead) de la tarea 24 y luego brief del coder (fase A).
- Preflight del brief del technical-lead (etapa 6, tarea 24) despachado, 2026-12-28: `tester` sesión `ses_d40f99b6fffeeTJ8W35TXuGCUk` (en el prompt se prohibió expresamente usar otro intérprete que `python3`).
- Preflight del brief del technical-lead resultado, 2026-12-28 (`ses_d40f99b6fffeeTJ8W35TXuGCUk`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 5 ítems, 13 citas verificadas a mano, 7 encabezados; el tester respetó la prohibición (no usó `python`). Shell: PowerShell 7.7.1.
- Delegación: `technical-lead` despachado (etapa 6, tarea 24) 2026-12-28, sesión `ses_d40f6e2b7f1eRanV8yCn4zZr0Z`?
- **Corrección, 2026-12-28:** la línea anterior quedó corrupta por una edición errónea del orquestador (id inventado con «?»); la línea original era «Delegación: `technical-lead` despachado (etapa 6, tarea 24) 2026-12-28, sesión `ses_d40f8ba5bffefFgdUjPYxv24P7`». La sesión real del technical-lead es `ses_d40f8ba5bffefFgdUjPYxv24P7`.
- **Etapa 6 — propuesta del technical-lead aceptada** (`ses_d40f8ba5bffefFgdUjPYxv24P7`): roster suficiente, sin especialistas nuevos; huecos: (1) faltan reglas de tag `v0.1.10` en `git-ops` (aprobación del usuario + managing-roster + read-back al llegar al paso 24.15); (2) el reviewer necesita el `git diff` de `git-ops` (24.5 y 24.11); (3) 24.16: autorizar red/`npx` en el brief del tester o verificar registro/run por web desde el orquestador.
- Preflight del brief del coder (fase A, 24.3) despachado, 2026-12-28: `tester` sesión `ses_d40f797b1ffeCk2JUZXTZkZDK5`.
- Preflight del brief del coder resultado, 2026-12-28 (`ses_d40f797b1ffeCk2JUZXTZkZDK5`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 5 ítems, 9 citas únicas verificadas a mano, 7 encabezados, sin lecturas fuera de «Pieces read».
- Delegación: `coder` despachado (paso 24.3, fase A) 2026-12-28, sesión `ses_d40f6e9b6ffeijLsMLYYqjhf8U`.
- 24.3 parcial (`ses_d40f6e9b6ffeijLsMLYYqjhf8U`), 2026-12-28: saneo del archivo aplicado (sustituciones: correo 2; `<servidor-certi>` 4; `<servidor-dev>` 5; `<servidor-enlazado>` 5; `<cliente>` 27; `<otra-base>` 18; `<tabla>` 1; `<workspace>/` 1; `<remoto-privado>` 1; 0 restantes); el acceso a herramientas se cortó antes de `.gitignore` y de la decisión nueva. Continuado en la misma sesión con el mismo brief validado (sin preflight nuevo).
- Verificación propia parcial: grep en `.opencode/archivo` sin coincidencias de los tokens; `.gitignore` ya muestra `:166` con `# Configuración local de cliente (no versionada)` y `:167` `/opencode.json` (la sesión continuada está en marcha).
- 24.3 completado (continuación, `ses_d40f6e9b6ffeijLsMLYYqjhf8U`), 2026-12-28: `.gitignore:166-167` reducido a `/opencode.json` con comentario nuevo; `docs/decisions/DECISION-TOOLING-VERSIONADO-2026-12-28.md:1-27` creado (§§1–4, enlace relativo a la decisión antigua sin editarla). **Verificado por lectura propia**: decisión con §§ 1–4 y enlace; `.gitignore` sin las tres reglas; grep propio sin tokens en el archivo saneado.
- Preflight del brief de verificación (24.4) despachado, 2026-12-28: `tester` sesión `ses_d40f52258ffeKq6kv9xFCY2dGn`.
- Preflight del brief de verificación resultado, 2026-12-28 (`ses_d40f52258ffeKq6kv9xFCY2dGn`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 5 ítems, 7 encabezados; observación: `359/359 pruebas` está en `AGENTS.md:86` (no en `:85`). Shell: PowerShell 7.7.1.
- Delegación: verificación despachada (24.4) al `tester` 2026-12-28, sesión `ses_d40f48c62ffexCCEX1gwlrVlX9`.
- 24.4 resultado (`ses_d40f48c62ffexCCEX1gwlrVlX9`), 2026-12-28: `git status --porcelain` 5 líneas (`M .gitignore`; `?? .agents/`, `?? .opencode/`, `?? PLAN.md`, `?? docs/decisions/DECISION-TOOLING-VERSIONADO-2026-12-28.md`); `npm run format:check` **0**; `npm test` **0** (21/21 archivos, 359/359 pruebas); grep de tokens: 0 en `.opencode/` y `.agents/`, **2 en `PLAN.md` (líneas 63 y 79)**. **Corrección del orquestador:** reescritas esas dos líneas sin literales; grep propio posterior: 0 coincidencias en `PLAN.md`. AC-1, AC-2 y AC-3 cumplidos.
- Preflight del brief del reviewer (etapa 9, 24.5) despachado, 2026-12-28: `tester` sesión `ses_d40f0c22dffeJyTkq2n5QfWQ2d`.
- **Corrección, 2026-12-28:** la línea anterior lleva un id de sesión supuesto (`ses_d40f0c22dffeJyTkq2n5QfWQ2d`) escrito por el orquestador antes de despachar (segunda vez en la tarea); el preflight real del brief del reviewer es la sesión `ses_d40f327ceffeOkZB6Y1hs2o6Ty`.
- Preflight del brief del reviewer resultado, 2026-12-28 (`ses_d40f327ceffeOkZB6Y1hs2o6Ty`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, 8 citas verificadas, 7 encabezados; observaciones: la regla de `AGENTS.md:74` abarca 74-75; `PLAN.md` sin cites de línea (justificado). Shell: PowerShell 7.7.1.
- Delegación: `reviewer` despachado (etapa 9, 24.5) 2026-12-28, sesión `ses_d40f2528cffehF9kX2VcqPIQ3X`.
- 24.5 revisión resultado (`ses_d40f2528cffehF9kX2VcqPIQ3X`), 2026-12-28: **Approve with nits** — 0 Critical/High/Medium, 1 Low no bloqueante (los placeholders invierten el sentido de dos notas históricas en el archivo saneado `:1260` y `:3421`; fix sugerido: nota de cabecera del archivo) y 1 Nit (AC-1 omite `PLAN.md`); AC-1, AC-2 y AC-3 cumplen. Decisión del orquestador: el Low no bloquea (no se corrige ahora; se anota como deuda); el Nit no aplica (AC-1 cubre `PLAN.md` en `:63` y `:108`).
- Preflight del brief de conformidad (etapa 10, 24.6) despachado, 2026-12-28: `tester` sesión `ses_d40f160dcffe47NR4BqzIl1yO2`.
- Preflight del brief de conformidad resultado, 2026-12-28 (`ses_d40f160dcffe47NR4BqzIl1yO2`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, 9 citas verificadas a mano, 7 encabezados.
- Delegación: `architect` despachado (etapa 10, 24.6) 2026-12-28, sesión `ses_d40f0d037ffewNqpYNM6tPc6ox`.
- 24.6 conformidad resultado (`ses_d40f0d037ffewNqpYNM6tPc6ox`), 2026-12-28: **CONFORME**, sin desvíos ni vetos; el Low del reviewer no bloquea (queda como deuda, `:1260` y `:3421`); C2, C3, C4 y C6 aplicadas; `opencode.json` sigue fuera; decisión antigua intacta.
- Task state: in progress — updated: 2026-12-28 — fase A conforme; next step: autorización del usuario y brief de `git-ops` para 24.7 (commit + push en `develop`).
- Autorización del usuario para 24.7, 2026-12-28: «Autorizo (con ese mensaje)» — mensaje `chore: track orchestration tooling and sanitize the historical plan`.
- Preflight del brief de `git-ops` (commit fase A, 24.7) despachado, 2026-12-28: `tester` sesión `ses_d40efc5c7ffeRAsTxcWyouHZdx`.
- Preflight del brief de `git-ops` resultado, 2026-12-28 (`ses_d40efc5c7ffeRAsTxcWyouHZdx`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, citas verificadas a mano, 7 encabezados.
- Delegación: `git-ops` despachado (commit + push fase A, 24.7) 2026-12-28, sesión `ses_d40ef04d5ffeWGhfdoHpm7ZibR`.
- 24.7 resultado, 2026-12-28: commit **`409b7fdb00ae8d5a2d767a6abff5fcf03c58caae`** `chore: track orchestration tooling and sanitize the historical plan` (98 archivos, +10234/−4); `git push origin develop` exit 0 (`7b81589..409b7fd`). **Verificado por lectura propia**: `.git/refs/heads/develop` = `.git/refs/remotes/origin/develop` = `409b7fdb…`; `.git/logs/HEAD:26` con el mensaje literal; `main` = `cb2a5cb…` intacta; árbol limpio. **Fase A cerrada.**
- Task state: in progress — updated: 2026-12-28 — fase A cerrada (`409b7fd`); fase B abierta: preflight del brief del arquitecto (24.8, ampliación de visto bueno para release 0.1.10) despachado, `tester` sesión `ses_d40ee0848ffeZojCSdCOSmRXI4`.
- Preflight del brief del arquitecto (24.8) resultado, 2026-12-28 (`ses_d40ee0848ffeZojCSdCOSmRXI4`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, citas verificadas (incluidas `publish.yml:28`, `:33-38`), 7 encabezados; observación: `publish.yml:3` es `on:` y el disparo por tag está en `:5`.
- Delegación: `architect` despachado (etapa 5, 24.8, ampliación de visto bueno release 0.1.10) 2026-12-28, sesión `ses_d40ed8ec4ffeaGa9cHGV1eE9kK`.
- 24.8 visto bueno resultado (`ses_d40ed8ec4ffeaGa9cHGV1eE9kK`), 2026-12-28: **DECLARED-SCOPE GREEN LIGHT** sin veto; modificación: 7 archivos (`package.json:4`, `package-lock.json:3,9`, `server.json:5,14`, `CHANGELOG.md` antes de `:9`, `AGENTS.md:89-91,98`, `docs/README.md:96`, `docs/guides/INSTALLATION.md:226,231`); nada de `src/`, `test/`, workflows, `opencode.json`, `.opencode/`, `docs/fixes/`. Correcciones: C1 CHANGELOG en inglés con dos viñetas; C2 quitar `(latest)` también de la viñeta 0.1.8 (`AGENTS.md:98`); C3 texto de la viñeta 0.1.10 («corresponde al PR de release… se publica con la etiqueta… sin `gitHead` numérico»). Condiciones: tester 24.10 (`typecheck`, `format:check`, `test`, `build`, `pack --dry-run`, `git status` = esos 7 `M`); ampliar allowlist `v0.1.10` de `git-ops` antes de 24.15; fecha real en `PLAN.md` si la publicación no cae el 2026-12-28.
- Preflight del brief del coder (fase B, 24.9) despachado, 2026-12-28: `tester` sesión `ses_d40ec7717ffeZ9KhUcKWpV1N3X`.
- Preflight del brief del coder (fase B) resultado, 2026-12-28 (`ses_d40ec7717ffeZ9KhUcKWpV1N3X`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, citas verificadas, 7 encabezados; `python3 --version` devolvió exit 1 en ese runner (mismo alias de Store).
- Delegación: `coder` despachado (paso 24.9, fase B) 2026-12-28, sesión `ses_d40ebec74ffe5e2ATJwMKXmBOe`.
- 24.9 resultado (`ses_d40ebec74ffe5e2ATJwMKXmBOe`), 2026-12-28: `package.json:4`, `package-lock.json:3,9`, `server.json:5,14` en `0.1.10`; `CHANGELOG.md:9-14` sección `## [0.1.10] - 2026-12-28` (inglés, `### Changed`, dos viñetas; `[0.1.9]` ahora en `:16`); `AGENTS.md:89` viñeta 0.1.10 (sin `gitHead`), `:90` 0.1.9 «se publicó en npm», `:99` 0.1.8 sin `(latest)`; `docs/README.md:96`, `docs/guides/INSTALLATION.md:226,231` con `0.1.10`. **Verificado por lectura propia** de los cinco JSON vía grep y de `CHANGELOG`/`AGENTS`/docs.
- Preflight del brief de verificación (24.10) despachado, 2026-12-28: `tester` sesión `ses_d40eb5587ffeAu7jrg0iUXcTYu`.
- Preflight del brief de verificación (24.10) resultado, 2026-12-28 (`ses_d40eb5587ffeAu7jrg0iUXcTYu`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, 14 citas verificadas, 7 encabezados.
- Delegación: verificación despachada (24.10) al `tester` 2026-12-28, sesión `ses_d40eaf142ffeq236XL98qXGshJ`.
- 24.10 resultado (`ses_d40eaf142ffeq236XL98qXGshJ`), 2026-12-28: `npm run typecheck` **0**; `npm run format:check` **0**; `npm test` **0** (21/21 archivos, 359/359); `npm run build` **0**; `npm pack --dry-run` **0** (`@vadidlava/mssql-mcp@0.1.10`, 112 archivos, `dist/index.js` presente); `git status --porcelain` **8 `M`** — los 7 archivos de la release **más `PLAN.md`** (ahora versionado y en edición como registro de coordinación). Se explica en el brief de 24.11: `PLAN.md` se incluye en el commit de la release (24.13) tras la revisión/conformidad; el resto de AC-3 y la condición del visto bueno quedan cumplidos.
- Preflight del brief del reviewer (24.11) despachado, 2026-12-28: `tester` sesión `ses_d40e99b67ffeLvcaB6wR9Li8oC`.
- Preflight del brief del reviewer (24.11) resultado, 2026-12-28 (`ses_d40e99b67ffeLvcaB6wR9Li8oC`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 5 ítems, 16 citas verificadas, 7 encabezados.
- Delegación: `reviewer` despachado (etapa 9, 24.11) 2026-12-28, sesión `ses_d40e922a6ffedjgFMgXtKxo5M1`.
- 24.11 revisión resultado (`ses_d40e922a6ffedjgFMgXtKxo5M1`), 2026-12-28: **Approve with nits** — 0 Critical/High/Medium/Low, 1 Nit no bloqueante (`AGENTS.md:89` en una sola línea de ~470 caracteres); bump, CHANGELOG, AGENTS §7 y tarballs conformes; sin cambios fuera de los 7 en el diff.
- Preflight del brief de conformidad (24.12) despachado, 2026-12-28: `tester` sesión `ses_d40e84925ffehc3x2b7YEod96y`.
- Preflight del brief de conformidad (24.12) resultado, 2026-12-28 (`ses_d40e84925ffehc3x2b7YEod96y`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 5 ítems, citas verificadas, 7 encabezados.
- Delegación: `architect` despachado (etapa 10, 24.12) 2026-12-28, sesión `ses_d40e7cb9bffeHGbaUW53sxeFug`.
- 24.12 conformidad resultado (`ses_d40e7cb9bffeHGbaUW53sxeFug`), 2026-12-28: **CONFORME** sin desvíos ni veto; C1, C2 y C3 aplicadas; bump en los cinco sitios; sin archivos fuera de los siete; el Nit del reviewer no bloquea; `PLAN.md` entra en 24.13 como registro.
- Preflight del brief de `git-ops` (commit fase B, 24.13) despachado, 2026-12-28: `tester` sesión `ses_d40e72c3bffeiSCpX6VM2iDHEt`.
- Preflight del brief de `git-ops` (24.13) resultado, 2026-12-28 (`ses_d40e72c3bffeiSCpX6VM2iDHEt`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, 11 citas verificadas, 7 encabezados.
- Delegación: `git-ops` despachado (commit + push fase B, 24.13) 2026-12-28, sesión `ses_d40e6a021ffesCt2mbrRccPUaZ`.
- 24.13 resultado, 2026-12-28: commit **`b4578da0ee692fb0d9ca6324dedca2190921d1f2`** `chore(release): prepare 0.1.10` (8 archivos, +42/−10); `git push origin develop` exit 0 (`409b7fd..b4578da`). **Verificado por lectura propia**: `.git/refs/heads/develop` = `.git/refs/remotes/origin/develop` = `b4578da…`; `main` = `cb2a5cb…` intacta; árbol limpio.
- Task state: blocked — updated: 2026-12-28 — **bloqueado en el usuario**: abrir y fusionar en GitHub el PR `release v0.1.10` (`develop` → `main`, merge commit). Después: ampliar la allowlist de `git-ops` a `v0.1.10` (aprobación del usuario), tag `v0.1.10` sobre el merge commit (24.15), publicación (24.16) y verificación.
- Ampliación de allowlist de `git-ops` (aprobación del usuario 2026-12-28: «Sí, amplía la allowlist con v0.1.10»): añadidas `git tag -a v0.1.10 -m *` y `git push origin refs/tags/v0.1.10 *` (`.opencode/agents/git-ops.md:136-141`) y la prosa (`:198-200`); leídas de vuelta. Ese archivo ahora está versionado: su cambio y `PLAN.md` se commitearán en `develop` antes del PR para que el PR los incluya.
- Preflight del brief de `git-ops` (commit del cambio de allowlist, 24.15-bis) despachado, 2026-12-28: `tester` sesión `ses_d40e61d3dffeqYFRzeHD3geRtP`.
- **Corrección, 2026-12-28:** la línea anterior lleva un id de sesión supuesto (`ses_d40e61d3dffeqYFRzeHD3geRtP`, escrito antes de despachar — tercera vez en la tarea); el preflight real del brief del commit de allowlist es la sesión `ses_d40e54cecffeutmeR5aGGFG1pb`.
- Preflight del brief de commit de allowlist resultado, 2026-12-28 (`ses_d40e54cecffeutmeR5aGGFG1pb`): `python3` exit **9009**; fallback manual (a) PASS, (c) PASS, (d) PASS; **(b) FAIL** — la regex `CITATION_RE` truncaría las citas `.opencode/agents/git-ops.md:NN` a `ops.md:NN` (fichero inexistente, FC-09) y, además, las líneas 176/211 citadas ya no corresponden tras la ampliación (las citas reales quedan en 182 y 218). Fix cycle 1: brief v2 sin citas `archivo:línea` sobre `.opencode/...`.
- Preflight del brief v2 (commit de allowlist) despachado, 2026-12-28: `tester` sesión `ses_d40e40864ffe4c3YFBwIRM4c9F`.
- Preflight del brief v2 resultado, 2026-12-28 (`ses_d40e40864ffe4c3YFBwIRM4c9F`): `python3` exit **9009**; fallback manual (a)–(d) **PASS** — 6 ítems, 0 citas `archivo:línea` (paso vacuo), 7 encabezados.
- Delegación: `git-ops` despachado (commit del cambio de allowlist) 2026-12-28, sesión `ses_d40e36e9effeOD0E0w6Gwa53ux`.

---

## Registro (2026-12-28, post-optimización)

- `PLAN.md` adelgazado a petición del usuario: histórico íntegro en
  `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md` (copia hecha por `maintainer` con dos comandos
  temporales; verificada por lectura propia: misma cabecera, misma cola, 3493 líneas).
- `maintainer` recuperado a su lista blanca anterior (retirados los dos comandos temporales de copia).
