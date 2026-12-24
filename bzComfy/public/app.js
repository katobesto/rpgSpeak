/* bzComfy frontend */

const el = id => document.getElementById(id)

// ── Sesión de usuario ─────────────────────────────────────────────────────────
// La sesión (token de login) y el apiToken (para la configuración) son
// dos cosas distintas. La sesión autentica al usuario humano. El apiToken
// autentica a rpgSpeak.
const SESSION_KEY = 'bzcomfy_session'  // token de sesión (login de usuario)
const TOKEN_KEY   = 'bzcomfy_token'    // apiToken (Bearer para rpgSpeak)

let currentUser = null  // { username, role } — se rellena en init()

function getSessionToken() { return localStorage.getItem(SESSION_KEY) || '' }
function setSessionToken(t) {
  if (t) localStorage.setItem(SESSION_KEY, t)
  else   localStorage.removeItem(SESSION_KEY)
}

function getToken() { return localStorage.getItem(TOKEN_KEY) || '' }
function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t)
  else   localStorage.removeItem(TOKEN_KEY)
}

// apiFetch usa el session token (o el apiToken si no hay sesión) en cada llamada
function apiFetch(url, opts = {}) {
  const token = getSessionToken() || getToken()
  const headers = { ...(opts.headers || {}) }
  if (token) headers['Authorization'] = `Bearer ${token}`
  if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }
  return fetch(url, { ...opts, headers })
}

// ── Auth: verificar sesión al cargar ─────────────────────────────────────────
async function checkAuth() {
  const token = getSessionToken()
  if (!token) { window.location.href = '/login.html'; return false }
  try {
    const res = await fetch('/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) { setSessionToken(''); window.location.href = '/login.html'; return false }
    currentUser = await res.json()
    // Mostrar botones admin-only solo a admins
    if (currentUser.role === 'admin') {
      const usersBtn = el('users-btn')
      if (usersBtn) usersBtn.style.display = 'flex'
      const settingsBtn = el('settings-btn')
      if (settingsBtn) settingsBtn.style.display = 'flex'
    }
    return true
  } catch {
    window.location.href = '/login.html'
    return false
  }
}

// ── Logout ────────────────────────────────────────────────────────────────────
async function logout() {
  const token = getSessionToken()
  if (token) {
    await fetch('/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {})
  }
  setSessionToken('')
  window.location.href = '/login.html'
}

// ── Gestión de usuarios ───────────────────────────────────────────────────────

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
}
function escAttr(s) {
  return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
}

function openUsersModal() {
  el('users-modal').style.display = 'flex'
  loadUsers()
}
function closeUsersModal() {
  el('users-modal').style.display = 'none'
}

async function loadUsers() {
  const res = await apiFetch('/api/users')
  if (!res.ok) return
  const users = await res.json()
  el('users-list').innerHTML = users.map(u => `
    <div id=”ur-${u.id}” style=”border-bottom:1px solid #2a2a30;padding:10px 0”>

      <!-- Vista normal -->
      <div id=”uv-${u.id}” style=”display:flex;align-items:center;gap:8px”>
        <div style=”flex:1;min-width:0;overflow:hidden”>
          <span style=”font-size:13px;font-weight:500”>${escHtml(u.username)}</span>
          <span style=”font-size:10px;margin-left:6px;padding:1px 6px;border-radius:4px;
            background:${u.role==='admin'?'rgba(124,111,255,.2)':'rgba(113,113,122,.2)'};
            color:${u.role==='admin'?'#a78bfa':'#a1a1aa'}”>${u.role}</span>
          ${u.mustChangePassword ? '<span style=”font-size:10px;color:#fbbf24;margin-left:4px”>⚠ cambio req.</span>' : ''}
        </div>
        <button class=”um-btn” onclick=”startEditUser('${u.id}')”>Editar</button>
        ${u.id !== '1' ? `<button class=”um-btn um-btn-danger” onclick=”startDeleteUser('${u.id}','${escAttr(u.username)}')”>Eliminar</button>` : ''}
      </div>

      <!-- Formulario de edición (oculto) -->
      <div id=”ue-${u.id}” class=”um-edit-form” style=”display:none”>
        <input id=”en-${u.id}” value=”${escAttr(u.username)}” placeholder=”Usuario”
          style=”background:#0d0d0f;border:1px solid #2a2a30;border-radius:8px;padding:6px 10px;font-size:12px;color:#e2e2e5;outline:none;width:100%;box-sizing:border-box” />
        <select id=”er-${u.id}”
          style=”background:#0d0d0f;border:1px solid #2a2a30;border-radius:8px;padding:6px 10px;font-size:12px;color:#e2e2e5;outline:none”>
          <option value=”user”${u.role==='user'?' selected':''}>user</option>
          <option value=”admin”${u.role==='admin'?' selected':''}>admin</option>
        </select>
        <input id=”ep-${u.id}” type=”password” placeholder=”Nueva contraseña (vacío = sin cambiar)”
          style=”background:#0d0d0f;border:1px solid #2a2a30;border-radius:8px;padding:6px 10px;font-size:12px;color:#e2e2e5;outline:none;width:100%;box-sizing:border-box” />
        <div id=”ee-${u.id}” style=”font-size:11px;color:#f87171;display:none”></div>
        <div style=”display:flex;gap:6px;justify-content:flex-end;margin-top:2px”>
          <button class=”um-btn” onclick=”cancelEditUser('${u.id}')”>Cancelar</button>
          <button class=”um-btn um-btn-primary” onclick=”saveEditUser('${u.id}')”>Guardar</button>
        </div>
      </div>

      <!-- Confirmación de borrado (oculto) -->
      <div id=”ud-${u.id}” class=”um-delete-confirm” style=”display:none”>
        <span style=”flex:1;font-size:12px;color:#e2e2e5”>¿Eliminar <strong>${escHtml(u.username)}</strong>?</span>
        <button class=”um-btn” onclick=”cancelDeleteUser('${u.id}')”>No</button>
        <button class=”um-btn um-btn-danger” onclick=”confirmDeleteUser('${u.id}')”>Sí, eliminar</button>
      </div>

    </div>
  `).join('')
}

function startEditUser(id) {
  el('uv-' + id).style.display = 'none'
  el('ue-' + id).style.display = 'flex'
  el('ep-' + id).value = ''
  el('ee-' + id).style.display = 'none'
}
function cancelEditUser(id) {
  el('ue-' + id).style.display = 'none'
  el('uv-' + id).style.display = 'flex'
}
async function saveEditUser(id) {
  const username = el('en-' + id).value.trim()
  const role     = el('er-' + id).value
  const password = el('ep-' + id).value
  const errEl    = el('ee-' + id)
  errEl.style.display = 'none'
  if (!username) { errEl.textContent = 'El nombre de usuario no puede estar vacío'; errEl.style.display = 'block'; return }
  const body = { username, role }
  if (password) { body.password = password; body.mustChangePassword = false }
  const res = await apiFetch(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(body) })
  if (res.ok) { loadUsers() }
  else { const d = await res.json().catch(() => ({})); errEl.textContent = d.error || 'Error al guardar'; errEl.style.display = 'block' }
}

function startDeleteUser(id, username) {
  el('uv-' + id).style.display = 'none'
  el('ud-' + id).style.display = 'flex'
}
function cancelDeleteUser(id) {
  el('ud-' + id).style.display = 'none'
  el('uv-' + id).style.display = 'flex'
}
async function confirmDeleteUser(id) {
  const res = await apiFetch(`/api/users/${id}`, { method: 'DELETE' })
  if (res.ok) { loadUsers() }
  else { const d = await res.json().catch(() => ({})); el('ud-' + id).querySelector('span').textContent = d.error || 'Error al eliminar' }
}

async function createUser() {
  const username = el('new-username').value.trim()
  const password = el('new-password').value
  const role     = el('new-role').value
  const errEl    = el('new-user-error')
  errEl.style.display = 'none'
  if (!username || !password) { errEl.textContent = 'Usuario y contraseña requeridos'; errEl.style.display='block'; return }
  const res = await apiFetch('/api/users', { method: 'POST', body: JSON.stringify({ username, password, role }) })
  const data = await res.json()
  if (!res.ok) { errEl.textContent = data.error; errEl.style.display='block'; return }
  el('new-username').value = ''
  el('new-password').value = ''
  loadUsers()
}

const state = {
  generating: false,
  eventSource: null,
  promptId: null,
  hasProgress: false,
  previewFrames: 0,       // binary preview frames received this generation
  stepsSincePreview: 0,   // progress steps without a preview frame
  pendingFinalImage: null,   // image info to fetch+show when done fires
  pendingFinalLocked: false, // true once a final:true image has been identified
  lastActivityTime: 0,       // timestamp of last execution event (for timeout detection)
  executedNodes: [],         // list of executed node titles for debugging
  // Reference image
  workflows: [],
  currentWorkflow: null,
  appliedDefaultNegativePrompt: '',
  uploadedImageName: null,
  uploadPending: false,
  // Multi-image workflows (Qwen Image Edit): [{ name, previewUrl }, …]
  uploadedImages: [],
  multiUploadPending: 0,
  // Current displayed image (for download)
  currentImageSrc: null,
  currentImageFilename: null,
  // Prompt con el que se generó la imagen que se está viendo (lo usa «Retocar»)
  imagePrompt: '',
  // Prompt de la generación en curso: pasa a imagePrompt cuando termina
  pendingPrompt: '',
  // Consumidor alternativo de los eventos SSE (lo usa la ventana de retoque)
  genListener: null,
  retouchSettle: null,
}

// â”€â”€ Image zoom / pan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Exposed so resetViewer() can reset the view.
let resetImageView = () => {}

