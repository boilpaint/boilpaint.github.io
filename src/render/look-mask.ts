import type { LookOp } from '../model/runs';
import type { AssetCache } from './brushes';
import type { Box } from './raster';
import { can, canvasPts, cut, dropCans, fillWith, scaleOf, sweep, tear, tornParams } from './tear';

// The two halves of a modifier stroke that are drawn like any other paper: the mask that says where the picture changes
// (white on clear) and the rim around it. Both are worked out on a sheet just big enough for them.

type Ctx = OffscreenCanvasRenderingContext2D;
/** A picture of part of the canvas: `box` is where it goes (it may start off the canvas). */
export interface Sheet { canvas: OffscreenCanvas; box: Box }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const PAPER = '#fbf8ef';

/** How a modifier's edge is made, in canvas px: how wide its white rim is, how soft or rough it ends, how far its shadow falls. Pure. */
export function edgeOf(op: Pick<LookOp, 'members' | 'look' | 'edge'>): { band: number; blur: number; rough: number; depth: number } {
  const m = op.members[0], sc = scaleOf(m.transform), px = m.size * sc;
  const own = op.look.kind === 'lift' || op.look.kind === 'reveal'; // their shadow has a setting
  const depth = own ? op.look.size : clamp(px * 0.07, 1.5, 12);
  switch (op.edge) {
    case 'white': return { band: clamp(px * 0.12, 3, 40), blur: 0, rough: 0, depth };
    case 'torn': return { band: clamp(px * 0.11, 2.5, 30), blur: 0, rough: tornParams(m.size, sc).rough, depth };
    case 'soft': return { band: 0, blur: clamp(px * 0.25, 3, 80), rough: 0, depth: 0 };
    default: return { band: 0, blur: 0, rough: 0, depth: own ? depth : 0 };
  }
}

/** Room a modifier needs around its strokes. Pure. */
export function lookSpill(op: Pick<LookOp, 'members' | 'look' | 'edge'>): number {
  const e = edgeOf(op);
  return Math.ceil(e.band * 2 + e.blur + e.rough * 2 + e.depth * 2.4) + 4;
}

/** Scratch canvases exactly as big as asked (they are uploaded whole). */
const sheets = new Map<string, OffscreenCanvas>();
function sheet(name: string, w: number, h: number): OffscreenCanvas {
  let c = sheets.get(name);
  if (!c) { c = new OffscreenCanvas(w, h); sheets.set(name, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else {
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.filter = 'none';
    g.clearRect(0, 0, w, h);
  }
  return c;
}

/** The part of the canvas (and `margin` px around it) the modifier can paint. */
function area(op: LookOp, w: number, h: number, margin: number): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of op.members) {
    const r = m.closed ? 0 : (m.size * scaleOf(m.transform)) / 2, p = canvasPts(m);
    for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i] - r); y0 = Math.min(y0, p[i + 1] - r); x1 = Math.max(x1, p[i] + r); y1 = Math.max(y1, p[i + 1] + r); }
  }
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  const pad = lookSpill(op);
  const b: Box = [Math.max(-margin, Math.floor(x0 - pad)), Math.max(-margin, Math.floor(y0 - pad)), Math.min(w + margin, Math.ceil(x1 + pad)), Math.min(h + margin, Math.ceil(y1 + pad))];
  return b[2] > b[0] && b[3] > b[1] && (b[2] - b[0]) * (b[3] - b[1]) <= 24e6 ? b : null;
}

const seedOf = (op: LookOp) => op.members[0].seed >>> 0;
/** How much bigger the scratch sheets are all round, so a blur at the edge of the result sees what lies past it. */
const bleedOf = (e: ReturnType<typeof edgeOf>) => Math.ceil(Math.max(e.blur * 1.1, e.rough * 2.5, e.band * 2, e.depth * 1.5)) + 2;

/** Where the modifier's look shows, white with alpha, into `out` (as big as `box`). */
function paintMask(out: OffscreenCanvas, op: LookOp, box: Box, assets: AssetCache): void {
  const e = edgeOf(op), g = out.getContext('2d')!, B = bleedOf(e);
  const ox = box[0] - B, oy = box[1] - B, W = out.width + B * 2, H = out.height + B * 2;
  if (op.edge === 'soft') {
    const raw = can('look-raw', W, H), in_ = Math.min(e.blur * 0.5, op.members[0].size * scaleOf(op.members[0].transform) * 0.3);
    sweep(raw.getContext('2d')!, op.members, op.cuts, ox, oy, in_, assets, in_);
    g.filter = `blur(${e.blur * 0.36}px)`;
    g.drawImage(raw, 0, 0, W, H, -B, -B, W, H);
    g.filter = 'none';
  } else if (op.edge === 'torn') {
    const raw = can('look-raw', W, H), torn = can('look-torn', W, H);
    sweep(raw.getContext('2d')!, op.members, op.cuts, ox, oy, 0, assets);
    tear([{ of: raw, blur: e.rough }], W, H, ox, oy, [{ from: 0, to: torn, amp: 0.6, seed: seedOf(op), at: 0.4 }]); // a little past the rim's inner edge, so nothing shows between
    g.drawImage(torn, 0, 0, W, H, -B, -B, W, H);
  } else sweep(g, op.members, op.cuts, box[0], box[1], 0, assets);
}

