import {
  isLassoBrush, isLassoPaper, isMaterial, LASSO_GROUP_LABELS, LASSO_GROUPS, LASSO_LABELS, LASSO_PAPER, lassoGroupOf, lassoPaperItem, MATERIAL_BRUSHES, roughenLoop, type LassoGroup, type LassoLook,
} from '../model/mixed-media';
import { defaultEdge, defaultLook, inkedLook, isLookBrush, kindOf, LOOK_BRUSHES, LOOK_EDGES, LOOKS, validLook } from '../model/looks';
import { MATERIALS, usesSecond, validBits } from '../model/materials';
import type { Bits, BoilSetting, BoilType, BrushId, Inside, InsideBlend, Look, LookBrush, LookEdge, MaterialBrush } from '../model/types';
import { PAPER_LABELS, PAPER_TYPES, paperTile } from '../render/paper';
import { DEFAULT_INSIDE, INSIDE_BLENDS, validInside } from '../model/merge';
import { BOIL_LABELS, BOIL_TYPES, MAX_STRENGTH } from '../render/shaders';
import { IDENTITY, type FillItem, type StrokeItem } from '../model/types';
import { drawItem, type AssetCache } from '../render/brushes';
import { ICONS } from './icons';
import { alphaFactor, sizeFactor, type PressureCurve } from '../model/pressure';
import { chips, el, iconButton, slider } from './dom';
import { drawLookSample, lookPicture } from './look-sample';
import { bitsRows, edgeRow, lookRows } from './modify-panel';
import { curveEditor, type CurveHost } from './pressure-ui';
import { contrast, cssVar } from './theme';

export { chips, el, iconButton };

export type ToolId = BrushId | 'eraser' | 'fill' | 'lasso' | 'eyedropper' | 'shape' | 'select';
export type ShapeKind = 'line' | 'rect' | 'ellipse';
/** pSize / pOpacity: how much pen pressure changes the size / opacity, 0 (off) to 100. */
/**
 * `merge`: new strokes join overlapping ones of the same look. `inside`: torn two-tone only. `bits`: materials only.
 * `look`, `edge`: modifiers only (a color of 'mine' in the look is whatever the drawing color is).
 */
export interface BrushSettings { size: number; opacity: number; boil: BoilSetting; pSize: number; pOpacity: number; merge: boolean; inside?: Inside; bits?: Bits; look?: Look; edge?: LookEdge }
/** 'fill': the fill bucket's and lasso's own boil. */
export type SettingsKey = BrushId | 'eraser' | 'fill';
export type AllSettings = Record<SettingsKey, BrushSettings>;

/** Everyday drawing brushes, then the paper, print, paint and found-object ones. */
export const DRAWING_BRUSHES: BrushId[] = ['pencil', 'pen', 'marker', 'crayon', 'spray', 'pixel'];
export const MIXED_BRUSHES: BrushId[] = [
  'halftone', 'riso', 'photocopy', 'linocut', 'gouache', 'watercolor', 'charcoal', 'glitter', 'tape', 'fold', 'stitch', 'staple', 'coffee', 'torn', 'torn2', 'masking', 'bloom',
];
/** Then craft materials (paint, sequins, candy...), and brushes that change what is under them. */
export type BrushGroup = 'drawing' | 'mixed' | 'material' | 'modify';
const GROUPS: Record<BrushGroup, BrushId[]> = { drawing: DRAWING_BRUSHES, mixed: MIXED_BRUSHES, material: MATERIAL_BRUSHES, modify: LOOK_BRUSHES };
export const BRUSH_GROUPS = Object.keys(GROUPS) as BrushGroup[];
export const BRUSHES: BrushId[] = Object.values(GROUPS).flat();
export const BRUSH_GROUP_LABELS: Record<BrushGroup, string> = { drawing: 'Drawing', mixed: 'Mixed media', material: 'Materials', modify: 'Modify' };
/** Each group's first-choice brush. */
export const FIRST_BRUSH: Record<BrushGroup, BrushId> = { drawing: 'pen', mixed: 'halftone', material: 'splatter', modify: 'look-halftone' };
export const brushesIn = (g: BrushGroup): BrushId[] => GROUPS[g];
export const groupOf = (b: BrushId): BrushGroup => BRUSH_GROUPS.find((g) => GROUPS[g].includes(b)) ?? 'drawing';
/** A saved brush of a group, or the group's first-choice brush when it's missing or from another group. Pure. */
export function rememberedBrush(v: unknown, g: BrushGroup): BrushId {
  return brushesIn(g).includes(v as BrushId) ? (v as BrushId) : FIRST_BRUSH[g];
}
/** Brushes that place one thing (pen pressure would do nothing). */
export const NO_PRESSURE_BRUSHES: BrushId[] = ['tape', 'stitch', 'staple', 'coffee', 'fold', 'gouache', 'torn', 'torn2', 'masking', 'washi'];
/** Brushes whose opacity doesn't follow the pen. */
export const evenOpacity = (b: SettingsKey): boolean => b === 'pixel' || isMaterial(b) || isLookBrush(b);
/** What the rail shows: one slot for all brushes (it wears the current brush), then the other tools. */
export type RailSlot = 'brush' | 'eraser' | 'fill' | 'lasso' | 'eyedropper' | 'shape';
export const RAIL_SLOTS: RailSlot[] = ['brush', 'eraser', 'fill', 'lasso', 'eyedropper', 'shape'];
/** The boils to choose from for ink: the shader effects, and Reshuffle. A modifier's edge can only move. */
export const BOIL_CHOICES: BoilType[] = [...BOIL_TYPES.slice(0, 4), 'reshuffle', ...BOIL_TYPES.slice(4)];
const EDGE_BOILS: BoilType[] = ['boil', 'wiggle', 'scratch', 'shake', 'none'];
export const boilsFor = (k: SettingsKey): BoilType[] => (isLookBrush(k) ? EDGE_BOILS : BOIL_CHOICES);
export { BOIL_LABELS, BOIL_TYPES, MAX_STRENGTH };
export const SETTINGS_KEY = 'boilpaint.brushes.v1';
export const MIN_SIZE = 1;
export const MAX_SIZE = 200;
const SLIDER_STEPS = 1000;

