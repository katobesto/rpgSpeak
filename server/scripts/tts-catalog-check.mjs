/**
 * Verificación manual del catálogo dinámico de voces (fuera de los tests).
 * Uso: npx tsx server/scripts/tts-catalog-check.mjs
 * Levanta el router TTS en un servidor efímero y consulta /api/tts/voices.
 */
import Fastify from 'fastify';
import { ttsRoutes } from '../src/modules/tts/tts.routes.js';

const app = Fastify({ logger: false });
await app.register(ttsRoutes, { prefix: '/api/tts' });
await app.ready();

const voices = await app.inject({ method: 'GET', url: '/api/tts/voices' });
const body = JSON.parse(voices.payload);
console.log('status', voices.statusCode, 'voces', body.data?.length);
for (const v of body.data ?? []) {
  console.log(`  ${v.id.padEnd(20)} ${v.name.padEnd(12)} ${v.gender.padEnd(6)} ${v.locale}  ${v.shortName}`);
}

const bad = await app.inject({ method: 'POST', url: '/api/tts/synthesize', payload: { text: 'Hola.', voiceId: 'edge_irene' } });
console.log('síntesis voz retirada (edge_irene):', bad.statusCode, bad.payload.slice(0, 120));

const ok = await app.inject({ method: 'POST', url: '/api/tts/synthesize', payload: { text: 'Hola.', voiceId: 'edge_elvira' } });
console.log('síntesis Elvira:', ok.statusCode, ok.headers['content-type'], ok.rawPayload.length, 'bytes');

await app.close();