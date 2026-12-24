import { clamp, clamp01 } from '../rng';
import { resampleSeries } from '../styles/common';

export interface AudioBufferLike {
  sampleRate: number;
  duration: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioFeatures {
  duration: number;
  sampleRate: number;
  channels: number;
  points: number;
  energy: number[];
  brightness: number[];
  bands: number[][];
  onsets: { position: number; weight: number }[];
  stats: {
    intensity: number;
    brightnessHz: number;
    variation: number;
    onsetCount: number;
    peak: number;
    bandShare: number[];
  };
}

const FFT_SIZE = 2048;
const MAX_FRAMES = 640;
const MIN_FRAMES = 24;

const rootCache = new Map<number, { cos: Float64Array; sin: Float64Array }>();

function getRoots(n: number) {
  let r = rootCache.get(n);
  if (r) return r;
  const half = n >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let j = 0; j < half; j++) {
    const a = (-2 * Math.PI * j) / n;
    cos[j] = Math.cos(a);
    sin[j] = Math.sin(a);
  }
  r = { cos, sin };
  rootCache.set(n, r);
  return r;
}

function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  const { cos, sin } = getRoots(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const j = k * step;
        const wr = cos[j];
        const wi = sin[j];
        const a = i + k;
        const b = a + half;
        const vr = re[b] * wr - im[b] * wi;
        const vi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
      }
    }
  }
}

function mean(arr: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return arr.length ? s / arr.length : 0;
}

function std(arr: ArrayLike<number>): number {
  const m = mean(arr);
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += (arr[i] - m) * (arr[i] - m);
  return Math.sqrt(arr.length ? s / arr.length : 0);
}

