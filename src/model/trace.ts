import { animHold, animOf, frameCount, isAnimated, MAX_ANIM_FRAMES, setAnimated } from './anim';
import { withCount } from './cels';
import { newId } from './project';
import { VIDEO_FPS, type Item, type Project, type StrokeItem } from './types';

/**
 * Lines that animate along the stroke just drawn. 'draw': the line draws itself and stays. 'travel': a short piece of
 * it runs along the stroke and leaves at the end. 'pop': it is there all at once; the letters of a word come one by one.
 */
export type TraceMode = 'draw' | 'travel' | 'pop';
/** The ways a single line goes along itself. */
export type LineMode = Exclude<TraceMode, 'pop'>;
/** 'mine': as fast as the pen moved; 'slow' / 'fast': half and twice that; 'whole': over the whole animation. */
export type TraceSpeed = 'mine' | 'slow' | 'fast' | 'whole';

/** How the line moves on its way: at the pen's own changing speed, evenly, or easing at the start, the end or both. */
export type TraceMotion = 'hand' | 'even' | 'in' | 'out' | 'inout';
export const TRACE_MOTIONS: TraceMotion[] = ['hand', 'even', 'in', 'out', 'inout'];
/** How far along (0..1) an eased line is after `u` (0..1) of its time. Pure. */
export function ease(m: Exclude<TraceMotion, 'hand'>, u: number): number {
  if (m === 'in') return u * u;
  if (m === 'out') return 1 - (1 - u) * (1 - u);
  if (m === 'inout') return u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
  return u;
}

/** How much of the stroke's length the travelling piece covers. */
export const PIECE = 0.3;
/** A quick flick still takes this many frames, or it would just appear. */
const LEAST = 3;
const STRETCH: Record<Exclude<TraceSpeed, 'whole'>, number> = { mine: 1, slow: 2, fast: 0.5 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Where `v` falls in the rising list `xs`, as an index with a fraction. */
export function indexAt(xs: number[], v: number): number {
  const last = xs.length - 1;
  if (v >= xs[last]) return last;
  if (v <= xs[0]) return 0;
  let lo = 0, hi = last;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= v) lo = m; else hi = m; }
  return lo + (v - xs[lo]) / (xs[hi] - xs[lo]);
}
export function valueAt(xs: number[], i: number): number {
  const k = Math.min(xs.length - 1, Math.floor(i));
  return k + 1 < xs.length ? lerp(xs[k], xs[k + 1], i - k) : xs[k];
}

/** The part of a stroke between two points of it (indexes, fractions allowed), keeping its seed so it boils the same. Pure. */
export function cutStroke(it: StrokeItem, from: number, to: number): StrokeItem {
  const n = it.points.length / 2;
  const a = Math.max(0, Math.min(n - 1, from)), b = Math.max(a, Math.min(n - 1, to));
  const at: number[] = [a];
  for (let i = Math.floor(a) + 1; i < b; i++) at.push(i);
  if (b > a) at.push(b);
  const pick = (xs: number[]) => at.map((i) => valueAt(xs, i));
  const x = it.points.filter((_, i) => i % 2 === 0), y = it.points.filter((_, i) => i % 2 === 1);
  const px = pick(x), py = pick(y);
  return {
    ...it, id: newId(), points: at.flatMap((_, i) => [r2(px[i]), r2(py[i])]),
    ...(it.w ? { w: pick(it.w) } : {}), ...(it.a ? { a: pick(it.a) } : {}),
  };
}

/** How many frames a line takes at a speed of its own (at most what an animation holds is up to the caller). */
export function framesOf(p: Project, it: StrokeItem, times: number[], mode: LineMode, speed: Exclude<TraceSpeed, 'whole'>): number {
  const dot = !it.points.some((v, i) => i > 1 && Math.abs(v - it.points[i % 2]) > 1);
  const ms = (times[times.length - 1] - times[0]) * STRETCH[speed] * (mode === 'travel' ? 1 + PIECE : 1);
  return Math.max(dot ? 1 : LEAST, Math.round((ms / 1000) * (VIDEO_FPS / animHold(animOf(p)))));
}

