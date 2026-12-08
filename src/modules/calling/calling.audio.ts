/*
 * Sound between a phone line and Organic Mitra's call pipeline.
 *
 * Plivo streams the caller as G.711 μ-law at 8 kHz; the pipeline (chat.pipeline.ts) listens to 16 kHz 16-bit PCM, as
 * the website's microphone sends it. Organic Mitra's voice comes out of the pipeline as WAV pieces (ElevenLabs / Sarvam PCM)
 * or whole MP3 lines (her short lines, the fallback voice); the phone needs it as μ-law at 8 kHz again.
 */
import { logger } from "../../utils/logger";

const PHONE_RATE = 8000;
const PIPELINE_RATE = 16000;

/* ── G.711 μ-law ── */

const BIAS = 0x84;
const CLIP = 32635;

const ULAW_TO_LINEAR = (() => {
  const table = new Int16Array(256);
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff;
    const exponent = (u >> 4) & 0x07;
    const mantissa = u & 0x0f;
    const magnitude = (((mantissa << 3) + BIAS) << exponent) - BIAS;
    table[i] = u & 0x80 ? -magnitude : magnitude;
  }
  return table;
})();

const linearToUlaw = (sample: number) => {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--;
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
};

/** The caller's sound for the pipeline: each μ-law chunk becomes 16 kHz PCM (the last sample carries over, so chunks join smoothly) */
export class CallerSound {
  private last = 0;

  toPipeline(ulaw: Buffer): Buffer {
    const out = Buffer.alloc(ulaw.length * 4);
    for (let i = 0; i < ulaw.length; i++) {
      const sample = ULAW_TO_LINEAR[ulaw[i]];
      out.writeInt16LE((this.last + sample) >> 1, i * 4);
      out.writeInt16LE(sample, i * 4 + 2);
      this.last = sample;
    }
    return out;
  }
}

/* ── Resampling (windowed sinc, low-passed below the lower rate's Nyquist) ── */

const ZERO_CROSSINGS = 8;

export const resample = (input: Float32Array, from: number, to: number): Float32Array => {
  if (from === to || !input.length) return input;
  const ratio = to / from;
  const out = new Float32Array(Math.floor(input.length * ratio));
  const cutoff = Math.min(1, ratio) * 0.92; // of the source's Nyquist frequency
  const half = ZERO_CROSSINGS / cutoff; // window half-width, in source samples
  const last = input.length - 1;
  for (let i = 0; i < out.length; i++) {
    const t = i / ratio;
    const left = Math.ceil(t - half);
    const right = Math.floor(t + half);
    let sum = 0;
    let weights = 0;
    for (let j = left; j <= right; j++) {
      const d = t - j;
      const x = cutoff * d;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = cutoff * sinc * 0.5 * (1 + Math.cos((Math.PI * d) / half));
      sum += input[j < 0 ? 0 : j > last ? last : j] * w;
      weights += w;
    }
    out[i] = weights ? sum / weights : 0;
  }
  return out;
};

/* ── Decoding Organic Mitra's voice ── */

type Decoded = { samples: Float32Array; rate: number };

const mono = (channels: Float32Array[]): Float32Array => {
  if (channels.length <= 1) return channels[0] || new Float32Array(0);
  const out = new Float32Array(channels[0].length);
  for (const channel of channels) for (let i = 0; i < out.length; i++) out[i] += (channel[i] || 0) / channels.length;
  return out;
};

/** A WAV's PCM (16-bit, any rate, mono or stereo); null if it isn't one we can read */
const fromWav = (wav: Buffer): Decoded | null => {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") return null;
  let offset = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  let format = 1;
  while (offset + 8 <= wav.length) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = wav.readUInt16LE(body);
      channels = wav.readUInt16LE(body + 2);
      rate = wav.readUInt32LE(body + 4);
      bits = wav.readUInt16LE(body + 14);
    } else if (id === "data") {
      if (!rate || bits !== 16 || (format !== 1 && format !== 0xfffe)) return null;
      // A streamed WAV may carry a placeholder size: read what is there
      const end = Math.min(wav.length, body + size);
      const frames = Math.floor((end - body) / (2 * channels));
      const split = Array.from({ length: channels }, () => new Float32Array(frames));
      for (let f = 0; f < frames; f++) {
        for (let c = 0; c < channels; c++) split[c][f] = wav.readInt16LE(body + (f * channels + c) * 2) / 32768;
      }
      return { samples: mono(split), rate };
    }
    offset = body + size + (size % 2);
  }
  return null;
};

const isMp3 = (data: Buffer) => data.length > 4 && (data.toString("ascii", 0, 3) === "ID3" || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0));

/* mpg123-decoder is an ES module: imported for real (a CommonJS build would otherwise turn import() into require()) */
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const importModule = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<any>;
let decoding = Promise.resolve();

const fromMp3 = (mp3: Buffer): Promise<Decoded | null> => {
  // One at a time: the WASM decoder isn't shared between overlapping decodes
  const run = decoding.then(async () => {
    const { MPEGDecoder } = await importModule("mpg123-decoder");
    const decoder = new MPEGDecoder();
    await decoder.ready;
    try {
      const { channelData, sampleRate, samplesDecoded } = decoder.decode(new Uint8Array(mp3.buffer, mp3.byteOffset, mp3.length));
      if (!samplesDecoded || !sampleRate) return null;
      return { samples: mono(channelData as Float32Array[]), rate: sampleRate as number };
    } finally {
      decoder.free();
    }
  });
  decoding = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

/** Organic Mitra's voice (a WAV piece or an MP3 line) as 8 kHz μ-law for the phone, at `volume` (1 = as made); null if it couldn't be read */
export const forPhone = async (audio: Buffer, volume = 1): Promise<Buffer | null> => {
  let decoded: Decoded | null = null;
  try {
    decoded = fromWav(audio) ?? (isMp3(audio) ? await fromMp3(audio) : null);
  } catch (error: any) {
    logger.warn(`AI Calling: could not decode Organic Mitra's voice (${audio.length} bytes): ${error?.message}`);
    return null;
  }
  if (!decoded) return null;
  const phone = resample(decoded.samples, decoded.rate, PHONE_RATE);
  const out = Buffer.alloc(phone.length);
  for (let i = 0; i < phone.length; i++) out[i] = linearToUlaw(phone[i] * 32767 * volume);
  return out;
};

/** 8 kHz μ-law as a WAV (16-bit PCM), to listen to what the phone line carries */
export const ulawToWav = (ulaw: Buffer): Buffer => {
  const pcm = Buffer.alloc(ulaw.length * 2);
  for (let i = 0; i < ulaw.length; i++) pcm.writeInt16LE(ULAW_TO_LINEAR[ulaw[i]], i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(PHONE_RATE, 24);
  header.writeUInt32LE(PHONE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

export const PHONE_SAMPLE_RATE = PHONE_RATE;
export const PIPELINE_SAMPLE_RATE = PIPELINE_RATE;
