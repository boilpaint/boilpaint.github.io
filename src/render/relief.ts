import { sketch, type Bounds, type Ctx } from './brushes';
import { deeper, LX, LY, LZ, lightAt, paler } from './matte';
import type { RGB } from './pieces';
import { TOOTH, tooth } from './tooth';

// Paint thick enough to catch the light. It is drawn twice onto small sheets: where there is paint, and what its surface
// is like. From those comes a height for every pixel, and from the heights the light: the same one, from the top left,
// as on the loose pieces. Paint is matte: it gets a deeper or a paler shade of its own color and a faint sheen, and only
// glue shines like glass.

export interface Paint {
  /** Where there is paint: anything drawn, in any color. */
  shape(g: Ctx): void;
  /**
   * Its surface, over a level gray: red is how high (128 is level), green how much of the second color, blue how thick
   * (255 covers; less lets what is under it show).
   */
  surface?(g: Ctx): void;
  color: RGB;
  color2?: RGB;
  /** How it bulges in from its edge: how far in (drawing px) it takes to get to its full height, widest first. */
  round: number[];
  /** How much the ridges of `surface` stand out, in drawing px. */
  ridge?: number;
  /** How far the ridges run into one another, drawing px. */
  smooth?: number;
  /** How much of that height the light sees, 0..1: paint lies much flatter than its edges are round (1). */
  flat?: number;
  /** How deep the side away from the light gets, 0..1 (0.6). */
  shade?: number;
  /** How much darker it is down between its ridges (0.16). */
  deep?: number;
  /** How strong its sheen is (glue: its shine), and how small. */
  gloss: number;
  sharp: number;
  /** How far its shadow falls, drawing px. */
  shadow: number;
  /** How see-through the whole of it is (1: not at all). */
  solid?: number;
  /** Where it is thin it only gets on the high spots of the paper, as from a dry brush. Else it is a film. */
  dry?: boolean;
  /** Something in it, under the shine: a picture that repeats, `size` drawing px across. */
  flecks?: { tile: OffscreenCanvas; size: number };
}

/** The most pixels lit at once: more is lit smaller and enlarged, under a sharp outline. A stroke still being drawn gets less. */
const MOST = 2.8e5, MOST_LIVE = 2.6e4;

const sheets: OffscreenCanvas[] = [], sketchSheets: OffscreenCanvas[] = [];
/** How much of a sheet is in use: a sheet stays as big as the biggest stroke so far. */
const used = new WeakMap<OffscreenCanvas, [number, number]>();
/** The size of what is being painted on: of a sheet, the part in use. */
export const sizeOn = (g: Ctx): [number, number] => used.get(g.canvas) ?? [g.canvas.width, g.canvas.height];
function sheet(i: number, w: number, h: number, fill?: string): Ctx {
  const all = sketch.on ? sketchSheets : sheets;
  let c = all[i];
  if (!c || c.width < w || c.height < h) { c = new OffscreenCanvas(Math.max(w, c?.width ?? 0), Math.max(h, c?.height ?? 0)); all[i] = c; }
  const g = c.getContext('2d', { willReadFrequently: sketch.on || i < 4 })!; // the first four are read or written pixel by pixel
  used.set(c, [w, h]);
  g.restore(); // the clip from last time
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, c.width, c.height);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, w, h); }
  return g as unknown as Ctx;
}

