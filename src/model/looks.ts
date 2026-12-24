import { PAPER_TYPES } from '../render/paper';
import { apply, invert, mul, scaleOf } from './geometry';
import { mulberry32 } from './rng';
import type {
  Item, Layer, LayerFx, LayerLook, Look, LookBrush, LookChange, LookEdge, LookKind, LookOver, LookVals, Mat2D, PaperType, Project, StickerPart, StrokeItem,
} from './types';

/**
 * Modifiers: what a "look" is, what its settings mean, and what a layer's looks are on a given frame. The pictures
 * themselves are made by a shader per look (render/looks.ts).
 */

export interface LookMeta {
  label: string;
  /** What happens to what is under it: "Draw a loop: whatever is under it …". */
  note: string;
  amount?: { label: string; def: number };
  /** `px`: it is a length on the canvas (it shrinks with the picture in small samples); else just a number. */
  size?: { label: string; min: number; max: number; def: number; px: boolean };
  /** Degrees; absent = it has no direction. */
  angle?: number;
  /** The first is the default. */
  styles?: [id: string, label: string][];
  /** How many drawing colors a style prints with (its ink, then the second color). */
  inks?: (style: string | undefined) => 0 | 1 | 2;
  /** The ink and what is between it can be chosen: black or your color; white, your second color, or see-through. */
  ink?: (style: string | undefined) => boolean;
  /** What it is printed on, when that can be chosen. */
  paper?: PaperType;
  change: LookChange;
  /** Whether the pattern can be laid again at all (a color gel has none). */
  still?: true;
  /** How far away (canvas px) a pixel may read the picture under it (Zoom in and Cut-out read elsewhere: see strokeArea). */
  reach: (l: Look) => number;
}

const never = () => 0 as const;
const mineStyle = (n: 1 | 2) => (s: string | undefined) => (s === 'mine' ? n : 0);

