import { frameCount, isAnimated, MAX_ANIM_FRAMES, nextTagged } from '../model/anim';
import { evenHold, isHeld, moveEdge, runAt, runsOf, slideRun } from '../model/cels';
import { peakBetween } from '../model/sound';
import type { FrameTag, Item, Layer, Project } from '../model/types';
import { followersOf, linksAt } from '../model/links';
import type { Writing } from '../model/writing';
import { caret, el, group, iconButton, segment, setIcon, slider, switchRow, wordButton } from './dom';
import { foldTab } from './fold-tab';
import { ICONS } from './icons';
import { safeStorage } from './tools';
import { writingBand, type WritingBand } from './writing-band';

export const TAG_COLORS: Record<FrameTag, string> = {
  red: '#e0525a', orange: '#ec8a3a', yellow: '#e6c234', green: '#5aa860', blue: '#4f86d6', purple: '#9a6ad0',
};
export const FRAME_TAGS = Object.keys(TAG_COLORS) as FrameTag[];

/** What the button for a linked copy says. */
export const LINKED = 'Linked copy: what you change on this drawing changes there too, not the other way round';
const ZOOM_KEY = 'boilpaint.timeline.cell.v1';
const MAX_CELL = 120;
/** Below this width a frame is a plain cell: no picture. */
export const PICTURE_MIN_CELL = 26;

/** Width of one frame cell for a zoom of 0..1: 0 fits every frame in `width`, 1 is the biggest. Pure. */
export function cellWidth(zoom: number, frames: number, width: number): number {
  const fitAll = Math.max(3, Math.min(MAX_CELL, width / Math.max(1, frames)));
  const z = Math.max(0, Math.min(1, zoom));
  return fitAll * Math.pow(MAX_CELL / fitAll, z);
}

/** The frame under x px along the row (x counted from the row's start, scroll included). Pure. */
export function frameAtX(x: number, cell: number, frames: number): number {
  return Math.max(0, Math.min(frames - 1, Math.floor(x / cell)));
}

/** The ruler, with the gap over it (easier to grab). */
export const HEAD = 24;
/** The smallest layer row. */
const ROW = 32;
/** The room a frame's number takes. */
const NUMBER = 21;
/** Whether a frame is wide enough for its picture to stand beside its number, 1 px from the edges (else it goes behind it). Pure. */
export function besideNumber(cell: number, pic: number, aspect: number): boolean {
  return NUMBER + (pic - 2) * aspect + 1 <= cell;
}
/**
 * How tall the frame pictures and each layer's row are: their usual size when the timeline sizes itself (`height` null),
 * or sharing out a height the person chose. A bigger timeline gets bigger pictures, then taller rows. Pure.
 */
export function rowSizes(height: number | null, picture: number, layers: number): { pic: number; row: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (height === null) return { pic: clamp(picture, 22, 46), row: ROW };
  const pic = clamp(picture, 22, Math.max(22, Math.min(Math.max(46, height * 0.5), height - HEAD - ROW)));
  return { pic, row: clamp((height - HEAD - pic) / Math.max(1, layers), ROW, 72) };
}

const HEIGHT_KEY = 'boilpaint.timeline.height.v1';
/** The least room for the frames: the ruler, small pictures and a layer. The most: a share of the screen that still leaves a canvas to draw on (screen px, with the top bar). */
export const MIN_H = HEAD + 22 + ROW;
const MAX_SHARE = 0.6, KEEP_FREE = 360;
/** When it sizes itself it shows this many layers before they scroll (the second: in a window at least that tall). */
const LAYERS = 3.5, LAYERS_TALL = 6.5, TALL = 1000;
/**
 * The height for the frames: the one the person chose, or null for their `own`, as far as the screen has room for it
 * (`scale`: own px in one on the screen; `buttons`: how tall the row of buttons is, in own px). Pure.
 */
export function heightFor(chosen: number | null, own: number, screen: number, scale: number, buttons: number): number | null {
  const most = screen > 0 ? Math.max(MIN_H, Math.min(screen * MAX_SHARE, screen - KEEP_FREE) * scale - buttons) : Infinity;
  if (chosen === null) return own > most ? Math.round(most) : null;
  return Math.round(Math.max(MIN_H, Math.min(most, chosen)));
}
/** What was saved about the height: null = the timeline sizes itself. Pure. */
export function readHeight(raw: string | null): { h: number | null; locked: boolean } {
  try {
    const x = JSON.parse(raw ?? 'null') as { h?: unknown; locked?: unknown } | null;
    const h = typeof x?.h === 'number' && Number.isFinite(x.h) && x.h > 0 ? x.h : null;
    return { h, locked: h !== null && x?.locked === true };
  } catch { return { h: null, locked: false }; }
}

const PICTURE_MIN_BLOCK = 20;
const WAVE_PX = 4096;
/** The layer names' column (and in a slim timeline), and the room after the last frame where its edge can be dragged to add time. */
const GUTTER = 112, GUTTER_SLIM = 84, SLIM = 480, TAIL = 40;
/** In a window lower than this (in the timeline's own px) the buttons keep to one line. */
const LOW = 600;

/**
 * What a drag on the keyframe you are on does, x px into the `width` it holds for: it moves the keyframe, except that the
 * end of the layer's last one can be pulled (nothing follows it, so that is how the animation gets longer). Pure.
 */
export function grabAt(x: number, width: number, last: boolean): 'edge' | 'slide' {
  return last && x >= width - Math.min(18, width / 2) ? 'edge' : 'slide';
}