function initImageInteraction(wrap = el('image-wrap'), img = el('result-img')) {

  let zoom = 1, panX = 0, panY = 0
  let dragging = false, lastMouse = { x: 0, y: 0 }

  // Returns the scale that fits the image inside the container at native resolution.
  // The image has no CSS size constraints, so this replaces max-width/max-height.
  function computeFitZoom() {
    if (!img.naturalWidth || !img.naturalHeight) return 1
    return Math.min(wrap.clientWidth / img.naturalWidth, wrap.clientHeight / img.naturalHeight)
  }

  function apply() {
    img.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`
  }

  function updateCursor() {
    if (dragging)                        { wrap.style.cursor = 'grabbing'; return }
    if (zoom > computeFitZoom() * 1.01)  { wrap.style.cursor = 'grab';     return }
    wrap.style.cursor = ''
  }

  // Zoom toward the cursor position.
  // Formula derivation: for centered img, containerCenter = transformOrigin.
  //   rendered point: screen = origin + P*zoom + pan
  //   keep P under cursor fixed → newPan = m*(1-ratio) + pan*ratio
  function zoomAt(clientX, clientY, factor) {
    const rect    = wrap.getBoundingClientRect()
    const mx      = clientX - (rect.left + rect.width  / 2)
    const my      = clientY - (rect.top  + rect.height / 2)
    const minZoom = computeFitZoom() * 0.8  // allow slight zoom-out below fit
    const newZoom = Math.min(Math.max(zoom * factor, minZoom), 12)
    const ratio   = newZoom / zoom
    panX  = mx * (1 - ratio) + panX * ratio
    panY  = my * (1 - ratio) + panY * ratio
    zoom  = newZoom
    apply()
    updateCursor()
  }

  // Expose reset for use in showImage() and resetViewer()
  const reset = () => {
    zoom = computeFitZoom(); panX = 0; panY = 0
    apply()
    wrap.style.cursor = ''
  }
  // El visor principal expone su reset en resetImageView; el de retoque usa el retorno
  if (wrap === el('image-wrap')) resetImageView = reset

  // â”€â”€ Wheel: zoom at cursor â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // On macOS, trackpad pinch fires as wheel with ctrlKey=true and deltaY â‰ˆ Â±1â€“10.
  // Regular mouse wheel has deltaY â‰ˆ Â±100 per notch.
  // We use a steeper base for pinch so a short gesture gives meaningful zoom.
  //   Pinch  (ctrlKey): Math.pow(0.975, Î”y) â†' ~7% per unit  â†' natural on trackpad
  //   Wheel  (normal) : Math.pow(0.999, Î”y) â†' ~10% per notch â†' unchanged
  wrap.addEventListener('wheel', e => {
    if (img.classList.contains('hidden')) return
    e.preventDefault()
    const factor = e.ctrlKey
      ? Math.pow(0.975, e.deltaY)   // trackpad pinch â€” high sensitivity
      : Math.pow(0.999, e.deltaY)   // mouse wheel   â€” standard sensitivity
    zoomAt(e.clientX, e.clientY, factor)
  }, { passive: false })

  // â”€â”€ Left-click drag: pan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  wrap.addEventListener('mousedown', e => {
    if (e.button !== 0 || img.classList.contains('hidden')) return
    dragging = true
    lastMouse = { x: e.clientX, y: e.clientY }
    wrap.style.cursor = 'grabbing'
    e.preventDefault()
  })

  window.addEventListener('mousemove', e => {
    if (!dragging) return
    panX += e.clientX - lastMouse.x
    panY += e.clientY - lastMouse.y
    lastMouse = { x: e.clientX, y: e.clientY }
    apply()
  })

  window.addEventListener('mouseup', () => {
    if (!dragging) return
    dragging = false
    updateCursor()
  })

  // â”€â”€ Double-click / double-tap: reset view â”€â”€â”€â”€â”€â”€â”€â”€â”€
  wrap.addEventListener('dblclick', () => reset())

  // â”€â”€ Touch: pinch-zoom + single-finger pan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let lastTouchDist = null
  let touchStartTime = 0
  let lastTapTime = 0

  function getTouchDist(touches) {
    const dx = touches[0].clientX - touches[1].clientX
    const dy = touches[0].clientY - touches[1].clientY
    return Math.sqrt(dx * dx + dy * dy)
  }

  wrap.addEventListener('touchstart', e => {
    if (img.classList.contains('hidden')) return
    e.preventDefault()
    touchStartTime = Date.now()
    if (e.touches.length === 2) {
      lastTouchDist = getTouchDist(e.touches)
      dragging = false
    } else if (e.touches.length === 1) {
      lastMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      dragging = zoom > computeFitZoom() * 1.01
    }
  }, { passive: false })

  wrap.addEventListener('touchmove', e => {
    if (img.classList.contains('hidden')) return
    e.preventDefault()
    if (e.touches.length === 2 && lastTouchDist !== null) {
      const newDist = getTouchDist(e.touches)
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2
      zoomAt(cx, cy, newDist / lastTouchDist)
      lastTouchDist = newDist
      dragging = false
    } else if (e.touches.length === 1 && dragging) {
      panX += e.touches[0].clientX - lastMouse.x
      panY += e.touches[0].clientY - lastMouse.y
      lastMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      apply()
    }
  }, { passive: false })

  wrap.addEventListener('touchend', e => {
    lastTouchDist = null
    if (e.touches.length === 0) dragging = false

    // Double-tap to reset zoom (two taps within 300ms with minimal movement)
    if (e.changedTouches.length === 1 && Date.now() - touchStartTime < 250) {
      const now = Date.now()
      if (now - lastTapTime < 350) {
        reset()
        lastTapTime = 0
      } else {
        lastTapTime = now
      }
    }
  }, { passive: false })

  return reset
}

// â”€â”€ Init â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function init() {
  // Verificar sesión antes de cargar nada
  const ok = await checkAuth()
  if (!ok) return

  await loadConfig()
  await loadWorkflows()
  initImageInteraction()

  el('generate-btn').addEventListener('click', generate)
  el('stop-btn').addEventListener('click', stopGeneration)
  el('download-btn').addEventListener('click', downloadImage)
  el('fullscreen-btn').addEventListener('click', () => setFullscreen(true))
  el('fullscreen-close-btn').addEventListener('click', () => setFullscreen(false))
  el('fullscreen-download-btn').addEventListener('click', downloadImage)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return
    setFullscreen(false)
    retouchEscape()
  })
  el('seed-random-btn').addEventListener('click', () => { el('seed-input').value = '' })
  el('prompt').addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') generate()
  })

  // Auth buttons
  el('logout-btn').addEventListener('click', logout)
  const usersBtn = el('users-btn')
  if (usersBtn) usersBtn.addEventListener('click', openUsersModal)

  // Settings panel
  el('settings-btn').addEventListener('click', toggleSettings)
  el('settings-save-btn').addEventListener('click', saveSettings)
  el('launch-btn').addEventListener('click', launchComfyUI)
  el('detect-btn').addEventListener('click', autoDetect)
  el('llm-models-btn').addEventListener('click', onLoadLlmModels)
  for (const id of ['comfy-url', 'comfy-dir', 'llm-url', 'llm-apikey']) {
    el(id).addEventListener('keydown', e => { if (e.key === 'Enter') saveSettings() })
  }

  initRetouch()

  // Reference image
  el('workflow-select').addEventListener('change', onWorkflowChange)

  // LoRA strength slider — live label update
  el('lora-strength').addEventListener('input', () => {
    el('lora-strength-value').textContent = parseFloat(el('lora-strength').value).toFixed(2)
  })
  el('upscaler-grain').addEventListener('input', () => {
    el('upscaler-grain-value').textContent = parseFloat(el('upscaler-grain').value).toFixed(3)
  })
  el('upscaler-final-grain').addEventListener('input', () => {
    el('upscaler-final-grain-value').textContent = parseFloat(el('upscaler-final-grain').value).toFixed(3)
  })
  el('drop-zone').addEventListener('click', () => el('ref-image-input').click())
  el('ref-image-input').addEventListener('change', onFileSelected)
  el('ref-clear-btn').addEventListener('click', e => { e.stopPropagation(); clearRefImage() })
  el('drop-zone').addEventListener('dragover', e => { e.preventDefault(); el('drop-zone').classList.add('dragover') })
  el('drop-zone').addEventListener('dragleave', () => el('drop-zone').classList.remove('dragover'))
  el('drop-zone').addEventListener('drop', e => {
    e.preventDefault()
    el('drop-zone').classList.remove('dragover')
    const file = e.dataTransfer?.files?.[0]
    if (file && file.type.startsWith('image/')) handleRefFile(file)
  })
  el('multi-drop-zone').addEventListener('click', () => el('multi-image-input').click())
  el('multi-image-input').addEventListener('change', e => {
    handleMultiFiles(e.target.files)
    e.target.value = ''
  })
  el('multi-drop-zone').addEventListener('dragover', e => { e.preventDefault(); el('multi-drop-zone').classList.add('dragover') })
  el('multi-drop-zone').addEventListener('dragleave', () => el('multi-drop-zone').classList.remove('dragover'))
  el('multi-drop-zone').addEventListener('drop', e => {
    e.preventDefault()
    el('multi-drop-zone').classList.remove('dragover')
    handleMultiFiles(e.dataTransfer?.files)
  })
}

// â”€â”€ Config â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function loadConfig() {
  // /api/config es solo para admin; se limpia el apiToken que versiones previas guardaban
  if (currentUser?.role !== 'admin') { setToken(''); return }
  try {
    const res = await apiFetch('/api/config')
    const data = await res.json()
    el('comfy-url').value        = data.comfyUrl      || ''
    el('comfy-dir').value        = data.comfyDir      || ''
    el('comfy-start-cmd').value  = data.comfyStartCmd || ''
    el('api-token').value        = data.apiToken      || ''
    el('llm-url').value          = data.llmUrl        || ''
    el('llm-apikey').value       = data.llmApiKey     || ''
    setToken(data.apiToken || '')    // inicializar localStorage con el token del servidor
    el('footer-url').textContent = data.comfyUrl
    renderLlmModels([], data.llmModel || '')
    // Si hay proveedor configurado, se piden los modelos para el selector
    if (data.llmUrl) loadLlmModels(data.llmModel || '').catch(() => {})
  } catch {}
}

function toggleSettings() {
  const panel = el('settings-panel')
  const btn   = el('settings-btn')
  const hidden = panel.classList.toggle('hidden')
  btn.classList.toggle('active', !hidden)
}

async function saveSettings() {
  const comfyUrl      = el('comfy-url').value.trim()
  const comfyDir      = el('comfy-dir').value.trim()
  const comfyStartCmd = el('comfy-start-cmd').value.trim()
  const apiToken      = el('api-token').value.trim()
  const llmUrl        = el('llm-url').value.trim()
  const llmApiKey     = el('llm-apikey').value.trim()
  const llmModel      = el('llm-model').value
  if (!comfyUrl) return false

  try {
    const res = await apiFetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comfyUrl, comfyDir, comfyStartCmd, apiToken, llmUrl, llmApiKey, llmModel }),
    })
    const data = await res.json()
    el('footer-url').textContent = data.comfyUrl
    el('comfy-url').value        = data.comfyUrl
    el('comfy-dir').value        = data.comfyDir
    el('comfy-start-cmd').value  = data.comfyStartCmd
    el('api-token').value        = data.apiToken
    el('llm-url').value          = data.llmUrl      || ''
    el('llm-apikey').value       = data.llmApiKey   || ''
    renderLlmModels(readLlmOptions(), data.llmModel || '')
    setToken(data.apiToken)
    flashSettingsStatus('Guardado')
    return true
  } catch {
    flashSettingsStatus('Error al guardar', true)
    return false
  }
}

// ── LLM: lista de modelos del proveedor (API compatible con OpenAI) ──────────

function readLlmOptions() {
  return Array.from(el('llm-model').options)
    .map(o => o.value)
    .filter(v => v && v !== '__saved__')
}

/** Rellena el selector de modelos conservando el guardado aunque ya no aparezca. */
function renderLlmModels(models, selected) {
  const select = el('llm-model')
  const list = [...new Set([...(selected ? [selected] : []), ...(models || [])])]
  select.innerHTML = list.length
    ? list.map(name => `<option value="${escAttr(name)}">${escHtml(name)}</option>`).join('')
    : '<option value="">Sin modelos</option>'
  select.value = selected && list.includes(selected) ? selected : (list[0] || '')
}

async function loadLlmModels(selected = el('llm-model').value) {
  const res = await apiFetch('/api/llm/models')
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`)
  renderLlmModels(data.models || [], selected)
  return data.models || []
}

async function onLoadLlmModels() {
  const btn = el('llm-models-btn')
  const wanted = el('llm-model').value
  btn.disabled = true
  btn.textContent = '...'
  try {
    // Se guarda primero: el servidor pide la lista con la URL y la clave guardadas
    if (!(await saveSettings())) return
    const models = await loadLlmModels(wanted)
    flashSettingsStatus(models.length ? `${models.length} modelos disponibles` : 'El proveedor no devolvió modelos')
  } catch (err) {
    flashSettingsStatus(`Error: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = 'Cargar modelos'
  }
}

async function autoDetect() {
  const btn = el('detect-btn')
  btn.disabled = true
  btn.textContent = '...'
  try {
    const res  = await apiFetch('/api/detect')
    const data = await res.json()
    if (!res.ok) {
      flashSettingsStatus(`Error: ${data.error}`, true)
      return
    }
    el('comfy-url').value       = data.comfyUrl
    el('comfy-dir').value       = data.comfyDir
    el('comfy-start-cmd').value = data.comfyStartCmd
    const msg = data.hint
      ? `Aviso: ${data.hint}`
      : 'Detectado - pulsa Guardar para confirmar'
    flashSettingsStatus(msg, !!data.hint)
  } catch (err) {
    flashSettingsStatus(`Error: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = 'Auto-detectar'
  }
}

async function launchComfyUI() {
  const btn = el('launch-btn')
  btn.disabled = true
  flashSettingsStatus('Iniciando ComfyUI...')

  try {
    const res  = await apiFetch('/api/launch', { method: 'POST' })
    const data = await res.json()
    if (!res.ok) {
      flashSettingsStatus(`Error: ${data.error}`, true)
    } else {
      flashSettingsStatus('ComfyUI arrancando - espera unos segundos')
    }
  } catch (err) {
    flashSettingsStatus(`Error: ${err.message}`, true)
  } finally {
    btn.disabled = false
  }
}

function flashSettingsStatus(msg, isError = false) {
  const s = el('settings-status')
  s.textContent = msg
  s.className = `settings-status show${isError ? ' err' : ''}`
  clearTimeout(s._t)
  s._t = setTimeout(() => s.classList.remove('show'), isError ? 4000 : 2500)
}

// â”€â”€ Workflows â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function loadWorkflows() {
  try {
    const res = await apiFetch('/api/workflows')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    state.workflows = await res.json()

    const select = el('workflow-select')
    if (state.workflows.length === 0) {
      select.innerHTML = '<option value="">No se encontraron workflows</option>'
      return
    }
    select.innerHTML = state.workflows
      .map(w => `<option value="${w.id}">${w.label}</option>`)
      .join('')
    if (state.workflows.some(w => w.id === 'generador4k')) {
      select.value = 'generador4k'
    }

    // Trigger change for initial selection
    onWorkflowChange()
  } catch (err) {
    el('workflow-select').innerHTML = '<option value="">Error cargando workflows</option>'
    showStatus(`Error cargando workflows: ${err.message}`, 'error')
  }
}

