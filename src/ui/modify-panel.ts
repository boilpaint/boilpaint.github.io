import { CHANGE_LABELS, EDGE_LABELS, LOOK_EDGES, LOOKS } from '../model/looks';
import { BRIGHT, COLORS_LABELS, MATERIALS, PASTEL, showsStyles } from '../model/materials';
import type { BitColors, Bits, Look, LookChange, LookEdge, MaterialBrush, PaperType } from '../model/types';
import { PAPER_LABELS, PAPER_TYPES, paperTile } from '../render/paper';
import { choice, el, picks, slider } from './dom';

// The settings that modifiers and materials have besides a brush's size, opacity and boil. The rows of a look are the
// same for a Modify brush and for a layer's effect.

/** The two drawing colors, as they are now. `more`: colors to pick from, for a look that keeps its own (a layer's effect). */
export type Inks = () => { color: string; color2: string; more?: string[] };

const names = <T extends string>(pairs: readonly (readonly [T, string])[]) => Object.fromEntries(pairs) as Record<T, string>;

/** A round swatch; no color: see-through. */
function dot(color: string | null): HTMLElement {
  const d = el('span', 'bp-dot' + (color ? '' : ' clear'));
  if (color) d.style.background = color;
  return d;
}

const FIXED = { black: '#17161a', white: '#fdfbf6' };
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Whether two colors can't be told apart as swatches. */
const alike = (a: string, b: string): boolean => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 20; };

/** A label with swatches or little pictures beside it. */
function side(label: string, content: HTMLElement): HTMLElement {
  const row = el('div', 'bp-row bp-side-row');
  row.append(el('span', 'bp-row-label', label), content);
  return row;
}

/** A label over a row of little pictures. */
function under(label: string, content: HTMLElement): HTMLElement {
  const box = el('div', 'bp-choice');
  box.append(el('div', 'bp-row-label bp-sub', label), content);
  return box;
}

/** A look's own settings. `set` gets what changed (`live`: a slider on its way); 'mine' stands for the drawing colors. */
export function lookRows(get: () => Look, inks: Inks, set: (patch: Partial<Look>, live?: boolean) => void): HTMLElement {
  const box = el('div', 'bp-look-rows');
  /** Swatches to choose from: the fixed ones, then colors (the one in use first, if it isn't among them). */
  const swatches = (label: string, fixed: readonly ('black' | 'white' | 'clear')[], colors: readonly string[], on: string, pick: (v: string) => void) => {
    const known = (c: string) => fixed.some((x) => x !== 'clear' && alike(c, FIXED[x]));
    const all = [...new Set([...fixed, ...((fixed as readonly string[]).includes(on) ? [] : [on]), ...colors.filter((c) => !known(c))])].slice(0, 7);
    const name = (v: string) => ({ black: 'Black', white: 'White', clear: 'See-through' } as Record<string, string>)[v] ?? v;
    return side(label, picks('bp-picks', all, name, (v) => dot(v === 'clear' ? null : v === 'black' || v === 'white' ? FIXED[v] : v), on, pick));
  };
  const render = () => {
    const look = get(), m = LOOKS[look.kind], { color, color2, more } = inks();
    box.replaceChildren();
    if (m.styles) {
      const ids = m.styles.map(([id]) => id);
      box.appendChild(choice('Style', ids, names(m.styles), look.style ?? ids[0], (style) => { set({ style }); render(); })); // a style may have other settings
    }
    if (m.amount) box.appendChild(slider(m.amount.label, 0, 100, Math.round(look.amount), (amount) => set({ amount }, true), String).row);
    if (m.size) box.appendChild(slider(m.size.label, m.size.min, m.size.max, Math.round(look.size), (size) => set({ size }, true), String).row);
    if (m.angle !== undefined) box.appendChild(slider('Angle', 0, 180, Math.round(look.angle ?? m.angle) % 181, (angle) => set({ angle }, true), (v) => `${v}°`).row);
    const n = m.inks?.(look.style) ?? 0;
    if (more && n) {
      box.appendChild(swatches(n > 1 ? 'First' : 'Color', [], more, look.color ?? color, (v) => set({ color: v })));
      if (n > 1) box.appendChild(swatches('Second', [], more, look.color2 ?? color2, (v) => set({ color2: v })));
    }
    if (more && m.ink?.(look.style)) {
      box.appendChild(swatches('Ink', ['black'], more, look.color ?? 'black', (v) => set({ color: v === 'black' ? undefined : v })));
      box.appendChild(swatches('Between', ['white', 'clear'], more, look.clear ? 'clear' : look.color2 ?? 'white',
        (v) => set({ color2: v === 'white' || v === 'clear' ? undefined : v, clear: v === 'clear' ? true : undefined })));
    } else if (m.ink?.(look.style)) {
      type Ink = 'black' | 'mine'; type Ground = 'white' | 'mine' | 'clear';
      box.appendChild(side('Ink', picks<Ink>('bp-picks', ['black', 'mine'], (v) => (v === 'black' ? 'Black' : 'My color'), (v) => dot(v === 'black' ? FIXED.black : color),
        look.color ? 'mine' : 'black', (v) => set({ color: v === 'mine' ? 'mine' : undefined }))));
      box.appendChild(side('Between', picks<Ground>('bp-picks', ['white', 'mine', 'clear'], (v) => (v === 'white' ? 'White' : v === 'mine' ? 'My second color' : 'See-through'),
        (v) => dot(v === 'white' ? FIXED.white : v === 'mine' ? color2 : null), look.clear ? 'clear' : look.color2 ? 'mine' : 'white',
        (v) => set({ color2: v === 'mine' ? 'mine' : undefined, clear: v === 'clear' ? true : undefined }))));
    }
    if (m.paper) {
      box.appendChild(picks<PaperType>('bp-papers', PAPER_TYPES, (t) => PAPER_LABELS[t], (t) => {
        const c = el('canvas');
        c.width = c.height = 56;
        const g = c.getContext('2d')!;
        g.fillStyle = g.createPattern(paperTile(t), 'repeat')!;
        g.fillRect(0, 0, 56, 56);
        return c;
      }, look.paper ?? m.paper, (paper) => set({ paper })));
    }
    if (!m.still) box.appendChild(choice<LookChange>('New pattern', ['still', 'boil', 'frame'], CHANGE_LABELS, look.change, (change) => set({ change })));
  };
  render();
  return box;
}

