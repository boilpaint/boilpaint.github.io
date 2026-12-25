/**
 * Screen-sized canvases that are used again. A new one for every stroke would be megabytes to clear away, and the app
 * stops for a moment whenever that is done.
 */
export class Spares {
  private kept: OffscreenCanvas[] = [];

  /** `keep`: how many wait to be used again at most. */
  constructor(private keep: number, private make: () => OffscreenCanvas = () => new OffscreenCanvas(1, 1)) {}

  /** An empty canvas of this size. */
  take(w: number, h: number): OffscreenCanvas {
    this.kept = this.kept.filter((c) => c.width === w && c.height === h);
    const c = this.kept.pop();
    if (c) { c.getContext('2d')!.reset(); return c; }
    const fresh = this.make();
    fresh.width = w;
    fresh.height = h;
    return fresh;
  }

  /** This one isn't needed any more. */
  give(c: OffscreenCanvas): void {
    if (this.kept.length < this.keep && !this.kept.includes(c)) this.kept.push(c);
  }

  drop(): void { this.kept = []; }
}
