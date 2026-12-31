// ── Avance de la historia (modo Aventura / RPG) ──────────────────────────────
//
// Tres cadencias:
//   · Turno normal: lo que hace el jugador llega a su consecuencia y mueve la escena.
//   · Empujón: tras varios turnos sin avance (ni evento, ni cambio de lugar), el
//     servidor pide que ocurra algo que cambie la situación. Pedir «avanza» en cada
//     turno no bastaba: el modelo se quedaba en la misma escena para siempre.
//   · Turno de avance: el jugador escribe «Continúa» (o pulsa uno de los botones)
//     y cede la iniciativa. Ahí la historia se mueve hacia el próximo evento.
//
// En un turno de avance no hay acción del jugador que resolver, así que no se
// piden tiradas ni se le dice al modelo «responde a ESTA acción»: esas reglas
// chocarían con la orden de avanzar (ver reasoning-loop.ts).

import type { ImaginationLevel, Message } from '@rpgspeak/shared';

/** step: «Continúa». strong: botón «Continúa la historia». */
export type StoryAdvance = 'step' | 'strong';

const CONTINUE_RE = /^[\s¡(]*contin(?:[uú]a|uar|[uú]e)(?:\s+(?:con\s+)?la\s+historia)?[\s.!…)]*$/i;
// Arranque del texto que envía el botón «Continúa la historia» (ChatWindow.tsx).
const STRONG_ADVANCE_PREFIX = 'Narrador, fuerza un avance real de la historia.';

export function detectStoryAdvance(message: string): StoryAdvance | null {
  if (message.startsWith(STRONG_ADVANCE_PREFIX)) return 'strong';
  return CONTINUE_RE.test(message.normalize('NFC')) ? 'step' : null;
}

/** Turnos seguidos sin avance que se toleran antes del empujón. */
export const PUSH_AFTER_TURNS: Record<ImaginationLevel, number> = { 0: 6, 1: 4, 2: 2, 3: 1 };

/** Respuestas seguidas, contando hacia atrás, en las que la historia no se movió.
 *  Los mensajes sin la marca son anteriores a esta función: ahí se deja de contar. */
export function turnsWithoutProgress(history: Pick<Message, 'role' | 'metadata'>[]): number {
  let turns = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const { role, metadata } = history[i];
    if (role !== 'assistant' || metadata?.aborted) continue;
    if (metadata?.storyProgress !== false) break;
    turns++;
  }
  return turns;
}

const STYLE: Record<ImaginationLevel, string> = {
  0: 'Tono sobrio: mantente fiel a lo establecido, sin sorpresas.',
  1: '',
  2:
    'Sé imaginativo: evita la reacción más previsible y da iniciativa propia a los personajes. ' +
    'Las sorpresas salen de lo ya establecido, no de un misterio nuevo en cada respuesta.',
  3:
    'Sé muy imaginativo: busca la salida menos obvia, personajes que actúan por su cuenta y consecuencias grandes, dentro de la lógica del mundo. ' +
    'Desarrolla las sorpresas que ya has abierto antes de abrir otras.',
};

const TWIST: Record<ImaginationLevel, string> = {
  0: 'El cambio es la consecuencia lógica de lo ya contado, sin giros.',
  1: 'El cambio nace de lo ya contado: una consecuencia pendiente, una decisión de un personaje, una noticia.',
  2: 'Que el jugador no lo vea venir, pero que encaje con lo ya contado: una intención oculta, una consecuencia olvidada, alguien que vuelve.',
  3: 'Que sea un giro audaz que lo altere todo (una traición, una revelación, un peligro que estalla), coherente con lo ya contado.',
};

function target(hasNextEvent: boolean): string {
  return hasNextEvent
    ? 'hacia el «Próximo destino» de la trama pendiente: si su disparador ya se cumple, nárralo; si no, haz que se cumpla o acerca la escena a él'
    : 'empujando lo que ya está en marcha (un objetivo, una amenaza, un hilo abierto)';
}

export interface PaceOptions {
  narratorMode: boolean;
  hasNextEvent: boolean;
  imagination: ImaginationLevel;
}

/** Líneas del ancla en los turnos con acción del jugador. `push` = empujón. */
export function buildPaceDirective(push: boolean, { narratorMode, hasNextEvent, imagination }: PaceOptions): string {
  const pace = push
    ? `La escena lleva varios turnos en el mismo punto: en esta respuesta la historia da un paso grande. ` +
      `Resuelve primero, en pocas líneas, la acción del jugador. Después ` +
      (narratorMode
        ? 'haz que ocurra algo que cambie la situación, '
        : 'haz que lo que dice tu personaje cambie la situación (una decisión, una revelación, una urgencia), ') +
      `${target(hasNextEvent)}. ${TWIST[imagination]} ` +
      `En este turno esto manda sobre mantener el foco en el momento o dejar la escena abierta. No hables ni decidas por el jugador. ` +
      `Si la acción exige una [TIRADA:...], pídela y deja el cambio para después del resultado.`
    : `La historia avanza en cada respuesta: lo que hace el jugador llega aquí mismo a su consecuencia y deja la situación en un punto distinto. ` +
      `Si su acción lo lleva a otro lugar o hacia un evento, nárralo hasta que llegue: no te quedes en los preparativos. ` +
      `Si su acción es pasiva (mirar, beber, esperar, callar), el mundo se mueve por su cuenta: alguien hace o descubre algo; que no se limiten a comentar lo que hace el jugador. ` +
      `Si pides una [TIRADA:...], ese avance llega con su resultado.`;
  return [pace, STYLE[imagination]].filter(Boolean).join('\n');
}

/** Sustituye en el ancla a «responde a ESTA acción» en los turnos de avance. */
export function buildAdvanceDirective(
  advance: StoryAdvance,
  { narratorMode, hasNextEvent, imagination }: PaceOptions,
): string {
  const how = narratorMode
    ? 'Si algo quedó a medias, resuélvelo primero. Después haz que ocurra un hecho concreto que cambie la situación.'
    : 'Hazlo con lo que dice tu personaje: una decisión, una propuesta o una información que ponga la escena en movimiento.';
  return [
    `El jugador no hace nada nuevo: te cede la iniciativa para que la historia avance.`,
    `Haz avanzar la historia ${advance === 'strong' ? 'de forma sustancial' : 'un paso claro'}, ${target(hasNextEvent)}. ${how} ${TWIST[imagination]}`,
    `No te limites a describir el ambiente ni a repetir lo anterior. No hables ni decidas por el jugador. ` +
      `Si la escena ya está agotada, narra el paso a la siguiente; no saltes horas o días salvo que el próximo destino lo pida.`,
    STYLE[imagination],
  ].filter(Boolean).join('\n');
}
