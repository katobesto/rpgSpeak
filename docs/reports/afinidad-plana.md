# Afinidad «plana» en "Chat with Meira" — diagnóstico y corrección mínima

Fecha: 2026-07-26 · Modo: solo lectura (código + DB + log) · Conv.: 558a7b01-5957-4597-8111-0968ce4c5c8f

## 1. Causa raíz

**La afinidad NO está congelada: el flujo funciona en runtime. La evidencia que parecía
demostrar lo contrario (`affinityUpdates` ausente en las 23 metadata) es un defecto de
persistencia REAL pero independiente: el servidor nunca escribe `affinityUpdates` en la
metadata del mensaje assistant.**

### 1.1 El pipeline de afinidad funciona (evidencia directa)

`server.run.log`, tramo de turnos de esta misma conversación (req-8o…req-8s, PID 28876):

- L1804: `[affinity] Meira: 49 → 50 (delta +1)`
- L1811: `[affinity] Meira: 50 → 48 (delta -2)`
- L1816: `[affinity] Meira: 48 → 47 (delta -1)`
- L1823: `[affinity] Meira: 47 → 48 (delta +1)`
- L1959 (último turno, PID 14836 ya con los cambios sin commitear en disco):
  `[affinity] Sin etiquetas [AFINIDAD] en la respuesta de este turno`

Esos logs salen de la rama **legacy** (fast-LLM apagado):
`server/src/core/conversation/engine.ts:1305-1311` — cada match itera
`convRepo.updateCharacterAffinity(...)` y persiste en `conversation_characters.affinity`.
La variación 49→50→48→47→48 que el usuario vio pintarse en la UI corresponde a estos turnos.

### 1.2 Por qué `affinityUpdates` no está en la metadata (defecto real, confirmed)

El `msgRepo.update` final del motor construye la metadata **desde cero** y no incluye
`affinityUpdates`, ni `fastLlmDebug`, ni `content`:

- `server/src/core/conversation/engine.ts:1658-1675` — keys: model, provider, isStreaming,
  generationTime, promptTokens, completionTokens, cachedTokens, [aborted], [narrator],
  [thinkContent], [diceRoll], promptMessages. **Coincide exactamente con las keys que
  verificaste en la DB.**

Los updates sí viajan por SSE (`onDone`, engine.ts:1679) y el cliente los guarda SOLO en su
estado en memoria:
`client/src/stores/chat.store.ts:456` (`...(affinityUpdates?.length ? { affinityUpdates } : {})`)
y `chat.store.ts:464` (`updateCharacterAffinities`). Por eso:

- La barra «+1 / -2» bajo cada mensaje se ve **en la sesión viva** (chat.store.ts:456), pero
  **desaparece tras recargar** (MessageItem.tsx:536 lee `message.metadata?.affinityUpdates`,
  que nunca se persistió).
- El valor del GroupPanel sale de `characterLinks` (GroupPanel.tsx:142), que se sincroniza
  desde `/api/conversations` → sí refleja el valor persistido en la BD.

### 1.3 Las hipótesis 1 y 2 del encargo, descartadas

- **Hipótesis 1 (ajuste fastLlmEnabled):** el default es `false`
  (settings.service.ts:70) y el log lo confirma: en cada turno se emite `[affinity] ...`
  (rama legacy), no `[fast-llm] Analyzing exchange` (engine.ts:1232). El bloque de
  auto-reporte `AFFINITY_SELF_REPORT_INSTRUCTION` SÍ se inyecta
  (context-builder.ts:1130 → inyección como último bloque, context-builder.ts:1614-1615).
  Nota: en el log no se ve ningún warn `[fast-llm] Activado ... pero inutilizable`
  (engine.ts:742-747), así que `fastLlmEnabled` está en false, no en true-con-provider-roto.
- **Hipótesis 2 (parser):** existe y funciona. Regex en engine.ts:1272, matching tolerante
  (`resolveLegacyAffinityTags`, engine.ts:1857-1885), fallback a `<think>`
  (engine.ts:1283-1286) y persistencia en `conversation_characters` (engine.ts:1306).
- **Hypothesis 4 (comparación):** los turnos con Meira 100/100 ("La Caída del Rey Demonio")
  muestran el mismo patrón de logs (`server.run.log:1488`), es decir: tampoco tendrían
  `affinityUpdates` en metadata por el defecto de 1.2, no porque su flujo difiera.

### 1.4 El valor 48 vs. la secuencia de logs

El último turno visible en el log es 47→48 (L1823), coherente con la BD (48). El turno
post-reinicio (L1959) no emitió etiqueta y dejó 48. No hay inconsistencia BD/log: lo que
percibió el usuario como "plano" es (a) la barra de mensajes que no sobrevive a recargas y
(b) turnos puntuales sin etiqueta (esperado en turnos triviales, instrucción de
context-builder.ts:415).

### 1.5 Riesgo latente asociado (no es la causa actual)

Si se activara el fast-LLM con el prompt guardado en la BD, la afinidad casi no se movería
por otro motivo: el prompt del analizador acopla afinidad↔memoria y exige delta ≥ ±8 para
eventos "épicos" (settings.service.ts:117-126; la migración ya lo rebajó a ±5 en
migrations.ts:586, pero las filas ya existentes solo reciben el parche si la frase antigua
coincide). El backstop del servidor también descarta < ±8 (engine.ts:1987). Es la razón por
la que la afinidad "se movía en pasos de ±1-2" (auto-reporte) y dejaría de hacerlo con el
fast-LLM encendido sin tocar ese prompt.

## 2. Corrección mínima propuesta (NO aplicada)

**Archivo único: `server/src/core/conversation/engine.ts`, líneas 1658-1675.**

