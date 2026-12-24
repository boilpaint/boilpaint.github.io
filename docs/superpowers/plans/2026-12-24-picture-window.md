# Picture Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Two videos, brushes and lassos that change or cut through the picture under them, effects on layers, filled scan edges, and built-in material brushes.
**Architecture:** A modifier is a `StrokeItem` with a `look`; `splitRuns` gives it a run of its own, its shape becomes a one-channel mask on the GPU, and a shader per look reads a copy of the composite so far. Layer effects run the same shaders over the layer's own picture. Materials are ordinary brushes drawn with Canvas 2D.
**Tech Stack:** TypeScript, Vite, Vitest, WebGL2, Canvas 2D.
**Spec:** docs/superpowers/specs/2026-12-24-picture-window-design.md

## Global Constraints
- Drawings without looks render, export and cost exactly what they did.
- Everything seeded: the same frame always gives the same picture. Preview and exports share one path.
- Runs with a look are never baked. No tweening: values jump at keyframes.
- At most 2 videos (`MAX_VIDEOS`), 20 layers, 240 frames, 6 effects per layer.
- Labels are never cut off; every look and material is picked from a sample of itself.
- Work on branch `picture-window`. Pushing `main` publishes the site: only when Jed says so.

## Review Focus
- A file with an unknown look, brush or boil (from a newer version) opens, and only that piece is missing.
- A clip shorter than the drawing, added second: it loops (or holds) for all frames, at full speed too.
- Scissors with no picture below, or when that picture is hidden: they cut through their own layer.
- Adding, deleting, moving and retiming frames keeps by-hand effect settings on their frames.
- Undo after a modifier stroke on a held frame brings the hold back in one step.

### Task 1: Look model (types.ts, new model/looks.ts, storage/file.ts, anim.ts, cels.ts, project.ts; tests/model/looks.test.ts)
**Produces:** `LOOKS: Record<LookKind, LookMeta>`, `LOOK_KINDS`, `isLookBrush(b)`, `kindOf(b: LookBrush): LookKind`, `brushFor(kind): LookBrush`, `defaultLook(kind, scale = 1): Look`, `validLook(x): Look | null`, `validFx(x): LayerFx | undefined`, `valsAt(l: LayerLook, f: number, n: number): LookVals`, `layerLooksAt(l: Layer, b: Beat): PlacedLook[]` with `Beat {cel, count, step, steps}`, `fxMoves(fx)`, `looksMove(p)`, `patchLook(p, layerId, lookId, patch, f = 0)`, `remapFx(l, from)`, `MIXES`.
- [x] Failing tests for each `over` mode, turns, shuffle never repeating twice running, by-hand holding, keys following insert/delete/move/retime, sanitizing; implement; pass.

### Task 2: Two videos (video.ts, project.ts, anim.ts; tests/model/video.test.ts)
**Produces:** `MAX_VIDEOS = 2`, `videosIn(p)`, `addVideoLayer(p, layer, fps, place?: VideoPlace)` with `VideoPlace = {at: 'under'|'over'} | {replace: string}`, `videoPlaces(p, max)`, `fitClip(layer, count, loop)`, `videoImportFits(p, max, place?)`.
- [x] Failing tests: under/over/replace order, fps kept, looping frames and `smooth`, fastest `smoothRate`, duplicate allowed once; implement; pass.

### Task 3: Runs with looks and variants (runs.ts, new model/lays.ts, bake.ts, mixed-media.ts, looks.ts; tests/model/look-runs.test.ts)
**Produces:** `Run.look`, `Run.lay?: {i, n}`, `splitRuns(items, frames = 1)`, `layAt(step, n, frames)`, `LookArea {box, reach, from?}` with `spreadBox(box, looks)` and `needBox(box, looks)`, `shapeArea(shape, a, b)`.
- [x] Failing tests: neighbours with one look share a run, different ones don't, rim and torn edges give a second run, erasers reach masks, Reshuffle gives up to 4 stable copies, the last lay never equals the first; implement; pass.

### Task 4: Look shaders and the compositor (new render/look-shaders.ts, looks.ts, look-mask.ts, under.ts; compositor.ts, shaders.ts, gl.ts, export/mp4.ts, dev/looks.html, dev/scene.html)
**Produces:** `lookFragment(kind, gain)`, `LookPainter` (`warm`, `ready`, `draw`), `Compositor.render(bf, view, {cel, sheet})`, `Compositor.lazyLooks`, `drawLookMask(op, w, h, assets, margin)`, `lookRim(...)`, `cutsTo(layers, i, box, w, h)`.
- [x] Shader source tests; build; compare old drawings pixel for pixel before and after; judge every look on the dev page over real footage.

### Task 5: Small pictures (new render/look-paint.ts, render/small.ts, ui/look-sample.ts, ui/looks.webp; thumb.ts, layers-panel.ts, tools.ts)
**Produces:** `paintLook(ctx, look, o: PaintLook): boolean`, `paintItems`, `paintLayerLooks`, `drawScene(g, W, H, night)`, `lookPicture(kind, shape, W, H)`. The tiles come from `looks.webp`, a sheet drawn once by dev/look-sheet.html, so opening a picker doesn't have to make every shader first.
- [x] Gallery and timeline pictures match the canvas; without WebGL they go without looks.

### Task 6: Materials and Reshuffle (new model/materials.ts, model/scatter.ts, render/materials.ts, render/pieces.ts, render/relief.ts, render/tear.ts; mixed-media.ts; tests/model/scatter.test.ts, tests/model/materials.test.ts, tests/render/relief.test.ts)
**Produces:** `MATERIALS`, `drawMaterial(ctx, it)`, `scatterAlong`, `scatterInside`, `strung`, `piece(kind, v, color, s, px, turn)`, `layPaint(ctx, bounds, opacity, paint)`.
- [x] Failing tests: seeded, inside the loop, amount scales the count, a nudge moves pieces less at low strength; implement; judge each against the reels on the dev page.

### Task 7: Tools (new ui/modify-panel.ts, ui/dom.ts; tools.ts, studio.ts, compact.ts, editor.ts, icons.ts, live-stroke.ts, selection.ts, select.ts, style.css; tests/model/modify.test.ts)
**Produces:** `modifyLayer(p, overId): {project, added}`, `lookRows`, `edgeRow`, `bitsRows`.
- [x] Brush groups Materials and Modify, lasso tabs, Shapes as filled pieces, live preview through the compositor, Cut-out to Select, drawing on the layer above a picture.

### Task 8: Layers panel effects, import window, Sheet edge (new ui/effects.ts, ui/frame-bars.ts, ui/scan-edge.ts; layers-panel.ts, import-video.ts, editor.ts, scan.ts, shaders.ts; tests/model/effects.test.ts, tests/model/scan.test.ts)
**Produces:** `effectsList(ctx, eye)`, `frameBars(o)`, `sheetEdge(scan)`, `withEdge(scan, edge)`, `NEW_SCAN`, `maxGap(w, h)`, `edgeChoices(value, set)`.
- [x] Effects list with per-frame controls; Under / On top / Instead; Filled in / Plain / Shadow.

### Task 9: Whole-branch check
- [x] `npm test`, `npm run build`, MP4 / GIF / PNG exports compared with the preview, a drawing saved, backed up and reopened, phone width and all three layouts, old drawings against the published version, the built site offline, one fix pass.
