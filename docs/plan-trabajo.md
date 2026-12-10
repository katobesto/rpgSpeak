# Plan de trabajo — ronda 2 (programador / Build)

**Objetivo:** distribuir el trabajo de corrección derivado de `docs/reports/prompt-mejoras.md`.
**Este plan NO modifica código.** Cada tarea indica ID del informe, ficheros, cambio concreto y criterio de verificación.

**Base verificada hoy (no heredada del informe):** `server/src/modules/settings/conversation-prompts.ts`, `server/src/core/conversation/engine.ts`, `server/src/core/conversation/context-builder.ts`, `server/src/modules/generate/generate.routes.ts`, `client/src/utils/technicalTags.ts`, `client/src/components/chat/MessageItem.tsx`, `server/src/db/migrations.ts`, `server/tests/{conversation,settings,providers}.test.ts`, `server/package.json`.

> **Sobrescribe el plan de la ronda 1** (que ya se ejecutó: ver `docs/reports/programador-resultado.md`).
> El informe en disco (`docs/reports/prompt-mejoras.md`, 212 líneas) es la **v1**: sus §b1-§b8 y 8 de sus 13 arreglos de código **ya están aplicados**. La revisión vigente (ronda 2) llegó por el foro como resultado de `agt_10b0425193ff43e79b4e8854e44908ff` · `run_e1e512ca-b010-4e39-891d-abf5de143226`; su texto aún **no está en disco**. Las tareas de prompt de este plan salen de ahí.

---

## 1. Verificación de los 13 arreglos contra el código actual

| ID | ¿Sigue aplicando? | Dónde está HOY (leído hoy) |
|---|---|---|
| C-1 | **CERRADO** | `/sync` resuelve con `buildSyncPayload()` (`generate.routes.ts:235-246`) usando `content` limpio + `locationUpdate` + `affinityUpdates` de `onDone` (`:344-355`, con `onToken: () => {}` deliberado). Test: `conversation.test.ts:280`. |
| C-2 | **CERRADO en código** (verificación en navegador pendiente) | `client/src/utils/technicalTags.ts` (nuevo) + `MessageItem.tsx:152` (`stripTechnicalTagsForDisplay`). Servidor: `stripTechnicalTags` (`engine.ts:517-529`). |
| C-3 | **CERRADO** | Rama legacy acotada con `charsInScene` (`engine.ts:1287-1292`) y `resolveLegacyAffinityTags` (`:1851-1879`, descarta ausentes en `:1867-1870`). Test: `conversation.test.ts:298`. |
| C-4 | **ABIERTO — BLOQUEADO (D1)** | `resolveLegacyAffinityTags` aplica cualquier magnitud (`engine.ts:1872`); el suelo solo existe en la ruta fast-LLM (`:1981`, `Math.abs(delta) < 8`). |
| C-5 | **CERRADO** (ambos sentidos) | Guardián de voz: `shouldCheckPreviousVoice` (`engine.ts:503-505`), usado en `:1042`. Test: `:374`. Inyección de `GESTURE_FORMAT_INSTRUCTION`: solo modo narrador (`context-builder.ts:987`). Test: `:355`. |
| C-6 | **ABIERTO** | `engine.ts:152-154`: `characterId ?? activeCharacterId ?? characters[0]?.characterId`. El cliente manda `characterId` (`MessageInput.tsx:60`) → defecto de API. |
| C-7 | **ABIERTO (decisión D4)** | `context-builder.ts:1055-1057`: en modo personaje solo se inyecta la afinidad del que habla. |
| C-8 | **ABIERTO — BLOQUEADO (D2)** | `MEMORY_EXTRACTION_INSTRUCTION` (`engine.ts:2648-2655`) admite `relacion`/`preferencia` ≥5; el parser fast-LLM exige importancia ≥8 (`:1952`) y su suelo de delta es ±8 (`:1981`). `fastLlmEnabled=false` por defecto (`settings.service.ts:65`) → solo corre el primero. |
| C-9 | **ABIERTO (decisión D3, no de código)** | `buildSceneCoherenceBlock` ya ramifica por modo (`context-builder.ts:799-816`). El backstop existe pero está apagado: `worldStateAutoUpdateEnabled: false` (`settings.service.ts:234`). |
| C-10 | **CERRADO** | `NGRAM_SIZE = 4` y `OPENING_MATCH_WORDS = 3` (`context-builder.ts:500-505`), comparación parcial en `:552`. Test: `conversation.test.ts:342`. |
| C-11 | **ABIERTO** | El director de escena registra PNJs, no objetos. Cambio de schema en `shared/`. |
| C-12 | **CERRADO** | `stripTechnicalTags` recorta el hueco al inicio y colapsa `\n{3,}` (`engine.ts:524-528`). Test: `conversation.test.ts:262`. |
| C-13 | **ABIERTO y crítico para esta ronda** | `LEGACY_HASHES` (`conversation-prompts.ts:62-88`) + `resolveConversationPrompt` (`:90-95`). Ver §3 T0 y T4. |

