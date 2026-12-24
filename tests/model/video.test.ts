import { describe, expect, test } from 'vitest';
import { atFrame, deleteFrame, insertFrame, MAX_ANIM_FRAMES, moveFrame, sanitizeAnim } from '../../src/model/anim';
import { createProject } from '../../src/model/project';
import { addVideoLayer, fitClip, smoothFrames, smoothRate, videoAssetsAt, videoImportFits, videoLayerFor, videoPlaces, videosIn } from '../../src/model/video';
import { duplicateLayer } from '../../src/model/project';
import { undoFps } from '../../src/model/anim';
import { layerLook, setFx } from '../../src/model/looks';
import type { Project, VideoLayer } from '../../src/model/types';

const proj = (count = 1): Project => {
  const p = createProject({ name: 'v', width: 160, height: 90, background: '#fff' });
  return count > 1 ? { ...p, anim: { count, fps: 8, onion: true } } : p;
};
const ids = (n: number, tag = 'f') => Array.from({ length: n }, (_, i) => `${tag}${i}`);
const withVideo = (p: Project, n: number, fps: 8 | 12 = 8) => addVideoLayer(p, videoLayerFor(p, 320, 180, ids(n)), fps);
const video = (p: Project) => p.layers.find((l) => l.kind === 'video') as VideoLayer;

describe('video layers', () => {
  test('addVideoLayer puts the video at the bottom with a drawing layer above', () => {
    const p = withVideo(proj(), 4);
    expect(p.layers[0].kind).toBe('video');
    const ai = p.layers.findIndex((l) => l.id === p.activeLayerId);
    expect(ai).toBeGreaterThanOrEqual(1);
    expect(p.layers[ai].kind).toBe('drawing');
  });
  test('addVideoLayer sets fps and count and pads short clips', () => {
    const p = withVideo(proj(10), 4);
    expect(p.anim!.count).toBe(10);
    expect(video(p).frames).toHaveLength(10);
    expect(video(p).frames[9]).toBe(video(p).frames[3]);
    const q = withVideo(proj(), 8, 12);
    expect(q.anim!.count).toBe(8);
    expect(q.anim!.fps).toBe(12);
  });
  test('addVideoLayer instead of a video swaps the footage and keeps its effects', () => {
    let p = withVideo(proj(), 4);
    const old = video(p).id;
    p = setFx(p, old, { list: [layerLook('bw', 'a', 160, 90, '#000000', '#ffffff')] });
    const q = addVideoLayer(p, videoLayerFor(p, 320, 180, ids(6, 'g')), 8, { replace: old });
    expect(videosIn(q)).toHaveLength(1);
    expect(video(q).frames[0]).toBe('g0');
    expect(video(q).fx!.list[0].kind).toBe('bw');
    expect(q.layers.map((l) => l.kind)).toEqual(p.layers.map((l) => l.kind));
    expect(q.anim!.count).toBe(6);
  });
  test('atFrame shows each cel\'s frame and wraps', () => {
    const p = withVideo(proj(), 4);
    expect((atFrame(p, 2).layers[0] as VideoLayer).asset).toBe('f2');
    expect((atFrame(p, 6).layers[0] as VideoLayer).asset).toBe('f2');
    expect(video(p).asset).toBe('f0');
  });
  test('videoAssetsAt lists visible video frames', () => {
    const p = withVideo(proj(), 4);
    expect(videoAssetsAt(p, 1)).toEqual(['f1']);
    const hidden = { ...p, layers: p.layers.map((l) => (l.kind === 'video' ? { ...l, visible: false } : l)) };
    expect(videoAssetsAt(hidden, 1)).toEqual([]);
  });
});

describe('frame operations with video', () => {
  test('insertFrame holds the video frame', () => {
    const p = withVideo(proj(), 4);
    const q = insertFrame(p, 1, false, p.activeLayerId);
    expect(video(q).frames).toEqual(['f0', 'f1', 'f1', 'f2', 'f3']);
    expect(q.anim!.count).toBe(5);
  });
  test('deleteFrame and moveFrame keep video frames in step', () => {
    const p = withVideo(proj(), 4);
    expect(video(deleteFrame(p, 1)).frames).toEqual(['f0', 'f2', 'f3']);
    expect(video(moveFrame(p, 0, 2)).frames).toEqual(['f1', 'f2', 'f0', 'f3']);
  });
  test('sanitizeAnim pads or trims video frames to count', () => {
    const p = withVideo(proj(), 4);
    const longer = sanitizeAnim({ ...p, anim: { ...p.anim!, count: 6 } });
    expect(video(longer).frames).toEqual(['f0', 'f1', 'f2', 'f3', 'f3', 'f3']);
    const shorter = sanitizeAnim({ ...p, anim: { ...p.anim!, count: 2 } });
    expect(video(shorter).frames).toEqual(['f0', 'f1']);
    expect(video(shorter).asset).toBe('f0');
  });
  test('MAX_ANIM_FRAMES is 240', () => {
    expect(MAX_ANIM_FRAMES).toBe(240);
  });
});

