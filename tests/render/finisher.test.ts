import { describe, expect, test, vi } from 'vitest';
import { Finisher, type Finished } from '../../src/render/finisher';
import type { Hand } from '../../src/render/hand';
import { splitRuns, type RunOp } from '../../src/model/runs';
import { IDENTITY, type BrushId, type StrokeItem } from '../../src/model/types';

const s = (id: string, brush: BrushId = 'torn', more: Partial<StrokeItem> = {}): StrokeItem => ({ id, transform: IDENTITY, kind: 'stroke', brush, color: '#000', size: 4, opacity: 1, points: [0, 0, 9, 9], boil: { type: 'boil', strength: 50 }, seed: 1, ...more });
const halves = splitRuns([s('t', 'torn2', { inside: { fill: 'color', opacity: 1, blend: 'multiply' } } as Partial<StrokeItem>)], 3).flatMap((r) => r.ops);
const done = (n: number): Finished => ({ pic: { width: n } as ImageBitmap, box: [0, 0, n, n] });

/** A hand that notes what it is asked, and answers when told to. */
function helper(broken = false) {
  const asked: { q: { ops: RunOp[]; w: number; h: number }; answer: (a: (Finished | null)[] | null) => void }[] = [];
  const hand = { broken, ask: (q: { ops: RunOp[]; w: number; h: number }) => new Promise((answer) => { asked.push({ q, answer }); }) } as unknown as Hand;
  return { hand, asked };
}

describe('Finisher', () => {
  test('each piece is painted at the size of the drawing, and is given to the app when it is done', async () => {
    const { hand, asked } = helper(), got = vi.fn(), f = new Finisher(hand, got), a = s('a'), b = s('b');
    expect(f.paint([a, b], 1080, 1920)).toBe(true);
    expect(asked.map((x) => x.q)).toEqual([{ kind: 'finish', ops: [a], w: 1080, h: 1920 }, { kind: 'finish', ops: [b], w: 1080, h: 1920 }]);
    expect(got).not.toHaveBeenCalled();
    asked[0].answer([done(1)]);
    await Promise.resolve(); await Promise.resolve();
    expect(got.mock.calls).toEqual([[a, done(1)]]);
  });

  test('the two halves of a torn piece go together: they are cut from the same one', () => {
    const { hand, asked } = helper(), a = s('a');
    new Finisher(hand, () => {}).paint([a, ...halves], 10, 10);
    expect(asked.map((x) => x.q.ops)).toEqual([[a], halves]);
  });

  test('what is being painted is not asked for twice; once done it can be', async () => {
    const { hand, asked } = helper(), f = new Finisher(hand, () => {}), a = s('a'), b = s('b');
    f.paint([a], 10, 10);
    expect(f.paint([a, b], 10, 10)).toBe(true);
    expect(asked.map((x) => x.q.ops)).toEqual([[a], [b]]);
    asked[0].answer([done(1)]);
    await Promise.resolve(); await Promise.resolve();
    f.paint([a], 10, 10);
    expect(asked.length).toBe(3);
  });

  test('what could not be painted is said too, so that nothing waits for it', async () => {
    const { hand, asked } = helper(), got = vi.fn(), f = new Finisher(hand, got);
    f.paint(halves, 10, 10);
    asked[0].answer(null);
    await Promise.resolve(); await Promise.resolve();
    expect(got.mock.calls).toEqual(halves.map((o) => [o, null]));
  });

  test('with nobody to paint, nothing is promised', () => {
    const { hand, asked } = helper(true);
    expect(new Finisher(hand, () => {}).paint([s('a')], 10, 10)).toBe(false);
    expect(asked).toEqual([]);
  });
});
