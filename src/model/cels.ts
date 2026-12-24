import { animFrameAt, animOf, fitVideoFrames, frameCount, isAnimated, isVideo, MAX_ANIM_FRAMES } from './anim';
import { remapFx } from './looks';
import type { Anim, DrawingLayer, FrameTag, Item, Layer, Project } from './types';

/**
 * Holds: a drawing on an animated layer can last for several frames. Every frame still has its item list; a frame that
 * continues the one before it is flagged in `held` and shares that frame's very same list, so rendering, export and
 * pictures treat it like any other frame. A layer without `held` has a drawing (or a blank) of its own on every frame.
 */
type Animated = DrawingLayer & { frames: Item[][] };

/** One keyframe of a layer and the time it holds: its drawing (or nothing, when it is empty) shows on frames start..end-1. */
export interface Run { start: number; end: number; blank: boolean }

export const isHeld = (l: DrawingLayer, f: number): boolean => f > 0 && l.held?.[f] === true;

/** Drops hold flags that no longer continue the frame before them, and the whole list when nothing is held. */
export function tidy<L extends DrawingLayer>(l: L): L {
  const fr = l.frames;
  if (!fr || !l.held) return l;
  const held = fr.map((x, i) => i > 0 && l.held![i] === true && (x === fr[i - 1] || (x.length === 0 && fr[i - 1].length === 0)));
  const { held: _, ...rest } = l;
  return (held.includes(true) ? { ...rest, held } : rest) as L;
}

export function runsOf(l: Animated): Run[] {
  const out: Run[] = [];
  l.frames.forEach((f, i) => {
    if (isHeld(l, i)) out[out.length - 1].end = i + 1;
    else out.push({ start: i, end: i + 1, blank: f.length === 0 });
  });
  return out;
}

/** The drawing shown on frame f. */
export function runAt(l: Animated, f: number): Run {
  let start = f, end = f + 1;
  while (isHeld(l, start)) start--;
  while (end < l.frames.length && isHeld(l, end)) end++;
  return { start, end, blank: l.frames[f].length === 0 };
}

/** How many frames each keyframe of a layer lasts (on 1s, 2s, 3s…), or 0 when they differ. The last one doesn't count: it holds to the end. */
export function evenHold(l: Animated): number {
  const long = runsOf(l).slice(0, -1).map((r) => r.end - r.start);
  return long.every((n) => n === long[0]) ? long[0] ?? 0 : 0;
}

const flags = (l: Animated): boolean[] => l.frames.map((_, i) => isHeld(l, i));

/** Puts one drawing on frames start..end-1. */
export function setSpan(l: Animated, start: number, end: number, items: Item[]): Animated {
  if (end <= start) return l;
  const frames = l.frames.slice(), held = flags(l);
  for (let i = start; i < end; i++) { frames[i] = items; held[i] = i > start; }
  if (end < frames.length && held[end] && l.frames[end - 1] !== items) held[end] = false; // what follows stands on its own
  return tidy({ ...l, frames, held });
}

/** The layer with exactly n frames: trimmed, or its last drawing held on. */
export function fitFrames(l: Animated, n: number): Animated {
  const frames = l.frames.slice(0, n), held = flags(l).slice(0, n);
  while (frames.length < n) { frames.push(frames[frames.length - 1] ?? []); held.push(frames.length > 1); }
  return tidy({ ...l, frames, held });
}

/** The whole project with n frames: every layer's last drawing (and any footage's last picture) holds on. */
export function withCount(p: Project, n: number): Project {
  const a = animOf(p), was = frameCount(p);
  const from = Array.from({ length: n }, (_, i) => (i < was ? i : -1));
  return {
    ...p,
    anim: { ...a, count: n, ...(a.tags ? { tags: Array.from({ length: n }, (_, i) => a.tags![i] ?? null) } : {}) },
    layers: p.layers.map((l0): Layer => { const l = remapFx(l0, from); return isAnimated(l) ? fitFrames(l, n) : isVideo(l) ? { ...l, frames: fitVideoFrames(l.frames, n) } : l; }),
  };
}

function editLayer(p: Project, id: string, fn: (l: Animated) => Animated): Project {
  const l = p.layers.find((x) => x.id === id);
  if (!l || !isAnimated(l)) return p;
  const next = fn(l);
  return next === l ? p : { ...p, updatedAt: Date.now(), layers: p.layers.map((x) => (x === l ? next : x)) };
}

