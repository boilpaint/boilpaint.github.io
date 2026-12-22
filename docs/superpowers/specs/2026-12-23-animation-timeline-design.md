# Animation timeline and layout cleanup

Approved by Jed on 2026-12-23 ("Start a new drawing").

**Why:** animating should feel like Clip Studio Paint: a drawing holds until the next one, each layer has its own timing, and the screen never cuts words or buttons off.

**Approaches considered**
- *Picked:* keep one item list per frame, with held frames sharing the list of the drawing they hold, plus a `held` flag per frame. Rendering, export and pictures keep working unchanged, and old drawings keep their meaning (no flags = every frame its own drawing).
- A cel list with start and length per drawing: cleaner on paper, but every reader (export, stickers, peel, backup) would change.
- Working out holds from empty frames: would change how existing animations play. Ruled out.

## Animation
1. **Holds.** A drawing lasts until the next one on its layer. "End here" puts a blank there. Old animations play exactly as before; "Hold over blanks" converts a layer.
2. **Drawing on a held frame** starts a new drawing there (it lasts to the end of the hold), with the old one as onion skin. One undo step; an abandoned stroke leaves no trace. A switch picks "edit the held one" instead. The eraser, bucket and Select always work on the drawing you see.
3. **A row per layer** in the animation view, top layer first. Tap goes to that layer and frame; tapping the selected drawing opens its menu (End here, Copy, Paste, Repeat to the end, Delete). Dragging the selected drawing's right edge changes how long it lasts; dragging its middle slides it. Neighbours give way but never vanish, except blanks. Dragging the last edge past the end adds frames.
4. **Timing:** on 1s, 2s, 3s for this layer or every layer. **Loop part:** a range on the ruler that playback repeats; exports are always whole.
5. **Onion skin:** 0 to 3 drawings before and after, with strength. Counts drawings, not frames; skips blanks.

## Layout
No cut-off words in our own labels, nothing pokes out of its panel, menus don't cover the timeline, sidebars end above the timeline at any button size, and in a narrow window Studio's sidebars slide over the canvas.

**Non-goals:** keyframes, camera moves, audio, tweening, folders.
