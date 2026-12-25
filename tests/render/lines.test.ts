import { describe, expect, test } from 'vitest';
import type { MergeOp } from '../../src/model/merge';
import type { RunOp } from '../../src/model/runs';
import { IDENTITY, type BoilSetting, type EraseItem, type FillItem, type Mat2D, type ShapeItem, type StrokeItem } from '../../src/model/types';
import { chainOf, evenScale, planInk, POINT_BYTES, type Batch, type Chain, type PointList } from '../../src/render/lines';

const boil: BoilSetting = { type: 'none', strength: 0 };
const stroke = (points: number[], more: Partial<StrokeItem> = {}): StrokeItem =>
  ({ id: 's', transform: IDENTITY, kind: 'stroke', brush: 'pen', color: '#204060', size: 10, opacity: 1, points, boil, seed: 3, ...more });
const erase = (points: number[], more: Partial<EraseItem> = {}): EraseItem => ({ id: 'e', transform: IDENTITY, kind: 'erase', size: 8, points, ...more });
const shape = (s: ShapeItem['shape'], more: Partial<ShapeItem> = {}): ShapeItem =>
  ({ id: 'h', transform: IDENTITY, kind: 'shape', shape: s, brush: 'pen', color: '#000', size: 4, opacity: 1, a: [10, 20], b: [110, 80], boil, seed: 1, ...more });
const pt = (c: Chain, i: number) => c.pts.slice(i * 3, i * 3 + 3);
const count = (c: Chain) => c.pts.length / 3;

/** How far (x, y) is from the chain's middle line. */
function away(c: Chain, x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < count(c); i++) {
    const [x0, y0] = pt(c, i - 1), [x1, y1] = pt(c, i), dx = x1 - x0, dy = y1 - y0;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - x0 - dx * t, y - y0 - dy * t));
  }
  return best;
}

describe('evenScale (whether a brush stays round)', () => {
  test('moved, turned, scaled and mirrored brushes do', () => {
    expect(evenScale(IDENTITY)).toBe(1);
    expect(evenScale([0, 2, -2, 0, 5, 6])).toBeCloseTo(2, 9);
    expect(evenScale([-3, 0, 0, 3, 0, 0])).toBeCloseTo(3, 9);
  });
  test('stretched and slanted ones do not', () => {
    expect(evenScale([2, 0, 0, 1, 0, 0])).toBe(0);
    expect(evenScale([1, 0, 0.5, 1, 0, 0])).toBe(0);
    expect(evenScale([0, 0, 0, 0, 0, 0])).toBe(0);
  });
});