function onWorkflowChange() {
  const id = el('workflow-select').value
  state.currentWorkflow = state.workflows.find(w => w.id === id) ?? null
  clearRefImage()
  clearMultiImages()

  const promptRequired = state.currentWorkflow?.promptRequired !== false
  el('prompt-field').classList.toggle('hidden', !promptRequired)
  el('negative-prompt-field').classList.toggle('hidden', !promptRequired)
  if (!promptRequired) {
    el('prompt').value = ''
    el('negative-prompt').value = ''
    state.appliedDefaultNegativePrompt = ''
  } else {
    const defaultNegative = state.currentWorkflow?.defaultNegativePrompt || ''
    const negativeInput = el('negative-prompt')
    if (defaultNegative && (!negativeInput.value.trim() || negativeInput.value === state.appliedDefaultNegativePrompt)) {
      negativeInput.value = defaultNegative
      state.appliedDefaultNegativePrompt = defaultNegative
    } else if (!defaultNegative && negativeInput.value === state.appliedDefaultNegativePrompt) {
      negativeInput.value = ''
      state.appliedDefaultNegativePrompt = ''
    }
  }
  updateActionCopy()

  const refField = el('ref-image-field')
  if (state.currentWorkflow?.hasImageInput) {
    el('ref-image-label').textContent =
      state.currentWorkflow.imageInputLabel || 'Imagen de referencia'
    refField.classList.remove('hidden')
  } else {
    refField.classList.add('hidden')
  }

  const multiField = el('multi-image-field')
  if (state.currentWorkflow?.hasMultiImageInput) {
    const ctrl = state.currentWorkflow.multiImage || {}
    el('multi-image-label').textContent = ctrl.label || 'Imágenes de entrada'
    el('multi-drop-text').textContent = `Haz clic o arrastra imágenes (máx. ${ctrl.max || 10})`
    multiField.classList.remove('hidden')
  } else {
    multiField.classList.add('hidden')
  }

  const modelField = el('model-field')
  if (state.currentWorkflow?.hasModelControl) {
    modelField.classList.remove('hidden')
    initModelControl(state.currentWorkflow.modelControl)
  } else {
    modelField.classList.add('hidden')
  }

  const loraField = el('lora-field')
  if (state.currentWorkflow?.hasLora) {
    loraField.classList.remove('hidden')
    loadLoras()
  } else {
    loraField.classList.add('hidden')
  }

  const powerLoraField = el('power-lora-field')
  if (state.currentWorkflow?.hasPowerLora && state.currentWorkflow?.powerLoras?.length) {
    powerLoraField.classList.remove('hidden')
    renderPowerLoras(state.currentWorkflow.powerLoras)
  } else {
    powerLoraField.classList.add('hidden')
  }

  const resolutionField = el('resolution-field')
  if (state.currentWorkflow?.hasResolutionControl) {
    resolutionField.classList.remove('hidden')
    initResolutionControls(
      state.currentWorkflow.defaultMegapixel,
      state.currentWorkflow.defaultAspectRatio,
    )
  } else {
    resolutionField.classList.add('hidden')
  }

  const upscalerField = el('upscaler-field')
  if (state.currentWorkflow?.hasUpscalerControls) {
    upscalerField.classList.remove('hidden')
    initUpscalerControls(state.currentWorkflow.upscalerControls)
  } else {
    upscalerField.classList.add('hidden')
  }

  const samplerStepsField = el('sampler-steps-field')
  if (state.currentWorkflow?.hasSamplerStepsControl) {
    samplerStepsField.classList.remove('hidden')
    initSamplerStepsControl(state.currentWorkflow.samplerStepsControl)
  } else {
    samplerStepsField.classList.add('hidden')
  }
}

function getActionLabel() {
  return state.currentWorkflow?.promptRequired === false ? 'Escalar' : 'Generar'
}

function updateActionCopy() {
  if (!state.generating) el('btn-label').textContent = getActionLabel()
}

function initModelControl(control = {}) {
  const select = el('model-select')
  const options = Array.isArray(control.options) ? control.options : []
  el('model-label').textContent = control.label || 'Modelo base'

  select.innerHTML = options.length
    ? options.map(name => {
        const selected = name === control.defaultModel ? ' selected' : ''
        return `<option value="${escAttr(name)}"${selected}>${escHtml(name)}</option>`
      }).join('')
    : '<option value="">Sin modelos compatibles</option>'

  if (control.defaultModel && options.includes(control.defaultModel)) {
    select.value = control.defaultModel
  }
}

function initUpscalerControls(controls = {}) {
  const resolution = Number(controls.defaultResolution) || 2560
  const maxResolution = Number(controls.maxResolution) || 4096
  const grain = Number(controls.defaultGrainIntensity ?? 0.01)
  const finalGrain = Number(controls.defaultFinalGrainIntensity ?? 0.015)

  const resolutionInput = el('upscaler-resolution')
  resolutionInput.max = maxResolution
  resolutionInput.value = resolution

  const grainInput = el('upscaler-grain')
  grainInput.value = grain
  el('upscaler-grain-value').textContent = grain.toFixed(3)

  const finalGrainInput = el('upscaler-final-grain')
  finalGrainInput.value = finalGrain
  el('upscaler-final-grain-value').textContent = finalGrain.toFixed(3)
}

function initSamplerStepsControl(control = {}) {
  const steps = Number(control.defaultSteps) || 8
  const min = Number(control.min) || 1
  const max = Number(control.max) || 50

  const input = el('sampler-steps')
  input.min = min
  input.max = max
  input.value = steps
  el('sampler-steps-value').textContent = steps

  // Update value display on change
  if (!input._stepsListener) {
    input._stepsListener = () => {
      el('sampler-steps-value').textContent = input.value
    }
    input.addEventListener('input', input._stepsListener)
  }
}

function renderPowerLoras(loras) {
  const list = el('power-lora-list')
  list.innerHTML = loras.map(lora => {
    const shortName = lora.name.replace(/\.safetensors$/i, '')
    return `
      <div class="power-lora-item" data-key="${lora.key}">
        <label class="power-lora-toggle">
          <input type="checkbox" class="power-lora-on"${lora.on ? ' checked' : ''} />
          <span class="power-lora-name" title="${lora.name}">${shortName}</span>
        </label>
        <div class="power-lora-strength-row">
          <input type="range" class="power-lora-strength" min="0" max="2" step="0.05"
            value="${lora.strength}" />
          <span class="power-lora-strength-num">${lora.strength.toFixed(2)}</span>
        </div>
      </div>
    `
  }).join('')

  list.querySelectorAll('.power-lora-item').forEach(item => {
    const slider = item.querySelector('.power-lora-strength')
    const num    = item.querySelector('.power-lora-strength-num')
    slider.addEventListener('input', () => {
      num.textContent = parseFloat(slider.value).toFixed(2)
    })
  })
}

// ── Resolution controls ────────────────────────────────────────────────────
// Options are fetched live from ComfyUI's object_info so they always match
// the exact combo values of the installed FluxResolutionNode version.

async function initResolutionControls(defaultMegapixel, defaultAspectRatio) {
  const mpSel  = el('megapixel-select')
  const mpNum  = el('megapixel-input')
  const arSel  = el('aspect-ratio-select')

  // ResolutionSelector-style workflows (Qwen Image Edit): megapixels is a
  // float range, not a combo list — render a number input instead of a select.
  const options = state.currentWorkflow?.resolutionOptions
  if (options?.megapixelRange) {
    const range = options.megapixelRange
    mpSel.classList.add('hidden')
    mpNum.classList.remove('hidden')
    mpNum.min  = range.min ?? 0.1
    mpNum.max  = range.max ?? 16
    mpNum.step = range.step ?? 0.1
    mpNum.value = defaultMegapixel ?? range.default ?? 1
    arSel.innerHTML = (options.aspectRatios || [])
      .map(v => `<option value="${escAttr(v)}"${v === defaultAspectRatio ? ' selected' : ''}>${escHtml(v)}</option>`)
      .join('') || '<option value="">Sin opciones</option>'
    return
  }

  mpNum.classList.add('hidden')
  mpSel.classList.remove('hidden')
  mpSel.innerHTML = '<option value="">Cargando…</option>'
  arSel.innerHTML = '<option value="">Cargando…</option>'

  try {
    const res = await apiFetch('/api/resolution-options')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const { megapixels = [], aspectRatios = [] } = await res.json()

    mpSel.innerHTML = megapixels
      .map(v => `<option value="${v}"${v === defaultMegapixel ? ' selected' : ''}>${v} MP</option>`)
      .join('') || '<option value="">Sin opciones</option>'

    arSel.innerHTML = aspectRatios
      .map(v => `<option value="${v}"${v === defaultAspectRatio ? ' selected' : ''}>${v}</option>`)
      .join('') || '<option value="">Sin opciones</option>'
  } catch (err) {
    mpSel.innerHTML = '<option value="">Error</option>'
    arSel.innerHTML = `<option value="">Error: ${err.message}</option>`
  }
}

async function loadLoras() {
  const select = el('lora-select')
  select.innerHTML = '<option value="">Cargando…</option>'
  try {
    const res = await apiFetch('/api/loras')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const loras = await res.json()
    if (!Array.isArray(loras) || loras.length === 0) {
      select.innerHTML = '<option value="">No hay LoRAs disponibles</option>'
      return
    }
    select.innerHTML =
      '<option value="">Sin LoRA</option>' +
      loras.map(name => `<option value="${name}">${name}</option>`).join('')
  } catch (err) {
    select.innerHTML = `<option value="">Error: ${err.message}</option>`
  }
}

// â”€â”€ Reference image upload â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function onFileSelected(e) {
  const file = e.target.files?.[0]
  if (file) handleRefFile(file)
  // Reset input so the same file can be re-selected if needed
  e.target.value = ''
}

function handleRefFile(file) {
  // Show preview immediately
  const reader = new FileReader()
  reader.onload = ev => { el('ref-preview-img').src = ev.target.result }
  reader.readAsDataURL(file)

  el('ref-file-name').textContent = file.name
  setRefStatus('Subiendo...', '')
  el('drop-placeholder').classList.add('hidden')
  el('drop-preview').classList.remove('hidden')

  uploadRefImage(file)
}

async function uploadRefImage(file) {
  state.uploadPending = true
  state.uploadedImageName = null

  const formData = new FormData()
  formData.append('image', file, file.name)

  try {
    const res = await apiFetch('/api/upload', { method: 'POST', body: formData })
    const data = await res.json()

    if (!res.ok || data.error) {
      setRefStatus(`Error: ${data.error || 'Error al subir'}`, 'err')
      state.uploadPending = false
      return
    }

    state.uploadedImageName = data.name
    setRefStatus('Lista', 'ok')
  } catch (err) {
    setRefStatus(`Error: ${err.message}`, 'err')
  } finally {
    state.uploadPending = false
  }
}

function setRefStatus(text, cls) {
  const s = el('ref-upload-status')
  s.textContent = text
  s.className = `ref-upload-status ${cls}`
}

function clearRefImage() {
  state.uploadedImageName = null
  state.uploadPending = false
  el('ref-preview-img').src = ''
  el('ref-file-name').textContent = ''
  setRefStatus('', '')
  el('drop-preview').classList.add('hidden')
  el('drop-placeholder').classList.remove('hidden')
}

// ── Multi-image upload (Qwen Image Edit: up to 10 input images) ────────────

function multiImageMax() {
  return state.currentWorkflow?.multiImage?.max ?? 10
}

async function handleMultiFiles(fileList) {
  const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/'))
  if (!files.length) return
  const max = multiImageMax()
  for (const file of files) {
    if (state.uploadedImages.length >= max) {
      setMultiStatus(`Máximo ${max} imágenes — se han ignorado el resto.`, 'err')
      break
    }
    const entry = { name: null, previewUrl: URL.createObjectURL(file), status: 'Subiendo…' }
    state.uploadedImages.push(entry)
    renderMultiGrid()
    try {
      const formData = new FormData()
      formData.append('image', file, file.name)
      const res = await apiFetch('/api/upload', { method: 'POST', body: formData })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'Error al subir')
      entry.name = data.name
      entry.status = ''
    } catch (err) {
      entry.status = `Error: ${err.message}`
    }
    renderMultiGrid()
  }
  updateMultiCount()
}

function renderMultiGrid() {
  const grid = el('multi-image-grid')
  grid.innerHTML = state.uploadedImages.map((img, i) => `
    <div class="multi-thumb${img.status ? ' multi-thumb-err' : ''}" title="${escAttr(img.name || img.status)}">
      <img src="${img.previewUrl}" alt="Imagen ${i + 1}" />
      <span class="multi-thumb-num">${i + 1}</span>
      <button class="multi-thumb-remove" data-index="${i}" title="Quitar">✕</button>
      ${img.status ? `<span class="multi-thumb-status">${escHtml(img.status)}</span>` : ''}
    </div>
  `).join('')
  grid.querySelectorAll('.multi-thumb-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = parseInt(btn.dataset.index, 10)
      const [removed] = state.uploadedImages.splice(i, 1)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      renderMultiGrid()
      updateMultiCount()
    })
  })
  updateMultiCount()
}

function updateMultiCount() {
  const total = state.uploadedImages.length
  setMultiStatus(total ? `${total}/${multiImageMax()} imágenes` : '', total ? 'ok' : '')
}

function setMultiStatus(text, cls) {
  const zone = el('multi-drop-zone')
  let s = zone.querySelector('.multi-image-status')
  if (!s) {
    s = document.createElement('span')
    s.className = 'multi-image-status'
    zone.appendChild(s)
  }
  s.textContent = text
  s.className = `multi-image-status ${cls}`
}

function clearMultiImages() {
  for (const img of state.uploadedImages) {
    if (img.previewUrl) URL.revokeObjectURL(img.previewUrl)
  }
  state.uploadedImages = []
  state.multiUploadPending = 0
  const grid = el('multi-image-grid')
  if (grid) grid.innerHTML = ''
  setMultiStatus('', '')
}

// â”€â”€ Generate â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// ── Generación: validación y cuerpo reutilizables ───────────────────────────
// Los usan tanto el botón «Generar» como la ventana de «Retocar».

/** Workflow por id (null si aún no hay lista). */
function workflowById(id) {
  return state.workflows.find(w => w.id === id) ?? null
}

