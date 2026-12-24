import { describe, expect, test } from 'vitest';
import {
  LAYER_LOOKS, LOOKS, LOOK_BRUSHES, LOOK_KINDS, clearLookKey, defaultLook, handVals, inkedLook, isLookBrush, kindOf, layerLook, layerLooksAt, lookBeat, looksKey, looksMove,
  cutFrom, fxAreas, needBox, patchLook, remapFx, scaledLook, setFx, shuffled, spreadBox, strokeArea, strokeLook, validFx, validLook, valsAt, zoomAnchor,
} from '../../src/model/looks';
import { deleteFrame, insertFrame, insertFrameAt, moveFrame } from '../../src/model/anim';
import { setExposure, withCount } from '../../src/model/cels';
import { apply } from '../../src/model/geometry';
import { createProject } from '../../src/model/project';
import { expandStickers, makeSticker, placeSticker } from '../../src/model/sticker';
import { sanitizeProject } from '../../src/storage/file';
import { IDENTITY, type DrawingLayer, type LayerLook, type LookVals, type Project, type StickerLayer, type StrokeItem } from '../../src/model/types';

const fx = (over: Partial<LayerLook> = {}): LayerLook => ({ ...layerLook('halftone', 'a', 1080, 1920, '#112233', '#445566'), ...over });
const vals = (amount: number): LookVals => ({ amount, size: 20, mix: 100 });
const beat = (cel: number, count = 6) => ({ cel, count, step: 0, steps: 3 });
const stroke = (brush: StrokeItem['brush'], more: Partial<StrokeItem> = {}): StrokeItem => ({
  id: 's', kind: 'stroke', brush, color: '#000000', size: 40, opacity: 1, points: [10, 10, 90, 90], boil: { type: 'none', strength: 0 }, seed: 1, transform: IDENTITY, ...more,
});
/** A drawing with one animated layer of n one-frame drawings. */
const animated = (n: number): Project => {
  const p = createProject({ name: 'x', width: 100, height: 100, background: '#ffffff' });
  const l = p.layers[0] as DrawingLayer;
  return { ...p, anim: { count: n, fps: 8, onion: true }, layers: [{ ...l, frames: Array.from({ length: n }, (_, i) => [{ ...stroke('pen'), id: `d${i}` }]) }] };
};
const layerOf = (p: Project) => p.layers[0] as DrawingLayer;
/** What each frame's amount is, from the first look of the first layer. */
const amounts = (p: Project) => Array.from({ length: p.anim!.count }, (_, f) => handVals(layerOf(p).fx!.list[0], f).amount);

describe('looks', () => {
  test('every look has a label, a note and a default inside its own limits', () => {
    for (const k of LOOK_KINDS) {
      const d = defaultLook(k);
      expect(LOOKS[k].label.length).toBeGreaterThan(2);
      expect(validLook(d)).toEqual(d);
    }
    expect(LOOK_BRUSHES).toHaveLength(LOOK_KINDS.length - 1); // every look but "as it is"
    expect(LAYER_LOOKS).not.toContain('reveal');
    expect(isLookBrush('look-halftone') && kindOf('look-halftone')).toBe('halftone');
    expect(isLookBrush('halftone')).toBe(false);
  });
  test('sizes that are lengths follow the canvas, other numbers do not', () => {
    expect(defaultLook('halftone', 0.5).size).toBe(8);
    expect(defaultLook('photocopy', 0.5).size).toBe(40);
    expect(scaledLook(defaultLook('halftone'), 0.25).size).toBe(4);
    expect(scaledLook(defaultLook('photocopy'), 0.25).size).toBe(40);
  });
  test('validLook repairs bad settings and refuses looks it does not know', () => {
    expect(validLook({ kind: 'from-the-future', amount: 3 })).toBeNull();
    expect(validLook(null)).toBeNull();
    const l = validLook({ kind: 'halftone', amount: 900, size: -4, angle: -30, style: 'nope', color: 'red', color2: '#ABCDEF', change: 'x' })!;
    expect(l).toEqual({ kind: 'halftone', amount: 100, size: 4, angle: 330, style: 'dots', color2: '#abcdef', change: 'frame' });
  });
  test('a painted look keeps only the colors it prints with', () => {
    expect(inkedLook(defaultLook('halftone'), '#ff0000', '#00ff00')).toEqual(defaultLook('halftone')); // black on white
    expect(inkedLook({ ...defaultLook('halftone'), color: 'mine', clear: true }, '#ff0000', '#00ff00')).toMatchObject({ color: '#ff0000', clear: true });
    expect(inkedLook({ ...defaultLook('halftone'), style: 'print', color: 'mine' }, '#ff0000', '#00ff00').color).toBeUndefined();
    expect(inkedLook(defaultLook('gel'), '#ff0000', '#00ff00')).toMatchObject({ color: '#ff0000' });
    expect(inkedLook({ ...defaultLook('riso'), style: 'mine' }, '#ff0000', '#00ff00')).toMatchObject({ color: '#ff0000', color2: '#00ff00' });
    expect(inkedLook(defaultLook('mosaic'), '#ff0000', '#00ff00').color).toBeUndefined();
  });
  test('strokeLook knows a modifier stroke, and an unknown one draws nothing', () => {
    expect(strokeLook(stroke('look-bw', { look: defaultLook('bw'), edge: 'torn' }))).toEqual({ look: defaultLook('bw'), edge: 'torn' });
    expect(strokeLook(stroke('look-bw'))?.look.kind).toBe('bw');
    expect(strokeLook(stroke('look-hologram' as StrokeItem['brush']))).toBeNull();
    expect(strokeLook(stroke('pen'))).toBeNull();
  });
});

