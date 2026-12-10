# Revisión del sistema rpgSpeak — contrato de contexto para agentes creadores

> Documento de referencia técnica. Elaborado por el Revisor del sistema tras inspección estática
> del repositorio (sin ejecutar la aplicación). Fuentes: `README.md`, `AGENTS.md`, `package.json`,
> `server/src/modules/stories/story.schema.ts`, `server/src/modules/characters/character.schema.ts`,
> `server/src/modules/stories/story.routes.ts`, `server/src/modules/settings/settings.service.ts`,
> `server/src/modules/settings/conversation-prompts.ts`, `server/src/core/conversation/context-builder.ts`,
> `server/src/core/conversation/engine.ts`, `server/src/db/migrations.ts`, `shared/types/index.ts`.

---

## 1. Qué es rpgSpeak

Aplicación local de rol narrativo con LLM: monorepo npm workspaces (`server`, `client`, `shared`).

| Pieza | Stack | Rol |
|---|---|---|
| `server/` | Fastify 4 + better-sqlite3 + Drizzle + Zod, TypeScript ESM | API REST/SSE, motor de conversación, ensamblado de contexto |
| `client/` | React + Vite + Zustand | UI de chat, fichas de personaje, editor de historias |
| `shared/` | TypeScript | Tipos de dominio (`shared/types/index.ts`) compartidos por ambos lados |

Scripts raíz (`package.json`): `npm run dev` (server+client en paralelo), `build`, `lint`, `format`.
En `server/`: `dev` (tsx watch), `test` (`tsx --test tests/*.test.ts`), `db:migrate`, `dump:prompts`.

Dominios del servidor (`server/src/modules/`): `characters`, `stories`, `conversations`, `messages`,
`memories`, `threads`, `summaries`, `context`, `notes`, `settings`, `providers`, `users`, `auth`,
`backup`, `tts`, `generate`, `chat-transfer`. Núcleo: `server/src/core/` (`conversation/`, `llm/`,
`image/`, `memory/`, `world/`, `context/`).

---

## 2. Cómo funciona un turno de juego

Flujo real (verificado leyendo `engine.ts` + `context-builder.ts`):

1. El cliente envía el mensaje del jugador por SSE a `/api/conversations/...`.
2. `engine.ts` resuelve personaje(s) activos, historia(s) vinculadas, ajustes y modo (narrador vs personaje individual).
3. `buildContext()` (`context-builder.ts:868`) ensambla el prompt en un **orden deliberado y crítico**:

   **Prefijo estático (cacheable, KV/prefix-cache):**
   1. `globalSystemPrompt` (principios narrativos, `conversation-prompts.ts:5`)
   2. Identidad del jugador / identidades y fronteras de conocimiento (`context-builder.ts:116-127`)
   3. **Bloque de historia** (`buildStoryBlock`, l.1968): `globalContext` → `worldLore` → `narrativeRules` → `behaviorRestrictions` → eventos **sin** trigger (top 5 por importancia) → **todas** las ubicaciones (`buildLocationsSection`, l.2027) → `stateVariables`
   4. **Bloque de personaje** (`buildCharacterBlock`, l.1893): `systemPrompt` → `description` → `personality` → `lore` → `relations` → muestras de voz (`exampleDialogue`, solo las **3 primeras**) → `rpgStats`
   5. Formato de respuesta / gestos / aventura

   **Footer dinámico (inyectado tarde, cerca del punto de generación):**
   `TRAMA PENDIENTE` (eventos **con** trigger aún no ocurridos, l.2067) → eventos ya ocurridos (l.2130) →
   coherencia de escena/ubicación actual → afinidad y consentimiento → hilos abiertos (máx. 6, l.598) →
   memorias por relevancia → variedad → resumen/historial vivo → ancla de presente → último mensaje del jugador.

4. La respuesta se post-procesa: se extraen y **borran** los marcadores técnicos antes de persistir.

