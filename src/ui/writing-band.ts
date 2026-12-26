import { el } from './dom';

/** A stretch of frames that a line is written in: a squiggle between two marks, with a pencil to move all of it. */
export interface WritingBand {
  root: HTMLElement;
  /** Which part is under x (screen px): the start (-1), the end (1), or all of it (0). */
  partAt(clientX: number): -1 | 0 | 1;
  /** Up to where the line is there on the frame shown (0..1). */
  done(u: number): void;
}
export function writingBand(): WritingBand {
  const root = el('div', 'bp-wr'), a = el('i', 'bp-wr-h'), b = el('i', 'bp-wr-h end'), line = el('i', 'bp-wr-line'), ink = el('i', 'bp-wr-line ink');
  a.title = 'Starts here'; b.title = 'Finished here';
  root.append(line, ink, a, b);
  return {
    root,
    partAt: (x) => {
      const r = root.getBoundingClientRect(), near = Math.min(22, r.width / 3);
      if (Math.abs(x - r.right) <= near || x > r.right) return 1;
      return Math.abs(x - r.left) <= near || x < r.left ? -1 : 0;
    },
    done: (u) => { ink.style.clipPath = `inset(0 ${(1 - Math.max(0, Math.min(1, u))) * 100}% 0 0)`; },
  };
}
