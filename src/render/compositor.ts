import { MOVES } from '../model/boils';
import { layerBoilFrame, slowestBoil } from '../model/timing';
import { invert, itemBounds, mul } from '../model/geometry';
import { MAX_LAYS, layAt } from '../model/lays';
import { cutFrom, fxAreas, fxMoves, hasFx, layerLooksAt, lookBeat, needBox, spreadBox, strokeArea, zoomAnchor, type LookArea, type PlacedLook } from '../model/looks';
import { onionOps, type Onion } from '../model/onion';
import { splitRuns, type Run, type RunOp } from '../model/runs';
import type { InsideBlend } from '../model/types';
import type { BoilSetting, Layer, Look, LookKind, PictureLayer, Mat2D, Project } from '../model/types';
import { isPicture, type DrawItem, type Item } from '../model/types';
import { bakeCap, planBake, type BakePlan } from './bake';
import type { AssetCache } from './brushes';
import type { Finished } from './finisher';
import { itemSpill, opItems } from './torn';
import {
  createCanvasTexture, createImageTexture, createTarget, cssColorPremultiplied, deleteTarget, getGL,
  uploadBitmap, uploadImage, uploadMask, type GL, type Program, type Target,
} from './gl';
import { InkPainter } from './ink-paint';
import { drawLookMask, lookRim, type Sheet } from './look-mask';
import { lookProgram, type LookProgram } from './look-shaders';
import { LookPainter, needsMips } from './looks';
import { Programs, type ProgramSource } from './programs';
import { allInside, asDrawn, leftToPaint, opTokens, opsBounds, runCacheKey, unpremultiplied, wayToPaint, type Box, type RunPic, type Way } from './raster';
import { BOIL, FULLSCREEN_VS, LAYER_FS, QUAD_FS, QUAD_VS, boilFragment, boilNumbers, boilProgram, effectPad, uniformsIn, type BoilProgram } from './shaders';
import { cutsTo, imageBounds } from './under';
import type { View } from './view';
import { PAPER_TILE, paperOffset, paperScale, paperTile } from './paper';
import { idSeed, maxGap, scanGrainOffset, scanOn, sheetPose, sheetSeed } from '../model/scan';
import { dustCanvas, tapeCanvas } from './scanbed';

/** Grain strength Print & scan uses when the drawing's paper is Plain. */
const SCAN_PLAIN_GRAIN = 35;
import type { PaperType } from '../model/types';


/** Flipbook budget: all boil frames' composites are cached while they fit in this many bytes. */
export const FLIPBOOK_BUDGET_BYTES = 256 * 1024 * 1024;
/** Memory for the drawings of animation frames not on screen, kept so playback doesn't redraw them each frame. */
export const CEL_CACHE_BYTES = 192 * 1024 * 1024;
/** Run textures kept for reuse after their run is pruned (each is canvas-sized). */
const SPARE_TEXTURES = 1;

/** Stable hash of a string to 0..1000 (with a fractional part), so different runs boil differently. */
export function runHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ((h >>> 0) % 100000) / 100;
}

function clampBox(x0: number, y0: number, x1: number, y1: number, w: number, h: number): Box | null {
  const b: Box = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(w, Math.ceil(x1)), Math.min(h, Math.ceil(y1))];
  return b[2] > b[0] && b[3] > b[1] ? b : null;
}

/** Bounds a run's pass can touch: union of its draw items' bounds (scaled brush width included) plus how far its effect reaches. */
export function runBounds(run: Run, w: number, h: number): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [op, it] of run.ops.flatMap((o) => opItems(o).map((i) => [o, i] as const))) {
    const b = itemBounds(it);
    if (b.w <= 0 && b.h <= 0) continue; // no geometry
    const extra = itemSpill(op, it); // a scaled brush's extra width, stamp slop, shadows
    x0 = Math.min(x0, b.x - extra); y0 = Math.min(y0, b.y - extra);
    x1 = Math.max(x1, b.x + b.w + extra); y1 = Math.max(y1, b.y + b.h + extra);
  }
  if (x0 === Infinity) return null;
  const pad = effectPad(run.boil);
  return clampBox(x0 - pad, y0 - pad, x1 + pad, y1 + pad, w, h);
}

/** What it draws with: a program for each way of moving, one that copies layers, one that shows the picture. */
type ProgramName = BoilProgram | 'layer' | 'quad';
const programOf = (k: ProgramName): ProgramSource =>
  k === 'layer' ? { vs: FULLSCREEN_VS, fs: LAYER_FS, uniforms: uniformsIn(LAYER_FS) }
    : k === 'quad' ? { vs: QUAD_VS, fs: QUAD_FS, uniforms: uniformsIn(QUAD_VS, QUAD_FS) }
      : (() => { const fs = boilFragment(k as BoilProgram); return { vs: FULLSCREEN_VS, fs, uniforms: uniformsIn(fs) }; })();
/** What the things in a drawing are moved with. */
const movesIn = (p: Project): Set<BoilProgram> => new Set(p.layers.flatMap((l) => (!l.visible ? []
  : isPicture(l) ? [boilProgram(l.boil)]
    : l.kind === 'drawing' ? l.items.flatMap((it) => (it.kind === 'erase' ? [] : [boilProgram(it.boil)])) : [])));
/** What is made ready ahead of time: each way to move. (With something on top: warmBoil, once a brush has it.) */
const LIKELY: BoilProgram[] = MOVES.filter((m) => m !== 'reshuffle');

/** A live run's picture on the GPU, and what it shows. */
interface RunTex extends RunPic { tex: WebGLTexture }
/** `area`: a modifier's run: where it shows and what it reads; `anchor`, `back`: what Zoom in and Cut-out need (see LookDraw). */
interface LayerRun { run: Run; key: string; hash: number; bounds: Box | null; redone?: { from: string; box: Box | null }; area?: LookArea; anchor?: [number, number]; back?: Mat2D }
/** A run on the GPU that covers only `box` of the canvas: a modifier's mask or rim, or an older run cut down to what it paints. */
interface Patch { tex: WebGLTexture; box: Box; kind: 'mask' | 'rim' | 'crop' }
/**
 * The bottom-most `keys.length` runs of a layer, pre-rendered with their effects once per boil frame
 * (targets[f] holds boil frame f). Their own textures are freed.
 */
interface Bake { keys: string[]; frames: number; targets: Target[]; bounds: Box | null }
interface LayerState {
  /** By run cache key. */
  textures: Map<string, RunTex>;
  /** By run cache key. */
  patches: Map<string, Patch>;
  /** Every run of the layer, bottom first; the first `bake.keys.length` are drawn from the bake. */
  runs: LayerRun[];
  bake: Bake | null;
  /** The item list and boil frame count it was last built from (an unchanged layer needs no rebuild). */
  items?: Item[];
  frames?: number;
  /** A fill's picture was still loading when it was built (so it is built again, not skipped, until it is not). */
  missing?: boolean;
}

const unionBox = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const meet = (a: Box, b: Box | null): Box | null => {
  if (!b) return a;
  const c: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return c[2] > c[0] && c[3] > c[1] ? c : null;
};
const sizeOf = (b: Box): number => (b[2] - b[0]) * (b[3] - b[1]);
const movedBox = (b: Box, dx: number, dy: number): Box => (dx || dy ? [Math.floor(b[0] + dx), Math.floor(b[1] + dy), Math.ceil(b[2] + dx), Math.ceil(b[3] + dy)] : b);
const movedArea = (a: LookArea, dx: number, dy: number): LookArea => (dx || dy ? { box: movedBox(a.box, dx, dy), reach: a.reach, ...(a.from ? { from: movedBox(a.from, dx, dy) } : {}) } : a);
/** What a change touches: nothing (null), a box of the canvas, or all of it. */
export type Change = Box | null | 'all';
const joined = (a: Change, b: Change): Change => (a === 'all' || b === 'all' ? 'all' : unionBox(a, b));
/** A change seen through looks lying over it. */
const carried = (c: Change, looks: readonly LookArea[]): Change => (!c || c === 'all' || !looks.length ? c : spreadBox(c, looks));

/**
 * Where a layer looks different after its runs went from `prev` to `next`: runs are compared place by place, and one
 * that differs touches the bounds of both. `redone`: the only part of a run that looks different from run `from` of
 * before; all of it does once it wobbles another way (`hash`). `from`: what changed under the layer. A modifier's run
 * (`area`) carries what changed under it as far as it reads. Pure.
 */
