import { animOf, frameCount, MAX_ANIM_FRAMES } from '../model/anim';
import { lettersOf } from '../model/letters';
import { framesOf, traceStroke, type LineMode, type TraceMode, type TraceMotion, type TraceSpeed } from '../model/trace';
import type { Project, StrokeItem } from '../model/types';
import { layingIn, layWriting, newWriting, noteStroke, writingIn, type Writing, type Written } from '../model/writing';

/** 'fit': all of the lines together take the time between a start and an end. Else each line has its own. */
export type LineSpeed = TraceSpeed | 'fit';

export interface WritingsHost {
  project(): Project;
  frame(): number;
  /** How the next lines move; null: they stay as they are drawn. */
  mode(): TraceMode | null;
  motion(): TraceMotion;
  speed(): LineSpeed;
  setSpeed(s: LineSpeed): void;
  /** Letters that pop up: a new one every so many frames (unless they are fitted). */
  pace(): number;
  /** One undo step; `instead`: in place of the last one. */
  commit(p: Project, instead: boolean): void;
  go(f: number): void;
  say(msg: string): void;
  /** Where the writings are has changed, not the drawing. */
  changed(): void;
}

export interface Writings {
  /** A finished stroke on layer `id` becomes its animation; you end up on the frame where it is complete. */
  add(id: string, s: Written): void;
  /** How lines move was changed: the ones drawn last are laid again. */
  again(): void;
  /** An undo or redo. */
  undone(): void;
  /** The one being written, when lines are fitted. */
  current(): Writing | null;
  /** The writings on the layer you are on, the one being written too. */
  shown(): { w: Writing; on: boolean }[];
  /** It starts and ends on these frames now. */
  move(w: Writing, from: number, to: number): void;
  /** What is drawn from now on is a writing of its own, right after this one. */
  next(): void;
  /** Lines that travel are gone once they are done: what is written so far, to go on from. */
  faint(): StrokeItem[];
  /** When each point of the last line came (ms). */
  times(): number[] | undefined;
}

/** How long a writing is before anyone says so (seconds). */
const USUAL = 2;

