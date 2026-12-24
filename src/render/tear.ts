import { mul } from '../model/geometry';
import { isLookBrush } from '../model/looks';
import { mulberry32 } from '../model/rng';
import type { EraseItem, Mat2D, StrokeItem } from '../model/types';
import { drawItem, pressurePath, strokePath, type AssetCache } from './brushes';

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
function noiseTile(): Float32Array {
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
/** A scratch canvas by name, clear all over, at least w x h (shared: use it before asking for the same name again). */
export function can(name: string, w: number, h: number): OffscreenCanvas {
  let c = cans.get(name);
  if (!c || c.width < w || c.height < h) {
    c = new OffscreenCanvas(Math.max(w, c?.width ?? 0), Math.max(h, c?.height ?? 0));
    cans.set(name, c);
  }
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, c.width, c.height); // all of it: a blur would pick up what an earlier, bigger piece left beyond w x h
  return c;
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
 * Blurs the swept mask in `src` and thresholds it against the noise, writing torn masks (alpha) into the `outs`
 * canvases: one per threshold. Higher thresholds eat further into the shape. The noise is sampled in canvas px, so a
 * merged shape's edge stays put when a far part of it changes.
 */
export function tear(src: OffscreenCanvas, W: number, H: number, ox: number, oy: number, blur: number, amp: number, seed: number,
  outs: Array<[OffscreenCanvas, number]>): void {
  const b = can('torn-blur', W, H);
  const bg = b.getContext('2d')!;
  bg.filter = `blur(${Math.max(0.5, blur)}px)`;
  bg.drawImage(src, 0, 0);
  bg.filter = 'none';
  const a = bg.getImageData(0, 0, W, H).data;
  const n = noiseTile();
  const sx = Math.round(ox) + (seed & 255), sy = Math.round(oy) + ((seed >>> 8) & 255);
  const imgs = outs.map(([c]) => c.getContext('2d')!.createImageData(W, H));
  const soft = 0.05;
  for (let y = 0; y < H; y++) {
    const row = ((((y + sy) % NT) + NT) % NT) * NT;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, v = a[i * 4 + 3] / 255;
      if (v === 0) continue;
      const nz = n[row + ((((x + sx) % NT) + NT) % NT)] * amp;
      for (let k = 0; k < outs.length; k++) {
        const t = (v + nz - outs[k][1]) / soft;
        if (t <= -1) continue;
        const d = imgs[k].data;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255;
        d[i * 4 + 3] = t >= 1 ? 255 : Math.round((t + 1) * 127.5);
      }
    }
  }
  outs.forEach(([c], k) => c.getContext('2d')!.putImageData(imgs[k], 0, 0));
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
