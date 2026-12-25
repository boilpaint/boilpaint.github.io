/** A screen counts for at most this long (ms): one that takes longer is a hitch. */
const MOST = 50;

/**
 * Time that stands still while the screen does. Where a pen or a finger is comes in with the screens, so to an app that
 * is stuck a moving pen looks held still. A hold measured with this clock isn't taken for one: what moved is known first.
 */
export class ScreenClock {
  /** Milliseconds so far. */
  ms = 0;
  private last: number | null = null;

  /** A new screen, at time `now`. */
  tick(now: number): void {
    if (this.last !== null) this.ms += Math.min(MOST, Math.max(0, now - this.last));
    this.last = now;
  }
}
