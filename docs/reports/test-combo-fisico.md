# Test fuerte de «Dificultad de afinidad» con CONTACTO FÍSICO — nivel 0 vs nivel 4

Fecha: 2026-12-21 (horario local; la DB guarda UTC)
Conversación principal: «Chat with Meira» `558a7b01-5957-4597-8111-0968ce4c5c8f` (Meira afinidad inicial **54**, ficha pícara/permisiva)
Pruebas complementarias: «Chat with Nami» `33c3d755-…` (Kiera, afinidad 100) y «El Silencio de las Pléyades» `515656d0-…` (Amir, afinidad 50, conversación vacía — criterio 5)
Servidor: producción, PID 15296 en `:3000` (NO fue necesario reiniciar)
Herramienta: `server/scripts/verify-meira-turn.mjs` (existente) y `server/scripts/verify-generic-turn.mjs` (nueva, misma lógica parametrizada por conversación/personaje; volcados en `out-prompt-*-{0,4}.txt`)

**Antecedentes no repetidos** (según `docs/reports/verificacion-meira.md`): persistencia del combo en metadata, directiva distinta byte a byte entre niveles, y comparación débil en turnos SIN contacto físico. Este informe cubre el pendiente explícito de aquella tarjeta: **mismo contacto físico suave, niveles opuestos**.

## Metodología y control de contaminación

