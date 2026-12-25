import { BRIGHT, MATERIALS, PASTEL, bitsOf, spacing } from '../model/materials';
import { roughenLoop, simplifyPolyline } from '../model/mixed-media';
import { mulberry32 } from '../model/rng';
import { RETHROW, cellHash, scatterAlong, scatterInside, strung, type Bit, type Lay } from '../model/scatter';
import type { Bits, MaterialBrush, StrokeItem } from '../model/types';
import { layered, pointsBounds, pressurePath, sketch, strokePath, type Bounds, type Ctx } from './brushes';
import { live } from './mixed';
import { SHAPES, piece, type PieceKind, type RGB, type Sprite } from './pieces';
import { layPaint, sizeOn, type Paint } from './relief';

// The craft materials (model/materials.ts): wet paint, scattered pieces, and things laid along the stroke.

const TAU = Math.PI * 2;
const rgbs = new Map<string, RGB>();
/** '#rrggbb' as three numbers 0..1. */
function rgb(hex: string): RGB {
  let c = rgbs.get(hex);
  if (!c) {
    const v = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0;
    rgbs.set(hex, c = [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]);
  }
  return c;
}
const css = (c: RGB): string => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
const shaded = (c: RGB, k: number): RGB => (k > 0 ? [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k] : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k)]);

/** The colors a material is made in, with its settings. */
function palette(it: StrokeItem, b: Bits): RGB[] {
  const m = MATERIALS[it.brush as MaterialBrush], own = m.owns?.[b.style ?? ''] ?? m.own;
  const around = (hex: string): RGB[] => { const c = rgb(hex); return [c, shaded(c, 0.16), shaded(c, -0.12)]; };
  switch (b.colors) {
    case 'bright': return BRIGHT.map(rgb);
    case 'pastel': return PASTEL.map(rgb);
    case 'two': return [...around(it.color), ...around(it.color2 ?? '#ffffff')];
    case 'own': if (own) return own.map(rgb);
  }
  return around(it.color);
}

/** How wide a brush of size S shows on a small picture, px; at the drawing's own size, endless. */
const sketched = (ctx: Ctx, S: number): number => { if (!sketch.on) return Infinity; const t = ctx.getTransform(); return S * Math.hypot(t.a, t.b); };

// ---- loose pieces ----

/** Which of its shapes each style is made of (a shape named twice comes up twice as often). */
const STYLES: Partial<Record<MaterialBrush, Record<string, number[]>>> = {
  sequins: { mix: [0, 0, 0, 1, 1, 2], cups: [0], flat: [1], flowers: [2] },
  gems: { mix: [0, 0, 0, 1, 2, 3, 4], round: [0], drops: [1, 4], hearts: [2], squares: [3] },
  sprinkles: { mix: [0, 0, 0, 2, 2, 1], rods: [0, 0, 2], balls: [1] },
  confetti: { mix: [0, 0, 1, 1, 2, 3], dots: [0], squares: [1], strips: [2], stars: [3] },
  stars: { stars: [0, 0, 2], hearts: [1], mix: [0, 1, 2] },
  candy: { mix: [0, 1, 2, 3, 4, 5], bears: [0], mints: [1], drops: [2], beans: [3], pops: [4], wrapped: [5] },
  flowers: { mix: [0, 0, 1, 2, 3], daisies: [0], blossoms: [1, 2], leaves: [3] },
};

const pick = <T>(list: readonly T[], v: number): T => list[Math.min(list.length - 1, Math.floor(v * list.length))];

/** How many different ones there are of a piece; each is also turned a little, so it doesn't show. */
const BAG = 48;

/** Puts pieces down in order. `r`: a piece's radius in drawing px. */
function lay(ctx: Ctx, bits: readonly Bit[], kind: PieceKind, r: number, colors: readonly RGB[], shapes: readonly number[]): void {
  const t = ctx.getTransform(), k = Math.hypot(t.a, t.b) || 1, spin = Math.atan2(t.b, t.a);
  const [x0, y0, x1, y1] = live.area ?? [0, 0, ctx.canvas.width, ctx.canvas.height], bag: Sprite[] = [];
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const b of bits) {
    const x = t.a * b.x + t.c * b.y + t.e, y = t.b * b.x + t.d * b.y + t.f, px = r * k * b.r;
    if (x < x0 - px * 2 || y < y0 - px * 2 || x > x1 + px * 2 || y > y1 + px * 2) continue;
    const i = Math.min(BAG - 1, Math.floor(b.kind * BAG));
    const s = bag[i] ??= piece(kind, shapes[i % shapes.length], colors[Math.floor(((i * 0.618034) % 1) * colors.length)], i % 7, r * k, ((i * 0.754878) % 1) * TAU + spin);
    const half = (s.half * px) / s.px, a = (b.tone - 0.5) * 0.7, c = Math.cos(a), n = Math.sin(a);
    ctx.setTransform(c, n, -n, c, x, y);
    ctx.drawImage(s.canvas, -half, -half, half * 2, half * 2);
  }
  ctx.restore();
}

function drawLoose(ctx: Ctx, it: StrokeItem, kind: PieceKind): void {
  const b = bitsOf(it), m = MATERIALS[it.brush as MaterialBrush], r = it.size * (m.r ?? 0.25), cell = spacing(r, b.amount);
  const bits = it.closed ? scatterInside(it.points, cell, it.seed, it.lay) : scatterAlong(it.points, Math.max(1, it.size / 2 - r * 0.5), cell, it.seed, it.lay, it.w, nearBox(ctx, r * 3));
  const shapes = STYLES[it.brush as MaterialBrush]?.[b.style ?? 'mix'] ?? Array.from({ length: SHAPES[kind] }, (_, i) => i);
  lay(ctx, bits, kind, r, palette(it, b), shapes);
}

