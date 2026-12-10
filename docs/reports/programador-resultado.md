# Programador — resultado de la ronda 2 (fixes de prompt)

**Plan ejecutado:** `docs/plan-trabajo.md` (ronda 2).
**Dependencia usada:** `agt_2322fc10802e422d9317d9275900c0a6` · `run_0120d835-7c10-4904-ad73-8ab6da18f5de`
(planificador). El plan se leyó de disco y cada tarea se re-verificó contra el código antes de tocarlo.
**Estado:** T0-T6 ejecutadas y verificadas. C-4 y C-8 **no** se han tocado (bloqueadas por D1/D2).
**No se ha hecho commit.** Los cambios de la ronda 1 siguen mezclados en el working tree.
El informe anterior se conserva en `docs/reports/programador-resultado-ronda1.md`.

## 1. Verificación previa (antes de cada tarea)

El plan se contrastó con el código y sus descripciones seguían siendo exactas:
`narratorPrompt` en `conversation-prompts.ts:18-34`, `livingWorldPrompt` en `:41-44`,
`AFFINITY_SELF_REPORT_INSTRUCTION` en `context-builder.ts:406-417`, `LEGACY_HASHES` en `:62-88`,
`resolveConversationPrompt` en `:90-95`, tests `conversation.test.ts` (`:383`, `:415`).
Ninguna línea se había desplazado de forma que cambiara el cambio pedido.

**Desviación necesaria respecto al plan (T4):** el plan indica extraer las copias vigentes con
`git show HEAD:server/src/modules/settings/conversation-prompts.ts`. Eso es **incorrecto en este
repo**: los cambios de la ronda 1 no están commiteados, así que `HEAD` (f307134) devuelve la copia
*anterior* a la ronda 1 (hashes `48d6002`), no la vigente. Usé una copia del fichero del **working
tree** tomada antes de editarlo (`/tmp/rpgfix2/conversation-prompts.before.ts`) y generé los
literales del test con `tsx`, sin transcribirlos a mano.

---

## 2. Tareas ejecutadas

### T0 — Hashes de los defaults ANTES de tocar prompts (prerrequisito de C-13)

Script temporal `server/scripts/tmp-hash-prompts.ts` (borrado al terminar), mismo cálculo que
`resolveConversationPrompt`: sha256 del valor normalizado a LF.

| Clave | sha256 vigente | ¿Estaba ya en `LEGACY_HASHES`? |
|---|---|---|
| `globalSystemPrompt` | `8925c90f30d508febda33bdf81247820b390519a653d3f638c9eef241b6a5983` | **No** (solo `349e1cbd…`) — no se toca en esta ronda |
| `responseFormatPrompt` | `2f08365db8fffc8df0b0de7e42612e5f7870cf77d37071f4350e15535cf31914` | **No** (tiene `5ca3e971…`) — no se toca en esta ronda |
| `narratorPrompt` | `d62f7d0e7ab7c5080960e95990b7e412e52875665a28b178b8e9e27dc7b898bd` | **No** → añadido en T4 |
| `characterCoherencePrompt` | `d3c9017874ba694063b1b2613ed6c410bfce098f70e88467b566f83727d8fe35` | No aplica (sin cambios) |
| `livingWorldPrompt` | `580e9b8001053f8da05f3230c75e7fa489359b556b74ab7705823ee328d6cfc9` | **No** → añadido en T4 |
| `affinitySystemPrompt` | `e412a9d33419a9cffb98384a9a4dde771777f22a361aa3ef2ef9b61e8ff9a8c6` | No aplica (sin cambios) |

Confirma el diagnóstico del riesgo 1 del plan: sin T4, una instalación con el default de la ronda 1
guardado en Ajustes no habría recibido nada de esta ronda.

> Observación fuera de alcance (no ejecutada): `globalSystemPrompt` y `responseFormatPrompt` tienen
> el default vigente **sin** hash en `LEGACY_HASHES`. Cualquier ronda futura que los edite deberá
> capturar `8925c90f…` y `2f08365d…` antes de tocarlos, por el mismo motivo de C-13.

