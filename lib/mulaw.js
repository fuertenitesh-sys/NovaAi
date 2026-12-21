'use strict';

/**
 * ITU-T G.711 mu-law <-> Linear PCM16 codec (8 kHz telephony) + simple 8k <-> 16k resampler.
 * Pure JS, lookup-table decode, zero external dependencies.
 */

const MULAW_DECODE_TABLE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  let mu = (~i) & 0xff;
  let sign = mu & 0x80;
  let exponent = (mu >> 4) & 0x07;
  let mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  MULAW_DECODE_TABLE[i] = sign ? -sample : sample;
}

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;
const SEG_END = [0xff, 0x1ff, 0x3ff, 0x7ff, 0xfff, 0x1fff, 0x3fff, 0x7fff];

function linearToMulawSample(sample) {
  let pcm = sample;
  let mask;
  if (pcm < 0) {
    pcm = -pcm;
    mask = 0x7f;
  } else {
    mask = 0xff;
  }
  if (pcm > MULAW_CLIP) pcm = MULAW_CLIP;
  pcm += MULAW_BIAS;

  let seg = 8;
  for (let i = 0; i < 8; i++) {
    if (pcm <= SEG_END[i]) {
      seg = i;
      break;
    }
  }
  if (seg >= 8) return (0x7f ^ mask) & 0xff;
  const uval = (seg << 4) | ((pcm >> (seg + 3)) & 0x0f);
  return (uval ^ mask) & 0xff;
}

/**
 * Decode G.711 mu-law bytes (Buffer/Uint8Array) to signed 16-bit PCM Int16Array.
 */
function mulawToPcm16(mulawBytes) {
  const len = mulawBytes.length;
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = MULAW_DECODE_TABLE[mulawBytes[i]];
  }
  return out;
}

/**
 * Encode signed 16-bit PCM Int16Array to G.711 mu-law Buffer.
 */
function pcm16ToMulaw(pcm16) {
  const len = pcm16.length;
  const out = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    out[i] = linearToMulawSample(pcm16[i]);
  }
  return out;
}

/**
 * Linear interpolation upsampler: 8 kHz Int16Array -> 16 kHz Int16Array (2x).
 */
function upsample8kTo16k(pcm8k) {
  const n = pcm8k.length;
  const out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) {
    const cur = pcm8k[i];
    const next = i + 1 < n ? pcm8k[i + 1] : cur;
    out[i * 2] = cur;
    out[i * 2 + 1] = (cur + next) >> 1;
  }
  return out;
}

/**
 * Simple averaging downsampler: srcRate -> 8000 Hz Int16Array (works cleanly for 16k/24k/48k).
 */
function downsampleTo8k(pcm, srcRate) {
  if (!srcRate || srcRate === 8000) return pcm;
  const ratio = srcRate / 8000;
  const outLen = Math.floor(pcm.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(pcm.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += pcm[j];
      count++;
    }
    out[i] = count > 0 ? Math.round(sum / count) : 0;
  }
  return out;
}

module.exports = {
  mulawToPcm16,
  pcm16ToMulaw,
  upsample8kTo16k,
  downsampleTo8k
};
