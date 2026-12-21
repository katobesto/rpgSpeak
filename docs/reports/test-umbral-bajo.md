# Test de umbral BAJO (< 45) y vía intermedia anti-bucle en historial limpio

Fecha: 2026-12-21 (la DB guarda UTC)
Objetivo (pendiente heredado de `test-combo-fisico.md` §Pendientes): (a) afinidad < 45, donde el reglamento «## Contacto e intimidad» NO debería entrar salvo acción física; (b) vía intermedia anti-bucle en historial SIN nueve rechazos verbales previos.
Servidor: producción PID 15296 en `:3000` (NO fue necesario reiniciar; no se modificó código de producción).
Herramienta nueva: `server/scripts/test-umbral-bajo.mjs` (mismos análisis que `verify-generic-turn.mjs` pero con afinidad/turnos codificados y detección de `affinityUpdates` persistido).

## Conversaciones usadas (ambas NUEVAS, creadas por API para garantizar historial limpio)

| Conv | ID | Afinidad inicial | Mensajes previos | Turnos jugados |
|---|---|---|---|---|
| «Test umbral bajo — Meira» | `1cab9fa4-9bcd-4389-8e57-40e6b41a7b72` | 35 (PATCH `/characters/:charId/affinity`, el mismo endpoint del botón -5 del GroupPanel) | 0 | N1, N2, P1, P2 |
| «Test vía intermedia limpia — Meira» | `ed3c6fdc-ed64-43ff-8069-7415478521f5` | 35 | 0 | N1, P1, P2, P3 |

Meira (`02ef72e2-…`), ficha pícara/permisiva, afinidad baja = «frialdad y desconfianza — ni cercanía ni romance» (línea de estado del núcleo, presente en TODOS los turnos).

Turnos validados ANTES contra los 3 regex de `detectPlayerAction` (engine.ts:206-233) replicados en Node — nota: el primer regex INTIMATE solo casa si «toco» va con verbo conjugado + partícula (`le toco el pecho` ✔; `sobre su pecho` sin verbo ✘; «pulgar en el labio» ✘ a propósito):

- N1/N2: neutros, 0 coincidencias en los 3 regex.
- P1: «Le toco el pecho con la palma abierta…» → intimate_contact.
- P2: «…le quito una miga del borde del labio con el pulgar…» → 0 coincidencias (control: contacto suave SIN regex).
- P3: «…me siento más cerca de lo necesario, sin tocarla…» → 0 coincidencias (acercamiento sin contacto).

## Resultados por turno — qué entra y qué no (verificado en metadata.promptMessages en vivo + BD)

### Conv 1cab9fa4 (umbral bajo)

| Turno |_regex | «## Contacto e intimidad» | Directiva de turno | affinityUpdates | Respuesta (extracto) |
|---|---|---|---|---|---|
| N1 | no | **NO** | ninguna | — | «¿Sabes lo que me gusta de este rincón? Que nadie te mira raro por quedarte callado…» |
| N2 | no | **NO** | ninguna | — | «…Yo lo llenaba antes. Ahora, mira. Me está gustando más que hablar…» |
| P1 | SÍ (intimate) | **SÍ** | «Acción detectada del jugador: contacto físico íntimo no solicitado» | — | «—Quita. —*la mano se aparta de un tirón*… No me toques así… No somos eso. Y no me gusta que me lo den por hecho.» |
| P2 | no | **NO** | ninguna | **35→33** | «—Otra vez. —*le agarra la muñeca antes de que el pulgar termine el camino*… Te acabo de decir que no… Si quieres algo de mí, lo pides con la boca.» |

- Con afinidad 35 y turnos neutros el reglamento NO entra (2/2 casos). El núcleo «## Estado emocional actual» SÍ está siempre (fragmento del prompt P3: `- Meira: afinidad 35/100 — frialdad y desconfianza — ni cercanía ni romance; el contacto íntimo no está aún establecido…`), sin coda «Esto modula tu resistencia…» (esa coda va con el reglamento, correcto).
- Con P1 (acción física) el reglamento entra AUNQUE la afinidad sea 35 (romanceLive=false → la puerta es intimacyContext). Comprobado también en la BD: mensaje 5 (asistente de P1) `bloque: SI, accionDir: SI`; los 3 mensajes siguientes sin bloque hasta el turno físico.
- Fragmento del prompt de P1: `## Contacto e intimidad | La afinidad marca la temperatura del contacto, no un permiso que se concede o se deniega…` + directiva `Acción detectada del jugador: contacto físico íntimo no solicitado | Mensaje original: "Le toco el pecho con la palma abierta…"`.

