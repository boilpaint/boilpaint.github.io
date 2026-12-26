/**
 * Every plain brush in a few sizes. /src/dev/brushes.html shows them as the graphics chip paints them; `await
 * brushes.check()` (or `check('pen')`: just those) paints each item with the canvas too: the ink should be the same to about a percent, and only the
 * pixels at the edges should differ (the canvas smooths those in coarser steps).
 */
import { splitRuns, type RunOp } from '../model/runs';
import { IDENTITY, type BrushId, type Item, type Mat2D } from '../model/types';
import type { AssetCache } from '../render/brushes';
import { createCanvasTexture, getGL } from '../render/gl';
import { InkPainter } from '../render/ink-paint';
import { drawOp } from '../render/torn';

const BRUSHES: BrushId[] = ['pencil', 'pen', 'marker', 'crayon', 'spray', 'pixel'];
const SIZES = [1, 4, 16, 64];
const LABEL_W = 70, CELL_W = 240, CELL_H = 110, SPECIAL_H = 220;
const W = LABEL_W + CELL_W * SIZES.length;
const PRESS_Y = CELL_H * BRUSHES.length + SPECIAL_H + 20;
const H = PRESS_Y + 130;
const BOIL = { type: 'none', strength: 0 } as const;
const at = (x: number, y: number): Mat2D => [1, 0, 0, 1, x, y];

