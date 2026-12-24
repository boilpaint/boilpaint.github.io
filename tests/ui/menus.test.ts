import { describe, expect, test } from 'vitest';
import { perSecond } from '../../src/ui/menus';
import { boilFrameAt } from '../../src/model/timing';

describe('the drawing\u2019s menu', () => {
  test('how often lines change is told in times a second', () => {
    expect([1, 2, 3, 4].map((h) => perSecond(h as 1 | 2 | 3 | 4))).toEqual([24, 12, 8, 6]);
  });

  test('and that is how often they really change', () => {
    for (const hold of [1, 2, 3, 4] as const) {
      const shown = Array.from({ length: 25 }, (_, v) => boilFrameAt(v, { hold, frames: 5 }));
      expect(shown.slice(1).filter((f, i) => f !== shown[i])).toHaveLength(perSecond(hold));
    }
  });
});
