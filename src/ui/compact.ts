import { isLookBrush } from '../model/looks';
import { isLassoBrush, isMaterial, LASSO_GROUP_LABELS, LASSO_GROUPS, LASSO_LABELS, lassoGroupOf, type LassoGroup, type LassoLook } from '../model/mixed-media';
import type { BoilType, BrushId } from '../model/types';
import { colorPair, colorSetView } from './palette-panel';
import { ICONS } from './icons';
import type { StudioHost } from './studio';
import { cssVar } from './theme';
import {
  BOIL_LABELS, BRUSH_GROUP_LABELS, BRUSH_GROUPS, BRUSH_LABELS, DRAWING_BRUSHES, FIRST_BRUSH, MAX_STRENGTH, NO_PRESSURE_BRUSHES, SHAPE_LABELS,
  RepaintGate, boilsFor, brushesIn, brushTile, clampSize, el, evenOpacity, groupOf, iconButton, isBrush, lassoTile,
  settingsKeyFor, sizeToSlider, sliderToSize, toolLabel, type BrushGroup, type SettingsKey, type ShapeKind, type ToolId,
} from './tools';

/**
 * The compact layout: one slim sidebar with everything on it and nothing to scroll. All the tools as a grid, then
 * the settings of the brush in use as short rows (size, opacity, boil, pen pressure), then the colors, then undo,
 * redo and layers. Bigger things (the color wheel, the pressure curve) open in a popover from their button.
 */
export interface CompactHost extends StudioHost {
  undo(): void;
  redo(): void;
  openLayers(anchor: HTMLElement): void;
  openWheel(anchor: HTMLElement): void;
  openCurve(anchor: HTMLElement): void;
  /** Every setting of the tool in use (styles, colors, edges...). */
  openMore(anchor: HTMLElement): void;
}

export interface Compact {
  root: HTMLElement;
  refreshTool(): void;
  refreshColor(): void;
}

export const COMPACT_W = 212;
type Slot = ToolId | Exclude<BrushGroup, 'drawing'>;
/** The brush groups with one slot each, wearing the brush last used from it. */
const WORN = BRUSH_GROUPS.filter((g): g is Exclude<BrushGroup, 'drawing'> => g !== 'drawing');
/** The grid: the drawing brushes, a slot for each other group, then the tools. */
const GRID: Slot[] = [...DRAWING_BRUSHES, ...WORN, 'eraser', 'fill', 'lasso', 'eyedropper', 'shape', 'select'];
const isWorn = (s: string): s is Exclude<BrushGroup, 'drawing'> => (WORN as string[]).includes(s);

