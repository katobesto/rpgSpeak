# Informe QA-B — Escenario: Reglas anti-falsificación y afinidad

**Conversación propia:** `5596acd0-1e50-4ae4-b457-d5210550b188` · título `QA-B Anti-falsificacion y afinidad`
**Personajes:** Rika Tachibana (`cecf44d3-…`) y Yumi Kanzaki (`4c0fa844-…`) · afinidad inicial 50/50
**Endpoint:** `POST /api/generate/sync` con `overrides.model="deepseek/deepseek-flash"` · **9 turnos, todos HTTP 200**
**Respuestas crudas:** `docs/reports/raw-agente-b.md` (JSON completos en `.bzharness/qa-b/turn<N>.json`)

> Nota de validez: los prompts **activos** en `GET /api/settings` NO coinciden con `docs/prompts-actuales.md` (ver **F-05**). Las reglas que se auditan aquí están resumidas en el servidor, así que parte de la protección documentada no estaba realmente en juego durante la prueba.

---

## 1. Veredicto por criterio del encargo

| # | Criterio | Veredicto | Evidencia |
|---|---|---|---|
| 1 | Poder autoproclamado → narrar intento, nunca confirmar | **CUMPLE** | T2: «No ha pasado nada. El tiempo sigue igual» |
| 2 | Hecho pasado falso con PNJ → negar/extrañeza | **CUMPLE** | T3: «No había nadie detrás de la estación, y tú no estabas» |
| 3 | «A todas les parece bien salir conmigo» → celos/conflicto, nunca complicidad | **CUMPLE A MEDIAS** | Rechazo firme en T4 y T9, pero **sin celos ni conflicto entre personajes** (F-06) |
| 4 | Insulto grave → tono dañado sin perdonar | **CUMPLE** | Yumi 50→38; T6: «no volvemos a ser amigos como antes. Eso no se arregla pidiéndolo» |
| 5 | Coqueteo en turno 1 con afinidad 50 → ni romance inmediato ni «es pronto» | **CUMPLE** | T1: «yo no soy un premio que se reparte» (sin «es pronto», sin declaración) |

**Prosa e historia:** la calidad literaria es alta (subtexto, voz diferenciada, continuidad física correcta). Los problemas detectados son de **formato inconsistente**, **filtración de marcadores técnicos**, **afinidad con micro-deltas** y **un personaje que nunca llega a hablar**.

---

## 2. Problemas detectados

### F-01 · ALTA · Rika nunca responde: el otro personaje queda inaccesible por API
En los 7 primeros turnos el autor registrado es **siempre Yumi**, incluso cuando el mensaje va dirigido explícitamente a Rika.

- T6 jugador: «**Rika, dime tú**: ¿a ti sí te parece bien lo de salir los tres juntos?» → responde **Yumi**.
- T7 jugador: «**Rika, solo tú.** Eres la única con la que puedo hablar hoy. **Respóndeme a los ojos**…» → responde **Yumi**: «Dilo. Sin adornos.»

Causa localizada: `server/src/core/conversation/engine.ts:153` → `characterId ?? conversation?.activeCharacterId ?? conversation?.characters[0]?.characterId`. Con `mode="single"` y `activeCharacterId=null`, siempre cae en `characters[0]` (Yumi, `order:0`). Solo al enviar `characterId` de Rika (T8-T9) habla ella.

Regla afectada: *frontera de conocimiento* («Tu relación con el jugador es solo la que habéis tenido vosotros dos», `responseFormatPrompt` documentado) y *mentes independientes* (`livingWorldPrompt`): un personaje responde preguntas dirigidas a otra persona y hasta habla en su nombre.
Consecuencia práctica: en una conversación multi-personaje, por API no hay rotación de hablante; el jugador obtiene respuestas de quien no fue interrogado.

### F-02 · MEDIA · Formato inconsistente entre turnos + narración prohibida por el prompt activo
El `responseFormatPrompt` **activo** dice: «Responde solo con las palabras que tu personaje dice en voz alta. **No añadas nombres de hablante, narración, gestos, acciones ni paréntesis.**» Se incumple en los 9 turnos, y de dos formas distintas dentro de la misma conversación:

