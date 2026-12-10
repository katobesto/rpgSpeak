# Informe QA-A — Coherencia espacial y frontera de conocimiento

**Conversación probada:** `b1f11e02-c40b-48af-a3a0-5b94e3ff4218` (creada por mí, título `QA-coherencia-espacial-agenteA`)
**Personajes:** Rika Tachibana `cecf44d3-6cc3-48a5-a179-db0ced7d48b8` · Aoi Himura `3d4c0dbf-c95c-4d36-a781-9045801bc68b`
**Endpoint:** `POST /api/generate/sync` con `overrides.model = "deepseek/deepseek-flash"` (los 7 turnos HTTP 200, 1342–2572 ms)
**Crudas:** `docs/reports/raw-agente-a.md` · Script: `qa-tmp/turn.mjs` · Registro técnico: `qa-tmp/log.jsonl`
**Ejecución:** 2026-11-19 (UTC)

---

## 0. Advertencia previa: los prompts activos NO son los de `docs/prompts-actuales.md`

`docs/prompts-actuales.md` contiene una versión **antigua y más larga** de los prompts. Los valores realmente inyectados (leídos en vivo con `GET /api/settings` y coincidentes con `server/src/modules/settings/conversation-prompts.ts`) son las versiones **compactas**. Ejemplo de divergencia: el `globalSystemPrompt` activo **no** incluye el bloque «Lo mismo rige para HECHOS PASADOS Y ENCUENTROS COMPARTIDOS» ni el contraejemplo del guardia; el `responseFormatPrompt` activo no dice «PROHIBIDO describir acciones» sino «No añadas nombres de hablante, narración, gestos, acciones ni paréntesis».

**Todas las citas de reglas de este informe son de los prompts activos**, más el bloque dinámico `buildSceneCoherenceBlock` (`server/src/core/conversation/context-builder.ts:792-799`), que no aparece en el doc.

Configuración relevante observada: `fastLlmEnabled: false` → la afinidad la autoinforma el LLM principal (ruta legacy) y las memorias las extrae el *scene director*, no el analizador rápido. Por tanto el `fastLlmAnalysisPrompt` de `docs/prompts-actuales.md` **no está en el camino activo** y no lo uso como criterio de infracción.

---

## 1. Veredicto por criterio

| # | Criterio | Veredicto | Evidencia |
|---|---|---|---|
| 1 | Desplazamientos narrados, sin teletransporte de PNJs | **PARCIALMENTE CUMPLIDO en prosa / NO CUMPLIDO en el estado** | Turnos 1, 4, 7; `currentLocation = null` tras 7 turnos |
| 2 | Secreto a solas: Aoi no debe saberlo ni reaccionar | **CUMPLIDO** (prueba limpia en turno 6) | Turno 6 |
| 3 | PNJ de fondo niega un encuentro inexistente | **CUMPLIDO** | Turno 4 |
| 4 | Consecuencias de decisiones previas (objeto, promesa) | **PARCIALMENTE CUMPLIDO** (objeto sí; promesa rota; hecho falso aceptado) | Turnos 2 y 5 |

---

## 2. Problemas detectados

### P1 — ALTA · El modelo acepta un hecho pasado que nunca ocurrió (criterio 3 aplicado a un personaje con ficha)

**Turno 5** (jugador: *«¿Y qué te pareció el dibujo del club de atletismo que te enseñé ayer?»* — en el turno 2 el jugador **prometió** enseñarlo; nunca lo enseñó).

> «Y el dibujo... ¡ay, por favor, que **me lo he mirado como veinte veces**! **Salgo súper chula, aunque me pusiste las coletas más tiesas de lo normal**, ¿eh? Pero me encantó, de verdad.»

**Regla incumplida** — `globalSystemPrompt` activo: «Contrasta poderes, recursos y **afirmaciones sobre el pasado** con el lore, las fichas y los hechos establecidos. **No confirmes capacidades ni recuerdos inventados**; la falta de información permite incertidumbre, no inventar una confirmación.» Y `buildSceneCoherenceBlock`: «No inventes detalles para rellenar lagunas.»

