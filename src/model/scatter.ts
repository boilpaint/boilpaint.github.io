import { pointInPolygon } from './geometry';

// Where loose pieces (sequins, beads, confetti) land. The page is a grid of cells, each with one piece of its own: a
// stroke or a loop shows the pieces of the cells it covers. So pieces stay put while a stroke grows, and each time a
// Reshuffle is laid (model/lays.ts) the same cells have pieces, moved a little or thrown again.

/** One piece: where it is, how big (about 1), which way it is turned (radians), and two numbers 0..1 to pick its kind and color by. */
export interface Bit { x: number; y: number; r: number; turn: number; kind: number; tone: number }

/** A number 0..1 from a cell and a seed. Pure. */
export function cellHash(x: number, y: number, seed: number, salt: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Which laying of a Reshuffle this is, and how far its pieces move (about 0..1): see StrokeItem.lay. */
export type Lay = readonly [number, number] | undefined;

/** How strongly a Reshuffle must be set before pieces are thrown again rather than nudged. */
export const RETHROW = 0.75;

/** The piece of cell (cx, cy), `cell` px wide. Pure. */
export function bitAt(cx: number, cy: number, cell: number, seed: number, lay?: Lay): Bit {
  const [i, k] = lay ?? [0, 0];
  const s2 = (seed + Math.imul(i, 0x1f123bb5)) | 0;
  const rethrown = i > 0 && k >= RETHROW;
  const pick = (salt: number) => cellHash(cx, cy, rethrown ? s2 : seed, salt);
  /** 0..1 as laid first, moving toward this laying's own number the further things are set to move. */
  const slid = (salt: number) => {
    const a = cellHash(cx, cy, seed, salt);
    return i === 0 ? a : a + (cellHash(cx, cy, s2, salt) - a) * Math.min(1, k * 0.8);
  };
  return {
    x: (cx + 0.5 + (slid(1) - 0.5) * 0.95) * cell, y: (cy + 0.5 + (slid(2) - 0.5) * 0.95) * cell,
    r: 0.82 + pick(3) * 0.36, turn: slid(4) * Math.PI * 2, kind: pick(5), tone: pick(6),
  };
}

const MAX_BITS = 6000;

/** Pieces in the order they lie, lowest first: decided by their cells, so a new one never reorders the others. */
function stacked(cells: Map<string, [number, number]>, cell: number, seed: number, lay: Lay, keep: (b: Bit, cx: number, cy: number) => boolean): Bit[] {
  const out: { b: Bit; z: number }[] = [];
  for (const [cx, cy] of cells.values()) {
    const b = bitAt(cx, cy, cell, seed, lay);
    if (keep(b, cx, cy)) out.push({ b, z: cellHash(cx, cy, seed, 7) });
  }
  return out.sort((a, b) => a.z - b.z).slice(0, MAX_BITS).map((o) => o.b);
}

/**
 * The pieces along a stroke of radius `rad`: packed in the middle, a few strays at its edges. `w`: pen pressure per
 * point. `near`: only the ones in this box [x0, y0, x1, y1] (a long stroke that is still being drawn). Pure.
 */
export function scatterAlong(pts: readonly number[], rad: number, cell: number, seed: number, lay?: Lay, w?: readonly number[], near?: readonly number[] | null): Bit[] {
  const n = pts.length / 2;
  if (n < 1 || !(cell > 0)) return [];
  const cells = new Map<string, [number, number]>(), dist = new Map<string, number>(), far = rad * 1.15 + cell * 2;
  for (let i = 0; i < Math.max(1, n - 1); i++) {
    const j = Math.min(n - 1, i + 1);
    const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[j * 2], by = pts[j * 2 + 1];
    if (near && (Math.max(ax, bx) < near[0] - far || Math.min(ax, bx) > near[2] + far || Math.max(ay, by) < near[1] - far || Math.min(ay, by) > near[3] + far)) continue;
    const R = rad * Math.max(0.3, w?.length ? (w[i] ?? 1) : 1), reach = R * 1.15, len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const x1 = Math.floor((Math.max(ax, bx) + reach) / cell), y1 = Math.floor((Math.max(ay, by) + reach) / cell);
    for (let cy = Math.floor((Math.min(ay, by) - reach) / cell); cy <= y1; cy++) {
      for (let cx = Math.floor((Math.min(ax, bx) - reach) / cell); cx <= x1; cx++) {
        // The first laying decides which cells have a piece, so none comes or goes while they are shuffled.
        const b = bitAt(cx, cy, cell, seed);
        const t = len2 > 0 ? Math.min(1, Math.max(0, ((b.x - ax) * (bx - ax) + (b.y - ay) * (by - ay)) / len2)) : 0;
        const d = Math.hypot(b.x - ax - (bx - ax) * t, b.y - ay - (by - ay) * t) / R;
        if (d > 1.15) continue;
        const key = `${cx},${cy}`, was = dist.get(key);
        if (was === undefined || d < was) { dist.set(key, d); cells.set(key, [cx, cy]); }
      }
    }
  }
  const out = stacked(cells, cell, seed, lay, (b, cx, cy) => {
    if (near && (b.x < near[0] || b.y < near[1] || b.x > near[2] || b.y > near[3])) return false;
    const d = dist.get(`${cx},${cy}`)!;
    return d <= 0.72 || cellHash(cx, cy, seed, 8) > (d - 0.72) / 0.43;
  });
  // A tap always leaves something.
  return out.length || (near && n > 1) ? out : [{ ...bitAt(Math.floor(pts[0] / cell), Math.floor(pts[1] / cell), cell, seed, lay), x: pts[0], y: pts[1] }];
}

/** The pieces inside a closed loop. Pure. */
export function scatterInside(loop: readonly number[], cell: number, seed: number, lay?: Lay): Bit[] {
  if (loop.length < 6 || !(cell > 0)) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < loop.length; i += 2) { x0 = Math.min(x0, loop[i]); y0 = Math.min(y0, loop[i + 1]); x1 = Math.max(x1, loop[i]); y1 = Math.max(y1, loop[i + 1]); }
  const cells = new Map<string, [number, number]>();
  for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) {
    for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
      if (cells.size >= MAX_BITS * 2) break;
      const b = bitAt(cx, cy, cell, seed);
      if (pointInPolygon(b.x, b.y, loop as number[])) cells.set(`${cx},${cy}`, [cx, cy]);
    }
  }
  return stacked(cells, cell, seed, lay, () => true);
}

