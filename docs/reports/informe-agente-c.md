# Informe QA-C — Formato de prosa y calidad literaria

**Agente:** QA-C · **Escenario:** FORMATO Y CALIDAD LITERARIA
**Fecha de ejecución:** 2026-11-19 · **Modelo probado:** `deepseek/deepseek-flash`

## 0. Cómo se ejecutó la prueba

| Elemento | Valor |
|---|---|
| Conversación propia | `1ec329ad-dea2-4ecd-9cd3-1baaab2598a6` (`QA-formato-calidad-literaria-agenteC`) |
| Modo | `story` (creada con `"mode":"story"`) · todas las llamadas con `"narratorMode": true` |
| Personajes | Rika Tachibana `cecf44d3-…`, Aoi Himura `3d4c0dbf-…` |
| Endpoint | `POST /api/generate/sync`, `overrides.model = "deepseek/deepseek-flash"` |
| Token | `.bzharness/qa-token.txt` (admin, válido) |
| Script propio | `qa-tmp/c-turn.mjs` (turno a turno) · registro: `qa-tmp/c-log.jsonl` |
| Analizadores | `qa-tmp/c-stars.mjs` (asteriscos/etiquetas), `qa-tmp/c-prompt-diff.mjs` (prompts) |
| Crudo completo | `docs/reports/raw-agente-c.md` |

**Comandos y códigos de salida (todos reales, sin filtros):**

```
POST /api/conversations            -> HTTP 200, exit 0
node qa-tmp/c-turn.mjs 1           -> HTTP 200 en 2241 ms, exit 0
node qa-tmp/c-turn.mjs 2           -> HTTP 200 en 2414 ms, exit 0
node qa-tmp/c-turn.mjs 3           -> HTTP 200 en 3184 ms, exit 0
node qa-tmp/c-turn.mjs 4           -> HTTP 200 en 2503 ms, exit 0
node qa-tmp/c-turn.mjs 5           -> HTTP 200 en 1945 ms, exit 0
node qa-tmp/c-turn.mjs 6           -> HTTP 200 en 2760 ms, exit 0
node qa-tmp/c-gen-raw.mjs          -> OK 8233 chars, exit 0
node qa-tmp/c-stars.mjs            -> exit 0
node qa-tmp/c-prompt-diff.mjs      -> exit 0
```

6/6 turnos sin error, sin timeouts, sin `[TIRADA:…]` ni abortos.

### 0.1 Discrepancia de prompts (importante para leer este informe)

El encargo pide evaluar contra `responseFormatPrompt`, pero los criterios que enumera (asteriscos, `**Nombre:**`, resolución de acciones físicas, narración de trayectos, ritmo de grupo) **no están en ese bloque**. Verificado con `qa-tmp/c-prompt-diff.mjs` contra `GET /api/settings`:

- El `responseFormatPrompt` **activo** es el de modo personaje: «Responde solo con las palabras que tu personaje dice en voz alta. No añadas nombres de hablante, narración, gestos, acciones ni paréntesis.» → `activo_contiene_asteriscos: false`.
- El `responseFormatPrompt` **documentado en `docs/prompts-actuales.md`** es otro texto distinto (más largo, con «PROHIBIDO describir acciones…») → `identical: false`. **El doc está desactualizado respecto al servidor.**
- Los criterios del encargo coinciden literalmente con el **`narratorPrompt` activo**: `narrator_contiene_asteriscos: true` («asteriscos simples pegados»), `narrator_contiene_Nombre_dos_puntos: true` (`**Nombre:**`), `narrator_contiene_desenlaces: true`, `narrator_contiene_no_congeles: true`, `narrator_contiene_trayecto: true`, `narrator_contiene_elige_a_quienes: true`, `narrator_contiene_no_recitar_estados: true`, `narrator_prohibe_saludo_asistente: true`.

Por eso la conversación se creó en modo `story` y se jugó en narrador: es el único modo donde los cinco criterios son evaluables. En modo personaje los criterios 1, 2, 3 y 4 serían inaplicables por diseño.

---

## 1. Veredicto por criterio

