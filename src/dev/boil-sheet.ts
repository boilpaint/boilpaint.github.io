/**
 * Makes src/ui/boils.webp, the moving pictures on the tiles of the Boil settings: a line moved by the real shaders, a row
 * for each way to move and each thing that goes on top (BOIL_ROWS), a column for each step. Only its see-through part
 * counts: the tiles color it in. Run it again when a boil changes: open /src/dev/boil-sheet.html and save the picture it
 * links to (or give ?save=<address> to have it sent there).
 */
import type { Extra, Move } from '../model/boils';
import type { BoilSetting, Project, StrokeItem } from '../model/types';
import { Compositor } from '../render/compositor';
import { BOIL_ROWS, BOIL_STEPS } from '../ui/boil-panel';

/** A tile's picture, and how much bigger it is worked out. */
const W = 116, H = 52, S = 2;

const still: BoilSetting = { type: 'none', strength: 0 };
/** What reads best this small. */
const SMALL: Record<Move | Extra, BoilSetting> = {
  boil: { type: 'boil', strength: 170, wide: -20 }, shake: { type: 'shake', strength: 170 }, wave: { type: 'wave', strength: 130, wide: -45 }, slices: { type: 'slices', strength: 110, wide: -10 },
  drip: { type: 'drip', strength: 62, wide: -30 }, reshuffle: { type: 'reshuffle', strength: 260 }, none: still,
  sparkle: { ...still, fx: { sparkle: { amount: 62, size: 40, shape: 'star', color: '#000000', around: true } } }, glow: { ...still, fx: { glow: { amount: 100, size: 30 } } },
  echo: { ...still, fx: { echo: { amount: 45, far: 17 } } }, chalk: { ...still, fx: { chalk: { amount: 50, size: 6 } } }, shimmer: still,
};
/** How dark the line is, where something else is to stand out from it, or on each step. */
const SHADE: Partial<Record<Move | Extra, number[]>> = { sparkle: [0.4], shimmer: [1, 0.35, 0.75, 0.5] };

function picture(comp: Compositor, k: Move | Extra, step: number): Uint8ClampedArray {
  const w = W * S, h = H * S, shades = SHADE[k] ?? [1], grey = Math.round(255 * (1 - shades[step % shades.length])).toString(16).padStart(2, '0');
  const high = k === 'drip' ? 0.36 : 0.5, points = Array.from({ length: 41 }, (_, i) => [w * (0.13 + 0.74 * (i / 40)), h * (high - 0.2 * Math.sin((i / 40) * Math.PI * 2))]).flat();
  const line: StrokeItem = { id: k, kind: 'stroke', brush: 'pen', color: `#${grey}${grey}${grey}`, size: 17, opacity: 1, points, boil: SMALL[k], seed: 7, transform: [1, 0, 0, 1, 0, 0] };
  const p: Project = {
    id: k, name: '', width: w, height: h, background: '#ffffff', timing: { hold: 3, frames: BOIL_STEPS }, activeLayerId: 'l', createdAt: 0, updatedAt: 0,
    layers: [{ kind: 'drawing', id: 'l', name: '', visible: true, opacity: 1, items: [line] }],
  };
  comp.setProject(p, { get: () => undefined });
  comp.render(step, { scale: 1, tx: 0, ty: 0, rotation: 0 });
  const small = new OffscreenCanvas(W, H), g = small.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = 255 - d[i]; d[i] = d[i + 1] = d[i + 2] = 0; }
  return d;
}

const canvas = new OffscreenCanvas(W * S, H * S);
async function main(): Promise<void> {
  const comp = new Compositor(canvas), sheet = document.createElement('canvas');
  sheet.width = W * BOIL_STEPS; sheet.height = H * BOIL_ROWS.length;
  const g = sheet.getContext('2d')!;
  BOIL_ROWS.forEach((k, row) => { for (let i = 0; i < BOIL_STEPS; i++) g.putImageData(new ImageData(picture(comp, k, i) as Uint8ClampedArray<ArrayBuffer>, W, H), i * W, row * H); });
  document.body.appendChild(sheet);
  const blob = await new Promise<Blob>((done) => sheet.toBlob((b) => done(b!), 'image/webp', 0.9)), a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'boils.webp';
  a.textContent = `boils.webp, ${Math.round(blob.size / 1024)} KB`;
  document.body.appendChild(a);
  const save = new URLSearchParams(location.search).get('save');
  if (save) await fetch(save, { method: 'POST', body: blob });
  document.title = 'ready';
}
void main();
