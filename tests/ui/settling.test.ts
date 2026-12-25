import { describe, expect, test } from 'vitest';
import { Settling } from '../../src/ui/settling';

const make = () => { const drawn: string[] = []; return { drawn, still: (n: string) => () => { drawn.push(n); }, s: new Settling<string, string>() }; };

describe('Settling: strokes being finished beside the app', () => {
  test('a stroke lands when all its pictures are there', () => {
    const { s, still } = make();
    s.add('one', ['a', 'b'], still('one'));
    expect(s.size).toBe(1);
    s.got('a');
    expect(s.land()).toBeNull();
    s.got('b');
    expect(s.land()).toBe('one');
    expect(s.size).toBe(0);
    expect(s.land()).toBeNull();
  });

  test('strokes land in the order they were drawn', () => {
    const { s, still } = make();
    s.add('one', ['a'], still('one'));
    s.add('two', ['a', 'b'], still('two')); // (it needs what the first one needs, too)
    s.got('b');
    expect(s.land()).toBeNull();
    s.got('a');
    expect(s.land()).toBe('two'); // both at once: the newest drawing has them both
    expect(s.size).toBe(0);
  });

  test('one that is ready does not wait for those drawn after it', () => {
    const { s, still, drawn } = make();
    s.add('one', ['a'], still('one'));
    s.add('two', ['b'], still('two'));
    s.got('a');
    expect(s.land()).toBe('one');
    expect(s.size).toBe(1);
    s.draw((f) => f());
    expect(drawn).toEqual(['two']);
  });

  test('a quick stroke drawn over one that is being finished waits for it', () => {
    const { s, still } = make();
    s.add('slow', ['a'], still('slow'));
    s.add('quick', [], still('quick'));
    expect(s.land()).toBeNull();
    s.got('a');
    expect(s.land()).toBe('quick');
  });

  test('until they land they show as they did under the pen, oldest first', () => {
    const { s, still, drawn } = make();
    s.add('one', ['a'], still('one'));
    s.add('two', ['b'], still('two'));
    s.draw((f) => f());
    expect(drawn).toEqual(['one', 'two']);
  });

  test('cleared, nothing is waited for', () => {
    const { s, still } = make();
    s.add('one', ['a'], still('one'));
    s.clear();
    expect(s.size).toBe(0);
    s.got('a');
    expect(s.land()).toBeNull();
  });
});