// ---- along the stroke ----

/** A stroke as evenly spaced points with the way across at each: nx, ny point to its left, d is how far along. */
interface Trail { x: number[]; y: number[]; nx: number[]; ny: number[]; /** The stroke's point each comes after. */ from: number[]; step: number; n: number }

function trail(pts: readonly number[], step: number, smooth: number): Trail {
  const x: number[] = [], y: number[] = [], from: number[] = [];
  let left = 0;
  if (pts.length >= 2) { x.push(pts[0]); y.push(pts[1]); from.push(0); left = step; }
  for (let i = 2; i + 1 < pts.length && x.length < 9000; i += 2) {
    const dx = pts[i] - pts[i - 2], dy = pts[i + 1] - pts[i - 1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    let d = left;
    for (; d <= len; d += step) { x.push(pts[i - 2] + (dx * d) / len); y.push(pts[i - 1] + (dy * d) / len); from.push(i / 2 - 1); }
    left = d - len;
  }
  const n = x.length, nx: number[] = new Array(n), ny: number[] = new Array(n), w = Math.max(1, Math.round(smooth / step));
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w), b = Math.min(n - 1, i + w), dx = x[b] - x[a], dy = y[b] - y[a], len = Math.hypot(dx, dy) || 1;
    nx[i] = dy / len; ny[i] = -dx / len;
  }
  return { x, y, nx, ny, from, step, n };
}

/** Smooth noise along a line, 0..1. */
function drift(v: number, seed: number, salt: number): number {
  const i = Math.floor(v), f = v - i, u = f * f * (3 - 2 * f);
  const a = cellHash(i, 0, seed, salt), b = cellHash(i + 1, 0, seed, salt);
  return a + (b - a) * u;
}

/** How many of a trail's steps a bristle takes to go over to its next height and color. */
const every = (o: Bristles, t: Trail): number => Math.max(1, Math.round((o.size * 0.24) / t.step));

/** How a brush full of bristles leaves its paint. */
interface Bristles {
  n: number; size: number; seed: number; start: number; end: number; rough: number; edge: number;
  /** How thin the paint gets where there is least of it, 0..1; `film`: in the middle of the track, and not where it runs out. */
  thin: number; film?: boolean;
}

/** While a stroke is being drawn: the part being drawn again, in drawing px and `more` wider. Null: all of it. */
function nearBox(ctx: Ctx, more: number): Bounds | null {
  if (!live.area) return null;
  const t = ctx.getTransform().inverse(), [x0, y0, x1, y1] = live.area, xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { xs.push(t.a * x + t.c * y + t.e); ys.push(t.b * x + t.d * y + t.f); }
  return [Math.min(...xs) - more, Math.min(...ys) - more, Math.max(...xs) + more, Math.max(...ys) + more];
}

/** The stretches of a trail that show on g's sheet: from and to, with `r` drawing px to spare. */
function stretches(g: Ctx, t: Trail, r: number): [number, number][] {
  const seen = shows(g), out: [number, number][] = [];
  let from = -1;
  for (let i = 0; i <= t.n; i++) {
    const on = i < t.n && seen(t.x[i], t.y[i], r);
    if (on && from < 0) from = i;
    if (!on && from >= 0) { out.push([Math.max(0, from - 1), Math.min(t.n - 1, i)]); from = -1; }
  }
  return out;
}

/** Whether something within r drawing px of a point shows on g's sheet, or in `area` of it. */
function shows(g: Ctx, area: Bounds | null = null): (x: number, y: number, r: number) => boolean {
  const t = g.getTransform(), k = Math.hypot(t.a, t.b) || 1, [x0, y0, x1, y1] = area ?? [0, 0, ...sizeOn(g)];
  return (x, y, r) => { const X = t.a * x + t.c * y + t.e, Y = t.b * x + t.d * y + t.f, R = r * k; return X > x0 - R && Y > y0 - R && X < x1 + R && Y < y1 + R; };
}

