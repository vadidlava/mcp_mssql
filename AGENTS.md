# AGENTS — instrucciones de este proyecto

## 1. Propósito de este archivo

Este archivo contiene las reglas propias del proyecto `mssql-mcp`: stack, comandos,
definición del trabajo, flujo acordado, convenciones y estado conocido. Los prompts
generales de agentes no sustituyen estas reglas: cuando trabajen en este repositorio,
deben consultarlas aquí antes de proponer o ejecutar cambios.

El alcance es este repositorio. No describe clientes, entornos concretos ni credenciales.

## 2. Stack detectado

- TypeScript `5.9.3`, con target `ES2022` y módulos `NodeNext` (`tsconfig.json`).
- Node.js 22 o superior (`package.json`, campo `engines`).
- MCP SDK `@modelcontextprotocol/sdk` `1.32.1`.
- Driver `mssql` `12.7.10`; validación con `zod` `4.6.7`.
- Pruebas con `vitest` `5.0.5`; formateo con `prettier` `3.9.10`.
- Punto de entrada: `src/index.ts`. El binario publicado sale de `dist/index.js`.
- `dist/` no se versiona: se construye antes de publicar o de arrancar el servidor.

## 3. Comandos exactos

Tomados de `package.json:36`; el manifiesto declara además `start`, `test:watch` e `inspector`, ninguno de ellos comando de verificación, y no incluye script de lint.

- `npm run build` — compila a `dist/`.
- `npm run typecheck` — comprueba tipos sin emitir.
- `npm test` — suite unitaria (`vitest run`).
- `npm run format` — aplica Prettier a `src/`, `test/` y `scripts/`.
- `npm run format:check` — verifica formato sin escribir.
- `npm run test:integration` — suite de integración, opt-in.
- `npm run dev` — ejecuta `src/index.ts` con `tsx`.
- `npm run qa:live` — comprobaciones en vivo contra un servidor configurado.
- `npm run qa:battery` — batería MCP sobre el servidor construido.

La suite de integración es opt-in, usa una instancia LocalDB desechable y nunca debe
apuntar a una base compartida, de laboratorio o de producción.

## 4. Sistema de definición del trabajo

- Cada defecto reportado abre una carpeta `docs/fixes/fix_<NNN>-<slug>/` con su
  `README.md` basado en `docs/fixes/_template.md`, añade su fila al índice
  `docs/fixes/README.md` y avanza por los estados
  `abierto → resuelto → verificado → cerrado`. Los números son secuenciales y
  append-only: no se reutilizan ni se renumeran.
- El flujo de ramas, PR y releases es el de `docs/process/BRANCHING.md`: trabajo en
  `develop`, `main` recibe los PR de release etiquetados y los PR de proceso, y los fixes usan
  `fix_<NNN>-<slug>`.
- No se usa un framework de especificaciones: no hay `openspec/`, `.specify/` ni
  `specs/` en el repositorio.
- `PLAN.md` es el registro de coordinación. No duplica el registro de defectos: la
  fuente de alcance, criterios y estado de un defecto es `docs/fixes/`.

## 5. Flujo de trabajo acordado

Versión **1, revisión 3**, aprobada por el usuario el **2026-12-13** tras la validación
mecánica de estructura y la validación de contenido del arquitecto. Sustituye a la
revisión 2: el flujo completo —etapas, compuertas y reglas— vive en
[`docs/process/WORKFLOW.md`](docs/process/WORKFLOW.md).

El ciclo va de triage y plan a aprobación del usuario, visto bueno de arquitectura,
asignación de tareas, implementación, pruebas, revisión, validación post-implementación
y cierre.

## 6. Convenciones y límites

- Indentación de 4 espacios, aplicada con Prettier; no se reformatea a mano.
- Dependencias con versión exacta, sin `^` ni `~`. Instalar con `npm ci`. No ejecutar
  `npm update` como parte de trabajo no relacionado; una subida de dependencia es un
  cambio propio con `typecheck`, `test` y `build` en verde.
- `dist/` queda fuera del control de versiones.
- `docs/` se agrupa por propósito; nada de notas sueltas en la raíz de `docs/`.
- Las decisiones se registran en `docs/decisions/`, no en comentarios de código.
- Prohibido incluir rutas absolutas de máquina, nombres de cliente o credenciales en
  archivos versionados. Usa `<repo>` como marcador de ruta.
- Los enlaces relativos de Markdown deben resolver a un archivo existente: lo exige
  `test/docs.test.ts`.

## 7. Estado conocido del repositorio

- `package-lock.json` existe en este checkout y `npm ci` resuelve desde él.
- Las configuraciones de cliente de OpenCode se guardan en el perfil del usuario.
- `test/docs.test.ts:36` incluye este mismo `AGENTS.md` en el chequeo de enlaces
  relativos.
- `npm run typecheck` termina en 0 y `npm test` termina en 0 con 21/21 archivos y
  359/359 pruebas.
- `npm run format:check` termina en 0; la indentación es de 4 espacios, fijada por la
  clave `prettier` del manifiesto.
- `@vadidlava/mssql-mcp@0.1.10` (`latest`) corresponde al PR de release `release v0.1.10` (2026-12-28) y se publica con la etiqueta `v0.1.10` sobre su merge commit en `main`, mediante GitHub Actions con OIDC y procedencia SLSA; sin `gitHead` numérico (la publicación se registra en `PLAN.md`).
- `@vadidlava/mssql-mcp@0.1.9` se publicó en npm el 2026-12-28 (UTC) mediante
  GitHub Actions con OIDC y procedencia SLSA; la etiqueta `v0.1.9` y el `gitHead`
  `cb2a5cb5bca04f798ba22322a2534ea472967098` apuntan al merge commit `cb2a5cb` de `main` (PR #10).
- `@vadidlava/mssql-mcp@0.1.6` se publicó en npm mediante GitHub Actions con OIDC el 2026-12-17
  (UTC). La etiqueta `v0.1.6` y el `gitHead` de npm apuntan al commit `b06eb1d` de `main`.
  Se instala con
  `npx -y @vadidlava/mssql-mcp` **desde fuera del repositorio**: dentro de la raíz, `npx` resuelve
  el paquete local y falla.
- `@vadidlava/mssql-mcp@0.1.7` está en npm, con la etiqueta `v0.1.7` y el `gitHead` `e4c0c88db8ed4170c577a849c154b86df677e603` (verificado en el registro el 2026-12-27).
- `@vadidlava/mssql-mcp@0.1.8` está en npm, con la etiqueta `v0.1.8`, el `gitHead`
  `9db9584acecda717de7c55b0a0b4a6729088cce5` y procedencia SLSA; publicada el 2026-12-27 mediante
  GitHub Actions con OIDC.
