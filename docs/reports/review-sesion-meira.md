# Revisión final de sesión (pre-commit) — fix afinidad + combo «Dificultad de afinidad»

Fecha: revisión estática en modo plan. Alcance: todo el trabajo SIN COMMIT en `C:\ai\Proyectos\rpgSpeak`.
Método: inspección de código y docs (sin shell en esta tarjeta: **no pude ejecutar `git status/diff` ni `npm test/lint/build`** — ver §4).
Regla aplicada: no se modificó ningún archivo de código; este documento es el único cambio de la revisión.

---

## 0. Limitación de método (importante para el commit)

Esta tarjeta corre sin shell, así que:

- La separación «nuestros vs. ajenos» (§1) se hizo por la lista de archivos del encargo, no por `git diff`. **Antes de commitear, ejecutar `git status` y confrontar con esta lista** (el listado completo está en §5, paso 1).
- Las verificaciones (`test`, `lint`, `build`) no están ejecutadas aquí. La verificación runtime de la tarjeta anterior (agente `agt_b62f576cfd1548ad9276f5d430e7987e`) ya ejercitó los cambios en producción sin bug bloqueante, lo que es evidencia fuerte pero **no sustituye** a `npm run test -w server` ni al build completo.

---

## 1. Inventario de cambios por archivo

### 1.1 Nuestros (sesión: fix afinidad + combo) — confirmar con `git status` antes de commitear

| Archivo | Rol en el cambio |
|---|---|
| `server/src/core/conversation/context-builder.ts` | `intimacyDirective` reescrito (vía intermedia anti-bucle, «la ficha manda»), `ROMANCE_LIVE_THRESHOLD` (importado de shared), estado emocional sin veto (l.1097-1102), `AFFINITY_RESISTANCE_DIRECTIVES` (l.423-434) y bloque combo (l.1140-1173) |
| `server/tests/conversation.test.ts` | Test «the sheet outranks the affinity number…» ampliado (l.454-504) + test nuevo de combo (l.506-573) |
| `shared/types/index.ts` | `AffinityDifficulty`, `AFFINITY_DIFFICULTY_LEVELS`, `DEFAULT_AFFINITY_DIFFICULTY`, `ROMANCE_LIVE_THRESHOLD`, `effectiveAffinityDifficulty` (l.101-149) |
| `server/src/modules/conversations/conversation.routes.ts` | `PATCH /:id/affinity-difficulty` con validación zod 0-4 (l.154-170) |
| `server/src/core/conversation/engine.ts` | Resolución `effectiveAffinityDifficulty` desde metadata y paso a `buildContext` (l.765-771, 961) |
| `client/src/api/conversations.ts` | `updateAffinityDifficulty` (l.44-46) |
| `client/src/components/chat/ChatWindow.tsx` | `patchAffinityDifficulty` (l.285-308) + props al panel (l.689-690) |
| `client/src/components/chat/GroupPanel.tsx` | Sección combo + hint por nivel (l.76-96, 218-247) |
| `server/scripts/aoi-sheet.mjs`, `server/scripts/meira-sheet.mjs` | Fichas aplicadas a DB (referencia; dry-run por defecto, `--apply` explícito) |
| `server/scripts/verify-affinity-difficulty.mjs`, `verify-meira-turn.mjs` (+ `out-prompt-{0,4}.txt` si siguen en disco) | Herramientas de verificación de runtime (tarjeta de verificación) |
| `docs/reports/afinidad-plana.md`, `docs/reports/verificacion-meira.md` | Diagnóstico y verificación de runtime |

Nota de trazabilidad: la persistencia de `affinityUpdates` en la metadata del mensaje (fix propuesto en `afinidad-plana.md` §2) **ya está aplicada** (`engine.ts:1682`: `...(affinityUpdates.length ? { affinityUpdates } : {})`). Si ese fix se hizo en una sesión anterior sin commit, pertenece a este mismo diff sin commit y debe agruparse con el fix de afinidad.