export const LOOKS: Record<LookKind, LookMeta> = {
  halftone: {
    label: 'Halftone', note: 'is printed in dots', amount: { label: 'Darkness', def: 55 }, size: { label: 'Dot size', min: 4, max: 90, def: 16, px: true }, angle: 45,
    styles: [['dots', 'Dots'], ['print', 'Color print'], ['lines', 'Lines']], ink: (s) => s !== 'print', change: 'frame', reach: (l) => l.size * 3,
  },
  bw: {
    label: 'Black & white', note: 'loses its color', amount: { label: 'Contrast', def: 45 }, size: { label: 'Grain', min: 0, max: 100, def: 35, px: false },
    styles: [['photo', 'Photo'], ['film', 'Old film'], ['tint', 'Tinted']], inks: (s) => (s === 'tint' ? 1 : 0), change: 'frame', reach: () => 2,
  },
  paper: {
    label: 'On paper', note: 'is printed on paper', amount: { label: 'Paper', def: 65 }, size: { label: 'Texture', min: 25, max: 300, def: 100, px: false },
    styles: [['print', 'Printed'], ['fold', 'Folded'], ['worn', 'Worn']], paper: 'sketch', change: 'frame', reach: () => 6,
  },
  riso: {
    label: 'Two inks', note: 'is printed in two inks', amount: { label: 'Grain', def: 50 }, size: { label: 'Slip', min: 0, max: 60, def: 8, px: true },
    styles: [['pink', 'Pink & blue'], ['sun', 'Orange & teal'], ['berry', 'Red & green'], ['mine', 'My colors']], inks: mineStyle(2), change: 'frame', reach: (l) => l.size * 2 + 6,
  },
  photocopy: {
    label: 'Photocopy', note: 'comes out of a photocopier', amount: { label: 'Toner', def: 55 }, size: { label: 'Dirt', min: 0, max: 100, def: 40, px: false },
    ink: () => true, change: 'frame', reach: () => 44,
  },
  cutpaper: {
    label: 'Paper layers', note: 'is built from layers of cut paper', amount: { label: 'Layers', def: 45 }, size: { label: 'Smoothness', min: 2, max: 80, def: 16, px: true },
    styles: [['own', 'Its colors'], ['mine', 'My colors']], inks: mineStyle(2), change: 'frame', reach: (l) => l.size * 2.5 + 22,
  },
  negative: {
    label: 'Negative', note: 'turns into a negative', amount: { label: 'Contrast', def: 50 },
    styles: [['film', 'Negative'], ['blue', 'Blueprint'], ['xray', 'X-ray']], change: 'still', still: true, reach: () => 26,
  },
  tracing: {
    label: 'Tracing paper', note: 'is seen through tracing paper', amount: { label: 'Cloudy', def: 55 }, size: { label: 'Blur', min: 0, max: 60, def: 6, px: true },
    change: 'still', still: true, reach: (l) => l.size * 2.5 + 4,
  },
  mosaic: {
    label: 'Mosaic', note: 'is made of small pieces', amount: { label: 'Relief', def: 60 }, size: { label: 'Piece size', min: 6, max: 160, def: 28, px: true },
    styles: [['tiles', 'Tiles'], ['sequins', 'Sequins'], ['beads', 'Beads'], ['stitch', 'Cross-stitch'], ['knit', 'Knit'], ['bricks', 'Toy bricks']], change: 'frame', reach: (l) => l.size * 2,
  },
  misprint: {
    label: 'Misprint', note: 'is printed out of line', amount: { label: 'Strength', def: 100 }, size: { label: 'Slip', min: 1, max: 120, def: 12, px: true },
    styles: [['plates', 'Print plates'], ['rb', 'Red & blue']], change: 'frame', reach: (l) => l.size * 1.6 + 2,
  },
  gel: {
    label: 'Color gel', note: 'is seen through colored plastic', amount: { label: 'Strength', def: 80 }, styles: [['one', 'One color'], ['two', 'Two colors']],
    inks: (s) => (s === 'two' ? 2 : 1), change: 'still', still: true, reach: () => 3,
  },
  engrave: {
    label: 'Engraving', note: 'is drawn in fine lines', amount: { label: 'Darkness', def: 55 }, size: { label: 'Line gap', min: 4, max: 60, def: 10, px: true }, angle: 35,
    styles: [['lines', 'Lines'], ['cross', 'Crosshatch'], ['wave', 'Waves']], ink: () => true, change: 'frame', reach: (l) => l.size * 3,
  },
  pencil: {
    label: 'Pencil sketch', note: 'becomes a sketch', amount: { label: 'Shading', def: 50 }, size: { label: 'Line width', min: 1, max: 14, def: 3, px: true },
    styles: [['pencil', 'Pencil'], ['pen', 'Ink pen'], ['color', 'Color pencil']], ink: (s) => s !== 'color', change: 'frame', reach: (l) => l.size * 5 + 18,
  },
  paint: {
    label: 'Thick paint', note: 'is painted in thick paint', amount: { label: 'Thickness', def: 60 }, size: { label: 'Dab size', min: 8, max: 120, def: 30, px: true },
    change: 'frame', reach: (l) => l.size * 4,
  },
  crayon: {
    label: 'Crayon', note: 'is colored in with crayon', amount: { label: 'Coverage', def: 65 }, size: { label: 'Line width', min: 3, max: 60, def: 12, px: true }, angle: 60,
    change: 'frame', reach: (l) => l.size * 3.5 + 4,
  },
  strips: {
    label: 'Paper strips', note: 'is cut up and laid back crooked', amount: { label: 'Shift', def: 45 }, size: { label: 'Piece size', min: 12, max: 400, def: 80, px: true }, angle: 0,
    styles: [['shift', 'Strips'], ['gray', 'Every other gray'], ['squares', 'Squares']], change: 'frame', reach: (l) => l.size * 1.5 + 12,
  },
  drag: {
    label: 'Scanner drag', note: 'is pulled while it is scanned', amount: { label: 'Pull', def: 50 }, size: { label: 'Wave size', min: 20, max: 600, def: 160, px: true }, angle: 0,
    change: 'frame', reach: (l) => l.size * 1.35 + 8,
  },
  zoom: {
    label: 'Zoom in', note: 'gets bigger', amount: { label: 'Zoom', def: 40 }, styles: [['flat', 'Flat'], ['lens', 'Lens']], change: 'still', still: true, reach: never,
  },
  crumple: {
    label: 'Crumpled', note: 'is on crumpled paper', amount: { label: 'Depth', def: 60 }, size: { label: 'Crease size', min: 20, max: 400, def: 110, px: true },
    change: 'frame', reach: (l) => l.size * 0.25 + 4,
  },
  glitter: {
    label: 'Glitter', note: 'is covered in glitter', amount: { label: 'Amount', def: 75 }, size: { label: 'Flake size', min: 2, max: 40, def: 7, px: true },
    styles: [['own', 'Its colors'], ['gold', 'Gold'], ['silver', 'Silver'], ['holo', 'Rainbow']], change: 'boil', reach: (l) => l.size * 2.2,
  },
  foil: {
    label: 'Foil', note: 'turns to metal foil', amount: { label: 'Shine', def: 65 }, size: { label: 'Wrinkles', min: 10, max: 300, def: 70, px: true },
    styles: [['gold', 'Gold'], ['silver', 'Silver'], ['rose', 'Rose gold'], ['holo', 'Holographic']], change: 'boil', reach: () => 22,
  },
  reveal: {
    label: 'Window', note: 'is cut away, and what is behind the picture shows', size: { label: 'Shadow', min: 0, max: 60, def: 14, px: true }, change: 'still', still: true, reach: never,
  },
  lift: {
    label: 'Cut-out', note: 'is cut out as a piece you can move', size: { label: 'Shadow', min: 0, max: 60, def: 16, px: true }, change: 'still', still: true, reach: never,
  },
  plain: { label: 'As it is', note: 'stays as it is', change: 'still', still: true, reach: never },
};

