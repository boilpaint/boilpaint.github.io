import { LASSO_GROUP_LABELS, LASSO_GROUPS, LASSO_NOTES, lassoGroupOf, type LassoGroup, type LassoLook } from '../model/mixed-media';
import { isLookBrush } from '../model/looks';
import type { BrushId } from '../model/types';
import { colorWheel } from './color-wheel';
import { ICONS } from './icons';
import type { SavedBrush } from './saved-brushes';
import { caret, heading, segment } from './dom';
import { foldTab } from './fold-tab';
import { movingLines, type LinesHost } from './lines-panel';
import { buildLayersPanel, type LayersCtx } from './layers-panel';
import { colorPair, colorSetView } from './palette-panel';
import type { CurveHost } from './pressure-ui';
import {
  BRUSH_GROUP_LABELS, BRUSH_GROUPS, lassoTile, rememberedBrush, settingsKeyFor, SHAPE_LABELS, brushParts, brushTile, brushesIn, groupOf, type BrushGroup, el, iconButton, isBrush, safeStorage,
  type AllSettings, type SettingsKey, type ShapeKind, type ToolId,
} from './tools';

/**
 * The studio layout: a panel at each side, like a desktop paint program but kept simple.
 *
 * Left: a column of tools, then the brushes of that tool (each with a sample stroke), then what the brush in use does:
 * size, opacity, its boil, moving lines, pen pressure. Right: the color and the layers. A small tab on a panel's inner
 * edge folds it (tap) or resizes it (drag); a part folds by its name. All of it is remembered.
 */
export interface StudioHost {
  tool(): ToolId;
  lastBrush(): BrushId;
  shapeKind(): ShapeKind;
  setTool(t: ToolId): void;
  /** Use this brush for fills and shapes without leaving the current tool. */
  setBrushKeepTool(b: BrushId): void;
  setShape(k: ShapeKind): void;
  lassoLook(): LassoLook;
  setLassoLook(k: LassoLook): void;
  settings: AllSettings;
  settingsChanged(): void;
  color(): string;
  /** The color the wheel and swatches change (the drawing color or the second color). */
  editColor(): string;
  color2(): string;
  editing(): 'main' | 'second';
  setEditing(e: 'main' | 'second'): void;
  swapColors(): void;
  setColor(c: string): void;
  recent(): string[];
  curve: CurveHost;
  lines: LinesHost;
  layers: LayersCtx;
  /** The sidebars changed size or folded: the canvas may refit. */
  layoutChanged(): void;
  savedBrushes(): readonly SavedBrush[];
  /** The saved brush in use, if any. */
  activeSaved(): string | null;
  useSaved(id: string): void;
  /** Saves the settings in use as a new brush with its own button. */
  saveBrush(): void;
  removeSaved(id: string): void;
  renameSaved(id: string, name: string): void;
}

export interface Studio {
  left: HTMLElement;
  right: HTMLElement;
  /** The tool, brush or its settings changed somewhere else. */
  refreshTool(): void;
  refreshColor(): void;
  /** The color scheme changed: redraw everything drawn on a canvas (samples, pressure curve). */
  refreshTheme(): void;
  refreshLayers(): void;
  /** How wide the panels at the left and right edge of the screen are, folded or not (0: in a narrow window, where they open over the canvas). */
  widths(): { l: number; r: number };
  /** Puts the panels where they belong again (after a left/right swap). */
  relayout(): void;
  dispose(): void;
}

export const STUDIO_KEY = 'boilpaint.studio.v1';
const MIN_W = 200, MAX_W = 440;
/** Below this window width two open sidebars would leave no room for the canvas. */
const NARROW_W = 900;