### 1.2 Ajenos (tercero) — NO tocar, NO mezclar en los commits de esta sesión

- `client/src/components/settings/SettingsPanel.tsx`
- `data/README.md`
- `data/docker-compose.yaml`

(Confirmar en `git status` que no hay ningún cuarto archivo ajeno y que `docs/prompts-actuales.md` figura como modificado por nuestra sesión — ver §2.5.)

---

## 2. Hallazgos de coherencia (archivo:línea, condición, impacto)

### Confirmaciones (lo pedido en el encargo, verificado)

- **C1 — «La ficha manda sobre la afinidad»: COHERENTE.** La jerarquía se declara en los tres puntos donde podría perderse: coda del bloque combo (`context-builder.ts:1147-1150` «lo que la ficha fija… sigue mandando»), dentro del `intimacyDirective` (l.1132 «ese detalle manda sobre la afinidad») y con el orden de inyección correcto — directiva de nivel DESPUÉS del reglamento (l.1141-1143) para que el nivel se lea como matiz, no como reescritura. Cada texto de nivel (l.425-433) reafirma el orden en su propio cuerpo. El test lo fija con `assert.match(footer, /lo que la ficha fija sobre el contacto físico sigue mandando/)` en los 5 niveles (`conversation.test.ts:529`) y con la ficha cerrada + nivel 4 (l.548-553).
- **C2 — Prefijo cacheable: INTACTO.** `affinityDifficulty` se resuelve en `engine.ts:769-771` y se inyecta en el footer (`context-builder.ts:1146-1150, 1560-1565`), **no** en `buildCharacterBlock` ni en los `systemParts` previos. El test lo verifica byte a byte comparando `messages.slice(0, prefixCount)` entre nivel 4 y sin preferencia (`conversation.test.ts:557-561`). El comentario de la l.1144-1145 documenta la intención.
- **C3 — Umbral 45 centralizado, sin duplicar.** `ROMANCE_LIVE_THRESHOLD = 45` existe una sola vez (`shared/types/index.ts:141`) y lo consume `context-builder.ts:1166`. Los «45» sueltos de `context-builder.ts:1159` y `shared/types/index.ts:139` están dentro de comentarios que explican la decisión — aceptable, aunque son candidatos a derivar el número (ver O2).
- **C4 — Sin código muerto en el camino del combo.** `AFFINITY_RESISTANCE_DIRECTIVES` → `resistanceLine` (con fallback `?? null`) → `intimacyBlockText` → inyección en footer. No hay ramas inalcanzables ni constantes duplicadas: los 5 textos de nivel son únicos (test l.531-533) y los labels/hints de UI viven solo en `AFFINITY_DIFFICULTY_LEVELS` (consumido por GroupPanel y por el test).

### Hallazgos (ordenados por prioridad)

