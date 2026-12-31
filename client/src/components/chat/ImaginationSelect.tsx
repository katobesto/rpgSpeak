import { Sparkles } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { IMAGINATION_LEVELS, effectiveImagination } from '@rpgspeak/shared';
import type { Conversation, ImaginationLevel } from '@rpgspeak/shared';
import { conversationsApi } from '../../api/conversations.ts';
import { useChatStore } from '../../stores/chat.store.ts';

/** Cuánta imaginación pone el modelo en esta partida RPG. Se guarda al elegir y
 *  se aplica desde el siguiente mensaje. */
export function ImaginationSelect({ conversation }: { conversation: Conversation }) {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: (level: ImaginationLevel) => conversationsApi.updateImagination(conversation.id, level),
    onSuccess: (updated) => {
      if (useChatStore.getState().activeConversationId === updated.id) {
        useChatStore.getState().setActiveConversation(updated);
      }
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
  const level = mutation.isPending ? mutation.variables : effectiveImagination(conversation.metadata?.imagination);

  return (
    <label
      className="flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary transition-colors"
      title={`Imaginación de la historia: ${IMAGINATION_LEVELS[level].hint}`}
    >
      <Sparkles size={12} className={mutation.isError ? 'text-red-400' : undefined} />
      <select
        value={level}
        onChange={(e) => mutation.mutate(Number(e.target.value) as ImaginationLevel)}
        disabled={mutation.isPending}
        aria-label="Imaginación de la historia"
        className="bg-transparent cursor-pointer focus:outline-none focus-visible:underline"
      >
        {IMAGINATION_LEVELS.map((l) => (
          <option key={l.level} value={l.level} title={l.hint} style={{ background: 'var(--surface-2)', color: 'var(--text-primary)' }}>
            {l.label}
          </option>
        ))}
      </select>
      {mutation.isError && <span role="alert" className="text-red-400">No se guardó</span>}
    </label>
  );
}
