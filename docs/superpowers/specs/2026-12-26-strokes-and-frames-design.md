# Strokes and frames: what was asked, what was chosen

Asked for on 2026-12-26, all steps approved ahead of time. Branch `strokes-and-frames`, on top of 1.0.11.

| Asked | Now |
| --- | --- |
| Set where a whole writing that draws itself starts and ends | Moving lines have one more speed, Start to end: all the lines of a writing together take the time between a start and an end, set on a bar, on the timeline or with "Start here" and "End here". Every new line lays the others again, so the speed follows. "New writing" begins the next one. |
| Boils that are the same are useless | Seven ways to move that differ: boil, shake, wave, slices, drip, reshuffle, still. Each has a strength and, where it means something, a fine to wide setting. |
| Sparkle adjustable, and without the boil | What goes on top is separate from how a line moves: sparkle, glow, echo, chalk, shimmer, any of them on any movement, also on Still. Sparkle has amount, size, shape, color and place. |
| Paint and other physical effects without the weird shine and shadow | Matte: light and shade are soft and in the paint's own color. No white glare, no black edges. Gouache is one painted stroke with dry streaks. |
| Crayon and some brushes show as circles | These brushes are painted as one line first, and their grain is made from that shape. The same code draws the live stroke, so nothing jumps when the pen lifts. |
| A clearer setting when importing video | Two live previews of the clip to pick from: smooth, or in steps with the drawings. |
| A copy that follows its source | Linked copy: what changes on the source changes on its copies in the same undo step. What is drawn on a copy is its own. |
| A large button for the next and previous frame | Two big, faint buttons beside the drawing, by the hand that doesn't draw. They fade while the pen is down and can be turned off under View. |
| Other quality of life | Letters pop up one after the other, a new one every so many frames. Holding the pen on bare paper no longer picks the paper's color. The onion skin leaves out ink that is on the drawing on show too. Effect brushes show at once. |

## Decisions

- **Linked copies hold all of their own ink** (`links` only says which keyframe follows which). Painting, export and older
  versions of the app treat a copy like any other drawing. Followed ink goes under what the copy has of its own.
- **Older drawings look as they did.** Wiggle and scratch are a wide and a fine boil; the old looks are a boil with
  something on top. Two things look different on purpose: paint (matte), and chalk (grain instead of small squares).
- **The app never waits for a boil.** Until its program is ready, a line moves without what goes on top.
- **A stuck app is not a held pen.** Holds are timed by the screens the app has drawn, at most 50 ms each. Before, a stall
  at the start of a line picked the paper's color, and the line went on in white.
- **Merged strokes** of one-line brushes are joined as shapes before their look is made, so nothing shows at a crossing.

## Graphics programs

Windows compilers write a loop with a known number of turns out in full. All loops now have a count the compiler can't know
(`TIMES`). Value noise works its four corners out together. Each style of a look has its own program.

| Ready after, nothing remembered (desktop PC) | Before | Now |
| --- | --- | --- |
| Boil with sparkle | 3.4 s | 0.6 s |
| Everything on top | 6.0 s | 1.3 s |
| Black & white, Mosaic | 8.2 s, 7.8 s | 0.2 s, 0.4 s |
| Slowest look (Painted) | over 4 s | 2.6 s |

Pictures compared before and after: at most 18 values in a 540 x 960 picture differ, by 1 of 255.

## Not done

- Boil, sparkle and looks were timed on a desktop PC, not on a tablet.
- "Merge down" still does nothing on animated layers.
