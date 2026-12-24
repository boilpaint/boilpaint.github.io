import type { BitColors, Bits, MaterialBrush, StrokeItem } from './types';

// The built-in craft materials: wet paint, loose pieces that are scattered, and things laid along the stroke. This is
// what each one is called, which settings it has and the colors it comes in; render/materials.ts draws them.

export interface MaterialMeta {
  label: string;
  /** wet: paint lit as one raised surface; loose: pieces scattered over the stroke; line: laid along it. */
  way: 'wet' | 'loose' | 'line';
  /** What its amount means; absent: it has none. */
  amount?: string;
  colors: BitColors[];
  styles?: [id: string, label: string][];
  /** What it looks like when nothing is changed. */
  def: Bits;
  /** The colors it comes in ('own'), and for each style if they differ. */
  own?: string[];
  owns?: Record<string, string[]>;
  /** Loose pieces and beads: a piece's radius, for a brush 1 wide. */
  r?: number;
}

const MIX: BitColors[] = ['own', 'mine', 'two', 'bright', 'pastel'];
const PAINT: BitColors[] = ['mine', 'two'];

export const MATERIALS: Record<MaterialBrush, MaterialMeta> = {
  splatter: { label: 'Paint splatter', way: 'wet', amount: 'Splats', colors: ['mine', 'two', 'bright', 'pastel'], def: { amount: 50, colors: 'mine' } },
  acrylic: { label: 'Thick acrylic', way: 'wet', amount: 'Thickness', colors: PAINT, def: { amount: 55, colors: 'mine' } },
  finger: { label: 'Finger paint', way: 'wet', amount: 'Thickness', colors: PAINT, def: { amount: 50, colors: 'mine' } },
  puffy: { label: 'Puffy paint', way: 'wet', amount: 'Thickness', colors: PAINT, def: { amount: 60, colors: 'mine' } },
  glue: { label: 'Glitter glue', way: 'wet', amount: 'Glitter', colors: ['own', 'mine', 'two'], def: { amount: 60, colors: 'own', style: 'silver' }, own: ['#cfd8e6'],
    styles: [['silver', 'Silver'], ['gold', 'Gold'], ['rainbow', 'Rainbow']], owns: { silver: ['#cfd8e6'], gold: ['#e0b045'], rainbow: ['#d9c8f2'] } },
  sequins: {
    label: 'Sequins', way: 'loose', amount: 'How many', colors: MIX, r: 0.17, def: { amount: 70, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['cups', 'Cups'], ['flat', 'Flat'], ['flowers', 'Flowers']],
    own: ['#f7b3d6', '#b9e2f8', '#e6dcff', '#fff0b8', '#c4f2e0', '#f6f7fc'],
  },
  gems: {
    label: 'Rhinestones', way: 'loose', amount: 'How many', colors: MIX, r: 0.2, def: { amount: 60, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['round', 'Round'], ['drops', 'Drops'], ['hearts', 'Hearts'], ['squares', 'Squares']],
    own: ['#f3f7ff', '#eef4ff', '#e3173f', '#f5f7fb', '#ff6fb0'],
  },
  sprinkles: {
    label: 'Sprinkles', way: 'loose', amount: 'How many', colors: MIX, r: 0.18, def: { amount: 80, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['rods', 'Rods'], ['balls', 'Balls']],
    own: ['#ff9ecb', '#96d7ff', '#fff09a', '#b4efbd', '#ffffff', '#d2b6ff', '#ffb186'],
  },
  confetti: {
    label: 'Confetti', way: 'loose', amount: 'How many', colors: MIX, r: 0.16, def: { amount: 55, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['dots', 'Dots'], ['squares', 'Squares'], ['strips', 'Strips'], ['stars', 'Stars']],
    own: ['#ff4d6d', '#ffd23f', '#3ec1d3', '#7bd389', '#ff9ab5', '#8a6fe8', '#ffffff'],
  },
  stars: {
    label: 'Foil stickers', way: 'loose', amount: 'How many', colors: MIX, r: 0.22, def: { amount: 55, colors: 'own', style: 'stars' },
    styles: [['stars', 'Stars'], ['hearts', 'Hearts'], ['mix', 'Mixed']],
    own: ['#e9b733', '#e9b733', '#ccd2dc', '#e23b4e', '#3f7fe0', '#36a86c'],
  },
  leaf: { label: 'Gold leaf', way: 'loose', amount: 'How many', colors: ['own', 'mine', 'two'], r: 0.26, def: { amount: 70, colors: 'own', style: 'gold' }, own: ['#e2ae3f', '#f0c65a', '#cf9630'],
    styles: [['gold', 'Gold'], ['silver', 'Silver'], ['rose', 'Rose gold'], ['copper', 'Copper']],
    owns: { gold: ['#e2ae3f', '#f0c65a', '#cf9630'], silver: ['#c9cfda', '#e2e6ee', '#aeb6c4'], rose: ['#e3a59a', '#f0c0b4', '#cc8478'], copper: ['#c9713f', '#e08c56', '#a9552b'] } },
  candy: {
    label: 'Candy', way: 'loose', amount: 'How many', colors: MIX, r: 0.27, def: { amount: 55, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['bears', 'Bears'], ['mints', 'Mints'], ['drops', 'Gumdrops'], ['beans', 'Jelly beans'], ['pops', 'Lollipops'], ['wrapped', 'Wrapped']],
    own: ['#ff4255', '#ffab2e', '#59cf5b', '#ffe14a', '#ff74bd', '#74cdff'],
  },
  eyes: { label: 'Googly eyes', way: 'loose', amount: 'How many', colors: ['own', 'mine', 'two', 'bright', 'pastel'], r: 0.24, def: { amount: 55, colors: 'own' }, own: ['#ffffff'] },
  buttons: {
    label: 'Buttons', way: 'loose', amount: 'How many', colors: MIX, r: 0.24, def: { amount: 55, colors: 'own' },
    own: ['#f4eee0', '#e2574c', '#3f6fb5', '#e8b84b', '#7fb685', '#4a4650'],
  },
  pompoms: { label: 'Pompoms', way: 'loose', amount: 'How many', colors: MIX, r: 0.25, def: { amount: 64, colors: 'own' }, own: ['#ff5d8f', '#ffd23f', '#44c7e8', '#7ed67e', '#ff8a3c', '#b48cf2', '#ffffff'] },
  flowers: {
    label: 'Flowers', way: 'loose', amount: 'How many', colors: MIX, r: 0.29, def: { amount: 60, colors: 'own', style: 'mix' },
    styles: [['mix', 'Mixed'], ['daisies', 'Daisies'], ['blossoms', 'Blossoms'], ['leaves', 'Leaves']],
    own: ['#ffffff', '#ffb3cf', '#a9c7ff', '#ffffff', '#d6b8f5', '#ffd98a'],
  },
  pearls: { label: 'Pearls', way: 'line', colors: MIX, r: 0.5, def: { amount: 50, colors: 'own' }, own: ['#fbf4e8', '#f8ecec', '#f1f3f8'] },
  yarn: { label: 'Yarn', way: 'line', colors: PAINT, def: { amount: 50, colors: 'mine' } },
  washi: {
    label: 'Washi tape', way: 'line', colors: ['own', 'mine', 'two'], def: { amount: 50, colors: 'own', style: 'dots' },
    styles: [['dots', 'Dots'], ['stripes', 'Stripes'], ['gingham', 'Gingham'], ['grid', 'Grid'], ['hearts', 'Hearts'], ['plain', 'Plain']],
    own: ['#ffc2d6', '#bfe6df', '#ffe08a', '#c9d8f8', '#f3ead8'],
  },
};

