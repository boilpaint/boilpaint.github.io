import { MAX_ANIM_FRAMES } from '../model/anim';
import { ease, TRACE_MOTIONS, type TraceMode, type TraceMotion } from '../model/trace';
import { chips, el, group, heading, segment } from './dom';
import { cssVar } from './theme';
import { writingBand } from './writing-band';
import type { LineSpeed } from './writings';

/** Moving lines: brush strokes that become animations along themselves. It sits with the brush, whose lines they are. */
export interface LinesHost {
  mode(): TraceMode | null;
  setMode(m: TraceMode | null): void;
  motion(): TraceMotion;
  setMotion(m: TraceMotion): void;
  speed(): LineSpeed;
  setSpeed(s: LineSpeed): void;
  /** Letters that pop up: a new one every so many frames. */
  pace(): number;
  setPace(n: number): void;
  /** Frames a second. */
  fps(): number;
  /** When each point of the last moving line came (ms): 'My hand' moves like it in the preview. */
  times(): number[] | undefined;
  /** Where the writing starts and ends when lines are fitted (`at`: the frame shown); null: they aren't. */
  span(): { from: number; to: number; count: number; at: number; fps: number } | null;
  setSpan(from: number, to: number): void;
  go(f: number): void;
  /** The next lines are a writing of their own. */
  next(): void;
}

const MOTIONS: Record<TraceMotion, string> = { hand: 'My hand', even: 'Constant', in: 'Ease in', out: 'Ease out', inout: 'Ease in and out' };
const SPEEDS: Record<LineSpeed, string> = { mine: 'As I drew it', slow: 'Half', fast: 'Double', whole: 'Whole animation', fit: 'Start to end' };
const NOTES: Record<TraceMode, string> = {
  draw: 'Draw a line, then press play. Your next line starts where this one ends.',
  travel: 'Draw a line, then press play: a piece of it runs along your stroke and leaves.',
  pop: 'Write a word, then press play: its letters show up one by one.',
};

/** Frames for each letter that pops up. */
const PACES = ['1', '2', '3', '4', '6', '8'] as const;

/** Off, draws itself, travels or pops up; how it moves and how fast show once it is on. `refresh`: it was changed somewhere else. */
export function movingLines(host: LinesHost): { root: HTMLElement; refresh(): void } {
  const root = el('div', 'bp-lines');
  let shown: string | null = null;
  const refresh = () => {
    const mode = host.mode() ?? 'off', key = `${mode} ${host.speed()}`;
    if (key === shown) return;
    shown = key;
    root.replaceChildren(segment(['off', 'draw', 'travel', 'pop'], { off: 'Off', draw: 'Draws itself', travel: 'Travels', pop: 'Pops up' }, mode, (v) => { host.setMode(v === 'off' ? null : v); refresh(); }));
    if (mode === 'off') return;
    const fit = host.speed() === 'fit', to = (s: LineSpeed) => { host.setSpeed(s); refresh(); };
    root.append(...(fit ? [] : [el('p', 'bp-note', NOTES[mode])]), motionPreview(host));
    if (mode === 'pop') {
      const names = { ...Object.fromEntries(PACES.map((n) => [n, n])), fit: SPEEDS.fit } as Record<(typeof PACES)[number] | 'fit', string>;
      root.append(el('div', 'bp-sub', 'Frames for each letter'), chips([...PACES, 'fit'] as const, names, fit ? 'fit' : (String(host.pace()) as (typeof PACES)[number]), (n) => {
        if (n === 'fit') return to('fit');
        host.setPace(+n);
        if (fit) to('mine');
      }));
    } else root.append(
      el('div', 'bp-sub', 'Motion'), chips(TRACE_MOTIONS, MOTIONS, host.motion(), host.setMotion),
      el('div', 'bp-sub', 'Speed'), chips(['mine', 'slow', 'fast', 'whole', 'fit'] as const, SPEEDS, host.speed(), to),
    );
    if (fit) root.append(spanBar(host));
  };
  refresh();
  return { root, refresh };
}

/** The same as a group of a menu, under its own heading. */
export const linesGroup = (host: LinesHost): HTMLElement => group(heading('Moving lines'), movingLines(host).root);

