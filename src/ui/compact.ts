import { isLookBrush } from '../model/looks';
import { isLassoBrush, isMaterial, LASSO_GROUP_LABELS, LASSO_GROUPS, LASSO_LABELS, lassoGroupOf, type LassoGroup, type LassoLook } from '../model/mixed-media';
import type { BoilType, BrushId } from '../model/types';
import { caret, chips, heading, segment, slider } from './dom';
import { colorPair, colorSetView, wheelButton } from './palette-panel';
import { ICONS } from './icons';
import type { StudioHost } from './studio';
import { cssVar } from './theme';
import {
  BOIL_LABELS, BRUSH_GROUP_LABELS, BRUSH_GROUPS, BRUSH_LABELS, DRAWING_BRUSHES, FIRST_BRUSH, MAX_STRENGTH, NO_PRESSURE_BRUSHES, SHAPE_LABELS,
  RepaintGate, boilsFor, brushesIn, brushTile, clampSize, el, evenOpacity, groupOf, iconButton, isBrush, lassoTile,
  settingsKeyFor, sizeToSlider, sliderToSize, toolLabel, type BrushGroup, type BrushSettings, type SettingsKey, type ShapeKind, type ToolId,
} from './tools';

/**
 * The compact layout: one slim sidebar with everything on it. All the tools as a grid, then the settings of the brush
 * in use (size, opacity, boil, pen pressure), then the colors; in a low window these scroll. Undo, redo and layers stay
 * under them. Bigger things (the color wheel, the pressure curve) open in a popover from their button.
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
  /** Undo and redo turn grey when there is nothing to undo or redo. */
  refreshHistory(canUndo: boolean, canRedo: boolean): void;
}

export const COMPACT_W = 212;
type Slot = ToolId | Exclude<BrushGroup, 'drawing'>;
/** The brush groups with one slot each, wearing the brush last used from it. */
const WORN = BRUSH_GROUPS.filter((g): g is Exclude<BrushGroup, 'drawing'> => g !== 'drawing');
/** The grid: the drawing brushes, a slot for each other group, then the tools. */
const GRID: Slot[] = [...DRAWING_BRUSHES, ...WORN, 'eraser', 'fill', 'lasso', 'eyedropper', 'shape', 'select'];
const isWorn = (s: string): s is Exclude<BrushGroup, 'drawing'> => (WORN as string[]).includes(s);

