import { describe, expect, test, vi } from 'vitest';
import { mul } from '../../src/model/geometry';
import type { Mat2D } from '../../src/model/types';
import { frameFor, MovingPicture, placeAt } from '../../src/ui/moving-picture';

const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
const through = (m: Mat2D, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

describe('the selected pieces as one picture', () => {
  test('it is as big as they are on the screen, on whole pixels', () => {
    expect(frameFor([10.4, 20.2, 110.7, 60.1])).toEqual({ x: 10, y: 20, w: 101, h: 41, k: 1 });
  });

  test('something huge (zoomed far in) gets a smaller picture, all of it still in there', () => {
    const f = frameFor([0, 0, 20000, 1000]);
    expect(f.k).toBeLessThan(1);
    expect(f.w).toBeLessThanOrEqual(4096);
    expect(f.w).toBeGreaterThanOrEqual(Math.floor(20000 * f.k));
    const g = frameFor([-5000, -5000, 5000, 5000]);
    expect(g.w * g.h).toBeLessThanOrEqual(8.4e6);
    expect(g.x).toBe(-5000);
  });

  test('where it was made it lies pixel on pixel', () => {
    const to: Mat2D = [0.7, 0.2, -0.2, 0.7, 33.3, 44.4], at = placeAt(to, to, { x: 12, y: 30, w: 5, h: 5, k: 1 });
    near(at.m, [1, 0, 0, 1, 12, 30]);
    expect(at.sharp).toBe(true);
  });

  test('moved, it stays on whole pixels, so it stays sharp', () => {
    const made: Mat2D = [0.7, 0, 0, 0.7, 100, 200], now = mul([1, 0, 0, 1, 10.4, -3.6], made), at = placeAt(now, made, { x: 12, y: 30, w: 5, h: 5, k: 1 });
    near(at.m, [1, 0, 0, 1, 22, 26]);
    expect(at.sharp).toBe(true);
  });

  test('turned or resized, it goes along, and wants to be made again', () => {
    const made: Mat2D = [0.7, 0, 0, 0.7, 100, 200], c = Math.cos(0.5), s = Math.sin(0.5), now = mul([c * 2, s * 2, -s * 2, c * 2, 7, 8], made);
    const at = placeAt(now, made, { x: 12, y: 30, w: 5, h: 5, k: 1 });
    expect(at.sharp).toBe(false);
    // the drawing's point (50, 60) was at pixel (135 - 12, 242 - 30) of the picture, and that has to be where it is now
    near(through(at.m, 135 - 12, 242 - 30), through(now, 50, 60));
  });

  test('a smaller picture is stretched back to size, and is as sharp as it gets', () => {
    const to: Mat2D = [3, 0, 0, 3, 0, 0], at = placeAt(to, to, { x: -10, y: 0, w: 100, h: 100, k: 0.5 });
    near(at.m, [2, 0, 0, 2, -10, 0]);
    expect(at.sharp).toBe(true);
  });
});

describe('moving them', () => {
  /** A picture of two things, and what gets painted where. */
  function setup(box: [number, number, number, number] = [0, 0, 100, 50]) {
    const painted: { on: string; to: Mat2D }[] = [], drawn: Mat2D[] = [], made: string[] = [];
    const canvas = (w: number, h: number) => { made.push(`${w}x${h}`); const c = { width: w, height: h, getContext: () => ({ name: 'picture' }) }; return c as unknown as OffscreenCanvas; };
    let m: Mat2D = [1, 0, 0, 1, 0, 0];
    const screen = { name: 'screen', setTransform: (...t: number[]) => { m = t as unknown as Mat2D; }, drawImage: () => { drawn.push(m); } } as unknown as OffscreenCanvasRenderingContext2D;
    const corners = (to: Mat2D): [number, number, number, number] => {
      const p = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => through(to, x, y));
      return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
    };
    const pic = new MovingPicture(canvas), paint = vi.fn((g: OffscreenCanvasRenderingContext2D, to: Mat2D) => { painted.push({ on: (g as unknown as { name: string }).name, to }); });
    return { painted, drawn, made, paint, show: (to: Mat2D, resting: boolean) => pic.draw(screen, to, corners, paint, resting), pic };
  }

  test('they are painted once, however often they move', () => {
    const s = setup();
    for (let i = 0; i < 30; i++) expect(s.show([1, 0, 0, 1, i * 3, i], false)).toBe(true);
    expect(s.paint).toHaveBeenCalledTimes(1);
    expect(s.drawn).toHaveLength(30);
    near(s.drawn[29], [1, 0, 0, 1, 87, 29]);
  });

  test('in the picture they start at its corner', () => {
    const s = setup([20, 10, 100, 50]);
    s.show([2, 0, 0, 2, 5, 5], true);
    expect(s.made).toEqual(['160x80']);
    near(s.painted[0].to, [2, 0, 0, 2, -40, -20]);
    near(s.drawn[0], [1, 0, 0, 1, 45, 25]);
  });

  test('while they are resized the picture is stretched; once that rests they are painted again', () => {
    const s = setup();
    s.show([1, 0, 0, 1, 0, 0], true);
    expect(s.show([1.5, 0, 0, 1.5, 0, 0], false)).toBe(false);
    expect(s.show([2, 0, 0, 2, 0, 0], false)).toBe(false);
    expect(s.paint).toHaveBeenCalledTimes(1);
    near(s.drawn[2], [2, 0, 0, 2, 0, 0]);
    expect(s.show([2, 0, 0, 2, 0, 0], true)).toBe(true);
    expect(s.paint).toHaveBeenCalledTimes(2);
    near(s.drawn[3], [1, 0, 0, 1, 0, 0]);
  });

  test('zoomed so far in that the picture had to be smaller, they are painted straight on the screen while nothing moves', () => {
    const s = setup([0, 0, 1000, 1000]);
    const far: Mat2D = [20, 0, 0, 20, 0, 0];
    expect(s.show(far, false)).toBe(false);
    expect(s.painted.map((q) => q.on)).toEqual(['picture']);
    expect(s.show(far, true)).toBe(true);
    expect(s.painted.map((q) => q.on)).toEqual(['picture', 'screen']);
    near(s.painted[1].to, far);
  });

  test('in a smaller picture they start at its corner too', () => {
    const s = setup([100, 200, 1100, 1200]);
    s.show([20, 0, 0, 20, 0, 0], false); // (moving)
    const corner = through(s.painted[0].to, 100, 200), other = through(s.painted[0].to, 1100, 1200), [w, h] = s.made[0].split('x').map(Number);
    near(corner, [0, 0]);
    expect(other[0]).toBeGreaterThan(w - 1.01);
    expect(other[0]).toBeLessThanOrEqual(w);
    expect(other[1]).toBeLessThanOrEqual(h);
    near(through(s.drawn[0], ...(corner as [number, number])), [2000, 4000]);
  });

  test('other pieces are another picture', () => {
    const s = setup();
    s.show([1, 0, 0, 1, 0, 0], true);
    s.pic.drop();
    s.show([1, 0, 0, 1, 0, 0], true);
    expect(s.paint).toHaveBeenCalledTimes(2);
  });
});
