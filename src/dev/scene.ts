/**
 * Looks in a real scene, through the compositor: two pictures and a drawing layer of modifiers over them.
 * /src/dev/scene.html?w=720 shows it; `await scene.check()` makes a run of edits and compares what the compositor drew
 * (it redraws only what changed) with a fresh one's picture: every line should say 0 pixels off.
 */
import { LAYER_LOOKS, LOOKS, defaultEdge, defaultLook, inkedLook, layerLook, setFx } from '../model/looks';
import { createProject } from '../model/project';
import type { BoilSetting, BrushId, DrawingLayer, EraseItem, ImageLayer, Item, Look, LookEdge, LookKind, Mat2D, Project, StrokeItem } from '../model/types';
import type { AssetCache } from '../render/brushes';
import { Compositor } from '../render/compositor';
import { samplePhoto } from './photo';

const q = new URLSearchParams(location.search);
const W = +(q.get('w') ?? 720), H = Math.round((W * 16) / 9), k = H / 1920;
const BOIL: BoilSetting = { type: (q.get('boil') ?? 'boil') as BoilSetting['type'], strength: +(q.get('s') ?? 50) };
const at = (x: number, y: number): Mat2D => [1, 0, 0, 1, x * k, y * k];

let n = 0;
const id = () => `i${n++}`;
const loop = (cx: number, cy: number, rx: number, ry: number, wob = 0.08): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 60; i++) {
    const t = (i / 60) * Math.PI * 2, r = 1 + wob * Math.sin(t * 3 + cx) + wob * 0.6 * Math.sin(t * 5 + cy);
    out.push((cx + Math.cos(t) * rx * r) * k, (cy + Math.sin(t) * ry * r) * k);
  }
  return out;
};
function look(kind: Exclude<LookKind, 'plain'>, points: number[], more: Partial<StrokeItem> = {}, set: Partial<Look> = {}, edge: LookEdge = defaultEdge(kind)): StrokeItem {
  return {
    id: id(), kind: 'stroke', brush: `look-${kind}`, color: '#d8433c', size: 80 * k, opacity: 1, points, boil: BOIL, seed: 7 * n, transform: at(0, 0),
    look: inkedLook({ ...defaultLook(kind, k), ...set }, '#d8433c', '#ffd23f'), edge, ...more,
  };
}
/** The same as a lasso piece: everything inside the loop. */
const piece = (kind: Exclude<LookKind, 'plain'>, points: number[], more: Partial<StrokeItem> = {}, set: Partial<Look> = {}, edge?: LookEdge): StrokeItem =>
  look(kind, points, { closed: true, ...more }, set, edge ?? defaultEdge(kind));
const pen = (points: number[], brush: BrushId = 'pen', size = 16, boil = BOIL): StrokeItem =>
  ({ id: id(), kind: 'stroke', brush, color: '#1b3a8a', size: size * k, opacity: 1, points: points.map((v) => v * k), boil, seed: 5, transform: at(0, 0) });
const erase = (points: number[], size = 60): EraseItem => ({ id: id(), kind: 'erase', size: size * k, points: points.map((v) => v * k), transform: at(0, 0) });

