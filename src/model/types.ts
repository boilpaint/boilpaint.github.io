/**
 * How a line moves (model/boils.ts): 'reshuffle' lays the piece down again on each boil step (see model/runs.ts), the rest
 * are done by the graphics chip. The last seven are only in older drawings: they are a boil of another size, or a boil
 * with something on top.
 */
export type BoilType = 'boil' | 'shake' | 'wave' | 'slices' | 'drip' | 'reshuffle' | 'none' | 'wiggle' | 'scratch' | 'chalk' | 'echo' | 'shimmer' | 'sparkle' | 'glow';
export type SparkShape = 'star' | 'plus' | 'dot' | 'heart';
/** Glints: `amount` how many, `size` px across, `color` one, 'own' (a pale one of the line) or 'rainbow'; `around`: near the line too; `twinkle`: they stay where they are and come and go. */
export interface Sparkle { amount: number; size: number; shape: SparkShape; color: string; around?: true; twinkle?: true }
/** What goes on top of a line, whichever way it moves. Amounts 0..100, lengths in canvas px. */
export interface BoilFx {
  sparkle?: Sparkle;
  /** A halo; without a color it is the line's own. */
  glow?: { amount: number; size: number; color?: string };
  /** A fainter copy, `far` px off, somewhere else on each step. */
  echo?: { amount: number; far: number };
  /** Grains of `size` px knocked out of the line. */
  chalk?: { amount: number; size: number };
  /** How much its color and brightness change from step to step. */
  shimmer?: { amount: number };
}
/** `strength` 0..300; `wide` -100..100: how fine or wide the way it moves is. */
export interface BoilSetting { type: BoilType; strength: number; wide?: number; fx?: BoilFx }
export type BrushId = 'pencil' | 'pen' | 'marker' | 'crayon' | 'spray' | 'pixel'
  | 'halftone' | 'tape' | 'fold' | 'riso' | 'linocut' | 'photocopy' | 'gouache' | 'watercolor' | 'charcoal' | 'glitter' | 'stitch' | 'staple' | 'coffee'
  | 'torn' | 'torn2' | 'masking' | 'bloom' | MaterialBrush | LookBrush;
/** Paint and loose things, drawn with light and shadow (render/materials.ts). */
export type MaterialBrush = 'splatter' | 'acrylic' | 'finger' | 'puffy' | 'glue' | 'sequins' | 'gems' | 'sprinkles' | 'confetti' | 'stars'
  | 'leaf' | 'candy' | 'eyes' | 'buttons' | 'pearls' | 'pompoms' | 'yarn' | 'washi' | 'flowers';
/**
 * What a modifier does to the picture under it (model/looks.ts says what each one's settings mean). 'reveal' cuts
 * through to what is under the picture, 'lift' picks a piece of the picture up, and 'plain' (layers only) leaves it be.
 */
export type LookKind = 'halftone' | 'bw' | 'paper' | 'riso' | 'photocopy' | 'cutpaper' | 'negative' | 'tracing' | 'mosaic' | 'misprint'
  | 'gel' | 'engrave' | 'pencil' | 'paint' | 'crayon' | 'strips' | 'drag' | 'zoom' | 'crumple' | 'glitter' | 'foil' | 'reveal' | 'lift' | 'plain';
export type LookBrush = `look-${Exclude<LookKind, 'plain'>}`;
/** When a look's pattern is laid again: never, on each boil step, or on each frame of the animation. */
export type LookChange = 'still' | 'boil' | 'frame';
/**
 * A look and its settings. `amount` 0..100; `size` in canvas px (mostly); `color` is its ink (absent = black) and
 * `color2` what is between the ink (absent = white; `clear`: nothing, the picture shows). In saved brush settings a
 * color can be 'mine': the drawing colors at the time.
 */
export interface Look { kind: LookKind; amount: number; size: number; angle?: number; style?: string; color?: string; color2?: string; clear?: true; paper?: PaperType; change: LookChange }
/** How a modifier stroke ends: a clean or soft edge, a white rim like a cut photo, or torn. */
export type LookEdge = 'clean' | 'soft' | 'white' | 'torn';
/** The settings of a layer's look that can differ from frame to frame. mix: how strongly it shows, 0..100. */
export interface LookVals { amount: number; size: number; mix: number }
export type LookOver = 'same' | 'random' | 'grow' | 'shrink' | 'pulse' | 'hand';
/** A look on a whole layer. `over`: how its settings go over the frames; `keys` (by hand): what was set on which frame, holding until the next. */
export interface LayerLook extends Look { id: string; mix: number; over?: LookOver; keys?: (LookVals | null)[]; off?: true }
/** A layer's looks: all on at once, or one per frame (in turn, or shuffled). */
export interface LayerFx { list: LayerLook[]; turns?: 'turns' | 'shuffle' }
/** Whose colors a material has: its own (sequins, candy and gold leaf as they come), the drawing colors, or a mix. */
export type BitColors = 'own' | 'mine' | 'two' | 'bright' | 'pastel';
/** A material's settings: `amount` 0..100 is how many pieces, how thick the paint or how much glitter (model/materials.ts); `style` which of its shapes or prints. */
export interface Bits { amount: number; colors: BitColors; style?: string }
export type Mat2D = [number, number, number, number, number, number]; // a b c d e f (canvas setTransform order)
export interface Timing { hold: 1 | 2 | 3 | 4; frames: number } // frames 2..8
interface ItemBase { id: string; transform: Mat2D }
/**
 * A brush stroke. `w` and `a` (pen pressure, already put through the user's curve) hold one factor (0..1) per point
 * for the size and the opacity; absent = full size / full opacity all along.
 */