/** Draws a stroke bristle by bristle: in white where there is paint, or its surface (see Paint.surface). */
function bristles(g: Ctx, t: Trail, o: Bristles, surface: boolean): void {
  const rnd = mulberry32(o.seed), order = Array.from({ length: o.n }, (_, i) => i).sort((a, b) => cellHash(a, 1, o.seed, 3) - cellHash(b, 1, o.seed, 3));
  const all = order.map(() => [rnd(), rnd(), rnd(), rnd(), rnd()]);
  const width = (o.size / o.n) * 1.9, parts = stretches(g, t, o.size * 1.1);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const hop = every(o, t);
  order.forEach((i, z) => {
    const [r0, r1, r2, r3, r4] = all[z], u = (i + 0.5) / o.n - 0.5, off = (u * 0.94 + (r0 - 0.5) / o.n) * (o.size - width);
    const from = Math.min(t.n - 1, Math.round((r1 * o.start * o.size) / t.step)), to = Math.max(from, t.n - 1 - Math.round((r2 * r2 * o.end * o.size) / t.step));
    const w = width * (0.75 + r3 * 0.6);
    const line = (a: number, b: number) => {
      g.beginPath();
      g.moveTo(t.x[a] + t.nx[a] * off, t.y[a] + t.ny[a] * off);
      if (a === b) g.lineTo(t.x[a] + t.nx[a] * off + 0.01, t.y[a] + t.ny[a] * off);
      for (let j = a + 1; j <= b; j++) g.lineTo(t.x[j] + t.nx[j] * off, t.y[j] + t.ny[j] * off);
      g.stroke();
    };
    if (!surface) {
      g.lineWidth = w;
      for (const [a, b] of parts) if (b >= from && a <= to) line(Math.max(a, from), Math.min(b, to));
      return;
    }
    g.lineWidth = w;
    const base = 128 + (r4 - 0.5) * 150 * o.rough + Math.max(0, Math.abs(u) - 0.36) * 2 * o.edge * 127, side = 1 - Math.min(1, Math.abs(u) * 2) ** 3;
    const at = (j: number): string => {
      const d = (j * t.step) / o.size, left = Math.max(0, 1 - ((to - j) * t.step) / (o.size * 1.4));
      const h = base + (drift(d * 1.7 + i * 7, o.seed, 5) - 0.5) * 80 * o.rough;
      const mix = Math.min(1, Math.max(0, (drift(u * 5 + 40 + drift(d * 0.9, o.seed, 8) * 2.4, o.seed, 6) - 0.36) * 3.6));
      // a finger leaves a film in the middle of its track; a brush runs dry, some of its bristles sooner
      const thin = o.film ? (0.3 + 0.9 * drift(d * 0.8, o.seed, 7) + 0.4 * left) * side * (0.8 + 0.4 * r0) : left ** 2 * (0.35 + 1.1 * r1) + Math.max(0, drift(d * 0.7 + i * 5, o.seed, 7) - 0.74) * 1.5;
      return `rgb(${Math.round(Math.min(255, Math.max(0, h)))},${Math.round(mix * 255)},${Math.round(255 * (1 - o.thin * Math.min(1, thin)))})`;
    };
    for (const [a, b] of parts) {
      let j = from + Math.max(0, Math.floor((a - from) / hop)) * hop, now = at(j);
      for (; j < Math.min(b + 1, Math.max(to, from + 1)); j += hop) {
        const end = Math.min(to, j + hop), next = at(end), x0 = t.x[j] + t.nx[j] * off, y0 = t.y[j] + t.ny[j] * off, x1 = t.x[end] + t.nx[end] * off, y1 = t.y[end] + t.ny[end] * off;
        if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 0.01) g.strokeStyle = now;
        else { const over = g.createLinearGradient(x0, y0, x1, y1); over.addColorStop(0, now); over.addColorStop(1, next); g.strokeStyle = over; }
        line(j, end);
        now = next;
      }
    }
  });
}

/** A loop painted in: strokes across it, side by side, a little wavy. */
function rows(loop: readonly number[], size: number, seed: number): number[][] {
  const [x0, y0, x1, y1] = boundsOf(loop), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.hypot(x1 - x0, y1 - y0) / 2 + size;
  const rnd = mulberry32(seed), a = (x1 - x0 >= y1 - y0 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.9, c = Math.cos(a), s = Math.sin(a), out: number[][] = [];
  for (let v = -R; v <= R && out.length < 160; v += size * 0.62) {
    const row: number[] = [], w = size * 0.16, f = rnd() * 9;
    for (let u = -R; u <= R; u += size * 0.5) { const q = v + Math.sin(u / (size * 2.2) + f) * w + (rnd() - 0.5) * w * 0.5; row.push(cx + u * c - q * s, cy + u * s + q * c); }
    if (out.length % 2) { const back: number[] = []; for (let i = row.length - 2; i >= 0; i -= 2) back.push(row[i], row[i + 1]); out.push(back); } else out.push(row);
  }
  return out;
}

function boundsOf(p: readonly number[]): Bounds {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]); }
  return [x0, y0, x1, y1];
}

const loopPath = (g: Ctx, loop: readonly number[]) => { g.beginPath(); g.moveTo(loop[0], loop[1]); for (let i = 2; i + 1 < loop.length; i += 2) g.lineTo(loop[i], loop[i + 1]); g.closePath(); };

