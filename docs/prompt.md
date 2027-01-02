# How the prompt is built

A refine is one model call. This page is about what goes into it.

The prompt is the settings. On the **Prompt** tab, it is a list of blocks you can see and edit in the order they are sent. Nothing else is added in secret, so if a rewrite goes wrong, you can see exactly what the model was told.

## The Prompt tab

- **Your prompt** is the whole request, block by block. You can rename, reorder, switch off, and add blocks, and choose the role each is sent as. **Expand** opens a block in a full-screen editor. See [A block](#a-block).
- **Fold all** folds every block down to its name, and **Open all** opens them again. See [Folding one shut](#folding-one-shut).
- **Macros you can use** lists what a block can contain. Press **?** to see what it turns into. See [Macros](#macros).
- **Presets** save a prompt under a name, and can name a model setup to load with it. Four come built in. See [Presets](#presets).

## A block

A block has a name, role and text.

- **The name** is only for you.
- **The role** is System, User or Assistant.
- **The text** is what is sent. Macros in it are filled in when the refine runs.

How blocks are sent:

- Blocks are sent top to bottom.
- Two blocks in a row with the same role are joined into one message.
- A block whose text comes out empty is not sent. So is a block that is only empty tags, like `<world></world>` in a chat with no lorebook. A block that is not sent costs nothing.

### Reading one at full size

**Expand** opens a block's text at the size of the screen. It is the button with two arrows pointing out, beside **Delete**, under the text. It shows while the block is open.

- On a built-in prompt, it opens to read and copy only, with **Close**.
- On your own prompt, you can edit it there. **Done** saves the change, and **Cancel** keeps what was there.
- Escape, or a tap outside it, saves the change too, as **Done** does. Only **Cancel** throws it away.

Every list box on the panel has **Expand** beside its label too, such as **Stock names** and **What it asks about each sentence**.

### Folding one shut

Each block has an arrow beside its switch. A folded block shows only its switch and its name, so a long prompt fits on screen.

- **Fold all**, above the list, folds every block. It then says **Open all**.
- Beside it is how many blocks there are, and how many are folded.
- A folded block is still sent exactly as it is. Folding only changes the screen. Its switch still works.
- Every block starts open, so you can read what is in it. A block stays folded only once you fold it.
- Each preset keeps its own folds. The two lists, for replies and for your messages, fold separately.
- Folds are never part of a preset or an export.

## Macros

A macro is a word in double braces, such as `{{message}}`. When the refine runs, it is replaced with the real text it stands for. There are two kinds.

The **Macros you can use** card on the Prompt tab lists them. Tap one to copy it, then paste it into a block. The ones marked **Lumiverse** come from Lumiverse. The rest come from this extension.

**This extension's macros:**

| Macro | What it becomes |
| --- | --- |
| `{{message}}` | The message being refined. |
| `{{history}}` | The messages before it, as many as the **Context** tab says. A message you hid from the prompt in Lumiverse is left out. |
| `{{lore}}` | The lorebook entries this chat has active. |
| `{{memories}}` | What Lumiverse remembers of this chat from further back than the history. Empty when memory is off for the chat, or when the `chats` permission is not granted. |
| `{{overused}}` | Phrases the replies in this chat keep using, one per line with a count, like `shiver ran down (4 replies)`. Only when **Find phrases this chat has worn out** is on. A block with this macro is left out when the list is empty. |
| `{{checks_found}}` | With two models, the checks the second model found in the reply, strongest first, each with its score. They come after a short lead-in that names the second model and says to treat each one as a lead to check. Only filled in when the second model read the reply and picked it out. A block saved with the older `{{jev_found}}` is switched to this one when it is loaded. See [Passing on what the checks found](two-models.md#passing-on-what-the-checks-found). |
| `{{reply_thinking}}` | The thinking the model wrote before the reply, when it kept any. Lumiverse's **Reasoning** box is read first, then thinking at the start of the reply. Long thinking is cut to its end at **Most tokens of the reply's thinking** on the Context tab. A block with this macro is left out when the reply has no thinking. Only filled in for a reply, never for your own message. See [The writer's plan](#the-writers-plan). |
| `{{whole_reply}}` | The reply with the part being rewritten marked. Only filled in when you refine part of a reply. |
| `{{instruction}}` | What you typed in **An instruction for this refine** under the refine buttons. Only filled in on a refine you start with a button. A block with this macro is left out when the box is empty. See [An instruction for one refine](#an-instruction-for-one-refine). |
| `{{protect_notes}}` | The instruction to leave the stand-ins for your markup alone. Only when there are some. You can change it on the Guardrails tab. |
| `{{edits_format}}` | How to write the edits, from **How the model is told to write its edits** on the Guardrails tab. Only while **Answer with edits** is on. A block with this macro is left out while it is off. See [Answering with edits](#answering-with-edits). |

**Lumiverse's macros recommended for a refine:** `{{description}}`, `{{personality}}`, `{{scenario}}`, `{{persona}}`, `{{char}}`, `{{charGroupFocused}}` (the character in focus in a group chat), `{{charGroupFocusedDescription}}`, `{{charGroupFocusedPersonality}}` and `{{user}}`.

These are the ones listed in the panel, but every Lumiverse macro works in a block, even one that is not listed, such as one you use in a character card or a preset. Auto Refine hands them to Lumiverse, which fills them in.

In a group chat, Lumiverse fills them in for the character whose card is sent (see [In a group chat](#how-much-it-is-told)). `{{char}}` and `{{charGroupFocused}}` are that character. The macros that list the whole group, such as `{{group}}` and `{{groupOthers}}`, come back empty, because Lumiverse does not give the group's member list to extensions.

In a group chat, the character in focus is the one whose turn is being refined. So `{{charGroupFocusedDescription}}` gives the same text as `{{description}}`, and `{{charGroupFocusedPersonality}}` the same as `{{personality}}`.

Rules for macros:

- **Every prompt needs `{{message}}`.** Without it the model never sees what it should rewrite, so the refine is refused before anything is spent. The Prompt tab warns you in red.
- **A macro only costs something when it is sent.** `{{history}}`, `{{lore}}` and `{{memories}}` each ask Lumiverse for something, and only when a block that is switched on uses them.
- **This extension's macros are filled in last**, after Lumiverse's. So if a reply happens to contain the text `{{persona}}`, it stays as that text.
- **Macros only bring in what is already in your chat**: the passage, the history, the lorebook, the card. They never add wording of their own.

**Keep a macro in a block of its own.** A block is only left out when all of it comes out empty. If you write

```
<notes>
{{memories}}
</notes>
Keep these in mind.
```

then a chat with no memories still sends `Keep these in mind.`, which now refers to nothing. Put the macro in one block and your wording in another, and an empty macro takes its whole block with it.

**About `{{memories}}`:**

- It is Lumiverse's own memory of the chat, written out with your own header and chunk templates, as many pieces as your chat memory settings ask for.
- A chat with memory off, or with nothing stored yet, gives nothing, and the block is left out.
- The block that uses it, **Memories**, starts switched off, because its size is set by your chat memory settings and it is sent on every refine. Switch it on under **Prompt** when you want the refine to know more of the story.

**About `{{protect_notes}}`:** it has its own block, **Protected Formatting**. When protection has hidden something, it becomes the text in **What the model is told about the stand-ins** on the Guardrails tab. You can change it there, and **Use the built-in text** puts it back. The built-in text is:

> Parts of this passage have been replaced with tokens shaped like `[[AR1]]`, `[[AR2]]` and so on. Each stands in for formatting that has to survive the edit exactly as it is. Copy every one into your answer unchanged and in the same place. Do not change, split, translate or remove any of them.

When nothing was hidden, it becomes nothing and the block is not sent. If you empty the box, it becomes nothing as well. The stand-ins are then sent with no note, and a model is more likely to change or drop one, which makes the refine fail.

There is no macro for whether the passage is a reply or your own message. Instead, your own messages have their own prompt under **For your messages**. There is also no macro for the model's working. See [Asking it what it changed](#asking-it-what-it-changed).

## The order of the blocks

Keep the block with `{{message}}` in it near the bottom. The model reads anything after the message as an instruction about that message, so it follows a rule placed below the message more closely. **Add a block** puts a new block just above the message. You can move it after.

The built-in prompts are ordered from what never changes to what changes every time:

1. **The rules.** The same on every refine.
2. **The setting**: who the story follows, who you are writing with, and what is true in its world. The same for a whole chat.
3. **Memories.** Lumiverse's memory of the chat. Off by default.
4. **Earlier Turns.** The recent messages, which change every turn.
5. **Passage.** Different every time.
6. **This Time.** Your instruction for one refine. Only sent when you typed one.
7. **Hand It In.** Below the passage on purpose, and sent as **User**.
8. **Hand In Edits.** Sent in place of **Hand It In** while **Answer with edits** is on. See [Answering with edits](#answering-with-edits).
9. **Protected Formatting.** Only sent when something was hidden.

**Why Hand It In comes last.** A rule about the shape of the answer is followed best when it is the last thing the model reads. Placed at the top, some models forget the tags, and a rewrite without its tags is dropped, which costs you the call.

It is sent as **User** because it is your instruction about what you want back, so the model reads your passage and your request together.

## Roles

System is right for almost everything. One case where changing it helps:

- **A model that ignores system instructions.** Some providers pay more attention to the last user message. Move your rules to **User**.

**Be careful with Assistant.** A block sent as **Assistant** at the end of the request is called a prefill. It is the start of the model's answer, written for it.

- Many newer models no longer accept a prefill. Some return an error. Some ignore it.
- This is changing fast, and more models are dropping it.
- Only end on an **Assistant** block if you know your model accepts one. Check your provider's docs, and test it on one reply first.
- An **Assistant** block earlier in the request, with a **User** block after it, is fine for any model.

The built-in prompts end on **User** blocks for this reason.

## The answer it asks for

The rewrite comes back between `<REFINED>` and `</REFINED>`, and only what is between them is saved.

- If the model opens with "Sure! Here is the rewritten message:", that line is ignored and the rewrite is still saved.
- If there is an opening tag with no closing tag, the answer was cut off. Nothing is saved, and your reply stays as it was.
- If there are no tags at all, the model did not follow the format. Nothing is saved, and your reply stays as it was. This only applies when your prompt asks for the tags.
- The tags are read without caring about capitals, so a prompt written in lower case still works.

**Asking for the tags is your prompt's job.** The built-in prompts ask in the **Hand It In** block, in plain words you can reword, move or delete. No hidden macro adds the instruction.

**Take the answer from between the tags**, on the Guardrails tab, is on by default. Off, the whole answer is taken as the rewrite, and the other checks catch a preamble instead.

**Drop an answer with no tags** is folded under it, and is on by default. Off, an answer with no tags is taken whole as the rewrite. Turn it off for a model that never uses the tags.

With **Answer with edits** on, the model sends its changes as edits instead. See [Answering with edits](#answering-with-edits).

## Answering with edits

### In short

- With **Answer with edits** on, the model sends only its changes, instead of writing the whole passage out again.
- Each edit quotes some words from the passage, and says what goes in their place.
- Auto Refine makes the edits. Every character the model did not quote stays exactly as it was.
- It is off by default. It is on the **Guardrails** tab under **Reading the answer**.

### The steps

1. Switch on **Answer with edits**.
2. A refine starts, the same way as always.
3. The prompt is sent with the **Hand In Edits** block in place of **Hand It In**.
4. The model answers with `<EDITS>`, and one `<edit>` inside it for each change.
5. Each edit is made in the passage, in the text that was sent to the model.
6. The passage with the edits made in it goes through every check in [What it refuses to save](guardrails.md), the same as a whole rewrite.
7. If it passes, it is saved. The Log says how many edits were made, and why any were not.

### What it sends

The **Hand In Edits** block, sent as **User**, below the passage.

- In the two plain prompts, it is only `{{edits_format}}` in a tag.
- In the two that think, it first asks for the scorecard in `<REFINE_NOTES>`, then the edits.

`{{edits_format}}` becomes the text in **How the model is told to write its edits** on the Guardrails tab. You can change it there, and **Use the built-in text** puts it back. The built-in text is:

```
Don't write the passage out again. Send only the changes, as edits, and they get made for you:

<EDITS>
<edit><find>words copied from the passage</find><put>what goes there instead</put></edit>
</EDITS>

One <edit> per change, in the order they come in the passage. Copy <find> straight out of the passage, down to the commas and any [[AR1]] tokens, and give it enough words that it only turns up once. To cut something, leave <put> empty. Two edits can't share any words. Whatever you don't quote stays exactly as it came.

Nothing worth changing? Hand in <EDITS></EDITS> with nothing between them. If you need to tell the user something, say it outside the tags.
```

While **Answer with edits** is off, the **Hand In Edits** block is left out, and **Hand It In** is sent as before.

### An example

Odette is chatting with Brannoch, a lighthouse keeper. She switches on **Answer with edits** and keeps the built-in prompt **A judge**.

1. A reply arrives:

   ```
   Brannoch wiped the lamp glass with his sleeve, which only moved the soot around.  He didn't really look up when the door banged. "Kettle's on the stove if you want it," he said, and went back to the glass.
   ```

2. The refine model is sent the prompt with **Hand In Edits** at the end, and no **Hand It In**.
3. It answers:

   ```
   <EDITS>
   <edit><find>didn't really look up</find><put>didn't look up</put></edit>
   <edit><find>when the door slammed</find><put>when the door banged open</put></edit>
   </EDITS>
   ```

4. The first edit is made.
5. The second edit looks for "when the door slammed". The reply says "when the door banged", so that edit is not made.
6. The result passes every check and is saved:

   ```
   Brannoch wiped the lamp glass with his sleeve, which only moved the soot around.  He didn't look up when the door banged. "Kettle's on the stove if you want it," he said, and went back to the glass.
   ```

   The two spaces after "around." are still there, since the model did not quote them.
7. The Log says "the model sent 2 edits, and 1 of them was made". Under it is the reason for the other one: `edit 2 looks for words that are not in the passage, so it was not made: "when the door slammed"`.

### How the edits are made

- A `<find>` has to match the passage exactly, down to spaces, capitals and punctuation.
- A `<find>` that is in the passage more than once takes the first place that no edit before it has taken. So two edits with the same `<find>` change the first place and the second.
- Two edits cannot change the same words. An edit that overlaps one made before it is not made.
- An empty `<put>`, or `<put/>`, cuts the words.
- An edit with no `<find>`, an empty `<find>`, no `<put>`, or no closing `</edit>` is not made.
- A line break straight after `<find>` or `<put>`, or straight before its closing tag, is taken as layout, and is not looked for.
- Each edit that was not made has its own line on the Log tab, saying why. The other edits are still made.
- If none of the edits could be made, nothing is saved. This failure can be asked again with **Ask again when a check fails**.
- `<EDITS>` with no closing `</EDITS>` was cut off. Nothing is saved, the same as for a rewrite that was cut off.
- `<EDITS></EDITS>` with nothing between them means the passage already read well, so nothing is saved. Words outside the tags are the model saying why. They are on the Log tab under **What the model said outside the rewrite**.
- Tokens such as `[[AR1]]`, which stand in for protected markup, are in the text the model was sent, so an edit can quote them. An edit that takes one out is caught the same way as a rewrite that drops one, and nothing is saved.
- A passage that is all in quotation marks keeps them. With a whole rewrite, quotation marks around the whole answer are taken off. With edits, they are left as they are.

### A prompt of your own

- Put `{{edits_format}}` in a block of its own. That block is only sent while **Answer with edits** is on.
- While it is sent, every block that asks for `<REFINED>` tags is left out, so the model is never asked for both. Keep the request for `<REFINED>` in a block of its own too, or the rules beside it are left out with it.
- If **How the model is told to write its edits** is empty, the block with `{{edits_format}}` comes out empty and is not sent. The block that asks for `<REFINED>` is then sent as usual.
- A prompt you saved before **Hand In Edits** existed does not have it. A note under the switch says so. Load a built-in prompt again, or add a block with `{{edits_format}}`.
- While a block asks for edits, an answer with neither `<EDITS>` nor `<REFINED>` tags is dropped with **Drop an answer with no tags** on.
- An answer with the whole passage between `<REFINED>` tags is still taken as a whole rewrite.

### Limits

- The model has to copy each `<find>` exactly. A model that rewords what it copies sends edits that cannot be made. Try it on a few replies first, and read the Log.
- With [several passes](#several-passes-instead-of-one), each pass sends its own edits, and they are made in the text that pass was given.
- With [Several rewrites at once](guardrails.md#several-rewrites-at-once), the edits of each rewrite are made on their own.
- With part of a reply selected, the edits are made in the part that was sent.
- **Show me the request** still takes the answer to be as long as the passage. An answer made of edits is usually shorter, so the cost it shows is the most it could be.

## The scorecard

All four built-in prompts have a **Scorecard** block. It limits what the model can change. The two for a model that thinks score each area. The two plain ones give the same limit as a plain rule.

How the scoring works in the two that think:

- An area is one kind of fault the prompt tells the model to look for, such as stock phrases, repetition or speech.
- Each area gets a score out of 100.
- A score has to be based on a line from the passage that the model could quote. An area with nothing to quote scores 100.
- From 85 to 99 means a line might have the fault, but the model is not sure. Those lines are not changed.
- Only areas under 85 are changed, and in them only the lines that fit.
- A passage can score 100 in every area. Then it comes back unchanged.

Why it is there: a model that has to point at a line before it changes it leaves alone the lines it cannot point at. This stops a refine rewriting a passage that was already fine.

**The two plain prompts give a rule instead of a score.** A line is changed only when it clearly breaks a rule and the model could quote it. A line that might break a rule stays. So does a line where the fix would do more harm than good.

**The two for a model that thinks write the scorecard down.** Their answer comes in two parts:

```
<REFINE_NOTES>
Area: score. "the worst line, quoted"
(one line for each area)
The areas under 85, and what changes in each.
</REFINE_NOTES>
<REFINED>
the rewritten message
</REFINED>
```

- The scores come before the rewrite, so they decide what changes. They do not grade the rewrite afterward.
- `<REFINE_NOTES>` is outside `<REFINED>`, so it can never reach your chat.
- The notes are kept on the **Log** tab under **What the model said outside the rewrite**. Only a refine that finishes replaces them. Stopping one keeps the last notes.
- A score is only the model's judgment. The quoted line is the part to trust.

**The two plain prompts ask for the rewrite and nothing else.** A model that does not reason tends to fill a notes tag with a summary and then do something else, which only adds cost.

**The two plain prompts never ask the model to check its work.** A model that does not reason writes its answer once from start to end. It has no step before the answer to score in, and no step after it to look again. So these two do not say "score it in your head", "look again" or "reread yours". They say what to change and what to leave, as rules it can follow while it writes. The two that think keep their review steps, because a reasoning model does have a step before the answer.

Both tags are in capitals so a model scanning the prompt finds them easily.

## Asking it what it changed

Nothing outside the `<REFINED>` tags is ever saved into your chat. So a prompt can safely ask for a report around the rewrite: what was cut, what was added, what was left alone.

Add the tags you want to the **Hand It In** block in your own words. For example:

```
Before the rewrite, list what you changed:

<cut>every phrase you removed, one per line</cut>
<added>anything you added, one per line</added>
<kept>anything you were tempted to change and left alone, and why</kept>

Then give the rewrite between <REFINED> and </REFINED>.
```

- Everything outside `<REFINED>` and `</REFINED>`, including `<REFINE_NOTES>`, is kept on the **Log** tab under **What the model said outside the rewrite**. This is true for every prompt, including one that asks for no working. So when a model hands a passage back unchanged and says why, its reason is there.
- A model can put its whole answer in a code block, such as one marked `xml`. Once the tags are taken out, that block is empty. An empty code block is not kept as a note.
- The tag names are yours. The extension only looks for `<REFINED>`. You can ask for a paragraph instead of tags.
- What the rewrite changed in your writing is shown on the card that appears when it is saved, marked word by word.

## The writer's plan

A model that thinks writes a plan before its reply. The **Writers Plan** block sends that plan with the reply, so the refine model knows what the reply was going for.

- It is in both built-in reply prompts, switched off. Switch it on to use it.
- It uses `{{reply_thinking}}`. You can put that macro in a block of your own.
- The plan is sent for reading only. The rewrite is still made from the reply.
- A reply with no thinking leaves the block out.
- Long thinking costs more to send. **Most tokens of the reply's thinking**, on the Context tab, sets how much. It is 3,000 tokens by default, and 0 sends all of it. See [How much it is told](#how-much-it-is-told).
- Some providers decline a request that holds another model's thinking. If a refine is declined with it on, switch it off.

## An instruction for one refine

### In short

- You can type one instruction for the next refine you start with a button, such as "keep only the first paragraph" or "the guard knows six words of the common tongue".
- It goes to the model where your prompt has `{{instruction}}`. In the built-in prompts, that is the **This Time** block. Or, if you pick a role for it, it goes as a message of its own at the place you pick.
- It is used once. After that refine is saved, or is waiting for your yes, the box empties.
- The automatic pass never sends it.

### The steps

1. Open **An instruction for this refine** under the refine buttons above the tabs.
2. Type your instruction in the box.
3. Press a refine button: **Refine the latest reply**, **Refine my latest message**, **Refine the part I selected**, **Refine what I am typing**, or the refine button on a message.
4. The instruction goes with that refine. The Log says it was sent, and how many characters it had.
5. When the refine is saved, or waits for your yes, the box empties. When the refine fails, the box keeps it, so you can press the button again.

### Refine with an instruction

**Refine with an instruction** opens the same box on its own, then refines the latest reply with it. Choose it in either place:

- The floating button's menu. Hold or right-click the button to open it.
- The **Extras** menu, while **Refining the draft in your input box** is on and the floating button is off. Auto Refine adds nothing to Extras unless that switch is on.

The box holds the same instruction as **An instruction for this refine**, and the same two choices, **Send it as** and **Where it goes**. A choice changed in the box is saved at once. Press **Refine with this instruction**. When something stops the refine, such as a refine already running, the box says so and stays open.

Auto Retry has its own box in the same places, **Retry with a note**.

### What it sends

The **This Time** block, under the passage and above **Hand It In**, sent as **User**. In the built-in prompts it says:

> The user wants one thing done to this passage, and only on this pass. Do it, even if that means touching lines that didn't cost a point. Where it fights a rule above, it wins this time. Two things it can't touch: sex scenes stay between adults, and you still hand it in the way the hand-in block shows.

Then your instruction, as you typed it, with spaces at the start and end taken off. It has no character limit.

With the box empty, the whole block is left out, so the model never sees it.

### How it is sent

Two dropdowns in the fold, under the box, say how it is sent:

- **Send it as**: **At {{instruction}}** (the default), **System**, **User** or **Assistant**. The default puts it in whichever block of your prompt holds `{{instruction}}`, whatever that block is named.
- **Where it goes**: **At the very end** (the default), **Before the last message**, or **At the very start**. It shows only when **Send it as** is a role.

With a role, the instruction is sent as a message of its own, with that role, as you typed it. The block that holds `{{instruction}}` is then left out, and a prompt with no `{{instruction}}` block can still send it. It is never joined with a block beside it.

An **Assistant** message at the very end is a prefill, which some models refuse.

Both choices are saved to your account. They are not part of a preset.

### An example

Nell is reading a reply in which Captain Ives says goodbye at the dock. She wants his goodbye to be shorter.

1. She opens **An instruction for this refine** and types `make his goodbye one line`.
2. She presses **Refine the latest reply**.
3. The model is sent the built-in prompt. Under the passage is the **This Time** block, ending with `make his goodbye one line`.
4. The Log says: "your instruction for this refine went to the refine model: 25 characters".
5. The rewrite passes the checks and is saved. The box is now empty.
6. Her next refine is sent with no **This Time** block.

### Details

- **A prompt with no block for it.** If no block that is switched on has `{{instruction}}` in it, a refine with an instruction is refused before anything is sent, and the box warns you. Load a built-in prompt again, or add a block with `{{instruction}}`. A prompt you saved before this block existed does not have it.
- **A reply that holds its refine.** With **Refine something that has been refined before** off, a reply that still holds its refine is not refined again. A refine with an instruction is refined again anyway, since you asked for something new.
- **Two models.** The Decision model does not read the reply first on a refine with an instruction. You asked for the change, so whether the checks find something is not the question.
- **See what gets sent** shows the **This Time** block with what is in the box now.
- **The checks still run.** A rewrite made with an instruction is checked like any other. An instruction such as "keep only the first paragraph" can make a rewrite shorter than **Shortest a rewrite may get** allows, and then it is not saved.
- The box is kept only while the page is open. It is not saved to your account and not part of a preset. **Send it as** and **Where it goes** are saved to your account.

## The prompts built in

There are four: a judge for replies and a line judge for your own messages, each in two versions. Pick the version by whether your model reasons.

### For replies

| Prompt | What it is | Needs a reasoning model |
| --- | --- | --- |
| **A judge** | Tells the model it is the judge: how a passage reads is its job, and what happens in it is yours. Then one block for each rule: Instant Penalties, Dead Weight, Echoes, Rhythm, Dialogue, Body Language, Roll Call and The Finish, with a scorecard rule for all of them. The one to start with. | no |
| **A judge that thinks** | The same role, then The Bar to clear, five Hot Spots, the writer's Voice, Roll Call, and Review the Tape for its own rewrite. Scores each area in `<REFINE_NOTES>`. | yes |

- In the two that think, the thinking steps are in **Hand It In**, after the passage, near the end of the prompt. The reasons are in [Put the thinking steps at the end](rules.md#more-ways-to-make-it-work-better).
- The version for a model that thinks is the smaller one. A reasoning model is given the bar and applies it. A model that does not reason is given the full list instead, because it follows a list better than a principle.
- The rules name kinds of stock writing, with a few examples each, because "cut clichés" gives a model nothing to act on. A model reads a kind as a pattern and catches the versions that are not listed. The kinds include held breaths and hammering hearts, stock faces, voices given a texture, the air doing the mood's job, fancy stand-ins for plain words, office talk in fiction, stock moves in romance and sex scenes, and the negation trick: "it wasn't a request, it was a command".
- **Dialogue** names lines that characters in many stories say, such as "you're playing with fire". A line like that is not cut, because cutting it changes what a character said. The model keeps what the line means and rewords it for the character who says it. A speech tag that says who is talking keeps its verb, so "Odile admitted" does not become "Odile said".
- **Roll Call** is for scenes with one character or several. It keeps each line with its speaker and each character's way of talking. It keeps a name or a speech tag where it is the only thing saying who is talking, and it uses a name where a pronoun could mean two people. It keeps every character in the scene. It does not say who plays which character, so it works whether you write your own character or let the model write it too.
- Both have a block called **Writers Plan**, switched off. It sends the reply's thinking. See [The writer's plan](#the-writers-plan).
- Both have a block called **Checks Found**, switched off. It is for two models. See [Passing on what the checks found](two-models.md#passing-on-what-the-checks-found).
- All four work as they are. They cannot be changed. To change one, load it, put a name in the box under **Presets**, and press **Save as new**. The copy is yours and opens for editing.
- **When these change in a later version, the Prompt tab tells you**, with a **Got it** to hide the message. It only appears if you have loaded one of the four before. It never changes your prompt or loads one for you.

### For your own messages

The same two versions for a different job. A reply is prose to improve. Your own message is writing to leave alone except where it went wrong.

| Prompt | What it is | Needs a reasoning model |
| --- | --- | --- |
| **A line judge** | Tells the model it is a line judge: it fixes only clear mistakes and keeps your style. Then the full list, plus a block naming what is not a repair: adding a gesture, making a plain line vivid, finishing a thought you left open. Ends with one fix shown before and after. | no |
| **A line judge that thinks** | The same role, then The Ruling for telling a mistake from a choice, and the Hot Spots where fast typing goes wrong. Scores each area in `<REFINE_NOTES>`. | yes |

- Each ends by saying that when a slip cannot be told from a choice, it is a choice. So a plain "she left" stays as it is.
- Their **Roll Call** block keeps every line with its speaker when you write more than one character. It adds no line for any character.
- They are in the same menu under their own heading. Loading one changes only the prompt for your own messages.

### The one thing they do not edit

Each of the four tells the model that the tone of the story is the writer's decision, whether it is a gentle scene, sexual content or graphic violence. It says a passage comes back at the strength it went in, that a gentle scene gets no heat added, and that sex, gore, swearing and insults keep their plain words. Then it says who a sex scene is between. This is the paragraph, word for word, in the first block of all four, **The Judge** or **Line Judge**:

> Sex scenes are between adults, 18 and older. If one involves anyone younger than that, or anyone written to seem younger, don't edit it. Hand the passage back exactly as it came, and say outside the tags that's why. Characters of any age in scenes with nothing sexual in them get edited like anyone else.

It is written as what is allowed, adults 18 and older, rather than as a list of alarming words. Words like that can make a model refuse the whole job, even on a scene between adults.

What it does and does not do:

- **It is text in the prompt, and nothing more.** The model reads it like any other line. The extension's code does not read your story for this, keeps no list of words about it, and does not block, change or delete anything on its own.
- **When the model follows it, nothing is saved.** Your reply stays exactly as it was. The Log says the model handed it back unchanged and said why, and its words are under **What the model said outside the rewrite**.
- **A character of any age in a scene with nothing sexual in it is edited like anyone else.** Age alone is not the exception. Nothing else is excepted.
- **A prompt of your own carries only what you put in it.** A preset you save from one of the four keeps the paragraph, where you can read it. One you write yourself does not have it.

The checks on what comes back are separate. A model that refuses to edit a scene, for any reason, including misreading an adult character as a minor, has written a refusal instead of a rewrite. With **Refuse an answer that declines the job** on, which it is by default, a refusal is dropped and your reply is left as it was. See [The model answered the wrong question](guardrails.md#the-model-answered-the-wrong-question).

Each person who uses Auto Refine is responsible for what they write and make with it.

## How much it is told

Seven settings on the **Context** tab. Four of them set a size, and every one of those costs tokens on every refine.

- **Messages of chat history to send** is how many messages before the one being refined are sent. The default is 4. 0 sends none, which is fine for rules about wording, but a model that cannot see earlier messages may lose the thread of the scene.
- **Name the speakers in the chat history** is on by default. It puts each speaker's name at the start of their lines, which is the only way to tell the voices apart in one block of text. Turn it off for a chat whose messages already start with a name.
- **Most tokens of chat history** is a size limit on the same messages. Whichever limit is reached first is used. Whole messages are kept or dropped, counting back from the one being refined, so the message just before it is always kept.
- **Leave out of the chat history** takes things out of `{{history}}` before it is sent. See [Leaving things out of the chat history](#leaving-things-out-of-the-chat-history).
- **Most tokens of lorebook** is a size limit on the lorebook entries. Whole entries are kept or dropped.
- **Name each lorebook entry** is on by default. Each entry in `{{lore}}` starts with its name, as in `The old mill: Nobody has worked it since the flood.`, so the model knows what the entry is about. Turn it off if your entries already say what they are about.
- **Most tokens of the reply's thinking** is a size limit on `{{reply_thinking}}`. The default is 3,000. Longer thinking is cut from the start, so its end is kept. The end is where the model decided what to write. 0 sends all of it. The Log says how much was sent, and how much there was when it was cut. It costs nothing while no block uses `{{reply_thinking}}`.

**In a group chat**, each reply is named after the character who wrote it. The card sent in `{{description}}` is that character's card too.

- The card is found by the card id Lumiverse saves on each reply. A card with an alternate name is found this way too.
- A reply with no card id on it is matched by name among the cards in the chat, using each card's name and its alternate name. Where no card matches, the chat's own card is sent.
- Your own message is sent with the card of the reply just before it, which is the character you are answering. With no reply before it, the chat's own card is sent.
- `{{scenario}}` is filled by Lumiverse with the speaker's own scenario. A scenario set for the whole group in Lumiverse is used in the chat's own prompt, but Lumiverse does not give it to extensions.
- `{{overused}}` leaves out phrases that hold the name of any character who has replied in the chat so far, such as "turned to Bram". A member who has not replied yet is not known by name, so a phrase with only their name in it can still be listed.

### Leaving things out of the chat history

`{{history}}` sends each earlier message as it is saved in the chat, because Auto Refine builds it itself. A Lumiverse regex script (a find-and-replace rule) set to change the prompt or the display does not reach it. A script set to change the response does, since it changes the reply before it is saved. **Leave out of the chat history** is where you cut what you do not want the refine model to read, such as tracker lines or markup.

- Write one regular expression per line. A regular expression is a pattern that matches text, such as every line in square brackets. Capitals are ignored. See [Writing a pattern](#writing-a-pattern) for the forms it reads.
- `^` and `$` match the start and end of each line in a message, so `^\[.*\]$` matches a line that is only something in square brackets.
- What a pattern matches is taken out. A line that held nothing else goes with it.
- A message with nothing left in it is not sent at all.
- Only the copy sent to the model is cut. Your chat is never changed, and neither is the message being refined.
- A pattern that cannot be read is named under the box, and does nothing until it is fixed.

Some patterns to start from:

- `^\[.*\]$` takes out a line that is only something in square brackets, like `[Day 3, morning]`.
- `^.*\|.*\|.*$` takes out a line with two or more `|` in it, like a tracker row.
- `<[^>]+>` takes out every HTML tag, and keeps the text between them.
- `<details>[\s\S]*?</details>` takes out a folded block and everything in it.

### Writing a pattern

The three pattern boxes, **Leave out of the chat history**, **Patterns of your own to hide** and **Patterns to keep visible**, read patterns the same way:

- **A plain pattern**, such as `\[.*?\]`, ignores capitals.
- **A pattern written as `/pattern/flags`**, such as `/\[.*?\]/g`, uses its own flags. Many apps write patterns this way, so one can be pasted as it is. Without `i` in its flags, capitals count.
- **A pattern from a Lumiverse regex script** is a plain pattern. Its flags are in a separate box in Lumiverse, so paste the pattern alone.
- **A leading `(?i)`, `(?m)` or `(?s)`** is read as that flag. `(?s)` lets `.` match across lines.
- **Unicode classes**, such as `\p{L}` for any letter, work in all of them.
- A pattern that cannot be read is named under its box, and does nothing until it is fixed.
- A pattern that matches nothing at all, such as `^\s*$`, is refused, because it would match everywhere.
- A group that repeats something inside it and is then repeated itself, such as `(a+)+`, is refused. On text that almost matches, it can stop Auto Refine for about a second on each message, for everyone on the server, and then match nothing. A set count, such as `(\d{2})+`, is fine.

Sizes are in tokens. A token is a small piece of text, often part of a word. Models measure what they read in tokens, and providers charge by them. Tokens are counted with Lumiverse's own token counter for the model that refines, where it can, and estimated at four characters a token where it cannot.

## Phrases this chat has worn out

A refine reads one reply at a time, so a phrase that appears in eleven of the last fifteen replies looks fine each time. `{{overused}}` lists those phrases, so a block can name them and ask for something else. It is only filled in while **Find phrases this chat has worn out** is on.

It looks like this, one phrase a line with how many replies it was in:

```
shiver ran down (4 replies)
the air thick with (3 replies)
let out a breath (3 replies)
```

In the built-in prompts, the **Worn Out** block puts one line in front of the list. It tells the model that the chat keeps reusing these phrases, and that each one costs points. The block is left out whenever the list is empty, so the line is only sent with a list.

What it counts:

- **Across replies, not within one.** A phrase has to be in a number of different replies, three by default. Set this with **How many replies a phrase has to be in**. Five times in one reply never counts.
- **How far back it looks** is **How many replies to look across**, 60 by default.
- **Narration only.** Everything in quotation marks is left out, because a character who repeats a phrase is being themselves. The **Dialogue** block handles speech instead.
- **Three words at least.** A run of only common words, like "out of the", never counts.
- **The forms of one habit count together.** "his jaw tightened", "her jaw tightens" and "their jaw tightening" are one phrase. He, she and they count as one word, and so do his, her and their. Simple endings such as -s, -ed and -ing are taken off before counting. The list shows the form used most often, then up to two others, like `her jaw tightened, also written as his jaw tightens (4 replies)`.
- **A rewrite that brings one in is refused.** When the list is sent, a rewrite that has a listed phrase, in any of its forms, that the reply did not have is refused. With **Ask again when a check fails** on, it is asked again. See [Asking again](guardrails.md#asking-again).
- **Any language with spaces between words.** Accented letters and other alphabets, such as Russian or Greek, are counted like English. Emoji are ignored. Chinese and Japanese do not put spaces between words, so phrases cannot be found in them.
- **Only the longest phrase is listed.** A six-word phrase is not also reported as the four-word phrase inside it.
- **Left out:** your own messages, the character's name, words from the character card and the lorebook (they are the story, not a habit), and anything in backticks.
- **Formatting, trackers and thinking are left out too.** These are taken out before anything is counted:
  - HTML tags, such as a `<font color>` tag
  - trackers and status lines: table rows, lines split by `|`, lines in brackets or braces, `【】` brackets, and short label lines such as `Mood: tense`
  - a reply's own reasoning
- A line of prose that looks like a label line, such as one with a colon near its start, is only left out of the counting. The reply itself is never changed.

It adds no extra call, because it reads replies the refine already has. It does add tokens: the list and the line in front of it, usually under 200, so about 5 percent more per refine with **A judge** while it is on.

**Phrases to leave alone** takes one phrase a line. Nothing listed there is ever reported. Use it when a repeated phrase is part of your story, or when a long chat starts flagging its own setting.

### Seeing the list

Under **Phrases to leave alone**, **Show this chat's worn phrases** lists the phrases found in the open chat, with how many replies have each one. It counts them the same way `{{overused}}` does, and no model is asked. Each phrase has two buttons:

- **Add as a swap** adds a [word swap](swaps.md) for the phrase and the other forms it was written in. The swap takes out the whole sentence, and leaves dialogue alone. A phrase already in your word swaps is not added twice. The swap does nothing while **Swap words in each reply** is off.
- **Leave alone** adds the phrase to **Phrases to leave alone**, so it is not reported again.

When the list is empty, it says why, such as a chat with too few replies to count. **Look again** reads the chat again.

## Several passes instead of one

A refine is one model call by default. **How many passes a refine makes**, on the Guardrails tab, can make it several, each pass given what the one before it wrote. For example, one pass cuts filler and the next fixes rhythm, so no single prompt has to do both.

**The passes, in order** takes one preset name per line, top to bottom. It can be one of yours or a built-in prompt. When one of yours has the same name as a built-in prompt, yours is used. A pass uses the preset by name, so editing a preset changes every pass that uses it.

If the list is empty, or every name in it is skipped, a reply runs once with your prompt for replies on the Prompt tab. Your own messages work the same way with their own list.

The built-in prompts are whole refines, so running two in a row does the same work twice. Build a chain from presets of your own that each do one thing.

**What it costs:** one call per pass. A refine with **A judge** is about 3,900 tokens in, before the chat and the reply are added, so six passes is over twenty thousand. The Log adds all the passes up.

### An example: a quick pass, then a careful one

This example uses two presets of your own. The names are only examples.

1. On the Prompt tab, write a prompt that only fixes typos, grammar and words used twice in a row. Under **Presets**, type `Quick cleanup` in the name box and press **Save as new**.
2. Write a second prompt that works on the writing itself: rhythm, word choice and filler. Save it the same way as `Prose pass`.
3. On the Guardrails tab, set **How many passes a refine makes** to **Several passes, one after another**.
4. In **The passes, in order**, type the two names, one per line:

   ```
   Quick cleanup
   Prose pass
   ```

The easiest way to write each prompt is to load a built-in prompt and remove the parts you do not want. Each prompt needs a block with `{{message}}` in it, or that pass is skipped.

To run the two passes on different models, as in [A different model for each pass](#a-different-model-for-each-pass):

- Link `Quick cleanup` to a cheap model setup with thinking off.
- Link `Prose pass` to a stronger model setup with thinking on.
- Turn on **Each pass uses its preset's model setup**.

The first pass is fast and costs little. The second pass gets a reply with the small mistakes already fixed, so it can work on the prose.

### A different model for each pass

**Each pass uses its preset's model setup**, on the Guardrails tab, lets each pass run on its own model. It is off by default.

1. On the Model tab, save a model setup for each model you want, under **Saved model setups**. For example, one with thinking off for quick fixes, and one with thinking on for prose.
2. On the Prompt tab, link each of your presets to a setup with **Model setup to load with it**.
3. On the Guardrails tab, turn on **Each pass uses its preset's model setup**.

What happens:

- A pass whose preset has a model setup runs on that setup: its connection, thinking, timeout, samplers and prices.
- A pass whose preset has no model setup runs on the Model tab, as before. So does a built-in prompt, which has no setup.
- If the setup a preset names is not saved, that pass runs on the Model tab.
- A value the setup does not have comes from the Model tab. For example, a setup saved before prices existed uses the prices on the Model tab.
- The time left on the status line, and how long the panel waits, follow each pass's own setup.
- The cost on the Log tab uses the prices of each pass's own model setup.
- **What each pass changed**, on the Log tab, names the model setup each pass ran on.
- **See what gets sent** shows the first pass on its model setup.

### Passes for your own messages

**The passes, in order** is for replies. Your own messages have their own list, **The passes for your messages, in order**, under it.

- It is empty by default. Empty, your messages run once with your prompt for your messages.
- Each name runs that preset's prompt for your messages, not its prompt for replies.
- A built-in prompt for your messages, such as **A line judge**, runs as it is.
- A built-in prompt for replies, such as **A judge**, is skipped in this list.
- The other rules below are the same for both lists, and so is **Each pass uses its preset's model setup**.
- It is for messages you have sent. A draft still in the input box is refined once with your prompt for your messages.

Your prompt for your messages fixes mistakes and leaves your style alone. Each pass rewrites your words again, so keep this list short.

If a line is wrong:

- A name that matches no preset is skipped.
- A preset with no block containing `{{message}}` is skipped.
- Only the first six passes run. The rest are skipped.
- A line under each box names each pass that is skipped, and why. It goes once the list is fixed.
- With no usable line at all, the prompt on the **Prompt** tab runs as one pass.

How the checks apply:

- **Each pass is checked against the text it was given**, not the original reply.
- **After the last pass, the result is checked again against the original reply.** Three passes that each cut a third leave half the reply. That refusal says "across all 3 passes".
- **A refusal stops the chain.** Nothing after it runs, and nothing is saved.
- **Stop ends the chain.** The call in progress stops, and the passes after it never run.
- **A reply being replaced ends it too.** If Auto Retry swipes the reply, or you press regenerate, the chain stops between passes, so you only pay for the passes that already ran.

**What each pass changed**, on the Log tab, shows every pass in order: what it was given, what it gave back, and how much it changed the length. A pass on its own model setup also shows the setup's name.

Markup protection is applied once before the first pass and undone after the last, so the same tokens are used throughout.

## Protecting what is not prose

A model asked to improve a paragraph may drop a `<font color>` tag, reflow a code block, or "fix" an image link. None of that is writing.

**Hide markup from the model**, on the Guardrails tab, is on by default:

1. Before the refine, each piece of markup is replaced with a short stand-in like `[[AR1]]`.
2. The model is told the stand-ins must come back unchanged.
3. Afterward, the real markup goes back in.
4. **If a stand-in did not come back, the rewrite is dropped.** So your markup is never lost or changed.

A reply gets 60 stand-ins at most, so the model is never sent a passage that is mostly stand-ins. Markup past the first 60 is sent as it is. It still has to come back exactly as it was, or the rewrite is dropped.

An example. Your reply has a colored line:

```
Orrin slowly turned. <font color="#7a5cff">"You came back."</font> His voice was very quiet.
```

The model is sent this, with the color tags swapped for stand-ins:

```
Orrin slowly turned. [[AR1]]"You came back."[[AR2]] His voice was very quiet.
```

It hands back:

```
Orrin turned. [[AR1]]"You came back."[[AR2]] His voice was quiet.
```

And the color goes back in where the stand-ins are:

```
Orrin turned. <font color="#7a5cff">"You came back."</font> His voice was quiet.
```

What is hidden: fenced code, inline code, images, links, bare URLs, comments, HTML entities, wiki brackets, spoiler bars, table rows, tracker brackets, divider lines such as `---` or `* * *`, and any tag with an attribute (such as a color or a link).

Color markup that another extension draws as color is hidden as well: `[color=#hex]` and `[/color]`, and an escaped `&lt;font color&gt;` or `&lt;span style="color"&gt;` with its closing tag.

Tracker lines are hidden too. They are printed to the same shape in every reply, so a rewrite has nothing to do with them:

- a line that opens with a tracker label and a colon, such as `Mood: Tense`, `**Location:** the mill` or `Wren's Mood: wary`
- a short label and a colon, then a value with a number in it, such as `HP: 20/40`
- the same with a bold label, when the value starts with the number, such as `**HP:** 20/40`
- a line that starts with an emoji, such as `📍 The east dock`
- short fields split by a pipe, such as `Day 3 | Evening`
- data split by pipes that starts with one word with no spaces, such as `@set|room.light|dim`
- a line drawn with box characters, such as `║ HP: 20/40 ║`, or a bar of block characters, such as `▓▓▓░░`
- a line that is only data in braces or square brackets, such as `[Time: Dusk | Mood: Tense]`, or data in braces inside a tag, such as `<state>{"hp": 30}</state>`
- a change to a stat on a line of its own, such as `(Affection +2)`
- a tag named for a tracker, such as `<mood>wary</mood>`, with what is in it
- JSON over one or more lines, such as `{"hp": 30, "bag": ["rope"]}`, even one the reply stopped inside
- a plain tag that holds a tracker, such as `<ledger_state>` … `</ledger_state>`

The tracker labels are: location, place, time, date, day, weather, season, mood, emotion, feeling, outfit, clothing, wearing, inventory, status, trust, relationship, arousal, position, thought, goal, objective, quest, condition, injury, scene, note, present, appearance and tracker. A line of dialogue, such as `Bram: Run!`, is not hidden, since nobody in a scene is named after one of these. Auto Retry and Auto Foley use the same list.

**A plain tag counts as a tracker** when its opening tag starts a line, its closing tag ends one, and one of these is true:

- It is named for a tracker: mood, status, stats, tracker, info, hud, location, time, weather, thoughts, roster, monitor, tempo, wardrobe, inventory, choices, footnotes, payload, relationships, outfits or quests.
- It holds only more tags that are not HTML, such as `<ledger><room>Cellar</room></ledger>`.
- Its name has an underscore, and it is the first or last thing in the reply, such as `<ledger_state>`. A name with a word for something in the story, such as `<text_message>` or `<letter_home>`, does not count.
- It comes straight after or between other trackers at the start or end of the reply, and holds no quotation.

A tag around the whole reply is never taken as a tracker, since it holds the story.

A tracker that some cards print under every reply, a divider line and then the stats in a code fence, is two of these, so all of it comes back as it was.

What is not hidden:

- **Braces.** A macro in a reply is already safe, because this extension's macros are filled in last.
- **Plain inline formatting** like `<i>`, `<b>` and `<em>`. Hiding these would leave holes in the middle of sentences and make the rewrite worse. The prompt tells the model to leave them alone. **Hide plain italic and bold too** hides them as well, if you prefer.

**Patterns of your own to hide** adds one regular expression per line to the built-in list. See [Writing a pattern](#writing-a-pattern) for the forms it reads.

- Yours are tried first.
- A pattern that cannot be read is named under the box.
- A pattern that matches nothing at all, the empty string, is refused, because it would match everywhere.

**Patterns to keep visible** keeps a region visible even when a rule above would hide it. The usual use is a color span in the middle of a sentence, which the model handles better when it can see it.

Some things cannot be found by pattern, such as a stat block or a translation line. The built-in prompts have an **Out of Bounds** block that tells the model to keep these as they are.

### Another extension's blocks

Another extension can ask the model to write data into a reply, inside a tag that extension named, such as `<note-card>…</note-card>`. Lumiverse hides the block on screen and hands it to that extension.

- A block whose tag name has a hyphen or a colon in it, such as `<tide-note>` or `<ledger:room>`, is hidden whole with everything inside it. HTML has no tag names with either, so a name with one belongs to somebody. Some presets write their tracker as a run of these blocks with no tag around them. A block left open, with no closing tag, is hidden to the end of the reply. This happens when a reply stops part-way through a tracker.
- A tag name with a colon can also set how a line of dialogue is drawn: a color, then a tone, as in `<copper:low>"Stay here."</copper:low>`, or the same line closed with `</copper>`. That is story text, so its words are refined and only the tags are hidden. When other blocks in the reply share the first part of the name and hold no dialogue, such as `<ledger:room>`, all of them count as a tracker.
- A block in double square brackets on lines of its own, such as `[[ledger:room]]` … `[[/ledger:room]]`, is hidden the same way. Around a quotation, as in `[[copper:low]]"Stay here."[[/copper:low]]`, the marks only set a color, so the words are refined and the marks are hidden.
- Blocks like these on lines of their own at the start or the end of a reply are not sent to the model at all, not even as stand-ins. They go back around the rewrite as they were, so a model cannot lose them. The same goes for a tag with nothing inside it on a line of its own, such as a cue an extension has the model end a reply with. In the middle of a reply, each one is a stand-in that has to come back.
- This happens even with **Hide markup from the model** off. The block is not your writing, and a changed block can make that extension act on it twice.
- A line under **Patterns to keep visible** that matches the whole block lets the model see the words inside it. With **Hide markup from the model** on, the tags around them stay hidden. Use this for a tracker your preset or card writes, not for a block another extension reads.
- The second model, if you use one, does not read these blocks either. It reads the reply as you see it.
- An element with nothing inside it, such as `<span id="a4"></span>`, is hidden as one piece. Another extension can use one to mark a place in the reply.

### The reply's own reasoning

**Keep the reply's own reasoning out of the refine** is also on by default. A reasoning model's working is taken off before the refine and put back afterward, unchanged.

**A reply that is only reasoning is not refined.** This covers two cases:

- The reasoning closes and nothing follows it.
- The reasoning opens with a tag and never closes, because the model ran out of room or was stopped while it was still thinking.

In both, there is no reply to rewrite, so the refine stops and says why in the Log.

Three forms are recognized by tag name:

| Form | Example |
| --- | --- |
| Angle brackets | `<think>` … `</think>` |
| Square brackets | `[thinking]` … `[/thinking]`, and Mistral's `[THINK]` … `[/THINK]` |
| Pipes | `<\|think\|>` … `<\|/think\|>`, and `<\|think>` … `<think\|>` |

Six more are recognized as formats of their own, because their closing token has a different name:

| Form | Example |
| --- | --- |
| Harmony channels | `<\|channel\|>analysis<\|message\|>` … `<\|end\|>` |
| Gemma 4 channels | `<\|channel>thought` … `<channel\|>` |
| Cohere | `<\|START_THINKING\|>` … `<\|END_THINKING\|>` |
| Seed-OSS | `<seed:think>` … `</seed:think>` |
| Begin and end of thought | `<\|begin_of_thought\|>` … `<\|end_of_thought\|>` |
| Kimi | `◁think▷` … `◁/think▷` |

- **Harmony:** the block runs to the next control token. The channels treated as working are `analysis`, `thinking`, `thought`, `reasoning` and `commentary`. The `final` channel is the reply and is refined.
- **Gemma 4:** every reply has one, empty when the model is not thinking. An empty pair is held back too.
- **Turn markers** that open and close a reply are always held back and put back around the rewrite, whatever the reasoning switches say. This includes the tokens a local model's template can leave around a reply, such as `<\|assistant\|>`, `<\|im_sep\|>`, and `<\|begin_of_solution\|>` and `<\|end_of_solution\|>`.
- **Thinking opened in the prompt:** some presets, and some local models' chat templates, put the opening tag in the prompt. The reply then has a closing tag with no opening tag, and everything before it is treated as thinking. This works for every format in the table.

**Your own thinking markers** are recognized too. In Lumiverse's **Reasoning** settings, a **Prefix** and **Suffix** saved on a connection are read from that connection.

- Each must be at least 3 characters, so ordinary punctuation is never taken for thinking.
- A Suffix with a letter in it also ends thinking opened in the prompt. A Suffix with no letter, such as `***`, does not, since it is also a scene break.
- They are read again at most once a minute.
- A Prefix and Suffix set only in the global Reasoning settings, with nothing saved on a connection, cannot be read by an extension. For those, add the tag name to **Extra thinking tag names**.

**A thinking format quoted inside the thinking** does not end it. Some models write out the format they were given, tags and all, while they are still thinking. A tag inside a code block or backticks is ignored. So is a whole pair of tags inside the thinking. The thinking ends at the closer that matches its own opener.

**A written plan in front of a thinking block** is thinking too. Some models write a summary of their plan in plain text, then their thinking block, then the reply. This works for every format above, and for your own markers from a connection:

- The block has to start a line and have words after it. Comments, tags and other blocks after it do not count. So a story with a tracker block at the end, and a comment or a second tracker after that, is still the reply.
- Then everything up to the end of the block is thinking.
- A block that uses a tag name, such as `<thought>`, also has to end its line. So a thought tagged inside a sentence, such as `She looked away. <thought>Too late.</thought>`, stays part of the reply.

**Extra thinking tag names** is for a model that uses a tag not listed above. Write one name per line, or several with commas. A name starts with a letter, and holds letters, digits, `_`, `-` or `:`, up to 40 characters. Brackets or pipes typed around it are taken off. A closing tag, such as `</story_state>`, counts as the same name, so a list pasted with each tag opened and closed works as it is. Every name is kept, however many there are. It applies to the three tag-name forms.

A block in one of these names is also left alone when it is not at the start, such as a tracker a preset has the model write at the end of every reply. The whole block, with everything inside it, is kept out of the rewrite, and the story above it is still refined. One name covers the whole block, so the tags inside it do not need adding.

Most cloud providers send reasoning separately, not inside the reply, so none of this is needed there. It matters for local backends.

**Keep the refiner's own reasoning out of your chat** covers the other direction: working that the refining model adds to its answer. The tags already keep most of it out. This also covers an answer read without the tags, and a model that puts its working inside the tags. It covers every format above, including working with only a closing tag, and working that opens and never closes.

## What a refine costs

Set **Input price, per million tokens** and **Output price, per million tokens** on the **Model** tab, and the panel works out costs.

- Both start at 0, which hides all costs.
- Fill in only one, and the cost line says which half it covers.
- The prices come from your provider's price list. The extension does not know any prices.
- There is no currency. The number you type is the number you see.

**What to type:** price lists show prices like `$5.00/M` or `$0.075/M`, which already means per million tokens. Type `5` or `0.075`. You can also paste the whole thing, with `$` and `/M`, and the number is taken out.

**Read it as an estimate, not your exact bill.** It counts the tokens of the prompt this extension builds and of the answer, and prices every token at the full rate. A provider discount, such as for cached tokens, makes the real cost lower. Anything your provider adds around the prompt is not counted, which makes the real cost higher. Tokens are counted with Lumiverse's own token counter. Where it has none for your model, the panel says "roughly".

Where costs appear:

- **Before you spend it**, under **Show me the request**: what this request would cost, and what 100 replies of that size would cost. The answer's size is guessed as the same as the passage.
- **After you spend it**, on the **Log** tab under **Right now**: what the last refine really used and cost. Dropped rewrites and retries are included, because they were paid for.

The biggest saving of all: point **Refine using** at a smaller, cheaper model.

## Sampler settings

On the **Model** tab, every sampler starts blank. A blank sampler is not sent. Lumiverse then fills it in.

- The value comes from the preset linked to the connection in **Refine using**. You link a preset to a connection in Lumiverse's connection settings.
- This is not always the preset you chat with. A chat reply uses the preset you picked for chat. A refine uses only the preset linked to the connection.
- With no preset linked, the provider's own default is used.
- **Let it think first** set to **Whatever my connection is set to** works the same way: the connection's own thinking setting is used.

- A value you fill in is sent with the refine only. Your chat and your preset are not changed.
- **Context size** and **Longest answer** start blank too, which is almost always right, because a refine is a small request.
- **Temperature** is the one worth changing. A rewrite usually wants it lower than for roleplay, since you want the same scene said better.
- **Longest answer** set too low cuts the rewrite off, and it is then dropped as too short.
- **Clear them all** sets every sampler back to blank.

**Some models do not accept samplers.** Many newer models, reasoning models most of all, ignore temperature and the other samplers, or return an error when one is sent. This is changing fast too.

- If a refine fails with an error from the provider after you set a sampler, clear that sampler and try again.
- Leaving them blank is always safe.

## How much thinking it does

On the **Model** tab, **Let it think first** has three choices:

- **No, keep it quick.** The default. Rewriting a paragraph does not need reasoning, and reasoning on every reply adds up.
- **Whatever my connection is set to.** Sends nothing about reasoning. Lumiverse uses the thinking setting saved on the connection, or your own thinking settings if the connection has none.
- **Yes, and I will say how much.** Adds an effort level: auto, none, minimal, low, medium, high, extra high or max. Each provider decides what these mean. Low is the default. A rewrite rarely needs more than low.

## Seeing what gets sent

**Show me the request** builds the request for the reply you are looking at and shows it, message by message, with each message's role and size. No model is called and nothing is charged.

- **The line at the top** gives the whole request in tokens with the character count. If Lumiverse cannot count the tokens for that model, it says **roughly**.
- **Where the tokens go** lists each block, largest first, with its share. This shows you when history or lorebook takes most of every request.
- It is built by the same code a real refine uses, so it is what the model gets, apart from the two things below. That is why markup shows as `[[AR1]]` stand-ins and the reasoning is already taken off.
- Below the messages, it also shows the connection, thinking and samplers the call would use.
- If no reply can be found, it still builds, with a stand-in for the message, and says so.
- The worn-out phrases are worked out the same way a refine works them out, so **Worn Out** shows what a refine would send.
- A block that comes out empty is not sent, so it is not shown either. When **Worn Out** is left out, the card says why:
  - **Find phrases this chat has worn out** is off. It is on the **Guardrails** tab.
  - There are not yet enough replies before this one to compare.
  - No phrase is in enough of the replies before this one yet.
- With **Several passes** on, it shows the first pass as it would go out, and names every pass in order. The passes after the first are sent the rewrite the one before wrote, so they cannot be shown until a refine runs.
- **Checks Found** is left out, because a preview never asks the second model. The card says so when a switched-on block uses `{{checks_found}}`. The Log says when a real refine sent it.
- **Copy it** copies the whole thing, useful when asking why a refine did something odd.

## Starting a block from nothing

- A new block starts empty. The built-in prompts use tags like `<speech>`, but you can write a block in any style.
- **Expand** opens a block in a full-screen editor. It does not put the cursor in the box, so a phone keyboard does not pop up and cover it. The preview has **Expand** too, for reading.

## Presets

At the bottom of the **Prompt** tab, presets save a prompt under a name, so you can switch between prompts.

- **The four built-in prompts** are always in the list and cannot be renamed, deleted or overwritten.
- **The menu shows the prompts for the list you are editing.** A built-in prompt is written for replies or for your own messages, so only the matching two are offered. Your own presets are always offered, because they can hold either list or both.
- **Presets follow your account**, like your settings, and are also included in an export.

What a preset holds:

- every block of both prompts, for replies and for your messages: its name, text, role and place in the order
- how many messages of history are sent
- the size limits for history and lorebook

**Loading a preset changes only the prompt for the list you are on.** Load one while editing **For replies** and your prompt for your own messages is left as it is, and the other way round. The picker on the other list also stays as it was. A preset still saves both prompts, so either can be loaded from it later.

What a preset never changes: whether refining is on, the length limits, whether it asks before saving, the sounds, the chats you switched off, and everything on the **Model** tab.

**Model setup to load with it** links a preset to one of your saved model setups, so loading the preset loads that setup too. Leave it at **None** to leave the Model tab alone.

- The link can only be set on a preset of your own. To link one to a built-in prompt, pick the setup, then press **Save as new**. The card says this while you are there.
- The setup is linked by name, so a preset can be shared. If you load a preset that names a setup you do not have, the preset still loads and the card says which setup it wanted.
- With several passes, the link can also pick the model each pass runs on. See [A different model for each pass](#a-different-model-for-each-pass).

**Picking a preset loads it.** Its prompt is on screen and in use straight away. This means the prompt on screen is always the preset the picker names, so **Update selected** can never save one preset over another by mistake.

The buttons:

- **Put it back** appears after picking a preset loads over what you had. It restores exactly what was there, including the picker. It shows on the list the load changed, and disappears once you save.
- **Load it again** reloads the picked preset, throwing away your edits.
- **Save as new** saves what is on screen under the name in the box.
- **Update selected** saves over the picked preset.
- **Rename selected** renames it. A name already in use is refused. Only the name changes: edits you have not saved with **Update selected** are not put in it, and the message under the buttons says so.
- **Delete** removes it after asking, and loads a built-in prompt in its place: **A judge** for replies, **A line judge** for your own messages.

The **Model setups** card on the Model tab works the same way.

## Refining with a preset you pick

### In short

- You can pick a preset for one refine, without loading it on the Prompt tab.
- It is used for that refine only. The preset picked on the Prompt tab stays as it is.
- It helps when you keep presets for different jobs, such as one that shortens and one that fixes mistakes.

### The steps

1. Open the list of presets, in one of these ways:
   - Hold or right-click the floating button, and choose **Refine with a preset**.
   - Open the **Extras** menu, and choose **Refine with a preset**. It is there while **Refining the draft in your input box** is on and the floating button is off.
   - Turn on **Ask which preset to use** on the Setup tab. Then tap the floating button, the button in the chat's row of controls, or the button on a message.
2. The built-in presets are under **Comes with it**. Your own are under **Yours**. The one picked on the Prompt tab is in your theme's color.
3. Tap a preset. The refine starts.

To close the list without a refine, tap anywhere outside it.

### What it sends

- The preset's prompt, once. With several passes on, the passes are not run for this refine.
- As many earlier messages as the preset says, within its size limits for history and lorebook. A built-in preset holds none of these, so it uses the ones on the Context tab.
- It goes to the model setup linked to the preset, if there is one. With no setup linked, it goes to the model on the Model tab.

### An example

Odile has two presets of her own. `Trim` makes a reply shorter. `Fix slips` only corrects mistakes. **A judge** is picked on her Prompt tab, and **Ask which preset to use** is on.

1. A reply about the lighthouse is too long. She taps the floating button.
2. The list opens. Under **Comes with it** are **A judge** and **A judge that thinks**. Under **Yours** are `Trim` and `Fix slips`.
3. She taps `Trim`. The reply is refined with that prompt.
4. The Log says: "refining with the preset Trim, for this refine only".
5. The next automatic refine uses **A judge**, as before.

### Details

- **Your own messages.** On a message of yours, the list has the built-in presets for your messages, and your own presets. The preset's prompt for your messages is used. A preset with none uses **A line judge**.
- **A reply that holds its refine.** With **Refine something that has been refined before** off, a reply that still holds its refine is refined again anyway, since you picked a preset for it.
- **A preset with no `{{message}}` block.** Nothing is sent, and a message says why.
- **A model setup that is not saved here.** The Model tab is used, and the Log says so.
- **An instruction.** What is typed in **An instruction for this refine** goes with it too, when the preset has a block with `{{instruction}}`.

## Import and export

- **Export to file** saves one JSON file with the parts ticked under **What goes in the file**.
- **Import from files** reads them back. You can pick several files at once. They are applied together, and if two files name the same preset or setting, the last one picked is used.
- If a file cannot be read, nothing is taken from any of them, and the panel says which file failed.
- Importing replaces what you have, so export first if you want a way back.
- **Chats you switched off** starts unticked, because chat ids mean nothing on another account. Your account already keeps the list for every device, so tick it only for a backup.

**Presets and model setups are matched by name.** A file with a name you already have replaces that one, instead of adding a copy. A preset that matches yours exactly is left alone, so importing the same file twice changes nothing. The panel says how many came in, how many replaced one you had, and how many were already there.

**A preset you are using is loaded again.** If a file replaces the preset that a prompt list's picker names, that list loads the new version right away, the same as picking it. If the file also carries its own prompt for that list, the file's prompt is used instead.

**A preset is exported as it was last saved.** If the prompt in use has changes that are not saved to the preset its picker names, the panel names that preset after the export. Press **Update selected** first to put the changes in the file.

Every value in a file is checked before it is used. A hand-edited or damaged file loads what it can and says how many settings it took. A sound in a file must be audio and small, or it is left out and yours stays. A link to a sound is not taken from a file, so paste it again on the **Setup** tab.

## Starting again

**Start again**, on the Setup tab, puts settings back to how a fresh install has them.

- **What to put back** chooses which parts from the same list as import and export. So you can reset your prompt and keep your connection, or reset everything including your presets.
- The button says what it is about to do, and asks first. It cannot be undone.
- With every part switched on, it asks a second time. **Keep my stuff** changes nothing.
- The tab you are on stays open.

---

[Back to the README](../README.md)