/** What shows on each of `n` frames. `times`: when each point was drawn (ms, rising). */
function pieces(it: StrokeItem, times: number[], n: number, mode: LineMode, motion: TraceMotion): StrokeItem[] {
  const count = it.points.length / 2, t0 = times[0], T = times[count - 1] - t0;
  const byTime = (u: number) => (T > 0 ? indexAt(times, t0 + u * T) : u * (count - 1));
  const len = [0];
  for (let i = 1; i < count; i++) len.push(len[i - 1] + Math.hypot(it.points[i * 2] - it.points[i * 2 - 2], it.points[i * 2 + 1] - it.points[i * 2 - 1]));
  const L = len[count - 1], piece = PIECE * L;
  if (mode === 'draw') return Array.from({ length: n }, (_, i) => {
    const u = (i + 1) / n;
    return i === n - 1 ? it : cutStroke(it, 0, motion === 'hand' ? byTime(u) : indexAt(len, ease(motion, u) * L));
  });
  return Array.from({ length: n }, (_, i) => {
    const v = (i + 0.5) / n, u = v * (1 + PIECE); // past 1 the front has arrived and the back catches up
    const head = motion !== 'hand' ? ease(motion, v) * (L + piece) : u <= 1 ? valueAt(len, byTime(u)) : L + ((u - 1) / PIECE) * piece;
    return cutStroke(it, indexAt(len, Math.max(0, head - piece)), indexAt(len, Math.min(L, head)));
  });
}

/**
 * Puts a stroke on layer `id` as an animation starting on frame `at`, on top of what is there; the animation gets
 * longer when it needs to. `end` is the frame the line is finished on, so the next stroke can go on from there. A drawn
 * line stays on until the layer's next empty keyframe. Null when there is no such drawing layer. Pure.
 */
export function traceStroke(p: Project, id: string, it: StrokeItem, times: number[], at: number, mode: LineMode, speed: TraceSpeed, motion: TraceMotion = 'hand'): { project: Project; end: number; cut: boolean } | null {
  const l0 = p.layers.find((l) => l.id === id);
  if (!l0 || l0.kind !== 'drawing' || !it.points.length) return null;
  const count = frameCount(p), whole = speed === 'whole' && count >= LEAST;
  const start = whole ? 0 : at;
  const want = whole ? count : framesOf(p, it, times, mode, speed === 'whole' ? 'mine' : speed);
  const n = Math.min(want, MAX_ANIM_FRAMES - start), end = start + n - 1;
  // A travelling line is gone on the frame after it, or it would hold on when the animation grows later.
  const need = Math.min(MAX_ANIM_FRAMES, end + 1 + +(mode === 'travel' && !whole));

  let q = isAnimated(l0) ? p : setAnimated(p, id, true);
  if (need > count) q = withCount(q, need);
  const l = q.layers.find((x) => x.id === id)!;
  if (!isAnimated(l)) return null;
  const old = l.frames, frames: Item[][] = old.slice();
  const held = old.map((_, f) => l.held?.[f] === true);
  pieces(it, times, n, mode, motion).forEach((piece, i) => { frames[start + i] = [...old[start + i], piece]; held[start + i] = false; });
  if (mode === 'travel') { if (end + 1 < held.length) held[end + 1] = false; }
  else for (let f = end + 1; f < old.length; f++) {
    if (held[f]) { frames[f] = frames[f - 1]; continue; }
    if (!old[f].length) break; // an empty keyframe clears the layer
    frames[f] = [...old[f], it];
  }
  const next = { ...l, frames, held };
  return { project: { ...q, updatedAt: Date.now(), layers: q.layers.map((x) => (x === l ? next : x)) }, end, cut: n < want };
}