### T1 — Premisa falsa dentro de una pregunta (A-P1)

**Fichero:** `server/src/modules/settings/conversation-prompts.ts` (`livingWorldPrompt`).
**Cambio:** una sola frase insertada en el tercer párrafo:
«La premisa falsa puede venir dentro de la pregunta («¿te gustó el dibujo que te enseñé ayer?»):
corrige la premisa antes de contestar, y si el hecho seguía pendiente, responde desde que sigue
pendiente.» Se conserva **literal** «no añadas ningún detalle suyo», que asserta `conversation.test.ts`.
`memoryInjectionPrompt` **no** se tocó (habría exigido par nuevo en `PROMPT_FIXES`).

### T2 — Marcadores técnicos del narrador (N1/X2)

**Fichero:** `server/src/modules/settings/conversation-prompts.ts` (`narratorPrompt`).
**Cambio:** párrafo nuevo al final de «## Voz y formato», antes de «## Escenas vivas»:
«Los marcadores técnicos —[UBICACION:lugar], [AFINIDAD:Nombre:±N], [TIRADA:...]— no son prosa: el
sistema los extrae y los borra antes de mostrar la respuesta. Van en su propia línea, después del
último párrafo visible, y no se mencionan en el texto.»
Resto del prompt intacto, incluidos `{{PERSONAJES}}`, el ritmo de grupo y los desplazamientos
ejecutados. No se solapa con el rango de T1.

### T3 — Exención de formato y condición de la disculpa (X1/N1/B-F-04′)

**Fichero:** `server/src/core/conversation/context-builder.ts` (`AFFINITY_SELF_REPORT_INSTRUCTION`).
**Cambio:** dos líneas.
1. Línea del bloque `IMPORTANTE`: ahora nombra explícitamente la regla de formato («No la limitan
   la regla de formato («responde solo con las palabras que tu personaje dice en voz alta»), ni las
   de "calibración interna", "contexto silencioso" y anti-adulación…») y fija la posición («en su
   propia línea, después del último párrafo visible, sin romper el cierre de la escena»).
2. Última viñeta: se añade «Si en este turno el jugador se ha disculpado, la etiqueta no puede ser
   negativa.»
No se tocó la calibración ±1/±2 ni la viñeta de personajes ausentes (assertada por `:326`).
Sin hash: es constante de código, no pasa por `resolveConversationPrompt`.

### T4 — Los defaults nuevos llegan a instalaciones existentes (C-13)

**Ficheros:** `server/src/modules/settings/conversation-prompts.ts`, `server/tests/conversation.test.ts`.
**Cambio:** se **añadieron** (sin borrar los existentes) a `LEGACY_HASHES`:
- `narratorPrompt`: `d62f7d0e…` — «Copia vigente hasta §3 (párrafo de marcadores técnicos del narrador)».
- `livingWorldPrompt`: `580e9b80…` — «Copia vigente hasta §4 (premisa falsa dentro de una pregunta, A-P1)».

Test: al de `:415` se le añaden dos casos con las copias **de la ronda 1** embebidas como
`PREV_NARRATORPROMPT` / `PREV_LIVINGWORLDPROMPT` (generadas desde la copia pre-edición). El bucle
existente ya comprueba igualdad con el default nuevo, CRLF y que una edición del usuario
(`+ '\nMi añadido'`) no se pisa.

### T5 — Documentación

**Ficheros:** `docs/prompts-actuales.md`, `docs/qa-guide.md`.
- `npm run dump:prompts -w server` regenerado (20 790 bytes) tras T1-T3. El volcado contiene ya el
  párrafo de marcadores (línea 45) y la frase de la premisa falsa (línea 74). Su §4 sigue
  describiendo qué prompt corre según `fastLlmEnabled` (líneas 91 y 275).
