import { ChevronRight } from 'lucide-react';

interface ActionChoicesProps {
  actions: string[];
  onChoose: (action: string) => void;
}

/** Acciones que propone el modelo en modo RPG. Pulsar una la envía como mensaje
 *  del jugador; quien prefiera otra cosa la escribe en el recuadro de siempre. */
export function ActionChoices({ actions, onChoose }: ActionChoicesProps) {
  return (
    <div role="group" aria-label="Acciones sugeridas" className="mt-2 flex w-full max-w-xl flex-col gap-1.5">
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          onClick={() => onChoose(action)}
          className="flex w-full items-start gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-left text-sm text-text-primary transition-colors hover:border-accent focus-visible:border-accent focus-visible:outline-none"
        >
          <ChevronRight size={16} className="mt-0.5 flex-shrink-0 text-accent" />
          <span className="min-w-0 break-words">{action}</span>
        </button>
      ))}
    </div>
  );
}
