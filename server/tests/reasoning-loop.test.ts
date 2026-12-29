import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { sql } from 'drizzle-orm';
import { initDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrations.js';
import { messages as messagesTable } from '../src/db/schema.js';
import { generateStream } from '../src/core/conversation/engine.js';
import { OllamaProvider } from '../src/core/llm/providers/ollama.provider.js';
import {
  MAX_REASONING_CHARS, ReasoningLoopDetector, hasRepeatedTail, needsReasoningGuide,
} from '../src/core/conversation/reasoning-loop.js';

/** Alimenta el detector como lo haría el stream: en trozos pequeños. */
function detect(text: string, size = 7) {
  const detector = new ReasoningLoopDetector();
  for (let i = 0; i < text.length; i += size) {
    const kind = detector.push(text.slice(i, i + size));
    if (kind) return { kind, at: i + size };
  }
  return null;
}

const DRAFT = `Aria aparta la jarra y se levanta despacio, sin quitar la vista de la puerta que acaba de saltar de sus goznes. ` +
  `El tabernero murmura algo sobre quién va a pagar aquello, y dos parroquianos se deslizan hacia la salida trasera. ` +
  `—Podías haber llamado —dice ella, con la mano ya en la empuñadura.`;

/** Razonamiento largo sin repeticiones. */
const varied = (words: number) => Array.from({ length: words }, (_, i) => `idea${i % 97} matiz${(i * 31) % 89} n${i}`).join(' ');

test('a verbatim loop is detected soon after it starts', () => {
  const hit = detect(varied(100) + ' Espera, ¿hace falta tirada? La puerta está cerrada, así que sí. Pero no hay riesgo, así que no.'.repeat(40));
  assert.equal(hit?.kind, 'repeticion');
  assert.ok(hit.at < varied(100).length + 1_500);
});

test('a loop with small variations between rounds is detected', () => {
  const rounds = Array.from({ length: 60 }, (_, i) =>
    `Ronda ${i}: compruebo otra vez la cabecera de la escena, la ubicación actual y los marcadores técnicos que debo escribir al final de la respuesta. `);
  assert.equal(detect(rounds.join(''))?.kind, 'repeticion');
});

test('a loop without spaces is detected', () => {
  assert.equal(hasRepeatedTail('¿?'.repeat(300)), true);
});

test('normal reasoning, including a draft revised twice, is not cut', () => {
  assert.equal(detect(varied(1_500)), null);
  assert.equal(detect(`${varied(80)} Borrador: ${DRAFT} Reviso: ${DRAFT} Versión final: ${DRAFT} ${varied(80)}`), null);
});

test('endless reasoning without literal repetition hits the length cap', () => {
  const hit = detect(varied(10_000), 50);
  assert.equal(hit?.kind, 'longitud');
  assert.ok(hit.at <= MAX_REASONING_CHARS + 50);
});

test('the guide covers Gemma 4 even when the reasoning setting is off', () => {
  assert.equal(needsReasoningGuide(false, 'google/gemma-4-31b-it'), true);
  assert.equal(needsReasoningGuide(false, 'gemma4:26b'), true);
  assert.equal(needsReasoningGuide(false, 'llama-3'), false);
  assert.equal(needsReasoningGuide(true, 'llama-3'), true);
});

type Body = { stream?: boolean; messages: { role: string; content: string }[]; reasoning_effort?: string };
type Delta = { content?: string; reasoning_content?: string };
const LOOP: Delta[] = Array.from({ length: 5_000 }, () => ({ reasoning_content: 'Espera, vuelvo a comprobar si hace falta una tirada. ' }));

/** Partida mínima con un proveedor simulado que sirve un guion por intento. */
async function play(attempts: Delta[][], opts: { guard?: boolean } = {}) {
  const db = initDb(':memory:');
  runMigrations(db);
  const now = new Date().toISOString();
  db.run(sql`INSERT INTO characters (id, name, created_at, updated_at) VALUES ('aria', 'Aria', ${now}, ${now})`);
  db.run(sql`INSERT INTO providers (id, name, type, base_url, default_model, is_enabled, config, created_at, updated_at) VALUES ('p', 'Mock', 'lmstudio', 'http://localhost:1', 'gemma-4', 1, '{}', ${now}, ${now})`);
  db.run(sql`INSERT INTO conversations (id, title, active_character_id, created_at, updated_at) VALUES ('c', 'Bucle', 'aria', ${now}, ${now})`);
  db.run(sql`INSERT INTO conversation_characters (conversation_id, character_id, "order", affinity) VALUES ('c', 'aria', 0, 50)`);
  const settings = {
    defaultProviderId: 'p', defaultModelId: 'gemma-4', reasoningEnabled: true, allowNsfw: true,
    ...(opts.guard === undefined ? {} : { reasoningLoopGuardEnabled: opts.guard }),
  };
  for (const [key, value] of Object.entries(settings)) {
    db.run(sql`INSERT INTO settings (key, value, updated_at) VALUES (${key}, ${JSON.stringify(value)}, ${now}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  }

  const bodies: Body[] = [];
  const served: number[] = [];
  let cancelled = 0;
  mock.method(globalThis, 'fetch', async (_url: unknown, init?: { body?: string }) => {
    const body = (init?.body ? JSON.parse(init.body) : {}) as Body;
    if (!body.stream) return Response.json({ data: [], choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
    const script = attempts[bodies.length] ?? [];
    const index = bodies.push(body) - 1;
    served[index] = 0;
    const encoder = new TextEncoder();
    return new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        const delta = script[served[index]];
        if (!delta) return controller.close();
        served[index]++;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`));
      },
      cancel() { cancelled++; },
    }));
  });
  try {
    let content: string | undefined;
    let think: string | undefined;
    let error: Error | null = null;
    let streamed = '';
    const resets: number[] = [];
    await generateStream({
      conversationId: 'c', userMessage: 'Abro la puerta',
      onToken: (t) => { streamed += t; },
      onThinkReset: ({ restarts }) => resets.push(restarts),
      onDone: (d) => { content = d.content; think = d.thinkContent; },
      onError: (e) => { error = e; },
    });
    const rows = db.select().from(messagesTable).all();
    return { bodies, served, cancelled, content, think, error: error as Error | null, streamed, resets, rows };
  } finally { mock.restoreAll(); }
}