/** A device box around drawing-px box b. */
function onDevice(ctx: Ctx, b: Bounds): Bounds {
  const t = ctx.getTransform(), xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) { xs.push(t.a * x + t.c * y + t.e); ys.push(t.b * x + t.d * y + t.f); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const reseed = (seed: number, l: Lay) => (l && l[0] > 0 ? (seed + Math.imul(l[0], 0x1f123bb5)) >>> 0 : seed);

/** The points of a wet stroke, moved a little each time it is laid; a tap becomes a short dab. */
function wetPoints(it: StrokeItem, dab: number): number[] {
  const [i, k] = it.lay ?? [0, 0];
  let p = it.points;
  if (!it.closed && (p.length < 4 || (p.length === 4 && Math.hypot(p[2] - p[0], p[3] - p[1]) < it.size * 0.15))) {
    const a = cellHash(0, 0, it.seed, 21) * Math.PI - 0.6, c = Math.cos(a) * dab * it.size, s = Math.sin(a) * dab * it.size;
    p = [p[0] - c, p[1] - s, p[0], p[1], p[0] + c, p[1] + s];
  }
  if (!i || !k) return p;
  const w = it.size * 0.07 * Math.min(1.5, k), out = new Array<number>(p.length);
  for (let j = 0; j + 1 < p.length; j += 2) {
    out[j] = p[j] + (drift(j * 0.045, reseed(it.seed, it.lay), 22) - 0.5) * 2 * w;
    out[j + 1] = p[j + 1] + (drift(j * 0.045, reseed(it.seed, it.lay), 23) - 0.5) * 2 * w;
  }
  return out;
}

function drawBrushed(ctx: Ctx, it: StrokeItem): void {
  const S = it.size, b = bitsOf(it), seed = reseed(it.seed, it.lay), thick = b.amount / 50, finger = it.brush === 'finger';
  const p = wetPoints(it, finger ? 0.16 : 0.42), two = b.colors === 'two' ? { color2: rgb(it.color2 ?? '#ffffff') } : {};
  const o: Bristles = finger
    ? { n: Math.max(5, Math.min(11, Math.round(S / 4))), size: S, seed, start: 0.12, end: 0.55, rough: 0.8, thin: 0.42, film: true, edge: 1.5 }
    : { n: Math.max(6, Math.min(26, Math.round(S / 3))), size: S, seed, start: 0.22, end: 0.85, rough: 1, thin: 1, edge: 0.7 };
  const wide = sketched(ctx, S);
  o.n = Math.max(3, Math.min(o.n, Math.round(wide * 1.5)));
  const step = Math.max(1.5, S * 0.06, (S * 0.6) / wide), look: Omit<Paint, 'shape' | 'surface'> = {
    color: rgb(it.color), ...two, round: finger ? [S * 0.1 * thick, S * 0.04] : [S * 0.08 * thick, S * 0.03], ridge: S * (finger ? 0.034 : 0.05) * thick, smooth: S * (finger ? 0.024 : 0.016),
    flat: finger ? 1.1 : 1.35, gloss: 0.32, sharp: 18, ...(finger ? {} : { dry: true }), shadow: S * 0.03 * thick,
  };
  if (it.closed) {
    const loop = roughenLoop(p, Math.max(1, S * 0.05), it.seed), lines = rows(p, S * 0.9, seed).map((r) => trail(r, step, S * 0.4));
    layPaint(ctx, onDevice(ctx, boundsOf(loop)), it.opacity, {
      ...look,
      shape: (g) => { loopPath(g, loop); g.fill(); },
      surface: (g) => { g.save(); loopPath(g, loop); g.clip(); lines.forEach((t, i) => bristles(g, t, { ...o, size: S * 0.9, seed: seed + i * 31, start: 0, end: 0 }, true)); g.restore(); },
    }, live.area);
    return;
  }
  const t = trail(p, step, S * 0.4), print = finger && it.points.length < 4;
  layPaint(ctx, onDevice(ctx, pad(boundsOf(p), S * 0.62)), it.opacity, {
    ...look,
    shape: (g) => (print ? fingerprint(g, p, S, false) : bristles(g, t, o, false)),
    surface: (g) => (print ? fingerprint(g, p, S, true) : bristles(g, t, o, true)),
  }, live.area);
}

const pad = (b: Bounds, n: number): Bounds => [b[0] - n, b[1] - n, b[2] + n, b[3] + n];

/** A fingertip pressed down once: an oval with its loops of ridges. */
function fingerprint(g: Ctx, p: readonly number[], S: number, surface: boolean): void {
  const cx = p[2], cy = p[3], a = Math.atan2(p[5] - p[1], p[4] - p[0]);
  g.save();
  g.translate(cx, cy);
  g.rotate(a);
  g.beginPath();
  g.ellipse(0, 0, S * 0.62, S * 0.45, 0, 0, TAU);
  if (!surface) { g.fill(); g.restore(); return; }
  g.clip();
  g.lineWidth = S * 0.03;
  for (let i = 0; i < 12; i++) {
    const r = S * (0.03 + i * 0.062);
    g.strokeStyle = i % 2 ? 'rgb(70,0,150)' : 'rgb(190,0,255)';
    g.beginPath();
    g.ellipse(-S * 0.1 + r * 0.2, 0, r * 1.25, r * 0.86, 0, 0, TAU);
    g.stroke();
  }
  g.restore();
}

/** Puffy paint and glitter glue: a rounded bead of it, swelling a little here and there. */
function drawBead(ctx: Ctx, it: StrokeItem): void {
  const S = it.size, b = bitsOf(it), seed = reseed(it.seed, it.lay), glue = it.brush === 'glue', p = wetPoints(it, 0.02);
  const main = b.colors === 'own' ? palette(it, b)[0] : rgb(it.color), thick = glue ? 1 : 0.4 + b.amount / 80;
  const t = it.closed ? null : trail(p, Math.max(1, S * 0.07, (S * 0.6) / sketched(ctx, S)), S * 0.3), pts: number[] = [], w: number[] = [];
  if (t) for (let i = 0; i < t.n; i++) {
    pts.push(t.x[i], t.y[i]);
    const ends = Math.max(0, 1 - Math.min(i, t.n - 1 - i) * t.step / S) * 0.2; // a blob where it starts and stops
    w.push(Math.min(1, (0.74 + 0.16 * (drift((i * t.step) / (S * 1.4), seed, 31) - 0.5) + ends)) * (it.w?.length ? 0.45 + 0.55 * (it.w[t.from[i]] ?? it.w[it.w.length - 1]) : 1));
  }
  const loop = it.closed ? p : null;
  const shape = (g: Ctx) => { if (!t) { loopPath(g, loop!); g.fill(); } else for (const [a, b] of stretches(g, t, S)) pressurePath(g, pts.slice(a * 2, b * 2 + 2), S * 1.12, { w: w.slice(a, b + 1) }); };
  const box = pad(boundsOf(p), S * 0.62), two = b.colors === 'two' ? rgb(it.color2 ?? '#ffffff') : null;
  layPaint(ctx, onDevice(ctx, box), it.opacity, {
    shape, color: main, ...(two ? { color2: two } : {}),
    // the second color runs through it in ribbons
    ...(two && t && !glue ? { surface: (g: Ctx) => { g.strokeStyle = 'rgb(128,255,255)'; const q: number[] = []; for (let i = 0; i < t.n; i++) { const o = Math.sin((i * t.step) / (S * 0.8)) * S * 0.24; q.push(t.x[i] + t.nx[i] * o, t.y[i] + t.ny[i] * o); } strokePath(g, q, S * 0.34, true); } } : {}),
    round: glue ? [S * 0.3] : [S * 0.36 * thick], flat: glue ? 1 : 1.3, gloss: glue ? 1 : 0.4, sharp: glue ? 40 : 16, shade: glue ? 0.4 : 0.7, shadow: S * (glue ? 0.07 : 0.09 * thick), solid: glue ? 0.5 : 1,
    ...(glue ? { flecks: { tile: glitter(two ? [main, two] : [main], b.colors === 'own' && b.style === 'rainbow', b.amount), size: GLITTER_PX * Math.max(0.45, Math.min(1.6, S * 0.018)) } } : {}),
  }, live.area);
  if (!glue) return;
  // a few flakes that catch the light
  layered(ctx, box, it.opacity, (g) => {
    const seen = shows(g, live.area), gap = S * 0.42, glints = loop ? scatterInside(loop, gap, it.seed + 3, it.lay) : scatterAlong(p, S * 0.36, gap, it.seed + 3, it.lay, undefined, nearBox(ctx, S * 0.2));
    g.fillStyle = '#fff';
    for (const q of glints) {
      if (q.kind > 0.35 + b.amount / 200 || !seen(q.x, q.y, S * 0.1)) continue;
      const f = Math.min(9, S * 0.075) * (0.6 + q.tone * 0.7);
      g.beginPath();
      g.moveTo(q.x - f, q.y); g.quadraticCurveTo(q.x, q.y, q.x, q.y - f); g.quadraticCurveTo(q.x, q.y, q.x + f, q.y); g.quadraticCurveTo(q.x, q.y, q.x, q.y + f); g.quadraticCurveTo(q.x, q.y, q.x - f, q.y);
      g.fill();
    }
  });
}

const GLITTER_PX = 256;
const glitters = new Map<string, OffscreenCanvas>();
/** Glitter that repeats: flakes in shades of `colors` (rainbow: every color), each lying its own way, so some flash and some are dark. */
function glitter(colors: readonly RGB[], rainbow: boolean, amount: number): OffscreenCanvas {
  const many = Math.max(1, Math.round(amount / 12)), key = `${rainbow}|${many}|${colors.map(css).join()}`, hit = glitters.get(key);
  if (hit) return hit;
  const N = GLITTER_PX, c = new OffscreenCanvas(N, N), g = c.getContext('2d')!, rnd = mulberry32(77);
  for (let i = many * 1500; i > 0; i--) {
    const x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI, w = 1.1 + rnd() * 1.5, h = w * (0.4 + rnd() * 0.6), v = rnd(), at = Math.cos(a), to = Math.sin(a), odd = rnd();
    g.fillStyle = v > 0.93 ? '#fff' : rainbow || odd < 0.1 ? `hsl(${Math.floor(rnd() * 360)} ${rainbow ? 80 : 62}% ${50 + v * 38}%)` : css(shaded(colors[Math.floor(rnd() * colors.length)], v < 0.3 ? v * 1.4 - 0.44 : (v - 0.3) * 1.2));
    for (const dx of x < 3 ? [0, N] : x > N - 3 ? [0, -N] : [0]) for (const dy of y < 3 ? [0, N] : y > N - 3 ? [0, -N] : [0]) {
      g.beginPath();
      g.moveTo(x + dx + at * w, y + dy + to * w); g.lineTo(x + dx - to * h, y + dy + at * h); g.lineTo(x + dx - at * w, y + dy - to * w); g.lineTo(x + dx + to * h, y + dy - at * h);
      g.fill();
    }
  }
  if (glitters.size > 11) glitters.delete(glitters.keys().next().value!);
  glitters.set(key, c);
  return c;
}

// ---- splatter ----

interface Splat { x: number; y: number; r: number; seed: number }
/** One splash: a wobbly pool, drops thrown off it, and some with tails pointing back. */
/** `fine`: with the drops it throws far off; without them the pool is that much bigger. */
function splash(g: Ctx, at: Splat, fine = true): void {
  const s = fine ? at : { ...at, r: at.r * 1.07 }, rnd = mulberry32(s.seed), n = 26, wob: number[] = [];
  for (let i = 0; i < 9; i++) wob.push(rnd());
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU, r = s.r * (0.78 + 0.16 * Math.sin(a * 2 + wob[0] * 9) + 0.12 * Math.sin(a * 3 + wob[1] * 9) + 0.1 * Math.sin(a * 5 + wob[2] * 9) + 0.05 * Math.sin(a * 9 + wob[3] * 9));
    if (i) g.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r); else g.moveTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
  }
  g.fill();
  const arms = 5 + Math.floor(rnd() * 6), lean = rnd() * TAU; // it lands from one side, so more flies off the other
  for (let i = 0; i < arms; i++) {
    const a = rnd() < 0.6 ? lean + (rnd() - 0.5) * 2 : rnd() * TAU, far = s.r * (1.05 + rnd() * 1.1), r = s.r * (0.06 + rnd() * 0.13), c = Math.cos(a), q = Math.sin(a);
    if (rnd() < 0.55) { // joined on by a neck of paint
      const nw = r * (0.35 + rnd() * 0.4), wide = s.r * (0.16 + rnd() * 0.12);
      g.beginPath();
      g.moveTo(s.x + c * s.r * 0.6 - q * wide, s.y + q * s.r * 0.6 + c * wide);
      g.quadraticCurveTo(s.x + c * s.r * 1 - q * nw, s.y + q * s.r * 1 + c * nw, s.x + c * far - q * nw, s.y + q * far + c * nw);
      g.lineTo(s.x + c * far + q * nw, s.y + q * far - c * nw);
      g.quadraticCurveTo(s.x + c * s.r * 1 + q * nw, s.y + q * s.r * 1 - c * nw, s.x + c * s.r * 0.6 + q * wide, s.y + q * s.r * 0.6 - c * wide);
      g.fill();
    }
    g.beginPath();
    g.ellipse(s.x + c * far, s.y + q * far, r * (1.1 + rnd() * 0.5), r, a, 0, TAU);
    g.fill();
  }
  if (!fine) return;
  const many = 8 + Math.floor(rnd() * 12);
  for (let i = 0; i < many; i++) {
    const a = rnd() < 0.5 ? lean + (rnd() - 0.5) * 1.6 : rnd() * TAU, far = s.r * (1.3 + rnd() * rnd() * 2.2), r = Math.max(0.5, s.r * (0.015 + rnd() * rnd() * 0.09));
    g.beginPath();
    g.ellipse(s.x + Math.cos(a) * far, s.y + Math.sin(a) * far, r * (1 + rnd()), r, a, 0, TAU);
    g.fill();
  }
}

