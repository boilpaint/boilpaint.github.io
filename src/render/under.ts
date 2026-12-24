import { apply } from '../model/geometry';
import { isPicture, type Layer, type PictureLayer } from '../model/types';
import type { Box } from './raster';
import { effectPad } from './shaders';

// What lies under a piece of the canvas.

const meet = (a: Box, b: Box): Box | null => {
  const c: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return c[2] > c[0] && c[3] > c[1] ? c : null;
};
const sizeOf = (b: Box): number => (b[2] - b[0]) * (b[3] - b[1]);

/** The part of a w x h canvas a picture or video can paint (its boil included). Pure. */
export function imageBounds(l: PictureLayer, w: number, h: number): Box | null {
  const pts = [apply(l.transform, 0, 0), apply(l.transform, l.w, 0), apply(l.transform, 0, l.h), apply(l.transform, l.w, l.h)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), pad = effectPad(l.boil);
  return meet([Math.floor(Math.min(...xs) - pad), Math.floor(Math.min(...ys) - pad), Math.ceil(Math.max(...xs) + pad), Math.ceil(Math.max(...ys) + pad)], [0, 0, w, h]);
}

/**
 * What Scissors in layer i cut through at box b: the picture or video lying there (the index of the nearest one under
 * them that fills most of b, or some of it), or else their own layer. What is under that shows. Pure.
 */
export function cutsTo(layers: readonly Layer[], i: number, b: Box, w: number, h: number): number {
  let some = i;
  for (let j = i - 1; j >= 0; j--) {
    const l = layers[j];
    if (!l.visible || l.opacity <= 0 || !isPicture(l)) continue;
    const at = imageBounds(l, w, h), hit = at && meet(at, b);
    if (!hit) continue;
    if (sizeOf(hit) >= sizeOf(b) / 2) return j;
    if (some === i) some = j;
  }
  return some;
}
