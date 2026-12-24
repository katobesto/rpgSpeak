// Cliente mínimo para un proveedor compatible con la API de OpenAI (chat + visión).
// Solo lo usa el retoque de bzComfy: ni herramientas ni streaming de herramientas.

const stripSlash = (url) => String(url || '').trim().replace(/\/+$/, '');

/** Error con código HTTP: quien llama decide qué devolver al navegador. */
function llmError(message, status = 502) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Convierte el fallo de red de fetch en algo que el usuario pueda leer. */
function networkError(err, baseUrl) {
  if (err?.name === 'TimeoutError') {
    return llmError(`El LLM en ${baseUrl} no ha respondido a tiempo. Prueba otra vez o elige un modelo más rápido.`, 504);
  }
  const cause = err?.cause?.code || err?.code || '';
  const hint = cause === 'ECONNREFUSED' ? ' — no hay nada escuchando ahí'
    : cause === 'ENOTFOUND' ? ' — el nombre no existe'
    : cause ? ` — ${cause}` : '';
  return llmError(`No se pudo conectar con el LLM en ${baseUrl}${hint}`, 502);
}

/** Recorta el cuerpo de un error del proveedor para que quepa en la interfaz. */
function detailOf(text) {
  const raw = String(text || '').trim();
  if (!raw) return 'sin detalle';
  try {
    const body = JSON.parse(raw);
    const message = body?.error?.message ?? body?.message ?? body?.error;
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 300);
  } catch { /* no es JSON */ }
  // Páginas de error de un proxy (Cloudflare y similares): el HTML no dice nada útil
  if (/^\s*<(!doctype|html)/i.test(raw)) {
    const title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim();
    return title ? `${title.slice(0, 200)} (respuesta HTML del proveedor)` : 'respuesta HTML del proveedor';
  }
  return raw.slice(0, 300);
}

function requireBaseUrl(baseUrl) {
  if (!baseUrl || !stripSlash(baseUrl)) {
    throw llmError('Configura la URL del LLM (compatible con OpenAI) en el panel de configuración', 400);
  }
}

/**
 * Una petición al proveedor. La URL se usa tal cual, sin adivinar prefijos: la
 * base (con `/v1` o sin él) es decisión de quien configura, y probar variantes por
 * detrás daría comportamientos distintos según el proveedor.
 */
async function request({ baseUrl, suffix, init, timeoutMs }) {
  const base = stripSlash(baseUrl);
  const url = `${base}${suffix}`;

  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw networkError(err, base);
  }

  const text = await res.text();
  if (!res.ok) {
    // Un 404 casi siempre es la URL: la API de OpenAI vive bajo /v1
    if (res.status === 404) {
      throw llmError(
        `El proveedor no tiene ${url} (404). Si es una API compatible con OpenAI, la URL suele terminar en /v1.`,
        502,
      );
    }
    throw llmError(`LLM ${res.status}: ${detailOf(text)}`, 502);
  }
  return text;
}