/** How a torn two-tone piece's middle blends with what is under it. */
export type InsideBlend = 'normal' | 'multiply' | 'screen' | 'add' | 'overlay';
/** A torn two-tone piece's middle: the second color, or a paper texture tinted with it. */
export interface Inside { fill: 'color' | PaperType; opacity: number; blend: InsideBlend }
/**
 * `merge`: drawn with Merge on (it joins overlapping Merge-on strokes of the same brush, color and boil).
 * `color2` / `inside`: the second color and middle of a torn two-tone stroke.
 */
export interface StrokeItem extends ItemBase { kind: 'stroke'; brush: BrushId; color: string; size: number; opacity: number; points: number[]; boil: BoilSetting; seed: number; w?: number[]; a?: number[]; merge?: true; color2?: string; inside?: Inside; closed?: true /* a lasso piece: the loop's inside is paper too */; look?: Look /* modifier brushes */; edge?: LookEdge; from?: Mat2D /* a cut-out inside a placed sticker: where the piece was before it was moved */; bits?: Bits /* materials */; lay?: [number, number] /* render-only: which laying of a Reshuffle this is, and how far its pieces move (0..1) */ }
export interface ShapeItem extends ItemBase { kind: 'shape'; shape: 'line' | 'rect' | 'ellipse'; brush: BrushId; color: string; size: number; opacity: number; a: [number, number]; b: [number, number]; boil: BoilSetting; seed: number; color2?: string; inside?: Inside }
/**
 * Lasso looks beyond a flat fill: 'raise' lifts what is inside off the page (light from the top left, a shadow
 * outside), 'press' pushes it into the page, 'torn' / 'cut' are pieces of colored paper laid on top, 'crumple' creases
 * what is inside, 'stamp' prints the color patchily and 'scribble' hatches it.
 */
export type FillEffect = 'raise' | 'press' | 'torn' | 'cut' | 'crumple' | 'stamp' | 'scribble' | 'collage';
/** A solid fill, or (with `effect`) a raised, pressed-in or torn-paper area; `depth`: how far it lifts, canvas px. */
export interface FillItem extends ItemBase { kind: 'fill'; color: string; opacity: number; mask: string /* asset id, 8-bit alpha PNG */; x: number; y: number; w: number; h: number; boil: BoilSetting; effect?: FillEffect; depth?: number }
/** `tape`: a peeled masking tape strip: it cuts along the tape's own outline (that tape's seed) instead of a round line. */
export interface EraseItem extends ItemBase { kind: 'erase'; size: number; points: number[]; tape?: number }
export type Item = StrokeItem | ShapeItem | FillItem | EraseItem;
export type DrawItem = Exclude<Item, EraseItem>;
/**
 * A drawing layer. A layer that is animated keeps one item list per animation frame in `frames` (its `items` is then
 * empty in storage; the editor works on a view where `items` is the current frame, see model/anim.ts).
 */
/** How fast a layer boils next to the rest: half (each shape held twice as long), quarter, or still (it never moves). */
export type BoilSpeed = 'half' | 'quarter' | 'still';
/** `held`: frames that go on showing the drawing of the frame before them (see model/cels.ts). */
/** `shift`: render-only (never saved): a sticker piece on a path, drawn moved by this many canvas px. */
/** `at` / `outer`: render-only: a sticker piece's own frame and frame count (its looks go by those), and the looks put on the whole sticker. */
/** A keyframe that a linked copy follows, or that is one: the frame it starts on, and which one it follows (model/links.ts). */
export interface CelLink { id: string; f: number; from?: string }
export interface DrawingLayer { kind: 'drawing'; id: string; name: string; visible: boolean; opacity: number; items: Item[]; frames?: Item[][]; held?: boolean[]; links?: CelLink[]; boilSpeed?: BoilSpeed; shift?: [number, number]; fx?: LayerFx; at?: [number, number]; outer?: LayerFx }
export interface ImageLayer { kind: 'image'; id: string; name: string; visible: boolean; opacity: number; asset: string; w: number; h: number; transform: Mat2D; boil: BoilSetting; posterize: number /* 0 = off, else 2..32 */; fx?: LayerFx; at?: [number, number]; outer?: LayerFx }
/**
 * An imported video: one picture asset per animation frame (`frames` always has the animation's frame count; short
 * clips repeat their last frame). `asset` is frames[0] in storage and the current frame's id in an atFrame view, so
 * the renderer can treat it like an image layer.
 */
