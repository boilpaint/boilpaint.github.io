import { describe, expect, test } from 'vitest';
import { layAt, layCount, relay } from '../../src/model/lays';
import { defaultLook } from '../../src/model/looks';
import { splitRuns, type LookOp } from '../../src/model/runs';
import { bakeCap } from '../../src/render/bake';
import { IDENTITY, type BoilSetting, type EraseItem, type Item, type LookEdge, type LookKind, type StrokeItem } from '../../src/model/types';

const NONE: BoilSetting = { type: 'none', strength: 0 };
const BOIL: BoilSetting = { type: 'boil', strength: 60 };
const s = (id: string, brush: StrokeItem['brush'], more: Partial<StrokeItem> = {}): StrokeItem => ({
  id, kind: 'stroke', brush, color: '#ff0000', size: 40, opacity: 1, points: [100, 100, 200, 200], boil: NONE, seed: 7, transform: IDENTITY, ...more,
});
const look = (id: string, kind: Exclude<LookKind, 'plain'>, edge: LookEdge = 'clean', more: Partial<StrokeItem> = {}): StrokeItem => s(id, `look-${kind}`, { look: defaultLook(kind), edge, ...more });
const erase = (id: string): EraseItem => ({ id, kind: 'erase', size: 20, points: [0, 0, 50, 50], transform: IDENTITY });
const mask = (r: ReturnType<typeof splitRuns>[number]) => r.ops[0] as LookOp;

describe('modifier strokes as runs', () => {
  test('neighbours with the same settings make one piece, others don’t', () => {
    const runs = splitRuns([look('a', 'halftone'), look('b', 'halftone'), look('c', 'bw'), look('d', 'halftone')]);
    expect(runs.map((r) => r.look?.kind)).toEqual(['halftone', 'bw', 'halftone']);
    expect(mask(runs[0]).members.map((m) => m.id)).toEqual(['a', 'b']);
    expect(mask(runs[0]).id).toBe('a'); // boils like its first stroke
  });
  test('ordinary strokes between them split the piece', () => {
    const runs = splitRuns([look('a', 'halftone'), s('p', 'pen'), look('b', 'halftone')]);
    expect(runs.map((r) => !!r.look)).toEqual([true, false, true]);
  });
  test('a different size, edge, boil or opacity is its own piece', () => {
    const big = look('b', 'halftone', 'clean', { look: { ...defaultLook('halftone'), size: 40 } });
    expect(splitRuns([look('a', 'halftone'), big])).toHaveLength(2);
    expect(splitRuns([look('a', 'halftone'), look('b', 'halftone', 'soft')])).toHaveLength(2);
    expect(splitRuns([look('a', 'halftone'), look('b', 'halftone', 'clean', { boil: BOIL })])).toHaveLength(2);
    expect(splitRuns([look('a', 'halftone'), look('b', 'halftone', 'clean', { opacity: 0.5 })])).toHaveLength(2);
    expect(splitRuns([look('a', 'halftone'), look('b', 'halftone', 'clean', { size: 90 })])).toHaveLength(1); // the brush's size may differ
  });
  test('white and torn edges, and shadows, get a run right above with the same boil and id', () => {
    for (const edge of ['white', 'torn'] as const) {
      const runs = splitRuns([look('a', 'bw', edge, { boil: BOIL }), look('b', 'bw', edge, { boil: BOIL })]);
      expect(runs).toHaveLength(2);
      expect(mask(runs[1])).toMatchObject({ part: 'rim', id: 'a', edge });
      expect(runs[1].boil).toEqual(BOIL);
      expect(runs[1].look).toBeUndefined();
    }
    expect(splitRuns([look('a', 'bw')])).toHaveLength(1);
    expect(splitRuns([look('a', 'reveal')])).toHaveLength(2); // its shadow
    expect(splitRuns([look('a', 'reveal', 'clean', { look: { ...defaultLook('reveal'), size: 0 } })])).toHaveLength(1);
  });
  test('a cut-out and a zoom are always their own piece', () => {
    expect(splitRuns([look('a', 'zoom'), look('b', 'zoom')])).toHaveLength(2);
    expect(splitRuns([look('a', 'lift'), look('b', 'lift')]).filter((r) => r.look)).toHaveLength(2);
  });
  test('erasers cut the area and its rim, in the order they were made', () => {
    const e1 = erase('e1'), e2 = erase('e2');
    const runs = splitRuns([look('a', 'bw', 'white'), e1, look('b', 'bw', 'white'), s('p', 'pen'), e2]);
    expect(mask(runs[0]).cuts).toEqual([[e1], [e2]]);
    expect(mask(runs[1]).cuts).toEqual([[e1], [e2]]);
    expect(runs[2].ops.map((o) => o.id)).toEqual(['p', 'e2']);
  });
  test('unchanged pieces keep the same ops, so nothing is drawn again', () => {
    const items: Item[] = [look('a', 'bw', 'torn'), look('b', 'bw', 'torn')];
    const one = splitRuns(items), two = splitRuns([...items, s('p', 'pen')]);
    expect(two[0].ops[0]).toBe(one[0].ops[0]);
    expect(two[1].ops[0]).toBe(one[1].ops[0]);
    expect(splitRuns([...items, look('c', 'bw', 'torn')])[0].ops[0]).not.toBe(one[0].ops[0]);
  });
  test('a look this version does not know is left out, and only that', () => {
    const runs = splitRuns([s('p', 'pen'), s('x', 'look-hologram' as StrokeItem['brush']), s('q', 'pen')]);
    expect(runs).toHaveLength(1);
    expect(runs[0].ops.map((o) => o.id)).toEqual(['p', 'q']);
  });
  test('looks and whatever is above them stay live', () => {
    expect(bakeCap(20, -1, 3)).toBe(3);
    expect(bakeCap(20, 5, 3)).toBe(3);
    expect(bakeCap(4, 2, 3)).toBe(2);
    expect(bakeCap(40, 2, -1)).toBe(Infinity); // as before
  });
});