function drawSplatter(ctx: Ctx, it: StrokeItem): void {
  const S = it.size, b = bitsOf(it), colors = palette(it, b), l = it.lay, thrown = l && l[0] > 0 && l[1] >= RETHROW ? reseed(it.seed, l) : it.seed;
  // Big ones every so often, and a fine spray of specks.
  const gap = S * (1.9 - b.amount * 0.013), pools = it.closed ? scatterInside(it.points, gap * 0.8, thrown, l) : strung(it.points, gap, thrown, l);
  const wide = sketched(ctx, S), fine = wide > 8; // (its specks and the drops thrown far are too small to see otherwise)
  const specks = !fine ? [] : it.closed ? scatterInside(it.points, gap * 0.22, thrown + 5, l) : scatterAlong(it.points, S * 0.85, gap * 0.24, thrown + 5, l, undefined, nearBox(ctx, S * 0.5));
  const splats: (Splat & { tone: number })[] = pools.map((q, i) => ({
    x: q.x + (it.closed || i === 0 ? 0 : (q.kind - 0.5) * S * 0.9), y: q.y + (it.closed || i === 0 ? 0 : (q.tone - 0.5) * S * 0.9),
    r: S * (i === 0 && !it.closed ? 0.36 : 0.1 + 0.34 * q.kind * q.tone + 0.08 * q.tone), seed: (thrown + i * 7919) >>> 0, tone: q.tone,
  }));
  const mark = (g: Ctx, only: number) => {
    const seen = shows(g);
    splats.forEach((s) => { if (seen(s.x, s.y, s.r * 4) && (only < 0 || pick(colors, (s.tone * 7.3) % 1) === colors[only])) splash(g, s, fine); });
    for (const q of specks) {
      if (!seen(q.x, q.y, S * 0.05)) continue;
      if (only >= 0 && pick(colors, (q.kind * 5.7) % 1) !== colors[only]) continue;
      const r = S * (0.006 + 0.034 * q.tone ** 4);
      g.beginPath();
      g.ellipse(q.x, q.y, r * 1.25, r, q.turn, 0, TAU);
      g.fill();
    }
  };
  const box = pad(boundsOf(it.points), S * (it.closed ? 0.9 : 1.6));
  const paint = { round: [S * 0.13, S * 0.045, S * 0.014], flat: 1.3, gloss: 0.4, sharp: 20, shadow: S * 0.03 };
  if (b.colors === 'mine') { layPaint(ctx, onDevice(ctx, box), it.opacity, { ...paint, color: colors[0], shape: (g) => mark(g, -1) }, live.area); return; }
  // each color was thrown after the one before
  const list = b.colors === 'two' ? [0, 3] : colors.map((_, i) => i);
  const share = b.colors === 'two' ? (i: number) => (g: Ctx) => { splats.forEach((s, j) => { if ((s.seed >>> 3) % 2 === (i ? 1 : 0) || j === (i ? 1 : 0)) splash(g, s, fine); }); for (const q of specks) if ((q.kind > 0.5) === !!i) { g.beginPath(); g.arc(q.x, q.y, S * (0.006 + 0.034 * q.tone ** 4), 0, TAU); g.fill(); } } : (i: number) => (g: Ctx) => mark(g, i);
  list.forEach((c, i) => layPaint(ctx, onDevice(ctx, box), it.opacity, { ...paint, color: colors[c], shape: share(i) }, live.area));
}

