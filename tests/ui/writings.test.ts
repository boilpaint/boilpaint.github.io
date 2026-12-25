import { describe, expect, test } from 'vitest';
import { frameCount } from '../../src/model/anim';
import { createProject } from '../../src/model/project';
import type { TraceMode, TraceMotion } from '../../src/model/trace';
import { IDENTITY, type DrawingLayer, type Item, type StrokeItem } from '../../src/model/types';
import type { Written } from '../../src/model/writing';
import { keepWritings, type LineSpeed } from '../../src/ui/writings';

const stroke = (id: string, x: number, ms = 500): Written => {
  const item: StrokeItem = { id, kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: Array.from({ length: 11 }, (_v, i) => [x + i * 10, 0]).flat(), boil: { type: 'boil', strength: 50 }, seed: 9, transform: IDENTITY };
  return { item, times: Array.from({ length: 11 }, (_v, i) => (i / 10) * ms) };
};
/** An editor just big enough: a drawing with its undo steps, the frame shown, and how lines move. */
function desk(speed: LineSpeed = 'fit') {
  const p = createProject({ name: 'a', width: 400, height: 100, background: '#fff' }), id = p.layers[0].id; // 8 fps
  const s = { steps: [p], at: 0, frame: 0, mode: 'draw' as TraceMode | null, motion: 'hand' as TraceMotion, speed, pace: 2, said: '' };
  const full = () => s.steps[s.at];
  const w = keepWritings({
    project: full, frame: () => s.frame, mode: () => s.mode, motion: () => s.motion, speed: () => s.speed, setSpeed: (x) => { s.speed = x; }, pace: () => s.pace,
    commit: (next, instead) => { if (instead) s.at--; s.steps = [...s.steps.slice(0, s.at + 1), next]; s.at++; }, go: (f) => { s.frame = f; }, say: (m) => { s.said = m; }, changed: () => {},
  });
  const go = (by: number) => { s.at += by; w.undone(); };
  const frames = () => (full().layers[0] as DrawingLayer & { frames: Item[][] }).frames;
  return { s, w, id, full, frames, undo: () => go(-1), redo: () => go(1) };
}

describe('writings while drawing', () => {
  test('two seconds to write in, before anything is drawn', () => {
    const d = desk();
    d.w.again();
    expect(d.w.current()).toMatchObject({ from: 0, to: 15 });
    expect(d.w.shown()).toHaveLength(1);
    expect(d.s.at).toBe(0); // (the drawing is as it was)
  });

  test('stroke after stroke goes in the same time, one undo step each, and you stay where it is complete', () => {
    const d = desk();
    d.w.again();
    for (const x of [0, 100, 200]) d.w.add(d.id, stroke(`s${x}`, x));
    expect([d.s.at, d.s.frame, frameCount(d.full())]).toEqual([3, 15, 16]);
    expect(d.frames()[15].map((x) => x.id)).toEqual(['s0', 's100', 's200']);
    d.undo();
    expect(d.frames()[15].map((x) => x.id)).toEqual(['s0', 's100']);
    d.w.add(d.id, stroke('new', 300));
    expect(d.frames()[15].map((x) => x.id)).toEqual(['s0', 's100', 'new']);
  });

  test('a word written at its own speed is fitted by moving its end, and the next stroke fits too', () => {
    const d = desk('mine');
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 100));
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: 6 }, on: true }]);
    d.w.move(d.w.shown()[0].w, 0, 3);
    expect(d.s.speed).toBe('fit');
    expect(d.frames()[3].map((x) => x.id)).toEqual(['a', 'b']);
    d.w.add(d.id, stroke('c', 200));
    expect(d.s.frame).toBe(3);
    expect(d.frames()[3].map((x) => x.id)).toEqual(['a', 'b', 'c']);
    d.undo(); d.undo();
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: 6 } }]); // the undo brings its end back too
    d.redo();
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: 3 } }]);
  });

  test('the next word has its own time, and the first can still be moved', () => {
    const d = desk();
    d.w.again();
    d.w.add(d.id, stroke('a', 0));
    d.w.next();
    expect(d.w.current()).toMatchObject({ from: 16, to: 31 });
    d.w.add(d.id, stroke('b', 100));
    expect(frameCount(d.full())).toBe(32);
    const [one, two] = d.w.shown();
    expect([one.on, two.on]).toEqual([false, true]);
    d.w.move(one.w, 4, 7);
    expect(d.frames()[3]).toEqual([]);
    expect(d.frames()[7].map((x) => x.id)).toEqual(['a']);
    expect(d.frames()[31].map((x) => x.id)).toEqual(['a', 'b']);
    expect(d.w.current()).toMatchObject({ from: 16, to: 31 });
  });

  test('another motion lays all of it again, in place of the last step', () => {
    const d = desk();
    d.w.again();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 100, 3000));
    const was = d.frames()[7].length;
    d.s.motion = 'even';
    d.w.again();
    expect(d.s.at).toBe(2);
    expect([was, d.frames()[7].length]).toEqual([2, 1]);
  });

  test('a line at its own speed is remade when the speed changes', () => {
    const d = desk('mine');
    d.w.add(d.id, stroke('a', 0));
    expect(frameCount(d.full())).toBe(4);
    d.s.speed = 'slow'; d.w.again();
    expect([frameCount(d.full()), d.s.at, d.s.frame]).toEqual([8, 1, 7]);
    expect(d.w.shown()).toHaveLength(1);
    expect(d.w.shown()[0].w).toMatchObject({ from: 0, to: 7 });
  });

  test('off: no marks', () => {
    const d = desk();
    d.w.again(); d.w.add(d.id, stroke('a', 0));
    d.s.mode = null;
    expect(d.w.shown()).toEqual([]);
  });
});

