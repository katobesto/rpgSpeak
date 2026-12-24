import express from 'express'
import WebSocket from 'ws'
import multer from 'multer'
import { readdir, readFile, writeFile, access } from 'fs/promises'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'
import * as Users from './users.js'
import { chatCompletionStream, listModels } from './llm.js'
import { RetouchError, runRetouchTurn, validateRetouchInput } from './retouch-chat.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number(process.env.PORT) || 2500
const WORKFLOWS_DIR = path.resolve(__dirname, '../data/comfy-workflows')
const CONFIG_FILE   = path.join(__dirname, 'config.json')

// Runtime config — loaded from disk, editable via PUT /api/config, saved on change
const config = {
  comfyUrl:      process.env.COMFY_URL || 'http://127.0.0.1:8188',
  comfyDir:      '',
  comfyStartCmd: 'python main.py --preview-method latent2rgb',
  apiToken:      process.env.BZCOMFY_TOKEN || '',
  // LLM compatible con la API de OpenAI: lo usa la ventana de «Retocar»
  llmUrl:        process.env.BZCOMFY_LLM_URL   || '',
  llmApiKey:     process.env.BZCOMFY_LLM_KEY   || '',
  llmModel:      process.env.BZCOMFY_LLM_MODEL || '',
}

async function persistConfig() {
  try { await writeFile(CONFIG_FILE, JSON.stringify(config, null, 2)) } catch {}
}

// Load saved config (overrides defaults, but env var still takes precedence for comfyUrl)
try {
  const saved = JSON.parse(await readFile(CONFIG_FILE, 'utf-8'))
  if (saved.comfyUrl)      config.comfyUrl      = saved.comfyUrl
  if (saved.comfyDir)      config.comfyDir      = saved.comfyDir
  if (saved.comfyStartCmd) config.comfyStartCmd = saved.comfyStartCmd
  if (saved.apiToken != null) config.apiToken   = saved.apiToken
  if (saved.llmUrl)           config.llmUrl     = saved.llmUrl
  if (saved.llmApiKey != null) config.llmApiKey = saved.llmApiKey
  if (saved.llmModel)         config.llmModel   = saved.llmModel
} catch {}

const app = express()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } })
app.use(express.json({ limit: '50mb' }))

// ── Sesiones de usuario en memoria ───────────────────────────────────────────
// Map<token, { userId, username, role, expiresAt }>
const sessions = new Map()
const SESSION_TTL_MS = 24 * 60 * 60 * 1000   // 24 horas

function createSession(user) {
  const token = randomUUID()
  sessions.set(token, {
    userId:    user.id,
    username:  user.username,
    role:      user.role,
    expiresAt: Date.now() + SESSION_TTL_MS,
  })
  return token
}

function getSession(token) {
  if (!token) return null
  const s = sessions.get(token)
  if (!s) return null
  if (Date.now() > s.expiresAt) { sessions.delete(token); return null }
  return s
}

// ── Archivos estáticos (web UI) — sin auth, siempre accesible ────────────────
app.use(express.static(path.join(__dirname, 'public')))

// ── CORS — solo *.javierbenzo.com puede llamar desde el navegador ─────────────
app.use((req, res, next) => {
  const origin = req.headers.origin || ''
  if (origin && (origin.endsWith('.javierbenzo.com') || origin === 'https://javierbenzo.com')) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, CF-Access-Client-Id, CF-Access-Client-Secret')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

// ── Auth — rutas /api/* y la raíz / ──────────────────────────────────────────
// Acepta dos tipos de credenciales:
//   1. Sesión de usuario: Bearer <session-token> (navegador tras login)
//   2. API token estático: Bearer <apiToken> (rpgSpeak / machine-to-machine)
// Sin credenciales en /api → 401 JSON
// Sin credenciales en / (navegador) → redirect a /login.html
function requireAuth(req, res, next) {
  // Token puede venir de:
  //   - Header Authorization: Bearer <token>  (fetch normal)
  //   - Query param ?token=<token>            (EventSource/SSE, que no soporta headers)
  const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  const authQuery  = (req.query.token || '').trim()
  const auth       = authHeader || authQuery

  // 1. Sesión de usuario válida
  const session = getSession(auth)
  if (session) { req.session = session; return next() }

  // 2. API token estático (para rpgSpeak)
  if (config.apiToken && auth === config.apiToken) {
    req.session = { userId: 'api', username: 'api', role: 'api' }
    return next()
  }

  // No autenticado
  if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
    return res.status(401).json({ error: 'No autenticado' })
  }
  // Redirigir navegador a login
  return res.redirect('/login.html')
}

// Rutas públicas (no requieren auth)
const PUBLIC_PATHS = ['/login.html', '/auth/login']

app.use((req, res, next) => {
  if (PUBLIC_PATHS.includes(req.path)) return next()
  if (req.path.startsWith('/login') || req.path === '/favicon.ico') return next()

  // El endpoint SSE de progreso es semi-público: el UUID del promptId
  // ya actúa como credencial (solo obtenible tras un generate autenticado)
  if (req.path.startsWith('/api/progress/')) return next()

  requireAuth(req, res, next)
})

// ── Rutas de autenticación ────────────────────────────────────────────────────

app.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {}
  if (!username || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' })
  }
  const user = Users.authenticate(username, password)
  if (!user) return res.status(401).json({ error: 'Credenciales incorrectas' })

  const token = createSession(user)
  res.json({ token, username: user.username, role: user.role, mustChangePassword: user.mustChangePassword })
})

app.post('/auth/logout', (req, res) => {
  const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  sessions.delete(auth)
  res.json({ ok: true })
})

app.get('/auth/me', (req, res) => {
  res.json({ username: req.session.username, role: req.session.role })
})

