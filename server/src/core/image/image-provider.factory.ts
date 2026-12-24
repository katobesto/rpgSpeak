import type { AppSettings } from '@rpgspeak/shared';
import type { ImageProvider } from './image-provider.interface.js';
import { assertNoSexualizedMinors } from './minor-safety.js';
import { ComfyUiImageProvider }     from './providers/comfyui.image-provider.js';
import { PollinationsImageProvider } from './providers/pollinations.image-provider.js';
import { GeminiImageProvider }      from './providers/gemini.image-provider.js';
import { FalImageProvider }         from './providers/fal.image-provider.js';
import { BzComfyImageProvider }     from './providers/bzcomfy.image-provider.js';

/** Todas las imágenes se piden a través de este proveedor: revisa aquí cada prompt, venga
 *  del LLM o escrito a mano, antes de que salga hacia el generador. */
export function guardPrompts(provider: ImageProvider): ImageProvider {
  return new Proxy(provider, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        for (const arg of args) {
          const prompt = typeof arg === 'string' ? arg : (arg as { prompt?: unknown } | null | undefined)?.prompt;
          if (typeof prompt === 'string') assertNoSexualizedMinors(prompt);
        }
        return value.apply(target, args);
      };
    },
  });
}

export function createImageProvider(settings: AppSettings): ImageProvider {
  return guardPrompts(selectImageProvider(settings));
}

function selectImageProvider(settings: AppSettings): ImageProvider {
  const provider = settings.imageProvider ?? 'comfyui';

  switch (provider) {
    case 'pollinations':
      return new PollinationsImageProvider(settings.pollinationsModel ?? undefined);

    case 'gemini':
      return new GeminiImageProvider(
        settings.imageProviderApiKey ?? '',
        settings.geminiModel ?? undefined,
      );

    case 'fal':
      return new FalImageProvider(
        settings.imageProviderApiKey ?? '',
        settings.falModel ?? undefined,
      );

    case 'bzcomfy':
      return new BzComfyImageProvider(
        settings.bzComfyUrl || 'https://bzcomfy.javierbenzo.com',
        settings.bzComfyApiToken ?? '',
        settings.bzComfyWorkflow || 'image_z_image_turbo',
      );

    case 'comfyui':
    default:
      return new ComfyUiImageProvider(
        settings.comfyUiUrl ?? 'http://127.0.0.1:8001',
        settings.comfyUiCfClientId ?? undefined,
        settings.comfyUiCfClientSecret ?? undefined,
      );
  }
}
