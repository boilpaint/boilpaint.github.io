import { describe, expect, test } from 'vitest';
import { canvasToScreen, fitClear, fitView, screenToCanvas, zoomAround, type View } from '../../src/render/view';

describe('view', () => {
  test('fitView centers a 1080x1920 canvas in a 1600x1000 screen', () => {
    const v = fitView(1080, 1920, 1600, 1000);
    expect(v.rotation).toBe(0);
    expect(v.scale).toBeCloseTo(920 / 1920, 9);
    const [x0, y0] = canvasToScreen(v, 0, 0);
    const [x1, y1] = canvasToScreen(v, 1080, 1920);
    expect(y0).toBeCloseTo(40, 6);
    expect(y1).toBeCloseTo(960, 6);
    expect((x0 + x1) / 2).toBeCloseTo(800, 6);
    expect(x1 - x0).toBeCloseTo(1080 * (920 / 1920), 6);
  });

  test('fitView respects a custom margin and a wide canvas', () => {
    const v = fitView(2000, 1000, 1000, 1000, 0);
    expect(v.scale).toBeCloseTo(0.5, 9);
    expect(canvasToScreen(v, 0, 0)).toEqual([0, 250]);
  });

  test('screenToCanvas inverts canvasToScreen', () => {
    const v: View = { scale: 1.7, tx: 123.4, ty: -56.7, rotation: 0.6 };
    for (const [x, y] of [[0, 0], [100, 250], [-30, 999.5]]) {
      const [sx, sy] = canvasToScreen(v, x, y);
      const [cx, cy] = screenToCanvas(v, sx, sy);
      expect(cx).toBeCloseTo(x, 9);
      expect(cy).toBeCloseTo(y, 9);
    }
  });

  test('canvasToScreen applies rotation', () => {
    const v: View = { scale: 2, tx: 10, ty: 20, rotation: Math.PI / 2 };
    const [x, y] = canvasToScreen(v, 1, 0);
    expect(x).toBeCloseTo(10, 9);
    expect(y).toBeCloseTo(22, 9);
  });

  test('zoomAround keeps the focus point fixed', () => {
    const v: View = { scale: 0.8, tx: 50, ty: 70, rotation: 0.3 };
    const before = screenToCanvas(v, 400, 300);
    const z = zoomAround(v, 2.5, 400, 300);
    expect(z.scale).toBeCloseTo(2, 9);
    expect(z.rotation).toBe(0.3);
    const after = screenToCanvas(z, 400, 300);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
  });

  test('zoom clamps to 0.1..8', () => {
    const v: View = { scale: 1, tx: 0, ty: 0, rotation: 0 };
    expect(zoomAround(v, 100, 10, 10).scale).toBe(8);
    expect(zoomAround(v, 0.001, 10, 10).scale).toBe(0.1);
    // Clamped zoom still keeps the focus fixed.
    const z = zoomAround(v, 100, 10, 10);
    expect(screenToCanvas(z, 10, 10)[0]).toBeCloseTo(10, 9);
  });
});

describe('room for the drawing', () => {
  // A 1280 x 800 screen: a panel at each side, the timeline below, and the top bar's two groups above the panels.
  const studio = { l: 296, t: 0, r: 984, b: 572 }, simple = { l: 72, t: 0, r: 1172, b: 572 };
  const groups = [{ l: 8, t: 8, r: 296, b: 48 }, { l: 984, t: 8, r: 1272, b: 48 }];
  const box = (w: number, h: number, v: View) => { const [l, t] = canvasToScreen(v, 0, 0), [r, b] = canvasToScreen(v, w, h); return { l, t, r, b }; };
  const touches = (p: { l: number; t: number; r: number; b: number }, m: number) => groups.some((g) => p.l < g.r + m && p.r > g.l - m && p.t < g.b + m && p.b > g.t - m);

  test('a tall page goes all the way up between the panels, in the middle', () => {
    const p = box(1080, 1920, fitClear(1080, 1920, studio, groups, 13));
    expect(p.t).toBeCloseTo(13, 6);
    expect(p.b).toBeCloseTo(559, 6);
    expect((p.l + p.r) / 2).toBeCloseTo(640, 6);
  });

  test('a wide page that would run into the top bar starts under it', () => {
    const p = box(1920, 1080, fitClear(1920, 1080, simple, groups, 13));
    expect(p.t).toBeCloseTo(48 + 13, 6);
    expect(p.b).toBeCloseTo(559, 6);
    expect((p.l + p.r) / 2).toBeCloseTo(622, 6); // between the rail and the colors
  });

  test('a low page stays in the middle of the whole height when it clears the top bar there', () => {
    const p = box(1920, 640, fitClear(1920, 640, simple, groups, 13));
    expect(p.r - p.l).toBeCloseTo(1100 - 26, 6);
    expect((p.t + p.b) / 2).toBeCloseTo(286, 6);
    expect(touches(p, 13)).toBe(false);
  });

  test('a page a little too wide goes between the groups if it is bigger there than under them', () => {
    const p = box(1240, 1000, fitClear(1240, 1000, simple, groups, 13));
    expect(p.t).toBeLessThan(48);
    expect(p.l).toBeGreaterThanOrEqual(296 + 13 - 1e-6);
    expect(p.r).toBeLessThanOrEqual(984 - 13 + 1e-6);
    expect(touches(p, 12.9)).toBe(false);
  });

  test('on a phone, where nothing fits between the groups, it goes under them', () => {
    const p = box(1080, 1920, fitClear(1080, 1920, { l: 0, t: 0, r: 360, b: 640 }, [{ l: 8, t: 8, r: 176, b: 48 }, { l: 184, t: 8, r: 352, b: 48 }], 13));
    expect(p.t).toBeGreaterThanOrEqual(48 + 13 - 1e-6);
    expect(p.b).toBeLessThanOrEqual(640 - 13 + 1e-6);
  });

  test('no top bar (everything hidden): it is the plain fit', () => {
    const v = fitClear(1080, 1920, { l: 0, t: 0, r: 1280, b: 800 }, [], 13), w = fitView(1080, 1920, 1280, 800, 13);
    expect(v).toEqual(w);
  });
});
