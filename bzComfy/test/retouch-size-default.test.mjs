import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Las funciones de tamaño viven en el script del navegador (public/app.js, sin módulos):
// se extrae su fuente y se evalúan tal cual.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf-8');
const grab = (name) => {
  const m = source.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(m, `no se encontró ${name} en public/app.js`);
  return m[0];
};
const src = [grab('snapMegapixels'), grab('nearestAspectRatio'), grab('editSizeDefaults'), grab('defaultsForWorkflow')].join('\n');

const QWEN = {
  id: 'qwen_image_edit',
  hasMultiImageInput: true,
  hasResolutionControl: true,
  defaultMegapixel: 0.6,
  defaultAspectRatio: '1:1 (Square)',
  resolutionOptions: {
    aspectRatios: ['1:1 (Square)', '2:3 (Portrait Photo)', '3:2 (Photo)', '3:4 (Portrait Standard)', '4:3 (Standard)', '9:16 (Portrait Widescreen)', '16:9 (Widescreen)', '21:9 (Ultrawide)'],
    megapixelRange: { default: 1, min: 0.1, max: 16, step: 0.1 },
  },
};
const GEN4K = {
  id: 'generador4k',
  hasMultiImageInput: false,
  hasResolutionControl: true,
  defaultMegapixel: 2,
  defaultAspectRatio: '9:7 (Artful Horizon)',
  resolutionOptions: { megapixels: ['0.5', '1.0', '2.0', '2.5'], aspectRatios: ['1:1 (Square)', '16:9 (Widescreen)'] },
};

const build = (imageSize) => new Function('retouch', `${src}; return { snapMegapixels, nearestAspectRatio, editSizeDefaults, defaultsForWorkflow }`)({ imageSize });

test('la proporción más parecida a la de la imagen sale de la lista del workflow', () => {
  const { nearestAspectRatio } = build(null);
  assert.equal(nearestAspectRatio(QWEN, 1536, 1024), '3:2 (Photo)');
  assert.equal(nearestAspectRatio(QWEN, 1024, 1024), '1:1 (Square)');
  assert.equal(nearestAspectRatio(QWEN, 1080, 1920), '9:16 (Portrait Widescreen)');
  assert.equal(nearestAspectRatio(QWEN, 1700, 1000), '16:9 (Widescreen)');
  assert.equal(nearestAspectRatio(QWEN, 800, 1200), '2:3 (Portrait Photo)');
  assert.equal(nearestAspectRatio({ ...QWEN, resolutionOptions: {} }, 800, 600), '');
});

test('los megapíxeles se ajustan al rango del workflow', () => {
  const { snapMegapixels } = build(null);
  // 1536 × 1024 = 1,57 MP → paso 0,1 → 1,6
  assert.equal(snapMegapixels(QWEN, 1536 * 1024 / 1e6), '1.6');
  // 1024 × 1024 = 1,05 MP → 1
  assert.equal(snapMegapixels(QWEN, 1024 * 1024 / 1e6), '1');
  // por debajo del mínimo y por encima del máximo, se recorta al rango
  assert.equal(snapMegapixels(QWEN, 0.01), '0.1');
  assert.equal(snapMegapixels(QWEN, 400), '16');
  // cuando el workflow da una lista de valores, se elige el más cercano
  assert.equal(snapMegapixels(GEN4K, 1.57), '2');
  assert.equal(snapMegapixels(GEN4K, 0.45), '0.5');
});

test('en edición el tamaño por defecto es el de la imagen de entrada', () => {
  const api = build({ w: 1536, h: 1024 });
  assert.deepEqual(api.editSizeDefaults(QWEN), { megapixel: '1.6', aspectRatio: '3:2 (Photo)' });
  const defaults = api.defaultsForWorkflow(QWEN);
  assert.equal(defaults.megapixel, '1.6');
  assert.equal(defaults.aspectRatio, '3:2 (Photo)');
});

test('sin imagen medida (o en un workflow de generación) manda el workflow', () => {
  const sinMedir = build(null);
  assert.equal(sinMedir.editSizeDefaults(QWEN), null);
  assert.equal(sinMedir.defaultsForWorkflow(QWEN).megapixel, '0.6');
  assert.equal(sinMedir.defaultsForWorkflow(QWEN).aspectRatio, '1:1 (Square)');

  // Generación: manda el workflow aunque haya imagen medida
  const conMedida = build({ w: 1536, h: 1024 });
  assert.equal(conMedida.editSizeDefaults(GEN4K), null);
  const gen = conMedida.defaultsForWorkflow(GEN4K);
  assert.equal(gen.megapixel, '2');
  assert.equal(gen.aspectRatio, '9:7 (Artful Horizon)');
});
