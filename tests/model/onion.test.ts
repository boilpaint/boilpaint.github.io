import { describe, expect, test } from 'vitest';
import { atFrame, setAnim, storeFrame } from '../../src/model/anim';
import { onionAt, onionOps } from '../../src/model/onion';
import { createProject } from '../../src/model/project';
import { defaultEdge, defaultLook } from '../../src/model/looks';
import { IDENTITY, type DrawingLayer, type EraseItem, type Item, type Project, type StrokeItem } from '../../src/model/types';

const stroke = (id: string, more: Partial<StrokeItem> = {}): StrokeItem => ({
  id, kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: [0, 0, 10, 10], boil: { type: 'boil', strength: 50 }, seed: 1, transform: IDENTITY, ...more,
});
const rub = (id: string): EraseItem => ({ id, kind: 'erase', size: 9, points: [0, 0, 5, 5], transform: IDENTITY });
/** 'a--b' : drawing a held for 3, then b. '.' starts a blank, '-' holds. */
const make = (...rows: string[]): Project => {
  const p = createProject({ name: 'a', width: 100, height: 100, background: '#fff' });
  const layers = rows.map((row, n): DrawingLayer => {
    const frames: Item[][] = [], held: boolean[] = [];
    [...row].forEach((c, i) => { held.push(c === '-'); frames.push(c === '-' ? frames[i - 1] : c === '.' ? [] : [stroke(c)]); });
    return { ...(p.layers[0] as DrawingLayer), id: `L${n}`, items: [], frames, held };
  });
  return { ...p, layers, activeLayerId: 'L0', anim: { count: rows[0].length, fps: 8, onion: true } };
};
const skin = (p: Project, before: number, after: number, strength = 60) => setAnim(p, { skin: { before, after, strength } });
/** The drawing with something else on frame f. */
const drawOn = (p: Project, f: number, ...items: Item[]): Project => { const v = atFrame(p, f); return storeFrame({ ...v, layers: [{ ...(v.layers[0] as DrawingLayer), items }] }, f); };
const seen = (p: Project, f: number) => onionAt(p, f)?.steps.map((s) => [s.lists.map((l) => l.map((i) => i.id).join('')).join('|'), s.color, +s.alpha.toFixed(3)]);

describe('onionAt', () => {
  test('the drawings before are red and those after blue, the nearest strongest and on top', () => {
    expect(seen(skin(make('abcde'), 2, 2), 2)).toEqual([['a', '#ff3d6e', 0.192], ['e', '#2f7bff', 0.132], ['b', '#ff3d6e', 0.32], ['d', '#2f7bff', 0.22]]);
  });
  test('a drawing held for long is one step, and blanks are skipped', () => {
    expect(seen(skin(make('a---.b-c'), 2, 1), 5)?.map((s) => s[0])).toEqual(['a', 'c']);
  });
  test('each layer brings its own, hidden ones none', () => {
    const p = skin(make('ab', 'cd', 'ef'), 1, 0);
    expect(seen(p, 1)?.map((s) => s[0])).toEqual(['a|c|e']);
    expect(seen({ ...p, layers: p.layers.map((l, i) => (i === 1 ? { ...l, visible: false } : l)) }, 1)?.map((s) => s[0])).toEqual(['a|e']);
  });
  test('stronger or fainter as set, never above solid', () => {
    expect(seen(skin(make('ab'), 1, 0, 30), 1)?.[0][2]).toBe(0.16);
    expect(seen(skin(make('ab'), 1, 0, 100), 1)?.[0][2]).toBe(0.533);
  });
  test('nothing when it is off, on a single frame, or when there is nothing around', () => {
    expect(onionAt(setAnim(make('abc'), { onion: false }), 1)).toBeNull();
    expect(onionAt(make('a'), 0)).toBeNull();
    expect(onionAt(skin(make('a..'), 1, 1), 0)).toBeNull();
  });
  test('its key changes with the drawings around, not with drawing on the frame itself', () => {
    const p = skin(make('abc'), 1, 1), key = onionAt(p, 1)!.key;
    expect(onionAt(drawOn(p, 1, stroke('b'), stroke('new')), 1)!.key).toBe(key);
    expect(onionAt(drawOn(p, 0, stroke('a'), stroke('new')), 1)!.key).not.toBe(key);
    expect(onionAt(p, 0)!.key).not.toBe(key);
    expect(onionAt(setAnim(p, { skin: { before: 1, after: 1, strength: 90 } }), 1)!.key).not.toBe(key);
  });
});