/** Puts an empty keyframe on held frame f: nothing shows from there to the next keyframe. Unchanged when f has one. */
export function beginDrawing(p: Project, id: string, f: number): Project {
  return editLayer(p, id, (l) => (isHeld(l, f) ? endAt(l, f) : l));
}
function endAt(l: Animated, f: number): Animated {
  const r = runAt(l, f), frames = l.frames.slice(), held = flags(l);
  for (let i = f; i < r.end; i++) { frames[i] = []; held[i] = i > f; }
  return tidy({ ...l, frames, held });
}

/** The drawing on frame f stops there: blank from f until the next drawing. */
export function endHere(p: Project, id: string, f: number): Project {
  return editLayer(p, id, (l) => (l.frames[f].length ? endAt(l, f) : l));
}

/** Takes the drawing on frame f away: the one before holds over its time (the first leaves a blank). */
export function deleteRun(p: Project, id: string, f: number): Project {
  return editLayer(p, id, (l) => {
    const r = runAt(l, f);
    if (r.start === 0) return r.blank ? l : endAt(l, 0);
    const before = runAt(l, r.start - 1);
    return setSpan(l, before.start, r.end, l.frames[before.start]);
  });
}

/** Puts a drawing on frame f; it lasts to the end of what was showing there. */
export function pasteRun(p: Project, id: string, f: number, items: Item[]): Project {
  return editLayer(p, id, (l) => setSpan(l, f, runAt(l, f).end, items));
}

/** Blanks after a drawing become holds of it. */
export function holdBlanks(p: Project, id: string): Project {
  return editLayer(p, id, (l) => {
    if (!l.frames.some((f, i) => i > 0 && !f.length && l.frames.slice(0, i).some((x) => x.length))) return l;
    const frames = l.frames.slice(), held = flags(l);
    for (let i = 1; i < frames.length; i++) if (!frames[i].length && frames[i - 1].length) { frames[i] = frames[i - 1]; held[i] = true; }
    return tidy({ ...l, frames, held });
  });
}

/**
 * Drags the right edge of the drawing starting at `start` to `end`: the next drawing starts there instead. A drawing
 * never disappears; a blank can. The last edge leaves a blank behind it, or adds frames past the end.
 */
export function moveEdge(p: Project, id: string, start: number, end: number): Project {
  const l0 = p.layers.find((x) => x.id === id);
  if (!l0 || !isAnimated(l0)) return p;
  const r = runAt(l0, start), n = l0.frames.length;
  let to = Math.max(r.start + 1, Math.round(end));
  if (r.end === n && to > n) {
    to = Math.min(MAX_ANIM_FRAMES, to);
    return to === n ? p : { ...withCount(p, to), updatedAt: Date.now() };
  }
  if (r.end < n) { const next = runAt(l0, r.end); to = Math.min(to, next.blank ? next.end : next.end - 1); }
  if (to === r.end) return p;
  return editLayer(p, id, (l) => {
    if (r.end === n) return endAt(l, to);
    const next = runAt(l, r.end), after = l.frames[next.start];
    return setSpan(setSpan(l, r.start, to, l.frames[r.start]), to, next.end, after);
  });
}

/** Moves the keyframe on `start` by `delta` frames, never onto its neighbours; only the blank a layer starts with gives way. */
export function slideRun(p: Project, id: string, start: number, delta: number): Project {
  const l0 = p.layers.find((x) => x.id === id);
  if (!l0 || !isAnimated(l0)) return p;
  const r = runAt(l0, start);
  const before = r.start > 0 ? runAt(l0, r.start - 1) : null;
  const least = before ? (before.blank && before.start === 0 ? 0 : before.start + 1) : 0;
  const to = Math.max(least, Math.min(r.end - 1, r.start + Math.round(delta)));
  if (to === r.start) return p;
  return editLayer(p, id, (l) => {
    const mine = l.frames[r.start];
    const cleared = before ? setSpan(l, before.start, to, l.frames[before.start]) : setSpan(l, 0, to, []);
    return setSpan(cleared, to, r.end, mine);
  });
}

/**
 * Repeats the layer from its first frame through the drawing on f, over and over to the end. A last drawing that holds
 * to the very end counts for as long as the drawing before it, or there would be no time left to repeat in.
 */
