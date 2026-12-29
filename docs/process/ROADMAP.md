# Roadmap

Actividades y mejoras aparcadas: no son compromisos ni bloquean el trabajo en curso.
La coordinación del trabajo activo vive en `PLAN.md`; el registro de defectos, en `docs/fixes/`.

## 1. Wiki de GitHub con una skill

- **Estado:** no prioritario (decisión del usuario, 2026-12-29).
- **Idea:** generar y mantener la wiki del repositorio (`github.com/vadidlava/mcp_mssql/wiki`) con una skill en lugar de a mano.
- **Investigación hecha** (`find-skills` / búsqueda en skills.sh, 2026-12-29):
  - Skills específicas de la pestaña Wiki (pocas instalaciones; tratarlas con cautela):
    - `samykabu/sanduq-skills@github-wiki-publish` (8 instalaciones): publica o actualiza páginas, informes, diagramas y assets en la Wiki preservando lo existente y verificando el resultado.
    - `wk-j/skills@maintain-github-wiki` (10 instalaciones).
    - `niklasschaeffer/skillz@github-wiki-publish-via-git` (2 instalaciones): clona `<repo>.wiki.git`, aplana los archivos y empuja a `master`.
    - `anbturki/claude-toolkit@github-wiki` (1 instalación): publica y mantiene la wiki vía git contra `<repo>.wiki.git`.
  - Generadores de wiki de codebase (más adopción; escriben las páginas en el repo):
    - `trkbt10/indexion-skills@indexion-wiki` (4.9K instalaciones): ciclo de vida de la wiki (crear páginas, ingerir cambios, actualizar, lint, detectar drift código→doc).
    - `inkeep/open-knowledge-skills@codebase-wiki` (489 instalaciones).
    - `nousresearch/hermes-agent@code-wiki` (79 instalaciones).
- **Si se retoma:** revisar la definición de la skill e instalarla en `.agents/skills/` (versionado); entonces anotar la tarea en `PLAN.md`.
