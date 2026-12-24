import { expect, test } from 'vitest';
import { GrowingPics, joins } from '../../src/render/growing';
import type { Item } from '../../src/model/types';

const stroke = (id: string, x: Partial<Item> = {}) => ({ id, kind: 'stroke', ...x }) as Item;
const a = stroke('a'), b = stroke('b'), c = stroke('c'), d = stroke('d');

test('a list that only gained strokes goes on from the picture it had', () => {
  const pics = new GrowingPics<string>();
  pics.keep([a, b], '30x54', 'ab');
  expect(pics.before([a, b, c, d], '30x54')).toEqual({ pic: 'ab', from: 2 });
});

test('any other change is painted afresh', () => {
  const pics = new GrowingPics<string>();
  pics.keep([a, b, c], '30x54', 'abc');
  expect(pics.before([a, d, c, b], '30x54')).toBeNull(); // one in the middle was changed
  expect(pics.before([a, b], '30x54')).toBeNull(); // undone
  expect(pics.before([d, a, b, c], '30x54')).toBeNull(); // another list
  expect(pics.before([a, b, c, d], '60x108')).toBeNull(); // another size
  expect(pics.before([], '30x54')).toBeNull();
});

test('after an undo, the next stroke goes on from the picture shown then', () => {
  const pics = new GrowingPics<string>();
  pics.keep([a, b, c], '30x54', 'abc');
  pics.keep([a, b], '30x54', 'ab'); // undone: this one is on show again
  expect(pics.before([a, b, d], '30x54')).toEqual({ pic: 'ab', from: 2 });
});

test('a stroke that joins older ones can not simply be added', () => {
  expect(joins([a, b], 1)).toBe(false);
  expect(joins([a, stroke('m', { merge: true } as Partial<Item>)], 1)).toBe(true);
  expect(joins([stroke('m', { merge: true } as Partial<Item>), b], 1)).toBe(false); // it was there already
});
