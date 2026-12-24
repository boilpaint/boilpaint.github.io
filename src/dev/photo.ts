import { drawScene } from '../ui/look-sample';

/** A picture with detail everywhere to try looks on: the seaside scene in rows (`night`: after dark). */
export function samplePhoto(night = false, w = 1080, h = 1920): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!, row = h / 4;
  for (let y = 0; y < h; y += row) {
    g.save();
    g.translate(0, y);
    drawScene(g, w, row, night);
    g.restore();
  }
  return c;
}