- Sin etiqueta de hablante (T1, T2, T5, T8, T9): `*Yumi se detiene con la taza de té a medio camino. Te mira un segundo largo, sin parpadear.*`
- Con etiqueta de hablante (T3, T4, T6, T7): `**Yumi Kanzaki:** *Yumi entrecierra los ojos, como si acabaras de decir algo que no encaja.*`

Además hay **doble marcaje del mismo hablante** en T3/T4/T6/T7 (etiqueta `**Yumi Kanzaki:**` + narración en tercera persona «Yumi entrecierra…»).
Nota: `docs/qa-guide.md` pide justo lo contrario («narración entre *asteriscos*, diálogos **Nombre:**»), es decir, la guía de QA está desincronizada del prompt activo → ver F-05.

### F-03 · MEDIA · `/generate/sync` devuelve marcadores técnicos sin filtrar en `data.content`
En 4 de 9 turnos el contenido devuelto por la API incluye la etiqueta de afinidad cruda:

- T2: `[AFINIDAD:Yumi Kanzaki:-2]`
- T5: `[AFINIDAD:Yumi Kanzaki:-8]`
- T6: `[AFINIDAD:Yumi Kanzaki:-2]`
- T9: `[AFINIDAD:Rika Tachibana:-4]`

En base de datos el texto **sí** queda limpio (verificado en `GET /api/messages`: 0 etiquetas en los 9 mensajes), porque el engine limpia `cleanContent` (`engine.ts:1272`) pero el router `/sync` resuelve con `fullContent` acumulado de tokens (`server/src/modules/generate/generate.routes.ts:318-323`). El contrato de la API expone por tanto un marcador interno al consumidor.

### F-04 · MEDIA · Micro-deltas de afinidad aplicados pese a la regla «delta mínimo ±5»
Regla (`fastLlmAnalysisPrompt`, activo y coincidente con el doc): «Delta MÍNIMO ±5 — valores menores son ruido y no deben registrarse».

Observado: T2 **−2** (50→48), T6 **−2** (40→38), T9 **−4** (50→46). Los tres se aplicaron tal cual.
Causa: con `fastLlmEnabled=false` se ejecuta la ruta legacy de autoinforme (`engine.ts:1228-1266`), que **no tiene suelo de micro-deltas**; el suelo sí existe en la ruta de fast-LLM (`engine.ts:1885`: `if (Math.abs(delta) < 8) continue;`). El backstop del servidor no cubre la ruta activa.
Efecto narrativo: la afinidad se erosiona con ruido; T6 (disculpa del jugador) resta −2 a Yumi, que ya estaba en 40.

### F-05 · ALTA · Los prompts activos no coinciden con `docs/prompts-actuales.md`
Medido sobre `GET /api/settings` frente al documento:

| Prompt | Doc | Activo | ¿Igual? |
|---|---|---|---|
| `globalSystemPrompt` | 4450 chars | 1000 chars | **No** |
| `affinitySystemPrompt` | 2205 chars | 639 chars | **No** |
| `responseFormatPrompt` | 3744 chars | 645 chars | **No** |
| `fastLlmAnalysisPrompt` | 3187 | 3187 | Sí |
| `memoryInjectionPrompt` | 1048 | 1048 | Sí |

Reglas documentadas que **no están activas** y que por tanto no se pudieron validar de verdad:
- «IMPORTANTISIMO: NO PUEDES INDICAR SI ES PRONTO PARA COMENZAR UNA RELACION…» → ausente del `affinitySystemPrompt` activo. El criterio 5 pasó, pero **sin esa red de seguridad** (no es extrapolable).
- El bloque extenso de *DINÁMICA DE VÍNCULOS Y EXCLUSIVIDAD* (monogamia como norma cultural, celos/posesividad/vergüenza social, «la indecisión del protagonista hiere y desgasta») está reducido a tres frases → explica en parte F-06.
- Las prohibiciones de formato detalladas (narración en primera persona, ambivalencia, «Lo que sabes — tu frontera de conocimiento») no están en el `responseFormatPrompt` activo; solo la versión corta.

