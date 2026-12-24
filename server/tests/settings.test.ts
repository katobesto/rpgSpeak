import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { sql } from 'drizzle-orm';
import { initDb } from '../src/db/index.js';
import { settingsRoutes } from '../src/modules/settings/settings.routes.js';
import { runMigrations } from '../src/db/migrations.js';

test('sampling settings persist zero/low temperatures and reject invalid values atomically', async () => {
  const db = initDb(':memory:');
  db.run(sql`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const app = Fastify();
  await app.register(settingsRoutes);
  try {
    for (const temperature of [0, 0.1, 0.25, 0.35]) {
      const res = await app.inject({ method: 'PATCH', url: '/', payload: {
        generationTemperature: temperature, generationRepetitionPenalty: 1.12,
        generationFrequencyPenalty: 0.3, generationPresencePenalty: 0.15,
      } });
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().data.generationTemperature, temperature);
      assert.equal(res.json().data.generationRepetitionPenalty, 1.12);
    }
    for (const payload of [
      { generationTemperature: -0.1 }, { generationTemperature: 2.1 },
      { generationRepetitionPenalty: 0 }, { generationRepetitionPenalty: -1 },
      { generationFrequencyPenalty: 3 }, { generationPresencePenalty: '0.2' },
    ]) {
      const res = await app.inject({ method: 'PATCH', url: '/', payload });
      assert.equal(res.statusCode, 400);
    }
    const saved = (await app.inject({ method: 'GET', url: '/' })).json().data;
    assert.equal(saved.generationTemperature, 0.35);
    assert.equal(saved.generationRepetitionPenalty, 1.12);
  } finally { await app.close(); }
});

// Parche de viaje para instalaciones existentes: el prompt guardado en Ajustes
// no se actualiza solo porque cambie el default del código (C-13 de los prompts).
const SAVED_MEMORY_PROMPT = `## Hechos establecidos

Los siguientes eventos ocurrieron con este jugador:

{{MEMORIAS}}

Reglas de coherencia:
— Si se te entregó un objeto, lo tienes encima ahora mismo.
— Si hiciste una promesa o juraste algo, lo recuerdas y actúas en consecuencia.`;

test('the pending-promise rule reaches installations that already saved the memory prompt', async () => {
  const db = initDb(':memory:');
  db.run(sql`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.run(sql`INSERT INTO settings (key, value, updated_at)
             VALUES ('memoryInjectionPrompt', ${JSON.stringify(SAVED_MEMORY_PROMPT)}, datetime('now'))`);

  const read = (): string =>
    JSON.parse(db.get<{ value: string }>(sql`SELECT value FROM settings WHERE key = 'memoryInjectionPrompt'`)!.value);

  runMigrations(db);
  const first = read();
  assert.match(first, /Una promesa pendiente sigue pendiente/);
  // El texto guardado por el usuario se conserva: el parche solo inserta.
  assert.match(first, /— Si hiciste una promesa o juraste algo, lo recuerdas y actúas en consecuencia/);

  // runMigrations corre en cada arranque: la viñeta no puede duplicarse.
  runMigrations(db);
  const second = read();
  assert.equal(second, first);
  assert.equal(second.split('Una promesa pendiente sigue pendiente').length - 1, 1);
});

test('saved stories lose the old twist-heavy pacing directive on startup', async () => {
  const { LEGACY_PACING_DIRECTIVES, pacingDirective } = await import('../src/modules/stories/pacing.js');
  const db = initDb(':memory:');
  runMigrations(db);
  const [old4] = LEGACY_PACING_DIRECTIVES[0];
  const rules = `Tono ágil.\n\n## Ritmo de la narración (4/5)\n${old4}`;
  db.run(sql`INSERT INTO stories (id, name, narrative_rules, created_at, updated_at)
             VALUES ('s1', 'Aozaki', ${rules}, datetime('now'), datetime('now'))`);
  runMigrations(db);
  runMigrations(db); // idempotente
  const row = db.get<{ narrative_rules: string }>(sql`SELECT narrative_rules FROM stories WHERE id = 's1'`);
  assert.equal(row?.narrative_rules, `Tono ágil.\n\n## Ritmo de la narración (4/5)\n${pacingDirective(4)}`);
  assert.doesNotMatch(row!.narrative_rules, /sorprende al jugador|giros y complicaciones/);
});

test('a bzComfy 401 is not forwarded as an expired user session', async () => {
  const db = initDb(':memory:');
  runMigrations(db);
  db.run(sql`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('bzComfyUrl', '"http://bz.test"', datetime('now'))`);
  const app = Fastify();
  await app.register(settingsRoutes);
  const realFetch = globalThis.fetch;
  try {
    for (const [upstream, expected] of [[401, 424], [403, 424], [500, 500]]) {
      globalThis.fetch = async () => new Response('{}', { status: upstream });
      for (const url of ['/bzcomfy-workflows', '/bzcomfy-resolution-options']) {
        assert.equal((await app.inject({ url })).statusCode, expected, `${url} ${upstream}`);
      }
    }
  } finally {
    globalThis.fetch = realFetch;
    await app.close();
  }
});
