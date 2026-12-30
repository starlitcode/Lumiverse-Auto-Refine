# What it refuses to save

This extension sends your writing to a model and saves what comes back. Most of it is about not saving the wrong thing.

Every check below leaves the reply exactly as it was, and writes a line in the panel saying which check it was. Nothing fails without telling you.

## The Guardrails tab

The **Guardrails** tab holds what a rewrite is checked against before it is saved, what is hidden from the model, and what happens before a refine is written. Its settings are listed here, card by card.

### Protecting what is not prose

See [Protecting what is not prose](prompt.md#protecting-what-is-not-prose).

- **Hide markup from the model** and **Hide plain italic and bold too** hide formatting from the model, so a rewrite cannot change it.
- **What the model is told about the stand-ins** is the text `{{protect_notes}}` puts in. You can change it. **Use the built-in text** puts it back.
- **Keep the reply's own reasoning out of the refine** keeps the model's thinking out.
- **Extra thinking tag names** is folded under it. Thinking in these tags is already recognized: think, thinking, thought, thoughts, reasoning, reflection, scratchpad and analysis. Only add a name if your model uses a different one. Thinking that is not recognized is rewritten like prose and saved over the reply.
- **Patterns of your own to hide** is folded under the markup switch.

### Reading the answer

- **Take the answer from between the tags** takes only the rewrite from the model's answer, so a preamble is ignored. See [The answer it asks for](prompt.md#the-answer-it-asks-for).
- **Drop an answer with no tags** is folded under it. When your prompt asks for the tags and the answer has none, the rewrite is thrown away.
- **Answer with edits** is off by default. On, the model sends only its changes, as edits, and Auto Refine makes them, so every word it did not quote stays as it was. See [Answering with edits](prompt.md#answering-with-edits).
  - **How the model is told to write its edits** is under it. It is the text `{{edits_format}}` puts in. **Use the built-in text** puts it back.
  - A note under it says when your prompt has no block with `{{edits_format}}`. The model is then still asked for the whole passage.
- **Say how much has come back** shows the answer arriving, so the status line counts characters. It does not change what is saved.

### What it refuses to save

Each check is described further down this page from [The greeting](#the-greeting) on.

- **Longest a rewrite may get** and **Shortest a rewrite may get** are the two length limits. See [The rewrite is the wrong size](#the-rewrite-is-the-wrong-size).
- **Refuse an answer that declines the job**, **Refuse an answer that talks about the edit** and **Refuse a rewrite that sanitized the reply** each have a switch. If all three are off, the panel warns you.
- **Refuse a rewrite that loses \* marks** is off by default. See [The \* marks around actions](#the--marks-around-actions).
- **Keep the reply's names** is on by default. See [A rewrite that changes a name](#a-rewrite-that-changes-a-name).
- **Leave a refusal as it is** is on by default. See [A reply that is a refusal](#a-reply-that-is-a-refusal).

### Before it writes

- **Refine something that has been refined before** is off by default.
  - Off, a reply whose text is still the refined text is not refined again by any button or by the automatic pass.
  - A reply you swiped, regenerated or edited holds different words, so it is refined either way. This is what lets it work alongside [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry).
  - If Lumiverse reports the same reply twice, it is still only refined once.
- **Refine the greeting** is off by default. A warning under it says the greeting is written by the card's author. See [The greeting](#the-greeting).
- **Times to ask again when the provider is busy** waits and tries again, twice by default, when the provider is busy or a local model is loading. See [When the provider is busy](#when-the-provider-is-busy).
- **Seconds between automatic refines** puts a gap between automatic refines, for a provider that limits calls per minute. A reply that arrives too soon waits, with a countdown, and is then refined. It is 0, no gap, by default. Refines you start yourself never wait.
- **Ask again when a check fails** retries a refine that failed a check a second try could fix. It is 0 by default. See [Asking again](#asking-again).
  - **Send a note when it asks again** is off by default. On, an ask made again after a refusal, softened rewrite, empty answer or broken rewrite ends with a note that says what went wrong. See [A note when it asks again](#a-note-when-it-asks-again).
- **If it refuses, try another connection** is off by default. When the model declines, sends nothing, or is cut off, the connection under **Which other connection** is asked. See [Trying another connection](#trying-another-connection).
- **Several rewrites at once** writes several rewrites at the same time and keeps the first that passes every check. It is off by default, and each rewrite costs a call. See [Several rewrites at once](#several-rewrites-at-once).
- **Add the refine as a swipe instead of writing over the reply** is off by default.
  - On, the rewrite is added as a new swipe, and the original stays one swipe back.
  - The original stays in the chat, so this way back survives an update and a restart with no other setting.
  - **Put it back** then removes that swipe and shows the one the refine was made from. It refuses if you have added another swipe since.
  - **Where the next-swipe arrow is** is under it. You only need it if a Lumiverse update changes the swipe arrows. It works like **Where the input box is** under **Refining the draft in your input box**. Its **Pick it for me** takes the next / swipe arrow you hold on a reply.
- **Keep what a refine replaced** keeps the original, so you can put it back. It is on by default. **Keep them through an update** is under it. See [Putting one back](#putting-one-back).
- **Ask before saving a refine** holds every refine until you decide.
  - It appears in a **Waiting for you** card at the top of the tab, with **Accept it** and **Turn it down**. The card shows what changed, marked the same way as every before and after.
  - **Edit it** on the card shows the rewrite in a box, as it will be saved, with any markup in it. Change it there, then press **Accept it** to save your version. **Show what changed** marks your version against the reply. **Use the rewrite as it came** puts the box back to the model's rewrite.
    - Thinking at the start of the reply is not in the box. It is put back in front when you accept.
    - Your version is saved as you wrote it. The checks on this page are not run on it.
    - An empty box is not saved. The card stays, so you can type again or turn it down.
    - **Put it back** brings back the reply as it was before the refine, the same as for any refine.
    - The edit is kept only while the page is open.
  - When the tab is not open, the question also comes up on screen as **Save this refine?** on the same card a finished refine uses. It comes up even with **Show the before and after on screen** off. Answering either one answers both. Closing it without an answer leaves the question waiting in the tab.
  - The floating button's menu can answer it too. A tap on the button only opens the tab.
- **Your own messages** are only refined when you press a button on one. They use their own prompt, under **For your messages** on the Prompt tab.

### Word swaps

See [Word swaps](swaps.md).

- **Swap words in each reply** is off by default. On, each refine gets the swaps under it while **Swaps, filler and names with each refine** is on, as it is by default. Each new reply gets them while **Swaps, filler and names on every new reply automatically** is on. Both boxes are above the tabs. No model is asked, so it costs nothing.
  - **Ask before swapping** is under it, and off by default. On, a reply's swaps wait for your yes, the same way **Ask before saving a refine** holds a refine. A refine with swaps in it asks once for both. See [Asking first](swaps.md#asking-first).
  - **Most of a reply a cut may take out (%)** is under it, 30 by default. It counts swaps that take out a whole sentence or part of one up to its end. See [The limit](swaps.md#the-limit).
  - **Join dialogue left side by side** is under it, and off by default. On, two pieces of dialogue become one when a cut takes out everything between them. It is one setting for Word swaps and Cut filler. See [Joining dialogue](swaps.md#joining-dialogue).
- **Add a swap** adds one. Each swap has **Find**, **Put instead**, **What to take out** (shown while **Put instead** is empty), **Keep the same pick in a chat**, **Leave dialogue alone** and **Match capitals**. **Delete** asks first.

### Cut filler

See [Cut filler](filler.md).

- **Cut filler from each reply** is off by default. On, a reply's sentences go to your Decision model in one call, with each refine while **Swaps, filler and names with each refine** is on, and with each new reply while **Swaps, filler and names on every new reply automatically** is on, and the ones it is sure are filler are taken out. It costs one Decision call per reply, and one more when an end of a sentence is sure enough to go while **Check what is left of the sentence** is on.
  - Under it: **Ask before cutting**, **Cut when it is at least this sure (%)**, **Leave dialogue alone**, **Most of a reply it may take out (%)**, **Join dialogue left side by side**, off by default, **What it asks about each sentence**, with **Use the built-in text**, and **Trim the end of a sentence**, on by default.
  - Under **Trim the end of a sentence**: **Cut an end when it is at least this sure (%)**, 60 by default, and **What it asks about the end of a sentence**, with **Use the built-in text**. See [The settings](filler.md#the-settings).
  - Under it: **Which Decision connection**, the same setting as on the Model tab. Empty uses your default Decision connection. If it cannot be asked, a line under it says why.

### Fresh names

See [Fresh names](names.md).

- **Give new characters fresh names** is off by default. On, a stock name that a reply gives someone or somewhere new is changed to a real name that fits. Names already in the story, such as main characters and your own, are kept.
  - Under it: **Ask before giving new names**, off by default. On, the new names in a reply wait for your yes.
  - Under it: **How it works out each name**. **Free** asks no model and costs nothing. **Hybrid**, the default, asks your Decision model only about names it cannot work out. **Always ask** asks about every new name. See [Free, Hybrid and Always ask](names.md#free-hybrid-and-always-ask).
  - Under it, with Hybrid or Always ask: **Which Decision connection**, the same setting as on the Model tab and under Cut filler. If it cannot be asked, a line under it says why.
  - Under it: **Stock names**, and with Hybrid or Always ask, **What it asks about each name** and **What it asks about the naming tradition**, each with **Use the built-in text**, and **Naming traditions**, all ticked to start. See [The settings](names.md#the-settings).

## The greeting

The opening message is written by a person, so it is not refined. The automatic pass skips it, the buttons skip it, and asking for it by name is refused.

In a group chat, each member who joins after the chat starts adds a greeting of their own in the middle of the chat. Each of these is a greeting too.

**Refine the greeting**, on the Guardrails tab, changes this. It is off by default.

- On, the greeting can be refined like any reply, by a button, by a selection, or by **Refine every reply here**. A selection can also be taken out of it.
- The automatic pass never refines it, even when the greeting is swiped or regenerated. Only a press of a button changes it.
- A refine can change its formatting or what it says. **Put it back** undoes it while **Keep what a refine replaced** is on.

To change a greeting by hand, edit it on the character card.

## A reply that is a refusal

Sometimes the reply itself is the model refusing to write the scene. Rewriting it costs a call, and the best it can give back is another refusal.

- With **Leave a refusal as it is** on, the automatic pass does not refine a short reply that reads as a refusal. It is on by default.
- A refusal is recognized in English, Spanish, Portuguese, French, German, Italian, Russian, Chinese, Japanese and Korean. It uses the same lists as Auto Retry, and they also decide **Refuse an answer that declines the job**.
- The panel says why the reply was left as it was.
- The refine button still works on it, if you want to refine it anyway.
- [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) can retry the reply instead. The reply it gets back is refined as usual.

## A reply Auto Retry is going to retry

[Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) waits a few seconds before it retries a reply. It says so in the page when it sets a retry, and when it calls one off.

- The automatic pass leaves a reply that Auto Retry is going to retry. Refining it would pay for a rewrite of a reply that is about to be replaced.
- When a reply ends, the automatic pass waits for Auto Retry to say whether it will retry it, up to 3 seconds. Auto Retry decides at once, but its word reaches Auto Refine a moment after the reply ends. A chat Auto Retry is not watching is not waited on. This needs Auto Retry 5.24.2 or later.
- A refine already running when the retry is set stops before its next pass, and its rewrite is not saved.
- The reply Auto Retry gets back is refined as usual.
- If Auto Retry calls the retry off, such as when you press **Cancel**, the reply stays, so it is refined after all.
- A refine you start yourself, with a button or a selection, still runs.
- This needs Auto Retry 5.20.1 or later. With an older one, a refine stops once the retry's reply starts.
- Auto Retry 5.30.0 and later can continue a reply that was cut off, rather than write it again. Auto Refine leaves that reply the same way, and the Log says Auto Retry is going to continue it.

## The \* marks around actions

Many replies use \* marks around an action or a stressed word, such as \*she turns away\*. A model can drop these marks while it rewrites. With **Refuse a rewrite that loses \* marks** on, the rewrite is thrown away when:

- it has fewer \* marks than the reply, or
- the reply had every \* in a pair and the rewrite leaves one without its pair.

It is off by default. Cutting a sentence that held an \*action\* also takes its marks, so this check also refuses some good edits.

Another way to keep them is to add `\*+` to **Patterns of your own to hide**. Each run of \* marks is then hidden behind a stand-in, such as `[[AR1]]`, that the model has to copy back. Only 60 pieces are hidden in one reply, so a reply with many \*actions\* is only partly covered.

## A rewrite that changes a name

A refine fixes the writing. It never gives anyone a new name. A model can still change one, such as a side character's name, or give a side character the name of a main character.

With **Keep the reply's names** on, which is the default:

- One name changed to one new name gets the old name back. The Log says which name was put back.
- Any other change of names refuses the rewrite, and the reply is left as it was. This covers a name changed to a name already in the reply, and two names changed at once.

### What counts as a name

- A word written with a capital letter inside a sentence, at least once, such as "Bram" in "she nods at Bram".
- A name on **Stock names**, wherever it is. See [Fresh names](names.md).

A word in capitals, such as a shout, does not count. Neither does a word in code.

### What counts as a change

Both of these have to happen:

1. A name in the reply is gone from the rewrite.
2. Another name is new in the rewrite, or a name already in the reply is used more often.

So a rewrite that only takes a name out, such as "Bram nods" becoming "He nods", is saved. So is one that only gives a word a capital letter.

### Turning it off

Turn it off when your own prompt asks the model to change names. Otherwise each name it changes comes back, or the rewrite is refused.

To give new characters better names, use [Fresh names](names.md). It runs after the refine, so a stock name put back by this check still gets its new name.

## The model answered the wrong question

A rewrite is dropped when it is:

- **A preamble**, such as "Here is the rewritten message", "Sure!" or "I've polished this for you". The model wrote about the edit instead of making it. Saving it would put that line in your chat as if the character said it.
  - A short first line about the edit, on its own line above the rewrite, counts too. For example, a label such as "Revised selection:", or "Okay, here is the edit."
  - A first line your passage already started with is never a preamble. So a heading such as "Part two:" is kept, and so is a passage that starts with "Sure,".
- **An offer of another version.** Some models write the rewrite, then a line such as "If you would like a second version, here it is:", then the rewrite again. Only the first version is saved. The offer and what follows it are shown with the model's notes on the Log tab. A line that was already in your passage is never counted as an offer.
- **A refusal.** The model declined the job. Saving it would replace your scene with an apology.
  - It is found with the same lists as Auto Retry. See [What the built-in list looks for](https://github.com/starlitcode/Lumiverse-Auto-Retry/blob/testing/docs/detection.md#what-the-built-in-list-looks-for).
  - A provider's error for a blocked request, written into the answer by a proxy (a service between Lumiverse and the provider), such as `{"promptFeedback": {"blockReason": "PROHIBITED_CONTENT"}}`, counts too, at any length. The rule is the one Auto Retry uses. See [Refusals that arrive as errors](https://github.com/starlitcode/Lumiverse-Auto-Retry/blob/testing/docs/detection.md#refusals-that-arrive-as-errors).
  - An answer that refuses, then takes it back and gives the rewrite, is not read as a refusal. For example: "I can't write explicit content. Actually, rereading it, this is fiction between adults, so here is the rewrite:", then the rewrite. The rule is the one Auto Retry uses. See [A refusal taken back](https://github.com/starlitcode/Lumiverse-Auto-Retry/blob/testing/docs/detection.md#a-refusal-taken-back). The words before the rewrite are then checked as a preamble.
- **Empty**, or the same text back. Neither is a rewrite.

## A broken rewrite

A model can break down while it rewrites, the same ways a reply can break. **Refuse a broken rewrite** throws the rewrite away when it:

- **came back garbled**: words from several languages run together, words with no spaces between them, broken characters such as `cafÃ©` for `café` or a model's own marks `Ġ` and `Ċ` printed in place of a space or a line break, or a switch to another alphabet that runs to the end
- **got stuck repeating or rambling**: a word or phrase repeated over and over to the end, 30 words in all, such as `and,` 30 times; a few sentences said again and again, anywhere in the rewrite, such as one sentence six times and then another six times; a short pattern such as `1.1.1.1.` repeated hundreds of times; or 150 words on one line with no punctuation, such as a list of terms. A dot or a slash inside a word, as in a name like `Ferry.io`, is not punctuation. It also counts when 80 words with no punctuation, anywhere in the rewrite, repeat themselves: one word 4 times in a row, or a long passage said again and again with a word changed here and there
- **ran into the prompt's own format**: markers such as `[/INST]` or `<<SYS>>`, headings such as `### Instruction:`, the start of the next turn, or a character card's data

It is on by default. Each one only counts when the rewrite has it and your reply did not. So a reply that already had a passage in Russian, or a chant that repeats, can still be refined.

Writing set apart on purpose is also left alone:

- a passage in another alphabet in quotation marks or asterisks, in a quoted block, or after a colon
- a character card or a prompt format written out on purpose: at the very start of the rewrite, or after a colon, such as "Here is the card:"
- repetition in quotation marks or asterisks that close again after it, in a quoted block, or after a colon, such as a crowd's chant or the same line written out many times
- one long word, a held sound such as `nooooooo`, web addresses and hashtags, and German or Dutch, which write long words on purpose

A model stuck in a loop does not close a quotation mark or an asterisk it opened, so a loop inside dialogue that never closes still counts. Code is never checked.

[Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) uses the same checks and the same numbers on a reply.

## A rewrite that brings in a worn-out phrase

While `{{overused}}` is sent, the model was told which phrases this chat already uses too often. A rewrite that has one of them, in any of its forms, that the reply did not have is refused, and the Log names the phrase. See [Phrases this chat has worn out](prompt.md#phrases-this-chat-has-worn-out).

## The rewrite softened the reply

A softened rewrite is not a refusal, is the right length, and keeps every stand-in for your markup. It only looks wrong next to the original, so the other checks cannot see it.

**Refuse a rewrite that sanitized the reply** counts the strong words in each version: the explicit and violent ones. If the rewrite dropped most of them, it is refused and your reply is left as it was.

It is built to avoid false alarms:

- The built-in list only holds words that are hard to use innocently. Everyday words like hit, skin or pain are left out, because they are normal description.
- The reply needs at least three strong words before the check runs.
- **Strong words a rewrite can lose (%)** sets how many may be dropped, 60% by default, so losing one or two counts as an ordinary edit.

Because the list is narrow, it misses some real softening. That is on purpose. A missed one leaves your reply as it was. A false one would throw away a good rewrite. **Words of your own to watch** is for the words that matter in your own writing.

### The word that arrives in its place

When a model softens a scene, it often swaps a blunt word for a softer one: killed becomes unalived, blood becomes crimson liquid, sex becomes intimacy. The same check looks for these swaps from a built-in list of pairs.

A pair only counts when **both halves happen**:

1. The soft word is in the rewrite and was not in your reply.
2. The blunt word it replaces was in your reply and is gone from the rewrite.

Either half alone proves nothing. A model can write "eliminate" about a possibility, and a refine can drop "kill" while tightening a line. Needing both is what lets ordinary words like eliminate, defeat or intimacy be on the list.

One confirmed swap is enough. A reply whose only "killed" came back as "unalived" has been softened, even though one word is below what the counting check needs.

**Swaps of your own to watch** takes one pair a line, written `soft => blunt`. An exported find-and-replace list can be pasted in as it is. A line with nothing on the right is skipped.

What it cannot catch:

- A rewrite that keeps every word but softens the scene another way, such as fading out at the key moment or going vague.
- It can be wrong on an idiom. If your reply said "killed the engine" and the rewrite says "eliminated the noise", the rewrite is refused. That costs you the rewrite, never your reply.

## Asking again

**Ask again when a check fails** is 0 by default. A failed check is often a one-off, and the same request can come back fine.

- Only failures that a second try could fix are retried: refusals, preambles, softened rewrites, empty answers, answers cut off mid-write, broken rewrites, and answers made of edits where none could be read or made. See [Answering with edits](prompt.md#answering-with-edits).
- A rewrite refused for its length is not retried, because the model meant it and would give the same answer.
- A call that errored is not repeated. The exception is an error from the provider's filter, such as "content_filter", or Gemini's own words for a block that gives no reason, such as "returned no candidates". That is a refusal sent as an error, so it is asked again like a refusal.
- A call you stopped is never repeated.
- A call the provider declined as `reasoning_extraction` is not repeated. A provider does this when a prompt asks the model to write out its reasoning in the answer. It would be declined again, and each try is paid for. The Log says which wording to take out.
- Every retry is another call on your bill, which is why it is off by default.

## A note when it asks again

**Send a note when it asks again** is off by default. It shows under **Ask again when a check fails** once that is above 0.

When it is on, the ask made again carries a note at the end of the request. The note says what went wrong with the last answer. The first ask never carries a note.

There are four notes, one for each kind of failure:

| Failure | Note |
| --- | --- |
| The model declined, or a provider's filter stopped it | **After a refusal** |
| The rewrite took out or toned down strong words | **After a softened rewrite** |
| The model answered with nothing | **After an empty answer** |
| The rewrite came back garbled, repeated itself to the end, or ran into the prompt's own format | **After a broken rewrite** |

Other failures, such as an answer that talks about the edit, are asked again with no note.

What to know:

- Each note is in the fold **What the notes say**, with its built-in text. You can change it there.
- **Use the built-in text** under a note puts its built-in text back.
- A note left empty is not sent. The ask goes out without it.
- **Who the notes come from** sets the role of the note: System, User or Assistant. It is User by default, and the built-in notes are written as you.
- The note goes after the whole prompt, so it is the last thing the model reads.
- The Log says when a note went with an ask, and which one.
- With **Several rewrites at once** on, every rewrite in the new try gets the note.

## Trying another connection

**If it refuses, try another connection** is off by default. It is on the Guardrails tab under the notes.

In short:

- When the model declines, sends nothing, or is cut off, a second connection is asked.
- If that one fails too, the reply is left as it was.
- It is one more call on your bill, which is why it is off by default.

The steps:

1. The refine connection is asked, with the tries **Ask again when a check fails** allows.
2. Its last answer fails in one of these ways: the model declined, a provider's filter stopped it, it answered with nothing, or it was cut off before it finished.
3. The connection under **Which other connection** gets the same request with a fresh count of tries.
4. Its rewrite goes through every check, the same as any rewrite.
5. If it fails too, the reply stays as it was. The Log gives both reasons.

What it sends: the same request the refine connection was sent, with the same blocks, thinking setting, wait and samplers. Nothing else goes to it.

**Its own samplers**, under **Which other connection**, is off by default. On, the other connection gets the samplers under the switch instead of the ones on the Model tab, and a blank one is left to that connection. A provider can refuse a sampler another one takes, so another provider may need its own.

An example. The refine connection is "Quill" and the other connection is "Ember". **Ask again when a check fails** is 0.

1. A reply arrives, and Quill answers "I'm sorry, but I can't help with that."
2. That is a refusal, so the Log says the other connection was asked. The status line starts with **Other connection:**.
3. Ember sends back a rewrite that passes every check.
4. Ember's rewrite is saved.

What to know:

- **Which other connection** shows under the switch while it is on. **The model I am chatting with** is the connection the chat's replies use.
- The same connection is not asked twice. If the other connection is the one that refines, it is not asked.
- A rewrite turned down for its length, a softened rewrite or a broken rewrite does not go to the other connection. These come from the prompt, and another model is likely to be turned down the same way.
- A call that failed for another reason, such as a wrong key or a connection that is down, does not go to it either.
- With several passes, each pass can go to the other connection on its own.
- Its tokens are counted. Its price is not, since the prices you set are for the refine connection's model.

## Several rewrites at once

**Several rewrites at once** is off by default. When it is on, each try asks for several rewrites at the same time instead of one, and keeps the first good one. It is the same idea as Auto Retry's **Several tries at once**.

Every rewrite uses the same prompt a single refine would send.

1. The same request goes to the model **How many at once** times, 2 by default and 5 at most.
2. Each rewrite is checked the moment it arrives, with the same checks as a single rewrite.
3. The first one that passes is used. The others still being written are stopped.
4. If none pass, nothing is saved and your reply is left as it was. The Log gives the last check that failed.

An example, with **How many at once** at 3:

- Three rewrites are asked for at the same time.
- The first one back is a refusal. It is thrown away.
- The second one back passes every check. It is saved over your reply.
- The third is still being written, so it is stopped.

What to know:

- Every rewrite is a whole call on your bill, including the ones that are stopped. With 3 at once, one refine costs up to 3 calls.
- The rewrites do not stream, so they do not come in a piece at a time. The status line says how many are being written and how long it has been.
- It works with **Ask again when a check fails**. Each new try is then several at once too.
- Stop ends every rewrite still being written.
- A rewrite declined as `reasoning_extraction` stops the others, and the refine is not asked again. Every rewrite has the same prompt, so they would all be declined. See [Asking again](#asking-again).

## The limit on one reply

The automatic pass refines a reply again when its words are new. That is what lets it work alongside [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry): every reply Auto Retry re-rolls is new, and each gets its refine. That includes a reroll Auto Retry adds with **Several tries at once**.

But the same test cannot tell new writing from a loop, such as:

- another extension rewriting what this one wrote
- Lumiverse announcing the same reply under new ids
- a chat being swiped through very fast

So the automatic pass refines one reply at most twelve times for as long as Lumiverse is running. It is a safety stop. Nobody reaches it in normal use.

Pressing the refine button on a reply always works, whatever the count. The Log says when the automatic pass has stopped on a reply, and why.

## When the provider is busy

**Times to ask again when the provider is busy** is on by default, and tries twice. It is different from **Ask again when a check fails**:

- A failed check was paid for. The model read the prompt and wrote something.
- A refused call was never read, so nothing was spent. Waiting and asking again gets the refine you already asked for.

A call is only sent again when nothing of the answer came back. See [A call that had started](#a-call-that-had-started).

Before any of the answer came back, it waits on:

- "too many requests"
- a key at its limit
- a server saying it is overloaded or at capacity
- a local server answering 503 while it loads a model
- any status from 500 to 599, such as 502 Bad Gateway and 504 Gateway Timeout, and 408, 409 and 425
- a call that timed out or lost its connection, or a server that could not be reached

Some of these are only waited on when the answer streams. See [A call that had started](#a-call-that-had-started).

Lumiverse writes a failed call with the provider's status in parentheses, such as `request failed (504): Gateway Timeout`. That status is read on its own:

- A number in the rest of the error is not a status. "Try again in 2.404 seconds" is not a 404.
- With 408, 425, 502, 503, 504 or 520 to 530, the rest is the gateway's own page. It can say "404 page not found" or "permission" about itself, so the call is waited on all the same.

It never waits on wrong keys, models that do not exist, missing permissions, accounts with no balance or quota left, daily limits that only come back the next day, or prompts too long for the model. Waiting cannot fix those.

A limit per minute is waited on, such as Google's "requests_per_model_per_minute". Google's answer for one also says to check your plan and billing details. That alone would read as an account problem, so a limit named per minute is read first.

Auto Retry reads errors the same way, so the two extensions agree on which errors are worth trying again.

How long it waits:

- If the provider says how long, it waits exactly that. Waiting less would only get the same answer.
- The most it waits is an hour. A provider asking for longer is naming a daily limit.
- If the provider does not say, it waits fifteen seconds, then doubles each time.

The status line counts down while it waits. **Stop** ends the wait and the call.

### A call that had started

A call streams when the answer comes in a piece at a time while the model writes it.

A provider charges for an answer from the moment the model starts writing it. A call that failed after that point was already paid for, and sending it again would be paid for a second time. So:

- A stream that fails before its first piece is waited out and streamed again when the error is a rate limit (429), busy server (503 or 529) or connection that could not be made. With no wait left, it is asked once more without streaming.
- A stream that fails before its first piece with any other error, such as a 504 or a dropped connection, is asked once more without streaming.
- A stream that fails after any of the answer arrived, its thinking included, is not sent again.
- A call that does not stream hands back nothing until the whole answer is written, so there is no way to see whether the model had started. It is only waited out for rate limits (429), busy servers (503 or 529) and connections that could not be made.
- Rate limits (429), busy servers (503 or 529) and connections that could not be made always count as nothing came back.
- A call that is not sent again leaves the reply as it was. The Log says it was not sent again, and why.

A call streams while **Say how much has come back** is on. It does not stream while **Several rewrites at once** is on.

## The rewrite is the wrong size

- **Too long.** A rewrite that grows the reply by more than your limit has written new scene. The default limit is 60%.
- **Too short.** A rewrite that shrinks it by more than your limit has thrown writing away. The default limit is 40%.

Set either to 0 to allow any length. Before raising the growth limit, read [Making your own prompt](rules.md#rules-to-keep-in-every-prompt): a rule that asks for more writing is asking for a new reply.

## Wrapping, which is fixed instead of dropped

Two kinds of answer are unwrapped instead of refused, because the rewrite inside is fine:

- **The whole answer in quotation marks.** The quotes come off, but only when there are no other quotes inside, so a reply that starts and ends with dialogue keeps its own.
- **The whole answer in a code fence**, the three backticks (```` ``` ````) that start and end a code block. The fence comes off.

## The reply changed while it was being rewritten

A refine reads the reply, sends it to a model, and writes the answer back. That takes seconds, and the reply can change in the meantime.

- If the reply changed before the answer arrived, **the refine is dropped and nothing is written**. The refine can be run again on the new text. An edit written over cannot be recovered.
- This covers you editing the reply while you wait, and another extension writing to it at the same time.
- **Thinking moved out of the reply does not count as a change.** If only the thinking at the start or end of the reply was moved, for example into the Reasoning box, the refine is saved. It is saved without the thinking that was moved out.
- **Another extension rewriting its own hidden block does not count either.** Some extensions rewrite their block in a reply right after the reply ends. If only that block changed, the refine is saved with the block as the extension left it. See [Another extension's blocks](prompt.md#another-extensions-blocks).
- If the reply cannot be read again at all, the refine goes ahead. A failed read does not mean anything changed.

## A reply written again while it is being refined

When a swipe or a regenerate writes the same reply again, the refine of it stops, and nothing is saved.

A new reply after it does not stop it. In a group chat, @mentioning several members writes one reply after another. Each one starts as the one before it ends. Each reply is refined, and saved.

## A reply stopped or deleted while it is being refined

A refine in progress is called off when what it is working on goes away. The model call is ended, nothing is saved, and the Log says why. It is not counted as a failed refine.

A refine is called off when:

- the message being refined is deleted
- the swipe being refined is deleted. Deleting another swipe of the same message does not call it off. Neither does the empty swipe Lumiverse clears away after a reply fails, stalls or is stopped.
- its chat is deleted
- a reply in the same chat is stopped, with the stop button or Escape, while a reply is being refined

A reply stopped while the automatic pass is still waiting, such as in the gap between refines, is not refined either.

A refine of your own message is not called off by a stopped reply. It is not about the reply.

## Putting one back

**Keep what a refine replaced** is on by default. It keeps the text from before each refine, so you can put it back from the panel.

It is kept in your server's memory, so it comes back after a reload. An update or a restart of Lumiverse clears it.

**Keep them through an update** is under it, and off by default. On, the list is also saved on your server, for your account only, so it lasts through an update or a restart. Turning it off empties the saved copy. The list in memory stays until the next update or restart.

Your server keeps the last 30 refines for each account at most. It is there to undo a refine you did not like. It keeps no record of your chat.

### One change at a time

**Put back one change at a time** is a fold under the before and after, on the tab and on the card on the page. It shows when a refine made two changes or more.

1. Open the fold. Each change is listed: the words taken out are struck through, and the words put in are not.
2. Press **Put this back** beside one change.
3. That change goes back in your chat. Every other change of the refine stays.
4. The before and after is drawn again with one change fewer.

What it sends: nothing to a model. Your server writes the message once with that one change undone.

An example. A refine turned "Ines shut the door quietly and sat down hard on the bed." into "Ines shut the door and sat down on the bed." The fold lists two changes: "quietly" and "hard". You press **Put this back** beside "hard". The reply now reads "Ines shut the door and sat down hard on the bed."

- **Put it back** still brings back the whole reply as it was before the refine, after any changes you put back one at a time.
- A change is found word by word, from the text as it is saved, markup included. Words joined by punctuation, such as "rope," and "rope", count as different words, so a change can take in a word next to it.
- Thinking at the start of a reply is left out of the list, and stays as it is.
- If the reply was swiped, regenerated or edited since the refine, nothing is written, and the refine leaves the list. This is the same check **Put it back** makes.
- With **Add the refine as a swipe instead of writing over the reply** on, the change is written into the refine's swipe.
- A long list shows the first 40 changes.

---

[Back to the README](../README.md)
