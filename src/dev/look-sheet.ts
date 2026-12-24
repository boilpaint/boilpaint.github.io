/**
 * Makes src/ui/looks.webp, the ready-made pictures on the Modify tiles: the sample photo with each look on it, drawn by
 * the real shaders. Run it again when a look changes: open /src/dev/look-sheet.html and save the picture it links to
 * (or give ?save=<address> to have it sent there).
 */
import { defaultLook, inkedLook, MIXES, scaledLook } from '../model/looks';
import type { Look, LookKind } from '../model/types';
import { paintLook } from '../render/look-paint';
import { drawScene, SHEET_H, SHEET_KINDS, SHEET_W } from '../ui/look-sample';

/** What reads best this small, where that isn't how a look starts out: its lengths are px of the sheet. */
const SMALL: Partial<Record<LookKind, Partial<Look>>> = {
  halftone: { size: 5, amount: 50 }, bw: { size: 45 }, paper: { size: 60, amount: 95 }, riso: { size: 3, amount: 40 }, photocopy: { amount: 55 }, cutpaper: { size: 5, amount: 40 }, tracing: { size: 3, amount: 60 },
  mosaic: { size: 10 }, misprint: { size: 6 }, engrave: { size: 3.4, amount: 38 }, pencil: { size: 1.6, amount: 60 }, paint: { size: 11 }, crayon: { size: 6 }, strips: { size: 16, amount: 75 },
  drag: { size: 34, amount: 80 }, crumple: { size: 34, amount: 90 }, glitter: { size: 3.5 }, foil: { size: 26 },
};

/** Worked out twice as big, so fine patterns come out smooth. */
const S = 2;

/** The photo with looks on it, one after another. */
function shown(looks: (Partial<Look> & { kind: LookKind })[]): { c: OffscreenCanvas; ok: boolean } {
  const c = new OffscreenCanvas(SHEET_W * S, SHEET_H * S), g = c.getContext('2d')!;
  drawScene(g, c.width, c.height);
  let ok = true;
  for (const o of looks) {
    const { size: _, ...rest } = o, look = scaledLook(inkedLook({ ...defaultLook(o.kind), ...rest, ...SMALL[o.kind], ...(o.amount !== undefined ? { amount: o.amount } : {}) }, '#e0447c', '#ffd23f'), S);
    ok = paintLook(g, look, { lay: 1, k: 0.55 * S }) && ok;
  }
  return { c, ok };
}

/** Looks that take turns, side by side as slanted pieces. */
function sideBySide(looks: (Partial<Look> & { kind: LookKind })[]): { c: OffscreenCanvas; ok: boolean } {
  const c = new OffscreenCanvas(SHEET_W * S, SHEET_H * S), g = c.getContext('2d')!, n = looks.length;
  let ok = true;
  // the tiles show the middle of a sheet picture
  const L = 28 * S, R = (SHEET_W - 28) * S, x = (i: number) => (i <= 0 ? -99 : i >= n ? c.width + 99 : L + ((R - L) * i) / n), slant = 10 * S;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  looks.forEach((o, i) => {
    const one = shown([o]), gap = 1.4 * S;
    ok = ok && one.ok;
    g.save();
    g.beginPath();
    g.moveTo(x(i) + slant / 2 + gap / 2, 0); g.lineTo(x(i + 1) + slant / 2 - gap / 2, 0); g.lineTo(x(i + 1) - slant / 2 - gap / 2, c.height); g.lineTo(x(i) - slant / 2 + gap / 2, c.height);
    g.clip();
    g.drawImage(one.c, 0, 0);
    g.restore();
  });
  return { c, ok };
}

async function main(): Promise<void> {
  const sheet = document.createElement('canvas');
  const rows = [
    ...SHEET_KINDS.map((kind) => ({ name: kind as string, make: () => shown([{ kind }]) })),
    ...MIXES.map((m) => ({ name: m.label, make: () => (m.turns ? sideBySide(m.list) : shown(m.list)) })),
  ];
  sheet.width = SHEET_W; sheet.height = SHEET_H * rows.length;
  const s = sheet.getContext('2d')!;
  const box = document.getElementById('sheet')!;
  rows.forEach(({ name, make }, i) => {
    const { c, ok } = make();
    s.imageSmoothingQuality = 'high';
    s.drawImage(c, 0, i * SHEET_H, SHEET_W, SHEET_H);
    const one = document.createElement('canvas'), fig = document.createElement('figure'), cap = document.createElement('figcaption');
    one.width = SHEET_W; one.height = SHEET_H;
    one.getContext('2d')!.drawImage(sheet, 0, -i * SHEET_H);
    cap.textContent = name + (ok ? '' : ' FAILED');
    fig.append(one, cap);
    box.append(fig);
  });
  const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, 'image/webp', 0.86));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'looks.webp';
  a.textContent = `looks.webp, ${Math.round(blob.size / 1024)} KB`;
  document.body.prepend(a);
  const to = new URLSearchParams(location.search).get('save');
  if (to) {
    history.replaceState(null, '', location.pathname); // once: the saved file reloads this page
    await fetch(to, { method: 'POST', body: blob, mode: 'no-cors' });
  }
  document.title = `done ${Math.round(blob.size / 1024)} KB`;
}
void main();
