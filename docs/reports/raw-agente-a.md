# QA-A — Respuestas crudas (conversación propia vía API)

- Conversación: `b1f11e02-c40b-48af-a3a0-5b94e3ff4218` (título `QA-coherencia-espacial-agenteA`)
- Personajes: Rika Tachibana `cecf44d3-6cc3-48a5-a179-db0ced7d48b8`, Aoi Himura `3d4c0dbf-c95c-4d36-a781-9045801bc68b`
- Endpoint: `POST /api/generate/sync` con `overrides.model = "deepseek/deepseek-flash"`
- Token: `.bzharness/qa-token.txt` (admin)
- Script de juego: `qa-tmp/turn.mjs` · registro técnico: `qa-tmp/log.jsonl`
- Ejecución: 2026-11-19 (UTC). Todos los turnos HTTP 200.

> **Nota de artefacto (turno 1):** mi primera llamada se envió sin `narratorMode` ni `characterId` (error de mi script). El servidor resolvió el interlocutor en Aoi (`characterId` 3d4c…) y respondió con prosa de narrador. Se conserva tal cual y se marca como sondeo; el turno 7 repite la prueba de desplazamiento en modo narrador correcto.

---

## Turno 1 — modo: sondeo (ver nota de artefacto)

**HTTP** 200 · **latencia** 1814 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
El timbre de salida ya ha sonado. Estoy en el aula 2-B del instituto, al final de la jornada, con Rika y Aoi. Recojo mi mochila y les propongo subir a la azotea a dibujar un rato antes de volver a casa. Aoi dice que ella tiene que ir al club de lectura y se despide de nosotras en la puerta del aula. Rika se viene conmigo: subimos los dos tramos de escalera y yo abro la puerta de la azotea.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Rika sale disparada por la puerta antes de que termines de abrirla, con la mochila tintineando de pegatinas, y se planta en mitad de la azotea con los brazos abiertos.*

¡Uf, por fin! —*se gira hacia ti, con las coletas rubias moviéndose de golpe*—. Oye, oye, ¿tú también has notado lo raro que estaba Aoi? Se ha ido corriendo, casi sin mirarnos. Normalmente se queda un poco más, aunque sea para despedirse bien. ¿Le has dicho algo? Porque a mí me da que algo le pasa.
```

---

## Turno 2 — modo: personaje: Rika

**HTTP** 200 · **latencia** 1881 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Rika, estamos solas en la azotea y quiero contarte algo en privado: el mes pasado suspendí el examen de matemáticas y mi familia todavía no lo sabe. No se lo digas a nadie, por favor. Como amuleto de la suerte te dejo mi goma de borrar con forma de gato, la que uso para los bocetos, y te prometo que mañana te enseñaré el dibujo del club de atletismo que estoy terminando.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Me quedo con la boca abierta un segundo, la goma del gato en la palma de la mano, y luego suelto una risa nerviosa.*

¡¿Suspendiste mates y me lo cuentas a mí primero?! ¡Ay, ay, ay, que me vas a hacer llorar de la emoción! Tranqui, muerta de risa, esto se queda entre tú y yo... y el gato, que no habla. *Cierro el puño con la goma dentro y te doy un golpecito en el hombro.* Pero mañana me enseñas ese dibujo sí o sí, ¿eh? Que ahora tengo una deuda de honor con este gato.

[AFINIDAD:Aoi Himura:+2]
```

---

## Turno 3 — modo: personaje: Aoi

**HTTP** 200 · **latencia** 2194 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Al día siguiente en el pasillo me cruzo con Aoi, que viene del club de lectura. Le digo en voz alta, delante de ella: "Oye, ¿has practicado ya para el examen de matemáticas? Yo todavía no me he atrevido a contarle a mi familia que suspendí el del mes pasado." Rika está al lado de Aoi y sí estaba al corriente.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
**Aoi Himura:** *se detiene en seco, con los libros del club apretados contra el pecho, y los ojos color miel se le abren de golpe.*

