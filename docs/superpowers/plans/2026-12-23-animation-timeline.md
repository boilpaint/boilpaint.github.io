# Animation Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Clip Studio-style holds, layer rows, timing tools and onion skin, plus a layout where nothing is cut off.
**Architecture:** `DrawingLayer.held?: boolean[]` marks frames that continue the previous one; held frames share its item array by reference. Pure operations live in `src/model/cels.ts`; the timeline is `src/ui/timeline.ts`.
**Tech Stack:** TypeScript, Vite, Vitest, WebGL2.
**Spec:** docs/superpowers/specs/2026-12-23-animation-timeline-design.md

## Global Constraints
- Projects without `held` play and edit exactly as before.
- Invariant (`tidy`): `held[i]` only if `frames[i] === frames[i-1]` or both are blank; `held[0]` is false.
- Every drag or menu action is one undo step. At most 240 frames.
- Touch, pen and mouse all work.

## Review Focus
- A stroke abandoned on a held frame leaves the hold untouched.
- A file with bad or short `held` data opens; held drawings survive save and open.
- Inserting, deleting or moving a frame inside a hold keeps every other frame's picture.
- Undo after drawing on a held frame brings the hold back in one step.
- Peel tape on a held frame changes the whole hold.

### Task 1: Layout cleanup (style.css, studio.ts, popover.ts, layers-panel.ts, editor.ts)
- [ ] Fix each problem in the spec; check with the clipping script at 1152x720 and 720x1152, 100% and 130%, all layouts.

### Task 2: Holds (types.ts, cels.ts, anim.ts, peel.ts, video.ts, file.ts, editor.ts; tests/model/cels.test.ts)
**Produces:** `isHeld(l,f)`, `runsOf(l): Run[]`, `runAt(l,f): Run` with `Run {start,end,blank}`, `tidy(l)`, `beginDrawing(p,id,f)`, `endHere(p,id,f)`, `deleteRun(p,id,f)`, `pasteRun(p,id,f,items)`, `holdBlanks(p,id)`.
- [ ] Failing tests, implement, pass, wire into strokes, commit.

### Task 3: Layer rows (timeline.ts, editor.ts, style.css)
**Produces:** `moveEdge(p,id,start,end)`, `slideRun(p,id,start,delta)`, `repeatToEnd(p,id,f)`.
- [ ] Failing tests, implement, pass, build rows, check in browser, commit.

### Task 4: Timing tools, loop range, onion skin
**Produces:** `setExposure(p,ids|null,k)`, `playRange(p): [number,number]`, `playFrameAt(p,v)`, `onionRuns(l,f,before,after)`.
- [ ] Failing tests, implement, pass, check in browser, commit.

### Task 5: Whole-branch review, one fix pass, full checks.
