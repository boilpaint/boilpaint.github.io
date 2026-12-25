import type { Mat2D, StrokeItem } from '../model/types';
import type { Hand } from './hand';
import type { Box } from './raster';

/** What is asked of the worker while the pen is down (see hand-worker.ts). */
export interface FollowAsk {
  kind: 'follow';
  /** Which stroke this is about. */
  stroke: number;
  /** The first time: the stroke as far as it is. */
  look?: StrokeItem;
  /** After that: what was added to it. */
  add?: { points: number[]; w?: number[]; a?: number[] };
  /** Where the pen is expected next: painted for now, and taken back by the next answer. */
  ahead: number[];
  /** Canvas px to px of the screen, which is w x h. */
  view: Mat2D;
  w: number;
  h: number;
}
/** What changed on the screen: `pic` is all there is of the stroke in `box`. Without them, nothing did. */
export interface Followed { pic?: ImageBitmap; box?: Box }

/**
 * The end of a stroke that is still to be painted: `painted` points of it are done. It starts `back` px before that, so
 * that where they meet is under the paint.
 */
export function unpainted(points: number[], painted: number, back: number): number[] {
  if (points.length / 2 <= painted) return [];
  let from = Math.max(0, painted - 1);
  for (let left = back; from > 0 && left > 0; from--) left -= Math.hypot(points[from * 2] - points[from * 2 - 2], points[from * 2 + 1] - points[from * 2 - 1]);
  return points.slice(from * 2);
}

let strokes = 0;

/**
 * Has a stroke painted beside the app while the pen draws it: one question at a time, with what is new since the last
 * one. `got` is told what came back and for which view (null: it can't be painted there; the app has to do it).
 */
export class Follower {
  /** Points of the stroke that have been painted. */
  painted = 0;
  lost = false;
  private stroke = ++strokes;
  private sent = 0;
  private asking = false;
  private last = ''; // what the last question was about

  /** `look.points` (and its pressure) is read live: the caller keeps appending to it. */
  constructor(private hand: Hand, private look: StrokeItem, private got: (done: Followed | null, view: Mat2D, w: number, h: number) => void) {}

  /** Called on every frame: asks for what is new, unless an answer is still on its way. */
  follow(view: Mat2D, w: number, h: number, ahead: number[]): void {
    const { look, sent } = this, n = look.points.length / 2, now = [n, w, h, ...view, ...ahead].join();
    if (this.asking || this.lost || !n || now === this.last) return;
    const part = (f: number[] | undefined) => f?.slice(sent);
    const add = { points: look.points.slice(sent * 2), ...(look.w ? { w: part(look.w) } : {}), ...(look.a ? { a: part(look.a) } : {}) };
    this.asking = true;
    this.last = now;
    this.sent = n;
    void this.hand.ask<Followed>({ kind: 'follow', stroke: this.stroke, ahead, view, w, h, ...(sent ? { add } : { look }) } satisfies FollowAsk).then((done) => {
      this.asking = false;
      if (done) this.painted = n; else this.lost = true;
      this.got(done, view, w, h);
    });
  }
}
