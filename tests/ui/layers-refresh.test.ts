import { describe, expect, test } from 'vitest';
import { atFrame } from '../../src/model/anim';
import type { DrawingLayer, Item, Project, VideoLayer } from '../../src/model/types';
import { samePanel } from '../../src/ui/layers-panel';

const ink = (id: string): Item => ({ id, kind: 'stroke', brush: 'pen', color: '#000000', size: 6, opacity: 1, boil: { type: 'none', strength: 0 }, seed: 1, transform: [1, 0, 0, 1, 0, 0], points: [0, 0, 9, 9] });
const drawing = (id: string, x: Partial<DrawingLayer> = {}): DrawingLayer => ({ kind: 'drawing', id, name: id, visible: true, opacity: 1, items: [ink('a')], ...x });
const project = (layers: Project['layers'], x: Partial<Project> = {}): Project => ({
  id: 'p', name: 'P', width: 1080, height: 1920, background: '#ffffff', timing: { frames: 3, hold: 3 }, layers, activeLayerId: layers[0].id, createdAt: 0, updatedAt: 0, ...x,
}) as Project;

describe('samePanel: only the pictures in the layer list changed', () => {
  const l = drawing('one'), other = drawing('two'), p = project([l, other]);

  test('a stroke more', () => {
    expect(samePanel(p, { ...p, updatedAt: 5, layers: [{ ...l, items: [...l.items, ink('b')] }, other] })).toBe(true);
  });

  test('another frame of an animation', () => {
    const video: VideoLayer = { kind: 'video', id: 'v', name: 'v', visible: true, opacity: 1, asset: 'f0', frames: ['f0', 'f1'], w: 9, h: 9, transform: [1, 0, 0, 1, 0, 0], boil: { type: 'none', strength: 0 }, posterize: 0 };
    const full = project([drawing('one', { items: [], frames: [[ink('a')], [ink('b')]] }), video], { anim: { fps: 8, frames: 2 } as unknown as Project['anim'] });
    expect(samePanel(atFrame(full, 0), atFrame(full, 1))).toBe(true);
  });

  test('anything else about a layer, or which one is active, is more than that', () => {
    for (const x of [{ name: 'x' }, { visible: false }, { opacity: 0.5 }, { boilSpeed: 'half' }, { fx: { list: [] } }, { frames: [[]] }] as Partial<DrawingLayer>[]) {
      expect(samePanel(p, { ...p, layers: [{ ...l, ...x }, other] })).toBe(false);
    }
    expect(samePanel(project([drawing('one', { boilSpeed: 'half' })]), project([drawing('one')]))).toBe(false); // something taken away
    expect(samePanel(p, { ...p, activeLayerId: 'two' })).toBe(false);
    expect(samePanel(p, { ...p, layers: [other, l] })).toBe(false);
    expect(samePanel(p, { ...p, layers: [l] })).toBe(false);
  });

  test('the drawing itself: its size, speed or frames', () => {
    expect(samePanel(p, { ...p, width: 1920 })).toBe(false);
    expect(samePanel(p, { ...p, timing: { ...p.timing, frames: 6 } })).toBe(false);
    expect(samePanel(p, { ...p, anim: { fps: 8, frames: 2 } as unknown as Project['anim'] })).toBe(false);
  });
});
