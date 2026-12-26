import { describe, expect, test } from 'vitest';
import { MAX_ANIM_FRAMES, frameCount, insertHold } from '../../src/model/anim';
import { beginDrawing, isHeld } from '../../src/model/cels';
import { appendItem, createProject } from '../../src/model/project';
import { traceStroke } from '../../src/model/trace';
import { layingIn, layWriting, newWriting, noteStroke, strokesIn, writingIn, type Writing, type Written } from '../../src/model/writing';
import { IDENTITY, type DrawingLayer, type Item, type Project, type StrokeItem } from '../../src/model/types';

/** A straight line of `len` px from x, one point every 10 px. */
const line = (id: string, x = 0, len = 100): StrokeItem => ({
  id, kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: Array.from({ length: len / 10 + 1 }, (_v, i) => [x + i * 10, 0]).flat(), boil: { type: 'boil', strength: 50 }, seed: 9, transform: IDENTITY,
});
const took = (it: StrokeItem, ms: number): Written => { const n = it.points.length / 2; return { item: it, times: Array.from({ length: n }, (_v, i) => 5000 + (i / Math.max(1, n - 1)) * ms) }; };
/** A drawing of so many frames, with `under` on all of them. */
const blank = (frames = 1, under?: StrokeItem): Project => { let p = createProject({ name: 'a', width: 400, height: 100, background: '#fff' }); if (under) p = appendItem(p, p.layers[0].id, under); for (let i = 1; i < frames; i++) p = insertHold(p, i - 1, p.layers[0].id); return p; };
const id = (p: Project) => p.layers[0].id;
const layer = (p: Project) => p.layers[0] as DrawingLayer & { frames: Item[][] };
/** What shows on each frame: from-to in x of each item, '.' for nothing. */
const shown = (p: Project) => layer(p).frames.map((f) => f.map((s) => `${Math.round((s as StrokeItem).points[0])}-${Math.round((s as StrokeItem).points.at(-2)!)}`).join(' ') || '.');
const lay = (p: Project, w: Writing, add?: Written, motion: 'hand' | 'even' = 'hand', mode: 'draw' | 'travel' | 'pop' = 'draw') => layWriting(p, id(p), w, mode, motion, add)!;

