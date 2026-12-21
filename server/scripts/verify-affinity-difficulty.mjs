// Verificación de runtime del combo "Dificultad de afinidad": fija un nivel en
// conversation.metadata y comprueba que la directiva de ese nivel llega al prompt
// (metadata.promptMessages del último mensaje asistente).
// Uso: node scripts/verify-affinity-difficulty.mjs [0-4]
const CONV = '558a7b01-5957-4597-8111-0968ce4c5c8f';
const level = Number(process.argv[2] ?? '4');

const loginRes = await fetch('http://127.0.0.1:3000/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'Pin32724434!' }),
});
const loginBody = await loginRes.json();
const token = loginBody?.data?.token ?? loginBody?.token;
if (!token) throw new Error(`login falló (${loginRes.status}): ${JSON.stringify(loginBody).slice(0, 200)}`);
const headers = { Authorization: `Bearer ${token}` };

const api = (path, init = {}) =>
  fetch(`http://127.0.0.1:3000/api${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });

// Nivel de tiradas a 0 para que el turno no se distraiga con el árbitro de dados.
await api(`/conversations/${CONV}/dice-difficulty`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ diceDifficulty: 0 }),
});

const patched = await api(`/conversations/${CONV}/affinity-difficulty`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ affinityDifficulty: level }),
});
const pBody = await patched.json();
console.log('PATCH affinity-difficulty ->', patched.status, 'metadata.affinityDifficulty =',
  pBody?.data?.metadata?.affinityDifficulty);

const listUrl = `/messages?conversationId=${CONV}`;
const before = await api(listUrl);
const beforeList = (await before.json())?.data;
const lastBefore = Array.isArray(beforeList) ? (beforeList.at(-1)?.id ?? null) : null;

const turn = await api('/generate/stream', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    conversationId: CONV,
    message: 'Me miro un segundo y dejo la mano donde está, sin cogerla.',
  }),
});
console.log('generate/stream ->', turn.status, turn.headers.get('content-type'));
const sse = await turn.text();
const done = sse.split('\n').filter((l) => l.startsWith('data:')).at(-1);
console.log('último evento SSE:', (done ?? '').slice(0, 220));

const after = await api(listUrl);
const afterList = (await after.json())?.data;
const fresh = (Array.isArray(afterList) ? afterList : []).filter((m) => m.id !== lastBefore);
const assistant = fresh.filter((m) => m.role === 'assistant').at(-1);
const meta = assistant?.metadata ?? {};
const prompts = meta.promptMessages ?? [];
const promptText = prompts.map((m) => m.content ?? '').join('\n');
const line = promptText.split('\n').find((l) => l.includes('Dificultad de afinidad:')) ?? null;

console.log('nuevos mensajes:', fresh.map((m) => `${m.role}:${m.id}`).join(', '));
console.log('promptMessages presentes:', prompts.length, '| system del pie:',
  prompts.filter((m) => m.role === 'system').length);
console.log('directiva inyectada:', line ? line.slice(0, 150) + '…' : 'NO ENCONTRADA');
console.log('ficha manda en el pie:', /sigue mandando sobre lo que diga el nivel/.test(promptText));
if (!line) {
  console.log('--- muestra del pie ---');
  console.log(prompts.slice(-6).map((m) => `[${m.role}] ${String(m.content).slice(0, 200)}`).join('\n'));
}