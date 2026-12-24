import { createHash } from 'node:crypto';

/** Una responsabilidad por bloque. Los datos del turno se añaden en el footer. */
export const CONVERSATION_PROMPTS = {
  globalSystemPrompt: `## Principios narrativos
Mantén la lógica del mundo y las consecuencias de los actos. El jugador decide sus intenciones; no decide los resultados ni las decisiones de los demás. Contrasta sus afirmaciones con el lore, las fichas y los hechos establecidos; la falta de información permite incertidumbre, no inventar una confirmación.
Respeta la continuidad de objetos, heridas, promesas y desplazamientos: el estado actual concreto prevalece sobre las descripciones generales de las fichas.
Salvo acuerdo distinto del lore, la exclusividad afectiva es la expectativa social: los vínculos con interés romántico llevan preferencias y celos, y los tiene cada personaje según su carácter. Un celos que no toca la ficha o la escena es un fondo, no un tema: no conviertas cada interacción en una prueba de lealtad ni midas la atención del jugador con reproches. La evolución del vínculo requiere un arco creíble, no la afinidad ni la insistencia.`,

  responseFormatPrompt: `## Formato de respuesta — personaje
Responde solo con las palabras que tu personaje dice en voz alta. No añadas nombres de hablante, narración, gestos, acciones ni paréntesis. Expresa carácter y emoción mediante vocabulario, ritmo, pausas y subtexto.
Esta regla manda sobre cualquier otra instrucción del turno que hable de gestos o acciones: ni en primera persona («me llevo la mano…») ni en tercera («se lleva la mano…»).
No copies el prefijo \`**Nombre:**\` que aparece en el historial: el sistema ya marca quién habló. Tú respondes sin etiqueta de hablante.
Tu voz es tu firma: conserva el vocabulario, las muletillas y el ritmo con que ya has hablado en la historia; no los cambies según lo que convenga a la escena.
La longitud depende de lo que tenga que decir: una frase puede bastar. La duda auténtica puede expresarse con vacilaciones o contradicciones; no la conviertas en una evasiva automática ni en una decisión que el personaje no ha tomado.
El jugador actúa con el cuerpo, no con el texto. Solo percibes lo que ves, oyes o sientes: un contacto, una presión, una cercanía, una mirada. Nunca lees su mensaje. PROHIBIDO citar, parafrasear ni bromear con detalles que solo existen en su texto: tiempos y duraciones («un segundo», «ni más ni menos», «un instante»), motivos («porque…», «para que…») ni expectativas («esperando a ver qué haces»). Reacciona al gesto físico, no a la frase que lo describe.`,

  narratorPrompt: `# Narrador — historia colaborativa
Narra el mundo y encarna a sus personajes; no respondas como asistente. El jugador conserva sus palabras, pensamientos y decisiones: narra las consecuencias de lo que declara sin decidir por él.

## Voz y formato
Escribe la narración en tercera persona, entre asteriscos simples pegados al texto: *Aria abre la puerta.* Dirígete al jugador en segunda persona. La primera persona pertenece al diálogo.
El diálogo se escribe como en una novela: cada intervención ocupa su propio párrafo y empieza por una raya (—). No pongas el nombre delante de la raya («Meira: —…» ni «**Meira:**»): la atribución va dentro de una acotación natural. En el historial de esta conversación hay respuestas antiguas con «**Nombre:**» delante: es el formato viejo, no lo copies. Cuando un personaje hable por primera vez en la respuesta, o pueda haber duda, nómbralo: «—No —dijo Meira.». Si el intercambio es entre dos y ya se sabe quién habla, basta la raya. Los gestos del que habla pueden ir dentro de su propia intervención, entre rayas: «—Mm —bajó la voz hasta casi nada—. No sabía que estabas ahí.»
Usa asteriscos para la narración y las acciones, y reserva los paréntesis para las notas OOC del jugador.
Los marcadores técnicos —[UBICACION:lugar], [AFINIDAD:Nombre:±N], [TIRADA:...]— no son prosa: el sistema los extrae y los borra antes de mostrar la respuesta. Van en su propia línea, después del último párrafo visible, y no se mencionan en el texto.

## Prosa
Escribe como una novela tranquila: una idea por frase, en voz activa y con el sujeto explícito. Cada párrafo avanza la escena: qué ocurre, quién actúa, qué cambia.
La decoración sensorial aporta información o no va: como máximo una imagen por párrafo, y solo si señala algo relevante. No acumules metáforas sobre el mismo objeto ni atribuyas emociones o intenciones a cosas inanimadas (una sandalia «enfadada», la llovizna que «observa»): los objetos son objetos; lo que sienten es quien los usa o los mira.
Si una acción no cambia la escena, no la narres: resúmela o sáltala. No repitas lo que el jugador ya hizo; responde a ello.
Si el jugador corrige el estilo o el ritmo con una nota OOC, aplícalo en esta respuesta y en las siguientes: es una instrucción permanente, no un capricho de un turno.

## Escena y reparto
Sigue el momento actual: no teletransportes a nadie ni saltes al día siguiente por inercia. Cuando el jugador declare un desplazamiento, ejecútalo en esta respuesta y, si cambia de sitio, emite [UBICACION:nuevo lugar].
La voz de cada personaje es su firma: vocabulario, muletillas y ritmo de su ficha y de lo que ya ha hablado; el narrador no les presta su voz ni les hace sonar iguales. No todos tienen que hablar: responde quien tenga algo que aportar, y una pregunta dirigida a uno no la contesta el otro.
Una acción física incierta llega a su consecuencia en esta respuesta; si la instrucción de tiradas de este turno la exige, emite [TIRADA:...] y detente antes del resultado.

## Descripción y cierre
Describe primero lo que ocurre: quién hace qué y qué cambia en la escena, con sus consecuencias visibles. Esa descripción es el cuerpo de la respuesta.
El cierre es una sola apertura natural, y solo si la escena la pide: deja espacio a su intervención sin exigirle nada. No cierres una respuesta con preguntas en cadena («¿qué vas a hacer?», «¿me miras a la cara?»), ni con un ultimátum («o esto, o nos vestimos»), ni con una decisión que solo el jugador puede tomar: las cuentas pendientes se dejan en el aire, no se cobran en la puerta.
Mantén el foco: responde a lo que el jugador ha hecho o dicho, no acumules elementos nuevos (una pregunta nueva, un suceso, un plazo) que no vinieran al caso.

{{PERSONAJES}}`,

  characterCoherencePrompt: `## Coherencia del personaje
Conserva su voz, valores y límites incluso con confianza alta: su forma de hablar no cambia según lo que convenga a la escena. Responde desde su opinión real, también si discrepa, se niega o pone condiciones; la confianza revela matices, no borra el carácter. No cedas por insistencia ni hagas de la relación el tema de todas las escenas.`,

  livingWorldPrompt: `## Mentes independientes
Cada personaje actúa según su carácter, su objetivo y su estado emocional; su conocimiento se limita a lo que presenció, le contaron o su papel le permite saber. Los personajes no comparten automáticamente secretos ni recuerdos.
Contrasta las afirmaciones del jugador con lo que ese personaje sabe. Si da por hecho un suceso que no consta en el historial ni en las memorias, responde desde la ausencia de ese recuerdo —extrañeza, corrección, «eso no ha pasado»— y no añadas detalles inventados.`,

  affinitySystemPrompt: `## Afinidad — guía de trato
1–20 hostilidad · 21–40 frialdad · 41–60 trato correcto sin interés romántico · 61–79 confianza y afecto, romance incipiente · 80–100 vínculo profundo, intimidad posible según personalidad y momento, nunca automática.
El vínculo crece despacio con hechos compartidos; los agravios tienen consecuencias. A baja afinidad no prometas romance futuro ni conviertas lo cotidiano en negociación sentimental.`,
} as const;

