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
6. **Android.** No extra full-screen layer around the page; asks for the screen's fastest refresh rate.

## Rules

- Files, exports, saved brushes and settings stay as they are. Boil shaders are not touched.
- A line may differ from before only in the smoothing of its edge pixels. Checked by comparing pictures, with numbers.
- An edit that redraws a part must give the same picture as drawing everything afresh (`/src/dev/scene.html`, 0 pixels off).
- One change at a time, measured before and after.
