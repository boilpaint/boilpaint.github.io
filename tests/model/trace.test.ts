import { describe, expect, test } from 'vitest';
import { cutStroke, TRACE_MOTIONS, traceStroke, type TraceMotion } from '../../src/model/trace';
import { frameCount, insertHold } from '../../src/model/anim';
import { beginDrawing } from '../../src/model/cels';
import { appendItem, createProject } from '../../src/model/project';
import { IDENTITY, type DrawingLayer, type Item, type Project, type StrokeItem } from '../../src/model/types';

/** A straight line, one point every 10 px. */
const line = (n = 11): StrokeItem => ({
  id: 'line', kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: Array.from({ length: n }, (_, i) => [i * 10, 0]).flat(),
  w: Array.from({ length: n }, (_, i) => i / (n - 1)), boil: { type: 'boil', strength: 50 }, seed: 9, transform: IDENTITY,
});
const even = (ms: number, n = 11) => Array.from({ length: n }, (_, i) => 5000 + (i / (n - 1)) * ms);
const blank = (): Project => createProject({ name: 'a', width: 200, height: 100, background: '#fff' }); // 8 fps
const layer = (p: Project) => p.layers[0] as DrawingLayer & { frames: Item[][] };
/** From..to in x of the last item on each frame, '.' when empty. */
const spans = (p: Project) => layer(p).frames.map((f) => { const s = f.at(-1) as StrokeItem | undefined; return s ? `${Math.round(s.points[0])}-${Math.round(s.points.at(-2)!)}` : '.'; });
const id = (p: Project) => p.layers[0].id;