async function main() {
  // Fill mask: an alpha circle.
  const mc = new OffscreenCanvas(120, 120);
  const mg = mc.getContext('2d')!;
  mg.fillStyle = '#000';
  mg.beginPath(); mg.arc(60, 60, 50, 0, Math.PI * 2); mg.fill();
  const maskBmp = await createImageBitmap(mc);
  const assets: AssetCache = { get: (id) => (id === 'mask' ? maskBmp : undefined) };

  const items: Item[] = [];
  let n = 0;
  const id = () => 'i' + n++;
  const zig = (w: number, h: number) => {
    const p: number[] = [];
    for (let i = 0; i <= 6; i++) p.push(10 + (i * (w - 20)) / 6, i % 2 ? h - 10 : 10);
    return p;
  };

  BRUSHES.forEach((brush, r) => SIZES.forEach((size, c) => {
    items.push({
      id: id(), transform: at(LABEL_W + c * CELL_W, r * CELL_H), kind: 'stroke', brush,
      color: '#1b3a8a', size, opacity: 1, points: zig(CELL_W, CELL_H), boil: BOIL, seed: 1000 + r * 10 + c,
    });
  }));

  const sy = CELL_H * BRUSHES.length + 10;
  // Marker self-overlap loop (should not darken where it crosses itself).
  const loop: number[] = [];
  for (let i = 0; i <= 60; i++) { const t = (i / 60) * Math.PI * 2; loop.push(110 + Math.sin(t) * 80, 100 + Math.sin(2 * t) * 45); }
  items.push({ id: id(), transform: at(LABEL_W, sy), kind: 'stroke', brush: 'marker', color: '#d4351c', size: 24, opacity: 0.5, points: loop, boil: BOIL, seed: 1 });
  // Marker band cut by an eraser stroke.
  items.push({ id: id(), transform: at(LABEL_W + CELL_W, sy), kind: 'stroke', brush: 'marker', color: '#15803d', size: 50, opacity: 0.8, points: [10, 100, 220, 100], boil: BOIL, seed: 1 });
  items.push({ id: id(), transform: at(LABEL_W + CELL_W, sy), kind: 'erase', size: 14, points: [60, 20, 90, 100, 130, 190] });
  // Fill example.
  items.push({ id: id(), transform: IDENTITY, kind: 'fill', color: '#7c3aed', opacity: 0.8, mask: 'mask', x: LABEL_W + CELL_W * 2 + 20, y: sy + 30, w: 120, h: 120, boil: BOIL });
  // Shapes with the pencil brush.
  items.push({ id: id(), transform: at(LABEL_W + CELL_W * 3, sy), kind: 'shape', shape: 'rect', brush: 'pencil', color: '#222', size: 6, opacity: 1, a: [10, 20], b: [100, 90], boil: BOIL, seed: 5 });
  items.push({ id: id(), transform: at(LABEL_W + CELL_W * 3, sy), kind: 'shape', shape: 'ellipse', brush: 'crayon', color: '#c2410c', size: 10, opacity: 1, a: [110, 20], b: [220, 90], boil: BOIL, seed: 6 });
  items.push({ id: id(), transform: at(LABEL_W + CELL_W * 3, sy), kind: 'shape', shape: 'line', brush: 'pen', color: '#000', size: 2, opacity: 1, a: [10, 130], b: [220, 190], boil: BOIL, seed: 7 });
  // Lines whose width and strength follow the pen: slow and pressed hard, then quick and light.
  for (const [i, brush] of (['pen', 'marker', 'pencil'] as const).entries()) for (const [j, size] of [6, 40].entries()) {
    const points: number[] = [], w: number[] = [], a: number[] = [];
    for (let k = 0; k <= 40; k++) { const u = k / 40; points.push(20 + 200 * u ** 1.6, 40 + Math.sin(u * 9) * 14); w.push(0.4 + 0.6 * Math.sin(u * 3.14)); a.push(0.25 + 0.75 * Math.abs(Math.sin(u * 7))); }
    items.push({ id: id(), transform: at(LABEL_W + CELL_W * (i + 1), PRESS_Y + j * 60), kind: 'stroke', brush, color: '#1b3a8a', size, opacity: 1, points, w, a, boil: BOIL, seed: 20 + i });
  }
  // Single-point strokes must still render a dot.
  for (const [i, brush] of BRUSHES.entries()) {
    items.push({ id: id(), transform: at(LABEL_W + CELL_W * 3 + 20 + i * 36, sy + 200), kind: 'stroke', brush, color: '#000', size: 16, opacity: 1, points: [0, 0], boil: BOIL, seed: i });
  }

  const gl = getGL(new OffscreenCanvas(1, 1)), ink = new InkPainter(gl), tex = createCanvasTexture(gl, W, H), fbo = gl.createFramebuffer();
  /** The pixels (premultiplied) the graphics chip makes of these ops. */
  const byChip = (ops: readonly RunOp[]): Uint8ClampedArray => {
    ink.paint(tex, W, H, ops, assets, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const out = new Uint8ClampedArray(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer));
    return out;
  };
  const byCanvas = (ops: readonly RunOp[]): Uint8ClampedArray => {
    const g = new OffscreenCanvas(W, H).getContext('2d')!;
    for (const op of ops) drawOp(g, op, assets);
    return g.getImageData(0, 0, W, H).data;
  };
  const nameOf = (it: Exclude<Item, { kind: 'erase' }>) => (it.kind === 'fill' ? 'fill' : `${it.brush} ${it.size}${it.kind === 'stroke' && it.a ? ' pressed' : ''}${it.kind === 'shape' ? ` ${it.shape}` : it.points.length < 3 ? ' dot' : ''}`);
  async function check(only = ''): Promise<string[]> {
    const out: string[] = [];
    for (const it of items) {
      if (it.kind === 'erase' || !nameOf(it).includes(only)) continue;
      const a = byCanvas([it]), b = byChip([it]);
      let was = 0, now = 0, inked = 0, off = 0, most = 0;
      for (let i = 3; i < a.length; i += 4) {
        if (!a[i] && !b[i]) continue;
        inked++; was += a[i]; now += b[i];
        const d = Math.abs(a[i] - b[i]);
        if (d > 2) off++;
        if (d > most) most = d;
      }
      out.push(`${nameOf(it)}: ink ${((now / Math.max(1, was)) * 100).toFixed(1)}%, ${off} of ${inked} pixels off, most ${most}`);
      await new Promise((r) => setTimeout(r));
    }
    return out;
  }

  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2ead3';
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 20) for (let x = 0; x < W; x += 20) {
    if (((x + y) / 20) % 2 === 0) { ctx.fillStyle = 'rgba(0,0,0,0.04)'; ctx.fillRect(x, y, 20, 20); }
  }
  const sheet = new ImageData(W, H);
  for (const run of splitRuns(items)) {
    const px = byChip(run.ops);
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      for (let k = 0; k < 3; k++) sheet.data[i + k] = a ? (px[i + k] * 255) / a : 0;
      sheet.data[i + 3] = a;
    }
    ctx.drawImage(await createImageBitmap(sheet), 0, 0);
  }

  ctx.fillStyle = '#000';
  ctx.font = '12px sans-serif';
  BRUSHES.forEach((b, r) => ctx.fillText(b, 8, r * CELL_H + 20));
  SIZES.forEach((s, c) => ctx.fillText('size ' + s, LABEL_W + c * CELL_W + 4, 12));
  ctx.fillText('marker overlap', LABEL_W + 4, sy + 12);
  ctx.fillText('eraser cut through marker', LABEL_W + CELL_W + 4, sy + 12);
  ctx.fillText('fill', LABEL_W + CELL_W * 2 + 4, sy + 12);
  ctx.fillText('shapes + single-point dots', LABEL_W + CELL_W * 3 + 4, sy + 12);
  ctx.fillText('pressure', 8, PRESS_Y + 20);
  Object.assign(window, { brushes: { check } });
  document.title = 'ready';
}

void main();