function each<K extends string, V>(list: readonly K[], make: (k: K) => V): Record<K, V> {
  return Object.fromEntries(list.map((k) => [k, make(k)])) as Record<K, V>;
}

const LABELS: Record<ToolId, string> = {
  pencil: 'Pencil', pen: 'Pen', marker: 'Marker', crayon: 'Crayon', spray: 'Spray', pixel: 'Pixel', halftone: 'Halftone', tape: 'Tape',
  fold: 'Fold line', riso: 'Risograph', linocut: 'Linocut', photocopy: 'Photocopy', gouache: 'Gouache', watercolor: 'Watercolor',
  charcoal: 'Charcoal', glitter: 'Glitter', stitch: 'Stitch', staple: 'Staple', coffee: 'Coffee ring',
  torn: 'Torn outline', torn2: 'Torn two-tone', masking: 'Masking tape', bloom: 'Wet watercolor',
  eraser: 'Eraser', fill: 'Fill', lasso: 'Lasso', eyedropper: 'Eyedropper', shape: 'Shapes', select: 'Select',
  ...each(MATERIAL_BRUSHES, (b) => MATERIALS[b].label),
  ...each(LOOK_BRUSHES, (b) => LOOKS[kindOf(b)].label),
};

export { DEFAULT_INSIDE, INSIDE_BLENDS, validInside };
/** Open panels that show the second color (a two-tone brush's inside swatches) listen for this on window. */
export const SECOND_COLOR_EVENT = 'bp-second-color';

/** How big a material starts out (pieces are about a third of it), and how much pen pressure changes that. */
const MATERIAL_SIZES: Record<MaterialBrush, [size: number, pSize: number]> = {
  splatter: [70, 0], acrylic: [60, 40], finger: [70, 30], puffy: [34, 20], glue: [24, 20], sequins: [80, 0], gems: [80, 0], sprinkles: [70, 0], confetti: [120, 0],
  stars: [90, 0], leaf: [90, 0], candy: [110, 0], eyes: [90, 0], buttons: [100, 0], pearls: [26, 0], pompoms: [100, 0], flowers: [110, 0], yarn: [30, 0], washi: [70, 0],
};

/** Loose pieces start out laid afresh on each step; paint and laid lines wobble. */
const materialDefaults = (b: MaterialBrush): BrushSettings => ({
  size: MATERIAL_SIZES[b][0], opacity: 1, boil: MATERIALS[b].way === 'loose' ? { type: 'reshuffle', strength: 60 } : { type: 'boil', strength: 30 },
  pSize: MATERIAL_SIZES[b][1], pOpacity: 0, merge: false, bits: { ...MATERIALS[b].def },
});
const lookDefaults = (b: LookBrush): BrushSettings => ({
  size: 120, opacity: 1, boil: { type: 'boil', strength: 30 }, pSize: 0, pOpacity: 0, merge: false, look: defaultLook(kindOf(b)), edge: defaultEdge(kindOf(b)),
});

