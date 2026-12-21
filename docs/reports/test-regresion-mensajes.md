# Regresión de regresión — persistencia de `affinityUpdates` y hallazgos no bloqueantes

Fecha: 21/12/2026 ~22:45 (local). Entorno: servidor de producción en `:3000` (PID 15296, `node dist/index.js`, arrancado 22:38:35 — **posterior al build con el fix**, `dist/core/conversation/engine.js:1394` contiene `...(affinityUpdates.length ? { affinityUpdates } : {})`). No fue necesario reiniciar el servidor ni modificar código.

Conversación: «Chat with Meira» `558a7b01-5957-4597-8111-0968ce4c5c8f`, Meira `02ef72e2-0456-470a-bb19-6d61137d95d6`, afinidad inicial 57 (la dejaron tarjetas anteriores).

**VEREDICTO GENERAL: el fix NO introdujo regresiones.** Los 5 puntos verificados; los 3 hallazgos no bloqueantes se confirman como tales (siguen ahí, sin empeorar). Dos notas menores nuevas (§6).

---

## 1. Flujo de mensajes normal + persistencia tras recarga — CUMPLE

Turno enviado por UI (browser_session sobre `http://127.0.0.1:3000`, login admin):

- Mensaje del jugador: «Le paso la jarra con las dos manos… hoy he pensado en ti dos veces sin querer…» → respuesta de Meira renderizada correctamente (2.3 s de generación).
- **Barra de afinidad «+1» visible en el turno** (chip bajo el mensaje assistant, junto a «Generar audio»).
- DB tras el turno (`GET /api/messages?conversationId=…`): mensaje assistant `c7994712-…` con `metadata.affinityUpdates = [{ previousAffinity: 57, newAffinity: 58 }]`. La conversación pasa de 82 → 84 mensajes.
- **RECARGA de página + reapertura de la conversación → la barra «+1 (58/100) SIGUE ahí** (texto de la página tras reload: `▲ Meira +1 (58/100)`). Esto es exactamente lo que arregló el fix: antes, tras recargar, la barra desaparecía porque `MessageItem.tsx:536` la pinta desde `message.metadata.affinityUpdates`.
- La barra también sigue al hacer `/sync` (§2) y el valor de la cabecera del panel («Meira 58») coincide.

## 2. Ruta POST /api/generate/sync — CUMPLE, sin pérdida de affinityUpdates

Turno por API (`POST /api/generate/sync`, 200 en 3.0 s):

- Payload `data.affinityUpdates = [{ previousAffinity: 58, newAffinity: 60 }]`.
- Mensaje persistido `dd0dff9c-…`: `metadata.affinityUpdates` idéntico al payload; `data.content === contenido persistido` (byte a byte).
- Encadenamiento correcto de `previousAffinity`: 57→58 (stream, §1) y 58→60 (sync). DB final (`better-sqlite3` readonly): `conversation_characters.affinity = 60` para Meira; 86 mensajes en la conversación.
- Nota de alcance: no existe una ruta `/sync` de *mensajes*; el «sincronizar» del cliente es `GET /api/messages?conversationId=…` (react-query en `ChatWindow.tsx:176`), y esa ruta devuelve la metadata completa — los `affinityUpdates` sobreviven al ir y volver por DB (§1, recarga). `buildSyncPayload` (`generate.routes.ts:235`) usa `done.affinityUpdates ?? []` y funciona.

## 3. Doble marca `**Meira:**` — CONFIRMADO, sigue sin bloquear

- **Sí sigue apareciendo en contenido persistido**: los últimos 8 assistant de la conversación incluyen 19 con prefijo literal `**Meira:**` (p. ej. `18849164-…`, y el nuevo turno §1 `c7994712-…` que empieza `**Meira:** *Meira coge la jarra…`).
- **No contamina con duplicación en los prompts**: en el `metadata.promptMessages` del último turno, de 45 mensajes assistant del historial, **ninguno** contiene `**Meira:**` dos veces (comprobado con regex global). `context-builder.ts:1269` (`startsWith`) evita duplicar la marca: el formateador la omite cuando el contenido ya la trae. Impacto real = ruido de marca en el historial, no duplicación.
- En la UI el render de markdown muestra «Meira:» como nombre del mensaje + el literal en el cuerpo (doble marca visible pero cosmética).
- Mismo veredicto que `verificacion-meira.md` hallazgo 2 y `review-sesion-meira.md` H7: no regresión, merece issue propia.