/** Opciones que hay ahora mismo en la barra lateral. */
function readSidebarOptions() {
  const mpNum = el('megapixel-input')
  const seedVal = el('seed-input').value.trim()
  const parsedSeed = seedVal !== '' ? parseInt(seedVal, 10) : null
  const powerItems = el('power-lora-list').querySelectorAll('.power-lora-item')
  return {
    workflow: el('workflow-select').value,
    negativePrompt: el('negative-prompt').value.trim(),
    seed: parsedSeed !== null && !isNaN(parsedSeed) ? parsedSeed : null,
    referenceImageName: state.uploadedImageName,
    images: state.uploadedImages.map(img => img.name),
    baseModel: el('model-select').value,
    loraName: el('lora-select').value,
    loraStrength: parseFloat(el('lora-strength').value) || 1.0,
    powerLoraUpdates: Array.from(powerItems).map(item => ({
      key:      item.dataset.key,
      on:       item.querySelector('.power-lora-on').checked,
      strength: parseFloat(item.querySelector('.power-lora-strength').value),
    })),
    megapixel: mpNum.classList.contains('hidden') ? el('megapixel-select').value : mpNum.value,
    aspectRatio: el('aspect-ratio-select').value,
    upscalerResolution: parseInt(el('upscaler-resolution').value, 10),
    grainIntensity: parseFloat(el('upscaler-grain').value),
    finalGrainIntensity: parseFloat(el('upscaler-final-grain').value),
    samplerSteps: parseInt(el('sampler-steps').value, 10),
  }
}

/** Devuelve el motivo por el que no se puede generar, o null si todo está listo.
 *  `source` distingue la barra lateral (imágenes subidas a mano) del modal de retoque,
 *  donde un workflow de edición trabaja sobre la imagen del visor. */
function validateGeneration(promptText, opts = readSidebarOptions(), source = 'sidebar') {
  const wf = workflowById(opts.workflow) ?? state.currentWorkflow
  const promptRequired = wf?.promptRequired !== false
  if (!opts.workflow) return 'Selecciona un workflow primero.'
  if (promptRequired && !String(promptText ?? el('prompt').value).trim()) return 'Escribe un prompt antes de generar.'

  // El workflow necesita una imagen de referencia subida
  if (wf?.hasImageInput) {
    if (state.uploadPending) return 'Espera a que termine la subida de la imagen.'
    if (!state.uploadedImageName) {
      return promptRequired ? 'Este workflow necesita una imagen de referencia.' : 'Sube una imagen para escalarla.'
    }
  }

  // Los workflows multi-imagen necesitan al menos una entrada
  if (wf?.hasMultiImageInput) {
    if (source === 'retouch') {
      if (!retouchCurrentSrc()) return 'No hay ninguna imagen en el visor que editar.'
    } else {
      if (state.uploadedImages.some(img => !img.name)) return 'Espera a que terminen las subidas de imágenes.'
      if (state.uploadedImages.length === 0) return 'Sube al menos una imagen de entrada.'
    }
  }
  return null
}

/** Cuerpo de POST /api/generate con las opciones dadas (por defecto, las de la barra). */
function buildGenerateBody(promptOverride, opts = readSidebarOptions()) {
  const wf = workflowById(opts.workflow) ?? state.currentWorkflow
  const prompt = String(promptOverride ?? el('prompt').value).trim()
  const promptRequired = wf?.promptRequired !== false
  const body = { workflow: opts.workflow }
  if (promptRequired || prompt) body.prompt = prompt
  if (promptRequired || opts.negativePrompt) body.negativePrompt = opts.negativePrompt || ''
  if (typeof opts.seed === 'number' && !isNaN(opts.seed)) body.seed = opts.seed
  if (opts.referenceImageName) body.referenceImageName = opts.referenceImageName
  if (wf?.hasMultiImageInput) body.images = opts.images
  if (wf?.hasModelControl && opts.baseModel) body.baseModel = opts.baseModel
  if (wf?.hasLora && opts.loraName) {
    body.loraName = opts.loraName
    body.loraStrength = opts.loraStrength || 1.0
  }
  if (wf?.hasPowerLora && opts.powerLoraUpdates?.length > 0) {
    body.powerLoraUpdates = opts.powerLoraUpdates
  }
  if (wf?.hasResolutionControl) {
    if (opts.megapixel) body.megapixel = opts.megapixel
    if (opts.aspectRatio) body.aspectRatio = opts.aspectRatio
  }
  if (wf?.hasUpscalerControls) {
    if (!isNaN(opts.upscalerResolution)) body.upscalerResolution = opts.upscalerResolution
    if (!isNaN(opts.grainIntensity)) body.grainIntensity = opts.grainIntensity
    if (!isNaN(opts.finalGrainIntensity)) body.finalGrainIntensity = opts.finalGrainIntensity
  }
  if (wf?.hasSamplerStepsControl && !isNaN(opts.samplerSteps)) body.samplerSteps = opts.samplerSteps

  return body
}

async function generate() {
  if (state.generating) return

  const prompt = el('prompt').value.trim()
  const invalid = validateGeneration(prompt)
  if (invalid) return showStatus(invalid, 'error')

  state.previewFrames = 0
  state.stepsSincePreview = 0
  state.pendingFinalImage = null
  state.pendingFinalLocked = false
  state.executedNodes = []
  state.lastActivityTime = Date.now()
  setGenerating(true)
  clearStatus()
  resetViewer()

  // On mobile, scroll the viewer into view so the user can see progress
  if (window.innerWidth <= 640) {
    document.querySelector('.viewer').scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  showNoPreviewHint(false)
  showProgressPanel(true)
  setProgressIndeterminate(true)
  setNode('Enviando a ComfyUI...')
  setStep(0, 0)

  try {
    const body = buildGenerateBody(prompt)

    const res = await apiFetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()

    if (!res.ok) {
      setGenerating(false)
      showProgressPanel(false)
      return showStatus(data.error || 'Error desconocido', 'error')
    }

    if (data.seed != null) el('seed-input').value = data.seed
    state.pendingPrompt = prompt
    state.promptId = data.promptId
    connectSSE(data.promptId)
  } catch (err) {
    setGenerating(false)
    showProgressPanel(false)
    showStatus(`Error de red: ${err.message}`, 'error')
  }
}

// â”€â”€ SSE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function connectSSE(promptId) {
  if (state.eventSource) state.eventSource.close()

  // EventSource no soporta headers personalizados — pasamos el token como query param
  const token = getSessionToken() || getToken()
  const sseUrl = token
    ? `/api/progress/${promptId}?token=${encodeURIComponent(token)}`
    : `/api/progress/${promptId}`
  const es = new EventSource(sseUrl)
  state.eventSource = es

  es.onmessage = e => {
    let evt
    try { evt = JSON.parse(e.data) } catch { return }
    // Un consumidor alternativo (ventana de retoque) puede quedarse los eventos
    if (state.genListener?.(evt) === true) return
    handleEvent(evt)
  }

  // Timeout detection — if no activity for 5 min during generation, warn the user
  const EXECUTION_TIMEOUT_MS = 5 * 60 * 1000
  state.lastActivityTime = Date.now()
  const timeoutCheck = setInterval(() => {
    if (!state.generating) { clearInterval(timeoutCheck); return }
    const elapsed = Date.now() - state.lastActivityTime
    if (elapsed > EXECUTION_TIMEOUT_MS && state.executedNodes.length > 0) {
      console.warn(`[bzComfy] Execution stalled after ${Math.round(elapsed/1000)}s. Last executed nodes:`, state.executedNodes.slice(-5))
      showStatus('⏱ La ejecución se detuvo sin respuesta de ComfyUI. Revisa los logs del servidor para más detalles.', 'error')
    }
  }, 30000) // check every 30s

  es.onerror = () => {
    clearInterval(timeoutCheck)
    if (state.generating) {
      setGenerating(false)
      showProgressPanel(false)
      showStatus('Conexión SSE perdida.', 'error')
      state.genListener?.({ type: 'error', data: { message: 'Conexión SSE perdida.' } })
    }
    es.close()
  }
}

// Las imágenes se descargan en paralelo y una intermedia puede llegar después de la
// final: solo se muestra la última que se pidió.
let imageRequestSeq = 0

/** Descarga la imagen de ComfyUI a través del proxy y devuelve un object URL. */
async function fetchFinalImage(img) {
  const url =
    `/api/image?filename=${encodeURIComponent(img.filename)}` +
    `&subfolder=${encodeURIComponent(img.subfolder || '')}` +
    `&type=${encodeURIComponent(img.type || 'output')}`
  const r = await apiFetch(url)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const blob = await r.blob()
  return { src: URL.createObjectURL(blob), filename: img.filename }
}

function fetchAndShowImage(img) {
  const seq = ++imageRequestSeq
  return fetchFinalImage(img)
    .then(({ src, filename }) => { if (seq === imageRequestSeq) showImage(src, false, filename) })
    .catch(err => { if (seq === imageRequestSeq) throw err })
}

function handleEvent({ type, data }) {
  switch (type) {
    case 'progress':
      state.lastActivityTime = Date.now()
      state.hasProgress = true
      setProgressIndeterminate(false)
      setStep(data.step, data.total)
      // After 5 steps with no preview frame, surface the hint once
      if (state.previewFrames === 0) {
        state.stepsSincePreview++
        if (state.stepsSincePreview === 5) showNoPreviewHint(true)
      }
      break

    case 'executing':
      state.lastActivityTime = Date.now()
      state.executedNodes.push(data.title || data.node)
      console.log(`[bzComfy] Executing: ${data.title || data.node} (${state.executedNodes.length} nodes so far)`)
      setNode(data.title || data.node)
      if (!state.hasProgress) setProgressIndeterminate(true)
      break

    case 'preview':
      state.previewFrames++
      state.stepsSincePreview = 0
      showNoPreviewHint(false)
      showImage(data.image, true)
      break

    case 'warning':
      showStatus(data.message, 'error')
      break

    case 'images': {
      state.lastActivityTime = Date.now()
      console.log(`[bzComfy] Image received: ${data.final ? 'FINAL' : 'intermediate'} (${data.images.length} image(s))`)
      const img = data.images[0]
      // Track which image to show when done fires.
      // Once a final:true image is identified, ignore all later events.
      if (!state.pendingFinalLocked) {
        state.pendingFinalImage = img
        if (data.final) state.pendingFinalLocked = true
      }
      // Show intermediate images immediately for live feedback, but only
      // while we haven't yet identified the definitive final image.
      // This prevents the compare node (runs after final save) from showing.
      if (!state.pendingFinalLocked) {
        fetchAndShowImage(img)
          .catch(err => showStatus(`Error cargando imagen: ${err.message}`, 'error'))
      }
      break
    }

    case 'done':
      console.log(`[bzComfy] DONE. Executed ${state.executedNodes.length} nodes total.`)
      state.lastActivityTime = Date.now()
      // El prompt que generó esta imagen es el que se usó al lanzarla
      if (state.pendingPrompt) state.imagePrompt = state.pendingPrompt
      // Fetch the definitive final image exactly once — no race conditions.
      if (state.pendingFinalImage) {
        const img = state.pendingFinalImage
        fetchAndShowImage(img)
          .catch(err => showStatus(`Error cargando imagen final: ${err.message}`, 'error'))
      }
      finishGeneration()
      break

    case 'error':
      console.error(`[bzComfy] ERROR: ${data.message || 'Unknown'}. Executed nodes so far:`, state.executedNodes.slice(-5))
      setGenerating(false)
      showProgressPanel(false)
      showStatus(data.message || 'Error desconocido en ComfyUI', 'error')
      if (state.eventSource) { state.eventSource.close(); state.eventSource = null }
      break
  }
}

function finishGeneration() {
  setGenerating(false)
  setNode('Completado')
  setProgressIndeterminate(false)
  el('progress-fill').style.width = '100%'

  setTimeout(() => {
    showProgressPanel(false)
    el('preview-badge').classList.add('hidden')
    el('stream-float').classList.add('hidden')
  }, 1200)

  if (state.eventSource) { state.eventSource.close(); state.eventSource = null }
}

// â”€â”€ UI helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function stopGeneration() {
  const btn = el('stop-btn')
  btn.textContent = 'Parando...'
  btn.disabled = true
  try {
    // Cancela solo esta generación: /api/stop pararía también la de otro cliente
    await apiFetch(state.promptId ? `/api/cancel/${state.promptId}` : '/api/stop', { method: 'POST' })
  } finally {
    btn.textContent = 'Parar'
    btn.disabled = false
  }
}

function setGenerating(value) {
  state.generating = value
  state.hasProgress = false
  const btn = el('generate-btn')
  const label = getActionLabel()
  btn.disabled = value
  el('btn-label').textContent = value ? (label === 'Escalar' ? 'Escalando...' : 'Generando...') : label
  el('btn-spinner').classList.toggle('hidden', !value)
  el('stop-btn').classList.toggle('hidden', !value)
}

function showStatus(msg, type = 'info') {
  const s = el('status')
  s.textContent = msg
  s.className = `status ${type}`
  s.classList.remove('hidden')
}

function clearStatus() {
  const s = el('status')
  s.textContent = ''
  s.className = 'status hidden'
}

