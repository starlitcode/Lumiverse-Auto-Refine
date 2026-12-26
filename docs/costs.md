# What costs money

## In short

- Auto Refine itself is free. It charges nothing, and it has no account or server of its own.
- What can cost money is a call to a model. Each call goes through Lumiverse to a connection you set up, and your provider bills you for it, the same as for a chat reply.
- Providers charge by the token. A token is a small piece of text, often part of a word. You pay for the tokens sent and the tokens the model writes back.
- A model can also be free. Some online providers have free models or a free plan, and a model on your own computer costs nothing per call.
- Two kinds of model are used:
  - **The refine model** in **Refine using** on the Model tab. It writes the rewrite. This is the bigger cost.
  - **The Decision model** in **Which Decision connection**. It answers short questions with a choice or a number, and writes no text. Its calls are small.
- Everything else Auto Refine does runs in code, with no model call, and costs nothing.
- With the settings it starts with, Auto Refine calls no model at all until you refine something or switch on **Refine every new reply automatically**.

## What is free

These never call a model:

- The checks on a rewrite, such as too short, too long, or a refusal. See [Guardrails](guardrails.md).
- [Word swaps](swaps.md).
- [Fresh names](names.md) with **How it works out each name** set to **Free**.
- **Find phrases this chat has worn out**. It reads the chat in code. The list it makes is sent with the refine, so it adds a few tokens to that call.
- **Put it back**, the before and after card, and the Log.
- Reading the card, the lorebook and the chat history. They are read on your server. What is sent is part of the refine call below.

## What calls a model

| Feature | Model | When | Calls |
| --- | --- | --- | --- |
| A refine | Refine model | Each reply refined, by hand or automatically | 1 |
| **How many passes a refine makes**: several | Refine model | Each refine | 1 for each pass |
| **Several rewrites at once** | Refine model | Each refine | 1 for each rewrite, all paid for, even the ones not kept |
| **Ask again when a check fails** | Refine model | When a rewrite fails a check | Up to the number you set, 0 by default |
| **Times to ask again when the provider is busy** | Refine model | When the provider is busy or rate limited | Up to the number you set, 2 by default. A call the provider turned away is usually not billed. |
| **If it refuses, try another connection** | Refine model, on the other connection | When the rewrite is refused | The same calls again, on the other connection |
| **How many models**: Two | Decision model | Each reply, before it is refined | 1, and the refine is skipped when no check reaches your number in **Refine when a check reaches** |
| **Have it check the rewrite** | Decision model, then maybe the refine model | After a refine, with two models | 1, and 1 more refine when a check still reaches that number |
| **Cut filler from each reply** | Decision model | Each reply | 1, and 1 more when an end of a sentence is sure enough to go, while **Check what is left of the sentence** is on |
| [Fresh names](names.md), **Hybrid** | Decision model | A reply with a new stock name it cannot work out alone | 1 |
| [Fresh names](names.md), **Always ask** | Decision model | A reply with a new stock name | 1 |

The Decision calls for two models, Cut filler and Fresh names are separate calls. With all three on, a reply can have three Decision calls, or four when Cut filler checks what is left of a sentence.

## How big one refine is

A refine sends the prompt and the passage, and gets the rewrite back. You pay for both sides.

What is sent, with the settings it starts with:

- The built-in prompt, counted at 4 characters to a token. For a reply, it is about 3,900 tokens with **A judge**, or about 2,400 with **A judge that thinks**. For your own message, it is about 2,000 with **A line judge**.
- The character card, your persona and the lorebook entries that are active, up to **Most tokens of lorebook**, 2,500 by default.
- The chat history, up to **Messages of chat history to send**, 4 by default, and **Most tokens of chat history**, 4,500 by default.
- The reply itself.

So a refine is often between 6,000 and 12,000 tokens sent, and about the length of the reply back. Thinking, with **Let it think first**, adds more tokens back.

For example, with a provider that charges 3 for each million tokens sent and 15 for each million tokens back:

- 9,000 tokens sent cost 9,000 × 3 ÷ 1,000,000 = 0.027.
- 600 tokens back cost 600 × 15 ÷ 1,000,000 = 0.009.
- The refine costs 0.036, so 100 refines cost about 3.60.

A Decision call sends the reply and the questions, and gets back only choices and numbers. It is much smaller.

## Seeing what you spent

Type your provider's prices on the **Model** tab, and the panel works out the cost of each refine, before and after. See [What a refine costs](prompt.md#what-a-refine-costs).

The Log also says when Cut filler or Fresh names has a cost, if the Decision connection reports one, and when a Fresh name was worked out with no model call.

## Spending less

- Point **Refine using** at a smaller, cheaper model. A rewrite does not need your roleplay model. This saves the most.
- Turn on **Answer with edits**. The model sends back only the changes, so the answer is much shorter.
- Leave **Let it think first** off, as it starts.
- Send less: lower **Messages of chat history to send**, **Most tokens of chat history** and **Most tokens of lorebook**.
- Keep **Several rewrites at once** and **Ask again when a check fails** off, as they start.
- With two models, only the replies a check flags are refined. The others cost one small Decision call each.
- Set Fresh names to **Free**.
- Use a free model, online or on your own computer. An online one often has a limit on how much you can use it in a minute or a day.

---

[Back to the README](../README.md)
