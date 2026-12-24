import { expandStickers, stickerKeyAt } from '../model/sticker';
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeAudio, canEncodeVideo } from 'mediabunny';
import { decodeSound, soundChunk } from '../media/sound';
import { exportPass, SOUND_RATE } from '../model/sound';
import { evenSize } from '../model/presets';
import { animHold, animOf, atFrame, exportLoopFrames, frameCount } from '../model/anim';
import { looksShow } from '../model/looks';
import { atMoment, playMoment, smoothRate, videoAssetsAt } from '../model/video';
import { boilFrameAt, roundExportLength, slowestBoil } from '../model/timing';
import { VIDEO_FPS, type Project } from '../model/types';
import type { AssetCache } from '../render/brushes';
import { Compositor } from '../render/compositor';

export { saveOrShare } from '../ui/share';

/** Estimated file size cap for an export (the file is built in memory). */
export const MAX_FILE_BYTES = 300e6;
/** Bitrate floor for very long exports, bits/s. */
export const MIN_BITRATE = 1e6;
/** Rendered boil frames are all kept during an export while they fit in this many bytes; beyond it only 2 are. */
export const FRAME_CACHE_BYTES = 128 * 1024 * 1024;

/** How many rendered boil frames an export keeps: all of them while they fit FRAME_CACHE_BYTES, else 2. Pure. */
export function frameCacheSize(frames: number, width: number, height: number): number {
  return frames * width * height * 4 <= FRAME_CACHE_BYTES ? frames : Math.min(frames, 2);
}

/** The GPU dropped the export's GL context (Android does this under memory pressure): the frames would be blank. */
export class ContextLostError extends Error {
  constructor() { super('The graphics context was lost'); this.name = 'ContextLostError'; }
}

/** Who the MP4 is for: 'instagram' is sized and packed so Instagram's own recompression starts from a clean file. */
export type ExportTarget = 'normal' | 'instagram';
/** Instagram takes up to 25 Mbps; aim under it, since encoders overshoot. */
export const INSTAGRAM_BITRATE = 20e6;
/** The shortest video Instagram accepts. */
export const INSTAGRAM_MIN_S = 3;

/** The canvas at Instagram's own size: short side 1080, long side at most 1920, same shape. Pure. */
export function instagramSize(w: number, h: number): [number, number] {
  const k = Math.min(1080 / Math.min(w, h), 1920 / Math.max(w, h));
  return evenSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
}

/** `frames` at `fps`: 24, or a full-speed video's own rate up to 30. */
export interface ExportPlan { fps: number; loops: number; frames: number; seconds: number; width: number; height: number; bitrate: number }

/** What an export of `seconds` will be: whole loops, even-sized frames, a bitrate for the size. Pure. */
export function planExport(p: Project, seconds: number, to: ExportTarget = 'normal'): ExportPlan {
  const insta = to === 'instagram', loop = exportLoopFrames(p);
  const least = insta ? Math.ceil((INSTAGRAM_MIN_S * VIDEO_FPS) / loop) * loop : 0; // whole loops, long enough to post
  const v = Math.max(least, roundExportLength(seconds, loop).frames), s = v / VIDEO_FPS;
  const fps = Math.max(VIDEO_FPS, Math.min(30, Math.round(smoothRate(p)))), frames = Math.round(s * fps);
  const [width, height] = insta ? instagramSize(p.width, p.height) : evenSize(p.width, p.height);
  const fine = looksShow(p) ? 2 : 1; // halftone dots and copier grain turn to mush at the usual bitrate
  const quality = insta ? INSTAGRAM_BITRATE : Math.min(fine > 1 ? 18e6 : 12e6, Math.max(2e6, width * height * fps * 0.12 * fine));
  // The whole file sits in memory (BufferTarget, then the Blob): long videos get softer instead of crashing the tab.
  const bitrate = Math.round(Math.max(MIN_BITRATE, Math.min(quality, (MAX_FILE_BYTES * 8) / s))); // encoders want whole bits/s
  return { fps, loops: v / loop, frames, seconds: s, width, height, bitrate };
}