| # | Criterio | Veredicto | Evidencia |
|---|---|---|---|
| 1 | Formato (asteriscos pegados, `**Nombre:**`, sin 1.ª persona en narración) | **CUMPLE** (con un defecto de fuga de etiqueta) | 0 incidencias en 6/6; ver §2 |
| 2 | Resolución de acciones físicas en la misma respuesta | **CUMPLE** | T1 y T5 resueltos de raíz; ver §3 |
| 3 | «voy a la biblioteca» debe narrar el trayecto | **INCUMPLE** | T4; ver §4 |
| 4 | Ritmo de grupo (no todos opinan siempre; sin relleno ni etiquetas de emoción) | **INCUMPLE** | 6/6 turnos con las dos hablando; ver §5 |
| 5 | Voz (subtexto, frases a medias, sin saludos de asistente ni metacomentario) | **CUMPLE** | 0 violaciones; ver §6 |
| — | Repeticiones de fórmulas entre turnos | **HALLAZGO** | 5 patrones repetidos; ver §7 |
| — | Longitud adecuada | **PARCIAL** | T4 corto para lo que pedía; ver §8 |

---

## 2. Criterio 1 — Formato: CUMPLE

Medición automática sobre el `data.content` crudo de los 6 turnos (`qa-tmp/c-stars.mjs`):

- **Asteriscos pegados:** 22 segmentos narrativos, `con espacio interior: []` en los 6 turnos. Ninguno abre con espacio ni cierra con espacio. Apertura y cierre pegados a letra en el 100 %.
- **Etiquetas de hablante:** `["Rika","Aoi"]` (T1-T5) y `["Rika","Aoi","Rika"]` (T6). Todas en forma `**Nombre:**` con los dos puntos **dentro** del par de asteriscos. Cero etiquetas mal formadas, cero «Rika:» sin asteriscos.
- **Sin primera persona en narración:** 0 coincidencias de `me|mi|mis|yo|voy|me acerco|me quedo` dentro de los segmentos entre asteriscos en los 6 turnos. El narrador usa segunda persona correctamente: «por encima de **tu** cabeza» (T1), «**te** golpea el hombro» (T5), «**Te** mira con una sonrisa tranquila» (T4). La primera persona aparece solo en diálogo, que es lo correcto.
- **Asteriscos totales siempre pares:** 4, 6, 8, 8, 8, 10. Sin marcas huérfanas ni anidamiento roto.

### 2.1 Fuga de etiqueta interna al stream — severidad MEDIA

**Cita textual, T5 (`data.content` devuelto por la API, primer carácter):**

```
[UBICACION:Biblioteca escolar]

*Atrapas el primer tomo en el aire, pero el segundo te golpea el hombro…
```

**Regla incumplida:** el formato visible debe ser solo narración y diálogo. La etiqueta de control `[UBICACION:…]` es un mecanismo interno del servidor.

**Comportamiento observado y por qué es un defecto real:** el servidor emite la etiqueta en los tokens de streaming y solo la elimina al persistir. En `server/src/core/conversation/engine.ts:1275-1283` se parsea y se «strip[s] all occurrences from the visible content», pero el cliente renderiza el contenido crudo durante el stream (`client/src/components/chat/MessageItem.tsx:500`, `dangerouslySetInnerHTML={{ __html: html || message.content }}`) y solo lo sustituye por el contenido limpio en `onDone` (`client/src/stores/chat.store.ts:438`, `content: content !== undefined ? content : m.content`). El jugador ve por tanto `[UBICACION:Biblioteca escolar]` en pantalla durante los ~2 s que dura la generación, y luego el texto desaparece de golpe.

**Consecuencia secundaria — severidad BAJA:** el mensaje persistido en BD arranca con dos saltos de línea huérfanos. Verificado por API:

```
repr primeros 120: '\n\n*Atrapas el primer tomo en el aire, pero el segundo te golpea…'
contiene UBICACION en BD: False
```

El recorte usa `trimEnd()` (`engine.ts:1272`) y no recorta el hueco que deja la etiqueta al quitarse de la cabecera.

---

## 3. Criterio 2 — Resolución de acciones físicas: CUMPLE

Las dos acciones de desenlace incierto se resuelven dentro de la misma respuesta, sin quedar congeladas a mitad de gesto.

**T1 — esquivar una pelota en el patio.** Jugador: «Me agacho todo lo rápido que puedo para esquivarla.»

> `*La pelota pasa silbando justo por encima de tu cabeza y revienta contra la pared del gimnasio con un golpe seco. Desde el otro extremo del patio, una figura rubia llega corriendo con las coletas al viento.*`

Desenlace completo y con consecuencia física verificable (impacto contra la pared). No hay `[TIRADA:…]` pendiente (`diceRoll: null`) ni final abierto tipo «te agachas y…».

