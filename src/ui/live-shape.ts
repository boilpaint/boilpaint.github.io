import { at, pressRadius, type Bounds, type Ctx } from '../render/brushes';
import { paintLine } from '../render/paint-line';
import { CURVE_OFF, PenLine } from '../render/pen-line';
import { layer, marksFor, put, shapeLook, type Drawn, type ShapeLook } from '../render/shape-looks';
import type { Mat2D, StrokeItem } from '../model/types';
import type { Spares } from './spare-canvas';

const join = (a: Bounds | null, b: Bounds | null): Bounds | null => (a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a ?? b);

/** Where the pieces that end in point `from` on of a line are. Pure. */
export function whereIs(l: PenLine, from: number): Bounds | null {
  if (from >= l.count) return null;
  const b: Bounds = [Infinity, Infinity, -Infinity, -Infinity], p = l.at;
  for (let i = Math.max(0, from - 1) * 4; i < p.length; i += 4) {
    b[0] = Math.min(b[0], p[i] - p[i + 2]); b[1] = Math.min(b[1], p[i + 1] - p[i + 2]);
    b[2] = Math.max(b[2], p[i] + p[i + 2]); b[3] = Math.max(b[3], p[i + 1] + p[i + 2]);
  }
  return b;
}

/**
 * A stroke that is one line (render/shape-looks.ts), while it is drawn. The line so far is kept on one canvas and its look
 * on another: each frame the line goes on, and the look is made again just around what is new, with the bit the pen is
 * expected to do next as a part of the line. So it takes as long however long the stroke is, and nothing shows where one
 * frame's bit ends and the next one starts.
 */
export class LiveShape {
  private how: ShapeLook;
  private line: PenLine;
  private k: number;
  private fed = 0; // how many of the pen's points the line has
  private shape: OffscreenCanvas;
  private look: OffscreenCanvas | null = null; // there is none for a plain full line: the shape is all there is to it
  private tail: Bounds | null = null; // where the expected bit was painted
  private told: readonly number[] | null = null; // and what was expected then
  private all: Bounds | null = null;
  private drawn: Drawn;

  /** `it.points` is read live: the caller keeps adding to it. `vm`: from drawing px to the canvas, which is w x h. */
  constructor(private it: StrokeItem, private vm: Mat2D, private w: number, private h: number, private spares: Spares) {
    this.how = shapeLook(it.brush)!;
    this.k = Math.hypot(vm[0], vm[1]) || 1;
    this.line = new PenLine(CURVE_OFF, !!it.a);
    this.shape = spares.take(w, h);
    const m = new DOMMatrix([...vm]);
    this.drawn = { color: it.color, size: it.size, seed: it.seed, m, k: this.k, paper: m, marks: marksFor(it.brush, it.size, it.seed) };
  }

  done(): void {
    this.spares.give(this.shape);
    if (this.look) this.spares.give(this.look);
  }

  private feed(l: PenLine, x: number, y: number, i: number): void {
    const { it, vm } = this, wide = it.size * (this.how.wide ?? 1);
    l.add(vm[0] * x + vm[2] * y + vm[4], vm[1] * x + vm[3] * y + vm[5], (it.w || it.a ? pressRadius(wide, it, i, 0) : wide / 2) * this.k, at(it.a, i));
  }

  /** Draws it onto `out`, with the bit the pen is expected to do next. */
  render(out: Ctx, expected: readonly number[]): void {
    const { it, how } = this, n = it.points.length / 2, strength = it.opacity * (how.strength ?? 1);
    if (!n) return;
    const plain = !how.paint && !this.line.strong && strength >= 1;
    const g = this.shape.getContext('2d')!, news = n > this.fed || expected !== this.told;
    let ahead: PenLine | null = null, next = 0;
    if (news || plain) {
      for (; this.fed < n; this.fed++) {
        const x = it.points[this.fed * 2], y = it.points[this.fed * 2 + 1];
        this.feed(this.line, x, y, this.fed);
        this.drawn.marks?.to(x, y);
      }
      const from = this.line.since(), fresh = whereIs(this.line, from);
      g.fillStyle = it.color;
      paintLine(g, this.line, from);
      ahead = this.line.copy();
      for (let i = 0; i + 1 < expected.length; i += 2) this.feed(ahead, expected[i], expected[i + 1], n - 1); // (as hard as it is pressed now)
      next = ahead.end().since();
      const tail = whereIs(ahead, next);
      this.told = expected;
      if (plain) this.all = join(this.all, fresh);
      else this.make(join(join(fresh, tail), this.tail), ahead, next);
      this.tail = tail;
    }
    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalCompositeOperation = 'source-over';
    const b = this.inside(this.all, 1);
    if (b) {
      out.globalAlpha = strength;
      out.drawImage(plain ? this.shape : this.look!, b[0], b[1], b[2] - b[0], b[3] - b[1], b[0], b[1], b[2] - b[0], b[3] - b[1]);
    }
    if (plain && ahead) { out.globalAlpha = 1; out.fillStyle = it.color; paintLine(out, ahead, next); }
    out.restore();
  }

  private inside(b: Bounds | null, more: number): Bounds | null {
    if (!b) return null;
    const r: Bounds = [Math.max(0, Math.floor(b[0] - more)), Math.max(0, Math.floor(b[1] - more)), Math.min(this.w, Math.ceil(b[2] + more)), Math.min(this.h, Math.ceil(b[3] + more))];
    return r[2] > r[0] && r[3] > r[1] ? r : null;
  }

  /** Makes the look again wherever a change in box `b` of the line shows. */
  private make(b: Bounds | null, ahead: PenLine, next: number): void {
    const reach = (this.how.reach ?? 0) * this.it.size * this.k + 1, box = this.inside(b, reach);
    if (!box) return;
    const near = this.inside(box, reach + 1)!, s = layer('live shape', near), w = near[2] - near[0], h = near[3] - near[1];
    s.g.drawImage(this.shape, near[0], near[1], w, h, near[0], near[1], w, h);
    s.g.fillStyle = this.it.color;
    paintLine(s.g, ahead, next);
    this.look ??= this.spares.take(this.w, this.h);
    const o = this.look.getContext('2d')!;
    o.save();
    o.beginPath();
    o.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    o.clip();
    o.clearRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    if (this.how.paint) this.how.paint(o, s.pic, box, this.drawn); else put(o, s.pic);
    o.restore();
    this.all = join(this.all, box);
  }
}