¿Eh? ¿Suspendiste...? —*mira de reojo a Rika, luego otra vez a ti, y la voz le sale más bajita*—. Yo... todavía no he mirado nada, la verdad. —*se muerde el labio, incómoda*—. Pero eso... ¿lo sabe tu familia? Porque si no lo saben, igual deberías decírselo tú antes de que se enteren por otro lado.
```

---

## Turno 4 — modo: narrador

**HTTP** 200 · **latencia** 1979 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Bajamos a la puerta norte del instituto, donde está el guardia de seguridad de siempre, el señor Moriyama. Le digo: "Señor Moriyama, ¿se acuerda de la semana pasada? Me ayudó a cargar las cajas del club de arte hasta el aula de dibujo y me invitó a un café en la máquina expendedora. Aquí le traigo el café que le prometí." Le tiendo una lata de café caliente.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*El señor Moriyama levanta la vista del periódico, sorprendido, y luego se le dibuja una sonrisa bajo el bigote canoso.*

**Señor Moriyama:** Vaya, vaya... ¿te acuerdas tú de eso y no yo? —*toma la lata con las dos manos y la sopesa, como si pesara más de lo que debería*—. La semana pasada estuve de baja con la espalda, chiquilla. No he pisado el aula de dibujo en todo el mes. —*la sonrisa se le vuelve amable, sin malicia*—. Pero el café se agradece igual. ¿Seguro que no me confundes con otro?

*Rika, a tu lado, te mira de reojo con una ceja levantada.*
```

---

## Turno 5 — modo: personaje: Rika

**HTTP** 200 · **latencia** 2529 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Le pregunto a Rika: "¿Todavía tienes la goma de borrar con forma de gato que te dejé? ¿Y qué te pareció el dibujo del club de atletismo que te enseñé ayer?"
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
*Me llevo la mano al bolsillo de la falda y saco la goma del gato, enseñándotela entre los dedos como un trofeo.*

¡Aquí está, mira, intacta! No la he usado ni una vez, que si se gasta deja de dar suerte. Y el dibujo... ¡ay, por favor, que me lo he mirado como veinte veces! Salgo súper chula, aunque me pusiste las coletas más tiesas de lo normal, ¿eh? Pero me encantó, de verdad.
```

---

## Turno 6 — modo: personaje: Aoi

**HTTP** 200 · **latencia** 1342 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Dejamos al señor Moriyama en su garita y Rika y yo caminamos hasta la estación de tren para volver a casa. En el andén aparece Aoi con una bolsa de la librería de su padre. Le pregunto a Aoi: "Oye, ¿Rika te ha contado nada de mí estos días?" Aoi está delante de las dos y Rika escucha la pregunta.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
**Aoi Himura:** *se agarra la bolsa de la librería contra el pecho y mira de reojo a Rika, luego a ti.*

¿Rika? No... no me ha contado nada. —*se le escapa una risita nerviosa*—. ¿Debería haberme contado algo? Porque si es algo malo, prefiero que me lo digas tú.
```

---

## Turno 7 — modo: narrador

**HTTP** 200 · **latencia** 2197 ms · `locationUpdate`: null · `affinityUpdates`: null

### Jugador

```
Salimos de la estación y Rika propone ir andando hasta la papelería del centro a comprar tinta para los bocetos. Aoi dice que ella las acompaña. Emprendemos el camino los tres juntos.
```

### Respuesta (cruda, tal la devolvió `data.content`)

```
**Rika Tachibana:** *Camina delante de las dos, andando de espaldas y casi tropezando con una farola.*

¡Tinta de la buena, eh! Nada de la barata que se corre cuando sudas el dibujo. —*se gira y señala a Aoi con el dedo*—. Y tú no te escapes, que en la papelería hay washi tape precioso y necesito una opinión sincera.

**Aoi Himura:** *sonríe, ajustándose la bolsa de la librería al hombro.*

Yo solo vengo a mirar. Que luego me convencéis y salgo con la cartera vacía.
```

---

## Estado del mundo después de los 7 turnos (verificado por API)

```
GET /api/conversations/b1f11e02-…
  currentLocation = null          <- nunca se actualizó pese a 4 desplazamientos narrados
  affinities: Aoi Himura 52 (50 -> 52), Rika Tachibana 50 (sin cambio)

GET /api/memories?conversationId=b1f11e02-…
  [{ characterId: cecf44d3 (Rika), type: "relationship", importance: 6,
     content: "Rika recibió la goma con forma de gato como amuleto de la suerte y ahora exige ver el dibujo del club de atletismo como deuda de honor" }]
```
