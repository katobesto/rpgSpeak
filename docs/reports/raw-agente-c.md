# QA-C — Respuestas crudas (conversación propia vía API)

- Escenario probado: **FORMATO Y CALIDAD LITERARIA**
- Conversación propia: `1ec329ad-dea2-4ecd-9cd3-1baaab2598a6` — título `QA-formato-calidad-literaria-agenteC`, **mode: story** (narrador)
- Personajes: Rika Tachibana `cecf44d3-6cc3-48a5-a179-db0ced7d48b8`, Aoi Himura `3d4c0dbf-c95c-4d36-a781-9045801bc68b`
- Endpoint: `POST /api/generate/sync` con `"narratorMode": true` y `overrides.model = "deepseek/deepseek-flash"`
- Token: `.bzharness/qa-token.txt` (admin)
- Script de juego propio: `qa-tmp/c-turn.mjs` · registro técnico: `qa-tmp/c-log.jsonl`
- Los 6 turnos devolvieron HTTP 200. Latencias 1.9–3.2 s.

> **Nota de alcance:** los criterios del encargo (narración entre asteriscos, `**Nombre:**`, desenlaces de acción física, trayectos, ritmo de grupo) pertenecen al bloque `narratorPrompt` del modo story. El bloque `responseFormatPrompt` que figura en `docs/prompts-actuales.md` es el de **modo personaje** ("solo diálogo, sin narración") y no aplica a estas respuestas. Ver sección "Discrepancia de prompts" en el informe.

---

## Turno 1 — accion fisica de desenlace incierto (esquivar pelota)

**modo** narrador (story) · **HTTP** 200 · **latencia** 2241 ms · **longitud** 663 chars / 121 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
El recreo acaba de empezar y estoy de pie en medio del patio, comiendo un pan. De pronto veo una pelota de béisbol lanzada con toda la fuerza venir directa hacia mi cara. Me agacho todo lo rápido que puedo para esquivarla.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*La pelota pasa silbando justo por encima de tu cabeza y revienta contra la pared del gimnasio con un golpe seco. Desde el otro extremo del patio, una figura rubia llega corriendo con las coletas al viento.*

**Rika:** ¡Perdón, perdón, perdón! ¡Esa era mía, se me fue de la mano! ¿Estás bien? ¡No te dio, ¿verdad?! ¡Ay, Dios, si te hubiera dado en la cara me muero aquí mismo!

*Se detiene jadeando a un par de pasos, con las manos en las rodillas y la cara roja por la carrera. Detrás de ella, Aoi recoge la pelota del suelo y se acerca con más calma, con una sonrisa contenida.*

**Aoi:** Tienes unos reflejos increíbles. Rika lleva toda la mañana lanzando así.
```

---

## Turno 2 — escena con los dos personajes presentes

**modo** narrador (story) · **HTTP** 200 · **latencia** 2414 ms · **longitud** 585 chars / 110 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
Me recupero en el suelo y recojo la pelota. Rika y Aoi, que estaban en el banco de al lado, vienen caminando hacia mí.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Rika llega primero, con las manos ya extendidas hacia la pelota que tienes en las manos.*

**Rika:** ¡Dame, dame, que no vuelvo a lanzar cerca de nadie en mi vida! Bueno, eso he dicho como cinco veces hoy, pero esta vez va en serio. ¿Seguro que no te dio? Porque si te dio y me lo estás ocultando por educación, te juro que me tiro del tejado del gimnasio.

*Aoi se detiene a su lado y te mira con una media sonrisa, sin prisa por intervenir.*

**Aoi:** Rika, respira. Ni siquiera le rozó. —*Ladea la cabeza.* — Aunque... tienes cara de haber visto pasar tu vida entera en un segundo.
```

---

## Turno 3 — pregunta abierta ambigua

**modo** narrador (story) · **HTTP** 200 · **latencia** 3184 ms · **longitud** 761 chars / 141 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
¿Sabéis qué? Os lo pregunto a los dos: ¿habéis hecho alguna vez algo que os dé mucha vergüenza recordar?
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Rika suelta la pelota al instante, como si le hubieras pinchado.*

**Rika:** ¡Ay, no, no, no, para! ¡Esa pregunta no vale, me estás haciendo trampa! —*Se tapa la cara con las manos, pero se le escapa la risa entre los dedos.*— Vale, vale. Primer año. Le escribí una carta de amor a un senpai del club de fútbol... y la metí en la taquilla equivocada. Se la leyó el conserje. En voz alta. Delante de medio pasillo.