- `docs/qa-guide.md`: fila nueva en la tabla de modos, tras `[UBICACION:…]`:
  `[AFINIDAD:…]` → narrador: debe emitirla en turnos con carga emocional; personaje: igual, en su
  propia línea tras el último párrafo visible.

### T6 — Regresión

Ver §4.

---

## 3. Tareas omitidas / bloqueadas

| ID | Estado | Motivo |
|---|---|---|
| **C-4 (D1)** | **BLOQUEADO — no ejecutado** | Política de delta en manos del usuario: (a) ±1/±2 sin suelo, (b) ±1/±2 con suelo `\|delta\| ≥ 3` en legacy + fast-LLM alineado, (c) suelo único ±8. Con la config por defecto (que prescribe ±1/±2) un suelo ±8 congela la afinidad. Sin decisión no se toca `resolveLegacyAffinityTags` (`engine.ts:1872`) ni el suelo de `:1981`. |
| **C-8 (D2)** | **BLOQUEADO — no ejecutado** | Reglamento de memorias en manos del usuario: director (`relacion`/`preferencia` ≥5, `engine.ts:2654`), analizador (prohibidos, ≥8, `:1952`), o umbral único p. ej. ≥6. Cambia cuántas memorias se crean en la config por defecto. |
| C-6 | Omitido (plan) | Defecto de API sin impacto de usuario; el cliente envía `characterId`. Riesgo alto en `resolveCharacterAndProvider`. |
| C-7 (D4) | Omitido (plan) | Requiere decisión de producto (celos explícitos vs `globalSystemPrompt`) y choca con el prefijo cacheado. |
| C-9 (D3) | Omitido (plan) | Es un default de configuración (`worldStateAutoUpdateEnabled`), no código. |
| C-11 | Omitido (plan) | Cambio de schema en `shared/types` (posesión de objetos). |
| `fastLlmAnalysisPrompt` | Omitido (plan) | No corre con `fastLlmEnabled=false`; se resuelve en D1/D2. |
| A-P9, C-M4, C-B1, B-F-08/09, C-M6 | Omitidos (plan) | Regla ya escrita y 1-2 instancias en N=1; el arreglo real de C-M6 es C-11. |
| §b1-§b8 de la v1 | No reaplicados | Ya estaban en el código (verificado por el planificador). |

---

## 4. Salida de tests y verificaciones

### `npm run test -w server` (tsx --test)