describe('a writing between two frames', () => {
  const a = took(line('a'), 500), b = took(line('b', 200), 500);

  test('one stroke takes all of the time there is, however long it took', () => {
    const r = lay(blank(), newWriting(2, 5), a);
    expect(frameCount(r.project)).toBe(6);
    expect(shown(r.project)).toEqual(['.', '.', '0-25', '0-50', '0-75', '0-100']);
  });

  test('the next stroke fits in the same time: all of it goes faster, nothing gets longer', () => {
    const one = lay(blank(), newWriting(2, 5), a), two = lay(one.project, one.writing, b);
    expect(frameCount(two.project)).toBe(6);
    expect(shown(two.project)).toEqual(['.', '.', '0-50', '0-100', '0-100 200-250', '0-100 200-300']);
    const three = lay(two.project, two.writing, took(line('c', 300, 50), 1000));
    expect(shown(three.project).at(-1)).toBe('0-100 200-300 300-350');
    expect(shown(three.project)[3]).toBe('0-100 200-300'); // the slow last one gets half of the time
  });

  test('moving the end speeds it up or slows it down, and what follows holds as one drawing again', () => {
    const w = lay(blank(8), newWriting(0, 5), a), short = lay(w.project, { ...w.writing, from: 1, to: 2 });
    expect(shown(short.project)).toEqual(['.', '0-50', '0-100', '0-100', '0-100', '0-100', '0-100', '0-100']);
    expect([3, 4, 5, 6, 7].map((f) => isHeld(layer(short.project), f))).toEqual([true, true, true, true, true]);
    const long = lay(short.project, { ...short.writing, from: 0, to: 9 });
    expect(frameCount(long.project)).toBe(10);
    expect(shown(long.project)[4]).toBe('0-50');
    expect(shown(long.project)[9]).toBe('0-100');
  });

  test('at one speed all along, a long stroke takes longer than a short one', () => {
    const w = lay(blank(), newWriting(0, 3), took(line('a', 0, 300), 100), 'even'), r = lay(w.project, w.writing, took(line('b', 310, 100), 900), 'even');
    expect(shown(r.project)).toEqual(['0-100', '0-200', '0-300', '0-300 310-410']);
  });

  test('more strokes than frames: the last frame has all of them', () => {
    let r = lay(blank(), newWriting(0, 1), a);
    for (let i = 0; i < 5; i++) r = lay(r.project, r.writing, took(line(`s${i}`, i * 10, 10), 200));
    expect(layer(r.project).frames[1].map((x) => x.id)).toEqual(['a', 's0', 's1', 's2', 's3', 's4']);
    expect(frameCount(r.project)).toBe(2);
  });

  test('a dot has its turn too', () => {
    const w = lay(blank(), newWriting(0, 3), a), r = lay(w.project, w.writing, { item: { ...line('i'), points: [150, 0] }, times: [9000] });
    expect(layer(r.project).frames[3].map((x) => x.id)).toEqual(['a', 'i']);
    expect(layer(r.project).frames[2]).toHaveLength(1);
  });

  test('other ink stays over or under it as it was, and a new stroke goes on top', () => {
    const p = blank(4, line('under'));
    const w = lay(p, newWriting(0, 3), a), l = layer(w.project);
    const rub = { ...line('rub'), kind: 'erase' } as unknown as Item;
    const edited: Project = { ...w.project, layers: [{ ...l, frames: l.frames.map((f, i) => (i === 3 ? [...f, rub] : f)) }] };
    const r = lay(edited, w.writing, b);
    expect(layer(r.project).frames.map((f) => f[0].id)).toEqual(['under', 'under', 'under', 'under']);
    expect(layer(r.project).frames[3].map((x) => x.id)).toEqual(['under', 'a', 'rub', 'b']);
    const again = lay(r.project, { ...r.writing, from: 1 });
    expect(layer(again.project).frames[3].map((x) => x.id)).toEqual(['under', 'a', 'rub', 'b']);
  });

  test('a stroke that was taken back stays away', () => {
    const one = lay(blank(), newWriting(0, 3), a), two = lay(one.project, one.writing, b);
    const r = lay(one.project, two.writing, took(line('c', 300), 500)); // (undo went back to `one`)
    expect(layer(r.project).frames[3].map((x) => x.id)).toEqual(['a', 'c']);
    expect(strokesIn(r.project, r.writing).map((s) => s.item.id)).toEqual(['a', 'c']);
  });

  test('a drawing of its own after the end is left alone, and an empty one ends it', () => {
    const q = blank(8, line('under')), p = beginDrawing(q, id(q), 6);
    const r = lay(p, newWriting(0, 2), a);
    expect(layer(r.project).frames[5].map((x) => x.id)).toEqual(['under', 'a']);
    expect(layer(r.project).frames[6]).toEqual([]);
  });

  test('travelling, one piece runs along the whole word and is gone after it', () => {
    let r = lay(blank(), newWriting(0, 7), a, 'even', 'travel');
    r = lay(r.project, r.writing, b, 'even', 'travel');
    const s = shown(r.project);
    expect(s).toHaveLength(9);
    expect(s[8]).toBe('.');
    expect(s.some((x) => x.includes(' '))).toBe(true); // it is on both strokes at once
    for (const x of s.slice(0, 8)) expect(x.split(' ').reduce((n, q) => n + Number(q.split('-')[1]) - Number(q.split('-')[0]), 0)).toBeLessThanOrEqual(61);
  });

  test('its start and end go back with an undo', () => {
    const one = lay(blank(8), newWriting(0, 3), a), two = lay(one.project, { ...one.writing, from: 2, to: 6 });
    expect(writingIn(two.project, two.writing)).toMatchObject({ from: 2, to: 6 });
    expect(writingIn(one.project, two.writing)).toMatchObject({ from: 0, to: 3 });
  });

  test('changed by hand, or with frames put in between, it is left alone: the next stroke starts a new one', () => {
    const w = lay(blank(), newWriting(0, 3), a), l = layer(w.project);
    const moved: Project = { ...w.project, layers: [{ ...l, frames: l.frames.map((f, i) => (i === 1 ? f.map((x) => ({ ...x, seed: 1 })) : f)) }] };
    expect(layingIn(moved, w.writing)).toBeNull();
    expect(layingIn(insertHold(w.project, 0, id(w.project)), w.writing)).toBeNull();
    expect(layingIn(insertHold(w.project, 3, id(w.project)), w.writing)).not.toBeNull(); // (longer at the end is fine)
    const r = lay(moved, w.writing, b);
    expect(strokesIn(r.project, r.writing).map((s) => s.item.id)).toEqual(['b']);
    expect(layer(r.project).frames[3].map((x) => x.id)).toEqual(['a', 'b']);
  });

  test('strokes drawn at their own speed one after the other are one writing, that can be fitted afterwards', () => {
    const p = blank(), one = traceStroke(p, id(p), a.item, a.times, 0, 'draw', 'mine')!;
    const w1 = noteStroke(null, p, one.project, id(p), a, 0, one.end);
    const two = traceStroke(one.project, id(p), b.item, b.times, one.end, 'draw', 'mine')!;
    const w2 = noteStroke(w1, one.project, two.project, id(p), b, one.end, two.end);
    expect(w2).toMatchObject({ from: 0, to: 6 });
    expect(strokesIn(two.project, w2)).toHaveLength(2);
    expect(strokesIn(one.project, w2)).toHaveLength(1); // (after an undo)
    const fit = lay(two.project, { ...w2, to: 3 });
    expect(shown(fit.project)).toEqual(['0-50', '0-100', '0-100 200-250', '0-100 200-300', '0-100 200-300', '0-100 200-300', '0-100 200-300']);
    expect([4, 5, 6].map((f) => isHeld(layer(fit.project), f))).toEqual([true, true, true]);
  });

  test('a stroke that starts somewhere else is a writing of its own', () => {
    const p = blank(20), one = traceStroke(p, id(p), a.item, a.times, 0, 'draw', 'mine')!, w1 = noteStroke(null, p, one.project, id(p), a, 0, one.end);
    const two = traceStroke(one.project, id(p), b.item, b.times, 10, 'draw', 'mine')!, w2 = noteStroke(w1, one.project, two.project, id(p), b, 10, two.end);
    expect(w2.from).toBe(10);
    expect(strokesIn(two.project, w2).map((s) => s.item.id)).toEqual(['b']);
    const fit = lay(two.project, { ...w2, from: 8 });
    expect(shown(fit.project).slice(0, 8)).toEqual(shown(one.project).slice(0, 8)); // the first one stays as it is
  });

  test('it never runs past the longest animation there can be', () => {
    const r = lay(blank(), newWriting(MAX_ANIM_FRAMES - 2, MAX_ANIM_FRAMES + 50), a);
    expect(frameCount(r.project)).toBe(MAX_ANIM_FRAMES);
    expect(r.writing.to).toBe(MAX_ANIM_FRAMES - 1);
  });
});

