import { describe, expect, test } from 'vitest';
import { atFrame, deleteFrame, insertFrame, insertFrameAt, insertHold, moveFrame, sanitizeAnim, setAnimated, storeFrame } from '../../src/model/anim';
import { beginDrawing, deleteRun, moveEdge, pasteRun, runsOf, setExposure } from '../../src/model/cels';
import { followed, followersOf, keepLinks, linkedCopy, linksAt, unlink } from '../../src/model/links';
import { mul } from '../../src/model/geometry';
import { appendItem, createProject, removeItems, updateItems } from '../../src/model/project';
import { IDENTITY, type DrawingLayer, type Item, type Project, type StrokeItem } from '../../src/model/types';

const ink = (id: string, more: Partial<StrokeItem> = {}): StrokeItem => ({ id, kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: [0, 0, 10, 0], boil: { type: 'boil', strength: 50 }, seed: 9, transform: IDENTITY, ...more });
const layer = (p: Project) => p.layers[0] as DrawingLayer & { frames: Item[][] };
const id = (p: Project) => p.layers[0].id;
/** The ink on every frame, by name. */
const shown = (p: Project) => layer(p).frames.map((f) => f.map((x) => x.id).join(''));
/** An edit on frame f, the way the editor does one. */
const edit = (p: Project, f: number, fn: (view: Project) => Project): Project => keepLinks(p, storeFrame(fn(atFrame(p, f)), f));
const draw = (p: Project, f: number, it: Item) => edit(p, f, (v) => appendItem(v, id(p), it));
const change = (p: Project, next: Project) => keepLinks(p, next);
const start = (frames = 1): Project => { let p = createProject({ name: 'a', width: 200, height: 100, background: '#fff' }); p = appendItem(p, id(p), ink('A')); for (let i = 1; i < frames; i++) p = insertHold(p, i - 1, id(p)); return p; };
const copy = (p: Project, f: number) => linkedCopy(p, id(p), f)!;

describe('what an edit of the source does to its copy', () => {
  const A = ink('A'), B = ink('B'), X = ink('X'), own = ink('own');
  test('new ink goes over the ink it follows and under what the copy has of its own', () => {
    expect(followed([A], [A, X], [A, own]).map((x) => x.id)).toEqual(['A', 'X', 'own']);
    expect(followed([A], [A, X], [own, A]).map((x) => x.id)).toEqual(['own', 'A', 'X']);
    expect(followed([A, B], [A, X, B], [A, own, B]).map((x) => x.id)).toEqual(['A', 'own', 'X', 'B']);
    expect(followed([], [X], [own]).map((x) => x.id)).toEqual(['X', 'own']);
  });
  test('ink that is taken away goes there too, and what the copy took away stays away', () => {
    expect(followed([A, B], [B], [A, B, own]).map((x) => x.id)).toEqual(['B', 'own']);
    expect(followed([A, B], [ink('A', { color: '#f00' }), B], [B])).toEqual([B]);
  });
  test('a change goes on, except where the copy has changed the very same thing', () => {
    const red = { ...A, color: '#f00', size: 8 };
    expect(followed([A], [red], [A])[0]).toBe(red);
    expect(followed([A], [red], [{ ...A, color: '#00f' }])[0]).toMatchObject({ color: '#00f', size: 8 });
  });
  test('a move goes on also when the copy has moved it itself', () => {
    const moved = { ...A, transform: [1, 0, 0, 1, 10, 5] } as StrokeItem, mine = { ...A, transform: [2, 0, 0, 2, 3, 0] } as StrokeItem;
    expect((followed([A], [moved], [mine])[0] as StrokeItem).transform).toEqual([2, 0, 0, 2, 13, 5]);
  });
  test('another order goes on too', () => {
    expect(followed([A, B], [B, A], [A, own, B]).map((x) => x.id)).toEqual(['B', 'own', 'A']);
  });
  test('done on both already: not twice', () => {
    expect(followed([A], [A, X], [A, own, X]).map((x) => x.id)).toEqual(['A', 'own', 'X']);
    const red = { ...A, color: '#f00' };
    expect(followed([A], [red], [{ ...red }])[0]).toMatchObject({ color: '#f00' });
  });
});