export interface TimelineHost {
  /** The pen is drawing: presses here wait. */
  busy(): boolean;
  say(msg: string): void;
  project(): Project;
  current(): number;
  playing(): boolean;
  /** Something to play: frames, or an animated sticker. */
  canPlay(): boolean;
  fps(): number;
  tag(f: number): FrameTag | null;
  /** Marks the frame shown with a color, also while playing; the color it already has comes off. */
  mark(t: FrameTag): void;
  /** The loudest points of the drawing's sound (see soundPeaks), once they are ready. */
  peaks(): Float32Array | null;
  /** The sound's menu, for frame f. */
  soundMenu(f: number, anchor: HTMLElement): void;
  /** The whole frame's small picture, if one is ready. */
  thumb(f: number): OffscreenCanvas | null;
  /** One drawing's small picture, if it is ready. */
  cel(items: Item[]): OffscreenCanvas | null;
  /** The frames being looped, or null for all of them. */
  range(): [number, number] | null;
  setRange(r: [number, number] | null): void;
  /** Lines that draw themselves between two frames, on the layer you are on; `on`: the one the next line goes with. */
  writings(): { w: Writing; on: boolean }[];
  moveWriting(w: Writing, from: number, to: number): void;
  go(f: number): void;
  /** Tapped a layer's row on frame f: draw on that layer there. */
  pick(layerId: string, f: number): void;
  /** A drawing is about to be dragged: finish anything pending first (a moved selection). */
  settle(): void;
  /** A drawing was moved or stretched: one undo step; `f` is a frame it is on. */
  edit(next: Project, f: number): void;
  togglePlay(): void;
  /** A frame on or back. */
  step(by: 1 | -1): void;
  add(): void;
  /** New frame after this one, copying it. */
  copy(): void;
  /** A linked copy of this drawing: what changes on it changes there too. */
  link(): void;
  /** An empty keyframe here, on the layer you are on. */
  addKey(): void;
  /** On 1s, 2s or 3s: each drawing lasts k frames. */
  exposure(k: number): void;
  /** Tapped the frame you are on: open its menu next to `anchor`. */
  menu(f: number, anchor: HTMLElement): void;
  /** Tapped the drawing you are on: open its menu. */
  drawingMenu(layerId: string, f: number, anchor: HTMLElement): void;
  /** Tapped a layer's eye: it hides, or shows again. */
  showLayer(layerId: string): void;
  onion(): boolean;
  toggleOnion(): void;
  // The menus of the row of buttons; `anchor` is the button. `lines`: what the timeline itself adds.
  speedMenu(anchor: HTMLElement): void;
  onionMenu(anchor: HTMLElement): void;
  more(anchor: HTMLElement, lines: () => HTMLElement[]): void;
  /** Back to the small floating bar. */
  leave(): void;
}

export interface Timeline {
  root: HTMLElement;
  /** Frame count, current frame, layers, tags or play state changed. */
  refresh(): void;
  /** New pictures are ready. */
  refreshThumbs(): void;
  /** The editor closed. */
  dispose(): void;
}

interface Row { root: HTMLElement; eye: HTMLButtonElement; name(text: string): void; track: HTMLElement; key: unknown[]; blocks: { el: HTMLElement; start: number; end: number; items: Item[] | null }[] }

/**
 * The animation view, docked along the bottom: a row of buttons, a seconds ruler (drag to scrub, drag its marks to loop a
 * part), the frames with their pictures, and a row for each layer with its keyframes: ◆ holds its drawing until the next
 * one, ◇ is empty.
 */
