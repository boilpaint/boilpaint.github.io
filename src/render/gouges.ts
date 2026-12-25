import { mulberry32 } from '../model/rng';

/** One cut: a wedge of three points, or a sliver of two ends with a bend on each side (end, bend, end, bend). */
export interface Gouge { at: number[]; box: [number, number, number, number] }

/** The cuts carved along a linocut line. The line may come in bit by bit: they are the same ones. Pure. */
export class Gouges {
  readonly marks: Gouge[] = [];
  private rnd: () => number;
  private step: number;
  private x = NaN;
  private y = 0;
  private carry = -1; // how far the line has come since the last place for a cut (below 0: it has none yet)

  constructor(private size: number, seed: number) { this.rnd = mulberry32(seed); this.step = Math.max(2, size * 0.22); }

  /** The line goes on to here. */
  to(x: number, y: number): void {
    const x0 = this.x, y0 = this.y, len = Math.hypot(x - x0, y - y0);
    if (!(len > 0)) { if (Number.isNaN(x0)) { this.x = x; this.y = y; } return; }
    const ux = (x - x0) / len, uy = (y - y0) / len;
    if (this.carry < 0) { this.cut(x0, y0, ux, uy); this.carry = 0; }
    let d = this.step - this.carry;
    for (; d <= len; d += this.step) this.cut(x0 + ux * d, y0 + uy * d, ux, uy);
    this.carry = len - (d - this.step);
    this.x = x; this.y = y;
  }

  private cut(x: number, y: number, ux: number, uy: number): void {
    const { rnd, size } = this, nx = -uy, ny = ux;
    if (rnd() < 0.25) return;
    if (rnd() < 0.35) { // a nick carved in from the edge: a thin wedge pointing into the ink
      const side = rnd() < 0.5 ? 1 : -1, ex = x + nx * side * size * 0.52, ey = y + ny * side * size * 0.52;
      const deep = size * (0.15 + rnd() * 0.3), wide = size * (0.04 + rnd() * 0.06);
      this.put([ex + ux * wide, ey + uy * wide, ex - ux * wide, ey - uy * wide,
        ex - nx * side * deep + ux * (rnd() - 0.5) * wide * 3, ey - ny * side * deep + uy * (rnd() - 0.5) * wide * 3]);
      return;
    }
    // a gouge mark: a thin sliver tapering at both ends, roughly along the line at a slight angle
    const off = (rnd() - 0.5) * size * 0.7, tilt = (rnd() - 0.5) * 0.7;
    const dx = ux * Math.cos(tilt) - nx * Math.sin(tilt), dy = uy * Math.cos(tilt) - ny * Math.sin(tilt);
    const cx = x + nx * off, cy = y + ny * off, half = size * (0.08 + rnd() * 0.3), fat = Math.max(0.5, size * (0.025 + rnd() * 0.05));
    this.put([cx - dx * half, cy - dy * half, cx - dy * fat * 2, cy + dx * fat * 2, cx + dx * half, cy + dy * half, cx + dy * fat * 0.5, cy - dx * fat * 0.5]);
  }

  private put(at: number[]): void {
    const xs = at.filter((_, i) => i % 2 === 0), ys = at.filter((_, i) => i % 2);
    this.marks.push({ at, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
}
