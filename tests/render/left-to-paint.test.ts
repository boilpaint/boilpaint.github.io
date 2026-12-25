import { describe, expect, test } from 'vitest';
import { leftToPaint, opTokens, runCacheKey } from '../../src/render/raster';
import { isSlow } from '../../src/render/easel';
import { mergeLayout } from '../../src/model/merge';
import { splitRuns, type RunOp } from '../../src/model/runs';
import { IDENTITY, type BoilSetting, type BrushId, type EraseItem, type FillItem, type Item, type StrokeItem } from '../../src/model/types';

const boil: BoilSetting = { type: 'boil', strength: 50 }, still: BoilSetting = { type: 'none', strength: 0 };
const s = (id: string, brush: BrushId = 'pen', b = boil, more: Partial<StrokeItem> = {}): StrokeItem => ({ id, transform: IDENTITY, kind: 'stroke', brush, color: '#000', size: 4, opacity: 1, points: [0, 0, 9, 9], boil: b, seed: 1, ...more });
const none = { get: () => undefined };
const keyed = (items: Item[]) => splitRuns(items, 3).map((run) => ({ run, key: runCacheKey(run, none) }));
/** The pictures a layer has once it shows these items. */
const shows = (items: Item[]) => new Map(keyed(items).map(({ run, key }) => [key, { run: run.key, tokens: opTokens(run, none), ops: run.ops }]));
const ids = (ops: RunOp[]) => ops.map((o) => o.id);
const live = { count: 0, from: 0 };

describe('leftToPaint: what a layer needs before it can show its strokes', () => {
  const a = s('a'), b = s('b'), c = s('c', 'pen', still);

  test('all of them, for a layer that shows nothing yet', () => {
    expect(ids(leftToPaint(keyed([a, b, c]), none, undefined, live, 100, 100))).toEqual(['a', 'b', 'c']);
  });
  test('only the new stroke, when one was added at the end', () => {
    expect(ids(leftToPaint(keyed([a, b]), none, { textures: shows([a]), patches: new Set() }, live, 100, 100))).toEqual(['b']);
  });
  test('nothing, when nothing changed', () => {
    expect(leftToPaint(keyed([a, b, c]), none, { textures: shows([a, b, c]), patches: new Set() }, live, 100, 100)).toEqual([]);
  });
  test('all of a run that changed further down', () => {
    expect(ids(leftToPaint(keyed([a, b]), none, { textures: shows([b]), patches: new Set() }, live, 100, 100))).toEqual(['a', 'b']);
  });
  test('nothing for runs that are baked already, and all of one that is baked next and has no picture', () => {
    const runs = keyed([a, c, b]);
    expect(ids(leftToPaint(runs, none, { textures: shows([]), patches: new Set() }, { count: 2, from: 2 }, 100, 100))).toEqual(['b']);
    expect(ids(leftToPaint(runs, none, { textures: shows([]), patches: new Set() }, { count: 2, from: 1 }, 100, 100))).toEqual(['c', 'b']);
  });
  test('a run that grew and is baked at once is painted whole', () => {
    expect(ids(leftToPaint(keyed([a, b, c]), none, { textures: shows([a]), patches: new Set() }, { count: 1, from: 0 }, 100, 100))).toEqual(['a', 'b', 'c']);
  });
  test('nothing for a run whose picture was cut down to what it paints', () => {
    const runs = keyed([a, c]);
    expect(ids(leftToPaint(runs, none, { textures: new Map(), patches: new Set([runs[0].key]) }, live, 100, 100))).toEqual(['c']);
  });
  test('a modifier is made with the picture, never ahead of it', () => {
    expect(ids(leftToPaint(keyed([a, s('m', 'look-halftone' as BrushId)]), none, undefined, live, 100, 100)).includes('a')).toBe(true);
    expect(leftToPaint(keyed([a, s('m', 'look-halftone' as BrushId)]), none, undefined, live, 100, 100).some((o) => o.kind === 'look')).toBe(false);
  });
});

describe('isSlow: what is painted beside the app', () => {
  test('torn paper and the craft materials', () => {
    for (const b of ['torn', 'torn2', 'acrylic', 'splatter', 'yarn', 'leaf', 'washi'] as BrushId[]) expect(isSlow(s('x', b)), b).toBe(true);
  });
  test('not lines, stamps or an eraser', () => {
    for (const b of ['pen', 'pencil', 'crayon', 'spray', 'watercolor', 'tape'] as BrushId[]) expect(isSlow(s('x', b)), b).toBe(false);
    expect(isSlow({ id: 'e', kind: 'erase', size: 4, points: [0, 0], transform: IDENTITY } as EraseItem)).toBe(false);
  });
  test('not fills: their pictures are in the app', () => {
    expect(isSlow({ id: 'f', kind: 'fill', color: '#000', opacity: 1, mask: 'm', x: 0, y: 0, w: 9, h: 9, boil, transform: IDENTITY } as FillItem)).toBe(false);
  });
  test('halves of a torn piece, and merged torn pieces', () => {
    const halves = splitRuns([s('t', 'torn2', boil, { inside: { fill: 'color', opacity: 1, blend: 'multiply' } } as Partial<StrokeItem>)], 3).flatMap((r) => r.ops);
    expect(halves.map((o) => o.kind)).toEqual(['part', 'part']);
    expect(halves.every(isSlow)).toBe(true);
    const merged = mergeLayout([s('1', 'torn', boil, { merge: true }), s('2', 'torn', boil, { merge: true })]);
    expect(merged.map((o) => o.kind)).toEqual(['merge']);
    expect(isSlow(merged[0])).toBe(true);
  });
  test('strokes merged into one shape, once there are many', () => {
    const group = (n: number) => mergeLayout(Array.from({ length: n }, (_, i) => s('g' + i, 'crayon', boil, { merge: true })))[0];
    expect(group(2).kind).toBe('merge');
    expect(isSlow(group(2))).toBe(false);
    expect(isSlow(group(12))).toBe(true);
  });
});