```
1..47
# tests 47
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

47 casos, **47 pasados, 0 fallidos**, sin filtros (ejecución completa de `tests/*.test.ts`).
Evolución: 44 casos antes de esta ronda (43 conv + settings/providers con 44 en el último run
registrado) → 47 tras añadir T1, T2, T3. El test de T4 se amplió (no es un `test()` nuevo).

Tests nuevos, todos en verde:
- `:21` *the world rule corrects a false premise asked as a question in both modes* (T1): footer
  con `/corrige la premisa antes de contestar/` en modo personaje y narrador; sigue presente
  `/no añadas ningún detalle suyo/`.
- `:22` *the narrator declares every technical marker and character mode does not* (T2): el system
  message del narrador contiene `/no son prosa: el sistema los extrae y los borra/` y
  `[AFINIDAD:Nombre:±N]`; en modo personaje **no** aparece ese párrafo.
- `:23` *the affinity self-report block exempts the tag from the format rule* (T3):
  `/No la limitan la regla de formato/`, `/en su propia línea, después del último párrafo visible/`,
  `/la etiqueta no puede ser negativa/` y, en el mismo contexto, `## Formato de respuesta — personaje`.
- `:24` *legacy copies…* (T4, ampliado): copias de la ronda 1 reconocidas, con CRLF, y edición del
  usuario preservada.

**Contraprueba de T4 (ejecutada una vez):** sustituyendo `d62f7d0e…` por ceros, el test falla con
`narratorPrompt: legacy hash no reconocido` y muestra el diff entre la copia y el default nuevo
(`- 'Los marcadores técnicos —…'`). Restaurado el hash, vuelve a verde. El test protege de verdad.

Tests preexistentes expuestos, todos en verde: `:40` (prefijo estable, `prefixCount` 3 intacto),
`:383` (`/no añadas ningún detalle suyo/` conservado literal), `:326` (bloque de autoinforme),
`:355` (guía de gestos solo en narrador), `:415`, `settings.test.ts:9` y `:50`, `providers.test.ts`.

### `npm run build -w server` (tsc)

`exit 0`, sin errores.

### `npm run lint -w server` (referencia)

`exit 1` con **11 errores, 36 warnings**, exactamente los 11 preexistentes y **ninguno** en ficheros
tocados por esta ronda: `app.ts`, `config.ts`, `core/context/context-extractor.ts`,
`core/image/providers/bzcomfy.image-provider.ts`, `modules/auth/auth.service.ts`,
`modules/characters/character.repository.ts` (×3), `modules/generate/generate.routes.ts` (×2),
`modules/providers/provider.routes.ts`. Criterio del plan cumplido: cero errores nuevos.

### Ficheros modificados en esta ronda

| Fichero | Cambio |
|---|---|
| `server/src/modules/settings/conversation-prompts.ts` | T1 (frase en `livingWorldPrompt`), T2 (párrafo en `narratorPrompt`), T4 (2 hashes nuevos, filas añadidas) |
| `server/src/core/conversation/context-builder.ts` | T3 (2 líneas de `AFFINITY_SELF_REPORT_INSTRUCTION`) |
| `server/tests/conversation.test.ts` | 3 tests nuevos + 2 constantes `PREV_*` + 2 casos en el test de legacy |
| `docs/prompts-actuales.md` | regenerado con `dump:prompts` |
| `docs/qa-guide.md` | fila `[AFINIDAD:…]` en la tabla de modos |
| `docs/reports/programador-resultado.md` | este informe |
| `docs/reports/programador-resultado-ronda1.md` | histórico de la ronda 1 (no se perdió) |

Scripts temporales (`tmp-hash-prompts.ts`, `tmp-before.ts`, `tmp-gen.ts`, `tmp-inject.mjs`)
creados y borrados; no queda nada en `server/scripts/` salvo `dump-prompts.ts`.
`git status` no muestra artefactos nuevos: `dist/` está ignorado.

---

## 5. Verificaciones pendientes (fuera de lo que los tests pueden probar)

1. **LLM vivo — N1 (prioridad).** Los tests prueban qué texto se inyecta, no que el modelo obedezca.
   Re-jugar QA-C y contar `[AFINIDAD:…]` en modo narrador (línea base: **0/6**, afinidad final
   50/50). Éxito: etiqueta presente en los turnos con carga emocional y afinidad final ≠ 50/50.
2. **LLM vivo — A-P1.** QA-A T5 con premisa falsa dentro de una pregunta; la línea base aceptaba el
   suceso («me lo he mirado como veinte veces»). Éxito: corrige la premisa sin añadir detalles.
3. **LLM vivo — B-F-04′.** QA-B T6 con disculpa; línea base −2. Éxito: sin delta negativo.
4. **LLM vivo — X1.** Comprobar que la etiqueta aparece en su propia línea y **no** intercalada en
   el diálogo en modo personaje (línea base 4/9 emisiones).
5. **BD real (C-13).** Con copia de seguridad previa: arrancar, `GET /api/settings` y comprobar que
   `narratorPrompt` y `livingWorldPrompt` traen el texto nuevo en una instalación cuyo valor guardado
   sea el de la ronda 1. Los tests lo cubren unitariamente; falta la prueba con fichero SQLite real.
6. **Navegador (C-2, heredado).** Sigue sin verificarse en navegador real que las etiquetas técnicas
   no aparezcan durante el streaming (~2 s). No es de esta ronda.
7. **D1/D2/D3/D4.** Bloquean C-4, C-8, C-9 y C-7 respectivamente; sin respuesta del usuario no hay
   cambio de código que hacer.
