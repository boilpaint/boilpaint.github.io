import { describe, expect, it } from 'vitest';
import { dragged, ROW } from '../../src/ui/layers-panel';

describe('a layer dragged by its picture', () => {
  it('takes the place it is over', () => {
    expect(dragged(0, 0, 4).to).toBe(0);
    expect(dragged(0, ROW * 0.4, 4).to).toBe(0);
    expect(dragged(0, ROW * 0.6, 4).to).toBe(1);
    expect(dragged(0, ROW * 2, 4)).toEqual({ y: ROW * 2, to: 2 });
    expect(dragged(3, -ROW * 2, 4)).toEqual({ y: -ROW * 2, to: 1 });
  });
  it('stops at the ends of the list, so the list never grows under it', () => {
    expect(dragged(0, 5000, 4)).toEqual({ y: ROW * 3, to: 3 });
    expect(dragged(2, -5000, 4)).toEqual({ y: -ROW * 2, to: 0 });
    expect(dragged(3, 60, 4)).toEqual({ y: 0, to: 3 });
  });
});
