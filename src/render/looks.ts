import { LOOKS } from '../model/looks';
import type { BoilSetting, Look, LookKind, Mat2D, PaperType } from '../model/types';
import { cssColorPremultiplied, finishProgram, startProgram, type GL, type PendingProgram, type Program } from './gl';
import { LOOK_UNIFORMS, lookFragment } from './look-shaders';
import { PAPER_TILE, paperTile } from './paper';
import type { Box } from './raster';
import { BOIL, BOIL_TYPES, FULLSCREEN_VS, MAX_STRENGTH } from './shaders';

/** Looks that only read the picture as it is, so its mipmaps needn't be made. */
const PLAIN_READ = new Set<LookKind>(['bw', 'paper', 'misprint', 'gel', 'strips', 'drag', 'zoom', 'crumple', 'reveal', 'lift']);
export const needsMips = (k: LookKind): boolean => !PLAIN_READ.has(k);

/** The ready-made ink pairs of Two inks: the light one, then the one that carries the shadows. */
export const RISO_INKS: Record<string, [string, string]> = { pink: ['#ff48b0', '#0078bf'], sun: ['#ff7a30', '#00737c'], berry: ['#f65058', '#00a05a'] };

/** The bits of a 32-bit float, as the shader's floatBitsToUint sees them. */
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function hashU(x: number): number {
  x = Math.imul((x ^ (x >>> 16)) >>> 0, 0x7feb352d) >>> 0;
  x = Math.imul((x ^ (x >>> 15)) >>> 0, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
const hashF = (v: number, salt: number): number => { f32[0] = v; return (hashU((u32[0] ^ salt) >>> 0) >>> 8) / 16777216; };

/**
 * How a mask wobbles under a boil setting, matching the boil pass (shaders.ts `displacement`): noise frequency, how far
 * (canvas px), and a jump of the whole piece. Boils that change color, not shape, just wobble. Pure.
 */
export function wobbleOf(b: BoilSetting | undefined, seed: number): [number, number, number, number] {
  if (!b || b.type === 'none' || !(b.strength > 0) || !BOIL_TYPES.includes(b.type)) return [0, 0, 0, 0];
  const s = Math.min(MAX_STRENGTH, b.strength) / 100;
  const freq = BOIL.noiseScale * (b.type === 'wiggle' ? BOIL.wiggleFreq : b.type === 'scratch' ? BOIL.scratchFreq : 1);
  const amp = b.type === 'wiggle' ? BOIL.wiggleAmp : b.type === 'scratch' ? BOIL.scratchAmp : b.type === 'shake' ? BOIL.shakeBoil : 1;
  const jump = b.type === 'shake' ? 2 * s * BOIL.maxDisp * BOIL.shakeAmp : 0;
  return [freq / Math.max(1, Math.sqrt(s)), s * BOIL.maxDisp * amp, (hashF(seed, 0x31) - 0.5) * jump, (hashF(seed, 0x32) - 0.5) * jump];
}

/** One look to draw. Lengths in canvas px; `k`: canvas px per px of a 1920 px tall drawing. */
export interface LookDraw {
  look: Look;
  /** Which laying of its pattern. */
  lay: number;
  w: number; h: number; k: number;
  /** The picture under it, with mipmaps when needsMips. */
  under: WebGLTexture;
  /** Where it shows; none: on the whole picture (a layer), mixed in by `mix`. */
  mask?: { tex: WebGLTexture; box: Box; boil?: BoilSetting; seed?: number; move?: [number, number] };
  /** What it is laid out on (two gels meet in its middle, Zoom in is centred there): the mask's box, or the canvas. */
  area?: Box;
  opacity?: number;
  mix?: number;
  anchor?: [number, number];
  back?: Mat2D;
  /** Drawing into a canvas rather than a texture: its height (the rows run the other way). */
  flipH?: number;
}

/** Draws looks with WebGL: one program per look, made the first time it is used. */
export class LookPainter {
  private progs = new Map<LookKind, Program>();
  private pending = new Map<LookKind, PendingProgram>();
  private broken = new Set<LookKind>(); // looks this device can't make: they draw nothing
  private papers = new Map<PaperType, WebGLTexture>();
  private parallel: { COMPLETION_STATUS_KHR: number } | null | undefined;

  constructor(private gl: GL) {}

  /** Starts making a look's program in the background, so its first stroke doesn't stutter. */
  warm(kind: LookKind): void {
    if (kind === 'plain' || this.progs.has(kind) || this.pending.has(kind) || this.broken.has(kind)) return;
    this.pending.set(kind, startProgram(this.gl, FULLSCREEN_VS, lookFragment(kind, BOIL.fbmGain)));
  }

  /** Whether a look can be drawn without waiting for its program; starts making it if it isn't there. */
  ready(kind: LookKind): boolean {
    if (kind === 'plain' || this.progs.has(kind) || this.broken.has(kind)) return true;
    this.warm(kind);
    if (this.parallel === undefined) this.parallel = this.gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    return !this.parallel || !!this.gl.getProgramParameter(this.pending.get(kind)!.prog, this.parallel.COMPLETION_STATUS_KHR);
  }

  private program(kind: Exclude<LookKind, 'plain'>): Program | null {
    let p = this.progs.get(kind);
    if (p) return p;
    if (this.broken.has(kind)) return null;
    this.warm(kind);
    const started = this.pending.get(kind)!;
    this.pending.delete(kind);
    try { p = finishProgram(this.gl, started, LOOK_UNIFORMS); } catch (e) {
      if (!this.gl.isContextLost()) { this.broken.add(kind); console.error(`the ${kind} look does not work here`, e); }
      return null;
    }
    this.progs.set(kind, p);
    return p;
  }

  /** Draws into the bound target (its scissor and blending are the caller's). Leaves texture unit 0 active. */
  draw(d: LookDraw): void {
    const { look } = d;
    if (look.kind === 'plain') return;
    const gl = this.gl, made = this.program(look.kind), m = LOOKS[look.kind];
    if (!made) return;
    const { prog, u } = made;
    gl.useProgram(prog);
    const paper = look.kind === 'paper' ? this.paper(look.paper ?? m.paper ?? 'sketch') : null;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, d.mask?.tex ?? d.under);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, paper ?? d.under);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, d.under);
    gl.uniform1i(u.uUnder, 0);
    gl.uniform1i(u.uPaper, 1);
    gl.uniform1i(u.uMask, 2);
    gl.uniform2f(u.uSize, d.w, d.h);
    const b = d.mask?.box, [mx, my] = d.mask?.move ?? [0, 0];
    gl.uniform4f(u.uBox, b ? b[0] : 0, b ? b[1] : 0, b ? b[2] - b[0] : 0, b ? b[3] - b[1] : 0);
    const a = d.area ?? (b ? [b[0] + mx, b[1] + my, b[2] + mx, b[3] + my] : [0, 0, d.w, d.h]);
    gl.uniform4f(u.uArea, a[0], a[1], a[2] - a[0], a[3] - a[1]);
    gl.uniform2f(u.uMove, mx, my);
    const seed = d.mask?.seed ?? 0;
    gl.uniform4f(u.uBoil, ...wobbleOf(d.mask?.boil, seed));
    gl.uniform1f(u.uBoilSeed, seed);
    gl.uniform1f(u.uFlipH, d.flipH ?? 0);
    gl.uniform1f(u.uAmt, look.amount / 100);
    gl.uniform1f(u.uLen, Math.max(m.size?.px ? 1 : 0, look.size));
    gl.uniform1f(u.uAng, ((look.angle ?? 0) * Math.PI) / 180);
    gl.uniform1f(u.uK, d.k);
    gl.uniform1f(u.uOpacity, d.opacity ?? 1);
    gl.uniform1f(u.uMix, d.mix ?? 1);
    gl.uniform1f(u.uClear, look.clear && m.ink?.(look.style) ? 1 : 0);
    gl.uniform1f(u.uPaperPx, PAPER_TILE * d.k * ((m.size && look.kind === 'paper' ? look.size : 100) / 100) * 1.2);
    gl.uniform1i(u.uStyle, Math.max(0, m.styles?.findIndex(([id]) => id === look.style) ?? 0));
    gl.uniform1ui(u.uLay, d.lay >>> 0);
    const [ink, base] = look.kind === 'riso' && RISO_INKS[look.style ?? ''] ? RISO_INKS[look.style!] : [look.color ?? '#17161a', look.color2 ?? '#fdfbf6'];
    const c1 = cssColorPremultiplied(ink), c2 = cssColorPremultiplied(base);
    gl.uniform3f(u.uInk, c1[0], c1[1], c1[2]);
    gl.uniform3f(u.uBase, c2[0], c2[1], c2[2]);
    const at = d.anchor ?? [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
    gl.uniform2f(u.uAnchor, at[0], at[1]);
    const t = d.back ?? [1, 0, 0, 1, 0, 0];
    gl.uniformMatrix3fv(u.uBack, false, new Float32Array([t[0], t[1], 0, t[2], t[3], 0, t[4], t[5], 1]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private paper(type: PaperType): WebGLTexture | null {
    const hit = this.papers.get(type);
    if (hit) return hit;
    const gl = this.gl;
    let tile: OffscreenCanvas;
    try { tile = paperTile(type); } catch { return null; }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.papers.set(type, tex);
    return tex;
  }

  dispose(): void {
    for (const p of [...this.progs.values(), ...this.pending.values()]) this.gl.deleteProgram(p.prog);
    this.progs.clear();
    this.pending.clear();
    for (const t of this.papers.values()) this.gl.deleteTexture(t);
    this.papers.clear();
  }
}
