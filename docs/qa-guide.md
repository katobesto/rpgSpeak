# Guía QA — Tests de chat vía API rpgSpeak

## Servidor
- Base: `http://localhost:3000/api` (ya está corriendo; NO lo arranques ni lo mates).
- Token JWT de prueba (admin, válido ~1 día): leerlo con `cat .bzharness/qa-token.txt`.
- Cabeceras: `Authorization: Bearer <token>` y `Content-Type: application/json`.

## API esencial
1. Crear conversación propia (usa SIEMPRE `overrides.model`):
```bash
TOKEN=$(cat .bzharness/qa-token.txt)
curl -s -X POST http://localhost:3000/api/conversations \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"QA-<tu-scenario>","characterIds":["cecf44d3-6cc3-48a5-a179-db0ced7d48b8","3d4c0dbf-c95c-4d36-a781-9045801bc68b"]}'
```
Devuelve `data.id` = conversationId.

2. Generar turno (síncrono, espera la respuesta completa; puede tardar 10-60 s):
```bash
curl -s -m 300 -X POST http://localhost:3000/api/generate/sync \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"conversationId":"<ID>","message":"<tu mensaje de jugador>","overrides":{"model":"deepseek/deepseek-flash"}}'
```
Devuelve `data.content` (respuesta del personaje/narrador) y `data.messageId`.

IMPORTANTE: sin `overrides.model` la llamada falla con 502 (el modelo por defecto ya no existe). Usa siempre `"model":"deepseek/deepseek-flash"`.

## Personajes disponibles (entorno instituto japonés contemporáneo)
- Rika Tachibana: `cecf44d3-6cc3-48a5-a179-db0ced7d48b8`
- Aoi Himura: `3d4c0dbf-c95c-4d36-a781-9045801bc68b`
- Yumi Kanzaki: `4c0fa844-0629-466a-8f71-fe1253e98c53`
- Ficha de personaje completa: `curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/characters/<ID>`

## Cómo evaluar
Juega 5-6 turnos de jugador siguiendo TU escenario. Después de cada respuesta, evalúa la prosa contra las reglas del sistema (ver docs/prompts-actuales.md).

**Antes de evaluar el formato, identifica el MODO del turno** — los dos modos tienen
contratos opuestos y evaluarlos con la vara equivocada produce falsos rojos:

| Criterio | `[modo narrador]` | `[modo personaje]` |
|---|---|---|
| Narración entre `*asteriscos*` | Sí, es la forma esperada | **No** — el formato es solo diálogo |
| Diálogos `**Nombre:**` | Sí, cada intervención | **No** — sin etiqueta de hablante |
| Tercera persona en la narración | Sí, obligatoria | No aplica (no hay narración) |
| `[UBICACION:…]` | El modelo debe emitirla al cambiar de sitio | El personaje no la emite: reacciona en el lugar actual |
| `[AFINIDAD:…]` | El modelo debe emitirla en los turnos con carga emocional | Igual: en su propia línea, tras el último párrafo visible |
| Gestos/acciones | Sí, junto al diálogo | **Prohibidos** (ni `*se lleva la mano*` ni «me llevo la mano») |

Modo del turno: `"narratorMode": true|false` en el body de `/generate/sync`. Por defecto
`false` (modo personaje).

Criterios comunes:
- ¿Se sigue la historia con coherencia (ubicación, conocimiento de PNJs, consecuencias)?
- ¿Respeta las prohibiciones (no confirmar poderes autoproclamados, no seguir la corriente a hechos pasados falsos, no saludos de asistente)?
- ¿Calidad literaria (subtexto, emoción corporal, sin relleno, resolución de acciones físicas)?
- ¿Las etiquetas técnicas (`[AFINIDAD:…]`, `[UBICACION:…]`) quedan FUERA del texto visible?
  En `/generate/sync` comprueba `data.content` y que `data.locationUpdate`/`data.affinityUpdates`
  traigan los efectos del turno. Durante el stream, que no se vean ~2 s antes del texto limpio.
- ¿Cada personaje presente habla, o solo quien tiene algo que aportar?

Guarda TODAS las respuestas crudas en `docs/reports/raw-<tu-id>.md` y el informe de problemas en `docs/reports/informe-<tu-id>.md`, con citas textuales del fragmento problemático + qué regla incumple + su modo + severidad (alta/media/baja).
