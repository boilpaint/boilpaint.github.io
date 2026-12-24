# Picture window: modifiers, layer effects and materials

Asked for by Jed on 2026-12-24 ("make these a feature"). Built on Jed's standing go-ahead from December ("approve everything from now on"); Jed has not read this page, so calls marked *(call)* are the builder's.

**Why:** Jed's animations should look like the mixed media reels they like: footage printed, cut, painted on and covered in real materials, changing on every frame. Until now nothing in Boilpaint could touch the picture *under* a stroke, and a drawing could hold only one video.

**What Jed asked for, in order:** two videos; a category of brushes that modify; a scissors lasso that reveals what is underneath; a lasso that turns whatever is underneath into halftone, paper and so on ("think of more"); layer modifiers with settings that change per frame; Print & scan filling in its edges; built-in material brushes (paint splatter, sequins...) that look a lot like mixed media, instead of importing brushes.

## Approaches considered

How a modifier reaches the picture under it:
- *Picked:* a modifier is an ordinary stroke with a `look`. The graphics chip copies the picture made so far, changes it with that look, and lays it back through the stroke's shape. Keyframes, holds, undo, Select, the eraser, boil on the edges and Moving lines all keep working, and footage under it keeps playing.
- Baking the change into the footage's pictures: fast to show, but it can't be undone or moved, and every video frame would have to be stored again.
- Mask layers, as in Photoshop: exact, but it doubles the layers and turns one pen stroke into four steps. Ruled out: Jed wants to draw, not manage layers.

How the small pictures (gallery, timeline, brush samples) show looks: the same shaders on one small shared graphics canvas, so there is one version of every look. A second copy of each look in plain code would drift from the first. If that canvas can't be made, the small pictures go without looks.

## 1. Two videos
- A drawing holds up to two videos. Importing when there is one asks where the new one goes: **Under** it *(the default, call: that is the one a window shows)*, **On top**, or **Instead of** it. With two, it asks which one to replace.
- The videos share the animation's frame rate, so the second import keeps the current rate. A clip shorter than the drawing **loops** or holds its last picture (choice, starts on loops). A longer one starts trimmed to the drawing's length.
- A video layer can be duplicated while there is room: the same clip twice, one of them in halftone, is the quickest picture window.

## 2. Looks
What a modifier does. Each has a size, an amount and, where it makes sense, styles, inks and a paper: Halftone (dots, color print, lines), Black & white (photo, old film, tinted), On paper (printed, folded, worn), Two inks, Photocopy, Paper layers, Negative (also blueprint and X-ray), Tracing paper, Mosaic (tiles, sequins, beads, cross-stitch, knit, toy bricks), Misprint, Color gel, Engraving, Pencil sketch, Thick paint, Crayon, Paper strips, Scanner drag, Zoom in (flat or a lens), Crumpled, Glitter, Foil. Ink looks can be **see-through**: only the ink prints.

Every look says when its pattern is laid again: **Still**, with the **Boil**, or on **Each frame**.

## 3. Modify brushes and lassos
- A brush group **Modify**: paint, and what is under the stroke changes while you draw. Two more brushes only make sense here: **Window** (rubs through to what is under the picture) and **Cut-out** (lifts the picture as a piece).
- The lasso gets tabs: **Paper** (today's looks), **Modify** (every look, plus Scissors and Cut-out) and **Materials** (a loop filled with sequins and so on). Shapes can use them too: a rectangle or ellipse is a filled piece.
- **Edges:** clean, soft, white rim (a cut photo) or torn. Brush and lasso remember their own.
- **Scissors** cut through everything down to and including the nearest picture or video below, and show what was under it: the second video, or the page. With no picture below, they cut through this layer. The sheet throws a small shadow into the hole.
- **Cut-out** goes straight to Select, so the piece can be moved, turned and resized. It keeps playing. The picture it came from stays whole.
- Used on a picture or video layer, these tools draw on the drawing layer above it (made if there is none), instead of refusing.

## 4. Layer effects
- Any drawing, picture, video or sticker layer takes up to six looks (Layers panel, **Effects**), each with an opacity. Six ready-made mixes start you off: Print shop, Art class, Zine, Old comic, Sketchbook, Cut & paste.
- **Over the frames:** same, random, grow, shrink, pulse, or **by hand**: with by hand, moving a slider sets it from this frame until the next one you set. Settings jump, they never slide between frames (no tweening).
- With several effects, each frame shows **all of them**, **one, in turn** or **one, shuffled**. "As it is" can be one of the turns.
- By-hand settings move with their frames when frames are added, removed, moved or retimed.

## 5. Print & scan
"Sheet edge" becomes **Filled in** (the picture carries on past the edge, mirrored, so no scanner bed shows), **Plain** or **Shadow**. New ones start filled in *(call)*; old drawings stay as they were.

## 6. Materials
A brush group **Materials**, drawn with light from the top left, highlights and shadows: paint splatter, thick acrylic, finger paint, puffy paint, glitter glue, sequins, rhinestones, sprinkles, confetti, foil stickers, gold leaf, candy, googly eyes, buttons, pearls, pompoms, yarn, washi tape, flowers. Loose pieces have **How many**, and **Colors**: their real ones, mine, my two, bright or pastel. Many come in styles (bears, mints or lollipops; daisies or blossoms).

**Reshuffle**, a new boil for every brush: the piece is laid again on each step, as in the real thing. A low strength nudges the pieces, a high one scatters them anew. Loose materials start with it.

## Rules that matter
- Old drawings look and export exactly as before. Preview, MP4, GIF and PNG show the same picture for the same frame, and loops stay seamless (everything is seeded).
- Nothing with a look is baked, and drawings without looks take no extra work.
- A file with looks or settings this version doesn't know opens; unknown ones draw nothing.
- No cut-off words. More show, less tell: every look and material is picked from a sample of itself.

## Added while testing
- MP4s of drawings with looks get twice the bitrate (about 12 Mbps at 1080 x 1920, at most 18): dots and copier grain turned to mush at the usual one. Instagram's own setting is unchanged.
- Drawings restored from a backup show their video in the gallery right away. Before, the picture was blank until the drawing was opened.
- Small torn pieces could pick up scraps of bigger ones drawn before them; they no longer do. This is the one place where an old drawing can look a little different.
- Not known yet: how smoothly several effects play on the Galaxy Tab. On the PC's built-in graphics a new video picture takes 8 to 38 ms with one effect at 1080 x 1920.

**Non-goals:** importing own brushes (Jed: built-in ones instead), more than two videos, finding the person in the footage by itself, tweening, a hole left behind by a Cut-out.
