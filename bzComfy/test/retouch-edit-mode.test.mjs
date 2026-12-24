import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildRetouchMessages, buildRetouchEdit, parseRetouchEdit, runRetouchTurn,
} from '../retouch-chat.js';

const PROMPT = 'change the dress to blue, keep the face and the pose';

test('en modo edición el sistema pide una instrucción de cambio, no una imagen nueva', () => {
  const messages = buildRetouchMessages('', PROMPT, [{ role: 'user', content: 'que sea rojo' }], undefined, 'edit');
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /Qwen Image Edit/);
  assert.match(messages[0].content, /ONLY what to change/);
  assert.ok(!/describes a whole image from scratch\./.test(messages[0].content), 'no debe llevar las reglas de generación');
  // El último turno nombra la instrucción vigente como tal, no como prompt de imagen
  assert.match(messages.at(-1).content, /^CURRENT EDIT INSTRUCTION:/);
  assert.ok(messages.at(-1).content.includes(PROMPT));
});

test('en modo generación sigue igual que antes', () => {
  const messages = buildRetouchMessages('', PROMPT, [{ role: 'user', content: 'hola' }]);
  assert.ok(messages[0].content.includes('AI image generator'));
  assert.match(messages.at(-1).content, /^CURRENT IMAGE PROMPT:/);
});

test('el paso de edición en modo edit reescribe la instrucción entera', () => {
  const [msg] = buildRetouchEdit(PROMPT, [{ role: 'user', content: 'que sea rojo' }], 'Hecho: rojo.', false, 'edit');
  assert.match(msg.content, /CURRENT INSTRUCTION:/);
  assert.match(msg.content, /Answer with <prompt>the complete new instruction<\/prompt>/);
  assert.ok(!msg.content.includes('PROMPT, BY NUMBERED FRAGMENTS'), 'en edición no se van por fragmentos');

  const result = parseRetouchEdit(
    '<prompt>change the dress to dark red, keep the face and the pose</prompt>',
    PROMPT,
  );
  assert.equal(result.prompt, 'change the dress to dark red, keep the face and the pose');
  assert.deepEqual(result.changes, []);
});

test('un turno en modo edit llama al modelo con las reglas de edición y guarda la imagen automática', async () => {
  const calls = [];
  const script = [
    '<intent>CHANGE</intent>\n<reply>Hecho: rojo.</reply>',
    '<prompt>change the dress to dark red, keep the face and the pose</prompt>',
  ];
  const runLlm = async (messages, temperature) => {
    calls.push({ messages, temperature });
    return script.shift() ?? '';
  };

  const { chat } = await runRetouchTurn({
    prompt: PROMPT,
    content: 'que sea rojo',
    mode: 'edit',
    autoImage: true,
    imageUrl: 'prueba.png',
    image: 'data:image/jpeg;base64,AAA',
  }, runLlm);

  // El modelo ve las reglas de edición y la imagen del visor
  assert.match(calls[0].messages[0].content, /Qwen Image Edit/);
  const lastUser = calls[0].messages.at(-1);
  assert.equal(lastUser.images?.length, 1, 'la imagen viaja con el turno del usuario');

  // La instrucción nueva llega desde <prompt> y no hay repaso por fragmentos (2 llamadas)
  assert.equal(calls.length, 2);
  assert.equal(calls[1].messages[0].content.includes('CURRENT INSTRUCTION:'), true);

  assert.equal(chat[1].content, 'Hecho: rojo.');
  assert.equal(chat[1].prompt, 'change the dress to dark red, keep the face and the pose');
  assert.deepEqual(chat[1].changes, [], 'instrucción reescrita entera: sin cambios por fragmento');
  // El turno del usuario marca la imagen como automática (no enseñada a mano)
  assert.equal(chat[0].autoImage, true);
  assert.equal(chat[0].imageUrl, 'prueba.png');
});

test('en modo generación el turno no se marca como imagen automática', async () => {
  const runLlm = async () => '<intent>TALK</intent>\n<reply>Vale.</reply>';
  const { chat } = await runRetouchTurn(
    { prompt: 'a knight, a meadow', content: 'hola', imageUrl: 'x.png' },
    runLlm,
  );
  assert.equal(chat[0].autoImage, undefined);
  assert.equal(chat[0].imageUrl, 'x.png');
});
