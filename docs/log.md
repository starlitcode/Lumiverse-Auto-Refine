# The Log tab

The **Log** tab shows what Auto Refine is doing now and what it has done. It also copies a report for a bug report.

- **Right now** shows what is happening: asking, thinking, writing (with a character count), checking, or waiting.
  - A clock runs while it works. After eight seconds it also shows how long is left before the timeout.
  - Below, it shows what the last refine used, in input and output tokens, and what it cost if you set prices. This includes dropped rewrites and retries, because those were paid for too. A call that broke off part way sends no count, so it is not in the figures.
- **What the model said outside the rewrite** keeps the model's notes from the last refine that finished. It has **Copy**, **Expand** and **Clear**. Stopping a refine leaves the last notes alone.
- **What it has been doing** lists what it did, newest first.
  - **Copy** and **Clear the log** are at its top. **Copy** copies every line, shown or hidden. **Clear the log** empties it.
  - **Show in the Log**, a fold under it, has a switch for each kind of line. All are on by default. Turn one off to hide it:
    - **Refines starting and finishing**: refines, runs through the chat, waits, and retries after a failed check.
    - **Replies left alone**: a reply or draft that was not changed, and why.
    - **What the second model decided**: one line for each reply the second model reads.
    - **What the second model sent on**: what the second model found, sent to the refine model.
    - **The second model reading a rewrite**: whether a rewrite needs a second refine.
    - **Your answers and put-backs**: a refine waiting for you, accepted or turned down, and a reply put back.
    - **Settings, presets and model setups**: settings, presets or model setups loaded, put back, or moved to and from your account.
    - **Problems and warnings**: something that could not be done, such as a window that would not open.
  - The count at the top says how many lines are hidden.
  - Hidden lines are still kept. **Debug info** still includes them.
- **Debug info** builds a report you can add to a bug report. It is optional, but it helps show exactly what went wrong. Before you report a problem, check [Questions people ask](questions.md). Many problems are answered there.
  1. Turn on the parts you want: **Your settings and second model**, **Block names, roles and macros**, **Refines saved, dropped and put back**, **Recent activity**, **Whether a chat is open**, and **Browser and screen**.
  2. Press **Build preview**. The report fills the box under the buttons.
  3. Edit the text to take out anything private. **Expand** opens it in a bigger editor, which is easier on a phone.
  4. Press **Copy**. It copies what is in the box.

  Nothing leaves your device until you paste it somewhere. About the report:
  - What your blocks say is never included, only their names, roles and macros.
  - **Your settings and second model** names the provider and model of your Decision connection, and lists every setting you changed with its default beside it. A default that is empty says "empty". Text you wrote shows only as its length, and an address only as set or empty.
  - The time at the top is your own time with your time zone. Each recent line says which kind of line it is.
  - The first lines always name the panel's version, the version of the part that runs on your server (the backend), and Lumiverse's version. The first two differ if you updated without reloading.
  - The next line says whether the page is secure: on `https`, or opened on the same device that Lumiverse runs on, such as a phone running Lumiverse itself. Some browser features only work on a secure page. It never shows the address or the port.

---

[Back to the README](../README.md)
