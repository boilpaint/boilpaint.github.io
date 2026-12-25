import { expandStickers } from '../model/sticker';
import { paintLayers, sharedSize } from '../storage/thumb';
import { frameCount, isAnimated, layerHasContent } from '../model/anim';
import { fxWords } from '../model/looks';
import { addDrawingLayer, duplicateLayer, getLayer, mergeDown, mergeDownBlocker, moveLayer, removeLayer, updateLayer } from '../model/project';
import { isPicture, MAX_VIDEOS, type Item, type Layer, type LayerFx, type Project } from '../model/types';
import { videosIn } from '../model/video';
import type { AssetCache } from '../render/brushes';
import { looksReady, paintLayerLooks, withoutLooks } from '../render/small';
import { chips, dropMenu, el, fold, heading, iconButton, labelled, menuItem, segment, slider, wordButton } from './dom';
import { effectsList, type EffectsCtx } from './effects';
import type { Popover } from './popover';
import { BOIL_LABELS, BOIL_TYPES, MAX_STRENGTH } from './tools';

export const MAX_LAYERS = 20;

export interface LayersCtx extends EffectsCtx {
  popover: Popover;
  assets: AssetCache;
  /** The small picture of a drawing; null while it isn't painted (then it will be, and the panel gets a refresh). */
  picture(items: Item[]): OffscreenCanvas | null;
  /** Make a layer the active one (a project change, but not an undo step). */
  activate(id: string): void;
  /** Animate a drawing layer (its drawing goes on every frame) or make it still (it keeps the frame shown). */
  setAnimated(id: string, on: boolean): void;
  /** The next line drawn on the canvas becomes this sticker's path (not ink). */
  drawPath(id: string): void;
}

const THUMB = 54; // 30 on the page, sharp on a tablet
export const ROW = 42; // a layer's row and the gap under it
const SLOP = 6; // a tap that slips a little is still a tap
const FADE = 28; // the list fades out over this much where more follows

// Thumbnails are cached per content (items array / bitmap), so opacity or name edits never redraw them.
const thumbCache = new WeakMap<object, OffscreenCanvas>();
const changedCache = new WeakMap<LayerFx, { from: OffscreenCanvas; to: OffscreenCanvas }>();

/** A layer's thumbnail with its effects, as on the first frame; null while they can't be painted yet. */
function changedThumb(p: Project, l: Layer, plain: OffscreenCanvas): OffscreenCanvas | null {
  const hit = changedCache.get(l.fx!);
  if (hit?.from === plain) return hit.to;
  if (!looksReady({ ...p, layers: [{ ...l, visible: true, opacity: 1 }] })) return null;
  const c = new OffscreenCanvas(plain.width, plain.height), g = c.getContext('2d')!;
  g.drawImage(plain, 0, 0);
  paintLayerLooks(g, l, THUMB / Math.max(p.width, p.height), { k: THUMB / 1920 });
  changedCache.set(l.fx!, { from: plain, to: c });
  return c;
}

/** A layer's thumbnail without its effects; null while it can't be painted. */
function thumbnail(p: Project, l: Layer, ctx: LayersCtx): OffscreenCanvas | null {
  // Drawing layers key on their items; image layers on the layer itself (transform and size matter, bitmaps are shared by duplicates).
  const key: object = l.kind === 'drawing' ? l.items : l, s = THUMB / Math.max(p.width, p.height);
  const w = Math.max(1, Math.round(p.width * s)), h = Math.max(1, Math.round(p.height * s)), hit = thumbCache.get(key);
  if (hit && hit.width === w && hit.height === h) return hit;
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'medium';
  if (l.kind === 'drawing') {
    const pic = l.items.length ? ctx.picture(l.items) : c;
    if (!pic) return null;
    if (pic !== c) g.drawImage(pic, 0, 0, w, h);
  } else if (l.kind === 'sticker') {
    const own = expandStickers({ ...p, layers: [{ ...l, start: undefined, path: undefined, fx: undefined }] }, 0), ready = looksReady(own), at = sharedSize(p);
    const big = new OffscreenCanvas(at.w, at.h);
    paintLayers(big.getContext('2d')!, ready ? own : withoutLooks(own), at.k, at.w, at.h, ctx.assets, true);
    g.drawImage(big, 0, 0, w, h);
    if (!ready) return c; // drawn again when the list is
  } else {
    const pic = ctx.assets.get(l.asset), [a, b, cc, d, e, f] = l.transform;
    if (!pic) return null;
    g.setTransform(a * s, b * s, cc * s, d * s, e * s, f * s);
    g.drawImage(pic, 0, 0, l.w, l.h);
  }
  thumbCache.set(key, c);
  return c;
}

