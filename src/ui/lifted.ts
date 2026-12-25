import { apply, itemBounds, mul } from '../model/geometry';
import { isLookItem } from '../model/looks';
import type { DrawItem, Mat2D, StrokeItem } from '../model/types';
import { drawItem, type AssetCache } from '../render/brushes';
import { isSlowBrush } from '../render/easel';
import { itemSpill } from '../render/torn';
import { MovingPicture } from './moving-picture';

type Ctx = OffscreenCanvasRenderingContext2D;

/** A piece as it is in the drawing: `pic` shows it from x, y on, in drawing pixels. `cut`: what is outside the page is missing. */
export interface Piece { pic: OffscreenCanvas | ImageBitmap; x: number; y: number; cut?: boolean }

/** Who has the pieces that take long to paint (paint, craft pieces, torn paper). */
export interface PieceHost {
  /** One as it was painted for the drawing, if that is still there. */
  finished(it: StrokeItem): Piece | null;
  /** All of one, painted beside the app. Null: the app has to do it. */
  whole(it: StrokeItem): Promise<Piece | null>;
  /** All of one, painted now. */
  paint(it: StrokeItem): Piece;
}

const letGo = ({ pic }: Piece): void => { if ('close' in pic) pic.close(); else pic.width = pic.height = 0; };

/** Pieces taken out of the drawing to be moved: they are drawn over it. */
export class Lifted {
  private picture = new MovingPicture((w, h) => new OffscreenCanvas(w, h));
  private pieces = new Map<StrokeItem, Piece>();
  private last: Mat2D | null = null;
  private over = false;

  /** `changed`: they have to be drawn again. */
  constructor(private items: DrawItem[], private assets: AssetCache, private host: PieceHost, private changed: () => void) {}

  /** Draws them through `to`. `held`: they are being moved, turned or resized. False: draw them again once nothing moves. */
  draw(ctx: Ctx, to: Mat2D, held: boolean): boolean {
    const resting = !held && (!this.last || to.every((v, i) => v === this.last![i]));
    this.last = to;
    return this.picture.draw(ctx, to, (t) => this.cover(t), (g, t) => this.paint(g, t), resting);
  }

  /** They are not drawn any more. */
  done(): void {
    this.over = true;
    this.picture.drop();
    for (const p of this.pieces.values()) letGo(p);
    this.pieces.clear();
  }

  private cover(to: Mat2D): [number, number, number, number] {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of this.items) {
      if (isLookItem(it)) continue; // a modifier stays in the picture
      const b = itemBounds(it), more = itemSpill(it, it), l = b.x - more, t = b.y - more, r = b.x + b.w + more, u = b.y + b.h + more;
      for (const [x, y] of [apply(to, l, t), apply(to, r, t), apply(to, r, u), apply(to, l, u)]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
    return x0 === Infinity ? [0, 0, 1, 1] : [x0, y0, x1, y1];
  }

  private paint(g: Ctx, to: Mat2D): void {
    for (const it of this.items) {
      if (it.kind === 'stroke' && !isLookItem(it) && isSlowBrush(it.brush)) {
        const p = this.piece(it);
        g.setTransform(...to);
        g.drawImage(p.pic, p.x, p.y);
        g.setTransform(1, 0, 0, 1, 0, 0);
      } else drawItem(g, { ...it, transform: mul(to, it.transform) }, this.assets); // (draws nothing for a modifier)
    }
  }

  private piece(it: StrokeItem): Piece {
    let p = this.pieces.get(it);
    if (p) return p;
    const had = this.host.finished(it);
    this.pieces.set(it, p = had ?? this.host.paint(it));
    if (had?.cut) {
      // It may be moved further onto the page: all of it is painted meanwhile.
      void this.host.whole(it).then((all) => {
        if (this.over) { if (all) letGo(all); return; }
        this.pieces.set(it, all ?? this.host.paint(it));
        letGo(had);
        this.picture.drop();
        this.changed();
      });
    }
    return p;
  }
}
