import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { TtsVoice } from '@rpgspeak/shared';
import { requireAdmin } from '../../middleware/auth.js';
import {
  getQwenConfig, listQwenVoices, saveQwenConfig, synthesizeQwen, QwenTtsError, QWEN_VOICE_PREFIX,
} from './qwen.client.js';

// ─── Catálogo de voces ────────────────────────────────────────────────────────
//
// El catálogo es DINÁMICO: se consulta la lista de voces que Microsoft expone en
// el Read Aloud API (speech.platform.bing.com) y se filtra a español. Antes se
// servía una lista fija y resultó que varias de sus voces (Irene, Triana, Abril,
// Estrella, Laia, Vera, Saúl, Candela y las «MultilingualNeural») YA NO existen
// en el endpoint — Microsoft las retiró — y el servidor respondía al WebSocket
// cerrando el stream sin audio («no turn.end received»). El cliente mostraba
// «sin ejemplo» en esas tarjetas: eran voces muertas.

/** Locales de español que se consideran «españoles/latinos» para este catálogo. */
const SPANISH_LOCALES = new Set([
  'es-AR', 'es-BO', 'es-CL', 'es-CO', 'es-CR', 'es-CU', 'es-DO', 'es-EC', 'es-SV',
  'es-GQ', 'es-GT', 'es-HN', 'es-MX', 'es-NI', 'es-PA', 'es-PY', 'es-PE', 'es-PR',
  'es-ES', 'es-US', 'es-UY', 'es-VE',
]);

/** Nombre legible del país/territorio a partir del locale. */
const LOCALE_REGION: Record<string, string> = {
  'es-AR': 'argentino', 'es-BO': 'boliviano', 'es-CL': 'chileno', 'es-CO': 'colombiano',
  'es-CR': 'costarricense', 'es-CU': 'cubano', 'es-DO': 'dominicano', 'es-EC': 'ecuatoriano',
  'es-SV': 'salvadoreño', 'es-GQ': 'ecuatoguineano', 'es-GT': 'guatemalteco',
  'es-HN': 'hondureño', 'es-MX': 'mexicano', 'es-NI': 'nicaragüense', 'es-PA': 'panameño',
  'es-PY': 'paraguayo', 'es-PE': 'peruano', 'es-PR': 'puertorriqueño', 'es-ES': 'español',
  'es-US': 'americano (EE. UU.)', 'es-UY': 'uruguayo', 'es-VE': 'venezolano',
};

interface EdgeVoice {
  ShortName: string;
  Locale: string;
  Gender: string;
  FriendlyName: string;
  Status?: string;
}

/**
 * Ids estables y legibles para las voces que el proyecto ya usaba, de modo que
 * una preferencia guardada (`ttsSettings.defaultVoiceId`) no se quede huérfana
 * cuando el catálogo pasa a ser dinámico. Las voces nuevas caen al id generado
 * a partir del ShortName.
 */
const LEGACY_VOICE_IDS: Record<string, string> = {
  'es-ES-ElviraNeural': 'edge_elvira',
  'es-ES-IreneNeural': 'edge_irene',
  'es-ES-TrianaNeural': 'edge_triana',
  'es-ES-AbrilNeural': 'edge_abril',
  'es-ES-EstrellaNeural': 'edge_estrella',
  'es-ES-LaiaNeural': 'edge_laia',
  'es-ES-VeraNeural': 'edge_vera',
  'es-ES-XimenaNeural': 'edge_ximena',
  'es-ES-ArabellaNeural': 'edge_arabella',
  'es-ES-IsidoraNeural': 'edge_isidora',
  'es-ES-AlvaroNeural': 'edge_alvaro',
  'es-ES-SaulNeural': 'edge_saul',
  'es-MX-DaliaNeural': 'edge_dalia',
  'es-MX-CandelaNeural': 'edge_candela',
  'es-MX-JorgeNeural': 'edge_jorge_mx',
  'es-AR-ElenaNeural': 'edge_elena_ar',
  'es-AR-TomasNeural': 'edge_tomas_ar',
  'es-CO-SalomeNeural': 'edge_salome',
  'es-CO-GonzaloNeural': 'edge_gonzalo',
  'es-US-PalomaNeural': 'edge_paloma',
};

