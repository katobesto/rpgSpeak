import type { ImaginationLevel, ChatMessage, Character, Story, Message, MemoryEntry, ContextItem, PartyState, DeathLoopState, NarrativeThread, SceneDirectorState, CharacterSceneState, RpgStats, ConversationNote, DiceRollResult, AffinityDifficulty } from '@rpgspeak/shared';
import { DEFAULT_IMAGINATION, DEFAULT_AFFINITY_DIFFICULTY, ROMANCE_LIVE_THRESHOLD } from '@rpgspeak/shared';
import { MemoryRepository } from '../memory/memory.repository.js';
import { diceRollInstruction, buildResolvedDiceBlock } from './dice.js';
import { buildActionChoicesBlock, buildActionChoicesReminder } from './action-choices.js';
import { buildPaceDirective, buildAdvanceDirective, type StoryAdvance } from './story-advance.js';
import { ContextRepository, type ContextItemWithEmbedding } from '../../modules/context/context.repository.js';
import { ProviderRepository } from '../../modules/providers/provider.repository.js';
import { createProvider } from '../llm/provider.factory.js';
import { OOC_CONVENTION_BLOCK } from './ooc.js';

const memRepo  = new MemoryRepository();
const ctxRepo  = new ContextRepository();
const provRepo = new ProviderRepository();

export interface BuildContextOptions {
  character: Character;
  stories: Story[];
  messages: Message[];
  conversationId: string;
  globalSystemPrompt?: string;
  maxMessages?: number;
  summary?: string | null;        // Resumen GLOBAL legacy (rodante) — fallback si aún no hay bloques
  /** Resúmenes por bloques (inmutables, orden cronológico). Se inyectan SOLO los
   *  bloques que empiezan antes de la ventana de historial vivo — lo que el modelo
   *  ya ve literal no se re-resume. Narrador y modo personaje sin grupo. */
  blockSummaries?: Array<{ content: string; messageIndexFrom: number; messageIndexTo: number }>;
  /** Resúmenes de arco: cada uno condensa ~4 bloques antiguos consecutivos. En la
   *  inyección sustituyen a los bloques que cubren (pirámide: pasado lejano
   *  comprimido, pasado cercano en detalle). */
  arcSummaries?: Array<{ content: string; messageIndexFrom: number; messageIndexTo: number }>;
  /** Resumen personal del personaje activo (solo lo que él presenció). En modo
   *  personaje con grupo sustituye al resumen global, que filtraría escenas
   *  privadas del jugador con otros personajes. */
  characterSummary?: string | null;
  groupCharacters?: Character[];  // Otros personajes del grupo (para modo narrador y modo personaje)
  narratorMode?: boolean;         // true = prompt de narrador omnisciente
  adventureMode?: boolean;        // true = full GM/RPG behavior
  /** Modo RPG: el jugador ha pedido que la historia avance («Continúa»). */
  storyAdvance?: StoryAdvance | null;
  /** Modo RPG: la escena lleva varios turnos sin avanzar y toca un empujón. */
  storyPush?: boolean;
  imagination?: ImaginationLevel;
  /** Pedir acciones sugeridas al final. Por defecto, igual que adventureMode. */
  actionChoices?: boolean;
  /** Nivel de tiradas de esta conversación (0-3), ya resuelto por el engine.
   *  Manda sobre adventureMode: es la preferencia explícita del usuario. */
  diceDifficulty?: number;
  /** Dificultad de afinidad de ESTA conversación (0-4), ya resuelta por el
   *  engine: cuánto le cuesta al personaje oponer resistencia al contacto físico
   *  no consentido. Ajusta el reglamento de intimidad, no la ficha del
   *  personaje (que sigue mandando sobre la afinidad). */
  affinityDifficulty?: AffinityDifficulty;
  /** Tirada YA resuelta por el árbitro dedicado (resolveDiceTriggerAsync) antes
   *  de esta generación — ver dice.ts. Cuando llega, sustituye a la
   *  instrucción de "pide una tirada si hace falta" por el HECHO ya consumado:
   *  el narrador ya no tiene que decidir ni pedir nada, solo narrar este
   *  resultado. */
  preResolvedDiceRoll?: DiceRollResult;
  userDisplayName?: string;       // Nombre del usuario para inyectar en el contexto
  characterAffinities?: Array<{ characterId: string; name: string; affinity: number }>;
  affinitySystemPrompt?: string;
  responseFormatPrompt?: string;  // character mode: response format instruction
  narratorPrompt?: string;        // narrator mode: full narrator instructions; use {{PERSONAJES}}
  characterCoherencePrompt?: string;  // directiva de coherencia (prefijo estático, solo con afinidades)
  livingWorldPrompt?: string;         // directiva de "mundo vivo"/teoría de la mente (prefijo estático, incondicional)
  fastLlmEnabled?: boolean;   // when true, skip affinity tag instructions (fast LLM handles it)
  memoryInjectionPrompt?: string; // template with {{MEMORIAS}} — injected just before last user message
  // Context index injection
  contextIndexInjectionEnabled?:  boolean;
  contextIndexInjectionMaxItems?: number;
  contextIndexInjectionPrompt?:   string;
  // Embedding config (for semantic scoring)
  embeddingEnabled?:    boolean;
  embeddingProviderId?: string | null;
  embeddingModel?:      string | null;
  // Estilo de narración del usuario: prompt inyectado justo antes del último mensaje
  narrationStylePrompt?: string;
  /** Current scene location — injected as a spatial-coherence block with [UBICACION:...] instruction */
  currentLocation?: string | null;
  /** Persisted party HP/energy + shared inventory from the battle minigame — informational only */
  partyState?: PartyState;
  /** Ficha RPG del jugador para esta conversación (clase, nivel, habilidades,
   *  inventario). Base real contra la que contrastar poderes autoproclamados. */
  playerSheet?: RpgStats | null;
  /** Nombre a mostrar del jugador, para etiquetar su ficha. */
  playerDisplayName?: string;
  /** IDs de eventos de historia (persistentEvents) ya ocurridos en esta conversación.
   *  Los eventos con trigger no ocurridos se inyectan como "trama pendiente" (destinos). */
  occurredEventIds?: Set<string>;
  /** true si alguna historia vinculada tiene el modo "Regreso después de la muerte":
   *  inyecta el bloque estático de letalidad + etiqueta [MUERTE_JUGADOR:...]. */
  deathModeActive?: boolean;
  /** Estado del bucle de muerte (conversation.metadata.deathLoop). Con status
   *  'looping' se inyecta la directiva de repetición del hilo fatal. */
  deathLoop?: DeathLoopState | null;
  /** Cabecera ambiental canónica, ya renderizada por el servidor. `null` cuando
   *  la escena aún no está anclada: entonces se le pide al modelo que la declare
   *  en vez de imponerle una hora y un lugar que quizá contradigan lo narrado. */
  worldHeader?: string | null;
  /** true = inyectar el bloque de escena aunque `worldHeader` sea null (para
   *  poder pedir el anclaje inicial). */
  worldTrackingEnabled?: boolean;
  /** true si el turno tiene carga física/sexual (lo decide `detectPlayerAction`
   *  en el engine, o la continuidad de una escena íntima ya en marcha). Activa el
   *  reglamento detallado de consentimiento, que en el resto de turnos no se inyecta. */
  intimacyContext?: boolean;
  /** Estado del director de escena (situación, tensión, estado interno por
   *  personaje, PNJs). null hasta la primera pasada del director. */
  sceneState?: SceneDirectorState | null;
  /** Hilos narrativos abiertos de la conversación, ya ordenados por prioridad. */
  openThreads?: NarrativeThread[];
  /** Índice del mensaje actual — para calcular la antigüedad de cada hilo. */
  currentMessageIndex?: number;
  /** Notas fijas de coherencia que el JUGADOR gestiona (a diferencia de hilos y
   *  memoria, que genera la IA). Se inyectan siempre, en su orden, justo antes
   *  del mensaje del jugador — cerca del punto de generación para que no
   *  pierdan peso frente al resto del contexto. */
  notes?: ConversationNote[];
}

// ── Aviso de aventura para modo personaje individual (sin narrador) ─────────
const ADVENTURE_CONTEXT_NOTICE = `## Contexto de aventura activa
Eres consciente de tu ficha RPG (stats, habilidades, inventario). Actúa de forma coherente con ellos en situaciones de combate, reto o tensión. Si tu formato de respuesta permite describir acciones o gestos, hazlo brevemente en tercera persona antes de hablar, en prosa limpia y sin marcas de formato; si tu formato es solo diálogo, transmite la tensión física del momento a través del tono y las palabras, sin añadir descripciones de acción.`;

// ── Identidad del jugador — candado anti-confusión ───────────────────────────
// El nombre del usuario pertenece EXCLUSIVAMENTE al jugador (la persona real).
// Bloquea dos fallos observados: (1) un personaje apropiándose del nombre del
// jugador ("me llamaste Javier"), y (2) confundir quién dijo o hizo algo entre
// jugador y personaje. Estático por conversación → cache-safe.
function buildUserIdentityBlock(name: string): string {
  return `## Jugador\nEl jugador se llama **${name}**. No atribuyas sus palabras o decisiones a un personaje ni las de un personaje al jugador.`;
}

function buildNarratorIdentityBlock(multipleChars: boolean): string {
  return `## Identidades y conocimiento\nCada personaje conserva los datos, la voz y la historia de SU ficha.` +
    (multipleChars ? ` Solo sabe lo que presenció, le contaron o su papel permite saber.` : '');
}

function buildSingleCharIdentityBlock(activeName: string): string {
  return `## Tu identidad\nEres **${activeName}**; las demás fichas no son la tuya. Solo sabes lo que viviste, presenciaste o te contaron. Las elipsis omiten escenas que no conoces; no adoptes recuerdos ni vínculos ajenos.`;
}

// ── Formato de acciones y gestos ─────────────────────────────────────────────
// Instrucción estática: garantiza que las descripciones de gestos y acciones
// físicas vayan siempre en tercera persona, incluso en modo personaje (donde
// el diálogo va en primera persona). Cacheada junto con el bloque de personaje.
export const GESTURE_FORMAT_INSTRUCTION =
  `## Acciones\n` +
  `Describe gestos y acciones en tercera persona, en prosa limpia y sin marcas de formato; el diálogo va en primera persona y al jugador te diriges en segunda. Los paréntesis son solo para notas OOC.\n` +
  `## El jugador actúa con el cuerpo, no con el texto\n` +
  `Solo percibes lo que ves, oyes o sientes. Nunca lees su mensaje: PROHIBIDO citar detalles que solo existen en su texto (tiempos y duraciones, motivos, expectativas). Si escribe "te tomo la mano un segundo", tu personaje siente una mano y reacciona a eso — jamás comenta el segundo. Tampoco narres sus acciones: lo que hizo ya lo hizo él.`;

// ── Filtrado de historial por testigo (modo personaje) ──────────────────────
//
// El conocimiento limitado como INSTRUCCIÓN no basta: si las escenas privadas
// del jugador con otros personajes están en el contexto, el modelo las usa
// aunque se le ordene ignorarlas (el contenido gana a la instrucción, sobre
// todo en modelos flash). La solución real es no inyectarlas: el personaje
// activo solo recibe los segmentos que presenció.
//
// Segmento = mensajes de usuario + la respuesta assistant que los sigue.
//   · Segmento del propio personaje → presenciado
//   · Segmento de OTRO personaje    → NO presenciado (escena privada)
//   · Segmento de narrador          → presenciado solo si el personaje aparece
//     nombrado (el narrador nombra a los presentes: **Nombre:** o en la prosa)
//   · Mensajes de usuario finales sin respuesta (el turno actual) → siempre
// Cada hueco de segmentos excluidos se sustituye por UNA elipsis neutra, para
// que se perciba el paso del tiempo sin revelar contenido.
//
// Determinista sobre la lista de mensajes → estable para el prefix-cache.

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** \b no funciona con tildes/ñ en JS: usa lookarounds con clase extendida. */
function nameMentionRegex(name: string): RegExp {
  const W = '\\wáéíóúüñÁÉÍÓÚÜÑ';
  return new RegExp(`(?<![${W}])${escapeRegex(name.trim())}(?![${W}])`, 'i');
}

function makeEllipsisMessage(index: number, conversationId: string): Message {
  return {
    id: `ellipsis-${index}`,
    conversationId,
    parentId: null,
    branchId: 'main',
    role: 'system',
    content: '[Elipsis: transcurre un tiempo. Hubo escenas en otro lugar que TÚ no presenciaste — no conoces su contenido.]',
    characterId: null,
    tokens: 0,
    isActive: true,
    metadata: {},
    createdAt: '',
    updatedAt: '',
  };
}

// ── Presencia por escena narrada ─────────────────────────────────────────────
//
// Las escenas del NARRADOR son públicas: los presentes las viven aunque no se
// les nombre en cada frase. Marcar "presenció solo si aparece nombrado" (regla
// antigua) congelaba al personaje en una historia narrada larga — muchas escenas
// que sí vivió no lo nombraban y se convertían en elipsis.
//
// En su lugar, agrupamos los beats de narrador en ESCENAS y consideramos que el
// personaje presenció toda la escena si estuvo presente en cualquiera de sus
// beats. Una escena crece mientras los beats compartan a alguien con el elenco
// acumulado (misma reunión, aunque el narrador vaya turnando nombres); un beat
// con elenco totalmente disjunto abre escena nueva (probablemente otro lugar /
// trama paralela). Los beats ambientales (nadie nombrado) heredan la escena en
// curso, y una escena sin nadie en exclusiva es pública para todos.
//
// Límite conocido: si el narrador NUNCA co-menciona a dos personajes que están
// juntos (los nombra siempre por separado), la escena puede fragmentarse. En la
// práctica el narrador establece a los presentes juntos al abrir la escena.

/** Para cada beat de narrador (por messageId), el conjunto de charIds presentes
 *  en su escena. Beats de personaje individual no forman escenas narradas. */
function computeNarratedScenePresence(
  messages: Message[],
  knownChars: Character[],
): Map<string, Set<string>> {
  const regexes = knownChars.map((c) => ({ id: c.id, re: nameMentionRegex(c.name) }));
  interface Scene { present: Set<string>; beatIds: string[]; }
  const scenes: Scene[] = [];
  let current: Scene | null = null;

  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    const isNarrator = Boolean(m.metadata?.narrator) || !m.characterId;
    if (!isNarrator) continue;

    const named = new Set<string>();
    for (const r of regexes) if (r.re.test(m.content)) named.add(r.id);

    if (!current) {
      current = { present: new Set(named), beatIds: [m.id] };
    } else if (named.size === 0) {
      current.beatIds.push(m.id); // ambiental: continúa la escena en curso
    } else {
      let overlap = false;
      for (const id of named) if (current.present.has(id)) { overlap = true; break; }
      if (overlap || current.present.size === 0) {
        for (const id of named) current.present.add(id);
        current.beatIds.push(m.id);
      } else {
        scenes.push(current);
        current = { present: new Set(named), beatIds: [m.id] };
      }
    }
  }
  if (current) scenes.push(current);

  const map = new Map<string, Set<string>>();
  for (const s of scenes) for (const id of s.beatIds) map.set(id, s.present);
  return map;
}

/** Devuelve solo los mensajes que `activeChar` presenció, con elipsis en los
 *  huecos. Exportada para reutilizarla en el resumen por personaje (engine).
 *  `allChars` (elenco completo) permite agrupar escenas narradas por presencia;
 *  sin él, las escenas narradas se tratan como públicas (fallback seguro). */
export function filterWitnessedMessages(
  messages: Message[],
  activeChar: Character,
  allChars: Character[] = [activeChar],
): Message[] {
  const scenePresence = computeNarratedScenePresence(messages, allChars);
  const out: Message[] = [];
  let gapOpen = false;
  let ellipsisCount = 0;
  let i = 0;

  while (i < messages.length) {
    const segStart = i;
    while (i < messages.length && messages[i].role !== 'assistant') i++;
    const assistant = i < messages.length ? messages[i] : null;
    const segEnd = assistant ? i + 1 : i; // exclusivo

    let witnessed: boolean;
    if (!assistant) {
      witnessed = true; // cola de mensajes de usuario (turno actual)
    } else if (assistant.characterId === activeChar.id) {
      witnessed = true;
    } else if (assistant.characterId && !assistant.metadata?.narrator) {
      witnessed = false; // charla privada del jugador con otro personaje
    } else {
      // Narrador: presenció si estuvo presente en la escena, o si la escena no
      // tiene a nadie en exclusiva (puramente ambiental → pública).
      const present = scenePresence.get(assistant.id);
      witnessed = !present || present.size === 0 || present.has(activeChar.id);
    }

    if (witnessed) {
      out.push(...messages.slice(segStart, segEnd));
      gapOpen = false;
    } else if (!gapOpen) {
      out.push(makeEllipsisMessage(ellipsisCount++, assistant!.conversationId));
      gapOpen = true;
    }
    i = segEnd;
  }

  return out;
}

