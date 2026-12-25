import { describe, expect, test } from 'vitest';
import { deeper, lightAt, paler } from '../../src/render/matte';
import type { RGB } from '../../src/render/pieces';

const sum = (c: RGB) => c[0] + c[1] + c[2];

describe('the light on matte paint', () => {
  test('level paint is the color that was picked', () => expect(lightAt(0, 0, 1)).toBeCloseTo(0, 6));

  test('a slope to the top left catches light, one to the bottom right turns away', () => {
    const slope = (x: number, y: number) => { const l = Math.hypot(x, y, 1); return lightAt(x / l, y / l, 1 / l); };
    expect(slope(-0.4, -0.5)).toBeGreaterThan(0.3);
    expect(slope(0.4, 0.5)).toBeLessThan(-0.3);
    for (const [x, y] of [[-9, -9], [9, 9], [9, -9], [0, 40], [-40, 0]]) { expect(slope(x, y)).toBeGreaterThanOrEqual(-1); expect(slope(x, y)).toBeLessThanOrEqual(1); }
  });

  test('away from the light it is a deeper shade of its own color, not black', () => {
    const orange: RGB = [0.85, 0.28, 0.06], d = deeper(orange);
    expect(sum(d)).toBeLessThan(sum(orange) * 0.8);
    expect(d[0]).toBeGreaterThan(0.45);
    expect(d[0] / d[1]).toBeGreaterThan(orange[0] / orange[1]); // more of its color, not grayer
    expect(deeper([1, 1, 1])[0]).toBeGreaterThan(0.7); // white paint gets a soft gray
  });

  test('toward it, a paler one that is still that color', () => {
    const blue: RGB = [0.18, 0.37, 0.7], p = paler(blue);
    expect(sum(p)).toBeGreaterThan(sum(blue));
    expect(p[2] - p[0]).toBeGreaterThan(0.2);
    for (const v of paler([1, 1, 1])) expect(v).toBeLessThanOrEqual(1);
  });
});