export function buildCompact(host: CompactHost): Compact {
  const root = el('aside', 'bp-compact'), body = el('div', 'bp-c-body bp-scroll');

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
    const row = el('div', 'bp-c-brushes'), gate = new RepaintGate();
    let btns: [T, HTMLButtonElement][] = [];
    row.hidden = true;
    return {
      row,
      show(on: T | null, paint: string): void {
        row.hidden = false;
        if (gate.changed(paint)) {
          const fresh = all.map((t): [T, HTMLButtonElement] => {
            const c = make(t);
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
  const title = heading('');
  const small = (word: string, name: string, open: (anchor: HTMLElement) => void) => {
    const b = el('button', 'bp-btn small', word);
    b.type = 'button';
    b.title = name;
    b.addEventListener('click', () => open(b));
    return b;
  };
  const more = small('More', 'Every setting of this brush', host.openMore);
  const titleRow = el('div', 'bp-c-head');
  titleRow.append(title, more);
  /** One of a few in a row that stays: `mark` shows which one is on. */
  const row = <T extends string>(all: readonly T[], labels: Record<T, string>, pick: (t: T) => void) => {
    const root = all.length > 4 ? chips(all, labels, all[0], pick, 'four') : segment(all, labels, null, pick, all.length > 3 ? 'two' : '');
    return { row: root, mark: (on: T | null) => { all.forEach((t, i) => root.children[i].classList.toggle('on', t === on)); } };
  };
  const shapes = row<ShapeKind>(['line', 'rect', 'ellipse'], SHAPE_LABELS, (k) => host.setShape(k));
  let lassoView: LassoGroup | null = null, lassoFor = '', brushView: BrushGroup | null = null, brushFor = ''; // tabs picked by hand
  const lassoTabs = row(Object.keys(LASSO_GROUPS) as LassoGroup[], LASSO_GROUP_LABELS, (g) => { lassoView = g; show(); });
  const brushTabs = row(BRUSH_GROUPS, BRUSH_GROUP_LABELS, (g) => { brushView = g; show(); });
  const papers = row(LASSO_GROUPS.paper, LASSO_LABELS as Record<LassoLook, string>, host.setLassoLook);
  const loopMini = (k: LassoLook) => {
    const c = lassoTile(k, host.settings, host.color(), host.color2(), 40, tall(k));
    c.querySelector('.bp-btile-name')?.remove();
    return c;
  };
  const lassoStrips = { modify: strip<LassoLook>(LASSO_GROUPS.modify, loopMini, host.setLassoLook), material: strip<LassoLook>(LASSO_GROUPS.material, loopMini, host.setLassoLook) };

  const bar = (label: string, min: number, max: number, put: (s: BrushSettings, v: number) => void, text?: (v: number) => string) =>
    slider(label, min, max, min, (v) => edit((k) => put(host.settings[k], v)), text);
  const size = bar('Size', 0, 1000, (s, v) => { s.size = sliderToSize(v); });
  const opacity = bar('Opacity', 1, 100, (s, v) => { s.opacity = v / 100; }, (v) => v + '%');
  const boilRow = el('label', 'bp-c-boil'), boilSel = el('select');
  let boils = '';
  /** The boils this brush can have. */
  const fillBoils = (k: SettingsKey) => {
    const types = boilsFor(k);
    if (boils === types.join()) return;
    boils = types.join();
    boilSel.replaceChildren(...types.map((t) => { const o = el('option', '', BOIL_LABELS[t]); o.value = t; return o; }));
  };
  boilRow.append(el('span', '', 'Boil'), boilSel, caret());
  const strength = bar('Strength', 0, MAX_STRENGTH, (s, v) => { s.boil = { ...s.boil, strength: v }; }, String);
  const pressHead = el('div', 'bp-c-head');
  pressHead.append(heading('Pressure'), small('Curve', 'How hard you press, and what you get', host.openCurve));
  const pct = (v: number) => (v ? v + '%' : 'Off');
  const pSize = bar('Size', 0, 100, (s, v) => { s.pSize = v; }, pct);
  const pOpacity = bar('Opacity', 0, 100, (s, v) => { s.pOpacity = v; }, pct);
  const note = el('p', 'bp-note');

  const settingsBox = el('section', 'bp-c-part'), pressBox = el('section', 'bp-c-part');
  settingsBox.append(titleRow, shapes.row, lassoTabs.row, papers.row, lassoStrips.modify.row, lassoStrips.material.row, brushTabs.row, ...BRUSH_GROUPS.map((g) => groupStrips[g].row), size.row, opacity.row, boilRow, strength.row, note);
  pressBox.append(pressHead, pSize.row, pOpacity.row);

  // ---- colors ----
  const colorHead = el('div', 'bp-c-colorhead');
  const current = wheelButton('Any color (color wheel)', () => host.openWheel(current.root));
  const sets = colorSetView((c) => host.setColor(c), host.editColor);
  const pair = colorPair(host);
  colorHead.append(current.root, pair.root);
  const colors = el('section', 'bp-c-part bp-c-colors');
  colors.append(colorHead, sets.root);

  // ---- actions ----
  const actions = el('div', 'bp-c-actions');
  const undo = iconButton('undo', 'Undo', 'bp-btn fill');
  const redo = iconButton('redo', 'Redo', 'bp-btn fill');
  const layers = iconButton('layers', 'Layers', 'bp-btn fill');
  undo.addEventListener('click', () => host.undo());
  redo.addEventListener('click', () => host.redo());
  layers.addEventListener('click', () => host.openLayers(layers));
  actions.append(undo, redo, layers);

  body.append(grid, settingsBox, pressBox, colors);
  root.append(body, actions);

  // ---- behaviour ----
  const key = (): SettingsKey | null => settingsKeyFor(host.tool(), host.lastBrush(), host.lassoLook());
  const edit = (fn: (k: SettingsKey) => void) => { const k = key(); if (!k) return; fn(k); host.settingsChanged(); show(); };
  boilSel.addEventListener('change', () => edit((k) => { host.settings[k].boil = { ...host.settings[k].boil, type: boilSel.value as BoilType }; }));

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
    shapes.row.hidden = t !== 'shape';
    shapes.mark(host.shapeKind());
    const loops: LassoGroup | null = t === 'lasso' ? lassoView ?? lassoGroupOf(look) : null;
    lassoTabs.row.hidden = !loops;
    if (loops) lassoTabs.mark(loops);
    papers.row.hidden = loops !== 'paper';
    papers.mark(look);
    for (const x of ['modify', 'material'] as const) { if (x === loops) lassoStrips[x].show(look, paint); else lassoStrips[x].hide(); }
    const st = k ? host.settings[k] : null;
    const isEraser = k === 'eraser';
    title.textContent = !k ? toolLabel(t) : isEraser ? 'Eraser' : k === 'fill' ? toolLabel(t) : t === 'shape' || t === 'lasso' ? `${toolLabel(t)} · ${t === 'lasso' && isLassoBrush(k as LassoLook) ? LASSO_LABELS[k as LassoLook] : BRUSH_LABELS[k as BrushId]}` : BRUSH_LABELS[k as BrushId];
    more.hidden = !k || !(isLookBrush(k) || isMaterial(k) || k === 'torn2');
    size.row.hidden = !st || k === 'fill' || (t === 'lasso' && isLookBrush(k as string));
    opacity.row.hidden = !st || isEraser || k === 'fill';
    boilRow.hidden = strength.row.hidden = !st || isEraser;
    pressBox.hidden = !st || isEraser || NO_PRESSURE_BRUSHES.includes(k as BrushId) || k === 'fill' || t === 'lasso';
    pOpacity.row.hidden = !k || evenOpacity(k);
    note.hidden = !!st;
    note.textContent = t === 'eyedropper' ? 'Tap the canvas to take a color.' : t === 'select' ? 'Loop around ink to select it.' : '';
    if (!st) return;
    if (document.activeElement !== size.input) size.set(sizeToSlider(st.size));
    size.out.textContent = String(clampSize(st.size));
    opacity.set(Math.round(st.opacity * 100));
    fillBoils(k!);
    boilSel.value = st.boil.type;
    strength.set(st.boil.strength);
    strength.row.classList.toggle('off', st.boil.type === 'none');
    pSize.set(st.pSize);
    pOpacity.set(st.pOpacity);
  }

  const refreshTool = show;
  function refreshColor(): void {
    current.show(host.editColor());
    pair.refresh();
    show(); // the samples are drawn in the colors
    sets.mark();
  }
  refreshTool();
  refreshColor();
  const refreshHistory = (canUndo: boolean, canRedo: boolean) => { undo.disabled = !canUndo; redo.disabled = !canRedo; };

  return { root, refreshTool, refreshColor, refreshHistory };
}
