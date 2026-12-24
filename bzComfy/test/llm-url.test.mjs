import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { chatCompletion, listModels } from '../llm.js';

/**
 * Proveedor falso que solo sirve los caminos indicados.
 *   routes: { '/models': 'ok', '/chat/completions': '404', '/v1/chat/completions': 'ok' }
 */
function fakeProvider(routes, reply = 'hola') {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      hits.push(req.url);
      const kind = routes[req.url];
      if (kind === 'ok' && req.url.endsWith('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'vision-model' }] }));
      }
      if (kind === 'ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
      }
      if (kind === '404') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'not found' } }));
      }
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'boom' } }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        hits,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('la URL se usa tal cual: con /v1 en la configuración, todo funciona', async () => {
  const p = await fakeProvider({ '/v1/chat/completions': 'ok', '/v1/models': 'ok' });
  try {
    const models = await listModels({ baseUrl: `${p.baseUrl}/v1`, apiKey: 'k' });
    assert.deepEqual(models, ['vision-model']);
    const text = await chatCompletion({ baseUrl: `${p.baseUrl}/v1`, model: 'm', messages: [{ role: 'user', content: 'x' }] });
    assert.equal(text, 'hola');
    assert.deepEqual(p.hits, ['/v1/models', '/v1/chat/completions']);
  } finally { await p.close(); }
});

test('sin /v1 en la URL no se adivina la ruta: el 404 dice qué arreglar', async () => {
  // Caso real: /models existe pero el chat solo vive bajo /v1
  const p = await fakeProvider({ '/models': 'ok', '/chat/completions': '404', '/v1/chat/completions': 'ok' });
  try {
    assert.deepEqual(await listModels({ baseUrl: p.baseUrl }), ['vision-model']);

    const err = await chatCompletion({ baseUrl: p.baseUrl, model: 'm', messages: [{ role: 'user', content: 'x' }] })
      .catch((e) => e);
    assert.equal(err.status, 502);
    assert.match(err.message, /\/chat\/completions \(404\)/);
    assert.match(err.message, /terminar en \/v1/);
    // No se prueba ninguna ruta por detrás
    assert.deepEqual(p.hits, ['/models', '/chat/completions']);
  } finally { await p.close(); }
});

test('un fallo que no es de ruta se cuenta con el mensaje del proveedor', async () => {
  const p = await fakeProvider({ '/v1/chat/completions': '500' });
  try {
    const err = await chatCompletion({ baseUrl: `${p.baseUrl}/v1`, model: 'm', messages: [{ role: 'user', content: 'x' }] })
      .catch((e) => e);
    assert.match(err.message, /LLM 500: boom/);
    assert.deepEqual(p.hits, ['/v1/chat/completions']);
  } finally { await p.close(); }
});

test('un error en HTML del proveedor no vuelca la página en el mensaje', async () => {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(530, { 'Content-Type': 'text/html' });
      res.end('<!DOCTYPE html><html><head><title>Error 1033 · Cloudflare</title></head><body>…</body></html>');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const err = await chatCompletion({
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
    }).catch((e) => e);
    assert.match(err.message, /LLM 530: Error 1033 · Cloudflare \(respuesta HTML del proveedor\)/);
    assert.ok(!err.message.includes('<'), 'no debe colar HTML en el mensaje');
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test('sin URL no se llama a nada y se pide configurarla', async () => {
  const err = await chatCompletion({ baseUrl: '  ', model: 'm', messages: [{ role: 'user', content: 'x' }] }).catch((e) => e);
  assert.equal(err.status, 400);
  assert.match(err.message, /Configura la URL del LLM/);
});
