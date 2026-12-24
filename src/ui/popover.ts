/** One floating popover at a time, positioned next to an anchor inside a host element. Closes on outside press. */
export class Popover {
  private box: HTMLElement | null = null;
  private anchor: HTMLElement | null = null;
  private onClose: (() => void) | null = null;
  /** performance.now() of the last close caused by a press outside; that press shouldn't also act. */
  dismissedAt = -Infinity;
  private grown = new ResizeObserver(() => this.keepIn());

  constructor(private host: HTMLElement) {
    document.addEventListener('pointerdown', this.onDocDown, true);
  }

  get isOpen(): boolean { return this.box !== null; }
  isFor(anchor: HTMLElement): boolean { return this.anchor === anchor; }

  open(anchor: HTMLElement, content: HTMLElement, side: 'right' | 'left' | 'below' | 'above', onClose?: () => void): void {
    this.close();
    const box = document.createElement('div');
    box.className = 'bp-popover bp-pop-' + side;
    box.appendChild(content);
    this.host.appendChild(box);
    this.box = box; this.anchor = anchor; this.onClose = onClose ?? null;
    this.place(side);
    this.grown.observe(box);
  }

  close(): void {
    if (!this.box) return;
    this.grown.disconnect();
    this.box.remove();
    const cb = this.onClose;
    this.box = null; this.anchor = null; this.onClose = null;
    cb?.();
  }

  dispose(): void {
    this.close();
    document.removeEventListener('pointerdown', this.onDocDown, true);
  }

  private place(side: 'right' | 'left' | 'below' | 'above'): void {
    const box = this.box!, a = this.anchor!.getBoundingClientRect(), h = this.host.getBoundingClientRect();
    const gap = 12, pad = 8;
    // A menu above or below its button never covers it: a tall one scrolls in the room there is.
    const room = side === 'above' ? a.top - h.top - gap - pad : side === 'below' ? h.bottom - a.bottom - gap - pad : h.height - 2 * pad;
    box.style.maxHeight = `${Math.max(160, room)}px`;
    const bw = box.offsetWidth, bh = box.offsetHeight;
    let x: number, y: number;
    if (side === 'below' || side === 'above') {
      x = a.left + a.width / 2 - bw / 2 - h.left;
      y = side === 'below' ? a.bottom + gap - h.top : a.top - gap - bh - h.top;
    } else {
      x = side === 'right' ? a.right + gap - h.left : a.left - gap - bw - h.left;
      y = a.top + a.height / 2 - bh / 2 - h.top;
    }
    x = Math.max(pad, Math.min(h.width - bw - pad, x));
    y = Math.max(pad, Math.min(h.height - bh - pad, y));
    box.style.left = x + 'px';
    box.style.top = y + 'px';
  }

  /** What is in it got bigger: it moves no further than it takes to stay inside the window. */
  private keepIn(): void {
    if (!this.box) return;
    const b = this.box.getBoundingClientRect(), h = this.host.getBoundingClientRect(), pad = 8;
    const x = b.left - h.left, y = b.top - h.top;
    const nx = Math.max(pad, Math.min(h.width - b.width - pad, x)), ny = Math.max(pad, Math.min(h.height - b.height - pad, y));
    if (Math.abs(nx - x) > 0.5) this.box.style.left = nx + 'px';
    if (Math.abs(ny - y) > 0.5) this.box.style.top = ny + 'px';
  }

  private onDocDown = (e: PointerEvent): void => {
    if (!this.box) return;
    const t = e.target as Node;
    if (this.box.contains(t) || this.anchor?.contains(t)) return;
    this.dismissedAt = performance.now();
    this.close();
  };
}
