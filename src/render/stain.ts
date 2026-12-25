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

/**
 * The edge of a patch where water crept back into paint that was drying: about `r` wide, with round lobes and notches in
 * between. x, y pairs, once around. Pure.
 */
export function frill(x: number, y: number, r: number, rnd: () => number): number[] {
  const slow = [2, 3, 5].map((h) => [h, 0.07 * (0.4 + rnd()), rnd() * 6.28]);
  const lobes = [8 + Math.floor(rnd() * 5), 19 + Math.floor(rnd() * 10)].map((h, i) => [h, i ? 0.06 : 0.13, rnd() * 3.14]);
  const uneven = [1, 2, 3].map((h) => [h, 0.42 / h, rnd() * 6.28]); // some lobes are wide, some narrow
  const out: number[] = [], n = 240;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    let k = 1, u = t;
    for (const [h, much, at] of uneven) u += much * Math.sin(t * h + at);
    for (const [h, much, at] of slow) k += much * Math.sin(t * h + at);
    for (const [h, much, at] of lobes) k += much * (0.6 + 0.4 * Math.sin(u + at * 3)) * (Math.abs(Math.sin((u * h) / 2 + at)) - 0.64); // (0.64: their mean)
    out.push(x + Math.cos(t) * r * k, y + Math.sin(t) * r * k);
  }
  return out;
}
