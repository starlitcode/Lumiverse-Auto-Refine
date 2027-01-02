# The Setup tab

The **Setup** tab chooses what Auto Refine works on, how you are told when a refine finishes, the ways to reach it, and how your whole setup is exported, imported or reset.

## What to refine

**What to refine** chooses which side of the chat Auto Refine works on.

- **Replies and your messages** is the default.
- **Replies only** hides everything for your own messages: their buttons, their menu entries, **Refine what I am typing**, the button on each of your messages, and the prompt under **For your messages**.
- **Your messages only** hides everything for replies: their buttons, their menu entries, the automatic switch, the button in the chat's row of controls, the button on each reply, and the prompt for replies. Nothing is refined automatically, since your own messages never are. A tap on the floating button refines your latest message.
- The page does not say whose a message is, so the panel asks the part of Auto Refine that runs on your server. Until it has the answer, a new message shows no button.
- A refine on the side that is off is refused, however it is asked for, such as with a selection. The Log says why.
- Nothing is deleted. Switch back and everything returns as it was.

## This chat

**This chat** switches Auto Refine off in the chat you are in. Other chats are not changed.

- The card's title names the character, such as **This chat, with Mira**.
- The same switch is in the floating button's menu, as **Turn off in this chat**, and in the Extras menu while the button is off, as **Turn Auto Refine off in this chat**. A notification says what changed.
- **Turn off here** switches it off. The button then reads **Turn on here**.
- While at least one chat is switched off, a line under the button counts them, with **Turn them all back on**. It opens and closes smoothly.

- It is saved to your account and in your browser, as a list of chat ids, so every browser and device you use has the same chats switched off.
- In a **temporary chat**, one with no character card, the switch works while the chat is open but is not saved, because the next temporary chat has a different id.

## When a refine finishes

**When a refine finishes** chooses how you are told.

- **Show the before and after on screen** puts a card on the page with the before, the after, and a button to put it back. It is on by default. The card also has **Put back one change at a time**, the same as the tab.
  - The card's title says what happened and to whose message, such as **Reply refined**, **Your message refined** or **Filler cut from a reply**.
  - Under the title, a label names each part that changed the text: **Prompt**, **Word swaps**, **Cut filler**, **Fresh names** or **Take it out**. A part that ran and changed nothing has no label.
  - When you run one part after another, such as Word swaps and then Fresh names, the card names both. **Put it back** takes back both.
  - The same title and labels show on the tab, in the list of refines you can put back.
  - Word swaps on their own bring no card, since they come with most replies. They are in the tab's list.