## 4. Error de consola de la home (TypeError reading 'map') — NO REPRODUCIDO en esta sesión (no empeorado)

- Cargada la home y navegada a la conversación y de vuelta a Chats, con hooks de `window.onerror` + `console.error` instalados **antes** de la interacción: **0 errores** en consola (también `browser_session.console` vacío en cada punto).
- `server.run.log` (1.1 MB) no contiene ninguna ocurrencia de `TypeError`.
- Conclusión: el error preexistente (hallazgo 4 de `verificacion-meira.md`, `TypeError … reading 'map'` en `Xi` del bundle al montar la home) **no apareció en este arranque**; no empeoró. Hipótesis no confirmada: dependía del bundle anterior (`index-*.js` viejo) o de un estado concreto de la DB al montar. Queda para la tarjeta de triage que ya se propuso; aquí solo consta que no es regresión del fix.

## 5. Batería estática — CUMPLE

| Comando | Resultado |
|---|---|
| `npm run test -w server` (raíz) | **exit 0 — 51/51 pass**, incluido «the persisted assistant message keeps affinityUpdates in its metadata» (test directo del fix) y «/sync resolves with the clean content and the turn side effects» |
| `npm run build` | **exit 0** (shared → server tsc → client vite, 1636 módulos). stderr con ruido no bloqueante: `fatal: invalid object name '%H'` (script de versión ejecutado bajo cmd), aviso de chunk >500 kB y browserslist anticuado — todos preexistentes/cosméticos |
| `npm run lint` | **exit 1 — 47 problemas (11 errores, 36 warnings), solo en workspace server** → coincide con la línea base de 47. El eslint del server falla y corta la cadena antes del lint del client (comportamiento preexistente). **Cero problemas nuevos**: `engine.ts` no aparece en la salida |

## 6. Notas menores nuevas (no bloqueantes, informativas)

1. **`/sync` no ejecuta el enriquecimiento de fondo** (`generate.routes.ts:336-358` no pasa `onEnrichStep`/`onEnrichDone`): no es regresión del fix (preexistente) pero conviene saberlo si /sync se usa como vía principal.
2. **Encadenamiento de `previousAffinity` verificado sin huecos**: 57→58 (stream, §1) y 58→60 (sync, §2); los valores de UI, payload y DB coinciden en todo momento. Sin acción.

## Datos dejados por esta verificación

- «Chat with Meira»: 84 → **86 mensajes** (+1 par user/assistant por turno de UI, +1 par por /sync). Meira afinidad **57 → 60** (todos los deltas justificados por etiqueta del modelo).
- No se modificó ningún fichero de código. Único cambio: este informe.

## Comandos y salidas (registro)

| Comando / acción | Salida |
|---|---|
| `netstat` + `Get-CimInstance` PID 15296 | `node dist/index.js`, arrancado 22:38:35; `engine.js` (22:38:28) contiene el fix → servidor con fix cargado |
| `POST /api/auth/login` (admin) | 200, token en `rpgspeak_token` |
| Turno UI (browser_session, textarea + botón send) | respuesta renderizada, barra «+1», DB `affinityUpdates 57→58` en `c7994712` |
| Reload + reapertura conversación | barra persiste: «Meira +1 (58/100)» |
| `POST /api/generate/sync` | 200 en 3.0 s, `affinityUpdates 58→60`, contenido == persistido |
| `GET /api/messages?conversationId=…` | 86 msgs; promptMessages del último turno: 45 assistants, 19 con `**Meira:**`, 0 dobles |
| Hooks de consola en home + navegación | 0 errores |
| `npm run test -w server` | exit 0, 51/51 |
| `npm run build` | exit 0 |
| `npm run lint` | exit 1, 47 problemas (línea base, solo server) |
| `better-sqlite3` readonly | `affinity=60`, 86 mensajes |

## Pendiente / fuera de alcance

- Triage del `TypeError` de la home cuando se reproduzca (no reprodujo aquí).
- Issue propia para la doble marca `**Meira:**` (hallazgo H7, sin cambios).
- Limpiar los turnos de prueba si se desea (hallazgo 3 de `verificacion-meira.md`: ahora hay 2 turnos más desde entonces).