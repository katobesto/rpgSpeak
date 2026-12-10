import { useEffect, useRef, useState } from 'react';
import { Cpu, ChevronDown, ChevronRight, Check } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { providersApi } from '../../api/providers.ts';
import { useChatStore } from '../../stores/chat.store.ts';

/**
 * Selector contextual de proveedor/modelo para el chat.
 *
 * Sin selección se usa lo de Ajustes (o el provider/modelo propio del personaje).
 * La elección vive en el chat store (selectedProviderId / selectedModelId) y se
 * aplica como override en sendMessage() y regenerate().
 */
export function ModelSelector() {
  const [open, setOpen] = useState(false);
  const [expandedProviderId, setExpandedProviderId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { selectedProviderId, selectedModelId, setProviderModel } = useChatStore();

  const { data: providers = [] } = useQuery({ queryKey: ['providers'], queryFn: providersApi.list });
  const enabledProviders = providers.filter((p) => p.isEnabled);

  // Los modelos se cargan del proveedor expandido o, si no hay ninguno, del seleccionado
  const modelsProviderId = expandedProviderId ?? selectedProviderId;
  const { data: models, isFetching: modelsLoading } = useQuery({
    queryKey: ['provider-models', modelsProviderId],
    queryFn: () => providersApi.listModels(modelsProviderId!),
    enabled: !!modelsProviderId,
  });

  // Cerrar al hacer clic fuera (mismo patrón que el selector de personaje)
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const currentProvider = enabledProviders.find((p) => p.id === selectedProviderId);
  const currentModel = selectedModelId && models ? models.find((m) => m.id === selectedModelId) : undefined;
  const label = selectedModelId
    ? (currentModel?.name ?? selectedModelId.split('/').pop() ?? selectedModelId)
    : selectedProviderId
      ? (currentProvider?.name ?? 'Proveedor')
      : 'Modelo global';

  function handleToggle() {
    // Al abrir, expandir de inmediato el proveedor seleccionado si lo hay
    if (!open && selectedProviderId) setExpandedProviderId(selectedProviderId);
    setOpen((v) => !v);
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={handleToggle}
        className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors"
        title="Proveedor y modelo usados en esta conversación"
      >
        <Cpu size={12} className="flex-shrink-0" />
        <span className="max-w-[140px] truncate">{label}</span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 mb-1 w-64 max-h-80 overflow-y-auto rounded-xl border border-border py-1 z-10 shadow-xl animate-slide-up"
          style={{ background: 'var(--surface-2)' }}
        >
          {/* Opción global: sin override, se usa Ajustes / el del personaje */}
          <button
            onClick={() => { setProviderModel(null, null); setExpandedProviderId(null); setOpen(false); }}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/5 text-left"
          >
            <Cpu size={12} className="flex-shrink-0" />
            <span className="text-xs text-text-primary">Global (Ajustes)</span>
            {!selectedProviderId && !selectedModelId && <Check size={12} className="ml-auto text-accent flex-shrink-0" />}
          </button>

          {enabledProviders.length > 0 && <div className="border-t border-border mx-2 my-1" />}

          {/* Proveedores activados, expandibles a su lista de modelos */}
          {enabledProviders.map((p) => {
            const expanded = expandedProviderId === p.id;
            return (
              <div key={p.id}>
                <button
                  onClick={() => setExpandedProviderId(expanded ? null : p.id)}
                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/5 text-left"
                >
                  {expanded ? <ChevronDown size={12} className="flex-shrink-0" /> : <ChevronRight size={12} className="flex-shrink-0" />}
                  <span className="text-xs text-text-primary truncate">{p.name}</span>
                  <span className="text-[10px] text-text-muted ml-auto flex-shrink-0">{p.type}</span>
                </button>

                {expanded && (
                  <div>
                    {modelsLoading && !models ? (
                      <p className="pl-8 pr-3 py-1.5 text-[11px] text-text-muted animate-pulse">Cargando modelos…</p>
                    ) : models && models.length > 0 ? (
                      models.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => { setProviderModel(p.id, m.id); setExpandedProviderId(null); setOpen(false); }}
                          className="w-full flex items-center gap-2 pl-8 pr-3 py-1.5 hover:bg-white/5 text-left"
                        >
                          <span className="text-xs text-text-primary truncate">{m.name}</span>
                          {selectedProviderId === p.id && selectedModelId === m.id && (
                            <Check size={12} className="ml-auto text-accent flex-shrink-0" />
                          )}
                        </button>
                      ))
                    ) : (
                      <p className="pl-8 pr-3 py-1.5 text-[11px] text-text-muted">Sin modelos</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {enabledProviders.length === 0 && (
            <p className="px-3 py-2 text-[11px] text-text-muted">No hay proveedores configurados</p>
          )}
        </div>
      )}
    </div>
  );
}