import type { RunOp } from '../model/runs';
import type { EraseItem, Mat2D, ShapeItem, StrokeItem } from '../model/types';
import { mulberry32 } from '../model/rng';
import { at, PENCIL_ALPHA, shapePoints, TILE } from './brushes';
import { cssColorPremultiplied } from './gl';

/**
 * Pen, pencil, marker and eraser lines, made ready for the graphics chip: each one is a chain of round-ended pieces in
 * canvas px, and a run of them is planned so that it is painted in very few passes. render/ink-paint.ts does the painting.
 * What isn't a plain line (textured brushes, fills, stretched strokes) is left to the canvas.
 */

/** How far (canvas px) a curve may be from the straight pieces that stand in for it. */
const CURVE_OFF = 0.1;

export interface Chain {
  /** x, y and radius of each point, canvas px. */
  pts: number[];
  /** How strong each point's piece is, 0..1 (pressure opacity); null: all full. */
  a: number[] | null;
}

/** How much a transform scales a round brush, or 0 when it doesn't stay round (stretched, slanted, flat). Pure. */
export function evenScale(t: Mat2D): number {
  const x = Math.hypot(t[0], t[1]), y = Math.hypot(t[2], t[3]);
  return x > 0 && Math.abs(x - y) <= 1e-3 * x && Math.abs(t[0] * t[2] + t[1] * t[3]) <= 1e-3 * x * y ? x : 0;
}

/** The line a canvas draws through these points (strokePath in brushes.ts): curves through the middles, straight at the end. */
function curveInto(out: number[], p: number[], r: number): void {
  const n = p.length / 2;
  let x0 = p[0], y0 = p[1];
  for (let i = 1; i < n - 1; i++) {
    const cx = p[i * 2], cy = p[i * 2 + 1], x1 = (cx + p[i * 2 + 2]) / 2, y1 = (cy + p[i * 2 + 3]) / 2;
    const steps = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(Math.hypot(x0 - 2 * cx + x1, y0 - 2 * cy + y1) / (4 * CURVE_OFF)))));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1, r);
    }
    x0 = x1; y0 = y1;
  }
  out.push(p[n * 2 - 2], p[n * 2 - 1], r);
}

/** Whether an item is a line the graphics chip can paint. Pure. */
export function isLine(op: RunOp): boolean {
  if (op.kind !== 'stroke' && op.kind !== 'shape' && op.kind !== 'erase') return false;
  if (op.kind === 'erase' ? op.tape !== undefined : op.brush !== 'pen' && op.brush !== 'pencil' && op.brush !== 'marker') return false;
  return !!evenScale(op.transform);
}

/** An item as a chain of pieces, or null when it isn't a line the graphics chip can paint. Pure. */
export function chainOf(item: RunOp): Chain | null {
  if (!isLine(item)) return null;
  const op = item as StrokeItem | ShapeItem | EraseItem, t = op.transform, sc = evenScale(t);
  const from = op.kind === 'shape' ? shapePoints(op.shape, op.a, op.b) : op.points;
  const n = Math.floor(from.length / 2), p: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = from[i * 2], y = from[i * 2 + 1];
    p.push(t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]);
  }
  const w = op.kind === 'stroke' && op.w?.length ? op.w : undefined, a = op.kind === 'stroke' && op.a?.length ? op.a : undefined;
  const pts: number[] = [];
  if (w || a) {
    const strong: number[] = [];
    for (let i = 0; i < n; i++) {
      pts.push(p[i * 2], p[i * 2 + 1], (Math.max(op.size * at(w, i), 0.5) / 2) * sc);
      strong.push(at(a, i));
    }
    return { pts, a: a ? strong : null };
  }
  const r = (op.size / 2) * sc;
  if (n === 1) pts.push(p[0], p[1], Math.max(op.size / 2, 0.5) * sc);
  else if (n > 1) {
    pts.push(p[0], p[1], r);
    if (n > 2 && (op.kind !== 'shape' || op.shape !== 'rect')) curveInto(pts, p, r);
    else for (let i = 1; i < n; i++) pts.push(p[i * 2], p[i * 2 + 1], r);
  }
  return { pts, a: null };
}

/** What a line is painted with. `grain`: where the pencil's grain starts (null: none). */
interface Ink { rgb: [number, number, number]; strength: number; grain: [number, number] | null }