describe('letters that pop up', () => {
  const pop = (p: Project, w: Writing, add?: Written) => lay(p, w, add, 'hand', 'pop');
  const word = (n: number, w: Writing, frames = 1) => { let r = { project: blank(frames), writing: w }; for (let i = 0; i < n; i++) r = pop(r.project, r.writing, took(line(`s${i}`, i * 200), 300 + i * 500)); return r; };

  test('each comes whole, evenly from the first frame on, and stays', () => {
    expect(shown(word(3, newWriting(2, 7)).project)).toEqual(['.', '.', '0-100', '0-100', '0-100 200-300', '0-100 200-300', '0-100 200-300 400-500', '0-100 200-300 400-500']);
  });
  test('between two letters nothing is drawn anew: one keyframe for each', () => {
    const l = layer(word(3, newWriting(0, 5), 8).project);
    expect(l.frames.map((_, f) => isHeld(l, f))).toEqual([false, true, false, true, false, true, true, true]);
  });
  test('more letters than frames: some come together, and all are there at the end', () => {
    expect(shown(word(5, newWriting(0, 1)).project)).toEqual(['0-100 200-300 400-500', '0-100 200-300 400-500 600-700 800-900']);
  });
  test('the same word can draw itself instead, and pop up again', () => {
    const r = word(2, newWriting(0, 3)), drawn = lay(r.project, r.writing), back = pop(drawn.project, drawn.writing);
    expect(shown(drawn.project)[0]).not.toBe('0-100');
    expect(shown(back.project)).toEqual(['0-100', '0-100', '0-100 200-300', '0-100 200-300']);
    const l = layer(back.project);
    expect(l.frames.map((_, f) => isHeld(l, f))).toEqual([false, true, false, true]);
  });
  test('other keyframes under them stay', () => {
    let q = blank(4, line('u', 0, 50));
    q = beginDrawing(q, id(q), 1);
    const r = pop(q, newWriting(0, 3), took(line('a', 200), 500));
    expect(shown(r.project)).toEqual(['0-50 200-300', '200-300', '200-300', '200-300']);
  });
});
