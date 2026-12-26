// Small pictures of loose things (sequins, gems, beads, buttons), worked out pixel by pixel: each kind says how far a
// point is from its edge, how high it stands and what color it is, and one light from the top left does the rest. A
// piece is lit where it lies, so turning it turns its pattern and not its highlights.

import { deeper, LX, LY, LZ } from './matte';

export type RGB = readonly [number, number, number];
export type PieceKind = 'sequins' | 'gems' | 'sprinkles' | 'confetti' | 'stars' | 'leaf' | 'candy' | 'eyes' | 'buttons' | 'pearls' | 'pompoms' | 'flowers';

/** One piece to draw: `v` is which of its kind's shapes, `c` its color, `s` a number that varies its details. */
interface Spec { v: number; c: RGB; s: number }
/** x, y in the piece's own frame, about -1..1 (y down). */
interface Piece {
  /** Distance to the edge, below 0 inside. */
  edge(x: number, y: number, p: Spec): number;
  /** How high it stands there. */
  high(x: number, y: number, p: Spec): number;
  /** Sets the color and how it shines (see `on`). */
  paint(x: number, y: number, d: number, p: Spec): void;
  /** How much its height counts. */
  bump: number;
  /** Room around it, in radii (shadow included). */
  room?: number;
  /** How dark its shadow is (0.4). */
  shade?: number;
}

/** What `paint` sets: color 0..1, opacity, gloss with its sharpness, how much of a mirror it is, light passing through it. */
const on = { r: 0, g: 0, b: 0, a: 1, gloss: 0, sharp: 30, metal: 0, glow: 0, nx: 0, ny: 0, set: false };
const color = (c: RGB, k = 1) => { on.r = c[0] * k; on.g = c[1] * k; on.b = c[2] * k; };
const mixTo = (r: number, g: number, b: number, t: number) => { on.r += (r - on.r) * t; on.g += (g - on.g) * t; on.b += (b - on.b) * t; };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const step = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
/** Smooth noise, 0..1. */
function noise(x: number, y: number, s: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v;
}
/** Folds and creases: flat facets meeting in lines. */
const creased = (x: number, y: number, s: number) => 1 - Math.abs(noise(x, y, s) * 2 - 1);

// ---- shapes ----
const box = (x: number, y: number, w: number, h: number, r: number) => {
  const qx = Math.abs(x) - w + r, qy = Math.abs(y) - h + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const rod = (x: number, y: number, half: number, r: number) => Math.hypot(x - Math.max(-half, Math.min(half, x)), y) - r;
const oval = (x: number, y: number, rx: number, ry: number) => (Math.hypot(x / rx, y / ry) - 1) * Math.min(rx, ry);
const join = (a: number, b: number, k: number) => { const h = clamp01(0.5 + (0.5 * (b - a)) / k); return b + (a - b) * h - k * h * (1 - h); };
/** A five-pointed star with its points at 1; `inner`: how fat it is. */
function star(x: number, y: number, inner: number): number {
  const kx = 0.809016994375, ky = -0.587785252292;
  let px = Math.abs(x), py = -y;
  let t = 2 * Math.max(kx * px + ky * py, 0); px -= t * kx; py -= t * ky;
  t = 2 * Math.max(-kx * px + ky * py, 0); px += t * kx; py -= t * ky;
  px = Math.abs(px); py -= 1;
  const bx = inner * -ky, by = inner * kx - 1;
  const h = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by)));
  return Math.hypot(px - bx * h, py - by * h) * Math.sign(py * bx - px * by);
}
function heart(x: number, y: number): number {
  const px = Math.abs(x) * 0.62, py = 0.56 - y * 0.62;
  const d = py + px > 1
    ? Math.hypot(px - 0.25, py - 0.75) - Math.SQRT2 / 4
    : Math.sqrt(Math.min(px * px + (py - 1) * (py - 1), (px - 0.5 * Math.max(px + py, 0)) ** 2 + (py - 0.5 * Math.max(px + py, 0)) ** 2)) * Math.sign(px - py);
  return d / 0.62;
}
/** A drop with its point up: a circle and the two lines that touch it. */
function drop(x: number, y: number): number {
  const r = 0.62, tip = 0.03, h = 1.28, b = (r - tip) / h, a = Math.sqrt(1 - b * b), px = Math.abs(x), py = 0.36 - y;
  const k = py * a - px * b;
  return k < 0 ? Math.hypot(px, py) - r : k > a * h ? Math.hypot(px, py - h) - tip : px * a + py * b - r;
}