let cols = new Float32Array(0);
/** Blurs a W x H picture of numbers with a box r wide on each side, a few times over (three are close to a round blur). `tmp`: as big. */
export function smear(a: Float32Array, W: number, H: number, r: number, tmp: Float32Array, passes = 3): void {
  if (r < 1) return;
  const k = 1 / (r * 2 + 1), in0 = Math.min(r, W), in1 = Math.max(in0, W - r - 1), far = (r + 1) * W;
  if (cols.length < W) cols = new Float32Array(W);
  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < H; y++) {
      const o = y * W;
      let run = 0, x = 0;
      for (let i = Math.min(r, W - 1); i >= 0; i--) run += a[o + i];
      for (; x < in0; x++) { tmp[o + x] = run * k; if (x + r + 1 < W) run += a[o + x + r + 1]; }
      for (; x < in1; x++) { tmp[o + x] = run * k; run += a[o + x + r + 1] - a[o + x - r]; }
      for (; x < W; x++) { tmp[o + x] = run * k; run -= a[o + x - r]; }
    }
    // down the columns, a whole row at a time (much kinder to memory)
    cols.fill(0, 0, W);
    for (let y = Math.min(r, H - 1); y >= 0; y--) for (let x = 0, o = y * W; x < W; x++) cols[x] += tmp[o + x];
    for (let y = 0; y < H; y++) {
      const o = y * W, p = y + r + 1 < H, m = y >= r, q = o - r * W;
      if (p && m) for (let x = 0; x < W; x++) { a[o + x] = cols[x] * k; cols[x] += tmp[o + far + x] - tmp[q + x]; }
      else if (p) for (let x = 0; x < W; x++) { a[o + x] = cols[x] * k; cols[x] += tmp[o + far + x]; }
      else if (m) for (let x = 0; x < W; x++) { a[o + x] = cols[x] * k; cols[x] -= tmp[q + x]; }
      else for (let x = 0; x < W; x++) a[o + x] = cols[x] * k;
    }
  }
}

/** Room for a picture of numbers, kept for the next one. */
const rooms: Float32Array[] = [];
function room(i: number, n: number): Float32Array {
  if (!rooms[i] || rooms[i].length < n) rooms[i] = new Float32Array(n);
  return rooms[i];
}

/** How high the paper is at x, y (drawing px), 0..1. */
function paperAt(x: number, y: number): number {
  const t = tooth(), i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, m = TOOTH - 1, up = (j & m) * TOOTH, down = ((j + 1) & m) * TOOTH;
  const a = t[up + (i & m)] * (1 - u) + t[up + ((i + 1) & m)] * u, b = t[down + (i & m)] * (1 - u) + t[down + ((i + 1) & m)] * u;
  return a + (b - a) * v;
}

/** How much shines back at each tilt, for the paint being lit. */
const shines = new Float32Array(513);
const HLEN = Math.hypot(LX, LY, LZ + 1), HX = LX / HLEN, HY = LY / HLEN, HZ = (LZ + 1) / HLEN;

/**
 * Lays paint onto ctx (whatever its transform): `b` is what it covers, in device px. `only`: just the part in this box
 * (a stroke being drawn changes near the pen).
 */
