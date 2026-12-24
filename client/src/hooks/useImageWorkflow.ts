import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BzWorkflow, ImageGenOptions } from '@rpgspeak/shared';
import { settingsApi } from '../api/settings.ts';

export type ImageOptionValues = Omit<ImageGenOptions, 'workflowName'>;

/**
 * Workflow elegido y sus opciones. Por defecto solo con bzComfy; `includeLocal` añade
 * los del ComfyUI local, que admiten menos opciones. Solo se guardan los valores que el
 * usuario cambia, por workflow: lo demás lo decide el propio workflow, y al volver
 * a uno anterior se recuperan sus ajustes.
 */
export function useImageWorkflow(active: boolean, { includeLocal = false } = {}) {
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, enabled: active });
  const isBzComfy = settings?.imageProvider === 'bzcomfy';
  const isLocal = includeLocal && settings?.imageProvider === 'comfyui';
  const available = isBzComfy || isLocal;

  const { data: listed = [], isLoading, error } = useQuery<BzWorkflow[]>({
    queryKey: [isLocal ? 'comfyui-workflows' : 'bzcomfy-workflows'],
    queryFn: isLocal ? settingsApi.comfyUiWorkflows : settingsApi.bzComfyWorkflows,
    enabled: active && available,
    staleTime: 60_000,
  });
  const { data: localResolutions } = useQuery({
    queryKey: ['comfyui-resolution-options'],
    queryFn: settingsApi.comfyUiResolutionOptions,
    enabled: active && isLocal && listed.some((w) => w.hasResolutionControl),
    staleTime: 5 * 60_000,
  });
  // La lista de LoRAs es de bzComfy, y las resoluciones locales llegan aparte
  const workflows = isLocal
    ? listed.map((w) => ({ ...w, hasLora: false, resolutionOptions: localResolutions ?? null }))
    : listed;

  const [chosenId, setChosenId] = useState<string | null>(null);
  const [byWorkflow, setByWorkflow] = useState<Record<string, ImageOptionValues>>({});

  const workflow =
    workflows.find((w) => w.id === chosenId)
    ?? workflows.find((w) => w.id === settings?.bzComfyWorkflow)
    ?? workflows[0]
    ?? null;
  const values: ImageOptionValues = (workflow && byWorkflow[workflow.id]) ?? {};

  /** Un valor `undefined` devuelve esa opción a la del workflow. */
  function setValues(patch: ImageOptionValues) {
    if (!workflow) return;
    const next = Object.fromEntries(
      Object.entries({ ...values, ...patch }).filter(([, v]) => v !== undefined),
    ) as ImageOptionValues;
    setByWorkflow((prev) => ({ ...prev, [workflow.id]: next }));
  }

  function resetValues() {
    if (workflow) setByWorkflow((prev) => ({ ...prev, [workflow.id]: {} }));
  }

  return {
    available,
    isLoading,
    error: error instanceof Error ? error.message : null,
    workflows,
    workflow,
    selectWorkflow: setChosenId,
    values,
    setValues,
    resetValues,
    // Alto y fuerza acompañan siempre a ancho y LoRA: son un solo ajuste para el usuario
    changedCount: Object.keys(values).filter((k) => k !== 'height' && k !== 'loraStrength').length,
    request: (workflow ? { workflowName: workflow.id, ...values } : {}) as ImageGenOptions,
  };
}

export function usesReferenceImage(workflow: BzWorkflow | null): boolean {
  return !!workflow && (workflow.hasImageInput || !!workflow.hasMultiImageInput);
}
