# The Model tab

The **Model** tab picks which model refines, how much it thinks, how long it waits, and what it charges. It is also where you pick one model or two.

Not sure what to pick? [What to use](recommended.md) has settings that work well for most people.

- **Refine using** picks the model that refines, from your connection profiles. Leave it on the default to use the model you chat with.
  - On the default, it refines with the connection you chat with. To see which one that is, it needs the `interceptor` permission.
  - Without that permission, it uses the chat's own connection, or your default one if the chat has none.
  - It also uses those two before a chat has had a reply since Auto Refine started.
  - With only one connection on your account, the list shows one choice, **The model I am chatting with**, with that connection's name.
- **Let it think first** is off by default. You can leave it to your connection's setting, or pick an effort level. See [How much thinking it does](prompt.md#how-much-thinking-it-does).
- **Give up waiting after** stops a refine that has not come back.
  - The default is four minutes. The most is an hour. At 0, it waits the full hour.
  - Four minutes is long on purpose. A fast model answers in seconds. A reasoning model on a high setting, or a local model loading, can take minutes, and stopping it early throws that work away.
  - The wait is for each call to the model. A refine that asks again, after a failed check or after the provider turned the call away, has the whole wait again. The status line then shows the time left as "left on this try". The clock beside it is the whole refine.
  - **Fit the wait to the model**, under it, is on by default. It gives a model on your own computer or network, or one that thinks more, longer to answer. See [How long it waits](#how-long-it-waits).
  - You can end a refine yourself at any time: **Stop this refine** is always there. It also stops [Word swaps](swaps.md), [Cut filler](filler.md) and [Fresh names](names.md), and a refine that has not started yet because another account's is running.
  - A stopped refine leaves the message as it was. No word swaps are made, and Cut filler is not asked.
  - The time counts while Lumiverse is in the background too. A refine that finished or ran out while you were away is caught up when you come back. See [When you are away](#when-you-are-away).
- **Input price, per million tokens** and **Output price, per million tokens** are your provider's prices.
  - Input is what you send. Output is what the model writes back.
  - Both start at 0, which hides all costs.
  - There is no currency. The number you type is the number you see.
  - See [What a refine costs](prompt.md#what-a-refine-costs).
- **Samplers** start blank. A blank sampler is not sent, so Lumiverse uses the value from the preset linked to the connection. See [Sampler settings](prompt.md#sampler-settings).
- **Saved model setups** keep everything on this tab under a name: the connection, thinking, timeout, samplers and prices. **Fit the wait to the model** is not kept in a setup. It is one switch for every setup.
  - Save one for a cheap model and one for a careful one, and switch between them.
  - A setup never contains your prompt, so loading one only changes what runs the refine.
  - Setups are kept in this browser and your account.
  - A preset can name a setup, so the two load together.
  - If a setup's connection has been deleted, the card says so.
- **One model or two.** With two, a small second model checks each new reply first, and only the replies that need it are refined. It is asked through one of your Decision connections in Lumiverse. It has its own checks and line, and every text it sends is in a box you can change. See [Two models](two-models.md).

## How long it waits

**Give up waiting after (seconds)** is 4 minutes by default. A refine that has not come back by then is canceled, and the reply is left as it was.

**Fit the wait to the model**, under it, is on by default. It stretches that wait for a slow model:

| What | How much longer |
| --- | --- |
| A model on your own computer or network | 5 times |
| Thinking set to medium | 1.5 times |
| Thinking set to high | 2 times |
| Thinking set to extra high or max | 3 times |

- A model counts as on your own computer or network when its connection's address is `localhost`, a private address such as `192.168.1.40` or `10.0.0.7`, an address a VPN such as Tailscale gives out (`100.64` to `100.127`), a name with no dot, or a name ending in `.local`, `.lan`, `.home`, `.internal` or `.home.arpa`.
- The thinking level is the one under **How much thinking**, or the connection's when **Let it think first** is set to **Whatever my connection is set to**. With thinking off, only the address counts.
- The connection's thinking level is its **Reasoning Effort** in Lumiverse's Reasoning settings. It counts only while **API Reasoning** is on for that connection.
- The connection is the one each call goes to:
  - the one under **Refine using**;
  - with **Refine using** on its default, the connection you chat with, which can be the chat's own connection or your default one;
  - a pass's own model setup;
  - the one under **Which other connection**, when **If it refuses, try another connection** asks it.
- Both can apply. A local model with high thinking gets 2 × 5 = 10 times as long: 40 minutes. The wait is never more than an hour.
- The Log says when a call is given longer, and why. The time left on the status line counts down from the longer wait.
- At 0, it still waits the full hour. With the switch off, the wait is used as it is.

The same rules are used in Auto Retry and Auto Foley.

### When you are away

A phone pauses Lumiverse while it is in the background or the screen is off. A result sent to the panel then can be lost on the way, and the card would never show.

- While a refine runs, the panel asks your server about it every 20 seconds.
- It asks again as soon as you come back to the page.
- It takes any result it missed, and shows its card.
- A refine whose time has run out is asked about first. It is only given up on when your server has nothing for it, or does not answer within 5 seconds.
- Coming back counts when the page shows again, when its window gets the focus, or at your first tap or key on the page. Some apps that show Lumiverse inside them never say that the page went away.

Lumiverse takes a notification down after a few seconds, whether or not you saw it. A notification that comes while Lumiverse is in the background, while your screen is off, or while another window has the focus, waits. It shows when you come back. At most five wait, since Lumiverse shows no more than five in ten seconds from one extension.

---

[Back to the README](../README.md)
