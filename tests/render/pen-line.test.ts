import { describe, expect, test } from 'vitest';
import { PenLine, type PenPoint } from '../../src/render/pen-line';

const line = (points: PenPoint[], strong = false) => { const l = new PenLine(0.1, strong); for (const p of points) l.add(...p); return l; };
const at = (l: PenLine, i: number) => l.at.slice(i * 4, i * 4 + 4);
const zigzag: PenPoint[] = [[0, 0, 5, 1], [40, 0, 6, 1], [60, 50, 8, 1], [120, 40, 6, 1], [130, 90, 5, 1]];

describe('PenLine (the points a painted line goes through)', () => {
  test('one point is a dot, two are a straight piece', () => {
    expect(line([[3, 4, 5, 1]]).end().at).toEqual([3, 4, 5, 1]);
    expect(line([[3, 4, 5, 1], [9, 4, 2, 1]]).end().at).toEqual([3, 4, 5, 1, 9, 4, 2, 1]);
  });

  test('more points make a curve through the middles between them, to the last one', () => {
    const l = line(zigzag).end(), n = l.count;
    expect(at(l, 0)).toEqual([0, 0, 5, 1]);
    expect(at(l, n - 1)).toEqual([130, 90, 5, 1]);
    const middle = l.at.findIndex((_, i) => i % 4 === 0 && l.at[i] === 50 && l.at[i + 1] === 25);
    expect(middle).toBeGreaterThan(0);
    expect(l.at[middle + 2]).toBe(7); // as wide as halfway between the two
    for (let i = 1; i < n; i++) expect(Math.hypot(l.at[i * 4] - l.at[i * 4 - 4], l.at[i * 4 + 1] - l.at[i * 4 - 3])).toBeLessThan(50);
  });

  test('its width goes smoothly from one point to the next', () => {
    const l = line(zigzag).end();
    for (let i = 1; i < l.count; i++) expect(Math.abs(at(l, i)[2] - at(l, i - 1)[2])).toBeLessThan(1.01);
  });

  test('painted as it grows, it is the line it will be: only its end is still to change', () => {
    const l = line(zigzag.slice(0, 4)), before = l.at.slice();
    l.add(...zigzag[4]);
    expect(l.at.slice(0, before.length)).toEqual(before);
    expect(l.copy().end().at).toEqual(line(zigzag).end().at);
  });

  test('tells which of its points are new', () => {
    const l = line(zigzag.slice(0, 3));
    expect(l.since()).toBe(0);
    const n = l.count;
    l.add(...zigzag[3]);
    expect(l.since()).toBeGreaterThanOrEqual(n - 1);
    expect(l.count).toBeGreaterThan(n);
  });

  test('with a strength that follows the pen, a pen that rests is one point', () => {
    const l = line([[0, 0, 5, 0.3], [0.1, 0, 5, 0.9], [0.1, 0.1, 5, 0.9], [40, 0, 5, 0.9], [80, 0, 5, 0.9]], true).end();
    expect(l.at.filter((_, i) => i % 4 === 0 && Math.hypot(l.at[i], l.at[i + 1]) < 0.5)).toHaveLength(1);
    expect(at(l, 0)[3]).toBeGreaterThan(0.8);
  });

  test('a pen that lifts in place keeps its end: a smaller point inside the last one changes nothing', () => {
    const points: PenPoint[] = [[0, 0, 4, 1], [30, 0, 4, 1], [30.1, 0, 2, 1], [30.2, 0, 0.5, 1]];
    for (const strong of [false, true]) expect(line(points, strong).end().at).toEqual([0, 0, 4, 1, 30, 0, 4, 1]);
  });

  test('a pen that presses harder in place makes one bigger point, also at the start', () => {
    const points: PenPoint[] = [[0, 0, 1, 0.2], [0.1, 0, 3, 0.6], [0.2, 0, 5, 0.9], [40, 0, 5, 0.9]];
    for (const strong of [false, true]) expect(line(points, strong).end().at).toEqual([0.2, 0, 5, 0.9, 40, 0, 5, strong ? expect.closeTo(0.9, 6) : 0.9]);
  });

  test('a dot that grows says so', () => {
    const l = line([[0, 0, 2, 1]]);
    expect(l.since()).toBe(0);
    l.add(0, 0, 4, 1);
    expect(l.since()).toBe(0);
    expect(l.at).toEqual([0, 0, 4, 1]);
  });
});
