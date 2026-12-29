// ── Control anti bucles de razonamiento ──────────────────────────────────────
//
// Algunos modelos razonadores (observado con Gemma 4) se quedan a veces dando
// vueltas dentro de su razonamiento y nunca llegan a escribir la respuesta. El
// motor vigila el razonamiento mientras llega; si detecta un bucle corta la
// petición y la repite con un aviso oculto (buildLoopNudge), que no se guarda en
// el historial de la partida.

/** repeticion: vuelve una y otra vez sobre el mismo texto.
 *  longitud: razona sin fin sin repetirse literalmente.
 *  sin-respuesta: el modelo terminó (o agotó sus tokens) razonando, sin responder. */
export type ReasoningLoopKind = 'repeticion' | 'longitud' | 'sin-respuesta';

export const MAX_REASONING_ATTEMPTS = 3;

/** Tope de caracteres (~8.000 tokens): red de seguridad para los bucles que
 *  reformulan la misma duda con otras palabras. */
export const MAX_REASONING_CHARS = 32_000;

const TAIL_WINDOW = 6_000;
const TAIL_CHECK_EVERY = 200;
const MIN_REPEATED_CHARS = 400;

const NGRAM = 6;
// Un razonamiento normal puede escribir un borrador y retocarlo un par de veces:
// solo cuenta como repetido lo que ya había aparecido al menos 3 veces antes.
const PRIOR_SEEN = 3;
const WORD_WINDOW = 240;
const REPEATED_RATIO = 0.65;

/** ¿Acaba el texto en un mismo fragmento repetido 3 veces o más seguidas?
 *  Función de prefijo (KMP) sobre el texto invertido: coste lineal. */
export function hasRepeatedTail(text: string): boolean {
  const chars = text.slice(-TAIL_WINDOW).split('').reverse();
  const fail = new Array<number>(chars.length).fill(0);
  for (let i = 1, k = 0; i < chars.length; i++) {
    while (k > 0 && chars[i] !== chars[k]) k = fail[k - 1];
    if (chars[i] === chars[k]) k++;
    fail[i] = k;
    const length = i + 1;
    const period = length - k;
    if (length >= MIN_REPEATED_CHARS && length >= period * 3) return true;
  }
  return false;
}

/** Detector incremental: se alimenta con cada trozo de razonamiento. */
export class ReasoningLoopDetector {
  private chars = 0;
  private tail = '';
  private sinceTailCheck = 0;
  private partialWord = '';
  private readonly lastWords: string[] = [];
  private readonly seen = new Map<string, number>();
  private readonly flags: boolean[] = [];
  private repeated = 0;

  push(chunk: string): ReasoningLoopKind | null {
    this.chars += chunk.length;
    this.tail = (this.tail + chunk).slice(-TAIL_WINDOW);
    this.sinceTailCheck += chunk.length;

    const words = (this.partialWord + chunk).toLowerCase().split(/[^\p{L}\p{N}]+/u);
    this.partialWord = (words.pop() ?? '').slice(-100);
    for (const word of words) if (word) this.addWord(word);
    if (this.flags.length === WORD_WINDOW && this.repeated >= WORD_WINDOW * REPEATED_RATIO) return 'repeticion';

    if (this.sinceTailCheck >= TAIL_CHECK_EVERY) {
      this.sinceTailCheck = 0;
      if (hasRepeatedTail(this.tail)) return 'repeticion';
    }
    return this.chars > MAX_REASONING_CHARS ? 'longitud' : null;
  }

  private addWord(word: string): void {
    this.lastWords.push(word);
    if (this.lastWords.length > NGRAM) this.lastWords.shift();
    if (this.lastWords.length < NGRAM) return;
    const key = this.lastWords.join(' ');
    const before = this.seen.get(key) ?? 0;
    this.seen.set(key, before + 1);
    const isRepeated = before >= PRIOR_SEEN;
    this.flags.push(isRepeated);
    if (isRepeated) this.repeated++;
    if (this.flags.length > WORD_WINDOW && this.flags.shift()) this.repeated--;
  }
}

/** Guía preventiva del footer. Las reglas del turno son muchas y algunas tiran en
 *  direcciones opuestas («pide SIEMPRE tirada» / «sin riesgo no hace falta»): sin
 *  un desempate explícito, el modelo puede reabrir la misma duda sin fin. */
export const REASONING_GUIDE_BLOCK =
  `## Cómo razonar este turno\n` +
  `Piensa poco y una sola vez: qué ha hecho el jugador, cómo reacciona la escena y qué marcadores técnicos tocan. Después escribe la respuesta.\n` +
  `Mientras piensas, no redactes borradores de la respuesta ni repases las instrucciones una por una. Una decisión tomada no se reabre: si dudas entre dos opciones válidas, quédate con la primera.\n` +
  `Si dos instrucciones parecen chocar, no lo analices: manda lo que ocurre en la escena, después la ficha del personaje y por último el formato.`;

/** ¿Conviene inyectar la guía? Gemma 4 puede razonar aunque el ajuste esté
 *  apagado, si el servidor de inferencia lo trae activado por su cuenta. */
export function needsReasoningGuide(reasoningEnabled: boolean, model: string | undefined): boolean {
  return reasoningEnabled || /gemma[-_ ]?4/i.test(model ?? '');
}

/** Mensaje oculto con el que se repite la petición. `attempt` es el número del
 *  intento que va a empezar (2 o 3). */
export function buildLoopNudge(attempt: number): string {
  return (
    `## Aviso del sistema (no lo ha escrito el jugador)\n` +
    `En el intento anterior te quedaste en un bucle de razonamiento y no llegaste a responder. ` +
    (attempt >= MAX_REASONING_ATTEMPTS
      ? `No razones más: escribe directamente la respuesta. `
      : `Esta vez razona en cinco frases como máximo, sin borradores ni comprobaciones repetidas, y escribe la respuesta. `) +
    `Ante cualquier duda, elige la primera opción razonable y sigue: es mejor una respuesta con un detalle imperfecto que ninguna. ` +
    `Escribe la respuesta completa a la acción del jugador, con el formato habitual, y no menciones este aviso.`
  );
}
