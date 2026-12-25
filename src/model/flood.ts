export interface FloodResult { mask: Uint8Array; x: number; y: number; w: number; h: number }

/** 4-connected scanline flood fill. A pixel joins if its max RGBA channel difference from the start pixel is <= tolerance. */
export function floodFill(rgba: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance = 32): FloodResult | null {
  const sx = Math.floor(x), sy = Math.floor(y);
  if (!(sx >= 0 && sy >= 0 && sx < w && sy < h)) return null;
  const si = (sy * w + sx) * 4;
  const r0 = rgba[si], g0 = rgba[si + 1], b0 = rgba[si + 2], a0 = rgba[si + 3];
  const whole = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h), first = whole[sy * w + sx]; // most of an area is one color exactly
  const match = (p: number) => {
    if (whole[p] === first) return true;
    const i = p * 4;
    return Math.abs(rgba[i] - r0) <= tolerance && Math.abs(rgba[i + 1] - g0) <= tolerance && Math.abs(rgba[i + 2] - b0) <= tolerance && Math.abs(rgba[i + 3] - a0) <= tolerance;
  };
  const filled = new Uint8Array(w * h);
  const stack: number[] = [sx, sy];
  let minX = sx, maxX = sx, minY = sy, maxY = sy;
  while (stack.length) {
    const cy = stack.pop()!, cx = stack.pop()!;
    if (filled[cy * w + cx] || !match(cy * w + cx)) continue;
    let l = cx, r = cx;
    while (l > 0 && !filled[cy * w + l - 1] && match(cy * w + l - 1)) l--;
    while (r < w - 1 && !filled[cy * w + r + 1] && match(cy * w + r + 1)) r++;
    for (let i = l; i <= r; i++) filled[cy * w + i] = 1;
    if (l < minX) minX = l;
    if (r > maxX) maxX = r;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;
    for (const ny of [cy - 1, cy + 1]) {
      if (ny < 0 || ny >= h) continue;
      let inRun = false;
      for (let i = l; i <= r; i++) {
        const ok = !filled[ny * w + i] && match(ny * w + i);
        if (ok && !inRun) stack.push(i, ny);
        inRun = ok;
      }
    }
  }
  const mw = maxX - minX + 1, mh = maxY - minY + 1;
  const mask = new Uint8Array(mw * mh);
  for (let row = 0; row < mh; row++) for (let col = 0; col < mw; col++) if (filled[(minY + row) * w + minX + col]) mask[row * mw + col] = 255;
  return { mask, x: minX, y: minY, w: mw, h: mh };
}

/** How far a fill grows past its flood region, so no background seam shows under a line's soft edge. */
export const FILL_GROW_PX = 2;

/**
 * Grow a flood result by `r` px (4-connected steps, so it never jumps a 1 px diagonal line), with the crop box
 * grown to match and clamped to the w×h image. It only grows into soft fringe pixels of `rgba` (alpha < SOFT_ALPHA):
 * the anti-aliased edge of a line gets covered, a line's core never does (even at 0.9 or reduced opacity), and nothing leaks past it.
 */
export const SOFT_ALPHA = 128;
export function growFill(res: FloodResult, rgba: Uint8ClampedArray, w: number, h: number, r = FILL_GROW_PX): FloodResult {
  if (r <= 0) return res;
  const x0 = Math.max(0, res.x - r), y0 = Math.max(0, res.y - r);
  const x1 = Math.min(w, res.x + res.w + r), y1 = Math.min(h, res.y + res.h + r);
  const mw = x1 - x0, mh = y1 - y0;
  const mask = new Uint8Array(mw * mh);
  for (let row = 0; row < res.h; row++) mask.set(res.mask.subarray(row * res.w, (row + 1) * res.w), (row + res.y - y0) * mw + res.x - x0);
  // The pixels at its rim: only next to those can it grow, and then only next to the ones it just gained.
  let rim: number[] = [];
  for (let row = 0; row < mh; row++) {
    for (let i = row * mw, end = i + mw, start = i; i < end; i++) {
      if (mask[i] && !((i === start || mask[i - 1]) && (i === end - 1 || mask[i + 1]) && (row === 0 || mask[i - mw]) && (row === mh - 1 || mask[i + mw]))) rim.push(i);
    }
  }
  for (let step = 0; step < r; step++) {
    const gained: number[] = [];
    const add = (col: number, row: number) => {
      const i = row * mw + col;
      if (mask[i] || rgba[((row + y0) * w + col + x0) * 4 + 3] >= SOFT_ALPHA) return;
      mask[i] = 255;
      gained.push(i);
    };
    for (const i of rim) {
      const row = Math.floor(i / mw), col = i - row * mw;
      if (col > 0) add(col - 1, row);
      if (col < mw - 1) add(col + 1, row);
      if (row > 0) add(col, row - 1);
      if (row < mh - 1) add(col, row + 1);
    }
    rim = gained;
  }
  return { mask, x: x0, y: y0, w: mw, h: mh };
}
