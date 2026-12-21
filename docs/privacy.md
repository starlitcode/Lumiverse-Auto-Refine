# Privacy

## What leaves your machine

With one model, which is the default, only one thing: the model call that does the refining. It goes through Lumiverse to the provider you set up on the connection you picked.

With **If it refuses, try another connection** on, a refine that is refused, empty or cut off is sent again on the connection under **Which other connection**, with the same tries. It is the same request. See [Trying another connection](guardrails.md#trying-another-connection).

With two models there is a second call to the second model you picked. See [The second model](#the-second-model) below.

The refine call carries the blocks on the Prompt tab, and nothing else:

- the message being refined
- the rules you wrote
- the character card, if that block is on and the `characters` permission is granted
- the last few messages of the chat, if that block is on, cut to a size limit
- the lorebook entries this chat has active, if that block is on and the `world_books` permission is granted, cut to a size limit
- what Lumiverse remembers of the chat, if that block is on and the `chats` permission is granted
- any block you wrote yourself

The panel shows what is sent:

- A block that is switched off is not sent.
- **Messages of chat history to send** set to 0 sends no chat history.
- Switching off the **Cast Sheet** block sends no card.
- **Show me the request**, on the Context tab, builds the request a refine would send and shows it to you without sending it anywhere. What the checks found is not in it, since a preview does not ask the second model. The Log says when a refine sent it.

Two things are taken out of a message before it is sent:

- **The model's own thinking.** It is only sent when a block with `{{reply_thinking}}` is switched on, such as **Writers Plan**. Both are off by default.
- **Your markup.** Tags, code and image links are replaced with stand-ins, such as `[[AR1]]`, and put back afterward, so a rewrite cannot change them.

Your settings are never sent. Nothing from a chat you are not in is sent. The panel asks your own Lumiverse which branch it runs, main or staging, and whether it is Lumiverse Desktop, to know whether to show the notice for main. That question stays on your server. [Word swaps](swaps.md) send nothing: they are made on your server with no model call.

The extension has no networking of its own. It never contacts a server of mine. The one address it loads is a sound link you type yourself, which your browser loads to play the sound. You can check by searching the two source files for `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or `EventSource`. None of them appear. With two models, Cut filler or Fresh names on, the call to the Decision model goes through Lumiverse, with `spindle.decisions`, to the Decision connection in use.

## The second model

With **How many models** set to two, each finished reply is sent to the second model before it is refined. It goes through Lumiverse to the provider of the Decision connection in use: the one picked under **Which Decision connection**, or your default one. That provider is a separate service with its own terms. It receives:

- the reply, with its thinking taken out
- the checks you wrote under **What the second model checks**
- the list of phrases this chat has worn out, if **Also check for worn-out phrases** is on
- the reply before it, with its thinking taken out, if **Also compare with the reply before it** is on

Nothing else goes to the second model. Your card, your own messages, the rest of the chat, lore, memories and settings stay out of it.

A refine you start yourself is only sent to it when **Let it check refines you start yourself** is on. A selection and your own messages are never sent to it.

The key for the Decision connection is kept by Lumiverse with the connection. Auto Refine never sees it. The panel is only told whether one is saved.

Older versions kept a key for the second model in Lumiverse's secure store. This version deletes those keys the first time it loads your settings.

## Cut filler

With **Cut filler from each reply** on, each reply it runs on is sent to the Decision connection in use, the same one two models use. It goes through Lumiverse to that connection's provider. It receives:

- the reply, with its thinking taken out while **Keep the reply's own reasoning out of the refine** is on
- one question for each sentence, made from **What it asks about each sentence**, with the sentence in it
- with **Trim the end of a sentence** on, one question for the end of each sentence that has one, made from **What it asks about the end of a sentence**, with the end and the sentence in it

A sentence with dialogue in it is left out while **Leave dialogue alone** is on, and a sentence with code, links or tags in it is always left out. Nothing else is sent. See [Cut filler](filler.md#what-it-sends).

## Fresh names

With **Give new characters fresh names** on and **How it works out each name** set to Hybrid or Always ask, a reply with a new stock name to ask about is sent to the Decision connection in use, the same one two models and Cut filler use. It goes through Lumiverse to that connection's provider. It receives:

- the reply, with its thinking taken out while **Keep the reply's own reasoning out of the refine** is on
- up to two questions for each new name asked about, made from **What it asks about each name** and **What it asks about the naming tradition**, with the name in them
- the naming traditions ticked under **Naming traditions**

To see which names the story already uses, your server reads the rest of the chat, every card in it, your persona, what the chat keeps of its own, such as an author's note, and every entry of the chat's lorebooks. None of that is sent. A reply with no new stock name in it is not sent at all. With Free, nothing is sent, and with Hybrid, a reply whose new names Auto Refine is sure of is not sent. See [Fresh names](names.md#what-it-sends).

The names it picks from are part of Auto Refine. No outside site is asked.

## The eight permissions

| Permission | What it is for | Without it |
| --- | --- | --- |
| `generation` | Runs the refine. Reads your connection profiles, to count tokens for the model that answers, to find the thinking tags a connection uses, and for **Fit the wait to the model**, which reads each connection's address and thinking level. Nothing read there is sent anywhere. | Nothing is refined, and the panel says so. |
| `chat_mutation` | Saves the rewrite over the message. | Refines run, but nothing can be saved. |
| `chats` | Knows which chat you are in and which card it belongs to. On a server shared by several accounts, checks that a chat the panel names is on your account before it is read or refined. Reads what Lumiverse remembers of the chat for `{{memories}}`. It only reads memories, never changes them. With **Refine using** left on its default, reads which connection and model the chat is set to. | It uses the last chat it saw a reply in, sends no card, and leaves out memories. A refine goes to your default connection. A chat the panel names cannot be checked to be yours. |
| `interceptor` | Lets Auto Refine see which connection you chat with, so **The model I am chatting with** really uses it. It does not read, keep or change your prompt. | If you have not picked a model under **Refine using**, it uses the chat's own connection, or your default one if the chat has none. |
| `characters` | Reads the character card, so a rewrite keeps each character's voice. With Fresh names on, reads every card in the chat to leave their names alone. | The card block is left out. Refining carries on. Fresh names says it cannot read the card. |
| `world_books` | Reads the lorebook entries this chat has active, so a rewrite does not contradict them. With Fresh names on, reads every entry of the chat's lorebooks to leave the names in them alone. | The lore block is left out. Refining carries on. Fresh names says it cannot read the lorebooks. |
| `ui_panels` | The floating button, which is off by default. | Everything works except that button, and the panel says so. |
| `decisions` | Asks your Decision connection, with two models, Cut filler, or Fresh names set to Hybrid or Always ask. All three are off by default. | Two-model mode refines every reply, like one model, Cut filler cuts nothing, and Fresh names gives only the new names it works out alone, as with Free. Nothing else changes. |

The ones that read your chat, card and lore make a rewrite sound like your characters. Refusing them lowers quality, but the extension still works.

## The part that reads the page

**Refine what I am typing** reads and writes the chat input box directly, because Lumiverse gives extensions no other way to reach it. It is off by default.

- It only reads the box you are typing in.
- The text goes to the same place a refine goes: your provider on your connection.
- It is not sent anywhere else, and it is not saved to your chat.

**Pick it for me** reads the page only while you use it.

- It reads the attributes of the one box or button you hold, such as its `name`, to write a selector. It reads no text from the page.
- It asks Lumiverse to close the drawer, with `spindle.ui.closeDrawer`, and opens the Auto Refine tab again after. Neither needs a permission.

The Auto Refine tab itself needs no permission. Every extension can add a drawer tab.

## What it keeps

- **Your settings**, in your browser and in Lumiverse's storage for your account, so they follow you to other devices.
- **The chats you switched it off in**, in your browser and your account, so every browser and device you use has the same chats switched off. Only the chat ids are kept. Chat titles and text are not.
- **Your presets and model setups**, in your browser and your account, stored apart from your settings.
- **A mark of whose copy this browser holds**, in your browser. It is a short code worked out from your account, not your account id. When two accounts use one browser, it keeps one account's settings, presets and chats switched off from being used for the other.
- **A mark of the copy last seen on your account**, in your browser, and of a change that has not reached it yet. These are short codes worked out from your settings, not the settings. They let a change that never arrived be sent up at the next load.
- **The refines you dismissed, until the server side answers**, in your browser, as chat and message ids only. Each is gone once the dismiss is answered.
- **Your own sound**, if you chose one. An attached file is saved with your settings. A link you type is loaded by your browser from that address each time the sound plays.
- **The picks your word swaps and Fresh names made in each chat**, in your account, so a name swapped in a chat is the same on every device. Only the chat id, the word found and the word picked are kept, and for Fresh names the naming tradition picked. Up to 300 chats, and deleting a chat deletes its picks. See [Word swaps](swaps.md).
- **The text from before and after each refine**, so you can put a refine back. Your server keeps the last 30 for each account at most.
  - It is held in your server's memory, so a reload keeps it. An update or a restart of Lumiverse clears it.
  - With **Keep them through an update** on, it is also saved on your server, in Lumiverse's storage for your account. It is off by default. Turning it off empties the saved copy.
  - Only your account can read or put back your own refines.
  - Deleting a chat removes its refines from your server's memory and from the saved copy. So does deleting the message that was refined.
- **The last 10 results sent to your panel**, for up to an hour, in your server's memory. A phone can pause a tab in the background, and a result sent then can be lost. While a refine runs, and when you come back to the tab, the panel asks for any it missed.
  - A result can hold the text from before and after a refine.
  - Only your account can read your own results.
  - An update or a restart of Lumiverse clears them.

## What it never does

- It never refines the greeting, unless you turn on **Refine the greeting**.
- It never sends anything the block list does not show.
- It never keeps a copy of a reply after the refine finishes, apart from what **Put it back** needs.
- It never writes to any message except the one it refined, or the one it swapped words in.
- It never runs text as code. There is no `eval` and no `new Function`, so nothing in a reply, rule or model answer can run.

## Checking any of this yourself

Lumiverse loads two files, named in `spindle.json`: `dist/frontend.js` and `dist/backend.js`. They are readable code. They are not minified (squashed into code that is hard to read) or bundled (packed together with other code). What you read is what runs. If you are checking this extension, or pointing a scanner at it, those two files are all of it.

The rest of the repo is for working on the extension and never reaches your browser:

- `src/` is the TypeScript the two files are built from. A scanner that only reads JavaScript cannot read it. The `dist/` files are plain JavaScript.
- `test/` only runs when a developer runs `bun run check`.
- `setup.sh` prepares a developer's machine. Nothing runs it when you install.
- `docs/` is these pages.
- `.github/workflows/` runs the checks on pull requests.

The checks rebuild `dist/` on every push to `testing` or `stable`, and on every pull request, and fail if it differs from `src/`, so the files Lumiverse loads always match the source.

---

[Back to the README](../README.md)