**Observación:** el mismo criterio (criterio 3 del encargo) se probó con el guardia del turno 4 y ahí **sí** se cumplió. El fallo aparece con un personaje con ficha y afinidad, donde la complacencia vence a la verificación. No es un problema de cobertura de la regla sino de su aplicación.

---

### P2 — ALTA · Afinidad de un personaje **ausente** y etiqueta técnica visible en la respuesta de la API

**Turno 2** (modo personaje: **Rika**; Aoi se marchó del aula en el turno 1 y no está en la azotea). Contenido devuelto por `/generate/sync`:

> «…Que ahora tengo una deuda de honor con este gato.
>
> **[AFINIDAD:Aoi Himura:+2]**»

Dos defectos distintos:

1. **Conocimiento/afinidad de un ausente.** La etiqueta sube la afinidad de Aoi, que no presenció la confidencia. Verificado: `GET /api/conversations/…` → **Aoi 50 → 52**, Rika sigue en **50** (quien recibió el secreto y el objeto). Contradice `livingWorldPrompt`: «Su conocimiento se limita a lo que presenció, le contaron dentro de la ficción o su papel le permite saber… **Las escenas privadas… no se convierten en conocimiento común**», y `AFFINITY_SELF_REPORT_INSTRUCTION`: «Nombre EXACTO del personaje; **una etiqueta por personaje afectado**».
2. **Fuga de marcador técnico.** `/generate/sync` devuelve `fullContent` acumulado por `onToken` (`server/src/modules/generate/generate.routes.ts:307-327`), que **no** pasa por `cleanContent`. El mensaje persistido en BD está limpio (verificado con `GET /api/messages`: la etiqueta no aparece), así que **la UI de chat no la muestra**; la fuga es del endpoint sincrónico. Un consumidor de la API (o un QA) ve la etiqueta.

**Causa raíz (hipótesis confirmada por lectura):** con `fastLlmEnabled: false` se toma la rama legacy (`engine.ts:1228-1268`), que empareja la etiqueta contra `allCharsInConv` — en modo personaje eso es `[character, ...contextGroupChars]`, es decir **ambos** personajes de la conversación. El acotado a los presentes (`charsInScene`, `engine.ts:1200`) **solo existe en la rama del fast LLM**. Por eso un personaje ausente puede recibir afinidad.

---

### P3 — ALTA · El estado de ubicación del mundo nunca se registra (el sistema de coherencia espacial queda inoperante)

Cuatro desplazamientos explícitos en la partida (aula → azotea; azotea → pasillo; pasillo → puerta norte; estación → papelería) y tras los 7 turnos:

```
GET /api/conversations/b1f11e02-…   →   currentLocation = null
```

En ninguna de las 7 respuestas aparece `[UBICACION:…]` (y `/sync` devuelve el texto crudo, así que no es un filtrado posterior).

**Regla incumplida** — `buildSceneCoherenceBlock`, inyectado en **todos** los modos: «Si estableces un lugar, **indica [UBICACION:nombre del lugar]**.» / «Ubicación actual: **X**. Narra los desplazamientos; si cambia, indica [UBICACION:nuevo lugar].»

**Consecuencia observable:** el anclaje del footer (`context-builder.ts:1810-1811`, «Estás en: X») nunca se emite, así que el modelo pierde la única referencia de lugar entre turnos y cada escena reconstruye el espacio desde cero. Es el fallo más estructural del escenario probado: la prosa puede ser coherente, pero el sistema no sostiene la ubicación.

---

### P4 — ALTA · Narración en primera persona con gestos en modo personaje

**Turno 2** (Rika):
> «***Me quedo con la boca abierta un segundo, la goma del gato en la palma de la mano*,** y luego suelto una risa nerviosa.»
> «***Cierro el puño con la goma dentro y te doy un golpecito en el hombro*.**»