/** Id estable a partir del ShortName: conserva los ids legacy y genera el resto. */
function voiceIdFor(shortName: string): string {
  const legacy = LEGACY_VOICE_IDS[shortName];
  if (legacy) return legacy;
  const bare = shortName.replace(/Neural$/, '');
  const parts = bare.split('-');
  const name = parts.length > 2 ? parts[2] : parts[1] ?? parts[0];
  return 'edge_' + name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
}

/** Nombres sin acento que conviene reescribir con tilde al presentarlos. */
const NAME_ACCENTS: Record<string, string> = {
  Salome: 'Salomé', Tomas: 'Tomás', Saul: 'Saúl', Maria: 'María', Jesus: 'Jesús',
};

/** Nombre presentable sin el prefijo de locale: «es-ES-ElviraNeural» → «Elvira». */
function voiceNameFor(shortName: string): string {
  const bare = shortName.replace(/Neural$/, '');
  const parts = bare.split('-');
  const name = parts.length > 2 ? parts[2] : parts[1] ?? parts[0];
  return NAME_ACCENTS[name] ?? name;
}

function describeVoice(voice: EdgeVoice, multilingual: boolean): string {
  const gender = voice.Gender === 'Male' ? 'masculina' : 'femenina';
  const region = LOCALE_REGION[voice.Locale] ?? voice.Locale;
  return multilingual
    ? `Voz neural ${gender} multilingüe, acento ${region} (Microsoft)`
    : `Voz neural ${gender}, acento ${region} (Microsoft)`;
}

// ─── Catálogo en memoria (TTL) ───────────────────────────────────────────────

interface CatalogEntry {
  id: string;
  name: string;
  gender: 'male' | 'female';
  description: string;
  type: 'cloud';
  available: boolean;
  locale: string;
  shortName: string;
}

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000; // 6 h: la lista de Microsoft cambia muy de vez en cuando
let catalogCache: { at: number; entries: CatalogEntry[] } | null = null;

/**
 * Lista las voces en español disponibles de verdad en el Read Aloud API.
 * Solo voces «Neural» con Status GA/Preview: las voces estándar antiguas no
 * están en este endpoint y el WebSocket las rechaza sin audio.
 */
async function loadSpanishVoiceCatalog(): Promise<CatalogEntry[]> {
  const tts = new MsEdgeTTS();
  const raw = (await tts.getVoices()) as EdgeVoice[];
  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (!v?.ShortName || !/^es-/.test(v.ShortName)) continue;
    if (!/Neural$/.test(v.ShortName)) continue;
    if (v.Status && v.Status !== 'GA' && v.Status !== 'Preview') continue;
    const locale = v.Locale || v.ShortName.split('-').slice(0, 2).join('-');
    if (!SPANISH_LOCALES.has(locale)) continue;
    const id = voiceIdFor(v.ShortName);
    if (seen.has(id)) continue;
    seen.add(id);
    entries.push({
      id,
      name: voiceNameFor(v.ShortName),
      gender: v.Gender === 'Male' ? 'male' : 'female',
      description: describeVoice(v, /Multilingual/.test(v.ShortName)),
      type: 'cloud',
      available: true,
      locale,
      shortName: v.ShortName,
    });
  }
  // Estables primero: España y México; luego el resto por locale y nombre.
  const order = (e: CatalogEntry) => (e.locale === 'es-ES' ? 0 : e.locale === 'es-MX' ? 1 : 2);
  entries.sort((a, b) => order(a) - order(b) || a.locale.localeCompare(b.locale) || a.name.localeCompare(b.name));
  return entries;
}

