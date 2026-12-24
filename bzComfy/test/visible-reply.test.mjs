import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// `visibleRetouchText` vive en el script del navegador (public/app.js, sin módulos): se
// extrae su fuente y se evalúa tal cual para probar que no deja pasar las etiquetas.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf-8');
const block = source.match(/function visibleRetouchText\(raw\) \{[\s\S]*?\n\}/);
assert.ok(block, 'no se encontró visibleRetouchText en public/app.js');
const visibleRetouchText = new Function(`${block[0]}; return visibleRetouchText;`)();

test('las etiquetas del protocolo no se pintan mientras el modelo escribe', () => {
  assert.equal(visibleRetouchText('<intent>CHANGE</intent>\n<reply>Hecho: de noche.</reply>'), 'Hecho: de noche.');
  assert.equal(visibleRetouchText('<intent>TALK</intent><reply>¿Y si llueve?</reply>'), '¿Y si llueve?');
});

test('una etiqueta a medio llegar tampoco asoma', () => {
  assert.equal(visibleRetouchText('<intent>CHAN'), '');
  assert.equal(visibleRetouchText('<intent>CHANGE</intent>\n<rep'), '');
  assert.equal(visibleRetouchText('<intent>CHANGE</intent>\n<reply>Hec'), 'Hec');
});

test('el texto normal y los signos sueltos se conservan', () => {
  assert.equal(visibleRetouchText('<reply>2 + 2 < 5 y 3 > 1</reply>'), '2 + 2 < 5 y 3 > 1');
  assert.equal(visibleRetouchText('Hecho: añado luna.<'), 'Hecho: añado luna.');
});

test('alternativa <think> incrustada: no se enseña el razonamiento', () => {
  assert.equal(visibleRetouchText('<think>dudo entre A y B</think>\n<reply>Vale.</reply>'), 'Vale.');
});
