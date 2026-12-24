import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRetouchPrompt, cleanRetouchedPrompt } from '../src/core/image/retouch-prompt.js';

test('the retouch request carries the original prompt and the user changes', () => {
  const prompt = buildRetouchPrompt('A knight at dusk', 'que sea de noche');
  assert.ok(prompt.includes('A knight at dusk'));
  assert.ok(prompt.includes('que sea de noche'));
});

test('wrappers around the new prompt are removed, its content is not', () => {
  assert.equal(cleanRetouchedPrompt('```text\nA knight at night\n```'), 'A knight at night');
  assert.equal(cleanRetouchedPrompt('**New prompt:** A knight at night'), 'A knight at night');
  assert.equal(cleanRetouchedPrompt('"A knight at night"'), 'A knight at night');
  assert.equal(cleanRetouchedPrompt('A sign that says "OPEN"'), 'A sign that says "OPEN"');
});