// ---- yarn and tape ----

/** Two strands twisted round each other, with fluff. */
function drawYarn(ctx: Ctx, it: StrokeItem): void {
  const S = it.size, b = bitsOf(it), seed = reseed(it.seed, it.lay), p0 = wetPoints(it, 0.5), p = it.closed ? [...p0, p0[0], p0[1]] : p0;
  const t = trail(p, S * 0.3, S * 0.5), two = b.colors === 'two' ? { color2: rgb(it.color2 ?? '#ffffff') } : {};
  const wide = sketched(ctx, S), fine = wide > 8, rounds = [[1, 84], [0.8, 128], [0.52, 166], [0.26, 190]] as const;
  const strands = (g: Ctx, surface: boolean) => {
    if (wide < 4) { // too small for the twist to show: a plain cord
      for (const [k, h] of surface ? rounds : [[1, 255]] as const) { g.strokeStyle = surface ? `rgb(${h},${two.color2 ? 128 : 0},255)` : '#fff'; strokePath(g, p, S * 0.7 * k, true); }
      return;
    }
    const seen = shows(g);
    for (let i = 0; i < t.n; i++) {
      if (!seen(t.x[i], t.y[i], S)) continue;
      const a = Math.atan2(t.nx[i], -t.ny[i]) + 0.72, L = S * 0.5, w = S * 0.23;
      g.save();
      g.translate(t.x[i], t.y[i]);
      g.rotate(a);
      if (!surface) { g.beginPath(); g.ellipse(0, 0, L, w, 0, 0, TAU); g.fill(); g.restore(); continue; }
      const mix = i % 2 ? 255 : 0;
      for (const [k, h] of rounds) { g.fillStyle = `rgb(${h},${mix},255)`; g.beginPath(); g.ellipse(0, 0, L * (0.7 + 0.3 * k), w * k, 0, 0, TAU); g.fill(); }
      if (!fine) { g.restore(); continue; }
      const rnd = mulberry32((seed + i * 97) >>> 0); // the fibres it is spun from
      g.lineWidth = Math.max(0.4, S * 0.018);
      for (let q = 0; q < 5; q++) { const y = (rnd() - 0.5) * w * 1.5; g.strokeStyle = rnd() < 0.5 ? `rgba(70,${mix},255,.45)` : `rgba(220,${mix},255,.45)`; g.beginPath(); g.moveTo(-L * 0.8, y); g.quadraticCurveTo(0, y + (rnd() - 0.5) * w * 0.6, L * 0.8, y + (rnd() - 0.5) * w * 0.5); g.stroke(); }
      g.restore();
    }
  };
  layPaint(ctx, onDevice(ctx, pad(boundsOf(p), S * 0.8)), it.opacity, {
    shape: (g) => strands(g, false), surface: (g) => strands(g, true), color: rgb(it.color), ...two, round: [S * 0.2], ridge: S * 0.12, smooth: S * 0.012, flat: 1.2, deep: 0.5, gloss: 0.06, sharp: 6, shade: 0.75, shadow: S * 0.12,
  }, live.area);
  if (!fine) return;
  // loose hairs
  ctx.save();
  ctx.globalAlpha = 0.45 * it.opacity;
  ctx.lineWidth = Math.max(0.3, S * 0.011);
  ctx.lineCap = 'round';
  const rnd = mulberry32(seed ^ 0x5bd1);
  for (let i = 0; i < t.n; i++) for (let q = 0; q < 2; q++) {
    const side = rnd() < 0.5 ? -1 : 1, len = S * (0.08 + rnd() * 0.17), o = S * 0.42 * side, x = t.x[i] + t.nx[i] * o, y = t.y[i] + t.ny[i] * o, a = rnd() * TAU;
    ctx.strokeStyle = b.colors === 'two' && i % 2 ? it.color2 ?? '#ffffff' : it.color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + t.nx[i] * side * len, y + t.ny[i] * side * len, x + t.nx[i] * side * len * 0.8 + Math.cos(a) * len * 0.8, y + t.ny[i] * side * len * 0.8 + Math.sin(a) * len * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}

const PRINT_PX = 96;
const prints = new Map<string, OffscreenCanvas>();
/** A square of printed paper that repeats: `style` in `ink` on `base`. */
function print(style: string, base: string, ink: string): OffscreenCanvas {
  const key = `${style}|${base}|${ink}`;
  const hit = prints.get(key);
  if (hit) return hit;
  const N = PRINT_PX, c = new OffscreenCanvas(N, N), g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, N, N);
  g.fillStyle = g.strokeStyle = ink;
  const heart = (x: number, y: number, s: number) => { g.beginPath(); g.moveTo(x, y + s); g.bezierCurveTo(x - s * 1.7, y - s * 0.2, x - s * 0.8, y - s * 1.3, x, y - s * 0.4); g.bezierCurveTo(x + s * 0.8, y - s * 1.3, x + s * 1.7, y - s * 0.2, x, y + s); g.fill(); };
  switch (style) {
    case 'stripes': for (let i = -N; i < N * 2; i += N / 4) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + N / 8, 0); g.lineTo(i + N / 8 - N, N); g.lineTo(i - N, N); g.fill(); } break;
    case 'gingham': g.globalAlpha = 0.5; for (let i = 0; i < N; i += N / 2) { g.fillRect(i, 0, N / 4, N); g.fillRect(0, i, N, N / 4); } break;
    case 'grid': g.lineWidth = 2.4; for (let i = N / 8; i < N; i += N / 4) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, N); g.moveTo(0, i); g.lineTo(N, i); g.stroke(); } break;
    case 'hearts': heart(N / 4, N / 4, N / 11); heart((N * 3) / 4, (N * 3) / 4, N / 11); break;
    case 'plain': break;
    default: for (const [x, y] of [[1, 1], [3, 3], [1, 3], [3, 1]]) { g.beginPath(); g.arc((x * N) / 4 - ((y === 3) ? N / 4 : 0) + (y === 3 ? N / 4 : 0), (y * N) / 4, N / 9, 0, TAU); g.fill(); }
  }
  g.globalAlpha = 1;
  if (prints.size > 24) prints.delete(prints.keys().next().value!);
  prints.set(key, c);
  return c;
}

