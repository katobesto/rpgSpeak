import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../api/settings.ts';
import { useChatStore } from '../stores/chat.store.ts';
import { unlockAudio, useTtsStore } from '../stores/tts.store.ts';
import { useUiStore } from '../stores/ui.store.ts';
import type { TtsSettings } from '@rpgspeak/shared';

/** Hay voz configurada: el administrador ha activado la síntesis y elegido una voz. */
export function isVoiceConfigured(tts: TtsSettings | undefined): boolean {
  return Boolean(tts?.enabled && tts.defaultVoiceId);
}

/** Genera y reproduce el audio de cada respuesta recién recibida, si el usuario
 *  lo ha activado en Preferencias y hay una voz configurada. */
export function useAutoSpeak(): void {
  const autoPlayVoice = useUiStore((s) => s.appearance.autoPlayVoice);
  const messageId = useChatStore((s) => s.autoSpeakId);
  const message = useChatStore((s) =>
    s.autoSpeakId ? s.messages.find((m) => m.id === s.autoSpeakId) : undefined
  );
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get });
  const tts = settings?.ttsSettings;
  const active = autoPlayVoice && isVoiceConfigured(tts);

  // iOS solo deja sonar sin pulsación a un elemento de audio que ya haya sonado
  // durante una: se aprovecha cualquier toque o tecla previa a la respuesta.
  useEffect(() => {
    if (!active) return;
    window.addEventListener('click', unlockAudio, true);
    window.addEventListener('keydown', unlockAudio, true);
    return () => {
      window.removeEventListener('click', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
    };
  }, [active]);

  useEffect(() => {
    if (!messageId || !settings) return;
    // Con una tirada sin revelar, leer la respuesta destriparía el resultado.
    if (message?.metadata?.diceGateVisual) return;
    useChatStore.setState({ autoSpeakId: null });
    if (!active || !tts || !message?.content.trim()) return;
    void useTtsStore.getState().speak(
      message.id,
      message.content,
      {
        voiceId: tts.defaultVoiceId!,
        speed: tts.speed,
        temperature: tts.temperature,
        replacements: tts.replacements,
      },
      { auto: true },
    );
  }, [messageId, message, settings, tts, active]);
}