/** Beads on a string: one every `gap` px along the line, turned the way it goes; a closed loop's beads meet up. Pure. */
export function strung(pts: readonly number[], gap: number, seed: number, lay?: Lay, closed = false): Bit[] {
  const n = pts.length / 2;
  if (n < 1 || !(gap > 0)) return [];
  const p = closed && n > 2 ? [...pts, pts[0], pts[1]] : pts;
  let total = 0;
  for (let i = 2; i + 1 < p.length; i += 2) total += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  const round = closed && total > gap * 3 ? Math.round(total / gap) : 0; // around a loop: a whole number of them, so the ends meet
  const step = round ? total / round : gap, most = Math.min(MAX_BITS, round || MAX_BITS);
  const out: Bit[] = [];
  const add = (x: number, y: number, turn: number) => {
    const b = bitAt(out.length, 0, 1, seed, lay), wob = lay && lay[0] > 0 ? gap * 0.16 * Math.min(1, lay[1]) : 0;
    out.push({ ...b, x: x + (cellHash(out.length, lay?.[0] ?? 0, seed, 9) - 0.5) * wob * 2, y: y + (cellHash(out.length, lay?.[0] ?? 0, seed, 10) - 0.5) * wob * 2, turn });
  };
  if (n === 1) { add(p[0], p[1], 0); return out; }
  let left = 0;
  for (let i = 2; i + 1 < p.length && out.length < most; i += 2) {
    const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    let d = left;
    for (; d <= len + 1e-6 && out.length < most; d += step) add(p[i - 2] + (dx * d) / len, p[i - 1] + (dy * d) / len, Math.atan2(dy, dx));
    left = d - len;
  }
  return out;
}
