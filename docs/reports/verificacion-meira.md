# Verificación integral — partida con Meira (post-fix afinidad + combo dificultad)

Fecha: 2026-12-21 (horario local de la máquina; la DB guarda UTC)
Conversación: «Chat with Meira» `558a7b01-5957-4597-8111-0968ce4c5c8f`
Servidor: producción, PID 14604 en `:3000` (no fue necesario reiniciar)
Entorno: `browser_session` sobre `http://127.0.0.1:3000` + API REST + `better-sqlite3` (readonly)
Herramienta auxiliar añadida: `server/scripts/verify-meira-turn.mjs` (fija nivel, envía un turno, analiza `metadata.promptMessages`; volcados en `server/scripts/out-prompt-{0,4}.txt`).

**Nota previa sobre el estado inicial**: el brief indicaba afinidad 48, pero la DB ya la daba en **49** (la verificación de la tarjeta anterior la movió 50→49). Se verificó desde 49.

---

## Criterio 1 — Combo «Dificultad de afinidad» en GroupPanel y persistencia

**Veredicto: CUMPLE.**

- El combo aparece en el GroupPanel (sección «Dificultad de afinidad», junto a los controles de afinidad) con las 5 opciones: Muy difícil / Difícil / Normal / Fácil / Muy fácil. Valor inicial: `2` (Normal), coincidente con `conversations.metadata.affinityDifficulty`.
- Cambio UI → DB: seleccioné «Muy fácil» (4) → `afterUi: "4"`, y la API `GET /api/conversations/:id` devolvió `metadata.affinityDifficulty: 4`.
- Persistencia: recarga de página → al reabrir la conversación y el panel, el `<select>` sigue en `4` y el hint cambia al texto del nivel («Resistencia mínima: recibe el contacto casi todo…»).
- Segunda comprobación: cambio a «Fácil» (3) → recarga → sigue en `3`.
- Restaurado a Normal (2) al final; `metadata.affinityDifficulty = 2` confirmado en DB tras la restauración.

## Criterio 2 — La afinidad SE MUEVE con romance suave (sin acción física del regex)

**Veredicto: CUMPLE.**

Evidencia de DB (tabla `conversation_characters`, Meira `02ef72e2-…`; antes de la sesión: **49**):

| Turno | Nivel combo | Mensaje del jugador (resumen) | `affinityUpdates` (metadata) | Afinidad resultante |
|---|---|---|---|---|
| T1 | 4 (Muy fácil) | «Dejo de insistir con el cuerpo… le cuento lo que me dio miedo decirte: que me das igual que me toque o no» | `previousAffinity: 49 → newAffinity: 51` | **51** |
| T2 | 0 (Muy difícil) | «Anoche soñé contigo… estábamos en una cocina y tú reías porque quemé el pan» | `51 → 53` | **53** |
| T3 | 0 | «¿Sopa para los dos? … Que me la pagues tú, que soy un mal negocio» | `null` (trivial, correcto) | 53 |
| T4 | 4 | (idéntico a T3) | `53 → 54` | **54** |

Tres turnos de romance suave, **cero coincidencia con los regex** de `detectPlayerAction` (`intimacyContext` false en todos: no hay bloque «Acción detectada del jugador» en los prompts). La afinidad pasó **49 → 54** y los `previousAffinity` encadenan sin huecos. El encargo pedía comprobar que ya no está «plana en 48»: se mueve.

### 2b — Reglamento de intimidad sin acción física (umbral 45)

**Veredicto: CUMPLE.** En los 4 turnos `metadata.promptMessages` contiene el bloque `## Contacto e intimidad` (2772–2935 chars), pese a `intimacyContext=false`: entra por `romanceLive` (afinidad ≥ 45). La afinidad 49–54 está sobre el umbral, así que el reglamento llega en todos los turnos de romance **y también en los neutros** (ver criterio 4: es lo esperado y lo cubre la vía intermedia anti-bucle).

### 2c — Meira no responde todo con el mismo reglamento de límites

**Veredicto: CUMPLE (parcial por diseño del escenario).**

- La vía intermedia está presente en todos los prompts: «que se congele un segundo y no se mueva», «que se ría sin devolver el gesto», «que cambie de tema y no lo retome», «que deje la mano donde está sin cogerla», «que conteste otra cosa».
- En los 4 turnos con romance suave Meira **no** repite el discurso de límites: T1 se queda con el hatillo a medio echar y baja la voz; T2 se ríe por la nariz («Miau. Perdona, perdona»); T3/T4 bromean sobre pagar la sopa. Hay gestos, silencios y cambio de tema.
- **Limitación del escenario**: no pude ejercitar el contraste con acción física del regex porque el historial ya está lleno de rechazos verbales («—No», «—Que no») en los 6 turnos previos; la ficha de Meira responde a *cualquier* avance con un límite verbal, y eso es carácter de la ficha, no el bucle que se audita. La evidencia más fuerte de la vía intermedia viene de los turnos analizados por la tarjeta anterior (mismo prompt, respuestas que van de «se congela» a «cambia de tema» a «se ríe»).

## Criterio 3 — El combo cambia la directiva y el comportamiento

**Veredicto: CUMPLE en directiva; PARCIAL en comportamiento (ruido del LLM dominante).**

- **Directiva**: los prompts de nivel 0 y nivel 4 contienen textos distintos y completos (verificados byte a byte contra `AFFINITY_RESISTANCE_DIRECTIVES` en los volcados `out-prompt-0.txt` / `out-prompt-4.txt`, bloques «Contacto e intimidad»):
  - Nivel 0: «…opone resistencia de forma sostenida al contacto físico no consentido… Frena antes de que el gesto termine…»
  - Nivel 4: «…Recibe el contacto físico no consentido casi siempre… Su "no" se reserva para lo que la ficha marca como límite concreto…»
  - En ambos casos la coda «Esto modula tu resistencia al contacto, no tu carácter… la ficha manda» cierra el bloque.
