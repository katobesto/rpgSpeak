import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import type { BzWorkflow } from '@rpgspeak/shared';
import { settingsApi } from '../../api/settings.ts';
import { usesReferenceImage, type ImageOptionValues } from '../../hooks/useImageWorkflow.ts';
import { Button } from './Button.tsx';
import { Modal } from './Modal.tsx';

interface ImageOptionsModalProps {
  open: boolean;
  onClose: () => void;
  workflow: BzWorkflow;
  values: ImageOptionValues;
  onChange: (patch: ImageOptionValues) => void;
  onReset: () => void;
}

const SIZE_PRESETS = [
  { label: 'Cuadrado 1:1',    width: 1024, height: 1024 },
  { label: 'Retrato 2:3',     width: 832,  height: 1216 },
  { label: 'Vertical 9:16',   width: 768,  height: 1344 },
  { label: 'Paisaje 3:2',     width: 1216, height: 832 },
  { label: 'Panorámico 16:9', width: 1344, height: 768 },
];

const FINAL_GRAIN_MAX: Record<string, number> = { ImageAddNoise: 0.2, FastFilmGrain: 0.1 };

const fieldClass = 'w-full border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-1 focus:ring-accent';
const fieldStyle = { background: 'var(--surface-2)' };

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold text-text-secondary">{title}</h3>
      {children}
      {hint && <p className="text-[11px] text-text-muted">{hint}</p>}
    </section>
  );
}

function SelectField({ label, value, options, onChange }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void;
}) {
  // El valor actual siempre está en la lista, aunque ComfyUI no haya podido dar las opciones
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass} style={fieldStyle}>
      {all.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function SliderField({ label, value, min, max, step, decimals = 0, disabled, onChange }: {
  label: string; value: number; min: number; max: number; step: number; decimals?: number; disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 min-w-0 accent-accent disabled:opacity-40"
      />
      <span className="text-xs text-text-primary tabular-nums w-11 text-right flex-shrink-0">{value.toFixed(decimals)}</span>
    </div>
  );
}

function NumberField({ label, value, placeholder, min, max, step, onChange }: {
  label: string; value: number | undefined; placeholder?: string; min: number; max?: number; step?: number;
  onChange: (v: number | undefined) => void;
}) {
  // Borrador mientras se escribe: "12" es un paso intermedio de "1216", no un valor
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const n = Math.round(Number(draft));
    if (draft.trim() === '' || !Number.isFinite(n)) onChange(undefined);
    else onChange(Math.min(Math.max(n, min), max ?? Number.MAX_SAFE_INTEGER));
    setDraft(null);
  }

  return (
    <input
      type="number" aria-label={label} value={draft ?? value ?? ''} placeholder={placeholder} min={min} max={max} step={step}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
      className={fieldClass} style={fieldStyle}
    />
  );
}