export function analyzeAudio(buffer: AudioBufferLike, points = 256): AudioFeatures {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const chs = Math.max(1, buffer.numberOfChannels);
  let mono: Float32Array;
  if (chs === 1) {
    mono = buffer.getChannelData(0);
  } else {
    mono = new Float32Array(len);
    for (let c = 0; c < chs; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < len; i++) mono[i] += data[i] / chs;
    }
  }

  const N = FFT_SIZE;
  const nyquist = sr / 2;
  const nFrames = clamp(Math.ceil(len / 1024), MIN_FRAMES, MAX_FRAMES);
  const hop =
    len > N
      ? Math.max(512, Math.floor((len - N) / Math.max(1, nFrames - 1)))
      : Math.max(1, Math.floor(len / nFrames));

  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));

  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const rms = new Float64Array(nFrames);
  const peak = new Float64Array(nFrames);
  const centroid = new Float64Array(nFrames);
  const flux = new Float64Array(nFrames);
  const bandsRaw: Float64Array[] = [0, 1, 2, 3].map(() => new Float64Array(nFrames));
  const binHz = sr / N;
  const edges = [20, 250, 1000, 4000, nyquist + 1];
  const binRanges = [0, 1, 2, 3].map((b) => {
    const lo = Math.max(1, Math.ceil(edges[b] / binHz));
    const hi = Math.max(lo, Math.min(N / 2, Math.floor(edges[b + 1] / binHz)));
    return [lo, hi] as const;
  });
  const mags = new Float64Array(N / 2 + 1);
  const prevMag = new Float64Array(N / 2 + 1);

  for (let f = 0; f < nFrames; f++) {
    const start = Math.min(Math.max(0, f * hop), Math.max(0, len - N));
    let sumSq = 0;
    let pk = 0;
    for (let i = 0; i < N; i++) {
      const s = start + i < len ? mono[start + i] : 0;
      sumSq += s * s;
      const a = s < 0 ? -s : s;
      if (a > pk) pk = a;
      re[i] = s * win[i];
      im[i] = 0;
    }
    rms[f] = Math.sqrt(sumSq / N);
    peak[f] = pk;

    fftInPlace(re, im);
    let magSum = 0;
    let freqSum = 0;
    for (let bin = 0; bin <= N / 2; bin++) {
      const m = Math.hypot(re[bin], im[bin]);
      mags[bin] = m;
      if (bin > 0) {
        magSum += m;
        freqSum += bin * binHz * m;
      }
    }
    centroid[f] = magSum > 1e-8 ? freqSum / magSum : 0;

    for (let b = 0; b < 4; b++) {
      const [lo, hi] = binRanges[b];
      let s2 = 0;
      for (let bin = lo; bin <= hi; bin++) s2 += mags[bin] * mags[bin];
      bandsRaw[b][f] = Math.sqrt(s2 / Math.max(1, hi - lo + 1));
    }

    if (f > 0) {
      let fl = 0;
      for (let bin = 1; bin <= N / 2; bin++) {
        const d = mags[bin] - prevMag[bin];
        if (d > 0) fl += d;
      }
      flux[f] = fl / (N / 4);
    }
    prevMag.set(mags);
  }

  const maxRms = Math.max(...rms);
  const energyN = new Float64Array(nFrames);
  for (let f = 0; f < nFrames; f++) energyN[f] = maxRms > 1e-9 ? rms[f] / maxRms : 0;

  const brightnessN = new Float64Array(nFrames);
  const logDen = Math.log2(nyquist / 80);
  for (let f = 0; f < nFrames; f++) {
    const c = centroid[f];
    brightnessN[f] = c > 80 && logDen > 0 ? clamp01(Math.log2(c / 80) / logDen) : 0;
  }

  const bandsN: Float64Array[] = bandsRaw.map((arr) => {
    const mx = Math.max(...arr);
    const out = new Float64Array(nFrames);
    for (let f = 0; f < nFrames; f++) out[f] = mx > 1e-12 ? arr[f] / mx : 0;
    return out;
  });

  const fluxMean = mean(flux);
  const fluxStd = std(flux);
  const threshold = fluxMean + 0.9 * fluxStd;
  const minGap = Math.max(1, Math.round((0.12 * sr) / Math.max(1, hop)));
  const onsets: { position: number; weight: number }[] = [];
  let lastOnset = -minGap;
  for (let f = 1; f < nFrames; f++) {
    const isPeak = flux[f] > threshold && flux[f] >= flux[f - 1] && (f + 1 >= nFrames || flux[f] > flux[f + 1]);
    if (isPeak && f - lastOnset >= minGap) {
      onsets.push({
        position: f / (nFrames - 1),
        weight: clamp01((flux[f] - fluxMean) / (3 * fluxStd + 1e-9)),
      });
      lastOnset = f;
    }
  }

  const energyArr = Array.from(energyN);
  const eMean = mean(energyN);
  const cv = eMean > 1e-6 ? std(energyN) / eMean : 0;

  let weightedCentroid = 0;
  let weightSum = 0;
  for (let f = 0; f < nFrames; f++) {
    const w = energyN[f] > 0.05 ? energyN[f] : 0;
    weightedCentroid += centroid[f] * w;
    weightSum += w;
  }
  const brightnessHz = weightSum > 0 ? weightedCentroid / weightSum : mean(centroid);

  const bandMeans = bandsRaw.map((arr) => mean(arr));
  const bandSum = bandMeans.reduce((s, x) => s + x, 0);
  const bandShare = bandSum > 1e-12 ? bandMeans.map((x) => x / bandSum) : [0.25, 0.25, 0.25, 0.25];

  return {
    duration: buffer.duration,
    sampleRate: sr,
    channels: chs,
    points,
    energy: resampleSeries(energyArr, points),
    brightness: resampleSeries(Array.from(brightnessN), points),
    bands: bandsN.map((arr) => resampleSeries(Array.from(arr), points)),
    onsets,
    stats: {
      intensity: clamp01(eMean),
      brightnessHz,
      variation: clamp01(cv / 1.5),
      onsetCount: onsets.length,
      peak: Math.max(...peak),
      bandShare,
    },
  };
}

let sharedCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio API is not available in this browser.');
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export function closeAudioContext(): void {
  const ctx = sharedCtx;
  sharedCtx = null;
  if (ctx) void ctx.close().catch(() => undefined);
}

export async function decodeArrayBuffer(ab: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  return await ctx.decodeAudioData(ab.slice(0));
}
