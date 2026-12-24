import type { Item } from '../model/types';

/**
 * Small pictures of item lists, found again when a list only gained strokes: then just those are added to a copy.
 * They are kept by the list's first item, which stays the same object, and live as long as it does.
 */
export class GrowingPics<P> {
  private by = new WeakMap<Item, { items: readonly Item[]; size: string; pic: P }>();

  /** The picture the list had before it grew, and the first item that is not in it; null when it has to be painted afresh. */
  before(items: readonly Item[], size: string): { pic: P; from: number } | null {
    const had = items.length ? this.by.get(items[0]) : undefined;
    if (!had || had.size !== size || had.items.length >= items.length) return null;
    for (let i = 0; i < had.items.length; i++) if (had.items[i] !== items[i]) return null;
    return { pic: had.pic, from: had.items.length };
  }

  /** Remembers the picture a list shows now. */
  keep(items: readonly Item[], size: string, pic: P): void {
    if (items.length) this.by.set(items[0], { items, size, pic });
  }
}

/** Whether a stroke from `from` on may become one shape with older ones, so that adding it alone would look different. Pure. */
export const joins = (items: readonly Item[], from: number): boolean => items.slice(from).some((it) => it.kind === 'stroke' && !!it.merge);
