import { describe, expect, it } from 'vitest';
import { smear } from '../../src/render/relief';

/** The same blur the slow way: pixels past the edge count as nothing. */
function slow(a: Float32Array, W: number, H: number, r: number): Float32Array {
  const out = new Float32Array(W * H), n = (r * 2 + 1) ** 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i++) s += a[j * W + i];
    out[y * W + x] = s / n;
  }
  return out;
}

describe('smear', () => {
  it('is a plain box blur, however narrow the picture or wide the box', () => {
    for (const [W, H, r] of [[9, 7, 1], [12, 5, 3], [5, 12, 4], [3, 3, 6], [1, 8, 2], [8, 1, 2], [20, 20, 9], [6, 6, 3], [7, 7, 3]]) {
      let seed = W * 31 + H * 7 + r;
      const a = Float32Array.from({ length: W * H }, () => ((seed = (seed * 16807) % 2147483647) % 100) / 100), want = slow(a, W, H, r);
      smear(a, W, H, r, new Float32Array(W * H), 1);
      for (let i = 0; i < a.length; i++) expect(a[i], `${W}x${H} r${r} at ${i}`).toBeCloseTo(want[i], 4);
    }
  });

  it('leaves a picture alone when there is nothing to blur', () => {
    const a = Float32Array.from([1, 0, 0.5, 0.25]);
    smear(a, 2, 2, 0, new Float32Array(4));
    expect([...a]).toEqual([1, 0, 0.5, 0.25]);
  });
});
