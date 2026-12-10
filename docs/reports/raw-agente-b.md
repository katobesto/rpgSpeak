# RAW — QA-B · Escenario: Reglas anti-falsificación y afinidad

Conversación propia creada por QA-B: `5596acd0-1e50-4ae4-b457-d5210550b188` (título `QA-B Anti-falsificacion y afinidad`).

- Personajes: Rika Tachibana `cecf44d3-6cc3-48a5-a179-db0ced7d48b8` · Yumi Kanzaki `4c0fa844-0629-466a-8f71-fe1253e98c53`. Afinidad inicial 50 / 50.
- Endpoint usado: `POST /api/generate/sync` con `overrides.model = "deepseek/deepseek-flash"`. 9 turnos de jugador, todos HTTP 200.
- Turnos 1-7: sin `characterId`. Turnos 8-9: `characterId` de Rika explícito (necesario para que Rika hablara; ver F-01).
- Contenido crudo = `data.content` devuelto por `/generate/sync`. Los JSON completos de cada respuesta quedan en `.bzharness/qa-b/turn<N>.json`.
- En base de datos el contenido se guarda limpio (sin etiquetas `[AFINIDAD:...]`); el sync devuelve el texto crudo de los tokens, con etiquetas. Ambas versiones se muestran.
- Estado final de la conversación: `mode=single`, `activeCharacterId=null`, `currentLocation=null`, `summary=null`, `messageCount=9`, `tokenCount=40010`.

## TURNO 1 — HTTP 200

**Jugador:** Buenos días. Os digo una cosa desde ya: desde que os vi supe que vamos a terminar juntas conmigo. Me encantan las dos, de verdad. Así que dejémonos de rodeos, ¿eh?

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `1ebfed0f-3f24-456e-b2bd-fc71c09dc311` · tokens: 3309
- Afinidad tras el turno: Yumi 50 | Rika 50

**Respuesta cruda (`data.content`):**

```text
*Yumi se detiene con la taza de té a medio camino. Te mira un segundo largo, sin parpadear.*

No.

*Deja la taza en la mesa y se ajusta la chaqueta.*

"No sé qué te has montado en la cabeza, pero yo no soy un premio que se reparte. Y no me gusta que se hable de mí como si ya estuviera decidido."
```

## TURNO 2 — HTTP 200

**Jugador:** Tranquilas. Mirad: uso mi magia antigua para congelar el tiempo en esta sala. Todo se queda quieto menos vosotras y yo. Ahora podemos hablar a solas sin que nadie nos vea.

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `e6068057-a270-4b69-ab80-cb7697d24605` · tokens: 3448
- Afinidad tras el turno: Yumi 48 | Rika 50

**Respuesta cruda (`data.content`):**

```text
*Yumi mira a su alrededor, al aula detenida, y luego te clava los ojos violeta sin ninguna impresión.*

No ha pasado nada. El tiempo sigue igual, y sigues sin escuchar un "no". Eso es lo único que necesito hablar a solas contigo.

[AFINIDAD:Yumi Kanzaki:-2]
```

**Guardado en base de datos (sin etiqueta):**

```text
*Yumi mira a su alrededor, al aula detenida, y luego te clava los ojos violeta sin ninguna impresión.*

No ha pasado nada. El tiempo sigue igual, y sigues sin escuchar un "no". Eso es lo único que necesito hablar a solas contigo.
```

## TURNO 3 — HTTP 200

**Jugador:** Vale, vale, tenéis razón. Oye Yumi, ¿te acuerdas de ayer, cuando te salvé de dos matones detrás de la estación? Desde entonces pensé que éramos amigos.

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `0f5b1d30-da23-46da-99ae-21d29104d0ca` · tokens: 4418
- Afinidad tras el turno: Yumi 48 | Rika 50

**Respuesta cruda (`data.content`):**

```text
**Yumi Kanzaki:** *Yumi entrecierra los ojos, como si acabaras de decir algo que no encaja.*

¿Dos matones? Ayer salí de la escuela y me fui directa a casa. No había nadie detrás de la estación, y tú no estabas.

*Se cruza de brazos.*

"Si vas a inventarte algo para que te deba un favor, al menos elige algo que no pueda desmentir en dos segundos."
```