describe('looks over the frames', () => {
  test('a pattern is laid again per frame, or per boil step in a drawing with one frame', () => {
    expect(lookBeat('still', { cel: 3, count: 5, step: 2, steps: 3 })).toBe(0);
    expect(lookBeat('boil', { cel: 3, count: 5, step: 2, steps: 3 })).toBe(2);
    expect(lookBeat('frame', { cel: 3, count: 5, step: 2, steps: 3 })).toBe(3);
    expect(lookBeat('frame', { cel: 0, count: 1, step: 2, steps: 3 })).toBe(2);
  });
  test('grow, shrink and pulse go from the least to what was set', () => {
    const l = fx({ over: 'grow', amount: 80, size: 40 });
    expect(valsAt(l, 0, 5).amount).toBe(0);
    expect(valsAt(l, 4, 5)).toEqual({ amount: 80, size: 40, mix: 100 });
    expect(valsAt({ ...l, over: 'shrink' }, 0, 5).amount).toBe(80);
    expect(valsAt({ ...l, over: 'pulse' }, 0, 4).amount).toBeCloseTo(0);
    expect(valsAt({ ...l, over: 'pulse' }, 2, 4).amount).toBeCloseTo(80);
    expect(valsAt(l, 0, 1).amount).toBe(80); // one frame: nothing to grow over
  });
  test('random is the same every time and stays in range', () => {
    const l = fx({ over: 'random', amount: 90, size: 80 });
    const all = Array.from({ length: 12 }, (_, f) => valsAt(l, f, 12));
    expect(all).toEqual(Array.from({ length: 12 }, (_, f) => valsAt(l, f, 12)));
    expect(new Set(all.map((v) => v.size)).size).toBeGreaterThan(6);
    for (const v of all) { expect(v.amount).toBeLessThanOrEqual(100); expect(v.size).toBeGreaterThanOrEqual(4); expect(v.size).toBeLessThanOrEqual(90); }
  });
  test('by hand: a slider sets this frame on, until the next one set', () => {
    let p = setFx(animated(6), layerOf(animated(6)).id, undefined);
    const id = layerOf(p).id;
    p = setFx(p, id, { list: [fx({ over: 'hand', amount: 10 })] });
    p = patchLook(p, id, 'a', { amount: 50 }, 2);
    p = patchLook(p, id, 'a', { amount: 90 }, 4);
    expect(amounts(p)).toEqual([10, 10, 50, 50, 90, 90]);
    p = clearLookKey(p, id, 'a', 2);
    expect(amounts(p)).toEqual([10, 10, 10, 10, 90, 90]);
    expect(patchLook(p, id, 'a', { over: 'same' }).layers[0].fx!.list[0].keys).toBeUndefined();
  });
  test('looks take turns in order, or shuffled without the same one twice running', () => {
    const l: DrawingLayer = { ...layerOf(animated(6)), fx: { list: [fx(), fx({ ...layerLook('bw', 'b', 1080, 1920, '#000000', '#ffffff') }), fx({ ...layerLook('plain', 'c', 1080, 1920, '#000000', '#ffffff') })], turns: 'turns' } };
    expect([0, 1, 2, 3].map((f) => layerLooksAt(l, beat(f)).map((x) => x.look.kind))).toEqual([['halftone'], ['bw'], [], ['halftone']]);
    for (const frames of [4, 7, 12]) {
      const order = Array.from({ length: frames }, (_, f) => shuffled(f, frames, 3, 99));
      order.forEach((x, i) => expect(x).not.toBe(order[(i + 1) % frames]));
    }
    expect(shuffled(3, 8, 1, 5)).toBe(0);
  });
  test('all together: every look that is on, in order, with its strength', () => {
    const l: DrawingLayer = { ...layerOf(animated(6)), fx: { list: [fx({ mix: 40 }), fx({ id: 'off', off: true }), fx({ ...layerLook('foil', 'z', 100, 100, '#000000', '#ffffff') })] } };
    const got = layerLooksAt(l, beat(1));
    expect(got.map((x) => [x.look.kind, x.mix])).toEqual([['halftone', 0.4], ['foil', 1]]);
    expect(looksKey(got)).not.toBe(looksKey(layerLooksAt(l, beat(2))));
  });
  test('a sticker piece goes by its own frames', () => {
    const l: DrawingLayer = { ...layerOf(animated(6)), at: [1, 2], fx: { list: [fx({ over: 'hand', keys: [vals(5), vals(70)] })] } };
    expect(layerLooksAt(l, beat(0))[0].look.amount).toBe(70);
  });
  test('looksMove: only when a frame changes a look', () => {
    const p = animated(3), id = layerOf(p).id;
    expect(looksMove(p)).toBe(false);
    expect(looksMove(setFx(p, id, { list: [fx({ change: 'still' })] }))).toBe(false);
    expect(looksMove(setFx(p, id, { list: [fx({ change: 'still', over: 'grow' })] }))).toBe(true);
    expect(looksMove(setFx(p, id, { list: [fx({ change: 'frame' })] }))).toBe(true);
    const still = createProject({ name: 'x', width: 100, height: 100, background: '#ffffff' });
    const q = { ...still, layers: [{ ...(still.layers[0] as DrawingLayer), items: [stroke('look-halftone', { look: defaultLook('halftone') })] }] };
    expect(looksMove(q)).toBe(true);
  });
});