export function changedBox(prev: readonly { key: string; bounds: Box | null; hash?: number }[],
  next: readonly { key: string; bounds: Box | null; hash?: number; redone?: { from: string; box: Box | null }; area?: LookArea }[], from: Change = null): Change {
  let box = from;
  for (let i = 0; i < Math.max(prev.length, next.length); i++) {
    const a = prev[i], b = next[i];
    if (a && b?.redone && b.redone.from === a.key && b.hash === a.hash) box = joined(box, b.redone.box);
    else if (!a || !b || a.key !== b.key) box = joined(box, unionBox(a?.bounds ?? null, b?.bounds ?? null));
    if (b?.area) box = carried(box, [b.area]);
  }
  return box;
}

/** Whether two layers are drawn the same way, apart from a drawing layer's strokes (those are compared by run). Pure. */
export function sameLook(a: Layer, b: Layer): boolean {
  if (a === b) return true;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (k === 'name' || (a.kind === 'drawing' && (k === 'items' || k === 'frames' || k === 'held'))) continue;
    if (x[k] !== y[k]) return false;
  }
  return true;
}

/** One cached composite. `frame` is the boil frame index it holds, -1 = stale; `stale`: the only part that is out of date. */
interface Slot { target: Target; frame: number; mips: boolean; stale: Box | null }

const IDENT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const NO_BOIL: BoilSetting = { type: 'none', strength: 0 };
const NO_INK = [0, 0, 0, 0] as const;

/** Canvas px -> px of a picture that covers `box` of a layer moved by dx, dy. */
const intoBox = (b: Box, dx: number, dy: number): Float32Array => new Float32Array([1, 0, 0, 0, 1, 0, -b[0] - dx, -b[1] - dy, 1]);

/** In a layer with modifiers: how many of its newest runs keep a whole canvas (the others are cut down to what they paint). */
const KEEP_WHOLE = MAX_LAYS;

/**
 * The looks in one boil step's picture. `areas`: every one, bottom to top. `fx`: by layer index, what is put on that whole
 * layer. `behind`: the layers before which the picture is kept for Scissors to show, and `shows` which of those a run shows.
 */
interface LookPlan { areas: LookArea[]; fx: Map<number, PlacedLook[]>; behind: Map<number, number>; shows: Map<LayerRun, number> }
/** What of a drawing layer shows in this step, and where. */
interface Shown { runs: LayerRun[]; baked: Bake | null; whole: Map<string, WebGLTexture>; patches: Map<string, Patch>; dx: number; dy: number; at: (b: Box | null) => Box | null; union: Box }

function mat3Of(m: Mat2D): Float32Array {
  return new Float32Array([m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1]);
}

/**
 * Renders a Project with its boil effects in WebGL2.
 * Everything depends only on the integer boil frame index, so preview and export loop seamlessly.
 * Composites are cached as a flipbook (one per boil frame index) while they fit FLIPBOOK_BUDGET_BYTES,
 * so steady playback and pan/zoom are a single textured quad. setProject marks the part of the flipbook that changed (a new
 * stroke's box), and only that part is composed again.
 * Beyond the budget only one composite is kept and each boil step recomposes.
 * A drawing layer with more than RUN_BUDGET runs bakes its oldest runs (see planBake), so memory and frame cost
 * stay flat however many boil settings were used.
 */
export class Compositor {
  private gl: GL;
  private progs: Programs<ProgramName>;
  private warmed = 0; // ways of moving got ready ahead of time (see warmNext)
  private vao: WebGLVertexArrayObject;

  private project: Project | null = null;
  private layers = new Map<string, LayerState>();
  private images = new Map<string, WebGLTexture>(); // asset id -> texture
  private shownFrame = new Map<string, string>(); // video layer id -> asset id of the last frame it showed
  private slots: Slot[] = [];
  private flipbook = false;
  private layerTarget: Target | null = null;
  private spareTextures: WebGLTexture[] = [];

