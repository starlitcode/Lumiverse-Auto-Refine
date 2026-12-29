---
paths:
  - "src/**"
  - "docs/prompt.md"
  - "docs/rules.md"
  - "test/prompt-own-rules.test.ts"
  - "test/presets.test.ts"
---

# Built-in prompts and the Prompt tab

## The built-in text

- The built-in prompts are written around a scorecard, at the owner's request.
  The model is the judge on a reply and the line judge on the user's own
  writing, and the block names and tags follow that. They are written in a
  human voice: contractions, some swearing, and varied sentence shapes, with
  none of the patterns they tell the model to cut, such as "not X, not Y", a
  list of three, or a list where every item starts with "a". Auto Foley's
  Director prompt has a voice of its own, so neither borrows the other's lines
  or openers. This is the one place a metaphor or a contraction is used. Docs,
  comments and panel text stay plain. The paragraph about minors stays word
  for word unless the owner asks for a change. It says what is allowed (sex
  scenes are between adults, 18 and older) and avoids alarm words, which can
  make a model refuse the whole job.
- Every built-in text sent to a model, prompts, notes and checks alike, uses
  none of the words or phrases it tells the model to cut, such as "just",
  "actually" or a stock phrase. A model copies the words it is given. A
  sentence that asks the model for nothing is cut. The built-in prompts work
  for a model that thinks and one that does not, and for a small local model
  as well as a large one: a model that does not reason is given rules to
  follow while it writes, never a step to check its answer.
  `test/prompt-own-rules.test.ts` checks the built-in prompts, and
  `docs/rules.md` gives readers the same advice.
- The built-in prompts use no `{{user}}`, `{{char}}` or
  `{{charGroupFocused}}`, so they suit group chats and do not assume who plays
  which character.
- The built-in prompts are in English and tell the model to keep the language
  the passage is written in. A new built-in prompt says the same.
- The built-in prompts carry a mark worked out from their text. Changing their
  text tells every user the built-in prompts have changed, so do it on
  purpose.

## The Prompt tab and presets

- The name box and the model setup box of the Presets card are filled in one
  place, `followPick`, whenever the preset picked changes, however it came to
  be picked. Nothing else fills or empties them.
- A block's boxes and buttons save through `change` in `buildBlockRow`, which
  writes to the prompt the block is in and finds it by its id. Never write to
  `cfg.blocks` there: the block can be in `userBlocks`. The check "adding a
  block to a prompt" guards this.
- Leaving a block's box never rebuilds the Prompt tab, which holds the whole
  prompt and froze a phone for half a second. `leftBox` brings up to date in
  place what the edit changes: `refreshBlocks`, the labels with the block's
  name, how tall the box is, and `reveal`, which also puts a note's words in
  as they are now. A part of the tab that depends on the prompt's text goes
  through one of these. The check "leaving a block's box does not rebuild the
  tab" compares the tab after each edit with one drawn from nothing.
- Leaving any other box never rebuilds the panel at once. A box is left as the
  finger lands on a button, and a rebuild then takes the button away and the
  press is lost. Rebuild through `afterPress` while `pressing` is on. Left
  with no press, as with the Tab key, rebuild on the next turn. The control
  the key goes to needs a `data-arf-field`, since the rebuild puts the focus
  back by it. A check for this uses real taps and clicks, since
  `element.click()` moves no focus.
- Deleting a preset loads a built-in prompt in its place (`leavePreset`), so
  the picker always names the prompt on screen. Auto Foley does the same with
  the Director's prompt. Blocks start open, and stay folded only once the
  reader folds them.
- A question in Lumiverse's own window takes the focus from the panel, so
  `askFirst` remembers the button it came from (`askedFrom`), and the redraw
  after a yes holds the screen at that button.
