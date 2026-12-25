import { isMaterial } from '../model/mixed-media';
import type { RunOp } from '../model/runs';
import type { AssetCache } from './brushes';
import { opsBounds, type Box } from './raster';
import { drawOp, isTorn } from './torn';

/** Strokes merged into one shape are all painted again with each new one: from this many on, that takes long. */
const MANY = 6;

/** Brushes that take long to paint a stroke. */
export const isSlowBrush = (brush: string): boolean => isTorn(brush) || isMaterial(brush);

/** Whether an op takes so long to paint that it is better done beside the app (hand-worker.ts). Pure. */
export function isSlow(op: RunOp): boolean {
  switch (op.kind) {
    case 'part': return true;
    case 'merge': return op.members.length >= MANY || isSlowBrush(op.members[0].brush);
    case 'stroke': return isSlowBrush(op.brush);
    default: return false;
  }
}

/**
 * Where ops the graphics chip can't paint are painted, one at a time. It is as big as the drawing: paper and torn edges
 * keep their place on the page.
 */
export class Easel {
  private canvas: OffscreenCanvas | null = null;

  /**
   * Paints an op, finished, and says which box of the canvas it is in; null when nothing of it shows. An eraser (`cut`)
   * is painted as what it leaves.
   */
  paint(op: RunOp, cut: boolean, w: number, h: number, assets: AssetCache): { canvas: OffscreenCanvas; box: Box } | null {
    const box = op.kind === 'fill' && !assets.get(op.mask) ? null : opsBounds([op], w, h); // (a fill still loading shows nothing)
    if (!box) return null;
    if (this.canvas?.width !== w || this.canvas.height !== h) this.canvas = new OffscreenCanvas(w, h);
    const g = this.canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    const [x0, y0, x1, y1] = box;
    if (cut) g.fillRect(x0, y0, x1 - x0, y1 - y0); else g.clearRect(x0, y0, x1 - x0, y1 - y0);
    drawOp(g, op, assets);
    return { canvas: this.canvas, box };
  }
}
