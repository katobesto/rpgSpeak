import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import Fastify from 'fastify';
import { sql } from 'drizzle-orm';
import { initDb } from '../src/db/index.js';
import { settingsRoutes } from '../src/modules/settings/settings.routes.js';

/** Servicio Qwen falso: la voz `qwen_infinita` no termina nunca, para probar la cancelación. */
async function setup() {
  const seen: { body?: Record<string, unknown>; auth?: string; closed: Promise<unknown> } = { closed: Promise.resolve() };
  const fake = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (req.url === '/voices') {
      const ok = req.headers.authorization === 'Bearer clave-de-prueba';
      res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
      res.end(ok ? '[{"id":"qwen_mujer","name":"Alma"}]' : '{"detail":"Clave incorrecta"}');
      return;
    }
    seen.body = JSON.parse(raw);
    seen.auth = req.headers.authorization;
    if (seen.body!.voice_id === 'qwen_sinclave') {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"detail":"Clave incorrecta"}');
      return;
    }
    if (seen.body!.voice_id === 'qwen_nadie') {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"detail":"Voz no encontrada"}');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'audio/mpeg' }).write('uno');
    if (seen.body!.voice_id === 'qwen_infinita') seen.closed = once(res, 'close');
    else res.end('dos');
  }).listen(0, '127.0.0.1');
  await once(fake, 'listening');
  process.env.JWT_SECRET = 'solo-para-tests';
  const url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  const db = initDb(':memory:');
  db.run(sql`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const { ttsRoutes } = await import('../src/modules/tts/tts.routes.js');
  const app = Fastify();
  await app.register(ttsRoutes);
  await app.register(settingsRoutes, { prefix: '/settings' });
  const { signToken } = await import('../src/modules/auth/auth.service.js');
  const as = (role: 'admin' | 'user') => ({
    authorization: `Bearer ${signToken({ userId: role, username: role, displayName: role, role })}`,
  });
  return { app, fake, seen, url, as };
}

test('qwen voices are proxied, cancelled with the client and fail clearly when the service is down', async () => {
  const { app, fake, seen, url, as } = await setup();
  try {
    const config = (role: 'admin' | 'user', payload?: object) =>
      app.inject({ method: payload ? 'POST' : 'GET', url: '/qwen-config', headers: as(role), payload });

    // Solo administradores; la clave se guarda pero no vuelve a salir por ningún sitio.
    assert.equal((await config('user')).statusCode, 403);
    assert.equal((await config('user', { url: 'https://malo.example' })).statusCode, 403);
    assert.equal((await config('admin', { url: 'ftp://x' })).statusCode, 400);
    const bad = (await config('admin', { url: `${url}/`, token: 'mala' })).json().data;
    assert.deepEqual(bad, { url, hasToken: true, connected: false, voiceCount: 0, error: 'Clave incorrecta' });
    await config('admin', { url, token: ' clave-de-prueba\n' });
    const saved = await config('admin', { url }); // sin token: conserva el guardado
    assert.deepEqual(saved.json().data, { url, hasToken: true, connected: true, voiceCount: 1 });
    await app.inject({ method: 'PATCH', url: '/settings/', payload: { qwenTtsConnection: { url: 'https://malo.example' } } });
    assert.equal((await config('admin')).json().data.url, url);
    const all = (await app.inject({ method: 'GET', url: '/settings/' })).body;
    assert.ok(!all.includes('clave-de-prueba') && !all.includes('qwenTtsConnection'));

    const say = (voiceId: string) => app.inject({ method: 'POST', url: '/synthesize', payload: { text: '**Hola**', voiceId, speed: 1.2 } });

    const ok = await say('qwen_mujer');
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['content-type'], 'audio/mpeg');
    assert.equal(ok.body, 'unodos');
    assert.deepEqual(seen.body, { text: 'Hola', voice_id: 'qwen_mujer', speed: 1.2, temperature: 0.7 });

    assert.equal(seen.auth, 'Bearer clave-de-prueba');
    assert.equal((await say('qwen_sinclave')).statusCode, 424); // un 401 cerraría la sesión del usuario

    const missing = await say('qwen_nadie');
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error, 'Voz no encontrada');

    await app.listen({ port: 0, host: '127.0.0.1' });
    const req = http.request({
      port: (app.server.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST', path: '/synthesize',
      headers: { 'Content-Type': 'application/json' },
    }).on('error', () => {});
    req.end(JSON.stringify({ text: 'Hola', voiceId: 'qwen_infinita' }));
    const [resp] = (await once(req, 'response')) as [http.IncomingMessage];
    await once(resp.on('error', () => {}), 'data');
    req.destroy();
    await seen.closed; // si no se propaga, el test no termina

    fake.closeAllConnections();
    await new Promise((r) => fake.close(r));
    assert.equal((await say('qwen_mujer')).statusCode, 503);
  } finally {
    fake.closeAllConnections();
    fake.close();
    await app.close();
  }
});

test('a saved qwen voice is not reset to the Edge default', async () => {
  const db = initDb(':memory:');
  db.run(sql`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const app = Fastify();
  await app.register(settingsRoutes);
  try {
    const current = (await app.inject({ method: 'GET', url: '/' })).json().data.ttsSettings;
    await app.inject({ method: 'PATCH', url: '/', payload: { ttsSettings: { ...current, defaultVoiceId: 'qwen_mujer' } } });
    assert.equal((await app.inject({ method: 'GET', url: '/' })).json().data.ttsSettings.defaultVoiceId, 'qwen_mujer');
  } finally { await app.close(); }
});
