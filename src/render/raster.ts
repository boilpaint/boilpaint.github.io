import { apply, itemBounds } from '../model/geometry';
import type { Run, RunOp } from '../model/runs';
import type { Item } from '../model/types';
import type { AssetCache } from './brushes';
import { itemSpill, opItems } from './torn';

/** x0 y0 x1 y1, integer canvas px, x1/y1 exclusive. */
export type Box = [number, number, number, number];

// Items are immutable: an edit produces a new object, so object identity is the version.
const versions = new WeakMap<RunOp, number>();
let nextVersion = 1;
function versionOf(it: RunOp): number {
  let v = versions.get(it);
  if (v === undefined) { v = nextVersion++; versions.set(it, v); }
  return v;
}

/** One token per op: its identity version; fill ops also record whether their mask is loaded. */
export function opTokens(run: Run, assets: AssetCache): string[] {
  return run.ops.map((o) => versionOf(o) + (o.kind === 'fill' ? (assets.get(o.mask) ? 'm' : 'x') : ''));
}

/** Cache key: run key plus each op's token. */
export function runCacheKey(run: Run, assets: AssetCache): string {
  return keyOf(run.key, opTokens(run, assets));
}

const keyOf = (runKey: string, tokens: string[]) => runKey + ':' + tokens.join('|');

/**
 * If `prev` is a strict prefix of `next` (same ops, same order, only new ops appended), the index of the first
 * new op; otherwise -1. Pure.
 */
export function appendedFrom(prev: readonly string[], next: readonly string[]): number {
  if (prev.length === 0 || prev.length >= next.length) return -1;
  for (let i = 0; i < prev.length; i++) if (prev[i] !== next[i]) return -1;
  return prev.length;
}

/** Canvas box the ops can paint (or erase), brush width and stamp slop included; null if empty. Pure. */
export function opsBounds(ops: readonly RunOp[], w: number, h: number): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [op, it] of ops.flatMap((o): Array<[RunOp, Item]> => (o.kind === 'erase' ? [[o, o]] : opItems(o).map((i) => [o, i])))) {
    const t = it.transform;
    const sc = Math.max(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]));
    if (it.kind === 'erase') {
      const r = (it.tape !== undefined ? 0.6 * it.size : it.size / 2) * sc + 2; // a peeled tape strip's corners reach further
      for (let i = 0; i + 1 < it.points.length; i += 2) {
        const [x, y] = apply(t, it.points[i], it.points[i + 1]);
        x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
      }
      continue;
    }
    const b = itemBounds(it);
    if (b.w <= 0 && b.h <= 0) continue;
    const extra = itemSpill(op, it);
    x0 = Math.min(x0, b.x - extra); y0 = Math.min(y0, b.y - extra);
    x1 = Math.max(x1, b.x + b.w + extra); y1 = Math.max(y1, b.y + b.h + extra);
  }
  if (x0 === Infinity) return null;
  const box: Box = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(w, Math.ceil(x1)), Math.min(h, Math.ceil(y1))];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}