describe('chainOf (a stroke as round-ended pieces)', () => {
  test('a dot is one point, never thinner than a pixel', () => {
    expect(chainOf(stroke([7, 9]))).toEqual({ pts: [7, 9, 5], a: null });
    expect(chainOf(stroke([7, 9], { size: 0.2 }))!.pts).toEqual([7, 9, 0.5]);
  });
  test('two points make a straight piece as wide as the brush', () => {
    expect(chainOf(stroke([0, 0, 30, 40]))).toEqual({ pts: [0, 0, 5, 30, 40, 5], a: null });
  });
  test('more points make the curve the canvas draws: through the middles, to the last point', () => {
    const p = [0, 0, 40, 0, 60, 50, 120, 40, 130, 90];
    const c = chainOf(stroke(p))!;
    expect(pt(c, 0)).toEqual([0, 0, 5]);
    expect(pt(c, count(c) - 1)).toEqual([130, 90, 5]);
    let x0 = p[0], y0 = p[1];
    for (let i = 1; i < 4; i++) {
      const mx = (p[i * 2] + p[i * 2 + 2]) / 2, my = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
      for (let t = 0; t <= 1; t += 1 / 64) {
        const u = 1 - t;
        expect(away(c, u * u * x0 + 2 * u * t * p[i * 2] + t * t * mx, u * u * y0 + 2 * u * t * p[i * 2 + 1] + t * t * my)).toBeLessThan(0.1);
      }
      x0 = mx; y0 = my;
    }
    expect(count(c)).toBeLessThan(40);
  });
  test('points close together need no extra ones', () => {
    const p: number[] = [];
    for (let i = 0; i < 50; i++) p.push(i * 3, Math.sin(i / 6) * 20);
    expect(count(chainOf(stroke(p))!)).toBeLessThanOrEqual(60);
  });
  test('a big scale keeps the curve just as smooth', () => {
    const p = [0, 0, 4, 0, 6, 5, 12, 4];
    expect(count(chainOf(stroke(p, { transform: [20, 0, 0, 20, 0, 0] }))!)).toBeGreaterThan(count(chainOf(stroke(p))!));
  });
  test('with pressure: the same curve, as wide as the pressure on the way', () => {
    const p = [0, 0, 10, 0, 20, 5], c = chainOf(stroke(p, { w: [0.5, 1, 0.01] }))!, plain = chainOf(stroke(p))!;
    expect(c.a).toBeNull();
    expect(count(c)).toBe(count(plain));
    for (let i = 0; i < count(c); i++) expect(pt(c, i).slice(0, 2)).toEqual(pt(plain, i).slice(0, 2));
    expect(pt(c, 0)[2]).toBe(2.5);
    expect(pt(c, count(c) - 1)[2]).toBe(0.25);
    expect(Math.max(...Array.from({ length: count(c) }, (_, i) => pt(c, i)[2]))).toBeGreaterThan(3.7);
  });
  test('pressure that is missing, broken or too big counts as full', () => {
    const c = chainOf(stroke([0, 0, 10, 0, 20, 5, 30, 5], { w: [0, 2, NaN] }))!;
    for (let i = 0; i < count(c); i++) expect(pt(c, i)[2]).toBe(5);
  });
  test('pressure opacity gives each point a strength, which goes along smoothly', () => {
    const c = chainOf(stroke([0, 0, 40, 0, 80, 5, 160, 5], { a: [0.2, 0.4] }))!;
    expect(c.a).toHaveLength(count(c));
    expect(c.a![0]).toBeCloseTo(0.2, 9);
    expect(c.a![c.a!.length - 1]).toBeCloseTo(1, 2);
    for (let i = 1; i < c.a!.length; i++) expect(c.a![i]).toBeGreaterThanOrEqual(c.a![i - 1]);
  });
  test('pressure opacity: a pen that rests or lifts in place is one point', () => {
    const c = chainOf(stroke([0, 0, 0.1, 0, 30, 0, 30.1, 0], { w: [0.3, 0.8, 0.8, 0.1], a: [0.3, 0.8, 0.8, 0.1] }))!;
    const ends = [pt(c, 0), pt(c, count(c) - 1)], inside = (q: number[], e: number[]) => Math.hypot(q[0] - e[0], q[1] - e[1]) + q[2] <= e[2];
    for (const e of ends) expect(Array.from({ length: count(c) }, (_, i) => pt(c, i)).filter((q) => inside(q, e))).toEqual([e]); // no disc inside a disc
    expect(ends[0][0] - ends[0][2]).toBeCloseTo(-3.9, 6); // it reaches as far as the pen did
    expect(ends[1][0] + ends[1][2]).toBeCloseTo(34, 6);
    expect(c.a![c.a!.length - 1]).toBeCloseTo(0.8, 2);
  });
  test('moves, turns and scales with its stroke', () => {
    const t: Mat2D = [0, 2, -2, 0, 100, 50];
    expect(chainOf(stroke([0, 0, 10, 0], { transform: t }))!.pts).toEqual([100, 50, 10, 100, 70, 10]);
    expect(chainOf(stroke([0, 0, 10, 0], { transform: t, w: [0.5, 1] }))!.pts).toEqual([100, 50, 5, 100, 70, 10]);
  });
  test('shapes: a box has straight sides, a circle does not', () => {
    const box = chainOf(shape('rect'))!;
    expect(box.pts).toEqual([10, 20, 2, 110, 20, 2, 110, 80, 2, 10, 80, 2, 10, 20, 2]);
    expect(chainOf(shape('line'))!.pts).toEqual([10, 20, 2, 110, 80, 2]);
    const round = chainOf(shape('ellipse'))!;
    for (let i = 0; i < 40; i++) {
      const t = (i / 40) * Math.PI * 2;
      expect(away(round, 60 + Math.cos(t) * 50, 50 + Math.sin(t) * 30)).toBeLessThan(0.5);
    }
  });
  test('erasers, pencils and markers are lines too', () => {
    expect(chainOf(erase([0, 0, 10, 0]))!.pts).toEqual([0, 0, 4, 10, 0, 4]);
    expect(chainOf(stroke([0, 0, 10, 0], { brush: 'pencil' }))).not.toBeNull();
    expect(chainOf(stroke([0, 0, 10, 0], { brush: 'marker' }))).not.toBeNull();
  });
  test('what is not a plain line is left to the canvas', () => {
    expect(chainOf(stroke([0, 0, 10, 0], { brush: 'watercolor' }))).toBeNull();
    expect(chainOf(stroke([0, 0, 10, 0], { brush: 'crayon' }))).toBeNull();
    expect(chainOf(erase([0, 0, 10, 0], { tape: 5 }))).toBeNull();
    expect(chainOf(stroke([0, 0, 10, 0], { transform: [2, 0, 0, 1, 0, 0] }))).toBeNull();
  });
  test('no points, no chain', () => expect(chainOf(stroke([]))!.pts).toEqual([]));
});

