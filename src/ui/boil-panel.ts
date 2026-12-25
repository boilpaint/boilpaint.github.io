import { boilOf, EXTRA_LABELS, EXTRA_RANGE, extraDefaults, EXTRAS, modernBoil, MOVE_LABELS, MOVES, SPARK_SHAPES, STRENGTH_MAX, type Extra, type Modern, type Move } from '../model/boils';
import type { BoilFx, BoilSetting, SparkShape } from '../model/types';
import { el, labelled, picks, slider, switchRow } from './dom';
import { dot } from './modify-panel';

// How a line moves and what goes on top of it: the same rows for a brush and for a picture's layer.

/** The rows of boils.webp, the moving pictures on the tiles (dev/boil-sheet.html makes it), and the steps in each. */
export const BOIL_ROWS: readonly (Move | Extra)[] = [...MOVES, ...EXTRAS];
export const BOIL_STEPS = 4;

/** Tiles that show what each choice does. */
function tiles<T extends Move | Extra>(options: readonly T[], labels: Record<T, string>, on: (v: T) => boolean, tap: (v: T) => void): HTMLElement {
  const grid = el('div', 'bp-boils');
  for (const o of options) {
    const b = el('button', 'bp-btile'), pic = el('i', 'bp-boilpic'), is = on(o);
    b.type = 'button';
    b.dataset.boil = o;
    b.classList.toggle('on', is);
    b.setAttribute('aria-pressed', String(is));
    pic.style.setProperty('--row', String(BOIL_ROWS.indexOf(o)));
    b.append(pic, el('span', 'bp-btile-name', labels[o]));
    b.addEventListener('click', () => tap(o));
    grid.append(b);
  }
  return grid;
}

/** What `wide` is called for the ways to move that have it: its name, and its two ends. */
const WIDTHS: Partial<Record<Move, [string, string, string]>> = { boil: ['Wobble', 'Fine', 'Wide'], wave: ['Waves', 'Short', 'Long'], slices: ['Strips', 'Thin', 'Thick'], drip: ['Drips', 'Thin', 'Thick'] };

