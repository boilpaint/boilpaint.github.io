import { fitFrames, playRange, rangeAnim } from './cels';
import { animHold, animOf, animSteps, atFrame, pictureAt, fitVideoFrames, frameCount, holding, isAnimated, isVideo } from './anim';
import { fitImageSize, placeSize, type PlaceMode } from './presets';
import { newId } from './project';
import { MAX_VIDEOS, type AnimFps, type DrawingLayer, type Layer, type Project, type SmoothVideo, type VideoLayer } from './types';

/** A new video layer for a clip of iw x ih whose frames are already stored as assets, fitted and centered. */
export function videoLayerFor(p: Project, iw: number, ih: number, frames: string[], mode: PlaceMode = 'original'): Omit<VideoLayer, 'id' | 'kind'> {
  const [w, h] = mode === 'original' ? fitImageSize(iw, ih, p.width, p.height) : (({ w, h }) => [w, h])(placeSize(iw, ih, p.width, p.height, mode));
  return {
    name: 'Video', visible: true, opacity: 1, asset: frames[0], frames, w, h,
    transform: [1, 0, 0, 1, (p.width - w) / 2, (p.height - h) / 2], boil: { type: 'none', strength: 0 }, posterize: 0,
  };
}

/** The drawing's videos, bottom first. */
export const videosIn = (p: Project): VideoLayer[] => p.layers.filter(isVideo);

/** Where a new video goes: right under or over the ones there, or in place of one of them (by layer id). */
export type VideoPlace = { at: 'under' | 'over' } | { replace: string };

/** Whether a video import fits: under `max` layers (it adds a drawing layer when there is none) and MAX_VIDEOS videos. */
export function videoImportFits(p: Project, max: number, place: VideoPlace = { at: 'under' }): boolean {
  const swap = 'replace' in place;
  if (!swap && videosIn(p).length >= MAX_VIDEOS) return false;
  const need = (swap ? 0 : 1) + (p.layers.some((l) => l.kind === 'drawing') ? 0 : 1);
  return p.layers.length + need <= max;
}

/** Where a new video can go, the usual place first: under or over the one there, or in place of one (the only choice once there are two). Pure. */
export function videoPlaces(p: Project, max: number): VideoPlace[] {
  const there = [...videosIn(p)].reverse(); // the top one first, as in the Layers panel
  const all: VideoPlace[] = there.length ? [{ at: 'under' }, { at: 'over' }, ...there.map((v) => ({ replace: v.id }))] : [{ at: 'under' }];
  return all.filter((x) => videoImportFits(p, max, x));
}

/** A clip made to last at least `count` frames: played over and over, or holding its last picture. Never cut. Pure. */
export function fitClip<L extends Pick<VideoLayer, 'frames'>>(l: L, count: number, loop: boolean): L {
  const n = l.frames.length;
  if (n >= count) return l;
  return { ...l, frames: loop ? Array.from({ length: count }, (_, i) => l.frames[i % n]) : fitVideoFrames(l.frames, count) };
}

/**
 * Adds a video at the bottom of the stack (or, when there is one already, where `place` says), with a drawing layer
 * above it to draw on. The animation takes the clip's fps and at least its length; a shorter clip holds its last frame.
 */
