import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader, SlidersHorizontal, Wand2 } from 'lucide-react';
import type { Character } from '@rpgspeak/shared';
import { streamSceneImage } from '../../api/generate.ts';
import { useImageWorkflow, usesReferenceImage } from '../../hooks/useImageWorkflow.ts';
import { Button } from '../ui/Button.tsx';
import { ImageOptionsModal } from '../ui/ImageOptionsModal.tsx';
import { Modal } from '../ui/Modal.tsx';

interface RetouchImageModalProps {
  conversationId: string;
  messageId: string;
  image: { url: string; description?: string };
  characters: Character[];
  /** El servidor ha guardado una imagen nueva (definitiva o previa) en el mensaje. */
  onSaved: () => void;
  onClose: () => void;
}

const fieldClass = 'w-full border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60';
const fieldStyle = { background: 'var(--surface-2)' };

/** Retoque de una imagen de escena: el LLM reescribe su prompt con los cambios que
 *  pide el usuario y se genera una imagen nueva. La original se conserva. */
export function RetouchImageModal({ conversationId, messageId, image, characters, onSaved, onClose }: RetouchImageModalProps) {
  const [basePrompt, setBasePrompt] = useState(image.description ?? '');
  const [changes, setChanges] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState<{ value: number; max: number } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [newPrompt, setNewPrompt] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  const options = useImageWorkflow(true, { includeLocal: true });
  const withAvatar = characters.filter((c) => c.avatar);
  const [referenceId, setReferenceId] = useState(withAvatar[0]?.id ?? '');
  const needsReference = usesReferenceImage(options.workflow);
  const missingReference = needsReference && !referenceId;

  function stop() {
    cancelRef.current?.();
    cancelRef.current = null;
    setGenerating(false);
    setProgress(null);
    setPreview(null);
    // Reintentar parte del prompt original, así que es el que debe verse
    setNewPrompt(null);
  }

  function generate() {
    setGenerating(true);
    setError(null);
    setStatus('Iniciando…');
    setProgress(null);
    setPreview(null);
    setNewPrompt(null);
    cancelRef.current = streamSceneImage(
      {
        ...options.request,
        conversationId,
        messageId,
        customPrompt: basePrompt.trim(),
        retouchInstructions: changes.trim(),
        ...(needsReference ? { useFaceReference: true, referenceCharId: referenceId } : {}),
      },
      (evt) => {
        if (evt.type === 'status') { setStatus(evt.message); setProgress(null); }
        else if (evt.type === 'prompt') setNewPrompt(evt.prompt);
        else if (evt.type === 'node') { setStatus(evt.nodeName); setProgress(null); }
        else if (evt.type === 'progress') setProgress({ value: evt.value, max: evt.max });
        else if (evt.type === 'latentPreview') setPreview(evt.dataUrl);
        else if (evt.type === 'preview') { setPreview(evt.imageUrl); setStatus('Mejorando a 4K…'); setProgress(null); onSaved(); }
        else if (evt.type === 'done') { onSaved(); onClose(); }
        else if (evt.type === 'error') { stop(); setError(evt.message); }
      },
    );
  }

  const percent = progress && progress.max > 0 ? Math.round((progress.value / progress.max) * 100) : null;

  return createPortal(
    <>
      <Modal
        open
        // Mientras genera solo para el botón: un clic fuera no debe tirar la imagen
        onClose={() => { if (!generating) onClose(); }}
        title="Retocar imagen"
        size="lg"
        footer={generating ? (
          <Button variant="outline" size="sm" onClick={stop}>Cancelar generación</Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={onClose}>Cerrar</Button>
            <Button size="sm" onClick={generate} disabled={!basePrompt.trim() || !changes.trim() || options.isLoading || missingReference}>
              <Wand2 size={13} /> Retocar y generar
            </Button>
          </>
        )}
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <img
              src={preview ?? image.url}
              alt={preview ? 'Vista previa de la imagen nueva' : 'Imagen original'}
              className="w-full sm:w-44 max-h-52 object-contain rounded-lg border border-border flex-shrink-0 self-start"
            />
            <label className="flex-1 min-w-0 space-y-1.5 block">
              <span className="text-xs font-semibold text-text-secondary">Qué quieres cambiar</span>
              <textarea
                autoFocus
                value={changes}
                onChange={(e) => setChanges(e.target.value)}
                disabled={generating}
                maxLength={4000}
                rows={5}
                placeholder="P. ej. «que sea de noche y llueva, y que ella lleve un abrigo rojo»"
                className={`${fieldClass} resize-y`} style={fieldStyle}
              />
              <span className="block text-[11px] text-text-muted">
                El modelo reescribe el prompt con estos cambios y se genera una imagen nueva. La original se conserva.
              </span>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-text-secondary">{newPrompt ? 'Prompt nuevo' : 'Prompt original'}</span>
            <textarea
              value={newPrompt ?? basePrompt}
              onChange={(e) => { setNewPrompt(null); setBasePrompt(e.target.value); }}
              disabled={generating}
              rows={6}
              className={`${fieldClass} !text-xs font-mono leading-relaxed resize-y`} style={fieldStyle}
            />
          </label>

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