/** The writings made since the drawing was opened (model/writing.ts): lines that draw themselves, with their start and end. */
export function keepWritings(host: WritingsHost): Writings {
  let list: Writing[] = [], now: Writing | null = null;
  /** The last line that has its own speed, while nothing else changed since: new settings remake it. */
  let own: { before: Project; after: Project; id: string; s: Written; at: number; w: Writing | null } | null = null;
  let laid: Project | null = null, last: number[] | undefined;

  const put = (was: Writing | null, w: Writing, on = was === now) => {
    const i = was ? list.indexOf(was) : -1;
    if (i >= 0) list[i] = w; else list = [...list.filter((x) => x.layerId !== null), w];
    if (on) now = w;
  };
  /** Somewhere to write before there is anything: from this frame, for two seconds, or to the end when that comes sooner. */
  const room = (): Writing => {
    const p = host.project(), n = frameCount(p), f = host.frame(), to = f + Math.max(2, Math.round(USUAL * animOf(p).fps)) - 1;
    return newWriting(f, n - f >= 3 ? Math.min(n - 1, to) : to);
  };
  const lay = (w: Writing, id: string, mode: TraceMode, motion: TraceMotion, instead: boolean, s?: Written): Writing | null => {
    const r = layWriting(host.project(), id, w, mode, motion, s);
    if (!r) return null;
    put(w, r.writing);
    laid = r.project; own = null;
    host.commit(r.project, instead);
    return r.writing;
  };
  /** The writing you are on, between other frames. */
  const between = (from: number, to: number): Writing => { const w = { ...now!, from, to }; put(now, w); return w; };
  /** Where a writing from `from` on ends when nothing says so: so many frames for each letter, or as fast as its lines were drawn. */
  const endOf = (from: number, strokes: Written[], mode: TraceMode): number => {
    if (mode === 'pop') return from + (Math.max(...lettersOf(strokes.map((s) => s.item))) + 1) * host.pace() - 1;
    const p = host.project(), speed = host.speed(), v = speed === 'slow' || speed === 'fast' ? speed : 'mine';
    return speed === 'whole' ? frameCount(p) - 1 : strokes.reduce((f, s) => f + framesOf(p, s.item, s.times, mode, v) - 1, from); // (each starts where the last one is complete)
  };
  /** One line at a speed of its own; it goes with the ones it follows. */
  const alone = (before: Project, id: string, s: Written, at: number, w: Writing | null, instead: boolean) => {
    const mode = host.mode() as LineMode, motion = host.motion(), speed = host.speed() as TraceSpeed;
    const r = traceStroke(before, id, s.item, s.times, at, mode, speed, motion);
    if (!r) return;
    const next = noteStroke(speed === 'whole' ? null : w, before, r.project, id, s, at, r.end, mode, motion);
    put(instead ? now : next.laid.length > 1 ? w : null, next, true);
    own = { before, after: r.project, id, s, at, w };
    host.commit(r.project, instead);
    host.go(r.end);
    if (r.cut) host.say(`Sped up to fit: an animation has up to ${MAX_ANIM_FRAMES} frames`);
  };

  return {
    add: (id, s) => {
      last = s.times;
      if (host.mode() === 'pop' && host.speed() !== 'fit') {
        // It goes on with the letters that end on this frame.
        const l = now && now.layerId === id && now.to === host.frame() ? layingIn(host.project(), now) : null;
        if (!l) put(null, newWriting(host.frame(), host.frame()), true);
        const w = lay(between(now!.from, endOf(now!.from, [...(l?.strokes ?? []), s], 'pop')), id, 'pop', host.motion(), false, s);
        if (w) host.go(w.to);
        return;
      }
      if (host.speed() !== 'fit') return alone(host.project(), id, s, host.frame(), now, false);
      if (!now) put(null, room(), true);
      if (now!.layerId !== null && now!.layerId !== id) put(null, newWriting(now!.from, now!.to), true); // another layer, the same time
      const w = lay(now!, id, host.mode()!, host.motion(), false, s);
      if (w) host.go(w.to);
    },
    again: () => {
      const mode = host.mode(), motion = host.motion(), p = host.project();
      if (!mode) return host.changed();
      const l = now && layingIn(p, now);
      if (host.speed() !== 'fit') {
        if (l && (mode === 'pop' || l.mode === 'pop')) {
          const to = Math.min(MAX_ANIM_FRAMES - 1, endOf(l.from, l.strokes, mode));
          if (l.mode !== mode || l.to !== to) {
            const end = host.frame() === l.to, instead = laid === p || own?.after === p;
            const w = lay(between(l.from, to), now!.layerId!, mode, motion, instead);
            if (w && end) host.go(w.to); // still where all of it is, to go on writing
          }
        } else if (own && own.after === p) alone(own.before, own.id, own.s, own.at, own.w, true);
        return host.changed();
      }
      if (!now) put(null, room(), true);
      else if (l && (l.mode !== mode || l.motion !== motion)) lay(now, now.layerId!, mode, motion, laid === p || own?.after === p);
      host.changed();
    },
    undone: () => {
      const p = host.project(), was = list;
      list = was.map((w) => writingIn(p, w));
      if (now) now = list[was.indexOf(now)] ?? now;
    },
    current: () => (host.speed() === 'fit' ? now : null),
    shown: () => {
      if (!host.mode()) return [];
      const p = host.project(), fit = host.speed() === 'fit';
      return list.filter((w) => (fit && w === now) || (w.layerId === p.activeLayerId && layingIn(p, w))).map((w) => ({ w, on: w === now }));
    },
    move: (w, from, to) => {
      if (!list.includes(w)) return;
      if (w === now) host.setSpeed('fit');
      const l = layingIn(host.project(), w), next = newWriting(from, to);
      if (next.from === w.from && next.to === w.to) return host.changed();
      if (!l) put(w, { ...w, from: next.from, to: next.to });
      else { const moved = { ...w, from: next.from, to: next.to }; put(w, moved); lay(moved, w.layerId!, l.mode, l.motion, false); }
      host.changed();
    },
    next: () => {
      host.setSpeed('fit');
      put(null, now ? newWriting(now.to + 1, now.to * 2 - now.from + 1) : room(), true);
      own = null;
      host.changed();
    },
    faint: () => (host.mode() === 'travel' && now ? layingIn(host.project(), now)?.strokes.map((s) => s.item) ?? [] : []),
    times: () => last,
  };
}
