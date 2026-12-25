#!/usr/bin/env bash
# Prepara Qwen TTS (solo Mac con Apple Silicon; requiere uv y ffmpeg). Descarga ~4,3 GB.
set -e
cd "$(dirname "$0")"
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "❌  Qwen TTS necesita un Mac con Apple Silicon."; exit 1; }
for c in uv ffmpeg; do command -v $c >/dev/null || { echo "❌  Falta $c: brew install $c"; exit 1; }; done
[ -d venv ] || uv venv --python 3.11 venv
uv pip install --python venv/bin/python -r requirements.txt
venv/bin/hf download mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16
echo "✅  Listo. dev.sh lo arrancará automáticamente."
