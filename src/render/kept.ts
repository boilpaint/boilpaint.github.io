/**
 * Things kept up to a budget: over it, the longest unused go first. What was used since the last `settle` never goes, so
 * nothing in use is dropped halfway.
 */
export class Kept<K, V> {
  private all = new Map<K, { v: V; bytes: number; turn: number }>(); // the longest unused first
  private held = 0;
  private turn = 0;

  constructor(private budget: number, private drop: (v: V) => void) {}

  /** Asking for a thing counts as using it. */
  get(k: K): V | undefined {
    const e = this.all.get(k);
    if (!e) return undefined;
    this.all.delete(k);
    this.all.set(k, e);
    e.turn = this.turn;
    return e.v;
  }

  /** (`k` is not kept yet.) */
  put(k: K, v: V, bytes: number): void {
    this.all.set(k, { v, bytes, turn: this.turn });
    this.held += bytes;
  }

  /** Ends a turn, and gets back within the budget. */
  settle(): void {
    for (const [k, e] of this.all) {
      if (this.held <= this.budget || e.turn === this.turn) break;
      this.all.delete(k);
      this.held -= e.bytes;
      this.drop(e.v);
    }
    this.turn++;
  }

  clear(): void {
    for (const e of this.all.values()) this.drop(e.v);
    this.all.clear();
    this.held = 0;
  }
}
