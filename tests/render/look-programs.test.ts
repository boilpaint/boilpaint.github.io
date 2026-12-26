import { describe, expect, it } from 'vitest';
import { defaultLook, LOOK_KINDS, LOOKS } from '../../src/model/looks';
import type { LookKind, Project } from '../../src/model/types';
import { lookFragment, lookProgram } from '../../src/render/look-shaders';
import { looksIn } from '../../src/render/small';

const KINDS = LOOK_KINDS.filter((k): k is Exclude<LookKind, 'plain'> => k !== 'plain');

describe('the program of a look', () => {
  it('is for one style of it', () => {
    const [first, second] = LOOKS.bw.styles!.map(([id]) => id);
    expect(lookProgram({ kind: 'bw', style: first })).toBe('bw:0');
    expect(lookProgram({ kind: 'bw', style: second })).toBe('bw:1');
    expect(lookFragment('bw', 0.5, 1)).toContain('#define STYLE 1\n');
  });
  it('is the first style’s when there are none, or for one this version does not know', () => {
    expect(lookProgram({ kind: 'crumple' })).toBe('crumple:0');
    expect(lookProgram({ kind: 'bw', style: 'nope' })).toBe('bw:0');
  });
  it('has no loop with a known number of turns: compilers write those out and take seconds', () => {
    for (const k of KINDS) expect(lookFragment(k, 0.5), k).not.toMatch(/for \(int \w+ = -?\d+; \w+ <=? \d+;/);
  });
});

describe('what it takes to paint a view', () => {
  const layer = (id: string, looks: object[], visible = true) => ({ id, kind: 'drawing', visible, opacity: 1, items: [], fx: { list: looks.map((l, i) => ({ ...defaultLook('bw'), ...l, id: id + i, mix: 100 })) } });
  const view = (...layers: object[]) => ({ width: 100, height: 100, layers }) as unknown as Project;
  it('is a program for each style that shows, once', () => {
    const [a, b] = LOOKS.bw.styles!.map(([id]) => id);
    const v = view(layer('x', [{ style: a }, { style: b }]), layer('y', [{ style: b }, { ...defaultLook('crumple') }]));
    expect(looksIn(v).map(lookProgram).sort()).toEqual(['bw:0', 'bw:1', 'crumple:0']);
  });
  it('leaves out what is hidden, turned off or plain', () => {
    expect(looksIn(view(layer('x', [{}], false), layer('y', [{ off: true }, { kind: 'plain' }])))).toEqual([]);
  });
});
