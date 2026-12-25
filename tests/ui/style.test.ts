import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { contrast, SCHEME_IDS, schemeVars } from '../../src/ui/theme';

// The controls grew one at a time once, to 13 corner sizes and 8 text sizes. style.css has one small set now, and this
// keeps it: a size that isn't in the set needs a reason, and a line below.

const sheet = readFileSync('src/ui/style.css', 'utf8'), css = sheet.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  sel: m[1].trim().replace(/\s+/g, ' '),
  decls: m[2].split(';').map((d) => d.trim()).filter(Boolean).map((d): [string, string] => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
}));
/** Every use of these properties, as "selector { property: value }", that `ok` doesn't accept. */
const others = (props: string[], ok: (value: string, sel: string) => boolean) =>
  rules.flatMap((r) => r.decls.filter(([p, v]) => props.includes(p) && !ok(v, r.sel)).map(([p, v]) => `${r.sel} { ${p}: ${v} }`));
const every = (allowed: string[]) => (v: string) => v.replace(/\s*\/\s*/g, ' ').split(/\s+/).every((x) => allowed.includes(x));
const variable = (name: string) => rules.find((r) => r.sel === ':root')!.decls.find(([p]) => p === name)?.[1];

describe('one set of sizes', () => {
  test('every comment is closed, so none swallows a rule', () => {
    expect((sheet.match(/\/\*[\s\S]*?\*\//g) ?? []).filter((c) => c.includes('{')).map((c) => c.slice(0, 80))).toEqual([]);
    expect(css.split('{').length).toBe(css.split('}').length);
  });
  test('the set', () => {
    expect(['--bp-r', '--bp-r-in', '--bp-r-xs'].map(variable)).toEqual(['16px', '10px', '4px']);
    expect(['--bp-g1', '--bp-g2', '--bp-g3'].map(variable)).toEqual(['4px', '8px', '12px']);
    expect(['--bp-t-lg', '--bp-t', '--bp-t-sm'].map(variable)).toEqual(['15px', '13px', '11px']);
  });
  test('corners come from it, or are round', () => {
    expect(others(['border-radius'], every(['0', '50%', 'inherit', 'var(--bp-r)', 'var(--bp-r-in)', 'var(--bp-r-xs)']))).toEqual([]);
  });
  test('gaps come from it', () => {
    expect(others(['gap', 'row-gap', 'column-gap'], every(['0', 'inherit', 'var(--bp-g1)', 'var(--bp-g2)', 'var(--bp-g3)']))).toEqual([]);
  });
  test('text comes from it', () => {
    const big = ['.bp-ptitle', '.bp-plus']; // the app's name and the big + on the list of drawings
    expect(others(['font-size'], (v, sel) => big.includes(sel) || every(['inherit', 'var(--bp-t-lg)', 'var(--bp-t)', 'var(--bp-t-sm)'])(v))).toEqual([]);
    expect(others(['font'], (v) => v === 'inherit')).toEqual([]);
  });
});

describe('fills', () => {
  const split = (s: string) => { // the parts of a color-mix, commas inside brackets left alone
    const out = ['']; let depth = 0;
    for (const c of s) { if (c === ',' && !depth) { out.push(''); continue; } depth += c === '(' ? 1 : c === ')' ? -1 : 0; out[out.length - 1] += c; }
    return out.map((x) => x.trim());
  };
  /** What a color of style.css comes to in a scheme. */
  const color = (v: string, scheme: Record<string, string>): string => {
    if (v.startsWith('#')) return v;
    const name = v.match(/^var\((--[\w-]+)\)$/)?.[1];
    if (name) return color(scheme[name] ?? variable(name)!, scheme);
    const [, a, b] = split(v.match(/^color-mix\((.*)\)$/)![1]), share = Number(a.match(/([\d.]+)%$/)![1]) / 100;
    const rgb = (x: string) => [1, 3, 5].map((i) => parseInt(color(x, scheme).slice(i, i + 2), 16));
    const [p, q] = [rgb(a.replace(/\s*[\d.]+%$/, '')), rgb(b)];
    return '#' + p.map((x, i) => Math.round(x * share + q[i] * (1 - share)).toString(16).padStart(2, '0')).join('');
  };
  test('words read on every one, in all four schemes', () => {
    for (const id of SCHEME_IDS) {
      const s = schemeVars(id), on = (ink: string, fill: string) => contrast(color(variable(ink)!, s), color(variable(fill)!, s));
      for (const fill of ['--bp-fill', '--bp-fill-2', '--bp-fill-3']) expect(on('--bp-ink', fill), `${id} ink on ${fill}`).toBeGreaterThanOrEqual(4.5);
      for (const fill of ['--bp-panel', '--bp-field', '--bp-fill']) expect(on('--bp-soft', fill), `${id} soft on ${fill}`).toBeGreaterThanOrEqual(4.5); // on the darker two, quiet words are ink
      for (const fill of ['--bp-panel', '--bp-fill']) expect(on('--bp-red', fill), `${id} red on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  test('each step is darker than the one before', () => {
    for (const id of SCHEME_IDS) {
      const s = schemeVars(id), dark = ['--bp-panel', '--bp-fill', '--bp-fill-2', '--bp-fill-3', '--bp-accent'].map((v) => contrast('#ffffff', color(variable(v)!, s)));
      for (let i = 1; i < dark.length; i++) expect(dark[i], `${id} step ${i}`).toBeGreaterThan(dark[i - 1] * 1.04);
    }
  });
});
