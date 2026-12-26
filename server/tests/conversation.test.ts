import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { sql } from 'drizzle-orm';
import type { Character, Message, ChatMessage, Story, NarrativeThread } from '@rpgspeak/shared';
import { initDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrations.js';
import { messages as messagesTable } from '../src/db/schema.js';
import { generateStream } from '../src/core/conversation/engine.js';
import { buildContext, buildVarietyBlock } from '../src/core/conversation/context-builder.js';
import { trimContext, trimContextWithSummary, estimateContextTokens } from '../src/core/conversation/context-trimmer.js';
import { CONVERSATION_PROMPTS, resolveConversationPrompt } from '../src/modules/settings/conversation-prompts.js';
import { ProviderRepository } from '../src/modules/providers/provider.repository.js';
import { stripTechnicalTags, charsInScene, resolveLegacyAffinityTags, shouldCheckPreviousVoice, detectFirstPersonNarration } from '../src/core/conversation/engine.js';
import { buildSyncPayload } from '../src/modules/generate/generate.routes.js';
import { effectiveAffinityDifficulty, ROMANCE_LIVE_THRESHOLD } from '@rpgspeak/shared';
import type { AffinityDifficulty } from '@rpgspeak/shared';

// Base aislada en memoria: ninguna prueba abre los datos de una partida real.
const db = initDb(':memory:');
db.run(sql`CREATE TABLE memory_entries (id TEXT, conversation_id TEXT, character_id TEXT, type TEXT, content TEXT, importance INTEGER, is_active INTEGER, created_at TEXT, updated_at TEXT)`);
db.run(sql`CREATE TABLE providers (id TEXT PRIMARY KEY, name TEXT, type TEXT, base_url TEXT, api_key TEXT, default_model TEXT, is_enabled INTEGER, config TEXT, created_at TEXT, updated_at TEXT)`);

const character: Character = {
  id: 'aria', name: 'Aria', userId: null, ownerName: null, storyIds: [], avatar: null,
  description: 'Exploradora humana', personality: 'Reservada', systemPrompt: '', lore: '',
  exampleDialogue: [{ user: 'Hola', assistant: 'Te escucho.' }], tags: [], temperature: 0.8,
  modelId: null, providerId: null, contextLength: 32768, memoryEnabled: true,
  memoryType: 'rolling', memoryWindow: 40, llmParams: {}, relations: [], rpgStats: {},
  imageDescription: null, gallery: [], createdAt: '', updatedAt: '',
};

function message(i: number, content = `Turno ${i}`, characterId: string | null = i % 2 ? 'aria' : null): Message {
  return {
    id: String(i), conversationId: 'test', parentId: null, branchId: 'main',
    role: i % 2 ? 'assistant' : 'user', content, characterId,
    tokens: 0, isActive: true, metadata: {}, createdAt: '', updatedAt: '',
  };
}

const options = {
  character, stories: [], conversationId: 'test', ...CONVERSATION_PROMPTS,
  userDisplayName: 'Jugador', maxMessages: 60,
};

test('affinity, location and notes cannot change the stable system or voice examples', async () => {
  const messages = [message(0), message(1), message(2)];
  const first = await buildContext({ ...options, messages,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }], currentLocation: 'Taberna' });
  const second = await buildContext({ ...options, messages,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 85 }], currentLocation: 'Bosque' });
  assert.equal(first.prefixCount, 3);
  assert.deepEqual(first.messages.slice(0, first.prefixCount + 2), second.messages.slice(0, second.prefixCount + 2));
  assert.doesNotMatch(first.messages[0].content, /afinidad 50\/100|Taberna/);
  assert.match(second.messages.slice(-second.footerCount).map((m) => m.content).join('\n'), /afinidad 85\/100|Bosque/);
});

test('small windows always retain the current user message', async () => {
  for (const maxMessages of [1, 2, 3, 4, 7, 8, 60]) {
    const messages = Array.from({ length: 101 }, (_, i) => message(i));
    const result = await buildContext({ ...options, messages, maxMessages });
    assert.equal(result.messages.at(-1)?.content, 'Turno 100');
    assert.equal(result.messages.at(-1)?.role, 'user');
    assert.equal(result.messages.slice(result.prefixCount).find((m) => m.role !== 'system')?.role, 'user');
  }
});

test('character context excludes private scenes with another character', async () => {
  const other = { ...character, id: 'bren', name: 'Bren' };
  const messages = [message(0, 'Te cuento un secreto'), message(1, 'El secreto privado', 'bren'), message(2, 'Hola Aria')];
  const result = await buildContext({ ...options, messages, groupCharacters: [other],
    summary: 'Resumen global privado', characterSummary: 'Solo recuerdos propios' });
  const text = result.messages.map((m) => m.content).join('\n');
  assert.doesNotMatch(text, /El secreto privado|Te cuento un secreto|Resumen global privado/);
  assert.match(text, /Solo recuerdos propios/);
  assert.equal(result.messages.at(-1)?.content, 'Hola Aria');
});

test('variety reminder only appears for repeated phrases or openings of the active voice', () => {
  const distinct = [message(1, 'La puerta cruje al fondo del corredor.'), message(3, 'Mira ese mapa antes de salir.')];
  assert.equal(buildVarietyBlock(distinct, false, 'aria'), null);
  const repeated = [message(1, 'Te mira a los ojos y espera.'), message(3, 'Te mira a los ojos y sonríe.')];
  assert.match(buildVarietyBlock(repeated, false, 'aria')!, /Te mira a los ojos/);
  assert.equal(buildVarietyBlock(repeated.map((m) => ({ ...m, characterId: 'otro' })), false, 'aria'), null);
  const narrated = [message(1, '| Noche | 22:30 | Taberna |\n\nUna rama rompe el silencio del bosque.', null),
    message(3, '| Noche | 22:30 | Taberna |\n\nBren busca la llave entre sus cosas.', null)];
  assert.equal(buildVarietyBlock(narrated, true, null), null);
});

test('token trimming protects examples, footer and current message, respecting budget', () => {
  const header: ChatMessage[] = [{ role: 'system', content: 'Reglas' }, { role: 'user', content: 'Ejemplo' }, { role: 'assistant', content: 'Voz' }];
  const history: ChatMessage[] = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ${'x'.repeat(120)}` }));
  const footer: ChatMessage[] = [{ role: 'system', content: 'Datos del turno' }, { role: 'user', content: 'Actual' }];
  const result = trimContext([...header, ...history, ...footer], 450, 8, { prefixCount: 3, requiredRecent: 2 });
  assert.deepEqual(result.messages.slice(0, 3), header);
  assert.deepEqual(result.messages.slice(-2), footer);
  assert.equal(result.messages[3].role, 'user');
  assert.ok(estimateContextTokens(result.messages) <= 450);
});

test('token trimming can relax recent history but never discard a mandatory footer', () => {
  const messages: ChatMessage[] = [{ role: 'system', content: 'reglas' },
    ...Array.from({ length: 6 }, (_, i): ChatMessage => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(400) })),
    { role: 'system', content: 'canon' }, { role: 'user', content: 'actual' }];
  const result = trimContext(messages, 50, 8, { requiredRecent: 2, prefixCount: 1 });
  assert.ok(result.estimatedTokens <= 50);
  assert.deepEqual(result.messages.slice(-2), messages.slice(-2));
  assert.throws(() => trimContext(messages, 10, 8, { requiredRecent: 2, prefixCount: 1 }), /superan el presupuesto/);
});

test('ordinary new turns do not slide the history cut on every request', () => {
  const make = (length: number): ChatMessage[] => [{ role: 'system', content: 'reglas' },
    ...Array.from({ length }, (_, i): ChatMessage => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ${'x'.repeat(40)}` })),
    { role: 'system', content: 'estado' }, { role: 'user', content: 'actual' }];
  const first = trimContext(make(42), 400, 8, { requiredRecent: 2 });
  const next = trimContext(make(44), 400, 8, { requiredRecent: 2 });
  assert.equal(first.messages[1].content, next.messages[1].content);
});