/** Petals: how far from the nearest of `n`, each an oval `len` long and `wide` wide starting near the middle. */
function petals(x: number, y: number, n: number, len: number, wide: number, turn: number): number {
  const a = Math.atan2(y, x) + turn, part = TAU / n, b = a - Math.round(a / part) * part, r = Math.hypot(x, y);
  return oval(r * Math.cos(b) - (1 - len), r * Math.sin(b), len, wide);
}

const RAINBOW = (t: number, k: number) => mixTo(0.5 + 0.5 * Math.cos(TAU * t), 0.5 + 0.5 * Math.cos(TAU * (t + 0.67)), 0.5 + 0.5 * Math.cos(TAU * (t + 0.33)), k);

function gemEdge(x: number, y: number, v: number): number {
  if (v === 1) return drop(x, y);
  if (v === 2) return heart(x, y);
  if (v === 3) return box(x, y, 0.8, 0.8, 0.16);
  if (v === 4) { const k = 0.52; return Math.hypot(Math.abs(x) + k, y) - (1 + k * 0.16); } // a pointed oval
  return Math.hypot(x, y) - 1;
}

/** A gummy bear, seen from the front. */
function bear(x: number, y: number): number {
  const ax = Math.abs(x);
  let d = oval(x, y - 0.24, 0.44, 0.5);
  d = join(d, Math.hypot(x, y + 0.42) - 0.36, 0.08);
  d = Math.min(d, Math.hypot(ax - 0.28, y + 0.72) - 0.16);
  d = join(d, oval(ax - 0.44, y - 0.04, 0.17, 0.2), 0.05);
  return join(d, oval(ax - 0.3, y - 0.72, 0.22, 0.24), 0.05);
}

const dome = (d: number, soft: number) => Math.sqrt(clamp01(1 - (1 - clamp01(-d / soft)) ** 2));

