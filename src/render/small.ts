import { cutFrom, isLookItem, layerLooksAt, lookBeat, scaledLook, zoomAnchor, type Beat } from '../model/looks';
import { mergeLayout } from '../model/merge';
import { splitRuns, type LookOp } from '../model/runs';
import { isPicture, type Item, type Layer, type Look, type Project } from '../model/types';
import type { AssetCache } from './brushes';
import { drawLookMask } from './look-mask';
import { lookReady, paintLook } from './look-paint';
import { lookProgram } from './look-shaders';
import type { Box } from './raster';
import { BLEND_OPS, drawOp } from './torn';
import { imageBounds } from './under';

// Modifiers and layer looks on small pictures (samples, frames, the gallery), painted with Canvas 2D and one small
// WebGL canvas for the looks. Items come already scaled to the picture: a stroke's look scales with its transform.

type Ctx = OffscreenCanvasRenderingContext2D;

export interface SmallLooks {
  /** Px here per px of a 1920 px tall drawing. */
  k: number;
  /** The moment shown, for patterns that are laid again. */
  beat?: Beat;
  /** What shows through Scissors at this box (as big as the picture); without it, a window stays shut. */
  behind?: (box: Box) => OffscreenCanvas | null;
  /** The picture under the layer, when the layer is painted on a canvas of its own. */
  below?: OffscreenCanvas;
}

const FIRST: Beat = { cel: 0, count: 1, step: 0, steps: 1 };

let own: OffscreenCanvas | null = null;
/** An empty canvas of w x h, the same one each time. */
function blank(w: number, h: number): OffscreenCanvas {
  own ??= new OffscreenCanvas(w, h);
  if (own.width !== w || own.height !== h) { own.width = w; own.height = h; }
  const g = own.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  return own;
}

/** Whether a layer's items change the picture under them. */
export const hasLookItems = (items: readonly Item[]): boolean => items.some(isLookItem);

/** The looks it takes to paint a view, each style once. Pure. */
export function looksIn(view: Project): Look[] {
  const looks = new Map<string, Look>();
  const add = (l: Look) => { if (l.kind !== 'plain') looks.set(lookProgram(l), l); };
  for (const l of view.layers) {
    if (!l.visible || l.opacity <= 0) continue;
    if (l.kind === 'drawing') for (const it of l.items) if (isLookItem(it) && it.look) add(it.look);
    for (const fx of [l.fx, 'outer' in l ? l.outer : undefined]) for (const x of fx?.list ?? []) if (!x.off) add(x);
  }
  return [...looks.values()];
}
/** Whether a view can be painted small at once. If not, the looks it lacks are being made ready (the first time one is used). */
export const looksReady = (view: Project): boolean => looksIn(view).map(lookReady).every(Boolean);
/** A view without anything that changes a picture: to show until its looks are ready. Pure. */
export function withoutLooks(view: Project): Project {
  return { ...view, layers: view.layers.map((l) => ({ ...l, fx: undefined, ...('outer' in l ? { outer: undefined } : {}), ...(l.kind === 'drawing' ? { items: l.items.filter((it) => !isLookItem(it)) } : {}) }) as Layer) };
}
/** Waits until a view can be painted small, for a few seconds at most (after that, painting waits). */
export async function awaitLooks(view: Project): Promise<void> {
  for (let i = 0; i < 80 && !looksReady(view); i++) await new Promise((r) => setTimeout(r, 100));
}

/** One picture laid over another. */
function over(a: OffscreenCanvas, b: OffscreenCanvas): OffscreenCanvas {
  const c = new OffscreenCanvas(a.width, a.height), g = c.getContext('2d')!;
  g.drawImage(a, 0, 0);
  g.drawImage(b, 0, 0);
  return c;
}

/** Draws items straight onto the picture, bottom first: ink over it, and modifiers into it. An erase cuts the items only. */
export function paintItems(g: Ctx, items: Item[], assets: AssetCache, o: SmallLooks): void {
  if (!hasLookItems(items)) { for (const op of mergeLayout(items)) drawOp(g, op, assets); return; }
  const w = g.canvas.width, h = g.canvas.height;
  for (const run of splitRuns(items)) {
    if (!run.look) {
      const apart = !!run.blend || run.ops.some((op) => op.kind === 'erase' || (op.kind === 'fill' && op.effect));
      if (!apart) { for (const op of run.ops) drawOp(g, op, assets); continue; }
      const c = blank(w, h), cg = c.getContext('2d')!;
      for (const op of run.ops) drawOp(cg, op, assets);
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (run.blend) g.globalCompositeOperation = BLEND_OPS[run.blend];
      g.drawImage(c, 0, 0);
      g.restore();
      continue;
    }
    const op = run.ops[0] as LookOp, mask = drawLookMask(op, w, h, assets), it = op.members[0], look = run.look;
    if (!mask) continue;
    const under = look.kind === 'reveal' ? o.behind?.(mask.box) : o.below && over(o.below, g.canvas);
    if (look.kind === 'reveal' && !under) continue;
    paintLook(g, look, {
      k: o.k, lay: lookBeat(look.change, o.beat ?? FIRST), mask, opacity: run.opacity, ...(under ? { under } : {}),
      ...(look.kind === 'zoom' ? { anchor: zoomAnchor(it) } : {}), ...(look.kind === 'lift' ? { back: cutFrom(it) } : {}),
    });
  }
}

/** Puts a layer's own looks on the picture of it (their lengths scaled by `scale`). */
export function paintLayerLooks(g: Ctx, layer: Layer, scale: number, o: SmallLooks): void {
  const at = isPicture(layer) ? imageBounds(layer, g.canvas.width / scale, g.canvas.height / scale) : null;
  const area = at?.map((v) => v * scale) as Box | undefined;
  for (const p of layerLooksAt(layer, o.beat ?? FIRST)) paintLook(g, scaledLook(p.look, scale), { k: o.k, lay: p.seed, mix: p.mix, area });
}
