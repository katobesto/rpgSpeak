# Media distancia

Historia para rpgSpeak: **romance juvenil realista en un instituto español** (preparatoria / high
school). Primer amor, dinámicas sociales de alumnos y profesores, conflictos emocionales creíbles,
amistad y crecimiento personal. Un curso escolar completo, de septiembre a junio. Sin magia, sin
crimen, sin villanos.

**Fichas listas para importar:** `historia.json` (payload de `POST /api/stories`) y `char-*.json`
(payloads de `POST /api/characters`). Validadas contra los esquemas Zod del servidor (ver § 7).

---

## 1. Premisa

El jugador encarna a **Iker Bermejo**, 16 años, alumno de 1º de Bachillerato B del **Instituto
Vallelas**, en Puertollano de Mar. Corre los 800 y los 1500 y **no compite desde abril**: abandonó la
última vuelta de un campeonato regional y no ha vuelto a terminar una carrera. Nadie sabe por qué; él
tampoco sabe decirlo.

La primera semana de septiembre se sienta al fondo de su clase una alumna nueva: **Nadia Solís**, 17
años, con un carrete de fotos sin revelar en el bolsillo. Nadia no quiere que la recuerden: no da su
número, no sube nada, y cuando le preguntan por qué es mayor dice que no repite curso. **Miente:
repitió 1º en otro instituto** porque dejó de ir un trimestre para cuidar de su hermano pequeño
mientras su madre trabajaba de noche.

**La tensión no es el romance: es el miedo a quedarse.** Iker se va de las cosas cuando aprietan
(paró en una curva y no se lo dijo a nadie). Nadia lleva un año entrenando la invisibilidad. Los dos
saben empezar mal y los dos tienen una razón concreta para marcharse en junio.

**Gancho de apertura (septiembre, primera semana de curso):** en el tablón del gimnasio sigue colgada,
con fecha de 2023, la ficha de 800 metros de Iker: la mejor marca del centro. Nadia la fotografía sin
que él se dé cuenta. Es la primera foto del carrete, y todavía no sabe que la va a enseñar.

**Lo que está en juego, en tres capas:**
1. **El primer amor**: se reconocen antes de caerse bien, y ninguno sabe decirlo antes de que sea
   tarde o de que lo diga otro.
2. **El cuerpo y el miedo**: volver a correr la última vuelta, y decir en voz alta lo que **Cloe**
   lleva un año guardando.
3. **El instituto como sociedad**: reputaciones que se fabrican en un grupo de mensajería de 312
   miembros, adultos que eligen mal a quién proteger, y una sanción que puede cambiar el itinerario de
   alguien a los diecisiete años.

---

## 2. Arco narrativo

Cuatro trimestres encadenados. Cada cierre siembra la semilla del siguiente.

### Tramo 1 — Septiembre y octubre: reconocerse sin caerse bien
- Iker y Nadia chocan antes de acercarse (una frase cortante de él, una pregunta que ella no suaviza).
- Cloe sienta a Nadia en su mesa de la higuera: es la primera alianza de ella y no sabe que proteger
  en un instituto no basta.
- **Detonador del curso — el audio recortado de Cloe:** una conversación privada en el vestuario acaba
  recortada a once segundos en el grupo de 312. Cloe cree que fue Iker porque tenía el móvil en la
  mano. Nadia sabe quién grabó y calla: **Vera** tiene su expediente anterior.
- Jefatura abre expediente y busca a alguien señalable.

### Tramo 2 — Noviembre y diciembre: las lealtades se prueban
- Iker deja de hablar con Cloe y se acerca a Nadia por cosas (correr, revelar, callar al lado), no por
  confesiones.
- **Bruno** le pide la marca: no lo odia, necesita el relevo. Es la primera vez que alguien le pide a
  Iker que corra en vez de exigirle que corra.
- **Rosa Millán** intenta hacer la pregunta correcta sin tener permiso para hacerla: ofrece a Iker
  tutoría de lectura y a Nadia autorización para fotografiar el centro.
- **El tablón de conserjería** publica a la vez la nota que hunde a Nadia (beca de comedor en riesgo)
  y la sanción que cae sobre la persona equivocada.

### Tramo 3 — Enero y febrero: el cross y la última vuelta
- Rubén deja una **plaza libre de reserva** en el cross escolar. Nadia necesita aprobar Educación
  Física; Iker tiene que decidir si corre la última vuelta de una carrera por tierra.
- **El parque del río:** sin cronómetro ni público, Iker prueba la última vuelta. Si la termina, algo
  cambia en él antes de que Nadia llegue y lo vea. Si la abandona, Nadia lo ve abandonar.
- Cloe e Iker se reparan a medias: ella le perdona y le dice lo que calla desde hace un año, en cinco
  palabras y sin que él la mire.

### Tramo 4 — Marzo a junio: el coste de decirlo tarde
- **Damián**, el interino nuevo, usa el caso de Cloe en clase como «ejemplo anónimo» que todo el
  mundo reconoce. No hay nombres y aun así es una delación.
