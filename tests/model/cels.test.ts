import { describe, expect, test } from 'vitest';
import { deleteFrame, insertFrame, insertFrameAt, insertHold, moveFrame, sanitizeAnim, setAnimated, storeFrame, atFrame } from '../../src/model/anim';
import { beginDrawing, deleteRun, endHere, evenHold, holdBlanks, isHeld, moveEdge, onionRuns, pasteRun, playFrameAt, playRange, repeatToEnd, runAt, runsOf, setExposure, slideRun } from '../../src/model/cels';
import { appendItem, createProject } from '../../src/model/project';
import { peelTape } from '../../src/model/peel';
import { openBoilFile, saveBoilFile } from '../../src/storage/file';
import { IDENTITY, type DrawingLayer, type Item, type Project, type StrokeItem } from '../../src/model/types';

const stroke = (id: string, brush: StrokeItem['brush'] = 'pen'): StrokeItem => ({
  id, kind: 'stroke', brush, color: '#000', size: 4, opacity: 1, points: [0, 0, 10, 10], boil: { type: 'boil', strength: 50 }, seed: 1, transform: IDENTITY,
});
type A = DrawingLayer & { frames: Item[][] };
/** 'a--b' : drawing a held for 3, then b. '.' starts a blank, '-' holds. */
const make = (...rows: string[]): Project => {
  const p = createProject({ name: 'a', width: 100, height: 100, background: '#fff' });
  const layers = rows.map((row, n): A => {
    const frames: Item[][] = [], held: boolean[] = [];
    [...row].forEach((c, i) => {
      held.push(c === '-');
      frames.push(c === '-' ? frames[i - 1] : c === '.' ? [] : [stroke(c)]);
    });
    return { ...(p.layers[0] as DrawingLayer), id: `L${n}`, items: [], frames, held };
  });
  return { ...p, layers, activeLayerId: 'L0', anim: { count: rows[0].length, fps: 8, onion: true } };
};
const show = (p: Project, n = 0) => {
  const l = p.layers[n] as A;
  return l.frames.map((f, i) => (isHeld(l, i) ? '-' : f.map((x) => x.id).join('') || '.')).join('');
};
/** What each frame shows, holds spelled out. */
const pic = (p: Project, n = 0) => (p.layers[n] as A).frames.map((f) => f.map((x) => x.id).join('') || '.').join('');

describe('holds', () => {
  test('runs of a layer', () => {
    expect(runsOf(make('a--b.-').layers[0] as A)).toEqual([
      { start: 0, end: 3, blank: false }, { start: 3, end: 4, blank: false }, { start: 4, end: 6, blank: true }]);
    expect(runAt(make('a--b').layers[0] as A, 2)).toEqual({ start: 0, end: 3, blank: false });
  });
  test('drawing on a held frame starts a new drawing that lasts to the end of the hold', () => {
    const p = beginDrawing(make('a-----'), 'L0', 3);
    expect(show(p)).toBe('a--.--');
    const v = atFrame(p, 3);
    const q = storeFrame(appendItem(v, 'L0', stroke('b')), 3);
    expect(show(q)).toBe('a--b--');
  });
  test('beginDrawing leaves a frame that starts its own drawing alone', () => {
    const p = make('a-b');
    expect(beginDrawing(p, 'L0', 2)).toBe(p);
  });
  test('editing a held frame edits the whole drawing', () => {
    const p = make('a--b');
    const q = storeFrame(appendItem(atFrame(p, 1), 'L0', stroke('x')), 1);
    expect(show(q)).toBe('ax--b');
  });
  test('end here, delete and paste', () => {
    expect(show(endHere(make('a---b'), 'L0', 2))).toBe('a-.-b');
    expect(show(deleteRun(make('a-b-c'), 'L0', 3))).toBe('a---c');
    expect(show(deleteRun(make('a-b'), 'L0', 0))).toBe('.-b');
    expect(show(pasteRun(make('a---'), 'L0', 2, [stroke('z')]))).toBe('a-z-');
  });
  test('old drawings without holds keep every blank frame; holdBlanks converts', () => {
    const p = make('.a..b.');
    expect(pic(sanitizeAnim(p))).toBe('.a..b.');
    expect(show(holdBlanks(p, 'L0'))).toBe('.a--b-');
  });
  test('animating a still layer holds its drawing on every frame', () => {
    let p = make('a-');
    p = setAnimated(p, 'L0', false);
    expect(show(setAnimated(p, 'L0', true))).toBe('a-');
  });
});

