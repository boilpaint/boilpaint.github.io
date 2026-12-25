import { describe, expect, test } from 'vitest';
import { floodFill, growFill } from '../../src/model/flood';

type Px = [number, number, number, number];
function image(w: number, h: number, paint: (x: number, y: number) => Px) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(paint(x, y), (y * w + x) * 4);
  return px;
}
const W: Px = [255, 255, 255, 255];
const K: Px = [0, 0, 0, 255];

describe('floodFill', () => {
  // 10x10 white with a black square outline from (2,2) to (6,6)
  const px = image(10, 10, (x, y) => {
    const onEdge = x >= 2 && x <= 6 && y >= 2 && y <= 6 && (x === 2 || x === 6 || y === 2 || y === 6);
    return onEdge ? K : W;
  });
  test('flood fills enclosed square and not outside', () => {
    const r = floodFill(px, 10, 10, 4, 4)!;
    expect(r).not.toBeNull();
    expect([r.x, r.y, r.w, r.h]).toEqual([3, 3, 3, 3]);
    expect(r.mask.length).toBe(9);
    expect(Array.from(r.mask).every((v) => v === 255)).toBe(true);
  });
  test('outside fill covers the border and excludes interior', () => {
    const r = floodFill(px, 10, 10, 0, 0)!;
    expect([r.x, r.y, r.w, r.h]).toEqual([0, 0, 10, 10]);
    expect(r.mask[4 * 10 + 4]).toBe(0);
    expect(r.mask[2 * 10 + 2]).toBe(0);
    expect(r.mask[0]).toBe(255);
  });
  test('floors fractional coordinates', () => {
    const r = floodFill(px, 10, 10, 4.9, 4.2)!;
    expect([r.x, r.y, r.w, r.h]).toEqual([3, 3, 3, 3]);
  });
  test('tolerance controls near-colours', () => {
    const g = image(4, 1, (x) => (x < 2 ? [100, 100, 100, 255] : [120, 100, 100, 255]));
    expect(floodFill(g, 4, 1, 0, 0, 10)!.w).toBe(2);
    expect(floodFill(g, 4, 1, 0, 0, 20)!.w).toBe(4);
  });
  test('flood out of bounds returns null', () => {
    expect(floodFill(px, 10, 10, -1, 3)).toBeNull();
    expect(floodFill(px, 10, 10, 10, 3)).toBeNull();
    expect(floodFill(px, 10, 10, 3, 10)).toBeNull();
  });
});

describe('growFill', () => {
  const T: Px = [0, 0, 0, 0]; // transparent
  const soft: Px = [0, 0, 0, 60]; // a line's anti-aliased edge (fringe: alpha < 128)
  const at = (r: { mask: Uint8Array; x: number; y: number; w: number; h: number }, x: number, y: number) =>
    x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h ? 0 : r.mask[(y - r.y) * r.w + (x - r.x)];

  test('grows the region and its crop box by 2 px into transparent pixels', () => {
    const px = image(20, 20, () => T);
    const res = { mask: new Uint8Array([255]), x: 10, y: 10, w: 1, h: 1 };
    const g = growFill(res, px, 20, 20);
    expect([g.x, g.y, g.w, g.h]).toEqual([8, 8, 5, 5]);
    expect(at(g, 12, 10)).toBe(255);
    expect(at(g, 10, 8)).toBe(255);
    expect(at(g, 11, 11)).toBe(255); // diamond: one step right, one down
    expect(at(g, 12, 12)).toBe(0); // corner is 4 steps away
  });

  test('clamps to the image bounds', () => {
    const px = image(5, 5, () => T);
    const g = growFill({ mask: new Uint8Array([255]), x: 0, y: 0, w: 1, h: 1 }, px, 5, 5);
    expect([g.x, g.y, g.w, g.h]).toEqual([0, 0, 3, 3]);
  });

  test('covers a soft line edge but never the opaque core, and never leaks past it', () => {
    // columns: 0..3 empty (filled region), 4 soft edge, 5 opaque core, 6.. empty other side
    const px = image(10, 3, (x) => (x === 4 ? soft : x === 5 ? K : T));
    const res = floodFill(px, 10, 3, 1, 1)!;
    expect(res.w).toBe(4);
    const g = growFill(res, px, 10, 3);
    expect(at(g, 4, 1)).toBe(255); // seam pixel now filled
    expect(at(g, 5, 1)).toBe(0); // line core untouched
    expect(at(g, 6, 1)).toBe(0); // no leak to the other side
  });

  test('does not cover a pencil line of alpha 230 (0.9)', () => {
    const pencil: Px = [0, 0, 0, 230];
    const px = image(10, 3, (x) => (x === 4 ? pencil : T));
    const g = growFill(floodFill(px, 10, 3, 1, 1)!, px, 10, 3);
    expect(at(g, 3, 1)).toBe(255);
    expect(at(g, 4, 1)).toBe(0);
    expect(at(g, 5, 1)).toBe(0);
  });

  test('covers an alpha-60 fringe next to the filled region', () => {
    const px = image(10, 3, (x) => (x === 4 ? [0, 0, 0, 60] : x === 5 ? [0, 0, 0, 230] : T));
    const g = growFill(floodFill(px, 10, 3, 1, 1, 10)!, px, 10, 3);
    expect(at(g, 4, 1)).toBe(255);
    expect(at(g, 5, 1)).toBe(0);
  });

  test('r = 0 returns the result unchanged', () => {
    const res = { mask: new Uint8Array([255]), x: 1, y: 1, w: 1, h: 1 };
    expect(growFill(res, image(3, 3, () => T), 3, 3, 0)).toBe(res);
  });
});

