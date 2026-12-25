import { describe, expect, test } from 'vitest';
import { Kept } from '../../src/render/kept';

describe('Kept', () => {
  const make = (budget: number) => {
    const dropped: string[] = [];
    return { dropped, kept: new Kept<string, string>(budget, (v) => dropped.push(v)) };
  };

  test('gives back what was put in', () => {
    const { kept } = make(10);
    kept.put('a', 'A', 4);
    expect(kept.get('a')).toBe('A');
    expect(kept.get('b')).toBeUndefined();
  });

  test('over budget, the longest unused go first, and only as many as needed', () => {
    const { kept, dropped } = make(10);
    for (const k of ['a', 'b', 'c']) { kept.put(k, k, 4); kept.settle(); }
    expect(dropped).toEqual(['a']);
    expect(kept.get('a')).toBeUndefined();
    expect(kept.get('b')).toBe('b');
  });

  test('asking for a thing counts as using it', () => {
    const { kept, dropped } = make(10);
    kept.put('a', 'a', 4); kept.put('b', 'b', 4); kept.settle();
    kept.get('a'); kept.settle();
    kept.put('c', 'c', 4); kept.settle();
    expect(dropped).toEqual(['b']);
  });

  test('what is in use stays until the turn is over, even over budget', () => {
    const { kept, dropped } = make(10);
    for (const k of ['a', 'b', 'c', 'd']) kept.put(k, k, 4);
    expect(dropped).toEqual([]);
    kept.settle();
    expect(dropped).toEqual([]); // all four belong to the turn that just ended: they are what is on show
    kept.settle();
    expect(dropped).toEqual(['a', 'b']);
  });

  test('clear drops everything', () => {
    const { kept, dropped } = make(10);
    kept.put('a', 'a', 4); kept.put('b', 'b', 4);
    kept.clear();
    expect(dropped).toEqual(['a', 'b']);
    expect(kept.get('a')).toBeUndefined();
    for (const k of ['c', 'd']) { kept.put(k, k, 4); kept.settle(); }
    expect(dropped).toEqual(['a', 'b']); // the count starts again from nothing
  });
});
