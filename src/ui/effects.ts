import { frameCount } from '../model/anim';
import {
  clearLookKey, drawnVals, handVals, LAYER_LOOKS, layerLook, LOOK_OVERS, LOOKS, MAX_LAYER_LOOKS, MIXES, mixFx, OVER_LABELS, patchLook, setFx, sizeRange, swapLook, valsAt, type Mix,
} from '../model/looks';
import { getLayer, newId } from '../model/project';
import type { Layer, LayerFx, LayerLook, Look, LookKind, LookOver, LookVals, Project } from '../model/types';
import { choice, el, slider } from './dom';
import { frameBars } from './frame-bars';
import { lookPicture, mixPicture } from './look-sample';
import { lookRows, type Inks } from './modify-panel';

// A layer's effects, in the Layers panel: a card for each, with its settings and what they do over the frames.

export interface EffectsCtx {
  project(): Project;
  /** An edit: pushes an undo step. */
  commit(p: Project): void;
  /** Shows the drawing like this while a setting is on its way (null: as it is). No undo step. */
  preview(p: Project | null): void;
  /** The frame shown. */
  frame(): number;
  go(f: number): void;
  inks: Inks;
}

const CARET = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** Lengths go from tiny to huge: small ones still show as a bar. */
const share = (k: LookKind, what: keyof LookVals, v: LookVals): number => {
  if (what !== 'size') return v[what] / 100;
  const [lo, hi] = sizeRange(k);
  return hi > lo ? Math.sqrt(Math.max(0, (v.size - lo) / (hi - lo))) : 0;
};
const fromShare = (k: LookKind, what: keyof LookVals, s: number): number => {
  if (what !== 'size') return Math.round(s * 100);
  const [lo, hi] = sizeRange(k);
  return Math.round((lo + s * s * (hi - lo)) * 10) / 10;
};

// The effect whose settings are open, and which of them is seen over the frames: still so when the panel opens again.
let open: string | null = null, what: keyof LookVals = 'amount';

