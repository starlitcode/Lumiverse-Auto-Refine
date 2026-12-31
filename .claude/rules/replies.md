---
paths:
  - "src/**"
  - "test/**"
---

# Reading a reply: thinking, trackers and refusals

## Thinking formats

- All three extensions recognize the same thinking formats. A new one goes
  into all three, with a test for it closed and a test for it opened with no
  closer, and a row in the docs tables of Auto Retry (`docs/detection.md`) and
  Auto Refine (`docs/prompt.md`). Auto Foley takes thinking out of a message
  before it is read, with the same formats.
- A Prefix and Suffix saved on a connection in Lumiverse's Reasoning settings
  are read with `spindle.connections.list`, from
  `reasoning_bindings.settings`. The global Reasoning settings cannot be read
  by an extension.

## Trackers and tags

- Trackers with no dash or colon in the tag name are found by the code between
  the marks `tracker blocks` and `end of tracker blocks`: tags in double square
  brackets (`bracketTags`), JSON with no tag around it (`jsonSpans`) and a
  preset's own plain tags (`dataBlocks`). It is the same text in all three
  extensions, and a test checks it by its mark, so a change goes into all
  three with the new mark in each test. It never takes the whole reply, and a
  quotation in a tag is story.
  `replaceOthers` and `replaceData` use it. JSON and plain tags follow **Hide
  markup from the model**, and the word swaps skip them either way. Blocks in
  brackets are always hidden.
- A tag name with a colon is not always a tracker. A preset can set the color
  and tone of a line with one, `<copper:low>"..."</copper:low>`, closed by the
  whole name or by the color alone. `othersIn` tells the two apart, and its
  comment says how. It is the same code in Auto Refine and Auto Foley, so a
  fix goes into both.
- A block in one of the reader's **Extra thinking tag names** is kept out of
  the rewrite and the word swaps as one piece wherever it is in the reply,
  such as a tracker a preset has written at the end (`extraBlocks`). The story
  above it is still refined: a block counts as working in front of the reply
  only when words follow it (`wordsIn`). Comments, tags, blocks with a hyphen
  or a colon and blocks in these names are not words, so a second tracker
  after the first is not a reply. Auto Retry uses the same rule. A closer in
  one of these names with no opener and no words after it, at the end of the
  reply, is a tracker whose opener the model left out: only the closer goes,
  and the story stays. A thinking closer with words after it still ends the
  thinking. Fresh names still changes a name inside such a block, so it
  matches the story. At the end of a reply, `extraBlocks` also hides a listed
  tracker the reply stopped inside, and working written after the story. A
  comment left open there is hidden too (`OPEN_COMMENT`). Blocks like these,
  and blocks with a hyphen or a colon in their names, are hidden with **Hide
  markup from the model** off too. On lines of their own at the start or the
  end of a reply they are not sent at all, not even as stand-ins, and go back
  as they were (`shieldReply`), since a model leaves the stand-ins of a long
  tracker out.
- A tracker can hold a block named like thinking, such as `<thoughts>`.
  `hideInnerThoughts` hides those tags before the reply is split, or the story
  above the tracker is taken for a plan and never refined. A block that only
  opens or only closes in the tracker is left as it is.
- A tag the reply stopped inside, such as `<beacon kind="lo`, is hidden
  (`HALF_TAG`). It is the same rule as Auto Foley's `withoutHalfTag`.
- A code block left open at the end of a reply is hidden to the end
  (`OPEN_FENCE`), as a finished one is. It is the same rule as Auto Foley's
  `closeOpenFence`.
- A blank Braille character, U+2800, between words is a space: some presets
  have the model write one for every space. German and Czech close a quotation
  with the mark that opens one in English, and `evenMarks` turns such a pair
  into the English one, in place, before quote marks are counted.

## Refusals

- The refusal lists the three extensions share also hold the common ways a
  model refuses in Spanish, Portuguese, French, German, Italian, Russian,
  Chinese, Japanese and Korean. They are meta wording a character does not
  say, such as "as an AI" or "this request". A new phrase in any language gets
  a refusal it catches and a story line close to it that it must not. The
  lists are the same in all three, which a test checks by their mark.
