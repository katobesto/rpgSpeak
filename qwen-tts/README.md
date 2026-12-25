# Qwen TTS local

Voces en español de España generadas en este equipo con Qwen3-TTS 1.7B (MLX). Solo Mac con Apple Silicon.

```bash
./qwen-tts/instalar.sh   # una vez: venv + modelo (~4,3 GB)
./dev.sh                 # lo arranca solo en el puerto 8021
```

Si no está instalado o arrancado, sus voces no aparecen y rpgSpeak sigue con Edge TTS.

## Añadir una voz

1. Graba 5-15 s limpios de alguien de España (con su permiso): el acento y la expresividad salen de ahí.
2. `ffmpeg -i grabacion.m4a -ac 1 -ar 24000 qwen-tts/referencias/locales/mivoz.wav`
3. Añade la entrada en `qwen-tts/referencias/locales/voces.json`. `text` debe ser la transcripción exacta:

```json
"mivoz": { "name": "Mi voz", "gender": "female", "description": "…", "text": "Lo que se dice en la grabación." }
```

No hace falta reiniciar. `referencias/locales/` está en `.gitignore`; lo que va en `referencias/` se publica con el repo
(ver `referencias/LICENCIAS.md`).

## Usarlo desde un VPS

1. En el Mac, crea la clave: `openssl rand -hex 32 > qwen-tts/clave.txt` (ignorada por git).
2. Apunta un hostname del túnel a `http://localhost:8021`.
3. En rpgSpeak, como administrador: Ajustes → Voz / TTS → Voces locales. Pon la URL del túnel y la clave, y pulsa «Guardar y probar».
4. Arranca el servicio con `qwen-tts/arrancar.sh` (evita que el Mac se duerma mientras está abierto).

Desde fuera se exige la clave; desde el propio Mac, no. Si el Mac está apagado, rpgSpeak sigue con Edge.

## Variables

| Variable | Por defecto | |
|---|---|---|
| `QWEN_TTS_URL` | `http://127.0.0.1:8021` | dónde lo busca rpgSpeak si no se ha configurado en Ajustes |
| `QWEN_TTS_IDLE_MINUTES` | `10` | minutos sin uso antes de liberar la memoria (~6 GB) |
| `QWEN_TTS_MODEL` | `mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16` | modelo |

API: `GET /health`, `GET /voices`, `POST /synthesize` `{text, voice_id, speed, temperature}` → MP3 en streaming.
Atiende una síntesis cada vez; las demás esperan en cola.
