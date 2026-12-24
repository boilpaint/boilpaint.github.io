/** Every loose piece, each shape big and small. /src/dev/pieces.html?px=34 */
import { SHAPES, piece, type PieceKind, type RGB } from '../render/pieces';

const px = +(new URLSearchParams(location.search).get('px') ?? 34);
const only = new URLSearchParams(location.search).get('only')?.split(',');
const kinds = (Object.keys(SHAPES) as PieceKind[]).filter((k) => !only || only.includes(k));
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as RGB;
const COLORS = ['#ff9ecb', '#8fd0f5', '#e8b93a', '#e0193f', '#ffffff', '#3b7d4f'].map(rgb);
const c = document.getElementById('c') as HTMLCanvasElement;
const step = px * 2.9, row = px * 2.9;
c.width = 1540; c.height = Math.ceil(row * Math.ceil(kinds.length / 1)) + 10;
const g = c.getContext('2d')!;
g.fillStyle = '#efe8da'; g.fillRect(0, 0, c.width, c.height);
const times: string[] = [];
kinds.forEach((k, r) => {
  const t = performance.now();
  let x = step * 0.6, n = 0;
  for (let i = 0; x < c.width - step * 0.4; i++) {
    const v = i % SHAPES[k], col = COLORS[Math.floor(i / SHAPES[k]) % COLORS.length], small = i >= SHAPES[k] * 3;
    const s = piece(k, v, col, i % 5, small ? px * 0.45 : px, i * 0.7);
    g.drawImage(s.canvas, x - s.half, row * (r + 0.5) - s.half);
    x += small ? step * 0.5 : step;
    n++;
  }
  times.push(`${k} ${((performance.now() - t) / n).toFixed(1)}ms`);
});
document.title = 'ready ' + times.join(', ');
