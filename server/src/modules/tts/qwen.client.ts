import { Readable } from 'node:stream';
import type { TtsVoice } from '@rpgspeak/shared';

// ─── Qwen TTS local ───────────────────────────────────────────────────────────
//
// Servicio opcional (qwen-tts/server.py, solo Mac con Apple Silicon). Si no está
// arrancado, sus voces no aparecen en el catálogo y Edge sigue funcionando igual.

const QWEN_TTS_URL = (process.env.QWEN_TTS_URL ?? 'http://127.0.0.1:8021').replace(/\/$/, '');

export const QWEN_VOICE_PREFIX = 'qwen_';

export class QwenTtsError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

/** Voces locales disponibles; lista vacía si el servicio no responde. */
export async function listQwenVoices(): Promise<(TtsVoice & { available: boolean })[]> {
  try {
    const resp = await fetch(`${QWEN_TTS_URL}/voices`, { signal: AbortSignal.timeout(1500) });
    if (!resp.ok) return [];
    const voices = (await resp.json()) as Omit<TtsVoice, 'type' | 'available'>[];
    return voices.map((v) => ({ ...v, type: 'local' as const, available: true }));
  } catch {
    return [];
  }
}

/** MP3 en streaming. Abortar `signal` detiene también la generación en la GPU. */
export async function synthesizeQwen(
  params: { text: string; voiceId: string; speed: number; temperature: number },
  signal: AbortSignal,
): Promise<Readable> {
  let resp: Response;
  try {
    resp = await fetch(`${QWEN_TTS_URL}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: params.text,
        voice_id: params.voiceId,
        speed: params.speed,
        temperature: params.temperature,
      }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new QwenTtsError('El servicio de voces locales (Qwen) no está arrancado', 503);
  }
  if (!resp.ok || !resp.body) {
    const body = (await resp.json().catch(() => ({}))) as { detail?: unknown };
    const detail = typeof body.detail === 'string' ? body.detail : `error ${resp.status}`;
    throw new QwenTtsError(detail, resp.status >= 400 ? resp.status : 502);
  }
  return Readable.fromWeb(resp.body as Parameters<typeof Readable.fromWeb>[0]);
}
