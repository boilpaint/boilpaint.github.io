import { describe, expect, test } from 'vitest';
import { splitRuns, type Run } from '../../src/model/runs';
import { IDENTITY, type BoilSetting, type EraseItem, type Item, type StrokeItem } from '../../src/model/types';
import { opTokens, runCacheKey, wayToPaint, type RunPic } from '../../src/render/raster';

const boil: BoilSetting = { type: 'boil', strength: 50 }, none = { get: () => undefined }, W = 1000, H = 1000;
/** A short line from x, y on. */
const s = (id: string, x: number, y: number): StrokeItem => ({ id, transform: IDENTITY, kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points: [x, y, x + 20, y + 20], boil, seed: 1 });
const run = (items: Item[]): Run => splitRuns(items, 3)[0];
/** The pictures of runs with these items. */
const pics = (...of: Item[][]) => new Map(of.map((items): [string, RunPic] => { const r = run(items); return [runCacheKey(r, none), { run: r.key, tokens: opTokens(r, none), ops: r.ops }]; }));
const key = (items: Item[]) => runCacheKey(run(items), none);
const way = (have: ReadonlyMap<string, RunPic>, items: Item[], taken: string[] = []) => { const r = run(items); return wayToPaint(have, r, opTokens(r, none), (k) => taken.includes(k), W, H); };
const ids = (w: { ops: readonly { id: string }[] }) => w.ops.map((o) => o.id);

const a = s('a', 100, 100), b = s('b', 110, 110), c = s('c', 500, 500), d = s('d', 505, 505), far = s('far', 900, 100);

describe('how a run gets its picture', () => {
  test('without one to go on from, all of it is painted', () => {
    const w = way(new Map(), [a, b]);
    expect(w.from).toBeNull();
    expect(ids(w)).toEqual(['a', 'b']);
  });

  test('new lines at the end are painted on top', () => {
    const w = way(pics([a, b]), [a, b, c]);
    expect(w).toMatchObject({ from: key([a, b]) });
    expect(ids(w)).toEqual(['c']);
    expect(w.box).toBeUndefined();
  });

  test('when a line goes, only its box is painted again, with the lines that reach into it, in order', () => {
    const w = way(pics([a, c, b, far, d]), [a, c, b, far]);
    expect(w.from).toBe(key([a, c, b, far, d]));
    expect(ids(w)).toEqual(['c']);
    const [x0, y0, x1, y1] = w.box!;
    expect(x0 <= 503 && y0 <= 503 && x1 >= 527 && y1 >= 527).toBe(true);
    expect(x0 >= 480 && y0 >= 480 && x1 <= 550 && y1 <= 550).toBe(true);
    expect(ids(way(pics([a, c, b, far, d]), [a, c, far, d]))).toEqual(['a']);
  });

  test('a line that moved: where it was and where it is', () => {
    const now = s('a', 300, 100), w = way(pics([a, b, c]), [now, b, c]);
    expect(ids(w)).toEqual(['a', 'b']);
    expect(w.box![0]).toBeLessThanOrEqual(98);
    expect(w.box![2]).toBeGreaterThanOrEqual(322);
  });

  test('an erase that is undone brings back what was under it', () => {
    const e: EraseItem = { id: 'e', transform: IDENTITY, kind: 'erase', size: 30, points: [510, 510, 520, 520] };
    const w = way(pics([a, c, d, e]), [a, c, d]);
    expect(ids(w)).toEqual(['c', 'd']);
    expect(w.box![2] - w.box![0]).toBeLessThan(60);
  });

  test('lines in another order: all of it', () => {
    expect(way(pics([a, b, c]), [c, b, a])).toMatchObject({ from: null, ops: [c, b, a] });
  });

  test('it goes on from the picture most like it, never from one that another run shows', () => {
    const have = pics([a], [c, d, far], [c, d]);
    expect(way(have, [d, far]).from).toBe(key([c, d, far]));
    expect(way(have, [d, far], [key([c, d, far])]).from).toBe(key([c, d]));
    expect(way(have, [b]).from).toBeNull(); // nothing alike
  });

  test('a change outside the page paints nothing', () => {
    const out = s('out', -500, -500), w = way(pics([a, out, b]), [a, b]);
    expect(w).toMatchObject({ from: key([a, out, b]), ops: [], box: null });
  });
});
