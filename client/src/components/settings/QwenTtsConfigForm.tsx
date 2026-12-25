import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader } from 'lucide-react';
import { ttsApi } from '../../api/tts.ts';
import { Button } from '../ui/Button.tsx';
import { Input } from '../ui/Input.tsx';

/** Conexión con el servicio de voces locales. La clave guardada nunca vuelve del servidor. */
export function QwenTtsConfigForm() {
  const qc = useQueryClient();
  const { data: config, isLoading } = useQuery({ queryKey: ['tts-qwen-config'], queryFn: ttsApi.qwenConfig, retry: false });
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');

  useEffect(() => { if (config) setUrl(config.url); }, [config?.url]);

  const save = useMutation({
    mutationFn: (body: { url: string; token?: string }) => ttsApi.saveQwenConfig(body),
    onSuccess: (data) => {
      qc.setQueryData(['tts-qwen-config'], data);
      setUrl(data.url);
      setToken('');
      qc.invalidateQueries({ queryKey: ['tts-voices'] });
    },
  });

  const busy = isLoading || save.isPending;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => { e.preventDefault(); save.mutate({ url, ...(token ? { token } : {}) }); }}
    >
      <Input
        label="URL del servicio de voz"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://voz.tudominio.com"
        hint="Dirección del túnel hacia el puerto 8021 del Mac. Vacío = este mismo equipo."
      />
      <Input
        label="Clave de acceso"
        type="password"
        autoComplete="new-password"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder={config?.hasToken ? '•••••••• (guardada)' : 'Sin clave'}
        hint="El contenido de qwen-tts/clave.txt en el Mac. Solo hace falta a través de un túnel."
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>Guardar y probar</Button>
        {config?.hasToken && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => save.mutate({ url, token: '' })}>
            Quitar clave
          </Button>
        )}
      </div>
      {busy ? (
        <p className="flex items-center gap-2 text-xs text-text-muted"><Loader size={11} className="animate-spin" /> Probando conexión…</p>
      ) : save.error ? (
        <p className="flex items-center gap-2 text-xs text-red-400"><AlertCircle size={11} /> {save.error.message}</p>
      ) : config?.connected ? (
        <p className="flex items-center gap-2 text-xs text-green-400"><CheckCircle2 size={11} /> Conectado: {config.voiceCount} voces locales</p>
      ) : config ? (
        <p className="flex items-center gap-2 text-xs text-amber-400"><AlertCircle size={11} className="flex-shrink-0" /> {config.error}</p>
      ) : null}
    </form>
  );
}