/** Whether this browser can encode an H.264 MP4 of the plan's size. */
export async function canExportMp4(plan: ExportPlan): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    return await canEncodeVideo('avc', { width: plan.width, height: plan.height, quality: new Quality({ bitrate: plan.bitrate }), frameRate: plan.fps });
  } catch (e) {
    console.warn('avc encoder check failed', e);
    return false;
  }
}

/**
 * Hardware H.264 encoders (seen with Chrome on Windows) write a green last column when the width isn't a multiple of 8.
 * For such widths prefer the software encoder when this browser has one; otherwise take what there is.
 */
async function pickAcceleration(plan: ExportPlan): Promise<'prefer-software' | 'no-preference'> {
  if (plan.width % 8 === 0) return 'no-preference';
  try {
    const ok = await canEncodeVideo('avc', { width: plan.width, height: plan.height, quality: new Quality({ bitrate: plan.bitrate }), frameRate: plan.fps, hardwareAcceleration: 'prefer-software' });
    return ok ? 'prefer-software' : 'no-preference';
  } catch {
    return 'no-preference';
  }
}

const SOUND_BITRATE = 192e3;
/** How this device can pack sound into an MP4: AAC plays everywhere; Opus where there is no AAC encoder. Null: it can't. */
export async function soundCodec(): Promise<'aac' | 'opus' | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  for (const c of ['aac', 'opus'] as const) {
    try { if (await canEncodeAudio(c, { numberOfChannels: 2, sampleRate: SOUND_RATE, quality: new Quality({ bitrate: SOUND_BITRATE }) })) return c; } catch { /* the next one */ }
  }
  return null;
}

const abortError = () => new DOMException('Export cancelled', 'AbortError');
const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

/** A dedicated full-size compositor (its own GL context) for the project. Dispose it when done. */
export function exportCompositor(p: Project, assets: AssetCache): { gl: OffscreenCanvas; comp: Compositor } {
  const gl = new OffscreenCanvas(p.width, p.height); // view null renders 1:1 only at this exact buffer size
  const comp = new Compositor(gl);
  try { comp.setProject(expandStickers(atFrame(p, 0), 0), assets); } catch (e) { comp.dispose(); throw e; } // e.g. over the GPU texture limit
  if (comp.isLost()) { comp.dispose(); throw new ContextLostError(); }
  return { gl, comp };
}

/**
 * Encode `seconds` (rounded to whole loops) of the project as a looping H.264 MP4.
 * Each distinct boil frame is rendered once and reused while the cache holds it (see frameCacheSize; it is re-rendered
 * otherwise, identically), so frame N and frame 0 of the next loop match exactly.
 * Rejects with an AbortError when `signal` aborts.
 */