const SHAPE_NAMES: Record<SparkShape, string> = { star: 'Stars', plus: 'Glints', dot: 'Dots', heart: 'Hearts' };
const SHAPE_PATHS: Record<SparkShape, string> = {
  star: 'M9 0C9.6 6 12 8.4 18 9C12 9.6 9.6 12 9 18C8.4 12 6 9.6 0 9C6 8.4 8.4 6 9 0Z', plus: 'M8 1h2v7h7v2h-7v7H8v-7H1V8h7z', dot: 'M9 4a5 5 0 1 0 0 10a5 5 0 1 0 0-10z',
  heart: 'M9 16.5C-1 9.5 1.5 2 5.6 2C7.4 2 8.6 3.2 9 4.3C9.4 3.2 10.6 2 12.4 2C16.5 2 19 9.5 9 16.5Z',
};
function shapeFace(s: SparkShape): HTMLElement {
  const box = el('span', 'bp-spark');
  box.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="${SHAPE_PATHS[s]}"/></svg>`;
  return box;
}

const GOLD = extraDefaults.sparkle.color, WHITE = '#ffffff';
/** Swatches: the ones there always are, the one in use, and your second color. */
function swatches(fixed: readonly string[], on: string, { color, color2 }: Colors, pick: (c: string) => void): HTMLElement {
  const pale = !fixed.includes('rainbow') ? color : `color-mix(in srgb, ${color} 40%, #ffffff)`, second = color2.toLowerCase(); // (glints are, a halo isn't)
  const face = (c: string) => { const d = dot(c === 'own' ? pale : c === 'rainbow' ? '' : c); if (c === 'rainbow') d.className = 'bp-dot rainbow'; return d; };
  const names: Record<string, string> = { own: fixed.includes('rainbow') ? 'A pale one of the line' : 'The line\u2019s own', rainbow: 'All colors', [GOLD]: 'Gold', [WHITE]: 'White', [second]: 'Your second color' };
  return labelled('Color', picks('bp-picks even', [...new Set([...fixed, on, second])], (c) => names[c] ?? c, face, on, pick));
}

/** The last settings of what goes on top, for when it is switched on again. */
const last: BoilFx = {};

/** The two drawing colors. */
interface Colors { color: string; color2: string }
export interface BoilRowsOptions { moves?: readonly Move[]; extras?: boolean; colors?: () => Colors }

/** `put` gets the new setting (`live`: a slider on its way). */
export function boilRows(get: () => BoilSetting, put: (b: BoilSetting, live: boolean) => void, { moves = MOVES, extras = true, colors = () => ({ color: GOLD, color2: WHITE }) }: BoilRowsOptions = {}): HTMLElement {
  const box = el('div', 'bp-look-rows');
  const set = (patch: Partial<Modern>, live = false) => put(boilOf({ ...modernBoil(get()), ...patch }), live);
  const bar = (label: string, min: number, max: number, value: number, to: (v: number) => Partial<Modern>, text: (v: number) => string = String) => {
    const s = slider(label, min, max, Math.round(value), (v) => set(to(v), true), text);
    s.input.addEventListener('change', () => set(to(+s.input.value)));
    return s.row;
  };
  /** The setting with something on top changed (undefined: taken off). */
  const topped = <K extends Extra>(k: K, one: BoilFx[K]): Partial<Modern> => {
    const fx: BoilFx = { ...modernBoil(get()).fx };
    if (one) Object.assign(fx, { [k]: one }); else delete fx[k];
    if (one) Object.assign(last, { [k]: one });
    return { fx };
  };
  function extraRows(k: Extra, fx: BoilFx): HTMLElement[] {
    const now = <K extends Extra>(e: K) => modernBoil(get()).fx[e]!;
    const of = <K extends Extra>(e: K, label: string, field: 'amount' | 'size' | 'far', [min, max]: readonly [number, number] = [1, 100]) =>
      bar(label, min, max, (fx[e] as unknown as Record<string, number>)[field], (v) => topped(e, { ...now(e), [field]: v } as BoilFx[K]));
    const size = (e: 'sparkle' | 'glow' | 'chalk', label = 'Size') => of(e, label, 'size', EXTRA_RANGE.size[e]);
    if (k === 'sparkle') {
      const s = fx.sparkle!, change = (patch: Partial<typeof s>) => { const next = { ...now('sparkle'), ...patch }; if (!next.around) delete next.around; if (!next.twinkle) delete next.twinkle; set(topped('sparkle', next)); };
      return [
        labelled('Shape', picks('bp-picks even', SPARK_SHAPES, (v) => SHAPE_NAMES[v], shapeFace, s.shape, (shape) => change({ shape }))),
        swatches([GOLD, WHITE, 'own', 'rainbow'], s.color, colors(), (c) => change({ color: c })),
        of('sparkle', 'How many', 'amount'), size('sparkle'),
        switchRow('Around the line too', !!s.around, (on) => change({ around: on || undefined } as Partial<typeof s>)),
        switchRow('Twinkle in place', !!s.twinkle, (on) => change({ twinkle: on || undefined } as Partial<typeof s>)),
      ];
    }
    if (k === 'glow') {
      return [swatches(['own', GOLD, WHITE], fx.glow!.color ?? 'own', colors(), (c) => { const { color: _, ...g } = now('glow'); set(topped('glow', c === 'own' ? g : { ...g, color: c })); }),
        of('glow', 'Brightness', 'amount'), size('glow')];
    }
    if (k === 'echo') return [of('echo', 'Opacity', 'amount'), of('echo', 'Distance', 'far', EXTRA_RANGE.far)];
    if (k === 'chalk') return [of('chalk', 'Amount', 'amount'), size('chalk', 'Grain')];
    return [of('shimmer', 'Amount', 'amount')];
  }
  const render = () => {
    const m = modernBoil(get()), ends = WIDTHS[m.type];
    box.replaceChildren(tiles(moves, MOVE_LABELS, (v) => v === m.type, (type) => { set({ type, ...(m.strength || type === 'none' ? {} : { strength: 50 }) }); render(); }));
    if (m.type !== 'none') box.append(bar('Strength', 0, STRENGTH_MAX, m.strength, (strength) => ({ strength })));
    if (ends) box.append(bar(ends[0], -100, 100, m.wide, (wide) => ({ wide }), (v) => (v < 0 ? `${ends[1]} ${-v}` : v > 0 ? `${ends[2]} ${v}` : 'Even')));
    if (!extras) return;
    box.append(el('div', 'bp-sub', 'On top'), tiles(EXTRAS, EXTRA_LABELS, (k) => !!m.fx[k], (k) => { set(topped(k, m.fx[k] ? undefined : { ...extraDefaults[k], ...last[k] } as BoilFx[typeof k])); render(); }));
    for (const k of EXTRAS) if (m.fx[k]) box.append(...(Object.keys(m.fx).length > 1 ? [el('div', 'bp-sub', EXTRA_LABELS[k])] : []), ...extraRows(k, m.fx));
  };
  render();
  return box;
}