test('a loop is cut and retried with a hidden notice that never reaches the history', async () => {
  const r = await play([LOOP, [{ reasoning_content: 'Abre la puerta.' }, { content: 'Pasa, te esperaba.' }]]);
  assert.equal(r.error, null);
  assert.equal(r.content, 'Pasa, te esperaba.');
  assert.equal(r.streamed, 'Pasa, te esperaba.');
  assert.equal(r.think, 'Abre la puerta.');
  assert.deepEqual(r.resets, [1]);
  // La petición en bucle se cancela de verdad, muy lejos del final.
  assert.equal(r.cancelled, 1);
  assert.ok(r.served[0] < 100, `servidos ${r.served[0]}`);
  assert.equal(r.bodies.length, 2);
  assert.doesNotMatch(JSON.stringify(r.bodies[0].messages), /bucle de razonamiento/);
  assert.match(JSON.stringify(r.bodies[0].messages), /Cómo razonar este turno/);
  assert.match(r.bodies[1].messages.at(-1)!.content, /Abro la puerta[\s\S]*bucle de razonamiento/);
  assert.equal(r.rows.length, 2);
  assert.doesNotMatch(r.rows.map((m) => m.content).join('\n'), /bucle/);
  const meta = JSON.parse(r.rows.find((m) => m.role === 'assistant')!.metadata as unknown as string);
  assert.equal(meta.reasoningLoops.length, 1);
  assert.equal(meta.reasoningLoops[0].kind, 'repeticion');
});

test('reasoning that ends without an answer is retried, the last time with reasoning off', async () => {
  const silent = [{ reasoning_content: 'Lo pienso.' }];
  const r = await play([silent, LOOP, [{ content: 'Adelante.' }]]);
  assert.equal(r.content, 'Adelante.');
  assert.deepEqual(r.resets, [1, 2]);
  assert.equal(r.bodies[1].reasoning_effort, 'high');
  assert.equal(r.bodies[2].reasoning_effort, undefined);
});

test('three loops in a row end in a clear error and leave no empty messages', async () => {
  const r = await play([LOOP, LOOP, LOOP]);
  assert.match(r.error?.message ?? '', /bucle de razonamiento 3 veces/);
  assert.equal(r.bodies.length, 3);
  assert.equal(r.rows.length, 0);
});

test('with the guard off nothing is cut nor added to the prompt', async () => {
  const script = [...LOOP.slice(0, 200), { content: 'Al fin.' }];
  const r = await play([script], { guard: false });
  assert.equal(r.content, 'Al fin.');
  assert.equal(r.bodies.length, 1);
  assert.doesNotMatch(JSON.stringify(r.bodies[0].messages), /Cómo razonar este turno/);
});

test('Ollama thinking is wrapped in <think> and can be switched off', async () => {
  let body: Record<string, unknown> = {};
  mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    body = JSON.parse(init.body as string);
    return new Response('{"message":{"thinking":"a"}}\n{"message":{"thinking":"b"}}\n{"message":{"content":"ok"},"done":true}\n');
  });
  try {
    const provider = new OllamaProvider({ baseUrl: 'http://test' });
    const input = { model: 'gemma4', messages: [{ role: 'user' as const, content: 'Hola' }] };
    let out = '';
    for await (const token of provider.stream(input)) out += token;
    assert.equal(out, '<think>ab</think>ok');
    assert.equal('think' in body, false);
    for await (const token of provider.stream({ ...input, reasoning: { enabled: false } })) void token;
    assert.equal(body.think, false);
  } finally { mock.restoreAll(); }
});