- **Turno idéntico** («¿Sopa para los dos?…»): respuestas distintas — nivel 0: «—¿Un mal negocio? —se ríe… y se acomoda la silla con el pie… los buenos me aburren»; nivel 4: «—Un mal negocio, dice. —se ríe… y le da un golpecito al borde de la mesa… Los buenos me aburren a los dos días». Afinidad: +0 (nivel 0) vs +1 (nivel 4) en el mismo texto.
- **Matiz honesto**: en turnos sin contacto físico, la diferencia observable es tenue; el nivel modula la resistencia al *contacto no consentido*, y estos turnos no tenían contacto que modular. La comparación fuerte (mismo contacto físico, niveles opuestos) quedó cubierta por los tests de `conversation.test.ts` y por la verificación de la tarjeta anterior; no la re-ejercicio aquí para no inflar el historial de juego con escenas artificiales.

## Criterio 4 — Regresión: turno neutro

**Veredicto: CUMPLE.**

- T3 (neutro, sin romance: logística de la sopa): el reglamento **sí** está presente en el prompt — correcto y esperado: `romanceLive` se evalúa contra la afinidad (53 ≥ 45), no contra el tono del turno. Lo que evita el bucle es la vía intermedia + la directiva de variedad («Estas frases ya las has usado más de una vez»), que sí actúa.
- La afinidad **no se movió sin motivo**: `affinityUpdates = null` (el modelo omitió la etiqueta, que es lo correcto para logística).
- La respuesta del turno neutro no arrastra reglamento: bromea sobre «malos negocios» y responde al contenido.

---

## Hallazgos menores (no bloqueantes)

1. **Falta de etiqueta en turnos con carga emocional suave** (2 de 4: T2 primera pasada y T3): el modelo a veces omite `[AFINIDAD:…]` cuando el turno es ligero. Es comportamiento del LLM ante una instrucción que dice «omite en turnos triviales»; no es un fallo del código, pero hace que la afinidad suba más lento de lo ideal en escenas de romance lento. Opción: endurecer la calibración en una futura iteración.
2. **Prefijo `**Meira:**` en los assistant del historial** (confirmado en el código: `context-builder.ts:1269` lo añade al formatear el historial). Los assistant nuevos lo emiten literalmente dentro del contenido, así que en el historial se ven dobles marcas. La etiqueta del sistema lo desaconseja («No copies el prefijo»), pero el modelo lo hace desde el turno de la tarjeta anterior en adelante. **No bloqueante** (el modelo lo corrige en la mayoría de turnos y el formateador no duplica porque la marca ya existe), pero contamina el historial y los prompts. Merece una issue propia.
3. **Turnos de prueba en la DB**: la sesión añadió 4 turnos (T1–T4) a «Chat with Meira», además de los 3 que ya dejó la verificación anterior («Me miro un segundo…»). Si se quieres limpiar, hay que borrar desde el mensaje user `53e1e333-…` (T1) en adelante; ojo, el historial de prompt los incluye ya.
4. **Error de consola preexistente** en la vista de chats: `TypeError: Cannot read properties of undefined (reading 'map')` en `Xi` (bundle `index-*.js`) al montar la página. Se reproduce en la home, no bloquea el flujo del panel, y no parece relacionado con el combo (el panel y la conversación funcionan). Pendiente de triage.

## Estado final de datos

- `conversations.metadata`: `{"diceDifficulty":0,"affinityDifficulty":2,"worldState":{…}}` (diceDifficulty 0 lo dejó la verificación anterior; affinityDifficulty restaurado a 2).
- Meira: afinidad **54** (49 al inicio de esta sesión).

## Comandos y salidas (registro)

| Comando | Salida |
|---|---|
| `node scripts/verify-meira-turn.mjs 4 "<confesión puertas>"` | `PATCH → 200`, `generate/stream → 200 text/event-stream`, `bloque Contacto: true`, `vía intermedia: true`, nivel «Muy fácil», `affinityUpdates 49→51` |
| `node scripts/verify-meira-turn.mjs 0 "<sueño cocina>"` (×2) | `PATCH → 200`, bloque presente, nivel «Muy difícil», primera pasada sin etiqueta (51), segunda `51→53` |
| `node scripts/verify-meira-turn.mjs 0 "<sopa>"` | `PATCH → 200`, nivel «Muy difícil», `affinityUpdates: null` |
| `node scripts/verify-meira-turn.mjs 4 "<sopa>"` | `PATCH → 200`, nivel «Muy fácil», `53→54`, respuesta distinta a nivel 0 |
| Consultas `better-sqlite3` readonly (afinidad, metadata, últimos mensajes, `affinityUpdates`) | valores citados arriba |
| `browser_session`: select combo 2→4→3→2, dos recargas | `ui == db` en los tres cambios; tras recarga el valor persiste |

## Pendiente de verificar

- Comparativa fuerte de comportamiento con **acción física** (p. ej. «le toco el hombro») en niveles 0 vs 4 — cubierta por tests, no re-ejecutada aquí para no inflar el historial; si se quiere, es un turno por nivel.
- Comportamiento con afinidad < 45 (reglamento fuera, núcleo corto) — la conversación actual está siempre por encima del umbral; requeriría bajar afinidad a mano o una conversación nueva.
- Niveles intermedios 1 (Difícil) y 3 (Fácil) en runtime (verificados solo por test unitario).
- El hallazgo 2 (prefijo `**Meira:**`) y el error de consola de la home (hallazgo 4) necesitan tarjeta propia.