import { PENCIL_ALPHA, applyPencilGrain, drawItem, pressurePath, strokePath, type AssetCache } from '../render/brushes';
import { applyCharcoalGrain, drawTapeStrip, live, tapeRuns } from '../render/mixed';
import { Follower, unpainted, type Followed } from '../render/follower';
import type { Hand } from '../render/hand';
import { LiveMaterial } from '../render/live-material';
import { plainLine } from '../render/materials';
import type { Box } from '../render/raster';
import { invert, mul } from '../model/geometry';
import { isMaterial, polylineLength, strokeSpill } from '../model/mixed-media';
import { Spares } from './spare-canvas';
import type { BrushId, Mat2D, StrokeItem } from '../model/types';

type Ctx = OffscreenCanvasRenderingContext2D;
/** One thing between where the pen went down and where it is now: cheap, so redrawn whole each frame. */
const WHOLE = new Set<BrushId>(['staple', 'coffee', 'masking', 'washi']);
/** Scattered marks: each piece gets its own seed so the pieces don't repeat the same pattern. */
const RESEED = new Set<BrushId>(['spray', 'glitter', 'photocopy', 'linocut']);
/** See-through brushes drawn at full strength piece by piece and faded once at blit time, so the joins don't bead. */
// brush -> how see-through its preview is (watercolor's finished wash is thinned in the middle, so about half)
const FADE_AT_BLIT = new Map<BrushId, number>([['watercolor', 0.5], ['charcoal', 1]]);
/** What strokes are kept on while they are drawn: the next one uses it again. */
export const spares = new Spares(2);
const viewKeyOf = (vm: Mat2D, w: number, h: number): string => `${w}x${h}:${vm.join(',')}`;

/**
 * Incremental preview of the stroke under the pen. A screen-sized "prefix" canvas accumulates the stroke so far;
 * each frame only the points added since the last frame are drawn onto it (starting from the last drawn point so
 * segments join), then the prefix is blitted and the predicted tail is drawn on top. Per-frame cost is the new
 * segment plus one blit, independent of stroke length.
 *
 * Brushes whose look depends on drawing the whole stroke at once (pen, marker, pencil, pixel: one opaque pass,
 * then opacity / grain applied once) are accumulated opaque and get opacity (and pencil grain) at blit time, the
 * same way drawItem's layered() does it, so overlaps never darken. Crayon and spray stamp with per-stamp alpha
 * in drawItem too, so they are drawn as they are; each segment restarts the brush's stamp walk, so the live
 * preview can differ slightly at segment joins. The committed stroke is always drawItem on the full item.
 */
export class LiveStroke {
  private prefix!: OffscreenCanvas; // there from the first time it is drawn (see reset)
  private pctx!: Ctx;
  private scratch: OffscreenCanvas | null = null;
  private drawn = 0; // points (x, y pairs) already in the prefix (materials: all of them, the last bit still to change)
  private segments = 0;
  private lenDrawn = 0; // drawing px along the stroke up to the last point in the prefix
  private tapeDone = 0; // tape strips already in the prefix
  private material: LiveMaterial | null = null;
  private ahead = false; // materials: the prefix has points that were only expected
  private follower: Follower | null = null; // paints a material beside the app
  private held: Mat2D | null = null; // and the view the prefix then shows it in
  private viewKey = '';
  private over = false;
  private box = [Infinity, Infinity, -Infinity, -Infinity]; // screen-space bounds of what's in the prefix

  /**
   * `look.points` is read live: the caller keeps appending to it. `beside`: who paints what takes long while the app goes
   * on, and what to call when there is more to show.
   */
  constructor(private look: StrokeItem, private assets: AssetCache, private beside?: { hand: Hand; painted: () => void }) {
    // Torn paper is worked out over the whole shape at once (too slow for every pen move): while drawing it shows as
    // a plain band in its color, and tears on pen-up. `points` stays the caller's array.
    if (look.brush === 'torn' || look.brush === 'torn2') this.look = { ...look, brush: 'marker', opacity: look.opacity * 0.8 };
    if (beside && !beside.hand.broken && isMaterial(look.brush) && !WHOLE.has(look.brush)) this.follower = new Follower(beside.hand, look, (...a) => this.took(...a));
  }

