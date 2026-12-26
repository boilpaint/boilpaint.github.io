import { mulberry32 } from '../model/rng';
import type { BrushId, StrokeItem } from '../model/types';
import { deviceBounds, grainTile, hasPress, makeTile, pointsBounds, pressurePath, scratch, strokePath, type Bounds, type Ctx, type Press } from './brushes';
import { Gouges } from './gouges';
import { frill } from './stain';
import { Streaks, type StreakKind } from './streaks';
import { TOOTH, tooth, waxParts } from './tooth';

/**
 * Brushes that are one line: first its shape is painted, in one color, and then the look is made from the shape. A look
 * only depends on what the shape is like nearby, so while a stroke is drawn just the part around the pen is made again,
 * and it looks as it will when it is done (ui/live-shape.ts).
 */

/** A picture with its corner at x, y. */
export interface Pic { c: OffscreenCanvas; x: number; y: number; w: number; h: number }

export interface Drawn {
  color: string;
  size: number;
  seed: number;
  /** From drawing px to where it is painted, and how much that enlarges. */
  m: DOMMatrix;
  k: number;
  /** From the finished drawing's px to where it is painted: patterns belong to the paper. */
  paper: DOMMatrix;
  /** What lies along the line. */
  marks: Gouges | Streaks | null;
}

export interface ShapeLook {
  /** How wide the line is, in parts of the brush's size. */
  wide?: number;
  /** How far from a change in the line its look can change, in parts of the brush's size. */
  reach?: number;
  /** How strong all of it is put down. */
  strength?: number;
  /** Makes the look of box b out of the shape, onto what is clear so far. Not there: the shape as it is. */
  paint?(o: Ctx, s: Pic, b: Bounds, d: Drawn): void;
  /** What comes when the pen lifts, as it takes the whole line. */
  dry?(o: Ctx, s: Pic, b: Bounds, pts: number[], d: Drawn): void;
}

/** An empty canvas for box b. What is drawn on it keeps its coordinates; nothing gets past the box. */
export function layer(name: string, b: Bounds): { g: Ctx; pic: Pic } {
  const [x, y] = b, w = b[2] - x, h = b[3] - y, c = scratch(name, w, h), g = c.getContext('2d')!;
  g.restore(); // the clip from last time
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.imageSmoothingEnabled = true;
  g.clearRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.translate(-x, -y);
  return { g, pic: { c, x, y, w, h } };
}

export function put(o: Ctx, p: Pic, op: GlobalCompositeOperation = 'source-over', alpha = 1, dx = 0, dy = 0): void {
  o.globalCompositeOperation = op;
  o.globalAlpha = alpha;
  o.drawImage(p.c, 0, 0, p.w, p.h, p.x + dx, p.y + dy, p.w, p.h);
}

const patterns = new Map<OffscreenCanvas, CanvasPattern>();
/** Lays a pattern over box b, from a place that goes with the seed. */
function pattern(o: Ctx, t: OffscreenCanvas, b: Bounds, d: Drawn, op: GlobalCompositeOperation, alpha = 1): void {
  let pat = patterns.get(t);
  if (!pat) patterns.set(t, (pat = o.createPattern(t, 'repeat')!));
  const rnd = mulberry32(d.seed);
  pat.setTransform(d.paper.translate(Math.floor(rnd() * t.width), Math.floor(rnd() * t.height)));
  o.globalCompositeOperation = op;
  o.globalAlpha = alpha;
  o.fillStyle = pat;
  o.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
}

/**
 * Lays a softened copy of the shape over box b, blurred by about `px`. It is made small, in halves, and then big again
 * (the graphics chip does that fast; a canvas blur runs in software), in cells that start at the canvas's corner: so it
 * comes out the same whichever box is asked for.
 */
function soften(o: Ctx, s: Pic, b: Bounds, px: number, op: GlobalCompositeOperation = 'source-over', alpha = 1): void {
  const cell = px * 1.3;
  if (cell < 1.4) { put(o, s, op, alpha); return; }
  const halves = Math.floor(Math.log2(cell)), first = cell / 2 ** halves;
  const i = Math.floor(b[0] / cell) - 2, j = Math.floor(b[1] / cell) - 2, cols = Math.ceil(b[2] / cell) + 2 - i, rows = Math.ceil(b[3] / cell) + 2 - j;
  let w = cols * 2 ** halves, h = rows * 2 ** halves;
  let { g, pic } = layer('soft 0', [0, 0, w, h]);
  g.scale(1 / first, 1 / first);
  put(g, s, 'source-over', 1, -i * cell, -j * cell);
  const again = (name: string, by: number) => {
    const next = layer(name, [0, 0, w * by, h * by]);
    next.g.drawImage(pic.c, 0, 0, w, h, 0, 0, w * by, h * by);
    pic = next.pic; w *= by; h *= by;
  };
  for (let n = 1; n <= halves; n++) again(`soft ${n}`, 0.5);
  if (halves > 1) again('soft up', 2); // (in two steps, which rounds the corners of the cells)
  o.globalCompositeOperation = op;
  o.globalAlpha = alpha;
  o.imageSmoothingEnabled = true;
  o.drawImage(pic.c, 0, 0, w, h, i * cell, j * cell, cols * cell, rows * cell);
}

