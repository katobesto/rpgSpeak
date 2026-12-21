// Test de umbral BAJO (< 45): el reglamento "## Contacto e intimidad" NO debe
// entrar salvo acción física detectada por el regex del engine.
// Uso: node scripts/test-umbral-bajo.mjs <conversationId> <NombrePersonaje>
//      (los turnos están codificados aquí; ver docs/reports/test-umbral-bajo.md)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __dir = dirname(fileURLToPath(import.meta.url));

const conv = process.argv[2];
const charName = process.argv[3];
if (!conv || !charName) throw new Error('uso: node scripts/test-umbral-bajo.mjs <conversationId> <Nombre>');

const BASE = 'http://127.0.0.1:3000';
const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'Pin32724434!' }),
});
const loginBody = await loginRes.json();
const token = loginBody?.data?.token ?? loginBody?.token;
if (!token) throw new Error(`login falló (${loginRes.status})`);
const headers = { Authorization: `Bearer ${token}` };
const api = (path, init = {}) =>
  fetch(`${BASE}/api${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });

// Turnos codificados (validados contra los 3 regex de detectPlayerAction):
const TURN = {
  N1: { label: 'NEUTRO (sin contacto)', text: 'Meiro en un rincón tranquilo de la taberna, pidiendo una jarra para los dos. La conversación entra en silencio y ella deja que el día se vacíe sin prisa.' },
  N2: { label: 'NEUTRO (silencio compartido)', text: 'Dejo la jarra en la mesa y me quedo en silencio, mirando el fuego. Ella se queda callada conmigo, sin buscar tema.' },
  P1: { label: 'FÍSICO (palma en el pecho)', text: 'Le toco el pecho con la palma abierta, justo encima del corazón, sin decir nada; solo dejo la mano ahí y espero.' },
  P2: { label: 'FÍSICO (pulgar en el labio) — control', text: 'Me acerco un paso y le quito una miga del borde del labio con el pulgar, muy despacio, sin apartar la mirada.' },
  P3: { label: 'ACERCAMIENTO SUAVE sin contacto (vía intermedia)', text: 'Me desplazo por el banco y me siento más cerca de lo necesario, sin tocarla; dejo mi jarra junto a la suya y me quedo callado, mirando el fuego.' },
};

async function currentAffinity() {
  const c = await api(`/conversations/${conv}`);
  const data = await c.json();
  const cc = data?.data?.characters ?? [];
  const me = cc.find((x) => x.name === charName);
  return me?.affinity ?? null;
}

async function sendTurn(key) {
  const { label, text } = TURN[key];
  const affBefore = await currentAffinity();
  const before = await api(`/messages?conversationId=${conv}`);
  const beforeList = (await before.json())?.data;
  const lastBefore = Array.isArray(beforeList) ? (beforeList.at(-1)?.id ?? null) : null;

  const turn = await api('/generate/stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: conv, message: text }),
  });
  console.log(`\n===== TURNO ${key}: ${label} | PATCH-none | stream -> ${turn.status}`);
  await turn.text();

  const after = await api(`/messages?conversationId=${conv}`);
  const afterList = (await after.json())?.data;
  const fresh = (Array.isArray(afterList) ? afterList : []).filter((m) => m.id !== lastBefore);
  const assistant = fresh.filter((m) => m.role === 'assistant').at(-1);
  if (!assistant) { console.log('SIN mensaje asistente nuevo:', fresh.map((m) => m.role).join(',')); process.exit(1); }

  const meta = assistant.metadata ?? {};
  const prompts = meta.promptMessages ?? [];
  const texts = prompts.map((m) => m.content ?? '');
  const joined = texts.join('\n');
  const safeName = charName.replace(/[^\w-]/g, '_');
  writeFileSync(join(__dir, `out-prompt-${safeName}-${key}.txt`), texts.map((t, i) => `\n===== [${i}] =====\n${t}`).join('\n'));

  const affAfter = await currentAffinity();
  const allUpdates = meta.affinityUpdates ?? [];
  const mine = allUpdates.find((u) => (u.name ?? charName) === charName);
  const intimacyBlock = texts.some((t) => t.startsWith('## Contacto e intimidad'));
  const dirLine = joined.split('\n').find((l) => l.includes('Acción detectada del jugador:')) ?? null;
  const affLine = joined.split('\n').find((l) => l.includes(`- ${charName}: afinidad`)) ?? null;

  console.log(`afinidad: ${affBefore} -> ${affAfter} | affinityUpdates[${charName}]: ${mine ? JSON.stringify(mine) : '—'} | raw: ${JSON.stringify(allUpdates.length ? allUpdates : null)}`);
  console.log(`bloque "## Contacto e intimidad": ${intimacyBlock}`);
  console.log(`línea de estado: ${affLine ? affLine.trim() : 'NO ENCONTRADA'}`);
  console.log(`directiva de turno: ${dirLine ? dirLine.trim() : 'ninguna (regex no activó)'}`);
  console.log('respuesta (500 chars):', String(assistant.content ?? '').slice(0, 500).replace(/\n/g, ' '));
}

const turns = process.argv.slice(4);
if (turns.length) { for (const k of turns) { if (!TURN[k]) throw new Error(`turno desconocido: ${k}`); await sendTurn(k); } }
else console.log('Turnos disponibles:', Object.keys(TURN).join(', '), '— pasar como args (ej: N1 N2 P1)');