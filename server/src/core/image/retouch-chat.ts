import type { ChatMessage, ImageChatChange, ImageChatEntry } from '@rpgspeak/shared';

// ── Fragmentos ───────────────────────────────────────────────────────────────
// El modelo no reescribe el prompt: señala qué fragmentos numerados cambia. Con
// prompts de 2.000 caracteres, copiarlo entero en cada turno hacía que un modelo
// local fuera perdiendo detalles y dejara frases que contradecían lo pedido.

interface Fragment { text: string; tail: string }

function splitPrompt(prompt: string): Fragment[] {
  const fragments: Fragment[] = [];
  // Corta tras coma, punto y coma, barra, salto de línea o fin de frase; no en «1.5»
  for (const [, text, tail] of prompt.trim().matchAll(/([^\s,;|](?:[^,;|\n.]|\.(?!\s|$))*)([\s,;|.]*)/g)) {
    const trimmed = text.trimEnd();
    fragments.push({ text: trimmed, tail: text.slice(trimmed.length) + tail });
  }
  return fragments;
}

const joinFragments = (fragments: Fragment[]) =>
  fragments.map((f, i) => f.text + (f.tail || (i < fragments.length - 1 ? ', ' : ''))).join('').replace(/[\s,;|]+$/, '');

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const isSectionEnd = (tail: string) => /[|\n]/.test(tail);

/** A, B… Z, AA, AB… Con números, el modelo las confundía con los fragmentos. */
const sectionName = (index: number): string =>
  (index >= 26 ? String.fromCharCode(64 + Math.floor(index / 26)) : '') + String.fromCharCode(65 + (index % 26));

function applyEdits(prompt: string, edits: string, sections = ''): { prompt: string; changes: ImageChatChange[] } {
  const fragments = splitPrompt(prompt);
  const replaced = new Map<number, string | null>();
  const added = new Map<number, string[]>();

  const removedSections = new Set([...sections.matchAll(/^\W*(?:section\s+)?([A-Z]{1,2})\b.*\bDELETE\b/gim)].map((m) => m[1].toUpperCase()));
  let section = 0;
  const sectionOf = fragments.map((f) => sectionName(isSectionEnd(f.tail) ? section++ : section));
  // Un prompt sin secciones es una sola: borrarla dejaría la imagen sin prompt
  if (section > 0) sectionOf.forEach((name, i) => { if (removedSections.has(name)) replaced.set(i, null); });

  // Algunos modelos encadenan varios cambios en una línea: «7: smiling 13: sitting»
  for (const line of edits.replace(/\s(?=\+?\d{1,3}(?:\s*-\s*\d{1,3})?:\s)/g, '\n').split('\n')) {
    const match = line.trim().match(/^[-*\s]*(\+?)\s*\[?(\d+)\]?(?:\s*-\s*\[?(\d+)\]?)?\s*[:=]\s*(.*)$/);
    if (!match) continue;
    const from = Number(match[2]) - 1;
    let to = match[3] ? Number(match[3]) - 1 : from;
    // Un rango no pasa de su sección: al quitar a un personaje, el modelo a veces
    // seguía hasta el final y se llevaba también el escenario y el estilo
    for (let i = from; i < to; i++) if (fragments[i] && isSectionEnd(fragments[i].tail)) to = i;
    const text = match[4].trim().replace(/^[+"“]+|["”]+$/g, '').replace(/[\s,;|.]+$/, '');
    if (match[1]) {
      // +0 añade al principio
      if (text && from >= -1 && from < fragments.length) added.set(from, [...(added.get(from) ?? []), text]);
      continue;
    }
    if (/^\W*(none|same|unchanged|keep|edit)\W*$/i.test(text)) continue;
    if (from < 0 || to < from || to >= fragments.length || replaced.get(from) === null) continue;
    const removed = !text || /^\W*(delete|remove)d?\W*$/i.test(text) || /\bDELETE$/.test(text);
    for (let i = from; i <= to; i++) replaced.set(i, !removed && i === from ? text : null);
  }

  const result: Fragment[] = [];
  const changes: ImageChatChange[] = [];
  const add = (index: number) => {
    for (const text of added.get(index) ?? []) {
      const previous = result[result.length - 1];
      result.push({ text, tail: previous?.tail || ', ' });
      if (previous) previous.tail = ', ';
      changes.push({ before: null, after: text });
    }
  };
  add(-1);
  fragments.forEach((fragment, i) => {
    const next = replaced.has(i) ? replaced.get(i)! : fragment.text;
    // Repetir el fragmento con otros guiones o mayúsculas no es un cambio
    const same = next !== null && plain(next) === plain(fragment.text);
    if (!same) changes.push({ before: fragment.text, after: next });
    if (next) result.push({ text: same ? fragment.text : next, tail: fragment.tail });
    else {
      // Al quitar el último fragmento de una sección se conserva su separador
      const previous = result[result.length - 1];
      if (previous && isSectionEnd(fragment.tail) && !isSectionEnd(previous.tail)) previous.tail = fragment.tail;
    }
    add(i);
  });
  return { prompt: joinFragments(result), changes };
}

