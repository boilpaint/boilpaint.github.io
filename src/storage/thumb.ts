import { bakeShift, expandStickers } from '../model/sticker';
import { paperScale, paperTile } from '../render/paper';
import { atFrame, frameCount } from '../model/anim';
import { hasFx, isLookItem, plainItem, type Beat } from '../model/looks';
import { isPicture, type DrawingLayer, type Item, type Mat2D, type PictureLayer, type Project, type StrokeItem } from '../model/types';
import { mergeLayout } from '../model/merge';
import { awaitLooks, hasLookItems, looksReady, paintItems, paintLayerLooks, type SmallLooks } from '../render/small';
import { ListPics } from '../render/list-pics';
import { smallItem } from '../render/small-items';
import { drawOp } from '../render/torn';
import { cutsTo } from '../render/under';
import { sketch, type AssetCache } from '../render/brushes';

export const THUMB_LONG_SIDE = 256;
/** Idle thumbnails wait for this long without pen or touch activity... */
export const THUMB_IDLE_MS = 3000;
/** ...and come at most this often. */
export const THUMB_MIN_GAP_MS = 30000;

/** Thumbnail size for a w×h canvas: at most THUMB_LONG_SIDE on the long side, never upscaled. */
export function thumbSize(w: number, h: number): { w: number; h: number; k: number } {
  const k = Math.min(1, THUMB_LONG_SIDE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), k };
}

/** Whether to make an idle thumbnail now. Pure. */
export function idleThumbDue(s: { dirty: boolean; now: number; lastActivity: number; thumbAt: number }): boolean {
  return s.dirty && s.now - s.lastActivity >= THUMB_IDLE_MS && s.now - s.thumbAt >= THUMB_MIN_GAP_MS;
}

const scaled = (m: Mat2D, k: number): Mat2D => [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k];
const small = (items: readonly Item[], k: number): Item[] => items.map((it) => smallItem(it, k));
/** Animation frame f with its first boil step, for looks that change. */
const beatOf = (p: Project, f: number): Beat => ({ cel: f, count: frameCount(p), step: 0, steps: Math.max(1, Math.floor(p.timing.frames)) });

/**
 * A small still of the project (no boil) as a PNG, drawn with Canvas 2D straight from the items at thumbnail size:
 * no GL context, no full-size rasters. Each drawing layer is drawn on its own canvas first so its eraser strokes
 * only cut that layer, then composited with the layer's opacity.
 */
export async function makeThumb(p: Project, assets: AssetCache): Promise<Blob | undefined> {
  try {
    const { w, h, k } = thumbSize(p.width, p.height);
    const out = new OffscreenCanvas(w, h);
    const g = out.getContext('2d')!;
    g.fillStyle = p.background;
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    const first = expandStickers(atFrame(p, 0), 0);
    // Video frames are decoded on demand: make sure the first one is loaded, or the thumbnail goes without the footage.
    const pics = first.layers.filter((l) => l.visible && isPicture(l) && !assets.get(l.asset)).map((l) => (l as { asset: string }).asset);
    if (pics.length) await assets.ensure?.(pics);
    await awaitLooks(first);
    await paintAhead(first, k, w, h, assets);
    paintLayers(g, first, k, w, h, assets, true, beatOf(p, 0)); // an animation's thumbnail is its first frame
    if (p.paper && p.paper.strength > 0) {
      try {
        const pat = g.createPattern(paperTile(p.paper.type), 'repeat');
        if (pat) {
          const s = k * paperScale(p.width, p.height);
          pat.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.globalCompositeOperation = 'multiply';
          g.globalAlpha = Math.min(100, p.paper.strength) / 100;
          g.fillStyle = pat;
          g.fillRect(0, 0, w, h);
        }
      } catch { /* the thumbnail just goes without paper */ }
    }
    return await out.convertToBlob({ type: 'image/png' });
  } catch (e) {
    console.error('thumbnail failed', e);
    return undefined;
  }
}

const copyOf = (c: OffscreenCanvas): OffscreenCanvas => {
  const out = new OffscreenCanvas(c.width, c.height);
  out.getContext('2d')!.drawImage(c, 0, 0);
  return out;
};