export function buildTimeline(host: TimelineHost): Timeline {
  const root = el('div', 'bp-timeline');
  const anchor = el('div', 'bp-tl-anchor'); // menus open above the timeline, over the frame they are about

  // ---------- the row of buttons ----------
  const tap = <B extends HTMLElement>(b: B, fn: () => void): B => { b.addEventListener('click', fn); return b; };
  const plain = (cls: string, label: string, ...inside: HTMLElement[]): HTMLButtonElement => {
    const b = el('button', `bp-btn ${cls}`.trim());
    b.type = 'button'; b.title = label;
    b.append(...inside);
    return b;
  };
  const part = (cls: string, ...inside: HTMLElement[]) => { const g = el('div', cls); g.append(...inside); return g; };
  const sep = () => el('i', 'bp-sep');
  const play = tap(iconButton('play', 'Play', 'bp-btn on bp-play'), () => host.togglePlay());
  const steps = [tap(iconButton('back', 'Previous frame'), () => host.step(-1)), tap(iconButton('forward', 'Next frame'), () => host.step(1))];
  const readout = el('b', 'bp-tl-readout'), fps = el('span');
  const speed: HTMLButtonElement = tap(plain('', 'Speed, and what happens at the last frame', fps, caret()), () => host.speedMenu(speed));

  const add = tap(wordButton('plus', 'New', 'New frame after this one'), () => host.add());
  const dup = tap(wordButton('copy', 'Copy', 'New frame, copying this one'), () => host.copy());
  const link = tap(wordButton('link', 'Linked', LINKED), () => host.link());
  const keyBtn = tap(wordButton('empty', 'Empty', 'Empty keyframe here'), () => host.addKey());
  const ones = segment(['1', '2', '3'] as const, { 1: '1s', 2: '2s', 3: '3s' }, null, (k) => { host.exposure(+k); showOnes(); });
  [...ones.children].forEach((b, i) => { (b as HTMLElement).title = `On ${i + 1}s: a keyframe every ${i ? `${i + 1} frames` : 'frame'} on this layer`; });
  const onion = tap(wordButton('onion', 'Onion skin', 'Onion skin: the drawings before and after show through'), () => host.toggleOnion());
  const onionMore: HTMLButtonElement = tap(plain('bp-tl-caret', 'How the onion skin looks', caret()), () => host.onionMenu(onionMore));
  const loop = tap(wordButton('loop', 'Loop a part', 'Loop just a part'), () => {
    if (host.range()) { host.setRange(null); return; }
    const n = count(), f = host.current();
    const l = host.project().layers.find((x) => x.id === host.project().activeLayerId);
    const r = l && isAnimated(l) ? runAt(l, f) : { start: f, end: f + 1 };
    host.setRange(r.end - r.start > 1 && r.end - r.start < n ? [r.start, r.end - 1] : [f, Math.min(n - 1, f + host.fps() - 1)]);
  });
  const edits = part('bp-tl-mid', part('bp-tl-part', add, dup, link, keyBtn), sep(), part('bp-tl-part', el('span', 'bp-tl-ones', 'On'), ones), sep(), part('bp-tl-part', part('bp-tl-split', onion, onionMore), loop));

  // Marking frames: the colors take the place of the buttons in the middle, so they can be tapped along while it plays.
  const dots = FRAME_TAGS.map((t) => {
    const b = tap(plain('bp-tl-dot', `Mark this frame ${t}`), () => { if (!host.busy()) host.mark(t); });
    b.setAttribute('aria-label', b.title);
    b.style.setProperty('--bp-tag', TAG_COLORS[t]);
    return b;
  });
  const jump = (dir: 1 | -1) => { const f = nextTagged(host.project(), host.current(), dir); if (f === null) host.say('No other marked frame'); else host.go(f); };
  const marks = part('bp-tl-mid', part('bp-tl-part', ...dots), sep(),
    part('bp-tl-part', tap(iconButton('markprev', 'Marked frame before'), () => jump(-1)), tap(iconButton('marknext', 'Next marked frame'), () => jump(1))), sep(),
    tap(wordButton('check', 'Done', 'Done marking'), () => setMarking(false)));
  marks.hidden = true;
  const flag = tap(wordButton('flag', 'Marks', 'Mark frames with colors'), () => setMarking(!!marks.hidden));
  function setMarking(on: boolean): void {
    edits.hidden = on; marks.hidden = !on;
    flag.classList.toggle('on', on);
    flag.setAttribute('aria-pressed', String(on));
    fitBar();
    if (on) host.say('Tap a color to mark this frame, also while it plays');
  }

  const zoomSlider = () => { const s = slider('Zoom', 0, 100, Math.round(zoom * 100), (v) => setZoom(v / 100)); s.input.setAttribute('aria-label', 'Timeline zoom'); return s; };
  let zoom = Math.max(0, Math.min(1, Number(safeStorage()?.getItem(ZOOM_KEY) ?? 0.55) || 0));
  const zoomBar = zoomSlider();
  zoomBar.row.classList.add('bp-tl-zoom');
  const more: HTMLButtonElement = tap(iconButton('more', 'More about frames'), () => host.more(more, moreLines));
  const bar = part('bp-tl-bar', part('bp-tl-part', steps[0], play, steps[1]), readout, speed, sep(), edits, marks, part('bp-tl-part bp-tl-end', zoomBar.row, flag, more));
  /** The row as its room allows: with words, only icons, on two lines, then small (and the zoom goes to the ⋯ menu). Tried again when the room or the words change. */
  let barKey = '';
  function fitBar(): void {
    if (!root.isConnected || !root.offsetWidth) return;
    const mid = marks.hidden ? edits : marks, low = (root.parentElement?.clientHeight ?? 0) * pxScale() < LOW;
    const key = [root.offsetWidth, low, marks.hidden, readout.textContent!.length, fps.textContent!.length].join();
    if (key === barKey) return;
    barKey = key;
    for (const way of low ? ['', 'icons', 'icons tiny', 'two icons tiny'] : ['', 'icons', 'two', 'two icons', 'two icons tiny']) {
      bar.className = `bp-tl-bar ${way}`.trim();
      if ([bar, mid].every((e) => e.scrollWidth <= e.clientWidth + 1) && bar.offsetHeight <= 80) return;
    }
  }

  /** What the timeline adds to the ⋯ menu: its height, and the zoom while the row has no room for it. */
  function moreLines(): HTMLElement[] {
    const lock = switchRow('Locked', tall.locked, (on) => { setLocked(on); usual.disabled = tall.h === null; });
    const usual = el('button', 'bp-btn small fill', 'Usual'), top = el('div', 'bp-line head');
    usual.type = 'button';
    usual.title = 'Back to the height it has by itself';
    usual.disabled = tall.h === null;
    usual.addEventListener('click', () => { usualHeight(); usual.disabled = true; lock.querySelector('input')!.checked = false; });
    top.append(el('span', '', 'Timeline height'), usual);
    return [group(top, lock), ...(bar.classList.contains('tiny') ? [group(zoomSlider().row)] : [])];
  }

  // ---------- the frames ----------
  const scroller = el('div', 'bp-tl-scroll');
  const inner = el('div', 'bp-tl-inner');
  const head = el('div', 'bp-tl-head');
  const corner = el('div', 'bp-tl-corner');
  const ruler = el('div', 'bp-tl-ruler');
  const band = el('div', 'bp-tl-band');
  const bandA = el('div', 'bp-tl-band-h'), bandB = el('div', 'bp-tl-band-h end');
  bandA.title = 'Loop from here'; bandB.title = 'Loop to here';
  band.append(bandA, bandB);
  /** The bands of the writings, and the one being dragged with where it is. */
  const written: { band: WritingBand; w: Writing | null }[] = [];
  let moving: { w: Writing; from: number; to: number } | null = null;
  const cellRow = el('div', 'bp-tl-row');
  const top = el('div', 'bp-tl-top');
  top.append(ruler, cellRow);
  head.append(corner, top);
  const layerRows = el('div', 'bp-tl-layers');
  const playhead = el('div', 'bp-tl-playhead');
  /** The start of a row: an icon (a layer's eye) and a name. A long name goes small, on two lines. */
  const rowName = (icon: HTMLElement) => {
    const box = el('div', 'bp-tl-name'), pill = el('div', 'bp-tl-pill'), label = el('span', 'bp-tl-label');
    pill.append(icon, label);
    box.append(pill);
    return { box, say: (name: string) => { label.textContent = name; box.title = name; pill.classList.toggle('long', name.length > 8); } };
  };
  // The sound, under the layers: its waveform, with the frames' colors behind it for marking beats.
  const note = el('span', 'bp-tl-eye');
  note.innerHTML = ICONS.sound;
  const soundRow = el('div', 'bp-tl-lrow bp-tl-sound'), soundName = rowName(note), wave = el('div', 'bp-tl-track');
  soundRow.append(soundName.box, wave);
  soundRow.hidden = true;
  let soundKey: unknown[] = [];
  function showSound(): void {
    const p = host.project(), s = p.sound, n = count();
    soundRow.hidden = !s;
    if (!s) { soundKey = []; return; }
    const h = parseFloat(root.style.getPropertyValue('--bp-tl-lh')) || ROW, peaks = host.peaks();
    const color = getComputedStyle(root).getPropertyValue('--bp-accent');
    const key = [s, peaks, n, cell, h, host.fps(), p.anim?.tags, color];
    if (key.every((x, i) => x === soundKey[i])) return;
    soundKey = key;
    soundName.say(s.name);
    wave.style.width = `${n * cell}px`;
    wave.replaceChildren();
    for (let f = 0; f < n; f++) {
      const t = host.tag(f);
      if (!t) continue;
      const m = el('div', 'bp-tl-mark');
      m.style.left = `${f * cell}px`; m.style.width = `${cell}px`; m.style.background = TAG_COLORS[t];
      wave.appendChild(m);
    }
    if (!peaks) return;
    const perPx = 1 / (cell * host.fps()), mid = h / 2;
    for (let x0 = 0; x0 < n * cell; x0 += WAVE_PX) { // in pieces: one canvas can't be as wide as a long timeline
      const w = Math.min(WAVE_PX, Math.ceil(n * cell - x0)), cv = el('canvas', 'bp-tl-wave');
      cv.width = w; cv.height = Math.round(h);
      cv.style.left = `${x0}px`; cv.style.width = `${w}px`;
      const g = cv.getContext('2d')!;
      g.fillStyle = color;
      for (let x = 0; x < w; x += 2) {
        const a = (x0 + x) * perPx + s.offset, v = Math.sqrt(peakBetween(peaks, a, a + 2 * perPx)) * Math.max(0.15, s.volume / 100);
        const bar = Math.max(a >= 0 && a < s.duration ? 1 : 0, v * (mid - 3));
        if (bar) g.fillRect(x, mid - bar, 1.5, bar * 2);
      }
      wave.appendChild(cv);
    }
  }
  const lines = el('div', 'bp-tl-lines'); // the marks, carried down over the layers to line keyframes up with
  let linesKey: unknown[] = [];
  function showLines(): void {
    const n = count(), key = [n, cell, gutter, host.project().anim?.tags];
    if (key.every((x, i) => x === linesKey[i])) return;
    linesKey = key;
    lines.replaceChildren();
    for (let f = 0; f < n; f++) {
      const t = host.tag(f);
      if (!t) continue;
      const m = el('div', 'bp-tl-line');
      m.style.left = `${gutter + f * cell}px`; m.style.width = `${cell}px`; m.style.background = TAG_COLORS[t];
      lines.appendChild(m);
    }
  }
  inner.append(head, layerRows, soundRow, lines, playhead);
  scroller.appendChild(inner);

  // ---------- its height ----------
  let tall = readHeight(safeStorage()?.getItem(HEIGHT_KEY) ?? null);
  const saveHeight = () => { try { safeStorage()?.setItem(HEIGHT_KEY, JSON.stringify(tall)); } catch { /* not remembered */ } };
  /** Own px in one on the screen (the buttons' size scales the timeline). */
  const pxScale = () => { const r = root.getBoundingClientRect(); return r.width > 0 ? root.offsetWidth / r.width : 1; };
  const rowsIn = (p: Project) => p.layers.length + (p.sound ? 1 : 0);
  const pictureIn = (p: Project) => cell / Math.max(0.5, p.width / p.height); // as tall as a frame is wide enough for
  /** As tall as what is in it, or as its first few layers. */
  function ownHeight(): number {
    const p = shownProject(), rows = rowsIn(p);
    return HEAD + rowSizes(null, pictureIn(p), rows).pic + Math.min(rows, window.innerHeight >= TALL ? LAYERS_TALL : LAYERS) * ROW;
  }
  /** The height it gets on this screen; null: its own. */
  const heightNow = (): number | null => heightFor(tall.h, ownHeight(), root.parentElement?.clientHeight ?? 0, pxScale(), bar.offsetHeight);
  /** Locked: the height stays exactly as it is now, whatever is zoomed, added or dragged. */
  function setLocked(on: boolean): void {
    tall = { h: on ? tall.h ?? scroller.offsetHeight : tall.h, locked: on };
    saveHeight();
    layout();
  }
  /** The timeline sizes itself again. */
  function usualHeight(): void {
    tall = { h: null, locked: false };
    saveHeight();
    layout();
  }
  // The tab on the top edge: a tap folds the timeline, a drag makes it taller or shorter.
  let from = 0, k = 1, folding = 0;
  const tab = foldTab('the timeline', () => {
    if (tall.h === null || tall.locked) { host.leave(); return; }
    // A second tap brings the usual height back, so with a height of your own the first one waits a moment for it.
    if (folding) { window.clearTimeout(folding); folding = 0; usualHeight(); return; }
    folding = window.setTimeout(() => { folding = 0; host.leave(); }, 300);
  }, (by) => {
    if (tall.locked) { if (by?.start) host.say('The timeline height is locked. ⋯ unlocks it'); return; }
    if (!by) { tall.h = heightNow(); saveHeight(); return; } // what is kept is what is seen, not how far past the end it was dragged
    if (by.start) { from = scroller.offsetHeight; k = pxScale(); }
    tall = { h: Math.max(1, from - by.y * k), locked: false };
    layout();
  });
  tab.set('bottom', false);
  root.append(anchor, tab.root, bar, scroller);

  let gutter = GUTTER;
  let cell = 40;
  let builtKey = '';
  let saveTimer = 0;
  let preview: Project | null = null; // a drawing being dragged: the rows show where it would land
  const shownProject = () => preview ?? host.project();
  const count = () => frameCount(shownProject());
  const cells: HTMLButtonElement[] = [];
  let rowCount = 0, markedAt = -1, wordy = 0, seenActive = '', tagsOf: unknown = null, wasOn: HTMLElement | undefined;
  let tagged = false; // the cells wear their tags
  const rows = new Map<string, Row>();

  const setZoom = (z: number) => {
    zoom = Math.max(0, Math.min(1, z));
    zoomBar.set(Math.round(zoom * 100));
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { try { safeStorage()?.setItem(ZOOM_KEY, String(zoom)); } catch { /* not remembered */ } }, 400);
    layout();
    renderRows();
    scrollTo(host.current());
  };

  function scrollTo(f: number): void {
    const x = f * cell, w = scroller.clientWidth - gutter;
    if (x < scroller.scrollLeft || x + cell > scroller.scrollLeft + w) scroller.scrollLeft = Math.max(0, x - w / 2 + cell / 2);
  }

  /** Its height, cell sizes, ruler ticks and which cells show pictures. */
  function layout(): void {
    const n = count(), p = host.project();
    // While a drawing is dragged past the end the cells keep their size, or it would run away from the finger.
    if (!preview) cell = cellWidth(zoom, n, Math.max(100, scroller.clientWidth - gutter - TAIL));
    const given = heightNow(), { pic: h, row } = rowSizes(given, pictureIn(p), rowsIn(p));
    scroller.style.height = `${given ?? ownHeight()}px`;
    root.style.setProperty('--bp-tl-gutter', `${gutter}px`);
    root.style.setProperty('--bp-tl-lh', `${row}px`);
    root.style.setProperty('--bp-tl-cell', `${cell}px`);
    root.style.setProperty('--bp-tl-cellh', `${h}px`);
    top.style.width = `${n * cell}px`;
    inner.style.width = `${gutter + n * cell + TAIL}px`;
    const pics = cell >= PICTURE_MIN_CELL;
    root.classList.toggle('bp-tl-plain', !pics);
    root.classList.toggle('bp-tl-beside', besideNumber(cell, h, p.width / p.height));
    root.classList.toggle('bp-tl-dense', cell < 10);
    // Ticks every second at the drawing's speed; labels thin out when seconds get narrow.
    const rate = host.fps(), secPx = rate * cell;
    const every = secPx >= 40 ? 1 : secPx >= 16 ? 5 : 10;
    ruler.replaceChildren(band, ...written.map((w) => w.band.root));
    for (let s = 0; s * rate < n; s++) {
      const t = el('span', 'bp-tl-tick' + (s % every === 0 ? ' major' : ''));
      t.style.left = `${s * secPx}px`;
      if (s % every === 0) t.textContent = `${s}s`;
      ruler.appendChild(t);
    }
    placeMarks();
    showSound();
    showLines();
    if (pics) drawThumbs();
  }

  /** The playhead over the frame shown, and the part being looped. */
  function placeMarks(): void {
    playhead.style.transform = `translateX(${gutter + host.current() * cell}px)`;
    const r = host.range();
    band.hidden = !r;
    loop.classList.toggle('on', !!r);
    loop.title = r ? 'Play everything again' : 'Loop just a part';
    if (r) { band.style.left = `${r[0] * cell}px`; band.style.width = `${(r[1] - r[0] + 1) * cell}px`; }
    placeWritings();
  }
  /** Where lines draw themselves: a band for each writing, from its start to its end. */
  function placeWritings(): void {
    const ws = host.writings();
    while (written.length < ws.length) { const b = writingBand(); written.push({ band: b, w: null }); ruler.append(b.root); }
    written.forEach((x, i) => {
      const s = ws[i], el = x.band.root;
      x.w = s?.w ?? null;
      el.hidden = !s;
      if (!s) return;
      const { from, to } = moving?.w === s.w ? moving : s.w;
      el.style.left = `${from * cell}px`; el.style.width = `${(to - from + 1) * cell}px`;
      el.classList.toggle('on', s.on);
      x.band.done((host.current() - from + 1) / (to - from + 1));
    });
  }

  function build(): void {
    const n = count();
    cellRow.replaceChildren();
    cells.length = 0;
    shown.length = 0;
    for (let i = 0; i < n; i++) {
      const c = el('button', 'bp-tl-cell');
      c.type = 'button';
      c.dataset.f = String(i);
      c.setAttribute('aria-label', `Frame ${i + 1}`);
      c.append(el('canvas', 'bp-tl-pic'), el('span', 'bp-tl-tag'), el('span', 'bp-tl-num', String(i + 1)));
      c.addEventListener('click', (e) => { if (e.detail === 0) tapFrame(i); }); // from the keyboard; presses are read below
      cells.push(c);
      cellRow.appendChild(c);
    }
  }

  /** Shows a picture on a canvas, `long` px on its long side at most. */
  const drawInto = (cv: HTMLCanvasElement, t: OffscreenCanvas | null, long = Infinity) => {
    cv.hidden = !t;
    if (!t) return;
    const k = Math.min(1, long / Math.max(t.width, t.height)), g = cv.getContext('2d')!;
    cv.width = Math.max(1, Math.round(t.width * k)); cv.height = Math.max(1, Math.round(t.height * k));
    g.imageSmoothingQuality = 'medium';
    g.drawImage(t, 0, 0, cv.width, cv.height);
  };
  const shown: (OffscreenCanvas | null)[] = []; // the picture each cell shows now: unchanged ones aren't redrawn
  function drawThumbs(): void {
    if (cell >= PICTURE_MIN_CELL) {
      cells.forEach((c, i) => {
        const t = host.thumb(i);
        if (shown[i] === t) return;
        shown[i] = t;
        drawInto(c.firstChild as HTMLCanvasElement, t);
      });
    }
    for (const r of rows.values()) for (const b of r.blocks) drawCel(b);
  }
  const celShown = new WeakMap<HTMLElement, OffscreenCanvas>();
  function drawCel(b: Row['blocks'][number]): void {
    if (!b.items?.length || !b.el.firstChild) return;
    const t = host.cel(b.items);
    if (!t || celShown.get(b.el) === t) return;
    celShown.set(b.el, t);
    drawInto(b.el.firstChild as HTMLCanvasElement, t, 64);
  }

  /** One row for each layer, the top layer first. Rows that show the same thing are left alone. */
  function renderRows(): void {
    const p = shownProject(), n = count();
    const gone = new Set(rows.keys());
    const order: HTMLElement[] = [];
    for (const l of [...p.layers].reverse()) {
      gone.delete(l.id);
      let r = rows.get(l.id);
      if (!r) {
        const rowEl = el('div', 'bp-tl-lrow'), eye = iconButton('eye', 'Hide this layer', 'bp-tl-eye'), name = rowName(eye), track = el('div', 'bp-tl-track');
        rowEl.dataset.id = l.id;
        rowEl.append(name.box, track);
        eye.addEventListener('click', (e) => { if (e.detail === 0) host.showLayer(l.id); }); // from the keyboard; presses are read below
        r = { root: rowEl, eye, name: name.say, track, key: [], blocks: [] };
        rows.set(l.id, r);
      }
      const key = [l.name, l.visible, n, cell, ...(isAnimated(l) ? [l.frames, l.held, l.links] : [l.kind, l.kind === 'sticker' ? l.start : 0, l.kind === 'drawing' ? l.items : 0])];
      if (key.length !== r.key.length || key.some((x, i) => x !== r.key[i])) { r.key = key; fillRow(r, l, n); }
      order.push(r.root);
    }
    for (const id of gone) { rows.get(id)!.root.remove(); rows.delete(id); }
    if (order.length !== layerRows.childElementCount || order.some((x, i) => layerRows.children[i] !== x)) layerRows.replaceChildren(...order);
    const all = order.length + (host.project().sound ? 1 : 0);
    if (rowCount !== all) { rowCount = all; layout(); }
    mark();
  }

  function fillRow(r: Row, l: Layer, n: number): void {
    r.name(l.name);
    setIcon(r.eye, l.visible ? 'eye' : 'eyeoff', l.visible ? 'Hide this layer' : 'Show this layer');
    r.root.classList.toggle('off', !l.visible);
    r.track.style.width = `${n * cell}px`;
    const add_ = (start: number, end: number, cls: string, items: Item[] | null, text = '') => {
      const b = el('div', `bp-tl-block ${cls}`);
      const gap = cell > 6 ? 1 : 0; // before it, and twice that after it
      b.style.left = `${start * cell + gap}px`;
      b.style.width = `${(end - start) * cell - 3 * gap}px`;
      if ((end - start) * cell >= PICTURE_MIN_BLOCK) { // narrower ones are plain, which keeps a long animation light
        const cv = el('canvas', 'bp-tl-cel');
        cv.hidden = true;
        b.append(cv, cls === 'still' ? el('span', 'bp-tl-still', text) : el('span', 'bp-tl-hold'));
      }
      r.track.appendChild(b);
      const rec = { el: b, start, end, items };
      r.blocks.push(rec);
      drawCel(rec);
    };
    r.track.replaceChildren();
    r.blocks = [];
    const copies = new Set(l.kind === 'drawing' ? l.links?.filter((k) => k.from).map((k) => k.f) : []);
    if (isAnimated(l)) for (const run of runsOf(l)) add_(run.start, run.end, `key${run.blank ? ' blank' : ''}${copies.has(run.start) ? ' linked' : ''}${run.end === n ? ' last' : ''}`, run.blank ? null : l.frames[run.start]);
    else if (l.kind === 'drawing') add_(0, n, 'still', l.items, 'Same on every frame');
    else add_(l.kind === 'sticker' ? Math.min(n - 1, l.start ?? 0) : 0, n, 'still', null);
  }

  /** Which layer and drawing you are on. */
  function mark(): void {
    const id = shownProject().activeLayerId, f = host.current();
    const set = (e: HTMLElement, cls: string, on: boolean) => { if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on); };
    const l = shownProject().layers.find((x) => x.id === id), from = l?.kind === 'drawing' ? linksAt(l, f).from : null, along = l?.kind === 'drawing' ? followersOf(l, f) : [];
    for (const [lid, r] of rows) {
      const on = lid === id;
      set(r.root, 'active', on);
      for (const b of r.blocks) { set(b.el, 'sel', on && f >= b.start && f < b.end); set(b.el, 'kin', on && (from !== null || along.length > 0) && (b.start === from || along.includes(b.start) || (f >= b.start && f < b.end))); }
    }
  }

  function refresh(): void {
    const n = count(), cur = host.current(), p = host.project();
    const key = `${n}|${host.fps()}`;
    // Reads of the scroll position come before the changes below, or each frame shown would lay the timeline out twice.
    if (cur !== markedAt && op?.kind !== 'scrub') scrollTo(cur); // while scrubbing it stays put, or the frame under the finger would run off
    markedAt = cur;
    if (key !== builtKey) { builtKey = key; tagged = false; build(); layout(); scrollTo(cur); }
    setIcon(play, host.playing() ? 'pause' : 'play', host.playing() ? 'Pause' : 'Play');
    play.disabled = !host.canPlay();
    for (const b of [...steps, loop, flag]) b.disabled = n < 2;
    if (n < 2 && !marks.hidden) setMarking(false);
    const here = host.tag(cur);
    dots.forEach((b, i) => { const on = FRAME_TAGS[i] === here; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    onion.classList.toggle('on', host.onion());
    onion.setAttribute('aria-pressed', String(host.onion()));
    const act = p.layers.find((l) => l.id === p.activeLayerId);
    keyBtn.disabled = n < 2 || act?.kind !== 'drawing' || (isAnimated(act) ? !isHeld(act, cur) : cur === 0);
    showOnes();
    readout.textContent = `${cur + 1} / ${n}`;
    fps.textContent = `${host.fps()} fps`;
    const long = readout.textContent.length + fps.textContent.length;
    if (long !== wordy) { wordy = long; fitBar(); }
    if (wasOn !== cells[cur]) { wasOn?.classList.remove('on'); wasOn = cells[cur]; wasOn?.classList.add('on'); }
    const tags = p.anim?.tags ?? cells; // `cells`: no tags (its own mark, so switching between the two is noticed)
    if (tags !== tagsOf || !tagged) cells.forEach((c, i) => {
      const tag = host.tag(i);
      if (tag) c.style.setProperty('--bp-tag', TAG_COLORS[tag]);
      else c.style.removeProperty('--bp-tag');
      c.classList.toggle('tagged', !!tag);
    });
    tagsOf = tags; tagged = true;
    placeMarks();
    renderRows();
    showSound();
    showLines();
    if (p.activeLayerId !== seenActive) { seenActive = p.activeLayerId; showRow(seenActive); }
  }
  /** How long this layer's keyframes last, when they all last the same. */
  function showOnes(): void {
    const p = host.project(), l = p.layers.find((x) => x.id === p.activeLayerId), k = l && isAnimated(l) ? evenHold(l) : 0, any = p.layers.some(isAnimated);
    [...ones.children].forEach((b, i) => { b.classList.toggle('on', k === i + 1); (b as HTMLButtonElement).disabled = !any; });
  }
  /** Scrolls a layer's row into view, clear of the frames that stay on top. */
  function showRow(id: string): void {
    const r = rows.get(id)?.root;
    if (!r) return;
    const y = r.offsetTop - head.offsetHeight, room = scroller.clientHeight - head.offsetHeight - r.offsetHeight;
    if (y < scroller.scrollTop) scroller.scrollTop = y;
    else if (y > scroller.scrollTop + room) scroller.scrollTop = y - room;
  }

  /** Screen px -> CSS px of the frames (the timeline is scaled by Button size). */
  const unzoom = () => {
    const r = scroller.getBoundingClientRect();
    return { r, k: r.width > 0 ? scroller.offsetWidth / r.width : 1 };
  };
  /** Where a press is, in frames from the first one (not rounded or clamped). */
  const framesAt = (clientX: number): number => {
    const { r, k } = unzoom();
    return ((clientX - r.left) * k + scroller.scrollLeft - gutter) / cell;
  };
  const clampF = (f: number) => frameAtX(f * cell, cell, count());
  /** Puts the menus' anchor over frame f, at the top edge of the timeline. */
  const anchorAt = (f: number): HTMLElement => {
    const box = root.getBoundingClientRect(), { r, k } = unzoom();
    const x = (r.left - box.left) * k + gutter + (f + 0.5) * cell - scroller.scrollLeft;
    anchor.style.left = `${Math.max(0, Math.min(root.offsetWidth, x))}px`;
    return anchor;
  };
  function tapFrame(f: number): void {
    if (f === host.current() && !host.playing()) host.menu(f, anchorAt(f));
    else host.go(f);
  }
  function tapRow(id: string, f: number, onName: boolean): void {
    const same = host.project().activeLayerId === id;
    if (same && !onName && f === host.current() && !host.playing()) host.drawingMenu(id, f, anchorAt(f));
    else host.pick(id, f);
  }

  // Everything is pressed, dragged and pinched by hand (touch-action: none), so the browser's own pan can't cancel a
  // gesture halfway: a drag scrolls, except on the ruler (scrubs), its loop marks, and the block of the drawing you are
  // on (its end stretches it, the rest moves it). Two fingers pinch to zoom around the frame between them.
  type Op = { id: number; x: number; y: number; moved: boolean; tap?: () => void } & (
    | { kind: 'pan'; left: number; top: number }
    | { kind: 'scrub' }
    | { kind: 'range'; end: 0 | 1 }
    | { kind: 'write'; w: Writing; part: -1 | 1; at: number }
    | { kind: 'edge' | 'slide'; layer: string; start: number; last: number; from: number; base: Project });
  let op: Op | null = null;
  const touches = new Map<number, number>();
  let pinch: { d: number; zoom: number; frame: number; mid: number } | null = null;
  const dropOp = () => {
    op = null;
    if (moving) { moving = null; placeWritings(); }
    if (preview) { preview = null; refresh(); layout(); renderRows(); }
  };
  const scrubAt = (clientX: number) => {
    const { r } = unzoom();
    const f = clampF(framesAt(Math.max(r.left, Math.min(r.right - 1, clientX)))); // past either end: the frame at that end of the view
    if (f !== host.current()) host.go(f);
  };

  scroller.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || host.busy()) return;
    e.preventDefault();
    touches.set(e.pointerId, e.clientX);
    try { scroller.setPointerCapture(e.pointerId); } catch { /* still works while over the timeline */ }
    if (touches.size === 2 && e.pointerType === 'touch') {
      const [a, b] = [...touches.values()];
      const mid = (a + b) / 2;
      dropOp();
      pinch = { d: Math.max(20, Math.abs(a - b)), zoom, frame: framesAt(mid), mid };
      return;
    }
    if (touches.size > 1) return;
    const t = e.target as HTMLElement, at = framesAt(e.clientX);
    const base = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    const pan = (tap?: () => void): Op => ({ ...base, kind: 'pan', left: scroller.scrollLeft, top: scroller.scrollTop, tap });
    if (t.classList.contains('bp-tl-band-h')) { op = { ...base, kind: 'range', end: t === bandA ? 0 : 1 }; return; }
    if (t.classList.contains('bp-wr-h')) {
      const x = written.find((v) => v.band.root.contains(t));
      if (x?.w) { op = { ...base, kind: 'write', w: x.w, part: t.classList.contains('end') ? 1 : -1, at }; return; }
    }
    if (ruler.contains(t)) { op = { ...base, kind: 'scrub' }; scrubAt(e.clientX); return; }
    const c = t.closest<HTMLElement>('.bp-tl-cell');
    if (c) { op = pan(() => tapFrame(+c.dataset.f!)); return; }
    const rowEl = t.closest<HTMLElement>('.bp-tl-lrow');
    if (!rowEl) { op = pan(); return; }
    if (rowEl === soundRow) {
      const f = t.closest('.bp-tl-name') ? host.current() : clampF(at);
      op = pan(() => { if (f === host.current() && !host.playing()) host.soundMenu(f, anchorAt(f)); else host.go(f); });
      return;
    }
    const id = rowEl.dataset.id!, onName = !!t.closest('.bp-tl-name');
    if (t.closest('.bp-tl-eye')) { op = pan(() => host.showLayer(id)); return; }
    const f = onName ? host.current() : clampF(at);
    const tap = () => tapRow(id, f, onName);
    const l = host.project().layers.find((x) => x.id === id);
    const sel = t.closest<HTMLElement>('.bp-tl-block.sel');
    if (sel && l && isAnimated(l) && !host.playing()) {
      const run = runAt(l, host.current());
      host.settle();
      const kind = grabAt((at - run.start) * cell, (run.end - run.start) * cell, run.end === l.frames.length);
      op = { ...base, tap, kind, layer: id, start: run.start, last: run.end - 1, from: at, base: host.project() };
      return;
    }
    op = pan(tap);
  });
  scroller.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, e.clientX);
    const { r, k } = unzoom();
    if (pinch) {
      if (touches.size !== 2) return;
      const [a, b] = [...touches.values()];
      const ratio = Math.max(20, Math.abs(a - b)) / pinch.d;
      setZoom(pinch.zoom + Math.log(ratio) / Math.log(4)); // 4x spread = the whole slider
      scroller.scrollLeft = pinch.frame * cell + gutter - (pinch.mid - r.left) * k; // the frame between the fingers stays there
      return;
    }
    if (!op || op.id !== e.pointerId) return;
    if (op.kind === 'scrub') { scrubAt(e.clientX); return; }
    if (!op.moved && Math.hypot(e.clientX - op.x, e.clientY - op.y) * k <= 8) return;
    op.moved = true;
    if (op.kind === 'pan') {
      scroller.scrollLeft = op.left - (e.clientX - op.x) * k;
      scroller.scrollTop = op.top - (e.clientY - op.y) * k;
      return;
    }
    // Near either end of the view, a drag scrolls along.
    if (e.clientX > r.right - 24) scroller.scrollLeft += 10;
    else if (e.clientX < r.left + gutter / k + 12) scroller.scrollLeft -= 10;
    const at = framesAt(e.clientX);
    if (op.kind === 'range') {
      const cur = host.range();
      if (!cur) return;
      const n = count();
      const next: [number, number] = op.end === 0
        ? [Math.max(0, Math.min(cur[1], Math.round(at))), cur[1]]
        : [cur[0], Math.min(n - 1, Math.max(cur[0], Math.round(at) - 1))];
      if (next[0] !== cur[0] || next[1] !== cur[1]) host.setRange(next);
      return;
    }
    if (op.kind === 'write') {
      const { w, part } = op, by = Math.round(at - op.at);
      const next = { w, from: part < 0 ? Math.max(0, Math.min(w.to, w.from + by)) : w.from, to: part > 0 ? Math.max(w.from, Math.min(MAX_ANIM_FRAMES - 1, w.to + by)) : w.to };
      if (next.from === (moving ?? w).from && next.to === (moving ?? w).to) return;
      moving = next;
      const f = clampF(part < 0 ? next.from : next.to);
      if (f !== host.current()) host.go(f); // shows what is there at that moment
      else placeWritings();
      return;
    }
    if (host.project() !== op.base) { dropOp(); return; }
    const next = op.kind === 'edge' ? moveEdge(op.base, op.layer, op.start, Math.round(at)) : slideRun(op.base, op.layer, op.start, Math.round(at - op.from));
    if (next === (preview ?? op.base)) return;
    preview = next === op.base ? null : next;
    layout();
    renderRows();
  });
  const lift = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    if (pinch) { if (touches.size === 0) pinch = null; return; } // a finger left over after a pinch does nothing
    const o = op;
    if (!o || o.id !== e.pointerId) return;
    if (e.type === 'pointercancel') { dropOp(); return; }
    op = null;
    // Something else changed the drawing meanwhile (a fill landing, an undo): keep that, and drop the drag.
    if ((o.kind === 'edge' || o.kind === 'slide') && o.moved && host.project() !== o.base) { dropOp(); return; }
    if (o.kind === 'write') { const m = moving; moving = null; if (m) host.moveWriting(m.w, m.from, m.to); placeWritings(); return; }
    if (!o.moved) { o.tap?.(); return; }
    if ((o.kind === 'edge' || o.kind === 'slide') && preview) {
      const next = preview;
      preview = null;
      const l = next.layers.find((x) => x.id === o.layer);
      const run = l && isAnimated(l) ? runAt(l, o.kind === 'edge' ? o.start : o.last) : null;
      builtKey = ''; // the frame count may have changed while dragging
      host.edit(next, run ? Math.max(run.start, Math.min(run.end - 1, host.current())) : host.current());
    }
  };
  scroller.addEventListener('pointerup', lift);
  scroller.addEventListener('pointercancel', lift);
  scroller.style.touchAction = 'none';

  let wide = -1;
  const fitNow = () => {
    if (!root.isConnected || !root.offsetWidth) return;
    const w = scroller.clientWidth;
    gutter = w < SLIM ? GUTTER_SLIM : GUTTER;
    root.classList.toggle('bp-tl-slim', w < SLIM);
    fitBar();
    layout();
    if (w === wide) return; // only taller or shorter: the frames stay where they are
    wide = w;
    renderRows(); scrollTo(host.current());
  };
  const ro = new ResizeObserver(fitNow);
  ro.observe(scroller);
  window.addEventListener('resize', fitNow);
  void document.fonts?.ready.then(() => { barKey = ''; fitBar(); }); // the words are as wide as they stay

  return { root, refresh, refreshThumbs: drawThumbs, dispose: () => { ro.disconnect(); window.removeEventListener('resize', fitNow); window.clearTimeout(saveTimer); window.clearTimeout(folding); } };
}