export const DEFAULT_SETTINGS: AllSettings = {
  ...each(MATERIAL_BRUSHES, materialDefaults),
  ...each(LOOK_BRUSHES, lookDefaults),
  pencil: { size: 4, opacity: 1, boil: { type: 'boil', strength: 50 }, pSize: 60, pOpacity: 40, merge: false },
  pen: { size: 6, opacity: 1, boil: { type: 'boil', strength: 50 }, pSize: 60, pOpacity: 0, merge: false },
  marker: { size: 24, opacity: 0.6, boil: { type: 'boil', strength: 30 }, pSize: 0, pOpacity: 0, merge: false },
  crayon: { size: 16, opacity: 1, boil: { type: 'boil', strength: 50 }, pSize: 40, pOpacity: 30, merge: false },
  spray: { size: 40, opacity: 1, boil: { type: 'sparkle', strength: 50 }, pSize: 0, pOpacity: 0, merge: false },
  pixel: { size: 8, opacity: 1, boil: { type: 'boil', strength: 40 }, pSize: 0, pOpacity: 0, merge: false },
  halftone: { size: 40, opacity: 1, boil: { type: 'boil', strength: 30 }, pSize: 50, pOpacity: 0, merge: false },
  tape: { size: 36, opacity: 0.8, boil: { type: 'shake', strength: 30 }, pSize: 0, pOpacity: 0, merge: false },
  fold: { size: 16, opacity: 1, boil: { type: 'boil', strength: 20 }, pSize: 0, pOpacity: 0, merge: false },
  riso: { size: 30, opacity: 1, boil: { type: 'boil', strength: 40 }, pSize: 50, pOpacity: 0, merge: false },
  linocut: { size: 28, opacity: 1, boil: { type: 'boil', strength: 40 }, pSize: 50, pOpacity: 0, merge: false },
  photocopy: { size: 14, opacity: 1, boil: { type: 'scratch', strength: 50 }, pSize: 50, pOpacity: 0, merge: false },
  gouache: { size: 32, opacity: 1, boil: { type: 'boil', strength: 30 }, pSize: 0, pOpacity: 0, merge: false },
  watercolor: { size: 40, opacity: 0.8, boil: { type: 'boil', strength: 30 }, pSize: 40, pOpacity: 30, merge: false },
  charcoal: { size: 18, opacity: 1, boil: { type: 'chalk', strength: 50 }, pSize: 40, pOpacity: 40, merge: false },
  glitter: { size: 30, opacity: 1, boil: { type: 'sparkle', strength: 60 }, pSize: 30, pOpacity: 0, merge: false },
  stitch: { size: 8, opacity: 1, boil: { type: 'wiggle', strength: 30 }, pSize: 0, pOpacity: 0, merge: false },
  staple: { size: 30, opacity: 1, boil: { type: 'shake', strength: 20 }, pSize: 0, pOpacity: 0, merge: false },
  coffee: { size: 120, opacity: 1, boil: { type: 'boil', strength: 20 }, pSize: 0, pOpacity: 0, merge: false },
  torn: { size: 40, opacity: 1, boil: { type: 'boil', strength: 30 }, pSize: 0, pOpacity: 0, merge: false },
  torn2: { size: 40, opacity: 1, boil: { type: 'boil', strength: 30 }, pSize: 0, pOpacity: 0, merge: false, inside: { ...DEFAULT_INSIDE } },
  masking: { size: 36, opacity: 1, boil: { type: 'none', strength: 0 }, pSize: 0, pOpacity: 0, merge: false },
  bloom: { size: 44, opacity: 0.8, boil: { type: 'boil', strength: 30 }, pSize: 40, pOpacity: 30, merge: false },
  eraser: { size: 30, opacity: 1, boil: { type: 'none', strength: 0 }, pSize: 0, pOpacity: 0, merge: false },
  // a big shape's edge needs a wider wobble than a line to show it boils
  fill: { size: 1, opacity: 1, boil: { type: 'boil', strength: 150 }, pSize: 0, pOpacity: 0, merge: false },
};

export const isBrush = (t: ToolId): t is BrushId => (BRUSHES as string[]).includes(t);

/** Whose settings a tool uses: its own brush, the brush shapes are drawn with, the fills' own, the brush a lasso look is made with. Pure. */
export function settingsKeyFor(t: ToolId, lastBrush: BrushId, look: LassoLook): SettingsKey | null {
  if (t === 'eraser') return 'eraser';
  if (isBrush(t)) return t;
  if (t === 'shape') return lastBrush;
  if (t === 'fill') return 'fill';
  if (t === 'lasso') return isLassoPaper(look) ? LASSO_PAPER[look] : isLassoBrush(look) ? look : 'fill';
  return null;
}
export const toolLabel = (t: ToolId) => LABELS[t];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampSize = (s: number) => clamp(Math.round(Number.isFinite(s) ? s : MIN_SIZE), MIN_SIZE, MAX_SIZE);

/** Slider position (0..1000) -> size, quadratic so the small sizes get most of the travel. */
export function sliderToSize(v: number): number {
  const t = clamp(v, 0, SLIDER_STEPS) / SLIDER_STEPS;
  return clampSize(MIN_SIZE + (MAX_SIZE - MIN_SIZE) * t * t);
}
export function sizeToSlider(size: number): number {
  return Math.round(Math.sqrt((clampSize(size) - MIN_SIZE) / (MAX_SIZE - MIN_SIZE)) * SLIDER_STEPS);
}

function validBoil(b: unknown, fallback: BoilSetting): BoilSetting {
  const o = b as Partial<BoilSetting> | undefined;
  if (!o || !BOIL_CHOICES.includes(o.type as BoilType) || typeof o.strength !== 'number') return { ...fallback };
  return { type: o.type as BoilType, strength: clamp(Math.round(o.strength), 0, MAX_STRENGTH) };
}

/** Load per-brush settings, falling back to defaults for anything missing or malformed. */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null = safeStorage()): AllSettings {
  let saved: Record<string, Partial<BrushSettings>> = {};
  try { saved = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? '{}') ?? {}; } catch { saved = {}; }
  const out = {} as AllSettings;
  for (const key of Object.keys(DEFAULT_SETTINGS) as SettingsKey[]) out[key] = validSettings(saved[key], key);
  return out;
}