/** What the color is picked with; tapping the one that is open folds it. */
const COLOR_VIEWS = ['wheel', 'swatches'] as const;
type ColorView = (typeof COLOR_VIEWS)[number];
/** Each brush group's button wears the brush last used from it. */
interface Saved extends Record<BrushGroup, BrushId> { left: number; right: number; leftFolded: boolean; rightFolded: boolean; closed: string[]; press: boolean; colors: ColorView | 'none' }
/** The standard width, and what it was for each side before both panels had the same. */
const PANEL_W = 288, WAS = { left: 290, right: 260 };

/** What was saved about the panels: anything missing or odd is the standard. Pure. */
export function readStudio(raw: string | null | undefined): Saved {
  let s: Partial<Saved> = {};
  try { s = (JSON.parse(raw ?? 'null') as Partial<Saved> | null) ?? {}; } catch { /* the standard */ }
  const width = (side: 'left' | 'right') => {
    const w = s[side];
    return typeof w === 'number' && Number.isFinite(w) && w !== WAS[side] ? Math.min(MAX_W, Math.max(MIN_W, w)) : PANEL_W;
  };
  const closed = Array.isArray(s.closed) ? s.closed.filter((x): x is string => typeof x === 'string') : [];
  return {
    left: width('left'), right: width('right'), leftFolded: s.leftFolded === true, rightFolded: s.rightFolded === true, press: s.press === true, closed,
    // the wheel and the swatches were two parts, to fold one by one
    colors: s.colors === 'none' || COLOR_VIEWS.some((v) => v === s.colors) ? s.colors! : !closed.includes('wheel') ? 'wheel' : closed.includes('sets') ? 'none' : 'swatches',
    ...(Object.fromEntries(BRUSH_GROUPS.map((g) => [g, rememberedBrush(s[g], g)])) as Record<BrushGroup, BrushId>),
  };
}

const TILE_W = 66, TILE_H = 26; // a brush's sample, three to a line

type Slot = ToolId | BrushGroup;
const TOOLS: Array<{ id: Slot; label: string }> = [
  { id: 'drawing', label: 'Drawing brushes' }, { id: 'mixed', label: 'Mixed media' }, { id: 'material', label: 'Materials: paint, sequins, candy' },
  { id: 'modify', label: 'Modify what is under the brush' }, { id: 'eraser', label: 'Eraser' }, { id: 'fill', label: 'Fill' },
  { id: 'lasso', label: 'Lasso' }, { id: 'eyedropper', label: 'Eyedropper' }, { id: 'shape', label: 'Shapes' },
  { id: 'select', label: 'Select' },
];

