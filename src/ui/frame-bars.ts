import { el } from './dom';

/** A value over the frames, as one bar for each: drawn on with the pen when `draw` is given. */
export interface Bars {
  count: number;
  /** The frame shown, or -1. */
  at: number;
  /** 0..1. */
  value(f: number): number;
  /** Whether frame f was set by hand (the others carry on from the frame before). */
  own?(f: number): boolean;
  /** The pen went over the bars: the new values, null where it hasn't been. */
  draw?(vals: (number | null)[]): void;
  /** The pen was lifted. */
  done?(): void;
}

const HEIGHT = 46, FOOT = 5;

export function frameBars(o: Bars): HTMLCanvasElement {
  const c = el('canvas', 'bp-bars' + (o.draw ? ' draws' : ''));
  const drawn: (number | null)[] = Array.from({ length: o.count }, () => null);
  const paint = () => {
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth || 260;
    c.width = Math.round(W * dpr); c.height = Math.round(HEIGHT * dpr);
    const g = c.getContext('2d')!, css = getComputedStyle(c), color = (v: string) => css.getPropertyValue(v).trim() || '#8266b8';
    const w = W / o.count, gap = w > 5 ? Math.min(3, w * 0.22) : 0, room = HEIGHT - FOOT - 3;
    g.scale(dpr, dpr);
    for (let f = 0; f < o.count; f++) {
      const v = Math.max(0, Math.min(1, drawn[f] ?? o.value(f))), x = f * w + gap / 2, h = Math.max(1.5, v * room), set = !o.own || o.own(f) || drawn[f] !== null;
      g.fillStyle = color(f === o.at ? '--bp-accent' : '--bp-line2');
      g.globalAlpha = f === o.at ? 1 : set ? 0.62 : 0.3;
      g.beginPath();
      g.roundRect(x, HEIGHT - FOOT - h, Math.max(0.6, w - gap), h, Math.min(3, (w - gap) / 2, h / 2));
      g.fill();
      if (o.own && o.own(f) && w > 4) { // a small mark where a frame has settings of its own, as in the timeline
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x + (w - gap) / 2, HEIGHT - 2, 1.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  if (o.draw) {
    let last: [f: number, v: number] | null = null;
    const at = (e: PointerEvent): [number, number] => {
      const r = c.getBoundingClientRect(), k = r.height / HEIGHT;
      return [Math.max(0, Math.min(o.count - 1, Math.floor(((e.clientX - r.left) / r.width) * o.count))), Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 3 * k) / ((HEIGHT - FOOT - 3) * k)))];
    };
    const go = (e: PointerEvent) => {
      const [f, v] = at(e), [f0, v0] = last ?? [f, v];
      for (let i = Math.min(f, f0); i <= Math.max(f, f0); i++) drawn[i] = f === f0 ? v : v0 + ((v - v0) * (i - f0)) / (f - f0); // a quick pen skips frames: a line between
      last = [f, v];
      paint();
      o.draw!([...drawn]);
    };
    c.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      e.stopPropagation();
      c.setPointerCapture(e.pointerId);
      last = null;
      go(e);
    });
    c.addEventListener('pointermove', (e) => { if (last) go(e); });
    const end = () => { if (last) { last = null; o.done?.(); } };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }
  requestAnimationFrame(paint); // its width is known once it is on the page
  return c;
}
