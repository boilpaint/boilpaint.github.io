import { describe, expect, test } from 'vitest';
import { readStudio } from '../../src/ui/studio';

describe('what Studio remembers about its panels', () => {
  const read = (saved: object) => readStudio(JSON.stringify(saved));

  test('a width nobody changed becomes the new standard, a chosen one stays', () => {
    expect(read({ left: 290, right: 260 })).toMatchObject({ left: 288, right: 288 });
    expect(read({ left: 340, right: 214 })).toMatchObject({ left: 340, right: 214 });
    expect(read({ left: 260, right: 290 })).toMatchObject({ left: 260, right: 290 }); // each side had its own standard
  });
  test('a width that makes no sense is brought back into range', () => {
    expect(read({ left: 9999, right: 'wide' })).toMatchObject({ left: 440, right: 288 });
  });
  test('folded panels and groups stay folded', () => {
    expect(read({ leftFolded: true, rightFolded: false, closed: ['prop', 7, 'layers'] })).toMatchObject({ leftFolded: true, rightFolded: false, closed: ['prop', 'layers'] });
  });
  test('Pressure is folded to its one line until it is opened, then stays as it was left', () => {
    expect(read({ closed: [] }).press).toBe(false);
    expect(read({ press: true }).press).toBe(true);
  });
  test('colors open on the wheel, or on the swatches once those were picked', () => {
    expect(read({}).colors).toBe('wheel');
    expect(read({ colors: 'swatches' }).colors).toBe('swatches');
    expect(read({ colors: 'rainbow' }).colors).toBe('wheel');
  });
  test('someone who had folded the wheel, the swatches or both finds it that way', () => {
    expect(read({ closed: ['sets'] }).colors).toBe('wheel');
    expect(read({ closed: ['wheel'] }).colors).toBe('swatches');
    expect(read({ closed: ['wheel', 'sets'] }).colors).toBe('none');
    expect(read({ closed: ['wheel', 'sets'], colors: 'wheel' }).colors).toBe('wheel'); // changed since
  });
  test('each group of brushes keeps the brush last used from it', () => {
    expect(read({ drawing: 'crayon', mixed: 'crayon' })).toMatchObject({ drawing: 'crayon', mixed: 'halftone' });
  });
  test('nothing saved, or something unreadable: two standard panels, open', () => {
    for (const raw of [null, undefined, '', '{oops', '3']) expect(readStudio(raw)).toMatchObject({ left: 288, right: 288, leftFolded: false, rightFolded: false, closed: [], drawing: 'pen' });
  });
});
