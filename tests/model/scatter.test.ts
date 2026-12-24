import { describe, expect, test } from 'vitest';
import { bitAt, scatterAlong, scatterInside, strung, type Bit } from '../../src/model/scatter';

const line = (n: number): number[] => Array.from({ length: n }, (_, i) => [i * 10, 50 + Math.sin(i / 3) * 20]).flat();
const spot = (b: Bit) => `${b.x.toFixed(3)},${b.y.toFixed(3)}`;

describe('loose pieces', () => {
  test('a longer stroke keeps every piece it had, in the same order', () => {
    const short = scatterAlong(line(20), 30, 12, 7).map(spot), long = scatterAlong(line(40), 30, 12, 7).map(spot);
    expect(long.length).toBeGreaterThan(short.length);
    // its end is where pieces may still be decided
    const settled = short.filter((s) => +s.split(',')[0] < 150);
    expect(long.filter((s) => settled.includes(s))).toEqual(settled);
  });
  test('they stay about as wide as the brush', () => {
    for (const b of scatterAlong([100, 100, 300, 100], 20, 9, 3)) expect(Math.abs(b.y - 100)).toBeLessThan(20 * 1.15 + 0.001);
  });
  test('a tap leaves at least one', () => {
    for (let seed = 0; seed < 30; seed++) expect(scatterAlong([50, 50], 6, 40, seed).length).toBeGreaterThan(0);
  });
  test('light pressure makes a thinner trail', () => {
    const pts = [0, 0, 400, 0];
    expect(scatterAlong(pts, 40, 10, 3, undefined, [0.35, 0.35]).length).toBeLessThan(scatterAlong(pts, 40, 10, 3).length * 0.6);
  });
  test('inside a loop: every piece is in it, and they fill it', () => {
    const got = scatterInside([0, 0, 200, 0, 200, 100, 0, 100], 10, 4);
    expect(got.every((b) => b.x >= 0 && b.x <= 200 && b.y >= 0 && b.y <= 100)).toBe(true);
    expect(got.length).toBeGreaterThan(170);
  });
  test('laid again: the same number of pieces, nudged a little or thrown anew', () => {
    const at = (lay?: readonly [number, number]) => scatterAlong(line(30), 30, 12, 7, lay);
    const first = at(), nudged = at([1, 0.3]), thrown = at([1, 1]);
    expect(nudged.length).toBe(first.length);
    expect(thrown.length).toBe(first.length);
    expect(at([0, 1])).toEqual(first);
    const moved = (a: Bit[]) => a.reduce((s, b, i) => s + Math.hypot(b.x - first[i].x, b.y - first[i].y), 0) / a.length;
    expect(moved(nudged)).toBeGreaterThan(0.3);
    expect(moved(thrown)).toBeGreaterThan(moved(nudged) * 1.8);
    expect(nudged.every((b, i) => b.kind === first[i].kind && b.tone === first[i].tone)).toBe(true);
    expect(thrown.some((b, i) => b.tone !== first[i].tone)).toBe(true);
  });
  test('the same cell always has the same piece', () => {
    expect(bitAt(3, -2, 10, 5)).toEqual(bitAt(3, -2, 10, 5));
    expect(bitAt(3, -2, 10, 5)).not.toEqual(bitAt(3, -2, 10, 6));
  });
  test('beads on a string are evenly spaced', () => {
    const b = strung([0, 0, 100, 0], 10, 1);
    expect(b.map((x) => Math.round(x.x))).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(strung([5, 6], 10, 1)).toHaveLength(1);
    // around a loop the last one stops short of the first
    const ring = strung([0, 0, 100, 0, 100, 100, 0, 100], 10, 1, undefined, true);
    expect(ring).toHaveLength(40);
  });
  test('broken numbers give nothing rather than hanging', () => {
    expect(scatterAlong([], 10, 5, 1)).toEqual([]);
    expect(scatterInside([0, 0, 1, 1], 5, 1)).toEqual([]);
    expect(scatterAlong([0, 0, 10, 10], 10, 0, 1)).toEqual([]);
    expect(strung([0, 0, 5, 5], 0, 1)).toEqual([]);
  });
});

describe('part of a long stroke', () => {
  test('gives the same pieces in a box as the whole stroke has there', () => {
    const pts: number[] = [];
    for (let i = 0; i < 200; i++) pts.push(i * 4, 100 + 60 * Math.sin(i / 9));
    const box = [310, 60, 420, 190], all = scatterAlong(pts, 30, 11, 5, [1, 0.5]);
    const inBox = all.filter((b) => b.x >= box[0] && b.x <= box[2] && b.y >= box[1] && b.y <= box[3]);
    expect(inBox.length).toBeGreaterThan(10);
    expect(scatterAlong(pts, 30, 11, 5, [1, 0.5], undefined, box)).toEqual(inBox);
  });
});