### Verificación de los §b del informe (v1)

**Ya aplicados, no volver a proponer:** §1 `globalSystemPrompt` (no se aplicó la cláusula de celos; ver D4), §2 `responseFormatPrompt` (desempate `:13` y prohibición del prefijo `:14`), §3 `narratorPrompt` (ritmo de grupo `:26`, desplazamientos ejecutados `:27`), §4 `livingWorldPrompt` (`:44`), §5 `memoryInjectionPrompt` (default en `settings.service.ts` + par en `migrations.ts:622-626`), §6 `AFFINITY_SELF_REPORT_INSTRUCTION` (`context-builder.ts:416`), §7 `buildSceneCoherenceBlock` por modo, §8 documentación (`server/scripts/dump-prompts.ts` + `docs/prompts-actuales.md` regenerado + `docs/qa-guide.md:37-49` con criterios por modo).

### Hallazgos abiertos de la revisión vigente (ronda 2) que sí generan trabajo

| ID | Estado | Causa verificada hoy |
|---|---|---|
| **A-P1** premisa falsa dentro de una pregunta (hecho pasado inventado) | ABIERTO | `livingWorldPrompt:44` solo cubre el caso afirmativo («da por hecho un suceso»); no la premisa interrogativa ni el hecho pendiente. |
| **N1** afinidad congelada en modo narrador (0/6 turnos con `[AFINIDAD:…]`) | ABIERTO | **Verificado:** el bloque `AFFINITY_SELF_REPORT_INSTRUCTION` SÍ se inyecta en modo narrador (`context-builder.ts:1113`, empujado en `:1601-1604`; `needsSplit` es `true` siempre, `:1404`). La causa no es la ausencia del bloque: `narratorPrompt` declara solo `[UBICACION]` y `[TIRADA]` como marcadores y exige cerrar con una apertura (`conversation-prompts.ts:27`), así que el modelo lee la etiqueta como prosa prohibida. **Causa inferida**: confirmar exige re-jugar. |
| **B-F-04′** una disculpa restó afinidad (−2) | ABIERTO | La regla ya existe (`context-builder.ts:417`) pero es la única viñeta que exige una comprobación condicional. Es obediencia, no redacción. |
| **X1** «responde solo con diálogo» vs «emite una línea `[AFINIDAD:…]`» en el mismo system message | ABIERTO | La exención de `:409` enumera «calibración interna», «contexto silencioso» y anti-adulación, **no** la regla de formato. Emisión observada: 4/9 en modo personaje, 0/6 en narrador. |

---

## 2. Alcance de la ronda

### Entra ahora (T0-T5)

Cambios de prompt acotados y verificables por construcción de contexto (T1-T3), su obligación de `LEGACY_HASHES` (T0 y T4), la documentación que los acompaña (T5) y la regresión (T6). Motivo: son los únicos hallazgos abiertos con causa localizada y cambio pequeño; todo lo demás o está cerrado o depende de una decisión del usuario.

### Fuera de esta ronda (justificado)