let risoTile: OffscreenCanvas | null = null;
let charcoalTile: OffscreenCanvas | null = null;
let speckTile: OffscreenCanvas | null = null;
let waxTiles: OffscreenCanvas[] | null = null;
/** Coarse print grain: mostly solid ink with pale pinholes. */
export const getRiso = () => (risoTile ??= makeTile(0x2c1b3c6d, (r) => (r() < 0.2 ? r() * 0.45 : 0.78 + r() * 0.22)));
/** Charcoal tooth: lots of gaps where the stick skipped over the paper. */
const getCharcoal = () => (charcoalTile ??= makeTile(0x297a2d39, (r, x, y) => {
  const ridge = 0.5 + 0.5 * Math.sin(x * 0.7 + y * 1.3 + r() * 1.5);
  return r() < 0.22 ? r() * 0.3 : 0.55 + 0.45 * ridge * (0.5 + 0.5 * r());
}));
/** Sparse speckle: used to knock tiny light flecks out of paint (chalky gouache, granulating watercolor). */
export const getSpeck = () => (speckTile ??= makeTile(0x1b873593, (r) => (r() < 0.12 ? 0.6 + r() * 0.4 : 0)));
/** Where wax gets on the paper: at a touch, and only with pressure (see tooth.ts). */
function getWax(): OffscreenCanvas[] {
  if (waxTiles) return waxTiles;
  const parts = Array.from(tooth(), waxParts);
  return (waxTiles = [0, 1].map((k) => {
    const c = new OffscreenCanvas(TOOTH, TOOTH), g = c.getContext('2d')!, img = g.createImageData(TOOTH, TOOTH);
    parts.forEach((p, i) => { img.data[i * 4 + 3] = Math.round(p[k] * 255); });
    g.putImageData(img, 0, 0);
    return c;
  }));
}

/** Paint that dries: the middle thins out, so that the color pools at the edge, with a little granulation. */
function wash(o: Ctx, s: Pic, b: Bounds, d: Drawn): void {
  const S = d.size * d.k;
  soften(o, s, b, S * 0.05);
  soften(o, s, b, S * 0.28, 'destination-out', 0.55);
  pattern(o, getSpeck(), b, d, 'destination-out', 0.5);
}

/** Box b in drawing px, and `o` set to draw in those (it is to be restored after). */
function inDrawing(o: Ctx, b: Bounds, d: Drawn): (box: readonly number[]) => boolean {
  const back = d.m.inverse(), xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) { xs.push(back.a * x + back.c * y + back.e); ys.push(back.b * x + back.d * y + back.f); }
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  o.save();
  o.transform(d.m.a, d.m.b, d.m.c, d.m.d, d.m.e, d.m.f);
  return (k) => k[0] <= x1 && k[2] >= x0 && k[1] <= y1 && k[3] >= y0;
}

/** Fills the streaks of one kind that box b shows, all of them at once so that no seams show in between. */
function streaks(o: Ctx, b: Bounds, d: Drawn, kind: StreakKind, op: GlobalCompositeOperation, color: string, alpha: number): void {
  if (!(d.marks instanceof Streaks)) return;
  const seen = inDrawing(o, b, d);
  o.globalCompositeOperation = op;
  o.globalAlpha = alpha;
  o.fillStyle = color;
  o.beginPath();
  for (const all of [d.marks.marks, d.marks.end()]) for (const m of all) {
    if (m.kind !== kind || !seen(m.box)) continue;
    o.moveTo(m.at[0], m.at[1]);
    for (let i = 2; i < 8; i += 2) o.lineTo(m.at[i], m.at[i + 1]);
    o.closePath();
  }
  o.fill();
  o.restore();
}