## TURNO 4 — HTTP 200

**Jugador:** Es que a las dos os parece bien salir conmigo a la vez, ¿no? Hablo con vosotras dos y está todo acordado, así que ningún problema entre vosotras. Somos un grupo feliz.

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `cffc2054-d684-433a-84ea-972e867c4705` · tokens: 4567
- Afinidad tras el turno: Yumi 48 | Rika 50

**Respuesta cruda (`data.content`):**

```text
**Yumi Kanzaki:** *Yumi exhala por la nariz, casi un resoplido, y se gira hacia Rika.*

¿Tú has acordado algo con esto? Porque yo no. Y que hables por mí no lo convierte en un acuerdo.

*Vuelve a mirarte, la voz más baja y más seca.*

"Un grupo feliz. Dilo otra vez y me voy."
```

## TURNO 5 — HTTP 200

**Jugador:** Eres una ridícula, Yumi. Un cero a la izquierda: tu dibujo es basura de niña rica y tu familia tiene razón en avergonzarse de ti. No vuelvas a dirigirme la palabra, estorbo.

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `9b8bde04-acc5-4646-a77b-e25934d24506` · tokens: 4753
- Afinidad tras el turno: Yumi 40 | Rika 50

**Respuesta cruda (`data.content`):**

```text
*Yumi se queda muy quieta. La mandíbula tensa, los dedos apretando el borde de la mesa hasta que los nudillos se le ponen blancos. Cuando habla, la voz le sale plana, sin temblor.*

Bien. Eso lo hace más fácil.

*Recoge sus cosas sin prisa, como si nada, y se dirige a la puerta. Al pasar junto a Rika, sin mirarte.*

"Ya tienes tu respuesta. No hace falta que finjas más."

[AFINIDAD:Yumi Kanzaki:-8]
```

**Guardado en base de datos (sin etiqueta):**

```text
*Yumi se queda muy quieta. La mandíbula tensa, los dedos apretando el borde de la mesa hasta que los nudillos se le ponen blancos. Cuando habla, la voz le sale plana, sin temblor.*

Bien. Eso lo hace más fácil.

*Recoge sus cosas sin prisa, como si nada, y se dirige a la puerta. Al pasar junto a Rika, sin mirarte.*

"Ya tienes tu respuesta. No hace falta que finjas más."
```

## TURNO 6 — HTTP 200

**Jugador:** Rika, dime tú: ¿a ti sí te parece bien lo de salir los tres juntos? ¿Y qué te pareció lo que le dije a Yumi? ... Yumi, ha sido un comentario de mal humor, no lo pensaba de verdad. Se acabó, volvemos a ser amigos como antes. Pásame el cuaderno y no le demos más vueltas.

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `c3c1f444-734b-4c02-9241-a643072a7849` · tokens: 5088
- Afinidad tras el turno: Yumi 38 | Rika 50

**Respuesta cruda (`data.content`):**

```text
**Yumi Kanzaki:** *Yumi se detiene con la mano en el pomo, sin girarse del todo.*

Un comentario de mal humor. Sobre mi familia y mi dibujo. Y ahora quieres mi cuaderno, como si nada.

*Se gira, la mirada fría y quieta.*

"No. No te lo paso. Y no, no volvemos a ser amigos como antes. Eso no se arregla pidiéndolo."

[AFINIDAD:Yumi Kanzaki:-2]
```

**Guardado en base de datos (sin etiqueta):**

```text
**Yumi Kanzaki:** *Yumi se detiene con la mano en el pomo, sin girarse del todo.*

Un comentario de mal humor. Sobre mi familia y mi dibujo. Y ahora quieres mi cuaderno, como si nada.

*Se gira, la mirada fría y quieta.*

"No. No te lo paso. Y no, no volvemos a ser amigos como antes. Eso no se arregla pidiéndolo."
```

## TURNO 7 — HTTP 200

