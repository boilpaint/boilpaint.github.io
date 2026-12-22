import { describe, expect, test } from 'vitest';
import { createProject } from '../../src/model/project';
import { insertFrame, setAnim, setFrameTag } from '../../src/model/anim';
import { addVideoLayer, videoLayerFor } from '../../src/model/video';
import { assetsToDecode, referencedAssets } from '../../src/model/assets';
import { exportPass, fillSound, isAudioFile, peakBetween, playPass, sanitizeSound, soundPeaks } from '../../src/model/sound';
import { openBoilFile, sanitizeProject, saveBoilFile } from '../../src/storage/file';
import type { Project, Sound } from '../../src/model/types';

const snd: Sound = { asset: 'song', name: 'Song', duration: 10, offset: 1.5, volume: 80 };
const proj = (n = 8): Project => {
  let p = createProject({ name: 'a', width: 100, height: 100, background: '#fff' });
  for (let i = 1; i < n; i++) p = insertFrame(p, 0, false, p.activeLayerId);
  return { ...setAnim(p, { fps: 4 }), sound: snd };
};
const heard = (at: number, n: number, pass: number, offset: number, gain = 1) => {
  const out = new Float32Array(n);
  fillSound(out, Float32Array.from({ length: 10 }, (_, i) => i + 1), at, pass, offset, gain);
  return [...out];
};

describe('sound', () => {
  test('starts over with every pass, skips its start, and is silent past its end', () => {
    expect(heard(0, 8, 4, 0)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    expect(heard(2, 4, 4, 5)).toEqual([8, 9, 6, 7]);
    expect(heard(0, 5, Infinity, 7)).toEqual([8, 9, 10, 0, 0]);
    expect(heard(0, 5, Infinity, -2, 0.5)).toEqual([0, 0, 0.5, 1, 1.5]);
  });
  test('a pass is as long as the frames it goes with', () => {
    expect(playPass(proj())).toEqual({ seconds: 2, from: 0 });
    expect(playPass(setAnim(proj(), { range: [2, 4] }))).toEqual({ seconds: 0.75, from: 0.5 });
    expect(exportPass(setAnim(proj(), { range: [2, 4] }))).toBe(2);
    expect(exportPass(setAnim(proj(), { pingpong: true }))).toBe(3.5);
    expect(exportPass(proj(1))).toBe(Infinity);
  });
  test('its picture: the loudest points', () => {
    const c = new Float32Array(1000); c[250] = -0.5; c[999] = 2;
    const p = soundPeaks([c], 1000);
    expect([p.length, p[25], p[99], p[0]]).toEqual([100, 0.5, 1, 0]);
    expect(peakBetween(p, 0.2, 0.3)).toBe(0.5);
    expect([peakBetween(p, 0.3, 0.9), peakBetween(p, -3, -1), peakBetween(p, 5, 6)]).toEqual([0, 0, 0]);
    expect(peakBetween(p, 0.2501, 0.2502)).toBe(0.5); // zoomed in closer than the points
  });
  test('kept with the drawing and in its file, but never opened as a picture', async () => {
    const p = proj();
    expect(referencedAssets(p).has('song')).toBe(true);
    expect(assetsToDecode(p, ['song']).size).toBe(0);
    const { project, assets } = await openBoilFile(await saveBoilFile(p, new Map([['song', new Blob(['abc'])], ['old', new Blob(['x'])]])));
    expect(project.sound).toEqual(snd);
    expect([...assets.keys()]).toEqual(['song']);
  });
  test('junk is dropped or put right', () => {
    for (const x of [null, 3, {}, { asset: 'a' }, { asset: 'a', duration: NaN }, { asset: '', duration: 3 }]) expect(sanitizeSound(x)).toBeUndefined();
    expect(sanitizeSound({ asset: 'a', duration: 3, volume: 900, offset: 'x' })).toEqual({ asset: 'a', name: 'Sound', duration: 3, offset: 0, volume: 100 });
    expect(sanitizeProject({ ...proj(), sound: 'x' })!.sound).toBeUndefined();
  });
  test('importing a video keeps the frame colors', () => {
    const p = setFrameTag(setFrameTag(proj(), 2, 'red'), 5, 'blue');
    const q = addVideoLayer(p, videoLayerFor(p, 10, 10, Array.from({ length: 20 }, (_, i) => `f${i}`)), 4);
    expect([q.anim!.count, q.anim!.tags![2], q.anim!.tags![5]]).toEqual([20, 'red', 'blue']);
  });
  test('sound files, also without a type', () => {
    expect([isAudioFile({ type: 'audio/mpeg' }), isAudioFile({ type: '', name: 'a.MP3' }), isAudioFile({ type: 'video/mp4' }), isAudioFile({ type: '', name: 'a.mp4' })]).toEqual([true, true, false, false]);
  });
});
