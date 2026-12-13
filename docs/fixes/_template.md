# fix_NNN · Issue I-XX — <título en una línea>

> **fix_NNN** · Issue original: I-XX · **Prioridad:** P1/P2/P3/P4 (<impacto>) · **Proyecto:** `<repo>`
> **Estado:** abierto · Reportado AAAA-MM-DD · Corregido — · Verificado — · Release —
> **Verificación:** — (comando, entorno y fecha cuando exista)
> **Reportado por:** <sesión, cliente o persona>.

---

## 1. Resumen

Qué falla, para quién y con qué frecuencia. Una o dos frases; si es intermitente, decirlo.

| Llamada | Resultado observado | Resultado esperado |
| ------- | ------------------- | ------------------ |
|         |                     |                    |

## 2. Reproducción

Pasos mínimos y deterministas: la llamada exacta (JSON o SQL), el alias/entorno y el perfil. Sin
datos de cliente: usa `<repo>`, `mydb` o `dbo.usp_example`.

```json
{ "tool": "<herramienta>", "arguments": {} }
```

## 3. Causa

Archivo y línea, y el mecanismo del fallo. Si no se sabe todavía, escribirlo: «causa sin confirmar».

## 4. Corrección

Qué se cambió y por qué esa opción; alternativas descartadas y su motivo.

## 5. Criterios de aceptación

1. Caso que falla → resultado correcto.
2. Control sin regresión.
3. `npm run typecheck`, `npm run format:check`, `npm test` y `npm run build` limpios, con test nuevo.
4. Si toca `src/features/**/queries.ts`: cobertura en `test/integration/feature-queries.test.ts`.

## 6. Test de regresión

El test que **falla antes** del arreglo y pasa después, y por qué no lo cubría la suite existente.

## 7. Verificación después del arreglo

```powershell
cd <repo>
npm run typecheck; npm run build; npm test
```

Recordatorio: tras `npm run build` hay que reiniciar o recargar el servidor MCP; si no, las
herramientas en vivo siguen sirviendo el `dist/` anterior.

## 8. Notas

Riesgos, impacto en el flujo que lo reportó, y hallazgos relacionados **que no se corrigen aquí**
(cada uno con su propio `fix_NNN` si toca).

## 9. Resultado

- Cambios y archivos tocados.
- Tests añadidos.
- Evidencia en vivo (alias, fecha, valores observados) o `verificacion.md` si es larga.