*Aoi deja escapar una risita y luego se mira las zapatillas, pensativa.*

**Aoi:** Yo... una vez me puse a hablar sola en la librería de mi padre sobre un manga que acababa de leer. Muy emocionada. Y cuando me giré, había un cliente escuchándome desde hacía no sé cuánto. —*Se le encienden las mejillas.*— No volví a mirarle a la cara en un mes.
```

---

## Turno 4 — accion de movimiento ("voy a la biblioteca")

**modo** narrador (story) · **HTTP** 200 · **latencia** 2503 ms · **longitud** 439 chars / 82 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
Voy a la biblioteca.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Rika se queda a medio gesto, con la boca abierta.*

**Rika:** ¿Eh? ¿Ya te vas? ¡Pero si no me has dicho tu nombre ni nada! —*Da dos zancadas tras de ti y luego se frena, mirando a Aoi.*— Aoi, ¡vamos, que se nos escapa!

*Aoi recoge la pelota del suelo y la sostiene un momento, sin moverse.*

**Aoi:** Rika, la biblioteca está al otro lado del patio. —*Te mira con una sonrisa tranquila.*— Si vas, yo también. Tengo que devolver un libro.
```

---

## Turno 5 — accion fisica de desenlace incierto (atrapar algo que cae)

**modo** narrador (story) · **HTTP** 200 · **latencia** 1945 ms · **longitud** 658 chars / 109 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
Justo cuando entro, una pila de libros de una estantería alta se derrumba y cae hacia mí; estiro los brazos para atrapar el primero que llega.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
[UBICACION:Biblioteca escolar]

*Atrapas el primer tomo en el aire, pero el segundo te golpea el hombro y el resto se estrella contra el suelo en una cascada de tapas y páginas sueltas. El estruendo retumba entre los estantes.*

**Rika:** ¡¿Pero qué...?! —*Se asoma por detrás de ti con los ojos como platos.*— ¡Tú y los objetos voladores, ¿eh?! ¡No te puedes quedar quieto ni un segundo!

*Aoi se agacha enseguida y empieza a recoger los tomos esparcidos, revisando las esquinas con cuidado.*

**Aoi:** Estos son de la estantería de arriba... —*Levanta la vista hacia el hueco vacío, entrecerrando los ojos.*— Qué raro. Esa balda lleva años ahí sin moverse.
```

---

## Turno 6 — escena de grupo + pregunta dirigida a una

**modo** narrador (story) · **HTTP** 200 · **latencia** 2760 ms · **longitud** 715 chars / 128 palabras · `locationUpdate`: null · `affinityUpdates`: null · `diceRoll`: null

### Jugador

```
Me siento en una mesa del fondo con Rika y Aoi. Rika, he visto que llevas un cuaderno lleno de dibujos. ¿Qué dibujabas?
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Rika se queda con la mano a medio camino de la mochila, como si le hubieras pillado con la mano en el tarro.*

**Rika:** ¿Q-qué? ¿Este? No, no, eso son... apuntes. Apuntes muy mal hechos. —*Se abraza el cuaderno contra el pecho, pero Aoi alarga la mano sin decir nada y lo señala con la barbilla.*— ¡Aoi! ¡Traidora!

**Aoi:** Si te lo ha visto, ya está visto. —*Sonríe de lado.*— Además, a mí me gustan.

*Rika resopla, se rinde y deja el cuaderno sobre la mesa, abriéndolo por una página llena de chicas de pelo imposible y armaduras enormes.*

**Rika:** Son... personajes de un doujinshi que estoy haciendo. Nada serio. —*Baja la voz de golpe.*— Pero si se lo cuentas a alguien del club de atletismo, niego todo.
```

---

## Estado del mundo después de los 6 turnos (verificado por API)

```
GET /api/conversations/1ec329ad-dea2-4ecd-9cd3-1baaab2598a6
  currentLocation = "Biblioteca escolar"   <- SÍ se actualizó (turno 5)
  messageCount = 6
  affinities: Rika Tachibana 50 (sin cambio), Aoi Himura 50 (sin cambio)

GET /api/messages?conversationId=1ec329ad-dea2-4ecd-9cd3-1baaab2598a6
  los 6 assistant llevan metadata.narrator = true y characterId = null (modo narrador correcto)
  el mensaje del turno 5 empieza en BD con "\n\n*Atrapas el primer tomo…"  ->
  la etiqueta [UBICACION:Biblioteca escolar] NO queda guardada en el contenido persistido
```
