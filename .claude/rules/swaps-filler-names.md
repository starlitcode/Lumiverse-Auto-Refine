---
paths:
  - "src/**"
  - "docs/swaps.md"
  - "docs/filler.md"
  - "docs/names.md"
---

# Word swaps, Cut filler and Fresh names

## Word swaps and Cut filler

- Word swaps call no model. They are matched in code, on the server.
- Word swaps, Cut filler and Fresh names run on each new reply only while
  `swapAuto`, **Swaps, filler and names on every new reply automatically**, is
  on. It is off by default. Off, they run with a refine, on its rewrite, while
  `swapRefine`, **Swaps, filler and names with each refine**, is on, as it is by
  default, or from **Swaps, filler and names on the latest reply**. The boxes,
  the buttons and the menu entries name only the ones that are on (`cutsName`),
  such as **Word swaps on the latest reply**, and the new name fades in
  (`cutsWords`).
- Each of the three also has a button of its own in its card on the Guardrails
  tab (`cutAlone`), for the latest reply and for your latest message. It sends
  `only`, and the backend then runs that one alone. The floating button's menu
  has the same entries, in a group under **Put the last refine back**, while
  more than one of the three is on.
- The labels on a refine's card (`wroteParts`) name each part that changed the
  text: **Prompt**, **Word swaps**, **Cut filler**, **Fresh names** and **Take
  it out**. They come from counts kept as each part works (`Counts`), never
  from reading the lines made for the Log. A new part that changes text gets a
  count and a label of its own. When **Put it back** takes back two runs at
  once, the card names the parts of both, and the Log names only the run that
  just happened.
- A cut that would leave a quotation with nothing in it takes the quotation
  marks and the tags that wrap only it (`widenEmptied`).
- With `joinTalk`, **Join dialogue left side by side**, on, a cut that takes
  everything between two quotations joins them into one (`widenJoined`, and
  `joinGone` for words). It is off by default, and one setting with a row under
  both Word swaps and Cut filler. It joins them only when they read as one
  speaker (`joinedTalk`). Two people's lines are never joined on purpose, so a
  doubt that can be seen in the text leaves them apart.
- Two paragraphs are joined only when both quotations have the same color tag.
  With no color, a new paragraph is taken as another speaker.
- Cut filler asks the Decision connection in `judgeConnection`, the same one
  two models use, with one `noul` question for each sentence in one call.
  **Which Decision connection** shows on the Model tab while two models are
  picked, and under Cut filler's switch while it is on. Both rows are the same
  setting.
- Cut filler's question is in the panel, **What it asks about each sentence**,
  with `{{sentence}}` where each sentence goes, and **Use the built-in text**
  to go back. Nothing else is sent with it but the reply.
- **From the words to the end** (`cut: 'rest'`, `sentenceRest`) is the one cut
  that works inside dialogue. It takes a whole piece or leaves the sentence: it
  never falls back to only the words, which would run two clauses together.
- A whole sentence is never taken out when it holds dialogue, code, a link or
  a tag. A tag that only wraps the sentence from outside, such as the `<font>`
  tags that color dialogue, is not in it (`tagEdges`). A reply is never
  emptied.
- Both find sentences with `sentenceAt`. A speech tag after a quote belongs to
  the quote's sentence, and a period after a title such as "Dr." does not end
  one. `docs/swaps.md` says how, under **How a sentence is found**.
- With `fillerEnds` on, Cut filler also asks about the end of each sentence
  that has one, found by `fillerEndOf`, the same end a word swap takes. An end
  at or over `fillerEndOver`, 60 by default, goes alone, even when the whole
  sentence is also over its line. `docs/filler.md` has the test behind 60,
  under **Why 60 for an end**.
- Cut filler's line, `fillerOver`, is 70 by default. It comes from a test of
  jev-latest on made-up replies, and `docs/filler.md` says what the test
  found, under **Why 70**. Measure again before moving it.
- **Most of a reply a cut may take out** counts only the sentence and
  end-of-sentence cuts, so word swaps that take out a few words work as they
  did before it.

## Fresh names

- Fresh names changes a stock name a model made up, from **Stock names**, to a
  real name from `NAME_POOL`. It runs with word swaps, on a new reply and on a
  refine's rewrite.
- A name already in the story is never changed: in an earlier message, a card,
  the persona, the chat's own notes or any lorebook entry, or the name a reply
  is posted under. `docs/names.md` lists them under **When a name is left
  alone**.
- It changes a name in the story parts that word swaps skip, `STORY_SHAPES`:
  code, tables, tracker lines and some brackets. So a letter or a profile in a
  code block matches the prose. Links, tags and another extension's blocks
  stay as they are. A name in capitals gets its new name in capitals.
- Each chat keeps what each stock name became, so it stays the same.
- **Ask before giving new names** (`namesAsk`) holds them for a yes.
