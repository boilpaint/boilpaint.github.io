import type { PenLine } from './pen-line';

type Ctx = OffscreenCanvasRenderingContext2D;

/** A canvas color at part of its strength. */
function faded(css: string, a: number): string {
  const v = /^#[0-9a-f]{6}$/i.test(css) ? parseInt(css.slice(1), 16) : -1;
  if (v >= 0) return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a.toFixed(4)})`;
  const [r, g, b, own = 1] = (css.match(/[\d.]+/g) ?? [0, 0, 0]).map(Number);
  return `rgba(${r},${g},${b},${(own * a).toFixed(4)})`;
}

/**
 * The outline of a line from A to B, as wide as each end: straight sides that touch both, a round front and, with `back`,
 * a round back. Without it the piece starts where its sides start.
 */
function outline(ctx: Ctx, ax: number, ay: number, ar: number, bx: number, by: number, br: number, back: boolean): void {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), slant = len > 0 ? (ar - br) / len : 1;
  ctx.beginPath();
  if (Math.abs(slant) >= 1) { const a = ar > br; ctx.arc(a ? ax : bx, a ? ay : by, Math.max(ar, br, 0), 0, Math.PI * 2); return; } // one end holds the other
  const to = Math.atan2(dy, dx), half = Math.acos(slant), l = to + half, r = to - half;
  ctx.moveTo(ax + Math.cos(l) * ar, ay + Math.sin(l) * ar);
  ctx.lineTo(bx + Math.cos(l) * br, by + Math.sin(l) * br);
  ctx.arc(bx, by, br, l, r, true);
  ctx.lineTo(ax + Math.cos(r) * ar, ay + Math.sin(r) * ar);
  if (back) ctx.arc(ax, ay, ar, r, l - Math.PI * 2, true);
  ctx.closePath();
}

/**
 * Paints a line in the current fillStyle, from the piece that ends in point `from` on. If its strength follows the pen,
 * each piece runs from the strength of one point to that of the next and takes the place of what is under it, so nothing
 * piles up; then `ctx` must be a layer of its own. Only the front of such a piece is round: a round back would show as a
 * disc in the piece before.
 */
export function paintLine(ctx: Ctx, l: PenLine, from = 0): void {
  const p = l.at, n = l.count, first = Math.max(n > 1 ? 1 : 0, from);
  if (first >= n) return;
  ctx.save();
  if (l.strong) paintStrong(ctx, p, n, first);
  else if (n > 1 && sameWidth(p, first - 1, n)) {
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = p[first * 4 - 2] * 2;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p[first * 4 - 4], p[first * 4 - 3]);
    for (let i = first; i < n; i++) ctx.lineTo(p[i * 4], p[i * 4 + 1]);
    ctx.stroke();
  } else for (let i = first; i < n; i++) {
    const b = i * 4, a = i ? b - 4 : 0;
    outline(ctx, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], true);
    ctx.fill();
  }
  ctx.restore();
}

function sameWidth(p: readonly number[], from: number, n: number): boolean {
  for (let i = from + 1; i < n; i++) if (Math.abs(p[i * 4 + 2] - p[from * 4 + 2]) > 1e-6) return false;
  return true;
}

function paintStrong(ctx: Ctx, p: readonly number[], n: number, first: number): void {
  const css = String(ctx.fillStyle);
  ctx.globalAlpha = 1;
  for (let i = first; i < n; i++) {
    const b = i * 4, a = i ? b - 4 : 0, ax = p[a], ay = p[a + 1], ar = p[a + 2], bx = p[b], by = p[b + 1], br = p[b + 2];
    if (ar <= 0 && br <= 0) continue;
    outline(ctx, ax, ay, ar, bx, by, br, i === 1);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    const len = Math.hypot(bx - ax, by - ay);
    if (Math.abs(p[a + 3] - p[b + 3]) < 0.003 || len < 1e-6) ctx.fillStyle = faded(css, p[b + 3]);
    else { // from where its sides start to where they end
      const ux = (bx - ax) / len, uy = (by - ay) / len, slant = Math.max(-1, Math.min(1, (ar - br) / len)), s = ar * slant, e = br * slant;
      const g = ctx.createLinearGradient(ax + ux * s, ay + uy * s, bx + ux * e, by + uy * e);
      g.addColorStop(0, faded(css, p[a + 3]));
      g.addColorStop(1, faded(css, p[b + 3]));
      ctx.fillStyle = g;
    }
    ctx.fill();
  }
}