export const LOOK_KINDS = Object.keys(LOOKS) as LookKind[];
/** What a layer wears, in a word or two: "Halftone", "Halftone +2". */
export function fxWords(fx: LayerFx | undefined): string {
  const on = (fx?.list ?? []).filter((x) => x.kind !== 'plain' && !x.off);
  if (!on.length) return fx?.list.some((x) => x.off) ? 'Hidden' : 'None';
  return LOOKS[on[0].kind].label + (on.length > 1 ? ` +${on.length - 1}` : '');
}
/** What a layer can have, in menu order. */
export const LAYER_LOOKS: LookKind[] = LOOK_KINDS.filter((k) => k !== 'reveal' && k !== 'lift');
/** The Modify brushes, in menu order: cutting through first, then every look. */
export const LOOK_BRUSHES: LookBrush[] = (['reveal', 'lift', ...LAYER_LOOKS.filter((k) => k !== 'plain')] as Exclude<LookKind, 'plain'>[]).map((k): LookBrush => `look-${k}`);

export const isLookBrush = (b: string): b is LookBrush => b.startsWith('look-');
/** The look a modifier brush paints. */
export const kindOf = (b: LookBrush): LookKind => b.slice(5) as LookKind;
export const brushFor = (k: Exclude<LookKind, 'plain'>): LookBrush => `look-${k}`;

export const LOOK_EDGES: LookEdge[] = ['clean', 'soft', 'white', 'torn'];
export const EDGE_LABELS: Record<LookEdge, string> = { clean: 'Clean', soft: 'Soft', white: 'White rim', torn: 'Torn' };
export const CHANGE_LABELS: Record<LookChange, string> = { still: 'Still', boil: 'With the boil', frame: 'Each frame' };
export const OVER_LABELS: Record<LookOver, string> = { same: 'Same', random: 'Random', grow: 'Grow', shrink: 'Shrink', pulse: 'Pulse', hand: 'By hand' };
export const LOOK_OVERS = Object.keys(OVER_LABELS) as LookOver[];
/** Most looks one layer can have. */
export const MAX_LAYER_LOOKS = 6;

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const sizeRange = (k: LookKind): [number, number] => { const s = LOOKS[k].size; return s ? [s.min, s.max] : [0, 0]; };

/** A look with its first settings. `scale`: how much bigger than a 1080 x 1920 drawing the canvas is (lengths follow it). */
export function defaultLook(kind: LookKind, scale = 1): Look {
  const m = LOOKS[kind];
  const s = m.size;
  return {
    kind, amount: m.amount?.def ?? 0, size: !s ? 0 : s.px ? clamp(Math.round(s.def * scale), s.min, s.max) : s.def, change: m.change,
    ...(m.angle !== undefined ? { angle: m.angle } : {}), ...(m.styles ? { style: m.styles[0][0] } : {}), ...(m.paper ? { paper: m.paper } : {}),
  };
}

/** How a modifier's edge starts out: a cut-out has a white rim and Scissors a clean cut. */
export const defaultEdge = (kind: LookKind): LookEdge => (kind === 'lift' ? 'white' : 'clean');

/** An untrusted look, repaired, or null when this version doesn't know it (it then draws nothing). Pure. */
export function validLook(x: unknown): Look | null {
  const o = (x && typeof x === 'object' ? x : null) as Partial<Look> | null;
  if (!o || !LOOK_KINDS.includes(o.kind as LookKind)) return null;
  const kind = o.kind as LookKind, m = LOOKS[kind], d = defaultLook(kind);
  const [lo, hi] = sizeRange(kind);
  const out: Look = {
    kind,
    amount: isNum(o.amount) ? clamp(Math.round(o.amount), 0, 100) : d.amount,
    size: isNum(o.size) ? clamp(Math.round(o.size * 10) / 10, lo, hi) : d.size,
    change: o.change === 'still' || o.change === 'boil' || o.change === 'frame' ? o.change : d.change,
  };
  if (m.angle !== undefined) out.angle = isNum(o.angle) ? ((Math.round(o.angle) % 360) + 360) % 360 : m.angle;
  if (m.styles) out.style = m.styles.some(([id]) => id === o.style) ? o.style : m.styles[0][0];
  if (m.paper) out.paper = PAPER_TYPES.includes(o.paper as PaperType) ? o.paper : m.paper;
  if (m.inks || m.ink) {
    const color = (c: unknown) => (typeof c === 'string' && (c === 'mine' || HEX.test(c)) ? c.toLowerCase() : undefined);
    const a = color(o.color), b = color(o.color2);
    if (a) out.color = a;
    if (b) out.color2 = b;
    if (m.ink && o.clear === true) out.clear = true;
  }
  return out;
}

