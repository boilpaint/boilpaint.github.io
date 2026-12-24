import { describe, expect, test } from 'vitest';
import { atFrame, insertFrame, modifyLayer, setAnimated, storeFrame } from '../../src/model/anim';
import { defaultLook } from '../../src/model/looks';
import { coversArea, inksOf, recolored, shapeArea } from '../../src/model/mixed-media';
import { addImageLayer, appendItem, createProject, imageLayerFor, updateLayer, viewItems } from '../../src/model/project';
import { lassoSelect } from '../../src/model/select';
import { IDENTITY, type DrawingLayer, type LookKind, type Project, type StrokeItem } from '../../src/model/types';

const s = (id: string, brush: StrokeItem['brush'], more: Partial<StrokeItem> = {}): StrokeItem => ({
  id, kind: 'stroke', brush, color: '#ff0000', size: 20, opacity: 1, points: [0, 0, 100, 0, 100, 100, 0, 100], boil: { type: 'none', strength: 0 }, seed: 7, transform: IDENTITY, ...more,
});
const look = (id: string, kind: Exclude<LookKind, 'plain'>, more: Partial<StrokeItem> = {}): StrokeItem => s(id, `look-${kind}`, { look: defaultLook(kind), edge: 'clean', closed: true, ...more });
const base = () => createProject({ name: 'T', width: 200, height: 200, background: '#fff' });
const withPicture = () => { const p = base(); return addImageLayer(p, imageLayerFor(p, 10, 10, 'a1')); };
const ids = (p: Project, id: string) => (p.layers.find((l) => l.id === id) as DrawingLayer).items.map((i) => i.id);

describe('shapes of materials and modifiers', () => {
  test('are areas: a loop, or a line’s two ends', () => {
    expect(coversArea('sequins')).toBe(true);
    expect(coversArea('look-halftone')).toBe(true);
    expect(coversArea('pen')).toBe(false);
    expect(shapeArea('line', [1, 2], [30, 40])).toEqual({ points: [1, 2, 30, 40] });
    expect(shapeArea('rect', [0, 0], [10, 20])).toEqual({ points: [0, 0, 10, 0, 10, 20, 0, 20], closed: true });
    const e = shapeArea('ellipse', [0, 0], [40, 20]);
    expect(e.closed).toBe(true);
    for (let i = 0; i < e.points.length; i += 2) expect(((e.points[i] - 20) / 20) ** 2 + ((e.points[i + 1] - 10) / 10) ** 2).toBeCloseTo(1, 1);
  });
});

describe('colors', () => {
  test('recoloring a modifier changes the ink it prints with, if it has one', () => {
    const h = recolored(look('a', 'halftone', { look: { ...defaultLook('halftone'), color: '#111111' } }), '#00ff00');
    expect(h.look?.color).toBe('#00ff00');
    expect(recolored(look('b', 'mosaic'), '#00ff00').look?.color).toBeUndefined();
  });
  test('a recolored material is painted in that color, not its own', () => {
    expect(recolored(s('a', 'sequins', { bits: { amount: 50, colors: 'own', style: 'mix' } }), '#00ff00')).toMatchObject({ color: '#00ff00', bits: { colors: 'mine', style: 'mix' } });
    expect(recolored(s('a', 'sequins', { bits: { amount: 50, colors: 'two' } }), '#00ff00').bits?.colors).toBe('two');
  });
  test('only colors that show count as used', () => {
    expect(inksOf(s('a', 'pen'))).toEqual(['#ff0000']);
    expect(inksOf(s('a', 'sequins', { bits: { amount: 50, colors: 'own' } }))).toEqual([]);
    expect(inksOf(s('a', 'sequins', { color2: '#0000ff', bits: { amount: 50, colors: 'two' } }))).toEqual(['#0000ff', '#ff0000']);
    expect(inksOf(look('a', 'mosaic'))).toEqual([]);
    expect(inksOf(look('a', 'halftone', { look: { ...defaultLook('halftone'), color: '#123456' } }))).toEqual(['#123456']);
  });
});

