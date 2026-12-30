// Al empezar a sonar, el iPhone tarda alrededor de un segundo en activar la
// salida de audio y se come lo que suene mientras tanto. Se antepone a la voz un
// ruido casi inaudible para que lo que se pierda sea eso. Es ruido y no silencio
// porque algunos auriculares Bluetooth no despiertan con silencio digital.
//
// Los fotogramas se construyen con la misma cabecera que la voz (frecuencia,
// bitrate y canales), así el resultado es un único MP3 continuo.

const LEAD_IN_SECONDS = 1.2;
/** Ganancia global MP3 (cada 4 puntos, 6 dB): deja el ruido en torno a -60 dBFS. */
const NOISE_GAIN = 160;

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = [44100, 48000, 32000];

export function needsLeadIn(): boolean {
  // El iPad se presenta como Mac; lo delata la pantalla táctil.
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/** Salta la etiqueta ID3v2 inicial, si la hay. */
function firstFrameOffset(b: Uint8Array): number {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  return 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
}

function buildNoise(h: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const version = (h[1] >> 3) & 3; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
  const isLayer3 = ((h[1] >> 1) & 3) === 1;
  const bitrateIdx = h[2] >> 4;
  const rateIdx = (h[2] >> 2) & 3;
  if (h[0] !== 0xff || (h[1] & 0xe0) !== 0xe0 || version === 1 || !isLayer3
    || bitrateIdx === 0 || bitrateIdx === 15 || rateIdx === 3) return null;

  const v1 = version === 3;
  const channels = h[3] >> 6 === 3 ? 1 : 2;
  const granules = v1 ? 2 : 1;
  const sampleRate = SAMPLE_RATES[rateIdx] / (v1 ? 1 : version === 2 ? 2 : 4);
  const bitrate = (v1 ? BITRATES_V1 : BITRATES_V2)[bitrateIdx] * 1000;
  const frameSize = Math.floor(((v1 ? 144 : 72) * bitrate) / sampleRate);
  const sideInfo = v1 ? (channels === 1 ? 17 : 32) : (channels === 1 ? 9 : 17);
  // Cada byte de datos codifica 4 coeficientes de ±1; 40 bastan para un ruido grave.
  const noiseBytes = Math.min(40, Math.floor((frameSize - 4 - sideInfo) / (granules * channels)));
  if (noiseBytes < 1) return null;

  const frames = Math.ceil((LEAD_IN_SECONDS * sampleRate) / (granules * 576));
  const out = new Uint8Array(frames * frameSize);
  for (let f = 0; f < frames; f++) {
    let bit = f * frameSize * 8;
    const put = (value: number, length: number) => {
      for (let i = length - 1; i >= 0; i--, bit++) {
        if ((value >> i) & 1) out[bit >> 3] |= 0x80 >> (bit & 7);
      }
    };
    put(0xff, 8);
    put(h[1] | 1, 8);    // sin CRC
    put(h[2] & 0xfd, 8); // sin relleno
    put(h[3], 8);
    // main_data_begin, bits privados y scfsi, todo a cero
    put(0, v1 ? 9 + (channels === 1 ? 5 : 3) + 4 * channels : 8 + channels);
    for (let i = 0; i < granules * channels; i++) {
      put(noiseBytes * 8, 12);   // part2_3_length
      put(0, 9);                 // big_values
      put(NOISE_GAIN, 8);        // global_gain
      put(0, v1 ? 4 : 9);        // scalefac_compress
      put(0, 1 + 22);            // ventana normal, tablas y regiones
      put(0, v1 ? 2 : 1);        // preflag (solo MPEG-1) y scalefac_scale
      put(1, 1);                 // count1table_select: códigos fijos de 4 bits
    }
    for (let i = 0; i < noiseBytes * granules * channels; i++) {
      put(Math.floor(Math.random() * 16), 8); // «0000» = cuatro unos, y sus signos
    }
  }
  return out;
}

/** Antepone el ruido a un MP3 (o a su primer trozo). Si no lo reconoce, lo devuelve igual. */
export function withLeadIn(mp3: Uint8Array): Uint8Array {
  const at = firstFrameOffset(mp3);
  const noise = mp3.length >= at + 4 ? buildNoise(mp3.subarray(at, at + 4)) : null;
  if (!noise) return mp3;
  const out = new Uint8Array(noise.length + mp3.length - at);
  out.set(noise);
  out.set(mp3.subarray(at), noise.length);
  return out;
}
