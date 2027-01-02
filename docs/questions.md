# Questions people ask

Please read this page before you ask for help. Each answer is short, and links to the page with the detail.

## Setting it up

**Which version of Lumiverse do I need?**

The `staging` version. Lumiverse comes in two versions: `staging` gets fixes and new features first, and `main` gets them later. Auto Refine is built and tested on `staging`. You can still use it on `main`, at your own risk. Some parts may not work and some settings may be missing there, and I cannot help with a problem that comes from something `main` does not have yet. On `main`, a window shows once with the steps to switch, for a phone or a computer. See [Install](../README.md#install).

**Do I need to set anything up?**

No. A prompt comes with it, so switching it on is all the setup you need. Everything else is optional. See [What to use](recommended.md#start-here).

**Where are the settings?**

In the **Auto Refine** tab of Lumiverse's sidebar drawer. There is no settings window. You can also find the tab with `Ctrl+K`. See [Settings](settings.md).

**Why does it not refine new replies by itself?**

**Refine every new reply automatically** is off until you turn it on. It is above the tabs. Until then, a reply is only refined when you press a button. See [Above the tabs](settings.md#above-the-tabs).

**Which model should it use?**

A fast, cheaper model that follows instructions well. It does not need to be the model you chat with. Pick it in **Refine using** on the Model tab. Left on its default, it uses the model you chat with. See [What to use](recommended.md#start-here).

**Can I write my own prompt?**

Yes, in a copy. The four built-in prompts are read-only on purpose, so they always stay as they came. To change one:

1. On the Prompt tab, pick the built-in prompt to start from.
2. Type a name in the box under **Presets**.
3. Press **Save as new**.

The copy is yours and opens for editing. Change the text of any block, switch blocks off, or add your own. To go back, load one of the four built-in presets.
See [The Prompt tab](prompt.md#the-prompt-tab).

**Can I pick a preset without opening the panel?**

Yes. On the Setup tab, turn on a button, such as **A floating button**. Then turn on **Ask which preset to use** under it. Now a tap on that button lists your presets, and the one you tap is used for that refine only. See [Refining with a preset you pick](prompt.md#refining-with-a-preset-you-pick).

**Can a refine make more than one pass, like Recast Post-Processing in SillyTavern?**

Yes. On the Guardrails tab, set **How many passes a refine makes** to **Several passes, one after another**. In **The passes, in order**, type one preset name per line. Each pass gets what the one before it wrote. Turn on **Each pass uses its preset's model setup** to run each pass on its own model. Each pass is one more call. See [Several passes instead of one](prompt.md#several-passes-instead-of-one).

**Does it catch phrases the model keeps repeating across replies?**

Yes. Turn on **Find phrases this chat has worn out** on the Guardrails tab. It is off by default.

- It reads the narration of the last 60 replies in the chat, and finds phrases that are in 3 replies or more. Both numbers can be changed under the switch.
- Each built-in prompt sends that list to the model, so the rewrite says something else.
- A rewrite that brings in one of those phrases is refused.
- Dialogue, your own messages and names are left out.
- It adds no extra call.

It works on a reply after the chat model has written it. It does not change what the chat model is sent. See [Phrases this chat has worn out](prompt.md#phrases-this-chat-has-worn-out).

**Can I see which phrases it found?**

Yes. Press **Show this chat's worn phrases**, under **Phrases to leave alone** on the Guardrails tab. Each phrase can be added as a word swap, or kept as it is. See [Seeing the list](prompt.md#seeing-the-list).

**Is there a limit on how much I can write?**

No. Your prompt, its blocks, the notes, the checks, the word swaps and the instruction for one refine have no character limit. Everything you write is sent whole. A long prompt costs more on every refine, since the provider charges for every token sent. See [What a refine costs](prompt.md#what-a-refine-costs).

**Should I turn thinking on?**

For most refines, no. **Let it think first** starts on **No, keep it quick**. A refine is an edit, and the built-in prompts give clear rules a model can follow as it writes. Thinking adds time and cost to every refine. If you do turn it on, use a prompt **that thinks**. See [Thinking on or off](recommended.md#thinking-on-or-off).

**Do my settings follow me to my phone?**

Yes. They are saved to your Lumiverse account, so every browser and device you use finds the same setup. There is no Save button. Each change saves as you make it. See [How settings are saved](settings.md#how-settings-are-saved).

**How do I refine on my phone without opening the drawer?**

Turn on one of the ways in, on the Setup tab: **A floating button**, **A button in the chat's row of controls** or **A button on every message**. All are off to start. See [Ways to reach it](setup.md#ways-to-reach-it).

**Can I turn it off in one chat?**

Yes. Press **Turn off here** in the **This chat** card on the Setup tab. Other chats are left as they are. The floating button's menu has the same switch, as **Turn off in this chat**. See [This chat](setup.md#this-chat).

**Can it refine my own messages?**

Yes, but only when you press a button. Your own messages are never refined automatically. They have their own prompt, which fixes mistakes and keeps your style. See [Every way to refine](settings.md#every-way-to-refine).

**Does it work with replies in other languages?**

Yes. The reply is sent in its own language. The built-in prompts are written in English, and they tell the model to keep the language the passage is written in. A prompt of your own can say the same, such as "Write the rewrite in the language of the reply." Word swaps, Cut filler and the length limits work in any language, including Chinese and Japanese. A refusal is recognized in English, Spanish, Portuguese, French, German, Italian, Russian, Chinese, Japanese and Korean. See [A reply that is a refusal](guardrails.md#a-reply-that-is-a-refusal).

**Is the panel in other languages?**

No. The panel and these pages are in English, and Lumiverse does not translate extensions. The extension works with replies in other languages, but you may need a translator to read its settings.

## When it leaves a reply as it was

**Why did my reply not change?**

The rewrite failed a check, so it was thrown away and your reply was kept. The Log tab says which check. The common ones are:

- the model declined, sent nothing, or sent the same text back
- the model wrote about the edit, such as "Here is the rewritten message", instead of making it
- the rewrite was much longer or shorter than the reply
- the rewrite lost your formatting, such as tags or code

See [What it refuses to save](guardrails.md).

**Why does it say the rewrite was too long or too short?**

A rewrite may grow the reply by 60% at most, and shrink it by 40% at most. Those are the two limits it starts with. Set either one to 0 on the Guardrails tab to allow any length. See [The rewrite is the wrong size](guardrails.md#the-rewrite-is-the-wrong-size).

**Why does it say the rewrite dropped pieces of formatting?**

**Hide markup from the model** is on to start. It swaps tags, code and links for stand-ins, and the rewrite has to bring every one back. A colored line of dialogue has two, one tag on each side, so 8 colored lines are 16 pieces. The model left them out, so your reply was kept. You can do one of these:

- To save the rewrite anyway, turn off **Hide markup from the model**. It is at the top of the Guardrails tab, under **Protecting what is not prose**, apart from the checks under **What it refuses to save**. A rewrite can then lose your colors and other formatting. A tracker in tags with a hyphen or a colon in their names is still hidden. At the start or the end of a reply it is put back for the model, so it cannot be lost there.
- To keep the formatting, leave it on. If you wrote your own prompt, add a block with `{{protect_notes}}` in it. That is the text that tells the model to keep the stand-ins.

See [Protecting what is not prose](prompt.md#protecting-what-is-not-prose).

**Why does it not refine the greeting?**

A person wrote the greeting, so it is not refined by default. Turn on **Refine the greeting** on the Guardrails tab to refine it with a button. The automatic pass never refines it. See [The greeting](guardrails.md#the-greeting).

**Why was a refusal not refined?**

**Leave a refusal as it is** is on to start. A rewrite of a refusal costs a call, and the best it can give back is another refusal. The refine button still works on it. See [A reply that is a refusal](guardrails.md#a-reply-that-is-a-refusal).

**Why will it not refine a reply a second time?**

**Refine something that has been refined before** is off to start. A reply whose text is still the refined text is not refined again. A reply you swiped, regenerated or edited has new words, so it is refined. See [Before it writes](guardrails.md#before-it-writes).

**Why was a refine stopped before it finished?**

**Give up waiting after**, on the Model tab, stops a refine that has not come back. It is 4 minutes to start. **Fit the wait to the model** gives a local model, or one that thinks more, longer. See [How long it waits](model.md#how-long-it-waits).

**Why is a refine slow?**

Most of the time is the model. To make it faster, turn **Let it think first** off, send less chat history on the Context tab, or pick a faster model in **Refine using**. See [When a refine is slow](recommended.md#when-a-refine-is-slow).

**Does it work with Auto Retry?**

Yes. Auto Retry goes first. A reply Auto Retry is about to retry is not refined, and the reply it gets back is refined as usual. See [A reply Auto Retry is going to retry](guardrails.md#a-reply-auto-retry-is-going-to-retry).

## Undoing a refine

**How do I undo a refine?**

Press **Put it back** under **Refines you can put back** above the tabs. It lists the last 5 refines in the chat. An update or a restart of Lumiverse clears the list, unless **Keep them through an update** is on, on the Guardrails tab. See [Putting one back](guardrails.md#putting-one-back).

**Can I undo only part of a refine?**

Yes. Open **Put back one change at a time**, the fold under the before and after. It shows when a refine made two changes or more. Press **Put this back** beside a change to undo only that one. Every other change stays. See [One change at a time](guardrails.md#one-change-at-a-time).

**Can I always keep the original?**

Yes. Turn on **Add the refine as a swipe instead of writing over the reply** on the Guardrails tab. The original then stays one swipe back, even after an update. See [Before it writes](guardrails.md#before-it-writes).

**Can I see a rewrite before it is saved?**

Yes. Turn on **Ask before saving a refine** on the Guardrails tab. Each rewrite then waits for **Accept it** or **Turn it down**. You can also change it first with **Edit it**. See [Before it writes](guardrails.md#before-it-writes).

## What a refine does not change

**Does Auto Refine censor or block anything I write about?**

No. The code has no list of blocked subjects, and it does not judge your story. **Refuse a rewrite that sanitized the reply** does the opposite: it throws away a rewrite that took out your strong words. The built-in prompts hold one paragraph about age in sex scenes, and the docs quote it in full. See [The one thing they do not edit](prompt.md#the-one-thing-they-do-not-edit).

**Will a refine change my tags, code or colors?**

No. **Hide markup from the model** is on to start. Each piece of markup is swapped for a stand-in, such as `[[AR1]]`, before the refine, and put back after. If a stand-in does not come back, the rewrite is thrown away. See [Protecting what is not prose](prompt.md#protecting-what-is-not-prose).

**My model's thinking was rewritten. Why?**

Thinking in a tag it does not know is rewritten like the rest of the reply. These tag names are already known: think, thinking, thought, thoughts, reasoning, reflection, scratchpad and analysis. Add your model's tag name under **Extra thinking tag names** on the Guardrails tab. See [The reply's own reasoning](prompt.md#the-replys-own-reasoning).

**How do I stop a tracker at the end of each reply from being rewritten?**

Presets, cards and extensions can have the model write a tracker into every reply. Most are kept out of the rewrite by themselves while **Hide markup from the model** is on. See [Protecting what is not prose](prompt.md#protecting-what-is-not-prose). If yours is still rewritten, add the name of the tag around the whole tracker, such as `story_state`, under **Extra thinking tag names** on the Guardrails tab. The whole block is then kept out of the rewrite, and the story above it is still refined. One name covers everything inside it, so the tags inside do not need adding. To find the name, open the message's edit box in Lumiverse and look at the first tag of the tracker, such as `<story_state>`. Type the name without the brackets. The preset's own prompt names the tag too. Common tracker lines that are not inside a tag, such as `Mood: Tense`, are already kept out of the rewrite while **Hide markup from the model** is on. For any other line, add a pattern under **Patterns of your own to hide**. See [The reply's own reasoning](prompt.md#the-replys-own-reasoning).

**Why was only the end of my reply refined?**

A tracker named under **Extra thinking tag names** was in the middle of the reply. Words in front of such a block are taken for the model's plan, so they are left alone, and only what comes after the block is refined. Nothing is lost. If your preset lets you choose, have it write the tracker at the end of the reply. See [The reply's own reasoning](prompt.md#the-replys-own-reasoning).

**Does turning off Hide markup let a refine fix a tracker in a tag with a hyphen, such as `<story-state>`?**

No. A block whose tag name has a hyphen or a colon is always kept out of the rewrite, and so is a block named under **Extra thinking tag names**. To let a refine correct one:

1. Leave **Hide markup from the model** on.
2. Under **Patterns to keep visible**, add a line that matches the whole block, such as `<story-state>[\s\S]*?</story-state>`. Use your tracker's tag name.

The words inside the tracker are then sent to the model. The tags around them stay hidden, so they come back as they were. Only do this for a tracker your preset or card writes. A block that another extension reads can be acted on twice once it changes.

See [Another extension's blocks](prompt.md#another-extensions-blocks).

**Do I need to type the brackets or the closing tag under Extra thinking tag names?**

No, but they do no harm. `<story_state>`, `</story_state>` and `story_state` all count as one name. So a list pasted from a preset, with each tag opened and closed, works as it is. Every name is kept, however many there are. See [The reply's own reasoning](prompt.md#the-replys-own-reasoning).

**Why does the rewrite keep changing my speech tags to "said"?**

The built-in prompts tell the model to keep the verb a speech tag came with, such as "admitted" or "corrected". With a prompt of your own, add that rule to one of its blocks in your own words. If a model still changes them, try a lower **Temperature** on the Model tab, or another model. Some models follow rules better than others. See [For replies](prompt.md#for-replies).

**Will a refine rename my characters?**

No. **Keep the reply's names** is on to start. If the model changes one name, the old name is put back. If it changes names in any other way, the rewrite is thrown away. See [A rewrite that changes a name](guardrails.md#a-rewrite-that-changes-a-name).

## Costs

**Does Auto Refine cost money to install or use?**

No. Auto Refine is free to install and use, and it never charges you. A call to a model can cost money. Each refine is one call to your own provider, which bills you for it like a chat reply. It can also be free: some online providers have free models, and a model on your own computer costs nothing per call. See [What costs money](costs.md#in-short).

**How much does one refine cost?**

With the settings it starts with, a refine often sends between 6,000 and 12,000 tokens, and gets back about the length of the reply. A token is a small piece of text, often part of a word. See [How big one refine is](costs.md#how-big-one-refine-is).

**How do I see the cost in money?**

Type your provider's prices in **Input price, per million tokens** and **Output price, per million tokens** on the Model tab. Both start at 0, which hides all costs. See [What a refine costs](prompt.md#what-a-refine-costs).

**Why does the cost it shows not match my bill?**

It is an estimate. It counts the tokens of the prompt Auto Refine builds and of the answer, and prices every token at the full rate. A provider discount, such as for cached tokens, makes the real cost lower. Anything your provider adds around the prompt makes it higher. Your provider may also count tokens differently. See [What a refine costs](prompt.md#what-a-refine-costs).

**How do I spend less?**

The biggest saving is a smaller, cheaper model in **Refine using**. Turning on **Answer with edits** and sending less chat history also help. See [Spending less](costs.md#spending-less).

**What is free?**

The checks on a rewrite, word swaps, Fresh names set to **Free**, **Put it back** and the Log. None of them call a model. See [What is free](costs.md#what-is-free).

## Two models

**What is a Decision connection, and how do I add one?**

It is a connection in Lumiverse to a small model that answers with scores or a choice, and writes no text. Add one in Lumiverse's **Connections** panel under **Decision models**. Then pick it in Auto Refine under **Which Decision connection**, or set it as your default. Lumiverse keeps its key, and Auto Refine never sees it. See [Setting it up](two-models.md#setting-it-up).

**Two models did not refine a reply that needed it. Why?**

The second model is small, and it can be wrong. Refine that reply with a button, such as **Refine the latest reply**. A refine you start yourself goes straight to the refine model. If it misses too much, lower **Refine when a check reaches**. See [It can be wrong](two-models.md#it-can-be-wrong).

**What happens when the second model cannot answer?**

The reply is refined, the same as with one model. The Log says why it could not answer. See [When it cannot answer](two-models.md#when-it-cannot-answer).

## Word swaps and Cut filler

**Why are word swaps and Cut filler not made on a new reply?**

They run on each new reply only while **Swaps, filler and names on every new reply automatically** is on. It is above the tabs, and off by default. Off, they run when you refine a reply, on the rewrite, or when you press **Swaps, filler and names on the latest reply**. Both names list only the ones that are on. See [Above the tabs](settings.md#above-the-tabs).

**Why did a refine make my word swaps when the box for new replies is off?**

That box is only for new replies. A refine has a box of its own, **Swaps, filler and names with each refine**, above the tabs. It is on by default. Turn it off to refine without them. See [Above the tabs](settings.md#above-the-tabs).

**Why does a swap leave a line of dialogue alone?**

- **Leave dialogue alone** is on for that swap.
- Or **What to take out** is **The whole sentence**, which never takes a sentence with dialogue in it. To cut part of a spoken line, pick **From the words to the end** and turn **Leave dialogue alone** off.

See [Taking out a sentence or its end](swaps.md#taking-out-a-sentence-or-its-end).

**Can I run only word swaps, or only Cut filler, on a reply?**

Yes. On the Guardrails tab, each one has its own button right under its switch, such as **Word swaps on the latest reply**. It runs that one and leaves the others out, even while they are on. See [By hand](swaps.md#by-hand).

**Do word swaps cost anything?**

No. A swap is made on your server with no model call. See [Word swaps](swaps.md#in-short).

**Why did my swap miss another form of the same word?**

A swap only finds the whole words you typed under **Find**. It does not find other forms of a word, and it does not change endings. For example, a swap for "jolt" does not change "jolted" or "jolting".

To catch the other forms, add them yourself:

- **All the forms in one swap.** Put each form on its own line under **Find**. Every line gets the same **Put instead**. This works when every form should become the same thing, such as when **Put instead** is empty and the words are taken out.
- **A separate swap for each form.** Press **Add a swap** once for each form. Use this when each form needs its own ending. For example, one swap finds "jolt" and puts "shiver". A second swap finds "jolted" and puts "shivered". If both were in one swap, "jolted" would become "shiver".

See [How a swap is matched](swaps.md#how-a-swap-is-matched).

**Does a swap match capital letters?**

Not unless you ask it to. A swap for "jolt" also finds "Jolt" and "JOLT", and what it puts in takes the same capitals: "JOLT" becomes "SHIVER". Tick **Match capitals** on a swap when it should only find the capitals you typed, such as a name that is also a common word. See [Matching capitals](swaps.md#matching-capitals).

**Why did a swap leave a word in the reply?**

There are two common reasons:

- You wrote that word in your last message. **Leave words from your last message**, on by default, keeps it in the reply to it.
- The swap has **Only once it is a habit** on, and none of the last 5 replies had the words. The first use stays.

See [Words from your last message](swaps.md#words-from-your-last-message) and [Only once it is a habit](swaps.md#only-once-it-is-a-habit).

**How do I keep a swap out of dialogue?**

Tick **Leave dialogue alone** on that swap. It then skips words inside quotation marks. See [Leaving dialogue alone](swaps.md#leaving-dialogue-alone).

**Cut filler took out a sentence I wanted. What can I do?**

Press **Put it back**. To cut less, raise **Cut when it is at least this sure (%)**. To see the cuts first, turn on **Ask before cutting**. See [It can be wrong](filler.md#it-can-be-wrong).

**Cut filler does nothing. Why?**

On a new reply, it runs only while **Swaps, filler and names on every new reply automatically** is on. It also needs a Decision connection and the **Decision models** permission. When it cannot ask, the reply is left as it was, and the Log and the card say why. See [When it cannot ask](filler.md#when-it-cannot-ask).

## Fresh names

**Will it rename my main character?**

No. A name already in the story is never changed. That covers earlier messages, the cards, your persona and the lorebooks. See [When a name is left alone](names.md#when-a-name-is-left-alone).

**Does it cost anything?**

With **Free**, no. With **Hybrid**, the default, your Decision model is asked only about a name Auto Refine cannot work out alone. See [Free, Hybrid and Always ask](names.md#free-hybrid-and-always-ask).

**Why was a stock name not changed?**

The common reasons are:

- the name is already somewhere in the story
- it is written with no capital letter
- a card or a lorebook could not be read, so no name is changed
- with **Free**, Auto Refine was not sure what kind of name it is

The Log says which. See [When a name is left alone](names.md#when-a-name-is-left-alone).

**I asked the model to make up a character. Why was the name not changed?**

The name was in your own message, so it was already part of the story. A name in an earlier message, from you or the model, is never changed. To test Fresh names, let the model make up a name on its own, such as when it adds a guard or an innkeeper to the scene. See [When a name is left alone](names.md#when-a-name-is-left-alone).

**Does it change a family name, or a name in capitals?**

Yes. Family names on the **Stock names** list, such as Voss or Vance, are changed like first names. A name in capitals gets its new name in capitals. Names in code, tables and tracker lines are changed too, so a letter or a badge in the reply matches the story. See [Limits](names.md#limits).

**Can I see the new names before they go in?**

Yes. Turn on **Ask before giving new names** under **Give new characters fresh names**. The new names then wait for your yes. See [The settings](names.md#the-settings).

**Can a refine bring in a stock name?**

A refine's rewrite goes through Fresh names too, so a stock name it brings in is changed. The same stock name gets the same new name for the rest of the chat. See [When it runs](names.md#when-it-runs).

**Does it change names in my own messages?**

No. A name you write is yours. See [When it runs](names.md#when-it-runs).

## Privacy and problems

**I deleted everything by accident. Can you get it back?**

No. Your data is kept by the Lumiverse you use, and none of it reaches me, so I have no copy to send you. If you exported a file before, import it on the **Setup** tab. Exporting one now and then is the only backup this extension makes. That is why deleting everything asks twice. See [Starting again](prompt.md#starting-again).

**Something is missing and I did not delete it.** That is a bug, so please tell me. Say what is gone, what you pressed last and which version you have. See [Help and feedback](../README.md#help-and-feedback).

**What does it send, and where?**

With one model, only the refine call. It goes through Lumiverse to the provider on your connection. The extension has no networking of its own. See [What leaves your machine](privacy.md#what-leaves-your-machine).

**How do I report a problem?**

On the Log tab, use **Debug info**. **Build preview** puts the report in a box, where you can read it and take out anything private. **Copy** copies what is in the box. Then post it where [Help and feedback](../README.md#help-and-feedback) says. See [The Log tab](log.md).

## Words these pages use

- **Refine**: one rewrite of a reply by a model, saved over the reply.
- **Connection**: a model you set up in Lumiverse, with its provider and key.
- **Decision connection**: a connection to a small model that answers with scores or a choice, and writes no text.
- **Token**: a small piece of text, often part of a word. Models read and write in tokens, and providers charge by them.
- **Macro**: a word in double braces, such as `{{message}}`, that is replaced with real text when the refine runs.
- **Block**: one part of the prompt, with a name, a role and its text.
- **Preset**: a prompt saved under a name.
- **Sampler**: a setting that changes how the model picks words, such as **Temperature**.
- **Swipe**: one of several versions of the same reply. You move between them with the arrows on the reply.
- **Lorebook**: entries about the story's world. The entries that are active in a chat can be sent to the model.
- **The automatic pass**: the refine that runs on each new reply while **Refine every new reply automatically** is on.

---

[Back to the README](../README.md)
