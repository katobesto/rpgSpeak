# Programador — resultado de la ronda de fixes

**Plan ejecutado:** `docs/plan-trabajo.md` (derivado de `docs/reports/prompt-mejoras.md` v1).
**Dependencia usada:** `agt_2322fc10802e422d9317d9275900c0a6` · `run_d40ac726-6ecb-4612-839f-68181caaedbf`
(planificador). Su plan se leyó de disco y se re-verificó contra el código antes de cada tarea.
**Estado:** 8 tareas ejecutadas, 2 bloqueadas por decisión de política (C-4, C-8), 5 puntos del
informe omitidos con motivo (ya justificados por el planificador y confirmados aquí).
**No se ha hecho commit.** `git status` sigue mostrando los cambios como modificaciones locales.

---

## 1. Tareas ejecutadas

### T0 — Captura de hashes ANTES de tocar prompts (C-13)

No es un cambio de código: es la foto previa que C-13 necesita. Ejecutada con un script
temporal contra los valores de serie de `HEAD`:

| Clave | sha256 de la copia de serie | ¿Estaba en `LEGACY_HASHES`? |
|---|---|---|
| `globalSystemPrompt` | `8925c90f…b6a5983` | no |
| `responseFormatPrompt` | `5ca3e971…06a1c1e518` | no |
| `narratorPrompt` | `6bd970cb…20882134` | no |
| `characterCoherencePrompt` | `d3c90178…727d8fe35` | no |
| `livingWorldPrompt` | `0afca5f7…cfc0a770a` | no |
| `affinitySystemPrompt` | `e412a9d3…e8ff9a8c6` | no |

**Ninguna** de las seis tenía su copia vigente reconocida. Las tres que esta ronda modifica
son precisamente las que se quedaban fuera de la actualización (ver T7).

### T1 — C-1 + C-2 + C-12: etiquetas técnicas nunca visibles

| Fichero | Cambio |
|---|---|
| `server/src/core/conversation/engine.ts` | Nueva función pura `stripTechnicalTags(content, which)`: retira `[AFINIDAD:…]` / `[UBICACION:…]`/`[LOCATION:…]`, colapsa el doble salto huérfano entre párrafos y recorta también por el **inicio** (el `trimEnd()` anterior dejaba el mensaje empezando por línea en blanco cuando la etiqueta iba en la cabecera). Sustituye los tres `replace(...).trimEnd()` de `:1195`, `:1272` y `:1294`. |
| `server/src/modules/generate/generate.routes.ts` | `/sync` ya no resuelve con la concatenación de tokens crudos: nuevo `buildSyncPayload()` (puro) que arma la respuesta desde `onDone` con `content` limpio, `locationUpdate` y `affinityUpdates`. Cierra A-P2.2/B-F-03 **y** A-P10. |
| `client/src/utils/technicalTags.ts` | **Nuevo.** `stripTechnicalTagsForDisplay()`: suprime las etiquetas en el render. |
| `client/src/components/chat/MessageItem.tsx` | `html` parte de `stripTechnicalTagsForDisplay(message.content)`. Se filtra en el render y no en `onToken` para no alterar el texto que el store reenvía al servidor. |

`which: 'affinity' | 'location'` conserva el orden del motor: la ubicación se parsea antes de
borrarse, así que la limpieza de afinidad no puede destruirla.

### T2 — C-3: la rama legacy acota la afinidad a los personajes de la escena

| Fichero | Cambio |
|---|---|
| `server/src/core/conversation/engine.ts` | Nueva `resolveLegacyAffinityTags(tags, allChars, sceneChars, affinityOf)` (pura: no toca BD ni logs). Empareja con `matchCharacterName`, descarta lo que no está en `sceneChars` (lista `excluded`), separa `unknown` y acumula dos etiquetas del mismo personaje sobre el valor ya calculado. `charsInScene` pasa a exportada y se usa en la rama legacy igual que en fast-LLM. |
| `server/src/core/conversation/context-builder.ts` | Backstop de prompt en `AFFINITY_SELF_REPORT_INSTRUCTION`: «Solo personajes presentes en la escena o que intervienen en este turno: NUNCA un personaje ausente». Añadida además la cláusula de que una disculpa o retractación no baja la afinidad (B-F-04). |