/** A brush's settings, each value checked, falling back to what it starts out with. Pure. */
export function validSettings(raw: unknown, key: SettingsKey): BrushSettings {
  const d = DEFAULT_SETTINGS[key];
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<BrushSettings>;
  const out: BrushSettings = {
    size: typeof s.size === 'number' ? clampSize(s.size) : d.size,
    opacity: typeof s.opacity === 'number' ? clamp(s.opacity, 0.01, 1) : d.opacity,
    boil: validBoil(s.boil, d.boil),
    pSize: typeof s.pSize === 'number' ? clamp(Math.round(s.pSize), 0, 100) : d.pSize,
    pOpacity: typeof s.pOpacity === 'number' ? clamp(Math.round(s.pOpacity), 0, 100) : d.pOpacity,
    merge: s.merge === true,
  };
  if (d.inside) out.inside = s.inside ? validInside(s.inside) : { ...d.inside };
  if (isMaterial(key)) out.bits = validBits(s.bits, key);
  if (isLookBrush(key)) {
    out.look = validLook({ ...s.look, kind: kindOf(key) }) ?? { ...d.look! };
    out.edge = LOOK_EDGES.includes(s.edge as LookEdge) ? s.edge : d.edge;
  }
  return out;
}

export function saveSettings(s: AllSettings, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* quota or private mode: settings just don't persist */ }
}

export function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

// ---------- DOM ----------

/** The tool rail. Tapping a slot selects it; tapping the active slot opens its settings (onPick decides). */
export function buildRail(onPick: (slot: RailSlot, btn: HTMLElement) => void): {
  root: HTMLElement; tools: HTMLElement; setActive(t: ToolId, brush: BrushId): void;
} {
  const root = el('nav', 'bp-rail');
  const tools = el('div', 'bp-rail-tools');
  root.appendChild(tools);
  const buttons = new Map<RailSlot, HTMLButtonElement>();
  for (const slot of RAIL_SLOTS) {
    const b = iconButton(slot === 'brush' ? 'pen' : slot, slot === 'brush' ? 'Brushes' : LABELS[slot], 'bp-tool');
    b.dataset.tool = slot;
    b.addEventListener('click', () => onPick(slot, b));
    if (slot === 'eraser') tools.appendChild(el('div', 'bp-rail-gap'));
    buttons.set(slot, b);
    tools.appendChild(b);
  }
  let shown: BrushId = 'pen';
  return {
    root,
    tools,
    setActive(t, brush) {
      const brushBtn = buttons.get('brush')!;
      if (brush !== shown) {
        shown = brush;
        brushBtn.innerHTML = ICONS[brush];
      }
      brushBtn.title = `${LABELS[brush]} (tap again for all brushes)`;
      brushBtn.setAttribute('aria-label', `${LABELS[brush]}, brushes`);
      brushBtn.dataset.brush = brush;
      for (const [slot, b] of buttons) b.classList.toggle('active', slot === 'brush' ? isBrush(t) : slot === t);
    },
  };
}

/** What a stroke of this brush carries besides its color, size and boil: a second color, a material's or a modifier's settings. */
export function strokeExtras(brush: BrushId, s: BrushSettings, color: string, color2: string): Partial<StrokeItem> {
  if (brush === 'torn2') return { color2, inside: { ...(s.inside ?? DEFAULT_INSIDE) } };
  if (isMaterial(brush)) { const bits = s.bits ?? MATERIALS[brush].def; return { bits: { ...bits }, ...(usesSecond(bits) ? { color2 } : {}) }; }
  if (isLookBrush(brush)) return { look: inkedLook(s.look ?? defaultLook(kindOf(brush)), color, color2), edge: s.edge ?? 'clean' };
  return {};
}

const NO_ASSETS: AssetCache = { get: () => undefined };

/** Drawn samples of the materials (they take a while), by everything that changes them. */
const samples = new Map<string, HTMLCanvasElement>();
/** Draws on c, or copies what was drawn for the same `key`. */
function sampled(c: HTMLCanvasElement, key: string, draw: () => void): void {
  const hit = samples.get(key);
  if (hit) { c.getContext('2d')!.drawImage(hit, 0, 0); samples.delete(key); samples.set(key, hit); return; }
  draw();
  const copy = el('canvas');
  copy.width = c.width; copy.height = c.height;
  copy.getContext('2d')!.drawImage(c, 0, 0);
  samples.set(key, copy);
  if (samples.size > 120) samples.delete(samples.keys().next().value!);
}

