# Tidy Studio: one set of sizes, eight buttons on top

Asked for by Jed on 2026-12-25: a critique of the layout ("i meant layout as in spacing, rounded edges, organization of the different settings, top bar, etc.", with the timeline staying horizontal). Jed saw three pictures (today, tidied, the new menus) and answered "i want the tidied one". The pictures are the design; this page writes them down. Calls marked *(call)* are the builder's.

**Why:** Studio is where Jed animates, on a 10.9" tablet (1280 x 800). The controls grew one feature at a time, so the screen holds 13 corner sizes, 60 outlined boxes (44 of them inside another outlined box), 7 gap sizes and 8 text sizes. Settings for one thing sit in several places, 13 unlabelled buttons run along the top, and the drawing gets 12% of the screen.

**Goals:** nothing sits over the drawing. One set of sizes everywhere. Every setting has one home, with its name on it. The drawing is about a third bigger.
**Not goals:** new tools, colors or fonts; a different way of animating.
**It would be a failure if** a setting could no longer be found, a word were cut off, or saved brushes, panel widths or drawings were lost.

## Approaches considered
- *Picked:* restyle the app's own panels with one shared set of sizes, and move settings to where they belong. Every tool keeps the code that works today.
- Rebuild the screen from nothing: cleaner code, but every small thing learned on the tablet (palm guard, folding, narrow screens, left-handed) would have to be found again.
- Only even out corners and gaps: quick, but the top bar and the settings stay as crowded as they are.
- An upright timeline: Jed said no.

## 1. Shared sizes
- **Corners:** 16 for panels, 10 for buttons and controls, 4 for tiny things (pictures, swatches). Round things stay round.
- **Gaps:** 4 inside a group, 8 between things, 12 between groups. Panels sit 8 from the screen's edge and from each other.
- **Text:** 15 for the drawing's name and the frame count, 13 for everything, 11 for names under pictures and in tight grids. Headings are 13 bold.
- **Outlines:** only panels have one (2 px). A control is a soft fill. What is picked is a darker fill, and the row or tool you are on sits between the two. The accent is kept for on, play and the main button of a window.
- **Controls:** buttons 36 high, 30 in dense places, 32 in the top bar. A slider is one 30 high bar with its name and number inside. An on/off setting is a switch. One of a few is a row of joined buttons. A small triangle means there is more behind it.
- Fills are mixed from the color scheme, so Plum, Apricot, Sky and Rose all follow.

## 2. Top bar
Two panels, as wide as the side panels under them, and nothing in between.
- Left: back, the drawing's name with a triangle, undo, redo.
- Right: **Add**, **View**, **Export**, hide everything.

**The drawing's menu** holds what belongs to the whole drawing: Paper (with Strength and "Paper moves with the boil" once one is picked), Print and scan (Strength, Edge: Filled in, Blank or Shadow, Dust and a hair, Tape on the corners), Boil for the whole drawing (how often lines change, versions of a line) and Sound.
**Add:** Picture or video, Sound, Sticker. **View:** Layout, Colors, Button size, Drawing hand.
A menu drops down exactly over the panel under its button, 288 wide *(call: Add too, so all three behave alike)*. "Lines change" is worded in times a second (24, 12, 8, 6), because that is what the setting really counts *(call)*.
The setting that hid the top bar goes away: there is nothing over the drawing any more, and Hide everything is still there. A top bar hidden before the update comes back.

## 3. Brushes (left panel)
- Tools in one 40 wide column without a box around them. Brushes as three columns of samples.
- Then one list, no boxes: the brush's name with Size, Opacity and its own settings; Boil with all kinds in a four-column grid and its Strength; Moving lines; Pressure, folded to one line that says what it does ("Size 60%").
- Moving lines lives with the brush now: Off, Draws itself, Travels. Motion and Speed appear once it is on.
- With the Pen, everything shows without scrolling.

