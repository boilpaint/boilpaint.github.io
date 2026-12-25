/**
 * The outer and the inner side of a band around x, y, from one angle to another. All the way around it is a ring; a part of
 * one runs out to nothing at both ends. To be filled together, even-odd. Pure.
 */
export function ringBand(x: number, y: number, from: number, to: number, outer: (a: number) => number, inner: (a: number) => number): [number[], number[]] {
  const whole = to - from >= Math.PI * 2 - 1e-6, n = Math.max(24, Math.ceil((to - from) * 40)), out: number[] = [], into: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = from + (to - from) * t, o = outer(a), k = inner(a), mid = (o + k) / 2;
    const e = whole ? 1 : Math.min(1, t * 4, (1 - t) * 4), half = ((o - k) / 2) * e * e * (3 - 2 * e);
    out.push(x + Math.cos(a) * (mid + half), y + Math.sin(a) * (mid + half));
    into.push(x + Math.cos(a) * (mid - half), y + Math.sin(a) * (mid - half));
  }
  return [out, into];
}