No se ha tocado la calibración ±1/±2: sigue siendo deliberada (el defecto real es el suelo del
parser, que es la tarea bloqueada C-4).

### T3 — C-5a + C-5b + §2: contradicción de formato en modo personaje

| Fichero | Cambio |
|---|---|
| `server/src/modules/settings/conversation-prompts.ts` | `responseFormatPrompt`: dos frases nuevas — el desempate explícito con cualquier instrucción de gestos del turno y la prohibición de copiar el prefijo `**Nombre:**` del historial. |
| `server/src/core/conversation/context-builder.ts` | `GESTURE_FORMAT_INSTRUCTION` deja de inyectarse en modo personaje (donde contradecía a `responseFormatPrompt` en el **mismo** system message) y pasa al modo narrador. `HISTORY_ATTRIBUTION_NOTE` se mantiene en ambos. |
| `server/src/core/conversation/engine.ts` | C-5a: el guardián de voz deja de estar gated por `wasNarrator === narratorMode`. Nueva `shouldCheckPreviousVoice()` y la directiva se redacta con el modo del turno **anterior** (era un bug latente: con la condición vieja el argumento siempre coincidía, al abrirla había que pasar `wasNarrator`). |

### T4 — §3 + §7: desplazamientos y coherencia por modo

| Fichero | Cambio |
|---|---|
| `server/src/modules/settings/conversation-prompts.ts` | `narratorPrompt`: «No todos tienen que hablar…» (sustituye el permiso tibio que producía C-M1) y obligación de **ejecutar** el desplazamiento declarado por el jugador en la misma respuesta, emitiendo `[UBICACION:…]` (A-P7/C-M2). |
| `server/src/core/conversation/context-builder.ts` | `buildSceneCoherenceBlock` ramifica por modo: el narrador recibe la instrucción de emitir `[UBICACION:…]`; el personaje recibe «no cambies de lugar por tu cuenta, reacciona en el lugar actual» (pedirle la etiqueta contradecía su formato de solo diálogo: A-P3). Refuerzo de continuidad de objetos (C-M6). |

### T5 — §4 + §5: anti-falsificación del pasado y promesas

| Fichero | Cambio |
|---|---|
| `server/src/modules/settings/conversation-prompts.ts` | `livingWorldPrompt` (footer, cerca del punto de generación): si el jugador da por hecho un suceso ausente del historial y de las memorias, responder desde la ausencia del recuerdo y **no añadir detalle suyo**; la regla no se relaja con la afinidad (A-P1). |
| `server/src/modules/settings/settings.service.ts` | `memoryInjectionPrompt`: viñeta «Una promesa pendiente sigue pendiente…» (A-P6). |
| `server/src/db/migrations.ts` | Par nuevo en `PROMPT_FIXES.memoryInjectionPrompt` con guarda. Sin él, el nuevo default **no llegaba** a ninguna instalación existente: esta clave no está en `CONVERSATION_PROMPTS` y solo se actualiza por parches. |

### T6 — C-10: detector de fórmulas repetidas

`server/src/core/conversation/context-builder.ts`: `NGRAM_SIZE` 5 → 4 (la fórmula «como si le
hubieras…» tiene 4 palabras) y nueva constante `OPENING_MATCH_WORDS = 3` en lugar del 4 exacto
(«Rika se queda **a**…» vs «…**con**…» ya no coincide exactamente pero sí en 3). El tope de 3
frases y el requisito de ≥2 turnos distintos acotan los falsos positivos.

### T7 — C-13: hashes legacy de la copia sustituida