const PIECES: Record<PieceKind, Piece> = {
  sequins: {
    bump: 1.1, room: 1.42, shade: 0.34,
    edge: (x, y, p) => {
      const r = Math.hypot(x, y);
      const out = p.v === 2 ? r - (0.8 + 0.2 * Math.abs(Math.cos(Math.atan2(y, x) * 2.5))) : r - 1;
      return Math.max(out, 0.15 - r);
    },
    high: (x, y, p) => {
      const r = Math.hypot(x, y), a = Math.atan2(y, x);
      if (p.v === 1) return 0.03 * r + 0.012 * Math.cos(a * 2 + p.s); // flat, hardly bent
      const facets = p.v === 2 ? 5 : 8;
      return step(0.24, 1.05, r) * 0.42 * (1 - 0.1 * Math.abs(Math.sin(a * facets * 0.5 + 0.4)));
    },
    paint: (x, y, d, p) => {
      color(p.c);
      const r = Math.hypot(x, y);
      RAINBOW(x * 0.42 + y * 0.6 + r * 0.35 + p.s * 0.13, 0.2);
      on.metal = 0.62; on.gloss = 0.75; on.sharp = 26;
      const line = Math.max(step(-0.09, -0.02, d) * 0.3, step(0.24, 0.17, r) * 0.3); // the pressed edge and the hole's rim
      mixTo(1, 1, 1, line);
    },
  },
  gems: {
    bump: 1, room: 1.42, shade: 0.42,
    edge: (x, y, p) => gemEdge(x, y, p.v),
    high: () => 0,
    paint: (x, y, d, p) => {
      // Cut like glass: a flat table in the middle, then two rings of facets, each a mirror of its own.
      const e = 0.02, gx = gemEdge(x + e, y, p.v) - d, gy = gemEdge(x, y + e, p.v) - d;
      const a = Math.atan2(gy, gx), deep = -d;
      const ring = deep > 0.46 ? 0 : deep > 0.2 ? 1 : 2, n = ring === 1 ? 8 : 16;
      const id = Math.floor((a / TAU) * n + 0.5), at = (id / n) * TAU; // a straight side is one facet
      const tilt = ring === 0 ? 0 : ring === 1 ? 0.55 : 1.05;
      on.nx = Math.cos(at) * tilt; on.ny = Math.sin(at) * tilt; on.set = true;
      // what is seen through it: the facets at the back, light and dark by turns
      const back = Math.floor((Math.atan2(y, x) / TAU + 0.5) * 16), tone = hash(ring === 0 ? back : id, ring, p.s | 0);
      const star8 = ring === 0 ? 0.5 + 0.5 * Math.cos(Math.atan2(y, x) * 8 + p.s) * step(0.05, 0.4, Math.hypot(x, y)) : tone;
      color(p.c, 0.42 + 0.75 * (0.45 * tone + 0.55 * star8));
      mixTo(1, 1, 1, step(0.72, 1, tone) * 0.55 + (ring === 0 ? 0.1 : 0));
      on.gloss = 1.1; on.sharp = 14; on.metal = 0.3; on.glow = 0.25;
      const near = Math.min(Math.abs(deep - 0.46), Math.abs(deep - 0.2));
      mixTo(1, 1, 1, step(0.035, 0, near) * 0.32); // the cut lines catch the light
      if (d > -0.05) mixTo(p.c[0] * 0.35, p.c[1] * 0.35, p.c[2] * 0.35, 0.45);
    },
  },
  sprinkles: {
    bump: 1.25, room: 1.35, shade: 0.4,
    edge: (x, y, p) => (p.v === 1 ? Math.hypot(x, y) - 0.36 : p.v === 2 ? rod(x, y - 0.1 * x * x, 0.42, 0.2) : rod(x, y, 0.78, 0.2)),
    high: (x, y, p) => { const d = PIECES.sprinkles.edge(x, y, p), r = p.v === 1 ? 0.36 : 0.2; return Math.sqrt(Math.max(0, r * r - (d + r) ** 2)); },
    paint: (x, y, _d, p) => { color(p.c, 0.97 + 0.06 * noise(x * 9, y * 9, p.s)); on.gloss = 0.36; on.sharp = 18; on.glow = 0.12; },
  },
  confetti: {
    bump: 0.9, room: 1.4, shade: 0.3,
    edge: (x, y, p) => (p.v === 1 ? box(x, y, 0.95, 0.5, 0.03) : p.v === 2 ? box(x, y - 0.16 * Math.sin(x * 2.6 + p.s), 1.1, 0.15, 0.02) : p.v === 3 ? star(x, y, 0.42) : Math.hypot(x, y) - 0.82),
    // cut paper: tipped a little one way, and curling
    high: (x, y, p) => x * (hash(p.s | 0, 1, 5) - 0.5) * 0.5 + y * (hash(p.s | 0, 2, 5) - 0.5) * 0.5 + 0.16 * Math.sin(x * 1.7 + p.s) + (p.v === 2 ? 0.2 * Math.sin(x * 4 + p.s) : 0),
    paint: (x, y, d, p) => { color(p.c, 0.95 + 0.09 * noise(x * 14, y * 14, p.s)); mixTo(1, 1, 1, step(-0.05, 0, d) * 0.35); on.gloss = 0.05; on.sharp = 8; },
  },
  stars: {
    bump: 1.5, room: 1.35, shade: 0.36,
    edge: (x, y, p) => (p.v === 1 ? heart(x, y) : star(x, y, p.v === 2 ? 0.62 : 0.5)),
    high: (x, y, p) => { const d = PIECES.stars.edge(x, y, p); return p.v === 0 ? -d : 0.4 * (1 - Math.exp(Math.min(0.1, d) * 3)); }, // embossed: ridges from the middle to the points
    paint: (x, y, d, p) => {
      color(p.c);
      RAINBOW(x * 0.5 - y * 0.4 + p.s * 0.2, 0.1);
      on.metal = 0.95; on.gloss = 0.7; on.sharp = 34;
      mixTo(1, 1, 1, step(-0.05, -0.01, d) * 0.25);
    },
  },
  leaf: {
    bump: 1, room: 1.3, shade: 0.2,
    edge: (x, y, p) => {
      const r = Math.hypot(x, y), a = Math.atan2(y, x), s = (p.s | 0) + p.v * 7 + 11;
      const cx = Math.cos(a), sy = Math.sin(a);
      const far = 0.42 + 0.72 * noise(cx * 1.5 + 5, sy * 1.5 + 5, s) + 0.2 * (creased(cx * 4 + 9, sy * 4 + 9, s) - 0.5) + 0.05 * (noise(cx * 15 + 20, sy * 15 + 20, s) - 0.5);
      return (r - far) * 0.8;
    },
    // thin foil that settled with a few soft wrinkles
    high: (x, y, p) => { const s = (p.s | 0) + p.v + 3; return 0.26 * creased(x * 1.1 + 3, y * 1.1 + 3, s) + 0.055 * creased(x * 2.9 + 7, y * 2.9 + 7, s) + 0.01 * noise(x * 9, y * 9, s); },
    paint: (x, y, d, p) => {
      color(p.c, 0.9 + 0.25 * noise(x * 5 + 2, y * 5 + 2, p.s));
      on.metal = 0.95; on.gloss = 0.55; on.sharp = 20;
      on.a = 1 - step(0.7, 0.9, noise(x * 6 + 31, y * 6 + 31, p.s)) * step(-0.4, -0.04, d); // worn through near the edges
    },
  },
  candy: {
    bump: 1.1, room: 1.5, shade: 0.42,
    edge: (x, y, p) => {
      switch (p.v) {
        case 0: return bear(x, y);
        case 1: return Math.hypot(x, y) - 0.82;
        case 2: return join(oval(x, y - 0.16, 0.74, 0.66), box(x, y - 0.52, 0.74, 0.22, 0.16), 0.1);
        case 3: return rod(x, y - 0.26 * x * x + 0.1, 0.5, 0.34);
        case 4: return Math.min(Math.hypot(x, y + 0.42) - 0.56, box(x, y - 0.62, 0.055, 0.62, 0.05));
        default: { const w = Math.abs(x) - 0.42; return Math.min(oval(x, y, 0.52, 0.42), w > -0.04 ? Math.max(Math.abs(y) - (0.1 + Math.max(0, w) * 0.62 + 0.03 * Math.sin(y * 40)), Math.abs(x) - 1) : 9); }
      }
    },
    high: (x, y, p) => {
      const d = PIECES.candy.edge(x, y, p);
      if (p.v === 0) return 0.34 * dome(d, 0.24) + (Math.hypot(x, y + 0.36) < 0.13 ? 0.05 : 0);
      if (p.v === 1) return 0.34 * dome(d, 0.5);
      if (p.v === 2) return 0.42 * dome(d, 0.4) + 0.045 * noise(x * 26, y * 26, 4);
      if (p.v === 4) return 0.2 * dome(d, 0.16);
      if (p.v === 5 && Math.abs(x) > 0.46) return 0.13 * creased(y * 7, 1 + x, 6);
      return 0.36 * dome(d, 0.36);
    },
    paint: (x, y, d, p) => {
      color(p.c);
      on.gloss = 0.85; on.sharp = 38; on.glow = 0.5;
      if (p.v === 0) { on.glow = 0.75; if (Math.hypot(Math.abs(x) - 0.13, y + 0.5) < 0.05 || Math.hypot(x, y + 0.37) < 0.055) mixTo(0, 0, 0, 0.4); }
      if (p.v === 1 || (p.v === 4 && y < 0.16)) {
        const cy = p.v === 1 ? y : y + 0.42, r = Math.hypot(x, cy), a = Math.atan2(cy, x);
        const band = Math.sin(a * (p.v === 1 ? 6 : 1) + r * (p.v === 1 ? 2.6 : 26));
        on.glow = 0.2;
        mixTo(1, 0.99, 0.97, step(-0.12, 0.12, band));
      } else if (p.v === 4) { on.r = on.g = 0.96; on.b = 0.93; on.gloss = 0.2; on.glow = 0; }
      if (p.v === 2) { const g = noise(x * 34 + 4, y * 34 + 4, 8); mixTo(1, 1, 1, step(0.5, 0.9, g) * 0.6); on.gloss = 0.3; on.sharp = 12; }
      if (p.v === 5) { on.metal = 0.25; on.glow = 0.2; if (Math.abs(x) < 0.46) mixTo(1, 1, 1, step(0.1, 0.3, Math.sin(x * 16 + y * 5)) * 0.65); }
      if (d > -0.03) mixTo(0, 0, 0, 0.06);
    },
  },
  eyes: {
    bump: 0.75, room: 1.4, shade: 0.45,
    edge: (x, y) => Math.hypot(x, y) - 1,
    high: (x, y) => { const r = Math.hypot(x, y); return r > 0.93 ? 0.142 - 1.1 * (r - 0.93) : 0.3 * Math.sqrt(Math.max(0, 1 - r * r * 0.9)); },
    paint: (x, y, _d, p) => {
      const r = Math.hypot(x, y);
      color(p.c, 1 - 0.2 * step(0.6, 0.98, r));
      // the loose black disc, fallen to one side, with a soft shadow on the white behind it
      const q = Math.hypot(x - 0.36, y - 0.04), big = p.v === 1 ? 0.58 : 0.5;
      mixTo(0.35, 0.35, 0.4, step(big + 0.16, big, Math.hypot(x - 0.4, y - 0.1)) * 0.4);
      mixTo(0.045, 0.045, 0.055, step(big + 0.025, big - 0.025, q));
      if (r > 0.92) mixTo(0.62, 0.64, 0.68, 0.7);
      on.gloss = 1.15; on.sharp = 46;
    },
  },
  buttons: {
    bump: 1.05, room: 1.42, shade: 0.45,
    edge: (x, y) => Math.hypot(x, y) - 1,
    high: (x, y, p) => {
      const r = Math.hypot(x, y), rim = Math.max(0, 1 - ((r - 0.84) / 0.17) ** 2);
      const h = holes(x, y, p.v);
      return 0.2 * Math.sqrt(rim) + 0.05 * step(0.62, 0.2, r) - 0.24 * step(0.05, -0.03, h) + (thread(x, y, p.v) ? 0.16 : 0);
    },
    paint: (x, y, d, p) => {
      color(p.c, 0.94 + 0.08 * noise(x * 3 + 4, y * 11, p.s));
      on.gloss = 0.42; on.sharp = 20; on.glow = 0.1;
      const h = holes(x, y, p.v);
      if (h < 0.02) { mixTo(0.08, 0.07, 0.08, step(0.02, -0.03, h) * 0.8); on.gloss = 0; }
      if (thread(x, y, p.v)) { const lum = p.c[0] * 0.3 + p.c[1] * 0.6 + p.c[2] * 0.1, t = lum > 0.6 ? 0.28 : 0.96; on.r = on.g = on.b = t * (0.85 + 0.25 * Math.abs(Math.sin((x + y) * 40))); on.gloss = 0; }
      if (d > -0.03) mixTo(0, 0, 0, 0.12);
    },
  },
  pearls: {
    bump: 1, room: 1.4, shade: 0.42,
    edge: (x, y) => Math.hypot(x, y) - 1,
    high: (x, y) => Math.sqrt(Math.max(0, 1 - x * x - y * y)),
    paint: (x, y, _d, p) => {
      color(p.c);
      const r = Math.hypot(x, y);
      RAINBOW(0.92 + r * 0.22 + p.s * 0.06 + y * 0.1, 0.05 + 0.09 * r);
      on.gloss = 0.95; on.sharp = 34; on.glow = 0.55; on.metal = 0.14;
    },
  },
  pompoms: {
    bump: 1, room: 1.4, shade: 0.36,
    edge: (x, y, p) => { const a = Math.atan2(y, x); return Math.hypot(x, y) - (0.84 + 0.2 * noise(a * 13 + 60, 1.5, p.s | 0) * noise(a * 41 + 200, 4.5, p.s | 0)); },
    high: (x, y, p) => 0.8 * Math.sqrt(Math.max(0, 1 - (x * x + y * y) * 0.92)) + 0.12 * fluff(x, y, p.s),
    paint: (x, y, d, p) => {
      color(p.c, 0.62 + 0.62 * fluff(x, y, p.s) + 0.1 * noise(x * 3, y * 3, p.s));
      on.gloss = 0.05; on.sharp = 6; on.glow = 0.28;
      on.a = 1 - step(-0.14, 0.03, d) * 0.55;
    },
  },
  flowers: {
    bump: 1.1, room: 1.35, shade: 0.34,
    edge: (x, y, p) => {
      if (p.v === 0) return Math.min(petals(x, y, 12, 0.4, 0.145, 0), petals(x * 1.1, y * 1.1, 12, 0.4, 0.14, TAU / 24), Math.hypot(x, y) - 0.27);
      if (p.v === 3) return Math.max(oval(x, y - 0.24 * x * x + 0.08, 0.98, 0.4), -9);
      return Math.min(petals(x, y, 5, p.v === 1 ? 0.46 : 0.42, p.v === 1 ? 0.37 : 0.33, 0.3), Math.hypot(x, y) - 0.2);
    },
    high: (x, y, p) => {
      const r = Math.hypot(x, y);
      if (p.v === 3) return 0.1 * Math.abs(y - 0.24 * x * x + 0.08) + 0.03 * Math.abs(Math.sin(x * 11 - Math.abs(y) * 9)) + 0.05 * x;
      const mid = p.v === 0 ? 0.26 : 0.17;
      if (r < mid) return 0.2 + 0.16 * Math.sqrt(1 - (r / mid) ** 2) + 0.05 * noise(x * 22, y * 22, 5);
      const n = p.v === 0 ? 12 : 5, a = Math.atan2(y, x) + (p.v === 0 ? 0 : 0.3), part = TAU / n, b = a - Math.round(a / part) * part;
      const top = p.v !== 0 || petals(x, y, 12, 0.4, 0.145, 0) < 0;
      const across = r * Math.sin(b);
      return (top ? 0.16 : 0.02) + 0.14 * r - (p.v === 0 ? 2.4 : 0.75) * across * across + (p.v === 0 ? 0.006 * Math.sin(across * 62) : 0.004 * Math.sin(across * 34));
    },
    paint: (x, y, d, p) => {
      const r = Math.hypot(x, y);
      color(p.c, 0.96 + 0.08 * noise(x * 8, y * 8, p.s));
      on.gloss = 0.08; on.sharp = 8; on.glow = 0.2;
      if (p.v === 3) { mixTo(0.36, 0.58, 0.3, 0.85); mixTo(0.8, 0.9, 0.62, step(0.035, 0.01, Math.abs(y - 0.24 * x * x + 0.08)) * 0.6); return; }
      const mid = p.v === 0 ? 0.26 : 0.17;
      mixTo(p.c[0] * 0.62, p.c[1] * 0.55, p.c[2] * 0.62, step(0.62, mid, r) * 0.5); // deeper toward the middle
      if (p.v === 0 && petals(x, y, 12, 0.4, 0.145, 0) > 0) mixTo(0.45, 0.45, 0.55, 0.22); // the petals underneath
      if (r < mid) { on.r = 0.98; on.g = 0.76 + 0.1 * noise(x * 24, y * 24, 2); on.b = 0.16; }
      if (d > -0.025) mixTo(0.3, 0.25, 0.3, 0.12);
    },
  },
};