- **H1 — [MEDIO, requiere ejecución] Verificación completa pendiente de ejecutar.** `npm run test -w server`, `npm run lint` (server+client) y `npm run build` NO se han corrido en esta revisión (sin shell). Riesgo residual bajo (runtime verificado sin errores), pero es prerrequisito declarado del commit. Comandos en §5.
- **H2 — [BAJO, error claro de comentario] `context-builder.ts:1561`** — el comentario del punto 7b dice «(acción física detectada, o afinidad ≥ **60** con el romance ya vivo)»; el umbral es ahora `ROMANCE_LIVE_THRESHOLD` = **45** (l.1166). Es exactamente el residuo «≥ 60» que el encargo pedía cazar. Impacto: solo documentación inducente a error (el código es correcto: usa la constante). Corrección propuesta: cambiar «afinidad ≥ 60» por «afinidad ≥ ROMANCE_LIVE_THRESHOLD». **No se aplicó** (regla: sin shell no se puede verificar el build tras tocar; queda como cambio de 1 línea para el commit).
- **H3 — [BAJO, referencia muerta] `shared/types/index.ts:107`** — el JSDoc de `AffinityDifficulty` remite a «ver `AFFINITY_DIRECTIVES`», pero la constante exportada se llama `AFFINITY_RESISTANCE_DIRECTIVES` y vive en `context-builder.ts:423` (no en shared). Grep de `AFFINITY_DIRECTIVES` no encuentra ningún símbolo con ese nombre exacto. Corrección propuesta: renombrar la referencia y añadir la ruta. No aplicada (mismo motivo que H2).
- **H4 — [BAJO, documentación desactualizada] `docs/prompts-actuales.md`.** El doc se autodeclara «generado automáticamente» y dice regenerarse con `npm run dump:prompts -w server`. **Decisión: NO basta con regenerarlo.** `server/scripts/dump-prompts.ts` (l.59-93) vuelca `CONVERSATION_PROMPTS`, `AFFINITY_SELF_REPORT_INSTRUCTION`, `GESTURE_FORMAT_INSTRUCTION`, `HISTORY_ATTRIBUTION_NOTE`, `buildSceneCoherenceBlock` y `MEMORY_EXTRACTION_INSTRUCTION` — pero **no** `AFFINITY_RESISTANCE_DIRECTIVES` (directivas de los 5 niveles, texto nuevo del prompt), **ni** `intimacyDirective`/núcleo de afinidad (son literales construidos in-situ en `buildContext`, l.1117-1150, no constantes exportadas). Además el doc está actualmente **modificado sin commit** y su fuente (`conversation-prompts.ts`) tiene cambios de esta sesión (p.ej. la tabla de trato 1–100 en l.85-92). Recomendación (en commit propio): (a) extraer `intimacyDirective` como constante exportada, (b) añadir dos secciones al dump (bloques dinámicos del footer, con nota de que `intimacyDirective` entra solo con `intimacyContext || romanceLive≥45`), (c) `npm run dump:prompts -w server`, (d) commitear el volcado regenerado. Alternativa mínima: solo regenerar (cubre lo que el script ya vuelca; deja fuera las directivas nuevas — derivaría de nuevo).
- **H5 — [OBSERVACIÓN, producto] `afinidad-plana.md` §3 vs. implementación final.** El diagnóstico propuso aplicar el nivel como **multiplicador de delta** en los puntos de parseo (legacy + fast-LLM) y sugería settings global; lo implementado es **directiva de prompt** + almacenamiento en `conversation.metadata` (decisión documentada y razonable — no multiplica el número, modula la resistencia). Consecuencias no cubiertas por tests: (a) la rama fast-LLM (`analyzeExchangeAsync`, backstop ±8 en `engine.ts:1987`) **no** recibe ninguna señal de `affinityDifficulty`; (b) los niveles calibran comportamiento, no ritmo de puntos — la tabla de puntos/turno de `afinidad-plana.md:117-123` describe un mecanismo que ya no existe. `verificacion-meira.md` es honesto al respecto (matiz de criterio 3). Acción sugerida: una línea en `afinidad-plana.md` (o en este doc como memoria) señalando que §3 quedó superado por la vía de prompt. No bloqueante.
- **H6 — [OBSERVACIÓN, robustez] `ChatWindow.tsx:304-307`** — el parche optimista usa dos `setTimeout(…, 0)` para vencer el render intermedio. Funciona (verificado en runtime: `ui == db` en 3 cambios con recargas), pero es frágil por diseño y el propio comentario (l.275-284) lo documenta como workaround verificado. No hay limpieza de timeouts en desmontaje; riesgo mínimo (escritura idempotente sobre store y react-query). Sugerencia futura: derivar el valor del `select` desde la respuesta del PATCH (`invalidateQueries` / `setQueryData` con la respuesta) y eliminar los timers. No bloqueante.
- **H7 — [OBSERVACIÓN, herencia] Doble marca `**Meira:**` y omisión de `[AFINIDAD:…]`.** Ya documentados en `verificacion-meira.md` (hallazgos 1 y 2); confirmo en código que `context-builder.ts:1269` evita duplicar la marca si ya existe (`startsWith`), así que el impacto es contaminación de historial, no duplicación en el prompt. Pendientes de tarjeta propia (fuera de este diff).
- **H8 — [OBSERVACIÓN, docs] `docs/reports/afinidad-plana.md` tiene fecha «2026-07-26» y `verificacion-meira.md` «2026-12-21»**, y ambas citan estados de DB consecutivos (48 → 49) sin explicitar el orden. Es cosmético pero, si los dos entran en el commit de docs, conviene unificar o anotar el orden. Los dos documentos son internamente coherentes con lo implementado (el fix de persistencia que proponen sí está aplicado, `engine.ts:1682`).
- **O2 — [OPCIONAL, anti-deriva] Números de umbral repetidos en prosa.** Los textos de nivel citan umbrales duros («menor de 60/70/45/40», `context-builder.ts:425-433`) y el núcleo cita «45» (l.1159). No son constantes duplicadas ejecutables (son prosa de prompt), pero si `ROMANCE_LIVE_THRESHOLD` cambia, esos números quedarán mentirosos. Sugerencia: comentario en `shared/types/index.ts:137-141` recordando qué prosa depende de él. No aplicar ahora.