const PICTURE_ONLY: readonly string[] = ['items', 'held', 'asset'];
/** Whether two layers look alike in the list and its settings, but for their pictures. */
function sameRow(a: Layer, b: Layer): boolean {
  if (a === b) return true;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => x[k] === y[k] || PICTURE_ONLY.includes(k) || (k === 'frames' && a.kind === 'drawing' && !!x[k] && !!y[k]));
}
/** Whether two states of a project look alike in the panel, but for the layers' pictures: what a stroke or another frame changes. Pure. */
export function samePanel(a: Project, b: Project): boolean {
  if (a === b) return true;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  return a.layers.length === b.layers.length && a.layers.every((l, i) => sameRow(l, b.layers[i]))
    && [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => x[k] === y[k] || k === 'layers' || k === 'updatedAt');
}

/** Where a layer dragged `by` px from its place in a list of n stands (never past the ends), and the place it would take. */
export function dragged(from: number, by: number, n: number): { y: number; to: number } {
  const y = Math.max(-from * ROW, Math.min((n - 1 - from) * ROW, by)) || 0;
  return { y, to: from + Math.round(y / ROW) };
}

/** A small button with words. */
function button(text: string, label = text, cls = ''): HTMLButtonElement {
  const b = el('button', `bp-btn small fill ${cls}`.trim(), text);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}

/** Opens the panel; the returned function re-reads the project (call it when the project changes from outside). */
export function openLayersPanel(anchor: HTMLElement, ctx: LayersCtx, side: 'below' | 'left' | 'right' = 'below', under?: HTMLElement): () => void {
  const { acts, parts, refresh } = buildLayersPanel(ctx), box = el('div', 'bp-panel bp-layers'), top = el('div', 'bp-lay-top');
  top.append(heading('Layers'), acts);
  box.append(top, ...parts);
  ctx.popover.open(anchor, box, side, () => ctx.preview(null), under);
  return refresh;
}

export interface LayersPanel {
  /** "+ Layer" and what else can be done with the layer you are on: they stand by the heading. */
  acts: HTMLElement;
  /** The list, and under it the settings of the layer you are on. */
  parts: HTMLElement[];
  /** Redraws it after the project changed elsewhere. */
  refresh(): void;
}

let effectOpen = false; // still so when the panel opens again

