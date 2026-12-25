import { describe, expect, test } from 'vitest';
import { noiseTile, tornEdges, type Tear } from '../../src/render/tear';
import { mulberry32 } from '../../src/model/rng';

/** The torn edge as it was first written: one mask at a time, from the alpha of its own picture. */
function oneByOne(alpha: Uint8ClampedArray, W: number, H: number, ox: number, oy: number, t: Tear): number[] {
  const n = noiseTile(), NT = Math.round(Math.sqrt(n.length)), out: number[] = [];
  const sx = Math.round(ox) + (t.seed & 255), sy = Math.round(oy) + ((t.seed >>> 8) & 255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = alpha[y * W + x] / 255, nz = n[((((y + sy) % NT) + NT) % NT) * NT + ((((x + sx) % NT) + NT) % NT)] * t.amp, k = (v + nz - t.at) / 0.05;
    out.push(v === 0 || k <= -1 ? 0 : k >= 1 ? 255 : Math.round((k + 1) * 127.5));
  }
  return out;
}

describe('tornEdges', () => {
  const W = 37, H = 29, rnd = mulberry32(5), red = new Uint8ClampedArray(W * H), green = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) { red[i] = Math.max(0, rnd() * 340 - 60); green[i] = Math.max(0, rnd() * 340 - 60); }
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { px[i * 4] = red[i]; px[i * 4 + 1] = green[i]; px[i * 4 + 3] = 255; }
  const tears: Tear[] = [{ from: 0, amp: 0.38, seed: 77, at: 0.45 }, { from: 0, amp: 0.6, seed: 80, at: 0.62 }, { from: 1, amp: 0.6, seed: 84 + 700, at: 0.38 }, { from: 1, amp: 0.38, seed: 88, at: 0.55 }];

  test('tears several edges from one picture exactly as one by one', () => {
    for (const [ox, oy] of [[0, 0], [-13, 401], [900.4, -31.6]]) {
      const got = tornEdges(px, W, H, ox, oy, tears);
      tears.forEach((t, k) => expect(Array.from(got[k], (p) => p >>> 24), `edge ${k} at ${ox},${oy}`).toEqual(oneByOne(t.from ? green : red, W, H, ox, oy, t)));
    }
  });
  test('leaves white wherever there is paper, and nothing elsewhere', () => {
    for (const edge of tornEdges(px, W, H, 0, 0, tears)) for (const p of edge) expect(p === 0 || (p & 0xffffff) === 0xffffff).toBe(true);
  });
});
