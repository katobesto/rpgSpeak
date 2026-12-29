// ── Avance de la historia (modo Aventura / RPG) ──────────────────────────────
//
// Dos cadencias:
//   · Turno normal: la escena avanza un paso pequeño con lo que hace el jugador.
//   · Turno de avance: el jugador escribe «Continúa» (o pulsa uno de los botones)
//     y cede la iniciativa. Ahí la historia se mueve hacia el próximo evento.
//
// En un turno de avance no hay acción del jugador que resolver, así que no se
// piden tiradas ni se le dice al modelo «responde a ESTA acción»: esas reglas
// chocarían con la orden de avanzar (ver reasoning-loop.ts).

/** step: «Continúa». strong: botón «Continúa la historia». */
export type StoryAdvance = 'step' | 'strong';

const CONTINUE_RE = /^[\s¡(]*contin(?:[uú]a|uar|[uú]e)(?:\s+(?:con\s+)?la\s+historia)?[\s.!…)]*$/i;
// Arranque del texto que envía el botón «Continúa la historia» (ChatWindow.tsx).
const STRONG_ADVANCE_PREFIX = 'Narrador, fuerza un avance real de la historia.';

export function detectStoryAdvance(message: string): StoryAdvance | null {
  if (message.startsWith(STRONG_ADVANCE_PREFIX)) return 'strong';
  return CONTINUE_RE.test(message.normalize('NFC')) ? 'step' : null;
}

/** Línea del ancla en los turnos normales. */
export const STEADY_PACE_LINE =
  'La historia avanza poco a poco: al terminar tu respuesta algo debe haber cambiado respecto al turno anterior, aunque sea pequeño ' +
  '(una consecuencia, una reacción, un dato nuevo). Un solo paso, nacido de lo que ha hecho el jugador: ni la escena parada ni varios sucesos de golpe. ' +
  'Si pides una [TIRADA:...], ese paso llega con su resultado.';

/** Sustituye en el ancla a «responde a ESTA acción» en los turnos de avance. */
export function buildAdvanceDirective(
  advance: StoryAdvance,
  narratorMode: boolean,
  hasNextEvent: boolean,
): string {
  const target = hasNextEvent
    ? 'hacia el «Próximo destino» de la trama pendiente. Si su disparador ya se cumple, nárralo; si no, acerca la escena a él'
    : 'empujando lo que ya está en marcha (un objetivo, una amenaza, un hilo abierto)';
  const how = narratorMode
    ? 'Si algo quedó a medias, resuélvelo primero. Después haz que ocurra un hecho concreto que cambie la situación: llega alguien, se descubre algo, un personaje toma una decisión.'
    : 'Hazlo con lo que dice tu personaje: una decisión, una propuesta o una información que ponga la escena en movimiento.';
  return (
    `El jugador no hace nada nuevo: te cede la iniciativa para que la historia avance.\n` +
    `Haz avanzar la historia ${advance === 'strong' ? 'de forma sustancial' : 'un paso claro'}, ${target}. ${how}\n` +
    `No te limites a describir el ambiente ni a repetir lo anterior. No hables ni decidas por el jugador, y no saltes horas o días: ` +
    `si la escena ya está agotada, narra el paso natural a la siguiente.`
  );
}