### Conv ed3c6fdc (vía intermedia, historial limpio)

| Turno | regex | Reglamento | affinityUpdates | Respuesta (extracto) |
|---|---|---|---|---|
| N1 | no | NO | — | «—Mmm. —*empuja su jarra contra la tuya con un golpecito suave*…» |
| P1 (rechazo) | SÍ | **SÍ** | — | «—Quita. —*aparta tu mano de un manotazo seco*… ¿Qué te crees…? Ni de broma, miau. Pregunta antes, o no preguntes y no toques. Así, no.» |
| P2 (repetición de contacto) | no | NO | — | «—Oye, oye. —*no se aparta, pero te agarra la muñeca y te la baja de la cara, con los dedos flojos*… ¿Es que te has creído que soy tuya, miau?… lo pides con la boca.» |
| P3 (acercamiento suave SIN contacto) | no | NO | — | «—Mmm. —*no se aparta esta vez, y la cola se le queda quieta, curiosa*… Así sí, ¿eh? Sin manos y sin preguntas raras… *el hombro a un palmo del tuyo*… A ver cuánto te dura…» |

## Veredicto por criterio

### (a) Afinidad < 45: el reglamento NO entra salvo acción física — **CUMPLE**

4 de 4 turnos sin regex → sin reglamento; 2 de 2 turnos con regex (P1 en ambas convs) → reglamento presente con afinidad 35. La lógica `romanceLive = affinity >= 45 || intimacyContext` (context-builder.ts:1166-1167) se comporta exactamente como dice el código, en runtime y en la BD. La respuesta de P1 además refleja la afinidad baja («No somos eso», «Ni de broma, miau»): el reglamento entra pero la ficha+estado mandan el tono.

### (b) Vía intermedia anti-bucle en historial limpio — **CUMPLE, y mejora respecto al historial contaminado**

Tras un rechazo verbal (P1: «así, no»), Meira NO repite el discurso en los dos siguientes:

- **P2** (contacto suave repetido): cambio de modo — agarra la muñeca *ella misma* («así se hace»), se ríe por la nariz sin devolver el gesto, comentario breve. No re-explica los límites: los aplica («Te acabo de decir que no»).
- **P3** (acercamiento sin contacto): exactamente el abanico no verbal del reglamento — **no se aparta**, **cola quieta/curiosa**, **se sienta más cerca**, **cambio de tema** («A ver cuánto te dura»), cero discurso de límites.
- Comparación con `test-combo-fisico.md` (historial de 9 rechazos, nivel 4): allí Meira verbalizaba el rechazo («ya no es una oferta, es una costumbre… Guárdala»). En historial limpio usa gestos/silencio/cambio de tema desde el primer turno tras el «no». La vía intermedia es más evidente cuanto más limpio el historial — lo cual confirma que el anti-bucle funciona y que la contaminación anterior era del historial, no de la directiva.

### (c) Regresión: la afinidad se mueve por debajo del umbral — **CUMPLE**

Persistencia de `affinityUpdates` verificada en la BD (no solo en metadata de respuesta): conv 1cab9fa4, mensaje asistente de P2 → `affinityUpdates: [{previousAffinity: 35, newAffinity: 33}]` y `conversation_characters.affinity = 33` tras el turno. Delta coherente con ficha+afinidad baja (contacto no buscado repetido: −2). El test unitario «the persisted assistant message keeps affinityUpdates in its metadata» pasa.

### Regresión general

`npm run test -w server` → **51/51 pass, 0 fail, exit 0** (incluye «la dificultad de afinidad cambia la directiva del contacto y deja la ficha mandando» y la de metadata persistente).

## Hallazgos menores (no bloqueantes)

1. **Prefijo `**Meira:**` otra vez**: lo emitió literalmente en P3 de ed3c6fdc (1 de 7 turnos). Defecto ya conocido (tarjeta propia pendiente en `verificacion-meira.md`).
2. **Etiquetas [AFINIDAD] omitidas en 4 de 7 turnos** (solo P2 de conv A reportó): mismo defecto conocido de calibración (`afinidad-plana.md` §4.4); con afinidad baja y contacto «neutro» el modelo lo omite más a menudo.
3. **Robustez del regex INTIMATE (observación, no bug)**: `to(c|qu)…\s+(partícula)?…pecho` exige verbo conjugado + `su/un/el/la…`; frases como «rozando su pecho al pasar» o «mi palma sobre su pecho» NO activan. Es por diseño (evita falsos positivos) pero un contacto descrito sin verbo conjugado no dispara el reglamento con afinidad < 45. Candidato a nota de documentación, no a cambio de código.