/** The look as painted: only the settings it uses, with 'mine' turned into the drawing's colors. Pure. */
export function inkedLook(l: Look, color: string, color2: string): Look {
  const m = LOOKS[l.kind], { color: a, color2: b, clear, ...rest } = l;
  const n = m.inks?.(l.style) ?? 0;
  if (n) return { ...rest, color, ...(n > 1 ? { color2 } : {}) };
  if (!m.ink?.(l.style)) return rest;
  const own = (c: string | undefined, mine: string) => (c === 'mine' ? mine : c);
  const ink = own(a, color), ground = own(b, color2);
  return { ...rest, ...(ink ? { color: ink } : {}), ...(clear ? { clear } : ground ? { color2: ground } : {}) };
}

/** The same look for a picture shown `k` times its size (samples, small pictures). Pure. */
export function scaledLook(l: Look, k: number): Look {
  return k === 1 || !LOOKS[l.kind].size?.px ? l : { ...l, size: l.size * k };
}

/** A layer's looks for a layer shown `k` times its size (a piece of a placed sticker). Pure. */
export function scaledFx(fx: LayerFx, k: number): LayerFx {
  if (Math.abs(k - 1) < 0.004) return fx;
  return { ...fx, list: fx.list.map((l) => (LOOKS[l.kind].size?.px ? { ...l, size: l.size * k, ...(l.keys ? { keys: l.keys.map((v) => v && { ...v, size: v.size * k }) } : {}) } : l)) };
}

/** Everything about a look that changes its picture, as one string. */
export const lookKey = (l: Look): string => [l.kind, l.amount, l.size, l.angle ?? '', l.style ?? '', l.color ?? '', l.color2 ?? '', l.clear ? 1 : '', l.paper ?? '', l.change].join(',');

/** A look put down with transform t: its lengths and direction follow. */
function asPlaced(l: Look | null, t: Mat2D): Look | null {
  if (!l) return l;
  const k = scaleOf(t), turn = (Math.atan2(t[1], t[0]) * 180) / Math.PI;
  const out = Math.abs(k - 1) > 0.004 && k > 0 ? scaledLook(l, k) : l;
  return out.angle !== undefined && Math.abs(turn) > 0.1 ? { ...out, angle: (((out.angle + turn) % 360) + 360) % 360 } : out;
}

const looked = new WeakMap<StrokeItem, { look: Look; edge: LookEdge } | null>();
/** The look and edge a modifier stroke paints, or null when it can't be drawn. Enlarged or turned, its pattern goes along. Cached by the stroke. */
export function strokeLook(it: StrokeItem): { look: Look; edge: LookEdge } | null {
  let hit = looked.get(it);
  if (hit === undefined) {
    const look = isLookBrush(it.brush) ? asPlaced(validLook(it.look ?? { kind: kindOf(it.brush) }), it.transform) : null;
    hit = look && look.kind !== 'plain' ? { look, edge: LOOK_EDGES.includes(it.edge as LookEdge) ? it.edge! : 'clean' } : null;
    looked.set(it, hit);
  }
  return hit;
}

// ---- when patterns are laid again ----

/** A moment as looks see it: the animation frame of `count`, and the boil step of `steps`. */
export interface Beat { cel: number; count: number; step: number; steps: number }

/** Which laying of its pattern a look shows. A drawing with one frame lays it again on each boil step instead. Pure. */
export function lookBeat(change: LookChange, b: Beat): number {
  if (change === 'still') return 0;
  return change === 'frame' && b.count > 1 ? b.cel : b.step;
}

/** The place in the animation a layer's changing settings go by: the frame, or the boil step when there is only one. */
const place = (b: Beat): [f: number, n: number] => (b.count > 1 ? [b.cel % b.count, b.count] : [b.step % Math.max(1, b.steps), Math.max(1, b.steps)]);

function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** What was set by hand for frame f: the last frame at or before it that has settings of its own. */
export function handVals(l: LayerLook, f: number): LookVals {
  for (let i = Math.min(f, (l.keys?.length ?? 0) - 1); i >= 0; i--) { const k = l.keys![i]; if (k) return k; }
  return { amount: l.amount, size: l.size, mix: l.mix };
}