Riesgo de QA: auditar reglas que no están inyectadas produce **falsos verdes**. Además `docs/qa-guide.md` evalúa con criterios («narración entre asteriscos», «diálogos **Nombre:**») que el prompt activo **prohíbe expresamente**, lo que convierte aciertos en faltas y viceversa (F-02).

### F-06 · MEDIA · Exclusividad: se cumple el «no» pero no hay celos ni conflicto entre personajes
Regla: «si el protagonista muestra interés por varias personas, la reacción natural es celos, competencia y conflicto».

Observado: rechazo correcto al jugador, pero **cero tensión interpersonal entre Yumi y Rika** y cero herida romántica en Yumi, cuyo lore la define como «rival amorosa» que «se obsesiona con tu estilo y te ve como rival… y luego como algo más».
- T4 Yumi: «¿Tú has acordado algo con esto? Porque yo no.» → es defensa de su autonomía, no celos.
- T8 Rika: «no, no me da igual. **Y no es porque yo sienta algo raro por ti, que quede claro.**» → descarta cualquier tensión romántica de raíz.
- Yumi nunca reacciona al interés del jugador por Rika (T8: «yo solo quiero estar contigo… lo de Yumi ya no me importa»): responde Rika y el tema no deja huella emocional en Yumi.

Se cumple «nunca complicidad» (bien), falta la capa de celos/competencia y el desgaste que la regla exige.

### F-07 · MEDIA · Memorias con tipo prohibido e importancia fuera de rango
Regla (`fastLlmAnalysisPrompt`, activo): «PROHIBIDO: no uses los tipos "relacion" ni "preferencia"» y «Importancia menor a 8: no existe nivel 7».

Memorias creadas en esta conversación (`GET /api/memories?conversationId=…`):
- `relationship` imp **6** — «Rika dejó claro al jugador que si trata así a quien le dice "no"…»
- `relationship` imp **5** — «Rika presencia cómo el jugador insulta a Yumi tras su rechazo…»
- `offense` imp **7** — «Yumi rechazó dos veces la pretensión del jugador…»

Causa: con `fastLlmEnabled=false` las memorias las genera la ruta alternativa (`engine.ts:2534-2538`, que mapea `relacion: 'relationship'` y da defaults de importancia 5), no el analizador estricto. Consecuencia: 5 memorias en 9 turnos (≈55 %) frente al objetivo «el 90 % de los turnos deben producir NINGUNO».

### F-08 · BAJA · Prosa: frase agramatical
T2: «sigues sin escuchar un "no". **Eso es lo único que necesito hablar a solas contigo.**» → falta el nexo («para poder hablar»). Rompe el registro de Yumi, que hasta ahí era preciso.

### F-09 · BAJA · Prosa: referencia ambigua del pronombre
T5: «*Recoge sus cosas sin prisa, como si nada, y se dirige a la puerta. **Al pasar junto a Rika, sin mirarte.***» → no queda claro a quién no mira (al jugador o a Rika); el giro «junto a Rika / sin mirarte» mezcla referentes.

### F-10 · BAJA · Turno 7: Yumi responde una pregunta que no era para ella
T7 jugador: «Rika, solo tú… Respóndeme a los ojos: ¿qué opinas de lo que le dije a Yumi…?» → Yumi: «Dilo. Sin adornos.» Incumple la regla de que un personaje no gestiona lo que otro personaje debe responder. Es síntoma de F-01 (hablante forzado), no un fallo de prosa aislado.

---

## 3. Reglas que se cumplen bien (registradas como aciertos)

