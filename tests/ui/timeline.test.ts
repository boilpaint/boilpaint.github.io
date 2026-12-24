import { describe, expect, test } from 'vitest';
import { besideNumber, cellWidth, frameAtX, grabAt, HEAD, MIN_H, readHeight, rowSizes } from '../../src/ui/timeline';

describe('timeline height', () => {
  test('sizing itself, nothing changes from before', () => {
    expect(rowSizes(null, 200, 3)).toEqual({ pic: 46, row: 32 });
    expect(rowSizes(null, 5, 3)).toEqual({ pic: 22, row: 32 });
  });
  test('a chosen height is shared out and never overfilled while the rows fit', () => {
    for (let h = MIN_H; h < 700; h += 7) for (const picture of [10, 40, 150]) for (const layers of [1, 2, 6]) {
      const { pic, row } = rowSizes(h, picture, layers);
      expect(HEAD + pic + 32).toBeLessThanOrEqual(h); // one layer always shows
      expect(row).toBeGreaterThanOrEqual(32);
      if (row > 32) expect(HEAD + pic + row * layers).toBeLessThanOrEqual(h + 0.01);
    }
  });
  test('taller means bigger pictures', () => { expect(rowSizes(300, 150, 2).pic).toBeGreaterThan(rowSizes(150, 150, 2).pic); });
  test('what is saved: junk means the usual height, unlocked', () => {
    expect(readHeight('{"h":200,"locked":true}')).toEqual({ h: 200, locked: true });
    for (const raw of [null, '', 'x', '7', '{"h":"9"}', '{"h":-4,"locked":true}', '{"locked":true}']) expect(readHeight(raw)).toEqual({ h: null, locked: false });
  });
});

describe('besideNumber', () => {
  test('an upright picture stands beside its number, and goes behind it when the frame is narrow or the picture wide', () => {
    expect(besideNumber(68, 46, 9 / 16)).toBe(true);
    expect(besideNumber(40, 46, 9 / 16)).toBe(false);
    expect(besideNumber(68, 38, 16 / 9)).toBe(false);
    expect(besideNumber(120, 46, 16 / 9)).toBe(true);
  });
});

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
