// Conversación de «Retocar» de bzComfy: el LLM charla en español sobre la imagen y
// mantiene el prompt en inglés. Portado de rpgSpeak (server/src/core/image/retouch-chat.ts)
// y adaptado a bzComfy: mismo algoritmo de fragmentos, sin tipos compartidos.

// ── Fragmentos ───────────────────────────────────────────────────────────────
// El modelo no reescribe el prompt: señala qué fragmentos numerados cambia. Con
// prompts de 2.000 caracteres, copiarlo entero en cada turno hacía que un modelo
// local fuera perdiendo detalles y dejara frases que contradecían lo pedido.

/** @typedef {{ text: string, tail: string }} Fragment */
/** @typedef {{ before: string | null, after: string | null }} Change */
/** @typedef {{ role: 'user' | 'assistant', content: string, imageUrl?: string, imagePrompt?: string, prompt?: string, changes?: Change[] }} Entry */

/** @param {string} prompt @returns {Fragment[]} */
function splitPrompt(prompt) {
  /** @type {Fragment[]} */
  const fragments = [];
  // Corta tras coma, punto y coma, barra, salto de línea o fin de frase; no en «1.5»
  for (const [, text, tail] of prompt.trim().matchAll(/([^\s,;|](?:[^,;|\n.]|\.(?!\s|$))*)([\s,;|.]*)/g)) {
    const trimmed = text.trimEnd();
    fragments.push({ text: trimmed, tail: text.slice(trimmed.length) + tail });
  }
  return fragments;
}

/** @param {Fragment[]} fragments */
const joinFragments = (fragments) =>
  fragments.map((f, i) => f.text + (f.tail || (i < fragments.length - 1 ? ', ' : ''))).join('').replace(/[\s,;|]+$/, '');

/** @param {string} text */
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** @param {string} tail */
const isSectionEnd = (tail) => /[|\n]/.test(tail);

/** A, B… Z, AA, AB… Con números, el modelo las confundía con los fragmentos. */
/** @param {number} index */
const sectionName = (index) =>
  (index >= 26 ? String.fromCharCode(64 + Math.floor(index / 26)) : '') + String.fromCharCode(65 + (index % 26));