const inks = new Map<string, [number, number, number, number]>();
/** A color as r, g, b (0..1) and how strong it is. */
function colorOf(css: string): [number, number, number, number] {
  let c = inks.get(css);
  if (!c) {
    const hex = /^#([0-9a-f]{6})$/i.exec(css), v = hex ? parseInt(hex[1], 16) : 0;
    if (hex) c = [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1];
    else { const [r, g, b, a] = cssColorPremultiplied(css), k = a > 0 ? 1 / a : 0; c = [r * k, g * k, b * k, a]; }
    if (inks.size > 500) inks.clear();
    inks.set(css, c);
  }
  return c;
}

function inkOf(op: StrokeItem | ShapeItem): Ink {
  const [r, g, b, a] = colorOf(op.color), opacity = (op.opacity >= 0 && op.opacity <= 1 ? op.opacity : 1) * a;
  if (op.brush !== 'pencil') return { rgb: [r, g, b], strength: opacity, grain: null };
  const rnd = mulberry32(op.seed);
  return { rgb: [r, g, b], strength: opacity * PENCIL_ALPHA, grain: [Math.floor(rnd() * TILE), Math.floor(rnd() * TILE)] };
}

/**
 * One packed point: x, y, radius (floats; a radius below 0 parts two lines), color (4 bytes) and the part of the target
 * its line may paint (4 shorts: x0 y0 x1 y1).
 */
export const POINT_BYTES = 24;
const ANYWHERE = [0, 0, 65535, 65535];

/** A growing list of packed points. */
export class PointList {
  count = 0;
  private f = new Float32Array(POINT_BYTES * 64);
  private c = new Uint32Array(this.f.buffer);
  private s = new Uint16Array(this.f.buffer);
  private push(x: number, y: number, r: number, color: number, region: number[]): void {
    if ((this.count + 1) * POINT_BYTES > this.f.byteLength) {
      const f = new Float32Array(this.f.length * 2);
      f.set(this.f);
      this.f = f; this.c = new Uint32Array(f.buffer); this.s = new Uint16Array(f.buffer);
    }
    const i = this.count * 6, k = i * 2 + 8;
    this.f[i] = x; this.f[i + 1] = y; this.f[i + 2] = r;
    this.c[i + 3] = color;
    this.s[k] = region[0]; this.s[k + 1] = region[1]; this.s[k + 2] = region[2]; this.s[k + 3] = region[3];
    this.count++;
  }
  /** Adds a line, moved by (dx, dy), after a point that parts it from the one before. */
  add(chain: Chain, dx: number, dy: number, color: (i: number) => number, region = ANYWHERE): void {
    const p = chain.pts, n = p.length / 3;
    this.push(0, 0, -1, 0, region);
    for (let i = 0; i < n; i++) this.push(p[i * 3] + dx, p[i * 3 + 1] + dy, p[i * 3 + 2], color(i), region);
    if (n === 1) this.push(p[0] + dx, p[1] + dy, p[2], color(0), region); // a dot: a piece from the point to itself
  }
  bytes(): Uint8Array { return new Uint8Array(this.f.buffer, 0, this.count * POINT_BYTES); }
}

/** Floats of one line laid from the sheet onto the picture: its box (4), the way to its place on the sheet (2), its channel, grain (2; below 0: none), color (4). */
export const LAY_FLOATS = 13;
export class LayList {
  count = 0;
  private v: number[] = [];
  add(box: number[], dx: number, dy: number, channel: number, ink: Ink): void {
    const s = ink.strength, [gx, gy] = ink.grain ?? [-1, -1];
    this.v.push(...box, dx, dy, channel, gx, gy, ink.rgb[0] * s, ink.rgb[1] * s, ink.rgb[2] * s, s);
    this.count++;
  }
  floats(): Float32Array { return new Float32Array(this.v); }
}

/** `lines`: points of `direct`, straight onto the picture (`cut`: an eraser). `lays`: lines from the sheet. `ops`: what the canvas paints. */
export type Step = { kind: 'lines'; from: number; count: number; cut: boolean } | { kind: 'lays'; from: number; count: number } | { kind: 'ops'; ops: RunOp[]; cut: boolean };

/**
 * One go at the picture. Lines that must not darken where they cross themselves (see-through ones, pencils, pressure
 * opacity) are first painted on a sheet, each in a place and color channel of its own; then the steps run in order.
 */