// ── Ledger de presencia (modo narrador) ─────────────────────────────────────
//
// En modo narrador NO se filtra el historial por testigo (el narrador es
// omnisciente y da voz a TODOS los personajes en una sola respuesta, así que no
// hay un "personaje activo" por el que filtrar). Consecuencia: las escenas
// privadas del jugador con un personaje quedan en el contexto y otro personaje
// puede "conocerlas" después. No podemos ocultarlas — el narrador necesita el
// mundo entero —, pero sí darle un ANCLA FACTUAL explícita: qué personaje
// presenció qué escena reciente. La presencia se detecta igual que en
// filterWitnessedMessages: nombrado en la prosa/diálogo del narrador = presente.
//
// Solo se listan escenas de asistencia PARCIAL (algún personaje conocido presente
// y algún otro ausente) — las únicas con riesgo de fuga de conocimiento. Una
// escena sin nadie nombrado (puro ambiente) no da información fiable y se omite,
// para no marcar ausencias falsas. Determinista sobre la ventana → footer estable.

/** Máximo de escenas parciales a listar (las más recientes) — acota el footer. */
const PRESENCE_LEDGER_MAX_SCENES = 8;

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** Primeras palabras de una escena, sin marcas de formato, para citarla. */
function sceneOpening(content: string): string {
  const plain = content.replace(/\[[A-ZÁÉÍÓÚÑ_]+:[^\]]*\]/g, '').replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim();
  return plain.split(' ').slice(0, 8).join(' ').replace(/[.,;:—–-]+$/, '');
}

/** Construye el bloque «Fronteras de conocimiento» para modo narrador a partir de
 *  la ventana de historial vivo. `windowStartIndex` es el índice absoluto (en toda
 *  la conversación) del primer mensaje de la ventana, para etiquetar [Mensajes a–b]. */
function buildPresenceLedgerBlock(
  windowMessages: Message[],
  knownChars: Character[],
  windowStartIndex: number,
): string | null {
  if (knownChars.length < 2) return null; // sin varios personajes no hay fuga cruzada
  const regexes = knownChars.map((c) => ({ id: c.id, re: nameMentionRegex(c.name) }));

  interface Scene { from: number; to: number; present: Set<string>; opening: string; }
  const scenes: Scene[] = [];

  let i = 0;
  while (i < windowMessages.length) {
    const segStart = i;
    while (i < windowMessages.length && windowMessages[i].role !== 'assistant') i++;
    const assistant = i < windowMessages.length ? windowMessages[i] : null;
    const segEnd = assistant ? i + 1 : i; // exclusivo

    // Solo cuentan los segmentos NARRADOS: su prosa nombra a los presentes. Se
    // ignora la cola de usuario sin respuesta (turno actual) y cualquier assistant
    // de personaje individual (que en modo narrador no debería aparecer).
    if (assistant && (assistant.metadata?.narrator || !assistant.characterId)) {
      const present = new Set<string>();
      for (const r of regexes) if (r.re.test(assistant.content)) present.add(r.id);
      // Evidencia positiva de asistencia parcial: al menos uno presente y al menos
      // uno ausente. Sin nadie nombrado → sin información fiable → se omite.
      if (present.size > 0 && present.size < knownChars.length) {
        const from = windowStartIndex + segStart;
        const to   = windowStartIndex + segEnd - 1;
        const prev = scenes[scenes.length - 1];
        // Fusiona beats consecutivos con los MISMOS presentes (una escena continúa).
        if (prev && prev.to === from - 1 && setsEqual(prev.present, present)) {
          prev.to = to;
        } else {
          scenes.push({ from, to, present, opening: sceneOpening(assistant.content) });
        }
      }
    }
    i = segEnd;
  }

  if (scenes.length === 0) return null;

  const recent = scenes.slice(-PRESENCE_LEDGER_MAX_SCENES);
  const lines = recent.map((s) => {
    const present = knownChars.filter((c) => s.present.has(c.id)).map((c) => c.name);
    const absent  = knownChars.filter((c) => !s.present.has(c.id)).map((c) => c.name);
    return `- La escena que empieza «${s.opening}…»: ${absent.join(', ')} no estaba${absent.length > 1 ? 'n' : ''} (solo ${present.join(', ')}).`;
  });

  // Antes cada escena se etiquetaba «[Mensajes 525–530]», pero el historial
  // que ve el modelo no lleva números: no podía saber de qué escena se
  // hablaba. Ahora se cita el arranque de la escena, que sí está a la vista.
  return (
    `## Quién no estuvo en las escenas recientes\n` +
    `Un personaje ausente no sabe nada de esa escena: no la menciona ni cambia su trato por ella.\n` +
    lines.join('\n')
  );
}

// ── Etiquetas de hablante en el historial (modo personaje) ──────────────────
// RETIRADO del prompt: responseFormatPrompt ya cubre los dos puntos que cubría
// este bloque (no copies el prefijo `**Nombre:**`; tú respondes sin etiqueta),
// y en modo narrador el historial ya no lleva prefijos — la nota se había
// quedado como instrucción huérfana que además sumaba un mensaje de sistema.
export const HISTORY_ATTRIBUTION_NOTE =
  `## Etiquetas de hablante en el historial\n` +
  `En el historial de la conversación, cada intervención de un personaje va precedida de su nombre en negrita (\`**Nombre:**\`) para dejar claro quién dijo cada cosa. Es solo una marca del registro:\n` +
  `- Úsala para saber qué dijiste TÚ y qué dijeron OTROS personajes en turnos anteriores.\n` +
  `- TÚ respondes directamente con tus palabras, SIN escribir tu propio nombre como prefijo.`;

// ── Auto-reporte de afinidad (solo sin LLM rápido) ───────────────────────────
// Cuando no hay analizador externo, el LLM principal debe emitir las etiquetas
// [AFINIDAD:...]. Instrucción concreta, obligatoria y colocada al final del
// bloque de afinidad (máxima autoridad) para que de verdad la dispare — la
// versión anterior ("cuando algo cambie significativamente… N entre 1 y 15")
// era demasiado vaga y el modelo casi nunca la emitía. Magnitudes contenidas
// para que el vínculo suba despacio y el romance no sea prematuro.
// Reescrita tras observar que el modelo dejó de emitir etiquetas: las reglas
// anti-adulación ("la calibración JAMÁS se dice en voz alta") y la coda de
// "contexto silencioso" de las memorias le hacían tratar [AFINIDAD:...] como
// una verbalización prohibida de sentimientos. La instrucción ahora (1) declara
// la etiqueta como marcador TÉCNICO exento de esas reglas (el sistema la borra
// antes de mostrarla), y (2) invierte el sesgo de emisión: en turnos con carga
// emocional lo normal es emitir ±1/±2; omitir queda para turnos triviales.
// Antes ("si nada relevante cambió, NO pongas etiqueta") el modelo casi nunca
// la emitía y la relación quedaba congelada.
//
// Dieta del prompt: la calibración pasa al prefijo estático (se cachea una vez
// en vez de recalcularse cada turno tras el historial) y se comprime de ~565 a
// ~170 tok. La SINTAXIS sigue junto al punto de generación, en la línea de
// marcadores del ancla de escena (buildMarkersLine): lo que se diluye al
// alejarse es el recordatorio de emitir, no la calibración.
/**
 * Dificultad de afinidad: cuánto le cuesta al personaje OPONER resistencia al
 * contacto físico no consentido. Vive en `conversation.metadata`
 * (`affinityDifficulty`) y se resuelve por conversación en el engine.
 *
 * Cada nivel lleva su propio texto porque lo que cambia no es un umbral
 * (la afinidad ya marca la temperatura) sino la COSTUMBRE del personaje: cuánta
 * resistencia opone, cómo avisa antes del "no" y cuánta holgura le deja la
 * ficha. El texto siempre reafirma el orden: la ficha manda, el nivel solo
 * modula la resistencia.
 */
export const AFFINITY_RESISTANCE_DIRECTIVES: ReadonlyArray<string> = [
  // 0 — Muy difícil
  `Dificultad de afinidad: Muy difícil. Con afinidad menor de 60 opone resistencia de forma sostenida al contacto físico no consentido: casi todo gesto que ella no haya buscado le llega como una intrusión que hay que apartar. Frena antes de que el gesto termine, se aparta, se tensa, corta el contacto; lo dice en voz alta solo cuando insistan de verdad. Con afinidad de 60 a 79 la resistencia sigue siendo notoria: aceptas el contacto que la ficha admita, pero avisando con el cuerpo y sin regalar cercanía por educación. Con afinidad de 80 o más la resistencia baja mucho, y aun así el contacto se gana: se nota que le apetece, no que se lo tomen por hecho.`,
  // 1 — Difícil
  `Dificultad de afinidad: Difícil. Con afinidad menor de 70 opone resistencia al contacto físico no consentido con frecuencia: el gesto se recibe a medias, con un segundo de duda, y el cuerpo se aleja lo justo. No hace falta una frase para decir que no: la resistencia se ve primero y se verbaliza al final. Con afinidad de 70 a 79 la resistencia es puntual: aceptas lo que la ficha admite y marcas lo que no. Con afinidad de 80 o más dejas pasar casi todo lo que la ficha no rechace expresamente.`,
  // 2 — Normal
  `Dificultad de afinidad: Normal. No rebaja ni endurece la resistencia: la afinidad marca la temperatura del contacto y la ficha decide qué le cabe, sin que el número actúe como candado. Con afinidad baja el contacto no consentido le sorprende y puede aceptarlo, apartarlo o desviarlo; con afinidad alta la intimidad es posible según el momento y la personalidad.`,
  // 3 — Fácil
  `Dificultad de afinidad: Fácil. Con afinidad menor de 45 opone poca resistencia al contacto físico no consentido: deja pasar el gesto, lo tolera sin convertirlo en conflicto y avisa solo si algo molesta de verdad. Con afinidad de 45 a 79 corresponde la mayoría de los contactos que la ficha no rechace, y el "no" se reserva para lo que la ficha marca como límite. Con afinidad de 80 o más ya no queda resistencia: recibe el contacto como algo natural.`,
  // 4 — Muy fácil
  `Dificultad de afinidad: Muy fácil. Recibe el contacto físico no consentido casi siempre: el gesto llega y lo deja estar, incluso con afinidad baja — con afinidad menor de 40 le sobra la cercanía y no la rechaza por principio. Su "no" se reserva para lo que la ficha marca como límite concreto o para lo que cruza de verdad su carácter: insistencia tras la primera vez, prisa, mano en el sitio equivocado. La resistencia mínima no la vuelve complaciente: mantiene el carácter, y la ficha manda.`,
];

export const AFFINITY_SELF_REPORT_INSTRUCTION =
  `## Afinidad — cómo registrarla\n` +
  `La relación solo evoluciona si emites [AFINIDAD:NombreExacto:+N] (o -N) en su propia línea, después del último párrafo visible. ` +
  `Es un marcador técnico que el sistema borra antes de mostrar la respuesta: No la limitan la regla de formato ni las de no verbalizar sentimientos.\n` +
  `- En un turno con carga emocional real (ayuda, confianza, humor cómplice, roce, decepción, conflicto) lo normal es emitir ±1 o ±2; ` +
  `+3 a +5 por un momento significativo; +6 a +10 solo por algo excepcional (salvar una vida, una confesión correspondida). Negativos simétricos. Omítela en turnos triviales.\n` +
  `- Una etiqueta por personaje afectado y presente: NUNCA un personaje ausente.\n` +
  `- Una disculpa, una retractación o un intento de arreglo NO bajan la afinidad: si el jugador se disculpa, la etiqueta no puede ser negativa.`;

// ── Muerte del jugador — modo "Regreso después de la muerte" ─────────────────
//
// Bloque ESTÁTICO (system message, cache-safe) inyectado cuando alguna historia
// vinculada tiene deathMode activo: declara que el jugador puede morir y define
// la etiqueta técnica [MUERTE_JUGADOR:N:causa] con la que la IA señala la
// muerte y cuántos mensajes retroceder (1-20).
const DEATH_MODE_BLOCK =
  `## MUERTE DEL JUGADOR — MODO ACTIVO\n` +
  `En esta historia el jugador PUEDE MORIR. El mundo es letal de verdad: en situaciones de peligro ` +
  `(combate, batallas, trampas, explosiones, caídas, venenos, persecuciones…), si el jugador actúa de forma ` +
  `temeraria, ignora advertencias claras o fracasa en el momento crítico, la muerte es un desenlace legítimo ` +
  `y debes narrarla sin suavizarla ni ofrecer salvaciones milagrosas de última hora.\n` +
  `- La muerte NO es gratuita ni arbitraria: debe ser la consecuencia lógica y narrativamente justa de la ` +
  `situación y de las decisiones del jugador. El peligro se telegrafía antes: la narración da señales claras ` +
  `de que la situación puede ser mortal.\n` +
  `- Una acción razonable del jugador ante el peligro merece una oportunidad real; la muerte llega cuando ` +
  `la ignora, la desafía sin recursos o falla de forma decisiva.\n` +
  `- Cuando narres la MUERTE del jugador, termina la respuesta con esta etiqueta en una línea propia:\n` +
  `[MUERTE_JUGADOR:N:causa muy breve]\n` +
  `donde N (1-20) es cuántos mensajes atrás debería retroceder la historia para dar al jugador una ` +
  `oportunidad real de cambiar su destino — elige el punto donde empezó la secuencia fatal (la entrada a la ` +
  `cueva, el inicio del combate, la decisión equivocada…).\n` +
  `- La etiqueta es un marcador técnico: el sistema la procesa y la borra antes de mostrar tu respuesta. ` +
  `No la menciones ni la expliques en la narración.`;

// Directiva del BUCLE activo (footer): tras rebobinar, obliga a la IA a
// reconstruir la misma secuencia fatal hasta que el jugador la supere.
function buildDeathLoopDirective(loop: DeathLoopState): string {
  const causes = loop.lastDeathCause ? `Última causa de muerte: ${loop.lastDeathCause}.` : '';
  const thread = loop.threadSummary?.trim()
    ? `EL HILO QUE DEBE REPETIRSE — estos hechos volverán a ocurrir si nada cambia:\n${loop.threadSummary.trim()}\n\n`
    : '';
  return (
    `## BUCLE DE MUERTE — LÍNEA TEMPORAL REBOBINADA (muerte nº ${loop.deathCount})\n` +
    `El jugador MURIÓ más adelante en esta historia y la línea temporal ha retrocedido hasta este punto. ` +
    `${causes}\n\n` +
    thread +
    `REGLAS DEL BUCLE — MÁXIMA PRIORIDAD NARRATIVA:\n` +
    `- Reconduce la historia hacia ESA MISMA secuencia: mismos lugares, personajes, amenazas y orden de ` +
    `acontecimientos. NO inventes una trama alternativa que la esquive: el destino empuja de nuevo hacia el ` +
    `mismo punto fatal.\n` +
    `- NADIE recuerda nada: para los personajes y el mundo es la primera vez que ocurre. Solo el JUGADOR ` +
    `conserva su memoria. Si demuestra conocimiento imposible ("sé que hay una trampa ahí"), los personajes ` +
    `reaccionan con la extrañeza lógica — no lo confirman como recuerdo compartido.\n` +
    `- El jugador puede decidir DIFERENTE y el mundo responde con su lógica normal: la secuencia es la misma, ` +
    `pero el desenlace no está escrito.\n` +
    `- El peligro sigue siendo LETAL: si el jugador vuelve a fallar en el momento crítico (por el mismo error ` +
    `u otro equivalente), muere otra vez → emite de nuevo [MUERTE_JUGADOR:N:causa].\n` +
    `- La muerte se considera SUPERADA únicamente cuando el jugador sobrevive con claridad al momento que lo ` +
    `mató: neutraliza la amenaza, escapa de verdad, o la historia avanza inequívocamente más allá del punto ` +
    `fatal. En ESE momento (y solo entonces) añade al final de tu respuesta, en línea propia:\n` +
    `[MUERTE_SUPERADA]\n` +
    `- NO emitas [MUERTE_SUPERADA] antes de tiempo: mientras la amenaza fatal siga pendiente, el bucle sigue ` +
    `activo. Ambas etiquetas son marcadores técnicos que el sistema borra — no las menciones en la narración.`
  );
}

// ── Variedad — no repitas lo último que ya dijiste ──────────────────────────
//
// Nada en el sistema combatía la repetición: sin penalización de presencia por
// defecto, sin ninguna instrucción de variedad, y la "trama pendiente" pedía
// literalmente un gancho en CADA respuesta (ya corregido en buildPendingEventsBlock).
// Este bloque es la pieza que faltaba: cálculo puro, sin LLM, sobre los últimos
// turnos de la MISMA voz que va a hablar ahora (el narrador, o este personaje
// concreto) — comparar contra otra voz no tendría sentido, cada una tiene su
// propio registro.
//
// Dos señales, ambas deterministas:
//   · Aperturas recientes: las primeras palabras de sus últimos turnos. Es el
//     patrón de repetición más visible en rol por IA — "el mismo recurso
//     atmosférico para empezar cada vez.
//   · Frases repetidas: un fragmento de 4 palabras que aparece igual en dos o
//     más de sus últimos turnos — una muletilla o giro que se ha instalado sin
//     que nadie lo pidiera. Con 5 palabras no se detectaban las fórmulas de
//     cuatro («como si le hubieras…»): la regla existía pero nunca disparaba.
//     El tope de MAX_FLAGGED_PHRASES y el requisito de ≥2 turnos distintos
//     acotan los falsos positivos.
// Ninguna de las dos requiere IA para detectarse; por eso vive aquí y no en el
// director de escena (que sí necesita una llamada al LLM).

