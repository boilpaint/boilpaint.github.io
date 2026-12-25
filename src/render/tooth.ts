import { mulberry32 } from '../model/rng';

/** How many px a piece of paper tooth is wide and high; it goes on over its edges. */
export const TOOTH = 256;

let made: Float32Array | null = null;
/** How high the paper is at each px, 0..1, every height as often. */
export function tooth(): Float32Array {
  if (made) return made;
  const rnd = mulberry32(0x5eed1e5), out = new Float32Array(TOOTH * TOOTH);
  for (const [cell, much] of [[8, 0.16], [4, 0.3], [2, 0.5], [1, 0.42]] as const) {
    const n = TOOTH / cell, grid = new Float32Array(n * n).map(() => rnd() - 0.5);
    for (let y = 0; y < TOOTH; y++) {
      const gy = y / cell, j = Math.floor(gy), fy = gy - j, sy = fy * fy * (3 - 2 * fy), up = (j % n) * n, down = ((j + 1) % n) * n;
      for (let x = 0; x < TOOTH; x++) {
        const gx = x / cell, i = Math.floor(gx), fx = gx - i, sx = fx * fx * (3 - 2 * fx), l = i % n, r = (i + 1) % n;
        const a = grid[up + l] + (grid[up + r] - grid[up + l]) * sx, b = grid[down + l] + (grid[down + r] - grid[down + l]) * sx;
        out[y * TOOTH + x] += (a + (b - a) * sy) * much;
      }
    }
  }
  // which share of the paper is lower
  const steps = 4096, count = new Uint32Array(steps + 1), step = (v: number) => Math.min(steps - 1, Math.max(0, Math.floor((v + 0.8) / 1.6 * steps)));
  for (const v of out) count[step(v) + 1]++;
  for (let i = 1; i <= steps; i++) count[i] += count[i - 1];
  for (let i = 0; i < out.length; i++) { const s = step(out[i]); out[i] = (count[s] + count[s + 1]) / 2 / out.length; }
  return (made = out);
}

const ramp = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
/**
 * Paper of height `v` under wax: how much of it is reached at a touch, and how much only with pressure. The rest stays
 * paper.
 */
export function waxParts(v: number): [number, number] {
  const high = ramp(0.36, 0.72, v);
  return [high, ramp(0.02, 0.24, v) * (1 - high)];
}
