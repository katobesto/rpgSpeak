// ── Acciones sugeridas al jugador (modo Aventura / RPG) ──────────────────────
//
// Con el modo RPG activo, el modelo cierra cada respuesta con un bloque markdown
// ```acciones con entre 2 y 5 caminos posibles. El motor lo extrae del texto ANTES de
// cualquier otro análisis y lo guarda en `metadata.suggestedActions`: así no
// llega al historial, ni a los resúmenes, ni a la voz. El cliente lo pinta como
// botones y, al pulsar uno, envía ese texto como un mensaje normal del jugador.

import type { ImaginationLevel } from '@rpgspeak/shared';

export const MAX_ACTION_CHOICES = 5;
const MAX_ACTION_LENGTH = 240;

const BOLDNESS: Record<ImaginationLevel, string> = {
  0: '',
  1: '',
  2: ' Otra puede ser atrevida o poco obvia.',
  3: ' Otra debe ser audaz o insólita.',
};

/** Bloque del footer. Solo se inyecta en modo aventura. */
export function buildActionChoicesBlock(nextEvent: boolean, imagination: ImaginationLevel): string {
  return `## Acciones sugeridas al jugador\n` +
  `Cuando termines tu respuesta, y después de los marcadores técnicos si los hay, añade SIEMPRE este bloque markdown con entre 2 y 5 acciones que el jugador podría hacer a continuación, tantas como caminos reales ofrezca la escena:\n` +
  '```acciones\n' +
  `- Intento rodear al monstruo sin hacer ruido\n` +
  `- Voy hacia el árbol y trepo para ver mejor\n` +
  `- Pido ayuda a mi compañero y atacamos juntos\n` +
  '```\n' +
  `Las del ejemplo solo muestran el formato: escribe las que nazcan de lo que acaba de ocurrir en ESTA escena. ` +
  `Habla por el jugador, en primera persona («Intento…», «Voy…», «Le pregunto…»; nunca «Atacar» ni «Atacas»), en una sola frase breve y sin adelantar el resultado. ` +
  `Que sean caminos realmente distintos entre sí y posibles con lo que el jugador tiene y sabe.\n` +
  `La PRIMERA tiene que llevar a un avance real de la historia, y si puedes también la segunda: ` +
  (nextEvent
    ? `ponerse en marcha hacia el «Próximo destino» de la trama pendiente (ir a donde ocurre, buscar a quien interviene o hacer lo que lo dispara), aunque suponga dejar esta escena`
    : `irse a otro lugar, ir a por el objetivo pendiente o afrontar lo que se está evitando`) +
  `. Escríbela como una acción más, sin desvelar lo que pasará.${BOLDNESS[imagination]}\n` +
  `El sistema extrae el bloque y lo muestra como botones: no forma parte de la narración ni del diálogo, así que las reglas de formato, voz y cierre no se le aplican, y no lo menciones en el texto. ` +
  `Única excepción: si terminas pidiendo una [TIRADA:...] o el jugador muere, no lo añadas.`;
}

/** Recordatorio para el ancla, en la posición de máxima atención. Nombra el destino:
 *  sin él, el modelo solo proponía seguir charlando en la misma escena. */
export function buildActionChoicesReminder(next: { trigger: string; location?: string | null } | null): string {
  const goal = next
    ? `ponerse en marcha hacia el próximo destino (${[next.location?.trim(), next.trigger.trim()].filter(Boolean).join(' — ')})`
    : 'hacer avanzar la historia de verdad';
  return `Al final de todo, cierra con el bloque \`\`\`acciones con entre 2 y 5 acciones posibles del jugador, en primera persona («Subo…», nunca «Subir»; salvo si pides una [TIRADA:...] o el jugador muere). La primera debe ${goal}.`;
}

// El cierre es opcional: una respuesta cortada por límite de tokens lo pierde.
const ACTION_BLOCK_RE = /(?:^|\n)[ \t]*```[ \t]*acciones\b[^\n]*(?:\n([\s\S]*?))?(?:\n?[ \t]*```|$)/gi;
const LIST_ITEM_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const TECHNICAL_LINE_RE = /^\s*\[[A-ZÁÉÍÓÚ_]+(?::[^\]]*)?\]\s*$/i;

function cleanItem(raw: string): string {
  return raw
    .replace(/\*\*|__|`/g, '')
    .trim()
    .replace(/^["«“”]+|["»“”]+$/g, '')
    .trim();
}

/** Separa el bloque de acciones del resto de la respuesta. Los marcadores
 *  técnicos que el modelo haya metido dentro del bloque se devuelven al texto
 *  para que el motor los procese como siempre. */
export function extractActionChoices(text: string): { content: string; actions: string[] } {
  let actions: string[] = [];
  let found = false;
  const content = text.replace(ACTION_BLOCK_RE, (_match, body: string | undefined) => {
    found = true;
    const lines = (body ?? '').split('\n');
    const items = lines
      .map((line) => cleanItem(LIST_ITEM_RE.exec(line)?.[1] ?? ''))
      .filter((item) => item.length > 0 && item.length <= MAX_ACTION_LENGTH);
    if (items.length > 0) actions = [...new Set(items)].slice(0, MAX_ACTION_CHOICES);
    const tags = lines.filter((line) => TECHNICAL_LINE_RE.test(line));
    return tags.length > 0 ? `\n${tags.join('\n')}` : '';
  });
  return found ? { content: content.trimEnd(), actions } : { content: text, actions };
}
