import type { ImageGenOptions } from '@rpgspeak/shared';

/** Cada proveedor usa las opciones que entiende e ignora el resto. */
export interface ImageGenRequest extends ImageGenOptions {
  prompt: string;
  /** Al abortar, el proveedor deja de esperar y, si puede, cancela el trabajo remoto. */
  signal?: AbortSignal;
}

export interface ImageGenResult {
  buffer: Buffer;
  filename: string;
}

export type ImageProgressEvent =
  | { type: 'progress'; value: number; max: number }
  | { type: 'node'; nodeId: string; nodeName: string }
  | { type: 'preview'; dataUrl: string }
  | { type: 'warning'; message: string };

export interface ImageProvider {
  /** Whether this provider supports FaceID / reference-image generation. */
  readonly supportsReference: boolean;
  /** Si el workflow (o el predeterminado) tiene entrada de imagen. Sin implementar = sí. */
  workflowAcceptsReference?(workflowName?: string): Promise<boolean>;
  generate(req: ImageGenRequest): Promise<ImageGenResult>;
  /** onProgress is optional — providers/callers that don't need live progress can omit it. */
  generateWithReference?(req: ImageGenRequest & { referenceImagePath: string }, onProgress?: (evt: ImageProgressEvent) => void): Promise<ImageGenResult>;
  /** Optional: stream progress events during generation. */
  generateWithProgress?(req: ImageGenRequest, onProgress: (evt: ImageProgressEvent) => void): Promise<ImageGenResult>;
}