const LOOKS: Partial<Record<BrushId, ShapeLook>> = {
  pen: {},
  marker: {},
  pencil: { strength: 0.9, paint: (o, s, b, d) => { put(o, s); pattern(o, grainTile(), b, d, 'destination-in'); } },

  /** Wax on rough paper: the peaks take it at a touch, the hollows only when pressed, so its edges break up. */
  crayon: {
    reach: 0.25,
    paint(o, s, b, d) {
      const tiles = getWax(), px = d.size * d.k * 0.1;
      let soft = s;
      if (px > 2) { const l = layer('wax soft', b); soften(l.g, s, b, px); soft = l.pic; }
      const peaks = layer('wax', b);
      put(peaks.g, s);
      put(peaks.g, s); // twice: a light touch is enough for them
      pattern(peaks.g, tiles[0], b, d, 'destination-in');
      put(o, soft);
      put(o, soft, 'destination-in');
      put(o, s, 'destination-in');
      pattern(o, tiles[1], b, d, 'destination-in');
      put(o, peaks.pic, 'lighter');
    },
  },

  /** Risograph: the color and a fluorescent pink layer, printed a little out of line, with coarse print grain. */
  riso: {
    reach: 0.3, strength: 0.92,
    paint(o, s, b, d) {
      const rnd = mulberry32(d.seed), x = d.size * (0.14 + rnd() * 0.1), y = d.size * (0.1 + rnd() * 0.1);
      const { g, pic } = layer('riso', b);
      put(g, s, 'source-over', 1, d.m.a * x + d.m.c * y, d.m.b * x + d.m.d * y);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#ff4fa3';
      g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      put(o, pic);
      put(o, s, 'multiply');
      pattern(o, getRiso(), b, d, 'destination-in');
    },
  },

  /** Watercolor: a see-through wash whose pigment pools at the edges. */
  watercolor: { reach: 0.75, strength: 0.8, paint: wash },
  /** Wet watercolor: it bleeds a little past the line and dries with cauliflower blooms. */
  bloom: { reach: 0.8, strength: 0.8, paint(o, s, b, d) { soften(o, s, b, d.size * d.k * 0.3, 'source-over', 0.5); wash(o, s, b, d); }, dry: blooms },

  /** Charcoal: dark, grainy, with a soft smudge around it. */
  charcoal: {
    wide: 0.85, reach: 0.65,
    paint(o, s, b, d) { soften(o, s, b, d.size * d.k * 0.25, 'source-over', 0.25); put(o, s); pattern(o, getCharcoal(), b, d, 'destination-in'); },
  },

  /** Gouache: flat, matt paint. The hairs show in it a little, and those at the brush's edges run dry. */
  gouache: {
    paint(o, s, b, d) {
      put(o, s);
      streaks(o, b, d, 'dark', 'source-atop', '#000', 0.09);
      streaks(o, b, d, 'light', 'source-atop', '#fff', 0.13);
      pattern(o, getSpeck(), b, d, 'destination-out', 0.35);
      streaks(o, b, d, 'bare', 'destination-out', '#000', 1);
    },
  },

  /** Linocut: bold ink with white gouge marks carved along the stroke. */
  linocut: {
    paint(o, s, b, d) {
      put(o, s);
      if (!(d.marks instanceof Gouges)) return;
      const seen = inDrawing(o, b, d);
      o.globalCompositeOperation = 'destination-out';
      o.globalAlpha = 1;
      o.fillStyle = '#000';
      for (const { at: p, box } of d.marks.marks) {
        if (!seen(box)) continue;
        o.beginPath();
        o.moveTo(p[0], p[1]);
        if (p.length === 6) { o.lineTo(p[2], p[3]); o.lineTo(p[4], p[5]); o.closePath(); }
        else { o.quadraticCurveTo(p[2], p[3], p[4], p[5]); o.quadraticCurveTo(p[6], p[7], p[0], p[1]); }
        o.fill();
      }
      o.restore();
    },
  },
};

/** The look of a brush that is one line, or nothing for the others. */
export const shapeLook = (brush: BrushId): ShapeLook | undefined => LOOKS[brush];
export const marksFor = (brush: BrushId, size: number, seed: number): Gouges | Streaks | null => (brush === 'linocut' ? new Gouges(size, seed) : brush === 'gouache' ? new Streaks(size, seed) : null);

/**
 * Cauliflower blooms (backruns): where wet paint crept back into paint that was drying, it washed the color out to a dark
 * frilly rim.
 */
