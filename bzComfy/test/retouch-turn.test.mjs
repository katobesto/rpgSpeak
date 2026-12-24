import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { chatCompletion, listModels } from '../llm.js';
import { runRetouchTurn, RetouchError } from '../retouch-chat.js';

const PROMPT = 'a knight in silver armor, | a sunny meadow, cinematic style';

/** Servidor falso compatible con OpenAI. `replies` se consume en orden. */
function fakeOpenAi(replies) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'vision-model' }, { id: 'a-model' }] }));
      }
      const reply = replies.shift();
      if (reply?.error) {
        res.writeHead(reply.error.status || 400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: reply.error.message } }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: reply ?? '' } }] }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        seen,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('chatCompletion maps images to image_url parts and listModels reads the ids', async () => {
  const api = await fakeOpenAi(['hola']);
  try {
    const models = await listModels({ baseUrl: api.baseUrl, apiKey: 'k' });
    assert.deepEqual(models, ['a-model', 'vision-model']);
    assert.equal(api.seen[0].auth, 'Bearer k');

    const text = await chatCompletion({
      baseUrl: api.baseUrl,
      apiKey: 'k',
      model: 'vision-model',
      messages: [
        { role: 'system', content: 'reglas' },
        { role: 'user', content: 'mira', images: ['data:image/jpeg;base64,AAA'] },
      ],
      temperature: 0.4,
    });
    assert.equal(text, 'hola');
    const body = api.seen[1].body;
    assert.equal(api.seen[1].url, '/v1/chat/completions');
    assert.equal(body.model, 'vision-model');
    assert.equal(body.temperature, 0.4);
    assert.equal(body.stream, false);
    assert.equal(body.messages[0].content, 'reglas');
    assert.deepEqual(body.messages[1].content, [
      { type: 'text', text: 'mira' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
    ]);
  } finally { await api.close(); }
});

test('chatCompletion reports the provider message', async () => {
  const api = await fakeOpenAi([{ error: { status: 401, message: 'invalid api key' } }]);
  try {
    await assert.rejects(
      () => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages: [{ role: 'user', content: 'x' }] }),
      /LLM 401: invalid api key/,
    );
  } finally { await api.close(); }
});

test('a talk-only turn leaves the prompt alone', async () => {
  const api = await fakeOpenAi(['<intent>TALK</intent>\n<reply>¿Y si llueve? Le daría más drama.</reply>']);
  try {
    const llm = (messages, t) => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages, temperature: t });
    const { chat } = await runRetouchTurn({ prompt: PROMPT, content: '¿cómo lo harías más triste?' }, llm);
    assert.equal(chat.length, 2);
    assert.equal(chat[0].role, 'user');
    assert.equal(chat[1].content, '¿Y si llueve? Le daría más drama.');
    assert.equal(chat[1].prompt, undefined);
    assert.equal(api.seen.length, 1, 'no debe llamar al paso de edición');
  } finally { await api.close(); }
});

test('a change request edits the prompt by fragments', async () => {
  const api = await fakeOpenAi([
    '<intent>CHANGE</intent>\n<reply>Hecho: el caballero duerme.</reply>',
    '<edits>\n2: a sunny meadow at night\n</edits>',
    '<edits>NONE</edits>',
  ]);
  try {
    const llm = (messages, t) => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages, temperature: t });
    const { chat } = await runRetouchTurn({ prompt: PROMPT, content: 'que sea de noche' }, llm);
    assert.equal(chat.length, 2);
    assert.equal(chat[1].content, 'Hecho: el caballero duerme.');
    assert.equal(chat[1].prompt, 'a knight in silver armor, | a sunny meadow at night, cinematic style');
    assert.deepEqual(chat[1].changes, [{ before: 'a sunny meadow', after: 'a sunny meadow at night' }]);
    // el paso de edición recibe el prompt numerado por fragmentos
    assert.ok(api.seen[2].body.messages.some((m) => String(m.content).includes('2: a sunny meadow')));
  } finally { await api.close(); }
});

test('a model that cannot see images is reported instead of failing silently', async () => {
  const api = await fakeOpenAi([{ error: { status: 400, message: 'this model does not support image input' } }]);
  try {
    const llm = (messages, t) => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages, temperature: t });
    const err = await runRetouchTurn({
      prompt: PROMPT,
      content: '¿qué te parece?',
      imageUrl: 'scene.png',
      image: 'data:image/jpeg;base64,AAA',
    }, llm).catch((e) => e);
    assert.ok(err instanceof RetouchError);
    assert.equal(err.status, 400);
    assert.match(err.message, /no puede ver imágenes/);
  } finally { await api.close(); }
});

test('an old taught image is dropped when the model cannot see it', async () => {
  const api = await fakeOpenAi([
    { error: { status: 400, message: 'vision is not supported by this build' } },
    '<intent>TALK</intent>\n<reply>Sin verla: ¿qué le cambiarías tú?</reply>',
  ]);
  try {
    const llm = (messages, t) => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages, temperature: t });
    const { chat } = await runRetouchTurn({
      prompt: PROMPT,
      content: '¿y el fondo?',
      history: [
        { role: 'user', content: 'mira', imageUrl: 'scene.png', imagePrompt: 'a red barn' },
        { role: 'assistant', content: 'Me gusta.' },
      ],
      image: 'data:image/jpeg;base64,AAA',
    }, llm);
    assert.equal(chat.length, 4);
    assert.equal(chat[3].content, 'Sin verla: ¿qué le cambiarías tú?');
    // el reintento va sin imagen
    assert.ok(api.seen[1].body.messages.every((m) => typeof m.content === 'string'));
  } finally { await api.close(); }
});

test('the shown image travels with the turn that enseñó it', async () => {
  const api = await fakeOpenAi(['<intent>TALK</intent>\n<reply>Vale.</reply>']);
  try {
    const llm = (messages, t) => chatCompletion({ baseUrl: api.baseUrl, model: 'm', messages, temperature: t });
    await runRetouchTurn({
      prompt: PROMPT,
      content: '¿qué tal?',
      imageUrl: 'scene.png',
      imagePrompt: 'a red barn',
      image: 'data:image/jpeg;base64,AAA',
    }, llm);
    const sent = api.seen[0].body.messages;
    const withImage = sent.filter((m) => Array.isArray(m.content));
    assert.equal(withImage.length, 1);
    assert.ok(withImage[0].content[0].text.includes('USER MESSAGE:'));
    assert.ok(withImage[0].content[0].text.includes('a red barn'));
  } finally { await api.close(); }
});

test('an empty message or missing prompt is rejected', async () => {
  const llm = async () => 'x';
  await assert.rejects(() => runRetouchTurn({ prompt: PROMPT, content: '   ' }, llm), /Escribe un mensaje/);
  await assert.rejects(() => runRetouchTurn({ prompt: '', content: 'hola' }, llm), /Falta el prompt/);
});