- **Read them side by side** or **Read them together** switches every before-and-after on screen between two columns and one text with the changes colored. The next card opens the way you left it. On a narrow screen, the columns stack.
- **Lumiverse notification when a refine finishes** is off by default.
  - It sends a short Lumiverse notification when a refine or Cut filler finishes, and one when a run through the whole chat ends.
  - Word swaps and Fresh names send one when you run them yourself, from their own buttons or the floating button's menu. On a new reply they run by themselves and send none, since they change most replies.
  - It says the same as the card's title, and names the other parts that ran, such as **Reply refined with word swaps and Cut filler.**
  - It does not change **Show the before and after on screen**. Turn on both to get the card and the notification, or turn off the card to get only the notification.
  - With both on, the card can cover the notification. That depends on **Toast position** in Lumiverse's own settings under **Notifications**.
  - Messages about a problem, such as a refine that could not run, show either way.
  - A notification that comes while you are away waits until you are back. See [When you are away](model.md#when-you-are-away).
- The sound is off by default. With no file or link of your own, it is a short built-in sound.
- A file you attach or a link you paste is saved with your settings, so it follows your account and stays after an update.

## Ways to reach it

**Ways to reach it** are four optional ways in, all off by default.

**A floating button** puts a round button over the chat. It needs the **UI panels** permission (`ui_panels`).

- A tap refines the latest reply. To pick a preset at each tap, turn on **Ask which preset to use**, below.
- Hold it, or right-click it, to open its menu: the tab, refining with an instruction or a preset, refining every reply, stopping a refine, putting one back, refining your draft, hiding the button, and the main switch.
- Holding fills a ring around the edge. The menu opens when the ring is full. Let go early and nothing happens.
- Its mark is an eye. It is shut when nothing is running. While a refine runs, it is open and its pupil moves from side to side. It blinks once when a refine finishes, and closes without a blink when you stop one.
- Drag it where you want it. It stays there in this browser.
- If your device is set to reduce motion, the eye stays still and there is no ring.

**A button in the chat's row of controls** adds a button to Lumiverse's own row of chat buttons. A tap refines the latest reply.

**A button on every message** adds a button to each message's row of buttons. A tap refines that message.

- It is the only way to refine an older message without selecting all of it.
- It works on your own messages too.
- On the greeting, it says the greeting is not refined, unless **Refine the greeting** is on.
- While a message is open for editing, its button is hidden, like Lumiverse's own.
- On a reply Lumiverse is still writing, it says the reply is still being written, and nothing is sent. Press it again once the reply is done.

**Ask which preset to use** is off by default. It shows while one of the three buttons above is on.

- On, a tap on any of the three buttons opens a list of your presets. Tap one, and the refine starts with it.
- The preset is used for that refine only. See [Refining with a preset you pick](prompt.md#refining-with-a-preset-you-pick).
- Tap anywhere outside the list to close it. Nothing is refined.
- While a refine runs, a tap still stops it.

**Hold to select text in messages** is off by default. It is for selecting text on a phone.

- Holding message text selects it. Lumiverse's own menu does not open over it. Holding anywhere else on a message still opens that menu.
- Message text can be selected even where another extension stops it from being selected.
- When you select part of a message, a small bar comes up by the selection, with **Refine it**, **Take it out** and **Copy**.
- The bar also comes up on a laptop. A right-click opens Lumiverse's own menu, as usual.
- While you drag the selection, the bar moves with it. Its buttons can be pressed once the selection stops.
- You can select forwards or backwards. While you drag, the bar sits by the end you are moving: below the last line when you drag forwards, above the first line when you drag backwards. On a phone, once you stop, it sits below the selection, clear of the phone's own copy menu.
- Only the reply's own text counts. A drag that runs a little past it into blank space is trimmed to the text. Selecting the character's name, or the line with the message's number and date, never brings up the bar.
- The bar follows the same rules as the buttons on a message. On the greeting, it only works with **Refine the greeting** on.

Both chat buttons copy the look of the Lumiverse button next to them, so your theme and your own CSS apply to them. While a refine runs, each turns into **Stop this refine**.

**Keep the eye still** stops every eye this extension draws from moving: on the drawer tab, the floating button, the chat buttons and the button on each message. It is off by default.

- At rest, the eye is shut.
- While a refine runs, the eye is open with no pupil moving and no blink.
- Pointing at a button does not open its eye.

**Pattern behind the panel** draws a faint pattern behind this tab: Diamonds, Stripes, Dots, Hearts or Stars. It is None by default.

- The pattern is drawn in your theme's color.
- With a pattern on, the cards and the tab strip have a color of their own over it. **How solid the boxes are (%)** sets how much of the pattern shows through them.
- With no pattern, the tab strip has the same see-through color as the cards.
- The tab strip stays at the top while you scroll. While it is held there, it has the drawer's own solid color under it, so the rows that pass under it do not show through.

**How solid the boxes are (%)** is shown only while a pattern is picked. It is 60 by default.

- Lower lets more of the pattern show through the cards and the tab strip.
- Higher makes them more solid. 100 is solid.
- Auto Retry has the same setting with the same default.

**Color of cut words** and **Color of added words** set the colors used in every before and after: on the card, in the panel and on the Log tab.

- By default, cut words use your theme's danger color and added words its success color.
- Tap the swatch beside each one to open the color editor under it. It works the same on a phone and a laptop:
  - a box for a color code, such as `#ff0040`, with or without the `#`, or the short form such as `#f04`
  - sliders for **Hue**, **Saturation** and **Lightness**. Each track shows the colors its slider can reach, and each knob shows the color in use.
  - a line showing the words in the color
- A color you set is used instead of the theme's. **Use the theme's color**, beside the code box in the editor, puts the theme's color back. It shows only while a color of your own is set.
- With a dark theme, Lumiverse makes custom danger and success colors lighter before any extension sees them. To use the exact color you picked in Lumiverse's theme editor, copy its code from there into the code box here.
- Cut words keep the line through them whatever the color, so they can be told apart without color.
- A color you pick is shown exactly as you picked it, everywhere, even where it is hard to read on your theme.
- With no color of your own, the theme's color is used. If that is too faint to read on your theme, it is made lighter or darker until it can be read.

**Reduce motion** stops everything in Auto Refine from moving or fading. It is off by default.

- On, the panel, the card, the descriptions, the floating button, every eye and the text of a message change at once with no fade or slide.
- With it off, the card, the full-size editor and a setting's description fade in and slide a little, and fade out when they close. Nothing grows.
- With it off, rows that show under a switch, folds, a block's text on the Prompt tab and the color editor open and close smoothly, and the settings below move with them. Pressing again while one moves sends it back the other way.
- With it off, when a refine, cut, word swap or put back is saved, the new text of the message fades in while the old text fades out over it. The message takes its new height at once. A message off screen, or one that holds a part drawn by another extension, changes at once.
- Lumiverse can take a moment to build the new text, such as while Lumiverse's display regex scripts (find-and-replace rules) run on it. It hides the text until it is built, and on newer versions the whole message. While it builds, the message stays on screen with the old text, at its old height. This also happens with **Reduce motion** on. The new text then shows at once.
- The eye works as it does with **Keep the eye still**: shut at rest and open while a refine runs.
- A device set to reduce motion gets the same with the switch off.
- With the switch off, the floating button shrinks a little when pressed, and a switch's knob springs past its end and back. With it on, both keep their size and place.
- Buttons and the open tab have a raised edge along the bottom, like a key. With the switch off, a pressed button or tab goes down 2 pixels and comes back up when let go. With it on, the edge stays and a pressed button does not move.

**Show help** shows the **?** beside each setting and the lines that say what a part is for. It is on by default.

- Turn it off once you know what each part does, for a shorter panel.
- Off hides every **?**, the description it opens, and every line that only explains a part.
- Warnings, status lines and lists of what a part holds still show.
- The help closes and opens smoothly. With **Reduce motion** on, it goes and comes back at once.

**Refining part of a reply** needs no setting. Select part of a reply and **Refine the part I selected** appears:

- on the panel
- in the chat input's Extras menu, while **Refining the draft in your input box** is on
- in the floating button's menu, when it is on screen
- on the chat buttons, when they are on

It rewrites only what you selected. It works in your own messages too, with their prompt.

Lumiverse shows curly quotes and apostrophes as straight ones. Your selection is matched either way, so a reply that a refine filled with curly quotes can still be selected and refined again.

**Take out what I selected** appears in the same places. It deletes the selection without calling a model, so it costs nothing.

- It tidies the gap. It leaves one space where a phrase was cut, and one blank line where a paragraph was.
- It tidies the punctuation the same way as a word swap. A comma left in front of a period goes, so "slow and careful, methodical." becomes "slow and careful." Two commas left side by side become one.
- Words taken out at the start of a sentence take the comma after them, and the next word gets a capital.
- It will not delete the whole message.
- **Put it back** undoes it.

**Refining the draft in your input box** is off by default, because it writes into the box you type in. On, **Refine what I am typing** appears above the tabs and in the Extras menu, or in the floating button's menu when that is on screen. It is grayed out when no chat is open, because there is no input box to read. Like every button above the tabs, it is also grayed out while the panel is waiting to be told which chat you are in. **Your draft, refined** then shows at the top of the tab, with **Put it back**, **Dismiss** and **Read it in full**.

If you change the box while the draft is being refined, it is left as you have it. A card then shows the refined draft with **Put it in the box** and **Leave it**.

While the floating button is on screen, its menu holds **Refine with an instruction**, **Refine with a preset**, **Refine my latest message**, **Refine what I am typing**, **Refine the part I selected** and **Take out what I selected**. With the button off, they are in the chat input's Extras menu instead, while **Refining the draft in your input box** is on. That is how you reach them on a phone.

In the Extras menu, each entry has a mark of its own, so it is not mistaken for another one, Auto Retry's among them:

- **Refine the latest reply**: Auto Refine's eye.
- **Refine with an instruction**: a pencil over a line.
- **Refine with a preset**: three sheets in a stack.
- **Refine my latest message**: a speech bubble with its tail on the right.
- **Refine what I am typing**: a text box with the typing cursor in it.
- **Refine the part I selected** and **Take out what I selected**: the same marks as the buttons on the message.
- **Turn Auto Refine off in this chat**: a round speech bubble with the power sign in it. In a chat you switched off it says **Turn Auto Refine on in this chat**, with a line through the mark.

**Where the input box is** is under **Refining the draft in your input box**, and shows while that switch is on. It is only needed if a Lumiverse update moves the input box.

- The box is the list of selectors it tries, in order, separated by commas. A selector is a short line of code that finds one part of the page, such as `textarea[name="chat-message"]`.
- The built-in list is always tried after yours, so a selector of yours that stops working does no harm. Emptying the box leaves only the built-in list.
- The list below the box shows which selector found the box. A selector the browser cannot read is marked in red.
- **Test** checks the page when you press it, and says whether the box was found and can be typed in.
- **Pick it for me** makes the selector from the real box on your screen:
  1. Press **Pick it for me**. The drawer closes, and a bar at the top of the page says what to hold.
  2. Press and hold the chat input box for half a second. On a phone this opens the keyboard, which closes again after the pick.
  3. The drawer opens again on Auto Refine. The new selector is in the box, and the line beside the buttons says what was picked.
  - A short tap picks nothing, and the page works as usual while the bar is up.
  - **Cancel** on the bar, or Esc on a keyboard, stops it.
  - If the drawer does not close, the bar asks you to close it yourself. This happens on a Lumiverse that cannot close the drawer for an extension.
  - Nothing inside another extension's part of the page can be picked.
- **Use the built-in list** puts the box back to the built-in list. A pop-up asks you to confirm first, since what you wrote is not kept.

## Your whole setup

**Your whole setup** exports your settings to a file, imports a file, or resets to defaults.

- All three use the same list of parts:
  - Your prompt
  - Context
  - Model and thinking
  - Samplers
  - Guardrails and protection
  - Alerts and sound
  - Buttons and the widget
  - Where the input box is
  - One model or two
  - Word swaps, Cut filler and Fresh names
  - The on and off switches
  - Saved presets
  - Saved model setups
  - Chats you switched off
- **What goes in the file**, **What to take from a file** and **What to put back** each choose their own parts. So you can export only your prompt, or reset your prompt and keep your connection.
- See [Import and export](prompt.md#import-and-export) and [Starting again](prompt.md#starting-again).

---

[Back to the README](../README.md)
