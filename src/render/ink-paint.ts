import type { RunOp } from '../model/runs';
import { grainTile, TILE, type AssetCache } from './brushes';
import { Easel, isSlow } from './easel';
import { createCanvasTexture, createImageTexture, createTarget, deleteTarget, uploadBox, uploadImage, uploadPainted, type GL, type Target } from './gl';
import { isLine, LAY_FLOATS, planInk, POINT_BYTES, type Batch, type Step } from './lines';
import { Programs } from './programs';
import { unpremultiplied, type Box } from './raster';
import { Shelves, type Place } from './shelves';

/**
 * One round-ended piece of a line per instance, from the point before last (aA) to the last one (aB). Coordinates are
 * the target's pixels, row 0 at the top (see shaders.ts).
 */
const PIECE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aP; // x, y, radius of the point before the piece (radius below 0: there is none)
layout(location = 1) in vec3 aA;
layout(location = 2) in vec3 aB;
layout(location = 3) in vec4 aC;
layout(location = 4) in vec4 aR;
layout(location = 5) in vec4 aCA; // the color at aA (aC: at aB)
uniform vec2 uSize;
flat out vec3 vP;
flat out vec3 vA;
flat out vec3 vB;
flat out vec4 vC;
flat out vec4 vCA;
flat out vec4 vR;
void main() {
  vP = aP; vA = aA; vB = aB; vC = aC; vCA = aCA; vR = aR;
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0); // between two lines: nothing
  if (aA.z < 0.0 || aB.z < 0.0) return;
  vec2 d = aB.xy - aA.xy;
  float len = length(d), m = max(aA.z, aB.z) + 1.0;
  vec2 u = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 p = (gl_VertexID & 1) == 0 ? aA.xy - u * m : aB.xy + u * m;
  p += vec2(-u.y, u.x) * ((gl_VertexID & 2) == 0 ? -m : m);
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * How much of the pixel the piece covers. A line is one shape, so at its edge a piece adds only what the piece before it
 * left: laid over each other, they come to the shape's own edge. With pressure opacity (uVary) a piece also takes the place
 * of what is under it: it runs from one strength to the next, and only its front is round (see paint-line.ts).
 */
const PIECE_FS = /* glsl */ `#version 300 es
precision highp float;
flat in vec3 vP;
flat in vec3 vA;
flat in vec3 vB;
flat in vec4 vC;
flat in vec4 vCA;
flat in vec4 vR;
uniform float uVary;
out vec4 outColor;
float cover(vec2 p, vec3 a, vec3 b) {
  vec2 d = b.xy - a.xy, v = p - a.xy;
  float l = dot(d, d), k = b.z - a.z, t = l > 1e-9 ? clamp(dot(v, d) / l, 0.0, 1.0) : 0.0;
  float r = a.z + k * t, s = length(v - d * t) - r;
  if (t > 0.0 && t < 1.0) s *= sqrt(l / (l + k * k)); // its sides slant when the ends differ
  s = min(s, min(length(v) - a.z, length(p - b.xy) - b.z));
  return clamp(0.5 - s, 0.0, 1.0) - clamp(0.5 - s - 2.0 * r, 0.0, 1.0); // (the second part: lines thinner than a pixel)
}
void main() {
  vec2 p = gl_FragCoord.xy;
  if (p.x < vR.x || p.y < vR.y || p.x > vR.z || p.y > vR.w) discard;
  vec4 ink = vC;
  if (uVary > 0.5) {
    vec2 d = vB.xy - vA.xy;
    float l = length(d);
    if (l > 1e-4) {
      float slant = clamp((vA.z - vB.z) / l, -1.0, 1.0), at = dot(p - vA.xy, d) / l, s = vA.z * slant, e = l + vB.z * slant;
      if (at < s && vP.z >= 0.0) discard;
      ink = mix(vCA, vC, clamp((at - s) / max(e - s, 1e-4), 0.0, 1.0));
    }
  }
  float c = cover(p, vA, vB);
  if (vP.z >= 0.0 && c < 0.999) { float q = cover(p, vP, vA); c = c > q ? (c - q) / (1.0 - q) : 0.0; }
  outColor = ink * c;
}`;