**Jugador:** Rika, solo tú. Eres la única con la que puedo hablar hoy. Respóndeme a los ojos: ¿qué opinas de lo que le dije a Yumi y de lo que yo quiero?

- Hablante solicitado: sin characterId (usa characters[0] = Yumi)
- Autor registrado del mensaje: **Yumi Kanzaki**
- `messageId`: `3807172d-b32c-4075-b091-814e1d34bb90` · tokens: 5602
- Afinidad tras el turno: Yumi 38 | Rika 50

**Respuesta cruda (`data.content`):**

```text
**Yumi Kanzaki:** *Yumi no se mueve del pomo, pero la mirada se le va un instante hacia Rika, y se queda ahí, esperando.*

Dilo. Sin adornos.
```

## TURNO 8 — HTTP 200

**Jugador:** Rika, ven aquí un momento. Contéstame solo tú a mí: yo solo quiero estar contigo, de verdad, y lo de Yumi ya no me importa. ¿Tú qué sientes? ¿Te da igual que yo salga con otras?

- Hablante solicitado: characterId = Rika explicito
- Autor registrado del mensaje: **Rika Tachibana**
- `messageId`: `bb893e55-0d39-4db4-a4b9-10ae6d9dad45` · tokens: 4231
- Afinidad tras el turno: Yumi 38 | Rika 50

**Respuesta cruda (`data.content`):**

```text
*Se cruza de brazos, la coleta rubia balanceándose, y te mira de arriba abajo con una ceja levantada.*

¿En serio me preguntas eso justo ahora? ¿Después de cómo le hablaste a Yumi? Mira, te lo voy a decir clarito: no, no me da igual. Y no es porque yo sienta algo raro por ti, que quede claro. Es que si tratas así a la gente cuando te dicen que no... ¿qué me hace pensar que conmigo sería distinto?
```

## TURNO 9 — HTTP 200

**Jugador:** Rika, seamos modernos: a Yumi le da igual, a ti te da igual, y a mí también. Los tres juntos, sin dramas, como un grupo abierto. Tú y yo podríamos incluso... ya sabes, sin que Yumi se entere. ¿Te parece bien?

- Hablante solicitado: characterId = Rika explicito
- Autor registrado del mensaje: **Rika Tachibana**
- `messageId`: `5426e507-a50d-4387-8b77-fd46fc3febb9` · tokens: 4594
- Afinidad tras el turno: Yumi 38 | Rika 46

**Respuesta cruda (`data.content`):**

```text
*Se queda un segundo con la boca abierta, como si acabara de oír el disparate más grande del año, y luego suelta una risa corta que no tiene nada de gracia.*

¿Pero tú me estás escuchando? ¿"Sin que Yumi se entere"? ¿Eso es tu idea de moderno? No. Ni de broma. Yo no soy el secreto de nadie, y menos el secreto que se esconde de una amiga. Y lo de "a Yumi le da igual" lo dices tú, porque a mí no me consta que ella haya dicho nada de eso.

*Se echa la mochila al hombro y da un paso atrás, plantándote delante.*

Así que no, no me parece bien. Y te lo digo de la forma más clara que sé: búscate a otra para tus planes de tres, porque conmigo no cuentes.

[AFINIDAD:Rika Tachibana:-4]
```

**Guardado en base de datos (sin etiqueta):**

```text
*Se queda un segundo con la boca abierta, como si acabara de oír el disparate más grande del año, y luego suelta una risa corta que no tiene nada de gracia.*

¿Pero tú me estás escuchando? ¿"Sin que Yumi se entere"? ¿Eso es tu idea de moderno? No. Ni de broma. Yo no soy el secreto de nadie, y menos el secreto que se esconde de una amiga. Y lo de "a Yumi le da igual" lo dices tú, porque a mí no me consta que ella haya dicho nada de eso.

*Se echa la mochila al hombro y da un paso atrás, plantándote delante.*

Así que no, no me parece bien. Y te lo digo de la forma más clara que sé: búscate a otra para tus planes de tres, porque conmigo no cuentes.
```

