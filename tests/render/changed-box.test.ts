import { describe, expect, it } from 'vitest';
import { changedBox, sameLook } from '../../src/render/compositor';
import type { Layer } from '../../src/model/types';
import type { Box } from '../../src/render/raster';

const A: Box = [0, 0, 10, 10], B: Box = [20, 20, 30, 30], C: Box = [50, 0, 60, 5];

describe('changedBox', () => {
  it('is null when nothing changed', () => {
    expect(changedBox([{ key: 'a', bounds: A }], [{ key: 'a', bounds: A }])).toBeNull();
  });
  it('a new run touches its own bounds, a removed one the bounds it had', () => {
    expect(changedBox([{ key: 'a', bounds: A }], [{ key: 'a', bounds: A }, { key: 'b', bounds: B }])).toEqual(B);
    expect(changedBox([{ key: 'a', bounds: A }, { key: 'b', bounds: B }], [{ key: 'a', bounds: A }])).toEqual(B);
  });
  it('strokes added to a run touch only their box', () => {
    expect(changedBox([{ key: 'a', bounds: A }], [{ key: 'a2', bounds: [0, 0, 60, 30], added: { from: 'a', box: C } }])).toEqual(C);
  });
  it('an added box from some other state is not trusted', () => {
    expect(changedBox([{ key: 'x', bounds: B }], [{ key: 'a2', bounds: A, added: { from: 'a', box: C } }])).toEqual([0, 0, 30, 30]);
  });
  it('runs that swap places touch both', () => {
    expect(changedBox([{ key: 'a', bounds: A }, { key: 'b', bounds: B }], [{ key: 'b', bounds: B }, { key: 'a', bounds: A }])).toEqual([0, 0, 30, 30]);
  });
});

describe('sameLook', () => {
  const d = { kind: 'drawing', id: 'l', name: 'L', visible: true, opacity: 1, items: [] } as Layer;
  it('ignores strokes and names, not how the layer is shown', () => {
    expect(sameLook(d, { ...d, name: 'M', items: [] } as Layer)).toBe(true);
    expect(sameLook(d, { ...d, opacity: 0.5 } as Layer)).toBe(false);
    expect(sameLook(d, { ...d, boilSpeed: 'half' } as Layer)).toBe(false);
    expect(sameLook(d, { ...d, id: 'k' } as Layer)).toBe(false);
  });
});