**Consecuencia práctica para quien crea contenido:** todo lo que escribas en la ficha de historia o de
personaje entra literalmente en el prompt, en ese orden y con ese peso. Los bloques estáticos se cachean
en cada turno: si cambias una coma, se reprocesa todo el prefijo. El contenido debe ser **estable y determinista**.

---

## 3. Presupuesto de contexto (restricción dura)

- Ventana efectiva: `maxCtxTokens = max(character.contextLength, settings.defaultContextLength)`; el valor
  global (por defecto **32768**) es **suelo autoritativo**: la ficha nunca lo reduce (`engine.ts:993-994`).
- Historial por defecto: `contextStrategy: "rolling"`, `maxContextMessages: 40`, `autoSummarizeThreshold: 30`,
  `summaryBlockSize: 40` mensajes por bloque (`settings.service.ts`, `migrations.ts:340-342`).
- Los bloques de historia/personaje compiten con el historial por esos tokens. **Lore excesivo = menos
  memoria de partida.**

---

## 4. Ficha de HISTORIA — campos y límites

`server/src/modules/stories/story.schema.ts` (`createStorySchema`, validación Zod en `POST /api/stories`):

| Campo | Límite | Uso real en el prompt |
|---|---|---|
| `name` | **obligatorio**, 1–100 | Cabecera `# Contexto de la historia: <name>` |
| `description` | ≤2000 | Solo ficha/UI y asistentes de generación (no entra al prompt de juego) |
| `globalContext` | ≤**8000** | Situación de partida, conflicto, lo que está en juego. Va primero |
| `worldLore` | ≤**8000** | Sección `## Mundo y lore` |
| `narrativeRules` | ≤**4000** | Sección `## Reglas narrativas` (aquí se inyecta también el ritmo 1–5) |
| `behaviorRestrictions` | array de strings | Sección `## Restricciones` (lista con `-`) |
| `persistentEvents` | ver §6 | Sin trigger → `## Eventos clave` (top 5); con trigger → footer de trama pendiente |
| `locations` | ver §6 | `## Ubicaciones conocidas` — **todas**, detalle completo |
| `stateVariables` | `Record<string, string\|number\|boolean>` | `## Estado actual` (claves legibles, no ids) |
| `isActive` | bool | Historia enlazada/disponible |
| `adventureMode` | bool | Activa ficha RPG, tiradas, inventario |
| `openWorld` | bool | **false = mapa cerrado**: el narrador NO inventa lugares/objetos/salidas. true = puede crearlos y debe registrarlos con `[UBICACION:…]` (`context-builder.ts:2041-2048`) |
| `deathMode` | bool | Muerte + rebobinado (máx. 20 mensajes) |
| `calendar` | objeto o `null` | `null` = gregoriano real. Si se define: `months` ≥1, `daysPerMonth` 1–400, `weekdays` ≥1, `moonCycleDays` 1–400 (default 28), `startYear/Month/Day/MinuteOfDay(0-1439)/WeekdayIndex/MoonDay` |
| `characters` | `[{characterId, role, notes}]` | Vínculo personaje↔historia; `role` y `notes` describen la función en la trama |

`updateStorySchema` = `createStorySchema.partial()`.

---

## 5. Ficha de PERSONAJE — campos y límites

`server/src/modules/characters/character.schema.ts` (`POST /api/characters`, `/import`):

