# El Pabellón de las Hierbas

Historia para rpgSpeak: manga medieval del Este al estilo de *La boticaria de la corte violeta*
(*Kusuriya no Hitorigoto*). Corte palaciega, boticaria experta, casos resueltos por observación,
plantas y venenos. Sin magia.

**Fichas listas para importar:** `historia.json` (payload de `POST /api/stories`) y
`char-*.json` (payloads de `POST /api/characters`). Validadas contra los esquemas Zod del servidor
(ver § Validación).

---

## 1. Premisa

En la Ciudad Palacio de **Koran**, el harén del Emperador Korei tiene un pabellón destartalado al
final del Corredor de las Linternas donde se cura lo que el Buró Médico no sabe nombrar: olores,
pieles, insomnios, náuseas, «males sin nombre». Su única boticaria es **Kaede**, veintitrés años,
desterrada allí por haber tenido razón en voz alta.

El jugador encarna a Kaede. Cada pocos días alguien enferma de un modo que no encaja, y la única
herramienta es mirar mejor que los demás: el poso de un frasco, el olor de una manga, una marca de
pulgar en una tapa, un insecto en el forro de un abrigo.

**La tensión no es el veneno: es el precio de nombrarlo.** Un médico que se equivoca con una
consorte pierde rango, libertad o vida. Kaede ha convertido su regla de supervivencia en método:
*que la paciente sane sin que nadie sepa quién la curó.*

**Gancho de apertura (día 14 de Cosecha, año 412, amanecer):** la Primera Consorte **Lin Hua**, que
lleva once años sin una sola cédula de enfermedad, amanece sin voz, con la lengua azul y un poso
rojo en el fondo de su frasco de tinta. El Buró habla de «flux de humor» y receta purgas. Una lengua
azul no es un humor desordenado: es un metal.

---

## 2. Arco narrativo

Tres arcos encadenados; cada caso cerrado siembra la semilla del siguiente.

### Arco 1 — La tinta de la Consorte (caso de apertura)
- **Síntomas:** voz perdida, lengua azul, temblor en la mano derecha, sabor metálico en la segunda vigilia.
- **Lo que parece:** flux de humor. **Lo que es:** polvo de piedra roja (cinabrio) añadido a la tinta roja de gala.
- **Pruebas:** el frasco cerrado con dos clics (la Consorte cierra con uno), una marca de pulgar ajena en la tapa, el pincel que huele a metal caliente, el temblor localizado en la mano que sostiene el pincel.
- **Cierre:** Lin Hua sobrevive y firma la primera autorización de registro del Pabellón. Nace su patronazgo… y la sospecha del ministro **Takamura**, que ve en el caso una oportunidad de «reorganizar» la medicina del ala.
- **Siembra:** el guante de hombre con incienso caro del biombo y la pregunta de quién entinta la mano de la Consorte.

### Arco 2 — El abanico y la polilla (dos casos, un mismo invierno)
- **El abanico que huele a almendras:** la Segunda Consorte tose y se desmaya; Sogen la purga durante veinte días. El veneno (hueso de ciruela macerado) está impregnado en el abanico y actúa por el aire del jardín, no por el estómago. Primer error médico documentado y firmado.
- **La polilla de cuatro alas:** una oleada de «resfriados» en el ala no es veneno: es un nido de insectos en el forro de los abrigos de invierno. Fumio aporta la prueba entomológica y data la temporada. Alguien dejó criar la plaga a propósito para arruinar una campaña de invierno.
- **Consecuencia:** el expediente del Pabellón empieza a incomodar al Buró. Takamura exige el informe del caso de la tinta.