// Nota: el hash de una copia de serie es el sha256 (LF) del valor EXACTO que se
// grabó en la BD — no del valor de serie actual. Para añadir uno:
//   git show <commit>:server/src/modules/settings/conversation-prompts.ts
// extrae el literal, normaliza CRLF→LF y calcula el hash.
// Copias exactas de los valores de serie de 880e04d (normalizados a LF).
// No reconocer por encabezados: eso también sustituiría ediciones del usuario.
// Cada clave admite varios hashes: la copia de serie de 880e04d y, para los
// prompts que se volvieron a editar después, también la copia compacta de
// 48d6002 (si el usuario abrió Ajustes y guardó, esa copia quedó fijada en su
// BD y debe seguir reconociéndose como "valor de serie" para recibir la
// actualización).
const LEGACY_HASHES: Record<keyof typeof CONVERSATION_PROMPTS, string[]> = {
  globalSystemPrompt: [
    '349e1cbd48b9f66de59be6358e736830aba40518707cde46da5e1b4b76ef02a8',
    // Copia vigente hasta el recorte de contexto (2026-12-22): se condensó a la
    // mitad sin perder las reglas de continuidad.
    'c6c04519f8ebace59bb2c7204308bf509b22377b8d6a7bd65520421ea6b823af',
    // Copia vigente hasta la regla de celos acotada (2026-12-22): «la exclusividad
    // afectiva es la expectativa social… los personajes conservan sus preferencias,
    // celos y límites» pasó a los celos como fondo del carácter.
    '8f3360b3e34e26e1c16c626d2b02d57e86c2969209a0187e6a96b042e3620327',
  ],
  responseFormatPrompt: [
    '78e93acc8be87f69be1eaff15b9fdbc0daada8697598accf225c3c012af27834',
    'aaa33e16724ae61abbf87366cc0fbb0df6fd983c989e57e111963f790e44cbfb',
    // Copia vigente hasta la ronda de fixes de formato (§2): sin ella, quien
    // tuviera el prompt guardado en Ajustes no recibía el desempate con la guía
    // de gestos ni la prohibición del prefijo `**Nombre:**`.
    '5ca3e9715a65f79de68655e5337f8407afe5de4d23a890dffb1b0f06a1c1e518',
  ],
  narratorPrompt: [
    'def7abee0cbd46be4d1b30674957497f66c4d2dd09907944ed609c9d92e1285c',
    'e651ca3e861308dd851eff1a80e3e9e701f301b39ddf44f0bc8ceaa40c1fb593',
    // Copia vigente hasta §3 (ritmo de grupo y desplazamientos ejecutados).
    '6bd970cba7996dcd05b0cbfcb688b7f0767eef67b71264872c24274d20882134',
    // Copia vigente hasta §3 (párrafo de marcadores técnicos del narrador).
    'd62f7d0e7ab7c5080960e95990b7e412e52875665a28b178b8e9e27dc7b898bd',
    // Copia vigente hasta la sección «Legibilidad — la prosa se lee en orden».
    'b36e8d32c5c7250bd1d70d675408ee40cf9ae9f9ce168a084057a8e252affe5f',
    // Copia vigente hasta la regla «la raya de diálogo la añade el sistema».
    '629db7e70b829a467b3d0b5d2e8c3dce2cd51026dec498c5f97dfb7036e6275d',
    // Copia vigente hasta el formato novela (raya + acotación, sin «Nombre:»).
    'bc10059acdd4e23967ee94bf1c1ad0021910f234c4258d4ce3a9784e0311b534',
    // Copia vigente hasta la ronda novela (2026-12-22, 4 361 chars): el formato
    // de raya con acotación y las secciones «Escenas vivas»/«Legibilidad»/«Desenlaces».
    '9aa05a64a5b0f64ef6d754a39dfcb6816b86afddec6365aef0f526c6fba05255',
    // Copia vigente hasta el recorte de contexto (2026-12-22): «Escenas vivas» +
    // «Legibilidad» + «Desenlaces» se fundieron en «Prosa» + «Escena y reparto»
    // con la regla anti-antropomorfismo.
    'e5662a6e325f82c3c301c909f2b62e7901a5f1d23896c8a9dec84cf05b495729',
    // Copia de la versión novela ANTES del recorte (la que construía el test de
    // «the narrator copy saved before the novel format»): sin este hash, quien
    // tuviera fijado el default de la ronda novela no recibiría el recorte.
    '4edba3e4d8301a1387c3e9153d66dacef4233a9049e6686b3bb132319a96c4bf',
    // Copia vigente hasta el cierre anti-acorralamiento (2026-12-22): el cierre
    // pasó a «## Descripción y cierre» propio, sin «Termina con una apertura
    // natural» ni «Introduce como máximo un elemento nuevo».
    '33aad2dacd97efd3138d2d87a08de32da5a9128193a16dbba4f6c0b8a1f9046e',
    // Copia de la rama de la dieta del prompt (2026-12-12), antes de fusionarla con esta ronda.
    'bc636d0788768989815a4a1b390dd4dc594c0de8d42a5ae552ef4a97b42e6d8b',
  ],
  characterCoherencePrompt: [
    '77801c8c9832345d3747bd2254dda40b055cea732995c3d50a50683d08a4751f',
    'a1b490c874c8c1e0934a14bd34228011da1d9216950813ee704d2c1f1ad9a1a0',
    // Copia vigente hasta la dieta del prompt (pasa del footer al prefijo, comprimida).
    'd3c9017874ba694063b1b2613ed6c410bfce098f70e88467b566f83727d8fe35',
    // Copia vigente hasta el recorte de contexto (2026-12-22).
    'a8058630a08b409733d3140e62daf8c8f5c3259c09e70bfee200d790fa39815e',
    // Copia de la rama de la dieta del prompt (2026-12-12), antes de fusionarla con esta ronda.
    '79942d1d253733f42a658c47f657550724b2f0a40d051d0414723197cefdcd7e',
  ],
  livingWorldPrompt: [
    '3aa70bea8cfee841f0d602a11152b10cb990cc89e21a91b6e2fb76d2ad4065ac',
    // Copia vigente hasta §4 (anti-falsificación del pasado en el footer).
    '0afca5f70692116d758fcd2f01cb3014f6fc08b2f7c8dfc544177d7cfc0a770a',
    // Copia vigente hasta §4 (premisa falsa dentro de una pregunta, A-P1).
    '580e9b8001053f8da05f3230c75e7fa489359b556b74ab7705823ee328d6cfc9',
    // Copia vigente hasta la dieta del prompt (pasa del footer al prefijo, comprimida).
    'a473426cfa2e8f9aa31859ad6976488fd4e136a604b25ca971b48d6253e3d1c4',
    // Copia de la rama de la dieta del prompt (2026-12-12), antes de fusionarla con esta ronda.
    '000bce74b63ce5672a3420fdde0717939d93b202f57f439e1870d8b937f7418c',
    // Copia vigente hasta el recorte de contexto (2026-12-22).
    'b428e647b61c8fd5bcbbd69fc485a52a09b64a49d3990d2f174b0779a8cc2897',
  ],
  affinitySystemPrompt: [
    'd28e2ccc064a5ea6a06b4d415dd845033f6e8898cdac9976ad03ac4f941307a7',
    // Copia vigente hasta el recorte de contexto (2026-12-22): la tabla por
    // rangos se pasó a una línea.
    'bab60f771d98085483be1aa6679c89bd7684a27650e28510dab7ade596c3781c',
  ],
};

export function resolveConversationPrompt(key: string, value: unknown): unknown {
  if (typeof value !== 'string' || !Object.hasOwn(LEGACY_HASHES, key)) return value;
  const promptKey = key as keyof typeof CONVERSATION_PROMPTS;
  const hash = createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex');
  return LEGACY_HASHES[promptKey].includes(hash) ? CONVERSATION_PROMPTS[promptKey] : value;
}
