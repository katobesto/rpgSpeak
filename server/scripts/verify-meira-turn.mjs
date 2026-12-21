// Verificación integral de la partida con Meira (criterios 2b/3/4 del encargo).
// Fija nivel de afinidad, envía UN turno y analiza metadata.promptMessages del
// mensaje asistente resultante. No imprime prompts completos (son enormes).
// Uso: node scripts/verify-meira-turn.mjs <nivel 0-4> <"mensaje"> [--neutral]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __dir = dirname(fileURLToPath(import.meta.url));

const CONV = '558a7b01-5957-4597-8111-0968ce4c5c8f';
const level = Number(process.argv[2] ?? '2');
const message = process.argv[3];
const neutral = process.argv.includes('--neutral');
if (!message) throw new Error('falta el mensaje');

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

const patched = await api(`/conversations/${CONV}/affinity-difficulty`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ affinityDifficulty: level }),
});
console.log(`PATCH affinity-difficulty=${level} -> ${patched.status}`);

const before = await api(`/messages?conversationId=${CONV}`);
const beforeList = (await before.json())?.data;
const lastBefore = Array.isArray(beforeList) ? (beforeList.at(-1)?.id ?? null) : null;

const turn = await api('/generate/stream', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ conversationId: CONV, message }),
});
console.log('generate/stream ->', turn.status, turn.headers.get('content-type') ?? '');
await turn.text();

const after = await api(`/messages?conversationId=${CONV}`);
const afterList = (await after.json())?.data;
const fresh = (Array.isArray(afterList) ? afterList : []).filter((m) => m.id !== lastBefore);
const assistant = fresh.filter((m) => m.role === 'assistant').at(-1);
if (!assistant) { console.log('SIN mensaje asistente nuevo:', fresh.map(m=>m.role).join(',')); process.exit(1); }

const meta = assistant.metadata ?? {};
const prompts = meta.promptMessages ?? [];
const texts = prompts.map((m) => m.content ?? '');
const joined = texts.join('\n');
writeFileSync(join(__dir, `out-prompt-${level}.txt`), texts.map((t, i) => `\n===== [${i}] =====\n${t}`).join('\n'));

console.log('respuesta (300 chars):', String(assistant.content ?? '').slice(0, 300).replace(/\n/g, ' '));
console.log('affinityUpdates:', JSON.stringify(meta.affinityUpdates ?? null));

// 2b / 3 — presencia y texto del reglamento + línea de nivel
const hasIntimacyBlock = texts.some((t) => t.startsWith('## Contacto e intimidad'));
const levelLine = texts.join('\n').split('\n').find((l) => l.includes('Dificultad de afinidad:')) ?? null;
const coda = /Esto modula tu resistencia al contacto/.test(joined);
const viaIntermedia = joined.includes('que se congele un segundo y no se mueva')
  && joined.includes('cambie de tema y no lo retome')
  && joined.includes('que deje la mano donde está sin cogerla');
console.log('bloque "## Contacto e intimidad":', hasIntimacyBlock);
console.log('vía intermedia (abanico sin rechazo explícito):', viaIntermedia);
console.log('línea de nivel:', levelLine ? levelLine.slice(0, 160) + '…' : 'NO ENCONTRADA');
console.log('coda "ficha manda":', coda);

// Directiva de turno (solo si el regex la activó)
const dirLine = texts.join('\n').split('\n').find((l) => l.includes('Acción detectada del jugador:')) ?? null;
console.log('directiva de turno:', dirLine ? dirLine.trim() : 'ninguna (regex no activó)');

// 4 — filtro específico para turno neutro
if (neutral) {
  const coreOnly = texts.some((t) => t.startsWith('## Estado emocional actual'));
  console.log('NEUTRO -> núcleo presente:', coreOnly, '| reglamento ausente:', !hasIntimacyBlock);
}