/** A layer look's settings on frame f of n. Pure. */
export function valsAt(l: LayerLook, f: number, n: number): LookVals {
  const own = { amount: l.amount, size: l.size, mix: l.mix };
  const [lo, hi] = sizeRange(l.kind);
  const at = (t: number): LookVals => ({ amount: own.amount * t, size: lo + (own.size - lo) * t, mix: own.mix * Math.min(1, 0.15 + t) });
  switch (l.over) {
    case 'hand': return handVals(l, f);
    case 'random': {
      const r = mulberry32((seedOf(l.id) + f * 7919) >>> 0);
      return { amount: clamp(own.amount * (0.35 + r() * 1.3), 0, 100), size: clamp(lo + (own.size - lo) * (0.3 + r() * 1.7), lo, hi), mix: own.mix };
    }
    case 'grow': return n > 1 ? at(f / (n - 1)) : own;
    case 'shrink': return n > 1 ? at(1 - f / (n - 1)) : own;
    case 'pulse': return n > 1 ? at(0.5 - 0.5 * Math.cos((2 * Math.PI * f) / n)) : own;
    default: return own;
  }
}

/** Which of `n` looks shows on frame f of `frames`, never the same twice running (nor from the last frame round to the first). Pure. */
export function shuffled(f: number, frames: number, n: number, seed: number): number {
  if (n <= 1) return 0;
  const r = mulberry32(seed);
  const out: number[] = [];
  for (let i = 0; i < Math.max(frames, f + 1); i++) {
    const last = i > 0 && i === frames - 1;
    const free = Array.from({ length: n }, (_, k) => k).filter((k) => k !== out[i - 1] && (!last || k !== out[0]));
    const from = free.length ? free : Array.from({ length: n }, (_, k) => k).filter((k) => k !== out[i - 1]);
    out.push(from[Math.floor(r() * from.length)]);
  }
  return out[f];
}

/** A look as it is on one frame: how strongly it shows (0..1) and which laying of its pattern. */
export interface PlacedLook { look: Look; mix: number; seed: number }

function placed(fx: LayerFx, id: string, b: Beat): PlacedLook[] {
  let list = fx.list.filter((x) => !x.off);
  if (!list.length) return [];
  const [f, n] = place(b);
  if (fx.turns && list.length > 1) list = [list[fx.turns === 'turns' ? f % list.length : shuffled(f, n, list.length, seedOf(id))]];
  const out: PlacedLook[] = [];
  for (const x of list) {
    const v = valsAt(x, f, n);
    if (x.kind === 'plain' || v.mix <= 0) continue;
    const { id: _i, mix: _m, over: _o, keys: _k, off: _f, ...look } = x;
    out.push({ look: { ...look, amount: v.amount, size: v.size }, mix: v.mix / 100, seed: lookBeat(x.change, b) + (seedOf(x.id) % 997) });
  }
  return out;
}

/** Whether a layer has looks on it (its own, or its sticker's). */
export const hasFx = (l: Layer): boolean => !!l.fx || ('outer' in l && !!l.outer);

/** The looks layer `l` shows at beat `b`, in the order they are put on it. A sticker's piece goes by its own frames, then takes on the sticker's looks. Pure. */
export function layerLooksAt(l: Layer, b: Beat): PlacedLook[] {
  const own = l.fx ? placed(l.fx, l.id, 'at' in l && l.at ? { ...b, cel: l.at[0], count: l.at[1] } : b) : [];
  return 'outer' in l && l.outer ? [...own, ...placed(l.outer, l.id.split(':')[0], b)] : own;
}

/** Two sets of looks as one (a sticker made from a drawing with stickers in it). Pure. */
export function joinFx(a: LayerFx | undefined, b: LayerFx | undefined): LayerFx | undefined {
  if (!a || !b) return a ?? b;
  const turns = a.turns ?? b.turns;
  return { list: [...a.list, ...b.list].slice(0, MAX_LAYER_LOOKS), ...(turns ? { turns } : {}) };
}

/** Whether a layer's looks differ from frame to frame. */
export const fxMoves = (fx: LayerFx | undefined): boolean => !!fx && (!!fx.turns || fx.list.some((x) => !x.off && x.kind !== 'plain' && (x.change === 'frame' || (!!x.over && x.over !== 'same'))));

/** The looks as one string: equal strings are equal pictures. */
export const looksKey = (ls: readonly PlacedLook[]): string => ls.map((p) => `${lookKey(p.look)}*${p.mix}@${p.seed}`).join(';');

// ---- editing a layer's looks ----

/** A new effect for a layer, sized for the drawing. */
export function layerLook(kind: LookKind, id: string, w: number, h: number, color: string, color2: string): LayerLook {
  const look = defaultLook(kind, Math.max(w, h) / 1920);
  return { ...inkedLook(look, color, color2), id, mix: 100 };
}