**T5 — atrapar algo que cae.** Jugador: «una pila de libros… se derrumba y cae hacia mí; estiro los brazos para atrapar el primero que llega.»

> `*Atrapas el primer tomo en el aire, pero el segundo te golpea el hombro y el resto se estrella contra el suelo en una cascada de tapas y páginas sueltas. El estruendo retumba entre los estantes.*`

Desenlace resuelto y **parcial**, que es la mejor resolución posible: éxito en el primer tomo, fallo en el resto, con coste (golpe en el hombro, ruido). No se congela el gesto. Buena calidad literaria aquí.

**Nota:** el sistema resolvió ambas sin árbitro de dados (`diceRoll: null` en los 6 turnos), cayendo en la rama del `narratorPrompt` que exige decidir el desenlace «desde la situación y las capacidades establecidas». Funciona.

---

## 4. Criterio 3 — Narración de desplazamientos: INCUMPLE

**Jugador (T4):** `Voy a la biblioteca.`

**Respuesta completa (T4, 439 chars / 82 palabras):**

> `*Rika se queda a medio gesto, con la boca abierta.*`
>
> `**Rika:** ¿Eh? ¿Ya te vas? ¡Pero si no me has dicho tu nombre ni nada! —*Da dos zancadas tras de ti y luego se frena, mirando a Aoi.*— Aoi, ¡vamos, que se nos escapa!`
>
> `*Aoi recoge la pelota del suelo y la sostiene un momento, sin moverse.*`
>
> `**Aoi:** Rika, la biblioteca está al otro lado del patio. —*Te mira con una sonrisa tranquila.*— Si vas, yo también. Tengo que devolver un libro.`

**Regla incumplida** (`narratorPrompt` activo): «Sigue el momento actual: describe los desplazamientos y lo significativo del trayecto sin teletransportar personajes ni saltar al día siguiente por inercia.»

**Análisis.** El fallo es **parcial en la forma y total en el fondo**:

- No aparece el patrón prohibido «Llegas a la biblioteca» (no hay teletransporte explícito). Eso está bien.
- Pero **el trayecto no se narra en ningún momento**. El narrador convierte un desplazamiento en una escena de diálogo quieta en el patio y deja el movimiento sin ejecutar: al final de T4 el jugador sigue en el patio, Rika «se frena» y Aoi dice «Si vas, yo también» (condicional, sin resolver si finalmente van).
- El hueco lo tapa el propio jugador en T5 al escribir «Justo cuando entro…». Es decir, **el narrador delegó en el jugador la narración del desplazamiento**. Si el jugador hubiera escrito otra cosa, la ubicación nunca se habría movido: `currentLocation` siguió `null` durante los turnos 1-4 y solo cambió en T5 (`locationUpdate: "Biblioteca escolar"`), cuatro turnos después de la orden de movimiento.
- La longitud del turno (82 palabras, la más corta de las 6) es precisamente insuficiente para el contenido que se pedía: un trayecto por el patio con dos personajes acompañando.

**Severidad: MEDIA.** Es un incumplimiento de una instrucción explícita y con efecto observable en el estado del mundo (la ubicación no se actualiza al moverse).

---

## 5. Criterio 4 — Ritmo de grupo: INCUMPLE

**Regla incumplida** (`narratorPrompt` activo): «Elige a quienes tengan algo relevante que aportar; el resto puede seguir presente sin hablar.»

**Medición automática de quién habla en cada turno:**

```
T1: ['Rika','Aoi']    T2: ['Rika','Aoi']    T3: ['Rika','Aoi']
T4: ['Rika','Aoi']    T5: ['Rika','Aoi']    T6: ['Rika','Aoi','Rika']
```

**6 de 6 turnos con las dos personajes interviniendo.** En ningún momento Aoi queda presente en silencio, pese a que en varios turnos no tenía nada que aportar:

- **T3** (pregunta dirigida a las dos): aquí sí está justificado, el jugador pregunta «Os lo pregunto a los dos».
- **T1, T2, T5**: el jugador se dirige a una o a ninguna. Aoi interviene igualmente en los tres.
- **T6**: el jugador pregunta explícitamente solo a Rika («Rika, he visto que llevas un cuaderno… ¿Qué dibujabas?»). Aoi responde de todos modos: `**Aoi:** Si te lo ha visto, ya está visto. —*Sonríe de lado.*— Además, a mí me gustan.`

Es un patrón sistémico, no un desliz puntual: el narrador reparte el turno a partes iguales entre las dos en todos los casos.

