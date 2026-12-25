import { describe, expect, test } from 'vitest';
import { mergeLayout, type RenderOp } from '../../src/model/merge';
import type { Item, StrokeItem } from '../../src/model/types';
import { ListPics } from '../../src/render/list-pics';

const stroke = (id: string, x: Partial<StrokeItem> = {}): Item => ({
  id, kind: 'stroke', brush: 'pen', color: '#000000', size: 10, opacity: 1, boil: { type: 'none', strength: 0 }, seed: 1, transform: [1, 0, 0, 1, 0, 0], points: [0, 0, 50, 0], ...x,
});
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => stroke(id));
const name = (op: RenderOp): string => (op.kind === 'merge' ? op.members.map((m) => m.id).join('+') : op.id);

/** Pictures as lists of what was drawn on them, and everything drawn so far. */
function make() {
  const drawn: string[] = [], missing = new Set<string>();
  const pics = new ListPics<string[], null>({
    ops: mergeLayout, blank: () => [], copy: (p) => [...p],
    draw: (p, op) => { drawn.push(name(op)); if (missing.has(name(op))) return false; p.push(name(op)); return true; },
  });
  return { pics, drawn, missing };
}

describe('ListPics', () => {
  test('a drawing is painted once', () => {
    const { pics, drawn } = make(), list = [a, b];
    expect(pics.peek(list)).toBeNull();
    const pic = pics.of(list, null);
    expect(pic).toEqual(['a', 'b']);
    expect(pics.of(list, null)).toBe(pic);
    expect(pics.peek(list)).toBe(pic);
    expect(drawn).toEqual(['a', 'b']);
  });

  test('one that gained strokes gets just those, on a copy', () => {
    const { pics, drawn } = make(), before = [a, b], after = [a, b, c, d], pic = pics.of(before, null);
    expect(pics.of(after, null)).toEqual(['a', 'b', 'c', 'd']);
    expect(drawn).toEqual(['a', 'b', 'c', 'd']);
    expect(pics.of(before, null)).toBe(pic); // undone: the picture from before is still there
    expect(pic).toEqual(['a', 'b']);
    expect(pics.of([a, b, d], null)).toEqual(['a', 'b', 'd']); // and the next stroke goes on from that one
    expect(drawn).toEqual(['a', 'b', 'c', 'd', 'd']);
  });

  test('any other change is painted afresh', () => {
    const { pics, drawn } = make();
    pics.of([a, b, c], null);
    drawn.length = 0;
    expect(pics.of([a, d, c], null)).toEqual(['a', 'd', 'c']);
    expect(pics.of([b, c, d], null)).toEqual(['b', 'c', 'd']);
    expect(drawn).toHaveLength(6);
  });

  test('two frames that start alike each go on from their own', () => {
    const { pics, drawn } = make(), one = [a, b], two = [a, b, c];
    pics.of(one, null); pics.of(two, null);
    drawn.length = 0;
    expect(pics.of([a, b, d], null)).toEqual(['a', 'b', 'd']);
    expect(pics.of([a, b, c, d], null)).toEqual(['a', 'b', 'c', 'd']);
    expect(drawn).toEqual(['d', 'd']);
  });

  test('a long one can be painted a bit at a time', () => {
    const { pics, drawn } = make(), list = [a, b, c, d];
    let left = 2;
    const more = () => --left > 0;
    expect(pics.of(list, null, more)).toBeNull();
    expect(drawn).toEqual(['a', 'b']);
    expect(pics.peek(list)).toBeNull(); // not to be shown yet
    left = 9;
    expect(pics.of(list, null, more)).toEqual(['a', 'b', 'c', 'd']);
    expect(drawn).toEqual(['a', 'b', 'c', 'd']);
  });

  test('one that gains a stroke while it is half painted goes on from there', () => {
    const { pics, drawn } = make();
    let left = 2;
    expect(pics.of([a, b, c], null, () => --left > 0)).toBeNull();
    expect(pics.of([a, b, c, d], null)).toEqual(['a', 'b', 'c', 'd']);
    expect(drawn).toEqual(['a', 'b', 'c', 'd']);
  });

  test('a stroke that joins an older one takes the older one out of the picture', () => {
    const { pics, drawn } = make(), m = stroke('m', { merge: true }), n = stroke('n', { merge: true });
    pics.of([m, b], null);
    drawn.length = 0;
    expect(pics.of([m, b, n], null)).toEqual(['b', 'm+n']);
    expect(drawn).toEqual(['b', 'm+n']);
  });

  test('a picture that lacks something still loading is shown, but nothing goes on from it', () => {
    const { pics, missing } = make(), list = [a, b];
    missing.add('a');
    expect(pics.of(list, null)).toEqual(['b']);
    expect(pics.peek(list)).toEqual(['b']);
    missing.clear();
    expect(pics.of([a, b, c], null)).toEqual(['a', 'b', 'c']);
  });

  test('an empty drawing is an empty picture', () => {
    expect(make().pics.of([], null)).toEqual([]);
  });
});
