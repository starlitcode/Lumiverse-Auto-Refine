# Cut filler

## In short

- **Cut filler** takes sentences out of a reply when your Decision model is sure they are filler.
- It runs with a refine while **Swaps, filler and names with each refine** is on, as it is by default, or from **Swaps, filler and names on the latest reply**. On each new reply it runs only while **Swaps, filler and names on every new reply automatically** is on.
- Nothing is rewritten. A sentence is kept as it is, taken out whole, or loses its end.
- **Trim the end of a sentence** is on by default. The part after the last comma, dash, "and", "but", "as" or "while" can be cut by itself, such as ", jaw tight".
- **Check what is left of the sentence** is on by default. Before an end is cut, the rest of its sentence is asked about again. If the rest is also filler, the end is not cut by itself. The whole sentence is cut if it scored high enough. If not, nothing is cut.
- It costs one Decision call for each reply, and a second, shorter call when the model is sure enough that an end is filler.
- What it asks the model is in a box you can read and change, with **Use the built-in text** to go back.
- **Leave dialogue alone** is on by default, so a sentence with dialogue in it is not sent or cut. With it off, a sentence cut from a longer quote leaves the quote's opening or closing mark, so the rest of the quote stays in quotation marks.
- **Join dialogue left side by side** is off by default. On, two pieces of dialogue become one when a cut takes everything between them. It is the same setting as the one under Word swaps. See [Joining dialogue](swaps.md#joining-dialogue).
- **Most of a reply it may take out** is 30% by default. A reply is never emptied.
- It is off by default. Turn it on in the **Cut filler** card on the **Guardrails** tab.

## Steps

1. Set up a Decision connection in Lumiverse under **Decision models** in the Connections panel. A small, fast model is enough.
2. Make sure Auto Refine has the **Decision models** permission under Extensions in Lumiverse.
3. Open the **Guardrails** tab and find the **Cut filler** card.
4. Switch on **Cut filler from each reply**.
5. Leave **Cut when it is at least this sure (%)** at 70 to start. A lower number cuts more sentences, and more of them by mistake.
6. Leave **Cut an end when it is at least this sure (%)** at 60 to start. It is the same kind of number for the end of a sentence.
7. To use a Decision connection other than your default one, pick it under **Which Decision connection**, straight under the switch. It is the same setting as the one for two models on the **Model** tab.
8. To see each reply's cuts before they are saved, turn on **Ask before cutting**.
9. To have every new reply checked, turn on **Cut filler on every new reply automatically** above the tabs. Off, Cut filler runs when you refine a reply, or when you press **Cut filler on the latest reply**. To keep it out of a refine, turn off **Cut filler with each refine**, also above the tabs. With Word swaps or Fresh names on as well, both names list them too, such as **Swaps, filler and names on every new reply automatically**.
10. When something is cut, the before and after card comes up, with **Put it back**. The Log shows each sentence or end that was cut, and how sure the model was.

## What it sends

One call for each reply, through Lumiverse, to the Decision connection in use. It holds:

- the reply, named `reply`, with its thinking taken out while **Keep the reply's own reasoning out of the refine** is on
- one question for each sentence, made from **What it asks about each sentence**, with the sentence in quotation marks where `{{sentence}}` is
- with **Trim the end of a sentence** on, one more question for each sentence that has an end, made from **What it asks about the end of a sentence**

The built-in question is:

```
This sentence from `reply` is filler: {{sentence}}
Filler is a stock line about the body or a pause, like a held breath or a lingering glance. A line that repeats an earlier sentence in `reply` is filler too. `reply` reads the same without it.
```

A question of your own without `{{sentence}}` has the sentence added on a line of its own at the end, so every question still names its sentence.

The built-in question about the end of a sentence is:

```
The end of this sentence from `reply` is filler: {{end}}
The whole sentence is {{sentence}}
Filler is a stock line about the body or a pause, like a held breath or a lingering glance. The sentence reads the same without its end.
```

`{{end}}` is where the end goes, and `{{sentence}}` is the whole sentence, each in quotation marks. A question of your own without `{{end}}` has the end added on a line of its own at the end.

With **Check what is left of the sentence** on, a second call is sent when the model is sure enough that at least one end is filler. It holds the reply again, and one question for each such end, made from **What it asks about each sentence**. In that question, `{{sentence}}` is the sentence with its end taken out.

Lumiverse asks the model how likely each question is to be true, from 0 to 1. Auto Refine shows that as a percent.

These are not sent:

- a sentence with dialogue in it, while **Leave dialogue alone** is on
- a sentence with code, links or tags in it, or with text that matches one of your **Patterns of your own to hide**. A tag that only wraps the sentence from outside, such as the tags that color dialogue, does not count, and is not sent with it
- the end of a sentence with a quotation mark in it, since cutting it could leave a quote open
- your card, your own messages, the rest of the chat, lore and settings

See [Privacy](privacy.md#cut-filler) for who receives it.

## An example

Inés turns on Cut filler and leaves every setting as it starts. A reply comes in:

> Bram lit the stove in the cold kitchen. His pulse quickened. The kettle ticked as it warmed on the iron ring. A long moment passed.

Auto Refine sends the reply and five questions in one call: one for each sentence, and one for the end "as it warmed on the iron ring". The model answers:

| Question | How sure it is filler |
| --- | --- |
| Bram lit the stove in the cold kitchen. | 10% |
| His pulse quickened. | 97% |
| The kettle ticked as it warmed on the iron ring. | 10% |
| The end: as it warmed on the iron ring | 10% |
| A long moment passed. | 93% |

Two sentences are at or over 70%. Together they are more than 30% of the reply, so only the one the model is surest about is cut. The reply is saved as:

> Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring. A long moment passed.

The Log says:

- "His pulse quickened." cut as filler, 97% sure
- 1 more sentence was left in, so that no more than 30% of the reply is taken out

**Put it back**, on the Auto Refine tab, brings the sentence back.

## The end of a sentence

A sentence can be fine except for its end, such as "She set down the cup, jaw tight." With **Trim the end of a sentence** on, Cut filler can take out just the end.

1. The end is the part after the last comma, semicolon, dash, "and" or "but", when at least two words come before it. An "as" or a "while" that starts a clause counts too, as in "She set down the cup as her pulse raced". An "as" that compares, as in "as long as", and "a while" do not. A comma, semicolon or dash just before the "and", "but", "as" or "while" goes with it, so no comma is left before the period. It is the same end a [word swap](swaps.md#taking-out-a-sentence-or-its-end) takes with **The end of the sentence**.
2. The end gets a question of its own in the same call as the sentence's question.
3. If the model is at least as sure as **Cut an end when it is at least this sure (%)**, the end can be cut. This holds even when the whole sentence also scored high enough, since cutting the end takes out less.
4. With **Check what is left of the sentence** on, what is left of the sentence is asked about in a second call with the question for a whole sentence.
   - If the rest scores under **Cut when it is at least this sure (%)**, only the end is cut.
   - If the rest scores at or over it, the rest is also filler. The whole sentence is cut if it scored high enough in the first call. If it did not, the sentence stays as it was, and the Log says why.
   - If the second call fails, each end is cut or kept by the first answer, and the Log says so.
5. If the end did not score high enough, the whole sentence is cut if it scored at least **Cut when it is at least this sure (%)**.
6. An end counts toward **Most of a reply it may take out (%)**, the same as a sentence.

For example, Inés's next reply is:

> Bram hung his coat by the door, his heart racing. The road outside was empty.

Auto Refine sends three questions: one for each sentence, and one for the end "his heart racing". The model answers:

| Question | How sure it is filler |
| --- | --- |
| Bram hung his coat by the door, his heart racing. | 45% |
| The end: his heart racing | 72% |
| The road outside was empty. | 10% |

The end is over 60%, so Auto Refine asks a second question, about what is left: "Bram hung his coat by the door." The model is 20% sure that is filler. That is under 70%, so the end is cut. The reply is saved as:

> Bram hung his coat by the door. The road outside was empty.

The Log says:

- "his heart racing" cut from the end of a sentence as filler, 72% sure

## The settings

All of these are under **Cut filler from each reply**, and show only while it is on.

| Setting | Starts at | What it does |
| --- | --- | --- |
| **Ask before cutting** | Off | The cuts wait for your yes, the same way **Ask before saving a refine** holds a refine. |
| **Cut when it is at least this sure (%)** | 70 | A sentence is cut when the model is at least this sure it is filler. From 1 to 100. |
| **Leave dialogue alone** | On | A sentence with dialogue in it is not sent or cut. |
| **Most of a reply it may take out (%)** | 30 | The sentences the model is surest about are cut first while they fit under this. From 1 to 100. |
| **Join dialogue left side by side** | Off | Two pieces of dialogue become one when a cut takes out everything between them. The same setting as under Word swaps. See [Joining dialogue](swaps.md#joining-dialogue). |
| **What it asks about each sentence** | The built-in text | The question sent for each sentence. **Use the built-in text** puts the built-in one back. |
| **Trim the end of a sentence** | On | The end of a sentence is asked about too, and can be cut by itself. See [The end of a sentence](#the-end-of-a-sentence). |
| **Cut an end when it is at least this sure (%)** | 60 | An end is cut when the model is at least this sure it is filler. From 1 to 100. Shows while **Trim the end of a sentence** is on. |
| **Check what is left of the sentence** | On | Before an end is cut, the rest of its sentence is asked about in a second call. If the rest is also filler, the end is not cut by itself. Shows while **Trim the end of a sentence** is on. |
| **What it asks about the end of a sentence** | The built-in text | The question sent for each end. **Use the built-in text** puts the built-in one back. Shows while **Trim the end of a sentence** is on. |

## Why 70

70 comes from a test with jev-latest on 50 made-up replies, about 200 sentences.

- The filler sentences scored from 65% to 92%. Most scored in the 70s.
- The other sentences scored 72% at most.
- At 90, 1 of the 48 filler sentences was cut.
- At 70, 32 to 34 were cut, over three runs. No sentence that was not filler was cut.
- One sentence that was not filler scored 72%. **Most of a reply it may take out (%)** kept it in, since the sentences the model is surest about are cut first.

### Why 60 for an end

60 comes from the same test with 20 more made-up replies. Ten of them had a sentence with a filler end, such as ", her hands trembling".

- The filler ends scored from 64% to 78%.
- The other ends scored 55% at most. These are ends that say what happens, such as ", and it broke on the tiles".
- At 60, all 10 filler ends were cut, and no other end.
- At 70, 5 of the 10 were cut.
- A sentence that ends in filler often scores high as a whole, because of its end. With ends asked about, one such sentence lost only its end instead of being cut whole.

Another Decision model can score the same sentences higher or lower. If it cuts too little, lower the number. If it cuts sentences you want, raise it.

## When it runs

Cut filler runs after the refine and before the word swaps. See [What happens to a new reply](settings.md#what-happens-to-a-new-reply) for the whole order.

- **A new reply**, whether or not the automatic refine is on.
- **A refine of a whole reply**, while **Swaps, filler and names with each refine** is on above the tabs. The cuts are made on the rewrite in the same write.
- Not on **a refine of part of a reply**, since a part has too little text for the model to tell what is filler.
- Not on the greeting, unless **Refine the greeting** is on.
- **Your own messages** only when **What to refine**, on the Setup tab, includes them, and only from a refine or a button you press.
- **By hand**, with **Swaps, filler and names on the latest reply** or **Swaps and filler on my latest message**. To run only Cut filler, press **Cut filler on the latest reply** on its card. See [By hand](swaps.md#by-hand).
- Not with Auto Refine off, or switched off in the chat.

Cut filler goes first, then your [Word swaps](swaps.md) in the same write. One **Put it back** undoes both.

## When it cannot ask

The reply is left as it was, and the reason is said in plain words. A notification says it the first time, and the Log says it every time. While Cut filler is on, a line under **Which Decision connection** on the card says it too. The reasons are:

- no Decision connection is set up, or none is the default
- the connection picked under **Which Decision connection** is gone
- the connection has no key saved
- the **Decision models** permission is refused
- this Lumiverse is too old to have Decision connections for extensions
- the model did not answer in time, or answered with an error

## It can be wrong

The Decision model can be sure about a sentence that mattered.

- **Put it back** brings back what was cut.
- A higher number under **Cut when it is at least this sure (%)** or **Cut an end when it is at least this sure (%)** cuts less.
- **Ask before cutting** shows each reply's cuts before they are saved.
- **What it asks about each sentence** can say what filler means in your story.

## Limits

- A reply with only one sentence is not sent. A reply is never emptied.
- A sentence is found by its end: a period, question mark, exclamation mark or ellipsis, before a space or the end of a line. See [How a sentence is found](swaps.md#how-a-sentence-is-found).
- Up to 120 sentences of a reply are asked about. The rest of a longer reply is left as it is, and the Log says how many.
- A sentence with an end is two questions in the same call, so the call is longer. In the test above, a reply was about 880 tokens with ends asked about, and about 730 without.
- **Check what is left of the sentence** sends the reply a second time, so a reply with an end to cut costs about twice as much. Turn it off to keep to one call.
- Only the last end of a sentence is asked about. A sentence with two filler ends loses at most one.
- With [Two models](two-models.md) on as well, a reply has two Decision calls: one to decide whether to refine it, and one for Cut filler.

---

[Back to the README](../README.md)