export function buildStudio(host: StudioHost): Studio {
  const saved = readStudio(safeStorage()?.getItem(STUDIO_KEY));
  const persist = () => { try { safeStorage()?.setItem(STUDIO_KEY, JSON.stringify(saved)); } catch { /* ignore */ } };

  // ---------- the two panels and their parts ----------
  // In a narrow window (portrait) the panels start folded and open over the canvas, one at a time.
  const narrow = () => window.innerWidth < NARROW_W;
  let narrowOpen: 'left' | 'right' | null = null;
  const applyBoth = () => { L.apply(); R.apply(); };
  let wasNarrow = narrow();
  const onResize = () => { if (narrow() === wasNarrow) return; wasNarrow = narrow(); narrowOpen = null; applyBoth(); host.layoutChanged(); };
  window.addEventListener('resize', onResize);

  function sidebar(side: 'left' | 'right', name: string): { root: HTMLElement; body: HTMLElement; apply(): void } {
    const root = el('aside', `bp-side bp-side-${side}`), body = el('div', 'bp-side-body'), foldedKey = `${side}Folded` as const;
    const folded = () => (narrow() ? narrowOpen !== side : saved[foldedKey]);
    /** Left-handed swaps the panels. */
    const onLeft = () => (side === 'left') !== !!root.parentElement?.classList.contains('bp-lefty');
    const apply = () => {
      const f = folded(), l = onLeft();
      root.classList.toggle('at-right', !l);
      root.classList.toggle('over', narrow() && !f);
      root.classList.toggle('folded', f);
      root.style.width = f ? '' : `${saved[side]}px`;
      tab.set(l ? 'left' : 'right', f);
    };
    const setFolded = (f: boolean) => {
      if (narrow()) { narrowOpen = f ? null : side; applyBoth(); host.layoutChanged(); return; }
      saved[foldedKey] = f; persist(); apply(); host.layoutChanged();
    };
    let from = 0, zoom = 1;
    const tab = foldTab(name, () => setFolded(!folded()), (by) => {
      if (!by) { persist(); return; }
      if (by.start) {
        if (folded()) setFolded(false); // pulled out from the edge
        zoom = root.getBoundingClientRect().width / root.offsetWidth || 1; // (the buttons' size: the panel's own lengths grow with it)
        from = saved[side];
      }
      saved[side] = Math.round(Math.min(MAX_W, Math.max(MIN_W, from + (by.x / zoom) * (onLeft() ? 1 : -1))));
      apply();
      host.layoutChanged();
    });
    root.append(body, tab.root);
    return { root, body, apply };
  }

  interface Part { root: HTMLElement; name: HTMLElement; body: HTMLElement }
  /** A part of a panel, under its name. A tap on the name folds it. `beside`: a button at the end of that line. */
  function section(id: string, title: string, beside?: HTMLElement): Part {
    const root = el('section', 'bp-sec'), top = el('div', 'bp-sec-top'), head = el('button', 'bp-sec-head'), name = el('span', '', title), body = el('div', 'bp-sec-body');
    head.type = 'button';
    head.append(name, caret());
    top.append(head);
    if (beside) top.append(beside);
    root.append(top, body);
    const apply = () => { const c = saved.closed.includes(id); root.classList.toggle('closed', c); head.setAttribute('aria-expanded', String(!c)); };
    head.addEventListener('click', () => {
      saved.closed = saved.closed.includes(id) ? saved.closed.filter((x) => x !== id) : [...saved.closed, id];
      persist();
      apply();
    });
    apply();
    return { root, name, body };
  }

  // ---------- left: tools, brushes, settings ----------
  const L = sidebar('left', 'the brushes');
  const toolCol = el('div', 'bp-side-tools bp-scroll');
  const toolBtns = new Map<string, HTMLButtonElement>();
  const isGroup = (id: Slot): id is BrushGroup => (BRUSH_GROUPS as string[]).includes(id);
  for (const t of TOOLS) {
    const b = iconButton(isGroup(t.id) ? saved[t.id] : t.id, t.label, 'bp-stool');
    b.dataset.tool = t.id;
    b.addEventListener('click', () => host.setTool(isGroup(t.id) ? saved[t.id] : t.id));
    toolBtns.set(t.id, b);
    toolCol.appendChild(b);
  }
  // saved brushes: one button each, under the tools
  const savedCol = el('div', 'bp-saved-col');
  toolCol.appendChild(savedCol);
  let savedKey = '';
  function renderSaved(): void {
    const list = host.savedBrushes(), on = host.activeSaved();
    const key = list.map((b) => `${b.id}:${b.brush}:${b.name}`).join('|') + '#' + on + isBrush(host.tool());
    if (key === savedKey) return;
    savedKey = key;
    savedCol.replaceChildren();
    if (list.length) savedCol.appendChild(el('div', 'bp-saved-gap'));
    for (const sb of list) {
      const b = iconButton(sb.brush, sb.name, 'bp-stool bp-saved');
      b.appendChild(el('span', 'bp-saved-tag', sb.name.replace(/^.*?(\d+)$/, '$1').slice(0, 3) || sb.name.slice(0, 2)));
      b.classList.toggle('active', sb.id === on && isBrush(host.tool()));
      b.addEventListener('click', () => host.useSaved(sb.id));
      savedCol.appendChild(b);
    }
  }
  const listBox = el('div', 'bp-sub-list');
  const save = el('button', 'bp-sec-do', '+ Save as new brush');
  save.type = 'button';
  save.title = 'Keep these settings as a brush of its own under the tools';
  save.addEventListener('click', () => host.saveBrush());
  const own = section('prop', '', save), boil = section('boil', 'Boil'), moving = section('lines', 'Moving lines'), press = el('div');
  const lines = movingLines(host.lines);
  moving.body.append(lines.root);
  const panels = el('div', 'bp-side-panels bp-scroll');
  panels.append(listBox, own.root, boil.root, moving.root, press);
  L.body.append(toolCol, panels);

  /** Which brush the settings belong to: the eraser, the brush in use, or the brush that fills and shapes borrow. */
  const settingsKey = (): SettingsKey | null => settingsKeyFor(host.tool(), host.lastBrush(), host.lassoLook());

  // A slider in the settings may be mid-drag: never rebuild under the pen.
  let interacting = false;
  for (const x of [own.root, boil.root, press]) x.addEventListener('pointerdown', () => { interacting = true; });
  const stopInteract = () => { if (interacting) { interacting = false; if (pendingProp) renderProp(); } };
  window.addEventListener('pointerup', stopInteract);
  window.addEventListener('pointercancel', stopInteract);
  let pendingProp = false;
  let propKey = '', propSize = -1, listKey = '';

  let viewGroup: BrushGroup | null = null; // the brush list's tab, when picked by hand
  let groupFor = '';
  let lassoView: LassoGroup | null = null, lassoFor = ''; // and the lasso's
  function renderList(): void {
    const t = host.tool(), b = host.lastBrush();
    if (groupFor !== b) { groupFor = b; viewGroup = null; } // a new brush shows its own group
    const group = viewGroup ?? groupOf(b);
    const lasso = host.lassoLook();
    if (lassoFor !== lasso) { lassoFor = lasso; lassoView = null; }
    const kinds = lassoView ?? lassoGroupOf(lasso);
    // Everything the samples are drawn from: after most strokes nothing here differs, and drawing them all takes a while.
    const key = `${t}|${b}|${host.shapeKind()}|${host.color()}|${host.color2()}|${group}|${lasso}|${kinds}|${JSON.stringify([host.curve.curve(), host.settings])}`;
    if (key === listKey) return;
    listKey = key;
    listBox.replaceChildren();
    const brushRow = (br: BrushId, keepTool: boolean) => {
      const row = brushTile(br, host.settings[br], host.color(), { curve: host.curve.curve, w: TILE_W, h: TILE_H, name: true, color2: host.color2() });
      row.classList.toggle('on', br === b && (keepTool || isBrush(t)));
      row.addEventListener('click', () => (keepTool ? host.setBrushKeepTool(br) : host.setTool(br)));
      return row;
    };
    const say = (name: string, text: string) => listBox.append(heading(name), el('p', 'bp-note', text));
    const tabs = <T extends string>(all: readonly T[], labels: Record<T, string>, on: T, pick: (v: T) => void) =>
      listBox.append(segment(all, labels, on, (v) => { pick(v); renderList(); }, all.length > 3 ? 'small' : ''));
    listBox.hidden = t === 'eraser';
    if (isBrush(t)) {
      for (const br of brushesIn(groupOf(t))) listBox.appendChild(brushRow(br, false)); // each group has its own button in the tool column, so no tabs here
    } else if (t === 'shape') {
      listBox.append(heading('Shapes'), segment<ShapeKind>(['line', 'rect', 'ellipse'], SHAPE_LABELS, host.shapeKind(), host.setShape), el('div', 'bp-sub', 'Drawn with'));
      tabs(BRUSH_GROUPS, BRUSH_GROUP_LABELS, group, (g) => { viewGroup = g; });
      for (const br of brushesIn(group)) listBox.append(brushRow(br, true));
    } else if (t === 'lasso') {
      tabs(Object.keys(LASSO_GROUPS) as LassoGroup[], LASSO_GROUP_LABELS, kinds, (g) => { lassoView = g; });
      for (const k of LASSO_GROUPS[kinds]) {
        const row = lassoTile(k, host.settings, host.color(), host.color2(), TILE_W, TILE_H);
        row.classList.toggle('on', k === lasso);
        row.addEventListener('click', () => host.setLassoLook(k));
        listBox.appendChild(row);
      }
      if (kinds === lassoGroupOf(lasso)) listBox.append(el('p', 'bp-note', `${LASSO_NOTES[lasso]}.`));
    } else if (t === 'fill') say('Fill', 'Tap an area to fill it with the color.');
    else if (t === 'eyedropper') say('Eyedropper', 'Tap the canvas to take its color. With any brush you can also hold the pen still for a moment.');
    else if (t === 'select') say('Select', 'Draw a loop around ink to select it, then drag, turn or resize it. Tap a picture layer to move it.');
  }

  function renderProp(): void {
    const key = settingsKey();
    if (interacting) { pendingProp = true; return; }
    pendingProp = false;
    const loops = host.tool() === 'lasso';
    const k = `${key}|${loops}|${host.color()}|${host.color2()}|${host.activeSaved()}|${host.savedBrushes().map((b) => b.name).join('|')}`;
    const size = key ? host.settings[key].size : -1;
    if (k === propKey && size === propSize) return;
    propKey = k; propSize = size;
    const p = key && brushParts(key, host.settings[key], host.color(), () => {
      propSize = host.settings[key].size;
      host.settingsChanged();
      if (!isLookBrush(key)) renderList(); // the sample strokes follow the settings
    }, key === 'eraser' ? undefined : host.curve, host.color2(), loops);
    const sb = host.savedBrushes().find((b) => b.id === host.activeSaved());
    own.root.hidden = !p?.main.length;
    own.name.textContent = sb?.name ?? p?.name ?? '';
    save.hidden = !!sb || key === 'eraser';
    own.body.replaceChildren(...[sb && savedRow(sb), key && key !== 'eraser' && key !== 'fill' && isLookBrush(key) && p?.sample, ...(p?.main ?? []),
      key === 'eraser' && el('p', 'bp-note', 'Rubs out ink on the layer you are on. The pen\u2019s side button erases with any tool.')].filter((x): x is HTMLElement => !!x));
    boil.root.hidden = !p?.boil;
    boil.name.textContent = p?.boil?.title ?? '';
    boil.body.replaceChildren(...(p?.boil ? [p.boil.rows] : []));
    press.hidden = !p?.press;
    press.replaceChildren(...(p?.press ? [p.press] : []));
    if (p?.press) {
      const box = p.press;
      box.open = saved.press;
      box.addEventListener('toggle', () => { saved.press = box.open; persist(); });
    }
  }
  /** A saved brush's name, to change, and a way to take it off the panel. */
  function savedRow(sb: SavedBrush): HTMLElement {
    const row = el('div', 'bp-saved-row'), name = el('input', 'bp-text'), del = el('button', 'bp-btn small fill', 'Remove');
    name.value = sb.name; name.maxLength = 40; name.setAttribute('aria-label', 'Brush name');
    name.addEventListener('change', () => host.renameSaved(sb.id, name.value));
    del.type = 'button';
    del.title = `Take ${sb.name} off the panel`;
    del.addEventListener('click', () => host.removeSaved(sb.id));
    row.append(name, del);
    return row;
  }

  function refreshTool(): void {
    const t = host.tool(), lb = host.lastBrush();
    const g = groupOf(lb);
    if (saved[g] !== lb) { saved[g] = lb; persist(); }
    for (const grp of BRUSH_GROUPS) {
      const btn = toolBtns.get(grp)!;
      if (btn.dataset.icon !== saved[grp]) { btn.innerHTML = ICONS[saved[grp]]; btn.dataset.icon = saved[grp]; }
    }
    const savedOn = host.activeSaved() !== null && isBrush(t);
    for (const [id, b] of toolBtns) b.classList.toggle('active', isGroup(id as Slot) ? isBrush(t) && groupOf(t) === id && !savedOn : id === t);
    renderSaved();
    renderList();
    renderProp();
    moving.root.hidden = !isBrush(t);
    lines.refresh();
  }

  // ---------- right: the color, the layers ----------
  const R = sidebar('right', 'color and layers');
  R.body.classList.add('bp-scroll');
  const pair = colorPair(host), over = el('div'), under = el('div'), latest = el('div', 'bp-latest');
  const wheel = colorWheel(host.editColor(), (c) => host.setColor(c), { over, under });
  const sets = colorSetView((c) => host.setColor(c), host.editColor);
  const setTop = el('div', 'bp-set-top'), setList = el('div', 'bp-set-list bp-scroll'), setLatest = el('div');
  setTop.append(sets.head);
  setLatest.append(el('div', 'bp-sub', 'Latest'));
  setList.append(sets.grid, setLatest);
  const views = segment<ColorView>(COLOR_VIEWS, { wheel: 'Wheel', swatches: 'Swatches' }, null, (v) => { saved.colors = v === saved.colors ? 'none' : v; persist(); showColors(); });
  views.title = 'Tap the one that is open to fold it';
  /** The two colors and the latest ones stand beside the wheel, or with the swatches. */
  function showColors(): void {
    const v = saved.colors;
    COLOR_VIEWS.forEach((x, i) => views.children[i].classList.toggle('on', x === v));
    wheel.root.hidden = v !== 'wheel';
    setTop.hidden = setList.hidden = v !== 'swatches';
    if (v === 'swatches') { setTop.prepend(pair.root); setLatest.append(latest); } else { over.append(pair.root); under.append(latest); }
  }
  const renderRecent = () => {
    const list = host.recent();
    latest.replaceChildren(...list.map((c) => {
      const b = el('button', 'bp-swatch');
      b.type = 'button';
      b.style.background = c; b.title = c;
      b.classList.toggle('on', c === host.editColor());
      b.addEventListener('click', () => host.setColor(c));
      return b;
    }));
    if (!list.length) latest.append(el('p', 'bp-note', 'Colors you draw with show up here.'));
  };
  const layers = buildLayersPanel(host.layers), layerPart = section('layers', 'Layers', layers.acts);
  layerPart.body.append(...layers.parts);
  R.body.append(views, wheel.root, setTop, setList, layerPart.root);
  showColors();

  let lastColor = host.editColor(), lastOf = host.editing();
  function refreshColor(): void {
    pair.refresh();
    const c = host.editColor(), of = host.editing();
    if (c !== lastColor || of !== lastOf) { wheel.set(c, of !== lastOf); lastColor = c; lastOf = of; }
    sets.mark();
    renderRecent();
    renderList(); // samples are drawn in the color
    renderProp();
  }

  L.apply(); R.apply();
  refreshTool();
  renderRecent();
  return {
    left: L.root,
    right: R.root,
    refreshTool,
    refreshColor,
    refreshTheme: () => { listKey = ''; propKey = ''; renderList(); renderProp(); },
    refreshLayers: () => layers.refresh(),
    relayout: () => { L.apply(); R.apply(); },
    widths: () => {
      const w = (side: 'left' | 'right') => (narrow() ? 0 : saved[side]);
      const swapped = !!L.root.parentElement?.classList.contains('bp-lefty');
      return swapped ? { l: w('right'), r: w('left') } : { l: w('left'), r: w('right') };
    },
    dispose: () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerup', stopInteract);
      window.removeEventListener('pointercancel', stopInteract);
    },
  };
}
