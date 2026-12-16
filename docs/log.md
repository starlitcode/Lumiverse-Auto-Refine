# The Log tab

The **Log** tab shows what Auto Refine is doing now and what it has done. It also copies a report for a bug report.

- **Right now** shows what is happening: asking, thinking, writing (with a character count), checking, or waiting.
  - A clock runs while it works. After eight seconds it also shows how long is left before the timeout.
  - Below, it shows what the last refine used, in input and output tokens, and what it cost if you set prices. This includes dropped rewrites and retries, because those were paid for too.
- **What the model said outside the rewrite** keeps the model's notes from the last refine that finished. It has **Copy**, **Expand** and **Clear**. Stopping a refine leaves the last notes alone.
- **What it has been doing** lists what it did, newest first.
  - **Show in the Log**, under it, has a switch for each kind of line. All are on by default. Untick one to hide it:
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
- **Debug info** copies a report you can add to a bug report. It is optional, but it helps show exactly what went wrong.
  - Before you report a problem, check [Questions people ask](questions.md). Many problems are answered there.
  - **What goes in the report** has a tick for each part: your settings, the shape of your prompt, the counts, the recent log, where you are, and your browser.
  - What your blocks say is never included, only their names, roles and macros.
  - **Your settings** names the provider and model of your Decision connection, and lists every setting you changed, with its default beside it. A default that is empty says "empty". Text you wrote shows only as its length, and an address only as set or empty.
  - The time at the top is your own time, with your time zone. Each recent line says which kind of line it is.
  - **Build preview** opens the report so you can read it, and take out anything you would rather keep private, before it is copied. **Copy** copies it as it is.
  - The first lines always name the panel's version, the version of the part that runs on your server (the backend), and Lumiverse's version. The first two differ if you updated without reloading.
  - The next line says whether the page is secure: on `https`, or opened on the same device that Lumiverse runs on, such as a phone running Lumiverse itself. Some browser features only work on a secure page. It never shows the address or the port.

---

[Back to the README](../README.md)
