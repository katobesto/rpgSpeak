#!/usr/bin/env python3
"""API local de Qwen3-TTS (MLX, Apple Silicon) para rpgSpeak.

  venv/bin/python server.py [--port 8021]

GET  /health
GET  /voices
POST /synthesize  {text, voice_id, speed, temperature} -> audio/mpeg en streaming

Las voces son grabaciones de referencia: referencias/voces.json y, para las que
no se suben al repo, referencias/locales/voces.json. Se releen en cada petición.
"""
import argparse
import asyncio
import hmac
import json
import logging
import os
import re
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

# El modelo ya está en disco (instalar.sh): sin esto consulta HuggingFace en cada carga.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

AQUI = Path(__file__).resolve().parent
MODELO = os.environ.get("QWEN_TTS_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16")
# Libera la memoria (~6 GB) tras este tiempo sin uso; recargar cuesta 1-2 s.
INACTIVIDAD_S = float(os.environ.get("QWEN_TTS_IDLE_MINUTES", "10")) * 60
MAX_TROZO = 280
PREFIJO = "qwen_"

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("qwen-tts")


def cargar_voces() -> dict[str, dict]:
    voces = {}
    for carpeta in (AQUI / "referencias", AQUI / "referencias" / "locales"):
        indice = carpeta / "voces.json"
        if not indice.exists():
            continue
        for clave, v in json.loads(indice.read_text()).items():
            wav = carpeta / f"{clave}.wav"
            if wav.exists():
                voces[PREFIJO + clave] = {**v, "wav": str(wav)}
            else:
                log.warning("Falta %s: se omite la voz", wav)
    return voces


def trocear(texto: str) -> list[tuple[str, bool]]:
    """Agrupa frases en trozos cortos: (trozo, termina_parrafo)."""
    trozos = []
    for parrafo in re.split(r"\n+", texto):
        # Un trozo sin letras ni cifras ("...", "—") hace divagar al modelo.
        frases = [f for f in re.split(r"(?<=[.!?…])[\"»”)]*\s+", parrafo.strip()) if re.search(r"\w", f)]
        partes = []
        for f in frases:
            while len(f) > MAX_TROZO:
                corte = max(f.rfind(s, 0, MAX_TROZO) for s in (", ", "; ", ": "))
                corte = corte + 1 if corte > 60 else f.rfind(" ", 0, MAX_TROZO)
                corte = corte if corte > 0 else MAX_TROZO
                partes.append(f[:corte].strip())
                f = f[corte:].strip()
            if f:
                partes.append(f)
        actual = ""
        grupo = []
        for p in partes:
            if actual and len(actual) + len(p) + 1 > MAX_TROZO:
                grupo.append(actual)
                actual = p
            else:
                actual = f"{actual} {p}".strip()
        if actual:
            grupo.append(actual)
        trozos += [(g, i == len(grupo) - 1) for i, g in enumerate(grupo)]
    return trozos


class Motor:
    """Todo el trabajo MLX pasa por un único hilo: una síntesis cada vez."""

    def __init__(self):
        self.hilo = ThreadPoolExecutor(1, thread_name_prefix="mlx")
        self.modelo = None
        self.ultimo_uso = time.monotonic()
        self.pendientes = 0

    def _cargar(self):
        if self.modelo is None:
            from mlx_audio.tts.utils import load_model

            t = time.perf_counter()
            self.modelo = load_model(MODELO)
            log.info("Modelo cargado en %.1f s", time.perf_counter() - t)
        return self.modelo

    def _descargar(self):
        if self.modelo is None or self.pendientes or time.monotonic() - self.ultimo_uso < INACTIVIDAD_S:
            return
        import gc

        import mlx.core as mx

        self.modelo = None
        gc.collect()
        mx.clear_cache()
        log.info("Modelo descargado por inactividad")

    def _sintetizar(self, voz, trozos, temperatura, salida, cancelado):
        import mlx.core as mx

        if cancelado.is_set():
            return
        modelo = self._cargar()
        sr = modelo.sample_rate
        for texto, fin_parrafo in trozos:
            mx.random.seed(3)  # misma semilla por trozo: timbre estable en todo el mensaje
            for r in modelo.generate(
                text=texto,
                ref_audio=voz["wav"],
                ref_text=voz["text"],
                lang_code="spanish",
                temperature=temperatura,
                # ~0,85 tokens por carácter; el margen evita que divague sin fin.
                max_tokens=int(len(texto) * 2.5) + 60,
                stream=True,
                streaming_interval=0.5,
            ):
                if cancelado.is_set():
                    return
                pcm = np.clip(np.array(r.audio, dtype=np.float32), -1, 1)
                salida.write((pcm * 32767).astype("<i2").tobytes())
                salida.flush()
            salida.write(b"\0\0" * int(sr * (0.35 if fin_parrafo else 0.12)))

    def trabajo(self, voz, trozos, temperatura, salida, cancelado):
        t = time.perf_counter()
        try:
            self._sintetizar(voz, trozos, temperatura, salida, cancelado)
        except (BrokenPipeError, ValueError):
            if not cancelado.is_set():
                raise
        finally:
            self.ultimo_uso = time.monotonic()
            self.pendientes -= 1
            try:
                salida.close()
            except OSError:
                pass
            log.info("%s en %.1f s", "Cancelado" if cancelado.is_set() else "Terminado", time.perf_counter() - t)