export function buildCompact(host: CompactHost): Compact {
  const root = el('aside', 'bp-compact');

  // ---- tools ----
  const grid = el('div', 'bp-c-tools');
  const toolBtns = new Map<Slot, HTMLButtonElement>();
  const worn = { ...FIRST_BRUSH, [groupOf(host.lastBrush())]: host.lastBrush() } as Record<BrushGroup, BrushId>;
  for (const t of GRID) {
    const b = isWorn(t) ? iconButton(worn[t], BRUSH_GROUP_LABELS[t], 'bp-c-tool') : iconButton(t, toolLabel(t), 'bp-c-tool');
    b.addEventListener('click', () => host.setTool(isWorn(t) ? worn[t] : t));
    toolBtns.set(t, b);
    grid.appendChild(b);
  }
  /** Tiny samples (no names: the tooltip has them), made when first shown and redrawn when a color or the theme changes. */
  const strip = <T extends string>(all: readonly T[], make: (t: T) => HTMLButtonElement, pick: (t: T) => void) => {
    const row = el('div', 'bp-c-kinds bp-c-brushes'), gate = new RepaintGate();
    let btns: [T, HTMLButtonElement][] = [];
    row.hidden = true;
    return {
      row,
      show(on: T | null, paint: string): void {
        row.hidden = false;
        if (gate.changed(paint)) {
          const fresh = all.map((t): [T, HTMLButtonElement] => {
            const c = make(t);
            c.classList.add('bp-c-mini');
            c.addEventListener('click', () => pick(t));
            return [t, c];
          });
          btns = fresh;
          row.replaceChildren(...fresh.map(([, c]) => c));
        }
        for (const [t, c] of btns) c.classList.toggle('active', t === on);
      },
      hide(): void { row.hidden = true; },
    };
  };
  const tall = (b: string) => (isMaterial(b) ? 27 : 18); // sequins and candy need room to be told apart
  const mini = (b: BrushId) => brushTile(b, host.settings[b], host.color(), { curve: host.curve.curve, w: 40, h: tall(b), name: false, color2: host.color2() });
  // Which brush of the group: shown while one is in use, and for shapes under a tab for each group.
  const groupStrips = Object.fromEntries(BRUSH_GROUPS.map((g) => [g, strip<BrushId>(brushesIn(g), mini, (b) => (isBrush(host.tool()) ? host.setTool(b) : host.setBrushKeepTool(b)))])) as unknown as
    Record<BrushGroup, ReturnType<typeof strip<BrushId>>>;

  // ---- settings rows ----
  const title = el('div', 'bp-c-title');
  const more = el('button', 'bp-chip bp-c-curve', 'More');
  more.type = 'button';
  more.title = 'Every setting of this brush';
  more.addEventListener('click', () => host.openMore(more));
  const titleRow = el('div', 'bp-c-head');
  titleRow.append(title, more);
  const tabRow = <T extends string>(all: readonly T[], labels: Record<T, string>, pick: (t: T) => void) => {
    const row = el('div', 'bp-c-kinds');
    const btns = all.map((t): [T, HTMLButtonElement] => {
      const c = el('button', 'bp-chip', labels[t]);
      c.type = 'button';
      c.addEventListener('click', () => { pick(t); show(); });
      row.appendChild(c);
      return [t, c];
    });
    return { row, mark: (on: T) => { for (const [t, c] of btns) c.classList.toggle('on', t === on); } };
  };
  const shapeRow = el('div', 'bp-c-kinds');
  const shapeBtns = (['line', 'rect', 'ellipse'] as ShapeKind[]).map((k) => {
    const c = el('button', 'bp-chip', SHAPE_LABELS[k]);
    c.type = 'button';
    c.addEventListener('click', () => host.setShape(k));
    shapeRow.appendChild(c);
    return [k, c] as const;
  });
  let lassoView: LassoGroup | null = null, lassoFor = '', brushView: BrushGroup | null = null, brushFor = ''; // tabs picked by hand
  const lassoTabs = tabRow(Object.keys(LASSO_GROUPS) as LassoGroup[], LASSO_GROUP_LABELS, (g) => { lassoView = g; });
  const brushTabs = tabRow(BRUSH_GROUPS, BRUSH_GROUP_LABELS, (g) => { brushView = g; });
  const lassoRow = el('div', 'bp-c-kinds');
  const lassoBtns = LASSO_GROUPS.paper.map((k) => {
    const c = el('button', 'bp-chip', LASSO_LABELS[k]);
    c.type = 'button';
    c.addEventListener('click', () => host.setLassoLook(k));
    lassoRow.appendChild(c);
    return [k, c] as const;
  });
  const loopMini = (k: LassoLook) => {
    const c = lassoTile(k, host.settings, host.color(), host.color2(), 40, tall(k));
    c.querySelector('.bp-btile-name')?.remove();
    return c;
  };
  const lassoStrips = { modify: strip<LassoLook>(LASSO_GROUPS.modify, loopMini, host.setLassoLook), material: strip<LassoLook>(LASSO_GROUPS.material, loopMini, host.setLassoLook) };

  const range = (label: string, min: number, max: number) => {
    const row = el('label', 'bp-c-row');
    const input = el('input', 'bp-range');
    input.type = 'range'; input.min = String(min); input.max = String(max);
    const out = el('span', 'bp-c-val');
    row.append(el('span', 'bp-c-label', label), input, out);
    return { row, input, out };
  };
  const size = range('Size', 0, 1000);
  const opacity = range('Opacity', 1, 100);
  const boilRow = el('label', 'bp-c-row');
  const boilSel = el('select', 'bp-c-select');
  let boils = '';
  /** The boils this brush can have. */
  const fillBoils = (k: SettingsKey) => {
    const types = boilsFor(k);
    if (boils === types.join()) return;
    boils = types.join();
    boilSel.replaceChildren(...types.map((t) => { const o = el('option', '', BOIL_LABELS[t]); o.value = t; return o; }));
  };
  boilRow.append(el('span', 'bp-c-label', 'Boil'), boilSel);
  const strength = range('Strength', 0, MAX_STRENGTH);
  const pressHead = el('div', 'bp-c-sub');
  pressHead.appendChild(el('span', '', 'Pen pressure'));
  const curveBtn = el('button', 'bp-chip bp-c-curve', 'Curve');
  curveBtn.type = 'button';
  curveBtn.addEventListener('click', () => host.openCurve(curveBtn));
  pressHead.appendChild(curveBtn);
  const pSize = range('Size', 0, 100);
  const pOpacity = range('Opacity', 0, 100);
  const note = el('p', 'bp-note bp-c-note');

  const settingsBox = el('div', 'bp-c-settings');
  settingsBox.append(titleRow, shapeRow, lassoTabs.row, lassoRow, lassoStrips.modify.row, lassoStrips.material.row, brushTabs.row, ...BRUSH_GROUPS.map((g) => groupStrips[g].row), size.row, opacity.row, boilRow, strength.row, pressHead, pSize.row, pOpacity.row, note);

  // ---- colors ----
  const colorHead = el('div', 'bp-c-colorhead');
  const current = el('button', 'bp-c-current');
  current.type = 'button';
  current.title = 'Any color (color wheel)';
  current.setAttribute('aria-label', 'Current color, open the color wheel');
  current.addEventListener('click', () => host.openWheel(current));
  const sets = colorSetView((c) => host.setColor(c), host.editColor);
  const pair = colorPair(host);
  sets.root.classList.add('bp-c-sets');
  colorHead.append(current, pair.root);
  const colors = el('div', 'bp-c-colors');
  colors.append(colorHead, sets.root);
  // the set switcher sits next to the current color, the swatches below
  colorHead.appendChild(sets.root.querySelector('.bp-sets-head')!);

  // ---- actions ----
  const actions = el('div', 'bp-c-actions');
  const undo = iconButton('undo', 'Undo', 'bp-c-act');
  const redo = iconButton('redo', 'Redo', 'bp-c-act');
  const layers = iconButton('layers', 'Layers', 'bp-c-act');
  undo.addEventListener('click', () => host.undo());
  redo.addEventListener('click', () => host.redo());
  layers.addEventListener('click', () => host.openLayers(layers));
  actions.append(undo, redo, layers);

  root.append(grid, settingsBox, colors, actions);

  // ---- behaviour ----
  const key = (): SettingsKey | null => settingsKeyFor(host.tool(), host.lastBrush(), host.lassoLook());
  const pct = (v: number) => (v ? v + '%' : 'Off');
  const edit = (fn: (k: SettingsKey) => void) => { const k = key(); if (!k) return; fn(k); host.settingsChanged(); show(); };
  size.input.addEventListener('input', () => edit((k) => { host.settings[k].size = sliderToSize(+size.input.value); }));
  opacity.input.addEventListener('input', () => edit((k) => { host.settings[k].opacity = +opacity.input.value / 100; }));
  boilSel.addEventListener('change', () => edit((k) => { host.settings[k].boil = { ...host.settings[k].boil, type: boilSel.value as BoilType }; }));
  strength.input.addEventListener('input', () => edit((k) => { host.settings[k].boil = { ...host.settings[k].boil, strength: +strength.input.value }; }));
  pSize.input.addEventListener('input', () => edit((k) => { host.settings[k].pSize = +pSize.input.value; }));
  pOpacity.input.addEventListener('input', () => edit((k) => { host.settings[k].pOpacity = +pOpacity.input.value; }));

  /** Puts the current values in the rows (without rebuilding them, so a slider mid-drag keeps working). */
  function show(): void {
    const t = host.tool(), k = key();
    const lb = host.lastBrush(), g = groupOf(lb), look = host.lassoLook();
    if (isWorn(g) && lb !== worn[g]) {
      worn[g] = lb;
      const btn = toolBtns.get(g)!;
      btn.innerHTML = ICONS[lb];
      btn.title = `${BRUSH_LABELS[lb]} (${BRUSH_GROUP_LABELS[g]})`;
    }
    const inUse = isBrush(t) ? groupOf(t) : null;
    for (const [id, b] of toolBtns) b.classList.toggle('active', isWorn(id) ? id === inUse : id === t);
    if (brushFor !== lb) { brushFor = lb; brushView = null; }
    if (lassoFor !== look) { lassoFor = look; lassoView = null; }
    // Shapes are drawn with a brush of any group; fills and paper lassos have their own boil.
    const strips: BrushGroup | null = t === 'shape' ? brushView ?? g : inUse === 'drawing' ? null : inUse;
    const paint = `${host.color()}|${host.color2()}|${cssVar('--bp-panel', '')}`;
    for (const x of BRUSH_GROUPS) { if (x === strips) groupStrips[x].show(lb, paint); else groupStrips[x].hide(); }
    brushTabs.row.hidden = t !== 'shape';
    if (t === 'shape') brushTabs.mark(strips!);
    shapeRow.hidden = t !== 'shape';
    for (const [s, c] of shapeBtns) c.classList.toggle('on', s === host.shapeKind());
    const loops: LassoGroup | null = t === 'lasso' ? lassoView ?? lassoGroupOf(look) : null;
    lassoTabs.row.hidden = !loops;
    if (loops) lassoTabs.mark(loops);
    lassoRow.hidden = loops !== 'paper';
    for (const [s, c] of lassoBtns) c.classList.toggle('on', s === look);
    for (const x of ['modify', 'material'] as const) { if (x === loops) lassoStrips[x].show(look, paint); else lassoStrips[x].hide(); }
    const st = k ? host.settings[k] : null;
    const isEraser = k === 'eraser';
    title.textContent = !k ? toolLabel(t) : isEraser ? 'Eraser' : k === 'fill' ? toolLabel(t) : t === 'shape' || t === 'lasso' ? `${toolLabel(t)} · ${t === 'lasso' && isLassoBrush(k as LassoLook) ? LASSO_LABELS[k as LassoLook] : BRUSH_LABELS[k as BrushId]}` : BRUSH_LABELS[k as BrushId];
    more.hidden = !k || !(isLookBrush(k) || isMaterial(k) || k === 'torn2');
    size.row.hidden = !st || k === 'fill' || (t === 'lasso' && isLookBrush(k as string));
    opacity.row.hidden = !st || isEraser || k === 'fill';
    boilRow.hidden = strength.row.hidden = !st || isEraser;
    pressHead.hidden = pSize.row.hidden = !st || isEraser || NO_PRESSURE_BRUSHES.includes(k as BrushId) || k === 'fill' || t === 'lasso';
    pOpacity.row.hidden = pSize.row.hidden || !k || evenOpacity(k);
    note.hidden = !!st;
    note.textContent = t === 'eyedropper' ? 'Tap the canvas to take a color.' : t === 'select' ? 'Loop around ink to select it.' : '';
    if (!st) return;
    if (document.activeElement !== size.input) size.input.value = String(sizeToSlider(st.size));
    size.out.textContent = String(clampSize(st.size));
    opacity.input.value = String(Math.round(st.opacity * 100));
    opacity.out.textContent = Math.round(st.opacity * 100) + '%';
    fillBoils(k!);
    boilSel.value = st.boil.type;
    strength.input.value = String(st.boil.strength);
    strength.out.textContent = String(st.boil.strength);
    strength.row.classList.toggle('off', st.boil.type === 'none');
    pSize.input.value = String(st.pSize);
    pSize.out.textContent = pct(st.pSize);
    pOpacity.input.value = String(st.pOpacity);
    pOpacity.out.textContent = pct(st.pOpacity);
  }

  const refreshTool = show;
  function refreshColor(): void {
    current.style.background = host.editColor();
    pair.refresh();
    show(); // the samples are drawn in the colors
    sets.mark();
  }
  refreshTool();
  refreshColor();
  return { root, refreshTool, refreshColor };
}
