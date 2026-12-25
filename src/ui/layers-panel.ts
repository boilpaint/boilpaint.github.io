import { expandStickers } from '../model/sticker';
import { paintLayers } from '../storage/thumb';
import { frameCount, isAnimated, layerHasContent } from '../model/anim';
import { fxWords, isLookItem, plainItem } from '../model/looks';
import { addDrawingLayer, duplicateLayer, getLayer, mergeDown, mergeDownBlocker, moveLayer, removeLayer, updateLayer } from '../model/project';
import { isPicture, MAX_VIDEOS, type Item, type Layer, type LayerFx, type Project } from '../model/types';
import { videosIn } from '../model/video';
import { drawItem, type AssetCache } from '../render/brushes';
import { GrowingPics } from '../render/growing';
import { looksReady, paintLayerLooks, withoutLooks } from '../render/small';
import { chips, dropMenu, el, fold, heading, iconButton, labelled, menuItem, segment, slider, wordButton } from './dom';
import { effectsList, type EffectsCtx } from './effects';
import type { Popover } from './popover';
import { BOIL_LABELS, BOIL_TYPES, MAX_STRENGTH } from './tools';

export const MAX_LAYERS = 20;

export interface LayersCtx extends EffectsCtx {
  popover: Popover;
  assets: AssetCache;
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
const grown = new GrowingPics<OffscreenCanvas>(); // a layer that gained a stroke gets just that one added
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

/** Whether every fill's picture is here: without one, the thumbnail is not one to go on from. */
const whole = (items: readonly Item[], assets: AssetCache): boolean => items.every((it) => it.kind !== 'fill' || !!assets.get(it.mask));

function thumbnail(p: Project, l: Layer, assets: AssetCache): OffscreenCanvas | null {
  // Drawing layers key on their items; image layers on the layer itself (transform and size matter, bitmaps are shared by duplicates).
  const key: object = l.kind === 'drawing' ? l.items : l;
  if (isPicture(l) && !assets.get(l.asset)) return null;
  const s = THUMB / Math.max(p.width, p.height);
  const w = Math.max(1, Math.round(p.width * s)), h = Math.max(1, Math.round(p.height * s));
  const hit = thumbCache.get(key), size = `${w}x${h}`;
  if (hit && hit.width === w && hit.height === h) {
    if (l.kind === 'drawing' && whole(l.items, assets)) grown.keep(l.items, size, hit);
    return hit;
  }
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d')!;
  if (l.kind === 'sticker') {
    const own = expandStickers({ ...p, layers: [{ ...l, start: undefined, path: undefined, fx: undefined }] }, 0), ready = looksReady(own);
    paintLayers(g, ready ? own : withoutLooks(own), s, w, h, assets);
    if (!ready) return c; // drawn again when the list is
  } else if (l.kind === 'drawing') {
    const had = grown.before(l.items, size);
    if (had) g.drawImage(had.pic, 0, 0);
    for (const it0 of l.items.slice(had?.from ?? 0)) {
      const it = isLookItem(it0) ? plainItem(it0, it0.color, 90) : it0; // a modifier as an outline
      drawItem(g, { ...it, transform: it.transform.map((v) => v * s) as typeof it.transform }, assets);
    }
    if (whole(l.items, assets)) grown.keep(l.items, size, c);
  } else {
    const [a, b, cc, d, e, f] = l.transform;
    g.setTransform(a * s, b * s, cc * s, d * s, e * s, f * s);
    g.drawImage(assets.get(l.asset)!, 0, 0, l.w, l.h);
  }
  thumbCache.set(key, c);
  return c;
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

  /** One undo step. The project's owner calls refresh() after it; when nothing changed, it is drawn again here. */
  const edit = (fn: (p: Project) => Project) => { const p = ctx.project(), next = fn(p); if (next === p) render(); else ctx.commit(next); };
  const active = () => { const p = ctx.project(); return getLayer(p, p.activeLayerId); };

  function render(): void {
    const p = ctx.project(), l = active();
    list.style.setProperty('--n', String(p.layers.length));
    list.replaceChildren(...p.layers.map((x) => layerRow(p, x)).reverse());
    if (l && l.id !== last) { last = l.id; requestAnimationFrame(() => reveal(p.layers.length - 1 - p.layers.indexOf(l))); } // (it may not be on the page yet)
    add.disabled = p.layers.length >= MAX_LAYERS;
    add.title = add.disabled ? `Layer limit reached (${MAX_LAYERS})` : 'Add drawing layer';
    effect.say(fxWords(l?.fx));
    effects.show(l);
    settings.replaceChildren(...(l ? layerSettings(p, l) : []));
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
    const paint = (c: OffscreenCanvas) => { const g = pic.getContext('2d')!; g.clearRect(0, 0, THUMB, THUMB); g.drawImage(c, (THUMB - c.width) / 2, (THUMB - c.height) / 2); };
    const draw = (): boolean => {
      const src = thumbnail(p, l, ctx.assets);
      if (!src) return false;
      paint(src);
      const change = (): void => { const c = changedThumb(p, l, src); if (c) paint(c); else window.setTimeout(() => { if (pic.isConnected) change(); }, 300); };
      if (l.fx) change();
      return true;
    };
    if (!draw() && isPicture(l)) void ctx.assets.ensure?.([l.asset]).then(() => { if (pic.isConnected) draw(); }); // a video's picture on this frame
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
  return { acts, parts: [list, settings], refresh: () => { if (list.isConnected && !renaming) render(); } };
}

/** How much bigger than its own lengths something is on the page (the buttons' size). */
const zoomOf = (e: HTMLElement): number => e.getBoundingClientRect().width / e.offsetWidth || 1;
