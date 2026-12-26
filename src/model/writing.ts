import { frameCount, isAnimated, MAX_ANIM_FRAMES, setAnimated } from './anim';
import { isHeld, tidy, withCount } from './cels';
import { lettersOf } from './letters';
import { cutStroke, ease, indexAt, PIECE, valueAt, type TraceMode, type TraceMotion } from './trace';
import type { DrawingLayer, Item, Project, StrokeItem } from './types';

/**
 * A writing: strokes that draw themselves one after the other, a word say, and all of it takes the time between a first
 * and a last frame. When it gets another stroke, or its start or end moves, all of its strokes are laid again.
 */
export interface Written { item: StrokeItem; /** When each point was drawn (ms, rising). */ times: number[] }

/** One way the writing has lain on its layer: what it put on which frame, and the frames that held on before it did. */
interface Laying { from: number; to: number; mode: TraceMode; motion: TraceMotion; strokes: Written[]; pieces: Item[][]; split: number[] }
export interface Writing { from: number; to: number; layerId: string | null; laid: Laying[] }

export const newWriting = (from: number, to: number): Writing => {
  const b = Math.max(0, Math.min(MAX_ANIM_FRAMES - 1, Math.round(to)));
  return { from: Math.max(0, Math.min(b, Math.round(from))), to: b, layerId: null, laid: [] };
};

type Animated = DrawingLayer & { frames: Item[][] };
const layerOf = (p: Project, id: string | null): Animated | null => {
  const l = p.layers.find((x) => x.id === id);
  return l && isAnimated(l) ? l : null;
};

/** How the writing lies in this drawing (after an undo that is an earlier way). Null: none of it is there, or it was changed or moved by hand, and then it is left alone. Pure. */
export function layingIn(p: Project, w: Writing): Laying | null {
  const l = layerOf(p, w.layerId);
  if (!l) return null;
  for (let i = w.laid.length - 1; i >= 0; i--) {
    const { pieces } = w.laid[i];
    if (pieces.every((xs, f) => !xs?.length || (!!l.frames[f] && xs.every((x) => l.frames[f].includes(x))))) return w.laid[i];
  }
  return null;
}
export const strokesIn = (p: Project, w: Writing): Written[] => layingIn(p, w)?.strokes ?? [];

/** The writing as it is in this drawing: after an undo its start and end go back too. Pure. */
export function writingIn(p: Project, w: Writing): Writing {
  const l = layingIn(p, w);
  return l && (l.from !== w.from || l.to !== w.to) ? { ...w, from: l.from, to: l.to } : w;
}

/** A stroke that was laid at a speed of its own (traceStroke) goes with the writing it follows, or starts a new one. Pure. */
export function noteStroke(w: Writing | null, before: Project, after: Project, layerId: string, s: Written, at: number, end: number, mode: TraceMode = 'draw', motion: TraceMotion = 'hand'): Writing {
  const l = layerOf(after, layerId)!, was = before.layers.find((x) => x.id === layerId) as DrawingLayer | undefined;
  const prev = w && w.layerId === layerId ? layingIn(before, w) : null;
  const go = prev && prev.to === at ? prev : null;
  const old = (f: number): Item[] => was?.frames?.[Math.min(f, was.frames.length - 1)] ?? was?.items ?? [];
  const mine = l.frames.map((xs, f) => { const o = old(f); return [...(go?.pieces[Math.min(f, go.pieces.length - 1)] ?? []).filter((x) => xs.includes(x)), ...xs.filter((x) => !o.includes(x))]; });
  const split = l.frames.map((_, f) => f).filter((f) => f > 0 && !isHeld(l, f) && (!was?.frames || f >= was.frames.length || isHeld(was, f)));
  const laying: Laying = { from: go?.from ?? at, to: end, mode, motion, strokes: [...(go?.strokes ?? []), s], pieces: mine, split: [...new Set([...(go?.split ?? []), ...split])] };
  return { from: laying.from, to: end, layerId, laid: [...(go ? w!.laid : []), laying] };
}

/** A tap still takes a moment: as long as this (ms), or as far as the line is wide. */
const TAP = 80;