describe('keyframes', () => {
  test('an empty keyframe shows nothing until the next keyframe, also inside a blank', () => {
    expect(show(beginDrawing(make('a----b'), 'L0', 2))).toBe('a-.--b');
    expect(show(beginDrawing(make('a.---b'), 'L0', 3))).toBe('a.-.-b');
  });
  test('sliding never swallows an empty keyframe, except the blank a layer starts with', () => {
    expect(show(slideRun(make('a-.-b-'), 'L0', 4, -9))).toBe('a-.b--');
    expect(show(slideRun(make('.--b-'), 'L0', 3, -9))).toBe('b----');
  });
  test('an empty keyframe slides too, and deleting it gives the drawing before it its time back', () => {
    expect(show(slideRun(make('a-.-b-'), 'L0', 2, 1))).toBe('a--.b-');
    expect(show(deleteRun(make('a-.-b-'), 'L0', 2))).toBe('a---b-');
  });
  test('empty keyframes survive a file', async () => {
    const { project } = await openBoilFile(await saveBoilFile(make('a-.-.-b'), new Map()));
    expect(show(project)).toBe('a-.-.-b');
  });
});

describe('whole-frame edits inside a hold', () => {
  test('a new held frame, a blank, and a copy', () => {
    expect(show(insertHold(make('a-b'), 0, 'L0'))).toBe('a--b');
    expect(show(insertHold(make('ab'), 1, 'L0'))).toBe('ab-');
    expect(pic(insertFrameAt(make('a--'), 1, null, 'L0'))).toBe('a.aa');
    expect(pic(insertFrame(make('a--'), 1, true, 'L0'))).toBe('aaaa');
  });
  test('deleting the first frame of a hold keeps the rest', () => {
    const p = deleteFrame(make('a--b'), 0);
    expect(show(p)).toBe('a-b');
  });
  test('moving a frame keeps every other frame’s picture', () => {
    expect(pic(moveFrame(make('a--b'), 3, 1))).toBe('abaa');
    expect(pic(moveFrame(make('a--b'), 0, 3))).toBe('aaba');
  });
});

describe('timing', () => {
  test('moving an edge: neighbours give way but stay', () => {
    expect(show(moveEdge(make('a--b--'), 'L0', 0, 5))).toBe('a----b');
    expect(show(moveEdge(make('a--b--'), 'L0', 0, 9))).toBe('a----b');
    expect(show(moveEdge(make('a--b--'), 'L0', 0, 1))).toBe('ab----');
    expect(show(moveEdge(make('a-.-b'), 'L0', 0, 4))).toBe('a---b');
  });
  test('the last edge: shorter leaves a blank, longer adds frames on every layer', () => {
    expect(show(moveEdge(make('a---'), 'L0', 0, 2))).toBe('a-.-');
    const p = moveEdge(make('ab', 'x-'), 'L0', 1, 4);
    expect([show(p), show(p, 1), p.anim!.count]).toEqual(['ab--', 'x---', 4]);
    expect(moveEdge(make('ab'), 'L0', 1, 9999).anim!.count).toBe(240);
  });
  test('sliding a drawing', () => {
    expect(show(slideRun(make('a--b--c'), 'L0', 3, 1))).toBe('a---b-c');
    expect(show(slideRun(make('a--b--c'), 'L0', 3, -9))).toBe('ab----c');
    expect(show(slideRun(make('a-b-'), 'L0', 0, 1))).toBe('.a' + 'b-');
    expect(show(slideRun(make('.-a-'), 'L0', 2, -2))).toBe('a---');
  });
  test('on 1s, 2s, 3s', () => {
    const p = setExposure(make('a---b-', 'x-----'), null, 2)!;
    expect([show(p), show(p, 1), p.anim!.count]).toEqual(['a-b-', 'x---', 4]);
    const q = setExposure(make('ab', 'x-'), ['L0'], 3)!;
    expect([show(q), show(q, 1)]).toEqual(['a--b--', 'x-----']);
    const r = setExposure(make('a-b-', 'x--y'), ['L0'], 1)!; // the other layer keeps its time
    expect([show(r), show(r, 1)]).toEqual(['ab--', 'x--y']);
    expect(setExposure(make('ab'.repeat(100)), null, 3)).toBeNull(); // past the frame limit
  });
  test('repeat to the end', () => {
    expect(pic(repeatToEnd(make('a-b-----'), 'L0', 7))).toBe('aabbaabb'); // b held to the end: it counts as long as a
    expect(show(repeatToEnd(make('a---'), 'L0', 0))).toBe('a---');
    expect(pic(repeatToEnd(make('a-b-....'), 'L0', 3))).toBe('aabbaabb');
  });
});

describe('playback range and onion skin', () => {
  test('range plays only its frames, in ping pong too; a stale range is clamped', () => {
    const p = make('abcdef');
    const q = { ...p, anim: { ...p.anim!, fps: 24 as const, range: [2, 4] as [number, number] } };
    expect([0, 1, 2, 3].map((v) => playFrameAt(q, v))).toEqual([2, 3, 4, 2]);
    expect([0, 1, 2, 3, 4].map((v) => playFrameAt({ ...q, anim: { ...q.anim, pingpong: true } }, v))).toEqual([2, 3, 4, 3, 2]);
    expect(playRange({ ...q, anim: { ...q.anim, range: [4, 99] } })).toEqual([4, 5]);
    expect(playRange(p)).toEqual([0, 5]);
    expect(playRange({ ...q, anim: { ...q.anim, range: [8, 9] } })).toEqual([0, 5]); // nothing of it left
  });
  test('onion skin counts drawings, skipping holds and blanks', () => {
    const l = make('a--.b--c').layers[0] as A;
    expect(onionRuns(l, 5, 2, 1)).toEqual({ before: [0], after: [7] });
    expect(onionRuns(l, 7, 2, 2)).toEqual({ before: [4, 0], after: [] });
  });
});

