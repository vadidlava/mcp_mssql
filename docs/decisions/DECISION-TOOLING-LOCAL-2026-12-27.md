# Decisión de tooling local — `.agents/`, `.opencode/` y `PLAN.md` fuera del control de versiones (2026-12-27)

**Estado:** aprobada por el usuario el 2026-12-27 (vía A). Supera la decisión de distribución
del 2026-12-13 §3 y el apartado «Separación de ramas desde 0.1.5» del mismo registro.

## 1. Decisión

- `.agents/`, `.opencode/` y `PLAN.md` dejan de versionarse y quedan ignorados por `.gitignore`:
  son tooling local de orquestación, no producto.
- Sus cambios ya no se versionan; no se commitean ni viajan en los PR de release.
- `.gitignore` añade las reglas `/.agents/`, `/.opencode/`, `/PLAN.md` y `/opencode.json`; no se
  añade `/templates/`.

## 2. Alcance que se conserva

- `templates/` sigue versionado en `develop` y en `main`; esta decisión no lo toca.
- El release pasa por PR `develop` → `main`, según `docs/process/BRANCHING.md`.
- El producto y el resto de rutas versionadas no cambian.

## 3. Registro anterior

El registro anterior, `docs/decisions/DECISION-DISTRIBUCION-2026-12-13.md`, se conserva como
historial: describe decisiones que rigieron antes de esta y no se edita para reescribirlo. Donde
difiera de esta decisión, prevalece esta.