/** The list of effects of one layer at a time. `eye`: the show/hide button, as on the layers. */
export function effectsList(ctx: EffectsCtx, eye: (on: boolean, label: string) => HTMLButtonElement): { root: HTMLElement; show(l: Layer | undefined): void } {
  const root = el('div', 'bp-fx-list');
  let layer = '', adding = false;

  const button = (text: string, label = text, cls = 'bp-lay-btn') => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const fxOf = (): LayerFx => getLayer(ctx.project(), layer)?.fx ?? { list: [] };
  const put = (fx: LayerFx) => ctx.commit(setFx(ctx.project(), layer, fx));

  function show(l: Layer | undefined): void {
    root.replaceChildren();
    root.hidden = !l;
    if (!l) return;
    if (l.id !== layer) { layer = l.id; adding = false; }
    const fx = fxOf(), full = fx.list.length >= MAX_LAYER_LOOKS;
    if (full) adding = false;
    const head = el('div', 'bp-fx-head'), add = button(adding ? 'Close' : '+ Effect', adding ? 'Close' : full ? `At most ${MAX_LAYER_LOOKS} effects` : 'Change how this whole layer looks');
    add.disabled = full;
    add.classList.toggle('on', adding);
    add.addEventListener('click', () => { adding = !adding; show(l); });
    head.append(el('div', 'bp-row-label bp-sub', 'Effects'), add);
    root.append(head);
    if (adding) root.append(picker(fx));
    fx.list.forEach((x, i) => root.append(card(l, fx, x, i)));
    if (fx.list.length > 1) {
      root.append(choice<'all' | 'turns' | 'shuffle'>(frameCount(ctx.project()) > 1 ? 'On each frame' : 'With each boil', ['all', 'turns', 'shuffle'],
        { all: 'All of them', turns: 'One, in turn', shuffle: 'One, shuffled' }, fx.turns ?? 'all', (v) => put({ list: fx.list, ...(v === 'all' ? {} : { turns: v }) })));
    }
  }

  function picker(fx: LayerFx): HTMLElement {
    const box = el('div', 'bp-fx-picker'), p = ctx.project();
    const grid = <T>(title: string, all: readonly T[], label: (t: T) => string, picture: (t: T) => HTMLElement, pick: (t: T) => void) => {
      const g = el('div', 'bp-fx-grid');
      for (const t of all) {
        const b = el('button', 'bp-btile');
        b.type = 'button';
        b.title = label(t);
        b.setAttribute('aria-label', label(t));
        b.append(picture(t), el('span', 'bp-btile-name', label(t)));
        b.addEventListener('click', () => { adding = false; pick(t); });
        g.append(b);
      }
      box.append(el('div', 'bp-row-label bp-sub', title), g);
    };
    const { color, color2 } = ctx.inks();
    const kinds = LAYER_LOOKS.filter((k) => k !== 'plain' || fx.list.length); // "As it is" is for taking turns
    grid<LookKind>('One effect', kinds, (k) => LOOKS[k].label, (k) => lookPicture(k, 'all', 88, 31), (k) => {
      const x = layerLook(k, newId(), p.width, p.height, color, color2);
      open = k === 'plain' ? null : x.id;
      put({ ...fx, list: [...fx.list, x], ...(k === 'plain' && !fx.turns ? { turns: 'turns' as const } : {}) });
    });
    // A mix takes the place of what was there.
    grid<Mix>('Mixes', MIXES, (m) => m.label, (m) => mixPicture(m, 88, 31), (m) => { open = null; put(mixFx(m, newId, p.width, p.height, color, color2)); });
    return box;
  }

  function card(l: Layer, fx: LayerFx, x: LayerLook, i: number): HTMLElement {
    const on = open === x.id && x.kind !== 'plain';
    const box = el('div', 'bp-fx' + (on ? ' open' : '') + (x.off ? ' off' : '')), top = el('div', 'bp-fx-top');
    const name = el('button', 'bp-fx-name');
    name.type = 'button';
    name.setAttribute('aria-expanded', String(on));
    name.append(lookPicture(x.kind, 'all', 60, 26), el('span', '', LOOKS[x.kind].label));
    if (x.kind !== 'plain') {
      const caret = el('span', 'bp-fx-caret');
      caret.innerHTML = CARET;
      name.append(caret);
      name.addEventListener('click', () => { open = on ? null : x.id; show(l); });
    }
    const see = eye(!x.off, x.off ? 'Show this effect' : 'Hide this effect');
    see.addEventListener('click', () => ctx.commit(patchLook(ctx.project(), layer, x.id, { off: x.off ? undefined : true })));
    const drop = button('✕', 'Remove this effect', 'bp-lay-eye bp-fx-drop');
    drop.addEventListener('click', () => put({ ...fx, list: fx.list.filter((y) => y.id !== x.id) }));
    top.append(name, see, drop);
    box.append(top);
    if (on) box.append(settings(fx, x, i));
    return box;
  }

  function settings(fx: LayerFx, x: LayerLook, i: number): HTMLElement {
    const rows = el('div', 'bp-look-rows'), m = LOOKS[x.kind], n = frameCount(ctx.project()), hand = x.over === 'hand' && n > 1;
    // What is being changed: shown at once, and an undo step when the pen is lifted.
    let pending: Partial<LayerLook> = {};
    const changed = () => patchLook(ctx.project(), layer, x.id, pending, ctx.frame());
    const flush = () => { if (!Object.keys(pending).length) return; const p = changed(); pending = {}; ctx.commit(p); };
    const set = (patch: Partial<LayerLook>, live = false) => { pending = { ...pending, ...patch }; if (live) ctx.preview(changed()); else flush(); };
    rows.addEventListener('change', flush);
    const now = (): LayerLook => ({ ...x, ...(hand ? handVals(x, ctx.frame()) : {}) });

    rows.append(lookRows(now, ctx.inks, (patch: Partial<Look>, live) => {
      const { color, color2 } = ctx.inks(), k = m.inks?.(patch.style ?? x.style) ?? 0; // a style that prints with your colors takes the ones you have now
      set({ ...patch, ...(patch.style && k ? { color: x.color ?? color, ...(k > 1 ? { color2: x.color2 ?? color2 } : {}) } : {}) }, live);
    }));
    rows.append(slider('Opacity', 0, 100, Math.round(now().mix), (mix) => set({ mix }, true), (v) => `${v}%`).row);

    const overs = LOOK_OVERS.filter((o) => o !== 'hand' || n > 1);
    const over = x.over && overs.includes(x.over) ? x.over : 'same';
    rows.append(choice<LookOver>(n > 1 ? 'Over the frames' : 'Over the boil', overs, OVER_LABELS, over, (v) => {
      // By hand starts from what the settings did until now, so nothing jumps.
      const next = v === 'hand' ? drawnVals(x, 'amount', Array.from({ length: n }, () => null)) : { ...x, over: v === 'same' ? undefined : v, keys: undefined };
      ctx.commit(swapLook(ctx.project(), layer, next));
    }));
    if (over !== 'same') rows.append(bars(x, n));

    const acts = el('div', 'bp-lay-actions');
    if (fx.list.length > 1) {
      for (const [text, label, d] of [['↑', 'Earlier', -1], ['↓', 'Later', 1]] as const) {
        const b = button(text, label);
        b.disabled = i + d < 0 || i + d >= fx.list.length;
        b.addEventListener('click', () => { const list = [...fx.list]; list.splice(i, 1); list.splice(i + d, 0, x); put({ ...fx, list }); });
        acts.append(b);
      }
    }
    if (acts.childElementCount) rows.append(acts);
    return rows;
  }

  /** One of the effect's settings over the frames. Drawing on it sets it by hand. */
  function bars(x: LayerLook, n: number): HTMLElement {
    const box = el('div', 'bp-choice'), m = LOOKS[x.kind];
    const names: Record<keyof LookVals, string> = { amount: m.amount?.label ?? '', size: m.size?.label ?? '', mix: 'Opacity' };
    const which = (Object.keys(names) as (keyof LookVals)[]).filter((k) => names[k]);
    if (!which.includes(what)) what = which[0];
    const count = n > 1 ? n : ctx.project().timing.frames;
    const holder = el('div');
    const fill = () => {
      let next: LayerLook | null = null;
      holder.replaceChildren(frameBars({
        count, at: n > 1 ? ctx.frame() : -1, value: (f) => share(x.kind, what, valsAt(x, f, count)), ...(x.over === 'hand' ? { own: (f: number) => !!x.keys?.[f] } : {}),
        ...(n > 1 ? {
          draw: (vals: (number | null)[]) => { next = drawnVals(x, what, vals.map((v) => (v === null ? null : fromShare(x.kind, what, v)))); ctx.preview(swapLook(ctx.project(), layer, next)); },
          done: () => { if (next) ctx.commit(swapLook(ctx.project(), layer, next)); },
        } : {}),
      }));
    };
    box.append(choice<keyof LookVals>('', which, names, what, (v) => { what = v; fill(); }), holder);
    box.querySelector('.bp-sub')?.remove();
    fill();
    if (x.over === 'hand' && n > 1) {
      // Frame by frame: what is set here counts until the next frame that has settings of its own.
      const f = ctx.frame(), row = el('div', 'bp-fx-frames');
      const back = button('‹', 'Previous frame', 'bp-lay-eye'), next = button('›', 'Next frame', 'bp-lay-eye'), clear = button('Clear', 'Take the settings of this frame away');
      back.addEventListener('click', () => ctx.go(f - 1));
      next.addEventListener('click', () => ctx.go(f + 1));
      clear.disabled = !x.keys?.[f];
      clear.addEventListener('click', () => ctx.commit(clearLookKey(ctx.project(), layer, x.id, f)));
      row.append(back, el('span', '', `${f + 1} / ${n}`), next, clear);
      box.append(row);
    }
    return box;
  }

  return { root, show };
}
