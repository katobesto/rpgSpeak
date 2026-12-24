import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPrompts } from '../src/core/image/image-provider.factory.js';
import { sexualizesMinors } from '../src/core/image/minor-safety.js';

test('sexual content in a school or underage context is blocked', () => {
  assert.ok(sexualizesMinors('a student in school uniform, visible underwear'));
  assert.ok(sexualizesMinors('a 16-year-old girl, topless'));
});

test('ordinary scenes are not', () => {
  assert.ok(!sexualizesMinors('students in school uniform picking up books in a classroom'));
  assert.ok(!sexualizesMinors('pale-skinned vampire, 46-year-old man, regal and dangerous seduction, tavern'));
});

test('no provider method receives a blocked prompt', async () => {
  const sent: string[] = [];
  const provider = guardPrompts({
    supportsReference: false,
    generate: async ({ prompt }) => { sent.push(prompt); return { buffer: Buffer.alloc(0), filename: 'a.png' }; },
  });
  assert.throws(() => provider.generate({ prompt: 'schoolgirl, underwear' }));
  await provider.generate({ prompt: 'a castle' });
  assert.deepEqual(sent, ['a castle']);
});
