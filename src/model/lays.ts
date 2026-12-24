import { aroundPoint, itemBounds, mul } from './geometry';
import type { MergeOp } from './merge';
import { isMaterial } from './mixed-media';
import { mulberry32 } from './rng';
import type { DrawItem, Mat2D } from './types';

/** Reshuffle: a piece is laid down again on each boil step, a little differently, and comes round again after this many. */
export const MAX_LAYS = 4;
/** How many ways a Reshuffle is laid for a boil of `frames` steps. Pure. */
export const layCount = (frames: number): number => Math.max(1, Math.min(MAX_LAYS, Math.floor(frames)));

/** Which laying shows on boil step `step`: in turn, never the same twice running (nor from the last step to the first). Pure. */
export function layAt(step: number, n: number, frames: number): number {
  if (n <= 1 || frames <= 1) return 0;
  const f = ((step % frames) + frames) % frames, i = f % n;
  return f === frames - 1 && i === 0 ? 1 : i;
}

/** How far a piece that is laid again moves (canvas px) and turns (radians) at strength 100. */
const SHIFT = 7, TURN = 0.045;

type Laid = DrawItem | MergeOp;
const cache = new WeakMap<object, Map<string, Laid>>();

function boundsOf(op: Laid): { x: number; y: number; w: number; h: number } {
  if (op.kind !== 'merge') return itemBounds(op);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of op.members) { const b = itemBounds(m); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * The same piece laid the `i`th time (0: as drawn). Loose materials keep their place and their pieces land differently
 * (see model/scatter.ts); anything else is put down a little off and turned, with its texture and torn edges made
 * afresh. Cached by the piece, so its raster is kept. Pure.
 */
export function relay(op: Laid, i: number, strength: number): Laid {
  if (i === 0) return op;
  const key = `${i}:${strength}`;
  let by = cache.get(op);
  if (!by) { by = new Map(); cache.set(op, by); }
  const hit = by.get(key);
  if (hit) return hit;
  const k = Math.max(0, strength) / 100;
  let out: Laid;
  if (op.kind === 'stroke' && isMaterial(op.brush)) out = { ...op, lay: [i, k] };
  else {
    const b = boundsOf(op), id = op.kind === 'merge' ? op.members[0].id : op.id;
    let h = 2166136261;
    for (let c = 0; c < id.length; c++) h = Math.imul(h ^ id.charCodeAt(c), 16777619);
    const r = mulberry32((h ^ Math.imul(i, 0x9e3779b1)) >>> 0);
    // A long piece turns less, so its ends don't swing far out.
    const turn = (r() * 2 - 1) * TURN * k * Math.min(1, 500 / Math.max(1, Math.hypot(b.w, b.h)));
    const c = Math.cos(turn), s = Math.sin(turn);
    const move: Mat2D = mul([1, 0, 0, 1, (r() * 2 - 1) * SHIFT * k, (r() * 2 - 1) * SHIFT * k], aroundPoint([c, s, -s, c, 0, 0], b.x + b.w / 2, b.y + b.h / 2));
    const seeded = (seed: number) => (seed + Math.imul(i, 0x1f123bb5)) >>> 0;
    if (op.kind === 'merge') {
      const members = op.members.map((m) => ({ ...m, seed: seeded(m.seed), transform: mul(move, m.transform) }));
      out = { ...op, id: `${op.id}~${i}`, members, cuts: op.cuts.map((c2) => c2.map((e) => ({ ...e, transform: mul(move, e.transform) }))) };
    } else if (op.kind === 'fill') out = { ...op, id: `${op.id}~${i}`, transform: mul(move, op.transform) };
    else out = { ...op, seed: seeded(op.seed), transform: mul(move, op.transform) };
  }
  by.set(key, out);
  return out;
}
