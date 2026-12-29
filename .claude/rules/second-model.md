---
paths:
  - "src/**"
  - "docs/two-models.md"
  - "docs/model.md"
---

# The second model

- Two-model mode asks the second model through one of the reader's Decision
  connections in Lumiverse, with `spindle.decisions.evaluate`. Lumiverse keeps
  the address and the key. Auto Refine never sees or stores a key, and names
  no model, maker or host of its own.
- **Which Decision connection** is `judgeConnection`. Empty uses the reader's
  default Decision connection. The panel lists the connections with
  `list_decision_connections`, which the backend answers from
  `spindle.decisions.listConnections`.
- Every reason the second model cannot be asked is said in plain words, in the
  Log and on the card: no connection, none default, the one picked gone, no
  key, the permission refused, a Lumiverse too old. Each one refines the reply
  as with one model.
- There is one line, `judgeOver`, 50 by default. The default comes from the
  owner's testing, and from a test on made-up replies, clean and with one
  problem each, with jev 1.14 and 1.16: 30 refined most clean replies on 1.14,
  and 50 lost almost no problem on either. `docs/two-models.md` never claims
  it is measured or correct. Test again before moving it.
- The model is named in the panel and the Log by the connection's model id,
  with the maker taken off, such as `jev-latest`.
