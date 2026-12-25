import { beforeEach, describe, expect, test, vi } from 'vitest';
import { itemBounds } from '../../src/model/geometry';
import { IDENTITY, type StrokeItem } from '../../src/model/types';
import { onOwnPage } from '../../src/render/easel';
import { itemSpill } from '../../src/render/torn';
import { Lifted, type Piece } from '../../src/ui/lifted';

const torn = (id: string, points = [100, 100, 200, 160], more: Partial<StrokeItem> = {}): StrokeItem => ({ id, transform: IDENTITY, kind: 'stroke', brush: 'torn', color: '#000', size: 40, opacity: 1, points, boil: { type: 'boil', strength: 50 }, seed: 1, ...more });

describe('a piece on a page of its own', () => {
  const all = (it: StrokeItem) => { const b = itemBounds(it), m = itemSpill(it, it); return [b.x - m, b.y - m, b.x + b.w + m, b.y + b.h + m]; };

  test('all of it is there, also what is outside the page of the drawing', () => {
    for (const p of [[-90, 30, 200, 160], [900, 1900, 1300, 2100], [-2000, -700, -1900, -650], [300, 300, 400, 400]]) {
      const own = onOwnPage(torn('a', p)), [x0, y0, x1, y1] = all(own.op);
      expect(Math.min(x0, y0)).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(own.w);
      expect(y1).toBeLessThanOrEqual(own.h);
    }
  });

  test('it moved by whole tiles of paper, so its paper and its tear are the same', () => {
    const own = onOwnPage(torn('a', [-90, 700, 200, 900], { transform: [2, 0, 0, 2, 10, 20] }));
    expect(Number.isInteger(own.dx / 512) && Number.isInteger(own.dy / 512)).toBe(true);
    expect(own.op.transform).toEqual([2, 0, 0, 2, 10 + own.dx, 20 + own.dy]);
  });
});

describe('pieces that take long to paint, while they are moved', () => {
  let drawn: unknown[];
  const screen = { setTransform: () => {}, drawImage: () => {} } as unknown as OffscreenCanvasRenderingContext2D;
  beforeEach(() => {
    drawn = [];
    vi.stubGlobal('OffscreenCanvas', class { constructor(public width: number, public height: number) {} getContext() { return { setTransform: () => {}, drawImage: (c: unknown) => { drawn.push(c); } }; } });
  });
  const pic = (name: string) => ({ name, close: vi.fn() }) as unknown as ImageBitmap & { name: string };
  const piece = (name: string, cut = false): Piece => ({ pic: pic(name), x: 0, y: 0, cut });
  function setup(finished: Piece | null, answer: Piece | null = piece('whole')) {
    let give: () => void = () => {};
    const host = { finished: vi.fn(() => finished), whole: vi.fn(() => new Promise<Piece | null>((r) => { give = () => r(answer); })), paint: vi.fn(() => piece('painted')) }, changed = vi.fn();
    const l = new Lifted([torn('a')], { get: () => undefined }, host, changed);
    return { host, changed, show: () => { drawn.length = 0; l.draw(screen, IDENTITY, false); return drawn.map((c) => (c as { name: string }).name); }, l, give: async () => { give(); await Promise.resolve(); await Promise.resolve(); } };
  }

  test('what the drawing shows is used as it is', () => {
    const s = setup(piece('finished'));
    expect(s.show()).toEqual(['finished']);
    expect(s.show()).toEqual([]); // the picture made of it is
    expect(s.host.finished).toHaveBeenCalledTimes(1);
    expect(s.host.whole).not.toHaveBeenCalled();
    expect(s.host.paint).not.toHaveBeenCalled();
  });

  test('one that isn\'t there any more is painted', () => {
    const s = setup(null);
    expect(s.show()).toEqual(['painted']);
    expect(s.host.whole).not.toHaveBeenCalled();
  });

  test('one that goes over the edge of the page shows cut off until all of it is painted beside the app', async () => {
    const s = setup(piece('cut off', true));
    expect(s.show()).toEqual(['cut off']);
    s.show();
    expect(s.host.whole).toHaveBeenCalledTimes(1);
    await s.give();
    expect(s.changed).toHaveBeenCalledTimes(1);
    expect(s.show()).toEqual(['whole']);
    expect(s.host.paint).not.toHaveBeenCalled();
  });

  test('with nobody to paint it, the app does', async () => {
    const s = setup(piece('cut off', true), null);
    s.show();
    await s.give();
    expect(s.show()).toEqual(['painted']);
  });

  test('put down before that, nothing more happens to it', async () => {
    const whole = piece('whole'), s = setup(piece('cut off', true), whole);
    s.show();
    s.l.done();
    await s.give();
    expect(s.changed).not.toHaveBeenCalled();
    expect((whole.pic as ImageBitmap).close).toHaveBeenCalled(); // its memory is given back at once
  });
});
