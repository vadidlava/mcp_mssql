# Decisión de tooling versionado — `.agents/`, `.opencode/` y `PLAN.md` vuelven al control de versiones (2026-12-28)

**Estado:** aprobada por el usuario el 2026-12-28. Supera `docs/decisions/DECISION-TOOLING-LOCAL-2026-12-27.md`, que se conserva como historial y no se edita.

## 1. Decisión

- `.agents/`, `.opencode/` y `PLAN.md` vuelven a versionarse en `develop` y viajan a `main`
  con el PR de release `release v0.1.10`.
- `.gitignore` deja de ignorarlos: se retiran las reglas `/.agents/`, `/.opencode/` y
  `/PLAN.md`.
- `/opencode.json` sigue ignorado: es configuración local de cliente.
- `.opencode/archivo/PLAN-COMPLETO-2026-12-28.md` se versiona saneado: los identificadores
  del entorno y el correo se sustituyen por placeholders.

## 2. Motivo

Trazabilidad de las definiciones de agentes, las skills y el registro de coordinación.

## 3. Alcance que se conserva

- El producto, los tests y el resto de rutas versionadas no cambian.
- El release sigue `docs/process/BRANCHING.md` (PR `develop` → `main`).

## 4. Registro anterior

El registro anterior, [DECISION-TOOLING-LOCAL-2026-12-27.md](DECISION-TOOLING-LOCAL-2026-12-27.md),
se conserva como historial y no se edita. Donde difiera de esta decisión, prevalece esta.