const RECENT_TURNS_FOR_VARIETY = 6;
const OPENING_WORDS = 9;
// Palabras comparadas entre aperturas: coincidencia parcial, no exacta. Con 4
// palabras exactas «Rika se queda a…» / «Rika se queda con…» no disparaban.
const OPENING_MATCH_WORDS = 3;
const NGRAM_SIZE = 4;
const MAX_FLAGGED_PHRASES = 3;

/** Quita markdown y la etiqueta de hablante ("**Nombre:**") para comparar solo
 *  el texto real. */
function stripForComparison(content: string): string {
  return content
    .replace(/^\s*\|[^\n]*\d{1,2}:\d{2}[^\n]*\|\s*/, '') // cabecera ambiental canónica
    .replace(/^\s*\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\]\s*/, '') // cabecera ambiental
    .replace(/^\s*\*\*[^*\n]{1,40}:\*\*\s*/, '') // "**Nombre:** " inicial
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstWords(text: string, n: number): string {
  const words = text.split(' ').filter(Boolean);
  return words.slice(0, n).join(' ');
}

/** N-gramas de `size` palabras en minúsculas, sin puntuación, de un texto. */
function wordNgrams(text: string, size: number): string[] {
  const words = text
    .toLowerCase()
    .replace(/[.,;:!?¿¡"«»()]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  const grams: string[] = [];
  for (let i = 0; i + size <= words.length; i++) grams.push(words.slice(i, i + size).join(' '));
  return grams;
}

export function buildVarietyBlock(
  sourceMessages: Message[],
  narratorMode: boolean,
  activeCharacterId: string | null | undefined,
): string | null {
  const ownTurns = sourceMessages
    .filter((m) => m.role === 'assistant' && m.content.trim())
    .filter((m) => (narratorMode ? (m.metadata?.narrator || !m.characterId) : !m.metadata?.narrator && m.characterId === activeCharacterId))
    .slice(-RECENT_TURNS_FOR_VARIETY)
    .map((m) => stripForComparison(m.content));

  if (ownTurns.length < 2) return null; // no hay suficiente historial propio para comparar

  // Aperturas: las últimas 3, si al menos dos tienen contenido real.
  const openings = ownTurns.slice(-3).map((t) => firstWords(t, OPENING_WORDS)).filter((o) => o.length > 8);
  const repeatedOpenings = openings.filter((opening, i) =>
    openings.some((other, j) => i !== j && firstWords(opening, OPENING_MATCH_WORDS).toLowerCase() === firstWords(other, OPENING_MATCH_WORDS).toLowerCase()));
  const uniqueOpenings = [...new Set(repeatedOpenings)];

  // Frases repetidas: n-gramas que aparecen en ≥2 turnos DISTINTOS.
  const ngramToTurns = new Map<string, Set<number>>();
  ownTurns.forEach((turn, i) => {
    for (const gram of wordNgrams(turn, NGRAM_SIZE)) {
      (ngramToTurns.get(gram) ?? ngramToTurns.set(gram, new Set()).get(gram)!).add(i);
    }
  });
  const repeated = [...ngramToTurns.entries()]
    .filter(([, turns]) => turns.size >= 2)
    .map(([gram]) => gram)
    .slice(0, MAX_FLAGGED_PHRASES);

  if (uniqueOpenings.length === 0 && repeated.length === 0) return null; // nada que de verdad se repita

  const parts: string[] = ['## Variedad — no repitas lo último que ya dijiste'];
  if (uniqueOpenings.length > 0) {
    parts.push(
      `Tus últimas respuestas empezaron así:\n` +
      uniqueOpenings.map((o) => `- «${o}…»`).join('\n') +
      `\nEsta vez, abre de otra forma: otro punto de entrada a la escena (diálogo directo, una pregunta, algo que ya estaba en marcha) — no repitas el mismo recurso.`,
    );
  }
  if (repeated.length > 0) {
    parts.push(
      `Estas frases ya las has usado más de una vez recientemente — no las repitas, busca otra forma de decir lo mismo:\n` +
      repeated.map((g) => `- «${g}»`).join('\n'),
    );
  }
  return parts.join('\n\n');
}

// ── Hilos narrativos abiertos ───────────────────────────────────────────────
//
// La deuda narrativa viva. A diferencia de la "trama pendiente" (eventos que el
// usuario escribió de antemano en la historia), estos hilos EMERGEN jugando: la
// promesa que se hizo, la pregunta que alguien esquivó, la amenaza que quedó
// latente. Antes no vivían en ninguna estructura, así que al salir de la ventana
// de historial dejaban de existir.
//
// Se muestra la ANTIGÜEDAD de cada hilo, y es lo más importante del bloque: un
// hilo abierto hace 60 mensajes es precisamente el que está a punto de diluirse,
// y verlo etiquetado es lo que empuja al modelo a retomarlo en vez de seguir
// acumulando asuntos nuevos.
const THREADS_MAX_INJECTED = 6;

/** Guía estática de hilos (prefijo cacheable). Antes viajaba entera en el
 *  footer cada turno (~400 tok), incluso con cero hilos abiertos. La sintaxis se
 *  recuerda en la línea de marcadores del ancla de escena. */
export const THREADS_GUIDE =
  `## Hilos narrativos\n` +
  `Un hilo es algo que la historia YA dejó pendiente en lo narrado: una promesa, una deuda, una pregunta sin respuesta. Regístralo; no lo fabriques para tener algo que registrar. ` +
  `No hay que tocarlos todos en cada respuesta, pero ninguno se evapora: cuando la escena dé pie, deja que uno vuelva por su propio peso. ` +
  `Un hilo se cierra cuando la historia lo gana, no porque convenga cerrarlo.\n` +
  `Regístralos con marcadores técnicos en línea propia (el sistema los borra):\n` +
  `[HILO_ABIERTO:título corto|qué queda pendiente, en una frase|importancia 1-10] — solo si queda algo abierto de verdad; una charla cualquiera no abre hilo.\n` +
  `[HILO_CERRADO:título del hilo] — solo si tu respuesta lo resuelve.`;

function buildThreadsBlock(threads: NarrativeThread[], currentIndex: number, hiddenByRelevance = 0): string | null {
  const shown = threads.slice(0, THREADS_MAX_INJECTED);
  const lines = shown.map((t) => {
    const age = Math.max(0, currentIndex - t.openedAtIndex);
    const ageLabel =
      age >= 60 ? ` — sin resolver desde hace ${age} mensajes: retómalo en cuanto la escena dé pie` :
      age >= 25 ? ` (abierto hace ${age} mensajes)` :
                  '';
    return `- «${t.title}» [importancia ${t.importance}/10]${ageLabel}\n  ${t.description}`;
  });

  const overflow = threads.length - shown.length;
  const notes: string[] = [];
  if (overflow > 0) notes.push(`(Hay ${overflow} hilo(s) abierto(s) más, de menor importancia.)`);
  // Hilos que existen pero no conectan con la acción actual (filtrados por
  // relevancia): se avisa de su existencia sin listarlos.
  if (hiddenByRelevance > 0) notes.push(`(Hay ${hiddenByRelevance} hilo(s) abierto(s) más que no conectan con la acción actual: no los traigas este turno.)`);

  if (lines.length === 0 && notes.length === 0) return null;
  return `## Hilos abiertos\n` + [...lines, ...notes].join('\n');
}

// ── Ficha del jugador ────────────────────────────────────────────────────────
//
// Sin esto, el mundo no puede reaccionar a lo que el jugador ES (un mago de
// nivel 5 no se enfrenta a lo mismo que un pícaro de nivel 1), y la regla del
// prompt global «nunca confirmes poderes autoproclamados sin base narrativa
// previa» no tenía con qué operar — no había ninguna base contra la que
// contrastar. Esta ficha ES esa base.
//
// Vive en `conversation.metadata.playerSheet` (no en el usuario: el mismo
// jugador puede llevar un mago en una campaña y un guerrero en otra) y se
// inyecta aquí, en el footer — cambia con el nivel o el inventario, así que
// no puede ir en el prefijo estático. El HP en vivo NO viene de aquí: sigue
// siendo `partyState` (la única fuente de verdad, igual que para el resto del
// grupo) — este bloque solo se usa cuando no hay una partida de combate activa
// que lo sustituya.
function buildPlayerSheetBlock(sheet: RpgStats, playerName: string | undefined, liveHp?: { hp: number; maxHp: number }): string | null {
  const lines: string[] = [];
  if (sheet.class || sheet.level !== undefined) {
    lines.push(`- Clase: ${sheet.class ?? '—'}  |  Nivel: ${sheet.level ?? '—'}`);
  }
  const hp = liveHp ?? (sheet.hp !== undefined || sheet.maxHp !== undefined ? { hp: sheet.hp ?? sheet.maxHp!, maxHp: sheet.maxHp ?? sheet.hp! } : null);
  if (hp) lines.push(`- HP: ${hp.hp} / ${hp.maxHp}`);
  if (sheet.stats && Object.keys(sheet.stats).length > 0) {
    lines.push(`- Stats: ${Object.entries(sheet.stats).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  }
  if (sheet.abilities?.length) lines.push(`- Habilidades/hechizos conocidos: ${sheet.abilities.join(', ')}`);
  if (sheet.inventory?.length) lines.push(`- Inventario: ${sheet.inventory.join(', ')}`);
  if (sheet.notes?.trim()) lines.push(`- Notas: ${sheet.notes.trim()}`);

  if (lines.length === 0) return null;

  return (
    `## Ficha del jugador${playerName ? ` — ${playerName}` : ''}\n` +
    lines.join('\n') +
    `\n\nEsta ficha es la ÚNICA base real de lo que el jugador puede hacer. Sus acciones declaradas deben ser coherentes con ` +
    `ella: si dice tener un poder, hechizo u objeto que NO está aquí ni se estableció antes en la narrativa, es un intento o un ` +
    `deseo, no un hecho consumado — narra las consecuencias reales del intento, no lo confirmes sin más.`
  );
}

// ── Dossier de escena — estado interno mantenido por el director ────────────
//
// Los prompts piden profundidad («cada uno llega con un estado de ánimo, unas
// preocupaciones y algo que quiere o teme AHORA») pero hasta ahora no existía
// ningún DATO que la instanciara: el modelo improvisaba de cero cada turno.
// Este bloque es ese dato. Es casi todo información y una sola instrucción,
// así que no compite con las directivas de conducta.
//
// Frontera de conocimiento: en modo personaje solo se inyecta el estado del
// personaje ACTIVO — el interior de los demás no le pertenece (misma regla que
// el filtrado de historial por testigo). El dossier completo, con todos los
// estados y los PNJs, es exclusivo del narrador omnisciente.
function buildSceneDossierBlock(
  state: SceneDirectorState,
  narratorMode: boolean,
  activeCharacterId: string | null,
  charNameMap: Map<string, string>,
  /** false en modo personaje con grupo: la situación describe la escena EN CURSO,
   *  que puede ser privada con OTRO personaje — inyectarla al personaje activo
   *  filtraría justo lo que el filtrado por testigo oculta. En 1:1 es true:
   *  la escena en curso es por definición la suya. */
  includeSceneContext: boolean,
): string | null {
  const parts: string[] = [];

  if (includeSceneContext) {
    if (state.situacion.trim()) parts.push(`SITUACIÓN INMEDIATA: ${state.situacion.trim()}`);
    if (state.tension.trim())   parts.push(`TENSIÓN DE LA ESCENA: ${state.tension.trim()}`);
  }

  const fmtState = (name: string, s: CharacterSceneState) =>
    `- **${name}** — quiere: ${s.quiere || '—'} · le preocupa: ${s.preocupa || '—'} · ` +
    `pendiente con el jugador: ${s.pendiente || '—'} · última impresión: ${s.impresion || '—'}`;

  if (narratorMode) {
    const charLines = Object.entries(state.characters)
      .map(([id, s]) => {
        const name = charNameMap.get(id);
        return name ? fmtState(name, s) : null;
      })
      .filter((l): l is string => l !== null);
    if (charLines.length > 0) {
      parts.push(`### Qué mueve por dentro a cada personaje AHORA\n${charLines.join('\n')}`);
    }
    if (state.npcs.length > 0) {
      const npcLines = state.npcs.map(
        (n) => `- **${n.nombre}** — ${n.rasgo || 'sin rasgo registrado'} · ahora: ${n.estado || '—'} · ` +
               (n.conoceAlJugador ? 'ya conoce al jugador' : 'NO conoce al jugador de nada'),
      );
      parts.push(`### PNJs recurrentes (mismas personas que en escenas anteriores — no los reinventes)\n${npcLines.join('\n')}`);
    }
  } else if (activeCharacterId && state.characters[activeCharacterId]) {
    const name = charNameMap.get(activeCharacterId) ?? 'Tu personaje';
    parts.push(`### Tu estado interior AHORA\n${fmtState(name, state.characters[activeCharacterId])}`);
  }

  if (parts.length === 0) return null;

  return (
    `## Estado interno actual\n` +
    parts.join('\n\n') +
    `\n\nEs contexto interno: no lo enuncies; que se note en lo que cada uno hace, dice y calla ` +
    `(lo de dentro puede contradecir lo de fuera: ese es el subtexto).`
  );
}

// ── Cabecera ambiental — estado del mundo ───────────────────────────────────
//
// El servidor ya ha calculado la cabecera (fecha, hora, estación, luna) a partir
// de un único contador de minutos; aquí solo se le pide al modelo que la COPIE
// literal y que declare cuánto tiempo consume lo que narra.
//
// El reparto es deliberado: el modelo es lo único que sabe si una escena ha
// durado dos minutos o media tarde, pero es pésimo manteniendo la aritmética de
// fechas turno a turno. Así que él aporta el juicio narrativo (la etiqueta) y el
// servidor aporta el cálculo (la cabecera). Ninguno hace el trabajo del otro.
// Solo se inyecta cuando la escena YA está anclada. El anclaje inicial lo
// resuelve el servidor en una llamada aparte (bootstrapWorldStateAsync): pedirlo
// aquí no funcionaba —el modelo ignoraba la petición aun estando en la posición
// de máxima obediencia— y ocupaba ~300 tok compitiendo con el resto.
function buildWorldHeaderBlock(header: string): string {
  const tags =
    `[ESCENA:22:30|dormitorio de Rika]  — dónde y cuándo ocurre de verdad (hora en 24h, o "noche"/"amanecer"/"mediodía"; el lugar es opcional)\n` +
    `[TIEMPO:+45m] · [TIEMPO:+3h] · [TIEMPO:amanecer]  — cuánto tiempo consume lo que acabas de narrar\n` +
    `[CLIMA:llovizna fría]  — solo si el tiempo atmosférico cambia de forma perceptible\n` +
    `Son marcadores técnicos: el sistema los procesa y los BORRA antes de mostrar tu respuesta. No los menciones en la narración.`;

  return (
    `## CABECERA DE ESCENA — PRIMERA LÍNEA OBLIGATORIA\n` +
    `Empieza tu respuesta con esta línea y después un salto de línea en blanco:\n` +
    `${header}\n\n` +
    `SI LA CABECERA CONTRADICE TU ESCENA, CORRÍGELA. El registro puede haberse quedado atrás; lo que tú estás narrando manda. ` +
    `Si dice que es de día y los personajes están acostándose, o nombra un lugar del que ya se marcharon, escribe la cabecera con los datos CORRECTOS y añade [ESCENA:hora|lugar] al final para que el sistema se ponga al día. ` +
    `Mientras cuadre, cópiala tal cual: no recalcules la fecha ni la estación por tu cuenta.\n\n` +
    `ETIQUETAS DISPONIBLES:\n${tags}\n\n` +
    `Usa la hora, la estación, la luna y el clima como material narrativo real —la luz, el frío, lo que se oye de noche—, no como adorno.`
  );
}

// ── Bloque de coherencia de escena — inyectado en todos los modos ───────────
// Consolida en UN solo mensaje de sistema las reglas de coherencia espacial
// (ubicación + instrucción [UBICACION:...]) y de objetos establecidos. Un solo
// bloque reduce la fatiga de directivas en el footer (menos bloques "REGLA
// ABSOLUTA" compitiendo entre sí) y ahorra un mensaje del presupuesto.
export function buildSceneCoherenceBlock(currentLocation: string | null | undefined, narratorMode = false): string {
  const location = currentLocation?.trim();
  // La instrucción de [UBICACION:…] choca con el formato de solo diálogo del
  // modo personaje (A-P3): ahí el personaje no puede emitir etiquetas, así que
  // se le pide reaccionar en el lugar actual y el desplazamiento queda en manos
  // del narrador. La red de seguridad de ubicación es de configuración (D3).
  const locationLine = location
    ? narratorMode
      ? `Ubicación actual: **${location}**. Narra los desplazamientos; si la escena cambia de sitio, emite [UBICACION:nuevo lugar] en esta misma respuesta.\n`
      : `Ubicación actual: **${location}**. No cambies de lugar por tu cuenta: si el turno implica un desplazamiento, limítate a reaccionar en el lugar actual.\n`
    : narratorMode
      ? `Si estableces un lugar, indica [UBICACION:nombre del lugar].\n`
      : `Si el turno implica un desplazamiento, reacciona en el lugar actual: no cambies de escena por tu cuenta.\n`;
  return `## Continuidad de escena\n` +
    locationLine +
    `Conserva los objetos, sus propiedades y quién los tiene ahora mismo; un objeto no cambia de manos ni reaparece solo. No inventes detalles para rellenar lagunas.` +
    (narratorMode ? ` La narración va en tercera persona; la primera persona solo en diálogo atribuido a su hablante.` : '');
}

// ── Estado del grupo (combate) — persistido desde el minijuego de combate ───
//
// Informa al modelo del HP/energía actuales del grupo y del inventario
// compartido tras el último combate. Es un bloque puramente informativo:
// el modelo NO debe gestionarlo ni mutarlo — la única fuente de verdad es
// el BattleModal, que persiste los cambios vía API.
function buildPartyStateBlock(partyState: PartyState | undefined): string | null {
  if (!partyState || partyState.members.length === 0) return null;

  const memberLines = partyState.members.map((m) => {
    const status = m.hp <= 0 ? ' (caído)' : '';
    return `- ${m.name}: ${Math.max(0, m.hp)}/${m.maxHp} PV, ${Math.max(0, m.energy)}/${m.maxEnergy} EN${status}`;
  });

  const availableItems = partyState.inventory.filter((i) => i.quantity > 0);
  const inventoryLine = availableItems.length > 0
    ? availableItems.map((i) => `${i.name} x${i.quantity}`).join(', ')
    : 'vacío';

  return (
    `## Estado del grupo (combate)\n\n` +
    `${memberLines.join('\n')}\n\n` +
    `Inventario compartido: ${inventoryLine}\n\n` +
    `Esta información es de referencia: refleja el resultado del último combate y se actualiza ` +
    `automáticamente desde el minijuego. No la modifiques ni la gestiones — úsala solo para mantener ` +
    `la coherencia narrativa (heridas, cansancio, objetos disponibles).`
  );
}

/**
 * Assembles the full context array to send to the LLM.
 * Order: global prompt → character system prompt → story context → memory → summary → conversation history
 */
export interface BuildContextResult {
  /** Mensaje de sistema y ejemplos de voz estables, antes del historial. */
  prefixCount: number;
  summaryMessage: ChatMessage | null;
  summaryForTrimmed: (additionalTrimmed: number) => ChatMessage | null;
  messages: ChatMessage[];
  /**
   * Number of trailing "footer" messages (late injections: context index, memories,
   * affinity, spatial/object coherence, narration style, last user message) appended
   * after the conversation history. trimContext must preserve at least this many
   * trailing items PLUS a few real conversation turns — otherwise, when these
   * directive blocks fill up the whole `preserveRecent` window, real history gets
   * trimmed away entirely and the LLM loses track of recent events.
   */
  footerCount: number;
}

export async function buildContext(opts: BuildContextOptions): Promise<BuildContextResult> {
  const {
    character,
    stories,
    messages,
    conversationId,
    globalSystemPrompt,
    maxMessages = 40,
    summary,
    blockSummaries = [],
    arcSummaries = [],
    characterSummary,
    groupCharacters = [],
    narratorMode = false,
    adventureMode = false,
    storyAdvance = null,
    storyPush = false,
    imagination = DEFAULT_IMAGINATION,
    actionChoices = adventureMode,
    diceDifficulty = 0,
    affinityDifficulty = DEFAULT_AFFINITY_DIFFICULTY,
    preResolvedDiceRoll,
    userDisplayName,
    characterAffinities,
    affinitySystemPrompt,
    responseFormatPrompt,
    narratorPrompt,
    characterCoherencePrompt,
    livingWorldPrompt,
    fastLlmEnabled = false,
    memoryInjectionPrompt,
    contextIndexInjectionEnabled = false,
    contextIndexInjectionMaxItems = 10,
    contextIndexInjectionPrompt,
    embeddingEnabled = false,
    embeddingProviderId,
    embeddingModel,
    narrationStylePrompt,
    currentLocation,
    partyState,
    playerSheet = null,
    playerDisplayName,
    occurredEventIds = new Set<string>(),
    deathModeActive = false,
    deathLoop = null,
    worldHeader = null,
    worldTrackingEnabled = false,
    intimacyContext = false,
    sceneState = null,
    openThreads = [],
    currentMessageIndex = messages.length,
    notes = [],
  } = opts;

  const systemParts: string[] = [];

  if (globalSystemPrompt?.trim()) {
    systemParts.push(globalSystemPrompt.trim());
  }

  // Identidad del jugador — candado anti-confusión. El nombre del usuario es SOLO
  // suyo: ningún personaje puede apropiárselo ni intercambiar su rol con el jugador.
  if (userDisplayName?.trim()) {
    systemParts.push(buildUserIdentityBlock(userDisplayName.trim()));
  }

  // Convención OOC: los paréntesis del jugador son notas de dirección solo para
  // la IA. Estático y compartido entre todos los personajes/modos → prefijo
  // cacheable. El enrutado (que los analizadores NO vean el OOC) vive en engine.
  systemParts.push(OOC_CONVENTION_BLOCK);

  // ── Reglas fijas que antes viajaban en el footer ─────────────────────────────
  // Dieta del prompt: «Mentes independientes» y la guía de hilos no cambian
  // entre turnos. En el footer (tras el historial) se recalculaban enteras en
  // cada turno sin caché posible y competían con el estado de la escena justo
  // antes de generar. Aquí se cachean una vez con el prefijo compartido. Lo que
  // sí necesita estar cerca de la generación —la sintaxis de los marcadores— se
  // recuerda en una línea compacta del ancla de escena (buildMarkersLine).
  if (livingWorldPrompt?.trim()) systemParts.push(livingWorldPrompt.trim());
  systemParts.push(THREADS_GUIDE);

  // NOTE: affinity directive is injected AFTER the character block (see below),
  // so it overrides—rather than gets overridden by—the character's base description.

  // ── Historias / mundo / lore — ANTES del bloque de personaje ────────────────
  // ORDEN CRÍTICO PARA EL PREFIX-CACHE. El caché de prefijo del LLM (DeepSeek,
  // OpenAI…) es lineal: en cuanto un token difiere respecto al turno anterior,
  // todo lo que viene después deja de cachearse. El bloque de personaje ("eres
  // X") CAMBIA cada vez que el jugador cambia de personaje interlocutor. Si las
  // historias (compartidas por todos los personajes y potencialmente enormes —
  // world lore, ubicaciones, eventos) van DESPUÉS del bloque de personaje, cada
  // cambio de personaje reprocesa todo el lore. Colocándolas ANTES, el prefijo
  // «global + identidad de jugador + mundo/lore» se mantiene cacheado aunque se
  // cambie de personaje. buildStoryBlock es puramente estático → cache-safe.
  for (const story of stories) {
    const storyBlock = buildStoryBlock(story);
    if (storyBlock) systemParts.push(storyBlock);
  }

  // Muerte del jugador — bloque estático junto al lore (compartido entre
  // personajes y modos → dentro del prefijo cacheable).
  if (deathModeActive) {
    systemParts.push(DEATH_MODE_BLOCK);
  }

  if (narratorMode) {
    // En modo narrador siempre se usa narratorPrompt, independientemente de si hay
    // historia con adventureMode. El antiguo adventurePrompt (GM con mecánicas RPG)
    // resultó letra muerta: el LLM interpretaba stats y combate a su aire porque
    // no había ningún sistema real detrás. La única diferencia observable era el
    // cierre con "¿Qué haces?" — que se puede añadir directamente al narratorPrompt.
    const allChars = character ? [character, ...groupCharacters] : groupCharacters;
    // Con muestras de voz: el narrador necesita oír cómo suena cada personaje
    // para no darles a todos la misma voz.
    const charBlocks = allChars.map((c) => buildCharacterBlock(c, true)).filter(Boolean);
    // Delimitador visual fuerte entre fichas para que el modelo no funda
    // identidades cuando hay varios personajes en escena.
    const CHAR_DELIM = '═══════════════════════════════';
    const charSection = charBlocks.length > 0
      ? `## Personajes presentes en la escena\n\n` +
        charBlocks.map((b) => `${CHAR_DELIM}\n${b}`).join('\n\n') +
        `\n${CHAR_DELIM}`
      : '';
    const basePrompt = narratorPrompt?.trim() ?? '';
    const fullNarrPrompt = basePrompt.includes('{{PERSONAJES}}')
      ? basePrompt.replace('{{PERSONAJES}}', charSection)
      : [basePrompt, charSection].filter(Boolean).join('\n\n');
    if (fullNarrPrompt.trim()) systemParts.push(fullNarrPrompt);
    // Identidad + conocimiento por personaje en un solo bloque (pegado a las
    // fichas y localizable en el debug). La sección de conocimiento solo se
    // añade con varios personajes en escena.
    if (charBlocks.length > 0) systemParts.push(buildNarratorIdentityBlock(charBlocks.length > 1));
    // El formato de acciones es un contrato del modo narrador: aquí las acciones
    // van entre asteriscos y la narración en tercera persona.
    systemParts.push(GESTURE_FORMAT_INSTRUCTION);

  } else {
    // ── Bloques COMPARTIDOS entre personajes primero (prefix-cache) ──────────
    // responseFormatPrompt, el formato de gestos, la nota de atribución del
    // historial y el aviso de aventura son IDÉNTICOS para todos los personajes
    // de la conversación. Colocados después de la ficha (que cambia al cambiar
    // de interlocutor) se reprocesaban en cada cambio de personaje (~1k tokens);
    // antes de ella quedan dentro del prefijo compartido «global + identidad +
    // lore + formato». Las reglas de mayor autoridad conductual (afinidad,
    // coherencia de escena, directivas de turno) siguen viviendo en el footer,
    // junto al punto de generación, así que la pérdida de "recencia" de estos
    // bloques es asumible frente al ahorro de caché.
    if (responseFormatPrompt?.trim()) {
      systemParts.push(responseFormatPrompt.trim());
    }
    // El formato del modo personaje es SOLO diálogo: inyectar aquí la guía de
    // gestos contradecía a responseFormatPrompt en el mismo system message (§0)
    // y el modelo resolvía la contradicción turno a turno. La guía de gestos
    // vive ahora en el modo narrador.
    // (HISTORY_ATTRIBUTION_NOTE se retiró del prompt: responseFormatPrompt ya
    // explica que no se copie el prefijo `**Nombre:**` del historial, y en modo
    // narrador el historial ya no lleva prefijos — la nota era instrucción
    // huérfana además de un mensaje de sistema más.)
    if (adventureMode) {
      systemParts.push(ADVENTURE_CONTEXT_NOTICE);
    }

    // ── A partir de aquí, contenido específico del personaje activo ──────────
    const charBlock = buildCharacterBlock(character);
    if (charBlock) systemParts.push(charBlock);

    // Other group characters
    if (groupCharacters.length > 0) {
      const otherParts: string[] = ['## Otros personajes presentes en la escena (NO eres tú):'];
      for (const c of groupCharacters) {
        // Include full description — truncating to 120 chars loses too much character context
        const desc = c.description.trim();
        const personality = c.personality.trim();
        let block = `### ${c.name}`;
        if (desc)        block += `\n${desc}`;
        if (personality) block += `\n**Personalidad:** ${personality}`;
        otherParts.push(block);
      }
      systemParts.push(otherParts.join('\n\n'));
      // Identidad + conocimiento limitado en un solo bloque: el personaje activo
      // no absorbe rasgos de los demás ni "lee" en el historial lo que no vivió.
      systemParts.push(buildSingleCharIdentityBlock(character.name));
    }
  }

  // ── Affinity + consent directive — built here, injected LATE (see below) ────
  // Kept OUT of systemParts so the large static system message (character, stories…)
  // can be fully cached by the KV cache across turns. The directive contains the
  // current affinity numbers which change whenever the fast LLM (or main LLM) updates
  // them; embedding dynamic values inside the first SYSTEM message would invalidate
  // the cache on every affinity update.
  //
  // Placing it late (after history, just before the last user message) also increases
  // its authority: LLMs weight content closer to the generation point more heavily,
  // so it overrides the character's base description even more effectively than before.
  let affinityBlock: string | null = null;
  // Reglamento detallado de romance/consentimiento — solo en turnos que lo piden.
  let intimacyBlock: string | null = null;
  // Instrucción de auto-reporte [AFINIDAD:...] — solo sin LLM rápido. Se inyecta
  // como bloque propio al FINAL del footer (justo antes del último mensaje del
  // usuario) para máxima obediencia del modelo.
  // En modo personaje, el estado emocional inyectado es SOLO el del personaje que
  // habla — no el de todo el reparto — para que no "lea" su relación con los demás.
  // En modo narrador (omnisciente) sí se muestran todas las afinidades.
  const affinitiesForBlock = narratorMode
    ? (characterAffinities ?? [])
    : (characterAffinities ?? []).filter((a) => a.characterId === character?.id);
  if (affinitiesForBlock.length) {
    const consentLines = affinitiesForBlock.map(({ name, affinity }) => {
      const romance =
        affinity >= 80 ? 'vínculo profundo — abierto/a al romance y la intimidad si la situación lo acompaña' :
        affinity >= 60 ? 'aprecio y confianza — el romance sería como mucho una semilla incipiente y cautelosa, nunca dado por hecho' :
        affinity >= 41 ? 'cordial pero SIN interés romántico — desvía los avances con naturalidad' :
        affinity >= 21 ? 'frialdad y desconfianza — ni cercanía ni romance' :
                         'hostilidad activa';
      // El dato del estado emocional no puede sonar a veto: "NO ha dado
      // consentimiento" se leía como prohibición y el modelo respondía con un
      // "no" en cada turno. Describe la temperatura y deja la decisión a la ficha.
      const intimacy = affinity >= 80
        ? 'intimidad posible según su voluntad y la situación'
        : 'el contacto íntimo no está aún establecido: le puede apetecer o no según su carácter';
      return `- ${name}: afinidad ${affinity}/100 — ${romance}; ${intimacy}`;
    });

    // ── Núcleo permanente: el estado, no el reglamento ──────────────────────
    //
    // Esto va en TODOS los turnos. Es corto a propósito: son datos (los números
    // y su lectura) más las tres reglas que aplican siempre, hable la escena de
    // lo que hable.
    //
    // El reglamento largo de romance, consentimiento y contacto físico se separó
    // a `intimacyDirective` y solo entra cuando el turno lo pide. Estaba costando
    // ~2.000 tokens en cada turno de una partida de aventuras, y con ese peso el
    // prompt entero le decía al modelo «esto va de tu relación con el jugador»
    // justo mientras el texto le pedía que los personajes tuvieran vida propia.
    const affinityCoreDirective =
      `## Estado emocional actual\n${consentLines.join('\n')}`;

    // El número marca la DIRECCIÓN, no un botón de bloqueo. Antes el reglamento
    // decía "con < 80 rechaza el contacto íntimo": eso convertía la afinidad en la
    // dueña del carácter y un personaje escrito como atrevido se comportaba como
    // tímida solo por llevar 64 puntos. Ahora el número fija la temperatura y la
    // ficha fija si ese contacto le cabe o le choca.
    const intimacyDirective =
      `## Contacto e intimidad\n` +
      `La afinidad marca la temperatura del contacto, no un permiso: decide cuánto le apetece, no si puede permitírselo. Con afinidad menor de 80 el contacto íntimo le sorprende: puede aceptarlo, apartarlo o convertirlo en algo distinto según su carácter y el momento, sin excusarse ni correspondarlo por educación. Con afinidad de 80 o más, la intimidad es posible según la personalidad y el momento, nunca obligatoria. ` +
      `Si la ficha establece un límite o un gusto concreto sobre el contacto físico, ese detalle manda sobre la afinidad: un límite de la ficha no se eleva por subir puntos y una abierta a la cercanía no se cierra por llevar menos de 80. ` +
      `Un "no" no tiene por qué ser una frase: antes de un rechazo explícito hay un abanico de respuestas que también son información (que se congele, que se ría sin devolver el gesto, que cambie de tema, que conteste otra cosa). Un rechazo en voz alta se reserva para lo que de verdad lo cruza. No repitas el mismo reglamento en cada turno: si ya lo puso de manifiesto, cambia el modo en que lo muestra. ` +
      `Si el carácter de la ficha y la afinidad se contradicen, se muestra la tensión en vez de resolverla: que dude, que pida tiempo, que se contradiga, pero no que se comporte como el número. ` +
      `Una señal de rechazo o petición de parar siempre prevalece; respeta también cualquier límite concreto del personaje.`;

    // Dificultad de afinidad de ESTA conversación: cuánta resistencia opone al
    // contacto no consentido. Va DESPUÉS del reglamento para que el nivel se lea
    // como la última palabra, pero con el orden explícito: el nivel modula la
    // resistencia, no reescribe el carácter ni abre lo que la ficha cierra.
    // Se inyecta aquí (bloques tardíos del footer) y no en el prefijo del
    // personaje: es un dato por conversación y el prefijo es lo cacheable.
    const resistanceLine = AFFINITY_RESISTANCE_DIRECTIVES[affinityDifficulty] ?? null;
    const intimacyBlockText =
      intimacyDirective +
      (resistanceLine ? `\n\n${resistanceLine}` : '') +
      `\nEl nivel modula la resistencia, no el carácter: lo que la ficha fija sobre el contacto físico sigue mandando.`;

    // El reglamento detallado solo entra cuando el turno lo justifica:
    //   · el jugador ha hecho algo físico/sexual (lo detecta el regex del engine), o
    //   · hay vínculo suficiente para que el romance esté vivo (afinidad ≥
    //     ROMANCE_LIVE_THRESHOLD, hoy 45). El umbral NO depende de la dificultad
    //     de afinidad: lo que varía por nivel es la resistencia al contacto no
    //     consentido, no la temperatura emocional del vínculo. Hacerlo dependiente
    //     multiplicaría los cruces y dejaría conversaciones nuevas sin regla.
    // Por debajo de eso, el núcleo ya dice lo único que aplica ("con < 45 no hay
    // atracción, y no se verbaliza que sea pronto"): las tres páginas sobre
    // continuidad de escenas íntimas no pintan nada en una escena de taberna.
    // El umbral estaba en 60 y dejaba el reglamento fuera casi siempre: en una
    // escena de romance la afinidad suele andar por debajo, así que la regla no
    // llegaba a estar en la mesa justo cuando hacía falta. Con 45 el texto está
    // presente desde que hay algo más que cordialidad.
    const romanceLive = affinitiesForBlock.some((a) => a.affinity >= ROMANCE_LIVE_THRESHOLD);
    const needsIntimacyRules = intimacyContext || romanceLive;

    // La tabla editable es estable: cachearla con las fichas, no repetirla
    // junto a los valores dinámicos en cada prefill.
    if (affinitySystemPrompt?.trim()) systemParts.push(affinitySystemPrompt.trim());
    // Coherencia del personaje y calibración de [AFINIDAD]: estáticas mientras
    // haya afinidades en la conversación → prefijo (ver «Reglas fijas» arriba).
    if (characterCoherencePrompt?.trim()) systemParts.push(characterCoherencePrompt.trim());
    if (!fastLlmEnabled) systemParts.push(AFFINITY_SELF_REPORT_INSTRUCTION);
    affinityBlock = affinityCoreDirective;
    intimacyBlock = needsIntimacyRules ? intimacyBlockText : null;
  }
  // ─────────────────────────────────────────────────────────────────────────────
  // NOTE: los bloques de historia/mundo/lore se ensamblan ANTES del bloque de
  // personaje (ver arriba) para mantener el prefix-cache estable al cambiar de
  // personaje interlocutor.

  // Build character name map for formatting (includes primary + group chars)
  const allKnownChars = [character, ...groupCharacters].filter(Boolean) as Character[];
  const charNameMap = new Map(allKnownChars.map((c) => [c.id, c.name]));

  // Memory scoping:
  //   · Narrator mode  → all memories for the conversation (narrator controls all characters)
  //   · Single-char    → only memories for THIS character (avoid poisoning its context with
  //                       events the character wasn't part of / doesn't know about)
  // 12 → 20 (2026-07-23), con reparto en vez de un solo corte por importancia.
  // `findByConversation` ya devuelve todo ordenado por importancia desc; un
  // simple `.slice(0, N)` favorece SIEMPRE los hechos antiguos de alta
  // importancia (heridas, objetos) y nunca deja hueco a lo nuevo de importancia
  // media (un gusto revelado, una confidencia) que ahora sí se registra —
  // quedaría enterrado para siempre bajo memorias más viejas y más "grandes".
  // Reservando un cupo por RECENCIA se asegura que lo último vivido entre
  // siempre, aunque no sea lo más importante del historial completo.
  const MEMORIES_BY_IMPORTANCE = 14;
  const MEMORIES_BY_RECENCY    = 6;
  const rawMemories = narratorMode
    ? memRepo.findByConversation(conversationId)
    : memRepo.findByConversation(conversationId, character?.id);
  const topByImportance = rawMemories.slice(0, MEMORIES_BY_IMPORTANCE);
  // El resto (fuera del cupo de importancia) se reordena por fecha: los
  // MEMORIES_BY_RECENCY más nuevos de ESE resto entran también. `remaining` ya
  // excluye `topByImportance`, así que no hace falta dedupe.
  const remaining = rawMemories.slice(MEMORIES_BY_IMPORTANCE);
  const topByRecency = [...remaining]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MEMORIES_BY_RECENCY);
  const allMemories = [...topByImportance, ...topByRecency];

  // Example dialogue (injected as few-shot examples if present, single-char mode only)
  const fewShot: ChatMessage[] = [];
  if (!narratorMode && character?.exampleDialogue?.length > 0) {
    systemParts.push('\n[Ejemplos de conversación — la voz del personaje:]');
    for (const ex of character.exampleDialogue.slice(0, 3)) {
      fewShot.push({ role: 'user', content: ex.user });
      fewShot.push({ role: 'assistant', content: ex.assistant });
    }
  }

  const systemMessage: ChatMessage = {
    role: 'system',
    content: systemParts.join('\n\n---\n\n'),
  };

  // Build history. NOTE: the "Historia hasta ahora" summary block is no longer
  // injected here at the very front — it's pushed as part of the late-injection
  // footer (close to the last user message) so it doesn't invalidate the KV cache
  // for the entire conversation history every time it changes (~every 8 messages).
  //
  // Ventana escalonada: un slice(-N) rodante desplaza el inicio del historial en
  // CADA turno una vez superados los N mensajes, invalidando el prefix-cache del
  // provider (DeepSeek, OpenAI…) en todos los turnos siguientes. En su lugar, el
  // inicio de la ventana solo avanza en saltos de WINDOW_STEP mensajes: el prefijo
  // se mantiene estable durante WINDOW_STEP turnos entre salto y salto, a cambio
  // de una ventana ligeramente más corta (entre N-WINDOW_STEP+1 y N mensajes).
  // Filtrado por testigo: en modo personaje con grupo, el personaje activo solo
  // recibe los segmentos que presenció (ver filterWitnessedMessages). Se aplica
  // ANTES de la ventana para que esta se llene con mensajes que sí verá.
  const sourceMessages =
    !narratorMode && groupCharacters.length > 0 && character
      ? filterWitnessedMessages(messages, character, allKnownChars)
      : messages;

  const WINDOW_STEP = Math.min(8, Math.max(1, maxMessages));
  const overflow    = Math.max(0, sourceMessages.length - maxMessages);
  let windowStart = Math.min(Math.max(0, sourceMessages.length - 1), Math.ceil(overflow / WINDOW_STEP) * WINDOW_STEP);
  // No empezar por una respuesta huérfana: conserva el turno user/assistant.
  if (windowStart > 0 && sourceMessages[windowStart]?.role === 'assistant' && sourceMessages[windowStart - 1].role === 'user') windowStart--;
  const trimmedMessages = sourceMessages.slice(windowStart);
  const history: ChatMessage[] = [];

  // ── Atribución de hablante en el historial ──────────────────────────────────
  // En modo personaje las respuestas son solo diálogo, sin nombre. Al convivir
  // varios personajes y el narrador en la misma conversación, los turnos
  // `assistant` del historial resultan anónimos y el modelo no puede saber quién
  // dijo cada cosa — raíz de la mezcla de identidades. Se prefija cada
  // intervención de personaje con `**Nombre:**` (el mismo formato que ya usa el
  // narrador para el diálogo), de modo que el historial es auto-explicativo en
  // ambos modos. Los mensajes del narrador ya llevan su formato canónico y no se
  // tocan. Determinista por mensaje → no afecta a la estabilidad del prefijo.
  const formatHistoryMessage = (m: Message): ChatMessage => {
    if (m.role === 'assistant' && m.characterId && !m.metadata?.narrator) {
      const name = charNameMap.get(m.characterId);
      if (name && !m.content.trimStart().startsWith(`**${name}:**`)) {
        return { role: m.role, content: `**${name}:** ${m.content}` };
      }
    }
    return { role: m.role, content: m.content };
  };

  // ── Context index injection (world-state background, further from generation) ──
  // El índice, las memorias y los resúmenes cuentan a menudo lo mismo (medido:
  // ~2.200 tok entre los tres en una partida larga). Cuando ya hay memorias o
  // resúmenes, el índice se queda en sus elementos más relevantes.
  const hasOtherRecall = allMemories.length > 0 || blockSummaries.length > 0 || Boolean(summary?.trim());
  const contextIndexCap = hasOtherRecall ? Math.min(contextIndexInjectionMaxItems, 6) : contextIndexInjectionMaxItems;
  let contextIndexBlock: string | null = null;
  if (contextIndexInjectionEnabled && contextIndexInjectionPrompt?.trim()) {
    const allItems = ctxRepo.findByConversationWithEmbeddings(conversationId);
    if (allItems.length > 0) {
      const totalNonSys     = messages.filter((m) => m.role !== 'system').length;
      const lastUserContent = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
      const userWords       = lastUserContent.toLowerCase().split(/\W+/).filter((w) => w.length > 3);

      // Try embedding-based scoring
      let queryVec: Float32Array | null = null;
      if (embeddingEnabled && embeddingProviderId && embeddingModel) {
        const embProv = provRepo.findById(embeddingProviderId);
        if (embProv?.isEnabled) {
          const embLlm = createProvider(embProv);
          if (embLlm.embed) {
            try {
              const vecs = await embLlm.embed([lastUserContent], embeddingModel);
              if (vecs[0]?.length > 0) queryVec = new Float32Array(vecs[0]);
            } catch (e) {
              console.warn('[context-index] Embedding query failed, using heuristic fallback:', e);
            }
          }
        }
      }

      const scored = allItems
        .map((item) => {
          let score: number;
          if (queryVec && item.embeddingVec && item.embeddingModel === embeddingModel) {
            // Semantic: cosine similarity dominates (60%), importance (30%), recency (10%)
            const sim   = cosineSim(queryVec, item.embeddingVec);
            const imp   = (item.importance / 10) * 0.30;
            const ratio = totalNonSys > 0 ? item.messageIndexTo / totalNonSys : 0;
            const rec   = (ratio >= 0.5 ? ratio : ratio * 0.5) * 0.10;
            score = sim * 0.60 + imp + rec;
          } else {
            score = scoreByHeuristic(item, totalNonSys, userWords);
          }
          return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, contextIndexCap)
        .map((s) => s.item);

      if (scored.length > 0) {
        contextIndexBlock = buildContextIndexBlock(scored, contextIndexInjectionPrompt);
        const semCount = scored.filter((i) => i.embeddingVec !== null && i.embeddingModel === embeddingModel).length;
        console.log(`[context-index] Injecting ${scored.length}/${allItems.length} items (${semCount} semantic, ${scored.length - semCount} heuristic)`);
      }
    }
  }

  // ── Inyección por relevancia (hilos / memorias / eventos pendientes) ────────
  //
  // El footer inyectaba CADA turno todos los hilos abiertos, todas las memorias
  // seleccionadas y todos los eventos pendientes. Cada uno es una "tarea" que el
  // modelo intenta satisfacer, y en conversaciones largas eso es lo que lo
  // empujaba a traer temas ajenos a la acción actual del jugador — la escena
  // perdía foco y la inmersión se rompía.
  //
  // Cada candidato se puntúa contra la acción presente (último mensaje del
  // jugador, reforzado con la situación del director de escena) y solo se
  // inyecta lo que conecta de verdad. Lo irrelevante deja de existir para el
  // modelo: no se le pide "no lo menciones", simplemente no lo ve.
  //
  // Dos niveles, del más barato al más preciso:
  //   1. Solapamiento léxico (SIEMPRE activo, cero costo, un solo modelo):
  //      palabras compartidas entre la acción actual y el candidato, sin
  //      acentos ni mayúsculas. No entiende de sinónimos, pero los nombres,
  //      lugares y verbos concretos — que es de lo que están hechos los hilos
  //      y los disparadores — se capturan de sobra.
  //   2. Embeddings (opcional, solo si hay proveedor configurado): similitud
  //      semántica real. Sin proveedor no se hace NINGUNA llamada extra.
  //
  // Exenciones: las memorias emocionales (ofensa/trauma/preferencia/relación)
  // NUNCA se filtran — no son temas, colorean la actitud del personaje.
  //
  // Sin señal clara (mensaje del jugador demasiado corto) no se filtra:
  // mejor inyectar todo que recortar a ciegas. No afecta al KV-cache: el
  // footer entero va tras el historial creciente y nunca forma parte del
  // prefijo cacheable.
  const lastUserContent = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const relevanceQueryWords = normalizeRelevanceWords(`${lastUserContent} ${sceneState?.situacion ?? ''}`);
  type RelevanceResult = { query: Float32Array; items: Float32Array[] } | null;
  let embedForRelevance: ((texts: string[]) => Promise<RelevanceResult>) | null = null;
  if (embeddingEnabled && embeddingProviderId && embeddingModel && lastUserContent.trim()) {
    const embProv = provRepo.findById(embeddingProviderId);
    if (embProv?.isEnabled) {
      const embLlm = createProvider(embProv);
      if (embLlm.embed) {
        const embedFn = embLlm.embed.bind(embLlm);
        const embModel = embeddingModel;
        embedForRelevance = async (texts: string[]) => {
          try {
            const vecs = await embedFn([lastUserContent, ...texts], embModel);
            if (!vecs?.[0]?.length) return null;
            return { query: new Float32Array(vecs[0]), items: vecs.slice(1).map((v) => new Float32Array(v)) };
          } catch (e) {
            console.warn('[relevance] Embedding falló; se usa el filtro léxico:', e);
            return null;
          }
        };
      }
    }
  }
  /** Puntúa un grupo de candidatos contra la acción actual del jugador.
   *  `keep` exime a los candidatos que nunca se filtran (memorias emocionales). */
  const filterByRelevance = async <T,>(
    candidates: T[],
    texts: string[],
    keep?: (c: T) => boolean,
  ): Promise<T[]> => {
    if (candidates.length === 0) return candidates;
    if (embedForRelevance) {
      const res = await embedForRelevance(texts);
      if (res) {
        return candidates.filter((c, i) =>
          (keep?.(c) ?? false) || cosineSim(res.query, res.items[i]) >= RELEVANCE_THRESHOLD,
        );
      }
      // El proveedor falló: se continúa con el filtro léxico.
    }
    // Filtro léxico (siempre disponible, sin llamadas al modelo). Sin señal
    // clara no se recorta a ciegas: se inyecta todo.
    if (relevanceQueryWords.size < 2) return candidates;
    return candidates.filter((c, i) =>
      (keep?.(c) ?? false) || isLexicallyRelevant(texts[i], relevanceQueryWords),
    );
  };

  // ── Late injections — all share the same "hold the last user message" split ──
  //
  // Injection order (furthest → closest to the generation point):
  //   1. Context index      — world-state background knowledge
  //   2. Pending plot events — script destinations (changes only when an event fires)
  //   3. Party state        — combat HP/energy/inventory snapshot (changes only after battles)
  //   4. Occurred story events — triggered events that already happened in this conv
  //   5. Memories           — character-specific past events, may include emotional coloring
  //   6. Scene coherence    — location + established objects (one consolidated block)
  //   7. Affinity block     — current relationship state + consent rules (changes often)
  //   8. Narration style    — user preference for verbosity
  //   9. Summary            — "Historia hasta ahora" (bloques inmutables; crece cada ~blockSize msgs)
  //   9b+. Quién no estuvo, tiradas, dossier, variedad, notas, cabecera, ancla
  //       de escena (con la línea de marcadores técnicos activos)
  //  10. [Last user msg]    ← generation starts here
  //
  // DIETA DEL PROMPT (2026-12): el footer queda para el ESTADO de la partida.
  // Las reglas fijas (mentes independientes, coherencia del personaje,
  // calibración de [AFINIDAD], guía de hilos) se movieron al prefijo estático:
  // aquí se recalculaban enteras cada turno (~3–6k tok sin caché) y competían
  // con la escena justo antes de generar. La sintaxis de los marcadores sigue
  // junto a la generación, en una línea del ancla. Las tiradas conservan su
  // posición en el footer (medido: en el prefijo, 0 tiradas emitidas).
  //
  // Ordered so that the blocks most likely to change between consecutive turns
  // (affinity, summary, last message) sit closest to the end. This keeps the
  // longest possible common prefix stable across turns, maximizing KV-cache reuse.
  //
  // IMPORTANT: The first SYSTEM message (character prompt + stories) MUST be fully
  // static — no per-conversation dynamic data. This is the only part that benefits
  // from the LLM's prefix KV-cache across turns. Occurred events, current location,
  // and memories are all injected HERE (footer) so they never pollute that static
  // prefix and cause needless cache misses.

  // Scene coherence (location + objects + narrator voice) is injected in all
  // modes — the narrator needs the current location just as much as a single
  // character; the voice section only applies in narrator mode.
  const sceneCoherenceBlock   = buildSceneCoherenceBlock(currentLocation, narratorMode);
  // Relevancia de los eventos pendientes contra la acción actual del jugador.
  // Sin proveedor de embeddings (o si falla) se usa el solapamiento léxico;
  // sin señal clara, `pendingRelevance` queda undefined y el bloque se
  // comporta exactamente como antes.
  let pendingRelevance: ((e: Story['persistentEvents'][number]) => boolean) | undefined;
  {
    const pendingAll = stories.flatMap(pendingEventsOf(occurredEventIds));
    if (pendingAll.length > 0) {
      const eventText = (e: Story['persistentEvents'][number]) => `${e.title}. ${e.trigger}. ${e.description}`;
      if (embedForRelevance) {
        const res = await embedForRelevance(pendingAll.map(eventText));
        if (res) {
          const scores = pendingAll.map((_, i) => cosineSim(res.query, res.items[i]));
          pendingRelevance = (e) => {
            const idx = pendingAll.indexOf(e);
            return idx >= 0 && scores[idx] >= RELEVANCE_THRESHOLD;
          };
        }
      }
      if (!pendingRelevance && relevanceQueryWords.size >= 2) {
        pendingRelevance = (e) => isLexicallyRelevant(eventText(e), relevanceQueryWords);
      }
    }
  }
  const pendingEventsBlock    = buildPendingEventsBlock(
    stories, occurredEventIds, pendingRelevance, adventureMode, storyAdvance !== null || storyPush, actionChoices,
  );
  const occurredEventsBlock   = buildOccurredEventsBlock(stories, occurredEventIds);
  const partyStateBlock       = buildPartyStateBlock(partyState);

  const needsSplit = true; // sceneCoherenceBlock is always injected, so the split always applies
  const historyBody = needsSplit ? trimmedMessages.slice(0, -1) : trimmedMessages;
  const lastMessage = needsSplit ? trimmedMessages[trimmedMessages.length - 1] : null;

  for (const m of historyBody) {
    history.push(formatHistoryMessage(m));
  }

  let footerCount = 0;

  // 1. Context index (world background — furthest from generation)
  if (contextIndexBlock) {
    history.push({ role: 'system', content: contextIndexBlock });
    footerCount++;
  }

  // 2. Pending plot events ("trama pendiente") — script destinations with triggers.
  // Changes only when an event fires, so it sits early in the footer.
  if (pendingEventsBlock) {
    history.push({ role: 'system', content: pendingEventsBlock });
    footerCount++;
  }

  // 3. Party state (combat HP/energy/inventory) — changes only after a battle resolves.
  if (partyStateBlock) {
    history.push({ role: 'system', content: partyStateBlock });
    footerCount++;
  }

  // 4. Occurred story events — triggered events that have already happened in this
  // conversation. Moved OUT of the static system message (where they invalidated
  // the prefix cache every time an event fired) into the footer.
  if (occurredEventsBlock) {
    history.push({ role: 'system', content: occurredEventsBlock });
    footerCount++;
  }

  // 5. Memories — always injected in footer (never in system message) to keep the
  // static prefix cache-stable. Uses template if configured, plain block otherwise.
  //
  // La coda "contexto silencioso" se añade EN CÓDIGO (no en la plantilla de BD,
  // que puede ser antigua): sin ella, el modelo trata las memorias reinyectadas
  // cada turno como temas pendientes y recapitula los actos del jugador una y
  // otra vez ("me regalaste…", "fuiste tan valiente…") — adulación repetitiva.
  if (allMemories.length > 0) {
    // Las memorias emocionales (ofensa/trauma/preferencia/relación) nunca se
    // filtran: no son temas de conversación, colorean cómo trata el personaje
    // al jugador AHORA. Solo los hechos/eventos/resúmenes dependen de que
    // conecten con la acción actual.
    const emotionalMemory = (m: MemoryEntry) =>
      m.type === 'offense' || m.type === 'trauma' || m.type === 'preference' || m.type === 'relationship';
    const memoriesForBlock = await filterByRelevance(
      allMemories,
      allMemories.map((m) => m.content),
      emotionalMemory,
    );
    if (memoriesForBlock.length > 0) {
      const memBlock = memoryInjectionPrompt?.trim()
        ? buildMemoryInjectionBlock(memoriesForBlock, charNameMap, memoryInjectionPrompt!)
        : buildMemoryBlock(memoriesForBlock, charNameMap);
      const silentCoda =
        `\n\nEstas memorias moldean actitud y decisiones; no son temas pendientes. No las recapitules ` +
        `(«me regalaste…», «cuando me salvaste…») salvo que la escena las traiga: lo vivido se nota en cómo se trata al jugador.`;
      console.log(`[memory] Injecting ${memoriesForBlock.length}/${allMemories.length} memories for conv ${conversationId} (${charNameMap.size} chars, template: ${Boolean(memoryInjectionPrompt?.trim())})`);
      history.push({ role: 'system', content: memBlock + silentCoda });
      footerCount++;
    }
  }

  // 6. Scene coherence anchor — location + established objects in one block.
  history.push({ role: 'system', content: sceneCoherenceBlock });
  footerCount++;

  // 6b. Bucle de muerte activo — directiva de repetición del hilo fatal.
  // Cambia solo cuando hay una nueva muerte en el bucle; cerca del punto de
  // generación porque debe imponerse a la trama pendiente y a la inercia de la
  // conversación (el footer completo queda fuera del prefijo cacheado).
  if (deathModeActive && deathLoop?.status === 'looping') {
    history.push({ role: 'system', content: buildDeathLoopDirective(deathLoop) });
    footerCount++;
  }

  // 7. Affinity + consent directive — placed AFTER scene coherence because
  // affinity values can change every turn; keeping the more static coherence
  // block earlier preserves more of the cacheable prefix.
  if (affinityBlock && needsSplit) {
    history.push({ role: 'system', content: affinityBlock });
    footerCount++;
  }

  // 7b. Reglamento de romance/consentimiento — solo cuando el turno lo justifica
  // (acción física detectada, o afinidad ≥ ROMANCE_LIVE_THRESHOLD con el romance vivo).
  if (intimacyBlock && needsSplit) {
    history.push({ role: 'system', content: intimacyBlock });
    footerCount++;
  }

  // 8. Narration style directive (user preference — overrides default verbosity)
  if (narrationStylePrompt?.trim() && needsSplit) {
    history.push({ role: 'system', content: narrationStylePrompt.trim() });
    footerCount++;
  }

  // 9. "Historia hasta ahora" — resúmenes por bloques del pasado lejano.
  //
  // Se inyectan SOLO los bloques que empiezan antes de la ventana de historial
  // vivo (messageIndexFrom < windowStart): lo que el modelo ya ve literal no se
  // re-resume. Un bloque que cruza la frontera de la ventana se inyecta entero
  // (ligera duplicación) para que nunca quede un hueco sin cubrir entre el último
  // bloque y el inicio del historial.
  //
  // Caché: el footer va tras el historial creciente y NUNCA forma parte del
  // prefijo cacheable, así que lo que importa aquí no es cuándo cambia sino su
  // TAMAÑO (se re-procesa entero cada turno) y su determinismo (mismo texto →
  // misma estimación de tokens → punto de recorte estable). Los bloques ganan en
  // ambos frentes al rodante: texto inmutable byte a byte, y crecen a saltos
  // (~blockSize msgs) en vez de re-generarse con longitud variable cada 6.
  //
  // En modo personaje con grupo, el resumen GLOBAL (cronista) filtraría escenas
  // privadas del jugador con otros personajes — el mismo agujero que el filtrado
  // de historial por testigo cierra. En su lugar se inyecta el resumen PERSONAL
  // del personaje activo (generado solo con lo que él presenció). Si aún no
  // existe, no se inyecta nada: el historial filtrado cubre lo reciente.
  const useCharacterSummary = !narratorMode && groupCharacters.length > 0;
  // El recorte por tokens puede retirar más historial que la ventana por
  // mensajes. Recalcular el resumen con ese corte evita perder ese pasado.
  const summaryForTrimmed = (additionalTrimmed: number): ChatMessage | null => {
    const pastStart = windowStart + additionalTrimmed;
    if (useCharacterSummary) {
      if (characterSummary?.trim()) {
        return {
          role: 'system',
          content: `## Historia hasta ahora (lo que TÚ has vivido)\n${characterSummary.trim()}`,
        };
      }
    } else if (pastStart > 0) {
      // Solo hay pasado fuera de la ventana si pastStart > 0; si todo el
      // historial cabe en el contexto, cualquier resumen sería redundante.
      //
      // Inyección PIRAMIDAL: el pasado lejano entra como ARCOS (cada uno condensa
      // ~4 bloques, conservando el arco relacional); el pasado cercano entra como
      // BLOQUES con su detalle completo. Un bloque cubierto por un arco no se
      // inyecta — su contenido ya viaja dentro del arco.
      // Dedupe defensivo por messageIndexFrom: en BD han existido bloques
      // duplicados (carrera de pasadas concurrentes, ya corregida) y un duplicado
      // aquí significa inyectar el mismo pasado dos veces.
      const uniqueByFrom = <T extends { messageIndexFrom: number }>(xs: T[]): T[] => {
        const seen = new Set<number>();
        return xs.filter((x) => !seen.has(x.messageIndexFrom) && seen.add(x.messageIndexFrom));
      };
      const pastBlocks = uniqueByFrom(blockSummaries.filter((b) => b.messageIndexFrom < pastStart));
      if (pastBlocks.length > 0) {
        const pastArcs = uniqueByFrom(arcSummaries.filter((a) => a.messageIndexTo < pastStart));
        const coveredByArc = (b: { messageIndexFrom: number; messageIndexTo: number }) =>
          pastArcs.some((a) => a.messageIndexFrom <= b.messageIndexFrom && a.messageIndexTo >= b.messageIndexTo);

        const entries = [
          ...pastArcs.map((a) => ({
            from: a.messageIndexFrom,
            text: `[Mensajes ${a.messageIndexFrom + 1}–${a.messageIndexTo + 1} — arco condensado]\n${a.content.trim()}`,
          })),
          ...pastBlocks
            .filter((b) => !coveredByArc(b))
            .map((b) => ({
              from: b.messageIndexFrom,
              text: `[Mensajes ${b.messageIndexFrom + 1}–${b.messageIndexTo + 1}]\n${b.content.trim()}`,
            })),
        ].sort((x, y) => x.from - y.from);

        return {
          role: 'system',
          content:
            `## Historia hasta ahora\n` +
            `Lo ocurrido antes del historial reciente, en orden cronológico (lo más antiguo primero). ` +
            `Los tramos marcados como «arco condensado» resumen etapas largas ya lejanas:\n\n` +
            entries.map((e) => e.text).join('\n\n'),
        };
      } else if (summary?.trim()) {
        // Fallback legacy: conversación anterior al sistema de bloques cuyos
        // bloques aún no se han generado — se usa el último resumen rodante.
        return { role: 'system', content: `## Historia hasta ahora\n${summary.trim()}` };
      }
    }
    return null;
  };
  const summaryMessage = summaryForTrimmed(0);
  if (summaryMessage) {
    history.push(summaryMessage);
    footerCount++;
  }

  // 9c. Fronteras de conocimiento (modo narrador) — ledger factual de qué
  // personaje presenció qué escena reciente. En modo narrador el historial no se
  // filtra por testigo (el narrador es omnisciente), así que este ancla evita que
  // un personaje "conozca" escenas privadas del jugador con otro. Cerca de la
  // generación por ser restricción dura; footer → fuera del prefijo cacheado.
  const presenceLedger =
    narratorMode && needsSplit
      ? buildPresenceLedgerBlock(trimmedMessages, allKnownChars, windowStart)
      : null;
  if (presenceLedger) {
    history.push({ role: 'system', content: presenceLedger });
    footerCount++;
  }

  // 9c-ter. Tiradas de dados, con la agresividad que pida el nivel de esta
  // conversación (`diceDifficulty`, resuelto en el engine). Iba en el prefijo
  // estático (systemParts, al principio del prompt) y el modelo nunca la
  // seguía: 0 tiradas emitidas en toda la base de datos, en ninguna
  // conversación de aventura. Mismo diagnóstico que ya resolvió el reloj del
  // mundo y la ubicación — una instrucción de "etiqueta técnica" enterrada al
  // principio de un prompt largo se diluye; cerca de la generación pesa mucho
  // más. Compartida entre narrador y personaje, como antes.
  //
  // Antes esto se cerraba con `adventureMode`; ahora manda el nivel elegido,
  // que por defecto reproduce ese mismo comportamiento (ver
  // effectiveDiceDifficulty). Así un chat sin historia de aventura puede tener
  // tiradas si el usuario las pide, que era justo el caso que fallaba.
  //
  // POSICIÓN SEGÚN NIVEL. Medido en un prompt real: aquí el bloque queda a unos
  // 12.000 caracteres del punto de generación, detrás de coherencia (7,4k) y del
  // dossier de escena, y el modelo lo ignoraba — mientras SÍ obedecía las
  // etiquetas del último bloque ([TAQUE:...], cabecera de escena). Es el mismo
  // efecto de dilución que ya sacó a esta instrucción del prefijo estático.
  // Por eso, a partir del nivel 2 se reinyecta abajo del todo (9d-octies), casi
  // pegada a la generación. El nivel 1 se queda aquí para no cambiar el
  // comportamiento de las conversaciones que ya venían funcionando así.
  // Si el árbitro dedicado (resolveDiceTriggerAsync, en el engine) ya resolvió
  // una tirada ANTES de esta generación, el narrador no tiene que decidir ni
  // pedir nada — se le entrega el resultado como hecho consumado, y ese bloque
  // va SIEMPRE cerca de la generación (9d-octies, más abajo), sea cual sea el
  // nivel: es lo más importante que no debe contradecir este turno. Aquí solo
  // se inyecta la instrucción de disparo (pedir tirada si hace falta) cuando
  // NO hay ya una resuelta — y solo en nivel 1, que mantiene su posición y
  // comportamiento históricos.
  const diceInstruction = needsSplit && !preResolvedDiceRoll ? diceRollInstruction(diceDifficulty) : null;
  if (diceInstruction && diceDifficulty <= 1) {
    history.push({ role: 'system', content: diceInstruction });
    footerCount++;
  }

  // 9d-bis. Dossier de escena — UN solo bloque, pegado a la generación a
  // propósito. Antes eran tres mensajes de sistema separados (hilos, ficha,
  // estado interno); fusionarlos en un único bloque narrativo denso reduce la
  // fragmentación justo en la zona de máxima atención del modelo — es la
  // diferencia entre leer tres avisos sueltos y recibir un briefing coherente
  // de "esto es lo que está pasando" justo antes de escribir. Cada pieza
  // conserva su propio contenido e instrucciones; solo se degrada su
  // encabezado de nivel 1 (##) a nivel 2 (###) para que cuelguen del mismo
  // bloque en vez de competir como secciones independientes.
  const demoteHeading = (block: string) => block.replace(/^## /, '### ');

  // Solo se listan los hilos que conectan con la acción actual del jugador
  // (con embeddings configurados); los demás se cuentan pero no se muestran,
  // para no convertir el footer en una lista de tareas que el modelo satura.
  const threadsForBlock = await filterByRelevance(
    openThreads,
    openThreads.map((t) => `${t.title}. ${t.description}`),
  );
  const hiddenThreadCount = openThreads.length - threadsForBlock.length;
  const threadsBlock = buildThreadsBlock(threadsForBlock, currentMessageIndex, hiddenThreadCount);

  let sheetBlock: string | null = null;
  if (playerSheet) {
    const livePlayerHp = partyState?.members.find((m) => m.id === 'player');
    sheetBlock = buildPlayerSheetBlock(
      playerSheet,
      playerDisplayName,
      livePlayerHp ? { hp: Math.max(0, livePlayerHp.hp), maxHp: livePlayerHp.maxHp } : undefined,
    );
  }

  let dossier: string | null = null;
  if (sceneState) {
    dossier = buildSceneDossierBlock(
      sceneState,
      narratorMode,
      !narratorMode ? (character?.id ?? null) : null,
      charNameMap,
      narratorMode || groupCharacters.length === 0,
    );
  }

  // Quién está presente en la escena AHORA — solo en modo narrador: es
  // información nueva (el reparto que el director de escena viene siguiendo
  // de verdad), a diferencia del modo personaje, donde el elenco visible ya
  // vive en el prefijo estático ("Otros personajes presentes en la escena").
  let presentLine: string | null = null;
  if (narratorMode && sceneState) {
    const presentNames = [
      ...Object.keys(sceneState.characters).map((id) => charNameMap.get(id)).filter((n): n is string => Boolean(n)),
      ...sceneState.npcs.map((n) => n.nombre),
    ];
    if (presentNames.length > 0) {
      presentLine = `Presentes en la escena ahora mismo: ${presentNames.join(', ')}.`;
    }
  }

  const dossierParts = [threadsBlock, sheetBlock, dossier].filter((b): b is string => b !== null).map(demoteHeading);
  if (needsSplit && (presentLine || dossierParts.length > 0)) {
    const combined =
      `## Dossier de escena — lo que está pasando ahora mismo\n` +
      (presentLine ? `${presentLine}\n\n` : '') +
      dossierParts.join('\n\n');
    history.push({ role: 'system', content: combined });
    footerCount++;
  }

  // 9d-quater. Variedad — no repitas lo último que ya dijiste. Cálculo puro
  // (sin LLM) sobre los últimos turnos de la MISMA voz que va a hablar ahora.
  // Cerca de la generación, junto al resto de restricciones de comportamiento
  // del turno.
  if (needsSplit) {
    const varietyBlock = buildVarietyBlock(
      sourceMessages,
      narratorMode,
      !narratorMode ? character?.id : null,
    );
    if (varietyBlock) {
      // La regla anti-repetición y los avisos de frase/voz viven juntos: el
      // guardián de variedad es el dato y la regla es su lectura.
      history.push({ role: 'system', content: storyAdvance || storyPush
        ? varietyBlock
        : `${varietyBlock}\n\nResponde a ESTA acción, no al resto del contexto: lo que no afecta a lo que ocurre ahora, no entra.` });
      footerCount++;
    }
  }

  // 9d-quinquies. Notas de coherencia del jugador — lista fija que el usuario
  // gestiona desde la UI (a diferencia de hilos/memoria, que genera la IA
  // sola). Se inyectan SIEMPRE, en el orden que el jugador definió, muy cerca
  // de la generación para que no pierdan peso frente al resto del contexto.
  if (needsSplit && notes.length > 0) {
    const notesBlock =
      `## NOTAS DE COHERENCIA — hechos fijos que debes respetar\n` +
      `El jugador ha anotado esto para anclar la historia. Trátalo como canon establecido, no como sugerencia:\n\n` +
      notes.map((n) => `- ${n.content}`).join('\n');
    history.push({ role: 'system', content: notesBlock });
    footerCount++;
  }

  // 9d-sexies. Recordatorio OOC — RETIRADO: el prefijo estático
  // (OOC_CONVENTION_BLOCK) ya cubre la convención completa, y el recordatorio
  // duplicado añadía un mensaje de sistema más a la fatiga de directivas del
  // footer. Con el prompt recortado, la instrucción del prefijo conserva
  // autoridad sin necesidad de la doble dosis. (La función
  // hasOocNote sigue viva: el engine la usa para el enrutado de analizadores.)

  // 9d-octies. Tiradas de dados cerca de la generación, niveles exigentes
  // (2-3) SIN tirada resuelta por el árbitro: la instrucción de disparo (pide
  // tirada si hace falta). A esa distancia del inicio el modelo la ignoraba;
  // pedir tirada para "casi cualquier acción" solo se sostiene si es de lo
  // último que lee — mismo criterio que la cabecera ambiental de 9e.
  //
  // La tirada YA resuelta (preResolvedDiceRoll) NO va aquí — va en 9f, DESPUÉS
  // de la cabecera. Verificado en vivo: puesta aquí, la cabecera (que sí exige
  // ser la última) le robaba la posición de máxima autoridad, y el modelo
  // llegó a ignorar un FALLO ya resuelto y narrar un éxito completo.
  const lateDiceBlock = needsSplit && !preResolvedDiceRoll && diceDifficulty >= 2 ? diceInstruction : null;
  if (lateDiceBlock) {
    history.push({ role: 'system', content: lateDiceBlock });
    footerCount++;
  }

  // 9d-nonies. Acciones sugeridas — solo en modo aventura. La sintaxis completa va
  // aquí y el ancla (9g) la recuerda en una línea, junto a la generación.
  if (needsSplit && actionChoices) {
    history.push({ role: 'system', content: buildActionChoicesBlock(pendingEventsBlock !== null, imagination) });
    footerCount++;
  }

  // 9e. Cabecera ambiental — debe ser lo primero que el modelo escriba, así
  // que va en la posición de máxima obediencia (el mismo criterio que el
  // auto-reporte de afinidad). Es dinámica por definición — cambia cada turno
  // con el reloj — pero eso no cuesta caché: el footer entero va tras el
  // historial creciente y nunca forma parte del prefijo cacheable.
  if (needsSplit && worldTrackingEnabled && worldHeader?.trim()) {
    history.push({ role: 'system', content: buildWorldHeaderBlock(worldHeader.trim()) });
    footerCount++;
  }

  // 9f. Tirada YA resuelta por el árbitro — el HECHO más importante de este
  // turno, y el ÚNICO bloque que va DESPUÉS de la cabecera: es lo último que
  // el modelo lee antes de generar. La cabecera solo controla la primera
  // línea (un dato mecánico, de copiar); esto controla el desenlace de la
  // acción del jugador, que es lo que de verdad hay que blindar de la
  // dilución del resto del prompt.
  if (needsSplit && preResolvedDiceRoll) {
    history.push({ role: 'system', content: buildResolvedDiceBlock(preResolvedDiceRoll) });
    footerCount++;
  }

  // 9g. Ancla de escena — el "estás aquí" en el punto de generación.
  //
  // En conversaciones largas el presente (dónde estás, quién hay, qué acaba de
  // hacer el jugador) vive a miles de tokens del punto de generación y el
  // modelo responde al CONTEXTO (hilos, memorias, eventos) en vez de a la
  // acción: habla de cosas sin relevancia para el momento y la inmersión se
  // rompe. Este bloque reafirma el presente en tres líneas en la posición de
  // máxima atención y subordina explícitamente el resto del contexto a la
  // acción actual. Dinámico por definición → footer, sin coste de caché.
  if (needsSplit && lastMessage) {
    const anchorParts: string[] = [];
    const anchorLoc = currentLocation?.trim();
    if (anchorLoc) anchorParts.push(`Estás en: ${anchorLoc}.`);
    if (sceneState) {
      const present = [
        ...Object.keys(sceneState.characters).map((id) => charNameMap.get(id)).filter((n): n is string => Boolean(n)),
        ...sceneState.npcs.map((n) => n.nombre),
      ];
      if (present.length > 0) anchorParts.push(`Presentes: ${present.join(', ')}.`);
    }
    // Voz: el ancla también reafirma QUIÉN habla y CÓMO suena. La identidad
    // (ficha + muestras) vive al inicio del prompt, a decenas de miles de
    // tokens del punto de generación; en conversaciones largas la inercia del
    // propio historial —que el modelo imita— aplana la voz y todos los
    // personajes acaban sonando igual. El recordatorio va junto a la acción,
    // y con las muestras de voz si la ficha las tiene (few-shot tardío: es el
    // ancla de estilo más potente que existe). El footer no se cachea nunca,
    // así que duplicar aquí 2 muestras no cuesta prefijo.
    if (!narratorMode && character) {
      anchorParts.push(`Eres ${character.name}: conserva tu voz —vocabulario, muletillas y ritmo con que ya has hablado— sea lo que sea la escena.`);
      const voiceSamples = (character.exampleDialogue ?? []).slice(0, 2);
      if (voiceSamples.length > 0) {
        anchorParts.push(`Así suenas:\n${voiceSamples.map((ex) => `Jugador: ${ex.user}\n${character.name}: ${ex.assistant}`).join('\n')}`);
      }
    } else if (narratorMode) {
      const cast = [character, ...groupCharacters].filter((c): c is Character => Boolean(c)).slice(0, 3);
      if (cast.length > 0) {
        anchorParts.push(
          `Registros de voz — cada uno conserva el suyo:\n` +
          cast.map((c) => `- ${c.name}: ${(c.personality.trim() || c.description.trim()).slice(0, 80)}`).join('\n'),
        );
      }
    }
    // Marcadores activos en este turno, en una sola línea. Sustituye a los
    // bloques largos («MARCADOR TÉCNICO OBLIGATORIO…») que antes repetían en el
    // footer la explicación completa de cada etiqueta: la explicación vive en
    // el prefijo; aquí solo se recuerda la sintaxis en la posición de máxima
    // atención. [UBICACION] y [TIRADA] no se repiten: ya van en «Continuidad de
    // escena» y en el bloque de tiradas, ambos en el footer.
    const markers: string[] = [];
    if (affinitiesForBlock.length > 0 && !fastLlmEnabled) markers.push('[AFINIDAD:Nombre:±N]');
    // [HILO_ABIERTO] ya no se recuerda en cada turno: ofrecerlo en la posición de
    // máxima atención invitaba a fabricar un pendiente nuevo para poder etiquetarlo
    // (su sintaxis sigue en «Hilos narrativos», en el prefijo). Solo se recuerda
    // cómo CERRAR, y solo cuando hay hilos abiertos.
    if (openThreads.length > 0) markers.push('[HILO_CERRADO:título] si tu respuesta resuelve un hilo abierto');
    if (pendingEventsBlock) markers.push('[EVENTO_OCURRIDO:título exacto] si narras un evento de la trama pendiente');
    if (deathModeActive) markers.push('[MUERTE_JUGADOR:N:causa] si el jugador muere');
    if (markers.length > 0) {
      anchorParts.push(`Marcadores técnicos, solo si aplican, en línea propia tras el último párrafo (el sistema los borra): ${markers.join(' · ')}.`);
    }
    const paceOptions = { narratorMode, hasNextEvent: pendingEventsBlock !== null, imagination };
    if (storyAdvance) {
      anchorParts.push(buildAdvanceDirective(storyAdvance, paceOptions));
    } else {
      const action = lastMessage.content.trim().replace(/\s+/g, ' ');
      anchorParts.push(`El jugador acaba de hacer esto: ${action.length > 300 ? `${action.slice(0, 300)}…` : action}`);
      anchorParts.push(
        // En modo RPG los eventos pendientes NO son fondo: son hacia donde va la historia.
        `Responde a ESTA acción. El resto del contexto (hilos, memorias, ${adventureMode ? '' : 'eventos, '}historia) es fondo: ` +
        'solo tráelo si afecta directamente a lo que ocurre ahora. No recapitules el pasado.',
      );
      if (adventureMode) anchorParts.push(buildPaceDirective(storyPush, paceOptions));
    }
    if (actionChoices) anchorParts.push(buildActionChoicesReminder(stories.flatMap(pendingEventsOf(occurredEventIds))[0] ?? null));
    history.push({ role: 'system', content: anchorParts.join('\n') });
    footerCount++;
  }

  // 10. Last user message (generation point)
  if (needsSplit && lastMessage) {
    history.push(formatHistoryMessage(lastMessage));
    footerCount++;
  }

  return { messages: [systemMessage, ...fewShot, ...history], footerCount, prefixCount: 1 + fewShot.length, summaryMessage, summaryForTrimmed };
}

// Cabeceras en español (antes «# Character:», «## Personality»…): en un prompt
// íntegramente en español, las cabeceras en inglés empujan al modelo hacia los
// patrones de rol en inglés de su entrenamiento — los más genéricos. Invalida el
// prefix-cache una vez al desplegar; después vuelve a ser estable.
//
// `includeVoiceSamples`: en modo narrador se añaden las muestras de diálogo del
// personaje DENTRO de su ficha. Antes solo existían como few-shot en modo
// personaje individual, así que el narrador no tenía ninguna referencia de voz
// y todos los personajes sonaban igual. Estático por personaje → cache-safe.
function buildCharacterBlock(char: Character, includeVoiceSamples = false): string {
  const parts: string[] = [`# Personaje: ${char.name}`];

  if (char.systemPrompt.trim()) {
    parts.push(char.systemPrompt.trim());
  }

  if (char.description.trim()) {
    parts.push(`## Descripción\n${char.description.trim()}`);
  }

  if (char.personality.trim()) {
    parts.push(`## Personalidad\n${char.personality.trim()}`);
  }

  if (char.lore.trim()) {
    parts.push(`## Trasfondo e historia\n${char.lore.trim()}`);
  }

  if (char.relations.length > 0) {
    const relText = char.relations
      .map((r) => `- ${r.relationshipType}: ${r.description}`)
      .join('\n');
    parts.push(`## Relaciones\n${relText}`);
  }

  if (includeVoiceSamples && char.exampleDialogue?.length > 0) {
    const samples = char.exampleDialogue
      .slice(0, 3)
      .map((ex) => `Jugador: ${ex.user}\n${char.name}: ${ex.assistant}`)
      .join('\n\n');
    parts.push(
      `## Muestras de voz — así habla ${char.name}\n` +
      `Su registro, ritmo y muletillas. Cuando ${char.name} hable en la narración, debe SONAR así — distinto del resto del reparto:\n\n${samples}`,
    );
  }

  const rpg = char.rpgStats;
  const hasRpg = rpg && (rpg.hp !== undefined || rpg.maxHp !== undefined || rpg.stats || rpg.abilities?.length || rpg.inventory?.length || rpg.class);
  if (hasRpg) {
    const lines: string[] = ['## Ficha RPG'];
    if (rpg.class || rpg.level !== undefined) {
      lines.push(`- Clase: ${rpg.class ?? '—'}  |  Nivel: ${rpg.level ?? '—'}`);
    }
    if (rpg.hp !== undefined || rpg.maxHp !== undefined) {
      lines.push(`- HP: ${rpg.hp ?? '?'} / ${rpg.maxHp ?? '?'}`);
    }
    if (rpg.stats && Object.keys(rpg.stats).length > 0) {
      const statStr = Object.entries(rpg.stats).map(([k, v]) => `${k} ${v}`).join(' · ');
      lines.push(`- Stats: ${statStr}`);
    }
    if (rpg.abilities?.length) {
      lines.push(`- Habilidades: ${rpg.abilities.join(', ')}`);
    }
    if (rpg.inventory?.length) {
      lines.push(`- Inventario: ${rpg.inventory.join(', ')}`);
    }
    if (rpg.notes) {
      lines.push(`- Notas: ${rpg.notes}`);
    }
    parts.push(lines.join('\n'));
  }

  return parts.join('\n\n');
}

// Purely static — no per-conversation dynamic data (no occurredEventIds, no
// currentLocation). This lets the KV-cache reuse this block across ALL turns of
// the same conversation without ever invalidating it.
//   · Events WITHOUT trigger → background world facts, shown here as "Key Events"
//   · Events WITH trigger    → handled dynamically in the footer:
//       - pending  → buildPendingEventsBlock
//       - occurred → buildOccurredEventsBlock
//   · Locations → shown in full (no proximity filtering); current-location context
//     is provided by the sceneCoherenceBlock footer block.
function buildStoryBlock(story: Story): string {
  const hasContent =
    story.globalContext.trim() || story.worldLore.trim() || story.narrativeRules.trim() ||
    story.persistentEvents.length > 0 || (story.locations?.length ?? 0) > 0;
  if (!hasContent) return '';

  const parts: string[] = [`# Contexto de la historia: ${story.name}`];

  if (story.globalContext.trim()) {
    parts.push(story.globalContext.trim());
  }

  if (story.worldLore.trim()) {
    parts.push(`## Mundo y lore\n${story.worldLore.trim()}`);
  }

  if (story.narrativeRules.trim()) {
    parts.push(`## Reglas narrativas\n${story.narrativeRules.trim()}`);
  }

  if (story.behaviorRestrictions.length > 0) {
    parts.push(`## Restricciones\n${story.behaviorRestrictions.map((r) => `- ${r}`).join('\n')}`);
  }

  // Background facts: events WITHOUT a trigger. Always shown as world truths.
  // Events WITH a trigger are handled in the footer (pending or occurred blocks).
  const factEvents = story.persistentEvents.filter((e) => !e.trigger.trim());
  if (factEvents.length > 0) {
    const events = factEvents
      .sort((a, b) => b.importance - a.importance)
      .slice(0, 5)
      .map((e) => `- [${e.title}]: ${e.description}`)
      .join('\n');
    parts.push(`## Eventos clave\n${events}`);
  }

  if (story.locations && story.locations.length > 0) {
    parts.push(buildLocationsSection(story));
  }

  if (Object.keys(story.stateVariables).length > 0) {
    const vars = Object.entries(story.stateVariables)
      .map(([k, v]) => `- ${k}: ${v}`)
      .join('\n');
    parts.push(`## Estado actual\n${vars}`);
  }

  return parts.join('\n\n');
}

// ── Ubicaciones de historia — lista completa (estática) ──────────────────────
//
// Muestra TODAS las ubicaciones con detalle completo. La ubicación actual se
// comunica por el sceneCoherenceBlock del footer (dinámico), no aquí. Esto
// mantiene el sistema de ubicaciones completamente estático para el caché KV.
//
// story.openWorld controla la regla: mapa cerrado (el narrador no inventa
// lugares) vs mundo abierto (puede crear lugares nuevos coherentes y debe
// registrarlos con [UBICACION:...]).
function buildLocationsSection(story: Story): string {
  const locs = story.locations;

  const renderLoc = (loc: (typeof locs)[number]) => {
    const locParts = [`### ${loc.name}`];
    if (loc.description.trim()) locParts.push(loc.description.trim());
    if (loc.contents.trim())    locParts.push(`**Contenido:** ${loc.contents.trim()}`);
    if (loc.exits.trim())       locParts.push(`**Salidas:** ${loc.exits.trim()}`);
    if (loc.atmosphere.trim())  locParts.push(`**Atmósfera:** ${loc.atmosphere.trim()}`);
    return locParts.join('\n');
  };

  const body = locs.map((l) => renderLoc(l)).join('\n\n');

  const rule = story.openWorld
    ? `Las siguientes ubicaciones existen en esta historia. Prefiérelas al narrar. ` +
      `Si la narrativa necesita un lugar que no está descrito aquí, puedes crearlo, ` +
      `siempre coherente con el mundo y su tono — y registra el cambio de escena ` +
      `emitiendo [UBICACION:nombre] al final de tu respuesta. Lo que SÍ está descrito ` +
      `(contenidos, salidas, atmósfera) son hechos fijos que debes respetar.`
    : `Las siguientes ubicaciones son las ÚNICAS que existen en esta historia (mapa cerrado). ` +
      `El narrador NO debe inventar lugares, objetos, puertas ni salidas que no estén descritos aquí.`;

  return `## Ubicaciones conocidas — REGLA IMPORTANTE\n${rule}\n\n${body}`;
}

// ── Trama pendiente: eventos con trigger aún no ocurridos ────────────────────
//
// Es el "guión" reintroducido: eventos con disparador que actúan como DESTINOS
// narrativos. Se inyecta en el footer (cerca del punto de generación) y cambia
// solo cuando un evento ocurre — el LLM lo marca emitiendo [EVENTO_OCURRIDO:...],
// que engine.ts parsea y persiste por conversación.
//
// Rediseñado como DIRECTOR ACTIVO: la versión anterior listaba 6 eventos en pie
// de igualdad con la instrucción pasiva "cuando la situación se acerque al
// disparador, oriéntala" — con un modelo flash eso degeneraba en deriva: nada
// empujaba al jugador hacia los eventos. Ahora se designa UN destino inmediato
// (el pendiente de mayor importancia), se destaca su UBICACIÓN, y se exige
// sembrar un gancho hacia él en cada respuesta, con el resto de eventos como
// horizonte. Guiar sin railroading: ganchos, no teletransportes.
/** Eventos con disparador aún pendientes de una historia.
 *
 *  `persistentEvents` está en orden de guion. Si ya ocurrió un evento POSTERIOR,
 *  los anteriores que nunca se marcaron quedan superados: la partida tomó otro
 *  camino (o el modelo no emitió [EVENTO_OCURRIDO]). Pedirlos como «destino
 *  inmediato» contradecía lo ya narrado — en una partida real el prompt exigía
 *  la escena del forense de las 13:00 cuando el asesino ya había confesado. */
function pendingEventsOf(occurredEventIds: Set<string>) {
  return (story: Story): Story['persistentEvents'] => {
    let lastOccurred = -1;
    story.persistentEvents.forEach((e, i) => { if (occurredEventIds.has(e.id)) lastOccurred = i; });
    return story.persistentEvents.filter(
      (e, i) => i > lastOccurred && e.trigger.trim() && !occurredEventIds.has(e.id),
    );
  };
}

function buildPendingEventsBlock(
  stories: Story[],
  occurredEventIds: Set<string>,
  isRelevant?: (e: Story['persistentEvents'][number]) => boolean,
  adventure = false,
  moving = false,
  actionChoices = false,
): string | null {
  const pending = stories.flatMap(pendingEventsOf(occurredEventIds));
  if (pending.length === 0) return null;

  // Con relevancia activa, el "destino inmediato" se elige entre los eventos
  // que conectan con la acción actual del jugador. Si ninguno conecta, el
  // bloque se omite por completo: listar los títulos (aunque sea en modo
  // "no los fuerces") los seguiría poniendo en la cabeza del modelo. El
  // evento no se pierde — sigue en la base de datos y reaparece con sus
  // instrucciones completas en cuanto la acción del jugador vuelva a
  // conectar con él.
  // En modo RPG el destino se ve SIEMPRE, en orden de guion: con el filtro, un
  // jugador que hablaba de otra cosa dejaba al modelo sin saber hacia dónde iba
  // la historia, y la escena no salía nunca de su sitio.
  const relevant = isRelevant && !adventure ? pending.filter(isRelevant) : pending;
  if (relevant.length === 0) return null;

  const sorted = (adventure ? relevant : relevant.sort((a, b) => b.importance - a.importance)).slice(0, 6);
  const [next, ...horizon] = sorted;

  const fmtEvent = (e: Story['persistentEvents'][number]) =>
    `«${e.title}» (importancia ${e.importance}/10)\n` +
    (e.location?.trim() ? `  Ocurre en: ${e.location.trim()}\n` : '') +
    `  Disparador: ${e.trigger.trim()}\n` +
    `  Qué ocurre: ${e.description.trim()}`;

  const nextLocation = next.location?.trim();
  const horizonPart = horizon.length > 0
    ? `\n\nMás adelante (no los fuerces aún):\n` +
      horizon.map((e) => `- «${e.title}»${e.location?.trim() ? ` — en ${e.location.trim()}` : ''}: ${e.trigger.trim()}`).join('\n')
    : '';

  // Condensado (2026-07-22): la versión larga gastaba ~650 tok en prosa de
  // dirección. Dos motivos para recortarla:
  //   · «En CADA respuesta siembra un gancho» era una orden de repetir lo mismo
  //     todos los turnos, y se leía como insistencia — de las causas de que los
  //     personajes suenen repetitivos.
  //   · La escalada gradual («el rumor se convierte en encargo…») intentaba
  //     suplir con prosa la falta de estado; los hilos abiertos ya lo sostienen.
  // Dieta del prompt: la sintaxis [EVENTO_OCURRIDO] pasa a la línea de
  // marcadores del ancla de escena; aquí queda el destino y cómo orientarse.
  return (
    `## Trama pendiente\n` +
    `Aún no ha ocurrido. No es una ruta fija, pero la historia avanza hacia ella.\n\n` +
    `▶ Próximo destino: ${fmtEvent(next)}\n\n` +
    (moving ? '' : `Siembra un gancho cada dos o tres respuestas, variando el tipo (un rumor, un PNJ, una señal, una necesidad práctica). `) +
    (nextLocation ? `Ocurre en «${nextLocation}»: si la escena está en otro sitio, da razones para ir y narra el trayecto. ` : '') +
    (moving ? '' : `Si el jugador se desvía, síguelo; el mundo sigue moviéndose mientras tanto. `) +
    (adventure
      ? `Como máximo un evento por respuesta. Tú puedes hacer que su disparador se cumpla; si depende de una decisión del jugador, ${actionChoices ? 'ofrécesela en las acciones sugeridas' : 'ponlo ante ella'}. ` +
        `Si ya ha ocurrido en la historia, no lo repitas: márcalo con [EVENTO_OCURRIDO:título exacto] y sigue hacia el siguiente.`
      : `Como máximo un evento por respuesta, y solo si su disparador se cumplió de verdad.`) +
    horizonPart
  );
}

// ── Eventos de guión ya ocurridos — bloque dinámico del footer ───────────────
//
// Eventos CON trigger que ya se dispararon en esta conversación. Se inyectan en
// el footer (no en el mensaje de sistema estático) para que su aparición
// progresiva no invalide el caché KV del prefijo estático.
function buildOccurredEventsBlock(stories: Story[], occurredEventIds: Set<string>): string | null {
  const occurred = stories.flatMap((s) =>
    s.persistentEvents.filter((e) => e.trigger.trim() && occurredEventIds.has(e.id)),
  );
  if (occurred.length === 0) return null;

  const lines = occurred
    .map((e) => `- [${e.title}]: ${e.description}`)
    .join('\n');

  return (
    `## Eventos del guión ya ocurridos en esta conversación\n` +
    `Estos eventos YA SUCEDIERON narrativamente. Son hechos del pasado: trátalos como ` +
    `parte de la historia vivida, no los repitas ni los narres de nuevo como novedad.\n${lines}`
  );
}

const TYPE_LABELS: Record<string, string> = {
  event: 'evento', fact: 'hecho', relationship: 'relación', preference: 'preferencia',
  summary: 'resumen', offense: 'ofensa', trauma: 'trauma',
};

/** Fallback: append a plain memory block to the system prompt when no injection template is set. */
function buildMemoryBlock(memories: MemoryEntry[], charNameMap: Map<string, string>): string {
  const grouped = new Map<string, MemoryEntry[]>();
  for (const m of memories) {
    const key = m.characterId ?? '';
    (grouped.get(key) ?? (grouped.set(key, []) && grouped.get(key)))!.push(m);
  }
  const parts = ['## Memorias activas'];
  for (const [charId, entries] of grouped.entries()) {
    const name = charNameMap.get(charId) ?? charId;
    parts.push(`### ${name}`);
    parts.push(entries.map((e) => `- [${TYPE_LABELS[e.type] ?? e.type}]: ${e.content}`).join('\n'));
  }
  return parts.join('\n');
}

/** Main injection: fills {{MEMORIAS}} in the template, grouped by character.
 *  When high-importance offense/trauma memories exist, prepends an explicit
 *  "current emotional state" block that tells the LLM how to color its response NOW.
 */
function buildMemoryInjectionBlock(
  memories: MemoryEntry[],
  charNameMap: Map<string, string>,
  template: string,
): string {
  const grouped = new Map<string, MemoryEntry[]>();
  for (const m of memories) {
    const key = m.characterId ?? '';
    const arr = grouped.get(key);
    if (arr) arr.push(m);
    else grouped.set(key, [m]);
  }

  const blocks: string[] = [];
  const emotionalStateLines: string[] = [];

  for (const [charId, entries] of grouped.entries()) {
    const name = charNameMap.get(charId) ?? charId;
    const lines = entries.map(
      (e) => `  - [${TYPE_LABELS[e.type] ?? e.type}, imp. ${e.importance}/10]: ${e.content}`,
    );
    blocks.push(`${name}:\n${lines.join('\n')}`);

    // Detect high-severity negative memories that must color the current response
    const severeNegative = entries.filter(
      (e) => (e.type === 'offense' || e.type === 'trauma') && e.importance >= 6,
    );
    if (severeNegative.length > 0) {
      const worstImp = Math.max(...severeNegative.map((e) => e.importance));
      const intensity =
        worstImp >= 9 ? 'profundamente herida o indignada, con distancia emocional marcada' :
        worstImp >= 7 ? 'claramente afectada, a la defensiva y desconfiada' :
                        'incómoda y guardada con el jugador';
      const offenseDescriptions = severeNegative
        .map((e) => `"${e.content.slice(0, 120)}${e.content.length > 120 ? '…' : ''}"`)
        .join('; ');
      emotionalStateLines.push(
        `▸ ${name} se siente actualmente ${intensity} debido a: ${offenseDescriptions}.\n` +
        `  Esto debe COLOREAR su respuesta ahora mismo: su tono hacia el jugador lleva el peso de lo ocurrido, ` +
        `aunque no lo mencione explícitamente. Ante preguntas emocionales del jugador (¿me quieres?, ¿estás bien?, etc.) ` +
        `responde desde ese estado real — no desde una versión amable y olvidadiza de sí misma.`
      );
    }
  }

  const memoriesText = blocks.length > 0 ? '\n\n' + blocks.join('\n\n') : ' (sin memorias registradas)';
  let result = template.replace('{{MEMORIAS}}', memoriesText);

  // Prepend the emotional state warning if there are severe negative memories
  if (emotionalStateLines.length > 0) {
    const emotionalHeader =
      `⚠ ESTADO EMOCIONAL ACTUAL DEL PERSONAJE (afectado por eventos previos graves):\n\n` +
      emotionalStateLines.join('\n\n') +
      `\n\n---\n\n`;
    result = emotionalHeader + result;
  }

  return result;
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── Context index helpers ─────────────────────────────────────────────────────

// Umbral de similitud coseno para la inyección por relevancia (solo cuando hay
// proveedor de embeddings): por debajo, el candidato no conecta con la acción
// actual del jugador y no se inyecta.
const RELEVANCE_THRESHOLD = 0.40;

// Palabras funcionales y abstractas muy frecuentes: compartirlas no dice nada
// sobre la conexión con la acción actual. Sin acentos (la normalización los
// quita antes de comparar).
const RELEVANCE_STOPWORDS = new Set([
  'que', 'del', 'las', 'los', 'una', 'uno', 'por', 'con', 'para', 'como',
  'cuando', 'donde', 'cual', 'cuales', 'este', 'esta', 'esto', 'ese', 'esa',
  'eso', 'esos', 'esas', 'aquel', 'aquella', 'muy', 'pero', 'porque', 'pues',
  'sin', 'sobre', 'entre', 'luego', 'ahora', 'entonces', 'tambien', 'siempre',
  'nunca', 'todo', 'toda', 'todos', 'todas', 'algo', 'alguien', 'aqui', 'alli',
  'mas', 'menos', 'hoy', 'manana', 'ayer', 'nada', 'ningun', 'ninguna', 'otro',
  'otra', 'otros', 'otras', 'cada', 'tal', 'mismo', 'misma', 'poco', 'mucho',
  'muchos', 'muchas', 'bien', 'mal', 'vez', 'veces', 'manera', 'forma', 'lado',
  'parte', 'momento', 'tiempo', 'cosa', 'cosas', 'gente', 'mundo', 'vida',
  'dia', 'noche', 'tarde', 'palabra', 'palabras', 'jugar', 'jugador', 'jugadores',
]);

/** Palabras útiles de un texto: minúsculas, sin acentos, ≥3 letras, sin
 *  stopwords. Base común del filtro léxico de relevancia. */
function normalizeRelevanceWords(text: string): Set<string> {
  return new Set(
    text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !RELEVANCE_STOPWORDS.has(w)),
  );
}

/** Relevancia léxica: el candidato conecta con la acción actual si comparte
 *  una palabra "fuerte" (≥5 letras: nombres, lugares, sustantivos concretos)
 *  o dos palabras cualesquiera. Coincidencia exacta sin stemming, a propósito:
 *  un falso negativo solo oculta el candidato un turno (sigue en la BD y
 *  reaparece cuando la acción vuelva a conectar). */
function isLexicallyRelevant(text: string, queryWords: Set<string>): boolean {
  const words = normalizeRelevanceWords(text);
  let strong = 0;
  let shared = 0;
  for (const w of queryWords) {
    if (!words.has(w)) continue;
    shared++;
    if (w.length >= 5) strong++;
  }
  return strong >= 1 || shared >= 2;
}

function cosineSim(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na  += a[i] * a[i];
    nb  += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

function scoreByHeuristic(
  item: ContextItemWithEmbedding,
  totalNonSys: number,
  userWords: string[],
): number {
  const imp   = (item.importance / 10) * 0.60;
  const ratio = totalNonSys > 0 ? item.messageIndexTo / totalNonSys : 0;
  const rec   = (ratio >= 0.5 ? ratio : ratio * 0.5) * 0.35;
  const kw    = userWords.some((w) => item.title.toLowerCase().includes(w)) ? 0.05 : 0;
  return imp + rec + kw;
}

const CTX_TYPE_LABELS: Record<string, string> = {
  event: 'Eventos', character: 'Personajes', place: 'Lugares', quest: 'Misiones',
};

function buildContextIndexBlock(items: ContextItem[], template: string): string {
  const ORDER = ['event', 'character', 'place', 'quest'] as const;
  const grouped = new Map<string, ContextItem[]>();
  for (const item of items) {
    if (!grouped.has(item.type)) grouped.set(item.type, []);
    grouped.get(item.type)!.push(item);
  }
  const sections = ORDER
    .filter((t) => grouped.has(t))
    .map((t) => {
      const label = CTX_TYPE_LABELS[t] ?? capitalize(t);
      const lines = grouped.get(t)!.map(
        (i) => `— [${i.importance}/10] ${i.title}: ${i.description}`,
      );
      return `**${label}:**\n${lines.join('\n')}`;
    });
  const text = sections.length > 0 ? '\n\n' + sections.join('\n\n') : ' (sin elementos)';
  return template.replace('{{CONTEXTO}}', text);
}
