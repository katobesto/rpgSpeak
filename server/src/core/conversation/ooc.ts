// ── Notas OOC (out-of-character) del jugador ─────────────────────────────────
//
// Convención: el texto que el jugador escribe entre PARÉNTESIS SIMPLES es una
// nota "fuera de personaje" — un canal de dirección dirigido SOLO a la IA, no a
// los personajes. Sirve para expresar el pensamiento privado del jugador o para
// corregir la deriva argumental sin que ello:
//   · lo perciban o conozcan los personajes,
//   · altere la afinidad o cree memorias,
//   · se cristalice como hecho en los resúmenes o el índice de contexto.
//
// Por eso el paréntesis se retira de la copia del mensaje que ven los
// analizadores (afinidad, memoria, detección de acciones) y de los generadores
// de resumen / índice. La IA principal SÍ lo recibe (en el mensaje íntegro del
// historial) e interpreta la nota según el bloque de convención del prompt.
// La moderación NSFW es la única excepción: examina el mensaje íntegro para que
// no se pueda usar el paréntesis como vía de evasión.

/** Un solo nivel de anidamiento basta para el chat; el flag global captura
 *  varias notas en el mismo mensaje. Requiere paréntesis cerrado. */
const OOC_RE = /\([^()]*\)/g;

/** Devuelve el mensaje sin las notas OOC (paréntesis y su contenido), con los
 *  espacios sobrantes colapsados. Si el mensaje era SOLO una nota OOC, devuelve
 *  cadena vacía. */
export function stripOocNotes(text: string): string {
  return text.replace(OOC_RE, ' ').replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;:!?])/g, '$1').trim();
}

/** true si el mensaje contiene al menos una nota OOC. */
export function hasOocNote(text: string): boolean {
  OOC_RE.lastIndex = 0;
  return OOC_RE.test(text);
}

/** Bloque estático (cacheable) que explica la convención OOC a la IA. Se inyecta
 *  en el mensaje de sistema en todos los modos. */
export const OOC_CONVENTION_BLOCK =
  `## NOTAS DEL JUGADOR ENTRE PARÉNTESIS — SOLO PARA TI (OOC)\n` +
  `El texto entre paréntesis simples ( … ) es una nota del jugador dirigida solo a ti como director: su ` +
  `pensamiento, una intención o una indicación para la escena. No es algo que su personaje diga o haga.\n` +
  `- Los personajes no oyen ni ven el paréntesis: no reaccionan a él, no lo mencionan, no lo dan por sabido.\n` +
  `- No cambia la afinidad ni las relaciones. Úsalo para orientar el tono con sutileza, sin delatarlo.\n` +
  `- Lo que el jugador quiere que su personaje diga o haga de verdad lo escribe SIN paréntesis.`;

/**
 * Recordatorio corto, inyectado SOLO cuando el último mensaje del jugador
 * lleva una nota OOC — la convención completa vive en el prefijo estático
 * (OOC_CONVENTION_BLOCK) y en conversaciones largas se diluye frente a todo lo
 * añadido después. Se repite aquí, pegado al mensaje que la necesita, para que
 * no pierda autoridad frente al resto del contexto.
 */
export const OOC_REMINDER_BLOCK =
  `## RECORDATORIO — el mensaje del jugador lleva una nota OOC entre paréntesis\n` +
  `Ese texto entre paréntesis es SOLO para ti, el director. Ningún personaje lo oye, lo ve, ni reacciona a él ` +
  `de ninguna forma — ni lo menciona, ni pregunta por ello, ni actúa como si el jugador lo hubiera dicho en voz ` +
  `alta. Ignóralo en la ficción exactamente como si nunca se hubiera escrito; úsalo solo tú, en silencio, para ` +
  `orientar el tono o el rumbo de la escena.`;