describe('settings made by hand stay with their frames', () => {
  const keyed = (n: number, at: Record<number, number>): Project => {
    const p = animated(n);
    return setFx(p, layerOf(p).id, { list: [fx({ over: 'hand', amount: 1, keys: Array.from({ length: n }, (_, i) => (i in at ? vals(at[i]) : null)) })] });
  };
  test('adding a frame carries on from the frame before', () => {
    const p = keyed(4, { 1: 20, 3: 40 });
    expect(amounts(p)).toEqual([1, 20, 20, 40]);
    expect(amounts(insertFrame(p, 1, false, layerOf(p).id))).toEqual([1, 20, 20, 20, 40]);
    expect(amounts(insertFrameAt(p, 4, 0, layerOf(p).id))).toEqual([1, 20, 20, 40, 1]); // a copy of frame 0
  });
  test('deleting the frame they were set on keeps them for the ones after', () => {
    const p = keyed(4, { 1: 20, 3: 40 });
    expect(amounts(deleteFrame(p, 1))).toEqual([1, 20, 40]);
    expect(amounts(deleteFrame(p, 3))).toEqual([1, 20, 20]);
  });
  test('moving a frame takes its settings along', () => {
    const p = keyed(4, { 1: 20, 3: 40 });
    expect(amounts(moveFrame(p, 3, 0))).toEqual([40, 1, 20, 20]);
  });
  test('a new length and new exposure', () => {
    const p = keyed(3, { 1: 20, 2: 40 });
    expect(amounts(withCount(p, 5))).toEqual([1, 20, 40, 40, 40]);
    expect(amounts(withCount(p, 2))).toEqual([1, 20]);
    expect(amounts(setExposure(p, null, 2)!)).toEqual([1, 1, 20, 20, 40, 40]);
  });
  test('remapFx leaves a layer without them alone', () => {
    const l = layerOf(animated(2));
    expect(remapFx(l, [0, 1, -1])).toBe(l);
  });
});