export const COLORS_LABELS: Record<BitColors, string> = { own: 'Real colors', mine: 'My color', two: 'My two colors', bright: 'Bright mix', pastel: 'Pastel mix' };
export const BRIGHT = ['#ff3b5c', '#ff9f1c', '#ffe14d', '#2ec4b6', '#3a86ff', '#8338ec', '#ff70a6'];
export const PASTEL = ['#ffc8dd', '#bde0fe', '#fff1b8', '#cdeac0', '#e2c9ff', '#ffd6ba', '#ffffff'];

const has = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

/** A material's settings, each checked, from anything (a file, saved settings). Pure. */
export function validBits(v: unknown, brush: MaterialBrush): Bits {
  const m = MATERIALS[brush], o = (v && typeof v === 'object' ? v : {}) as Partial<Bits>;
  const styles = m.styles?.map(([id]) => id);
  return {
    amount: typeof o.amount === 'number' && Number.isFinite(o.amount) ? Math.min(100, Math.max(0, Math.round(o.amount))) : m.def.amount,
    colors: has(m.colors, o.colors) ? o.colors : m.def.colors,
    ...(styles ? { style: has(styles, o.style) ? o.style : m.def.style } : {}),
  };
}

const known = new WeakMap<StrokeItem, Bits>();
/** A material stroke's settings. Cached by the stroke. */
export function bitsOf(it: StrokeItem): Bits {
  let b = known.get(it);
  if (!b) { b = validBits(it.bits, it.brush as MaterialBrush); known.set(it, b); }
  return b;
}

/** Whether a material uses the second color with these settings. */
export const usesSecond = (b: Bits): boolean => b.colors === 'two';
/** Whether a material's styles matter with these colors: finishes such as gold belong to its real colors. */
export const showsStyles = (brush: MaterialBrush, b: Bits): boolean => !!MATERIALS[brush].styles && (!MATERIALS[brush].owns || b.colors === 'own');

/** How far apart loose pieces of radius `r` lie: scattered thinly at 0, over one another at 100. Pure. */
export const spacing = (r: number, amount: number): number => 2 * r * (2.4 * (0.48 / 2.4) ** (Math.min(100, Math.max(0, amount)) / 100));

/** Px a material can paint beyond half its brush size. Pure. */
export function materialSpill(brush: MaterialBrush, size: number): number {
  const m = MATERIALS[brush];
  if (brush === 'splatter') return Math.ceil(size * 1.7) + 6;
  if (m.way === 'loose') return Math.ceil(size * (0.08 + (m.r ?? 0.3) * 1.8)) + 4;
  if (brush === 'yarn') return Math.ceil(size * 0.6) + 4;
  if (brush === 'washi') return Math.ceil(size * 1.15) + 6; // a tap leaves a short strip
  return Math.ceil(size * 0.35) + 6;
}
