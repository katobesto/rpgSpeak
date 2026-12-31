import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { sql } from 'drizzle-orm';
import { initDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrations.js';
import { messages as messagesTable } from '../src/db/schema.js';
import { generateStream } from '../src/core/conversation/engine.js';
import { updateProfile } from '../src/modules/auth/auth.service.js';
import { extractActionChoices } from '../src/core/conversation/action-choices.js';
import { detectStoryAdvance, turnsWithoutProgress } from '../src/core/conversation/story-advance.js';

const BLOCK = '```acciones\n- Ataco al lobo\n- Huyo al bosque\n- Pido ayuda a Meira\n```';
const ACTIONS = ['Ataco al lobo', 'Huyo al bosque', 'Pido ayuda a Meira'];

test('extrae las acciones y deja intacto el resto de la respuesta', () => {
  assert.deepEqual(extractActionChoices(`El lobo gruñe.\n\n${BLOCK}`), { content: 'El lobo gruñe.', actions: ACTIONS });
  assert.deepEqual(extractActionChoices('El lobo gruñe.\n'), { content: 'El lobo gruñe.\n', actions: [] });
  const code = 'Mira:\n```\n- uno\n```';
  assert.deepEqual(extractActionChoices(code), { content: code, actions: [] });
});

test('tolera listas numeradas, comillas, negritas y el cierre perdido', () => {
  const { content, actions } = extractActionChoices('Fin.\n``` Acciones\n1. **«Ataco al lobo»**\n2) "Huyo al bosque"\n* Pido ayuda a Meira');
  assert.equal(content, 'Fin.');
  assert.deepEqual(actions, ACTIONS);
});

test('conserva los marcadores técnicos de dentro y de después del bloque', () => {
  const { content, actions } = extractActionChoices('Fin.\n```acciones\n- Ataco al lobo\n[AFINIDAD:Meira:+1]\n```\n[UBICACION:Bosque]');
  assert.equal(content, 'Fin.\n[AFINIDAD:Meira:+1]\n[UBICACION:Bosque]');
  assert.deepEqual(actions, ['Ataco al lobo']);
});

test('acepta hasta 5 opciones y descarta las sobrantes', () => {
  const list = (n: number) => '```acciones\n' + Array.from({ length: n }, (_, i) => `- Voy por el camino ${i + 1}`).join('\n') + '\n```';
  assert.equal(extractActionChoices(list(2)).actions.length, 2);
  assert.equal(extractActionChoices(list(5)).actions.length, 5);
  assert.equal(extractActionChoices(list(7)).actions.length, 5);
});

test('reconoce «Continúa» con y sin tilde, pero no una acción que empieza igual', () => {
  for (const m of ['Continúa', 'continua', ' CONTINÚA. ', 'Continuar', 'continúa la historia', 'Continua con la historia!']) {
    assert.equal(detectStoryAdvance(m), 'step', m);
  }
  assert.equal(detectStoryAdvance('Narrador, fuerza un avance real de la historia. Si hay…'), 'strong');
  for (const m of ['Continúa caminando hacia el árbol', 'Voy hacia el árbol', '']) assert.equal(detectStoryAdvance(m), null, m);
});

const EVENTS = JSON.stringify([
  { id: 'e1', title: 'El puente roto', description: 'El puente cede', trigger: 'al llegar al río', importance: 4, timestamp: '' },
  { id: 'e2', title: 'El rey lobo', description: 'Aparece el rey', trigger: 'en la guarida', importance: 10, timestamp: '' },
]);

async function runTurn(adventure: boolean, reply: string, second = 'Ataco al lobo', opts: { imagination?: number; turns?: number; noChoices?: boolean } = {}) {
  const db = initDb(':memory:');
  runMigrations(db);
  const now = new Date().toISOString();
  db.run(sql`INSERT INTO characters (id, name, created_at, updated_at) VALUES ('m', 'Meira', ${now}, ${now})`);
  db.run(sql`INSERT INTO providers (id, name, type, base_url, default_model, is_enabled, config, created_at, updated_at) VALUES ('p', 'Mock', 'openai', 'http://localhost:1', 'mock', 1, '{}', ${now}, ${now})`);
  db.run(sql`INSERT INTO stories (id, name, adventure_mode, persistent_events, created_at, updated_at) VALUES ('s', 'Historia', ${adventure ? 1 : 0}, ${EVENTS}, ${now}, ${now})`);
  db.run(sql`INSERT INTO conversations (id, title, active_character_id, user_id, metadata, created_at, updated_at) VALUES ('c', 'Chat', 'm', 'user-admin', ${JSON.stringify(opts)}, ${now}, ${now})`);
  db.run(sql`INSERT INTO conversation_characters (conversation_id, character_id, "order", affinity) VALUES ('c', 'm', 0, 50)`);
  db.run(sql`INSERT INTO conversation_stories (conversation_id, story_id) VALUES ('c', 's')`);
  for (const [key, value] of [['defaultProviderId', 'p'], ['defaultModelId', 'mock']]) {
    db.run(sql`INSERT INTO settings (key, value, updated_at) VALUES (${key}, ${value}, ${now}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  }
  if (opts.noChoices) updateProfile('user-admin', { suggestedActionsEnabled: false });
  const prompts: string[] = [];
  mock.method(globalThis, 'fetch', async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (body.stream !== true) {
      return Response.json({ id: 'x', model: 'mock', choices: [{ message: { role: 'assistant', content: 'NO' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
    }
    prompts.push(JSON.stringify(body.messages));
    const sse = `data: ${JSON.stringify({ id: 'x', model: 'mock', choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`;
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    let done: { content?: string; suggestedActions?: string[] } | undefined;
    const send = (userMessage: string) => generateStream({
      conversationId: 'c', userMessage, narratorMode: true,
      onToken: () => {}, onDone: (d) => { done = d; }, onError: (e) => { throw e; },
    });
    await send('Entro en el claro');
    const first = done;
    for (let i = 1; i < (opts.turns ?? 2); i++) await send(second);
    const saved = db.select().from(messagesTable).all().find((m) => m.role === 'assistant')!;
    return { first, prompts, saved, metadata: JSON.parse(saved.metadata as unknown as string) as { suggestedActions?: string[] } };
  } finally {
    mock.restoreAll();
  }
}

test('modo RPG: las acciones van a la metadata y no vuelven al LLM en el turno siguiente', async () => {
  const { first, prompts, saved, metadata } = await runTurn(true, `El lobo gruñe.\n\n${BLOCK}`);
  assert.match(prompts[0], /Acciones sugeridas al jugador/);
  assert.deepEqual(first?.suggestedActions, ACTIONS);
  assert.deepEqual(metadata.suggestedActions, ACTIONS);
  assert.doesNotMatch(saved.content, /acciones|Huyo/);
  assert.match(prompts[1], /El lobo gruñe/);
  assert.doesNotMatch(prompts[1], /Huyo al bosque/);
});

test('sin modo RPG ni se piden ni se guardan', async () => {
  const { prompts, metadata } = await runTurn(false, 'El lobo gruñe.');
  assert.doesNotMatch(prompts[0], /```acciones/);
  assert.equal(metadata.suggestedActions, undefined);
});

test('con una tirada pendiente no se ofrecen acciones', async () => {
  const { metadata } = await runTurn(true, `Saltas.\n[TIRADA:|Destreza|15|saltar]\n${BLOCK}`);
  assert.equal(metadata.suggestedActions, undefined);
});

test('«Continua» en modo RPG empuja hacia el siguiente evento del guion, sin tiradas ni reglas opuestas', async () => {
  const { prompts } = await runTurn(true, 'El lobo gruñe.', 'continua');
  assert.match(prompts[1], /Próximo destino: «El puente roto»/);
  assert.match(prompts[1], /Haz avanzar la historia un paso claro, hacia el «Próximo destino»/);
  assert.doesNotMatch(prompts[1], /## Tiradas de dados|Responde a ESTA acción|Siembra un gancho|EXACTAMENTE desde donde/);
  // El turno normal conserva su regla y avanza poco a poco.
  assert.match(prompts[0], /Responde a ESTA acción/);
  assert.match(prompts[0], /La historia avanza en cada respuesta/);
  assert.match(prompts[0], /## Tiradas de dados/);
});

test('sin modo RPG «Continúa» sigue significando seguir la escena', async () => {
  const { prompts } = await runTurn(false, 'El lobo gruñe.', 'Continúa');
  assert.match(prompts[1], /EXACTAMENTE desde donde se ha quedado/);
  assert.doesNotMatch(prompts[1], /Haz avanzar la historia|La historia avanza en cada respuesta/);
});

const PUSH = /La escena lleva varios turnos en el mismo punto/;

test('modo RPG: el siguiente evento del guion se ve siempre y las opciones llevan hacia él', async () => {
  const { prompts } = await runTurn(true, 'El lobo gruñe.', 'Le cuento a Meira un chiste sobre gallinas');
  assert.match(prompts[1], /Próximo destino: «El puente roto»/);
  assert.match(prompts[1], /La PRIMERA tiene que llevar a un avance real de la historia/);
  assert.match(prompts[1], /La primera debe ponerse en marcha hacia el próximo destino \(al llegar al río\)/);
});

test('una escena estancada recibe un empujón, y el contador vuelve a empezar', async () => {
  const { prompts } = await runTurn(true, 'El lobo gruñe.', 'Miro al lobo', { imagination: 2, turns: 9 });
  assert.deepEqual(prompts.map((p) => PUSH.test(p)), [false, false, true, false, false, true, false, false, true]);
  assert.doesNotMatch(prompts[2], /Siembra un gancho|lo que no afecta a lo que ocurre ahora, no entra/);
});

test('el nivel de imaginación cambia la frecuencia del empujón y el tono', async () => {
  const wild = await runTurn(true, 'El lobo gruñe.', 'Miro al lobo', { imagination: 3, turns: 4 });
  assert.deepEqual(wild.prompts.map((p) => PUSH.test(p)), [false, true, false, true]);
  assert.match(wild.prompts[0], /Sé muy imaginativo/);
  const sober = await runTurn(true, 'El lobo gruñe.', 'Miro al lobo', { imagination: 0, turns: 6 });
  assert.ok(sober.prompts.every((p) => !PUSH.test(p) && /Tono sobrio/.test(p)));
});

test('cambiar de lugar o vivir un evento cuenta como avance', async () => {
  const event = await runTurn(true, 'El puente cede.\n[EVENTO_OCURRIDO:El puente roto]', 'Sigo');
  assert.equal((event.metadata as { storyProgress?: boolean }).storyProgress, true);
  assert.match(event.prompts[1], /Próximo destino: «El rey lobo»/);
  const typo = await runTurn(true, 'El puente cede.\n[EVENT_OCURRIDO:El puente roto]', 'Sigo');
  assert.equal(typo.saved?.content, 'El puente cede.');
  assert.match(typo.prompts[1], /Próximo destino: «El rey lobo»/);
  const place = await runTurn(true, 'Llegas.\n[UBICACION:Río]', 'Sigo');
  assert.equal((place.metadata as { storyProgress?: boolean }).storyProgress, true);
});

test('las partidas anteriores a la marca de avance no cuentan como estancadas', () => {
  const old = { role: 'assistant' as const, metadata: {} };
  const still = { role: 'assistant' as const, metadata: { storyProgress: false } };
  assert.equal(turnsWithoutProgress([old, old]), 0);
  assert.equal(turnsWithoutProgress([old, still, { role: 'user', metadata: {} }, { role: 'assistant', metadata: { aborted: true } }, still]), 2);
});

test('si el usuario quita las respuestas sugeridas, no se piden pero la historia sigue avanzando', async () => {
  const { prompts, metadata, saved } = await runTurn(true, `El lobo gruñe.\n${BLOCK}`, 'Miro al lobo', { noChoices: true });
  for (const p of prompts) assert.doesNotMatch(p, /```acciones|acciones sugeridas/i);
  assert.match(prompts[1], /La historia avanza en cada respuesta/);
  assert.match(prompts[1], /Próximo destino: «El puente roto»/);
  assert.equal(metadata.suggestedActions, undefined);
  assert.equal(saved.content, 'El lobo gruñe.');
});