/** A small still (unboiled) sample squiggle of the brush, drawn with the real brush code (W×H CSS px). */
export function preview(brush: BrushId | 'eraser', s: BrushSettings, color: string, curve?: () => PressureCurve, W = 232, H = 56, color2 = '#ffffff'): HTMLCanvasElement {
  const dpr = window.devicePixelRatio || 1;
  const c = el('canvas', 'bp-preview');
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const draw = () => {
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    if (brush !== 'eraser' && isMaterial(brush)) sampled(c, JSON.stringify([brush, s, color, usesSecond(s.bits!) && color2, s.pSize ? curve?.() : 0, c.width, c.height]), paint);
    else paint();
  };
  const paint = () => {
    const g = c.getContext('2d')!;
    const tiny = W < 80, side = tiny ? W * 0.16 : 24, high = H - (tiny ? 5 : 12);
    const size = brush === 'splatter' ? Math.min(s.size, high * 0.6) : Math.min(s.size, high); // it splashes past its size
    const pts: number[] = [];
    for (let i = 0; i <= 40; i++) pts.push(side + (i / 40) * (W - side * 2), H / 2 + Math.sin(i / 40 * Math.PI * 2) * Math.max(2, (H - size) / 2 - 4));
    const item: StrokeItem = {
      id: 'preview', kind: 'stroke', brush: brush === 'eraser' ? 'pen' : brush, color: brush === 'eraser' ? '#c9ccd6' : color,
      size, opacity: s.opacity, points: pts, boil: s.boil, seed: 7, transform: [dpr, 0, 0, dpr, 0, 0],
    };
    if (brush !== 'eraser') Object.assign(item, strokeExtras(brush, s, color, color2));
    if (curve && brush !== 'eraser') {
      // a light-heavy-light press along the sample, so pressure settings show
      const press = Array.from({ length: pts.length / 2 }, (_, i) => 0.08 + 0.92 * Math.sin((i / (pts.length / 2 - 1)) * Math.PI));
      if (s.pSize > 0) item.w = press.map((v) => sizeFactor(curve(), v, s.pSize));
      if (s.pOpacity > 0) item.a = press.map((v) => alphaFactor(curve(), v, s.pOpacity));
    }
    drawItem(g as unknown as OffscreenCanvasRenderingContext2D, item, NO_ASSETS);
  };
  draw();
  (c as HTMLCanvasElement & { redraw?: () => void }).redraw = draw;
  return c;
}

/** Remembers the last key it saw, so callers redraw only when something changed. */
export class RepaintGate {
  private last: string | null = null;
  changed(key: string): boolean { if (key === this.last) return false; this.last = key; return true; }
  reset(): void { this.last = null; }
}

/** The color a brush sample is drawn in: the current color, or the ink when that would vanish on the tile. */
export function sampleColor(color: string, tileBg: string, ink: string): string {
  return contrast(color, tileBg) < 1.2 ? ink : color;
}

/** A brush picker tile: the brush's sample stroke first, its name small underneath (or only as a tooltip). */
export function brushTile(b: BrushId, s: BrushSettings, color: string,
  opts: { curve?: () => PressureCurve; w: number; h: number; name: boolean; color2?: string }): HTMLButtonElement {
  const t = el('button', 'bp-btile');
  t.type = 'button';
  t.dataset.brush = b;
  t.title = LABELS[b];
  t.setAttribute('aria-label', LABELS[b]);
  const ink = sampleColor(color, cssVar('--bp-panel', '#ffffff'), cssVar('--bp-ink', '#3c2e5c'));
  t.appendChild(isLookBrush(b) ? lookPicture(kindOf(b), kindOf(b) === 'lift' ? 'loop' : 'stroke', opts.w, opts.h) : preview(b, s, ink, opts.curve, opts.w, opts.h, opts.color2));
  if (opts.name) t.appendChild(el('span', 'bp-btile-name', LABELS[b]));
  return t;
}

/** A wobbly blob loop filling most of a W×H box (CSS px times k). */
function blob(W: number, H: number, k: number): number[] {
  const pts: number[] = [], [dx, dy] = W < 80 ? [2, 1] : [10, 6];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, r = 1 + 0.12 * Math.sin(a * 3 + 1) + 0.06 * Math.cos(a * 5);
    pts.push((W / 2 + Math.cos(a) * (W / 2 - dx) * r * 0.92) * k, (H / 2 + Math.sin(a) * (H / 2 - dy) * r * 0.8) * k);
  }
  return pts;
}

/** A small still sample of a lasso look: a blob drawn with the real fill, effect or torn paper code (W×H CSS px). */
export function lassoPreview(look: LassoLook, all: AllSettings, color: string, color2: string, ink: string, W = 120, H = 34): HTMLCanvasElement {
  if (isLookBrush(look)) return lookPicture(kindOf(look), 'loop', W, H);
  const dpr = window.devicePixelRatio || 1;
  const c = el('canvas', 'bp-preview');
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d')! as unknown as OffscreenCanvasRenderingContext2D;
  const loop = blob(W, H, dpr);
  if (isLassoBrush(look)) {
    const st = all[look], size = Math.min(st.size, H * (MATERIALS[look].way === 'line' ? 0.3 : 1)) * dpr;
    const it: StrokeItem = {
      id: 'lm-' + look, kind: 'stroke', brush: look, color, size, opacity: st.opacity, points: loop, closed: true, boil: { type: 'none', strength: 0 }, seed: 7,
      transform: IDENTITY, ...strokeExtras(look, st, color, color2),
    };
    sampled(c, JSON.stringify(['loop', look, st, color, it.color2, c.width, c.height]), () => drawItem(g, it, NO_ASSETS));
    return c;
  }
  if (look === 'raise' || look === 'press' || look === 'crumple') {
    // something on the page for the effect to act on
    const zig: number[] = [];
    for (let i = 0; i <= 12; i++) zig.push((14 + (i / 12) * (W - 28)) * dpr, (H / 2 + (i % 2 ? -1 : 1) * (H / 2 - 9)) * dpr);
    drawItem(g, { id: 'z', kind: 'stroke', brush: 'pen', color: ink, size: 2.5 * dpr, opacity: 1, points: zig, boil: { type: 'none', strength: 0 }, seed: 1, transform: IDENTITY }, NO_ASSETS);
  }
  if (isLassoPaper(look)) {
    const st = all[LASSO_PAPER[look]];
    const it = lassoPaperItem({ id: 'lp-' + look, look, loop, color, color2, seed: 7, settings: { ...st, size: Math.min(st.size, 26) * dpr } });
    drawItem(g, it, NO_ASSETS);
    return c;
  }
  const mask = new OffscreenCanvas(c.width, c.height);
  const mg = mask.getContext('2d')!;
  const pts = look === 'torn' || look === 'collage' ? roughenLoop(loop, 2 * dpr, 7) : loop;
  mg.beginPath();
  mg.moveTo(pts[0], pts[1]);
  for (let i = 2; i + 1 < pts.length; i += 2) mg.lineTo(pts[i], pts[i + 1]);
  mg.closePath();
  mg.fill();
  const item: FillItem = {
    id: 'lf-' + look, kind: 'fill', color, opacity: 1, mask: 'm', x: 0, y: 0, w: c.width, h: c.height, boil: all.fill.boil,
    transform: IDENTITY, ...(look === 'fill' ? {} : { effect: look, depth: 3 * dpr }),
  };
  drawItem(g, item, { get: () => mask as unknown as ImageBitmap });
  return c;
}

