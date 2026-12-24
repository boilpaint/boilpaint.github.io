import { MATERIALS } from '../model/materials';
import { MATERIAL_BRUSHES, strokeSpill } from '../model/mixed-media';
import type { Bits, MaterialBrush, StrokeItem } from '../model/types';
import { drawItem } from '../render/brushes';
import { LiveStroke } from '../ui/live-stroke';

// Every craft material as a stroke, a loop and a tap: /src/dev/materials.html?only=splatter,acrylic&size=60&k=1&lay=1&colors=two&amount=80&style=dots
const q = new URLSearchParams(location.search);
const only = (q.get('only')?.split(',') as MaterialBrush[] | undefined) ?? MATERIAL_BRUSHES;
const size = Number(q.get('size') ?? 60), k = Number(q.get('k') ?? 1), lay = Number(q.get('lay') ?? 0), amt = Number(q.get('amt') ?? 1);
const colW = Number(q.get('w') ?? 380), rowH = Number(q.get('h') ?? 230), cols = Math.max(1, Math.floor((innerWidth || 1500) / colW));
const color = q.get('color') ?? '#e23b6d', color2 = q.get('color2') ?? '#ffd23f';

const canvas = document.getElementById('c') as HTMLCanvasElement;
canvas.width = cols * colW; canvas.height = Math.ceil(only.length / cols) * rowH;
const out = canvas.getContext('2d')!;
const times: string[] = [];
only.forEach((brush, i) => {
  const x0 = (i % cols) * colW, y0 = Math.floor(i / cols) * rowH;
  const c = new OffscreenCanvas(colW, rowH), g = c.getContext('2d', { willReadFrequently: true })!;
  const m = MATERIALS[brush];
  const bits: Partial<Bits> = {};
  if (q.has('amount')) bits.amount = Number(q.get('amount'));
  if (q.has('colors')) bits.colors = q.get('colors') as Bits['colors'];
  if (q.has('style')) bits.style = q.get('style')!;
  const base: Omit<StrokeItem, 'points'> = {
    id: brush, kind: 'stroke', brush, color, color2, size, opacity: Number(q.get('opacity') ?? 1), seed: 1234 + i * 77, boil: 'none', transform: [k, 0, 0, k, 0, 0],
    bits: { ...m.def, ...bits }, ...(lay ? { lay: [lay, amt] as [number, number] } : {}),
  } as unknown as Omit<StrokeItem, 'points'>;
  const s: number[] = [], W = colW / k, H = rowH / k;
  for (let u = 0; u <= 1.0001; u += 1 / 60) s.push(W * (0.1 + 0.8 * u), H * (0.28 + 0.13 * Math.sin(u * 7)));
  const loop: number[] = [];
  for (let u = 0; u < 1; u += 1 / 48) { const a = u * Math.PI * 2, r = 1 + 0.12 * Math.sin(a * 3); loop.push(W * (0.36 + 0.24 * Math.cos(a) * r), H * (0.73 + 0.2 * Math.sin(a) * r)); }
  const t0 = performance.now();
  drawItem(g, { ...base, points: s } as StrokeItem, { get: () => undefined });
  const t1 = performance.now();
  drawItem(g, { ...base, id: 'l', points: loop, closed: true, seed: 99 + i } as StrokeItem, { get: () => undefined });
  const t2 = performance.now();
  drawItem(g, { ...base, id: 't', points: [W * 0.82, H * 0.73], seed: 5 + i } as StrokeItem, { get: () => undefined });
  g.getImageData(0, 0, 1, 1);
  times.push(`${brush} ${(t1 - t0).toFixed(0)}/${(t2 - t1).toFixed(0)}`);
  out.drawImage(c, x0, y0);
  out.fillStyle = '#5a4a44';
  out.font = '12px sans-serif';
  out.fillText(m.label, x0 + 6, y0 + 14);
});
/** time('acrylic', 5): ms for each of 5 strokes, one after another. */
(window as unknown as { time: unknown }).time = (brush: MaterialBrush, n = 5): number[] => {
  const c = new OffscreenCanvas(1080, 1200), g = c.getContext('2d')!, s: number[] = [];
  for (let u = 0; u <= 1.0001; u += 1 / 60) s.push(1080 * (0.1 + 0.8 * u), 1200 * (0.28 + 0.13 * Math.sin(u * 7)));
  return Array.from({ length: n }, (_, i) => {
    const t = performance.now();
    drawItem(g, { id: 't' + i, kind: 'stroke', brush, color, color2, size, opacity: 1, seed: 40 + i, boil: 'none', transform: [1, 0, 0, 1, 0, 0], points: s, bits: MATERIALS[brush].def } as unknown as StrokeItem, { get: () => undefined });
    createImageBitmap(c);
    return Math.round(performance.now() - t);
  });
};
const none = { get: () => undefined };
const make = (brush: MaterialBrush, points: number[], more: Partial<StrokeItem> = {}): StrokeItem => ({
  id: 'x', kind: 'stroke', brush, color, color2, size: 60, opacity: 1, seed: 77, boil: 'none', transform: [1, 0, 0, 1, 0, 0], points, bits: MATERIALS[brush].def, ...more,
} as unknown as StrokeItem);
/** What a frame costs while drawing: the script's part, and until the picture is really there. */
(window as unknown as { speed: unknown }).speed = async (brush: MaterialBrush, S = 60, scale = 1): Promise<string> => {
  const wave: number[] = [], part = make(brush, [], { size: S }), l = new LiveStroke(part, none), v = document.createElement('canvas');
  v.width = 1400; v.height = 900;
  const g = v.getContext('2d')! as unknown as OffscreenCanvasRenderingContext2D, js: number[] = [], all: number[] = [];
  for (let u = 0; u <= 1.0001; u += 1 / 240) wave.push(100 + 1100 * u, 420 + 250 * Math.sin(u * 14));
  for (let i = 0; i < wave.length; i += 6) {
    part.points.push(...wave.slice(i, i + 6));
    const t = performance.now();
    g.clearRect(0, 0, 1400, 900);
    l.render(g, [scale, 0, 0, scale, 0, 0], []);
    js.push(performance.now() - t);
    (await createImageBitmap(v)).close();
    all.push(performance.now() - t);
  }
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1].toFixed(1) + '/' + a[Math.floor(a.length * 0.95)].toFixed(1);
  return `${brush} ${S}: script ${mid(js)}, all ${mid(all)}`;
};
/** How far each material paints beyond its points, against what strokeSpill allows; and how a stroke drawn bit by bit differs from one drawn at once. */
(window as unknown as { check: unknown }).check = (): string[] => {
  const bad: string[] = [];
  const wave: number[] = [], loop: number[] = [];
  for (let u = 0; u <= 1.0001; u += 1 / 80) wave.push(300 + 400 * u, 420 + 90 * Math.sin(u * 8));
  for (let u = 0; u < 1; u += 1 / 60) loop.push(500 + 160 * Math.cos(u * 6.2832), 500 + 110 * Math.sin(u * 6.2832));
  for (const brush of MATERIAL_BRUSHES) {
    const cases: [string, StrokeItem][] = [['stroke', make(brush, wave)], ['loop', make(brush, loop, { closed: true })], ['tap', make(brush, [500, 500])], ['laid 2', make(brush, wave, { lay: [2, 1] })],
      ['full', make(brush, wave, { bits: { ...MATERIALS[brush].def, amount: 100 } })], ['soft', make(brush, wave, { w: wave.map((_, i) => 0.3 + (i % 7) / 10), opacity: 0.5 })]];
    for (const [name, it] of cases) {
      const c = new OffscreenCanvas(1000, 1000), g = c.getContext('2d', { willReadFrequently: true })!;
      drawItem(g, it, none);
      const d = g.getImageData(0, 0, 1000, 1000).data, can = it.size / 2 + strokeSpill(brush, it.size, it.points);
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let i = 0; i < 1e6; i++) if (d[i * 4 + 3] > 2) { const x = i % 1000, y = (i / 1000) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const xs = it.points.filter((_, i) => i % 2 === 0), ys = it.points.filter((_, i) => i % 2 === 1);
      const over = Math.max(Math.min(...xs) - x0, Math.min(...ys) - y0, x1 - Math.max(...xs), y1 - Math.max(...ys));
      if (x1 < 0) bad.push(`${brush} ${name}: empty`);
      if (over > can) bad.push(`${brush} ${name}: ${Math.round(over)} px out, ${can} allowed`);
      if (name === 'stroke' && over < can * 0.4) bad.push(`${brush}: only ${Math.round(over)} of ${can} px used`);
    }
    // bit by bit
    const full = make(brush, wave), part = { ...full, points: [] as number[] }, l = new LiveStroke(part, none);
    const c = new OffscreenCanvas(1000, 1000), g = c.getContext('2d', { willReadFrequently: true })!, at: number[] = [];
    for (let i = 0; i < wave.length; i += 6) {
      part.points.push(...wave.slice(i, i + 6));
      const n = wave.length, t = performance.now();
      g.clearRect(0, 0, 1000, 1000);
      l.render(g, [1, 0, 0, 1, 0, 0], i + 6 < n ? [wave[Math.min(n - 2, i + 8)] + 9, wave[Math.min(n - 1, i + 9)] - 14] : []);
      g.getImageData(0, 0, 1, 1);
      at.push(performance.now() - t);
    }
    const whole = new OffscreenCanvas(1000, 1000), w = whole.getContext('2d', { willReadFrequently: true })!;
    drawItem(w, full, none);
    const a = g.getImageData(0, 0, 1000, 1000).data, b = w.getImageData(0, 0, 1000, 1000).data;
    let off = 0, sum = 0;
    for (let i = 0; i < a.length; i += 4) { const e = Math.max(Math.abs(a[i + 3] - b[i + 3]), (Math.abs(a[i] - b[i]) * b[i + 3]) / 255); if (e > 40) off++; if (b[i + 3] > 9) sum++; }
    at.sort((x, y) => x - y);
    bad.push(`${brush} live: ${((off / sum) * 100).toFixed(1)}% differs, ${at[at.length >> 1].toFixed(1)} ms a frame, worst ${at[at.length - 1].toFixed(0)}`);
    if (q.has('live')) { const el = document.createElement('div'); el.style.cssText = 'display:inline-block'; for (const s of [c, whole]) { const v = document.createElement('canvas'); v.width = 560; v.height = 330; v.getContext('2d')!.drawImage(s, -230, -260); el.append(v); } document.body.append(el); }
  }
  return bad;
};
document.title = 'ready ' + times.join(', ');
