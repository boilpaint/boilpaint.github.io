import { apply, itemBounds } from '../model/geometry';
import type { Run, RunOp } from '../model/runs';
import type { Item } from '../model/types';
import type { BakePlan } from './bake';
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

/** What a picture of a run shows: the run (its boil) and the ops painted on it, in order, with their tokens. */
export interface RunPic { run: string; tokens: string[]; ops: readonly RunOp[] }

/** The picture that a run which only gained ops at its end goes on from, and the first op to add; null: there is none. Pure. */
export function goesOnFrom(pics: ReadonlyMap<string, RunPic>, runKey: string, tokens: readonly string[]): [string, number] | null {
  for (const [key, pic] of pics) {
    const n = pic.run === runKey ? appendedFrom(pic.tokens, tokens) : -1;
    if (n >= 0) return [key, n];
  }
  return null;
}

/**
 * How a run gets its picture: `ops` are painted on top of picture `from`, or (`box`) in just that part of it, which is
 * wiped first (null: the picture is right as it is). Without a picture to go on from they are painted on a clean one.
 */
export interface Way { from: string | null; ops: readonly RunOp[]; box?: Box | null }

/**
 * The least there is to paint for a run, given the pictures a layer has. `taken`: a picture that another run shows. When
 * ops went, came or changed, only the part of the page they touch is painted again. Pure.
 */
export function wayToPaint(pics: ReadonlyMap<string, RunPic>, run: Run, tokens: readonly string[], taken: (key: string) => boolean, w: number, h: number): Way {
  const on = goesOnFrom(pics, run.key, tokens);
  if (on) return { from: on[0], ops: run.ops.slice(on[1]) };
  const now = new Set(tokens);
  let from: string | null = null, like: RunPic | null = null, stayed: string[] = [];
  for (const [key, pic] of pics) {
    const same = pic.run === run.key && !taken(key) ? pic.tokens.filter((t) => now.has(t)) : [];
    if (same.length > stayed.length) { from = key; like = pic; stayed = same; }
  }
  const had = new Set(stayed);
  if (!like || !tokens.filter((t) => had.has(t)).every((t, i) => t === stayed[i])) return { from: null, ops: run.ops };
  const { tokens: old, ops } = like;
  const box = opsBounds([...ops.filter((_, i) => !now.has(old[i])), ...run.ops.filter((_, i) => !had.has(tokens[i]))], w, h);
  return { from, box, ops: box ? run.ops.filter((op) => overlap(opsBounds([op], w, h), box)) : [] };
}

const overlap = (a: Box | null, b: Box): boolean => !!a && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * The ops a layer has to paint before it can show these runs, given the pictures it has and which runs bake. Modifiers
 * are left out: their masks are made with the picture. Pure.
 */
export function leftToPaint(runs: readonly { run: Run; key: string }[], assets: AssetCache,
  have: { textures: ReadonlyMap<string, RunPic>; patches: { has(key: string): boolean } } | undefined, plan: BakePlan, w: number, h: number): RunOp[] {
  const shown = new Set(runs.map((r) => r.key));
  return runs.flatMap(({ run, key }, i) => {
    if (i < plan.from && i < plan.count) return []; // in the bake
    if (run.ops[0].kind === 'look' || have?.textures.has(key) || have?.patches.has(key)) return [];
    return have && i >= plan.count ? [...wayToPaint(have.textures, run, opTokens(run, assets), (k) => shown.has(k), w, h).ops] : run.ops;
  });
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

/** The runs that make up a layer as it was drawn: no modifiers, and ink that is put down anew each time only the first time. Pure. */
export function asDrawn<R extends { run: Run }>(runs: readonly R[]): R[] {
  return runs.filter((r) => !r.run.look && !r.run.lay?.i);
}

/** Whether a piece painted in `box` of a w x h page is all there: one that reaches the edge may have been cut off. */
export const allInside = ([x0, y0, x1, y1]: Box, w: number, h: number): boolean => x0 > 0 && y0 > 0 && x1 < w && y1 < h;

/** Pixels as the graphics chip has them (colors times alpha) as a 2D canvas gives them. Changes them in place. */
export function unpremultiplied(px: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.length);
  for (let i = 3; i < px.length; i += 4) {
    const a = px[i];
    if (a === 0 || a === 255) continue;
    const k = 255 / a;
    out[i - 3] = px[i - 3] * k;
    out[i - 2] = px[i - 2] * k;
    out[i - 1] = px[i - 1] * k;
  }
  return out;
}
