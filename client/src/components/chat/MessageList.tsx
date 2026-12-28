import React, { useEffect, useRef, useState, useCallback, useImperativeHandle } from 'react';
import { ArrowDown } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { MessageItem } from './MessageItem.tsx';
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx';
import type { Message, Character } from '@rpgspeak/shared';
import { useChatStore } from '../../stores/chat.store.ts';

/** Distancia al final (px) a la que se considera que el usuario está abajo del todo. */
const BOTTOM_THRESHOLD = 24;
/** Distancia a partir de la cual se ofrece el botón «Ir al final». */
const JUMP_BUTTON_THRESHOLD = 160;

export interface MessageListHandle {
  /** Scroll the virtualizer so that the item at `index` is centered. */
  scrollToMessageIndex: (index: number) => void;
}

interface MessageListProps {
  messages: Message[];
  characters: Character[];
  /** When set, that message gets a brief highlight flash. */
  highlightedMessageId?: string | null;
  /** Modo RPG: envía la acción sugerida elegida. Sin él no se muestran los botones. */
  onChooseAction?: (action: string) => void;
}

export const MessageList = React.forwardRef<MessageListHandle, MessageListProps>(
  function MessageList({ messages, characters, highlightedMessageId, onChooseAction }, ref) {
    const parentRef = useRef<HTMLDivElement>(null);
    const isStreaming = useChatStore((s) => s.isStreaming);
    const streamingMessageId = useChatStore((s) => s.streamingMessageId);

    const contentRef = useRef<HTMLDivElement>(null);

    // El usuario ha movido el scroll desde el último posicionamiento automático
    const userScrolled = useRef(false);
    // Solo si es true la lista sigue el final cuando cambia de tamaño. Subir lo apaga
    // y solo se recupera volviendo abajo, con el botón o al llegar un mensaje nuevo.
    const pinnedToBottom = useRef(false);
    // Posición que puso el propio seguimiento, para no confundirla con el usuario
    const autoScrollTop = useRef(-1);
    const [showJumpButton, setShowJumpButton] = useState(false);

    const hasMessages = messages.length > 0;
    const conversationId = messages[0]?.conversationId;

    const charMap = React.useMemo(
      () => new Map(characters.map((c) => [c.id, c])),
      [characters],
    );

    const virtualizer = useVirtualizer({
      count: messages.length,
      getScrollElement: () => parentRef.current,
      estimateSize: () => 160,
      overscan: 5,
    });
    // Por defecto la librería desplaza la vista si crece un mensaje que EMPIEZA por
    // encima de ella, lo que arrastra a quien lee la mitad de una respuesta en curso.
    // Solo hay que compensar los mensajes que quedan enteros por encima.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
      item.end <= (instance.scrollOffset ?? 0);

    // ── Expose scroll API to parent ──
    useImperativeHandle(ref, () => ({
      scrollToMessageIndex: (index: number) => {
        pinnedToBottom.current = false;
        virtualizer.scrollToIndex(index, { align: 'center', behavior: 'auto' });
        // Second pass after measure to correct position
        setTimeout(() => {
          virtualizer.scrollToIndex(index, { align: 'center', behavior: 'smooth' });
        }, 80);
      },
    }));

    // Scroll so the top of the last message is visible — lets the user read
    // from the beginning of the response without chasing the growing bottom edge.
    const scrollToLastMessageStart = useCallback(() => {
      const idx = messages.length - 1;
      if (idx < 0) return;
      virtualizer.scrollToIndex(idx, { align: 'start', behavior: 'instant' });
    }, [messages.length, virtualizer]);

    const scrollToBottom = useCallback(() => {
      const el = parentRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
      autoScrollTop.current = el.scrollTop;
    }, []);

    function jumpToBottom() {
      pinnedToBottom.current = true;
      setShowJumpButton(false);
      scrollToBottom();
    }

    // Seguimiento del final. Depende de `hasMessages` porque el contenedor no existe
    // mientras se cargan los mensajes: con el efecto solo al montar, el detector de
    // scroll no llegaba a conectarse y la lista creía estar siempre abajo.
    useEffect(() => {
      const el = parentRef.current;
      const content = contentRef.current;
      if (!el || !content) return;

      const distanceToBottom = () => el.scrollHeight - el.scrollTop - el.clientHeight;
      const updateButton = () => setShowJumpButton(!pinnedToBottom.current && distanceToBottom() > JUMP_BUTTON_THRESHOLD);

      let lastTop = el.scrollTop;
      const onScroll = () => {
        const top = el.scrollTop;
        const movedUp = top < lastTop;
        lastTop = top;
        if (Math.abs(top - autoScrollTop.current) >= 2) {
          const atBottom = distanceToBottom() < BOTTOM_THRESHOLD;
          // Subir suelta el seguimiento; llegar abajo lo retoma
          if (movedUp && !atBottom) pinnedToBottom.current = false;
          else if (!movedUp && atBottom) pinnedToBottom.current = true;
        }
        updateButton();
      };
      // La rueda hacia arriba suelta al instante, aunque aún se esté pegado al final
      const onWheel = (e: WheelEvent) => {
        userScrolled.current = true;
        if (e.deltaY < 0) pinnedToBottom.current = false;
      };
      const onTouchMove = () => { userScrolled.current = true; };

      // El contenido cambia de alto al llegar texto y al medirse cada mensaje
      let raf = 0;
      const observer = new ResizeObserver(() => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (pinnedToBottom.current) scrollToBottom();
          updateButton();
        });
      });
      observer.observe(el);
      observer.observe(content);

      el.addEventListener('scroll', onScroll, { passive: true });
      el.addEventListener('wheel', onWheel, { passive: true });
      el.addEventListener('touchmove', onTouchMove, { passive: true });
      return () => {
        observer.disconnect();
        if (raf) cancelAnimationFrame(raf);
        el.removeEventListener('scroll', onScroll);
        el.removeEventListener('wheel', onWheel);
        el.removeEventListener('touchmove', onTouchMove);
      };
    }, [hasMessages, conversationId, scrollToBottom]);

    // Mensaje nuevo o conversación cargada → al PRINCIPIO del último mensaje. La segunda
    // pasada corrige la posición cuando ya se conocen los altos reales, salvo que el
    // usuario se haya movido. Borrar mensajes no mueve la vista.
    const previous = useRef<{ conversationId?: string; count: number }>({ count: 0 });
    useEffect(() => {
      const { conversationId: prevId, count } = previous.current;
      previous.current = { conversationId, count: messages.length };
      if (messages.length === 0) return;
      if (prevId === conversationId && messages.length <= count) return;
      userScrolled.current = false;
      autoScrollTop.current = -1;
      pinnedToBottom.current = useChatStore.getState().isStreaming;
      scrollToLastMessageStart();
      const id = setTimeout(() => {
        if (!userScrolled.current && !pinnedToBottom.current) scrollToLastMessageStart();
      }, 100);
      return () => clearTimeout(id);
    }, [messages.length, conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

    if (messages.length === 0) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-2">
            <p className="text-text-muted text-sm">No messages yet.</p>
            <p className="text-text-muted text-xs">Send a message to start the conversation.</p>
          </div>
        </div>
      );
    }

    const items = virtualizer.getVirtualItems();
    // Las acciones solo valen para la última respuesta: en cuanto el jugador escribe
    // o elige una, desaparecen. Las notas del sistema y los errores no cuentan.
    const lastTurn = [...messages].reverse().find((m) => m.role !== 'system' && !m.metadata?.isError);

    return (
      <div className="relative flex-1 min-h-0">
        {/* Sin anclaje del navegador: el virtualizer ya compensa los cambios de alto, y
            los dos a la vez movían la vista mientras crecía una respuesta. */}
        <div ref={parentRef} className="h-full overflow-y-auto [overflow-anchor:none]">
          <div ref={contentRef} style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {items.map((virtualItem) => {
              const message = messages[virtualItem.index];
              const character = message.characterId ? charMap.get(message.characterId) : undefined;
              return (
                <div
                  key={virtualItem.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <ErrorBoundary label="MessageItem">
                    <MessageItem
                      message={message}
                      characterName={character?.name}
                      characterAvatar={character?.avatar}
                      groupCharacters={characters}
                      isStreaming={isStreaming && message.id === streamingMessageId}
                      highlighted={message.id === highlightedMessageId}
                      onChooseAction={!isStreaming && message.id === lastTurn?.id ? onChooseAction : undefined}
                    />
                  </ErrorBoundary>
                </div>
              );
            })}
          </div>
        </div>
        {showJumpButton && (
          <button
            type="button"
            onClick={jumpToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-surface-2 text-xs font-medium text-text-primary shadow-lg hover:border-accent transition-colors"
          >
            <ArrowDown size={13} />
            Ir al final
          </button>
        )}
      </div>
    );
  },
);