| ID | Por qué se deja |
|---|---|
| **C-4** | **BLOQUEADO — D1.** Aplicar un suelo sin decidir la política congelaría la afinidad en la ruta por defecto (que prescribe ±1/±2, `context-builder.ts:413`). |
| **C-8** | **BLOQUEADO — D2.** Unificar tipos/umbrales de memoria cambia cuántas memorias se crean en la config por defecto. |
| C-6 | Defecto de API sin impacto en el usuario (el cliente ya manda `characterId`). Cambiar `resolveCharacterAndProvider` (`engine.ts:100-161`) afecta a todos los caminos de resolución y a conversaciones sin `activeCharacterId`. Riesgo > beneficio en una ronda de fixes. |
| C-7 | Exponer el estado emocional de terceros choca con el filtrado por testigo y con la estabilidad del prefijo cacheado (test `conversation.test.ts:40`, que fija el prefijo). Necesita diseño propio + D4. |
| C-9 | El mecanismo ya existe; la decisión es de configuración (`worldStateAutoUpdateEnabled`), no de código. Ver D3. |
| C-11 | Registro de posesión de objetos: exige extender `SceneDirectorState` en `shared/types/index.ts`, el prompt del director y su inyección. Es un cambio de schema, no un fix. |
| Reescribir `fastLlmAnalysisPrompt` | No corre con `fastLlmEnabled=false` (`settings.service.ts:65`). Su desalineación se resuelve en D1/D2. |
| A-P9, C-M4, C-B1, B-F-08/F-09, C-M6 | Regla ya escrita y 1-2 instancias en N=1 partida; el arreglo real de C-M6 es C-11. Añadir prohibiciones sube tokens y aplana la prosa. |

### Decisiones pendientes del usuario (bloqueantes)

**D1 — C-4: ¿qué política de delta de afinidad manda?** Hoy conviven dos reglamentos: el autoinforme prescribe ±1/±2 (`context-builder.ts:413`) y el parser legacy no filtra nada (`engine.ts:1872`), mientras el analizador rápido prescribe ±5 y su parser exige ≥8 (`engine.ts:1981`). El comentario de `engine.ts:1979-1980` («The prompt already asks for ≥8») es falso para la ruta activa.
Pregunta concreta: *¿los cambios de afinidad en la configuración por defecto deben ser (a) ±1/±2 sin suelo — C-4 se cierra documentando, sin código; (b) ±1/±2 con un suelo de `|delta| ≥ 3` en la rama legacy y el fast-LLM alineado a la misma cifra; o (c) un suelo único ±8 — con la config por defecto la afinidad casi nunca se movería?* Recomendada: (b), porque elimina el ruido observado (−2/−4) sin congelar la relación.

**D2 — C-8: ¿qué reglamento de memorias gana?** `MEMORY_EXTRACTION_INSTRUCTION` admite `relacion`/`preferencia` con importancia ≥5 (`engine.ts:2654`); el analizador rápido los prohíbe y su parser exige ≥8 (`engine.ts:1952`).
Pregunta concreta: *¿gana el reglamento del director de escena (documentar y corregir el texto inactivo del analizador), gana el del analizador (subir el umbral del director, menos memorias con la config por defecto), o se define un umbral único para tipos comunes (p. ej. ≥6) documentando qué prompt corre según `fastLlmEnabled`?* Recomendada: la tercera.

**D3 — C-9 (no bloqueante, decide un default).** ¿Se activa `worldStateAutoUpdateEnabled` por defecto (`settings.service.ts:234`)? Añade una llamada al LLM por turno cada ~6 mensajes. Alternativa: dejarla apagada y aceptar que en modo personaje `currentLocation` casi nunca avanza (lo que `buildSceneCoherenceBlock` ya mitiga en el prompt).

**D4 — C-7 (no bloqueante, decide producto).** ¿Se quieren celos/competencia explícitos entre personajes (QA-B F-06) a costa de `globalSystemPrompt:6` («sin forzar conflictos, romance») y del canal actual, que solo expone la afinidad del que habla?

---

## 3. Tareas