type Pics = ListPics<OffscreenCanvas, AssetCache>;
const outlines = new WeakMap<StrokeItem, StrokeItem>();
/** A modifier as an outline: a drawing's own picture has nothing under it to change. */
function outline(it: StrokeItem): StrokeItem {
  let hit = outlines.get(it);
  if (!hit) { hit = plainItem(it, it.color, 90); outlines.set(it, hit); }
  return hit;
}
const bySize = new Map<string, Pics>();
/** See-through pictures of drawings, w x h and `k` times the size of the project they are in. */
function picsAt(k: number, w: number, h: number): Pics {
  const size = `${k},${w},${h}`;
  let hit = bySize.get(size);
  if (hit) return hit;
  if (bySize.size > 3) bySize.delete(bySize.keys().next().value!); // those of drawings open before
  hit = new ListPics({
    ops: (items) => mergeLayout(small(items.map((it) => (isLookItem(it) ? outline(it) : it)), k)),
    blank: () => new OffscreenCanvas(w, h),
    copy: copyOf,
    draw: (c, op, assets) => {
      sketch.on = true;
      try { drawOp(c.getContext('2d')!, op, assets); } finally { sketch.on = false; }
      return op.kind !== 'fill' || !!assets.get(op.mask);
    },
  });
  bySize.set(size, hit);
  return hit;
}
/** Whether a layer can be shown as the picture of its drawing: no effects, and no two-tone pieces whose middle blends with what is under it. */
const asPicture = (l: Project['layers'][number]): l is DrawingLayer => l.kind === 'drawing' && !hasFx(l)
  && !l.items.some((it) => isLookItem(it) || ((it.kind === 'stroke' || it.kind === 'shape') && !!it.inside && it.inside.blend !== 'normal'));

const SLICE_MS = 8;
/** Lets the pen, the screen and everything else have a turn (timers are held up while the app is hidden, but then nothing else wants one). */
const pause = (): Promise<void> | void => (document.hidden ? undefined : new Promise((r) => setTimeout(r, 0)));
/** Paints the pictures a view is made of a bit at a time. */
async function paintAhead(view: Project, k: number, w: number, h: number, assets: AssetCache): Promise<void> {
  const pics = picsAt(k, w, h);
  for (const l0 of view.layers) {
    if (!l0.visible || !asPicture(l0)) continue;
    const { items } = bakeShift(l0);
    for (let t = performance.now(); !pics.of(items, assets, () => performance.now() - t < SLICE_MS); t = performance.now()) await pause();
  }
}

/** The long side of the picture of a drawing that layers, frames and the timeline all show. */
const SHARED = 96;
export const sharedSize = (p: { width: number; height: number }): { k: number; w: number; h: number } => {
  const k = Math.min(1, SHARED / Math.max(p.width, p.height));
  return { k, w: Math.max(1, Math.round(p.width * k)), h: Math.max(1, Math.round(p.height * k)) };
};
/** The small picture of a drawing in project p; null while it isn't painted. */
export function drawingPic(p: Project, items: Item[]): OffscreenCanvas | null {
  const { k, w, h } = sharedSize(p);
  return picsAt(k, w, h).peek(items);
}
/** Paints it, or goes on with it: true once it is finished. `more` is asked after each stroke: once it says no, painting stops. */
export function paintDrawingPic(p: Project, items: Item[], assets: AssetCache, more?: () => boolean): boolean {
  const { k, w, h } = sharedSize(p);
  return !!picsAt(k, w, h).of(items, assets, more);
}

function paintPicture(g: OffscreenCanvasRenderingContext2D, l: PictureLayer, k: number, opacity: number, assets: AssetCache): void {
  const bmp = assets.get(l.asset);
  if (!bmp) return;
  g.save();
  g.globalAlpha = opacity;
  const t = scaled(l.transform, k);
  g.setTransform(t[0], t[1], t[2], t[3], t[4], t[5]);
  g.drawImage(bmp, 0, 0, l.w, l.h);
  g.restore();
}

