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
    expect(changedBox([{ key: 'a', bounds: A }], [{ key: 'a2', bounds: [0, 0, 60, 30], redone: { from: 'a', box: C } }])).toEqual(C);
  });
  it('a run that wobbles another way now (its first line went) looks different all over', () => {
    const was = { key: 'a', bounds: A, hash: 1 }, now = { key: 'a2', bounds: A, redone: { from: 'a', box: [2, 2, 4, 4] as Box } };
    expect(changedBox([was], [{ ...now, hash: 1 }])).toEqual([2, 2, 4, 4]);
    expect(changedBox([was], [{ ...now, hash: 2 }])).toEqual(A);
  });
  it('an added box from some other state is not trusted', () => {
    expect(changedBox([{ key: 'x', bounds: B }], [{ key: 'a2', bounds: A, redone: { from: 'a', box: C } }])).toEqual([0, 0, 30, 30]);
  });
  it('runs that swap places touch both', () => {
    expect(changedBox([{ key: 'a', bounds: A }, { key: 'b', bounds: B }], [{ key: 'b', bounds: B }, { key: 'a', bounds: A }])).toEqual([0, 0, 30, 30]);
  });

  const box: Box = [5, 5, 40, 40], m = { key: 'm', bounds: box, area: { box, reach: 4 } };
  it('a change under a modifier shows as far as the modifier reads', () => {
    expect(changedBox([m], [m])).toBeNull();
    expect(changedBox([m], [m], [0, 0, 3, 3])).toEqual([0, 0, 7, 7]);
    expect(changedBox([m], [m], [50, 50, 60, 60])).toEqual([50, 50, 60, 60]); // out of its reach
    expect(changedBox([m], [m], 'all')).toBe('all');
  });
  it('a modifier carries what lies under it, not what lies over it', () => {
    const D: Box = [42, 42, 43, 43];
    expect(changedBox([{ key: 'd', bounds: D }, m], [{ key: 'd2', bounds: D }, m])).toEqual([38, 38, 43, 43]);
    expect(changedBox([m, { key: 'd', bounds: D }], [m, { key: 'd2', bounds: D }])).toEqual(D);
  });
  it('one that shows a piece of somewhere else changes whole when that place does', () => {
    const z = { key: 'z', bounds: A, area: { box: A, reach: 0, from: B } };
    expect(changedBox([z], [z], [22, 22, 24, 24])).toEqual([0, 0, 24, 24]);
    expect(changedBox([z], [z], [50, 0, 60, 5])).toEqual([50, 0, 60, 5]);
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