/** A modifier's area on a sheet of its own (reused by the next call), or null when nothing of it is near the canvas. */
export function drawLookMask(op: LookOp, w: number, h: number, assets: AssetCache, margin = 0): Sheet | null {
  const box = area(op, w, h, margin);
  if (!box) return null;
  const W = box[2] - box[0], H = box[3] - box[1], canvas = sheet('mask', W, H);
  paintMask(canvas, op, box, assets);
  dropCans(W * H);
  return { canvas, box };
}

/**
 * What is drawn around it: a white or torn edge on the outside, and a shadow. A piece lying on the page throws its shadow
 * down and to the right; through a hole (Scissors) the top sheet's shadow falls on what shows inside.
 */
export function lookRim(op: LookOp, w: number, h: number, assets: AssetCache, margin = 0): Sheet | null {
  const box = area(op, w, h, margin);
  if (!box) return null;
  const e = edgeOf(op), seed = seedOf(op), B = bleedOf(e);
  const ox = box[0] - B, oy = box[1] - B, W = box[2] - box[0] + B * 2, H = box[3] - box[1] + B * 2;
  const canvas = sheet('rim', W - B * 2, H - B * 2), o = canvas.getContext('2d')!;
  o.setTransform(1, 0, 0, 1, -B, -B);
  // `whole`: the piece with its rim; `inner`: what the rim leaves open.
  const whole = can('look-whole', W, H), inner = can('look-inner', W, H);
  if (op.edge === 'torn') {
    const a = can('look-raw', W, H), b = can('look-raw-inner', W, H);
    sweep(a.getContext('2d')!, op.members, op.cuts, ox, oy, -e.band, assets, -e.band);
    sweep(b.getContext('2d')!, op.members, op.cuts, ox, oy, 0, assets);
    tear([{ of: a, blur: Math.max(1.5, e.band * 0.75) }, { of: b, blur: e.rough }], W, H, ox, oy, [
      { from: 0, to: whole, amp: 0.6, seed: seed + 5, at: 0.5 }, { from: 1, to: inner, amp: 0.6, seed, at: 0.52 },
    ]);
    cut(whole, inner, 'source-over'); // never narrower than what it frames
  } else {
    sweep(whole.getContext('2d')!, op.members, op.cuts, ox, oy, -e.band, assets, -e.band);
    if (e.band) sweep(inner.getContext('2d')!, op.members, op.cuts, ox, oy, 0.8, assets, 0.8); // the rim tucks under by a hair
  }
  const dx = e.depth * 0.32, dy = e.depth * 0.55, hole = op.look.kind === 'reveal';
  if (e.depth > 0) {
    const sh = can('look-shadow', W, H), sg = sh.getContext('2d')!;
    if (hole) {
      const open = e.band ? inner : whole, lid = can('look-lid', W, H), lg = lid.getContext('2d')!;
      lg.fillStyle = '#000';
      lg.fillRect(0, 0, W, H);
      cut(lid, open, 'destination-out', dx * 1.4, dy * 1.4);
      sg.filter = `blur(${Math.max(0.6, e.depth * 0.45)}px)`;
      sg.drawImage(lid, 0, 0);
      sg.filter = 'none';
      cut(sh, open, 'destination-in');
    } else {
      sg.filter = `blur(${Math.max(0.6, e.depth * 0.5)}px)`;
      sg.drawImage(whole, dx, dy);
      sg.filter = 'none';
      fillWith(sh, W, H, '#000');
      cut(sh, whole, 'destination-out');
    }
    o.globalAlpha = hole ? 0.62 : 0.4;
    o.drawImage(sh, 0, 0);
    o.globalAlpha = 1;
  }
  if (e.band) {
    cut(whole, inner, 'destination-out');
    fillWith(whole, W, H, PAPER);
    o.drawImage(whole, 0, 0);
  }
  dropCans(W * H);
  return { canvas, box };
}

/** The rim straight onto a drawing (a canvas-sized context, whatever its transform). */
export function drawLookRim(ctx: Ctx, op: LookOp, assets: AssetCache): void {
  const s = lookRim(op, ctx.canvas.width, ctx.canvas.height, assets);
  if (!s) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = op.members[0].opacity;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(s.canvas, s.box[0], s.box[1]);
  ctx.restore();
}