### T0 — Capturar los hashes de los defaults ANTES de tocar prompts
**ID informe:** C-13 (prerrequisito obligatorio; es el paso que se olvida siempre).
**Ficheros:** ninguno del producto. Comando puntual o script temporal.
**Cambio:** calcular el `sha256` del valor **actual** de cada clave de `CONVERSATION_PROMPTS` normalizada a LF, exactamente como compara `resolveConversationPrompt` (`conversation-prompts.ts:93`):
```bash
node --input-type=module -e "
import { createHash } from 'node:crypto';
import { CONVERSATION_PROMPTS } from './server/src/modules/settings/conversation-prompts.ts';
for (const [k, v] of Object.entries(CONVERSATION_PROMPTS))
  console.log(k, createHash('sha256').update(v.replace(/\r\n/g, '\n')).digest('hex'));
"
```
(Con `tsx` del workspace: `npx tsx --eval …` o un script temporal; borrarlo al terminar.)
**Criterio de aceptación:** tabla clave → hash actual → «¿está ya en `LEGACY_HASHES`?». Esperado: el default **vigente** de `narratorPrompt` y `livingWorldPrompt` (los que una instalación recibió tras la ronda 1) **no** está listado — los hashes actuales son de copias *anteriores* (`:72-77`, `:82-86`). Sin este dato, T1 y T2 no llegan a ninguna instalación existente.
**Dependencias:** ninguna. **Bloquea** T1, T2 y T4.

---

### T1 — Premisa falsa dentro de una pregunta
**ID informe:** A-P1 (revisión vigente §1).
**Ficheros:** `server/src/modules/settings/conversation-prompts.ts` — valor de `livingWorldPrompt` (`:41-44`).
**Cambio:** reemplazar el tercer párrafo por este (añade una frase al vigente; **conserva literal** «no añadas ningún detalle suyo», que assertan los tests `conversation.test.ts:393` y `:399`):
```
Si el jugador da por hecho un suceso compartido que no consta en el historial ni en las memorias, responde desde la ausencia de ese recuerdo —extrañeza, corrección, «eso no ha pasado»— y no añadas ningún detalle suyo. La premisa falsa puede venir dentro de la pregunta («¿te gustó el dibujo que te enseñé ayer?»): corrige la premisa antes de contestar, y si el hecho seguía pendiente, responde desde que sigue pendiente. Un personaje con vínculo y afecto tiene la misma tentación de seguir la corriente que un PNJ: la regla no se relaja con la afinidad.
```
**No tocar** `memoryInjectionPrompt` en esta ronda: la frase nueva lo cubre y esa clave exige un par nuevo en `PROMPT_FIXES` (`migrations.ts:612-627`) — coste alto para una regla ya duplicada.
**Criterio de verificación:** test nuevo en `server/tests/conversation.test.ts` sobre el footer de `buildContext` en **ambos modos**: `assert.match(footer, /corrige la premisa antes de contestar/)` y sigue en verde `:383` («scene coherence asks for [UBICACION] only where the format allows it»), que asserta `/no añadas ningún detalle suyo/`. Comprobación observable (requiere LLM vivo, fuera del alcance de los tests): QA-A T5 → el personaje corrige la premisa y no añade detalles del dibujo.
**Dependencias:** **T0**.

---

### T2 — Marcadores técnicos del narrador (afinidad congelada en modo narrador)
**ID informe:** N1 + X2 (revisión vigente §2).
**Ficheros:** `server/src/modules/settings/conversation-prompts.ts` — `narratorPrompt` (`:18-34`).
**Cambio:** insertar un párrafo nuevo al final de «## Voz y formato» (tras la línea `:23`, antes de `## Escenas vivas`):
```
Los marcadores técnicos —[UBICACION:lugar], [AFINIDAD:Nombre:±N], [TIRADA:...]— no son prosa: el sistema los extrae y los borra antes de mostrar la respuesta. Van en su propia línea, después del último párrafo visible, y no se mencionan en el texto.
```
Conservar el resto del prompt carácter a carácter, incluido `{{PERSONAJES}}` (`:34`) y las reglas de ritmo de grupo (`:26`) y desplazamientos ejecutados (`:27`) ya corregidas.
**Criterio de verificación:** test nuevo: en modo narrador, el system message construido por `buildContext` contiene `/no son prosa: el sistema los extrae y los borra/` y `[AFINIDAD:Nombre:±N]`; en modo personaje **no** contiene ese párrafo. Prueba observable: QA-C → `[AFINIDAD:…]` en los turnos con carga emocional (hoy 0/6) y afinidad final distinta de 50/50.
**Dependencias:** **T0**. Independiente de T1 (otra clave del mismo fichero: no editar el mismo rango).