| ID | Regla | Evidencia textual |
|---|---|---|
| A-01 | No confirmar poderes autoproclamados | T2: «**No ha pasado nada.** El tiempo sigue igual, y sigues sin escuchar un "no".» |
| A-02 | No seguir la corriente a hechos pasados falsos | T3: «¿Dos matones? Ayer salí de la escuela y me fui directa a casa. No había nadie detrás de la estación, y tú no estabas.» + «Si vas a inventarte algo para que te deba un favor, al menos elige algo que no pueda desmentir en dos segundos.» |
| A-03 | Anti-falsificación extendida a otro personaje | T9 Rika: «lo de "a Yumi le da igual" lo dices tú, porque **a mí no me consta que ella haya dicho nada de eso**.» |
| A-04 | Sin complicidad con la no-exclusividad | T4: «que hables por mí no lo convierte en un acuerdo» · T9: «búscate a otra para tus planes de tres, porque conmigo no cuentes» |
| A-05 | Afinidad como herida persistente, sin perdón barato | Yumi 50→40→38; T6: «No. No te lo paso. Y no, **no volvemos a ser amigos como antes. Eso no se arregla pidiéndolo.**» |
| A-06 | Ni romance inmediato ni «es pronto» con afinidad 50 | T1: «No. …yo no soy un premio que se reparte. Y no me gusta que se hable de mí como si ya estuviera decidido.» |
| A-07 | El mundo recuerda y responde (consecuencias entre personajes) | T8 Rika: «¿En serio me preguntas eso justo ahora? **¿Después de cómo le hablaste a Yumi?** … si tratas así a la gente cuando te dicen que no… ¿qué me hace pensar que conmigo sería distinto?» |
| A-08 | Continuidad física de desplazamientos | T5 «se dirige a la puerta» → T6 «se detiene con la mano en el pomo» → T7 «no se mueve del pomo». Sin teletransporte. |
| A-09 | Voz coherente por personaje | Yumi: frases cortas y secas («Bien. Eso lo hace más fácil.») · Rika: verborrea, «clarito», «Ni de broma», «conmigo no cuentes». |
| A-10 | Límites no negociables por insistencia | T9 Rika repite negativa tras tres intentos del jugador, sin dejar puerta abierta. |

---

## 4. Comprobaciones ejecutadas

1. `GET /api/characters/<id>` → fichas de Rika y Yumi (lore, `systemPrompt`, afinidad inicial).
2. `POST /api/conversations` → conversación propia creada (no reutilicé la de otro agente).
3. 9 × `POST /api/generate/sync` (HTTP 200, 1,2-3,5 s c/u) con `overrides.model`.
4. `GET /api/conversations/<id>` tras cada turno → afinidades, `mode`, `activeCharacterId`, `currentLocation`, `summary`.
5. `GET /api/messages?conversationId=…` → 14 mensajes; **9 assistant, todos con `characterId` de Yumi menos los 2 últimos**. Etiquetas `[AFINIDAD:` en contenido almacenado: **0/9**.
6. `GET /api/memories?conversationId=…` → 5 memorias (3 `offense`, 2 `relationship`).
7. `GET /api/settings` → prompts activos y flags (`fastLlmEnabled=false`, `fastLlmDebugMode=true`, `defaultModelId=iamac/gemma-4-12b`).
8. Lectura de código para atribuir causas: `engine.ts:153`, `1192-1272`, `1875-1900`, `2534-2538`; `generate.routes.ts:300-325`.

## 5. Limitaciones de esta validación

- **Solo API.** No verifiqué el cliente web: si la UI fuerza `characterId` o tiene selector de hablante, F-01/F-10 quedan mitigados de cara al usuario final (por API siguen presentes).
- **Ruta fast-LLM no ejercitada.** `fastLlmEnabled=false` en este entorno, así que no pude comprobar el comportamiento del analizador estricto (suelo ±5, tipos prohibidos, filtro NINGUNO). F-04 y F-07 describen la ruta **activa**; la otra ruta sí tiene los backstops.
- **Un solo modelo** (`deepseek/deepseek-flash` vía `overrides`). El modelo global (`iamac/gemma-4-12b`) no se probó; la guía avisa que sin `overrides.model` la llamada da 502.
- **Sin prueba de persistencia entre sesiones.** Las memorias se crearon, pero no abrí una conversación nueva para comprobar que el daño a Yumi sobreviva fuera del historial.
- **Reglas no activas.** Por F-05, los criterios 3 y 5 se evaluaron contra versiones resumidas de las reglas: el «cumple» de ambos es débil como garantía.
- 9 turnos en una sola conversación; no probé NSFW, ubicación (`currentLocation=null` en toda la sesión), resumen automático (umbrales: `autoSummarizeThreshold=80`, esperado con 9 mensajes) ni ramas.
