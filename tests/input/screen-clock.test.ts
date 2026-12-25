import { describe, expect, test } from 'vitest';
import { FingerHold, FINGER_HOLD_MS } from '../../src/input/finger-hold';
import { ScreenClock } from '../../src/input/screen-clock';

const run = (c: ScreenClock, from: number, to: number, every: number) => { for (let t = from; t <= to; t += every) c.tick(t); };

describe('a clock that stands still while the screen does', () => {
  test('it goes like any other while screens come, at 60, 120 or 25 a second', () => {
    for (const every of [16, 8, 40]) {
      const c = new ScreenClock();
      run(c, 1000, 1480, every);
      expect(c.ms).toBeCloseTo(480, 0);
    }
  });
  test('a screen that took long counts as a short one: a stroke under a stuck app is no held pen', () => {
    const c = new ScreenClock(), h = new FingerHold();
    c.tick(0);
    h.down(1, 100, 100, c.ms, 1);
    c.tick(3000); // nothing moved for three seconds, for all we know
    expect(h.due(c.ms)).toBe(false);
    run(c, 3016, 3016 + FINGER_HOLD_MS, 16); // and it still doesn't, on a running app
    expect(h.due(c.ms)).toBe(true);
  });
  test('time never goes back', () => {
    const c = new ScreenClock();
    c.tick(100); c.tick(90); c.tick(106);
    expect(c.ms).toBeGreaterThanOrEqual(0);
    expect(c.ms).toBeLessThanOrEqual(16);
  });
});