describe('lines that animate along the stroke', () => {
  test('a cut keeps the seed and interpolates its ends and pressure', () => {
    const c = cutStroke(line(), 1.5, 3.25);
    expect(c.points).toEqual([15, 0, 20, 0, 30, 0, 32.5, 0]);
    expect(c.w!.map((v) => +v.toFixed(3))).toEqual([0.15, 0.2, 0.3, 0.325]);
    expect(c.seed).toBe(9);
    expect(c.id).not.toBe('line');
  });
  test('it draws itself in the time it took and adds the frames it needs', () => {
    const p = blank(), r = traceStroke(p, id(p), line(), even(500), 0, 'draw', 'mine')!;
    expect(frameCount(r.project)).toBe(4);
    expect(spans(r.project)).toEqual(['0-25', '0-50', '0-75', '0-100']);
    expect(r.end).toBe(3);
  });
  test('it speeds up and slows down where the pen did', () => {
    const p = blank(), t = even(500).map((_, i) => (i <= 5 ? i * 75 : 375 + (i - 5) * 25)); // slow first half, quick second
    expect(spans(traceStroke(p, id(p), line(), t, 0, 'draw', 'mine')!.project)).toEqual(['0-17', '0-33', '0-50', '0-100']);
  });
  test('speeds: slower, faster, never under three frames, and over the whole animation', () => {
    const p = blank(), n = (s: 'slow' | 'fast', ms: number) => frameCount(traceStroke(p, id(p), line(), even(ms), 0, 'draw', s)!.project);
    expect([n('slow', 1000), n('fast', 1000), n('fast', 100)]).toEqual([16, 4, 3]);
    let q = blank();
    for (let i = 0; i < 9; i++) q = insertHold(q, i, id(q));
    const r = traceStroke(q, id(q), line(), even(300), 6, 'draw', 'whole')!;
    expect(frameCount(r.project)).toBe(10);
    expect(spans(r.project)[0]).toBe('0-10');
    expect(spans(r.project)[9]).toBe('0-100');
  });
  test('a travelling line runs along, leaves, and does not hold on when the animation grows', () => {
    const p = blank(), r = traceStroke(p, id(p), line(), even(500), 0, 'travel', 'mine')!;
    const s = spans(r.project);
    expect(s.at(-1)).toBe('.');
    expect(r.end).toBe(s.length - 2);
    for (const x of s.slice(0, -1)) { const [a, b] = x.split('-').map(Number); expect(b - a).toBeGreaterThan(0); expect(b - a).toBeLessThanOrEqual(31); }
    const more = traceStroke(r.project, id(p), line(), even(500), r.end + 1, 'travel', 'mine')!.project;
    expect(layer(more).frames.every((f) => f.length <= 1)).toBe(true);
  });
  test('the next stroke goes on from there and the first stays', () => {
    const p = blank(), a = traceStroke(p, id(p), line(), even(500), 0, 'draw', 'mine')!;
    const b = traceStroke(a.project, id(p), { ...line(), id: 'two' }, even(500), a.end, 'draw', 'mine')!;
    expect(layer(b.project).frames.map((f) => f.length)).toEqual([1, 1, 1, 2, 2, 2, 2]);
    expect(layer(b.project).frames[6].map((x) => x.id)).toEqual(['line', 'two']);
  });
  test('ink already on a still layer stays under it on every frame', () => {
    let p = blank();
    p = appendItem(p, id(p), { ...line(), id: 'old' });
    const r = traceStroke(p, id(p), line(), even(500), 0, 'draw', 'mine')!.project;
    expect(layer(r).frames.every((f) => f[0].id === 'old' && f.length === 2)).toBe(true);
  });
  test('afterwards the line holds as one drawing, until an empty keyframe', () => {
    let p = blank();
    p = appendItem(p, id(p), { ...line(), id: 'old' });
    for (let i = 0; i < 11; i++) p = insertHold(p, i, id(p));
    p = beginDrawing(p, id(p), 8);
    const l = layer(traceStroke(p, id(p), line(), even(500), 0, 'draw', 'mine')!.project);
    expect(l.frames.map((f) => f.length)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 0, 0, 0, 0]);
    expect(l.frames[7]).toBe(l.frames[3]);
    expect(l.held).toEqual([false, false, false, false, true, true, true, true, false, true, true, true]);
  });
  test('motions: even ignores how the pen moved, easing starts or ends slowly', () => {
    const p = blank(), t = even(500).map((_, i) => (i <= 5 ? i * 75 : 375 + (i - 5) * 25));
    const at = (m: TraceMotion) => spans(traceStroke(p, id(p), line(), t, 0, 'draw', 'mine', m)!.project);
    expect(at('even')).toEqual(['0-25', '0-50', '0-75', '0-100']);
    expect(at('in')).toEqual(['0-6', '0-25', '0-56', '0-100']);
    expect(at('out')).toEqual(['0-44', '0-75', '0-94', '0-100']);
    expect(at('inout')).toEqual(['0-13', '0-50', '0-88', '0-100']);
  });
  test('even goes by distance, not by how many points the pen left', () => {
    const p = blank(), it = { ...line(), w: undefined, points: [0, 0, 1, 0, 2, 0, 3, 0, 4, 0, 100, 0] };
    expect(spans(traceStroke(p, id(p), it, even(500, 6), 0, 'draw', 'mine', 'even')!.project)).toEqual(['0-25', '0-50', '0-75', '0-100']);
  });
  test('every motion travels forward, always showing some line, and leaves', () => {
    for (const m of TRACE_MOTIONS) {
      const p = blank(), s = spans(traceStroke(p, id(p), line(), even(1000), 0, 'travel', 'mine', m)!.project);
      const ends = s.slice(0, -1).map((x) => +x.split('-')[1]);
      expect(ends).toEqual([...ends].sort((a, b) => a - b));
      expect(s.slice(0, -1)).not.toContain('.');
      expect(s.at(-1)).toBe('.');
    }
  });
  test('a dot appears at once, and nothing runs past the frame limit', () => {
    const p = blank(), dot = { ...line(1), w: undefined };
    expect(frameCount(traceStroke(p, id(p), dot, [5000], 0, 'draw', 'mine')!.project)).toBe(1);
    const r = traceStroke(p, id(p), line(), even(60_000), 0, 'draw', 'mine')!;
    expect([frameCount(r.project), r.cut, r.end]).toEqual([240, true, 239]);
    expect(traceStroke(r.project, id(p), line(), even(500), 239, 'travel', 'mine')!.end).toBe(239);
  });
});
