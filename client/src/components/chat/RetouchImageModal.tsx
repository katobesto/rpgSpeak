import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Eye, Loader, Maximize, RotateCcw, Send, SlidersHorizontal, Trash2, Wand2, X } from 'lucide-react';
import type { Character, ImageChatEntry, SceneImage } from '@rpgspeak/shared';
import { clearRetouchChat, sendRetouchMessage, streamSceneImage } from '../../api/generate.ts';
import { messagesApi } from '../../api/conversations.ts';
import { useImageWorkflow, usesReferenceImage } from '../../hooks/useImageWorkflow.ts';
import { useLightboxStore } from '../../stores/lightbox.store.ts';
import { Button } from '../ui/Button.tsx';
import { ImageOptionsModal } from '../ui/ImageOptionsModal.tsx';
import { Modal } from '../ui/Modal.tsx';

interface RetouchImageModalProps {
  conversationId: string;
  messageId: string;
  /** Imagen desde la que se abre */
  image: SceneImage;
  /** Todas las imágenes del mensaje: comparten conversación */
  images: SceneImage[];
  characters: Character[];
  /** El servidor ha guardado una imagen nueva (definitiva o previa) en el mensaje. */
  onSaved: () => void;
  onClose: () => void;
}

const fieldClass = 'w-full border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60';
const fieldStyle = { background: 'var(--surface-2)' };
const linkClass = 'inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors disabled:opacity-50';

const errorText = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).replace(/^\d{3} en \S+ \S+ — /, '');