  private lastFrame = 0; // boil frame index last rendered
  private paper: { type: PaperType; tex: WebGLTexture } | null = null; // the paper tile on the GPU
  private celUse = new Map<string, number>(); // layer state key -> last use (higher = newer), for animation frames
  private useClock = 0;
  private disposed = false;
  private painter: LookPainter;
  private ink: InkPainter;
  private work = new Map<string, Target>(); // canvas-sized targets looks are worked out on, by name
  private cel = 0; // the animation frame last rendered

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = (this.gl = getGL(canvas));
    this.progs = new Programs(gl, programOf);
    for (const k of ['quad', 'layer', 'none'] as const) this.progs.warm(k);
    this.vao = gl.createVertexArray()!;
    this.painter = new LookPainter(gl);
    this.ink = new InkPainter(gl);
  }

  /** Gets one more way of moving ready in the background, so that picking it later doesn't wait. False: there are no more. */
  warmNext(): boolean {
    if (this.disposed || this.isLost() || this.warmed >= LIKELY.length) return false;
    if (this.progs.ready(LIKELY[this.warmed])) this.warmed++;
    return true;
  }

  /** Gets what a boil setting is drawn with ready in the background, before its first stroke. */
  warmBoil(b: BoilSetting): void { if (!this.disposed && !this.isLost()) this.progs.warm(boilProgram(b)); }

  /** Gets a look ready in the background, before its first stroke. */
  warmLook(look: Look): void { if (!this.disposed && !this.isLost()) this.painter.warm(look); }

  /**
   * Whether a look or a boil that isn't ready yet is left out of the picture instead of waited for (making one takes up
   * to a few seconds). For the editor, which asks `looksArrived` on each frame; exports wait.
   */
  lazyLooks = false;
  private missed = new Map<LookProgram, Look>(); // looks left out of the pictures made so far
  private waits(look: Look): boolean {
    if (!this.lazyLooks || this.painter.ready(look)) return false;
    this.missed.set(lookProgram(look), look);
    return true;
  }
  /** Whether the picture on show goes without this look for now. */
  missing(look: Look): boolean { return this.missed.has(lookProgram(look)); }
  private missedBoils = new Set<BoilProgram>(); // ways to boil that the pictures made so far go without
  /** What a boil setting is drawn with: while that is still being made, just how it moves (or standing still). */
  private boilWith(boil: BoilSetting): Program {
    const k = boilProgram(boil), { progs } = this;
    if (!this.lazyLooks || progs.ready(k)) return progs.get(k) ?? progs.must('none');
    this.missedBoils.add(k);
    const move = k.split('+')[0] as BoilProgram;
    return (move !== k && progs.ready(move) ? progs.get(move) : null) ?? progs.must('none');
  }
  /** True once more of what was left out is ready: the pictures are then made again, on the next render. */
  looksArrived(): boolean {
    if ((!this.missed.size && !this.missedBoils.size) || this.disposed || this.isLost()) return false;
    let more = false;
    for (const k of [...this.missedBoils]) if (this.progs.ready(k)) { this.missedBoils.delete(k); more = true; }
    for (const [k, look] of [...this.missed]) if (this.painter.ready(look)) { this.missed.delete(k); more = true; }
    if (more) for (const s of this.slots) { s.frame = -1; s.stale = null; }
    return more;
  }

  /** Number of composites currently cached (for diagnostics/tests). */
  get cachedFrames(): number {
    return this.slots.filter((s) => s.frame >= 0).length;
  }

  /** True when the boil steps don't all fit in memory, so each one composes every layer again (large drawings). */
  get heavy(): boolean { return !!this.project && !this.flipbook; }

  /** True once the GL context is lost (Android drops background contexts): nothing renders until a new Compositor. */
  isLost(): boolean {
    return this.gl.isContextLost();
  }

  setProject(p: Project, assets: AssetCache): void {
    if (this.disposed) return;
    const gl = this.gl;
    if (!this.project || this.project.width !== p.width || this.project.height !== p.height) this.resize(p.width, p.height);
    const was = this.project;
    if (!was) for (const t of movesIn(p)) this.progs.warm(t); // (made while its lines are painted)
    this.project = p;
    this.configureSlots(p);
    // What this change touches: everything, unless only the strokes of drawing layers differ (then their boxes).
    let change: Change = was && was.background === p.background && was.timing.frames === p.timing.frames
      && was.layers.length === p.layers.length && was.layers.every((l, i) => sameLook(l, p.layers[i])) ? null : 'all';
    const wasKeys = new Set(was?.layers.map((l) => Compositor.stateKey(l)));
    const frames = Math.max(1, Math.floor(p.timing.frames));

    const liveLayers = new Set<string>();
    const liveAssets = new Set<string>();
    const animated = new Map<string, number>(); // animated layer id -> frame count
    for (const layer of p.layers) {
      if (!layer.visible) continue; // hidden layers hold no textures; showing one rebuilds it
      if (layer.kind === 'sticker') continue; // callers expand stickers first (expandStickers)
      if (isPicture(layer)) {
        liveAssets.add(layer.asset);
        if (!this.images.has(layer.asset)) {
          const bmp = assets.get(layer.asset);
          if (bmp) { const tex = createImageTexture(gl); uploadBitmap(gl, tex, bmp); this.images.set(layer.asset, tex); change = 'all'; }
        }
        if (layer.kind === 'video') {
          // A video frame still decoding: keep showing the last frame this layer had instead of a blank flash.
          const prev = this.shownFrame.get(layer.id);
          if (this.images.has(layer.asset)) this.shownFrame.set(layer.id, layer.asset);
          else if (prev && this.images.has(prev)) liveAssets.add(prev);
        }
        continue;
      }
      const key = Compositor.stateKey(layer);
      liveLayers.add(key);
      if (layer.frames) { animated.set(layer.id, layer.frames.length); this.celUse.set(key, ++this.useClock); }
      let st = this.layers.get(key);
      if (!st) { st = Compositor.newState(); this.layers.set(key, st); }
      if (!wasKeys.has(key)) change = 'all'; // another frame's drawing
      if (Compositor.upToDate(st, layer.items, frames)) change = carried(change, Compositor.areasOf(layer, st));
      else if (layer.shift) change = this.updateLayer(st, layer.items, frames, assets) ? 'all' : carried(change, Compositor.areasOf(layer, st));
      else change = this.updateLayer(st, layer.items, frames, assets, change);
      if (hasFx(layer)) change = carried(change, fxAreas(layer, p.width, p.height));
    }
    for (const s of this.slots) {
      if (change === 'all') { s.frame = -1; s.stale = null; } else if (s.frame >= 0 && change) s.stale = unionBox(s.stale, clampBox(...change, p.width, p.height));
    }
    // Other frames of animated layers stay cached (most recently shown first) while they fit CEL_CACHE_BYTES (at least 2).
    const spare: string[] = [];
    for (const key of this.layers.keys()) {
      if (liveLayers.has(key)) continue;
      const [id, cel] = key.split('#');
      if (cel !== undefined && +cel < (animated.get(id) ?? 0)) spare.push(key);
    }
    spare.sort((a, b) => (this.celUse.get(b) ?? 0) - (this.celUse.get(a) ?? 0));
    const keep = new Set<string>();
    let bytes = 0;
    for (const key of spare) {
      bytes += Compositor.bytesOf(this.layers.get(key)!, p);
      if (keep.size >= 2 && bytes > CEL_CACHE_BYTES) break;
      keep.add(key);
    }
    for (const [key, st] of this.layers) {
      if (liveLayers.has(key) || keep.has(key)) continue;
      this.freeLayer(st);
      this.layers.delete(key);
      this.celUse.delete(key);
    }
    for (const [id, tex] of this.images) if (!liveAssets.has(id)) { gl.deleteTexture(tex); this.images.delete(id); }
  }

  /**
   * Builds the animated layers of another frame (the next one, during playback) without showing it: their strokes are
   * drawn and uploaded now, in the spare time between frames, so switching to that frame later is quick. It stays in
   * the frame cache like a frame that was shown.
   */
  prepare(p: Project, assets: AssetCache): void {
    const shown = this.project;
    if (this.disposed || !shown || p.width !== shown.width || p.height !== shown.height) return;
    const frames = Math.max(1, Math.floor(p.timing.frames));
    const onShow = new Set(shown.layers.map((l) => Compositor.stateKey(l)));
    this.project = p; // updateLayer and bake read the size and paper from here
    try {
      for (const layer of p.layers) {
        if (!layer.visible || layer.kind !== 'drawing' || !layer.frames) continue;
        const key = Compositor.stateKey(layer);
        this.celUse.set(key, ++this.useClock);
        let st = this.layers.get(key);
        if (!st) { st = Compositor.newState(); this.layers.set(key, st); }
        if (!Compositor.upToDate(st, layer.items, frames) && this.updateLayer(st, layer.items, frames, assets) && onShow.has(key)) for (const s of this.slots) s.frame = -1;
      }
    } finally {
      this.project = shown;
    }
  }

  /** The onion skin asked for. `todo`: what to paint, until it is on the 'onion' target; `waits`: fills whose picture is still loading. */
  private onion: { key: string; todo: { groups: RunOp[][]; color: string; alpha: number }[] | null; all: RunOp[]; warmed: number; waits: string[]; mips: boolean } | null = null;

  /**
   * Shows other drawings faintly over the picture (null: none). Asked for on every frame: it is painted when its key
   * changes, textured pieces a few at a time, so that changing frames never waits for them. True when the picture on
   * show looks different now.
   */
  setOnion(skin: Onion | null, assets: AssetCache): boolean {
    const p = this.project;
    if (!p || this.disposed || this.isLost()) return false;
    let o = this.onion, changed = false;
    const arrived = !!o?.waits.length && o.waits.every((id) => assets.get(id)); // painted again with them
    if (arrived || o?.key !== skin?.key) {
      changed = !!o && !o.todo;
      if (!skin) {
        this.onion = null;
        this.dropTarget('onion'); // (not while a drawing plays: that needs the memory)
        return changed;
      }
      const todo = skin.steps.map((s) => ({ groups: onionOps(s.lists), color: s.color, alpha: s.alpha }));
      const all = todo.flatMap((s) => s.groups.flat());
      o = { key: skin.key, todo, all, warmed: 0, waits: all.flatMap((op) => (op.kind === 'fill' && !assets.get(op.mask) ? [op.mask] : [])), mips: false };
      this.onion = o;
    }
    if (!o?.todo) return changed;
    const t0 = performance.now();
    o.warmed = this.ink.warm(o.all, o.warmed, p.width, p.height, assets, () => performance.now() - t0 < 8);
    if (o.warmed < o.all.length) return changed;
    this.paintOnion(o.todo, assets);
    o.todo = null;
    return true;
  }

  private paintOnion(steps: { groups: RunOp[][]; color: string; alpha: number }[], assets: AssetCache): void {
    const gl = this.gl, p = this.project!, out = this.target('onion', true), one = this.target('work');
    const onto = (t: Target, fresh: boolean) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, p.width, p.height);
      gl.disable(gl.SCISSOR_TEST);
      if (fresh) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.vao);
    };
    steps.forEach(({ groups, color, alpha }, i) => {
      let shape = one;
      groups.forEach((ops, k) => {
        this.ink.paint(one.tex, p.width, p.height, ops, assets, true);
        if (groups.length < 2) return;
        shape = this.target('before');
        onto(shape, k === 0);
        this.copyPass(one.tex, 1);
      });
      onto(out, i === 0);
      this.copyPass(shape.tex, alpha, cssColorPremultiplied(color));
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Lays the onion skin over the picture just drawn, in the same place. */
  private showOnion(scale: number): void {
    const o = this.onion, tex = this.work.get('onion')?.tex;
    if (!o || o.todo || !tex) return;
    const gl = this.gl, q = this.progs.must('quad');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (scale < 0.999 && !o.mips) { gl.generateMipmap(gl.TEXTURE_2D); o.mips = true; }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, scale < 0.999 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    for (const off of ['uPaperK', 'uScanK', 'uSheetOn', 'uDustOn', 'uTapeOn']) gl.uniform1f(q.u[off], 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
  }

  /**
   * Frees every texture, bake and composite but keeps the programs and the GL context (e.g. while an export
   * needs the memory). The canvas keeps showing its last frame; the next setProject rebuilds everything.
   */
  suspend(): void {
    if (this.disposed) return;
    this.releaseAll();
    this.project = null;
  }

  /**
   * Render boil frame `boilFrame`. view = null draws the full canvas 1:1 (export); otherwise the artboard is drawn
   * through the view. `cel` is the animation frame shown (Print & scan picks each frame's sheet from it); `sheet`
   * shifts and tilts that sheet (playback and export only, so drawing always lines up with the pen).
   */
  render(boilFrame: number, view: View | null, opts: { cel?: number; sheet?: boolean } = {}): void {
    const p = this.project;
    if (!p || this.disposed) return;
    const gl = this.gl;
    const cel = opts.cel ?? 0;
    if (cel !== this.cel) {
      this.cel = cel;
      if (this.looksByFrame(p)) for (const s of this.slots) { s.frame = -1; s.stale = null; }
    }
    const fi = this.frameIndex(boilFrame);
    const slot = this.ensureComposed(fi);
    this.lastFrame = fi;

    const bw = gl.drawingBufferWidth, bh = gl.drawingBufferHeight;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, bw, bh);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const v: View = view ?? { scale: 1, tx: 0, ty: 0, rotation: 0 };
    const c = Math.cos(v.rotation) * v.scale, s = Math.sin(v.rotation) * v.scale;
    // canvas px -> screen px -> clip (y flipped: screen top = clip +1). Column-major mat3.
    const kx = 2 / bw, ky = -2 / bh;
    const toClip = new Float32Array([
      c * kx, s * ky, 0,
      -s * kx, c * ky, 0,
      v.tx * kx - 1, v.ty * ky + 1, 1,
    ]);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, slot.target.tex);
    let min: number = gl.LINEAR, mag: number = gl.LINEAR;
    if (v.scale < 0.999) {
      if (!slot.mips) { gl.generateMipmap(gl.TEXTURE_2D); slot.mips = true; }
      min = gl.LINEAR_MIPMAP_LINEAR;
    } else if (v.scale >= 2) {
      min = mag = gl.NEAREST; // crisp pixels when zoomed in
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);

    const q = this.progs.must('quad');
    gl.useProgram(q.prog);
    gl.uniform1i(q.u.uTex, 0);
    gl.uniform2f(q.u.uCanvasSize, p.width, p.height);
    // Paper and Print & scan are laid over the artboard here, after compositing: the eyedropper (readPixel) still sees
    // the true colors. Print & scan on Plain paper still gets a light Sketch grain.
    const scan = scanOn(p) ? p.scan! : null;
    const bfi = fi % Math.max(1, Math.floor(p.timing.frames)); // the boil frame (fi is a step of a possibly longer loop)
    const seed = sheetSeed(opts.cel ?? 0, bfi, p.anim?.count ?? 1);
    const paperOn = !!p.paper && p.paper.strength > 0;
    const paper = paperOn ? this.paperTexture(p.paper!.type) : scan ? this.paperTexture('sketch') : null;
    gl.uniform1f(q.u.uPaperK, paper ? (paperOn ? Math.min(100, p.paper!.strength) : SCAN_PLAIN_GRAIN) / 100 : 0);
    gl.uniform1f(q.u.uScanK, scan ? Math.min(100, scan.strength) / 100 : 0);
    const sheetOn = !!scan && !!opts.sheet;
    gl.uniform1f(q.u.uSheetOn, sheetOn ? 1 : 0);
    if (scan) {
      const pose = sheetOn ? sheetPose(seed, scan.strength, p.width, p.height) : { dx: 0, dy: 0, rot: 0 };
      gl.uniform4f(q.u.uSheet, Math.cos(pose.rot), Math.sin(pose.rot), pose.dx, pose.dy);
      gl.uniform1f(q.u.uEdge, scan.edge ? 0.004 * Math.max(p.width, p.height) : 0);
      gl.uniform1f(q.u.uFill, scan.fill ? 1 : 0);
      const bg = cssColorPremultiplied(p.background);
      gl.uniform3f(q.u.uBed, bg[0] * 0.88, bg[1] * 0.88, bg[2] * 0.88);
    }
    // Dust, hairs and tape: pictures made once per drawing and size (they stay put from frame to frame).
    const dust = scan?.dust ? this.bedTexture('dust', p) : null, tape = scan?.tape ? this.bedTexture('tape', p) : null;
    gl.uniform1f(q.u.uDustOn, dust ? 1 : 0);
    gl.uniform1f(q.u.uTapeOn, tape ? 1 : 0);
    gl.uniform1f(q.u.uTapeM, tape && scan?.fill ? maxGap(p.width, p.height) : 0);
    const blank = !dust || !tape ? this.blank() : null; // made first: making it binds on the active unit (0, rebound below)
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, dust ?? blank);
    gl.uniform1i(q.u.uDust, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tape ?? blank);
    gl.uniform1i(q.u.uTape, 3);
    gl.activeTexture(gl.TEXTURE0);
    if (paper) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, paper);
      gl.uniform1i(q.u.uPaper, 1);
      const [ox, oy] = scan ? scanGrainOffset(seed) : paperOffset(bfi, p.paper!.moves);
      const k = paperScale(p.width, p.height);
      gl.uniform2f(q.u.uPaperOff, ox * k, oy * k);
      gl.uniform1f(q.u.uPaperSize, PAPER_TILE * k);
      gl.activeTexture(gl.TEXTURE0);
    }
    // Making the paper texture (first use of a kind) binds it on unit 0: put the artboard back.
    gl.bindTexture(gl.TEXTURE_2D, slot.target.tex);
    gl.uniformMatrix3fv(q.u.uToClip, false, toClip);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.showOnion(v.scale);
  }

  /** Composited artboard pixel at canvas (x, y) for the last rendered boil frame, unpremultiplied 0..255. */
  readPixel(x: number, y: number): [number, number, number, number] {
    const p = this.project;
    if (!p || this.disposed) return [0, 0, 0, 0];
    const gl = this.gl;
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= p.width || yi >= p.height) return [0, 0, 0, 0];
    const slot = this.ensureComposed(this.frameIndex(this.lastFrame)); // timing may have changed since
    const out = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, slot.target.fbo);
    gl.readPixels(xi, yi, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out); // texel row = canvas row (top-down)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const a = out[3];
    if (a === 0) return [0, 0, 0, 0];
    const un = (n: number) => Math.min(255, Math.round((n * 255) / a));
    return [un(out[0]), un(out[1]), un(out[2]), a];
  }

  /**
   * What is on a drawing layer, as it was drawn: without its movement, modifiers and opacity. Canvas-sized, as a 2D canvas
   * gives its pixels. Null when these items aren't here (the layer is hidden, say).
   */
  readLayer(layer: Layer, assets: AssetCache): Uint8ClampedArray<ArrayBuffer> | null {
    const p = this.project, gl = this.gl, st = p && layer.kind === 'drawing' ? this.layers.get(Compositor.stateKey(layer)) : undefined;
    if (!p || !st || layer.kind !== 'drawing' || this.disposed || st.missing || st.items !== layer.items) return null;
    const to = this.target('read');
    let spare: WebGLTexture | null = null;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const r of asDrawn(st.runs)) {
      if (!r.bounds) continue;
      const cropped = st.patches.get(r.key);
      let tex = cropped?.tex ?? st.textures.get(r.key)?.tex;
      if (!tex) { // baked: only its moving pictures are left
        tex = spare ??= this.allocTexture();
        this.ink.paint(tex, p.width, p.height, r.run.ops, assets, true);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.bindVertexArray(this.vao);
      gl.viewport(0, 0, p.width, p.height);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      const c = cropped?.box;
      this.boilPass(tex, NO_BOIL, 0, 1, 0, 1, c ? intoBox(c, 0, 0) : IDENT3, c ? c[2] - c[0] : p.width, c ? c[3] - c[1] : p.height, 0, r.run.blend);
    }
    const px = new Uint8Array(p.width * p.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.readPixels(0, 0, p.width, p.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.dropTarget('read');
    if (spare) this.freeTexture(spare);
    return unpremultiplied(px);
  }

  dispose(): void {
    if (this.disposed) return;
    const gl = this.gl;
    this.releaseAll();
    this.progs.dispose();
    this.painter.dispose();
    if (this.paper) { gl.deleteTexture(this.paper.tex); this.paper = null; }
    if (this.blankTex) { gl.deleteTexture(this.blankTex); this.blankTex = null; }
    gl.deleteVertexArray(this.vao);
    this.project = null;
    this.disposed = true;
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the context slot now (Android caps live contexts)
  }

  // ---- internals ----

  private bedTex = new Map<'dust' | 'tape', { key: string; tex: WebGLTexture }>();
  private blankTex: WebGLTexture | null = null;
  /** A 1x1 see-through texture, bound to the dust and tape units when they are off (a sampler should never see none). */
  private blank(): WebGLTexture {
    if (this.blankTex) return this.blankTex;
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.blankTex = tex;
    return tex;
  }
  /** The dust-and-hair or tape picture for this drawing, made on first use. */
  private bedTexture(kind: 'dust' | 'tape', p: Project): WebGLTexture | null {
    const past = kind === 'tape' && p.scan?.fill ? maxGap(p.width, p.height) : 0; // tape goes on past a filled-in edge
    const key = `${p.id}|${p.width}x${p.height}|${past}`;
    const hit = this.bedTex.get(kind);
    if (hit?.key === key) return hit.tex;
    const gl = this.gl;
    if (hit) { gl.deleteTexture(hit.tex); this.bedTex.delete(kind); }
    let pic: OffscreenCanvas;
    try { pic = kind === 'dust' ? dustCanvas(idSeed(p.id), p.width, p.height) : tapeCanvas(idSeed(p.id), p.width, p.height, past); } catch { return null; }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.bedTex.set(kind, { key, tex });
    return tex;
  }

  /** The paper tile as a repeating, mipmapped texture (one kind kept at a time). */
  private paperTexture(type: PaperType): WebGLTexture | null {
    if (this.paper?.type === type) return this.paper.tex;
    const gl = this.gl;
    if (this.paper) gl.deleteTexture(this.paper.tex);
    this.paper = null;
    let tile: OffscreenCanvas;
    try { tile = paperTile(type); } catch { return null; }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.paper = { type, tex };
    return tex;
  }

  private static newState(): LayerState {
    return { textures: new Map(), patches: new Map(), runs: [], bake: null };
  }

  /** The areas of a drawing layer's modifiers, where they are on the canvas, bottom to top. */
  private static areasOf(layer: Layer, st: LayerState): LookArea[] {
    const [dx, dy] = (layer.kind === 'drawing' && layer.shift) || [0, 0];
    return st.runs.flatMap((r) => (r.area ? [movedArea(r.area, dx, dy)] : []));
  }

  /** GPU memory a layer's frame holds (an empty one counts as a texture, so there are never too many of them). */
  private static bytesOf(st: LayerState, p: Project): number {
    const whole = p.width * p.height * 4;
    let n = (st.textures.size + (st.bake?.targets.length ?? 0)) * whole;
    for (const pt of st.patches.values()) n += sizeOf(pt.box) * (pt.kind === 'mask' ? 1 : 4);
    return Math.max(whole, n);
  }

  /** Whether a look on show has another pattern or other settings on each animation frame. */
  private looksByFrame(p: Project): boolean {
    return p.layers.some((l) => l.visible && (fxMoves(l.fx) || ('outer' in l && fxMoves(l.outer))
      || (l.kind === 'drawing' && !!this.layers.get(Compositor.stateKey(l))?.runs.some((r) => r.run.look?.change === 'frame'))));
  }

  /** Cache key of a drawing layer's render state: animated layers have one per frame (found by its item list). */
  private static stateKey(layer: Layer): string {
    if (layer.kind !== 'drawing' || !layer.frames) return layer.id;
    const i = layer.frames.indexOf(layer.items);
    return `${layer.id}#${i < 0 ? 'x' : i}`;
  }

  /** Boil steps in one loop: the boil frames, times the slowest layer's factor. */
  private static cycle(p: Project): number {
    return Math.max(1, Math.floor(p.timing.frames)) * slowestBoil(p.layers);
  }

  private frameIndex(frame: number): number {
    const n = Compositor.cycle(this.project!);
    return ((Math.floor(frame) % n) + n) % n;
  }

  /** Bytes of one composite including its mip chain. */
  private static compositeBytes(w: number, h: number): number {
    return Math.ceil((w * h * 4 * 4) / 3);
  }

  /** Decide flipbook vs single composite for this project; allocate slots lazily, free extras. */
  private configureSlots(p: Project): void {
    const steps = Compositor.cycle(p);
    this.flipbook = steps * Compositor.compositeBytes(p.width, p.height) <= FLIPBOOK_BUDGET_BYTES;
    const want = this.flipbook ? steps : 1;
    while (this.slots.length > want) deleteTarget(this.gl, this.slots.pop()!.target);
  }

  private slotFor(fi: number): Slot {
    const idx = this.flipbook ? fi : 0;
    let s = this.slots[idx];
    if (!s) {
      const p = this.project!;
      while (this.slots.length <= idx) this.slots.push({ target: createTarget(this.gl, p.width, p.height, true), frame: -1, mips: false, stale: null });
      s = this.slots[idx];
    }
    return s;
  }

  private ensureComposed(fi: number): Slot {
    const slot = this.slotFor(fi);
    if (slot.frame !== fi) this.compose(fi, slot, null);
    else if (slot.stale) this.compose(fi, slot, slot.stale);
    return slot;
  }

  private resize(w: number, h: number): void {
    const gl = this.gl;
    const max = this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (w > max || h > max) throw new Error(`Canvas ${w}x${h} exceeds this GPU's texture limit (${max})`);
    // Composites, run textures and bakes are canvas-sized: drop them all (image textures are not).
    const images = this.images;
    this.images = new Map();
    this.releaseAll();
    this.images = images;
  }

  /** Deletes all per-project GPU memory (not the programs). */
  private releaseAll(): void {
    const gl = this.gl;
    for (const st of this.layers.values()) this.freeLayer(st, true);
    this.layers.clear();
    this.celUse.clear();
    for (const tex of this.images.values()) gl.deleteTexture(tex);
    this.images.clear();
    for (const b of this.bedTex.values()) gl.deleteTexture(b.tex);
    this.bedTex.clear();
    for (const tex of this.spareTextures) gl.deleteTexture(tex);
    this.spareTextures = [];
    for (const s of this.slots) deleteTarget(gl, s.target);
    this.slots = [];
    deleteTarget(gl, this.layerTarget);
    this.layerTarget = null;
    for (const t of this.work.values()) deleteTarget(gl, t);
    this.work.clear();
    this.onion = null;
    this.ink.release();
  }

  private freeLayer(st: LayerState, hard = false): void {
    for (const rt of st.textures.values()) { if (hard) this.gl.deleteTexture(rt.tex); else this.freeTexture(rt.tex); }
    st.textures.clear();
    for (const pt of st.patches.values()) this.gl.deleteTexture(pt.tex);
    st.patches.clear();
    this.dropBake(st);
    st.runs = [];
  }

  private dropBake(st: LayerState): void {
    if (!st.bake) return;
    for (const t of st.bake.targets) deleteTarget(this.gl, t);
    st.bake = null;
  }

  /** A layer built from these same items needs nothing: its textures already show them. */
  private static upToDate(st: LayerState, items: Item[], frames: number): boolean {
    return !st.missing && st.items === items && st.frames === frames;
  }

  /** Sees that a live run has its picture. Returns how it got it, if it had none. `taken`: see wayToPaint. */
  private paintRun(st: LayerState, run: Run, key: string, assets: AssetCache, taken: (key: string) => boolean): Way | null {
    if (st.textures.has(key)) return null;
    const p = this.project!, tokens = opTokens(run, assets), way = wayToPaint(st.textures, run, tokens, taken, p.width, p.height);
    const { from, ops, box } = way, tex = from === null ? this.allocTexture() : st.textures.get(from)!.tex;
    if (box !== null) this.ink.paint(tex, p.width, p.height, ops, assets, from === null || !!box, box);
    if (from !== null) st.textures.delete(from);
    st.textures.set(key, { tex, run: run.key, tokens, ops: run.ops });
    return way;
  }

  /** A layer's runs with these items, and which of them bake. */
  private static runsOf(st: LayerState | undefined, items: Item[], frames: number, assets: AssetCache): { keyed: { run: Run; key: string }[]; plan: BakePlan } {
    const keyed = splitRuns(items, frames).map((run) => ({ run, key: runCacheKey(run, assets) }));
    const firstBlend = keyed.findIndex((r) => r.run.blend), firstLook = keyed.findIndex((r) => r.run.look);
    return { keyed, plan: planBake(st?.bake ?? null, keyed.map((r) => r.key), frames, undefined, bakeCap(keyed.length, firstBlend, firstLook)) };
  }

  /**
   * What `p` needs painted before it can show and takes long, so that it can be painted beside the app (see finisher.ts)
   * and handed over with `take`. Nothing changes until setProject.
   */
  slowIn(p: Project, assets: AssetCache): RunOp[] {
    if (this.disposed) return [];
    const frames = Math.max(1, Math.floor(p.timing.frames)), same = this.project?.width === p.width && this.project.height === p.height;
    return p.layers.flatMap((l) => {
      if (!l.visible || l.kind !== 'drawing') return [];
      const st = same ? this.layers.get(Compositor.stateKey(l)) : undefined;
      if (st && Compositor.upToDate(st, l.items, frames)) return [];
      const { keyed, plan } = Compositor.runsOf(st, l.items, frames, assets);
      return this.ink.slow(leftToPaint(keyed, assets, st, plan, p.width, p.height));
    });
  }

  /** A stroke as it was painted for the drawing, if that is still here. `cut`: it may go on outside the page. */
  finished(it: DrawItem): { pic: OffscreenCanvas; x: number; y: number; cut: boolean } | null {
    const p = this.project, had = p && !this.disposed ? this.ink.read(it) : null;
    if (!p || !had) return null;
    const [x, y, x1, y1] = had.box, pic = new OffscreenCanvas(x1 - x, y1 - y);
    pic.getContext('2d')!.putImageData(new ImageData(had.px, x1 - x, y1 - y), 0, 0);
    return { pic, x, y, cut: !allInside(had.box, p.width, p.height) };
  }

  /** Takes a piece that was painted beside the app: it is there when a drawing needs it. */
  take(op: RunOp, done: Finished): void { const p = this.project; if (p && !this.disposed) this.ink.take(op, done.pic, done.box, p.width, p.height); }

  /**
   * Paints a drawing layer's live runs, and bakes its oldest runs when it is over the run budget.
   * Returns where the picture looks different now, given what changed under the layer (`from`).
   */
  private updateLayer(st: LayerState, items: Item[], frames: number, assets: AssetCache, from: Change = null): Change {
    const gl = this.gl;
    const p = this.project!;
    const before = st.runs, bakedBefore = st.bake?.keys.length ?? 0, fresh = !st.items;
    const prevRuns = new Map(st.runs.map((r) => [r.key, r]));
    const { keyed, plan } = Compositor.runsOf(st, items, frames, assets), firstLook = keyed.findIndex((r) => r.run.look);
    const wanted = new Set(keyed.slice(plan.count).map((r) => r.key));
    const unused = [...st.patches].filter(([k]) => !wanted.has(k));

    const liveKeys = new Set<string>();
    const next: LayerRun[] = [];
    for (let i = 0; i < keyed.length; i++) {
      const { run, key } = keyed[i];
      const prev = prevRuns.get(key);
      const first = run.ops[0], hash = runHash(first.kind === 'look' ? `s${first.members[0].seed}` : first.id); // (a modifier's pattern goes with its seed: the pieces of a moving line match)
      if (i < plan.count) { // baked: no texture of its own
        next.push({ run, key, hash, bounds: prev ? prev.bounds : runBounds(run, p.width, p.height) });
        continue;
      }
      const patch = st.patches.get(key);
      if (patch && prev) { next.push({ run, key, hash, bounds: prev.bounds, area: prev.area, anchor: prev.anchor, back: prev.back }); continue; }
      const op = run.ops[0];
      if (op.kind === 'look') { // a modifier's mask or rim: on a sheet just big enough for it
        const room = Math.max(0, Math.min(40, Math.floor((this.maxTexture - Math.max(p.width, p.height)) / 2))); // a wobble at the canvas edge finds it there too
        const sheet = (op.part === 'mask' ? drawLookMask : lookRim)(op, p.width, p.height, assets, room);
        const old = unused.findIndex(([, u]) => u.kind === op.part);
        if (sheet) st.patches.set(key, this.toPatch(sheet, op.part, old < 0 ? undefined : unused.splice(old, 1)[0], st));
        const pad = effectPad(run.boil), b = sheet?.box;
        const bounds = b ? clampBox(b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad, p.width, p.height) : null;
        const made: LayerRun = { run, key, hash, bounds };
        if (run.look && bounds) {
          const it = op.members[0];
          made.area = strokeArea(it, run.look, bounds);
          if (run.look.kind === 'zoom') made.anchor = zoomAnchor(it);
          if (run.look.kind === 'lift') made.back = cutFrom(it);
        }
        next.push(made);
        continue;
      }
      const way = this.paintRun(st, run, key, assets, (k) => wanted.has(k)), was = way?.from ? prevRuns.get(way.from) : undefined;
      liveKeys.add(key);
      let bounds = prev?.bounds ?? null, redone: LayerRun['redone'];
      if (!prev) {
        if (way && was) {
          const d = way.box === undefined ? opsBounds(way.ops, p.width, p.height) : way.box, pad = effectPad(run.boil);
          redone = { from: was.key, box: d ? clampBox(d[0] - pad, d[1] - pad, d[2] + pad, d[3] + pad, p.width, p.height) : null };
        }
        bounds = redone && way?.box === undefined ? unionBox(was!.bounds, redone.box) : runBounds(run, p.width, p.height);
      }
      next.push({ run, key, hash, bounds, redone });
    }

    if (plan.count === 0) this.dropBake(st);
    else if (!st.bake || plan.from < plan.count) this.bake(st, next.slice(0, plan.count), plan.from, frames, assets);
    const rebaked = plan.count !== bakedBefore || (plan.count > 0 && plan.from < plan.count);
    if (firstLook >= 0) this.cutDown(st, next.slice(plan.count), liveKeys);

    st.runs = next;
    st.items = items;
    st.frames = frames;
    st.missing = keyed.some((r) => r.run.ops.some((o) => o.kind === 'fill' && !assets.get(o.mask)));
    for (const [k, rt] of st.textures) if (!liveKeys.has(k)) { this.freeTexture(rt.tex); st.textures.delete(k); }
    for (const [k, pt] of st.patches) if (!wanted.has(k)) { gl.deleteTexture(pt.tex); st.patches.delete(k); }
    return fresh || rebaked ? 'all' : changedBox(before, next, from);
  }

  private maxTexture = 0;

  /** Puts a sheet on the GPU, in the texture of one no longer wanted when there is one (a live modifier makes a new sheet on every move). */
  private toPatch(sheet: Sheet, kind: 'mask' | 'rim', old: [string, Patch] | undefined, st: LayerState): Patch {
    const gl = this.gl;
    if (old) st.patches.delete(old[0]);
    const tex = old?.[1].tex ?? createImageTexture(gl);
    (kind === 'mask' ? uploadMask : uploadImage)(gl, tex, sheet.canvas);
    return { tex, box: sheet.box, kind };
  }

  /**
   * In a layer with modifiers nothing from the first one up can bake (they read the picture under them), so its older
   * runs are cut down to the part of the canvas they paint. Drawing on one again paints all of it again.
   */
  private cutDown(st: LayerState, live: LayerRun[], liveKeys: Set<string>): void {
    const gl = this.gl;
    let fbo: WebGLFramebuffer | null = null;
    for (const r of live.filter((x) => x.run.ops[0].kind !== 'look').slice(0, -KEEP_WHOLE)) {
      const hit = st.textures.get(r.key);
      if (!hit || !r.bounds) continue;
      const [x0, y0, x1, y1] = r.bounds;
      fbo ??= gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hit.tex, 0);
      const tex = createCanvasTexture(gl, x1 - x0, y1 - y0);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x0, y0, x1 - x0, y1 - y0);
      st.patches.set(r.key, { tex, box: r.bounds, kind: 'crop' });
      liveKeys.delete(r.key);
    }
    if (fbo) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo); }
  }

  /**
   * Draws runs[from..] into the layer's bake with their boil effect, once per boil frame; from = 0 starts it afresh.
   * Baked runs are the bottom-most runs, so drawing them first keeps the drawing order. A run that still has a live
   * texture (it was a live run until now) is drawn from it; others are painted one at a time into a spare one.
   */
  private bake(st: LayerState, runs: LayerRun[], from: number, frames: number, assets: AssetCache): void {
    const gl = this.gl;
    const p = this.project!;
    if (from === 0 || !st.bake || st.bake.frames !== frames) {
      this.dropBake(st);
      const targets: Target[] = [];
      for (let f = 0; f < frames; f++) targets.push(createTarget(gl, p.width, p.height));
      st.bake = { keys: [], frames, targets, bounds: null };
      from = 0;
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      for (const t of targets) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    const bk = st.bake;
    let spare: WebGLTexture | null = null;
    for (let i = from; i < runs.length; i++) {
      const r = runs[i];
      bk.keys.push(r.key);
      if (!r.bounds) continue;
      this.progs.get(boilProgram(r.run.boil)); // a bake is made once: it waits for what it is drawn with
      const cropped = st.patches.get(r.key);
      let tex = cropped?.tex ?? st.textures.get(r.key)?.tex;
      if (!tex) {
        tex = spare ??= this.allocTexture();
        this.ink.paint(tex, p.width, p.height, r.run.ops, assets, true);
      }
      gl.bindVertexArray(this.vao);
      gl.viewport(0, 0, p.width, p.height);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      const c = cropped?.box, inv = c ? intoBox(c, 0, 0) : IDENT3, sw = c ? c[2] - c[0] : p.width, sh = c ? c[3] - c[1] : p.height;
      for (let f = 0; f < frames; f++) {
        if (r.run.lay && layAt(f, r.run.lay.n, frames) !== r.run.lay.i) continue; // another laying's turn
        gl.bindFramebuffer(gl.FRAMEBUFFER, bk.targets[f].fbo);
        this.scissor(r.bounds);
        this.boilPass(tex, r.run.boil, f, frames, r.hash, 1, inv, sw, sh, 0, r.run.blend);
      }
      bk.bounds = unionBox(bk.bounds, r.bounds);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (spare) this.freeTexture(spare);
  }

  private allocTexture(): WebGLTexture {
    const p = this.project!;
    return this.spareTextures.pop() ?? createCanvasTexture(this.gl, p.width, p.height);
  }

  private freeTexture(tex: WebGLTexture): void {
    if (this.spareTextures.length < SPARE_TEXTURES) this.spareTextures.push(tex);
    else this.gl.deleteTexture(tex);
  }

  /** Draws boil frame fi into its slot; `only`: just that part of it (the rest is up to date). */
  private compose(fi: number, slot: Slot, only: Box | null): void {
    const p = this.project!;
    const gl = this.gl;
    const frames = Math.max(1, Math.floor(p.timing.frames));
    const all: Box = [0, 0, p.width, p.height];
    const plan = this.planLooks(fi, frames);
    let comp = slot.target, clip = only;
    if (plan && only) {
      // Looks read around the part that changed, so more than that is drawn; it goes on a sheet of its own, since only
      // the changed part comes out right to its edges.
      const need = meet(needBox(only, plan.areas), all) ?? only;
      if (sizeOf(need) > sizeOf(all) * 0.7) clip = null;
      else if (sizeOf(need) > sizeOf(only)) { clip = need; comp = this.target('work'); }
    }

    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, comp.fbo);
    gl.viewport(0, 0, comp.w, comp.h);
    this.clip = clip;
    if (clip) this.scissor(clip); else gl.disable(gl.SCISSOR_TEST);
    const bg = cssColorPremultiplied(p.background);
    gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);

    p.layers.forEach((layer, i) => { // bottom to top
      const keep = plan?.behind.get(i);
      if (keep !== undefined) this.copyTo(comp, this.target(`behind${keep}`), clip ?? all);
      if (!layer.visible || layer.opacity <= 0) return;
      this.drawLayer(layer, i, fi, frames, comp, plan);
    });
    gl.disable(gl.SCISSOR_TEST);
    if (comp !== slot.target && only) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, comp.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, slot.target.fbo);
      gl.blitFramebuffer(...only, ...only, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.clip = null;
    slot.frame = fi;
    slot.stale = null;
    slot.mips = false;
  }

  /** A canvas-sized target to work on, made on first use; with `mips` its texture reads blurred versions of itself. */
  private target(name: string, mips = false): Target {
    let t = this.work.get(name);
    if (!t) {
      const p = this.project!, gl = this.gl;
      const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      t = createTarget(gl, p.width, p.height, mips);
      if (mips) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
      this.work.set(name, t);
    }
    return t;
  }

  private dropTarget(name: string): void {
    const t = this.work.get(name);
    if (t) { deleteTarget(this.gl, t); this.work.delete(name); }
  }

  /** Copies box b of one target into another; `from` is the bound framebuffer afterwards. */
  private copyTo(from: Target, to: Target, b: Box): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, from.fbo);
    gl.bindTexture(gl.TEXTURE_2D, to.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, b[0], b[1], b[0], b[1], b[2] - b[0], b[3] - b[1]);
  }

  /** Draws a canvas-sized texture into the bound target, in the scissored part: as it is, or as a shape in `ink`. */
  private copyPass(tex: WebGLTexture, opacity: number, ink: readonly number[] = NO_INK): void {
    const gl = this.gl, lp = this.progs.must('layer');
    gl.useProgram(lp.prog);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(lp.u.uTex, 0);
    gl.uniform1f(lp.u.uOpacity, opacity);
    gl.uniform4f(lp.u.uInk, ink[0], ink[1], ink[2], ink[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The looks in boil step `step`, or null when nothing changes the picture under it. */
  private planLooks(step: number, frames: number): LookPlan | null {
    const p = this.project!;
    const plan: LookPlan = { areas: [], fx: new Map(), behind: new Map(), shows: new Map() };
    p.layers.forEach((layer, i) => {
      if (!layer.visible || layer.opacity <= 0) return;
      const st = layer.kind === 'drawing' ? this.layers.get(Compositor.stateKey(layer)) : undefined;
      if (st && layer.kind === 'drawing') {
        const [dx, dy] = layer.shift ?? [0, 0];
        for (const r of st.runs) {
          if (!r.area) continue;
          const area = movedArea(r.area, dx, dy);
          plan.areas.push(area);
          if (r.run.look!.kind !== 'reveal') continue;
          const at = cutsTo(p.layers, i, area.box, p.width, p.height);
          if (!plan.behind.has(at)) plan.behind.set(at, plan.behind.size);
          plan.shows.set(r, plan.behind.get(at)!);
        }
      }
      if (!hasFx(layer)) return;
      const beat = { cel: this.cel, count: p.anim?.count ?? 1, step: layer.kind === 'drawing' ? layerBoilFrame(step, layer.boilSpeed, frames) : step % frames, steps: frames };
      const list = layerLooksAt(layer, beat);
      if (list.length) { plan.fx.set(i, list); plan.areas.push(...fxAreas(layer, p.width, p.height)); }
    });
    return plan.areas.length ? plan : null;
  }

  /** While part of a composite is redrawn: the part. */
  private clip: Box | null = null;
  private scissor(b: Box): void {
    this.gl.enable(this.gl.SCISSOR_TEST);
    // Render targets store canvas row y at texel row y, so canvas y is the window y here.
    this.gl.scissor(b[0], b[1], b[2] - b[0], b[3] - b[1]);
  }

  private drawLayer(layer: Layer, i: number, step: number, frames: number, comp: Target, plan: LookPlan | null): void {
    const gl = this.gl;
    const fi = layer.kind === 'drawing' ? layerBoilFrame(step, layer.boilSpeed, frames) : step % frames;
    const fx = plan?.fx.get(i);
    if (fx) { this.drawWithFx(layer, fi, frames, comp, plan!, fx); return; }
    if (isPicture(layer)) { this.drawPicture(layer, fi, frames, layer.opacity); return; }
    const v = this.shownRuns(layer, fi, frames);
    if (!v) return;
    if (v.runs.some((r) => r.run.look)) {
      // Modifiers change the picture they are drawn into, so the layer goes straight in; when it is see-through, the
      // picture from before it is then faded back over it.
      const faded = layer.opacity < 1;
      if (faded) this.copyTo(comp, this.target('before'), v.union);
      this.drawRuns(v, fi, frames, 1, comp, comp, plan);
      if (faded) {
        this.scissor(v.union);
        gl.blendColor(0, 0, 0, 1 - layer.opacity);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        this.copyPass(this.target('before').tex, 1);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      return;
    }
    // "Over" is associative, so an opaque layer (or a single pass) can go straight into the composite.
    if (layer.opacity >= 1 || v.runs.length + (v.baked ? 1 : 0) === 1) { this.drawRuns(v, fi, frames, layer.opacity, comp, comp, plan); return; }
    this.layerTarget ??= createTarget(gl, comp.w, comp.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.layerTarget.fbo);
    this.scissor(v.union);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawRuns(v, fi, frames, 1, this.layerTarget, comp, plan);
    gl.bindFramebuffer(gl.FRAMEBUFFER, comp.fbo);
    this.scissor(v.union);
    this.copyPass(this.layerTarget.tex, layer.opacity);
  }

  /** Draws a picture or a video's frame into the bound target; returns where. */
  private drawPicture(layer: PictureLayer, fi: number, frames: number, opacity: number): Box | null {
    const p = this.project!;
    const tex = this.images.get(layer.asset) ?? (layer.kind === 'video' ? this.images.get(this.shownFrame.get(layer.id) ?? '') : undefined);
    const full = imageBounds(layer, p.width, p.height), b = full && meet(full, this.clip);
    if (!tex || !b) return null;
    this.scissor(b);
    this.boilPass(tex, layer.boil, fi, frames, runHash(layer.id), opacity, mat3Of(invert(layer.transform)), layer.w, layer.h, layer.posterize);
    return b;
  }

  /** What of a drawing layer shows in boil step fi (inside the part being drawn), or null when nothing does. */
  private shownRuns(layer: Layer, fi: number, frames: number): Shown | null {
    const p = this.project!;
    const st = this.layers.get(Compositor.stateKey(layer));
    if (!st) return null;
    // A sticker piece on a path is drawn moved (its textures stay as drawn, so a new step costs no redraw).
    const [dx, dy] = layer.kind === 'drawing' && layer.shift ? layer.shift : [0, 0];
    const moved = dx !== 0 || dy !== 0;
    const at = (b: Box | null): Box | null => {
      const m = !b || !moved ? b : clampBox(b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy, p.width, p.height);
      return m && meet(m, this.clip);
    };
    const baked = st.bake && at(st.bake.bounds) ? st.bake : null;
    const whole = new Map<string, WebGLTexture>();
    for (const [k, rt] of st.textures) whole.set(k, rt.tex);
    const runs = st.runs.slice(st.bake ? st.bake.keys.length : 0).filter((r) => at(r.bounds) && (whole.has(r.key) || st.patches.has(r.key))
      && (!r.run.lay || layAt(fi, r.run.lay.n, frames) === r.run.lay.i));
    const union = runs.reduce<Box | null>((u, r) => unionBox(u, at(r.bounds)), baked ? at(baked.bounds) : null);
    return union && { runs, baked, whole, patches: st.patches, dx, dy, at, union };
  }

  /** Draws a layer's runs, bottom first, into `into` (bound). `comp`: the picture under the layer (often `into` itself). */
  private drawRuns(v: Shown, fi: number, frames: number, opacity: number, into: Target, comp: Target, plan: LookPlan | null): void {
    const p = this.project!, { dx, dy } = v;
    const inv = dx || dy ? new Float32Array([1, 0, 0, 0, 1, 0, -dx, -dy, 1]) : IDENT3;
    if (v.baked) {
      // The baked runs, already boiled for this frame: a straight copy, under the live runs.
      this.scissor(v.at(v.baked.bounds)!);
      const tex = v.baked.targets[fi % v.baked.targets.length].tex;
      if (inv !== IDENT3) this.boilPass(tex, NO_BOIL, fi, frames, 0, opacity, inv, p.width, p.height, 0);
      else this.copyPass(tex, opacity);
    }
    for (const r of v.runs) {
      const b = v.at(r.bounds)!, pt = v.patches.get(r.key);
      if (r.run.look) { this.lookPass(r, pt!, b, v, fi, frames, into, comp, plan!); continue; }
      this.scissor(b);
      if (!pt) { this.boilPass(v.whole.get(r.key)!, r.run.boil, fi, frames, r.hash, opacity, inv, p.width, p.height, 0, r.run.blend); continue; }
      const op = r.run.ops[0], own = op.kind === 'look' ? op.members[0].opacity : 1; // a rim is as see-through as what it frames
      this.boilPass(pt.tex, r.run.boil, fi, frames, r.hash, opacity * own, intoBox(pt.box, dx, dy), pt.box[2] - pt.box[0], pt.box[3] - pt.box[1], 0, r.run.blend);
    }
  }

  /** Puts a modifier's look into `into`, over what is there: `comp` and, when that is another target, the layer so far. */
  private lookPass(r: LayerRun, mask: Patch, b: Box, v: Shown, fi: number, frames: number, into: Target, comp: Target, plan: LookPlan): void {
    const gl = this.gl, p = this.project!, look = r.run.look!, { dx, dy } = v;
    if (this.waits(look)) return;
    let under: Target;
    if (look.kind === 'reveal') under = this.target(`behind${plan.shows.get(r) ?? 0}`);
    else {
      under = this.target('under', true);
      const area = movedArea(r.area!, dx, dy), n = area.reach;
      const read = meet(area.from ?? [Math.floor(b[0] - n), Math.floor(b[1] - n), Math.ceil(b[2] + n), Math.ceil(b[3] + n)], [0, 0, p.width, p.height]);
      if (read) {
        this.copyTo(comp, under, read);
        if (into !== comp) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, under.fbo);
          this.scissor(read);
          this.copyPass(into.tex, 1);
        }
      }
      this.mips(under, look.kind);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo);
    this.scissor(b);
    const back = r.back && (dx || dy ? mul([1, 0, 0, 1, dx, dy], mul(r.back, [1, 0, 0, 1, -dx, -dy])) : r.back);
    this.painter.draw({
      look, lay: lookBeat(look.change, { cel: this.cel, count: p.anim?.count ?? 1, step: fi, steps: frames }) + Math.floor(r.hash * 100),
      w: p.width, h: p.height, k: Math.max(p.width, p.height) / 1920, under: under.tex,
      mask: { tex: mask.tex, box: mask.box, boil: r.run.boil, seed: fi * BOIL.seedStep + r.hash, move: [dx, dy] },
      opacity: r.run.opacity ?? 1, anchor: r.anchor && [r.anchor[0] + dx, r.anchor[1] + dy], back,
    });
  }

  /** Makes a target's blurred versions, for the looks that read them. */
  private mips(t: Target, kind: LookKind): void {
    this.gl.bindTexture(this.gl.TEXTURE_2D, t.tex);
    if (needsMips(kind)) this.gl.generateMipmap(this.gl.TEXTURE_2D);
  }

  /** Draws a layer with looks on all of it: worked out on its own, one look after the other, then laid into the picture. */
  private drawWithFx(layer: Layer, fi: number, frames: number, comp: Target, plan: LookPlan, fx: PlacedLook[]): void {
    const gl = this.gl, p = this.project!;
    const all: Box = [0, 0, p.width, p.height];
    let cur = this.target('fx0', true), next = this.target('fx1', true);
    const blank = (t: Target) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    blank(cur);
    let painted: Box | null;
    if (isPicture(layer)) painted = this.drawPicture(layer, fi, frames, 1);
    else {
      const v = this.shownRuns(layer, fi, frames);
      if (v) this.drawRuns(v, fi, frames, 1, cur, comp, plan);
      painted = v?.union ?? null;
    }
    // What the looks can paint: some reach past the layer's own edges.
    const areas = fxAreas(layer, p.width, p.height);
    const far = areas.some((a) => a.from) ? Infinity : areas.reduce((n, a) => n + a.reach, 0);
    const grown = painted && (far === Infinity ? all : clampBox(painted[0] - far, painted[1] - far, painted[2] + far, painted[3] + far, p.width, p.height));
    const region = grown && meet(grown, this.clip);
    if (region) {
      const area = isPicture(layer) ? imageBounds(layer, p.width, p.height) ?? all : all;
      for (const f of fx) {
        if (this.waits(f.look)) continue;
        this.mips(cur, f.look.kind);
        blank(next);
        this.scissor(region);
        gl.disable(gl.BLEND);
        this.painter.draw({ look: f.look, lay: f.seed, w: p.width, h: p.height, k: Math.max(p.width, p.height) / 1920, under: cur.tex, mix: f.mix, area });
        gl.enable(gl.BLEND);
        [cur, next] = [next, cur];
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, comp.fbo);
    if (!region) return;
    this.scissor(region);
    this.copyPass(cur.tex, layer.opacity);
  }

  private boilPass(tex: WebGLTexture, boil: BoilSetting, fi: number, frames: number, hash: number, opacity: number,
    inv: Float32Array, srcW: number, srcH: number, posterize: number, blend?: InsideBlend): void {
    const gl = this.gl;
    if (blend && blend !== 'normal') {
      // A torn two-tone middle over what is under it (premultiplied color; alpha always composites as "over").
      // Overlay can't read the color under it here: it is drawn as half multiply, then half screen.
      const passes: Array<[InsideBlend, number]> = blend === 'overlay' ? [['multiply', 0.5], ['screen', 0.5]] : [[blend, 1]];
      for (const [b, k] of passes) {
        if (b === 'multiply') {
          // premultiplied multiply = Cs*Cd + Cs*(1-Ad) + Cd*(1-As): over a see-through spot it is the color itself
          gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
          this.boilPass(tex, boil, fi, frames, hash, opacity * k, inv, srcW, srcH, posterize);
          gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        } else if (b === 'screen') gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        else gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.boilPass(tex, boil, fi, frames, hash, opacity * k, inv, srcW, srcH, posterize);
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      return;
    }
    // Still runs skip the effect: the 'none' program is a straight (transformed, posterized) copy.
    const prog = this.boilWith(boil);
    gl.useProgram(prog.prog);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const u = prog.u;
    gl.uniform1i(u.uTex, 0);
    gl.uniformMatrix3fv(u.uInv, false, inv);
    gl.uniform2f(u.uSrcSize, srcW, srcH);
    gl.uniform1f(u.uPost, posterize > 1 ? posterize : 0);
    for (const [name, v] of Object.entries(boilNumbers(boil, fi, frames, hash))) {
      const at = u[name];
      if (!at) continue; // (this program has no use for it)
      if (v.length === 1) gl.uniform1fv(at, v); else if (v.length === 2) gl.uniform2fv(at, v); else if (v.length === 3) gl.uniform3fv(at, v); else gl.uniform4fv(at, v);
    }
    gl.uniform1f(u.uOpacity, opacity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