  /** It won't be drawn again. */
  done(): void {
    if (this.over) return;
    this.over = true;
    if (this.viewKey) spares.give(this.prefix);
    if (this.scratch) spares.give(this.scratch);
  }

  private get accumulatesOpaque(): boolean {
    const b = this.look.brush;
    return b === 'pen' || b === 'marker' || b === 'pencil' || b === 'pixel';
  }

  /** Draw the preview onto `out` through view matrix `vm`. It draws on top of what is there (the onion skin). */
  render(out: Ctx, vm: Mat2D, predicted: number[]): void {
    if (this.over) return;
    if (this.follower && !this.follower.lost) { this.renderFollowed(out, vm, predicted); return; }
    const W = out.canvas.width, H = out.canvas.height;
    const key = viewKeyOf(vm, W, H);
    if (key !== this.viewKey) this.reset(W, H, key); // view or size changed: rebuild once from the start
    const pts = this.look.points;
    const n = pts.length / 2;
    if (WHOLE.has(this.look.brush)) {
      // These look at the whole stroke at once (tape strips, stitch spacing, a staple or ring between the ends, paint
      // that pools or runs dry along its length), so they are redrawn whole each frame instead of piece by piece.
      live.on = this.look.brush === 'washi'; // (the others look the same either way)
      try { drawItem(out, { ...this.look, points: pts.concat(predicted), transform: vm }, this.assets); } finally { live.on = false; } // predicted points get full pressure
      return;
    }
    if (this.look.brush === 'tape') { this.renderTape(out, vm, predicted); return; }
    if (isMaterial(this.look.brush)) { this.renderMaterial(out, vm, predicted); return; }
    if (n > this.drawn) {
      const from = Math.max(0, this.drawn - 1);
      this.drawSegment(pts.slice(from * 2), from, vm);
      this.drawn = n;
    }

    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
    this.blit(out);
    out.restore();

    if (predicted.length && n > 0) {
      const m = predicted.length / 2 + 1;
      const last = (f: number[] | undefined) => (f ? new Array(m).fill(f[n - 1] ?? 1) : undefined);
      const tail: StrokeItem = { ...this.look, points: [pts[n * 2 - 2], pts[n * 2 - 1], ...predicted], w: last(this.look.w), a: last(this.look.a), transform: vm ,
        opacity: this.look.opacity * (FADE_AT_BLIT.get(this.look.brush) ?? 1) };
      live.on = true; live.from = this.lenDrawn;
      try { drawItem(out, tail, this.assets); } finally { live.on = false; }
    }
  }

  /**
   * Tape: strips before the last corner are finished, so they go into the prefix once; only the strip being laid
   * (last corner to the pen) is drawn each frame.
   */
  private renderTape(out: Ctx, vm: Mat2D, predicted: number[]): void {
    const L = this.look;
    const runs = tapeRuns(L.points.concat(predicted), L.size);
    const corners = runs.length / 2;
    const settled = Math.max(0, corners - 2); // strips whose both ends are fixed corners
    if (settled > this.tapeDone) {
      this.pctx.save();
      this.pctx.setTransform(...vm);
      for (let i = this.tapeDone; i < settled; i++) {
        drawTapeStrip(this.pctx, runs[i * 2], runs[i * 2 + 1], runs[i * 2 + 2], runs[i * 2 + 3], L.color, L.size, L.opacity, L.seed, i);
        this.grow(runs.slice(i * 2, i * 2 + 4), vm, L.size / 2 + 4);
      }
      this.pctx.restore();
      this.tapeDone = settled;
    }
    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
    this.blit(out);
    out.restore();
    if (corners === 0) return;
    const i = Math.max(0, corners - 2);
    out.save();
    out.setTransform(...vm);
    const j = Math.min(corners - 1, i + 1);
    drawTapeStrip(out, runs[i * 2], runs[i * 2 + 1], runs[j * 2], runs[j * 2 + 1], L.color, L.size, L.opacity, L.seed, i);
    out.restore();
  }