describe('onionOps', () => {
  const ids = (lists: Item[][]) => onionOps(lists).map((g) => g.map((op) => op.id).join(''));
  test('layers are painted together, but an eraser cuts only its own layer', () => {
    expect(ids([[stroke('a')], [stroke('b')]])).toEqual(['ab']);
    expect(ids([[stroke('a'), rub('x')], [stroke('b')]])).toEqual(['axb']);
    expect(ids([[stroke('a')], [stroke('b'), rub('x')], [stroke('c')]])).toEqual(['a', 'bxc']);
  });
  test('modifiers show as an outline or a band, the same one each time', () => {
    const loop = stroke('m', { brush: 'look-halftone', closed: true, points: [0, 0, 9, 0, 9, 9], look: defaultLook('halftone', 1), edge: defaultEdge('halftone') });
    const [[a]] = onionOps([[loop]]), [[b]] = onionOps([[stroke('z'), loop]].map((l) => l.slice(1)));
    expect((a as StrokeItem).brush).toBe('pen');
    expect(b).toBe(a);
  });
  test('merged strokes are the same piece each time', () => {
    const list = [stroke('a', { merge: true, brush: 'torn' }), stroke('b', { merge: true, brush: 'torn' })];
    const [[a]] = onionOps([list]), [[b]] = onionOps([[...list]]);
    expect(a.kind).toBe('merge');
    expect(b).toBe(a);
  });
});

describe('ink that is on both drawings', () => {
  const two = (a: Item[], b: Item[]): Project => {
    const p = skin(make('ab'), 1, 1), l = p.layers[0] as DrawingLayer;
    return { ...p, layers: [{ ...l, frames: [a, b] }] };
  };
  const A = stroke('A'), B = stroke('B'), C = stroke('C'), names = (p: Project, f: number) => seen(p, f)?.map((s) => s[0]) ?? null;
  test('is left out: it would only tint the drawing on show', () => {
    expect(names(two([A, B], [A, C]), 1)).toEqual(['B']);
    expect(names(two([A, B], [A, C]), 0)).toEqual(['C']);
    expect(names(two([A], [A, C]), 1)).toBeNull();
  });
  test('counts as the same after being read from a file, but not once it was changed', () => {
    expect(names(two([A], [structuredClone(A), C]), 1)).toBeNull();
    expect(names(two([A], [{ ...A, transform: [1, 0, 0, 1, 5, 0] }, C]), 1)).toEqual(['A']);
    expect(names(two([A], [{ ...A, color: '#f00' }, C]), 1)).toEqual(['A']);
    expect(names(two([A], [{ ...A, points: [0, 0, 10, 11] }, C]), 1)).toEqual(['A']);
  });
  test('leaves its erasers behind, for the ink that still shows', () => {
    expect(names(two([A, B, rub('e')], [A, rub('e'), C]), 1)).toEqual(['Be']);
    expect(names(two([A, rub('e')], [A, C]), 1)).toBeNull();
  });
  test('shows again when it is taken off the drawing on show, and only then is the skin another one', () => {
    const p = two([A, B], [A, C]), key = (q: Project) => onionAt(q, 1)!.key;
    expect(key(drawOn(p, 1, A, C, stroke('D')))).toBe(key(p));
    expect(names(drawOn(p, 1, C), 1)).toEqual(['AB']);
    expect(key(drawOn(p, 1, C))).not.toBe(key(p));
  });
});