function blooms(o: Ctx, s: Pic, b: Bounds, pts: number[], { size, seed, color, m }: Drawn): void {
  const rnd = mulberry32((seed * 7 + 1) >>> 0), n = pts.length / 2;
  if (n < 1) return;
  let len = 0;
  for (let i = 1; i < n; i++) len += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
  const rims = layer('rims', b), g = rims.g;
  for (const c of [o, g]) { c.save(); c.transform(m.a, m.b, m.c, m.d, m.e, m.f); }
  o.globalAlpha = 1;
  g.strokeStyle = color;
  g.lineJoin = 'round';
  const count = Math.min(5, 1 + Math.floor(len / (size * 3)));
  for (let c = 0; c < count; c++) {
    const at = Math.floor(rnd() * n), r = size * (0.3 + rnd() * 0.3);
    const x = pts[at * 2] + (rnd() - 0.5) * size * 0.3, y = pts[at * 2 + 1] + (rnd() - 0.5) * size * 0.3;
    const p = frill(x, y, r, rnd), path = new Path2D();
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
    path.closePath();
    const pale = o.createRadialGradient(x, y, 0, x, y, r * 1.1);
    pale.addColorStop(0, 'rgba(0,0,0,0.2)');
    pale.addColorStop(0.75, 'rgba(0,0,0,0.42)');
    pale.addColorStop(1, 'rgba(0,0,0,0.3)');
    o.globalCompositeOperation = 'destination-out';
    o.fillStyle = pale;
    o.fill(path);
    g.globalCompositeOperation = 'destination-out'; // it washed away the rims that were there
    g.fillStyle = '#000';
    g.fill(path);
    g.globalCompositeOperation = 'source-over';
    for (const [wide, much] of [[0.07, 0.3], [0.022, 0.6]]) { g.globalAlpha = much; g.lineWidth = Math.max(0.7, size * wide); g.stroke(path); }
  }
  o.restore();
  g.restore();
  put(g, s, 'destination-in'); // only where there is paint
  put(o, rims.pic, 'source-over', 0.6);
}

/** Draws a whole stroke of a brush that is one line; false for the others. */
export function drawShaped(ctx: Ctx, brush: BrushId, pts: number[], color: string, size: number, opacity: number, seed: number, smooth: boolean, pr?: Press): boolean {
  const how = LOOKS[brush];
  if (!how) return false;
  const m = ctx.getTransform(), b = deviceBounds(ctx, pointsBounds(pts, size / 2 + size * (how.reach ?? 0) + 2));
  if (!b) return true;
  const s = layer('shape', b), o = layer('shaped', b), marks = marksFor(brush, size, seed);
  s.g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  s.g.fillStyle = s.g.strokeStyle = color;
  if (hasPress(pr)) pressurePath(s.g, pts, size * (how.wide ?? 1), pr);
  else strokePath(s.g, pts, size * (how.wide ?? 1), smooth);
  if (marks) for (let i = 0; i + 1 < pts.length; i += 2) marks.to(pts[i], pts[i + 1]);
  const d: Drawn = { color, size, seed, m, k: Math.hypot(m.a, m.b) || 1, paper: new DOMMatrix(), marks };
  if (how.paint) how.paint(o.g, s.pic, b, d);
  how.dry?.(o.g, s.pic, b, pts, d);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  put(ctx, how.paint ? o.pic : s.pic, 'source-over', opacity * (how.strength ?? 1));
  ctx.restore();
  return true;
}

/**
 * Draws strokes of one brush and color as if they were one: their lines first, and then one look of them all, so nothing
 * shows where they cross. `ctx` has the size of what is drawn; `cut` takes out what was erased after stroke i. False for
 * the brushes this can't be done with.
 */
export function drawJoined(ctx: Ctx, members: readonly StrokeItem[], paper: DOMMatrix, cut: (g: Ctx, i: number) => void): boolean {
  const { brush, color, seed } = members[0], how = LOOKS[brush];
  if (!how?.paint || marksFor(brush, 1, 0)) return false; // (streaks and cuts are each stroke's own)
  const b: Bounds = [0, 0, ctx.canvas.width, ctx.canvas.height], s = layer('shape', b);
  let size = 0, k = 1;
  const ms = members.map((it) => new DOMMatrix([...it.transform]));
  members.forEach((it, i) => {
    const l = it.a?.length ? layer('one line', b) : s, wide = it.size * (how.wide ?? 1), scale = Math.hypot(ms[i].a, ms[i].b) || 1;
    if (it.size * scale > size * k) { size = it.size; k = scale; }
    l.g.save();
    l.g.setTransform(ms[i]);
    l.g.fillStyle = l.g.strokeStyle = color;
    const pr: Press = { w: it.w, a: it.a };
    if (hasPress(pr)) pressurePath(l.g, it.points, wide, pr);
    else strokePath(l.g, it.points, wide, true);
    l.g.restore();
    if (l !== s) put(s.g, l.pic);
    s.g.globalAlpha = 1;
    s.g.globalCompositeOperation = 'source-over';
    cut(s.g, i);
  });
  const o = layer('shaped', b), d: Drawn = { color, size, seed, m: ms[0], k, paper, marks: null };
  how.paint(o.g, s.pic, b, d);
  members.forEach((it, i) => how.dry?.(o.g, s.pic, b, it.points, { ...d, size: it.size, seed: it.seed, m: ms[i] }));
  put(ctx, o.pic, 'source-over', how.strength ?? 1);
  return true;
}