describe('tags and the looped part follow the drawings', () => {
  const ranged = (p: Project, a: number, b: number): Project => ({ ...p, anim: { ...p.anim!, range: [a, b] } });
  test('on 2s for every layer: a tag stays with its drawing', () => {
    const p = make('abc');
    const q = setExposure({ ...p, anim: { ...p.anim!, tags: [null, null, 'red'] } }, null, 2)!;
    expect(q.anim!.tags).toEqual([null, null, null, null, 'red', null]);
  });
  test('frames added or removed before or inside the loop move it along', () => {
    const p = ranged(make('abcdef'), 2, 4);
    expect(insertFrameAt(p, 0, null, 'L0').anim!.range).toEqual([3, 5]);
    expect(insertFrameAt(p, 3, null, 'L0').anim!.range).toEqual([2, 5]);
    expect(insertFrameAt(p, 5, null, 'L0').anim!.range).toEqual([2, 4]);
    expect(deleteFrame(p, 0).anim!.range).toEqual([1, 3]);
    expect(deleteFrame(p, 2).anim!.range).toEqual([2, 3]);
    expect(deleteFrame(p, 5).anim!.range).toEqual([2, 4]);
    expect(deleteFrame(ranged(make('ab'), 1, 1), 1).anim!.range).toBeUndefined();
  });
  test('a loop past the end is cut to fit when a file opens', () => {
    expect(sanitizeAnim(ranged(make('abcd'), 1, 9)).anim!.range).toEqual([1, 3]);
    expect(sanitizeAnim(ranged(make('abcd'), 7, 9)).anim!.range).toBeUndefined();
  });
  test('junk holds on a still layer are dropped', () => {
    const p = createProject({ name: 'a', width: 100, height: 100, background: '#fff' });
    const bad = sanitizeAnim({ ...p, layers: [{ ...p.layers[0], held: 'x' as unknown as boolean[] } as DrawingLayer] });
    expect('held' in bad.layers[0]).toBe(false);
    expect(insertHold(bad, 0, bad.activeLayerId).anim!.count).toBe(2);
  });
});

describe('saving, opening, peeling', () => {
  test('holds survive a file, held copies are not written out', async () => {
    const p = make('a---b-');
    const { project } = await openBoilFile(await saveBoilFile(p, new Map()));
    expect(show(project)).toBe('a---b-');
    const l = project.layers[0] as A;
    expect(l.frames[3]).toBe(l.frames[0]);
  });
  test('bad hold data opens: junk flags drop, short lists fit', () => {
    const p = make('ab-c');
    const l = { ...(p.layers[0] as A), held: [true, 'x', true] as unknown as boolean[] };
    expect(pic(sanitizeAnim({ ...p, layers: [l] }))).toBe('abbc');
    expect(show(sanitizeAnim({ ...p, anim: { ...p.anim!, count: 2 } }))).toBe('ab');
    const junk = sanitizeAnim({ ...p, layers: [{ ...l, held: 7 as unknown as boolean[] }] });
    expect(pic(junk)).toBe('abbc');
  });
  test('peeling tape on a held frame peels the whole hold', () => {
    const p = make('a--b');
    const items = [stroke('a'), stroke('t', 'masking'), stroke('c')];
    const l = p.layers[0] as A;
    const q = peelTape({ ...p, layers: [{ ...l, frames: [items, items, items, l.frames[3]] }] }, 'L0', 1);
    const [low, top] = q.layers as A[];
    expect(low.frames.slice(0, 3).map((f) => f.length)).toEqual([1, 1, 1]);
    expect(top.frames[0]).toBe(top.frames[2]);
    expect([top.frames[0].length > 0, top.frames[3].length]).toEqual([true, 0]);
  });
});

describe('on 1s, 2s or 3s', () => {
  const hold = (row: string) => evenHold(make(row).layers[0] as A);
  test('how long each keyframe lasts, when they all last the same', () => {
    expect([hold('abcd'), hold('a-b-c-'), hold('a--b--')]).toEqual([1, 2, 3]);
  });
  test('the last one holds to the end, however long that is', () => { expect([hold('a-b-c'), hold('a--b--c-'), hold('a-b-c-----')]).toEqual([2, 3, 2]); });
  test('0 when they differ, or with a single keyframe', () => { expect([hold('a-b--c-'), hold('ab-c'), hold('a--')]).toEqual([0, 0, 0]); });
  test('it says what was just set', () => {
    for (const k of [1, 2, 3]) expect(evenHold(setExposure(make('a---b---c---d---'), ['L0'], k)!.layers[0] as A)).toBe(k);
  });
});
