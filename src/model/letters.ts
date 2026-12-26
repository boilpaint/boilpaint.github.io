import type { StrokeItem } from './types';

type Box = [number, number, number, number];
const boxOf = (it: StrokeItem): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity], p = it.points;
  for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); }
  return b;
};
const wide = (b: Box) => Math.max(b[2] - b[0], b[3] - b[1]);

/** At most this many points of a stroke are looked at. */
const LOOK = 90;
const some = (it: StrokeItem): number[] => {
  const n = it.points.length / 2, step = Math.max(1, Math.ceil(n / LOOK)), out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(it.points[i * 2], it.points[i * 2 + 1]);
  if ((n - 1) % step) out.push(it.points[n * 2 - 2], it.points[n * 2 - 1]);
  return out;
};
/** Whether the lines cross. */
function cross(a: number[], b: number[]): boolean {
  const side = (px: number, py: number, qx: number, qy: number, x: number, y: number) => Math.sign((qx - px) * (y - py) - (qy - py) * (x - px));
  for (let i = 0; i + 3 < a.length; i += 2) for (let k = 0; k + 3 < b.length; k += 2) {
    if (side(a[i], a[i + 1], a[i + 2], a[i + 3], b[k], b[k + 1]) * side(a[i], a[i + 1], a[i + 2], a[i + 3], b[k + 2], b[k + 3]) < 0
      && side(b[k], b[k + 1], b[k + 2], b[k + 3], a[i], a[i + 1]) * side(b[k], b[k + 1], b[k + 2], b[k + 3], a[i + 2], a[i + 3]) < 0) return true;
  }
  return false;
}
/** Whether a point of `a` comes closer than `r` to the line `b`. */
function near(a: number[], b: number[], r: number): boolean {
  for (let i = 0; i < a.length; i += 2) {
    const x = a[i], y = a[i + 1];
    for (let k = 0; k < b.length; k += 2) {
      const e = Math.min(k + 2, b.length - 2), dx = b[e] - b[k], dy = b[e + 1] - b[k + 1], d2 = dx * dx + dy * dy;
      const u = d2 ? Math.max(0, Math.min(1, ((x - b[k]) * dx + (y - b[k + 1]) * dy) / d2)) : 0;
      if (Math.hypot(x - b[k] - u * dx, y - b[k + 1] - u * dy) <= r) return true;
    }
  }
  return false;
}

/** Two strokes of one letter: they touch, or one is the dot over the other. */
function together(a: StrokeItem, b: StrokeItem): boolean {
  const p = boxOf(a), q = boxOf(b), r = (a.size + b.size) / 2 + 0.04 * Math.max(wide(p), wide(q));
  if (p[0] <= q[2] + r && q[0] <= p[2] + r && p[1] <= q[3] + r && q[1] <= p[3] + r) { const x = some(a), y = some(b); if (near(x, y, r) || near(y, x, r) || cross(x, y)) return true; }
  const [dot, line] = wide(p) < wide(q) ? [p, q] : [q, p], h = wide(line), mid = (dot[0] + dot[2]) / 2;
  return wide(dot) <= 0.35 * h && dot[3] < line[1] && line[1] - dot[3] <= 0.6 * h && mid >= line[0] - 0.25 * h && mid <= line[2] + 0.25 * h;
}

/** Which letter each stroke of a writing belongs to: 0, 1, 2… in the order they were begun. Pure. */
export function lettersOf(strokes: readonly StrokeItem[]): number[] {
  const letters: number[][] = []; // the strokes of each
  strokes.forEach((s, i) => {
    // It may join the last ones (the bar of an H joins two), never one that was left behind.
    let first = letters.length;
    while (first > 0 && letters[first - 1].some((k) => together(strokes[k], s))) first--;
    if (first === letters.length && first > 1 && letters[first - 2].some((k) => together(strokes[k], s))) first -= 2;
    letters.splice(first, letters.length - first, [...letters.slice(first).flat(), i]);
  });
  const out: number[] = [];
  letters.forEach((l, n) => l.forEach((k) => { out[k] = n; }));
  return out;
}
