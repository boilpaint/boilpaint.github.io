import { expect, test } from 'vitest';
import { clipWords, doodleAt, stripAt } from '../../src/ui/clip-choice';

test('one second as two rows: your drawings, and the video under them', () => {
  // kept smooth: 30 pictures go by while 4 drawings do
  expect(stripAt(0, 4, 30, true)).toEqual({ drawings: 4, drawing: 0, pictures: 30, picture: 0 });
  expect(stripAt(2.5, 4, 30, true)).toEqual({ drawings: 4, drawing: 2, pictures: 30, picture: 15 });
  // in steps: a new picture only with a new drawing
  expect(stripAt(2.5, 4, 30, false)).toEqual({ drawings: 4, drawing: 2, pictures: 4, picture: 2 });
  expect(stripAt(0.999, 8, 30, true)).toMatchObject({ drawing: 7, picture: 29 });
  expect(stripAt(-0.01, 8, 30, true)).toMatchObject({ drawing: 0, picture: 0 });
});

test('the words say how many pictures of the video there are, and what they take', () => {
  expect(clipWords(4, 30, ['96 MB', '13 MB'])).toEqual([['Smooth video', '30 pictures a second · 96 MB'], ['Steps with your drawings', '4 pictures a second · 13 MB']]);
  expect(clipWords(24, 24, ['9 MB', '9 MB'])).toEqual([['', 'You draw on every picture of the video']]); // nothing to choose
  expect(clipWords(24, 15, ['9 MB', '9 MB'])).toEqual([['', 'The video has 15 pictures a second, so some show twice']]);
});

test('the doodle on top is drawn anew for each drawing, and only then', () => {
  expect(doodleAt(3)).toEqual(doodleAt(3));
  expect(doodleAt(3)).not.toEqual(doodleAt(4));
  for (const [x, y] of doodleAt(11)) { expect(Math.abs(x)).toBeLessThan(1.3); expect(Math.abs(y)).toBeLessThan(1.3); }
});