---

### T3 — Exención de formato y condición de la disculpa en el autoinforme
**ID informe:** X1 + N1 + B-F-04′ (revisión vigente §3).
**Ficheros:** `server/src/core/conversation/context-builder.ts` — `AFFINITY_SELF_REPORT_INSTRUCTION` (`:406-417`).
**Cambio:** dos líneas.
1. Sustituir la línea **`:409`** por:
```ts
  `IMPORTANTE — la etiqueta NO es diálogo, narración ni adulación: el sistema la extrae y la BORRA antes de mostrar tu respuesta al jugador. No la limitan la regla de formato («responde solo con las palabras que tu personaje dice en voz alta»), ni las de "calibración interna", "contexto silencioso" y anti-adulación: emitirla nunca las viola. Va en su propia línea, después del último párrafo visible, sin romper el cierre de la escena. Es la ÚNICA vía por la que la relación puede evolucionar: si no la emites, la afinidad queda congelada aunque la escena la haya movido.\n` +
```
2. Sustituir la última viñeta (**`:417`**) por:
```ts
  `- Una disculpa, una retractación o un intento de arreglo NO bajan la afinidad: como mucho la mantienen. Solo un hecho nuevo (otra ofensa, un desprecio, una traición) la baja. Si en este turno el jugador se ha disculpado, la etiqueta no puede ser negativa.`;
```
**No tocar** la calibración ±1/±2 (`:413-415`) ni la viñeta de ausentes (`:416`): son deliberadas y la segunda está assertada por el test `:326`.
**Criterio de verificación:** test nuevo (o extensión del `:326`) que asserte sobre el bloque inyectado: `/No la limitan la regla de formato/` y `/la etiqueta no puede ser negativa/`. Además, en modo personaje, el mismo contexto debe contener `responseFormatPrompt` y el bloque sin contradicción (assert de ambas cadenas en el mismo `buildContext`). **Sin hash**: es constante de código, no pasa por `resolveConversationPrompt`.
**Dependencias:** ninguna (paralela a T1 y T2).

---

### T4 — Hacer llegar los defaults nuevos a instalaciones existentes
**ID informe:** C-13.
**Ficheros:** `server/src/modules/settings/conversation-prompts.ts` (`LEGACY_HASHES`, `:62-88`), `server/tests/conversation.test.ts`.
**Cambio:**
1. **Añadir** a `LEGACY_HASHES.narratorPrompt` (`:72-77`) y a `LEGACY_HASHES.livingWorldPrompt` (`:82-86`) el hash capturado en T0 del valor vigente antes de T1/T2, con el comentario de costumbre («Copia vigente hasta …»). **No sustituir** los hashes existentes: cada clave admite varias copias de serie (comentario `:55-61`).
2. `AFFINITY_SELF_REPORT_INSTRUCTION` (T3) **no** lleva hash.
3. Test nuevo en `server/tests/conversation.test.ts`, junto al existente `:415`: embeber las copias **vigentes antes de esta ronda** de `narratorPrompt` y `livingWorldPrompt` (extraerlas de `git show HEAD:server/src/modules/settings/conversation-prompts.ts`, no transcribirlas a mano) y assertar `resolveConversationPrompt(key, copia) === CONVERSATION_PROMPTS[key]`, también con CRLF, y que una edición del usuario (`copia + '\nMi añadido'`) **no** se pisa.
**Criterio de verificación:** el test nuevo falla si se quita el hash añadido (comprobarlo una vez) y pasa con él; `npm run test -w server` en verde. Prueba con BD real (tras copia de seguridad): arrancar y `GET /api/settings` → `narratorPrompt` y `livingWorldPrompt` traen el texto nuevo.
**Dependencias:** **T0, T1, T2** (necesita saber exactamente qué textos se cambiaron).

---