export function repeatToEnd(p: Project, id: string, f: number): Project {
  return editLayer(p, id, (l) => {
    const n = l.frames.length, r = runAt(l, f);
    let len = r.end;
    if (len === n && r.start > 0) { const b = runAt(l, r.start - 1); len = Math.min(n, r.start + (b.end - b.start)); }
    if (len >= n) return l;
    const h = flags(l);
    return tidy({ ...l, frames: l.frames.map((_, i) => l.frames[i % len]), held: h.map((_, i) => h[i % len]) });
  });
}

/**
 * Puts every drawing on k's (each lasts k frames), on the given layers or on all of them. The animation gets as long
 * as it needs; doing only some layers, or with footage, never shortens it. Null when it would pass the frame limit.
 */
export function setExposure(p: Project, ids: string[] | null, k: number): Project | null {
  const mine = p.layers.filter((l): l is Animated => isAnimated(l) && (!ids || ids.includes(l.id)));
  if (!mine.length) return p;
  const need = Math.max(...mine.map((l) => runsOf(l).length * k));
  const keep = ids !== null || p.layers.some(isVideo);
  const n = keep ? Math.max(need, frameCount(p)) : need;
  if (n > MAX_ANIM_FRAMES) return null;
  const layers = p.layers.map((l) => {
    if (!isAnimated(l) || !mine.includes(l)) return l;
    const runs = runsOf(l), frames: Item[][] = [], held: boolean[] = [];
    for (const r of runs) for (let i = 0; i < k; i++) { frames.push(l.frames[r.start]); held.push(i > 0); }
    return { ...l, frames, held };
  });
  // Looks set by hand follow the drawings they were set on (a layer without drawings goes by the first animated one).
  const refit = (l: Animated): number[] => {
    const from = Array.from({ length: n }, () => -1);
    runsOf(l).forEach((r, i) => { for (let j = 0; j < k && i * k + j < n; j++) from[i * k + j] = Math.min(r.end - 1, r.start + j); });
    return from;
  };
  const sized = withCount({ ...p, layers }, n), old = p.anim?.tags;
  const q = { ...sized, layers: sized.layers.map((l, i): Layer => {
    const was = p.layers[i];
    if (!was.fx || (ids && !mine.includes(was as Animated))) return l;
    return { ...l, fx: remapFx(was, refit(mine.includes(was as Animated) ? (was as Animated) : mine[0])).fx } as Layer;
  }) };
  if (ids || !old) return { ...q, updatedAt: Date.now() };
  // Everything was retimed: each tag goes to where its drawing is now (going by the first animated layer).
  const tags: (FrameTag | null)[] = Array.from({ length: n }, () => null);
  runsOf(mine[0]).forEach((r, i) => {
    for (let f = r.start; f < r.end; f++) if (old[f]) tags[Math.min(n - 1, i * k + Math.min(k - 1, f - r.start))] = old[f];
  });
  return { ...q, updatedAt: Date.now(), anim: { ...q.anim!, tags } };
}

/** The frames playback goes through (first and last, both included): all of them, or the part being looped. */
export function playRange(p: Project): [number, number] {
  const last = frameCount(p) - 1, r = animOf(p).range;
  if (!r || r[0] > last) return [0, last];
  const a = Math.max(0, Math.min(last, r[0]));
  return [a, Math.max(a, Math.min(last, r[1]))];
}

/** The part playback loops, as an animation of its own (its frame 0 is the range's first). */
export function rangeAnim(p: Project): Anim {
  const [a, b] = playRange(p);
  return { ...animOf(p), count: b - a + 1 };
}

/** Which frame playback shows `v` video frames after the start of its range. */
export const playFrameAt = (p: Project, v: number): number => playRange(p)[0] + animFrameAt(v, rangeAnim(p));

/**
 * The drawings onion skin shows around frame f: their first frames, nearest first. Holds count once and blanks are
 * skipped.
 */
export function onionRuns(l: Animated, f: number, before: number, after: number): { before: number[]; after: number[] } {
  const runs = runsOf(l), at = runs.findIndex((r) => f >= r.start && f < r.end);
  const starts = (rs: Run[], n: number) => rs.filter((r) => !r.blank).slice(0, n).map((r) => r.start);
  return { before: starts(runs.slice(0, at).reverse(), before), after: starts(runs.slice(at + 1), after) };
}