test('lines that travel leave a faint word to go on from; lines that stay need none', () => {
  const d = desk(), seen = () => d.w.faint().map((x) => x.id);
  d.s.mode = 'travel'; d.w.again();
  expect(seen()).toEqual([]);
  d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
  expect(seen()).toEqual(['a', 'b']);
  d.undo();
  expect(seen()).toEqual(['a']);
  d.s.mode = 'draw'; d.w.again();
  expect(seen()).toEqual([]);
});

describe('letters that pop up', () => {
  const up = (d: ReturnType<typeof desk>) => d.frames().map((f) => f.map((x) => x.id).join(''));
  const pop = (pace = 2) => { const d = desk('mine'); d.s.mode = 'pop'; d.s.pace = pace; return d; };

  test('a new letter every so many frames, one undo step each; you stay where all of them are', () => {
    const d = pop();
    for (const x of ['a', 'b', 'c']) d.w.add(d.id, stroke(x, x.charCodeAt(0) * 200, 900));
    expect(up(d)).toEqual(['a', 'a', 'ab', 'ab', 'abc', 'abc']);
    expect([d.s.at, d.s.frame]).toEqual([3, 5]);
    d.undo(); d.s.frame = 3;
    d.w.add(d.id, stroke('d', 900));
    expect(up(d)).toEqual(['a', 'a', 'ab', 'ab', 'abd', 'abd']);
  });
  test('a stroke that belongs to the last letter comes with it', () => {
    const d = pop();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300)); d.w.add(d.id, stroke('c', 350));
    expect(up(d)).toEqual(['a', 'a', 'abc', 'abc']);
    expect(d.s.frame).toBe(3);
  });
  test('another pace lays the word again, in place of the last step', () => {
    const d = pop();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
    d.s.pace = 1; d.w.again();
    expect(up(d).slice(0, 2)).toEqual(['a', 'ab']);
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: 1 } }]);
    expect(d.s.at).toBe(2);
  });
  test('after another pace you are still at the end of the word, and the next letter goes on with it', () => {
    const d = pop();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
    d.s.pace = 3; d.w.again();
    expect(d.s.frame).toBe(5);
    d.w.add(d.id, stroke('c', 600));
    expect(up(d)).toEqual(['a', 'a', 'a', 'ab', 'ab', 'ab', 'abc', 'abc', 'abc']);
    d.s.frame = 1; d.s.pace = 1; d.w.again();
    expect(d.s.frame).toBe(1); // (looking at another frame, you stay there)
  });
  test('on another frame a new word begins, and the first one stays as it is', () => {
    const d = pop();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
    d.s.frame = 1;
    d.w.add(d.id, stroke('c', 600));
    expect(up(d)).toEqual(['a', 'ac', 'abc', 'abc']);
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: 3 } }, { w: { from: 1, to: 2 }, on: true }]);
  });
  test('moving its end fits the letters in evenly', () => {
    const d = pop();
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
    d.w.move(d.w.shown()[0].w, 0, 7);
    expect(d.s.speed).toBe('fit');
    expect(up(d)).toEqual(['a', 'a', 'a', 'a', 'ab', 'ab', 'ab', 'ab']);
  });
  test('a word that drew itself pops up instead, and draws itself again as fast as it was written', () => {
    const d = desk('mine');
    d.w.add(d.id, stroke('a', 0)); d.w.add(d.id, stroke('b', 300));
    const drawn = d.frames().length;
    d.s.mode = 'pop'; d.w.again();
    expect(up(d).slice(0, 4)).toEqual(['a', 'a', 'ab', 'ab']);
    d.s.mode = 'draw'; d.w.again();
    expect(d.w.shown()).toMatchObject([{ w: { from: 0, to: drawn - 1 } }]);
    expect(d.frames().map((f) => f.length)).toEqual([1, 1, 1, 2, 2, 2, 2]);
  });
});
