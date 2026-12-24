import fs from 'fs';
import path from 'path';
import type { BzWorkflow } from '@rpgspeak/shared';
import type { ImageProvider, ImageGenRequest, ImageGenResult, ImageProgressEvent } from '../image-provider.interface.js';

interface BzImageInfo {
  filename: string;
  subfolder: string;
  type: string;
}

export class BzComfyImageProvider implements ImageProvider {
  readonly supportsReference = true;

  constructor(
    private readonly baseUrl: string,
    private readonly apiToken: string,
    private readonly defaultWorkflow: string,
  ) {}

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    return this.generateWithProgress(req, () => {});
  }

  async generateWithProgress(
    req: ImageGenRequest,
    onProgress: (evt: ImageProgressEvent) => void,
  ): Promise<ImageGenResult> {
    return this.run(req, undefined, onProgress);
  }

  async generateWithReference(
    req: ImageGenRequest & { referenceImagePath: string },
    onProgress?: (evt: ImageProgressEvent) => void,
  ): Promise<ImageGenResult> {
    const referenceImageName = await this.uploadReference(req.referenceImagePath);
    return this.run(req, referenceImageName, onProgress ?? (() => {}));
  }

  async workflowAcceptsReference(workflowName?: string): Promise<boolean> {
    const id = workflowName ?? this.defaultWorkflow;
    const res = await fetch(`${this.baseUrl}/api/workflows`, {
      headers: { Authorization: `Bearer ${this.apiToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`bzComfy: error leyendo los workflows (${res.status})`);
    const workflow = ((await res.json()) as BzWorkflow[]).find((w) => w.id === id);
    if (!workflow) throw new Error(`bzComfy: el workflow "${id}" no existe`);
    return workflow.hasImageInput || !!workflow.hasMultiImageInput;
  }

  private async run(
    req: ImageGenRequest,
    referenceImageName: string | undefined,
    onProgress: (evt: ImageProgressEvent) => void,
  ): Promise<ImageGenResult> {
    req.signal?.throwIfAborted();
    const promptId = await this.startGeneration(req, referenceImageName);
    let info: BzImageInfo;
    try {
      info = await this.waitForImage(promptId, onProgress, req.signal);
    } catch (err) {
      // Cancelado, agotado el tiempo o perdida la conexión: nadie recogerá el
      // resultado, así que se libera la GPU. Si ya había terminado, no hace nada.
      await this.cancel(promptId);
      throw err;
    }
    const buffer = await this.downloadImage(info);
    return { buffer, filename: info.filename };
  }

  private async cancel(promptId: string): Promise<void> {
    try {
      await fetch(`${this.baseUrl}/api/cancel/${encodeURIComponent(promptId)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiToken}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch { /* bzComfy no responde: no hay nada más que hacer */ }
  }

  private async startGeneration(req: ImageGenRequest, referenceImageName?: string): Promise<string> {
    // La señal no viaja en esta petición: abortarla a medias dejaría un trabajo en
    // cola sin promptId con el que cancelarlo. `run` la comprueba justo después.
    const { signal: _signal, workflowName, ...options } = req;
    const body = {
      ...options,
      referenceImagePath: undefined,
      workflow: workflowName ?? this.defaultWorkflow,
      referenceImageName,
    };

    const res = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(
        `bzComfy: error iniciando generación (${res.status}): ${data?.error ?? res.statusText}`,
      );
    }

    const data = (await res.json()) as { promptId?: string };
    if (!data.promptId) throw new Error('bzComfy: respuesta sin promptId');
    return data.promptId;
  }

  // Consumes bzComfy's SSE progress stream using Node.js native fetch.
  // Forwards progress/node events via onProgress; resolves with the final image info.
  private async waitForImage(
    promptId: string,
    onProgress: (evt: ImageProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<BzImageInfo> {
    const timeout = AbortSignal.timeout(600_000);
    const res = await fetch(`${this.baseUrl}/api/progress/${encodeURIComponent(promptId)}`, {
      headers: { Authorization: `Bearer ${this.apiToken}` },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok || !res.body) {
      throw new Error(`bzComfy: SSE de progreso falló (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let imageInfo: BzImageInfo | null = null;
    let finalImageLocked = false;  // once final:true arrives, don't overwrite with later events

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let evt: { type: string; data: unknown };
          try { evt = JSON.parse(line.slice(6)); } catch { continue; }

          if (evt.type === 'progress') {
            const d = evt.data as { step?: number; total?: number };
            onProgress({ type: 'progress', value: d.step ?? 0, max: d.total ?? 0 });
          } else if (evt.type === 'executing') {
            const d = evt.data as { node?: string; title?: string };
            if (d.node) onProgress({ type: 'node', nodeId: d.node, nodeName: d.title || d.node });
          } else if (evt.type === 'preview') {
            const d = evt.data as { image?: string };
            if (d.image) onProgress({ type: 'preview', dataUrl: d.image });
          } else if (evt.type === 'warning') {
            const d = evt.data as { message?: string };
            if (d.message) onProgress({ type: 'warning', message: d.message });
          } else if (evt.type === 'images') {
            const d = evt.data as { images?: BzImageInfo[]; final?: boolean };
            if (d.images && d.images.length > 0 && !finalImageLocked) {
              imageInfo = d.images[0];
              if (d.final) finalImageLocked = true;
            }
          } else if (evt.type === 'done') {
            if (!imageInfo) throw new Error('bzComfy: generación completa pero sin imagen');
            return imageInfo;
          } else if (evt.type === 'error') {
            const d = evt.data as { message?: string };
            throw new Error(`bzComfy: ${d.message ?? 'error de generación'}`);
          }
        }
      }
    } finally {
      reader.cancel().catch(() => { /* ya cerrado */ });
    }

    if (imageInfo) return imageInfo;
    throw new Error('bzComfy: el stream SSE terminó inesperadamente sin imagen');
  }

  private async downloadImage(info: BzImageInfo): Promise<Buffer> {
    const qs = new URLSearchParams({
      filename: info.filename,
      subfolder: info.subfolder || '',
      type: info.type || 'output',
    });
    const res = await fetch(`${this.baseUrl}/api/image?${qs}`, {
      headers: { Authorization: `Bearer ${this.apiToken}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`bzComfy: error descargando imagen (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  private async uploadReference(localPath: string): Promise<string> {
    const buffer = fs.readFileSync(localPath);
    const ext = path.extname(localPath) || '.png';
    const filename = `ref_${Date.now()}${ext}`;

    const formData = new FormData();
    const blob = new Blob([buffer], { type: 'image/png' });
    formData.append('image', blob, filename);

    const res = await fetch(`${this.baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiToken}` },
      body: formData,
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(
        `bzComfy: error subiendo imagen de referencia (${res.status}): ${data?.error ?? res.statusText}`,
      );
    }

    const data = (await res.json()) as { name?: string };
    if (!data.name) throw new Error('bzComfy: la respuesta de upload no incluye el nombre del archivo');
    return data.name;
  }
}
