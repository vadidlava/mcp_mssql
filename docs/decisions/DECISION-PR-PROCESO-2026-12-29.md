# Decisión de PR de proceso — `main` recibe también los cambios de proceso y orquestación (2026-12-29)

**Estado:** aprobada por el usuario el 2026-12-29. Complementa `docs/decisions/DECISION-TOOLING-VERSIONADO-2026-12-28.md`, que se conserva como historial y no se edita.

## 1. Decisión

- `main` y `develop` se mantienen iguales en los cambios de proceso y orquestación: viajan a `main`
  con un PR `develop` → `main` de proceso titulado `process: <resumen>`, sin bump de versión y sin
  etiqueta.
- Rutas de un PR de proceso: `.opencode/`, `.agents/`, `PLAN.md`, `AGENTS.md`, `CONTRIBUTING.md`,
  `README.md`, `docs/decisions/` y `docs/process/`. Cualquier otra ruta exige el PR de release
  etiquetado de `docs/process/BRANCHING.md`.
- Nada se empuja a `main` directamente: el mantenedor abre y fusiona el PR en GitHub; el merge
  commit es el único commit nuevo en `main`.

## 2. Motivo

Trazabilidad: las definiciones de agentes, las skills y el registro de coordinación viven en `main`
igual que en `develop`, sin publicar versiones de npm sin cambios de producto.

## 3. Alcance que se conserva

- El flujo de release (`docs/process/BRANCHING.md`: PR `develop` → `main` titulado
  `release vX.Y.Z`, bump de manifiestos, `CHANGELOG.md`, etiqueta anotada) y el de hotfix no
  cambian.
- El producto, los tests y el resto de rutas versionadas no cambian.

## 4. Registro anterior

Los registros anteriores, [DECISION-TOOLING-VERSIONADO-2026-12-28.md](DECISION-TOOLING-VERSIONADO-2026-12-28.md)
y [DECISION-TOOLING-LOCAL-2026-12-27.md](DECISION-TOOLING-LOCAL-2026-12-27.md), se conservan como
historial y no se editan. Donde difieran de esta decisión, prevalece esta.
