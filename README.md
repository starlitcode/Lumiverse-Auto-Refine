<p align="center">
  <img src="docs/refine-banner.png" width="100%" alt="Auto Refine: in a greenhouse full of plants and bookshelves, a woman writes at a desk with a fountain pen. Scribbled pages and crumpled paper lie on one side of her, a neat stack of clean pages on the other, and more pages float up into the air.">
</p>

# Auto Refine

A Lumiverse extension. It sends a finished reply to a model with the rules you wrote, and saves the rewrite over the original.

**Have a question?** Read [Questions people ask](docs/questions.md) first. Most questions are answered there.

- **It is free.** Installing and using it costs nothing, and it never charges you. A refine is a call to your own model, which your provider bills as usual. A free model, online or on your own computer, costs nothing. See [What costs money](docs/costs.md).
- **It does not change the greeting.** A person wrote that message. Turn on **Refine the greeting**, off by default, to refine it.
- **Nothing is written that you cannot undo.** **Put it back** restores the wording a refine replaced.

## What it does

- **Refines replies.** Press a button to refine the latest reply, or go through every reply in a chat. Automatic refining of each new reply is off until you turn it on.
- **Refines part of a reply.** Select some text and refine only that, or take it out.
- **Refines messages you have already sent.** Refine your latest message, all of your messages in a chat, or one message from its own button. This is never done automatically. Your messages get their own prompt, which fixes mistakes and keeps your style.
- **Refines what you are still typing.** An optional button rewrites the draft in the input box before you send it.
- **Shows what changed.** After a refine, the tab shows the before and after, either mixed in one text or side by side.