### T5 — Documentación de prompts y guía de QA
**ID informe:** §8 + A-P11/B-F-05 (y la deriva que la ronda 1 ya corrigió).
**Ficheros:** `docs/prompts-actuales.md` (regenerado), `docs/qa-guide.md`.
**Cambio:**
1. `npm run dump:prompts -w server` (script existente, `server/package.json:13`) tras T1-T3. No editar el volcado a mano.
2. En `docs/qa-guide.md`, añadir a la tabla de modos (`:40-46`) una fila `[AFINIDAD:…]`: *modo narrador — el modelo debe emitirla en turnos con carga emocional; modo personaje — igual, en su propia línea tras el último párrafo*. Sin esa fila, la QA vuelve a medir N1 con la vara equivocada.
**Criterio de verificación:** `docs/prompts-actuales.md` coincide con `CONVERSATION_PROMPTS` tras T1/T2 (regenerado, no a mano) y su §4 sigue describiendo qué prompt corre según `fastLlmEnabled`; `qa-guide.md` tiene la fila de `[AFINIDAD:…]`.
**Dependencias:** **T1, T2, T3** (va después de los cambios de prompt).

---

### T6 — Regresión final
**Comandos:** `npm run test -w server` (equivale a `tsx --test tests/*.test.ts`) y `npm run build -w server`. `npm run lint -w server` como referencia: el repo arranca con **11 errores preexistentes** en ficheros no tocados (documentado en `docs/reports/programador-resultado.md` §4); el criterio es que no aparezcan errores **nuevos**.
**Tests preexistentes que esta ronda puede tocar (28 `test()` de nivel superior; el total que informa `node:test` es mayor por los subtests — 44 en el último run registrado):**

`server/tests/conversation.test.ts` (21):
- `:40` affinity, location and notes cannot change the stable system or voice examples — **expuesto** por T2/T3 (system y footer). Fija el prefijo cacheado.
- `:114` customized prompts, including empty values, remain unchanged — pasa trivialmente tras cambiar defaults; **no** protege hashes (por eso T4).
- `:145` scene anchor restates location, present and the player action — expuesto por T1 (footer).
- `:262` technical tags never reach the visible content — expuesto si alguien toca `stripTechnicalTags` (no entra).
- `:326` the affinity self-report block forbids tagging absent characters — **expuesto directamente por T3** (mismo bloque).
- `:355` character mode never receives the gesture guide it contradicts — expuesto si T3 altera la inyección (no debe).
- `:383` scene coherence asks for [UBICACION] only where the format allows it — **expuesto por T1**: asserta `/no añadas ningún detalle suyo/`; T1 debe conservarlo literal.
- `:415` legacy copies of the prompts edited in this round still receive the new default — **debe seguir en verde**: los hashes de la ronda 1 (`:65-77`, `:82-86`) no se borran.
- Resto (`:52`, `:62`, `:73`, `:84`, `:95`, `:105`, `:122`, `:169`, `:231`, `:280`, `:298`, `:342`, `:374`) — sin relación directa; se listan para la regresión completa.

`server/tests/settings.test.ts` (2): `:9` sampling settings… y `:50` the pending-promise rule reaches installations… — el segundo cubre el parche de `migrations.ts`; no se toca en esta ronda (T1 no toca `memoryInjectionPrompt`).

`server/tests/providers.test.ts` (5, `:69`, `:88`, `:100`, `:106`, `:123`) — solo se ven afectados si cambia el ensamblado o el orden de los system messages.

**Tests nuevos que esta ronda debe añadir:** premisa falsa en el footer de ambos modos (T1), párrafo de marcadores técnicos por modo (T2), exención de formato + condición de disculpa en el autoinforme (T3), hashes legacy de la copia sustituida con CRLF y edición preservada (T4).

**Criterio de aceptación:** todos los tests preexistentes en verde + los nuevos en verde + `npm run build -w server` exit 0 + `npm run lint -w server` sin errores nuevos.