describe('linked copies', () => {
  test('letters popping up: each frame has the ones before it, and a change of the first shows on all', () => {
    let p = start(), f = 0;
    for (const k of ['B', 'C']) { const r = copy(p, f); f = r.frame; p = draw(r.project, f, ink(k)); }
    expect(shown(p)).toEqual(['A', 'AB', 'ABC']);
    p = edit(p, 0, (v) => updateItems(v, id(p), ['A'], (x) => ({ ...x, color: '#f00' }) as Item));
    expect(layer(p).frames.map((x) => (x[0] as StrokeItem).color)).toEqual(['#f00', '#f00', '#f00']);
    p = draw(p, 1, ink('q'));
    expect(shown(p)).toEqual(['A', 'ABq', 'ABqC']); // the copy's own change goes on to its copy, not back
    p = edit(p, 1, (v) => removeItems(v, id(p), ['B']));
    expect(shown(p)).toEqual(['A', 'Aq', 'AqC']);
  });

  test('where it goes: this frame when a drawing holds on it, or it is empty; else the next one, or a new one', () => {
    const p = start(6), r = copy(p, 3);
    expect([r.frame, shown(r.project).length, runsOf(layer(r.project)).map((x) => x.start)]).toEqual([3, 6, [0, 3]]);
    const next = copy(p, 0);
    expect([next.frame, runsOf(layer(next.project)).map((x) => x.start)]).toEqual([1, [0, 1]]);
    const empty = beginDrawing(p, id(p), 4), on = copy(empty, 4);
    expect([on.frame, shown(on.project)]).toEqual([4, ['A', 'A', 'A', 'A', 'A', 'A']]);
    expect(linksAt(layer(on.project), 4)).toEqual({ from: 0, copies: [] });
    const added = copy(start(), 0);
    expect([added.frame, shown(added.project)]).toEqual([1, ['A', 'A']]);
    const nothing = createProject({ name: 'a', width: 2, height: 2, background: '#fff' });
    expect(linkedCopy(nothing, id(nothing), 0)).toBeNull();
  });

  test('it says what follows what', () => {
    let p = copy(start(6), 2).project;
    p = copy(p, 4).project;
    expect(linksAt(layer(p), 0)).toEqual({ from: null, copies: [2] });
    expect(linksAt(layer(p), 3)).toEqual({ from: 0, copies: [4] });
    expect(linksAt(layer(p), 5)).toEqual({ from: 2, copies: [] });
  });

  test('links stay with their drawings when frames are put in, taken out, moved, stretched or put on 2s', () => {
    let p = copy(start(), 0).project; // A | A linked
    p = draw(p, 1, ink('B'));
    const ops: Record<string, (q: Project) => Project> = {
      'a frame before': (q) => insertFrameAt(q, 0, null, id(q)),
      'a frame between': (q) => insertFrame(q, 0, false, id(q)),
      'a hold': (q) => insertHold(q, 0, id(q)),
      'an ordinary copy': (q) => insertFrame(q, 0, true, id(q)),
      'the other way round': (q) => moveFrame(q, 0, 1),
      'on 2s': (q) => setExposure(q, null, 2)!,
      longer: (q) => moveEdge(q, id(q), 1, 5),
    };
    for (const [what, op] of Object.entries(ops)) {
      let q = change(p, op(p));
      const l = layer(q), src = l.frames.findIndex((f) => f.length === 1), dst = l.frames.findIndex((f) => f.some((x) => x.id === 'B'));
      expect(linksAt(l, dst), what).toMatchObject({ from: src });
      q = draw(q, src, ink('X'));
      expect(shown(q)[dst], what).toBe('AXB');
      q = draw(q, dst, ink('Y'));
      expect(shown(q)[src], what).toBe('AX');
    }
  });

  test('an unchanged copy is told from its source too, whichever way they are moved', () => {
    let p = change(start(), copy(start(), 0).project);
    p = change(p, moveFrame(p, 0, 1)); // the source is second now
    expect(linksAt(layer(p), 0)).toEqual({ from: 1, copies: [] });
    expect(shown(draw(p, 1, ink('X')))).toEqual(['AX', 'AX']);
    expect(shown(draw(p, 0, ink('X')))).toEqual(['AX', 'A']);
  });

  test('the source gone, its copies stay as they are; one in the middle gone, the last follows the first', () => {
    let p = start();
    for (const f of [0, 1]) p = copy(p, f).project;
    const first = change(p, deleteFrame(p, 0));
    expect(linksAt(layer(first), 0)).toEqual({ from: null, copies: [1] });
    const middle = change(p, deleteFrame(p, 1));
    expect(linksAt(layer(middle), 1)).toEqual({ from: 0, copies: [] });
    expect(shown(draw(middle, 0, ink('X')))).toEqual(['AX', 'AX']);
    expect(layer(change(first, deleteFrame(first, 0))).links).toBeUndefined();
  });

  test('unlinked it keeps its drawing and follows no more', () => {
    let p = copy(copy(start(), 0).project, 1).project;
    p = change(p, unlink(p, id(p), 1));
    expect(linksAt(layer(p), 1)).toEqual({ from: null, copies: [2] });
    expect(shown(draw(p, 0, ink('X')))).toEqual(['AX', 'A', 'A']);
    expect(shown(draw(p, 1, ink('X')))).toEqual(['A', 'AX', 'AX']);
  });

  test('another drawing pasted on the source shows on the copy, with its own ink', () => {
    let p = draw(copy(start(), 0).project, 1, ink('B'));
    p = change(p, pasteRun(p, id(p), 0, [ink('N')]));
    expect(shown(p)).toEqual(['N', 'NB']);
  });

  test('taking a keyframe away, or making the layer the same on every frame, takes its links along', () => {
    const p = copy(start(4), 2).project;
    expect(layer(change(p, deleteRun(p, id(p), 2))).links).toBeUndefined();
    expect('links' in change(p, setAnimated(p, id(p), false, 0)).layers[0]).toBe(false);
  });

  test('lines that draw themselves go on the frames they are laid on, not on the copies', () => {
    const p = copy(start(4), 2).project, l = layer(p);
    const laid: Project = { ...p, layers: [{ ...l, frames: l.frames.map((f, i) => (i < 2 ? [...f, ink(`piece${i}`)] : f)), held: [false, false, false, true] }] };
    expect(shown(keepLinks(p, laid, false))).toEqual(['Apiece0', 'Apiece1', 'A', 'A']);
  });

  test('an edit that changes the copy as well has done it itself: it is not done there twice', () => {
    let p = draw(copy(start(), 0).project, 1, ink('B'));
    p = edit(p, 1, (v) => updateItems(v, id(p), ['A'], (x) => ({ ...x, transform: [1, 0, 0, 1, 7, 0] }) as Item)); // the copy has moved it itself
    const l = layer(p), all = (fn: (f: Item[], i: number) => Item[]): Project => ({ ...p, layers: [{ ...l, frames: l.frames.map(fn) }] });
    // two layers merged: every frame gets its own part of the other one
    expect(shown(keepLinks(p, all((f, i) => [...f, ink(`m${i}`)])))).toEqual(['Am0', 'ABm1']);
    // the whole animation moved
    const by3 = keepLinks(p, all((f) => f.map((x) => ({ ...x, transform: mul([1, 0, 0, 1, 3, 0], x.transform) }) as Item)));
    expect(layer(by3).frames.map((f) => (f[0] as StrokeItem).transform[4])).toEqual([3, 10]);
    expect(linksAt(layer(by3), 1).from).toBe(0);
  });

  test('all that follow a drawing, copies of copies too', () => {
    let p = start();
    for (const f of [0, 1, 2]) p = copy(p, f).project;
    p = change(p, unlink(p, id(p), 3));
    expect(followersOf(layer(p), 0)).toEqual([1, 2]);
    expect(followersOf(layer(p), 1)).toEqual([2]);
    expect(followersOf(layer(p), 3)).toEqual([]);
  });

  test('saved links are checked: frames that start nothing, unknown names and circles are dropped', () => {
    const p = copy(start(4), 2).project, l = layer(p), [a, b] = l.links!;
    const with_ = (links: unknown): DrawingLayer => sanitizeAnim({ ...p, layers: [{ ...l, links } as DrawingLayer] }).layers[0] as DrawingLayer;
    expect(with_([a, b]).links).toEqual([a, b]);
    expect(with_([a, { ...b, f: 3 }]).links).toBeUndefined();
    expect(with_([{ ...a, from: b.id }, b]).links ?? []).not.toEqual([{ ...a, from: b.id }, b]);
    for (const bad of ['no', 7, [null, 3], [{ id: 1, f: 0 }], [a, { ...b, from: 'nobody' }], [{ ...a, f: -1 }, b]]) expect(with_(bad).links).toBeUndefined();
  });
});