describe('on noisy pictures', () => {
  /** The plainest way: spread to the four neighbors as long as they are close to the first color. */
  const slowly = (px: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number) => {
    const at = (cx: number, cy: number) => px.subarray((cy * w + cx) * 4, (cy * w + cx) * 4 + 4), first = [...at(x, y)];
    const inside = new Set<number>(), next = [[x, y]];
    while (next.length) {
      const [cx, cy] = next.pop()!;
      if (cx < 0 || cy < 0 || cx >= w || cy >= h || inside.has(cy * w + cx) || at(cx, cy).some((v, i) => Math.abs(v - first[i]) > tolerance)) continue;
      inside.add(cy * w + cx);
      next.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return inside;
  };

  test('it finds the same area as the plainest search', () => {
    let s = 5;
    const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32;
    for (let round = 0; round < 40; round++) {
      const w = 5 + Math.floor(rnd() * 20), h = 5 + Math.floor(rnd() * 20), px = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < px.length; i += 4) { const v = rnd(); if (v > 0.35) px.set(v > 0.6 ? [200, 60, 20, 255] : [Math.floor(200 + rnd() * 50), 60, 20, Math.floor(215 + rnd() * 40)], i); }
      const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h), want = slowly(px, w, h, x, y, 32), got = floodFill(px, w, h, x, y)!;
      const mine = new Set<number>();
      got.mask.forEach((v, i) => { if (v) mine.add((got.y + Math.floor(i / got.w)) * w + got.x + (i % got.w)); });
      expect([...mine].sort((a, b) => a - b)).toEqual([...want].sort((a, b) => a - b));
    }
  });

  test('it grows a step at a time, through soft pixels only', () => {
    let s = 9;
    const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32;
    for (let round = 0; round < 40; round++) {
      const w = 5 + Math.floor(rnd() * 20), h = 5 + Math.floor(rnd() * 20), px = new Uint8ClampedArray(w * h * 4), r = 1 + (round % 3);
      for (let i = 3; i < px.length; i += 4) { const v = rnd(); px[i] = v < 0.4 ? 0 : v < 0.7 ? 40 + rnd() * 80 : 130 + rnd() * 125; }
      const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h), from = floodFill(px, w, h, x, y)!, got = growFill(from, px, w, h, r);
      let want = new Set<number>();
      from.mask.forEach((v, i) => { if (v) want.add((from.y + Math.floor(i / from.w)) * w + from.x + (i % from.w)); });
      for (let step = 0; step < r; step++) {
        const more = new Set(want);
        for (const p of want) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const cx = (p % w) + dx, cy = Math.floor(p / w) + dy;
          if (cx >= 0 && cy >= 0 && cx < w && cy < h && px[(cy * w + cx) * 4 + 3] < 128) more.add(cy * w + cx);
        }
        want = more;
      }
      const mine: number[] = [];
      got.mask.forEach((v, i) => { if (v) mine.push((got.y + Math.floor(i / got.w)) * w + got.x + (i % got.w)); });
      expect(mine.sort((a, b) => a - b)).toEqual([...want].sort((a, b) => a - b));
    }
  });
});
