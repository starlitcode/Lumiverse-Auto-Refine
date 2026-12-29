---
paths:
  - "src/frontend.ts"
  - "test/ui.mjs"
---

# Motion and speed

The skill's `patterns-and-pitfalls.md` and `panel-behavior.md` say why each of
these is needed.

## What moves, and how

Motion stays calm: nothing flashes, and nothing moves busily. The rules below
are the defaults. An effect the owner asks for overrides them.

- Fades and slides come first. Anything that appears or goes, such as a
  pop-up, a card, an editor, a notice or a description, fades in and out and
  slides a little. It never grows or zooms.
- Toggles, such as a switch or a tick box, may zoom, bounce or use whatever
  effect the owner asks for.
- Widgets, such as the floating button, are more complex, and these rules do
  not bind them. The owner decides how they move. Without a request, choose
  what suits the widget.
- A glow or a light-up is slow and runs once, so it reads as a glow and never
  as a blink. Nothing flashes more than once.
- Something that comes and goes with a switch opens and closes smoothly. Its
  space opens and closes over several frames, so the rows under it move with
  it, and it fades and slides 4 pixels. Nothing pops in or out between two
  frames.
- Reduce motion, from the panel or the device, turns all of it off. A part
  that would change size keeps its size, since a size change with no movement
  is a jump.
- Move opacity and position where possible, which is cheap to draw.
- The dim behind a pop-up or a big editor fades its color, never its opacity,
  and its blur is on a layer of its own (`::before`) that grows from nothing
  at the same pace. While a box's opacity moves, Chrome draws it as a layer of
  its own, and a blur in it comes on all at once at the end.

## Folds: `stepFold`

- A part that opens or closes with its height is moved by `stepFold`, one
  frame at a time, never by a CSS transition. Each step is capped at
  `FOLD_FRAME_MS`, so a busy page only pauses the move. The browser check "a
  fold keeps moving after a busy moment" guards this.
- `stepFold` moves only the part that can be seen (`seenRoom`), and sets the
  rest of the height at once, out of sight. The cap only applies when less
  than half the move is in sight. A row added or removed by a press, such as a
  new note or a Log line, passes `whole` and moves over its whole height.
  Parts moving at the same time are kept in `moving`, so each is measured with
  the room the others give up. A browser check opens a tall part and reads
  what is in sight every frame.
- A part that closes past the end of its scroll box moves the box's scroll
  from the same step as its height (`drive` in `stepFold`). The panel's root
  has `overflow-anchor: none`, or the browser moves the scroll by itself and
  the rows jump. The checks close a part near the end and open it again with
  the button focused, as a tap does.
- A part opens over 300 ms and closes over 220 ms, both with the ease-out
  curve `[0, 0, 0.58, 1]`. The last frame is drawn at the end itself and let
  go on the next.
- `stepFold` sets the fade and the 4 pixel slide from the same step as the
  height. Opacity and transform are never left to a transition of their own.
  The browser check "the words fade with the height, even on a busy page"
  reads the frames Chrome draws.

## Keys and tabs

- Buttons and the open tab are raised like keys, the same in all three
  extensions. A button has a 2 pixel edge along its bottom in its own text
  color at 30%. The open tab has a 1 pixel accent edge and a 3 pixel bottom
  edge in the accent's text color. Pressed, either goes down 2 pixels over 60
  ms, with its edge as it is: an edge that changed with the press went off and
  on in one frame on a phone, which read as a flicker. Let go, it comes back
  over 180 ms with a small spring. The press rules sit inside `@media
  (prefers-reduced-motion: no-preference)` and behind the Reduce motion
  attribute, so either setting keeps the edge and stops the movement. A menu
  entry, which is a row of a list, stays flat. A tapped tab springs back up as
  it opens, even where the panel is drawn again. The values live in one place
  in each extension: the `KEY_*` constants, with Auto Retry's `[data-ar-btn]`
  rule beside them. A button at the bottom edge of a box that clips needs 3
  pixels under it, or its edge is cut off while held. The check "no pressed
  button is cut off" guards this.
- The mark on the open tab, its fill and edge, flows to the tab picked
  (`flowMark`), as the owner asked, the same in all three extensions: the near
  side goes first and the far side follows, like water. It is one piece moved
  by the code, one frame at a time, on the row's `::after`, since glass uses
  its `::before`. While it moves, no tab draws a mark of its own. The panel is
  drawn again at every tab, and the new row carries the mark on. A fill with a
  fade of its own shows two tabs half marked, which reads as a flicker. The
  check "the open tab's mark flows to the tab picked" guards this.
- A press on a touch screen does not rely on `:active` alone, which Chrome can
  draw late or not at all. A touch marks the button or tab with a `-down`
  attribute of the extension's own as the finger lands. It keeps the mark for
  at least 90 ms and two frames, and drops it on pointercancel. A mouse press
  is left to `:active`.
  - The key is moved by the code one frame at a time, with a `--…-press` value
    from 0 to 1, each frame capped at `FOLD_FRAME_MS`. It is never a CSS
    transition. `KEY_PRESS_MS`, `KEY_SPRING_MS` and their curves hold the
    numbers.
  - A key drawn again while pressed, as the panel is just after an update,
    hands the press to the new key at the same spot with the same words.
  - The check "a press is drawn on a busy page" guards this, with slow frames
    and a key drawn again as well.

## Rebuilds and slow phones

- A press never reads the page and writes to it once for each row of a list.
  Each read after a write makes the browser lay the whole page out again, and
  26 blocks held a phone still for a second. Read everything first, then
  write. Rows that open or close together start through `together`, and **Fold
  all** moves only the blocks in sight (`foldEvery`). The check "no press lays
  the page out again and again" presses every control and counts.
- `paint()` rebuilds the whole tab, so it waits while a row under a switch
  opens or closes (`holdPaint`). A rebuild in the middle of the move replaces
  the row, and it jumps. Once the move ends, the rebuild waits two more frames
  (`paintOwedSoon`), so the closed rows are drawn before a slow phone spends a
  moment on the rebuild.
- What a press takes off the panel is hidden the moment its fold ends
  (`leaveThen`), since the fold hands back its own size and the rebuild comes
  two frames later. A part that takes its place, such as the first line of a
  cleared Log, opens through `opensIn`. The check "what a press takes off the
  panel does not come back for a frame" guards both.
- A tab pressed by mouse or finger builds the cards in sight and half a screen
  more (`pastSight`), then adds the rest one a frame once the tab's mark has
  arrived (`addLater`). Built whole, Guardrails kept a phone on the old tab
  for a quarter of a second after the finger had left it. Every other rebuild,
  such as a key press or a search, builds every card at once. The check "a
  tapped tab shows the cards in sight first" guards this. Its drawer scrolls
  by itself, as Lumiverse's does.
- Opening a tab works out the whole panel's styles once, and reads the color
  of no closed part. `sweepReadable` leaves a closed fold or a hidden row to
  `watchInk`, which measures it when it opens, before that frame is painted.
  What it writes is written after everything is read. Button edges are
  remembered (`edged`) and put on before the first read, since an edge written
  later makes the browser work out every button again. The mark that holds a
  fade still, `data-arf-settling`, goes only on the parts written to and on
  the tab strip, never on the whole panel, and its rule names only the parts
  that have a fade. A new part with a CSS transition goes in that rule. The
  check "opening a long tab does no work twice" guards all of this. Measure a
  slow tap with the CPU slowed 6 times before guessing at its cause, and
  measure the old build beside the new one, since the machine's own speed
  changes from run to run.