/** Patterned paper tape: a strip for each straight run, its ends torn; or a loop cut from the same paper. */
function drawWashi(ctx: Ctx, it: StrokeItem): void {
  const S = it.size, b = bitsOf(it), l = it.lay, rnd = mulberry32(reseed(it.seed, l) ^ 0x33);
  const own = MATERIALS.washi.own!, base = b.colors === 'own' ? own[(it.seed >>> 4) % own.length] : it.color, ink = b.colors === 'two' ? it.color2 ?? '#ffffff' : '#ffffff';
  const tile = print(b.style ?? 'dots', base, ink), scale = Math.max(8, Math.min(60, S * 0.62)) / PRINT_PX;
  const paper = (g: Ctx, at: DOMMatrix, path: () => void) => {
    const pat = g.createPattern(tile, 'repeat')!;
    pat.setTransform(at.scale(scale));
    g.save();
    const t = g.getTransform(), k = Math.hypot(t.a, t.b) || 1, dx = S * 0.02 * k, dy = S * 0.035 * k; // canvas shadows ignore the transform: device px
    if (live.on) { // while it is drawn, every strip is drawn again on every frame: a few plain shadows, as a blurred one for each is too much
      g.fillStyle = 'rgba(43,26,42,.065)';
      for (const m of [0.7, 1.4, 2.1]) { g.setTransform(t.a, t.b, t.c, t.d, t.e + dx * m, t.f + dy * m); path(); g.fill(); }
      g.setTransform(t);
    } else { g.shadowColor = 'rgba(43,26,42,.23)'; g.shadowBlur = S * 0.07 * k; g.shadowOffsetX = dx; g.shadowOffsetY = dy; }
    path();
    g.fillStyle = pat;
    g.fill();
    g.restore();
    g.save();
    path();
    g.clip();
    // thin paper: a sheen across it, faint fibres and a lighter edge
    g.globalAlpha = 0.16;
    g.strokeStyle = '#fff';
    g.lineWidth = S * 0.05;
    path();
    g.stroke();
    g.restore();
  };
  if (it.closed) {
    const loop = roughenLoop(wetPoints(it, 0), Math.max(0.5, S * 0.012), it.seed);
    layered(ctx, pad(boundsOf(loop), S * 0.2), it.opacity, (g) => paper(g, new DOMMatrix().rotate((rnd() - 0.5) * 24), () => loopPath(g, loop)));
    return;
  }
  const runs = simplifyPolyline(it.points, Math.max(6, S * 0.5));
  if (runs.length === 2) runs.push(runs[0] + S * 1.2, runs[1] - S * 0.12); // a tap leaves a short piece
  layered(ctx, pad(boundsOf(runs), S * 1.1), it.opacity * 0.93, (g) => {
    for (let i = 2; i + 1 < runs.length; i += 2) {
      const j = l && l[0] > 0 ? S * 0.05 * Math.min(1.5, l[1]) : 0;
      const ax = runs[i - 2] + (rnd() - 0.5) * 2 * j, ay = runs[i - 1] + (rnd() - 0.5) * 2 * j, bx = runs[i] + (rnd() - 0.5) * 2 * j, by = runs[i + 1] + (rnd() - 0.5) * 2 * j;
      const len = Math.hypot(bx - ax, by - ay) || 1, ang = Math.atan2(by - ay, bx - ax), over = S * 0.18, teeth = 9, r2 = mulberry32((it.seed + i * 131) >>> 0);
      const edge = (x: number, dir: number): [number, number][] => Array.from({ length: teeth + 1 }, (_, q) => [x + dir * (r2() * 0.09 + (q % 2) * 0.05) * S, (q / teeth - 0.5) * S]);
      const left = edge(-over, -1), right = edge(len + over, 1).reverse();
      g.save();
      g.translate(ax, ay);
      g.rotate(ang);
      paper(g, new DOMMatrix().translate(r2() * 40, -S / 2), () => { g.beginPath(); [...left, ...right].forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); });
      g.restore();
    }
  });
}

