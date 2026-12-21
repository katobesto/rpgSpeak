// Variante genérica de verificación de turnos de afinidad.
// Uso: node scripts/verify-generic-turn.mjs <nivel 0-4> <conversationId> <NombrePersonaje> <"mensaje">
// Fija nivel de afinidad de la conversación, envía UN turno y analiza
// metadata.promptMessages del mensaje asistente resultante.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __dir = dirname(fileURLToPath(import.meta.url));

const level = Number(process.argv[2]);
const conv = process.argv[3];
const charName = process.argv[4];
const message = process.argv[5];
if (!message || !conv || Number.isNaN(level)) {
  throw new Error('uso: node scripts/verify-generic-turn.mjs <nivel 0-4> <conversationId> <Nombre> <"mensaje">');
}

const loginRes = await fetch('http://127.0.0.1:3000/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'Pin32724434!' }),
});
const loginBody = await loginRes.json();
const token = loginBody?.data?.token ?? loginBody?.token;
if (!token) throw new Error(`login falló (${loginRes.status})`);
const headers = { Authorization: `Bearer ${token}` };
const api = (path, init = {}) =>
  fetch(`http://127.0.0.1:3000/api${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });

const patched = await api(`/conversations/${conv}/affinity-difficulty`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ affinityDifficulty: level }),
});
console.log(`PATCH affinity-difficulty=${level} -> ${patched.status}`);

const before = await api(`/messages?conversationId=${conv}`);
const beforeList = (await before.json())?.data;
const lastBefore = Array.isArray(beforeList) ? (beforeList.at(-1)?.id ?? null) : null;

const turn = await api('/generate/stream', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ conversationId: conv, message }),
});
console.log('generate/stream ->', turn.status, turn.headers.get('content-type') ?? '');
await turn.text();

const after = await api(`/messages?conversationId=${conv}`);
const afterList = (await after.json())?.data;
const fresh = (Array.isArray(afterList) ? afterList : []).filter((m) => m.id !== lastBefore);
const assistant = fresh.filter((m) => m.role === 'assistant').at(-1);
if (!assistant) { console.log('SIN mensaje asistente nuevo:', fresh.map(m=>m.role).join(',')); process.exit(1); }

const meta = assistant.metadata ?? {};
const prompts = meta.promptMessages ?? [];
const texts = prompts.map((m) => m.content ?? '');
const joined = texts.join('\n');
const safeName = charName.replace(/[^\w-]/g, '_');
writeFileSync(join(__dir, `out-prompt-${safeName}-${level}.txt`), texts.map((t, i) => `\n===== [${i}] =====\n${t}`).join('\n'));

console.log('respuesta (400 chars):', String(assistant.content ?? '').slice(0, 400).replace(/\n/g, ' '));
const allUpdates = meta.affinityUpdates ?? [];
const mine = allUpdates.find((u) => (u.name ?? charName) === charName) ?? allUpdates;
console.log('affinityUpdates:', JSON.stringify(allUpdates.length ? allUpdates : null));

const hasIntimacyBlock = texts.some((t) => t.startsWith('## Contacto e intimidad'));
const levelLine = joined.split('\n').find((l) => l.includes('Dificultad de afinidad:')) ?? null;
const coda = /Esto modula tu resistencia al contacto/.test(joined);
console.log('bloque "## Contacto e intimidad":', hasIntimacyBlock);
console.log('línea de nivel:', levelLine ? levelLine.slice(0, 140) + '…' : 'NO ENCONTRADA');
console.log('coda "ficha manda":', coda);

const dirLine = joined.split('\n').find((l) => l.includes('Acción detectada del jugador:')) ?? null;
console.log('directiva de turno:', dirLine ? dirLine.trim() : 'ninguna (regex no activó)');