#!/usr/bin/env bash
# Arranca solo el servicio de voz. Ctrl+C o cerrar la ventana para pararlo.
cd "$(dirname "$0")" || exit 1
PUERTO="${1:-8021}"
if curl -sf -m 2 "http://127.0.0.1:$PUERTO/health" | grep -q '"modelLoaded"'; then
  echo "✅  El servicio de voz ya está en marcha en el puerto $PUERTO."
  exit 0
fi
if lsof -tiTCP:"$PUERTO" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "❌  Otro programa está usando el puerto $PUERTO."
  exit 1
fi
[ -x venv/bin/python ] || { echo "❌  Falta instalarlo: ./qwen-tts/instalar.sh"; exit 1; }
echo "🎙   Voz de rpgSpeak → http://localhost:$PUERTO"
[ -s clave.txt ] && echo "🔑  Acceso remoto: con clave" || echo "🔒  Acceso remoto: cerrado (no hay clave.txt)"
echo "    Ctrl+C para detenerlo."
# caffeinate: que el Mac no se duerma mientras da servicio
exec caffeinate -i venv/bin/python server.py --port "$PUERTO"