/** The whole animation as a bar with the writing on it, from its start to its end: both ends move, and all of it. */
function spanBar(host: LinesHost): HTMLElement {
  const root = el('div', 'bp-span'), track = el('div', 'bp-span-track'), band = writingBand(), now = el('i', 'bp-span-now'), text = el('p', 'bp-note'), row = el('div', 'bp-span-row');
  const btn = (label: string, title: string, fn: () => void) => { const b = el('button', 'bp-btn small fill', label); b.type = 'button'; b.title = title; b.addEventListener('click', fn); row.append(b); };
  let drag: { part: -1 | 0 | 1; x: number; from: number; to: number; a: number; b: number; total: number } | null = null, key = '';
  const at = () => host.span()?.at ?? 0;
  btn('Start here', 'It starts on the frame you see', () => { const s = host.span(); if (s) host.setSpan(at(), at() <= s.to ? s.to : at() + s.to - s.from); });
  btn('End here', 'It is finished on the frame you see', () => { const s = host.span(); if (s) host.setSpan(at() >= s.from ? s.from : at() - s.to + s.from, at()); });
  btn('New writing', 'What you draw next gets its own start and end', () => host.next());
  const show = () => {
    const s = host.span();
    if (!s) return;
    const from = drag?.a ?? s.from, to = drag?.b ?? s.to, total = drag?.total ?? Math.max(s.count, s.to + 1), k = `${from} ${to} ${total} ${s.at} ${s.fps}`;
    if (k === key) return;
    key = k;
    const pc = (f: number) => `${(f / total) * 100}%`;
    band.root.style.left = pc(from); band.root.style.width = pc(to - from + 1);
    band.done((s.at - from + 1) / (to - from + 1));
    now.style.left = pc(Math.min(s.at + 0.5, total));
    const sec = (f: number) => `${+(f / s.fps).toFixed(1)} s`;
    text.textContent = `${sec(from)} to ${sec(to + 1)}. All of your lines fit in here: write more, and it goes faster.`;
  };
  const frames = (e: PointerEvent, total: number) => { const r = track.getBoundingClientRect(); return ((e.clientX - r.left) / Math.max(1, r.width)) * total; };
  track.addEventListener('pointerdown', (e) => {
    const s = host.span();
    if (!s || e.button > 0) return;
    e.preventDefault();
    try { track.setPointerCapture(e.pointerId); } catch { /* still works while over the bar */ }
    const total = Math.max(s.count, s.to + 1), part = band.partAt(e.clientX);
    drag = { part, x: frames(e, total), from: s.from, to: s.to, a: s.from, b: s.to, total };
  });
  track.addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d) return;
    const by = Math.round(frames(e, d.total) - d.x), most = Math.min(MAX_ANIM_FRAMES, d.total) - 1;
    const by1 = d.part ? by : Math.max(-d.from, Math.min(most - d.to, by));
    d.a = d.part > 0 ? d.from : Math.max(0, Math.min(d.part ? d.to : most, d.from + by1));
    d.b = d.part < 0 ? d.to : Math.max(d.part ? d.from : 0, Math.min(most, d.to + by1));
    host.go(d.part > 0 ? d.b : d.a);
    show();
  });
  const lift = () => { const d = drag; drag = null; key = ''; if (d) host.setSpan(d.a, d.b); };
  track.addEventListener('pointerup', lift);
  track.addEventListener('pointercancel', () => { drag = null; key = ''; });
  track.append(band.root, now);
  root.append(track, text, row);
  const tick = () => { if (!root.isConnected) return; show(); requestAnimationFrame(tick); };
  show();
  requestAnimationFrame(tick);
  return root;
}

/** A word popping up, or a line drawing itself (or travelling), over and over with the motion picked; 'My hand' moves like the last line drawn. */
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
  const word = [...'hello'], font = `600 30px ${getComputedStyle(document.body).fontFamily}`;
  /** The word as far as it is after `t` seconds, at the pace it will have. */
  const letters = (t: number) => {
    const s = host.span(), every = s ? 0.3 : host.pace() / host.fps(), up = Math.floor((t % (every * word.length + 0.8)) / every);
    g.font = font; g.fillStyle = ink; g.textBaseline = 'middle';
    let x = (W - g.measureText('hello').width) / 2;
    word.forEach((l, i) => { g.globalAlpha = i <= up ? 1 : 0.15; g.fillText(l, x, H / 2 + 1); x += g.measureText(l).width; });
  };
  const tick = (now: number) => {
    if (!c.isConnected) return;
    if (host.mode() === 'pop') { g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); letters(now / 1000); g.globalAlpha = 1; requestAnimationFrame(tick); return; }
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
