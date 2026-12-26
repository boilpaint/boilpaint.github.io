import { isPalm } from '../input/pointer';
import { el, setIcon } from './dom';
import { ICONS, type IconName } from './icons';

/** Held this long, a button keeps going. */
export const HOLD_TO_RUN_MS = 320;
/** On the last frame the right button makes a new one, but not for a tap this soon after getting there: it was one tap too many. */
const SETTLE_MS = 450;
const SLIP_PX = 40;

/** How a new frame starts: empty, with what this one has, or as a linked copy of it. */
export type NewFrame = 'new' | 'copy' | 'link';

/** A finger on one of the buttons: a tap is one frame, held it keeps going, one frame every `every` ms. Pure: time comes from outside. */
export class FlipPress {
  private next: number;
  private ran = false;
  constructor(at: number, private every: number) { this.next = at + HOLD_TO_RUN_MS; }
  /** Frames to go now. */
  due(t: number): 0 | 1 {
    if (t < this.next) return 0;
    this.ran = true;
    this.next = (t - this.next < this.every ? this.next : t) + this.every; // after a hitch it goes on from here
    return 1;
  }
  /** Frames to go now that it is let go. */
  up(): 0 | 1 { return this.ran ? 0 : 1; }
}

/** What the right button does here. `clip`: a video sets how long the animation is; `kind`: how the last frame was made. Pure. */
export function rightDoes(at: { cur: number; count: number; max: number; clip: boolean; kind: NewFrame }): 'next' | NewFrame {
  return at.cur < at.count - 1 || at.count >= at.max || at.clip ? 'next' : at.kind;
}

/** The buttons' size, between the panels far enough apart and otherwise; and what is between them and the panel, and the two of them (style.css). CSS px. */
export const FLIP = { size: 64, small: 48, gap: 12, between: 8 };
/** One on top of the other: `beside` px next to the drawing are enough for one (or nearly), but not for both. Pure. */
export function stacks(beside: number, size: number): boolean {
  return beside < FLIP.gap + 2 * size + FLIP.between && beside >= size * 0.75;
}

export interface FlipsHost {
  step(by: 1 | -1): void;
  /** A new frame after the last one, made this way. */
  add(kind: NewFrame): void;
  /** The animation's speed: one frame every so many ms. */
  every(): number;
  /** Not now: the pen is at it, or other fingers are on the canvas. */
  busy(): boolean;
}
export interface Flips {
  root: HTMLElement;
  /** `right`: what the right button does (rightDoes); `count`: "3 / 24", or '' when it is written somewhere else already. */
  refresh(cur: number, right: 'next' | NewFrame, count: string): void;
  dispose(): void;
}

const RIGHT: Record<'next' | NewFrame, [IconName, string]> = {
  next: ['forward', 'Next frame'], new: ['plus', 'New frame'], copy: ['plus', 'New frame, copying this one'], link: ['plus', 'New frame, a linked copy of this one'],
};

/**
 * Two big buttons on the canvas, by the hand that doesn't draw: the frame before and the next one. They belong to
 * fingers and the mouse only, so nothing on them catches presses by itself: the pen draws straight through, and the
 * presses are read from the stage under them, before anything else sees them.
 */
export function buildFlips(stage: HTMLElement, host: FlipsHost): Flips {
  const root = el('div', 'bp-flips'), label = el('span', 'bp-flips-n'), row = el('div', 'bp-flips-row');
  const button = (id: IconName, title: string) => { const b = el('button', 'bp-flip'); b.type = 'button'; setIcon(b, id, title); return b; };
  const back = button('back', 'Frame before'), next = button('forward', 'Next frame');
  let right: 'next' | NewFrame = 'next', cur = -1, cameAt = -Infinity;
  const go = (b: HTMLElement) => {
    if (b === back) host.step(-1);
    else if (right === 'next') host.step(1);
    else if (performance.now() - cameAt >= SETTLE_MS) host.add(right);
  };
  for (const b of [back, next]) b.addEventListener('click', () => go(b)); // from the keyboard
  row.append(back, next);
  root.append(label, row);

  let on: { id: number; b: HTMLElement; press: FlipPress; x: number; y: number } | null = null, timer = 0;
  const end = () => { clearInterval(timer); on?.b.classList.remove('on'); on = null; };
  const hit = (e: PointerEvent) => [back, next].find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
  const mine = (e: PointerEvent) => { e.stopImmediatePropagation(); e.preventDefault(); };
  let ink = -1; // the pointer that is drawing: they step back while it does
  const draws = (id: number) => { ink = id; root.classList.toggle('quiet', id !== -1); };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'pen') { end(); draws(e.pointerId); return; }
    if (on) { end(); return; } // a second finger: the two of them mean something else
    if (root.hidden || (e.pointerType === 'mouse' ? e.button !== 0 : isPalm(e)) || host.busy()) return;
    const b = hit(e);
    if (!b) { if (e.pointerType === 'mouse') draws(e.pointerId); return; }
    mine(e);
    const press = new FlipPress(performance.now(), host.every());
    on = { id: e.pointerId, b, press, x: e.clientX, y: e.clientY };
    b.classList.add('on');
    if (b === back || right === 'next') timer = window.setInterval(() => { if (press.due(performance.now())) host.step(b === back ? -1 : 1); }, 16);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== on?.id) return;
    mine(e);
    if (isPalm(e) || Math.hypot(e.clientX - on.x, e.clientY - on.y) > SLIP_PX) end();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId === ink) draws(-1);
    if (e.pointerId !== on?.id) return;
    mine(e);
    const { b, press } = on;
    end();
    if (e.type === 'pointerup' && press.up()) go(b);
  };
  const types: Array<[string, EventListener]> = [
    ['pointerdown', onDown as EventListener], ['pointermove', onMove as EventListener], ['pointerup', onUp as EventListener], ['pointercancel', onUp as EventListener],
  ];
  for (const [t, f] of types) stage.addEventListener(t, f, true);

  return {
    root,
    refresh(at, does, count) {
      if (at !== cur) { cur = at; cameAt = performance.now(); }
      if (does !== right) { right = does; setIcon(next, ...RIGHT[does]); if (does === 'copy' || does === 'link') next.insertAdjacentHTML('beforeend', ICONS[does]); }
      if (label.textContent !== count) label.textContent = count;
      label.hidden = !count;
    },
    dispose() { end(); for (const [t, f] of types) stage.removeEventListener(t, f, true); },
  };
}
