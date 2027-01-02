# Word swaps

## In short

- **Word swaps** replace words and phrases in a reply. No model is asked, so they cost nothing.
- They are for words a model keeps writing word for word, such as the same few names for new characters, or a phrase like "barely above a whisper".
- Each swap has what to find and what to put instead. With several choices, one is picked at random.
- **Keep the same pick in a chat** gives a found word the same choice in every later reply of that chat, so a character is not renamed partway through.
- A swap with nothing to put instead takes the words out. It can also take out the whole sentence, the end of the sentence, or everything from the words to the end.
- **Leave dialogue alone** keeps a swap away from words inside quotation marks.
- **Match capitals** makes a swap find only words with the capitals you typed.
- **Only once it is a habit** leaves the first use in a reply alone, unless one of the last 5 replies has it too.
- **Leave words from your last message**, on by default, keeps a word you wrote in the reply to it.
- **Most of a reply a cut may take out** stops sentence cuts from taking out too much. A reply is never emptied.
- **Ask before swapping**, off by default, holds a reply's swaps until you say yes.
- They are off by default. Turn them on in the **Word swaps** card on the **Guardrails** tab.

## Steps

1. Open the **Guardrails** tab and find the **Word swaps** card.
2. Switch on **Swap words in each reply**.
3. Press **Add a swap**.
4. Under **Find**, type a word or a phrase. Put several on their own lines to swap them all with the same choices.
5. Under **Put instead**, type a choice. Put several on their own lines to have one picked at random. Leave it empty to take the words out.
6. With **Put instead** empty, **What to take out** shows. Pick **Only the words**, **The end of the sentence**, **From the words to the end** or **The whole sentence**. See [Taking out a sentence or its end](#taking-out-a-sentence-or-its-end).
7. Leave **Keep the same pick in a chat** on for names. Turn it off for words where a new pick each time is fine.
8. To leave words inside quotation marks alone, turn on **Leave dialogue alone**.
9. To swap a word only when its capitals match, such as a name that is also a common word, turn on **Match capitals**.
10. To let a phrase stay once in a while, and only swap it when it keeps coming back, turn on **Only once it is a habit**.
11. To see each reply's swaps before they are saved, turn on **Ask before swapping** under **Swap words in each reply**.
12. To have every new reply swapped, turn on **Word swaps on every new reply automatically** above the tabs. Off, the swaps are made when you refine a reply, or when you press **Word swaps on the latest reply**. With Cut filler or Fresh names on as well, both names list them too, such as **Swaps, filler and names on every new reply automatically**. To keep swaps out of a refine, turn off **Word swaps with each refine**, also above the tabs.
13. The Log says what was swapped.

### A long list

- Each swap folds to one line, such as `gaze → look, glance`. Press the line to open the swap, and again to close it.
- A new swap starts open.
- With 6 swaps or more, a search box shows above the list, with a count. Type part of a word to show only the swaps that hold it in **Find** or **Put instead**.
- **Find** and **Put instead** each have **Expand**, which opens the box at full size for a long list. Press **Done** to keep what you typed.

## What it sends

Nothing. A swap is made on your server, in the reply, with no model call.

The picks made in each chat are kept on your account, so the same name is used on every device. See [Privacy](privacy.md#what-it-keeps).

## An example

Odile is writing a story, and her model keeps naming new characters Elara and Lyra. It also keeps writing "barely above a whisper" and "jolt". She adds three swaps:

| Find | Put instead | Keep the same pick in a chat |
| --- | --- | --- |
| Elara<br>Lyra | Brindle<br>Maeve<br>Tolly | On |
| barely above a whisper | (empty) | On |
| jolt | shiver | On |

A reply comes in:

> Elara leaned closer. "Lyra is gone," she said, barely above a whisper. A jolt ran through the room.

After the swaps:

> Maeve leaned closer. "Tolly is gone," she said. A shiver ran through the room.

- Elara and Lyra each got a name from the list, picked at random. They got different names, since the list had enough names for both.
- "barely above a whisper" was taken out, along with the comma in front of it.
- "jolt" became "shiver".

Two replies later, the model writes:

> Lyra laughed. Elara did not.

It becomes:

> Tolly laughed. Maeve did not.

The same names were used, because **Keep the same pick in a chat** is on.

## How a swap is matched

- Whole words only. A swap for "jolt" leaves "jolted" and "jolting" alone. To swap those too, add them yourself:
  - On their own lines under **Find**, in the same swap, when every form should get the same choice.
  - As swaps of their own, when each form needs its own ending, such as "jolted" to "shivered".
- Capitals are ignored when finding, unless [Match capitals](#matching-capitals) is on. The choice is written with the capitals of what it replaces:
  - "Jolt" at the start of a sentence becomes "Shiver".
  - "JOLT" becomes "SHIVER".
  - A word written in small letters leaves the choice as you typed it, so a name keeps its capital.
- A space in a phrase matches any run of spaces, or a line break.
- A straight quote or apostrophe matches a curly one, and a curly one matches a straight one. "couldn't help but" finds "couldn’t help but".
- Punctuation next to a word does not stop it, such as commas, periods, brackets or quotation marks.
- A longer phrase is swapped before a shorter word inside it. With swaps for "whisper" and "barely above a whisper", the phrase is swapped whole.
- What a swap puts in is never swapped again by another swap.

## Taking words out

A swap with nothing under **Put instead** takes the words out, and tidies what is left:

- One space is left between the words either side.
- No space is left in front of punctuation.
- Two commas left side by side become one, and a comma left in front of a period goes.
- Words taken out at the start of a sentence take a comma after them too, and the next word gets a capital. "Barely above a whisper, she spoke." becomes "She spoke."

## Taking out a sentence or its end

**What to take out** shows when **Put instead** is empty. It has four choices.

- **Only the words**, the default. The words are taken out, as in [Taking out words](#taking-words-out).
- **The end of the sentence.** The words go, and so does the part of the sentence before them, back to the last comma, semicolon, dash, "and", "but", or "as" or "while" that starts a clause. "Tamsin leaned on the post, knuckles white." becomes "Tamsin leaned on the post." "Tamsin waited at the gate as her pulse raced." becomes "Tamsin waited at the gate." A comma, semicolon or dash just before the "and", "but", "as" or "while" goes with the end, so no comma is left before the period.
- **From the words to the end.** The words go, and so does the rest of the sentence after them. Its closing punctuation stays. With a swap for ", like", "The fog came in, like wool off a spindle." becomes "The fog came in."
- **The whole sentence.** The sentence that holds the words goes. "Her pulse skipped a beat." is taken out whole with the space next to it.

### When the end of a sentence cannot be taken

The end of the sentence is only taken when:

- the words come at the end of the sentence, with only punctuation after them
- there is a comma, semicolon, dash, "and" or "but" before them in the sentence, or an "as" or a "while" that starts a clause. An "as" that compares, as in "as long as", and "a while" do not count
- at least two words are left in front of it
- the part taken out has no dialogue in it

If one of these does not hold, only the words are taken out. "Tamsin stood, knuckles white, and let go." becomes "Tamsin stood, and let go."

### From the words to the end

This choice also works in the middle of dialogue, with **Leave dialogue alone** off on that swap.

- In dialogue, it stops at the closing quotation mark. With a swap for ", like", `"You row slowly, like an old man," Odo said.` becomes `"You row slowly," Odo said.`
- A comma, semicolon, colon or dash just before the words goes with them, so "like an" and ", like an" under **Find** cut the same sentence the same way.
- It cuts at every place the words come up, so ", like" also turns "He left, like he said he would." into "He left." Typing more words, such as ", like wool", finds fewer places. **Only once it is a habit** leaves the first one in a reply alone, unless one of the last 5 replies has it too.

The sentence is left as it is when:

- nothing is left in front of the words, in the sentence or in its dialogue. `"Like an old man," he said.` stays
- the part taken out holds code, a link or a tag
- the cut would take only part of a quotation, a pair of brackets or a pair of asterisks

### When a whole sentence cannot be taken

A whole sentence is never taken when it holds dialogue, or code, a link or a tag. Then the end of the sentence is taken, if it can be. If it cannot, the sentence is left as it is.

A tag that only wraps the sentence from outside does not count as in it. This is the case for the tags that color dialogue, such as `<font color="#9ad">"Hold the lantern, Odo."</font>`, and for a sentence in italics, such as `<i>Her pulse skipped a beat.</i>`:

- The tags stay where they are when only the words or the end are taken.
- A sentence wrapped in its own tags is taken with them, so no empty tags are left.

### Markup and blank lines

- A sentence in its own pair of asterisks, such as `*Her pulse skipped a beat.*`, goes with them.
- An asterisk that opens or closes a longer action stays. "*Tamsin coiled the rope. Her pulse skipped a beat.*" becomes "*Tamsin coiled the rope.*"
- A sentence that was a whole paragraph takes its line with it. No third blank line is left.

### Joining dialogue

**Join dialogue left side by side** is under **Swap words in each reply**, off by default. On, when a cut takes everything between two quotations, they become one. This is for every kind of cut. [Cut filler](filler.md) has the same switch, and it is one setting for both.

| Before | Taken out | Off | On |
| --- | --- | --- | --- |
| `"Cold out?" She rubbed her hands. "The pond froze."` | She rubbed her hands. | `"Cold out?" "The pond froze."` | `"Cold out? The pond froze."` |
| `"The pond froze," she said. "Bring the jug."` | she said | `"The pond froze." "Bring the jug."` | `"The pond froze. Bring the jug."` |
| `"If the pond froze," she said, "bring the jug."` | she said | `"If the pond froze," "bring the jug."` | `"If the pond froze, bring the jug."` |

Tags or asterisks around both, such as the `<font>` tags that color dialogue, are joined as well.

Two paragraphs are joined too, when both quotations have the same color. This needs a cut that took everything between them. It can be a paragraph of its own, the end of the first paragraph or the start of the second. The two then read as one paragraph:

| Before | Taken out | On |
| --- | --- | --- |
| `<font color="#aabbcc">"Cold out?"</font>`<br>`She rubbed her hands. <font color="#aabbcc">"The pond froze."</font>` | She rubbed her hands. | `<font color="#aabbcc">"Cold out? The pond froze."</font>` |

With it on, they still stay as two quotations when:

- something is still between them, such as other words or a scene break
- they are in two paragraphs and have no color, since a new paragraph often means that someone else is talking
- their tags differ, such as two colors
- a reply does not use two or more dialogue colors, and the names, or "he" and "she", around the quotations differ. This is taken to be two people talking.
- only a word was between them and nothing there or in the first one ends it, such as "and" between two titles
- one has curly single quotes, or the two have different kinds of quotation marks
- they were already side by side before the cut

A reply with no colors does not always say who is talking. When it cannot be told, one paragraph is taken to be one speaker, so two people's lines can be joined. Leave the switch off if that happens in your chats.

### The limit

**Most of a reply a cut may take out (%)** is under **Ask before swapping**. It is 30 by default, from 1 to 100.

- It counts the letters, numbers and punctuation taken out by **The end of the sentence**, **From the words to the end** and **The whole sentence**. Spaces are not counted.
- Cuts are made in the order they come in the reply. A cut that would go past the limit is left as it is, and the Log says how many were left.
- **Only the words** is not counted, since it takes out a few words at a time.
- A reply is never emptied. If the swaps would leave no words, the reply is left as it was.

### An example

Odile adds two swaps. Both have nothing under **Put instead**.

| Find | What to take out | Leave dialogue alone |
| --- | --- | --- |
| pulse skipped a beat | The whole sentence | Off |
| jaw tight | The end of the sentence | On |

A reply comes in:

> Rook set the kettle on the stove and waited for the water to boil. Her pulse skipped a beat. He turned to the window, jaw tight. "Keep your jaw tight out there," he said.

After the swaps:

> Rook set the kettle on the stove and waited for the water to boil. He turned to the window. "Keep your jaw tight out there," he said.

- "Her pulse skipped a beat." was taken out whole.
- ", jaw tight" was taken out from the comma.
- "jaw tight" in the dialogue stayed, because **Leave dialogue alone** is on. With it off, those words would go, and the dialogue would read "Keep your out there".
- The two cuts are about a fifth of the reply. That is under the limit of 30%, so both were cut.

## Leaving dialogue alone

**Leave dialogue alone** is a tick box on each swap, off by default. On, the swap skips words inside quotation marks.

- Straight quotes, curly quotes and angled quotes such as « » all count.
- Quotation marks are read one line at a time. Dialogue that goes on past a line break is not seen as dialogue on the next line.
- It works for every swap, including one that puts something in. Leave it off for names, which are often said in dialogue.

## Matching capitals

**Match capitals** is a tick box on each swap, off by default.

- Off, capitals are ignored. A swap for "Reed" also finds "reed" and "REED".
- On, a swap finds only the words written with the same capitals as under **Find**. A swap for "Reed" finds "Reed", and leaves "reed" and "REED".
- On, the choice goes in as you typed it. It does not take the capitals of the word it replaces.
- It is for a name that is also a common word, such as "Reed" and "reed".
- A word at the start of a sentence has a capital. To swap it there too, add it with a capital on its own line under **Find**.
- It works for every swap, including one that takes out a sentence or its end.

## Only once it is a habit

**Only once it is a habit** is a tick box on each swap, off by default. It is for a phrase that is fine once in a while, and only a problem when the model keeps writing it.

- On, the first time the swap's words are in a reply, they stay.
- Every later time in the same reply is swapped as usual.
- If one of the last 5 replies before it also has the words, every time is swapped, the first one too.
- For a swap that takes out a sentence, the sentence with the first use stays.
- Only replies count as the last 5. Your own messages, and messages hidden from the model, are skipped.

An example, with a swap for "breath hitched" that takes out the whole sentence:

- None of the last 5 replies has "breath hitched". A new reply reads "Her breath hitched at the rail. The ferry docked. Her breath hitched again." It is saved as "Her breath hitched at the rail. The ferry docked."
- Two replies back, a reply had "Her breath hitched when the horn sounded." A new reply reads "The ferry docked. Her breath hitched at the rail." It is saved as "The ferry docked."

## Words from your last message

**Leave words from your last message** is under **Swap words in each reply**, on by default.

- On, a word you wrote in your last message is not swapped in the reply to it. You brought that word into the story, so the reply keeps it.
- Only the words you wrote are left. Other words in the same swap are still swapped.
- It looks at the one message the reply answers: the last of your messages before it.
- It does not apply to a refine of your own message.

An example, with a swap for "dock" and "wharf", both to "pier". You write "i wait on the dock". The reply reads "The dock creaked. The wharf was empty." It is saved as "The dock creaked. The pier was empty."

## When swaps are made

Word swaps are the last step before a reply is saved. See [What happens to a new reply](settings.md#what-happens-to-a-new-reply) for the whole order.

- **A new reply.** Swaps are made on each new reply while **Swaps, filler and names on every new reply automatically** is on, above the tabs. It is off by default.
- **A refine.** A refine gets the swaps in the same write, on the rewrite, while **Swaps, filler and names with each refine** is on. It is above the tabs, and on by default. A refine of part of a reply swaps only in the part that was rewritten.
- **A refine that wrote nothing.** A reply that was not refined, such as one a check turned away, still gets its swaps, as their own write, while that same box is on.
- **An automatic refine of a new reply** gets the swaps while either box is on.
- **Rerolls from Auto Retry.** A reroll is a new reply, so it gets its swaps. A reply that Auto Retry is about to retry is left alone, since it is being replaced.
- **With Auto Foley.** With Auto Foley's **Autoplay new replies** or **Prepare replies ahead** on, a reply is spoken after its swaps. Auto Foley waits for the reply to stop changing before it directs it.
- **Your own messages** only get swaps when **What to refine**, on the Setup tab, includes them, and only from a refine or a button you press.
- **By hand.** See [By hand](#by-hand), below.

Swaps are not made:

- With Auto Refine off, or switched off in the chat.
- On the greeting, unless **Refine the greeting** is on.
- While a refine is waiting for you to say yes. The rewrite you are asked about already has its swaps. A name picked for it is only kept for the chat once you accept it.
- After **Take it out**, which takes out exactly what you selected and nothing else.

## By hand

Word swaps and [Cut filler](filler.md) can be made on a message with no refine.

- On the Auto Refine tab, press **Swaps, filler and names on the latest reply**, or **Swaps and filler on my latest message**.
- Each name lists only the ones that are on, such as **Word swaps on the latest reply**.
- To run only one of the three while the others are on, open the **Guardrails** tab. Word swaps, Cut filler and Fresh names each have their own button there, right under their switch, such as **Cut filler on the latest reply**. The other two leave the message alone.
- Or hold the floating button, or right click it. Its menu has the same entries: one that runs all that are on, and one for each on its own.
- The button for the latest reply shows while Word swaps, Cut filler or [Fresh names](names.md) is on. The one for your message shows while Word swaps or Cut filler is on, since Fresh names never changes your own message. **What to refine**, on the Setup tab, says which of the two show.
- No model is asked for a rewrite. Only Cut filler asks its Decision connection about each sentence.
- **Ask before swapping**, **Ask before cutting** and **Ask before giving new names** still ask first.
- One **Put it back** undoes them, the same as after a new reply. If you ran them one after another, it goes back to the message before the first one.
- If there is nothing to swap or cut, a notice says so.

## What it leaves alone

- The reply's thinking, in any format Auto Refine recognizes, while **Keep the reply's own reasoning out of the refine** is on. See [The reply's own reasoning](prompt.md#the-replys-own-reasoning).
- Code, links, tags, HTML entities, tables and divider lines. The words between two tags are still swapped. The tags themselves are not. [Fresh names](names.md#limits) is the one exception: it changes a name inside code, tables and trackers too.
- Another extension's blocks inside a reply.
- Text that matches one of your **Patterns of your own to hide**, while **Hide markup from the model** is on.

## Asking first

**Ask before swapping** is under **Swap words in each reply**, and off by default. On:

- A reply's swaps are not saved straight away. They wait as a question, the same way **Ask before saving a refine** holds a refine.
- The question shows what changed. It is in the **Waiting for you** card at the top of the tab, and comes up on screen as **Save these word swaps?** when the tab is not open.
- **Accept it** saves the swaps. **Turn it down** leaves the reply as it was.
- A name picked for a reply is only kept for the chat when you accept it.
- A refine with swaps in it asks once for both, even with **Ask before saving a refine** off. The question says the rewrite includes word swaps. A refine with no swaps in it is saved as usual.

## Putting it back

- A swap shows on the Auto Refine tab with what changed, and **Put it back** undoes it, the same as a refine. It needs **Keep what a refine replaced**, which is on by default.
- A swap made in the same write as a refine is undone with the refine.
- A swap on a reply that was refined earlier keeps the text from before the refine. One **Put it back** undoes both.
- A swap made on its own on a new reply does not bring up a card or a notification, since a list of swaps can change most replies. The Log says what was swapped.
- A swap you run yourself sends a notification when **Lumiverse notification when a refine finishes** is on, on the **Setup** tab.
- A reply that [Cut filler](filler.md) cut does bring up the before and after card, since a filler cut can take out a whole sentence.
- A swap is never added as a swipe, even with **Add the refine as a swipe instead of writing over the reply** on.

## How a sentence is found

Word swaps and [Cut filler](filler.md) find sentences the same way.

- A sentence ends at a period, question mark, exclamation mark or ellipsis, before a space or the end of a line. Closing quotation marks, brackets and markup after it belong to it, and so do tags that close right after it, such as `</font>`.
- In Chinese and Japanese, a sentence ends at 。, ！ or ？, with no space needed after it. The marks that end a sentence in Hindi, Arabic, Urdu, Armenian, Burmese and Khmer count too.
- A line break always ends a sentence.
- A period after a title or a short form does not end a sentence. These are Mr., Mrs., Ms., Mx., Dr., Prof., St., Sgt., Capt., Lt., Col., Gen., Rev., Fr., e.g. and i.e.
- The number at the start of a numbered line, such as `2.`, does not end a sentence. It belongs to the sentence after it.
- A speech tag after a quote belongs to the quote's sentence. A tag starts with a small letter, or has up to four words with a word for speaking in them, such as "Tamsin asked."
- A new sentence after a quote is a sentence of its own.

Dialogue is found by its quotation marks: straight and curly double quotes, curly single quotes, angled quotes, the German „ “ and » «, and the corner brackets 「」 and 『』. A curly closing single quote inside a word, as in "didn’t", is read as an apostrophe.

For example, `"Is the rope dry?" asked Tamsin.` is one sentence. It holds dialogue, so a cut of the whole sentence leaves it. In `"Is the rope dry?" Tamsin coiled it on the post.`, "Tamsin coiled it on the post." is a sentence of its own.

## Limits

- There is no limit on how many swaps you add, or on the words to find and the choices in each.
- A sentence is found by its end: a period, question mark, exclamation mark or ellipsis, before a space or the end of a line. See [How a sentence is found](#how-a-sentence-is-found).
- A swap does not change the form of a word. "jolted" is not turned into "shivered". Add the forms you want as their own swaps.
- A swap does not read what a sentence means. A name swapped in one chat is also swapped in a sentence that uses the same word for something else.
- The picks for up to 300 chats are kept, and up to 300 found words in each. The oldest chat is dropped first.
- Deleting a chat deletes its picks. Resetting **Word swaps** under **Reset** puts the swaps back to an empty list. The picks already made are kept, since a chat may still use them.

---

[Back to the README](../README.md)