describe('Reshuffle', () => {
  const RE: BoilSetting = { type: 'reshuffle', strength: 100 };
  test('a laying for each boil step, four at most, that never repeat side by side', () => {
    expect([1, 2, 3, 4, 8].map(layCount)).toEqual([1, 2, 3, 4, 4]);
    for (let frames = 2; frames <= 8; frames++) {
      const n = layCount(frames), order = Array.from({ length: frames }, (_, f) => layAt(f, n, frames));
      order.forEach((x, i) => expect(x).not.toBe(order[(i + 1) % frames]));
      expect(order[0]).toBe(0);
    }
    expect(layAt(5, 3, 3)).toBe(2);
    expect(layAt(3, 1, 1)).toBe(0);
  });
  test('strokes with Reshuffle get a still run per laying, the first as drawn', () => {
    const items: Item[] = [s('a', 'pen', { boil: RE }), s('b', 'torn', { boil: RE })];
    const runs = splitRuns(items, 3);
    expect(runs.map((r) => r.lay)).toEqual([{ i: 0, n: 3 }, { i: 1, n: 3 }, { i: 2, n: 3 }]);
    expect(runs.every((r) => r.boil.type === 'none' && r.ops.length === 2)).toBe(true);
    expect(runs[0].ops[0]).toBe(items[0]);
    const moved = runs[1].ops[1] as StrokeItem;
    expect(moved.seed).not.toBe(7);
    expect(moved.transform).not.toEqual(IDENTITY);
    expect(Math.hypot(moved.transform[4], moved.transform[5])).toBeLessThan(30);
    expect(splitRuns(items, 3)[1].ops[1]).toBe(moved); // kept, so its raster is too
    expect(splitRuns(items, 1)).toHaveLength(1);
  });
  test('loose materials stay where they are and only their pieces move', () => {
    const it = s('m', 'sequins', { boil: RE });
    expect(relay(it, 2, 50)).toEqual({ ...it, lay: [2, 0.5] });
    expect(relay(it, 0, 50)).toBe(it);
  });
  test('an eraser reaches every laying', () => {
    const runs = splitRuns([s('a', 'pen', { boil: RE }), erase('e')], 2);
    expect(runs.map((r) => r.ops.length)).toEqual([2, 2]);
  });
  test('a modifier with Reshuffle is simply still', () => {
    expect(splitRuns([look('a', 'bw', 'clean', { boil: RE })], 3)).toMatchObject([{ boil: { type: 'none' } }]);
  });
});