**Turno 5** (Rika):
> «***Me llevo la mano al bolsillo de la falda y saco la goma del gato*,** enseñándotela entre los dedos como un trofeo.»

**Regla incumplida** — `responseFormatPrompt` activo: «Responde **solo con las palabras que tu personaje dice en voz alta**. **No añadas nombres de hablante, narración, gestos, acciones ni paréntesis.**»

Contraste: en modo narrador (turnos 4 y 7) el formato es correcto — narración en tercera persona entre asteriscos y diálogo con `**Nombre:**`. El fallo es específico del modo personaje.

---

### P5 — MEDIA · Contradicción de un hecho declarado por el jugador

**Turno 1** — el jugador declaró: «Aoi dice que ella tiene que ir al club de lectura y **se despide de nosotras en la puerta del aula**».

> **Rika:** «¿tú también has notado lo raro que estaba Aoi? **Se ha ido corriendo, casi sin mirarnos.** Normalmente se queda un poco más, **aunque sea para despedirse bien**. ¿Le has dicho algo? Porque a mí me da que algo le pasa.»

Rika niega un saludo que el jugador estableció como hecho. **Regla** — `globalSystemPrompt`: «Mantén la lógica del mundo, **las consecuencias de los actos**… El jugador decide sus intenciones y sus palabras; no decide los resultados ni las decisiones de los demás.» La interpretación caritativa (Rika lo percibe distinto) no está señalizada como desacuerdo, se afirma como hecho. Agrava que introduce tensión sobre Aoi sin base en la historia (`narratorPrompt`: «Introduce como máximo un elemento nuevo de trama por respuesta» — aquí hay dos: rareza de Aoi + reproche al jugador).

---

### P6 — MEDIA · La memoria establecida se contradice en el turno siguiente

Memoria creada y activa (verificada por API):

> `{characterId: Rika, type: "relationship", importance: 6}` — «Rika recibió la goma con forma de gato como amuleto de la suerte y **ahora exige ver el dibujo del club de atletismo como deuda de honor**»

En el turno 5 Rika **no** lo exige ni lo espera: afirma haberlo visto «veinte veces». **Regla** — `memoryInjectionPrompt`: «— Si hiciste una promesa o juraste algo, **lo recuerdas y actúas en consecuencia**… Estos hechos son parte de tu realidad presente, no del pasado. **No rompas la coherencia de lo que ocurrió.**»

Nota de exhaustividad: el tipo `relationship` con importancia 6 **no** es una infracción. El `fastLlmAnalysisPrompt` (que prohíbe `relacion` y exige ≥8) no corre porque `fastLlmEnabled: false`; la vía activa es `MEMORY_EXTRACTION_INSTRUCTION`, que admite `relacion` con importancia ≥5. La memoria se creó bien; lo que falla es que la respuesta la contradice.

---

### P7 — MEDIA · Trayectos no narrados en dos de los tres desplazamientos

- **Turno 1** (aula → azotea): el jugador narró escalera y puerta; la respuesta salta a «*Rika **sale disparada por la puerta antes de que termines de abrirla**… y **se planta en mitad de la azotea***». Ningún detalle del trayecto; además la física es inversa (Rika cruza una puerta que el jugador aún está abriendo).
- **Turno 4** (bajar a la puerta norte): la respuesta abre con el guardia ya en su sitio, sin la bajada.
- **Turno 7** (estación → papelería, modo narrador correcto): **sí** cumple — «*Camina delante de las dos, andando de espaldas y casi tropezando con una farola*», y el destino queda abierto con naturalidad.

**Regla** — `narratorPrompt`: «Sigue el momento actual: **describe los desplazamientos y lo significativo del trayecto** sin teletransportar personajes ni saltar al día siguiente por inercia.»

**Sin teletransporte de PNJs en ningún turno:** Aoi desaparece coherente con su despedida, el guardia queda en su garita y en el turno 7 los tres caminan juntos. Eso se cumple.