/** The packed points of a list, read back. */
function points(l: PointList): { x: number; y: number; r: number; color: number[]; region: number[] }[] {
  const v = new DataView(l.bytes().buffer, l.bytes().byteOffset), out = [];
  for (let i = 0; i < l.count; i++) {
    const o = i * POINT_BYTES;
    out.push({
      x: v.getFloat32(o, true), y: v.getFloat32(o + 4, true), r: v.getFloat32(o + 8, true),
      color: [0, 1, 2, 3].map((k) => v.getUint8(o + 12 + k)), region: [0, 1, 2, 3].map((k) => v.getUint16(o + 16 + k * 2, true)),
    });
  }
  return out;
}
const kinds = (b: Batch) => b.steps.map((s) => (s.kind === 'lines' ? (s.cut ? 'cut' : 'lines') : s.kind));
const far = Array.from({ length: 30 }, (_, i) => i).flatMap((i) => [20 + i * 5, 100 + Math.sin(i) * 30]);

describe('planInk (in what order a run is painted)', () => {
  test('solid pen lines go straight on, all in one step', () => {
    const [b, more] = planInk([stroke([0, 0, 50, 50]), stroke([20, 80, 60, 20], { color: '#ff8000' })], 200, 300);
    expect(more).toBeUndefined();
    expect(kinds(b)).toEqual(['lines']);
    const got = points(b.direct);
    const drawn = got.filter((p) => p.r > 0);
    expect(drawn.map((p) => [p.x, p.y])).toEqual([[0, 0], [50, 50], [20, 80], [60, 20]]);
    expect(drawn[0].color).toEqual([0x20, 0x40, 0x60, 255]);
    expect(drawn[3].color).toEqual([255, 128, 0, 255]);
    expect(got.slice(got.indexOf(drawn[1]) + 1, got.indexOf(drawn[2])).some((p) => p.r < 0)).toBe(true); // the two lines are not joined up
  });
  test('see-through lines and pencils go on the sheet first, then down in order', () => {
    const [b] = planInk([stroke(far), stroke(far, { brush: 'marker', opacity: 0.6 }), stroke(far, { brush: 'pencil' }), erase(far), stroke(far)], 200, 300);
    expect(kinds(b)).toEqual(['lines', 'lays', 'cut', 'lines']);
    expect(b.lays.count).toBe(2);
  });
  test('a marker at full opacity goes straight on', () => {
    expect(kinds(planInk([stroke(far, { brush: 'marker' })], 200, 300)[0])).toEqual(['lines']);
  });
  test('brushes the chip does not know are painted by the canvas, neighbours together', () => {
    const wet = stroke(far, { brush: 'watercolor' }), fill: FillItem = { id: 'f', transform: IDENTITY, kind: 'fill', color: '#000', opacity: 1, mask: 'm', x: 0, y: 0, w: 9, h: 9, boil };
    const merged: MergeOp = { kind: 'merge', id: 'm', boil, transform: IDENTITY, members: [stroke(far)], cuts: [[]] } as unknown as MergeOp;
    const ops: RunOp[] = [stroke(far), wet, fill, merged, stroke(far), wet];
    const [b] = planInk(ops, 200, 300);
    expect(kinds(b)).toEqual(['lines', 'ops', 'lines', 'ops']);
    expect(b.steps.flatMap((s) => (s.kind === 'ops' ? [s.ops] : []))).toEqual([[wet, fill, merged], [wet]]);
  });
  test('erasers it does not know cut on their own, not with the ink around them', () => {
    const wet = stroke(far, { brush: 'watercolor' }), peel = erase(far, { tape: 4 }), wide = erase(far, { transform: [2, 0, 0, 1, 0, 0] });
    const [b] = planInk([wet, peel, wide, wet], 200, 300);
    expect(b.steps).toEqual([{ kind: 'ops', ops: [wet], cut: false }, { kind: 'ops', ops: [peel, wide], cut: true }, { kind: 'ops', ops: [wet], cut: false }]);
  });
  test('lines that are all off the canvas are left out', () => {
    expect(planInk([stroke([-50, -50, -30, -40]), stroke([-50, 20, -30, 30], { opacity: 0.5 })], 200, 300)).toEqual([]);
  });
  test('sheet places in one channel never overlap, and stay on the sheet', () => {
    const W = 400, H = 500;
    const many = Array.from({ length: 40 }, (_, i) => stroke([(i * 37) % 380, (i * 71) % 480, (i * 53 + 90) % 390, (i * 97 + 60) % 490], { opacity: 0.5, ...(i % 3 ? {} : { a: [0.5, 0.8] }) }));
    const batches = planInk(many, W, H);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.reduce((n, b) => n + b.lays.count, 0)).toBe(40);
    for (const b of batches) {
      const taken = new Map<string, number[]>();
      const lists: [PointList, number | null][] = [[b.full, null], ...b.vary.map((l, i) => [l, i] as [PointList, number])];
      for (const [list, ch] of lists) for (const p of points(list)) {
        if (p.r < 0) continue;
        const at = ch ?? p.color.findIndex((v) => v > 0);
        taken.set(`${at}:${p.region}`, p.region);
      }
      const places = [...taken].map(([k, r]) => [k.split(':')[0], r] as const);
      for (const [i, [ch, r]] of places.entries()) {
        expect(r[0] >= 0 && r[1] >= 0 && r[2] <= W && r[3] <= H).toBe(true);
        for (const [c2, q] of places.slice(i + 1)) if (c2 === ch) expect(r[2] <= q[0] || q[2] <= r[0] || r[3] <= q[1] || q[3] <= r[1]).toBe(true);
      }
    }
  });
  test('a line that leaves the canvas keeps to its place on the sheet', () => {
    const [b] = planInk([stroke([-500, 40, 900, 60], { opacity: 0.5 })], 200, 300);
    const p = points(b.full).find((q) => q.r > 0)!;
    expect(p.region[2] - p.region[0]).toBe(200);
    expect(p.region[3] - p.region[1]).toBeLessThan(40);
  });
});
