import { expect, test } from 'vitest';
import { planExport } from '../../src/export/mp4';
import { layerLook, setFx } from '../../src/model/looks';
import { createProject } from '../../src/model/project';

const proj = (width: number, height: number) => createProject({ name: 'T', width, height, background: '#ffffff' });

test('planExport rounds 10 s to 10.125 s for default timing', () => {
  const plan = planExport(proj(1080, 1920), 10);
  expect(plan.frames).toBe(243);
  expect(plan.seconds).toBe(10.125);
});

test('planExport pads 1081x1921 to 1082x1922', () => {
  const plan = planExport(proj(1081, 1921), 3);
  expect([plan.width, plan.height]).toEqual([1082, 1922]);
});

test('bitrate is clamped', () => {
  expect(planExport(proj(16, 16), 6).bitrate).toBe(2e6);
  expect(planExport(proj(4096, 4096), 6).bitrate).toBe(12e6);
  expect(planExport(proj(1080, 1920), 6).bitrate).toBe(Math.round(1080 * 1920 * 24 * 0.12));
  expect(Number.isInteger(planExport(proj(1081, 1921), 6).bitrate)).toBe(true); // mediabunny's Quality rejects fractional bitrates
});

test('dots and grain get twice the bitrate, up to 18 Mbps', () => {
  const p = proj(1080, 1920), id = p.layers[0].id;
  const dots = (w: number, h: number, off?: true) => setFx({ ...p, width: w, height: h }, id, { list: [{ ...layerLook('halftone', 'x', w, h, '#000000', '#ffffff'), ...(off ? { off } : {}) }] });
  expect(planExport(dots(1080, 1920), 6).bitrate).toBe(Math.round(1080 * 1920 * 24 * 0.24));
  expect(planExport(dots(4096, 4096), 6).bitrate).toBe(18e6);
  expect(planExport(dots(1080, 1920, true), 6).bitrate).toBe(planExport(p, 6).bitrate); // switched off: nothing to keep sharp
  expect(planExport(dots(1080, 1920), 600).bitrate).toBeLessThanOrEqual((300e6 * 8) / 600); // the file still has to fit
});

test('default 6 s is 16 loops', () => {
  const plan = planExport(proj(1080, 1920), 6);
  expect(plan.frames).toBe(144);
  expect(plan.seconds).toBe(6);
});

test('long exports cap the estimated file size instead of the length', () => {
  const plan = planExport(proj(1080, 1920), 600);
  expect(plan.seconds).toBeCloseTo(600, 0);
  expect(plan.bitrate).toBeLessThanOrEqual((300e6 * 8) / 600);
  expect(plan.bitrate).toBeGreaterThanOrEqual(1e6);
  expect(planExport(proj(1080, 1920), 3600).bitrate).toBe(1e6); // floor
});

test('10 s bitrate is unchanged by the size cap', () => {
  expect(planExport(proj(1080, 1920), 10).bitrate).toBe(Math.round(1080 * 1920 * 24 * 0.12));
  expect(planExport(proj(4096, 4096), 10).bitrate).toBe(12e6);
});

test('frameCacheSize keeps every boil frame while they fit 128 MB, else 2', async () => {
  const { frameCacheSize } = await import('../../src/export/mp4');
  expect(frameCacheSize(8, 1080, 1920)).toBe(8); // 8 x 8.3 MB
  expect(frameCacheSize(8, 4096, 4096)).toBe(2); // 8 x 64 MB
  expect(frameCacheSize(2, 4096, 4096)).toBe(2);
  expect(frameCacheSize(3, 4096, 2048)).toBe(3); // 3 x 32 MB = 96 MB fits
});

test('exportLoopFrames is one pass for a long animation, whole loops for a short one', async () => {
  const { exportLoopFrames, projectLoopFrames } = await import('../../src/model/anim');
  const base = { ...proj(100, 100), timing: { hold: 3 as const, frames: 7 } };
  const long = { ...base, anim: { count: 240, fps: 8 as const, onion: true } };
  expect(exportLoopFrames(long)).toBe(720);
  expect(planExport(long, 1).frames).toBe(720);
  const short = { ...base, anim: { count: 2, fps: 8 as const, onion: true } };
  expect(exportLoopFrames(short)).toBe(projectLoopFrames(short));
});

test('Instagram size: short side 1080, long side at most 1920, same shape', async () => {
  const { instagramSize } = await import('../../src/export/mp4');
  expect(instagramSize(1080, 1350)).toEqual([1080, 1350]);
  expect(instagramSize(1080, 1920)).toEqual([1080, 1920]);
  expect(instagramSize(1920, 1080)).toEqual([1920, 1080]);
  expect(instagramSize(2160, 2700)).toEqual([1080, 1350]);
  expect(instagramSize(540, 675)).toEqual([1080, 1350]);
  expect(instagramSize(1080, 566)).toEqual([1920, 1006]);
});

test('Instagram plan: about 20 Mbps, still under the file cap', () => {
  const plan = planExport(proj(2160, 2700), 6, 'instagram');
  expect([plan.width, plan.height, plan.bitrate]).toEqual([1080, 1350, 20e6]);
  expect(planExport(proj(1080, 1350), 600, 'instagram').bitrate).toBeLessThanOrEqual((300e6 * 8) / 600);
});

test('Instagram plan is never under 3 s and stays whole loops', () => {
  const p = proj(1080, 1350);
  const plan = planExport(p, 0.5, 'instagram');
  expect(plan.seconds).toBeGreaterThanOrEqual(3);
  expect(plan.frames % planExport(p, 0.01).frames).toBe(0);
  expect(planExport(p, 0.5).seconds).toBeLessThan(1);
});