/** A lasso look picker tile: its sample first, the name small underneath. */
export function lassoTile(look: LassoLook, all: AllSettings, color: string, color2: string, W = 120, H = 34): HTMLButtonElement {
  const t = el('button', 'bp-btile');
  t.type = 'button';
  t.dataset.look = look;
  t.title = LASSO_LABELS[look];
  t.setAttribute('aria-label', LASSO_LABELS[look]);
  const ink = cssVar('--bp-ink', '#3c2e5c');
  t.appendChild(lassoPreview(look, all, sampleColor(color, cssVar('--bp-panel', '#ffffff'), ink), color2, ink, W, H));
  t.appendChild(el('span', 'bp-btile-name', LASSO_LABELS[look]));
  return t;
}

/** What the pickers show their tiles with. */
export interface PickerHost { settings: AllSettings; color(): string; color2(): string; curve?: () => PressureCurve }

/** Tabs over a grid of tiles: `on` is the tile in use, and a tap on another calls `pick`. */
function picker<G extends string, T extends string>(o: {
  groups: readonly G[]; labels: Record<G, string>; first: G; tiles: (g: G) => readonly T[]; tile: (t: T) => HTMLElement; on: () => T; pick: (t: T) => void;
}): HTMLElement {
  const box = el('div', 'bp-picker'), grid = el('div', 'bp-brushrow');
  const made = new Map<T, HTMLElement>();
  const mark = () => { for (const [t, x] of made) x.classList.toggle('on', t === o.on()); };
  const fill = (g: G) => {
    made.clear();
    grid.replaceChildren();
    grid.classList.toggle('bp-tall', o.tiles(g).length > 12); // the settings under it stay in sight
    grid.scrollTop = 0;
    for (const t of o.tiles(g)) {
      const x = o.tile(t);
      x.classList.add('bp-brushpick');
      x.addEventListener('click', () => { o.pick(t); mark(); });
      made.set(t, x);
      grid.appendChild(x);
    }
    mark();
    requestAnimationFrame(() => { const x = made.get(o.on()); if (x && x.offsetTop + x.offsetHeight > grid.clientHeight) grid.scrollTop = x.offsetTop - grid.clientHeight / 2; });
  };
  box.append(chips(o.groups, o.labels, o.first, fill), grid);
  fill(o.first);
  return box;
}

/** Every brush as a sample tile, a tab for each group. */
export const brushPicker = (h: PickerHost, on: () => BrushId, pick: (b: BrushId) => void): HTMLElement => picker<BrushGroup, BrushId>({
  groups: BRUSH_GROUPS, labels: BRUSH_GROUP_LABELS, first: groupOf(on()), tiles: brushesIn, on, pick,
  tile: (b) => brushTile(b, h.settings[b], h.color(), { curve: h.curve, w: 72, h: 28, name: true, color2: h.color2() }),
});

/** What a lasso loop can become, as sample tiles under Paper / Modify / Materials. */
export const lassoPicker = (h: PickerHost, on: () => LassoLook, pick: (k: LassoLook) => void): HTMLElement => picker<LassoGroup, LassoLook>({
  groups: Object.keys(LASSO_GROUPS) as LassoGroup[], labels: LASSO_GROUP_LABELS, first: lassoGroupOf(on()), tiles: (g) => LASSO_GROUPS[g], on, pick,
  tile: (k) => lassoTile(k, h.settings, h.color(), h.color2(), 72, 28),
});

type Sample = HTMLCanvasElement & { redraw(): void };
/** A modifier's live sample: the photo, with the look as it is set. */
function lookSample(brush: LookBrush, s: BrushSettings, loop: boolean, inks: () => { color: string; color2: string }): Sample {
  const dpr = window.devicePixelRatio || 1, c = el('canvas', 'bp-look-sample') as unknown as Sample;
  c.width = Math.round(256 * dpr); c.height = Math.round(76 * dpr);
  let due = 0;
  const draw = () => {
    due = 0;
    drawLookSample(c, brush, loop || brush === 'look-lift' ? 'loop' : 'stroke', (points, closed) => {
      const { color, color2 } = inks();
      return {
        id: 'ls', kind: 'stroke', brush, color, size: closed ? 80 : Math.min(120, Math.max(24, s.size)), opacity: s.opacity, points, ...(closed ? { closed: true as const } : {}),
        boil: { type: 'none', strength: 0 }, seed: 7, transform: IDENTITY, ...strokeExtras(brush, s, color, color2),
      };
    });
  };
  c.redraw = () => { if (!due) due = requestAnimationFrame(draw); }; // a slider can move more often than the screen
  draw();
  return c;
}