motor = Motor()


async def vigilar_inactividad():
    while True:
        await asyncio.sleep(min(30, max(1, INACTIVIDAD_S / 2)))
        motor.hilo.submit(motor._descargar)


@asynccontextmanager
async def ciclo(_app):
    vigilante = asyncio.create_task(vigilar_inactividad())
    yield
    vigilante.cancel()


def clave() -> str:
    fichero = AQUI / "clave.txt"
    return os.environ.get("QWEN_TTS_TOKEN") or (fichero.read_text().strip() if fichero.exists() else "")


async def autorizar(req: Request):
    """Lo que llega por un túnel exige clave; lo de este equipo, no.

    cloudflared corre en local, así que la IP no distingue una cosa de la otra:
    se mira el Host y las cabeceras que añade el proxy. Sin clave configurada,
    el acceso desde fuera queda cerrado.
    """
    remoto = req.url.hostname not in ("localhost", "127.0.0.1") or any(
        c in req.headers for c in ("cf-ray", "cf-connecting-ip", "x-forwarded-for")
    )
    if not remoto or req.url.path == "/health":
        return
    esperada = clave()
    if not esperada:
        raise HTTPException(403, "Acceso remoto cerrado: falta qwen-tts/clave.txt en el Mac")
    if not hmac.compare_digest(req.headers.get("authorization", "").encode(), f"Bearer {esperada}".encode()):
        raise HTTPException(401, "Clave de Qwen TTS incorrecta")


app = FastAPI(
    title="rpgSpeak Qwen TTS", lifespan=ciclo, dependencies=[Depends(autorizar)],
    docs_url=None, redoc_url=None, openapi_url=None,
)


class Peticion(BaseModel):
    text: str = Field(min_length=1, max_length=12000)
    voice_id: str
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    temperature: float = Field(default=0.667, ge=0.0, le=1.0)


@app.get("/health")
async def health():
    return {"status": "ok", "model": MODELO, "modelLoaded": motor.modelo is not None, "queue": motor.pendientes}


@app.get("/voices")
async def voices():
    return [
        {"id": i, "name": v["name"], "gender": v["gender"], "description": v["description"], "locale": "es-ES"}
        for i, v in cargar_voces().items()
    ]


@app.post("/synthesize")
async def synthesize(p: Peticion):
    voz = cargar_voces().get(p.voice_id)
    if not voz:
        raise HTTPException(404, f"Voz '{p.voice_id}' no encontrada")
    trozos = trocear(p.text)
    if not trozos:
        raise HTTPException(400, "No hay texto que leer")

    # El control «Expresividad» de rpgSpeak (0,1-1, por defecto 0,667) equivale
    # a 0,56-1,1 en Qwen, con 0,9 (el valor recomendado) en el punto por defecto.
    temperatura = 0.5 + 0.6 * p.temperature
    ffmpeg = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", "pipe:0",
         "-af", f"atempo={p.speed}", "-c:a", "libmp3lame", "-b:a", "96k", "-write_xing", "0",
         "-id3v2_version", "0", "-flush_packets", "1", "-f", "mp3", "pipe:1"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    )
    cancelado = threading.Event()
    cola: asyncio.Queue[bytes] = asyncio.Queue()
    bucle = asyncio.get_running_loop()

    def leer():
        while datos := ffmpeg.stdout.read1(8192):
            bucle.call_soon_threadsafe(cola.put_nowait, datos)
        ffmpeg.wait()
        bucle.call_soon_threadsafe(cola.put_nowait, b"")

    def cerrar():
        cancelado.set()
        if ffmpeg.poll() is None:
            ffmpeg.kill()

    threading.Thread(target=leer, daemon=True).start()
    log.info("Síntesis | %s | %d caracteres | %d trozos", p.voice_id, len(p.text), len(trozos))
    motor.pendientes += 1
    futuro = motor.hilo.submit(motor.trabajo, voz, trozos, temperatura, ffmpeg.stdin, cancelado)

    # Espera el primer audio para poder devolver un error HTTP de verdad.
    try:
        primero = await cola.get()
    except asyncio.CancelledError:
        cerrar()
        raise
    if not primero:
        error = (await asyncio.gather(asyncio.wrap_future(futuro), return_exceptions=True))[0]
        log.error("Sin audio: %s", error)
        raise HTTPException(500, f"Qwen no devolvió audio: {error}")

    async def emitir():
        completo = False
        try:
            datos = primero
            while datos:
                yield datos
                datos = await cola.get()
            # Si el modelo falló a mitad, corta la conexión: que no parezca completo.
            await asyncio.wrap_future(futuro)
            completo = True
        finally:
            if not completo:
                cerrar()

    return StreamingResponse(emitir(), media_type="audio/mpeg")


if __name__ == "__main__":
    import uvicorn

    a = argparse.ArgumentParser()
    a.add_argument("--port", type=int, default=8021)
    a.add_argument("--host", default="127.0.0.1")
    args = a.parse_args()
    log.info("Qwen TTS en http://%s:%d", args.host, args.port)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
