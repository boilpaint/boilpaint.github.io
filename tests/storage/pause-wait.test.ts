import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosaver, MAX_UNSAVED_MS, pauseWait, type PenState } from '../../src/storage/db';
import type { Project } from '../../src/model/types';

describe('pauseWait', () => {
  it('never saves during a stroke, however long it has been', () => {
    expect(pauseWait({ down: true, idleMs: 0 }, 0, MAX_UNSAVED_MS * 2, 800)).toBeGreaterThan(0);
  });
  it('quick saves do not wait', () => expect(pauseWait({ down: false, idleMs: 0 }, 5, 800, 800)).toBe(0));
  it('slow saves wait for a longer pause, up to 3 s', () => {
    expect(pauseWait({ down: false, idleMs: 200 }, 200, 800, 800)).toBe(1400);
    expect(pauseWait({ down: false, idleMs: 0 }, 5000, 800, 800)).toBe(3000);
    expect(pauseWait({ down: false, idleMs: 3000 }, 5000, 800, 800)).toBe(0);
  });
  it('unsaved work does not wait for ever', () => expect(pauseWait({ down: false, idleMs: 0 }, 5000, MAX_UNSAVED_MS, 800)).toBe(0));
});

describe('Autosaver with a pen', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('holds the save until the pen lifts, then saves the newest; flush saves at once', async () => {
    const pen: PenState = { down: true, idleMs: 0 };
    const saved: string[] = [];
    const s = new Autosaver(async (p) => { saved.push(p.name); }, 800, undefined, undefined, () => pen);
    s.schedule({ name: 'one' } as Project);
    await vi.advanceTimersByTimeAsync(5000);
    s.schedule({ name: 'two' } as Project);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual([]);
    pen.down = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual(['two']);
    pen.down = true;
    s.schedule({ name: 'three' } as Project);
    await s.flush();
    expect(saved).toEqual(['two', 'three']);
  });
});
