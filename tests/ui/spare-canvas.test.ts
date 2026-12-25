import { describe, expect, test } from 'vitest';
import { Spares } from '../../src/ui/spare-canvas';

/** Stands in for a canvas: it notes how often it was wiped. */
const make = () => { const c = { width: 1, height: 1, wiped: 0, getContext: () => ({ reset: () => { c.wiped++; } }) }; return c; };
const stock = (keep = 2) => { const made: ReturnType<typeof make>[] = []; return { made, s: new Spares(keep, () => { const c = make(); made.push(c); return c as unknown as OffscreenCanvas; }) }; };

describe('Spares: canvases that are used again', () => {
  test('a new one has the size asked for', () => {
    const { s, made } = stock();
    expect(s.take(20, 30)).toBe(made[0]);
    expect([made[0].width, made[0].height]).toEqual([20, 30]);
  });

  test('one that was given back is used again, wiped', () => {
    const { s, made } = stock();
    const c = s.take(20, 30);
    s.give(c);
    expect(s.take(20, 30)).toBe(c);
    expect(made.length).toBe(1);
    expect(made[0].wiped).toBe(1);
  });

  test('each is with one owner at a time', () => {
    const { s } = stock();
    const a = s.take(20, 30);
    s.give(a);
    expect(s.take(20, 30)).not.toBe(s.take(20, 30));
  });

  test('those of another size (the window changed) are let go', () => {
    const { s, made } = stock();
    s.give(s.take(20, 30));
    const c = s.take(40, 30);
    expect(c).toBe(made[1]);
    s.give(c);
    expect(s.take(40, 30)).toBe(c);
    expect(s.take(20, 30)).toBe(made[2]);
  });

  test('it keeps only a few', () => {
    const { s, made } = stock(2);
    const all = [s.take(20, 30), s.take(20, 30), s.take(20, 30)];
    all.forEach((c) => s.give(c));
    for (let i = 0; i < 3; i++) s.take(20, 30);
    expect(made.length).toBe(4);
  });

  test('giving the same one twice counts once', () => {
    const { s } = stock();
    const c = s.take(20, 30);
    s.give(c);
    s.give(c);
    expect(s.take(20, 30)).toBe(c);
    expect(s.take(20, 30)).not.toBe(c);
  });
});