function resetViewer() {
  imageRequestSeq++  // descarta descargas pendientes de la generación anterior
  const img = el('result-img')
  img.className = 'hidden'
  img.src = ''
  el('placeholder').classList.remove('hidden')
  el('preview-badge').classList.add('hidden')
  el('stream-float').classList.add('hidden')
  el('stream-float-img').src = ''
  state.currentImageSrc = null
  state.currentImageFilename = null
  // Sin imagen no hay nada que retocar (la barra mantiene el nombre de la anterior)
  el('retouch-btn').disabled = true
  resetImageView()
}

function setFullscreen(on) {
  el('image-wrap').classList.toggle('fullscreen', on)
  el('fullscreen-bar').classList.toggle('hidden', !on)
  resetImageView()
}

function downloadImage() {
  if (!state.currentImageSrc || !state.currentImageFilename) return
  const a = document.createElement('a')
  a.href = state.currentImageSrc
  a.download = state.currentImageFilename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

function showImage(src, isPreview, filename) {
  if (isPreview) {
    // Latent preview → ventana flotante, no toca el visor principal
    el('stream-float-img').src = src
    el('stream-float').classList.remove('hidden')
    return
  }

  // Imagen real → visor principal
  const img = el('result-img')
  const info = el('image-info')
  img.onload = () => {
    img.classList.remove('hidden')
    img.classList.add('fade-in')
    el('placeholder').classList.add('hidden')
    resetImageView()
    if (filename) {
      el('image-filename').textContent = filename
      el('image-dimensions').textContent = `${img.naturalWidth} × ${img.naturalHeight} px`
      info.classList.remove('hidden')
      state.currentImageSrc = src
      state.currentImageFilename = filename
      el('retouch-btn').disabled = false
    }
  }
  img.src = src
  el('preview-badge').classList.add('hidden')
}

function showProgressPanel(visible) {
  el('progress-panel').classList.toggle('hidden', !visible)
}

function showNoPreviewHint(visible) {
  el('no-preview-hint').classList.toggle('hidden', !visible)
}

function setProgressIndeterminate(on) {
  el('progress-fill').classList.toggle('indeterminate', on)
}

function setNode(title) {
  el('node-name').textContent = title || '-'
}

function setStep(step, total) {
  if (total > 0) {
    el('progress-fill').style.width = `${(step / total) * 100}%`
    el('step-label').textContent = `${step} / ${total}`
  } else {
    el('step-label').textContent = ''
  }
}

// ── Retoque: minichat con el LLM sobre la imagen generada ────────────────────
// Ventana modal con su propia conversación: se habla en español, el modelo mantiene
// el prompt en inglés y la imagen solo se genera cuando el usuario lo pide.

const RETOUCH_KEY = 'bzcomfy_retouch_chat'
const RETOUCH_TURNS_MAX = 10

const retouch = {
  open: false,
  chat: [],            // turnos: { role, content, imageUrl?, imagePrompt?, prompt?, changes?, thinking? }
  prompt: '',
  promptFor: '',       // imagen (filename) a la que pertenece el prompt
  draft: '',
  src: null,           // imagen que muestra el modal
  preview: null,       // latent preview durante la generación
  pendingImage: false, // imagen preparada con «Enseñar»
  sending: null,       // turno optimista mientras piensa el modelo
  live: null,          // { stage, thinking, text, thinkOpen } — avance del turno en curso
  error: null,         // error de generación
  chatError: null,     // error de la conversación
  generating: false,
  agentRunning: false,
  agentStop: false,
  progress: null,      // { label, percent }
  imageCache: { src: null, data: null },
  uploaded: null,      // { src, name } — imagen del visor ya subida a ComfyUI para editar
  imageSize: null,     // { src, w, h } — medidas de la imagen del visor (tamaño por defecto en edición)
  sizeDefault: null,   // { megapixel, aspectRatio } que se aplicó como tamaño por defecto
  opts: null,          // ajustes de imagen del modal (workflow, modelo, LoRA, resolución…)
}

/** Ajustes del workflow elegido en el modal. En modo edición el texto que se mantiene es
 *  una instrucción de cambio sobre una imagen existente, no la descripción de una nueva. */
const retouchEditMode = () => !!retouchWorkflow()?.hasMultiImageInput

const retouchCurrentSrc = () => retouch.src || state.currentImageSrc || ''
const retouchImageRef = () => state.currentImageFilename || 'imagen'

function initRetouch() {
  const turns = el('rt-agent-turns')
  turns.innerHTML = Array.from({ length: RETOUCH_TURNS_MAX }, (_, i) => i + 1)
    .map(n => `<option value="${n}"${n === 3 ? ' selected' : ''}>${n}</option>`)
    .join('')

  el('retouch-btn').addEventListener('click', openRetouch)
  el('rt-x-btn').addEventListener('click', requestRetouchClose)
  el('rt-close-btn').addEventListener('click', requestRetouchClose)
  el('rt-cancel-btn').addEventListener('click', cancelRetouch)
  el('rt-generate-btn').addEventListener('click', async () => {
    const result = await retouchGenerate(retouch.prompt)
    if (result) renderRetouch()
  })
  el('rt-teach-btn').addEventListener('click', () => {
    retouch.pendingImage = !retouch.pendingImage
    renderRetouch()
    if (retouch.pendingImage) el('rt-draft').focus()
  })
  el('rt-pending-remove').addEventListener('click', () => { retouch.pendingImage = false; renderRetouch() })
  el('rt-reset-prompt-btn').addEventListener('click', () => {
    retouch.prompt = state.imagePrompt || ''
    saveRetouch()
    renderRetouch()
  })
  el('rt-clear-btn').addEventListener('click', clearRetouch)
  el('rt-send-btn').addEventListener('click', sendRetouch)
  el('rt-agent-btn').addEventListener('click', runRetouchAgentic)

  // Ajustes del generador: el workflow va en su fila y el resto en su ventana
  el('rt-workflow-select').addEventListener('change', e => onRetouchOptionChange(e.target))
  el('rt-opts-btn').addEventListener('click', openRetouchOptions)
  el('rt-opts-x-btn').addEventListener('click', closeRetouchOptions)
  el('rt-opts-close-btn').addEventListener('click', closeRetouchOptions)
  el('rt-opts-reset-btn').addEventListener('click', () => {
    const wf = retouchWorkflow()
    retouch.opts = defaultsForWorkflow(wf)
    retouch.sizeDefault = editSizeDefaults(wf)
    renderRetouchImageOptions()
    renderRetouch()
  })
  el('rt-opts-modal').addEventListener('mousedown', e => {
    if (e.target === e.currentTarget) closeRetouchOptions()
  })
  el('rt-opts-body').addEventListener('input', e => onRetouchOptionInput(e.target))
  el('rt-opts-body').addEventListener('change', e => onRetouchOptionChange(e.target))

  // Visor a pantalla completa con zoom y arrastre (mismo gesto que el visor principal)
  resetRetouchLightbox = initImageInteraction(el('rt-lightbox-wrap'), el('rt-lightbox-img'))
  el('rt-fullscreen-btn').addEventListener('click', openRetouchLightbox)
  el('rt-lightbox-close-btn').addEventListener('click', closeRetouchLightbox)
  el('rt-lightbox-reset-btn').addEventListener('click', () => resetRetouchLightbox())
  el('rt-lightbox-download-btn').addEventListener('click', () => {
    const src = retouchCurrentSrc()
    if (!src) return
    const a = document.createElement('a')
    a.href = src
    a.download = state.currentImageFilename || 'imagen.png'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  })
  el('rt-lightbox').addEventListener('mousedown', e => {
    if (e.target === e.currentTarget) closeRetouchLightbox()
  })

  el('rt-prompt').addEventListener('input', e => {
    retouch.prompt = e.target.value
    saveRetouch()
    renderRetouch()
  })
  el('rt-draft').addEventListener('input', e => {
    retouch.draft = e.target.value
    updateRetouchControls()
  })
  el('rt-draft').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendRetouch() }
  })
  // «Usar este prompt» en una respuesta del modelo
  el('rt-messages').addEventListener('click', e => {
    const btn = e.target.closest('[data-use-prompt]')
    if (!btn) return
    const entries = retouch.sending ? [...retouch.chat, retouch.sending] : retouch.chat
    const entry = entries[Number(btn.dataset.usePrompt)]
    if (entry?.prompt) {
      retouch.prompt = entry.prompt
      saveRetouch()
      renderRetouch()
    }
  })
  // Clic en el fondo oscuro: cierra (salvo mientras genera)
  el('retouch-modal').addEventListener('mousedown', e => {
    if (e.target === e.currentTarget) requestRetouchClose()
  })
}

// ── Persistencia (localStorage: la conversación es del navegador) ────────────

function loadRetouchSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(RETOUCH_KEY) || 'null')
    if (!saved) return
    if (Array.isArray(saved.chat)) retouch.chat = saved.chat.slice(-60)
    if (typeof saved.prompt === 'string') retouch.prompt = saved.prompt
    if (typeof saved.promptFor === 'string') retouch.promptFor = saved.promptFor
  } catch { /* datos corruptos: se empieza de cero */ }
}

function saveRetouch() {
  try {
    localStorage.setItem(RETOUCH_KEY, JSON.stringify({
      chat: retouch.chat.slice(-60),
      prompt: retouch.prompt,
      promptFor: retouch.promptFor,
    }))
  } catch { /* sin cuota: se pierde el guardado, la sesión sigue */ }
}

// ── Abrir / cerrar ──────────────────────────────────────────────────────────

function openRetouch() {
  if (!state.currentImageSrc) return
  loadRetouchSaved()
  const here = state.currentImageFilename || ''
  // Si el prompt guardado es de otra imagen, se parte del prompt de esta
  if (retouch.promptFor !== here || !retouch.prompt) {
    retouch.prompt = state.imagePrompt || el('prompt').value.trim() || retouch.prompt
    retouch.promptFor = here
  }
  // Los ajustes arrancan con lo que hay puesto en la barra lateral
  if (!retouch.opts) retouch.opts = readSidebarOptions()
  retouch.src = state.currentImageSrc
  retouch.preview = null
  retouch.error = null
  retouch.chatError = null
  retouch.live = null
  retouch.pendingImage = false
  retouch.open = true
  closeRetouchOptions()
  closeRetouchLightbox()
  el('retouch-modal').classList.remove('hidden')
  renderRetouchImageOptions()
  renderRetouch()
  // Mide la imagen del visor: en edición su tamaño es el valor por defecto
  void refreshRetouchImageSize()
  el('rt-draft').focus()
}

function requestRetouchClose() {
  if (retouch.generating || retouch.agentRunning) return
  retouch.open = false
  el('retouch-modal').classList.add('hidden')
}

// ── Ajustes de imagen del modal ──────────────────────────────────────────
// El workflow manda: cada uno declara qué admite (modelo base, LoRA, resolución,
// escalado, pasos, prompt negativo) y solo se enseña lo que tiene.

function retouchWorkflow() {
  return workflowById(retouch.opts?.workflow) ?? null
}

/** Ajustes por defecto de un workflow (lo que usaría la barra lateral al elegirlo). */
function defaultsForWorkflow(wf) {
  // En edición (Qwen Image Edit) el tamaño por defecto es el de la imagen de entrada:
  // el workflow reescala la salida a megapíxeles + proporción, y sin esto se recortaba
  // a 1:1 / 0,6 MP cualquier imagen que no fuese cuadrada.
  const editSize = editSizeDefaults(wf)
  return {
    workflow: wf?.id ?? '',
    baseModel: wf?.modelControl?.defaultModel ?? '',
    loraName: '',
    loraStrength: 1,
    powerLoraUpdates: (wf?.powerLoras ?? []).map(l => ({ key: l.key, on: l.on, strength: l.strength })),
    megapixel: editSize?.megapixel ?? (wf?.defaultMegapixel != null ? String(wf.defaultMegapixel) : ''),
    aspectRatio: editSize?.aspectRatio ?? wf?.defaultAspectRatio ?? '',
    upscalerResolution: wf?.upscalerControls?.defaultResolution ?? null,
    grainIntensity: wf?.upscalerControls?.defaultGrainIntensity ?? null,
    finalGrainIntensity: wf?.upscalerControls?.defaultFinalGrainIntensity ?? null,
    samplerSteps: wf?.samplerStepsControl?.defaultSteps ?? null,
    seed: null,
    negativePrompt: wf?.defaultNegativePrompt ?? '',
  }
}

// ── Tamaño de la imagen de entrada (modo edición) ────────────────────────────

/** Redondea los megapíxeles a los pasos que admite el workflow. */
function snapMegapixels(wf, mp) {
  const range = wf?.resolutionOptions?.megapixelRange
  if (range) {
    const step = Number(range.step) || 0.1
    const min = Number(range.min) || 0.1
    const max = Number(range.max) || 16
    const snapped = Math.round(mp / step) * step
    return String(Number(Math.min(Math.max(snapped, min), max).toFixed(2)))
  }
  const list = (wf?.resolutionOptions?.megapixels ?? []).map(Number).filter(n => Number.isFinite(n))
  if (!list.length) return ''
  return String(list.reduce((best, v) => (Math.abs(v - mp) < Math.abs(best - mp) ? v : best), list[0]))
}