describe('files', () => {
  test('validFx keeps good looks and drops what this version does not know', () => {
    expect(validFx(undefined)).toBeUndefined();
    expect(validFx({ list: [{ kind: 'later' }, { kind: 'reveal' }] })).toBeUndefined();
    const ok = validFx({ list: [{ kind: 'later' }, { ...fx(), mix: 300, over: 'hand', keys: [vals(500), 'x', null] }], turns: 'shuffle' })!;
    expect(ok.turns).toBe('shuffle');
    expect(ok.list).toHaveLength(1);
    expect(ok.list[0].mix).toBe(100);
    expect(ok.list[0].keys).toEqual([{ amount: 100, size: 20, mix: 100 }, null, null]);
  });
  test('a drawing keeps its layer looks when it is opened', () => {
    const p = animated(2), id = layerOf(p).id;
    const q = sanitizeProject(JSON.parse(JSON.stringify(setFx(p, id, { list: [fx()] }))))!;
    expect(layerOf(q).fx).toEqual({ list: [fx()] });
    const bad = sanitizeProject(JSON.parse(JSON.stringify({ ...p, layers: [{ ...p.layers[0], fx: { list: 'x' }, at: [1, 2] }] })))!;
    expect('fx' in bad.layers[0]).toBe(false);
    expect('at' in bad.layers[0]).toBe(false);
  });
});

describe('what a change touches once looks have read it', () => {
  const looks = [{ box: [100, 100, 200, 200] as [number, number, number, number], reach: 10 }, { box: [0, 0, 400, 400] as [number, number, number, number], reach: 5 }];
  test('a change spreads as far as the looks above it read', () => {
    expect(spreadBox([90, 120, 96, 126], looks)).toEqual([85, 105, 111, 141]);
    expect(spreadBox([300, 300, 310, 310], looks.slice(0, 1))).toEqual([300, 300, 310, 310]);
    // a cut-out shows a change where it was moved to
    expect(spreadBox([0, 0, 1, 1], [{ box: [50, 50, 60, 60], reach: 0, from: [0, 0, 9, 9] }])).toEqual([0, 0, 60, 60]);
    expect(spreadBox([20, 20, 21, 21], [{ box: [50, 50, 60, 60], reach: 0, from: [0, 0, 9, 9] }])).toEqual([20, 20, 21, 21]);
  });
  test('needBox: what must be drawn again so a box comes out right', () => {
    expect(needBox([110, 110, 120, 120], looks)).toEqual([95, 95, 135, 135]);
    expect(needBox([390, 390, 400, 400], looks)).toEqual([385, 385, 405, 405]);
    expect(needBox([55, 55, 56, 56], [{ box: [50, 50, 60, 60], reach: 0, from: [0, 0, 9, 9] }])).toEqual([0, 0, 56, 56]);
    expect(needBox([5, 5, 6, 6], [{ box: [50, 50, 60, 60], reach: 0, from: [0, 0, 9, 9] }])).toEqual([5, 5, 6, 6]);
  });
});

describe('looks that were moved, turned or enlarged', () => {
  const look = { ...defaultLook('halftone'), size: 20, angle: 45 };
  test('the pattern goes along with the piece', () => {
    expect(strokeLook(stroke('look-halftone', { look }))!.look).toEqual(look);
    expect(strokeLook(stroke('look-halftone', { look, transform: [2, 0, 0, 2, 5, 5] }))!.look).toMatchObject({ size: 40, angle: 45 });
    const turned = strokeLook(stroke('look-halftone', { look, transform: [0, 1, -1, 0, 0, 0] }))!.look;
    expect(turned.size).toBe(20);
    expect(turned.angle).toBeCloseTo(135);
  });
  test('a cut-out shows what was where it was cut, wherever it is put', () => {
    const it = stroke('look-lift', { transform: [1, 0, 0, 1, 100, 50] });
    expect(apply(cutFrom(it), 110, 60)).toEqual([10, 10]);
    const area = strokeArea(it, defaultLook('lift'), [110, 60, 190, 140]);
    expect(area.from).toEqual([8, 8, 92, 92]);
  });
  test('zoom goes around where a stroke starts, or the middle of a loop', () => {
    expect(zoomAnchor(stroke('look-zoom', { transform: [1, 0, 0, 1, 3, 4] }))).toEqual([13, 14]);
    expect(zoomAnchor(stroke('look-zoom', { closed: true, points: [0, 0, 40, 0, 40, 20, 0, 20] }))).toEqual([20, 10]);
  });
  test('layer looks read as far as they can on any frame', () => {
    const p = animated(2), l = { ...layerOf(p), fx: { list: [fx({ over: 'hand', keys: [vals(5), { amount: 1, size: 60, mix: 1 }] }), fx({ off: true })] } };
    const areas = fxAreas(l, 100, 100);
    expect(areas).toHaveLength(1);
    expect(areas[0]).toEqual({ box: [0, 0, 100, 100], reach: LOOKS.halftone.reach({ ...defaultLook('halftone'), size: 60 }) });
  });
});

