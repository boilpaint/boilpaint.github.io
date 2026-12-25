import { describe, expect, test } from 'vitest';
import { smallItem } from '../../src/render/small-items';
import type { EraseItem, StrokeItem } from '../../src/model/types';

const K = 0.05; // a 1920 px drawing on a 96 px picture
/** A straight line with a point on every px. */
const line = (n: number, x: Partial<StrokeItem> = {}): StrokeItem => ({
  id: 's', kind: 'stroke', brush: 'pen', color: '#000000', size: 6, opacity: 1, boil: { type: 'none', strength: 0 }, seed: 1, transform: [1, 0, 0, 1, 0, 0],
  points: Array.from({ length: n * 2 }, (_, i) => (i % 2 ? 100 : i / 2)), ...x,
});

describe('smallItem', () => {
  test('is the item at the size of the picture, and the same object each time', () => {
    const it = line(3, { transform: [2, 0, 0, 2, 40, 80] }), small = smallItem(it, K);
    expect(small.transform).toEqual([0.1, 0, 0, 0.1, 2, 4]);
    expect(smallItem(it, K)).toBe(small);
    expect(smallItem(it, K * 2).transform[0]).toBeCloseTo(0.2);
    expect(smallItem(it, K)).toBe(small); // both sizes are kept
  });

  test('a line keeps only the points that can be told apart there, its ends, and the pressure at those', () => {
    const w = Array.from({ length: 401 }, (_, i) => i / 400), it = line(401, { w }), small = smallItem(it, K) as StrokeItem;
    const n = small.points.length / 2;
    expect(n).toBeGreaterThan(15); // 20 px long there
    expect(n).toBeLessThan(40);
    expect(small.points.slice(0, 2)).toEqual([0, 100]);
    expect(small.points.slice(-2)).toEqual([400, 100]);
    expect(small.w).toHaveLength(n);
    small.w!.forEach((v, i) => expect(v).toBeCloseTo(small.points[i * 2] / 400));
    expect(it.points).toHaveLength(802); // the drawing itself is left alone
  });

  test('an enlarged line keeps more of its points', () => {
    const n = (s: number) => (smallItem(line(401, { transform: [s, 0, 0, s, 0, 0] }), K) as StrokeItem).points.length;
    expect(n(4)).toBeGreaterThan(n(1) * 3);
  });

  test('eraser lines are thinned out too; brushes that scatter things along the line are not', () => {
    const erase: EraseItem = { id: 'e', kind: 'erase', size: 20, points: line(401).points, transform: [1, 0, 0, 1, 0, 0] };
    expect((smallItem(erase, K) as EraseItem).points.length).toBeLessThan(80);
    expect((smallItem({ ...erase, tape: 7 }, K) as EraseItem).points).toHaveLength(802); // a peeled tape's outline
    for (const brush of ['sequins', 'crayon', 'torn'] as const) expect((smallItem(line(401, { brush }), K) as StrokeItem).points).toHaveLength(802);
  });

  test('at the full size, or near it, every point stays', () => {
    const it = line(401);
    expect(smallItem(it, 1)).toBe(it);
    expect((smallItem(it, 0.6) as StrokeItem).points).toHaveLength(802);
  });

  test('a dot stays', () => {
    expect((smallItem(line(1), K) as StrokeItem).points).toEqual([0, 100]);
    expect((smallItem(line(2), K) as StrokeItem).points).toEqual([0, 100, 1, 100]);
  });

  test('a cut-out remembers where it was cut from, at that size', () => {
    expect((smallItem(line(3, { brush: 'look-lift' }), K) as StrokeItem).from).toEqual([K, 0, 0, K, 0, 0]);
  });
});