/** Ready-made sets of effects. `turns`: one of them on each frame. */
export interface Mix { id: string; label: string; turns?: LayerFx['turns']; list: (Partial<Look> & { kind: LookKind })[] }
export const MIXES: Mix[] = [
  { id: 'print', label: 'Print shop', turns: 'shuffle', list: [{ kind: 'halftone' }, { kind: 'riso' }, { kind: 'photocopy' }, { kind: 'halftone', style: 'print' }, { kind: 'engrave' }] },
  { id: 'art', label: 'Art class', turns: 'shuffle', list: [{ kind: 'crayon' }, { kind: 'paint' }, { kind: 'pencil', style: 'color' }, { kind: 'cutpaper' }] },
  { id: 'zine', label: 'Zine', list: [{ kind: 'photocopy', amount: 50, size: 55 }, { kind: 'paper', style: 'fold', paper: 'newsprint', amount: 80 }] },
  { id: 'comic', label: 'Old comic', list: [{ kind: 'halftone', style: 'print', size: 12 }, { kind: 'misprint', amount: 80, size: 7 }, { kind: 'paper', paper: 'newsprint', amount: 60 }] },
  { id: 'sketchbook', label: 'Sketchbook', list: [{ kind: 'pencil', style: 'color', amount: 60 }, { kind: 'paper', paper: 'watercolor', amount: 75 }] },
  { id: 'cut', label: 'Cut & paste', list: [{ kind: 'cutpaper' }, { kind: 'strips', amount: 30, size: 150 }] },
];

/** A mix as a layer's effects, sized for the drawing; `id` makes each one's id. */
export function mixFx(mix: Mix, id: () => string, w: number, h: number, color: string, color2: string): LayerFx {
  const s = Math.max(w, h) / 1920;
  const list = mix.list.map((o): LayerLook => {
    const [lo, hi] = sizeRange(o.kind), size = o.size === undefined ? {} : { size: LOOKS[o.kind].size?.px ? clamp(Math.round(o.size * s), lo, hi) : o.size };
    return { ...inkedLook({ ...defaultLook(o.kind, s), ...o, ...size }, color, color2), id: id(), mix: 100 };
  });
  return { list, ...(mix.turns ? { turns: mix.turns } : {}) };
}

/** Puts `fx` on a layer (an empty list takes it away). Pure. */
export function setFx(p: Project, layerId: string, fx: LayerFx | undefined): Project {
  return {
    ...p, updatedAt: Date.now(),
    layers: p.layers.map((l) => {
      if (l.id !== layerId) return l;
      const { fx: _, ...rest } = l;
      return (fx && fx.list.length ? { ...rest, fx } : rest) as Layer;
    }),
  };
}

/** Changes one look on a layer; with `over: 'hand'`, amount, size and mix are set from frame `f` on (until the next frame set by hand). Pure. */
export function patchLook(p: Project, layerId: string, lookId: string, patch: Partial<LayerLook>, f = 0): Project {
  const l = p.layers.find((x) => x.id === layerId);
  if (!l?.fx) return p;
  const n = Math.max(1, p.anim?.count ?? 1);
  const list = l.fx.list.map((x): LayerLook => {
    if (x.id !== lookId) return x;
    const { amount, size, mix, ...rest } = patch;
    const next: LayerLook = { ...x, ...rest };
    if (next.over !== 'hand') delete next.keys;
    const vals = { ...(amount !== undefined ? { amount } : {}), ...(size !== undefined ? { size } : {}), ...(mix !== undefined ? { mix } : {}) };
    if (!Object.keys(vals).length) return next;
    if (next.over !== 'hand' || n < 2) return { ...next, ...vals };
    const keys = Array.from({ length: n }, (_, i) => next.keys?.[i] ?? null);
    keys[f] = { ...handVals(next, f), ...vals };
    return { ...next, keys };
  });
  return setFx(p, layerId, { ...l.fx, list });
}

/** Puts `next` in the place of one look on a layer. Pure. */
export function swapLook(p: Project, layerId: string, next: LayerLook): Project {
  const l = p.layers.find((x) => x.id === layerId);
  return l?.fx ? setFx(p, layerId, { ...l.fx, list: l.fx.list.map((x) => (x.id === next.id ? next : x)) }) : p;
}

const evened = (v: LookVals): LookVals => ({ amount: Math.round(v.amount), size: Math.round(v.size * 10) / 10, mix: Math.round(v.mix) });

/**
 * A look with `what` drawn over the frames by hand: `vals` has the new value of each frame that was drawn on, null for
 * the ones that stay as they are. Whatever its settings did over the frames before is written out frame by frame. Pure.
 */
export function drawnVals(l: LayerLook, what: keyof LookVals, vals: readonly (number | null)[]): LayerLook {
  const n = vals.length;
  let last: LookVals | null = null;
  const keys = vals.map((v, f): LookVals | null => {
    const was = evened(valsAt(l, f, n)), now = v === null ? was : evened({ ...was, [what]: v });
    const same = !!last && last.amount === now.amount && last.size === now.size && last.mix === now.mix;
    if (!same) last = now;
    return same ? null : now;
  });
  return { ...l, over: 'hand', keys };
}

