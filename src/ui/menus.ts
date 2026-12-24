import { ANIM_FPS, animOf, isAnimated, skinOf, type setAnim } from '../model/anim';
import { NEW_SCAN, sheetEdge, withEdge, type SheetEdge } from '../model/scan';
import type { PaperType, Project, Sound, Timing } from '../model/types';
import { PAPER_LABELS, PAPER_TYPES, paperTile } from '../render/paper';
import { el, heading, labelled, menuItem, segment, slider, stepper, switchRow } from './dom';
import { SCHEME_IDS, SCHEME_LABELS, SCHEMES, type SchemeId } from './theme';

/**
 * What drops down from the top bar and from the timeline's buttons. A menu draws itself again in place when a choice adds
 * or takes lines, so it stays where it is.
 */
export interface Menu { root: HTMLElement; refresh(): void }

type Part = HTMLElement | null | undefined | false;
const group = (...parts: Part[]): HTMLElement => { const s = el('section'); s.append(...parts.filter((x): x is HTMLElement => !!x)); return s; };
function menu(draw: () => Part[]): Menu {
  const root = el('div', 'bp-panel bp-groups');
  const refresh = () => root.replaceChildren(...draw().filter((x): x is HTMLElement => !!x));
  refresh();
  return { root, refresh };
}
/** A control beside a longer name. */
const wide = (label: string, content: HTMLElement): HTMLElement => { const l = labelled(label, content); l.classList.add('wide'); return l; };
/** A switch whose name is the group's heading. */
const headSwitch = (label: string, on: boolean, set: (on: boolean) => void): HTMLElement => { const l = switchRow(label, on, set); l.classList.add('head'); return l; };
const strength = (value: number, set: (v: number) => void, min = 5): HTMLElement => slider('Strength', min, 100, value, set, String).row;
/** Pictures to pick from, four to a line. */
function tiles<T extends string>(options: readonly T[], names: Record<T, string>, face: (v: T) => HTMLElement, value: T, pick: (v: T) => void): HTMLElement {
  const grid = el('div', 'bp-tiles');
  for (const o of options) {
    const b = el('button', 'bp-paper-pick');
    b.type = 'button';
    b.classList.toggle('on', o === value);
    b.append(face(o), el('span', '', names[o]));
    b.addEventListener('click', () => pick(o));
    grid.appendChild(b);
  }
  return grid;
}

// ---------- the drawing: what belongs to all of it ----------
export interface DrawingHost {
  drawing(): Project;
  setPaper(paper: Project['paper']): void;
  setScan(scan: Project['scan']): void;
  setTiming(t: Timing): void;
  setSound(s: Sound | undefined): void;
  /** Choose a file to take the sound from. */
  pickSound(): void;
}

const EDGES: Record<SheetEdge, string> = { fill: 'Filled in', plain: 'Blank', shadow: 'Shadow' };
const HOLDS: readonly Timing['hold'][] = [1, 2, 3, 4];
const MIN_FRAMES = 2, MAX_FRAMES = 8;
/** How many times a second the lines change, for how many frames (of 24) each version of them stays. */
export const perSecond = (hold: Timing['hold']): number => 24 / hold;

export function drawingMenu(host: DrawingHost): Menu {
  const m = menu(() => {
    const { paper, scan, timing, background } = host.drawing();
    const jobs: (() => void)[] = [];
    const papers = tiles<PaperType | 'none'>(['none', ...PAPER_TYPES], PAPER_LABELS, (type) => paperSwatch(type, background, jobs), paper?.type ?? 'none', (type) => {
      host.setPaper(type === 'none' ? undefined : { type, strength: paper?.strength ?? 70, moves: paper?.moves ?? false });
      m.refresh();
    });
    // Papers take a moment to make the first time: one after another, so the menu opens at once.
    const next = () => { if (!papers.isConnected) return; jobs.shift()?.(); if (jobs.length) setTimeout(next, 0); };
    setTimeout(next, 0);
    return [
      group(heading('Paper'), papers,
        paper && strength(paper.strength, (v) => host.setPaper({ ...host.drawing().paper!, strength: v })),
        paper && switchRow('Paper moves with the boil', paper.moves, (on) => host.setPaper({ ...host.drawing().paper!, moves: on }))),
      group(
        headSwitch('Print and scan', !!scan, (on) => { host.setScan(on ? NEW_SCAN : undefined); m.refresh(); }),
        scan && strength(scan.strength, (v) => host.setScan({ ...host.drawing().scan!, strength: v })),
        scan && labelled('Edge', segment(['fill', 'plain', 'shadow'] as const, EDGES, sheetEdge(scan), (e) => host.setScan(withEdge(host.drawing().scan!, e)))),
        scan && switchRow('Dust and a hair', !!scan.dust, (on) => host.setScan({ ...host.drawing().scan!, dust: on })),
        scan && switchRow('Tape on the corners', !!scan.tape, (on) => host.setScan({ ...host.drawing().scan!, tape: on }))),
      group(heading('Boil, whole drawing'),
        wide('Changes a second', segment(HOLDS.map(String), Object.fromEntries(HOLDS.map((h) => [h, String(perSecond(h))])), String(timing.hold), (h) => host.setTiming({ ...host.drawing().timing, hold: +h as Timing['hold'] }))),
        wide('Versions of a line', stepper(timing.frames, MIN_FRAMES, MAX_FRAMES, (frames) => host.setTiming({ ...host.drawing().timing, frames }), 'Versions of a line'))),
      soundGroup(host, () => m.refresh()),
    ];
  });
  return m;
}