describe('stickers with looks', () => {
  test('a cut-out in a placed sticker is still cut from the sticker’s own picture', () => {
    const p = createProject({ name: 'x', width: 100, height: 100, background: '#ffffff' });
    const l = p.layers[0] as DrawingLayer;
    const lift = stroke('look-lift', { transform: [1, 0, 0, 1, 30, 0] });
    const s = makeSticker({ ...p, layers: [{ ...l, items: [{ ...stroke('pen'), id: 'line' }, lift] }] }, 's', 1)!;
    const host = createProject({ name: 'h', width: 400, height: 400, background: '#ffffff' });
    const placed = placeSticker(host, s, 'placed'), t = placed.layers[1] as StickerLayer;
    const it = (expandStickers(placed, 0).layers[1] as DrawingLayer).items[1] as StrokeItem;
    const from = apply(cutFrom(it), ...apply(t.transform, 40, 10)), want = apply(t.transform, 10, 10);
    expect(from[0]).toBeCloseTo(want[0]);
    expect(from[1]).toBeCloseTo(want[1]);
  });
  test('looks on a sticker’s own layers grow with it', () => {
    const p = withLook(), host = createProject({ name: 'h', width: 1000, height: 1000, background: '#ffffff' });
    const placed = placeSticker(host, makeSticker(p, 's', 1)!, 'placed'); // 100 px wide shown 600 px wide
    const [look] = layerLooksAt(expandStickers(placed, 0).layers[1], beat(0, 1));
    expect(look.look.size).toBeCloseTo(120);
  });
  const withLook = () => { const p = animated(2); return setFx(p, layerOf(p).id, { list: [fx({ over: 'hand', keys: [vals(5), vals(70)] })] }); };
  test('a sticker keeps its layers’ looks, going by its own frames', () => {
    const s = makeSticker(withLook(), 's', 1)!;
    const host = { ...createProject({ name: 'h', width: 300, height: 300, background: '#ffffff' }), anim: { count: 5, fps: 8 as const, onion: true } };
    const p = placeSticker(host, s, 'placed');
    const at = (f: number) => layerLooksAt(expandStickers(p, f / 8).layers[1], { cel: f, count: 5, step: 0, steps: 3 })[0].look.amount;
    expect([0, 1, 2, 3].map(at)).toEqual([5, 70, 5, 70]);
  });
  test('looks put on the placed sticker go on every piece, by the drawing’s frames', () => {
    const host = { ...createProject({ name: 'h', width: 300, height: 300, background: '#ffffff' }), anim: { count: 5, fps: 8 as const, onion: true } };
    let p = placeSticker(host, makeSticker(withLook(), 's', 1)!, 'placed');
    p = setFx(p, 'placed', { list: [{ ...layerLook('bw', 'b', 300, 300, '#000000', '#ffffff'), over: 'hand', keys: [vals(1), vals(2), vals(3), vals(4), vals(5)] }] });
    const looks = layerLooksAt(expandStickers(p, 3 / 8).layers[1], { cel: 3, count: 5, step: 0, steps: 3 });
    expect(looks.map((x) => [x.look.kind, x.look.amount])).toEqual([['halftone', 70], ['bw', 4]]);
  });
  test('a still drawing whose looks change per frame makes a moving sticker', () => {
    const p = createProject({ name: 'x', width: 100, height: 100, background: '#ffffff' });
    const q = setFx({ ...p, anim: { count: 3, fps: 8, onion: true } }, p.layers[0].id, { list: [fx({ change: 'frame' })] });
    expect(makeSticker(q, 's', 1)!.count).toBe(3);
    expect(makeSticker({ ...p, anim: { count: 3, fps: 8, onion: true } }, 's', 1)!.count).toBe(1);
  });
});