// ── Conversación ─────────────────────────────────────────────────────────────

const RULES =
  `You are an art director helping the user refine an image of a scene from their roleplay story. You talk with the user in a chat and maintain the prompt that an AI image generator will receive.\n\n` +
  `THE CONVERSATION:\n` +
  `- Talk to the user ONLY in natural Spanish from Spain, briefly (1 to 4 sentences), like a colleague discussing the image. Never add a translation.\n` +
  `- If the user asks a question, or for ideas or your opinion: answer, propose, and leave the prompt alone until they choose.\n` +
  `- If the user asks for a change or accepts an idea: say concretely what you are changing, and nothing beyond it. An assistant will apply to the prompt exactly what you say here.\n` +
  `- The user generates the image with a button, not you. You only see an image when the user shows it to you: never claim to have seen one otherwise.\n` +
  `- When the user shows you an image, look at it carefully and give your honest opinion: what works, what does not match the prompt it was generated with (it comes with the image) or the scene, anatomy or composition flaws, and one or two concrete improvements. Leave the prompt alone until they decide.\n\n` +
  `LIMIT: never sexualize children, teenagers, students or anyone who looks underage (underwear, nudity, suggestive poses). If asked, refuse briefly with <intent>TALK</intent>.\n\n` +
  `EXAMPLES:\n` +
  `User: «quita al mago y que el caballero esté dormido»\n` +
  `<intent>CHANGE</intent>\n<reply>Hecho: fuera el mago, y el caballero duerme en la hierba con el gesto tranquilo. ¿Le dejo la espada al lado?</reply>\n\n` +
  `User: «¿cómo lo harías más triste?»\n` +
  `<intent>TALK</intent>\n<reply>Se me ocurren dos cosas: que llueva sobre la pradera, o que el caballero esté de rodillas con la espada caída. ¿Cuál te convence más?</reply>`;

const FORMAT =
  `Answer in exactly this format:\n` +
  `<intent>TALK if the user asks a question or wants ideas or an opinion, CHANGE if they ask for a change or accept a proposal</intent>\n` +
  `<reply>your message, only in Spanish</reply>`;

/** Al enseñar una imagen se añade su prompt: puede no ser el vigente, y sin él el
 *  modelo no puede juzgar si la imagen cumple lo que se pidió. */
const turnText = (turn: ImageChatEntry) =>
  turn.imagePrompt
    ? `${turn.content}\n\n[The attached image was generated with this prompt:\n${turn.imagePrompt}]`
    : turn.content;

function numberFragments(prompt: string): string {
  let section = 0;
  return splitPrompt(prompt).map((f, i, all) => {
    const starts = i === 0 || isSectionEnd(all[i - 1].tail);
    return `${starts ? `[SECTION ${sectionName(section++)}]\n` : ''}${i + 1}: ${f.text}`;
  }).join('\n');
}

/** Segundo paso: aplica al prompt lo acordado en la conversación. Va aparte porque un
 *  modelo local que conversa y edita a la vez cuenta cambios que luego no hace. Con
 *  `isReview` busca restos de lo antiguo en un prompt ya editado. */
