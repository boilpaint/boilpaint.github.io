import { frameCount, insertHold, isAnimated, MAX_ANIM_FRAMES, setAnimated } from './anim';
import { isHeld, runAt, runsOf, setSpan, type Run } from './cels';
import { invert, mul } from './geometry';
import { newId } from './project';
import type { CelLink, DrawingLayer, Item, Layer, Mat2D, Project } from './types';

/**
 * Linked copies: a drawing (one keyframe of a layer) that follows another one. What changes on the source changes on
 * its copies and on their copies, in the same undo step; what is drawn or changed on a copy is its own and never goes
 * back. Every drawing still has all of its ink, so painting, export and files treat a copy like any other drawing:
 * `links` only says which keyframe follows which.
 */
type Animated = DrawingLayer & { frames: Item[][] };

const byId = (xs: Item[]) => new Map(xs.map((x) => [x.id, x]));
/** Whether two things say the same, whatever they are made of. Pure. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** These say something about each other: a copy has all of them from its source, or none. */
const LINE = ['points', 'w', 'a', 'b', 'mask', 'x', 'y', 'h'];
/** The change from `was` to `now`, done to the copy's own version too: what the copy has changed itself stays, and a move moves it along. */
function changed(was: Item, now: Item, mine: Item): Item {
  if (was === now) return mine;
  if (mine === was) return now;
  const a = was as unknown as Record<string, unknown>, b = now as unknown as Record<string, unknown>, x = mine as unknown as Record<string, unknown>, out = { ...x };
  const ownLine = LINE.some((k) => !same(a[k], x[k]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (same(a[k], b[k])) continue;
    if (k === 'transform') {
      const m = a[k] as Mat2D, flat = Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9;
      out[k] = same(m, x[k]) || flat ? b[k] : same(b[k], x[k]) ? x[k] : mul(mul(b[k] as Mat2D, invert(m)), x[k] as Mat2D);
    } else if (LINE.includes(k) ? !ownLine : same(a[k], x[k])) { if (b[k] === undefined) delete out[k]; else out[k] = b[k]; }
  }
  return out as unknown as Item;
}

/** The copy after its source went from `was` to `now`. New ink goes over the ink it follows, and under what the copy has of its own. Pure. */
export function followed(was: Item[], now: Item[], copy: Item[]): Item[] {
  if (was === now) return copy;
  const old = byId(was), next = byId(now), mine = byId(copy), both = (x: Item) => old.has(x.id) && next.has(x.id);
  let out = copy.filter((x) => next.has(x.id) || !old.has(x.id)).map((x) => (both(x) ? changed(old.get(x.id)!, next.get(x.id)!, x) : x));
  const before = was.filter(both), after = now.filter(both);
  if (before.some((x, i) => x.id !== after[i].id)) { // it has another order there
    const have = byId(out), order = after.filter((x) => have.has(x.id));
    let k = 0;
    out = out.map((x) => (both(x) ? have.get(order[k++].id)! : x));
  }
  // New ink: right under the next ink the two share, else over the last one.
  const under = new Map<string, Item[]>(), top: Item[] = [];
  let next_: string | null = null;
  for (let i = now.length - 1; i >= 0; i--) {
    const x = now[i];
    if (mine.has(x.id)) next_ = x.id;
    else if (!old.has(x.id)) { if (next_ === null) top.unshift(x); else under.set(next_, [x, ...(under.get(next_) ?? [])]); }
  }
  if (!under.size && !top.length) return out;
  let last = -1;
  out.forEach((x, i) => { if (next.has(x.id)) last = i; });
  return [...(last < 0 ? top : []), ...out.flatMap((x, i) => [...(under.get(x.id) ?? []), x, ...(i === last ? top : [])])];
}

/** Links that say something: each on the first frame of a keyframe, following one that is there, never in a circle. Undefined when none are left. */
export function checkLinks(raw: unknown, l: Animated): CelLink[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = new Set<string>(), at = new Set<number>();
  const good = raw.filter((k): k is CelLink => {
    if (!k || typeof k !== 'object') return false;
    const { id, f } = k as CelLink;
    if (typeof id !== 'string' || !id || id.length > 60 || ids.has(id) || !Number.isInteger(f) || f < 0 || f >= l.frames.length || isHeld(l, f) || at.has(f)) return false;
    ids.add(id); at.add(f);
    return true;
  });
  const up = new Map(good.map((k) => [k.id, typeof k.from === 'string' && k.from !== k.id && ids.has(k.from) ? k.from : undefined]));
  for (const { id } of good) {
    const seen = new Set([id]);
    for (let s = up.get(id); s !== undefined; s = up.get(s)) { if (seen.has(s)) { up.set(id, undefined); break; } seen.add(s); }
  }
  const followedOnes = new Set(up.values());
  const out = good.filter((k) => up.get(k.id) !== undefined || followedOnes.has(k.id)).map((k): CelLink => ({ id: k.id, f: k.f, ...(up.get(k.id) !== undefined ? { from: up.get(k.id) } : {}) }));
  return out.length ? out : undefined;
}
const withLinks = (l: Animated, links: CelLink[] | undefined): Animated => {
  const { links: _, ...rest } = l;
  return links ? { ...rest, links } : (rest as Animated);
};

/** Which keyframe of before each one now is: by its list of ink (moves, frames put in or taken out), else by its place (it was drawn on). */
function sameRuns(old: Animated, a: Run[], now: Animated, b: Run[]): number[] {
  const out = b.map(() => -1), free = new Set(a.keys()), by = new Map<Item[], number[]>();
  a.forEach((r, i) => { const xs = old.frames[r.start]; by.set(xs, [...(by.get(xs) ?? []), i]); });
  const pick = (find: (r: Run) => number | undefined) => b.forEach((r, j) => { if (out[j] >= 0) return; const i = find(r); if (i !== undefined && i >= 0) { out[j] = i; free.delete(i); } });
  pick((r) => by.get(now.frames[r.start])?.find((i) => free.has(i) && a[i].start === r.start));
  pick((r) => by.get(now.frames[r.start])?.find((i) => free.has(i)));
  pick((r) => a.findIndex((x, i) => free.has(i) && x.start === r.start));
  return out;
}

function carried(old: Animated, l0: Animated, follow: boolean): Animated {
  const a = runsOf(old), b = runsOf(l0), was = sameRuns(old, a, l0, b), names = old.links!;
  const place = new Map<string, number>(); // where each named drawing is now
  for (const n of names) { const j = was.indexOf(a.findIndex((r) => r.start === n.f)); if (j >= 0) place.set(n.id, b[j].start); }
  const up = new Map(names.map((n) => [n.id, n.from]));
  const source = (id: string) => { let s = up.get(id); while (s !== undefined && !place.has(s)) s = up.get(s); return s; }; // one in the middle is gone: its copy follows the one before it
  const links = checkLinks(names.filter((n) => place.has(n.id)).map((n) => ({ id: n.id, f: place.get(n.id)!, from: source(n.id) })), l0);
  if (!links) return withLinks(l0, undefined);
  let l = l0;
  if (follow) {
    const before = new Map(names.map((n) => [n.id, old.frames[n.f]])), now = new Map(links.map((k) => [k.id, l0.frames[k.f]]));
    const pass = (id: string) => {
      for (const k of links) {
        if (k.from !== id) continue;
        // An edit that has changed the copy as well has done there what it does (layers merged, everything moved).
        if (now.get(k.id) === before.get(k.id)) now.set(k.id, followed(before.get(id)!, now.get(id)!, now.get(k.id)!));
        pass(k.id);
      }
    };
    for (const k of links) if (!k.from) pass(k.id);
    for (const k of links) { const xs = now.get(k.id)!; if (xs !== l.frames[k.f]) l = setSpan(l, k.f, runAt(l, k.f).end, xs); }
  }
  // A list of ink of its own for each of them: that is how they are told apart next time.
  const mine = new Map(links.map((k) => [l.frames[k.f], k.f]));
  for (const r of runsOf(l)) { const f = mine.get(l.frames[r.start]); if (f !== undefined && f !== r.start) l = setSpan(l, r.start, r.end, l.frames[r.start].slice()); }
  return withLinks(l, links);
}

/**
 * After an edit: links stay with their drawings, and what changed on a source changes on its copies. `follow` false:
 * the copies stay as they are. Pure; hands back `now` itself when no links have to do with it.
 */
export function keepLinks(was: Project, now: Project, follow = true): Project {
  if (was === now || !now.layers.some((l) => l.kind === 'drawing' && l.links)) return now;
  const layers = now.layers.map((l): Layer => {
    if (l.kind !== 'drawing' || !l.links) return l;
    if (!isAnimated(l)) return withLinks(l as Animated, undefined);
    const old = was.layers.find((x) => x.id === l.id);
    if (old === l) return l;
    if (old?.kind === 'drawing' && isAnimated(old) && old.links === l.links) return old.frames === l.frames && old.held === l.held ? l : carried(old, l, follow);
    return withLinks(l, checkLinks(l.links, l)); // the edit has set them itself, or the layer is new
  });
  return layers.some((l, i) => l !== now.layers[i]) ? { ...now, layers } : now;
}

/**
 * A linked copy of a layer's drawing. On a frame it holds on, or an empty one after it: a keyframe there. On its own
 * keyframe: on the next frame, which is put in when there is none to take. `frame`: where the copy is. Null when there
 * is nothing to copy, or no room for another frame. Pure.
 */
export function linkedCopy(p: Project, id: string, f: number): { project: Project; frame: number } | null {
  const get = (q: Project) => q.layers.find((x) => x.id === id) as Animated;
  const l0 = p.layers.find((x) => x.id === id);
  if (!l0 || l0.kind !== 'drawing') return null;
  let q = isAnimated(l0) ? p : setAnimated(p, id, true), l = get(q), at = f;
  const r = runAt(l, f), src = r.blank ? runsOf(l).filter((x) => !x.blank && x.end <= r.start).at(-1) : r;
  if (!src) return null;
  if (!r.blank && f === r.start) {
    at = f + 1;
    if (r.end === at && !(at < l.frames.length && runAt(l, at).blank)) {
      if (frameCount(q) >= MAX_ANIM_FRAMES) return null;
      q = keepLinks(q, insertHold(q, f, id));
      l = get(q);
    }
  }
  const old = (l.links ?? []).filter((k) => k.f !== at), from = old.find((k) => k.f === src.start)?.id ?? newId();
  const links: CelLink[] = [...old, ...(old.some((k) => k.id === from) ? [] : [{ id: from, f: src.start }]), { id: newId(), f: at, from }];
  l = setSpan(l, at, runAt(l, at).end, l.frames[src.start].slice());
  l = withLinks(l, checkLinks(links, l));
  return { project: { ...q, updatedAt: Date.now(), layers: q.layers.map((x) => (x.id === id ? l : x)) }, frame: at };
}

/** What the drawing on frame f follows, and what follows it: the frames those start on. Pure. */
export function linksAt(l: DrawingLayer, f: number): { from: number | null; copies: number[] } {
  const me = l.links && isAnimated(l) ? l.links.find((k) => k.f === runAt(l, f).start) : undefined;
  if (!me) return { from: null, copies: [] };
  return { from: l.links!.find((k) => k.id === me.from)?.f ?? null, copies: l.links!.filter((k) => k.from === me.id).map((k) => k.f).sort((a, b) => a - b) };
}

/** All drawings that change along with the one on frame f, copies of its copies too: the frames they start on. Pure. */
export function followersOf(l: DrawingLayer, f: number): number[] {
  const out: number[] = [], next = [f];
  while (next.length) for (const c of linksAt(l, next.pop()!).copies) { out.push(c); next.push(c); }
  return out.sort((a, b) => a - b);
}

/** The drawing on frame f follows nothing any more; it stays as it is, and so do its own copies. Pure. */
export function unlink(p: Project, id: string, f: number): Project {
  const l = p.layers.find((x) => x.id === id);
  if (l?.kind !== 'drawing' || !isAnimated(l) || linksAt(l, f).from === null) return p;
  const s = runAt(l, f).start, next = withLinks(l, checkLinks(l.links!.map((k) => (k.f === s ? { id: k.id, f: k.f } : k)), l));
  return { ...p, updatedAt: Date.now(), layers: p.layers.map((x) => (x === l ? next : x)) };
}