| Campo | Límite | Uso real |
|---|---|---|
| `name` | **obligatorio**, 1–100 | Cabecera `# Personaje: <name>`; también es la **clave** para `[AFINIDAD:Nombre:±N]` y para el prefijo `**Nombre:**` del diálogo |
| `description` | ≤2000 | `## Descripción` (aspecto físico visible) |
| `personality` | ≤**4000** | `## Personalidad` (carácter, motivaciones, forma de hablar) |
| `systemPrompt` | ≤**8000** | Va **primero** en la ficha; voz, persona gramatical, límites, "nunca rompas el personaje" |
| `lore` | ≤**8000** | `## Trasfondo e historia` |
| `exampleDialogue` | `[{user, assistant}]` | **Solo las 3 primeras** se inyectan como `## Muestras de voz`. Son el ancla de registro y ritmo |
| `tags` | ≤20 etiquetas, ≤50 chars c/u | Búsqueda/organización |
| `temperature` | 0–2, default 0.8 | Muestreo |
| `contextLength` | 512–131072, default 4096 | Solo puede **ampliar** la ventana global |
| `memoryEnabled` / `memoryType` / `memoryWindow` | — / `rolling\|summary\|none` / 1–200 (default 20) | Memoria por personaje |
| `llmParams` | `topP` 0–1, `topK` ≥0, `repetitionPenalty` 0.01–2, `frequency/presencePenalty` −2–2, `maxTokens` >0, `stopSequences`, `seed` | `.passthrough()` |
| `relations` | `[{characterId, relationshipType, description}]` | `## Relaciones` — **requiere ids reales** de otros personajes |
| `rpgStats` | `class?`, `level` 1–20, `hp?`, `maxHp?`, `stats: Record<string,number>`, `abilities[]`, `inventory[]`, `notes` | `## Ficha RPG` (solo si hay algún dato) |
| `avatar`, `imageDescription`, `gallery` | — | Imágenes/ComfyUI |

---

## 6. Formato de eventos y ubicaciones (etiquetas)

Los asistentes del servidor generan y **parsean con regex estrictas** (`story.routes.ts:16-50`).
Si el formato no casa, el elemento **se descarta en silencio**.

**Eventos** (`[EVENTO:...]`, 5 campos, separados por `|`, sin `|` ni `]` dentro):
```
[EVENTO:título|disparador|descripción|importancia 1-10|ubicación]
```
- `importancia` se recorta a 1–10.
- El 5º campo es **obligatorio en la práctica** y debe coincidir con el **nombre exacto** de una ubicación
  definida (`eventLocationFormatAppendix`, l.56-70). Reparte eventos entre distintas ubicaciones.
- Con `trigger` vacío → hecho de mundo permanente (aparece en `## Eventos clave`, top 5 por importancia).
- Con `trigger` no vacío → **destino narrativo pendiente**: el sistema elige uno como
  `▶ DESTINO INMEDIATO` y pide ganchos cada 2-3 respuestas. Pasa a "ocurrido" solo si el modelo emite
  `[EVENTO_OCURRIDO:título exacto]`.

**Ubicaciones** (`[UBICACION:...]`, 5 campos; se aceptan `UBICACION` y `UBICACIÓN`):
```
[UBICACION:nombre|descripción|contenido|salidas|atmósfera]
```
- **Regla crítica de bidireccionalidad**: si "Sala del trono" tiene `puerta norte → antesala`, la
  "Antesala" debe tener `puerta sur → sala del trono` (`settings.service.ts:268`). Romperla produce
  incoherencia espacial que el narrador no puede resolver.

**Plantilla del asistente de historias** (`storyAssistantPrompt`, `settings.service.ts:275-323`) — el
formato que el sistema espera si se usa `POST /api/stories/assistant`:
```
===HISTORIA===
NOMBRE: ...
DESCRIPCION: ...
CONTEXTO: ...
LORE: ...
REGLAS: ...
===FIN HISTORIA===

===PERSONAJE===
NOMBRE: ...
ROL: ...
DESCRIPCION: ...
PERSONALIDAD: ...
LORE: ...
TAGS: 3-5 etiquetas, comas
===FIN PERSONAJE===

[EVENTO:título|disparador|qué ocurre|1-10|ubicación]
[UBICACION:nombre|descripción|contenido|salidas|atmósfera]
```
El parseo de bloques es por etiquetas `LABEL: valor` (`extractBlockFields`, l.93-105); los valores
multilínea se conservan hasta la siguiente etiqueta. `TAGS` se recorta a 8.

---

## 7. Marcadores técnicos que el motor reconoce

Emitidos por el modelo al final de la respuesta, en línea propia; el servidor los extrae y borra
(`engine.ts:1266-1533`, `client/src/utils/technicalTags.ts`):

