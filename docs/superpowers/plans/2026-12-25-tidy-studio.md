# Tidy Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Studio as Jed picked it: one set of sizes, a top bar of eight buttons in two panels, every setting in one named place, a drawing about a third bigger. Simple, Sidebar and the windows follow.
**Architecture:** The sizes are CSS variables, and `style.css` is folded into one rule per thing (today later rules undo earlier ones). Controls that repeat are made in `dom.ts`. The top bar and its menus leave `editor.ts` for `topbar.ts` and `menus.ts`, which only talk to the editor through small host interfaces. The panels keep their own code and get new shapes.
**Tech Stack:** TypeScript, Vite, Vitest, plain DOM and CSS.
**Spec:** docs/superpowers/specs/2026-12-25-tidy-studio-design.md. The picture to match is `crit/m-after.png`, the menus `crit/m-menus.png` (exact numbers in `crit/build-after.py`).

## Global Constraints
- Corners 16 / 10 / 4 px, gaps 4 / 8 / 12, text 15 / 13 / 11. Outlines (2 px) on panels only.
- Buttons 36 high, 32 in the top bar, 30 in dense places. Nothing tappable under 28 except the fold tabs.
- New fills are mixed in CSS from `--bp-accent` and `--bp-accent-soft`; `schemeVars` keeps its 10 variables.
- No cut-off words: only names people type end in "…".
- Drawings, exports, saved brushes and settings keys don't change. Only `boilpaint.topbar.v1` stops being read.
- Work on branch `tidy-studio`. Nothing is pushed until Jed says publish.

## Review Focus
- The top bar was hidden before the update: it is there, and nothing is left over it.
- Panel widths saved by hand stay; the old standard ones (290 and 260) become 288; a folded panel stays folded.
- In the timeline, a tap on a layer's eye only hides it (no scrubbing, no picking), and in the layers list a tap on the picture still picks the layer while a drag moves it.
- 150% buttons, an upright tablet and a 360 px phone: no word cut off, no button out of reach, menus scroll.
- Bars at 0, 100 and typed sizes 1 and 200: the number can be read and tapped in all four color schemes.

### Task 1: Shared sizes and controls (style.css, dom.ts, popover.ts, icons.ts; tests/ui/style.test.ts, tests/ui/theme.test.ts)
**Produces:** `--bp-r`, `--bp-r-in`, `--bp-r-xs`, `--bp-g1..3`, `--bp-t-lg`, `--bp-t`, `--bp-t-sm`, `--bp-fill`, `--bp-fill-2` (what you are on, 16% accent), `--bp-fill-3` (what is picked, 30%), `--bp-side-l`, `--bp-side-r`; `caret()`, `heading(text)`, `segment(options, labels, value, onPick)`, `labelled(label, content)`, `switchRow(label, on, set, title?)`, `menuItem(icon, label, fn)`, `wordButton(icon, word, label, cls?)`; `Popover.open(anchor, content, side, onClose?, under?)` where `under` is the element whose left edge and width a menu takes; the new pixel icons.
- [ ] Failing tests: every corner, gap and text size in `style.css` comes from the set; ink on each fill reads at 4.5 or more in all four schemes. Implement; pass. Commit.

### Task 2: Top bar, menus, room for the drawing (new topbar.ts, menus.ts; editor.ts, render/view.ts, style.css; tests/render/view.test.ts, tests/ui/menus.test.ts)
**Produces:** `buildTopBar(host): {root, left, right, undo, redo, setName(name)}`; `drawingMenu`, `addMenu`, `viewMenu`, `speedMenu`, `onionMenu`, `moreMenu`, each `(host) => {root, refresh()}` and redrawn in place; `perSecond(hold)`; `fitClear(w, h, area, blocks, margin): View`.
- [ ] Failing tests: the page fills the area between the panels, moves under the top bar only when it would touch it, and stays centered; 1, 2, 3, 4 read 24, 12, 8, 6 times a second. Implement; remove the hidden top bar; pass. Commit.

### Task 3: Brush panel (tools.ts, studio.ts, modify-panel.ts, pressure-ui.ts, new lines-panel.ts, editor.ts, style.css; tests/ui/tools.test.ts, tests/ui/studio.test.ts)
**Produces:** `readStudio(raw): Saved`, `movingLines(host: LinesHost): HTMLElement`, `pressureWords(brush, settings)`, `RAIL_SLOTS` with `'select'`.
- [ ] Failing tests: old standard widths become 288 and chosen ones stay; "Size 60%", "Size 60%, opacity 40%", "Off"; Simple's tools have Select. Implement; pass. Commit.

### Task 4: Color and layers (studio.ts, color-wheel.ts, palette-panel.ts, layers-panel.ts, effects.ts, style.css)
**Produces:** `colorWheel(initial, onPick, beside?)`, `buildLayersPanel(ctx): {box, refresh}` with its heading, "+ Layer" and ⋯ inside, layers dragged by their picture (a drag starts after 6 px).
- [ ] Implement; check adding, renaming, reordering, merging, deleting, effects and every kind of layer on the running app. Commit.

### Task 5: Timeline row, names with eyes, fold tabs (timeline.ts, new fold-tab.ts, studio.ts, editor.ts, style.css; tests/ui/timeline.test.ts)
**Produces:** `foldTab({edge, label, folded, toggle, drag})`, `TimelineHost` with `step(by)`, `speedMenu`, `onion`, `toggleOnion`, `onionMenu`, `showLayer(id)`, `more`; `HEAD` 16.
- [ ] Failing tests: row heights with the new ruler. Implement; check scrubbing, holds, the loop band, marking, pinch, height and lock. Commit.

### Task 6: Simple, Sidebar, windows and the list of drawings (compact.ts, editor.ts, export-dialog.ts, import-video.ts, import-image.ts, stickers.ts, projects.ts, style.css)
- [ ] Same corners, gaps, controls, top bar and menus. Check each window at 1280 x 800, 800 x 1280 and 360 x 740. Commit.

### Task 7: Whole-branch check
- [ ] `npm test`, `npm run build`, the size count on the real screen against the picture, every row of "Nothing gets lost", four color schemes, left-handed, 70 / 100 / 150%, upright, phone, hidden top bar from before, an old drawing exported before and after. Update `docs/tablet-checklist.md`. One fix pass. Show Jed.