- Vera se queda sin margen: lo que hizo sale a la luz y su palanca sobre Nadia se vuelve en su contra.
- Marisa Ortega tiene que elegir entre cerrar el expediente rápido y cerrar el expediente correcto.
- **Clímax — el consejo evaluador de junio:** la sanción se revisa, el itinerario de alguien se decide
  y el viaje de fin de curso a Madrid llega con tres plazos pagados por gente distinta.
- **Final del romance:** no hay declaración de amor en una pista. Hay veinte minutos en el bar de la
  esquina, sin público, y una frase dicha mal y a tiempo.

**Finales posibles (todos realistas, ninguno definitivo):** Iker vuelve a competir y Nadia se queda en
el Vallelas; Iker corre solo y Nadia se va a San Adrián con la promesa de escribirse; la amistad con
Cloe se repara y la pareja no; o nadie se declara y los dos se pasan el curso entero diciéndose cosas
que solo se entienden un año después.

---

## 3. Ambientación escolar

- **Instituto Vallelas:** público, 900 alumnos, dos edificios viejos y uno nuevo de cristal, pista de
  atletismo exterior con el tartán levantado en la curva norte, pabellón con canastas sin red,
  biblioteca con dos ordenadores que funcionan y despacho de Jefatura con moqueta.
- **Horario real:** entrada 8:20, cuatro clases de 55 minutos, recreo largo de 30, salida 14:00. El
  pasillo del edificio viejo es estrecho: ahí es donde se ven las cosas.
- **No hay clanes de película: hay mesas.** En el patio hay seis mesas siempre ocupadas por la misma
  gente. Sentarse en una mesa ajena es un anuncio.
- **El grupo de mensajería de Bachillerato (312 miembros) es el verdadero patio:** ahí se decide quién
  es gracioso, quién es raro y de quién se ríe esta semana. Nadie borra nada; todo se guarda en
  capturas. Regla de supervivencia: contar a un adulto lo que pasó en el grupo es «ser un chivato», y
  el castigo social es peor que el académico.
- **Adultos por apellido:** «Millán de Lengua», «el profe nuevo». Cuatro adultos con funciones
  distintas y ninguna omnisciente: Rosa (tutora), Damián (interino), Rubén (entrenador), Marisa
  (Jefatura).
- **Consecuencias académicas reales:** el viaje de mayo se paga en tres plazos, el tablón de la entrada
  convierte un dato privado en asunto público y una sanción cambia el itinerario de 2º.
- **La ciudad no está aislada:** bus, parque del río, bar de la esquina con pase firmado, polígono
  donde trabaja media clase de padres. Lo que pasa dentro sale; lo que pasa fuera entra.

---

## 4. Personajes

| Nombre | Función | Ficha |
|---|---|---|
| **Iker** | Protagonista (lo encarna el jugador). Mediofondista bloqueado, lento para decir | `char-iker.json` |
| **Nadia** | Coprotagonista e interés amoroso principal. La «nueva» que en realidad repite curso | `char-nadia.json` |
| **Cloe** | Mejor amiga desde primaria. Su secreto es el conflicto moral de la historia | `char-cloe.json` |
| **Tomás** | Amigo y alivio cómico honesto. Presión familiar: taller frente a estudiar | `char-tomas.json` |
| **Bruno** | Rival deportivo, **no antagonista**. Necesita que Iker vuelva para ganar el relevo | `char-bruno.json` |
| **Vera** | Rival social. Delegada y administradora de reputaciones; grabó el audio | `char-vera.json` |
| **Rosa** | Tutora y profesora de Lengua. Protege bien y decide sin permiso | `char-rosa.json` |
| **Damián** | Interino nuevo. Confunde cercanía con amistad; frontera difusa | `char-damian.json` |
| **Rubén** | Educación Física y entrenador. Proyecta en el equipo su carrera truncada | `char-ruben.json` |
| **Marisa** | Jefa de Estudios. Burocracia con criterio; necesita un responsable | `char-marisa.json` |

Cada ficha trae `description` (físico visible), `personality` (carácter y forma de hablar),
`systemPrompt` (segunda persona: qué sabe, qué no, qué nunca hace), `lore`, **exactamente 3**
`exampleDialogue` (el máximo que se inyecta), `tags`, `relations` y `rpgStats` como retrato de
capacidades.

**Pareja protagonista:** Iker y Nadia se acercan por cosas compartidas (correr, revelar una foto,
callar juntos), nunca por discursos. Ella tarda un curso entero en decir una sola frase de sentimientos
y la dice mal. Él dice «estoy cansado» cuando quiere decir «estoy mal».

**Rivales con motivo legible:** Bruno presiona porque sin el relevo pierde el campeonato y deja de ser
el favorito de Rubén. Vera difunde porque cree que si no lo hace otro lo hará peor. Ninguno es un
villano.

---

## 5. Convenciones del sistema respetadas (según `docs/revision-sistema.md`)