/** A wet line before its paint is worked out: a plain one in its color, about as wide. Null: pieces, there or not there. */
export function plainLine(it: StrokeItem): { color: string; width: number } | null {
  const S = it.size;
  switch (it.brush as MaterialBrush) {
    case 'acrylic': return { color: it.color, width: S * 0.92 };
    case 'finger': return { color: css(shaded(rgb(it.color), 0.27)), width: S * 0.92 }; // (the paper shows through it)
    case 'puffy': case 'glue': {
      const b = bitsOf(it), w = it.w?.[it.w.length - 1];
      return { color: b.colors === 'own' ? css(palette(it, b)[0]) : it.color, width: S * 0.86 * (w === undefined ? 1 : 0.45 + 0.55 * w) };
    }
    case 'yarn': return { color: it.color, width: S * 0.76 };
  }
  return null;
}

/** Draws a material stroke or lasso piece, through ctx's transform. */
export function drawMaterial(ctx: Ctx, it: StrokeItem): void {
  if (it.points.length < 2) return;
  switch (it.brush as MaterialBrush) {
    case 'acrylic': case 'finger': drawBrushed(ctx, it); return;
    case 'puffy': case 'glue': drawBead(ctx, it); return;
    case 'splatter': drawSplatter(ctx, it); return;
    case 'yarn': drawYarn(ctx, it); return;
    case 'washi': drawWashi(ctx, it); return;
  }
  const strewn = (g: Ctx) => {
    if (it.brush === 'pearls') {
      const r = it.size * 0.5, b = bitsOf(it);
      lay(g, strung(it.points, it.size * 1.01, it.seed, it.lay, !!it.closed).map((q) => ({ ...q, r: 0.96 + (q.r - 1) * 0.12 })), 'pearls', r, palette(it, b), [0]);
    } else drawLoose(g, it, it.brush as PieceKind);
  };
  if (it.opacity >= 1) { strewn(ctx); return; }
  layered(ctx, pointsBounds(it.points, it.size * 1.4), it.opacity, strewn);
}