app.post('/auth/change-password', (req, res) => {
  if (!req.session?.userId || req.session.userId === 'api') {
    return res.status(403).json({ error: 'No permitido' })
  }
  const { password } = req.body || {}
  if (!password || password.length < 6) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' })
  }
  try {
    Users.updateUser(req.session.userId, { password, mustChangePassword: false })
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── Rutas de gestión de usuarios (solo admin) ─────────────────────────────────

function requireAdmin(req, res, next) {
  if (req.session?.role !== 'admin') {
    return res.status(403).json({ error: 'Solo administradores' })
  }
  next()
}

app.get('/api/users', requireAdmin, (_req, res) => {
  res.json(Users.listUsers())
})

app.post('/api/users', requireAdmin, (req, res) => {
  const { username, password, role = 'user' } = req.body || {}
  if (!username || !password) {
    return res.status(400).json({ error: 'username y password requeridos' })
  }
  try {
    const user = Users.createUser(username, password, role)
    res.status(201).json(user)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.put('/api/users/:id', requireAdmin, (req, res) => {
  const { username, password, role, mustChangePassword } = req.body || {}
  try {
    const user = Users.updateUser(req.params.id, { username, password, role, mustChangePassword })
    res.json(user)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  try {
    Users.deleteUser(req.params.id)
    res.status(204).end()
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// promptId -> { events[], listeners Set, nodeMap {}, ws, finished }
const genSessions = new Map()

// Margen para que un cliente que se reconecta aún pueda leer el resultado.
const FINISHED_SESSION_TTL_MS = 5 * 60 * 1000

// Añade un evento a la sesión y lo reenvía. De las previews solo se guarda la última:
// son imágenes en base64 y retenerlas todas hacía crecer la memoria sin límite.
function pushEvent(promptId, session, type, data) {
  if (session.finished) return
  const event = { type, data }
  if (type === 'preview') session.events = session.events.filter(e => e.type !== 'preview')
  session.events.push(event)
  for (const fn of session.listeners) fn(event)
  if (type === 'done' || type === 'error') {
    session.finished = true
    session.events = session.events.filter(e => e.type !== 'preview')
    session.ws?.close()
    setTimeout(() => genSessions.delete(promptId), FINISHED_SESSION_TTL_MS).unref()
  }
}

// Cancela solo ese prompt: lo quita de la cola o lo interrumpe si se está ejecutando.
async function cancelPrompt(promptId, session) {
  const post = (route, body) => fetch(`${config.comfyUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  await post('/queue', { delete: [promptId] })
  const queue = await (await fetch(`${config.comfyUrl}/queue`)).json()
  // Las versiones antiguas de ComfyUI ignoran prompt_id e interrumpen lo que haya en
  // curso, así que solo se llama si lo que se ejecuta es de verdad este prompt.
  if ((queue.queue_running ?? []).some(item => item[1] === promptId)) {
    await post('/interrupt', { prompt_id: promptId })
  }
  pushEvent(promptId, session, 'error', { message: 'Generación cancelada', cancelled: true })
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function comfyWsUrl(clientId) {
  return config.comfyUrl.replace(/^http/, 'ws') + `/ws?clientId=${clientId}`
}

// Follow a node reference chain to find a CLIPTextEncode node.
// Stops at ConditioningZeroOut (empty unconditional negative — no real prompt).
function resolveToTextEncode(workflow, nodeId, visited = new Set()) {
  if (!nodeId || visited.has(nodeId) || !workflow[nodeId]) return null
  visited.add(nodeId)
  const node = workflow[nodeId]
  if (node.class_type === 'CLIPTextEncode') return nodeId
  if (node.class_type === 'ConditioningZeroOut') return null
  for (const key of ['conditioning', 'cond', 'positive']) {
    if (Array.isArray(node.inputs?.[key])) {
      const result = resolveToTextEncode(workflow, node.inputs[key][0], visited)
      if (result) return result
    }
  }
  return null
}

function detectPromptNodes(workflow, meta) {
  if (meta?.promptNodeId) {
    return { positiveNodeId: meta.promptNodeId, negativeNodeId: meta.negativeNodeId ?? null }
  }
  const SAMPLER_TYPES = new Set(['KSampler', 'KSamplerAdvanced', 'SamplerCustom'])
  for (const node of Object.values(workflow)) {
    if (!SAMPLER_TYPES.has(node.class_type)) continue
    const positive = resolveToTextEncode(workflow, node.inputs?.positive?.[0])
    const negative = resolveToTextEncode(workflow, node.inputs?.negative?.[0])
    if (positive) return { positiveNodeId: positive, negativeNodeId: negative }
  }
  // Fallback: first CLIPTextEncode with a plain string text input
  for (const [id, node] of Object.entries(workflow)) {
    if (node.class_type === 'CLIPTextEncode' && typeof node.inputs?.text === 'string') {
      return { positiveNodeId: id, negativeNodeId: null }
    }
  }
  return { positiveNodeId: null, negativeNodeId: null }
}

function detectPowerLoraNode(workflow) {
  for (const [id, node] of Object.entries(workflow)) {
    if (node.class_type !== 'Power Lora Loader (rgthree)') continue
    const loras = []
    for (const [key, val] of Object.entries(node.inputs || {})) {
      if (!/^lora_\d+$/.test(key)) continue
      if (typeof val !== 'object' || val === null) continue
      loras.push({
        key,
        name: val.lora || '',
        on: !!val.on,
        strength: typeof val.strength === 'number' ? val.strength : 1.0,
      })
    }
    if (loras.length > 0) return { nodeId: id, loras }
  }
  return null
}

function detectImageInputNode(workflow, meta) {
  if (meta?.imageNodeId) {
    const node = workflow[meta.imageNodeId]
    return { nodeId: meta.imageNodeId, label: node?._meta?.title || 'Reference Image' }
  }
  for (const [id, node] of Object.entries(workflow)) {
    if (node.class_type === 'LoadImage') {
      return { nodeId: id, label: node._meta?.title || 'Reference Image' }
    }
  }
  return null
}

// Multi-image input (e.g. Qwen Image Edit): the meta declares an "autogrow"
// slot container on an encode node — images.image_1, image_2, … The server
// creates one LoadImage node per uploaded image and wires them at submit time.
function detectMultiImageControl(workflow, meta) {
  const ctrl = meta?.imageInputsControl
  if (!ctrl?.nodeId || !ctrl?.inputPrefix) return null
  const node = workflow[ctrl.nodeId]
  if (!node) return null
  return {
    nodeId: ctrl.nodeId,
    container: ctrl.container || 'images',
    inputPrefix: ctrl.inputPrefix,
    max: Math.max(1, Math.min(16, ctrl.max ?? 10)),
    label: ctrl.label || 'Imágenes de entrada',
  }
}

function detectUpscalerControls(workflow) {
  const seedvrNode = Object.values(workflow).find(n => n.class_type === 'SeedVR2VideoUpscaler')
  const grainNodes = Object.values(workflow).filter(n => n.class_type === 'FastFilmGrain')
  const grainNode = grainNodes[0]
  const finalGrainNode = Object.values(workflow).find(n => n.class_type === 'ImageAddNoise')
    ?? Object.values(workflow).find(n => n.class_type === 'LayerFilter: AddGrain')
    ?? grainNodes[1]
  if (!seedvrNode && grainNodes.length === 0 && !finalGrainNode) return null
  return {
    hasScale: !!seedvrNode,
    defaultResolution: seedvrNode?.inputs?.resolution ?? null,
    maxResolution: seedvrNode?.inputs?.max_resolution ?? null,
    hasGrain: !!grainNode,
    defaultGrainIntensity: grainNode?.inputs?.grain_intensity ?? null,
    hasFinalGrain: !!finalGrainNode,
    finalGrainType: finalGrainNode?.class_type ?? null,
    defaultFinalGrainIntensity: finalGrainNode?.inputs?.strength ?? finalGrainNode?.inputs?.grain_power ?? finalGrainNode?.inputs?.grain_intensity ?? null,
    defaultFinalGrainScale: finalGrainNode?.inputs?.grain_scale ?? null,
  }
}

function detectModelControl(workflow, meta) {
  const control = meta?.modelControl
  if (!control?.nodeId || !control?.input) return null
  const node = workflow[control.nodeId]
  if (!node) return null
  const defaultModel = node.inputs?.[control.input] ?? control.default ?? null
  return {
    label: control.label || 'Modelo',
    nodeId: control.nodeId,
    input: control.input,
    objectInfoClass: control.objectInfoClass || node.class_type,
    objectInfoInput: control.objectInfoInput || control.input,
    allowPattern: control.allowPattern || null,
    defaultModel,
  }
}

async function loadModelOptions(control) {
  if (!control?.objectInfoClass || !control?.objectInfoInput) return []
  const r = await fetch(`${config.comfyUrl}/object_info/${encodeURIComponent(control.objectInfoClass)}`)
  if (!r.ok) throw new Error(`ComfyUI ${r.status}`)
  const info = await r.json()
  const values = info?.[control.objectInfoClass]?.input?.required?.[control.objectInfoInput]?.[0]
  if (!Array.isArray(values)) return []
  let options = values.filter(v => typeof v === 'string')
  if (control.allowPattern) {
    const re = new RegExp(control.allowPattern, 'i')
    options = options.filter(v => re.test(v))
  }
  if (control.defaultModel && !options.includes(control.defaultModel)) {
    options.unshift(control.defaultModel)
  }
  return options
}

// Un workflow exportado en un Mac lleva device "mps" y uno de NVIDIA "cuda:0". Si el
// equipo que ejecuta no ofrece ese valor, ComfyUI descarta la rama entera (p.ej. el
// escalado 4K) y devuelve solo la imagen base. Se cambia por la GPU que sí ofrezca.
async function adaptDevices(workflow) {
  const isGpu = v => typeof v === 'string' && /^(cuda|mps|xpu)(:\d+)?$/.test(v)
  const infoByClass = new Map()
  for (const [id, node] of Object.entries(workflow)) {
    for (const input of ['device', 'offload_device']) {
      const current = node.inputs?.[input]
      if (!isGpu(current)) continue
      try {
        const cls = node.class_type
        if (!infoByClass.has(cls)) {
          const r = await fetch(`${config.comfyUrl}/object_info/${encodeURIComponent(cls)}`)
          infoByClass.set(cls, r.ok ? (await r.json())?.[cls]?.input : null)
        }
        const info = infoByClass.get(cls)
        const spec = info?.required?.[input] ?? info?.optional?.[input]
        const options = Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options
        if (!Array.isArray(options) || options.includes(current)) continue
        const gpu = options.find(isGpu)
        if (!gpu) continue
        console.log(`[bzComfy] Nodo ${id} (${cls}): ${input} ${current} → ${gpu}`)
        node.inputs[input] = gpu
      } catch { /* sin object_info se envía tal cual; ComfyUI dirá si no es válido */ }
    }
  }
}

function detectSamplerStepsControl(workflow, meta) {
  const control = meta?.samplerStepsControl
  if (!control?.nodeId || !control?.input) return null
  const node = workflow[control.nodeId]
  if (!node) return null
  const defaultSteps = node.inputs?.[control.input] ?? control.default ?? null
  return {
    label: control.label || 'Pasos del sampler',
    nodeId: control.nodeId,
    input: control.input,
    min: control.min ?? 1,
    max: control.max ?? 50,
    defaultSteps,
  }
}

// Tamaño libre (width/height). Lo aceptan los nodos Empty*Latent* con medidas fijas y
// los selectores de resolución, cuyas salidas 0 y 1 son ancho y alto.
const RESOLUTION_NODES = new Set(['FluxResolutionNode', 'ResolutionSelector'])

function findSizeTargets(workflow) {
  const targets = []   // { inputs, key, axis: 0 = ancho | 1 = alto }
  for (const node of Object.values(workflow)) {
    const inputs = node.inputs ?? {}
    if (/^Empty.*Latent/i.test(node.class_type) && typeof inputs.width === 'number' && typeof inputs.height === 'number') {
      targets.push({ inputs, key: 'width', axis: 0 }, { inputs, key: 'height', axis: 1 })
      continue
    }
    for (const [key, value] of Object.entries(inputs)) {
      if (!Array.isArray(value) || !RESOLUTION_NODES.has(workflow[value[0]]?.class_type)) continue
      if (value[1] === 0 || value[1] === 1) targets.push({ inputs, key, axis: value[1] })
    }
  }
  return targets
}

function applySize(workflow, width, height) {
  const fit = v => Math.min(Math.max(Math.round(v / 16) * 16, 256), 2048)
  const size = [fit(width), fit(height)]
  const targets = findSizeTargets(workflow)
  for (const t of targets) t.inputs[t.key] = size[t.axis]
  return targets.length > 0
}

function buildNodeMap(workflow) {
  return Object.fromEntries(
    Object.entries(workflow).map(([id, node]) => [
      id,
      node._meta?.title || node.class_type || id,
    ])
  )
}

// Nodo cuya imagen es el resultado definitivo del workflow. El nombre del archivo
// no basta: un flujo 4K puede guardar la imagen base y la escalada con el mismo
// prefijo, y el orden en que ComfyUI ejecuta los nodos de salida no está garantizado.
//   1. `finalNodeId` del _meta.json
//   2. nodo Save* con "final" en su prefijo o título
//   3. el nodo Save* con más nodos por detrás (la escalada depende de la base)
function detectFinalNode(workflow, meta) {
  if (meta?.finalNodeId && workflow[meta.finalNodeId]) return String(meta.finalNodeId)

  const saves = Object.keys(workflow).filter(id => /^Save.*Image/i.test(workflow[id]?.class_type ?? ''))
  if (saves.length === 0) return null

  const countAncestors = id => {
    const seen = new Set()
    const pending = [id]
    while (pending.length > 0) {
      for (const input of Object.values(workflow[pending.pop()]?.inputs ?? {})) {
        if (!Array.isArray(input) || !workflow[input[0]] || seen.has(input[0])) continue
        seen.add(input[0])
        pending.push(input[0])
      }
    }
    return seen.size
  }
  const named = saves.filter(id =>
    /^final/i.test(String(workflow[id].inputs?.filename_prefix ?? '')) ||
    /final/i.test(workflow[id]._meta?.title ?? ''))
  return (named.length > 0 ? named : saves)
    .map(id => ({ id, depth: countAncestors(id) }))
    .sort((a, b) => b.depth - a.depth)[0].id
}

// El nombre llega del cliente y acaba en una ruta de disco.
const isValidWorkflowName = name => typeof name === 'string' && /^[\w .-]+$/.test(name) && !name.includes('..')

async function loadMeta(name) {
  try {
    return JSON.parse(await readFile(path.join(WORKFLOWS_DIR, `${name}_meta.json`), 'utf-8'))
  } catch {
    return null
  }
}

function formatLabel(id) {
  const UPPER = new Set(['sdxl', 'sd', 'xl', 'vae', 'clip', 'id', 'ip'])
  return id
    .split('_')
    .map(w => UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

// ── Routes ───────────────────────────────────────────────────────────────────

// Read / update runtime config — solo admin con sesión: expone el apiToken y permite
// cambiar el comando que ejecuta /api/launch. El apiToken de rpgSpeak (role 'api') no entra.
const configPayload = () => ({
  comfyUrl:      config.comfyUrl,
  comfyDir:      config.comfyDir,
  comfyStartCmd: config.comfyStartCmd,
  apiToken:      config.apiToken,
  llmUrl:        config.llmUrl,
  llmApiKey:     config.llmApiKey,
  llmModel:      config.llmModel,
})

app.get('/api/config', requireAdmin, (_req, res) => res.json(configPayload()))

app.put('/api/config', requireAdmin, async (req, res) => {
  const { comfyUrl, comfyDir, comfyStartCmd, apiToken, llmUrl, llmApiKey, llmModel } = req.body || {}
  if (typeof comfyUrl      === 'string' && comfyUrl.trim())      config.comfyUrl      = comfyUrl.trim().replace(/\/$/, '')
  if (typeof comfyDir      === 'string')                          config.comfyDir      = comfyDir.trim()
  if (typeof comfyStartCmd === 'string' && comfyStartCmd.trim()) config.comfyStartCmd = comfyStartCmd.trim()
  if (typeof apiToken      === 'string')                          config.apiToken      = apiToken.trim()
  if (typeof llmUrl        === 'string')                          config.llmUrl        = llmUrl.trim().replace(/\/+$/, '')
  if (typeof llmApiKey     === 'string')                          config.llmApiKey     = llmApiKey.trim()
  if (typeof llmModel      === 'string')                          config.llmModel      = llmModel.trim()
  await persistConfig()
  res.json(configPayload())
})

// ── LLM (retoque de prompts) ────────────────────────────────────────────────
// Modelos disponibles del proveedor configurado. Solo admin: usa la clave guardada.
app.get('/api/llm/models', requireAdmin, async (_req, res) => {
  try {
    const models = await listModels({ baseUrl: config.llmUrl, apiKey: config.llmApiKey })
    res.json({ models })
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

/** Llama al modelo en streaming: el pensamiento y la respuesta llegan según se generan. */
const runLlmStream = (messages, temperature, hooks = {}) => chatCompletionStream({
  baseUrl:  config.llmUrl,
  apiKey:   config.llmApiKey,
  model:    config.llmModel,
  messages,
  temperature,
  ...hooks,
})

// Un turno del minichat de «Retocar»: el LLM responde en español y, si el turno lo
// pide, actualiza el prompt de la imagen (en inglés). No genera ninguna imagen.
// La conversación la guarda el navegador y viaja en `history` (sin estado en servidor).
//
// Responde por SSE para poder enseñar el avance: etapa (pensando / escribiendo /
// ajustando el prompt / repasando), razonamiento y texto según llega, y al final
// `done` con la conversación entera (o `error`).
app.post('/api/retouch/chat', async (req, res) => {
  const input = { ...(req.body || {}), sceneNote: 'The image is generated with ComfyUI through the bzComfy interface.' }

  // La validación va antes de abrir el flujo: así un mensaje vacío sigue siendo un 400 normal
  try {
    validateRetouchInput(input)
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message })
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  let open = true
  const send = (event) => {
    if (!open) return
    try { res.write(`data: ${JSON.stringify(event)}\n\n`) } catch { open = false }
  }
  // Latido para que ningún proxy corte una respuesta larga mientras el modelo piensa
  const heartbeat = setInterval(() => { if (open) { try { res.write(': ping\n\n') } catch { open = false } } }, 15_000)
  // Ojo: el «close» del cliente es el de la RESPUESTA. El de la petición salta en cuanto
  // se termina de leer el cuerpo del POST, y silenciaría todos los eventos siguientes.
  res.on('close', () => { open = false })

  try {
    const { chat } = await runRetouchTurn(input, runLlmStream, send)
    send({ type: 'done', chat })
  } catch (err) {
    const message = err instanceof RetouchError ? err.message : (err?.message || 'Error del LLM')
    send({ type: 'error', message, status: err?.status || 502 })
  } finally {
    clearInterval(heartbeat)
    if (open) { try { res.end() } catch { /* el cliente ya se fue */ } }
  }
})

const PLATFORM = process.platform   // 'darwin' | 'win32' | 'linux'
const IS_WIN   = PLATFORM === 'win32'
const IS_MAC   = PLATFORM === 'darwin'

// Expand ${comfyDir} and ~ / %USERPROFILE% so the template is portable.
function expandCmd(cmd, dir) {
  const home = process.env.HOME || process.env.USERPROFILE || ''
  return cmd
    .replace(/\$\{comfyDir\}/g, dir)
    .replace(/%comfyDir%/gi, dir)   // Windows-style variable
    .replace(/~/g, home)
    .replace(/%USERPROFILE%/gi, home)
    .replace(/%APPDATA%/gi, process.env.APPDATA || path.join(home, 'AppData', 'Roaming'))
}

// Auto-detect ComfyUI Desktop installation on this machine.
// Returns a portable command template — only ${comfyDir} changes between machines.
app.get('/api/detect', requireAdmin, async (req, res) => {
  const home     = process.env.HOME || process.env.USERPROFILE || ''
  const appData  = process.env.APPDATA       || path.join(home, 'AppData', 'Roaming')
  const localApp = process.env.LOCALAPPDATA  || path.join(home, 'AppData', 'Local')

  // ── macOS ──────────────────────────────────────────────────────────────────
  if (IS_MAC) {
    const desktopCfg = path.join(home, 'Library/Application Support/ComfyUI/config.json')
    const mainPy     = '/Applications/ComfyUI.app/Contents/Resources/ComfyUI/main.py'

    try { await access(mainPy) } catch {
      return res.status(404).json({ error: 'ComfyUI Desktop no encontrado en /Applications.' })
    }

    let basePath = ''
    try { basePath = JSON.parse(await readFile(desktopCfg, 'utf-8')).basePath || '' } catch {}
    if (!basePath) return res.status(404).json({ error: 'No se pudo leer el basePath de ComfyUI Desktop.' })

    const cmd = [
      `pkill -f 'main.py.*--port 8000' 2>/dev/null; sleep 1`,
      `\${comfyDir}/.venv/bin/python ${mainPy}`,
      `--user-directory \${comfyDir}/user`,
      `--input-directory \${comfyDir}/input`,
      `--output-directory \${comfyDir}/output`,
      `--front-end-root /Applications/ComfyUI.app/Contents/Resources/ComfyUI/web_custom_versions/desktop_app`,
      `--base-directory \${comfyDir}`,
      `--database-url sqlite:////\${comfyDir}/user/comfyui.db`,
      `--extra-model-paths-config '~/Library/Application Support/ComfyUI/extra_models_config.yaml'`,
      `--log-stdout --listen 127.0.0.1 --port 8000 --enable-manager --preview-method latent2rgb`,
    ].join(' ')

    return res.json({ comfyDir: basePath, comfyStartCmd: cmd, comfyUrl: 'http://127.0.0.1:8000' })
  }

  // ── Windows ────────────────────────────────────────────────────────────────
  if (IS_WIN) {
    const desktopCfg = path.join(appData, 'ComfyUI', 'config.json')

    // ComfyUI Desktop on Windows installs to one of these locations
    const candidates = [
      path.join(localApp, 'Programs', 'ComfyUI', 'resources', 'ComfyUI', 'main.py'),
      path.join(localApp, 'Programs', 'comfy-ui', 'resources', 'ComfyUI', 'main.py'),
      path.join(localApp, 'ComfyUI', 'resources', 'ComfyUI', 'main.py'),
    ]
    let mainPy = ''
    for (const p of candidates) { try { await access(p); mainPy = p; break } catch {} }

    if (!mainPy) {
      // Desktop not found — return a simple Python template for manual installs
      return res.json({
        comfyDir: '',
        comfyStartCmd: 'python main.py --preview-method latent2rgb',
        comfyUrl: 'http://127.0.0.1:8188',
        hint: 'ComfyUI Desktop no detectado. Rellena el directorio y ajusta el comando para tu instalación.',
      })
    }

    let basePath = ''
    try { basePath = JSON.parse(await readFile(desktopCfg, 'utf-8')).basePath || '' } catch {}
    if (!basePath) return res.status(404).json({ error: 'No se pudo leer el basePath de ComfyUI Desktop.' })

    const extraCfg = path.join(appData, 'ComfyUI', 'extra_models_config.yaml')
    // On Windows: kill by port then launch. Using PowerShell for the kill.
    const kill = `powershell -Command "try{Stop-Process -Id (Get-NetTCPConnection -LocalPort 8000 -State Listen).OwningProcess -Force}catch{}" 2>nul`
    const cmd = [
      `${kill} & timeout /t 1 /nobreak >nul &`,
      `"\${comfyDir}\\.venv\\Scripts\\python.exe" "${mainPy}"`,
      `--user-directory "\${comfyDir}\\user"`,
      `--input-directory "\${comfyDir}\\input"`,
      `--output-directory "\${comfyDir}\\output"`,
      `--base-directory "\${comfyDir}"`,
      `--database-url "sqlite:///\${comfyDir}\\user\\comfyui.db"`,
      `--extra-model-paths-config "${extraCfg}"`,
      `--log-stdout --listen 127.0.0.1 --port 8000 --enable-manager --preview-method latent2rgb`,
    ].join(' ')

    return res.json({ comfyDir: basePath, comfyStartCmd: cmd, comfyUrl: 'http://127.0.0.1:8000' })
  }

  // ── Linux / otros ──────────────────────────────────────────────────────────
  // No Desktop app — user runs Python directly from the ComfyUI repo.
  res.json({
    comfyDir: '',
    comfyStartCmd: 'python main.py --preview-method latent2rgb',
    comfyUrl: 'http://127.0.0.1:8188',
    hint: 'En Linux no hay auto-detección. Pon la ruta del repositorio ComfyUI y ajusta el comando.',
  })
})

// Launch ComfyUI as a detached background process
app.post('/api/launch', requireAdmin, async (req, res) => {
  if (!config.comfyDir)      return res.status(400).json({ error: 'Configura el directorio de ComfyUI primero.' })
  if (!config.comfyStartCmd) return res.status(400).json({ error: 'Configura el comando de inicio primero.' })

  try { await access(config.comfyDir) } catch {
    return res.status(400).json({ error: `Directorio no encontrado: ${config.comfyDir}` })
  }

  // Expand ${comfyDir} and ~ before spawning
  const cmd = expandCmd(config.comfyStartCmd, config.comfyDir)

  await new Promise((resolve, reject) => {
    const child = spawn(cmd, [], {
      cwd:      config.comfyDir,
      shell:    true,
      detached: true,
      stdio:    'ignore',
    })
    const onError = err => { clearTimeout(t); reject(err) }
    const t = setTimeout(() => { child.removeListener('error', onError); child.unref(); resolve() }, 400)
    child.once('error', onError)
  }).then(
    () => res.json({ message: 'ComfyUI iniciando…' }),
    err => res.status(500).json({ error: `No se pudo arrancar: ${err.message}` })
  )
})

// List available workflows, including whether they need a reference image or support LoRA
app.get('/api/workflows', async (_req, res) => {
  try {
    const files = await readdir(WORKFLOWS_DIR)
    const workflows = await Promise.all(
      files
        .filter(f => f.endsWith('_api.json'))
        .map(async f => {
          const id = f.replace('_api.json', '')
          const meta = await loadMeta(id)
          const label = meta?.label || formatLabel(id)
          const workflowData = JSON.parse(
            await readFile(path.join(WORKFLOWS_DIR, f), 'utf-8')
          )
          const multiImage = detectMultiImageControl(workflowData, meta)
          const imgNode = multiImage ? null : detectImageInputNode(workflowData, meta)
          const promptNodes = detectPromptNodes(workflowData, meta)
          const promptRequired = meta?.promptRequired ?? !!promptNodes.positiveNodeId
          const powerLora = detectPowerLoraNode(workflowData)
          const upscalerControls = detectUpscalerControls(workflowData)
          const modelControl = detectModelControl(workflowData, meta)
          const samplerStepsControl = detectSamplerStepsControl(workflowData, meta)
          let modelOptions = []
          if (modelControl) {
            try {
              modelOptions = await loadModelOptions(modelControl)
            } catch {
              modelOptions = modelControl.defaultModel ? [modelControl.defaultModel] : []
            }
          }
          // Detect FluxResolutionNode for megapixel / aspect_ratio controls
          const resNode = Object.values(workflowData).find(n => n.class_type === 'FluxResolutionNode')
          // …or ResolutionSelector (megapixels float + aspect_ratio combo), used
          // by the Qwen Image Edit workflow. Options come live from object_info.
          const resSelNode = Object.values(workflowData).find(n => n.class_type === 'ResolutionSelector')
          let resolutionOptions = null
          if (resNode) {
            try {
              const r = await fetch(`${config.comfyUrl}/object_info/FluxResolutionNode`)
              const required = r.ok ? (await r.json())?.FluxResolutionNode?.input?.required : null
              if (required) {
                resolutionOptions = {
                  megapixels:   required.megapixel?.[0]    ?? [],
                  aspectRatios: required.aspect_ratio?.[0] ?? [],
                }
              }
            } catch { /* la UI usa los valores del workflow */ }
          }
          const sizeTargets = findSizeTargets(workflowData)
          const fixedSize = axis => {
            const t = sizeTargets.find(t => t.axis === axis)
            return typeof t?.inputs[t.key] === 'number' ? t.inputs[t.key] : null
          }
          const loraInputs = workflowData[meta?.loraNodeId]?.inputs
          if (resSelNode) {
            try {
              const r = await fetch(`${config.comfyUrl}/object_info/ResolutionSelector`)
              if (r.ok) {
                const info = await r.json()
                const required = info?.ResolutionSelector?.input?.required ?? {}
                const arDef = required?.aspect_ratio
                resolutionOptions = {
                  // Old style: ["opt1","opt2",…] · New style: ["COMBO", { options: […] }]
                  aspectRatios:   Array.isArray(arDef?.[0]) ? arDef[0] : (arDef?.[1]?.options ?? []),
                  megapixelRange: required?.megapixels?.[1] ?? null,
                }
              }
            } catch { /* the UI falls back to the workflow defaults */ }
          }
          return {
            id,
            label,
            promptRequired,
            hasImageInput: !!imgNode,
            imageInputLabel: imgNode?.label ?? null,
            hasMultiImageInput: !!multiImage,
            multiImage,
            hasLora: !!(meta?.loraNodeId),
            hasPowerLora: !!powerLora,
            powerLoras: powerLora?.loras ?? [],
            hasResolutionControl: !!resNode || !!resSelNode,
            defaultMegapixel: resNode?.inputs?.megapixel ?? resSelNode?.inputs?.megapixels ?? null,
            defaultAspectRatio: resNode?.inputs?.aspect_ratio ?? resSelNode?.inputs?.aspect_ratio ?? null,
            resolutionOptions,
            hasSizeControl: sizeTargets.length > 0,
            defaultWidth: fixedSize(0),
            defaultHeight: fixedSize(1),
            defaultLora: loraInputs?.lora_name ?? null,
            defaultLoraStrength: loraInputs?.strength_model ?? null,
            hasNegativePrompt: !!promptNodes.negativeNodeId,
            defaultNegativePrompt: meta?.defaultNegativePrompt ?? null,
            hasModelControl: !!modelControl,
            modelControl: modelControl ? {
              label: modelControl.label,
              defaultModel: modelControl.defaultModel,
              options: modelOptions,
            } : null,
            hasUpscalerControls: !!upscalerControls,
            upscalerControls,
            hasSamplerStepsControl: !!samplerStepsControl,
            samplerStepsControl: samplerStepsControl ? {
              label: samplerStepsControl.label,
              min: samplerStepsControl.min,
              max: samplerStepsControl.max,
              defaultSteps: samplerStepsControl.defaultSteps,
            } : null,
          }
        })
    )
    res.json(workflows)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// List FluxResolutionNode options (megapixel + aspect_ratio combo values) from ComfyUI
app.get('/api/resolution-options', async (_req, res) => {
  try {
    const r = await fetch(`${config.comfyUrl}/object_info/FluxResolutionNode`)
    if (!r.ok) throw new Error(`ComfyUI ${r.status}`)
    const info = await r.json()
    const required = info?.FluxResolutionNode?.input?.required ?? {}
    const megapixels  = required?.megapixel?.[0]    ?? []
    const aspectRatios = required?.aspect_ratio?.[0] ?? []
    res.json({ megapixels, aspectRatios })
  } catch (err) {
    res.status(503).json({ error: `No se pudo obtener opciones de FluxResolutionNode: ${err.message}` })
  }
})

// List available LoRA models from ComfyUI
app.get('/api/loras', async (_req, res) => {
  try {
    const r = await fetch(`${config.comfyUrl}/object_info/LoraLoader`)
    if (!r.ok) throw new Error(`ComfyUI ${r.status}`)
    const info = await r.json()
    const loraList = info?.LoraLoader?.input?.required?.lora_name?.[0] ?? []
    res.json(loraList)
  } catch (err) {
    res.status(503).json({ error: `No se pudo obtener LoRAs de ComfyUI: ${err.message}` })
  }
})

// Proxy image upload to ComfyUI
app.post('/api/upload', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image provided' })

  try {
    const formData = new FormData()
    const blob = new Blob([req.file.buffer], { type: req.file.mimetype })
    formData.append('image', blob, req.file.originalname)
    formData.append('type', 'input')
    formData.append('overwrite', 'true')

    const r = await fetch(`${config.comfyUrl}/upload/image`, { method: 'POST', body: formData })
    if (!r.ok) {
      const text = await r.text()
      return res.status(r.status).json({ error: text })
    }
    res.json(await r.json())
  } catch (err) {
    const message = err.code === 'ECONNREFUSED'
      ? `Cannot connect to ComfyUI at ${config.comfyUrl}`
      : err.message
    res.status(500).json({ error: message })
  }
})

// Start a generation
app.post('/api/generate', async (req, res) => {
  const { workflow: workflowName, prompt, negativePrompt = '', referenceImageName, loraName, loraStrength, powerLoraUpdates, seed, megapixel, aspectRatio, baseModel, upscalerResolution, grainIntensity, finalGrainIntensity, samplerSteps, width, height } = req.body
  if (!workflowName) {
    return res.status(400).json({ error: 'workflow is required' })
  }
  if (!isValidWorkflowName(workflowName)) {
    return res.status(400).json({ error: 'Nombre de workflow no válido' })
  }

  let ws = null
  let submitted = false
  // Opciones pedidas que este workflow no admite: se avisa en vez de ignorarlas.
  const warnings = []

  try {
    const workflowPath = path.join(WORKFLOWS_DIR, `${workflowName}_api.json`)
    const workflow = JSON.parse(await readFile(workflowPath, 'utf-8'))
    const meta = await loadMeta(workflowName)

    const { positiveNodeId, negativeNodeId } = detectPromptNodes(workflow, meta)
    const nodeMap = buildNodeMap(workflow)
    const finalNodeId = detectFinalNode(workflow, meta)
    const promptRequired = meta?.promptRequired ?? !!positiveNodeId

    if (promptRequired && !prompt?.trim()) {
      return res.status(400).json({ error: 'prompt is required for this workflow' })
    }

    if (positiveNodeId && prompt?.trim()) workflow[positiveNodeId].inputs[meta?.promptInput   || 'text'] = prompt
    if (negativeNodeId && negativePrompt.trim()) workflow[negativeNodeId].inputs[meta?.negativeInput || 'text'] = negativePrompt

    const modelControl = detectModelControl(workflow, meta)
    if (modelControl && typeof baseModel === 'string' && baseModel.trim()) {
      const requestedModel = baseModel.trim()
      const modelOptions = await loadModelOptions(modelControl)
      if (!modelOptions.includes(requestedModel)) {
        return res.status(400).json({ error: `Modelo no compatible para este workflow: ${requestedModel}` })
      }
      workflow[modelControl.nodeId].inputs[modelControl.input] = requestedModel
    }

    if (baseModel && !modelControl) warnings.push('no permite elegir el modelo base')

    const multiImageCtrl = detectMultiImageControl(workflow, meta)

    // Inject reference image filename into the LoadImage node
    if (!multiImageCtrl) {
      const imgNode = detectImageInputNode(workflow, meta)
      if (referenceImageName && !imgNode) {
        return res.status(400).json({ error: `El workflow "${meta?.label || formatLabel(workflowName)}" no admite imagen de referencia` })
      }
      if (imgNode && !referenceImageName) {
        return res.status(400).json({ error: 'Este workflow necesita una imagen de entrada' })
      }
      if (imgNode) workflow[imgNode.nodeId].inputs.image = referenceImageName
    }

    // Multi-image workflows (Qwen Image Edit): create one LoadImage node per
    // uploaded image and wire them into the autogrow slots (image_1..image_N).
    if (multiImageCtrl) {
      const requested = Array.isArray(req.body.images) ? req.body.images : [referenceImageName]
      const images = requested.filter(s => typeof s === 'string' && s.trim()).slice(0, multiImageCtrl.max)
      if (images.length === 0) {
        return res.status(400).json({ error: 'Este workflow necesita al menos una imagen de entrada' })
      }
      const target = workflow[multiImageCtrl.nodeId]
      // Autogrow slots are FLAT dotted keys in the API format ("images.image_1"),
      // not a nested object — writing inputs.images.image_1 would be ignored by
      // ComfyUI and the placeholder LoadImage from the saved JSON would win.
      const slotKey = (i) => `${multiImageCtrl.container}.${multiImageCtrl.inputPrefix}${i}`
      const slotRe = new RegExp(`^${multiImageCtrl.container}\\.${multiImageCtrl.inputPrefix}\\d+$`)
      for (const key of Object.keys(target.inputs)) {
        if (slotRe.test(key)) delete target.inputs[key]
      }
      images.forEach((name, i) => {
        const nodeId = `bzimg${i + 1}`
        workflow[nodeId] = {
          class_type: 'LoadImage',
          inputs: { image: name },
          _meta: { title: `Imagen ${i + 1}` },
        }
        target.inputs[slotKey(i + 1)] = [nodeId, 0]
      })
      // Drop LoadImage nodes no longer referenced (e.g. the placeholder in the
      // saved JSON) — ComfyUI executes every node in the graph, and a LoadImage
      // pointing at a stale filename would fail validation.
      const referenced = new Set()
      for (const n of Object.values(workflow)) {
        for (const v of Object.values(n.inputs || {})) {
          if (Array.isArray(v) && typeof v[0] === 'string') referenced.add(v[0])
        }
      }
      for (const [id, n] of Object.entries(workflow)) {
        if (n.class_type === 'LoadImage' && !referenced.has(id)) delete workflow[id]
      }
    }

    // Inject LoRA name and strength if the workflow has a LoRA node
    if (meta?.loraNodeId && workflow[meta.loraNodeId]) {
      const strength = typeof loraStrength === 'number' ? loraStrength : 1.0
      if (loraName && loraName.trim()) {
        workflow[meta.loraNodeId].inputs.lora_name      = loraName.trim()
        workflow[meta.loraNodeId].inputs.strength_model = strength
        workflow[meta.loraNodeId].inputs.strength_clip  = strength
      } else {
        // No LoRA selected — bypass with strength 0.
        // ComfyUI still validates lora_name so we must supply a real file.
        // Fetch the list and use the first available LoRA with strength 0.
        try {
          const lr = await fetch(`${config.comfyUrl}/object_info/LoraLoader`)
          if (lr.ok) {
            const linfo = await lr.json()
            const firstLora = linfo?.LoraLoader?.input?.required?.lora_name?.[0]?.[0]
            if (firstLora) workflow[meta.loraNodeId].inputs.lora_name = firstLora
          }
        } catch { /* keep whatever is in the JSON */ }
        workflow[meta.loraNodeId].inputs.strength_model = 0
        workflow[meta.loraNodeId].inputs.strength_clip  = 0
      }
    }

    if (loraName?.trim() && !meta?.loraNodeId) warnings.push('no permite elegir LoRA')

    // Apply Power LoRA updates (toggle on/off + strength per LoRA)
    if (Array.isArray(powerLoraUpdates) && powerLoraUpdates.length > 0) {
      for (const node of Object.values(workflow)) {
        if (node.class_type !== 'Power Lora Loader (rgthree)') continue
        for (const update of powerLoraUpdates) {
          if (node.inputs?.[update.key] && typeof node.inputs[update.key] === 'object') {
            node.inputs[update.key].on = !!update.on
            if (typeof update.strength === 'number') {
              node.inputs[update.key].strength = update.strength
            }
          }
        }
      }
    }

    // Inject FluxResolutionNode overrides (megapixel + aspect_ratio)
    if (megapixel || aspectRatio) {
      for (const node of Object.values(workflow)) {
        if (node.class_type === 'FluxResolutionNode') {
          if (megapixel)   node.inputs.megapixel    = megapixel
          if (aspectRatio) node.inputs.aspect_ratio = aspectRatio
          break
        }
        if (node.class_type === 'ResolutionSelector') {
          const mp = Number(megapixel)
          if (Number.isFinite(mp)) node.inputs.megapixels  = mp
          if (aspectRatio)         node.inputs.aspect_ratio = aspectRatio
          break
        }
      }
    }

    // Tamaño libre: gana sobre megapíxeles/proporción si llegan ambos
    if (Number(width) > 0 && Number(height) > 0 && !applySize(workflow, Number(width), Number(height))) {
      warnings.push('no permite elegir el tamaño')
    }

    // Inject sampler steps override if the workflow has a samplerStepsControl
    if (samplerSteps != null) {
      const stepsCtrl = detectSamplerStepsControl(workflow, meta)
      if (stepsCtrl) {
        const steps = Math.min(Math.max(Number(samplerSteps), stepsCtrl.min), stepsCtrl.max)
        if (Number.isFinite(steps)) workflow[stepsCtrl.nodeId].inputs[stepsCtrl.input] = Math.round(steps)
      } else {
        warnings.push('no permite elegir los pasos')
      }
    }

    const usedSeed = (typeof seed === 'number' && Number.isInteger(seed) && seed >= 0)
      ? seed
      : Math.floor(Math.random() * 2 ** 32)

    // Inject SeedVR / film grain overrides for upscaler-style workflows
    if (upscalerResolution != null || grainIntensity != null || finalGrainIntensity != null) {
      let grainIndex = 0
      let appliedResolution = null
      for (const node of Object.values(workflow)) {
        if (node.class_type === 'SeedVR2VideoUpscaler' && upscalerResolution != null) {
          const maxResolution = Number(node.inputs?.max_resolution) || 4096
          const nextResolution = Math.round(Number(upscalerResolution))
          if (Number.isFinite(nextResolution)) {
            node.inputs.resolution = Math.min(Math.max(nextResolution, 512), maxResolution)
            appliedResolution = node.inputs.resolution
          }
        }
        if (node.class_type === 'FastFilmGrain') {
          const nextGrain = grainIndex === 0
            ? Number(grainIntensity)
            : Number(finalGrainIntensity)
          grainIndex++
          if (Number.isFinite(nextGrain)) {
            node.inputs.grain_intensity = Math.min(Math.max(nextGrain, 0), 0.1)
          }
        }
        if (node.class_type === 'LayerFilter: AddGrain') {
          const nextGrain = Number(finalGrainIntensity)
          if (Number.isFinite(nextGrain)) {
            node.inputs.grain_power = Math.min(Math.max(nextGrain, 0), 1)
          }
          const resolution = appliedResolution ?? Number(node.inputs?.resolution) ?? Number(upscalerResolution) ?? 2560
          const resolutionScale = Math.min(Math.max(resolution / 2560, 0.4), 2.5)
          node.inputs.grain_scale = Math.round(resolutionScale * 100) / 100
        }
        if (node.class_type === 'ImageAddNoise') {
          const nextGrain = Number(finalGrainIntensity)
          if (Number.isFinite(nextGrain)) {
            node.inputs.strength = Math.min(Math.max(nextGrain, 0), 0.2)
          }
          node.inputs.seed = usedSeed
        }
      }
    }

    for (const node of Object.values(workflow)) {
      if (['KSampler', 'KSamplerAdvanced', 'SeedVR2VideoUpscaler', 'ImageAddNoise'].includes(node.class_type) && node.inputs?.seed != null) {
        node.inputs.seed = usedSeed
      }
    }

    await adaptDevices(workflow)

    const clientId = crypto.randomUUID()

    // Connect WS before submitting so we don't miss early events
    ws = new WebSocket(comfyWsUrl(clientId))
    // Lo que llegue antes de tener prompt_id se guarda: un prompt en caché puede terminar
    // antes de que se procese la respuesta de /prompt, y perder su final colgaba la petición.
    const early = []
    let onMessage = (data, isBinary) => early.push([data, isBinary])
    ws.on('message', (data, isBinary) => onMessage(data, isBinary))
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`ComfyUI connection timeout — is it running at ${config.comfyUrl}?`)), 6000)
      ws.once('open', () => { clearTimeout(t); resolve() })
      ws.once('error', e => { clearTimeout(t); reject(e) })
    })

    const submitRes = await fetch(`${config.comfyUrl}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: clientId }),
    })

    if (!submitRes.ok) {
      const text = await submitRes.text()
      let detail = text
      try {
        const body = JSON.parse(text)
        // "Node 'X' not found" — custom node missing
        if (typeof body?.error === 'string' && body.error.includes('not found')) {
          const match = body.error.match(/Node '([^']+)' not found/)
          const nodeName = match ? match[1] : 'desconocido'
          detail = `Nodo "${nodeName}" no encontrado en ComfyUI. El custom node que lo provee no está instalado. Instálalo desde ComfyUI Manager y reinicia ComfyUI.`
        } else {
          const reasons = Object.values(body?.node_errors ?? {}).flatMap(e =>
            (e.errors ?? []).map(x => `${e.class_type}: ${x.details || x.message}`.slice(0, 200)))
          detail = [body?.error?.message || body?.error || text, ...reasons].join(' — ')
        }
      } catch {}
      return res.status(500).json({ error: `ComfyUI: ${detail}` })
    }

    const { prompt_id, node_errors: nodeErrors } = await submitRes.json()

    submitted = true
    const session = { events: [], listeners: new Set(), nodeMap, ws, finished: false }
    genSessions.set(prompt_id, session)
    const push = (type, data) => pushEvent(prompt_id, session, type, data)

    if (warnings.length > 0) push('warning', { message: `Este workflow ${warnings.join(', ')}; se ha ignorado.` })

    // ComfyUI acepta el prompt aunque alguna rama no sea válida: la omite y sigue con
    // el resto. Si la omitida es la del nodo final, hay que decirlo.
    const finalError = Object.values(nodeErrors ?? {})
      .find(e => e.dependent_outputs?.map(String).includes(finalNodeId))
    if (finalError) {
      const reason = (finalError.errors ?? []).map(e => [e.message, e.details].filter(Boolean).join(': ')).join('; ')
      const message = `ComfyUI ha omitido la imagen final; solo saldrá la intermedia. ${finalError.class_type}: ${reason}`
      console.error(`[bzComfy] Prompt ${prompt_id}: ${message}`)
      push('warning', { message })
    }

    onMessage = (data, isBinary) => {
      if (isBinary) {
        // Latent preview: 8-byte header (type u32 BE + format u32 BE) then image bytes
        if (data.length < 9) return
        if (data.readUInt32BE(0) === 1) {
          const mime = data.readUInt32BE(4) === 2 ? 'image/png' : 'image/jpeg'
          push('preview', { image: `data:${mime};base64,${data.slice(8).toString('base64')}` })
        }
        return
      }

      let msg
      try { msg = JSON.parse(data.toString()) } catch { return }
      if (msg.data?.prompt_id && msg.data.prompt_id !== prompt_id) return

      switch (msg.type) {
        case 'progress':
          push('progress', { step: msg.data.value, total: msg.data.max })
          break
        case 'executing':
          if (msg.data.node === null) {
            console.log(`[bzComfy] Prompt ${prompt_id}: execution complete → done`)
            push('done', {})
          } else {
            const title = session.nodeMap[msg.data.node] || msg.data.node
            console.log(`[bzComfy] Prompt ${prompt_id}: executing node ${msg.data.node} (${title})`)
            push('executing', { node: msg.data.node, title })
          }
          break
        case 'executed':
          if (msg.data.output?.images?.length > 0) {
            const imgs = msg.data.output.images
            const isFinal = String(msg.data.node) === finalNodeId
            console.log(`[bzComfy] Prompt ${prompt_id}: node ${msg.data.node} → ${imgs.length} image(s), final=${isFinal}`)
            push('images', { images: imgs, final: isFinal || undefined })
          }
          break
        case 'execution_error':
          console.error(`[bzComfy] Prompt ${prompt_id}: execution_error — ${msg.data.exception_message || 'unknown'} (node: ${msg.data.node})`)
          push('error', { message: msg.data.exception_message || 'Execution error' })
          break
        case 'execution_interrupted':
          push('error', { message: 'Generación interrumpida', cancelled: true })
          break
      }
    }
    for (const args of early.splice(0)) onMessage(...args)

    ws.on('error', err => {
      console.error(`[bzComfy] Prompt ${prompt_id}: WS error — ${err.message}`)
      push('error', { message: err.message })
    })

    // Detect unexpected disconnection during execution (e.g. ComfyUI crash / OOM)
    ws.on('close', () => {
      if (!session.finished) {
        console.log(`[bzComfy] Prompt ${prompt_id}: WS closed unexpectedly`)
        push('error', { message: 'ComfyUI se desconectó durante la ejecución (posible error de memoria o crash del nodo). Revisa los logs de ComfyUI para más detalles.' })
      }
    })

    res.json({ promptId: prompt_id, seed: usedSeed, warnings })
  } catch (err) {
    const message = err.code === 'ECONNREFUSED'
      ? `Cannot connect to ComfyUI at ${config.comfyUrl}`
      : err.message
    res.status(500).json({ error: message })
  } finally {
    if (!submitted) ws?.close()
  }
})

// Cancela una generación concreta, esté en cola o ejecutándose
app.post('/api/cancel/:promptId', async (req, res) => {
  const session = genSessions.get(req.params.promptId)
  if (!session) return res.status(404).json({ error: 'Generación no encontrada' })
  if (session.finished) return res.json({ message: 'La generación ya había terminado' })
  try {
    await cancelPrompt(req.params.promptId, session)
    res.json({ message: 'Generación cancelada' })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Interrupt the current ComfyUI generation
app.post('/api/stop', async (_req, res) => {
  try {
    await fetch(`${config.comfyUrl}/interrupt`, { method: 'POST' })
    res.json({ message: 'Generación interrumpida' })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Server-Sent Events — real-time progress stream
app.get('/api/progress/:promptId', (req, res) => {
  const session = genSessions.get(req.params.promptId)
  if (!session) return res.status(404).json({ error: 'Session not found' })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders()

  const send = event => res.write(`data: ${JSON.stringify(event)}\n\n`)

  // Heartbeat every 15 s — keeps the connection alive through Cloudflare and other proxies
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000)

  // Replay queued events (handles race between POST response and SSE connect)
  for (const event of session.events) send(event)
  session.listeners.add(send)
  req.on('close', () => {
    clearInterval(heartbeat)
    session.listeners.delete(send)
  })
})

// Proxy output image from ComfyUI (avoids browser CORS)
app.get('/api/image', async (req, res) => {
  const { filename, subfolder = '', type = 'output' } = req.query
  if (!filename) return res.status(400).json({ error: 'filename required' })

  try {
    const url = new URL(`${config.comfyUrl}/view`)
    url.searchParams.set('filename', filename)
    url.searchParams.set('subfolder', subfolder)
    url.searchParams.set('type', type)

    const r = await fetch(url)
    if (!r.ok) return res.status(r.status).end()

    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/png')
    res.send(Buffer.from(await r.arrayBuffer()))
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.listen(PORT, () => {
  const tokenStatus = config.apiToken ? '🔒 con token' : '⚠️  sin token (abierto)'
  console.log(`\n  bzComfy  → http://localhost:${PORT}  ${tokenStatus}`)
  console.log(`  Workflows: ${WORKFLOWS_DIR}`)
  console.log(`  ComfyUI  : ${config.comfyUrl}\n`)
})

// ── GET /api/health — estado del servicio ────────────────────────────────────
app.get('/api/health', (_req, res) => res.json({
  status:    'ok',
  service:   'bzComfy',
  comfyUrl:  config.comfyUrl,
  tokenSet:  !!config.apiToken,
}))