/** Respaldo mínimo (voces verificadas que funcionan) para el caso sin red y sin copia previa. */
const FALLBACK_ENTRIES: CatalogEntry[] = [
  'es-ES-ElviraNeural', 'es-ES-AlvaroNeural', 'es-MX-DaliaNeural', 'es-MX-JorgeNeural',
  'es-AR-ElenaNeural', 'es-AR-TomasNeural', 'es-CO-SalomeNeural', 'es-CO-GonzaloNeural',
  'es-US-PalomaNeural',
].map((shortName) => {
  const locale = shortName.split('-').slice(0, 2).join('-');
  return {
    id: voiceIdFor(shortName),
    name: voiceNameFor(shortName),
    gender: /Alvaro|Jorge|Tomas|Gonzalo/.test(shortName) ? ('male' as const) : ('female' as const),
    description: `Voz neural, acento ${LOCALE_REGION[locale] ?? 'español'} (Microsoft)`,
    type: 'cloud' as const,
    available: true,
    locale,
    shortName,
  };
});

/** Catálogo vivo; si la consulta falla y hay copia previa, la reutiliza. */
async function getVoiceCatalog(app: { log: { warn: (msg: string, ...args: unknown[]) => void } }): Promise<CatalogEntry[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.entries;
  try {
    const entries = await loadSpanishVoiceCatalog();
    if (entries.length > 0) {
      catalogCache = { at: Date.now(), entries };
      return entries;
    }
    app.log.warn('[tts] el catálogo de voces devolvió 0 voces en español; se mantiene la copia previa');
  } catch (err) {
    app.log.warn('[tts] no se pudo consultar el catálogo de voces de Edge: %s', err instanceof Error ? err.message : String(err));
  }
  if (catalogCache) return catalogCache.entries;
  return FALLBACK_ENTRIES;
}

// ─── Text preprocessing ───────────────────────────────────────────────────────

function cleanText(text: string): string {
  // Speaker labels: **Natasha:** text → "Natasha dice, text"
  text = text.replace(/\*\*([^*:\n]{1,50}):\*\*\s*\n?/g, '$1 dice, ');
  text = text.replace(/^([A-ZÁÉÍÓÚÜÑ][a-záéíóúüñ]{0,29}(?:\s+[A-ZÁÉÍÓÚÜÑ][a-záéíóúüñ]{0,29}){0,3}):\s+/gm, '$1 dice, ');
  // Markdown removal
  text = text.replace(/```[\s\S]*?```/g, '');
  text = text.replace(/`[^`]+`/g, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/_([^_]+)_/g, '$1');
  text = text.replace(/^#{1,6}\s+/gm, '');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/^[-*+]\s+/gm, '');
  text = text.replace(/^\d+\.\s+/gm, '');
  text = text.replace(/^[\s]*[-_*]{3,}[\s]*$/gm, '');
  text = text.replace(/^\s*\([^)]{1,300}\)\s*/gm, '');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

// ─── Synthesis ────────────────────────────────────────────────────────────────

async function synthesize(edgeVoiceId: string, text: string, speed: number): Promise<Buffer> {
  // Convert speed (0.5–2.0) to Edge TTS rate string ("+20%", "-30%", etc.)
  const ratePct = Math.round((speed - 1.0) * 100);
  const rateStr = ratePct >= 0 ? `+${ratePct}%` : `${ratePct}%`;

  const tts = new MsEdgeTTS();
  await tts.setMetadata(edgeVoiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const { audioStream } = tts.toStream(text, { rate: rateStr });
    audioStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    audioStream.on('end', () => {
      const result = Buffer.concat(chunks);
      if (result.length === 0) reject(new Error('Edge TTS no devolvió audio'));
      else resolve(result);
    });
    audioStream.on('error', reject);
  });
}

const qwenConfigSchema = z.object({
  // «voz.midominio.com» a secas también vale.
  url: z.string().trim().max(500)
    .transform((u) => (u && !/^[a-z]+:\/\//i.test(u) ? `https://${u}` : u).replace(/\/+$/, ''))
    .refine((u) => {
      if (!u) return true;
      try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; }
    }, 'La URL no es válida'),
  token: z.string().trim().max(500).regex(/^[\x21-\x7e]*$/, 'La clave contiene caracteres no válidos').optional(),
});

