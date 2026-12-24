import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { generateWithOptionalReference } from '../src/core/image/image-options.js';
import { BzComfyImageProvider } from '../src/core/image/providers/bzcomfy.image-provider.js';

// bzComfy simulado: registra lo que recibe y termina al instante, salvo `hang`.
const calls: Array<{ route: string; body?: Record<string, unknown> }> = [];
let hang = false;
let server: http.Server;
let provider: BzComfyImageProvider;
const avatar = path.join(os.tmpdir(), `bz-avatar-${process.pid}.png`);

before(async () => {
  fs.writeFileSync(avatar, 'png');
  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const route = `${req.method} ${req.url!.split('?')[0]}`;
    const isJson = req.headers['content-type']?.includes('json');
    calls.push({ route, body: isJson ? JSON.parse(Buffer.concat(chunks).toString()) : undefined });
    const json = (data: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); };
    if (route === 'GET /api/workflows') return json([{ id: 'texto', hasImageInput: false }, { id: 'cara', hasImageInput: true }]);
    if (route === 'POST /api/upload') return json({ name: 'ref.png' });
    if (route === 'POST /api/generate') return json({ promptId: 'p1' });
    if (route === 'GET /api/image') return res.end('imagen');
    if (route === 'GET /api/progress/p1') {
      res.write('data: {"type":"warning","data":{"message":"aviso"}}\n\n');
      if (hang) return;
      res.write('data: {"type":"images","data":{"images":[{"filename":"a.png","subfolder":"","type":"output"}],"final":true}}\n\n');
      return res.end('data: {"type":"done","data":{}}\n\n');
    }
    json({});
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  provider = new BzComfyImageProvider(`http://127.0.0.1:${(server.address() as { port: number }).port}`, 't', 'texto');
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(avatar, { force: true }); });
beforeEach(() => { calls.length = 0; hang = false; });

const generateBody = () => calls.find((c) => c.route === 'POST /api/generate')?.body;

test('reference generation keeps the chosen workflow and every option', async () => {
  const result = await generateWithOptionalReference(
    provider,
    { prompt: 'x', workflowName: 'cara', loraName: 'l', megapixel: '2.0', baseModel: 'm', samplerSteps: 9, seed: 3 },
    avatar,
  );
  assert.equal(result.referenceUsed, true);
  assert.deepEqual(generateBody(), {
    prompt: 'x', workflow: 'cara', referenceImageName: 'ref.png',
    loraName: 'l', megapixel: '2.0', baseModel: 'm', samplerSteps: 9, seed: 3,
  });
});

test('a text-only workflow reports that the reference was not used', async () => {
  const result = await generateWithOptionalReference(provider, { prompt: 'x', width: 1344, height: 768 }, avatar);
  assert.equal(result.referenceUsed, false);
  assert.deepEqual(generateBody(), { prompt: 'x', workflow: 'texto', width: 1344, height: 768 });
  assert.ok(!calls.some((c) => c.route === 'POST /api/upload'));
});

test('aborting cancels the remote job', async () => {
  hang = true;
  const controller = new AbortController();
  await assert.rejects(provider.generateWithProgress(
    { prompt: 'x', signal: controller.signal },
    (evt) => { if (evt.type === 'warning') controller.abort(); },
  ));
  assert.ok(calls.some((c) => c.route === 'POST /api/cancel/p1'));
});
