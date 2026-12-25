import { describe, expect, test, vi } from 'vitest';
import { Follower, unpainted, type FollowAsk, type Followed } from '../../src/render/follower';
import type { Hand } from '../../src/render/hand';
import { IDENTITY, type Mat2D, type StrokeItem } from '../../src/model/types';

const line = (points: number[], more: Partial<StrokeItem> = {}): StrokeItem => ({ id: 's', transform: IDENTITY, kind: 'stroke', brush: 'acrylic', color: '#000', size: 40, opacity: 1, points, boil: { type: 'boil', strength: 50 }, seed: 1, ...more });
const view: Mat2D = [0.5, 0, 0, 0.5, 10, 20], zoomed: Mat2D = [1, 0, 0, 1, 0, 0];
const done: Followed = { pic: {} as ImageBitmap, box: [0, 0, 5, 5] };
const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

/** A hand that notes what it is asked (as it was then), and answers when told to. */
function helper() {
  const asked: FollowAsk[] = [], answers: ((a: Followed | null) => void)[] = [];
  const hand = { ask: (q: FollowAsk) => new Promise((answer) => { asked.push(structuredClone(q)); answers.push(answer); }) } as unknown as Hand;
  return { hand, asked, answer: async (a: Followed | null = done) => { answers.shift()!(a); await settle(); } };
}

describe('Follower: a stroke painted beside the app while the pen is down', () => {
  test('first the stroke as far as it is, then only what was added to it', async () => {
    const h = helper(), look = line([0, 0, 5, 5]), got = vi.fn(), f = new Follower(h.hand, look, got);
    f.follow(view, 100, 200, []);
    expect(h.asked[0]).toMatchObject({ kind: 'follow', look: { brush: 'acrylic', points: [0, 0, 5, 5] }, view, w: 100, h: 200, ahead: [] });
    await h.answer();
    expect(got.mock.calls).toEqual([[done, view, 100, 200]]);
    look.points.push(9, 9, 12, 12);
    f.follow(view, 100, 200, []);
    expect(h.asked[1].look).toBeUndefined();
    expect(h.asked[1].add).toEqual({ points: [9, 9, 12, 12] });
    expect(h.asked[1].stroke).toBe(h.asked[0].stroke);
  });

  test('one question at a time: what comes meanwhile goes with the next one', async () => {
    const h = helper(), look = line([0, 0]), f = new Follower(h.hand, look, () => {});
    f.follow(view, 100, 200, []);
    look.points.push(1, 1);
    f.follow(view, 100, 200, []);
    look.points.push(2, 2);
    f.follow(view, 100, 200, []);
    expect(h.asked.length).toBe(1);
    await h.answer();
    f.follow(view, 100, 200, []);
    expect(h.asked.length).toBe(2);
    expect(h.asked[1].add).toEqual({ points: [1, 1, 2, 2] });
  });

  test('pressure goes along, point by point', async () => {
    const h = helper(), look = line([0, 0], { w: [0.5], a: [1] }), f = new Follower(h.hand, look, () => {});
    f.follow(view, 100, 200, []);
    await h.answer();
    look.points.push(1, 1); look.w!.push(0.7); look.a!.push(0.9);
    f.follow(view, 100, 200, []);
    expect(h.asked[1].add).toEqual({ points: [1, 1], w: [0.7], a: [0.9] });
  });

  test('with nothing new, nothing is asked', async () => {
    const h = helper(), f = new Follower(h.hand, line([0, 0]), () => {});
    f.follow(view, 100, 200, []);
    await h.answer();
    f.follow(view, 100, 200, []);
    expect(h.asked.length).toBe(1);
  });

  test('where the pen is expected goes along, and is taken back once it stops', async () => {
    const h = helper(), f = new Follower(h.hand, line([0, 0]), () => {});
    f.follow(view, 100, 200, [3, 3]);
    expect(h.asked[0].ahead).toEqual([3, 3]);
    await h.answer();
    f.follow(view, 100, 200, []);
    expect(h.asked[1]).toMatchObject({ ahead: [], add: { points: [] } });
  });

  test('another view, or size, is asked for without new points', async () => {
    const h = helper(), f = new Follower(h.hand, line([0, 0]), () => {});
    f.follow(view, 100, 200, []);
    await h.answer();
    f.follow(zoomed, 100, 200, []);
    expect(h.asked[1].view).toEqual(zoomed);
    await h.answer();
    f.follow(zoomed, 300, 200, []);
    expect(h.asked[2].w).toBe(300);
  });

  test('it knows how much of the stroke has been painted', async () => {
    const h = helper(), look = line([0, 0, 1, 1]), f = new Follower(h.hand, look, () => {});
    f.follow(view, 100, 200, []);
    look.points.push(2, 2);
    expect(f.painted).toBe(0);
    await h.answer();
    expect(f.painted).toBe(2);
  });

  test('when it cannot be painted there, it says so once and asks no more', async () => {
    const h = helper(), look = line([0, 0]), got = vi.fn(), f = new Follower(h.hand, look, got);
    f.follow(view, 100, 200, []);
    await h.answer(null);
    expect(f.lost).toBe(true);
    expect(got.mock.calls).toEqual([[null, view, 100, 200]]);
    look.points.push(1, 1);
    f.follow(view, 100, 200, []);
    expect(h.asked.length).toBe(1);
  });

  test('each stroke is one of its own', () => {
    const h = helper();
    new Follower(h.hand, line([0, 0]), () => {}).follow(view, 1, 1, []);
    new Follower(h.hand, line([0, 0]), () => {}).follow(view, 1, 1, []);
    expect(h.asked[0].stroke).not.toBe(h.asked[1].stroke);
  });
});

describe('unpainted: the end of a stroke that is still to be painted', () => {
  const pts = [0, 0, 10, 0, 20, 0, 30, 0];

  test('it goes on from the last point that is painted', () => {
    expect(unpainted(pts, 3, 0)).toEqual([20, 0, 30, 0]);
  });
  test('or from a bit before it, so that the paint lies over where they meet', () => {
    expect(unpainted(pts, 3, 10)).toEqual([10, 0, 20, 0, 30, 0]);
    expect(unpainted(pts, 3, 11)).toEqual([0, 0, 10, 0, 20, 0, 30, 0]);
    expect(unpainted(pts, 3, 999)).toEqual(pts);
  });
  test('with nothing painted yet it is all of it', () => {
    expect(unpainted(pts, 0, 10)).toEqual(pts);
    expect(unpainted([5, 5], 0, 10)).toEqual([5, 5]);
  });
  test('once all is painted there is nothing', () => {
    expect(unpainted(pts, 4, 10)).toEqual([]);
    expect(unpainted([], 0, 10)).toEqual([]);
  });
});
