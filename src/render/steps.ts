/** Places along a line, one every `step`. The line may come in bit by bit: they are the same ones. Pure. */
export class Steps {
  private x = NaN;
  private y = 0;
  private carry = -1; // how far the line has come since the last place (below 0: there is none yet)

  /** `place` gets where it is and which way the line goes there. */
  constructor(private step: number, private place: (x: number, y: number, ux: number, uy: number) => void) {}

  /** The line goes on to here. */
  to(x: number, y: number): void {
    const x0 = this.x, y0 = this.y, len = Math.hypot(x - x0, y - y0);
    if (!(len > 0)) { if (Number.isNaN(x0)) { this.x = x; this.y = y; } return; }
    const ux = (x - x0) / len, uy = (y - y0) / len;
    if (this.carry < 0) { this.place(x0, y0, ux, uy); this.carry = 0; }
    let d = this.step - this.carry;
    for (; d <= len; d += this.step) this.place(x0 + ux * d, y0 + uy * d, ux, uy);
    this.carry = len - (d - this.step);
    this.x = x; this.y = y;
  }
}