export interface VideoLayer { kind: 'video'; id: string; name: string; visible: boolean; opacity: number; asset: string; frames: string[]; w: number; h: number; transform: Mat2D; boil: BoilSetting; posterize: number; smooth?: SmoothVideo; fx?: LayerFx }
/**
 * The clip at its own speed, for playing and exporting under slower drawings: every picture in order, and how many of
 * them go by while one animation frame shows (30 fps under 4 fps: 7.5). The layer's `frames` are pictures out of these.
 */
export interface SmoothVideo { frames: string[]; per: number }
/** Layers that show a picture asset (images, and video in a frame view). */
export type PictureLayer = ImageLayer | VideoLayer;
/** What a sticker is made of: its source's visible drawing and picture layers (in order), frames kept. */
export type StickerPart = DrawingLayer | ImageLayer;
/**
 * A placed sticker: a copy of a library sticker's layers, moved by `transform` (sticker px -> canvas px). It shows on
 * every frame and loops its own `count` frames at its own `fps`. `rev` is the library version it was copied from.
 */
/** A line a placed sticker travels along (canvas px, x,y pairs), one step per drawing over `frames` drawings. */
export interface StickerPath { pts: number[]; frames: number }
/** start: the drawing it appears on (hidden before; its own animation starts there). path: it moves along a line from where it was placed. */
export interface StickerLayer { kind: 'sticker'; id: string; name: string; visible: boolean; opacity: number; stickerId: string; rev: number; w: number; h: number; fps: AnimFps; count: number; layers: StickerPart[]; transform: Mat2D; start?: number; path?: StickerPath; fx?: LayerFx }
export type Layer = DrawingLayer | ImageLayer | VideoLayer | StickerLayer;
/** Drawings per second; each divides 24 so every drawing holds a whole number of video frames. */
export type AnimFps = 2 | 3 | 4 | 6 | 8 | 12 | 24;
/** Frame-by-frame animation settings. Absent = a single still drawing. */
/** A color mark on a frame, just for sorting your own animation. */
export type FrameTag = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';
/** tags: one per frame (null = none); absent on drawings that never tagged a frame. */
/** range: the only frames playback loops (first and last), while working on that part. */
/** pingpong: play to the last drawing, then back to the first, instead of starting over. */
export interface Anim { count: number; fps: AnimFps; onion: boolean; tags?: (FrameTag | null)[]; pingpong?: boolean; range?: [number, number]; skin?: OnionSkin }
/** Onion skin: how many drawings before and after (0..3), and how strongly (10..100). */
export interface OnionSkin { before: number; after: number; strength: number }
export type PaperType = 'sketch' | 'watercolor' | 'canvas' | 'kraft' | 'newsprint' | 'rice';
/** A paper texture over the whole drawing. strength 0..100; `moves`: it shifts each boil frame, like re-shot paper. */
export interface Paper { type: PaperType; strength: number; moves: boolean }
/**
 * Print & scan: each animation frame looks printed, drawn on and rescanned. strength 0..100; `edge`: show the sheet's
 * edge; `fill`: the picture carries on past the sheet's edge (mirrored), so the scanner bed never shows.
 */
export interface Scan { strength: number; edge: boolean; fill?: true; dust?: boolean; tape?: boolean }
export interface Project { id: string; name: string; width: number; height: number; background: string; timing: Timing; layers: Layer[]; activeLayerId: string; createdAt: number; updatedAt: number; anim?: Anim; paper?: Paper; scan?: Scan; sound?: Sound }
/** The drawing's sound: a stored audio file. offset: seconds of it skipped at the start (below 0: silence first). volume 0..100. */
export interface Sound { asset: string; name: string; duration: number; offset: number; volume: number }
export const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];
export const VIDEO_FPS = 24;
/** Most videos in one drawing: each has a picture for every frame. */
export const MAX_VIDEOS = 2;
export const isPicture = (l: Layer): l is PictureLayer => l.kind === 'image' || l.kind === 'video';
/** Layers moved as one whole (a box with w, h and a transform): pictures, videos and stickers. */
export const isPlaced = (l: Layer): l is PictureLayer | StickerLayer => isPicture(l) || l.kind === 'sticker';