`server/src/modules/settings/conversation-prompts.ts`: añadidos a `LEGACY_HASHES` los tres
hashes de T0 de las claves que esta ronda modifica (`responseFormatPrompt`, `narratorPrompt`,
`livingWorldPrompt`). No se han sustituido los existentes ni se han añadido hashes de las tres
claves intactas.

El test que el informe proponía (`conversation.test.ts:112-118`) **no protegía nada** (itera el
default actual, cuyo hash no está listado). Se ha añadido uno real que sí falla si falta un
hash, con las copias antiguas **extraídas de `git show HEAD:`** en vez de transcritas a mano, y
que comprueba también CRLF y que una edición del usuario no se pisa.

### T8 — Documentación (§8)

| Fichero | Cambio |
|---|---|
| `server/scripts/dump-prompts.ts` | **Nuevo.** Regenera el volcado desde el código. |
| `server/package.json` | Script `dump:prompts`. |
| `docs/prompts-actuales.md` | Regenerado (20 KB): los 6 prompts editables, los bloques fijos (`AFFINITY_SELF_REPORT_INSTRUCTION`, `GESTURE_FORMAT_INSTRUCTION` con su modo, `HISTORY_ATTRIBUTION_NOTE`, las dos variantes de `buildSceneCoherenceBlock`, `MEMORY_EXTRACTION_INSTRUCTION`), los defaults que **no** viven en `CONVERSATION_PROMPTS` y una tabla de qué prompt manda en cada ruta. |
| `docs/qa-guide.md` | Tabla de criterios por modo, para que el QA no evalúe el modo personaje con la vara del narrador (era el defecto que producía rojos falsos). |

Para el volcado se exportaron cuatro constantes que eran locales en `context-builder.ts` y una
en `engine.ts`. Es el único cambio en código productivo que no pedía una tarea: sin él, el
documento vuelve a desfasarse en la siguiente ronda.

### T9 — Regresión

Ver §4.

---

## 2. Tareas bloqueadas y omitidas

### Bloqueadas (no ejecutadas, requieren decisión del usuario)

**C-4 (D1) — política única de delta de afinidad.** Sin tocar. Hoy conviven tres reglas:
`AFFINITY_SELF_REPORT_INSTRUCTION` pide ±1/±2 (`context-builder.ts:413`), la rama legacy no
filtra ninguna magnitud (`engine.ts`, bloque `AFFINITY_RE`) y el analizador rápido pide ±5 con
parser que exige ≥8 (`engine.ts:1885`). **El comentario de `engine.ts:1884` sigue siendo falso**
(«The prompt already asks for ≥8»): el default pide ±5. Aplicar un suelo sin decidir la política
congelaría la afinidad en la ruta por defecto, que es la que emite ±1/±2.

**C-8 (D2) — qué reglamento de memorias gana.** Sin tocar. `MEMORY_EXTRACTION_INSTRUCTION`
admite `relacion`/`preferencia` con importancia ≥5; el default del fast-LLM las prohíbe y exige
≥8. Con `fastLlmEnabled=false` solo corre el primero.

### Omitidas (fuera de alcance, confirmado contra el código)

| ID | Motivo |
|---|---|
| C-6 | Defecto de API sin impacto en el usuario: el cliente ya manda `characterId` (`MessageInput.tsx:60`). |
| C-7 | Exponer el estado de terceros choca con el filtrado por testigo y con la estabilidad del prefijo cacheado. Necesita diseño propio. |
| C-9 | La red de seguridad ya existe (`fixLocation` → `refineWorldStateAsync`); es decisión de configuración (D3: `worldStateAutoUpdateEnabled` está en `false`). |
| C-11 | Exige extender `SceneDirectorState` en `shared/`. |
| §9/§10 y severidad baja | No entran en la ronda. |

---

## 3. Desviaciones del plan

1. **Línea base de tests.** El plan estimaba ~18 tests; el repo tenía **34** (`providers.test.ts`
   tiene más casos de los contados). No es un fallo del plan: el conteo de casos de ese fichero
   no estaba verificado en modo Plan.