### Arco 3 — El expediente que no se quemó (purga médica de hace once años)
- **El detonador:** Kaede pide en el Archivo un expediente del año del Dragón de Agua. Jing Li conserva una copia a medias: la misma lengua azul, el mismo veneno, un nombre de médico tachado con tinta gorda.
- **La degustación de perfumes:** Kaya, Tercera Consorte, ofrece a Kaede una mezcla («Grulla de Otoño») idéntica a la que impregnaba la ropa de la consorte muerta hace once años. Es una invitación y una amenaza.
- **El motín de las doncellas:** tras un segundo envenenamiento, cien doncellas dejan los cubos y exigen que el Pabellón nombre el veneno en público. El pánico convierte un caso privado en asunto de Estado.
- **El ministro pide la cabeza de la boticaria:** Takamura acusa a Kaede de envenenar para luego curar y justificar así el Pabellón. Jing Li debe elegir entre su sello y su conciencia.
- **Clímax — El duelo de Sogen:** juicio del doctor Sogen en la Sala de Copias. Su defensa es la frase de toda una carrera: «yo no enveneno, me equivoco». Kaede declara y firma con su propio cuello la distinción entre error médico y asesinato. El expediente de hace once años se abre o se quema por segunda vez, según lo que el jugador haya guardado.

**Finales posibles (sin magia, todos políticos):** el Pabellón se consolida con huerto nuevo y
registro propio; el Pabellón se absorbe y Kaede sigue curando dentro del Buró con las manos atadas;
Kaede cae y Aoi hereda el método; o el caso de hace once años se cierra con un acuerdo sucio y
vivo.

---

## 3. Mundo

- **Dinastía Seiryu, año 412 de la Era de la Grulla.** Ciudad Palacio de Koran: murallas, callejones de grava, pabellones de madera lacada, canal de agua viva. El Emperador gobierna por edicto sellado; el poder lo reparten el Gran Secretario y el Consejo de Ritos.
- **El Ala Interior:** Emperatriz → Primera → Segunda → Tercera Consorte → Consortes Menores → Doncellas de Flores → Doncellas de Agua. El rango va bordado en el cuello. Nadie sale del recinto; todo entra y sale por el Corredor de las Linternas y se registra.
- **Dos medicinas que se desprecian:** el **Buró Médico** (doce médicos, tres humores, purgas y sangrías, diagnóstico por canon) y el **Pabellón de las Hierbas** (una boticaria, un herborista, una aprendiz y un eunuco administrador). La historia entera vive en esa grieta.
- **Sistema de resolución (sin magia):** un veneno se reconoce por su **constelación**: orden de síntomas, color de lengua y uñas, olor del aliento y de la ropa, hora del día que empeora y objeto que está cerca. Regla de oro: *la dosis hace el veneno* — la misma hoja es té, remedio o sentencia.
- **Botica del palacio:** azohel (cardiaco lento), raíz de boca negra (paraliza la lengua), ceniza de belladona (pupila abierta, delirio dulce), hueso de ciruela (aliento a almendra), polvo de piedra roja (lengua azul, se esconde en tinta y cosméticos), cántaro de los pantanos (vesigas), espuela de lobo (rigidez de mandíbula), polilla de cuatro alas (plaga textil que simula resfriados).
- **Costumbre como pista:** el perfume es lenguaje y cada consorte firma una mezcla propia; las doncellas saben más que los médicos porque recogen lo que la gente tira; la noche se divide en cinco vigilias.
- **Calendario ficticio** (Calendario de la Grulla): 8 meses de 29-30 días, semana de 7, luna de 29. Arranca en Cosecha, día 14 del año 412.

---

## 4. Personajes

| Nombre | Función | Ficha |
|---|---|---|
| **Kaede** | Protagonista (la encarna el jugador). Boticaria, 23 años, observadora, ironía seca | `char-kaede.json` |
| **Aoi** | Aprendiz, 16 años. Memoria de cifras, impaciencia peligrosa | `char-aoi.json` |
| **Jing Li** | Eunuco administrador. Su arma es el formulario; esconde el expediente prohibido | `char-jing-li.json` |
| **Sae** | Doncella de la Primera Consorte. Ojos y oídos del ala; roba pruebas | `char-sae.json` |
| **Rui Sendou** | Capitana de la guardia. Puede actuar solo si alguien nombra el veneno | `char-rui-sendou.json` |
| **Lin Hua** | Primera Consorte, paciente de la apertura y futura patrona del Pabellón | `char-lin-hua.json` |
| **Fumio** | Herborista y cazador de bichos. Pista entomológica y alivio cómico | `char-fumio.json` |
| **Takamura** | Antagonista político. Ministro de Ritos: no envenena, firma | `char-takamura.json` |
| **Kaya** | Antagonista ambigua. Tercera Consorte: envenena y protege a la vez | `char-kaya.json` |
| **Sogen** | Antagonista profesional. Jefe del Buró: «yo no enveneno, me equivoco» | `char-sogen.json` |