const fluff = (x: number, y: number, s: number): number => {
  // strands running outward, a different set nearer the middle so it looks round
  const r = Math.hypot(x, y), a = Math.atan2(y, x), ring = Math.floor(r * 3.2);
  return 0.55 * noise(a * (9 + ring * 7) + 40, r * 2.4 + ring, (s | 0) + ring) + 0.45 * noise(x * 13 + 30, y * 13 + 30, (s | 0) + 9);
};
const holes = (x: number, y: number, v: number): number => (v === 1 ? Math.hypot(Math.abs(x) - 0.22, y) : Math.hypot(Math.abs(x) - 0.2, Math.abs(y) - 0.2)) - 0.1;
const thread = (x: number, y: number, v: number): boolean =>
  v === 1 ? Math.abs(y) < 0.045 && Math.abs(x) < 0.22 : v === 0 && (Math.abs(x - y) < 0.06 || Math.abs(x + y) < 0.06) && Math.max(Math.abs(x), Math.abs(y)) < 0.21;

/** How many shapes each kind has. */
export const SHAPES: Record<PieceKind, number> = { sequins: 3, gems: 5, sprinkles: 3, confetti: 4, stars: 3, leaf: 4, candy: 6, eyes: 2, buttons: 3, pearls: 1, pompoms: 2, flowers: 4 };
/** Kinds that look the same however they are turned. */
const ROUND = new Set<PieceKind>(['pearls']);

