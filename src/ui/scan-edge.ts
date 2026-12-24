import type { SheetEdge } from '../model/scan';
import { el } from './dom';
import { scene } from './look-sample';

const EDGES: [SheetEdge, string][] = [['fill', 'Filled in'], ['plain', 'Plain'], ['shadow', 'Shadow']];
const W = 176, H = 106;

/** A shifted sheet up close, with what shows past its edge. */
function edgePicture(edge: SheetEdge): HTMLCanvasElement {
  const c = el('canvas', 'bp-paper-swatch'), g = c.getContext('2d')!, sheet = scene(W, H);
  c.width = W; c.height = H;
  g.fillStyle = '#d3cedd';
  g.fillRect(0, 0, W, H);
  g.translate(W / 2 + 15, H / 2 + 11);
  g.rotate(-0.075);
  if (edge === 'shadow') { g.shadowColor = 'rgba(40,30,60,0.75)'; g.shadowBlur = 12; }
  // Filled in: the picture goes on past its edges, mirrored.
  const around = edge === 'fill' ? [-1, 0, 1] : [0];
  for (const i of around) for (const j of around) {
    g.save();
    g.translate(i * W, j * H);
    g.scale(i ? -1 : 1, j ? -1 : 1);
    g.drawImage(sheet, -W / 2 - (i ? 0.5 : 0), -H / 2 - (j ? 0.5 : 0), W + (i ? 1 : 0), H + (j ? 1 : 0)); // a hair over the seam
    g.restore();
  }
  return c;
}

/** The three kinds of sheet edge as small pictures to pick from. */
export function edgeChoices(value: SheetEdge, set: (e: SheetEdge) => void): HTMLElement {
  const grid = el('div', 'bp-paper-grid');
  for (const [id, name] of EDGES) {
    const b = el('button', 'bp-paper-pick');
    b.type = 'button';
    b.classList.toggle('on', id === value);
    b.append(edgePicture(id), el('span', '', name));
    b.addEventListener('click', () => {
      for (const x of grid.children) x.classList.toggle('on', x === b);
      set(id);
    });
    grid.appendChild(b);
  }
  return grid;
}