describe('review fixes', () => {
  test('the drawing layer above a video is animated, one drawing per frame', async () => {
    const { isAnimated } = await import('../../src/model/anim');
    const p = withVideo(proj(), 5);
    const d = p.layers.find((l) => l.id === p.activeLayerId)!;
    expect(isAnimated(d)).toBe(true);
    expect((d as { frames: unknown[] }).frames).toHaveLength(5);
  });
  test('undo after an import brings back the earlier fps', async () => {
    const { undoFps } = await import('../../src/model/anim');
    const before = { ...proj(4), anim: { count: 4, fps: 12 as const, onion: true } };
    const after = withVideo(before, 6, 8);
    expect(undoFps(before, after)).toBe(12); // the video changed: take the snapshot's fps
    const later = { ...after, anim: { ...after.anim!, fps: 4 as const } };
    expect(undoFps(after, later)).toBe(4); // same video: fps stays a setting
  });
  test('isVideoFile falls back to the extension when the type is empty', async () => {
    const { isVideoFile } = await import('../../src/model/video-sampling');
    expect(isVideoFile({ type: 'video/mp4', name: 'a' })).toBe(true);
    expect(isVideoFile({ type: '', name: 'clip.MOV' })).toBe(true);
    expect(isVideoFile({ type: '', name: 'pic.png' })).toBe(false);
    expect(isVideoFile({ type: 'image/png', name: 'x.mp4' })).toBe(false);
  });
});

describe('room for a video import', () => {
  const base = (layers: Project['layers']): Project => ({ ...createProject({ name: 't', width: 100, height: 100, background: '#fff' }), layers });
  const draw = (id: string): Project['layers'][number] => ({ kind: 'drawing', id, name: id, visible: true, opacity: 1, items: [] });
  const vid: Project['layers'][number] = { kind: 'video', id: 'v', name: 'Video', visible: true, opacity: 1, asset: 'f0', frames: ['f0'], w: 10, h: 10, transform: [1, 0, 0, 1, 0, 0], boil: { type: 'none', strength: 0 }, posterize: 0 };
  test('a full stack with a video can still swap the video', () => {
    const p = base([vid, ...Array.from({ length: 19 }, (_, i) => draw('d' + i))]);
    expect(videoImportFits(p, 20, { replace: 'v' })).toBe(true);
    expect(videoImportFits(p, 20, { at: 'under' })).toBe(false);
  });
  test('two videos at most', () => {
    const p = base([vid, { ...vid, id: 'v2' }, draw('d')]);
    expect(videoImportFits(p, 20)).toBe(false);
    expect(videoImportFits(p, 20, { replace: 'v2' })).toBe(true);
    expect(videoImportFits(base([vid, draw('d')]), 20)).toBe(true);
  });
  test('a full stack without a video has no room', () => {
    expect(videoImportFits(base(Array.from({ length: 20 }, (_, i) => draw('d' + i))), 20)).toBe(false);
  });
  test('a new video without any drawing layer needs two places', () => {
    const imgs = Array.from({ length: 19 }, (_, i) => ({ ...vid, kind: 'image' as const, id: 'i' + i }));
    expect(videoImportFits(base(imgs.map(({ frames: _f, ...l }) => l)), 20)).toBe(false);
    expect(videoImportFits(base(imgs.slice(1).map(({ frames: _f, ...l }) => l)), 20)).toBe(true);
  });
});

