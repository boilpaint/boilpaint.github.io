/**
 * Strokes that are being finished beside the app. Each goes on showing as it did under the pen until its pictures are
 * there; then it goes into the picture, in the order the strokes were drawn. P: the drawing with a stroke in it, W: a
 * picture it waits for.
 */
export class Settling<P, W, Still = () => void> {
  private all: { p: P; wants: Set<W>; still: Still }[] = [];

  get size(): number { return this.all.length; }

  /** `still` draws it as it was under the pen. */
  add(p: P, wants: Iterable<W>, still: Still): void { this.all.push({ p, wants: new Set(wants), still }); }

  /** A picture is there. */
  got(w: W): void { for (const s of this.all) s.wants.delete(w); }

  /** The newest drawing that has everything it and the ones before it need, or null. It no longer waits. */
  land(): P | null {
    let n = 0;
    while (n < this.all.length && !this.all[n].wants.size) n++;
    return n ? this.all.splice(0, n)[n - 1].p : null;
  }

  /** Draws those still waiting, oldest first. */
  draw(each: (still: Still) => void): void { for (const s of this.all) each(s.still); }

  clear(): void { this.all = []; }
}
