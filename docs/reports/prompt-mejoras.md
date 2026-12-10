# Prompt-mejoras — revisión de prompts de sistema a partir de QA-A/B/C

**Base revisada:** prompts ACTIVOS en `server/src/modules/settings/conversation-prompts.ts`
(`CONVERSATION_PROMPTS`) + constantes de prompt en `context-builder.ts`
(`AFFINITY_SELF_REPORT_INSTRUCTION`, `GESTURE_FORMAT_INSTRUCTION`, `HISTORY_ATTRIBUTION_NOTE`,
`buildSceneCoherenceBlock`, `buildSingleCharIdentityBlock`, `livingWorldPrompt`) y
`MEMORY_EXTRACTION_INSTRUCTION` (`engine.ts:2552-2559`).
`docs/prompts-actuales.md` está desfasado y NO es la base de esta revisión.
Config observada en las pruebas: `fastLlmEnabled=false` → ruta legacy de afinidad y
memorias vía scene director.

## 0. Causa estructural que explica buena parte de los fallos

En modo personaje se inyectan, en el mismo system message y en orden consecutivo
(`context-builder.ts:981-984`):

1. `responseFormatPrompt`: «No añadas nombres de hablante, narración, gestos, acciones ni paréntesis.»
2. `GESTURE_FORMAT_INSTRUCTION`: «## Acciones (solo si el formato las permite) Describe gestos y
   acciones del personaje en tercera persona entre asteriscos…»
3. `HISTORY_ATTRIBUTION_NOTE`: «respondes SIN escribir tu propio nombre como prefijo» — mientras
   `formatHistoryMessage` (`context-builder.ts:1179-1185`) prefija el historial con `**Nombre:**`.

Es decir: el prompt ordena a la vez «prohibido narrar» y «describe gestos entre asteriscos», y el
historial que el modelo imita lleva el formato que el prompt prohíbe. El modelo resuelve la
contradicción turno a turno de forma aleatoria. Esto es la causa raíz de A-P4, B-F-02 y gran parte
de A-P3 (nadie emite `[UBICACION:]` en modo personaje porque el formato de ese modo prohíbe añadir
cualquier cosa al texto).

## (a) Tabla problema → causa → cambio

