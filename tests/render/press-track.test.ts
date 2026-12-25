import { describe, expect, test } from 'vitest';
import { PressTrack } from '../../src/render/press-track';

/** Points as they are kept: x, y, radius and strength of each. */
function track(...points: [x: number, y: number, r: number, a: number][]): number[][] {
  const t = new PressTrack();
  for (const p of points) t.add(...p);
  return Array.from({ length: t.count }, (_, i) => t.at.slice(i * 4, i * 4 + 4));
}

describe('PressTrack (the points of a line whose strength follows the pen)', () => {
  test('the first point is kept as it is', () => expect(track([3, 4, 5, 0.6])).toEqual([[3, 4, 5, 0.6]]));

  test('points apart from each other are kept where they are, as wide as they are', () => {
    const t = track([0, 0, 5, 0.6], [4, 0, 4.5, 0.6], [8, 1, 4, 0.6]);
    expect(t.map((p) => p.slice(0, 3))).toEqual([[0, 0, 5], [4, 0, 4.5], [8, 1, 4]]);
    for (const p of t) expect(p[3]).toBeCloseTo(0.6, 9);
  });

  test('a pen that rests while it is pressed makes one dot, as wide and strong as it got', () => {
    const t = track([10, 10, 2, 0.2], [10, 10.1, 4, 0.5], [10.1, 10, 6, 0.8]);
    expect(t).toHaveLength(1);
    expect(t[0][2]).toBe(6);
    expect(t[0][3]).toBe(0.8);
  });

  test('a pen that lifts in place takes nothing away', () => {
    const t = track([0, 0, 8, 0.9], [20, 0, 8, 0.9], [20.2, 0, 5, 0.5], [20.3, 0, 2, 0.1]);
    expect(t).toHaveLength(2);
    expect(t[1][2]).toBe(8);
    expect(t[1][3]).toBeCloseTo(0.9, 2);
  });

  test('a slow stroke that gets wider still goes along with the pen', () => {
    const points = Array.from({ length: 200 }, (_, i): [number, number, number, number] => [i * 0.3, 0, 6 + i * 0.01, 0.5]), t = track(...points);
    expect(t.length).toBeGreaterThan(20);
    expect(t[t.length - 1][0]).toBeGreaterThan(58);
  });

  test('the strength changes no faster than about half the line is wide', () => {
    const t = track(...Array.from({ length: 60 }, (_, i): [number, number, number, number] => [i * 2, 0, 10, i < 30 ? 0.9 : 0.3]));
    for (let i = 1; i < t.length; i++) expect(Math.abs(t[i][3] - t[i - 1][3])).toBeLessThan(0.25);
    expect(t[t.length - 1][3]).toBeCloseTo(0.3, 2);
  });

  test('on a thin line it follows right away', () => {
    const t = track([0, 0, 1, 0.9], [6, 0, 1, 0.3]);
    expect(t[1][3]).toBeCloseTo(0.3, 2);
  });

  test('is the same however big it is drawn', () => {
    const points = Array.from({ length: 50 }, (_, i): [number, number, number, number] => [i * 1.3, Math.sin(i / 5) * 9, 3 + Math.sin(i / 4) * 2, 0.5 + 0.4 * Math.sin(i / 3)]);
    const small = track(...points), big = track(...points.map(([x, y, r, a]): [number, number, number, number] => [x * 4, y * 4, r * 4, a]));
    expect(big).toHaveLength(small.length);
    small.forEach((p, i) => { expect(big[i][0]).toBeCloseTo(p[0] * 4, 6); expect(big[i][2]).toBeCloseTo(p[2] * 4, 6); expect(big[i][3]).toBeCloseTo(p[3], 6); });
  });

  test('tells what is new, so that a line can be painted as it grows', () => {
    const t = new PressTrack();
    t.add(0, 0, 4, 0.5);
    t.add(10, 0, 4, 0.5);
    expect(t.since()).toBe(0);
    expect(t.since()).toBe(2); // nothing
    t.add(20, 0, 4, 0.5);
    expect(t.since()).toBe(1); // (the point it goes on from may have changed too)
    t.add(20.1, 0, 5, 0.8);
    expect(t.since()).toBeLessThanOrEqual(2);
    expect(t.count).toBe(3);
  });

  test('a copy goes on by itself', () => {
    const t = new PressTrack();
    t.add(0, 0, 4, 0.5);
    const more = t.copy();
    more.add(10, 0, 4, 0.5);
    expect([t.count, more.count]).toEqual([1, 2]);
    expect(more.since()).toBe(0);
  });
});