## 4. Color and layers (right panel)
- **Wheel | Swatches** instead of both under each other. Beside the wheel: the two colors, swap, the color's code and the 8 latest colors.
- **Layers** are always in view: eye, picture, name, opacity. "+ Layer" sits by the heading, and Duplicate, Merge down and Delete are in the ⋯ next to it.
- Under the list, for the layer you are on: Opacity, Effect, Boil, Frames, and whatever else that kind of layer has (a picture's boil, a sticker's start and path).

## 5. Timeline
- One row of buttons with words: back a frame, play, on a frame, the count, speed; New, Copy, Empty; On 1s, 2s, 3s; Onion skin, Loop a part; and on the right Zoom, Marks and ⋯.
- The frames use the whole width. Each layer's name has its eye beside it.
- The speed's menu also says what happens at the last frame. Onion skin turns on and off with a tap; a second small triangle opens its settings *(call)*. The ⋯ keeps the rest: what drawing between keyframes does, a keyframe every so many frames on every layer, what Copy copies, and keeping the timeline's height.
- The frame counter under the drawing goes away while the timeline is open.
- When it gets narrow, the words go and the icons stay.

## 6. Folding and resizing
Each panel has one small tab on its inner edge. Tap to fold, tap to bring back, drag to resize. It replaces the arrows in the titles, the bar on the timeline and its ▾ button.

## 7. Simple and Sidebar
They get the same corners, gaps, controls, top bar and menus, and keep their own arrangement. Simple's top bar also has Layers, and its tools now include Select. Sidebar keeps its undo, redo and layers row, so its top bar leaves undo and redo out *(call)*. Windows (export, imports, stickers, new drawing) and the list of drawings take the shared sizes.

## 8. Nothing gets lost
Where things that the pictures don't show are found:

| Today | Tidied |
|---|---|
| Fold a section by its title | Same, on every heading in Studio |
| Clock, paper and moving lines buttons | The drawing's menu; moving lines with the brush |
| Select button | The tools column (Simple gets it too) |
| Layers button | The right panel; a button in Simple and Sidebar |
| Saved brushes: use, rename, remove, "Save as new brush" | Under the tools and under the brush's settings, as now |
| Brush groups' tabs, lasso tabs, shapes | On top of the samples, as joined buttons |
| Type a brush size | Tap the number in the Size bar |
| Pressure curve, Soft / Even / Firm | Inside Pressure |
| Modifier, material and torn paper settings | With the brush, as bars, switches and joined buttons |
| "Back to the color before" | The small chip beside the color's code |
| Simple's 8 saved colors, color sets | Unchanged; Studio's sets are under Swatches |
| Reorder layers by the handle | Drag the layer by its picture |
| Rename a layer | Tap the name of the layer you are on |
| Why merge or duplicate is off, "Delete layer? Yes / No" | Inside ⋯ |
| Effects: up to six, mixes, over the frames | Opens under Effect |
| Marking mode, loop band, sound row, frame and keyframe menus, pinch zoom, keys | Unchanged |
| Height lock, double-tap for the usual height | In ⋯, and double-tap the tab |
| Small frame bar when the timeline is folded | Unchanged, with the ‹ 1 / 32 › counter |
| "Peel tape" and "Lines draw themselves" pills | Beside the top bar's panels, off the drawing |

## Rules that matter
- No tool, setting or gesture is lost. The table above is checked one by one on the finished screen.
- No cut-off words, at any button size, in any layout. Only names people type may be shortened, with "…".
- Drawings, exports and saved brushes don't change. Panel widths Jed chose are kept; untouched ones become 288.
- Everything can be tapped with a pen or finger: nothing smaller than 28 except the folding tabs, whose touch area is bigger than they look *(call)*.
- Words stay readable on their fills in all four color schemes (contrast 4.5 or more).
- Left-handed, button sizes 70 to 150%, upright tablets, short screens and phones keep working.
- Everything stays on the branch `tidy-studio` until Jed says publish.
