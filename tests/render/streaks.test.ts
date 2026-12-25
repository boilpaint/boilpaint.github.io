import { describe, expect, test } from 'vitest';
import { Streaks } from '../../src/render/streaks';
import { mulberry32 } from '../../src/model/rng';
import { ringBand, frill } from '../../src/render/stain';

describe('Streaks (where a brush full of paint runs dry)', () => {
  const size = 24, points = Array.from({ length: 80 }, (_, i) => [i * 9, 0]);
  const along = (seed: number, pts = points) => { const s = new Streaks(size, seed); for (const [x, y] of pts) s.to(x, y); return s; };

  test('are the same however the line comes in', () => {
    const bits = new Streaks(size, 9), curve = points.map(([x], i) => [x, Math.sin(i / 5) * 40]);
    let seen = 0;
    for (const [i, [x, y]] of curve.entries()) { bits.to(x, y); if (i % 3 === 0) seen = bits.marks.length; }
    expect(seen).toBeGreaterThan(10);
    expect(bits.marks).toEqual(along(9, curve).marks);
  });

  test('bare paper shows near the edges, never in the middle', () => {
    for (let seed = 1; seed < 12; seed++) {
      const bare = along(seed).marks.filter((m) => m.kind === 'bare');
      expect(bare.length).toBeGreaterThan(10);
      for (const m of bare) for (let i = 1; i < m.at.length; i += 2) expect(Math.abs(m.at[i])).toBeGreaterThan(size * 0.2);
    }
  });

  test('a streak starts and ends in a point, and goes on without a break', () => {
    for (const kind of ['bare', 'dark', 'light'] as const) {
      const lanes = new Map<number, number[][]>();
      for (const m of along(3).marks) if (m.kind === kind) lanes.set(m.lane, [...(lanes.get(m.lane) ?? []), m.at]);
      let ends = 0;
      for (const l of lanes.values()) for (let i = 0; i < l.length; i++) {
        const [, a0, , b0] = l[i], wide = Math.abs(a0 - b0), before = l[i - 1], goesOn = before && Math.abs(before[4] - l[i][0]) < 1e-6;
        if (goesOn) { expect(l[i][1]).toBeCloseTo(before[7], 6); expect(l[i][3]).toBeCloseTo(before[5], 6); continue; }
        ends++;
        expect(wide).toBeLessThan(1e-6);
      }
      expect(ends).toBeGreaterThan(1);
    }
  });

  test('one that isn\'t over yet runs on through the round end of the line', () => {
    let open = 0;
    for (let seed = 1; seed < 12; seed++) {
      const s = along(seed), n = s.marks.length, end = s.end();
      expect(s.marks.length).toBe(n);
      open += end.length;
      for (const e of end) {
        const last = s.marks.filter((m) => m.lane === e.lane).at(-1)!;
        expect(e.kind).toBe(last.kind);
        expect(e.at.slice(0, 4)).toEqual([last.at[6], last.at[7], last.at[4], last.at[5]]);
        expect(Math.min(e.at[4], e.at[6])).toBeGreaterThan(points.at(-1)![0] + size / 2 - 0.01);
      }
    }
    expect(open).toBeGreaterThan(20);
  });

  test('a dot has none', () => {
    const s = new Streaks(size, 5);
    s.to(3, 4); s.to(3, 4);
    expect(s.marks).toEqual([]);
    expect(s.end()).toEqual([]);
  });
});

describe('ringBand (the rim of a coffee stain)', () => {
  const radius = (p: number[], i: number) => Math.hypot(p[i * 2] - 50, p[i * 2 + 1] - 60);

  test('a whole ring is one shape with a hole, as wide as asked', () => {
    const [outer, inner] = ringBand(50, 60, 0, Math.PI * 2, () => 104, () => 96);
    for (let i = 0; i < outer.length / 2; i++) expect(radius(outer, i)).toBeCloseTo(104, 6);
    for (let i = 0; i < inner.length / 2; i++) expect(radius(inner, i)).toBeCloseTo(96, 6);
    for (const p of [outer, inner]) { expect(p.at(-2)).toBeCloseTo(p[0], 6); expect(p.at(-1)).toBeCloseTo(p[1], 6); }
  });

  test('a part of a ring runs out to nothing at both ends', () => {
    const [outer, inner] = ringBand(50, 60, 1, 3, () => 104, () => 96), n = outer.length / 2;
    expect(radius(outer, 0) - radius(inner, 0)).toBeCloseTo(0, 6);
    expect(radius(outer, n - 1) - radius(inner, n - 1)).toBeCloseTo(0, 6);
    expect(radius(outer, n >> 1) - radius(inner, n >> 1)).toBeCloseTo(8, 1);
  });
});

describe('frill (the edge of a patch where water crept back)', () => {
  const at = (seed: number) => frill(50, 60, 100, mulberry32(seed));

  test('goes around once and ends where it starts, never far from as wide as asked', () => {
    for (let seed = 1; seed < 20; seed++) {
      const p = at(seed), n = p.length / 2;
      expect(Math.hypot(p[0] - p[n * 2 - 2], p[1] - p[n * 2 - 1])).toBeLessThan(8);
      for (let i = 0; i < n; i++) { const r = Math.hypot(p[i * 2] - 50, p[i * 2 + 1] - 60); expect(r).toBeGreaterThan(65); expect(r).toBeLessThan(135); }
    }
  });

  test('has round lobes with sharp notches in between, like a cauliflower', () => {
    const p = at(4), n = p.length / 2, r = Array.from({ length: n }, (_, i) => Math.hypot(p[i * 2] - 50, p[i * 2 + 1] - 60));
    const bend = r.map((v, i) => r[(i + 1) % n] + r[(i + n - 1) % n] - 2 * v);
    const notches = bend.filter((b) => b > 2).length, peaks = bend.filter((b) => b < -2).length;
    expect(notches).toBeGreaterThan(7);
    expect(peaks).toBeLessThan(notches / 2);
  });
});
