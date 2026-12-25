import { invert, mul } from '../model/geometry';
import type { Mat2D } from '../model/types';

type Ctx = OffscreenCanvasRenderingContext2D;
/** Where a picture lies on the screen, on whole pixels. `k`: how big it is painted: 1, or less when it would be huge. */
export interface Frame { x: number; y: number; w: number; h: number; k: number }

const MOST_SIDE = 4096, MOST_PX = 8e6;

/** The picture of what covers `box` (left, top, right, bottom, in screen pixels). */
export function frameFor([x0, y0, x1, y1]: readonly [number, number, number, number]): Frame {
  const x = Math.floor(x0), y = Math.floor(y0), w = Math.max(1, Math.ceil(x1) - x), h = Math.max(1, Math.ceil(y1) - y);
  const k = Math.min(1, MOST_SIDE / w, MOST_SIDE / h, Math.sqrt(MOST_PX / (w * h)));
  return { x, y, w: Math.min(MOST_SIDE, Math.ceil(w * k)), h: Math.min(MOST_SIDE, Math.ceil(h * k)), k };
}

/** How to draw a picture that was painted through `made` (drawing to screen) when `now` holds: moved, it stays on whole pixels, so it stays sharp. */
export function placeAt(now: Mat2D, made: Mat2D, f: Frame): { m: Mat2D; sharp: boolean } {
  const s = 1 / f.k, moved = [0, 1, 2, 3].every((i) => Math.abs(now[i] - made[i]) < 1e-6);
  if (moved) return { m: [s, 0, 0, s, f.x + Math.round(now[4] - made[4]), f.y + Math.round(now[5] - made[5])], sharp: true };
  return { m: mul(mul(now, invert(made)), [s, 0, 0, s, f.x, f.y]), sharp: false };
}

/**
 * Selected pieces as one picture, as big as they are on the screen: painting hundreds of lines again for every move of
 * the pen is what made moving them lag. The picture goes along when they are moved. While they are turned, resized or
 * zoomed it is stretched, and once that rests they are painted again.
 */
export class MovingPicture {
  private pic: { canvas: OffscreenCanvas; frame: Frame; made: Mat2D } | null = null;

  constructor(private canvas: (w: number, h: number) => OffscreenCanvas) {}

  /**
   * Draws them through `to`. `box`: what they cover then; `paint`: paints them; `resting`: nothing moves, so they have to
   * be sharp. Returns whether they are.
   */
  draw(ctx: Ctx, to: Mat2D, box: (to: Mat2D) => [number, number, number, number], paint: (g: Ctx, to: Mat2D) => void, resting: boolean): boolean {
    let at = this.pic && placeAt(to, this.pic.made, this.pic.frame);
    if (!at || (resting && !at.sharp)) {
      const frame = frameFor(box(to)), canvas = this.canvas(frame.w, frame.h);
      paint(canvas.getContext('2d')!, mul([frame.k, 0, 0, frame.k, -frame.x * frame.k, -frame.y * frame.k], to));
      this.pic = { canvas, frame, made: to };
      at = placeAt(to, to, frame);
    }
    const { canvas, frame } = this.pic!;
    if (resting && frame.k < 1) { paint(ctx, to); return true; }
    ctx.setTransform(...at.m);
    ctx.drawImage(canvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return at.sharp && frame.k === 1;
  }

  /** The pieces are other ones, or look different: they are painted anew. */
  drop(): void {
    if (this.pic) this.pic.canvas.width = this.pic.canvas.height = 0; // its memory goes at once
    this.pic = null;
  }
}