/** A layer with effects on it, or with modifiers among its strokes. */
function paintChanged(g: OffscreenCanvasRenderingContext2D, l: Project['layers'][number], k: number, assets: AssetCache, o: SmallLooks): void {
  if (l.kind === 'sticker') return; // stickers come expanded
  if (hasFx(l)) { // worked out on its own, then laid into the picture
    const own = new OffscreenCanvas(g.canvas.width, g.canvas.height), og = own.getContext('2d')!;
    og.imageSmoothingQuality = g.imageSmoothingQuality;
    if (isPicture(l)) paintPicture(og, l, k, 1, assets); else paintItems(og, small(l.items, k), assets, { ...o, below: g.canvas });
    paintLayerLooks(og, l, k, o);
    g.save();
    g.globalAlpha = l.opacity;
    g.drawImage(own, 0, 0);
    g.restore();
    return;
  }
  if (l.kind !== 'drawing') return;
  const was = l.opacity < 1 ? copyOf(g.canvas) : null;
  paintItems(g, small(l.items, k), assets, o);
  if (!was) return;
  const now = copyOf(g.canvas); // see-through: the picture from before shows again by as much
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'copy';
  g.globalAlpha = 1 - l.opacity;
  g.drawImage(was, 0, 0);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = l.opacity;
  g.drawImage(now, 0, 0);
  g.restore();
}

/**
 * Draws a frame view's layers small onto g (k = thumbnail scale). Pictures not loaded yet are left out.
 * keep: keep a picture of each layer's drawing, so that later ones, and pictures of frames that share a layer (a still
 * background, a sticker's frame), only paint what is new.
 */
export function paintLayers(g: OffscreenCanvasRenderingContext2D, view: Project, k: number, w: number, h: number, assets: AssetCache, keep = false, beat?: Beat): void {
  let layerCanvas: OffscreenCanvas | null = null;
  // Scissors show what is under a picture (or under their own layer), so that is kept as the picture is built up.
  const opens = view.layers.map((l) => l.kind === 'drawing' && l.visible && l.opacity > 0 && l.items.some((it) => it.kind === 'stroke' && it.look?.kind === 'reveal'));
  const last = opens.lastIndexOf(true), before = new Map<number, OffscreenCanvas>();
  for (const [i, l0] of view.layers.entries()) {
    if (i <= last && (opens[i] || isPicture(l0))) before.set(i, copyOf(g.canvas));
    if (hasFx(l0) || (l0.kind === 'drawing' && hasLookItems(l0.items))) {
      if (!l0.visible || l0.opacity <= 0) continue;
      paintChanged(g, bakeShift(l0), k, assets, {
        k: Math.max(w, h) / 1920, ...(beat ? { beat } : {}),
        behind: (b) => before.get(cutsTo(view.layers, i, [b[0] / k, b[1] / k, b[2] / k, b[3] / k], w / k, h / k)) ?? null,
      });
      continue;
    }
    const l = bakeShift(l0); // a sticker piece on a path
    if (!l.visible || l.opacity <= 0 || l.kind === 'sticker') continue; // stickers come expanded
    if (isPicture(l)) {
      paintPicture(g, l, k, l.opacity, assets);
      continue;
    }
    if (l.items.length === 0) continue;
    if (keep && asPicture(l)) {
      g.save();
      g.globalAlpha = l.opacity;
      g.drawImage(picsAt(k, w, h).of(l.items, assets)!, 0, 0);
      g.restore();
      continue;
    }
    const ops = mergeLayout(small(l.items, k));
    // Straight onto the picture (so a two-tone blend reaches the layers below, as on the canvas) only when nothing in
    // the layer cuts: an eraser or an effect fill drawn there would cut the layers below and the paper too.
    const cuts = l.items.some((it) => it.kind === 'erase' || (it.kind === 'fill' && it.effect));
    if (l.opacity >= 1 && !cuts) { for (const op of ops) drawOp(g, op, assets); continue; }
    layerCanvas ??= new OffscreenCanvas(w, h);
    const lg = layerCanvas.getContext('2d')!;
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, w, h);
    for (const op of ops) drawOp(lg, op, assets);
    g.save();
    g.globalAlpha = l.opacity;
    g.drawImage(layerCanvas, 0, 0);
    g.restore();
  }
}

/** A small picture of animation frame f (long side `longSide` px) for the timeline. No paper, no boil. Null while a look in it is still being made ready. */
export function frameThumb(p: Project, f: number, assets: AssetCache): OffscreenCanvas | null {
  const view = expandStickers(atFrame(p, f), f / (p.anim?.fps ?? 8));
  if (!looksReady(view)) return null;
  const { k, w, h } = sharedSize(p), out = new OffscreenCanvas(w, h), g = out.getContext('2d')!;
  g.fillStyle = p.background;
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'medium';
  paintLayers(g, view, k, w, h, assets, true, beatOf(p, f));
  return out;
}