/** A paper up close with a line drawn on it; `jobs`: the work that is left for when the menu is open. */
function paperSwatch(type: PaperType | 'none', background: string, jobs: (() => void)[]): HTMLCanvasElement {
  const c = el('canvas', 'bp-face'), W = 124, H = 64;
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = background;
  g.fillRect(0, 0, W, H);
  jobs.push(() => {
    if (type !== 'none') {
      g.globalCompositeOperation = 'multiply';
      g.drawImage(paperTile(type), 40, 40, 248, 128, 0, 0, W, H); // close enough that the grain shows
      g.globalCompositeOperation = 'source-over';
    }
    g.strokeStyle = '#2b2840'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(22, 44); g.bezierCurveTo(40, 14, 56, 30, 68, 37); g.bezierCurveTo(80, 44, 90, 34, 102, 20); g.stroke();
  });
  return c;
}

/** The drawing's sound: how loud, another one, none. Where it starts is set in the timeline, on its row. */
function soundGroup(host: Pick<DrawingHost, 'drawing' | 'setSound' | 'pickSound'>, changed: () => void): HTMLElement {
  const s = host.drawing().sound, line = el('div', 'bp-line head');
  const btn = (text: string, fn: () => void) => { const b = el('button', 'bp-btn small fill', text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  if (!s) {
    line.append(el('span', '', 'Sound'), btn('Add sound', host.pickSound));
    return group(line);
  }
  const ends = el('span', 'bp-ends');
  ends.append(btn('Change', host.pickSound), btn('Remove', () => { host.setSound(undefined); changed(); }));
  line.append(el('span', '', 'Sound'), ends);
  const volume = slider('Volume', 0, 100, s.volume, () => {}, (v) => (v ? `${v}%` : 'Off'));
  volume.input.addEventListener('change', () => { const now = host.drawing().sound; if (now) host.setSound({ ...now, volume: +volume.input.value }); }); // one undo step for each drag
  return group(line, volume.row, el('p', 'bp-note bp-typed', s.name));
}

// ---------- add ----------
export interface AddHost { picture(): void; sound(): void; sticker(): void }
export const addMenu = (host: AddHost): Menu => menu(() => [
  group(menuItem('image', 'Picture or video', host.picture), menuItem('sound', 'Sound', host.sound), menuItem('sticker', 'Sticker', host.sticker)),
]);

// ---------- the view ----------
export type Layout = 'simple' | 'compact' | 'studio';
const LAYOUTS: Record<Layout, string> = { simple: 'Simple', compact: 'Sidebar', studio: 'Studio' };
export const UI_MIN = 70, UI_MAX = 150;

export interface ViewHost {
  layout(): Layout;
  setLayout(l: Layout): void;
  scheme(): SchemeId;
  setScheme(id: SchemeId): void;
  buttonSize(): number;
  setButtonSize(v: number): void;
  leftHanded(): boolean;
  setLeftHanded(on: boolean): void;
}

export function viewMenu(host: ViewHost): Menu {
  const m = menu(() => {
    const size = slider('Button size', UI_MIN, UI_MAX, host.buttonSize(), () => {}, (v) => `${v}%`);
    size.input.step = '5';
    // Applied when the finger lifts: buttons that grow under a moving bar would move the bar itself.
    size.input.addEventListener('change', () => host.setButtonSize(+size.input.value));
    return [
      group(heading('Layout'), segment(['simple', 'compact', 'studio'] as const, LAYOUTS, host.layout(), host.setLayout)),
      group(heading('Colors'), tiles(SCHEME_IDS, SCHEME_LABELS, (id) => {
        const face = el('i', 'bp-face low');
        face.style.background = `linear-gradient(90deg, ${SCHEMES[id].bg} calc(100% - 14px), ${SCHEMES[id].accent} 0)`;
        return face;
      }, host.scheme(), (id) => { host.setScheme(id); m.refresh(); })),
      group(size.row, wide('Drawing hand', segment(['left', 'right'] as const, { left: 'Left', right: 'Right' }, host.leftHanded() ? 'left' : 'right', (v) => host.setLeftHanded(v === 'left')))),
    ];
  });
  return m;
}

// ---------- the timeline's ----------
export interface FramesHost extends Pick<DrawingHost, 'drawing' | 'setSound' | 'pickSound'> {
  setAnim(patch: Parameters<typeof setAnim>[1]): void;
  /** Drawing on a held frame starts a new keyframe there (true), or adds to the one being held. */
  newOnHeld(): boolean;
  setNewOnHeld(on: boolean): void;
  /** Copy takes along only the layer you are on. */
  copyOneLayer(): boolean;
  setCopyOneLayer(on: boolean): void;
  /** A keyframe every `k` frames, on every layer. */
  everyLayerOn(k: number): void;
}

const speed = (host: FramesHost): HTMLElement => group(heading('Frames a second'),
  segment(ANIM_FPS.map(String), Object.fromEntries(ANIM_FPS.map((f) => [f, String(f)])), String(animOf(host.drawing()).fps), (v) => host.setAnim({ fps: +v as (typeof ANIM_FPS)[number] })));
const lastFrame = (host: FramesHost): HTMLElement => group(heading('At the last frame'),
  segment(['loop', 'pingpong'] as const, { loop: 'Start over', pingpong: 'Play backwards' }, animOf(host.drawing()).pingpong ? 'pingpong' : 'loop', (v) => host.setAnim({ pingpong: v === 'pingpong' })));

function onionSettings(host: FramesHost): HTMLElement[] {
  const skin = skinOf(host.drawing()), set = (patch: Partial<typeof skin>) => host.setAnim({ skin: { ...skinOf(host.drawing()), ...patch } });
  const amounts = ['0', '1', '2', '3'] as const, names = { 0: '0', 1: '1', 2: '2', 3: '3' } as Record<(typeof amounts)[number], string>;
  return [
    wide('Drawings before', segment(amounts, names, String(skin.before) as '0', (v) => set({ before: +v }))),
    wide('Drawings after', segment(amounts, names, String(skin.after) as '0', (v) => set({ after: +v }))),
    strength(skin.strength, (v) => set({ strength: v }), 10),
  ];
}
const rest = (host: FramesHost): HTMLElement[] => [
  group(heading('Drawing between keyframes'),
    segment(['new', 'edit'] as const, { new: 'Starts a new one', edit: 'Adds to the last one' }, host.newOnHeld() ? 'new' : 'edit', (v) => host.setNewOnHeld(v === 'new'))),
  group(heading('What Copy copies'),
    segment(['all', 'layer'] as const, { all: 'Every layer', layer: 'The layer you\u2019re on' }, host.copyOneLayer() ? 'layer' : 'all', (v) => host.setCopyOneLayer(v === 'layer'))),
  ...(host.drawing().layers.some(isAnimated)
    ? [group(heading('Every layer'), wide('A keyframe on', segment(['1', '2', '3', '4'] as const, { 1: '1s', 2: '2s', 3: '3s', 4: '4s' }, null, (k) => host.everyLayerOn(+k))))] : []),
];

/** The speed, and what happens after the last frame. */
export const speedMenu = (host: FramesHost): Menu => menu(() => [speed(host), lastFrame(host)]);
export const onionMenu = (host: FramesHost): Menu => menu(() => [group(heading('Onion skin'), ...onionSettings(host))]);
/** `more`: lines the timeline adds. */
export const moreMenu = (host: FramesHost, more: () => HTMLElement[] = () => []): Menu => menu(() => [...rest(host), ...more()]);
/** All of it in one, for the small frame bar. */
export function framesMenu(host: FramesHost): Menu {
  const m = menu(() => {
    const on = !!animOf(host.drawing()).onion;
    return [
      group(headSwitch('Onion skin', on, (v) => { host.setAnim({ onion: v }); m.refresh(); }), ...(on ? onionSettings(host) : [])),
      speed(host), lastFrame(host), soundGroup(host, () => m.refresh()), ...rest(host),
    ];
  });
  return m;
}