/**
 * Settings popover body for a brush or the eraser (size only). `lasso`: the settings are for loops made with it, so a
 * modifier has no size of its own and the pen's pressure does nothing.
 */
export function brushPanel(brush: SettingsKey, s: BrushSettings, color: string, onChange: () => void, pressure?: CurveHost, color2 = '#ffffff', lasso = false): HTMLElement {
  if (brush === 'fill') return fillPanel(s, onChange);
  const root = el('div', 'bp-panel');
  const head = el('div', 'bp-panel-title', lasso && brush !== 'eraser' ? lassoName(brush) : LABELS[brush]);
  root.appendChild(head);
  const inks = () => ({ color, color2 });
  const look = isLookBrush(brush) ? brush : null, material = brush !== 'eraser' && isMaterial(brush) ? brush : null;
  const sample = () => (look ? lookSample(look, s, lasso, inks)
    : preview(brush, s, sampleColor(color, cssVar('--bp-panel', '#ffffff'), cssVar('--bp-ink', '#3c2e5c')), pressure?.curve, undefined, undefined, color2) as Sample);
  let pv = sample();
  root.appendChild(pv);
  const changed = () => { pv.redraw(); onChange(); };
  /** The settings only this kind of brush has. */
  const own = (): HTMLElement | null => {
    if (look) {
      const box = el('div', 'bp-own');
      box.append(lookRows(() => s.look!, inks, (patch) => { s.look = { ...s.look!, ...patch }; changed(); }), edgeRow(s.edge ?? 'clean', (e) => { s.edge = e; changed(); }));
      return box;
    }
    if (material) return bitsRows(material, () => s.bits!, inks, (b) => { s.bits = b; changed(); });
    return brush === 'torn2' ? insideSection(s, color2, changed) : null;
  };
  let mine = own();
  if (mine) {
    // the second color can change while this is open: the sample and the swatches follow it
    secondListener?.();
    const on = (e: Event) => {
      if (!root.isConnected) { secondListener?.(); return; }
      color2 = (e as CustomEvent<string>).detail;
      const next = sample();
      pv.replaceWith(next); pv = next;
      const swap = own()!;
      mine!.replaceWith(swap); mine = swap;
    };
    window.addEventListener(SECOND_COLOR_EVENT, on);
    secondListener = () => { window.removeEventListener(SECOND_COLOR_EVENT, on); secondListener = null; };
  }
  if (mine && (look || material)) root.appendChild(mine);

  if (!(look && lasso)) {
    const size = slider('Size', 0, SLIDER_STEPS, sizeToSlider(s.size), (v) => { s.size = sliderToSize(v); num.value = String(s.size); changed(); });
    const num = el('input', 'bp-num');
    num.type = 'number'; num.min = String(MIN_SIZE); num.max = String(MAX_SIZE); num.step = '1'; num.inputMode = 'numeric';
    num.value = String(s.size);
    num.addEventListener('change', () => { s.size = clampSize(+num.value); num.value = String(s.size); size.input.value = String(sizeToSlider(s.size)); changed(); });
    size.out.replaceWith(num);
    root.appendChild(size.row);
  }
  if (brush === 'eraser') return root;

  const op = slider('Opacity', 1, 100, Math.round(s.opacity * 100), (v) => { s.opacity = v / 100; op.out.textContent = v + '%'; changed(); });
  op.out.textContent = Math.round(s.opacity * 100) + '%';
  root.appendChild(op.row);
  if (!look && !material) root.appendChild(mergeSwitch(s, changed));
  if (mine && brush === 'torn2') root.appendChild(mine);

  root.appendChild(boilRows(s, changed, boilsFor(brush), look ? 'Edge boil' : 'Boil'));
  if (pressure && !NO_PRESSURE_BRUSHES.includes(brush) && !(lasso && (look || material))) root.appendChild(pressureSection(brush, s, pressure, changed));
  return root;
}
/** What a lasso made with this brush is called. */
const lassoName = (b: BrushId): string => (isLookBrush(b) || isMaterial(b) ? LASSO_LABELS[b] : LABELS[b]);

/** The fills' and lassos' own boil: how they wobble, and how far. */
function fillPanel(s: BrushSettings, onChange: () => void): HTMLElement {
  const root = el('div', 'bp-panel');
  root.appendChild(el('div', 'bp-panel-title', 'Fill & lasso'));
  root.appendChild(boilRows(s, onChange));
  return root;
}

function boilRows(s: BrushSettings, changed: () => void, types = BOIL_CHOICES, title = 'Boil'): HTMLElement {
  const box = el('div');
  box.appendChild(el('div', 'bp-row-label bp-sub', title));
  box.appendChild(chips(types, BOIL_LABELS, s.boil.type, (t) => {
    s.boil = { ...s.boil, type: t };
    strength.row.classList.toggle('off', t === 'none');
    changed();
  }));
  const strength = slider('Strength', 0, MAX_STRENGTH, s.boil.strength, (v) => { s.boil = { ...s.boil, strength: v }; strength.out.textContent = String(v); changed(); });
  strength.out.textContent = String(s.boil.strength);
  strength.row.classList.toggle('off', s.boil.type === 'none');
  box.appendChild(strength.row);
  return box;
}