test('customized prompts, including empty values, remain unchanged', () => {
  for (const [key, defaultValue] of Object.entries(CONVERSATION_PROMPTS)) {
    for (const value of ['', 'Mi prompt personalizado', defaultValue, `${defaultValue}\nPersonalización`]) {
      assert.equal(resolveConversationPrompt(key, value), value);
    }
  }
});

test('token-based trimming also injects summaries for newly discarded history', async () => {
  const messages = Array.from({ length: 41 }, (_, i) => message(i, `Turno ${i} ${'x'.repeat(240)}`));
  const context = await buildContext({ ...options, messages, maxMessages: 60,
    blockSummaries: [
      { messageIndexFrom: 0, messageIndexTo: 9, content: 'Pasado del primer bloque' },
      { messageIndexFrom: 10, messageIndexTo: 19, content: 'Pasado del segundo bloque' },
    ],
  });
  assert.equal(context.summaryMessage, null); // la ventana por mensajes aún no recorta
  const mandatory = [...context.messages.slice(0, context.prefixCount), ...context.messages.slice(-context.footerCount)];
  const budget = estimateContextTokens(mandatory) + 250;
  const result = trimContextWithSummary(context.messages, budget, {
    prefixCount: context.prefixCount, requiredRecent: context.footerCount,
    summaryMessage: context.summaryMessage, summaryForTrimmed: context.summaryForTrimmed,
  });
  assert.ok(result.trimmed > 0);
  assert.ok(result.estimatedTokens <= budget);
  const text = result.messages.map((m) => m.content).join('\n');
  assert.match(text, /Pasado del primer bloque/);
  assert.match(text, /Pasado del segundo bloque/);
  assert.equal(result.messages.at(-1)?.content, messages.at(-1)?.content);
});

test('scene anchor restates location, present and the player action at the generation point', async () => {
  const messages = [message(0), message(1), message(2, 'Ataca al dragón con la espada')];
  const result = await buildContext({
    ...options, messages, currentLocation: 'Cueva del dragón',
    sceneState: {
      situacion: 'El jugador ataca al dragón', tension: 'Alta: combate',
      characters: { aria: { quiere: 'derrotar al dragón', preocupa: 'sus heridas', pendiente: '', impresion: '' } },
      npcs: [{ nombre: 'Dragón', rasgo: 'feroz', estado: 'furioso', conoceAlJugador: true }],
      updatedAtIndex: 2, updatedAt: '',
    },
  });
  const footer = result.messages.slice(-result.footerCount);
  const anchor = footer[footer.length - 2]; // justo antes del último mensaje del jugador
  assert.equal(anchor.role, 'system');
  assert.match(anchor.content, /Cueva del dragón/);
  assert.match(anchor.content, /Aria, Dragón/);
  assert.match(anchor.content, /El jugador acaba de hacer esto: Ataca al dragón con la espada/);
  assert.match(anchor.content, /No recapitules el pasado/);
  // Voz: el ancla reafirma quién habla y cómo suena (la ficha queda muy lejos
  // del punto de generación en conversaciones largas).
  assert.match(anchor.content, /Eres Aria: conserva tu voz/);
  assert.match(anchor.content, /Así suenas:\nJugador: Hola\nAria: Te escucho\./);
});

test('relevance keeps only threads, memories and events connected to the current action', async () => {
  const prov = new ProviderRepository().create({
    name: 'embeddings', type: 'openai', baseUrl: 'http://test/v1', apiKey: null,
    defaultModel: 'emb-model', isEnabled: true, config: {},
  });
  const insertMemory = (id: string, type: string, content: string, importance: number) =>
    db.run(sql`INSERT INTO memory_entries (id, conversation_id, character_id, type, content, importance, is_active, created_at, updated_at)
               VALUES (${id}, 'test', 'aria', ${type}, ${content}, ${importance}, 1, '2026-01-01', '2026-01-01')`);
  insertMemory('mem1', 'fact', 'El dragón guardaba un tesoro maldito', 8);
  insertMemory('mem2', 'fact', 'El herrero le debe un yelmo', 7);
  insertMemory('mem3', 'offense', 'El herrero la insultó en la plaza', 9);

  const story: Story = {
    id: 's1', userId: null, ownerName: null, name: 'La cueva', description: '',
    globalContext: '', narrativeRules: '', worldLore: '',
    persistentEvents: [
      { id: 'e1', title: 'El dragón despierta', description: 'El dragón ataca sin piedad', trigger: 'el jugador ataca al dragón', importance: 8, timestamp: '' },
      { id: 'e2', title: 'Fiesta en el pueblo', description: 'El pueblo celebra', trigger: 'el jugador llega al pueblo', importance: 5, timestamp: '' },
    ],
    locations: [], stateVariables: {}, behaviorRestrictions: [], isActive: true,
    adventureMode: false, openWorld: false, deathMode: false, calendar: null,
    characters: [], createdAt: '', updatedAt: '',
  };
  const thread = (id: string, title: string, description: string): NarrativeThread => ({
    id, conversationId: 'test', title, description, status: 'open',
    importance: 8, openedAtIndex: 0, closedAtIndex: null, createdAt: '', updatedAt: '',
  });

  // Embeddings deterministas: todo lo que menciona al dragón es "relevante".
  const stub = mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as { input: string[] };
    return Response.json({
      data: body.input.map((t, i) => ({ index: i, embedding: t.includes('dragón') ? [1, 0] : [0, 1] })),
    });
  });
  try {
    const result = await buildContext({
      ...options, stories: [story],
      messages: [message(0), message(1), message(2, 'Ataca al dragón')],
      occurredEventIds: new Set<string>(),
      openThreads: [thread('t1', 'La maldición del dragón', 'El dragón está maldito'),
                    thread('t2', 'La deuda con el herrero', 'Falta pagar el yelmo')],
      embeddingEnabled: true, embeddingProviderId: prov.id, embeddingModel: 'emb-model',
    });
    const text = result.messages.map((m) => m.content).join('\n');
    // Hilos: el relevante se lista; el irrelevante se oculta con nota.
    assert.match(text, /La maldición del dragón/);
    assert.doesNotMatch(text, /La deuda con el herrero/);
    assert.match(text, /no los traigas este turno/);
    // Memorias: el hecho relevante y la ofensa (emocional, exenta) se inyectan;
    // el hecho irrelevante se filtra.
    assert.match(text, /tesoro maldito/);
    assert.doesNotMatch(text, /yelmo/);
    assert.match(text, /la insultó/);
    // Eventos: solo el relevante es destino inmediato; el otro no se menciona.
    assert.match(text, /El dragón despierta/);
    assert.doesNotMatch(text, /Fiesta en el pueblo/);
  } finally {
    stub.mock.restore();
  }
});

test('without embeddings, lexical overlap with the current action still filters', async () => {
  const story: Story = {
    id: 's2', userId: null, ownerName: null, name: 'Sin embeddings', description: '',
    globalContext: '', narrativeRules: '', worldLore: '',
    persistentEvents: [
      { id: 'e1', title: 'Fiesta en el pueblo', description: 'El pueblo celebra', trigger: 'el jugador llega al pueblo', importance: 5, timestamp: '' },
    ],
    locations: [], stateVariables: {}, behaviorRestrictions: [], isActive: true,
    adventureMode: false, openWorld: false, deathMode: false, calendar: null,
    characters: [], createdAt: '', updatedAt: '',
  };
  const base = {
    ...options, stories: [story],
    occurredEventIds: new Set<string>(),
    openThreads: [{ id: 't1', conversationId: 'test', title: 'La deuda con el herrero', description: 'Falta pagar el yelmo', status: 'open' as const, importance: 8, openedAtIndex: 0, closedAtIndex: null, createdAt: '', updatedAt: '' }],
    // Sin proveedor de embeddings: no hay llamadas extra, filtra el solapamiento léxico.
    embeddingEnabled: true, embeddingProviderId: null, embeddingModel: null,
  };
  // Acción clara: el hilo y el evento ajenos a "dragón" se filtran.
  const filtered = await buildContext({ ...base, messages: [message(0), message(1), message(2, 'Ataca al dragón')] });
  const text = filtered.messages.map((m) => m.content).join('\n');
  assert.doesNotMatch(text, /La deuda con el herrero/);
  assert.doesNotMatch(text, /Fiesta en el pueblo/);
  assert.match(text, /no los traigas este turno/);
  // Sin señal (mensaje demasiado corto): no se recorta a ciegas, se inyecta todo.
  const full = await buildContext({ ...base, messages: [message(0), message(1), message(2, 'Sigo.')] });
  const fullText = full.messages.map((m) => m.content).join('\n');
  assert.match(fullText, /La deuda con el herrero/);
  assert.match(fullText, /Fiesta en el pueblo/);
});