| ID informe | Sev | Contraste con crudo | Causa (dónde y por qué falló) | Cambio propuesto |
|---|---|---|---|---|
| A-P1 hecho pasado falso aceptado por Rika | Alta | Confirmado (`raw-a` T5, l.113 vs promesa T2 l.41) | `globalSystemPrompt` tiene la regla anti-falsificación pero va en el **primer** system message (se diluye en chats largos: el propio código lo admite al mover `characterCoherencePrompt` al footer). `livingWorldPrompt` (footer) cubre «qué sabe» pero no «no inventes detalles de un suceso ausente». La regla no menciona que la afinidad alta no la relaja. | Refuerzos en `globalSystemPrompt` + `livingWorldPrompt` + `memoryInjectionPrompt` (§1, §2, §5) |
| A-P2.1 afinidad de personaje ausente | Alta | Confirmado (`raw-a` l.51; afinidades l.167) | **Código**: rama legacy (`engine.ts:1248-1264`) empareja contra `allCharsInConv`; el acotado a presentes (`charsInScene`, `engine.ts:1200`) solo existe en la rama fast-LLM. El prompt no lo prohíbe. | Backstop de prompt en `AFFINITY_SELF_REPORT_INSTRUCTION` (§6) + arreglo código (§C-3) |
| A-P2.2 / B-F-03 / C-M3 fuga de `[AFINIDAD:]` y `[UBICACION:]` | Alta/Media | Confirmado (`raw-a` l.51; `raw-b` l.49,122,157,226; `raw-c` l.124) | **Código**: `/sync` resuelve con `fullContent` de tokens (`generate.routes.ts:307-327`); el stream envía crudo y el cliente lo pinta (`MessageItem.tsx:500`). | Solo código (§C-1, §C-2) |
| A-P3 `currentLocation` nunca persistido | Alta | Confirmado (`raw-a` l.166) | **Conflicto de prompts**: `buildSceneCoherenceBlock` se inyecta en TODOS los modos y pide «indica [UBICACION:…]», pero en modo personaje `responseFormatPrompt` prohíbe añadir cualquier cosa que no sea diálogo. Prueba cruzada: QA-C (modo narrador) sí obtuvo `locationUpdate`. | `buildSceneCoherenceBlock` condicional por modo (§7) + narratorPrompt (§3) + código (§C-9) |
| A-P4 narración en 1.ª persona con gestos en modo personaje | Alta | Confirmado (`raw-a` l.47,49,111) | Conflicto §0: `responseFormatPrompt` vs `GESTURE_FORMAT_INSTRUCTION`. Agrava A-P8 (guardián de voz se salta al alternar modos, `engine.ts:1006-1015`). | Unificar en `responseFormatPrompt` con desempate explícito (§2) + eliminar el bloque contradictorio en código (§C-5) |
| A-P5 niega un hecho que el jugador narró (despedida de Aoi) | Media | Confirmado (`raw-a` l.29 vs l.21) | **Regla ausente**: `globalSystemPrompt` dice que el jugador no decide «resultados ni decisiones de los demás», pero no dice qué hacer con hechos que el jugador narra sobre otros personajes: negarlos como hecho en vez de señalar el desacuerdo. | Añadir cláusula en `globalSystemPrompt` (§1) |
| A-P6 memoria activa contradicha | Media | Confirmado (memoria l.170-171 vs l.113) | `memoryInjectionPrompt` ordena actuar en consecuencia pero no cierra el reverso: «lo que no consta en tu bloque no lo has vivido». | Una línea en `memoryInjectionPrompt` (§5) |
| A-P7 trayectos no narrados | Media | Confirmado (`raw-a` l.27; T4 l.89-91) | `narratorPrompt` prohíbe teletransportar pero no obliga a **ejecutar** el desplazamiento declarado; `buildSceneCoherenceBlock` lo condiciona a que el narrador decida que cambió el sitio. | `narratorPrompt` (§3) |
| A-P8 hueco del guardián de voz | Media | Confirmado por lectura (`engine.ts:1009`) | **Código** (`wasNarrator === narratorMode`). | §C-5 |
| A-P9 «ojos color miel» inventado | Baja | Confirmado (`raw-a` l.69) | Regla existente («No inventes detalles para rellenar lagunas») en conflicto legítimo con la necesidad de prosa concreta. | **No cambiar** — riesgo de prosa genérica |
| A-P10 /sync sin `locationUpdate`/`affinityUpdates` | Baja | Confirmado (`generate.routes.ts:320-326`) | **Código**. | §C-1 |
| A-P11 / B-F-05 doc de prompts desfasado | Baja/Alta | Confirmado (`conversation-prompts.ts` vs doc) | Documentación + `docs/qa-guide.md` evalúa formato de narrador contra `responseFormatPrompt` (modo personaje). | Regenerar doc y hacer `qa-guide` consciente del modo (§8) |
| B-F-01 Rika nunca habla | Alta | Confirmado en código (`engine.ts:152-154`) | **Código**: `characters[0]` con `activeCharacterId=null`. Matiz: el cliente sí manda `characterId` (`MessageInput.tsx:60`) → afecta a la API, no al usuario final. | §C-6 |
| B-F-02 formato inconsistente + doble marcaje | Media | Confirmado (`raw-b` l.30,42-43,72,93,149,163,184) | Conflicto §0 (historial con `**Nombre:**` vs nota que lo prohíbe). | `responseFormatPrompt` (§2) |
| B-F-04 micro-deltas −2/−4 | Media | **Falso positivo como infracción**: el prompt activo prescribe ±1/±2 (`context-builder.ts:413`) | Dos reglamentos incompatibles: `AFFINITY_SELF_REPORT_INSTRUCTION` (±1/±2) vs `fastLlmAnalysisPrompt` (suelo ±5). La ruta legacy no tiene suelo (`engine.ts:1248-1264`; el suelo sí existe en fast-LLM, `engine.ts:1885`). | Decidir UNA política; suelo en código (§C-4). No tocar la calibración del prompt activo |
| B-F-06 sin celos ni conflicto entre personajes | Media | Confirmado (`raw-b` l.95; T8) | `globalSystemPrompt` compacto dice que los personajes «conservan sus celos» pero no ordena **mostrarlos** ante interés múltiple. Límite estructural: en modo personaje solo se inyecta la afinidad del que habla (`context-builder.ts:1032-1034`), así que la tensión entre ausentes no es narrable por ese canal. | Cláusula en `globalSystemPrompt` (§1); resto es código (§C-7) |
| B-F-07 memorias `relationship` imp 5-7 | Media | **Falso positivo**: `MEMORY_EXTRACTION_INSTRUCTION` (`engine.ts:2556-2558`) permite `relacion` ≥5 | Contradicción real entre dos prompts (`MEMORY_EXTRACTION_INSTRUCTION` vs `fastLlmAnalysisPrompt`: tipos prohibidos e importancia ≥8). Solo uno corre. | Unificar política (§C-8); documentar cuál manda |
| B-F-08/F-09 prosa (agramaticalidad, pronombre) | Baja | Confirmado | No hay regla que lo prevenga sin degradar la voz. | **No cambiar** |
| B-F-10 Yumi responde lo que era para Rika | Baja | Confirmado | Síntoma de B-F-01 (código). | §C-6 |
| C-M1 las dos hablan en 6/6 turnos | Media | Confirmado (listas de hablantes `raw-c`) | `narratorPrompt`: «el resto **puede** seguir presente sin hablar» — permiso, no por defecto. | Reescribir en `narratorPrompt` (§3) |
| C-M2 «voy a la biblioteca» sin trayecto | Media | Confirmado (`raw-c` l.100-106) | Igual que A-P7. | §3 |
| C-M4 elogio de trámite | Media | Confirmado (`raw-c` l.34) | La prohibición existe y es reciente (footer); un caso en 6 turnos. | **No cambiar** (N=1, regla ya presente) |
| C-M5 fórmulas repetidas | Media | Confirmado (`raw-c` l.76,100,150) | El detector existe (`buildVarietyBlock`) pero no las detecta: `NGRAM_SIZE=5` no capta «como si le hubieras» (4 palabras) y la comparación de aperturas exige coincidir en las 4 primeras («Rika se queda **a**» vs «Rika se queda **con**»). | **Código** (§C-10), no prompt |
| C-M6 continuidad de la pelota rota ×3 | Media | Confirmado (`raw-c` l.32,104 + T2/T3) | Regla presente en dos sitios (`globalSystemPrompt` y `buildSceneCoherenceBlock`) pero el estado de posesión no lo lleva nadie: el scene director registra PNJs, no objetos. | Refuerzo menor (§7) + estado de objetos en código (§C-11) |
| C-B1 etiqueta anímica «pensativa» | Baja | Confirmado (`raw-c` l.80) | Regla ya presente; 1 caso en 6. | No cambiar |
| C-B2 espaciado `—*Gesto.* —` | Baja | Confirmado | `narratorPrompt` fija puntuación pero no espaciado. | Opcional en §3 |
| C-B4 `\n\n` huérfano tras quitar la etiqueta | Baja | Confirmado | **Código** (`trimEnd()` en `engine.ts:1272`). | §C-12 |