async function main() {
  const pics = new Map<string, ImageBitmap>();
  for (const a of ['a', 'b']) pics.set(a, samplePhoto(a === 'b').transferToImageBitmap()); // a place by day, over the same place after dark
  const assets: AssetCache = { get: (x) => pics.get(x) };
  const picture = (asset: string): ImageLayer => ({ kind: 'image', id: asset, name: asset, visible: true, opacity: 1, asset, w: 1080, h: 1920, transform: [k, 0, 0, k, 0, 0], boil: { type: 'none', strength: 0 }, posterize: 0 });
  const draw = (lid: string, items: Item[], more: Partial<DrawingLayer> = {}): DrawingLayer => ({ kind: 'drawing', id: lid, name: lid, visible: true, opacity: 1, items, ...more });
  const base = createProject({ name: 'scene', width: W, height: H, background: '#f4efe4' });
  const make = (layers: Project['layers']): Project => ({ ...base, layers, activeLayerId: layers[layers.length - 1].id });

  const window_ = piece('reveal', loop(820, 420, 190, 250), {}, {}, 'torn');
  const dots = piece('halftone', loop(330, 1500, 260, 280), {}, {}, 'white');
  const cut = piece('lift', loop(540, 780, 270, 400, 0.03), { transform: at(210, 640) }, {}, 'white');
  const items: Item[] = [
    look('bw', [100, 130, 300, 220, 520, 150, 760, 250].map((v) => v * k), { size: 150 * k }, {}, 'soft'),
    dots, window_, pen([120, 900, 300, 1000, 200, 1100, 420, 1180]), piece('zoom', loop(640, 720, 120, 120, 0), {}, { style: 'lens' }, 'white'),
    cut, look('paint', [700, 1700, 900, 1760, 1010, 1850].map((v) => v * k), { size: 170 * k }),
  ];
  const under = draw('under', [pen([60, 700, 500, 640, 1000, 760], 'marker', 60)]);
  const scene = make([picture('b'), picture('a'), under, draw('top', items)]);

  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.width = W; canvas.height = H;
  const comp = new Compositor(canvas);
  const show = (p: Project, bf = 0, cel = 0) => { comp.setProject(p, assets); const t = performance.now(); comp.render(bf, null, { cel }); return performance.now() - t; };

  const grab = (c: HTMLCanvasElement | OffscreenCanvas): Uint8ClampedArray => {
    const o = new OffscreenCanvas(W, H), g = o.getContext('2d')!;
    g.drawImage(c, 0, 0);
    return g.getImageData(0, 0, W, H).data;
  };
  const top = (p: Project, f: (items: Item[]) => Item[], lid = 'top'): Project => ({ ...p, layers: p.layers.map((l) => (l.id === lid && l.kind === 'drawing' ? { ...l, items: f(l.items) } : l)) });

  /** `see`: shows where step `see` differs (red), instead of checking them all. */
  async function check(see = ''): Promise<string[]> {
    const fx = (p: Project, lid: string, kinds: LookKind[]) => setFx(p, lid, { list: kinds.map((x, i) => layerLook(x, `f${i}`, W, H, '#d8433c', '#ffd23f')) });
    const steps: [string, (p: Project) => Project][] = [
      ['start', (p) => p],
      ['a pen line on top', (p) => top(p, (it) => [...it, pen([500, 1300, 700, 1420, 900, 1300])])],
      ['a line on the layer under the looks', (p) => top(p, (it) => [...it, pen([100, 1380, 600, 1560], 'marker', 40)], 'under')],
      ['the cut-out moved', (p) => top(p, (it) => it.map((x) => (x.id === cut.id ? { ...x, transform: at(-120, 760) } : x)))],
      ['a line under what was cut out', (p) => top(p, (it) => [...it, pen([420, 700, 660, 800], 'marker', 50)], 'under')],
      ['an eraser across', (p) => top(p, (it) => [...it, erase([100, 1500, 800, 1420])])],
      ['another halftone', (p) => top(p, (it) => [...it, piece('halftone', loop(800, 1150, 160, 160), {}, {}, 'torn')])],
      ['undone', (p) => top(p, (it) => it.slice(0, -1))],
      ['the window gone', (p) => top(p, (it) => it.filter((x) => x.id !== window_.id))],
      ['the layer half see-through', (p) => ({ ...p, layers: p.layers.map((l) => (l.id === 'top' ? { ...l, opacity: 0.5 } : l)) })],
      ['a line on it', (p) => top(p, (it) => [...it, pen([200, 300, 420, 420, 300, 600])])],
      ['looks on the layer under', (p) => fx(p, 'under', ['misprint', 'halftone'])],
      ['a line on that', (p) => top(p, (it) => [...it, pen([600, 300, 720, 520], 'marker', 30)], 'under')],
      ['looks on the picture', (p) => fx(p, 'a', ['tracing', 'riso'])],
      ['a line over that', (p) => top(p, (it) => [...it, pen([700, 900, 960, 1100], 'marker', 30)], 'under')],
      ['looks on the layer of looks', (p) => fx({ ...p, layers: p.layers.map((l) => (l.id === 'top' ? { ...l, opacity: 1 } : l)) }, 'top', ['bw'])],
      ['a line on it', (p) => top(p, (it) => [...it, pen([760, 200, 960, 320], 'marker', 30)])],
      ['ten more pieces, each with a line', (p) => top(p, (it) => [...it, ...Array.from({ length: 10 }, (_, i) => [piece(i % 2 ? 'riso' : 'photocopy', loop(150 + i * 80, 250 + i * 130, 70, 60), {}, {}, 'white'), pen([100 + i * 80, 250 + i * 130, 220 + i * 80, 270 + i * 130])]).flat()])],
      ['a line after them', (p) => top(p, (it) => [...it, pen([80, 1800, 500, 1850])])],
    ];
    const out: string[] = [];
    const a = new OffscreenCanvas(W, H), live = new Compositor(a);
    let p = scene;
    for (const [name, edit] of steps) {
      p = edit(p);
      live.setProject(p, assets);
      for (const bf of [0, 1]) {
        const t = performance.now();
        live.render(bf, null, { cel: 0 });
        const got = grab(a), ms = performance.now() - t;
        const b = new OffscreenCanvas(W, H), fresh = new Compositor(b);
        fresh.setProject(p, assets);
        fresh.render(bf, null, { cel: 0 });
        const want = grab(b);
        fresh.dispose();
        let off = 0, most = 0;
        const box = [W, H, 0, 0], red = see === `${name} @${bf}` ? new ImageData(W, H) : null;
        for (let i = 0; i < got.length; i++) {
          const d = Math.abs(got[i] - want[i]);
          if (d > most) most = d;
          if (d <= 3) continue;
          off++;
          if (red) red.data.set([255, 0, 0, 255], (i >> 2) * 4);
          const x = (i >> 2) % W, y = Math.floor((i >> 2) / W);
          box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
        }
        if (red) {
          const c = document.createElement('canvas');
          c.width = W; c.height = H;
          c.style.cssText = 'position:fixed;left:560px;top:0';
          c.getContext('2d')!.putImageData(red, 0, 0);
          document.body.append(c);
          live.dispose();
          return [`${off} off`];
        }
        out.push(`${name} @${bf}: ${off} off, most ${most}, ${Math.round(ms)}ms${off ? ` in ${box.join(' ')}` : ''}`);
      }
      await new Promise((r) => setTimeout(r));
    }
    live.dispose();
    return out;
  }
  /** Does each look and style read only as far as it says? The sheet it reads is painted white, then black, before drawing: the picture must not change. */
  async function reach(only = '', big = 1): Promise<string[]> {
    const out: string[] = [];
    const a = new OffscreenCanvas(W, H), live = new Compositor(a), gl = a.getContext('webgl2')!;
    const works = (live as unknown as { work: Map<string, { fbo: WebGLFramebuffer }> }).work;
    const drawn = (p: Project, tone: number): Uint8ClampedArray => {
      live.setProject({ ...p, background: tone ? '#ffffff' : '#fffffe' }, assets); // so that all of it is drawn again
      const u = works.get('under');
      if (u) { gl.bindFramebuffer(gl.FRAMEBUFFER, u.fbo); gl.disable(gl.SCISSOR_TEST); gl.clearColor(tone, tone, tone, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
      live.render(0, null, { cel: 0 });
      return grab(a);
    };
    for (const kind of LAYER_LOOKS) {
      if (kind === 'plain' || (only && !only.split(',').includes(kind))) continue;
      for (const [style] of LOOKS[kind].styles ?? [['', '']]) {
        const set = { size: defaultLook(kind, k).size * big, amount: 100, ...(style ? { style } : {}) };
        const p = make([picture('b'), draw('top', [look(kind, loop(540, 900, 220, 220, 0.02), { closed: true, seed: 3 }, set, 'clean')])]);
        drawn(p, 0);
        const x = drawn(p, 0), y = drawn(p, 1);
        let off = 0, most = 0;
        for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > most) most = d; if (d > 1) off++; }
        out.push(`${kind} ${style}: ${off} off, most ${most}`);
        await new Promise((r) => setTimeout(r));
      }
    }
    live.dispose();
    return out;
  }
  show(scene, +(q.get('bf') ?? 0));
  Object.assign(window, { scene: { comp, project: scene, assets, show, check, reach, setFx, layerLook, W, H } });
  document.title = 'ready';
}
void main();