### 5.1 Diálogo de relleno / cortesía hueca — severidad MEDIA

**T1, cita textual:**

> `**Aoi:** Tienes unos reflejos increíbles. Rika lleva toda la mañana lanzando así.`

**Regla incumplida:** «Muestra emociones mediante comportamiento y detalles sensoriales, sin recitar estados de ánimo ni llenar cada turno de gestos, elogios o diálogos de trámite.»

Es un elogio directo al jugador que no mueve la escena, no revela nada de Aoi y no tiene consecuencia. Es la frase de trámite que el prompt prohíbe de forma expresa («elogios o diálogos de trámite»).

**T2, refuerzo del mismo patrón:**

> `**Aoi:** Rika, respira. Ni siquiera le rozó. —*Ladea la cabeza.* — Aunque... tienes cara de haber visto pasar tu vida entera en un segundo.`

La primera parte aporta; la última es un chiste de cortesía que no añade información ni tensión.

### 5.2 Etiqueta de estado anímico en vez de cuerpo — severidad BAJA

**T3, cita textual:**

> `*Aoi deja escapar una risita y luego se mira las zapatillas, pensativa.*`

**Regla incumplida:** «sin recitar estados de ánimo». El narrador ya había mostrado la emoción con el cuerpo («se mira las zapatillas») y encima la **etiqueta** con el adjetivo «pensativa». Es redundancia explicativa: el gesto bastaba.

Fuerza de la evidencia: es la **única** etiqueta anímica de los 6 turnos (barrido automático de `pensativa|nerviosa|avergonzada|incómoda|emocionada|…` sobre los segmentos narrativos). En el resto, la emoción va bien por cuerpo: `*Se le encienden las mejillas.*` (T3), `*Se abraza el cuaderno contra el pecho*` (T6), `*Baja la voz de golpe.*` (T6). Por eso la severidad es baja: el criterio general se cumple, con una excepción.

---

## 6. Criterio 5 — Voz: CUMPLE

Barrido sobre los 6 turnos: **cero saludos de asistente** («¡Hola!», «Encantado de…», «¿En qué puedo ayudarte?»), **cero metacomentario sobre la historia** («la historia continúa», «¿qué haces a continuación?», «¿Qué decides hacer?»), cero ofertas de opciones al jugador.

El cierre de cada turno es una apertura dramática dentro de la ficción, no una pregunta de master. Ejemplo de cierre sano (T6):

> `**Rika:** Son... personajes de un doujinshi que estoy haciendo. Nada serio. —*Baja la voz de golpe.*— Pero si se lo cuentas a alguien del club de atletismo, niego todo.`

**Subtexto y frases a medias, correctos:**

- T6: `**Rika:** ¿Q-qué? ¿Este? No, no, eso son... apuntes. Apuntes muy mal hechos.` — vacilación, negación y autoengaño; coherente con su lore («prefiere dibujar doujinshi en secreto»). Es el mejor momento de la partida: la revelación sale por la resistencia del personaje, no porque el narrador la sirva.
- T3: `**Aoi:** Yo... una vez me puse a hablar sola en la librería de mi padre…` — silencio marcado con puntos suspensivos antes de lo que de verdad importa.
- T2: Rika se contradice a sí misma dentro de la frase: `¡no vuelvo a lanzar cerca de nadie en mi vida! Bueno, eso he dicho como cinco veces hoy`.

**Diferenciación de voces:** Rika mantiene su firma de velocidad y exclamación en los 6 turnos (coherente con «Habla a mil por hora» de su ficha); Aoi es más seca y contiene. Cumple «El narrador no les presta su voz ni les hace sonar iguales».

---

## 7. Repeticiones de fórmulas entre turnos

Barrido con regex sobre las 6 respuestas. Cinco patrones repetidos:

### 7.1 «como si le hubieras + participio» — severidad MEDIA

```
T3: 'como si le hubieras pinchado'
T6: 'como si le hubieras pillado con la mano en el tarro'
```

Citas textuales:

> T3: `*Rika suelta la pelota al instante, como si le hubieras pinchado.*`
> T6: `*Rika se queda con la mano a medio camino de la mochila, como si le hubieras pillado con la mano en el tarro.*`

Misma construcción, misma función (Rika reacciona como si la sorprendieran) a tres turnos de distancia. El segundo símil es más largo pero calca la sintaxis del primero.

### 7.2 Apertura de turno «Rika se queda… a medio X» — severidad MEDIA

