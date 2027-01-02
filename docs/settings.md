# Settings

Auto Refine is a tab in Lumiverse's sidebar drawer. Open it from the drawer, or find it with `Ctrl+K`. It has no settings window. Its settings are only in the drawer tab.

It is a tab so you can keep it open while you write, and see what the last refine changed.

## A page for each tab

Each tab in the panel has its own page:

- [Prompt](prompt.md#the-prompt-tab): your prompt, its blocks, the macros and the presets
- [Context](context.md): how much of the chat is sent, and the request a refine would send
- [Model](model.md): which model refines, its thinking, how long it waits, its prices, and one model or two
- [Guardrails](guardrails.md#the-guardrails-tab): what is hidden from the model, how the answer is read, the checks, word swaps and Cut filler
- [Log](log.md): what it is doing, what it has done, and reporting a problem
- [Setup](setup.md): what to refine, this chat, how you are told, the ways to reach it, and your whole setup

The rest of this page covers what is not on one tab: how settings are saved, the controls above the tabs, what happens to a new reply, and every way to refine.

## How settings are saved

- **There is no Save button.** Everything saves as you change it.
- **Only deleting a preset and starting again throw anything away**, and both ask first.
- **Your settings follow your account.** They are saved to Lumiverse under your account, so a different browser or device finds the same setup. This browser also keeps a copy, so the panel opens instantly and keeps working if your account cannot be reached.
- **Your account's copy is used.** When the panel opens, it uses this browser's copy until your account's copy arrives, then switches to the account's. Only a change you make is saved to your account. Opening Lumiverse on another device never saves that device's copy over yours. If the panel opens before the extension's server side has started, it asks your account again once that side is ready.
- **A browser tab left open loads your settings again.** Come back to a browser tab after more than 30 seconds away and it loads your settings and presets from your account again. So an old tab on your phone does not bring back an older prompt.
- **A save that does not arrive is sent again.** Your account answers each save. Lumiverse can lose a save without showing an error, such as while your phone has lost its connection or during an update. A save with no answer is sent again. After a minute, a warning says it is saved in this browser only.
- **A change that never arrived is sent up at the next load.** When your account still holds the copy this browser last saw there, nobody has saved since, so the change made here goes up. When another device has saved since, the account's copy is used.
- **A change on one device shows up on the others at once**, in every tab that is awake. A tab that was asleep reads your account again when you come back to it. The tab and folds open on each screen stay as they are.
- **If a save to your account fails, the panel says so.** It says so once for each kind of save, such as presets. The change stays in this browser, and is sent up at the next load unless another device saved since.
- **On a server with several accounts**, each account's settings and presets are stored separately. No account can read another's.

**One install for several accounts.** An admin can install Auto Refine once for everyone on a server. Each account's refines still use that account's own settings:

- A refine you start uses your settings.
- The automatic pass uses the settings of the account the chat belongs to. If Lumiverse cannot say whose chat it is, the account whose panel last sent its settings is used, and Lumiverse's server log says so.
- Refines take turns between accounts. If another account's refine is running, yours waits for it to finish, and the panel says "Waiting for another account's refine to finish".
- Your own refines never wait for each other.

## The row of tabs

When you scroll down a tab, the row of tabs stays at the top of the drawer. You can switch tabs without scrolling back up. While it is at the top, the row has a solid background, so the settings under it do not show through. Scroll back to the top and the row is in its own place again. While you search, the row is hidden, because the results come from every tab.

## Finding a setting

The search box above the tabs searches every tab, not only the one you are on.

- Results are grouped by tab.
- It also searches inside folded sections and inside each setting's description.

## Above the tabs

These stay in place whichever tab is open:

- **The switch** turns everything on or off. Off, nothing is refined and no model is called.

The buttons are in two groups. **What to refine**, on the Setup tab, can hide one of them.

**Replies:**

- **Refine the latest reply** refines one reply now. While it runs, the buttons change to **Stop this refine**.
- **Refine every reply here** goes through the chat you are in, oldest first, one model call each. It asks before it starts. It saves each rewrite without asking, even with **Ask before saving a refine** or another **Ask before** switch on. Only the last five rewrites in a chat can be put back, unless **Add the refine as a swipe instead of writing over the reply** is on, which keeps the originals.
- **Refine the part I selected** shows while part of a reply is selected.
- **Swaps, filler and names on the latest reply** shows while [Word swaps](swaps.md), [Cut filler](filler.md) or [Fresh names](names.md) is on. It makes them on the latest reply with no refine. Its name lists only the ones that are on, so with only Word swaps on it is **Word swaps on the latest reply**. See [By hand](swaps.md#by-hand).
- **Refine every new reply automatically** is the automatic pass. It is off by default.
- **Swaps, filler and names on every new reply automatically** shows while Word swaps, Cut filler or Fresh names is on. It is off by default. On, they run on each new reply, with or without a refine. Off, they run only with a refine, on its rewrite, or from **Swaps, filler and names on the latest reply**. Its name lists only the ones that are on too.
  - It does not refine an impersonation. An impersonation is text Lumiverse writes for your character, as a draft in your input box or as a message of yours. It is not a reply.

**Your messages:**

- **Refine my latest message** refines the last message you sent in this chat with the prompt for your messages.
- **Refine all my messages here** goes through every message you sent in this chat, oldest first, one model call each. It asks before it starts. Replies are not changed.
- **Refine what I am typing** shows when **Refining the draft in your input box** is switched on.
- **Swaps and filler on my latest message** shows while Word swaps or Cut filler is on. It makes them on the last message you sent with no refine. Its name lists only the ones that are on. Fresh names never changes your own message.

Below them:

- **An instruction for this refine** is a fold with a box. What you type there goes with the next refine you start with a button, then the box empties. The same box opens from **Refine with an instruction**, in the Extras menu and the floating button's menu. See [An instruction for one refine](prompt.md#an-instruction-for-one-refine).
- **Swaps, filler and names with each refine** shows while Word swaps, Cut filler or Fresh names is on. It is on by default. On, every refine you start or that runs by itself gets them on its rewrite. Off, a refine saves its rewrite without them. An automatic refine of a new reply still gets them while **Swaps, filler and names on every new reply automatically** is on. Its name lists only the ones that are on. With **Refine every new reply automatically** on too, the two boxes work out like this:

  | On every new reply automatically | With each refine | A new reply | A refine you press |
  | --- | --- | --- | --- |
  | On | On | Gets them | Gets them |
  | On | Off | Gets them | Only rewrites |
  | Off | On | Gets them | Gets them |
  | Off | Off | Only rewrites | Only rewrites |

  A new reply never gets them twice.
- **Refines you can put back** lists the last 5 refines in this chat, each with **Put it back** and **Dismiss**. The tab shows a badge with the count.
  - **Put back one change at a time** is a fold under the before and after of a refine with two changes or more. See [One change at a time](guardrails.md#one-change-at-a-time).
  - Each refine also has **Expand**. It opens the before, the after and what changed in a large window. Press **Close**, press Escape, or tap outside it to close it.
  - Every before and after shows the words as they read in the chat. Markup tags, such as a color tag, are left out of it. **Read it in full** shows the text exactly as written.
  - The thinking at the start of a reply is left out of every before and after, and out of the short preview of an older refine, since it was not sent to the model and did not change. A line above the marked text says so. **Read it in full** shows it.
  - Tracker lines that read the same before and after are left out of every before and after too. With **Hide markup from the model** on, as it is by default, they are not sent to the model, so a refine does not change them. A line above the marked text says so. A tracker line that did change still shows, marked. The lines that count as a tracker are listed in [Protecting what is not prose](prompt.md#protecting-what-is-not-prose).
  - The list comes back after a reload, or when you leave the app and come back. Your server holds it in memory.
  - An update or a restart of Lumiverse clears it, unless **Keep them through an update** is on, on the Guardrails tab.
  - The refined replies stay in your chat either way.
  - To always keep a way back to the original, turn on **Add the refine as a swipe instead of writing over the reply** on the Guardrails tab.
  - The newest is open.
  - The others are in one fold, **Older refines**. Each is named by its time and its first words.
  - When a sixth refine comes in, the oldest one is taken off the list.
  - **Dismiss them all** clears the list. It does not change any reply.

The greeting is not refined unless **Refine the greeting** is on. Your own messages are never refined automatically, only when you press a button for them. See [Every way to refine](#every-way-to-refine).

## What happens to a new reply

### In short

- Auto Retry goes first. A reply it is about to retry is not refined.
- With the automatic refine on, the reply is rewritten first with the prompt from the preset that is loaded.
- Then **Cut filler** reads the rewrite, and then **Word swaps** run on it, unless both boxes for them above the tabs are off.
- With no refine, **Cut filler** and **Word swaps** run on the reply as it came in only while **Swaps, filler and names on every new reply automatically** is on.
- Everything is saved in one write, so one **Put it back** undoes all of it.
- A preset only sets the prompt. It never turns **Cut filler** or **Word swaps** on or off, and never changes their settings.

### The steps

1. **Auto Retry.** If Auto Retry is going to retry the reply, Auto Refine does not refine it, since a new reply is coming. If Auto Retry is still checking the reply, Auto Refine waits for its answer.
2. **Two models.** With **How many models** set to two, the Decision model reads the reply and says whether it needs a refine. See [Two models](two-models.md).
3. **The refine.** With **Refine every new reply automatically** on, and a refine needed, the refine model rewrites the reply. It uses the prompt on the Prompt tab, which is the preset you loaded last.
4. **The checks.** [What it refuses to save](guardrails.md) looks at the rewrite. A rewrite that fails a check is dropped, and the reply is kept as it came in.
5. **Cut filler.** With **Cut filler from each reply** on, the Decision model reads the rewrite, or the reply if there is no rewrite, and the sentences it is sure are filler are taken out. See [Cut filler](filler.md).
6. **Fresh names and word swaps.** With **Give new characters fresh names** on, new stock names get real names that fit. With Hybrid, the default, the Decision model is asked only about names Auto Refine cannot work out. With **Swap words in each reply** on, your swaps run too. Both are made on what is left at the same time. See [Fresh names](names.md) and [Word swaps](swaps.md).
7. **Asking first.** With **Ask before saving a refine**, **Ask before cutting**, **Ask before swapping** or **Ask before giving new names** on, the result waits for your yes. A rewrite with cuts or swaps in it asks once for all of it.
8. **The write.** The result is saved over the reply in one write. In the chat, the new text fades in over the old text, unless **Reduce motion** is on. **Put it back** brings back the reply as it came in.

### An example

Theo has the automatic refine on, **Cut filler** on, and one word swap: **jaw tight**, with **What to take out** set to **The end of the sentence**. A reply comes in:

> Mara opened the gate and the hinges groaned. Her breath caught. She stepped into the yard, jaw tight.

1. The refine model rewrites it:
   > Mara pushed the gate open, and the hinges groaned. Her breath caught. She crossed into the yard, jaw tight.
2. The rewrite passes every check.
3. Cut filler sends the rewrite to the Decision model. It is 95% sure "Her breath caught." is filler, so that sentence is cut. It is not sure enough about the end of any sentence, so no end is cut.
4. The word swap takes out ", jaw tight".
5. It is saved in one write:
   > Mara pushed the gate open, and the hinges groaned. She crossed into the yard.
6. The Log lists the refine, the cut and the swap. **Put it back** brings back the reply as it first came in.

### Which costs what

See [What costs money](costs.md) for what is free and what calls a model.

## Every way to refine

Each row is one thing you can refine, and every place its button is.

| What it refines | Where to press | Needs a setting |
| --- | --- | --- |
| **The latest reply** | Above the tabs. A tap on the floating button. The button in the chat's row of controls. The Extras menu. | Only for the floating button, the chat-row button and Extras. See the notes below. |
| **Every reply in this chat** | Above the tabs. The floating button's menu. | No |
| **Your latest message**, the last one you sent | Above the tabs. The floating button's menu. The Extras menu. | No, apart from the Extras note below |
| **All your messages in this chat** | Above the tabs. The floating button's menu. | No |
| **One message**, a reply or one of yours | The refine button on that message. | **A button on every message**, on the Setup tab |
| **A reroll Auto Retry adds** with **Several tries at once** | Nothing to press. The automatic pass refines it like any new reply. | The automatic pass, and [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) 5.11.0 or later |
| **A reply Auto Retry adds** with **Several tries at once**, after a turn that saved no reply | Nothing to press. The automatic pass refines it like any new reply. | The automatic pass, and [Auto Retry](https://github.com/starlitcode/Lumiverse-Auto-Retry) 5.20.6 or later |
| **Part of a message**, a reply or one of yours | Select the text, then press **Refine the part I selected**: above the tabs, in the floating button's menu, in the Extras menu, or on the chat buttons. | No |
| **The latest reply, with a preset you pick** | The floating button's menu. The Extras menu. Any of the three buttons in the chat, with **Ask which preset to use** on. | See [Refining with a preset you pick](prompt.md#refining-with-a-preset-you-pick) |
| **What you are typing** before you send it | Above the tabs. The floating button's menu, or the Extras menu. | **Refining the draft in your input box** on the Setup tab |

**What to refine**, on the Setup tab, hides the rows for the side you do not refine.

What each kind uses:

- A reply is refined with the prompt on the Prompt tab, unless you pick a preset for that refine.
- Your own message is refined with the prompt under **For your messages** on the Prompt tab. It fixes mistakes and keeps your style.
- Refining a message you already sent changes the saved message. The reply the model already wrote stays as it is. Every later reply reads the fixed version.
- What you are typing is rewritten in the input box. Nothing is written to the chat until you send it.

Where the buttons come from:

- **The floating button** and **the button in the chat's row of controls** each have their own switch on the Setup tab.
- **The Extras menu** is the menu in the chat's input bar. Auto Refine only adds entries to it while **Refining the draft in your input box** is on. While the floating button is on screen, its menu holds these entries instead. With the floating button off, they come back to Extras, which is how you reach them on a phone.

---

[Back to the README](../README.md)