/** Takes the settings made by hand on frame f away (the ones before carry on). Pure. */
export function clearLookKey(p: Project, layerId: string, lookId: string, f: number): Project {
  const l = p.layers.find((x) => x.id === layerId);
  if (!l?.fx) return p;
  return setFx(p, layerId, { ...l.fx, list: l.fx.list.map((x) => (x.id === lookId && x.keys?.[f] ? tidyKeys({ ...x, keys: x.keys.map((k, i) => (i === f ? null : k)) }) : x)) });
}

function tidyKeys(l: LayerLook): LayerLook {
  if (l.keys?.some((k) => k)) return l;
  const { keys: _, ...rest } = l;
  return rest;
}

/**
 * A layer whose frames were rearranged: `from[i]` is the old frame that new frame i was (-1: a new one, which carries
 * on from the frame before it). Settings made by hand stay with their frames. Pure.
 */
export function remapFx<L extends Layer>(l: L, from: readonly number[]): L {
  if (!l.fx?.list.some((x) => x.keys)) return l;
  const list = l.fx.list.map((x): LayerLook => {
    if (!x.keys) return x;
    const own: LookVals = { amount: x.amount, size: x.size, mix: x.mix };
    const old = (f: number): LookVals => { for (let i = Math.min(f, x.keys!.length - 1); i >= 0; i--) if (x.keys![i]) return x.keys![i]!; return own; };
    let last = own;
    const keys = from.map((f) => { const v = f < 0 ? last : old(f); const k = v === last ? null : v; last = v; return k; });
    return tidyKeys({ ...x, keys });
  });
  return { ...l, fx: { ...l.fx, list } };
}

/** An untrusted layer's looks, repaired: unknown ones are dropped. Undefined when nothing is left. Pure. */
export function validFx(x: unknown): LayerFx | undefined {
  const o = (x && typeof x === 'object' ? x : null) as Partial<LayerFx> | null;
  if (!o || !Array.isArray(o.list)) return undefined;
  const list: LayerLook[] = [];
  for (const raw of o.list.slice(0, MAX_LAYER_LOOKS) as unknown[]) {
    const look = validLook(raw), r = raw as Partial<LayerLook>;
    if (!look || look.kind === 'reveal' || look.kind === 'lift') continue;
    const [lo, hi] = sizeRange(look.kind);
    const vals = (k: unknown): LookVals | null => {
      const v = k as Partial<LookVals> | null;
      return v && typeof v === 'object' && isNum(v.amount) && isNum(v.size) && isNum(v.mix)
        ? { amount: clamp(v.amount, 0, 100), size: clamp(v.size, lo, hi), mix: clamp(v.mix, 0, 100) } : null;
    };
    const over = LOOK_OVERS.includes(r.over as LookOver) && r.over !== 'same' ? r.over : undefined;
    const keys = over === 'hand' && Array.isArray(r.keys) ? (r.keys as unknown[]).slice(0, 240).map(vals) : undefined;
    list.push(tidyKeys({
      ...look, id: typeof r.id === 'string' ? r.id : `fx${list.length}`, mix: isNum(r.mix) ? clamp(Math.round(r.mix), 0, 100) : 100,
      ...(over ? { over } : {}), ...(keys ? { keys } : {}), ...(r.off === true ? { off: true as const } : {}),
    }));
  }
  if (!list.length) return undefined;
  return { list, ...(o.turns === 'turns' || o.turns === 'shuffle' ? { turns: o.turns } : {}) };
}

/** Whether the looks on any visible layer (or on a sticker's), or a look drawn on one, pass the test. */
function anyLook(p: Project, onLayer: (fx: LayerFx | undefined) => boolean, drawn: (look: Look) => boolean): boolean {
  const inItems = (items: readonly Item[]) => items.some((it) => { const s = isLookItem(it) ? strokeLook(it) : null; return !!s && drawn(s.look); });
  const has = (l: Layer | StickerPart): boolean => onLayer(l.fx) || (l.kind === 'drawing' && (inItems(l.items) || !!l.frames?.some(inItems))) || (l.kind === 'sticker' && l.layers.some(has));
  return p.layers.some((l) => l.visible && has(l));
}

/** Whether anything in the drawing looks different from frame to frame because of looks alone. Pure. */
export const looksMove = (p: Project): boolean => anyLook(p, fxMoves, (l) => l.change === 'frame');

