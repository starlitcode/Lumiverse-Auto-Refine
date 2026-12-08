# Fresh names

## In short

- Models give new characters the same few names, such as Elara, Kael or Thorne. **Fresh names** changes those names to real names that fit.
- It looks for the names on a list you can read and change. The built-in list has 85 first names, family names and places.
- Only a name a model makes up as it goes is changed, such as a guard or a village on the way. Main characters, your own character, and anyone named before keep their names. See [When a name is left alone](#when-a-name-is-left-alone).
- Your Decision model says what each new name is, such as the first name of a woman or a place, and which naming tradition fits it, such as Irish or Japanese.
- Auto Refine then picks a real name of that kind, held by real people of that tradition.
- The same stock name gets the same new name for the rest of the chat.
- A reply with a new stock name in it costs one Decision call. A reply with none costs nothing.
- It is off by default. Turn it on in the **Fresh names** card on the **Guardrails** tab.

## Steps

1. Set up a Decision connection in Lumiverse, under **Decision models** in the Connections panel. A small, fast model is enough.
2. Make sure Auto Refine has the **Decision models** permission, under Extensions in Lumiverse.
3. Open the **Guardrails** tab and find the **Fresh names** card.
4. Switch on **Give new characters fresh names**.
5. To use a Decision connection other than your default one, pick it under **Which Decision connection**. It is the same setting as the one for two models and for [Cut filler](filler.md).
6. Read **Stock names**. Add the names your model reaches for, one per line. Take out any you want to keep.
7. Open **Naming traditions** and untick any you never want, such as all but the European ones for a story set in Europe.
8. The next reply is checked. When a name is changed, the Log says what it became and why.

## How it works

For each new reply:

1. Auto Refine looks for the stock names in the reply. Only a name that starts with a capital letter counts, so "a raven" is left alone when Raven is on the list.
2. It reads what the story already holds. A stock name found in any of it was given on purpose, such as a main character's name, and is left alone. See [When a name is left alone](#when-a-name-is-left-alone).
3. A stock name changed earlier in the chat gets the same new name again, with no question asked.
4. The rest are asked about, in one call to your Decision model. Two stock names side by side, such as "Elias Thorne", are one person and are asked about once.
5. For each one, the model picks what it is, and which naming tradition fits.
6. Auto Refine picks a new name of that kind from that tradition. A name held by more people is picked more often. A name the chat already uses, one on the stock list, or one your own word swaps put in, is never picked. A place of more than one word is not picked when any of its words is in the story.
7. The new name goes in everywhere the stock name is in the reply, in the same write as the word swaps.
8. The new name is kept for the chat on your account, so every later reply uses the same one.

## What it sends

One call for each reply that has a new stock name in it, through Lumiverse, to the Decision connection in use. It holds:

- the reply, named `reply`, with its thinking taken out while **Keep the reply's own reasoning out of the refine** is on
- two questions for each new name, with the name in quotation marks where `{{name}}` is:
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
place: a place, such as a town, a kingdom, a river or a forest.
other: not a name here, such as a word at the start of a sentence, an animal or a thing.
```

The answers it can give are the eight words before the colons. A question of your own should keep them, since Auto Refine reads the answer by them.

The built-in question about the naming tradition is:

```
Which naming tradition fits {{name}} in `reply`? Go by where and when the story takes place, and where this person or place comes from. For an invented world, pick the tradition that its other names sound closest to.
```

A question of your own without `{{name}}` has the name added on a line of its own at the end.

These are not sent:

- the rest of the chat, the cards, your persona and the lorebooks. They are read on your server, to see which names the story already uses.
- a reply with no new stock name in it

See [Privacy](privacy.md#fresh-names) for who receives it.

## An example

A story is set on a cold northern coast. Fresh names is on, with all traditions ticked. An earlier reply says:

> Toril stepped off the cart at Skarvik with one bag and no coat.

The next reply is:

> The harbor master, a broad woman named Maren Blackwood, waved Toril toward the ferry. "Last boat to Oakhaven," she said. "Kael will carry your bag."

1. Auto Refine finds four stock names: Maren, Blackwood, Oakhaven and Kael. Toril is not on the list, so it is not looked at.
2. None of the four is in an earlier message, a card, the persona or a lorebook.
3. Maren and Blackwood are side by side, so they are asked about as one name, "Maren Blackwood".
4. One call goes to the Decision model, with six questions: what each of the three names is, and which tradition fits each.
5. The model answers:
   - "Maren Blackwood": `woman`, from Swedish, Norwegian or Danish names
   - "Oakhaven": `place`, from Swedish, Norwegian or Danish names
   - "Kael": `man`, from Swedish, Norwegian or Danish names
6. Auto Refine picks a name for each from that tradition. A name is picked at random, so yours will differ. In one run, the reply became:

> The harbor master, a broad woman named Line Olsen, waved Toril toward the ferry. "Last boat to Asaa," she said. "Lennart will carry your bag."

The Log shows one line for each name:

```
"Blackwood" for "Olsen". Fresh names: the family name of a woman, new in this chat, from Swedish, Norwegian or Danish names
"Oakhaven" for "Asaa". Fresh names: a place, new in this chat, from Swedish, Norwegian or Danish names
"Maren" for "Line". Fresh names: the first name of a woman, new in this chat, from Swedish, Norwegian or Danish names
"Kael" for "Lennart". Fresh names: the first name of a man, new in this chat, from Swedish, Norwegian or Danish names
```

If a later reply in the same chat says Kael again, it becomes Lennart again, with no call.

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

The names are real, and so are the places. Wikidata holds more people from some countries than others, and more men than women, so some lists hold more common names than others.

## The settings

All of these are under **Give new characters fresh names**, and show only while it is on.

| Setting | Starts at | What it does |
| --- | --- | --- |
| **Which Decision connection** | Your default | The connection asked. The same setting as for two models and for Cut filler. |
| **Stock names** | The built-in list | The names looked for, one per line. A name can be a first name, a family name or a place, such as Whispering Woods. **Use the built-in text** puts the built-in list back. |
| **What it asks about each name** | The built-in text | **Use the built-in text** puts the built-in one back. |
| **What it asks about the naming tradition** | The built-in text | **Use the built-in text** puts the built-in one back. |
| **Naming traditions** | All ticked | The traditions the model can pick from. With none ticked, no name is changed. |

[Ask before swapping](swaps.md#asking-first) holds the new names too, while **Swap words in each reply** is on.

## When it runs

Fresh names runs at the same time as the [word swaps](swaps.md), after [Cut filler](filler.md). See [What happens to a new reply](settings.md#what-happens-to-a-new-reply) for the whole order.

- **A new reply**, whether or not the automatic refine is on.
- **A refine.** The new names go into the rewrite, in the same write.
- **By hand**, with **Swaps, filler and names on the latest reply**. See [By hand](swaps.md#by-hand).
- Never on your own messages. A name you write is yours.
- Not on the greeting, unless **Refine the greeting** is on.
- Not with Auto Refine off, or switched off in the chat.

A new name is made as a word swap, so the before and after card and the Log count it as one. **Put it back** undoes it with the rest of the write.

## When a name is left alone

Fresh names is for the characters and places a model makes up as it goes, such as a guard, an innkeeper or a village on the way. A name that is already part of the story was given on purpose, and is never changed. That covers main characters, your own character, and side characters named before.

A stock name is left alone when it is in any of these:

- An earlier message, from the model or from you.
- The name a message is posted under, including the reply being checked. So the character speaking keeps their name, even in their first reply.
- Any field of the character card, such as the description, a greeting or the creator's notes. In a group chat, the card of every member, including one who has not spoken yet.
- Your persona's name or description.
- What the chat keeps of its own, such as an author's note.
- Any entry of the chat's lorebooks, whether it is active or not: the cards' own books, the books set on the chat, and your global books. The entries of your persona's own book count while they are active.

It is also left alone when:

- One of your own [word swaps](swaps.md) finds it. Your swap is used instead.
- The model answered `other`, or gave no answer for it.
- It is written with no capital letter.
- It is joined by a hyphen to a word in small letters, as in "Raven-dark". An ending such as "-san" stays with the name.
- Only part of the reply is refined, such as a selection. The name could then change inside that part and stay outside it.

Every card and entry is read whole, so a name at the end of a long description counts. Up to 24 lorebooks and 4,000 entries are read.

If a card or a lorebook cannot be read, such as when the **Characters** or **World Books** permission is off, no name is changed. A name written only there could belong to a main character. A notification says so once, and the Log says it every time.

After **Put it back**, the stock name is back in the chat, so later replies leave it alone too.

## When it cannot ask

No new name is given, and the reason is said in plain words. A notification says it the first time, and the Log says it every time. While Fresh names is on, a line under **Which Decision connection** on the card says it too. The reasons are the same as for [Cut filler](filler.md#when-it-cannot-ask). A stock name already given a new name in the chat still gets it, since that needs no question.

The stock name stays in that reply, so it is now part of the chat, and later replies leave it alone. To give it a new name, press **Swaps, filler and names on the latest reply** once the model can be asked again.

## Limits

- Up to 12 new names in one reply are asked about. The rest are left as they are, and the Log says so.
- Only whole words are found, the same as a [word swap](swaps.md#how-a-swap-is-matched). "Kaelen" is not found by "Kael".
- A name is not changed inside code, links or tags.
- The model's own thinking keeps the stock name, while **Keep the reply's own reasoning out of the refine** is on.
- The new names kept for each chat share the 300 picks each chat keeps for [word swaps](swaps.md#limits).

---

[Back to the README](../README.md)