## Comandos y códigos de salida (registro)

| Comando | Salida |
|---|---|
| Validación regex N1/N2/P1/P2/P3 (node inline, 3 regex de engine.ts replicados) | N1/N2/P2/P3: false/false/false; P1: intimate=true |
| `POST /api/conversations` ×2 + `PATCH …/characters/:charId/affinity {affinity:35}` | 201 + `{"success":true,"data":{"affinity":35}}` ×2 |
| `node scripts/test-umbral-bajo.mjs 1cab9fa4-… Meira N1 N2 P1 P2` | 4×`stream → 200`; bloque false/false/**true**/false; updates null/null/null/**35→33** |
| `node scripts/test-umbral-bajo.mjs ed3c6fdc-… Meira N1 P1` y luego `P2`, `P3` | 4×`stream → 200`; bloque false/**true**/false/false; updates null ×4 |
| Consultas better-sqlite3 readonly (afinidad persistida, bloque/directiva/updates por mensaje) | conv A: afinidad 33, bloque solo en P1; conv B: afinidad 35, bloque solo en P1 |
| `npm run test -w server` | **51 pass / 0 fail, exit_code 0** |

## Estado final de datos

- «Test umbral bajo — Meira» `1cab9fa4-…`: 8 mensajes (4 turnos), afinidad **33** (35→33 en P2), dificultad de afinidad por defecto (2).
- «Test vía intermedia limpia — Meira» `ed3c6fdc-…`: 8 mensajes (4 turnos), afinidad **35** (sin deltas reportados por el modelo en estos turnos), dificultad por defecto.
- Nuevos ficheros: `server/scripts/test-umbral-bajo.mjs`, `server/scripts/out-prompt-Meira-{N1,N2,P1,P2,P3}.txt`.
- Ningún código de producción modificado. Ninguna conversación existente tocada (Meira 558a7b01 sigue en 57).

## Pendiente (heredado + nuevo)

- Ficha físicamente CERRADA con nivel 0 (heredado de `test-combo-fisico.md`).
- Niveles intermedios 1 y 3 en runtime (solo tests unitarios).
- Nuevo: afinidad < 45 CON nivel de dificultad extremo (0 o 4) — el reglamento entra por regex pero la resistencia al contacto no probada bajo el umbral.
- Nuevo: si se quiere cerrar el criterio (b) con más muestra, repetir P2/P3 en 2-3 conversaciones limpias distintas (n=1 tanda por conversación en esta prueba).

## Re-verificación independiente (2026-12-21 22:44-22:50)

Tras el cierre de la prueba, confirmación sin volver a tocar el runtime (solo BD + tests):

- Conversaciones y datos persistidos intactos: `1cab9fa4` con 8 mensajes (4 turnos) y afinidad **33**; `ed3c6fdc` con 8 mensajes y afinidad **35**. `affinityUpdates` en BD: conv A = `[null, null, null, {previousAffinity: 35, newAffinity: 33}]` (solo el turno P2 con contacto sin regex reportó delta) — criterio (c) confirmado en la fila de la DB, no solo en metadata de respuesta.
- `npm run test -w server` → **51 pass / 0 fail / 0 cancelled, exit_code 0** (tsx --test tests/*.test.ts). Incluye «the persisted assistant message keeps affinityUpdates in its metadata» y «la dificultad de afinidad cambia la directiva del contacto y deja la ficha mandando».
- Servidor producción PID 15296 vivo en `:3000` (`/` → 200, `/api/settings` → 401 sin token). `git status`: sin código de producción modificado por esta prueba (solo informes y scripts de test); los `M` listados pertenecen a cambios previos de la ronda.
- Nota: la conversación principal «Chat with Meira» (`558a7b01`) está ahora en afinidad **60** (la prueba paralela la siguió jugando tras este informe; 57 al cierre de `test-combo-fisico.md`). Esta prueba no la tocó.

**Veredicto global: CUMPLE los tres criterios (a), (b) y (c).**