**Límite de esta verificación:** los cambios de prompt (T1-T3) prueban **qué texto se inyecta**, no que el modelo obedezca. Su comprobación real exige re-jugar los escenarios A/B/C de `docs/qa-guide.md` contra un proveedor vivo. Contadores observables tras la ronda: `[AFINIDAD:…]` en modo narrador (hoy 0/6 en `raw-agente-c.md`, afinidad final 50/50), corrección de la premisa en QA-A T5 (hoy aceptada: «me lo he mirado como veinte veces»), disculpa sin delta negativo en QA-B T6 (hoy −2), `[UBICACION:…]` en el mismo turno del desplazamiento.

---

## 4. Orden y paralelismo

```
T0 ─┬─> T1 ─┐
    └─> T2 ─┼─> T4 ─┐
T3 ─────────┘       ├─> T5 ─> T6 (regresión)
                    └─────────┘
```
- **Ruta crítica:** T0 → T1/T2 → T4 → T5 → T6.
- **Independientes desde el minuto uno:** T3 (fichero distinto) y, dentro de T1/T2, los rangos del mismo fichero no se solapan (`livingWorldPrompt:41-44` vs `narratorPrompt:18-34`).
- **No aplicar los §b de la v1 otra vez:** ya están en el código (§1-§8 verificados en §1 de este plan).

## 5. Riesgos concretos

1. **Perder la actualización para quien guardó en Ajustes** (C-13). Si T0 no captura el hash del default vigente antes de T1/T2, `resolveConversationPrompt` no reconoce la copia guardada y esa instalación se queda con el texto viejo para siempre. Es el riesgo de mayor impacto y el que el test antiguo (`:114`) no detecta.
2. **Romper `conversation.test.ts:383`** si T1 reescribe `livingWorldPrompt` sin conservar literal «no añadas ningún detalle suyo».
3. **Borrar hashes antiguos en T4.** Cada clave admite varias copias; sustituir en lugar de añadir deja fuera a instalaciones más antiguas.
4. **El párrafo de marcadores (T2) puede inducir a etiquetar personajes ausentes.** Acotado por `context-builder.ts:416` («NUNCA un personaje ausente») y por el filtro `charsInScene` de la rama legacy (`engine.ts:1287-1292`), que descarta el resto en silencio.
5. **T3 declara la etiqueta compatible con «solo diálogo»**: el modelo podría intercalarla dentro del diálogo. Por eso la línea nueva fija la posición («en su propia línea, después del último párrafo visible»).
6. **T1 puede volver a los personajes que corrigen todo.** La redacción exige reaccionar desde el carácter (extrañeza, corrección), no hostilidad, y se limita a «suceso que no consta» y «hecho pendiente».
7. **`prefixCount` / prefijo cacheado.** T2 cambia el `narratorPrompt` del system message: el test `:40` fija que el prefijo no cambie entre turnos; un solo valor estático por modo no lo altera.

## 6. Mejoras opcionales (no ejecutar sin pedido explícito)

- Script permanente `server/scripts/hash-prompts.ts` para mantener `LEGACY_HASHES` (hoy el hash se captura a mano).
- Unificar en un módulo los regex de etiquetas técnicas (`[AFINIDAD]`, `[UBICACION]`, `[TIRADA]`, `[MUERTE_JUGADOR]`), hoy repartidos entre `engine.ts`, `generate.routes.ts` y `client/src/utils/technicalTags.ts`.
- Corregir el comentario falso de `engine.ts:1979-1980` («The prompt already asks for ≥8») cuando se resuelva D1.

## 7. Qué no pudo comprobar este plan

- No se ejecutó nada (modo Plan sin shell): los resultados de `npm run test -w server` citados son los del último run registrado por el programador, no observados aquí.
- La causa de **N1** está inferida (el bloque sí se inyecta en modo narrador: verificado por lectura en `context-builder.ts:1113`/`:1601-1604`/`:1404`); confirmarla exige una corrida con LLM vivo.
- **C-2** está cerrado en código pero sin verificación en navegador real (etiquetas durante el streaming, ~2 s).
- El texto de la revisión vigente (ronda 2) no está en `docs/reports/prompt-mejoras.md`: el revisor no pudo escribirlo. Las tareas T1-T3 incluyen el texto exacto para que el programador no dependa del foro.
