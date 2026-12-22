import { describe, expect, test } from 'vitest';
import { cellWidth, frameAtX, grabAt } from '../../src/ui/timeline';

describe('cellWidth', () => {
  test('zoom 0 fits every frame in the width', () => {
    expect(cellWidth(0, 96, 960)).toBeCloseTo(10);
  });
  test('zoom 1 is the biggest cell', () => {
    expect(cellWidth(1, 96, 960)).toBeCloseTo(120);
  });
  test('few frames never get bigger than the biggest cell', () => {
    expect(cellWidth(0, 2, 960)).toBeCloseTo(120);
  });
  test('240 frames still get a usable sliver', () => {
    expect(cellWidth(0, 240, 300)).toBe(3);
  });
});

describe('grabAt', () => {
  test('a drag moves the keyframe; only the end of the last one can be pulled', () => {
    expect([grabAt(10, 100, false), grabAt(99, 100, false)]).toEqual(['slide', 'slide']);
    expect([grabAt(10, 100, true), grabAt(81, 100, true), grabAt(90, 100, true)]).toEqual(['slide', 'slide', 'edge']);
    expect([grabAt(4, 20, true), grabAt(12, 20, true)]).toEqual(['slide', 'edge']);
  });
});

describe('frameAtX', () => {
  test('the frame under a point, clamped to the row', () => {
    expect(frameAtX(0, 40, 10)).toBe(0);
    expect(frameAtX(85, 40, 10)).toBe(2);
    expect(frameAtX(-5, 40, 10)).toBe(0);
    expect(frameAtX(9999, 40, 10)).toBe(9);
  });
});