describe('where a video can go', () => {
  const draw = (id: string): Project['layers'][number] => ({ kind: 'drawing', id, name: id, visible: true, opacity: 1, items: [] });
  test('the first just goes in; a second under the first, over it, or instead; a third only instead of one, the top one first', () => {
    const p0 = proj(), p1 = withVideo(p0, 4), a = video(p1).id, p2 = duplicateLayer(p1, a), b = videosIn(p2)[1].id;
    expect(videoPlaces(p0, 20)).toEqual([{ at: 'under' }]);
    expect(videoPlaces(p1, 20)).toEqual([{ at: 'under' }, { at: 'over' }, { replace: a }]);
    expect(videoPlaces(p2, 20)).toEqual([{ replace: b }, { replace: a }]);
  });
  test('a full stack can only swap', () => {
    const full = (p: Project): Project => ({ ...p, layers: [...p.layers, ...Array.from({ length: 20 - p.layers.length }, (_, i) => draw(`x${i}`))] });
    const p1 = withVideo(proj(), 4);
    expect(videoPlaces(full(p1), 20)).toEqual([{ replace: video(p1).id }]);
    expect(videoPlaces(full(proj()), 20)).toEqual([]);
  });
  test('the one that replaces another takes its name', () => {
    const p = withVideo(proj(), 4), named = { ...p, layers: p.layers.map((l) => (l.kind === 'video' ? { ...l, name: 'Sea' } : l)) };
    expect(video(addVideoLayer(named, videoLayerFor(p, 320, 180, ids(4, 'g')), 8, { replace: video(named).id })).name).toBe('Sea');
  });
});

describe('two videos', () => {
  const second = (p: Project, n: number, place?: Parameters<typeof addVideoLayer>[3]) => addVideoLayer(p, videoLayerFor(p, 320, 180, ids(n, 'g')), p.anim!.fps, place);
  const firsts = (p: Project) => p.layers.map((l) => (l.kind === 'video' ? l.frames[0] : l.kind));
  test('a second video goes right under the first, or on top of it', () => {
    const p = withVideo(proj(), 4);
    expect(firsts(second(p, 4))).toEqual(['g0', 'f0', 'drawing']);
    expect(firsts(second(p, 4, { at: 'over' }))).toEqual(['f0', 'g0', 'drawing']);
    expect(videosIn(second(p, 4)).map((v) => v.name)).toEqual(['Video 2', 'Video']);
    expect(second(p, 4).activeLayerId).toBe(p.activeLayerId);
  });
  test('a longer second video makes the drawing longer: the first holds its last picture', () => {
    const q = second(withVideo(proj(), 4), 6);
    expect(q.anim!.count).toBe(6);
    expect(videosIn(q)[1].frames).toEqual(['f0', 'f1', 'f2', 'f3', 'f3', 'f3']);
  });
  test('fitClip loops a short clip, or holds its last picture', () => {
    const l = videoLayerFor(proj(), 320, 180, ids(3));
    expect(fitClip(l, 7, true).frames).toEqual(['f0', 'f1', 'f2', 'f0', 'f1', 'f2', 'f0']);
    expect(fitClip(l, 5, false).frames).toEqual(['f0', 'f1', 'f2', 'f2', 'f2']);
    expect(fitClip(l, 2, true).frames).toEqual(['f0', 'f1', 'f2']); // never cut here
  });
  test('a looped clip at full speed plays its pictures again', () => {
    const p = withVideo(proj(), 6);
    const { frames, smooth } = smoothFrames(ids(9, 'g'), 24, 8); // 3 pictures per drawing, 3 drawings
    const q = addVideoLayer(p, fitClip({ ...videoLayerFor(p, 320, 180, frames), smooth }, 6, true), 8);
    expect([0, 0.4, 0.7].map((u) => videoAssetsAt(q, 0, u)[0])).toEqual(['g0', 'g1', 'g2']);
    expect([0, 0.4, 0.7].map((u) => videoAssetsAt(q, 3, u)[0])).toEqual(['g0', 'g1', 'g2']);
    expect(videoAssetsAt(q, 3, 0)[1]).toBe('f3');
  });
  test('smoothRate is the fastest visible video', () => {
    const p = withVideo(proj(), 6);
    expect(smoothRate(p)).toBe(0);
    const { frames, smooth } = smoothFrames(ids(9, 'g'), 24, 8);
    const q = addVideoLayer(p, { ...videoLayerFor(p, 320, 180, frames), smooth }, 8);
    expect(smoothRate(q)).toBe(24);
    expect(smoothRate({ ...q, layers: [...q.layers].reverse() })).toBe(24);
  });
  test('duplicating a video shares its pictures, once', () => {
    const p = withVideo(proj(), 4), id = video(p).id;
    const q = duplicateLayer(p, id);
    expect(videosIn(q)).toHaveLength(2);
    expect(videosIn(q)[1].frames).toBe(video(p).frames);
    expect(duplicateLayer(q, id)).toBe(q);
  });
  test('undo after adding a second video leaves the speed as it was', () => {
    const p = withVideo(proj(), 4, 12), q = second(p, 4);
    expect(undoFps(p, { ...q, anim: { ...q.anim!, fps: 4 } })).toBe(12); // the videos differ: the snapshot's
    expect(undoFps(q, { ...q, anim: { ...q.anim!, fps: 4 } })).toBe(4);
  });
});