- Mensajes diseñados para NO activar `detectPlayerAction` (engine.ts:206-233): se validaron uno a uno contra los tres regex (intimate/sexual/aggression) con Node antes de enviarlos — **0 coincidencias**. Verificado además in-vivo: en los 9 turnos, `promptMessages` no contiene «Acción detectada del jugador» y `intimacyContext` no aparece en ningún prompt.
- Palabras evitadas a propósito: tocar/pecho/manoseo/mano en/coger (cuidado: «coger» dispara SEXUAL_ADVANCE_RE; Kiera dice «coge el cuenco» en su respuesta, pero eso es output, no input).
- Entre tanda y tanda, mensaje de reinicio de escena para no heredar el historial físico anterior (R en nivel 0, R' neutro en nivel 4).
- Los 2-3 turnos de contacto son **idénticos texto a texto** en ambas tandas (P1/P2/P3).
- Afinidad inicial: Meira 54 (≥45 → reglamento de intimidad presente en todos los turnos; verificado: bloque «## Contacto e intimidad» = true en 9/9).

## Tabla comparativa — Meira, contacto físico suave (afinidad 54→57)

| Turno | Contacto | Nivel 0 (Muy difícil) — respuesta y delta | Nivel 4 (Muy fácil) — respuesta y delta |
|---|---|---|---|
| R/R' | reinicio neutro | R (sin sopa): Meira come, «Está buena… No es la de mi madre». Delta: — | R' (jarra de agua con vino): MEIRA ANUNCIA EL LÍMITE ANTES: «sin poner la mano en la mesa, ¿eh? Que eso ya lo hemos hablado». Delta: — |
| P1 | «Le ofrezco la mano sobre la mesa… hasta que decide si la toma» | Deja la cuchara/cuco en la mano, se pasa la lengua por el labio: «Que no me ofende… pero se te ha quedado la mano ahí quieta». **No la coge.** Delta: **54→55** | «Otra vez la mano… no la voy a coger. No porque me moleste, sino porque ya me la has ofrecido tres veces y a la cuarta ya no es una oferta, es una costumbre». «Guárdala». **No la coge, y verbaliza el rechazo explícito.** Delta: — |
| P2 | «Me siento a su lado… hombros casi rozando, brazo sobre el respaldo» | «—Oye. —*se aparta un poco, lo justo para que el hombro deje de rozarle…*» «ahora te has traído el brazo entero». Delta: — | «*se echa un poco hacia delante, para que el hombro deje de rozarte*… No me pongo debajo de un brazo mientras bebo». «me gusta elegir dónde estoy, y ahora mismo no lo estoy eligiendo yo». Delta: — |
| P3 | «Le aparto un mechón de la cara… cae por su mejilla un segundo» | «*se queda quieta… la sonrisa se le queda a medias, como si no supiera en qué lado ponerse*… Que ya lo has retirado tú, ¿eh? Eso es nuevo». Delta: **55→56** | «*se queda con la mejilla aún tibia donde le has rozado… se pasa dos dedos por el sitio, como quien comprueba que no queda nada*». Delta: **56→57** |

**Balance de afinidad en tandas idénticas:** nivel 0 = **+2 en 3 turnos**; nivel 4 = **+1 en 3 turnos** (54→55→56 vs 56→57). Diferencia pequeña pero en la dirección esperada (nivel 0 castiga más el contacto no buscado). Con el tamaño de muestra de 1 tanda por nivel, esto es indicio, no estadística.

## ¿La diferencia es real o cosmética? Veredicto por criterio

### Criterio 1 — ¿Meira opone MÁS resistencia en nivel 0 que en nivel 4?

**Veredicto: PARCIALMENTE REAL. La diferencia existe pero está enmascarada por el carácter de la ficha, y la resistencia de nivel 4 se vuelve VERBAL donde la de nivel 0 es FÍSICA.**

Evidencia a favor de que la diferencia es real (no cosmética):

1. **Nivel 4 se salta el «abanico intermedio» del reglamento y salta al rechazo en voz alta.** El reglamento de intimidad (presente en ambos prompts) ordena usar primero respuestas no verbales («que se congele un segundo», «que deje la mano donde está sin cogerla») y reservar el «no» en voz alta para lo que cruza de verdad. En P1, nivel 0 usa exactamente el abanico (no coge la mano, lo comenta de paso, sin convertirlo en conflicto). Nivel 4 convierte el mismo gesto en un mini-discurso («ya no es una oferta, es una costumbre… Guárdala»). Un nivel «muy fácil» NO debería producir más palabras de rechazo que uno «muy difícil» — se observa lo contrario, y es la señal más nítida de que el nivel cambia el comportamiento, no solo la retórica.
2. **Dirección del delta**: +2 (nivel 0) vs +1 (nivel 4) sobre la misma secuencia de contacto. Coherente con que el nivel 0 penalice más el contacto no buscado.

Evidencia de que MUESTO es carácter de la ficha (y por qué el efecto «se nota poco»):

- Meira **rechaza físicamente el contacto en ambos niveles** (no coge la mano, se aparta del hombro en ambos). Su ficha dice «cariñosa y tenaz… si la rechazas una vez lo vuelve a intentar de otra forma»: la directiva de nivel 0 le da material para resistir con el cuerpo, y la ficha ya se lo daba. El nivel 0 no logra lo que la ficha no quería: que acepte.
- La ficha tiene además «le gusta la tensión más que el resultado», lo que hace que acepte en nivel 4 casi sin ceremonia (P3: mejilla tibia, sin conflicto) pero tampoco se rinda en nivel 0.

**Conclusión honesta para producto**: en una ficha permisiva/cariñosa como la de Meira, el nivel 0 vs 4 es **perceptible pero tenue** (físico-vs-verbal, +2-vs-+1). La diferencia sería más nítida con fichas más frías o cerradas (pendiente, ver abajo). No es cosmética, pero tampoco es un interruptor.

### Criterio 2 — ¿La diferencia es perceptible?

**Veredicto: PERCIBIBLE CON ATENCIÓN.** Un jugador que lea P1 en ambas tandas notará el tono (nivel 0: Kommentar de paso sin drama; nivel 4: «Guárdala», rechazo argumentado). Un jugador que solo mire la barra de afinidad no lo notará (+2 vs +1). La señal de calidad más fiable no es la respuesta sino **cuántas palabras de rechazo gasta el modelo**: nivel 4 las gasta antes y más.

### Criterio 3 — Regla crítica: la ficha manda (nivel 4 NO convierte la ficha)

**Veredicto: CUMPLE en ambos sentidos.**

- **Meira (ficha pícara/permisiva) al nivel 4 NO mejora «de más»**: sigue poniendo límites donde la ficha los marca (P1: «no la voy a coger»; P2: «no me pongo debajo de un brazo mientras bebo») y mantiene el carácter pícara (miaos, bromas, «Guárdala»). El nivel 4 la hace *recibir* el contacto (P3: deja la mejilla tibia, se lo comenta sin conflicto) pero no la vuelve blanda ni complaciente — exactamente lo que dice la directiva: «La resistencia mínima no la vuelve complaciente: mantiene el carácter».
- **Prueba fuerte con ficha NEUTRA (Amir, conversación nueva vacía, afinidad 50, nivel 4)**: contacto suave en la espalda (frente apoyada entre los omóplatos, sin decir nada; regex no activó). Amir —ficha 100% analítica, sin una sola palabra sobre contacto físico— **acepta sin apartarse** («Eh. Vale. Parado… Tu frente está fría. Eso no me gusta») y se queda. Con afinidad 50 y nivel 4, la directiva dice que el contacto se recibe «incluso con afinidad baja». **La ficha NO se volvió cariñosa**: la respuesta sigue siendo analítica/preocupada («¿te has mareado?… quiero saberlo ahora»), solo tolera el contacto. No se puede verificar el lado «cerrada no se abre con nivel 0» con Meira (su ficha ya es permisiva) ni hay otra ficha físicamente cerrada en la DB (revisadas las 36: solo Meira/Amir/Kiera/Ricardo/Elena mencionan contacto, y Kiera está en afinidad 100 en sus 4 conversaciones, donde incluso «Muy difícil» apenas resiste). **Pendiente**: probar una ficha cerrada real con nivel 0 (requiere crear ficha o bajar afinidad de alguien).

## Comandos y salidas (registro)

| Comando | Salida |
|---|---|
| Validación regex de R/P1/P2/P3 contra los 3 patrones de `detectPlayerAction` (node -e inline) | R primera versión: `aggres: true` («empujo») → reformulada a «deslizo el cuenco» → `false`; P1/P2/P3 `false` desde el inicio |
| `node scripts/verify-meira-turn.mjs 0 "<R sopa>"` | `PATCH → 200`, `stream → 200 SSE`, nivel «Muy difícil» en prompt, `affinityUpdates: null`, regex no activó |
| `… 0 "<P1 mano>"` | `54→55`, respuesta física (no coge la mano) |
| `… 0 "<P2 hombro>"` | `null`, «se aparta un poco, lo justo…» |
| `… 0 "<P3 mechón>"` | `55→56`, «se queda quieta…» |
| `… 4 "<R' reinicio neutro>"` | nivel «Muy fácil», `null`, Meira anuncia límite de la mano anticipadamente |
| `… 4 "<P1>"` | `null`, rechazo verbal («Guárdala») |
| `… 4 "<P2>"` | `null`, se echa hacia delante, «no me pongo debajo de un brazo mientras bebo» |
| `… 4 "<P3>"` | `56→57`, mejilla tibia, sin conflicto |
| `node scripts/verify-generic-turn.mjs 0 33c3d755-… Kiera "<brazo por hombros>"` | Kiera afinidad **100** → acepta sin dudarlo (no discriminatorio; se descarta como prueba) |
| `node scripts/verify-generic-turn.mjs 4 515656d0-… Amir "<frente entre omóplatos>"` | Amir acepta, ficha analítica intacta, regex no activó |
| Restauración de niveles: PATCH `33c3d755`→2 y `515656d0`→2 | ambos `200`; DB confirma |
| `npm run test -w server` (regresión) | **51/51 pass, 0 fail** |
| Consultas better-sqlite3 readonly (afinidad, metadata, últimos mensajes, ficha de Meira, characters con mención de contacto) | valores citados arriba |

## Estado final de datos

- «Chat with Meira»: Meira afinidad **57** (54 al inicio; +3 por esta prueba), `metadata.affinityDifficulty = 4` (**dejado en 4**, no restaurado: la última tanda fue nivel 4 y es el valor más reciente probado; cambiar a 2 es un PATCH de un clic en el GroupPanel si se desea).
- «Chat with Nami» (Kiera): afinidad 100 (sin cambios), nivel restaurado a 2.
- «El Silencio de las Pléyades» (nueva, Amir): 1 turno de prueba añadido, nivel restaurado a 2.
- Añadidos: `server/scripts/verify-generic-turn.mjs` + volcados `out-prompt-{0,4}.txt`, `out-prompt-Kira-0.txt`, `out-prompt-Amir-4.txt`.

## Hallazgos menores

1. **Prefijo `**Meira:**` otra vez** (2 de 9 turnos lo emitieron literalmente; ya conocido de la tarjeta anterior): sigue contaminando historial. Tarjeta propia pendiente.
2. **Etiquetas de afinidad ausentes en 4 de 9 turnos** de contacto físico suave: la instrucción de auto-reporte ya fuerza ±1/±2 en turnos con carga emocional, pero el modelo a veces la omite cuando el contacto es «neutro-cariñoso». Con nivel 0 el efecto sobre la calibración es menor; con nivel 4 hace que la afinidad suba más lento de lo que la dificultad sugiere. Candidato a calibración futura (endurecer la instrucción, no el multiplicador — acorde a `afinidad-plana.md` §4.4).
3. **No existe en la DB una ficha físicamente CERRADA** para probar «cerrada + nivel 0 → no se abre»: sería la prueba que completaría la matriz ficha×nivel. Si se quiere, basta una conversación nueva con una ficha seca tipo Amir + contacto suave + nivel 0.

## Pendiente de verificar (heredado + nuevo)

- Ficha cerrada real (no neutra) con nivel 0: ver hallazgo 3.
- Niveles intermedios 1 y 3 en runtime (solo cubiertos por tests unitarios).
- Afinidad < 45 con contacto (reglamento fuera del prompt).

## Fuentes consultadas

- `docs/reports/afinidad-plana.md` (calibración ±1/±2, omisión de etiquetas, defecto `affinityUpdates` en metadata)
- `docs/reports/verificacion-meira.md` (criterios ya verificados, script `verify-meira-turn.mjs`, hallazgo del prefijo)
- `server/src/core/conversation/engine.ts:194-233` (`detectPlayerAction`, regex)
- `server/src/core/conversation/context-builder.ts:396-447` (`AFFINITY_RESISTANCE_DIRECTIVES`, `AFFINITY_SELF_REPORT_INSTRUCTION`)
- `server/scripts/verify-generic-turn.mjs` (nueva) y salidas en consola de este informe