/** Reduce la imagen antes de enseñársela al modelo: una 4K no le aporta nada y tarda mucho. */
async function toSmallJpeg(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** Retoque de una imagen de escena conversando con el LLM: se habla en español, él
 *  mantiene el prompt en inglés y la imagen solo se genera cuando el usuario lo pide.
 *  La conversación se guarda con el mensaje y las imágenes anteriores se conservan. */
export function RetouchImageModal({ conversationId, messageId, image, images, characters, onSaved, onClose }: RetouchImageModalProps) {
  // ── Visor a pantalla completa ──
  const openLightbox = useLightboxStore((s) => s.open);
  const lightboxOpen = useLightboxStore((s) => s.src !== null);

  // ── Conversación ──
  const [current, setCurrent] = useState<SceneImage>(image);
  const [prompt, setPrompt] = useState(image.description ?? '');
  const [chat, setChat] = useState<ImageChatEntry[]>([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [agentTurns, setAgentTurns] = useState(3);
  const [agentRunning, setAgentRunning] = useState(false);
  const [sending, setSending] = useState<ImageChatEntry | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const shownRef = useRef<{ url: string; data: string } | null>(null);
  const settleRef = useRef<((img: SceneImage | null) => void) | null>(null);
  const agentStopRef = useRef(false);

  useEffect(() => {
    let alive = true;
    messagesApi.get(messageId)
      .then(({ metadata }) => {
        if (!alive) return;
        const saved = Array.isArray(metadata?.imageChat) ? (metadata.imageChat as ImageChatEntry[]) : [];
        setChat(saved);
        // Si se cerró la ventana con un prompt acordado y sin generar, se retoma
        const agreed = saved.filter((entry) => entry.prompt).pop()?.prompt;
        if (agreed && !images.some((i) => i.description === agreed)) setPrompt(agreed);
      })
      .catch((err) => { if (alive) setChatError(`No se pudo cargar la conversación: ${errorText(err)}`); })
      .finally(() => { if (alive) setLoadingChat(false); });
    return () => { alive = false; };
    // Solo al abrir: las imágenes nuevas no deben pisar el prompt que se está editando
  }, [messageId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat, sending, loadingChat]);

  async function readShown(url: string): Promise<string> {
    if (shownRef.current?.url !== url) shownRef.current = { url, data: await toSmallJpeg(url) };
    return shownRef.current.data;
  }

  /** Prepara la imagen actual como adjunta del próximo mensaje, para que el usuario
   *  añada su comentario antes de enviarla. */
  function stageImage() {
    setPendingImage(current.url);
    inputRef.current?.focus();
  }

  async function send() {
    const imageUrl = pendingImage ?? undefined;
    const content = draft.trim() || (imageUrl ? '¿Qué te parece esta imagen?' : '');
    if (!content || sending || loadingChat || !prompt.trim()) return;
    const lastShown = imageUrl ?? chat.filter((entry) => entry.imageUrl).pop()?.imageUrl;
    const typed = draft;
    setDraft('');
    setPendingImage(null);
    setChatError(null);
    setSending({ role: 'user', content, ...(imageUrl ? { imageUrl } : {}) });
    try {
      // Una imagen antigua puede haberse borrado: se sigue hablando sin ella
      const data = lastShown
        ? await readShown(lastShown).catch(() => {
            if (imageUrl) throw new Error('No se pudo leer la imagen.');
            return undefined;
          })
        : undefined;
      const { chat: updated } = await sendRetouchMessage({ conversationId, messageId, prompt: prompt.trim(), content, imageUrl, image: data });
      setChat(updated);
      const agreed = updated[updated.length - 1]?.prompt;
      if (agreed) setPrompt(agreed);
    } catch (err) {
      setDraft((now) => now || typed);
      setPendingImage((now) => now ?? imageUrl ?? null);
      setChatError(errorText(err));
    } finally {
      setSending(null);
    }
  }

  async function clearChat() {
    if (!window.confirm('¿Borrar la conversación sobre estas imágenes? Las imágenes no se borran.')) return;
    try {
      await clearRetouchChat(messageId);
      setChat([]);
      setChatError(null);
    } catch (err) {
      setChatError(errorText(err));
    }
  }

  // ── Generación ──
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState<{ value: number; max: number } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  const options = useImageWorkflow(true, { includeLocal: true });
  const withAvatar = characters.filter((c) => c.avatar);
  const [referenceId, setReferenceId] = useState(withAvatar[0]?.id ?? '');
  const needsReference = usesReferenceImage(options.workflow);
  const missingReference = needsReference && !referenceId;

  function finish() {
    cancelRef.current = null;
    settleRef.current = null;
    setGenerating(false);
    setProgress(null);
    setPreview(null);
    setStatus('');
  }

  /** Lanza una generación y resuelve con la imagen final (o null si falla o se cancela). */
  function generateOnce(promptText: string): Promise<SceneImage | null> {
    return new Promise((resolve) => {
      settleRef.current = resolve;
      cancelRef.current = streamSceneImage(
        {
          ...options.request,
          conversationId,
          messageId,
          customPrompt: promptText,
          ...(needsReference ? { useFaceReference: true, referenceCharId: referenceId } : {}),
        },
        (evt) => {
          if (evt.type === 'status') { setStatus(evt.message); setProgress(null); }
          else if (evt.type === 'node') { setStatus(evt.nodeName); setProgress(null); }
          else if (evt.type === 'progress') setProgress({ value: evt.value, max: evt.max });
          else if (evt.type === 'latentPreview') setPreview(evt.dataUrl);
          else if (evt.type === 'preview') { setPreview(evt.imageUrl); setStatus('Mejorando a 4K…'); setProgress(null); onSaved(); }
          else if (evt.type === 'done') {
            settleRef.current = null;
            resolve({ url: evt.imageUrl, description: evt.sceneDescription });
          }
          else if (evt.type === 'error') { settleRef.current = null; setError(evt.message); resolve(null); }
        },
      );
    });
  }

  async function generate() {
    setGenerating(true);
    setError(null);
    setStatus('Iniciando…');
    setProgress(null);
    setPreview(null);
    const result = await generateOnce(prompt.trim());
    if (result) {
      // La ventana sigue abierta con la imagen nueva para poder comentarla
      setCurrent(result);
    }
    finish();
    if (result) onSaved();
  }

  /** Corta la generación en curso y, si el bucle agéntico espera una imagen, lo desbloquea. */
  function cancelAll() {
    agentStopRef.current = true;
    cancelRef.current?.();
    cancelRef.current = null;
    settleRef.current?.(null);
    settleRef.current = null;
    finish();
  }

  /** Bucle agéntico: como pulsar «Enseñar» con el objetivo de la caja de texto. Si el
   *  modelo contesta con un prompt nuevo, se genera la imagen; al terminar se pulsa
   *  «Enseñar» con la imagen nueva y se repite. Hasta `agentTurns` intentos. Todo
   *  queda en el chat: imagen vista, respuesta del modelo y cambios de prompt. */
  async function runAgentic() {
    const goal = draft.trim();
    if (!goal || busy || generating || agentRunning || loadingChat || !prompt.trim()) return;
    if (options.isLoading || missingReference) return;

    agentStopRef.current = false;
    setAgentRunning(true);
    setChatError(null);
    setError(null);
    setDraft('');

    let shownImage = current;
    let currentPrompt = prompt.trim();

    try {
      for (let turn = 1; turn <= agentTurns; turn++) {
        if (agentStopRef.current) break;

        // Como pulsar «Enseñar»: la imagen queda preparada para el mensaje
        setPendingImage(shownImage.url);

        const content = turn === 1
          ? `Objetivo: «${goal}».\n\nMira la imagen que te enseño. Si no cumple el objetivo, responde CHANGE y describe exactamente qué cambiar del prompt para conseguirlo. Si ya lo cumple, responde TALK y dilo.`
          : `Objetivo: «${goal}» (intento ${turn}/${agentTurns}).\n\nMira la imagen nueva. Si todavía no cumple el objetivo, responde CHANGE y describe exactamente qué cambiar del prompt para conseguirlo. Si ya lo cumple, responde TALK y dilo.`;

        const imageData = await readShown(shownImage.url).catch(() => {
          throw new Error('No se pudo leer la imagen para el modelo.');
        });
        setSending({ role: 'user', content, imageUrl: shownImage.url });
        const { chat: updated } = await sendRetouchMessage({
          conversationId, messageId,
          prompt: currentPrompt,
          content,
          imageUrl: shownImage.url,
          image: imageData,
        });
        setSending(null);
        setPendingImage(null);
        setChat(updated);
        if (agentStopRef.current) break;

        // Sin prompt nuevo el modelo no quiere cambiar nada: lo damos por conseguido
        const last = updated[updated.length - 1];
        if (!last?.prompt) break;
        currentPrompt = last.prompt;
        setPrompt(currentPrompt);

        setGenerating(true);
        setError(null);
        setStatus(`Generando imagen (intento ${turn}/${agentTurns})…`);
        setProgress(null);
        setPreview(null);
        const nextImage = await generateOnce(currentPrompt);
        setGenerating(false);
        setProgress(null);
        setPreview(null);
        setStatus('');
        if (!nextImage) break;

        shownImage = nextImage;
        setCurrent(nextImage);
        onSaved();
        // Al terminar, «Enseñar» con la imagen nueva: el siguiente intento la envía
        setPendingImage(nextImage.url);
      }
    } catch (err) {
      setChatError(errorText(err));
    } finally {
      setSending(null);
      finish();
      setAgentRunning(false);
    }
  }

  const percent = progress && progress.max > 0 ? Math.round((progress.value / progress.max) * 100) : null;
  const gallery = images.filter((i) => !i.pending && i.description);
  const entries = sending ? [...chat, sending] : chat;
  const busy = !!sending || loadingChat || agentRunning;

  return createPortal(
    <>
      <Modal
        open
        // Mientras genera solo para el botón: un clic fuera no debe tirar la imagen.
        // Con el visor abierto, Escape primero cierra el visor (no este modal).
        onClose={() => { if (!generating && !optionsOpen && !lightboxOpen && !agentRunning) onClose(); }}
        title="Retocar imagen"
        size="xl"
        footer={generating || agentRunning ? (
          <Button variant="outline" size="sm" onClick={cancelAll}>Cancelar</Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={onClose}>Cerrar</Button>
            <Button size="sm" onClick={generate} disabled={!prompt.trim() || !!sending || options.isLoading || missingReference}>
              <Wand2 size={13} /> Generar imagen
            </Button>
          </>
        )}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* ── Imagen, prompt y opciones ── */}
          <div className="space-y-4 min-w-0">
            <div className="space-y-2">
              <div className="relative">
                <img
                  src={preview ?? current.url}
                  alt={preview ? 'Vista previa de la imagen nueva' : 'Imagen actual'}
                  className="w-full max-h-64 object-contain rounded-lg border border-border"
                  style={fieldStyle}
                />
                <button
                  onClick={() => {
                    const urls = gallery.map((i) => i.url);
                    openLightbox(current.url, 'Imagen de escena', urls.includes(current.url) ? urls : [current.url, ...urls]);
                  }}
                  title="Ver a pantalla completa (zoom y pan)"
                  aria-label="Ver a pantalla completa"
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 hover:bg-black/80 text-white/85 hover:text-white transition-colors backdrop-blur-sm"
                >
                  <Maximize size={14} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex gap-1.5 overflow-x-auto flex-1 min-w-0 p-0.5">
                  {gallery.length > 1 && gallery.map((img, i) => (
                    <button
                      key={img.url}
                      onClick={() => { setCurrent(img); setPrompt(img.description!); }}
                      disabled={generating || !!sending || agentRunning}
                      aria-label={`Partir de la imagen ${i + 1}`}
                      aria-pressed={img.url === current.url}
                      title="Partir de esta imagen y su prompt"
                      className={`flex-shrink-0 w-10 h-10 rounded overflow-hidden border ${img.url === current.url ? 'border-accent ring-1 ring-accent' : 'border-border opacity-70 hover:opacity-100'}`}
                    >
                      <img src={img.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
                <Button
                  variant={pendingImage === current.url ? 'primary' : 'outline'} size="sm" onClick={stageImage}
                  disabled={busy || generating || !prompt.trim()}
                  aria-pressed={pendingImage === current.url}
                  title="Prepara esta imagen para enviarla al modelo con tu comentario"
                >
                  <Eye size={13} /> Enseñar
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="retouch-prompt" className="text-xs font-semibold text-text-secondary">Prompt de la imagen</label>
                {current.description && prompt !== current.description && (
                  <button onClick={() => setPrompt(current.description!)} disabled={!!sending || agentRunning} className={linkClass}>
                    <RotateCcw size={11} /> Volver al de esta imagen
                  </button>
                )}
              </div>
              <textarea
                id="retouch-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={!!sending || agentRunning}
                rows={7}
                className={`${fieldClass} !text-xs font-mono leading-relaxed resize-y`} style={fieldStyle}
              />
            </div>

            {options.available && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-text-secondary">Workflow</span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Workflow"
                    value={options.workflow?.id ?? ''}
                    onChange={(e) => options.selectWorkflow(e.target.value)}
                    disabled={generating || agentRunning || options.workflows.length === 0}
                    className={`${fieldClass} !w-auto flex-1 min-w-[10rem]`} style={fieldStyle}
                  >
                    {options.workflows.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                    {options.workflows.length === 0 && (
                      <option value="">{options.isLoading ? 'Cargando workflows…' : 'Workflow predeterminado'}</option>
                    )}
                  </select>
                  <Button variant="outline" onClick={() => setOptionsOpen(true)} disabled={generating || agentRunning || !options.workflow}>
                    <SlidersHorizontal size={13} /> Opciones avanzadas
                    {options.changedCount > 0 && (
                      <span className="px-1.5 rounded-full bg-accent text-white text-xs tabular-nums" title="Opciones modificadas">{options.changedCount}</span>
                    )}
                  </Button>
                </div>
                {options.error && <p className="text-[11px] text-amber-400">No se pudieron cargar los workflows: {options.error}</p>}
              </div>
            )}

            {needsReference && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-text-secondary">Personaje de referencia</span>
                {missingReference ? (
                  <span className="block text-[11px] text-amber-400">
                    Este workflow necesita el avatar de un personaje y ninguno de esta conversación tiene. Elige otro workflow.
                  </span>
                ) : (
                  <select
                    value={referenceId} onChange={(e) => setReferenceId(e.target.value)} disabled={generating || agentRunning}
                    className={fieldClass} style={fieldStyle}
                  >
                    {withAvatar.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </label>
            )}

            {generating && (
              <div className="space-y-1.5" role="status">
                <div className="flex items-center gap-2 text-xs text-text-primary">
                  <Loader size={12} className="animate-spin text-accent flex-shrink-0" />
                  <span className="truncate flex-1">{status}</span>
                  {percent !== null && <span className="tabular-nums text-text-muted">{percent}%</span>}
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
                  <div className="h-full bg-accent transition-all duration-150" style={{ width: `${percent ?? 0}%` }} />
                </div>
              </div>
            )}
            {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
          </div>

          {/* ── Conversación ── */}
          <div className="flex flex-col min-w-0 h-[65vh] md:h-auto md:min-h-[28rem] md:max-h-[68vh] md:sticky md:top-0 rounded-lg border border-border overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border">
              <span className="text-xs font-semibold text-text-secondary">Conversación sobre la imagen</span>
              {chat.length > 0 && (
                <button onClick={clearChat} disabled={busy} className={linkClass}><Trash2 size={11} /> Empezar de cero</button>
              )}
            </div>

            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3" aria-live="polite">
              {loadingChat && <p className="text-xs text-text-muted">Cargando…</p>}
              {!loadingChat && entries.length === 0 && (
                <p className="text-xs text-text-muted leading-relaxed">
                  Cuenta qué quieres cambiar o pide ideas. El modelo conoce la escena y va ajustando el prompt; la imagen no se genera hasta que pulses «Generar imagen».
                </p>
              )}
              {entries.map((entry, i) => (
                <div key={i} className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className="max-w-[88%] rounded-lg px-3 py-2 text-sm text-text-primary space-y-2 break-words"
                    style={{ background: entry.role === 'user' ? 'var(--accent-muted)' : 'var(--surface-2)' }}
                  >
                    {entry.imageUrl && <img src={entry.imageUrl} alt="Imagen enseñada" className="max-h-32 rounded" />}
                    <p className="whitespace-pre-wrap">{entry.content}</p>
                    {entry.prompt && (
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        {entry.changes?.length ? (
                          <details className="text-[11px] text-text-muted min-w-0">
                            <summary className="cursor-pointer hover:text-text-primary">
                              {entry.changes.length === 1 ? '1 cambio en el prompt' : `${entry.changes.length} cambios en el prompt`}
                            </summary>
                            <ul className="mt-1.5 space-y-1.5 font-mono">
                              {entry.changes.map((change, j) => (
                                <li key={j}>
                                  {change.before && <del className="block text-red-400">{change.before}</del>}
                                  {change.after && <ins className="block text-green-400 no-underline">{change.after}</ins>}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : <span className="text-[11px] text-text-muted">Prompt reescrito entero</span>}
                        {entry.prompt !== prompt && (
                          <button onClick={() => setPrompt(entry.prompt!)} disabled={!!sending || agentRunning} className={linkClass}>
                            <RotateCcw size={11} /> Usar este prompt
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {sending && (
                <p className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader size={12} className="animate-spin text-accent" /> {sending.imageUrl ? 'Mirando la imagen…' : 'Pensando…'}
                </p>
              )}
            </div>

            {chatError && <p className="px-3 pb-2 text-xs text-red-400" role="alert">{chatError}</p>}
            <div className="p-2 border-t border-border space-y-2">
              {pendingImage && (
                <div className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5" style={fieldStyle}>
                  <img src={pendingImage} alt="Imagen preparada para enviar" className="h-9 w-9 rounded object-cover flex-shrink-0" />
                  <span className="text-[11px] text-text-muted flex-1 min-w-0">
                    La imagen se enviará con tu mensaje. Añade tu comentario o pulsa enviar.
                  </span>
                  <button
                    onClick={() => setPendingImage(null)}
                    title="Quitar la imagen"
                    aria-label="Quitar la imagen"
                    className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-white/10 transition-colors flex-shrink-0"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  autoFocus
                  aria-label="Mensaje"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
                  }}
                  maxLength={4000}
                  rows={2}
                  placeholder={pendingImage ? 'Añade tu comentario sobre la imagen…' : 'P. ej. «que sea de noche» o «¿qué le falta?»'}
                  className={`${fieldClass} resize-none`} style={fieldStyle}
                />
                <Button onClick={() => send()} disabled={busy || (!draft.trim() && !pendingImage) || !prompt.trim()} aria-label="Enviar mensaje" title="Enviar">
                  <Send size={14} />
                </Button>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <Button
                  variant="outline" size="sm" onClick={runAgentic}
                  disabled={busy || generating || !draft.trim() || !prompt.trim() || options.isLoading || missingReference}
                  title="El modelo mira la imagen, adapta el prompt y vuelve a generar hasta conseguir el objetivo de la caja de texto"
                >
                  <Bot size={13} /> Intentar Agéntico
                </Button>
                <label className="flex items-center gap-1.5 text-[11px] text-text-muted">
                  Intentos
                  <select
                    value={agentTurns}
                    onChange={(e) => setAgentTurns(Number(e.target.value))}
                    disabled={agentRunning || generating}
                    aria-label="Número de intentos"
                    className="rounded-lg border border-border px-1.5 py-1 text-xs text-text-primary"
                    style={fieldStyle}
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {options.workflow && (
        <ImageOptionsModal
          open={optionsOpen}
          onClose={() => setOptionsOpen(false)}
          workflow={options.workflow}
          values={options.values}
          onChange={options.setValues}
          onReset={options.resetValues}
        />
      )}
    </>,
    document.body,
  );
}