/** Proporción de la lista del workflow más parecida a la de la imagen (en logaritmo). */
function nearestAspectRatio(wf, width, height) {
  const list = wf?.resolutionOptions?.aspectRatios ?? []
  if (!list.length || !width || !height) return ''
  const target = Math.log(width / height)
  let best = list[0]
  let bestDiff = Infinity
  for (const label of list) {
    const m = String(label).match(/(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)/)
    if (!m) continue
    const diff = Math.abs(Math.log(Number(m[1]) / Number(m[2])) - target)
    if (diff < bestDiff) { bestDiff = diff; best = label }
  }
  return best
}

/** Tamaño por defecto en un workflow que edita una imagen existente: el de la entrada.
 *  Devuelve null si el workflow no es de edición o aún no se ha medido la imagen. */
function editSizeDefaults(wf) {
  if (!wf?.hasMultiImageInput || !wf?.hasResolutionControl) return null
  const size = retouch.imageSize
  if (!size?.w || !size?.h) return null
  return {
    megapixel: snapMegapixels(wf, (size.w * size.h) / 1_000_000),
    aspectRatio: nearestAspectRatio(wf, size.w, size.h),
  }
}

/** Mide la imagen del modal (la del visor). Si el tamaño que había puesto era el de
 *  antes (nadie lo ha cambiado a mano), se cambia por el de esta imagen. */
async function refreshRetouchImageSize() {
  const src = retouchCurrentSrc()
  if (!src || retouch.imageSize?.src === src) return
  try {
    const img = new Image()
    img.src = src
    await img.decode()
    if (retouchCurrentSrc() !== src) return   // la imagen cambió mientras tanto
    const previous = retouch.sizeDefault
    retouch.imageSize = { src, w: img.naturalWidth, h: img.naturalHeight }
    const next = editSizeDefaults(retouchWorkflow())
    retouch.sizeDefault = next
    const opts = retouch.opts
    const untouched = !previous
      || (String(opts?.megapixel ?? '') === String(previous.megapixel ?? '')
        && String(opts?.aspectRatio ?? '') === String(previous.aspectRatio ?? ''))
    if (next && opts && untouched) {
      opts.megapixel = next.megapixel
      opts.aspectRatio = next.aspectRatio
    }
    renderRetouchImageOptions()
  } catch { /* sin medidas: se queda el tamaño del workflow */ }
}

/** LoRAs del servidor: se piden una vez y se recuerdan. */
async function loadRetouchLoras() {
  if (state.loras?.length) return state.loras
  try {
    const res = await apiFetch('/api/loras')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    state.loras = await res.json()
  } catch (err) {
    state.loras = []
    retouch.lorasError = err.message
  }
  return state.loras
}

const num = (value, fallback) => (value == null || value === '' || isNaN(Number(value)) ? fallback : Number(value))

/** Cuántos ajustes difieren de los del workflow (para el globito del botón). */
function retouchChangedCount() {
  const opts = retouch.opts
  const wf = retouchWorkflow()
  if (!opts || !wf) return 0
  const base = defaultsForWorkflow(wf)
  const numeric = new Set(['loraStrength', 'grainIntensity', 'finalGrainIntensity', 'upscalerResolution', 'samplerSteps'])
  let changed = 0
  for (const key of ['baseModel', 'loraName', 'loraStrength', 'megapixel', 'aspectRatio',
    'upscalerResolution', 'grainIntensity', 'finalGrainIntensity', 'samplerSteps', 'negativePrompt', 'seed']) {
    // Lo que el workflow no declara no se compara: no hay referencia y saldría falso
    if (base[key] == null || base[key] === '') continue
    if (numeric.has(key)) {
      if (num(opts[key], base[key]) !== num(base[key], 0)) changed++
    } else if (String(opts[key] ?? '') !== String(base[key])) changed++
  }
  // LoRAs del workflow: cuenta si hay alguno distinto del guardado
  const powerBase = base.powerLoraUpdates ?? []
  const powerNow = opts.powerLoraUpdates ?? []
  if (powerNow.some(u => {
    const b = powerBase.find(x => x.key === u.key)
    return !b || b.on !== u.on || b.strength !== u.strength
  })) changed++
  return changed
}

/** Pinta el selector de workflow (en el modal), el globito y el cuerpo de la ventana de ajustes. */
function renderRetouchImageOptions() {
  const opts = retouch.opts
  const body = el('rt-opts-body')
  const select = el('rt-workflow-select')
  const badge = el('rt-opts-count')
  const title = el('rt-opts-title')
  if (!opts) { body.innerHTML = ''; return }

  // Workflow: va en la fila del generador, no dentro de la ventana de opciones
  select.innerHTML = state.workflows.length
    ? state.workflows.map(w => `<option value="${escAttr(w.id)}"${w.id === opts.workflow ? ' selected' : ''}>${escHtml(w.label)}</option>`).join('')
    : '<option value="">Sin workflows</option>'
  if (opts.workflow) select.value = opts.workflow

  const wf = retouchWorkflow()
  const changed = retouchChangedCount()
  badge.textContent = String(changed)
  badge.classList.toggle('hidden', changed === 0)
  title.textContent = wf ? `Ajustes del generador · ${wf.label}` : 'Ajustes del generador'

  if (!wf) {
    body.innerHTML = '<p class="rt-hint">Cargando workflows…</p>'
    return
  }

  const html = []

  // Modelo base
  if (wf.hasModelControl && wf.modelControl) {
    const list = wf.modelControl.options ?? []
    html.push(`<label class="rt-opt"><span>${escHtml(wf.modelControl.label || 'Modelo base')}</span><div class="select-wrap"><select data-opt="baseModel">${
      list.map(m => `<option value="${escAttr(m)}"${m === opts.baseModel ? ' selected' : ''}>${escHtml(m)}</option>`).join('')
    }</select></div></label>`)
  }

  // LoRA de estilo
  if (wf.hasLora) {
    if (!state.loras) loadRetouchLoras().then(renderRetouchImageOptions)
    const loras = state.loras ?? []
    html.push(`<label class="rt-opt"><span>LoRA de estilo</span><div class="select-wrap"><select data-opt="loraName">${
      `<option value="">Sin LoRA</option>` + loras.map(l => `<option value="${escAttr(l)}"${l === opts.loraName ? ' selected' : ''}>${escHtml(l)}</option>`).join('')
    }</select></div></label>`)
    html.push(`<label class="rt-opt"><span>Fuerza del LoRA <b>${num(opts.loraStrength, 1).toFixed(2)}</b></span>
      <input type="range" data-opt="loraStrength" min="0" max="2" step="0.05" value="${num(opts.loraStrength, 1)}" /></label>`)
    if (retouch.lorasError) html.push(`<p class="rt-hint">No se pudo leer la lista de LoRAs: ${escHtml(retouch.lorasError)}</p>`)
  }

  // LoRAs del workflow (Power Lora Loader)
  if (wf.hasPowerLora && wf.powerLoras?.length) {
    html.push('<div class="rt-opt-group"><span class="rt-opt-title">LoRAs activos</span>')
    wf.powerLoras.forEach((lora, i) => {
      const current = opts.powerLoraUpdates?.find(u => u.key === lora.key) ?? lora
      html.push(`<div class="rt-lora-row">
        <label class="rt-lora-head"><input type="checkbox" data-power-opt="${i}"${current.on ? ' checked' : ''} />
          <span title="${escAttr(lora.name)}">${escHtml((lora.name || lora.key).replace(/\.safetensors$/i, ''))}</span>
          <b class="rt-lora-num">${num(current.strength, 1).toFixed(2)}</b></label>
        <input type="range" data-power-strength="${i}" min="0" max="2" step="0.05" value="${num(current.strength, 1)}" />
      </div>`)
    })
    html.push('</div>')
  }

  // Resolución (megapíxeles + proporción)
  if (wf.hasResolutionControl) {
    const range = wf.resolutionOptions?.megapixelRange
    const mpList = wf.resolutionOptions?.megapixels ?? []
    const mpField = range
      ? `<input type="number" data-opt="megapixel" min="${range.min ?? 0.1}" max="${range.max ?? 16}" step="${range.step ?? 0.1}" value="${escAttr(opts.megapixel)}" />`
      : `<div class="select-wrap"><select data-opt="megapixel">${
          mpList.map(v => `<option value="${escAttr(v)}"${String(v) === String(opts.megapixel) ? ' selected' : ''}>${escHtml(v)} MP</option>`).join('')
        }</select></div>`
    const arList = wf.resolutionOptions?.aspectRatios ?? []
    html.push(`<div class="rt-opt-row">
      <label class="rt-opt"><span>Megapíxeles</span>${mpField}</label>
      <label class="rt-opt"><span>Proporción</span><div class="select-wrap"><select data-opt="aspectRatio">${
        arList.map(v => `<option value="${escAttr(v)}"${String(v) === String(opts.aspectRatio) ? ' selected' : ''}>${escHtml(v)}</option>`).join('')
      }</select></div></label>
    </div>`)
    // En edición se dice de dónde sale el tamaño que viene puesto
    const editSize = editSizeDefaults(wf)
    if (editSize) {
      const size = retouch.imageSize
      html.push(`<p class="rt-hint">Por defecto, el tamaño de la imagen de entrada${
        size ? ` (${size.w} × ${size.h})` : ''
      }: ${escHtml(editSize.megapixel)} MP · ${escHtml(editSize.aspectRatio)}.</p>`)
    }
  }

  // Escalado y grano
  const up = wf.upscalerControls
  if (wf.hasUpscalerControls && up) {
    if (up.hasScale) {
      html.push(`<label class="rt-opt"><span>Resolución del escalado <b>${num(opts.upscalerResolution, up.defaultResolution ?? 2048)} px</b></span>
        <input type="range" data-opt="upscalerResolution" min="512" max="${up.maxResolution || 4096}" step="64" value="${num(opts.upscalerResolution, up.defaultResolution ?? 2048)}" /></label>`)
    }
    if (up.hasGrain) {
      html.push(`<label class="rt-opt"><span>Grano <b>${num(opts.grainIntensity, up.defaultGrainIntensity ?? 0).toFixed(3)}</b></span>
        <input type="range" data-opt="grainIntensity" min="0" max="0.1" step="0.005" value="${num(opts.grainIntensity, up.defaultGrainIntensity ?? 0)}" /></label>`)
    }
    if (up.hasFinalGrain) {
      const max = up.finalGrainType === 'ImageAddNoise' ? 0.2 : up.finalGrainType === 'FastFilmGrain' ? 0.1 : 1
      html.push(`<label class="rt-opt"><span>Grano final <b>${num(opts.finalGrainIntensity, up.defaultFinalGrainIntensity ?? 0).toFixed(3)}</b></span>
        <input type="range" data-opt="finalGrainIntensity" min="0" max="${max}" step="${max / 40}" value="${num(opts.finalGrainIntensity, up.defaultFinalGrainIntensity ?? 0)}" /></label>`)
    }
  }

  // Pasos del sampler
  const steps = wf.samplerStepsControl
  if (wf.hasSamplerStepsControl && steps) {
    html.push(`<label class="rt-opt"><span>${escHtml(steps.label || 'Pasos')} <b>${num(opts.samplerSteps, steps.defaultSteps ?? steps.min)}</b></span>
      <input type="range" data-opt="samplerSteps" min="${steps.min}" max="${steps.max}" step="1" value="${num(opts.samplerSteps, steps.defaultSteps ?? steps.min)}" /></label>`)
  }

  // Prompt negativo
  if (wf.hasNegativePrompt) {
    html.push(`<label class="rt-opt"><span>Prompt negativo</span>
      <textarea data-opt="negativePrompt" rows="2" placeholder="${escAttr(wf.defaultNegativePrompt || 'Lo que no quieres que aparezca')}">${escHtml(opts.negativePrompt ?? '')}</textarea></label>`)
  }

  // Semilla
  html.push(`<label class="rt-opt"><span>Semilla <span class="rt-opt-hint">vacía = aleatoria</span></span>
    <input type="number" data-opt="seed" min="0" step="1" value="${opts.seed == null ? '' : escAttr(opts.seed)}" /></label>`)

  if (wf.hasMultiImageInput) {
    html.push('<p class="rt-hint">Edita la imagen que está en el visor: se usará como entrada (ignora lo subido en el panel).</p>')
  } else if (wf.hasImageInput) {
    html.push('<p class="rt-hint">Este workflow usa la imagen subida en el panel izquierdo.</p>')
  }

  body.innerHTML = html.join('')
  // El globito del botón cuenta lo que se ha tocado respecto al workflow
  badge.textContent = String(retouchChangedCount())
  // Los textos dependen del modo (generar o editar la imagen del visor)
  applyRetouchModeCopy()
}

/** Abre / cierra la ventana de ajustes del generador. */
function openRetouchOptions() {
  renderRetouchImageOptions()
  el('rt-opts-modal').classList.remove('hidden')
}

function closeRetouchOptions() {
  el('rt-opts-modal').classList.add('hidden')
}

const retouchOptionsOpen = () => !el('rt-opts-modal').classList.contains('hidden')

