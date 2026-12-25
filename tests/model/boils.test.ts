import { describe, expect, test } from 'vitest';
import { boilKey, boilName, boilOf, EXTRAS, extraDefaults, modernBoil, MOVES, planOf, spread, STRENGTH_MAX } from '../../src/model/boils';
import type { BoilSetting } from '../../src/model/types';

const plain = (type: string, strength = 100): BoilSetting => ({ type, strength }) as BoilSetting;

describe('boils of older drawings', () => {
  test('wiggle and scratch are a wide and a fine boil', () => {
    expect(modernBoil(plain('wiggle', 80))).toMatchObject({ type: 'boil', strength: 80, wide: 100 });
    expect(modernBoil(plain('scratch', 80))).toMatchObject({ type: 'boil', strength: 80, wide: -100 });
    expect(modernBoil(plain('boil', 80))).toMatchObject({ type: 'boil', strength: 80, wide: 0 });
  });

  test('and those numbers are the ones they had: noise 0.3 or 3.5 times as fine, 2.5 or 0.5 times as far', () => {
    expect(spread(100)).toEqual([expect.closeTo(0.3), expect.closeTo(2.5)]);
    expect(spread(-100)).toEqual([expect.closeTo(3.5), expect.closeTo(0.5)]);
    expect(spread(0)).toEqual([1, 1]);
    for (let w = -100; w < 100; w += 10) { expect(spread(w + 10)[0]).toBeLessThan(spread(w)[0]); expect(spread(w + 10)[1]).toBeGreaterThan(spread(w)[1]); }
  });

  test('the looks are extras on a plain boil', () => {
    for (const t of EXTRAS) {
      const b = modernBoil(plain(t, 150));
      expect(b.type).toBe('boil');
      expect(b.strength).toBe(150);
      expect(Object.keys(b.fx)).toEqual([t]);
    }
    expect(modernBoil(plain('sparkle')).fx.sparkle).toMatchObject({ amount: 20, size: 10, shape: 'plus', color: '#ffffff' });
    expect(modernBoil(plain('shimmer', 50)).fx.shimmer!.amount).toBe(5); // it topped out at 100
    expect(modernBoil(plain('shimmer', 300)).fx.shimmer!.amount).toBe(10);
  });

  test('one that is not known is still', () => {
    expect(planOf(plain('jelly'))).toEqual({ move: 'none', extras: [] });
    expect(modernBoil(plain('none'))).toMatchObject({ type: 'none', fx: {} });
  });
});

describe('extras', () => {
  const sparkle = extraDefaults.sparkle;

  test('go on any movement, and on a still line', () => {
    for (const type of MOVES) if (type !== 'reshuffle') expect(planOf({ type, strength: 60, fx: { sparkle } }).extras).toEqual(['sparkle']);
    expect(planOf({ type: 'none', strength: 0, fx: { sparkle } })).toEqual({ move: 'none', extras: ['sparkle'] });
    expect(planOf({ type: 'boil', strength: 0, fx: { sparkle } })).toEqual({ move: 'none', extras: ['sparkle'] });
    expect(planOf({ type: 'boil', strength: 0 })).toEqual({ move: 'none', extras: [] });
  });

  test('always come in the same order, however they were switched on', () => {
    const a = planOf({ type: 'boil', strength: 50, fx: { glow: extraDefaults.glow, sparkle } }), b = planOf({ type: 'boil', strength: 50, fx: { sparkle, glow: extraDefaults.glow } });
    expect(a).toEqual(b);
  });

  test('one that does nothing is left out', () => {
    expect(planOf({ type: 'boil', strength: 50, fx: { sparkle: { ...sparkle, amount: 0 } } }).extras).toEqual([]);
  });

  test('numbers from a file are checked', () => {
    const b = modernBoil({ type: 'boil', strength: 1e9, wide: 'x', fx: { sparkle: { amount: -4, size: 1e6, shape: 'moon', color: 7 }, glow: null, fire: { amount: 3 } } } as unknown as BoilSetting);
    expect(b.strength).toBe(STRENGTH_MAX);
    expect(b.wide).toBe(0);
    expect(Object.keys(b.fx)).toEqual(['sparkle']);
    expect(b.fx.sparkle).toMatchObject({ amount: 0, shape: sparkle.shape, color: sparkle.color });
    expect(b.fx.sparkle!.size).toBeLessThanOrEqual(120);
  });
});

describe('boilKey (strokes with the same one are wobbled together)', () => {
  test('is as it was for a plain boil', () => {
    expect(boilKey(plain('boil', 50))).toBe('boil:50');
    expect(boilKey(plain('glow', 80))).toBe('glow:80');
    expect(boilKey({ type: 'boil', strength: 50, wide: 0, fx: {} })).toBe('boil:50');
  });

  test('tells settings apart, not objects', () => {
    const one = (): BoilSetting => ({ type: 'boil', strength: 50, wide: 20, fx: { sparkle: { ...extraDefaults.sparkle } } });
    expect(boilKey(one())).toBe(boilKey(one()));
    expect(boilKey(one())).not.toBe(boilKey({ ...one(), wide: 30 }));
    expect(boilKey(one())).not.toBe(boilKey({ ...one(), fx: { sparkle: { ...extraDefaults.sparkle, size: 44 } } }));
    expect(boilKey(one())).not.toBe(boilKey({ ...one(), fx: undefined }));
  });
});

test('boilName says it in a few words', () => {
  expect(boilName(plain('boil', 50))).toBe('Boil 50');
  expect(boilName(plain('none', 50))).toBe('Still');
  expect(boilName(plain('boil', 0))).toBe('Still');
  expect(boilName({ type: 'none', strength: 0, fx: { sparkle: extraDefaults.sparkle } })).toBe('Sparkle');
  expect(boilName({ type: 'wave', strength: 80, fx: { sparkle: extraDefaults.sparkle } })).toBe('Wave 80 + Sparkle');
  expect(boilName({ type: 'wave', strength: 80, fx: { sparkle: extraDefaults.sparkle, glow: extraDefaults.glow } })).toBe('Wave 80 + 2');
});

describe('boilOf (what is kept of a setting)', () => {
  test('is no longer than it has to be, and looks the same', () => {
    expect(boilOf(modernBoil(plain('boil', 50)))).toEqual({ type: 'boil', strength: 50 });
    expect(boilOf(modernBoil(plain('wiggle', 50)))).toEqual({ type: 'boil', strength: 50, wide: 100 });
    for (const t of ['boil', 'wiggle', 'scratch', 'shake', 'glow', 'sparkle', 'echo', 'chalk', 'shimmer', 'none']) expect(modernBoil(boilOf(modernBoil(plain(t, 80))))).toEqual(modernBoil(plain(t, 80)));
  });
});
