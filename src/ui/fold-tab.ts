import { el } from './dom';

/** Where on the window its panel sits. */
export type TabEdge = 'left' | 'right' | 'bottom';
export interface FoldTab { root: HTMLButtonElement; set(edge: TabEdge, folded: boolean): void }

const SLOP = 6; // px a tap may wander

/**
 * The small tab on the inner edge of a panel: a tap folds the panel or brings it back, a drag resizes it.
 * `drag` gets how far the pen has gone since it came down (px on the screen; `start`: the first time), then null when it lifts.
 */
export function foldTab(name: string, toggle: () => void, drag: (by: { x: number; y: number; start: boolean } | null) => void): FoldTab {
  const root = el('button', 'bp-tab');
  root.type = 'button';
  let from: { x: number; y: number } | null = null, moved = false;
  root.addEventListener('pointerdown', (e) => {
    from = { x: e.clientX, y: e.clientY };
    moved = false;
    try { root.setPointerCapture(e.pointerId); } catch { /* it still taps */ }
  });
  root.addEventListener('pointermove', (e) => {
    if (!from) return;
    const x = e.clientX - from.x, y = e.clientY - from.y, start = !moved;
    if (start && Math.hypot(x, y) < SLOP) return;
    moved = true;
    root.classList.add('on');
    drag({ x, y, start });
  });
  const end = () => {
    if (from && moved) drag(null);
    from = null;
    root.classList.remove('on');
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('click', (e) => { if (!moved || !e.detail) toggle(); moved = false; }); // (letting go after a drag clicks too; a key has no detail)
  return {
    root,
    set(edge, folded) {
      root.dataset.edge = edge;
      root.classList.toggle('folded', folded);
      root.title = folded ? `Show ${name}` : `Hide ${name} (drag to resize)`;
      root.setAttribute('aria-label', folded ? `Show ${name}` : `Hide ${name}`);
      root.setAttribute('aria-expanded', String(!folded));
    },
  };
}
