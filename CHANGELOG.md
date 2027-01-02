# Changelog

Every released version of Auto Refine, newest first.

Versions follow [Semantic Versioning](https://semver.org). A new major version means a reinstall rather than an update, a minor version adds something, and a patch version only fixes things.

---

## 1.94.0

_2027-01-02_

### Added

- **A second question before everything is deleted.** **Reset everything**, on the Setup tab, asks twice when every part is picked. It says that only a file you exported can bring your data back, since I cannot see it. **Keep my stuff** changes nothing. Resetting only some parts asks once, as before. See [Starting again](docs/prompt.md#starting-again).

### Changed

- **Two buttons that replaced your own work in one press now ask first.** **Back to the default** on the Prompt tab asks when the prompt has changes no preset holds, and **Back to the built-in** asks before it takes out your sound.
- **Questions come in a pop-up of Auto Refine's own**, in place of Lumiverse's. It follows your theme, and a fast double tap does not answer it. **Cancel**, Escape and a tap outside change nothing. Where the page itself scrolls, deleting asks there too, in place of a second press of the button. **Refine every reply here** asks in it too.
- **Refine every reply here saves each rewrite without asking**, even with **Ask before saving a refine** or another **Ask before** switch on. Before, it paid for every rewrite and only the last one could be accepted. The question before it starts says so, and how many can be put back.
- **What you change on another device shows up at once** in every tab that is awake, and the tab and folds open on this screen stay as they are. Before, a change on a computer could undo one just made on a phone.

### Fixed

- **Opening a chat or going home on another device could make the panel here say that no chat was open.** Now the panel goes by this page's own address.

- **A stand-in such as `[[AR7]]` could be saved into a reply.** This was when the model made one up, or wrote a real one twice. Now extra ones are taken out.
- **A reply with such a stand-in on its first or last line could not be refined.** Now it can.
- **The question before refining a whole chat said that every rewrite could be put back.** Only the last five in a chat can, and now it says that.
- **A refine that could not be saved also lost the earlier version you could put back.** Now that one stays.
- **Your newest refine could not be put back after a restart**, when **Keep them through an update** held a full list. Now the oldest one goes instead.
- **The last preset or model setup came back after you deleted it on another device.** Now it stays deleted.
- **Deleting a preset, setup or swap could say it was deleted and leave it there**, when your settings were read again while the question was open.
- **A whole-chat refine could start in the wrong chat**, when another chat was opened while it asked. Now it does not start.

---

## 1.93.0

_2027-01-01_

### Added

- **A notification when you run Word swaps or Fresh names yourself.** With **Lumiverse notification when a refine finishes** on, pressing **Word swaps on the latest reply** or **Fresh names on the latest reply** now says what changed, such as "Words swapped in a reply." The same goes for the floating button's menu. Ones that run by themselves on a new reply still send none, unless Cut filler cut something. See [When a refine finishes](docs/setup.md#when-a-refine-finishes).

### Fixed

- **Some short messages in the panel went before they could be read.** Each one stayed 4 seconds, whatever its length. Now a longer one stays longer, such as 5.5 seconds for 50 characters.
- **A button that asks for a second press stopped waiting before its message was gone.** This is how **Delete** asks when Lumiverse's own window cannot be used. Now the second press works for as long as the message is up.

---

## 1.92.0

_2026-12-31_

### Added

- **More trackers are kept out of the rewrite by themselves** with **Hide markup from the model** on, with no name to add. These are JSON over several lines, and plain tags that hold a tracker, such as `<ledger_state>` or `<monitor>`, even when the reply stopped inside one. Word swaps and Cut filler leave them alone too, with that switch on or off. A tag around the whole reply, or one named for something in the story such as `<text_message>`, is still refined. See [Protecting what is not prose](docs/prompt.md#protecting-what-is-not-prose).
- **Join dialogue left side by side now joins two paragraphs** when both pieces of dialogue have the same color, and a word swap or Cut filler took out everything between them. Before, it only joined dialogue in one paragraph. With no color, two paragraphs stay apart. See [Joining dialogue](docs/swaps.md#joining-dialogue).
- **Blocks in double square brackets are always kept out of the rewrite**, such as `[[ledger:room]]` … `[[/ledger:room]]`, the same as a tag with a hyphen or a colon in its name.

### Fixed

- **Some dialogue was never refined.** This was a quotation on a line of its own with a tag in square brackets on both sides, such as a line colored with `[color=#aabbcc]` or `[[copper:low]]`. The whole line was hidden as a tracker. Now only the tags are hidden.
- **A long web address in an error ran off the side of the Log.** Now it wraps inside the box, and so does one in a warning.

---

## 1.91.0

_2026-12-31_

### Added

- **23 more names on Stock names**, the list Fresh names looks for, so it now has 325. They are names people see models give new characters again and again, such as Torvald, Senna, Aureline, Thorn and Solace. If your list is the built-in one from before, the panel tells you about the new one and can switch you to it. If you changed your list, it stays as it is. **Use the built-in text** under it gives you the new list, and replaces yours.
  - Thorn, Solace, Hemlock and Dot are ordinary words too. When one only starts a sentence, as in "Hemlock grew by the wall", Free leaves it alone, and Hybrid asks your Decision model whether it is a name.

---

## 1.90.0

_2026-12-30_

### Added

- **Join dialogue left side by side**, on the Guardrails tab under Word swaps and under Cut filler. It is one setting for both, and off by default. On, when a cut takes out everything between two pieces of dialogue, they become one. `"Cold out?" She rubbed her hands. "The pond froze."` becomes `"Cold out? The pond froze."` instead of `"Cold out?" "The pond froze."` Tags that color the dialogue are joined too. Two pieces stay apart when their colors differ, or when the names around them say that two people are talking. See [Joining dialogue](docs/swaps.md#joining-dialogue).

### Fixed

- **Taking out a speech tag could leave a comma and a period outside the quotation marks.** With "she said" taken out, `"The pond froze," she said. "Bring the jug."` became `"The pond froze,". "Bring the jug."` Now it becomes `"The pond froze." "Bring the jug."`, or one quotation with **Join dialogue left side by side** on.

---

## 1.89.0

_2026-12-30_

### Added

- **A line under each of the two switches for swaps, filler and names**, above the tabs, that says when each one counts. **On every new reply automatically** is for a reply as it comes in, refined or not. **With each refine** is for a refine, including one you press. **Show help** hides both lines. See [Above the tabs](docs/settings.md#above-the-tabs).

---

## 1.88.2

_2026-12-30_

### Fixed

- **A link to your own sound was lost each time the page loaded**, such as after an update. The built-in sound played instead, and the next change you made saved it that way. Now the link stays. If yours is gone, paste it again under **Play a sound** on the Setup tab.
- **Importing a file took your sound away** when the sound in the file could not be used, such as a link. Now yours stays.

---

## 1.88.1

_2026-12-30_

### Fixed

- **A word swap that found a comma and a word joined the new word to the one before it.** With ", friend" under **Find** and "pal" under **Put instead**, "Good night, friend" became "Good nightpal". Now it becomes "Good night pal".
- **Words of your own to watch** and **Swaps of your own to watch** on the Guardrails tab missed two kinds of words. One was a word with an apostrophe, when the list had a straight one and the reply a curly one, or the other way around. The other was a word in writing without spaces, such as Japanese, Chinese or Thai. Both are now found.
- **Taking words out could leave marks behind.** Empty quotation marks or brackets, a dash beside another dash, a stray period, or an empty line or list entry stayed in the reply. Now they go with the words. This is for Word swaps and Cut filler.
- **A cut at the start of a quotation could take the wrong quotation marks with it** when two lines of dialogue stood next to each other. Now both keep theirs.
- **Refining a draft wrote over what you typed meanwhile.** Now the box is left as you have it, and a card offers the refined draft with **Put it in the box** and **Leave it**.
- **Stop did not reach every part of a refine.** Cut filler and Fresh names went on asking, swaps run from a button could not be stopped, and a refine that was waiting its turn still started. A call could also still go out, and be paid for, when Stop was pressed just before it. Now Stop ends all of these.
- **Put it back could show the wrong swipe** when the refine was added as a swipe. Now it shows the swipe the refine was made from, after a restart too.
- **A refined reply could be refined a second time after a swap on it**, by **Refine every reply here**. This was with **Keep what a refine replaced** off. Now it still counts as refined.
- **A message that was all in quotation marks could lose them in a refine.** Now it keeps them.
- **An answer that started and ended with a code block lost the first and last fence.** Now it keeps them.
- **A rewrite could be turned down as softened when only its apostrophes changed** from straight to curly or the other way around. Now it is not.
- **Boxes ticked in a list did not come down from your account**, such as **Show in the Log** or where Fresh names come from. On another device they were at their defaults. Now they come down with the other settings.

---

## 1.88.0

_2026-12-30_

### Added

- **A word swap can cut from its words to the end of the sentence.** Under **What to take out**, pick **From the words to the end**. The words go with the rest of their sentence, and the punctuation stays. A swap for ", like" turns `"You row slowly, like an old man."` into `"You row slowly."` In dialogue it stops at the closing quotation mark, so a speech tag after it stays. It works in dialogue only while **Leave dialogue alone** is off on that swap. A sentence with nothing in front of the words is left as it is. See [From the words to the end](docs/swaps.md#from-the-words-to-the-end).
- **Swaps, filler and names with each refine**, a box above the tabs, on by default. Off, a refine leaves Word swaps, Cut filler and Fresh names out of its rewrite. They then run on a new reply while **Swaps, filler and names on every new reply automatically** is on, or when you press one of their buttons. Its name lists only the ones that are on. See [Above the tabs](docs/settings.md#above-the-tabs).

---

## 1.87.3

_2026-12-29_

### Fixed

- **The refine button sat under a message, not in its row of buttons, when Lumiverse was not in English.** This was in the display mode without bubbles. Now it is in the row in every language.
- **Some refusals in Traditional Chinese were not caught.** The built-in list had fewer phrases for it than for Simplified Chinese. Now it has the same ones.

---

## 1.87.2

_2026-12-27_

### Fixed

- **A tracker in a code block that the reply stopped inside was sent to the model.** A tracker written as JSON between ` ``` ` marks, with the closing marks missing, was rewritten with the story. Now it is hidden to the end of the reply and goes back as it was, the same as a finished one.
- **A story was left alone when its tracker held a thoughts block.** A tracker can have a part named like thinking inside it, such as `<thoughts>`. The story above it was taken for a plan and never refined, and pieces of the tracker were sent to the model. Now the story is refined and the tracker is not touched.
- **A status line with a bold label was sent to the model**, such as `**HP:** 20/40`. Now it is hidden, as the same line with no bold is.
- **Half a tag at the end of a cut reply was sent as words**, such as `<beacon kind="lo`. Now it is hidden and goes back as it was.
- **Escape did not close the window that says how to switch Lumiverse to staging.** Now it does, the same as **Got it**. A reply being written is not stopped by that press.

---

## 1.87.1

_2026-12-26_

### Fixed

- **A new name from Fresh names was labeled Word swaps.** The labels under **Reply refined** say what changed the text. Fresh names had none of its own, so a new name showed as a word swap, even with word swaps off. It now has a **Fresh names** label. The question before a save, the notification and the Log say it too.
- **Only the last part was named when you ran two one after the other.** Running Word swaps and then Cut filler with their own buttons showed only **Cut filler**, though **Put it back** takes back both. Both are now named.
- **Word swaps after Take it out said the prompt had run.** The card said **Reply refined** with a **Prompt** label. It now says **Taken out of a reply**, with **Take it out** and **Word swaps**.

## 1.87.0

_2026-12-26_

### Added

- **Fresh names understands titles in seven more languages.** Titles in Spanish, Portuguese, French, German, Italian, Dutch and Polish, such as "Señora", "Herr" or "monsieur", now say whether a family name is a woman's or a man's. Before, only English titles did.

### Fixed

- **A hidden comment was sent to the model as story when a reply stopped inside it.** Some presets end a reply with notes in a comment, `<!-- like this -->`. When the reply was cut off before the end of one, the notes were refined with the story. **Hide markup from the model** now hides them, the same as a finished comment.
- **A tracker with a plain tag name was sent to be rewritten when a reply stopped inside it.** Its name was under **Extra thinking tag names**, and it was only hidden when it had its closing tag. It is now hidden to the end of the reply and put back as it was.
- **A refine could be thrown away over a tracker's closing tag.** When a model left out the opening tag, the closing tag alone was sent as a stand-in, and a rewrite that dropped it was not saved. The tag now stays out of what is sent.
- **Thinking written after the story was sent with it.** A `<think>` block at the end of a reply is now kept out of the rewrite, as one at the start is.

## 1.86.0

_2026-12-25_

### Added

- **Word swaps, Cut filler and Fresh names each have their own button.** On the Guardrails tab, right under each switch, a button runs that one alone on the latest reply. Word swaps and Cut filler have one for your latest message too. The other two are left out, even while they are on. The same are in the floating button's menu. The button above the tabs still runs all that are on.
- **The staging window shows Lumiverse's own question.** Lumiverse asks before it switches, in a window called **Switch Branch**. That is now a step of its own, in the list and in the drawing.
- **The step in a few words under the drawing.** A line such as "3 of 7: Open Operator" says what is happening, so on a phone you can follow it with the list out of sight.

### Changed

- **The staging window moves more smoothly.** It fades in and out. The drawn finger or mouse pointer dips as it presses, and what it presses goes down with it. The mark flows between **On a phone** and **On a computer**. The finger is smaller and see-through, and the pointer looks like a real one.
- **With two models, a reply is refined when a check reaches 50, not 30.** The new default leaves more good replies alone, so fewer refines are paid for. If you were on 30, the panel tells you once and lets you take the new number or keep yours. Another number of yours stays as it is.
- **Long times on the status line are in minutes.** A refine shows "2m 05s, 57m 55s left" in place of "125s, 3475s left". Waits before the next try show the same way.
- **Pop-ups in Lumiverse's own window fade more clearly.** They fade in over 0.3 seconds and slide a little further, and a phone that is slow to draw the window no longer skips the fade.

### Fixed

- **The Prompt tab froze for a moment when you left a box.** After you typed in a block and tapped another box, the whole tab was drawn again. On a phone it could stand still for up to half a second, and the edge of the next box came on all at once. Now only what changed is brought up to date, and the edge fades in.
- **"The prompt is missing {{message}}" could stay after the block was back on.** With only your own messages refined, switching the block with {{message}} off and on again left the line at the top of the panel. It now goes away.
- **"There was nothing to swap or cut" was not always true.** It also showed when cuts were found and your limit on how much of a reply may go kept them in. The notice now says how many were left in, and why.
- **Clear the log flashed.** The lines faded out, and then all of them showed again for a moment before the Log was empty. They now stay gone, and the line that says the Log was cleared opens smoothly. The same flash is gone from **Take it** and **Keep mine**, and from the other lines and cards you clear or dismiss.
- **"Left on this try" could show on the first try.** The status line said it whenever a second or more passed before the model was asked, such as while the second model read the reply. It now says it only when the model is asked again.
- **The staging window can point beside the Operator tab.** On a page that was busy as the drawn tabs scrolled, the pointer stopped a little to the side of **Operator**. It now lands on it.
- **The staging window uses your font and text size.** It takes the page's own font, also one set with custom CSS, and follows Lumiverse's font size setting.

## 1.85.2

_2026-12-24_

### Fixed

- **Fold all and Open all on the Prompt tab could freeze for a moment on a phone.** Every block was measured and moved, also the ones out of sight. Now only the blocks in sight move, and the others fold or open where they cannot be seen.
- **Three settings could freeze for a moment too**: the switches for **Cut filler** and **Fresh names**, and **How many models**. Each shows or hides many rows, and the rows were measured one after another. They are now measured together, so they start to move sooner.
- **The number of folded blocks appeared all at once.** Beside **Fold all**, it now fades in and out.

---

## 1.85.1

_2026-12-24_

### Fixed

- **Fixed again: opening a long tab, such as Guardrails, could lag on a phone.** 1.85.0 made some of the work shorter and missed two parts of it. Every card on the tab was still built before the new tab showed, so the old one stayed on screen for a moment after a tap. A tap now shows the cards in sight first, and the ones below follow once the mark on the tab has arrived. The browser also worked out every button a second time while that mark was moving. That is gone on the dark theme and smaller on the others.
- **Typing in a block of For your messages wrote over the prompt for replies.** The whole **For your messages** prompt was saved in its place. The two are now kept apart. If your prompt for replies turned into the one for your messages, load your preset again under **Presets**, or press **Back to the default**.
- **A new block opened out of sight.** It goes above the block that holds the message, which can be far above **Add a block**, so nothing seemed to happen. The panel now scrolls to it.
- **A button pressed while typing in a block needed a second press**, such as **Add a block**, **Delete** or the other prompt. One press is now enough.
- **Delete and Expand called a renamed block by its old name.** They now use the new one.
- **The Tab key lost its place after typing in a block.** It now goes on to **Sent as**, so a prompt can be edited with the keyboard alone.
- **Toned dialogue was not refined.** Some presets put a color and a tone around a line, such as `<copper:low>"Stay here."</copper:low>`. Auto Refine took it for a tracker and hid it from the model. When the line was closed by the color alone, as `</copper>`, the rest of the reply was hidden too. Now the words are refined and the tags stay as they were.
- **Update selected could take the model setup off a preset.** After the page was loaded again, the name box and **Model setup to load with it** were empty, though the preset was still picked. **Update selected** then saved the preset with no setup. Both boxes now hold what belongs to the preset picked.
- **Back to the default kept the last preset's name and model setup.** Both boxes are now emptied.
- **Words showed sharp through the tabs.** With Lumiverse's **Glass effects** or **Liquid glass** on, the rows that scroll under the tabs could be read through them. They are now blurred.
- **A refine could be lost over a cue at the end of a reply.** Some extensions have the model end a reply with a tag that has nothing in it, to set the weather or a sound. A model that left it out had its rewrite turned down. A cue like that on a line of its own is no longer sent, and goes back as it was.
- **A tracker with spaces in its tag names was sent to the model**, such as `<ledger: room>`. It is now hidden like any other.
- **Blank Braille characters in place of spaces.** Some presets have the model write one for every space. In such a reply, no swap of more than one word matched, and no sentence was found. They are now read, and saved, as spaces. A picture drawn in Braille stays as it is.
- **Quotation marks in other languages.** The German `„ “` and `» «` are read as a pair, so **Leave dialogue alone** keeps to the dialogue. A sentence in Hindi, Arabic, Urdu, Armenian, Burmese or Khmer ends at its own mark.
- **More refusals are caught in other languages**: Spanish, Portuguese, French, German, Italian, Russian, Chinese, Japanese and Korean. A refusal in one of these could be saved over the reply.

---

## 1.85.0

_2026-12-24_

### Added

- **The highlight flows to the tab you pick.** When you tap a tab in the panel, the highlight stretches across to it, then gathers on it. Before, it jumped there at once. **Reduce motion** turns the movement off.

### Fixed

- **Opening a long tab could freeze a phone for a moment.** **Guardrails**, **Prompt** and **Setup** were the slowest. Each time a tab was opened, the panel checked the color of every line on it twice, closed folds and hidden rows too, and the browser worked out how the whole panel looks three times. A closed part is now checked when it opens, and the rest is done once. In a test that runs like a slow phone, **Guardrails** opens in about half the time.

---

## 1.84.1

_2026-12-23_

### Fixed

- **Warnings and errors were easy to miss.** Many of them were plain gray words, such as the line that says what the second model finds is not passed to the refine model. Each one is now in a colored box with a **!** in front: orange for a warning, red for something that did not work. This covers the answer to a press too, such as **Give it a name first.** Words that say all is well stay plain.
- **A refine was thrown away because of a preset's tracker.** Since 1.81.0, a tracker written as blocks with a colon in their names, such as `<ledger:room>`, was swapped for stand-ins even with **Hide markup from the model** off. A model often left them out, so the rewrite was not saved. A tracker like this at the start or the end of a reply is no longer sent to the model. It goes back around the rewrite as it was. The same goes for blocks with a hyphen in their names and for your **Extra thinking tag names**. Reported by a Discord user.
- **The panel moved up or down as it was drawn again.** This happened where the tab names need two rows, as on a phone that draws text wider. The rows of tabs are now worked out before the place you were reading is put back, so the panel stays where it is.

---

## 1.84.0

_2026-12-23_

### Changed

- **The box for word swaps, Cut filler and Fresh names is named after what you have on.** It always said **Swaps, filler and names on every new reply automatically**. With only Word swaps on, it now says **Word swaps on every new reply automatically**, and with Word swaps and Fresh names on it says **Swaps and names on every new reply automatically**. The name changes smoothly as you turn each one on or off. The buttons and menu entries that run them on the latest reply or on your latest message are named the same way.
- **The reason a rewrite lost your formatting says what to do.** It only said that the rewrite dropped pieces of formatting it was told to keep. It now names **Hide markup from the model**, the switch that decides it. When your prompt has no `{{protect_notes}}`, it says that the model was not told to keep them. When the pieces were blocks such as a tracker, which stay hidden with the switch off, it says so. Reported by a Discord user.

---

## 1.83.1

_2026-12-22_

### Fixed

- **The floating button moved each time Lumiverse loaded.** This happened with Lumiverse's **UI Scale** at anything but 100%, after you had dragged the button. It now comes back where you left it. If yours is in the wrong place, drag it once more.

---

## 1.83.0

_2026-12-22_

### Added

- **Refine with a preset.** Pick a preset from a list, and the latest reply is refined with it. The preset is used for that refine only, so the one picked on the Prompt tab stays as it is. It is in the floating button's menu. It is also in the **Extras** menu while **Refining the draft in your input box** is on and the floating button is off. Suggested by a Discord user.
- **Ask which preset to use.** With this switch on, a tap on the floating button, the button in the chat's row of controls or the button on a message opens the same list. It is on the Setup tab, under those buttons, and it is off by default. Suggested by a Discord user.

---

## 1.82.1

_2026-12-22_

### Fixed

- **Deleting a preset left its prompt in use.** The picker went empty, the deleted prompt stayed on screen, and its folded blocks all opened. Now the built-in prompt is loaded in its place, **A judge** for replies and **A line judge** for your own messages. The question before a delete says which one. Its blocks come open, except any you have folded in it yourself.
- **The screen jumped after a delete.** After you said yes to a delete, the panel could land far from the button you pressed. It now stays where you were.
- **Presets, model setups and blocks could be lost.** Saving a 61st preset dropped the oldest one, and so did a 41st model setup. A prompt with more than 40 blocks lost the rest when the panel loaded again. Only the first 60 phrases under **Leave alone** were kept. All of them are kept now.
- **Chats switched off could come back on.** With more than 500 switched off, the ones past that were refined all the same. Every one is now remembered.

---

## 1.82.0

_2026-12-21_

### Added

- **Swaps, filler and names on every new reply automatically**, above the tabs, beside **Refine every new reply automatically**. It shows while Word swaps, Cut filler or Fresh names is on, and is off by default.
- **Expand on a word swap's Find and Put instead.** It opens the box at full size, for a long list of words or choices.

### Changed

- **Word swaps, Cut filler and Fresh names no longer run on every new reply by themselves.** They run on each new reply only while **Swaps, filler and names on every new reply automatically** is on. Off, they run when you refine a reply, on the rewrite, or from **Swaps, filler and names on the latest reply**. To keep them on every reply as before, turn the new box on.

### Fixed

- **Empty quotation marks were left in a reply.** With **Leave dialogue alone** off, Cut filler asks about each sentence of a quote on its own. When it cut every sentence of one quote, such as a moan written as two short sentences, the quotation marks and the tags that color them stayed behind, empty. A word swap that cut every sentence of a quote did the same. The whole quote now goes, tags included, as a quote of one sentence always did.
- **Long lists were cut short.** **Add a swap** stopped working at 100 word swaps, and only 30 words to find and 40 choices in each swap were used. Only the first 200 entries of **Words of your own to watch** and of **Swaps of your own to watch** were used, the first 500 of **Stock names**, and the Prefix and Suffix of the first 10 connections that have one. Every entry is now used.

---

## 1.81.3

_2026-12-21_

### Fixed

- **A Decision test answered in one millisecond said "1 milliseconds".** It now says "1 millisecond".

---

## 1.81.2

_2026-12-21_

### Changed

- **Units are written as whole words.** The Decision connection's test says how many milliseconds the answer took, and names the model in full, where a long name was cut short. **Last refine took**, in Debug info, gives seconds, and so do the messages for an answer that never came.
- **Words too long for their line wrap to a second line.** A word swap's summary was cut off with "…" on a phone. It now wraps, so all of it shows. A dropdown still shows one line, since a dropdown cannot wrap.

### Fixed

- **With Glass effects on, the tabs at the top could turn clear for a moment.** On a phone, a strip that had just been held at the top while you scrolled showed the rows under it sharp, with no blur, until the phone saw it was held. The blur is now under the tabs before they are held, so the rows never show sharp through them. Without a pattern behind the panel, the tabs at rest look the same as before.
- **Extra thinking tag names used only the first 20 names.** A name after the 20th was left out with no message, so a tracker named near the end of a long list was sent to be refined. Every name is used now, however many there are.

---

## 1.81.1

_2026-12-20_

### Fixed

- **Part of a tracker could be rewritten when the reply stopped in the middle of it.** A tracker block such as `<state:notes>` was left with no closing tag, and the text in it went to the rewrite and the word swaps. A block with a hyphen or a colon in its tag name that is left open is now hidden to the end of the reply, and put back as it was. Reported by a Discord user.

---

## 1.81.0

_2026-12-19_

### Added

- **The other connection can have its own samplers.** Under **Which other connection**, **Its own samplers** is off by default, so the other connection gets the samplers on the Model tab. On, it gets the samplers under the switch, and a blank one is left to that connection. A provider can refuse a sampler another one takes.

### Fixed

- **A reply that ended with only the closing tag of a tracker was not refined.** When the model left out a tracker's opening tag and wrote only its closing tag, such as `</ledger_state>` at the end, the whole reply counted as thinking. When the tag is one of your **Extra thinking tag names** and nothing follows it, only the tag is left out, and the story is refined. Auto Retry and Auto Foley have the same fix. Reported by a Discord user.
- **A tracker written as blocks with a colon in their names was rewritten.** Some presets have the model write a tracker as blocks such as `<ledger:room>`, and the model can leave out the tag meant to hold them. A block whose tag name has a colon is now kept out of the rewrite whole, as a block with a hyphen is. Auto Retry and Auto Foley have the same fix. Reported by a Discord user.
- **The panel moved down a little at each tap of some buttons.** A button that draws the tab again, such as **Clear the log** while a kind of line is hidden in **Show in the Log**, moved the whole panel down a pixel or two at each tap, more with UI Scale above 100%. The panel now stays where it is.
- **A message under a button closed and opened again at every tap.** A second tap on a button that says the same thing, such as **Use the built-in list** or **Test**, made its message close and open again, and the rows under it moved up and down. The message now stays where it is, and new words take its place without the rows jumping. Auto Retry and Auto Foley have the same fix.
- **A long notification was cut off.** Lumiverse shows at most 500 characters of a notification, so a longer warning lost its end, such as what Lumiverse said went wrong. A longer one now ends at a whole sentence and says that the Log has the whole message, and the Log has all of it. Each notification also stays up long enough to read it, up to 30 seconds. Auto Retry and Auto Foley have the same fix.

### Changed

- **Which Decision connection lists connections under their provider.** It was one flat list, while the list of chat connections was grouped. Both are now sorted the same way.
- **The light edge along the bottom of a button stays while it is pressed.** It went off and on in one frame at each press, which read as a flicker on a phone. A pressed button still goes down and springs back. This holds for every button, and for the buttons in the notice for a Lumiverse on main. Auto Retry and Auto Foley have the same change.
- **The built-in prompts follow their own rules.** They used words they tell the model to cut, such as "just" and "actually", and a few stock phrases. A model can copy those into a rewrite. They are reworded, and sentences that asked for nothing are taken out. You are told that the built-in prompts have changed.
- **The line about worn-out phrases is sent only with the list.** It was in **Instant Penalties**, so it was sent on every refine, even with **Find phrases this chat has worn out** off. It is now in the **Worn Out** block, which is left out when the list is empty.
- **A judge and A line judge no longer ask the model to check its answer.** A model that does not reason has no step to check it in. The same rule is now said as something to follow while it writes.
- **Making your own prompt** has two more tips: **Do not use what you ban**, and **Cut sentences that ask for nothing**.

---

## 1.80.1

_2026-12-19_

### Fixed

- **A light, quick tap did not show the button going down.** On a phone, a button or tab went down only when it was held a moment longer. It now goes down as soon as the finger touches it, and a touch that turns into a scroll lets it straight back up. Auto Retry and Auto Foley have the same fix.
- **Tabs kept their rows after a UI Scale change.** When UI Scale was changed in Lumiverse's Settings, the tabs went to two rows, or back to one, only after something else was pressed. They now fit the new room as soon as the drawer shows them again.
- **The buttons in the notice for a Lumiverse on main did not go down when tapped.** **Back**, **Play**, **Next** and **Got it** now go down and spring back like the panel's buttons, and their light bottom edge goes away while they are down. Auto Retry and Auto Foley have the same fix.

---

## 1.80.0

_2026-12-19_

### Added

- **A notice on a Lumiverse that runs main.** Auto Refine is built for Lumiverse's staging version. On a server that runs main, a window shows once, with the steps the server owner follows to switch, for a phone or a computer. A small drawn screen acts out each step. Auto Refine still works on main. The window is shared with other extensions that show the same notice, so it opens once with all their names. **Got it** is remembered on your account. The idea and the shared window come from Mousepad's Lumiverse update guard.
- **Turn them all back on.** While at least one chat is switched off, a line under the **This chat** card's button counts them, with **Turn them all back on**. Auto Retry and Auto Foley have the same line.
- **The switch for this chat in the menus.** The floating button's menu has **Turn off in this chat**, or **Turn on in this chat** in a chat you switched off. With the button off, the Extras menu has the same switch while **Refining the draft in your input box** is on. Its mark is a round speech bubble with the power sign. Auto Retry and Auto Foley have the same switch.

### Fixed

- **Tab names were cut short on some phones.** On a phone that draws text a little wider, or in a narrow drawer, the tab names showed as **Prom...**, **Conte...** and so on. When the names do not fit on one line, the tabs now go to two rows, with every name whole. Auto Retry and Auto Foley have the same fix. Reported by a Discord user.
- **A part could jump as it opened near the bottom of the drawer.** On a phone, a part that opens with an arrow or a switch could move the rows up and then jump them in one step at the end. The drawer no longer moves its scroll by itself while a part opens, and a part that opens while the drawer scrolls keeps moving smoothly to its whole height. Auto Foley and Auto Retry have the same fix.
- **Fixed again: a tapped tab or button sometimes did not go down.** 1.78.0 said this was fixed, but it missed one case. Just after an update or a long idle, a phone can take longer to draw each of its first frames than the whole press lasts, so the key was drawn up again before it was seen going down. The key now moves one drawn frame at a time: it goes down, holds and springs back over several frames, however slowly they come. Just after an update, the panel is also drawn again as your settings and the chat come in, and a key pressed in that moment was replaced under your finger with no press. The press now carries on to the new key in the same place. The biggest cause was that inside Lumiverse the press was never drawn by the extension itself, only by the browser: Lumiverse marks the drawer with a code for the install, and the extension took its own drawer for another extension's part of the page. It now knows its own part, so every tap on a phone goes down.

### Changed

- **How to edit a built-in prompt.** [Questions people ask](docs/questions.md) says the four built-in prompts are read-only on purpose, and how to make your own copy to edit with **Save as new**. Asked about by a Discord user.
- **Only Build preview builds the Debug info report.** **Expand** opens the box as it is, even when it is empty. **Copy** on an empty box builds nothing and says to press **Build preview** first. Auto Retry and Auto Foley work the same way.
- **The dim behind a pop-up comes in like the big editor's.** Its color fades in, and with Glass effects on, the blur of the page behind it grows at the same pace, in place of the whole dim fading as one layer. With Liquid glass on, the pop-up's own blur is drawn from the start, not only once the fade ends. Auto Foley's big editor and Auto Retry's pop-ups do the same.
- **This chat is laid out like the other two.** The card's title names the character, such as **This chat, with Mira**, in place of a line under it. Switching the chat off or on no longer draws the whole tab again: the button changes, the line under it fades to its new words, and the count opens and closes smoothly.
- **The line above the tabs opens smoothly.** The line that says why nothing is refined, such as **Auto Refine is switched off in this chat.**, opens and fades in, and closes the same way, in place of appearing at once. Its words fade when the reason changes. The note shown outside a chat does the same.

---

## 1.79.0

_2026-12-18_

### Added

- **A box for Debug info, and Expand.** **Build preview** now puts the report in a box on the Log tab, where you can edit it. **Expand** opens it in the bigger editor. **Copy** copies what is in the box. The box keeps your edit while the tab is drawn again. Auto Retry and Auto Foley lay out **Debug info** the same way.

### Changed

- **Debug info is easier to read.** Each part has a switch, and its name says what is in it. The **What goes in the report** and **Read it here** folds are gone. A copy that fails says so under the buttons.
- **Clear the log is on the Log.** **Copy** and **Clear the log** are at the top of **What it has been doing**, as in Auto Foley. **Copy** copies every line, shown or hidden. **Show in the Log** is a fold under the lines.

---

## 1.78.3

_2026-12-18_

### Fixed

- **A story above two trackers is refined.** With two tracker blocks at the end of a reply, each in a tag listed under **Extra thinking tag names**, the story above them was taken for a plan written before thinking, and nothing of it was refined. Now a block counts as thinking in front of the reply only when story words come after it, and the blocks after it do not count as words.
- **A refine is kept when another extension tidies the reply.** Some extensions take a block of their own out of a reply after it is written. When that happened while a refine was running, the refine was not saved, since the reply had changed. Now the rewrite is saved with that block left out as well.
- **Markup past 60 pieces has to come back too.** A reply gets 60 stand-ins at most, and markup past that is sent to the model as it is. A rewrite that dropped or changed that markup was saved. Now it is dropped, the same as a rewrite that lost a stand-in.
- **Two more tracker shapes are hidden.** A line of data split by pipes that starts with one word with no spaces, such as `@set|room.light|dim`, and data in braces inside a tag, such as `<state>{"hp": 30}</state>`, are hidden from the model now. Before, the rewrite, the word swaps and Cut filler could change them.
- **Another extension's button works on the first tap.** With a description open, a tap on a button in another extension's part of the page only closed the description. Now the tap goes through as well.

---

## 1.78.2

_2026-12-17_

### Fixed

- **Folding a part near the end of a tab no longer jumps.** When a part near the bottom of the panel was closed, such as a block on the Prompt tab, the rows under it rose into sight first. Then the rows above it dropped all at once. Now the rows above and below move together. Opening a part again also no longer moves the rows above it.

---

## 1.78.1

_2026-12-17_

### Changed

- **The big editor's dim and blur come in together.** With **Glass effects** on in Lumiverse, the blur behind the big editor now comes in and goes out with the dim behind it. Before, the dim faded in and the blur appeared all at once at the end.
- **A failed save or read says why.** When your settings, presets, model setups or chats switched off cannot be read from or saved to your account, the Log and the warning add what Lumiverse said, such as "Lumiverse said: the disk is full."
- **Debug info holds the whole Log.** **What it has been doing** in Debug info holds every line the Log tab keeps, up to 20. Before, it held the newest 12.
- **How to let a refine fix a tracker.** The hint under **Hide markup from the model** says that a block whose tag name has a hyphen stays hidden even when it is off. The hint under **Patterns to keep visible** says it can show such a tracker to the model. [Questions people ask](docs/questions.md) gives the steps. Asked about by a Discord user.
- **How to undo part of a refine.** [Questions people ask](docs/questions.md) says where to put back one change of a refine and keep the rest. Asked about by a Discord user.

### Fixed

- **Leave alone on one worn-out phrase broke the others.** Pressing **Leave alone** turned **Phrases to leave alone** into one line, with the phrases joined by commas, so the phrases already in it were no longer matched. Now each phrase stays on its own line.
- **Importing a settings file skipped some settings.** **The passes, in order**, **The passes for your messages, in order**, **Phrases to leave alone** and **Naming traditions** were left as they were. Now they are taken from the file.
- **A preset did not bring back its token limits.** Loading a preset left **Most tokens of chat history** and **Most tokens of lorebook** as they were. Now they come from the preset.
- **The Log gave the wrong reason when the chat could not be read.** When Lumiverse named no reply when one finished and the chat could not be read, the Log said the chat had no reply. Now it says the chat could not be read, and what Lumiverse said.

---

## 1.78.0

_2026-12-17_

### Added

- **Refusals in other languages.** **Leave a refusal as it is** and **Refuse an answer that declines the job** also recognize a model refusing in Spanish, Portuguese, French, German, Italian, Russian, Chinese, Japanese and Korean, such as calling itself an AI, naming its guidelines, or turning down the request. Asked about by a Discord user.
- **Matches Lumiverse's Glass effects.** With **Glass effects** on in Lumiverse's Theme settings, the row of tabs held at the top of the panel is see-through like the drawer, in place of a solid block. The rows that scroll under it are blurred, as Lumiverse blurs what is behind the drawer. The descriptions, the refine card and the other pop-ups stay solid and get the same larger shadow as Lumiverse's own, and the dimmed page behind them is blurred. With **Liquid glass** on, the row of tabs takes the liquid tint, and the pop-ups turn to glass. Text on them is checked so it stays easy to read.

### Changed

- **The built-in prompts keep the language.** The judges and the line judges tell the model to keep the language the passage is written in, so a reply in Spanish or Japanese comes back in Spanish or Japanese. The panel says the built-in prompts have changed. Asked about by a Discord user.
- **The README says it is free.** The top of the README and [Questions people ask](docs/questions.md) now say that Auto Refine is free to install and use, and never charges you. Questions people ask also says how it works with replies in other languages. Asked about by a Discord user.
- **Rows pass behind the held tabs.** When you scroll, the rows pass behind the row of tabs held at the top and show in the small gap above it, up to the top edge. Before, they stopped at a hard line under a solid band.

### Fixed

- **A tracker at the end of a reply could stop the refine or be rewritten.** With the tracker's tag listed under **Extra thinking tag names**, the story above it was taken for the model's working and held back, so nothing was refined. Without it, the tracker's values were sent to be rewritten. Now a block in a listed tag is kept out of the rewrite wherever it is, and the story above it is refined. Reported by a Discord user.
- **Tapping outside the big editor threw away what you typed.** Tapping outside the box, or pressing Escape, closed it without saving. Now both keep what you typed, as **Done** does. Only **Cancel** throws it away. Reported by a Discord user.
- **A tapped tab or button sometimes did not go down.** On a phone, a quick tap could open the tab or press the button without the key moving, most often just after an update or after the page sat idle. The key now goes down on every tap and springs back up.
- **A preset saved just after opening the panel could replace every preset on your account.** If you saved a preset or a model setup before your account had answered, that one was written over the whole list. Now the save waits for your account's answer.
- **A save your account could not keep warned again and again.** The same warning came back about every 10 seconds, up to 7 times, and then said the save had not reached your account. Your account had answered. Now the warning shows once, the save is not sent again, and it stays in this browser for the next load.
- **Putting back one change could wait forever.** If the request was lost, for example while Lumiverse restarted, nothing said so, and the next presses did nothing for a while. It now gives up after a time limit and says so.
- **A failed read of the put-back list warned on every save.** It now warns once, in words that fit what you were doing.
- **A reply not refined because your settings could not be read said only that the refine never came back.** It now says your settings could not be read, and why.
- **A dismissed refine could come back.** If dismissing it could not be saved to your account, the panel still took it as done, so after a restart the refine came back. It is now sent again until it is kept.

---

## 1.77.1

_2026-12-16_

### Fixed

- **Fixed again: rows under a switch could open or close in one step.** 1.77.0 said this was fixed, but it missed one case. When the page was busy for a moment just after a tap, the rows under a switch and the folds with an arrow could still jump the rest of the way at once. A phone can be busy for a moment even when it feels fast. Each frame now moves them a little, so a busy moment only pauses them. They also start to open more slowly, so the first frame no longer looks like a jump.
- **Tall parts opened in a jump.** A fold taller than the screen also opened mostly out of sight, so the part you could see jumped open. Now only the part you can see moves, and it moves over the whole open and close.
- **Hints and messages that were hard to follow.** Many hints, notes, Log lines and pop-ups said something loosely, such as a reply that "lands" or a provider that "will not take the call". They now say what happens. Two settings have clearer names: **Wait out a provider that will not take the call** is now **Times to ask again when the provider is busy**, and **Your next / swipe button** is now **Where the next-swipe arrow is**. The **Rendered** button by the request preview now says **Readable**, and **What it carries** in Debug info is now **What goes in the report**.

### Changed

- **The four built-in prompts read more naturally.** A few lines had a stock list of three, an opener repeated as a pattern, or the same point said twice. They are reworded. The prompts ask for the same things as before. If you built your own prompt from one of them, the panel tells you the built-in prompts changed.
- **Plainer wording in three questions sent to the Decision model.** **What it asks about each sentence** and **What it asks about the end of a sentence** for Cut filler, and **What it asks about each name** for Fresh names, no longer list examples that each start with "a". They ask the same thing. If you still have the old wording, the panel tells you and lets you take the new one.

---

## 1.77.0

_2026-12-15_

### Added

- **See this chat's worn phrases.** On the Guardrails tab, **Show this chat's worn phrases**, under **Phrases to leave alone**, lists the phrases this chat keeps repeating with how many replies have each. **Add as a swap** makes a word swap that takes out the sentence. **Leave alone** puts the phrase on **Phrases to leave alone**. No model is asked. See [Seeing the list](docs/prompt.md#seeing-the-list).
- **Only once it is a habit.** A new tick box on each word swap. On, the first use in a reply stays, unless one of the last 5 replies has it too. See [Only once it is a habit](docs/swaps.md#only-once-it-is-a-habit).
- **Leave words from your last message.** A new setting under **Swap words in each reply**, on by default. A word you wrote in your last message is no longer swapped in the reply to it. See [Words from your last message](docs/swaps.md#words-from-your-last-message).
- **Check what is left of the sentence.** A new setting under **Trim the end of a sentence**, on by default. Before Cut filler takes out the end of a sentence, it asks your Decision model about what is left in a second call. If that is still filler, the end does not go on its own: the whole sentence goes if it was sure enough, and stays if it was not. Turn it off to keep to one call. See [The end of a sentence](docs/filler.md#the-end-of-a-sentence).

### Changed

- **No character limits on what you write.** The instruction for one refine took 2,000 characters at most. Each line of a word swap was cut at 200 characters. The notes sent after a refusal, the checks, Cut filler's questions, the notes for fresh names and the other texts you can change were cut at 500 to 4,000 characters before they were sent. All of them are now sent whole.
- **A gap above the held tabs.** Scrolled down, the row of tabs now stops 8 pixels below the top edge of the drawer, with the drawer's own color above it. Before, it sat flush against the edge.

### Fixed

- **Rows under a switch could close in one step.** On a busy phone, the rows under a switch, and the folds with an arrow, sometimes ran part of the way and then vanished, or opened the rest of the way at once. The tab could also be drawn again in the middle of the move, or in the same moment the move ended, which held the rows a little open and then took them away in one step. The tab is now drawn again only after the rows are seen closed, and they open and close smoothly to the end. Their words could also fade out first while the space stayed open, and then the space shut at once. The words now fade as the space closes.
- **A cursor in a built-in block you cannot change.** A theme that colors the typing cursor in every box showed it in a locked block, and in the big view of one. Neither shows a cursor now.

---

## 1.76.0

_2026-12-14_

### Added

- **A Questions link.** The panel's header has a **Questions** link, between the name and the on switch. It opens [Questions people ask](docs/questions.md) on GitHub, a new page with short answers to the questions people ask most. It shows with **Show help** off too.
- **Plainer docs.** Every page was gone through for words a non-programmer may not know, such as token, macro and regular expression. Each one is now said in plain words, or explained where it first appears. The `[[AR1]]` placeholders are called stand-ins everywhere, as the panel calls them.

### Fixed

- **The docs gave an old size for a built-in prompt.** [The prompt](docs/prompt.md) said a refine with a built-in prompt is about 1,600 tokens. With **A judge** it is about 3,900, as [Costs](docs/costs.md) says.

---

## 1.75.0

_2026-12-13_

### Added

- **Show help.** A switch on the Setup tab, beside **Reduce motion**. It is on by default. Off hides every **?**, the description it opens, and every line that only explains a part, for people who already know what each part does. Warnings and status lines still show. The help closes and opens smoothly, and at once with **Reduce motion** on.

---

## 1.74.0

_2026-12-13_

### Added

- **Buttons and the open tab look like keys.** Each button has a raised edge along its bottom. Pressed, it goes down 2 pixels and the edge goes, and it comes back up with a small spring when let go. The open tab has a raised edge in the accent color, and a tab goes down the same way when pressed. **Reduce motion**, in the panel or on your device, keeps the edges and stops the movement.

---

## 1.73.0

_2026-12-13_

### Added

- **Match capitals on each word swap.** A tick box under **Leave dialogue alone**, off by default. On, the swap finds only words written with the same capitals as under **Find**, and puts the choice in as typed. It is for a name that is also a common word, such as "Reed" and "reed". See [Matching capitals](docs/swaps.md#matching-capitals).

### Changed

- **The end of a sentence can start at "as" or "while".** Before, an end started only at a comma, semicolon, dash, "and" or "but". Now an "as" or a "while" that starts a clause counts too, so "Tamsin waited at the gate as her pulse raced." can lose "as her pulse raced". This is for word swaps set to **The end of the sentence**, and for **Trim the end of a sentence** in Cut filler. An "as" that compares, as in "as long as", and "a while" do not count. See [Taking out a sentence or its end](docs/swaps.md#taking-out-a-sentence-or-its-end).

### Fixed

- **Word swaps and Cut filler skipped sentences next to a tag.** A sentence right before or after a tag, such as the `<font>` tags that color dialogue, was treated as holding the tag. A word swap set to **The end of the sentence** took only the words, and one set to **The whole sentence** did nothing. Cut filler did not ask about the sentence at all. Now a tag that only wraps a sentence from outside is left out of it, and stays where it is. A sentence wrapped in its own tags, such as one in italics, is taken out with them. See [When a whole sentence cannot be taken](docs/swaps.md#when-a-whole-sentence-cannot-be-taken).
- **Cut filler took a quotation mark with a sentence of dialogue.** With **Leave dialogue alone** off, cutting the first sentence of a longer quote took its opening mark too, and cutting the last took its closing mark. The rest of the quote was left without it. Now the mark stays with the rest of the quote. A quote that is one sentence goes whole with both marks.
- **Rows showed above the tabs while they were held at the top.** Lumiverse leaves a small space at the top of the drawer, and the tabs stopped below it. Rows that scrolled up could be seen in that space. The tabs now sit at the very top of the drawer.

---

## 1.72.2

_2026-12-11_

### Fixed

- **The panel no longer says no chat is open while you are in one.** Lumiverse tells extensions when a chat's settings are saved, such as when a reply ends or stalls, or a message is edited. Auto Refine read that as you leaving the chat, so it showed "No chat open" and turned its buttons off until you moved. An answer meant for another tab or device could also move the panel to that tab's chat. It now leaves you in the chat you are in.
- **No false "the backend is not answering" warning.** The panel turns busy when a reply ends and waits a few seconds for word from the backend. On a slow server, reading the chat or waiting for Auto Retry took longer than that, so the panel warned while the refine was on its way. With only the word swaps on, a reroll from Auto Retry did the same, since no word was coming. The backend now answers as soon as a reply ends or a reroll is added.
- **Impersonate no longer counts as a reply being written.** Lumiverse's Impersonate writes the input box, not a message, but Auto Refine treated it as every reply in the chat being written again. Stopping an impersonation was also taken as a reply being stopped. A **Continue** now counts only for the latest reply, the one Lumiverse continues.
- **On a server with more than one account, each reply uses its own account's settings.** Lumiverse names the account beside a finished reply, and Auto Refine did not read it there, so a reply could be refined with another account's prompt. An account whose panel has sent nothing yet now has its settings read from the account, and nothing is refined if it has none, instead of using the account loaded before it.
- **A failed read of the account is no longer taken as nothing saved.** Lumiverse answers a failed read the same way as a missing file. Auto Refine took both as an empty list, so the put-back list and the word swap picks could start over after a busy or broken read. It now looks for the file first, and a read that fails is reported, not used.
- **The warning about changes not yet saved to the account is shown.** It was meant to come after a few tries that got no answer, but each new try started the count again, so it never did.
- **Asking the account for your settings has a time limit.** Lumiverse can drop the question with no error, such as while the backend restarts. The panel now asks again, and tells you once after a few tries in a row get no answer.
- **One notice per tab, not one in every tab.** Lumiverse sends an answer to every tab and device of the account. Each tab now takes only the answers to what it asked.
- **A time limit that runs out while the model is writing says so.** It said the model did not answer, even when it had been writing for a while.
- **The greeting message no longer says a person wrote it.** A greeting can be regenerated by a model. The message now says the greeting is not refined while **Refine the greeting** is off.
- **In a group chat, your own message is sent with the right card.** A refine of your message sent the card of the chat's first character. It now sends the card of the character whose reply your message answers.
- **Counts read correctly for one.** Such as "1 character" and "1 sentence" in the Log and on the card, not "1 characters".
- **Small wording fixes.** Debug info names its version, time and Lumiverse lines the same way as Auto Retry and Auto Foley. Some long hints under settings are now one line with the detail in the docs.
- **The docs on group chats.** The Prompt page now says which card goes with your own message, that macros are filled for the sent card's character, and that `{{group}}` and `{{groupOthers}}` come back empty from Lumiverse when an extension fills them. `{{overused}}` says which names it leaves alone.

---

## 1.72.1

_2026-12-10_

### Fixed

- **Refine the latest reply no longer says the reply is not in the chat.** The button sent the id of the last reply Auto Refine saw finish. If that reply was deleted afterward, the refine was refused with "that message is not in this chat any more", even though the chat had a latest reply. It now refines the latest reply the chat holds when you press it.
- **A refine is no longer stopped by a swipe that was never refined.** Lumiverse clears away the empty swipe it set up for a reply that fails, stalls or is stopped. Auto Refine took that as a swipe of the message being deleted, and stopped a refine of that message with "a swipe of that message was deleted". It now stops only when the swipe being refined is the one deleted.

---

## 1.72.0

_2026-12-10_

### Changed

- **The built-in prompts keep a speech tag's verb.** They already kept a tag that says who is talking. Now they also keep its verb, so a refine no longer turns "she admitted" or "he corrected" into "said". The **Dialogue** and **Hot Spots** blocks say so, and **Roll Call** no longer calls the tags it keeps "plain". The Prompt tab tells you the built-in prompts have changed if you loaded one before. Your own prompts are not touched.
- **An export names a preset with changes not saved to it.** A preset goes into the file as it was last saved. If the prompt in use has changes that are not saved to the preset its picker names, the line after **Export to file** now names that preset, so you can press **Update selected** first.

### Fixed

- **Cut filler no longer leaves a comma before the period.** When the end of a sentence it took out started with "and" or "but", the comma in front of it stayed, so "the ledger, and her hands went still." became "the ledger,." The comma, semicolon or dash just before the "and" or "but" now goes with the end. The same holds for a word swap set to **The end of the sentence**.
- **Importing a preset you are using loads the new version.** When a file replaced the preset a prompt list was using, the old prompt stayed in use under that preset's name. **Update selected** then saved the old prompt over the one just imported. The list now loads the new version right away, and the line after the import says so. If the file also carries its own prompt for that list, that prompt is used.

---

## 1.71.1

_2026-12-09_

### Fixed

- **Expand no longer squeezes a block's name.** In 1.71.0, **Expand** sat beside the arrows on a block's top row, so on a phone the name showed only a few letters. It is now a small button with two arrows pointing out, beside **Delete**, under the text. It shows while the block is open.

---

## 1.71.0

_2026-12-09_

### Added

- **Expand on every prompt block and list box.** At the top of each block on the Prompt tab, **Expand** opens its text at the size of the screen. A built-in prompt opens to read and copy only. Your own opens to edit, and **Done** saves it. Every list box has **Expand** beside its label too, such as **Stock names** and **What it asks about each sentence**. See [Reading one at full size](docs/prompt.md#reading-one-at-full-size).

---

## 1.70.0

_2026-12-09_

### Added

- **Fresh names.** Models give new characters the same few names, such as Elara, Kael or Thorne. A new card on the Guardrails tab, **Fresh names**, changes those names to real names that fit.
  - It looks for the names on **Stock names**, a list you can read and change. The built-in list has 302 first names, family names and places.
  - Only a name a model makes up as it goes is changed, such as a guard or a village on the way. A name already part of the story is left alone: in the chat, on any card in it, in your persona, in an author's note, or in any entry of the chat's lorebooks. So is one you wrote yourself, and the name a reply is posted under. If a card or a lorebook cannot be read, no name is changed.
  - A name in code, a table or a tracker line, such as a letter or a profile in a code block, is changed with the rest of the reply. One written in capitals gets its new name in capitals. A name in a link, web address or HTML tag is left alone.
  - **Ask before giving new names**, off by default, holds the new names in a reply for your yes, the same way **Ask before saving a refine** holds a refine.
  - For each new name it needs two things: what kind of name it is, such as a woman's first name, family name or place, and which of 34 naming traditions fits it. Auto Refine then picks a real name of that kind, held by people of that tradition.
  - **How it works out each name** says who decides those two things. **Free** works them out from the list and the story, with no model, so it costs nothing. **Hybrid**, the default, works out what it can and asks your Decision model only about the rest. **Always ask** asks your Decision model about every new name.
  - Each line of **Stock names** says what kind of name it is, such as `Elara (woman)`, so Free and Hybrid know it with no model. The naming tradition is worked out from the names already in the story.
  - The names come from Wikidata and are part of Auto Refine, so no outside site is asked.
  - The same stock name gets the same new name for the rest of the chat. **Put it back** undoes it.
  - With Hybrid or Always ask, a reply with a new stock name to ask about costs one Decision call. A reply with none costs nothing.
  - What it asks the model is in two boxes you can change, with **Use the built-in text**. **Naming traditions** sets which traditions it can pick from.
  - It is off by default. See [Fresh names](docs/names.md).
- **Refine with an instruction.** It opens a box for an instruction, then refines the latest reply with it. It is in the floating button's menu. It is also in the **Extras** menu while **Refining the draft in your input box** is on and the floating button is off, like Auto Refine's other entries there. The box holds the same instruction and the same two choices as **An instruction for this refine**. Auto Retry has **Retry with a note** in the same places. See [Refine with an instruction](docs/prompt.md#refine-with-an-instruction).

- **Keep the reply's names.** A new switch on the Guardrails tab, on by default. A refine that changes one name to a new one gets the old name back, and the Log says so. Any other change of names, such as a side character given a main character's name, refuses the rewrite and leaves the reply as it was. See [A rewrite that changes a name](docs/guardrails.md#a-rewrite-that-changes-a-name).

- **A page on what costs money.** [What costs money](docs/costs.md) lists what is free, what calls the refine model or the Decision model, how big a refine is, and how to spend less. It is linked from the README under **Start here**.

### Changed

- **Use the theme's color is in the color editor.** On the Setup tab, **Color of cut words** and **Color of added words** show only the swatch on their row. Tap the swatch, and **Use the theme's color** is beside the color code. It still shows only while a color of your own is set.
- **Word swaps and Cut filler is now Word swaps, Cut filler and Fresh names** in Import, Export and Reset. It holds the Fresh names settings too.
- **Each Extras entry has a mark of its own.** Before, every Auto Refine entry in the Extras menu showed the same eye. Now only **Refine the latest reply** does. **Refine my latest message** shows a speech bubble, **Refine what I am typing** a text box with a cursor, and **Refine the part I selected** and **Take out what I selected** the same marks as their buttons on the message. **Refine with an instruction** shows a pencil. See [Setup](docs/setup.md).
- **The buttons by hand have shorter names.** **Word swaps and Cut filler on the latest reply** is now **Swaps, filler and names on the latest reply**, since it makes Fresh names too. **Word swaps and Cut filler on my latest message** is now **Swaps and filler on my latest message**. The same names are in the floating button's menu.

### Fixed

- **Notes and warnings open and close smoothly.** Some notes appeared and went between two frames, so the rows under them jumped. They now open and close the way a row under a switch does. This covers:
  - the warnings that a connection or a model setup is no longer on your account;
  - the note under the prices, the warning that the floating button could not be created, and the warning that patterns could not be read;
  - the note that the prompt has changed since loading a preset, and the note that a built-in prompt cannot hold a model setup;
  - the warning in **An instruction for this refine** that the prompt has no block for it, and the same warning and **Where it goes** in the box that opens from the floating button.
- **A refine stops asking again once the reply is being replaced.** When an answer failed a check, Auto Refine asked again, up to **Ask again when a check fails**. It also waited out a busy provider, and asked the other connection. Before each of those asks, it did not check whether you had pressed regenerate, or whether Auto Retry was going to retry the reply. So it could pay for several more rewrites of a reply that was on its way out, and then throw them away. It now checks before every ask, and the Log says why it stopped.
- **A change you make is no longer undone by an update.** Lumiverse drops a message to Auto Refine's server side without saying so in three cases: while the page has lost its connection, while the server side restarts for an update, and in a tab that is not the active one. A change sent then was saved in this browser only. At the next load the older copy on your account replaced it, so a word swap or a setting went back to what it was. Now:
  - each save to your account is answered once it is written;
  - a save with no answer is sent again, and after a minute a warning says it is saved in this browser only;
  - at the next load, a change that never reached your account is sent up, unless another device has saved since.

  This covers settings, presets, model setups and the chats switched off.
- **A refine you dismissed no longer comes back after an update.** With **Keep them through an update** on, it could come back two ways:
  - a refine dismissed just after an update, before Auto Refine had read its saved list back in, was read back in;
  - a dismiss pressed while the update restarted Auto Refine's server side was dropped by Lumiverse.

  Now a dismiss is kept in this browser until the server side answers it, and sent again until it does. A refine still waiting for that answer is not shown again.
- **Put it back says when it fails.** When a reply could not be put back, only the Log said so. Now a warning says why as well. When Auto Refine's server side does not answer within 20 seconds, the panel stops waiting and says so.
- **See what gets sent stops waiting.** When Auto Refine's server side did not answer, the preview kept waiting. Now it says after 20 seconds that the server side did not answer, and you can try again.
- **A failed save of the replies you can put back is said.** With **Keep them through an update** on, a save of that list that failed was written only to the server's own log. Now the Log and a warning say so, once, until a save works again.
- **An automatic refine that fails before it starts says why.** The panel kept waiting, and then said the refine never came back. It now says what went wrong.
- **The message when Cut filler cannot ask no longer repeats itself.** When **Word swaps and Cut filler on the latest reply** could not ask the Decision model, the message started with "Cut filler could not ask the Decision model" twice.

---

## 1.69.1

_2026-12-08_

### Fixed

- **Every reading eye moves in step.** While a refine runs, each eye on the page looks across, then back, and blinks. An eye that was hidden and shown again started its own loop from the beginning, such as the floating button's eye or the one on the panel after the drawer closes and opens on a phone. So did the floating button's eye for a selected part. They then moved at different times from the other eyes. Each eye now joins the others where they are when its loop starts.
- **The drawer tab's eye no longer shuts on a change of tab.** Lumiverse draws the tab's icon again each time you change tab. During a refine, the new copy showed shut for a moment, then faded open. It now shows open and reading from its first frame.

---

## 1.69.0

_2026-12-07_

### Changed

- **The built-in judge prompts name more stock writing.** **A judge** now also names stock romance and sex-scene moves, minds that race or reel, bodies described as a vise or velvet, and "barely" or "un-" words that stand in for a real detail. The Prompt tab says that the built-in prompts changed.
- **Stock lines of dialogue are reworded, not cut.** **A judge** and **A judge that thinks** now name lines that characters in many stories say, such as "you're playing with fire". The model keeps what the line means and rewords it for the character who says it. Cutting the line would change what a character said. See [The prompts built in](docs/prompt.md#the-prompts-built-in).
- **The judges check their work before they answer.** **A judge** and **A line judge** now end by asking the model to check that everything in the passage still happens, said or done by the same person, and that the rewrite is no longer. A model follows the end of a prompt most closely. A paragraph that said the same thing as the **Scorecard** block was taken out of **Clean Run**.
- **The ending one-liners are trimmed.** **The Finish** names lines such as "your move" as an ending that asks the user what they do.
- **Making your own prompt has three new tips:** trim a roleplay preset to its rules about wording before you use it here, let a stock line of dialogue keep its meaning, and say in one line what a loose term such as "show, do not tell" means. See [More ways to make it work better](docs/rules.md#more-ways-to-make-it-work-better).

### Fixed

- **The thin edges on buttons no longer go missing for a while.** On a phone, Lumiverse takes the drawer off the page while it is closed. A reply refined then made the panel draw itself again off the page, where no color can be measured. The edges Auto Refine adds to buttons that are hard to see, and the colors it changes to keep text readable, were then left off until the panel was drawn again. They are now put back in the same moment the drawer opens. A theme changed while the drawer was closed is measured then too.
- **The tab strip no longer goes missing.** On some phones the tab strip under the search box was not drawn, and an empty gap was left in its place. The strip blurred the rows behind it, and some phone browsers stop drawing a box that blurs while it stays at the top. It no longer blurs. While it is held at the top, it has the drawer's own solid color under it, so the rows still do not show through.
- **Refines you can put back are no longer lost after an update.** With **Keep them through an update** on, a browser that still held the switch off from an older visit could make the list skip the saved copy, and the next refine then saved over it. The saved copy is now read as soon as the account's settings say the switch is on.
- **Put it back after an update leaves a changed reply alone.** After Lumiverse restarted, **Put it back** could write the old text over a reply that was edited or swiped since the refine. It now checks the reply against what the refine left, as it does before a restart, and says the message has changed.
- **Each account keeps its own 30 refines to put back.** On a server with more than one account, one account's refines could push another account's off the list, and off its saved copy. The limit of 30 is now counted for each account.
- **A change made just as the panel catches up with the account is not written over it.** A tab opened again after a while asks the account for its settings. A change made before that answer came was written to the account straight away from this browser's older copy. It is now held until the answer comes, and the account's copy is used.
- **Two accounts in one browser no longer share settings.** When a second account with nothing saved yet opened the panel in a browser the first account used, the first account's settings, presets, model setups and chats switched off went up into the second account. Now this browser marks whose copy it holds. Another account's copy is not used or sent up, and the second account starts on the defaults.
- **Take out what I selected tidies the punctuation.** Taking out the last words after a comma left the comma in front of the period, such as "slow and careful,." It now tidies the gap the same way as a word swap:
  - A comma left in front of a period goes, so the sentence ends "slow and careful."
  - Two commas left side by side become one.
  - Words taken out at the start of a sentence take the comma after them, and the next word gets a capital.

  See [Ways to reach it](docs/setup.md#ways-to-reach-it).

---

## 1.68.0

_2026-12-07_

### Added

- **Tracker lines that did not change are left out of What changed.** With **Hide markup from the model** on, as it is by default, a tracker line is not sent to the refine model, so a refine does not change it. Every before and after now leaves out the tracker lines that read the same before and after, and a line above the marked text says so. A tracker line that did change still shows, marked. The chat and **Read it in full** still show the whole reply. See [Refines you can put back](docs/settings.md#above-the-tabs).

### Fixed

- **A tag with "_" in its name is read as a tag.** Lumiverse reads a name such as `<camp_log>` as a tag and does not show it. Auto Refine read it as text. It now reads a tag name as Lumiverse does: a letter, then letters, digits, "_", ":" or "-".
  - **What changed** no longer shows such a tag as text. The words inside it still show.
  - Refining a selection that crossed such a tag said that what you selected was not in the reply any more. It is now found, and the tag and its closing tag stay together.

---

## 1.67.1

_2026-12-07_

### Fixed

- **Dismiss them all fades the card out.** In **Refines you can put back**, pressing **Dismiss them all** took the card off at once. It now fades out and its space closes, the same as when one refine is dismissed. **Reduce motion** still takes it off at once.

---

## 1.67.0

_2026-12-06_

### Added

- **The new text fades in.** When a refine, cut, word swap or put back is saved, the new text of the message fades in while the old text fades out over it. The message takes its new height at once, the same as before. **Reduce motion** turns the fade off. A message off screen, or one that holds a part drawn by another extension, changes at once.
  - While Lumiverse builds the new text, such as while display regex scripts run on it, the message stays on screen with the old text and at its old height. Lumiverse hides the text, and on newer versions the whole message, until it is built. This also happens with **Reduce motion** on.
  - See [Reduce motion](docs/setup.md#ways-to-reach-it).

### Changed

- **The default for where your instruction goes has a shorter name.** In **An instruction for this refine**, **Send it as** now offers **At {{instruction}}** in place of **In the prompt, at {{instruction}}**. On some phones the longer name was too wide for its dropdown and was cut off. It works the same: your instruction goes in whichever block of your prompt holds `{{instruction}}`.

### Fixed

- **A refine saved as a new swipe never presses a button in another extension's chat.** When a refine goes into a new swipe, the panel moves the reply on to it by pressing Lumiverse's swipe button. If another extension drew its own copy of the chat earlier on the page, the panel could press the button in that copy instead. It now looks only in Lumiverse's own chat.

---

## 1.66.2

_2026-12-06_

### Changed

- **The default for where your instruction goes is named for what it does.** In **An instruction for this refine**, **Send it as** now offers **In the prompt, at {{instruction}}** in place of **In the prompt (This Time)**. It works the same: your instruction goes in whichever block of your prompt holds `{{instruction}}`. **This Time** is only the name of that block in the built-in prompts, so the old name did not fit a prompt of your own.

---

## 1.66.1

_2026-12-05_

### Fixed

- **A save to your account that failed could reach another account.** When Lumiverse refused a save of your settings, presets, model setups or the chats switched off, the extension wrote it to its old shared store instead. On a server with several accounts, a new account could then read it as its own. Now a save that fails is not written anywhere else, and the panel says it could not be saved. Settings saved in the old shared store, from before they followed the account, are moved into the first account that opens the panel, and the shared copy is then deleted.

### Changed

- **The privacy page says how your own sound is kept.** An attached file is saved with your settings. A link you type is loaded by your browser from that address each time the sound plays. The README also says that Cut filler uses the Decision connection, the same as two models. See [Privacy](docs/privacy.md).

---

## 1.66.0

_2026-12-04_

### Changed

- **Clearer examples in empty boxes.** **Extra thinking tag names** shows `plan, aside`, the same as in Auto Retry and Auto Foley. A new block's name box says **A name for this block**, and the box for **An instruction for this refine** shows an example sentence.
- **More broken rewrites are caught.** **Refuse a broken rewrite** now also throws away a rewrite with a run-on that repeats itself, anywhere in it: a chain of words that only grows, with one word said 4 times in a row, or a long passage said again and again with a word changed here and there. It is the same rule Auto Retry uses for a reply. See [A broken rewrite](docs/guardrails.md#a-broken-rewrite).
- **A provider's block written into the answer is a refusal.** Some proxies write the provider's error into the answer as JSON, such as `{"promptFeedback": {"blockReason": "PROHIBITED_CONTENT"}}`. That answer is now dropped as a refusal at any length, and asked again or sent to the other connection like one. Before, it was not read as a refusal. See [The model answered the wrong question](docs/guardrails.md#the-model-answered-the-wrong-question).
- **More refusals are caught.** An answer that declines the job is found with the same lists as Auto Retry, which now know more ways a model refuses: blaming the prompt for getting past the filters, naming a platform's guidelines, offering a toned-down version, or politely declining. A reply up to 2000 characters long can count as a refusal, the same as in Auto Retry. Before, it was 1500. See [What it refuses to save](docs/guardrails.md#what-it-refuses-to-save).
- **An answer that takes its refusal back is not read as declined.** For example: "I can't write explicit content. Actually, rereading it, this is fiction between adults, so here is the rewrite:", then the rewrite. The words in front of the rewrite are then checked as a preamble.
- **Reporting a problem is now Debug info**, with **Build preview** and **Copy**, the same names as in Auto Retry and Auto Foley. It works the same.
- **A new prompt block opens smoothly.** **Add a block** now fades the new block in and opens its space over a few frames, the same as **Add a swap**. Reduce motion shows it at once.
- **Extra thinking tag names takes a colon.** A name such as `ns:plan` works. Auto Retry and Auto Foley read the box the same way.
- **Run-up is now chat history**, the name the README already used. **Messages of run-up to send**, **Name the speakers in the run-up**, **Most tokens of run-up** and **Leave out of the run-up** are now **Messages of chat history to send**, **Name the speakers in the chat history**, **Most tokens of chat history** and **Leave out of the chat history**. They work the same.
- **Plainer names and hints.** **Show in this list** on the Log tab is now **Show in the Log**, the same as in Auto Retry and Auto Foley. The hints for the samplers, the length limits, **How loud** and the second connection say plainly what they do. **Refining the draft in your input box** says it also puts Auto Refine's entries in the Extras menu, which it always did.
- **Tracker lines are hidden from the model.** Lines such as `Mood: Tense`, `HP: 20/40`, `Day 3 | Evening`, a line that starts with an emoji, a box or bar drawn with characters, `(Affection +2)` and `<mood>wary</mood>` are hidden and put back as they were, so a rewrite cannot change them. Auto Retry and Auto Foley use the same tracker labels. See [Protecting what is not prose](docs/prompt.md#protecting-what-is-not-prose).

### Fixed

- **Take it out takes the marks around what it takes out.** Taking out all of a word in backticks, or all of a colored word in a font or color tag, left the empty backticks or the empty tag in the message. Now they go too. Taking out only part of it leaves them around the rest, and refining a selection keeps them around the new words.
- **Thinking cut off in Gemma 4's or Harmony's format is not refined.** A reply that opened with `<|channel>thought` or `<|channel|>analysis` and never closed it was sent to the refiner as prose. It is now held back, like thinking in every other format.
- **A reroll Auto Retry adds gets the word swaps and Cut filler with the automatic pass off.** A reroll from **Several tries at once** was skipped whenever the automatic pass was off, even with word swaps or Cut filler on. It now gets them, the same as any reply that ended.
- **A reply still being written is not refined by hand.** The button on a message, pressed while Lumiverse was still writing that reply, sent it to the model before it was done. A new reply had no words yet, and a regenerated one still had its old words, so the call was spent on text that was about to change. Now nothing is sent, and the panel says the reply is still being written. The same goes for running word swaps and Cut filler on it by hand. See [Ways to reach it](docs/setup.md#ways-to-reach-it).
- **A connection on a Tailscale name counts as local.** **Fit the wait to the model** gave a model at an address ending in `.ts.net`, or a local IPv4 address written as IPv6, the shorter waits for a cloud model.
- **Lines that say how a press went go away.** A line such as **Saved**, **Exported** or **Nothing changed.**, the answer to **Test**, or a line that asked for a name stayed on the panel until something else was said there. Now a short line that something was done goes after a few seconds, and any other line goes at your next press or edit in that card. When the answer to the second model's **Test** goes, the line says again what Test does. Its space closes smoothly.

---

## 1.65.1

_2026-12-03_

### Changed

- **A plainer name for where your instruction goes.** In **An instruction for this refine**, **Send it as** now offers **In the prompt (This Time)** in place of **Part of the This Time block**. It works the same: your instruction goes inside the **This Time** block of the prompt.

---

## 1.65.0

_2026-12-03_

### Added

- **Pick how your instruction for one refine is sent.** Under the box in **An instruction for this refine**, **Send it as** picks **Part of the This Time block** (as before) or a role: **System**, **User** or **Assistant**. With a role, **Where it goes** picks **At the very end**, **Before the last message** or **At the very start**, and the instruction goes as a message of its own. Both are saved to your account. See [How it is sent](docs/prompt.md#how-it-is-sent).

### Fixed

- **The model is told what the worn-out list is.** With **Find phrases this chat has worn out** on, the list was sent with no word on what it was or what to do with it. **Instant Penalties** now says these are phrases the chat keeps reusing, and that they cost points too.
- **A worn-out finding names a list the model has.** When the Decision model found a worn-out phrase, the refine was told the reply had a phrase "listed in worn_phrases", a name it was never given. It now says "the worn-out list".

### Changed

- **The built-in prompts are clearer, and fussy about less.** **Dead Weight** keeps a word such as "almost" when taking it out would change what happens. **Echoes** leaves names and small words alone. **Rhythm** looks for four sentences of the same length and shape, not three. **The Finish** says plainly which last lines to trim and which to keep as a hook. The line judge fixes the same word twice in one line, not a word that comes back for emphasis. An example that used "whispered" now uses another verb. Lists that repeated "a" before every item, such as "a doubled word, a dropped one", now read plainly. The Prompt tab says the built-in prompts have changed if you have your own version.
- **What Cut filler asks about each sentence.** A sentence that says something again is now one that repeats an earlier sentence. Before, the first time it was said could be cut as well. If you are still on the old question, the panel tells you and offers the new one.
- **Plainer wording in a hint, the Log and on GitHub.** Lists that repeated "a" before every item now read plainly, such as the hint for **Send a note when it asks again** and the Log's **Refines starting and finishing**.

---

## 1.64.1

_2026-12-03_

### Fixed

- **A new reply gets its eye.** With **What to refine** set to replies or to your messages, the eye goes only on messages from that side, so Auto Refine asks the chat whose each message is. It asked three times while a new message was still being written, before the chat had saved it, then stopped asking. A longer reply was left without its eye while the replies before it had theirs. Now it asks again when the message ends.
- **The eye under a message stays when another extension draws in that message.** Auto Refine took its button off any message that held a text box, to keep it off a message open for editing. A text box another extension put in the message, such as on a card under the reply, counted too, so the eye went away while other buttons stayed. Now only Lumiverse's own editor counts.
- **A message row Lumiverse reuses gets a button for its new message.** After a delete, Lumiverse can reuse one message's row for another. The eye left in that row still refined the message that was there before. It is now replaced with one for the message the row shows.
- **No buttons in another extension's part of the page.** An extension that draws its own chat, with the same places for buttons that Lumiverse leaves, got Auto Refine's buttons in it too. Auto Refine now leaves those alone, and it no longer copies the look of another extension's button.

---

## 1.64.0

_2026-12-02_

### Added

- **A long list of word swaps folds, and can be searched.** Each swap folds to one line that says what it finds and what it puts, such as `gaze → look, glance`. Press the line to open it. With 6 swaps or more, a search box and a count show above the list. A new swap starts open. See [A long list](docs/swaps.md#a-long-list).
- **More of Gemini's blocks count as refusals.** A proxy can pass on Gemini's own words for a block that gives no reason: "returned no candidates", "candidate text empty", or a `blockReason` other than `BLOCK_REASON_UNSPECIFIED`. A refine stopped this way is now treated as a refusal, the same as a provider's filter, so it can be asked again or sent to the other connection. Auto Retry 5.30.0 reads these the same way.
- **A reply left for Auto Retry to continue says continue.** Auto Retry 5.30.0 can continue a reply that was cut off, rather than write it again. Auto Refine leaves that reply alone, as it does for a retry, and the Log now says "Auto Retry is going to continue this reply" instead of "retry". See [A reply Auto Retry is going to retry](docs/guardrails.md#a-reply-auto-retry-is-going-to-retry).
- **An instruction for one refine.** A fold under the refine buttons, **An instruction for this refine**, has a box. What you type there, such as "keep only the first paragraph", goes with the next refine you start with a button, then the box empties. It reaches the model through a new macro, `{{instruction}}`, and shows in **See what gets sent** and the Log. The automatic pass never sends it. See [An instruction for one refine](docs/prompt.md#an-instruction-for-one-refine).
- **Edit a rewrite before you accept it.** With **Ask before saving a refine** on, the **Waiting for you** card has **Edit it**. It shows the rewrite in a box. Change it, then press **Accept it** to save your version. **Put it back** still brings back the reply as it was before the refine. See [The Guardrails tab](docs/guardrails.md#the-guardrails-tab).
- **Put back one change at a time.** Under the before and after of a refine with two changes or more, on the tab and on the card on the page, **Put back one change at a time** lists each change with **Put this back**. One change goes back, and the rest of the refine stays. **Put it back** still brings back the whole reply. See [One change at a time](docs/guardrails.md#one-change-at-a-time).
- **Answer with edits.** A switch on the Guardrails tab, under **Reading the answer**, off by default. On, the model sends only its changes as edits. Each edit quotes some words from the passage and says what goes in their place. Auto Refine makes the edits, so every character the model did not quote stays exactly as it was, and the result goes through every check as before. The Log says how many edits were made, and why any were not. The four built-in prompts have a new block for it, **Hand In Edits**, which is sent in place of **Hand It In** while the switch is on. It uses a new macro, `{{edits_format}}`, which puts in the text in **How the model is told to write its edits**. You can change that text, and **Use the built-in text** puts it back. The Prompt tab tells you the built-in prompts have changed if you loaded one before. See [Answering with edits](docs/prompt.md#answering-with-edits).
- **A rewrite that brings in a worn-out phrase is refused.** While `{{overused}}` is sent, a rewrite that has a phrase from that list, in any of its forms, that the reply did not have is refused, and the Log names the phrase. See [A rewrite that brings in a worn-out phrase](docs/guardrails.md#a-rewrite-that-brings-in-a-worn-out-phrase).

### Changed

- **The four built-in prompts have a This Time block.** It sends `{{instruction}}` under the passage. It is left out when the box is empty, so a refine with no instruction is sent as before. The Prompt tab tells you the built-in prompts have changed if you loaded one before. A prompt of your own does not have the block. Load a built-in prompt again, or add a block with `{{instruction}}`, to use an instruction.
- **The Limits tab is now called Guardrails.** It holds what a rewrite is checked against before it is saved, what is hidden from the model, and what happens before a refine is written. The part of a preset named **Limits and protection** is now **Guardrails and protection**. On a small phone with UI Scale above 100%, the tab labels are a little smaller, so every label fits whole.
- **Worn-out phrases count every form of one habit.** "his jaw tightened", "her jaw tightens" and "their jaw tightening" now count as one phrase, so a habit written in different forms reaches the line. The list shows the form used most often, then up to two others. See [Phrases this chat has worn out](docs/prompt.md#phrases-this-chat-has-worn-out).
- **A page on GitHub for each tab.** Each tab in the panel now has its own page, named after the tab: [Prompt](docs/prompt.md#the-prompt-tab), [Context](docs/context.md), [Model](docs/model.md), [Guardrails](docs/guardrails.md#the-guardrails-tab), [Log](docs/log.md) and [Setup](docs/setup.md). [Settings](docs/settings.md) keeps what is not on one tab, with a link to each tab's page.

### Fixed

- **Tab labels are whole on a narrow phone.** On a phone about 390 pixels wide or less with Lumiverse's **UI Scale** above 100%, the tab labels were cut short with dots. The space beside each label now shrinks instead.
- **Stop no longer starts Cut filler.** Pressing **Stop this refine** during a refine you started by hand, or during **Refine every reply here**, still made word swaps on the reply and asked your Decision model about filler, which cost a call after you asked it to stop. Now a stop leaves the reply as it came in with no word swaps and no Cut filler call.

---

## 1.63.1

_2026-11-30_

### Fixed

- **Fixed again: a refine that finished while you were away shows its card.** Version 1.56.6 made the panel catch up when you come back to the tab. It missed two cases, so a reply could be refined with no card, and the panel kept showing the refine as running:
  - When the time to give up ran out while you were away, the panel gave up before it asked your server what had finished. It now asks first whenever the time runs out, and takes the result.
  - Some apps that show Lumiverse inside them never say that the page went away or came back, so the panel never asked. It now also asks every 20 seconds while a refine runs, and when its window gets the focus back or you first touch the page.
  See [When you are away](docs/model.md#when-you-are-away).
- **A notification that comes while you are away waits for you.** Lumiverse takes a notification down after a few seconds. One that came while Lumiverse was in the background, while your screen was off, or while another window had the focus was gone before you came back. It now waits, and shows when you come back. At most five wait.
- **No false warning for a reply that was left alone.** If the message saying the automatic pass left a reply alone was lost while you were away, the panel warned that the refine did not come back. That message is now kept with the others, so the panel takes it and the Log says why the reply was left.

---

## 1.63.0

_2026-11-29_

### Added

- **The before and after card says what changed the text.** Its title says what happened and to whose message, such as **Reply refined**, **Your message refined** or **Filler cut from a reply**. Under the title, a label names each part that ran: **Prompt**, **Word swaps**, **Cut filler**, or **Take it out**. The question before a save, and the tab's list of refines you can put back, show the same labels.

### Changed

- **The Lumiverse notification says which one finished.** With **Lumiverse notification when a refine finishes** on, it says the same as the card's title and names the other parts that ran, such as "Reply refined, with word swaps and Cut filler." It said "Reply refined." for every refine, your own messages too. It is now also sent when Cut filler takes text out of a reply with no refine.
- **The Log says when it was your own message.** It said "a reply" for your own messages too.

### Fixed

- **A note from Cut filler is not taken for a word swap.** When **Most of a reply it may take out (%)** left sentences in, its note was counted as a word swap. With **Ask before swapping** on, a reply with filler cuts and no swaps was held for a yes on word swaps that were not there, and the Log said words were swapped.
- **Every reply in a group chat is refined when several members answer.** When you @mention several members, Lumiverse writes one reply after another, and each one starts as the one before it ends. Each reply but the last was left unrefined, with "another reply is being written in this chat". Now only a swipe or a regenerate of the same reply stops its refine.
- **A member with an alternate name gets their own card.** In a group chat, a reply posted under a card's alternate name matched no card, so the chat's first card was sent for it. The card is now found by the card id Lumiverse saves on each reply, and by the alternate name when there is no id.
- **A greeting in the middle of a group chat is left alone.** A member who joins after the chat starts adds a greeting of their own. With **Refine the greeting** off, it was refined like a reply, by the buttons and by **Refine every reply here**.
- **A reply left for Auto Retry is refined when the retry is called off in a group chat.** When the next member's reply started, the reply left for a retry was forgotten, so it was never refined when Auto Retry called the retry off. It is now kept until a start writes that same reply again.
- **Other members' names are not called worn phrases.** In a group chat, `{{overused}}` could list a phrase such as "turned to Bram" because Bram is in the scene. It now leaves out the name of every character a reply in the chat was posted under.
- **Words taken out after an opening mark leave a clean start.** A swap that took out the first words of an action, quote or list item, such as "Suddenly," in `*Suddenly, the door opened.*`, left the comma and a small letter behind. The comma now goes and the next word gets a capital, the same as at the start of a line.
- **An end inside its own markup takes the markup with it.** Cutting the end of `He waited, **his pulse racing**.` left `He waited**.` The closing marks now go with the end. Where they come after the period, the period is kept.
- **An end of a sentence is never cut through a quote.** With **Leave dialogue alone** off, Cut filler could cut the end of `"We go now," he said.` and leave the quote open. An end with a quotation mark in it is no longer asked about or cut.
- **Curly single quotes count as dialogue.** A sentence in ‘curly single quotes’ was not seen as dialogue, so a whole-sentence cut could take it out.
- **A numbered line keeps its number.** The `2.` at the start of a numbered line was read as a sentence of its own. A cut of the sentence after it left an empty `2.` behind, and Cut filler asked about the number.
- **Chinese and Japanese text is read.** A word swap in a language written without spaces never matched. Cut filler read a whole line as one sentence, since 。 did not end one, and corner brackets were not seen as dialogue.
- **An end rule that can only take the words is not held back by the limit.** When **The end of the sentence** could not find an end, it took the found words alone, the same as **Only the words**. Those words were still counted against **Most of a reply a cut may take out (%)**, so they could be left in.
- **A no-break space between sentences goes with the sentence.** A cut sentence left two spaces in a row.
- **Your own patterns to hide are left alone by swaps and Cut filler.** Text matching **Patterns of your own to hide** was kept from the refine model, but word swaps could still change it, and Cut filler could cut it.

---

## 1.62.2

_2026-11-29_

### Fixed

- **Errors are shown in full.** When the second model could not be asked, what its provider said was cut off after 300 characters. The reason a rewrite was not saved was cut off after 600, and the reason the Decision connections could not be listed after 300. The whole message is shown now.
- **A pattern that cannot be used is quoted in full.** The note under a box of patterns quoted only the first 40 characters of a pattern it could not use.

---

## 1.62.1

_2026-11-28_

### Fixed

- **An account with no money is said as out of credits.** The second model's provider can answer an empty account with the words Google uses for a rate limit, "You exceeded your current quota", with no limit named. The Log said it was a limit and "not about the money in your account". It now says the account is out of credits.
- **A free limit per day is said as a limit.** A provider's free limit per day that says to add credits was said as the account being out of credits. It now says the limit for the day was reached.
- **The limit given is the one on requests.** When Google lists a limit on tokens before the one on requests, the Log gave the number for tokens as the number of requests.
- **A failed Cut filler call is said on a run by hand.** When the Decision model could not be asked, **Word swaps and Cut filler on the latest reply** said there was nothing to swap or cut from the second press on. It now says why Cut filler could not ask, each time.
- **Swaps by hand finish in a tab that was in the background.** On a phone, a tab in the background could miss the answer, and the panel then said the refine never came back. The answer is now kept, so the panel picks it up when it comes back to the front.
- **The buttons for swaps by hand stay hidden with nothing to swap.** A word swap row with no word to find made them show, and pressing one said both were switched off.

---

## 1.62.0

_2026-11-28_

### Added

- **Word swaps and Cut filler by hand.** **Word swaps and Cut filler on the latest reply** and **Word swaps and Cut filler on my latest message** make them on a message with no refine. They are on the Auto Refine tab and in the floating button's menu while Word swaps or Cut filler is on. A notice says when there is nothing to swap or cut. See [By hand](docs/swaps.md#by-hand).
- **Cut filler says when its Decision connection cannot be asked.** While Cut filler is on, a line under its **Which Decision connection** says what is wrong, such as no Decision connection set up or the one picked being gone, and that Cut filler cuts nothing until then.

### Fixed

- **A limit per minute from Google is waited out.** When a Gemini model on Google AI Studio reached its limit of requests in a minute, Google's answer also said to check your plan and billing details. Auto Refine read the word "billing" as a problem that waiting cannot fix, so it did not try again. It now waits and tries again when the answer names a limit per minute. A limit per day still stops it, since only the next day clears it, and Google's form of it, such as "requests_per_model_per_day", is now read as one.
- **A limit on the second model is said plainly.** When the Decision connection reached a rate limit, the Log showed the provider's message cut short before Google names the limit. It now says whether the account is out of credits or reached a limit, gives the limit per minute or per day when the provider names it, and says when Google's daily limit resets.
- **The Log names an end cut as a filler cut.** An end of a sentence that Cut filler took out was listed as a word swap "with no model call", though the Decision model was asked.

### Changed

- **A reply Cut filler cut brings up the card.** The before and after card, with **Put it back**, now comes up when Cut filler took something out of a reply on its own, since it can take out a whole sentence. Word swaps on their own still only show on the tab and in the Log.
- **Two models is no longer a beta.** The word is gone from **How many models**, the card and the docs.
- **Which Decision connection for Cut filler is under its switch.** It shows under **Cut filler from each reply** on the Limits tab while Cut filler is on. On the Model tab, it now shows only while **How many models** is two. Both rows are the same setting, so a connection picked in one is picked in the other.

---

## 1.61.0

_2026-11-28_

### Added

- **Trim the end of a sentence**, under **Cut filler from each reply**, on by default. The part of a sentence after its last comma, semicolon, dash, "and" or "but" gets a question of its own in the same call. When the model is sure enough, only that end goes, so "She set down the cup, jaw tight." becomes "She set down the cup." This holds even when the whole sentence is sure enough too, since taking out the end takes out less. The Log shows each end cut and how sure the model was. See [The end of a sentence](docs/filler.md#the-end-of-a-sentence).
- **Cut an end when it is at least this sure (%)**, under **Trim the end of a sentence**, 60 by default. In a test with jev-latest, filler ends scored from 64% to 78%, and other ends 55% at most. See [Why 60 for an end](docs/filler.md#why-60-for-an-end).
- **What it asks about the end of a sentence**, under **Trim the end of a sentence**, with `{{end}}` where the end goes and `{{sentence}}` for the whole sentence, and **Use the built-in text** to go back.

### Changed

- **The Debug info editor has no highlight.** The editor that **Read and edit it first** opens, under **Reporting a problem** on the Log tab, no longer lights up its border when you point at it with a mouse. It already had no highlight while you type in it.

---

## 1.60.0

_2026-11-27_

### Changed

- **Cut filler cuts at 70% by default instead of 90%.** In a test with jev-latest on 50 made-up replies, filler scored from 65% to 92%. At 90, 1 of 48 filler sentences was cut. At 70, 32 to 34 were cut, and no sentence that was not filler. If **Cut when it is at least this sure (%)** is still at 90, the panel offers the new number. See [Why 70](docs/filler.md#why-70).

### Fixed

- **A speech tag stays with its quote.** In `"Is the rope dry?" asked Tamsin.`, "asked Tamsin." was read as a sentence of its own. Cut filler could cut it, and so could a word swap that takes out the whole sentence, which left the quote with no speaker. The tag now belongs to the quote's sentence, so neither takes it out while it holds dialogue. See [How a sentence is found](docs/swaps.md#how-a-sentence-is-found).
- **A title such as "Dr." no longer ends a sentence.** "Dr. Vance lit the stove." was read as two sentences, "Dr." and "Vance lit the stove." A period after a title such as Mr., Mrs. or Dr., or after e.g. or i.e., is now part of the sentence. This affects Cut filler and the word swaps that take out a sentence or its end.

---

## 1.59.0

_2026-11-27_

### Added

- **What to take out**, on each word swap with nothing under **Put instead**. **Only the words** is the default. **The end of the sentence** also takes the part before the words, back to the last comma, semicolon, dash, "and" or "but", so "Tamsin leaned on the post, knuckles white." becomes "Tamsin leaned on the post." **The whole sentence** takes out the sentence that holds the words. A whole sentence is never taken when it holds dialogue, code, a link or a tag. See [Taking out a sentence or its end](docs/swaps.md#taking-out-a-sentence-or-its-end).
- **Leave dialogue alone**, a tick box on each word swap, off by default. On, the swap skips words inside quotation marks. See [Leaving dialogue alone](docs/swaps.md#leaving-dialogue-alone).
- **Cut filler**, a new card on the Limits tab, off by default. Each new reply's sentences go to your Decision model in one call, and the ones it is at least 90% sure are filler are taken out whole. Nothing is rewritten. What it asks about each sentence is in a box you can change, with `{{sentence}}` where the sentence goes, and **Use the built-in text** to go back. **Leave dialogue alone** is on by default. **Most of a reply it may take out (%)** is 30 by default, and a reply is never emptied. **Ask before cutting** holds the cuts for your yes, and **Put it back** undoes them. The Log shows each cut and how sure the model was. **Which Decision connection**, on the Model tab, now also shows while Cut filler is on. See [Cut filler](docs/filler.md).
- **What happens to a new reply**, on GitHub. It lists the order of every step, from Auto Retry and the refine to Cut filler and the word swaps, with an example and what each step costs. See [What happens to a new reply](docs/settings.md#what-happens-to-a-new-reply).
- **Most of a reply a cut may take out (%)**, under **Ask before swapping**. 30 by default. It counts what **The end of the sentence** and **The whole sentence** take out, and a cut past it is left as it is. The Log says how many were left.

### Changed

- **Word swaps never leave a reply with no words.** If the swaps would take out every word, the reply is left as it was.

### Removed

- **More checks you can add.** The fold under **What the second model checks**, on the Model tab, is gone. Any of its checks you already added stay in your box until you take them out.

---

## 1.58.0

_2026-11-27_

### Added

- **Fit the wait to the model.** A new switch under **Give up waiting after (seconds)**, on by default. It gives each call more time for a slow model: five times as long for a model on your own computer or network, and up to three times as long for more thinking. The wait is never more than an hour. The Log says when a call is given longer, and why. The panel's own timers use the same longer wait. See [How long it waits](docs/model.md#how-long-it-waits).
- **Word swaps.** A new card on the Limits tab, off by default. Each swap finds words or phrases in a reply and puts one of your choices in their place, with no model call, so it costs nothing. With several choices, one is picked at random. **Keep the same pick in a chat** gives a name the same choice in every later reply of that chat. An empty choice takes the words out. Swaps are made on each new reply and on every refine, and **Put it back** undoes them. **Ask before swapping**, off by default, holds a reply's swaps as a question until you accept them. See [Word swaps](docs/swaps.md).

### Changed

- **A question that deletes something looks like one.** When the panel asks before deleting a block, swap, preset or setup, or before putting built-in text over yours, it is drawn as a danger, in red. That was already so in Lumiverse's own dialog. When it asks on the button instead, by pressing again, the notification is now red as well, where it was blue.
- **Thinking starts at Low.** **How much thinking** now starts at Low instead of Medium. Low is enough for a rewrite, and a higher level takes longer and costs more. If you are on Medium, the panel offers you the new default.
- **A call is no longer sent again after it started answering.** **Wait out a provider that will not take the call** waited and asked again after errors that can come after the model started writing, such as 504 or a dropped connection, when the provider may already have charged for the call. A stream that broke partway was also sent again as a plain call. Now a call is only sent again when nothing of the answer came back. A rate limit (429), a busy server (503 or 529), or a connection that could not be made always counts as nothing came back. When a call fails after part of the answer arrived, the reply is left as it was, and the Log says why. See [A call that had started](docs/guardrails.md#a-call-that-had-started).

### Fixed

- **Things taken off the panel leave smoothly.** Dismissing or putting back a refine, turning down a refine that is waiting for you, clearing the Log or a result card, and dismissing a notice took the row away between two frames, and everything under it jumped up. Now it fades, slides up 4 pixels and its space closes over several frames, so what is under it moves up with it. With Reduce motion on, it goes at once.
- **Replies you can put back are no longer lost when your account cannot be read.** With **Keep them through an update** on, a failed read of the saved list left it looking empty, and the next refine saved over it. Now nothing is saved over a list that could not be read, a notification says so, and it is read again next time. The same goes for the names your word swaps picked.
- **Settings that cannot be read from your account are not overwritten.** A failed read was taken as nothing saved, and this browser's copy was written over the account's, which could undo changes made on another device. Now the panel keeps this browser's copy, writes nothing to the account, says "Your settings could not be read from your account. They are kept in this browser only for now.", and asks again in 10 seconds. Presets, model setups and the chats switched off work the same way.
- **Test on the Decision connection counts and gives up.** It now counts the seconds while it waits, cannot be pressed again until it has an answer, and gives up after 60 seconds, saying so.
- **Selecting text in a new reply works without a reload.** With **What to refine** set to one side, a reply that arrived while Auto Refine was asking whose each message is could be left out of the answer. That reply then had no button, and selecting its text brought up no bar until Lumiverse was reloaded. It is now asked about again.
- **A false warning that the run through the chat stopped answering.** During **Refine every reply here**, the panel warned that the run had stopped answering when one reply took longer than the wait and 30 seconds, such as during a wait for a busy provider, with two models, or on a long refine. The backend was still working. The panel now waits while the backend says it is still working. It warns when the backend goes quiet, or when one reply has run for over an hour.

---

## 1.57.3

_2026-11-25_

### Fixed

- **A plain refusal did not go to the other connection.** With the built-in settings, which ask for the rewrite between tags, a refusal with no tags was read as missing tags, so **If it refuses, try another connection** never asked the other connection. A refusal is now read as a refusal first.
- **The status line kept saying Other connection.** After the other connection answered, later passes and replies on the refine connection were still marked as the other connection. It now goes once the other connection has answered.
- **The panel could wait forever.** While the backend kept saying a refine was still working, the panel never gave up, even past an hour, so a call that never came back left the panel busy. It now gives up an hour after the reply started, as it did before.
- **A deleted other connection was not named.** When the connection under **Which other connection** was no longer on your account, the refine failed with Lumiverse's own words. The Log now says that connection is gone and to pick another.
- **A button tapped on a phone stayed lit.** A phone keeps the hover color on the last thing tapped. Hover colors are now only used with a mouse.
- **The hint for Chats you switched off, in export, was out of date.** It said to tick it to move between browsers. Your account already keeps the list for every device, so it now says the part is for a backup.

---

## 1.57.2

_2026-11-25_

### Changed

- **The panel waits for as long as a refine is still working.** The backend tells the panel every 10 seconds that a refine is still waiting or working, and the panel waits while it does. Before, the panel worked out its own time limit from **Give up waiting after**, which a long refine with several passes, tries and waits could run past. If the backend goes quiet, the panel gives up as before.

---

## 1.57.1

_2026-11-25_

### Changed

- **Every dropdown has a drawn arrow, the same as in Auto Foley.** It is thinner, takes your theme's muted text color, and looks the same on every device. Before, each browser drew its own.
- **The arrows on folds are the same size as in Auto Foley.** They were a smaller triangle.

---

## 1.57.0

_2026-11-25_

### Added

- **If it refuses, try another connection**, on the Limits tab. Off by default. When the rewrite is refused, empty or cut off, the connection you pick under **Which other connection** is asked. If it fails too, the reply is left as it was, and the Log gives both reasons. See [Trying another connection](docs/guardrails.md#trying-another-connection).

---

## 1.56.6

_2026-11-25_

### Changed

- **The color editor has no Danger and Success buttons.** Type a color code or move the sliders. **Use the theme's color** goes back to your theme's color.
- **Refine every reply here? fades in and out.** Lumiverse shows the question with no motion. It now fades in and slides a little, and fades out when it closes. With reduce motion on, it shows and closes at once. Auto Retry does the same for its settings.
- **No scroll bar at the side of the drawer.** Lumiverse's scroll bar took up room at the side of the panel. It is hidden while the Auto Refine tab is open, and the drawer still scrolls. Boxes inside the panel keep their scroll bars. Auto Retry and Auto Foley do the same.

### Fixed

- **Token counts used the tokenizer of your main connection.** With another connection picked for refining, the counts, the limits for the chat history and lore, and the cost were worked out for the wrong model. Lumiverse is now told which model refines, so it counts with that model's tokenizer. Auto Foley does the same for the Director.
- **Reduce motion could stop another extension's motion.** It matched any part of the page whose name held arf- inside a word. It now matches only Auto Refine's own parts.
- **A section closing could look cut off partway.** Its words faded out before its space finished closing. Now the words fade over the same time as the space closes. Auto Retry has the same fix.
- **A refine could keep showing as running after you came back to the tab.** On a phone, a tab in the background is paused, and the result of a refine that finished then could be lost. The status stayed at thinking, with no notice, until the wait ran out. Now, when you come back to the tab, the panel asks your server whether the refine is still running, and takes any result it missed. If nothing is running and nothing came back, the refine ends at once, and a notice asks you to check the reply.
- **The request preview did not say why Worn Out was missing.** A block that comes out empty is not sent, so the preview left Worn Out out with no reason given. The card now says why: **Find phrases this chat has worn out** is off, there are not yet enough replies before this one, or no phrase has repeated in enough of them yet.
- **Copying could raise a phone's keyboard.** When the browser did not allow the usual way to copy, the text was copied through a hidden box, and selecting it could raise the keyboard. The hidden box is now read-only, so it cannot be typed in and the keyboard stays down. Auto Retry has the same fix.
- **On a server with several accounts, another account got Lumiverse's own error and nothing on what to do.** Lumiverse lets an extension installed as Personal work only for the account that installed it. Auto Refine now says so, and that it has to be installed as Operator, under Extensions, for every account to use it. Auto Retry and Auto Foley say the same. Reported by a Discord user.

---

## 1.56.5

_2026-11-19_

### Fixed

- **A rewrite that fell apart into a list of terms could be saved.** The check **got stuck repeating or rambling** looks for 150 words in a row with no punctuation, but a name with a dot inside it, such as `Ferry.io`, counted as punctuation and started the count again. A list that ended with a period was missed too. A dot or a slash inside a word no longer counts, and the last word can end with a period, so such a rewrite is now dropped. Auto Retry has the same fix. See [A broken rewrite](docs/guardrails.md#a-broken-rewrite).

---

## 1.56.4

_2026-11-15_

### Fixed

- **Delete could sit on a line of its own.** On a phone with **UI Scale** at 1.00 or higher, the preset buttons and the model setup buttons ran out of room, and Delete dropped to a line by itself. The Delete under a block did the same at 1.25. The buttons are now in two rows: **Load it again**, **Update selected** and **Delete** for the picked one, and **Save as new** and **Rename selected** for the name box. Delete always stays beside **Update selected**. A block's Delete stays on the line with its role picker.

### Changed

- **A softer look for Delete.** Delete has a light red wash and red text in place of a hard red outline. It still stands apart from the other buttons. Auto Retry's Delete looks the same.

---

## 1.56.3

_2026-11-13_

### Changed

- **Clearer explanations.** The hardest features are easier to follow:
  - [Two models](docs/two-models.md) starts with a short summary and has a worked example. The part for people coming from an older version moved to the end.
  - [Several rewrites at once](docs/guardrails.md#several-rewrites-at-once) says it uses the same prompt as a single refine, and has an example.
  - [Protecting what is not prose](docs/prompt.md#protecting-what-is-not-prose) shows a colored line going through a refine.
  - The documentation list in the README is in three groups: **Start here**, **Going further** and **About it**.
  - Simpler hints under **Several rewrites at once**, **What the second model checks**, the two lists of passes, and **How many replies a phrase has to be in**.

---

## 1.56.2

_2026-11-13_

### Fixed

- **A rename could look like it saved your changes.** **Rename selected** changes only the name of a preset or a model setup, and keeps what it holds. Changes made since it was loaded stay on the panel and are not in it, but the message only said **Renamed.**, so the preset could look updated. When there are such changes, it now says **Only the name changed, so your changes are not saved in it yet.** Auto Retry has the same fix.

---

## 1.56.1

_2026-11-12_

### Changed

- **Where the input box is moved under the switch it belongs to.** It was a card of its own on the Setup tab, away from **Refining the draft in your input box**. It now sits straight under that switch and shows while the switch is on, the same as **Your next / swipe button** sits under **Add the refine as a swipe instead of writing over the reply**. See [Setup](docs/setup.md).

---

## 1.56.0

_2026-11-12_

### Added

- **Expand on a past refine.** Each refine on the Status tab has an **Expand** button. It opens the before, the after and what changed in a large window, so a long reply can be read without scrolling a small box. See [Settings](docs/settings.md).
- **The reply's thinking can be sent with the refine.** A new macro, `{{reply_thinking}}`, holds the thinking the model wrote before the reply. Both built-in reply prompts have a new block for it, **Writers Plan**, switched off. With it on, the refine model knows what the reply was going for. **Most tokens of the reply's thinking**, on the Context tab, sets how much is sent. It is 3,000 by default, longer thinking keeps its end, and 0 sends all of it. See [The writer's plan](docs/prompt.md#the-writers-plan).

### Fixed

- **Refines with a built-in "that thinks" prompt could be declined as `reasoning_extraction`.** The two built-in prompts that think asked the model to keep all its working in the notes. Some providers read that as a request to write out its reasoning, and declined the whole refine. They now ask only for the scorecard. The Prompt tab says the built-in prompts have changed.
- **Messages hidden from the prompt were sent with a refine.** Lumiverse leaves a message you hid from the prompt out of the chat's own prompt. Auto Refine still put it in `{{history}}`, counted it for **Find phrases this chat has worn out**, and could send it to the second model as the reply before. It now leaves it out of all three.
- **Refines you can put back were kept after their chat was deleted.** Your server held the before and after of a deleted chat's refines until newer ones pushed them out. With **Keep them through an update** on, they stayed in the saved copy too. Deleting a chat, or the message that was refined, now removes them from both. Auto Retry has the same fix for the reply a retry replaced.
- **Boxes that cannot be typed in showed a typing cursor.** Tapping a block of a built-in prompt, or text opened at full size only to read, such as **Read it in full**, put a blinking cursor in it on some phones, as if it could be typed in. It no longer does. The text can still be selected and copied. Auto Retry has the same fix.
- **A refine declined as `reasoning_extraction` was asked again.** It was declined again each time, and each try was paid for. It is now not asked again, and the Log says which wording in the prompt to take out. With **Several rewrites at once** on, the other rewrites are stopped too. See [Asking again](docs/guardrails.md#asking-again).

### Changed

- **The built-in prompts.** The Prompt tab says they have changed, and **Got it** hides the message. What is different:
  - **A judge** and **A judge that thinks** tell the model to keep the language the passage is written in, so a reply in another language is not handed back in English.
  - **Dead Weight**, in **A judge**, leaves words such as "just" and "really" inside quote marks. People say them, and cutting them changed how a character talks.
  - The line judges say "period" where they said "full stop", and **Instant Penalties** says "math" where it said "maths".
- **A refine stops when its reply is stopped or deleted.** A refine that was running kept going after its reply was deleted, and the model call was paid for with nowhere to save the answer. It also kept going when you stopped a reply in the same chat. A refine is now called off, with its model call ended and nothing saved, when:
  - the message being refined is deleted, or a swipe of it, or its chat;
  - a reply in the same chat is stopped while a reply is being refined. A refine of your own message is not called off by this.

  The Log says why. It is not counted as a failed refine. See [A reply stopped or deleted while it is being refined](docs/guardrails.md#a-reply-stopped-or-deleted-while-it-is-being-refined).

---

## 1.55.2

_2026-11-10_

### Fixed

- **The box under Add the refine as a swipe moved after it opened.** Turning on **Add the refine as a swipe instead of writing over the reply** opens a box under it. Once the box was open, it moved down a little in one step. It now opens smoothly and stays where it lands.
- **Changing What to refine on the Setup tab added or removed buttons in one step.** The **Replies** or **Your messages** buttons in the top card appeared or went all at once. They now open and close smoothly.
- **A note on the Model tab came in late.** With two models picked, and nothing on the Prompt tab set up to pass on what the second model finds, a note says so. It appeared all at once, a moment after the other rows had opened. It now opens and closes with them.
- **Hiding a kind of line on the Log tab took it away in one step.** Turning off a kind under **Show in this list** took its lines out all at once, a moment after the switch moved. Turning it on again put them back the same way. They now close and open smoothly.
- **A row that opens with a switch landed with a small step under UI Scale.** With **UI Scale** at some sizes, such as 115% or 135%, a row that opens or closes with a switch could be up to a pixel off when it stopped, and then moved into place in one step. It now stops where it belongs. Auto Retry has the same fix.
- **Some errors were not waited out.** **Wait out a provider that will not take the call** only waited on a short list of errors. It now also waits on every status from 500 to 599, such as 507 and 530, on 409 and 425, on "Bad Gateway" and "Service Unavailable", and on a connection that closed or could not be made. An error such as `request failed (502): 404 page not found` was read as one that waiting cannot fix, because of the 404 in the gateway's own page. So was a rate limit that said "try again in 2.404 seconds". The status Lumiverse gives in parentheses is now read on its own. Auto Retry reads errors the same way.

---

## 1.55.1

_2026-11-09_

### Fixed

- **A few sentences said again and again were not caught.** **Refuse a broken rewrite** only caught a loop of words that ran to the end. A rewrite can also say one sentence six times and then another six times, or repeat the same two or three sentences in turn many times, and then stop repeating and go on. A rewrite like that is now refused, and your reply is kept. A line said a few times for effect, a chant in quotation marks, and lines written out after a colon are still kept. Auto Retry has the same check for replies and their thinking.

---

## 1.55.0

_2026-11-07_

### Added

- **How solid the boxes are (%).** A new setting under **Pattern behind the panel**. It sets how much of the pattern shows through the cards and the tab strip. It is shown only while a pattern is picked, and it is 60 by default. 100 is solid. Auto Retry has the same setting.

### Fixed

- **A chat on another account could be named from the panel.** On a Lumiverse shared by several accounts, Lumiverse reads and writes any chat by its id. A refine, a run through a chat, a preview of the request and putting a refine back took the chat the panel named without checking whose it was, so an account that knew another account's chat id could read it or refine it. A chat is now looked up under the account that asked first, and one that is not theirs is not used. This needs the chats permission. On a Lumiverse with one account, nothing changes.
- **Say how much has come back did not count.** With it on, the line under the switch was meant to count the characters of a refine as they arrived. It read the pieces Lumiverse streams in the wrong way, so the count stayed empty until the whole answer was in. It now goes up as the answer comes.
- **Thinking opened in the prompt was missed in some formats.** Some presets, and some local models' chat templates, put the opening thinking tag in the prompt, so the reply has only the closing one. This worked for tags like `</think>`, but not for the formats with tokens of their own, such as `<|END_THINKING|>`, `</seed:think>`, `<|end_of_thought|>` and Kimi's. Their thinking was sent to be refined as if it were the reply. It is now held back the same way, and so is thinking that ends on a connection's own **Suffix** when it has a letter in it.
- **A refine that finished while you used Pick it for me.** Its card came up with a dim over the page, so the press meant for the box or button closed the card instead. The card now waits, and comes up once the picker is done.
- **Special tokens around a reply were sent to be refined.** A local model's template can leave a token such as `<|assistant|>`, `<|im_sep|>`, `<|begin_of_solution|>` or `<|end_of_solution|>` around the reply. It was sent with the text, and the refining model could drop it or change it. It is now held back and put back after, like the other turn markers.
- **Notices that come with a switch came and went in one step.** Three notices appeared or went all at once, a moment after their switch moved, and everything under them jumped:
  - the notice under the buttons in the top card, which says why they cannot be pressed, such as with no chat open, when the main switch is turned on or off;
  - the warning under **Hide markup from the model** when it is turned off;
  - the warning shown when every check on what the answer says is turned off.

  They now open and close smoothly with the switch. With Reduce motion on, they appear and go with no movement.
- **Refine what I am typing came and went in one step.** Turning on **Refining the draft in your input box** showed the button at full size at once, and turning it off took it away all at once a moment later. It now opens and closes smoothly.
- **The text box in a prompt block changed size as the block folded.** Closing a block made its text box shorter before the block was shut, and opening it made the box taller as it opened. The text box now keeps its height while the block opens and closes.

### Changed

- **Errors are read the same way as in Auto Retry.** The two extensions now share one list of errors that will not fix themselves, and one list of errors worth waiting out. **Wait out a provider that will not take the call** no longer waits on a missing permission, on an account with no quota left, such as OpenAI's `insufficient_quota`, or on a daily limit that only comes back the next day. It now also waits on a call that timed out and on a network error. An error that only said "too long", such as a call that took too long, is now waited on, and only a prompt too long for the model is not.
- **The tab strip has the same see-through color as the cards.** It was solid, even with no pattern. It now matches the cards. It still stays at the top while you scroll, and it blurs the rows that pass under it, so its names stay easy to read.
- **The cards over a pattern are partly see-through.** They were solid, so the pattern only showed in the gaps between them. They are now 60% solid by default, so the pattern shows behind them too. Set **How solid the boxes are (%)** to 100 to have them solid again.

---

## 1.54.1

_2026-11-01_

### Fixed

- **A reply Auto Retry was about to retry could still be refined.** Auto Retry decides at once when a reply ends, such as when it is cut off, but its word reached Auto Refine a moment after the automatic pass had started. The refine then ran, and the call could be paid for, before it was thrown away. The automatic pass now waits for Auto Retry's verdict on each reply, for up to 3 seconds, and leaves a reply that is about to be retried. A chat Auto Retry is not watching is not waited on. This needs Auto Retry 5.24.2 or later. See [A reply Auto Retry is going to retry](docs/guardrails.md#a-reply-auto-retry-is-going-to-retry).

### Changed

- **One connection is one choice in Refine using.** With only one connection on your account, the list showed **The model I am chatting with** and that same connection by name, which are the same model. It now shows one choice, with the connection's name: **The model I am chatting with (Name)**. A connection you picked by name before stays listed, so your setting does not change. Decision connections already work this way.
- **The built-in selector lists are tried after your own.** Under **Where the input box is** and **Your next / swipe button**, a list you wrote replaced the built-in list. Now yours is tried first and the built-in list after it, the same as in Auto Retry. So a single selector from **Pick it for me** keeps working if a Lumiverse update renames the box. The list under each box shows every selector in the order it is tried.

---

## 1.54.0

_2026-10-30_

### Added

- **Pick it for me, for the input box and the next / swipe arrow.** It is under **Where the input box is** and under **Your next / swipe button**. Press it, and the drawer closes. A bar at the top of the page says what to hold. Hold the box or the arrow for half a second, and the drawer opens again on Auto Refine with the new selector in the box. A hold on a phone's input box works too. See [Setup](docs/setup.md).

### Fixed

- **The next / swipe arrow could be missed.** With **Add the refine as a swipe instead of writing over the reply** on, Auto Refine moves you to the new swipe with the next arrow. It looked for the arrow by its English label, "Next swipe", so in another language, or while the arrow showed that a new swipe was ready, it was not found. It now finds the arrow by the box Lumiverse puts the swipe arrows in.

### Changed

- **Use the built-in list asks first.** The button under **Where the input box is** and under **Your next / swipe button** now shows a pop-up to confirm before it replaces your list, the same as the other buttons that put a built-in text back.
- **The built-in list for the next / swipe arrow holds only marks Lumiverse uses.** Each mark was checked against the Lumiverse source. Marks that no Lumiverse button has were taken out. A list you saved yourself keeps what you typed. If yours still holds the old built-in list and **Add the refine as a swipe instead of writing over the reply** is on, a line at the top of the tab says so, and **Take it** puts in the new list.

---

## 1.53.2

_2026-10-30_

### Fixed

- **Some failures said nothing.** A press you had confirmed, such as deleting a preset, **Reset**, and the floating button's menu could fail without a word. Each now shows a warning, and the Log says why.
- **Folded blocks in a preset of yours came back open.** The folds are kept under the preset's name. When Lumiverse was opened again and your account sent the settings before the presets, the preset picker could not find your preset yet. It cleared the name, which opened the blocks, and saved the empty name to your account. The picker now waits for the presets before it clears a name.
- **Your colors for cut and added words were not used.** When your account sent your settings after Auto Refine had started, the colors from **Color of cut words** and **Color of added words** were not put on the page. Finished refines showed the default red and green until you changed a setting. They are now used as soon as your settings arrive. **Keep the eye still**, **Reduce motion** and **Hold to select text in messages** had the same problem and are fixed with them.
- **A refine you started yourself sent a notification with the switch off.** **Refine the latest reply** and the other buttons that start a refine sent "Reply refined." even with **Lumiverse notification when a refine finishes** off. They now follow the switch. The card and the panel already show the refine.
- **An impersonation was treated as a new reply.** With the automatic pass on, an impersonation written into your input box made Auto Refine refine the newest reply in its place, even with **What to refine** set to replies only. An impersonation writes your side, so the automatic pass now leaves it alone, as a draft or as a message.
- **A selection inside colored dialogue could not be found.** Another extension can color dialogue with `[color=#hex]` and `[/color]`, or with an escaped `&lt;font color&gt;` or `&lt;span style="color"&gt;`, and show only the words inside. Refining a selection in that dialogue said the selection was not in the reply any more. It is now found, and the color markup is kept around the rewrite. **What changed** leaves that markup out too, the same as a `<font>` tag.
- **A divider above a tracker could be changed or lost.** A line such as `---` or `* * *` went to the model as prose, so a rewrite could drop it. Some cards print a tracker under every reply, a divider and then the stats in a code fence. The divider is now hidden from the model along with the stats, and both come back as they were.

### Changed

- **A new example for Test.** **Test** under **Which Decision connection** now asks about a cat knocking things off a table, in place of an open door. It is still one plain question with a clear yes, so a score near 100% means the connection works.
- **No notification after Add them to the checks, Use the built-in checks or Use the built-in text.** The box shows what was put in, so no notification is sent.

---

## 1.53.1

_2026-10-26_

### Changed

- **One choice when you have one Decision connection.** If your only Decision connection is your default, **Which Decision connection** lists only **Your default Decision connection**. Before, it also listed that same connection by name, which did the same thing. With two or more connections, the full list shows.

---

## 1.53.0

_2026-10-26_

### Changed

- **The second model is asked through a Decision connection in Lumiverse.** Set one up under **Decision models** in Lumiverse's **Connections** panel, then pick it under **Which Decision connection**, in **One model or two**, or leave it on **Your default Decision connection**. Lumiverse keeps the connection's address and key, so Auto Refine never sees either. The card says what is wrong when there is no connection to use, the one picked is gone, it has no key, or the permission is refused. See [Two models](docs/two-models.md).
- **One line for every model.** **Refine when a check reaches** is one setting, 30 by default. The line you had set for the model you had picked is kept as that line.
- **Stop calls the second model off.** Before, Stop waited for its answer.
- **A new permission: Decision models.** It replaces the CORS proxy permission, which nothing uses now.

### Removed

- **The built-in second models and hosts.** **Which second model**, **Where it is reached**, the version and size pickers, the **Model name** boxes, **Another address**, **It needs no key**, **Let the key go over http://** and **Cloudflare account ID** are gone. Any decision model your Decision connection offers can be used instead.
- **The key box.** The keys saved for the second model are deleted from Lumiverse's secure store the first time this version loads your settings.
- **The link to each model's page**, and the notes about Kev 4B and Clef.

### Fixed


- **A refine could change another extension's block in a reply.** Another extension can ask the model to write data into a reply, inside a tag it named, such as `<note-card>…</note-card>`. Only the two tags were hidden from the refine, so the words inside could be rewritten, and that extension could then act on the block a second time. A block whose tag name has a hyphen is now hidden whole, even with **Hide markup from the model** off. The second model no longer reads these blocks either. See [Another extension's blocks](docs/prompt.md#another-extensions-blocks).
- **A refine was thrown away when another extension rewrote its own block at the same time.** If only that block changed while the refine was out, the refine is now saved with the block as the other extension left it.
- **Another extension's card inside a reply was treated as part of the reply.** Selecting its text brought up the bar to refine it. With **Hold to select text in messages** on, the card could be selected and a hold on it did not open Lumiverse's menu. The card is now left alone.
- **A new install was told a default had changed under it.** The line saying a default moved showed to anyone holding the old value, even someone who installed after the move. For example, a new install that turned on **Lumiverse notification when a refine finishes** was told it was on the old default. A new install is now marked as told when it starts. Each moved default is also answered on its own, so a later one does not bring back one you already answered. The four lines about defaults that moved in 1.35.0 and 1.44.0 are taken out, since an install made after 1.44.0 cannot be told apart from an older one.

---

## 1.52.0

_2026-10-25_

### Added

- **Reporting a problem says whether the page is secure.** Some browser features only work on a secure page: one on `https`, or one opened on the same device that Lumiverse runs on. The report says yes or no. It never shows the address or the port.

### Changed

- **"The same device", not "the same computer".** The hint under a second model's address said it could use `http://` when it is "on this same computer". It now says "on the same device as Lumiverse", which can be a phone.
- **An empty default says "empty".** In the report's settings, a setting whose default is empty, such as `connectionId`, showed its default as a pair of quote marks. It now says "empty".

---

## 1.51.0

_2026-10-25_

### Added

- **Reporting a problem says which Lumiverse you use.** A newer Lumiverse tells extensions its version, and the report now includes it. Much of what goes wrong depends on how that version behaves.

---

## 1.50.0

_2026-10-25_

### Added

- **The interceptor permission.** Auto Refine asks for one more permission, `interceptor`. It lets Auto Refine see which connection you chat with, so **The model I am chatting with** really uses it. It does not read, keep or change your prompt. See [Privacy](docs/privacy.md).

### Fixed

- **The model I am chatting with refined on your default connection.** With **Refine using** on **The model I am chatting with**, a refine named no connection, so Lumiverse sent it to your default connection. That is not always the one you chat with. A refine now uses the connection you chat with. Without the `interceptor` permission, it uses the chat's own connection, or your default one if the chat has none. See [Model](docs/model.md).
- **The note under a permission put every word after "Without it:" in lowercase.** That included the start of a second sentence. Only the first letter is lowercase now.
- **Reporting a problem left out most settings.** Its **Your settings** part said it carried every switch and number. It showed about 20 settings, and nothing about the second model. It now names the second model, its host, the model name sent and its line. It also lists every setting you changed with its default. Text you wrote shows only as its length, and an address or an account shows only as set or empty.

### Changed

- **Reporting a problem is easier to read.** The time at the top is your own time with your time zone. The recent lines say they are newest first, and each says which kind of line it is. See [Log](docs/log.md).

---

## 1.49.0

_2026-10-24_

### Added

- **A switch for every kind of line in the Log.** **Show in this list**, on the **Log** tab, had switches for three kinds of line, and every other line was always shown. Every line now has a kind, and each of the eight kinds has a switch: **Refines starting and finishing**, **Replies left alone**, **What the second model decided**, **What the second model sent on**, **The second model reading a rewrite**, **Your answers and put-backs**, **Settings, presets and model setups**, and **Problems and warnings**. All are on by default. See [Log](docs/log.md).

### Changed

- **Reporting a problem says it is optional.** The note on the **Reporting a problem** card, on the **Log** tab, now says that adding the report to a bug report is optional, and that it helps show exactly what went wrong.

---

## 1.48.3

_2026-10-23_

### Fixed

- **The note under a built-in prompt gave the steps in the wrong order.** It said to change the prompt and then save it under a name of your own. A built-in prompt cannot be changed. The note now says to put a name in the box above and press **Save as new** first. The copy is yours and opens for editing.

---

## 1.48.2

_2026-10-22_

### Changed

- **The role of a block on a built-in prompt is plain text.** On the **Prompt** tab, **Sent as** on a built-in prompt now shows the role as text, such as **System**, instead of a grayed picker. To change it, save the prompt as your own first.

---

## 1.48.1

_2026-10-22_

### Changed

- **Block names on a built-in prompt are plain text.** On the **Prompt** tab, each block in a built-in prompt shows its name as text, not as a grayed box. To change a name, save the prompt as your own first.

### Fixed

- **A read-only box on a built-in prompt lit up.** A block's text on a built-in prompt cannot be typed in, but it glowed when tapped and its border changed on hover. It now stays as it is. You can still select and copy the text.

---

## 1.48.0

_2026-10-22_

### Added

- **Leave out of the run-up.** A box on the **Context** tab for regular expressions, one per line. What they match is taken out of `{{history}}` before it is sent, such as tracker lines or markup. Lumiverse regex scripts set to change the prompt or the display do not reach `{{history}}`, so this is where to cut those things. Your chat is never changed. See [Leaving things out of the run-up](docs/prompt.md#leaving-things-out-of-the-chat-history). Suggested by a Discord user.
- **Patterns written the way other apps write them.** Every pattern box now reads `/pattern/flags`, the form many apps use, with its own flags. It also reads a leading `(?i)`, `(?m)` or `(?s)`, and Unicode classes such as `\p{L}`. See [Writing a pattern](docs/prompt.md#writing-a-pattern).
- **Name each lorebook entry.** A switch on the **Context** tab, on by default. Each entry in `{{lore}}` starts with its name, as before. Turn it off to send the entries without their names. Asked about by a Discord user.

### Fixed

- **A pattern could stop Auto Refine answering.** A pattern that repeats a group with a repeat inside it, such as `(a+)+`, can stop Auto Refine for about a second on each message it reads, for everyone on the server, and then match nothing. Such a pattern is now refused when it is saved, and named under its box with the reason.
- **A warning about a pattern that could not be read stayed after it was fixed.** The note under **Patterns of your own to hide** stayed on the panel until a reload, even after the pattern was corrected. It now goes as soon as the fixed pattern is saved.

---

## 1.47.0

_2026-10-22_

### Added

- **Drex on Nace.AI's own API.** **Nace.AI** is a new host under **Where it is reached** when Drex is picked. The key comes from your account at console.nace.ai.
- **Drex Max.** Nace.AI's largest decision model. **Which Drex** shows when Drex is picked, with **Drex 2.0** and **Drex Max, the largest**, on OpenRouter and Nace.AI's own API. Drex Max has its own **Refine when a check reaches**, 30 by default.
- **Mammoth 1 and Elephant 1, from Baseten.** Two sizes of one decision model, under one entry, **Mammoth 1 and Elephant 1**. **Which Baseten model** offers **Mammoth 1, the larger** and **Elephant 1, smaller and faster**, on OpenRouter, where both are free, and on Baseten's own API, with **Baseten** as a new host under **Where it is reached**. Each has its own **Refine when a check reaches**, 30 by default.
- **A note after a broken rewrite.** With **Send a note when it asks again** on, a rewrite that came back garbled, repeated itself to the end, or ran into the prompt's own format is asked again with the note **After a broken rewrite**. You can change its text under **What the notes say**. See [A note when it asks again](docs/guardrails.md#a-note-when-it-asks-again).

### Fixed

- **Fixed again: the Stop button moved while a refine waited.** 1.35.2 said the status line does not shift each second, and 1.39.0 put the countdown first. The line still changed between one line and two, as the countdown changed length and as the refine moved from one step to the next, so **Stop this refine** jumped up and down. The countdown and the reason are now on two lines of their own, such as **Trying again in 15s (1 of 2).** and then **The provider would not take the call.** The status keeps its height until the refine ends, so the button stays where it is. The line about a run through the chat does the same, so its **Stop** stays put too.

### Changed

- **What is Drex? opens Nace.AI's own Drex API docs.** It went to Nace.AI's product page for Drex.

See [Two models](docs/two-models.md).

---

## 1.46.0

_2026-10-20_

### Added

- **Decider Flash.** Perplexity's smaller, faster Decider. **Which Decider** now has **Decider Flash V1.2** and **Decider Flash Latest, always the newest**, on OpenRouter and Perplexity's own API. Decider Flash has its own **Refine when a check reaches**, 30 by default.
- **D1 Ultra.** Liquid AI's largest decision model. **Which D1** shows when D1 is picked, with **D1** and **D1 Ultra, the largest**, on OpenRouter and Liquid AI's own API. D1 Ultra has its own **Refine when a check reaches**, 30 by default. It reads up to 32,768 tokens on OpenRouter.
- **Decider Latest on Perplexity's own API.** It was only offered on OpenRouter.
- **Jev 1.14 exactly on OpenRouter.** OpenRouter now has a name for it, `typesafe/jev-1.14`.
- **Jeff, from eu/jev.** A decision model served from Germany, on NanoGPT and on eu/jev's own API, with **eu/jev** as a new host under **Where it is reached**. **Which Jeff** offers **Jeff 1.0.0** and **Jeff Latest, always the newest**. Jeff has its own **Refine when a check reaches**, 30 by default. It takes at most 8 checks in one call, so more are sent over two or more calls.

### Fixed

- **A reply Auto Retry was about to retry could be refined.** Auto Retry waits a few seconds before a retry. In that time the automatic pass refined the reply, and paid for a rewrite that was then replaced. With Auto Retry 5.20.1 or later, the automatic pass now leaves a reply that Auto Retry is going to retry, and a refine already running is not saved. If the retry is called off, the reply is refined after all. See [A reply Auto Retry is going to retry](docs/guardrails.md#a-reply-auto-retry-is-going-to-retry).

### Changed

- **Span-02 replaces Span-01 on OpenRouter.** **Which Span** now offers **Span-01 Lite, free** and **Span-02**. If you had Span-01 picked, Span-02 is sent instead. To keep Span-01, type `respan/span-01` in **Model name**.
- **Span-02 is sent the same request as Jev.** It reads named fields, as Respan's docs show, on OpenRouter and on Respan's own API. Span-01 and Span-01 Lite are still sent the reply as a conversation.
- **Decider V1.2 replaces Decider V1.1 27B** on OpenRouter and Perplexity's own API. NanoGPT lists only V1.1 27B, so it is still sent there. Perplexity answers a request for an older Decider with V1.2.

See [Two models](docs/two-models.md).

---

## 1.45.4

_2026-10-19_

### Fixed

- **Some broken rewrites were saved.** **Refuse a broken rewrite** missed three kinds:
  - A rewrite whose words run together with no spaces, such as `shesatbythewindowandwaited`. One long word, a held sound such as `nooooooo`, web addresses, and German or Dutch are left alone.
  - A rewrite with a model's own marks for a space and a line break printed in it, `Ġ` and `Ċ`, as in `HeĠsatĠdown`. Maltese, which writes them as letters, is left alone.
  - One word repeated to the end, such as `and, and, and,`. A loop needed 60 words. It now needs 30, so one word repeated 30 times counts, and a phrase of three words still needs 10 repeats.

  As before, each one only counts when your reply did not already have it. See [A broken rewrite](docs/guardrails.md#a-broken-rewrite).

---

## 1.45.3

_2026-10-19_

### Fixed again

- **A selection in a refined reply was refused.** 1.41.2 fixed "what you selected is not in that reply any more" for selections across markup, such as tags and `&amp;`. It missed quotes. Refine models often write curly quotes and apostrophes, such as `’`. Lumiverse shows them as straight ones, such as `'`. Your selection held the straight ones and the reply held the curly ones, so they did not match. This happened most after a reply had been refined once. They now match either way, and the quotes in the reply are kept as they were.

### Fixed

- **An empty code block showed as the model's notes.** Some models put their whole answer in a code block, such as one marked `xml`. Once the tags were taken out, the block was empty, and the Log tab showed it as the model's notes. An empty code block is no longer kept as a note. Words the model writes next to it are still kept.

### Changed

- **What the model worked out is now called What the model said outside the rewrite.** The card on the **Log** tab holds what the model writes outside the `<REFINED>` tags. That is not always its thinking. The card works the same way.

---

## 1.45.2

_2026-10-19_

### Fixed

- **Selecting a name or a date could offer an earlier selection.** With **Hold to select text in messages** on, selecting something outside a reply, such as the character's name or the line with the message's number and date, left the last selection in place. The bar could come up for it, and **Refine it** refined text that was no longer selected. A selection outside a reply now clears the last one, and never brings up the bar.
- **A selection that ran past the reply was not picked up.** A drag that went a little past the reply's text, into blank space above or below it, brought up no bar. It is now trimmed to the reply's text in either direction.
- **The bar sat away from a selection made backwards.** It always sat below the last line, far from the end being dragged when you selected from the end back to the start. It now sits by the end you are moving. On a phone, once you stop, it sits below the selection, clear of the phone's own copy menu.
- **The chats you switched Auto Refine off in did not follow your account.** The list was kept in one browser only. On another browser or device, Auto Refine was on again in those chats, and the automatic pass could refine replies there. The list is now saved to your account, so every browser has the same chats switched off. The first browser to open after updating sends its list up, so nothing is lost.
- **A character card written on purpose was refused as a broken rewrite.** **Refuse a broken rewrite** threw away a rewrite that wrote out a character card, or a prompt format such as `[INST]`, on purpose. Card data or a marker at the very start of the rewrite, or after a colon such as "Here is the card:", is now left alone, along with the rest of that example. Card data or a marker that runs on after the story still counts.

---

## 1.45.1

_2026-10-18_

### Fixed

- **The before and after showed the thinking.** The thinking at the start of a reply is held back from the refine and put back as it was. The card still showed it, with its tags taken out, so it read as part of the reply. Every before and after now leaves it out, in both views, and a line above the marked text says so. The short preview of an older refine in the put-back list starts at the reply too with no tags. **Read it in full** still shows it.

### Fixed again

- **A plan written in front of the thinking was refined with the reply.** 1.44.1 fixed a thinking format quoted inside the thinking, but missed a model that writes a summary of its plan in plain text, then its thinking block, then the reply. When a thinking block starts a line and has text after it, everything up to the end of that block is now held back. This works for every thinking format, and for your own markers from a connection. A thought tagged inside a sentence stays part of the reply.

---

## 1.45.0

_2026-10-18_

### Added

- **Refuse a broken rewrite.** A new switch on the **Limits** tab, on by default. It throws a rewrite away when it came back garbled, got stuck repeating or rambling, or ran into the prompt's own format, such as `[/INST]` or the start of the next turn. Each only counts when the rewrite has it and your reply did not. Repetition set apart on purpose, such as a chant in quotation marks that close, is left alone. **Ask again when a check fails** asks again after a broken rewrite. See [A broken rewrite](docs/guardrails.md#a-broken-rewrite).

### Fixed

- **A passage handed back unchanged said "said why in its notes", but the notes could not be found.** With a prompt that asks for no working, such as the two that do not think, the model's reason was thrown away. Its words outside the rewrite are now kept on the **Log** tab, under **What the model worked out**, and the message says where they are.
- **Thinking that quoted its own format was refined as part of the reply.** Some models write out the thinking format they were given, tags and all, while they are still thinking. The closing tag in that quote was taken as the end of the thinking, so the rest of the thinking was sent to be rewritten with the reply. A tag inside a code block or backticks, or a whole pair of tags inside the thinking, no longer ends it.

---

## 1.44.0

_2026-10-17_

### Changed

- **The Lumiverse notification for a refine is off by default.** **Show a brief message** is renamed **Lumiverse notification when a refine finishes**, and it now starts off. With the before and after card on, the notification said the same thing a second time. If yours is still on the old default, the panel says so and offers the new one. To get a small notification in place of the card, turn this on and turn off **Show the before and after on screen**.
- **The macro card says what its list is for.** **Macros you can use** now says to tap a macro to copy it and paste it into a block. It says the ones marked **Lumiverse** come from Lumiverse and the rest come from this extension, and that the Lumiverse ones listed are the ones recommended for a refine.

---

## 1.43.0

_2026-10-17_

### Changed

- **Copying shows no notification.** The copy buttons no longer show a "Copied." notification, since your phone or computer shows its own. This covers the macro buttons, **Copy it** on the preview and on the bug report, the big editor and the selection bar.

### Fixed

- **A copy that failed still said "Copied."** When the browser did not allow copying, the notification said it had copied anyway. Now a copy that fails shows "Could not copy here. Select the text and copy it by hand."

---

## 1.42.2

_2026-10-17_

### Fixed

- **The passes hint for replies left out what an empty list does.** The hint under **The passes, in order** now says that an empty list runs replies once with your prompt for replies. The hint for your own messages already said this for them.
- **A list where every pass is skipped did not say what runs instead.** The line under each passes box now ends with "No pass runs" and says the message runs once with its usual prompt.

---

## 1.42.1

_2026-10-17_

### Changed

- **American spelling.** Every word in the panel, the docs and the changelog now uses American spelling, such as "color" and "sanitizing". Refusals in British spelling, such as "I am not going to fulfil that", are still caught.
- **The built-in prompts changed spelling.** Two words in the built-in prompts are now spelled the American way: "practiced" and "capitalization". Nothing else in them changed. The Prompt tab says the built-in prompts have changed. Your prompt is not touched. To take the new spelling, load a built-in prompt again.
- **The color editor looks different.** The Hue, Saturation and Lightness sliders have wider tracks that show the colors they reach. Each knob is filled with the color you have now. The **Warning** and **Accent** picks are gone, so the picks are your theme's **Danger** and **Success** colors.
- **Clearer labels and hints.** **How much of it may go** is now **Strong words a rewrite can lose (%)**. The hints under the shield boxes, the strong words, the soft => blunt pairs, the context size, thinking, effort, the output price, swipes, the passes and **Extra thinking tag names** are shorter and plainer. The cost note on the Model tab now says plainly that each cost is an estimate, not your bill.

### Fixed

- **An open color editor kept the old theme color.** With a color left at your theme's default, changing the theme while the editor was open left the swatch and the code showing the old color. It now changes with the theme.
- **An open color editor closed when another setting changed.** Changing a setting that redraws the panel, such as **Reduce motion**, closed the editor. It now stays open.
- **Typing a color code showed the wrong color for a moment.** Typing `#ff0040` one key at a time showed yellow after `#ff0`, because a three-character code is a short form. The color now changes once the code is six characters long. A three-character code still works when you press Enter or leave the box.

---

## 1.42.0

_2026-10-16_

### Added

- **A different model for each pass.** With several passes, **Each pass uses its preset's model setup**, on the Limits tab, runs each pass on the model setup its preset is linked to. That covers the connection, thinking, timeout, samplers and prices. For example, a quick pass with thinking off on a cheap model, then a prose pass with thinking on. A pass with no linked setup uses the Model tab. It is off by default. See [A different model for each pass](docs/prompt.md#a-different-model-for-each-pass). Suggested by a Discord user.
- **Several passes for your own messages.** **The passes for your messages, in order**, on the Limits tab, is a list of passes for your own messages. Each pass runs that preset's prompt for your messages. It is empty by default, and then your messages run once, as before. See [Passes for your own messages](docs/prompt.md#passes-for-your-own-messages).
- **The passes boxes say which passes will not run.** A line under each list names each pass that is skipped, and why: no preset has that name, the preset has no `{{message}}` block, it is past the sixth pass, or it is a built-in prompt for replies in the list for your messages.
- **The cost of a refine follows each pass's model.** The cost on the Log tab, and the one under **See what gets sent**, use the prices of the model setup each pass ran on.

### Fixed

- **Your own messages were refined with the passes for replies.** With several passes on, a refine of one of your own messages ran through every pass, using each preset's prompt for replies. Your prompt for your own messages was never used. Now the passes for replies only run on replies. Your own messages run their own list of passes, or run once with your prompt for your messages when that list is empty.
- **A preamble above a rewrite was saved.** A model can put a short line about the edit above the rewrite, such as "Revised selection:" or "Okay, here is the edit." Only a few exact wordings were caught, so most of these were saved into the reply. This happened most with a refine of a selection. **Refuse an answer that talks about the edit** now catches a short first line about the edit, set on its own line above the rewrite.
- **An offer of another version was saved into the reply.** Some models write the rewrite, then a line offering a second version, then the rewrite again. All of it was saved. Now only the first version is saved, and the offer and the second version are shown with the model's notes on the Log tab. **Refuse an answer that talks about the edit** turns this on and off.
- **A passage that starts with "Sure," was refused.** A selection or reply that itself started with "Sure,", "Certainly," or "Of course," was refused as a preamble. An opening the passage already had is now never counted as one.

---

## 1.41.2

_2026-10-16_

### Fixed

- **Refining a selection made from its end.** A selection can be made from its end back to its start. Dragging the start handle on a phone often does this. Refining or taking out a selection made that way was refused with "what you selected is not in that reply any more". It now works whichever way the selection was made.
- **Refining a selection in a reply with some kinds of markup.** Lumiverse shows some markup differently from how it is stored. Examples: an HTML tag such as `<b>` or `<br>`, an entity such as `&amp;`, a link, `~~strikethrough~~`, and a backslash before a star. A selection across any of these was refused with "what you selected is not in that reply any more". This often happened after an edit or a refine added one. A selection is now found across all of them. If it starts or ends inside a pair, such as a tag and its closing tag, the whole pair is rewritten with it.

---

## 1.41.1

_2026-10-16_

### Changed

- **Descriptions open above.** Press **?** on any setting, and its description now opens just above the setting, not below it. If the setting is near the top of the screen and there is no room above, it opens below. It fades in and rises 4 pixels into place, and sinks back as it closes.

### Fixed

- **A description over its setting moved the wrong way.** When there was no room under a setting, its description opened above it. As it faded in, it moved down toward the setting instead of up, away from it.
- **A description rests the same distance from its setting.** Every description sat a few pixels from where it was meant to be: closer to its setting when above it, further when below. It now sits 6 pixels from it on either side.

---

## 1.41.0

_2026-10-16_

### Added

- **Two more macros in the list.** **Macros you can use** now lists `{{charGroupFocusedDescription}}` and `{{charGroupFocusedPersonality}}`. In a group chat they give the description and personality of the character whose turn is being refined, the same as `{{description}}` and `{{personality}}`.

### Changed

- **The boxes follow Lumiverse's input color.** Every text box and list on the panel now uses Lumiverse's own input color, the same as Lumiverse's boxes. It is the same shade as before on the built-in themes. A theme that changes the color of Lumiverse's boxes now changes these too.
- **The macro list says it is not every macro.** Every Lumiverse macro works in a block, even one that is not listed. The card and the note under the list now say so. See [Prompt](docs/prompt.md).

---

## 1.40.1

_2026-10-16_

### Changed

- **The note under Clef is clearer.** It now says that Clef may not read the end of a long reply, and that Cloudflare and NanoGPT read only about the first 1,500 words. [Clef](docs/two-models.md) in the docs says which hosts have the limit, and that OpenRouter sends only some calls to Cloudflare.

---

## 1.40.0

_2026-10-15_

### Added

- **Three more second models on OpenRouter.** Under **Which second model**, each with its own **Refine when a check reaches**, 30 by default:
  - **Microsoft-Decision-1**, from Microsoft.
  - **Drex**, from Nace.AI. It sends Drex v2.0. To use Drex v1.5, type `nace-ai/drex-v1.5` in **Model name**.
  - **Classify-1**, from ScaleDown.

  See [Two models](docs/two-models.md).
- **SubQ Snap.** A new second model, from Subquadratic, on NanoGPT and on SubQ's own API. It sends SubQ Snap Preview. It has its own **Refine when a check reaches**, 30 by default. It takes at most 16 checks in one call, so more checks are sent over more than one call. See [SubQ Snap](docs/two-models.md).
- **A model not in this list.** The last choice under **Which second model**, for a decision model Auto Refine does not have yet. It is reached at **Another address**, has its own **Refine when a check reaches**, 30 by default, and the Log calls it by the name you type. See [A model not in this list](docs/two-models.md).
- **Which Decider.** With Decider picked, **Decider Latest, always the newest** can be picked on OpenRouter. It always sends Perplexity's newest Decider. Decider V1.1 27B stays the default, and is used on the other hosts. Both use the same line.
- **GPT-6 Luna Decisions and Kev 4B on NanoGPT.** **Where it is reached** now offers NanoGPT for both.

### Changed

- **The What is links go to the makers' own pages.** **What is Mercury Decide?** now goes to Inception's page about it, and the docs say how to reach it on Inception's own API, under **Another address**. With Solar Decide Flash picked, the link is **What is Solar Decide?**, to Upstage's page. Both went to OpenRouter before. **What is D1?** now goes to Liquid AI's post introducing d1, and **What is Clef?** to Cloudflare's post introducing Clef. Clef Flash and Clef Omni use that same link.
- **One Span-01 Lite on OpenRouter.** OpenRouter now lists `respan/span-01-lite` as free, so **Span-01 Lite, free** sends that name. **Span-01 Lite, without the free limits** is gone, since it was the same model. Anyone who had it picked now has **Span-01 Lite, free**, which sends the same model. See [Which Span](docs/two-models.md).

### Removed

- **Mapika Decider.** Its three sizes were reached on NanoGPT, where LLM Tech hosts them. LLM Tech closes its service on 31 October 2026. If you had Mapika Decider picked, Jev is used now. Mapika's models are open, so you can still run one yourself and reach it under **Another address**.

---

## 1.39.0

_2026-10-15_

### Added

- **Clef Omni.** A third choice under **Which Clef**: Cloudflare's Clef that also reads pictures and sound. Auto Refine sends it text only, the same as the others. It is on OpenRouter, NanoGPT and Cloudflare, and has its own **Refine when a check reaches**, 30 by default.

- **More checks you can add.** A fold under **What the second model checks** holds eight more checks for stock writing, such as a feeling put into the body as if it were an object, or three or more gestures shrunk with "small", "slight" or "faint". None is sent until you press **Add them to the checks**, which adds the ones your box does not hold. See [Two models](docs/two-models.md).

### Changed

- **Jev 1.14 exactly takes the place of Jev 1.13 exactly.** Under **Which Jev**, the exact choice is now Jev 1.14, on TypeSafe and NanoGPT. OpenRouter has no name for it yet, so it is not offered there, and the latest Jev is sent. To keep Jev 1.13, type its name in **Model name**: `jev-1.13.0` on TypeSafe, or `typesafe/jev-1.13` on NanoGPT and OpenRouter.
- **Respan's own API sends Span-02.** With Respan as the host, Span-02 is sent, and **Which Span** is not shown. Span-01 is still on OpenRouter. To use Span-01 on Respan's own API, pick **Another address**, with `https://api.respan.ai/api/v1/scores` and `span-01-pro`.
- **A new version takes the old one's place.** When a second model has a new version, the list holds the new one. An older one is reached by typing its name in **Model name**, for as long as its host serves it. See [When a model is renamed, or a new one comes out](docs/two-models.md).

### Fixed

- **Another extension's input box is never written into.** Another extension can have its own chat with its own input box, such as an agent's chat in a drawer tab. With the chat's own box not found, a refine of your draft could read that box and write the rewrite into it. The input box and the next button are now never looked for inside another extension, and text selected inside one is not read as part of a chat message. Reported by a Discord user.
- **A refusal among several rewrites at once is asked again.** With **Several rewrites at once** on, a rewrite stopped by the provider's filter, such as "prohibited_content", next to one that failed for its length, ended the refine without asking again. The refusal is now the failure kept, so **Ask again when a check fails** asks again. Reported by a Discord user.
- **Fixed again: the countdown on the status line stays on the first line.** 1.35.2 kept **trying again in 25s** together, but a long line on a phone still put it on the line below the words. The countdown now comes first, as it does in Auto Retry: **Trying again in 25s (1 of 2). The provider would not take the call.** The wait between automatic refines reads the same way.

---

## 1.38.0

_2026-10-11_

### Added

- **Send a note when it asks again.** A new switch on the Limits tab under **Ask again when a check fails**. It is off by default, and shows once **Ask again when a check fails** is above 0. On:
  - After a refusal, softened rewrite or empty answer, the next ask ends with a note that says what went wrong.
  - Each of the three has its own note in the fold **What the notes say**. Each comes with built-in text that you can change, and **Use the built-in text** puts it back.
  - **Who the notes come from** sets the note's role. It is User by default, and the built-in notes are written as you.
  - The Log says which note went with an ask.
  - See [A note when it asks again](docs/guardrails.md#a-note-when-it-asks-again).

### Fixed

- **The view switch on the tab's card works after you pick a view on the page.** Picking **Read them side by side** or **Read them together** on the card on the page, while the drawer was shut or on another tab, left the tab's card behind. After that, its own switch changed its words but not the view. Every card now follows the switch, wherever it is.

---

## 1.37.0

_2026-10-10_

### Added

- **Hold to select text in messages.** A new switch on the Setup tab under **A button on every message**. It is off by default. On:
  - Holding message text on a phone selects it, instead of opening Lumiverse's menu. Holding anywhere else on a message still opens that menu.
  - Message text can be selected even where another extension stops it from being selected.
  - A small bar comes up by the selection, with **Refine it**, **Take it out** and **Copy**.
  - While you drag the selection, the bar moves with it.

### Fixed

- **A selection no longer jumps while you drag it.** The buttons on a message for a selected part were added while the selection was still being dragged. This moved the text under your finger or mouse, and the selection could jump to another line. The buttons now wait until the selection stops.

---

## 1.36.0

_2026-10-09_

### Added

- **Keep them through an update.** A new switch on the Limits tab under **Keep what a refine replaced**. It is off by default. On, the list of refines you can put back is saved on your server for your account, so an update or a restart of Lumiverse does not clear it. Turning it off empties the saved copy.
- **Kimi's thinking format is recognized.** Working inside `◁think▷` … `◁/think▷` is held back and never sent to be rewritten.
- **Your own thinking markers are recognized.** A **Prefix** and **Suffix** saved on a connection in Lumiverse's **Reasoning** settings are read, and thinking between them is held back like any other thinking. Markers set only in the global Reasoning settings cannot be read by an extension.
- **Refine the greeting.** A new switch on the Limits tab, off by default. On, the first message of a chat can be refined like any reply, by a button or by **Refine every reply here**. The automatic pass never refines it. A warning under it says the greeting is written by the card's author, and that a refine can change its formatting or what it says.

### Changed

- **The list of refines you can put back comes back after a reload.** It cleared when you reloaded the page or left the app. Your server now holds it, and the tab asks for it when it starts. The line under the list says what keeps it and what clears it. Only your own account can see or put back your refines.
- **The question before a refine is saved uses the refine card.** With **Ask before saving a refine** on, **Save this refine?** opened in a plain window with both versions in full. It now comes up on the same card a finished refine uses, with what changed marked in your colors and the switch between the two views. Its buttons are **Accept it** and **Turn it down**, the same as the tab. It comes up even with **Show the before and after on screen** off.
- **No second question while the tab is open.** With the Auto Refine tab open, the question is asked only in the **Waiting for you** card at the top of the tab. That card now shows what changed, marked, instead of both versions in full.
- **Markup tags are left out of every before and after.** A tag such as a color tag showed as text among the words. The words now read as they do in the chat. If only the markup changed, the card says so. **Read it in full** still shows the text exactly as written.
- **Extra reasoning tag names is now called Extra thinking tag names**, the same name Auto Retry uses. It works the same way.
- **The built-in prompts for replies catch more stock writing.** **A judge** now also lists vague intensity, touch described as electricity, stock smells, borrowed strangers, similes that fit any story and narrator flourishes. **The Finish** trims a last line that tells the user what the moment meant. The rule that split paragraphs over six lines is gone, as paragraph length is a matter of style. **A judge that thinks** gets the same additions in short. Both prompts for your own messages now say how to treat extra spaces. A double space between two words in the middle of a sentence is fixed as a slip. Spacing that looks placed, such as a gap left for a pause, stays. The second model's checks are unchanged.
- **The pattern behind the panel stays still.** It works like a phone wallpaper: the tab scrolls over it, and it does not move.

### Fixed

- **Thinking that never closes, in the fixed-token formats, is held back.** A reply cut off inside Cohere's `<|START_THINKING|>`, Seed-OSS's `<seed:think>` or `<|begin_of_thought|>` was sent to be rewritten as if it were prose. It is now treated as working, and the refine stops and says why, the same as for `<think>`.
- **The refining model's own thinking with only a closing tag is kept out of your chat.** A local model whose template opens the thinking in the prompt answers with its working, then `</think>`, then the rewrite. With the tags off, that working was saved as part of the rewrite. Everything up to the closing tag is now removed.
- **All, None, Fold all and Open all move like a single press.** **All** and **None** turned every switch at once with no slide. **Fold all** and **Open all** did the same with the blocks on the Prompt tab. Each switch now stretches, slides and springs into place, and each block now folds and opens, the same as when you press one by itself.

---

## 1.35.2

_2026-10-09_

### Changed

- **The list of refines you can put back says what a reload does.** A line under it says the list clears when you reload, and that the refined replies stay in your chat. With **Add the refine as a swipe instead of writing over the reply** off, it says turning that on always keeps a way back to the original. With it on, it says the original stays one swipe back.

### Fixed

- **The countdown on the status line stays with its words.** While waiting for the provider, a long status line wrapped on a phone and left the number, such as **25s**, alone on the next line. **trying again in 25s** now moves to the next line as one piece. The digits are all the same width, so the line does not shift each second.

---

## 1.35.1

_2026-10-09_

### Changed

- **A color you pick for cut or added words is shown exactly.** When a picked color was hard to read on the card, Auto Refine made it lighter, so the card did not show the color you chose. It now shows your color as you picked it, everywhere. With no color of your own, the theme's color is still made lighter or darker when it is too faint to read.
- **Folds and a block's text close smoothly.** A fold, such as **Sampler values** or **Older refines**, opened smoothly but shut in one step. It now closes smoothly too. The arrow that folds a block on the Prompt tab, and the warning that no block has {{message}}, now open and close smoothly as well. Pressing again while one moves turns it round. With Reduce motion on, they open and close at once.

### Fixed

- **The color editor opens again when you tap the swatch while it closes.** It started to close a second time instead.
- **Cut and added words keep their color when you switch views.** Pressing **Read them side by side** or **Read them together** drew the words again in a different color from the one they had before. They now keep the same color in both views.

---

## 1.35.0

_2026-10-09_

### Added

- **Mapika Decider.** A new second model, from Mapika, on NanoGPT. **Which Mapika Decider** picks its size: 0.8B, 2B or 4B. Each size has its own **Refine when a check reaches**, at 30 by default. See [Mapika Decider on GitHub](https://github.com/Mapika/decider).
- **Mercury Decide without the free limits.** **Which Mercury Decide** picks the free one or the paid one on OpenRouter. The paid one has no free-model limits. Both use the same line.
- **More hosts on NanoGPT.** Clef Flash and Decider can now be reached on NanoGPT.
- **Show me the pop-up.** A button under **Show the before and after on screen**, on the Setup tab. It shows the card with made-up text, so you can see how it looks. Nothing is refined or sent, and its buttons only close it.
- **Hearts and Stars.** Two more choices for **Pattern behind the panel**.
- **Your own colors for cut and added words.** **Color of cut words** and **Color of added words**, on the Setup tab. By default they are your theme's danger and success colors. The swatch opens a color editor with a box for a color code, sliders for hue, saturation and lightness, and your theme's own colors to pick from. It works the same on a phone and a laptop. **Use the theme's color** puts the theme's color back. See [Setup](docs/setup.md).

### Changed

- **The floating button shrinks a little when pressed.** In 1.32.0 it stopped shrinking and only got lighter. It now shrinks a little and gets lighter, and grows back when you let go. With Reduce motion on, it only gets lighter.
- **The before-and-after card fades in and glows once.** It appeared at once. It now fades in and slides up a little, and its edge glows softly once and goes back to normal. The glow is slow, so it does not blink. Closing it fades it out. The full-size editor fades in and out the same way. With Reduce motion on, both appear and go at once with no glow.
- **One built-in check in What the second model checks is narrower.** It caught an action followed by a comment on how it came out, such as "he smiled, slow and easy". Plain description has that shape too, so fine replies were refined. It now asks for a comment that judges the action, such as "and it sounded wrong".
- **The lead-in to the checks says the user picked them.** It said the checks were written by the user. Most people use the built-in checks, so it now says "checks the user picked".
- **The built-in note about the stand-ins is plainer.** It ended by telling the model to treat each stand-in "as a single character you cannot spell". It now says "Do not change, split, translate or remove any of them."
- If you were on any of these three, the panel offers you the new one. If you wrote your own, nothing changes.
- **Cut words are drawn at full strength.** They were drawn a little faded, so they looked duller than your theme's danger color. They now use the color as it is, and keep the line through them.
- **A scroll bar's thumb is at least 28 pixels tall.** In a box holding a very long text, such as a long block in the raw view, the thumb shrank to a short dash. It now keeps a size you can see and grab.
- **Rows that hang off a switch open and close smoothly.** Their space opened in one step, so the settings below jumped down. The space now opens over a moment, and the rows fade in and slide 4 pixels into place. Closing, the words fade first and then the space closes. Switching back mid-way turns round from where it is. With Reduce motion on, they appear and go at once.
- **A setting's description slides as it fades.** It faded in and out where it stood. It now also slides 4 pixels from the setting it belongs to, the same as the card. With Reduce motion on, it appears and goes at once.

### Fixed

- **The time left on a refine that tried again.** The backend gives each call to the model the whole wait. The status line counted the time left from the start of the refine, so after a failed check or a provider wait it could show "0s left" while the model was still working. The panel could then say the refine never came back. The time left and the give-up timer now start again with each call. The line says "left on this try" from the second call on.
- **The before-and-after card changes size smoothly with UI Scale set.** With Lumiverse's UI Scale at anything but 100%, a new refine landing on an open card could resize it from the wrong height, and it jumped at the end. It now starts from its real height.
- **The dot on the status line stays beside the words.** When the status was long enough to wrap, such as while waiting for the provider, the dot sat alone on its own line above the words. It now stays at the start of the first line.

---

## 1.34.0

_2026-10-09_

### Added

- **More second models.** Under **Which second model** on the Model tab:
  - **GPT-6 Luna Decisions**, from OpenAI, on OpenRouter and on OpenAI's own API.
  - **Clef**, from Cloudflare, on OpenRouter, NanoGPT and Cloudflare's own API.
  - **Decider**, from Perplexity, on OpenRouter and Perplexity's own API.
- Each has its own **Refine when a check reaches**, at 30 by default, its own **Model name** box, and a **What is** link to its maker's own page where there is one. See [Two models](docs/two-models.md).
- **Flash models, picked under the model they come with.** A model and its faster Flash are one entry in the list:
  - **Which Clef** picks Clef or **Clef Flash**, on OpenRouter and Cloudflare's own API.
  - **Which Solar Decide** picks Solar Decide or **Solar Decide Flash**, on OpenRouter.
  - Each Flash has its own **Refine when a check reaches**, at 30 by default, and its own **What is** link.
  - On a host that does not serve the Flash, the Flash is not offered, and the larger model is used.
- **Cloudflare account ID.** Cloudflare's own API needs your account ID in its address. The box shows when Cloudflare is the host.
- With Clef or Clef Flash picked, a note says that Cloudflare reads only about the first 2,000 tokens it is sent.
- **Another address** sends OpenAI's own decisions address the request OpenAI asks for.

### Fixed

- **With Reduce motion on, a switch looked like it was lagging.** In 1.33.0 Reduce motion stopped the knob sliding, but a pressed knob still grew wider and moved toward its other end. With no motion to smooth it, the knob jumped on each press and jumped back on release. With Reduce motion on, from the panel or from your device, a pressed knob now keeps its size and place.

---

## 1.33.1

_2026-10-08_

### Changed

- **The tab strip and the cards over a pattern use the theme's raised color.** This is the color Lumiverse uses for its own panels. It is light on a light theme and dark on a dark one, so the tab names are easy to read on any theme.

---

## 1.33.0

_2026-10-08_

### Added

- **A pattern behind the panel.** A new setting, **Pattern behind the panel**, under **Buttons and the widget**, with Diamonds, Stripes and Dots. It is drawn faintly in your theme's color, and the cards turn solid over it. It is None by default. See [Setup](docs/setup.md).

### Changed

- **The tab strip is solid at all times.** In 1.32.0 the strip was see-through in its own place and turned solid when it was held at the top. It now keeps one solid color, in your theme's color, the whole time you scroll. Held at the top, it gets a shadow along its lower edge.
- **The switches spring.** The knob slides a little past its end and springs back. Pressed, it stretches toward the way it is about to go. Reduce motion turns this off.

---

## 1.32.0

_2026-10-08_

### Added

- **It needs no key for a model you run yourself.** Under **Another address** there is a new switch, off by default. Switched on, no key is sent, **Test** works with no key saved, and `http://` works at any address. See [A model you run yourself](docs/two-models.md).
- **Leave a refusal as it is.** A new switch, on by default. A short reply where the model refused is not refined by the automatic pass, so no call is spent on it. The refine button still works on it. See [A reply that is a refusal](docs/guardrails.md#a-reply-that-is-a-refusal).
- **Drop an answer with no tags.** A new switch under **Take the answer from between the tags**, on by default. When your prompt asks for `<REFINED>` tags and the answer has none, the model did not follow the format, and the rewrite is thrown away. Before, the whole answer was saved. See [The answer it asks for](docs/prompt.md#the-answer-it-asks-for).
- **Refuse a rewrite that loses \* marks.** A new check, off by default. On, a rewrite with fewer \* marks than the reply, or with one left unpaired, is thrown away. See [The \* marks around actions](docs/guardrails.md#the--marks-around-actions).
- **Reduce motion.** A new switch under **Buttons and the widget**, off by default. On, nothing in Auto Refine moves or fades. A device set to reduce motion gets the same. See [Setup](docs/setup.md).

### Changed

- **Refines you can put back keeps the last 5 in a chat.** The card above the tabs held every refine of the session and grew with each one. It now keeps the last 5 refines in a chat. The newest is open, and the others are in one fold, **Older refines**, each named by its time and first words. See [Settings](docs/settings.md).
- **The floating button does not shrink when pressed.** It gets lighter instead. A button that shrinks and grows back is a zoom, and it costs more to draw on a phone.
- **One built-in check in What it compares is replaced.** It asked whether the characters speak in the same order as the reply before. With two characters, that is true of most good replies, so they were refined for nothing. It now asks whether a character says something again that they already said in the reply before. If you were on the built-in checks, the panel offers the new ones.

### Fixed

- **Stop could say nothing was running while a refine was.** Stop only reached a refine while a model was being asked or during a wait. Pressed while Auto Refine was reading the chat, gathering lore and memory, building the prompt or saving, it said "there was nothing running to stop", and the refine went on. Stop now reaches a refine at every step, and the refine ends at the next one.
- **The Refined card could come up late with the panel open.** When a refine finished, the whole panel was drawn again before the card could show, sometimes twice. With the drawer open on the Auto Refine tab, that held the card back long enough to see. The card now comes up first, and the panel catches up a moment later.
- **Why rewrites were dropped cut each reason short.** A reason was cut to its first 80 characters, which often lost the part that says what went wrong. The whole reason now shows, wrapped to fit the screen. The same failure with a different detail at the end is still counted once.
- **A refusal written another way was saved as the rewrite.** An answer that opens by declining to write, such as "I won't produce the next part", and then names the content or the request, was not caught. It is now caught as a refusal, both in a rewrite and in a reply. Auto Retry catches it too.
- **What changed said "Too long to mark up" for an ordinary reply.** Past about 600 words in each version, the changes were not marked. A reply of any normal length is now marked word by word. A very long one is matched paragraph by paragraph first.
- **The tab strip flashed see-through when it went back in place.** Scrolling back up, its solid color went off in one frame. It now fades out. It still comes on at once when the strip is held at the top.
- **The Samplers card named the wrong preset.** It said a blank sampler uses "the values from your preset". Lumiverse fills it from the preset linked to the connection, which is not always the one you chat with. The card and the docs now say so. See [Sampler settings](docs/prompt.md#sampler-settings).
- **The switches were too small to tap on a phone.** Each switch on the panel took a tap only on its drawn shape, 26 pixels high. On a phone, the switches are now 32 pixels high, and the whole switch takes the tap. Nothing changes with a mouse.

---

## 1.31.0

_2026-10-03_

### Added

- **A Model name box for every second model.** Span, Mercury Decide, D1, Solar Decide and Kev 4B each have a **Model name** box under **Where it is reached**. It shows the built-in name for that host. Left empty, the built-in name is used. If a host renames a model or adds a new version, type its new name there. See [When a model is renamed, or a new one comes out](docs/two-models.md).

### Changed

- **Jev's Model name box looks like every other model's.** **Which Jev** no longer has **A name I type**. Jev has a **Model name** box under **Which Jev** at all times, the same as the other models, showing the name your choice sends. A name you typed under **A name I type** is kept in the new box, and **Which Jev** is set to **Jev 1.13 exactly**, which is what an empty box sent before.
- **Another address works for every second model.** It always did, and [Two models](docs/two-models.md) said it was only for Jev and Span. It now says so, with the steps for adding a new model that is not in the list.

### Fixed

- **The eye on the drawer tab could show shut during a refine.** With **Keep the eye still** on, every eye is open while a refine runs. On a phone, after you tapped the Auto Refine tab, its eye showed shut instead. Tapping between tabs made it switch between shut and open. On a laptop, the same happened with the pointer on the tab. The tab's eye now stays open for the whole refine, the same as every other eye.

---

## 1.30.0

_2026-10-03_

### Changed

- **Refine when a check reaches is 30 by default for every second model.** Span moves from 15 to 30. Mercury Decide moves from 40 to 30. D1, Solar Decide and Kev 4B move from 50 to 30. Jev stays at 30. If you were on an old default, the panel offers the new one, and yours stays the same until you take it.
- **The first built-in check is now two checks.** It asked about a repeated phrase and about sentences that start with the same word, both in one statement. Each is now its own check, so a reply with only one of the two is scored on that one. If you were on the built-in checks, the panel offers the new ones.
- **The defaults are described as a starting point.** [Two models](docs/two-models.md#where-the-defaults-come-from) now says the defaults come from testing during the beta and can change. It also gives the steps to find the line that suits you.

### Fixed

- **A content filter that stopped a rewrite was not asked again.** With **Ask again when a check fails** on, a refusal written out was asked again, but a provider's filter error, such as "content_filter", was treated as a failed call and never asked again. It now counts as a refusal and is asked again. See [Asking again](docs/guardrails.md#asking-again).
- **A rewrite that was only a filter code was not counted as a refusal.** A refine model that answered with only "content_filter" or "content_filtered" is now caught by **Refuse an answer that declines the job**, the same as a refusal written out.

---

## 1.29.0

_2026-10-03_

### Added

- **Test says how it went in a notification.** Pressing **Test** under **One model or two** now also shows a Lumiverse notification. When the key works, it is green and names the model that answered and how long it took. When it does not, it is red and says why. The panel and the Log show the test as before.

### Fixed

- **Pop-up messages never showed.** Messages such as "Reply refined." or "A refine is already running." were meant to show as a pop-up, and Lumiverse never showed them. They now show as Lumiverse's own notifications: green for success, blue for information, yellow for a problem and red for an error. Each one goes only to the account that caused it. **Show a brief message** turns off the ones that only say a refine worked. A run through the whole chat shows one notification when it ends, not one for each reply. See [Setup](docs/setup.md).
- **The floating button could stop showing what it was doing.** After Auto Refine updated while Lumiverse was open, the button could lose its look, while a tap still worked. The button now puts its look back. A button left over from before the update takes itself away when tapped. Holding it does nothing.
- **Your own messages were held up by the prompt for replies.** Before refining one of your messages or your draft, the panel and the floating button checked that the prompt for replies has `{{message}}`. Your messages are refined with the prompt for your messages. So with only your messages refined, the buttons could be grayed out when that prompt was fine, or look ready when it was missing `{{message}}`. They now check the prompt that will be used.

---

## 1.28.2

_2026-10-03_

### Fixed

- **Some rows appeared and disappeared with no movement.** Picking **Which second model**, **Where it is reached**, or **Refine** under **What to refine** redrew the panel at once. Rows that depend on these picks, such as **Address** and **Model name** for **Another address**, popped in and out. They now fade in and fold away like every other row.
- **Refine the part I selected could show for the side you do not refine.** With **Refine** set to replies only, selecting text in one of your own messages still showed **Refine the part I selected** and **Take out what I selected**. The same happened the other way round. Tapping the panel's tab cleared the selection, so the button showed for a moment and then went away. These buttons now show only for a selection in a message on a side you refine.

---

## 1.28.1

_2026-10-02_

### Changed

- **Where to change a greeting.** Pressing refine on the greeting now also says to edit it on the character card. The greeting is still never refined. See [The greeting, always](docs/guardrails.md#the-greeting).

---

## 1.28.0

_2026-10-02_

### Added

- **Solar Decide on Upstage's own API.** With Solar Decide picked, **Where it is reached** now has **Upstage**. It takes a key from your Upstage account. See [Solar Decide](docs/two-models.md).
- **D1 on NanoGPT.** With D1 picked, **Where it is reached** now has **NanoGPT**. A NanoGPT key saved for Jev is used for D1 too. See [D1](docs/two-models.md).

---

## 1.27.0

_2026-10-02_

### Added

- **Mercury Decide, a third second model.** It is made by Inception and is free on OpenRouter for now. Pick it under **Which second model** on the Model tab with two models on. It answers the same checks as Jev and Span, and an OpenRouter key works for it. It has its own **Refine when a check reaches**, 40 by default, because it scores most checks close to 0 or close to 100. See [Mercury Decide](docs/two-models.md).
- **D1 and Solar Decide, two more second models.** D1 is made by Liquid AI. It is paid on OpenRouter, and it can also be reached on Liquid's own API, with a key from your Liquid account. Solar Decide is made by Upstage, and it is paid on OpenRouter. Each has its own **Refine when a check reaches**, 50 by default. Neither line has been measured yet, so the docs say how to adjust it. See [D1](docs/two-models.md) and [Solar Decide](docs/two-models.md).
- **Kev 4B, a small second model.** It is an open model made by Jared Palmer, and it is paid on OpenRouter. It is small, so it can miss more than the larger models, and a very long reply can be too much for it. It has its own **Refine when a check reaches**, 50 by default, not measured yet. See [Kev 4B](docs/two-models.md).

### Changed

- **One link on the Model tab.** With two models on, the Model tab shows only the link for the second model you picked, such as **What is Jev?**, instead of a link for every model.

### Fixed

- **The row of tabs let the settings show through it on a fast scroll.** On a fast scroll, mostly on a phone, the row of tabs reached the top before its solid background went on. For that moment the settings under it showed through, and the row looked choppy. It also lost its background for a moment each time the panel was redrawn while you were scrolled down. The background now goes on as soon as the search box has scrolled away and the row is held at the top, and not before. In Chrome and Edge the browser does this in the same moment as the scroll. It stays on when the panel is redrawn.
- **Span-01 Lite, paid was not paid.** On OpenRouter it costs nothing at the moment, the same as the free one. What sets it apart is that OpenRouter's limits for free models do not apply to it. It is now called **Span-01 Lite, without the free limits**. The model it sends is the same.

---

## 1.26.2

_2026-10-01_

### Fixed

- **With one side picked in What to refine, the Prompt tab first showed the other side's prompt.** After changing **What to refine** with the panel open, the Prompt tab drew the blocks of the prompt that was hidden. A block's fold arrow then needed a second press before it folded. The tab now shows the right prompt from the start, and one press folds a block.

---

## 1.26.1

_2026-10-01_

### Changed

- **Clearer wording on blank samplers and on Whatever my connection is set to.** A blank sampler is not sent, so Lumiverse uses the value from your preset. With a different connection picked under **Refine using**, Lumiverse decides which preset that is. **Whatever my connection is set to** uses the thinking setting saved on the connection, or your own thinking settings if the connection has none. Nothing about how a refine is sent has changed.

### Fixed

- **The row of tabs lost its background after coming back from another drawer tab.** Scrolled down, away to another extension's tab and back, the row stayed at the top with the settings showing through it. It now gets its solid background back as soon as it is on screen again.
- **Hiding settings and presets in the Log left some lines showing.** Loading a preset or a model setup, built-in ones included, putting back what one replaced, putting the prompt back to the default, a reset, and model setups moving to or from your account all still wrote a line. These are now hidden with the rest, and the choice under **Show in this list** is called **Settings, presets and model setups**.
- **What to refine left the button on every message alone.** With **Replies only**, the button still showed on your own messages and refined them. With **Your messages only**, it still showed on replies. The button now shows only on the messages that are refined.
- **What to refine left Refine what I am typing in the floating button's menu.** With **Replies only**, the panel and the Extras menu hid it, and the floating button's menu still offered it. It is hidden there too now.
- **A refine on the side that is off is refused however it is asked for.** Refining part of a message on that side, for example, now says that only replies, or only your own messages, are refined, as set in **What to refine**.

---

## 1.26.0

_2026-10-01_

### Added

- **Your own messages can be refined the same ways as replies.**
  - **Refine my latest message** refines the last message you sent in this chat. It is above the tabs, in the floating button's menu and in the Extras menu.
  - **Refine all my messages here** goes through every message you sent in this chat, one model call each. It asks before it starts. It is above the tabs and in the floating button's menu.
  - Both use the prompt under **For your messages**. Neither is ever done automatically.
- **Every way to refine**, a table in the settings docs, lists each thing you can refine, every place its button is, and what setting it needs. See [Every way to refine](docs/settings.md#every-way-to-refine).
- **Keep the eye still**, on the Setup tab. Every eye this extension draws stays shut at rest, and opens without moving while a refine runs. It is off by default.
- **Show in this list**, under **What it has been doing** on the Log tab. Untick a kind of line to hide it: what the second model decided, replies left alone, or settings and presets. Hidden lines are still kept for a problem report.
- **What to refine**, on the Setup tab: replies and your messages, replies only, or your messages only. The side you do not refine is hidden, including its buttons, its menu entries and its prompt. See [Setup](docs/setup.md).
- **Several rewrites at once**, on the Limits tab, off by default. Each try writes 2 to 5 rewrites at the same time and keeps the first that passes every check. The rest are stopped. Each rewrite costs a call. See [Several rewrites at once](docs/guardrails.md#several-rewrites-at-once).
- **Rerolls added by Auto Retry are refined.** Auto Retry 5.11.0 can add a reroll itself with **Several tries at once**. Lumiverse does not announce that reroll as a finished reply, so Auto Retry tells Auto Refine, and the automatic pass refines it like any new reply.

### Changed

- **The row of tabs stays at the top.** When you scroll down a tab, the row of tabs (Prompt, Context, Model, Limits, Log, Setup) stays at the top of the drawer, so you can switch tabs without scrolling back up. It goes back to its own place when you scroll back to the top.
- **What is Jev? and What is Span? only show with two models.** With one model there is no second model to read about.
- **The buttons above the tabs are in two groups**, **Replies** and **Your messages**, in two even columns. The automatic switch is now in the **Replies** group and reads **Refine every new reply automatically**.
- **Refine what I am typing is grayed out with the other buttons** while the panel waits to be told which chat you are in. It used to stay lit, so the buttons above the tabs were not all in the same state.
- **Easier to use on a phone and with a mouse.** On a phone, the **?** buttons, the fold arrows on prompt blocks and the links are at least 32 pixels, and a switch answers a tap just around it. With a mouse, the switches, lists, two-way choices and links light up when you point at them.
- **Shorter descriptions.** About half of the descriptions under the **?** buttons are shorter and plainer. Some docs pages are reworded to be clearer.
- **Pop-ups appear with no animation.** The before-and-after card, the dim behind it and the full-size editor used to rise, grow or fade in. They now appear at once. The description under each **?** still fades in and out.
- **The built-in reply prompts catch more stock patterns.** Their list of phrases now also names movement graded instead of shown, such as "deliberate" or "with practiced ease", feelings that flood or wash over somebody, feelings stamped as real, weather that matches the mood on cue, the narrator ruling on a line after it is said, and corrections that climb, such as "more than cold, frozen". The Prompt tab says the built-in prompts have changed. Your own prompt is not touched until you load a built-in one.

### Fixed

- **Refine every reply in this chat, in the floating button's menu, started without asking.** The button above the tabs always asks first, since the run costs a model call per reply. The menu now asks the same question. It also says so when a refine is already running or no chat is open, instead of starting anyway.
- **The examples in the empty Address and Model name boxes were for Jev even with Span picked.** With **Another address** chosen, they now show an example for the second model you picked.

---

## 1.25.0

_2026-09-27_

### Added

- **A key is kept for each host.** Switching between Jev and Span, or between hosts, no longer means pasting a key again.
  - Picking a host uses the key saved for it. The key box is named after the host, such as **Key for OpenRouter**.
  - A key belongs to the host, not the model. An OpenRouter key is used for Jev and for Span on OpenRouter.
  - **Keys are saved for**, under the box, lists the hosts that have a key.
  - **Forget key** deletes the key for the host shown and keeps the others.
  - **Another address** keeps a key for each address. A different address, such as one from imported settings, has no key until you save one for it.
  - The key you already saved is kept. It is moved to the host you have picked the first time it is used.

### Fixed

- **A host that repeated your key in an error message could put it in the Log.** From there it could go into a bug report. The key is now taken out of anything a host says, and shows as [your key].
- **Another address sent your key over plain http:// when the address used it.** Over http the key could be read on the way.
  - The key is now only sent to an https:// address, or to an http:// address on the same computer: localhost, 127.0.0.1, [::1] or host.docker.internal.
  - For another http:// address you run yourself, such as another Docker container, switch on **Let the key go over http://** under the address. It is off by default.
  - Any other address gets a line in the Log and under **Test** that says why.

### Changed

- **Refine when a check reaches is lower for both second models.** Both often give a low score to a check they find true in the reply, and the old lines left many of those replies alone. A check they find false scores close to 0. See [What the second model checks](docs/two-models.md#what-the-second-model-checks).
  - **Jev: 30 by default, not 50.** Jev often scores a check it finds true at only 30 to 35 percent.
  - **Span: 15 by default, not 25.** Span often scores a check it finds true at only 15 to 25 percent.
  - With two models on, and your line still at the old default for the model you picked, a line above the tabs offers the change. Press **Take it**, or **Keep mine**.

---

## 1.24.0

_2026-09-27_

### Added

- **Refine when a check reaches is kept for each second model.** Span has a line of its own, 25 by default, since Span gives lower scores than Jev on the same reply. The panel shows the line for the model you picked. A line you set yourself before this version is used for Span too until you change it. See [What the second model checks](docs/two-models.md#what-the-second-model-checks).

### Changed

- **Jev's line is 50 by default again.** The line of 40 in 1.22.0 was set from Span's scores, which run lower than Jev's. With two models on, Jev picked, and Jev's line still at 40, a line above the tabs offers the change. Press **Take it**, or **Keep mine**.

---

## 1.23.0

_2026-09-27_

### Added

- **Every fixed text sent to a model can be read and changed in the panel.** Each box has a button beside it that puts the built-in text back.
  - **How it asks**, under **Also check for worn-out phrases**: the check sent with the worn-out phrases.
  - **What the refine model is told about the checks**, on the Model tab: the lead-in to `{{checks_found}}`. `{{second_model}}` and `{{checks_line}}` in it become the model's name and your line.
  - **What the model is told about the stand-ins**, on the Limits tab: the text `{{protect_notes}}` puts in.
- **What it compares**, a box under **Also compare with the reply before it**, with its own **Use the built-in checks** button. It holds the checks that compare a reply with the one before it, so you can change them. See [Comparing with the reply before it](docs/two-models.md#comparing-with-the-reply-before-it).

### Changed

- **The checks that compare a reply with the one before it are clearer, and there are two more.** They say what repeating looks like, each with an example. The new ones ask whether a reply opens the same way, or ends the same way, as the one before it.

---

## 1.22.0

_2026-09-26_

### Added

- **A guide to writing checks for the second model.** It scores whether the statement you wrote is true of the reply, and does not stretch a check to cover what you meant. The guide says how to write checks it can answer. See [How the second model reads a check](docs/two-models.md#how-the-second-model-reads-a-check).
- **The panel says the second model can be wrong.** The hint under **How many models** says so, and so does the README. When a reply is left alone, the decision card on the Log tab says the second model can be wrong, and how to refine that reply anyway. The docs have a section on the mistakes it makes and what to do about them. See [It can be wrong](docs/two-models.md#it-can-be-wrong).

### Changed

- **Refine when a check reaches is 40 by default, not 50.** At 50, a reply with a problem the second model was not sure of was left alone. A clean reply still scores well under 40. With two models on, and the line still at 50, a line above the tabs offers the change. Press **Take it**, or **Keep mine**.
- **The built-in checks are rewritten for how the second model scores them.** Each one names what to look for on the page, with examples. The check for the negation trick now names both forms, so a line about an action, such as "she didn't just leave, she ran", is caught, not only "it wasn't a request, it was a command". The two checks that asked for a judgment, about feelings the actions already show and about strained comparisons, are gone. Two new ones match rules in the built-in reply prompts: an action followed by a comment on how it came out, and an action started then taken back. With two models on, and the checks you started with, a line above the tabs offers the new ones. Press **Take it**, or **Keep mine**.

### Fixed

- **Update selected said it updated when nothing had changed.** This is on saved presets and saved model setups. When the one picked already holds the settings on the panel, the line beside the buttons now says so, and nothing is saved. It works the same way as a name already in use.
- **Put it back said it put something back when nothing had changed.** When what is on the panel is already what was there before the load, the line now says so.

---

## 1.21.1

_2026-09-26_

### Fixed

- **Span on OpenRouter answered with a 400.** OpenRouter takes Span's state as a conversation: the reply as the assistant's turn, and the reply before it, when it is sent, as the turn ahead. It was sent the named fields Jev takes. The checks are now also put in words for it, the same as on Respan's own API.

---

## 1.21.0

_2026-09-26_

### Added

- **Span, a second choice for the second model.** Span is a scoring model from Respan. Pick it under **Which second model** in **One model or two**. It answers the same checks as Jev. See [Two models](docs/two-models.md).
- **Which Span.** Span-01 Lite, free, Span-01 Lite, paid, and Span-01. On Respan's own API these are called span-01-free and span-01-pro. See [Which Span](docs/two-models.md).
- **Respan as a host**, under **Where it is reached**, while Span is picked.
- **Another address takes Respan's scores format.** An address ending in `/scores` is sent the kind of request Respan's own API takes. See [Another address](docs/two-models.md).
- **What is Span?**, a link on the Model tab to Respan's page introducing Span.
- **Also compare with the reply before it**, in **One model or two**, off by default. On, the second model is also sent the reply before the one it reads. Three checks are added for you: whether the reply has the same events in the same order, has the characters speak in the same order, or describes the surroundings again with the same details. Your own checks can name it too, as `previous_reply`. See [Comparing with the reply before it](docs/two-models.md#comparing-with-the-reply-before-it).
- **`{{checks_found}}`**, the macro for what the checks found. It works the same whichever second model is picked, and its lead-in names that model.

### Changed

- **The two-model settings are no longer named after Jev.** **Where Jev is reached** is now **Where it is reached**. **What Jev checks** is now **What the second model checks**. **Let Jev check refines you start yourself** is now **Let it check refines you start yourself**. **Have Jev check the rewrite** is now **Have it check the rewrite**. The key box, the status lines, the Log and the **What Jev decided** card use the name of the model you picked.
- **The block What Jev Found is now called Checks Found**, and its tag is `<checks_found>`. The Prompt tab says the built-in prompts have changed. Load a built-in prompt for replies again to get it.
- **`{{jev_found}}` is replaced by `{{checks_found}}`.** A block you saved with `{{jev_found}}` is switched to `{{checks_found}}` when it is loaded, so it keeps working.
- **The Two models page is now [docs/two-models.md](docs/two-models.md)**, and covers both models.
- **A refused call now says more.** The Log and the Test line give the status the host sent and the host's own message. A wrong key reads as "the key was refused (401: ...)". A host that turns your account away, such as Respan before Span-01 is switched on for it, reads as "turned the call down (403: ...)".

- **Making your own prompt explains where thinking steps go.** It says why they work best at the end, after the passage, and why the built-in prompts that think put them in **Hand It In**. See [More ways to make it work better](docs/rules.md#more-ways-to-make-it-work-better).

### Fixed

- **The macro list did not say which permission `{{memories}}` needs.** It said the block is empty where "the permission" is not granted. It now names the Chats permission.
- **The hint under How many models said a refine you start yourself is never held back by Jev.** With **Let Jev check refines you start yourself** on, Jev can leave such a reply alone. The hint no longer says this. The switch has its own hint.

---

## 1.20.0

_2026-09-26_

### Added

- **Two more checks for Jev.** One finds the negation trick, as in "it wasn't a request, it was a command". The other finds a reply that ends by turning to you with a question, such as what you do next. Both match rules the built-in reply prompts carry. See [What Jev checks](docs/two-models.md#what-the-second-model-checks).

### Changed

- **Jev's first three checks are narrower.** "Repeats a word" and "stock phrases that turn up in many stories" were true of almost any reply, so Jev sent nearly every reply to be refined. They now ask about a repeated phrase, or three or more sentences in a row that start the same way, and give examples of stock phrases. The check about feelings now counts only a feeling the character's actions already show.
- **With two models on, and the checks you started with, a line above the tabs offers the new checks.** Press **Take it** to use them, or **Keep mine**. A space at the end of a line or an empty line does not count as a change. Checks you wrote yourself are not touched, and nothing is said about them.

### Fixed

- **Use the built-in list gave no sign it was pressed when the box already held the built-in list.** This is on the two boxes for where the input box is and your next / swipe button. A line beside the button now says it is already the built-in list, and nothing is changed. It works the same way as a name already in use when you save a preset.
- **Use the built-in checks said so in a pop-up.** When the checks are already the built-in ones, it now says so on the line beside the button. A space at the end of a line or an empty line no longer counts as a change.

---

## 1.19.4

_2026-09-26_

### Fixed

- **Give up waiting after did not work while the tab was in the background.** On a phone, a tab left idle has its timers paused. So a refine could show "Thinking, 1175s" with the limit set to 1000. The limit is now checked against the real time while the panel runs, and again as soon as you come back to the tab. If the tab was in the background, the message says so and asks you to check the reply, since a reply that finished while the tab was asleep can miss the panel.

### Changed

- **A new page says what to use.** [What to use](docs/recommended.md) lists the prompt, model, thinking and sampler settings that work well for most people. It also says when to turn thinking on, and what to do when a refine is slow or changes too much.

---

## 1.19.3

_2026-09-26_

### Fixed

- **The Finish did not say whose choice the ending is.** It said "the writer's call", and "writer" is used nowhere else in the prompts, so a model could read it as you or as itself. It now says whoever wrote the passage picked the ending.

### Changed

- **The paragraph about adults is reworded.** It now says that sex scenes are between adults, 18 and older. A sexual scene involving anyone younger, or anyone written to seem younger, is handed back unedited with a note saying why. It no longer uses alarm words, which can make a model refuse to edit a scene between adults. What it protects is the same. See [The one thing they do not edit](docs/prompt.md#the-one-thing-they-do-not-edit).
- **The built-in prompts use the word "call" far less.** It was in most blocks. Two blocks in the prompts for your own messages are renamed: **Not Your Call** is now **Hands Off**, and **The Call** is now **The Ruling**.
- **The two plain built-in prompts no longer ask the model to check its work.** A model that does not reason writes its answer once from start to end. It has no step to score in its head, look again or reread. So **A judge** and **A line judge** now say what to change and what to leave, as rules it can follow while it writes:
  - Their **Scorecard** block says to change only a line that clearly breaks a rule and could be quoted. A line in doubt stays. It no longer gives scores out of 100.
  - **Clean Run** says the rewrite comes out about as long as the original, or shorter. It no longer says to look again.
  - **Echoes** and **Rhythm** no longer ask for a second read.
  - **A line judge** ends its list of faults with one fix shown before and after.
  - The two that think keep their scores and their review steps. **Roll Call**, which all four share, now opens without "before you start cutting".
  See [The scorecard](docs/prompt.md#the-scorecard).
- **The guide to making your own prompt has a new section.** [More ways to make it work better](docs/rules.md#more-ways-to-make-it-work-better) covers using one name for each thing, describing a limit by what is allowed, watching your own repeated words, and giving the model a bar to clear. **Match your model** now says how to write for a model that does not reason.

---

## 1.19.2

_2026-09-25_

### Fixed

- **Worn Out counted color tags as a worn-out phrase.** A reply with dialogue in a `<font color>` tag gave phrases like "font color font he said". The quote marks inside the tag also made the dialogue check miss a spoken line. HTML tags are now taken out before anything is counted. Reported by a Discord user.
- **Worn Out broke accented words and skipped other alphabets.** Only the letters a to z were read as letters. So "café" was counted as "caf", and a chat in Russian or Greek was never counted at all. Letters in any alphabet are now read as letters. The check that catches a softened rewrite reads them the same way, including words you add to it.
- **Worn Out counted a reply's own thinking.** Reasoning written in the message was counted along with the story. It is now left out.
- **A refine was dropped when the thinking was moved out of the reply.** Refine checks that a reply did not change while it was being rewritten. Moving the thinking into the Reasoning box while a refine ran counted as a change, so the refine was dropped. Now a change to the thinking alone is allowed. The refine is saved without the thinking that was moved out.
- **Worn Out counted trackers and status lines.** Lines a card prints in every reply, such as `Mood: tense`, `HP 10/10 | Coins 12` or `[Time: evening]`, came back as worn-out phrases. Table rows, lines split by `|`, lines in brackets or braces, `【】` brackets and short label lines are now left out of the counting.

## 1.19.1

_2026-09-25_

### Fixed

- **Saying yes to a refine could fail with "that message is gone".** Reported by a Discord user. With **Ask before saving a refine** on, a refine started with **Refine the latest reply** could not be saved. When the panel had no id for the latest reply, the question you were asked held no id either, so the yes looked for a message with no id and found none. The question now holds the id of the reply that was refined.
- **Thinking that was cut off could be refined as the reply.** A reply that was only reasoning, written in the message and cut off before its closing tag, was sent to the refine model as the passage. A thinking tag with nothing closing it is now treated as the model working, and that reply is left alone.
- **Fixed again: a refine you start is said once in the Log.** 1.19.0 fixed this for a refine started on a message, and missed one case. A refine started with **Refine the latest reply**, when the panel had no id for that reply, was still said twice. The result of that refine now names the reply it refined, so the two lines are matched.

## 1.19.0

_2026-09-25_

### Added

- **The built-in prompts score a passage before they change it.** All four ask the model to score each area out of 100, and each score has to rest on a line it could quote. Only areas under 85 are changed. A line the model is not sure about is left alone. The two for a model that thinks write the scores down, and they are kept under **What the model worked out** on the Log tab. The two plain ones score without writing the scores out, and send back only the rewrite. See [The scorecard](docs/prompt.md#the-scorecard).
- **Roll Call**, a block in all four built-in prompts. It keeps every line with its speaker, and each character's way of talking, in a scene with one character or several. In the prompts for replies it also keeps a name or a plain speech tag where it is the only thing saying who is talking, and uses a name where a pronoun could mean two people.
- **A step-by-step guide to making your own prompt.** It shows how to start from a built-in prompt, find what annoys you, group it by kind, keep it short, match your model, add your own taste, and test it. See [Making your own prompt](docs/rules.md). It starts with what every prompt must have to work.
- **The docs warn about prefills and samplers.** Many newer models no longer accept an Assistant block at the end of a request, or some sampler settings. The docs say when to avoid both, and what to do if a refine fails because of them. See [Roles](docs/prompt.md#roles) and [Sampler settings](docs/prompt.md#sampler-settings).
- **The Log says when what Jev found went to the refine model**, with how many checks, such as "what Jev found went to the refine model: 2 checks". It also says so for the second refine that **Have Jev check the rewrite** can start. A real request is not shown anywhere else, so this is how to tell it was sent. See [Passing on what Jev found](docs/two-models.md#passing-on-what-the-checks-found).

### Changed

- **The Prompt tab tells you the built-in prompts have changed.** Your own prompt is not touched. To get the new blocks, load a built-in prompt again.
- **The four built-in prompts have new names.** The line edit is now **A judge**, and The copy edit is now **A line judge**. The versions for a model that thinks are **A judge that thinks** and **A line judge that thinks**. A prompt you had picked, or named as a pass, follows the new name.
- **The built-in prompts are written around a scorecard.** The model is the judge on a reply, and the line judge on your own writing. Each block is named after the tag it holds, and several were renamed:
  - Your Role is **The Judge** in the prompts for replies, and **Line Judge** in the prompts for your own messages.
  - Phrases to Cut is **Instant Penalties**, Words to Cut is **Dead Weight**, Repetition is **Echoes**, Speech is **Dialogue**, Bodies and Feeling is **Body Language**, and How It Ends is **The Finish**.
  - What to Leave is **Clean Run** in the prompts for replies, and **Not Your Call** in the prompts for your own messages.
  - The Standard is **The Bar**, Where to Look is **Hot Spots**, Restraint is **No Extra Credit**, and Before You Answer is **Review the Tape**.
  - What to Mend is **Clear Faults**, The Test is **The Call**, and The Way They Write is **Their Voice**.
  - Copy These Exactly is **Out of Bounds**, and How to Answer is **Hand It In**.
  - Your Characters is **Cast Sheet**, The User's Characters is **Player Sheet**, What Is True is **World Facts**, Earlier Pages is **Earlier Turns**, What Has Happened is **Memories**, Already Worn Out in This Chat is **Worn Out**, The Reply Around It is **Reply Around It**, and Passage to Refine is **Passage**.
  - What each block asks for is the same, apart from the changes listed here.
- **The built-in prompts say plainly that the tone is yours.** Gentle, sexual or violent, a passage comes back at the strength it went in. A gentle scene gets no heat added, and sex, gore, swearing and insults keep their plain words.
- **The built-in prompts are written the way a person talks.** They use contractions, some swearing, and sentences of different shapes, so they do not read like the writing they exist to fix. What they ask for is the same. The lead-in before what Jev found now says to treat each check as a lead to check.
- **Instant Penalties is shorter and catches more.** It lists kinds of stock writing with a few examples each, instead of every phrase. New kinds: fancy stand-ins for plain words, office and math talk in fiction, the negation trick, do-then-undo, and saying the same thing twice. **Dead Weight** also catches hedges like "something like fear" and two adjectives stacked on one noun. **Body Language** also cuts filters like "she noticed". Truly and utterly join **Dead Weight**.
- **A plain speech tag that only says who is talking is kept** in a scene with two or more people. The line edit, now A judge, took out tags such as "she asked" before, which could leave nothing to say who spoke.

### Fixed

- **Passes and phrases typed into their boxes did nothing.** **The passes, in order** and **Phrases to leave alone** saved what you typed as one piece of text, and the refine only reads a list. So typed passes never ran, and typed phrases were still reported. Both now save a list, one line to an entry, and anything already saved as text is read back as a list.
- **A group chat labeled every reply in the run-up with the chat's first character.** Each reply is now labeled with the character who wrote it. The card sent with a reply is also the card of the character who wrote it, not always the chat's first one.
- **A refine you start was said twice in the Log.** It wrote "refined a reply in" and "refined a reply on request in" for the same reply, and could show two toasts. It now says it once.
- **Show me the request left out the worn-out phrases.** It never worked out `{{overused}}`, so the **Worn Out** block was always empty there and left out, while a real refine sent it. The preview now works the phrases out the same way a refine does.
- **Show me the request showed the wrong prompt with several passes on.** It built the prompt on the Prompt tab, which a refine with several passes never sends. It now shows the first pass as it would go out, and names every pass in order.
- **Show me the request left out What Jev Found without saying so.** A preview never asks Jev, so the block was empty and left out, and the request looked as if the findings were never sent. The card now says the block is left out here, in the plain view and in **Raw**, and that the Log says when a real refine sent it. The README and the docs no longer call the preview exactly what is sent. See [Seeing what gets sent](docs/prompt.md#seeing-what-gets-sent).

---

## 1.18.0

_2026-09-24_

### Added

- **What Jev Found**, a block in both built-in prompts for replies, switched off. With two models, it hands the refine model the checks Jev found in the reply, strongest first, with their scores. A short lead-in says each one is a lead to check, not an order, since Jev can be wrong. The block is left out whenever Jev did not read the reply. See [Passing on what Jev found](docs/two-models.md#passing-on-what-the-checks-found).
- **`{{jev_found}}`**, the macro that block uses, for a prompt of your own.
- **Have Jev check the rewrite**, in **One model or two**, off by default. On, Jev also reads what the refine model wrote. If a check still reaches your line, the reply is refined once more with what Jev found in the rewrite. It happens once, and costs one more Jev call per refine. See [Having Jev check the rewrite](docs/two-models.md#having-it-check-the-rewrite).
- **The One model or two card says when nothing takes what Jev finds**, and where to switch it on.

### Changed

- **The Prompt tab tells you the built-in prompts have changed.** They now hold What Jev Found. Your own prompt is not touched. To get the new block, load a built-in prompt for replies again.
- **Use the shipped list is called Use the built-in list.** The button on **Where the input box is** was renamed in 1.13.0, and that version did not say so. It does the same thing.

### Fixed

- **The Jev switch did not say it covers Refine every reply here.** **Let Jev check refines you start yourself** has always covered it, but the hint and the docs named only **Refine the latest reply** and the button on a message. Both now say so. With the switch on, Jev reads the replies one at a time, and only the ones it picks out are refined. See [When Jev is asked](docs/two-models.md#when-it-is-asked).
- **The docs did not say why Refine when a check reaches stops at 99.** They now explain both ends: at 100 nearly every reply would be left alone, and at 0 every reply would be refined, with a Jev call paid for either way. See [What Jev checks](docs/two-models.md#what-the-second-model-checks).

---

## 1.17.0

_2026-09-24_

### Added

- **Let Jev check refines you start yourself**, in **One model or two**, while two models are on. Off by default, so a refine button goes straight to the refine model as before. On, Jev reads the reply first when you press **Refine the latest reply** or the button on a message, and a reply it finds nothing wrong with is left alone. A selection and your own messages are never sent to Jev. See [When Jev is asked](docs/two-models.md#when-it-is-asked).

### Fixed

- **Fixed again: a built-in prompt stays locked.** 1.14.0 fixed this for switching tabs and lists, and missed one case. Picking one of your own presets under **For replies** also changed **For your messages**. It loaded the prompt for your messages saved in that preset, and it named your preset on that list too. So the prompt for your messages was no longer grayed out, even when it was a built-in one, and could be typed over. Now picking a preset names it only on the list you are on, and loads only that list's prompt. **Put it back** shows on that list only. See [Presets](docs/prompt.md#presets).
- **Two preset saves close together could leave the older one in your account.** Saves of your presets and model setups could finish out of order, so the next load from your account brought back the older copy. They are now written one at a time, in the order you made them, the same as your settings.
- **The panel could miss your account's settings for a whole visit.** If it opened before the extension's server side had started, its request for your account's copy got no answer, and it was not asked again. The panel then ran on this browser's copy, which can be older, and the next change you made saved that older copy to your account. Now the panel asks again as soon as the server side is ready. See [How settings are saved](docs/settings.md#how-settings-are-saved).

---

## 1.16.1

_2026-09-24_

### Fixed

- **The hint under How many passes a refine makes** no longer says that two cheap passes often beat one expensive one. That was never measured. It now says what the setting does and what it costs.

---

## 1.16.0

_2026-09-24_

### Added

- **Test shows its answer in What Jev decided**, on the Log tab, marked as a test. See [Reading a test](docs/two-models.md#reading-a-test).
  - The score for the test question, and which Jev answered.
  - The address the test went to, the format it was sent in, and the model name it asked for.
  - What the host said the test cost, or that it reported no cost.
  - If the test failed, why, and where it was sent.
  - A test is not counted as a reply Jev read.
- **The Expand editor comes up smoothly.** The dimmed background fades in, and the editor rises a little and grows into place as it fades in. It is the same entrance Auto Retry's dialogs make. If your device is set to reduce motion, it just appears.

### Fixed

- **An older prompt could come back.** Opening Lumiverse on a device saved that device's copy of your settings to your account before your account's copy was read. A phone opened after you changed a prompt on a computer put the old prompt back on every device. Now only a change you make is saved to your account, changes are saved in the order you made them, and a tab you come back to after a while loads your settings from your account again. See [How settings are saved](docs/settings.md#how-settings-are-saved).
- **The refine buttons lit up on the home screen.** A reply or a refine finishing in a chat that was not open, such as one you had just left or one in another tab, made the panel act as if you were in that chat. The buttons now stay grayed out until a chat is open.
- **A deleted block stuck and then jumped shut.** The space it leaves now starts closing straight away. The same goes for every row that closes when a switch turns it off.

### Changed

- **Folding a block on the Prompt tab has no animation.** A block opens and closes at once. Deleting a block still closes its space over a moment.

---

## 1.15.0

_2026-09-23_

### Added

- **Which Jev.** In **One model or two**, under **Where Jev is reached**. Pick **The latest Jev**, **The preview Jev**, **Jev 1.13 exactly**, or **A name I type**. See [Which Jev](docs/two-models.md).
  - The latest moves to each new Jev by itself, so its answers can change. Jev 1.13 exactly keeps them steady.
  - The preview runs ahead of the latest when TypeSafe has a preview build. Only TypeSafe names one, so it is only offered when the host is TypeSafe.
  - A name you type is sent as you typed it, for a host that renames Jev.

- **What Jev decided**, a card on the Log tab while two models are on. It shows the last reply Jev read: each check with its score as a bar, the line marked on each bar, whether the reply was refined, which Jev answered, and the cost. It also counts, since the page opened, how many replies Jev left alone, which is how many refines you did not pay for. See [Reading what it decided](docs/two-models.md#reading-what-it-decided).

- **What is Jev?**, a link on the Model tab to TypeSafe's own introduction to Jev.

- **The Log names the Jev that answered**, for example "Jev (jev-1.13.0) says leave it". **Test** names it too.

- **Another address takes OpenAI and Claude format addresses.** An address ending in `/chat/completions`, `/responses` or `/messages` is sent the kind of request that format takes. The address and model name boxes show an example, and [Another address](docs/two-models.md) lists the addresses known to work.

### Changed

- **Two models use the latest Jev by default.** Until a new Jev comes out, that is the same Jev 1.13 as before. Pick **Jev 1.13 exactly** to stay on it.

---

## 1.14.0

_2026-09-23_

### Added

- **Two models, a beta.** On the Model tab, under **One model or two**. With two, a small model called Jev reads each new reply first and checks it against a list you write. The reply is refined only if a check reaches the line you set, so replies that are already fine cost nothing. See [Two models](docs/two-models.md).
  - Jev is reached through OpenRouter, NanoGPT, TypeSafe, or another address.
  - Your Jev key is kept in Lumiverse's secure store, never in your settings or an export.
  - If Jev cannot answer, the reply is refined as normal, and the Log says why.
  - A refine you start yourself never goes to Jev.
  - **Use the built-in checks** puts the starting checks back, and changes nothing else.
  - It needs a new permission, `cors_proxy`. Refusing it only affects two-model mode.

- **Seconds between automatic refines**, on the Limits tab. A reply that arrives too soon waits for the gap, with a countdown, and is then refined. **Stop** ends the wait. It is 0, no gap, by default.

- **`{{charGroupFocused}}` in the list of macros.** In a group chat it is the name of the character whose turn it is.

### Changed

- **The built-in prompts name their one exception.** They now tell the model not to edit sexual content involving anyone under eighteen, or anyone written as a child, and to hand that passage back unchanged and say why. Your reply is then left as it was. A younger character in a scene with nothing sexual in it is edited like anyone else. The panel tells you the built-in prompts have changed. Your own prompts are not touched.

- **Each preset keeps its own folds.** Folding a block in one preset no longer folds it in presets saved from it. A copy you save keeps the folds you had, and a rename keeps them too.

- **The Fold all button fits on one line.** It says **Fold all** or **Open all**, with a count of how many blocks are folded beside it.

- **A passage handed back with a reason says so.** When the model returns a passage unchanged and explains why, the Log says that, instead of "it already read well". The model's words are under **What the model worked out**.

- **Clearer empty boxes.** An empty block asks "What do you want this block to tell the model?" and its name box asks "What is this block called?". The preset name box says "A name for this preset" instead of "A name for this setup".

- **A snip says it cost nothing.** **Take out what I selected** never calls a model, and the message after one now says so.

- **Only a switch flips a switch.** Pressing the words next to a switch, or the space beside the automatic switch, no longer changes it. Only the box does.

- **The README says exactly how the one exception works.** The code does not judge your story, keeps no list of words about it, and blocks nothing on its own. The exception is one paragraph in the built-in prompts, quoted in full in the docs.

- **Shorter descriptions in the panel.** Card intros and the longest descriptions behind **?** are cut to a sentence or two. The detail is in the docs.

- **The docs are written in plain language:** shorter sentences, lists and numbered steps, with the README kept to a short front page.

- **The comments on the refusal checks say what the words about age are for:** a model that misreads an adult character as a minor.

### Fixed

- **Take out what I selected works every time.** Reported by a Discord user. With refines added as swipes, a snip was also added as a swipe you could not see, and after that every snip looked broken. A snip now always edits the text on screen.

- **Thinking that starts in the prompt is kept out of the refine.** Some presets open the reply inside the thinking tag. That thinking was sent to be rewritten like prose. It is now held back and put back unchanged.

- **A built-in prompt stays locked.** Changing drawer tab, leaving the panel alone for a while, or switching between **For replies** and **For your messages** could unlock it, so you could type over it. Each list now remembers its own prompt.

- **With the automatic pass off, new replies no longer show up in the Log.** It said "left a reply alone" for every reply, which looked like it had tried. It also stopped the spinner of a refine you started yourself if another reply arrived.

- **Renaming a preset or setup to its current name says so**, instead of "Renamed.".

- **Tab names are no longer cut short.** On a phone, **Prompt** and **Context** showed as "Pro…" and "Cont…", and **Context** could be cut short in the drawer on a computer too. Each tab now starts at the width of its name.

- **An install shared by several accounts uses each account's own settings.** It used one set for everyone, from whichever account's panel sent settings last. Now a refine uses the settings of the account that asked, or whose chat it is. Refines from different accounts take turns, and the panel says when one is waiting.

---

## 1.13.0

_2026-09-19_

### Added

- **Your next / swipe button**, a box under **Add the refine as a swipe instead of writing over the reply** on the Limits tab. It is built the way **Where the input box is** is built: CSS selectors separated by commas, tried in the order you write them, with **Test**, **Use the built-in list**, and every selector listed under the box with the one in use highlighted.

  The refine is written into the message either way, and Lumiverse is told the new swipe is the one to show. Where a build draws it on its own, nothing here is pressed and the box never matters. Where a build leaves the reply you already had on screen instead, the arrow is now pressed for you, so what you are looking at is the refine rather than the writing it was put in beside. That press is what the box aims, and an update that renames those arrows is something you can correct on the day rather than wait out.

  It is pressed once, and only while the writing the refine replaced is still on screen. The same arrow asks Lumiverse for a fresh reply when there is no swipe ahead of it, so it is never pressed on the chance that it helps.

### Changed

- **Reroll is called swipe.** The switch, its explanation and the page about it all said reroll for something Lumiverse itself calls a swipe. Nothing about what it does has changed.

### Fixed

- **Every part's switch in a built-in prompt stays live.** Loading one locked the whole card, switches included, and two of the parts come switched off. **What Has Happened** is one of them, so putting your memories into a built-in prompt meant saving a copy under your own name to reach a switch that was sitting right there. A switch chooses which parts go to the model, and it does not rewrite a word of what they say, so it is not what the lock is for.

- **Back to the default grays the boxes out again.** Pressing it put the built-in words back and left the boxes open to type in, which read as a prompt of your own and was not one. The picker is what the lock reads, and it was being set after the card had already been drawn.

- **The automatic switch keeps its place while you search.** It sat in the same row as the buttons above it, so where it landed depended on how much room those buttons had left, and a search that found nothing moved it. It now has a line of its own under them.

- **A refine gives up by the second you set it.** Waiting out a provider that would not take the call gave the watchdog a fresh deadline each time it waited, so a run that waited several times could pass the limit and keep going. The limit is now counted from the moment the refine started, and the waits are added to it once.

- **The eyes in the panel read in step with the ones in the chat.** Each mark started its animation from the moment its own element was built, so a mark drawn later ran behind the rest and the panel's looked as though it were moving the other way. Every mark now joins the sweep already in progress.

- **No button stands under a message you are editing.** Opening a message for editing takes its row of actions away and leaves the footer behind, so the button fell back to the footer and sat on its own under the editor. There is nothing for it to do there either, since what it would work on is the reply as it stands saved rather than the text being typed over it. It comes back when the editor closes.

- **The button comes back with the rest of the row.** Closing an editor put Lumiverse's own buttons back at once and this extension's a quarter of a second later, so it arrived beside controls that were already sitting there. Everything else the page redraws is still answered at the old pace, since a chat that is streaming changes constantly and none of that is worth answering that quickly.

- **The mark on the drawer tab keeps blinking while you change tab.** That one is drawn by Lumiverse rather than by this extension: it is handed over once and written out again whenever the sidebar is redrawn, which is every time you change tab. The copy that came back was resting shut in the middle of a refine the rest of the marks were still reading through, and nothing told it otherwise until the refine ended.

  Any mark redrawn while a refine is running is now caught as it arrives, before the browser has drawn it, and put back into the sweep at the point the others have already reached. So there is no frame where it sits still and none where it jumps.

---

## 1.12.0

_2026-09-18_

### Added

- **Where the input box is**, a new card on the **Setup** tab. Refining a draft is the one thing here that reads Lumiverse's own layout, so a release that moves the input box stops that and nothing else. Until now the only fix was waiting for a new version.

  The box holds the list itself, so what is being tried can be read and edited in place. Separate the selectors with commas. They are tried in the order you write them, and emptying the box falls back to the list this came with.

  Every selector is listed under the box in the order it is tried. The one finding the box is highlighted, and the rest are shown plainly, so you can see where yours sits in the order.

  A selector the browser cannot read is marked in red. **Test** covers the box as a whole, and a box with one typo and four good selectors still passes, so the mark goes on the line instead.

  **Use the shipped list** puts the box back, and **Where the input box is** is its own part in the reset and transfer lists, so putting it back does not take the widget and the buttons with it.

- **Tap a running refine to stop it.** Suggested by a Discord user. The buttons in the chat already turned into a spinner while one was working, and tapping the spinner did nothing but say a refine was already running.

  Now the first tap starts it and the next one calls it off. While it runs the button names itself **Stop this refine**, so a screen reader says the same thing the mark shows.

  This is the two buttons in the chat: the one in the toolbar and the one under a message. The panel and the floating button already had a stop of their own.

- **Two buttons for the part you selected.** Suggested by a Discord user.

  **Refine the part I selected** does what the panel entry of the same name does without opening the panel.

  **Take out what I selected** deletes the selection. There is no model call, so it costs nothing and is as quick as pressing it.

  Both appear only while text is selected, so neither is ever a button sitting there doing nothing. With **A button on every message** on they appear under the message holding the selection, and nowhere else. With **A button in the chat's row of controls** on they appear in the toolbar too, wherever in the chat the selection is. Either switch on its own is enough, and both are under **Ways to reach it**.

  In both places the button that starts a plain refine steps aside while something is selected, so what is in front of you is what to do with the text you picked. It comes back when you put the selection down, and the other messages keep theirs.

  Neither needs a button in the chat switched on at all. Both are in the chat input's Extras menu as well, and in the floating button's menu while that button is on screen, and in both places only while something is selected.

  Taking text out closes the gap the way a person would. One space between two halves rather than two, no space left in front of a period, and a paragraph taken out leaves one blank line rather than two. Nothing else in the message is touched.

  Selecting the whole message is refused rather than emptying it. **Put it back** works on a snip exactly as it works on a refine.

- **The before and the after, side by side.** Suggested by a Discord user. Every card showing what a refine changed marked the two versions up as one piece of text, with what was taken out struck through and what was put in next to it. That is the quicker read when a rewrite moved a word here and there, and the harder one when whole sentences were replaced and the result is more color than writing.

  **Read them side by side** puts the original in one column and the rewrite in the other. Each column reads as the whole text it stands for, and each still carries its own marks: what was taken out on the left, what was put in on the right. **Read them together** puts it back.

  The button sits above every before and after there is: the card that comes up on the page, the **Put it back** card in the panel, and each pass under **What each pass changed** on the Log tab. Pressing it changes all of them at once, and the view you were last on is the one the next card opens on.

  On a narrow screen the two columns stack one above the other rather than squeeze, because two columns of twenty characters each is a worse read than a scroll.

### Fixed

- **A rewrite is now told not to take things out.** Every block guarded against the model adding to your writing, and none of them guarded against it removing a line that read plainly. Instructions hold a model back from adding much better than from cutting, so the cutting is now named on its own.

- **A built-in prompt no longer claims to be loaded after you have changed it.** Loading one set the picker and nothing cleared it, so editing a block afterward left the box naming a prompt your list no longer matched.

  The card now says so once the two part company, and says where to keep the change: a prompt that comes with the extension cannot be written over, so it goes under a name of your own with **Save as new**.

  The blocks are not locked while a built-in prompt is picked. Loading one and changing it is how you are meant to start.

- **The thinking setting on a built-in prompt was never applied.** Each of them carried one, and loading a prompt does not read it, because that setting belongs to a model setup rather than to a prompt. It has been taken off them.

  Nothing changes in what a refine does. Which model a prompt is written for is still said in its name and its description, which is advice about what to pick rather than a switch thrown on your behalf.

- **A built-in prompt cannot be typed into.** Picking one from the list locks its blocks: the text, the switch, the role, the reordering, the delete, and **Add a block**. A line above them says why and says what to do instead.

  Those four cannot be written over, so editing them was typing into something the panel was about to refuse to save. The rule is now one sentence: the ones built in are there to read and to start from, and the ones you save are yours to change.

  To change one, put a name in the box under **Presets** and press **Save as new**. The copy is yours and opens for editing straight away.

  A fresh install is not affected. The picker starts on nothing, so somebody who has never opened the list can type into every block. The text stays selectable while locked, so a line can still be copied out of a prompt you want to borrow from.

- **The wait before a refine is given up on is four minutes, not ninety seconds.** Two of the four built-in prompts are written for a model that reasons, and such a model can think for minutes before it writes a character. A local model can spend that long loading. Both were being cut off mid-thought by the number they came with, and the settings page told you to raise it yourself.

  Four minutes is the slow end on purpose. A fast model answers in seconds and never reaches it, so all the number really decides is how long you wait before being told a refine that was never coming back has been given up on.

  If you were still on ninety seconds, the panel says so and offers to move you. If you had set your own, it says nothing, because nothing of yours changed.

- **A connection that refuses one of the fields sent with a refine no longer stops the refine.** A strict OpenAI-compatible endpoint turns the whole request down over a single field it does not take, rather than ignoring it, and the panel showed a 400 that read like a fault in your rules. NVIDIA's build does this with the context size and the thinking setting.

  The refusal is read and the refine is asked again without the fields it named, once. Only fields that actually went out are dropped, so a message mentioning something the extension never sent changes nothing, and a second refusal is treated as real.

- **A hold that a thumb moved during was dropped with no message.** Holding the floating button opens its menu, and the hold was called off as soon as the finger moved more than six pixels. A thumb resting on glass moves further than six, so the menu simply never opened and nothing said why. Ten pixels now, which is the same allowance Auto Retry's button gives.

- **The tab strip no longer slides sideways under a finger.** It scrolled, and the padding put its contents a few pixels over the box, so a drag meant for the panel moved the tabs instead. It is one row now and does not scroll. On a narrow screen the tabs get narrower rather than the last one dropping to a second line.

### Changed

- **The extension's mark is an eye.** Everywhere: the drawer tab, the panel heading, the menus, the button in the chat's row of controls, the button on each message, the floating button and the row in the input bar.

  What this does to a reply is read it and put it back in better words, and an eye is the part of that anybody can see happening. It also gives one shape three things to say, which a row of lines and a sparkle could not.

  Every eye rests shut and opens when a refine starts. Pointing at a button that carries one opens it too, so a mark you can press answers before you press it. The floating button is the exception there: it is shut because nothing is running, which is a fact about the extension rather than about where your pointer is.

  **Refine the part I selected** carries the same eye with a bracket at either side of it, so the pair reads as "all of it" and "this much of it". **Take out what I selected** is still a pair of scissors, because taking text out is a different thing from reading it.

  The floating button shows the mark for whatever it is running: the selection mark while it refines a selection, the eye for a plain refine. Taking a selection out is not on that list, since it is over the moment it is pressed.

- **Every mark moves together.** The drawer tab, the heading on the panel, the buttons in the chat and the floating button all read while a refine is running, and all rest shut when nothing is.

  A refine that finishes closes the eye on one long blink. One you stop closes it quickly and without the blink, since a blink is what an eye does when it has read something.

- **The buttons in the chat stand in Lumiverse's own rows, dressed as its own buttons.** The one under a message sat in a row of its own, centered under the text, with the app's Copy, Edit and the rest in their row above it. Two rows of buttons on one message, one of them holding a single button, and nothing about the lower one said it belonged to the same message as the upper one.

  Every display mode draws a row of buttons on a message, in a different place and under a different name, so the row is found rather than assumed. The buttons go in it. A display mode that draws no row at all gets the old row under the message, which is what that row was for.

  How they look is no longer decided by this extension at all. Each one takes the classes off the button standing next to it, and its mark takes that button's size and line weight. Those classes carry a build hash, so they could never have been written down in here; read off the button they are already on, they are right on every build and follow a Lumiverse update rather than break on one.

  That is also what puts these buttons inside your own styling. A theme reaches them, and so does CSS you wrote yourself, because to a stylesheet they are Lumiverse's buttons.

- **A refine no longer spins a ring. The eye reads.** The pupil crosses from one side to the other at the pace of somebody scanning a line, snaps back to the start the way your eye does at the end of one, and blinks on the way back.

  A turning ring says only that something is happening. This one says what is happening, and it is the same shape the button already had rather than an unrelated mark swapped in for the duration.

  Somebody who has asked their device for less movement gets the eye open and still, and the button's tooltip still says it is working.

- **A ring fills around the floating button while you hold it.** Holding the button opens its menu, and nothing on screen said a hold was under way, so the half second before the menu appeared read as a tap that did nothing.

  The ring starts at the top and closes a moment before the menu opens. Letting go early wipes it back. A press also dips the button a little, so a tap answers whether or not it changed anything: a dip on its own is a tap, a dip with the ring running is a hold.

  Auto Retry's floating button draws the same ring the same way, at the same length, so the two behave alike. Under less movement the menu opens on the same hold with no ring drawn.

- **Every built-in prompt now opens by telling the model which job it has.** The first block used to describe the work without ever naming the worker. A line editor and a copy editor are two different jobs with a real boundary between them, and handing the model one of those names carries more than a paragraph of instructions does.

  **The line edit** puts the model on how a reply reads and keeps it off what happens in it. **The copy edit** puts it on what went wrong on the way to the page and keeps it off your style.

  The blocks also say plainly what they only implied before: change a sentence the moment it matches something named, without weighing whether this one is borderline, and leave every sentence that matches nothing. A passage coming back changed in every line is a worse edit than one carrying four good changes.

- **Eight built-in prompts are now four.** The quick and close pairs were two sizes of the same prompt, and the smaller of each was a saving that did not amount to much on a prompt this size. What is left is one line edit and one copy edit, each once for any model and once for a model that reasons, which is the split that genuinely changes the prompt.

  Each description says which of those it is for and stops there. They used to rank themselves by size, offering the shorter of two, which is not a thing anybody was choosing on and is not a choice that remains.

  A fresh install starts on the fuller one of each pair, which is what the old close read was.

  Your own prompt is untouched. If you had loaded one of the eight, the panel says the built-in set has changed and leaves it to you to load a new one.

- **Typing in the search box no longer stalls between letters.** Every keystroke rebuilt the whole tab and then re-measured every line on it against your theme, which on the **Prompt** tab is about forty milliseconds a character. Typing one word cost nearly three tenths of a second of that, and it was felt as the field being slow to take letters.

  It waits for a gap in the typing now and repaints once. Measured on the **Prompt** tab: 42ms a keystroke before, under 1ms after.

- **The tabs share the row evenly.** Each was sized to its own label, so the gaps between them all differed and the selected one looked cramped next to the wide ones.

- **A clearer line when a refine is already running.** It said "Press it again to stop that one", which was only ever true of the panel's own button, and that button is replaced by **Stop this refine** while one runs. It now says to stop it first or wait for it to finish.

- **Plainer words in the built-in prompts and the panel.** A rewrite is returned rather than handed back, a last line sets up what comes next rather than reaching for it, a voice is short rather than clipped, and a refine finishes rather than lands. **When a refine lands** is **When a refine finishes**.

  Your own prompt is not touched. To take the new wording, load a built-in prompt from the **Prompt** tab.

## 1.11.0

_2026-09-14_

### Added

- **Four more reasoning formats are recognized, so the working inside them is no longer rewritten and saved over the reply.** Harmony, which gpt-oss writes, Gemma 4, Cohere Command A Reasoning, and Seed-OSS.

  None of these could be reached by adding a name under **Extra reasoning tag names**. The three wrappers already recognized are matched by tag name with the same name closing the block. In all four of these the tag is not what names the reasoning: the word sits in the content, and the block closes on a different token again. Harmony has no closer of its own at all, and runs to the next control token.

  The `final` channel is the reply, not working, and is refined like any other passage. A pattern that had taken it would have deleted the answer rather than the reasoning in front of it.

  Adding a name to the list is still the answer for an unusual tag. These four are matched whatever is in that list, since their tag is not what names the reasoning.

- **The markers that open and close a turn are held back with the reasoning and put back around the rewrite.** A local backend can pass `<|turn>model`, `<turn|>`, `<|im_start|>`, `<|eot_id|>` and the rest through into the message text. They are not prose, and a refiner handed one either drops it or rewords it.

  This holds whether or not **Keep the reply's own reasoning out of the refine** is on. That switch governs the model's working, which is writing of a kind; a turn marker is not, and letting one through would leave the reply framed differently from the one Auto Retry reads.

- **The markers come off the refiner's answer whether or not the reasoning switches are on.** Both switches govern the model's working, which is writing of a kind. A turn marker is not, and one left in the answer is saved into your chat as text.

- **A hard line break in a rewrite survives.** Two spaces before a line break are a hard break in markdown. Tidying up after a marker was removed swept the whole answer, so a break the model meant to write was deleted on a rewrite that had no markers in it at all. The tidy now acts only where something actually came out.

- **A marker with no role after it keeps the first word of the reply.** The markers that name a speaker take the name with them, and a bare one sitting straight in front of the reply was taking the first word of it instead. That word is your writing.

- **A message that is nothing but the model working is refused rather than refined.** It has no prose in it to rewrite, and the refiner used to be handed an empty passage and asked to improve it.

### Fixed

- **A reasoning block sitting behind a turn marker was treated as prose.** The wrapper had to be the very first thing in the message, so one `<|turn>model` in front of it was enough to defeat every wrapper and every name in the list. This is the shape a local backend actually hands over.

- **The refiner's own working, when it answers in one of these formats, no longer reaches the chat.** It was already caught for the three tag-name wrappers and went through for the rest.

Cloud connections are unaffected by all of this. They hand reasoning back in a field of its own, so it never reaches the reply text and there has never been anything to cut off. This is what a local backend needs.

### Removed

- **Everything about prompt caching is gone from the panel and the pages.** The line under the block list that counted blocks below the passage, the paragraphs on the prompts page, and the clause on the cost note.

  The order the built-in prompts use has not changed and neither has anything the extension sends. What is gone is the commentary about it. The prompts page still says what the order is and why the shape of the answer sits at the bottom.

## 1.10.0

_2026-09-14_

### Added

- **The softening check now reads what the model put in, not only what it took out.** Counting the strong words that went missing only sees half of a toned-down rewrite. The other half is the word that arrives in their place: killed becomes unalived, blood becomes crimson liquid, sex becomes intimacy. A list of those pairs comes with the extension and is read on every refine.

  It only counts when **both halves happen**: the soft word is in the rewrite and was not in your reply, and the blunt word it stands in for was in your reply and is gone. Either on its own proves nothing, since a model can write eliminate about a possibility and a refine can drop the word kill while tightening a line. Needing both is what lets ordinary words like defeat, intimacy and shaft sit on the list without it firing all day.

  One confirmed swap is enough with no fraction to clear. That is what this half is for: a reply whose only killed came back unalived was softened, and the counting check cannot see it, because one word going is below the floor it needs before it will speak.

  A refused rewrite is refused the same way as any other: your reply is left exactly as it was, and **Ask again when a check fails** covers it if you have that on.

- **Swaps of your own to watch**, under the same switch as the words. One per line as `soft => blunt`. An exported find-and-replace list pastes in as it stands, and a line with nothing on the right is skipped, since a deletion has no pair in it.

## 1.9.2

_2026-09-14_

### Fixed

- **Picking a preset loads it now, so a save can no longer go to the wrong one.** Picking one put its name in the name box and left your rules exactly as they were. The panel then showed one preset while the picker named another, and pressing **Update selected** wrote what was on screen over the preset you had just picked. The preset you overwrote was gone with nothing to get it back from.

  Choosing one in the list loads it straight away. What you are looking at always matches what the picker says, which is what makes **Update selected** safe to press.

  **Put it back** appears beside the buttons after a pick has loaded over something. One press restores exactly what was there before, the picker included, so looking inside a preset cannot cost you work you had not saved yet. It only shows when there is something to put back.

  **Load** is now **Load it again**, since picking already loads. Its job is reloading the preset you are already on, which is how you throw away edits and get the saved wording back.

  The **Model setups** card had the same fault and got the same fix.

### Changed

- **The two chat buttons no longer say where on screen they end up.** Their names and descriptions said one goes at the end of Lumiverse's row of chat buttons and the other sits under the message text. Both were true of a stock Lumiverse, and neither is something this extension decides. A theme is CSS and can put anything anywhere, so anything naming a position is wrong for whoever moved it.

  **A button in the row above the input box** is now **A button in the chat's row of controls**, and **A button under every message** is now **A button on every message**. Both descriptions name the place the app hands the button and stop there.

  Only the wording changed. Neither button has moved, both are still where you left them on the Setup tab, and switching either on or off works exactly as it did.

## 1.9.1

_2026-09-13_

### Fixed

- **The description of A button under every message gave the wrong reason for where it sits.** It said Lumiverse leaves no room inside its own row of message buttons. That is not the reason. The button goes under the message text because that is where it is wanted, and [Settings](docs/settings.md) says the same now.

  Nothing about the button has changed. It is in the same place, and it works the same way.

- **A problem report now says which version each half of the extension is running.** Auto Refine is two files. Lumiverse loads one of them in your browser and runs the other on the server. Updating restarts the server side and leaves an open tab alone, so a tab you had open before the update goes on running the old panel against the new server side until you reload it.

  The report only ever printed the panel's version and presented it as the version of the whole thing. It now prints both, and says plainly when they do not match. The Log says so too, as soon as it finds out.

  Nothing about this makes the halves agree. It makes a report that would have sent somebody looking in the wrong file say where to look instead.

## 1.9.0

_2026-09-13_

### Changed

- **The note about protected formatting has a block of its own now, called Protected Formatting.** It used to hang off the end of **How to Answer** with no tag around it, which made `{{protect_notes}}` the one macro in the list not sitting in one.

  A tag needs a block rather than a line. A block whose content comes out as nothing but tags is dropped before it is sent, and that macro is empty on any refine where nothing needed protecting, which is most of them. Left inside **How to Answer**, that check could never fire, because that block always has writing in it, so an empty pair would have gone out on every refine.

  It sits last, under **How to Answer**, which is where the macro already was. What a model is sent when protection does fire is what it was sent before, with the tag around it.

  It is not counted by the line about blocks below the passage, for the same reason the block carrying the reply around a part-refine is not: its macro answers to the passage, so it was never going to be reused.

A prompt you already have is yours and is not touched by this. To take the new arrangement, load a built-in prompt from the **Prompt** tab, which overwrites the list you are on. A prompt that still has the macro on the end of **How to Answer** goes on working exactly as it did.

## 1.8.1

_2026-09-13_

### Fixed

- **A setting's description is sized to the setting now, not to the screen.** Tapping a `?` opened a box capped at the width of the screen, and the tab is narrower than the screen on a phone, so the description came out wider than the panel and hung off the side of it. It is capped at the width of its own row instead, which lands it in the same column as the setting with the panel's own gutter either side.

  On a wider screen the row is wider than the cap the descriptions already had, so nothing about them changes there. Auto Retry had the same thing wrong with its descriptions and got the same fix.

## 1.8.0

_2026-09-13_

### Added

- **Two optional buttons that put a refine in the chat itself.** Both are under **Ways to reach it** on the Setup tab and both are off until you ask for them.

  **A button in the row above the input box** goes at the end of Lumiverse's own row of chat controls. One tap refines the latest reply.

  **A button under every message** refines that message. It is the only way to refine a message that is not the latest without selecting all of it first, and it works on your own messages as well as on replies.

  Both sit in the places Lumiverse hands out to extensions, which is the difference between these and the button on every message that came out in an earlier version: that one reached for a row by class name, and those names change whenever Lumiverse rebuilds its CSS. The message one sits under the message text, above the app's own row of buttons rather than among them.

### Changed

- **The built-in prompts no longer assume one character on each side.** A card can hold a cast and a chat can be a group, so **Your Character** is now **Your Characters** holding `<your_characters>`, and **The User's Character** is **The User's Characters** holding `<the_users_characters>`. Four lines inside the prompts said the other person where they meant anybody else in the scene: something hanging between two people, a hand finding the other's, eyes tracing the other's face, speech repeating back what the other person said. All of them read for any number of characters now.
- **One prompt still called you the other author.** That framing came out of the rest of them in 1.6.0 and this line was missed. A passage ending by pointing at what happens next is asking the user to do the work.

A prompt you already have is yours and is not touched by any of this. To take the new wording, load a built-in prompt from the **Prompt** tab, which overwrites the list you are on.

- **It says when the prompts that come with it have changed.** One line on the **Prompt** tab, with a **Got it** that puts it away for good. Your own prompt is never touched by it and it never loads anything for you: loading a built-in prompt writes over the list you are on, so that stays your choice.

  Only for somebody who has loaded one of the eight before. A prompt that is entirely your own is not affected by the built-in ones changing, so there is nothing to tell you. A fresh install is marked as up to date, so this release is quiet for everybody and the first thing it says is about the next change.

- **How to Answer is the last block now, and it goes out as you rather than as the setup.** It used to sit near the top with the rest of the rules. A rule about the shape of an answer is followed most closely when it is the last thing read: put it at the top and the model has the whole prompt between that rule and the answer, and some hand back a rewrite with the tags missing or wrapped around the wrong thing. That rule is also the one you cannot work around, since a rewrite without its tags is dropped rather than saved. The role is **User** because it is your instruction about what you want back rather than part of the setup, and it is sent in the same message as the passage.

  It costs a little where prompts are cached, since it used to sit in the run that never changes and now sits under the part that changes every turn. It is a short block and the trade is the point. The line on the Prompt tab that counts blocks below the passage does not count this one, because every built-in prompt puts it there.

- **The tabs are a tray with the one you are on filled in.** They were a row of labels with a line under the selected one, which is the tab strip every panel has, and telling two of them apart at a glance is the one thing a tab strip has to do. The tab you are on is filled and its label is brighter; the rest are plain. Auto Retry marks its tabs the same way, so the two read as a pair. No label changes weight when you pick it, since a label that goes bold gets wider and shifts the row under the finger that just tapped it.

### Fixed

- **Dragging the tabs up and down moved them.** The titles shifted by a pixel and the line under the strip looked like it thickened. A strip that scrolls sideways scrolls up and down too unless it is told not to, and the tabs were pulled a pixel down over that line, so the strip was one pixel taller than it could show. Dragging scrolled that pixel and stacked the selected tab's underline onto the line. The line is gone with the redraw above, and the strip is locked to sideways now.
- **A token count Lumiverse called a guess was reported as a count.** It counts with a real tokenizer where it has one for the model and says so when it has none and fell back to characters over four. That flag was not read, so a guess came back through the panel as an exact figure, and every price on the Model tab is worked out from it. The flag is read now: a guess says roughly, the same as a build with no counter at all.
- **The `{{overused}}` macro never showed what it puts in.** The macro list described it and left you to run a refine to find out what the shape was. It now shows a line the way `{{protect_notes}}` shows its wording, and [How the prompt is built](docs/prompt.md) has the block as it arrives, counts and all.
- **Refining part of a reply was documented inside the floating button's paragraph.** It has three ways in and none of them is the floating button, so it has its own paragraph in [Settings](docs/setup.md) now, and the README says it exists.

## 1.7.0

_2026-09-12_

### Fixed

- **The run-up called you Co-author instead of using your character's name.** Every one of your messages in **See what gets sent** was labeled that way, while the character you are writing with got their name off the card. A job title is not anybody in the story, and a model reading it has to work out who is meant. Both sides are named now, so the run-up reads the way the chat page does. A chat with no persona set, or a build that will not resolve one, falls back to **You** rather than labeling a blank.

### Added

- **Name the speakers in the run-up**, on by default, under **Context**. The run-up goes out as one block of text, so the labels are the only thing separating your lines from the character's in it. A chat whose messages already begin with a name, which is what a group chat looks like, gets that name twice on every line, and switching this off sends the messages as they were written. It also skips the persona lookup, since the label is the only thing that reads it.

## 1.6.0

_2026-09-11_

### Fixed

- **The preview never said which of your two prompts it built.** There are two lists, one for replies and one for your own writing, and the preview builds whichever fits the message it is previewing. Loading a preset writes to one list and leaves the other alone, so loading a reply preset while your own message is the newest one built a preview of the list you had not touched, and it read as a preset that failed to load. It says which list it used now, and that a preset loaded into the other one will not show there. The backend had been working this out and sending it all along; nothing on the panel read it.

### Changed

- **Refining the same words twice is refused everywhere now, not only on the automatic pass.** The setting is **Refine something that has been refined before**, still off by default, and it covers the buttons and your own messages as well. Pressing refine on a reply still holding its refine used to go ahead and buy a second opinion on a passage nobody had changed. Swiping, regenerating, deleting a swipe or editing puts different words behind the message, and those are refined either way. The setting no longer hides itself when the automatic pass is off, because it applies whether or not that is running.
- **The phrase list the prompts cut from is half again as long.** It covered bodies and a few sentence shapes. It now covers feeling handed over in a container, faces and voices running stock business, the room doing the characters' work, pauses named instead of filled, and softened double negatives, alongside what it already had. Named as shapes wherever a shape catches more than an example does.
- **The Speech block knows about register.** Lines that announce themselves before arriving, lines that only grade what was just said, counseling talk from characters who do not counsel for a living, and a soft name dropped in to take the edge off. None of it touches how a character is allowed to sound: somebody who speaks badly goes on speaking badly, and a character who already talks that way keeps it.

- **The prompts that come with it now name you and the user plainly.** They called the person writing with you your co-author, which put a word in the prompt that means nothing to a model and reads as a role it has to work out. The user is the user. Their character is **The User's Character**, yours is **Your Character**, and both are written with they and them throughout, so nothing in the prompt assumes a gender for either.
- **The rhetorical framing is gone.** Two prompts opened on a question asked for effect and four descriptions repeated it. A rule reads as a rule; the standard and the test say what they want outright now.
- **Every block is named after the tag it holds.** The block called The Job holds `<your_job>`, What to Cut holds `<what_to_cut>`, Copy These Exactly holds `<copy_these_exactly>`. Reading the Prompt tab and reading the prompt are now the same thing, rather than two sets of names to hold in your head.
- **The examples inside the prompts use they and them.** They were written with he and she, which reads as an instruction about who is in the scene.

## 1.5.0

_2026-09-11_

### Fixed

- **Refine what I am typing stayed lit on the home screen.** The two buttons beside it gray out when no chat is open, and this one did not, so the odd one out read as the one that still worked. There is no input box out there to read, so pressing it could only ever fail. It grays with the others now and its tooltip says why, and the entry in the floating button's menu comes off on the same terms.

### Changed

- **Every cost figure now says what it is worth.** A line under the price boxes on the Model tab, and only once a price is typed. The tokens are counted from the prompt this extension builds rather than taken from your provider, so their tokenizer may disagree and whatever they wrap around the prompt is missing from the figure. It also prices every token sent at the full rate, so on a model with prompt caching switched on a refine usually costs less than the panel says, sometimes a lot less.

## 1.4.0

_2026-09-11_

### Fixed

- **Exporting only your saved model setups was refused.** The check that decides whether a file would be empty never looked at the setups, so ticking that part on its own and nothing else said there was nothing to put in a file, with your setups sitting right there. It counts what is going in now, setups included. An empty list counts as nothing too, so ticking a part you have never saved anything under says so plainly instead of writing a file holding an empty list and reporting it as exported.

### Added

- **Import takes more than one file at a time.** Two files one after the other reported each on its own, so a pair carrying a preset each said one preset, twice, and left you adding them up. Picked together they are one import with one total. They go on in the order you picked them, so where two files name the same preset, setup or setting the last one is what stands, and a file that cannot be read stops the whole import and names which one rather than taking half.

## 1.3.0

_2026-09-11_

### Fixed

- **Picking a model setup for a prompt that comes with the extension said nothing about where the pick was going.** The eight built-in prompts are fixed, so **Update selected** is grayed out on them and there is nowhere to write the link. **Save as new** does write it, onto your copy, which is the way to do it, but nothing said that: the box took the pick and then switching the preset list put it back to what the next preset carried. The card now says the copy is what keeps it, and only while a built-in prompt is the one selected.
- **A name clash with a built-in prompt counted wrong.** Saving a preset under a name one of them already has is refused, and the refusal said there were two of them. There are eight.

### Added

- **A measurement mark is no longer read as somebody speaking.** Dialogue is left out of the worn phrase counting, and a straight quote after a digit, the kind in `the gap was 6" wide`, opened a line of dialogue that never closed. Every word after it in that reply was thrown away, so a habit sitting past one was never found. Curly quotes are read by their shape, which says which end they are without guessing.
- **A chain stops when the reply is on its way out.** A chain is several model calls with real time between them, so the window for Auto Retry to swipe the reply, or for you to press regenerate, is as many times wider as there are passes. It was only checked before the first pass and after the last, which meant a reply replaced during the second of six bought four more calls that were never going to be saved. Checked between one pass and the next now, and the Log says which pass it stopped after.
- **A chain runs at most six passes.** Each pass is a model call, so a list of fifty lines would have fired fifty calls off one button press, and the bill would have arrived before anybody noticed. Six is past any chain worth building.
- **The Log tab says what each pass of a chain changed.** One before and one after, with three calls somewhere between them, tells you a chain came out worse and never which link did it. **What each pass changed** on the Log tab is a fold holding every pass in order, what each was handed, what it gave back, and how much it changed the length. A chain turned down on its total reports them too, which is when they matter most: the refusal says which limit was hit and this says which pass hit it. Nothing is there for a single pass, which has nothing to break down.
- **The built-in prompts carry the two new macros.** A setting with nowhere to put its answer does nothing, and says nothing about why, so every prompt that comes with the extension now has a block for `{{overused}}` and one for `{{whole_reply}}`. Both are switched on, which costs nothing: each is empty until the thing that fills it happens, and a block whose macros came back empty leaves the prompt, tags and all. A prompt you saved before this version does not gain them, so switching **Find phrases this chat has worn out** on without a block for it now says so instead of filling nothing.
- **A pass can name a prompt that comes with the extension.** Those are a separate list from the presets you save, and a pass naming one resolved to nothing and was skipped without saying why. Yours still wins where the two share a name.
- **A refine can make several passes instead of one.** **How many passes a refine makes** on the Limits tab, set to one pass by default, which is what every refine did before this. Several walks a list of your saved presets in order, each pass handed what the one before it wrote, so cutting the filler and fixing the rhythm can be two prompts rather than one doing both. **The passes, in order** takes one preset name per line. A name matching nothing is skipped, and so is a preset with no block carrying `{{message}}`; with no usable line the Prompt tab's own list runs as a single pass. Each pass is judged against what it was given rather than against the reply, since a pass that tightens by a fifth has not shrunk the reply by a fifth, and the end of the chain is judged once more against the reply it started from, because three passes each tightening by a third leave a reply half its length with no single pass doing anything the limits object to. A refusal stops the chain where it happens. It costs one call per pass, and the Log adds them up.
- **This version's settings travel in an export, and so does the button's size.** Six of them did not: the passes, the mode, and the four for worn phrases. An export ran, a file came down, and the settings were not in it, with nothing to say so, which turns restoring a backup on another device into finding out later. **How big it is** for the floating button was missing too, and had been for longer. A check holds every setting to it now, so one added later is either in a part or named as belonging to this screen.
- **The words your story is made of are not counted as a habit.** A place, a job, an institution, a thing the chat is about, all repeat because the chat is about them. The phrases are checked against your character card, and against your lorebook where a block was already asking for it, and anything written into the story is left out of the report. Telling somebody their own setting is a habit is telling them to stop writing their story.
- **Eight more shapes in the built-in prompts.** Shapes rather than particular phrases, because a model reaches for these whatever the scene is: a thing said by what it is not and then corrected, the same thing twice with the weaker one kept, three of anything in a row, a pause named instead of filled, actions strung onto one sentence with "as", a sound that escapes somebody, a sentence opened on a participle, and an action given and then graded.
- **It can find the phrases this chat has worn out.** A refine judges one reply at a time, so a phrase reads as fine every time it is met; used in eleven of the last fifteen replies it is the model's crutch, and nobody notices because nobody reads fifteen replies at once. **Find phrases this chat has worn out** on the Limits tab fills `{{overused}}` with them, so a block can name them and ask for something else. Counted across replies rather than within one, because five times in a single reply is that reply's choice. Dialogue is left out, since a character repeating a phrase is characterization. So are your own messages, the character's name, runs of only common words, and anything in backticks. The longest phrase wins, so a finding is not also reported as the shorter runs inside it. **Phrases to leave alone** takes one per line for the times repetition is the point. It reads replies the refine already has, so it costs no extra call, and it sends it off.
- **Refine part of a reply instead of all of it.** Select a sentence or a paragraph in a message, then press **Refine the part I selected**. It appears on the panel beside the other buttons, in the floating button's menu, and in the chat input's Extras menu on the same terms as the other rows there. The panel one is there whatever the button and the row are doing, so nobody who switched those off is shut out of it. The rest of the reply is left exactly as it was. The model is given the part and nothing else, so every check on the answer, its length included, is measured against the part rather than the reply around it. The entry is only in the menu while something is selected. Selecting inside your own message works too and uses your own prompt list, the same as pressing the button on one does, and the greeting is refused the same as ever. A selection that grew out of italics takes the whole italic run with it, since leaving one marker behind would turn the rest of the reply into emphasis.
- **The length limits leave room on a short passage.** **How much longer** and **how much shorter** are shares of what was sent, and a share of one sentence is a handful of characters: sixty per cent of "it was fine" is six, which turns down every rewrite of it that is not nearly the same length. Each limit now gives the share or a floor in characters, whichever is larger. A reply long enough for the share to matter is judged by the share exactly as before. The two floors are not the same number, because a short passage coming back longer is the rewrite working and one coming back much shorter is a model answering with a stub.
- **`{{whole_reply}}` shows the model what surrounds the part it was given.** The reply as it stands, with the part being rewritten wrapped in `<<<` and `>>>`, for a prompt that wants a fragment read in context. Empty on an ordinary refine, which leaves the block carrying it out of the prompt rather than sending an empty heading.

## 1.2.0

_2026-09-10_

### Fixed

- **Sizing the floating button sent it back to the corner it started in.** The host sets the size when the button is made, so changing it builds the button again, and the rebuild was handed a fixed spot near the top of the screen rather than wherever you had dragged it to. Where you put it is written down now and the rebuild starts from there. It grows around its middle as well, since the position a host is given is a top-left corner: carrying that across unchanged pins the corner and lets the button grow down and to the right, which against an edge is a jump to somewhere you never put it. [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) already worked this way, so the two behave the same. Where it sits is kept in the browser rather than in your settings, so it is not in an export, and it does not reach your phone at a position a phone has no room for.
- **The automatic pass could not refine anything on some installs.** A reply finishing said which chat and which message and never which account, and a Lumiverse installed for an operator refuses a model call that names no account. So every automatic refine came back saying Lumiverse could not tell whose it was, while the buttons carried on working, because pressing one says who pressed it. The panel hands its account over with its settings, and that is the account the automatic pass now runs as. On a server with several accounts it is whichever panel loaded last, the same as the rules themselves.
- **The spinner could turn forever after a run through a chat.** A reply refined inside a run sends its own ending and that stopped the spinner; a reply the run left alone sends nothing, because the run counts those itself. So a run whose last reply was left alone finished with the panel still marked busy, and with **Give up waiting after** set to 0 there was no timer left to notice. The run's own ending stops it now, and with the wait switched off the panel stops waiting at an hour rather than never, which is the ceiling every other setting is already held to.
- **The panel said the backend was not answering when it was.** It turns the spinner on the moment a reply lands rather than waiting for this extension to answer, so a turn does not open with a second of nothing. Several ways out of the automatic pass returned in silence, and five seconds later the panel reported a backend that was not installed and counted a refine it never made as turned down. Every way out says so now, in words, on the Log tab.
- **A run through a chat gave up partway through itself.** The timer that gives up on a refine was armed once at the first reply and covered the whole run, so on a long chat it came due while the run was working.
- **Put it back could write over the wrong swipe.** The text from before a refine is the only copy there is, and it went back into the message whatever the message was holding by then. A reply swiped, regenerated or edited since the refine keeps what it has, the row comes off the tab, and it says why.
- **Ask before saving a refine could save a rewrite of the swipe before it.** The card waits for a yes, and a reply swiped while it waited had the rewrite of the old one written over the new one. The save is refused if the reply moved while the card was up.
- **Not every row under a switch faded in and out.** Four were built only while their switch was on, so switching it rebuilt the panel around them and they arrived between two frames: the sound rows, **Refine what I am typing**, and the two folds under the protection switches. All four are built either way and hidden now, the same as every other row.
- **A line on the Log tab rebuilt the whole panel.** A run through a chat writes a line per reply, which was forty rebuilds of every box on the tab, back to back, while somebody watched it.
- **A block switched off still cost what it would have cost switched on.** The lorebook, the chat memory and the run-up are each a call to Lumiverse, and all three were made on every refine whether or not any block being sent asked for them. A macro nobody is going to see is a call nobody has to make.

### Added

- **`{{memories}}` puts what Lumiverse remembers of the chat into the prompt.** Everything from further back than the run-up, and Lumiverse's own answer rather than one assembled here: the same pieces it would have retrieved, as many as your chat memory settings ask for, written out with your own header and chunk templates. Every built-in prompt carries it in a block of its own, **What has happened before now**, under the setting and above the pages before this one. That block starts switched off, because its size is decided by your chat memory settings rather than by anything on the Prompt tab and it would be sent on every refine; switch it on there when you want it. It needs no new permission, and a chat with memory switched off or nothing vectorized sends no block at all rather than an empty heading.
- **Refine a reply that has been refined before**, off by default, on the Limits tab under the automatic pass. Off means "still holding the refine it was given", not "has an id this pass has seen": a reply you swiped, regenerated, deleted a swipe from or edited is holding different words, and different words are a reply the pass has never seen, so it is refined either way. That is what keeps the pass working alongside [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry), since every reply Auto Retry re-rolls is a new one. On, the same reply goes through again even when nothing about it changed. Either way a build that announces one generation twice buys one refine, not two, and pressing a button always refines what you pressed it on.
- **It waits out a provider that will not take the call.** A "too many requests", a shared key at its limit, or a local server answering 503 while it loads a model is not a bad answer, because there was no answer and nothing was spent. **Wait out a provider that will not take the call** on the Limits tab does this twice by default, waiting longer each time, and where the provider says how long to wait, that is what it waits. It never waits on a wrong key or a prompt too long for the model, since waiting cannot fix either. The status line counts down while it waits, and Stop ends the wait as well as the call.
- **Add the refine as a reroll instead of writing over the reply**, on the Limits tab, off by default. On, the rewrite goes in beside the reply as another reroll and the original stays one swipe back. That is Lumiverse's own way back, it survives a reload, and the arrows for it are already on the message, where **Put it back** is held in memory and gone the moment you close the tab. **Put it back** then takes that reroll off again rather than writing the original over it, and it refuses where you have rolled another one since. A build that does not give a message rerolls writes over the reply as before.
- **A ceiling on how many times the automatic pass will refine one reply**, at twelve. A swipe, regenerate or edit is new writing and is refined, which is the point above. What that cannot see is a loop: another extension rewriting what this one wrote, or a build announcing the same generation under new ids. Twelve is far past anything anyone does by hand, so it is a stop on something going wrong rather than a budget. Pressing the button still refines it, and the Log says why the pass stopped.
- **Blocks fold shut on the Prompt tab.** A caret on each one, and **Fold them all** for the list. A folded block is its switch and its name, so a prompt of twenty is a list you can read at once rather than twenty text boxes to scroll past. Which are folded is remembered, and it is not part of a preset: it is where you were looking, not part of the request.
- **A row that hangs off a switch closes rather than vanishing.** The same movement a deleted block makes, so the panel below travels instead of jumping by the row's whole height in one frame.

### Changed

- **Nothing is refined while the next reply is being written.** Auto Retry swiping a refusal, or you pressing regenerate, means the reply in front of it is on its way out. The pass stands down before the call where it can, and refuses to save where the call was already out.
- **The floating button keeps its own mark.** A refine that had landed turned it into an arrow, which put a control over your chat you had not asked for and took the extension's mark off the screen for as long as there was something to put back. The way back is a line in the menu behind the button instead, always, and **One tap puts the last refine back** is gone with the state it switched between.
- **Refining the latest reply has left that menu**, because a tap on the button does it. Two ways to one thing, one of them behind a hold, is one more than anybody needs.

## 1.1.0

_2026-09-06_

### Added

- **The request is measured in tokens, and priced.** **Show me the request** gives the whole request in tokens, with Lumiverse's own tokenizer where it will answer and an estimate where it will not, saying which of the two you are reading. **Where the tokens go** breaks it down block by block, largest first with a share each, which counting the messages cannot do because blocks with the same role are joined before they are sent. Put your provider's input and output prices on the Model tab and the same card says what that request would cost and what a hundred replies at that size come to. Both prices start at 0, and with both at 0 no cost is shown anywhere. Fill in one and the line says which half of the sum it is pricing. Price lists write these as `$0.075/M`, so type the number on its own or paste the line and the number is taken out of it, and a saved model setup carries the prices of the model it names. No currency is shown either, because nothing here knows which one you are billed in.
- **Every built-in prompt holds the point of view and the strength of what it is given.** A reply written in first person, present tense, from inside one head could come back in polished third with another character's thoughts in it, and nothing about that read as an error. And a model rewriting roleplay softens it: the heat comes down, the violence goes vague, the crude word turns polite. Limits could already refuse a rewrite that sanitized a reply, but that is a call already paid for, so the prompts ask first. Both are said in what the passage keeps rather than in what the model is forbidden.
- **There is one prompt, and it is the one on the Prompt tab.** A second copy sat in the backend to fall back on before your settings had crossed over, and it had drifted: four blocks fewer, including the one that keeps markup away from the model, and an opening paragraph the panel stopped using. A refine that ran on it would have reported your prompt and sent that. The copy is gone, and a refine asked for in the moment before your settings arrive says so and sends nothing.
- **The built-in prompts stop using the phrases they exist to cut.** Two opened on "you are the second pair of eyes", which is both the stock way to open a prompt and a stock phrase. "A beat" and "a fragment lands" used writing-workshop metaphors in the same breath as asking for plain writing, and "their hand" for the way somebody writes said nothing to anyone reading the block list. A check holds them to it, built from what was actually taken out rather than a guess at what might creep in.
- **The preset menu offers the four for the list you are editing.** All eight were listed under two headings, so loading a **For your messages** one while editing replies changed the prompt you were not looking at and left the one in front of you alone with nothing saying so. Your own are still offered whichever list you are on, since one of yours can carry either.
- **Importing the same file twice changes nothing.** Presets and model setups went in beside what you had, so a second import handed you the same preset again under a "(copy)" name, and with a cap on the list it pushed your own oldest one out to make room for it. They go by name now, the way [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry)'s always have: one that matches a name you have replaces it, one that matches it exactly is left alone, and the panel says which of the three happened to each.
- **The macro list puts each meaning behind a ?**, the same one every other row on the panel uses. They were spelled out under each macro, which made a list you scan for a half remembered name into ten paragraphs; `{{protect_notes}}` alone ran longer than the other nine together.
- **The Prompt tab says when your block order costs you prompt caching.** Reuse runs from the front of a prompt up to the first thing that changed, so a block below the passage or the run-up is sent as new on every refine. The line counts how many are down there. It is a line rather than a warning because a rule below the passage is followed more closely, so it is a trade you may want to make.
- **The Log tab says what the last refine really used**, input and output, and what it cost. It covers the whole refine rather than its last ask, so a rewrite that was dropped is on that line and so is every extra try **Ask again when a check fails** made: the calls were paid for whether or not anything was saved.

## 1.0.0

_2026-09-05_

First release.

---

[Back to the README](README.md)