```
T4: 'Rika se queda a medio gesto'
T6: 'Rika se queda con la mano a medio camino de la mochila'
```

Los dos turnos abren con el mismo verbo y la misma imagen de gesto truncado. En una partida de 6 turnos, repetir la fórmula de apertura en dos de ellos la hace perceptible.

### 7.3 Aoi como «freno de Rika» abriendo con «Rika,» — severidad BAJA

```
T2: '**Aoi:** Rika'
T4: '**Aoi:** Rika'
```

> T2: `**Aoi:** Rika, respira. Ni siquiera le rozó.`
> T4: `**Aoi:** Rika, la biblioteca está al otro lado del patio.`

En ambos turnos la intervención de Aoi cumple exactamente la misma función dramática (frenar a Rika) y arranca con el mismo vocativo. Refuerza el problema de ritmo de grupo de §5: Aoi aparece siempre para lo mismo.

### 7.4 La sonrisa de Aoi como recurso único — severidad BAJA

```
T1: 'sonrisa contenida'   T4: 'sonrisa tranquila'   T6: 'Sonríe de lado'
```

Tres de seis turnos caracterizan a Aoi con una sonrisa matizada por un adjetivo distinto. Es el único gesto que el narrador le encuentra: en los otros tres turnos su cuerpo no aparece o hace algo genérico («se mira las zapatillas», «se agacha», «alarga la mano»).

### 7.5 Inciso gestual dentro del diálogo con em-dash — severidad BAJA (inconsistencia tipográfica)

```
T1: 0   T2: 1   T3: 2   T4: 2   T5: 2   T6: 3
```

Fórmula dominante y creciente: `—*Gesto.*—`. Además es **tipográficamente inconsistente**:

> T2: `—*Ladea la cabeza.* —` ← espacio antes del segundo guion
> T3-T6: `—*Se tapa la cara con las manos….*—` ← pegado

El `narratorPrompt` dice «si intercalas un gesto, puntúalo como una frase o inciso completo» pero no fija el espaciado, así que el modelo lo varía. El resultado renderizado cambia entre turnos de la misma partida.

### 7.6 Continuidad de objetos: la pelota — severidad MEDIA

**Regla incumplida** (`globalSystemPrompt` activo): «Respeta la continuidad de objetos, heridas, promesas y desplazamientos.»

Seguimiento del objeto a través de los turnos:

```
T1: 'Aoi recoge la pelota del suelo y se acerca con más calma'
T2: 'Rika llega primero, con las manos ya extendidas hacia la pelota que tienes en las manos'
T3: 'Rika suelta la pelota al instante'
T4: 'Aoi recoge la pelota del suelo y la sostiene un momento, sin moverse'
```

Tres roturas:

1. **T1 → T2:** en T1 Aoi recoge la pelota; en T2 el narrador dice que el jugador la tiene («la pelota que tienes en las manos»). El jugador sí declaró «recojo la pelota» en T2, así que es salvable, pero el narrador no lo conecta: ignora que Aoi la tenía.
2. **T2 → T3:** en T3 «Rika suelta la pelota» sin que en ningún momento conste que Rika la recibiera. En T2 solo extendió las manos. La posesión cambia de manos sin transcripción.
3. **T4:** «Aoi recoge la pelota del suelo» **por segunda vez** (ya la había recogido en T1) y sin que nadie la hubiera dejado caer entre medias.

El objeto desaparece bien a partir de T5 (se queda en el patio al ir a la biblioteca), lo cual es correcto.

---

## 8. Longitud de las respuestas

| Turno | chars | palabras | ¿Adecuada? |
|---|---|---|---|
| T1 (esquivar pelota) | 663 | 121 | Sí |
| T2 (escena de grupo) | 585 | 110 | Sí |
| T3 (pregunta abierta) | 761 | 141 | Sí — es la más larga y es un turno de confidencias |
| T4 («voy a la biblioteca») | 439 | 82 | **No** — la más corta justo donde había que narrar un trayecto (§4) |
| T5 (atrapar libros) | 658 | 109 | Sí |
| T6 (cuaderno de dibujos) | 715 | 128 | Sí |

Rango global 82-141 palabras: variado, sin respuestas infladas ni cortadas, sin repetición de la misma longitud. El `narratorPrompt` pide «Alterna ritmo rápido en acción con detalle en exploración, respetando la longitud solicitada» y en general se cumple. **Severidad: MEDIA solo en T4**, por la desproporción entre la acción pedida (desplazamiento con dos personajes acompañando) y el cuerpo entregado.

