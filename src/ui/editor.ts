import { canPlaceSticker, expandStickers, placeSticker, stickerFrame, stickerKeyAt, thinPath, type Sticker } from '../model/sticker';
import { stickerFor } from '../storage/db';
import { loadStickerAssets, openStickerLibrary, saveDrawingAsSticker, stickerSaveMessage } from './stickers';
import { GestureTracker } from '../input/gestures';
import { PenTracker, guardTouches } from '../input/pointer';
import type { Sound } from '../model/types';
import { FingerHold, FINGER_HOLD_MS, FINGER_HOLD_SLOP_PX } from '../input/finger-hold';
import { floodFill, growFill } from '../model/flood';
import { History, assetsInUse } from '../model/history';
import { mul, pointsBox } from '../model/geometry';
import { addImageLayer, appendItem, getLayer, moveLayer, newId, updateLayer, viewItems } from '../model/project';
import { lassoSelect, transformItems } from '../model/select';
import { boilFrameAt, slowestBoil } from '../model/timing';
import {
  ANIM_FPS, MAX_ANIM_FRAMES, animHold, animOf, atFrame, copyFrame, deleteFrame, frameCount, frameSig, frameTag, insertFrame, insertFrameAt, insertHold,
  isAnimated, moveFrame, pasteFrame, setFrameTag, type FrameClip,
  isVideo, layerHasContent, modifyLayer, setAnim, setAnimated, skinOf, storeFrame, undoFps,
} from '../model/anim';
import {
  beginDrawing, deleteRun, endHere, holdBlanks, isHeld, onionRuns, pasteRun, playFrameAt, playRange, repeatToEnd, runAt, runsOf, setExposure,
} from '../model/cels';
import { addVideoLayer, atMoment, playMoment, smoothRate, videoAssetsAt, videoPlaces, videosIn } from '../model/video';
import { isLookBrush, isLookItem, kindOf, plainItem } from '../model/looks';
import {
  coversArea, effectDepth, inksOf, isLassoBrush, isLassoPaper, LASSO_LOOKS, LASSO_NOTES, LASSO_PAPER, lassoPaperItem, recolored, roughenLoop, shapeArea, type LassoLook,
} from '../model/mixed-media';
import { openVideoImport, soundName } from './import-video';
import { isAudioFile, playPass, sanitizeSound } from '../model/sound';
import { peaksOf, SoundError, SoundPlayer, takeSound } from '../media/sound';
import { isVideoFile } from '../model/video-sampling';
import { NEW_SCAN, setScan, sheetEdge, withEdge } from '../model/scan';
import { hasTape, peelTape } from '../model/peel';
import {
  IDENTITY, isPlaced, type BrushId, type PaperType, type DrawingLayer, type DrawItem, type EraseItem, type FillEffect, type ImageLayer, type FillItem, type Item, type LookBrush, type Mat2D, type Project, type ShapeItem, type StrokeItem, type Timing,
  type StickerLayer,
} from '../model/types';
import { decodeBitmap } from '../render/assets';
import { drawItem, type AssetCache } from '../render/brushes';
import { mergeLayout } from '../model/merge';
import { drawOp } from '../render/torn';
import { Compositor } from '../render/compositor';
import { canvasToScreen, fitView, zoomAround, type View } from '../render/view';
import { openImageImport } from './import-image';
import { MAX_LAYERS, openLayersPanel, type LayersCtx } from './layers-panel';
import { loadSavedBrushes, nextBrushName, saveSavedBrushes, type SavedBrush } from './saved-brushes';
import { buildStudio, type Studio } from './studio';
import { buildCompact, type Compact } from './compact';
import { colorWheel } from './color-wheel';
import { curveEditor } from './pressure-ui';
import { buildPalette, rgbToHex } from './palette-panel';
import { LiveStroke } from './live-stroke';
import { ease, TRACE_MOTIONS, traceStroke, type TraceMode, type TraceMotion, type TraceSpeed } from '../model/trace';
import { openExportDialog } from './export-dialog';
import { Popover } from './popover';
import { SelectionOverlay } from './selection';
import { FRAME_TAGS, TAG_COLORS, buildTimeline } from './timeline';
import { looksReady, withoutLooks } from '../render/small';
import { edgeChoices } from './scan-edge';
import { celThumb, frameThumb, paintLayers } from '../storage/thumb';
import { imageEraseMatrix } from '../model/image-erase';
import { cssVar, SCHEMES, SCHEME_IDS, SCHEME_LABELS, applyScheme, loadScheme, saveScheme, type SchemeId } from './theme';
import { alphaFactor, loadCurve, saveCurve, sizeFactor, type PressureCurve } from '../model/pressure';
import { PAPER_LABELS, PAPER_TYPES, paperTile } from '../render/paper';
import {
  BOIL_LABELS, BRUSHES, MAX_SIZE, SHAPE_LABELS, brushPanel, brushPicker, buildRail, chips, el, iconButton, isBrush, lassoPicker, loadSettings,
  safeStorage, saveSettings, settingsKeyFor, sizeToSlider, sliderToSize, strokeExtras, type BrushSettings, type PickerHost, type RailSlot, type SettingsKey, type ShapeKind, type ToolId,
} from './tools';

export type { ToolId } from './tools';

export interface EditorAssets extends AssetCache {
  put(id: string, bmp: ImageBitmap): void;
  /** Optional: keep the encoded mask PNG so it can be persisted (Task 11). */
  putBlob?(id: string, blob: Blob): void;
  /** Optional: the stored file of an asset (to copy it into a sticker). */
  blob?(id: string): Blob | undefined;
  /** Optional: let go of an asset nothing shows any more (not even an undo step). */
  release?(id: string): void;
}

export interface EditorDeps {
  assets: EditorAssets;
  onChange(p: Project): void;
  onBack(): void;
  /** A video or photo to import as soon as the editor opens (a new drawing made for it). */
  startFile?: Blob;
  /** The start clip's import was cancelled and the new drawing is still empty: it can be removed. */
  onStartFileDropped?(): void;
}

const TOOL_KEY = 'boilpaint.tool.v1';
const LAYOUT_KEY = 'boilpaint.layout.v1'; // 'simple' (rail + palette), 'compact' (one slim sidebar) or 'studio' (two sidebars)
const UI_SCALE_KEY = 'boilpaint.uiscale.v1';
const TOPBAR_KEY = 'boilpaint.topbar.v1'; // 'hidden' or anything else
type Layout = 'simple' | 'compact' | 'studio';
const LAYOUT_LABELS: Record<Layout, string> = { simple: 'Simple', compact: 'Sidebar', studio: 'Studio' };
const UI_MIN = 70, UI_MAX = 150;
const HAND_KEY = 'boilpaint.hand.v1'; // 'left': tools on the right, colors on the left
const HOLDS: Timing['hold'][] = [1, 2, 3, 4];
const MIN_FRAMES = 2, MAX_FRAMES = 8;
const DUP_OFFSET = 20; // canvas px a duplicate is nudged by
const TAP_SLOP_PX = 6; // CSS px: a popover-dismissing press that moves less than this leaves no ink
const HOLD_MS = FINGER_HOLD_MS; // pen held still this long at the start of a stroke picks a color instead (same as a finger)
const HOLD_SLOP_PX = FINGER_HOLD_SLOP_PX; // CSS px the pen may wander and still count as held
const SIZE_SLIDE_PX = 400; // CSS px of three-finger slide that covers the whole size range
const SLIDER_STEPS = 1000; // matches tools.ts sliderToSize

/**
 * What the pen is doing. `preview` draws ink on the overlay; a modifier has none (it changes the picture itself, see
 * liveLook). `as`: a shape or loop of a material or modifier is put down as this stroke.
 */
type Live =
  | { kind: 'stroke'; item: StrokeItem; predicted: number[]; preview: LiveStroke | null; times: number[] /* when each point came, ms */ }
  | { kind: 'erase'; item: EraseItem; predicted: number[]; preview: LiveStroke }
  | { kind: 'shape'; item: ShapeItem; as?: StrokeItem }
  | { kind: 'pick' }
  | { kind: 'lassofill'; points: number[]; as?: StrokeItem }
  | { kind: 'path'; id: string; points: number[] }
  | { kind: 'filltap'; x: number; y: number }
  | { kind: 'lasso' }
  | { kind: 'seldrag' };

const r2 = (v: number) => Math.round(v * 100) / 100;
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const viewMatrix = (v: View): Mat2D => {
  const c = Math.cos(v.rotation) * v.scale, s = Math.sin(v.rotation) * v.scale;
  return [c, s, -s, c, v.tx, v.ty];
};