/** Removes the listener of the last settings panel built that shows the second color (only one is open at a time). */
let secondListener: (() => void) | null = null;

/** Merge: new strokes join overlapping ones of the same look (one shape, no darker overlaps, one torn outline). */
function mergeSwitch(s: BrushSettings, changed: () => void): HTMLElement {
  const row = el('label', 'bp-row bp-switch');
  row.title = 'Overlapping strokes of this brush and color become one shape';
  row.appendChild(el('span', 'bp-row-label', 'Merge'));
  const pic = el('span', 'bp-merge-pic');
  pic.innerHTML = '<svg viewBox="0 0 34 16" aria-hidden="true"><circle cx="10" cy="8" r="6.5"/><circle cx="20" cy="8" r="6.5"/></svg>';
  const box = el('input', 'bp-toggle');
  box.type = 'checkbox';
  box.checked = s.merge;
  const show = () => pic.classList.toggle('on', s.merge);
  box.addEventListener('change', () => { s.merge = box.checked; show(); changed(); });
  show();
  row.append(pic, box);
  return row;
}

const BLEND_LABELS: Record<InsideBlend, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', add: 'Add', overlay: 'Overlay' };

/** A torn two-tone piece's middle: second color or a paper tinted with it, how strong, and how it blends. */
function insideSection(s: BrushSettings, color2: string, changed: () => void): HTMLElement {
  const ins = (s.inside ??= { ...DEFAULT_INSIDE });
  const sec = el('div', 'bp-inside');
  sec.appendChild(el('div', 'bp-row-label bp-sub', 'Inside'));
  const fills = el('div', 'bp-inside-fills');
  const all: HTMLButtonElement[] = [];
  for (const f of ['color', ...PAPER_TYPES] as Inside['fill'][]) {
    const b = el('button', 'bp-inside-fill');
    b.type = 'button';
    b.title = f === 'color' ? 'Second color' : `${PAPER_LABELS[f]} paper in the second color`;
    b.setAttribute('aria-label', b.title);
    const c = el('canvas');
    c.width = c.height = 56;
    const g = c.getContext('2d')!;
    g.fillStyle = color2;
    g.fillRect(0, 0, 56, 56);
    if (f !== 'color') {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = g.createPattern(paperTile(f), 'repeat')!;
      g.fillRect(0, 0, 56, 56);
    }
    b.appendChild(c);
    b.classList.toggle('on', ins.fill === f);
    b.addEventListener('click', () => { ins.fill = f; all.forEach((x) => x.classList.toggle('on', x === b)); changed(); });
    all.push(b);
    fills.appendChild(b);
  }
  sec.appendChild(fills);
  const op = slider('Opacity', 5, 100, Math.round(ins.opacity * 100), (v) => { ins.opacity = v / 100; op.out.textContent = v + '%'; changed(); });
  op.out.textContent = Math.round(ins.opacity * 100) + '%';
  sec.appendChild(op.row);
  sec.appendChild(chips(INSIDE_BLENDS, BLEND_LABELS, ins.blend, (b) => { ins.blend = b; changed(); }));
  return sec;
}

/** Pen pressure: how much it changes size and opacity (per brush), and the curve (shared). Folded until opened. */
export function pressureSection(brush: BrushId, s: BrushSettings, host: CurveHost, changed: () => void): HTMLElement {
  const sec = el('details', 'bp-press');
  const sum = el('summary', 'bp-press-sum');
  const state = el('span', 'bp-press-state');
  sum.append(el('span', '', 'Pen pressure'), state);
  sec.appendChild(sum);
  const show = () => {
    const on = [s.pSize > 0 ? 'size' : '', s.pOpacity > 0 && !evenOpacity(brush) ? 'opacity' : ''].filter(Boolean);
    state.textContent = on.length ? on.join(' + ') : 'off';
  };
  const ps = slider('Size', 0, 100, s.pSize, (v) => { s.pSize = v; ps.out.textContent = v ? v + '%' : 'Off'; show(); changed(); });
  ps.out.textContent = s.pSize ? s.pSize + '%' : 'Off';
  sec.appendChild(ps.row);
  if (!evenOpacity(brush)) {
    const po = slider('Opacity', 0, 100, s.pOpacity, (v) => { s.pOpacity = v; po.out.textContent = v ? v + '%' : 'Off'; show(); changed(); });
    po.out.textContent = s.pOpacity ? s.pOpacity + '%' : 'Off';
    sec.appendChild(po.row);
  }
  sec.appendChild(el('div', 'bp-row-label bp-sub', 'Curve (all brushes)'));
  sec.appendChild(curveEditor(host, changed));
  show();
  return sec;
}

export const SHAPE_LABELS: Record<ShapeKind, string> = { line: 'Line', rect: 'Rect', ellipse: 'Ellipse' };
export const BRUSH_LABELS = Object.fromEntries(BRUSHES.map((b) => [b, LABELS[b]])) as Record<BrushId, string>;