export function buildLayersPanel(ctx: LayersCtx): LayersPanel {
  const list = el('div', 'bp-lay-list bp-scroll'), settings = el('div', 'bp-lay-set');
  const acts = el('div', 'bp-lay-acts'), add = wordButton('plus', 'Layer', 'Add drawing layer', 'small'), more = iconButton('more', 'Duplicate, merge or delete this layer', 'bp-btn small');
  acts.append(add, more);
  const effect = fold('Effect', '', 'fill'), effects = effectsList(ctx);
  effect.body.append(effects.root);
  let shown = (effect.root.open = effectOpen);
  effect.root.addEventListener('toggle', () => {
    if (effect.root.open === shown) return;
    shown = effectOpen = effect.root.open;
    if (shown) toTop(effect.root); // there is a lot in it
  });
  let renaming: string | null = null, last = '';
  let built: Project | null = null, builtFrame = 0; // what the rows and settings were made for
  const pics = new Map<string, HTMLCanvasElement>(), had = new Map<string, OffscreenCanvas>(); // by layer: its place in the list, and the picture it had last
  const on = new WeakMap<HTMLCanvasElement, OffscreenCanvas>(); // the picture on each

  /** One undo step. The project's owner calls refresh() after it; when nothing changed, it is drawn again here. */
  const edit = (fn: (p: Project) => Project) => { const p = ctx.project(), next = fn(p); if (next === p) render(); else ctx.commit(next); };
  const active = () => { const p = ctx.project(); return getLayer(p, p.activeLayerId); };

  function render(): void {
    const p = ctx.project(), l = active();
    built = p; builtFrame = ctx.frame();
    pics.clear();
    list.style.setProperty('--n', String(p.layers.length));
    list.replaceChildren(...p.layers.map((x) => layerRow(p, x)).reverse());
    if (l && l.id !== last) { last = l.id; requestAnimationFrame(() => reveal(p.layers.length - 1 - p.layers.indexOf(l))); } // (it may not be on the page yet)
    add.disabled = p.layers.length >= MAX_LAYERS;
    add.title = add.disabled ? `Layer limit reached (${MAX_LAYERS})` : 'Add drawing layer';
    effect.say(fxWords(l?.fx));
    effects.show(l);
    settings.replaceChildren(...(l ? layerSettings(p, l) : []));
  }
  function refresh(): void {
    if (!list.isConnected || renaming) return;
    const p = ctx.project();
    if (!built || !samePanel(built, p) || (ctx.frame() !== builtFrame && active()?.fx?.list.length)) { render(); return; } // (effects can be set frame by frame)
    built = p; builtFrame = ctx.frame();
    for (const l of p.layers) drawPic(p, l);
  }
  /** Shows a layer's picture in its row. Until a new one is painted, the one it had stays. */
  function drawPic(p: Project, l: Layer, wait = true): void {
    const at = pics.get(l.id);
    if (!at) return;
    const put = (c: OffscreenCanvas): void => {
      had.set(l.id, c);
      if (on.get(at) === c) return;
      on.set(at, c);
      const g = at.getContext('2d')!;
      g.clearRect(0, 0, THUMB, THUMB);
      g.drawImage(c, (THUMB - c.width) / 2, (THUMB - c.height) / 2);
    };
    const again = (w: boolean): void => { const q = ctx.project(), now = getLayer(q, l.id); if (at.isConnected && now) drawPic(q, now, w); };
    const plain = thumbnail(p, l, ctx), old = had.get(l.id);
    if (!plain) {
      if (old) put(old);
      if (isPicture(l) && wait) void ctx.assets.ensure?.([l.asset]).then(() => again(false)); // a video's picture on this frame
      return;
    }
    const c = l.fx ? changedThumb(p, l, plain) : plain;
    put(c ?? plain);
    if (!c) window.setTimeout(() => again(true), 300); // its effects are being made ready
  }
  /** Row i, counted from the top, comes into view, clear of the fade (only the list scrolls). */
  function reveal(i: number): void {
    const top = i * ROW, room = list.clientHeight - FADE;
    if (top < list.scrollTop) list.scrollTop = top; else if (top + ROW > list.scrollTop + room) list.scrollTop = top + ROW - room;
  }
  function toTop(e: HTMLElement): void {
    const box = e.closest<HTMLElement>('.bp-side-body, .bp-popover');
    if (box) box.scrollTop += (e.getBoundingClientRect().top - box.getBoundingClientRect().top) / zoomOf(e);
  }

  function layerRow(p: Project, l: Layer): HTMLElement {
    const on = l.id === p.activeLayerId;
    const row = el('div', 'bp-lay' + (on ? ' on' : '') + (l.visible ? '' : ' off'));

    const pic = el('canvas', 'bp-lay-pic');
    pic.width = THUMB; pic.height = THUMB;
    pic.title = 'Drag to move this layer up or down';
    pics.set(l.id, pic);
    drawPic(p, l);
    pic.addEventListener('pointerdown', (e) => startDrag(e, row, l.id));

    const eye = iconButton(l.visible ? 'eye' : 'eyeoff', l.visible ? 'Hide layer' : 'Show layer', 'bp-btn small');
    eye.addEventListener('click', (e) => { e.stopPropagation(); edit((q) => updateLayer(q, l.id, { visible: !l.visible })); });

    row.append(eye, pic, renaming === l.id ? nameField(l) : nameOf(l, on), el('span', 'bp-lay-pct', `${Math.round(l.opacity * 100)}%`));
    row.addEventListener('click', () => {
      if (l.id === ctx.project().activeLayerId) return;
      ctx.activate(l.id);
      render();
    });
    return row;
  }

  function nameOf(l: Layer, on: boolean): HTMLElement {
    const name = el('span', 'bp-lay-name', l.name);
    if (on) {
      name.title = 'Tap to rename';
      name.addEventListener('click', () => { renaming = l.id; render(); });
    }
    return name;
  }
  function nameField(l: Layer): HTMLElement {
    const input = el('input', 'bp-text');
    input.type = 'text'; input.value = l.name; input.maxLength = 40;
    input.setAttribute('aria-label', 'Layer name');
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      renaming = null;
      const v = input.value.trim();
      if (save && v && v !== l.name) edit((q) => updateLayer(q, l.id, { name: v }));
      else render();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    queueMicrotask(() => { input.focus(); input.select(); });
    return input;
  }

  /** A layer goes by its picture: a tap picks it like the rest of the row, a drag moves it up or down. */
  function startDrag(e: PointerEvent, row: HTMLElement, id: string): void {
    if (e.button > 0) return;
    const pic = e.currentTarget as HTMLElement, rows = [...list.children] as HTMLElement[], from = rows.indexOf(row), z = zoomOf(list);
    const y0 = e.clientY, scroll0 = list.scrollTop, end0 = list.scrollHeight - list.clientHeight;
    let y = y0, to = from, raf = 0, last = 0;
    pic.setPointerCapture(e.pointerId);
    const update = () => {
      const at = dragged(from, (y - y0) / z + list.scrollTop - scroll0, rows.length);
      row.style.transform = `translateY(${at.y}px)`;
      to = at.to;
      rows.forEach((r, i) => { if (r !== row) r.style.transform = from < to && i > from && i <= to ? `translateY(${-ROW}px)` : from > to && i >= to && i < from ? `translateY(${ROW}px)` : ''; });
    };
    /** Near an end of the list it scrolls, as fast on a slow tablet as on a quick one. */
    const tick = (now: number) => {
      const r = list.getBoundingClientRect(), edge = 24 * z, past = y < r.top + edge ? y - r.top - edge : y > r.bottom - edge ? y - r.bottom + edge : 0;
      if (past && last) { list.scrollTop = Math.min(end0, list.scrollTop + (Math.max(-14, Math.min(14, past / 3)) * 60 * Math.min(100, now - last)) / 1000); update(); }
      last = now;
      raf = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      y = ev.clientY;
      if (!raf) {
        if (Math.abs(y - y0) < SLOP) return;
        row.classList.add('dragging');
        raf = requestAnimationFrame(tick);
      }
      update();
    };
    const end = (ev: PointerEvent) => {
      pic.removeEventListener('pointermove', move);
      pic.removeEventListener('pointerup', end);
      pic.removeEventListener('pointercancel', end);
      if (!raf) return;
      cancelAnimationFrame(raf);
      if (ev.type === 'pointercancel' || to === from) render();
      else edit((q) => moveLayer(q, id, rows.length - 1 - to)); // the list is top-first, the project is bottom-first
    };
    pic.addEventListener('pointermove', move);
    pic.addEventListener('pointerup', end);
    pic.addEventListener('pointercancel', end);
  }

  // ---------- the settings of the layer you are on ----------

  /** A bar that shows its change at once and keeps it (one undo step) when it is let go. */
  function bar(label: string, min: number, max: number, value: number, text: (v: number) => string, change: (p: Project, v: number) => Project): HTMLElement {
    const s = slider(label, min, max, value, (v) => ctx.preview(change(ctx.project(), v)), text);
    s.input.addEventListener('change', () => edit((q) => change(q, +s.input.value)));
    return s.row;
  }

  function layerSettings(p: Project, l: Layer): HTMLElement[] {
    const n = frameCount(p), out: HTMLElement[] = [];
    if (l.kind === 'video') out.push(el('p', 'bp-note', l.smooth ? 'A video, at full speed' : `A video of ${new Set(l.frames).size} frames`));
    out.push(bar('Opacity', 0, 100, Math.round(l.opacity * 100), (v) => `${v}%`, (q, v) => updateLayer(q, l.id, { opacity: v / 100 })), effect.root);
    if (l.kind === 'drawing') {
      const speeds = { same: 'Same', half: 'Half', quarter: 'Quarter', still: 'Still' } as const;
      out.push(labelled('Boil', segment<keyof typeof speeds>(['same', 'half', 'quarter', 'still'], speeds, l.boilSpeed ?? 'same',
        (v) => edit((q) => updateLayer(q, l.id, { boilSpeed: v === 'same' ? undefined : v })), 'small')));
      if (n > 1) {
        out.push(labelled('Frames', segment<'anim' | 'still'>(['anim', 'still'], { anim: 'Animated', still: 'Same on all' }, isAnimated(l) ? 'anim' : 'still',
          (v) => { if ((v === 'anim') !== isAnimated(l)) ctx.setAnimated(l.id, v === 'anim'); }, 'small')));
      }
    } else if (l.kind === 'sticker') {
      if (n < 2) return [...out, el('p', 'bp-note', 'Add frames to make this sticker appear later or move along a path.')];
      out.push(bar('Appears on frame', 1, n, Math.min(n, (l.start ?? 0) + 1), String, (q, v) => updateLayer(q, l.id, { start: v > 1 ? v - 1 : undefined })));
      const ways = el('div', 'bp-lay-ways'), draw = button(l.path ? 'Draw a new one' : 'Draw it', 'Draw the line it moves along'), path = l.path;
      draw.addEventListener('click', () => ctx.drawPath(l.id));
      ways.append(draw);
      if (path) {
        const off = button('Remove', 'Stop moving along the path'), most = Math.max(2, n - (l.start ?? 0));
        off.addEventListener('click', () => edit((q) => updateLayer(q, l.id, { path: undefined })));
        ways.append(off);
        out.push(labelled('Path', ways), bar('Takes (frames)', 2, most, Math.min(most, path.frames), String, (q, v) => updateLayer(q, l.id, { path: { ...path, frames: v } })));
      } else out.push(labelled('Path', ways), el('p', 'bp-note', 'Draw a line on the canvas: the sticker follows its shape, one step per frame, from where it is now.'));
    } else {
      const strength = bar('Strength', 0, MAX_STRENGTH, l.boil.strength, String, (q, v) => updateLayer(q, l.id, { boil: { ...l.boil, strength: v } }));
      strength.classList.toggle('off', l.boil.type === 'none');
      out.push(el('div', 'bp-sub', 'Boil'), chips(BOIL_TYPES, BOIL_LABELS, l.boil.type, (type) => edit((q) => updateLayer(q, l.id, { boil: { ...l.boil, type } })), 'four'), strength,
        // 1 is off; 2..32 is the number of tone levels
        bar('Posterize', 1, 32, l.posterize || 1, (v) => (v < 2 ? 'Off' : String(v)), (q, v) => updateLayer(q, l.id, { posterize: v < 2 ? 0 : v })));
    }
    return out;
  }

  // ---------- what can be done with it ----------

  add.addEventListener('click', () => edit((q) => addDrawingLayer(q)));
  more.addEventListener('click', () => dropMenu(acts, more, (menu, close) => {
    const p = ctx.project(), l = active();
    if (!l) return;
    /** A line of the menu; `why`: what it can't be used for now. */
    const item = (icon: Parameters<typeof menuItem>[0], label: string, why: string | null, fn: () => void): HTMLButtonElement => {
      const b = menuItem(icon, label, fn);
      b.disabled = !!why;
      menu.append(b);
      if (why) menu.append(el('p', 'bp-note bp-mi-why', why));
      return b;
    };
    const change = (fn: (p: Project) => Project) => () => { close(); edit(fn); };
    item('copy', 'Duplicate', p.layers.length >= MAX_LAYERS ? `At most ${MAX_LAYERS} layers` : l.kind === 'video' && videosIn(p).length >= MAX_VIDEOS ? `At most ${MAX_VIDEOS} videos` : null, change((q) => duplicateLayer(q, l.id)));
    item('merge', 'Merge down', mergeDownBlocker(p, l.id), change((q) => mergeDown(q, l.id)));
    item('trash', 'Delete', p.layers.length <= 1 ? 'A drawing has at least one layer' : null, () => {
      const drop = change((q) => removeLayer(q, l.id));
      if (!layerHasContent(l)) { drop(); return; }
      const ask = el('div', 'bp-lay-ask'), yes = button('Yes', 'Yes, delete it', 'danger'), no = button('No', 'No, keep it');
      yes.addEventListener('click', drop);
      no.addEventListener('click', close);
      ask.append(el('span', '', 'Delete layer?'), yes, no);
      menu.replaceChildren(ask);
    }).classList.add('danger');
  }));

  render();
  return { acts, parts: [list, settings], refresh };
}

/** How much bigger than its own lengths something is on the page (the buttons' size). */
const zoomOf = (e: HTMLElement): number => e.getBoundingClientRect().width / e.offsetWidth || 1;
