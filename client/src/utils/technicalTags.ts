/**
 * Marcadores TÉCNICOS que el modelo emite al final de su respuesta y que el
 * servidor parsea y borra antes de persistir el mensaje ([AFINIDAD:…],
 * [UBICACION:…]/[LOCATION:…]).
 *
 * Mientras el turno se está generando, los tokens llegan crudos al store, así que
 * el mensaje se pinta con las etiquetas dentro hasta que llega el evento `done`
 * con el contenido limpio (≈2 s en la QA-C). Se suprimen en el RENDER y no en
 * `onToken`: así no se altera el texto que el store podría reenviar al servidor.
 */
const TECHNICAL_TAG_RE = /\[(?:AFINIDAD|UBICACI[OÓ]N|LOCATION|EVENT[OA]?[_ ]?OCURRID[OA]):[^\]\n]*\]/gi;

/** Bloque ```acciones del modo RPG: llega al final y el servidor lo convierte en
 *  `metadata.suggestedActions`. Aquí solo se oculta mientras se genera. */
const ACTION_BLOCK_RE = /(?:^|\n)[ \t]*```[ \t]*acciones\b[\s\S]*?(?:\n[ \t]*```|$)/gi;
/** Apertura a medio llegar ("```acc"), para que no parpadee durante el streaming. */
const PARTIAL_ACTION_FENCE_RE = /(?:^|\n)[ \t]*(?:`{1,2}|```[ \t]*(?:a|ac|acc|acci|accio|accion|accione)?)$/i;

export function stripActionBlock(content: string, streaming = false): string {
  const out = content.replace(ACTION_BLOCK_RE, '');
  return streaming ? out.replace(PARTIAL_ACTION_FENCE_RE, '') : out;
}

export function stripTechnicalTagsForDisplay(content: string, streaming = false): string {
  return stripActionBlock(content, streaming)
    .replace(TECHNICAL_TAG_RE, '')
    .replace(/[ \t]+\n/g, '\n') // espacios huérfanos antes del salto
    .replace(/\n{3,}/g, '\n\n') // doble salto que deja la etiqueta entre párrafos
    .replace(/^\s+/, '') // etiqueta emitida como cabecera
    .replace(/\s+$/, '');
}
