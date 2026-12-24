import { describe, expect, it } from 'vitest';
import { MATERIALS, bitsOf, materialSpill, showsStyles, spacing, usesSecond, validBits } from '../../src/model/materials';
import { MATERIAL_BRUSHES, isMaterial, strokeSpill } from '../../src/model/mixed-media';
import { IDENTITY, type StrokeItem } from '../../src/model/types';

const stroke = (o: Partial<StrokeItem>): StrokeItem => ({
  id: 's', kind: 'stroke', brush: 'sequins', color: '#ff0000', size: 40, opacity: 1, points: [0, 0, 100, 0], seed: 1, boil: { type: 'none', amp: 0, scale: 1, mode: 'steps', fps: 8, speed: 1 } as unknown as StrokeItem['boil'], transform: IDENTITY, ...o,
});

describe('materials', () => {
  it('describes every material, and each one starts with settings it offers', () => {
    expect(Object.keys(MATERIALS).sort()).toEqual([...MATERIAL_BRUSHES].sort());
    for (const b of MATERIAL_BRUSHES) {
      const m = MATERIALS[b];
      expect(m.colors, b).toContain(m.def.colors);
      expect(!!m.styles, b).toBe(m.def.style !== undefined);
      if (m.styles) expect(m.styles.map(([id]) => id), b).toContain(m.def.style);
      if (m.colors.includes('own')) expect(m.own?.length, b).toBeGreaterThan(0);
      for (const id of Object.keys(m.owns ?? {})) expect(m.styles!.map(([s]) => s), b).toContain(id);
      expect(validBits(m.def, b)).toEqual(m.def);
    }
  });

  it('checks settings from a file', () => {
    expect(validBits(undefined, 'sequins')).toEqual(MATERIALS.sequins.def);
    expect(validBits({ amount: 500, colors: 'nope', style: 'nope' }, 'sequins')).toEqual({ ...MATERIALS.sequins.def, amount: 100 });
    expect(validBits({ amount: NaN, colors: 'bright', style: 'flat' }, 'sequins')).toEqual({ amount: MATERIALS.sequins.def.amount, colors: 'bright', style: 'flat' });
    expect(validBits({ amount: 33.4, colors: 'own', style: 'dots' }, 'acrylic')).toEqual({ amount: 33, colors: 'mine' }); // paint has no colors of its own, and no styles
    expect(validBits('x', 'washi')).toEqual(MATERIALS.washi.def);
  });

  it('reads a stroke without settings as the plain material', () => {
    expect(bitsOf(stroke({}))).toEqual(MATERIALS.sequins.def);
    expect(bitsOf(stroke({ bits: { amount: 10, colors: 'two', style: 'cups' } }))).toEqual({ amount: 10, colors: 'two', style: 'cups' });
  });

  it('knows when the second color and the styles matter', () => {
    expect(usesSecond({ amount: 1, colors: 'two' })).toBe(true);
    expect(usesSecond({ amount: 1, colors: 'mine' })).toBe(false);
    expect(showsStyles('washi', { amount: 1, colors: 'mine' })).toBe(true);
    expect(showsStyles('leaf', { amount: 1, colors: 'mine' })).toBe(false); // gold or silver is its own color
    expect(showsStyles('leaf', { amount: 1, colors: 'own' })).toBe(true);
    expect(showsStyles('yarn', { amount: 1, colors: 'mine' })).toBe(false);
  });

  it('packs pieces closer the more there are', () => {
    expect(spacing(10, 0)).toBeGreaterThan(40);
    expect(spacing(10, 100)).toBeLessThan(10.1);
    for (let a = 10; a <= 100; a += 10) expect(spacing(10, a)).toBeLessThan(spacing(10, a - 10));
    expect(spacing(10, 400)).toBe(spacing(10, 100));
  });

  it('leaves room for what lands beside the stroke', () => {
    for (const b of MATERIAL_BRUSHES) {
      expect(isMaterial(b)).toBe(true);
      expect(strokeSpill(b, 60, [0, 0, 5, 5]), b).toBe(materialSpill(b, 60));
      expect(materialSpill(b, 60), b).toBeGreaterThan(0);
    }
    expect(materialSpill('splatter', 100)).toBeGreaterThan(150);
  });
});
