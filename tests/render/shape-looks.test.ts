import { describe, expect, test } from 'vitest';
import { Gouges } from '../../src/render/gouges';
import { TOOTH, tooth, waxParts } from '../../src/render/tooth';

describe('tooth (how high the paper is under a crayon)', () => {
  const h = tooth(), at = (x: number, y: number) => h[((y + TOOTH) % TOOTH) * TOOTH + ((x + TOOTH) % TOOTH)];

  test('every height is there as often', () => {
    const parts = new Array(10).fill(0);
    for (const v of h) { expect(v >= 0 && v <= 1).toBe(true); parts[Math.min(9, Math.floor(v * 10))]++; }
    for (const n of parts) expect(n / h.length).toBeCloseTo(0.1, 1);
  });

  test('goes on over its edges, so that it can be laid next to itself', () => {
    let inside = 0, over = 0;
    for (let i = 0; i < TOOTH; i++) { inside += Math.abs(at(i, 100) - at(i, 101)); over += Math.abs(at(i, TOOTH - 1) - at(i, 0)); }
    expect(over).toBeLessThan(inside * 1.6);
  });
});

describe('waxParts (what wax reaches at a touch, and what only when pressed)', () => {
  test('never more than all of it', () => {
    for (let v = 0; v <= 1; v += 0.01) { const p = waxParts(v); expect(p.reduce((a, b) => a + b)).toBeLessThanOrEqual(1.0001); for (const x of p) expect(x).toBeGreaterThanOrEqual(0); }
  });
  test('the peaks first, and the deepest hollows stay paper', () => {
    expect(waxParts(1)).toEqual([1, 0]);
    expect(waxParts(0)).toEqual([0, 0]);
    const all = Array.from({ length: 200 }, (_, i) => waxParts(i / 199)), share = (k: number) => all.reduce((a, p) => a + p[k], 0) / all.length;
    expect(share(0)).toBeGreaterThan(0.25);
    expect(share(0) + share(1)).toBeGreaterThan(0.8);
    expect(share(0) + share(1)).toBeLessThan(0.95);
  });
});

describe('Gouges (the cuts along a linocut line)', () => {
  const points = Array.from({ length: 40 }, (_, i) => [i * 7, Math.sin(i / 4) * 30]);

  test('are the same however the line comes in', () => {
    const once = new Gouges(24, 77), bits = new Gouges(24, 77);
    for (const [x, y] of points) once.to(x, y);
    let seen = 0;
    for (const [i, [x, y]] of points.entries()) { bits.to(x, y); if (i % 3 === 0) seen = bits.marks.length; }
    expect(seen).toBeGreaterThan(10);
    expect(bits.marks).toEqual(once.marks);
  });

  test('stay near the line, and each knows where it is', () => {
    const g = new Gouges(24, 5);
    for (const [x, y] of points) g.to(x, y);
    for (const m of g.marks) {
      expect(m.box[0]).toBeGreaterThan(-24);
      expect(m.box[2]).toBeLessThan(39 * 7 + 24);
      for (let i = 0; i < m.at.length; i += 2) { expect(m.at[i]).toBeGreaterThanOrEqual(m.box[0]); expect(m.at[i]).toBeLessThanOrEqual(m.box[2]); expect(m.at[i + 1]).toBeGreaterThanOrEqual(m.box[1]); expect(m.at[i + 1]).toBeLessThanOrEqual(m.box[3]); }
    }
  });

  test('a dot has none', () => {
    const g = new Gouges(24, 5);
    g.to(3, 4);
    g.to(3, 4);
    expect(g.marks).toEqual([]);
  });
});