export function addVideoLayer(p: Project, layer: Omit<VideoLayer, 'id' | 'kind'>, fps: AnimFps, place: VideoPlace = { at: 'under' }): Project {
  const count = Math.max(frameCount(p), layer.frames.length);
  const frames = fitVideoFrames(layer.frames, count);
  const there = videosIn(p), old = 'replace' in place ? there.find((v) => v.id === place.replace) : undefined;
  const name = old?.name ?? (there.some((v) => v.name === layer.name) ? `${layer.name} ${there.length + 1}` : layer.name);
  const video: VideoLayer = { ...layer, name, id: newId(), kind: 'video', frames, asset: frames[0], ...(old?.fx ? { fx: old.fx } : {}) };
  let layers = p.layers.map((l): Layer => {
    if (isVideo(l)) return l.frames.length < count ? { ...l, frames: fitVideoFrames(l.frames, count) } : l;
    if (!isAnimated(l) || l.frames.length >= count) return l;
    if (l.held) return fitFrames(l, count); // its last drawing holds on
    const f = l.frames.slice();
    while (f.length < count) f.push([]);
    return { ...l, frames: f };
  });
  let target = layers.find((l): l is DrawingLayer => l.kind === 'drawing');
  if (!target) {
    target = { kind: 'drawing', id: newId(), name: `Layer ${layers.length + 1}`, visible: true, opacity: 1, items: [] };
    layers = [target, ...layers];
  }
  const active = layers.find((l): l is DrawingLayer => l.id === p.activeLayerId && l.kind === 'drawing') ?? target;
  // Tracing footage is frame-by-frame: the layer drawn on becomes animated. Like setAnimated, a drawing already on it
  // holds on every frame, so nothing disappears.
  if (count > 1 && !isAnimated(active)) {
    layers = layers.map((l) => (l.id === active.id ? { ...active, items: [], ...holding(active.items, count) } : l));
  }
  const spots = layers.flatMap((l, i) => (isVideo(l) ? [i] : []));
  if (old) layers = layers.map((l) => (l.id === old.id ? video : l));
  else layers.splice(!spots.length ? 0 : 'at' in place && place.at === 'over' ? spots[spots.length - 1] + 1 : spots[0], 0, video);
  return {
    ...p,
    anim: { ...animOf(p), fps, count },
    layers,
    activeLayerId: active.id,
    updatedAt: Date.now(),
  };
}

/** A clip sampled at `rate` split for drawing on at `fps`: the picture each drawing starts on, and the clip itself. */
export function smoothFrames(all: string[], rate: number, fps: AnimFps): { frames: string[]; smooth: SmoothVideo } {
  const per = rate / fps, frames: string[] = [];
  for (let i = 0; Math.floor(i * per + EPS) < all.length; i++) frames.push(all[Math.floor(i * per + EPS)]);
  return { frames, smooth: { frames: all, per } };
}
const EPS = 1e-6;

/** Pictures per second the fastest visible full-speed video goes by at (0: there is none). */
export function smoothRate(p: Project): number {
  return Math.max(0, ...videosIn(p).map((l) => (l.visible && l.smooth ? l.smooth.per * animOf(p).fps : 0)));
}

/** Where playback is `v` video frames (24 a second, fractions too) after its range starts: the frame, and how far through it the video is (0..1). */
export function playMoment(p: Project, v: number): { cel: number; u: number } {
  const a = rangeAnim(p), at = v / animHold(a) + EPS, n = Math.max(1, a.count);
  const i = Math.floor(at) % animSteps(a), u = Math.max(0, at - Math.floor(at) - EPS), from = playRange(p)[0];
  return i < n ? { cel: from + i, u } : { cel: from + 2 * n - 2 - i, u: Math.max(0, 1 - u - 1e-4) }; // ping pong: on the way back
}

/** A frame view (from atFrame) with its video moved `u` of the way through the frame. */
export function atMoment(view: Project, cel: number, u: number): Project {
  if (!smoothRate(view)) return view;
  return { ...view, layers: view.layers.map((l) => (isVideo(l) ? { ...l, asset: pictureAt(l, cel, u) } : l)) };
}

/** Asset ids of the visible video frames shown at animation frame `cel` (`u`: how far through it a full-speed video is while playing; left out: standing still). */
export function videoAssetsAt(p: Project, cel: number, u?: number): string[] {
  if (u !== undefined && smoothRate(p)) return p.layers.filter((l): l is VideoLayer => isVideo(l) && l.visible).map((l) => pictureAt(l, cel, u));
  return atFrame(p, cel).layers.filter((l): l is VideoLayer => isVideo(l) && l.visible).map((l) => l.asset);
}