Cada ficha trae `description`, `personality`, `systemPrompt` (segunda persona, qué sabe y qué no),
`lore`, **exactamente 3** `exampleDialogue` (el máximo que se inyecta), `tags`, `relations` y
`rpgStats`.

---

## 5. Convenciones del sistema respetadas (según `docs/revision-sistema.md`)

- **Topes Zod con margen:** historia en 1961/8000 (`globalContext`), 3461/8000 (`worldLore`),
  1902/4000 (`narrativeRules`), 292/2000 (`description`). Personajes entre ~300 y ~1700 caracteres
  por campo, muy por debajo de 4000/8000.
- **Nombres exactos y sin tildes inconsistentes:** los `name` de personaje son cortos y limpios
  (`Kaede`, `Jing Li`, `Lin Hua`) para `[AFINIDAD:…]` y el prefijo de diálogo.
- **Mapa cerrado (`openWorld: false`):** 10 ubicaciones, **18 salidas comprobadas como bidireccionales**.
- **Eventos:** 12 en total — 3 sin `trigger` (verdades de mundo, importancia 5-7) y 9 con `trigger`
  evaluable en ficción («si abren el frasco de tinta…»). El 5º campo de cada evento coincide
  literalmente con un `name` de ubicación; los eventos se reparten entre 7 ubicaciones distintas.
- **Sin `|` ni `]` dentro de los campos** de eventos/ubicaciones (no se descartan en el parseo).
- **`stateVariables` como reloj:** claves legibles en español y valores cortos y mutables.
- **`behaviorRestrictions`:** 6 frases imperativas de mundo, no de estilo.
- **`calendar` definido** porque la historia necesita fechas y estación coherentes (`seasons` con la
  misma longitud que `months`).
- **No se replican reglas de formato del sistema** en `narrativeRules` ni en `systemPrompt`: solo
  contenido de mundo y de personaje. No aparecen marcadores técnicos en el contenido de las fichas.
- **Contenido:** `allowNsfw` no se activa; romance contenido, violencia médica y política fuera de escena.

---

## 6. Importación

Orden obligatorio, porque la historia enlaza personajes por `characterId`:

1. `POST /api/characters` con cada `char-*.json` (10 peticiones). La API asigna sus propios `id`.
2. Sustituir en `historia.json` los placeholders `char-kaede`, `char-aoi`, `char-jing-li`,
   `char-sae`, `char-rui-sendou`, `char-lin-hua`, `char-fumio`, `char-takamura`, `char-kaya`,
   `char-sogen` por los `id` reales devueltos.
3. `POST /api/stories` con `historia.json`.

Alternativa desde la UI: pegar los campos en el editor de historia y en las fichas de personaje.

---

## 7. Validación

`qa-tmp/validate-pack.ts` parsea los 11 JSON con `createStorySchema` y `createCharacterSchema`
reales del servidor y comprueba además: enlaces `characterId` ↔ fichas, coincidencia exacta del 5º
campo de cada evento con un `name` de ubicación, bidireccionalidad de las 18 salidas, coherencia del
calendario y ausencia de `|` en campos de eventos.

Resultado observado: **`VALIDACION: TODO CORRECTO`, exit_code 0** — 10 personajes OK (3 muestras de
voz cada uno), historia OK, 12 eventos, 10 ubicaciones, 18 salidas bidireccionales, calendario de
8 meses / 238 días / luna 29.

**Límites de la comprobación:** validación estática de esquemas y coherencia interna. No se ejecutó
la API ni la aplicación, y no se ha probado el comportamiento narrativo contra un LLM real.
