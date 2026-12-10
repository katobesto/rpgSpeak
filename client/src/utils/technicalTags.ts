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
const TECHNICAL_TAG_RE = /\[(?:AFINIDAD|UBICACI[OÓ]N|LOCATION):[^\]\n]*\]/gi;

export function stripTechnicalTagsForDisplay(content: string): string {
  return content
    .replace(TECHNICAL_TAG_RE, '')
    .replace(/[ \t]+\n/g, '\n') // espacios huérfanos antes del salto
    .replace(/\n{3,}/g, '\n\n') // doble salto que deja la etiqueta entre párrafos
    .replace(/^\s+/, '') // etiqueta emitida como cabecera
    .replace(/\s+$/, '');
}
