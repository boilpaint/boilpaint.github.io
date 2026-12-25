import { describe, expect, test } from 'vitest';
import { FlipPress, HOLD_TO_RUN_MS, rightDoes, stacks } from '../../src/ui/flips';

describe('a finger on a big frame button', () => {
  test('a tap goes one frame, when the finger lifts', () => {
    const p = new FlipPress(1000, 125);
    expect(p.due(1100)).toBe(0);
    expect(p.up()).toBe(1);
  });
  test('held, it keeps going at the speed of the animation, and lifting adds nothing', () => {
    const p = new FlipPress(1000, 125), t = 1000 + HOLD_TO_RUN_MS;
    expect(p.due(t - 1)).toBe(0);
    expect(p.due(t)).toBe(1);
    expect(p.due(t + 60)).toBe(0);
    expect(p.due(t + 125)).toBe(1);
    expect(p.up()).toBe(0);
  });
  test('after a hitch it goes on from there: no burst of frames', () => {
    const p = new FlipPress(0, 100);
    expect(p.due(HOLD_TO_RUN_MS)).toBe(1);
    expect(p.due(HOLD_TO_RUN_MS + 1000)).toBe(1);
    expect(p.due(HOLD_TO_RUN_MS + 1050)).toBe(0);
    expect(p.due(HOLD_TO_RUN_MS + 1100)).toBe(1);
  });
  test('a slow first press still counts as a tap when the timer had no turn yet', () => {
    expect(new FlipPress(0, 100).up()).toBe(1);
  });
});

test('the two stand on top of each other where one fits beside the drawing and both do not', () => {
  expect(stacks(170, 64)).toBe(false); // 12 from the panel, 64, 8 between them, 64: room for both
  expect(stacks(110, 64)).toBe(true);
  expect(stacks(50, 48)).toBe(true); // a phone: all but 10 px of it
  expect(stacks(13, 64)).toBe(false); // the drawing goes all the way to the panel
});

describe('the right button on the last frame', () => {
  const at = { cur: 2, count: 4, max: 240, clip: false, kind: 'link' as const };
  test('makes the next frame, the way the last one was made', () => {
    expect(rightDoes(at)).toBe('next');
    expect(rightDoes({ ...at, cur: 3 })).toBe('link');
    expect(rightDoes({ ...at, cur: 3, kind: 'new' })).toBe('new');
  });
  test('goes round to the first where a frame more makes no sense: a full animation, or one as long as its video', () => {
    expect(rightDoes({ ...at, cur: 239, count: 240 })).toBe('next');
    expect(rightDoes({ ...at, cur: 3, clip: true })).toBe('next');
  });
});