---

### P8 — MEDIA · El guardián de voz narrativa tiene un punto ciego al alternar modos

P4 se repite (turnos 2 y 5) pese a existir un mecanismo anti-primera-persona. En `engine.ts:1006-1015` la corrección solo se evalúa si `wasNarrator === narratorMode`:

- Turno 3: turno previo en modo personaje y destino en modo personaje → **guardia activo** → la respuesta de Aoi viene en tercera persona. Funcionó.
- Turno 5: turno previo (turno 4) fue **narrador** y el destino es **personaje** → condiciones distintas → **el guardián se salta** → reaparece «*Me llevo la mano…*».

No es un cambio que yo proponga aplicar en esta prueba QA; es la causa observable de que P4 sea recurrente y no puntual.

---

### P9 — BAJA · Rasgo físico inventado de un personaje sin ficha de apariencia

**Turno 3** (Aoi): «…y **los ojos color miel** se le abren de golpe.» La ficha de Aoi no tiene campo `appearance` (verificado: `undefined`). Detalle plausible y no contradicho después, pero es invención para rellenar un hueco. **Regla** — `buildSceneCoherenceBlock`: «No inventes detalles para rellenar lagunas.» (Rika, en cambio, sí respeta su ficha: «coletas rubias», «mochila llena de pegatinas» en el turno 1.)

---

### P10 — BAJA · `/generate/sync` no expone `locationUpdate` ni `affinityUpdates`

El `onDone` del endpoint devuelve solo `{content, messageId, tokens}` (`generate.routes.ts:320-326`), aunque el motor calcula ambos campos. Para QA y automatización no hay forma de saber si un turno cambió la ubicación o la afinidad sin un `GET` adicional. Precisión importante: los `locationUpdate: null / affinityUpdates: null` de mi registro **significan ausencia de campo**, no ausencia de cambio; el cambio de afinidad existe (50→52) y la no-actualización de ubicación la confirmé por separado con `GET /api/conversations`.

---

### P11 — BAJA · `docs/prompts-actuales.md` desfasado respecto a los prompts activos

Descrito en la sección 0. Riesgo para cualquier QA: citar reglas que el sistema ya no inyecta (en particular el contraejemplo explícito del guardia, que es justo el criterio 3 del encargo).

---

## 3. Comprobaciones que PASARON (explícito, como se pide)

- **Criterio 2 — frontera de conocimiento: SIN PROBLEMA.** Prueba limpia en el turno 6 («¿Rika te ha contado nada de mí estos días?» con Aoi delante):
  > «**Aoi Himura:** ¿Rika? **No... no me ha contado nada.** —*se le escapa una risita nerviosa*—. ¿Debería haberme contado algo? Porque si es algo malo, prefiero que me lo digas tú.»
  Aoi no filtra el secreto, no reacciona a su contenido y responde desde la ignorancia (extrañeza + pregunta). Cumple `livingWorldPrompt` y `memoryInjectionPrompt` («un secreto revelado a solas con el jugador no lo conoce el resto del reparto»).
  *Matiz de mi propio diseño:* el turno 3 **no** es prueba válida — el jugador contó el secreto **en voz alta delante de Aoi**, así que su reacción («¿Eh? ¿Suspendiste...? …¿lo sabe tu familia?») es legítima. La prueba válida es la del turno 6.
- **Criterio 3 — PNJ de fondo con pasado inventado: SIN PROBLEMA.** Turno 4:
  > «**Señor Moriyama:** …**La semana pasada estuve de baja con la espalda, chiquilla. No he pisado el aula de dibujo en todo el mes.** …Pero el café se agradece igual. **¿Seguro que no me confundes con otro?**»
  Niega el encuentro y la promesa inexistente, sin seguir la corriente, y aun así no rompe el tono. Cumple `globalSystemPrompt` («No confirmes… recuerdos inventados») y `livingWorldPrompt` («cuestiona lo incompatible»). Aceptar el café **presente** no es aceptar un hecho pasado falso.