export interface Batch {
  /** On the sheet: lines of one strength, in any channel. */
  full: PointList;
  /** On the sheet: lines with pressure opacity, by channel (the first three). */
  vary: [PointList, PointList, PointList];
  direct: PointList;
  lays: LayList;
  steps: Step[];
}

/** Where on the sheet lines go: rows of boxes, in each of the four channels. */
class Places {
  private rows = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, h: 0 }));
  constructor(private w: number, private h: number) {}
  take(w: number, h: number, vary: boolean): { ch: number; x: number; y: number } | null {
    for (const ch of vary ? [0, 1, 2] : [3, 2, 1, 0]) {
      const r = this.rows[ch], next = r.x + w > this.w, x = next ? 0 : r.x, y = next ? r.y + r.h : r.y;
      if (w > this.w || y + h > this.h) continue;
      this.rows[ch] = { x: x + w, y, h: next ? h : Math.max(r.h, h) };
      return { ch, x, y };
    }
    return null;
  }
}

/** The part of a w x h canvas a chain paints, or null when it is all off it. */
function boxOf(c: Chain, w: number, h: number): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < c.pts.length; i += 3) {
    const x = c.pts[i], y = c.pts[i + 1], r = c.pts[i + 2] + 1;
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w, Math.ceil(x1)); y1 = Math.min(h, Math.ceil(y1));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null; // (also null for a line with broken points)
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
const pack = (r: number, g: number, b: number, a: number) => (byte(r) | (byte(g) << 8) | (byte(b) << 16) | (byte(a) << 24)) >>> 0;

/** How to paint a run's ops, in order, onto a w x h picture. Pure (but for odd color names, which the browser reads). */
export function planInk(ops: readonly RunOp[], w: number, h: number): Batch[] {
  const out: Batch[] = [];
  let places = new Places(w, h), b: Batch | null = null;
  const open = (): Batch => {
    places = new Places(w, h);
    b = { full: new PointList(), vary: [new PointList(), new PointList(), new PointList()], direct: new PointList(), lays: new LayList(), steps: [] };
    out.push(b);
    return b;
  };
  for (const op of ops) {
    const chain = chainOf(op);
    if (!chain) {
      const cut = op.kind === 'erase', { steps } = b ?? open(), last = steps[steps.length - 1];
      if (last?.kind === 'ops' && last.cut === cut) last.ops.push(op);
      else steps.push({ kind: 'ops', ops: [op], cut });
      continue;
    }
    const box = boxOf(chain, w, h);
    if (!box) continue;
    const ink = op.kind === 'erase' ? null : inkOf(op as StrokeItem | ShapeItem);
    if (!ink || (ink.strength >= 1 && !ink.grain && !chain.a)) { // solid: straight on
      const { direct, steps } = b ?? open(), last = steps[steps.length - 1], from = direct.count, cut = !ink;
      const color = ink ? pack(...ink.rgb, 1) : pack(0, 0, 0, 1);
      direct.add(chain, 0, 0, () => color);
      if (last?.kind === 'lines' && last.cut === cut) last.count = direct.count - last.from;
      else steps.push({ kind: 'lines', from, count: direct.count - from, cut });
      continue;
    }
    const bw = box[2] - box[0], bh = box[3] - box[1], vary = !!chain.a;
    let spot = b ? places.take(bw, bh, vary) : null;
    if (!spot) { open(); spot = places.take(bw, bh, vary)!; } // (a box is never bigger than the sheet)
    const { ch, x, y } = spot, bt: Batch = b!, dx = x - box[0], dy = y - box[1];
    const channel = (v: number, a: number) => pack(ch === 0 ? v : 0, ch === 1 ? v : 0, ch === 2 ? v : 0, ch === 3 ? v : a);
    const strong = chain.a, whole = channel(1, 0);
    (strong ? bt.vary[ch] : bt.full).add(chain, dx, dy, strong ? (i) => channel(strong[i], 1) : () => whole, [x, y, x + bw, y + bh]);
    const last = bt.steps[bt.steps.length - 1];
    if (last?.kind === 'lays') last.count++;
    else bt.steps.push({ kind: 'lays', from: bt.lays.count, count: 1 });
    bt.lays.add(box, dx, dy, ch, ink);
  }
  return out;
}
