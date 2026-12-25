#!/usr/bin/env python3
"""Prueba local de Qwen3-TTS (MLX) en español de España.

  venv/bin/python probar_voces.py                      # genera todas las muestras
  venv/bin/python probar_voces.py mujer "Hola, viajero" # una voz con tu texto

Se clona desde referencias castellanas porque el modelo VoiceDesign (voz por
descripción) sesea aunque se le pida acento de España.
"""
import json
import sys
import time
from pathlib import Path

import mlx.core as mx
import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model

AQUI = Path(__file__).parent
OUT = AQUI / "muestras"
VOCES = {k: v["text"] for k, v in json.loads((AQUI / "referencias/voces.json").read_text()).items()}
TEXTOS = {
    "bienvenida": "Gracias por venir, viajero. Hace cinco noches que la ceniza cae sobre la plaza, y vosotros sois los primeros en cruzar el bosque. Sentaos, os serviré una cerveza.",
    "narracion": "La posada olía a leña y a romero. Al fondo, una mujer encapuchada afilaba su espada en silencio, sin apartar los ojos de la puerta.",
    "dialogo": "¿De verdad pensáis entrar ahí dentro? ¡Estáis locos! Bueno... coged al menos esta luz, que os hará falta.",
}


def sintetizar(model, voz, nombre, texto):
    mx.random.seed(3)
    t = time.perf_counter()
    primero, trozos = None, []
    for r in model.generate(
        text=texto, ref_audio=str(AQUI / f"referencias/{voz}.wav"), ref_text=VOCES[voz],
        lang_code="spanish", stream=True, streaming_interval=0.5,
    ):
        trozos.append(np.array(r.audio))
        primero = primero or time.perf_counter() - t
    total = time.perf_counter() - t
    audio = np.concatenate(trozos)
    dur = len(audio) / model.sample_rate
    sf.write(OUT / f"{voz}_{nombre}.wav", audio, model.sample_rate)
    print(f"{voz}_{nombre:11} audio {dur:4.1f}s  1er trozo {primero:.2f}s  total {total:4.1f}s  RTF {total / dur:.2f}", flush=True)


def main():
    if len(sys.argv) not in (1, 3) or (len(sys.argv) == 3 and sys.argv[1] not in VOCES):
        sys.exit(f"{__doc__}\nVoces: {', '.join(VOCES)}")
    OUT.mkdir(exist_ok=True)
    model = load_model("mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16")
    if len(sys.argv) == 3:
        sintetizar(model, sys.argv[1], "prueba", sys.argv[2])
    else:
        for voz in VOCES:
            for nombre, texto in TEXTOS.items():
                sintetizar(model, voz, nombre, texto)
    print(f"memoria pico {mx.get_peak_memory() / 1e9:.1f} GB")


main()
