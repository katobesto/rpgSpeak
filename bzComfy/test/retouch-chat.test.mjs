import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRetouchMessages, buildRetouchEdit, mergeChanges, parseRetouchEdit, parseRetouchReply } from '../retouch-chat.js';

const PROMPT = 'center, Maya, pale-skinned vampire, cold stare, | on the right, Javier, a knight, | inside a tavern, lens 1.5, cinematic style';
const edit = (edits) => parseRetouchEdit(`<edits>\n${edits}\n</edits>`, PROMPT);

test('the last turn carries the prompt and the history keeps its order', () => {
  const messages = buildRetouchMessages('Maya, vampire', PROMPT, [
    { role: 'user', content: 'hola' },
    { role: 'assistant', content: '¿Qué cambiamos?' },
    { role: 'user', content: 'que sea de noche' },
  ]);
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.ok(messages[3].content.includes(PROMPT));
  const [editor] = buildRetouchEdit(PROMPT, [{ role: 'user', content: 'que sea de noche' }], 'Hecho.');
  assert.ok(editor.content.includes('4: cold stare\n[SECTION B]\n5: on the right\n'));
  assert.ok(messages[3].content.includes('que sea de noche'));
});

test('without context the system prompt is the rules only', () => {
  const [system] = buildRetouchMessages('', PROMPT, [{ role: 'user', content: 'hola' }]);
  assert.equal(system.role, 'system');
  assert.ok(!system.content.includes('CONTEXT (reference only'));
  assert.ok(system.content.includes('ComfyUI'));
});

test('only the listed fragments change', () => {
  const { prompt, changes } = edit('4: warm smile\n+8: at night');
  assert.equal(prompt, 'center, Maya, pale-skinned vampire, warm smile, | on the right, Javier, a knight, | inside a tavern, at night, lens 1.5, cinematic style');
  assert.deepEqual(changes, [{ before: 'cold stare', after: 'warm smile' }, { before: null, after: 'at night' }]);
});

test('a whole section can be removed without breaking the separators', () => {
  assert.equal(edit('5-7: DELETE').prompt, 'center, Maya, pale-skinned vampire, cold stare, | inside a tavern, lens 1.5, cinematic style');
  assert.equal(edit('10: DELETE').prompt, 'center, Maya, pale-skinned vampire, cold stare, | on the right, Javier, a knight, | inside a tavern, lens 1.5');
});

test('a prompt in sentences is edited by sentence', () => {
  const result = parseRetouchEdit('<edits>2: It rains.</edits>', 'A knight at dusk. The sky is clear. Oil painting.');
  assert.equal(result.prompt, 'A knight at dusk. It rains. Oil painting.');
});

test('a turn that only talks, or an invalid edit, leaves the prompt alone', () => {
  assert.equal(edit('NONE').prompt, null);
  assert.equal(edit('99: nothing').prompt, null);
  assert.deepEqual(parseRetouchReply('<think>x</think>Prefiero la tormenta.'), { reply: 'Prefiero la tormenta.', wantsChange: false });
});

test('a full rewrite replaces the prompt', () => {
  assert.equal(parseRetouchEdit('<prompt>A dragon</prompt>', PROMPT).prompt, 'A dragon');
});

test('the shown image travels with the turn where it was shown', () => {
  const messages = buildRetouchMessages('', PROMPT, [
    { role: 'user', content: 'mira', imageUrl: '/images/a.png', imagePrompt: 'A red barn' },
    { role: 'assistant', content: 'Me gusta.' },
    { role: 'user', content: '¿y el fondo?' },
  ], 'data:image/jpeg;base64,AAA');
  assert.deepEqual(messages.map((m) => m.images?.length ?? 0), [0, 1, 0, 0]);
  assert.ok(messages[1].content.includes('A red barn'));
});

test('format leftovers and cosmetic repeats are ignored', () => {
  assert.deepEqual(parseRetouchEdit('<edits>3: pale skinned vampire\n4: warm smile</edits', PROMPT).changes, [{ before: 'cold stare', after: 'warm smile' }]);
});

test('changes made in two passes are told as one', () => {
  assert.deepEqual(
    mergeChanges([{ before: 'a', after: 'b' }, { before: null, after: 'x' }], [{ before: 'b', after: 'c' }, { before: 'k', after: null }]),
    [{ before: 'a', after: 'c' }, { before: null, after: 'x' }, { before: 'k', after: null }],
  );
});

test('removing a character never reaches the next section', () => {
  assert.equal(edit('5-10: DELETE').prompt, 'center, Maya, pale-skinned vampire, cold stare, | inside a tavern, lens 1.5, cinematic style');
});

test('a section marked for removal goes away whole, and the others stay', () => {
  const output = '<sections>\nA (Maya): KEEP\nB (Javier): DELETE\nC (tavern): EDIT\n</sections>\n<edits>\n6: a woman\n10: oil painting\n</edits>';
  assert.equal(parseRetouchEdit(output, PROMPT).prompt, 'center, Maya, pale-skinned vampire, cold stare, | inside a tavern, lens 1.5, oil painting');
  assert.equal(parseRetouchEdit('<sections>A: DELETE</sections><edits>NONE</edits>', 'A knight, at dusk').prompt, null);
});

test('only an explicit change request touches the prompt', () => {
  assert.deepEqual(parseRetouchReply('<intent>TALK</intent><reply>¿Y si llueve?</reply>'), { reply: '¿Y si llueve?', wantsChange: false });
  assert.deepEqual(parseRetouchReply('<intent>CHANGE</intent>\n<reply>Hecho.</reply'), { reply: 'Hecho.', wantsChange: true });
});

test('several edits on one line and KEEP are understood', () => {
  assert.equal(edit('4: warm smile 7: a farmer\n8: KEEP').prompt, 'center, Maya, pale-skinned vampire, warm smile, | on the right, Javier, a farmer, | inside a tavern, lens 1.5, cinematic style');
});
