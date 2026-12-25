import { describe, expect, test } from 'vitest';
import { EXTRAS, extraDefaults, MOVES } from '../../src/model/boils';
import type { BoilFx, BoilSetting } from '../../src/model/types';
import { boilFragment, boilNumbers, boilProgram, effectPad, uniformsIn, wobbleOf } from '../../src/render/shaders';

const all: BoilFx = extraDefaults;

describe('the boil programs', () => {
  test('one for each way to move, and what goes on top is part of its name', () => {
    expect(boilProgram({ type: 'boil', strength: 50 })).toBe('boil');
    expect(boilProgram({ type: 'boil', strength: 50, wide: 60 })).toBe('boil');
    expect(boilProgram({ type: 'boil', strength: 0 })).toBe('none');
    expect(boilProgram({ type: 'reshuffle', strength: 50 })).toBe('none'); // (its layings are pictures of their own)
    expect(boilProgram({ type: 'none', strength: 50, fx: { glow: all.glow, sparkle: all.sparkle } })).toBe('none+sparkle+glow');
    expect(boilProgram({ type: 'sparkle', strength: 50 })).toBe('boil+sparkle'); // an older drawing
  });

  test('every number a program asks for is given to it', () => {
    const given = new Set(['uTex', 'uInv', 'uSrcSize', 'uPost', 'uOpacity']);
    for (const type of MOVES) {
      const b: BoilSetting = { type, strength: 80, fx: all }, numbers = boilNumbers(b, 1, 3, 12.5), code = boilFragment(boilProgram(b));
      const lines = code.split('\n'), kinds: Record<number, string> = { 1: 'float', 2: 'vec2', 3: 'vec3', 4: 'vec4' };
      for (const [name, v] of Object.entries(numbers)) { expect(lines).toContain(`uniform ${kinds[v.length]} ${name};`); expect(v.every(Number.isFinite)).toBe(true); }
      const movesOnly = new Set(['uWay']);
      for (const u of uniformsIn(code)) if (!given.has(u) && !(u in numbers)) expect(movesOnly.has(u) && ['boil', 'shake', 'reshuffle', 'none'].includes(type)).toBe(true);
    }
  });

  test('a program has only the code it needs', () => {
    const plain = boilFragment('none');
    expect(plain).toContain('#define NONE');
    for (const k of EXTRAS) expect(plain).not.toContain(`#define ${k.toUpperCase()}\n`);
  });

  test('numbers loop: the first step after the last is the first one again, apart from the dice', () => {
    const b: BoilSetting = { type: 'wave', strength: 80, fx: { glow: all.glow } };
    expect(boilNumbers(b, 0, 4, 3).uPhase).toEqual([0]);
    expect(boilNumbers(b, 3, 4, 3).uPhase).toEqual([0.75]);
  });
});

describe('how far an effect reaches', () => {
  test('grows with strength and covers the classic 100', () => {
    expect(effectPad({ type: 'boil', strength: 300 })).toBeGreaterThan(effectPad({ type: 'boil', strength: 100 }));
    expect(effectPad({ type: 'glow', strength: 100 })).toBeGreaterThanOrEqual(18);
    expect(effectPad({ type: 'wiggle', strength: 300 })).toBeGreaterThan(45);
    expect(effectPad({ type: 'none', strength: 300 })).toBe(2);
    expect(effectPad({ type: 'boil', strength: 9999 })).toBe(effectPad({ type: 'boil', strength: 300 }));
  });

  test('takes in what goes on top', () => {
    const still: BoilSetting = { type: 'none', strength: 0 };
    expect(effectPad({ ...still, fx: { glow: { amount: 50, size: 60 } } })).toBeGreaterThanOrEqual(60);
    expect(effectPad({ ...still, fx: { echo: { amount: 50, far: 40 } } })).toBeGreaterThanOrEqual(40);
    const near = effectPad({ ...still, fx: { sparkle: { ...all.sparkle!, around: undefined } } }), around = effectPad({ ...still, fx: { sparkle: { ...all.sparkle!, around: true } } });
    expect(near).toBeGreaterThanOrEqual(15);
    expect(around).toBeGreaterThan(near + 20);
  });
});

test('a modifier wobbles by the same numbers, and not at all for the ways it does not have', () => {
  const [freq, amp, x, y] = wobbleOf({ type: 'boil', strength: 100 }, 5);
  expect([freq * 24, amp, x + 0, y + 0]).toEqual([1, 6, 0, 0]);
  expect(wobbleOf({ type: 'boil', strength: 100, wide: 100 }, 5)).toEqual(wobbleOf({ type: 'wiggle', strength: 100 }, 5));
  expect(Math.hypot(...wobbleOf({ type: 'shake', strength: 100 }, 5).slice(2))).toBeGreaterThan(0);
  expect(wobbleOf({ type: 'slices', strength: 100 }, 5)).toEqual([0, 0, 0, 0]);
  expect(wobbleOf(undefined, 5)).toEqual([0, 0, 0, 0]);
});

test('the quad shader takes every paper and scan setting', async () => {
  const { QUAD_FS, QUAD_VS, uniformsIn } = await import('../../src/render/shaders');
  expect(uniformsIn(QUAD_VS, QUAD_FS).sort()).toEqual(['uBed', 'uCanvasSize', 'uDust', 'uDustOn', 'uEdge', 'uFill', 'uPaper', 'uPaperK', 'uPaperOff', 'uPaperSize', 'uScanK', 'uSheet', 'uSheetOn', 'uTape', 'uTapeM', 'uTapeOn', 'uTex', 'uToClip']);
});
