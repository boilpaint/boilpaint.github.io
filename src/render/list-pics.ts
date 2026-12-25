import type { RenderOp } from '../model/merge';
import type { Item } from '../model/types';

/** How the pictures are made: what there is to draw for a list, bottom first, and how one piece is drawn (with what is needed for it, C); false when it isn't all there yet. */
interface Painting<P, C> {
  ops(items: readonly Item[]): readonly RenderOp[];
  blank(): P;
  copy(pic: P): P;
  draw(pic: P, op: RenderOp, with_: C): boolean;
}

/** A picture, how many of the pieces are on it, and whether all of those are as they should be. */
interface Pic<P> { pic: P; ops: readonly RenderOp[]; at: number; whole: boolean }

/**
 * A small picture of each drawing (a list of items), painted once and kept as long as the list is there. One that only
 * gained pieces goes on from a copy of the picture it had; a long one can be painted a bit at a time.
 */
export class ListPics<P, C> {
  private pics = new WeakMap<readonly Item[], Pic<P>>();
  private ends = new WeakMap<RenderOp, WeakRef<readonly Item[]>>(); // the list whose picture stops after this piece

  constructor(private how: Painting<P, C>) {}

  /** The finished picture of a list, if there is one. */
  peek(items: readonly Item[]): P | null {
    const p = this.pics.get(items);
    return p && p.at === p.ops.length ? p.pic : null;
  }

  /** The picture of a list. `more` is asked after each piece: once it says no, painting stops and null comes back (ask again to go on). */
  of(items: readonly Item[], with_: C, more: () => boolean = () => true): P | null {
    let p = this.pics.get(items);
    if (!p) { p = this.begin(this.how.ops(items)); this.pics.set(items, p); }
    if (p.at < p.ops.length) {
      do p.whole = this.how.draw(p.pic, p.ops[p.at++], with_) && p.whole; while (p.at < p.ops.length && more());
      this.ends.set(p.ops[p.at - 1], new WeakRef(items));
    }
    return this.peek(items);
  }

  /** Where to start from: the picture that has the most of these pieces and nothing else, or an empty one. */
  private begin(ops: readonly RenderOp[]): Pic<P> {
    for (let at = ops.length; at > 0; at--) {
      const list = this.ends.get(ops[at - 1])?.deref(), had = list && this.pics.get(list);
      if (had?.whole && had.at === at && ops.slice(0, at).every((op, i) => op === had.ops[i])) return { ...had, pic: this.how.copy(had.pic), ops };
    }
    return { pic: this.how.blank(), ops, at: 0, whole: true };
  }
}