export function layPaint(ctx: Ctx, b: Bounds, opacity: number, p: Paint, only?: Bounds | null): void {
  const t = ctx.getTransform(), k0 = Math.hypot(t.a, t.b) || 1;
  const pad = Math.ceil((p.shadow * 2.5 + 2) * k0) + 2;
  // what is drawn, and around it what the roundness needs to see
  const x0 = Math.max(0, only?.[0] ?? 0, Math.floor(b[0] - pad)), y0 = Math.max(0, only?.[1] ?? 0, Math.floor(b[1] - pad));
  const x1 = Math.min(ctx.canvas.width, only?.[2] ?? Infinity, Math.ceil(b[2] + pad)), y1 = Math.min(ctx.canvas.height, only?.[3] ?? Infinity, Math.ceil(b[3] + pad));
  if (!(x1 > x0) || !(y1 > y0)) return;
  const reach = Math.ceil((Math.max(...p.round, p.shadow) * 1.45 + 2) * k0);
  const ax = Math.max(Math.floor(b[0] - pad), x0 - reach), ay = Math.max(Math.floor(b[1] - pad), y0 - reach);
  const bx = Math.min(Math.ceil(b[2] + pad), x1 + reach), by = Math.min(Math.ceil(b[3] + pad), y1 + reach);
  const q = Math.min(1, Math.sqrt((only ? MOST_LIVE : MOST) / ((bx - ax) * (by - ay))));
  const W = Math.max(1, Math.ceil((bx - ax) * q)), H = Math.max(1, Math.ceil((by - ay) * q)), N = W * H, k = k0 * q;
  const into = new DOMMatrix().scale(q).translate(-ax, -ay).multiply(t);

  const sg = sheet(0, W, H);
  sg.setTransform(into);
  sg.fillStyle = sg.strokeStyle = '#fff';
  p.shape(sg);
  const at = (sg as unknown as CanvasRenderingContext2D).getImageData(0, 0, W, H).data;
  let tex: Uint8ClampedArray | null = null;
  if (p.surface) {
    const tg = sheet(1, W, H, 'rgb(128,0,255)');
    tg.setTransform(into);
    p.surface(tg);
    tex = (tg as unknown as CanvasRenderingContext2D).getImageData(0, 0, W, H).data;
  }

  const M = room(0, N), high = room(1, N).fill(0, 0, N), tmp = room(2, N), B = room(3, N), passes = only ? 2 : 3;
  for (let i = 0; i < N; i++) M[i] = at[i * 4 + 3] / 255;
  for (const far of p.round) { // each adds a rounder or a sharper edge; squares, so that they run into one another
    const r = Math.max(1, Math.round((far * k) / 2.2)), up = r * r * 2.25;
    B.set(M.subarray(0, N));
    smear(B, W, H, r, tmp, passes);
    for (let i = 0; i < N; i++) high[i] += (B[i] - 0.5) * 2 * up;
  }
  for (let i = 0; i < N; i++) { const v = high[i]; high[i] = v > 0 ? Math.sqrt(v) : -Math.sqrt(-v); } // it goes on falling past the edge, so the edge is as steep as it should be
  if (tex) {
    for (let i = 0; i < N; i++) B[i] = (tex[i * 4] - 128) / 128;
    smear(B, W, H, Math.round((p.smooth ?? 0) * k), tmp, passes);
    const up = (p.ridge ?? 0) * k;
    for (let i = 0; i < N; i++) high[i] += B[i] * up * M[i];
  }

  // The light on it, a little past its edge too: the outline is cut out sharp afterwards.
  const lg = sheet(2, W, H) as unknown as CanvasRenderingContext2D;
  const img = lg.createImageData(W, H), out = img.data, c = p.color, c2 = p.color2 ?? p.color, solid = p.solid ?? 1, shade = p.shade ?? 0.6;
  const back = into.inverse();
  let clear = solid < 1;
  const level = p.flecks ? 0 : HZ ** p.sharp; // (matte paint has no sheen where it is level, or all of it would be pale)
  for (let i = 0; i <= 512; i++) shines[i] = p.gloss * Math.max(0, ((i / 512) ** p.sharp - level) / (1 - level));
  const dark = [c, c2].map(deeper), pale = [c, c2].map(paler), flat = p.flat ?? 1, deep = p.deep ?? 0.16;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, l = x > 0 ? i - 1 : i, r = x + 1 < W ? i + 1 : i, u = y > 0 ? i - W : i, d = y + 1 < H ? i + W : i;
      if (M[i] <= 0 && M[l] <= 0 && M[r] <= 0 && M[u] <= 0 && M[d] <= 0) continue;
      const nx0 = (high[l] - high[r]) * 0.5 * flat, ny0 = (high[u] - high[d]) * 0.5 * flat, len = 1 / Math.sqrt(nx0 * nx0 + ny0 * ny0 + 1), nx = nx0 * len, ny = ny0 * len;
      const shine = shines[Math.max(0, Math.round((nx * HX + ny * HY + len * HZ) * 512))], o = i * 4;
      if (p.flecks) { // only the light: black where it is turned away, white where it shines
        const f = 1 - shade + shade * Math.max(0, (nx * LX + ny * LY + len * LZ) / LZ);
        const z = 5.6 * (-1.6 * len * ny - len * nx - 0.35), sky = p.gloss * 0.08 * (1 + z / (1 + Math.abs(z))); // a soft window on the side to the light
        const on = Math.min(1, shine + sky), off = Math.max(0, 1 - f) * (1 - on), all = on + off;
        out[o] = out[o + 1] = out[o + 2] = all > 0 ? (255 * on) / all : 0;
        out[o + 3] = all * 255;
        continue;
      }
      const mix = tex ? tex[o + 1] / 255 : 0, thick = tex ? tex[o + 2] / 255 : 1, low = tex ? (128 - tex[o]) / 128 : 0;
      const v = lightAt(nx, ny, len) - low * deep, light = v < 0 ? v * shade : Math.min(1, v * 0.5 + shine), m = Math.abs(light), n = 1 - m;
      const to = light < 0 ? dark : pale, t0 = to[0], t1 = to[1]; // its own color, toward a deeper or a paler one
      out[o] = ((c[0] + (c2[0] - c[0]) * mix) * n + (t0[0] + (t1[0] - t0[0]) * mix) * m) * 255;
      out[o + 1] = ((c[1] + (c2[1] - c[1]) * mix) * n + (t0[1] + (t1[1] - t0[1]) * mix) * m) * 255;
      out[o + 2] = ((c[2] + (c2[2] - c[2]) * mix) * n + (t0[2] + (t1[2] - t0[2]) * mix) * m) * 255;
      if (thick < 0.98) clear = true;
      out[o + 3] = solid * 255 * (p.dry && thick < 0.98 ? Math.min(1, Math.max(0, (0.7 * paperAt(back.a * (x + 0.5) + back.c * (y + 0.5) + back.e, back.b * (x + 0.5) + back.d * (y + 0.5) + back.f) + thick * 1.3 - 0.85) * 2.6)) : thick);
    }
  }
  lg.putImageData(img, 0, 0);

  const w = x1 - x0, h = y1 - y0, sharp = new DOMMatrix().translate(-x0, -y0).multiply(t);
  const place = (g: Ctx, from: Ctx) => { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium'; g.drawImage(from.canvas, 0, 0, W, H, ax - x0, ay - y0, W / q, H / q); };
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = opacity;
  // the shadow it throws on the page: beside the paint, never through it
  const drop = p.shadow * k;
  if (drop > 0.2) {
    if (clear && !p.flecks) for (let i = 0; i < N; i++) B[i] = M[i] * Math.min(1, out[i * 4 + 3] / 255 / solid) ** 2; // (thin paint throws next to none)
    else B.set(M.subarray(0, N));
    smear(B, W, H, Math.max(1, Math.round(drop * 0.45)), tmp, 2);
    const dg = sheet(3, W, H) as unknown as CanvasRenderingContext2D, cast = dg.createImageData(W, H), to = deeper(deeper(c)); // (some of its color falls on the paper too)
    for (let i = 0; i < N; i++) { const o = i * 4; cast.data[o] = to[0] * 120; cast.data[o + 1] = to[1] * 120; cast.data[o + 2] = to[2] * 120; cast.data[o + 3] = B[i] * 60; }
    dg.putImageData(cast, 0, 0);
    const fg = sheet(4, w, h);
    fg.translate(p.shadow * k0 * 0.5, p.shadow * k0 * 0.8);
    place(fg, dg as unknown as Ctx);
    if (clear || opacity < 1) {
      fg.globalCompositeOperation = 'destination-out';
      fg.setTransform(sharp);
      fg.fillStyle = fg.strokeStyle = '#fff';
      p.shape(fg);
    }
    ctx.drawImage(fg.canvas, 0, 0, w, h, x0, y0, w, h);
  }
  const fg = sheet(5, w, h), mask = p.flecks ? sheet(4, w, h) : fg;
  mask.setTransform(sharp);
  mask.fillStyle = mask.strokeStyle = '#fff';
  p.shape(mask);
  if (p.flecks) {
    fg.globalAlpha = solid;
    fg.fillStyle = `rgb(${c.map((v) => Math.round(v * 255)).join()})`;
    fg.fillRect(0, 0, w, h);
    fg.globalAlpha = 1;
    const pat = fg.createPattern(p.flecks.tile, 'repeat')!;
    pat.setTransform(sharp.scale(p.flecks.size / p.flecks.tile.width));
    fg.fillStyle = pat;
    fg.fillRect(0, 0, w, h);
    place(fg, lg as unknown as Ctx);
    fg.globalCompositeOperation = 'destination-in';
    fg.drawImage(mask.canvas, 0, 0, w, h, 0, 0, w, h);
  } else {
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.globalCompositeOperation = 'source-in';
    place(fg, lg as unknown as Ctx);
  }
  ctx.drawImage(fg.canvas, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
  if (w * h > 1.5e6) sheets.length = Math.min(sheets.length, 4); // big ones are not kept
}
