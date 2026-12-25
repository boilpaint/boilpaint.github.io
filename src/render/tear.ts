import { mul } from '../model/geometry';
import { isLookBrush } from '../model/looks';
import { mulberry32 } from '../model/rng';
import type { EraseItem, Mat2D, StrokeItem } from '../model/types';
import { drawItem, pressurePath, sketch, strokePath, type AssetCache } from './brushes';

// What torn paper (torn.ts) and the modifiers' masks (look-mask.ts) are cut out with.

type Ctx = OffscreenCanvasRenderingContext2D;

/**
 * Torn-paper measures in canvas px for a stroke of `size` drawn at scale `sc`: `band` is the colored edge's width
 * (the middle is see-through or the inside), `depth` how far the shadow falls, `rough` how far the edge wanders. Pure.
 */
export function tornParams(size: number, sc: number): { band: number; depth: number; rough: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return { band: clamp(size * 0.2, 2, 30) * sc, depth: clamp(size * 0.08, 1.5, 10) * sc, rough: clamp(size * 0.07, 1.5, 7) * sc };
}

/** How much a transform enlarges a brush, in its longest direction. */
export const scaleOf = (t: Mat2D) => Math.max(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]));

// ---- noise: one tileable two-octave value-noise tile, built once ----
const NT = 256;
let noise: Float32Array | null = null;
export function noiseTile(): Float32Array {
  if (noise) return noise;
  const rnd = mulberry32(90210);
  const out = new Float32Array(NT * NT);
  for (const [cell, amp] of [[32, 0.45], [8, 0.3], [2, 0.25]] as const) { // wander, ragged bites, fibres
    const g = NT / cell;
    const grid = new Float32Array(g * g).map(() => rnd() * 2 - 1);
    for (let y = 0; y < NT; y++) {
      const gy = y / cell, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < NT; x++) {
        const gx = x / cell, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const at = (i: number, j: number) => grid[((j % g) * g) + (i % g)];
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        out[y * NT + x] += (top + (bot - top) * sy) * amp;
      }
    }
  }
  noise = out;
  return out;
}

const cans = new Map<string, OffscreenCanvas>();
/**
 * A scratch canvas by name, clear all over, at least w x h (shared: use it before asking for the same name again). Only
 * its w x h corner can be painted on: it stays as big as the biggest piece so far.
 */
export function can(what: string, w: number, h: number): OffscreenCanvas {
  const name = sketch.on ? `${what} sketch` : what;
  let c = cans.get(name);
  if (!c || c.width < w || c.height < h) {
    c = new OffscreenCanvas(Math.max(w, c?.width ?? 0), Math.max(h, c?.height ?? 0));
    cans.set(name, c);
  }
  const g = c.getContext('2d', { willReadFrequently: sketch.on })!;
  g.restore(); // the clip from last time
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, c.width, c.height);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  return c;
}

/**
 * Draws the W x H corner of a scratch canvas onto another, blurred by `px` and moved by dx, dy. Just the corner: blurring
 * all of a bigger canvas takes longer and comes out a little different.
 */
export function blurOnto(c: OffscreenCanvas, of: OffscreenCanvas, W: number, H: number, px: number, dx = 0, dy = 0): void {
  const g = c.getContext('2d')!;
  g.filter = `blur(${px}px)`;
  g.drawImage(of, 0, 0, W, H, dx, dy, W, H);
  g.filter = 'none';
}