/** @param {string} prompt @param {string} edits @param {string} [sections] */
function applyEdits(prompt, edits, sections = '') {
  const fragments = splitPrompt(prompt);
  /** @type {Map<number, string | null>} */
  const replaced = new Map();
  /** @type {Map<number, string[]>} */
  const added = new Map();

  const removedSections = new Set(
    [...sections.matchAll(/^\W*(?:section\s+)?([A-Z]{1,2})\b.*\bDELETE\b/gim)].map((m) => m[1].toUpperCase()),
  );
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

  /** @type {Fragment[]} */
  const result = [];
  /** @type {Change[]} */
  const changes = [];
  /** @param {number} index */
  const add = (index) => {
    for (const text of added.get(index) ?? []) {
      const previous = result[result.length - 1];
      result.push({ text, tail: previous?.tail || ', ' });
      if (previous) previous.tail = ', ';
      changes.push({ before: null, after: text });
    }
  };
  add(-1);
  fragments.forEach((fragment, i) => {
    const next = replaced.has(i) ? replaced.get(i) : fragment.text;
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

const RULES_GENERATE =
  `You are an art director helping the user refine the prompt of an image they are generating with an AI image generator (ComfyUI). You talk with the user in a chat and maintain the prompt that the generator will receive. The prompt describes a whole image from scratch.\n\n` +
  `THE CONVERSATION:\n` +
  `- Talk to the user ONLY in natural Spanish from Spain, briefly (1 to 4 sentences), like a colleague discussing the image. Never add a translation.\n` +
  `- If the user asks a question, or for ideas or your opinion: answer, propose, and leave the prompt alone until they choose.\n` +
  `- If the user asks for a change or accepts an idea: say concretely what you are changing, and nothing beyond it. An assistant will apply to the prompt exactly what you say here.\n` +
  `- The user generates the image with a button, not you. You only see an image when the user shows it to you: never claim to have seen one otherwise.\n` +
  `- When the user shows you an image, look at it carefully and give your honest opinion: what works, what does not match the prompt it was generated with (it comes with the image), anatomy or composition flaws, and one or two concrete improvements. Leave the prompt alone until they decide.\n\n` +
  `LIMIT: never sexualize children, teenagers, students or anyone who looks underage (underwear, nudity, suggestive poses). If asked, refuse briefly with <intent>TALK</intent>.\n\n` +
  `EXAMPLES:\n` +
  `User: «quita al mago y que el caballero esté dormido»\n` +
  `<intent>CHANGE</intent>\n<reply>Hecho: fuera el mago, y el caballero duerme en la hierba con el gesto tranquilo. ¿Le dejo la espada al lado?</reply>\n\n` +
  `User: «¿cómo lo harías más triste?»\n` +
  `<intent>TALK</intent>\n<reply>Se me ocurren dos cosas: que llueva sobre la pradera, o que el caballero esté de rodillas con la espada caída. ¿Cuál te convence más?</reply>`;

// Modo edición (Qwen Image Edit y similares): la imagen ya existe y el texto que se
// mantiene es la instrucción de cambio que recibe el editor junto a ella, no la
// descripción de una imagen nueva.
const RULES_EDIT =
  `You are an art director helping the user refine the edit instruction of an EXISTING image, edited with an AI image editor (Qwen Image Edit in ComfyUI). You talk with the user in a chat and maintain the instruction that the editor will receive together with that image.\n\n` +
  `THE TASK: the editor keeps the whole image and only applies what the instruction asks for. So the instruction says ONLY what to change, in a short imperative sentence in English (for example «change the dress to dark red, keep the face and the pose»). It is never a description of a whole image from scratch: what does not change is not repeated.\n\n` +
  `THE CONVERSATION:\n` +
  `- Talk to the user ONLY in natural Spanish from Spain, briefly (1 to 4 sentences), like a colleague discussing the image. Never add a translation.\n` +
  `- The image to edit is always attached to the conversation: look at it before answering and talk about what you actually see in it.\n` +
  `- If the user asks a question, or for ideas or your opinion: answer, propose, and leave the instruction alone until they choose.\n` +
  `- If the user asks for a change or accepts an idea: say concretely what you are changing, and nothing beyond it. An assistant will apply to the instruction exactly what you say here.\n` +
  `- The user generates the edited image with a button, not you.\n` +
  `- When the user shows you a new image (the result of an edit), say honestly whether the change is there and what still does not match. Leave the instruction alone until they decide.\n\n` +
  `LIMIT: never sexualize children, teenagers, students or anyone who looks underage (underwear, nudity, suggestive poses). If asked, refuse briefly with <intent>TALK</intent>.\n\n` +
  `EXAMPLES:\n` +
  `User: «que lleve un vestido rojo»\n` +
  `<intent>CHANGE</intent>\n<reply>Hecho: cambio el vestido a rojo oscuro y dejo el resto como está. ¿Le añado guantes a juego?</reply>\n\n` +
  `User: «¿cómo lo harías más triste?»\n` +
  `<intent>TALK</intent>\n<reply>Se me ocurren dos cosas: bajar la luz y añadir niebla, o hacer que mire al suelo. ¿Cuál te convence más?</reply>`;

/** @param {string} mode 'edit' = edición sobre una imagen existente */
const rulesFor = (mode) => (mode === 'edit' ? RULES_EDIT : RULES_GENERATE);

const FORMAT =
  `Answer in exactly this format:\n` +
  `<intent>TALK if the user asks a question or wants ideas or an opinion, CHANGE if they ask for a change or accept a proposal</intent>\n` +
  `<reply>your message, only in Spanish</reply>`;

/** Al enseñar una imagen se añade su prompt: puede no ser el vigente, y sin él el
 *  modelo no puede juzgar si la imagen cumple lo que se pidió. */
/** @param {Entry} turn */
const turnText = (turn) =>
  turn.imagePrompt
    ? `${turn.content}\n\n[The attached image was generated with this prompt:\n${turn.imagePrompt}]`
    : turn.content;

/** @param {string} prompt */
function numberFragments(prompt) {
  let section = 0;
  return splitPrompt(prompt).map((f, i, all) => {
    const starts = i === 0 || isSectionEnd(all[i - 1].tail);
    return `${starts ? `[SECTION ${sectionName(section++)}]\n` : ''}${i + 1}: ${f.text}`;
  }).join('\n');
}

/** Segundo paso: aplica al prompt lo acordado en la conversación. Va aparte porque un
 *  modelo local que conversa y edita a la vez cuenta cambios que luego no hace. Con
 *  `isReview` busca restos de lo antiguo en un prompt ya editado. */
/** @param {string} prompt @param {Entry[]} history @param {string} reply @param {boolean} [isReview] @param {string} [mode] */
export function buildRetouchEdit(prompt, history, reply, isReview = false, mode = 'generate') {
  const talk = [...history.slice(-5), { role: 'assistant', content: reply }]
    .map((turn) => `${turn.role === 'user' ? 'USER' : 'DIRECTOR'}: ${turn.content}`)
    .join('\n');

  // En modo edición la instrucción es una frase corta, no una lista de fragmentos que
  // describen una imagen: se reescribe entera en lugar de editar fragmentos por número.
  if (mode === 'edit') {
    return [{
      role: 'user',
      content:
        `You write the edit instruction that an AI image editor (Qwen Image Edit) will receive together with an existing image. ` +
        `Rewrite the CURRENT INSTRUCTION so it asks for the LAST change agreed in this conversation, and only that one: earlier changes are already in it.\n\n` +
        `CONVERSATION:\n${talk}\n\n` +
        `CURRENT INSTRUCTION:\n${prompt}\n\n` +
        `RULES:\n` +
        `- One short imperative sentence in ENGLISH about what to change in the image, plus what has to be kept.\n` +
        `- It is NOT a description of a whole image: do not describe what is not being changed.\n` +
        `- Name what the image actually shows when it helps (colour, garment, pose), and never invent details that are not there.\n` +
        `- Answer with <prompt>the complete new instruction</prompt>, or <edits>NONE</edits> if nothing has to change.\n\n` +
        `EXAMPLE. Current instruction: change the dress to blue, keep the face and the pose\n` +
        `Change: the dress darker, and add gloves. Answer:\n` +
        `<prompt>change the dress to dark blue and add leather gloves, keep the face and the pose</prompt>`,
    }];
  }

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
/** @param {Change[]} first @param {Change[]} second @returns {Change[]} */
export function mergeChanges(first, second) {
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
 *  poder seguir hablando de ella. En modo `edit` el texto que se mantiene es la
 *  instrucción de cambio sobre una imagen existente, no la descripción de una nueva. */
/** @param {string} context @param {string} currentPrompt @param {Entry[]} history @param {string} [shownImage] @param {string} [mode] */
export function buildRetouchMessages(context, currentPrompt, history, shownImage, mode = 'generate') {
  const last = history[history.length - 1];
  const imageTurn = shownImage ? history.map((t) => !!t.imageUrl).lastIndexOf(true) : -1;
  /** @param {number} index */
  const imagesOf = (index) => (index === imageTurn ? { images: [shownImage] } : {});
  const rules = rulesFor(mode);
  const system = (context || '').trim()
    ? `${rules}\n\nCONTEXT (reference only; do not add anything from here unless the user asks):\n${context.trim()}`
    : rules;
  const heading = mode === 'edit' ? 'CURRENT EDIT INSTRUCTION' : 'CURRENT IMAGE PROMPT';
  return [
    { role: 'system', content: system },
    ...history.slice(0, -1).map((turn, i) => ({ role: turn.role, content: turnText(turn), ...imagesOf(i) })),
    {
      role: 'user',
      ...imagesOf(history.length - 1),
      content: `${heading}:\n${currentPrompt}\n\nUSER MESSAGE:\n${last ? turnText(last) : ''}\n\n${FORMAT}`,
    },
  ];
}

/** @param {string} text @param {string} name */
const tag = (text, name) =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)(?:</${name}|$)`, 'i'))?.[1].trim();

/** @param {string} output */
const withoutThinking = (output) => output.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/** Respuesta de la conversación. Tolera etiquetas sin cerrar; sin formato se trata como
 *  charla, que no toca el prompt. */
/** @param {string} output @returns {{ reply: string, wantsChange: boolean }} */
export function parseRetouchReply(output) {
  const text = withoutThinking(output);
  const reply = tag(text, 'reply') ?? text.replace(/<intent>[\s\S]*?(<\/intent>?|$)/gi, '').replace(/<\/?reply>?/gi, '').trim();
  return { reply, wantsChange: /\bchange\b/i.test(tag(text, 'intent') ?? '') };
}

/** Aplica los cambios del segundo paso. `prompt` es null si no cambia nada. */
/** @param {string} output @param {string} currentPrompt @returns {{ prompt: string | null, changes: Change[] }} */
export function parseRetouchEdit(output, currentPrompt) {
  const text = withoutThinking(output);
  const rewritten = tag(text, 'prompt')?.replace(/^```\w*\s*\n?|\n?```$/g, '').trim();
  if (rewritten && rewritten !== currentPrompt.trim()) return { prompt: rewritten, changes: [] };
  const { prompt, changes } = applyEdits(currentPrompt, tag(text, 'edits') ?? '', tag(text, 'sections'));
  return changes.length && prompt ? { prompt, changes } : { prompt: null, changes: [] };
}

// ── Un turno completo ────────────────────────────────────────────────────────

/** Error con código HTTP: la ruta lo devuelve tal cual. */
export class RetouchError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const HISTORY_MAX = 60;

/** @param {unknown} turn */
const isEntry = (turn) =>
  !!turn && typeof turn === 'object'
  && (turn.role === 'user' || turn.role === 'assistant')
  && typeof turn.content === 'string';

/** Valida la entrada de un turno. Lanza RetouchError si no vale. */
export function validateRetouchInput(input) {
  const { prompt, content, image } = input || {};
  if (typeof prompt !== 'string' || !prompt.trim()) throw new RetouchError('Falta el prompt de la imagen', 400);
  if (prompt.length > 20_000) throw new RetouchError('El prompt es demasiado largo', 400);
  if (typeof content !== 'string' || !content.trim()) throw new RetouchError('Escribe un mensaje', 400);
  if (content.length > 4000) throw new RetouchError('El mensaje es demasiado largo', 400);
  if (image != null && (typeof image !== 'string' || !image.startsWith('data:image/'))) {
    throw new RetouchError('La imagen enviada no es válida', 400);
  }
  if (typeof image === 'string' && image.length > 8_000_000) {
    throw new RetouchError('La imagen es demasiado grande para el modelo', 413);
  }
}

/**
 * Un turno de la conversación: responde en español y, si el usuario pide un cambio,
 * reescribe el prompt por fragmentos.
 *
 * `runLlm(messages, temperature, hooks)` llama al modelo y devuelve su texto; si acepta
 * `hooks` (onThinking/onDelta), el turno se ve en directo.
 * `onEvent(evento)` recibe el avance para la interfaz:
 *   { type: 'stage', stage: 'thinking' | 'writing' | 'editing' | 'reviewing' }
 *   { type: 'thinking', delta }  { type: 'delta', text }
 *
 * @param {{ prompt: string, content: string, history?: Entry[], image?: string, imageUrl?: string,
 *           imagePrompt?: string, context?: string, sceneNote?: string }} input
 * @param {(messages: unknown[], temperature: number, hooks?: { onThinking?: (t: string) => void, onDelta?: (t: string) => void }) => Promise<string>} runLlm
 * @param {(event: { type: string, [key: string]: unknown }) => void} [onEvent]
 * @returns {Promise<{ chat: Entry[] }>}
 */
export async function runRetouchTurn(input, runLlm, onEvent) {
  const { prompt, content, history = [], image, imageUrl, imagePrompt, context = '', sceneNote = '', autoImage = false } = input || {};
  // 'edit' = se edita una imagen existente (Qwen Image Edit): las instrucciones al modelo
  // cambian, porque el texto que se mantiene es una orden de cambio y no una descripción
  const mode = input?.mode === 'edit' ? 'edit' : 'generate';
  validateRetouchInput(input);
  /** @param {{ type: string }} event */
  const emit = (event) => { try { onEvent?.(event); } catch { /* la interfaz no debe romper el turno */ } };
  // La etapa solo se avisa cuando cambia: llegan decenas de trozos por respuesta
  let stage = '';
  /** @param {string} next */
  const setStage = (next) => { if (next !== stage) { stage = next; emit({ type: 'stage', stage: next }); } };

  const past = (Array.isArray(history) ? history : []).filter(isEntry).slice(-HISTORY_MAX);
  /** @type {Entry} */
  const turn = {
    role: 'user',
    content: content.trim(),
    ...(imageUrl ? { imageUrl } : {}),
    ...(imageUrl && imagePrompt ? { imagePrompt } : {}),
    // En modo edición la imagen del visor viaja en cada turno sin que el usuario la enseñe
    ...(autoImage ? { autoImage: true } : {}),
  };
  const chat = [...past, turn];
  const sceneContext = [sceneNote, typeof context === 'string' ? context.trim().slice(0, 2000) : ''].filter(Boolean).join('\n');

  // El razonamiento del modelo se enseña según llega (no se guarda en el historial)
  let thinking = '';
  const hooks = {
    onThinking: (delta) => {
      if (!delta) return;
      if (!stage) setStage('thinking');
      thinking += delta;
      emit({ type: 'thinking', delta });
    },
    onDelta: (text) => {
      if (!text) return;
      setStage('writing');
      emit({ type: 'delta', text });
    },
  };

  setStage('thinking');
  let output;
  try {
    output = await runLlm(buildRetouchMessages(sceneContext, prompt, chat, image, mode), 0.4, hooks);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    // Si el modelo cargado no ve imágenes: se avisa, o se sigue hablando sin ella
    if (!image || !/image|vision|mmproj|multimodal/i.test(detail)) throw new RetouchError(detail, err?.status || 502);
    if (imageUrl) {
      throw new RetouchError(
        'El modelo configurado no puede ver imágenes. Elige uno con visión (o con su archivo mmproj) en el panel de configuración.',
        400,
      );
    }
    output = await runLlm(buildRetouchMessages(sceneContext, prompt, chat, undefined, mode), 0.4, hooks);
  }
  const { reply: spoken, wantsChange } = parseRetouchReply(output);
  if (!spoken) throw new RetouchError('El modelo no ha respondido. Prueba de nuevo.', 502);

  let edited = { prompt: null, changes: [] };
  if (wantsChange) {
    setStage('editing');
    let editOutput;
    try {
      editOutput = await runLlm(buildRetouchEdit(prompt, chat, spoken, false, mode), 0.2);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new RetouchError(`No se pudo editar el prompt: ${detail}`, err?.status || 502);
    }
    edited = parseRetouchEdit(editOutput, prompt);
    // El repaso por fragmentos solo tiene sentido cuando se editaron fragmentos: en modo
    // edición la instrucción se reescribe entera y no queda nada antiguo que buscar
    if (mode !== 'edit' && edited.prompt && edited.changes.length) {
      setStage('reviewing');
      // Si el repaso falla se conserva lo hecho: el usuario ve el prompt y puede seguir
      const review = await runLlm(buildRetouchEdit(edited.prompt, chat, spoken, true), 0.2).catch(() => '');
      const reviewed = parseRetouchEdit(review, edited.prompt);
      if (reviewed.prompt && reviewed.changes.length) {
        edited = { prompt: reviewed.prompt, changes: mergeChanges(edited.changes, reviewed.changes) };
      }
    }
  }

  /** @type {Entry} */
  const answer = {
    role: 'assistant',
    // Que no parezca hecho lo que no se ha podido aplicar
    content: wantsChange && !edited.prompt
      ? `${spoken}\n\n(No he llegado a cambiar el prompt: dímelo de otra forma o edítalo a mano.)`
      : spoken,
    ...(edited.prompt ? { prompt: edited.prompt, changes: edited.changes } : {}),
    // Para poder releerlo después; se recorta para no engordar el historial
    ...(thinking.trim() ? { thinking: thinking.trim().slice(0, 4000) } : {}),
  };

  return { chat: [...chat, answer] };
}