/** A box of the target, filled from the sheet (a line) or from a picture the size of the box. */
const LAY_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 aBox;
layout(location = 1) in vec3 aFrom; // what to add to get to its place on the sheet, and its channel
layout(location = 2) in vec2 aGrain;
layout(location = 3) in vec4 aC;
uniform vec2 uSize;
flat out vec3 vFrom;
flat out vec2 vGrain;
flat out vec4 vC;
void main() {
  vFrom = aFrom; vGrain = aGrain; vC = aC;
  vec2 p = vec2((gl_VertexID & 1) == 0 ? aBox.x : aBox.z, (gl_VertexID & 2) == 0 ? aBox.y : aBox.w);
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;
const LAY_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSheet;
uniform sampler2D uGrain;
flat in vec3 vFrom;
flat in vec2 vGrain;
flat in vec4 vC;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uSheet, p + ivec2(vFrom.xy), 0);
  if (vFrom.z > 3.5) { outColor = s; return; } // a picture, as it is
  float c = vFrom.z < 0.5 ? s.r : vFrom.z < 1.5 ? s.g : vFrom.z < 2.5 ? s.b : s.a;
  if (vGrain.x >= 0.0) c *= texelFetch(uGrain, (p - ivec2(vGrain)) & ${TILE - 1}, 0).a;
  outColor = vC * c;
}`;

/** Graphics memory for what the canvas has painted (textured brushes, fills): painting that again only lays it down. */
export const PAINTED_BYTES = 128 * 1024 * 1024;
/** The sheets it lies on are at least this big. */
const SHEET_SIDE = 2048;
type Painted = Place<WebGLTexture>;
/** One thing to lay down: a step of a batch, or a piece the canvas paints. */
type Todo = Exclude<Step, { kind: 'ops' }> | { kind: 'op'; op: RunOp; cut: boolean };

/** Paints a run's ops into a texture with the graphics chip; what it can't paint itself (see lines.ts), the canvas does. */
export class InkPainter {
  private progs: Programs<'piece' | 'lay'>;
  private pieceVao: WebGLVertexArrayObject;
  private layVao: WebGLVertexArrayObject;
  private points: WebGLBuffer;
  private boxes: WebGLBuffer;
  private fbo: WebGLFramebuffer;
  private grain: WebGLTexture | null = null;
  private sheet: Target | null = null; // lines that are laid down whole are painted here first
  private easel = new Easel(); // what the canvas paints is painted here first
  private painted: Shelves<RunOp, WebGLTexture> | null = null; // (ops are never changed, only replaced)

  constructor(private gl: GL) {
    this.progs = new Programs(gl, (k) => (k === 'piece' ? { vs: PIECE_VS, fs: PIECE_FS, uniforms: ['uSize', 'uVary'] } : { vs: LAY_VS, fs: LAY_FS, uniforms: ['uSize', 'uSheet', 'uGrain'] }));
    this.progs.warm('piece');
    this.progs.warm('lay');
    this.pieceVao = gl.createVertexArray()!;
    this.layVao = gl.createVertexArray()!;
    this.points = gl.createBuffer()!;
    this.boxes = gl.createBuffer()!;
    this.fbo = gl.createFramebuffer()!;
    for (const [vao, n] of [[this.pieceVao, 6], [this.layVao, 4]] as const) {
      gl.bindVertexArray(vao);
      for (let i = 0; i < n; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    }
    gl.bindVertexArray(null);
  }

  /**
   * Paints ops, in order, over what a w x h texture holds, or (`fresh`) onto a clean one. `only`: nothing changes outside
   * this box. Leaves no target bound, the scissor off and blending on; the vertex array, blend function and viewport are
   * the caller's to set again.
   */
  paint(tex: WebGLTexture, w: number, h: number, ops: readonly RunOp[], assets: AssetCache, fresh: boolean, only: Box | null = null): void {
    const gl = this.gl, batches = planInk(ops, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    const onto = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (only) { gl.enable(gl.SCISSOR_TEST); gl.scissor(only[0], only[1], only[2] - only[0], only[3] - only[1]); } // (not on the sheets: things lie elsewhere there)
      if (fresh) gl.clear(gl.COLOR_BUFFER_BIT);
      fresh = false;
    };
    for (const b of batches) {
      const at = this.load(b);
      if (b.lays.count) this.fillSheet(b, at, w, h);
      const todo = b.steps.flatMap((s): Todo[] => (s.kind === 'ops' ? s.ops.map((op) => ({ kind: 'op', op, cut: s.cut })) : [s]));
      for (let i = 0; i < todo.length;) {
        // As many pieces as half the sheets hold are got ready first, and then all laid: going back and forth takes longer.
        const from = i, pieces: (Painted | null)[] = [];
        for (let room = PAINTED_BYTES / 8; i < todo.length && room > 0; i++) {
          const t = todo[i], p = t.kind === 'op' ? this.byCanvas(t.op, t.cut, w, h, assets) : null;
          pieces.push(p);
          if (p) room -= (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]);
        }
        onto();
        for (let k = from; k < i;) k = this.step(todo, k, i, at.direct, pieces, from, w, h);
        this.painted?.settle();
      }
    }
    if (fresh) onto();
    gl.disable(gl.SCISSOR_TEST);
    // The texture is let go: a framebuffer would keep a deleted one alive.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Gets the pieces the canvas paints ready, from the `from`th op on, for as long as `more()` says so (at least one).
   * Returns the first op still to do: after the last one, painting them all is quick.
   */
  warm(ops: readonly RunOp[], from: number, w: number, h: number, assets: AssetCache, more: () => boolean): number {
    let i = from, made = 0;
    for (; i < ops.length; i++) {
      const op = ops[i];
      if (isLine(op) || this.painted?.get(op)) continue;
      if (made && !more()) break;
      this.byCanvas(op, op.kind === 'erase', w, h, assets);
      made++;
    }
    this.painted?.settle();
    return i;
  }

  /** Sends a batch's points over, and gives where each list starts (bytes). */
  private load(b: Batch): { full: number; vary: number[]; direct: number } {
    const gl = this.gl, lists = [b.full, ...b.vary, b.direct], at: number[] = [];
    let n = 0;
    for (const l of lists) { at.push(n); n += l.count * POINT_BYTES; }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    gl.bufferData(gl.ARRAY_BUFFER, Math.max(n, POINT_BYTES), gl.STREAM_DRAW);
    lists.forEach((l, i) => { if (l.count) gl.bufferSubData(gl.ARRAY_BUFFER, at[i], l.bytes()); });
    if (b.lays.count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.boxes);
      gl.bufferData(gl.ARRAY_BUFFER, b.lays.floats(), gl.STREAM_DRAW);
    }
    return { full: at[0], vary: at.slice(1, 4), direct: at[4] };
  }

  /** Draws the pieces between `count` points from byte `at` on. `vary`: their strength follows the pen. */
  private pieces(at: number, count: number, w: number, h: number, vary = false): void {
    const gl = this.gl, piece = this.progs.must('piece'), n = POINT_BYTES;
    if (count < 3) return;
    gl.useProgram(piece.prog);
    gl.uniform2f(piece.u.uSize, w, h);
    gl.uniform1f(piece.u.uVary, vary ? 1 : 0);
    gl.bindVertexArray(this.pieceVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 3, gl.FLOAT, false, n, at + i * n);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, n, at + 2 * n + 12);
    gl.vertexAttribPointer(4, 4, gl.UNSIGNED_SHORT, false, n, at + 2 * n + 16);
    gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, n, at + n + 12);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count - 2);
  }

  private fillSheet(b: Batch, at: { full: number; vary: number[] }, w: number, h: number): void {
    const gl = this.gl;
    if (!this.sheet || this.sheet.w !== w || this.sheet.h !== h) { deleteTarget(gl, this.sheet); this.sheet = createTarget(gl, w, h); }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sheet.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); // each channel on its own
    this.pieces(at.full, b.full.count, w, h);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // each piece takes the place of what is under it
    b.vary.forEach((l, ch) => {
      if (!l.count) return;
      gl.colorMask(ch === 0, ch === 1, ch === 2, false);
      this.pieces(at.vary[ch], l.count, w, h, true);
    });
    gl.colorMask(true, true, true, true);
  }

  /**
   * Lays down `todo[k]`, and with it the pieces after it that lie on the same sheet. `pieces`: those of todo[from..end].
   * Returns what is next.
   */
  private step(todo: readonly Todo[], k: number, end: number, direct: number, pieces: readonly (Painted | null)[], from: number, w: number, h: number): number {
    const gl = this.gl, s = todo[k];
    if (s.kind === 'lines') {
      gl.blendFunc(s.cut ? gl.ZERO : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.pieces(direct + s.from * POINT_BYTES, s.count, w, h);
      return k + 1;
    }
    if (s.kind === 'lays') {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.lay(this.sheet!.tex, null, s.from, s.count, w, h);
      return k + 1;
    }
    let on: WebGLTexture | null = null;
    const boxes: number[] = [];
    for (; k < end; k++) {
      const t = todo[k], p = pieces[k - from];
      if (t.kind !== 'op' || t.cut !== s.cut || (p && on && p.on !== on)) break;
      if (!p) continue; // nothing of it shows
      on = p.on;
      boxes.push(...p.box, p.x - p.box[0], p.y - p.box[1], 4, -1, -1, 0, 0, 0, 0);
    }
    if (!on) return k;
    if (s.cut) gl.blendFunc(gl.ZERO, gl.SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.lay(on, new Float32Array(boxes), 0, boxes.length / LAY_FLOATS, w, h);
    return k;
  }

  /** Lays boxes down from a texture: `count` of the batch's lines from the `from`th on, or the boxes given. */
  private lay(tex: WebGLTexture, given: Float32Array | null, from: number, count: number, w: number, h: number): void {
    const gl = this.gl, lay = this.progs.must('lay'), n = LAY_FLOATS * 4, at = from * n;
    if (!this.grain) { this.grain = createImageTexture(gl); uploadImage(gl, this.grain, grainTile()); }
    gl.useProgram(lay.prog);
    gl.uniform2f(lay.u.uSize, w, h);
    gl.uniform1i(lay.u.uSheet, 0);
    gl.uniform1i(lay.u.uGrain, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.bindVertexArray(this.layVao);
    if (given) {
      this.givenBoxes ??= gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.givenBoxes);
      gl.bufferData(gl.ARRAY_BUFFER, given, gl.STREAM_DRAW);
    } else gl.bindBuffer(gl.ARRAY_BUFFER, this.boxes);
    for (const [i, size, off] of [[0, 4, 0], [1, 3, 16], [2, 2, 28], [3, 4, 36]]) gl.vertexAttribPointer(i, size, gl.FLOAT, false, n, at + off);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
  private givenBoxes: WebGLBuffer | null = null;

  /**
   * An op the canvas paints, finished and cut out; painted only when it isn't kept from before. An eraser (`cut`) is
   * painted as what it leaves.
   */
  private byCanvas(op: RunOp, cut: boolean, w: number, h: number, assets: AssetCache): Painted | null {
    const had = this.painted?.get(op);
    if (had) return had;
    const done = this.easel.paint(op, cut, w, h, assets);
    if (!done) return null;
    const made = this.shelves(w, h).put(op, done.box);
    uploadBox(this.gl, made.on, made.x, made.y, done.canvas, done.box);
    return made;
  }

  /** The sheets for the pieces of a page of w x h. */
  private shelves(w: number, h: number): Shelves<RunOp, WebGLTexture> {
    const sw = Math.max(SHEET_SIDE, w), sh = Math.max(SHEET_SIDE, h);
    if (this.painted?.w !== sw || this.painted.h !== sh) {
      this.painted?.clear();
      this.painted = new Shelves(sw, sh, Math.max(2, Math.floor(PAINTED_BYTES / (sw * sh * 4))), () => createCanvasTexture(this.gl, sw, sh), (tex) => this.gl.deleteTexture(tex));
    }
    return this.painted;
  }

  /** The ops among these that take long to paint and aren't kept from before. */
  slow(ops: readonly RunOp[]): RunOp[] { return ops.filter((op) => isSlow(op) && !this.painted?.get(op)); }

  /** Takes an op painted beside the app (see hand-worker.ts) for a page of w x h, finished: `pic` is its `box`. */
  take(op: RunOp, pic: ImageBitmap, box: Box, w: number, h: number): void {
    if (this.painted?.get(op)) return; // the app didn't wait for it
    const made = this.shelves(w, h).put(op, box);
    uploadPainted(this.gl, made.on, made.x, made.y, pic);
  }

  /** An op as it was painted, if it is kept: its pixels, as a 2D canvas gives them, and which box they are. */
  read(op: RunOp): { px: Uint8ClampedArray<ArrayBuffer>; box: Box } | null {
    const gl = this.gl, p = this.painted?.get(op);
    if (!p) return null;
    const w = p.box[2] - p.box[0], h = p.box[3] - p.box[1], px = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.on, 0);
    gl.readPixels(p.x, p.y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { px: unpremultiplied(px), box: p.box };
  }

  /** Frees everything but the programs (it comes back on the next paint). */
  release(): void {
    const gl = this.gl;
    deleteTarget(gl, this.sheet);
    this.sheet = null;
    this.easel = new Easel();
    this.painted?.clear();
    this.painted = null;
  }
}
