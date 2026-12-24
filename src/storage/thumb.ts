import { bakeShift, expandStickers } from '../model/sticker';
import { paperScale, paperTile } from '../render/paper';
import { atFrame, frameCount } from '../model/anim';
import { hasFx, isLookItem, plainItem, type Beat } from '../model/looks';
import { IDENTITY, isPicture, type DrawingLayer, type Item, type Mat2D, type PictureLayer, type Project } from '../model/types';
import { mergeLayout } from '../model/merge';
import { awaitLooks, hasLookItems, looksReady, paintItems, paintLayerLooks, type SmallLooks } from '../render/small';
import { GrowingPics, joins } from '../render/growing';
import { drawOp } from '../render/torn';
import { cutsTo } from '../render/under';
import type { AssetCache } from '../render/brushes';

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
/** Items at thumbnail size (a cut-out also remembers where it was cut from there). */
const small = (items: Item[], k: number): Item[] =>
  items.map((it) => ({ ...it, transform: scaled(it.transform, k), ...(isLookItem(it) ? { from: scaled(it.from ?? IDENTITY, k) } : {}) }));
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
    paintLayers(g, first, k, w, h, assets, false, beatOf(p, 0)); // an animation's thumbnail is its first frame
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

/** Small pictures of single layers for the timeline's frame pictures: by item list (or moved sticker piece), then by
 * picture size. They live as long as the items they show. */
const layerPics = new WeakMap<object, Map<string, OffscreenCanvas>>();
/** The same for lists that only gained strokes since: those are added to a copy of the picture they had. */
const grownLayers = new GrowingPics<OffscreenCanvas>(), grownCels = new GrowingPics<OffscreenCanvas>();
/** Two-tone pieces whose middle blends with what is under it (they must be painted straight onto the picture). */
const blends = (items: Item[]): boolean => items.some((it) => (it.kind === 'stroke' || it.kind === 'shape') && !!it.inside && it.inside.blend !== 'normal');

const copyOf = (c: OffscreenCanvas): OffscreenCanvas => {
  const out = new OffscreenCanvas(c.width, c.height);
  out.getContext('2d')!.drawImage(c, 0, 0);
  return out;
};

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
 * keep: keep a picture of each layer, so later pictures of frames sharing a layer (a still background, a sticker's
 * frame) only paint what changes (for the timeline, which paints every frame).
 */
export function paintLayers(g: OffscreenCanvasRenderingContext2D, view: Project, k: number, w: number, h: number, assets: AssetCache, keep = false, beat?: Beat): void {
  let layerCanvas: OffscreenCanvas | null = null;
  const size = `${k},${w},${h}`;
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
    if (keep && l0.kind === 'drawing' && l0.visible && l0.opacity > 0) {
      const hit = layerPics.get(l0.shift ? l0 : l0.items)?.get(size);
      if (hit) { g.save(); g.globalAlpha = l0.opacity; g.drawImage(hit, 0, 0); g.restore(); continue; }
    }
    const l = bakeShift(l0); // a sticker piece on a path
    if (!l.visible || l.opacity <= 0 || l.kind === 'sticker') continue; // stickers come expanded
    if (isPicture(l)) {
      paintPicture(g, l, k, l.opacity, assets);
      continue;
    }
    if (l.items.length === 0) continue;
    // Not kept: two-tone blends (they must reach the layers below) and fills whose picture is still loading.
    const keepKey: object | null = !keep || blends(l.items) || l.items.some((it) => it.kind === 'fill' && !assets.get(it.mask))
      ? null : l0.kind === 'drawing' && l0.shift ? l0 : l.items;
    const ops = mergeLayout(small(l.items, k));
    if (keepKey) {
      const c = new OffscreenCanvas(w, h);
      const cg = c.getContext('2d')!;
      const had = keepKey === l.items ? grownLayers.before(l.items, size) : null, go = had && !joins(l.items, had.from) ? had : null;
      if (go) cg.drawImage(go.pic, 0, 0);
      for (const op of go ? small(l.items.slice(go.from), k) : ops) drawOp(cg, op, assets);
      if (keepKey === l.items) grownLayers.keep(l.items, size, c);
      let m = layerPics.get(keepKey);
      if (!m) { m = new Map(); layerPics.set(keepKey, m); }
      if (m.size >= 2) m.delete(m.keys().next().value!); // the strip's and the gallery's sizes
      m.set(size, c);
      g.save(); g.globalAlpha = l.opacity; g.drawImage(c, 0, 0); g.restore();
      continue;
    }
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

/** A small see-through picture of one drawing, for its block in the timeline. Modifiers are outlines there: they have nothing under them. */
export function celThumb(p: Project, items: Item[], assets: AssetCache, longSide = 64): OffscreenCanvas {
  const k = Math.min(1, longSide / Math.max(p.width, p.height));
  const w = Math.max(1, Math.round(p.width * k)), h = Math.max(1, Math.round(p.height * k));
  const out = new OffscreenCanvas(w, h), g = out.getContext('2d')!, size = `${w}x${h}`, plain = (list: Item[]) => list.map((it) => (isLookItem(it) ? plainItem(it) : it));
  const had = grownCels.before(items, size);
  if (had && !joins(items, had.from)) {
    g.drawImage(had.pic, 0, 0);
    for (const it of small(plain(items.slice(had.from)), k)) drawOp(g, it, assets);
  } else {
    const layer: DrawingLayer = { id: 'cel', name: '', kind: 'drawing', visible: true, opacity: 1, items: plain(items) };
    paintLayers(g, { ...p, layers: [layer] }, k, w, h, assets);
  }
  if (!blends(items) && items.every((it) => it.kind !== 'fill' || !!assets.get(it.mask))) grownCels.keep(items, size, out);
  return out;
}

/** A small picture of animation frame f (long side `longSide` px) for the timeline. No paper, no boil. Null while a look in it is still being made ready. */
export function frameThumb(p: Project, f: number, assets: AssetCache, longSide = 96): OffscreenCanvas | null {
  const view = expandStickers(atFrame(p, f), f / (p.anim?.fps ?? 8));
  if (!looksReady(view)) return null;
  const k = Math.min(1, longSide / Math.max(p.width, p.height));
  const w = Math.max(1, Math.round(p.width * k)), h = Math.max(1, Math.round(p.height * k));
  const out = new OffscreenCanvas(w, h);
  const g = out.getContext('2d')!;
  g.fillStyle = p.background;
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'medium';
  paintLayers(g, view, k, w, h, assets, true, beatOf(p, f));
  return out;
}