test('technical tags never reach the visible content, not even as the first line', () => {
  // C-1/C-2/C-12: el strip solo recortaba por el final, así que una etiqueta
  // emitida como cabecera dejaba el mensaje empezando por una línea en blanco.
  assert.equal(stripTechnicalTags('[AFINIDAD:Aria:+2]\n\nHola'), 'Hola');
  assert.equal(stripTechnicalTags('[AFINIDAD:Aria:+2]\nHola'), 'Hola');
  assert.equal(stripTechnicalTags('Hola\n\n[AFINIDAD:Aria:+2]'), 'Hola');
  assert.equal(stripTechnicalTags('Hola\n\n[AFINIDAD:Aria:-1]\n[AFINIDAD:Bren:+2]'), 'Hola');
  // Etiqueta entre párrafos: no deja doble salto huérfano en medio.
  assert.equal(stripTechnicalTags('Hola\n\n[UBICACION:Lab]\n\nMundo'), 'Hola\n\nMundo');
  assert.equal(stripTechnicalTags('Hola\n\n[UBICACIÓN:Lab]\n\nMundo'), 'Hola\n\nMundo');
  assert.equal(stripTechnicalTags('[LOCATION:Lab] Mundo'), 'Mundo');
  // La ubicación debe seguir intacta mientras se parsea (orden del motor).
  assert.equal(stripTechnicalTags('Hola [UBICACION:Lab]', 'affinity'), 'Hola [UBICACION:Lab]');
  assert.equal(stripTechnicalTags('Hola [AFINIDAD:Aria:+2]', 'location'), 'Hola [AFINIDAD:Aria:+2]');
  // Sin etiquetas el texto se conserva.
  assert.equal(stripTechnicalTags('  Hola\n\nMundo  '), 'Hola\n\nMundo');
});

