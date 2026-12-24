import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BzWorkflow, ImageGenOptions } from '@rpgspeak/shared';
import { settingsApi } from '../api/settings.ts';

export type ImageOptionValues = Omit<ImageGenOptions, 'workflowName'>;

/**
 * Workflow de bzComfy elegido y sus opciones. Solo se guardan los valores que el
 * usuario cambia, por workflow: lo demás lo decide el propio workflow, y al volver
 * a uno anterior se recuperan sus ajustes.
 */
export function useImageWorkflow(active: boolean) {
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, enabled: active });
  const available = settings?.imageProvider === 'bzcomfy';

  const { data: workflows = [], isLoading, error } = useQuery<BzWorkflow[]>({
    queryKey: ['bzcomfy-workflows'],
    queryFn: settingsApi.bzComfyWorkflows,
    enabled: active && available,
    staleTime: 60_000,
  });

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
