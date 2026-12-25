import { isLookItem } from '../model/looks';
import { IDENTITY, type Item, type Mat2D } from '../model/types';

// What is drawn on small pictures (layers, frames, the gallery): the items at that size. They are kept, so that
// whatever is worked out from an item there (merged shapes, torn edges) is found again by the same object.

const scaled = (m: Mat2D, k: number): Mat2D => [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k];

/** Points of a line closer together than this (px of the picture) can't be told apart there. */
const GAP = 0.7;
const LINES: readonly string[] = ['pen', 'pencil', 'marker'];

/** Which points of a line to keep: its ends, and between them every one at least `gap` from the one before it. */
function apart(p: readonly number[], gap: number): number[] {
  const n = p.length >> 1, out = [0];
  let x = p[0], y = p[1];
  for (let i = 1; i < n - 1; i++) {
    const dx = p[i * 2] - x, dy = p[i * 2 + 1] - y;
    if (dx * dx + dy * dy < gap * gap) continue;
    x = p[i * 2]; y = p[i * 2 + 1];
    out.push(i);
  }
  if (n > 1) out.push(n - 1);
  return out;
}

function make(it: Item, k: number): Item {
  if (k === 1 && !isLookItem(it)) return it;
  const t = scaled(it.transform, k);
  if (isLookItem(it)) return { ...it, transform: t, from: scaled(it.from ?? IDENTITY, k) }; // a cut-out also remembers where it was cut from there
  const line = it.kind === 'erase' ? it.tape === undefined : it.kind === 'stroke' && LINES.includes(it.brush);
  if (!line || k > 0.5 || (it.kind !== 'erase' && it.kind !== 'stroke')) return { ...it, transform: t };
  const p = it.points, at = p.length < 6 ? null : apart(p, GAP / Math.max(1e-6, Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3])));
  if (!at || at.length * 2 === p.length) return { ...it, transform: t };
  const points = at.flatMap((i) => [p[i * 2], p[i * 2 + 1]]);
  if (it.kind === 'erase') return { ...it, transform: t, points };
  const { w, a } = it;
  return { ...it, transform: t, points, ...(w ? { w: at.map((i) => w[i]) } : {}), ...(a ? { a: at.map((i) => a[i]) } : {}) };
}

const made = new WeakMap<Item, Map<number, Item>>();
/** An item as it is on a picture `k` times the size of the drawing: the same object each time it is asked for. */
export function smallItem(it: Item, k: number): Item {
  let sizes = made.get(it);
  if (!sizes) { sizes = new Map(); made.set(it, sizes); }
  let hit = sizes.get(k);
  if (!hit) { hit = make(it, k); sizes.set(k, hit); }
  return hit;
}
