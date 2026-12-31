# Fresh names

## In short

- Models give new characters the same few names, such as Elara, Kael or Thorne. **Fresh names** changes those names to real names that fit.
- It looks for the names on a list you can read and change. The built-in list has 325 first names, family names and places. Each line says what kind of name it is, such as `Elara (woman)`.
- Only a name a model makes up for someone or somewhere new is changed, such as a guard or a village. Main characters, your own character, and anyone named before keep their names. See [When a name is left alone](#when-a-name-is-left-alone).
- For each new name, it needs two things: what kind of name it is, such as the first name of a woman or a place, and which naming tradition fits it, such as Irish or Japanese.
- Auto Refine then picks a real name of that kind, held by real people of that tradition.
- **How it works out each name** says who decides those two things. See [Free, Hybrid and Always ask](#free-hybrid-and-always-ask).
  - **Free**: Auto Refine works them out from the list and the story. No model is asked, so it costs nothing.
  - **Hybrid**, the default: Auto Refine works out what it can, and asks your Decision model only about the rest.
  - **Always ask**: your Decision model is asked about every new name.
- The same stock name gets the same new name for the rest of the chat.
- It is off by default. Turn it on in the **Fresh names** card on the **Guardrails** tab.

## Steps

1. Open the **Guardrails** tab and find the **Fresh names** card.
2. Switch on **Give new characters fresh names**.
3. Pick **How it works out each name**. With **Free**, skip to step 6.
4. For Hybrid or Always ask, set up a Decision connection in Lumiverse under **Decision models** in the Connections panel. A small, fast model is enough. Make sure Auto Refine has the **Decision models** permission under Extensions in Lumiverse.
5. To use a Decision connection other than your default one, pick it under **Which Decision connection**. It is the same setting as the one for two models and for [Cut filler](filler.md).
6. Read **Stock names**. Add the names your model reaches for, one per line, each with its kind in brackets. Take out any you want to keep.
7. Open **Naming traditions** and untick any you never want, such as all but the European ones for a story set in Europe.
8. To have every new reply checked, turn on **Fresh names on every new reply automatically** above the tabs. Off, names are changed when you refine a reply, or when you press **Fresh names on the latest reply**. To keep them out of a refine, turn off **Fresh names with each refine**, also above the tabs. With Word swaps or Cut filler on as well, both names list them too, such as **Swaps, filler and names on every new reply automatically**.
9. The next reply checked shows it. When a name is changed, the Log says what it became and why.

## How it works

For each reply it checks:

1. Auto Refine looks for the stock names in the reply. Only a name that starts with a capital letter counts, so "a raven" is left alone when Raven is on the list.
2. It reads what the story already holds. A stock name found in any of it was given on purpose, such as a main character's name, and is left alone. See [When a name is left alone](#when-a-name-is-left-alone).
3. A stock name changed earlier in the chat gets the same new name again with no question asked.
4. For the rest, Auto Refine works out what kind of name each is, and which naming tradition fits. See [Free, Hybrid and Always ask](#free-hybrid-and-always-ask). Two stock names side by side, such as "Elias Thorne", are one person with one tradition.
5. With Hybrid, what it could not work out is asked in one call to your Decision model. With Always ask, every new name is asked about. With Free, no model is asked.
6. Auto Refine picks a new name of that kind from that tradition. A name held by more people is picked more often. A name the chat already uses, one on the stock list, or one your own word swaps put in, is never picked. A place of more than one word is not picked when any of its words is in the story.
7. The new name goes in everywhere the stock name is in the reply, in the same write as the word swaps.
8. The new name is kept for the chat on your account, so every later reply uses the same one.

## Free, Hybrid and Always ask

**How it works out each name** decides who works out the kind of each new name and the naming tradition.

| Way | What is asked | What it costs |
| --- | --- | --- |
| **Free** | Nothing. Auto Refine works out both. | Nothing. |
| **Hybrid** (default) | Only what Auto Refine could not work out. | One Decision call for a reply with a new name it is unsure of. Nothing when it is sure of every one. |
| **Always ask** | Both questions about every new name. | One Decision call for each reply with a new stock name. |

### How Auto Refine works out the kind

- The kind is the word in brackets on the name's line in **Stock names**: `woman`, `man`, `person`, `family` or `place`.
- A title before the name can say more. "Lady Voss" makes a family name a woman's. "Sir" makes it a man's. A first name marked `person` takes the title's gender too. Titles in Spanish, Portuguese, French, German, Italian, Dutch and Polish count as well, such as "Señora", "Herr" or "monsieur".
- Two names side by side take the kind of the first name.

It is unsure of the kind when:

- the line gives no kind, or gives a word that is not one of the five
- the same word is written with no capital letter in the reply or the story, as "raven" is when a raven is in the scene
- it is Thorn, Solace, Hemlock or Dot, and only ever starts a sentence in the reply, as in "Hemlock grew by the wall". These are ordinary words too.
- a word with a capital letter that is not on the list sits right before or after it, as in "Nova Scotia". A title, such as Captain, does not count.
- it is a family name with no title, and the tradition writes family names one way for women and another for men. Four traditions do: see [Where the names come from](#where-the-names-come-from).

### How Auto Refine works out the naming tradition

- It reads the names already in the story: the chat, the cards, your persona and the lorebooks. Only a word with a capital letter inside a sentence counts, so a word that only starts a sentence does not.
- Each name found in a tradition's lists counts toward it. A name held by fewer traditions counts for more.
- It is sure when the top tradition has at least twice the count of the next one, and at least 2.
- Free uses the top tradition even when it is not sure. With no name of the story in any list, Free uses the first tradition ticked under **Naming traditions**, which is English-speaking unless you untick it.

### What happens when it is unsure

- **Hybrid** asks your Decision model only that question. A reply with two new names it is sure of and one it is not has one or two questions in its call, not six.
- **Free** leaves a name alone when it is unsure of the kind. The Log says why. For the tradition, it uses its best guess.
- If the call fails, Hybrid still gives the names it was sure of. The rest are left as they are.

A new name worked out with no model says so in the Log, as "with no model call".

## What it sends

With **Free**, nothing is sent.

With Hybrid or Always ask, one call for each reply that has a new stock name it needs to ask about, through Lumiverse, to the Decision connection in use. It holds:

- the reply, named `reply`, with its thinking taken out while **Keep the reply's own reasoning out of the refine** is on
- up to two questions for each name asked about, with the name in quotation marks where `{{name}}` is. Hybrid sends only the ones it needs:
  - one made from **What it asks about each name**
  - one made from **What it asks about the naming tradition**, with the traditions ticked under **Naming traditions** as the answers it can give

The built-in question about each name is:

```
In `reply`, {{name}} is a name that has not come up before. What does it name?
woman: the first name of a woman.
man: the first name of a man.
person: the first name of someone whose gender `reply` does not show.
woman_family: a family name, used for a woman.
man_family: a family name, used for a man.
family: a family name, for someone whose gender `reply` does not show.
place: a place, such as a town or a river.
other: not a name here. It may be the first word of a sentence, or a word for an animal or an object.
```

The answers it can give are the eight words before the colons. A question of your own should keep them, since Auto Refine reads the answer by them.

The built-in question about the naming tradition is:

```
Which naming tradition fits {{name}} in `reply`? Go by where and when the story takes place, and where this person or place comes from. For an invented world, pick the tradition that its other names sound closest to.
```

A question of your own without `{{name}}` has the name added on a line of its own at the end.

These are not sent:

- the rest of the chat, the cards, your persona and the lorebooks. They are read on your server to see which names the story already uses.
- a reply with no new stock name in it
- with Hybrid, a reply whose new names Auto Refine was sure of

See [Privacy](privacy.md#fresh-names) for who receives it.

## An example

A story is set on a cold northern coast. Fresh names is on with **Hybrid** and all traditions ticked. An earlier reply says:

> Toril stepped off the cart at Skarvik with one bag and no coat.

The next reply is:

> The harbor master, a broad woman named Maren Blackwood, waved Toril toward the ferry. "Last boat to Oakhaven," she said. "Kael will carry your bag."

1. Auto Refine finds four stock names: Maren, Blackwood, Oakhaven and Kael. Toril is not on the list, so it is not looked at.
2. None of the four is in an earlier message, a card, the persona or a lorebook.
3. Maren and Blackwood are side by side, so they are one person, "Maren Blackwood".
4. The list gives the kinds: Maren is `woman`, Oakhaven is `place`, and Kael is `man`. So Auto Refine is sure of all three kinds.
5. The story names no one else in a sentence, so Auto Refine cannot tell the tradition.
6. One call goes to the Decision model, with three questions: which tradition fits each of the three names. With **Always ask**, it would have six.
7. The model answers Swedish, Norwegian or Danish for all three.
8. Auto Refine picks a name for each from that tradition. A name is picked at random, so yours will differ. In one run, the reply became:

> The harbor master, a broad woman named Line Olsen, waved Toril toward the ferry. "Last boat to Asaa," she said. "Lennart will carry your bag."

The Log shows one line for each name:

```
"Blackwood" for "Olsen". Fresh names: the family name of a woman, new in this chat, from Swedish, Norwegian or Danish names
"Oakhaven" for "Asaa". Fresh names: a place, new in this chat, from Swedish, Norwegian or Danish names
"Maren" for "Line". Fresh names: the first name of a woman, new in this chat, from Swedish, Norwegian or Danish names
"Kael" for "Lennart". Fresh names: the first name of a man, new in this chat, from Swedish, Norwegian or Danish names
```

If a later reply in the same chat says Kael again, it becomes Lennart again with no call.

If the card had said "Her mother, Ingrid Solberg, and her uncle Sigurd still fish there with Astrid and Leif", Auto Refine would have been sure of the tradition from those names, and no call would have gone out. Each line in the Log would then end with "with no model call".

With **Free** and no such card, no call goes out either. The story shows no tradition, so the first one ticked is used, which is English-speaking.

## The answers

| Answer | What is picked |
| --- | --- |
| `woman` | A first name held mostly by women. |
| `man` | A first name held mostly by men. |
| `person` | A first name held by both women and men, where the tradition has enough of them. Otherwise any first name. |
| `woman_family`, `man_family`, `family` | A family name. Where a tradition has a form for women and a form for men, such as Novák and Nováková, the form follows the answer. With `family`, the form for men is used. |
| `place` | The name of a small real place. A last word that says what kind of place it is, such as Woods, River or Keep, stays. |
| `other` | Nothing. The word is left as it is. |

Two stock names side by side, such as "Elias Thorne", get a first name and a family name from the same tradition. The order follows the names found. "Ogawa Kenji" has the family name first, since Ogawa is a family name and Kenji a first name in the Japanese lists, so its new name has the family name first too.

## Where the names come from

The names come from [Wikidata](https://www.wikidata.org), which anyone may use for any purpose.

- For each tradition, Auto Refine holds the first names and family names of the people in Wikidata who are citizens of its countries. They are counted by how many people hold each one.
- The first names are split by whether women or men mostly hold them.
- Each tradition has up to 220 first names for women, 220 for men, 220 family names, and 220 small places, such as villages and towns.
- Four traditions keep a family name for women and one for men, each with up to 220. In the others, women and men share one list. The four are:
  - Polish, Czech or Slovak
  - Russian, Ukrainian or Belarusian
  - Lithuanian, Latvian or Estonian
  - Greek
- **Medieval European** takes its names from people born before 1700 in the kingdoms of Europe, such as England, France, Castile and the Holy Roman Empire. Its places are small places in the United Kingdom.
- The lists are part of Auto Refine, so no outside site is asked when a name is picked.

A new name is never one of these, so two people never end up with the same name:

- a name on **Stock names**;
- a word with a capital letter anywhere in the story, such as a main character's name;
- a name already given to someone else in the same chat.

The names are real, and so are the places. Wikidata holds more people from some countries than others, and more men than women, so some lists hold more common names than others.

## The settings

All of these are under **Give new characters fresh names**, and show only while it is on.

| Setting | Starts at | What it does |
| --- | --- | --- |
| **Ask before giving new names** | Off | The new names in a reply wait for your yes, the same way **Ask before saving a refine** holds a refine. |
| **How it works out each name** | Hybrid | Free, Hybrid or Always ask. See [Free, Hybrid and Always ask](#free-hybrid-and-always-ask). |
| **Which Decision connection** | Your default | The connection asked. The same setting as for two models and for Cut filler. Hidden with Free. |
| **Stock names** | The built-in list | The names looked for, one per line. A name can be a first name, family name or place, such as Whispering Woods. Its kind goes after it in brackets, such as `Whispering Woods (place)`. **Use the built-in text** puts the built-in list back. |
| **What it asks about each name** | The built-in text | **Use the built-in text** puts the built-in one back. Hidden with Free. |
| **What it asks about the naming tradition** | The built-in text | **Use the built-in text** puts the built-in one back. Hidden with Free. |
| **Naming traditions** | All ticked | The traditions the model can pick from. With none ticked, no name is changed. |

[Ask before swapping](swaps.md#asking-first) holds the new names too while **Swap words in each reply** is on. **Ask before giving new names** holds them with word swaps off.

## When it runs

Fresh names runs at the same time as the [word swaps](swaps.md), after [Cut filler](filler.md). See [What happens to a new reply](settings.md#what-happens-to-a-new-reply) for the whole order.

- **A new reply**, whether or not the automatic refine is on.
- **A refine.** The new names go into the rewrite in the same write.
- **By hand**, with **Swaps, filler and names on the latest reply**. To run only Fresh names, press **Fresh names on the latest reply** on its card. See [By hand](swaps.md#by-hand).
- Never on your own messages. A name you write is yours.
- Not on the greeting, unless **Refine the greeting** is on.
- Not with Auto Refine off, or switched off in the chat.

The before and after has a **Fresh names** label when a name was changed, and the Log lists each new name. **Put it back** undoes it with the rest of the write.

## When a name is left alone

Fresh names is for the characters and places a model makes up for someone or somewhere new, such as a guard, innkeeper or village. A name that is already part of the story was given on purpose, and is never changed. That covers main characters, your own character, and side characters named before.

A stock name is left alone when it is in any of these:

- An earlier message from the model or from you.
- The name a message is posted under, including the reply being checked. So the character speaking keeps their name, even in their first reply.
- Any field of the character card, such as the description, a greeting or the creator's notes. In a group chat, the card of every member, including one who has not spoken yet.
- Your persona's name or description.
- What the chat keeps of its own, such as an author's note.
- Any entry of the chat's lorebooks, whether it is active or not: the cards' own books, the books set on the chat, and your global books. The entries of your persona's own book count while they are active.

It is also left alone when:

- One of your own [word swaps](swaps.md) finds it. Your swap is used instead.
- The model answered `other`, or gave no answer for it.
- With Free, Auto Refine is unsure of its kind. See [What happens when it is unsure](#what-happens-when-it-is-unsure).
- It is written with no capital letter.
- It is joined by a hyphen to a word in small letters, as in "Raven-dark". An ending such as "-san" stays with the name.
- Only part of the reply is refined, such as a selection. The name could then change inside that part and stay outside it.

Every card and entry is read whole, so a name at the end of a long description counts. Up to 24 lorebooks and 4,000 entries are read.

If a card or a lorebook cannot be read, such as when the **Characters** or **World Books** permission is off, no name is changed. A name written only there could belong to a main character. A notification says so once, and the Log says it every time.

After **Put it back**, the stock name is back in the chat, so Fresh names does not change it in later replies either.

## When it cannot ask

This is for Hybrid and Always ask. Free never asks.

No new name is given, except, with Hybrid, the ones Auto Refine was sure of. The reason is said in plain words. A notification says it the first time, and the Log says it every time. While Fresh names is on, a line under **Which Decision connection** on the card says it too. The reasons are the same as for [Cut filler](filler.md#when-it-cannot-ask). A stock name already given a new name in the chat still gets it, since that needs no question.

The stock name stays in that reply, so it is now part of the chat, and Fresh names does not change it in later replies. To give it a new name, press **Swaps, filler and names on the latest reply** once the model can be asked again.

## Limits

- Up to 12 new names in one reply are asked about. Names Auto Refine is sure of with Hybrid do not count. The rest are left as they are, and the Log says so.
- Working out the kind and the tradition with no model can be wrong. A word that starts a sentence and is not a name here, such as "Raven feathers lay on the sill", is changed when nothing else in the story shows it is a word. **Put it back** undoes it, and **Always ask** catches it.
- Only whole words are found, the same as a [word swap](swaps.md#how-a-swap-is-matched). "Kaelen" is not found by "Kael".
- A name is changed in the parts of a reply that a refine and word swaps leave alone but that are still part of the story. So a letter, profile or badge gets the same new name as the rest of the reply. These parts are:
  - code, in single or triple backticks, or between `~~~`;
  - tables;
  - tracker lines, such as `Location: ...`, a line that starts with an emoji, or a box drawn with lines such as ║;
  - `[[...]]` and `【...】` brackets, and spoiler bars.
- A name written in capitals gets its new name in capitals.
- A name is not changed inside a link, web address, HTML tag or another extension's block.
- The model's own thinking keeps the stock name, while **Keep the reply's own reasoning out of the refine** is on.
- The new names kept for each chat share the 300 picks each chat keeps for [word swaps](swaps.md#limits).

---

[Back to the README](../README.md)
