import { describe, expect, test } from 'vitest';
import { createProject } from '../../src/model/project';
import { atFrame, deleteFrame, insertHold, setAnim } from '../../src/model/anim';
import { addVideoLayer, playMoment, smoothFrames, smoothRate, videoAssetsAt, videoLayerFor } from '../../src/model/video';
import { assetsToDecode, referencedAssets } from '../../src/model/assets';
import { planExport } from '../../src/export/mp4';
import { openBoilFile, sanitizeProject, saveBoilFile } from '../../src/storage/file';
import type { Project, VideoLayer } from '../../src/model/types';

/** A clip of `n` pictures at `rate`, drawn on at 4 fps. */
function clip(n: number, rate = 30, fps: 4 | 8 = 4): Project {
  const all = Array.from({ length: n }, (_, i) => `s${i}`);
  const { frames, smooth } = smoothFrames(all, rate, fps);
  const p = createProject({ name: 'v', width: 100, height: 100, background: '#fff' });
  return addVideoLayer(p, { ...videoLayerFor(p, 100, 100, frames, 'fit'), smooth }, fps);
}
/** The clip picture shown at each tick of a `rate` fps player. */
const seen = (p: Project, ticks: number, rate = 30) => Array.from({ length: ticks }, (_, f) => {
  const { cel, u } = playMoment(p, (f * 24) / rate);
  return +videoAssetsAt(p, cel, u)[0].slice(1);
});
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('a full-speed video under slower drawings', () => {
  test('1,000 frames at 30 fps are 134 drawings at 4 fps, and all 1,000 play in order', () => {
    const p = clip(1000);
    expect(p.anim!.count).toBe(134);
    expect(p.anim!.fps).toBe(4);
    expect(seen(p, 1000)).toEqual(upTo(1000));
  });
  test('25 fps works the same', () => { expect(seen(clip(100, 25), 100, 25)).toEqual(upTo(100)); });
  test('footage that is itself 4 fps: standing still, no frame repeats the drawing before it', () => {
    for (const rate of [24, 25, 30]) for (const late of [0, 1]) { // `late`: the change was rounded up a picture
      const p = clip(1000, rate), n = p.anim!.count - 1;
      const drawing = upTo(n).map((f) => Math.floor((+videoAssetsAt(p, f)[0].slice(1) - late) / (rate / 4)));
      expect(drawing).toEqual(upTo(n));
      expect((atFrame(p, 1).layers.find((l) => l.kind === 'video') as VideoLayer).asset).toBe(videoAssetsAt(p, 1)[0]);
    }
  });
  test('an added frame freezes the video, then it goes on without a jump', () => {
    const s = seen(insertHold(clip(60), 1, 'x'), 68);
    expect(s.slice(0, 15)).toEqual(upTo(15));
    expect(new Set(s.slice(15, 22))).toEqual(new Set([14]));
    expect(s[23]).toBe(15);
  });
  test('a deleted frame cuts its part out', () => {
    const s = seen(deleteFrame(clip(60), 2), 40);
    expect(s.slice(0, 15)).toEqual(upTo(15));
    expect(s[15]).toBeGreaterThanOrEqual(22);
  });
  test('ping pong runs the video backwards on the way back', () => {
    const p = setAnim(clip(30), { pingpong: true }); // 4 drawings, then 3 and 2 again
    const s = seen(p, 45);
    expect(s.slice(0, 30)).toEqual(upTo(30));
    for (let i = 31; i < 45; i++) expect(s[i]).toBeLessThanOrEqual(s[i - 1]);
    expect(s[44]).toBeLessThan(9);
  });
  test('only the looped part plays', () => {
    const s = seen(setAnim(clip(60), { range: [2, 3] }), 30);
    expect(s).toEqual([...upTo(15).map((i) => i + 15), ...upTo(15).map((i) => i + 15)]);
  });
  test('the MP4 runs at the video’s speed; without one it stays 24', () => {
    const p = clip(1000);
    const plan = planExport(p, 33.5);
    expect([plan.fps, plan.frames, plan.seconds]).toEqual([30, 1005, 33.5]);
    expect(smoothRate({ ...p, layers: p.layers.map((l) => (l.kind === 'video' ? { ...l, visible: false } : l)) })).toBe(0);
    expect(planExport(createProject({ name: 'a', width: 100, height: 100, background: '#fff' }), 3).fps).toBe(24);
  });
  test('every picture is kept, but none is decoded up front', () => {
    const p = clip(60);
    expect(referencedAssets(p).size).toBe(60);
    expect(assetsToDecode(p, upTo(60).map((i) => `s${i}`)).size).toBe(0);
  });
  test('it survives a file; junk is dropped and the drawing still opens', async () => {
    const p = clip(1800);
    const assets = new Map(upTo(1800).map((i) => [`s${i}`, new Blob(['x'])]));
    for (let i = 0; i < 400; i++) assets.set(`other${i}`, new Blob(['x']));
    const back = await openBoilFile(await saveBoilFile(p, assets));
    expect(seen(back.project, 1800)).toEqual(upTo(1800));
    expect(back.assets.size).toBe(1800);
    for (const smooth of ['x', { frames: [], per: 7 }, { frames: ['a', 3], per: 7 }, { frames: ['a'], per: NaN }]) {
      const q = sanitizeProject({ ...p, layers: p.layers.map((l) => (l.kind === 'video' ? { ...l, smooth } : l)) })!;
      expect((q.layers.find((l) => l.kind === 'video') as VideoLayer).smooth).toBeUndefined();
    }
  });
});