// The light: from the top left, toward the viewer (LX, LY, LZ), and halfway between it and the viewer.
const HLEN = Math.hypot(LX, LY, LZ + 1), HX = LX / HLEN, HY = LY / HLEN, HZ = (LZ + 1) / HLEN;

let dist = new Float32Array(0), rise = new Float32Array(0), sum = new Float32Array(0);

/** Blurs a w x w picture of numbers with a box `r` wide on each side, across and down, twice. */
function soften(a: Float32Array<ArrayBuffer>, w: number, r: number): Float32Array<ArrayBuffer> {
  let from = a, to = new Float32Array(w * w);
  const k = 1 / (r * 2 + 1);
  for (let pass = 0; pass < 4; pass++) { // each pass turns the picture on its side, so four make two of each
    for (let y = 0; y < w; y++) {
      let run = 0;
      for (let x = 0; x <= r && x < w; x++) run += from[y * w + x];
      for (let x = 0; x < w; x++) {
        to[x * w + y] = run * k;
        if (x + r + 1 < w) run += from[y * w + x + r + 1];
        if (x - r >= 0) run -= from[y * w + x - r];
      }
    }
    [from, to] = [to, from === a ? new Float32Array(w * w) : from];
  }
  return from;
}

/**
 * Works out a piece `px` device px in radius, turned by `turn` radians: premultiplied RGBA in a square of side
 * 2 * half, its shadow included. Pure.
 */
