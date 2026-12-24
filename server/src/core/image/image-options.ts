import { z } from 'zod';
import type { ImageGenOptions } from '@rpgspeak/shared';
import type { ImageGenRequest, ImageGenResult, ImageProgressEvent, ImageProvider } from './image-provider.interface.js';

/** Opciones de imagen que llegan del cliente. Las comparten todas las rutas de
 *  generación para que ninguna se deje campos por el camino. */
export const imageOptionsSchema = z.object({
  workflowName:        z.string().min(1).optional(),
  negativePrompt:      z.string().max(4000).optional(),
  loraName:            z.string().optional(),
  loraStrength:        z.number().min(0).max(2).optional(),
  powerLoraUpdates:    z.array(z.object({
    key:      z.string(),
    on:       z.boolean(),
    strength: z.number().optional(),
  })).optional(),
  baseModel:           z.string().optional(),
  megapixel:           z.string().optional(),
  aspectRatio:         z.string().optional(),
  width:               z.number().int().positive().max(4096).optional(),
  height:              z.number().int().positive().max(4096).optional(),
  samplerSteps:        z.number().int().min(1).max(150).optional(),
  seed:                z.number().int().min(0).optional(),
  upscalerResolution:  z.number().int().positive().optional(),
  grainIntensity:      z.number().min(0).max(1).optional(),
  finalGrainIntensity: z.number().min(0).max(1).optional(),
}) satisfies z.ZodType<ImageGenOptions>;

/** Genera con imagen de referencia si el proveedor y el workflow la admiten; si no,
 *  solo con texto. `referenceUsed` permite avisar en vez de fingir que se usó. */
export async function generateWithOptionalReference(
  provider: ImageProvider,
  req: ImageGenRequest,
  referenceImagePath: string | null,
  onProgress?: (evt: ImageProgressEvent) => void,
): Promise<ImageGenResult & { referenceUsed: boolean }> {
  const useReference = !!referenceImagePath
    && provider.supportsReference
    && !!provider.generateWithReference
    && (await provider.workflowAcceptsReference?.(req.workflowName) ?? true);

  if (useReference) {
    const result = await provider.generateWithReference!({ ...req, referenceImagePath: referenceImagePath! }, onProgress);
    return { ...result, referenceUsed: true };
  }
  const result = provider.generateWithProgress && onProgress
    ? await provider.generateWithProgress(req, onProgress)
    : await provider.generate(req);
  return { ...result, referenceUsed: false };
}