/** Lista de ids de modelo del proveedor (`GET {base}/models`). */
export async function listModels({ baseUrl, apiKey }) {
  requireBaseUrl(baseUrl);
  const text = await request({
    baseUrl,
    suffix: '/models',
    init: { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
    timeoutMs: 20_000,
  });

  let data;
  try { data = JSON.parse(text); } catch { throw new Error('La lista de modelos no es JSON válido'); }
  const list = Array.isArray(data?.data) ? data.data
    : Array.isArray(data?.models) ? data.models
      : Array.isArray(data) ? data : [];
  const ids = list
    .map((m) => (typeof m === 'string' ? m : (m?.id ?? m?.name ?? m?.model)))
    .filter((id) => typeof id === 'string' && id.trim());
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

/**
 * Una petición de chat sin streaming. `messages` usa el formato interno
 * `{ role, content, images? }` con las imágenes como data URL.
 * Devuelve el texto de la primera respuesta.
 */
export async function chatCompletion({ baseUrl, apiKey, model, messages, temperature = 0.7, timeoutMs = 180_000 }) {
  requireBaseUrl(baseUrl);
  if (!model || !String(model).trim()) {
    throw llmError('Elige un modelo del LLM en el panel de configuración', 400);
  }

  const text = await request({
    baseUrl,
    suffix: '/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ ...chatBody({ model, messages, temperature }), stream: false }),
    },
    timeoutMs,
  });

  let data;
  try { data = JSON.parse(text); } catch { throw new Error('La respuesta del LLM no es JSON válido'); }
  // `reasoning_content` (modelos con razonamiento) no es la respuesta: solo `content`
  return contentOf(data?.choices?.[0]?.message);
}

/** Cuerpo común de una petición de chat. */
function chatBody({ model, messages, temperature }) {
  return {
    model: String(model).trim(),
    temperature,
    messages: messages.map(({ role, content, images }) => ({
      role,
      content: images?.length
        ? [{ type: 'text', text: content }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
        : content,
    })),
  };
}

/** Texto de un mensaje de respuesta (cadena o partes). */
function contentOf(message) {
  const content = message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((part) => part?.text ?? '').join('').trim();
  return '';
}

/**
 * Lo mismo, pero en streaming: llama a `onThinking` con el razonamiento según llega
 * (los modelos que lo emiten mandan `delta.reasoning_content`) y a `onDelta` con cada
 * trozo de la respuesta. Devuelve el texto completo al terminar.
 * Si el proveedor ignora `stream: true` y contesta JSON, se acepta igual.
 */
export async function chatCompletionStream({
  baseUrl, apiKey, model, messages, temperature = 0.7, timeoutMs = 300_000,
  onThinking, onDelta, signal,
}) {
  requireBaseUrl(baseUrl);
  if (!model || !String(model).trim()) {
    throw llmError('Elige un modelo del LLM en el panel de configuración', 400);
  }

  const base = stripSlash(baseUrl);
  const url = `${base}/chat/completions`;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signals = signal ? AbortSignal.any([timeout, signal]) : timeout;

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ ...chatBody({ model, messages, temperature }), stream: true }),
      signal: signals,
    });
  } catch (err) {
    throw networkError(err, base);
  }

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 404) {
      throw llmError(
        `El proveedor no tiene ${url} (404). Si es una API compatible con OpenAI, la URL suele terminar en /v1.`,
        502,
      );
    }
    throw llmError(`LLM ${res.status}: ${detailOf(text)}`, 502);
  }

  // El proveedor no ha hecho streaming: respuesta JSON de una sola vez
  if (!(res.headers.get('content-type') || '').includes('event-stream')) {
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('La respuesta del LLM no es JSON válido'); }
    const content = contentOf(data?.choices?.[0]?.message);
    if (content) onDelta?.(content);
    return content;
  }

  let full = '';
  let buffer = '';
  const consume = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const payload = trimmed.slice(5).trim();
    if (payload === '[DONE]') return true;
    let chunk;
    try { chunk = JSON.parse(payload); } catch { return false; }
    const delta = chunk?.choices?.[0]?.delta;
    if (!delta) return false;
    // Algunos servidores llaman al razonamiento `reasoning`, no `reasoning_content`
    const thinking = delta.reasoning_content ?? delta.reasoning;
    if (typeof thinking === 'string' && thinking) onThinking?.(thinking);
    if (typeof delta.content === 'string' && delta.content) {
      full += delta.content;
      onDelta?.(delta.content);
    }
    return false;
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (consume(line)) return full.trim();
      }
    }
    if (buffer.trim()) consume(buffer);
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw llmError(`El LLM en ${base} no ha respondido a tiempo. Prueba otra vez o elige un modelo más rápido.`, 504);
    }
    throw err;
  } finally {
    reader.cancel().catch(() => {});
  }

  return full.trim();
}
