# fix_008 · Los archivos ocultos en `docs/` hacen fallar la suite

> **fix_008** · Issue original: — · **Prioridad:** P3 (verificación local) · **Proyecto:** `<repo>`
> **Estado:** cerrado · Reportado 2026-12-13 · Corregido 2026-12-16 · Verificado 2026-12-16 · Release v0.1.4
> **Verificación:** suite unitaria y control de archivos en macOS el 2026-12-16.
> **Reportado por:** revisión del release 0.1.2.

## 1. Resumen

El test que comprueba la estructura de `docs/` falla si Finder deja un archivo `.DS_Store` en el directorio.

| Comprobación | Resultado observado | Resultado esperado |
| --- | --- | --- |
| `npm test` con `docs/.DS_Store` | El test informa un archivo suelto. | La metadata oculta se ignora. Un archivo visible suelto sigue provocando un fallo. |

## 2. Reproducción

Ejecutar `npm test` en un checkout donde exista `docs/.DS_Store`. La prueba de estructura muestra `expected [ '.DS_Store' ] to deeply equal []`.

## 3. Causa

El filtro de [la prueba de estructura](../../../test/docs.test.ts) cuenta todo archivo que no sea `README.md`, incluidos los archivos ocultos ignorados por Git.

## 4. Corrección

Excluir las entradas con nombre que empieza por un punto de la comprobación de archivos sueltos.

## 5. Criterios de aceptación

1. El test de estructura pasa con `docs/.DS_Store` presente.
2. El test sigue detectando archivos visibles sueltos en `docs/`.
3. Las comprobaciones de tipos, formato, pruebas y compilación pasan.

## 6. Test de regresión

Ejecutar la comprobación de estructura con un archivo oculto y con un archivo visible para confirmar ambos resultados.

## 7. Verificación después del arreglo

Con `docs/.DS_Store` presente, `npm test` pasó con 152/152 pruebas. En una copia aislada, la prueba de estructura pasó con el archivo oculto y falló al añadir `docs/loose-fixture.txt`, que fue el único archivo reportado. Pasaron `npm run typecheck`, `npm run format:check` y el build que ejecuta `npm pack --dry-run`.

## 8. Notas

La prueba comprueba archivos locales y se puede verificar sin una conexión a SQL Server.

## 9. Resultado

El filtro de `test/docs.test.ts` ignora archivos ocultos y sigue detectando archivos visibles sueltos.