/** Cambio mientras se arrastra o se escribe: actualiza el valor y su etiqueta, sin repintar. */
function onRetouchOptionInput(target) {
  const opts = retouch.opts
  if (!opts) return
  const name = target.dataset?.opt
  const powerStrength = target.dataset?.powerStrength

  if (powerStrength != null) {
    const wf = retouchWorkflow()
    const lora = wf?.powerLoras?.[Number(powerStrength)]
    if (!lora) return
    const list = opts.powerLoraUpdates?.length
      ? opts.powerLoraUpdates
      : (wf.powerLoras ?? []).map(l => ({ key: l.key, on: l.on, strength: l.strength }))
    opts.powerLoraUpdates = list.map(u => (u.key === lora.key ? { ...u, strength: Number(target.value) } : u))
    const label = target.closest('.rt-lora-row')?.querySelector('.rt-lora-num')
    if (label) label.textContent = Number(target.value).toFixed(2)
    return
  }

  if (!name || name === 'workflow') return   // el workflow se atiende en «change»: reinicia sus ajustes
  const raw = target.value

  if (name === 'seed') {
    const trimmed = String(raw).trim()
    const parsed = parseInt(trimmed, 10)
    opts.seed = trimmed !== '' && !isNaN(parsed) ? parsed : null
    return
  }
  if (name === 'loraStrength' || name === 'grainIntensity' || name === 'finalGrainIntensity') {
    opts[name] = Number(raw)
  } else if (name === 'upscalerResolution' || name === 'samplerSteps') {
    opts[name] = parseInt(raw, 10)
  } else {
    opts[name] = raw
  }

  // El número que acompaña al control
  const badge = target.closest('.rt-opt')?.querySelector('b')
  if (badge) {
    if (name === 'loraStrength' || name === 'grainIntensity' || name === 'finalGrainIntensity') {
      badge.textContent = Number(raw).toFixed(name === 'loraStrength' ? 2 : 3)
    } else if (name === 'upscalerResolution') {
      badge.textContent = `${parseInt(raw, 10)} px`
    } else {
      badge.textContent = raw
    }
  }
  refreshRetouchBadge()
}

/** Globito del botón de opciones: cuántos ajustes difieren del workflow. */
function refreshRetouchBadge() {
  const badge = el('rt-opts-count')
  const changed = retouchChangedCount()
  badge.textContent = String(changed)
  badge.classList.toggle('hidden', changed === 0)
}

/** Cambios que reinician algo: workflow y LoRAs del workflow. */
function onRetouchOptionChange(target) {
  const opts = retouch.opts
  if (!opts) return
  if (target.dataset?.opt === 'workflow') {
    const wf = workflowById(target.value)
    const next = defaultsForWorkflow(wf)
    retouch.opts = { ...next }
    retouch.sizeDefault = editSizeDefaults(wf)
    if (wf?.hasLora) loadRetouchLoras().then(renderRetouchImageOptions)
    renderRetouchImageOptions()
    renderRetouch()
    // Al entrar en un workflow de edición, el tamaño sale de la imagen del visor
    if (wf?.hasMultiImageInput) void refreshRetouchImageSize()
    return
  }
  const powerIndex = target.dataset?.powerOpt
  if (powerIndex != null) {
    const wf = retouchWorkflow()
    const lora = wf?.powerLoras?.[Number(powerIndex)]
    if (!lora) return
    const list = opts.powerLoraUpdates?.length
      ? opts.powerLoraUpdates
      : (wf.powerLoras ?? []).map(l => ({ key: l.key, on: l.on, strength: l.strength }))
    opts.powerLoraUpdates = list.map(u => (u.key === lora.key ? { ...u, on: target.checked } : u))
    refreshRetouchBadge()
    return
  }
  // Un <select> cambia con «change» y no siempre con «input»: el valor va por el mismo sitio
  if (target.dataset?.opt && target.tagName === 'SELECT') onRetouchOptionInput(target)
}

// ── Visor a pantalla completa del retoque ────────────────────────────────────
// Reutiliza el zoom/pan del visor principal (initImageInteraction) sobre su propio
// contenedor. Es una capa por encima del modal: Escape cierra primero este visor.

let resetRetouchLightbox = () => {}

function openRetouchLightbox() {
  const src = retouchCurrentSrc()
  if (!src) return
  const img = el('rt-lightbox-img')
  el('rt-lightbox-name').textContent = state.currentImageFilename || ''
  img.classList.add('hidden')                 // hasta que cargue, sin saltos de tamaño
  img.src = src
  el('rt-lightbox').classList.remove('hidden')
  img.onload = () => {
    img.classList.remove('hidden')
    resetRetouchLightbox()
  }
}

function closeRetouchLightbox() {
  el('rt-lightbox').classList.add('hidden')
  el('rt-lightbox-img').src = ''
}

const retouchLightboxOpen = () => !el('rt-lightbox').classList.contains('hidden')

/** Escape: cierra la capa de arriba (visor → ajustes → modal). Devuelve si hizo algo. */
function retouchEscape() {
  if (retouchOptionsOpen()) { closeRetouchOptions(); return true }
  if (retouchLightboxOpen()) { closeRetouchLightbox(); return true }
  if (retouch.open) { requestRetouchClose(); return true }
  return false
}

// ── Pintado ─────────────────────────────────────────────────────────────────

function setRetouchImage(src) {
  const img = el('rt-img')
  if (img.getAttribute('src') !== src) img.src = src
}

/** Textos que dependen del workflow elegido: editar una imagen existente no se pide igual
 *  que describir una imagen nueva. */
function applyRetouchModeCopy() {
  const editMode = retouchEditMode()
  el('rt-prompt-label').textContent = editMode ? 'Instrucción de edición (en inglés)' : 'Prompt de la imagen'
  el('rt-prompt').placeholder = editMode
    ? 'Qué cambiar de la imagen. El modelo lo mantiene como una instrucción corta en inglés.'
    : 'El prompt que quieres mejorar. El modelo lo mantiene en inglés.'
  const hint = el('rt-edit-hint')
  hint.classList.toggle('hidden', !editMode)
  hint.textContent = editMode
    ? 'Edición de imagen: la entrada es la imagen del visor (no lo subido en el panel) y el texto es una orden de cambio, no una descripción.'
    : ''
}

function renderRetouch() {
  setRetouchImage(retouch.preview || retouchCurrentSrc())
  const promptEl = el('rt-prompt')
  if (promptEl.value !== retouch.prompt) promptEl.value = retouch.prompt

  const draftEl = el('rt-draft')
  if (draftEl.value !== retouch.draft) draftEl.value = retouch.draft

  const original = state.imagePrompt || ''
  el('rt-reset-prompt-btn').classList.toggle('hidden', !original || original === retouch.prompt)
  el('rt-teach-btn').setAttribute('aria-pressed', retouch.pendingImage ? 'true' : 'false')
  el('rt-pending').classList.toggle('hidden', !retouch.pendingImage)
  applyRetouchModeCopy()
  const pendingImg = el('rt-pending-img')
  const src = retouchCurrentSrc()
  if (pendingImg.getAttribute('src') !== src) pendingImg.src = src
  el('rt-clear-btn').classList.toggle('hidden', retouch.chat.length === 0)

  const errBox = el('rt-error')
  errBox.classList.toggle('hidden', !retouch.chatError)
  errBox.textContent = retouch.chatError || ''
  const genBox = el('rt-gen-error')
  genBox.classList.toggle('hidden', !retouch.error)
  genBox.textContent = retouch.error || ''

  renderRetouchMessages()
  renderRetouchProgress()
  updateRetouchControls()
}

function renderRetouchProgress() {
  const box = el('rt-progress')
  const p = retouch.progress
  box.classList.toggle('hidden', !p)
  if (!p) return
  el('rt-progress-label').textContent = p.label || 'Generando…'
  el('rt-progress-pct').textContent = p.percent == null ? (p.step || '') : `${p.percent}%`
  el('rt-progress-fill').style.width = `${p.percent ?? 0}%`
}

/** Texto del turno en curso que ya se puede enseñar: fuera las etiquetas del protocolo
 *  (`<intent>…</intent>`, `<reply>`) y cualquier etiqueta a medio escribir. */
function visibleRetouchText(raw) {
  return String(raw || '')
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .replace(/<intent>[\s\S]*?(<\/intent>|$)/gi, '')
    .replace(/<\/?(reply|prompt|edits|sections)>/gi, '')
    .replace(/<\/?[a-z][a-z0-9]*$/i, '')
    .replace(/<\/?$/, '')
    .trimStart()
}

function renderRetouchMessages() {
  const box = el('rt-messages')
  const entries = retouch.sending ? [...retouch.chat, retouch.sending] : retouch.chat
  const live = retouch.live

  if (entries.length === 0 && !live) {
    box.innerHTML = '<p class="rt-hint">Cuenta qué quieres cambiar o pide ideas. El modelo mantiene el prompt en inglés y la imagen no se genera hasta que pulses «Generar imagen».</p>'
    return
  }

  // Antes de repintar: ¿se había desplegado el razonamiento en curso? (si no, se vuelve a cerrar
  // en cada trozo que llega)
  const liveDetails = box.querySelector('.rt-think-live')
  if (liveDetails && live) live.thinkOpen = liveDetails.open
  // Si el usuario está leyendo más arriba, no se le baja la conversación de golpe
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80

  const bubbles = entries.map((entry, i) => {
    const changes = entry.changes?.length
      ? `<details class="rt-changes"><summary>${entry.changes.length === 1 ? '1 cambio en el prompt' : `${entry.changes.length} cambios en el prompt`}</summary><ul>${
          entry.changes.map(c => `${c.before ? `<del>${escHtml(c.before)}</del>` : ''}${c.after ? `<ins>${escHtml(c.after)}</ins>` : ''}`).join('')
        }</ul></details>`
      : (entry.prompt ? `<span class="rt-rewritten">${retouchEditMode() ? 'Instrucción reescrita' : 'Prompt reescrito entero'}</span>` : '')
    const use = entry.prompt && entry.prompt !== retouch.prompt
      ? `<button class="rt-link" data-use-prompt="${i}">↺ Usar este prompt</button>`
      : ''
    // La imagen automática del modo edición es contexto, no algo que el usuario haya enseñado
    const chip = entry.imageUrl && !entry.autoImage ? '<span class="rt-chip">👁 mira una imagen</span>' : ''
    return `<div class="rt-msg ${entry.role}"><div class="rt-bubble">
      ${chip}
      ${entry.thinking ? `<details class="rt-think"><summary>Razonamiento</summary><p>${escHtml(entry.thinking)}</p></details>` : ''}
      <p>${escHtml(entry.content)}</p>
      ${changes || use ? `<div class="rt-msg-actions">${changes}${use}</div>` : ''}
    </div></div>`
  }).join('')

  // Turno en curso. El razonamiento va plegado y solo se anima mientras piensa; la
  // respuesta se enseña ya sin etiquetas, con un cursor mientras se escribe.
  let liveBubble = ''
  if (live) {
    const thinkingNow = live.stage === 'thinking'
    const text = visibleRetouchText(live.text)
    const stageLabel = RETOUCH_STAGE_TEXT[live.stage] || 'Pensando…'
    const thinkingBlock = live.thinking
      ? `<details class="rt-think rt-think-live${thinkingNow ? ' rt-think-now' : ''}"${live.thinkOpen ? ' open' : ''}>
          <summary>${thinkingNow
            ? '<span class="rt-spinner"></span><span class="rt-shimmer">Pensando…</span>'
            : 'Razonamiento'}</summary>
          <p>${escHtml(live.thinking)}</p>
        </details>`
      : ''
    // La línea de estado solo cuando no hay otra señal de actividad a la vista
    const showStage = !(thinkingNow && thinkingBlock) && (live.stage !== 'writing' || !text)
    const writing = live.stage === 'writing' && !!text
    liveBubble = `<div class="rt-msg assistant"><div class="rt-bubble">
        ${thinkingBlock}
        ${showStage ? `<p class="rt-live-stage"><span class="rt-spinner"></span>${escHtml(stageLabel)}</p>` : ''}
        ${text ? `<p>${escHtml(text)}${writing ? '<span class="rt-caret" aria-hidden="true"></span>' : ''}</p>` : ''}
      </div></div>`
  }

  box.innerHTML = bubbles + liveBubble
  if (nearBottom) box.scrollTop = box.scrollHeight
}

function updateRetouchControls() {
  const working = retouch.generating || retouch.agentRunning
  const busy = working || !!retouch.sending
  const hasPrompt = !!retouch.prompt.trim()

  const editMode = retouchEditMode()
  el('rt-send-btn').disabled = busy || (!retouch.draft.trim() && !retouch.pendingImage) || !hasPrompt
  // En modo edición la imagen del visor viaja en cada mensaje: no hay que prepararla
  el('rt-teach-btn').disabled = busy || !hasPrompt || editMode
  el('rt-teach-btn').title = editMode
    ? 'En este modo la imagen del visor ya se envía al modelo en cada mensaje'
    : 'Prepara esta imagen para enviarla al modelo con tu comentario'
  el('rt-agent-btn').disabled = busy || !retouch.draft.trim() || !hasPrompt
  el('rt-prompt').disabled = busy
  el('rt-draft').disabled = retouch.agentRunning
  el('rt-clear-btn').disabled = busy
  el('rt-agent-turns').disabled = busy
  el('rt-x-btn').disabled = working
  el('rt-reset-prompt-btn').disabled = busy
  // Mientras genera solo se ofrece «Cancelar»
  el('rt-cancel-btn').classList.toggle('hidden', !working)
  el('rt-close-btn').classList.toggle('hidden', working)
  el('rt-generate-btn').classList.toggle('hidden', working)
}

