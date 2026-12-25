import { expect, test } from 'vitest';
import { lettersOf } from '../../src/model/letters';
import { IDENTITY, type StrokeItem } from '../../src/model/types';

const s = (...points: number[]): StrokeItem => ({ id: points.join(), kind: 'stroke', brush: 'pen', color: '#000', size: 4, opacity: 1, points, boil: { type: 'boil', strength: 50 }, seed: 9, transform: IDENTITY });

test('strokes that touch are one letter; the next one beside it is another', () => {
  const h = [s(0, 0, 0, 100), s(0, 60, 20, 45, 30, 100)], l = s(50, 0, 50, 100), t = [s(80, 10, 80, 100), s(68, 35, 92, 35)];
  expect(lettersOf([...h, l, ...t])).toEqual([0, 0, 1, 2, 2]);
});
test('a dot belongs to the line it is over, whichever came first', () => {
  const i = s(0, 40, 0, 100), dot = s(3, 22, 4, 22), next = s(20, 40, 24, 100);
  expect(lettersOf([i, dot, next])).toEqual([0, 0, 1]);
  expect(lettersOf([dot, i, next])).toEqual([0, 0, 1]);
  expect(lettersOf([i, s(22, 98, 23, 98)])).toEqual([0, 1]); // a full stop is not
});
test('a line that joins two parts makes one letter of them (H), but slanted letters side by side stay apart', () => {
  expect(lettersOf([s(0, 0, 0, 100), s(50, 0, 50, 100), s(0, 50, 50, 50), s(90, 0, 90, 100)])).toEqual([0, 0, 0, 1]);
  expect(lettersOf([s(0, 100, 30, 0), s(20, 100, 50, 0)])).toEqual([0, 1]);
});
test('a word under another starts new letters', () => {
  expect(lettersOf([s(0, 0, 0, 100), s(0, 130, 0, 230)])).toEqual([0, 1]);
});
