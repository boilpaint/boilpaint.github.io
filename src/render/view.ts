/** Screen = rotate(rotation) · scale · canvas + (tx, ty). Screen units are the GL canvas's drawing-buffer pixels. */
export interface View { scale: number; tx: number; ty: number; rotation: number }

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

/** Fit the whole canvas inside the screen with `margin` px on the tighter axis, centered, unrotated. */
export function fitView(canvasW: number, canvasH: number, screenW: number, screenH: number, margin = 40): View {
  const s = Math.min((screenW - 2 * margin) / canvasW, (screenH - 2 * margin) / canvasH);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
  return { scale, tx: (screenW - canvasW * scale) / 2, ty: (screenH - canvasH * scale) / 2, rotation: 0 };
}

export interface Edges { l: number; t: number; r: number; b: number }

/**
 * The biggest fit in `area` that keeps `margin` from every block (the top bar's two panels): over the whole area, in the
 * gap between the blocks, or under them; centered in the one it takes. All in the same px.
 */
export function fitClear(canvasW: number, canvasH: number, area: Edges, blocks: readonly Edges[], margin: number): View {
  const mid = (area.l + area.r) / 2, onLeft = (b: Edges) => (b.l + b.r) / 2 < mid;
  const gap = { ...area, l: Math.max(area.l, ...blocks.filter(onLeft).map((b) => b.r)), r: Math.min(area.r, ...blocks.filter((b) => !onLeft(b)).map((b) => b.l)) };
  const under = { ...area, t: Math.max(area.t, ...blocks.map((b) => b.b)) };
  const inside = (a: Edges): View => { const v = fitView(canvasW, canvasH, a.r - a.l, a.b - a.t, margin); return { ...v, tx: v.tx + a.l, ty: v.ty + a.t }; };
  const m = margin - 0.01; // a hair less, for rounding
  const clear = (v: View) => blocks.every((b) => v.tx >= b.r + m || v.tx + canvasW * v.scale <= b.l - m || v.ty >= b.b + m || v.ty + canvasH * v.scale <= b.t - m);
  let best = inside(under);
  for (const v of [inside(gap), inside(area)]) if (v.scale >= best.scale && clear(v)) best = v;
  return best;
}

export function canvasToScreen(v: View, x: number, y: number): [number, number] {
  const c = Math.cos(v.rotation) * v.scale, s = Math.sin(v.rotation) * v.scale;
  return [c * x - s * y + v.tx, s * x + c * y + v.ty];
}

export function screenToCanvas(v: View, x: number, y: number): [number, number] {
  const dx = x - v.tx, dy = y - v.ty;
  const c = Math.cos(v.rotation) / v.scale, s = Math.sin(v.rotation) / v.scale;
  return [c * dx + s * dy, -s * dx + c * dy];
}

/** Multiply the scale by `factor` (clamped 0.1..8) keeping screen point (sx, sy) over the same canvas point. */
export function zoomAround(v: View, factor: number, sx: number, sy: number): View {
  const [cx, cy] = screenToCanvas(v, sx, sy);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const next: View = { scale, tx: 0, ty: 0, rotation: v.rotation };
  const [px, py] = canvasToScreen(next, cx, cy);
  next.tx = sx - px;
  next.ty = sy - py;
  return next;
}