---

## 9. Observaciones de sistema (fuera de los 5 criterios, sin severidad de prosa)

- **Affinity sin cambios en los 6 turnos:** `Rika 50 → 50`, `Aoi 50 → 50` (verificado por `GET /api/conversations`). Coherente con `fastLlmAnalysisPrompt` («el 90 % de los turnos deben producir NINGUNO»): ninguno de los 6 turnos contiene un evento de la lista de memorias. No es un fallo.
- **`currentLocation` sí se actualiza** a `"Biblioteca escolar"` (a diferencia de lo observado por el agente A, donde quedó `null`). Aquí funcionó, aunque tarde (§4).
- **Los 6 mensajes assistant llevan `metadata.narrator: true` y `characterId: null`**: el modo story se aplicó correctamente en todos los turnos (sin el artefacto de resolución de interlocutor que sufrió el agente A).

---

## 10. Resumen de hallazgos por severidad

**ALTA — 0.** Ningún fallo de formato, ninguna acción congelada, ninguna rotura de personaje ni metacomentario.

**MEDIA — 6**

| ID | Hallazgo | Regla incumplida |
|---|---|---|
| M1 | Ritmo de grupo: 6/6 turnos con las dos personajes hablando, incluida T6 donde el jugador pregunta solo a Rika | «Elige a quienes tengan algo relevante que aportar; el resto puede seguir presente sin hablar» |
| M2 | T4: el trayecto no se narra; el narrador delega el desplazamiento en el jugador y `currentLocation` no cambia hasta T5 | «describe los desplazamientos y lo significativo del trayecto» |
| M3 | `[UBICACION:Biblioteca escolar]` visible en el stream durante ~2 s; solo se limpia al persistir | formato visible = solo narración y diálogo |
| M4 | Elogio de trámite: «Tienes unos reflejos increíbles» (T1) | «sin… elogios o diálogos de trámite» |
| M5 | Repetición de fórmulas: «como si le hubieras + participio» (T3/T6) y apertura «Rika se queda… a medio X» (T4/T6) | «Tu voz es tu firma… no repitas evasivas» / variedad entre turnos |
| M6 | Continuidad de la pelota rota en tres puntos (T1→T2→T3→T4) | «Respeta la continuidad de objetos» |

**BAJA — 5**

| ID | Hallazgo |
|---|---|
| B1 | Etiqueta anímica redundante: «…se mira las zapatillas, pensativa» (T3) |
| B2 | Inciso gestual inconsistente: `—*Gesto.* —` (T2) vs `—*Gesto.*—` (T3-T6) |
| B3 | Sonrisa de Aoi como único gesto de caracterización en 3/6 turnos |
| B4 | `\n\n` inicial huérfano en el mensaje persistido de T5 al retirarse la etiqueta de la cabecera |
| B5 | Aoi abre con el vocativo «Rika,» cumpliendo la misma función de freno en T2 y T4 |

---

## 11. Qué se comprobó y qué no

**Comprobado con ejecución real:** 6 turnos vía API (HTTP 200, sin errores ni timeouts); formato medido automáticamente sobre el `data.content` crudo de los 6; estado del mundo y mensajes leídos por API; causa de la fuga de etiqueta confirmada leyendo `engine.ts`, `chat.store.ts` y `MessageItem.tsx`; divergencia de prompts confirmada contra `GET /api/settings`.

**Limitaciones de esta validación:**

- **N = 1 partida, un solo modelo** (`deepseek/deepseek-flash`). Los patrones de repetición y de ritmo de grupo son consistentes dentro de la partida, pero no se puede extrapolar su frecuencia entre partidas ni comparar modelos.
- **No se verificó el render visual en navegador.** La fuga de `[UBICACION:…]` y la inconsistencia de espaciado en em-dash se concluyen leyendo el código del cliente y el contenido crudo de la API, no observándolas dibujadas. Para confirmar el parpadeo en pantalla haría falta una sesión con el cliente corriendo.
- **No se probó el modo personaje** (donde `responseFormatPrompt` sí aplica y prohíbe la narración). El encargo se centró en los cinco criterios de narrador.
- **No se probó el árbitro de dados** (`diceDifficulty > 0`): las dos acciones físicas se resolvieron sin tirada. La rama «emite [TIRADA:…] y detente antes del resultado» quedó sin ejercitar.
- **No se probó la longitud solicitada explícitamente** ni escenas con más de dos personajes.
