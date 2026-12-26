import { PressTrack } from './press-track';

/** How far (canvas px) a curve may be from the straight pieces that stand in for it. */
export const CURVE_OFF = 0.1;

export type PenPoint = [x: number, y: number, r: number, a: number];

/**
 * The line that is painted through the points a pen gave: curves through the middles between them and straight to the last
 * one, as straight pieces at most `off` px away from it. Width and strength go along with the curve. It can be painted
 * while it grows: all but its end (`end`) is how it will stay. Pure.
 */
export class PenLine {
  private track: PressTrack | null;
  private points: number[] = [];
  private news = 0; // the first point that is new
  private n = 0;
  private from: PenPoint = [0, 0, 0, 0]; // where the curve is
  private last: PenPoint = [0, 0, 0, 0]; // where the pen is

  /** `strong`: its strength follows the pen. */
  constructor(private off: number, readonly strong: boolean) { this.track = strong ? new PressTrack() : null; }

  /** x, y, radius and strength (0..1) of each point of the line. */
  get at(): number[] { return this.track?.at ?? this.points; }
  get count(): number { return this.at.length / 4; }

  private put(x: number, y: number, r: number, a: number): void { if (this.track) this.track.add(x, y, r, a); else this.points.push(x, y, r, a); }

  /** The pen's next point. One that lies inside the last one, or around it, is the same point: the pen pressed or lifted in place. */
  add(x: number, y: number, r: number, a: number): void {
    const f = this.from, c = this.last;
    if (this.n) {
      const far = Math.hypot(x - c[0], y - c[1]), more = r - c[2];
      if (far <= Math.abs(more)) {
        if (more > 0) { c[0] = x; c[1] = y; c[2] = r; }
        c[3] = Math.max(c[3], a);
        if (this.n === 1) { this.start(); this.put(...c); this.from = [...c]; }
        return;
      }
    }
    if (!this.n) { this.put(x, y, r, a); f[0] = x; f[1] = y; f[2] = r; f[3] = a; }
    else if (this.n > 1) {
      const mx = (c[0] + x) / 2, my = (c[1] + y) / 2, mr = (c[2] + r) / 2, ma = (c[3] + a) / 2;
      const steps = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(Math.hypot(f[0] - 2 * c[0] + mx, f[1] - 2 * c[1] + my) / (4 * this.off)))));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t, p = u * u, q = 2 * u * t, s = t * t;
        this.put(p * f[0] + q * c[0] + s * mx, p * f[1] + q * c[1] + s * my, p * f[2] + q * c[2] + s * mr, p * f[3] + q * c[3] + s * ma);
      }
      f[0] = mx; f[1] = my; f[2] = mr; f[3] = ma;
    }
    c[0] = x; c[1] = y; c[2] = r; c[3] = a;
    this.n++;
  }

  private start(): void { if (this.track) this.track = new PressTrack(); this.points = []; this.news = 0; }

  /** Goes on to where the pen is now. */
  end(): this { if (this.n > 1) this.put(...this.last); return this; }

  /** The first point that is new or changed since this was last asked. */
  since(): number {
    if (this.track) return this.track.since();
    const i = this.news;
    this.news = this.count;
    return i;
  }

  /** The same line, to go on with on its own. */
  copy(): PenLine {
    const l = new PenLine(this.off, this.strong);
    if (this.track) l.track = this.track.copy();
    l.points = this.points.slice();
    l.news = this.count;
    l.n = this.n;
    l.from = [...this.from];
    l.last = [...this.last];
    return l;
  }
}