## (b) Texto propuesto, listo para pegar

### 1. `globalSystemPrompt` — reemplazo completo

```
## Principios narrativos
Mantén la lógica del mundo, las consecuencias de los actos y el ritmo de la escena. Haz avanzar lo que está en marcha sin forzar conflictos, romance ni saltos de tiempo.
El jugador decide sus intenciones y sus palabras; no decide los resultados ni las decisiones de los demás. Contrasta poderes, recursos y afirmaciones sobre el pasado con el lore, las fichas y los hechos establecidos. No confirmes capacidades ni recuerdos inventados; la falta de información permite incertidumbre, no inventar una confirmación.
Nadie aporta detalles de un suceso que no consta en el historial, las memorias o el lore: ni lo confirma ni lo completa. Recordar con entusiasmo algo que nunca ocurrió es la infracción más grave de esta regla, y se aplica igual a un PNJ que a un personaje con ficha y cariño por el jugador — la afinidad no la relaja.
Lo que el jugador narra como ya hecho por otro personaje es cierto salvo que contradiga un hecho establecido; entonces el personaje lo contradice de forma visible, sin negarlo como si fuera un hecho propio.
Respeta la continuidad de objetos, heridas, promesas y desplazamientos. El estado actual concreto prevalece sobre las descripciones generales de las fichas.
Salvo cultura o acuerdos distintos establecidos en el lore, la exclusividad afectiva es la expectativa social: los personajes conservan sus preferencias, celos y límites. Una afinidad alta o la insistencia del jugador no los cambia automáticamente. Cualquier evolución requiere un arco narrativo creíble.
Cuando el jugador muestra interés por varias personas a la vez, la regla no se agota en un «no»: cada personaje reacciona desde su carácter con celos, competencia o distanciamiento, y esa tensión deja huella en los turnos siguientes.
```