Añadir al objeto metadata del `msgRepo.update`:

```ts
...(affinityUpdates.length ? { affinityUpdates } : {}),
...(fastLlmDebug ? { fastLlmDebug } : {}),
```

(no tocar `promptMessages`, que ya se persiste). Con esto:

- MessageItem.tsx:536 vuelve a funcionar tras recargar (barra de afinidad persistente).
- La ruta `/sync` (generate.routes.ts:347) se beneficia igual: usa el mismo motor.
- Diff mínimo: 2 líneas + test.

Alternativa descartada: persistirlo solo en el cliente (requiere un PATCH post-turno por
mensaje y sigue sin cubrir recargas parciales); el motor ya tiene los datos en la mano.

Comprobación sugerida: unit test que ejecute `generateStream` con un mock que emita
`[AFINIDAD:X:+2]` y aserta que el mensaje persistido tiene `metadata.affinityUpdates`;
o verificación manual: recargar la página tras un turno con barra visible y confirmar que
persiste. Las pruebas existentes (conversation.test.ts:265-295) cubren parsing/payload pero
no la persistencia.

## 3. Calibración estimada y umbrales para "Dificultad de afinidad" (5 niveles)

Base observada con la corrección puesta (auto-reporte, instrucción actual
context-builder.ts:406-417): turnos con carga emocional ±1/±2; momentos significativos
+3/+5; hechos excepcionales +6/+10. Log real: delta medio ≈ ±1,5 en escena romántica activa.

En una escena romántica sostenida (varios turnos cargados), puntos/turno estimados:

| Nivel            | Puntos/turno (escena romántica) | Ritmo 48→80                     | Viable para |
|------------------|---------------------------------|---------------------------------|-------------|
| Muy difícil      | ≈ 0,5 (solo momentos fuertes)   | +32 ≈ 60-70 turnos              | Campañas largas |
| Difícil          | ≈ 1                             | +32 ≈ 32 turnos                 | Ritmo lento  |
| Normal (actual)  | ≈ 1,5-2                         | +32 ≈ 16-21 turnos              | Por defecto  |
| Fácil            | ≈ 3                             | +32 ≈ 11 turnos                 | Romance rápido |
| Muy fácil        | ≈ 5 (casi todo suma)            | +32 ≈ 6-7 turnos                | One-shot / demo |

Implementación propuesta para la dificultad (tarjeta siguiente):

1. **Almacenamiento**: clave de settings global (p. ej. `affinityDifficulty`, default
   `normal`) o por conversación en `conversations.metadata` — decisión de producto; la
   primera es más simple y coherente con el resto de ajustes.
2. **Aplicación**: multiplicador sobre el delta en los DOS puntos de parseo:
   - legacy: `resolveLegacyAffinityTags` o justo antes de `convRepo.updateCharacterAffinity`
     (engine.ts:1305) — redondeo con `Math.sign(delta) * Math.max(1, Math.round(|delta| * m))`
     para no anular deltas pequeños;
   - fast-LLM: `analyzeExchangeAsync` (engine.ts:1992-2004), teniendo en cuenta que el
     prompt del analizador también debería ajustarse por nivel (o al menos el umbral
     ±8 del backstop, engine.ts:1987, que con "Muy fácil" sería contraproducente).
3. **Umbrales de UI** (GroupPanel/MessageItem) no necesitan cambios: ya pintan delta.

## 4. Incertidumbres que pueden cambiar la prioridad

1. **Estado real de `fastLlmEnabled` en la DB**: inferido false por el log (no ejecuté
   queries a la BD). Si estuviera true con provider disabled, el warn de engine.ts:742
   debería aparecer en el log — no aparece, pero conviene confirmarlo con
   `SELECT value FROM settings WHERE key IN ('fastLlmEnabled','fastLlmProviderId')`.
2. **Contenido del prompt `fastLlmAnalysisPrompt` guardado** en la BD (¿recibió el parche
   ±8→±5 de migrations.ts:586?): solo afecta si se activa el fast-LLM en el futuro;
   prioridad baja mientras la ruta usada sea el auto-reporte.
3. **Si el usuario espera que la barra sobreviva a recargas en turnos YA generados**: esos
   23 mensajes no recuperarán su barra (la información delta solo existió en memoria); solo
   los turnos futuros la persistirán. Vale la pena decirlo en la UI/entrega.
4. La instrucción actual de auto-reporte ya es "agresiva" (fuerza emisión ±1/±2); cualquier
   nivel "Muy fácil" que exceda ±5/turno debería calibrarse ajustando la instrucción
   (context-builder.ts:413-414), no solo el multiplicador, para no depender de que el
   modelo infle deltas por su cuenta.

## Fuentes (archivos consultados)

- server/src/core/conversation/engine.ts (1272-1326, 1231-1265, 1305-1311, 1658-1679, 1857-1885, 1977-2007)
- server/src/core/conversation/context-builder.ts (390-417, 1109-1130, 1614-1615)
- server/src/modules/settings/settings.service.ts (16-137)
- server/src/db/migrations.ts (320-337, 550-596)
- server/src/modules/generate/generate.routes.ts (330-359)
- client/src/stores/chat.store.ts (456-464), client/src/components/chat/MessageItem.tsx (536-538, 747-785), client/src/components/chat/GroupPanel.tsx (69-73, 140-172)
- server.run.log (376-377, 1488, 1580-1679, 1802-1824, 1957-1961)
- server/tests/conversation.test.ts (265-304)

> Nota de método: inspección de código, log y evidencia previa de la DB aportada por el
> usuario. No se ejecutaron queries SQL nuevas (sin shell en este modo); los valores de la
> DB citados provienen de la verificación previa ya documentada en el encargo.