import { frameCount, isAnimated, nextTagged } from '../model/anim';
import { isHeld, moveEdge, runAt, runsOf, slideRun } from '../model/cels';
import { peakBetween } from '../model/sound';
import type { FrameTag, Item, Layer, Project } from '../model/types';
import { el, safeStorage } from './tools';

export const TAG_COLORS: Record<FrameTag, string> = {
  red: '#e0525a', orange: '#ec8a3a', yellow: '#e6c234', green: '#5aa860', blue: '#4f86d6', purple: '#9a6ad0',
};
export const FRAME_TAGS = Object.keys(TAG_COLORS) as FrameTag[];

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

/** The ruler and the padding around the frame pictures; the smallest layer row. */
const HEAD = 26, ROW = 32;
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
/** The least room for the frames: beside the buttons (as tall as those are) and under them. The most: a share of the screen that still leaves a canvas to draw on (screen px, with the top bar and frame stepper). */
const MIN_H = 114, MIN_H_NARROW = 84, MAX_SHARE = 0.6, KEEP_FREE = 360;
/** What was saved about the height: null = the timeline sizes itself. Pure. */
export function readHeight(raw: string | null): { h: number | null; locked: boolean } {
  try {
    const x = JSON.parse(raw ?? 'null') as { h?: unknown; locked?: unknown } | null;
    const h = typeof x?.h === 'number' && Number.isFinite(x.h) && x.h > 0 ? x.h : null;
    return { h, locked: h !== null && x?.locked === true };
  } catch { return { h: null, locked: false }; }
}

