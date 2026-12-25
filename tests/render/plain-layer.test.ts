import { describe, expect, test } from 'vitest';
import { allInside, asDrawn, unpremultiplied } from '../../src/render/raster';
import type { Run } from '../../src/model/runs';

const run = (key: string, more: Partial<Run> = {}): { run: Run } => ({ run: { key, boil: { type: 'none', strength: 0 }, ops: [], ...more } });

describe('a layer read from the graphics chip, as a 2D canvas would give it', () => {
  test('see-through colors come back at full strength; clear and solid ones stay', () => {
    const px = new Uint8Array([64, 32, 0, 128, /**/ 0, 0, 0, 0, /**/ 10, 20, 30, 255, /**/ 3, 2, 1, 3]);
    expect([...unpremultiplied(px)]).toEqual([128, 64, 0, 128, /**/ 0, 0, 0, 0, /**/ 10, 20, 30, 255, /**/ 255, 170, 85, 3]);
  });

  test('a color a little stronger than its alpha (rounding) does not wrap around', () => {
    expect([...unpremultiplied(new Uint8Array([101, 100, 0, 100]))]).toEqual([255, 255, 0, 100]);
  });

  test('modifiers are left out: they only change how it is shown', () => {
    const list = [run('a'), run('look', { look: { kind: 'halftone' } as unknown as Run['look'] }), run('b')];
    expect(asDrawn(list).map((r) => r.run.key)).toEqual(['a', 'b']);
  });

  test('a piece that reaches the edge of the page may go on outside it', () => {
    expect(allInside([1, 1, 99, 49], 100, 50)).toBe(true);
    for (const b of [[0, 1, 99, 49], [1, 0, 99, 49], [1, 1, 100, 49], [1, 1, 99, 50]] as const) expect(allInside([...b], 100, 50)).toBe(false);
  });

  test('ink that is put down anew each time is there once, as it was drawn', () => {
    const list = [run('a#0', { lay: { i: 0, n: 3 } }), run('a#1', { lay: { i: 1, n: 3 } }), run('a#2', { lay: { i: 2, n: 3 } }), run('b')];
    expect(asDrawn(list).map((r) => r.run.key)).toEqual(['a#0', 'b']);
  });
});
