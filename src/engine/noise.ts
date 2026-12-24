import { mulberry32 } from './rng';

export type Noise2D = (x: number, y: number) => number;

export function makeValueNoise(seed: number): Noise2D {
  const rng = mulberry32(seed);
  const table = new Float32Array(256 * 256);
  for (let i = 0; i < table.length; i++) table[i] = rng();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = smooth(fx);
    const v = smooth(fy);
    const v00 = table[(ix & 255) | ((iy & 255) << 8)];
    const v10 = table[((ix + 1) & 255) | ((iy & 255) << 8)];
    const v01 = table[(ix & 255) | (((iy + 1) & 255) << 8)];
    const v11 = table[((ix + 1) & 255) | (((iy + 1) & 255) << 8)];
    const a = v00 + (v10 - v00) * u;
    const b = v01 + (v11 - v01) * u;
    return a + (b - a) * v;
  };
}

export function makeFbm(seed: number, octaves = 3): Noise2D {
  const noise = makeValueNoise(seed);
  return (x: number, y: number) => {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += noise(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  };
}
