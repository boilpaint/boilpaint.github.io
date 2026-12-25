/** The part of a Worker a hand uses. */
export interface HandPort {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}

/** What a hand answers: `a`, or `error` when it couldn't do what it was asked. */
export interface Answer { id: number; a?: unknown; error?: string }

/**
 * Someone who paints beside the app (a worker, see hand-worker.ts): what is asked is done there while the app goes on. Null
 * for an answer means the app has to do it itself. One that stops, or says nothing for `patience` ms, isn't asked again.
 */
export class Hand {
  broken = false;
  private port: HandPort | null = null;
  private waiting = new Map<number, (a: unknown) => void>();
  private next = 1;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private make: () => HandPort, private patience = 8000) {}

  ask<A>(q: unknown): Promise<A | null> {
    this.wake();
    if (!this.port) return Promise.resolve(null);
    const id = this.next++;
    return new Promise((done) => {
      this.waiting.set(id, done as (a: unknown) => void);
      if (this.waiting.size === 1) this.watch();
      this.port!.postMessage({ id, q });
    });
  }

  /** Gets it ready, so that the first thing asked doesn't wait for that. */
  wake(): void {
    if (this.port || this.broken) return;
    try {
      this.port = this.make();
      this.port.onmessage = (e) => this.heard(e.data as Answer);
      this.port.onerror = (e) => { e.preventDefault?.(); this.stop(`it stopped: ${e.message ?? ''}`); };
    } catch (err) {
      this.stop(String(err));
    }
  }

  dispose(): void {
    this.broken = true;
    this.end();
  }

  private heard({ id, a, error }: Answer): void {
    const done = this.waiting.get(id);
    this.waiting.delete(id);
    this.watch();
    if (error !== undefined) console.warn('Painting beside the app failed', error);
    done?.(error === undefined ? a : null);
  }

  /** The time it may take starts again. */
  private watch(): void {
    clearTimeout(this.timer);
    if (this.waiting.size) this.timer = setTimeout(() => this.stop('no answer'), this.patience);
  }

  private stop(why: string): void {
    if (this.broken) return;
    this.broken = true;
    console.warn('Painting goes on in the app itself', why);
    this.end();
  }

  private end(): void {
    clearTimeout(this.timer);
    this.port?.terminate();
    this.port = null;
    const left = [...this.waiting.values()];
    this.waiting.clear();
    for (const done of left) done(null);
  }
}