/** How a modifier stroke ends. */
export const edgeRow = (edge: LookEdge, set: (e: LookEdge) => void): HTMLElement => choice<LookEdge>('Edge', LOOK_EDGES, EDGE_LABELS, edge, set);

/** A few of the colors a material comes in with this choice. */
export function bitDots(brush: MaterialBrush, b: Bits, v: BitColors, color: string, color2: string): string[] {
  const m = MATERIALS[brush];
  const all = v === 'mine' ? [color] : v === 'two' ? [color, color2] : v === 'bright' ? BRIGHT : v === 'pastel' ? PASTEL : m.owns?.[b.style ?? ''] ?? m.own ?? [];
  return [...new Set(all)].slice(0, 5);
}

/** A material's own settings: its shapes, whose colors it has, and how many or how thick. */
export function bitsRows(brush: MaterialBrush, get: () => Bits, inks: Inks, set: (b: Bits) => void): HTMLElement {
  const box = el('div', 'bp-look-rows'), m = MATERIALS[brush];
  const render = () => {
    const b = get(), { color, color2 } = inks();
    box.replaceChildren();
    if (m.styles && showsStyles(brush, b)) {
      const ids = m.styles.map(([id]) => id);
      box.appendChild(choice('Style', ids, names(m.styles), b.style ?? ids[0], (style) => { set({ ...get(), style }); render(); }));
    }
    box.appendChild(under('Colors', picks<BitColors>('bp-picks', m.colors, (v) => COLORS_LABELS[v], (v) => {
      const s = el('span', 'bp-dots');
      for (const c of bitDots(brush, b, v, color, color2)) s.appendChild(dot(c));
      return s;
    }, b.colors, (colors) => { set({ ...get(), colors }); render(); })));
    if (m.amount) box.appendChild(slider(m.amount, 0, 100, b.amount, (amount) => set({ ...get(), amount }), String).row);
  };
  render();
  return box;
}
