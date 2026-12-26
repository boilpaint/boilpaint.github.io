/** A point this near to the last one (in parts of its radius) belongs to it. */
const NEAR = 0.12;
/** The strength gets two thirds of the way to the pen's over this part of the radius. */
const SOFTEN = 0.5;

/**
 * The points of a line whose strength follows the pen, as it is painted. Each piece of such a line takes the place of what
 * is under it, so whatever is too quick for a brush this wide would show as a round end inside the line. So a pen that
 * rests, presses or lifts in place makes one point, as wide and as strong as it got (ink that is down stays), and the
 * strength changes over about half the line's width. Pure, and the same however big the line is drawn.
 */
export class PressTrack {
  /** x, y, radius and strength (0..1) of each point. */
  readonly at: number[] = [];
  get count(): number { return this.at.length / 4; }
  private first = 0; // the first point that is new or changed

  add(x: number, y: number, r: number, a: number): void {
    const p = this.at;
    let least = 0; // what is down already
    for (;;) {
      const o = p.length - 4;
      this.first = Math.min(this.first, Math.max(0, o / 4 + (o < 0 ? 1 : 0)));
      if (o < 0) { p.push(x, y, r, Math.max(a, least)); return; }
      const far = Math.hypot(x - p[o], y - p[o + 1]), r0 = p[o + 2], a0 = p[o + 3];
      if (r > r0 && r - r0 >= far) { least = Math.max(least, a0); p.length = o; continue; } // it covers the last one, and maybe the one before
      if (far <= Math.max(r0 * NEAR, r0 - r)) { p[o + 2] = Math.max(r0, r); p[o + 3] = Math.max(a0, a, least); return; }
      p.push(x, y, r, Math.max(least, a0 + (a - a0) * (1 - Math.exp(-far / (SOFTEN * Math.max(r, r0))))));
      return;
    }
  }

  /** The first point that is new or changed since this was last asked. */
  since(): number { const i = this.first; this.first = this.count; return i; }

  /** The same line, to go on with on its own. */
  copy(): PressTrack {
    const t = new PressTrack();
    t.at.push(...this.at);
    t.first = this.count;
    return t;
  }
}
