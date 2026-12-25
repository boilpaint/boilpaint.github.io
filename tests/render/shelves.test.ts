import { describe, expect, test, vi } from 'vitest';
import { mulberry32 } from '../../src/model/rng';
import { Shelves } from '../../src/render/shelves';

/** Sheets of 100 x 100, at most `most` of them; each is known by its number. */
function setup(most = 2) {
  let n = 0;
  const make = vi.fn(() => ++n), drop = vi.fn();
  const s = new Shelves<string, number>(100, 100, most, make, drop);
  return { s, put: (k: string, w: number, h: number) => s.put(k, [7, 9, 7 + w, 9 + h]), make, drop };
}

describe('pieces kept on big sheets', () => {
  test('a piece is found where it was put; one never put isn\'t there', () => {
    const { s, put } = setup(), at = put('a', 30, 20);
    expect(s.get('a')).toEqual(at);
    expect(at.box).toEqual([7, 9, 37, 29]);
    expect(s.get('b')).toBeUndefined();
  });

  test('pieces never lie on each other or over the edge of their sheet', () => {
    const { put } = setup(50), rnd = mulberry32(5), all: { on: number; x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < 300; i++) {
      const w = 1 + Math.floor(rnd() ** 2 * 100), h = 1 + Math.floor(rnd() ** 2 * 100);
      all.push({ ...put(`${i}`, w, h), w, h });
    }
    for (const a of all) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= 100 && a.y + a.h <= 100).toBe(true);
      for (const b of all) if (a !== b && a.on === b.on) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
  });

  test('sheets are made only when they are needed, and well filled', () => {
    const { put, make } = setup(50);
    expect(make).not.toHaveBeenCalled();
    for (let i = 0; i < 100; i++) put(`${i}`, 20, 20);
    expect(make).toHaveBeenCalledTimes(4); // 25 on each
    put('low', 100, 5); // where nothing else fits
    put('low too', 50, 5);
    expect(make).toHaveBeenCalledTimes(5);
  });

  test('a piece as big as a sheet has one to itself', () => {
    const { put } = setup(), a = put('a', 100, 100), b = put('b', 100, 100);
    expect(a.on).not.toBe(b.on);
    expect([a.x, a.y, b.x, b.y]).toEqual([0, 0, 0, 0]);
  });

  test('when all sheets are full, the one unused for longest is used again: what was on it is gone', () => {
    const { s, put, make, drop } = setup();
    put('a', 100, 60); put('b', 100, 40); s.settle();
    put('c', 100, 100); s.settle();
    s.get('a'); s.settle(); // now c's sheet is the one unused for longest
    const was = s.get('b')!.on; s.settle();
    const d = put('d', 100, 100);
    expect(d.on).not.toBe(was);
    expect(s.get('c')).toBeUndefined();
    expect(s.get('a')?.on).toBe(was);
    expect(s.get('b')?.on).toBe(was);
    expect(make).toHaveBeenCalledTimes(2);
    expect(drop).not.toHaveBeenCalled();
  });

  test('what was used since the last settle never goes: there is one more sheet until then', () => {
    const { s, put, make, drop } = setup();
    for (const k of ['a', 'b', 'c']) put(k, 100, 100);
    expect(make).toHaveBeenCalledTimes(3);
    for (const k of ['a', 'b', 'c']) expect(s.get(k)).toBeDefined();
    s.settle();
    expect(drop).toHaveBeenCalledTimes(1);
    expect(['a', 'b', 'c'].filter((k) => s.get(k))).toHaveLength(2);
  });

  test('clear gives every sheet back', () => {
    const { s, put, drop } = setup();
    put('a', 100, 100); put('b', 100, 100);
    s.clear();
    expect(drop.mock.calls.map((c) => c[0]).sort()).toEqual([1, 2]);
    expect(s.get('a')).toBeUndefined();
    expect(put('a', 10, 10).on).toBe(3);
  });
});
