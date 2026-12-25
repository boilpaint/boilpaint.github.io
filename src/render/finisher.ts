import type { RunOp } from '../model/runs';
import type { Hand } from './hand';
import type { Box } from './raster';

/** An op as it is on the drawing: `pic` is what is in its `box`. */
export interface Finished { pic: ImageBitmap; box: Box }
/** What is asked of the worker: these ops, painted at the size of the drawing (see hand-worker.ts). */
export interface FinishAsk { kind: 'finish'; ops: RunOp[]; w: number; h: number }

/**
 * Paints ops that take long beside the app, while it goes on. `got` is told about each one: null means that it couldn't
 * be painted there (or that nothing of it shows), so the app has to see to it itself.
 */
export class Finisher {
  private asked = new Set<RunOp>();

  constructor(private hand: Hand, private got: (op: RunOp, done: Finished | null) => void) {}

  /** False: there is nobody to paint them. */
  paint(ops: readonly RunOp[], w: number, h: number): boolean {
    if (this.hand.broken) return false;
    for (const group of together(ops.filter((op) => !this.asked.has(op)))) {
      for (const op of group) this.asked.add(op);
      void this.hand.ask<(Finished | null)[]>({ kind: 'finish', ops: group, w, h } satisfies FinishAsk).then((a) => {
        group.forEach((op, i) => { this.asked.delete(op); this.got(op, a?.[i] ?? null); });
      });
    }
    return true;
  }
}

/** The halves of one torn piece go in one question: they are cut from the same paper, which is then torn once. */
function together(ops: readonly RunOp[]): RunOp[][] {
  const groups: RunOp[][] = [], of = new Map<object, RunOp[]>();
  for (const op of ops) {
    const group = op.kind === 'part' ? of.get(op.of) : undefined;
    if (group) { group.push(op); continue; }
    groups.push([op]);
    if (op.kind === 'part') of.set(op.of, groups[groups.length - 1]);
  }
  return groups;
}
