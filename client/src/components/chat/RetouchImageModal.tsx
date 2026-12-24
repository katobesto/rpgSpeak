import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Loader, RotateCcw, Send, SlidersHorizontal, Trash2, Wand2 } from 'lucide-react';
import type { Character, ImageChatEntry, SceneImage } from '@rpgspeak/shared';
import { clearRetouchChat, sendRetouchMessage, streamSceneImage } from '../../api/generate.ts';
import { messagesApi } from '../../api/conversations.ts';
import { useImageWorkflow, usesReferenceImage } from '../../hooks/useImageWorkflow.ts';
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
  // ── Conversación ──
  const [current, setCurrent] = useState<SceneImage>(image);
  const [prompt, setPrompt] = useState(image.description ?? '');
  const [chat, setChat] = useState<ImageChatEntry[]>([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState<ImageChatEntry | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef<{ url: string; data: string } | null>(null);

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

  async function send(show: boolean) {
    const content = draft.trim() || (show ? '¿Qué te parece esta imagen?' : '');
    if (!content || sending || loadingChat || !prompt.trim()) return;
    const imageUrl = show ? current.url : undefined;
    const lastShown = imageUrl ?? chat.filter((entry) => entry.imageUrl).pop()?.imageUrl;
    const typed = draft;
    setDraft('');
    setChatError(null);
    setSending({ role: 'user', content, ...(imageUrl ? { imageUrl } : {}) });
    try {
      // Una imagen antigua puede haberse borrado: se sigue hablando sin ella
      const data = lastShown
        ? await readShown(lastShown).catch(() => {
            if (show) throw new Error('No se pudo leer la imagen.');
            return undefined;
          })
        : undefined;
      const { chat: updated } = await sendRetouchMessage({ conversationId, messageId, prompt: prompt.trim(), content, imageUrl, image: data });
      setChat(updated);
      const agreed = updated[updated.length - 1]?.prompt;
      if (agreed) setPrompt(agreed);
    } catch (err) {
      setDraft((now) => now || typed);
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
    setGenerating(false);
    setProgress(null);
    setPreview(null);
  }

  function generate() {
    setGenerating(true);
    setError(null);
    setStatus('Iniciando…');
    setProgress(null);
    setPreview(null);
    cancelRef.current = streamSceneImage(
      {
        ...options.request,
        conversationId,
        messageId,
        customPrompt: prompt.trim(),
        ...(needsReference ? { useFaceReference: true, referenceCharId: referenceId } : {}),
      },
      (evt) => {
        if (evt.type === 'status') { setStatus(evt.message); setProgress(null); }
        else if (evt.type === 'node') { setStatus(evt.nodeName); setProgress(null); }
        else if (evt.type === 'progress') setProgress({ value: evt.value, max: evt.max });
        else if (evt.type === 'latentPreview') setPreview(evt.dataUrl);
        else if (evt.type === 'preview') { setPreview(evt.imageUrl); setStatus('Mejorando a 4K…'); setProgress(null); onSaved(); }
        else if (evt.type === 'done') {
          // La ventana sigue abierta con la imagen nueva para poder comentarla
          setCurrent({ url: evt.imageUrl, description: evt.sceneDescription });
          finish();
          onSaved();
        }
        else if (evt.type === 'error') { cancelRef.current?.(); finish(); setError(evt.message); }
      },
    );
  }

  const percent = progress && progress.max > 0 ? Math.round((progress.value / progress.max) * 100) : null;
  const gallery = images.filter((i) => !i.pending && i.description);
  const entries = sending ? [...chat, sending] : chat;
  const busy = !!sending || loadingChat;

  return createPortal(
    <>
      <Modal
        open
        // Mientras genera solo para el botón: un clic fuera no debe tirar la imagen
        onClose={() => { if (!generating && !optionsOpen) onClose(); }}
        title="Retocar imagen"
        size="xl"
        footer={generating ? (
          <Button variant="outline" size="sm" onClick={() => { cancelRef.current?.(); finish(); }}>Cancelar generación</Button>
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
              <img
                src={preview ?? current.url}
                alt={preview ? 'Vista previa de la imagen nueva' : 'Imagen actual'}
                className="w-full max-h-64 object-contain rounded-lg border border-border"
                style={fieldStyle}
              />
              <div className="flex items-center gap-2">
                <div className="flex gap-1.5 overflow-x-auto flex-1 min-w-0 p-0.5">
                  {gallery.length > 1 && gallery.map((img, i) => (
                    <button
                      key={img.url}
                      onClick={() => { setCurrent(img); setPrompt(img.description!); }}
                      disabled={generating || !!sending}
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
                  variant="outline" size="sm" onClick={() => send(true)}
                  disabled={busy || generating || !prompt.trim()}
                  title="El modelo mira esta imagen, junto al prompt con el que se generó, y te da su opinión"
                >
                  <Eye size={13} /> Enseñar
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="retouch-prompt" className="text-xs font-semibold text-text-secondary">Prompt de la imagen</label>
                {current.description && prompt !== current.description && (
                  <button onClick={() => setPrompt(current.description!)} disabled={!!sending} className={linkClass}>
                    <RotateCcw size={11} /> Volver al de esta imagen
                  </button>
                )}
              </div>
              <textarea
                id="retouch-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={!!sending}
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
                    disabled={generating || options.workflows.length === 0}
                    className={`${fieldClass} !w-auto flex-1 min-w-[10rem]`} style={fieldStyle}
                  >
                    {options.workflows.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                    {options.workflows.length === 0 && (
                      <option value="">{options.isLoading ? 'Cargando workflows…' : 'Workflow predeterminado'}</option>
                    )}
                  </select>
                  <Button variant="outline" onClick={() => setOptionsOpen(true)} disabled={generating || !options.workflow}>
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
                    value={referenceId} onChange={(e) => setReferenceId(e.target.value)} disabled={generating}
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
                          <button onClick={() => setPrompt(entry.prompt!)} disabled={!!sending} className={linkClass}>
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
            <div className="flex items-end gap-2 p-2 border-t border-border">
              <textarea
                autoFocus
                aria-label="Mensaje"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(false); }
                }}
                maxLength={4000}
                rows={2}
                placeholder="P. ej. «que sea de noche» o «¿qué le falta?»"
                className={`${fieldClass} resize-none`} style={fieldStyle}
              />
              <Button onClick={() => send(false)} disabled={busy || !draft.trim() || !prompt.trim()} aria-label="Enviar mensaje" title="Enviar">
                <Send size={14} />
              </Button>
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