---

## 3. Revisión de los scripts de ficha (aoi/meira)

- Patrón correcto y consistente con la memoria del proyecto: `--apply` explícito, dry-run por defecto, verificación post-escritura leyendo la DB, `CHAR_ID` fijo, `better-sqlite3`.
- **H9 — [BAJO, texto en datos ya aplicados]** erratas dentro de literales de ficha: `aoi-sheet.mjs:23` «una discussion» (→ «discusión»); `aoi-sheet.mjs:32` «pidio» (→ «pidió») y «finds errores de traducción» (→ «encuentra errores»); `meira-sheet.mjs:27` «Que otra personaje» (→ «Que otra personaje»→«Que otra persona»? o «otra personaje» aceptado como registro — frase ambigua: «Que otra personaje la mire a ti» probablemente debía ser «Que otra personaje la mire a ti»→revisar sujeto); `meira-sheet.mjs:33` «lo último que le dijo fue que elorgullo caro sale caro» (→ «el orgullo caro sale caro»); `meira-sheet.mjs:50` «sin una pizma de burla» (→ «pizca»). **Condición**: solo afectan a lo que ya está en la DB (los scripts ya se aplicaron) o a una futura re-ejecución. Impacto: calidad del prompt de la ficha, no funcional. Decisión del usuario: corregir literales + re-aplicar con `--apply`, o dejarlo.
- Los scripts no tocan `name`/`avatar`, solo `description/personality/system_prompt/lore/example_dialogue` + `updated_at`: no hay riesgo sobre otros datos de la fila.
- Nota de commit: si estos scripts entran, van en un commit de «herramientas/datos de referencia», no en el de prompt (no afectan runtime del server).

---

## 4. Estado de las verificaciones

| Verificación | Estado en esta revisión | Evidencia disponible |
|---|---|---|
| `npm run test -w server` | **NO ejecutada aquí** (sin shell) | Tests nuevos leídos y coherentes con el código: las aserciones verifican textos literales que existen en `context-builder.ts` — comprobados uno a uno («La afinidad marca la temperatura del contacto» l.1129; «ese detalle manda sobre la afinidad» l.1132; «se muestra la tensión en vez de resolverla» l.1135; «Un "no" no tiene por qué ser una frase» l.1133; «Un rechazo en voz alta se reserva» l.1133; «No repitas el mismo reglamento de límites» l.1134; «Recibe el contacto físico no consentido casi siempre» l.433; «Su "no" se reserva…» l.433; coda l.1150) |
| `npm run lint` | **NO ejecutada aquí** | Riesgo bajo; el código nuevo sigue el estilo del fichero |
| `npm run build` | **NO ejecutada aquí** | `npm run build` encadena shared→server→client; los tipos nuevos están en shared y se consumen tipados en server y client |
| Runtime (producción) | **HECHA** (tarjeta `agt_b62f576cfd1548ad9276f5d430e7987e`) | `verificacion-meira.md`: criterios 1, 2, 2b, 4 CUMPLE; 2c y 3 con matiz documentado; sin bug bloqueante |

