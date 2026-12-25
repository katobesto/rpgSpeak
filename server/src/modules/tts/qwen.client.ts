import { Readable } from 'node:stream';
import type { QwenTtsConfig, TtsVoice } from '@rpgspeak/shared';
import { SettingsService } from '../settings/settings.service.js';

// ─── Voces locales (Qwen TTS) ─────────────────────────────────────────────────
//
// Servicio opcional (proyecto qwen-voice, solo Mac con Apple Silicon), en este
// equipo o al otro lado de un túnel. La URL y la clave se configuran en
// Ajustes → Voz / TTS. Si no responde, sus voces no aparecen y Edge sigue igual.

export const QWEN_VOICE_PREFIX = 'qwen_';

const DEFAULT_URL = process.env.QWEN_TTS_URL || 'http://127.0.0.1:8021';
const settings = new SettingsService();

export class QwenTtsError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

function connection(): { url: string; token: string } {
  const saved = settings.getQwenTts();
  return { url: saved.url || DEFAULT_URL, token: saved.token };
}

async function call(path: string, init: RequestInit): Promise<Response> {
  const { url, token } = connection();
  const signal = init.signal;
  let resp: Response;
  try {
    resp = await fetch(url + path, {
      ...init,
      // Seguir una redirección podría acabar entregando la clave a otro sitio.
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } catch (err) {
    if (signal?.aborted && (signal.reason as Error | undefined)?.name !== 'TimeoutError') throw err;
    throw new QwenTtsError('El servicio de voces locales no responde: comprueba que está arrancado en el Mac', 503);
  }
  if (resp.ok) return resp;

  const body = (await resp.json().catch(() => null)) as { detail?: unknown } | null;
  const detail = typeof body?.detail === 'string' ? body.detail : null;
  // 424 y no el código original: un 401 cerraría la sesión de rpgSpeak y
  // Cloudflare sustituye el cuerpo de los 502 (igual que con bzComfy).
  if (detail) throw new QwenTtsError(detail, [400, 404].includes(resp.status) ? resp.status : 424);
  if (resp.status >= 500) {
    throw new QwenTtsError(`El túnel responde (${resp.status}), pero el servicio de voz no: ¿está arrancado en el Mac?`, 424);
  }
  throw new QwenTtsError(`${url} responde (${resp.status}), pero no es el servicio de voz`, 424);
}

async function fetchVoices(): Promise<(TtsVoice & { available: boolean })[]> {
  const resp = await call('/voices', { signal: AbortSignal.timeout(4000) });
  const voices = (await resp.json().catch(() => null)) as Omit<TtsVoice, 'type' | 'available'>[] | null;
  if (!Array.isArray(voices) || !voices.every((v) => v?.id?.startsWith(QWEN_VOICE_PREFIX))) {
    throw new QwenTtsError(`${connection().url} responde, pero no es el servicio de voz`, 424);
  }
  return voices.map((v) => ({ ...v, type: 'local' as const, available: true }));
}

/** Voces locales disponibles; lista vacía si el servicio no responde. */
export async function listQwenVoices(): Promise<(TtsVoice & { available: boolean })[]> {
  return fetchVoices().catch(() => []);
}

/** Configuración visible para el administrador, con la conexión probada. Nunca incluye la clave. */
export async function getQwenConfig(): Promise<QwenTtsConfig> {
  const { url, token } = connection();
  const base = { url, hasToken: token !== '' };
  try {
    return { ...base, connected: true, voiceCount: (await fetchVoices()).length };
  } catch (err) {
    return { ...base, connected: false, voiceCount: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/** `token` sin definir conserva la clave guardada; vacío la borra. */
export function saveQwenConfig(input: { url: string; token?: string }): void {
  settings.setQwenTts({ url: input.url, token: input.token ?? settings.getQwenTts().token });
}

/** MP3 en streaming. Abortar `signal` detiene también la generación en la GPU. */
export async function synthesizeQwen(
  params: { text: string; voiceId: string; speed: number; temperature: number },
  signal: AbortSignal,
): Promise<Readable> {
  const resp = await call('/synthesize', {
    method: 'POST',
    body: JSON.stringify({
      text: params.text,
      voice_id: params.voiceId,
      speed: params.speed,
      temperature: params.temperature,
    }),
    signal,
  });
  if (!resp.body || !resp.headers.get('content-type')?.startsWith('audio/')) {
    throw new QwenTtsError('La dirección configurada responde, pero no es el servicio de voz', 424);
  }
  return Readable.fromWeb(resp.body as Parameters<typeof Readable.fromWeb>[0]);
}
