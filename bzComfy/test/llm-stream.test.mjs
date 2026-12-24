import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { chatCompletionStream } from '../llm.js';
import { runRetouchTurn } from '../retouch-chat.js';

/** Proveedor falso que contesta SSE (o JSON si `json` es true). */
function fakeStreamingProvider(chunks, json = false) {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (json) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ choices: [{ message: { content: 'de una vez' } }] }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const chunk of chunks) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

const chunk = (delta) => ({ choices: [{ index: 0, delta }] });

test('el razonamiento y la respuesta llegan por separado, en streaming', async () => {
  const p = await fakeStreamingProvider([
    chunk({ role: 'assistant', content: '' }),
    chunk({ reasoning_content: 'Pienso ' }),
    chunk({ reasoning_content: 'en la escena.' }),
    chunk({ content: 'Claro: ' }),
    chunk({ content: 'oscurece el cielo.' }),
  ]);
  try {
    const thinking = [];
    const deltas = [];
    const text = await chatCompletionStream({
      baseUrl: p.baseUrl, model: 'm', messages: [{ role: 'user', content: 'x' }],
      onThinking: (t) => thinking.push(t),
      onDelta: (t) => deltas.push(t),
    });
    assert.equal(text, 'Claro: oscurece el cielo.');
    assert.deepEqual(thinking, ['Pienso ', 'en la escena.']);
    assert.deepEqual(deltas, ['Claro: ', 'oscurece el cielo.']);
  } finally { await p.close(); }
});

test('si el proveedor ignora stream, se acepta la respuesta JSON de una vez', async () => {
  const p = await fakeStreamingProvider([], true);
  try {
    const deltas = [];
    const text = await chatCompletionStream({
      baseUrl: p.baseUrl, model: 'm', messages: [{ role: 'user', content: 'x' }],
      onDelta: (t) => deltas.push(t),
    });
    assert.equal(text, 'de una vez');
    assert.deepEqual(deltas, ['de una vez']);
  } finally { await p.close(); }
});

test('un turno cuenta sus etapas: pensando → escribiendo → ajustando → repasando', async () => {
  // Guion del modelo: charla (en streaming) y luego edición por fragmentos
  const talk = [
    chunk({ reasoning_content: 'El usuario quiere noche.' }),
    chunk({ content: '<intent>CHANGE</intent>' }),
    chunk({ content: '\n<reply>Hecho: de noche.</reply>' }),
  ];
  const edit = [chunk({ content: '<edits>\n2: a meadow at night\n</edits>' })];
  const review = [chunk({ content: '<edits>NONE</edits>' })];

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const prompt = JSON.stringify(JSON.parse(body).messages);
      const script = prompt.includes('Find the leftovers') ? review
        : prompt.includes('You edit the prompt of an AI image') ? edit
          : talk;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const c of script) res.write(`data: ${JSON.stringify(c)}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

  try {
    const events = [];
    const runLlm = (messages, temperature, hooks = {}) => chatCompletionStream({
      baseUrl, model: 'm', messages, temperature, ...hooks,
    });
    const { chat } = await runRetouchTurn(
      { prompt: 'a knight, | a meadow', content: 'que sea de noche' },
      runLlm,
      (e) => events.push(e),
    );

    const stages = events.filter((e) => e.type === 'stage').map((e) => e.stage);
    assert.deepEqual(stages.slice(0, 2), ['thinking', 'writing']);
    assert.ok(stages.includes('editing'));
    assert.ok(stages.includes('reviewing'));

    assert.ok(events.some((e) => e.type === 'thinking' && e.delta.includes('noche')));
    const deltas = events.filter((e) => e.type === 'delta').map((e) => e.text).join('');
    assert.ok(deltas.startsWith('<intent>CHANGE</intent>'), 'solo la charla se transmite troceada');

    assert.equal(chat.length, 2);
    assert.equal(chat[1].content, 'Hecho: de noche.');
    assert.equal(chat[1].prompt, 'a knight, | a meadow at night');
    assert.equal(chat[1].thinking, 'El usuario quiere noche.');
  } finally {
    await new Promise((done) => server.close(done));
  }
});