- **Topes Zod con margen holgado (recomendación 1):** historia en 1897/8000 (`globalContext`),
  2727/8000 (`worldLore`), 2115/4000 (`narrativeRules`), 329/2000 (`description`). Personajes entre
  324 y 1719 caracteres por campo, muy por debajo de 4000/8000.
- **Nombres exactos y consistentes (recomendación 2):** `name` cortos y limpios (`Iker`, `Nadia`,
  `Cloe`, `Vera`, `Rubén`, `Tomás`) para `[AFINIDAD:…]` y el prefijo `**Nombre:**` del diálogo. Las
  tildes coinciden en la ficha y en todo el texto de la historia.
- **Mapa cerrado (`openWorld: false`) (recomendación 3):** 10 ubicaciones con **24 salidas comprobadas
  como bidireccionales**. El recinto escolar es el mapa; la calle (bar, parque) está enlazada por
  conserjería y por el portillo del paseo.
- **Eventos (recomendación 4):** 13 en total — **4 sin `trigger`** (verdades de mundo, importancia 5-7)
  y **9 con `trigger` evaluable en ficción** («si alguien comparte en el grupo un audio privado…»,
  «…y Rubén pide inscripción voluntaria en la pista»). El 5º campo de cada evento coincide
  literalmente con un `name` de ubicación y los eventos se reparten entre **las 10 ubicaciones**.
- **Sin `|` ni `]` dentro de los campos** de eventos y ubicaciones: no se descartan en el parseo de
  `story.routes.ts`.
- **`stateVariables` como reloj del curso (recomendación 5):** 10 claves legibles en español y valores
  cortos y mutables (`"Ultima vuelta de Iker": "Sin terminar desde abril"`).
- **`behaviorRestrictions` (recomendación 6):** 6 frases imperativas de mundo («los adultos no
  resuelven los conflictos entre alumnos: los encauzan mal, los castigan tarde o protegen a la persona
  equivocada»), no preferencias de estilo.
- **`calendar: null` (recomendación 10):** la historia usa el calendario gregoriano real porque un
  curso escolar vive de fechas reales (evaluaciones, cross de enero, viaje de mayo).
- **No se replican reglas de formato del sistema** (recomendación 8 y § 8 del informe): `narrativeRules`
  y `systemPrompt` aportan contenido de mundo y de personaje, no instrucciones de formato globales. No
  se menciona el ritmo 1-5 (lo añade el asistente). **No aparece ningún marcador técnico en el
  contenido de las fichas** (comprobado por grep).
- **Economía de tokens (recomendación 12):** `worldLore` en listas y frases nominales, no en prosa
  densa.
- **Contenido (recomendación 13):** `allowNsfw` no se activa. Los alumnos tienen 16 y 17 años: romance
  contenido y sugerido, sin escenas explícitas, sin consumo de alcohol detallado y sin autolesiones
  descritas con método. El dolor se narra por su consecuencia afectiva y social.

---

## 6. Importación

Orden obligatorio, porque la historia enlaza personajes por `characterId`:

1. `POST /api/characters` con cada `char-*.json` (10 peticiones). La API asigna sus propios `id`.
2. Sustituir en `historia.json` los placeholders `char-iker`, `char-nadia`, `char-cloe`, `char-tomas`,
   `char-bruno`, `char-vera`, `char-rosa`, `char-damian`, `char-ruben`, `char-marisa` por los `id`
   reales devueltos.
3. `POST /api/stories` con `historia.json`.

Alternativa desde la UI: pegar los campos en el editor de historia y en las fichas de personaje.

---

## 7. Validación

`qa-tmp/validate-story-pack.ts` (reutilizable: recibe el directorio del pack como argumento) parsea
los 11 JSON con `createStorySchema` y `createCharacterSchema` **reales del servidor** y comprueba
además: enlaces `characterId` ↔ fichas en ambos sentidos, coincidencia exacta del 5º campo de cada
evento con un `name` de ubicación, ausencia de `|` y corchetes en campos de eventos y ubicaciones,
bidireccionalidad de salidas, `exampleDialogue` de exactamente 3 pares, relaciones apuntando a fichas existentes y
`stateVariables` con valores cortos.

Resultado observado: **`VALIDACION: TODO CORRECTO`, exit_code 0** — 10 personajes OK (3 muestras de voz
cada uno, 4-5 relaciones cada uno), historia OK, 13 eventos (9 con trigger / 4 sin trigger), 10
ubicaciones, **24 salidas bidireccionales**, `calendar: null`.

Comprobación adicional por grep: **cero coincidencias** de marcadores técnicos
(`[EVENTO:`, `[UBICACION:`, `[AFINIDAD:`, `[HILO_…`, `[TIEMPO:`, `[CLIMA:`, `[ESCENA:`, `[TIRADA:`,
`[PERSONAJE:`, `[PNJ:`, `[MEMORIA:`) dentro del contenido de las fichas.

**Límites de la comprobación:** validación estática de esquemas y coherencia interna. No se ejecutó la
API ni la aplicación, y no se ha probado el comportamiento narrativo contra un LLM real.
