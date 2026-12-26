import { defaultLook, kindOf, MIXES, type Mix } from '../model/looks';
import type { LookBrush, LookKind, StrokeItem } from '../model/types';
import type { AssetCache } from '../render/brushes';
import { lookReady } from '../render/look-paint';
import { paintItems } from '../render/small';
import { el } from './dom';
import sheetUrl from './looks.webp';

// What a modifier does, shown on a little photo: ready-made pictures for the tiles (looks.webp, made by the dev page
// src/dev/look-sheet.html with the real shaders), and a live one for the settings.

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The size of one picture on the sheet: one row per look, in SHEET_KINDS order, then one per ready-made mix. */
export const SHEET_W = 288, SHEET_H = 80;
export const SHEET_KINDS: LookKind[] = ['halftone', 'bw', 'paper', 'riso', 'photocopy', 'cutpaper', 'negative', 'tracing', 'mosaic', 'misprint', 'gel', 'engrave',
  'pencil', 'paint', 'crayon', 'strips', 'drag', 'zoom', 'crumple', 'glitter', 'foil'];

function ball(g: Ctx, x: number, y: number, rx: number, ry: number, light: string, dark: string): void {
  const f = g.createRadialGradient(x - rx * 0.35, y - ry * 0.4, rx * 0.1, x, y, Math.max(rx, ry) * 1.05);
  f.addColorStop(0, light);
  f.addColorStop(1, dark);
  g.fillStyle = f;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

/** A small seaside photo: sky, sun, hills, a house and trees, as wide as asked (`night`: the same place after dark). */
export function drawScene(g: Ctx, W: number, H: number, night = false): void {
  const u = H / 80, mid = W / 2;
  const X = (x: number) => mid + (x - 144) * u, Y = (y: number) => y * u;
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.clip();
  const sky = g.createLinearGradient(0, 0, 0, Y(56));
  for (const [t, c] of (night ? [[0, '#141845'], [0.6, '#3b2f7c'], [1, '#8a4f9c']] : [[0, '#3f8fdc'], [0.55, '#8ecbf2'], [1, '#ffe0b8']]) as [number, string][]) sky.addColorStop(t, c);
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  if (night) {
    g.fillStyle = '#fff6cf';
    for (let i = 0; i < 46; i++) {
      const x = ((i * 73.7) % 288) - 30 + (i % 3) * 21, y = (i * 29.3) % 46, r = 0.5 + ((i * 7) % 5) * 0.22;
      g.beginPath(); g.arc(X(x), Y(y), r * u, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(X(186), Y(19), 11 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2b276a';
    g.beginPath(); g.arc(X(181), Y(16.5), 9.5 * u, 0, Math.PI * 2); g.fill();
  } else {
    const glow = g.createRadialGradient(X(190), Y(25), 0, X(190), Y(25), 46 * u);
    glow.addColorStop(0, 'rgba(255,240,180,0.95)');
    glow.addColorStop(1, 'rgba(255,220,150,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    ball(g, X(190), Y(25), 14 * u, 14 * u, '#fff7d2', '#ffb53c');
    for (const [x, y, s] of [[96, 15, 1], [30, 25, 0.8], [250, 12, 0.9], [-30, 12, 1], [310, 22, 0.8]] as const) {
      for (const [dx, dy, r] of [[-10, 2, 6], [-2, -1, 8], [8, 1, 7], [16, 3, 4.5]] as const) ball(g, X(x + dx * s), Y(y + dy * s), r * s * 1.3 * u, r * s * u, '#ffffff', '#dfeaf6');
    }
  }
  const hill = (y0: number, a: number, wave: number, at: number, top: string, low: string) => {
    const f = g.createLinearGradient(0, Y(y0 - a), 0, Y(80));
    f.addColorStop(0, top);
    f.addColorStop(1, low);
    g.fillStyle = f;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 3) g.lineTo(x, Y(y0 - a * Math.sin(((x - mid) / u + at) / wave) - a * 0.4 * Math.sin(((x - mid) / u + at) / (wave * 0.37))));
    g.lineTo(W, H);
    g.fill();
  };
  if (night) {
    hill(50, 9, 34, 10, '#4a3a86', '#2a2058');
    hill(61, 6, 47, 150, '#1f2a5c', '#10153a');
  } else {
    hill(48, 10, 34, 10, '#8f8fd0', '#c6a9c6');
    hill(58, 7, 52, 118, '#a6d164', '#3f9150');
  }
  // the house
  const wall = night ? ['#4a4a80', '#2c2c5a'] : ['#fffaf0', '#d9c3b0'];
  const f = g.createLinearGradient(X(118), 0, X(148), 0);
  f.addColorStop(0, wall[0]);
  f.addColorStop(1, wall[1]);
  g.fillStyle = f;
  g.fillRect(X(118), Y(42), 30 * u, 24 * u);
  g.fillStyle = night ? '#3a2148' : '#d8402f';
  g.beginPath(); g.moveTo(X(112), Y(43)); g.lineTo(X(133), Y(25)); g.lineTo(X(154), Y(43)); g.fill();
  g.fillStyle = night ? '#57305c' : '#a82a24';
  g.beginPath(); g.moveTo(X(133), Y(25)); g.lineTo(X(154), Y(43)); g.lineTo(X(147), Y(43)); g.fill();
  g.fillStyle = night ? '#ffd873' : '#33507e';
  g.fillRect(X(122.5), Y(48), 7 * u, 7 * u);
  g.fillStyle = night ? '#ffc04d' : '#8a4a2c';
  g.fillRect(X(135), Y(51), 7.5 * u, 15 * u);
  // trees
  for (const [x, y, s] of [[84, 52, 1], [66, 57, 0.75], [226, 54, 1.1], [248, 60, 0.8], [8, 56, 1], [296, 56, 1], [-34, 56, 1.1]] as const) {
    g.fillStyle = night ? '#120f2e' : '#6a4228';
    g.fillRect(X(x - 1.5 * s), Y(y), 3 * s * u, 16 * s * u);
    for (const [dx, dy, r] of [[-6, 0, 8], [6, 1, 8], [0, -9, 10]] as const) ball(g, X(x + dx * s), Y(y + dy * s), r * s * u, r * s * 1.05 * u, night ? '#2c3f7a' : '#7fc04c', night ? '#101a44' : '#1c6440');
  }
  hill(74, 3, 40, 60, night ? '#0e1233' : '#4aa256', night ? '#080a22' : '#226a3c');
  if (!night) {
    const blooms = ['#ff5d7d', '#ffd23f', '#ffffff', '#ff8f3c', '#c78bff'];
    for (let i = 0; i < 40; i++) {
      const x = ((i * 53.1) % 340) - 26, y = 74 + ((i * 17.3) % 6), r = 1.3 + ((i * 11) % 4) * 0.25;
      g.fillStyle = blooms[i % blooms.length];
      g.beginPath(); g.arc(X(x), Y(y), r * u, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
}

const scenes = new Map<string, OffscreenCanvas>();
/** The photo at w x h px, made once per size. */
export function scene(w: number, h: number, night = false): OffscreenCanvas {
  const key = `${w}x${h}${night ? 'n' : ''}`;
  let c = scenes.get(key);
  if (!c) {
    c = new OffscreenCanvas(w, h);
    drawScene(c.getContext('2d')!, w, h, night);
    if (scenes.size > 24) scenes.delete(scenes.keys().next().value!);
    scenes.set(key, c);
  }
  return c;
}

let sheet: HTMLImageElement | null = null, sheetReady = false;
const waiting = new Set<() => void>();
/** Runs `fn` now if the ready-made pictures are here, else once they are. */
function whenSheet(fn: () => void): void {
  if (sheetReady) { fn(); return; }
  waiting.add(fn);
  if (sheet) return;
  sheet = new Image();
  sheet.onload = () => { sheetReady = true; for (const w of [...waiting]) w(); waiting.clear(); };
  sheet.onerror = () => { waiting.clear(); }; // tiles stay plain photos
  sheet.src = sheetUrl;
}

/** The photo with a look (or a mix) on all of it, from the sheet, filling w x h px of g (its middle, when the shape differs). */
function drawSheet(g: Ctx, row: number, w: number, h: number): void {
  if (row < 0 || !sheet || !sheetReady) return;
  const k = Math.max(w / SHEET_W, h / SHEET_H), sw = w / k, sh = h / k;
  g.drawImage(sheet, (SHEET_W - sw) / 2, row * SHEET_H + (SHEET_H - sh) / 2, sw, sh, 0, 0, w, h);
}

/** The outline a tile shows a look in: a wide brush stroke coming in from the right, a lasso loop, or everything. */
export type LookShape = 'stroke' | 'loop' | 'all';

function outline(g: Ctx, shape: LookShape, W: number, H: number, grow = 0): void {
  g.beginPath();
  if (shape === 'all') { g.rect(0, 0, W, H); return; }
  if (shape === 'stroke') {
    // a brush end: rounded, a little ragged
    const x = W * 0.27 - grow;
    g.moveTo(W + 9, -9);
    g.lineTo(x + H * 0.3, -9);
    g.bezierCurveTo(x - H * 0.05, H * 0.12, x + H * 0.16, H * 0.3, x - H * 0.04, H * 0.52);
    g.bezierCurveTo(x - H * 0.16, H * 0.72, x + H * 0.14, H * 0.86, x + H * 0.1, H + 9);
    g.lineTo(W + 9, H + 9);
    g.closePath();
    return;
  }
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = 1 + 0.1 * Math.sin(a * 3 + 1) + 0.05 * Math.cos(a * 5);
    const x = W / 2 + Math.cos(a) * (W * 0.4 * r + grow), y = H / 2 + Math.sin(a) * (H * 0.4 * r + grow);
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath();
}

/** Draws the still tile picture of a modifier on g (W x H px): the photo, and the look where it was painted. */
export function drawLookTile(g: Ctx, kind: LookKind, shape: LookShape, W: number, H: number): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  const day = scene(W, H), px = H / 34;
  if (kind === 'plain') { g.drawImage(day, 0, 0); return; }
  if (kind === 'lift') {
    // the piece lies a little away from the hole it left
    g.save();
    g.globalAlpha = 0.45;
    g.drawImage(day, 0, 0);
    g.restore();
    g.save();
    g.translate(W * 0.06, -H * 0.03);
    outline(g, 'loop', W * 0.88, H, 1.6 * px);
    g.shadowColor = 'rgba(20,12,40,0.55)'; g.shadowBlur = 5 * px; g.shadowOffsetX = 1.2 * px; g.shadowOffsetY = 2 * px;
    g.fillStyle = '#fffdf6';
    g.fill();
    g.shadowColor = 'transparent';
    outline(g, 'loop', W * 0.88, H);
    g.clip();
    g.drawImage(day, -W * 0.02, 0);
    g.restore();
    return;
  }
  g.drawImage(day, 0, 0);
  g.save();
  outline(g, shape, W, H);
  g.clip();
  if (kind === 'reveal') {
    g.drawImage(scene(W, H, true), 0, 0);
    // the photo's own shadow on what is behind it
    outline(g, shape, W, H);
    g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 5 * px; g.shadowOffsetX = 1.2 * px; g.shadowOffsetY = 1.8 * px;
    g.lineWidth = 2.5 * px;
    g.strokeStyle = 'rgba(10,8,30,0.5)';
    g.stroke();
  } else drawSheet(g, SHEET_KINDS.indexOf(kind), W, H);
  g.restore();
}

/** A canvas of W x H CSS px that is drawn now, and again once the ready-made pictures are loaded. */
function picture(W: number, H: number, draw: (g: Ctx, w: number, h: number) => void): HTMLCanvasElement {
  const dpr = window.devicePixelRatio || 1, c = el('canvas', 'bp-preview');
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d')!;
  draw(g, c.width, c.height);
  if (!sheetReady) whenSheet(() => draw(g, c.width, c.height));
  return c;
}

/** A modifier's tile picture (W x H CSS px). It fills in by itself once the ready-made pictures are loaded. */
export const lookPicture = (kind: LookKind, shape: LookShape, W: number, H: number): HTMLCanvasElement => picture(W, H, (g, w, h) => drawLookTile(g, kind, shape, w, h));

/** A ready-made mix's tile picture. */
export const mixPicture = (mix: Mix, W: number, H: number): HTMLCanvasElement => picture(W, H, (g, w, h) => {
  g.drawImage(scene(w, h), 0, 0);
  drawSheet(g, SHEET_KINDS.length + MIXES.indexOf(mix), w, h);
});

const NO_ASSETS: AssetCache = { get: () => undefined };

/** How much smaller than on the canvas a look's lengths are in the live sample (a drawing is seen at about this size). */
const SAMPLE_SCALE = 0.45;

/**
 * A modifier with its settings as they are, on the photo: `make` gives the stroke for a sample of W x H canvas px (the
 * look, its edge and opacity). Until the look can be drawn here, the ready-made picture shows.
 */
export function drawLookSample(c: HTMLCanvasElement, brush: LookBrush, shape: LookShape, make: (points: number[], closed: boolean) => StrokeItem): void {
  const kind = kindOf(brush), g = c.getContext('2d')! as unknown as OffscreenCanvasRenderingContext2D;
  const dpr = window.devicePixelRatio || 1, s = SAMPLE_SCALE * dpr, W = c.width / s, H = c.height / s;
  const pts: number[] = [];
  if (shape === 'loop') for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = 1 + 0.1 * Math.sin(a * 3 + 1) + 0.05 * Math.cos(a * 5);
    pts.push(W / 2 + Math.cos(a) * W * 0.4 * r, H / 2 + Math.sin(a) * H * 0.38 * r);
  } else for (let i = 0; i <= 30; i++) pts.push(W * 0.24 + (i / 30) * W * 0.6, H / 2 + Math.sin((i / 30) * Math.PI * 2) * H * 0.07);
  const it = make(pts, shape === 'loop'), look = it.look ?? defaultLook(kind);
  if (!lookReady(look)) {
    drawLookTile(g, kind, shape, c.width, c.height);
    if (!sheetReady) whenSheet(() => { if (!lookReady(look)) drawLookTile(g, kind, shape, c.width, c.height); });
    // try again soon, as long as the sample is on the page
    window.setTimeout(() => { if (c.isConnected) drawLookSample(c, brush, shape, make); }, 160);
    return;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(scene(c.width, c.height), 0, 0);
  const night = scene(c.width, c.height, true), off: [number, number] = kind === 'lift' ? [W * 0.05, -H * 0.06] : [0, 0];
  if (kind === 'lift') { g.save(); g.globalAlpha = 0.4; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.restore(); }
  const from = kind === 'lift' ? { from: [s, 0, 0, s, 0, 0] as StrokeItem['transform'] } : {};
  paintItems(g, [{ ...it, ...from, transform: [s, 0, 0, s, off[0] * s, off[1] * s] }], NO_ASSETS, { k: s, behind: () => night });
}