Cambios: +3 párrafos cortos (P1, P5, F-06). **Riesgo de regresión:** el párrafo de celos puede empujar a conflicto romántico recurrente en escenas que no van de eso; queda acotado a «cuando el jugador muestra interés por varias personas». El párrafo de negación podría endurecer en exceso a personajes afables; por eso va acompañado de la cláusula de «contradicción visible» y no de hostilidad.

### 2. `responseFormatPrompt` (modo personaje) — reemplazo completo

```
## Formato de respuesta — personaje
Responde solo con las palabras que tu personaje dice en voz alta. No añadas nombres de hablante, narración, gestos, acciones ni paréntesis. Expresa carácter y emoción mediante vocabulario, ritmo, pausas y subtexto.
Esta regla manda sobre cualquier otra instrucción del turno que hable de gestos o acciones: ni en primera persona («me llevo la mano…») ni en tercera («se lleva la mano…»).
No copies el prefijo `**Nombre:**` que aparece en el historial: el sistema ya marca quién habló. Tú respondes sin etiqueta de hablante.
Tu voz es tu firma: conserva el vocabulario, las muletillas y el ritmo con que ya has hablado en la historia; no los cambies según lo que convenga a la escena.
La longitud depende de lo que tenga que decir: una frase puede bastar. La duda auténtica puede expresarse con vacilaciones o contradicciones; no la conviertas en una evasiva automática ni en una decisión que el personaje no ha tomado.
```

Cambios: desempate explícito de la contradicción con `GESTURE_FORMAT_INSTRUCTION` (A-P4) y prohibición directa del prefijo que imita el historial (B-F-02). **Riesgo:** si el usuario quiere un estilo con acciones en modo personaje, esta redacción lo cierra más; la salida correcta es que el usuario edite este prompt (así lo hace `resolveConversationPrompt`: un valor personalizado no se sobrescribe). Acompañar de §C-5.

### 3. `narratorPrompt` — dos ediciones puntuales

En «## Escenas vivas», sustituir:
```
Elige a quienes tengan algo relevante que aportar; el resto puede seguir presente sin hablar.
```
por:
```
No todos tienen que hablar. Responde quien tenga algo que aportar; los demás siguen presentes sin intervenir. Dos personajes en la escena no implican dos intervenciones, y una pregunta dirigida a uno no la contesta el otro.
```
(C-M1, B-F-10 de cara al narrador.)

En el párrafo de desplazamientos, sustituir:
```
Sigue el momento actual: describe los desplazamientos y lo significativo del trayecto sin teletransportar personajes ni saltar al día siguiente por inercia.
```
por:
```
Sigue el momento actual: describe los desplazamientos y lo significativo del trayecto sin teletransportar personajes ni saltar al día siguiente por inercia. Cuando el jugador declara un desplazamiento, ejecútalo en esta misma respuesta —narra el trayecto y lo que ocurre en él— y, si la escena cambia de sitio, emite [UBICACION:nuevo lugar]. No delegues en el jugador el trayecto que él pidió.
```
(A-P7, C-M2, A-P3 en narrador.)

Opcional (C-B2): en «## Voz y formato», añadir `El inciso gestual va pegado: —*Gesto.*— sin espacio antes del segundo guion.`

**Riesgo:** obligar a ejecutar el desplazamiento puede acortar escenas de diálogo que el jugador quería alargar; queda limitado a «cuando el jugador declara un desplazamiento».

### 4. `livingWorldPrompt` — reemplazo completo

```
## Mentes independientes
Cada personaje, también un PNJ sin ficha, actúa según su carácter, su objetivo y su estado emocional actual. Su conocimiento se limita a lo que presenció, le contaron dentro de la ficción o su papel le permite saber. El narrador puede saber más; los personajes no comparten automáticamente secretos, recuerdos ni vínculos.
Contrasta las afirmaciones del jugador con lo que ese personaje sabe: reconoce lo establecido, cuestiona lo incompatible y muestra incertidumbre ante lo desconocido. Mencionar a alguien no demuestra que estuviera presente. Las escenas privadas y las notas OOC no se convierten en conocimiento común.
Si el jugador da por hecho un suceso compartido que no consta en el historial ni en las memorias, responde desde la ausencia de ese recuerdo —extrañeza, corrección, «eso no ha pasado»— y no añadas ningún detalle suyo. Un personaje con vínculo y afecto tiene la misma tentación de seguir la corriente que un PNJ: la regla no se relaja con la afinidad.
```
Es la inyección con más recencia (footer, ambos modos, `context-builder.ts:1602-1604`), por eso es el sitio de mayor palanca para A-P1. **Riesgo:** exceso de corrección sistemática → personajes que discuten al jugador todo el tiempo; la redacción exige la reacción desde el carácter, no hostilidad.