/** One stroke's share of the way: how long it takes and how far it goes, with where its points come. */
interface Leg { it: StrokeItem; times: number[]; ms: number; len: number; along: number[]; dot: boolean }
function legOf({ item, times }: Written): Leg {
  const p = item.points, along = [0];
  for (let i = 2; i < p.length; i += 2) along.push(along[along.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const len = along[along.length - 1], dot = len < 1;
  return { it: item, times, ms: Math.max(TAP, times[times.length - 1] - times[0]), len: dot ? Math.max(1, item.size) : len, along, dot };
}

/** The part of a stroke between two points of its way (0..1 of its length). Null: nothing of it. */
function part(g: Leg, from: number, to: number): StrokeItem | null {
  if (to <= 0 || from >= 1 || to <= from) return null;
  if (g.dot || (from <= 0 && to >= 1)) return g.it;
  return cutStroke(g.it, indexAt(g.along, Math.max(0, from) * g.len), indexAt(g.along, Math.min(1, to) * g.len));
}

/** What shows on each of `n` frames: for each stroke its part, or null. */
function shown(legs: Leg[], n: number, mode: TraceMode, motion: TraceMotion): (StrokeItem | null)[][] {
  if (mode === 'pop') { // whole letters, evenly from the first frame on
    const of = lettersOf(legs.map((g) => g.it)), many = Math.max(...of) + 1;
    return Array.from({ length: n }, (_, i) => { const up = Math.ceil(((i + 1) * many) / n); return legs.map((g, k) => (of[k] < up ? g.it : null)); });
  }
  const hand = motion === 'hand', sum = (f: (g: Leg) => number) => legs.reduce((s, g) => s + f(g), 0);
  const T = sum((g) => g.ms), L = sum((g) => g.len);
  /** How far along all of the strokes the line is after `u` (0..1) of the time. */
  const reach = (u: number): number => {
    if (!hand) return ease(motion, u) * L;
    let t = u * T, done = 0;
    for (const g of legs) {
      if (t < g.ms) {
        const took = g.times[g.times.length - 1] - g.times[0];
        return done + (g.dot || took <= 0 ? (t / g.ms) * g.len : valueAt(g.along, indexAt(g.times, g.times[0] + (t / g.ms) * took)));
      }
      t -= g.ms; done += g.len;
    }
    return L;
  };
  const span = (a: number, b: number) => {
    let done = 0;
    return legs.map((g) => { const from = (a - done) / g.len, to = (b - done) / g.len; done += g.len; return part(g, from, to); });
  };
  return Array.from({ length: n }, (_, i) => {
    if (mode === 'draw') return i === n - 1 ? legs.map((g) => g.it) : span(0, reach((i + 1) / n));
    // Travelling: past the end the front has arrived and the back catches up.
    const v = (i + 0.5) / n, piece = PIECE * L;
    const u = v * (1 + PIECE), head = !hand ? ease(motion, v) * (L + piece) : u <= 1 ? reach(u) : L + ((u - 1) / PIECE) * piece;
    return span(head - piece, Math.min(L, head));
  });
}

const same = (a: Item[], b: Item[]) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

/**
 * Lays the writing on layer `id` between its first and last frame, with `add` as its newest stroke; the animation gets
 * longer when it needs to. A drawn writing stays on until the layer's next empty keyframe. Everything else on those
 * frames stays as it is, over or under the writing as it was. Null: there is no such layer, or nothing to lay. Pure.
 */
export function layWriting(p: Project, id: string, w: Writing, mode: TraceMode, motion: TraceMotion, add?: Written): { project: Project; writing: Writing } | null {
  const l0 = p.layers.find((l) => l.id === id);
  if (!l0 || l0.kind !== 'drawing') return null;
  const now = w.layerId === id ? layingIn(p, w) : null, strokes = [...(now?.strokes ?? []), ...(add?.item.points.length ? [add] : [])];
  if (!strokes.length) return null;
  const { from, to } = newWriting(w.from, w.to), count = frameCount(p);
  let q = isAnimated(l0) ? p : setAnimated(p, id, true);
  // A travelling line is gone on the frame after it, or it would hold on when the animation grows later.
  if (to >= count) q = withCount(q, Math.min(MAX_ANIM_FRAMES, to + 1 + +(mode === 'travel')));
  const l = q.layers.find((x) => x.id === id)!;
  if (!isAnimated(l)) return null;

  // Without the writing: a frame that only had a keyframe for its sake holds on again.
  const old = l.frames, mine = new Map<Item, number>();
  now?.pieces.forEach((xs) => xs?.forEach((x) => { if (!mine.has(x)) mine.set(x, -1); }));
  const order = new Map(strokes.map((s, i) => [s.item.id, i]));
  for (const x of mine.keys()) mine.set(x, order.get(pieceOf.get(x) ?? x.id) ?? 0);
  const rest: Item[][] = [], held: boolean[] = [];
  old.forEach((xs, f) => {
    const r = mine.size && xs.some((x) => mine.has(x)) ? xs.filter((x) => !mine.has(x)) : xs;
    held.push(f > 0 && (isHeld(l, f) || (!!now?.split.includes(f) && same(r, rest[f - 1]))));
    rest.push(held[f] ? rest[f - 1] : r);
  });

  /** A frame's drawing with these strokes: each where it was, a new one on top. */
  const put = (f: number, parts: (StrokeItem | null)[]): Item[] => {
    const out: Item[] = [];
    let k = 0;
    const upTo = (i: number) => { for (; k <= i; k++) if (parts[k]) out.push(parts[k]!); };
    for (const x of old[f]) { const i = mine.get(x); if (i === undefined) out.push(x); else upTo(i); }
    upTo(parts.length - 1);
    return out;
  };
  const legs = strokes.map(legOf), whole = strokes.map((s) => s.item);
  const frames = rest.slice(), hold = held.slice(), split: number[] = [], pieces: Item[][] = [];
  const key = (f: number) => { if (held[f]) split.push(f); hold[f] = false; };
  shown(legs, to - from + 1, mode, motion).forEach((parts, i, all) => {
    const f = from + i;
    if (mode === 'pop' && i > 0 && held[f] && parts.every((x, k) => x === all[i - 1][k])) { frames[f] = frames[f - 1]; pieces[f] = pieces[f - 1]; return; } // no new letter: it holds
    key(f);
    parts.forEach((x, k) => { if (x) pieceOf.set(x, strokes[k].item.id); });
    frames[f] = put(f, parts);
    pieces[f] = parts.filter((x) => x !== null);
  });
  if (mode === 'travel') { if (to + 1 < frames.length) key(to + 1); }
  else for (let f = to + 1; f < frames.length; f++) {
    if (held[f]) frames[f] = frames[f - 1];
    else if (!rest[f].length) break; // an empty keyframe clears the layer
    else frames[f] = put(f, whole);
    pieces[f] = whole;
  }
  const next = tidy({ ...l, frames, held: hold });
  return {
    project: { ...q, updatedAt: Date.now(), layers: q.layers.map((x) => (x === l ? next : x)) },
    writing: { from, to, layerId: id, laid: [...(w.layerId === id ? w.laid : []), { from, to, mode, motion, strokes, pieces, split }] },
  };
}
/** Which stroke a piece is a part of. */
const pieceOf = new WeakMap<Item, string>();