/** A stroke's points where they are on the canvas. */
export function canvasPts(it: StrokeItem): number[] {
  const t = it.transform, p = it.points, out: number[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push(t[0] * p[i] + t[2] * p[i + 1] + t[4], t[1] * p[i] + t[3] * p[i + 1] + t[5]);
  return out;
}

/** Big scratch canvases are not kept between pieces. */
export const dropCans = (px: number): void => { if (px > 2e6) cans.clear(); };

/**
 * The swept area of the members, white on clear, cuts applied in order. Each member is `shrink` px smaller all round
 * (below 0: bigger); `cutBy` widens the cuts by that many px. Modifier strokes follow the pen's pressure.
 */
export function sweep(g: Ctx, members: StrokeItem[], cuts: EraseItem[][], ox: number, oy: number, shrink: number, assets: AssetCache, cutBy = 0): void {
  members.forEach((m, i) => {
    const sc = scaleOf(m.transform), w = m.size * sc - shrink * 2;
    if (w > 0.5 || m.closed) {
      const pts = canvasPts(m), look = isLookBrush(m.brush);
      g.setTransform(1, 0, 0, 1, -ox, -oy);
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = g.fillStyle = '#fff';
      g.lineWidth = w;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      if (m.closed && pts.length > 2) {
        // a lasso piece: the loop's inside, pulled in by `shrink` (its edge rubbed off by a line that wide), worked out
        // on its own so the rubbing doesn't eat members already swept
        const W = g.canvas.width, H = g.canvas.height;
        const c = can('torn-closed', W, H);
        const cg = c.getContext('2d')!;
        cg.setTransform(1, 0, 0, 1, -ox, -oy);
        cg.fillStyle = cg.strokeStyle = '#fff';
        cg.lineJoin = 'round';
        cg.beginPath();
        cg.moveTo(pts[0], pts[1]);
        for (let k = 2; k + 1 < pts.length; k += 2) cg.lineTo(pts[k], pts[k + 1]);
        cg.closePath();
        cg.fill('nonzero');
        if (shrink !== 0) {
          if (shrink > 0) cg.globalCompositeOperation = 'destination-out';
          cg.lineWidth = Math.abs(shrink) * 2;
          cg.stroke();
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(c, 0, 0);
      } else if (look && (m.w?.length || m.a?.length)) {
        const c = can('torn-press', g.canvas.width, g.canvas.height); // on its own: a light stroke must not thin what is there
        const cg = c.getContext('2d')!;
        cg.setTransform(1, 0, 0, 1, -ox, -oy);
        cg.fillStyle = '#fff';
        pressurePath(cg, pts, m.size * sc, { w: m.w, a: m.a }, -shrink);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(c, 0, 0);
      } else if (look) strokePath(g, pts, w, true);
      else if (pts.length === 2) { g.arc(pts[0], pts[1], w / 2, 0, Math.PI * 2); g.fill(); }
      else {
        g.moveTo(pts[0], pts[1]);
        for (let k = 2; k + 1 < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1]);
        g.stroke();
      }
    }
    for (const e of cuts[i] ?? []) {
      const size = cutBy && e.tape === undefined ? e.size + (cutBy * 2) / scaleOf(e.transform) : e.size;
      if (size > 0) drawItem(g, { ...e, size, transform: mul([1, 0, 0, 1, -ox, -oy], e.transform) }, assets);
    }
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * One torn edge: the shape it is torn from (the first or the second), how far the noise moves it, and where it is cut
 * (higher eats further into the shape).
 */
export interface Tear { from: 0 | 1; amp: number; seed: number; at: number }

/**
 * Torn masks, white with alpha, worked out from how much of each pixel is covered by the first shape (red) and the second
 * (green), both blurred. The noise is sampled in canvas px, so a merged shape's edge stays put when a far part of it
 * changes. Pure.
 */
export function tornEdges(px: Uint8ClampedArray, W: number, H: number, ox: number, oy: number, tears: readonly Tear[]): Uint32Array<ArrayBuffer>[] {
  const n = noiseTile(), soft = 0.05;
  return tears.map(({ from, amp, seed, at }) => {
    const out = new Uint32Array(W * H), sx = Math.round(ox) + (seed & 255), sy = Math.round(oy) + ((seed >>> 8) & 255);
    for (let y = 0, i = 0; y < H; y++) {
      const row = ((y + sy) & (NT - 1)) * NT;
      for (let x = 0; x < W; x++, i++) {
        const v = px[i * 4 + from];
        if (v === 0) continue;
        const t = (v / 255 + n[row + ((x + sx) & (NT - 1))] * amp - at) / soft;
        if (t >= 1) out[i] = 0xffffffff;
        else if (t > -1) { const a = Math.round((t + 1) * 127.5); if (a) out[i] = ((a << 24) | 0xffffff) >>> 0; }
      }
    }
    return out;
  });
}

/**
 * Tears edges from one or two swept shapes, each blurred by so many px first, onto canvases of their own. The shapes are
 * read back in one go: every time a picture is read, the app waits until the graphics chip has drawn all it was given.
 */
export function tear(shapes: readonly { of: OffscreenCanvas; blur: number }[], W: number, H: number, ox: number, oy: number, tears: readonly (Tear & { to: OffscreenCanvas })[]): void {
  const both = can('torn-both', W, H), g = both.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  shapes.forEach(({ of, blur }, i) => {
    const b = can('torn-blur', W, H);
    blurOnto(b, of, W, H, Math.max(0.5, blur));
    fillWith(b, W, H, i ? '#0f0' : '#f00');
    g.drawImage(b, 0, 0, W, H, 0, 0, W, H);
  });
  tornEdges(g.getImageData(0, 0, W, H).data, W, H, ox, oy, tears).forEach((edge, k) =>
    tears[k].to.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(edge.buffer), W, H), 0, 0));
}

/** Turns what is drawn on c into one color. */
export function fillWith(c: OffscreenCanvas, W: number, H: number, color: string): void {
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
}
/** Combines `by` into c: 'destination-out' cuts it away, 'destination-in' keeps only what it covers. */
export function cut(c: OffscreenCanvas, by: OffscreenCanvas, op: GlobalCompositeOperation, dx = 0, dy = 0): void {
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = op;
  g.drawImage(by, dx, dy);
  g.globalCompositeOperation = 'source-over';
}