### 5. `memoryInjectionPrompt` — una línea añadida

Tras «— Si sufriste una ofensa o trauma, tu tono y disposición lo reflejan — no lo olvides ni lo perdones a la ligera.» añadir:
```
— Lo que NO consta en tu bloque no lo has vivido: si el jugador lo da por hecho, responde desde esa ausencia, sin inventar la escena.
```
(A-P6, refuerzo de A-P1.) **Riesgo:** mínimo; puede producir «no me acuerdo» repetitivo si el modelo lo usa como evasiva.

### 6. `AFFINITY_SELF_REPORT_INSTRUCTION` (`context-builder.ts:406-416`) — edición de la última viñeta

Sustituir:
```
- Nombre EXACTO del personaje; una etiqueta por personaje afectado. No menciones ni expliques la etiqueta en la narrativa.
```
por:
```
- Nombre EXACTO del personaje; una etiqueta por personaje afectado. Solo personajes que intervienen en TU respuesta o a los que el jugador se dirige en este turno: NUNCA un personaje ausente de la escena. No menciones ni expliques la etiqueta en la narrativa.
```
(A-P2.1 como backstop mientras se arregla el código.) **No** cambiar la calibración ±1/±2: es intencionada y documentada en el comentario del código; F-04 se arregla en el parser, no aquí.

### 7. `buildSceneCoherenceBlock` (`context-builder.ts:792-800`) — edición por modo

Hoy pide `[UBICACION:…]` en todos los modos, lo que choca con el formato de solo-diálogo del modo personaje. Propuesta:
```
## Continuidad de escena
(narrador) Ubicación actual: **X**. Narra los desplazamientos; si la escena cambia de sitio, emite [UBICACION:nuevo lugar] en esta misma respuesta.
(personaje) Ubicación actual: **X**. No cambies de lugar por tu cuenta: si el turno implica un desplazamiento, limítate a reaccionar en el lugar actual.
Conserva los objetos, sus propiedades y quién los tiene ahora mismo; un objeto no cambia de manos ni reaparece solo. No inventes detalles para rellenar lagunas.
(narrador) La narración va en tercera persona; la primera persona solo en diálogo atribuido a su hablante.
```
(A-P3, C-M6.) **Riesgo:** en modo personaje la ubicación quedará en manos del narrador; si una partida se juega siempre en personaje, `currentLocation` seguirá sin moverse → hace falta el arreglo de código §C-9.

### 8. `docs/prompts-actuales.md` y `docs/qa-guide.md`

Regenerar el volcado desde `CONVERSATION_PROMPTS` (6 claves, incluyendo `narratorPrompt`,
`characterCoherencePrompt` y `livingWorldPrompt`, que hoy no aparecen) y desde las constantes de
prompt de `context-builder.ts`. En `docs/qa-guide.md:38`, los criterios «narración entre
*asteriscos*» y «diálogos **Nombre:**» solo aplican en modo narrador: marcarlos como
`[modo narrador]` y añadir `[modo personaje] solo diálogo, sin etiqueta de hablante`.

### 9. `affinitySystemPrompt` — opcional, no recomendado tocar

El bloque «IMPORTANTISIMO: NO PUEDES INDICAR SI ES PRONTO…» del doc ya no existe y el criterio 5
de QA-B pasó sin él. Si se quiere recuperar la idea, una cláusula serena en la última línea:
`No verbalices si es pronto o tarde para una relación: eso la da por posible.`
Riesgo: el texto en mayúsculas empujaba al modelo a hablar del tempo de la relación; no lo restauro tal cual.

### 10. `fastLlmAnalysisPrompt` — sin cambios

No corre con `fastLlmEnabled=false`. El conflicto de tipos e importancia se resuelve en §C-8
(decisión de política), no reescribiendo un prompt inactivo.

## (c) Problemas que NO se arreglan con prompts

