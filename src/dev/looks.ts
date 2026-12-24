/**
 * Every look over the seaside picture, to judge them by eye: /src/dev/looks.html?from=0&n=12 (contact sheet, cropped 1:1)
 * or &look=halftone (all its styles, whole). `night`: after dark, `w`: drawing width, `lay`: which laying, `amt` / `size`.
 */
import { LOOKS, LOOK_KINDS, defaultLook, inkedLook } from '../model/looks';
import type { Look, LookKind } from '../model/types';
import { paintLook } from '../render/look-paint';
import { samplePhoto } from './photo';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? +q.get(k)! : d);

function main() {
  const img = samplePhoto(q.has('night'));
  const W = num('w', 1080), H = Math.round((W * img.height) / img.width), k = Math.max(W, H) / 1920;
  const only = q.get('look')?.split(',') as LookKind[] | undefined;
  const all: Look[] = [];
  for (const kind of only ?? LOOK_KINDS.filter((x) => x !== 'plain' && x !== 'reveal' && x !== 'lift')) {
    const d = defaultLook(kind, k);
    for (const [style] of LOOKS[kind].styles ?? [['']]) {
      if (q.has('style') && q.get('style') !== style) continue;
      const l = { ...d, ...(style ? { style } : {}) };
      if (q.has('amt')) l.amount = num('amt', 50);
      if (q.has('size')) l.size = num('size', 10);
      all.push(inkedLook(l, '#d8433c', '#ffd23f'));
    }
  }
  const from = num('from', 0), n = num('n', 99), show = num('show', only ? 0 : 300), cx = num('x', 0.42), cy = num('y', 0.42), scale = num('scale', only ? 0.36 : 1);
  const sheet = document.getElementById('sheet')!;
  let ms = 0;
  const times: [string, number, number][] = [];
  for (const look of all.slice(from, from + n)) {
    const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, W, H);
    const t = performance.now();
    const ok = paintLook(g, look, { lay: num('lay', 1), k });
    const one = performance.now() - t;
    ms += one;
    // A second go, with the program already made: what a frame costs.
    const again = new OffscreenCanvas(W, H), ag = again.getContext('2d')!;
    ag.drawImage(img, 0, 0, W, H);
    const t2 = performance.now();
    paintLook(ag, look, { lay: num('lay', 1) + 1, k });
    ag.getImageData(0, 0, 1, 1);
    const two = performance.now() - t2;
    times.push([`${look.kind} ${look.style ?? ''}`, Math.round(one), Math.round(two)]);
    const out = document.createElement('canvas'), fig = document.createElement('figure');
    if (show) { out.width = out.height = show; out.getContext('2d')!.drawImage(c, -Math.round(cx * W - show / 2), -Math.round(cy * H - show / 2)); }
    else { out.width = Math.round(W * scale); out.height = Math.round(H * scale); const o = out.getContext('2d')!; o.imageSmoothingQuality = 'high'; o.drawImage(c, 0, 0, out.width, out.height); }
    const cap = document.createElement('figcaption');
    cap.textContent = `${LOOKS[look.kind].label} ${look.style ?? ''}${ok ? '' : ' FAILED'} ${Math.round(one)}/${Math.round(two)}ms`;
    fig.append(out, cap);
    sheet.append(fig);
  }
  document.title = `done ${Math.round(ms)}ms`;
  (window as unknown as { __times: unknown }).__times = times;
}
main();
