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
  `## Notas del jugador entre paréntesis (OOC)\n` +
  `Lo que el jugador escribe entre paréntesis simples ( … ) es una nota fuera de personaje solo para ti: su ` +
  `pensamiento interno o una indicación para guiar la escena, no algo que diga o haga en la ficción. Ningún ` +
  `personaje lo oye, lo menciona ni lo da por sabido, y no cambia la afinidad. Úsalo en silencio para orientar ` +
  `el tono y el rumbo: ante «(en el fondo estoy enamorado de ella)», ella no se entera; como mucho, la escena ` +
  `respira esa tensión desde fuera.`;

/**
 * Recordatorio corto, inyectado SOLO cuando el último mensaje del jugador
 * lleva una nota OOC — la convención completa vive en el prefijo estático
 * (OOC_CONVENTION_BLOCK) y en conversaciones largas se diluye frente a todo lo
 * añadido después. Se repite aquí, pegado al mensaje que la necesita, para que
 * no pierda autoridad frente al resto del contexto.
 */
export const OOC_REMINDER_BLOCK =
  `El mensaje del jugador lleva una nota OOC entre paréntesis: es solo para ti. Ningún personaje la oye ni ` +
  `reacciona a ella; úsala en silencio para orientar el tono o el rumbo.`;
