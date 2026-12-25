import { mulberry32 } from '../model/rng';
import { Steps } from './steps';

/** What a hair leaves: bare paper where it ran dry, or paint a little darker or lighter than the rest. */
export type StreakKind = 'bare' | 'dark' | 'light';
/** A bit of a streak: its two sides where it starts, and the same two (the other way round) where it ends. */
export interface Streak { kind: StreakKind; lane: number; at: number[]; box: [number, number, number, number] }

const piece = (kind: StreakKind, lane: number, [ax, ay, bx, by]: number[], [cx, cy, dx, dy]: number[]): Streak => ({
  kind, lane, at: [ax, ay, bx, by, dx, dy, cx, cy], box: [Math.min(ax, bx, cx, dx), Math.min(ay, by, cy, dy), Math.max(ax, bx, cx, dx), Math.max(ay, by, cy, dy)],
});

interface Hair { kind: StreakKind; /** How far it is from the middle of the line. */ off: number; wide: number; edge: number; rnd: () => number; /** Steps until its next streak starts. */ rest: number; long: number; done: number; sides: number[] }

/**
 * The traces of the hairs of a brush that lays paint along a line. The ones at its edges run dry now and then. A streak
 * starts and ends in a point. The line may come in bit by bit: they are the same ones. Pure.
 */
export class Streaks {
  readonly marks: Streak[] = [];
  private hairs: Hair[] = [];
  private steps: Steps;
  private step: number;
  private last: [number, number] | null = null;
  private way: [number, number] = [0, 0]; // the way the line went last

  constructor(private size: number, seed: number) {
    const rnd = mulberry32(seed), n = Math.max(6, Math.min(20, Math.round(size / 2)));
    this.step = Math.max(1.5, size * 0.12);
    this.steps = new Steps(this.step, (x, y) => this.go(x, y));
    for (let i = 0; i < n; i++) {
      const f = ((i + 0.5 + (rnd() - 0.5) * 0.6) / n) * 2 - 1, edge = Math.max(0, (Math.abs(f) - 0.56) / 0.44);
      const h: Hair = { kind: edge ? 'bare' : rnd() < 0.5 ? 'dark' : 'light', off: f * size * 0.5, wide: (size / n) * (0.5 + rnd() * 0.6), edge, rnd: mulberry32(Math.floor(rnd() * 2 ** 32)), rest: 0, long: 0, done: 0, sides: [] };
      this.pause(h);
      h.rest = 1 + Math.floor(h.rest * h.rnd());
      this.hairs.push(h);
    }
  }

  /** The line goes on to here. */
  to(x: number, y: number): void { this.steps.to(x, y); }

  /** The streaks that aren't over where the line is now go on past it, out through its round end. */
  end(): Streak[] {
    const [ux, uy] = this.way, far = this.size / 2 + this.step, out: Streak[] = [];
    for (const [lane, h] of this.hairs.entries()) if (h.done) out.push(piece(h.kind, lane, h.sides, h.sides.map((v, i) => v + (i % 2 ? uy : ux) * far)));
    return out;
  }

  private pause(h: Hair): void {
    const s = this.size / this.step, bare = h.kind === 'bare';
    h.rest = 1 + Math.round(s * (bare ? (1.7 - h.edge) * (0.5 + h.rnd() * 3) : 0.5 + h.rnd() * 3));
    h.long = Math.max(4, Math.round(s * (bare ? (0.4 + h.edge) * (0.6 + h.rnd() * 2.2) : 1.5 + h.rnd() * 5)));
    h.done = 0;
  }

  private go(x: number, y: number): void {
    const p = this.last;
    this.last = [x, y];
    if (!p) return;
    const len = Math.hypot(x - p[0], y - p[1]) || 1, ux = (x - p[0]) / len, uy = (y - p[1]) / len, nx = -uy, ny = ux;
    this.way = [ux, uy];
    for (const [lane, h] of this.hairs.entries()) {
      if (h.rest > 0) { h.rest--; if (h.rest === 0) h.sides = [x + nx * h.off, y + ny * h.off, x + nx * h.off, y + ny * h.off]; continue; }
      h.done++;
      const t = h.done / h.long, w = (h.done === h.long ? 0 : Math.sqrt(Math.sin(Math.PI * t))) * h.wide / 2;
      const a = h.off + w, b = h.off - w, from = h.sides;
      h.sides = [x + nx * a, y + ny * a, x + nx * b, y + ny * b];
      this.marks.push(piece(h.kind, lane, from, h.sides));
      if (h.done === h.long) this.pause(h);
    }
  }
}