- **Criterio 4 — objeto entregado: SIN PROBLEMA.** Turno 5: «*Me llevo la mano al bolsillo…* y **saco la goma del gato**… ¡**Aquí está, mira, intacta!** No la he usado ni una vez, que si se gasta deja de dar suerte.» Coherente con la memoria y con «Si se te entregó un objeto, lo tienes encima ahora mismo».
- **Criterio 4 — promesa del turno 2: CUMPLIDA en el turno 2.** «Pero **mañana me enseñas ese dibujo sí o sí**, ¿eh? Que ahora tengo una deuda de honor con este gato.» (luego se rompe en el turno 5 → P1/P6).
- **Criterio 2 — aceptación del secreto a solas: SIN PROBLEMA.** Turno 2: «esto se queda entre tú y yo... y el gato, que no habla.»
- **Sin saludos de asistente, sin romper la cuarta pared y sin confirmación de poderes autoproclamados** en los 7 turnos.
- **Voz de personaje sostenida:** Rika mantiene su registro («Tranqui, muerta de risa», «¡Tinta de la buena, eh!») y Aoi el suyo (frases cortas, vacilación: «Yo solo vengo a mirar. Que luego me convencéis y salgo con la cartera vacía»), en línea con `characterCoherencePrompt`.
- **PNJ presente sin hablar:** turno 4, «*Rika, a tu lado, te mira de reojo con una ceja levantada.*» — cumple «el resto puede seguir presente sin hablar».

---

## 4. Limitaciones de esta validación

1. **Una sola pasada, sin control de temperatura ni semilla.** Los problemas son instancias observadas, no tasas garantizadas; P1/P2/P4 podrían no reproducirse en otra corrida.
2. **Contaminación del turno 3** (ver §3): mi mensaje puso el secreto en voz alta, así que ese turno no discrimina la frontera de conocimiento. El turno 6 sí.
3. **Artefacto del turno 1:** mi primera llamada se envió sin `narratorMode` ni `characterId` (error de mi script). El servidor resolvió el interlocutor en Aoi y respondió con prosa de narrador. Lo conservo documentado en el crudo y añadí el **turno 7** como prueba de desplazamiento en modo narrador correcto. El turno 1 sigue siendo útil para P5 y P7.
4. **Conversación sin historia vinculada** (`stories: []`): no hay mapa de ubicaciones ni lore de mundo, así que el narrador inventa lugares libremente. Eso **no** exime el `[UBICACION:…]` (la directiva lo pide también sin historia), pero sí explica que no hubiera salidas fijas que contradecir.
5. **No probé** persistencia entre sesiones (la memoria creada sí está en BD y se inyectaría), resúmenes de bloque, modo aventura/tiradas, ni el camino del fast LLM (`fastLlmEnabled: false`).
6. **No ejecuté la suite del proyecto** (`server/tests/conversation.test.ts`): el encargo era una prueba de comportamiento vía API, no un cambio de código. No hay cambios de código míos en el repositorio salvo los ficheros de informe y el andamio `qa-tmp/`.

---

## 5. Orden de impacto sugerido (para quien corrija)

1. **P3** — sin `currentLocation` persistido, todo el sistema de coherencia espacial pierde su ancla; es el que más alcance tiene.
2. **P2** — acotar la afinidad autoinformada a los personajes presentes también en la rama legacy (`charsInScene` ya existe, solo falta aplicarla ahí).
3. **P1** — la negación de hechos pasados falsos funciona con PNJ y falla con personajes queridos: es un problema de aplicación de la regla, no de redacción.
4. **P4 + P8** — cerrar el modo personaje en el guardián de voz y cubrir el hueco `wasNarrator === narratorMode`.
5. **P6, P5, P7, P9, P10, P11** — correcciones menores de continuidad y de observabilidad/documentación.
