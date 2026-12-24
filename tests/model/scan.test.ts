import { describe, expect, test } from 'vitest';
import { maxGap, NEW_SCAN, scanGrainOffset, scanOn, sheetEdge, sheetPose, sheetSeed, withEdge } from '../../src/model/scan';
import { createProject } from '../../src/model/project';

describe('print & scan', () => {
  test('sheetPose stays within the limits', () => {
    for (let s = 0; s <= 500; s++) {
      const { dx, dy, rot } = sheetPose(s, 100, 1920, 1080);
      expect(Math.abs(dx)).toBeLessThanOrEqual(19.2);
      expect(Math.abs(dy)).toBeLessThanOrEqual(19.2);
      expect(Math.abs(rot)).toBeLessThanOrEqual(0.0262);
    }
    expect(sheetPose(7, 0, 1920, 1080)).toEqual({ dx: 0, dy: 0, rot: 0 });
  });
  test('sheetPose is the same for the same seed and differs between seeds', () => {
    expect(sheetPose(3, 60, 1000, 1000)).toEqual(sheetPose(3, 60, 1000, 1000));
    expect(sheetPose(3, 60, 1000, 1000)).not.toEqual(sheetPose(4, 60, 1000, 1000));
  });
  test('sheetSeed uses the cel for animations and the boil frame for stills', () => {
    expect(sheetSeed(5, 2, 10)).toBe(5);
    expect(sheetSeed(0, 2, 1)).toBe(2);
  });
  test('grain moves per seed, inside the tile', () => {
    const a = scanGrainOffset(1), b = scanGrainOffset(2);
    expect(a).not.toEqual(b);
    for (const v of [...a, ...b]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(512); }
  });
  test('no sheet leaves a wider gap than maxGap', () => {
    for (const [w, h] of [[1080, 1920], [1920, 1080], [500, 500], [4096, 300]]) {
      let most = 0;
      for (let s = 0; s <= 2000; s++) {
        const { dx, dy, rot } = sheetPose(s, 100, w, h), c = Math.cos(rot), n = Math.sin(rot);
        for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) { // where each corner of the view falls on the sheet
          const a = x - w / 2 - dx, b = y - h / 2 - dy, u = w / 2 + c * a + n * b, v = h / 2 - n * a + c * b;
          most = Math.max(most, -u, -v, u - w, v - h);
        }
      }
      expect(most).toBeLessThanOrEqual(maxGap(w, h));
      expect(most).toBeGreaterThan(maxGap(w, h) * 0.7);
    }
  });
  test('the sheet edge: new ones are filled in, older ones stay as they were', () => {
    expect(sheetEdge(NEW_SCAN)).toBe('fill');
    expect(sheetEdge({ strength: 60, edge: true })).toBe('shadow');
    expect(sheetEdge({ strength: 60, edge: false })).toBe('plain');
    for (const e of ['fill', 'plain', 'shadow'] as const) expect(sheetEdge(withEdge(NEW_SCAN, e))).toBe(e);
    expect(withEdge({ strength: 30, edge: true, fill: true, dust: true }, 'plain')).toEqual({ strength: 30, edge: false, dust: true });
  });
  test('scanOn needs a strength above 0', () => {
    const p = createProject({ name: 's', width: 100, height: 100, background: '#fff' });
    expect(scanOn(p)).toBe(false);
    expect(scanOn({ ...p, scan: { strength: 0, edge: true } })).toBe(false);
    expect(scanOn({ ...p, scan: { strength: 40, edge: false } })).toBe(true);
  });
});