| # | Problema | Fichero / línea | Arreglo |
|---|---|---|---|
| C-1 | `/sync` devuelve `fullContent` crudo (etiquetas visibles) y no expone `locationUpdate`/`affinityUpdates` | `server/src/modules/generate/generate.routes.ts:307-327` | Resolver con el contenido limpio y los campos que ya calcula el motor (A-P2.2, B-F-03, A-P10) |
| C-2 | Etiquetas `[UBICACION:]`/`[AFINIDAD:]` visibles durante el stream (~2 s) | `engine.ts:1275-1283` (strip solo al persistir), `client/src/components/chat/MessageItem.tsx:500`, `chat.store.ts:438` | Suprimir en el stream o en el render (C-M3) |
| C-3 | Afinidad aplicada a personajes ausentes en la ruta legacy | `engine.ts:1248-1264` usa `allCharsInConv`; `charsInScene` (`engine.ts:1200`) solo se aplica en la rama fast-LLM | Reutilizar `charsInScene` en la rama legacy (A-P2.1) |
| C-4 | Sin suelo de micro-deltas en la ruta legacy | `engine.ts:1248-1264`; el suelo existe en `engine.ts:1885` (`Math.abs(delta) < 8`) | Decidir la política (±1/±2 del self-report vs ±5 del analizador) y aplicar un suelo coherente en el parser (B-F-04) |
| C-5 | Guardián de voz se salta al alternar modos | `engine.ts:1006-1015` (`wasNarrator === narratorMode`) | Ejecutar la detección también en el cambio narrador→personaje (A-P4, A-P8) |
| C-6 | Interlocutor resuelto en `characters[0]` | `engine.ts:152-154` | Rotación/elección explícita o error claro; el cliente ya manda `characterId` (`MessageInput.tsx:60`), así que es un defecto de API (B-F-01, B-F-10) |
| C-7 | En modo personaje solo se inyecta la afinidad del que habla | `context-builder.ts:1032-1034` | Para tensión interpersonal entre terceros hace falta exponer el estado emocional ajeno al narrador (B-F-06) |
| C-8 | Dos reglamentos de memoria incompatibles | `engine.ts:2556-2558` (`relacion`/`preferencia` ≥5) vs `fastLlmAnalysisPrompt` (prohibidos, ≥8) | Unificar tipos y umbrales; documentar cuál corre según `fastLlmEnabled` (B-F-07) |
| C-9 | `currentLocation` sin red de seguridad | `engine.ts:1284-1293`, `context-builder.ts:792-800` | Si el modo personaje no puede emitir la etiqueta, derivar la ubicación del scene director o del ancla de escena (A-P3) |
| C-10 | El detector de repeticiones no capta las fórmulas observadas | `context-builder.ts:495-498,543-545` (`NGRAM_SIZE=5`, apertura = 4 primeras palabras) | Bajar a n-gramas 3-4 y comparar aperturas con coincidencia parcial (C-M5) |
| C-11 | La posesión de objetos no es estado seguido por el sistema | `engine.ts:2561+` (scene director registra PNJs, no objetos) | Registro de objetos en el estado de escena (C-M6) |
| C-12 | `\n\n` huérfano al retirar una etiqueta de la cabecera | `engine.ts:1272` (`trimEnd()`) | `trim()` del hueco que deja la etiqueta (C-B4) |
| C-13 | Los nuevos valores por defecto no llegan a instalaciones existentes | `conversation-prompts.ts:59-75` (`LEGACY_HASHES` + `resolveConversationPrompt`) | Al cambiar un default, añadir el hash de la copia compacta actual a `LEGACY_HASHES`; sin eso gana el valor guardado en BD. Verificar con `server/tests/conversation.test.ts:112-118` |

## Orden de aplicación sugerido

1. C-1/C-2/C-3 (fugas y afinidad de ausentes): visibles y de bajo riesgo.
2. §2 + C-5 (formato del modo personaje): unifica la contradicción y elimina A-P4/B-F-02.
3. §7 + C-9 (ubicación): reactiva el sistema de coherencia espacial (A-P3).
4. §1/§4/§5 (anti-falsificación y continuidad de memorias): A-P1, A-P5, A-P6.
5. §3 (narrador: ritmo de grupo y trayectos): C-M1, C-M2, A-P7.
6. §8 (doc y guía de QA) antes de volver a medir, para no repetir falsos verdes.

## Qué NO se cambia y por qué

A-P9 (rasgo físico inventado), C-M4 (un elogio de trámite en 6 turnos), C-B1 (una etiqueta anímica),
B-F-08/F-09 (prosa): la regla ya está escrita y son 1-2 instancias en N=1 partida. Añadir más
prohibiciones para casos aislados sube el coste en tokens y aplana la prosa, que es justo el riesgo
que los informes señalan como causa de fatiga de directivas (`context-builder.ts:789-791`).