/** Opciones avanzadas de imagen: solo muestra las que admite el workflow elegido. */
export function ImageOptionsModal({ open, onClose, workflow, values, onChange, onReset }: ImageOptionsModalProps) {
  const { data: loras = [], error: lorasError } = useQuery<string[]>({
    queryKey: ['bzcomfy-loras'],
    queryFn: settingsApi.bzComfyLoras,
    enabled: open && !!workflow.hasLora,
    staleTime: 60_000,
  });

  // En fase de captura: Escape cierra solo este popup, no el visor que hay debajo
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [open, onClose]);

  const { modelControl, samplerStepsControl: steps, upscalerControls: upscaler, resolutionOptions } = workflow;
  const powerLoras = (workflow.powerLoras ?? []).map((l) => {
    const changed = values.powerLoraUpdates?.find((u) => u.key === l.key);
    return { ...l, on: changed?.on ?? l.on, strength: changed?.strength ?? l.strength };
  });
  const updatePowerLora = (key: string, patch: { on?: boolean; strength?: number }) => onChange({
    powerLoraUpdates: powerLoras.map((l) => {
      const next = l.key === key ? { ...l, ...patch } : l;
      return { key: next.key, on: next.on, strength: next.strength };
    }),
  });

  const megapixel = values.megapixel ?? String(workflow.defaultMegapixel ?? '');
  const mpRange = resolutionOptions?.megapixelRange;
  const width = values.width ?? workflow.defaultWidth ?? 1024;
  const height = values.height ?? workflow.defaultHeight ?? 1024;
  const finalGrainMax = FINAL_GRAIN_MAX[upscaler?.finalGrainType ?? ''] ?? 1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Opciones avanzadas · ${workflow.label}`}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onReset} disabled={Object.keys(values).length === 0}>
            <RotateCcw size={13} /> Restablecer
          </Button>
          <Button size="sm" onClick={onClose}>Listo</Button>
        </>
      }
    >
      <div className="space-y-5">
        <p className="text-[11px] text-text-muted">
          {usesReferenceImage(workflow)
            ? 'Este workflow usa el avatar del personaje como imagen de referencia.'
            : 'Este workflow genera solo a partir del texto, sin usar el avatar como referencia.'}
        </p>

        {workflow.hasModelControl && modelControl && (
          <Section title={modelControl.label || 'Modelo base'}>
            <SelectField
              label={modelControl.label || 'Modelo base'}
              value={values.baseModel ?? modelControl.defaultModel ?? ''}
              options={modelControl.options}
              onChange={(baseModel) => onChange({ baseModel })}
            />
          </Section>
        )}

        {workflow.hasLora && (
          <Section
            title="LoRA de estilo"
            hint={lorasError ? 'No se pudo leer la lista de LoRAs: comprueba que ComfyUI está en marcha.' : undefined}
          >
            <select
              aria-label="LoRA de estilo"
              value={values.loraName ?? ''}
              onChange={(e) => onChange(e.target.value
                ? { loraName: e.target.value, loraStrength: values.loraStrength ?? 1 }
                : { loraName: undefined, loraStrength: undefined })}
              className={fieldClass} style={fieldStyle}
            >
              <option value="">Sin LoRA</option>
              {loras.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            {values.loraName && (
              <SliderField
                label="Fuerza de la LoRA" value={values.loraStrength ?? 1} min={0} max={2} step={0.05} decimals={2}
                onChange={(loraStrength) => onChange({ loraStrength })}
              />
            )}
          </Section>
        )}

        {powerLoras.length > 0 && (
          <Section title="LoRAs">
            {powerLoras.map((l) => (
              <div key={l.key} className="rounded-lg border border-border px-3 py-2 space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox" checked={l.on} onChange={(e) => updatePowerLora(l.key, { on: e.target.checked })}
                    className="accent-accent flex-shrink-0"
                  />
                  <span className="text-xs text-text-primary truncate" title={l.name}>
                    {(l.name || l.key).replace(/\.safetensors$/i, '')}
                  </span>
                </label>
                <SliderField
                  label={`Fuerza de ${l.name || l.key}`} value={l.strength} min={0} max={2} step={0.01} decimals={2} disabled={!l.on}
                  onChange={(strength) => updatePowerLora(l.key, { strength })}
                />
              </div>
            ))}
          </Section>
        )}

        {workflow.hasResolutionControl ? (
          <Section title="Resolución" hint={upscaler?.hasScale ? 'Es la resolución base: el escalado final la aumenta.' : undefined}>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-[11px] text-text-muted">Megapíxeles</span>
                {mpRange ? (
                  <input
                    type="number" aria-label="Megapíxeles" value={megapixel} min={mpRange.min} max={mpRange.max} step={mpRange.step ?? 0.1}
                    onChange={(e) => onChange({ megapixel: e.target.value || undefined })}
                    className={fieldClass} style={fieldStyle}
                  />
                ) : (
                  <SelectField
                    label="Megapíxeles" value={megapixel} options={resolutionOptions?.megapixels ?? []}
                    onChange={(v) => onChange({ megapixel: v })}
                  />
                )}
              </div>
              <div className="space-y-1">
                <span className="text-[11px] text-text-muted">Proporción</span>
                <SelectField
                  label="Proporción" value={values.aspectRatio ?? workflow.defaultAspectRatio ?? ''}
                  options={resolutionOptions?.aspectRatios ?? []}
                  onChange={(aspectRatio) => onChange({ aspectRatio })}
                />
              </div>
            </div>
          </Section>
        ) : workflow.hasSizeControl && (
          <Section title="Resolución" hint="Entre 256 y 2048 px por lado; se ajusta a múltiplos de 16.">
            <div className="flex flex-wrap gap-1.5">
              {SIZE_PRESETS.map((p) => {
                const active = p.width === width && p.height === height;
                return (
                  <button
                    key={p.label} type="button" aria-pressed={active}
                    onClick={() => onChange({ width: p.width, height: p.height })}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                      active ? 'border-accent bg-accent/15 text-text-primary' : 'border-border text-text-secondary hover:bg-white/5'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Ancho" value={width} min={256} max={2048} step={16} onChange={(v) => onChange(v ? { width: v, height } : { width: undefined, height: undefined })} />
              <NumberField label="Alto" value={height} min={256} max={2048} step={16} onChange={(v) => onChange(v ? { width, height: v } : { width: undefined, height: undefined })} />
            </div>
          </Section>
        )}

        {workflow.hasSamplerStepsControl && steps && (
          <Section title={steps.label}>
            <SliderField
              label={steps.label} value={values.samplerSteps ?? steps.defaultSteps ?? steps.min} min={steps.min} max={steps.max} step={1}
              onChange={(samplerSteps) => onChange({ samplerSteps })}
            />
          </Section>
        )}

        {workflow.hasUpscalerControls && upscaler && (
          <Section title="Escalado y grano">
            {upscaler.hasScale && (
              <div className="space-y-1">
                <span className="text-[11px] text-text-muted">Resolución del escalado (px)</span>
                <SliderField
                  label="Resolución del escalado" min={512} max={upscaler.maxResolution || 4096} step={64}
                  value={values.upscalerResolution ?? upscaler.defaultResolution ?? 2048}
                  onChange={(upscalerResolution) => onChange({ upscalerResolution })}
                />
              </div>
            )}
            {upscaler.hasGrain && (
              <div className="space-y-1">
                <span className="text-[11px] text-text-muted">Grano</span>
                <SliderField
                  label="Grano" min={0} max={0.1} step={0.005} decimals={3}
                  value={values.grainIntensity ?? upscaler.defaultGrainIntensity ?? 0}
                  onChange={(grainIntensity) => onChange({ grainIntensity })}
                />
              </div>
            )}
            {upscaler.hasFinalGrain && (
              <div className="space-y-1">
                <span className="text-[11px] text-text-muted">Grano final</span>
                <SliderField
                  label="Grano final" min={0} max={finalGrainMax} step={finalGrainMax / 40} decimals={3}
                  value={values.finalGrainIntensity ?? upscaler.defaultFinalGrainIntensity ?? 0}
                  onChange={(finalGrainIntensity) => onChange({ finalGrainIntensity })}
                />
              </div>
            )}
          </Section>
        )}

        {workflow.hasNegativePrompt && (
          <Section title="Prompt negativo" hint="Lo que no quieres que aparezca. Vacío: el del workflow.">
            <textarea
              aria-label="Prompt negativo" rows={2}
              value={values.negativePrompt ?? ''} placeholder={workflow.defaultNegativePrompt ?? ''}
              onChange={(e) => onChange({ negativePrompt: e.target.value || undefined })}
              className={`${fieldClass} resize-y`} style={fieldStyle}
            />
          </Section>
        )}

        <Section title="Semilla" hint="La misma semilla con las mismas opciones y el mismo prompt repite la imagen.">
          <NumberField label="Semilla" value={values.seed} min={0} placeholder="Aleatoria" onChange={(seed) => onChange({ seed })} />
        </Section>
      </div>
    </Modal>
  );
}
