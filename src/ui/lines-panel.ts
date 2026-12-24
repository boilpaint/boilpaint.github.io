import { ease, TRACE_MOTIONS, type TraceMode, type TraceMotion, type TraceSpeed } from '../model/trace';
import { chips, el, heading, segment } from './dom';
import { cssVar } from './theme';

/** Moving lines: brush strokes that become animations along themselves. It sits with the brush, whose lines they are. */
export interface LinesHost {
  mode(): TraceMode | null;
  setMode(m: TraceMode | null): void;
  motion(): TraceMotion;
  setMotion(m: TraceMotion): void;
  speed(): TraceSpeed;
  setSpeed(s: TraceSpeed): void;
  /** When each point of the last moving line came (ms): 'My hand' moves like it in the preview. */
  times(): number[] | undefined;
}

const MOTIONS: Record<TraceMotion, string> = { hand: 'My hand', even: 'Constant', in: 'Ease in', out: 'Ease out', inout: 'Ease in and out' };
const SPEEDS: Record<TraceSpeed, string> = { mine: 'As I drew it', slow: 'Half', fast: 'Double', whole: 'Whole animation' };
const NOTES: Record<TraceMode, string> = {
  draw: 'Draw a line, then press play. Your next line starts where this one ends.',
  travel: 'Draw a line, then press play: a piece of it runs along your stroke and leaves.',
};

/** Off, draws itself or travels; how it moves and how fast show once it is on. `refresh`: it was changed somewhere else. */
export function movingLines(host: LinesHost): { root: HTMLElement; refresh(): void } {
  const root = el('div', 'bp-lines');
  let shown: string | null = null;
  const refresh = () => {
    const mode = host.mode() ?? 'off';
    if (mode === shown) return;
    shown = mode;
    root.replaceChildren(segment(['off', 'draw', 'travel'], { off: 'Off', draw: 'Draws itself', travel: 'Travels' }, mode, (v) => { host.setMode(v === 'off' ? null : v); refresh(); }));
    if (mode === 'off') return;
    root.append(
      el('p', 'bp-note', NOTES[mode]), motionPreview(host),
      el('div', 'bp-row-label', 'Motion'), chips(TRACE_MOTIONS, MOTIONS, host.motion(), host.setMotion),
      el('div', 'bp-row-label', 'Speed'), chips(['mine', 'slow', 'fast', 'whole'] as const, SPEEDS, host.speed(), host.setSpeed),
    );
  };
  refresh();
  return { root, refresh };
}

/** The same as a group of a menu, under its own heading. */
export function linesGroup(host: LinesHost): HTMLElement {
  const box = el('section', 'bp-sec-lines');
  box.append(heading('Moving lines'), movingLines(host).root);
  return box;
}

/** A line drawing itself (or travelling) over and over with the motion picked; 'My hand' moves like the last line drawn. */
function motionPreview(host: LinesHost): HTMLCanvasElement {
  const W = 232, H = 44, k = window.devicePixelRatio || 1, c = el('canvas', 'bp-preview');
  c.width = W * k; c.height = H * k;
  const g = c.getContext('2d')!, ink = cssVar('--bp-accent', '#8266b8');
  const hand = (u: number) => { // without a line to go by: quick, slow round the bend, quick
    const t = host.times(), T = t ? t[t.length - 1] - t[0] : 0;
    if (!t || T <= 0) return u + Math.sin(u * Math.PI * 4) * 0.07;
    const i = t.findIndex((x) => x - t[0] >= u * T);
    return (i < 0 ? t.length - 1 : i) / (t.length - 1);
  };
  const y = (x: number) => H / 2 + Math.sin(x * Math.PI * 3) * 13;
  const tick = (now: number) => {
    if (!c.isConnected) return;
    const u = Math.min(1, (now % 2000) / 1500), travel = host.mode() === 'travel', m = host.motion();
    const e = m === 'hand' ? hand(u) : ease(m, u);
    const to = travel ? e * 1.3 : e, from = travel ? Math.max(0, to - 0.3) : 0;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = ink;
    const path = (a: number, b: number) => {
      g.beginPath();
      for (let i = 0; i <= 60; i++) { const x = a + ((b - a) * i) / 60; g.lineTo(12 + x * (W - 24), y(x)); }
      g.stroke();
    };
    g.globalAlpha = 0.15; path(0, 1);
    g.globalAlpha = 1; if (from < 1) path(from, Math.min(1, to));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return c;
}