| Marcador | Efecto |
|---|---|
| `[UBICACION:nombre]` / `[LOCATION:…]` | Actualiza la ubicación actual de la escena |
| `[AFINIDAD:Nombre:±N]` | Ajuste de afinidad (nombre exacto del personaje) |
| `[EVENTO_OCURRIDO:título exacto]` | Marca un evento de guión como disparado |
| `[HILO_ABIERTO:título\|nota\|N]` / `[HILO_CERRADO:título]` | Hilos narrativos (máx. 6 inyectados) |
| `[TIEMPO:…]`, `[CLIMA:…]`, `[ESCENA:hora\|lugar]` | Cabecera ambiental / world state |
| `[TIRADA:…]` | Solicita tirada (modo aventura / dados) |
| `[MUERTE_JUGADOR:N:causa]`, `[MUERTE_SUPERADA]` | Modo muerte |
| `[PERSONAJE:nombre\|...\|...]`, `[PNJ:nombre\|...]`, `[MEMORIA:tipo\|texto\|N\|...]` | Estado de escena y memorias |

**No deben mencionarse en la prosa ni aparecer en el contenido de las fichas.**

---

## 8. Voz y formato que el sistema ya impone (no lo repitas en las fichas)

Los prompts de serie (`conversation-prompts.ts`) ya cubren: narración en tercera persona entre
`*asteriscos*`; diálogo hablado con prefijo `**Nombre:**`; en modo personaje individual **solo diálogo**,
sin gestos ni narración; paréntesis reservados a OOC; fronteras de conocimiento entre personajes;
afinidad 1–100 con tramos; coherencia de voz ("la voz es tu firma"); prohibición de confirmar recuerdos
o capacidades inventados; exclusividad afectiva como expectativa social por defecto.

**Regla de oro:** la ficha aporta **contenido del mundo y del personaje**, no instrucciones de formato
globales. Replicar reglas del sistema en `narrativeRules` o `systemPrompt` gasta tokens y puede entrar
en contradicción con las directivas del footer.

---

## 9. Recomendaciones para los agentes creadores de historias

1. **Respeta los topes Zod** (8000/8000/4000 en historia; 4000/8000/8000 en personaje). Un campo que los
   supera produce `ValidationError` y el `POST` falla. Deja margen: apunta a ~60-70 % del máximo.
2. **Nombres exactos y consistentes**: el 5º campo de cada evento debe coincidir literalmente con el
   `name` de una ubicación; `[AFINIDAD:...]` y el prefijo de diálogo dependen del `name` del personaje.
   Evita tildes/mayúsculas inconsistentes entre fichas.
3. **Mapa cerrado por defecto** (`openWorld: false`) si la historia es de recorrido guiado: define 6–10
   ubicaciones con salidas bidireccionales. Usa `openWorld: true` solo si el diseño exige exploración libre.
4. **Eventos**: mezcla con trigger (destinos, 4–8) y sin trigger (verdades de mundo, 2–4). Cada trigger
   debe ser evaluable en ficción ("si el jugador entra en la cripta…"), no vago ("más adelante").
   Reparte eventos entre ubicaciones distintas.
5. **`stateVariables` como reloj de la partida**: usa claves legibles en español
   (`"Alianza humana": "Negociando"`), valores cortos y mutables. No metas ahí narrativa larga.