[Every way to refine](docs/settings.md#every-way-to-refine) lists each button, where it is, and what it needs.

It is a tab in the sidebar drawer, so you can keep it open while you write.

## Install

Auto Refine needs the `staging` version of Lumiverse. Lumiverse comes in two versions: `staging` gets fixes and new features first, and `main` gets them later. I build and test Auto Refine on `staging`. You can still use it on `main`, at your own risk: expect some parts not to work and some settings to be missing. I cannot help with a problem that comes from something `main` does not have yet.

1. In Lumiverse, open **Extensions**.
2. Install from this address:

   ```
   https://github.com/starlitcode/Lumiverse-Auto-Refine
   ```

3. Open the sidebar drawer and pick the **Auto Refine** tab.

A prompt comes with it, so switching it on is all the setup you need. Everything else is optional. For the settings that work well for most people, see [What to use](docs/recommended.md).

## You are in control

- **The switch at the top** stops everything. No refine runs and no model is called.
- **Turn off here**, on the Setup tab, turns it off in this chat only.
- **What to refine**, on the Setup tab, picks replies, your own messages, or both. The buttons for the other side are hidden.
- **Ask before saving a refine** shows you each rewrite before it is written.
- **Put it back** undoes a refine.

## What it checks before saving

A rewrite is dropped, and your reply is left as it was, when:

- the model talks about the edit instead of making it, like "Here is the rewritten message"
- the model declines, sends nothing, or changes nothing
- the rewrite is much longer or shorter than the reply (you set both limits)
- the rewrite lost your formatting, such as tags, code or image links

Also:

- The model's own thinking is never sent, so a rewrite cannot change it.
- The original is kept so you can put it back, even after a reload. An update or a restart of Lumiverse clears it, unless you keep it through one on the Guardrails tab.
- The Log tab says which check stopped a rewrite, and why.

More in [What it refuses to save](docs/guardrails.md).

## The tabs

| Tab | What is on it |
| --- | --- |
| **Prompt** | The request, block by block, the macros, and your presets |
| **Context** | How much of the chat and lorebook goes in, and a preview of what is sent |
| **Model** | Which connection refines, thinking, the timeout, samplers, and two models |
| **Guardrails** | What it protects, what it refuses to save, and what it does before it writes |
| **Log** | What is happening now, what it did, what the last refine cost, and a bug report button |
| **Setup** | This chat, alerts, the optional buttons, import and export, and resetting |

The switch, the refine buttons and the refines you can put back sit above the tabs.

## What it costs

A refine is a second model call on every reply it refines. Providers charge by the token, a small piece of text, often part of a word. To spend less:

- **Refine using** (Model tab): point it at a cheaper model than the one you chat with.
- **Let it think first** (Model tab): off by default. Rewriting does not need a reasoning model.
- **How much it is told** (Context tab): less chat history means a cheaper call.
- **Answer with edits** (Guardrails tab): off by default. The model sends only its changes instead of the whole reply, so it writes less when it changes little.
- **Two models** (Model tab): a small second model, through one of your Decision connections, checks each reply first, so only the ones that need it are refined. It can be wrong, so a reply that needs a refine is sometimes not refined. See [It can be wrong](docs/two-models.md#it-can-be-wrong).

**Several rewrites at once** (Guardrails tab) costs more, because each rewrite it writes is a whole call. It is off by default.

Put your provider's prices on the Model tab to see costs in money instead of tokens. On a free tier or a local model, **Times to ask again when the provider is busy** (Guardrails tab) waits and tries again when the provider is busy.

## Your prompt

The whole request is a list of blocks you can edit, reorder, switch off or add to. Macros are words in double braces, like `{{message}}`, `{{history}}` and `{{description}}`. When the refine runs, each is replaced with the real text: the reply, the chat before it, the character card.

Four prompts come with it:

- **A judge** for replies. It improves how a reply reads and keeps what happens the same.
- **A line judge** for your own messages. It fixes mistakes and keeps your style.
- Each has a smaller version **that thinks** for a model that reasons.

All four change only a line that clearly breaks a rule. The rest is left as it is.

- The two that think score each area first, and write the scores down.
- The two plain ones state the same limit as a plain rule. They do not ask the model to check its work, because a model that does not think writes its answer straight through with no step to check it.

All four work with one character or several, and in group chats. See [The scorecard](docs/prompt.md#the-scorecard).

**Show me the request**, on the Context tab, shows the request a refine of that reply would send. It calls no model and costs nothing. Two things are only named, not shown, because only a real refine has them: what the checks found, and the passes after the first.

## Documentation

**Start here**

- [Questions people ask](docs/questions.md): short answers to the questions asked most, with a link to the detail
- [What to use](docs/recommended.md): the prompt, model, thinking and sampler settings to start with
- [Settings](docs/settings.md): how settings are saved, the buttons above the tabs, and every way to refine
- [What costs money](docs/costs.md): what is free, what calls a model, and how to spend less
- A page for each tab: [Prompt](docs/prompt.md#the-prompt-tab), [Context](docs/context.md), [Model](docs/model.md), [Guardrails](docs/guardrails.md#the-guardrails-tab), [Log](docs/log.md) and [Setup](docs/setup.md)
- [Ways to reach it](docs/setup.md#ways-to-reach-it): the floating button, the chat buttons, and refining a selection

**Going further**

- [How the prompt is built](docs/prompt.md): blocks, macros, roles, the built-in prompts, and the preview
- [Making your own prompt](docs/rules.md): a step-by-step guide to a prompt that fits your story and your model
- [Presets](docs/prompt.md#presets) and [Import and export](docs/prompt.md#import-and-export)
- [What it refuses to save](docs/guardrails.md): the checks on what comes back
- [Word swaps](docs/swaps.md): words, phrases and sentences replaced or taken out in each reply with no model call
- [Cut filler](docs/filler.md): sentences your Decision model is sure are filler, taken out of each reply
- [Fresh names](docs/names.md): the stock names a model gives new characters, changed to real names that fit
- [Two models](docs/two-models.md): a second model picks which replies to refine

**About it**

- [Privacy](docs/privacy.md): what it can reach, what it sends, and what it keeps
- [Security policy](SECURITY.md): how to report a security problem
- [Changelog](CHANGELOG.md): what changed in every version

## How it works

- The refining runs on your Lumiverse server, in the part of the extension called the backend. Only that part can edit a saved message.
- Every refine goes through Lumiverse to the provider you set up. With two models, Cut filler or Fresh names on, the call to the Decision model goes through Lumiverse to your Decision connection.
- The extension has no networking of its own. Search the two source files for `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or `EventSource` and you will find nothing.
- **Nothing is ever added to your chat.** It only edits messages that already exist.
- **Refine what I am typing** reads and writes the input box on the page, because Lumiverse gives extensions no other way to reach it. If an update moves the box, **Where the input box is** on the Setup tab points it at the new one.
- The files Lumiverse loads are `dist/frontend.js` and `dist/backend.js`. They are plain, readable JavaScript. Nothing is squashed into code that is hard to read.

It asks for eight permissions:

| Permission | What it is for |
| --- | --- |
| `generation` | running the refine |
| `chat_mutation` | saving the rewrite |
| `chats` | knowing which chat you are in, and what Lumiverse remembers of it |
| `interceptor` | seeing which connection you chat with |
| `characters` | reading the character card |
| `world_books` | reading the lore the chat has active |
| `ui_panels` | the floating button |
| `decisions` | asking the Decision model, when two models, Cut filler or Fresh names are on |

[Privacy](docs/privacy.md) says what still works without each one.

## Help and feedback

Before you ask, read [Questions people ask](docs/questions.md). If it does not answer you, questions, bug reports and ideas are welcome in my [Auto Refine post](https://discord.com/channels/1484149939167821915/1545884657743171594) on the Lumiverse Discord server, or as a [GitHub issue](https://github.com/starlitcode/Lumiverse-Auto-Refine/issues). [Contributing](CONTRIBUTING.md) says what to put in a bug report.

## Made for adults

Auto Refine is for adults, 18 and older. It is not for sexual content involving minors, and I do not support anyone using it for that. I do not help anyone who tells me they are under 18 with anything. [The one thing they do not edit](docs/prompt.md#the-one-thing-they-do-not-edit) says exactly how the built-in prompts handle it.

## Credits

- **starlitcode**: built and maintains the extension
- **[Claude](https://claude.ai)** (Anthropic): wrote the code, directed and tested by starlitcode
- **[Hone](https://github.com/AMousePad/Hone)**: the extension that showed refinement was worth having. Auto Refine is written from scratch and shares no code with it
- **[Mousepad](https://github.com/AMousePad)**: their Lumiverse update guard showed how to tell people on Lumiverse's main version how to switch to staging, in one window that several extensions share. The staging notice here is written from scratch and shares no code with it
- Everyone who has reported a bug or suggested something that turned into a fix

Licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE).