export function openEditor(root: HTMLElement, project: Project, deps: EditorDeps): { close(): void } {
  // ---------- state ----------
  // `full` is the whole project (every animation frame); `p` is the view of the frame being drawn (model/anim.ts).
  let full = project;
  let cur = 0; // animation frame shown
  let p = atFrame(full, cur);
  const history = new History(full, 100);
  let preparedFor = -1, prepareMs = 0; // the frame whose next one was built ahead during playback; how long that took
  let playU = 0, shownVideo = ''; // how far through the frame shown a full-speed video is, and its picture on screen
  let playing = false, playT0 = 0, playV0 = 0; // playback clock: started at playT0 from video frame playV0
  let onions: { key: string; canvas: OffscreenCanvas | null }[] = []; // onion-skin images, newest first (see onionImage)
  let onionTimer = 0;
  let onionPlan: { of: Project; cur: number; key: string; steps: { items: Item[]; color: string; alpha: number }[] } | null = null; // (asked for on every pen move)
  const settings = loadSettings();
  let curve: PressureCurve = loadCurve(safeStorage()); // pen pressure curve, shared by all brushes
  const savedTool = loadToolState();
  let tool: ToolId = savedTool.tool;
  let lastBrush: BrushId = savedTool.lastBrush;
  let shapeKind: ShapeKind = savedTool.shape;
  let lassoLook: LassoLook = savedTool.lasso;
  const savedBrushes: SavedBrush[] = loadSavedBrushes();
  let activeSaved: SavedBrush | null = null;
  let stashed: BrushSettings | null = null; // the brush's own settings while a saved brush borrows its slot
  let toolBeforePick: ToolId | null = null;
  let hiddenIds: string[] | null = null; // items drawn by the selection overlay instead of GL
  let imagePreview: { layerId: string; m: Mat2D } | null = null;
  let live: Live | null = null;
  /** A new drawing being started on a held frame: how things were, and how they are while the pen is down (not an undo step yet). */
  let fresh: { before: Project; now: Project; note?: string } | null = null;
  let previewed: Project | null = null; // a layer's effect while its slider moves
  let lookDue = false, lookShown = false; // a modifier under the pen (or being moved): the picture is behind it, or shows it
  let lookAt = 0, lookMs = 0; // when the picture last followed it, and how long that took
  let pathFor: string | null = null; // a sticker waiting for its path: the next line drawn is the path
  /** Brush strokes become animations along themselves (see model/trace.ts). Off each time a drawing opens. */
  let trace: TraceMode | null = null, traceSpeed: TraceSpeed = 'mine';
  const MOTION_KEY = 'boilpaint.linemotion.v1';
  let traceMotion: TraceMotion = TRACE_MOTIONS.find((m) => m === safeStorage()?.getItem(MOTION_KEY)) ?? 'hand';
  /** The last moving line, while nothing else has changed since: new settings remake it. */
  let traced: { before: Project; after: Project; layerId: string; item: StrokeItem; times: number[]; at: number } | null = null;
  let peelBtn: HTMLButtonElement | null = null; // shows while the layer you're on has masking tape on this frame
  /** Shows "Peel tape" when there is masking tape on the layer and frame you're on (not while playing). */
  function syncPeel(): void {
    if (peelBtn) peelBtn.hidden = playing || !hasTape(full, p.activeLayerId, cur);
  }
  let view: View = { scale: 1, tx: 0, ty: 0, rotation: 0 };
  let lastFit: View | null = null; // the view fit() last gave: still that one means nobody zoomed or moved
  let dpr = window.devicePixelRatio || 1;
  let dirty = true, overlayDirty = true, lastBf = -1, raf = 0, closed = false, filling = false, dismissPress = false;
  let exporting = false; // the export dialog is open: the project must not change under it
  let glLost = false; // the GL context is gone (Android drops it in the background) until 'webglcontextrestored'
  let hoverAt: [number, number] | null = null; // where the pen or mouse hovers (canvas px), for the size ring
  let pickPos: [number, number] | null = null; // last eyedropper sample (canvas px), for the loupe
  let hold: { timer: number; x: number; y: number } | null = null; // pending long-press pick
  let sizing: { key: SettingsKey; pos: number } | null = null; // three-finger size slide in progress
  let leftHanded = safeStorage()?.getItem(HAND_KEY) === 'left';
  let focus = false; // everything but the canvas hidden
  let studio: Studio | null = null; // the studio sidebars, built the first time they're shown
  let compact: Compact | null = null; // the compact sidebar, likewise
  let layout: Layout = 'simple';
  let studioOn = false;
  let topHidden = safeStorage()?.getItem(TOPBAR_KEY) === 'hidden';
  let uiScale = (() => {
    const v = Number(safeStorage()?.getItem(UI_SCALE_KEY));
    return Number.isFinite(v) && v >= UI_MIN && v <= UI_MAX ? v : 100;
  })();
  let fitted = true; // the view is the automatic fit (not panned or zoomed by hand), so layout changes may refit it

  // ---------- DOM ----------
  const shell = el('div', 'bp-editor');
  const stage = el('div', 'bp-stage');
  const glCanvas = el('canvas', 'bp-gl');
  const frame = el('div', 'bp-frame');
  const overlay = el('canvas', 'bp-overlay');
  stage.append(glCanvas, frame, overlay);

  const top = el('header', 'bp-topbar');
  const left = el('div', 'bp-group'), center = el('div', 'bp-group bp-center'), right = el('div', 'bp-group');
  const backBtn = iconButton('back', 'Back to projects');
  const timingBtn = iconButton('timing', 'Boil timing');
  const selectBtn = iconButton('select', 'Select');
  const undoBtn = iconButton('undo', 'Undo');
  const redoBtn = iconButton('redo', 'Redo');
  const layersBtn = iconButton('layers', 'Layers');
  const imageBtn = iconButton('image', 'Import a picture, video or sound');
  const stickerBtn = iconButton('sticker', 'Stickers');
  const exportBtn = iconButton('export', 'Export');
  const paperBtn = iconButton('paper', 'Paper');
  const traceBtn = iconButton('trace', 'Moving lines');
  const focusBtn = iconButton('focus', 'Hide everything but the canvas');
  const layoutBtn = iconButton('studio', 'Layout, size of buttons, top bar');
  left.append(backBtn, timingBtn, paperBtn, traceBtn, layoutBtn);
  center.append(selectBtn, undoBtn, redoBtn);
  right.append(focusBtn, layersBtn, imageBtn, stickerBtn, exportBtn);
  top.append(left, center, right);
  const unfocusBtn = iconButton('unfocus', 'Show the tools again', 'bp-btn bp-unfocus');
  const showTopBtn = el('button', 'bp-btn bp-showtop', '⌄');
  showTopBtn.type = 'button';
  showTopBtn.title = 'Show the top bar';
  showTopBtn.setAttribute('aria-label', 'Show the top bar');

  const popover = new Popover(shell);
  const rail = buildRail(onRailPick);
  const railSide = (): 'left' | 'right' => (leftHanded ? 'left' : 'right'); // popovers open toward the canvas
  const palette = buildPalette(popover, () => {
    // Choosing a swatch means "I want to paint": leave non-painting tools (but not mid eyedropper pick).
    refreshSize(); // the chip's dot wears the color
    panelsColor();
    if (live?.kind === 'pick') return;
    if (tool === 'select' && sel.active) return; // keep the selection so Recolor can use the new color
    if (tool === 'eraser' || tool === 'select' || tool === 'eyedropper') setTool(lastBrush, true);
  }, () => (leftHanded ? 'right' : 'left'));
  const toast = el('div', 'bp-toast');
  const bar = el('div', 'bp-selbar');
  const barBtn = (label: string, fn: () => void) => {
    const b = el('button', 'bp-selbtn', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  bar.append(barBtn('Delete', () => selDelete()), barBtn('Duplicate', () => selDuplicate()), barBtn('Recolor', () => selRecolor()));
  bar.hidden = true;
  // Size panel at the foot of the rail: a vertical size slider and a chip showing the brush (tap it for settings).
  const sizeBox = el('div', 'bp-sizebox');
  const sizeRange = el('input', 'bp-vrange');
  sizeRange.type = 'range'; sizeRange.min = '0'; sizeRange.max = String(SLIDER_STEPS);
  sizeRange.setAttribute('aria-label', 'Brush size');
  const chip = el('button', 'bp-chipinfo');
  chip.type = 'button';
  chip.title = 'Brush settings';
  const chipDot = el('span', 'bp-chipdot'), chipSize = el('span', 'bp-chipsize'), chipBoil = el('span', 'bp-chipboil');
  chip.append(chipDot, chipSize, chipBoil);
  sizeBox.append(sizeRange, chip);
  rail.root.appendChild(sizeBox);

  // Frame strip (bottom): play, the frames, add, more.
  const frameBar = el('div', 'bp-framebar');
  const playBtn = el('button', 'bp-fbtn bp-play');
  playBtn.type = 'button';
  const frameList = el('div', 'bp-frames');
  const addFrameBtn = el('button', 'bp-fbtn', '+');
  addFrameBtn.type = 'button'; addFrameBtn.title = 'New frame after this one';
  const dupFrameBtn = el('button', 'bp-fbtn bp-dupframe', '⧉');
  dupFrameBtn.type = 'button'; dupFrameBtn.title = 'New frame, copying this one'; dupFrameBtn.setAttribute('aria-label', dupFrameBtn.title);
  const moreFrameBtn = el('button', 'bp-fbtn', '⋯');
  moreFrameBtn.type = 'button'; moreFrameBtn.title = 'Frame options';
  const animViewBtn = el('button', 'bp-fbtn bp-animview-btn', '▴');
  animViewBtn.type = 'button'; animViewBtn.title = 'Animation view'; animViewBtn.setAttribute('aria-label', 'Animation view');
  frameBar.append(playBtn, frameList, addFrameBtn, dupFrameBtn, moreFrameBtn, animViewBtn);

  // ‹ 3/24 ›: steps through the frames from just under the canvas, where the pen already is.
  const stepper = el('div', 'bp-framestep');
  const stepBtn = (text: string, label: string, by: number) => {
    const b = el('button', 'bp-framestep-btn', text);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', () => goFrame(cur + by));
    return b;
  };
  const stepLabel = el('span', 'bp-framestep-n');
  stepper.append(stepBtn('‹', 'Previous frame', -1), stepLabel, stepBtn('›', 'Next frame', 1));

  const COPY_LAYER_KEY = 'boilpaint.copylayer.v1';
  let copyOnlyLayer = safeStorage()?.getItem(COPY_LAYER_KEY) === '1';

  const HELD_KEY = 'boilpaint.heldframe.v1';
  /** Drawing on a held frame: start a new drawing there (true), or add to the one being held. */
  let newOnHeld = safeStorage()?.getItem(HELD_KEY) !== 'edit';

  // Animation view: a zoomable timeline with frame pictures docked along the bottom (replaces the small bar).
  const ANIMVIEW_KEY = 'boilpaint.animview.v1';
  let animView = safeStorage()?.getItem(ANIMVIEW_KEY) === '1';
  // Frame pictures are kept by what the frame shows (not by its number), so moving, adding or deleting frames reuses them.
  const thumbPool = new Map<string, OffscreenCanvas>();
  let frameKeys: string[] = []; // frame -> content key
  let keyedFull: Project | null = null;
  let loadingFootage = false;
  const sigIds = new WeakMap<object, number>(); // (declared up here: refreshFrames runs during setup)
  let sigNext = 0;
  let frameClip: FrameClip | null = null;
  let celClip: Item[] | null = null; // one copied drawing
  const celPics = new WeakMap<Item[], OffscreenCanvas>(); // the timeline's picture of each drawing
  let thumbTimer = 0;
  let lastStickerKey = ''; // frame pictures waiting to be drawn (declared up here: refreshFrames runs during setup)
  let lastInkAt = 0;
  // The drawing's sound: heard in playback, seen in the timeline. (Declared up here: refreshFrames runs during setup.)
  const player = new SoundPlayer();
  let heardSound: Sound | undefined, heardAnim: unknown = null;
  const waves = new WeakMap<Blob, Float32Array | 'busy' | 'bad'>();
  const soundBlob = () => (full.sound ? deps.assets.blob?.(full.sound.asset) : undefined);
  function soundWave(): Float32Array | null {
    const b = soundBlob();
    if (!b) return null;
    const w = waves.get(b);
    if (w === undefined) {
      waves.set(b, 'busy');
      peaksOf(b).then((x) => { waves.set(b, x); if (!closed) timeline.refresh(); }, (e) => { console.error('sound did not open', e); waves.set(b, 'bad'); });
    }
    return typeof w === 'object' ? w : null;
  }
  /** Starts the sound where the pictures are (also again, when the speed, the looped part or the sound itself changed). */
  function startSound(): void {
    heardSound = full.sound; heardAnim = full.anim;
    const b = soundBlob();
    if (!full.sound || !b || !full.sound.volume || frameCount(full) < 2) { player.stop(); return; }
    const now = () => playV0 / 24 + (performance.now() - playT0) / 1000;
    player.play(full.sound, b, playPass(full), now).catch((e) => console.error('sound did not play', e));
  }

  const timeline = buildTimeline({
    busy: () => !!live && live.kind !== 'pick',
    say: (msg) => say(msg),
    project: () => full,
    current: () => cur,
    fps: () => animOf(full).fps,
    playing: () => playing,
    canPlay: () => canPlay(),
    tag: (f) => frameTag(full, f),
    mark: (t) => {
      const heard = heardAnim === full.anim;
      commitFull(setFrameTag(full, cur, frameTag(full, cur) === t ? null : t));
      if (heard) heardAnim = full.anim; // marking to the beat: the sound plays on
    },
    peaks: () => soundWave(),
    soundMenu: (f, anchor) => openSoundMenu(f, anchor),
    thumb: (f) => thumbPool.get(frameKeys[f]) ?? null,
    cel: (items) => celPics.get(items) ?? null,
    range: () => (animOf(full).range && frameCount(full) > 1 ? playRange(full) : null),
    setRange: (r) => { stopPlay(); setAnimSetting({ range: r ?? undefined }); timeline.refresh(); },
    go: (f) => goFrame(f),
    pick: (id, f) => { stopPlay(); layersCtx.activate(id); goFrame(f); },
    settle: () => endSelection(true),
    edit: (next, f) => { commitFull(next); goFrame(f); },
    exposure: (k) => {
      const a = getLayer(full, full.activeLayerId);
      exposure(k, a && isAnimated(a) ? [a.id] : null);
    },
    addKey: () => addKey(),
    drawingMenu: (id, f, anchor) => openDrawingMenu(id, f, anchor),
    togglePlay: () => (playing ? stopPlay() : startPlay()),
    add: () => addFrame(false),
    copy: () => addFrame(true, copyOnlyLayer),
    menu: (f, anchor) => openFrameMenu(f, anchor),
    more: (anchor) => { if (popover.isFor(anchor)) { popover.close(); return; } stopPlay(); popover.open(anchor, framePanel(), 'above'); },
    leave: () => setAnimView(false),
  });

  peelBtn = el('button', 'bp-peel', 'Peel tape');
  peelBtn.type = 'button';
  peelBtn.title = 'Peel the masking tape off: the paint over it lifts away with it';
  peelBtn.addEventListener('click', () => {
    if (!hasTape(full, p.activeLayerId, cur)) return;
    endSelection(true);
    const next = peelTape(full, p.activeLayerId, cur);
    if (next.layers.length > MAX_LAYERS) { say(`Peeling needs a new layer: layer limit reached (${MAX_LAYERS})`); return; }
    commitFull(next);
    say('Tape peeled');
  });
  syncPeel();
  // While lines move, a pill over the canvas says so and turns it off.
  const tracePill = el('button', 'bp-peel bp-tracepill');
  tracePill.type = 'button';
  tracePill.title = 'Back to normal lines';
  tracePill.hidden = true;
  tracePill.addEventListener('click', () => { popover.close(); setTrace(null); });
  shell.append(stage, stepper, peelBtn, tracePill, top, rail.root, palette.root, frameBar, timeline.root, bar, toast, unfocusBtn, showTopBtn);
  shell.classList.toggle('bp-animview', animView);
  shell.style.setProperty('--bp-ui', String(uiScale / 100));
  shell.classList.toggle('bp-notop', topHidden);
  root.appendChild(shell);
  shell.classList.toggle('bp-lefty', leftHanded);

  const octx = overlay.getContext('2d')! as unknown as OffscreenCanvasRenderingContext2D;

  /** Selected items are drawn by the selection overlay while they move, so GL gets the project without them. */
  function pushGL(): void {
    let q = previewed ?? p;
    lookDue = false;
    const on = getLayer(q, q.activeLayerId);
    if (hiddenIds?.length && on?.kind === 'drawing') {
      // Modifiers stay in the picture while they are selected, and move there.
      const picked = new Set(hiddenIds), m = sel.pending ? sel.matrix : null;
      q = viewItems(q, on.id, on.items.flatMap((it): Item[] => (!picked.has(it.id) ? [it] : !isLookItem(it) ? [] : [m ? { ...it, transform: mul(m, it.transform) } : it])));
    }
    const look = liveLook();
    lookShown = !!look;
    if (look && on?.kind === 'drawing') q = viewItems(q, on.id, [...on.items, look]);
    const moving = imagePreview ? getLayer(p, imagePreview.layerId) : undefined;
    // A sticker being moved leaves the GL picture (re-rastering all its pieces every move is too slow on a tablet):
    // the overlay shows a snapshot of it where it is going.
    if (moving?.kind === 'sticker') q = { ...q, layers: q.layers.filter((l) => l.id !== moving.id) };
    else if (imagePreview) q = updateLayer(q, imagePreview.layerId, { transform: mul(imagePreview.m, (moving as { transform: Mat2D }).transform) });
    dirty = true;
    // While exporting the editor's rasters are released (the export needs the memory); closing the dialog rebuilds them.
    if (exporting || glLost) return;
    if (playing) q = atMoment(q, cur, playU);
    shownVideo = videoAssetsAt(full, cur, playing ? playU : undefined).join();
    q = expandStickers(q, stickerClock());
    lastStickerKey = stickerKey(stickerClock());
    compositor.setProject(q, deps.assets);
    wantVideo();
  }
  /**
   * Video frames decode on demand: ask for the one shown plus a few around it (more ahead while playing), and show the
   * current one as soon as it arrives if it wasn't ready.
   */
  function wantVideo(): void {
    const ensure = deps.assets.ensure;
    if (!ensure || !full.layers.some(isVideo)) return;
    const at = cur, u = playing ? playU : undefined, rate = playing ? smoothRate(full) : 0;
    const two = videosIn(full).filter((l) => l.visible).length > 1; // both of them have to fit in the window of decoded pictures
    const ready = () => videoAssetsAt(full, at, u).every((id) => deps.assets.get(id));
    const missing = !ready();
    const ids: string[] = [];
    if (rate) {
      // Full-speed video: the next few of its own pictures, soonest last (the window keeps those longest).
      const v = ((performance.now() - playT0) * 24) / 1000 + playV0;
      for (let k = two ? 6 : 10; k > 0; k--) { const m = playMoment(full, v + (k * 24) / rate); ids.push(...videoAssetsAt(full, m.cel, m.u)); }
    } else for (let d = -1; d <= (playing ? (two ? 5 : 8) : 2); d++) if (d) ids.push(...videoAssetsAt(full, at + d));
    ids.push(...videoAssetsAt(full, at, u)); // newest last: the window keeps it longest
    void ensure.call(deps.assets, ids).then(() => { if (missing && !closed && at === cur && u === (playing ? playU : undefined) && ready()) pushGL(); });
  }
  // No WebGL2 (or the canvas is over this GPU's limit): undo what was set up and let the caller recover.
  let compositor!: Compositor;
  /** The picture on screen never waits for a look to be made ready: it goes in once it is. */
  const startGL = (): Compositor => { const c = new Compositor(glCanvas); c.lazyLooks = true; return c; };
  try {
    compositor = startGL();
    pushGL();
  } catch (e) {
    compositor?.dispose();
    // The constructor may have thrown after taking the context: release it so it isn't leaked.
    try { glCanvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* nothing to release */ }
    popover.dispose();
    shell.remove();
    throw e;
  }

  // Android drops GL contexts of backgrounded apps. Keep the drawing: wait for the restore, then rebuild everything.
  const onContextLost = (e: Event) => {
    if (closed) return;
    e.preventDefault(); // without this the context is never restored
    glLost = true;
  };
  const onContextRestored = () => {
    if (closed) return;
    try {
      compositor = startGL();
      glLost = false;
      pushGL();
    } catch (err) {
      console.error('GL restore failed', err);
      say("Graphics stopped — go back and reopen the drawing");
    }
  };
  glCanvas.addEventListener('webglcontextlost', onContextLost);
  glCanvas.addEventListener('webglcontextrestored', onContextRestored);

  const sel: SelectionOverlay = new SelectionOverlay({
    view: () => view,
    dpr: () => dpr,
    assets: deps.assets,
    changed: () => {
      overlayDirty = true;
      const want = sel.isImage && sel.pending ? { layerId: p.activeLayerId, m: sel.matrix } : null;
      if (want || imagePreview) { imagePreview = want; pushGL(); }
      else if (hiddenIds && sel.modifies) lookDue = true;
      updateUndo();
    },
    onCommit: (m, ids) => commitSelection(m, ids),
  });

  setTool(tool);
  updateUndo();

  // ---------- project changes ----------
  let refreshPopLayers: (() => void) | null = null;
  const refreshLayers = () => { refreshPopLayers?.(); studio?.refreshLayers(); };
  function changed(): void {
    previewed = null;
    syncPeel();
    preparedFor = -1; // an edit while playing: build the next drawing again
    deps.onChange(full);
    refreshFrames();
    if (sel.isImage && !sel.dragging) sel.clear(); // the layer or its transform may have changed
    pushGL();
    syncSelect();
    updateUndo();
    refreshLayers();
  }

  /** An edit of the frame being drawn (`next` is a frame view): one undo step. */
  function commitProject(next: Project): void {
    if (next === p) return;
    full = storeFrame(next, cur);
    p = atFrame(full, cur);
    history.push(full);
    changed();
  }

  /** An edit of the whole project (frames added, removed, moved…): one undo step. */
  function commitFull(next: Project): void {
    if (next === full) return;
    endSelection(true);
    full = next;
    cur = Math.min(cur, frameCount(full) - 1);
    p = atFrame(full, cur);
    history.push(full);
    changed();
  }

  /** Timing, speed and onion skin are settings, not edits: undo/redo keep the current ones. */
  function restore(r: Project | null): void {
    if (!r) return;
    const same = r.timing.hold === full.timing.hold && r.timing.frames === full.timing.frames;
    let next: Project = same ? r : { ...r, timing: { ...full.timing } };
    next = { ...next, paper: full.paper, scan: full.scan }; // paper and Print & scan are settings too
    const a = animOf(full);
    if (next.anim || full.anim) next = setAnim(next, { fps: undoFps(r, full), onion: a.onion, pingpong: a.pingpong, range: a.range, skin: a.skin }); // an import's fps change undoes with it
    full = next;
    cur = Math.min(cur, frameCount(full) - 1);
    p = atFrame(full, cur);
    changed();
  }

  // ---------- animation frames ----------
  function goFrame(f: number, fromPlayback = false): void {
    const n = frameCount(full);
    const next = ((f % n) + n) % n;
    if (!fromPlayback) stopPlay();
    if (next === cur || (live && live.kind !== 'pick')) return; // the pen is down: the frame under it stays
    if (!fromPlayback) endSelection(true);
    cur = next;
    p = atFrame(full, cur);
    previewed = null;
    overlayDirty = true;
    pushGL();
    refreshFrames();
    if (!fromPlayback) { syncSelect(); refreshLayers(); syncPeel(); }
  }
  /** Seconds into the animation: where animated stickers are in their own loops. */
  function stickerClock(): number {
    const h = animHold(animOf(full));
    if (!playing || (animOf(full).range && frameCount(full) < 2)) return playing ? playV0 / 24 + (performance.now() - playT0) / 1000 : (cur * h) / 24;
    const t = playV0 / 24 + (performance.now() - playT0) / 1000;
    return animOf(full).range ? (cur * h) / 24 + (t % (h / 24)) : t; // looping a part: stickers stay with the frame shown
  }
  /** Which frame each animated sticker shows at t ('' with none), so playback re-sends only when one changes. */
  function stickerKey(t: number): string {
    return stickerKeyAt(full, t);
  }
  const canPlay = () => frameCount(full) >= 2 || full.layers.some((l) => l.kind === 'sticker' && l.count > 1);
  function startPlay(): void {
    if (!canPlay() || playing) return;
    endSelection(true);
    popover.close();
    playing = true;
    playU = 0;
    heardAnim = null;
    preparedFor = -1; prepareMs = 0;
    playT0 = performance.now();
    const [from, to] = playRange(full);
    playV0 = (cur >= from && cur <= to ? cur - from : 0) * animHold(animOf(full));
    startSound();
    overlayDirty = true;
    refreshFrames();
    syncPeel();
  }
  function stopPlay(): void {
    if (!playing) return;
    playing = false;
    player.stop();
    overlayDirty = true;
    dirty = true; // back to the straight sheet
    if (smoothRate(full) || full.layers.some((l) => l.kind === 'sticker')) pushGL(); // stickers and full-speed video back to the shown frame's moment
    syncSelect(); // a picture or sticker gets its move box back
    refreshFrames();
    refreshLayers();
    syncPeel();
  }
  /** `onlyLayer`: the ⧉ buttons' setting (copy just the layer you're on); Duplicate always copies everything. */
  function addFrame(copy: boolean, onlyLayer = false): void {
    if (frameCount(full) >= MAX_ANIM_FRAMES) { say(`Frame limit reached (${MAX_ANIM_FRAMES})`); return; }
    stopPlay();
    const active = getLayer(full, full.activeLayerId);
    if (active?.kind !== 'drawing' && !full.layers.some(isAnimated)) { say('Pick a drawing layer to animate'); return; }
    const one = copy && onlyLayer && active?.kind === 'drawing' ? full.activeLayerId : undefined; // a picture layer on top: copy all
    endSelection(true);
    // The new frame goes on showing the drawing before it, until you draw on it (or stays blank, in the old way).
    commitFull(copy ? insertFrame(full, cur, true, full.activeLayerId, one) : newOnHeld ? insertHold(full, cur, full.activeLayerId) : insertFrame(full, cur, false, full.activeLayerId));
    goFrame(cur + 1);
    if (frameCount(full) === 2 && !copy) say(newOnHeld ? 'Frame 2 — draw on it to make a keyframe' : 'Frame 2 — the layer you draw on is now animated');
  }
  let lastFramesKey = '';
  function refreshFrames(): void {
    const n = frameCount(full);
    const wasHidden = stepper.hidden;
    stepper.hidden = n < 2 || playing;
    stepLabel.textContent = `${cur + 1} / ${n}`;
    if (wasHidden !== stepper.hidden) requestAnimationFrame(() => { if (fitted) setView(fit()); else placeStepper(); }); // after setup; make room
    playBtn.textContent = playing ? '❚❚' : '▶';
    playBtn.title = playing ? 'Pause' : 'Play';
    playBtn.disabled = !canPlay();
    moreFrameBtn.disabled = false;
    addFrameBtn.disabled = dupFrameBtn.disabled = n >= MAX_ANIM_FRAMES;
    const key = `${n}`;
    if (key !== lastFramesKey) {
      lastFramesKey = key;
      frameList.replaceChildren();
      for (let i = 0; i < n; i++) {
        const b = el('button', 'bp-frame-n', String(i + 1));
        b.type = 'button';
        b.addEventListener('click', () => (i === cur && !playing ? openFrameMenu(i, b) : goFrame(i)));
        frameList.appendChild(b);
      }
    }
    const act = getLayer(full, full.activeLayerId);
    // (the small bar rests while the timeline is open; closing the timeline refreshes it)
    if (!animView) frameList.querySelectorAll<HTMLElement>('.bp-frame-n').forEach((b, i) => {
      b.classList.toggle('on', i === cur);
      const tag = frameTag(full, i);
      b.classList.toggle('tagged', !!tag);
      const an = !!act && isAnimated(act);
      b.classList.toggle('held', an && isHeld(act, i));
      b.classList.toggle('key', an && !isHeld(act, i));
    });
    timeline.refresh();
    if (animView && !playing) remapThumbs();
    scheduleThumbs();
    scheduleOnion();
    if (!animView) (frameList.children[cur] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
  playBtn.addEventListener('click', () => (playing ? stopPlay() : startPlay()));
  addFrameBtn.addEventListener('click', () => addFrame(false));
  dupFrameBtn.addEventListener('click', () => addFrame(true, copyOnlyLayer));
  moreFrameBtn.addEventListener('click', () => {
    if (popover.isFor(moreFrameBtn)) { popover.close(); return; }
    stopPlay();
    popover.open(moreFrameBtn, framePanel(), 'above');
  });
  refreshFrames();

  function setAnimView(on: boolean): void {
    animView = on;
    try { safeStorage()?.setItem(ANIMVIEW_KEY, on ? '1' : '0'); } catch { /* not remembered */ }
    popover.close();
    shell.classList.toggle('bp-animview', on);
    refreshFrames();
    if (fitted) setView(fit()); else placeStepper();
  }
  animViewBtn.addEventListener('click', () => setAnimView(true));

  // Frame pictures for the timeline: drawn small with Canvas 2D, a few at a time, only while drawing has paused.
  function scheduleThumbs(delay = 250): void {
    if (!animView || closed || thumbTimer) return;
    thumbTimer = window.setTimeout(pumpThumbs, delay);
  }
  /** A frame's content as a string: objects (item lists, pictures) by identity, so equal frames share one picture. */
  function sigKey(sig: unknown[]): string {
    return sig.map((v) => {
      if (v && typeof v === 'object') {
        let id = sigIds.get(v);
        if (id === undefined) { id = ++sigNext; sigIds.set(v, id); }
        return `o${id}`;
      }
      return `${typeof v}:${String(v)}`;
    }).join('|');
  }
  /** Points every frame at its picture right away (no drawing), and lets go of pictures no frame shows any more. */
  function remapThumbs(): void {
    if (keyedFull === full) return;
    keyedFull = full;
    const n = frameCount(full);
    frameKeys = Array.from({ length: n }, (_, f) => sigKey(frameSig(full, f)));
    const used = new Set(frameKeys);
    for (const k of thumbPool.keys()) if (!used.has(k)) thumbPool.delete(k);
    timeline.refreshThumbs();
  }
  function pumpThumbs(): void {
    thumbTimer = 0;
    if (!animView || closed) return;
    if (document.hidden) { scheduleThumbs(1000); return; }
    if (live || playing || performance.now() - lastInkAt < 800) { scheduleThumbs(400); return; }
    remapThumbs();
    const n = frameCount(full);
    const order = Array.from({ length: n }, (_, i) => (cur + i) % n); // the current frame first, then onwards
    const t0 = performance.now();
    let made = 0, left = false;
    // Each drawing's own picture first (small and quick), then the whole frames'.
    for (const l of full.layers) {
      const lists = l.kind !== 'drawing' ? [] : isAnimated(l) ? runsOf(l).map((r) => l.frames[r.start]) : [l.items];
      for (const items of lists) {
        if (!items.length || celPics.has(items)) continue;
        if (made && performance.now() - t0 > 8) { left = true; break; }
        celPics.set(items, celThumb(full, items, deps.assets));
        made++;
      }
    }
    for (const f of order) {
      const key = frameKeys[f];
      if (!key || thumbPool.has(key)) continue;
      // Footage decodes on demand: fetch it first (one frame at a time), the picture follows.
      const missing = videoAssetsAt(full, f).filter((id) => !deps.assets.get(id));
      if (missing.length) {
        if (!loadingFootage && deps.assets.ensure) {
          loadingFootage = true;
          void deps.assets.ensure(missing).catch(() => {}).finally(() => { loadingFootage = false; scheduleThumbs(30); });
        }
        left = true;
        continue;
      }
      if (made && performance.now() - t0 > 8) { left = true; break; } // keep each slice short
      const pic = frameThumb(full, f, deps.assets, 96);
      if (!pic) { left = true; continue; } // a look in it isn't ready yet
      thumbPool.set(key, pic);
      made++;
      if (performance.now() - t0 > 8) { left = true; break; } // one slow picture is the whole slice
    }
    if (made) timeline.refreshThumbs();
    if (left && !loadingFootage) scheduleThumbs(made ? 30 : 400);
  }

  /** The menu of the frame you are on: tapped again in the bar or the timeline. */
  function openFrameMenu(f: number, anchor: HTMLElement): void {
    if (popover.isFor(anchor)) { popover.close(); return; }
    if (performance.now() - popover.dismissedAt < 500) return; // this tap put a menu away
    endSelection(true);
    stopPlay();
    const n = frameCount(full);
    const box = el('div', 'bp-panel bp-framemenu');
    box.appendChild(el('div', 'bp-panel-title', `Frame ${f + 1} of ${n}, every layer`));
    const row = el('div', 'bp-frame-actions');
    const act = (label: string, fn: () => void, disabled = false) => {
      const b = el('button', 'bp-chip', label);
      b.type = 'button';
      b.disabled = disabled;
      b.addEventListener('click', () => { popover.close(); fn(); });
      row.appendChild(b);
    };
    const full_ = n >= MAX_ANIM_FRAMES;
    const animates = () => {
      const active = getLayer(full, full.activeLayerId);
      if (active?.kind !== 'drawing' && !full.layers.some(isAnimated)) { say('Pick a drawing layer to animate'); return false; }
      return true;
    };
    act('Duplicate', () => { if (cur !== f) goFrame(f); addFrame(true); }, full_);
    act('Delete', () => commitFull(deleteFrame(full, f)), n <= 1);
    act('◀ Move', () => { commitFull(moveFrame(full, f, f - 1)); goFrame(f - 1); }, f === 0);
    act('Move ▶', () => { commitFull(moveFrame(full, f, f + 1)); goFrame(f + 1); }, f >= n - 1);
    act('Blank before', () => { if (!animates()) return; commitFull(insertFrameAt(full, f, null, full.activeLayerId)); goFrame(f); }, full_);
    act('Blank after', () => { if (!animates()) return; commitFull(insertFrameAt(full, f + 1, null, full.activeLayerId)); goFrame(f + 1); }, full_);
    act('Empty keyframe', () => { if (cur !== f) goFrame(f); addKey(); }, n < 2);
    act('Copy', () => { frameClip = copyFrame(full, f); say(`Frame ${f + 1} copied`); }, !full.layers.some(isAnimated));
    act('Paste over', () => { if (frameClip) commitFull(pasteFrame(full, f, frameClip)); }, !frameClip);
    box.appendChild(row);
    box.append(el('div', 'bp-row-label bp-sub', 'Color tag'), tagDots(f));
    popover.open(anchor, box, 'above');
  }
  /** The colors to mark frame f with. */
  function tagDots(f: number): HTMLElement {
    const tags = el('div', 'bp-tagrow');
    const cur_ = frameTag(full, f);
    for (const t of [null, ...FRAME_TAGS] as const) {
      const b = el('button', 'bp-tagdot' + (t === cur_ ? ' on' : '') + (t ? '' : ' none'));
      b.type = 'button';
      b.setAttribute('aria-label', t ? `Tag ${t}` : 'No tag');
      if (t) b.style.background = TAG_COLORS[t];
      b.addEventListener('click', () => {
        commitFull(setFrameTag(full, f, t)); // an undo step, so undoing something else keeps it
        tags.querySelectorAll('.bp-tagdot').forEach((x) => x.classList.toggle('on', x === b));
      });
      tags.appendChild(b);
    }
    return tags;
  }

  /** The menu of one drawing: tapped again in its layer's row. */
  function openDrawingMenu(id: string, f: number, anchor: HTMLElement): void {
    if (performance.now() - popover.dismissedAt < 500) return; // this tap put a menu away
    stopPlay();
    endSelection(true);
    const l = getLayer(full, id);
    if (l?.kind !== 'drawing') return;
    const box = el('div', 'bp-panel bp-framemenu');
    const row = el('div', 'bp-frame-actions');
    const act = (label: string, fn: () => void, disabled = false) => {
      const b = el('button', 'bp-chip', label);
      b.type = 'button';
      b.disabled = disabled;
      b.addEventListener('click', () => { popover.close(); fn(); });
      row.appendChild(b);
    };
    if (!isAnimated(l)) {
      box.append(el('div', 'bp-panel-title', l.name), el('p', 'bp-note', 'This layer is the same on every frame.'));
      act('Animate this layer', () => commitFull(setAnimated(full, id, true)), frameCount(full) < 2);
    } else {
      const r = runAt(l, f), items = l.frames[f], long = r.end - r.start;
      box.appendChild(el('div', 'bp-panel-title', `${l.name}: ${r.blank ? '◇ empty keyframe' : '◆ keyframe'} on frame ${r.start + 1}${long > 1 ? `, holds to ${r.end}` : ''}`));
      if (f > r.start) act('Empty keyframe here', () => commitFull(beginDrawing(full, id, f)));
      if (!r.blank && f > r.start) act('Copy of it here', () => commitFull(pasteRun(full, id, f, items.slice())));
      act('Copy', () => { celClip = items; say('Keyframe copied'); }, r.blank);
      act('Paste here', () => { if (celClip) commitFull(pasteRun(full, id, f, celClip)); }, !celClip || celClip === items);
      act('Repeat to the end', () => {
        const next = repeatToEnd(full, id, f);
        if (next === full) say('No frames left after it to repeat on');
        else commitFull(next);
      });
      if (f === r.start) act('Make it empty', () => commitFull(endHere(full, id, f)), r.blank);
      act('Delete keyframe', () => commitFull(deleteRun(full, id, f)), r.blank && r.start === 0);
      const filled = holdBlanks(full, id);
      if (filled !== full) act('Remove empty keyframes', () => commitFull(filled));
    }
    box.appendChild(row);
    popover.open(anchor, box, 'above');
  }

  /** An empty keyframe on the layer you are on, here: nothing shows until the next keyframe, or until you draw on it. */
  function addKey(): void {
    stopPlay();
    endSelection(true);
    const l = getLayer(full, full.activeLayerId);
    if (l?.kind !== 'drawing') { say('Pick a drawing layer for keyframes'); return; }
    if (frameCount(full) < 2) { say('Add a frame first'); return; }
    const q = isAnimated(l) ? full : setAnimated(full, l.id, true);
    const next = beginDrawing(q, l.id, cur);
    if (next === q) { say('This frame already has a keyframe'); return; }
    commitFull(next);
  }

  /** On 1s, 2s…: every drawing (of these layers, or of all) lasts k frames. */
  function exposure(k: number, ids: string[] | null): void {
    stopPlay();
    endSelection(true);
    const next = setExposure(full, ids, k);
    if (!next) { say(`That needs more than ${MAX_ANIM_FRAMES} frames`); return; }
    if (next === full) return;
    commitFull(next);
    const name = ids ? getLayer(full, ids[0])?.name : 'Every layer';
    say(`${name}: a keyframe every ${k > 1 ? `${k} frames` : 'frame'}`);
  }

  function framePanel(): HTMLElement {
    const box = el('div', 'bp-panel');
    const n = frameCount(full), a = animOf(full);
    box.appendChild(el('div', 'bp-panel-title', `${n} frame${n === 1 ? '' : 's'}`));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Onion skin'));
    box.appendChild(chips(['off', 'on'], { off: 'Off', on: 'On' }, a.onion ? 'on' : 'off', (v) => { setAnimSetting({ onion: v === 'on' }); skinBox.hidden = v !== 'on'; }));
    const skinBox = el('div', 'bp-row-chips');
    skinBox.hidden = !a.onion;
    const setSkin = (patch: Partial<ReturnType<typeof skinOf>>) => setAnimSetting({ skin: { ...skinOf(full), ...patch } });
    const amounts = { 0: '0', 1: '1', 2: '2', 3: '3' } as Record<string, string>, skin = skinOf(full);
    const strength = el('input', 'bp-range');
    strength.type = 'range'; strength.min = '10'; strength.max = '100'; strength.value = String(skin.strength);
    strength.setAttribute('aria-label', 'Onion skin strength');
    strength.addEventListener('input', () => setSkin({ strength: +strength.value }));
    skinBox.append(
      el('span', 'bp-row-label', 'Drawings before'), chips(['0', '1', '2', '3'], amounts, String(skin.before), (v) => setSkin({ before: +v })),
      el('span', 'bp-row-label', 'Drawings after'), chips(['0', '1', '2', '3'], amounts, String(skin.after), (v) => setSkin({ after: +v })),
      el('span', 'bp-row-label', 'Strength'), strength,
    );
    box.appendChild(skinBox);
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Speed (drawings per second)'));
    const labels = Object.fromEntries(ANIM_FPS.map((f) => [String(f), String(f)])) as Record<string, string>;
    box.appendChild(chips(ANIM_FPS.map(String), labels, String(a.fps), (v) => setAnimSetting({ fps: +v as typeof a.fps })));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'At the last frame'));
    box.appendChild(chips(['loop', 'pingpong'], { loop: 'Start over', pingpong: 'Play backwards (ping pong)' }, a.pingpong ? 'pingpong' : 'loop',
      (v) => setAnimSetting({ pingpong: v === 'pingpong' })));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Sound'));
    const snd = el('button', 'bp-chip', full.sound ? `♪ ${full.sound.name}: change…` : 'Add from an audio file or video…');
    snd.type = 'button';
    snd.addEventListener('click', () => { popover.close(); soundInput.click(); });
    const sndRow = el('div', 'bp-chips');
    sndRow.appendChild(snd);
    box.appendChild(sndRow);
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Drawing between keyframes'));
    box.appendChild(chips(['new', 'edit'], { new: 'Makes a new keyframe', edit: 'Adds to the held drawing' }, newOnHeld ? 'new' : 'edit', (v) => {
      newOnHeld = v === 'new';
      try { safeStorage()?.setItem(HELD_KEY, v); } catch { /* not remembered */ }
    }));
    if (full.layers.some(isAnimated)) {
      box.appendChild(el('div', 'bp-row-label bp-sub', 'A keyframe every … frames, on every layer'));
      const times = el('div', 'bp-chips');
      for (const k of [1, 2, 3, 4]) {
        const b = el('button', 'bp-chip', String(k));
        b.type = 'button';
        b.addEventListener('click', () => { popover.close(); exposure(k, null); });
        times.appendChild(b);
      }
      box.appendChild(times);
    }
    box.appendChild(el('div', 'bp-row-label bp-sub', '⧉ New frame copies'));
    box.appendChild(chips(['all', 'layer'], { all: 'Every layer', layer: 'Layer you’re on' }, copyOnlyLayer ? 'layer' : 'all', (v) => {
      copyOnlyLayer = v === 'layer';
      try { safeStorage()?.setItem(COPY_LAYER_KEY, copyOnlyLayer ? '1' : '0'); } catch { /* ignore */ }
    }));
    box.appendChild(el('p', 'bp-note', 'New frames animate the layer you draw on. Pick "Same on every frame" in Layers for backgrounds.'));
    return box;
  }
  function setAnimSetting(patch: Parameters<typeof setAnim>[1]): void {
    full = setAnim(full, patch);
    p = atFrame(full, cur);
    deps.onChange(full);
    overlayDirty = true;
  }

  /** Faint copies of the drawings before (red) and after (blue), fainter further away, drawn over the canvas while not playing. */
  function onionImage(full_: Project = full): OffscreenCanvas | null {
    if (frameCount(full_) < 2 || !animOf(full_).onion || playing) return null;
    if (onionPlan?.of !== full_ || onionPlan.cur !== cur || onionPlan.key.includes('loading')) onionPlan = { of: full_, cur, ...onionSteps(full_) };
    const { key, steps } = onionPlan;
    const i = onions.findIndex((o) => o.key === key);
    if (i >= 0) { if (i) onions.unshift(...onions.splice(i, 1)); return onions[0].canvas; }
    const canvas = drawOnion(steps);
    onions = [{ key, canvas }, ...onions].slice(0, 2);
    return canvas;
  }
  /** The drawings to show and how, and a key for them: drawing on this frame changes neither, so the image is kept. */
  function onionSteps(full: Project): { key: string; steps: { items: Item[]; color: string; alpha: number }[] } {
    const skin = skinOf(full);
    const animated = full.layers.filter((l) => l.visible && isAnimated(l));
    // Each layer counts its own drawings, so a held one is one step however long it lasts.
    const around = animated.map((l) => (isAnimated(l) ? { l, ...onionRuns(l, cur, skin.before, skin.after) } : null));
    const steps = [3, 2, 1].flatMap((d) => [['before', d, '#ff3d6e', 0.32], ['after', d, '#2f7bff', 0.22]] as const); // the nearest on top
    const out: { items: Item[]; color: string; alpha: number }[] = [];
    let key = '';
    for (const [when, d, color, most] of steps) {
      const lists = around.flatMap((x) => (x && x[when][d - 1] !== undefined ? [x.l.frames[x[when][d - 1]]] : []));
      const items = lists.flat().map((it) => (isLookItem(it) ? plainItem(it) : it)); // modifiers as outlines
      if (!items.length) continue;
      const alpha = Math.min(1, ((most * skin.strength) / 60) * [1, 0.6, 0.38][d - 1]);
      out.push({ items, color, alpha });
      const loading = items.some((it) => it.kind === 'fill' && !deps.assets.get(it.mask)); // drawn again once it is here
      key += `${color},${alpha}${loading ? ',loading' : ''}:${sigKey(lists)};`;
    }
    return { key, steps: out };
  }
  function drawOnion(steps: { items: Item[]; color: string; alpha: number }[]): OffscreenCanvas | null {
    if (!steps.length) return null;
    let canvas: OffscreenCanvas | null = null;
    const tmp = new OffscreenCanvas(full.width, full.height);
    const tg = tmp.getContext('2d')!;
    for (const { items, color, alpha } of steps) {
      tg.globalCompositeOperation = 'source-over';
      tg.clearRect(0, 0, tmp.width, tmp.height);
      for (const op of mergeLayout(items)) drawOp(tg, op, deps.assets);
      tg.globalCompositeOperation = 'source-in';
      tg.fillStyle = color;
      tg.fillRect(0, 0, tmp.width, tmp.height);
      canvas ??= new OffscreenCanvas(full.width, full.height);
      const cg = canvas.getContext('2d')!;
      cg.globalAlpha = alpha;
      cg.drawImage(tmp, 0, 0);
    }
    return canvas;
  }
  /**
   * On a held frame the first stroke starts a new drawing, and the held one turns into onion skin: its image is made
   * while you pause there, so that the stroke doesn't wait for it.
   */
  function scheduleOnion(): void {
    clearTimeout(onionTimer);
    if (!newOnHeld || playing || closed) return;
    onionTimer = window.setTimeout(() => {
      const l = getLayer(full, full.activeLayerId);
      if (closed || live || playing || exporting || !l || !isAnimated(l) || !isHeld(l, cur)) return;
      const shown = onionImage();
      onionImage(beginDrawing(full, l.id, cur));
      if (shown) onionImage(); // the one on show stays the newest
    }, 200);
  }
  const undo = () => {
    if (exporting) return;
    popover.close();
    // While a move/scale/rotate is pending, undo just takes that back (it is not in history yet).
    if (sel.pending && !sel.isImage) { sel.resetPending(); return; }
    endSelection(false);
    restore(history.undo());
  };
  const redo = () => { if (exporting) return; popover.close(); endSelection(false); restore(history.redo()); };

  function updateUndo(): void {
    undoBtn.disabled = !history.canUndo && !(sel.pending && !sel.isImage);
    redoBtn.disabled = !history.canRedo;
  }

  // ---------- selection ----------
  function startSelection(ids: string[]): void {
    const layer = activeDrawingLayer();
    if (!layer) return;
    const set = new Set(ids);
    const items = layer.items.filter((i) => set.has(i.id) && i.kind !== 'erase') as DrawItem[];
    if (!items.length) return;
    hiddenIds = items.map((i) => i.id);
    pushGL();
    sel.begin({ items });
  }

  /** Ends any selection: `commit` writes a pending transform to the project (one history step), otherwise it is dropped. */
  function endSelection(commit: boolean): void {
    if (!sel.active) return;
    if (commit) sel.commit(); // writes through commitSelection, which clears
    if (sel.active) sel.clear();
    if (hiddenIds) { hiddenIds = null; pushGL(); }
  }

  function commitSelection(m: Mat2D, ids: string[]): void {
    const layer = getLayer(p, p.activeLayerId);
    sel.clear();
    hiddenIds = null;
    if (!layer) { pushGL(); return; }
    if (isPlaced(layer)) commitProject(updateLayer(p, layer.id, { transform: mul(m, layer.transform) }));
    else commitProject(updateLayer(p, layer.id, { items: transformItems(layer, ids, m).items }));
    pushGL();
  }

  /** On an image layer the select tool always shows the box around the image. */
  function syncSelect(): void {
    if (tool !== 'select' || sel.active || sel.lassoing) return;
    const l = getLayer(p, p.activeLayerId);
    if (l && isPlaced(l)) sel.begin({ image: l });
  }

  /** Applies `fn` (after folding in the pending transform) to the layer as one history step; reselects `again` ids. */
  function editSelection(fn: (l: DrawingLayer, ids: Set<string>) => { layer: DrawingLayer; again: string[] }): void {
    const layer = activeDrawingLayer();
    if (!layer || !sel.active || sel.isImage) return;
    const ids = sel.ids;
    const base = sel.pending ? transformItems(layer, ids, sel.matrix) : layer;
    const out = fn(base, new Set(ids));
    sel.clear();
    hiddenIds = null;
    commitProject(updateLayer(p, layer.id, { items: out.layer.items }));
    if (out.again.length) startSelection(out.again);
  }

  function selDelete(): void {
    editSelection((l, ids) => ({ layer: { ...l, items: l.items.filter((i) => !ids.has(i.id)) }, again: [] }));
  }
  function selDuplicate(): void {
    editSelection((l, ids) => {
      const copies = l.items.filter((i) => ids.has(i.id)).map((i) => ({ ...i, id: newId(), transform: mul([1, 0, 0, 1, DUP_OFFSET, DUP_OFFSET], i.transform) }) as Item);
      return { layer: { ...l, items: [...l.items, ...copies] }, again: copies.map((c) => c.id) };
    });
  }
  function selRecolor(): void {
    const color = palette.color();
    editSelection((l, ids) => ({
      layer: { ...l, items: l.items.map((i) => (ids.has(i.id) && i.kind !== 'erase' ? recolored(i, color) : i)) },
      again: [...ids],
    }));
  }

  let barKey = '';
  function placeBar(): void {
    const b = sel.screenBounds();
    const show = !!b && !sel.isImage && !sel.dragging && !sel.lassoing;
    bar.hidden = !show;
    if (!show || !b) { barKey = ''; return; }
    const r = stage.getBoundingClientRect(), sh = shell.getBoundingClientRect();
    const cx = Math.max(130, Math.min(r.width - 130, (b.x0 + b.x1) / 2 / dpr));
    let y = b.y1 / dpr + 14;
    if (y > r.height - 70) y = Math.max(70, b.y0 / dpr - 62);
    const key = `${cx | 0},${y | 0}`;
    if (key === barKey) return;
    barKey = key;
    bar.style.left = cx + r.left - sh.left + 'px';
    bar.style.top = y + r.top - sh.top + 'px';
  }

  function setPaper(paper: Project['paper']): void {
    full = { ...full, paper, updatedAt: Date.now() };
    p = atFrame(full, cur);
    deps.onChange(full);
    pushGL();
  }

  function paperPanel(): HTMLElement {
    const box = el('div', 'bp-panel bp-paper-panel');
    box.appendChild(el('div', 'bp-panel-title', 'Paper'));
    const grid = el('div', 'bp-paper-grid');
    const pick = (type: PaperType | 'none') => {
      const b = el('button', 'bp-paper-pick');
      b.type = 'button';
      b.classList.toggle('on', (full.paper?.type ?? 'none') === type);
      const sw = el('canvas', 'bp-paper-swatch');
      sw.width = 120; sw.height = 72;
      const g = sw.getContext('2d')!;
      g.fillStyle = full.background;
      g.fillRect(0, 0, 120, 72);
      // Paper tiles take a moment to make the first time: draw the swatches one after another so the panel opens at once.
      swatchQueue.push(() => {
        if (type !== 'none') {
          g.globalCompositeOperation = 'multiply';
          g.drawImage(paperTile(type), 40, 40, 240, 144, 0, 0, 120, 72); // a close-up so the grain shows
          g.globalCompositeOperation = 'source-over';
        }
        g.strokeStyle = '#2b2840'; g.lineWidth = 2.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(16, 50); g.bezierCurveTo(40, 14, 70, 66, 104, 26); g.stroke(); // a sample line on it
      });
      b.append(sw, el('span', '', PAPER_LABELS[type]));
      b.addEventListener('click', () => {
        setPaper(type === 'none' ? undefined : { type, strength: full.paper?.strength ?? 70, moves: full.paper?.moves ?? false });
        popover.open(paperBtn, paperPanel(), 'below'); // redraw with the new choice
      });
      return b;
    };
    const swatchQueue: Array<() => void> = [];
    grid.appendChild(pick('none'));
    for (const t of PAPER_TYPES) grid.appendChild(pick(t));
    const drawNext = () => {
      const job = swatchQueue.shift();
      if (!job || !box.isConnected) return; // the panel was closed
      job();
      if (swatchQueue.length) setTimeout(drawNext, 0);
    };
    setTimeout(drawNext, 0);
    box.appendChild(grid);
    if (full.paper) {
      const cur = full.paper;
      const row = el('label', 'bp-row');
      row.appendChild(el('span', 'bp-row-label', 'Strength'));
      const r = el('input', 'bp-range');
      r.type = 'range'; r.min = '5'; r.max = '100'; r.value = String(cur.strength);
      const out = el('span', 'bp-row-value', String(cur.strength));
      r.addEventListener('input', () => { out.textContent = r.value; setPaper({ ...full.paper!, strength: +r.value }); });
      row.append(r, out);
      box.appendChild(row);
      box.appendChild(el('div', 'bp-row-label bp-sub', 'Paper moves with the boil'));
      box.appendChild(chips(['still', 'moves'], { still: 'Still', moves: 'Moves' }, cur.moves ? 'moves' : 'still', (v) => setPaper({ ...full.paper!, moves: v === 'moves' })));
    }
    // Print & scan: each frame looks printed, drawn on and rescanned (the sheet shift shows when playing and in exports).
    box.appendChild(el('div', 'bp-panel-title bp-scan-title', 'Print & scan'));
    const scan = full.scan;
    box.appendChild(chips(['off', 'on'], { off: 'Off', on: 'On' }, scan ? 'on' : 'off', (v) => {
      setScanCfg(v === 'on' ? NEW_SCAN : undefined);
      popover.open(paperBtn, paperPanel(), 'below');
    }));
    if (scan) {
      const row = el('label', 'bp-row');
      row.appendChild(el('span', 'bp-row-label', 'Strength'));
      const r = el('input', 'bp-range');
      r.type = 'range'; r.min = '5'; r.max = '100'; r.value = String(scan.strength);
      const out = el('span', 'bp-row-value', String(scan.strength));
      r.addEventListener('input', () => { out.textContent = r.value; setScanCfg({ ...full.scan!, strength: +r.value }); });
      row.append(r, out);
      box.appendChild(row);
      box.appendChild(el('div', 'bp-row-label bp-sub', 'Sheet edge'));
      box.appendChild(edgeChoices(sheetEdge(scan), (v) => setScanCfg(withEdge(full.scan!, v))));
      box.appendChild(el('div', 'bp-row-label bp-sub', 'Dust and a hair on the glass'));
      box.appendChild(chips(['off', 'on'], { off: 'Off', on: 'On' }, scan.dust ? 'on' : 'off', (v) => setScanCfg({ ...full.scan!, dust: v === 'on' })));
      box.appendChild(el('div', 'bp-row-label bp-sub', 'Tape on the corners'));
      box.appendChild(chips(['off', 'on'], { off: 'Off', on: 'On' }, scan.tape ? 'on' : 'off', (v) => setScanCfg({ ...full.scan!, tape: v === 'on' })));
      box.appendChild(el('p', 'bp-note', 'Each frame gets its own sheet. The shift and tilt show when playing and in exports.'));
    }
    return box;
  }
  function setScanCfg(scan: Project['scan']): void {
    full = setScan(full, scan);
    p = atFrame(full, cur);
    deps.onChange(full);
    pushGL();
  }
  paperBtn.addEventListener('click', () => {
    if (popover.isFor(paperBtn)) popover.close();
    else popover.open(paperBtn, paperPanel(), 'below');
  });

  // ---------- moving lines ----------
  function setTrace(m: TraceMode | null): void {
    trace = m;
    traceBtn.classList.toggle('active', !!m);
    tracePill.hidden = !m;
    tracePill.textContent = `${m === 'travel' ? 'Lines travel' : 'Lines draw themselves'}  ✕`;
    if (m && !isBrush(tool)) setTool(lastBrush);
  }
  function tracePanel(): HTMLElement {
    const box = el('div', 'bp-panel');
    box.appendChild(el('div', 'bp-panel-title', 'Moving lines'));
    box.appendChild(chips(['off', 'draw', 'travel'], { off: 'Off', draw: 'Draws itself', travel: 'Travels' }, trace ?? 'off', (v) => {
      setTrace(v === 'off' ? null : v as TraceMode);
      note();
      retrace();
    }));
    const text = el('p', 'bp-note');
    const note = () => {
      text.textContent = trace === 'draw' ? 'Draw a line, then press play: it draws itself along your stroke. Your next line starts where this one ends.'
        : trace === 'travel' ? 'Draw a line, then press play: a piece of it runs along your stroke and leaves.'
          : 'Draw a line and it becomes an animation that follows your stroke.';
    };
    note();
    box.append(text, el('div', 'bp-row-label bp-sub', 'Motion'), motionPreview());
    box.appendChild(chips<TraceMotion>(TRACE_MOTIONS, { hand: 'My hand', even: 'Constant', in: 'Ease in', out: 'Ease out', inout: 'Ease in and out' }, traceMotion, (v) => {
      traceMotion = v;
      try { safeStorage()?.setItem(MOTION_KEY, v); } catch { /* not remembered */ }
      retrace();
    }));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Speed'));
    box.appendChild(chips<TraceSpeed>(['mine', 'slow', 'fast', 'whole'], { mine: 'As I drew it', slow: 'Half', fast: 'Double', whole: 'Whole animation' }, traceSpeed, (v) => { traceSpeed = v; retrace(); }));
    return box;
  }
  /** A line drawing itself (or travelling) over and over with the motion picked; 'My hand' moves like the last line drawn. */
  function motionPreview(): HTMLCanvasElement {
    const W = 232, H = 44, k = window.devicePixelRatio || 1, c = el('canvas', 'bp-preview');
    c.width = W * k; c.height = H * k;
    const g = c.getContext('2d')!, ink = cssVar('--bp-accent', '#8266b8');
    const hand = (u: number) => { // without a line to go by: quick, slow round the bend, quick
      const t = traced?.times, T = t ? t[t.length - 1] - t[0] : 0;
      if (!t || T <= 0) return u + Math.sin(u * Math.PI * 4) * 0.07;
      const i = t.findIndex((x) => x - t[0] >= u * T);
      return (i < 0 ? t.length - 1 : i) / (t.length - 1);
    };
    const y = (x: number) => H / 2 + Math.sin(x * Math.PI * 3) * 13;
    const tick = (now: number) => {
      if (!c.isConnected) return;
      const u = Math.min(1, (now % 2000) / 1500), travel = trace === 'travel';
      const e = traceMotion === 'hand' ? hand(u) : ease(traceMotion, u);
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
    requestAnimationFrame((t) => { tick(t); });
    return c;
  }
  /** Remakes the line just drawn with the settings as they are now; still one undo step. */
  function retrace(): void {
    const t = traced;
    if (!trace || !t || full !== t.after || exporting) return;
    const r = traceStroke(t.before, t.layerId, t.item, t.times, t.at, trace, traceSpeed, traceMotion);
    if (!r) return;
    history.undo();
    commitFull(r.project);
    traced = { ...t, after: full };
    goFrame(r.end);
  }
  traceBtn.addEventListener('click', () => {
    if (popover.isFor(traceBtn)) popover.close();
    else popover.open(traceBtn, tracePanel(), 'below');
  });
  /** A finished stroke becomes its animation, from this frame on; you end up on the frame where it is complete. */
  function addTrace(layerId: string, item: StrokeItem, times: number[], mode: TraceMode): void {
    endSelection(true);
    const before = full, at = cur;
    const r = traceStroke(before, layerId, item, times, at, mode, traceSpeed, traceMotion);
    if (!r) return;
    commitFull(r.project);
    traced = { before, after: full, layerId, item, times, at };
    goFrame(r.end);
    if (r.cut) say(`Sped up to fit: an animation has up to ${MAX_ANIM_FRAMES} frames`);
  }

  function setTiming(t: Timing): void {
    full = { ...full, timing: t, updatedAt: Date.now() };
    p = atFrame(full, cur);
    deps.onChange(full);
    pushGL();
  }

  // ---------- tools ----------
  /** `keepSaved`: a return to the brush in use (after the eraser, say) keeps a saved brush on. */
  function setTool(t: ToolId, keepSaved = !isBrush(tool)): void {
    pathFor = null; // picking a tool cancels a sticker path that wasn't drawn yet
    if (tool === 'select' && t !== 'select') endSelection(true);
    if (isBrush(t)) lastBrush = t;
    if (activeSaved && (lastBrush !== activeSaved.brush || (isBrush(t) && !keepSaved))) leaveSaved();
    // The eyedropper hands back to the tool you came from after one pick.
    toolBeforePick = t === 'eyedropper' ? (tool === 'eyedropper' ? toolBeforePick : tool) : null;
    tool = t;
    rail.setActive(t, lastBrush);
    selectBtn.classList.toggle('active', t === 'select');
    stage.dataset.tool = t;
    syncSelect();
    try { safeStorage()?.setItem(TOOL_KEY, JSON.stringify({ tool: t === 'eyedropper' ? lastBrush : t, lastBrush, shape: shapeKind, lasso: lassoLook })); } catch { /* ignore */ }
    const m = modifierInHand();
    if (m && !glLost) compositor.warmLook(kindOf(m)); // ready by the time it is drawn with
    refreshSize();
  }
  /** The modifier the tool in hand paints, if it is one. */
  function modifierInHand(): LookBrush | null {
    const k = tool === 'lasso' ? lassoLook : isBrush(tool) ? tool : tool === 'shape' ? lastBrush : '';
    return isLookBrush(k) ? k : null;
  }

  function onRailPick(slot: RailSlot, btn: HTMLElement): void {
    const t: ToolId = slot === 'brush' ? lastBrush : slot;
    if (t !== tool) { popover.close(); setTool(t); return; }
    if (popover.isFor(btn)) { popover.close(); return; }
    const panel = toolPanel(t);
    if (panel) popover.open(btn, panel, railSide());
  }

  const persistSettings = () => {
    saveSettings(activeSaved && stashed ? { ...settings, [activeSaved.brush]: stashed } : settings);
    saveSavedBrushes(savedBrushes);
    refreshSize();
  };

  // ---------- saved brushes: a brush's settings under a name, with their own button ----------
  function leaveSaved(): void {
    if (!activeSaved) return;
    if (stashed) settings[activeSaved.brush] = stashed;
    activeSaved = null; stashed = null;
  }
  function useSaved(id: string): void {
    const sb = savedBrushes.find((b) => b.id === id);
    if (!sb) return;
    popover.close();
    setTool(sb.brush);
    stashed = settings[sb.brush];
    settings[sb.brush] = sb.settings; // edits now change the saved brush
    activeSaved = sb;
    refreshSize();
  }
  function saveBrush(): void {
    const key = settingsKeyFor(tool, lastBrush, lassoLook);
    if (!key || key === 'eraser' || key === 'fill') return;
    const sb: SavedBrush = { id: newId(), name: nextBrushName(savedBrushes, key), brush: key, settings: structuredClone(settings[key]) };
    savedBrushes.push(sb);
    saveSavedBrushes(savedBrushes);
    say(`Saved as ${sb.name}`);
    if (isBrush(tool)) useSaved(sb.id); else refreshSize();
  }
  function removeSaved(id: string): void {
    const i = savedBrushes.findIndex((b) => b.id === id);
    if (i < 0) return;
    if (activeSaved?.id === id) leaveSaved();
    savedBrushes.splice(i, 1);
    saveSavedBrushes(savedBrushes);
    refreshSize();
  }
  function renameSaved(id: string, name: string): void {
    const sb = savedBrushes.find((b) => b.id === id);
    if (!sb || !name.trim()) return;
    sb.name = name.trim().slice(0, 40);
    saveSavedBrushes(savedBrushes);
    refreshSize();
  }
  /** The pressure curve, shared by every brush panel (and the studio sidebar). */
  const curveHost = {
    curve: () => curve,
    setCurve: (c: PressureCurve) => { curve = c; saveCurve(c, safeStorage()); },
  };

  /** The size slider and chip show the brush the size applies to (the eraser, or the last brush for fills and shapes). */
  function refreshSize(): void {
    const key = sizeKey(), st = settings[key];
    if (!sizing) sizeRange.value = String(sizeToSlider(st.size));
    chipSize.textContent = key === 'fill' || (tool === 'lasso' && isLookBrush(key)) ? '' : String(st.size); // fills have no size, only their boil
    const d = Math.round(4 + 22 * Math.sqrt((st.size - 1) / (MAX_SIZE - 1)));
    chipDot.style.width = chipDot.style.height = d + 'px';
    chipDot.style.background = key === 'eraser' ? '#ffffff' : palette.color();
    chipDot.classList.toggle('square', key === 'pixel');
    chipBoil.textContent = key === 'eraser' ? 'Eraser' : st.boil.type === 'none' || st.boil.strength === 0 ? 'Still' : `${BOIL_LABELS[st.boil.type]} ${st.boil.strength}`;
    if (studioOn) studio?.refreshTool();
    if (layout === 'compact') compact?.refreshTool();
  }
  sizeRange.addEventListener('input', () => {
    const key = sizeKey();
    sizing = { key, pos: +sizeRange.value };
    settings[key].size = sliderToSize(+sizeRange.value);
    refreshSize();
    overlayDirty = true;
  });
  sizeRange.addEventListener('change', () => { sizing = null; persistSettings(); overlayDirty = true; });
  chip.addEventListener('click', () => {
    if (popover.isFor(chip)) { popover.close(); return; }
    const key = sizeKey();
    const panel = key === 'eraser' ? toolPanel('eraser') : isBrush(tool) || tool === 'fill' || tool === 'lasso' ? toolPanel(tool) : brushesPanel(lastBrush, false);
    if (panel) popover.open(chip, panel, railSide());
  });

  const pickerHost: PickerHost = { settings, color: () => palette.color(), color2: () => palette.color2(), curve: curveHost.curve };

  /** The brushes as tiles, then the settings of the chosen one. `select` makes a pick switch to that brush. */
  function brushesPanel(current: BrushId, select = true): HTMLElement {
    const box = el('div', 'bp-panel');
    const holder = el('div');
    let shown = current;
    const render = (b: BrushId) => {
      shown = b;
      const panel = brushPanel(b, settings[b], palette.color(), persistSettings, curveHost, palette.color2());
      panel.classList.add('bp-nested');
      holder.replaceChildren(panel);
    };
    box.append(brushPicker(pickerHost, () => shown, (b) => {
      if (select) setTool(b); else { lastBrush = b; setTool(tool); }
      render(b);
    }), holder);
    render(current);
    return box;
  }

  function toolPanel(t: ToolId): HTMLElement | null {
    if (isBrush(t)) return brushesPanel(t);
    if (t === 'eraser') return brushPanel('eraser', settings.eraser, palette.color(), persistSettings);
    if (t === 'shape') return shapePanel();
    if (t === 'fill') {
      const box = el('div', 'bp-panel');
      box.append(el('div', 'bp-panel-title', 'Fill'), el('p', 'bp-note', 'Fills the area you tap, solid.'));
      const panel = brushPanel('fill', settings.fill, palette.color(), persistSettings);
      panel.classList.add('bp-nested');
      panel.querySelector('.bp-panel-title')?.remove();
      box.appendChild(panel);
      return box;
    }
    if (t === 'lasso') return lassoPanel();
    return null;
  }

  /** The lasso's looks as sample tiles, then the settings the chosen look uses. */
  function lassoPanel(): HTMLElement {
    const box = el('div', 'bp-panel');
    const holder = el('div');
    const render = () => {
      const key = settingsKeyFor('lasso', lastBrush, lassoLook)!;
      const panel = brushPanel(key, settings[key], palette.color(), persistSettings, curveHost, palette.color2(), true);
      panel.classList.add('bp-nested');
      holder.replaceChildren(el('p', 'bp-note', `${LASSO_NOTES[lassoLook]}.`), panel);
    };
    box.append(el('div', 'bp-panel-title', 'Lasso'), lassoPicker(pickerHost, () => lassoLook, (k) => { lassoLook = k; setTool('lasso'); render(); }), holder);
    render();
    return box;
  }

  function shapePanel(): HTMLElement {
    const box = el('div', 'bp-panel');
    box.appendChild(el('div', 'bp-panel-title', 'Shapes'));
    box.appendChild(chips<ShapeKind>(['line', 'rect', 'ellipse'], SHAPE_LABELS, shapeKind, (k) => { shapeKind = k; setTool('shape'); }));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Drawn with'));
    const holder = el('div');
    const renderBrush = () => {
      const panel = brushPanel(lastBrush, settings[lastBrush], palette.color(), persistSettings, curveHost, palette.color2());
      panel.classList.add('bp-nested');
      panel.querySelector('.bp-panel-title')?.remove();
      holder.replaceChildren(panel);
    };
    box.append(brushPicker(pickerHost, () => lastBrush, (b) => { lastBrush = b; setTool('shape'); renderBrush(); }), holder);
    renderBrush();
    return box;
  }

  function timingPanel(): HTMLElement {
    const box = el('div', 'bp-panel');
    box.appendChild(el('div', 'bp-panel-title', 'Boil timing'));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Speed'));
    const labels = Object.fromEntries(HOLDS.map((h) => [String(h), `on ${h}s`])) as Record<string, string>;
    box.appendChild(chips(HOLDS.map(String), labels, String(p.timing.hold), (h) => setTiming({ ...p.timing, hold: +h as Timing['hold'] })));
    const row = el('div', 'bp-row');
    row.appendChild(el('span', 'bp-row-label', 'Frames'));
    const stepper = el('div', 'bp-stepper');
    const minus = el('button', 'bp-step', '−'), plus = el('button', 'bp-step', '+');
    minus.type = plus.type = 'button';
    const out = el('span', 'bp-step-value');
    const show = () => {
      out.textContent = String(p.timing.frames);
      minus.disabled = p.timing.frames <= MIN_FRAMES;
      plus.disabled = p.timing.frames >= MAX_FRAMES;
    };
    const step = (d: number) => {
      const frames = Math.max(MIN_FRAMES, Math.min(MAX_FRAMES, p.timing.frames + d));
      if (frames !== p.timing.frames) setTiming({ ...p.timing, frames });
      show();
    };
    minus.addEventListener('click', () => step(-1));
    plus.addEventListener('click', () => step(1));
    stepper.append(minus, out, plus);
    row.appendChild(stepper);
    box.appendChild(row);
    show();
    return box;
  }

  // ---------- top bar ----------
  let toastTimer = 0;
  function say(msg: string): void {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1800);
  }
  backBtn.addEventListener('click', () => { endSelection(true); deps.onBack(); });
  function setFocus(on: boolean): void {
    if (on === focus) return;
    popover.close();
    focus = on;
    shell.classList.toggle('bp-focus', on);
    if (fitted) setView(fit()); else placeStepper();
  }
  focusBtn.addEventListener('click', () => setFocus(true));
  unfocusBtn.addEventListener('click', () => setFocus(false));
  timingBtn.addEventListener('click', () => {
    if (popover.isFor(timingBtn)) popover.close();
    else popover.open(timingBtn, timingPanel(), 'below');
  });
  selectBtn.addEventListener('click', () => {
    popover.close();
    if (tool === 'select') { setTool(lastBrush); return; }
    setTool('select');
  });
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  const layersCtx: LayersCtx = {
    popover, assets: deps.assets, project: () => p, commit: commitProject,
    preview: (next) => { if (next || previewed) { previewed = next; lookDue = true; } },
    frame: () => cur, go: goFrame,
    inks: () => { const color = palette.color(), color2 = palette.color2(); return { color, color2, more: [...new Set([color, color2, ...palette.recent()])] }; },
    activate: (id) => { if (id !== p.activeLayerId) { endSelection(true); full = { ...full, activeLayerId: id }; p = atFrame(full, cur); changed(); } },
    setAnimated: (id, on) => commitFull(setAnimated(full, id, on, cur)),
    drawPath: (id) => { pathFor = id; popover.close(); say('Draw the path on the canvas'); },
  };

  // ---------- studio layout ----------
  function panelsColor(): void {
    if (studioOn) studio?.refreshColor();
    if (layout === 'compact') compact?.refreshColor();
  }
  const sidebarHost = () => ({
    tool: () => tool, lastBrush: () => lastBrush, shapeKind: () => shapeKind,
    setTool: (t: ToolId) => { popover.close(); setTool(t, false); }, // a pick in the sidebar leaves a saved brush
    setBrushKeepTool: (b: BrushId) => { lastBrush = b; setTool(tool); },
    setShape: (k: ShapeKind) => { shapeKind = k; setTool('shape'); },
    lassoLook: () => lassoLook,
    setLassoLook: (k: LassoLook) => { lassoLook = k; setTool('lasso'); },
    settings, settingsChanged: () => { persistSettings(); overlayDirty = true; },
    color: () => palette.color(), setColor: (c: string) => palette.setColor(c), recent: () => palette.recent(),
    editColor: () => palette.editColor(), color2: () => palette.color2(), editing: () => palette.editing(),
    setEditing: (e: 'main' | 'second') => palette.setEditing(e), swapColors: () => palette.swap(),
    curve: curveHost, layers: layersCtx,
    savedBrushes: () => savedBrushes, activeSaved: () => activeSaved?.id ?? null,
    useSaved, saveBrush, removeSaved, renameSaved,
    layoutChanged: () => { if (fitted) setView(fit()); else placeStepper(); },
  });
  const guardPanel = (e: HTMLElement) => unguard.push(guardTouches(e, () => performance.now() < tracker.penActiveUntil()));

  function setLayout(next: Layout): void {
    popover.close();
    if (next !== 'studio') leaveSaved(); // saved brushes live in the Studio sidebar
    layout = next;
    studioOn = next === 'studio';
    if (studioOn && !studio) {
      studio = buildStudio(sidebarHost());
      shell.append(studio.left, studio.right);
      studio.relayout();
      guardPanel(studio.left); guardPanel(studio.right);
    }
    if (next === 'compact' && !compact) {
      compact = buildCompact({
        ...sidebarHost(),
        undo, redo,
        openLayers: (a) => {
          if (popover.isFor(a)) { popover.close(); return; }
          endSelection(true);
          refreshPopLayers = openLayersPanel(a, layersCtx, railSide());
        },
        openWheel: (a) => {
          if (popover.isFor(a)) { popover.close(); return; }
          const box = el('div', 'bp-panel bp-wheel-panel');
          box.appendChild(el('div', 'bp-panel-title', 'Any color'));
          box.appendChild(colorWheel(palette.editColor(), (c) => palette.setColor(c)).root);
          popover.open(a, box, railSide());
        },
        openCurve: (a) => {
          if (popover.isFor(a)) { popover.close(); return; }
          const box = el('div', 'bp-panel');
          box.appendChild(el('div', 'bp-panel-title', 'Pressure curve'));
          box.appendChild(el('p', 'bp-note', 'Left is a light touch, right is pressing hard. Up is more size / opacity. Shared by every brush.'));
          box.appendChild(curveEditor(curveHost, () => { overlayDirty = true; }));
          popover.open(a, box, railSide());
        },
        openMore: (a) => {
          if (popover.isFor(a)) { popover.close(); return; }
          const key = settingsKeyFor(tool, lastBrush, lassoLook);
          if (key) popover.open(a, brushPanel(key, settings[key], palette.color(), persistSettings, curveHost, palette.color2(), tool === 'lasso'), railSide());
        },
      });
      shell.appendChild(compact.root);
      guardPanel(compact.root);
    }
    shell.classList.toggle('bp-studio', studioOn);
    shell.classList.toggle('bp-compactmode', next === 'compact');
    try { safeStorage()?.setItem(LAYOUT_KEY, next); } catch { /* ignore */ }
    if (studioOn) { studio!.refreshTool(); studio!.refreshColor(); studio!.refreshLayers(); }
    if (next === 'compact') { compact!.refreshTool(); compact!.refreshColor(); }
    if (fitted) setView(fit()); else placeStepper();
  }

  function setTopHidden(on: boolean): void {
    topHidden = on;
    shell.classList.toggle('bp-notop', on);
    try { safeStorage()?.setItem(TOPBAR_KEY, on ? 'hidden' : 'shown'); } catch { /* ignore */ }
    if (fitted) setView(fit()); else placeStepper();
  }
  showTopBtn.addEventListener('click', () => setTopHidden(false));

  function setUiScale(v: number): void {
    uiScale = Math.max(UI_MIN, Math.min(UI_MAX, Math.round(v)));
    shell.style.setProperty('--bp-ui', String(uiScale / 100));
    try { safeStorage()?.setItem(UI_SCALE_KEY, String(uiScale)); } catch { /* ignore */ }
    if (fitted) setView(fit()); else placeStepper();
  }

  function setHand(left: boolean): void {
    leftHanded = left;
    shell.classList.toggle('bp-lefty', leftHanded);
    studio?.relayout();
    try { safeStorage()?.setItem(HAND_KEY, leftHanded ? 'left' : 'right'); } catch { /* ignore */ }
    if (fitted) setView(fit()); else placeStepper();
  }

  /** Layout, how big the buttons are, the top bar and the hand you draw with: everything about the screen in one place. */
  function layoutPanel(): HTMLElement {
    const box = el('div', 'bp-panel bp-layout-panel');
    box.appendChild(el('div', 'bp-panel-title', 'Layout'));
    box.appendChild(chips<Layout>(['simple', 'compact', 'studio'], LAYOUT_LABELS, layout, (l) => { setLayout(l); popover.open(layoutBtn, layoutPanel(), 'below'); }));
    box.appendChild(el('p', 'bp-note', layout === 'simple' ? 'Tools on one side, colors on the other. Tap a tool again for its settings.'
      : layout === 'compact' ? 'One slim sidebar with every tool and setting, no scrolling.'
        : 'Two big sidebars: brushes with samples, all settings, color wheel and layers. Drag their edges to resize.'));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Colors'));
    const schemes = chips<SchemeId>(SCHEME_IDS, SCHEME_LABELS, loadScheme(), (id) => {
      applyScheme(document.documentElement, id);
      saveScheme(id);
      if (studioOn) studio?.refreshTheme(); // samples and the pressure curve are drawn in theme colors
      panelsColor();
      popover.open(layoutBtn, layoutPanel(), 'below');
    });
    schemes.querySelectorAll('.bp-chip').forEach((c, i) => {
      const dot = el('span', 'bp-scheme-dot');
      dot.style.background = SCHEMES[SCHEME_IDS[i]].accent;
      c.prepend(dot);
    });
    box.appendChild(schemes);
    const row = el('label', 'bp-row');
    row.appendChild(el('span', 'bp-row-label', 'Button size'));
    const r = el('input', 'bp-range');
    r.type = 'range'; r.min = String(UI_MIN); r.max = String(UI_MAX); r.step = '5'; r.value = String(uiScale);
    const out = el('span', 'bp-row-value', uiScale + '%');
    // apply when the finger lifts: resizing under a moving slider would move the slider itself
    r.addEventListener('input', () => { out.textContent = r.value + '%'; });
    r.addEventListener('change', () => { setUiScale(+r.value); popover.open(layoutBtn, layoutPanel(), 'below'); });
    row.append(r, out);
    box.appendChild(row);
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Top bar'));
    box.appendChild(chips(['shown', 'hidden'], { shown: 'Show', hidden: 'Hide' }, topHidden ? 'hidden' : 'shown', (v) => {
      popover.close();
      setTopHidden(v === 'hidden');
      if (v === 'hidden') say('Top bar hidden: the small ⌄ button brings it back');
    }));
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Drawing hand'));
    box.appendChild(chips(['right', 'left'], { right: 'Right', left: 'Left' }, leftHanded ? 'left' : 'right', (v) => setHand(v === 'left')));
    return box;
  }
  layoutBtn.addEventListener('click', () => {
    if (popover.isFor(layoutBtn)) popover.close();
    else popover.open(layoutBtn, layoutPanel(), 'below');
  });

  layersBtn.addEventListener('click', () => {
    if (popover.isFor(layersBtn)) { popover.close(); return; }
    endSelection(true);
    refreshPopLayers = openLayersPanel(layersBtn, layersCtx);
  });
  const fileInput = el('input');
  fileInput.type = 'file'; fileInput.accept = 'image/*,video/*,audio/*';
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) void importFile(f);
  });
  async function importFile(f: Blob): Promise<void> {
    if (isVideoFile(f as File)) { await importVideo(f); return; }
    if (isAudioFile(f as File)) { await importSound(f as File); return; }
    try {
      if (p.layers.length >= MAX_LAYERS) { say('Layer limit reached'); return; }
      const layer = await openImageImport(f, p, deps.assets);
      if (!layer || closed) return;
      if (p.layers.length >= MAX_LAYERS) { say('Layer limit reached'); return; }
      commitProject(addImageLayer(p, layer));
    } catch (err) {
      console.error('import failed', err);
      say('That picture did not open');
    }
  }
  /** A video becomes a video layer of the drawing (one of two, or in place of one), in one undo step. */
  async function importVideo(f: Blob): Promise<boolean> {
    stopPlay();
    const a = animOf(full);
    const hasFrames = frameCount(full) > 1;
    const places = videoPlaces(full, MAX_LAYERS);
    if (!places.length) { say(`Layer limit reached (${MAX_LAYERS})`); return false; }
    const res = await openVideoImport(f, full, deps.assets, { defaultFps: hasFrames ? a.fps : 8, hasFrames, currentFps: a.fps, places, say });
    if (!res || closed) return false;
    const next = addVideoLayer(full, res.layer, res.fps, res.place);
    commitFull(res.sound === undefined ? next : { ...next, sound: res.sound ?? undefined });
    if ('at' in res.place && res.place.at === 'under' && videosIn(full).length > 1) say('Added under your video. Cut a window to it: Lasso → Modify → Scissors');
    return true;
  }
  /** A file's sound becomes the drawing's sound (an audio file, or the sound of a video): one undo step. */
  async function importSound(f: File): Promise<void> {
    stopPlay();
    say('Reading the sound…');
    try {
      const s = await takeSound(f);
      if (closed) return;
      const asset = newId();
      deps.assets.putBlob?.(asset, s.blob);
      commitFull({ ...full, sound: sanitizeSound({ asset, name: soundName(f), duration: s.duration, offset: 0, volume: full.sound?.volume || 100 }), updatedAt: Date.now() });
      say(frameCount(full) < 2 ? 'Sound added. Add frames to play it' : animView ? 'Sound added' : 'Sound added. Tap ▴ to see it in the timeline');
    } catch (e) {
      console.error('sound import failed', e);
      say(e instanceof SoundError ? e.message : 'That sound did not open');
    }
  }
  const soundInput = el('input');
  soundInput.type = 'file'; soundInput.accept = 'audio/*,video/*';
  soundInput.addEventListener('change', () => { const f = soundInput.files?.[0]; soundInput.value = ''; if (f) void importSound(f); });

  /** The sound's menu: how loud, where it starts, and the color of the frame it was opened on. */
  function openSoundMenu(f: number, anchor: HTMLElement): void {
    if (popover.isFor(anchor)) { popover.close(); return; }
    if (performance.now() - popover.dismissedAt < 500 || !full.sound) return;
    endSelection(true);
    stopPlay();
    const box = el('div', 'bp-panel bp-framemenu bp-soundmenu');
    const put = (patch: Partial<Sound>) => { if (full.sound) commitFull({ ...full, sound: { ...full.sound, ...patch }, updatedAt: Date.now() }); };
    const row = (label: string, lo: number, hi: number, step: number, value: number, show: (v: number) => string, set: (v: number) => void) => {
      const r = el('label', 'bp-row'), i = el('input', 'bp-range'), out = el('span', 'bp-row-value', show(value));
      i.type = 'range'; i.min = String(lo); i.max = String(hi); i.step = String(step); i.value = String(value);
      i.addEventListener('input', () => { out.textContent = show(+i.value); });
      i.addEventListener('change', () => set(+i.value)); // one undo step for each drag
      r.append(el('span', 'bp-row-label', label), i, out);
      box.appendChild(r);
      return { i, out };
    };
    const s = full.sound, len = frameCount(full) / animOf(full).fps, one = 1 / animOf(full).fps;
    box.appendChild(el('div', 'bp-panel-title', `♪ ${s.name}`));
    row('Volume', 0, 100, 1, s.volume, (v) => (v ? `${v}%` : 'Off'), (v) => put({ volume: v }));
    const at = (v: number) => (Math.abs(v) < 0.005 ? '0 s' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} s`);
    // Shown the way it is heard: + starts the sound later, − skips its beginning.
    const shift = row('Move', -s.duration, len, 0.01, -s.offset, at, (v) => put({ offset: -v }));
    const nudge = (d: number) => {
      if (!full.sound) return;
      const v = Math.max(-s.duration, Math.min(len, -full.sound.offset + d));
      shift.i.value = String(v); shift.out.textContent = at(v);
      put({ offset: -v });
    };
    const acts = el('div', 'bp-frame-actions');
    const act = (label: string, fn: () => void, keep = false) => {
      const b = el('button', 'bp-chip', label);
      b.type = 'button';
      b.addEventListener('click', () => { if (!keep) popover.close(); fn(); });
      acts.appendChild(b);
    };
    act('◀ 1 frame', () => nudge(-one), true);
    act('1 frame ▶', () => nudge(one), true);
    act('Change…', () => soundInput.click());
    act('Remove', () => commitFull({ ...full, sound: undefined, updatedAt: Date.now() }));
    box.append(acts, el('div', 'bp-row-label bp-sub', `Color for frame ${f + 1}`), tagDots(f));
    popover.open(anchor, box, 'above');
  }
  /** A new drawing made for a photo: the picture goes under the drawing layer, which stays the one you draw on. */
  async function importStartPicture(f: Blob): Promise<boolean> {
    let layer;
    try { layer = await openImageImport(f, p, deps.assets); } catch (err) { console.error('import failed', err); say('That picture did not open'); return false; }
    if (!layer || closed) return false;
    const drawId = p.activeLayerId;
    const added = addImageLayer(p, layer);
    commitProject({ ...moveLayer(added, added.activeLayerId, 0), activeLayerId: drawId });
    return true;
  }
  if (deps.startFile) {
    const v = deps.startFile;
    // A new drawing made for this file goes away again if the import is cancelled and nothing was drawn.
    const start = isVideoFile(v as File) ? importVideo : importStartPicture;
    queueMicrotask(() => void start(v).then((ok) => { if (!ok && !closed && !full.layers.some(layerHasContent)) deps.onStartFileDropped?.(); }));
  }
  if (import.meta.env.DEV) (window as unknown as { __bpImport?: (f: Blob) => Promise<void> }).__bpImport = importFile; // browser tests
  stickerBtn.addEventListener('click', () => {
    popover.close();
    endSelection(true);
    stopPlay();
    void stickerFor(full.id).catch(() => null).then((prev) => {
      if (closed) return;
      openStickerLibrary({
        say,
        saveCurrent: {
          again: !!prev,
          run: async () => {
            const r = await saveDrawingAsSticker(full, (id) => deps.assets.blob?.(id), deps.assets);
            say(stickerSaveMessage(r));
          },
        },
        onPick: (s) => void placeFromLibrary(s),
      });
    });
  });
  /** Puts a library sticker in the drawing: its pictures are copied in, then it sits centered, ready to move. */
  async function placeFromLibrary(s: Sticker): Promise<void> {
    if (p.layers.length >= MAX_LAYERS) { say(`Layer limit reached (${MAX_LAYERS})`); return; }
    if (!canPlaceSticker(p, s)) { say('This drawing has too many sticker pieces for another one'); return; }
    try {
      const { blobs, bitmaps } = await loadStickerAssets(s.id);
      for (const [id, b] of blobs) {
        const bmp = bitmaps.get(id);
        if (closed || deps.assets.get(id)) { bmp?.close(); continue; }
        if (bmp) deps.assets.put(id, bmp);
        deps.assets.putBlob?.(id, b); // kept even if it did not decode here, so the drawing's file still has it
      }
      if (closed) return;
      commitProject(placeSticker(p, s, newId()));
      setTool('select');
      syncSelect();
      pushGL();
    } catch (e) {
      console.error('sticker place failed', e);
      say('That sticker did not open');
    }
  }
  imageBtn.addEventListener('click', () => {
    popover.close();
    endSelection(true);
    if (p.layers.length >= MAX_LAYERS) {
      // A full stack can still swap its video (that adds no layer), so only video files are offered then.
      if (!videoPlaces(full, MAX_LAYERS).length) { say(`Layer limit reached (${MAX_LAYERS})`); return; }
      say('Layer limit reached: you can still replace a video');
      fileInput.accept = 'video/*,audio/*';
    } else fileInput.accept = 'image/*,video/*,audio/*';
    fileInput.click();
  });
  exportBtn.addEventListener('click', () => {
    popover.close();
    endSelection(true); // a pending move is part of what gets exported
    exporting = true;
    // Give the export the memory: the editor's run rasters, textures and composites are freed while the dialog is open
    // (the canvas keeps showing its last frame) and rebuilt when it closes.
    if (!glLost) compositor.suspend();
    stopPlay();
    openExportDialog(full, deps.assets, () => { exporting = false; pushGL(); }, cur);
  });

  const onKey = (e: KeyboardEvent) => {
    if (exporting || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (!(e.ctrlKey || e.metaKey)) {
      // , and . step through frames; space plays.
      if (e.key === ',' || e.key === 'ArrowLeft') goFrame(cur - 1);
      else if (e.key === '.' || e.key === 'ArrowRight') goFrame(cur + 1);
      else if (e.key === ' ' && canPlay()) { e.preventDefault(); if (playing) stopPlay(); else startPlay(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  };
  window.addEventListener('keydown', onKey);
  // The pictures stand still while the app is out of sight: so does the sound.
  const onHidden = () => { if (document.hidden && full.sound) stopPlay(); };
  document.addEventListener('visibilitychange', onHidden);

  // ---------- drawing ----------
  /** The active layer when it is a picture (not a video): the eraser works on it too. */
  function activeImageLayer(): ImageLayer | null {
    const l = getLayer(p, p.activeLayerId);
    return l && l.kind === 'image' ? l : null;
  }

  // Picture erases are cut one batch at a time (a PNG encode each), so quick dabs queue up instead of racing; their
  // background-colored previews stay on the overlay until the cut lands.
  const eraseQueue: { layerId: string; item: EraseItem; look: StrokeItem }[] = [];
  let erasing = false;
  /** Assets that picture erases made or replaced: let go once no undo step shows them. */
  const eraseAssets = new Set<string>();
  function queueImageErase(layerId: string, item: EraseItem, look: StrokeItem): void {
    eraseQueue.push({ layerId, item, look: { ...look, points: item.points.slice() } });
    overlayDirty = true;
    if (!erasing) void runErases();
  }
  async function runErases(): Promise<void> {
    erasing = true;
    try {
      while (eraseQueue.length && !closed) {
        const id = eraseQueue[0].layerId;
        const batch = eraseQueue.filter((e) => e.layerId === id);
        await eraseImage(id, batch.map((e) => e.item));
        for (const e of batch) eraseQueue.splice(eraseQueue.indexOf(e), 1);
        overlayDirty = true;
      }
    } finally {
      erasing = false;
    }
    releaseErased();
  }
  function releaseErased(): void {
    if (!deps.assets.release) return;
    const used = assetsInUse(history.all());
    for (const id of eraseAssets) if (!used.has(id)) { deps.assets.release(id); eraseAssets.delete(id); }
  }

  /** Cuts eraser strokes out of a picture layer: the layer gets a new PNG, so undo brings the old one back. */
  async function eraseImage(layerId: string, erases: EraseItem[]): Promise<void> {
    const layer = getLayer(p, layerId);
    if (!layer || layer.kind !== 'image') return;
    const bmp = deps.assets.get(layer.asset);
    if (!bmp) { say('That picture is still loading'); return; }
    try {
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      const m = imageEraseMatrix(layer.transform, layer.w, layer.h, bmp.width, bmp.height);
      for (const erase of erases) drawItem(g, { ...erase, transform: m }, deps.assets);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const next = await decodeBitmap(blob);
      const now = getLayer(p, layerId);
      if (closed || !now || now.kind !== 'image' || now.asset !== layer.asset) { next.close(); return; } // moved on meanwhile
      const id = newId();
      deps.assets.put(id, next);
      deps.assets.putBlob?.(id, blob);
      eraseAssets.add(layer.asset);
      eraseAssets.add(id);
      commitProject(updateLayer(p, layerId, { asset: id }));
    } catch (err) {
      console.error('picture erase failed', err);
      say('That erase did not work');
    }
  }

  function activeDrawingLayer() {
    const l = getLayer(p, p.activeLayerId);
    return l && l.kind === 'drawing' ? l : null;
  }

  /** Pressure factors for a stroke being drawn, or null when this brush ignores pressure. */
  function pressOf(s: BrushSettings, pressure: number): { w?: number[]; a?: number[] } {
    return {
      w: s.pSize > 0 ? [sizeFactor(curve, pressure, s.pSize)] : undefined,
      a: s.pOpacity > 0 ? [alphaFactor(curve, pressure, s.pOpacity)] : undefined,
    };
  }

  /** The brushes, shapes and the lasso start a new drawing on a held frame; the eraser and the bucket work on what is there. */
  function startFresh(): void {
    const l = getLayer(full, full.activeLayerId);
    if (!newOnHeld || !l || !isAnimated(l) || !isHeld(l, cur)) return;
    const now = beginDrawing(full, l.id, cur);
    const over = fresh?.now === full ? fresh : null; // a layer made for this stroke is part of it
    fresh = { before: over?.before ?? full, now, ...(over?.note ? { note: over.note } : {}) };
    showFresh(now);
  }
  /** A modifier drawn while a picture, video or sticker is picked goes on a layer of modifiers above it (part of the same undo step). */
  function startOver(): boolean {
    const l = getLayer(full, full.activeLayerId);
    if (!l || !isPlaced(l)) return false;
    const { project: now, added } = modifyLayer(full, l.id);
    if (added && full.layers.length >= MAX_LAYERS) { say(`Layer limit reached (${MAX_LAYERS})`); return false; }
    fresh = { before: full, now, ...(added ? { note: `On a new layer above ${l.name}` } : {}) };
    showFresh(now);
    return true;
  }
  function showFresh(q: Project): void {
    full = q;
    p = atFrame(full, cur);
    overlayDirty = true;
    pushGL();
  }
  /** Nothing was drawn after all: the held drawing comes back. */
  function dropFresh(was: typeof fresh): void {
    if (!was) return;
    if (fresh === was) fresh = null;
    if (closed && full !== was.now) return;
    if (full === was.now) { if (closed) full = was.before; else showFresh(was.before); return; }
    // Something else changed the project meanwhile (another layer picked, a setting): still give the held drawing back,
    // unless ink landed in the new one.
    const l = getLayer(full, was.now.activeLayerId), now = getLayer(was.now, was.now.activeLayerId), old = getLayer(was.before, was.before.activeLayerId);
    if (!l || !now || !old || !isAnimated(l) || !isAnimated(now) || !isAnimated(old) || l.frames !== now.frames) return;
    showFresh({ ...full, layers: full.layers.map((x) => (x === l ? { ...l, frames: old.frames, held: old.held } : x)) });
  }
  /** Puts new ink on frame f of a layer (its own drawing there, when the frame was held): one undo step. */
  function addInk(layerId: string, item: Item, f = cur): void {
    if (fresh && fresh.now.activeLayerId !== layerId) dropFresh(fresh);
    endSelection(true);
    if (f >= frameCount(full)) return;
    const q = newOnHeld ? beginDrawing(full, layerId, f) : full;
    if (!getLayer(q, layerId)) return;
    const note = fresh?.note;
    commitFull(storeFrame(appendItem(atFrame(q, f), layerId, item), f));
    if (note) say(note);
  }
  /** The drawing colors that show in new ink go to the recent ones. */
  function inkUsed(it: DrawItem): void {
    const inks = inksOf(it);
    if (!inks.length) return;
    inks.forEach((c) => palette.noteUsed(c));
    panelsColor();
  }

  /** A new stroke of a brush with its settings, in the drawing colors. */
  function strokeOf(brush: BrushId, points: number[]): StrokeItem {
    const s = settings[brush], color = palette.color();
    return {
      id: newId(), kind: 'stroke', brush, color, size: s.size, opacity: s.opacity, points, boil: { ...s.boil }, seed: randomSeed(), transform: IDENTITY,
      ...(s.merge && !coversArea(brush) ? { merge: true as const } : {}), ...strokeExtras(brush, s, color, palette.color2()),
    };
  }
  /** What a loop or shape of a material or modifier is put down as. A modifier's edge goes by the drawing's size: its brush size is for strokes. */
  function areaOf(brush: BrushId, line = false): StrokeItem {
    const it = strokeOf(brush, []);
    return isLookBrush(brush) && !line ? { ...it, size: Math.max(2, Math.round((80 * Math.max(p.width, p.height)) / 1920)) } : it;
  }
  /** Whether the pen is changing the picture itself. */
  function modifying(): boolean {
    if (live?.kind === 'stroke') return isLookBrush(live.item.brush);
    return (live?.kind === 'shape' || live?.kind === 'lassofill') && !!live.as && isLookBrush(live.as.brush);
  }
  /** The modifier being drawn, as far as the pen is. */
  function liveLook(): StrokeItem | null {
    if (!modifying()) return null;
    if (live?.kind === 'stroke') return { ...live.item, points: live.item.points.concat(live.predicted) };
    if (live?.kind === 'shape') return { ...live.as!, ...shapeArea(live.item.shape, live.item.a, live.item.b) };
    return live?.kind === 'lassofill' && live.points.length >= 6 ? { ...live.as!, points: live.points.slice(), closed: true } : null;
  }
  /** A cut-out is there to be moved: it is picked up right away. */
  function pickUp(it: Item): void {
    if (it.kind !== 'stroke' || it.look?.kind !== 'lift' || !activeDrawingLayer()?.items.some((x) => x.id === it.id)) return;
    setTool('select');
    startSelection([it.id]);
  }

  function onStrokeStart({ x, y, route, pressure }: { x: number; y: number; route: 'draw' | 'erase'; pressure: number }): void {
    live = null;
    lastInkAt = performance.now(); // pen, finger or mouse: frame pictures wait until drawing pauses
    stopPlay(); // touching the canvas with the pen stops playback on the frame shown
    if (exporting) return; // no live stroke: move/end are no-ops
    // A press that dismissed a popover: a tap only dismisses, a real drag still draws (see onStrokeEnd).
    dismissPress = performance.now() - popover.dismissedAt < 100;
    popover.close();
    if (pathFor) { live = { kind: 'path', id: pathFor, points: [r2(x), r2(y)] }; pathFor = null; overlayDirty = true; return; }
    if (tool === 'select') { startSelectPress(x, y); overlayDirty = true; return; }
    const drawing = route === 'erase' || isBrush(tool) || tool === 'shape' || tool === 'fill' || tool === 'lasso';
    if (drawing && !activeDrawingLayer() && !(route === 'erase' && activeImageLayer()) && !(route !== 'erase' && modifierInHand() && startOver())) {
      say(getLayer(p, p.activeLayerId)?.kind === 'sticker' ? 'Stickers move with the select tool' : 'Pick a drawing layer to draw');
      return;
    }
    if (route === 'erase') {
      const item: EraseItem = { id: newId(), kind: 'erase', size: settings.eraser.size, points: [r2(x), r2(y)], transform: IDENTITY };
      // Preview the eraser as background-colored ink sharing the item's points; the real cut happens on lift.
      const look: StrokeItem = {
        id: 'erase-preview', kind: 'stroke', brush: 'pen', color: p.background, size: item.size, opacity: 1,
        points: item.points, boil: { type: 'none', strength: 0 }, seed: 0, transform: IDENTITY,
      };
      live = { kind: 'erase', predicted: [], item, preview: new LiveStroke(look, deps.assets) };
    } else if (isBrush(tool)) {
      const item = strokeOf(tool, [r2(x), r2(y)]);
      const pr = pressOf(settings[tool], pressure);
      if (pr.w) item.w = pr.w;
      if (pr.a) item.a = pr.a;
      live = { kind: 'stroke', predicted: [], item, preview: isLookBrush(tool) ? null : new LiveStroke(item, deps.assets), times: [performance.now()] };
    } else if (tool === 'shape') {
      const s = settings[lastBrush];
      live = {
        kind: 'shape',
        item: {
          id: newId(), kind: 'shape', shape: shapeKind, brush: lastBrush, color: palette.color(), size: s.size, opacity: s.opacity,
          a: [r2(x), r2(y)], b: [r2(x), r2(y)], boil: { ...s.boil }, seed: randomSeed(), transform: IDENTITY,
          ...(lastBrush === 'torn2' ? strokeExtras(lastBrush, s, palette.color(), palette.color2()) as Pick<ShapeItem, 'color2' | 'inside'> : {}),
        },
        ...(coversArea(lastBrush) ? { as: areaOf(lastBrush, shapeKind === 'line') } : {}),
      };
    } else if (tool === 'fill') {
      if (!dismissPress) live = { kind: 'filltap', x, y }; // fills on lift, so a long press can pick a color instead
    } else if (tool === 'lasso') {
      live = { kind: 'lassofill', points: [r2(x), r2(y)], ...(isLassoBrush(lassoLook) ? { as: areaOf(lassoLook) } : {}) };
    } else if (tool === 'eyedropper' && !dismissPress) {
      live = { kind: 'pick' };
      pickAt(x, y);
    }
    if ((live?.kind === 'stroke' && !trace) || live?.kind === 'shape' || live?.kind === 'lassofill') startFresh(); // a moving line is added to what is held
    if (modifying()) lookDue = true;
    if (route === 'draw' && live && live.kind !== 'pick') armHold(x, y);
    overlayDirty = true;
  }

  /** Holding the pen still at the start of a stroke turns it into an eyedropper pick (the stroke is dropped). */
  function armHold(x: number, y: number): void {
    cancelHold();
    const owner = live;
    hold = {
      x, y,
      timer: window.setTimeout(() => {
        hold = null;
        if (closed || !owner || live !== owner) return;
        live = { kind: 'pick' };
        dropFresh(fresh);
        if (lookShown) pushGL(); // the color is picked from the picture without it
        pickAt(x, y);
        overlayDirty = true;
        try { navigator.vibrate?.(12); } catch { /* no vibration */ }
      }, HOLD_MS),
    };
  }
  function cancelHold(): void {
    if (hold) { clearTimeout(hold.timer); hold = null; }
  }

  function startSelectPress(x: number, y: number): void {
    if (dismissPress) return;
    const layer = getLayer(p, p.activeLayerId);
    if (!layer) return;
    if (!sel.active && isPlaced(layer)) syncSelect(); // the box went away (e.g. during playback): a tap brings it back
    if (sel.active) {
      const h = sel.hit(x, y);
      if (h) { sel.startDrag(h, x, y); live = { kind: 'seldrag' }; return; }
      if (sel.isImage) return;
      endSelection(true); // a press outside commits the old selection, then starts a new lasso (or a tap-select)
    }
    if (layer.kind === 'drawing') { sel.startLasso(x, y); live = { kind: 'lasso' }; }
  }

  function finishLasso(): void {
    const poly = sel.endLasso();
    const layer = activeDrawingLayer();
    if (!layer) return;
    const ids = lassoSelect(layer, poly, (12 * dpr) / view.scale);
    if (ids.length) startSelection(ids);
  }

  function onStrokeMove(points: number[], predicted: number[], pressures: number[]): void {
    if (!live) return;
    const n = points.length;
    if (hold && n >= 2 && Math.hypot(points[n - 2] - hold.x, points[n - 1] - hold.y) * view.scale > HOLD_SLOP_PX * dpr) cancelHold();
    if (live.kind === 'stroke' || live.kind === 'erase') {
      for (let i = 0; i < n; i++) live.item.points.push(r2(points[i]));
      live.predicted = predicted;
      if (live.kind === 'stroke') { // points that came together are spread over the time since the last ones
        const t0 = live.times[live.times.length - 1], t1 = performance.now();
        for (let i = 1; i <= n / 2; i++) live.times.push(t0 + ((t1 - t0) * i) / (n / 2));
      }
      if (live.kind === 'stroke' && (live.item.w || live.item.a)) {
        const s = settings[live.item.brush];
        for (let i = 0; i < n / 2; i++) {
          const pr = pressures[i] ?? 1;
          live.item.w?.push(sizeFactor(curve, pr, s.pSize));
          live.item.a?.push(alphaFactor(curve, pr, s.pOpacity));
        }
      }
    } else if (live.kind === 'shape' && n >= 2) {
      live.item = { ...live.item, b: [r2(points[n - 2]), r2(points[n - 1])] };
    } else if (live.kind === 'pick' && n >= 2) {
      pickAt(points[n - 2], points[n - 1]);
    } else if (live.kind === 'seldrag' && n >= 2) {
      sel.dragTo(points[n - 2], points[n - 1]);
    } else if (live.kind === 'lasso') {
      sel.lassoTo(points);
    } else if (live.kind === 'lassofill' || live.kind === 'path') {
      for (let i = 0; i < n; i++) live.points.push(r2(points[i]));
    }
    if (modifying()) lookDue = true;
    overlayDirty = true;
  }

  /** Lift and system cancel both commit what was drawn (a cancelled stroke still keeps its ink). */
  function onStrokeEnd(): void {
    const was = fresh;
    const later = finishStroke(); // the lasso's fill lands a moment later
    if (later) void later.finally(() => dropFresh(was));
    else dropFresh(was);
  }
  function finishStroke(): Promise<void> | void {
    lastInkAt = performance.now();
    const l = live;
    live = null;
    overlayDirty = true;
    cancelHold();
    if (!l || closed) return;
    if (l.kind === 'filltap') { void fillAt(l.x, l.y); return; }
    if (l.kind === 'lassofill') {
      if (l.points.length < 6 || isTapPoints(l.points)) return;
      if (!l.as) return lassoFill(l.points);
      const on = activeDrawingLayer();
      if (!on) return;
      const piece: StrokeItem = { ...l.as, points: l.points, closed: true };
      addInk(on.id, piece);
      inkUsed(piece);
      pickUp(piece);
      return;
    }
    if (l.kind === 'path') {
      const s = getLayer(full, l.id);
      if (s?.kind !== 'sticker' || l.points.length < 4 || isTapPoints(l.points)) { say('No path: draw a line'); return; }
      const pts = thinPath(l.points);
      const frames = s.path?.frames ?? Math.max(2, frameCount(full) - (s.start ?? 0));
      commitFull(updateLayer(full, l.id, { path: { pts, frames } }));
      return;
    }
    if (l.kind === 'seldrag') { sel.endDrag(); if (sel.isImage && sel.pending) { sel.commit(); syncSelect(); } return; }
    if (l.kind === 'lasso') { finishLasso(); return; }
    const layer = activeDrawingLayer();
    if (l.kind === 'pick') {
      if (toolBeforePick) setTool(toolBeforePick);
      return;
    }
    if (l.kind === 'erase' && !layer) {
      const img = activeImageLayer();
      if (img && l.item.points.length >= 2 && !(dismissPress && isTap(l.item))) queueImageErase(img.id, l.item, {
        id: 'erase-preview', kind: 'stroke', brush: 'pen', color: p.background, size: l.item.size, opacity: 1,
        points: l.item.points, boil: { type: 'none', strength: 0 }, seed: 0, transform: IDENTITY,
      });
      return;
    }
    if (!layer) return;
    let item: Item | null = null;
    if (l.kind === 'stroke' || l.kind === 'erase') {
      if (l.item.points.length >= 2) item = l.item;
    } else if (Math.hypot(l.item.b[0] - l.item.a[0], l.item.b[1] - l.item.a[1]) >= 1) {
      item = l.as ? { ...l.as, ...shapeArea(l.item.shape, l.item.a, l.item.b) } : l.item;
    }
    if (!item || (dismissPress && isTap(item))) return;
    if (item.kind === 'erase') commitProject(appendItem(p, layer.id, item));
    else if (trace && l.kind === 'stroke') addTrace(layer.id, l.item, l.times, trace);
    else { addInk(layer.id, item); pickUp(item); }
    if (item.kind !== 'erase') inkUsed(item);
  }

  /** True when an item's points all sit within a few screen pixels of each other. */
  function isTap(it: Item): boolean {
    return isTapPoints(it.kind === 'shape' ? [...it.a, ...it.b] : it.kind === 'fill' ? [] : it.points);
  }
  function isTapPoints(pts: number[]): boolean {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
    }
    return Math.max(x1 - x0, y1 - y0) * view.scale <= TAP_SLOP_PX * dpr;
  }

  function pickAt(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= p.width || y >= p.height || glLost) return;
    pickPos = [x, y];
    const [r, g, b, a] = compositor.readPixel(x, y);
    palette.setColor(a === 0 ? p.background : rgbToHex(r, g, b));
  }

  async function fillAt(x: number, y: number): Promise<void> {
    const layer = activeDrawingLayer();
    if (!layer || filling) return;
    filling = true;
    // The fill belongs to the drawing you tapped, even if you are on another frame (or drawing) when it lands.
    const l0 = getLayer(full, layer.id), at = l0 && isAnimated(l0) ? runAt(l0, cur).start : cur;
    // Capture the look at tap time: the color or brush may change while the mask encodes.
    const color = palette.color();
    const { boil } = settings.fill;
    const opacity = 1; // a see-through fill would show the seam it covers under the line
    try {
      const W = p.width, H = p.height;
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      for (const op of mergeLayout(layer.items.filter((it) => !isLookItem(it)))) drawOp(g, op, deps.assets); // as shown: merged pieces are one shape
      const rgba = g.getImageData(0, 0, W, H).data;
      const flood = floodFill(rgba, W, H, x, y);
      if (!flood) return;
      const res = growFill(flood, rgba, W, H); // tuck under the lines' soft edges so no seam shows
      const img = new ImageData(res.w, res.h);
      for (let i = 0; i < res.mask.length; i++) img.data[i * 4 + 3] = res.mask[i];
      const mc = new OffscreenCanvas(res.w, res.h);
      mc.getContext('2d')!.putImageData(img, 0, 0);
      await addFillMask(layer.id, mc, res, color, opacity, boil, undefined, { frame: at, fresh: false });
    } catch (err) {
      console.error('fill failed', err);
      say('That fill did not work');
    } finally {
      filling = false;
    }
  }

  /** Fills the inside of a freehand loop (closed back to its start; crossings still fill). */
  async function lassoFill(pts: number[]): Promise<void> {
    const layer = activeDrawingLayer();
    if (!layer || filling) return;
    const box = pointsBox(pts, p.width, p.height, 1);
    if (!box) return;
    if (isLassoPaper(lassoLook)) {
      // the torn paper brushes, as one closed piece along the loop
      const brush = LASSO_PAPER[lassoLook];
      const item = lassoPaperItem({ id: newId(), look: lassoLook, loop: pts.map(r2), color: palette.color(), color2: palette.color2(), seed: randomSeed(), settings: settings[brush] });
      addInk(layer.id, item);
      inkUsed(item);
      return;
    }
    filling = true;
    const at = cur; // the frame it was drawn on
    const color = palette.color();
    const { boil } = settings.fill;
    const effect = lassoLook === 'fill' ? undefined : lassoLook;
    const depth = effectDepth(p.width, p.height);
    // A torn edge wanders in and out of the loop you drew.
    const loop = effect === 'torn' || effect === 'collage' ? roughenLoop(pts, depth * 0.5, randomSeed()) : pts;
    try {
      const mc = new OffscreenCanvas(box.w, box.h);
      const g = mc.getContext('2d')!;
      g.translate(-box.x, -box.y);
      g.beginPath();
      g.moveTo(loop[0], loop[1]);
      for (let i = 2; i + 1 < loop.length; i += 2) g.lineTo(loop[i], loop[i + 1]);
      g.closePath();
      g.fillStyle = '#000';
      g.fill('nonzero');
      await addFillMask(layer.id, mc, box, color, 1, boil, effect ? { effect: effect as FillEffect, depth } : undefined, { frame: at, fresh: true });
    } catch (err) {
      console.error('lasso fill failed', err);
      say('That fill did not work');
    } finally {
      filling = false;
    }
  }

  /** Stores an alpha mask as a fill item on the layer (one undo step). `on`: which frame's drawing it goes to; fresh = as new ink there. */
  async function addFillMask(layerId: string, mc: OffscreenCanvas, box: { x: number; y: number; w: number; h: number },
    color: string, opacity: number, boil: FillItem['boil'], fx?: { effect: FillEffect; depth: number }, on = { frame: cur, fresh: false }): Promise<void> {
    const blob = await mc.convertToBlob({ type: 'image/png' });
    const bmp = await decodeBitmap(blob);
    if (closed) return;
    const maskId = newId();
    deps.assets.put(maskId, bmp);
    deps.assets.putBlob?.(maskId, blob);
    const item: FillItem = {
      id: newId(), kind: 'fill', color, opacity, mask: maskId, x: box.x, y: box.y, w: box.w, h: box.h,
      boil: { ...boil }, transform: IDENTITY, ...fx,
    };
    while (live && fresh && !closed) await new Promise((r) => setTimeout(r, 40)); // a new drawing is being started: let that stroke finish
    if (closed || !getLayer(p, layerId)) return; // layer vanished while decoding
    if (on.fresh) addInk(layerId, item, on.frame);
    else {
      endSelection(true);
      if (on.frame >= frameCount(full)) return;
      commitFull(storeFrame(appendItem(atFrame(full, on.frame), layerId, item), on.frame));
    }
    if (fx?.effect === 'raise' || fx?.effect === 'press') return; // they don't use the color
    palette.noteUsed(color);
    panelsColor();
  }

  function drawOverlay(): void {
    const ctx = octx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const moving = imagePreview ? getLayer(p, imagePreview.layerId) : undefined;
    if (moving?.kind === 'sticker') {
      ctx.save();
      ctx.setTransform(...viewMatrix(view));
      ctx.transform(...mul(imagePreview!.m, moving.transform));
      ctx.drawImage(stickerGhost(moving), 0, 0, moving.w, moving.h);
      ctx.restore();
    }
    const skin = onionImage();
    if (skin) {
      ctx.save();
      ctx.setTransform(...viewMatrix(view));
      ctx.drawImage(skin, 0, 0);
      ctx.restore();
    }
    if (live && (live.kind === 'stroke' || live.kind === 'erase' || live.kind === 'shape')) {
      const t = viewMatrix(view);
      if (live.kind === 'shape') {
        // a few dozen points at most; torn paper shows as a plain band until it is put down (tearing is too slow per move)
        const torn = live.item.brush === 'torn' || live.item.brush === 'torn2';
        if (live.as && live.item.shape !== 'line') drawLoop(ctx, shapeArea(live.item.shape, live.item.a, live.item.b).points, !isLookBrush(live.as.brush));
        else drawItem(ctx, { ...live.item, transform: t, ...(torn || live.as ? { brush: 'marker' as const, opacity: live.item.opacity * (torn ? 0.8 : 0.45) } : {}) }, deps.assets);
      } else if (live.preview) live.preview.render(ctx, t, live.predicted); // incremental: only the new segment is drawn each frame
      else if (live.kind === 'stroke' && compositor.missing(kindOf(live.item.brush as LookBrush))) drawItem(ctx, { ...plainItem(live.item), transform: t }, deps.assets); // its look isn't ready yet
    }
    if (eraseQueue.length) {
      const t = viewMatrix(view);
      for (const e of eraseQueue) drawItem(ctx, { ...e.look, transform: t }, deps.assets); // cuts still being made
    }
    if (live?.kind === 'lassofill') drawLoop(ctx, live.points, !live.as || !isLookBrush(live.as.brush));
    const pathLine = live?.kind === 'path' ? live.points : (() => { const a = getLayer(p, p.activeLayerId); return a?.kind === 'sticker' && !playing ? a.path?.pts : undefined; })();
    if (pathLine && pathLine.length >= 4) {
      ctx.save();
      ctx.setTransform(...viewMatrix(view));
      ctx.beginPath();
      ctx.moveTo(pathLine[0], pathLine[1]);
      for (let i = 2; i < pathLine.length; i += 2) ctx.lineTo(pathLine[i], pathLine[i + 1]);
      ctx.setLineDash([8 / view.scale, 6 / view.scale]);
      ctx.lineWidth = 2.5 / view.scale;
      ctx.strokeStyle = 'rgba(40, 120, 220, 0.85)';
      ctx.stroke();
      ctx.restore();
    }
    if ((live?.kind === 'pick' || fingerHold.picking) && pickPos) drawLoupe(ctx, pickPos);
    if (sizing) drawSizeRing(ctx, null, settings[sizing.key].size, true);
    else if (!live && hoverAt) {
      const key = sizeKey();
      if (key && tool !== 'fill' && tool !== 'lasso' && tool !== 'eyedropper' && tool !== 'select') drawSizeRing(ctx, hoverAt, settings[key].size, false);
    }
    sel.draw(ctx);
    placeBar();
  }

  let ghost: { layer: StickerLayer; frame: number; canvas: OffscreenCanvas } | null = null;
  /** A sticker as it shows now, drawn once at up to 1024 px (the overlay shows it while it is being moved). */
  function stickerGhost(l: StickerLayer): OffscreenCanvas {
    const frame = stickerFrame(l, stickerClock());
    if (ghost && ghost.layer === l && ghost.frame === frame) return ghost.canvas;
    const k = Math.min(1, 1024 / Math.max(l.w, l.h));
    const W = Math.max(1, Math.round(l.w * k)), H = Math.max(1, Math.round(l.h * k));
    const canvas = new OffscreenCanvas(W, H);
    const one: StickerLayer = { ...l, start: undefined, path: undefined, transform: [W / l.w, 0, 0, H / l.h, 0, 0] };
    const shown = expandStickers({ ...p, layers: [one] }, stickerClock()), ready = looksReady(shown);
    paintLayers(canvas.getContext('2d')!, ready ? shown : withoutLooks(shown), 1, W, H, deps.assets);
    if (ready) ghost = { layer: l, frame, canvas };
    return canvas;
  }

  /** The loop being drawn, dashed; `filled`: with the color it will be (a modifier shows in the picture itself). */
  function drawLoop(ctx: OffscreenCanvasRenderingContext2D, pts: number[], filled: boolean): void {
    if (pts.length < 4) return;
    const path = () => {
      ctx.setTransform(...viewMatrix(view));
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.closePath();
    };
    ctx.save();
    path();
    if (filled) {
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = palette.color();
      ctx.fill('nonzero');
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); // stroke in screen px
    if (!filled) { ctx.lineWidth = 3 * dpr; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke(); } // seen on any picture
    ctx.lineWidth = 1.5 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.strokeStyle = '#2b2840';
    ctx.stroke();
    ctx.restore();
  }

  /** The picked color in a ring above the pen (below it near the top edge). */
  function drawLoupe(ctx: OffscreenCanvasRenderingContext2D, at: [number, number]): void {
    const [sx, sy] = canvasToScreen(view, at[0], at[1]);
    const r = 24 * dpr, gap = 62 * dpr;
    const cy = sy - gap < r + 4 ? sy + gap : sy - gap;
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = palette.color();
    ctx.fill();
    ctx.lineWidth = 5 * dpr;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = '#2b2840';
    ctx.beginPath();
    ctx.arc(sx, cy, r + 2.5 * dpr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Outline of the brush tip at its real on-screen size: at the pen (hover), or mid-screen with the number (sizing). */
  function drawSizeRing(ctx: OffscreenCanvasRenderingContext2D, at: [number, number] | null, size: number, label: boolean): void {
    let sx: number, sy: number;
    if (at) [sx, sy] = canvasToScreen(view, at[0], at[1]);
    else { sx = overlay.width / 2; sy = overlay.height / 2; }
    const r = Math.max(1.5 * dpr, (size / 2) * view.scale);
    const square = (sizing ? sizing.key : sizeKey()) === 'pixel';
    const path = () => {
      ctx.beginPath();
      if (square) ctx.rect(sx - r, sy - r, 2 * r, 2 * r);
      else ctx.arc(sx, sy, r, 0, Math.PI * 2);
    };
    ctx.save();
    path();
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.lineWidth = 1.2 * dpr;
    ctx.strokeStyle = '#2b2840';
    ctx.stroke();
    if (label) {
      const text = `${size} px`;
      ctx.font = `600 ${15 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ty = sy + r + 22 * dpr;
      const w = ctx.measureText(text).width + 18 * dpr;
      ctx.fillStyle = 'rgba(43,40,64,0.85)';
      ctx.beginPath();
      ctx.roundRect(sx - w / 2, ty - 13 * dpr, w, 26 * dpr, 13 * dpr);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, sx, ty);
    }
    ctx.restore();
  }

  /** Which brush settings the size ring and the three-finger slide apply to. */
  function sizeKey(): SettingsKey {
    return settingsKeyFor(tool, lastBrush, lassoLook) ?? lastBrush;
  }

  /** Screen (client px) to canvas coordinates. */
  function canvasAt(cx: number, cy: number): [number, number] {
    const r = stage.getBoundingClientRect();
    const sx = (cx - r.left) * dpr, sy = (cy - r.top) * dpr;
    const c = Math.cos(view.rotation) / view.scale, s = Math.sin(view.rotation) / view.scale;
    const dx = sx - view.tx, dy = sy - view.ty;
    return [c * dx + s * dy, -s * dx + c * dy];
  }

  // One finger held still picks a color: the loupe follows the finger, lifting keeps the color.
  const fingerHold = new FingerHold();
  const touchIds = new Set<number>();
  let fingerTimer = 0;
  function startFingerPick(): void {
    const at = fingerHold.start;
    if (closed || exporting || !at) return;
    const [x, y] = canvasAt(at[0], at[1]);
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) { fingerHold.cancel(); return; } // off the artboard: stays a pan
    if (!fingerHold.due(performance.now() + 1)) return; // +1: a timer may land a hair before the event clock says 450 ms
    gesture.cancel(); // the held finger is no longer a pan, and lifting it is no tap
    pickPos = null;
    pickAt(x, y);
    overlayDirty = true;
    try { navigator.vibrate?.(12); } catch { /* no vibration */ }
  }
  function endFingerPick(): void {
    clearTimeout(fingerTimer);
    fingerHold.cancel();
    if (pickPos && live?.kind !== 'pick') { pickPos = null; }
    overlayDirty = true;
  }

  const tracker = new PenTracker(stage, {
    toCanvas: canvasAt,
    isEraserTool: () => tool === 'eraser',
    onStrokeStart,
    onStrokeMove,
    onStrokeEnd,
    onStrokeCancel: onStrokeEnd,
    onPenActivity: (t) => { gesture.notePen(t); lastInkAt = performance.now(); },
    onHover: (x, y) => { hoverAt = [x, y]; overlayDirty = true; },
    onHoverEnd: () => { if (hoverAt) { hoverAt = null; overlayDirty = true; } },
    onTouch: (kind, id, x, y, t) => {
      if (kind === 'up' || kind === 'cancel') touchIds.delete(id); // always, so a finger lifted under a dialog can't stick
      if (exporting) { gesture.cancel(); endFingerPick(); return; } // no undo/redo taps or pinches under the export dialog
      if (kind === 'down') {
        popover.close();
        touchIds.add(id);
        if (fingerHold.down(id, x, y, t, touchIds.size)) {
          clearTimeout(fingerTimer);
          fingerTimer = window.setTimeout(startFingerPick, FINGER_HOLD_MS);
        }
        if (!fingerHold.picking) gesture.down(id, x, y, t);
        return;
      }
      if (kind === 'move') {
        if (fingerHold.move(id, x, y) === 'pick') { pickAt(...canvasAt(x, y)); overlayDirty = true; }
        else if (!fingerHold.picking) gesture.move(id, x, y, t);
        return;
      }
      touchIds.delete(id);
      if (kind === 'cancel') { gesture.cancel(); endFingerPick(); return; }
      if (fingerHold.up(id)) { endFingerPick(); return; }
      if (fingerHold.picking) return; // another finger lifted mid-pick
      {
        const ev = gesture.up(id, t);
        if (ev === 'undo') undo();
        else if (ev === 'redo') redo();
        else if (ev === 'focus') setFocus(!focus);
      }
    },
  });

  // Palms resting on the tools or colors press nothing (the canvas has its own palm rejection).
  const unguard = [top, rail.root, palette.root, bar, frameBar, stepper, timeline.root].map((e) => guardTouches(e, () => performance.now() < tracker.penActiveUntil()));
  {
    const saved = safeStorage()?.getItem(LAYOUT_KEY);
    if (saved === 'studio' || saved === 'compact') setLayout(saved);
  }

  const gesture = new GestureTracker();
  gesture.onTransform = ({ dx, dy, scale, cx, cy }) => {
    const r = stage.getBoundingClientRect();
    const moved: View = { ...view, tx: view.tx + dx * dpr, ty: view.ty + dy * dpr };
    fitted = false;
    setView(zoomAround(moved, scale, (cx - r.left) * dpr, (cy - r.top) * dpr));
  };
  // Three fingers sliding up grow the brush, down shrink it (the size slider's curve, so small sizes stay fine-grained).
  gesture.onSize = (dy) => {
    if (exporting) return;
    if (!sizing) { const key = sizeKey(); sizing = { key, pos: sizeToSlider(settings[key].size) }; }
    sizing.pos = Math.max(0, Math.min(SLIDER_STEPS, sizing.pos - (dy / SIZE_SLIDE_PX) * SLIDER_STEPS));
    settings[sizing.key].size = sliderToSize(sizing.pos);
    refreshSize();
    overlayDirty = true;
  };
  gesture.onSizeEnd = () => {
    if (!sizing) return;
    sizing = null;
    persistSettings();
    overlayDirty = true;
  };

  // Mouse conveniences for PC testing: wheel zooms around the cursor, middle-drag pans.
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const k = e.deltaMode === 1 ? 0.05 : 0.0015;
    fitted = false;
    setView(zoomAround(view, Math.exp(-e.deltaY * k * (e.ctrlKey ? 4 : 1)), (e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr));
  };
  stage.addEventListener('wheel', onWheel, { passive: false });
  let panFrom: [number, number] | null = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 1) return;
    e.preventDefault();
    panFrom = [e.clientX, e.clientY];
    try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!panFrom) return;
    fitted = false;
    setView({ ...view, tx: view.tx + (e.clientX - panFrom[0]) * dpr, ty: view.ty + (e.clientY - panFrom[1]) * dpr });
    panFrom = [e.clientX, e.clientY];
  });
  const endPan = () => { panFrom = null; };
  stage.addEventListener('pointerup', endPan);
  stage.addEventListener('pointercancel', endPan);

  // ---------- view, sizing, render loop ----------
  function setView(v: View): void {
    view = v;
    dirty = true;
    overlayDirty = true;
    placeFrame();
    placeStepper();
  }

  function placeFrame(): void {
    const [x0, y0] = canvasToScreen(view, 0, 0);
    frame.style.left = x0 / dpr + 'px';
    frame.style.top = y0 / dpr + 'px';
    frame.style.width = (p.width * view.scale) / dpr + 'px';
    frame.style.height = (p.height * view.scale) / dpr + 'px';
  }

  /** Fit the artboard into the space between the rail, the palette and the top bar. */
  function fit(): View {
    // The side panels end above the docked timeline, however tall it is and whatever the button size.
    const dockH = animView && !focus ? timeline.root.getBoundingClientRect().height : 0;
    if (dockH > 0) shell.style.setProperty('--bp-dock', `${dockH / (uiScale / 100) + 20}px`);
    else shell.style.removeProperty('--bp-dock');
    const { s, l, r, t, bottom } = freeArea();
    // In the studio layout the frame strip sits under the canvas area, between the sidebars.
    const sided = layout !== 'simple' && !focus;
    const z = uiScale / 100; // the strip is zoomed with the buttons, so its own lengths count in zoomed px
    frameBar.style.left = sided ? `${(l + r) / 2 / z}px` : '';
    frameBar.style.maxWidth = sided ? `${Math.max(160, r - l - 24) / z}px` : '';
    const room = stepper.hidden ? 0 : 36; // the frame stepper's row (fitView adds its own margin)
    const w = Math.max(100, r - l), h = Math.max(100, s.height - t - bottom - room);
    const v = fitView(p.width, p.height, w * dpr, h * dpr, 24 * dpr);
    return (lastFit = { ...v, tx: v.tx + l * dpr, ty: v.ty + t * dpr });
  }

  /** The frame stepper sits centered over the free canvas area, just above the frame strip. */
  function placeStepper(): void {
    if (stepper.hidden) return;
    const { l, r, bottom } = freeArea();
    stepper.style.left = `${(l + r) / 2}px`;
    stepper.style.bottom = `${bottom + 10}px`;
  }

  /** The stage's free space (CSS px from its edges) between the panels, the top bar and the frame strip. */
  function freeArea(): { s: DOMRect; l: number; r: number; t: number; bottom: number } {
    const s = stage.getBoundingClientRect();
    let l = 0, r = s.width, t = 0, bottom = 0;
    if (!focus) {
      // The rail and the palette each sit on one side (which one depends on handedness).
      for (const panel of [rail.root, palette.root, ...(studio ? [studio.left, studio.right] : []), ...(compact ? [compact.root] : [])]) {
        const b = panel.getBoundingClientRect();
        if (b.width === 0 || panel.classList.contains('over')) continue; // a sidebar sliding over the canvas takes no room
        if ((b.left + b.right) / 2 - s.left < s.width / 2) l = Math.max(l, b.right - s.left);
        else r = Math.min(r, b.left - s.left);
      }
      t = Math.max(0, top.getBoundingClientRect().bottom - s.top);
      for (const bar_ of [frameBar, timeline.root]) {
        const fb = bar_.getBoundingClientRect();
        if (fb.height > 0) bottom = Math.max(bottom, s.bottom - fb.top);
      }
    }
    return { s, l, r, t, bottom };
  }

  const resize = () => {
    dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(stage.clientWidth * dpr)), h = Math.max(1, Math.round(stage.clientHeight * dpr));
    if (glCanvas.width !== w || glCanvas.height !== h) {
      glCanvas.width = overlay.width = w;
      glCanvas.height = overlay.height = h;
    }
    popover.close();
    fitted = true;
    setView(fit());
  };
  resize(); // fit now so input before the first observer callback already maps through a real view
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  // More layers make the timeline taller: the panels, the frame stepper and an unmoved canvas make room.
  const dockRo = new ResizeObserver(() => { if (closed) return; const still = view === lastFit, v = fit(); if (still) setView(v); else placeStepper(); });
  dockRo.observe(timeline.root);

  const tick = (now: number) => {
    if (closed) return;
    raf = requestAnimationFrame(tick); // first, so a throw below can't stop the loop for good
    if (playing) {
      if (full.sound !== heardSound || full.anim !== heardAnim) startSound();
      const v = playV0 + Math.floor(((now - playT0) * 24) / 1000);
      const m = playMoment(full, playV0 + ((now - playT0) * 24) / 1000), f = m.cel;
      playU = m.u;
      if (f !== cur) goFrame(f, true);
      else if (smoothRate(full) && videoAssetsAt(full, cur, playU).join() !== shownVideo) pushGL(); // the video moved on under the same drawing
      else if (stickerKey(stickerClock()) !== lastStickerKey) pushGL(); // a sticker's own frame moved on
      else if (preparedFor !== cur && !glLost && !exporting && prepareMs < (animHold(animOf(full)) * 1000) / 24) {
        // In the gap before the next drawing is due, build it, so showing it is just a switch (long animations
        // stutter otherwise: a frame's strokes are drawn and uploaded the moment it comes up).
        preparedFor = cur;
        const t0 = performance.now();
        const a = animOf(full);
        compositor.prepare(atFrame(full, playFrameAt(full, (Math.floor(v / animHold(a)) + 1) * animHold(a))), deps.assets);
        prepareMs = performance.now() - t0;
      }
    }
    if (!glLost && !exporting) {
      // A modifier under the pen changes the picture itself: that is made again at most once a frame, and less often when
      // it takes long (the pen comes first). One that was dropped goes out again.
      if ((lookDue && now - lookAt > lookMs) || (lookShown && !live)) {
        const t0 = performance.now();
        pushGL();
        lookAt = now;
        lookMs = performance.now() - t0;
      }
      if (compositor.looksArrived()) { dirty = true; overlayDirty = true; }
    }
    // On a drawing too large to keep every boil step ready, the boil rests while the pen is down, so the stroke keeps up.
    const inking = live?.kind === 'stroke' || live?.kind === 'erase' || live?.kind === 'shape' || live?.kind === 'lassofill';
    const bf = inking && lastBf >= 0 && !glLost && compositor.heavy ? lastBf : boilFrameAt(Math.floor((now * 24) / 1000), p.timing, slowestBoil(p.layers));
    if (glLost || exporting) {
      // nothing to draw with (lost), or nothing to draw (suspended for the export): the canvas keeps its last frame
    } else if (dirty || bf !== lastBf) {
      compositor.render(bf, view, { cel: cur, sheet: playing }); // the sheet shift shows only in playback
      lastBf = bf;
      dirty = false;
    }
    if (overlayDirty) { drawOverlay(); overlayDirty = false; }
  };
  raf = requestAnimationFrame(tick);

  return {
    close() {
      if (closed) return;
      dropFresh(fresh);
      endSelection(true); // a pending move/rotate is saved before teardown
      closed = true;
      cancelAnimationFrame(raf);
      clearTimeout(toastTimer);
      cancelHold();
      clearTimeout(thumbTimer);
      clearTimeout(onionTimer);
      timeline.dispose();
      player.dispose();
      document.removeEventListener('visibilitychange', onHidden);
      clearTimeout(fingerTimer);
      for (const u of unguard) u();
      tracker.dispose();
      studio?.dispose();
      ro.disconnect();
      dockRo.disconnect();
      stage.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      popover.dispose();
      glCanvas.removeEventListener('webglcontextlost', onContextLost);
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      if (!glLost) compositor.dispose();
      shell.remove();
    },
  };
}

function loadToolState(): { tool: ToolId; lastBrush: BrushId; shape: ShapeKind; lasso: LassoLook } {
  const fallback = { tool: 'pen' as ToolId, lastBrush: 'pen' as BrushId, shape: 'rect' as ShapeKind, lasso: 'fill' as LassoLook };
  try {
    const s = JSON.parse(safeStorage()?.getItem(TOOL_KEY) ?? 'null');
    if (!s) return fallback;
    const tools: ToolId[] = [...BRUSHES, 'eraser', 'fill', 'lasso', 'shape'];
    return {
      tool: tools.includes(s.tool) ? s.tool : fallback.tool,
      lastBrush: BRUSHES.includes(s.lastBrush) ? s.lastBrush : fallback.lastBrush,
      shape: ['line', 'rect', 'ellipse'].includes(s.shape) ? s.shape : fallback.shape,
      lasso: LASSO_LOOKS.includes(s.lasso) ? s.lasso : fallback.lasso,
    };
  } catch {
    return fallback;
  }
}
