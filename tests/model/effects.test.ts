import { describe, expect, test } from 'vitest';
import { drawnVals, fxWords, LAYER_LOOKS, layerLook, layerLooksAt, LOOKS, MAX_LAYER_LOOKS, MIXES, mixFx, patchLook, setFx, swapLook, validFx, valsAt } from '../../src/model/looks';
import { createProject } from '../../src/model/project';
import type { LayerLook, Project } from '../../src/model/types';

const N = 6, none = Array.from({ length: N }, () => null);
const effect = (over?: LayerLook['over']): LayerLook => ({ ...layerLook('halftone', 'a', 1080, 1920, '#000000', '#ffffff'), amount: 60, size: 20, ...(over ? { over } : {}) });
const amounts = (l: LayerLook) => none.map((_, f) => valsAt(l, f, N).amount);

describe('drawing a setting over the frames', () => {
  test('changes only the frames the pen went over', () => {
    const l = drawnVals(effect(), 'amount', [null, 10, 20, null, null, null]);
    expect(l.over).toBe('hand');
    expect(amounts(l)).toEqual([60, 10, 20, 60, 60, 60]);
    expect(valsAt(l, 1, N)).toEqual({ amount: 10, size: 20, mix: 100 }); // the other settings are left alone
    expect(l.keys!.map(Boolean)).toEqual([true, true, true, true, false, false]); // the rest carry on
  });
  test('picking By hand keeps what the settings did until then', () => {
    for (const over of ['random', 'grow', 'shrink', 'pulse'] as const) {
      const before = effect(over), after = drawnVals(before, 'amount', none);
      expect(amounts(after)).toEqual(amounts(before).map(Math.round));
      for (let f = 0; f < N; f++) expect(Math.abs(valsAt(after, f, N).size - valsAt(before, f, N).size)).toBeLessThan(0.06);
    }
  });
  test('a slider then counts from its frame until the next one set by hand', () => {
    let p: Project = { ...createProject({ name: 'T', width: 1080, height: 1920, background: '#fff' }), anim: { count: N, fps: 8, onion: false } };
    const id = p.layers[0].id;
    p = setFx(p, id, { list: [drawnVals(effect(), 'amount', [null, null, null, null, 5, null])] });
    p = patchLook(p, id, 'a', { amount: 90 }, 2);
    expect(amounts(p.layers[0].fx!.list[0])).toEqual([60, 60, 90, 90, 5, 60]);
  });
  test('swapping an effect leaves the others alone', () => {
    const p0 = createProject({ name: 'T', width: 1080, height: 1920, background: '#fff' }), id = p0.layers[0].id;
    const p = setFx(p0, id, { list: [effect(), { ...effect(), id: 'b' }], turns: 'turns' });
    const q = swapLook(p, id, { ...effect(), amount: 1 });
    expect(q.layers[0].fx).toEqual({ list: [{ ...effect(), amount: 1 }, { ...effect(), id: 'b' }], turns: 'turns' });
    expect(swapLook(p0, id, effect())).toBe(p0);
  });
});

describe('ready-made mixes', () => {
  test('are effects a layer can have, sized for the drawing, and survive a save', () => {
    let i = 0;
    for (const m of MIXES) {
      expect(m.list.length).toBeLessThanOrEqual(MAX_LAYER_LOOKS);
      const big = mixFx(m, () => `x${i++}`, 1080, 1920, '#112233', '#445566'), small = mixFx(m, () => 'y', 540, 960, '#112233', '#445566');
      expect(new Set(big.list.map((l) => l.id)).size).toBe(m.list.length);
      expect(validFx(JSON.parse(JSON.stringify(big)))).toEqual(big);
      big.list.forEach((l, k) => {
        expect(LAYER_LOOKS).toContain(l.kind);
        const s = LOOKS[l.kind].size;
        if (s?.px && small.list[k].size > s.min) expect(Math.abs(small.list[k].size - l.size / 2)).toBeLessThanOrEqual(0.5);
        if (LOOKS[l.kind].styles) expect(LOOKS[l.kind].styles!.map(([id]) => id)).toContain(l.style);
      });
    }
  });
  test('one that takes turns shows another effect on every frame', () => {
    const m = MIXES.find((x) => x.turns === 'shuffle')!, p = createProject({ name: 'T', width: 1080, height: 1920, background: '#fff' });
    let i = 0;
    const l = setFx(p, p.layers[0].id, mixFx(m, () => `x${i++}`, 1080, 1920, '#000000', '#ffffff')).layers[0];
    const seen = Array.from({ length: 12 }, (_, f) => layerLooksAt(l, { cel: f, count: 12, step: 0, steps: 4 }));
    for (const s of seen) expect(s).toHaveLength(1);
    const names = seen.map((s) => `${s[0].look.kind}${s[0].look.style}`);
    names.forEach((n, f) => expect(n).not.toBe(names[(f + 1) % 12]));
  });
});

describe('what a layer wears, in a word or two', () => {
  const wears = (...kinds: [LayerLook['kind'], off?: true][]) => fxWords({ list: kinds.map(([k, off], i) => ({ ...layerLook(k, `${i}`, 1080, 1920, '#000000', '#ffffff'), ...(off ? { off } : {}) })) });
  test('nothing, one by its name, and how many more', () => {
    expect([fxWords(undefined), wears()]).toEqual(['None', 'None']);
    expect(wears(['halftone'])).toBe('Halftone');
    expect(wears(['negative'], ['halftone'], ['crumple'])).toBe('Negative +2');
  });
  test('hidden ones and "As it is" do not count', () => {
    expect(wears(['halftone', true], ['negative'])).toBe('Negative');
    expect(wears(['plain'], ['halftone'])).toBe('Halftone');
    expect(wears(['halftone', true])).toBe('Hidden');
  });
});