  /** Craft materials: the last bit is painted again each time (see live-material.ts), the rest is kept. */
  private renderMaterial(out: Ctx, vm: Mat2D, predicted: number[]): void {
    const n = this.look.points.length / 2;
    if (n !== this.drawn || predicted.length || this.ahead) this.widen((this.material ??= new LiveMaterial(this.look, this.assets)).paint(this.pctx, vm, predicted));
    this.drawn = n;
    this.ahead = predicted.length > 0;
    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
    this.blit(out);
    out.restore();
  }

  /** The same, painted beside the app: what has come back so far shows, and up to the pen a plain line of the paint. */
  private renderFollowed(out: Ctx, vm: Mat2D, predicted: number[]): void {
    const L = this.look, f = this.follower!, plain = plainLine(L);
    f.follow(vm, out.canvas.width, out.canvas.height, plain ? [] : predicted);
    const rest = plain ? unpainted(L.points.concat(predicted), f.painted, L.size * 0.6) : [];
    if (plain && rest.length) {
      out.save();
      out.setTransform(...vm);
      out.globalAlpha = L.opacity;
      out.strokeStyle = out.fillStyle = plain.color;
      strokePath(out, rest, plain.width, true);
      out.restore();
    }
    if (!this.held) return;
    out.save();
    out.setTransform(...mul(vm, invert(this.held))); // in a view that moved on, it goes along until it is painted again
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
    this.blit(out);
    out.restore();
  }
  private took(done: Followed | null, vm: Mat2D, w: number, h: number): void {
    if (this.over) { done?.pic?.close(); return; }
    const key = viewKeyOf(vm, w, h);
    if (!done) this.viewKey = ''; // from here on the app paints it itself, from the start
    else if (key !== this.viewKey) { this.reset(w, h, key); this.held = vm; }
    if (done?.pic && done.box) {
      const [x0, y0, x1, y1] = done.box;
      this.pctx.clearRect(x0, y0, x1 - x0, y1 - y0);
      this.pctx.drawImage(done.pic, x0, y0);
      done.pic.close();
      this.widen(done.box);
    }
    this.beside!.painted();
  }
  private widen(c: Box | null): void {
    const b = this.box;
    if (c) { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[2]); b[3] = Math.max(b[3], c[3]); }
  }

  /** Widens the screen box of what is in the prefix to cover these points, padded by `pad` drawing px. */
  private grow(points: number[], vm: Mat2D, pad: number): void {
    const scale = Math.hypot(vm[0], vm[1]);
    const p = pad * scale + 3;
    const b = this.box;
    for (let i = 0; i < points.length; i += 2) {
      const x = vm[0] * points[i] + vm[2] * points[i + 1] + vm[4];
      const y = vm[1] * points[i] + vm[3] * points[i + 1] + vm[5];
      b[0] = Math.min(b[0], x - p); b[1] = Math.min(b[1], y - p);
      b[2] = Math.max(b[2], x + p); b[3] = Math.max(b[3], y + p);
    }
  }

  private reset(w: number, h: number, key: string): void {
    if (this.prefix?.width !== w || this.prefix.height !== h) {
      this.prefix = spares.take(w, h);
      this.pctx = this.prefix.getContext('2d')!;
    } else {
      this.pctx.setTransform(1, 0, 0, 1, 0, 0);
      this.pctx.clearRect(0, 0, w, h);
    }
    this.viewKey = key;
    this.drawn = 0;
    this.lenDrawn = 0;
    this.tapeDone = 0;
    this.box = [Infinity, Infinity, -Infinity, -Infinity];
  }

  private drawSegment(points: number[], from: number, vm: Mat2D): void {
    const L = this.look;
    const end = from + points.length / 2;
    const w = L.w?.slice(from, end), a = L.a?.slice(from, end);
    if (a?.length && this.accumulatesOpaque && L.brush !== 'pixel') {
      // Opacity follows pressure: each piece replaces what's under it right in the prefix, so joins never darken.
      this.pctx.save();
      this.pctx.setTransform(...vm);
      this.pctx.fillStyle = L.color;
      pressurePath(this.pctx, points, L.size, { w, a });
      this.pctx.restore();
    } else {
      const seg: StrokeItem = this.accumulatesOpaque
        // pixel keeps its square stamps; pen, marker and pencil all share the round stroked path
        ? { ...L, brush: L.brush === 'pixel' ? 'pixel' : 'pen', opacity: 1, points, transform: vm, w, a: undefined }
        // scattered marks (spray, glitter...): vary the seed per segment so segments don't repeat the same pattern
        : { ...L, points, seed: RESEED.has(L.brush) ? (L.seed + this.segments * 0x9e3779b9) >>> 0 : L.seed, transform: vm, w, a,
          opacity: FADE_AT_BLIT.has(L.brush) ? 1 : L.opacity };
      live.on = true; live.from = this.lenDrawn; // dashed brushes carry on from here; watercolor holds its pooled edge
      try { drawItem(this.pctx, seg, this.assets); } finally { live.on = false; }
    }
    this.segments++;
    this.lenDrawn += polylineLength(points);

    const scale = Math.hypot(vm[0], vm[1]);
    const pad = (L.size / 2 + strokeSpill(L.brush, L.size, points)) * scale + 3; // soft halos and offset layers too
    const b = this.box;
    for (let i = 0; i < points.length; i += 2) {
      const x = vm[0] * points[i] + vm[2] * points[i + 1] + vm[4];
      const y = vm[1] * points[i] + vm[3] * points[i + 1] + vm[5];
      b[0] = Math.min(b[0], x - pad); b[1] = Math.min(b[1], y - pad);
      b[2] = Math.max(b[2], x + pad); b[3] = Math.max(b[3], y + pad);
    }
  }

  private blit(out: Ctx): void {
    const W = this.prefix.width, H = this.prefix.height;
    const x0 = Math.max(0, Math.floor(this.box[0])), y0 = Math.max(0, Math.floor(this.box[1]));
    const x1 = Math.min(W, Math.ceil(this.box[2])), y1 = Math.min(H, Math.ceil(this.box[3]));
    if (x1 <= x0 || y1 <= y0) return;
    const w = x1 - x0, h = y1 - y0;
    let src: OffscreenCanvas = this.prefix;
    const fade = FADE_AT_BLIT.get(this.look.brush);
    let alpha = this.accumulatesOpaque ? this.look.opacity : fade ? this.look.opacity * fade : 1;
    if (this.look.brush === 'pencil' || this.look.brush === 'charcoal') {
      // grain is cut on a copy so the prefix stays a clean opaque path for the next segments
      const sc = (this.scratch ??= spares.take(W, H));
      if (sc.width !== W || sc.height !== H) { sc.width = W; sc.height = H; }
      const s = sc.getContext('2d')!;
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalCompositeOperation = 'copy';
      s.drawImage(this.prefix, x0, y0, w, h, x0, y0, w, h);
      s.globalCompositeOperation = 'source-over';
      if (this.look.brush === 'pencil') { applyPencilGrain(s, this.look.seed, x0, y0, x1, y1); alpha *= PENCIL_ALPHA; }
      else applyCharcoalGrain(s, this.look.seed, [x0, y0, x1, y1]);
      src = sc;
    }
    out.globalAlpha = alpha;
    out.drawImage(src, x0, y0, w, h, x0, y0, w, h);
    out.globalAlpha = 1;
  }
}