2. **`/sync` con `onToken: () => {}`.** El plan pedía «usar `content` de `onDone`». Se mantiene un
   `onToken` vacío porque es opcional pero el motor lo invoca incondicionalmente
   (`onToken(blockedText)` en el camino NSFW, `engine.ts:774`): sin él, el turno bloqueado
   fallaría con `TypeError` en lugar de devolver el texto de bloqueo.
3. **Exportaciones para el volcado** (ver T8).
4. **Error de compilación introducido y corregido.** La primera versión de T2 usaba
   `update.previousAffinity` sin comprobar: `tsc` falló con `TS18048`. Corregido con
   `?? update.newAffinity`. El build final pasa.

---

## 4. Tests

**Antes de empezar:** `npm run test -w server` → **34 pasados, 0 fallidos**.
**Al terminar:** `npm run test -w server` → **44 pasados, 0 fallidos** (10 nuevos).

```
1..44
# tests 44
# suites 0
# pass 44
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 339.596959
```

Ninguno de los 34 preexistentes se ha modificado: los 10 añadidos son casos nuevos. Tests
nuevos y qué protegen:

| Test | Tarea |
|---|---|
| `technical tags never reach the visible content, not even as the first line` | T1 |
| `/sync resolves with the clean content and the turn side effects` | T1 |
| `legacy affinity tags only move characters present in the scene` | T2 |
| `the affinity self-report block forbids tagging absent characters` | T2 |
| `variety detection catches four-word formulas and near-identical openings` | T6 |
| `character mode never receives the gesture guide it contradicts` | T3 |
| `voice guard also runs when the mode changes from narrator to character` | T3 |
| `scene coherence asks for [UBICACION] only where the format allows it` | T4 |
| `legacy copies of the prompts edited in this round still receive the new default` | T7 |
| `the pending-promise rule reaches installations that already saved the memory prompt` | T5 |

### Otras comprobaciones

| Comando | Resultado |
|---|---|
| `npm run build -w server` | **OK** (exit 0) |
| `npm run build -w client` | **OK** (exit 0, 1635 módulos) |
| `npm run lint -w server` | **Falla con 11 errores, todos preexistentes.** Verificado por script: ninguno cae en una línea modificada por esta ronda (`app.ts`, `config.ts`, `context-extractor.ts`, `bzcomfy.image-provider.ts`, `auth.service.ts`, `character.repository.ts`, `generate.routes.ts:942/1067` —zona de scene-image intacta—, `provider.routes.ts`). No se han arreglado para no ampliar el alcance. |

---

## 5. Verificaciones pendientes (no acreditadas aquí)

1. **Formato real con un LLM (T3/T4/T5).** Los tests demuestran **qué texto se inyecta** en cada
   modo, no que el modelo obedezca. Falta jugar turnos de verdad y comprobar: que el modo
   personaje deja de narrar gestos, que el narrador ejecuta el desplazamiento con `[UBICACION:…]`
   y que un personaje ausente no recibe etiqueta.
2. **Supresión de etiquetas en el cliente (T1).** Verificado por tipos y build, no en navegador:
   falta ver una respuesta en streaming (la etiqueta no debe aparecer los ~2 s previos al evento
   `done`) y una respuesta guardada con `/sync`.
3. **`/sync` end-to-end.** El payload está probado de forma aislada; falta una llamada real con
   un modelo (requiere `overrides.model` y un proveedor vivo).
4. **D3.** Con `worldStateAutoUpdateEnabled=false` la ubicación sigue dependiendo de que el
   narrador emita la etiqueta; el backstop de código no se activa. Es decisión de configuración.
5. **Re-jugar la QA.** Los arreglos de prompt (§2-§7) deben revalidarse con los escenarios A/B/C;
   esta ronda puede haber movido problemas de sitio (p. ej. el modo personaje ya no tiene guía de
   gestos: si el formato correcto resultara ser con gestos, hay que reabrir §2 en lugar de
   reintroducir la guía en ese modo).
