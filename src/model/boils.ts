import type { BoilFx, BoilSetting, BoilType, Sparkle, SparkShape } from './types';

/** The ways to move there are, in the order the pickers show them. */
export const MOVES = ['boil', 'shake', 'wave', 'slices', 'drip', 'reshuffle', 'none'] as const satisfies readonly BoilType[];
export type Move = (typeof MOVES)[number];
/** What can go on top of any of them. */
export const EXTRAS = ['sparkle', 'glow', 'echo', 'chalk', 'shimmer'] as const;
export type Extra = (typeof EXTRAS)[number];

export const MOVE_LABELS: Record<Move, string> = { boil: 'Boil', shake: 'Shake', wave: 'Wave', slices: 'Slices', drip: 'Drip', reshuffle: 'Reshuffle', none: 'Still' };
export const EXTRA_LABELS: Record<Extra, string> = { sparkle: 'Sparkle', glow: 'Glow', echo: 'Echo', chalk: 'Chalk', shimmer: 'Shimmer' };
export const SPARK_SHAPES: readonly SparkShape[] = ['star', 'plus', 'dot', 'heart'];

/** Strength runs 0..this; 100 is the classic boil, above that the wobble gets bigger and broader. */
export const STRENGTH_MAX = 300;

/** What an extra starts out with. */
export const extraDefaults: { [K in Extra]: NonNullable<BoilFx[K]> } = {
  sparkle: { amount: 25, size: 30, shape: 'star', color: '#ffcf3a', around: true },
  glow: { amount: 60, size: 16 },
  echo: { amount: 40, far: 10 },
  chalk: { amount: 40, size: 4 },
  shimmer: { amount: 40 },
};
/** The least and most of each number. */
export const EXTRA_RANGE = { size: { sparkle: [6, 120], glow: [2, 60], chalk: [1, 12] }, far: [1, 40] } as const;

const num = (v: unknown, from: number, to: number, or: number): number => (typeof v === 'number' && v === v ? Math.min(to, Math.max(from, v)) : or);
const HEX = /^#[0-9a-f]{6}$/i;

/** The checked settings of one extra. */
function checked<K extends Extra>(k: K, raw: unknown): BoilFx[K] {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>, d = extraDefaults, amount = num(r.amount, 0, 100, d[k].amount);
  const make = (): BoilFx[Extra] => {
    switch (k as Extra) {
      case 'sparkle': {
        const color = typeof r.color === 'string' && (HEX.test(r.color) || r.color === 'own' || r.color === 'rainbow') ? r.color : d.sparkle.color;
        const s: Sparkle = { amount, size: num(r.size, ...EXTRA_RANGE.size.sparkle, d.sparkle.size), shape: SPARK_SHAPES.includes(r.shape as SparkShape) ? (r.shape as SparkShape) : d.sparkle.shape, color };
        if (r.around === true) s.around = true;
        if (r.twinkle === true) s.twinkle = true;
        return s;
      }
      case 'glow': return { amount, size: num(r.size, ...EXTRA_RANGE.size.glow, d.glow.size), ...(typeof r.color === 'string' && HEX.test(r.color) ? { color: r.color } : {}) };
      case 'echo': return { amount, far: num(r.far, ...EXTRA_RANGE.far, d.echo.far) };
      case 'chalk': return { amount, size: num(r.size, ...EXTRA_RANGE.size.chalk, d.chalk.size) };
      case 'shimmer': return { amount };
    }
  };
  return make() as BoilFx[K];
}

/** What the boils of older drawings are now: they look as they did. */
function older(type: BoilType, strength: number): { wide?: number; fx?: BoilFx } | null {
  const s = Math.min(100, strength); // looks topped out there
  switch (type) {
    case 'wiggle': return { wide: 100 };
    case 'scratch': return { wide: -100 };
    case 'chalk': return { fx: { chalk: { amount: 30, size: 3 } } };
    case 'echo': return { fx: { echo: { amount: 40, far: Math.min(40, 3 + 0.048 * strength) } } };
    case 'shimmer': return { fx: { shimmer: { amount: s / 10 } } };
    case 'sparkle': return { fx: { sparkle: { amount: 20 * Math.min(1, s / 25), size: 10, shape: 'plus', color: '#ffffff' } } };
    case 'glow': return { fx: { glow: { amount: s / 2, size: 9 } } };
    default: return null;
  }
}

export interface Modern { type: Move; strength: number; wide: number; fx: BoilFx }
const known = new WeakMap<BoilSetting, Modern>();
/** A boil setting with every number checked, and an older one as what it is now. */
export function modernBoil(b: BoilSetting): Modern {
  const had = known.get(b);
  if (had) return had;
  const strength = num(b.strength, 0, STRENGTH_MAX, 0), was = older(b.type, strength), fx: BoilFx = {};
  for (const k of EXTRAS) { const one = checked(k, b.fx?.[k] ?? was?.fx?.[k]); if (one) Object.assign(fx, { [k]: one }); }
  const type: Move = was ? 'boil' : (MOVES as readonly string[]).includes(b.type) ? (b.type as Move) : 'none';
  const made: Modern = { type, strength, wide: was?.wide ?? num(b.wide, -100, 100, 0), fx };
  known.set(b, made);
  return made;
}

/** A checked setting as it is kept: without what is as usual. */
export const boilOf = ({ type, strength, wide, fx }: Modern): BoilSetting => ({ type, strength, ...(wide ? { wide } : {}), ...(Object.keys(fx).length ? { fx } : {}) });

/** What there is to do for a boil setting: the way it moves ('none' when it doesn't), and what goes on top. */
export function planOf(b: BoilSetting): { move: Move; extras: Extra[] } {
  const m = modernBoil(b);
  return { move: m.strength > 0 ? m.type : 'none', extras: EXTRAS.filter((k) => m.fx[k] && m.fx[k]!.amount > 0) };
}

/** How much finer the noise of a boil is, and how much farther it moves, for `wide` (-100..100). */
export function spread(wide: number): [fine: number, far: number] {
  const t = Math.abs(wide) / 100;
  return wide > 0 ? [0.3 ** t, 2.5 ** t] : wide < 0 ? [3.5 ** t, 0.5 ** t] : [1, 1];
}

/** Strokes with the same key are moved together. */
export function boilKey(b: BoilSetting): string {
  const fx = b.fx && EXTRAS.filter((k) => b.fx![k]).map((k) => `${k}${JSON.stringify(b.fx![k])}`).join();
  return `${b.type}:${b.strength}${b.wide ? `~${b.wide}` : ''}${fx ? `+${fx}` : ''}`;
}

/** A boil setting in a few words. */
export function boilName(b: BoilSetting): string {
  const { move, extras } = planOf(b), on = extras.length > 1 ? String(extras.length) : extras.length ? EXTRA_LABELS[extras[0]] : '';
  if (move === 'none') return on ? (extras.length > 1 ? `Still + ${on}` : on) : 'Still';
  return `${MOVE_LABELS[move]} ${Math.round(modernBoil(b).strength)}${on && ` + ${on}`}`;
}