6. **`behaviorRestrictions`**: 3–6 frases imperativas de mundo ("los vampiros no entran en lugares
   sagrados sin invitación"), no preferencias de estilo.
7. **`exampleDialogue`: 3 pares como máximo efectivo.** Escríbelos como muestras de voz reales
   (registro, muletillas, ritmo), no como resumen de trama. Es lo que impide que todos suenen igual.
8. **`systemPrompt` del personaje en segunda persona** ("Eres X…"), indicando persona gramatical,
   tono, límites y qué nunca hace. `personality` describe; `systemPrompt` ordena.
9. **`relations`** solo con ids de personajes que existan en el mismo lote; si no, describe el vínculo en
   `lore` y en `story.characters[].notes`.
10. **`calendar`**: define uno solo si la historia necesita fechas ficticias (meses, semana, estaciones,
    luna coherentes: `seasons` con la misma longitud que `months`). Si no, `null` (gregoriano).
11. **Ritmo**: si usas el asistente, el ritmo 1–5 se añade a `narrativeRules` automáticamente; no lo
    dupliques.
12. **Economía de tokens**: prefiere listas y frases nominales antes que prosa densa en `worldLore`.
    Todo lo que escribas se paga en cada turno.
13. **Contenido**: `allowNsfw` está en `false` por defecto; el seed de serie usa romance oscuro no explícito.
    Mantén las fichas dentro de ese límite salvo indicación contraria del usuario.

---

## 10. Ejemplo mínimo válido (payload API)

```jsonc
// POST /api/stories
{
  "name": "Cenizas de Aurora",
  "description": "…",
  "globalContext": "…(≤8000)",
  "narrativeRules": "Tono: …\nRitmo: …",
  "worldLore": "…",
  "behaviorRestrictions": ["La magia tiene coste de memoria"],
  "persistentEvents": [
    { "id": "evt-1", "title": "La campana rota", "trigger": "El jugador cruza el puente al anochecer",
      "description": "La campana suena sola y despierta a los Vigilantes.",
      "location": "Puente de Aurora", "timestamp": "2026-01-01T00:00:00Z", "importance": 8 },
    { "id": "evt-2", "title": "Aurora ardió hace 12 años", "trigger": "",
      "description": "Verdad de mundo: la ciudad fue incendiada.",
      "location": "", "timestamp": "2026-01-01T00:00:00Z", "importance": 5 }
  ],
  "locations": [
    { "id": "loc-1", "name": "Puente de Aurora", "description": "…", "contents": "…",
      "exits": "extremo sur → plaza del mercado", "atmosphere": "niebla, hierro oxidado" },
    { "id": "loc-2", "name": "Plaza del mercado", "description": "…", "contents": "…",
      "exits": "extremo norte → puente de Aurora", "atmosphere": "…" }
  ],
  "stateVariables": { "Fase": "Preludio", "Vigilantes alerta": "baja" },
  "isActive": true, "adventureMode": false, "openWorld": false, "deathMode": false,
  "calendar": null,
  "characters": [{ "characterId": "char-…", "role": "Aliado reacio", "notes": "…" }]
}
```

```jsonc
// POST /api/characters
{
  "name": "Nerea Valls",
  "description": "…físico visible…",
  "personality": "…carácter, motivaciones, forma de hablar…",
  "systemPrompt": "Eres Nerea Valls… Respondes en primera persona… Nunca…",
  "lore": "…trasfondo…",
  "exampleDialogue": [{ "user": "…", "assistant": "…" }],
  "tags": ["herrera", "desconfiada"],
  "temperature": 0.8, "memoryEnabled": true, "memoryType": "rolling", "memoryWindow": 20,
  "relations": [], "rpgStats": {}
}
```

---

## 11. Comprobaciones realizadas y límites

- **Verificado por lectura estática**: esquemas Zod y sus topes; regex de parseo de `[EVENTO]`/`[UBICACION]`;
  orden de ensamblado del contexto y funciones de cada bloque; suelo de `defaultContextLength` (32768);
  prompts de serie de historia/personaje/narrador; seed de datos (`migrations.ts:366-465`) como ejemplo
  de ficha bien formada; marcadores técnicos soportados en `engine.ts`.
- **No verificado**: no se ejecutó la aplicación ni la API, no se lanzaron pruebas (`npm test`), no se
  validó contra un LLM real. Los topes y formatos son los del código actual del repositorio.
- **Incertidumbre**: los valores de `settings` en la BD del usuario pueden diferir de los defaults
  (p. ej. `defaultContextLength`), lo que cambia el presupuesto real de contexto.