// ── Imagen para el modelo ───────────────────────────────────────────────────

/** Reduce la imagen antes de enseñársela al modelo: una 4K no le aporta nada y tarda mucho. */
async function toSmallJpeg(url) {
  const img = new Image()
  img.src = url
  // El navegador lanza errores crípticos («The source image cannot be decoded»)
  await img.decode().catch(() => { throw new Error('No se pudo leer la imagen para el modelo.') })
  const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

async function retouchImageData() {
  const src = retouchCurrentSrc()
  if (!src) throw new Error('No hay ninguna imagen que enseñar')
  if (retouch.imageCache.src !== src) retouch.imageCache = { src, data: await toSmallJpeg(src) }
  return retouch.imageCache.data
}

// ── Conversación ────────────────────────────────────────────────────────────

/**
 * Envía un turno y va contando el avance. El servidor responde por SSE:
 *   { type: 'stage', stage }  { type: 'thinking', delta }  { type: 'delta', text }
 *   { type: 'done', chat }    { type: 'error', message }
 * Devuelve la conversación entera.
 */
async function postRetouchTurn({ prompt, content, history, image, imageUrl, imagePrompt, mode, autoImage }, onEvent) {
  const res = await apiFetch('/api/retouch/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, content, history, image, imageUrl, imagePrompt, mode, autoImage }),
  })

  // Los errores de validación (mensaje vacío, imagen inválida) llegan como JSON
  if (!res.ok || !(res.headers.get('content-type') || '').includes('event-stream')) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || `Error ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let chat = null
  let failure = null

  const consume = (line) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    let event
    try { event = JSON.parse(trimmed.slice(5).trim()) } catch { return }
    if (event.type === 'done') chat = event.chat
    else if (event.type === 'error') failure = event.message || 'Error del LLM'
    else onEvent?.(event)
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl)
      buffer = buffer.slice(nl + 1)
      consume(line)
    }
  }
  if (buffer.trim()) consume(buffer)

  if (failure) throw new Error(failure)
  if (!Array.isArray(chat)) throw new Error('El servidor no devolvió la conversación')
  return chat
}

/** Estados del turno en curso, para que se vea que el modelo está trabajando. */
const RETOUCH_STAGE_TEXT = {
  thinking: 'Pensando…',
  writing: 'Escribiendo…',
  editing: 'Ajustando el prompt…',
  reviewing: 'Repasando el resultado…',
}

/** Envuelve un turno con el estado visible en el chat. */
async function streamRetouchTurn(body) {
  retouch.live = { stage: 'thinking', thinking: '', text: '', thinkOpen: false }
  renderRetouchMessages()
  return postRetouchTurn(body, (event) => {
    if (!retouch.live) return
    if (event.type === 'stage') {
      retouch.live.stage = event.stage
    } else if (event.type === 'thinking') {
      retouch.live.stage = 'thinking'
      retouch.live.thinking += event.delta || ''
    } else if (event.type === 'delta') {
      retouch.live.stage = 'writing'
      retouch.live.text += event.text || ''
    }
    renderRetouchMessages()
  }).finally(() => {
    retouch.live = null
    renderRetouchMessages()
  })
}

async function sendRetouch() {
  const editMode = retouchEditMode()
  // En modo edición la imagen del visor se manda siempre: el modelo tiene que verla
  const showImage = retouch.pendingImage || editMode
  const autoImage = editMode && !retouch.pendingImage
  const content = retouch.draft.trim() || (showImage ? '¿Qué te parece esta imagen?' : '')
  if (!content || retouch.sending || retouch.generating || retouch.agentRunning || !retouch.prompt.trim()) return

  const typed = retouch.draft
  retouch.draft = ''
  retouch.pendingImage = false
  retouch.chatError = null
  retouch.sending = {
    role: 'user', content,
    ...(showImage ? { imageUrl: retouchImageRef() } : {}),
    ...(autoImage ? { autoImage: true } : {}),
  }
  renderRetouch()

  try {
    // La última imagen enseñada viaja con cada turno para poder seguir hablando de ella;
    // si se ha perdido, se sigue hablando sin ella
    const hasShown = showImage || retouch.chat.some(t => t.imageUrl)
    const image = hasShown
      ? await retouchImageData().catch(err => {
          if (showImage) throw err
          return undefined
        })
      : undefined
    const updated = await streamRetouchTurn({
      prompt: retouch.prompt.trim(),
      content,
      history: retouch.chat,
      image,
      imageUrl: showImage ? retouchImageRef() : undefined,
      imagePrompt: showImage ? state.imagePrompt : undefined,
      mode: editMode ? 'edit' : 'generate',
      autoImage,
    })
    retouch.chat = updated
    const agreed = updated[updated.length - 1]?.prompt
    if (agreed) retouch.prompt = agreed
    retouch.promptFor = state.currentImageFilename || retouch.promptFor
    saveRetouch()
  } catch (err) {
    retouch.draft = retouch.draft || typed
    retouch.pendingImage = retouch.pendingImage || showImage
    retouch.chatError = err.message
  } finally {
    retouch.sending = null
    retouch.live = null
    renderRetouch()
  }
}

async function clearRetouch() {
  if (!window.confirm('¿Borrar la conversación sobre la imagen? La imagen no se borra.')) return
  retouch.chat = []
  retouch.chatError = null
  retouch.pendingImage = false
  saveRetouch()
  renderRetouch()
}

// ── Generación desde el modal ───────────────────────────────────────────────

/** Sube a ComfyUI la imagen que se está viendo en el modal (la del visor) y devuelve su
 *  nombre en el servidor. Se recuerda por imagen para no resubirla en cada intento. */
async function uploadRetouchImage() {
  const src = retouchCurrentSrc()
  if (!src) throw new Error('No hay ninguna imagen en el visor que editar.')
  if (retouch.uploaded?.src === src) return retouch.uploaded.name
  const blob = await (await fetch(src)).blob()
  const form = new FormData()
  form.append('image', blob, state.currentImageFilename || `retouch-${Date.now()}.png`)
  const res = await apiFetch('/api/upload', { method: 'POST', body: form })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error || !data.name) {
    throw new Error(data.error || 'No se pudo subir la imagen a ComfyUI')
  }
  retouch.uploaded = { src, name: data.name }
  return data.name
}

/** Lanza una generación con este prompt y resuelve con la imagen final (o null). */
async function retouchGenerate(promptText) {
  const text = String(promptText ?? retouch.prompt).trim()
  const opts = { ...(retouch.opts ?? readSidebarOptions()) }
  const invalid = validateGeneration(text, opts, 'retouch')
  if (invalid) {
    retouch.error = invalid
    renderRetouch()
    return null
  }

  // Edición (Qwen Image Edit): la imagen de entrada es la que está en el visor, no las
  // subidas en el panel izquierdo; se sube a ComfyUI para poder nombrarla en el workflow.
  if (retouchEditMode()) {
    try {
      opts.images = [await uploadRetouchImage()]
    } catch (err) {
      retouch.error = err.message
      renderRetouch()
      return null
    }
  }
  const body = buildGenerateBody(text, opts)

  retouch.generating = true
  retouch.error = null
  retouch.preview = null
  retouch.progress = { label: 'Enviando a ComfyUI…', percent: null }
  state.pendingPrompt = text         // el prompt que genera la imagen que va a salir
  state.pendingFinalImage = null
  state.pendingFinalLocked = false
  renderRetouch()
  setGenerating(true)

  let settle = () => {}
  const finished = new Promise(resolve => {
    let done = false
    settle = (value) => {
      if (done) return
      done = true
      state.genListener = null
      state.retouchSettle = null
      retouch.generating = false
      retouch.preview = null
      retouch.progress = null
      setGenerating(false)
      renderRetouch()
      resolve(value)
    }
  })
  state.retouchSettle = settle

  state.genListener = ({ type, data }) => {
    if (type === 'progress') {
      retouch.progress = {
        label: retouch.progress?.label || 'Generando…',
        percent: data.total > 0 ? Math.round((data.step / data.total) * 100) : null,
        step: `${data.step}/${data.total}`,
      }
    } else if (type === 'executing') {
      retouch.progress = { ...(retouch.progress || { percent: null }), label: data.title || data.node }
    } else if (type === 'preview') {
      retouch.preview = data.image
      setRetouchImage(data.image)
    } else if (type === 'warning') {
      retouch.error = data.message
    } else if (type === 'images') {
      // Igual que en la ventana principal: solo cuenta la imagen final
      if (!state.pendingFinalLocked) {
        state.pendingFinalImage = data.images[0]
        if (data.final) state.pendingFinalLocked = true
      }
    } else if (type === 'done') {
      const img = state.pendingFinalImage
      finishGeneration()
      if (!img) { retouch.error = 'ComfyUI no devolvió ninguna imagen.'; return settle(null) }
      fetchFinalImage(img)
        .then(({ src, filename }) => {
          imageRequestSeq++                  // descarta descargas pendientes de la anterior
          showImage(src, false, filename)    // el visor principal muestra la imagen nueva
          // El modal consume los eventos: aquí no pasa por handleEvent, así que el
          // prompt que generó esta imagen se anota a mano
          if (state.pendingPrompt) state.imagePrompt = state.pendingPrompt
          retouch.src = src
          settle({ src, filename })
          // La imagen nueva pasa a ser la de entrada: en edición su tamaño es el por defecto
          void refreshRetouchImageSize()
        })
        .catch(err => { retouch.error = `Error cargando la imagen final: ${err.message}`; settle(null) })
    } else if (type === 'error') {
      retouch.error = data.message || 'Error en ComfyUI'
      if (state.eventSource) { state.eventSource.close(); state.eventSource = null }
      settle(null)
    }
    renderRetouchProgress()
    return true
  }

  try {
    const res = await apiFetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) {
      retouch.error = data.error || 'Error desconocido'
      settle(null)
      return finished
    }
    if (data.seed != null) el('seed-input').value = data.seed
    state.promptId = data.promptId
    connectSSE(data.promptId)
  } catch (err) {
    retouch.error = `Error de red: ${err.message}`
    settle(null)
  }
  return finished
}

/** Corta la generación en curso y desbloquea el bucle agéntico si espera una imagen. */
async function cancelRetouch() {
  retouch.agentStop = true
  const settle = state.retouchSettle
  try {
    await apiFetch(state.promptId ? `/api/cancel/${state.promptId}` : '/api/stop', { method: 'POST' })
  } catch { /* se corta igualmente desde el cliente */ }
  if (state.eventSource) { state.eventSource.close(); state.eventSource = null }
  settle?.(null)
}

// ── Bucle agéntico ──────────────────────────────────────────────────────────

/** Como pulsar «Enseñar» con el objetivo de la caja de texto: el modelo mira la
 *  imagen, adapta el prompt y se vuelve a generar. Hasta `intentos`, todo en el chat. */
async function runRetouchAgentic() {
  const goal = retouch.draft.trim()
  const turns = Number(el('rt-agent-turns').value) || 3
  if (!goal || retouch.sending || retouch.generating || retouch.agentRunning || !retouch.prompt.trim()) return

  retouch.agentRunning = true
  retouch.agentStop = false
  retouch.chatError = null
  retouch.error = null
  retouch.draft = ''
  let currentPrompt = retouch.prompt.trim()
  renderRetouch()

  try {
    for (let turn = 1; turn <= turns; turn++) {
      if (retouch.agentStop) break

      retouch.pendingImage = true
      const content = turn === 1
        ? `Objetivo: «${goal}».\n\nMira la imagen que te enseño. Si no cumple el objetivo, responde CHANGE y describe exactamente qué cambiar del prompt para conseguirlo. Si ya lo cumple, responde TALK y dilo.`
        : `Objetivo: «${goal}» (intento ${turn}/${turns}).\n\nMira la imagen nueva. Si todavía no cumple el objetivo, responde CHANGE y describe exactamente qué cambiar del prompt para conseguirlo. Si ya lo cumple, responde TALK y dilo.`

      const image = await retouchImageData().catch(() => {
        throw new Error('No se pudo leer la imagen para el modelo.')
      })
      retouch.sending = { role: 'user', content, imageUrl: retouchImageRef() }
      renderRetouch()

      const updated = await streamRetouchTurn({
        prompt: currentPrompt,
        content,
        history: retouch.chat,
        image,
        imageUrl: retouchImageRef(),
        imagePrompt: state.imagePrompt,
        mode: retouchEditMode() ? 'edit' : 'generate',
      })
      retouch.sending = null
      retouch.pendingImage = false
      retouch.chat = updated
      saveRetouch()
      renderRetouch()
      if (retouch.agentStop) break

      // Sin prompt nuevo el modelo no quiere cambiar nada: objetivo conseguido
      const last = updated[updated.length - 1]
      if (!last?.prompt) break
      currentPrompt = last.prompt
      retouch.prompt = currentPrompt
      saveRetouch()
      renderRetouch()

      const next = await retouchGenerate(currentPrompt)
      if (!next) break
    }
  } catch (err) {
    retouch.chatError = err.message
  } finally {
    retouch.sending = null
    retouch.pendingImage = false
    retouch.agentRunning = false
    renderRetouch()
  }
}

document.addEventListener('DOMContentLoaded', init)