describe('something being drawn or moved', () => {
  test('shows on every frame of the drawing it is on, so that drawing is found again', () => {
    let p = appendItem(base(), base().activeLayerId, s('x', 'pen'));
    p = appendItem(p, p.activeLayerId, s('a', 'pen'));
    p = setAnimated(insertFrame(p, 0, false, p.activeLayerId), p.activeLayerId, true, 0);
    const v = atFrame(p, 0), l = v.layers[0] as DrawingLayer;
    const next = [...l.items, look('live', 'halftone')], q = viewItems(v, l.id, next), m = q.layers[0] as DrawingLayer;
    expect(m.items).toBe(next);
    expect(m.frames!.indexOf(m.items)).toBe(l.frames!.indexOf(l.items));
    expect(m.frames![1]).toBe(l.frames![1]);
    expect(ids(v, l.id)).toEqual(['a']); // the view it came from is as it was
  });
});

describe('modifying a picture', () => {
  test('goes on a new layer right above it', () => {
    const p = withPicture(), pic = p.activeLayerId;
    const { project, added } = modifyLayer(p, pic);
    expect(added).toBe(true);
    const i = project.layers.findIndex((l) => l.id === pic), up = project.layers[i + 1];
    expect(up).toMatchObject({ kind: 'drawing', name: 'Modify', items: [] });
    expect(project.activeLayerId).toBe(up.id);
    expect((up as DrawingLayer).frames).toBeUndefined();
  });
  test('uses the layer above again while only modifiers are on it', () => {
    const p = withPicture(), pic = p.activeLayerId;
    const one = modifyLayer(p, pic).project;
    const drawn = appendItem(one, one.activeLayerId, look('a', 'halftone'));
    expect(modifyLayer({ ...drawn, activeLayerId: pic }, pic)).toMatchObject({ added: false, project: { activeLayerId: drawn.activeLayerId } });
    const inked = appendItem(drawn, drawn.activeLayerId, s('ink', 'pen'));
    expect(modifyLayer(inked, pic).added).toBe(true);
    expect(modifyLayer(updateLayer(drawn, drawn.activeLayerId, { visible: false }), pic).added).toBe(true); // a hidden layer would show nothing
  });
  test('over a still picture in an animation, it is the same on every frame', () => {
    const p0 = base();
    const p1 = insertFrame(appendItem(p0, p0.activeLayerId, s('a', 'pen')), 0, false, p0.activeLayerId);
    const p = addImageLayer(p1, imageLayerFor(p1, 10, 10, 'a1'));
    const made = modifyLayer(p, p.activeLayerId).project, l = made.layers.at(-1) as DrawingLayer;
    expect(l.frames).toBeUndefined();
    const f1 = storeFrame(appendItem(atFrame(made, 1), l.id, look('m', 'bw')), 1);
    expect(ids(atFrame(f1, 0), l.id)).toEqual(['m']);
  });
});

describe('picking up areas', () => {
  const layer = (...items: StrokeItem[]): DrawingLayer => ({ kind: 'drawing', id: 'L', name: 'L', visible: true, opacity: 1, items });
  const tap = (x: number, y: number) => [x, y, x, y, x, y];
  test('a tap inside a covered loop picks it', () => {
    expect(lassoSelect(layer(s('seq', 'sequins', { closed: true })), tap(50, 50))).toEqual(['seq']);
    expect(lassoSelect(layer(s('open', 'sequins')), tap(50, 50))).toEqual([]);
    expect(lassoSelect(layer(s('ring', 'yarn', { closed: true })), tap(50, 50))).toEqual([]); // laid along the edge
  });
  test('what is drawn inside a changed area comes before the area', () => {
    const l = layer(s('ink', 'pen', { points: [40, 50, 60, 50] }), look('area', 'halftone'));
    expect(lassoSelect(l, tap(50, 50))).toEqual(['ink']);
    expect(lassoSelect(l, tap(20, 80))).toEqual(['area']);
  });
  test('a cut-out is a thing of its own', () => {
    const l = layer(s('ink', 'pen', { points: [40, 50, 60, 50] }), look('cut', 'lift'));
    expect(lassoSelect(l, tap(50, 50))).toEqual(['cut']);
  });
});
