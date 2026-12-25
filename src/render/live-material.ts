import { strokeSpill } from '../model/mixed-media';
import type { Mat2D, StrokeItem } from '../model/types';
import { drawItem, type AssetCache } from './brushes';
import { live } from './mixed';
import type { Box } from './raster';

/**
 * A stroke of a craft material under the pen. A piece or a dab of paint depends on what is around it, so nothing can be
 * added on top. But only the last bit of the stroke still changes: that part of the screen is painted again each time.
 */
export class LiveMaterial {
  private tail: { from: number; ahead: number[] } = { from: 0, ahead: [] }; // what was painted last that may still change
  private key = '';

  /** `look.points` is read live: the caller keeps appending to it. */
  constructor(private look: StrokeItem, private assets: AssetCache) {}

  /**
   * Paints what changed since the last time, seen through `vm`, and says which box of the canvas that is: there, all of
   * the stroke is new. `ahead`: where the pen is expected next. (Another view or size: all of it.)
   */
  paint(g: OffscreenCanvasRenderingContext2D, vm: Mat2D, ahead: number[]): Box | null {
    const L = this.look, pts = L.points, n = pts.length / 2, W = g.canvas.width, H = g.canvas.height;
    if (!n) return null;
    const key = `${W}x${H}:${vm.join()}`;
    if (key !== this.key) { this.key = key; this.tail = { from: 0, ahead: [] }; }
    let from = n - 1;
    for (let len = 0; from > 0 && len < L.size * 1.8; from--) len += Math.hypot(pts[from * 2] - pts[from * 2 - 2], pts[from * 2 + 1] - pts[from * 2 - 1]);
    const moving = pts.slice(Math.min(from, this.tail.from) * 2).concat(this.tail.ahead, ahead);
    this.tail = { from, ahead: ahead.slice() };
    const pad = (L.size / 2 + strokeSpill(L.brush, L.size, pts)) * Math.hypot(vm[0], vm[1]) + 3;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < moving.length; i += 2) {
      const x = vm[0] * moving[i] + vm[2] * moving[i + 1] + vm[4], y = vm[1] * moving[i] + vm[3] * moving[i + 1] + vm[5];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const box: Box = [Math.max(0, Math.floor(x0 - pad)), Math.max(0, Math.floor(y0 - pad)), Math.min(W, Math.ceil(x1 + pad)), Math.min(H, Math.ceil(y1 + pad))];
    if (!(box[2] > box[0] && box[3] > box[1])) return null;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    g.beginPath();
    g.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    g.clip();
    live.on = true; live.from = 0; live.area = box;
    try { drawItem(g, { ...L, points: pts.concat(ahead), transform: vm }, this.assets); } finally { live.on = false; live.area = null; }
    g.restore();
    return box;
  }
}