export function buildRetouchEdit(prompt: string, history: ImageChatEntry[], reply: string, isReview = false): ChatMessage[] {
  const talk = [...history.slice(-5), { role: 'assistant' as const, content: reply }]
    .map((turn) => `${turn.role === 'user' ? 'USER' : 'DIRECTOR'}: ${turn.content}`)
    .join('\n');
  return [{
    role: 'user',
    content:
      (isReview
        ? `The prompt of an AI image was just edited to apply the LAST change agreed in this conversation. Find the leftovers: fragments that still describe the old version or contradict the change. Usually there are few or none.\n\n`
        : `You edit the prompt of an AI image. Apply the LAST change agreed in this conversation, and only that one: earlier changes are already in the prompt.\n\n`) +
      `CONVERSATION:\n${talk}\n\n` +
      `PROMPT, BY NUMBERED FRAGMENTS:\n${numberFragments(prompt)}\n\n` +
      `RULES:\n` +
      (isReview
        ? ''
        : `- First decide for each SECTION (there is one line per letter, not per fragment): KEEP, EDIT or DELETE. DELETE a section only if it describes a person or object the user asked to remove. Setting, light and style sections are never deleted.\n` +
          `- Then list the fragments that change in the EDIT sections.\n`) +
      `- List only the fragments that change, one per line. Everything not listed stays as it is.\n` +
      `- The same trait is usually described in several fragments (mouth, expression, eyes, pose, hands, clothing, light, mood, framing): replace every one that contradicts the change, including framing fragments that still mention someone removed.\n` +
      `- Never remove or alter anything the user did not ask about. To add a garment, extend the clothing fragment.\n` +
      `- Write in ENGLISH, describing the final image directly: never "now", "instead of", "no longer", "without".\n\n` +
      `EXAMPLE. Prompt:\n[SECTION A]\n1: a knight in silver armor\n2: jaw clenched in fury\n3: standing with sword raised\n4: burning eyes full of hate\n[SECTION B]\n5: on the left\n6: an old wizard\n[SECTION C]\n7: a sunny meadow\n8: both characters in frame\n` +
      `Change: remove the wizard, the knight is asleep. Answer:\n` +
      (isReview ? '' : `<sections>\nA (knight): EDIT\nB (wizard): DELETE\nC (meadow): EDIT\n</sections>\n`) +
      `<edits>\n2: relaxed peaceful face\n3: lying asleep on the grass\n4: eyes closed\n${isReview ? '5-6: DELETE\n' : ''}8: a single character in frame\n</edits>\n\n` +
      `Answer in that format. Edits can be "7: new text", "9: DELETE", "12-15: DELETE", "+20: new fragment added after 20", or only NONE if nothing has to change.` +
      (isReview ? '' : `\nOnly if the prompt is not in English, or the user wants a completely different image, answer <prompt>the complete new prompt in English</prompt> instead.`),
  }];
}

/** Une los cambios de la revisión con los anteriores: A→B y B→C se cuentan como A→C. */
export function mergeChanges(first: ImageChatChange[], second: ImageChatChange[]): ImageChatChange[] {
  const merged = first.map((change) => ({ ...change }));
  for (const change of second) {
    const earlier = change.before === null ? undefined : merged.find((c) => c.after === change.before);
    if (earlier) earlier.after = change.after;
    else merged.push(change);
  }
  return merged.filter((c) => c.before !== c.after);
}

/** Mensajes para el LLM. El prompt vigente va en el último turno, no en el historial:
 *  el usuario puede haberlo editado a mano y solo cuenta la versión actual.
 *  `shownImage` (data URL) acompaña al último turno en que se enseñó una imagen, para
 *  poder seguir hablando de ella. */
export function buildRetouchMessages(sceneContext: string, currentPrompt: string, history: ImageChatEntry[], shownImage?: string): ChatMessage[] {
  const last = history[history.length - 1];
  const imageTurn = shownImage ? history.map((t) => !!t.imageUrl).lastIndexOf(true) : -1;
  const imagesOf = (index: number) => (index === imageTurn ? { images: [shownImage!] } : {});
  return [
    {
      role: 'system',
      content: `${RULES}\n\nSTORY CONTEXT (to understand who and what is in the scene; do not add things from here unless asked):\n${sceneContext}`,
    },
    ...history.slice(0, -1).map((turn, i) => ({ role: turn.role, content: turnText(turn), ...imagesOf(i) })),
    {
      role: 'user',
      ...imagesOf(history.length - 1),
      content: `CURRENT IMAGE PROMPT:\n${currentPrompt}\n\nUSER MESSAGE:\n${last ? turnText(last) : ''}\n\n${FORMAT}`,
    },
  ];
}

const tag = (text: string, name: string) =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)(?:</${name}|$)`, 'i'))?.[1].trim();

const withoutThinking = (output: string) => output.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/** Respuesta de la conversación. Tolera etiquetas sin cerrar; sin formato se trata como
 *  charla, que no toca el prompt. */
export function parseRetouchReply(output: string): { reply: string; wantsChange: boolean } {
  const text = withoutThinking(output);
  const reply = tag(text, 'reply') ?? text.replace(/<intent>[\s\S]*?(<\/intent>?|$)/gi, '').replace(/<\/?reply>?/gi, '').trim();
  return { reply, wantsChange: /\bchange\b/i.test(tag(text, 'intent') ?? '') };
}

/** Aplica los cambios del segundo paso. `prompt` es null si no cambia nada. */
export function parseRetouchEdit(output: string, currentPrompt: string): { prompt: string | null; changes: ImageChatChange[] } {
  const text = withoutThinking(output);
  const rewritten = tag(text, 'prompt')?.replace(/^```\w*\s*\n?|\n?```$/g, '').trim();
  if (rewritten && rewritten !== currentPrompt.trim()) return { prompt: rewritten, changes: [] };
  const { prompt, changes } = applyEdits(currentPrompt, tag(text, 'edits') ?? '', tag(text, 'sections'));
  return changes.length && prompt ? { prompt, changes } : { prompt: null, changes: [] };
}