const padlock = (shackle: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="${shackle}"/></svg>`;
const LOCK = padlock('M8 11V8a4 4 0 0 1 8 0v3'), UNLOCK = padlock('M8 11V7a4 4 0 0 1 7.6-1.7');

const FLAG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4"/><path d="M6 4.5h12l-3.2 4L18 12.5H6z" fill="currentColor"/></svg>';

const PICTURE_MIN_BLOCK = 20;
const WAVE_PX = 4096;
/** The layer names' column, and the room after the last frame where its edge can be dragged to add time. */
const GUTTER = 84, TAIL = 40;
/** Narrower than this (its own px), the buttons go above the frames instead of beside them. */
const NARROW = 660;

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
  go(f: number): void;
  /** Tapped a layer's row on frame f: draw on that layer there. */
  pick(layerId: string, f: number): void;
  /** A drawing is about to be dragged: finish anything pending first (a moved selection). */
  settle(): void;
  /** A drawing was moved or stretched: one undo step; `f` is a frame it is on. */
  edit(next: Project, f: number): void;
  togglePlay(): void;
  add(): void;
  /** New frame after this one, copying it. */
  copy(): void;
  /** An empty keyframe here, on the layer you are on. */
  addKey(): void;
  /** On 1s, 2s or 3s: each drawing lasts k frames. */
  exposure(k: number): void;
  /** Tapped the frame you are on: open its menu next to `anchor`. */
  menu(f: number, anchor: HTMLElement): void;
  /** Tapped the drawing you are on: open its menu. */
  drawingMenu(layerId: string, f: number, anchor: HTMLElement): void;
  more(anchor: HTMLElement): void;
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

interface Row { root: HTMLElement; name: HTMLElement; track: HTMLElement; key: unknown[]; blocks: { el: HTMLElement; start: number; end: number; items: Item[] | null }[] }

/**
 * The animation view, docked along the bottom: a seconds ruler (drag to scrub, drag its marks to loop a part), the
 * frames with their pictures, and a row for each layer with its keyframes: ◆ holds its drawing until the next one, ◇ is empty.
 */
export function buildTimeline(host: TimelineHost): Timeline {
  const root = el('div', 'bp-timeline');
  const anchor = el('div', 'bp-tl-anchor'); // menus open above the timeline, over the frame they are about
  const side = el('div', 'bp-tl-side');
  const button = (cls: string, text: string, label: string, fn: () => void) => {
    const b = el('button', cls, text);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    return b;
  };
  const play = button('bp-fbtn bp-play', '▶', 'Play', () => host.togglePlay());
  const add = button('bp-fbtn', '+', 'New frame after this one', () => host.add());
  const dup = button('bp-fbtn bp-dupframe', '⧉', 'New frame, copying this one', () => host.copy());
  const keyBtn = button('bp-fbtn bp-tl-key', '◇', 'Empty keyframe here', () => host.addKey());
  const more = button('bp-fbtn', '⋯', 'Onion skin and speed', () => host.more(more));
  const ones = [1, 2, 3].map((k) => button('bp-fbtn bp-tl-on', `On ${k}`, `On ${k}s: a keyframe every ${k > 1 ? `${k} frames` : 'frame'} on this layer`, () => host.exposure(k)));
  const loop = button('bp-fbtn bp-tl-loop', '⟲', 'Loop just a part', () => {
    if (host.range()) { host.setRange(null); return; }
    const n = count(), f = host.current();
    const l = host.project().layers.find((x) => x.id === host.project().activeLayerId);
    const r = l && isAnimated(l) ? runAt(l, f) : { start: f, end: f + 1 };
    host.setRange(r.end - r.start > 1 && r.end - r.start < n ? [r.start, r.end - 1] : [f, Math.min(n - 1, f + host.fps() - 1)]);
  });
  const leave = button('bp-fbtn bp-tl-leave', '▾', 'Small frame bar', () => host.leave());
  const btns = el('div', 'bp-tl-btns');
  btns.append(play, add, keyBtn, dup, more, ...ones, loop, leave);
  // Marking frames: the colors take the buttons' place, so they can be tapped along while it plays.
  const markPlay = button('bp-fbtn bp-play', '▶', 'Play', () => host.togglePlay());
  const jump = (dir: 1 | -1) => { const f = nextTagged(host.project(), host.current(), dir); if (f === null) host.say('No other marked frame'); else host.go(f); };
  const markPrev = button('bp-fbtn', '⇤', 'Marked frame before', () => jump(-1));
  const markNext = button('bp-fbtn', '⇥', 'Next marked frame', () => jump(1));
  const markDone = button('bp-fbtn', '✓', 'Done marking', () => setMarking(false));
  const markDots = FRAME_TAGS.map((t) => {
    const b = button('bp-fbtn bp-tl-dot', '', `Mark this frame ${t}`, () => { if (!host.busy()) host.mark(t); });
    b.style.setProperty('--bp-tag', TAG_COLORS[t]);
    return b;
  });
  const markBtns = el('div', 'bp-tl-btns');
  markBtns.append(markPlay, ...markDots.slice(0, 3), markPrev, markDone, ...markDots.slice(3), markNext);
  markBtns.hidden = true;
  const flag = button('bp-fbtn bp-tl-lock', '', 'Mark frames with colors', () => setMarking(!!markBtns.hidden));
  flag.innerHTML = FLAG;
  function setMarking(on: boolean): void {
    btns.hidden = on; markBtns.hidden = !on;
    flag.classList.toggle('on', on);
    flag.setAttribute('aria-pressed', String(on));
    if (on) host.say('Tap a color to mark this frame, also while it plays');
  }
  const zoomBox = el('label', 'bp-tl-zoom');
  const zoomIn = el('input', 'bp-range');
  zoomIn.type = 'range'; zoomIn.min = '0'; zoomIn.max = '1'; zoomIn.step = '0.01';
  zoomIn.setAttribute('aria-label', 'Timeline zoom');
  zoomBox.append(el('span', 'bp-tl-zoom-ic', '−'), zoomIn, el('span', 'bp-tl-zoom-ic', '+'));
  const foot = el('div', 'bp-tl-foot');
  const lock = button('bp-fbtn bp-tl-lock', '', 'Lock the timeline height', () => setLocked(!tall.locked));
  foot.append(zoomBox, flag, lock);
  side.append(btns, markBtns, foot);
  const grip = el('div', 'bp-tl-grip'); // the top edge: drag it to make the timeline taller or shorter
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'horizontal');

  const scroller = el('div', 'bp-tl-scroll');
  const inner = el('div', 'bp-tl-inner');
  const head = el('div', 'bp-tl-head');
  const corner = el('div', 'bp-tl-corner');
  const readout = el('b', 'bp-tl-readout'), speed = el('span', 'bp-tl-fps');
  corner.append(readout, speed);
  const ruler = el('div', 'bp-tl-ruler');
  const band = el('div', 'bp-tl-band');
  const bandA = el('div', 'bp-tl-band-h'), bandB = el('div', 'bp-tl-band-h end');
  bandA.title = 'Loop from here'; bandB.title = 'Loop to here';
  band.append(bandA, bandB);
  const cellRow = el('div', 'bp-tl-row');
  const top = el('div', 'bp-tl-top');
  top.append(ruler, cellRow);
  head.append(corner, top);
  const layerRows = el('div', 'bp-tl-layers');
  const playhead = el('div', 'bp-tl-playhead');
  // The sound, under the layers: its waveform, with the frames' colors behind it for marking beats.
  const soundRow = el('div', 'bp-tl-lrow bp-tl-sound'), soundName = el('div', 'bp-tl-name'), wave = el('div', 'bp-tl-track');
  soundRow.append(soundName, wave);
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
    soundName.textContent = `♪ ${s.name}`;
    soundName.title = s.name;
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
    const n = count(), key = [n, cell, host.project().anim?.tags];
    if (key.every((x, i) => x === linesKey[i])) return;
    linesKey = key;
    lines.replaceChildren();
    for (let f = 0; f < n; f++) {
      const t = host.tag(f);
      if (!t) continue;
      const m = el('div', 'bp-tl-line');
      m.style.left = `${GUTTER + f * cell}px`; m.style.width = `${cell}px`; m.style.background = TAG_COLORS[t];
      lines.appendChild(m);
    }
  }
  inner.append(head, layerRows, soundRow, lines, playhead);
  scroller.appendChild(inner);
  root.append(anchor, grip, side, scroller);

  let tall = readHeight(safeStorage()?.getItem(HEIGHT_KEY) ?? null);
  const saveHeight = () => { try { safeStorage()?.setItem(HEIGHT_KEY, JSON.stringify(tall)); } catch { /* not remembered */ } };
  /** The height wanted, as far as this screen has room for it. */
  function heightNow(): number | null {
    if (tall.h === null) return null;
    const narrow = root.classList.contains('narrow'), r = root.getBoundingClientRect();
    const k = r.width > 0 ? root.offsetWidth / r.width : 1;
    const screen = root.parentElement?.clientHeight ?? 0;
    const most = Math.min(screen * MAX_SHARE, screen - KEEP_FREE) * k - (narrow ? side.offsetHeight : 0);
    const least = narrow ? MIN_H_NARROW : MIN_H;
    return Math.round(Math.max(least, Math.min(screen > 0 ? most : tall.h, tall.h)));
  }
  function applyHeight(): void {
    const h = heightNow();
    scroller.style.height = h === null ? '' : `${h}px`;
    scroller.style.maxHeight = h === null ? '' : 'none';
    layout();
  }
  function showLock(): void {
    lock.innerHTML = tall.locked ? LOCK : UNLOCK;
    lock.classList.toggle('on', tall.locked);
    lock.setAttribute('aria-pressed', String(tall.locked));
    grip.classList.toggle('locked', tall.locked);
    grip.title = tall.locked ? 'The timeline height is locked' : 'Drag to change the height; double-tap for the usual one';
  }
  /** Locked: the height stays exactly as it is now, whatever is zoomed, added or dragged. */
  function setLocked(on: boolean): void {
    if (host.busy()) return;
    tall = { h: on || tall.h !== null ? tall.h ?? scroller.offsetHeight : null, locked: on };
    saveHeight(); showLock(); applyHeight();
    host.say(on ? 'Timeline height locked' : 'Timeline height unlocked: drag its top edge');
  }
  let pull: { id: number; y: number; h: number; moved: boolean } | null = null, gripTap = 0;
  grip.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || pull || host.busy()) return;
    e.preventDefault();
    pull = { id: e.pointerId, y: e.clientY, h: scroller.offsetHeight, moved: false };
    try { grip.setPointerCapture(e.pointerId); } catch { /* still works while over it */ }
  });
  grip.addEventListener('pointermove', (e) => {
    if (!pull || pull.id !== e.pointerId) return;
    const d = pull.y - e.clientY;
    if (!pull.moved && Math.abs(d) < 5) return;
    if (tall.locked) { if (!pull.moved) host.say('Timeline height is locked'); pull.moved = true; return; }
    pull.moved = true;
    const r = root.getBoundingClientRect();
    tall = { h: Math.max(1, pull.h + d * (r.width > 0 ? root.offsetWidth / r.width : 1)), locked: false };
    applyHeight();
  });
  const drop = (e: PointerEvent) => {
    if (!pull || pull.id !== e.pointerId) return;
    const { moved } = pull;
    pull = null;
    if (tall.locked) return;
    if (moved) { tall.h = heightNow(); saveHeight(); gripTap = 0; return; } // what is kept is what is seen, not how far past the end it was dragged
    if (e.type === 'pointerup' && e.timeStamp - gripTap < 350) { gripTap = 0; tall = { h: null, locked: false }; saveHeight(); applyHeight(); return; }
    gripTap = e.timeStamp;
  };
  grip.addEventListener('pointerup', drop);
  grip.addEventListener('pointercancel', drop);

  let zoom = Math.max(0, Math.min(1, Number(safeStorage()?.getItem(ZOOM_KEY) ?? 0.55) || 0));
  zoomIn.value = String(zoom);
  let cell = 40;
  let builtKey = '';
  let saveTimer = 0;
  let preview: Project | null = null; // a drawing being dragged: the rows show where it would land
  const shownProject = () => preview ?? host.project();
  const count = () => frameCount(shownProject());
  const cells: HTMLButtonElement[] = [];
  let rowCount = 0, markedAt = -1, seenActive = '', tagsOf: unknown = null, wasOn: HTMLElement | undefined;
  let tagged = false; // the cells wear their tags
  const rows = new Map<string, Row>();

  const setZoom = (z: number) => {
    zoom = Math.max(0, Math.min(1, z));
    zoomIn.value = String(zoom);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { try { safeStorage()?.setItem(ZOOM_KEY, String(zoom)); } catch { /* not remembered */ } }, 400);
    layout();
    renderRows();
    scrollTo(host.current());
  };
  zoomIn.addEventListener('input', () => setZoom(+zoomIn.value));

  function scrollTo(f: number): void {
    const x = f * cell, w = scroller.clientWidth - GUTTER;
    if (x < scroller.scrollLeft || x + cell > scroller.scrollLeft + w) scroller.scrollLeft = Math.max(0, x - w / 2 + cell / 2);
  }

  /** Cell sizes, ruler ticks and which cells show pictures. */
  function layout(): void {
    const n = count(), p = host.project();
    // While a drawing is dragged past the end the cells keep their size, or it would run away from the finger.
    if (!preview) cell = cellWidth(zoom, n, Math.max(100, scroller.clientWidth - GUTTER - TAIL));
    const { pic: h, row } = rowSizes(heightNow(), cell / Math.max(0.5, p.width / p.height), p.layers.length + (p.sound ? 1 : 0));
    root.style.setProperty('--bp-tl-lh', `${row}px`);
    root.style.setProperty('--bp-tl-cell', `${cell}px`);
    root.style.setProperty('--bp-tl-cellh', `${h}px`);
    top.style.width = `${n * cell}px`;
    inner.style.width = `${GUTTER + n * cell + TAIL}px`;
    const pics = cell >= PICTURE_MIN_CELL;
    root.classList.toggle('bp-tl-plain', !pics);
    // Ticks every second at the drawing's speed; labels thin out when seconds get narrow.
    const fps = host.fps();
    const secPx = fps * cell;
    const every = secPx >= 40 ? 1 : secPx >= 16 ? 5 : 10;
    ruler.replaceChildren(band);
    for (let s = 0; s * fps < n; s++) {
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
    playhead.style.transform = `translateX(${GUTTER + host.current() * cell}px)`;
    const r = host.range();
    band.hidden = !r;
    loop.classList.toggle('on', !!r);
    loop.title = r ? 'Play everything again' : 'Loop just a part';
    if (r) { band.style.left = `${r[0] * cell}px`; band.style.width = `${(r[1] - r[0] + 1) * cell}px`; }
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

  const drawInto = (cv: HTMLCanvasElement, t: OffscreenCanvas | null) => {
    cv.hidden = !t;
    if (!t) return;
    cv.width = t.width; cv.height = t.height;
    cv.getContext('2d')!.drawImage(t, 0, 0);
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
    drawInto(b.el.firstChild as HTMLCanvasElement, t);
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
        const rowEl = el('div', 'bp-tl-lrow'), name = el('div', 'bp-tl-name'), track = el('div', 'bp-tl-track');
        rowEl.dataset.id = l.id;
        rowEl.append(name, track);
        r = { root: rowEl, name, track, key: [], blocks: [] };
        rows.set(l.id, r);
      }
      const key = [l.name, l.visible, n, cell, ...(isAnimated(l) ? [l.frames, l.held] : [l.kind, l.kind === 'sticker' ? l.start : 0, l.kind === 'drawing' ? l.items : 0])];
      if (key.length !== r.key.length || key.some((x, i) => x !== r.key[i])) { r.key = key; fillRow(r, l, n); }
      order.push(r.root);
    }
    for (const id of gone) { rows.get(id)!.root.remove(); rows.delete(id); }
    if (order.length !== layerRows.childElementCount || order.some((x, i) => layerRows.children[i] !== x)) layerRows.replaceChildren(...order);
    const all = order.length + (host.project().sound ? 1 : 0);
    if (rowCount !== all) { rowCount = all; root.style.setProperty('--bp-tl-rows', String(rowCount)); if (tall.h !== null) layout(); }
    mark();
  }

  function fillRow(r: Row, l: Layer, n: number): void {
    r.name.textContent = l.name;
    r.name.title = l.name;
    r.root.classList.toggle('off', !l.visible);
    r.track.style.width = `${n * cell}px`;
    const add_ = (start: number, end: number, cls: string, items: Item[] | null, text = '') => {
      const b = el('div', `bp-tl-block ${cls}`);
      b.style.left = `${start * cell}px`;
      b.style.width = `${(end - start) * cell - (cell > 6 ? 2 : 0)}px`;
      if ((end - start) * cell >= PICTURE_MIN_BLOCK) { // narrower ones are plain, which keeps a long animation light
        const cv = el('canvas', 'bp-tl-cel');
        cv.hidden = true;
        b.append(cv, text ? el('span', 'bp-tl-still', text) : el('span', 'bp-tl-hold'));
      }
      r.track.appendChild(b);
      const rec = { el: b, start, end, items };
      r.blocks.push(rec);
      drawCel(rec);
    };
    r.track.replaceChildren();
    r.blocks = [];
    if (isAnimated(l)) for (const run of runsOf(l)) add_(run.start, run.end, `key${run.blank ? ' blank' : ''}${run.end === n ? ' last' : ''}`, run.blank ? null : l.frames[run.start]);
    else if (l.kind === 'sticker') add_(Math.min(n - 1, l.start ?? 0), n, 'still', null, 'Sticker');
    else if (l.kind === 'drawing') add_(0, n, 'still', l.items, 'Same on every frame');
    else add_(0, n, 'still', null, l.kind === 'video' ? 'Video' : 'Picture');
  }

  /** Which layer and drawing you are on. */
  function mark(): void {
    const id = shownProject().activeLayerId, f = host.current();
    const set = (e: HTMLElement, cls: string, on: boolean) => { if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on); };
    for (const [lid, r] of rows) {
      const on = lid === id;
      set(r.root, 'active', on);
      for (const b of r.blocks) set(b.el, 'sel', on && f >= b.start && f < b.end);
    }
  }

  function refresh(): void {
    const n = count(), cur = host.current(), p = host.project();
    const key = `${n}|${host.fps()}`;
    // Reads of the scroll position come before the changes below, or each frame shown would lay the timeline out twice.
    if (cur !== markedAt && op?.kind !== 'scrub') scrollTo(cur); // while scrubbing it stays put, or the frame under the finger would run off
    markedAt = cur;
    if (key !== builtKey) { builtKey = key; tagged = false; build(); layout(); scrollTo(cur); }
    play.textContent = host.playing() ? '❚❚' : '▶';
    play.title = host.playing() ? 'Pause' : 'Play';
    play.disabled = markPlay.disabled = !host.canPlay();
    markPlay.textContent = play.textContent; markPlay.title = play.title;
    flag.disabled = n < 2;
    if (n < 2 && !markBtns.hidden) setMarking(false);
    const here = host.tag(cur);
    markDots.forEach((b, i) => { const on = FRAME_TAGS[i] === here; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    loop.disabled = n < 2;
    const act = p.layers.find((l) => l.id === p.activeLayerId);
    keyBtn.disabled = n < 2 || act?.kind !== 'drawing' || (isAnimated(act) ? !isHeld(act, cur) : cur === 0);
    for (const b of ones) b.disabled = !p.layers.some(isAnimated);
    readout.textContent = `${cur + 1} / ${n}`;
    speed.textContent = `${host.fps()} fps`;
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
    return ((clientX - r.left) * k + scroller.scrollLeft - GUTTER) / cell;
  };
  const clampF = (f: number) => frameAtX(f * cell, cell, count());
  /** Puts the menus' anchor over frame f, at the top edge of the timeline. */
  const anchorAt = (f: number): HTMLElement => {
    const box = root.getBoundingClientRect(), { r, k } = unzoom();
    const x = (r.left - box.left) * k + GUTTER + (f + 0.5) * cell - scroller.scrollLeft;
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
    | { kind: 'edge' | 'slide'; layer: string; start: number; last: number; from: number; base: Project });
  let op: Op | null = null;
  const touches = new Map<number, number>();
  let pinch: { d: number; zoom: number; frame: number; mid: number } | null = null;
  const dropOp = () => {
    op = null;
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
      scroller.scrollLeft = pinch.frame * cell + GUTTER - (pinch.mid - r.left) * k; // the frame between the fingers stays there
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
    else if (e.clientX < r.left + GUTTER / k + 12) scroller.scrollLeft -= 10;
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
    root.classList.toggle('narrow', root.offsetWidth < NARROW);
    applyHeight();
    if (scroller.clientWidth === wide) return; // only taller or shorter: the frames stay where they are
    wide = scroller.clientWidth;
    renderRows(); scrollTo(host.current());
  };
  const ro = new ResizeObserver(fitNow);
  ro.observe(scroller);
  window.addEventListener('resize', fitNow);
  showLock();

  return { root, refresh, refreshThumbs: drawThumbs, dispose: () => { ro.disconnect(); window.removeEventListener('resize', fitNow); window.clearTimeout(saveTimer); } };
}