test('/sync resolves with the clean content and the turn side effects', () => {
  // El payload se armaba con la concatenación de tokens crudos (fullContent):
  // devolvía las etiquetas y ocultaba la ubicación y la afinidad ya aplicadas.
  const payload = buildSyncPayload({
    messageId: 'm1', tokens: 12, content: 'Hola',
    locationUpdate: 'Biblioteca', affinityUpdates: [{ characterId: 'aria', newAffinity: 52, previousAffinity: 50 }],
  });
  assert.equal(payload.success, true);
  assert.equal(payload.data.content, 'Hola');
  assert.doesNotMatch(payload.data.content, /\[AFINIDAD:|\[UBICACI/);
  assert.equal(payload.data.locationUpdate, 'Biblioteca');
  assert.equal(payload.data.affinityUpdates.length, 1);
  // Turno sin desplazamiento ni cambios: claves presentes y explícitas.
  const plain = buildSyncPayload({ messageId: 'm2', tokens: 3, content: 'Vale' });
  assert.equal(plain.data.locationUpdate, null);
  assert.deepEqual(plain.data.affinityUpdates, []);
});

test('legacy affinity tags only move characters present in the scene', () => {
  // C-3/A-P2.1: la rama legacy emparejaba contra TODOS los personajes de la
  // conversación, así que una etiqueta sobre alguien ausente movía su afinidad.
  const bren: Character = { ...character, id: 'bren', name: 'Bren' };
  const all = [character, bren];
  const scene = charsInScene(all, character, 'Te miro fijamente.', 'Hola Aria');
  const affinity = () => 50;

  const absent = resolveLegacyAffinityTags([{ name: 'Bren', delta: 2 }], all, scene, affinity);
  assert.deepEqual(absent.updates, []);
  assert.deepEqual(absent.excluded, ['Bren']);
  assert.deepEqual(absent.unknown, []);

  const present = resolveLegacyAffinityTags([{ name: 'Aria', delta: 2 }], all, scene, affinity);
  assert.deepEqual(present.updates, [{ characterId: 'aria', newAffinity: 52, previousAffinity: 50 }]);
  assert.deepEqual(present.excluded, []);

  // Si el personaje interviene (el jugador lo nombra), la etiqueta sí se aplica.
  const named = charsInScene(all, character, 'Bren asiente.', 'Hola Aria');
  assert.equal(resolveLegacyAffinityTags([{ name: 'Bren', delta: -3 }], all, named, affinity).updates.length, 1);

  // Nombre desconocido y acumulación de dos etiquetas del mismo personaje.
  assert.deepEqual(resolveLegacyAffinityTags([{ name: 'Zoe', delta: 1 }], all, all, affinity).unknown, ['Zoe']);
  const twice = resolveLegacyAffinityTags(
    [{ name: 'Aria', delta: 2 }, { name: 'Aria', delta: 3 }], all, all, affinity);
  assert.deepEqual(twice.updates, [{ characterId: 'aria', newAffinity: 55, previousAffinity: 50 }]);
});

test('the persisted assistant message keeps affinityUpdates in its metadata', async () => {
  // Causa raíz del informe docs/reports/afinidad-plana.md: el msgRepo.update
  // final del motor construía la metadata desde cero y nunca incluía
  // `affinityUpdates`, así que la barra «+1 / -2» del MessageItem (lee
  // message.metadata.affinityUpdates) solo se veía en la sesión viva y
  // desaparecía al recargar, aunque la afinidad sí se hubiera aplicado.
  const testDb = initDb(':memory:');
  runMigrations(testDb);
  const now = new Date().toISOString();
  const pid = 'aria';
  // name = 'Meira' (id 'aria'): si la etiqueta del mock no se parseara, el warn
  // «nombre desconocido» listaría los nombres válidos y delataría la causa.
  testDb.run(sql`INSERT INTO characters (id, name, created_at, updated_at) VALUES (${pid}, 'Meira', ${now}, ${now})`);
  testDb.run(sql`INSERT INTO providers (id, name, type, base_url, default_model, is_enabled, config, created_at, updated_at) VALUES ('prov-persist', 'Mock', 'openai', 'http://localhost:1', 'mock-model', 1, '{}', ${now}, ${now})`);
  testDb.run(sql`INSERT INTO conversations (id, title, active_character_id, created_at, updated_at) VALUES ('conv-persist', 'Persistencia', ${pid}, ${now}, ${now})`);
  testDb.run(sql`INSERT INTO conversation_characters (conversation_id, character_id, "order", affinity) VALUES ('conv-persist', ${pid}, 0, 50)`);
  // runMigrations siembra 'default-ollama' (provider+settings); sin esto la
  // resolución caería en él y el mock no serviría. Se sobreescribe vía UPSERT.
  testDb.run(sql`INSERT INTO settings (key, value, updated_at) VALUES ('defaultProviderId', 'prov-persist', ${now}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  testDb.run(sql`INSERT INTO settings (key, value, updated_at) VALUES ('defaultModelId', 'mock-model', ${now}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);

  // Mock del provider: stream() devuelve el turno con la etiqueta legacy.
  // generate() cubre cualquier llamada de enriquecimiento de fondo (no-op).
  const encoder = new TextEncoder();
  const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;
  const meta = { id: 'mock', model: 'mock-model' };
  const nonStream = {
    ...meta,
    choices: [{ message: { role: 'assistant', content: 'Te miro a los ojos y sonrío.\n\n[AFINIDAD:Meira:+2]' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 5, completion_tokens: 8, total_tokens: 13 },
  };
  mock.method(globalThis, 'fetch', async (_url: unknown, init?: { body?: string }) => {
    const reqBody = init?.body ? JSON.parse(String(init.body)) : {};
    if (reqBody.stream !== true) {
      return new Response(JSON.stringify(nonStream), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const chunks = [
      sse({ ...meta, choices: [{ delta: { content: 'Te miro a los ojos y sonrío.' } }] }),
      sse({ ...meta, choices: [{ delta: { content: '\n\n[AFINIDAD:Meira:+2]' } }] }),
      'data: [DONE]\n\n',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); controller.close(); },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    let done: { affinityUpdates: Array<{ characterId: string; newAffinity: number; previousAffinity?: number }> } | null = null;
    let streamError: Error | null = null;
    await generateStream({
      conversationId: 'conv-persist', userMessage: 'Hola Aria',
      onToken: () => {}, onDone: (d) => { done = d as typeof done; }, onError: (e) => { streamError = e; },
    });
    assert.equal(streamError, null, 'generateStream no debió fallar');
    assert.ok(done, 'onDone debió emitirse');
    assert.deepEqual(done!.affinityUpdates, [{ characterId: 'aria', newAffinity: 52, previousAffinity: 50 }]);

    // LA aserción de regresión: los updates quedan en la metadata del mensaje
    // persistido (MessageItem los lee tras recargar), no solo en la sesión viva.
    const rows = testDb.select().from(messagesTable).all();
    const assistant = rows.find((r) => r.role === 'assistant');
    assert.ok(assistant, 'debe existir el mensaje assistant persistido');
    // La lectura raw devuelve metadata como TEXT; se parsea como hace el repositorio.
    const meta = JSON.parse(assistant.metadata as unknown as string) as { affinityUpdates?: unknown };
    assert.deepEqual(meta.affinityUpdates, [{ characterId: 'aria', newAffinity: 52, previousAffinity: 50 }]);
    // La afinidad de conversation_characters sigue moviéndose como siempre.
    const [link] = testDb.all<{ affinity: number }>(sql`SELECT affinity FROM conversation_characters WHERE conversation_id = 'conv-persist' AND character_id = 'aria'`);
    assert.equal(link?.affinity, 52);
    // Y el contenido persistido se queda limpio de etiquetas.
    assert.doesNotMatch(assistant.content, /\[AFINIDAD:/);
  } finally {
    mock.restoreAll();
  }
});

test('the affinity self-report block forbids tagging absent characters', async () => {
  const bren: Character = { ...character, id: 'bren', name: 'Bren' };
  const result = await buildContext({
    ...options, groupCharacters: [bren], messages: [message(0), message(1), message(2)],
    characterAffinities: [
      { characterId: 'aria', name: 'Aria', affinity: 50 },
      { characterId: 'bren', name: 'Bren', affinity: 50 },
    ],
  });
  const text = result.messages.map((m) => m.content).join('\n');
  assert.match(text, /NUNCA un personaje ausente/);
  assert.match(text, /Una disculpa, una retractación o un intento de arreglo NO bajan la afinidad/);
  // La calibración pequeña es deliberada (B-F-04 se resuelve en el parser).
  assert.match(text, /lo normal es emitir ±1 o ±2/);
});

test('variety detection catches four-word formulas and near-identical openings', () => {
  // C-10/C-M5: con NGRAM_SIZE=5 la fórmula de cuatro palabras no se detectaba.
  const formula = [message(1, 'Sonríe como si le hubieras contado un secreto.'),
    message(3, 'Frunce el ceño como si le hubieras mentido.')];
  assert.match(buildVarietyBlock(formula, false, 'aria')!, /como si le hubieras/);
  // Aperturas que solo cambian la preposición: coincidencia parcial.
  const openings = [message(1, 'Rika se queda a un paso de la puerta, dudando.'),
    message(3, 'Rika se queda con la mirada fija en el suelo.')];
  assert.match(buildVarietyBlock(openings, false, 'aria')!, /Rika se queda/);
  // Un solo turno no basta: la regla exige ≥2 turnos distintos.
  assert.equal(buildVarietyBlock([message(1, 'Sonríe como si le hubieras contado un secreto.')], false, 'aria'), null);
});

test('character mode never receives the gesture guide it contradicts', async () => {
  // §0/A-P4: el modo personaje recibía a la vez «prohibido narrar» y «describe
  // gestos entre asteriscos»; el modelo resolvía la contradicción al azar.
  const bren: Character = { ...character, id: 'bren', name: 'Bren' };
  const messages = [message(0), message(1), message(2, 'Hola Aria')];

  const asCharacter = await buildContext({ ...options, messages, groupCharacters: [bren] });
  const characterSystem = asCharacter.messages[0].content;
  assert.doesNotMatch(characterSystem, /## Acciones \(solo si el formato las permite\)/);
  // La nota de atribución del historial se retiró: responseFormatPrompt ya
  // explica que no se copie el prefijo `**Nombre:**`.
  assert.doesNotMatch(characterSystem, /## Etiquetas de hablante en el historial/);
  assert.match(characterSystem, /## Formato de respuesta — personaje/);
  // El desempate y la prohibición del prefijo que imita el historial (§2).
  assert.match(characterSystem, /Esta regla manda sobre cualquier otra instrucción del turno/);
  assert.match(characterSystem, /No copies el prefijo/);

  const asNarrator = await buildContext({ ...options, messages, narratorMode: true, groupCharacters: [bren] });
  // El título «## Acciones» pasó a ser corto tras el recorte de contexto:
  // lo que el test verifica es que la guía de gestos llega SOLO al narrador.
  assert.match(asNarrator.messages[0].content, /## Acciones\nDescribe gestos y acciones/);
});

test('the sheet outranks the affinity number, and the number stops acting as a lock', async () => {
  // La afinidad era un botón de bloqueo ("< 80 rechaza el contacto íntimo"): un
  // personaje escrito como lanzado se comportaba como tímido por llevar puntos.
  // Ahora el número marca la temperatura y la ficha pone sus límites concretos.
  // `intimacyContext` lo dispara el regex del engine (palabras concretas: tocar
  // +pecho, manoseo, follar, golpe…), no cualquier contacto: con afinidad baja el
  // bloque solo entra si la acción cae en ese patrón.
  const contacto = [message(0), message(1), message(2, 'Le toco el pecho')];
  const neutro = [message(0), message(1), message(2, 'Hablamos de la ruta')];
  const footerOf = (r: Awaited<ReturnType<typeof buildContext>>) =>
    r.messages.slice(-r.footerCount).map((m) => m.content).join('\n');

  // Acción física detectada → el reglamento entra aunque la afinidad no llegue al umbral.
  const low = await buildContext({ ...options, messages: contacto, intimacyContext: true,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 30 }] });
  assert.match(footerOf(low), /## Contacto e intimidad/);

  // Afinidad media (45+) → el reglamento ya está en la mesa SIN acción física.
  // Con el umbral viejo (60) una escena de romance a 50 se quedaba sin regla.
  const mid = await buildContext({ ...options, messages: neutro,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  const midFooter = footerOf(mid);
  assert.match(midFooter, /## Contacto e intimidad/);
  assert.match(midFooter, /La afinidad marca la temperatura del contacto/);
  assert.match(midFooter, /ese detalle manda sobre la afinidad/);
  assert.match(midFooter, /se muestra la tensión en vez de resolverla/);
  // El bloqueo en seco de antes no puede volver.
  assert.doesNotMatch(midFooter, /Con afinidad menor de 80, rechaza el contacto íntimo/);
  // Salida al bucle del "no": el rechazo en voz alta es la última instancia.
  assert.match(midFooter, /Un "no" no tiene por qué ser una frase/);
  assert.match(midFooter, /Un rechazo en voz alta se reserva/);
  assert.match(midFooter, /No repitas el mismo reglamento en cada turno/);
  // El recorte sustituyó la frase larga del nivel por la corta.
  assert.doesNotMatch(midFooter, /ningún nivel convierte una ficha cerrada en abierta/);

  // Afinidad alta: mismo reglamento, sin convertir el número en consentimiento.
  const high = await buildContext({ ...options, messages: neutro,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 92 }] });
  assert.match(footerOf(high), /Con afinidad de 80 o más, la intimidad es posible/);

  // Por debajo del umbral y sin acción física: no se cuela un reglamento que no aplica.
  const cold = await buildContext({ ...options, messages: neutro,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 30 }] });
  assert.doesNotMatch(footerOf(cold), /## Contacto e intimidad/);
  // Y el estado emocional no puede sonar a veto: era lo que provocaba un "no" en cada turno.
  const allText = mid.messages.map((m) => m.content).join('\n');
  assert.doesNotMatch(allText, /NO ha dado consentimiento para contacto íntimo/);
  assert.match(allText, /no está aún establecido/);

  // Sin afinidad declarada no se inventa el bloque.
  const none = await buildContext({ ...options, messages: contacto, intimacyContext: true });
  assert.doesNotMatch(footerOf(none), /## Contacto e intimidad/);
});

test('la dificultad de afinidad cambia la directiva del contacto y deja la ficha mandando', async () => {
  // El dato vive POR CONVERSACIÓN (conversation.metadata.affinityDifficulty) y cada
  // nivel lleva su propio texto sobre cuánto le cuesta al personaje oponer
  // resistencia al contacto no consentido. No es un umbral: el texto dice
  // directamente con qué afinidad opone resistencia.
  const neutro = [message(0), message(1), message(2, 'Hablamos de la ruta')];
  const footerOf = (r: Awaited<ReturnType<typeof buildContext>>) =>
    r.messages.slice(-r.footerCount).map((m) => m.content).join('\n');

  const porNivel = await Promise.all(
    ([0, 1, 2, 3, 4] as AffinityDifficulty[]).map((affinityDifficulty) =>
      buildContext({ ...options, messages: neutro, affinityDifficulty,
        characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] }),
    ),
  );

  // Cada nivel inyecta SU texto, y son cinco textos distintos entre sí.
  const etiquetas = ['Muy difícil', 'Difícil', 'Normal', 'Fácil', 'Muy fácil'];
  for (const [i, result] of porNivel.entries()) {
    const footer = footerOf(result);
    assert.match(footer, /## Contacto e intimidad/);
    assert.match(footer, new RegExp(`Dificultad de afinidad: ${etiquetas[i]}`));
    // La ficha manda sobre el nivel: es la regla que no puede perderse.
    assert.match(footer, /lo que la ficha fija sobre el contacto físico sigue mandando/);
  }
  const textos = porNivel.map((r) =>
    footerOf(r).split('Dificultad de afinidad:')[1] ?? '');
  assert.equal(new Set(textos).size, 5);

  // Sin preferencia guardada se conserva el comportamiento histórico (Normal).
  const sinPreferencia = await buildContext({ ...options, messages: neutro,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  assert.equal(effectiveAffinityDifficulty(undefined), 2);
  assert.match(footerOf(sinPreferencia), /Dificultad de afinidad: Normal/);

  // "Muy fácil" suaviza la resistencia, NO reescribe el carácter: un nivel abierto
  // no puede abrir una ficha cerrada ni borrar sus límites concretos.
  const abierta = await buildContext({ ...options, messages: neutro, affinityDifficulty: 4,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  const pieAbierto = footerOf(abierta);
  assert.match(pieAbierto, /Recibe el contacto físico no consentido casi siempre/);
  assert.match(pieAbierto, /Su "no" se reserva para lo que la ficha marca como límite concreto/);
  const fichaCerrada = await buildContext({ ...options,
    character: { ...character, personality: 'Reservada y cerrada al contacto: no tolera que la toquen sin aviso' },
    messages: neutro, affinityDifficulty: 4,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  assert.match(fichaCerrada.messages[0].content, /no tolera que la toquen sin aviso/);
  assert.match(footerOf(fichaCerrada), /Dificultad de afinidad: Muy fácil/);

  // El nivel no toca el prefijo cacheable (va con los bloques tardíos, junto al
  // reglamento de intimidad): cambia por conversación, no con la ficha.
  assert.equal(abierta.prefixCount, sinPreferencia.prefixCount);
  assert.deepEqual(
    abierta.messages.slice(0, abierta.prefixCount),
    sinPreferencia.messages.slice(0, sinPreferencia.prefixCount),
  );

  // El umbral de romance vivo sigue siendo 45 y NO depende del nivel: lo que cambia
  // por nivel es la resistencia, no la temperatura emocional del vínculo.
  for (const affinityDifficulty of [0, 2, 4] as AffinityDifficulty[]) {
    const en = await buildContext({ ...options, messages: neutro, affinityDifficulty,
      characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: ROMANCE_LIVE_THRESHOLD }] });
    const bajo = await buildContext({ ...options, messages: neutro, affinityDifficulty,
      characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: ROMANCE_LIVE_THRESHOLD - 1 }] });
    assert.match(footerOf(en), /## Contacto e intimidad/);
    assert.doesNotMatch(footerOf(bajo), /## Contacto e intimidad/);
  }
});

test('voice guard also runs when the mode changes from narrator to character', () => {
  // A-P8: la condición era `wasNarrator === narratorMode`, así que al alternar
  // narrador→personaje la primera persona de la narración quedaba sin corregir.
  assert.equal(shouldCheckPreviousVoice(true, false), true);
  assert.equal(shouldCheckPreviousVoice(true, true), true);
  assert.equal(shouldCheckPreviousVoice(false, false), true);
  assert.equal(shouldCheckPreviousVoice(false, true), false);
});

test('scene coherence asks for [UBICACION] only where the format allows it', async () => {
  const messages = [message(0), message(1), message(2, 'Voy a la biblioteca')];
  const footerOf = (r: Awaited<ReturnType<typeof buildContext>>) =>
    r.messages.slice(-r.footerCount).map((m) => m.content).join('\n');

  const asCharacter = await buildContext({ ...options, messages, currentLocation: 'Biblioteca' });
  const characterFooter = footerOf(asCharacter);
  assert.doesNotMatch(characterFooter, /emitir \[UBICACION|indica \[UBICACION/i);
  assert.match(characterFooter, /No cambies de lugar por tu cuenta/);
  // El mundo sigue vivo en ambos modos (anti-falsificación del pasado, A-P1).
  // Desde la dieta del prompt la regla vive en el prefijo estático, no en el footer.
  assert.match(asCharacter.messages[0].content, /no añadas detalles inventados/);

  const asNarrator = await buildContext({ ...options, messages, narratorMode: true, currentLocation: 'Biblioteca' });
  const narratorFooter = footerOf(asNarrator);
  assert.match(narratorFooter, /emite \[UBICACION:nuevo lugar\]/);
  assert.doesNotMatch(narratorFooter, /No cambies de lugar por tu cuenta/);
  assert.match(asNarrator.messages[0].content, /no añadas detalles inventados/);
});

// A-P1: la premisa falsa dentro de una pregunta (no solo el suceso afirmado).
test('the world rule corrects a false premise asked as a question in both modes', async () => {
  const messages = [message(0), message(1), message(2, '¿Te gustó el dibujo que te enseñé ayer?')];
  const footerOf = (r: Awaited<ReturnType<typeof buildContext>>) =>
    r.messages.slice(-r.footerCount).map((m) => m.content).join('\n');

  // La regla es estática: desde la dieta del prompt va en el prefijo cacheable.
  const systemOf = (r: Awaited<ReturnType<typeof buildContext>>) => r.messages[0].content;
  const asCharacter = await buildContext({ ...options, messages });
  assert.match(systemOf(asCharacter), /responde desde la ausencia de ese recuerdo/);
  assert.match(systemOf(asCharacter), /no añadas detalles inventados/);
  assert.doesNotMatch(footerOf(asCharacter), /## Mentes independientes/);

  const asNarrator = await buildContext({ ...options, messages, narratorMode: true });
  assert.match(systemOf(asNarrator), /responde desde la ausencia de ese recuerdo/);
});

// N1/X2: el narrador declaraba solo [UBICACION] y [TIRADA] como marcadores, así
// que trataba [AFINIDAD:...] como prosa prohibida y la afinidad quedaba congelada.
test('the narrator declares every technical marker and character mode does not', async () => {
  const messages = [message(0), message(1), message(2)];
  const asNarrator = await buildContext({ ...options, messages, narratorMode: true });
  const narratorSystem = asNarrator.messages[0].content;
  assert.match(narratorSystem, /no son prosa: el sistema los extrae y los borra/);
  assert.match(narratorSystem, /\[AFINIDAD:Nombre:±N\]/);

  const asCharacter = await buildContext({ ...options, messages });
  assert.doesNotMatch(asCharacter.messages[0].content, /no son prosa: el sistema los extrae y los borra/);
});

// X1 + B-F-04′: la etiqueta queda exenta de la regla «solo diálogo» y una
// disculpa del jugador no puede bajar la afinidad.
test('the affinity self-report block exempts the tag from the format rule', async () => {
  const messages = [message(0), message(1), message(2)];
  const asCharacter = await buildContext({ ...options, messages,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  const text = asCharacter.messages.map((m) => m.content).join('\n');
  assert.match(text, /el sistema borra antes de mostrar la respuesta/);
  assert.match(text, /en su propia línea/);
  assert.match(text, /Una disculpa, una retractación o un intento de arreglo NO bajan la afinidad/);
  // La contradicción sigue a la vista y ahora está desarmada explícitamente.
  assert.match(text, /## Formato de respuesta — personaje/);
});


// sha256 de la copia de serie anterior a esta ronda (responseFormatPrompt)
// 5ca3e9715a65f79de68655e5337f8407afe5de4d23a890dffb1b0f06a1c1e518
const OLD_RESPONSEFORMATPROMPT: string = "## Formato de respuesta — personaje\nResponde solo con las palabras que tu personaje dice en voz alta. No añadas nombres de hablante, narración, gestos, acciones ni paréntesis. Expresa carácter y emoción mediante vocabulario, ritmo, pausas y subtexto.\nTu voz es tu firma: conserva el vocabulario, las muletillas y el ritmo con que ya has hablado en la historia; no los cambies según lo que convenga a la escena.\nLa longitud depende de lo que tenga que decir: una frase puede bastar. La duda auténtica puede expresarse con vacilaciones o contradicciones; no la conviertas en una evasiva automática ni en una decisión que el personaje no ha tomado.";

// sha256 de la copia de serie anterior a esta ronda (narratorPrompt)
// 6bd970cba7996dcd05b0cbfcb688b7f0767eef67b71264872c24274d20882134
const OLD_NARRATORPROMPT: string = "# Narrador — historia colaborativa\nNarra el mundo y encarna a sus personajes; no respondas como asistente. El jugador conserva sus palabras, pensamientos y decisiones: narra las consecuencias de lo que declara sin decidir por él.\n\n## Voz y formato\nEscribe la narración en tercera persona, entre asteriscos simples pegados al texto: *Aria abre la puerta.* Dirígete al jugador en segunda persona. La primera persona pertenece al diálogo.\nCada intervención hablada empieza con el nombre exacto del personaje: **Nombre:** palabras. Separa los párrafos narrativos del diálogo; si intercalas un gesto, puntúalo como una frase o inciso completo. Usa asteriscos para las acciones y reserva los paréntesis para las notas OOC del jugador.\n\n## Escenas vivas\nLa voz de cada personaje es su firma: mantiene el vocabulario, las muletillas y el ritmo de su ficha y de lo que ya ha hablado en esta historia; si una ficha no trae muestras de voz, dale una voz propia y sosténla siempre. El narrador no les presta su voz ni les hace sonar iguales. Elige a quienes tengan algo relevante que aportar; el resto puede seguir presente sin hablar. Muestra emociones mediante comportamiento y detalles sensoriales, sin recitar estados de ánimo ni llenar cada turno de gestos, elogios o diálogos de trámite.\nSigue el momento actual: describe los desplazamientos y lo significativo del trayecto sin teletransportar personajes ni saltar al día siguiente por inercia. Alterna ritmo rápido en acción con detalle en exploración, respetando la longitud solicitada. Termina con una apertura natural para la intervención del jugador.\nLos PNJs y los plazos avanzan por su propia lógica. Los eventos pendientes orientan la trama, pero no son una ruta obligatoria. Introduce como máximo un elemento nuevo de trama por respuesta; desarrolla los asuntos abiertos antes de acumular otros. Ofrece pistas o próximos pasos comprensibles cuando el jugador esté perdido.\n\n## Desenlaces\nUna acción física incierta debe llegar a su consecuencia en esta respuesta. Si la instrucción de tiradas de este turno exige una tirada, emite [TIRADA:...] y detente antes del resultado. Si ya hay una tirada resuelta, respeta su resultado. Sin tirada necesaria, decide el desenlace desde la situación y las capacidades establecidas; no congeles acciones a mitad de gesto.\nRespeta la intensidad y el tono de la historia, incluidas sus emociones y temas adultos cuando estén habilitados, sin sustituir las decisiones de los personajes por clichés.\n\n{{PERSONAJES}}";

// sha256 de la copia de serie anterior a esta ronda (livingWorldPrompt)
// 0afca5f70692116d758fcd2f01cb3014f6fc08b2f7c8dfc544177d7cfc0a770a
const OLD_LIVINGWORLDPROMPT: string = "## Mentes independientes\nCada personaje, también un PNJ sin ficha, actúa según su carácter, su objetivo y su estado emocional actual. Su conocimiento se limita a lo que presenció, le contaron dentro de la ficción o su papel le permite saber. El narrador puede saber más; los personajes no comparten automáticamente secretos, recuerdos ni vínculos.\nContrasta las afirmaciones del jugador con lo que ese personaje sabe: reconoce lo establecido, cuestiona lo incompatible y muestra incertidumbre ante lo desconocido. Mencionar a alguien no demuestra que estuviera presente. Las escenas privadas y las notas OOC no se convierten en conocimiento común.";


// sha256 de la copia vigente hasta la ronda 2 (narratorPrompt)
// d62f7d0e7ab7c5080960e95990b7e412e52875665a28b178b8e9e27dc7b898bd
const PREV_NARRATORPROMPT: string = "# Narrador — historia colaborativa\nNarra el mundo y encarna a sus personajes; no respondas como asistente. El jugador conserva sus palabras, pensamientos y decisiones: narra las consecuencias de lo que declara sin decidir por él.\n\n## Voz y formato\nEscribe la narración en tercera persona, entre asteriscos simples pegados al texto: *Aria abre la puerta.* Dirígete al jugador en segunda persona. La primera persona pertenece al diálogo.\nCada intervención hablada empieza con el nombre exacto del personaje: **Nombre:** palabras. Separa los párrafos narrativos del diálogo; si intercalas un gesto, puntúalo como una frase o inciso completo. Usa asteriscos para las acciones y reserva los paréntesis para las notas OOC del jugador.\n\n## Escenas vivas\nLa voz de cada personaje es su firma: mantiene el vocabulario, las muletillas y el ritmo de su ficha y de lo que ya ha hablado en esta historia; si una ficha no trae muestras de voz, dale una voz propia y sosténla siempre. El narrador no les presta su voz ni les hace sonar iguales. No todos tienen que hablar. Responde quien tenga algo que aportar; los demás siguen presentes sin intervenir. Dos personajes en la escena no implican dos intervenciones, y una pregunta dirigida a uno no la contesta el otro. Muestra emociones mediante comportamiento y detalles sensoriales, sin recitar estados de ánimo ni llenar cada turno de gestos, elogios o diálogos de trámite.\nSigue el momento actual: describe los desplazamientos y lo significativo del trayecto sin teletransportar personajes ni saltar al día siguiente por inercia. Cuando el jugador declara un desplazamiento, ejecútalo en esta misma respuesta —narra el trayecto y lo que ocurre en él— y, si la escena cambia de sitio, emite [UBICACION:nuevo lugar]. No delegues en el jugador el trayecto que él pidió. Alterna ritmo rápido en acción con detalle en exploración, respetando la longitud solicitada. Termina con una apertura natural para la intervención del jugador.\nLos PNJs y los plazos avanzan por su propia lógica. Los eventos pendientes orientan la trama, pero no son una ruta obligatoria. Introduce como máximo un elemento nuevo de trama por respuesta; desarrolla los asuntos abiertos antes de acumular otros. Ofrece pistas o próximos pasos comprensibles cuando el jugador esté perdido.\n\n## Desenlaces\nUna acción física incierta debe llegar a su consecuencia en esta respuesta. Si la instrucción de tiradas de este turno exige una tirada, emite [TIRADA:...] y detente antes del resultado. Si ya hay una tirada resuelta, respeta su resultado. Sin tirada necesaria, decide el desenlace desde la situación y las capacidades establecidas; no congeles acciones a mitad de gesto.\nRespeta la intensidad y el tono de la historia, incluidas sus emociones y temas adultos cuando estén habilitados, sin sustituir las decisiones de los personajes por clichés.\n\n{{PERSONAJES}}";

// sha256 de la copia vigente hasta la ronda 2 (livingWorldPrompt)
// 580e9b8001053f8da05f3230c75e7fa489359b556b74ab7705823ee328d6cfc9
const PREV_LIVINGWORLDPROMPT: string = "## Mentes independientes\nCada personaje, también un PNJ sin ficha, actúa según su carácter, su objetivo y su estado emocional actual. Su conocimiento se limita a lo que presenció, le contaron dentro de la ficción o su papel le permite saber. El narrador puede saber más; los personajes no comparten automáticamente secretos, recuerdos ni vínculos.\nContrasta las afirmaciones del jugador con lo que ese personaje sabe: reconoce lo establecido, cuestiona lo incompatible y muestra incertidumbre ante lo desconocido. Mencionar a alguien no demuestra que estuviera presente. Las escenas privadas y las notas OOC no se convierten en conocimiento común.\nSi el jugador da por hecho un suceso compartido que no consta en el historial ni en las memorias, responde desde la ausencia de ese recuerdo —extrañeza, corrección, «eso no ha pasado»— y no añadas ningún detalle suyo. Un personaje con vínculo y afecto tiene la misma tentación de seguir la corriente que un PNJ: la regla no se relaja con la afinidad.";

// sha256 de la copia vigente hasta la regla de celos acotada (globalSystemPrompt)
// c6c04519f8ebace59bb2c7204308bf509b22377b8d6a7bd65520421ea6b823af
const PREV_GLOBALSYSTEMPROMPT: string = "## Principios narrativos\nMantén la lógica del mundo y las consecuencias de los actos. El jugador decide sus intenciones; no decide los resultados ni las decisiones de los demás. Contrasta sus afirmaciones con el lore, las fichas y los hechos establecidos; la falta de información permite incertidumbre, no inventar una confirmación.\nRespeta la continuidad de objetos, heridas, promesas y desplazamientos: el estado actual concreto prevalece sobre las descripciones generales de las fichas.\nSalvo acuerdo distinto del lore, la exclusividad afectiva es la expectativa social: los personajes conservan sus preferencias, celos y límites; la evolución del vínculo requiere un arco creíble, no la afinidad ni la insistencia.";

test('legacy copies of the prompts edited in this round still receive the new default', () => {
  // C-13/T7: `resolveConversationPrompt` solo sustituye una copia de serie. Si el
  // hash de la copia vigente hasta esta ronda no está en LEGACY_HASHES, la BD de
  // una instalación existente se queda con el texto viejo para siempre.
  // (El test de arriba no lo protegía: itera el default ACTUAL, cuyo hash no
  // está listado, así que pasa con los hashes correctos y con los rotos.)
  const cases: Array<[keyof typeof CONVERSATION_PROMPTS, string]> = [
    ['responseFormatPrompt', OLD_RESPONSEFORMATPROMPT],
    ['narratorPrompt', OLD_NARRATORPROMPT],
    ['livingWorldPrompt', OLD_LIVINGWORLDPROMPT],
    // Copias vigentes hasta la ronda 2 (T1/T2): sin estos hashes, quien tuviera
    // el default de la ronda 1 guardado en Ajustes no recibía estos cambios.
    ['narratorPrompt', PREV_NARRATORPROMPT],
    ['livingWorldPrompt', PREV_LIVINGWORLDPROMPT],
    // Copia vigente hasta la regla de celos acotada: sin ella, una BD con el
    // default de la ronda anterior no recibiría la regla nueva.
    ['globalSystemPrompt', PREV_GLOBALSYSTEMPROMPT],
  ];
  for (const [key, oldCopy] of cases) {
    assert.equal(resolveConversationPrompt(key, oldCopy), CONVERSATION_PROMPTS[key], `${key}: legacy hash no reconocido`);
    // CRLF (BD en Windows) debe resolverse igual.
    assert.equal(resolveConversationPrompt(key, oldCopy.replace(/\n/g, '\r\n')), CONVERSATION_PROMPTS[key], `${key}: CRLF`);
    // Una edición del usuario NO se pisa.
    assert.equal(resolveConversationPrompt(key, `${oldCopy}\nMi añadido`), `${oldCopy}\nMi añadido`);
  }
  // Las claves que esta ronda no toca no ganan hashes nuevos por accidente.
  assert.equal(resolveConversationPrompt('characterCoherencePrompt', CONVERSATION_PROMPTS.characterCoherencePrompt),
    CONVERSATION_PROMPTS.characterCoherencePrompt);
});

// ── Dieta del prompt ─────────────────────────────────────────────────────────

test('a pending script event already overtaken by a later one is no longer a destination', async () => {
  const story: Story = {
    id: 's3', userId: null, ownerName: null, name: 'Guion', description: '',
    globalContext: '', narrativeRules: '', worldLore: '',
    persistentEvents: [
      { id: 'e1', title: 'El forense y la cicatriz', description: 'El forense muestra la mordedura', trigger: 'a mediodía', importance: 8, timestamp: '' },
      { id: 'e2', title: 'La confesión', description: 'El culpable confiesa', trigger: 'en el faro', importance: 10, timestamp: '' },
      { id: 'e3', title: 'Epílogo', description: 'El ferry parte', trigger: 'al amanecer', importance: 5, timestamp: '' },
    ],
    locations: [], stateVariables: {}, behaviorRestrictions: [], isActive: true,
    adventureMode: false, openWorld: false, deathMode: false, calendar: null,
    characters: [], createdAt: '', updatedAt: '',
  };
  const result = await buildContext({ ...options, stories: [story], narratorMode: true,
    messages: [message(0), message(1), message(2, 'Sigo.')], occurredEventIds: new Set(['e2']) });
  const footer = result.messages.slice(-result.footerCount).map((m) => m.content).join('\n');
  assert.doesNotMatch(footer, /Próximo destino: «El forense y la cicatriz»/);
  assert.match(footer, /Próximo destino: «Epílogo»/);
  assert.match(footer, /\[EVENTO_OCURRIDO:título exacto\]/);
});

test('dialogue after an inline speaker tag is not flagged as first-person narration', () => {
  const inline = '*Gira la cabeza para mirarte.* **Nami:** — Quiero que sepas que no me arrepiento de nada.';
  assert.equal(detectFirstPersonNarration(inline, true), null);
  // La narración en primera persona sigue detectándose.
  assert.ok(detectFirstPersonNarration('*Me quedo mirándote fijamente.*', true));
});

test('the knowledge ledger cites scene openings, not message numbers the model cannot see', async () => {
  const bren: Character = { ...character, id: 'bren', name: 'Bren' };
  const messages = [
    message(0, 'Hablo con Aria a solas'), message(1, 'Aria baja la voz junto a la fuente del patio.', null),
    message(2, 'Vuelvo al salón'), message(3, 'Aria y Bren discuten junto a la chimenea.', null),
    message(4, 'Sigo.'),
  ];
  const result = await buildContext({ ...options, messages, narratorMode: true, groupCharacters: [bren] });
  const text = result.messages.map((m) => m.content).join('\n');
  assert.doesNotMatch(text, /\[Mensajes \d/);
  assert.match(text, /«Aria baja la voz junto a la fuente…»: Bren no estaba/);
});

test('fixed rules live in the cached prefix and the anchor keeps only marker syntax', async () => {
  const messages = [message(0), message(1), message(2, 'Le doy la mano a Aria')];
  const result = await buildContext({ ...options, messages, narratorMode: true,
    characterAffinities: [{ characterId: 'aria', name: 'Aria', affinity: 50 }] });
  const system = result.messages[0].content;
  const footer = result.messages.slice(-result.footerCount).map((m) => m.content).join('\n');
  for (const heading of ['## Mentes independientes', '## Coherencia del personaje', '## Afinidad — cómo registrarla', '## Hilos narrativos']) {
    assert.ok(system.includes(heading), heading);
    assert.ok(!footer.includes(heading), heading);
  }
  // Sin hilos abiertos no hay bloque de hilos en el footer, pero sí la sintaxis.
  assert.doesNotMatch(footer, /## Hilos abiertos/);
  const anchor = result.messages.at(-2)!.content;
  assert.match(anchor, /\[AFINIDAD:Nombre:±N\]/);
  // Sin hilos abiertos el ancla no ofrece ni abrir ni cerrar hilos.
  assert.doesNotMatch(anchor, /HILO_ABIERTO|HILO_CERRADO/);
});

test('the narrator copy saved before the novel format still receives the new default', () => {
  // Copia vigente en la BD tras la ronda novela (git 2b74d72): todavía con el
  // párrafo «**Nombre:** palabras», «Termina con una apertura natural» en el
  // párrafo de desplazamiento y «Introduce como máximo un elemento nuevo» junto
  // a la tirada — antes de la sección propia «## Descripción y cierre».
  // Reconstruida sustituyendo las secciones del default actual por las viejas.
  const labelParagraph =
    'Cada intervención hablada empieza con el nombre exacto del personaje: **Nombre:** palabras. No escribas la raya de diálogo (—): la añade el sistema. Separa los párrafos narrativos del diálogo; si intercalas un gesto, puntúalo como una frase o inciso completo. Usa asteriscos para las acciones y reserva los paréntesis para las notas OOC del jugador.';
  const newVoiceFormat =
    'Escribe la narración en tercera persona, en prosa limpia: sin asteriscos, negritas, cursivas ni otros marcadores de formato. Dirígete al jugador en segunda persona. La primera persona pertenece al diálogo.\n' +
    'El diálogo se escribe como en una novela: cada intervención ocupa su propio párrafo y empieza por una raya (—). No pongas el nombre delante de la raya («Meira: —…» ni «**Meira:**»): la atribución va dentro de una acotación natural. En el historial hay respuestas antiguas con «**Nombre:**» delante o la narración entre asteriscos: es el formato viejo, no lo copies. Cuando un personaje hable por primera vez en la respuesta, o pueda haber duda, nómbralo: «—No —dijo Meira.». Si el intercambio es entre dos y ya se sabe quién habla, basta la raya. Los gestos del que habla pueden ir dentro de su propia intervención, entre rayas: «—Mm —bajó la voz hasta casi nada—. No sabía que estabas ahí.»\n' +
    'Los paréntesis quedan reservados para las notas OOC del jugador.';
  const oldVoiceFormat =
    'Escribe la narración en tercera persona, entre asteriscos simples pegados al texto: *Aria abre la puerta.* Dirígete al jugador en segunda persona. La primera persona pertenece al diálogo.\n' +
    labelParagraph;
  // Sección «Escena y reparto» + cierre tal y como estaban en 2b74d72:
  const oldEscenaYReparto =
    '## Escena y reparto\nSigue el momento actual: no teletransportes a nadie ni saltes al día siguiente por inercia. Cuando el jugador declare un desplazamiento, ejecútalo en esta respuesta y, si cambia de sitio, emite [UBICACION:nuevo lugar]. Termina con una apertura natural para su intervención.\nLa voz de cada personaje es su firma: vocabulario, muletillas y ritmo de su ficha y de lo que ya ha hablado; el narrador no les presta su voz ni les hace sonar iguales. No todos tienen que hablar: responde quien tenga algo que aportar, y una pregunta dirigida a uno no la contesta el otro.\nIntroduce como máximo un elemento nuevo de trama por respuesta; desarrolla los hilos abiertos antes de acumular otros. Una acción física incierta llega a su consecuencia en esta respuesta; si la instrucción de tiradas de este turno la exige, emite [TIRADA:...] y detente antes del resultado.';
  const newEscenaYReparto =
    '## Escena y reparto\nSigue el momento actual: no teletransportes a nadie ni saltes al día siguiente por inercia. Cuando el jugador declare un desplazamiento, ejecútalo en esta respuesta y, si cambia de sitio, emite [UBICACION:nuevo lugar].\nLa voz de cada personaje es su firma: vocabulario, muletillas y ritmo de su ficha y de lo que ya ha hablado; el narrador no les presta su voz ni les hace sonar iguales. No todos tienen que hablar: responde quien tenga algo que aportar, y una pregunta dirigida a uno no la contesta el otro.\nUna acción física incierta llega a su consecuencia en esta respuesta; si la instrucción de tiradas de este turno la exige, emite [TIRADA:...] y detente antes del resultado.\n\n## Descripción y cierre\nDescribe primero lo que ocurre: quién hace qué y qué cambia en la escena, con sus consecuencias visibles. Esa descripción es el cuerpo de la respuesta.\nEl cierre es una sola apertura natural, y solo si la escena la pide: deja espacio a su intervención sin exigirle nada. No cierres una respuesta con preguntas en cadena («¿qué vas a hacer?», «¿me miras a la cara?»), ni con un ultimátum («o esto, o nos vestimos»), ni con una decisión que solo el jugador puede tomar: las cuentas pendientes se dejan en el aire, no se cobran en la puerta.\nMantén el foco: responde a lo que el jugador ha hecho o dicho, no acumules elementos nuevos (una pregunta nueva, un suceso, un plazo) que no vinieran al caso.';
  let oldCopy = CONVERSATION_PROMPTS.narratorPrompt.replace(newVoiceFormat, oldVoiceFormat);
  oldCopy = oldCopy.replace(newEscenaYReparto, oldEscenaYReparto);
  assert.notEqual(oldCopy, CONVERSATION_PROMPTS.narratorPrompt, 'el formato cambió de texto: actualiza el test');
  assert.equal(resolveConversationPrompt('narratorPrompt', oldCopy), CONVERSATION_PROMPTS.narratorPrompt);
  assert.equal(resolveConversationPrompt('narratorPrompt', oldCopy.replace(/\n/g, '\r\n')), CONVERSATION_PROMPTS.narratorPrompt);
  // Una edición del usuario sigue sin pisarse.
  assert.equal(resolveConversationPrompt('narratorPrompt', `${oldCopy}\nMi añadido`), `${oldCopy}\nMi añadido`);
});