export function shadePiece(kind: PieceKind, v: number, c: RGB, s: number, px: number, turn: number): { data: Uint8ClampedArray<ArrayBuffer>; half: number } {
  const K = PIECES[kind], p: Spec = { v: v % SHAPES[kind], c, s };
  const half = Math.max(2, Math.ceil(px * (K.room ?? 1.4)) + 1), W = half * 2;
  const data = new Uint8ClampedArray(W * W * 4);
  if (sum.length < data.length) sum = new Float32Array(data.length); else sum.fill(0, 0, data.length);
  const cos = Math.cos(turn), sin = Math.sin(turn), n = px < 8 ? 3 : px < 26 ? 2 : 1, S = W * n + 1, unit = px * n;
  if (dist.length < S * S) { dist = new Float32Array(S * S); rise = new Float32Array(S * S); }
  // First the edge and the height at every sample, then the light from how the height changes to the next one.
  for (let j = 0, i = 0; j < S; j++) {
    const y = (j + 0.5 - half * n) / unit;
    for (let k = 0; k < S; k++, i++) {
      const x = (k + 0.5 - half * n) / unit, u = x * cos + y * sin, w = y * cos - x * sin;
      const d = dist[i] = K.edge(u, w, p);
      rise[i] = d * unit < 2.5 ? K.high(u, w, p) : 0;
    }
  }
  const m = 255 / (n * n);
  // The shadow: the piece's outline, softened, down and to the right.
  const flat = new Float32Array(W * W);
  for (let j = 0; j < W * n; j++) for (let k = 0; k < W * n; k++) flat[Math.floor(j / n) * W + Math.floor(k / n)] += clamp01(0.5 - dist[j * S + k] * unit) / (n * n);
  const shadow = soften(flat, W, Math.max(1, Math.round(px * 0.1))), dark = (K.shade ?? 0.4) * 0.7, cast = deeper(deeper(c)), sx = Math.round(0.09 * px), sy = Math.round(0.15 * px);
  for (let j = 0; j < W * n; j++) {
    const o0 = Math.floor(j / n) * W;
    for (let k = 0; k < W * n; k++) {
      const i = j * S + k, d = dist[i], cover = clamp01(0.5 - d * unit);
      let a = 0, r = 0, g = 0, b = 0;
      if (cover > 0) {
        const x = (k + 0.5 - half * n) / unit, y = (j + 0.5 - half * n) / unit, u = x * cos + y * sin, w = y * cos - x * sin;
        on.a = 1; on.gloss = 0; on.sharp = 30; on.metal = 0; on.glow = 0; on.set = false;
        K.paint(u, w, d, p);
        let nx: number, ny: number;
        if (on.set) { nx = on.nx * cos - on.ny * sin; ny = on.nx * sin + on.ny * cos; } else {
          nx = (rise[i] - rise[i + 1]) * unit * K.bump;
          ny = (rise[i] - rise[i + S]) * unit * K.bump;
        }
        const len = Math.sqrt(nx * nx + ny * ny + 1), nz = 1 / len;
        nx /= len; ny /= len;
        const lit = Math.max(0, nx * LX + ny * LY + nz * LZ);
        const shine = on.gloss * Math.max(0, nx * HX + ny * HY + nz * HZ) ** on.sharp;
        // a mirror shows a bright window up left, a dim room, and light coming back from the table
        const rx = 2 * nz * nx, ry = 2 * nz * ny;
        const sky = 0.5 + 0.5 * Math.tanh(3.2 * (-ry * 0.8 - rx * 0.5 - 0.08)), table = Math.exp(-(((ry * 0.75 + rx * 0.4 - 0.5) / 0.2) ** 2));
        const mirror = 0.34 + 1.05 * sky + 0.42 * table;
        // light that goes through comes out on the side away from it
        const through = on.glow * (0.5 - 0.5 * (nx * LX + ny * LY) / 0.77) * 0.55;
        const q = (0.44 + 0.74 * lit + through) * (1 - on.metal) + mirror * on.metal;
        const white = shine + on.metal * sky ** 6 * 0.35;
        a = cover * on.a;
        r = Math.min(a, (on.r * q + white) * a); g = Math.min(a, (on.g * q + white) * a); b = Math.min(a, (on.b * q + white) * a);
      }
      const y0 = Math.floor(j / n) - sy, x0 = Math.floor(k / n) - sx;
      const under = a < 1 && y0 >= 0 && x0 >= 0 ? dark * shadow[y0 * W + x0] * (1 - a) : 0;
      if (a + under <= 0) continue;
      const o = (o0 + Math.floor(k / n)) * 4;
      sum[o] += (r + under * cast[0] * 0.5) * m; sum[o + 1] += (g + under * cast[1] * 0.5) * m; sum[o + 2] += (b + under * cast[2] * 0.5) * m; sum[o + 3] += (a + under) * m; // (some of its color falls on the paper too)
    }
  }
  for (let o = 0; o < data.length; o++) data[o] = sum[o];
  return { data, half };
}