// ─── Routes ──────────────────────────────────────────────────────────────────

export const ttsRoutes: FastifyPluginAsync = async (app) => {
  // GET /api/tts/status
  app.get('/status', async (_req, reply) => {
    return reply.send({ online: true, modelLoaded: true, modelLoading: false, device: 'cloud' });
  });

  // GET /api/tts/voices — voces locales (Qwen, si está arrancado) + catálogo dinámico de Edge
  app.get('/voices', async (_req, reply) => {
    const [local, entries] = await Promise.all([listQwenVoices(), getVoiceCatalog(app)]);
    const voices: (TtsVoice & { available: boolean })[] = entries.map((v) => ({
      id: v.id,
      name: v.name,
      gender: v.gender,
      description: v.description,
      type: 'cloud' as const,
      available: true,
      locale: v.locale,
      shortName: v.shortName,
    }));
    return reply.send({ success: true, data: [...local, ...voices] });
  });

  // GET/POST /api/tts/qwen-config — conexión con las voces locales (solo admin)
  app.get('/qwen-config', { preHandler: requireAdmin }, async () => ({ success: true, data: await getQwenConfig() }));

  app.post('/qwen-config', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = qwenConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ success: false, message: parsed.error.issues.map((i) => i.message).join('; ') });
    }
    saveQwenConfig(parsed.data);
    return { success: true, data: await getQwenConfig() };
  });

  // POST /api/tts/synthesize
  app.post('/synthesize', async (req, reply) => {
    const parsed = z.object({
      text:        z.string().min(1).max(12000),
      voiceId:     z.string().default('edge_elvira'),
      speed:       z.number().min(0.5).max(2.0).default(1.0),
      temperature: z.number().min(0.1).max(1.0).default(0.7),
    }).safeParse(req.body);

    if (!parsed.success) {
      return reply.status(400).send({ success: false, error: parsed.error.message });
    }

    const { text, voiceId, speed, temperature } = parsed.data;

    if (voiceId.startsWith(QWEN_VOICE_PREFIX)) {
      const clean = cleanText(text);
      if (!clean) {
        return reply.status(400).send({ success: false, error: 'El texto está vacío después de limpiar' });
      }
      // Si el cliente se va (stop, cambio de mensaje), se cancela también la GPU.
      const abort = new AbortController();
      reply.raw.on('close', () => { if (!reply.raw.writableFinished) abort.abort(); });
      try {
        const audio = await synthesizeQwen({ text: clean, voiceId, speed, temperature }, abort.signal);
        return reply.header('Content-Type', 'audio/mpeg').header('Cache-Control', 'no-store').send(audio);
      } catch (err) {
        if (abort.signal.aborted) return reply;
        const msg = err instanceof Error ? err.message : String(err);
        app.log.error('[tts] qwen: %s', msg);
        return reply.status(err instanceof QwenTtsError ? err.statusCode : 500).send({ success: false, error: msg });
      }
    }

    const entries = await getVoiceCatalog(app);
    const voice = entries.find((v) => v.id === voiceId);
    if (!voice) {
      return reply.status(404).send({ success: false, error: `Voz '${voiceId}' no encontrada` });
    }

    const clean = cleanText(text);
    if (!clean) {
      return reply.status(400).send({ success: false, error: 'El texto está vacío después de limpiar' });
    }

    try {
      const audio = await synthesize(voice.shortName, clean, speed);
      return reply
        .header('Content-Type', 'audio/mpeg')
        .header('Content-Length', String(audio.length))
        .send(audio);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      app.log.error('[tts] synthesis error: %s', msg);
      return reply.status(500).send({ success: false, error: `Error en síntesis: ${msg}` });
    }
  });

  // POST /api/tts/voices/download — kept for API compatibility, no-op for cloud voices
  app.post('/voices/download', async (_req, reply) => {
    return reply.send({ success: true, message: 'Las voces Edge TTS son cloud — no requieren descarga.' });
  });
};