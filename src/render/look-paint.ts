import type { Look, LookKind, Mat2D } from '../model/types';
import { getGL, uploadImage, type GL } from './gl';
import { LookPainter, needsMips } from './looks';
import type { Box } from './raster';

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** One small WebGL canvas shared by every picture that isn't the main one: samples, frame and gallery pictures. */
interface Studio { canvas: OffscreenCanvas; gl: GL; painter: LookPainter; under: WebGLTexture; mask: WebGLTexture; vao: WebGLVertexArrayObject }
let studio: Studio | null = null;
let failed = 0;

function open(): Studio | null {
  if (studio && !studio.gl.isContextLost()) return studio;
  studio = null;
  if (failed > 2) return null;
  try {
    const canvas = new OffscreenCanvas(16, 16), gl = getGL(canvas);
    const tex = (min: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    studio = { canvas, gl, painter: new LookPainter(gl), under: tex(gl.LINEAR_MIPMAP_LINEAR), mask: tex(gl.LINEAR), vao: gl.createVertexArray()! };
    return studio;
  } catch (e) {
    failed++; // no WebGL to spare: pictures go without looks
    console.warn('looks unavailable for small pictures', e);
    return null;
  }
}

/** Whether a look can be painted here at once; if not, it is being got ready in the background (ask again). */
export function lookReady(kind: LookKind): boolean {
  const st = open();
  return !st || st.painter.ready(kind);
}

export interface PaintLook {
  /** Which laying of the pattern. */
  lay?: number;
  /** Canvas px here per px of a 1920 px tall drawing (the look's own lengths are already in px here). */
  k: number;
  /** Where the look shows (its alpha), at `box` of the canvas; none: on the whole picture. */
  mask?: { canvas: OffscreenCanvas; box: Box };
  opacity?: number;
  mix?: number;
  anchor?: [number, number];
  back?: Mat2D;
  /** What it is laid out on, when that isn't the whole picture (or the mask's box). */
  area?: Box;
  /** What the look reads, when that isn't the picture on ctx (what a window shows). Same size as ctx's canvas. */
  under?: OffscreenCanvas;
}

/**
 * Puts a look on the picture already on `ctx`, as the main canvas would. False when it can't be done here (no WebGL):
 * the picture then stays as it was.
 */
export function paintLook(ctx: Ctx, look: Look, o: PaintLook): boolean {
  const st = open();
  if (!st) return false;
  const { canvas, gl } = st, w = ctx.canvas.width, h = ctx.canvas.height;
  if (w < 1 || h < 1) return false;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  try {
    gl.activeTexture(gl.TEXTURE0);
    uploadImage(gl, st.under, o.under ?? (ctx.canvas as OffscreenCanvas));
    gl.generateMipmap(gl.TEXTURE_2D);
    if (o.mask) uploadImage(gl, st.mask, o.mask.canvas);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(st.vao);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    st.painter.draw({
      look, lay: o.lay ?? 0, w, h, k: o.k, under: st.under, flipH: h,
      ...(o.mask ? { mask: { tex: st.mask, box: o.mask.box } } : {}), opacity: o.opacity, mix: o.mix, anchor: o.anchor, back: o.back, area: o.area,
    });
    if (gl.isContextLost()) return false;
  } catch (e) {
    console.warn('look failed', look.kind, e);
    return false;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = o.mask ? 'source-over' : 'copy';
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
  return true;
}

export { needsMips };