export interface Sprite { canvas: OffscreenCanvas; half: number; px: number }

const TURNS = 10;
const cache = new Map<string, Sprite>();
const BUDGET_PX = 9e6;
let held = 0;

/** A piece's picture at about radius `px` (drawn at px / sprite.px of its size) and turn. Kept for the next one like it. */
export function piece(kind: PieceKind, v: number, c: RGB, s: number, px: number, turn: number): Sprite {
  // sizes go in steps of 9 %, turns in tenths
  const size = Math.max(1.5, Math.min(260, 1.09 ** Math.round(Math.log(Math.max(1.5, px)) / Math.log(1.09))));
  const t = ROUND.has(kind) ? 0 : ((Math.round((turn / TAU) * TURNS) % TURNS) + TURNS) % TURNS;
  const key = `${kind}|${v}|${c.map((x) => Math.round(x * 255)).join()}|${s}|${size.toFixed(2)}|${t}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const { data, half } = shadePiece(kind, v, c, s, size, (t / TURNS) * TAU);
  const canvas = new OffscreenCanvas(half * 2, half * 2);
  // putImageData takes straight colors
  for (let i = 0; i < data.length; i += 4) { const a = data[i + 3]; if (a > 0 && a < 255) { data[i] = (data[i] * 255) / a; data[i + 1] = (data[i + 1] * 255) / a; data[i + 2] = (data[i + 2] * 255) / a; } }
  canvas.getContext('2d')!.putImageData(new ImageData(data, half * 2, half * 2), 0, 0);
  const made: Sprite = { canvas, half, px: size };
  cache.set(key, made);
  held += half * half * 4;
  for (const [k, old] of cache) {
    if (held <= BUDGET_PX || k === key) break;
    cache.delete(k);
    held -= old.half * old.half * 4;
  }
  return made;
}
