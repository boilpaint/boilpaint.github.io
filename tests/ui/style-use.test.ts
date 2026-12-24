import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const css = readFileSync('src/ui/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const code = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim().replace(/\s+/g, ' '), body: m[2] }));

describe('style.css and the app go together', () => {
  test('every class it styles is made somewhere', () => {
    const made = new Set(code.match(/\bbp-[\w-]+/g));
    const starts = [...code.matchAll(/\b(bp-[\w-]*-)\$\{/g)].map((m) => m[1]); // `bp-crop-${side}`
    const styled = [...new Set(rules.flatMap((r) => r.sel.match(/\.bp-[\w-]+/g) ?? []))].map((c) => c.slice(1));
    expect(styled.filter((c) => !made.has(c) && !starts.some((s) => c.startsWith(s)))).toEqual([]);
  });
  test('only panels, cards and pages have an outline: a control is a fill', () => {
    const panels = [
      '.bp-popover', '.bp-menu', '.bp-modal', '.bp-selbar', '.bp-tb', '.bp-framestep', '.bp-framebar', '.bp-side', '.bp-tab', '.bp-timeline', '.bp-rail', '.bp-palette', '.bp-compact', // panels
      '.bp-tile-art', '.bp-safety', '.bp-savebanner', // cards
      '.bp-frame', '.bp-aspect', '.bp-place-art', '.bp-crop-box', // pages and pictures
    ];
    const outlined = rules.filter((r) => /(^|;)\s*border:\s*[\d.]+px (solid|dashed)/.test(r.body) || /inset 0 0 0 [\d.]+px var\(--bp-(line|line2|accent|ink)\)/.test(r.body)).map((r) => r.sel);
    const drawn = ['.bp-caret', '.bp-tl-block.key.blank::before', '.bp-pair-sw']; // a triangle, a hollow keyframe, a color that may be as light as its panel
    expect(outlined.filter((s) => !s.split(',').every((x) => panels.some((p) => new RegExp(`${p.replace('.', '\\.')}(?![\\w-])[^ ]*$`).test(x.trim())) || drawn.includes(x.trim())))).toEqual([]);
  });
});