---

## 5. RECOMENDACIÓN de agrupación de commits (no ejecutados)

Primero, paso obligatorio: `git status` + `git diff --stat` y confrontar con §1 (detectar ajenos adicionales y decidir el destino de `server/scripts/out-prompt-{0,4}.txt` si están en disco — sugerencia: borrarlos o gitignorearlos, son artefactos desechables).

Propuesta: **5 commits** (los dos primeros se pueden fusionar si se prefiere un solo commit funcional, pero la separación facilita revertir solo el combo).

1. **`feat(afinidad): la ficha manda sobre la afinidad; umbral romance 45; directivas de dificultad por conversación`**
   - `shared/types/index.ts`, `server/src/core/conversation/context-builder.ts`, `server/src/modules/conversations/conversation.routes.ts`, `server/src/core/conversation/engine.ts` (solo la parte de `affinityDifficulty`/`ROMANCE_LIVE_THRESHOLD` — comprobar con `git diff` si `engine.ts` contiene además el fix de persistencia `affinityUpdates` l.1682; si es de esta tanda de sin-commit, incluirlo aquí o en el commit 2 con mensaje que lo cubra), `server/tests/conversation.test.ts`.
   - Incluir en este commit (o inmediatamente después, mismo commit si no se separa) los dos micro-fixes: comentario `context-builder.ts:1561` (H2) y referencia `shared/types/index.ts:107` (H3). Son de 1-2 líneas cada uno.
2. **`feat(ui): combo «Dificultad de afinidad» en GroupPanel`**
   - `client/src/api/conversations.ts`, `client/src/components/chat/ChatWindow.tsx`, `client/src/components/chat/GroupPanel.tsx`.
   - (Depende del commit 1: los tipos vienen de shared.)
3. **`chore(scripts): fichas Aoi/Meira aplicadas a DB + herramientas de verificación de afinidad`**
   - `server/scripts/aoi-sheet.mjs`, `meira-sheet.mjs`, `verify-affinity-difficulty.mjs`, `verify-meira-turn.mjs` (y limpiar `out-prompt-*.txt`).
4. **`docs(reports): diagnóstico afinidad plana + verificación runtime Meira`**
   - `docs/reports/afinidad-plana.md`, `verificacion-meira.md` (+ este `review-sesion-meira.md`). Unificar/annotar fechas (H8) antes de commitear.
5. **`docs(prompts): regenerar volcado con directivas de dificultad e intimidad`** (recomendado tras H4)
   - Extracción de `intimacyDirective` a constante exportada + dos secciones en `dump-prompts.ts` + `npm run dump:prompts -w server` + `docs/prompts-actuales.md` regenerado. Si no se quiere tocar código para esto: commit solo con el volcado regenerado y H4 queda como deuda documentada.

**NO incluir** en ninguno de los anteriores: `client/src/components/settings/SettingsPanel.tsx`, `data/README.md`, `data/docker-compose.yaml` (tercero) — dejarlos en el working-tree o en un commit aparte del dueño.

Orden de ejecución sugerido: H1 (verificaciones) → H2/H3 (micro-fixes) → commit 1 → 2 → 3 → 4 → (opcional 5).

---

## 6. Comandos de verificación (a ejecutar en Build)

```powershell
git status                          # confrontar con §1; detectar ajenos extra
npm run test -w server              # tests de afinidad/combo incluidos
npm run lint                        # server + client
npm run build                       # shared -> server -> client
```

Comprobaciones paralelas sugeridas tras `npm test`:
- `git diff --stat server/src/core/conversation/engine.ts` — confirmar qué hunks son de esta sesión (¿incluye el fix `affinityUpdates` l.1682 de `afinidad-plana.md`?).
- Si se aplica H4: `git diff docs/prompts-actuales.md` debe mostrar solo secciones nuevas (directivas de intimidad/dificultad), no reescrituras ajenas.