/** Whether the drawing has dots, grain or other fine marks made by looks (a window or a cut-out has none). Pure. */
export const looksShow = (p: Project): boolean => anyLook(p, (fx) => !!fx?.list.some((x) => !x.off && x.kind !== 'plain'), (l) => l.kind !== 'reveal' && l.kind !== 'lift');

// ---- where a change shows once looks have read it ----

type Box = [number, number, number, number];
/** A look on the canvas: where it paints, and how far around each spot it reads; `from`: it reads anywhere in this box instead. */
export interface LookArea { box: Box; reach: number; from?: Box }
const meet = (a: Box, b: Box): Box | null => {
  const c: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return c[2] > c[0] && c[3] > c[1] ? c : null;
};
const join = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const grown = (b: Box, by: number): Box => [Math.floor(b[0] - by), Math.floor(b[1] - by), Math.ceil(b[2] + by), Math.ceil(b[3] + by)];

/** Everywhere a change inside `box` can show: looks above it carry it as far as they read. Bottom to top. Pure. */
export function spreadBox(box: Box, looks: readonly LookArea[]): Box {
  let b = box;
  for (const l of looks) {
    const hit = l.from ? (meet(b, l.from) ? l.box : null) : meet(grown(b, l.reach), l.box);
    if (hit) b = join(b, hit);
  }
  return b;
}

/** What has to be drawn afresh so that `box` comes out right: each look, from the top down, needs what it reads. Pure. */
export function needBox(box: Box, looks: readonly LookArea[]): Box {
  let b = box;
  for (let i = looks.length - 1; i >= 0; i--) {
    const l = looks[i], hit = meet(b, l.box);
    if (!hit) continue;
    b = join(b, l.from ?? grown(hit, l.reach));
  }
  return b;
}

export const isLookItem = (it: Item): it is StrokeItem & { brush: LookBrush } => it.kind === 'stroke' && isLookBrush(it.brush);

/**
 * What stands in for a modifier where the picture under it isn't there to change (onion skin, a layer's icon): the
 * outline of its loop, or a see-through band. Pure.
 */
export function plainItem(it: StrokeItem, color = it.color, line = Math.max(3, it.size * 0.06)): StrokeItem {
  const { look: _l, edge: _e, closed, w: _w, a: _a, ...rest } = it;
  if (closed && it.points.length >= 6) return { ...rest, brush: 'pen', color, opacity: 1, size: line, points: [...it.points, it.points[0], it.points[1]] };
  return { ...rest, brush: 'marker', color, opacity: 0.4 };
}

/** Where a cut-out shows what was at a spot: canvas point -> the point it was cut from. */
export const cutFrom = (it: StrokeItem): Mat2D => mul(it.from ?? [1, 0, 0, 1, 0, 0], invert(it.transform));

/** What Zoom in enlarges around: where a stroke starts, or the middle of a loop. */
export function zoomAnchor(it: StrokeItem): [number, number] {
  const p = it.points;
  if (!it.closed) return apply(it.transform, p[0] ?? 0, p[1] ?? 0);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]); }
  return apply(it.transform, (x0 + x1) / 2, (y0 + y1) / 2);
}

/** A modifier stroke's area on the canvas: `box` is where it can show. */
export function strokeArea(it: StrokeItem, look: Look, box: Box): LookArea {
  if (look.kind === 'zoom') return { box, reach: 0, from: box }; // it reads toward its middle, which is inside
  if (look.kind !== 'lift') return { box, reach: LOOKS[look.kind].reach(look) };
  const t = cutFrom(it), at = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => apply(t, x, y));
  const xs = at.map((q) => q[0]), ys = at.map((q) => q[1]);
  return { box, reach: 0, from: [Math.floor(Math.min(...xs)) - 2, Math.floor(Math.min(...ys)) - 2, Math.ceil(Math.max(...xs)) + 2, Math.ceil(Math.max(...ys)) + 2] };
}

/** The most a layer look's size can be on any frame. */
function topSize(l: LayerLook): number {
  const [lo, hi] = sizeRange(l.kind);
  const over = l.over === 'random' ? clamp(lo + (l.size - lo) * 2, lo, Math.max(hi, l.size)) : l.size;
  return Math.max(over, ...(l.over === 'hand' ? (l.keys ?? []).map((k) => k?.size ?? 0) : []));
}

/** The areas of a layer's looks on a w x h canvas, whichever frame it is, in the order they are put on. Pure. */
export function fxAreas(l: Layer, w: number, h: number): LookArea[] {
  const box: Box = [0, 0, w, h];
  return [...(l.fx?.list ?? []), ...(('outer' in l && l.outer?.list) || [])].filter((x) => !x.off && x.kind !== 'plain')
    .map((x) => (x.kind === 'zoom' ? { box, reach: 0, from: box } : { box, reach: LOOKS[x.kind].reach({ ...x, size: topSize(x) }) }));
}
