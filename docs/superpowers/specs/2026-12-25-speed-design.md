# Speed: what lags, why, and what is changed

Asked for on 2026-12-25: "find every possible way to optimize the app or to make it faster. If needed, make an APK with
an entire new engine." Every step was approved ahead of time. Branch `speed`, on top of `tidy-studio`.

## Measured (desktop PC, 1080 x 1920 drawings; a tablet is about 2 to 4 times slower)

| What | Before | Where the time goes |
| --- | --- | --- |
| Lifting the pen, 24-frame animation, 60 lines a frame | 208 ms stuck | 150 ms: every line of the layer painted again for its 30 px picture in the layer list |
| Lifting the pen, 600-line still | 960 ms stuck | the same |
| Undo | 320 to 430 ms | the whole run of lines is painted again, and the small picture |
| Next frame | 490 ms app, 1030 ms graphics | lines painted again with Canvas 2D: a path with two circles for every pen point |
| Playing 24 frames | graphics thread 100 % busy, every loop | 24 frames x 2 layers x 8 MB do not fit the cache, so all of it is painted again each loop |
| Opening a big drawing | 3 to 13 s | small pictures (a third), graphics programs built one after another (up to 6 s the first time), line painting |
| First line with charcoal, watercolor, torn, washi | about 1 s stuck | their textures are made then |
| Lifting the pen on a layer with 20 acrylic lines | 510 ms stuck | small picture again |

A prototype that paints pen lines on the graphics chip (each piece of line is one small rectangle whose shader works out
the round shape) took 2.9 ms for 60 lines instead of 52 ms.

## Approaches

1. **New lines engine inside the app (chosen).** The strokes that are simple shapes (pen, marker, pencil, eraser, crayon,
   spray, pixel, fills) are painted by WebGL straight into the textures the boil effect already reads. Same file format,
   same boil shaders, works on the website and in the APK, old drawings open as they are.
2. Tune the Canvas 2D painting (one path per line, smaller scratch canvases). At best 1.5 times faster; kept only for the
   brushes that stay on Canvas 2D.
3. A native Android engine. Would need every one of the 40 brushes, all looks and both exporters written again, and the
   website would still be slow. Only if 1 is not enough.

## What is changed

1. **Small pictures** (layer list, timeline, gallery). A small picture is kept per stroke for costly brushes, plain lines
   are painted as one thin path, and a layer that only gained strokes gets only those added.
2. **Lines engine.** `lines.ts` turns a stroke into round-ended pieces (pure, tested); `painter.ts` draws them. Lines that
   are see-through, or change opacity with pressure, are first drawn on a one-channel sheet so that overlaps do not
   darken, many lines to a sheet. Brushes the engine does not know are painted with Canvas 2D on a shared sheet and laid
   in; the costly ones keep their finished piece, so undo does not make them again. Runs no longer keep a canvas of their
   own (half the memory).
3. **Only where there is ink.** A run remembers which 32 px squares its strokes touch. The boil effect runs on those only.
4. **Opening.** Graphics programs are started together and in the background; the compositor stays alive between drawings;
   small pictures wait until the drawing shows.
5. **Brush textures** are made ahead of time, in idle moments after a brush is picked.
6. **Android.** No extra full-screen layer around the page. (Asking for the screen's fastest refresh rate was left out:
   Android raises the rate by itself when the screen is touched, and a change to it could not be measured here.)
7. **Beside the app.** A worker paints with the same code: slow pieces (torn paper, craft brushes) while the pen draws and
   after it lifts. Until a piece is there, what the pen left stays on the screen.
8. **Selections** move as one picture. **The bucket** reads the layer back from the graphics chip.
9. **Painted pieces live on a few big sheets**: making a texture for each took longer than painting it.
10. **Mending.** Undo, erasing and changing a line paint only the box they touch.

## Rules

- Files, exports, saved brushes and settings stay as they are. Boil shaders are not touched.
- A line may differ from before only in the smoothing of its edge pixels. Checked by comparing pictures, with numbers.
- An edit that redraws a part must give the same picture as drawing everything afresh (`/src/dev/scene.html`, 0 pixels off).
- One change at a time, measured before and after.

## Results (the same desktop PC, version 1.0.10 against this branch, one after the other)

The longest time the app was stuck, in ms:

| What | 1.0.10 | Now |
| --- | --- | --- |
| Undo, 900 lines on one layer | 1413 | 165 |
| Bucket, one tap in an animation | 1200 | 69 |
| Torn pieces in a selection: pick up, drag, put down | 411, 322, 778 | 80, 8, 26 |
| Lifting the pen: leaf, two-tone torn, acrylic (20 lines there) | 544, 395, 169 | 29, 39, 29 |
| Painting with acrylic | 213 | 5 |
| Next frame (24 frames, 2 layers) | 175 | 19 |
| Playing that animation | 107 | 23 |

Until a drawing shows, in seconds: 600 lines 7.1, now 2.7 to 3.1; full of craft brushes 4.5, now 3.9; the very first start
5.0 to 5.5, now 0.3 to 0.4. Playing keeps the graphics thread busy for 1.3 to 1.9 of 3 seconds instead of all of them.

What still takes long: a drawing full of craft pieces is painted in one go when it opens. It could show its small picture
first and fill in bit by bit. A native engine is not needed for any of the above.

Looks, against 1.0.10: lines differ only in the smoothing of their edges. In exported pictures of 600 mixed lines and of a
drawing full of craft pieces, 0.1 to 0.15 % of the pixels are more than 16 steps of 255 off, none more than 56, all of them
along the edges of lines; enlarged five times the two look the same. Textured and craft brushes are the same, torn edges
differ in their shade by at most 8 steps. A drawing without lines exports to the same PNG byte for byte. Within this branch,
painting only the changed part gives the same picture as painting all of it. Nothing was measured on a tablet.