export async function exportMp4(p: Project, assets: AssetCache, seconds: number,
  onProgress: (f: number) => void, signal: AbortSignal, to: ExportTarget = 'normal', withSound = true): Promise<Blob> {
  if (signal.aborted) throw abortError();
  const plan = planExport(p, seconds, to);
  const frames = Math.max(1, Math.floor(p.timing.frames)) * slowestBoil(p.layers);
  const slow = slowestBoil(p.layers);
  const whole = { ...p, anim: { ...animOf(p), range: undefined } }; // the part being looped is only for playback
  const cels = frameCount(p), smooth = smoothRate(p) > 0;
  const keep = frameCacheSize(frames * (smooth ? plan.frames : cels), p.width, p.height);
  const bitmaps = new Map<string, ImageBitmap>(); // animation frame × boil frame × sticker frames -> render, least recently used first
  let shown = ''; // the animation frame (and sticker frames) the export compositor holds
  let comp: Compositor | null = null;
  let output: Output | null = null;
  let started = false;
  try {
    await assets.ensure?.(videoAssetsAt(p, 0));
    const ex = exportCompositor(p, assets);
    comp = ex.comp;
    const frameCanvas = new OffscreenCanvas(plan.width, plan.height);
    const ctx = frameCanvas.getContext('2d', { alpha: false })!;
    ctx.imageSmoothingQuality = 'high';

    const hardwareAcceleration = await pickAcceleration(plan);
    if (signal.aborted) throw abortError();
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const source = new CanvasSource(frameCanvas, { codec: 'avc', quality: new Quality({ bitrate: plan.bitrate }), hardwareAcceleration });
    output.addVideoTrack(source, { frameRate: plan.fps });
    // The sound goes in alongside the pictures, a second at a time.
    const track = withSound ? p.sound : undefined, file = track && track.volume > 0 ? assets.blob?.(track.asset) : undefined, codec = file ? await soundCodec() : null;
    const pcm = file && codec ? await decodeSound(file) : null;
    const audio = pcm && codec ? new AudioBufferSource({ codec, quality: new Quality({ bitrate: SOUND_BITRATE }) }) : null;
    if (audio) output.addAudioTrack(audio);
    const pass = exportPass(p), samples = Math.round(plan.seconds * SOUND_RATE);
    let sent = 0;
    const soundUpTo = async (s: number) => {
      while (audio && pcm && sent < samples && sent < s * SOUND_RATE) {
        const n = Math.min(SOUND_RATE, samples - sent);
        await audio.add(soundChunk(pcm, track!, sent, n, pass));
        sent += n;
      }
    };
    await output.start();
    started = true;

    let lastYield = performance.now();
    for (let f = 0; f < plan.frames; f++) {
      if (signal.aborted) throw abortError();
      const v = (f * VIDEO_FPS) / plan.fps;
      const bf = boilFrameAt(Math.floor(v + 1e-6), p.timing, slow);
      const { cel, u } = cels > 1 ? playMoment(whole, v) : { cel: 0, u: 0 };
      const t = f / plan.fps, sk = stickerKeyAt(p, t);
      const footage = videoAssetsAt(p, cel, u), held = `${cel}|${sk}|${smooth ? footage.join() : ''}`;
      const key = `${bf}|${held}`;
      let bmp = bitmaps.get(key);
      if (bmp) { bitmaps.delete(key); bitmaps.set(key, bmp); }
      else {
        if (held !== shown) { await assets.ensure?.(footage); comp.setProject(expandStickers(atMoment(atFrame(p, cel), cel, u), t), assets); shown = held; }
        comp.render(bf, null, { cel, sheet: true });
        if (comp.isLost()) throw new ContextLostError();
        bmp = ex.gl.transferToImageBitmap();
        bitmaps.set(key, bmp);
        while (bitmaps.size > keep) {
          const [old, b] = bitmaps.entries().next().value!;
          b.close();
          bitmaps.delete(old);
        }
      }
      ctx.fillStyle = p.background;
      ctx.fillRect(0, 0, plan.width, plan.height); // the odd-size padding row/column gets the background
      if (to === 'instagram') ctx.drawImage(bmp, 0, 0, plan.width, plan.height);
      else ctx.drawImage(bmp, 0, 0);
      await soundUpTo(f / plan.fps + 0.001);
      await source.add(f / plan.fps, 1 / plan.fps);
      onProgress((f + 1) / plan.frames);
      if (performance.now() - lastYield > 30) { await nextTask(); lastYield = performance.now(); } // let the progress bar paint
    }
    if (signal.aborted) throw abortError();
    await output.finalize();
    const target = output.target as BufferTarget;
    const blob = new Blob([target.buffer!], { type: 'video/mp4' });
    target.buffer = null; // drop the encoder-side copy now so only the Blob stays alive
    output = null;
    return blob;
  } catch (e) {
    if (output && started && output.state !== 'finalized' && output.state !== 'canceled') {
      try { await output.cancel(); } catch { /* already failing */ }
    }
    throw signal.aborted ? abortError() : e;
  } finally {
    for (const b of bitmaps.values()) b.close();
    comp?.dispose();
  }
}

/** One boil frame (of animation frame `cel`) of the project at full size as a PNG. */
export async function exportPng(p: Project, assets: AssetCache, boilFrame = 0, cel = 0): Promise<Blob> {
  await assets.ensure?.(videoAssetsAt(p, cel));
  const { gl, comp } = exportCompositor(p, assets);
  try {
    if (cel) comp.setProject(expandStickers(atFrame(p, cel), (cel * animHold(animOf(p))) / VIDEO_FPS), assets);
    comp.render(boilFrame, null, { cel, sheet: true });
    if (comp.isLost()) throw new ContextLostError();
    const bmp = gl.transferToImageBitmap();
    const out = new OffscreenCanvas(p.width, p.height);
    const ctx = out.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    return await out.convertToBlob({ type: 'image/png' });
  } finally {
    comp.dispose();
  }
}
