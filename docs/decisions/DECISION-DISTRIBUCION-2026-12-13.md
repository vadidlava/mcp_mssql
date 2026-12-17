# Decisión de distribución — identidad npm, primer commit y autenticación (2026-12-13)

**Estado:** aprobada por el usuario el 2026-12-13 (identidad npm a las 00:31 UTC; alcance del primer
commit y método de autenticación a las 01:29 UTC). Sustituye a cualquier propuesta anterior sobre
publicación. No se ha publicado nada: npm y el registro MCP siguen pendientes de la acción del
propietario.

## 1. Identidad npm

- Paquete npm: **`@vadidlava/mssql-mcp`**, publicado con `--access public` e instalado como
  `npx @vadidlava/mssql-mcp`.
- Nombre de registro MCP: **`io.github.vadidlava/mssql-mcp`**, idéntico a `mcpName` en
  `package.json` y a `name` en `server.json`.
- El binario sigue siendo `mssql-mcp` (`bin` en `package.json`); solo cambia la identidad npm, no
  el nombre del ejecutable.
- `server.json` se prepara con esa identidad, pero no se publica en el registro, que está en
  preview.

## 2. Colisión verificada y alternativas descartadas

Comprobado contra el registro npm el 2026-12-12:

- `mssql-mcp` está ocupado por otro publicador: versión 3.0.0, licencia MIT, bin
  `mssql-mcp-server`. Publicar bajo ese nombre es imposible.
- `mssql-mcp-server` también está ocupado: versión 1.3.0.
- `sqlserver-mcp` devuelve 404 (estaba libre), pero se descartó: el usuario eligió una identidad
  con ámbito propio en lugar de un nombre sin ámbito distinto del producto.
- El identificador de usuario `vadidlava` no se pudo verificar (el registro responde 401 a las
  consultas de usuario). Queda registrado como suposición: el paso de publicación lo confirmará o
  lo desmentirá.

## 3. Ámbito del primer commit público

**Decisión del primer commit (reversión del 2026-12-13 a las 02:22 UTC).** El primer commit lleva el producto
y además `.agents/`, `.opencode/`, `templates/` y `PLAN.md`. Las cuatro rutas se versionan por
decisión del usuario en esa fecha, que revirtió la exclusión aprobada a las
01:29 UTC. La consecuencia se expuso antes de elegir y el usuario la aceptó: un repositorio público
expone todas las ramas, así que estos archivos serán legibles por cualquiera en cuanto se empuje
`develop`, y el merge de release los lleva a `main`. Con ello, `.gitignore` mantiene la lista
estándar de Node —registros, dependencias, `dist`, empaquetados, archivos de entorno y
cobertura— y añade las reglas de `.DS_Store`, `/.vscode/` y `/.idea/`.

La lista que sigue es la aprobada a las 01:29 UTC y permanece vigente para el producto: `src/`,
`test/`, `scripts/`, `docs/`, `package.json`, `package-lock.json`, `tsconfig.json`, ambos archivos
de configuración de Vitest, `.npmrc`, `.env.example`, `opencode.json`, `AGENTS.md`, `CHANGELOG.md`,
`README.md`, `LICENSE` y `.gitignore`. Los artefactos de distribución creados por este plan —
`server.json`, `.github/workflows/ci.yml` y `CONTRIBUTING.md` — forman parte del producto
distribuible y se confirman con él.

**Decisión superada (01:29 UTC), conservada como historial.** Se excluían por decisión expresa
`.agents/`, `.opencode/`, `templates/` y `PLAN.md`, con el razonamiento de que la herramienta de
orquestación se quedaba local y el repositorio público documentaba el producto, no esta sesión. Esa
exclusión ya no rige: quedó revertida el 2026-12-13 a las 02:22 UTC, según lo registrado arriba.
Se conserva porque el coste aceptado en la reversión —la exposición de todas las ramas— solo se
entiende frente a la alternativa que se descartó, no como un accidente.

### Separación de ramas desde 0.1.5

`.agents/` y `.opencode/` se conservan en `develop` para el trabajo de desarrollo. El árbol de
cada release en `main` excluye ambas carpetas. El PR de release debe comprobar esa exclusión y la
reintegración de `main` en `develop` debe conservar las dos carpetas del árbol previo de `develop`.

## 4. Autenticación

- **Push a Git:** token de acceso personal por HTTPS, configurado por el propietario en el
  almacén de credenciales de Git. Ningún rol del proyecto posee ni recibe credenciales. El reintento
  de `git push -u origin develop` se hace solo después de que el propietario confirme que el token
  funciona.
- **Publicación en npm y en el registro MCP:** credenciales del propietario y 2FA de npm; es un paso
  de release que ejecuta el propietario, no un agente. El registro MCP usa
  `mcp-publisher login github` y `mcp-publisher publish`.
- Ningún token, contraseña ni ruta de máquina se guarda en el repositorio.

## 5. Limitación conocida del lockfile

- `package-lock.json` conserva `name: mssql-mcp`; el cambio a `@vadidlava/mssql-mcp` no lo regeneró
  porque eso exige `npm install`, que ningún rol ejecuta.
- `npm ci` valida el árbol de dependencias, no el nombre raíz, y `test/dependencies.test.ts` compara
  solo las secciones de dependencias. La suite no se ve afectada.
- La discrepancia es cosmética hasta la próxima instalación, que reescribe el campo. Cuando se
  regenere, `package.json` y `package-lock.json` se confirman juntos, como exige la política de
  dependencias.

> **Superado el 2026-12-13.** La limitación anterior ya no describe el artefacto:
> `package-lock.json:2,8` llevan `@vadidlava/mssql-mcp` y `:3,9` la versión `0.1.2`, editadas en
> sus cuatro campos de metadatos porque ningún rol ejecuta `npm install`. La prueba no es el
> nombre, es `npm ci`: sobre ese lockfile termina en 0 e instala 205 paquetes. El apartado se
> conserva como registro de lo que se decidió antes de esa corrección.

> **Publicado el 2026-12-13.** `@vadidlava/mssql-mcp@0.1.2` está en el registro público,
> verificado con `npm view` y con `npx` desde un directorio ajeno al repositorio. La etiqueta
> `v0.1.2` apunta al commit de merge `641bcca` de `main`; el `gitHead` que npm registró es
> `9223a95`, el último commit de `develop` integrado en ese merge, con el mismo árbol, porque
> la publicación se lanzó antes de cambiar a `main`. La publicación la ejecutó el propietario
> con su segundo factor, como exige la regla de credenciales; a partir de 0.1.3 la hará un flujo
> de GitHub con OIDC, que no guarda ninguna credencial.
