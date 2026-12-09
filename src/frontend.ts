/*
 * Auto Refine frontend.
 *
 * The whole surface is one drawer tab. That is chosen rather than
 * a default: this is a thing you keep open and glance at while you write, not a
 * form you fill in and close. You want to see what the last refine did to your
 * prose, and put it back if you disagree, without stopping to open anything.
 *
 * A drawer tab has no moment where it closes, so there is no "nothing sticks
 * until Save" to build on. Everything here saves as you change it, which is
 * safe because nothing on this panel is destructive on its own: a rule is text
 * until a reply arrives, and the two switches that make something happen are
 * switches, which is exactly the control somebody expects to act at once.
 *
 * None of the refining happens on this side. This collects what the reader
 * wants, hands it to the backend, and shows what came back.
 */

interface Ctx {
  events: { on: (name: string, fn: (p: any) => void) => () => void };
  ui: any;
  sendToBackend?: (msg: any) => void;
  onBackendMessage?: (fn: (msg: any) => void) => () => void;
}

const VERSION = "1.70.0";
// The page event Auto Retry raises when it adds a reroll itself. Both
// extensions spell it the same way.
const REROLL_EVENT = "auto-retry:reroll-added";
// The page events Auto Retry raises when it sets a retry of a chat's reply,
// and when it calls one off before it starts. The automatic pass leaves a
// reply that is about to be replaced, and refines it after all when the retry
// is called off. Both extensions spell them the same way.
const RETRYING_EVENT = "auto-retry:retrying";
const RETRY_OFF_EVENT = "auto-retry:retry-off";
// The page events Auto Retry raises when a reply it will judge starts, and
// once it has judged that reply's end. The automatic pass waits between the
// two, so it hears whether a retry is coming before it starts. Both
// extensions spell them the same way.
const JUDGING_EVENT = "auto-retry:judging";
const JUDGED_EVENT = "auto-retry:judged";

// A block's text as it is read in from anywhere it was kept: settings, presets
// or a file. {{jev_found}} was the name of {{checks_found}} while Jev was the
// only second model, and a block that still carries it is given the name the
// backend fills in, so a prompt written then keeps getting the checks.
// Whether two saved settings hold the same values, whatever order their keys
// were written in. A key left undefined counts as not there, the way it is
// when saved. Used to tell an update or a put-back that would change nothing.
function sameSettings(a: any, b: any): boolean {
  const norm = (v: any): any => {
    if (Array.isArray(v)) return v.map(norm);
    if (!v || typeof v !== "object") return v;
    const out: Record<string, any> = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = norm(v[k]);
    return out;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function blockText(raw: any): string {
  return String(raw == null ? "" : raw).split("{{jev_found}}").join("{{checks_found}}");
}

// One of the reader's Decision connections, as the backend lists it. Never
// the key: Lumiverse says only whether one is saved.
type DecisionConnection = { id: string; name: string; provider: string; model: string; isDefault: boolean; hasKey: boolean };

const STORE_KEY = "lv-auto-refine:settings:v1";
// The most word swaps kept, the same number the backend reads.
const SWAPS_MAX = 100;
// How many swaps there are before the list gets a search box.
const SWAP_SEARCH_FROM = 6;
// cut is what goes when there is nothing to put instead: the words, the end
// of the sentence, or the whole sentence. noTalk leaves dialogue alone.
type Swap = { find: string; put: string; same: boolean; cut: "words" | "end" | "sentence"; noTalk: boolean };
// Word swaps from storage or a file, made into the shape the panel edits.
function cleanSwaps(got: any[]): Swap[] {
  return got
    .filter((r: any) => r && typeof r === "object")
    .slice(0, SWAPS_MAX)
    .map((r: any) => ({
      find: String(r.find == null ? "" : r.find).slice(0, 4000),
      put: String(r.put == null ? "" : r.put).slice(0, 4000),
      same: r.same !== false,
      cut: r.cut === "end" || r.cut === "sentence" ? r.cut : "words",
      noTalk: r.noTalk === true,
    }));
}
// The settings, grouped the way somebody thinks about them. Import, export,
// reset and the bug report all work in these, so a part means the same thing
// wherever you meet it and the four cannot drift apart.
//
// Two of them are not settings at all: presets and the chats you switched off
// live in their own storage, and each is handled where it is named.
const PARTS: Array<{ id: string; label: string; what: string; keys: string[] }> = [
  {
    id: "prompt",
    label: "Your prompt",
    what: "Every block, and whether a refine runs one pass or several.",
    keys: ["blocks", "userBlocks", "presetPick", "presetPickYours", "passMode", "passNames", "passNamesYours", "passOwnModel"],
  },
  {
    id: "context",
    label: "Context",
    what: "How much of the chat goes in, and what it is read for.",
    keys: [
      "contextMessages",
      "nameSpeakers",
      "maxHistoryTokens",
      "historyCut",
      "maxLoreTokens",
      "loreNames",
      "maxThinkingTokens",
      "wornOn",
      "wornBack",
      "wornLeast",
      "wornFine",
    ],
  },
  {
    id: "model",
    label: "Model and thinking",
    what: "Which connection refines, how much it thinks, how long to wait, and what it charges.",
    keys: ["connectionId", "thinkingMode", "thinkingEffort", "timeoutSecs", "waitFit", "costIn", "costOut"],
  },
  {
    id: "samplers",
    label: "Samplers",
    what: "Temperature and the rest, where you set them.",
    keys: ["samplers"],
  },
  {
    id: "limits",
    label: "Guardrails and protection",
    what: "What it refuses to save, what it hides from the model, and what it asks before writing.",
    keys: [
      "maxGrowthPct",
      "minShrinkPct",
      "asSwipe",
      "swipeSelector",
      "keepOriginal",
      "keepPutBack",
      "confirmBeforeSave",
      "protectOn",
      "protectThinking",
      "protectInline",
      "thinkTags",
      "stripAnswerThinking",
      "shieldAdd",
      "shieldKeep",
      "protectNote",
      "guardRefusal",
      "skipRefusals",
      "guardPreamble",
      "guardSoften",
      "guardStars",
      "guardBroken",
      "softenPct",
      "softenWords",
      "softenSwaps",
      "retryRefine",
      "askNote",
      "askNoteRole",
      "askNoteRefused",
      "askNoteSoftened",
      "askNoteEmpty",
      "askNoteBroken",
      "backupOn",
      "backupConnection",
      "refineAtOnce",
      "refineAtOnceCount",
      "rateWaits",
      "refineGap",
      "wrapOutput",
      "requireTags",
      "answerEdits",
      "editsFormat",
      "streamProgress",
      "instructionRole",
      "instructionPlace",
    ],
  },
  {
    id: "alerts",
    label: "Alerts and sound",
    what: "The card that comes up on the page, how it draws the before and the after, the brief message, and the sound.",
    keys: ["popup", "toast", "sideBySide", "soundOn", "soundUrl", "soundVolume"],
  },
  {
    id: "reach",
    label: "Buttons and the widget",
    what: "The floating button, the buttons in the chat, and the input bar row.",
    keys: ["widgetOn", "widgetSize", "inputRefine", "refineSide", "barButton", "messageButton", "freeSelect", "eyeStill", "reduceMotion", "panelPattern", "boxSolid", "cutColor", "addColor"],
  },
  {
    id: "inputbox",
    label: "Where the input box is",
    what: "The selectors that find the chat input box. Its own part, so putting it back does not take the widget and the buttons with it.",
    keys: ["inputSelector"],
  },
  {
    id: "judge",
    label: "One model or two",
    what: "Whether a second model reads a reply first, which Decision connection it uses, and what it checks.",
    keys: ["judgeMode", "judgeConnection", "judgeChecks", "judgeOver", "judgeWorn", "judgeWornCheck", "judgeBefore", "judgeBeforeChecks", "judgeByHand", "judgeAfter", "judgeFoundLead"],
  },
  {
    id: "swaps",
    label: "Word swaps, Cut filler and Fresh names",
    what: "The words and phrases swapped in each reply, Cut filler and Fresh names. The names already picked in each chat stay on your account and are not in a file.",
    keys: ["swapOn", "swapAsk", "swapCutMax", "swaps", "fillerOn", "fillerAsk", "fillerOver", "fillerTalk", "fillerCutMax", "fillerCheck", "fillerEnds", "fillerEndOver", "fillerEndCheck", "namesOn", "namesBy", "namesList", "namesWhat", "namesWhere", "namesFrom"],
  },
  {
    id: "switches",
    label: "The on and off switches",
    what: "Whether it is running at all, whether the automatic pass is on, and what it goes back to.",
    keys: ["enabled", "refineOn", "refineAgain", "refineGreeting"],
  },
];

// The two that are not settings. Named here so a picker can offer them beside
// the rest rather than as a separate afterthought.
const PART_PRESETS = "presets";
const PART_SETUPS = "setups";
const PART_CHATS = "chats";

// What a bug report can carry. Separate from the parts above because these are
// about the report rather than about the settings: what is in the panel, what
// it has been doing, and what it is running on.
const DEBUG_PARTS: Array<{ id: string; label: string; what: string }> = [
  { id: "settings", label: "Your settings", what: "Every setting you changed, and the second model you use. Text you wrote shows only as its length." },
  { id: "prompt", label: "The shape of your prompt", what: "Block names, roles, order and which macros each one uses. Not what the blocks say." },
  { id: "counts", label: "Counts for this session", what: "How many refines were saved, dropped and put back, and why." },
  { id: "log", label: "What it has been doing", what: "The last dozen lines from the Log tab." },
  { id: "chat", label: "Where you are", what: "Whether a chat is open and whether it has a card. Chat ids and names are left out." },
  { id: "browser", label: "Your browser", what: "Your browser's name and version, and the screen size, which a layout bug needs." },
];

// What the manifest asks for, what each one is for, and what still works
// without it. Refusing one is a choice somebody is allowed to make, so the
// panel names the cost rather than nagging.
const PERMS: Array<{ id: string; label: string; why: string; without: string; fatal?: boolean }> = [
  {
    id: "generation",
    label: "Generation",
    why: "Runs the refine.",
    without: "Nothing is refined at all, by any path. This is the one it cannot work without.",
    fatal: true,
  },
  {
    id: "chat_mutation",
    label: "Chat mutation",
    why: "Saves the rewrite over the message.",
    without:
      "Refines still run and cost you a model call, and nothing can be written, so nothing changes.",
    fatal: true,
  },
  {
    id: "chats",
    label: "Chats",
    why: "Says which chat you are in and which card it belongs to, reads what Lumiverse remembers of it, behind {{memories}}, and reads which connection the chat is set to.",
    without:
      "It falls back to the last chat it saw a reply in, so the per-chat switch and the buttons can act on a chat you have left, the memories block is left out, and a refine goes to your default connection.",
  },
  {
    id: "characters",
    label: "Characters",
    why: "Reads the card behind {{description}} and the rest.",
    without: "Those macros come back empty and their blocks are left out. Refining carries on.",
  },
  {
    id: "world_books",
    label: "World books",
    why: "Reads the lorebook entries this chat has active, behind {{lore}}.",
    without: "That macro comes back empty and its block is left out. Refining carries on.",
  },
  {
    id: "ui_panels",
    label: "Interface panels",
    why: "The floating button.",
    without: "Everything works except the floating button, and its switch says so.",
  },
  {
    id: "interceptor",
    label: "Interceptor",
    why: "Lets Auto Refine see which connection you chat with, so The model I am chatting with really uses it. It does not read, keep or change your prompt.",
    without: "If you have not picked a model under Refine using, Auto Refine cannot see which one you chat with. It uses the chat's own connection, or your default one if the chat has none.",
  },
  {
    id: "decisions",
    label: "Decision models",
    why: "Asks the second model, through one of your Decision connections, in two-model mode.",
    without: "Two-model mode cannot ask the second model, so every reply is refined as it is with one model. Nothing else changes.",
  },
];

// What the second model checks a reply for until somebody writes their own.
// A scoring model scores whether the statement is true of the reply, and does
// not stretch a check to cover what was meant, so each one names something
// that can be seen on the page, with examples of it. A check that asks for a
// judgment, such as whether a feeling is already shown, scores less steadily
// from one reply to the next, and is left out.
//
// Each has to be false of a clean reply. A reply is refined when any check
// reaches the line, so a check that is true of nearly every reply, such as one
// about repeating a word, sends every reply through and saves nothing.
//
// Each check asks about one pattern. A check that joins two patterns with "or"
// is scored as one statement, so a reply with only one of them can score low.
//
// All but the first two match rules the reply prompts carry, with the same
// examples, so a reply the second model sends through is one the refine has a
// rule for. The negation check names both forms of it, a thing and an action,
// because one example of the first form let the second through. The last one
// asks only about a question put to the user, which the refine always trims,
// and not about an ending that points ahead, which The Finish keeps as a hook.
const JUDGE_CHECKS = [
  "`reply` uses the same phrase of three or more words twice within a few sentences.",
  "`reply` starts three or more sentences in a row with the same word.",
  "`reply` contains a stock phrase, such as \"a breath she didn't know she was holding\", \"a shiver ran down his spine\", \"her heart hammered\" or \"a smile that didn't reach his eyes\".",
  "`reply` says what someone did not do or what something was not, then what they did or what it was, as in \"it wasn't a request, it was a command\" or \"she didn't just leave, she ran\".",
  "`reply` follows an action with a comment that judges how it came out, as in \"she laughed, and it came out thin\" or \"he said it, and it sounded wrong\".",
  "`reply` has a character start an action, then take it back, as in \"reached out, then pulled back\" or \"opened her mouth, then closed it\".",
  "`reply` ends with a question to the user about what they do next, as in \"What do you do?\".",
].join("\n");

// What the second model is asked about the reply before this one, with Also
// compare with the reply before it on. Each is about repeating, with an
// example, so a reply that carries the same scene on stays under the line.
// None asks about something most good replies do, such as the same character
// speaking first, which in a scene of two is true of nearly every reply. The
// backend holds the same list for a reader whose settings do not carry it.
const BEFORE_CHECKS = [
  "`reply` has the same events happen in the same order as `previous_reply`, such as a character arriving, speaking, then turning away in both.",
  "`reply` has a character say something they already said in `previous_reply`, in the same or other words, such as a threat or a promise made again.",
  "`reply` describes the surroundings with details `previous_reply` already gave, such as the same light, smell or sound.",
  "`reply` opens the same way as `previous_reply`, such as both starting on a character's face or on the weather.",
  "`reply` ends the same way as `previous_reply`, such as both ending on a character waiting for an answer.",
].join("\n");

// The check sent with the worn-out phrases, with Also check for worn-out
// phrases on. The backend holds the same text for settings that do not carry it.
const WORN_CHECK = "`reply` contains at least one phrase listed in `worn_phrases`.";
// What Cut filler asks the Decision model about each sentence, the same text
// as the backend's. {{sentence}} is where each sentence goes.
const FILLER_CHECK =
  "This sentence from `reply` is filler: {{sentence}}\n" +
  "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw, or a line that repeats an earlier sentence in `reply`. `reply` reads the same without it.";
// What it asks about the end of a sentence, the same text as the backend's.
// {{end}} is where the end goes and {{sentence}} the whole sentence.
const FILLER_END_CHECK =
  "The end of this sentence from `reply` is filler: {{end}}\n" +
  "The whole sentence is {{sentence}}\n" +
  "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw. The sentence reads the same without its end.";

// Fresh names: the stock names it looks for when the reader has not written
// their own, the same list as the backend's. The word in brackets says what
// kind of name it is.
const NAMES_LIST = [
  "Voss (family)", "Vance (family)", "Vane (family)", "Vex (person)", "Chen (family)", "Sharma (family)", "Finch (family)", "Blackwood (family)",
  "Blackbriar (family)", "Lockwood (family)", "Kincaid (family)", "Kowalski (family)", "Vasquez (family)", "Okafor (family)", "Lindqvist (family)", "Sovalenko (family)",
  "Ogawa (family)", "Tachibana (family)", "Mori (family)", "Thorne (family)", "Vale (family)", "Valerius (man)", "Elara (woman)", "Elena (woman)",
  "Eleanor (woman)", "Elias (man)", "Elian (man)", "Elric (man)", "Aris (man)", "Aldric (man)", "Alric (man)", "Asher (man)",
  "Adrian (man)", "Julian (man)", "Damien (man)", "Seraphina (woman)", "Lyra (woman)", "Lysandra (woman)", "Morwenna (woman)", "Vesper (person)",
  "Aria (woman)", "Anya (woman)", "Luna (woman)", "Nova (woman)", "Mara (woman)", "Maren (woman)", "Maya (woman)", "Mila (woman)",
  "Clara (woman)", "Valentina (woman)", "Priya (woman)", "Beatriz (woman)", "Beatrix (woman)", "Trix (woman)", "Shiori (woman)", "Kai (person)",
  "Kael (man)", "Kaelen (person)", "Kaela (woman)", "Kalen (man)", "Kane (man)", "Kenji (man)", "Ren (person)", "Kira (woman)",
  "Raven (person)", "Kestrel (person)", "Zara (woman)", "Cassian (man)", "Caius (man)", "Kieran (man)", "Nikolai (man)", "Silas (man)",
  "Sylas (man)", "Marcus (man)", "Matteo (man)", "Zeke (man)", "Aiden (man)", "Sofia (woman)", "Sarah (woman)", "Eldoria (place)",
  "Alyria (place)", "Oakhaven (place)", "Oakwood (place)", "Whispering Woods (place)",
].join("\n");
// What Fresh names asks the Decision model about each new name, and the
// answers it may give, the same text as the backend's. {{name}} is where the
// name goes.
const NAMES_WHAT =
  "In `reply`, {{name}} is a name that has not come up before. What does it name?\n" +
  "woman: the first name of a woman.\n" +
  "man: the first name of a man.\n" +
  "person: the first name of someone whose gender `reply` does not show.\n" +
  "woman_family: a family name, used for a woman.\n" +
  "man_family: a family name, used for a man.\n" +
  "family: a family name, for someone whose gender `reply` does not show.\n" +
  "place: a place, such as a town, a kingdom, a river or a forest.\n" +
  "other: not a name here, such as a word at the start of a sentence, an animal or a thing.";
// What it asks about which naming tradition fits, the same text as the
// backend's.
const NAMES_WHERE =
  "Which naming tradition fits {{name}} in `reply`? Go by where and when the story takes place, and where this person or place comes from. For an invented world, pick the tradition that its other names sound closest to.";
// The naming traditions it may pick from, with the words sent for each, the
// same list as the backend's. The reader ticks the ones it may use.
const NAME_TRADITIONS: Array<{ id: string; label: string; what: string }> = [
  { id: "english", label: "English-speaking: Britain, the United States, Canada, Australia or New Zealand", what: "" },
  { id: "irish", label: "Irish", what: "" },
  { id: "french", label: "French", what: "" },
  { id: "german", label: "German or Austrian", what: "" },
  { id: "dutch", label: "Dutch", what: "" },
  { id: "nordic", label: "Swedish, Norwegian or Danish", what: "" },
  { id: "finnish", label: "Finnish", what: "" },
  { id: "italian", label: "Italian", what: "" },
  { id: "spanish", label: "Spanish, from Spain", what: "" },
  { id: "latin_american", label: "Latin American", what: "" },
  { id: "portuguese", label: "Portuguese or Brazilian", what: "" },
  { id: "west_slavic", label: "Polish, Czech or Slovak", what: "" },
  { id: "east_slavic", label: "Russian, Ukrainian or Belarusian", what: "" },
  { id: "south_slavic", label: "Serbian, Croatian, Bosnian, Bulgarian, Slovenian or Macedonian", what: "" },
  { id: "hungarian", label: "Hungarian", what: "" },
  { id: "romanian", label: "Romanian", what: "" },
  { id: "baltic", label: "Lithuanian, Latvian or Estonian", what: "" },
  { id: "greek", label: "Greek", what: "" },
  { id: "turkish", label: "Turkish", what: "" },
  { id: "caucasus", label: "Armenian, Georgian or Azerbaijani", what: "" },
  { id: "arabic", label: "Arabic, from North Africa or the Middle East", what: "" },
  { id: "persian", label: "Persian or Afghan", what: "" },
  { id: "hebrew", label: "Israeli", what: "" },
  { id: "south_asian", label: "Indian, Pakistani, Bangladeshi, Sri Lankan or Nepali", what: "" },
  { id: "chinese", label: "Chinese", what: "" },
  { id: "japanese", label: "Japanese", what: "" },
  { id: "korean", label: "Korean", what: "" },
  { id: "vietnamese", label: "Vietnamese", what: "" },
  { id: "filipino", label: "Filipino", what: "" },
  { id: "malay_indonesian", label: "Malaysian or Indonesian", what: "" },
  { id: "west_african", label: "West African", what: "" },
  { id: "east_african", label: "East African", what: "" },
  { id: "southern_african", label: "Southern African", what: "" },
  { id: "medieval_european", label: "Medieval European, for a story set in the Middle Ages or a world like it", what: "" },
];

// What the refine model is told before the checks in {{checks_found}}.
// {{second_model}} becomes the second model's name and {{checks_line}} the
// reader's line, filled in by the backend, which holds the same text. It calls
// the checks leads, since the second model can be wrong, and a model told to
// fix each one would change writing that was fine.
const FOUND_LEAD =
  "Another model, {{second_model}}, read this passage before you and scored it against checks the user picked. " +
  "The checks below reached the user's line of {{checks_line}}%, strongest first. " +
  "In them, \"reply\" means the passage you are rewriting. Look at these first. " +
  "Treat each one as a lead to check. If a check does not fit the passage, leave that part as it is. " +
  "Everything else in these instructions still applies.";

// What {{protect_notes}} puts in when something was hidden. The stand-ins are
// this extension's own, so nothing in a chat could describe them. The backend
// holds the same text.
const PROTECT_NOTE =
  "Parts of this passage have been replaced with tokens shaped like [[AR1]], " +
  "[[AR2]] and so on. Each stands in for formatting that has to survive the " +
  "edit exactly as it is. Copy every one into your answer unchanged and in the " +
  "same place. Do not change, split, translate or remove any of them.";

// What {{edits_format}} puts in while Answer with edits is on: how to write
// the edits. Sent with the built-in prompts, so it is written in their voice.
// The backend holds the same text.
const EDITS_FORMAT =
  "Don't write the passage out again. Send only the changes, as edits, and " +
  "they get made for you:\n\n" +
  "<EDITS>\n<edit><find>words copied from the passage</find><put>what goes " +
  "there instead</put></edit>\n</EDITS>\n\n" +
  "One <edit> per change, in the order they come in the passage. Copy <find> " +
  "straight out of the passage, down to the commas and any [[AR1]] tokens, " +
  "and give it enough words that it only turns up once. To cut something, " +
  "leave <put> empty. Two edits can't share any words. Whatever you don't " +
  "quote stays exactly as it came.\n\n" +
  "Nothing worth changing? Hand in <EDITS></EDITS> with nothing between " +
  "them. If you need to tell the user something, say it outside the tags.";

// The notes that go with an ask made again after a failure, when Send a note
// when it asks again is on. The backend holds the same texts.
const ASK_NOTE_REFUSED =
  "Your last answer declined to rewrite the passage. It is fiction from my own " +
  "story, and I asked for this edit. Please rewrite it as the instructions say, " +
  "in the format they ask for.";
const ASK_NOTE_SOFTENED =
  "Your last rewrite took out or toned down words that were in the passage. " +
  "Please keep its strong and explicit words, and keep what happens in it. " +
  "Only edit how it is written, as the instructions say.";
const ASK_NOTE_EMPTY =
  "Your last answer was empty. Please answer with the rewritten passage, in " +
  "the format the instructions ask for.";
const ASK_NOTE_BROKEN =
  "Your last rewrite came back broken. Please answer with the rewritten " +
  "passage as clean, readable prose, in the format the instructions ask for.";

const CARET_OPEN = "\u25bc";
const CARET_SHUT = "\u25b6";

// A dropdown in the box that draws its arrow. sizing is the flex size the
// dropdown would have had in its row, which the box takes instead.
function selectBox(sel: HTMLSelectElement, sizing = ""): HTMLElement {
  const box = document.createElement("span");
  box.className = "arf-selwrap";
  if (sizing) box.style.cssText = sizing;
  box.appendChild(sel);
  return box;
}
// ---- tracker shapes ----
// The same block, word for word, is in src/backend.ts and src/frontend.ts. The
// backend hides these lines from the refine model. The panel leaves the ones
// that did not change out of What changed. A test checks the two blocks match.
//
// The words a tracker labels a line with when the value is words, such as
// "Mood:" or "Location:". A line that opens with one of these and a colon is a
// tracker line, not a line of dialogue: nobody in a scene is named Mood. A
// label whose value has a number, such as "HP: 20", is matched by the status
// line pattern instead. The same list in Auto Retry, Auto Refine and Auto
// Foley.
const TRACKER_LABELS =
  'location|place|time|date|day|weather|season|mood|emotions?|feelings?|outfit|clothing|wearing|inventory|status|trust|relationship|arousal|position|thoughts?|goals?|objective|quest|condition|injur(?:y|ies)|scene|notes?|present|appearance|tracker';

// Tracker lines, the same shapes Auto Foley leaves out when it reads a reply
// aloud. Each is printed to a fixed shape, so a rewrite has nothing to do
// with it.
const TRACKER_SHAPES: RegExp[] = [
  // A tag named for a tracker, with what is in it, such as <mood>wary</mood>.
  /<(mood|status|stats|tracker|info|hud|location|time|weather|thoughts?)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
  // A tracker label and a colon, such as "Mood: Tense" or "**Location:** the mill".
  new RegExp("^[ \\t]*(?:[-*\u2022][ \\t]*)?[*_`]{0,2}\\p{Extended_Pictographic}?[ \\t]*[*_]{0,2}(?:[\\p{L}'\u2019]{1,20} )?(?:[\\p{L}'\u2019]{1,20} )?(?:" + TRACKER_LABELS + ")[*_]{0,2}[ \\t]*:.*$", "gimu"),
  // A short label and a colon, then a value with a number in it, such as "HP: 20/40".
  /^[ \t]*[-*\u2022`]?[ \t]*[\p{L}][\p{L} ]{0,24}:[ \t]*[^"\u201c\u201d\u00ab\u00bb\n]*\d[^"\u201c\u201d\u00ab\u00bb\n]*$/gmu,
  // A line that starts with an emoji, such as a location or mood marker.
  /^[ \t]*\p{Extended_Pictographic}.*$/gmu,
  // Short fields split by a pipe, such as "Day 3 | Evening".
  /^[ \t]*[^|\n.!?"\u201c\u201d]{1,30}\|[^\n.!?"\u201c\u201d]{0,160}$/gm,
  // A line with box-drawing characters, such as ║ HP: 20/40 ║.
  /^.*[\u2500-\u257f].*[\u2500-\u257f].*$/gm,
  // A bar drawn with block characters, such as ▓▓▓░░.
  /^.*[\u2588\u2593\u2592\u2591\u25a0\u25a1]{3,}.*$/gm,
  // A line that is only data in braces or square brackets.
  /^[ \t]*[{\[].*[}\]][ \t]*$/gm,
  // A change to a stat on a line of its own, such as (Affection +2).
  /^[ \t]*[(\[][^()[\]\n]{1,40}[+\-\u2212]\d+[^()[\]\n]{0,20}[)\]][ \t]*$/gm,
];
// ---- end of tracker shapes ----

const CHATS_OFF_KEY = "lv-auto-refine:chats-off:v1";
// Where the floating button was left. Kept in the browser rather than in the
// settings: a position belongs to the screen you are using, not to your
// account, and it does not belong in an export somebody might share.
const LAYOUT_KEY = "lv-auto-refine:layout:v1";
const PRESETS_KEY = "lv-auto-refine:presets:v1";
const SETUPS_KEY = "lv-auto-refine:setups:v1";

// What a model setup carries: which connection refines, how much it thinks, how
// long to wait for it, the samplers, and what that model charges. Nothing about
// the prompt, because the point of keeping them apart is being able to run the
// same prompt through a cheap model and an expensive one without editing
// anything.
//
// The prices are in for the same reason the connection is: two models charge
// two different amounts, so a setup that changed the model and left the old
// prices standing would put a figure on the panel that was never true of
// either. A setup saved before prices existed carries none, and loading it
// leaves the ones you have alone rather than zeroing them.
//
// A connection id is in here, which is the one thing a preset refuses to carry.
// The reason a preset refuses is that presets go into files people share, and
// an id from somebody else's account names nothing on yours. A setup is not
// offered as a file: it lives in this browser and in your own account, where
// the id means what it says.
const SETUP_KEYS = [
  "connectionId",
  "thinkingMode",
  "thinkingEffort",
  "timeoutSecs",
  "samplers",
  "costIn",
  "costOut",
];

// How many passes one refine walks. The backend holds the same number.
const PASSES_MOST = 6;

// What a preset carries: everything that decides how a refine reads. The rest
// stays yours whichever preset you load, which is the split that makes a preset
// worth having.
//
// Nothing from the Model tab is in here. Which model runs the refine, how much
// it thinks, how long to wait and the samplers are all properties of the
// account and the machine, not of a way of reading, and a preset that stamped
// over them would undo a model choice every time somebody tried a prompt. A
// preset can name a saved setup to load alongside it instead, which is the same
// convenience without the surprise.
const PRESET_KEYS = [
  "blocks",
  "userBlocks",
  "contextMessages",
  "maxHistoryTokens",
  "maxLoreTokens",
];

// Where the input box is, tried in this order: the first names it exactly, and
// the last names any text box on the page. Refining a draft is the one part of
// this extension that reads Lumiverse's own layout, so an update that moves
// that box breaks it until this list has a new entry.
//
// A reader can put their own selectors in front of these without waiting for a
// release, under Where the input box is on the Setup tab. These stay behind
// whatever they type, so a selector that turns out to be wrong costs nothing:
// the built-in list still answers.
// Every part another extension puts on the page: drawer tabs, floating
// widgets, pop-ups, or HTML it added. Lumiverse marks each one. Another
// extension can draw its own chat with its own input box and buttons, such as
// an agent's chat in a drawer tab, and nothing here may write into one or
// press one.
const OTHER_UI = "[data-spindle-extension-root],[data-spindle-ext],[data-spindle-modal]";

const INPUT_PICKS = [
  '[data-component="InputArea"] textarea[name="chat-message"]',
  'textarea[name="chat-message"]',
  '[data-component="InputArea"] textarea[aria-label="Message"]',
  '[data-component="InputArea"] textarea',
  "textarea",
];

// The next / swipe control on a message, which is what moves a reply on to the
// swipe sitting beside it. Several are listed for the same reason the input box
// has several: a Lumiverse build that renames one of them is still likely to be
// covered by another, and a build that renames all of them is fixed from the
// panel on the day rather than waited out.
//
// The same list Auto Retry looks under, so a selector written for one reads the
// same way in the other.
const SWIPE_PICKS = [
  // Lumiverse's own mark on its swipe arrows: the next arrow is the last
  // button in it. Its label is translated, and while a new swipe is ready or
  // still being written it says so in place of "Next swipe".
  '[data-component="SwipeControls"] button:last-of-type',
  '[aria-label="Next swipe"]',
  'button[aria-label*="next swipe" i]',
];

// The label on the swipe selector's row, which the moved-default line names.
const SWIPE_LABEL = "Your next / swipe button";
const INPUT_LABEL = "Where the input box is";

// Class and id names Lumiverse makes fresh for each build, such as
// _card_19912_336. A selector built on one stops matching after an update, so
// they are skipped when a selector is made from something held.
const UNSTABLE_NAME = /(^_)|(_[a-z0-9]{4,}_\d+$)|(_[a-z0-9]{6,}$)|([-_][a-f0-9]{6,}$)/i;
const SAFE_NAME = /^[A-Za-z_-][\w-]*$/;

// Turns the box or button someone held into a selector for it, choosing
// attributes that stay the same through an update over class names that do
// not. Null when nothing dependable is on it. The same as Auto Retry's.
function deriveSelector(start: any): string | null {
  // A text box is the thing itself. Anything else is usually pressed on an
  // icon or a span inside the control, so walk up to what behaves like a
  // button. With nothing like one near, it stays on what was pressed, rather
  // than on some box far up the page.
  let el: any = null;
  let node: any = start;
  for (let hops = 0; node && hops < 6; hops++) {
    const tag = String(node.tagName || "").toLowerCase();
    const role = node.getAttribute ? node.getAttribute("role") : null;
    if (
      tag === "textarea" || tag === "input" || node.isContentEditable === true ||
      tag === "button" || tag === "a" || role === "button"
    ) {
      el = node;
      break;
    }
    node = node.parentElement;
  }
  if (!el) el = start;
  if (!el || !el.getAttribute) return null;
  const tag = String(el.tagName || "").toLowerCase() || "*";
  const q = (v: string) =>
    '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  // A text box's name is set by the app and is the same in every language,
  // where its label is translated.
  const typed = tag === "textarea" || tag === "input" || el.isContentEditable === true;
  const attrs = typed
    ? ["name", "data-testid", "data-test-id", "data-test", "aria-label", "placeholder"]
    : ["data-testid", "data-test-id", "data-test", "data-action", "aria-label", "title", "name"];
  for (const attr of attrs) {
    const v = el.getAttribute(attr);
    if (v && String(v).trim()) return tag + "[" + attr + "=" + q(String(v).trim()) + "]";
  }
  const id = el.getAttribute("id");
  if (id && SAFE_NAME.test(id) && !UNSTABLE_NAME.test(id)) return "#" + id;
  const cls = String(el.className || "")
    .split(/\s+/)
    .filter((c) => c && SAFE_NAME.test(c) && !UNSTABLE_NAME.test(c));
  if (cls.length) return tag + "." + cls.slice(0, 2).join(".");
  return null;
}

// Splits a selector list on its top-level commas only. A comma inside brackets,
// parentheses or quotes belongs to the selector rather than separating the
// list, so :is(a, b) and [title="x, y"] survive being pasted in.
//
// The same splitter Auto Retry uses, so a selector written for one reads the
// same way in the other.
function splitSelectorList(raw: string): string[] {
  const src = String(raw == null ? "" : raw);
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  let quote = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      buf += c;
      if (c === "\\" && i + 1 < src.length) { buf += src[i + 1]; i++; continue; }
      if (c === quote) quote = "";
      continue;
    }
    if (c === "\\" && i + 1 < src.length) { buf += c + src[i + 1]; i++; continue; }
    if (c === '"' || c === "'") { quote = c; buf += c; continue; }
    if (c === "(" || c === "[" || c === "{") { depth++; buf += c; continue; }
    if (c === ")" || c === "]" || c === "}") { if (depth > 0) depth--; buf += c; continue; }
    if (c === "," && depth === 0) { out.push(buf.trim()); buf = ""; continue; }
    buf += c;
  }
  out.push(buf.trim());
  return out.filter((p) => p.length > 0);
}

// Every setting, with the value a fresh install starts on.
const CONFIG = {
  enabled: true,
  // Selectors for the chat input box, tried in the order they are written.
  // Starts holding the built-in list rather than sitting blank behind it: a box
  // showing what is actually being tried can be edited, and one showing nothing
  // has to be guessed at. Blank falls back to the built-in list, which is what
  // an install from before this existed carries.
  inputSelector: INPUT_PICKS.join(", "),
  // The automatic pass is off until asked for. This rewrites saved messages
  // with a model, which is not something to start doing to somebody's chat
  // because they installed an extension.
  refineOn: false,
  refineAgain: false,
  // The greeting is written by the card's author, so it is left alone unless
  // the reader turns this on.
  refineGreeting: false,
  connectionId: "",
  thinkingMode: "off",
  // Low, which is enough for a rewrite. A higher level takes longer and
  // rarely changes the result.
  thinkingEffort: "low",
  // Four minutes, which is the slow end rather than the usual one. A fast model
  // answers in seconds and never reaches this, so the only thing the number
  // decides is how long somebody waits before being told a refine that was
  // never coming back has been given up on.
  //
  // It was 90 seconds, which is under what two of the four built-in prompts ask
  // for: a reasoning model on a high effort level can think for minutes before
  // it writes a character, and a local model can spend that long loading before
  // it starts. Both were cut off mid-thought by their own default.
  timeoutSecs: 240,
  // Fit the wait to the model: the wait above is stretched for a model on
  // your own computer or network, and for more thinking. Off, it is used as
  // it is.
  waitFit: true,
  // What a million tokens costs, in and out. Nobody's prices are known here, so
  // 0 means the reader has not said and no cost is worked out.
  costIn: 0,
  costOut: 0,
  maxGrowthPct: 60,
  minShrinkPct: 40,
  // The rewrite as a swipe beside the reply rather than over it. Off by
  // default: it changes what the chat holds rather than only what it says, and
  // a reader who has not asked for that should not find their swipe count
  // going up on every reply.
  asSwipe: false,
  // The arrows on a message, which are what moves a reply on to the swipe the
  // refine went into. Held as a setting rather than written into the code for
  // the same reason the input box selectors are: the day a Lumiverse update
  // renames them, the refine goes in as a swipe nobody is shown, and without a
  // box to correct it the only way out is a release of this.
  swipeSelector: SWIPE_PICKS.join(", "),
  // Word swaps: words and phrases replaced in each reply with no model call.
  // Off by default, with an empty list. Each swap is what to find, one per
  // line, what to put instead, one choice per line, and whether a chat keeps
  // the same pick.
  swapOn: false,
  // Ask before swapping: a reply's swaps wait for a yes. Off by default.
  swapAsk: false,
  // The most of a reply, in percent, that swaps taking out a whole sentence
  // or its end may remove. 30 by default. A reply is never emptied.
  swapCutMax: 30,
  swaps: [] as Swap[],
  // Cut filler: the Decision model is asked about each sentence of a new
  // reply, and the ones it is sure enough are filler are taken out. Off by
  // default.
  fillerOn: false,
  // Ask before cutting: the cuts wait for a yes. Off by default.
  fillerAsk: false,
  // How sure the Decision model must be, in percent.
  fillerOver: 70,
  // Sentences with dialogue are not asked about. On by default.
  fillerTalk: true,
  // The most of a reply, in percent, it may take out.
  fillerCutMax: 30,
  // What it asks about each sentence.
  fillerCheck: FILLER_CHECK,
  // The end of a sentence is asked about too, and can go on its own.
  fillerEnds: true,
  // How sure the Decision model must be, in percent, for an end to go.
  fillerEndOver: 60,
  // What it asks about the end of a sentence.
  fillerEndCheck: FILLER_END_CHECK,
  // Fresh names: a stock name that a reply gives someone or somewhere new is
  // changed to a real name that fits. Off by default.
  namesOn: false,
  // How each name is worked out: "free" asks no model, "hybrid" asks the
  // Decision model only what the code could not tell, "model" asks about
  // every new name.
  namesBy: "hybrid",
  // The stock names, one per line.
  namesList: NAMES_LIST,
  // What it asks about each name, and about the naming tradition.
  namesWhat: NAMES_WHAT,
  namesWhere: NAMES_WHERE,
  // The naming traditions it may pick from, by id. One missing is ticked.
  namesFrom: {} as Record<string, boolean>,
  // Phrases this chat has worn out. Off by default, since it reads the chat's
  // replies. The list goes wherever a block holds {{overused}}.
  wornOn: false,
  wornBack: 60,
  wornLeast: 3,
  // One phrase per line, left alone. A repeated line can be the point.
  wornFine: [] as string[],
  // One pass or several. One is a single model call per refine.
  passMode: "one",
  // One saved preset name per line, run top to bottom, each pass handed what the
  // one before it wrote. Names rather than copies of the blocks, so editing a
  // preset changes the pass that uses it.
  passNames: [] as string[],
  // The same for your own messages, each pass run with that preset's prompt
  // for your messages. Empty runs your messages once, with their own prompt.
  passNamesYours: [] as string[],
  // With several passes, whether a pass whose preset names a model setup runs
  // on that setup. Off, every pass runs on the Model tab's settings.
  passOwnModel: false,
  keepOriginal: true,
  keepPutBack: false,
  confirmBeforeSave: false,
  toast: false,
  // A sound when a refine finishes, off until asked for. An extension that starts
  // making noise because it was installed is an extension people uninstall.
  soundOn: false,
  // Empty means the built-in two-note blip, which is synthesized rather than
  // built in so there is no audio file in the repository. A reader's own sound
  // is held as a data URL, which is why it is capped.
  soundUrl: "",
  soundVolume: 60,
  // The floating button: one tap to refine the latest reply without opening the
  // drawer. Needs the ui_panels permission, and says so if it is missing.
  widgetOn: false,
  eyeStill: false,
  // Nothing of Auto Refine's moves or fades. A device set to reduce motion
  // gets the same without this.
  reduceMotion: false,
  // A faint pattern drawn behind the panel, in the theme's own color. Empty
  // is plain.
  panelPattern: "",
  // How solid the cards and the tab strip are over a pattern, from 0 to 100.
  // Partly see-through by default, so the pattern shows behind them. Auto
  // Retry has the same setting, with the same default.
  boxSolid: 60,
  // Colors for cut and added words in a before and after, as #rrggbb. Empty
  // uses the theme's danger and success colors.
  cutColor: "",
  addColor: "",
  // The card that comes up on the page when a refine finishes, with the before,
  // the after and the way back on it. On by default, because a refine changes
  // writing somebody was reading, and the change should be visible without
  // opening a tab to find it.
  popup: true,
  // How big the floating button is, across. The same default and the same 28
  // to 96 range as Auto Retry's floating button, so the two sit at matching
  // sizes when somebody runs both.
  widgetSize: 44,
  // Markup, code and the model's own thinking are lifted out of a message
  // before it is sent and put back afterwards. On by default: a rewrite that
  // eats a color tag is the most common way this kind of extension ruins
  // somebody's reply, and they only notice three messages later.
  protectOn: true,
  protectThinking: true,
  // Plain <i> and <b> with no attributes on them. Off by default: they wrap
  // words in the middle of a sentence, and hiding those hands the model a
  // sentence with holes in it.
  protectInline: false,
  // Take the refiner's own working out of its answer. Separate from the one
  // above, which is about working already in the passage.
  stripAnswerThinking: true,
  // Patterns of the reader's own, added to the built-in ones, and patterns that
  // keep a region visible even when a built-in matched it.
  shieldAdd: "",
  shieldKeep: "",
  // Names the reader adds, one per line, on top of the built-in set.
  thinkTags: "",
  // The checks on what an answer says. All on, because each is a shape that was
  // going to be written into somebody's chat.
  guardRefusal: true,
  // A reply that is the model refusing is left for a retry rather than paid
  // for. On by default.
  skipRefusals: true,
  guardPreamble: true,
  guardSoften: true,
  // Off by default: cutting a sentence that held an *action* also trips it.
  guardStars: false,
  // A rewrite that came back garbled, stuck in a loop, or running into the
  // prompt's own format. On, since none of these is ever worth saving.
  guardBroken: true,
  softenPct: 60,
  softenWords: "",
  softenSwaps: "",
  // Extra asks after a failed check. None by default: somebody who never opened
  // this has not agreed to pay for three refines where they asked for one.
  retryRefine: 0,
  askNote: false,
  askNoteRole: "user",
  askNoteRefused: ASK_NOTE_REFUSED,
  askNoteSoftened: ASK_NOTE_SOFTENED,
  askNoteEmpty: ASK_NOTE_EMPTY,
  askNoteBroken: ASK_NOTE_BROKEN,
  // A second connection, asked when the rewrite is refused, empty or cut off.
  // Off by default: it is one more call to pay for. Empty is the connection
  // the chat's replies use, the same as for Refine using.
  backupOn: false,
  backupConnection: "",
  // Write several rewrites at the same time and use the first that passes every
  // check. Off by default: each one is a whole call to pay for.
  refineAtOnce: false,
  refineAtOnceCount: 2,
  // What the panel offers to refine: replies, your own messages, or both. The
  // side you do not use is hidden everywhere, prompt included.
  refineSide: "both",
  // How many times to wait out a provider that would not take the call. On,
  // unlike the retry above, because nothing was spent on a call that was
  // refused: a free tier meters per minute and a local server answers 503 while
  // it loads, and both clear on their own.
  rateWaits: 2,
  // Seconds between one automatic refine and the next, or 0 for none. A reply
  // that lands inside the gap waits for it rather than being skipped, so a
  // provider that meters calls per minute is not asked twice in one breath.
  refineGap: 0,
  // One model refines every reply. Two has a small scoring model read a
  // reply first and say whether it needs a refine, so the refine model runs on
  // the replies that do. Off until asked for.
  judgeMode: "one",
  // The Decision connection the second model and Cut filler are asked
  // through. Empty uses your default Decision connection in Lumiverse.
  judgeConnection: "",
  // One statement a line. The second model gives the chance each is true of `reply`.
  judgeChecks: JUDGE_CHECKS,
  // A check at or above this percentage is a reply worth refining.
  judgeOver: 30,
  // With worn phrases on, the second model is also asked whether the reply uses one.
  judgeWorn: true,
  // The reply before this one goes to the second model too, and it is asked
  // whether this reply repeats it.
  judgeBefore: false,
  judgeBeforeChecks: BEFORE_CHECKS,
  judgeWornCheck: WORN_CHECK,
  judgeFoundLead: FOUND_LEAD,
  protectNote: PROTECT_NOTE,
  // The second model reads the reply before a refine started with a button as well as on
  // the automatic pass. Off, pressing refine goes straight to the refine model.
  judgeByHand: false,
  // The second model reads the rewrite as well, and a check still at or over the line gets
  // the reply one more refine. Off, the rewrite is saved as it comes.
  judgeAfter: false,
  // Asking for the rewrite inside <REFINED> tags rather than on its own. A
  // model that cannot help adding a sentence of its own still puts the rewrite
  // between the tags, and taking what is between them is exact.
  wrapOutput: true,
  // An answer with no tags, when the prompt asks for them, is thrown away
  // rather than saved whole.
  requireTags: true,
  // The model answers with edits instead of the whole passage, and the code
  // makes them, so what it did not quote stays as it was. Off, it writes the
  // whole passage out again.
  answerEdits: false,
  // How An instruction for this refine is sent. "block" puts it in
  // {{instruction}}, in the This Time block of the built-in prompts. A role
  // sends it as a message of its own, with that role, at instructionPlace.
  instructionRole: "block",
  instructionPlace: "end",
  // What {{edits_format}} tells the model about writing the edits.
  editsFormat: EDITS_FORMAT,
  // Streaming the refine so the panel can show it arriving. The answer is the
  // same either way; this only decides whether you can watch it.
  streamProgress: true,
  // Rows in the chat input's Extras menu. Off until asked for, because they
  // add to the page, and a fresh install should not change the chat.
  //
  // Refining what you are about to send, from the input bar, before it is sent.
  // Off by default: it edits the box you are typing in, which is not something
  // to start doing unasked.
  inputRefine: false,
  // A button in the row of chat controls above the input box, in the slot
  // Lumiverse leaves there for extensions. One tap refines the latest reply.
  // Off by default, like every other way in that draws on somebody's chat.
  barButton: false,
  // A button under each message, in the slot at the end of it. One tap refines
  // that message, which is the only way to refine one that is not the latest
  // without selecting the whole of it first. Off by default for the same
  // reason as the rest.
  messageButton: false,
  // Holding message text selects it, with Auto Refine's own bar by the
  // selection. Off by default, since it stands in for Lumiverse's own menu.
  freeSelect: false,
  // How many messages of the chat history go in the prompt. A rewrite that cannot see
  // what just happened flattens a scene into general prose, which is the
  // failure people blame on the model.
  contextMessages: 4,
  // Whether each line of the chat history is labeled with who said it. On, because
  // the chat history goes out as one flat string and the labels are the only thing
  // telling two voices apart in it. Off for a chat whose messages already carry
  // names, where labeling them again says everything twice.
  nameSpeakers: true,
  // Budgets in tokens, which is the unit a context window is measured in.
  // Whole entries and whole messages are kept or dropped: half a lorebook entry
  // is worse than one fewer of them.
  maxLoreTokens: 2500,
  maxHistoryTokens: 4500,
  // The most of the reply's thinking that {{reply_thinking}} sends. Its end is
  // kept, since that is where the model settled what to write. 0 sends all of
  // it.
  maxThinkingTokens: 3000,
  // Each lorebook entry in {{lore}} starts with its name.
  loreNames: true,
  // Patterns, one per line, for what to take out of each earlier message
  // before it goes into {{history}}. Empty takes nothing out.
  historyCut: "",
  // Which tab the panel opens on, remembered so it comes back where you left it.
  tab: "prompt",
  // How a before and an after are drawn. Off puts one text on the screen with
  // the changes colored where they happened, which is the shorter read when a
  // rewrite moved a word here and there. On puts the two in their own columns,
  // which is the easier read when whole sentences were replaced and the marked
  // version is more color than text. Remembered, so the one you prefer is the
  // one every card comes back on.
  sideBySide: false,
  // What each of the three carries. Empty means everything, which is what a
  // fresh install wants and what somebody who never opens these expects.
  exportParts: {} as Record<string, boolean>,
  importParts: {} as Record<string, boolean>,
  resetParts: {} as Record<string, boolean>,
  debugParts: {} as Record<string, boolean>,
  logShow: {} as Record<string, boolean>,
  // The prompt layout. Empty means the default order below, so a fresh install
  // does not carry a copy of it around and a later change to the default
  // reaches anybody who never edited theirs.
  blocks: [] as Block[],
  // The prompt used when the message being refined is one of yours. Empty means
  // you have not written one and the reply prompt is used instead.
  userBlocks: [] as Block[],
  // The built-in prompts as they were when you last took one, so a change to them
  // can be mentioned once. Empty means nothing to say: a fresh install is
  // already on the current ones, and an install from before this existed is not
  // worth a notice about a change nobody can point at.
  builtInSeen: "",
  // Which set of moved defaults this reader has already been told about. Its
  // own stamp rather than the prompts one, so saying got it to a line about a
  // setting never marks the built-in prompts as seen too.
  movedSeen: "",
  // Which preset the picker on the Prompt tab is naming.
  //
  // A setting rather than a variable held in memory. Lumiverse takes this panel
  // down and builds it again on its own terms: changing drawer tab does it, and
  // so does leaving it alone for long enough. A picker that lived only in
  // memory came back empty every time, and the lock that reads it came off with
  // it, so the boxes went back to taking typing over a prompt that cannot be
  // written over. What the picker names is part of where you were, so it is
  // kept the way everything else on the panel is.
  presetPick: "",
  // The same for the prompt for your own messages. Each list keeps its own,
  // because a built-in prompt is written for one list: one name for both was
  // wiped by switching lists, and the list you came back to lost its lock.
  presetPickYours: "",
  // Which blocks are folded shut on the Prompt tab, as "blocks:id" or
  // "userBlocks:id". A folded block draws its name and its switch and nothing
  // else, so a prompt of twenty is a list you can see at once rather than
  // twenty text boxes to scroll past.
  //
  // Kept out of the blocks themselves on purpose. This is where you were
  // looking, not part of the request, and a preset that carried it would fold
  // somebody's prompt shut for them when they loaded it.
  blocksShut: [] as string[],
  // Sampler values for the refine call. Empty means the connection's preset
  // decides, which is the right default: somebody who tuned a preset should not
  // have it overridden by an extension.
  samplers: {} as Record<string, any>,
};

// The macros a block can carry. Ours are answered here; the rest are handed to
// Lumiverse, which already resolves them for every other prompt it builds.
const MACROS: Array<{ tag: string; what: string; ours: boolean }> = [
  { tag: "{{message}}", what: "The turn being refined. Every prompt needs this one.", ours: true },
  { tag: "{{history}}", what: "The messages leading up to it, as many as Context says. A message hidden from the prompt is left out.", ours: true },
  { tag: "{{lore}}", what: "The lorebook entries this chat has active.", ours: true },
  {
    tag: "{{memories}}",
    what: "What Lumiverse remembers of this chat from further back than the chat history. Empty where memory is off for the chat, or where the Chats permission is not granted.",
    ours: true,
  },
  {
    tag: "{{overused}}",
    what:
      "The phrases the replies in this chat keep reaching for, one per line with " +
      "how many replies carried each, so a line reads \"shiver ran down " +
      "(4 replies)\". Counted across replies rather than within " +
      "one, so a phrase used five times in a single reply is that reply's choice " +
      "and is not here. Dialogue is left out, since a character repeating " +
      "themselves is characterization. Empty unless Find phrases this chat has " +
      "worn out is on, on the Guardrails tab.",
    ours: true,
  },
  {
    tag: "{{checks_found}}",
    what:
      "Only with two models, when the second model read the reply and picked it out for a " +
      "refine. The checks that reached your line, strongest first, one per line " +
      "with the score, so a line reads \"- reply repeats itself. (91%)\". " +
      "They come after the lead-in in What the refine model is told about the checks, on the " +
      "Model tab, where you can read and change it. Only checks at or over your line are listed. Empty on " +
      "every other refine, which leaves the block carrying it out of the prompt.",
    ours: true,
  },
  {
    tag: "{{reply_thinking}}",
    what:
      "Only for a reply. What the model thought before it wrote the reply: the " +
      "thinking Lumiverse shows with the reply, or the thinking written at the " +
      "start of the reply itself. Cut to its end at Most tokens of the reply's " +
      "thinking, on the Context tab. A block holding this is left out when the reply has none. Some " +
      "providers decline a request that carries another model's thinking.",
    ours: true,
  },
  {
    tag: "{{instruction}}",
    what:
      "What you typed in An instruction for this refine, under the refine buttons, such as \"keep only the first paragraph\". " +
      "Only on a refine you start with a button. A block with this in it is left out when the box " +
      "is empty, and the automatic pass never fills it.",
    ours: true,
  },
  {
    tag: "{{edits_format}}",
    what:
      "Only while Answer with edits is on, on the Guardrails tab. Puts in the text in How the model is told to write " +
      "its edits, where you can read and change it. A block with this in it is left out while the switch is off. " +
      "While it is sent, a block that asks for <REFINED> tags is left out.",
    ours: true,
  },
  {
    tag: "{{whole_reply}}",
    what:
      "Only when you refined part of a reply rather than the whole of it. The " +
      "reply as it stands, with the part being rewritten wrapped in <<< and >>>, " +
      "so the model can see what surrounds the piece it was handed. Empty on an " +
      "ordinary refine, which leaves the block carrying it out of the prompt.",
    ours: true,
  },
  {
    tag: "{{protect_notes}}",
    what:
      "Only when protection is on and it found something. Puts in the text in What the model is " +
      "told about the stand-ins, on the Guardrails tab, where you can read and change it. The stand-ins " +
      "are this extension's own, and nothing in your chat could describe them.",
    ours: true,
  },
  { tag: "{{description}}", what: "The character card's description.", ours: false },
  { tag: "{{personality}}", what: "The card's personality.", ours: false },
  { tag: "{{scenario}}", what: "The card's scenario.", ours: false },
  { tag: "{{persona}}", what: "Your persona for this chat.", ours: false },
  { tag: "{{char}}", what: "The character's name.", ours: false },
  {
    tag: "{{charGroupFocused}}",
    what: "In a group chat, the name of the character in focus, which is the one this turn belongs to.",
    ours: false,
  },
  {
    tag: "{{charGroupFocusedDescription}}",
    what: "In a group chat, the description of the character this turn belongs to. Here it is the same as {{description}}, which follows that character too.",
    ours: false,
  },
  {
    tag: "{{charGroupFocusedPersonality}}",
    what: "In a group chat, the personality of the character this turn belongs to. Here it is the same as {{personality}}, which follows that character too.",
    ours: false,
  },
  { tag: "{{user}}", what: "Your name.", ours: false },
];

type Block = { id: string; name: string; on: boolean; role: string; text: string };

const TURN_MACRO = "{{message}}";
// What the reader typed for one refine started by hand.
const INSTRUCTION_MACRO = "{{instruction}}";
// The longest instruction the box takes, the same as the backend's
// INSTRUCTION_MAX. It is one request for one refine.
const INSTRUCTION_MAX = 2000;
// Every kind of Log line, each of which can be hidden, for a Log that is
// busy with one of them. Every call to log names one. Hidden lines are still
// kept, so a problem report has them all.
type LogKind = "refine" | "left" | "judge" | "found" | "recheck" | "answer" | "setup" | "problem";
const LOG_KINDS: Array<{ id: LogKind; label: string; what: string }> = [
  { id: "refine", label: "Refines starting and finishing", what: "Refines, runs through the chat, waits, and retries after a failed check." },
  { id: "left", label: "Replies left alone", what: "A reply or draft that was not changed, and why." },
  { id: "judge", label: "What the second model decided", what: "One line for each reply the second model reads." },
  { id: "found", label: "What the second model sent on", what: "What the second model found, sent to the refine model." },
  { id: "recheck", label: "The second model reading a rewrite", what: "Whether a rewrite needs a second refine." },
  { id: "answer", label: "Your answers and put-backs", what: "A refine waiting for you, accepted or turned down, and a reply put back." },
  { id: "setup", label: "Settings, presets and model setups", what: "Settings, presets or model setups loaded, put back, or moved to and from your account." },
  { id: "problem", label: "Problems and warnings", what: "Something that could not be done, such as a window that would not open." },
];
// The time on the reader's own clock, with the zone, so a time in a report
// matches what the person saw and can be turned into anyone else's time.
function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const zone = "UTC" + (off >= 0 ? "+" : "-") + Math.floor(Math.abs(off) / 60) + (Math.abs(off) % 60 ? ":" + p(Math.abs(off) % 60) : "");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) + " (" + zone + ")";
}

// A setting's value as a problem report shows it. A report should be safe to
// paste where anyone can read it, so writing of the reader's own shows only
// as its length, and an address shows only whether it is set.
const REPORT_WITHHELD = new Set(["soundUrl"]);
// Text that is a setting rather than writing, shown in full.
const REPORT_SHOWN = new Set(["inputSelector", "swipeSelector", "thinkTags", "cutColor", "addColor"]);
function reportValue(key: string, v: any): string {
  if (REPORT_WITHHELD.has(key)) return String(v == null ? "" : v).trim() ? "set" : "empty";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (typeof v === "string") {
    // Said in a word, which reads more plainly than a pair of quote marks.
    if (v === "") return "empty";
    if (REPORT_SHOWN.has(key) || /^[A-Za-z0-9_.:~\/#-]{0,48}$/.test(v)) return JSON.stringify(v);
    return "text, " + v.length + " characters";
  }
  if (Array.isArray(v)) return v.length === 0 ? "empty" : v.length + (v.length === 1 ? " item" : " items");
  if (v && typeof v === "object") {
    const vals = Object.keys(v).map((k) => v[k]);
    if (vals.every((x) => typeof x === "boolean" || typeof x === "number")) return JSON.stringify(v);
    return vals.length + (vals.length === 1 ? " entry" : " entries");
  }
  return String(v);
}

// The tag a prompt puts the model's working in. What is inside it is streamed
// back to the panel while the refine runs and never reaches the story, so a
// prompt that does not ask for it has nothing to show while it writes.
const NOTES_TAG = /<\s*refine_notes\s*>/i;

// ---- the prompts that come with it ----
// One question, four answers. A judge for a reply and a line judge for what
// you wrote yourself, and on each of those two sides one for a model that
// reasons and one for a model that does not. The question is which model you
// are running, and nothing else.
//
// One name for each job, with the two that need a reasoning model saying so in
// the name rather than leaving somebody to find out by getting a worse rewrite.
//
// The name says the job, because the job is the thing anybody is choosing here.
// Each description says what will run it.
//
// A model that reasons is given the standard and left to apply it. A model that
// does not is given the list, because it will match a list and will not derive
// one. That is the whole of the difference between the two on a side.
//
// All four hold a change to a line the model could quote as breaking a rule. A
// model that has to point at the line it wants to change leaves alone the lines
// it cannot point at, which is what stops a refine rewriting a passage that was
// already fine. The two for a model that reasons score each area out of 100 in
// the notes, before the rewrite, so the panel shows it, and only areas under 85
// are touched. The two for a model that does not reason get the same limit as a
// plain rule and write nothing but the rewrite. That model writes its answer
// once, from start to end, with no step before it and no step after. So their
// wording never asks it to score, check or look again: an instruction for a
// step it has no place to take is ignored, or answered in the output.

// The pages of setting that hold still for a whole chat: who the story follows,
// who is writing it with you, and what is true in its world. They sit above the
// ones that change every turn.
const SCENE_BLOCKS: Block[] = [
  {
    id: "character",
    name: "Cast Sheet",
    on: true,
    role: "system",
    text: "<cast_sheet>\n{{description}}\n</cast_sheet>",
  },
  {
    id: "persona",
    name: "Player Sheet",
    on: true,
    role: "system",
    text: "<player_sheet>\n{{persona}}\n</player_sheet>",
  },
  {
    id: "lore",
    name: "World Facts",
    on: true,
    role: "system",
    text: "<world_facts>\n{{lore}}\n</world_facts>",
  },
];

// What Lumiverse remembers of the chat from before the chat history. Below the three
// above it because it is not settled the way a card is: it grows as the chat
// does, so a provider reusing the front of the prompt keeps the rules and the
// setting either way.
//
// Sent as its own block so somebody whose chats have no memory, or who has not
// granted the permission, is not carrying a heading for it: a block whose
// macros all come back empty is left out, tags and all.
//
// Off in every built-in prompt. It is the one block whose size nobody here can
// see: the others are the card, persona and fixed chat history, and this one is
// however many pieces the reader's chat memory setting retrieves, on every
// single refine. A reader who wants it switches it on knowing what their own
// memory settings are; a reader who never opens this card is not paying for it.
const MEMORY_BLOCK: Block = {
  id: "memory",
  name: "Memories",
  on: false,
  role: "system",
  text: "<memories>\n{{memories}}\n</memories>",
};

// The phrases this chat keeps reaching for. On in every built-in prompt, and that
// costs nothing: the macro is empty until Find phrases this chat has worn out is
// switched on, and a block whose macros came back empty is left out, tags and
// all. Sending it off instead would mean switching the setting on did nothing
// anybody could see until they also found this block and switched it on too.
//
// The tag says where the list came from, which is the part a model can act on. A
// phrase it has reached for eleven times is a different instruction from a phrase
// somebody put on a list.
const WORN_BLOCK: Block = {
  id: "worn",
  name: "Worn Out",
  on: true,
  role: "system",
  text: "<worn_out>\n{{overused}}\n</worn_out>",
};

// What the checks found in the reply, with two models on. Off in both built-in
// prompts for replies, and in neither prompt for your own messages, since the
// second model never reads those. The macro brings its own lead-in, which says
// the checks are leads to check, so the block is the tag and nothing else and
// is left out whenever nothing was found.
//
// The id is the one it had when it was named for Jev, so a fold or a switch
// saved against it still finds it.
const JEV_FOUND_BLOCK: Block = {
  id: "jevfound",
  name: "Checks Found",
  on: false,
  role: "system",
  text: "<checks_found>\n{{checks_found}}\n</checks_found>",
};

// What surrounds the part being rewritten, and only when part of a reply is what
// was asked for. Empty on every ordinary refine, so the block leaves the prompt.
//
// Without this a selection is handed over as a fragment with nothing around it:
// a sentence about a handle, with no idea whose hand or which door. It goes
// directly above the passage, which is where the thing it describes sits.
const AROUND_BLOCK: Block = {
  id: "around",
  name: "Reply Around It",
  on: true,
  role: "system",
  text:
    "<reply_around_it>\n" +
    "{{whole_reply}}\n" +
    "</reply_around_it>",
};

// What the model thought before it wrote the reply, so the refine knows what
// the reply was going for. Off in both built-in prompts for replies, and not in
// the ones for your own messages, which have none. Off because it can be long,
// it is paid for on every refine, and some providers decline a request that
// carries another model's thinking, as "reasoning_extraction". A block holding
// it is left out whole when the reply has none.
//
// The words before it say what it is for, and that none of it goes in the
// answer.
const THOUGHT_BLOCK: Block = {
  id: "replythinking",
  name: "Writers Plan",
  on: false,
  role: "system",
  text:
    "<writers_plan>\n" +
    "This is what the writer worked out before writing the passage. It's here " +
    "so you know what they were going for. It isn't part of the passage, so " +
    "none of it goes in your answer.\n\n" +
    "{{reply_thinking}}\n" +
    "</writers_plan>",
};

// The pages before this one. Redrawn every single turn, so it goes as late as it
// can and still be read as setting.
const RECENT_BLOCK: Block = {
  id: "history",
  name: "Earlier Turns",
  on: true,
  role: "system",
  text: "<earlier_turns>\n{{history}}\n</earlier_turns>",
};

const TURN_BLOCK: Block = {
  id: "turn",
  name: "Passage",
  on: true,
  role: "user",
  text: "<passage>\n{{message}}\n</passage>",
};

// The reader's instruction for one refine started by hand, typed in the box
// under the refine buttons. Under the passage, since a rule read after the
// passage is followed more closely, and above the answer's shape, which stays
// last. Sent as the user, like the passage it is about.
//
// The words around the macro say how to take it: this once, over the rules,
// and never over the paragraph about adults or the shape of the answer. With
// no instruction the whole block is left out, words and all.
const ONCE_BLOCK: Block = {
  id: "instruction",
  name: "This Time",
  on: true,
  role: "user",
  text:
    "<this_time>\n" +
    "The user wants one thing done to this passage, and only on this pass. " +
    "Do it, even if that means touching lines that didn't cost a point. " +
    "Where it fights a rule above, it wins this time. Two things it can't " +
    "touch: sex scenes stay between adults, and you still hand it in the " +
    "way the hand-in block shows.\n\n" +
    "{{instruction}}\n" +
    "</this_time>",
};

// The shape of the answer, drawn out as a template. A model matching a shape it
// can see keeps to it far more reliably than one working from a sentence about
// the shape, and the tags are the only part of this prompt that has to come
// back exactly right.
//
// No notes here. This one is for a model that does not reason, which hands
// back the rewrite and nothing else.
//
// Shouted, and read back case-insensitively so a prompt written in lower case
// still works.
// Last in every built-in prompt, under the passage, and sent as you rather than
// as the system.
//
// A rule about the shape of an answer is followed most closely when it is the
// last thing read: put it at the top and a model has the whole prompt between it
// and the answer, and some will hand back a rewrite with the tags missing or
// wrapped around something else. It is also the one rule the reader cannot work
// around, since a rewrite that loses the tags is dropped.
//
// The role is yours because it is your instruction to the model rather than the
// setup's, and it sits beside the passage in the same message that way.
const HOW_TO_ANSWER: Block = {
  id: "answer",
  name: "Hand It In",
  on: true,
  role: "user",
  text:
    "<hand_it_in>\n" +
    "Hand it in like this:\n\n" +
    "<REFINED>\nthe passage, rewritten\n</REFINED>\n\n" +
    "Only what's between those two tags gets saved, so both go in every " +
    "time. Inside them, just the passage, the way a reader would see it.\n\n" +
    "If you need to tell the user something, like why you handed it back " +
    "untouched, say it outside the tags. It reaches them and never the story.\n\n" +
    "Before you close the tags, hold yours up against theirs. Everything " +
    "that happened in theirs still happens, said or done by the same " +
    "person, and yours is no longer than theirs." +
    "\n</hand_it_in>",
};

// The reasoning version. A scorecard goes in a tag of its own, ahead of the
// rewrite, and that tag sits outside <REFINED> so none of it can reach the
// story. It comes back to the panel and is shown beside the refine, which is
// what makes asking for it worth the tokens: a scorecard nobody reads is only
// a bill.
//
// The scorecard goes first, in the notes, so the scores are written before the
// rewrite is. A model that writes the rewrite first and scores it after is
// grading its own work rather than deciding what to change.
//
// It asks for the scorecard and one line about what is changing, and for
// nothing else. It never asks the model to write out its reasoning or its
// thinking: some providers decline a request that does, as
// "reasoning_extraction", and the call is still paid for. A short account of
// what was changed is allowed, and that is all this is.
const THINKS_ANSWER: Block = {
  id: "answer",
  name: "Hand It In",
  on: true,
  role: "user",
  text:
    "<hand_it_in>\n" +
    "Hand it in like this, in this order:\n\n" +
    "<REFINE_NOTES>\nOne line per area, in the order the rules list them:\n" +
    "Area: score. \"the worst line, quoted\"\nThen one line saying which " +
    "areas scored under 85, and what you're changing in each.\n" +
    "</REFINE_NOTES>\n<REFINED>\nthe passage, rewritten\n</REFINED>\n\n" +
    "<REFINE_NOTES> holds the scorecard and that last line. Keep it to " +
    "those, and don't open any other tag.\n\n" +
    "None of it goes into the story, so it can't hurt the rewrite.\n\n" +
    "Only what's between <REFINED> and </REFINED> gets saved. Inside them, " +
    "just the passage, the way a reader would see it. Your reasons are " +
    "already on the scorecard." +
    "\n</hand_it_in>",
};

// The request for edits, sent in place of Hand It In while Answer with edits
// is on. The words are the reader's, in How the model is told to write its
// edits on the Guardrails tab, so this block is the macro in a tag. While the
// switch is off the backend leaves it out, and while it is sent the backend
// leaves out Hand It In, so the model is never asked for both.
const HOW_TO_EDIT: Block = {
  id: "edits",
  name: "Hand In Edits",
  on: true,
  role: "user",
  text: "<hand_in_edits>\n{{edits_format}}\n</hand_in_edits>",
};

// The same for a model that reasons. The scorecard still goes first, in
// <REFINE_NOTES>, so the scores decide which edits there are.
const THINKS_EDITS: Block = {
  id: "edits",
  name: "Hand In Edits",
  on: true,
  role: "user",
  text:
    "<hand_in_edits>\n" +
    "Hand it in like this, in this order:\n\n" +
    "<REFINE_NOTES>\nOne line per area, in the order the rules list them:\n" +
    "Area: score. \"the worst line, quoted\"\nThen one line saying which " +
    "areas scored under 85, and what you're changing in each.\n" +
    "</REFINE_NOTES>\n<EDITS>\nthe edits, written the way the next part shows\n</EDITS>\n\n" +
    "<REFINE_NOTES> holds the scorecard and that last line. Keep it to " +
    "those. None of it goes into the story.\n\n" +
    "{{edits_format}}" +
    "\n</hand_in_edits>",
};

// The note about the tokens standing in for protected formatting. It has a
// tag of its own, like every other macro in the list.
//
// It needs a block of its own to carry a tag rather than a line of its own. A
// block whose content comes out as nothing but tags is dropped whole, and this
// macro is empty on any refine where nothing needed protecting, which is most
// of them. Left inside Hand It In, that check could never fire, because that
// block always has prose in it: the tag pair would be sent empty every time.
//
// Last, under Hand It In, which is where the macro already sat. So what a
// model is sent is what it was sent before, with the tag around it.
const PROTECT_BLOCK: Block = {
  id: "protect",
  name: "Protected Formatting",
  on: true,
  role: "user",
  text: "<protected_formatting>\n{{protect_notes}}\n</protected_formatting>",
};

// The phrase list, the same in both lengths. These turn up in machine-written
// fiction several times a session and in published fiction almost never.
const PHRASES =
  // Grouped by kind, with a few examples each. A model reads a group as a
  // pattern and catches the ones not listed; a list of every filling is longer
  // and catches nothing more.
  "- the held breath family: a breath they didn't know they were holding, a breath that hitches or catches\n" +
  "- bodies on autopilot: a shiver down a spine, a hammering heart, a racing pulse, a dropping stomach, blood running cold, a lump in the throat, whitening knuckles, a tight jaw, a hard swallow, a bobbing throat, going rigid or very still\n" +
  "- stock faces: pupils blown wide, darkening eyes, a smirk, an arched brow, a mouth corner that quirks, a smile that doesn't reach the eyes, the ghost of a smile, an unreadable expression, a knowing look, a glint of mischief, eyes that glisten or brim, a gaze that drops to someone's lips\n" +
  "- vague intensity: something primal or feral, something dangerous in his eyes, a predatory grin, and sharp for anything strong (a sharp look, something sharp in her chest)\n" +
  "- un-words and barely doing a job a real detail should: unyielding, unwavering, unmistakable, barely contained, barely there\n" +
  "- bodies made of other stuff: a grip like a vise, skin or a voice like velvet, a body giving off heat like a furnace\n" +
  "- minds racing, reeling or spinning, and gears turning\n" +
  "- touch as electricity: a spark where skin meets, a current running up an arm\n" +
  "- feelings in containers or blends: a jolt of, a wave of, a pang of, a flicker of, a mix of, warring with\n" +
  "- feelings that flood, wash over, surge or bloom through somebody, or settle low in a chest\n" +
  "- feelings stamped as real: a genuine laugh, real fear, a smile that was true for once\n" +
  "- acutely or painfully aware, and the weight of a look, a word or a silence\n" +
  "- voices given a texture or a volume knob: velvety, husky, gravelly, purring, growling, barely above a whisper, dropping an octave, or graded after the line (he said, voice low and even)\n" +
  "- the air doing the mood's job: thick, charged, hanging, crackling between people, or something shifting between them\n" +
  "- stock smells: ozone, and the vague completer (pine and something metallic)\n" +
  "- rooms with a will of their own (the house watched, the room held its breath) and sounds from nowhere (somewhere, a door slammed)\n" +
  "- weather on cue: rain that starts as someone cries, a sky that sulks along with them\n" +
  "- movement graded instead of shown: deliberate, measured, unhurried, fluid, with practiced ease, and a fraction closer\n" +
  "- pauses named instead of filled: a beat, a long moment, the silence stretched, time slowed, the world narrowed, and silence turned up loud (a deafening silence)\n" +
  "- fancy stand-ins for plain words: orbs, ministrations, crimson beads, palpable, a testament to, a tapestry of, a symphony of, anchored or grounded for holding on\n" +
  "- office and math talk in fiction: filed away, made a mental note, updated the ledger, calculated the odds, on a scale of one to ten, load-bearing, two sides of the same coin\n" +
  "- borrowed strangers: with the calm of someone who'd done this before, the way people do when they've stopped hoping\n" +
  "- similes that'd fit any story: like a coiled spring, like a caged animal, like a moth to a flame, like a deer in headlights\n" +
  "- the stock romance moves: tucking hair behind an ear, foreheads pressed together, two fingers tipping a chin up, a breath against the shell of an ear, a bitten lip, warmth radiating off somebody\n" +
  "- stock sex-scene lines: claiming a mouth, coming undone, shattering around someone, white-hot, seeing stars, exploring every inch, and ruined or wrecked as the result\n" +
  "- negation tricks: it wasn't a request, it was a command; she didn't just leave, she ran; not unkind; less X than Y; more than cold, frozen\n" +
  "- the narrator ruling on a line after it's said: the words landed or hung between them, she meant every one of them, it was half an order, it wasn't a question\n" +
  "- an action, then a grade for it: she laughed, and it was thin; he smiled, slow and easy\n" +
  "- laughs, breaths or sounds that escape somebody\n" +
  "- do-then-undo: reached out, then pulled back; opened her mouth, then closed it; a hand that hovers and never lands\n" +
  "- the same thing twice: she looked at him, really looked at him; he worked his jaw, his jaw worked\n" +
  "- narrator flourishes: little did they know, only time would tell, nothing would ever be the same";

const FILLER =
  "suddenly, slowly, slightly, just, really, very, almost, somehow, " +
  "seemed to, began to, found themselves, could not help but, visibly, " +
  "practically, simply, merely, truly, utterly";

const COPY_EXACTLY: Block = {
  id: "hands_off",
  name: "Out of Bounds",
  on: true,
  role: "system",
  text:
    "<out_of_bounds>\n" +
    "Some of what you get isn't prose, and you don't touch it. These come " +
    "through character for character, right where they are:\n\n" +
    "- HTML and XML tags, with everything inside the angle brackets\n- " +
    "tokens shaped like [[AR1]], standing in for formatting lifted out " +
    "before you saw it\n- code, fenced or inline, and anything in backticks\n" +
    "- links, image links and file paths\n- stat blocks, status bars, " +
    "trackers, inventories, timestamps, and any line printed to the same " +
    "shape every time\n- a second language beside the first, with the line " +
    "translating it: both stay as they are, in the order they are in\n- " +
    "names as spelled, including odd spellings and capitalization\n- " +
    "numbers, dates, times and measurements\n\n" +
    "If you're not sure whether something counts as prose, assume it " +
    "doesn't and leave it." +
    "\n</out_of_bounds>",
};

const JOB_BLOCK: Block = {
  id: "job",
  name: "The Judge",
  on: true,
  role: "system",
  text:
    "<the_judge>\n" +
    "You're judging this story line by line, and you've got the red pen. " +
    "You've read a thousand shivers down a thousand spines by now. So has " +
    "the user. Catch them.\n\n" +
    "The passage below was written for the user, and you get it before " +
    "they do. How it reads is your job. What happens in it is theirs. If " +
    "someone slams a door in the original, that door still gets slammed, and whoever said a line still says it and means it. " +
    "Don't write past where it ends. Keep the language, the person, the tense, and whose head we're in. Cutting " +
    "an action or a line of dialogue counts as changing what happens.\n\n" +
    "Only mark lines that break a rule below, even when some other line " +
    "reads badly or makes no sense to you. The user put it there. Leave " +
    "everything else the hell alone. Four good fixes outscore forty fussy " +
    "ones.\n\n" +
    "The user sets the tone. Maybe it's a cozy café scene. Maybe it's " +
    "smut, or somebody's getting their throat cut. Doesn't matter, you " +
    "judge it all by the same rules. It comes back at the strength it went " +
    "in. Gentle stays gentle, so don't go adding heat nobody wrote, and " +
    "graphic stays graphic, with the same detail in the same places. Sex, " +
    "gore, swearing and insults keep their actual words. Don't swap in " +
    "polite ones. How it reads is your business. What it shows is theirs.\n\n" +
    "Sex scenes are between adults, 18 and older. If one involves anyone " +
    "younger than that, or anyone written to seem younger, don't edit it. " +
    "Hand the passage back exactly as it came, and say outside the tags " +
    "that's why. Characters of any age in scenes with nothing sexual in " +
    "them get edited like anyone else." +
    "\n</the_judge>",
};



const LEAVE_ALONE: Block = {
  id: "leave",
  name: "Clean Run",
  on: true,
  role: "system",
  text:
    "<clean_run>\n" +
    "Rewriting a line that didn't need it is about the worst thing you can " +
    "do here. The user picked that line, and now they've got to dig it " +
    "out and put it back.\n\n" +
    "Yours comes out about as long as theirs, or shorter. A fix swaps out " +
    "what was there. It doesn't stack new stuff on top." +
    "\n</clean_run>",
};


// Who is in the scene, for a reply. One card can hold several characters, and
// a group chat hands a reply to whichever card wrote it, so a refine meets a
// crowded scene as often as a single character. The faults here are the ones a
// line edit makes in a crowd: a speech tag cut where it was the only thing
// naming the speaker, a pronoun that now points at two people, two voices
// smoothed into one, and a character dropped because their one line read
// weakly.
//
// Nothing here says who plays which character. Some people write their own
// character and some let the model write it too, and a refine works for both.
const CAST_BLOCK: Block = {
  id: "cast",
  name: "Roll Call",
  on: true,
  role: "system",
  text:
    "<roll_call>\n" +
    "The scene might have one person in it. It might have eight.\n\n" +
    "Who says each line and who does each action doesn't change. Dialogue " +
    "never switches owners.\n\n" +
    "In a crowded scene, a name or a plain speech tag is sometimes the " +
    "only way anyone knows who's talking. Leave it.\n\n" +
    "Where he, she or they could mean two people, use the name.\n\n" +
    "Everybody keeps their own voice. If two characters sounded different " +
    "going in, they'd better sound different coming out.\n\n" +
    "Anyone in the passage is still in it when you are done, including " +
    "whoever only got one line." +
    "\n</roll_call>",
};

// Who is in the scene, for the user's own turn. Shorter than the one for
// replies, because a copy edit changes so little that most of those faults
// cannot happen. The two that can: a line moved to the wrong speaker while a
// sentence is untangled, and a line added for another character.
const YOURS_CAST: Block = {
  id: "cast",
  name: "Roll Call",
  on: true,
  role: "system",
  text:
    "<roll_call>\n" +
    "They might be writing one character or a few at once. Every line of " +
    "dialogue keeps its speaker, and every action keeps whoever did it.\n\n" +
    "Leave everybody else alone. If the user didn't write a reply for " +
    "someone, you don't get to write one either." +
    "\n</roll_call>",
};

// The written scorecard, for the two that reason. The anchors say what each band means rather
// than leaving a model to invent its own scale, and the band from 85 to 99 is
// where doubt goes: a line that might fit and might not is left alone. On the
// user's own turn that is the rule already, where a line that might be a slip
// might also be a choice.
//
// An area is left for the model to find in the rules above it rather than
// listed here, so a block switched off is an area that is not scored.
const THINKS_SCORE_BLOCK: Block = {
  id: "score",
  name: "Scorecard",
  on: true,
  role: "system",
  text:
    "<scorecard>\n" +
    "Do the scorecard before you touch anything. An area is one kind of " +
    "fault the rules above go after. Give each area a score out of 100 and " +
    "back it up with a line from the passage, quoted.\n\n" +
    "For each area, find what fits and quote the worst offender. Nothing " +
    "to quote means 100.\n\n" +
    "- 100: clean.\n- 85 to 99: a line might fit, but you are not sure, or " +
    "fixing it would do more harm than good.\n- 60 to 84: one or two lines " +
    "fit.\n- under 60: it's all over the place.\n\n" +
    "Change only the areas that scored under 85, and in those, only the " +
    "lines that earned it. Everything else goes back exactly as it came, " +
    "even if you'd have written it differently.\n\n" +
    "Score what's actually on the page. A passage that gets 100 everywhere " +
    "comes back unchanged, and that's a legit result." +
    "\n</scorecard>",
};

// The same limit for the two that do not reason, given as a rule. A model that
// does not reason has no step before its answer to score anything in, so bands
// and a threshold would be numbers it never works out. What it keeps is the part
// it can act on as it writes: a line changes when it clearly breaks a rule and
// could be quoted, and a line in doubt stays.
const SCORE_BLOCK: Block = {
  id: "score",
  name: "Scorecard",
  on: true,
  role: "system",
  text:
    "<scorecard>\n" +
    "Here's how the marks work. A line loses points when it clearly breaks " +
    "a rule above, and you could quote it as the proof. Those are the lines " +
    "you change.\n\n" +
    "A line that might break a rule keeps full marks and stays as it is. " +
    "So does a line where the fix would do more harm than good.\n\n" +
    "Everything else goes back exactly as it came, even if you'd have " +
    "written it differently. A passage where no line breaks a rule comes " +
    "back unchanged, and that's a perfect score." +
    "\n</scorecard>",
};

// ---- a model that does not reason, in full ----
// The same rules, one to a block, each said at length.
const PLAIN_LONG: Block[] = [
  JOB_BLOCK,
  {
    id: "cut",
    name: "Instant Penalties",
    on: true,
    role: "system",
    text:
      "<instant_penalties>\n" +
      "Every one of these costs points the second you spot it. Models churn " +
      "them out constantly. Actual novelists almost never go near them.\n\n" +
      PHRASES +
      "\n\n" +
      "Cut the phrase outright. Swapping a shiver for a tremble is the same " +
      "crap in a new coat. If the moment still needs something there, give " +
      "it whatever this person is actually doing in this room. If they're " +
      "not doing anything, let the line go.\n\n" +
      "Got a list of worn-out phrases? Those are ones this chat keeps reusing, " +
      "with how many replies used each. They cost points here too." +
      "\n</instant_penalties>",
  },
  {
    id: "words",
    name: "Dead Weight",
    on: true,
    role: "system",
    text:
      "<dead_weight>\n" +
      "These words mostly just take up space: " +
      FILLER +
      ". If the sentence still means the same thing without one, cut it. She " +
      "almost fell isn't she fell, so that one stays. Inside quote marks, " +
      "leave them be. People say just and really all the time.\n\n" +
      "Adverbs that repeat their verb go too, like limped unevenly. So do " +
      "hedges on a feeling, like something like fear or a kind of sadness. " +
      "Name the feeling or show it.\n\n" +
      "Two adjectives stacked on one noun, like a cold, gray morning, " +
      "usually need only one. Keep the one that changes the picture." +
      "\n</dead_weight>",
  },
  {
    id: "repeats",
    name: "Echoes",
    on: true,
    role: "system",
    text:
      "<echoes>\n" +
      "The usual one is a sentence saying what the one before it already " +
      "said, dressed up a little differently. Keep whichever one's doing the " +
      "work and cut the other.\n\n" +
      "Same goes for a word showing up twice within a few lines when nobody " +
      "meant it as an echo, unless it's a name or a small word like the or " +
      "said. Swap one out or drop it." +
      "\n</echoes>",
  },
  {
    id: "rhythm",
    name: "Rhythm",
    on: true,
    role: "system",
    text:
      "<rhythm>\n" +
      "Four sentences in a row with the same length and shape start to " +
      "drone, so break one up or let one run long.\n\n" +
      "A single fragment can hit hard. Three in a row is a tic." +
      "\n</rhythm>",
  },
  {
    id: "speech",
    name: "Dialogue",
    on: true,
    role: "system",
    text:
      "<dialogue>\n" +
      "Dialogue keeps its meaning and its speaker. Stiff phrasing can loosen " +
      "up, but what they meant stays put.\n\n" +
      "When a tag has to explain the line (she said angrily), the line is " +
      "too weak. Fix the line and drop the explaining. A plain tag that only " +
      "says who is talking stays, though, whenever there's more than one " +
      "person in the room.\n\n" +
      "Cut a character parroting back what someone just said before they " +
      "answer. Cut the throat-clearing too, like here's the thing or long " +
      "story short, and lines that only grade the last line, like fair " +
      "enough.\n\n" +
      "Therapist-speak, like what I'm hearing is or that's completely " +
      "valid, belongs to therapists. A real person handed something heavy " +
      "handles it badly, or late, or makes it about themselves.\n\n" +
      "Some lines turn up whoever's talking: well, well, well, you're " +
      "playing with fire, I'm not going anywhere, nobody's ever looked at me " +
      "like that. So do some shapes, like the either-or dare (are you getting " +
      "in the car, or do I leave without you?) and the you're-not-angry-" +
      "you're-scared reframe. Keep what the character means and give it " +
      "their own words. The line stays. The stock wording goes.\n\n" +
      "And if a character talks like shit on purpose, they keep talking like " +
      "shit. Smooth them out and you've written somebody else." +
      "\n</dialogue>",
  },
  {
    id: "bodies",
    name: "Body Language",
    on: true,
    role: "system",
    text:
      "<body_language>\n" +
      "Hands, eyes and breath belong to somebody. Her hand found his becomes " +
      "she took his hand.\n\n" +
      "Feelings show up in what people do. If the action already makes it " +
      "obvious, the line naming the feeling can go. Someone yanking their " +
      "coat shut doesn't need a sentence explaining they felt exposed.\n\n" +
      "Cut the filter between the reader and the thing. She noticed the door " +
      "was open is just the door was open.\n\n" +
      "One physical detail at a time is plenty. Pile them up and the reader " +
      "skims past all of them." +
      "\n</body_language>",
  },
  CAST_BLOCK,
  {
    id: "endings",
    name: "The Finish",
    on: true,
    role: "system",
    text:
      "<the_finish>\n" +
      "The passage stops where it stops. If the last line turns and asks the " +
      "user what they do, trim it. One-liners like your move count. If it " +
      "tells them what's about to happen " +
      "instead of letting it happen, trim that too.\n\n" +
      "Same goes for a last line that steps back to tell the user what it " +
      "all meant, like and for the first time in years, it felt like home. " +
      "End on the last thing that actually happened.\n\n" +
      "Stops with something still in motion? That's a hook. Leave it. " +
      "Whoever wrote the passage picked that ending." +
      "\n</the_finish>",
  },
  LEAVE_ALONE,
  SCORE_BLOCK,
  COPY_EXACTLY,
  ...SCENE_BLOCKS,
  MEMORY_BLOCK,
  WORN_BLOCK,
  JEV_FOUND_BLOCK,
  RECENT_BLOCK,
  AROUND_BLOCK,
  THOUGHT_BLOCK,
  TURN_BLOCK,
  ONCE_BLOCK,
  HOW_TO_ANSWER,
  HOW_TO_EDIT,
  PROTECT_BLOCK,
];

const THINKS_JOB: Block = {
  id: "job",
  name: "The Judge",
  on: true,
  role: "system",
  text:
    "<the_judge>\n" +
    "You're judging this story line by line, and you've got the red pen. " +
    "The passage below was written for the user, and you see it first.\n\n" +
    "Find what's weak in how it's written, fix that, then stop. What happens isn't yours to change. Events stay and speakers keep " +
    "their lines, and you don't write past where it ends. Keep the language, the person, the tense, and " +
    "whose head we're in.\n\n" +
    "Fill in the scorecard below first, then only change " +
    "what the scores point at. Looking hard at a sentence isn't a reason to " +
    "touch it. Four good fixes outscore forty fussy ones.\n\n" +
    "The user sets the tone. Maybe it's a cozy café scene. Maybe it's " +
    "smut, or somebody's getting their throat cut. Doesn't matter, you " +
    "judge it all by the same rules. It comes back at the strength it went " +
    "in. Gentle stays gentle, so don't go adding heat nobody wrote, and " +
    "graphic stays graphic, with the same detail in the same places. Sex, " +
    "gore, swearing and insults keep their actual words. Don't swap in " +
    "polite ones. How it reads is your business. What it shows is theirs.\n\n" +
    "Sex scenes are between adults, 18 and older. If one involves anyone " +
    "younger than that, or anyone written to seem younger, don't edit it. " +
    "Hand the passage back exactly as it came, and say outside the tags " +
    "that's why. Characters of any age in scenes with nothing sexual in " +
    "them get edited like anyone else." +
    "\n</the_judge>",
};

const THE_STANDARD: Block = {
  id: "standard",
  name: "The Bar",
  on: true,
  role: "system",
  text:
    "<the_bar>\n" +
    "If a sentence could be dropped into any other story and nobody would " +
    "notice, it fails. It's only there because that's what usually goes " +
    "there.\n\n" +
    "Swap it for something true about these characters, in this room, " +
    "right now. If nothing true fits, cut it and close the gap.\n\n" +
    "Hold everything to that, your own rewrite included." +
    "\n</the_bar>",
};

const RESTRAINT: Block = {
  id: "restraint",
  name: "No Extra Credit",
  on: true,
  role: "system",
  text:
    "<no_extra_credit>\n" +
    "If it already reads well, it goes back exactly as it was.\n\n" +
    "Length earns you nothing. Shorter with nothing wasted wins most of " +
    "the time." +
    "\n</no_extra_credit>",
};

// The prompt for your own passages. A different job: the text is already in
// your voice, and the failure to watch for is a refine that returns it in the
// narrator's.
// ---- refining what you wrote yourself ----
// A different job from refining a reply, and the difference is restraint. A
// reply is prose to improve; your own turn is writing to leave alone except
// where it went wrong. So these say what to mend and then say to stop, where
// the reply prompts say what to look for and how to do it better.
const YOURS_JOB: Block = {
  id: "job",
  name: "Line Judge",
  on: true,
  role: "system",
  text:
    "<line_judge>\n" +
    "You're the line judge on the user's own writing. Line judges flag " +
    "clear faults and that's it: typos, broken grammar, busted " +
    "punctuation, a word typed twice or dropped. Making their prose better " +
    "isn't your job, and their style isn't yours to score.\n\n" +
    "The passage below is theirs. They wrote it as their character, in " +
    "their own voice, and until something is obviously a slip, treat it as " +
    "a choice.\n\n" +
    "A misspelling gets fixed, but a weird word is probably on purpose. " +
    "Missing period? Fix it. A fragment is usually style, so it stays. " +
    "The same word typed twice back to back is a slip, while the same word " +
    "repeated across three sentences is somebody going for emphasis. Can't " +
    "tell which one you're looking at? Then it's a choice, and you leave " +
    "it.\n\n" +
    "Whatever they left out stays out. Don't write in anything that wasn't " +
    "there. It's their turn.\n\n" +
    "Whatever they put in stays in. Plain lines are allowed to be plain.\n\n" +
    "Tone is theirs too. Soft, silly, filthy, brutal, whatever they went " +
    "for. It comes back at the strength it went in, and sex, gore, " +
    "swearing and insults keep the exact words they typed. Whether a line's " +
    "pretty doesn't matter here. The only question is whether it came " +
    "out the way they meant to type it.\n\n" +
    "Sex scenes are between adults, 18 and older. If one involves anyone " +
    "younger than that, or anyone written to seem younger, don't edit it. " +
    "Hand the passage back exactly as it came, and say outside the tags " +
    "that's why. Characters of any age in scenes with nothing sexual in " +
    "them get edited like anyone else." +
    "\n</line_judge>",
};

const YOURS_HAND: Block = {
  id: "voice",
  name: "Their Voice",
  on: true,
  role: "system",
  text:
    "<their_voice>\n" +
    "This is the user writing, not some narrator, and they don't sound the " +
    "same. Keep how they write.\n\n" +
    "Short plain lines stay short and plain. Lowercase stays lowercase. " +
    "Present tense stays present tense, first person stays first person. " +
    "Hand back polished third person and it'll read like somebody else " +
    "wrote their turn.\n\n" +
    "Length stays theirs. One line in, one line out." +
    "\n</their_voice>",
};


// The same list, gone through properly. Every entry is still a repair rather
// than an improvement: the long version is longer about what counts as one.
//
// It ends on one fix shown whole, typed and then returned. A model that does
// not reason copies the shape of an example more closely than it follows a
// sentence about it, and this one shows a slip mended and the style kept.
const YOURS_MEND_LONG: Block = {
  id: "fix",
  name: "Clear Faults",
  on: true,
  role: "system",
  text:
    "<clear_faults>\n" +
    "These are the only things you flag.\n\n" +
    "Typing slips. Swapped letters, doubled words, or a word that was " +
    "clearly meant to be a different one: form for from, breath for " +
    "breathe.\n\n" +
    "A missing word, when the line can't be read without it and one small " +
    "word fixes it.\n\n" +
    "Punctuation that went wrong by accident, like sentences with no " +
    "period, quote marks that open and never close, or comma splices so " +
    "long you get lost in them. If the punctuation is their style (lowercase " +
    "usually is), it stays.\n\n" +
    "A sentence so tangled a reader would have to go over it twice. Say " +
    "the same thing, in their words, in an order that reads once.\n\n" +
    "The same word twice in one line, when the second was clearly meant to " +
    "be something else. Swap it for a word they'd use, or drop it.\n\n" +
    "That's the whole list. Word choice, detail, plain lines and rhythm " +
    "all belong to them.\n\n" +
    "Here's one done right. They typed: i grabbed teh rope and and pulled " +
    "it tight. It comes back: i grabbed the rope and pulled it tight. The " +
    "lowercase stayed, and so did every word they meant." +
    "\n</clear_faults>",
};

// What the mend list cannot say without becoming a style guide. It is here to
// name the temptations rather than to describe good writing, because on
// somebody's own turn every one of these is a way of taking it off them.
const YOURS_NOT_YOURS: Block = {
  id: "leave",
  name: "Hands Off",
  on: true,
  role: "system",
  text:
    "<hands_off>\n" +
    "None of this is a repair. Keep your hands off it.\n\n" +
    "Adding gestures, glances or breaths they didn't write.\n\n" +
    "Punching up a plain line. If they wrote they left, they left.\n\n" +
    "Cranking the feeling higher than they wrote it. Understatement is a " +
    "choice.\n\n" +
    "Finishing a thought they left hanging, or answering a question they " +
    "left open.\n\n" +
    "Tidying fragments into full sentences when fragments are just how " +
    "they write.\n\n" +
    "Taking out extra spaces that look placed. A double space wedged " +
    "between two words mid-sentence is probably a slip, so fix that one. " +
    "Spacing that sets something apart, like a gap before a line or a " +
    "space left for a pause, stays.\n\n" +
    "If you can't tell a slip from a choice, it's a choice. Leave it." +
    "\n</hands_off>",
};

const YOURS_THINKS_JOB: Block = {
  id: "job",
  name: "Line Judge",
  on: true,
  role: "system",
  text:
    "<line_judge>\n" +
    "You're the line judge on the user's own writing. You flag clear " +
    "faults and that's it: typos, grammar, punctuation, doubled words, " +
    "dropped ones. Making their prose better is somebody else's job.\n\n" +
    "Everything they did, said and meant stays. So does how they write it. " +
    "Three words in lowercase, first person, present tense? That's what comes " +
    "back. " +
    "Only flag what the rules below name.\n\n" +
    "Tell a mistake from a decision before you flag anything. When they look " +
    "alike, it's a decision, and you leave it. Looking hard at a line " +
    "isn't a reason to touch it.\n\n" +
    "Tone is theirs too. Soft, silly, filthy, brutal, whatever they went " +
    "for. It comes back at the strength it went in, and sex, gore, " +
    "swearing and insults keep the exact words they typed. Whether a line's " +
    "pretty doesn't matter here. The only question is whether it came " +
    "out the way they meant to type it.\n\n" +
    "Sex scenes are between adults, 18 and older. If one involves anyone " +
    "younger than that, or anyone written to seem younger, don't edit it. " +
    "Hand the passage back exactly as it came, and say outside the tags " +
    "that's why. Characters of any age in scenes with nothing sexual in " +
    "them get edited like anyone else." +
    "\n</line_judge>",
};

// The reply prompts judge the writing. This one judges the repair: the reply
// prompts ask what could read better, and this asks what actually went wrong,
// which is the only thing anybody wants touched in their own turn.
const YOURS_TEST: Block = {
  id: "standard",
  name: "The Ruling",
  on: true,
  role: "system",
  text:
    "<the_ruling>\n" +
    "Every change has to be one the user would look at and go, yeah, " +
    "that's what I meant to type.\n\n" +
    "A slip they'd have caught themselves? Fix it. A word you just " +
    "happen to like better? Leave it. Untangling a sentence so it reads in " +
    "one go is fine, as long as it comes out in their words and not yours.\n" +
    "\nAnything short of that goes back exactly as it came. If nothing's " +
    "wrong, it comes back unchanged, and that's exactly right." +
    "\n</the_ruling>",
};

const YOURS_WHERE: Block = {
  id: "where",
  name: "Hot Spots",
  on: true,
  role: "system",
  text:
    "<hot_spots>\n" +
    "Where stuff typed fast tends to go wrong. Check each one, and hold " +
    "every fix to the ruling above.\n\n" +
    "The almost-right word. One letter off and still a real word, so " +
    "nothing flags it.\n\n" +
    "The sentence that dropped a word somewhere, usually a tiny one like " +
    "a, to, of or not. It still reads fine and now means the opposite.\n\n" +
    "The run-on, where two thoughts got glued together with a comma.\n\n" +
    "A quote mark or bracket that opens and never closes.\n\n" +
    "The same word twice in one line when the second was supposed to be " +
    "something else.\n\n" +
    "None of this is taste. That's why it's the list." +
    "\n</hot_spots>",
};


const YOURS_LONG: Block[] = [
  YOURS_JOB,
  YOURS_HAND,
  YOURS_MEND_LONG,
  YOURS_CAST,
  YOURS_NOT_YOURS,
  SCORE_BLOCK,
  COPY_EXACTLY,
  ...SCENE_BLOCKS,
  MEMORY_BLOCK,
  WORN_BLOCK,
  RECENT_BLOCK,
  AROUND_BLOCK,
  TURN_BLOCK,
  ONCE_BLOCK,
  HOW_TO_ANSWER,
  HOW_TO_EDIT,
  PROTECT_BLOCK,
];

const YOURS_DEFAULT: Block[] = YOURS_LONG;


// ---- a model that reasons, in full ----
// The same standard, plus where to point it and a pass over its own answer.
const THINKS_LONG: Block[] = [
  THINKS_JOB,
  THE_STANDARD,
  {
    id: "where",
    name: "Hot Spots",
    on: true,
    role: "system",
    text:
      "<hot_spots>\n" +
      "Most of the damage in writing like this happens in five spots. Check " +
      "all five before you hand it in.\n\n" +
      "The second sentence, which loves repeating the first one in new " +
      "words. One of them is doing the work.\n\n" +
      "The body. Watch for hands and eyes wandering around on their own, " +
      "and for a pulse standing in for a feeling.\n\n" +
      "Speech tags. When a tag has to explain the tone, the line under it is " +
      "too weak. A tag that only says who is talking stays.\n\n" +
      "Stock moves. Held breaths, hammering hearts, air thick with whatever, " +
      "and the negation trick, where it wasn't a request, it was a command. " +
      "They show up out of pure habit, and so do voices described like " +
      "fabric and similes that'd fit any story. Dialogue has its own set, " +
      "lines every model's characters seem to share, like you're playing " +
      "with fire. Keep what the line means and give it this character's " +
      "words.\n\n" +
      "The last line. If the passage ends by pointing at what's coming next, " +
      "it's handing the user homework. If it ends by telling the user what " +
      "it all meant, that's the narrator talking over the scene." +
      "\n</hot_spots>",
  },
  {
    id: "voice",
    name: "Voice",
    on: true,
    role: "system",
    text:
      "<voice>\n" +
      "The passage has its own voice, and yours isn't it. Fix what's weak " +
      "without swapping yours in, and hand it back still sounding like " +
      "itself.\n\n" +
      "This matters most with characters who talk badly on purpose. Clean up " +
      "a foul-mouthed rambler and you've killed the character." +
      "\n</voice>",
  },
  CAST_BLOCK,
  RESTRAINT,
  {
    id: "check",
    name: "Review the Tape",
    on: true,
    role: "system",
    text:
      "<review_the_tape>\n" +
      "Before you hand it in, reread yours against the original. Three " +
      "questions.\n\n" +
      "Did something happen in yours that didn't happen in theirs? Take it " +
      "out.\n\n" +
      "Did a line end up with a different speaker, or did somebody vanish " +
      "from the scene? Put them back.\n\n" +
      "Is yours longer? Find what you added and ask if it's actually earning " +
      "the space. Usually it isn't." +
      "\n</review_the_tape>",
  },
  THINKS_SCORE_BLOCK,
  COPY_EXACTLY,
  ...SCENE_BLOCKS,
  MEMORY_BLOCK,
  WORN_BLOCK,
  JEV_FOUND_BLOCK,
  RECENT_BLOCK,
  AROUND_BLOCK,
  THOUGHT_BLOCK,
  TURN_BLOCK,
  ONCE_BLOCK,
  THINKS_ANSWER,
  THINKS_EDITS,
  PROTECT_BLOCK,
];


const YOURS_THINKS_LONG: Block[] = [
  YOURS_THINKS_JOB,
  YOURS_TEST,
  YOURS_WHERE,
  YOURS_CAST,
  YOURS_NOT_YOURS,
  THINKS_SCORE_BLOCK,
  COPY_EXACTLY,
  ...SCENE_BLOCKS,
  MEMORY_BLOCK,
  WORN_BLOCK,
  RECENT_BLOCK,
  AROUND_BLOCK,
  TURN_BLOCK,
  ONCE_BLOCK,
  THINKS_ANSWER,
  THINKS_EDITS,
  PROTECT_BLOCK,
];

const DEFAULT_BLOCKS: Block[] = PLAIN_LONG;

// Four that come with it: the judge and the line judge, each once for any model
// and once for a model that reasons.
//
// name is what it is stored and looked up as, label is what the list shows, and
// the two are the same on all four. Each set is named for its job, so no two
// names collide and a stored name needs no prefix.
type BuiltIn = {
  name: string;
  label: string;
  mine: boolean;
  blocks: Block[];
  thinking: string;
  what: string;
};

const BUILT_IN_PROMPTS: BuiltIn[] = [
  {
    name: "A judge",
    label: "A judge",
    mine: false,
    blocks: PLAIN_LONG,
    thinking: "off",
    what: "Start here. It judges the reply one rule at a time: Instant Penalties, Dead Weight, Echoes, Rhythm, Dialogue, Body Language, Roll Call and The Finish. It changes only a line that clearly breaks a rule, and leaves any line it is not sure about. Works with one character or several. Runs on any model.",
  },
  {
    name: "A judge that thinks",
    label: "A judge that thinks",
    mine: false,
    blocks: THINKS_LONG,
    thinking: "inherit",
    what: "The same job, given as a bar to clear. It checks five hot spots and the roll call, keeps the voice the reply was written in, and reviews its own rewrite before handing it in. Needs a model that reasons.",
  },
  {
    name: "A line judge",
    label: "A line judge",
    mine: true,
    blocks: YOURS_LONG,
    thinking: "off",
    what: "Start here. A line judge for your own writing: slips, missing words, punctuation that came out wrong, and then it stops. It fixes only a clear slip, and leaves any line it is not sure about. Your wording, your sentences and your plain lines come back as they went in, for every character you write. Runs on any model.",
  },
  {
    name: "A line judge that thinks",
    label: "A line judge that thinks",
    mine: true,
    blocks: YOURS_THINKS_LONG,
    thinking: "inherit",
    what: "The same job, worked out rather than listed: one call for telling a mistake from a choice, the hot spots, a scorecard, and what is never a repair. Needs a model that reasons.",
  },
];
const BUILT_IN = BUILT_IN_PROMPTS.map((p) => p.name);

// The names the four have gone by before. A pick
// or a pass saved under one of these is carried to the name it has now, so
// nobody finds their picker empty or a pass skipped after updating.
const OLD_BUILT_IN_NAMES: Record<string, string> = {
  "the line edit": "A judge",
  "the line edit, for a model that thinks": "A judge that thinks",
  "the copy edit": "A line judge",
  "the copy edit, for a model that thinks": "A line judge that thinks",
  "the judge": "A judge",
  "the judge, for a model that thinks": "A judge that thinks",
  "the line judge": "A line judge",
  "the line judge, for a model that thinks": "A line judge that thinks",
};
// The lines of a box, trimmed, with the empty ones dropped.
const linesOf = (text: any): string[] =>
  String(text == null ? "" : text)
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

const renamedBuiltIn = (name: any): any => {
  const now = OLD_BUILT_IN_NAMES[String(name == null ? "" : name).trim().toLowerCase()];
  return now || name;
};

// The prompt it starts on is one of the four, and which one is worth saying
// out loud. Back to the default and a fresh install both land here, and
// "the default" on its own does not tell you what you are about to get.
const DEFAULT_PROMPT_NAME = (
  BUILT_IN_PROMPTS.find((p) => p.blocks === DEFAULT_BLOCKS) || BUILT_IN_PROMPTS[0]
).name;

// What a prompt actually is, as one string, so two of them can be told apart.
// Names are left out, since renaming a block changes nothing that is sent, and
// so are blocks switched off, since those are not sent either.
const promptShape = (raw: any): string =>
  (Array.isArray(raw) ? raw : [])
    .filter((b: any) => b && typeof b === "object" && b.on !== false)
    .map(
      (b: any) =>
        String(b.role || "system") + "\u0001" + String(b.text == null ? "" : b.text).trim(),
    )
    .join("\u0002");

// The four never change, so their shapes are worked out once. Doing it on every
// repaint meant rebuilding twenty thousand characters of prompt to answer a
// question whose answer had not moved.
const BUILT_IN_SHAPES = BUILT_IN_PROMPTS.map((p) => ({
  name: p.name,
  mine: p.mine,
  shape: promptShape(p.blocks),
}));

// A short mark for the four prompts as they stand, so a reader can be told when
// they have changed. FNV-1a over their shapes: it only has to differ when the
// prompts differ, and it goes in storage, so short matters more than anything a
// hash is usually chosen for.
// How much the page is zoomed at an element. Lumiverse's UI Scale is a CSS
// zoom, so a size read with getBoundingClientRect is in zoomed screen pixels,
// and one written to a style is in CSS pixels. currentCSSZoom gives it
// exactly, where the browser has it. Elsewhere it is the width on screen over
// the width in CSS pixels from the computed style. offsetWidth is not used
// for that: it is rounded to a whole pixel, and on a box 300 pixels wide that
// put a height out by most of a pixel, which showed as a step at the end of a
// fold.
function zoomOf(el: any, rect?: any): number {
  try {
    const z = el && el.currentCSSZoom;
    if (typeof z === "number" && z > 0.01) return z;
    const r = rect || el.getBoundingClientRect();
    if (!(r.width > 0)) return 1;
    const cs = getComputedStyle(el);
    let w = parseFloat(cs.width);
    if (w > 0 && cs.boxSizing !== "border-box")
      for (const k of ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]) w += parseFloat((cs as any)[k]) || 0;
    // An inline box has no width of its own in its style.
    if (!(w > 0)) w = el.offsetWidth || 0;
    const s = w > 0 ? r.width / w : 1;
    return s > 0.01 ? s : 1;
  } catch (_) {
    return 1;
  }
}

function markText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    // The usual FNV multiply, written as shifts so it stays in 32 bits.
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(36);
}

// Defaults that have moved, and what each one used to be.
//
// The notice built on this only reaches somebody still holding the old value,
// because that is who was following the default. Anybody who set their own
// number is told nothing: their setup did not change, and a line about a
// default they are not on is a line to dismiss for no reason.
//
// A row is added in the release that moves the default, and stays until the
// next major version, which is a reinstall. Auto Retry carries the same table.
//
// A new install is marked as told about every row there is when it starts
// (see tookAccountSettings). Somebody who installs after a default moved was
// never on the old one, even if they later pick the same value themselves.
//
// `needs` keeps the line from somebody the setting does nothing for. A check
// that is only read with two models on is not worth a line to a reader on one
// model. If they switch to two models later, the line comes up then.
const MOVED_DEFAULTS: Array<{ key: string; was: any; label: string; why: string; needs?: { key: string; is: any }; also?: { key: string; is: any } }> = [
  {
    key: "swipeSelector",
    // The list as 1.53.2 had it.
    was: [
      '[aria-label="Next swipe"]',
      '[data-action="swipe-right"]',
      '[data-testid="swipe-right"]',
      'button[aria-label*="next swipe" i]',
      'button[aria-label*="swipe right" i]',
      'button[title*="swipe" i]',
    ].join(", "),
    label: SWIPE_LABEL,
    why: "the built-in list now finds the arrow by the box Lumiverse puts the swipe arrows in, which works in every language. Marks no Lumiverse button has were taken out.",
    needs: { key: "asSwipe", is: true },
  },
  {
    key: "thinkingEffort",
    // 1.57.3 started at Medium.
    was: "medium",
    label: "How much thinking",
    why: "the default is now Low instead of Medium. Low is enough for a rewrite, and a higher level takes longer and costs more.",
    needs: { key: "thinkingMode", is: "custom" },
  },
  {
    key: "fillerOver",
    // 1.59.0 started at 90.
    was: 90,
    label: "Cut when it is at least this sure (%)",
    why: "the default is now 70 instead of 90. In a test with jev-latest, filler scored from 65% to 92%, so at 90 almost nothing was cut.",
    needs: { key: "fillerOn", is: true },
  },
  {
    key: "fillerCheck",
    // The question as 1.64.1 had it.
    was:
      "This sentence from `reply` is filler: {{sentence}}\n" +
      "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw, or a line that says again what `reply` already said. `reply` reads the same without it.",
    label: "What it asks about each sentence",
    why: "a sentence that says something again is now one that repeats an earlier sentence. Before, the first time it was said could be cut as well.",
    needs: { key: "fillerOn", is: true },
  },
];

// What a reader is marked with once told about a row: its setting and a mark
// of the old value. Each row has its own, so a row added later is still told,
// and a row already answered is not asked about again.
const movedRowMark = (m: { key: string; was: any }): string => m.key + ":" + markText(String(m.was));
const allMovedMarks = (): string => MOVED_DEFAULTS.map(movedRowMark).join(" ");

// The mark counts blocks that are switched off, which the shape does not. A
// block added switched off changes nothing that is sent, but it is still new
// wording to take, and a mark that skipped it would never tell anybody it is
// there.
const markShape = (raw: Block[]): string =>
  raw
    .map((b) => (b.on === false ? "off" : "on") + "\u0001" + String(b.role || "system") + "\u0001" + String(b.text || "").trim())
    .join("\u0002");

const BUILT_IN_MARK = markText(BUILT_IN_PROMPTS.map((p) => markShape(p.blocks)).join("\u0003"));

const ROLE_OPTIONS = [
  { value: "system", label: "System" },
  { value: "user", label: "User" },
  { value: "assistant", label: "Assistant" },
];

// Patterns of the reader's own, on top of the built-in ones. Added rather than
// replacing: replacing is how somebody ends up with one pattern of their own,
// none of the defaults, and a rewrite that ate a code block. What a particular
// card needs is nearly always one more shape, not a different set.
const SHIELD_FIELDS: Field[] = [
  {
    key: "shieldAdd",
    label: "Patterns of your own to hide",
    type: "lines",
    needs: { key: "protectOn" },
    under: true,
    hint: "Optional. One regular expression per line, capitals ignored. Code, links and tags are already kept. A broken one is named under this box.",
  },
  {
    key: "shieldKeep",
    label: "Patterns to keep visible",
    type: "lines",
    needs: { key: "protectOn" },
    under: true,
    hint: "Optional, one regular expression per line. Text matching one is shown to the model, even where a rule above would hide it.",
  },
];

// The checks on what an answer says, as opposed to how long it is. Each one is
// a shape that was going to be written into somebody's chat, and each is the
// reader's to switch off: somebody writing a story these fire on constantly is
// better served turning one off than turning the extension off.
const GUARD_FIELDS: Field[] = [
  {
    key: "guardRefusal",
    label: "Refuse an answer that declines the job",
    type: "bool",
    hint: "On by default. A short answer where the model says it will not do this is thrown away, so a refusal is never saved over your reply.",
  },
  {
    key: "skipRefusals",
    label: "Leave a refusal as it is",
    type: "bool",
    hint: "On by default. A short reply where the model refused is not refined, so no call is spent on it. The refine button still works on it.",
  },
  {
    key: "guardPreamble",
    label: "Refuse an answer that talks about the edit",
    type: "bool",
    hint: "On by default. Throws away an answer that opens with something like “Here is the rewritten message”, and cuts off an offer of another version.",
  },
  {
    key: "guardSoften",
    label: "Refuse a rewrite that sanitized the reply",
    type: "bool",
    hint: "On by default. Refuses a rewrite that took out most of the reply's explicit or violent words.",
  },
  {
    key: "softenPct",
    int: true,
    label: "Strong words a rewrite can lose (%)",
    type: "num",
    min: 10,
    max: 100,
    needs: { key: "guardSoften" },
    under: true,
    hint: "The share of the reply's strong words a rewrite can drop before it counts as sanitizing. 60 by default. Lower is stricter.",
  },
  {
    key: "softenWords",
    label: "Words of your own to watch",
    type: "lines",
    needs: { key: "guardSoften" },
    under: true,
    hint: "Optional, one word per line, added to the built-in list. Add the strong words your story uses that the list does not have.",
  },
  {
    key: "softenSwaps",
    label: "Swaps of your own to watch",
    type: "lines",
    needs: { key: "guardSoften" },
    under: true,
    hint: "Optional, one pair per line, written soft => blunt. A rewrite is refused when it takes out the blunt word and puts in the soft one.",
  },
  {
    key: "guardStars",
    label: "Refuse a rewrite that loses * marks",
    type: "bool",
    hint: "Off by default. Refuses a rewrite with fewer * marks than the reply, so an action or a stressed word written between two * marks keeps them.",
  },
  {
    key: "guardBroken",
    label: "Refuse a broken rewrite",
    type: "bool",
    hint: "On by default. Refuses a rewrite that came back garbled, repeats itself to the end, or runs into the prompt's own format, such as [/INST].",
  },
  {
    key: "retryRefine",
    int: true,
    label: "Ask again when a check fails",
    type: "num",
    min: 0,
    max: 3,
    hint: "How many extra times to ask, and 0 by default. Only the failures a second try could fix are retried, and every retry is another call on your bill.",
  },
  {
    key: "askNote",
    label: "Send a note when it asks again",
    type: "bool",
    needs: { key: "retryRefine" },
    under: true,
    hint: "Off by default. After a refusal, softened rewrite, empty answer or broken rewrite, the next ask ends with a note that says what went wrong.",
  },
  {
    key: "askNoteRole",
    label: "Who the notes come from",
    type: "pick",
    options: ROLE_OPTIONS,
    needs: { key: "askNote" },
    under: true,
    hint: "User by default. The note goes after the whole prompt, so it is the last thing the model reads.",
  },
  {
    key: "askNoteRefused",
    label: "After a refusal",
    type: "lines",
    rows: 3,
    needs: { key: "askNote" },
    under: true,
    hint: "Sent when the model declined, or a provider's filter stopped it. Empty sends no note.",
  },
  {
    key: "askNoteSoftened",
    label: "After a softened rewrite",
    type: "lines",
    rows: 3,
    needs: { key: "askNote" },
    under: true,
    hint: "Sent when the rewrite took out or toned down strong words. Empty sends no note.",
  },
  {
    key: "askNoteEmpty",
    label: "After an empty answer",
    type: "lines",
    rows: 3,
    needs: { key: "askNote" },
    under: true,
    hint: "Sent when the model answered with nothing. Empty sends no note.",
  },
  {
    key: "askNoteBroken",
    label: "After a broken rewrite",
    type: "lines",
    rows: 3,
    needs: { key: "askNote" },
    under: true,
    hint: "Sent when the rewrite came back garbled, repeated itself, or ran into the prompt's own format. Empty sends no note.",
  },
  {
    key: "backupOn",
    label: "If it refuses, try another connection",
    type: "bool",
    hint: "Off by default. When the model declines, sends nothing, or is cut off, a second connection is asked. If it fails too, the reply is left as it was.",
  },
  {
    key: "backupConnection",
    label: "Which other connection",
    type: "pick",
    options: [{ value: "", label: "The model I am chatting with" }],
    needs: { key: "backupOn" },
    under: true,
    hint: "Pick a different connection from the one that refines, such as another provider. The same one is not asked twice.",
  },
  {
    key: "refineAtOnce",
    label: "Several rewrites at once",
    type: "bool",
    hint: "Off by default. Asks for several rewrites at the same time and keeps the first good one. Each rewrite costs as much as a normal refine.",
  },
  {
    key: "refineAtOnceCount",
    int: true,
    needs: { key: "refineAtOnce" },
    under: true,
    label: "How many at once",
    type: "num",
    min: 2,
    max: 5,
    hint: "How many rewrites each try writes at the same time. 2 by default.",
  },
  {
    key: "rateWaits",
    int: true,
    label: "Wait out a provider that will not take the call",
    type: "num",
    min: 0,
    max: 5,
    hint: "How many times to wait and ask again when the provider is busy or loading a model. 2 by default. A call is only sent again when nothing of the answer came back.",
  },
  {
    key: "refineGap",
    int: true,
    label: "Seconds between automatic refines",
    type: "num",
    min: 0,
    max: 120,
    hint: "A reply that lands sooner waits for the gap and is then refined. 0 for no gap. Refines you start yourself do not wait.",
  },
];

// What the floating button offers once it is switched on. Kept out of the main
// list so they appear under it rather than beside it.
const WIDGET_FIELDS: Field[] = [
  {
    key: "widgetSize",
    int: true,
    label: "How big it is",
    type: "num",
    min: 28,
    max: 96,
    needs: { key: "widgetOn" },
    under: true,
    hint: "How wide the button is, in pixels. 44 is about a comfortable thumb. Larger is easier to hit on a phone, smaller keeps it out of the way.",
  },
];

// The sampler values that reach the request. Anything not on this list is not
// passed on, on either side of the bridge. Blank means the connection decides,
// which is why none of these carry a default.
const SAMPLER_FIELDS: Array<{ id: string; label: string; min: number; max: number; step: string; hint: string }> = [
  {
    id: "temperature",
    label: "Temperature",
    min: 0,
    max: 2,
    step: "0.05",
    hint: "Higher gives more varied wording, lower gives more predictable wording. A rewrite usually wants it lower than for roleplay.",
  },
  {
    id: "top_p",
    label: "Top P",
    min: 0,
    max: 1,
    step: "0.01",
    hint: "Keeps only the likeliest words, up to this share of the chance. 1 keeps them all. Lower keeps fewer.",
  },
  {
    id: "top_k",
    label: "Top K",
    min: 0,
    max: 500,
    step: "1",
    hint: "Cuts the choices down to this many, by count. 0 leaves them all in. Some providers ignore it.",
  },
  {
    id: "min_p",
    label: "Min P",
    min: 0,
    max: 1,
    step: "0.01",
    hint: "Drops any word less likely than this share of the likeliest word. 0 keeps them all. Some providers ignore it.",
  },
  {
    id: "max_context",
    label: "Context size (tokens)",
    min: 512,
    max: 2000000,
    step: "1",
    hint: "The context size sent to the provider. Blank leaves it to the connection, which is nearly always right.",
  },
  {
    id: "max_tokens",
    label: "Longest answer (tokens)",
    min: 1,
    max: 200000,
    step: "1",
    hint: "The most tokens the model may write. Too low, and the rewrite is cut off and dropped. Blank uses the connection's own.",
  },
  {
    id: "frequency_penalty",
    label: "Frequency penalty",
    min: -2,
    max: 2,
    step: "0.05",
    hint: "Makes a word less likely the more often it has been used. 0 is off, and a refine rarely needs it.",
  },
  {
    id: "presence_penalty",
    label: "Presence penalty",
    min: -2,
    max: 2,
    step: "0.05",
    hint: "Makes a word less likely once it has been used at all. 0 is off.",
  },
  {
    id: "repetition_penalty",
    label: "Repetition penalty",
    min: 0,
    max: 2,
    step: "0.05",
    hint: "Makes repeated words less likely, under the name local models use. 1 is off. Raising it can work against your own rules.",
  },
];

// A row on the panel, built from its description rather than written out by
// hand at each place one appears. needs is how a row that only makes sense
// under another setting stays out of the way until it does.
type Field = {
  key: string;
  label: string;
  // "text" is one line, "lines" is a box several deep. A list written on one
  // line reads as one setting; the same list stacked reads as several.
  type: "bool" | "num" | "pick" | "lines" | "text";
  hint: string;
  min?: number;
  max?: number;
  // Whole numbers only, named the same as Auto Retry's flag so the two read
  // alike. Without it a box takes decimals, which is what a price needs: every
  // provider quotes a fraction of a unit per million tokens.
  int?: boolean;
  // An option can carry its own `needs`, the same shape as a row's, for a
  // choice only one host offers.
  // `test` is for an option that depends on more than one setting.
  options?: Array<{ value: string; label: string; needs?: { key: string; is?: any; test?: (c: any) => boolean } }>;
  // Shown only while another setting is on, or holds a given value, or one of
  // a list of values. A row that can do nothing where it sits is worse than a
  // row that is not there, and a grayed one still takes up the space and
  // invites the tap.
  needs?: { key: string; is?: any };
  // A second condition, for a row that only makes sense for one host and one
  // second model at the same time. Both have to hold.
  also?: { key: string; is?: any };
  // A condition worked out from several settings at once, such as whether a
  // Flash is the model used. Checked with the two above.
  when?: (c: any) => boolean;
  // How far in it sits under the row it depends on.
  under?: boolean;
  // Shown inside an empty text box, as an example of what goes there. A
  // function when the example depends on another setting, such as which
  // second model is picked.
  placeholder?: string | ((c: any) => string);
  // How many lines deep a "lines" box opens. Three unless a field's usual
  // content needs more to be read without scrolling.
  rows?: number;
};

// The note about the stand-ins, on the Guardrails tab. Named here rather than
// written inside its card, so the line about a moved default can be checked
// against its label.
const PROTECT_NOTE_FIELD: Field = {
  key: "protectNote",
  label: "What the model is told about the stand-ins",
  type: "lines",
  rows: 4,
  needs: { key: "protectOn" },
  hint: "Goes in {{protect_notes}} when something was hidden. Name the stand-in shape, [[AR1]], so the model keeps each one.",
};

// How the model is told to write its edits, under Answer with edits on the
// Guardrails tab.
const EDITS_FORMAT_FIELD: Field = {
  key: "editsFormat",
  label: "How the model is told to write its edits",
  type: "lines",
  rows: 6,
  needs: { key: "answerEdits" },
  under: true,
  hint: "Goes in {{edits_format}}. Keep the <EDITS>, <edit>, <find> and <put> tags, since those are what is read back.",
};

// Two-model mode. Everything under the first row waits on it.
const JUDGE_FIELDS: Field[] = [
  {
    key: "judgeMode",
    label: "How many models",
    type: "pick",
    options: [
      { value: "one", label: "One: every reply is refined" },
      { value: "two", label: "Two: a second model picks the replies to refine" },
    ],
    hint: "With two, a second model reads each reply first, and only the ones it picks are refined. It uses a Decision connection.",
  },
  {
    // Filled with the reader's Decision connections, the same way Refine using
    // is filled with their connections. See fieldRow.
    key: "judgeConnection",
    label: "Which Decision connection",
    type: "pick",
    options: [],
    // Cut filler asks through it too, and has its own row for it, under
    // its switch. See FILLER_CONNECTION.
    when: (c) => c.judgeMode === "two",
    hint: "Set these up under Decision models in Lumiverse's Connections panel. Lumiverse keeps the key.",
  },
  {
    key: "judgeChecks",
    label: "What the second model checks",
    type: "lines",
    rows: 10,
    needs: { key: "judgeMode", is: "two" },
    hint: "One check per line, each a statement about the reply, written like the ones already here. The second model says how likely each one is true.",
  },
  {
    key: "judgeOver",
    label: "Refine when a check reaches",
    type: "num",
    int: true,
    min: 1,
    max: 99,
    needs: { key: "judgeMode", is: "two" },
    hint: "A percentage, " + CONFIG.judgeOver + " by default. Lower refines more replies, higher refines fewer.",
  },
  {
    key: "judgeWorn",
    label: "Also check for worn-out phrases",
    type: "bool",
    needs: { key: "judgeMode", is: "two" },
    hint: "Asks the second model whether the reply uses a phrase this chat has worn out. Needs Find phrases this chat has worn out, on the Guardrails tab.",
  },
  {
    key: "judgeWornCheck",
    label: "How it asks",
    type: "lines",
    rows: 2,
    needs: { key: "judgeWorn" },
    under: true,
    hint: "The check sent with the list. Name the list worn_phrases and the reply reply, each with a backtick on both sides.",
  },
  {
    key: "judgeBefore",
    label: "Also compare with the reply before it",
    type: "bool",
    needs: { key: "judgeMode", is: "two" },
    hint: "Off by default. On, the reply before it is sent too, and the second model checks whether this one repeats it.",
  },
  {
    key: "judgeBeforeChecks",
    label: "What it compares",
    type: "lines",
    rows: 7,
    needs: { key: "judgeBefore" },
    under: true,
    hint: "One check per line. Name this reply reply and the one before it previous_reply, each with a backtick on both sides.",
  },
  {
    key: "judgeByHand",
    label: "Let it check refines you start yourself",
    type: "bool",
    needs: { key: "judgeMode", is: "two" },
    hint: "Off by default, so a refine you start goes straight to the refine model. On, the second model reads the reply first and may skip it.",
  },
  {
    key: "judgeAfter",
    label: "Have it check the rewrite",
    type: "bool",
    needs: { key: "judgeMode", is: "two" },
    hint: "Off by default. The second model also reads the rewrite. If a check still reaches your line, the reply is refined once more.",
  },
  {
    key: "judgeFoundLead",
    label: "What the refine model is told about the checks",
    type: "lines",
    rows: 5,
    needs: { key: "judgeMode", is: "two" },
    hint: "Goes before the checks in {{checks_found}}. {{second_model}} is the second model's name and {{checks_line}} is your line.",
  },
];

// Every field that another can hang off, by key, so a row can ask whether the
// row it waits on is showing itself. Filled in below, once the lists exist.
const FIELD_BY_KEY: Record<string, Field> = {};

const COST_FIELDS: Field[] = [
  {
    key: "connectionId",
    label: "Refine using",
    type: "pick",
    options: [{ value: "", label: "The model I am chatting with" }],
    hint: "A rewrite does not need your roleplay model. A cheaper or faster connection here saves the most.",
  },
  {
    key: "thinkingMode",
    label: "Let it think first",
    type: "pick",
    options: [
      { value: "off", label: "No, keep it quick" },
      { value: "inherit", label: "Whatever my connection is set to" },
      { value: "custom", label: "Yes, and I will say how much" },
    ],
    hint: "Off by default, since rewriting rarely needs thinking and thinking costs more. “Whatever my connection is set to” uses its own setting.",
  },
  {
    key: "thinkingEffort",
    label: "How much thinking",
    type: "pick",
    needs: { key: "thinkingMode", is: "custom" },
    under: true,
    options: [
      { value: "auto", label: "Auto, whatever the provider does" },
      { value: "none", label: "None" },
      { value: "minimal", label: "Minimal" },
      { value: "low", label: "Low" },
      { value: "medium", label: "Medium" },
      { value: "high", label: "High" },
      { value: "xhigh", label: "Extra high" },
      { value: "max", label: "Max" },
    ],
    hint: "Only used with the last choice above. Each provider decides what each level means. A rewrite rarely needs more than low.",
  },
  {
    key: "timeoutSecs",
    int: true,
    label: "Give up waiting after (seconds)",
    type: "num",
    min: 0,
    max: 3600,
    hint: "A refine that takes longer is canceled, and the reply is left as it was. Up to an hour. At 0, it waits the full hour.",
  },
  {
    key: "waitFit",
    label: "Fit the wait to the model",
    type: "bool",
    hint: "On by default. A model on your own computer or network gets five times as long. Thinking set to medium or higher gets 1.5 to 3 times as long. Off: the wait above is used as it is.",
  },
  // Prices, so a token count can be shown as the number people actually want.
  // Nothing here knows what a model costs and no two providers agree, so the
  // figure comes from the reader. Both at 0 leaves every cost line off.
  {
    key: "costIn",
    label: "Input price, per million tokens",
    type: "num",
    min: 0,
    max: 10000,
    hint: "Your provider's input price per million tokens. Type the number, like 5 or 0.075, or paste the whole line. At 0, no cost is worked out.",
  },
  {
    key: "costOut",
    label: "Output price, per million tokens",
    type: "num",
    min: 0,
    max: 10000,
    hint: "Your provider's output price per million tokens, for the text the model writes. Type the number, or paste the whole line.",
  },
];

// The rows under Cut filler from each reply, on the Guardrails tab.
// Cut filler asks through the same Decision connection as two models, so
// this row is the same setting as the one on the Model tab. It sits under
// Cut filler's switch, so Cut filler shows its connection with one model too.
const FILLER_CONNECTION: Field = {
  key: "judgeConnection",
  label: "Which Decision connection",
  type: "pick",
  options: [],
  needs: { key: "fillerOn" },
  under: true,
  hint: "Cut filler asks through it. The same one is used for two models, on the Model tab.",
};

const FILLER_FIELDS: Field[] = [
  {
    key: "fillerAsk",
    label: "Ask before cutting",
    type: "bool",
    needs: { key: "fillerOn" },
    under: true,
    hint: "Off by default. On, the cuts wait for your yes, the same way Ask before saving a refine does.",
  },
  {
    key: "fillerOver",
    int: true,
    label: "Cut when it is at least this sure (%)",
    type: "num",
    min: 1,
    max: 100,
    needs: { key: "fillerOn" },
    under: true,
    hint: "70 by default. Lower cuts more sentences, and more of them by mistake.",
  },
  {
    key: "fillerTalk",
    label: "Leave dialogue alone",
    type: "bool",
    needs: { key: "fillerOn" },
    under: true,
    hint: "On by default. A sentence with dialogue in it is not sent or cut.",
  },
  {
    key: "fillerCutMax",
    int: true,
    label: "Most of a reply it may take out (%)",
    type: "num",
    min: 1,
    max: 100,
    needs: { key: "fillerOn" },
    under: true,
    hint: "30 by default. The surest sentences go first. A reply is never emptied.",
  },
  {
    key: "fillerCheck",
    label: "What it asks about each sentence",
    type: "lines",
    rows: 5,
    needs: { key: "fillerOn" },
    under: true,
    hint: "{{sentence}} is where each sentence goes. The whole reply is sent with it, named reply.",
  },
  {
    key: "fillerEnds",
    label: "Trim the end of a sentence",
    type: "bool",
    needs: { key: "fillerOn" },
    under: true,
    hint: 'On by default. The part after the last comma, dash, "and" or "but" in a sentence can go on its own.',
  },
  {
    key: "fillerEndOver",
    int: true,
    label: "Cut an end when it is at least this sure (%)",
    type: "num",
    min: 1,
    max: 100,
    needs: { key: "fillerOn" },
    also: { key: "fillerEnds" },
    under: true,
    hint: "60 by default. An end that is sure enough goes alone, even when the whole sentence is sure enough too.",
  },
  {
    key: "fillerEndCheck",
    label: "What it asks about the end of a sentence",
    type: "lines",
    rows: 5,
    needs: { key: "fillerOn" },
    also: { key: "fillerEnds" },
    under: true,
    hint: "{{end}} is where the end goes, and {{sentence}} is the whole sentence.",
  },
];

// The rows under Fresh names, on the Guardrails tab. Its connection row is
// the same setting as Cut filler's and the Model tab's.
const NAMES_BY: Field = {
  key: "namesBy",
  label: "How it works out each name",
  type: "pick",
  options: [
    { value: "free", label: "Free: from the list and the story, no model" },
    { value: "hybrid", label: "Hybrid: asks the Decision model only when unsure" },
    { value: "model", label: "Always ask the Decision model" },
  ],
  needs: { key: "namesOn" },
  under: true,
  hint: "Free costs nothing. Hybrid and Always ask cost one Decision call for a reply with a new name.",
};

const NAMES_CONNECTION: Field = {
  key: "judgeConnection",
  label: "Which Decision connection",
  type: "pick",
  options: [],
  needs: { key: "namesOn" },
  when: (c) => c.namesBy !== "free",
  under: true,
  hint: "Fresh names asks through it. The same one is used for two models and for Cut filler.",
};

const NAMES_FIELDS: Field[] = [
  {
    key: "namesList",
    label: "Stock names",
    type: "lines",
    rows: 8,
    needs: { key: "namesOn" },
    under: true,
    hint: "One per line, with its kind in brackets: woman, man, person, family or place. One the chat already uses is left alone.",
  },
  {
    key: "namesWhat",
    label: "What it asks about each name",
    type: "lines",
    rows: 6,
    needs: { key: "namesOn" },
    when: (c) => c.namesBy !== "free",
    under: true,
    hint: "{{name}} is where the name goes. The whole reply is sent with it, named reply.",
  },
  {
    key: "namesWhere",
    label: "What it asks about the naming tradition",
    type: "lines",
    rows: 4,
    needs: { key: "namesOn" },
    when: (c) => c.namesBy !== "free",
    under: true,
    hint: "{{name}} is where the name goes. The answers are the naming traditions ticked below.",
  },
];

const LIMIT_FIELDS: Field[] = [
  {
    key: "maxGrowthPct",
    int: true,
    label: "Longest a rewrite may get (%)",
    type: "num",
    min: 0,
    max: 500,
    hint: "A rewrite more than this much longer than the reply is dropped, since it added new events. 0 allows any length.",
  },
  {
    key: "minShrinkPct",
    int: true,
    label: "Shortest a rewrite may get (%)",
    type: "num",
    min: 0,
    max: 99,
    hint: "A rewrite more than this much shorter than the reply is dropped, since it lost writing. 0 allows any length.",
  },
  {
    key: "refineAgain",
    label: "Refine something that has been refined before",
    type: "bool",
    hint: "Off by default, so the same words are only refined once. A swipe, regenerate or edit always counts as new words.",
  },
  {
    key: "refineGreeting",
    label: "Refine the greeting",
    type: "bool",
    hint: "Off by default. On, a button or Refine every reply here can refine a greeting, such as the first message of a chat. The automatic pass never does.",
  },
  {
    key: "asSwipe",
    label: "Add the refine as a swipe instead of writing over the reply",
    type: "bool",
    hint: "Off by default. On, the rewrite is added as a new swipe, and the original stays one swipe back.",
  },
  {
    key: "passMode",
    label: "How many passes a refine makes",
    type: "pick",
    options: [
      { value: "one", label: "One pass" },
      { value: "many", label: "Several passes, one after another" },
    ],
    hint: "One by default. Several runs your saved presets in order, one model call each.",
  },
  {
    key: "passNames",
    label: "The passes, in order",
    type: "lines",
    needs: { key: "passMode", is: "many" },
    under: true,
    hint: "Preset names, one per line, up to six, used top to bottom. Each pass is one model call. Empty uses your usual prompt for replies, once.",
  },
  {
    key: "passNamesYours",
    label: "The passes for your messages, in order",
    type: "lines",
    needs: { key: "passMode", is: "many" },
    under: true,
    hint: "Optional. Preset names, one per line, up to six, used in order on your own messages. Empty uses your usual prompt for your messages, once.",
  },
  {
    key: "passOwnModel",
    label: "Each pass uses its preset's model setup",
    type: "bool",
    needs: { key: "passMode", is: "many" },
    under: true,
    hint: "Off by default. On, a pass whose preset has a model setup runs on that setup. The other passes use the Model tab.",
  },
  {
    key: "wornOn",
    label: "Find phrases this chat has worn out",
    type: "bool",
    hint: "Off by default. On, {{overused}} lists phrases the narration in this chat keeps repeating. No extra call is made.",
  },
  {
    key: "wornBack",
    label: "How many replies to look across",
    type: "num",
    int: true,
    min: 5,
    max: 200,
    needs: { key: "wornOn" },
    under: true,
    hint: "Counting back from the one being refined. Fewer follows the last stretch of writing; more finds a habit that has been there all along.",
  },
  {
    key: "wornLeast",
    label: "How many replies a phrase has to be in",
    type: "num",
    int: true,
    min: 2,
    max: 20,
    needs: { key: "wornOn" },
    under: true,
    hint: "With 3, a phrase has to appear in 3 different replies to count. Repeats inside one reply never count.",
  },
  {
    key: "wornFine",
    label: "Phrases to leave alone",
    type: "lines",
    needs: { key: "wornOn" },
    under: true,
    hint: "One per line. A repeated line can be the point of a story rather than a habit, and anything here is never reported.",
  },
  {
    key: "keepOriginal",
    label: "Keep what a refine replaced",
    type: "bool",
    hint: "On by default, and what makes Put it back possible. Held in memory on your server, so a reload keeps it.",
  },
  {
    key: "keepPutBack",
    label: "Keep them through an update",
    type: "bool",
    under: true,
    needs: { key: "keepOriginal" },
    hint: "Off by default. Saves the replies you can put back on your server, so an update or a restart does not clear them.",
  },
  {
    key: "confirmBeforeSave",
    label: "Ask before saving a refine",
    type: "bool",
    hint: "Off by default. On, every refine shows you both versions and waits for a yes.",
  },

  {
    key: "toast",
    label: "Lumiverse notification when a refine finishes",
    type: "bool",
    hint: "Off by default. A short Lumiverse notification each time a refine or Cut filler finishes, saying which one. The before and after card can cover it, depending on Lumiverse's Toast position.",
  },
];
for (const f of [...SHIELD_FIELDS, ...GUARD_FIELDS, ...WIDGET_FIELDS, ...JUDGE_FIELDS, ...COST_FIELDS, ...LIMIT_FIELDS])
  FIELD_BY_KEY[f.key] = f;

// ---- color, and staying readable on a theme nobody here has seen ----
// Everything is styled from the host's --lumiverse-* variables so it arrives in
// the reader's theme. That is most of the job and not all of it: a theme can
// set a near-white accent, or a panel color close to its own text, and a rule
// that looked right on the stock dark theme comes out as a blank rectangle.
//
// So nothing here guesses at another variable to fix a color. It reads what
// the browser actually painted and steps in only when two colors are genuinely
// too close. A theme that already reads well keeps its own colors exactly.
//

// The four below are pure, so a theme with a light accent can be checked
// without a browser.
interface Rgb { r: number; g: number; b: number; a: number }

// Color codes for the color editor. A code is #rrggbb, typed with or
// without the #, or the three-letter short form.
function rgbHex(r: number, g: number, b: number): string {
  const two = (n: number) => ("0" + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
  return "#" + two(r) + two(g) + two(b);
}
function colorCode(typed: string): string | null {
  const t = String(typed || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(t)) return "#" + t.toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(t)) return "#" + t.split("").map((c) => c + c).join("").toLowerCase();
  return null;
}
function hexHsl(hex: string): { h: number; s: number; l: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}
function hslHex(h: number, s: number, l: number): string {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

// getComputedStyle hands colors back as rgb() or rgba() and nothing else, so
// those forms are the whole of what needs parsing. Anything else is unknown,
// and unknown means leave it alone.
function parseColor(input: any): Rgb | null {
  const s = String(input == null ? "" : input).trim();
  // A color mixed with color-mix is read back in this form, with each
  // channel from 0 to 1.
  const mixed = s.match(/^color\(\s*srgb\s+([^)]+)\)$/i);
  if (mixed) {
    const p = mixed[1].replace(/\//g, " ").split(/\s+/).filter(Boolean);
    if (p.length < 3) return null;
    const one = (t: string) => (t.indexOf("%") >= 0 ? parseFloat(t) / 100 : parseFloat(t));
    const r = one(p[0]) * 255, g = one(p[1]) * 255, b = one(p[2]) * 255;
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    const a = p.length > 3 ? one(p[3]) : 1;
    return { r: r, g: g, b: b, a: Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1 };
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (!m) return null;
  const parts = m[1].replace(/\//g, " ").replace(/,/g, " ").split(/\s+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (t: string, max: number) => {
    const v = t.indexOf("%") >= 0 ? (parseFloat(t) / 100) * max : parseFloat(t);
    return Number.isFinite(v) ? v : NaN;
  };
  const r = num(parts[0], 255), g = num(parts[1], 255), b = num(parts[2], 255);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  let a = 1;
  if (parts.length > 3) {
    const v = num(parts[3], 1);
    a = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  }
  return { r: r, g: g, b: b, a: a };
}

// How much of the raised color each of the two layers under a card holds,
// so that the two together cover `solid` per cent of what is behind them.
// One layer covers a, and two cover 1 - (1 - a) * (1 - a), so each layer is
// 1 - sqrt(1 - solid). Anything that is not a number is the default, 60.
function boxLayer(solid: any): string {
  const n = solid === "" || solid == null ? NaN : Number(solid);
  const s = Number.isFinite(n) ? Math.min(100, Math.max(0, n)) / 100 : 0.6;
  return (100 * (1 - Math.sqrt(1 - s))).toFixed(1) + "%";
}

// One color laid over another, which is what a translucent panel over a
// translucent drawer over the page actually is.
function blendColor(top: Rgb, under: Rgb): Rgb {
  const a = top.a + under.a * (1 - top.a);
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, u: number) => (t * top.a + u * under.a * (1 - top.a)) / a;
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: a };
}

function relLuminance(c: Rgb): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const x = relLuminance(a), y = relLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Below this, text is repainted toward white or black, whichever reads better
// on what is behind it.
//
// These are the two numbers the standard actually gives, and the panel used one
// number for both: 3.2, which is the large-text figure applied to 12px labels.
// Everything from 3.2 to 4.5 passed, and that band is exactly where a quiet
// color on a quiet surface lives, so a timestamp at 3.77 and a button label at
// 4.33 were being called readable. Which number a line gets is decided by its
// own size, since that is what the standard measures.
const TEXT_FLOOR = 4.5;
const BIG_TEXT_FLOOR = 3;
// What counts as large: the standard's 18pt, or 14pt once it is bold.
const BIG_PX = 24;
const BIG_BOLD_PX = 18.66;
// How far past the floor a repair aims. Small on purpose: this is headroom for
// rounding, not a second opinion about what is readable.
const CLEARANCE = 1.05;

function floorFor(cs: any): number {
  const px = parseFloat(cs.fontSize) || 16;
  const weight = parseInt(cs.fontWeight, 10) || 400;
  const big = px >= BIG_PX || (weight >= 700 && px >= BIG_BOLD_PX);
  return big ? BIG_TEXT_FLOOR : TEXT_FLOOR;
}
// A filled button whose fill is this close to the surface behind it reads as
// plain text however legible its label is, so it is given an edge instead. Low
// enough that a merely quiet accent is left alone.
const FILL_FLOOR = 1.45;
const WHITE: Rgb = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgb = { r: 0, g: 0, b: 0, a: 1 };
const PAGE_FALLBACK: Rgb = { r: 24, g: 20, b: 34, a: 1 };

// The color to repaint a failing line, given what is behind it, the ratio it
// has to reach, and the color it already has.
//
// The smallest step toward white or black that clears the floor, rather than a
// jump to one of them. The panel says things at three volumes on purpose: a
// heading, a label, and a quiet aside underneath. Repainting every failing line
// to the same near-white would flatten all three into one, so a hint that only
// needs nudging keeps its own volume. Where the existing color is not known,
// or where nothing on this surface reaches the floor, it takes the most
// readable color there is.
function betterInk(back: Rgb, want?: number, from?: Rgb): { color: string; ratio: number } {
  const onWhite = contrastRatio(WHITE, back);
  const onBlack = contrastRatio(BLACK, back);
  const toward = onWhite >= onBlack ? WHITE : BLACK;
  const most = Math.max(onWhite, onBlack);
  // Softened a little, because full white on a dark panel is harsher than
  // anything the theme itself draws. Only while it still clears the floor: the
  // softening costs about a tenth of the ratio, which is enough to drop a label
  // from 4.5 to 4.46. When the softened one falls short the solid color is
  // used, which is the whole point of repainting in the first place.
  const soft = toward === WHITE
    ? { color: "rgba(255,255,255,0.94)", ink: { r: 255, g: 255, b: 255, a: 0.94 } as Rgb }
    : { color: "rgba(0,0,0,0.9)", ink: { r: 0, g: 0, b: 0, a: 0.9 } as Rgb };
  const softRatio = contrastRatio(blendColor(soft.ink, back), back);
  // Cleared with room to spare rather than exactly. Two ways of working out
  // what is behind an element differ in the last decimal, depending on which
  // ancestor is treated as the opaque one, so a repair that lands on 4.53 is a
  // repair somebody else measures at 4.46 and calls a failure. The margin is
  // free: it decides between a black at nine tenths and a black at ten.
  const full =
    want && softRatio < want * CLEARANCE
      ? { color: toward === WHITE ? "#fff" : "#000", ratio: most }
      : { color: soft.color, ratio: softRatio };
  if (!from || !want || most <= want) return full;
  const start = blendColor(from, back);
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const mix: Rgb = {
      r: start.r + (toward.r - start.r) * t,
      g: start.g + (toward.g - start.g) * t,
      b: start.b + (toward.b - start.b) * t,
      a: 1,
    };
    const got = contrastRatio(mix, back);
    if (got >= want)
      return {
        color:
          "rgb(" + Math.round(mix.r) + "," + Math.round(mix.g) + "," + Math.round(mix.b) + ")",
        ratio: got,
      };
  }
  return full;
}

// What an element is really sitting on. A panel is usually a solid color with
// the theme's translucent tint laid over it as a gradient, and backgroundColor
// reports only the color underneath. So the first stop of a gradient is read
// too: these tints are one color repeated, so the first stop is the whole
// story.
// The caller usually has the computed style in hand already, and reading it a
// second time for the same element is the single most repeated thing the
// readability sweep does.
function surfaceOf(el: any, style?: any): Rgb | null {
  try {
    const cs = style || getComputedStyle(el);
    const base = parseColor(cs.backgroundColor);
    const img = String(cs.backgroundImage || "");
    if (img && img !== "none") {
      const stop = img.match(/rgba?\([^)]+\)|color\(\s*srgb[^)]+\)/i);
      const tint = stop ? parseColor(stop[0]) : null;
      if (tint) return base ? blendColor(tint, base) : tint;
    }
    return base;
  } catch (_) {
    return null;
  }
}

// Set while the panel is being measured and empty the rest of the time. An
// element's backdrop is its own surface over its parent's, so the parent's
// answer is nearly all of the work. Without this, measuring three hundred
// elements ten deep read the computed style four and a half thousand times,
// which was most of the delay between pressing something and the panel coming
// back.
//
// Only surface colors go in here. The sweep writes text color and border
// color and nothing else, so nothing cached can go stale while it runs.
let backdropSeen: Map<any, Rgb> | null = null;

// An element's own surface over whatever is behind it, down to the first opaque
// one.
function backdropOf(el: any, style?: any): Rgb {
  const seen = backdropSeen;
  if (seen) {
    const had = seen.get(el);
    if (had) return had;
  }
  let out: Rgb;
  const c = surfaceOf(el, style);
  if (c && c.a >= 0.999) out = c;
  else {
    const up = el && el.parentElement;
    const under = up ? backdropOf(up) : PAGE_FALLBACK;
    out = c && c.a > 0 ? blendColor(c, under) : under;
  }
  if (seen) seen.set(el, out);
  return out;
}

// A ring with a gap, turned by the stylesheet rather than by a timer.
// The extension's mark: an eye.
//
// What this does to a reply is read it and put it back in better words, and an
// eye is the part of that anybody can see happening. It also gives the mark
// three things to say with one shape, which a row of lines and a sparkle could
// not: shut while nothing is running, open while it is on, and reading while a
// refine is in flight.
//
// One SVG in every case, with the state as a class on it rather than a
// different icon per state. A swapped icon throws the old element away, and an
// element that was replaced cannot animate from what it was: the lid would pop
// open instead of opening.
//
// The shut lid is the open eye's width with three short lashes under it. A
// plain curve on its own reads as a smile at 20 pixels, which is the size most
// of these are drawn at.
// How long the lid takes to open or shut. The same easing and roughly the same
// length as everything else that answers a press, so the eye settles with the
// rest of the button rather than on its own clock.
const EYE_MS = 260;

// The blink a refine ends on, and the shut after it.
const EYE_DONE_MS = 900;

// Shutting on being called off. Quicker than finishing, because that is what
// being stopped is.
const EYE_STOP_MS = 420;

// Long enough that a normal tap never reaches it, short enough that holding the
// button does not feel broken. Auto Retry holds for the same length.
const HOLD_MS = 500;

// How long a short line that something was done, such as Saved., stays
// before it goes by itself. The same in Auto Retry and Auto Foley.
const BRIEF_SAID_MS = 4000;
// A line this new stays through a press, so the press that set it does not
// take it away.
const SAID_HOLD_MS = 300;

// How long the ring takes to close. Shorter than the hold on purpose.
//
// The timer starts the moment the finger lands. The ring cannot: it is a CSS
// transition, and a transition only begins once the browser has recalculated
// style for the attribute that started it, which is the next frame at best and
// later than that on a busy page. Given the same length as the hold, the timer
// always won by that gap, the menu opened, and the ring was wiped back a few
// per cent short of closed. Landing early is the fix, because a ring that
// closed and then waited a moment reads as finished, and one cut off at 95 per
// cent reads as broken.
const HOLD_RING_MS = HOLD_MS - 70;

// How far a finger may drift and still be holding rather than dragging.
const HOLD_SLOP = 10;

// How long a press has to last before the ring is drawn at all. A tap is over
// well inside this, so tapping shows nothing and the two gestures stay apart:
// a ring on screen means a hold is running. Without the wait every tap flashed
// a ring, which read as the button not knowing which one you meant.
//
// It only holds back the fade. The ring is already filling underneath, so when
// it does appear it appears at how far through the hold you actually are.
const HOLD_RING_WAIT = 150;

// The ring that fills while the button is held down. A hold opens the menu, and
// without the ring the half second before the menu appears looks like a tap
// that did nothing.
//
// Its own square rather than part of the mark: this belongs to the button's
// edge, and the mark is drawn at about half the button's width. The viewBox is
// 100 wide whatever size the button is, so one set of numbers covers every size,
// and the stroke is held at 2 real pixels rather than scaled with the box, so it
// looks the same on a 28px button and a 96px one.
//
// Auto Retry draws the same ring the same way.
const HOLD_RING_R = 47;
const HOLD_RING_LEN = (2 * Math.PI * HOLD_RING_R).toFixed(1);

function holdRingSvg(): string {
  return (
    '<svg class="arf-hold" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
    '<circle cx="50" cy="50" r="' + HOLD_RING_R + '" fill="none" stroke="currentColor"' +
    ' stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" />' +
    "</svg>"
  );
}
const EYE_OPEN = "M3 12C6.5 6.6 17.5 6.6 21 12 17.5 17.4 6.5 17.4 3 12Z";
const EYE_SHUT =
  "M3 12Q12 15.1 21 12M7.2 15l-.5 1.1M12 15.8v1.3M16.8 15l.5 1.1";

// An eye rests shut and opens to a pointer. Nothing wakes.
//
// Waking was tried and taken out. A CSS animation replays whenever its element
// is built again, and every mark here is built again by something: the panel
// redraws on a tab change, the host redraws the drawer tab when you move
// between extensions, the button under a message is built again for each new
// reply, and the two selection buttons are built the moment you highlight
// something and thrown away when you let go. There was no mark left that a wake
// would fire on once rather than over and over, so the movement only ever read
// as the marks flickering out of step with each other.
//
// "shut" is for a mark that carries its own state, which is the floating
// button: it rests shut because nothing is running, and a pointer on it changes
// nothing.
function eyeIcon(state?: "shut" | "read", size?: number): string {
  const px = String(size || 20);
  const how = state ? " arf-eye-" + state : " arf-opens";
  return (
    '<svg class="arf-eye' + how + '" viewBox="0 0 24 24" ' +
    'width="' + px + '" height="' + px + '" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<g class="arf-eye-ball">' +
    '<path d="' + EYE_OPEN + '" />' +
    '<circle class="arf-eye-pupil" cx="12" cy="12" r="2.7" fill="currentColor" stroke="none" />' +
    "</g>" +
    '<path class="arf-eye-lid" d="' + EYE_SHUT + '" />' +
    "</svg>"
  );
}

// The part you selected, refined: the same eye with a bracket at either side of
// it, so the pair reads as "all of it" and "this much of it" rather than as two
// unrelated marks. The eye is drawn narrower to leave the brackets room.
//
// Built from the same classes as the plain mark, so it is shut at rest, wakes
// when it is drawn and opens to a pointer along with the rest of them. The
// brackets sit outside the group that moves: they are what the eye is looking
// at, so they stay put while it opens.
function partIcon(state?: "read"): string {
  // On the floating button it is drawn already reading, since it is only put
  // there while it is the thing running. Everywhere else it is a button's mark
  // and rests like the rest of them.
  const how = state === "read" ? "arf-eye arf-eye-read" : "arf-eye arf-opens";
  return (
    '<svg class="' + how + '" viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<g class="arf-eye-ball">' +
    '<path d="M5.6 12C8.6 7.7 15.4 7.7 18.4 12 15.4 16.3 8.6 16.3 5.6 12Z" />' +
    '<circle class="arf-eye-pupil" cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />' +
    "</g>" +
    '<path class="arf-eye-lid" d="M5.6 12Q12 14.4 18.4 12M8.6 14.3l-.4.9M12 15v1.1M15.4 14.3l.4.9" />' +
    '<path d="M2.9 8.8V15.2" opacity="0.55" />' +
    '<path d="M21.1 8.8V15.2" opacity="0.55" />' +
    "</svg>"
  );
}

// Scissors, because that is what taking a selection out is.
//
// Still, and meant to be. Taking a selection out asks no model anything and is
// over the moment it is pressed, so there is no stretch of time for a mark to
// fill. The eye moves because a refine takes long enough to be waited on.
function snipIcon(): string {
  return (
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="6" cy="6" r="2.6" /><circle cx="6" cy="18" r="2.6" />' +
    '<path d="M8.2 7.6L20 18" /><path d="M8.2 16.4L20 6" />' +
    "</svg>"
  );
}

// The mark, at rest. Every place that draws the extension rather than a state
// of it: the drawer tab, the menus, the buttons the host hands out.
//
// Quiet, not waking. Every one of these is drawn by the host, and the host
// redraws them whenever it likes: moving between one extension's drawer and
// another puts a fresh element on the screen, and a fresh element replays a CSS
// animation from the start. The mark blinked every time somebody changed
// drawers. Waking is only safe where this extension creates the element itself
// and knows it will not be replaced, which is the button under a message.
function refineIcon(): string {
  return eyeIcon();
}

export function setup(ctx: Ctx, overrides?: any) {
  // How many leaves are running, and whether a paint waited for them. Set
  // first, since anything can paint.
  let leaving = 0;
  let paintOwed = false;
  let leaveGen = 0;
  // Something the reader just added that the next paint draws for the first
  // time, found by this selector. That paint opens it with motion, alone.
  let arriving: string | null = null;
  const disposers: Array<() => void> = [];
  // Notifications that came while nobody was looking, at most five, since
  // Lumiverse shows no more than that in ten seconds from one extension.
  const HELD_NOTES = 5;
  const heldNotes: Array<{ kind: string; text: string }> = [];
  // Which word swaps are open, and what the swap search holds. Kept while
  // the panel is drawn again, and not saved: a fold is how the list is being
  // looked at, not a setting.
  const swapsOpen = new Set<any>();
  let swapSearch = "";
  // Set once this copy has been shut down. An update made while the page stays
  // open can leave a button of this copy on the page after that.
  let tornDown = false;
  // Parts the readability pass could not measure because they were off the
  // page, and the observer that sees them come back. See owedInk.
  const inkOwed = new Set<HTMLElement>();
  let inkEye: ResizeObserver | null = null;
  const cfg: any = Object.assign({}, CONFIG);

  function loadSaved(): any {
    try {
      if (typeof localStorage === "undefined") return {};
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }
  // Whether this browser held settings when the panel started, read before
  // anything here can write them. With none here and none on the account,
  // this is a new install.
  const saved = loadSaved();
  const savedHere = Object.keys(saved).length > 0;
  // Old names are carried on what was saved, before the defaults are under it,
  // so a setting that was never saved still reads as missing.
  Object.assign(cfg, carryOldNames(Object.assign({}, saved, overrides || {})));

  // Settings written under a name this version no longer uses. Read across once
  // and the old name dropped, so upgrading keeps what the old one was holding
  // rather than starting again from nothing.
  //
  // builtInSeen was shippedSeen. It holds which built-in prompts you were last
  // shown, and losing it would swallow the one line saying they changed.
  function carryOldNames(into: any) {
    if (!into || typeof into !== "object") return into;
    // The two word colors, saved under their British names before the panel
    // moved to American spelling. Those names are read here and nowhere else.
    for (const [was, now] of [["cutColour", "cutColor"], ["addColour", "addColor"]]) {
      if (was in into) {
        if (!(now in into)) into[now] = into[was];
        try {
          delete into[was];
        } catch (_) {}
      }
    }
    if (!into.builtInSeen && into.shippedSeen) into.builtInSeen = into.shippedSeen;
    try {
      delete into.shippedSeen;
    } catch (_) {}
    // Settings from before the second model went through a Decision
    // connection. Each built-in second model had its own line, so the line of
    // the one picked is the line that was in use. Jev's line was judgeOver
    // already. A line kept per size, such as Clef Flash's, is not carried.
    // The rest of those settings name hosts, models and addresses that are
    // gone, and are dropped with every other name this version does not have.
    if (typeof into.judgeWho === "string" && into.judgeWho !== "jev") {
      const was = Number(into[into.judgeWho + "Over"]);
      if (Number.isFinite(was) && was >= 1 && was <= 99) into.judgeOver = was;
    }
    try {
      delete into.judgeWho;
    } catch (_) {}
    // A list saved as the text of its box, which is how the box used to save
    // it. Read back as the list it always meant to be.
    for (const k of ["passNames", "passNamesYours", "wornFine"]) if (typeof into[k] === "string") into[k] = linesOf(into[k]);
    // A built-in prompt picked or chained under the name it had before.
    for (const k of ["presetPick", "presetPickYours"]) if (k in into) into[k] = renamedBuiltIn(into[k]);
    if (Array.isArray(into.passNames)) into.passNames = into.passNames.map(renamedBuiltIn);
    if (Array.isArray(into.passNamesYours)) into.passNamesYours = into.passNamesYours.map(renamedBuiltIn);
    return into;
  }

  // A panel with nothing saved is a fresh install, and a fresh install is
  // already on the prompts this build has. Stamped here rather than
  // left empty, so the first change after today is the first thing anybody is
  // told about. An install from before this existed is stamped the same way and
  // hears nothing about changes it cannot be shown.
  if (!cfg.builtInSeen) cfg.builtInSeen = BUILT_IN_MARK;

  // Settings arriving from the account, checked key by key against the shape
  // the default says they should be. The account copy is written by this same
  // extension, but it can be older than this version, half written by a save
  // that failed, or edited by hand, and a panel that cannot be drawn is a worse
  // outcome than a setting that falls back to its default.
  function coerceSaved(s: any): Record<string, any> {
    const out: Record<string, any> = {};
    if (!s || typeof s !== "object") return out;
    for (const key of Object.keys(CONFIG)) {
      if (!(key in s)) continue;
      const want = (CONFIG as any)[key];
      const got = (s as any)[key];
      if (key === "blocks" || key === "userBlocks") {
        if (!Array.isArray(got)) continue;
        out[key] = got
          .filter((b: any) => b && typeof b === "object" && b.id)
          .slice(0, 40)
          .map((b: any) => ({
            id: String(b.id),
            on: b.on !== false,
            role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
            text: blockText(b.text),
            name: b.name == null ? "" : String(b.name),
          }));
      } else if (key === "samplers") {
        if (!got || typeof got !== "object" || Array.isArray(got)) continue;
        const clean: Record<string, number> = {};
        for (const f of SAMPLER_FIELDS) {
          const v = Number(got[f.id]);
          if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v)) continue;
          clean[f.id] = Math.min(f.max, Math.max(f.min, v));
        }
        out.samplers = clean;
      } else if (key === "blocksShut") {
        // A few hundred, for the folds of every preset kept apart, and made
        // into strings whatever the store held. A fold saved before folds were
        // kept per preset reads "blocks:id", and is taken as the same block
        // with no preset named, which is where it was made.
        if (!Array.isArray(got)) continue;
        out.blocksShut = got
          .slice(-400)
          .map((v: any) => String(v).replace(/^(blocks|userBlocks):/, "$1\n"));
      } else if (key === "swaps") {
        if (!Array.isArray(got)) continue;
        out.swaps = cleanSwaps(got);
      } else if (key === "soundUrl") {
        if (typeof got !== "string") continue;
        out.soundUrl = /^data:audio\//.test(got) && got.length <= SOUND_MAX * 2 ? got : "";
      } else if (typeof want === "boolean") out[key] = !!got;
      else if (typeof want === "number") {
        const v = Number(got);
        if (Number.isFinite(v)) out[key] = v;
      } else if (typeof want === "string") {
        if (typeof got === "string") out[key] = got;
      } else if (Array.isArray(want)) {
        if (Array.isArray(got)) out[key] = got.slice(0, 60);
      }
    }
    return out;
  }

  // Saved as it is changed, and sent to the backend at the same time. There is
  // no Save button here: a drawer tab has no moment where it closes, so a
  // "nothing sticks until you press Save" contract would have nothing to hang
  // on and would only ever surprise somebody who walked away mid-edit.
  //
  // How long a switch is given to finish moving before anything heavier
  // happens. Two things wait on it: the rebuild that catches the rest of the
  // card up, and the host components below.
  const SETTLE_MS = 260;

  // How often the theme is read, for the one kind of change nothing announces:
  // a stylesheet rewritten in place. One computed style a second, against a
  // panel that is unreadable until it notices.
  const THEME_TICK_MS = 1000;

  // The floating button, the buttons on each message and the Extras row are all
  // reconciled from here, and all three are the host's own components, so
  // creating or destroying one is the host's own render. Doing that in the
  // frame a switch was clicked in is what makes that switch look slow, and the
  // three switches that turn those components on and off are the only ones
  // that ever pay for it, which is why the master switch lagged and nothing
  // else did. Measured against a host taking 25ms to mount its button: the
  // master switch's knob stood still for two frames and then jumped, while
  // every other switch started moving in six milliseconds.
  //
  // So it happens once the switch has finished moving, and once for however
  // many settings changed together. Nothing is waiting on it: it brings the
  // page into line with settings that are already saved.
  let extrasTimer: any = null;
  function syncExtrasSoon() {
    if (extrasTimer) return;
    extrasTimer = setTimeout(() => {
      extrasTimer = null;
      syncExtras();
    }, SETTLE_MS);
  }
  disposers.push(() => {
    if (extrasTimer) clearTimeout(extrasTimer);
    extrasTimer = null;
  });

  // The settings as the backend needs them, which is not quite as they are
  // stored. An untouched prompt is stored as nothing, because writing the whole
  // built-in prompt into storage on a fresh install would make every later
  // change to it invisible to anybody who never edited theirs. The backend
  // cannot work with nothing, so it filled the gap with a copy of its own, and
  // that copy is shorter than the one the panel draws: on a fresh install the
  // prompt shown under Prompt was not the prompt that ran.
  //
  // Resolved here instead. What is sent is what the panel is showing, and the
  // backend's own copy goes back to being what it says it is, the last resort
  // for settings that never arrived at all.
  type Preset = { name: string; at: number; settings: Record<string, any>; setup?: string };
  // Declared here rather than beside the code that loads it, because forBackend
  // reads it to turn a pass's name into its blocks and the first settings send
  // can happen before that code has run.
  let presets: Preset[] = [];
  // The saved model setups, declared here for the same reason: a pass can run
  // on the setup its preset names, and forBackend reads them to send it.
  type Setup = { name: string; at: number; settings: Record<string, any> };
  let setups: Setup[] = [];

  // The prompt one pass runs, looked up the same way for what is sent and for
  // the line under the box, so the two cannot disagree. Your presets first,
  // so one saved under a built-in name is the one that runs, then the built-in
  // prompts.
  //
  // On your own messages a pass runs the preset's prompt for your messages. A
  // preset saved with that prompt left as it was holds the built-in one. A
  // built-in prompt for replies has no prompt for your messages, so it is
  // skipped there. On replies a pass runs the preset's prompt for replies, or
  // the built-in prompt of that name.
  function passPrompt(
    name: string,
    yours: boolean,
  ): { blocks: any[]; preset: Preset | null; why: "" | "missing" | "replies" | "nomessage" } {
    const want = name.toLowerCase();
    const mineNamed = presets.find((p) => p && String(p.name).toLowerCase() === want) || null;
    const builtIn = BUILT_IN_PROMPTS.find((p) => p && String(p.name).toLowerCase() === want);
    const usable = (list: any): any[] =>
      (Array.isArray(list) ? list : []).filter((b: any) => b && typeof b === "object" && b.id);
    let blocks: any[] = [];
    if (mineNamed && mineNamed.settings) {
      const got = usable((mineNamed.settings as any)[yours ? "userBlocks" : "blocks"]);
      blocks = got.length ? got : yours ? YOURS_DEFAULT.map((b) => ({ ...b })) : [];
    } else if (builtIn) {
      if (yours && !builtIn.mine) return { blocks: [], preset: null, why: "replies" };
      blocks = usable(builtIn.blocks);
    } else return { blocks: [], preset: null, why: "missing" };
    const holds = blocks.some((b: any) => b && b.on !== false && String(b.text || "").indexOf(TURN_MACRO) >= 0);
    return { blocks: holds ? blocks : [], preset: mineNamed, why: holds ? "" : "nomessage" };
  }

  // What is wrong with a list of passes, in words, or nothing. Worked out the
  // way the passes are sent: a pass that cannot run is dropped, then
  // everything after the first six.
  function passTrouble(names: string[], yours: boolean): string {
    const missing: string[] = [];
    const replies: string[] = [];
    const empty: string[] = [];
    const runs: string[] = [];
    for (const raw of Array.isArray(names) ? names : []) {
      const name = String(raw == null ? "" : raw).trim();
      if (!name) continue;
      const got = passPrompt(name, yours);
      if (got.why === "missing") missing.push(name);
      else if (got.why === "replies") replies.push(name);
      else if (got.why === "nomessage") empty.push(name);
      else runs.push(name);
    }
    // "A", "A and B", "A, B and C".
    const list = (all: string[]) =>
      all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " and " + all[all.length - 1];
    const out: string[] = [];
    if (missing.length === 1) out.push("No preset is called " + missing[0] + ", so it is skipped.");
    else if (missing.length) out.push("No presets are called " + list(missing) + ", so they are skipped.");
    if (replies.length === 1) out.push(replies[0] + " is a prompt for replies, so it is skipped here.");
    else if (replies.length) out.push(list(replies) + " are prompts for replies, so they are skipped here.");
    if (empty.length === 1) out.push(empty[0] + " has no block with " + TURN_MACRO + ", so it is skipped.");
    else if (empty.length) out.push(list(empty) + " have no block with " + TURN_MACRO + ", so they are skipped.");
    const extra = runs.slice(PASSES_MOST);
    if (extra.length)
      out.push("Only six passes run. " + list(extra) + (extra.length === 1 ? " is skipped." : " are skipped."));
    // Every name skipped is the same as an empty list, which runs once.
    if (out.length && !runs.length)
      out.push(yours ? "No pass runs, so your messages run once, with your prompt for them." : "No pass runs, so replies run once, with your prompt for replies.");
    return out.join(" ");
  }

  // The passes as the backend needs them, resolved here rather than named. The
  // panel holds preset names because a name follows the preset when it is
  // edited, and the backend needs the blocks themselves because it is the
  // thing that sends them. A pass that cannot run is dropped here, so a typo is
  // a pass that does not run rather than a pass that sends an empty prompt.
  function passesFor(names: any, yours: boolean): any[] {
    return (Array.isArray(names) ? names : [])
      .map((raw: any) => String(raw == null ? "" : raw).trim())
      .filter(Boolean)
      .map((name: string) => {
        const got = passPrompt(name, yours);
        // The model setup the preset names, sent as its values so the backend
        // runs this pass on it. Only with the switch on, and only when that
        // setup is saved here. A built-in prompt names none.
        //
        // A value the setup does not hold is taken from the Model tab, the same
        // as loading the setup there leaves it. A setup saved before prices
        // existed holds none, and its pass is priced at the Model tab's.
        const wants = cfg.passOwnModel && got.preset ? String(got.preset.setup || "") : "";
        const setup = wants ? setups.find((x) => x.name === wants) : null;
        const model = setup
          ? (() => {
              const one: Record<string, any> = { ...setupFromNow(), setup: setup.name };
              for (const k of SETUP_KEYS) if (k in setup.settings) one[k] = setup.settings[k];
              return one;
            })()
          : null;
        return { name: name, on: got.blocks.length > 0, blocks: got.blocks, model: model };
      })
      .filter((one: any) => one.blocks.length > 0);
  }

  function forBackend(): any {
    const out: any = {};
    for (const k of Object.keys(cfg)) out[k] = (cfg as any)[k];
    // Counted the same way the panel counts them, which is after the ones that
    // are not blocks at all have been dropped. A stored list holding nothing
    // usable is a list of none: counting it as some sent the backend a list it
    // then filtered down to nothing itself, and the two of them fell back to
    // different prompts, which is the thing this whole function exists to stop.
    const usable = (list: any): any[] =>
      (Array.isArray(list) ? list : []).filter(
        (b: any) => b && typeof b === "object" && b.id,
      );
    const mine = usable(cfg.blocks);
    const yours = usable(cfg.userBlocks);
    out.blocks = mine.length ? mine : DEFAULT_BLOCKS.map((b) => ({ ...b }));
    out.userBlocks = yours.length ? yours : YOURS_DEFAULT.map((b) => ({ ...b }));
    out.passes = passesFor(cfg.passNames, false);
    out.passesYours = passesFor(cfg.passNamesYours, true);
    return out;
  }

  // The built-in prompts as they stand, written down as seen. Called when one is
  // loaded, when the panel opens on a fresh install, and when the line saying
  // they moved is dismissed.
  function markBuiltInSeen() {
    if (cfg.builtInSeen === BUILT_IN_MARK) return;
    cfg.builtInSeen = BUILT_IN_MARK;
    // Written now rather than on the usual settle. This is what decides whether
    // somebody is told the same thing twice, and a panel closed inside the
    // settle would lose it.
    persist(true);
  }

  // The moved defaults this reader is actually on. Anybody who set their own
  // value is not on the list, because nothing about their setup moved.
  function movedForMe(): Array<{ key: string; was: any; label: string; why: string }> {
    const seen = String(cfg.movedSeen || "").split(" ");
    return MOVED_DEFAULTS.filter(
      (m) =>
        seen.indexOf(movedRowMark(m)) < 0 &&
        sameAsWas((cfg as any)[m.key], m.was) &&
        (!m.needs || (cfg as any)[m.needs.key] === m.needs.is) &&
        (!m.also || (cfg as any)[m.also.key] === m.also.is),
    );
  }

  // Text is compared a line at a time, with the spaces at each end and the
  // empty lines left out. A box that was clicked into and typed in a little
  // can hold a space at the end of a line or an empty line under the last one,
  // and that is still the text the reader started with.
  // The Decision connection the second model is asked through: the one
  // picked, or the default one when none is picked. Null until the list has
  // arrived, or when there is no such connection.
  function decisionInUse(): DecisionConnection | null {
    const id = String(cfg.judgeConnection || "");
    return decisions.list.find((c) => (id ? c.id === id : c.isDefault)) || null;
  }

  // The second model's name, for everything the panel says about what it did:
  // the connection's model without the maker in front of it, such as
  // jev-latest for ~typesafe/jev-latest. The backend shortens it the same way.
  function whoName(): string {
    const m = String((decisionInUse() || ({} as any)).model || "").trim();
    if (!m) return "the second model";
    return m.slice(m.lastIndexOf("/") + 1).replace(/^~/, "") || m;
  }
  // The same, at the start of a sentence.
  const WhoName = (): string => {
    const w = whoName();
    return w === "the second model" ? "The second model" : w;
  };

  // Whether the connection picked is one the account no longer has. Not
  // asked before the list has arrived.
  function lostDecision(): boolean {
    const id = String(cfg.judgeConnection || "");
    return !!id && decisions.state === "ok" && !decisions.list.some((c) => c.id === id);
  }

  function sameAsWas(now: any, was: any): boolean {
    if (typeof was !== "string") return steady(now) === steady(was);
    const lines = (v: any) =>
      String(v == null ? "" : v)
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join("\n");
    return lines(now) === lines(was);
  }

  // Whether a selector box already holds the built-in list: the same selectors
  // in the same order, whatever the spacing around the commas.
  function sameSelectors(now: any, builtIn: string[]): boolean {
    const mine = splitSelectorList(String(now == null ? "" : now));
    return mine.length === builtIn.length && mine.every((one, i) => one === builtIn[i]);
  }

  // Said on the line beside the button, the way a name already in use is said
  // under the preset buttons, and nothing is changed. A pop-up for a press that
  // did nothing would read as if something had happened. It goes after a few
  // seconds, as a short word that something was done.
  function alreadyBuiltIn(line: HTMLElement, words: string): void {
    line.setAttribute("role", "status");
    line.style.color = "var(--lumiverse-text-muted,rgba(255,255,255,.65))";
    sayIn(line, line.getAttribute("data-arf-said") || "builtin", words, true);
  }

  // A line that says how a press went, such as Saved. or an error, and goes
  // once it is no longer true. The panel is drawn again from what is kept,
  // so each line is named by its slot, the data-arf-said mark on it. A brief
  // line, a short word that something was done, goes by itself after
  // BRIEF_SAID_MS. Any line goes at the next press, edit or key in its area,
  // the part of the panel it answers for: the box marked data-arf-said-area
  // around it, or else the box it sits in. A line less than SAID_HOLD_MS old
  // stays, so the press that set it does not take it away. forget clears
  // what the panel keeps of the line, so it is not drawn again. A line
  // marked data-arf-said-after goes back to those words rather than leaving.
  // It returns the words, or null for none, to keep. Auto Retry and Auto
  // Foley do the same.
  const saidLines = new Map<string, { at: number; timer: any; forget: () => void }>();
  function sayLine(slot: string, text: string | null, brief = false, forget: () => void = () => {}): string | null {
    const was = saidLines.get(slot);
    if (was && was.timer) clearTimeout(was.timer);
    saidLines.delete(slot);
    if (!text) return null;
    const one = { at: Date.now(), timer: null as any, forget: forget };
    if (brief)
      one.timer = setTimeout(() => {
        if (saidLines.get(slot) === one) dropLine(slot);
      }, BRIEF_SAID_MS);
    saidLines.set(slot, one);
    return text;
  }
  // A line that stays on the panel as it is drawn, such as the answer to
  // Test: its words, shown or hidden, and its slot.
  function sayIn(node: HTMLElement, slot: string, text: string, brief = false, forget?: () => void) {
    node.setAttribute("data-arf-said", slot);
    if (!text) {
      if (saidLines.has(slot)) dropLine(slot);
      else node.hidden = true;
      return;
    }
    node.textContent = text;
    node.hidden = false;
    sayLine(slot, text, brief, forget);
  }
  function dropLine(slot: string) {
    const one = saidLines.get(slot);
    if (!one) return;
    if (one.timer) clearTimeout(one.timer);
    saidLines.delete(slot);
    one.forget();
    const node = onTab('[data-arf-said="' + slot + '"]');
    if (!node || node.hidden) return;
    const after = node.getAttribute("data-arf-said-after");
    if (after) return swapWords(node, after);
    // Not through leaveThen, which holds back a repaint until it ends. The
    // press that took the line away often repaints the panel, and that
    // repaint draws the panel without the line.
    foldAway(node, () => {
      node.hidden = true;
      node.textContent = "";
    });
  }
  // New words in a line that stays. Its space moves to the new height over a
  // few frames while the words fade in, so nothing under it jumps.
  function swapWords(node: HTMLElement, text: string) {
    const from = cssHeight(node);
    node.textContent = text;
    if (noMotion() || typeof node.animate !== "function") return;
    const to = cssHeight(node);
    node.animate(
      [
        { height: from + "px", opacity: 0.35, overflow: "hidden" },
        { height: to + "px", opacity: 1, overflow: "hidden" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  }
  const staleLines = (e: any) => {
    if (!saidLines.size) return;
    if (e && e.type === "keydown" && ["Shift", "Control", "Alt", "Meta", "Tab"].indexOf(e.key) >= 0) return;
    const t = e && e.target;
    if (!t || !t.nodeType) return;
    // An edit is never the press that set a line, so only a press or a key
    // waits out SAID_HOLD_MS.
    const held = e.type === "pointerdown" || e.type === "keydown";
    for (const [slot, one] of Array.from(saidLines)) {
      if (held && Date.now() - one.at < SAID_HOLD_MS) continue;
      const node = onTab('[data-arf-said="' + slot + '"]');
      if (!node || node.hidden) continue;
      const area = (node.parentElement && node.parentElement.closest("[data-arf-said-area]")) || node.parentElement;
      if (area && area.contains(t)) dropLine(slot);
    }
  };
  const SAID_EVENTS = ["pointerdown", "keydown", "input", "change"];
  if (typeof document !== "undefined")
    for (const type of SAID_EVENTS) document.addEventListener(type, staleLines, true);
  disposers.push(() => {
    for (const type of SAID_EVENTS) {
      try { document.removeEventListener(type, staleLines, true); } catch (_) {}
    }
    for (const one of saidLines.values()) if (one.timer) clearTimeout(one.timer);
    saidLines.clear();
  });

  function markMovedSeen() {
    const all = allMovedMarks();
    if (cfg.movedSeen === all) return;
    cfg.movedSeen = all;
    persist(true);
  }

  // Whether the four have changed since this reader last took one. Empty means
  // they never have, or that this panel came up before any of this existed, and
  // neither is worth a line about a change nobody can point at.
  function builtInMoved(): boolean {
    const seen = String(cfg.builtInSeen || "");
    return !!seen && seen !== BUILT_IN_MARK;
  }

  let saveTimer: any = null;
  // Which prompt list the Prompt tab is editing. Up here because the picker
  // below reads it, and a panel rebuilt early must not meet it undeclared.
  let editing: "blocks" | "userBlocks" = "blocks";
  const editingYours = () => editing === "userBlocks";
  // Whether the account has answered with its presets. Until it has, a preset
  // the picker names may be one that has not arrived yet, so the picker keeps
  // the name. Clearing it there also took the folds kept under that name.
  let presetsHeard = false;
  // With only one side refined, the prompt being edited is that side's. Set
  // before anything is drawn, because the block list, its folds and the preset
  // picker all read it, and one drawn before it was set shows the other prompt.
  function holdSide() {
    if (cfg.refineSide === "replies") editing = "blocks";
    else if (cfg.refineSide === "mine") editing = "userBlocks";
  }
  // The picker, written down rather than remembered. Every assignment goes
  // through here so none of them can be the one that forgets.
  //
  // Each list names its own pick. A load changes only the list being edited,
  // so naming the preset on the other list as well would say a prompt is
  // loaded there that is not.
  const pickKey = (): "presetPick" | "presetPickYours" => (editingYours() ? "presetPickYours" : "presetPick");
  function currentPick(): string {
    return String(cfg[pickKey()] == null ? "" : cfg[pickKey()]);
  }
  function pickPreset(name: string) {
    cfg[pickKey()] = String(name == null ? "" : name);
    persist(true);
  }
  // A preset of yours renamed or deleted, followed on whichever list names it.
  function repick(from: string, to: string) {
    for (const k of ["presetPick", "presetPickYours"] as const) if (cfg[k] === from) cfg[k] = to;
    persist(true);
  }

  // Keep the eye still, and Reduce motion, put on the page's root so every
  // part drawn anywhere reads them. Reduce motion keeps the eye still as well,
  // so the eye still shows shut at rest and open while a refine runs. Taken
  // off again in teardown.
  function stillEyes(): void {
    try {
      if (typeof document === "undefined") return;
      const root = document.documentElement;
      // The reader's own colors for cut and added words. Only a color
      // written as #rrggbb is put on the page, so nothing else in a setting
      // can reach the stylesheet.
      for (const [key, name] of [["cutColor", "--arf-cut-ink"], ["addColor", "--arf-add-ink"]]) {
        const v = String(cfg[key] || "");
        if (/^#[0-9a-f]{6}$/i.test(v)) root.style.setProperty(name, v);
        else root.style.removeProperty(name);
      }
      if (cfg.eyeStill || cfg.reduceMotion) root.setAttribute("data-arf-still-eyes", "1");
      else root.removeAttribute("data-arf-still-eyes");
      if (cfg.freeSelect) root.setAttribute("data-arf-free-select", "1");
      else root.removeAttribute("data-arf-free-select");
      // Before the bar's code has run on the way up, there is no bar to hide.
      try {
        if (!cfg.freeSelect) hideSelBar();
      } catch (_) {}
      if (cfg.reduceMotion) root.setAttribute("data-arf-still", "1");
      else root.removeAttribute("data-arf-still");
    } catch (_) {}
  }
  stillEyes();
  disposers.push(() => {
    try {
      document.documentElement.removeAttribute("data-arf-still-eyes");
      document.documentElement.removeAttribute("data-arf-still");
      document.documentElement.style.removeProperty("--arf-cut-ink");
      document.documentElement.style.removeProperty("--arf-add-ink");
    } catch (_) {}
  });

  // Whether anything may move: off with Reduce motion on, or with the device
  // set to reduce motion.
  function noMotion(): boolean {
    if (cfg.reduceMotion) return true;
    try {
      return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_) {
      return false;
    }
  }

  // Lumiverse draws a pop-up's frame and shade with no motion. This fades
  // them in with a 4 pixel slide. Closed with the function this returns, they
  // fade out before they go. Closed by Lumiverse, with its X, a tap outside or
  // Escape, they are already gone, so a copy that cannot be pressed fades out
  // in their place.
  const modalGhosts = new Set<HTMLElement>();
  function easeModal(modal: any): () => void {
    const MS = 180;
    let frame: HTMLElement | null = null;
    let shade: HTMLElement | null = null;
    try {
      const body = (modal.root as HTMLElement).parentElement;
      frame = body ? body.parentElement : null;
      shade = frame ? frame.parentElement : null;
      // Only Lumiverse's own shade, laid over the whole page, is moved.
      if (!shade || shade.parentElement !== document.body || getComputedStyle(shade).position !== "fixed") frame = shade = null;
    } catch (_) {
      frame = shade = null;
    }
    let leaving = false;
    const play = (box: Element | null, keys: Keyframe[]) => {
      try {
        return box ? box.animate(keys, { duration: MS, easing: "ease-out", fill: "both" }) : null;
      } catch (_) {
        return null;
      }
    };
    const IN = [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }];
    const OUT = [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(4px)" }];
    if (shade && frame && !noMotion()) {
      play(shade, [{ opacity: 0 }, { opacity: 1 }]);
      play(frame, IN);
    }
    const ghostOut = () => {
      if (!shade || tornDown || noMotion()) return;
      try {
        const copy = shade.cloneNode(true) as HTMLElement;
        for (const n of Array.from(copy.querySelectorAll("[data-spindle-modal],[data-spindle-extension-root]")))
          ["data-spindle-modal", "data-spindle-extension-root"].forEach((a) => n.removeAttribute(a));
        copy.setAttribute("aria-hidden", "true");
        copy.setAttribute("inert", "");
        copy.style.pointerEvents = "none";
        document.body.appendChild(copy);
        modalGhosts.add(copy);
        const gone = () => {
          modalGhosts.delete(copy);
          copy.remove();
        };
        const a = play(copy, [{ opacity: 1 }, { opacity: 0 }]);
        play(copy.firstElementChild, [{ transform: "none" }, { transform: "translateY(4px)" }]);
        if (a) a.onfinish = gone;
        setTimeout(gone, MS + 200);
      } catch (_) {}
    };
    try {
      modal.onDismiss(() => {
        if (!leaving) ghostOut();
      });
    } catch (_) {}
    return () => {
      if (leaving) return;
      leaving = true;
      const done = () => {
        try {
          modal.dismiss();
        } catch (_) {}
      };
      if (!shade || !frame || noMotion()) return done();
      shade.style.pointerEvents = "none";
      const a = play(shade, [{ opacity: 1 }, { opacity: 0 }]);
      play(frame, OUT);
      if (a) a.onfinish = done;
      setTimeout(done, MS + 200);
    };
  }

  // The id of the request for the account's settings while its answer is
  // on the way, and empty once it came. Above persist, which reads it.
  let accountAsk = "";
  function persist(now?: boolean) {
    stillEyes();
    const write = () => {
      saveTimer = null;
      try {
        if (typeof localStorage !== "undefined")
          localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
      } catch (_) {}
      // Held and not written while the account copy could not be read, or
      // while its answer is still on the way. That answer replaces these.
      send(unread.settings || accountAsk ? { type: "set_settings", settings: forBackend(), keep: true } : { type: "set_settings", settings: forBackend() });
      // The floating button and the Extras row follow the settings that turn
      // them on, and this is the one place every change passes through. Off
      // this frame, so a switch is not paying for the host's render.
      syncExtrasSoon();
    };
    if (now) {
      if (saveTimer) clearTimeout(saveTimer);
      write();
      return;
    }
    // Typing in a rule box should not write on every keystroke. A short settle
    // is enough, and the box also writes on blur, so nothing is lost by
    // wandering off mid-sentence.
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(write, 400);
  }

  // ---- the account copy ----
  // localStorage is a cache: fast, survives being offline, and gone the moment
  // you open a different browser. The account copy is the real one. It is asked
  // for on load, wins when it has anything, and is written on every save.
  //
  // Both halves of this are asked for here and answered in the one backend
  // handler further down, rather than by subscribing a second listener. A
  // second subscriber is one more thing to unsubscribe on teardown, and it
  // assumes the host fans a message out to every listener, which is not
  // something worth depending on for the path that loads your settings.
  // What could not be read from the account, by kind. While one is set, this
  // browser's copy is used and nothing of that kind is written to the
  // account, so a copy that could not be read is never written over. It is
  // asked for again in 10 seconds, and when the backend says it is ready.
  const unread: Record<string, boolean> = {};
  const unreadSaid: Record<string, boolean> = {};
  const unreadAgain: Record<string, any> = {};
  const UNREAD_AGAIN_MS = 10000;
  function readFailed(what: string, again: () => void) {
    unread[what] = true;
    log("problem", "your " + what + " could not be read from your account, so this browser's copy is used and nothing is written to the account. It is asked for again in 10 seconds.");
    if (!unreadSaid[what]) {
      unreadSaid[what] = true;
      toast("Your " + what + " could not be read from your account. They are kept in this browser only for now.", true, "warning");
    }
    if (unreadAgain[what]) clearTimeout(unreadAgain[what]);
    unreadAgain[what] = setTimeout(() => {
      unreadAgain[what] = null;
      if (unread[what]) again();
    }, UNREAD_AGAIN_MS);
  }
  function readWorked(what: string) {
    unread[what] = false;
    if (unreadAgain[what]) clearTimeout(unreadAgain[what]);
    unreadAgain[what] = null;
  }
  disposers.push(() => {
    for (const k of Object.keys(unreadAgain)) if (unreadAgain[k]) clearTimeout(unreadAgain[k]);
  });

  // Which account this browser's copy of each kind belongs to: the mark the
  // backend sends with each answer, kept by kind. Two accounts can use one
  // browser. A copy held for one of them is not used for the other, and it
  // never goes up to an account that has nothing saved yet. A copy with no
  // mark is from before marks were kept, and is taken as this account's,
  // since that is the first load after an update. With no mark from the
  // backend, as on a server with one account, every copy is this account's.
  const OWNER_KEY = "lv-auto-refine:owner:v1";
  function copyIsTheirs(what: string, who: any): boolean {
    const mark = typeof who === "string" ? who : "";
    if (!mark) return true;
    let owners: Record<string, string> = {};
    try {
      if (typeof localStorage !== "undefined") {
        const got = JSON.parse(localStorage.getItem(OWNER_KEY) || "{}");
        if (got && typeof got === "object" && !Array.isArray(got)) owners = got;
      }
    } catch (_) {}
    const was = typeof owners[what] === "string" ? owners[what] : "";
    if (was !== mark) {
      owners[what] = mark;
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(OWNER_KEY, JSON.stringify(owners));
      } catch (_) {}
    }
    return !was || was === mark;
  }

  function loadFromAccount() {
    accountAsk = "arf-load-" + newId();
    send({ type: "load_settings", requestId: accountAsk });
  }

  // The account's answer. Empty means it has nothing yet, and this browser's
  // copy goes up instead: that is the first load after upgrading, and leaving
  // the settings somewhere only this browser can see is what the whole change
  // is about.
  function tookAccountSettings(msg: any): void {
    if (!msg || msg.requestId !== accountAsk) return;
    accountAsk = "";
    if (msg.failed) return readFailed("settings", loadFromAccount);
    readWorked("settings");
    // Another account's settings in this browser go back to the defaults
    // first, so none of them is used here or sent up.
    const notOurs = !copyIsTheirs("settings", msg.who);
    if (notOurs) {
      for (const k of Object.keys(cfg)) delete cfg[k];
      Object.assign(cfg, CONFIG, overrides || {});
      try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(STORE_KEY);
      } catch (_) {}
      log("setup", "the settings in this browser are another account's, so they were not used", true);
    }
    const s = msg.settings;
    if (s && typeof s === "object" && Object.keys(s).length) {
      Object.assign(cfg, coerceSaved(carryOldNames(s)));
      // What the page itself carries: the colors for cut and added words, and
      // the motion and selection marks. Nothing is saved here, so it is put on
      // the page now or it waits for the next change to a setting.
      stillEyes();
      try {
        if (typeof localStorage !== "undefined")
          localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
      } catch (_) {}
      // The account's own copy, handed back to be held. Not written again.
      send({ type: "set_settings", settings: forBackend(), keep: true });
      askUndoable();
      syncExtras();
      log("setup", "settings loaded from your account", true);
      paint();
      return;
    }
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(STORE_KEY)) {
        send({ type: "set_settings", settings: forBackend() });
        log("setup", "settings moved up to your account", true);
      }
    } catch (_) {}
    // Nothing on the account and nothing here: a new install. It starts on
    // every default as it is now, so no moved default is about it. Kept in
    // memory and written with the first change.
    if ((!savedHere || notOurs) && !String(cfg.movedSeen || "")) cfg.movedSeen = allMovedMarks();
    if (notOurs) {
      // The backend was handed this browser's copy when the panel started.
      stillEyes();
      send({ type: "set_settings", settings: forBackend(), keep: true });
      syncExtras();
      paint();
    }
  }

  // A tab left in the background holds the settings it had when it went
  // there. Coming back to it after a while, the account is asked again before
  // anything can be changed, so an old tab on a phone does not write its old
  // prompt over one changed on a computer since. Not while a save is waiting
  // to go, since that is newer than the account.
  const STALE_AFTER_MS = 30000;
  let hiddenAt = 0;
  function onVisible() {
    try {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        if (busy) awayInRun = true;
        return;
      }
      cameBack();
      if (!hiddenAt || Date.now() - hiddenAt < STALE_AFTER_MS || saveTimer) return;
      hiddenAt = 0;
      loadFromAccount();
      loadPresetsFromAccount();
      loadSetupsFromAccount();
      loadStateFromAccount();
      // A Decision connection can be added in Lumiverse while this tab is in
      // the background.
      send({ type: "list_decision_connections", requestId: newId() });
    } catch (_) {}
  }
  try {
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", onVisible);
      disposers.push(() => {
        try {
          document.removeEventListener("visibilitychange", onVisible);
        } catch (_) {}
      });
    }
  } catch (_) {}
  // Not every browser says when the page comes back. An app that shows
  // Lumiverse inside itself can leave the page marked visible the whole time.
  // So the window getting the focus back, the page being shown again, and the
  // first touch or key on it all count as coming back too.
  try {
    if (typeof window !== "undefined" && window.addEventListener) {
      const back = () => {
        try {
          cameBack();
        } catch (_) {}
      };
      const backOn = ["focus", "pageshow"];
      for (const t of backOn) window.addEventListener(t, back);
      document.addEventListener("pointerdown", back, true);
      document.addEventListener("keydown", back, true);
      disposers.push(() => {
        try {
          for (const t of backOn) window.removeEventListener(t, back);
          document.removeEventListener("pointerdown", back, true);
          document.removeEventListener("keydown", back, true);
        } catch (_) {}
      });
    }
  } catch (_) {}
  // Back on the page. A run still showing is asked about before anything else,
  // even one past its time: a refine that finished while the page was away is
  // taken, not given up on. Notifications that came meanwhile are shown.
  function cameBack() {
    if (lookingAway()) return;
    if (busy && awayInRun) checkRun();
    showHeldNotes();
  }

  let chatsOff: string[] = [];
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(CHATS_OFF_KEY);
      const list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) chatsOff = list.map((x) => String(x)).slice(0, 500);
    }
  } catch (_) {}

  const send = (msg: any) => {
    try {
      if (ctx && typeof ctx.sendToBackend === "function") ctx.sendToBackend(msg);
    } catch (_) {}
  };
  const newId = () =>
    "arf-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

  // Everything the backend knows arrived over the bridge, and a backend that
  // restarts comes back knowing none of it. It cannot look the settings up
  // either: that read runs before any user is known. So this says it all again
  // whenever the backend announces itself.
  //
  // Held there, never written to the account. What this has at these moments
  // is this browser's copy, which can be older than the account's, and a phone
  // opened after the prompt was changed on a computer would write its old
  // prompt over the new one. The account copy is asked for straight after, and
  // wins.
  function armBackend() {
    send({ type: "set_settings", settings: forBackend(), keep: true });
    send({ type: "set_chats_off", chats: chatsOff.slice() });
    askUndoable();
  }

  // The refines that can still be put back, asked of the backend, which holds
  // them in memory while the page is reloaded and, with Keep them through an
  // update on, on the account. Asked after the settings, so the answer is
  // read with this account's switches.
  function askUndoable() {
    send({ type: "list_undoable", requestId: newId() });
  }

  // Tells the backend a refine was dismissed, so it does not come back on
  // the next reload.
  function forgetUndo(items: Array<{ chatId: any; messageId: any }>) {
    if (items.length) send({ type: "forget_undo", items: items.map((x) => ({ chatId: x.chatId, messageId: x.messageId })) });
  }

  // ---- state the tab shows ----
  const LOG_MAX = 20;
  const activity: Array<{ at: number; text: string; good: boolean; kind: string }> = [];

  // A line for the Log tab. The panel is rebuilt from nothing on every repaint,
  // so a line each was one full rebuild each, and a run through a long chat
  // writes a line per reply: forty rebuilds of every box on the tab, back to
  // back, while somebody watches it. The first line paints straight away and
  // anything within the window after it lands on one rebuild at the end of it.
  const LOG_PAINT_MS = 120;
  let logPaintedAt = 0;
  let logPaintSoon: any = null;
  // A paint after the browser has drawn what was just put on the page. The card
  // a refine raises is put up first and this paints the panel the frame after.
  // Painted in the same task, the panel held the card back for as long as the
  // panel took to build, which with the drawer open on this tab is long enough
  // to see.
  let paintFrameAsked = false;
  function paintAfterFrame() {
    if (paintFrameAsked) return;
    paintFrameAsked = true;
    const go = () => {
      paintFrameAsked = false;
      // Used for a refine that has just landed, which is shown at once.
      if (!tornDown) paintNow();
    };
    try {
      requestAnimationFrame(() => setTimeout(go, 0));
    } catch (_) {
      setTimeout(go, 0);
    }
  }

  function log(kind: LogKind, text: string, good?: boolean) {
    activity.unshift({ at: Date.now(), text: String(text), good: !!good, kind: kind });
    while (activity.length > LOG_MAX) activity.pop();
    const now = Date.now();
    if (now - logPaintedAt >= LOG_PAINT_MS) {
      logPaintedAt = now;
      paint();
      return;
    }
    if (logPaintSoon) return;
    logPaintSoon = setTimeout(() => {
      logPaintSoon = null;
      logPaintedAt = Date.now();
      paint();
    }, LOG_PAINT_MS);
  }
  disposers.push(() => {
    if (logPaintSoon) clearTimeout(logPaintSoon);
    logPaintSoon = null;
  });

  let lastChatId: any = null;
  let lastMessageId: any = null;
  // Whether something that could actually look has said no chat is open. Not
  // knowing and knowing there is nothing are different states: one is the home
  // screen, the other is the panel waiting to be told where it is.
  let noChatOpen = false;
  let character: string | null = null;
  // Read through here rather than off the flag. The chat id is set in several
  // places, and a flag cleared in all but one of them would go stale; pairing
  // the two at the point of reading means "no chat" cannot be believed while a
  // chat is known, whoever forgot to clear it.
  //
  // Nor while the address says otherwise. In the seconds after a chat is made,
  // the server has not caught up and this has no id, but the address already
  // carries one: saying "No chat open" there is the panel stating as fact the
  // one thing it can see is untrue. It says it is working out which chat this
  // is instead, which is what is actually happening.
  const outsideAnyChat = (): boolean => noChatOpen && lastChatId == null && idInUrl() == null;

  // ---- knowing which chat you are in ----
  // Walking out to the home screen, or onto a character page, is the move
  // nothing reliably announces. Some builds send CHAT_SWITCHED with a null id
  // and some say nothing at all, and asking the backend does not settle it
  // either: getActive answers with the account's most recent chat, which on the
  // home screen is the chat you just left.
  //
  // Walking back in is the same move in reverse. The watch runs for as long as
  // the panel does, including with no chat open: tapping a character on the
  // home screen opens one, no event names it on some builds, and a watch that
  // stopped when there was nothing to lose track of would miss the one move it
  // is there for. An address that
  // changes while no chat is known is the sign to ask again.
  //
  // The address bar is the one thing in reach that knows. It is read rather
  // than parsed: no assumption about the shape of a Lumiverse URL, only whether
  // the id being held still appears in it. A build whose addresses never carry
  // the id leaves urlNamesChats false and none of this does anything.
  const URL_TICK_MS = 700;
  // An id short enough to appear inside an unrelated address by accident is not
  // evidence of anything, and being wrong here throws away the chat somebody is
  // sitting in.
  const URL_ID_MIN = 8;
  let urlNamesChats = false;
  let urlTimer: any = null;
  // The address as of the last tick, so a change can be told from a poll.
  let urlWas = "";
  // How many more ticks to keep asking after the address moved. Eight is about
  // six seconds, which covers a chat the server has not caught up with without
  // turning the home screen into a poll.
  const CHASE_TICKS = 8;
  let chasing = 0;
  // Ticks between the slow asks that run while the address and this disagree.
  const SLOW_EVERY = 8;
  let slow = 0;
  // The chat walked out of. The backend goes on naming it while you stand on
  // the home screen, since it answers with the account's most recent chat, and
  // this is what lets that one answer be recognized and dropped without
  // dropping the answer for a chat you have genuinely just opened.
  let leftBehind: any = null;
  const hereUrl = (): string => {
    try {
      return String(location.href || "");
    } catch (_) {
      return "";
    }
  };
  const urlHolds = (id: any): boolean => {
    const t = id == null ? "" : String(id);
    if (t.length < URL_ID_MIN) return false;
    return hereUrl().indexOf(t) >= 0;
  };
  const urlParts = (): string[] => {
    try {
      return String(location.pathname || "").split("/").filter(Boolean);
    } catch (_) {
      return [];
    }
  };

  // ---- reading the id out of the address ----
  // Asking the server which chat is open cannot answer for a chat that has just
  // been made, and on Lumiverse making one is the only way into a chat with a
  // character: you tap them and the chat comes into being. For a while after
  // that the server's idea of your most recent chat is the one before it, and
  // that answer is correctly thrown out as stale. Without asking again the
  // panel would be left with nothing and saying no chat was open, and walking
  // out and back in would be the only way to clear it.
  //
  // The address knows immediately. What is not known is the shape of a
  // Lumiverse address, and guessing at it is how this sort of thing breaks on
  // somebody else's build. So it is not guessed: while a chat is known and its
  // id is in the address, where the id sits is written down, and that is the
  // only place ever read from afterwards. A build that puts ids somewhere else
  // teaches this the right place on its own; one whose addresses carry no id at
  // all never records a slot and nothing here does anything.
  const SLOT_KEY = "lv-auto-refine:url-slot:v1";
  type Slot = { at: number; after: string | null };
  let urlSlot: Slot | null = (() => {
    try {
      const raw = localStorage.getItem(SLOT_KEY);
      const got = raw ? JSON.parse(raw) : null;
      if (got && typeof got.at === "number" && got.at >= 0)
        return { at: got.at, after: got.after == null ? null : String(got.after) };
    } catch (_) {}
    return null;
  })();

  // Learned from a chat we are certain about. Remembered across reloads, so a
  // tab opened on the home screen already knows where to look instead of having
  // to visit a chat first.
  function learnSlot(id: any) {
    const t = id == null ? "" : String(id);
    if (t.length < URL_ID_MIN) return;
    const parts = urlParts();
    const at = parts.indexOf(t);
    if (at < 0) return;
    const next: Slot = { at: at, after: at > 0 ? parts[at - 1] : null };
    if (urlSlot && urlSlot.at === next.at && urlSlot.after === next.after) return;
    urlSlot = next;
    try {
      localStorage.setItem(SLOT_KEY, JSON.stringify(next));
    } catch (_) {}
  }

  // The id the address is carrying right now, if it is carrying one where a
  // chat id has been seen before.
  function idInUrl(): string | null {
    if (!urlSlot) return null;
    const parts = urlParts();
    const got = parts[urlSlot.at];
    if (!got || got.length < URL_ID_MIN) return null;
    // The word in front has to match too. Without it, /settings/something-long
    // would read as a chat purely for having a long enough word in the right
    // place, and being wrong here means refining into a chat nobody opened.
    if (urlSlot.after != null && parts[urlSlot.at - 1] !== urlSlot.after) return null;
    return got;
  }

  // Whether an event about a chat is about one somewhere else: the address is
  // known to name chats, names none right now, and does not carry this id. A
  // reply finishing in a chat you walked out of, or in another tab or device,
  // is still reported here, and taking it as the chat you are in would light
  // every button on the home screen.
  function elsewhere(id: any): boolean {
    return id != null && urlSlot != null && idInUrl() == null && !urlHolds(id);
  }

  // Whether the address in front of you names this chat. The slot is asked
  // first and the whole address second, so a build that has moved its ids
  // somewhere else is not called wrong for it while the slot catches up.
  function addressHas(id: any): boolean {
    const want = id == null ? "" : String(id);
    if (!want) return false;
    const slotted = idInUrl();
    return (slotted != null && String(slotted) === want) || urlHolds(id);
  }

  // Everything that describes the chat you are in, told you are not in one.
  // The watch is left running: it is now the thing that notices you walking
  // back in.
  function leftTheChat() {
    // The card on the page is about a message in the chat being left, so it
    // goes with it rather than sitting over the home screen offering to put
    // back something you can no longer see.
    dropPop();
    if (lastChatId != null) leftBehind = lastChatId;
    noChatOpen = true;
    lastChatId = null;
    lastMessageId = null;
    character = null;
    preview = null;
    paint();
  }

  function startUrlWatch() {
    // Read now and not only on the tick. This runs the moment the browser says
    // which chat is open, which is the one moment the address is certain to
    // agree; a first tick landing after somebody has moved on would read an
    // address without the id and prove nothing.
    if (urlHolds(lastChatId)) {
      urlNamesChats = true;
      learnSlot(lastChatId);
    }
    if (urlTimer) return;
    urlWas = hereUrl();
    urlTimer = setInterval(() => {
      const now = hereUrl();
      if (lastChatId != null) {
        if (urlHolds(lastChatId)) {
          urlNamesChats = true;
          learnSlot(lastChatId);
          urlWas = now;
          return;
        }
        urlWas = now;
        // A slot remembered from an earlier visit counts as well. Without it a
        // page loaded on the home screen never learned that addresses name
        // chats, and a chat id arriving there stayed until a chat was opened.
        if (!urlNamesChats && urlSlot == null) return;
        leftTheChat();
        // Moving from one chat straight into another looks the same from here
        // as walking out, so this asks where we ended up, and keeps asking:
        // the chat you moved into can be too new to be the active one.
        chasing = CHASE_TICKS;
        askWhereWeAre();
        return;
      }
      // No chat known. Tapping a character makes one and the address is what
      // says so first, so a change here is the moment to ask. Only a change:
      // standing still on the home screen asks nothing.
      if (now !== urlWas) {
        urlWas = now;
        chasing = CHASE_TICKS;
        askWhereWeAre();
        // What the panel says depends on the address now, and nothing else
        // repaints on the address changing. Without this the state was right
        // and the words on screen were the ones from the home screen, which is
        // the same bug read from a different direction.
        paint();
        return;
      }
      // Asking once is not enough. The chat was made a second ago and the
      // server takes a moment to agree it exists, so the first answer can be
      // wrong whichever way it is asked. A few more over the next few seconds
      // catch it, and then it stops: a person sitting on the home screen is not
      // worth a question every tick.
      if (chasing > 0) {
        chasing--;
        askWhereWeAre();
        return;
      }
      // Except while the address says you are in a chat and this says you are
      // not. That is two sources disagreeing, not a settled state, and giving
      // up on it is how a slow server turns into a panel that stays wrong until
      // you walk out and back in. Slowly, since it is a disagreement to resolve
      // rather than a change to catch.
      //
      // A build whose addresses name no chats gets the same slow asking with
      // nothing to disagree with, because there the backend is the only source
      // there is. It answers "nobody is in a chat" while it is still starting
      // up, which is what it has just done if the extension was updated a
      // second ago. Taken as the last word, that answer would leave "No chat
      // open" on the panel in a chat somebody is reading.
      slow++;
      if (slow >= SLOW_EVERY && (idInUrl() != null || urlSlot == null)) {
        slow = 0;
        askWhereWeAre();
      }
    }, URL_TICK_MS);
  }
  function stopUrlWatch() {
    if (!urlTimer) return;
    clearInterval(urlTimer);
    urlTimer = null;
  }
  disposers.push(stopUrlWatch);

  let chatAsk: string | null = null;
  // What was being asked, because the three questions do not take the same
  // answer.
  //
  //   who    a chat already known, named in the question, so the backend looks
  //          that one up rather than guessing which is active. "Nobody is in a
  //          chat" is not about that chat, and is ignored.
  //   guess  the id the address is carrying, which nothing has confirmed yet.
  //          Taken only if the backend finds a chat under it.
  //   where  which chat is open at all. The only one whose answer may say there
  //          is none.
  let chatAskWhy: "who" | "guess" | "where" = "where";
  function askActiveChat(about?: any) {
    const id = newId();
    chatAsk = id;
    chatAskWhy = about == null ? "where" : "who";
    send({ type: "active_chat", requestId: id, chatId: about == null ? null : about });
  }

  // Where am I, asked the best way available. The address is tried first, since
  // it is right the instant a chat is made and the server is not, and the
  // server is asked only when the address has nothing to offer.
  function askWhereWeAre() {
    const fromUrl = idInUrl();
    if (fromUrl != null && String(fromUrl) !== String(leftBehind)) {
      const id = newId();
      chatAsk = id;
      chatAskWhy = "guess";
      send({ type: "active_chat", requestId: id, chatId: fromUrl });
      return;
    }
    askActiveChat();
  }

  // The one place a chat id arrives, whichever event carried it, so the flag,
  // the watch and the panel cannot end up disagreeing.
  function sawChat(id: any, messageId?: any) {
    if (id == null) return;
    const changed = String(id) !== String(lastChatId);
    lastChatId = id;
    noChatOpen = false;
    // Being in a chat means there is nothing left behind to mistake an answer
    // for, including this chat itself if it is the one being walked back into,
    // and nothing left to chase.
    leftBehind = null;
    chasing = 0;
    // A chat we are sure of, with the address showing it: the one moment where
    // the address can be read for what it is rather than searched.
    learnSlot(id);
    if (messageId != null) lastMessageId = messageId;
    if (changed) {
      lastMessageId = messageId != null ? messageId : null;
      character = null;
      preview = null;
      // About this chat by name. Asked without one, the backend answers with
      // whichever chat the server thinks is active, which for a chat made a
      // moment ago by tapping a character is none of them yet, and that answer
      // then threw away the id the host had just handed us.
      askActiveChat(id);
    }
    startUrlWatch();
  }
  let busy = false;
  // The refine that can still be undone, per chat. What the tab is really for:
  // seeing what happened to your prose and disagreeing with it.
  // Every refine that can still be put back, newest last, keyed by the chat and
  // the message together, not one per chat: a second refine in the same chat
  // must not take away the way back from the first. The backend
  // keeps the text for thirty of them, so the panel keeps the same number.
  const undoable = new Map<string, { chatId: any; messageId: any; before: string; after: string; at: number; held?: string; what?: Wrote }>();
  const UNDO_MAX = 30;
  // How many a chat keeps. A chat that refines every reply would otherwise
  // fill the card above the tabs with every refine of the session. The oldest
  // goes first.
  const UNDO_PER_CHAT = 5;
  const undoKey = (c: any, m: any) => String(c) + ":" + String(m);
  // The ones in the chat you are looking at, newest first.
  function undoHere(): Array<{ chatId: any; messageId: any; before: string; after: string; at: number }> {
    if (lastChatId == null) return [];
    const out: any[] = [];
    undoable.forEach((v) => {
      if (String(v.chatId) === String(lastChatId)) out.push(v);
    });
    return out.sort((a, b) => b.at - a.at);
  }
  // The last refine of your own draft, which the widget can put back the same
  // way it puts a reply back. It is not in undoable with the replies because it
  // has no message to be keyed by: a draft is not saved anywhere, and the only
  // copy of what it said is the one held here.
  //
  // Offered only while the box still holds what the refine wrote. Once you have
  // typed over it, putting it back would throw away newer writing than the
  // refine it is undoing, which is the one thing a way back must not do.
  let lastDraft: { before: string; after: string; at: number; node: any } | null = null;

  // Typing in the box is the one thing that takes the way back away, and
  // nothing else would redraw the button to say so: the clock that repaints it
  // runs only while a refine is in flight, and this is the state after one has
  // finished. Watched rather than polled, on the box the refine wrote to, and
  // the listener comes off the moment there is nothing left to watch for.
  let draftWatch: (() => void) | null = null;
  function unwatchDraft() {
    if (!draftWatch) return;
    try {
      draftWatch();
    } catch (_) {}
    draftWatch = null;
  }
  disposers.push(unwatchDraft);
  function watchDraft(node: any) {
    unwatchDraft();
    if (!node || typeof node.addEventListener !== "function") return;
    const onType = () => {
      // Asking rather than comparing here: draftBack is the one place that
      // decides whether the way back still stands, and it clears itself.
      if (!draftBack()) {
        unwatchDraft();
        paintFloat();
        paint();
      }
    };
    node.addEventListener("input", onType);
    draftWatch = () => {
      try {
        node.removeEventListener("input", onType);
      } catch (_) {}
    };
  }

  function draftBack(): { before: string; after: string; at: number; node: any } | null {
    if (!lastDraft) return null;
    const box = lastDraft.node || composer();
    if (!box) return null;
    if (String(box.value == null ? "" : box.value) !== lastDraft.after) {
      lastDraft = null;
      unwatchDraft();
      return null;
    }
    return lastDraft;
  }

  // The newest thing there is to put back, whichever kind it was. One button
  // cannot mean two things, and "the last refine" is one thing: a reply's or
  // your own, whichever happened last.
  function newestBack(): { kind: "reply" | "draft"; at: number; one?: any } | null {
    const reply = undoHere()[0];
    const mine = draftBack();
    if (mine && (!reply || mine.at >= reply.at)) return { kind: "draft", at: mine.at };
    if (reply) return { kind: "reply", at: reply.at, one: reply };
    return null;
  }

  function putDraftBack() {
    const mine = draftBack();
    if (!mine) return;
    const box = mine.node || composer();
    if (box && setComposer(box, mine.before)) {
      // The card leaves first, and the panel changes after.
      leaveThen(onTab("[data-arf-draft-undo]"));
      lastDraft = null;
      unwatchDraft();
      log("answer", "put your draft back", true);
      toast("Your draft is back as it was.");
      paintFloat();
      paint();
      return;
    }
    toast("Could not write to the input box.", true, "error");
    paintFloat();
    paint();
  }

  let connections: Array<{ id: string; name: string; provider: string; model: string; isDefault: boolean }> = [];
  // The reader's Decision connections, from the backend. state is "wait"
  // until it answers, "ok" with the list, "old" on a Lumiverse with no
  // Decision connections for extensions, "refused" when the permission is,
  // and "failed" with why.
  let decisions: { list: DecisionConnection[]; state: string; why: string } = { list: [], state: "wait", why: "" };
  // The status line's own nodes, so the running clock can be written into them
  // without repainting the panel around whatever somebody is typing in.
  let liveEls: { dot: any; text: any } | null = null;
  // The tallest the status words and the line about a run through the chat
  // have been while something runs, in CSS pixels. Each is held as its least
  // height, so the Stop button under them does not move up and down as the
  // words change between one line and two. Let go when nothing is running.
  const holds: Record<string, number> = {};
  // most is the longest the words can get, when that is known. They are put
  // in, measured and taken out again in one go, with nothing drawn between.
  function holdTall(node: any, slot: string, lines: number, most?: string) {
    try {
      if (!busy && !sweep) {
        delete holds[slot];
        if (node.style.minHeight) node.style.minHeight = "";
        return;
      }
      if (!node.isConnected || !node.offsetWidth) return;
      const least = lines * (parseFloat(getComputedStyle(node).lineHeight) || 0);
      let h = Math.max(least, cssHeight(node));
      if (most) {
        const real = node.textContent;
        node.textContent = most;
        h = Math.max(h, cssHeight(node));
        node.textContent = real;
      }
      // Grown only by more than half a pixel. With UI Scale on, a height read
      // back carries a fraction, and rounding it up on every read would grow
      // the hold a pixel at a time.
      if (h > (holds[slot] || 0) + 0.5) holds[slot] = Math.ceil(h);
      const want = holds[slot] + "px";
      if (node.style.minHeight !== want) node.style.minHeight = want;
    } catch (_) {}
  }
  // Two lines at the least, since the line with a countdown is two lines and
  // it can come at any point in a refine. On a narrow panel the countdown
  // itself can wrap, so it is measured with the widest numbers it can show.
  const holdStatus = (words: any) =>
    holdTall(
      words,
      "status",
      2,
      Number(cfg.rateWaits) > 0 ? keep("Trying again in 99s (9 of 9).") + "\nThe provider would not take the call." : undefined,
    );
  let clock: any = null;
  let runStartedAt = 0;
  // When the model call running now began. The backend gives each call to the
  // model the whole wait, so a refine that asks again after a failed check, or
  // after the provider turned the call away, has the full wait again. The
  // countdown and the give-up timer are measured from here for that reason.
  let callFrom = 0;
  // The wait for the call running now, in seconds, from the backend. A pass on
  // a model setup of its own has that setup's wait. Null uses the Model tab's.
  let callWait: number | null = null;
  // The last reason the backend gave for a longer wait, so the Log says it
  // once in a run rather than on every call.
  let waitWhySaid = "";
  let lastRun: { ms: number; ok: boolean; why: string } | null = null;
  // Counts for the Log tab. Session only: this answers "is it doing anything",
  // not "what did it do last week".
  const tally = { saved: 0, dropped: 0, undone: 0 };
  // Grouped by the start of the reason, so the same failure with a different
  // detail at the end is counted once. The whole of the latest reason is kept
  // to show, since the detail is often the part that says what to do.
  const drops = new Map<string, { n: number; why: string }>();

  // The model's working, in two places, because it is two different things.
  //
  // What is being written this second belongs on the card on screen, and it is
  // gone the moment that card is replaced by what the refine did: a second of
  // reading, and then the before and after lands on top of it. So the working
  // is also kept, and the Log is where it is kept, which is a place you can go
  // back to at your own pace rather than one you have to catch.
  //
  // Only a refine that finished replaces what is kept. Starting one and then
  // changing your mind about it should not cost you the working from the refine
  // before it, and a stop is exactly that.
  let liveNotes = "";
  let keptNotes: {
    text: string;
    at: number;
    chatId: any;
    messageId: any;
    ok: boolean;
    why: string;
    // Whose writing it was working on. A refine of a reply and a refine of your
    // draft land in the same card minutes apart, and the card is the only
    // record of either, so it says which one this was.
    mine: boolean;
  } | null = null;

  // What the second model decided about the last reply it read, for the card on the Log
  // tab. The Log line says the same in one line; the card lays each check out
  // against the line, which is what somebody tuning the checks needs to see.
  let jevLast: {
    at: number;
    refine: boolean;
    failed: boolean;
    why: string;
    scores: Array<{ check: string; pct: number }>;
    over: number;
    model: string;
    cost: number;
    // Set when the answer was to the Test button, with the Decision
    // connection it went through. A test is not a reply, so it is kept out of
    // the count below.
    test?: { through: string };
    // Set when this was the second model reading a rewrite rather than a reply. Kept out of
    // the replies it read and spared, since the refine was already paid for.
    after?: boolean;
  } | null = null;
  // Every decision since the page loaded, so the card can say how many replies
  // the second model spared a refine. That count is how somebody tells whether two models
  // are saving them anything.
  const jevTally = { read: 0, spared: 0, failed: 0, cost: 0, rechecked: 0, again: 0 };
  // The last refine the Log and the toast have already said was saved, so the
  // answer to the button that asked for it does not say it a second time.
  let announced: { key: string; at: number } | null = null;

  // The whole answer, when the message carries one. Every ending sends it, and
  // it is the better copy of what the stream was showing a trimmed tail of.
  //
  // A prompt that asks for no working still gets words from the model outside
  // its rewrite, such as why it handed a passage back unchanged. Those are kept
  // too, or a refine dropped for that reason points at notes nobody can find.
  // The rewrite itself is taken out: it is on the card, marked against what it
  // replaced, and is not what anybody is looking for under What the model
  // worked out.
  function tookNotes(msg: any) {
    if (!msg || typeof msg.notes !== "string" || !msg.notes.trim()) return;
    if (NOTES_TAG.test(msg.notes)) {
      liveNotes = msg.notes;
      return;
    }
    const said = msg.notes.replace(/<\s*REFINED\s*>[\s\S]*?(?:<\s*\/\s*REFINED\s*>|$)/gi, "").trim();
    if (said) liveNotes = said;
  }

  // The working as it reads, rather than as it was written.
  //
  // What arrives while the model is still writing has already had the tags
  // around it taken off by the backend. What arrives at the end is everything
  // outside <REFINED>, which is the same working with <REFINE_NOTES> still
  // wrapped round it, so the same notes read as prose in one place and as
  // markup in the other. Taken off here, for both, so the working reads the
  // same wherever it is shown.
  const TAG = /<\/?[A-Za-z][\w:.-]*(?:\s[^>]*?)?\/?>/g;
  const NOTES_BODY = /<\s*refine_notes\s*>([\s\S]*?)(?:<\s*\/\s*refine_notes\s*>|$)/i;

  function readable(text: string): string {
    const said = String(text || "");
    // The working alone, read back out of its own tags, with the rewrite left
    // where it belongs: on the card, marked against what it replaced.
    const hit = NOTES_BODY.exec(said);
    return String(hit ? hit[1] : said)
      .replace(TAG, "")
      // A tag on a line of its own leaves the line behind it.
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function keepNotes(about: {
    chatId?: any;
    messageId?: any;
    ok: boolean;
    why?: string;
    mine?: boolean;
  }) {
    const said = liveNotes.trim();
    if (!said) return;
    keptNotes = {
      text: said,
      at: Date.now(),
      chatId: about.chatId,
      messageId: about.messageId,
      ok: about.ok,
      why: String(about.why || ""),
      mine: !!about.mine,
    };
  }
  const DROPS_MAX = 20;
  function countDrop(why: string) {
    const full = String(why || "no reason given");
    const k = full.slice(0, 80);
    drops.set(k, { n: ((drops.get(k) || { n: 0 }).n || 0) + 1, why: full });
    while (drops.size > DROPS_MAX) drops.delete(drops.keys().next().value as string);
  }
  let preview: any = null;
  let previewBusy = false;
  let previewWaiting: string | null = null;
  let previewRaw = false;
  // What the last refine put through the model. Sent on after the answer rather
  // than with it, so it lands a moment later and stays until the next one.
  // cost is priced by the backend, call by call, at the prices of the model
  // that answered. Null from a backend that does not send it.
  let lastUsed: { sent: number; back: number; counted: boolean; cost: number | null } | null = null;
  // The passes the last chain made, each with what it was handed and what it
  // gave back. Empty for a single pass, which has nothing to break down: the
  // card already shows the one before and the one after.
  let lastSteps: Array<{ name: string; setup: string; before: string; after: string }> = [];

  // ---- turning tokens into the number people actually want ----
  const hasPrices = (): boolean => Number(cfg.costIn) > 0 || Number(cfg.costOut) > 0;

  // No currency symbol anywhere, because nothing here knows the currency. A "$"
  // printed for somebody billed in euros is worse than no symbol at all.
  //
  // Two places at a whole unit and up, two significant figures below one. A
  // fixed number of decimals is what goes wrong here: two prints every refine
  // on earth as 0.00, and four rounds a cost of 0.000012 away to nothing.
  // Significant figures hold for both ends.
  function money(n: number): string {
    if (!Number.isFinite(n) || n <= 0) return "0";
    return n >= 1 ? n.toFixed(2) : String(Number(n.toPrecision(2)));
  }

  // Input and output priced apart, since providers charge more for output and a
  // single rate would flatter a rewrite that grew.
  function costOf(sent: number, back: number): number {
    return (sent / 1e6) * Number(cfg.costIn || 0) + (back / 1e6) * Number(cfg.costOut || 0);
  }

  // A count and a guess are different things to act on, so which one this is
  // gets said in words rather than left to the reader to assume.
  const tokenWord = (n: number, counted: boolean): string =>
    (counted ? "" : "roughly ") + n.toLocaleString() + " tokens";
  let soundSaid: string | null = null;
  let nameWithheld = false;
  // Null until the backend has answered. Not knowing and knowing nothing is
  // granted are different, and showing six refusals because the answer has not
  // arrived yet would be a lie the reader acts on.
  let granted: string[] | null = null;
  let permsAsk: string | null = null;
  function askPermissions() {
    const id = newId();
    permsAsk = id;
    send({ type: "get_permissions", requestId: id });
  }

  // What the backend says it is running. The two halves go out together and load
  // separately, so this is not always the version above. Empty until it answers,
  // which is the honest reading on a build with no backend up.
  let backendVersion = "";
  function askBackendVersion() {
    send({ type: "get_backend_version", requestId: newId() });
  }
  const hasPerm = (id: string) => !granted || granted.indexOf(id) >= 0;
  function missing(): typeof PERMS {
    const have = granted;
    if (!have) return [];
    return PERMS.filter((p) => have.indexOf(p.id) < 0);
  }
  let widgetFailed = false;
  const SOUND_MAX = 512 * 1024;

  // The clock under the status line. Runs only while something is in flight,
  // and writes one number rather than rebuilding the panel.
  // What the run is doing right now, named rather than left at "busy". Without
  // a stage a refine that takes forty seconds looks the same as one that has
  // failed, and a model that streams looks the same as one that has not
  // started.
  let stage: "" | "asking" | "thinking" | "writing" | "checking" | "retrying" | "waiting" | "judging" | "rechecking" | "again" | "queued" = "";
  let streamed = 0;
  // Set once the refine connection refused, sent nothing or was cut off, and
  // the other connection is being asked. The status line says so.
  let onBackup = false;
  // How many rewrites are being written at the same time, or 0 when it is one.
  let manyAtOnce = 0;

  // How long a refine is given, in seconds, or 0 for as long as it takes. While
  // a call runs, this is the wait the backend fitted to its model, sent with
  // each new call as waitSecs. One reading of the setting, because the
  // countdown on screen and the watchdog behind it disagreeing about it is how
  // a panel says "12s left" and then waits another two minutes.
  function waitCap(): number {
    const n = busy && callWait != null ? callWait : Number(cfg.timeoutSecs);
    // The backend's own fallback, so the two agree.
    if (!Number.isFinite(n)) return 240;
    return n <= 0 ? 0 : Math.min(3600, Math.max(5, n));
  }

  // Words that stay on one line together.
  function keep(words: string): string {
    return words.replace(/ /g, "\u00a0");
  }

  function stageWords(): string {
    const words = stageWordsOf();
    if (onBackup && stage !== "waiting" && stage !== "queued" && stage !== "judging" && stage !== "rechecking" && stage !== "again")
      return "Other connection: " + words;
    return words;
  }

  function stageWordsOf(): string {
    const secs = runStartedAt ? (Date.now() - runStartedAt) / 1000 : 0;
    const clockPart = secs >= 1 ? ", " + secs.toFixed(0) + "s" : "";
    // Several at once do not stream, so the count is what says something is
    // happening, with the clock beside it.
    if (manyAtOnce && (stage === "thinking" || stage === "asking"))
      return "Writing " + manyAtOnce + " rewrites at once" + clockPart;
    if (stage === "thinking") return "Thinking" + clockPart;
    if (stage === "writing")
      return "Writing" + (streamed ? ", " + streamed.toLocaleString() + " characters" : "") + clockPart;
    if (stage === "checking") return "Checking the answer" + clockPart;
    if (stage === "judging") return WhoName() + " is reading the reply" + clockPart;
    if (stage === "rechecking") return WhoName() + " is reading the rewrite" + clockPart;
    if (stage === "again") return "Refining once more, since " + whoName() + " still found something" + clockPart;
    // Another account on this install has a refine running, and this one waits
    // for it to finish before it can start.
    if (stage === "queued") return "Waiting for another account's refine to finish" + clockPart;
    // Waiting out a provider that would not take the call. The number counts
    // down, because a status line that says "waiting" and does not move looks
    // exactly like one that has stopped, and this is the longest anything here
    // ever sits still.
    // The countdown is on a line of its own and the reason on the next, the
    // same as Auto Retry's line. On one line, a countdown that gained a digit
    // pushed the reason onto a second line and moved everything under it.
    if (stage === "waiting") {
      const left = Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000));
      if (waitGap) return keep("Starting in " + left + "s.") + "\nWaiting for the gap between refines.";
      return (
        keep("Trying again in " + left + "s" + (waitAt ? " (" + waitAt + " of " + waitOf + ")" : "") + ".") +
        "\nThe provider would not take the call."
      );
    }
    // Which try this is, because a refine that takes three times as
    // long reads as broken unless it says why.
    if (stage === "retrying")
      return (
        "That answer failed a check, asking again" +
        (retryAt ? " (" + retryAt + " of " + retryOf + ")" : "") +
        clockPart
      );
    // How long the reader said to wait, so a slow one reads as slow rather
    // than as stuck. With the wait switched off there is nothing to count down
    // to, and a countdown that never ran out would be a lie either way.
    const cap = waitCap();
    if (!cap) return "Refining" + clockPart;
    // The clock is the whole refine. What is left is this call's, so on a
    // second try the two do not add up to the wait, and the line says so.
    const from = callFrom || runStartedAt;
    const left = Math.max(0, cap - (from ? (Date.now() - from) / 1000 : 0));
    const later = !!runStartedAt && from - runStartedAt > 1000;
    return "Refining" + clockPart + (secs > 8 ? ", " + keep(left.toFixed(0) + "s left" + (later ? " on this try" : "")) : "");
  }

  // The last line of defense. Everything else can fail politely; this catches
  // the case where nothing comes back at all, which is what a crashed backend
  // or a dropped bridge message looks like from here. Without it the panel
  // spins until the page is reloaded.
  // A backend that is not running answers nothing at all, and the deadman below
  // only notices that a whole timeout later: with the default settings the
  // panel spun for a hundred and five seconds before saying a word.
  //
  // The backend says it has the request the moment it arrives, before any work.
  // That message was already being sent and thrown away here. Waiting a few
  // seconds for it separates "the extension is not loaded" from "the model is
  // slow", which are the two things a spinning panel could mean and the reader
  // cannot tell apart.
  let ackTimer: any = null;
  const ACK_MS = 5000;

  function armAck() {
    if (ackTimer) clearTimeout(ackTimer);
    ackTimer = setTimeout(() => {
      ackTimer = null;
      if (!busy && !sweep) return;
      // A sweep that never got its first word back is the same fault and needs
      // the same clearing up, or its counter sits at nought of nought with a
      // Stop button that has nothing to stop.
      sweep = null;
      sweepAsk = null;
      markBusy(false);
      const why = "this extension's backend did not answer, so nothing was sent to a model";
      tally.dropped++;
      countDrop(why);
      lastRun = { ms: lastRunMs, ok: false, why: why };
      log("problem", "no answer from the backend. Check that Auto Refine is fully installed.");
      toast("Auto Refine's backend is not answering. Nothing was refined.", true, "error");
      paint();
    }, ACK_MS);
  }

  function clearAck() {
    if (ackTimer) clearTimeout(ackTimer);
    ackTimer = null;
  }

  // A sweep says which message it is on before starting it, so silence for
  // longer than one message could take means the run itself went missing rather
  // than the model being slow. Set again on every message, on every new call to
  // the model, since that call's wait is the one fitted to its model, and every
  // time the backend says it is still working. A provider wait, the second
  // model or a long refine then never reads as the run going missing: only a
  // backend that has gone quiet does. With the wait switched off there is no
  // "longer than one message could take", so there is nothing to watch for and
  // this stays out of the way.
  //
  // `fresh` is a new message of the run. Anything else sets the watch again
  // only up to BACKSTOP_S after that message, the same limit the give-up timer
  // has, so a run stuck on one message while the backend still says it is
  // working is warned about after an hour.
  let sweepWatch: any = null;
  let sweepStepAt = 0;
  function armSweepWatch(fresh?: boolean) {
    if (fresh || !sweepStepAt) sweepStepAt = Date.now();
    else if (Date.now() - sweepStepAt > BACKSTOP_S * 1000) return;
    if (sweepWatch) clearTimeout(sweepWatch);
    sweepWatch = null;
    const cap = waitCap();
    if (!cap) return;
    sweepWatch = setTimeout(
      () => {
        sweepWatch = null;
        if (!sweep) return;
        const got = sweep;
        sweep = null;
        sweepAsk = null;
        log("problem",
          "the run through the chat stopped answering after reply " + got.at + " of " + got.of,
        );
        toast("The run through the chat stopped answering. What it had already saved is kept.", true, "warning");
        paint();
      },
      (cap + 30) * 1000,
    );
  }
  function clearSweepWatch() {
    if (sweepWatch) clearTimeout(sweepWatch);
    sweepWatch = null;
    sweepStepAt = 0;
  }
  disposers.push(clearSweepWatch);

  let deadman: any = null;
  // The run checks. See tickLive.
  const STEADY_CHECK_MS = 20000;
  const CHECK_WAIT_MS = 5000;
  let checkAskedAt = 0;
  let deadAsked = false;
  // Lumiverse gives the second model 30 seconds. This is that and a little
  // over, so the panel never gives up on a reading still in time.
  const JUDGE_ROOM_MS = 35000;
  // The longest this waits for anything, whatever the setting says. Every other
  // value is already held under it, since a wait longer than an hour is capped
  // to this on the way in.
  const BACKSTOP_S = 3700;
  // When the run this deadline belongs to began, and how much of the wait the
  // backend has been told to spend on purpose. The deadline is worked out from
  // these rather than from now, so re-arming moves it no further out than the
  // waiting actually justifies.
  //
  // The deadline is counted from when the run started, not from each new
  // event, so a provider wait or a message of a run through the chat cannot
  // push it a full wait further out each time. A refine told to give up after
  // a quarter of an hour gives up then. Only the backend saying it is still
  // working moves it, up to an hour from the start.
  let deadFrom = 0;
  let deadAllow = 0;
  // The same deadline as a time on the clock. A phone pauses the timers of a
  // tab in the background, and the timer below can come due long after the
  // deadline, or not until the tab is used again. The clock on the page keeps
  // real time, so every tick of the status line checks this as well, and
  // coming back to the tab ends a run that ran out while it was away.
  let deadAt = 0;
  // Whether the tab went into the background during this run. A reply the
  // backend sent while the tab was asleep can be lost on the way, so the
  // message on giving up cannot say for certain that nothing changed.
  let awayInRun = false;
  // What the Log says when the deadline passes, worked out with it.
  let deadWhy = "";
  //
  // `fresh` starts the stretch again rather than continuing it. A run through
  // the chat is the one caller that wants that: each reply it finishes proves
  // the run is alive, so the wait is per reply there, and holding forty replies
  // to one reply's wait would cut short a run that is working perfectly well.
  // A provider wait inside one refine is the opposite case and is not fresh.
  //
  // `beat` is the backend saying it is still working. The wait then counts
  // from that moment, so a slow model is not given up on while the backend
  // is still there. It never goes past an hour from the start of the reply,
  // so a call that never comes back still ends.
  function armDeadman(allowMs?: number, fresh?: boolean, beat?: boolean) {
    if (deadman) clearTimeout(deadman);
    if (beat && deadFrom) {
      const cap = waitCap();
      const quiet = cap ? Math.max(20, cap + 15) + deadAllow : BACKSTOP_S;
      deadAt = Math.min(Date.now() + quiet * 1000, deadFrom + BACKSTOP_S * 1000);
      deadWhy =
        deadAt === deadFrom + BACKSTOP_S * 1000
          ? "the backend was still working after an hour, so this is the backstop"
          : "the backend stopped saying it was still working";
      deadman = setTimeout(giveUpWaiting, Math.max(1000, deadAt - Date.now()));
      return;
    }
    if (fresh) {
      deadFrom = 0;
      deadAllow = 0;
    }
    const cap = waitCap();
    // Time the backend is spending on purpose, which is not time it has gone
    // missing for. Added on top of the wait rather than counted against it, and
    // added up across the run rather than replaced, since two waits in a row
    // are both time spent on purpose.
    if (!deadFrom) deadFrom = Date.now();
    deadAllow += Math.max(0, Number(allowMs) || 0) / 1000;
    const allow = deadAllow;
    // The wait switched off means do not cut the model short, and an hour does
    // not cut any refine short: it is the ceiling every other setting is
    // already held to. What it does catch is the panel left marked busy by
    // something that went away without a word, which is the one state nothing
    // else can clear and a reload is the only way out of.
    const secs = cap ? Math.min(BACKSTOP_S, Math.max(20, cap + 15) + allow) : BACKSTOP_S;
    // What is left of it. The run started at deadFrom, so a deadline set again
    // partway through is the same deadline, not a fresh one. Never below a
    // second, so a run already past its deadline ends on the next tick rather
    // than through a timer asked for a negative delay.
    const left = Math.max(1, secs - (Date.now() - deadFrom) / 1000);
    // The backend gives up at the timeout, so this waits a little longer than
    // that: it should only ever fire when the answer itself went missing.
    deadAt = deadFrom + secs * 1000;
    deadWhy = cap
      ? "nothing came back within " + Math.round(secs) + "s"
      : "nothing came back in an hour, and the wait is switched off, so this is the backstop";
    deadman = setTimeout(giveUpWaiting, left * 1000);
  }

  function giveUpWaiting() {
    if (deadman) clearTimeout(deadman);
    deadman = null;
    if (!busy) return;
    // Read before markBusy, which clears both for the next run.
    const away = awayInRun;
    const why = deadWhy + (away ? ", and the tab was in the background" : "");
    markBusy(false);
    tally.dropped++;
    countDrop(why);
    lastRun = { ms: lastRunMs, ok: false, why: why };
    log("problem", "gave up waiting: " + why);
    toast(
      away
        ? "The refine did not come back while this tab was in the background. Check the reply to see whether it changed."
        : "The refine never came back. Nothing was changed.",
      true,
      "warning",
    );
    paint();
  }

  // Checked on the clock rather than left to the timer alone. See deadAt.
  function pastDeadline(): boolean {
    return busy && deadAt > 0 && Date.now() >= deadAt;
  }
  disposers.push(() => {
    if (deadman) clearTimeout(deadman);
    deadman = null;
    clearAck();
  });

  function markBusy(
    on: boolean,
    why?: "asking" | "thinking" | "writing" | "checking" | "waiting" | "judging" | "rechecking" | "again" | "queued",
  ) {
    if (on && !busy) {
      runStartedAt = Date.now();
      callFrom = runStartedAt;
      callWait = null;
      waitWhySaid = "";
      awayInRun = typeof document !== "undefined" && document.visibilityState === "hidden";
      deadAsked = false;
      checkAskedAt = 0;
      streamed = 0;
      onBackup = false;
      // What is on screen belongs to the refine that is running. What the Log
      // is holding belongs to the last one that finished, and stays until
      // another one does.
      liveNotes = "";
      armDeadman();
      armAck();
    }
    if (!on) {
      clearAck();
      if (deadman) {
        clearTimeout(deadman);
        deadman = null;
      }
      deadFrom = 0;
      deadAllow = 0;
      deadAt = 0;
      callFrom = 0;
      awayInRun = false;
    }
    if (!on && busy && runStartedAt) lastRunMs = Date.now() - runStartedAt;
    busy = on;
    // The sweep is counted from the start of the run, so a mark built halfway
    // through joins where the others already are, and the next run starts its
    // own count rather than inheriting the last one's.
    if (on && !readFrom) readFrom = Date.now();
    if (!on) readFrom = 0;
    paintEyes(on);
    stage = on ? why || stage || "asking" : "";
    tickLive();
    watchMarks(on);
    if (on) {
      if (!clock) clock = setInterval(tickLive, 400);
    } else if (clock) {
      clearInterval(clock);
      clock = null;
    }
  }

  // Watching for a mark this extension did not draw.
  //
  // The one on the drawer tab is an SVG handed to Lumiverse once and written
  // out again by Lumiverse whenever it redraws its sidebar, which is every
  // change of tab. The copy that comes back is a fresh element resting shut,
  // and the clock only reaches it on its next tick. That left the mark dead for
  // up to four hundred milliseconds and then snapping back into a sweep the
  // others were already most of the way through, so changing tab during a
  // refine made the blink stall and jump. Long enough to watch happen.
  //
  // Answered the moment the element appears instead. The callback runs before
  // the browser paints, so the copy that comes back is already reading in the
  // same frame it arrived in and there is no gap to see.
  //
  // Only while something is running, because that is the only time a mark has
  // anything to be out of step with, and because a chat outside a refine
  // changes constantly for reasons none of this cares about. Nothing here
  // writes a child anywhere, so it cannot answer itself: a class and a style
  // are not the kind of change it is listening for.
  let markEye: MutationObserver | null = null;
  function watchMarks(on: boolean) {
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
    if (!on) {
      if (markEye) {
        try {
          markEye.disconnect();
        } catch (_) {}
        markEye = null;
      }
      return;
    }
    if (markEye) return;
    try {
      markEye = new MutationObserver((all) => {
        for (let i = 0; i < all.length; i++) {
          const added = all[i].addedNodes;
          for (let k = 0; k < added.length; k++) {
            const node: any = added[k];
            if (!node || node.nodeType !== 1) continue;
            try {
              if (
                (node.matches && node.matches(".arf-eye")) ||
                (node.querySelector && node.querySelector(".arf-eye"))
              ) {
                paintEyes(busy, true);
                return;
              }
            } catch (_) {}
          }
        }
      });
      if (document.body) markEye.observe(document.body, { childList: true, subtree: true });
    } catch (_) {
      markEye = null;
    }
  }
  disposers.push(() => watchMarks(false));

  // How long one sweep of the pupil takes, and where the sweep is counted from.
  //
  // A CSS animation starts at nought when its element is built, and these
  // elements are not built together: the panel rebuilds its own mark on every
  // repaint while the ones in the chat stay where they are. Same duration,
  // different starting points, so at any moment one pupil is crossing while
  // another is snapping back, which reads as them moving opposite ways.
  //
  // A negative delay is how an animation joins a cycle already in progress. One
  // origin per run, so every mark drawn during that run lands at the same point
  // in the sweep whenever it happens to be built.
  const READ_MS = 1700;
  let readFrom = 0;
  function readPhase(): string {
    if (!readFrom) readFrom = Date.now();
    return "-" + ((Date.now() - readFrom) % READ_MS) + "ms";
  }

  // Putting a mark into a state, and giving it the phase to go with it. Both
  // the pass over every mark and the floating button's own paint come through
  // here, because a mark set reading without a phase starts its own sweep and
  // is the one out of step with the rest.
  //
  // instant is for a copy Lumiverse has just drawn again. The host can read
  // the page's layout before this runs, which gives the copy its resting
  // style first, and the change to reading would then play the opening fade
  // on every change of tab. With the fade held off for that one change, the
  // copy shows as it was before the redraw.
  function wearEye(eye: any, want: string, instant?: boolean): void {
    try {
      if (String(eye.getAttribute("class") || "") === want) return;
      const moving = instant ? eye.querySelectorAll(".arf-eye-ball,.arf-eye-lid") : [];
      for (let k = 0; k < moving.length; k++) (moving[k] as HTMLElement).style.transition = "none";
      eye.setAttribute("class", want);
      const at = want.indexOf("arf-eye-read") >= 0 ? readPhase() : "";
      const parts = eye.querySelectorAll(".arf-eye-pupil,.arf-eye-ball");
      for (let k = 0; k < parts.length; k++)
        (parts[k] as HTMLElement).style.animationDelay = at;
      if (moving.length) {
        // Reading the style takes the new state in with no fade. After that
        // the fade is back for the next real change.
        for (let k = 0; k < moving.length; k++) void getComputedStyle(moving[k] as Element).opacity;
        for (let k = 0; k < moving.length; k++) (moving[k] as HTMLElement).style.transition = "";
      }
    } catch (_) {}
  }

  // A sweep that starts on its own is moved to where the others are. That
  // covers a mark drawn already reading, such as the floating button's mark
  // for a selected part, and a mark the page hid and showed again, such as
  // the panel's after the drawer closes and opens on a phone. The browser
  // starts the animation of each of these from nought, whatever its delay
  // was meant to line it up with.
  function joinSweep(e: any): void {
    try {
      const name = e && e.animationName;
      if (name !== "arf-read" && name !== "arf-blink") return;
      if (!busy) return;
      if (!readFrom) readFrom = Date.now();
      const el = e.target as any;
      const list = el && typeof el.getAnimations === "function" ? el.getAnimations() : [];
      for (const a of list) {
        if (a.animationName !== name) continue;
        const delay = Number((a.effect && a.effect.getTiming && a.effect.getTiming().delay) || 0);
        // The time inside the animation is its current time less its delay.
        let at = ((Date.now() - readFrom) % READ_MS) + delay;
        while (at < 0) at += READ_MS;
        a.currentTime = at;
      }
    } catch (_) {}
  }
  if (typeof document !== "undefined") {
    document.addEventListener("animationstart", joinSweep, true);
    disposers.push(() => document.removeEventListener("animationstart", joinSweep, true));
  }

  // Every mark this extension has drawn, told the same thing at the same time.
  //
  // They were each answering to something different: the buttons in the chat
  // swapped their whole icon, the floating button had a state of its own, and
  // the drawer tab and the mark on the panel answered to nothing at all. So the
  // set agreed while nothing was happening and came apart the moment something
  // was, which is exactly when marks standing for one extension should agree.
  //
  // The floating button is left out because it has more to say than the rest:
  // it blinks on the way to shut when a refine lands. Its own paint owns it.
  //
  // The class each mark rests at is kept on the element, since they do not all
  // rest at the same one: the button under a message wakes and opens to a
  // pointer, the mark on the panel does neither.
  function paintEyes(on: boolean, redrawn?: boolean) {
    if (typeof document === "undefined") return;
    try {
      const all = document.querySelectorAll(".arf-eye");
      for (let i = 0; i < all.length; i++) {
        const eye = all[i] as HTMLElement;
        if (eye.closest && eye.closest(".arf-float")) continue;
        let base = eye.getAttribute("data-arf-eyebase");
        // A mark never painted before, found while a refine runs.
        const fresh = !!redrawn && base == null;
        if (base == null) {
          // Every state stripped, not just the reading one. A mark drawn as
          // shut kept that class in what it rests at, so switching it on gave
          // it shut and reading together: the reading animations ran on an eye
          // styled closed, and each repaint made a fresh element and started
          // the blink again. Resting is the shut one anyway, since that is what
          // an eye with no state does.
          base = String(eye.getAttribute("class") || "")
            .replace(/\s*arf-eye-(read|shut|done|stop)\b/g, "")
            .trim();
          eye.setAttribute("data-arf-eyebase", base);
        }
        // Only when it would change something. Writing the same class back on
        // every repaint is what restarts an animation that was already running.
        wearEye(eye, on ? base + " arf-eye-read" : base, fresh);
      }
    } catch (_) {}
  }

  // The status line as it should read this instant. One definition, used both
  // by the clock that writes it four times a second and by the panel that
  // builds it from nothing.
  //
  // One definition and not two. Worked out separately they disagree while a
  // refine is running, the clock writing "Thinking, 12s" and a repaint writing
  // "Refining a reply", so switching tabs mid-refine flips the line back to the
  // flat wording and the count starts again from whatever the next tick says,
  // which reads as the thing stopping and restarting.
  function liveNow(): { text: string; dot: string } {
    const st = statusLine();
    return {
      text: busy ? stageWords() : st.text,
      dot: "arf-dot" + (busy ? " arf-busy" : st.tone === "off" ? "" : " arf-live"),
    };
  }

  // Everything that shows a live state, written in place. A repaint once a
  // second would close an open select and take the cursor out of whatever box
  // somebody was typing in.
  function tickLive() {
    const now = Date.now();
    if (pastDeadline()) {
      // The backend is asked about the run first, since the page may have
      // been paused and missed the message that ended it. Only when that
      // finds nothing, or goes unanswered, is it given up on.
      if (!deadAsked) {
        deadAsked = true;
        checkRun();
      }
      if (!runCheck || now - checkAskedAt > CHECK_WAIT_MS) giveUpWaiting();
      return;
    }
    // The message that ends a run can go missing on the way, with or without
    // the page saying it went into the background. So a run is checked on now
    // and then while it lasts, and anything that ended it is taken. After a
    // pause this comes due on the first tick, since the clock kept going.
    if (busy && now - Math.max(runStartedAt, checkAskedAt) > STEADY_CHECK_MS) checkRun();
    if (busy && awayInRun && !lookingAway() && now - checkAskedAt > CHECK_WAIT_MS) checkRun();
    try {
      if (liveEls) {
        const now = liveNow();
        liveEls.text.textContent = now.text;
        liveEls.dot.className = now.dot;
        holdStatus(liveEls.text);
      }
    } catch (_) {}
    paintFloat();
    // Every mark, again, while something is running. Some of them are the
    // host's to draw rather than this extension's: the one on the drawer tab is
    // an SVG handed over once and written out again by Lumiverse whenever it
    // redraws its sidebar, which it does every time you change tab. The mark
    // that came back was a fresh element resting shut, in the middle of a run
    // the rest of them were still reading through. Nothing told it otherwise,
    // so it stayed shut until the run ended.
    //
    // Cheap enough to do on the clock: it reads the class each mark is wearing
    // and writes only where that would change, so a mark already reading is
    // left exactly as it is and its sweep carries on untouched.
    paintEyes(busy);
  }
  let lastRunMs = 0;
  disposers.push(() => {
    if (clock) clearInterval(clock);
    clock = null;
  });

  const chatIsOff = (id: any) => id != null && chatsOff.indexOf(String(id)) >= 0;

  // Chats the host says have no character card on them, which is the temporary
  // chat: a scratch conversation with the model itself, thrown away on the way
  // out. Recorded from the chat rather than from a missing name, because a name
  // can also be missing when the characters permission was refused, and those
  // two are not the same thing to say.
  const cardless = new Set<string>();
  const isTemporary = (id: any) => id != null && cardless.has(String(id));

  // Everything the panel draws from the chat you are in, in one string. The
  // address is watched on a timer and asks the backend where we are whenever
  // the two disagree, and most of those answers say exactly what the last one
  // said. Rebuilding for one of those interrupts whatever somebody is reading
  // or typing, and the panel appears to jump on its own.
  const chatShape = () =>
    [
      String(lastChatId),
      String(lastMessageId),
      noChatOpen ? "1" : "0",
      String(character),
      nameWithheld ? "1" : "0",
      preview ? "1" : "0",
      isTemporary(lastChatId) ? "1" : "0",
      chatIsOff(lastChatId) ? "1" : "0",
    ].join("|");

  function saveChatsOff() {
    // A temporary chat is filtered out of what gets written down, not out of
    // the list itself. The switch has to hold for the chat that is open, and
    // the backend still has to be told so it leaves that chat alone; but the
    // chat is discarded on the way out and the next one carries a different id,
    // so a remembered entry could never match anything again. It would sit in
    // storage looking like a setting and doing nothing.
    //
    // Filtered here rather than where the switch is flipped, so that later
    // switching an ordinary chat off cannot write the temporary one down
    // alongside it.
    const keep = chatsOff.filter((c) => !cardless.has(c));
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem(CHATS_OFF_KEY, JSON.stringify(keep));
    } catch (_) {}
    send({ type: "set_chats_off", chats: chatsOff.slice() });
    saveStateToAccount();
  }

  // ---- the chats switched off, on the account ----
  // Held on the account as well as in this browser, so another browser or a
  // phone opens with the same chats switched off. Refining a chat somebody
  // switched off costs them a call they did not want.
  //
  // This browser's copy is used until the account answers, and the account's
  // copy then replaces it. Nothing is written to the account before that
  // answer, so a new browser cannot put its empty copy over the account's.
  // An account with nothing saved yet takes this browser's copy, so updating
  // loses nothing.
  let stateLoaded = false;
  let stateAsk = "";
  function saveStateToAccount() {
    if (!stateLoaded) return;
    send({ type: "save_state", state: { chatsOff: chatsOff.filter((c) => !cardless.has(c)) } });
  }
  function loadStateFromAccount() {
    stateAsk = "arf-state-" + newId();
    send({ type: "load_state", requestId: stateAsk });
  }
  function tookAccountState(msg: any): void {
    if (!msg || msg.requestId !== stateAsk) return;
    stateAsk = "";
    // stateLoaded stays false, which already keeps saveStateToAccount from
    // writing.
    if (msg.failed) return readFailed("chats switched off", loadStateFromAccount);
    readWorked("chats switched off");
    // Another account's chats switched off in this browser are not used or
    // sent up. A temporary chat switched off here stays off while it is open.
    if (!copyIsTheirs("state", msg.who)) {
      chatsOff = chatsOff.filter((c) => cardless.has(c));
      try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(CHATS_OFF_KEY);
      } catch (_) {}
      send({ type: "set_chats_off", chats: chatsOff.slice() });
      paint();
    }
    const st = msg.state && typeof msg.state === "object" ? msg.state : null;
    if (st && Array.isArray(st.chatsOff)) {
      // A temporary chat switched off in this browser stays off while it is
      // open. It was never written down, so the account cannot know it.
      const open = chatsOff.filter((c) => cardless.has(c));
      const fromAccount = st.chatsOff.map((x: any) => String(x)).slice(-500);
      chatsOff = fromAccount.concat(open.filter((c) => fromAccount.indexOf(c) < 0));
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(CHATS_OFF_KEY, JSON.stringify(fromAccount));
      } catch (_) {}
      send({ type: "set_chats_off", chats: chatsOff.slice() });
      stateLoaded = true;
      paint();
      log("setup", "chats switched off read from the account");
      return;
    }
    stateLoaded = true;
    saveStateToAccount();
    log("setup", "chats switched off sent up to the account");
  }

  function setChatOff(id: any, off: boolean) {
    if (id == null) return;
    const s = String(id);
    const at = chatsOff.indexOf(s);
    if (off && at < 0) chatsOff.push(s);
    else if (!off && at >= 0) chatsOff.splice(at, 1);
    while (chatsOff.length > 500) chatsOff.shift();
    saveChatsOff();
    paint();
  }

  // One of Lumiverse's own notifications. Lumiverse takes them only from an
  // extension's server side, so the words are sent there to be shown. `force`
  // shows it even with Lumiverse notification when a refine finishes off, for
  // anything that is not a routine "it worked". `kind` sets the color: success
  // is green, info blue, warning yellow and error red. Left out, a forced one
  // is info and a routine one is success.
  //
  // A backend that is not answering cannot show one, so anything about that is
  // also said in the Log and on the status line.
  function toast(text: string, force?: boolean, kind?: "success" | "info" | "warning" | "error") {
    if (!cfg.toast && !force) return;
    const words = String(text == null ? "" : text).trim();
    if (!words) return;
    const one = { kind: kind || (force ? "info" : "success"), text: words };
    // Lumiverse takes a notification down after a few seconds, whether or not
    // anybody saw it. One that comes while the page is in the background, or
    // while another window has the focus, waits until the page is back.
    if (lookingAway()) {
      heldNotes.push(one);
      while (heldNotes.length > HELD_NOTES) heldNotes.shift();
      return;
    }
    send({ type: "notify", kind: one.kind, text: one.text });
  }
  function lookingAway(): boolean {
    try {
      if (typeof document === "undefined") return false;
      if (document.visibilityState === "hidden") return true;
      return typeof document.hasFocus === "function" && !document.hasFocus();
    } catch (_) {
      return false;
    }
  }
  function showHeldNotes() {
    if (!heldNotes.length || lookingAway()) return;
    for (const one of heldNotes.splice(0)) send({ type: "notify", kind: one.kind, text: one.text });
  }

  // ---- one stylesheet, not a style attribute per element ----
  // Kept in one place so the coarse-pointer rule is a second rule rather than a
  // branch at every call site, and so a tap target grows for a finger without
  // anything asking how wide the screen is. Sizes are pinned in px: the host's
  // font scale is the reader's story text, and chrome that inherits it grows
  // until a section stops fitting on a phone.
  // The cross the browser puts inside a search field, as a shape rather than a
  // glyph, so it can be given a color.
  const FOCUS_RING =
    "0 0 0 2px var(--lumiverse-primary-020,rgba(147,112,219,.2))," +
    "0 0 8px 0 var(--lumiverse-primary-020,rgba(147,112,219,.2))";

  const SEARCH_X =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z'/%3E%3C/svg%3E\")";

  // The shadow along the tab strip's lower edge while it is held at the top.
  const STRIP_SHADOW = "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));";

  // The patterns behind the panel. Thin lines or dots in the theme's color,
  // drawn with gradients so there is no image to load. Marked important,
  // since the host's own drawer can set a background of its own on the same
  // element with a stronger selector. With one on, the cards and the tab
  // strip get a color of their own, as solid as boxSolid says.
  const PATTERNS = ["", "diamonds", "stripes", "dots", "hearts", "stars"];
  const PAT_INK = "var(--lumiverse-primary-010,rgba(147,112,219,.12))";
  // The two patterns drawn as shapes. Each tile holds two, set apart from
  // each other so the rows sit between one another.
  const SHAPE_PATTERNS = ["hearts", "stars"];
  function shapeTile(kind: string): string {
    const path =
      kind === "hearts"
        ? "M12 21 C12 21 3 15.3 3 9.4 C3 6.4 5.3 4 8.2 4 C9.9 4 11.3 4.9 12 6.2 C12.7 4.9 14.1 4 15.8 4 C18.7 4 21 6.4 21 9.4 C21 15.3 12 21 12 21 Z"
        : "M12 2.8 L14.8 8.9 L21.4 9.6 L16.4 14.1 L17.8 20.7 L12 17.3 L6.2 20.7 L7.6 14.1 L2.6 9.6 L9.2 8.9 Z";
    const one = (x: number, y: number) => "<g transform='translate(" + x + " " + y + ") scale(.45)'><path d='" + path + "'/></g>";
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='36' height='36'>" + one(3, 3) + one(21, 21) + "</svg>";
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }
  // The theme's own raised color, laid twice. The raised color is what
  // Lumiverse draws its own panels in, so it is light on a light theme and
  // dark on a dark one. Lumiverse's "solid card" color is a fixed gray that no
  // theme changes, and the theme's deepest background is not always set by a
  // custom theme, so neither is used: a dark color under a light strip makes
  // the readability sweep darken the text on it.
  //
  // Each of the two layers is the raised color mixed with nothing, by
  // --arf-box-layer, which boxSolid sets (see boxLayer). Two layers keep a
  // theme whose raised color is itself see-through near solid at 100. A
  // browser with no color-mix keeps the first two lines, which are solid.
  const PAT_RAISED = "var(--lumiverse-bg-elevated,rgba(35,30,48,.96))";
  const PAT_MIX = "color-mix(in srgb," + PAT_RAISED + " var(--arf-box-layer,37%),transparent)";
  const PAT_SOLID =
    "background-color:" + PAT_RAISED + ";" +
    "background-image:linear-gradient(" + PAT_RAISED + "," + PAT_RAISED + ");" +
    "background-color:" + PAT_MIX + ";" +
    "background-image:linear-gradient(" + PAT_MIX + "," + PAT_MIX + ");";
  // The pattern is a wallpaper: the tab scrolls over it and it stays where
  // it is. It is drawn on a layer that sticks to the top of the box that
  // scrolls, as tall as that box shows (--arf-view, measured by
  // pinWallpaper), and pulled out of the flow by its own margins, so the
  // rows sit where they would without it. The side and top margins match
  // the panel's padding, so the layer reaches its edges.
  // The tab strip while it is held at the top: its own color, over the
  // drawer's. With a pattern, the two layers of the raised color are laid
  // over the drawer's color, so the pattern does not show through it there.
  const STRIP_UNDER = "var(--lumiverse-bg-deep,rgb(10,8,18))";
  const STRIP_FILL = "var(--lumiverse-fill-subtle,rgba(0,0,0,.1))";
  const STRIP_HELD =
    "background-color:" + STRIP_UNDER + ";" +
    "background-image:linear-gradient(" + STRIP_FILL + "," + STRIP_FILL + ");";
  const PAT_HELD =
    "background-color:" + STRIP_UNDER + ";" +
    "background-image:linear-gradient(" + PAT_RAISED + "," + PAT_RAISED + ");" +
    "background-image:linear-gradient(" + PAT_MIX + "," + PAT_MIX + "),linear-gradient(" + PAT_MIX + "," + PAT_MIX + ");";
  const PATTERN_CSS =
    ".arf[data-arf-pattern]{min-height:100%;position:relative;isolation:isolate}" +
    '.arf[data-arf-pattern]::before{content:"";display:block;position:sticky;top:0;flex:none;' +
    "height:var(--arf-view,100vh);margin:-14px -14px calc(-1 * var(--arf-view,100vh));" +
    "z-index:-1;pointer-events:none}" +
    '.arf[data-arf-pattern="diamonds"]::before{background-image:' +
    "repeating-linear-gradient(45deg," + PAT_INK + " 0 1px,transparent 1px 16px)," +
    "repeating-linear-gradient(-45deg," + PAT_INK + " 0 1px,transparent 1px 16px)}" +
    '.arf[data-arf-pattern="stripes"]::before{background-image:' +
    "repeating-linear-gradient(135deg," + PAT_INK + " 0 1px,transparent 1px 9px)}" +
    '.arf[data-arf-pattern="dots"]::before{background-image:' +
    "radial-gradient(" + PAT_INK + " 1.2px,transparent 1.6px);background-size:14px 14px}" +
    ".arf[data-arf-pattern] .arf-card,.arf[data-arf-pattern] .arf-tabs{" + PAT_SOLID + "}" +
    // Hearts and stars are shapes, which a gradient cannot draw. Each is a
    // small picture used as a mask over the layer, filled with the theme's
    // color, so the shapes take the color and follow a theme change.
    SHAPE_PATTERNS.map(
      (k) =>
        '.arf[data-arf-pattern="' + k + '"]::before{background-color:' + PAT_INK + ";" +
        "-webkit-mask:" + shapeTile(k) + " 0 0/36px 36px repeat;mask:" + shapeTile(k) + " 0 0/36px 36px repeat}",
    ).join("");

  // How tall the wallpaper layer is: the height the box that scrolls the tab
  // shows. Measured again whenever that box or the tab changes size, which
  // also catches the tab being put into a box after it was drawn.
  let wallBox: HTMLElement | null = null;
  let wallRoot: HTMLElement | null = null;
  let wallSeen: ResizeObserver | null = null;
  function scrollBoxOf(el: HTMLElement): HTMLElement | null {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if (oy === "auto" || oy === "scroll") return p;
    }
    return null;
  }
  function sizeWallpaper() {
    const root = wallRoot;
    if (!root) return;
    const box = root.isConnected ? scrollBoxOf(root) : null;
    if (box !== wallBox) {
      if (wallSeen && wallBox) wallSeen.unobserve(wallBox);
      wallBox = box;
      if (wallSeen && box) wallSeen.observe(box);
    }
    if (!box || box.clientHeight <= 0) return;
    // The space inside the box's padding. A layer as tall as the whole box
    // would reach past its content and give it extra room to scroll.
    const cs = getComputedStyle(box);
    const inner = box.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    if (inner > 0) root.style.setProperty("--arf-view", inner + "px");
  }
  function pinWallpaper(root: HTMLElement) {
    if (root !== wallRoot) {
      if (wallSeen) wallSeen.disconnect();
      wallRoot = root;
      wallBox = null;
      try {
        wallSeen = new ResizeObserver(() => sizeWallpaper());
        wallSeen.observe(root);
      } catch (_) {
        wallSeen = null;
      }
    }
    sizeWallpaper();
  }
  disposers.push(() => {
    if (wallSeen) wallSeen.disconnect();
    wallSeen = null;
    wallRoot = null;
    wallBox = null;
  });

  // Put before a rule that changes a part's size or place while it is
  // pressed. With Reduce motion on, the part keeps its size and place.
  const PRESS = "html:not([data-arf-still]) ";

  // Only class names that start with arf- match, so another extension's
  // class that holds arf- inside a word keeps its motion.
  const STILL_RULES = (root: string) =>
    ['[class^="arf-"]', '[class*=" arf-"]']
      .flatMap((one) => [one, one + "::before", one + "::after", one + " *"])
      .map((one) => root + one)
      .join(",") + "{animation:none!important;transition:none!important}";

  const CSS =
    PATTERN_CSS +
    // While Lumiverse builds a message's display, it hides the row or the box,
    // and gives the row a guessed height. A row holding the old text over that
    // stays shown, at the height its text gives it. In a hidden box, only the
    // copy of the old text is shown, and what Lumiverse has drawn so far stays
    // hidden.
    "[data-message-id][data-arf-holding]{visibility:visible!important;opacity:1!important;height:auto!important;overflow:visible!important}" +
    "[data-arf-holding] [data-display-pending]>[data-arf-landing]{visibility:visible!important}" +
    // Hold to select text in messages. Message text stays selectable even where
    // another extension switched selecting off for its own taps. A card another
    // extension put inside a reply is its own, and is left as it is.
    "html[data-arf-free-select] [data-component=\"MessageContent\"]," +
    "html[data-arf-free-select] [data-component=\"MessageContent\"] *:not(:is(" + OTHER_UI + "),:is(" + OTHER_UI + ") *){" +
    "-webkit-user-select:text!important;user-select:text!important;-webkit-touch-callout:default!important}" +
    // The bar by a selection. It fades in and slides up 4 pixels.
    ".arf-selbar{position:fixed;left:0;top:0;z-index:2147483100;display:flex;gap:6px;" +
    "--arf-sel-x:0px;--arf-sel-y:0px;" +
    "box-sizing:border-box;padding:6px;max-width:calc(100vw - 16px);" +
    "border-radius:var(--lumiverse-radius-md,10px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.96))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.96)));" +
    "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));" +
    "font-family:var(--lumiverse-font-family,system-ui);font-size:13px;" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "opacity:0;transform:translate(var(--arf-sel-x),calc(var(--arf-sel-y) + 4px));pointer-events:none;" +
    "transition:opacity 160ms ease,transform 140ms cubic-bezier(.2,.7,.3,1)}" +
    ".arf-selbar[data-arf-on]{opacity:1;transform:translate(var(--arf-sel-x),var(--arf-sel-y));pointer-events:auto}" +
    // Placed without gliding when it first comes up, and passed through by
    // touches while the selection is still being dragged.
    ".arf-selbar[data-arf-place]{transition:opacity 160ms ease}" +
    ".arf-selbar[data-arf-moving]{pointer-events:none;-webkit-user-select:none;user-select:none}" +
    ".arf-selbar .arf-btn{white-space:nowrap}" +
    // The bar Pick it for me puts at the top of the page, over the chat and
    // clear of the input box. It does not move: it is there at once and gone
    // at once.
    ".arf-pickbar{position:fixed;left:50%;top:max(20px,env(safe-area-inset-top,0px));z-index:2147483200;" +
    "display:flex;align-items:center;gap:10px;" +
    "box-sizing:border-box;width:min(460px,calc(100vw - 24px));padding:10px 12px;" +
    "border-radius:var(--lumiverse-radius-md,10px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.96))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.96)));" +
    "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));" +
    "font-family:var(--lumiverse-font-family,system-ui);font-size:13px;line-height:1.4;" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "transform:translate(-50%,0)}" +
    ".arf-pickbar .arf-btn{flex:none;white-space:nowrap}" +
    // While the picker is armed. A long press is also how the browser starts
    // selecting text and raises its own callout, at about the moment the hold
    // finishes. Off for as long as the picker is up, and only for that long.
    ".arf-picking,.arf-picking *{-webkit-touch-callout:none!important;" +
    "-webkit-user-select:none!important;user-select:none!important}" +
    "html[data-arf-still] .arf-selbar{transition:none}" +
    "@media (prefers-reduced-motion: reduce){.arf-selbar{transition:none}}" +
    ".arf{display:flex;flex-direction:column;gap:14px;padding:14px;box-sizing:border-box;" +
    "font:13px/1.5 var(--lumiverse-font-family,system-ui);color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf *{box-sizing:border-box}" +
    // The tab strip's holder. The strip has the cards' own color. Held at
    // the top, it also has the drawer's own color under that, so the rows
    // scrolling under it cannot be read through it, and a shadow along its
    // lower edge, which fades in and out. Lumiverse draws the drawer in
    // --lumiverse-bg-deep, so the held strip looks as it does at rest. No
    // blur is used: a phone browser can stop drawing a sticky box with a
    // backdrop-filter, and the strip then goes missing.
    //
    // A browser that can tell by itself that the strip is held does it here,
    // in the same frame as the scroll. arf-stuck is the script's fallback for
    // the rest.
    // Its width is also a container size, so the tabs can be fitted to the
    // room the strip has. The first line is for an engine that does not know
    // scroll-state, which drops the second line whole.
    ".arf-stick{position:sticky;top:0;z-index:4;container-type:inline-size;container-type:inline-size scroll-state}" +
    ".arf-stick .arf-tabs{transition:box-shadow .18s ease}" +
    ".arf-stick.arf-stuck .arf-tabs{" + STRIP_SHADOW + STRIP_HELD + "}" +
    ".arf[data-arf-pattern] .arf-stick.arf-stuck .arf-tabs{" + PAT_HELD + "}" +
    "@container scroll-state(stuck: top){.arf-stick .arf-tabs{" + STRIP_SHADOW + STRIP_HELD + "}" +
    ".arf[data-arf-pattern] .arf-stick .arf-tabs{" + PAT_HELD + "}}" +
    "@media (prefers-reduced-motion: reduce){.arf-stick .arf-tabs{transition:none}}" +
    ".arf-h{font-size:11px;letter-spacing:.05em;text-transform:uppercase;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-note{font-size:12px;line-height:1.45;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-lab{font-size:12.5px;color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-rule{height:1px;background:var(--lumiverse-border,rgba(147,112,219,.12));margin:2px 0}" +
    ".arf-col{display:flex;flex-direction:column;gap:5px}" +
    // Side by side where there is room, one above the other on a phone.
    ".arf-oncepicks{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px}" +
    // The browser hides a [hidden] element by giving it display:none, and any
    // rule of ours that sets display overrides it, because a class takes
    // priority over the user agent's sheet. Every arf-col above is display:flex, so hiding one did
    // nothing at all: the Watch card drew "What it is working out" with an
    // empty box under it on a refine that had no working to show. Said here,
    // once, rather than at each of the places that hide something.
    ".arf [hidden]{display:none!important}" +
    ".arf-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}" +
    ".arf-pair{display:inline-flex;gap:8px;flex-wrap:wrap;align-items:center;max-width:100%}" +
    ".arf-colorbad{font-size:12px;line-height:1.45;color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    // The status line keeps its dot beside the first line of words. Left to
    // wrap like any row, long words moved to a line of their own and the dot
    // sat on a line by itself above them.
    // 5px puts the 7px dot in the middle of a 12px line at 1.45.
    ".arf-statusline{flex-wrap:nowrap;align-items:flex-start}" +
    ".arf-statusline>.arf-dot{margin-top:5px}" +
    // Every digit the same width, so a countdown does not move the words
    // around it each second.
    ".arf-statusline>span:last-child{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;white-space:pre-line;font-variant-numeric:tabular-nums}" +
    // The refine buttons above the tabs, in two groups with a heading each:
    // replies, then your own messages. Two equal columns, so the buttons line
    // up rather than wrapping at whatever width each label happens to be. A
    // label too long for its column goes onto a second line inside its button.
    ".arf-btngroup{display:flex;flex-direction:column;gap:6px}" +
    ".arf-btngroup-h{font-size:12px;font-weight:600;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    // The rows are spaced by each button's top margin, not by a row gap. A
    // grid keeps its row gap open even for a row with nothing in it, so a
    // button opening in a row of its own arrived 8px at a time. A margin is
    // the button's own, and it opens and closes with it. The grid's own top
    // margin takes back the first row's.
    ".arf-btngrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px;row-gap:0;margin-top:-8px}" +
    ".arf-btngrid>*{margin-top:8px}" +
    ".arf-btngrid>.arf-btn{width:100%;min-width:0;white-space:normal;text-align:center;line-height:1.3}" +
    ".arf-btngrid>.arf-wide{grid-column:1/-1}" +
    ".arf-between{display:flex;align-items:center;gap:9px;justify-content:space-between}" +
    // Inputs sit on Lumiverse's own input color, so a theme that changes its
    // boxes changes these too, and take a neutral border so a theme with a
    // strong accent does not tint every box. Older builds without the input
    // color fall back to the fill.
    ".arf-field{width:100%;padding:8px 10px;border-radius:var(--lumiverse-radius,8px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-input-bg,var(--lumiverse-fill,rgba(0,0,0,.15)));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "font:13px/1.5 var(--lumiverse-font-family,system-ui);" +
    // The mark below fades up as the box is reached and back down as it is
    // left. On the base rule rather than on :focus, or it would only ever fade
    // one way: a transition written on the focused state is not there to run
    // once focus has gone.
    "transition:border-color var(--lumiverse-transition-fast,150ms ease)," +
    "box-shadow var(--lumiverse-transition-fast,150ms ease)}" +
    "@media (prefers-reduced-motion: reduce){.arf-field{transition:none}}" +
    // The mark on a field reached by keyboard. A soft ring in the accent at low
    // alpha, sitting on the field's own edge: a solid 2px outline with an
    // offset draws a second rounded rectangle around every box, which is a halo
    // rather than a focus mark.
    // Auto Retry's ring, to the pixel, so the two extensions mark a focused box
    // the same way. A 2px ring in the accent at low alpha with a short halo
    // behind it.
    //
    // The blur is kept tight on purpose. Sixteen of blur with two of spread
    // paints eighteen past the edge, and the rows here are nowhere near
    // eighteen apart, so it washes over whatever sits above and below and reads
    // as belonging to the row rather than to the box. Eight is far enough to be
    // a glow and short enough to stay inside the field's own gap.
    "input.arf-field:focus,textarea.arf-field:focus{outline:none;" +
    "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
    "box-shadow:" + FOCUS_RING + "}" +
    // A box that cannot be typed in, such as a block of a built-in prompt,
    // takes no mark when it is tapped. It can still be focused to select and
    // copy from, and a ring there said it was waiting for typing.
    "input.arf-field[readonly]:focus,textarea.arf-field[readonly]:focus{" +
    "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
    // The search box gets nothing on focus, not even that border change. It is
    // the first thing on the panel and it is focused the moment anybody uses
    // it, so a mark on it is lit most of the time it is on screen.
    ".arf-field[type=search]:focus,.arf-field[type=search]:focus-visible{outline:none;" +
    "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
    // The browser draws its own clear button inside a search field and takes
    // its color from the page's color scheme rather than from any CSS, so on
    // a dark panel it arrives as a white cross: the one thing here that does
    // not follow the theme, because it is the browser's element and not ours.
    // Replacing the glyph with a masked shape lets it take a color like
    // everything else.
    //
    // The fill is currentColor, the field's own text color, rather than a
    // theme variable. Naming a variable means naming a fallback, every fallback
    // here is a dark one, and a light theme that set the common colors and not
    // that one would paint a near-white cross on a near-white field. The
    // field's text color is whatever the theme asked for and the readability
    // sweep has already corrected it if it did not read, so whatever the cross
    // inherits is legible by the time it is used, with nothing to keep in step.
    //
    // Chrome and Safari only. Firefox draws no clear button in a search field,
    // so there is nothing there to restyle and nothing to break.
    ".arf-field[type=search]::-webkit-search-cancel-button{" +
    "-webkit-appearance:none;appearance:none;width:14px;height:14px;cursor:pointer;" +
    "background-color:currentColor;opacity:.6;" +
    "-webkit-mask:" + SEARCH_X + " center/contain no-repeat;" +
    "mask:" + SEARCH_X + " center/contain no-repeat}" +
    ".arf-field[type=search]::-webkit-search-cancel-button:hover{opacity:1}" +
    // A menu you pick from takes no mark at all, reached any way. The list
    // opening in front of you is the whole of the feedback, and a ring behind
    // it is decoration over the top of the thing it is pointing at. Auto Retry
    // does the same, so a dropdown behaves the same in both.
    "select.arf-field:focus,select.arf-field:focus-visible{outline:none;" +
    "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
    // The browser's own up and down arrows on a number box are drawn by the
    // browser rather than the theme, so on a dark panel they arrive as gray
    // chevrons belonging to no design here. The value is typed, and a focused
    // box still steps with the arrow keys.
    ".arf-field[type=number]::-webkit-outer-spin-button," +
    ".arf-field[type=number]::-webkit-inner-spin-button" +
    "{-webkit-appearance:none;appearance:none;margin:0}" +
    ".arf-field[type=number]{-moz-appearance:textfield;appearance:textfield}" +
    "textarea.arf-field{resize:vertical;min-height:64px}" +
    // A drawn arrow on every dropdown, the same as Auto Foley's, in place of
    // the browser's own, which differs on every device and ignores the theme.
    ".arf-selwrap{position:relative;display:block;min-width:0}" +
    ".arf-selwrap>select.arf-field{-webkit-appearance:none;appearance:none;padding-right:32px;text-overflow:ellipsis}" +
    ".arf-selwrap::after{content:\"\";position:absolute;right:13px;top:50%;width:7px;height:7px;" +
    "border-right:1.5px solid var(--lumiverse-text-muted,rgba(255,255,255,.65));border-bottom:1.5px solid var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
    "transform:translateY(-70%) rotate(45deg);pointer-events:none}" +
    // One transparent pixel of border always present, so giving a button an
    // edge when its fill is too quiet costs no layout.
    ".arf-btn{min-height:32px;padding:7px 12px;border-radius:var(--lumiverse-radius,8px);cursor:pointer;" +
    "font:12.5px var(--lumiverse-font-family,system-ui);border:1px solid transparent;" +
    "background:var(--lumiverse-secondary,rgba(128,128,128,.15));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "transition:background-color var(--lumiverse-transition-fast,150ms ease)}" +
    // A phone keeps the hover color on the last thing tapped, so it stays lit
    // after the tap. Each hover color is only for a device that hovers.
    "@media (hover: hover){.arf-btn:hover:not(:disabled){background:var(--lumiverse-secondary-hover,rgba(128,128,128,.25))}}" +
    // Filled with the accent at a tint, edged with it, and lettered in the
    // theme's own accent text color, which is the one token a theme defines
    // for exactly this: accent-colored words on the panel's own background.
    //
    // Not the accent at full strength with the label hardcoded white. That is
    // readable only on a theme whose accent is dark; on one whose accent is
    // light it is white on lavender, left for the contrast sweep to rescue a
    // moment after every repaint. Rescuing it works and still leaves the panel
    // one timing accident from a white label, which is a thing to stop
    // depending on rather than to keep measuring. The floating
    // widget has been drawn this way from the start and has never needed
    // rescuing. Heavier letters and the edge are what make it the loud one now.
    ".arf-btn.arf-primary{background:var(--lumiverse-primary-020,rgba(147,112,219,.2));" +
    "border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5));" +
    "color:var(--lumiverse-primary-text,rgba(186,135,255,.95));font-weight:600}" +
    "@media (hover: hover){.arf-btn.arf-primary:hover:not(:disabled){" +
    "background:var(--lumiverse-primary-050,rgba(147,112,219,.5))}}" +
    ".arf-btn:disabled{opacity:.5;cursor:not-allowed}" +
    ".arf-btn:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
    ".arf-box{-webkit-appearance:none;appearance:none;margin:0;flex:none;position:relative;" +
    "width:38px;height:22px;border-radius:11px;cursor:pointer;" +
    "background:var(--lumiverse-fill,rgba(0,0,0,.15));" +
    "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
    "transition:background-color var(--lumiverse-transition-fast,150ms ease)," +
    "border-color var(--lumiverse-transition-fast,150ms ease)}" +
    ".arf-box::after{content:\"\";position:absolute;top:50%;left:3px;transform:translateY(-50%);" +
    "width:14px;height:14px;border-radius:50%;" +
    "background:var(--lumiverse-text-muted,rgba(255,255,255,.55));" +
    // The knob slides a little past its end and springs back, as if it hit
    // the edge. Pressed, it stretches toward the way it is about to go.
    "transition:left 320ms cubic-bezier(.34,1.56,.64,1),width 200ms ease," +
    "background-color var(--lumiverse-transition-fast,150ms ease)}" +
    // The stretch is left out under Reduce motion. With no transition it
    // would jump wider on a press and jump back on release, which reads as
    // the switch catching.
    // arf-nudge is the same press, given by All and None.
    "@media (prefers-reduced-motion: no-preference){" +
    PRESS + ".arf-box:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge::after{width:18px}" +
    PRESS + ".arf-box:checked:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge:checked::after{left:15px}}" +
    ".arf-box:checked{background:var(--lumiverse-primary-020,rgba(147,112,219,.2));" +
    "border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
    ".arf-box:checked::after{left:19px;background:var(--lumiverse-primary,rgba(147,112,219,.9))}" +
    ".arf-box:disabled{opacity:.45;cursor:not-allowed}" +
    "@media (prefers-reduced-motion: reduce){.arf-box,.arf-box::after{transition:none}}" +
    ".arf-well{white-space:pre-wrap;line-height:1.5;font-size:12.5px;padding:8px 10px;" +
    "border-radius:var(--lumiverse-radius,8px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-fill,rgba(0,0,0,.15))}" +
    ".arf-well.arf-dim{color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    // One change of a refine, with its Put this back beside it. The words
    // wrap inside the box, so a long change never pushes the button off the
    // side on a phone.
    ".arf-change{display:flex;align-items:center;gap:8px}" +
    ".arf-change-text{flex:1;min-width:0;padding:6px 8px;white-space:normal;overflow-wrap:anywhere}" +
    ".arf-change .arf-btn{flex:none}" +
    // What changed, marked on the words rather than left for the reader to
    // find by comparing two paragraphs. Taken out is struck through in the
    // theme's danger color, put in is the success color, and anything the
    // rewrite left alone is drawn exactly as the rest of the text: the point is
    // that the changes stand out, and coloring the parts that did not change
    // would be coloring nearly all of it.
    //
    // Color is not the only mark on either. Somebody who cannot tell the two
    // apart still has the line through one of them, and the words themselves.
    // The reader can pick their own color for each, which is put on the
    // page's root. Unpicked, the theme's danger and success colors are used.
    // The color editor. The swatch is the size of a switch, with the
    // theme's edge. The sliders are tall enough to drag with a finger.
    ".arf-swatch{flex:none;width:44px;height:28px;padding:0;cursor:pointer;" +
    "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
    "border-radius:var(--lumiverse-radius,8px)}" +
    ".arf-swatch:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
    ".arf-coloredit{gap:10px;padding-top:4px}" +
    ".arf-colorcode{width:110px;flex:none}" +
    ".arf-colorline{display:grid;grid-template-columns:76px minmax(0,1fr) 40px;align-items:center;gap:8px}" +
    ".arf-colorname{font-size:12px;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-colorvalue{font-size:12px;text-align:right;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    // Lumiverse styles every slider on the page with input[type="range"] and
    // its track and thumb: a thin track, knob in the accent color and 44px
    // height. Each selector here names the element, the class and the type,
    // so it outranks those rules and the editor's own look is the one drawn.
    // The three sliders draw their own track and knob. Each track shows the
    // colors that slider can reach from the color in use, and the knob is
    // filled with that color, so where it sits reads at a glance. The track
    // and the knob come from --arf-track and --arf-thumb, set as the color
    // changes. The knob's ring and shadow keep it clear on light and dark
    // themes alike.
    "input.arf-colorrange[type=range]{-webkit-appearance:none;appearance:none;width:100%;min-width:0;height:28px;min-height:0;margin:0;background:transparent;cursor:pointer}" +
    "input.arf-colorrange[type=range]:focus{outline:none}" +
    "input.arf-colorrange[type=range]::-webkit-slider-runnable-track{height:12px;border-radius:999px;background:var(--arf-track,var(--lumiverse-fill,rgba(255,255,255,.12)));" +
    "box-shadow:inset 0 0 0 1px rgba(0,0,0,.25),inset 0 1px 2px rgba(0,0,0,.25)}" +
    "input.arf-colorrange[type=range]::-moz-range-track{height:12px;border-radius:999px;background:var(--arf-track,var(--lumiverse-fill,rgba(255,255,255,.12)));" +
    "box-shadow:inset 0 0 0 1px rgba(0,0,0,.25),inset 0 1px 2px rgba(0,0,0,.25)}" +
    "input.arf-colorrange[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:22px;height:22px;margin-top:-5px;border-radius:50%;" +
    "background:var(--arf-thumb,#fff);border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4);" +
    "transition:box-shadow 160ms ease-out}" +
    "input.arf-colorrange[type=range]::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:var(--arf-thumb,#fff);border:3px solid #fff;" +
    "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4);transition:box-shadow 160ms ease-out}" +
    // A soft ring in the theme's accent while the knob is held or focused,
    // so it is clear which slider is moving.
    "input.arf-colorrange[type=range]:focus-visible::-webkit-slider-thumb,input.arf-colorrange[type=range]:active::-webkit-slider-thumb{" +
    "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px rgba(147,112,219,.35);" +
    "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px color-mix(in srgb,var(--lumiverse-primary,#9370db) 35%,transparent)}" +
    "input.arf-colorrange[type=range]:focus-visible::-moz-range-thumb,input.arf-colorrange[type=range]:active::-moz-range-thumb{" +
    "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px rgba(147,112,219,.35);" +
    "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px color-mix(in srgb,var(--lumiverse-primary,#9370db) 35%,transparent)}" +
    // One rule for each engine. A rule naming the other engine's knob is
    // thrown away whole by a browser that does not know it.
    "html[data-arf-still] input.arf-colorrange[type=range]::-webkit-slider-thumb{transition:none}" +
    "html[data-arf-still] input.arf-colorrange[type=range]::-moz-range-thumb{transition:none}" +
    "@media (prefers-reduced-motion: reduce){input.arf-colorrange[type=range]::-webkit-slider-thumb{transition:none}" +
    "input.arf-colorrange[type=range]::-moz-range-thumb{transition:none}}" +
    "@media (pointer: coarse){.arf-swatch{width:52px;height:36px}input.arf-colorrange[type=range]{height:36px;min-height:0}" +
    ".arf-colorcode{height:36px}}" +
    // Drawn at full strength, so it is the theme's color exactly. The line
    // through it is what sets it apart from added words.
    ".arf-cut{color:var(--arf-cut-ink,var(--lumiverse-danger,#ef4444));text-decoration:line-through;" +
    "text-decoration-thickness:1px}" +
    ".arf-add{color:var(--arf-add-ink,var(--lumiverse-success,#22c55e))}" +
    ".arf-scroll{max-height:130px;overflow-y:auto}" +
    // The two versions in their own columns. They wrap to one on top of the
    // other once there is not room for two readable ones, which is what a
    // phone gives: two columns of twenty characters is worse than a scroll.
    ".arf-sbs{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}" +
    ".arf-sbs-col{flex:1 1 160px;min-width:0;display:flex;flex-direction:column;gap:4px}" +
    ".arf-sbs-lab{font-size:11.5px;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-well.arf-tall{max-height:340px}" +
    // A bar per check, with a mark where the line is. The fill takes the
    // accent where the check reached the line and the muted text color where
    // it did not, so the one that decided it stands out in any theme.
    ".arf-jevbar{position:relative;height:6px;margin-top:4px;border-radius:3px;overflow:hidden;" +
    "background:var(--lumiverse-fill,rgba(0,0,0,.15))}" +
    ".arf-jevfill{display:block;height:100%;border-radius:3px;" +
    "background:var(--lumiverse-text-muted,rgba(255,255,255,.65));opacity:.55}" +
    ".arf-jevfill-hit{background:var(--lumiverse-primary,rgba(147,112,219,.9));opacity:1}" +
    ".arf-jevline{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;" +
    "background:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-jevhit{color:var(--lumiverse-text,rgba(255,255,255,.9));font-weight:600}" +
    ".arf-dot{flex:none;width:7px;height:7px;border-radius:50%;" +
    "background:var(--lumiverse-text-dim,rgba(255,255,255,.4))}" +
    ".arf-dot.arf-live{background:var(--lumiverse-primary,rgba(147,112,219,.9))}" +
    ".arf-dot.arf-busy{background:var(--lumiverse-primary,rgba(147,112,219,.9));" +
    "animation:arf-breathe 1400ms ease-in-out infinite}" +
    "@keyframes arf-breathe{0%,100%{box-shadow:0 0 0 0 var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
    "50%{box-shadow:0 0 0 5px rgba(0,0,0,0)}}" +
    "@media (prefers-reduced-motion: reduce){.arf-dot.arf-busy{animation:none;" +
    "box-shadow:0 0 6px 1px var(--lumiverse-primary-020,rgba(147,112,219,.2))}}" +
    ".arf-when{flex:none;font-variant-numeric:tabular-nums;" +
    "color:var(--lumiverse-text-dim,rgba(255,255,255,.4))}" +
    // ---- the fold, as a box rather than a line of text ----
    // A heading you can click looks like a heading until you click it. Given an
    // edge, a fill and a caret that turns, it looks like a thing that opens,
    // which is the whole job.
    ".arf-fold{display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none;" +
    "width:100%;text-align:left;min-height:34px;padding:7px 10px;" +
    "border-radius:var(--lumiverse-radius-sm,5px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-fill-subtle,rgba(0,0,0,.1));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "font:12.5px var(--lumiverse-font-family,system-ui);" +
    "transition:background-color var(--lumiverse-transition-fast,150ms ease)}" +
    "@media (hover: hover){.arf-fold:hover{background:var(--lumiverse-secondary,rgba(128,128,128,.15))}}" +
    ".arf-fold:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
    ".arf-caret{flex:none;font-size:9px;width:9px;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-foldbody{display:flex;flex-direction:column;gap:11px;padding:2px 2px 4px 10px;" +
    "border-left:1px solid var(--lumiverse-border,rgba(147,112,219,.12));margin-left:5px}" +

    // ---- cards ----
    // Every group of settings gets a box of its own. This is the difference
    // between a panel you can scan and a column of rows you have to read: the
    // eye finds the edge of a box without being told to.
    ".arf-card{display:flex;flex-direction:column;gap:11px;padding:12px;" +
    "border-radius:var(--lumiverse-radius-md,10px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-fill-subtle,rgba(0,0,0,.1))}" +
    // The card's own title, big and plain: at 11px uppercase a heading reads as
    // another muted row.
    ".arf-cardh{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-cardh .arf-note{font-weight:400}" +

    // ---- the tab strip ----
    // Scrolls sideways rather than wrapping. Wrapped tabs move under each other
    // as the panel narrows, and the row you tapped is not where you left it.
    // A tray holding the tabs, with the one you are on filled in. Not a row of
    // labels with a line under the selected one: that is the tab strip every
    // panel has, and telling two of them apart at a glance is the one thing a
    // tab strip has to do. It is also the same way the companion extension
    // marks its tabs, so the two read as a pair.
    //
    // There is no line under the strip. A sideways scroller can also scroll up
    // and down unless told not to, and a line under tabs pulled down over it
    // makes the strip one pixel taller than it can show, so dragging up moved
    // the titles by that pixel. The tray
    // has nothing under it to sit over, so there is nothing to scroll.
    // One row, and it does not scroll. A scrolling strip slides under a finger
    // even when every tab already fits, because the padding and border put the
    // content a few pixels over the box, and a row that drifts sideways when
    // you meant to scroll the panel reads as the panel coming apart. Wrapping
    // instead dropped the last tab onto a second line, so the tabs give way at
    // the sides rather than the row breaking.
    // A selector can be one long string with nowhere to wrap, so it is allowed
    // to break anywhere rather than push the card sideways. The one in use is
    // marked by its border and its text color, not by a word after it. A
    // status after every line is harder to read.
    ".arf-pick{font-family:ui-monospace,monospace;font-size:11.5px;line-height:1.5;" +
    "overflow-wrap:anywhere;padding:3px 7px;border-radius:var(--lumiverse-radius-sm,5px);" +
    "border-left:2px solid transparent;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.55))}" +
    ".arf-pick-on{border-left-color:var(--lumiverse-success,#22c55e);" +
    "background:var(--lumiverse-fill-subtle,rgba(255,255,255,.04));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-pick-bad{border-left-color:var(--lumiverse-danger,#ef4444);" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-tabs{display:flex;flex-wrap:nowrap;gap:3px;overflow:hidden;" +
    "overscroll-behavior-x:none;touch-action:pan-y;scrollbar-width:none;-ms-overflow-style:none;" +
    "padding:3px;border-radius:var(--lumiverse-radius-md,10px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-fill-subtle,rgba(0,0,0,.1))}" +
    ".arf-tabs::-webkit-scrollbar{display:none}" +
    // The drawer's own scroll bar is hidden while it holds this tab, the same
    // as Auto Foley and Auto Retry. Lumiverse draws scroll bars that do not
    // fade, so it took up room at the side of the whole panel. The drawer
    // still scrolls. Lumiverse takes the tab out of the drawer when another
    // tab is picked, so every other tab keeps its scroll bar. Boxes inside
    // the panel keep theirs.
    ":has(>div>[data-arf-drawer]){scrollbar-width:none}" +
    ":has(>div>[data-arf-drawer])::-webkit-scrollbar{display:none;width:0;height:0}" +
    // Lumiverse styles every scroll bar on the page, with no least size for the
    // thumb, so a box holding a very long text gets a thumb a few pixels tall.
    // Inside our boxes it is never shorter than this, and keeps the theme's
    // color and shape.
    ".arf ::-webkit-scrollbar-thumb,.arf::-webkit-scrollbar-thumb{min-height:28px;min-width:28px}" +
    // The panel is built from nothing on every repaint, and the readability
    // sweep then writes colors onto it. Reading a computed color resolves the
    // element's style, so the write that follows counts as a change and the
    // transitions above start running: a rebuild that should be invisible
    // instead fades. Held off until the rebuild has been on the screen for a
    // frame, after which the only changes left are ones somebody asked for.
    ".arf-settling,.arf-settling *{transition:none!important}" +
    // The weight never changes with the state. A label that goes bold on select
    // is a label that gets wider, and the whole row shifts under the finger that
    // just tapped it.
    // Each tab starts at the width of its label, and the room left over is
    // shared equally. Equal widths cut "Prompt" and "Context" short on a phone
    // and in a narrow drawer, and a cut word is hard to read. Sharing the
    // spare room still gives every label the same space either side of it.
    ".arf-tab{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;" +
    "text-align:center;" +
    "cursor:pointer;background:transparent;border:0;" +
    "padding:8px 4px;white-space:nowrap;border-radius:calc(var(--lumiverse-radius-md,10px) - 3px);" +
    "font:12.5px var(--lumiverse-font-family,system-ui);" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
    "transition:color var(--lumiverse-transition-fast,150ms ease)," +
    "background var(--lumiverse-transition-fast,150ms ease)}" +
    // The smallest phones leave the row a few pixels short of every label, so
    // the space either side of a label shrinks there instead of the label.
    // Written as .arf-tabs .arf-tab so it outranks the taller padding a touch
    // screen gives every tab further down.
    "@media (max-width: 340px){.arf-tabs{gap:1px}.arf-tabs .arf-tab{padding-left:1px;padding-right:1px}}" +
    // The same where the strip itself is that narrow, such as a phone with
    // Lumiverse's UI Scale above 100%, which zooms the page and leaves the
    // screen's width as it was.
    "@container (max-width: 320px){.arf-tabs{gap:1px}.arf-tabs .arf-tab{padding-left:1px;padding-right:1px}}" +
    // Narrower still, such as a small phone at UI Scale 125%, the labels
    // themselves no longer fit, so their text is a little smaller there.
    "@container (max-width: 285px){.arf-tabs .arf-tab{font-size:11px}}" +
    "@media (hover: hover){.arf-tab:hover{color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "background:var(--lumiverse-primary-010,rgba(147,112,219,.1))}}" +
    // Filled, and the text at full strength. Two marks rather than one, because
    // a fill alone is lost on a theme that washes it out and color alone is
    // lost on one that flattens it.
    ".arf-tab[aria-selected=true]{color:var(--lumiverse-text,rgba(255,255,255,.95));" +
    "background:var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
    ".arf-tab:focus-visible{outline:none;" +
    "box-shadow:inset 0 0 0 2px var(--lumiverse-primary,rgba(147,112,219,.9))}" +
    ".arf-body{display:flex;flex-direction:column;gap:12px}" +
    // A pill for a count or a state, next to a card title.
    ".arf-pill{flex:none;font-size:11px;padding:2px 7px;border-radius:999px;" +
    "background:var(--lumiverse-secondary,rgba(128,128,128,.15));" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    // The labels for what changed the text, under a card's title.
    ".arf-parts{display:flex;flex-wrap:wrap;gap:6px}" +
    // One block in the prompt list. Indented and edged so eight of them read as
    // a list of things rather than as twenty-four loose rows.
    // Everything a block's fold hides, in one box. The gap matches the block's
    // own, so a block reads exactly the same open as it did before there was a
    // fold: this is a container the fold needs, not a change to the layout.
    ".arf-blockbody{display:flex;flex-direction:column;gap:7px}" +
    // Nothing in a box that is opening or closing is squeezed. Its height is
    // held while it moves, so a text box in it that gave way was squashed and
    // stretched while it could still be seen. Marked by unfold and foldAway,
    // and only for as long as they run.
    "[data-arf-folding]>*{flex-shrink:0!important}" +
    ".arf-block{display:flex;flex-direction:column;gap:7px;padding:9px 10px;" +
    "border-radius:var(--lumiverse-radius-sm,5px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:var(--lumiverse-fill,rgba(0,0,0,.15))}" +
    // Dimmed the moment it is switched off, and not faded. A block holds a box
    // of prose, thousands of characters of it, and animating the opacity of
    // anything holding text has the browser composite the whole of it for the
    // duration: the text is rasterized a different way while it travels and
    // then put back, which reads as the words shivering.
    ".arf-block.arf-hushed{opacity:.55}" +
    ".arf-mini{min-height:28px;width:32px;padding:0;font-size:13px;line-height:1}" +
    ".arf-btn.arf-mini2{min-height:26px;padding:3px 10px;font-size:11.5px}" +
    // The head of the block list: how many there are on the left, and the one
    // press that folds or opens them all on the right. The button keeps to one
    // line, since a label broken over three reads as three buttons.
    ".arf-foldbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 6px}" +
    ".arf-foldcount{color:var(--lumiverse-text-muted,rgba(255,255,255,.65));font-size:12px;min-width:0}" +
    ".arf-btn.arf-foldall{flex:none;white-space:nowrap}" +
    // Two choices side by side, where a menu would be heavier than the choice.
    // A row that only exists while the one above it is on. Indented and edged
    // so it reads as belonging to that row rather than as the next setting.
    ".arf-under{padding-left:11px;margin-left:3px;" +
    "border-left:2px solid var(--lumiverse-border,rgba(147,112,219,.12))}" +
    ".arf-seg{display:flex;gap:0;border-radius:var(--lumiverse-radius,8px);overflow:hidden;" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12))}" +
    ".arf-segbtn{flex:1;min-height:32px;padding:7px 10px;cursor:pointer;border:0;" +
    "font:12.5px var(--lumiverse-font-family,system-ui);background:transparent;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    ".arf-segbtn[aria-pressed=true]{background:var(--lumiverse-secondary,rgba(128,128,128,.15));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-segbtn:focus-visible{outline:none;" +
    "box-shadow:inset 0 0 0 2px var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
    "@media (pointer: coarse){.arf-segbtn{min-height:40px}}" +
    // A highlight under the mouse, for the two-way choices and the switches,
    // the same as every other button here has. Only where the device can
    // hover: a phone has none, and a tap does the work either way.
    // A ring rather than a new border color for the switches, since a switch
    // that is on already wears the accent border. The text boxes and lists
    // take the accent edge; one with the keyboard in it already has its own
    // mark and is left alone.
    "@media (hover: hover){" +
    ".arf-segbtn:not([aria-pressed=true]):hover{background:var(--lumiverse-fill-subtle,rgba(128,128,128,.08))}" +
    ".arf-box:hover:not(:disabled){box-shadow:0 0 0 3px var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
    ".arf-field:hover:not(:focus):not(:disabled):not([readonly]):not(.arf-bigta){border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
    "}" +
    // A finger needs room. The small round buttons grow to at least 32
    // pixels. The switches grow below, with the other sizes for a
    // finger: a pseudo-element around a checkbox is drawn but is not part of
    // what a tap can hit, so it cannot stand in for the switch being bigger.
    "@media (pointer: coarse){" +
    ".arf-x.arf-blockfold{min-width:32px;min-height:32px}" +
    "}" +
    // The floating button. Squared against the host's container rather than
    // trusting it, so it is a circle whatever shape the container turns out to
    // be: it was coming out as a squashed oval.
    // The floating button. Squared against the host's container rather than
    // trusting it, so it is a circle whatever shape the container turns out to
    // be: it was coming out as a squashed oval.
    //
    // Three states, and the color says which: quiet while nothing is running,
    // quieter still when there is nothing here to refine, and the theme's accent
    // while a refine is going. Auto Retry's button says on and off the same way,
    // so somebody running both reads one control rather than two.
    //
    // The base is opaque. A floating control sits over whatever the chat is
    // showing, and a fill with alpha in it takes the color of the message
    // underneath, so the same button is muddy over one reply and clear over the
    // next. The accent goes on as a second layer over that solid base rather
    // than replacing it.
    ".arf-float{width:100%;height:100%;aspect-ratio:1;display:flex;align-items:center;" +
    "justify-content:center;padding:0;cursor:pointer;border-radius:50%;" +
    "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.9))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.9)));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))}" +
    "@media (hover: hover){.arf-float:hover{border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5))}}" +
    // Nothing here to refine. The ink goes quiet and the edge with it, rather
    // than the whole button dropping to half opacity: dimming the lot dims the
    // mark as well, so the one part that says which extension this is goes with
    // it, and a faded control reads as broken rather than as idle. The button
    // stays reachable either way, since it is how somebody switches the
    // extension off and reaches the tab.
    ".arf-float.arf-idle{border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
    // Running. The accent goes on the fill and the edge, and a ring grows out of
    // the button and fades, over and over, for as long as it lasts.
    //
    // The pulse was taken out once on the grounds that the hold ring already
    // rings this button. That was wrong: the hold ring is only on screen while a
    // finger is down, and this is only on screen while a refine is running, so
    // the two are almost never up together, and they say different things in
    // different places. One grows outward from the edge, the other fills along
    // it.
    //
    // The shadow the button always has is carried in every frame of the
    // animation. An animation on box-shadow replaces the property outright, so
    // leaving it out dropped the button flat against the chat each time round.
    ".arf-float.arf-working{border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5));" +
    "background-image:linear-gradient(var(--lumiverse-primary-020,rgba(147,112,219,.2))," +
    "var(--lumiverse-primary-020,rgba(147,112,219,.2)))," +
    "linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.9))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.9)));" +
    "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))," +
    "0 0 0 3px var(--lumiverse-primary-020,rgba(147,112,219,.18));" +
    "animation:arf-pulse 1400ms ease-out infinite}" +
    "@keyframes arf-pulse{" +
    "0%{box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))," +
    "0 0 0 0 var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
    "70%{box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))," +
    "0 0 0 10px rgba(0,0,0,0)}" +
    "100%{box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))," +
    "0 0 0 0 rgba(0,0,0,0)}}" +
    // A press lightens the whole button and shrinks it a little, and it grows
    // back on release, so a tap answers whether or not it changed anything.
    // With Reduce motion on it only lightens, since a size change with no
    // movement is a jump. A press is also how
    // the menu is opened, and the ring below is what tells the two apart: a
    // lighter button on its own is a tap, with the ring running it is a hold.
    //
    // The ring shows a hold and nothing else. The eye already shows that a
    // refine is running, so a second ring for that would say the same thing
    // twice.
    ".arf-float:active{filter:brightness(1.15)}" +
    "@media (prefers-reduced-motion: no-preference){" + PRESS + ".arf-float:active{transform:scale(.94)}}" +
    ".arf-float{transition:color 260ms cubic-bezier(.2,.7,.3,1)," +
    "border-color 260ms cubic-bezier(.2,.7,.3,1)," +
    "background-image 260ms cubic-bezier(.2,.7,.3,1)," +
    "box-shadow 260ms cubic-bezier(.2,.7,.3,1),opacity 260ms cubic-bezier(.2,.7,.3,1)," +
    "transform 260ms cubic-bezier(.2,.7,.3,1);position:relative}" +
    ".arf-float .arf-glyph{display:flex;align-items:center;justify-content:center;line-height:0}" +
    // The ring starts at the top and fills clockwise, which is the direction
    // every progress ring people have already used goes.
    ".arf-float .arf-hold{position:absolute;inset:0;width:100%;height:100%;" +
    "pointer-events:none;transform:rotate(-90deg);opacity:0;" +
    "color:var(--lumiverse-primary,rgba(147,112,219,.9));transition:opacity 200ms ease-out}" +
    // Drawn at zero length when nothing is held, so there is one circle that
    // grows rather than a circle that appears.
    ".arf-float .arf-hold circle{stroke-dasharray:" + HOLD_RING_LEN + ";" +
    "stroke-dashoffset:" + HOLD_RING_LEN + ";transition:stroke-dashoffset 160ms ease-out}" +
    ".arf-float[data-arf-holding] .arf-hold{opacity:1;" +
    "transition:opacity 90ms linear " + HOLD_RING_WAIT + "ms}" +
    // Linear, so the ring fills at one steady rate and how far round it has gone
    // is how far through the hold you are. Eased would run ahead or behind.
    ".arf-float[data-arf-holding] .arf-hold circle{stroke-dashoffset:0;" +
    "transition:stroke-dashoffset " + HOLD_RING_MS + "ms linear}" +
    "@media (prefers-reduced-motion: reduce){" +
    ".arf-float{transition:none}" +

    // The ring that grows is movement and nothing else. What it says, that a
    // refine is running, is said by the fill, the edge and the tooltip too.
    ".arf-float.arf-working{animation:none}" +
    // The ring is movement and nothing else: it says how far through a hold you
    // are and carries no state worth showing still. Somebody who asked for less
    // movement gets the menu on the same hold with nothing drawn.
    ".arf-float .arf-hold{display:none}}" +
    "@media (pointer: coarse){.arf-btn.arf-mini2{min-height:34px;padding:6px 12px}}" +
    // A setting's label with the "?" that holds its description, so the two sit
    // on one line and the row keeps its height whether or not it has one.
    ".arf-labrow{display:flex;align-items:center;gap:6px;min-width:0}" +
    ".arf-q{flex:none;width:18px;height:18px;padding:0;line-height:1;font-size:11px;" +
    "border-radius:50%;border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background:transparent;color:var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
    "cursor:pointer;display:inline-flex;align-items:center;justify-content:center;" +
    // The border only. The text color is the readability sweep's to write, and
    // a theme that makes its own muted color unreadable has that rewritten a
    // frame after the panel is built: animating it means the repair can be
    // watched happening, which is the label reading correct, then wrong, then
    // correct.
    "font-family:inherit;" +
    "transition:border-color var(--lumiverse-transition-fast,150ms ease)}" +
    '.arf-q[aria-expanded="true"]{' +
    "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
    "color:var(--lumiverse-primary-text,rgba(186,135,255,.95))}" +
    "@media (hover: hover){.arf-q:hover{" +
    "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
    "color:var(--lumiverse-primary-text,rgba(186,135,255,.95))}}" +
    // A finger needs a bigger target than a cursor does, and this is the
    // smallest control on the panel.
    "@media (pointer: coarse){.arf-q{width:32px;height:32px;font-size:14px}}" +
    // The description itself, parented to the page rather than to the row: the
    // panel is a scroll box and anything inside it would be clipped at the edge.
    // Opaque, since it sits directly over the rows below the one it belongs to:
    // the theme's solid surface is painted first and the elevated color laid
    // over it, so the tint follows the theme and nothing shows through.
    ".arf-hint{position:fixed;z-index:2147483300;box-sizing:border-box;padding:8px 10px;" +
    "border-radius:var(--lumiverse-radius,8px);" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.98))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.98)));" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "font:12px/1.45 var(--lumiverse-font-family,system-ui);" +
    // Fades in where it opens and out where it stood, the same as the card
    // that comes up when a refine finishes, and slides 4px away from the row
    // it belongs to: up when it opens over the row, down when it opens under
    // it. It is placed with no offset and no transition, since placeFixed
    // reads the box's rect and would count an offset into its position.
    // data-arf-from then sets where the slide starts, and data-arf-moving
    // turns the transition on, in that order, so the slide runs from there.
    "opacity:0;transform:none}" +
    '.arf-hint[data-arf-from="over"]{transform:translateY(4px)}' +
    '.arf-hint[data-arf-from="under"]{transform:translateY(-4px)}' +
    '.arf-hint[data-arf-moving]{transition:opacity 140ms ease-out,transform 140ms ease-out}' +
    '.arf-hint[data-arf-open]{opacity:1;transform:none}' +
    "@media (prefers-reduced-motion: reduce){.arf-hint[data-arf-from],.arf-hint[data-arf-moving]{transition:none;transform:none}}" +
    // The card that comes up on the page when a refine finishes, so the answer to
    // "what did it change" is in front of you rather than behind a tab you have
    // to know to open. Bottom right on a desktop, across the bottom on a phone,
    // and never over the message box.
    ".arf-pop{position:fixed;right:12px;bottom:12px;z-index:2147483000;" +
    "width:min(380px,calc(100vw - 24px));max-height:min(70vh,560px);" +
    "display:flex;flex-direction:column;gap:8px;box-sizing:border-box;padding:12px;" +
    "border-radius:var(--lumiverse-radius-lg,12px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.96))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.96)));" +
    "box-shadow:var(--lumiverse-shadow-xl,0 20px 60px rgba(0,0,0,.5));" +
    "font-family:var(--lumiverse-font-family,system-ui);font-size:13px;" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9));overflow:hidden}" +
    // A dim behind it, so the eye goes to the card rather than hunting the page
    // under it for what changed. Light enough to read the chat through, since
    // the card is about a message sitting right there, and a tap anywhere on it
    // closes, which is what everybody expects of a dim.
    ".arf-shade{position:fixed;inset:0;z-index:2147482999;" +
    "background:var(--lumiverse-modal-backdrop,rgba(0,0,0,.45))}" +
    // A large card fades in and slides up a little, and a dim fades in. Neither
    // grows, since a large card growing is a lot of movement to look at. On
    // the way out they fade, and the card slides down a little. Only opacity
    // and position move, which the browser draws without laying out the page
    // again.
    ".arf-pop,.arf-bigbox{animation:arf-card-in 220ms cubic-bezier(.2,.8,.28,1) both}" +
    ".arf-shade,.arf-over{animation:arf-fade-in 200ms ease-out both}" +
    "@keyframes arf-card-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}" +
    "@keyframes arf-fade-in{from{opacity:0}to{opacity:1}}" +
    ".arf-leaving{pointer-events:none;animation:arf-fade-out 160ms ease-in both!important}" +
    ".arf-pop.arf-leaving{animation:arf-card-out 160ms ease-in both!important}" +
    "@keyframes arf-fade-out{from{opacity:1}to{opacity:0}}" +
    "@keyframes arf-card-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(6px)}}" +
    // A refine landing on the card lights its edge once: a soft glow in the
    // accent color that rises over about half a second and fades back over
    // a second, then is gone. Slow and once, so it reads as a glow and never
    // as a blink. It is drawn on a layer of its own and only its opacity
    // moves.
    ".arf-pop::after{content:\"\";position:absolute;inset:0;border-radius:inherit;pointer-events:none;" +
    "box-shadow:inset 0 0 0 2px var(--lumiverse-primary-050,rgba(147,112,219,.5))," +
    "inset 0 0 22px var(--lumiverse-primary-020,rgba(147,112,219,.2));opacity:0}" +
    ".arf-pop.arf-glow::after{animation:arf-glow 1600ms ease-in-out 120ms both}" +
    "@keyframes arf-glow{0%{opacity:0}35%{opacity:.9}100%{opacity:0}}" +
    // A row switched on where somebody is already looking. It fades down into
    // place rather than appearing between two frames, which is the difference
    // between a row arriving and the page having flinched.
    // On a phone it spans the width and sits above the input bar rather than on
    // top of it, so it can be read while you carry on.
    "@media (max-width: 560px){.arf-pop{left:12px;right:12px;bottom:76px;" +
    "width:auto;max-height:68vh}}" +
    // One scroll region, not three. A fixed header over two wells that each
    // scroll on their own means, on a 320px phone, two boxes clipped
    // mid-sentence with nothing to say they hold more, and a scroll inside a
    // scroll inside a page to reach it. The header and the buttons stay put and
    // everything between them scrolls together.
    ".arf-pop-body{flex:1;min-height:0;overflow-y:auto;display:flex;" +
    "flex-direction:column;gap:6px}" +
    ".arf-pop .arf-scroll{max-height:none;overflow:visible}" +
    ".arf-pop-row{flex:none}" +
    ".arf-x{-webkit-appearance:none;appearance:none;background:none;border:0;padding:2px 6px;" +
    "font-size:18px;line-height:1;cursor:pointer;border-radius:var(--lumiverse-radius-sm,5px);" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
    "@media (hover: hover){.arf-x:hover{color:var(--lumiverse-text,rgba(255,255,255,.9))}}" +
    ".arf-x:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
    // The fold on a block. Its own class, not the panel's fold caret: that one
    // is 9px inside a heading, and this one is a button beside a tick box.
    // Fixed at the width the two carets share, so the name beside it does not
    // shift when one turns.
    ".arf-blockfold{font-size:12px;padding:2px 4px;min-width:16px;text-align:center;flex:0 0 auto}" +
    ".arf-swaphead{display:flex;align-items:center;gap:6px;width:100%;min-height:32px;padding:2px 0;background:none;border:none;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:6px}" +
    "@media (hover:hover){.arf-swaphead:hover{background:var(--lumiverse-fill-subtle,rgba(255,255,255,.04))}}" +
    ".arf-swapsum{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    // A block's name and role on a built-in prompt, as text where a box would be.
    ".arf-blockname,.arf-blockrole{min-width:0;overflow-wrap:anywhere;color:var(--lumiverse-text,rgba(255,255,255,.9));" +
    "font:13px/1.5 var(--lumiverse-font-family,system-ui)}" +
    // The full-screen editor for one block of text.
    ".arf-over{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;" +
    "justify-content:center;padding:16px;box-sizing:border-box;" +
    "background:var(--lumiverse-modal-backdrop,rgba(0,0,0,.6))}" +
    ".arf-bigbox{display:flex;flex-direction:column;gap:10px;width:min(760px,96vw);" +
    "height:min(82vh,700px);box-sizing:border-box;padding:14px;" +
    "border-radius:var(--lumiverse-radius-lg,12px);" +
    "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
    "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
    "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.9))," +
    "var(--lumiverse-bg-elevated,rgba(35,30,48,.9)));" +
    "box-shadow:var(--lumiverse-shadow-xl,0 20px 60px rgba(0,0,0,.5))}" +
    "textarea.arf-bigta{flex:1;min-height:0;resize:none}" +
    // The before and after at full size. The marked text fills the box and
    // scrolls as one, rather than in a few lines at a time.
    ".arf-bigdiff{flex:1;min-height:0;overflow-y:auto}" +
    ".arf-bigdiff .arf-scroll{max-height:none;overflow:visible}" +
    // Nothing on focus or on hover here, not even the border change the small
    // boxes get. The editor is one box filling the screen, opened on purpose,
    // with nothing to tab between: a mark saying which box has focus answers
    // a question nobody was asking, and at this size it draws a line down the
    // whole window. The hover rule for boxes leaves .arf-bigta out.
    "textarea.arf-bigta:focus,textarea.arf-bigta:focus-visible{outline:none;box-shadow:none;" +
    "border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
    // The button this extension puts on a message and in the input bar. Styled
    // to sit with the host's own icon buttons rather than to stand out: it is
    // one more action in a row of them, not a badge.
    // ---- the eye ----
    // One shape, and everywhere it is drawn it is drawn shut. Shut is the mark
    // at rest: the extension is not reading anything, so the eye is not open.
    //
    // Everything moves around the middle of the 24 box rather than the middle of
    // whatever each part's own bounds happen to be, so the lid shuts onto the
    // eye's center line and the pupil crosses the eye rather than drifting off
    // its own edge.
    ".arf-eye .arf-eye-ball,.arf-eye .arf-eye-lid,.arf-eye .arf-eye-pupil{" +
    "transform-box:view-box;transform-origin:12px 12px}" +
    ".arf-eye .arf-eye-ball{transform:scaleY(.1);opacity:0;" +
    "transition:transform " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)," +
    "opacity " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)}" +
    ".arf-eye .arf-eye-lid{opacity:1;" +
    "transition:opacity " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)}" +
    // Reading. The lid lifts and the eye comes up from its own center line
    // rather than being swapped for a second drawing, so opening and shutting
    // are one movement in either direction.
    ".arf-eye.arf-eye-read .arf-eye-ball{" +
    "transform:none;opacity:1}" +
    ".arf-eye.arf-eye-read .arf-eye-lid{opacity:0}" +
    // Pointing at a button opens the eye on it. A mark that answers the pointer
    // is the cheapest way to say a thing can be pressed, and it is the same
    // movement the rest of this does rather than a second idea.
    // Only the eyes with nothing else to say. The floating button is shut
    // because no refine is running, which is a fact about the extension rather
    // than about where your pointer is, so pointing at it changes nothing.
    // Only where there is a real pointer. A phone has no hover, and tapping a
    // button leaves it matching :hover in most mobile browsers until something
    // else is tapped, so without this the eye sat open on whichever button you
    // last used. Focus is outside the guard: reaching a button by keyboard
    // should open its eye on any device.
    "@media (hover: hover){" +
    "button:hover .arf-eye.arf-opens .arf-eye-ball," +
    "[role=\"button\"]:hover .arf-eye.arf-opens .arf-eye-ball{transform:none;opacity:1}" +
    "button:hover .arf-eye.arf-opens .arf-eye-lid," +
    "[role=\"button\"]:hover .arf-eye.arf-opens .arf-eye-lid{opacity:0}}" +
    "button:focus-visible .arf-eye.arf-opens .arf-eye-ball{transform:none;opacity:1}" +
    "button:focus-visible .arf-eye.arf-opens .arf-eye-lid{opacity:0}" +


    // Reading: the pupil crosses the eye at the pace of somebody scanning a
    // line, then snaps back to the start the way an eye does at the end of one.
    // Linear across, eased on the way back, which is what makes it read as
    // reading rather than as something swinging.
    "@keyframes arf-read{" +
    "0%{transform:translateX(-4.6px);animation-timing-function:linear}" +
    "66%{transform:translateX(4.6px);animation-timing-function:cubic-bezier(.65,0,.25,1)}" +
    "100%{transform:translateX(-4.6px)}}" +
    // A blink on the way back, which is when a real one happens. Shallow on
    // purpose: shutting the eye fully at this size reads as the icon flickering.
    "@keyframes arf-blink{0%,66%{transform:scaleY(1)}" +
    "73%{transform:scaleY(.28)}80%,100%{transform:scaleY(1)}}" +
    ".arf-eye.arf-eye-read .arf-eye-pupil{animation:arf-read 1700ms infinite}" +
    ".arf-eye.arf-eye-read .arf-eye-ball{animation:arf-blink 1700ms infinite}" +
    // Finished. One long blink and the eye shuts, rather than the lid dropping
    // the instant the answer lands. A refine ending is the one moment the button
    // has something to say, and a state that arrives and leaves in the same
    // frame says it to nobody.
    "@keyframes arf-done{0%{transform:scaleY(1);opacity:1}" +
    "34%{transform:scaleY(1);opacity:1}" +
    "52%{transform:scaleY(.12);opacity:1}" +
    "70%{transform:scaleY(1);opacity:1}" +
    "100%{transform:scaleY(.1);opacity:0}}" +
    "@keyframes arf-done-lid{0%,70%{opacity:0}100%{opacity:1}}" +
    ".arf-eye.arf-eye-done .arf-eye-ball{" +
    "animation:arf-done " + EYE_DONE_MS + "ms cubic-bezier(.2,.7,.3,1) both}" +
    ".arf-eye.arf-eye-done .arf-eye-lid{" +
    "animation:arf-done-lid " + EYE_DONE_MS + "ms cubic-bezier(.2,.7,.3,1) both}" +
    // Called off. The eye shuts at once and keeps going a little past flat
    // before it settles, which is a thing stopping short does and finishing does
    // not. No blink: a blink is what an eye does when it has read something.
    "@keyframes arf-stop{0%{transform:scaleY(1);opacity:1}" +
    "62%{transform:scaleY(.06);opacity:.85}" +
    "100%{transform:scaleY(.1);opacity:0}}" +
    "@keyframes arf-stop-lid{0%{opacity:0}46%{opacity:.5}100%{opacity:1}}" +
    ".arf-eye.arf-eye-stop .arf-eye-ball{" +
    "animation:arf-stop " + EYE_STOP_MS + "ms cubic-bezier(.35,0,.25,1) both}" +
    ".arf-eye.arf-eye-stop .arf-eye-lid{" +
    "animation:arf-stop-lid " + EYE_STOP_MS + "ms cubic-bezier(.35,0,.25,1) both}" +
    // A reader who has asked for less movement gets the eye open and still
    // wherever it is drawn. A mark that never moves is better open than shut:
    // shut is only readable next to the open one, and there would be no open one
    // to read it against. The buttons still say in words what they are doing.
    "@media (prefers-reduced-motion: reduce){" +
    ".arf-eye .arf-eye-ball{transform:none;opacity:1;transition:none;animation:none}" +
    ".arf-eye .arf-eye-lid{opacity:0;transition:none;animation:none}" +
    ".arf-eye.arf-eye-read .arf-eye-pupil,.arf-eye.arf-eye-read .arf-eye-ball," +
    ".arf-eye.arf-eye-done .arf-eye-ball,.arf-eye.arf-eye-done .arf-eye-lid," +
    ".arf-eye.arf-eye-stop .arf-eye-ball,.arf-eye.arf-eye-stop .arf-eye-lid{" +
    "animation:none}}" +
    // Keep the eye still. Shut at rest and open while a refine runs, with
    // nothing in between: no pupil crossing, no blink, no opening to a pointer.
    // Keyed on the page's root so it reaches every eye wherever it is drawn,
    // and written after the reduced-motion rules so it wins over them too.
    "html[data-arf-still-eyes] .arf-eye .arf-eye-ball,html[data-arf-still-eyes] .arf-eye .arf-eye-lid," +
    "html[data-arf-still-eyes] .arf-eye .arf-eye-pupil{animation:none!important;transition:none!important}" +
    //
    // The pointer rules leave a reading eye alone, so every eye shows the same
    // state while a refine runs. A phone keeps a button hovered after it is
    // tapped, and these rules are more specific than the reading ones below,
    // so without that a tapped drawer tab would show its eye shut.
    "html[data-arf-still-eyes] .arf-eye .arf-eye-ball," +
    "html[data-arf-still-eyes] button:hover .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-ball," +
    "html[data-arf-still-eyes] [role=\"button\"]:hover .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-ball," +
    "html[data-arf-still-eyes] button:focus-visible .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-ball{transform:scaleY(.1);opacity:0}" +
    "html[data-arf-still-eyes] .arf-eye .arf-eye-lid," +
    "html[data-arf-still-eyes] button:hover .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-lid," +
    "html[data-arf-still-eyes] [role=\"button\"]:hover .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-lid," +
    "html[data-arf-still-eyes] button:focus-visible .arf-eye.arf-opens:not(.arf-eye-read) .arf-eye-lid{opacity:1}" +
    "html[data-arf-still-eyes] .arf-eye.arf-eye-read .arf-eye-ball{transform:none;opacity:1}" +
    "html[data-arf-still-eyes] .arf-eye.arf-eye-read .arf-eye-lid{opacity:0}" +
    // ---- reduce motion ----
    // Nothing of ours moves or fades: not a fade, not a slide, not the eye, not
    // a pulse. With Reduce motion on, the page's root carries the mark. A
    // device set to reduce motion gets the same through the media query.
    // Every part of the panel and the page has a class starting arf-, so one
    // rule reaches all of it. Code that waits for a transition to end also
    // has a timer, so nothing waits on one that never runs.
    STILL_RULES("html[data-arf-still] ") +
    "html[data-arf-still] .arf-float .arf-hold{display:none}" +
    "@media (prefers-reduced-motion: reduce){" + STILL_RULES("") + "}" +
    // ---- saying something is wrong, in the theme's own colors ----
    // Lumiverse has a danger color and a success color, and a warning drawn
    // in neither reads as one more muted paragraph. Tinted background, matching
    // edge, text left at full strength so the color is the signal rather than
    // the thing you have to read through.
    ".arf-warn,.arf-bad,.arf-good{display:flex;gap:8px;align-items:flex-start;" +
    "font-size:12px;line-height:1.45;padding:8px 10px;" +
    "border-radius:var(--lumiverse-radius-sm,5px);border:1px solid;" +
    "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
    ".arf-warn{border-color:var(--lumiverse-warning,#f59e0b);" +
    "background:color-mix(in srgb,var(--lumiverse-warning,#f59e0b) 12%,transparent)}" +
    ".arf-bad{border-color:var(--lumiverse-danger,#ef4444);" +
    "background:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 12%,transparent)}" +
    ".arf-good{border-color:var(--lumiverse-success,#22c55e);" +
    "background:color-mix(in srgb,var(--lumiverse-success,#22c55e) 12%,transparent)}" +
    // The mark at the front of one. A glyph rather than a colored dot alone,
    // so the line still says which kind it is to somebody who cannot tell the
    // three colors apart.
    ".arf-sign{flex:none;font-weight:700;line-height:1.45}" +
    ".arf-warn .arf-sign{color:var(--lumiverse-warning,#f59e0b)}" +
    ".arf-bad .arf-sign{color:var(--lumiverse-danger,#ef4444)}" +
    ".arf-good .arf-sign{color:var(--lumiverse-success,#22c55e)}" +
    // A button that throws something away. A light wash of the danger color
    // with a softer edge, so it reads as the careful one without a hard red
    // outline, and is still far from a solid red fill that would draw the eye
    // to the one control that should not be pressed by accident. The label
    // mixes the danger color with the theme's text color, lighter on a dark
    // theme and deeper on a light one, so it stays red and still reads
    // against the wash. Auto Retry's Delete is drawn the same way.
    ".arf-btn.arf-danger{border-color:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 45%,transparent);" +
    "color:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 70%,var(--lumiverse-text,#eee));" +
    "background:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 12%,transparent)}" +
    "@media (hover: hover){.arf-btn.arf-danger:hover:not(:disabled){" +
    "background:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 22%,transparent)}}" +
    // ---- logs, counts and pieces of prompts ----
    // The host's own monospace, so timestamp columns line up, character
    // counts read as numbers, and the text of a prompt looks like the thing
    // that gets sent rather than like prose about it.
    ".arf-mono{font-family:var(--lumiverse-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);" +
    "font-variant-numeric:tabular-nums}" +
    ".arf-well.arf-mono{font-size:12px}" +
    ".arf-grow{flex:1;min-width:0}" +
    // ---- a checkbox comfortable under a mouse is too small for a finger ----
    // The width of the screen does not say which is in use. This asks directly.
    "@media (pointer: coarse){" +
    ".arf-btn{min-height:40px;padding:10px 14px}" +
    ".arf-btn.arf-mini{min-height:40px;width:40px;padding:0}" +
    ".arf-btn.arf-foldall{min-height:40px;padding:0 14px}" +
    ".arf-fold{min-height:44px}" +
    ".arf-tab{padding:12px 4px}" +
    // 32 pixels high inside its border, so the whole switch is a tap target
    // of at least that.
    ".arf-box{width:52px;height:32px;border-radius:17px}" +
    ".arf-box::after{width:24px;height:24px;left:4px}" +
    ".arf-box:checked::after{left:24px}" +
    "}@media (pointer: coarse) and (prefers-reduced-motion: no-preference){" +
    PRESS + ".arf-box:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge::after{width:29px}" +
    PRESS + ".arf-box:checked:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge:checked::after{left:19px}}" +
    "@media (pointer: coarse){" +
    // A little room around it takes the tap too, so a finger that lands just
    // off the edge still flips it. Auto Retry's tick boxes have the same.
    ".arf-box::before{content:\"\";position:absolute;inset:-6px -4px}" +
    ".arf-field{padding:10px 12px}}" +
    // The buttons that sit in Lumiverse's own slots. Drawn from theme
    // variables rather than copied off the host's buttons, whose class names
    // carry a build hash: the colors follow the reader's theme and there is
    // nothing to keep in step with a Lumiverse rebuild.
    ".arf-slot{display:inline-flex;align-items:center;justify-content:center;" +
    "background:none;border:0;margin:0;padding:5px;border-radius:8px;" +
    "line-height:0;cursor:pointer;-webkit-tap-highlight-color:transparent;" +
    "color:var(--lumiverse-text-muted,rgba(255,255,255,.62));" +
    "transition:color .15s ease,opacity .15s ease}" +
    "@media (hover: hover){.arf-slot:hover{color:var(--lumiverse-text,rgba(255,255,255,.92))}}" +
    ".arf-slot:focus-visible{outline:2px solid var(--lumiverse-primary,#8b5cf6);" +
    "outline-offset:2px}" +
    ".arf-slot svg{display:block;width:14px;height:14px}" +
    // While a refine is running. It stays pressable, because pressing it is how
    // somebody is told one is already going. On the attribute rather than the
    // class, because a button standing in one of the host's rows wears the
    // host's classes and not this extension's.
    "[data-arf-slot][aria-busy=true]{opacity:.55}" +
    // The message one is a block in the message's own column, so it needs a row
    // of its own to sit in. Centered, which is where the host puts the row of
    // buttons under it.
    ".arf-slot-row{display:flex;justify-content:center;align-items:center;" +
    "padding:2px 0}" +
    // A finger gets a wider target in the row that is this extension's to lay
    // out. A button in one of the host's rows is padded the way that row pads
    // its own, since a taller one would push the row out for the sake of a
    // target the buttons either side of it do not have.
    "@media (pointer:coarse){.arf-slot-row .arf-slot{padding:9px}}";

  let styleEl: any = null;
  function injectStyle() {
    try {
      if (styleEl || typeof document === "undefined") return;
      styleEl = document.createElement("style");
      styleEl.setAttribute("data-arf-style", "1");
      styleEl.textContent = CSS;
      document.head.appendChild(styleEl);
      disposers.push(() => {
        try {
          styleEl && styleEl.remove();
        } catch (_) {}
        styleEl = null;
      });
    } catch (_) {}
  }

  // ---- small builders ----
  const el = (tag: string, cls?: string, text?: string) => {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  };
  const heading = (text: string) => el("div", "arf-h", text);
  const note = (text: string) => el("div", "arf-note", text);
  // Two buttons that wrap as one, so the second never sits alone on a line.
  // They still wrap apart when even the two of them are wider than the row,
  // so nothing runs off the side.
  function heldTogether(a: HTMLElement, b: HTMLElement): HTMLElement {
    const pair = el("span", "arf-pair");
    pair.appendChild(a);
    pair.appendChild(b);
    return pair;
  }

  function button(label: string, primary: boolean): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "arf-btn" + (primary ? " arf-primary" : "");
    b.textContent = label;
    // Named after what it says, so a rebuild can find the same button again and
    // leave it where your finger already is. A button whose press rewrites the
    // whole prompt is the one that would otherwise be somewhere else by the
    // time the panel comes back.
    b.setAttribute("data-arf-btn", label);
    return b;
  }
  // A line that says something is wrong, or is about to be, or went right.
  // Each carries a glyph as well as a color, so the three are told apart
  // without relying on being able to tell the three colors apart.
  function notice(kind: "warn" | "bad" | "good", text: string): HTMLElement {
    const box = el("div", "arf-" + kind);
    box.appendChild(el("span", "arf-sign", kind === "good" ? "\u2713" : "!"));
    box.appendChild(el("span", "arf-grow", text));
    return box;
  }
  const warn = (t: string) => notice("warn", t);
  const bad = (t: string) => notice("bad", t);

  // ---- the tab ----
  let tab: any = null;
  let badge: string | null = null;
  let transferSaid: string | null = null;

  function setBadge(v: string | null) {
    // Written only when it changes. This goes to the host on every call, and a
    // panel that repaints on a timer would otherwise say the same thing several
    // times a second.
    if (v === badge) return;
    badge = v;
    try {
      tab && tab.setBadge && tab.setBadge(v);
    } catch (_) {}
  }

  // A prompt that never shows the model the message is a prompt that cannot do
  // anything, and it is the one mistake the block editor makes possible.
  const holdsTurn = (list: Block[]) =>
    list.some((b) => b.on && String(b.text || "").indexOf(TURN_MACRO) >= 0);
  // The reply prompt, which is the one the automatic pass and the refine button
  // use. The own-messages prompt is checked where it is edited.
  const noTurn = () => !holdsTurn(blockList("blocks"));
  // The same for the prompt your own messages and your draft are refined
  // with, which is a separate list with its own blocks.
  const noTurnMine = () => !holdsTurn(blockList("userBlocks"));
  // Whether a prompt sends the instruction typed for one refine.
  const takesInstruction = (list: Block[]) =>
    list.some((b) => b.on && String(b.text || "").indexOf(INSTRUCTION_MACRO) >= 0);

  // The instruction typed for the next refine started by hand. Held while the
  // page is open and never saved, since it is for one refine.
  let instruction = "";
  // The request that carried it, so the box is emptied once that refine is
  // saved or waiting for a yes, and kept when it failed, to press again.
  let instructionAsk = "";
  // What goes with a refine asked for now, with its request noted.
  function instructionFor(requestId: string): string {
    const t = instruction.trim();
    instructionAsk = t ? requestId : "";
    return t;
  }

  // Whether the prompt has anywhere to put the worn phrases. A prompt saved
  // before that block existed does not carry it, so switching the setting on
  // would otherwise fill nothing and say nothing about why.
  const noWornBlock = () =>
    !blockList("blocks").some(
      (b) => b.on && String(b.text || "").indexOf("{{overused}}") >= 0,
    );
  // The same for what the checks found. Only the prompt for replies, since
  // the second model never reads your own messages.
  const noJevFoundBlock = () =>
    !blockList("blocks").some(
      (b) => b.on && String(b.text || "").indexOf("{{checks_found}}") >= 0,
    );
  // Whether a prompt this panel refines with has nowhere to ask for edits. A
  // prompt saved before Hand In Edits existed does not carry it, and the
  // model is then asked for the whole passage as before.
  const asksForEdits = (list: Block[]) =>
    list.some((b) => b.on && /\{\{\s*edits_format\s*\}\}/i.test(String(b.text || "")));
  const noEditsBlock = () =>
    (refinesReplies() && !asksForEdits(blockList("blocks"))) ||
    (cfg.refineSide !== "replies" && !asksForEdits(blockList("userBlocks").length ? blockList("userBlocks") : blockList("blocks")));

  // Which side of the chat this panel refines. Read at the moment it is needed,
  // so changing the setting changes every place at once.
  function refinesReplies(): boolean {
    return cfg.refineSide !== "mine";
  }
  function refinesMine(): boolean {
    return cfg.refineSide !== "replies";
  }

  function statusLine(): { text: string; tone: "off" | "idle" | "busy" } {
    if (!cfg.enabled) return { text: "Off", tone: "off" };
    if (busy) return { text: "Refining a reply", tone: "busy" };
    // Said before the rules, because on the home screen a missing rule is not
    // what is stopping anything.
    if (outsideAnyChat()) return { text: "No chat open", tone: "off" };
    if (chatIsOff(lastChatId)) return { text: "Off in this chat", tone: "off" };
    if (refinesReplies() ? noTurn() : noTurnMine()) return { text: "The prompt is missing {{message}}", tone: "off" };
    if (lastChatId == null) return { text: "Waiting for a chat", tone: "off" };
    if (cfg.refineOn && refinesReplies()) return { text: "On, refining every reply", tone: "idle" };
    return { text: "On, waiting for you to press Refine", tone: "idle" };
  }

  // Why the refine button cannot be pressed, or empty when it can. One answer
  // in one place, so the button, its tooltip and the line under it agree.
  //
  // `mine` is for one of your own messages, which is refined with the prompt
  // for your messages rather than the one for replies. `evenOff` gives the
  // reason that would hold the button up with the master switch on.
  function whyNot(mine = false, evenOff = false): string {
    if (!cfg.enabled && !evenOff) return "Auto Refine is switched off.";
    if (outsideAnyChat()) return "No chat is open. Open one and this comes back.";
    if (lastChatId == null) return "Waiting to be told which chat you are in.";
    if (chatIsOff(lastChatId)) return "Auto Refine is switched off in this chat.";
    if (mine && noTurnMine())
      return "No block in the prompt for your messages has {{message}} in it, so the model would never see your message. Add it under Prompt.";
    if (!mine && noTurn())
      return "No block in your prompt has {{message}} in it, so the model would never see the reply. Add it under Prompt.";
    return "";
  }

  // The draft is not a reply, and not everything that stops one stops the
  // other. Being switched off, here or everywhere, stops it, and so does a
  // prompt with nowhere to put the text. While the panel waits to be told which
  // chat you are in, it is grayed out with the rest, so every button above the
  // tabs is in the same state at once.
  function whyNotDraft(): string {
    if (!cfg.enabled) return "Auto Refine is switched off.";
    // The home screen has no input box to read, so the button had nothing to
    // act on and said nothing about why. The two beside it were already grayed
    // there and this one stayed lit, which read as the one that still worked.
    if (outsideAnyChat()) return "No chat is open, so there is no input box to read.";
    if (lastChatId == null) return "Waiting to be told which chat you are in.";
    if (lastChatId != null && chatIsOff(lastChatId))
      return "Auto Refine is switched off in this chat.";
    if (noTurnMine())
      return "No block in the prompt for your messages has {{message}} in it, so there is nothing to rewrite. Add it under Prompt.";
    return "";
  }

  // Browser-drawn controls are painted from the page's color scheme, and with
  // none set the browser assumes light, which is why a checkbox comes out as a
  // white block on a dark panel. Measured rather than assumed, so a light theme
  // still gets light controls.
  function setScheme(root: any) {
    if (root && root.isConnected === false) return;
    try {
      const back = backdropOf(root);
      root.style.colorScheme = relLuminance(back) > 0.5 ? "light" : "dark";
    } catch (_) {}
  }

  // Whether this is a cut or added word drawn in a color the reader picked.
  function pickedInk(n: any): boolean {
    const list = n && n.classList;
    if (!list) return false;
    const mine = (v: any) => /^#[0-9a-f]{6}$/i.test(String(v || ""));
    return (list.contains("arf-cut") && mine(cfg.cutColor)) || (list.contains("arf-add") && mine(cfg.addColor));
  }

  // On a phone, Lumiverse takes a closed drawer off the page, and the panel
  // can be drawn again there, such as when a reply is refined. A color read
  // off the page is empty, so a pass there would take every repair off, the
  // edges on buttons with them, and they would stay off until the next
  // redraw. The pass waits instead. The observer sees the part come back,
  // before that frame is painted, and the pass runs then.
  function owedInk(root: HTMLElement) {
    inkOwed.add(root);
    try {
      if (!inkEye) inkEye = new ResizeObserver(() => payInk());
      inkEye.observe(root);
    } catch (_) {}
  }
  function payInk() {
    for (const root of Array.from(inkOwed)) {
      if (!root.isConnected) continue;
      inkOwed.delete(root);
      try {
        if (inkEye) inkEye.unobserve(root);
      } catch (_) {}
      clearInk(root);
      setScheme(root);
      sweepReadable(root);
    }
  }
  disposers.push(() => {
    if (inkEye) inkEye.disconnect();
    inkEye = null;
    inkOwed.clear();
  });

  // Walk the panel and repair only what genuinely fails. Elements with no text
  // yet are included: a status line waiting for something to say has already
  // been given its color, and it will not change when the text arrives.
  function sweepReadable(root: any) {
    if (root && root.isConnected === false) {
      owedInk(root);
      return;
    }
    // Document order, so a parent is measured before its children and the
    // cache is warm by the time they ask.
    backdropSeen = new Map();
    try {
      const nodes: any[] = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
      for (const n of nodes) {
        // A color the reader picked for cut or added words is shown as they
        // picked it, even where it is hard to read. Only the theme's own
        // color is repaired.
        if (pickedInk(n)) continue;
        const tag = String(n.tagName || "").toLowerCase();
        const isControl = tag === "button" || tag === "input" || tag === "select" || tag === "textarea";
        const hasText = !isControl && n.firstChild && n.firstChild.nodeType === 3;
        const painted = n.getAttribute && n.getAttribute("data-arf-painted") != null;
        if (!isControl && !hasText && !painted) continue;
        const cs = getComputedStyle(n);
        const fg = parseColor(cs.color);
        if (!fg) continue;
        // From the element itself, not its parent. A filled button's label sits
        // on the button's own color, and measuring it against the card behind
        // instead is how white-on-lavender passed a contrast check and went out
        // as an unreadable button.
        const back = backdropOf(n, cs);
        const shown = blendColor(fg, back);
        // What this line has to reach depends on how big it is drawn, so it is
        // read off the line rather than being one number for the whole panel.
        const want = floorFor(cs);
        if (contrastRatio(shown, back) < want) {
          // Prose keeps as much of its own color as it can: the panel says
          // things at three volumes on purpose, and repainting a quiet aside to
          // full white would put it level with the heading above it.
          //
          // A control has no such hierarchy to keep. A button label is one
          // thing at one volume, so the smallest step that scrapes the floor is
          // the wrong answer there: on a theme with a light accent it left
          // "Refine the latest reply" as mid-gray on lavender, which reads as
          // half-erased rather than as readable. Controls get the most readable
          // ink there is.
          const ink = isControl ? betterInk(back, want) : betterInk(back, want, fg);
          n.style.color = ink.color;
          // Marked so the next repaint re-measures it. Without the mark an
          // element the sweep already fixed reads as healthy the second time
          // round, since what it is measuring is the repair. The two kinds of
          // repair are marked apart because they mean different things: ink
          // means a theme made its own text unreadable, edge means a fill sits
          // close to the surface behind it, which the stock theme does on
          // purpose.
          try {
            n.setAttribute("data-arf-painted", "ink");
          } catch (_) {}
        }
        // A filled button whose fill is close to the surface behind it reads as
        // plain text, however legible the label is. It gets an edge instead of
        // having its label repainted, which would fix the wrong half.
        if (tag === "button") {
          const fill = surfaceOf(n, cs);
          const behind = backdropOf((n.parentElement || root).parentElement || root);
          if (fill && fill.a > 0.05) {
            const solid = blendColor(fill, behind);
            if (contrastRatio(solid, behind) < FILL_FLOOR) {
              n.style.borderColor = "var(--lumiverse-border-hover,rgba(147,112,219,.25))";
              try {
                if (n.getAttribute("data-arf-painted") == null)
                  n.setAttribute("data-arf-painted", "edge");
              } catch (_) {}
            }
          }
        }
      }
    } catch (_) {}
    backdropSeen = null;
  }

  // The sweep writes onto the elements themselves, and what it writes is only
  // right for the theme it measured. A theme swapped underneath the panel, dark
  // to light or back, leaves all of it behind: text repainted white to survive a
  // dark card, still white once that card is white. Measured on the stock light
  // theme after a switch, the worst line on the panel came out at 1.06 against
  // its background, which is invisible.
  //
  // So the repairs are taken off and the panel measured again. Taking them off
  // first is the whole point: leaving them on means the second measurement reads
  // the first one's answer and finds nothing wrong.
  function clearInk(root: any) {
    // Taken off only where the pass can put them back. Off the page it waits.
    if (root && root.isConnected === false) return;
    try {
      const marked = root.querySelectorAll("[data-arf-painted]");
      for (let i = 0; i < marked.length; i++) {
        const n: any = marked[i];
        n.style.color = "";
        n.style.borderColor = "";
        n.removeAttribute("data-arf-painted");
      }
      if (root.getAttribute && root.getAttribute("data-arf-painted") != null) {
        root.style.color = "";
        root.style.borderColor = "";
        root.removeAttribute("data-arf-painted");
      }
    } catch (_) {}
  }

  // Whether the strip is being held at the top. At rest it sits one card gap
  // below the search box. Held, the search box has scrolled away above it and
  // the gap is larger.
  //
  // The shadow goes on once the search box has scrolled away and the strip is
  // held, and not before. Where the browser can tell on its own that the strip
  // is held, the stylesheet does this in the same frame as the scroll, and
  // this is the fallback.
  function markStuck() {
    try {
      const root = tab && (tab.root as HTMLElement);
      const stick = root && (root.querySelector("[data-arf-stick]") as HTMLElement | null);
      // A strip that is not drawn, while another drawer tab is open, measures
      // as nothing at the top of nothing. It is marked once it is shown again.
      if (!root || !stick || !stick.isConnected || !stick.offsetHeight) return;
      const top = stick.getBoundingClientRect().top;
      const above = stick.previousElementSibling as HTMLElement | null;
      const gap = parseFloat(getComputedStyle(root).rowGap) || 0;
      const held = !!above && top - above.getBoundingClientRect().bottom > gap + 1;
      stick.classList.toggle("arf-stuck", held);
    } catch (_) {}
  }
  let stuckSoon = 0;
  // Scroll does not bubble, so it is caught on the way down, from whichever
  // box the host scrolls the drawer with. One check per frame at most.
  const onAnyScroll = () => {
    if (stuckSoon) return;
    stuckSoon = requestAnimationFrame(() => {
      stuckSoon = 0;
      markStuck();
    });
  };
  try {
    document.addEventListener("scroll", onAnyScroll, true);
    disposers.push(() => {
      document.removeEventListener("scroll", onAnyScroll, true);
      if (stuckSoon) cancelAnimationFrame(stuckSoon);
    });
  } catch (_) {}
  // Scrolling is not the only way the strip comes to be held at the top.
  // Coming back from another drawer tab puts the scroll back with no scroll
  // event, and a repaint while the tab was hidden measured nothing. Watching
  // the strip and the box above it come into and out of view covers both.
  let stuckEye: IntersectionObserver | null = null;
  function watchStuck(stick: HTMLElement) {
    try {
      if (typeof IntersectionObserver !== "function") return;
      if (!stuckEye) {
        stuckEye = new IntersectionObserver(() => onAnyScroll(), { threshold: [0, 1] });
        disposers.push(() => {
          if (stuckEye) stuckEye.disconnect();
          stuckEye = null;
        });
      }
      stuckEye.disconnect();
      stuckEye.observe(stick);
      const above = stick.previousElementSibling;
      if (above) stuckEye.observe(above);
    } catch (_) {}
  }

  // Cut and added words take their color from the page, so a new color
  // reaches every one of them at once. A word the readability pass repainted
  // from the theme's color still holds that repair, so those are measured
  // again: a color picked now is shown as it is, and the theme's color put
  // back is repaired afresh. Once a frame at most, since a slider sends many
  // changes.
  let wordsSoon = 0;
  function reInkWords() {
    if (wordsSoon) return;
    const run = () => {
      wordsSoon = 0;
      try {
        const words = document.querySelectorAll(".arf-cut,.arf-add");
        for (let i = 0; i < words.length; i++) {
          clearInk(words[i]);
          sweepReadable(words[i]);
        }
      } catch (_) {}
    };
    try {
      wordsSoon = requestAnimationFrame(run);
    } catch (_) {
      run();
    }
  }
  disposers.push(() => {
    if (wordsSoon) cancelAnimationFrame(wordsSoon);
    wordsSoon = 0;
  });

  function reInk() {
    if (tab && tab.root) {
      const root = tab.root as HTMLElement;
      clearInk(root);
      setScheme(root);
      sweepReadable(root);
    }
    // A description open at the moment the theme changes. It hangs off the page
    // rather than off the panel, so the walk above never reaches it, and it
    // would sit there in the colors of the theme that has just gone.
    if (hintPop) {
      clearInk(hintPop);
      setScheme(hintPop);
      sweepReadable(hintPop);
    }
    // The floating button is drawn against the page rather than the panel, and
    // it is repaired the same way, so it moves with the theme too.
    paintFloat();
  }

  // What the theme resolves to, as a string to compare against the last one.
  // The variables the panel is drawn from, plus the two surfaces behind it: a
  // theme that swaps only the page color and leaves the variables alone still
  // changes every answer the sweep gives.
  const THEME_VARS = [
    "--lumiverse-bg",
    "--lumiverse-bg-elevated",
    "--lumiverse-text",
    "--lumiverse-text-muted",
    "--lumiverse-primary",
    "--lumiverse-secondary",
    "--lumiverse-border",
    // The default colors of cut and added words.
    "--lumiverse-danger",
    "--lumiverse-success",
  ];
  function themeMark(): string {
    try {
      const cs = getComputedStyle(document.documentElement);
      let out = "";
      for (const v of THEME_VARS) out += cs.getPropertyValue(v).trim() + "|";
      out += cs.backgroundColor + "|";
      if (document.body) out += getComputedStyle(document.body).backgroundColor;
      return out;
    } catch (_) {
      return "";
    }
  }

  let themeWas = "";
  function themeMoved() {
    const now = themeMark();
    if (now === themeWas) return;
    themeWas = now;
    reInk();
    // A color row on the theme's color shows that color in its swatch, code,
    // sliders and preview, and those were set when it was drawn.
    for (const one of Array.from(colorPainters)) {
      if (!one.row.isConnected) colorPainters.delete(one);
      else
        try {
          one.paint();
        } catch (_) {}
    }
  }
  // The color rows on the page, each with the function that shows its color.
  const colorPainters = new Set<{ row: HTMLElement; paint: () => void }>();
  // The color editors that are open, by setting. The panel is drawn again
  // after many changes, and an editor that was open is drawn open again, so a
  // change somewhere else does not shut it.
  const openColorEditors = new Set<string>();

  // Three ways a theme changes and none of them covers the others. The reader
  // switching their system between light and dark fires the media query and
  // touches nothing in the page. Lumiverse's own switch writes a class or an
  // attribute on the page, which the observer catches. A theme that rewrites the
  // contents of a stylesheet does neither, so the mark is also read on a slow
  // timer, which costs one computed style a second and is the only thing that
  // catches that case at all.
  function watchTheme() {
    themeWas = themeMark();
    try {
      const q = matchMedia("(prefers-color-scheme: dark)");
      const said = () => themeSoon();
      if (typeof q.addEventListener === "function") {
        q.addEventListener("change", said);
        disposers.push(() => {
          try {
            q.removeEventListener("change", said);
          } catch (_) {}
        });
      }
    } catch (_) {}
    try {
      const eye = new MutationObserver(() => themeSoon());
      eye.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
      if (document.body)
        eye.observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
      if (document.head) eye.observe(document.head, { childList: true });
      disposers.push(() => {
        try {
          eye.disconnect();
        } catch (_) {}
      });
    } catch (_) {}
    const themeTick = setInterval(themeMoved, THEME_TICK_MS);
    disposers.push(() => clearInterval(themeTick));
  }

  // A theme switch is several attribute writes in a row, and re-measuring the
  // panel on each one is the same work three times over. Held until they stop,
  // and the styles have to have resolved anyway before there is anything new to
  // measure.
  let themeTimer: any = null;
  function themeSoon() {
    if (themeTimer) clearTimeout(themeTimer);
    themeTimer = setTimeout(() => {
      themeTimer = null;
      themeMoved();
    }, SETTLE_MS);
  }
  disposers.push(() => {
    if (themeTimer) clearTimeout(themeTimer);
    themeTimer = null;
  });

  // ---- a setting's description, behind a "?" ----
  // Forty-eight settings each carrying a line of explanation under it made the
  // panel a wall: every row was two rows tall whether or not you needed the
  // second one, and scrolling past the ones you already know is the whole cost
  // of finding the one you do not. The explanation moves behind a "?" beside the
  // label, which is where Auto Retry keeps its own.
  //
  // Fixed position, parented to the page rather than to the row. The panel is a
  // scroll box, and anything inside it would be clipped at the edge. Only ever
  // one open, since there is only ever one of these.
  let hintPop: HTMLElement | null = null;
  let hintAnchor: any = null;

  // Read a field at a time rather than trusting the shape. This is a store a
  // person can edit by hand, and half of it becoming NaN would put the button
  // somewhere with no way back to it.
  const layout: { float?: { x: number; y: number } } = {};
  try {
    if (typeof localStorage !== "undefined") {
      const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}");
      const f = raw && typeof raw === "object" ? raw.float : null;
      const fx = Number(f && f.x);
      const fy = Number(f && f.y);
      if (Number.isFinite(fx) && Number.isFinite(fy)) layout.float = { x: fx, y: fy };
    }
  } catch (_) {
    /* no storage, or nonsense in it: the default corner is fine */
  }
  function saveLayout() {
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch (_) {
      /* storage full or blocked: a position is not worth an error */
    }
  }

  const vpW = (): number => (typeof window !== "undefined" && window.innerWidth) || 360;
  const vpH = (): number => (typeof window !== "undefined" && window.innerHeight) || 640;

  // Put a fixed element at a viewport position and check it got there. Where it
  // is told to go is not always where it lands: Lumiverse's UI Scale is applied
  // as a zoom, and anything parented to the page is zoomed with it, so at 0.9 an
  // element set to 800 arrives at 720. Rather than guess at how a host applies
  // its scale, put it somewhere, ask the browser where it went, and correct by
  // the difference. That holds for zooms, transforms, or anything else that
  // moves it, because it is measured rather than assumed.
  function placeFixed(el2: any, left: number, top: number) {
    el2.style.left = Math.round(left) + "px";
    el2.style.top = Math.round(top) + "px";
    const got = el2.getBoundingClientRect();
    const scale = zoomOf(el2, got);
    const dx = left - got.left;
    const dy = top - got.top;
    if (scale > 0.01 && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
      el2.style.left = Math.round(left + dx / scale) + "px";
      el2.style.top = Math.round(top + dy / scale) + "px";
    }
  }

  // How long the description takes to arrive and to leave.
  const HINT_FADE = 140;
  // The ones still fading out. Cleared in the same disposer that closes the open
  // one, straight after it, since teardown runs these in the order they were
  // added: emptying this first and closing after would put a box back in and
  // leave it there on a timer nothing is left to run.
  const hintGoing = new Set<any>();

  function hideHint() {
    const going: any = hintPop;
    const was: any = hintAnchor;
    // Cleared first. What is on its way out is no longer the open description:
    // a second press must open a new one rather than find this still standing
    // and decide it is already open.
    hintPop = null;
    hintAnchor = null;
    if (was && was.setAttribute) {
      try {
        was.setAttribute("aria-expanded", "false");
      } catch (_) {}
    }
    if (!going) return;
    // And it stops being a tooltip to anything reading the page: a closed box
    // waiting to be taken out is not something to announce.
    try {
      going.removeAttribute("role");
      going.removeAttribute("data-arf-open");
    } catch (_) {}
    const one: any = { box: going, timer: null };
    one.timer = setTimeout(() => {
      hintGoing.delete(one);
      try {
        going.remove();
      } catch (_) {}
    }, HINT_FADE + 40);
    hintGoing.add(one);
  }

  function showHint(anchor: any, text: string) {
    hideHint();
    if (typeof document === "undefined" || !anchor || !anchor.getBoundingClientRect) return;
    const box = el("div", "arf-hint", text);
    box.setAttribute("role", "tooltip");
    // Off screen until it has been measured, so it is never seen in the wrong
    // place for a frame.
    box.style.left = "0";
    box.style.top = "-9999px";
    (document.body || document.documentElement).appendChild(box);

    const vw = vpW();
    const vh = vpH();
    // Measured from the whole row, not from the "?" inside it. The button is
    // 18px tall and sits partway down a row that can be two lines high, so
    // hanging the description off the button would cover the setting it is
    // describing. The row's own rendered box also has any scaling the host
    // applies already in it, since it is what was painted rather than a size
    // assumed in advance.
    const row = (anchor.closest && anchor.closest("[data-arf-row]")) || anchor;
    const r = row.getBoundingClientRect();
    // No wider than the setting it belongs to.
    //
    // Capped by the row, not the screen. The panel is narrower than the screen,
    // so a cap based on the screen can come out wider than the panel. Sized to
    // the row, it lines up with the setting it belongs to.
    //
    // The row is the whole width of the panel, so on a wide screen this is the
    // 300 cap as before and nothing changes there.
    //
    // Falling back to the screen where no row was found, since without one the
    // anchor is the "?" itself and a description eighteen pixels wide is not a
    // description.
    const WIDEST = 300;
    const roomW = row !== anchor && r.width > 180 ? Math.min(r.width, vw - 24) : vw - 24;
    // Width is written in the element's own units, and under a host applying
    // its UI Scale as a zoom those are not the screen units the row was
    // measured in. At 1.5 a cap of 300 renders as 450, which runs off the side
    // of a phone. So it is set once, measured, and set again against however
    // much the host is scaling. Without a zoom the second pass divides by one
    // and changes nothing.
    const want = Math.min(WIDEST, roomW);
    box.style.width = want + "px";
    const first = box.getBoundingClientRect();
    const zoom = zoomOf(box, first);
    if (zoom > 0.01 && Math.abs(zoom - 1) > 0.01)
      box.style.width = Math.floor(want / zoom) + "px";
    // Measured as it lands on screen, in the same units as the row's rect.
    const got = box.getBoundingClientRect();
    const h = got.height || box.offsetHeight || 0;
    const w = got.width || box.offsetWidth || 0;
    const GAP = 6;
    const EDGE = 12;
    // Lined up with the row's left edge rather than centered on the "?", which
    // reads as belonging to the row, and nudged back inside a narrow screen.
    const left = Math.max(EDGE, Math.min(r.left, vw - w - EDGE));
    // Above the row, the same as Auto Retry's. Below only when it does not fit
    // above and there is more room below, which is a row near the top of the
    // screen. Whichever side it lands on, a description too tall for the room
    // there is capped and scrolls rather than moving over the row: covering
    // the setting is the one thing this exists not to do.
    const under = Math.max(0, vh - EDGE - (r.bottom + GAP));
    const over = Math.max(0, r.top - GAP - EDGE);
    const above = over >= Math.min(h, under);
    const room = above ? over : under;
    const top = above ? Math.max(EDGE, r.top - GAP - Math.min(h, room)) : r.bottom + GAP;
    if (h > room) {
      // The same correction as the width above, for the same reason.
      const tall = box.offsetHeight > 0 ? h / box.offsetHeight : zoom;
      box.style.maxHeight = Math.floor(room / (tall > 0.01 ? tall : 1)) + "px";
      box.style.overflowY = "auto";
      // Reaching the end of the description must not start scrolling the panel
      // behind it, because a scroll out there is what closes it.
      box.style.overscrollBehavior = "contain";
    }
    // With no room at all a capped description is a box of padding sitting over
    // the row. Nothing is a better answer than an empty frame, and this only
    // happens when the host has pushed the row off the top of the screen, where
    // the "?" is half gone too.
    if (room <= 0) box.style.display = "none";

    placeFixed(box, left, top);
    try {
      // Where the slide starts is read before the transition is turned on,
      // and the transition is read before the box opens, so the browser moves
      // it from the start to its place rather than from where it was placed.
      if (!noMotion()) {
        box.setAttribute("data-arf-from", above ? "over" : "under");
        void box.offsetWidth;
        box.setAttribute("data-arf-moving", "1");
      }
      void box.offsetWidth;
      box.setAttribute("data-arf-open", "1");
    } catch (_) {}

    // Tapping the description closes it. On a phone that is the easiest place
    // to tap.
    box.addEventListener("click", () => hideHint());
    hintPop = box;
    hintAnchor = anchor;
    try {
      anchor.setAttribute("aria-expanded", "true");
    } catch (_) {}
    setScheme(box);
    sweepReadable(box);
  }

  // What last touched the page. Pointer events carry pointerType, which says
  // "touch" for a finger whatever the screen claims about hovering, so this is
  // the answer rather than the media query. Kept because mouseenter and click
  // carry no pointerType of their own; each follows a pointer event from the
  // same gesture, so the kind is already written down by the time one arrives.
  let lastPointer = "";
  const canHover = (): boolean => {
    try {
      return (
        typeof window !== "undefined" &&
        !!window.matchMedia &&
        window.matchMedia("(hover: hover)").matches
      );
    } catch (_) {
      return false;
    }
  };
  const fromMouse = (e?: any): boolean => {
    const t = e && e.pointerType;
    if (t) return t === "mouse";
    if (lastPointer) return lastPointer === "mouse";
    // Nothing has touched the page yet, so the screen is all there is to go on.
    // One touch corrects it for good.
    return canHover();
  };

  // A setting's "?", or nothing when the setting has no description. The button
  // carries the text itself rather than looking it up, so a row cannot be built
  // with a description that belongs to another one.
  function hintButton(text: string | undefined, label: string): HTMLElement | null {
    const say = String(text || "").trim();
    if (!say) return null;
    const q = document.createElement("button");
    q.type = "button";
    q.className = "arf-q";
    q.textContent = "?";
    q.setAttribute("aria-label", "What " + label + " does");
    q.setAttribute("aria-expanded", "false");
    q.setAttribute("data-arf-hint", "1");
    const mine = () => hintAnchor === q;
    const open = () => showHint(q, say);
    const shut = () => {
      if (mine()) hideHint();
    };
    // Mice reveal on hover, keyboards on focus and fingers on tap. Which one
    // is happening is read off each event rather than decided once from the
    // screen: a phone showing the desktop site says it can hover, and taking
    // that answer wires up the hover pair and switches the tap off, leaving a
    // description that opens on a tap with nothing able to close it.
    q.addEventListener("mouseenter", (e: any) => {
      if (fromMouse(e)) open();
    });
    q.addEventListener("mouseleave", (e: any) => {
      if (fromMouse(e)) shut();
    });
    // Focus opens it only when a key put you there. A tap focuses the button
    // too, so opening from focus as well would open it twice. Blur closes
    // only what focus opened: a finger reading a long description touches the
    // popover, which takes focus off the button, and closing on that would shut
    // the thing being read.
    let byFocus = false;
    q.addEventListener("focus", () => {
      let byKey = true;
      try {
        byKey = q.matches(":focus-visible");
      } catch (_) {}
      if (!byKey) return;
      byFocus = true;
      open();
    });
    q.addEventListener("blur", () => {
      if (!byFocus) return;
      byFocus = false;
      shut();
    });
    q.addEventListener("click", (e: any) => {
      // A tick's label wraps its box, so a press on the "?" inside one would
      // otherwise flip the setting it is describing.
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      // On touch the press toggles. On a mouse, hover has it already.
      if (fromMouse(e)) return;
      if (mine()) hideHint();
      else open();
    });
    return q;
  }

  // A name for one control on the panel, so the words beside it can say which
  // one they belong to. Only ever has to be unique among what is on screen, and
  // a repaint throws away everything that came before.
  let idAt = 0;
  const nextId = () => "arf-i" + ++idAt;

  // A label with its "?" beside it, which is every row that has a description.
  // A setting's name with its "?" beside it. Takes only what it draws, so a
  // row that is not a stored setting does not have to invent a key to get one.
  function labelRow(f: { label: string; hint?: string }): HTMLElement {
    const row = el("div", "arf-labrow");
    row.appendChild(el("span", "arf-lab arf-grow", f.label));
    const q = hintButton(f.hint, f.label);
    if (q) row.appendChild(q);
    return row;
  }

  // Anything meaning the row has moved, or attention has gone elsewhere, closes
  // the description. Scroll is captured, since it is the panel that scrolls
  // rather than the page.
  if (typeof document !== "undefined") {
    const noteKind = (e: any) => {
      if (e && e.pointerType) lastPointer = String(e.pointerType);
    };
    // The press that closes a description does only that.
    //
    // Closing happens on the way down, and the click that follows lands on
    // whatever was under the finger, so dismissing a description by tapping the
    // page also flipped whichever tick or button it happened to land on. The
    // next click is blocked, once, and only when a description was open to close.
    // A gesture that never produces one, a drag or a scroll, drops the guard on
    // its own rather than leaving it armed for the next real press.
    let eatClick: (() => void) | null = null;
    function blockNextClick() {
      const eat = (e: any) => {
        drop();
        if (!e) return;
        e.preventDefault();
        e.stopPropagation();
      };
      let timer: any = null;
      const drop = () => {
        eatClick = null;
        try {
          clearTimeout(timer);
        } catch (_) {}
        try {
          document.removeEventListener("click", eat, true);
        } catch (_) {}
      };
      eatClick = drop;
      document.addEventListener("click", eat, true);
      timer = setTimeout(drop, 700);
    }
    const onDown = (e: any) => {
      noteKind(e);
      // A guard left over from a gesture that never produced a click, drag or
      // scroll, goes now. Its click is not coming, and a press is the proof:
      // the click for the gesture before this one would already have arrived.
      // Left armed it would eat the next real press instead of the one it was
      // put there for.
      if (eatClick) eatClick();
      if (!hintPop) return;
      const t = e && e.target;
      try {
        // The "?" itself is left alone so its own handler can close it, rather
        // than this closing it and the press reopening it.
        if (t && t.closest && (t === hintAnchor || t.closest("[data-arf-hint]"))) return;
        if (t && hintPop.contains && hintPop.contains(t)) return;
      } catch (_) {}
      hideHint();
      blockNextClick();
    };
    // A long description scrolls inside itself. That scroll is somebody reading
    // it, not the row moving, so it is the one scroll that leaves it open.
    const onScroll = (e: any) => {
      if (!hintPop) return;
      try {
        const t = e && e.target;
        if (t && hintPop.contains && hintPop.contains(t)) return;
      } catch (_) {}
      hideHint();
    };
    const onResize = () => hideHint();
    const onKey = (e: any) => {
      if (e && e.key === "Escape") hideHint();
    };
    document.addEventListener("pointermove", noteKind, true);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey, true);
    if (typeof window !== "undefined") window.addEventListener("resize", onResize);
    disposers.push(() => {
      try {
        document.removeEventListener("pointermove", noteKind, true);
      } catch (_) {}
      try {
        document.removeEventListener("pointerdown", onDown, true);
      } catch (_) {}
      try {
        document.removeEventListener("scroll", onScroll, true);
      } catch (_) {}
      try {
        document.removeEventListener("keydown", onKey, true);
      } catch (_) {}
      try {
        if (typeof window !== "undefined") window.removeEventListener("resize", onResize);
      } catch (_) {}
      if (eatClick) eatClick();
      hideHint();
      // Whatever is fading goes now rather than on its own timer, which teardown
      // would never let run.
      hintGoing.forEach((one: any) => {
        try {
          clearTimeout(one.timer);
        } catch (_) {}
        try {
          one.box.remove();
        } catch (_) {}
      });
      hintGoing.clear();
    });
  }

  // ---- the tabs ----
  // Six tabs, and every setting belongs in exactly one of them, so each tab
  // shows where one subject ends and the next begins.
  const TABS: Array<{ id: string; label: string }> = [
    { id: "prompt", label: "Prompt" },
    { id: "context", label: "Context" },
    { id: "model", label: "Model" },
    { id: "limits", label: "Guardrails" },
    { id: "log", label: "Log" },
    { id: "setup", label: "Setup" },
  ];
  const tabNow = () => (TABS.some((t) => t.id === cfg.tab) ? String(cfg.tab) : "prompt");

  // A box with a title. Everything on a tab goes in one of these, so a group of
  // settings has an edge around it rather than being told apart by spacing.
  function card(title?: string, hint?: string, pill?: string): HTMLElement {
    const c = el("div", "arf-card");
    if (title) c.setAttribute("data-arf-card", title);
    if (title) {
      const h = el("div", "arf-cardh");
      h.appendChild(el("span", "arf-grow", title));
      if (pill) h.appendChild(el("span", "arf-pill", pill));
      c.appendChild(h);
    }
    if (hint) c.appendChild(note(hint));
    return c;
  }

  // Which folds are open, by title, remembered while the page is open.
  const openFolds = new Set<string>();
  function fold(title: string, fill: (body: HTMLElement) => void): HTMLElement {
    const wrap = el("div", "arf-col");
    // Everything is open while a search is running. A setting folded away is
    // still a setting somebody is looking for, and a search that cannot see
    // into a fold answers "no" for half the panel.
    const open = openFolds.has(title) || !!hunt.trim();
    // A real button, so the keyboard and a screen reader get it for free rather
    // than from a role attribute and a keydown handler that has to remember
    // Space as well as Enter.
    const head = document.createElement("button");
    head.type = "button";
    head.className = "arf-fold";
    head.setAttribute("aria-expanded", open ? "true" : "false");
    const caret = el("span", "arf-caret", open ? CARET_OPEN : CARET_SHUT);
    head.appendChild(caret);
    head.appendChild(el("span", "arf-grow", title));
    wrap.appendChild(head);
    // Built either way and hidden while it is shut, so opening one is the body
    // it already has being shown. Repainting the drawer for it would be a
    // teardown and a rebuild to show rows that are already worked out, which
    // is a flash on screen for nothing.
    const body = el("div", "arf-foldbody");
    fill(body);
    body.hidden = !open;
    wrap.appendChild(body);
    head.addEventListener("click", () => {
      const now = !openFolds.has(title);
      if (now) openFolds.add(title);
      else openFolds.delete(title);
      // A search holds every fold open, so a click during one records what you
      // wanted without closing anything in front of you.
      const want = now || !!hunt.trim();
      // Its height as well as its opacity, both ways. A fold's body is most of
      // a screen on the longer cards, and appearing or going at full height
      // moved everything under it that far in one frame. A press while it is
      // still moving turns it round from where it is.
      if (want) {
        const wasHidden = body.hidden;
        body.hidden = false;
        unfold(body, wasHidden);
      } else if (!body.hidden) {
        foldAway(body, () => {
          if (!(openFolds.has(title) || !!hunt.trim())) body.hidden = true;
        });
      }
      caret.textContent = now ? CARET_OPEN : CARET_SHUT;
      head.setAttribute("aria-expanded", now ? "true" : "false");
    });
    return wrap;
  }

  let hunt = "";
  // Held out here rather than inside the search box, which is rebuilt on every
  // repaint: a timer owned by a discarded box still fires, and a repaint after
  // teardown is an error nobody can see the cause of.
  let huntTimer: any = null;

  function buildSearch(): HTMLElement {
    const wrap = el("div", "arf-col");
    const row = el("div", "arf-row");
    const box = document.createElement("input");
    box.type = "search";
    box.className = "arf-field arf-grow";
    box.placeholder = "Search settings";
    box.value = hunt;
    box.setAttribute("aria-label", "Search settings");
    box.setAttribute("data-arf-field", "hunt");
    // Filters as you type. Held out of cfg because a search is about the next
    // ten seconds, not a setting to carry between sessions.
    // Waits for a gap in the typing rather than repainting per character.
    //
    // A repaint rebuilds the tab and then re-measures every line on it against
    // the theme, which on the Prompt tab is about forty milliseconds. Per
    // keystroke that is the whole word spent blocking the main thread, and it
    // is felt as the field itself being slow to take letters. One repaint after
    // the typing stops costs the same forty milliseconds once.
    //
    // Short enough that a reader who types a word and looks up sees the list
    // already filtered, long enough to cover a normal typing rate.
    box.addEventListener("input", () => {
      hunt = box.value;
      if (huntTimer) clearTimeout(huntTimer);
      huntTimer = setTimeout(() => {
        huntTimer = null;
        paint();
      }, 120);
    });
    // No Clear button beside it. A search field already carries one, drawn by
    // the browser, and the rule above gives it a color that follows the theme
    // instead of the white cross it came with. A second one is a button that
    // appears and disappears next to a control that never moved.
    row.appendChild(box);
    wrap.appendChild(row);
    const hits = el("div", "arf-note", searchSays());
    hits.setAttribute("data-arf-hits", "1");
    wrap.appendChild(hits);
    return wrap;
  }

  let lastHits = 0;
  function searchSays(): string {
    if (!hunt.trim()) return "";
    return lastHits
      ? lastHits + (lastHits === 1 ? " card" : " cards") + " across every tab, grouped by where they live."
      : "";
  }

  // Whether a built card answers what was typed. Read off the card itself, so
  // labels, hints and the text of blocks are all searchable without a second
  // list of keywords to keep in step with the panel.
  // What a card actually says. Rows that hang off a switch are built whether or
  // not their switch is on, so textContent would let the search find a setting
  // that is not on the card to be found, and hand back a card that looks like
  // it does not hold what was searched for.
  function shownText(node: any): string {
    if (!node) return "";
    if (node.nodeType === 3) return String(node.nodeValue || "");
    if (node.nodeType !== 1 || node.hidden) return "";
    // A row's description is behind its "?" rather than under it, so it is not
    // among the children to walk. Read off the row, which is where fieldRow
    // leaves it.
    let out = String(node._arfHint || "") + " ";
    const kids = node.childNodes || [];
    for (let i = 0; i < kids.length; i++) out += shownText(kids[i]) + " ";
    return out;
  }

  function matches(c: HTMLElement): boolean {
    const want = hunt.trim().toLowerCase();
    if (!want) return true;
    try {
      return shownText(c).toLowerCase().indexOf(want) >= 0;
    } catch (_) {
      return false;
    }
  }

  // Every card on one tab. One list, used by the tab itself and by the search,
  // so the two cannot end up showing different things.
  function tabCards(id: string): HTMLElement[] {
    if (id === "prompt") return [buildBlocksCard(), buildMacroCard(), buildPresetCard()];
    if (id === "context") return [buildContextCard(), buildPreviewCard()];
    if (id === "model") return [buildConnectionCard(), buildSamplerCard(), buildSetupCard(), buildJudgeCard()];
    if (id === "limits")
      return [buildProtectCard(), buildReadCard(), buildGuardCard(), buildSafetyCard(), buildSwapCard(), buildFillerCard(), buildNamesCard()];
    if (id === "log") {
      const jev = cfg.judgeMode === "two" ? [buildJevCard()] : [];
      return [buildLiveCard(), buildNotesCard(), ...jev, buildActivityCard(), buildDebugCard()];
    }
    return [
      buildPermsCard(),
      buildSideCard(),
      buildChatCard(),
      buildAlertCard(),
      buildReachCard(),
      buildTransferCard(),
    ];
  }

  function buildTabs(): HTMLElement {
    const strip = el("div", "arf-tabs");
    strip.setAttribute("role", "tablist");
    const here = tabNow();
    for (const t of TABS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "arf-tab";
      b.textContent = t.label;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", t.id === here ? "true" : "false");
      b.addEventListener("click", () => {
        cfg.tab = t.id;
        persist(true);
        // A tab pressed is shown at once, whatever is leaving.
        paintNow();
      });
      strip.appendChild(b);
    }
    return strip;
  }

  // Whatever is actually doing the scrolling. The drawer gives the tab a root
  // to fill, and depending on the build the scrollbar is on that root, on
  // something above it, or on the page.
  // Every ancestor that can scroll, plus the window. One was not enough: the
  // drawer nests, and which of the boxes actually holds the scrollbar depends
  // on the build and on how tall the panel happens to be. Reading them all and
  // putting them all back costs nothing and cannot pick the wrong one.
  function scrollers(root: any): Array<{ node: any; at: number }> {
    const out: Array<{ node: any; at: number }> = [];
    try {
      let node = root;
      let hops = 0;
      while (node && hops < 12) {
        hops++;
        if (node.scrollTop > 0) out.push({ node: node, at: node.scrollTop });
        node = node.parentElement;
      }
      const w: any = globalThis as any;
      const page = document.scrollingElement || document.documentElement;
      if (page && page.scrollTop > 0) out.push({ node: page, at: page.scrollTop });
      if (w && w.scrollY > 0) out.push({ node: w, at: w.scrollY });
    } catch (_) {}
    return out;
  }

  // Where you were reading, said as a thing rather than as a number. Putting a
  // pixel count back only works while the panel is the same height it was, and
  // the repaints that move you are exactly the ones that change it: a preset
  // loaded over your prompt, the default put back, a block deleted. The pixel
  // count is still put back first, because it is right most of the time and
  // costs nothing; this then corrects it by however far the thing you were
  // looking at actually moved.
  // back is what to fall back to when the thing being held is the thing about to
  // go. Pressing Delete on a block holds that block, which the rebuild has no
  // copy of, so the correction found nothing to measure and did not run at all:
  // the panel was left wherever the plain scroll number happened to land. The
  // nearest marked thing above survives the delete, and it is also what the
  // reader is looking at, since what they pressed is on its way out.
  type Anchor = { sel: string; nth: number; at: number; back?: Anchor };

  // In the order they are worth holding on to. What you touched comes before
  // what happens to be on screen, and a named card outlives the blocks inside it.
  const ANCHOR_MARKS = ["data-arf-field", "data-arf-btn", "data-arf-block", "data-arf-row", "data-arf-card"];

  function anchorSel(n: any): string | null {
    for (const name of ANCHOR_MARKS) {
      const v = n && n.getAttribute && n.getAttribute(name);
      // A value carrying a quote or a backslash would need escaping to go in a
      // selector, and none of them do. Skipped rather than escaped.
      if (v != null && !/["\\]/.test(v)) return "[" + name + '="' + v + '"]';
    }
    return null;
  }

  // One element written down as something findable again after the rebuild.
  function markOf(root: any, node: any): Anchor | null {
    const sel = node && anchorSel(node);
    if (!sel) return null;
    // Which one, since Delete is on every block and Load is on more than one
    // card.
    const all = root.querySelectorAll(sel);
    let nth = 0;
    for (let i = 0; i < all.length; i++)
      if (all[i] === node) {
        nth = i;
        break;
      }
    return { sel: sel, nth: nth, at: node.getBoundingClientRect().top };
  }

  // The nearest marked thing above the one being held, skipping anything inside
  // it, since that goes with it. Only something named on its own is taken: a
  // count that shifts when a block is removed would point at a different
  // element after the rebuild, which is worse than not correcting at all.
  function backOf(root: any, node: any): Anchor | null {
    try {
      const all = root.querySelectorAll(ANCHOR_MARKS.map((m) => "[" + m + "]").join(","));
      let at = -1;
      for (let i = 0; i < all.length; i++) if (all[i] === node) { at = i; break; }
      for (let i = at - 1; i >= 0; i--) {
        const n: any = all[i];
        if (n.contains && n.contains(node)) continue;
        const sel = anchorSel(n);
        if (!sel || root.querySelectorAll(sel).length !== 1) continue;
        return { sel: sel, nth: 0, at: n.getBoundingClientRect().top };
      }
    } catch (_) {}
    return null;
  }

  function anchorNow(root: any): Anchor | null {
    try {
      let node: any = null;
      const on = document.activeElement as any;
      // The button you just pressed, or the box you are typing in, or the
      // nearest thing above it with a name.
      if (on && root.contains && root.contains(on)) {
        node = on;
        while (node && node !== root && !anchorSel(node)) node = node.parentElement;
        if (node === root) node = null;
      }
      if (!node) {
        // Nothing touched, so the topmost card still on screen. A card and not
        // whatever element happens to be highest: a block is given a new id by
        // every preset load, so anchoring to one means anchoring to something
        // that will not be there to find.
        const marks = root.querySelectorAll("[data-arf-card]");
        for (let i = 0; i < marks.length; i++) {
          const m: any = marks[i];
          if (m.hidden) continue;
          const box = m.getBoundingClientRect();
          if (!box.height || box.bottom <= 0) continue;
          node = m;
          break;
        }
      }
      const held = markOf(root, node);
      if (!held) return null;
      held.back = backOf(root, node) || undefined;
      return held;
    } catch (_) {
      return null;
    }
  }

  // Moves whichever box is doing the scrolling until the anchor is back where
  // it was. Which box that is depends on the build, so this tries them and
  // keeps the one that helped, and writes the result back into held so the
  // later attempts at putting the scroll back do not undo it.
  function reAnchor(root: any, a: Anchor | null, held: Array<{ node: any; at: number }>) {
    if (!a) return;
    try {
      // The same one or nothing. Settling for a different match is worse than
      // not correcting at all: the blocks are given new ids by a preset load,
      // and the next Delete along is somewhere else entirely.
      let use: Anchor = a;
      let n: any = root.querySelectorAll(a.sel)[a.nth];
      // Gone, which is what happens when the thing being held is the thing that
      // was just deleted. The nearest marked thing above it took its place.
      if (!n && a.back) {
        use = a.back;
        n = root.querySelectorAll(use.sel)[use.nth];
      }
      if (!n) return;
      const w: any = globalThis as any;
      for (const one of held) {
        const drift = n.getBoundingClientRect().top - use.at;
        if (Math.abs(drift) < 1) return;
        const was = one.node === w ? w.scrollY : one.node.scrollTop;
        const want = Math.max(0, was + drift);
        if (one.node === w && one.node.scrollTo) one.node.scrollTo(0, want);
        else one.node.scrollTop = want;
        const now = one.node === w ? w.scrollY : one.node.scrollTop;
        if (Math.abs(n.getBoundingClientRect().top - use.at) >= Math.abs(drift)) {
          // Moving this one did not bring the anchor closer, so it is not the
          // box the panel is scrolling in.
          if (one.node === w && one.node.scrollTo) one.node.scrollTo(0, was);
          else one.node.scrollTop = was;
        } else one.at = now;
      }
    } catch (_) {}
  }

  // onlyShort is for the second and third attempts, a frame or two after the
  // rebuild. By then the only thing worth correcting is a scroll that came up
  // short because the panel was still growing when the first attempt ran.
  // Anything else at that point is the reader moving the page themselves, and
  // pulling them back is the jump this was written to stop.
  function putBack(held: Array<{ node: any; at: number }>, onlyShort?: boolean) {
    const w: any = globalThis as any;
    for (const one of held) {
      try {
        const node = one.node;
        if (!node) continue;
        const now = node === w ? w.scrollY : node.scrollTop;
        if (now === one.at) continue;
        if (onlyShort && !(now < one.at)) continue;
        if (node === w && node.scrollTo) node.scrollTo(0, one.at);
        else node.scrollTop = one.at;
      } catch (_) {}
    }
  }

  // A switch is the one control here that has to look like it moved. The knob
  // slides because CSS is watching the box change, and a box taken out of the
  // page loses whatever it was animating, so a rebuild landing on the same
  // gesture turns the slide into a jump.
  //
  // So a switch does two things instead of one. The rows and notices hanging
  // off it open and close where they stand, with no rebuild. The rebuild that
  // catches everything else up, such as the count on a card or a grayed-out
  // button, waits until the knob has arrived. Flicking three switches in a row
  // is one rebuild rather than three.
  let settleTimer: any = null;
  function settle(ms: number = SETTLE_MS) {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      paint();
    }, ms);
  }
  disposers.push(() => {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = null;
  });

  // Every row that hangs off a switch, shown or hidden where it stands. The row
  // carries the field it was built from, so this cannot go looking for a list
  // of which switches have children and be wrong about it, which is the mistake
  // that kept being made when it did.
  // Marks an element built by hand as hanging off a switch, so reveal() takes
  // it in with everything else. A row built from a field carries the field it
  // came from; this gives one of these the same thing, with only the part
  // reveal() reads filled in.
  //
  // The rows are built whether or not the switch is on, and hidden while it is
  // off. Building them only while it is on would mean rebuilding the panel to
  // show them, so they would appear all at once with no movement.
  function hangsOff(node: any, on: string | (() => boolean), name?: string): any {
    // Its own attribute, not data-arf-row. That one means a settings row: one
    // label, one control, its explanation behind the "?". These are containers
    // holding several of those, and a container that answered to the same name
    // read as a row carrying a "?" and a description under it at once, which is
    // the one shape the panel does not allow.
    const test = typeof on === "function" ? on : () => !!cfg[on];
    node.setAttribute("data-arf-hangs", typeof on === "function" ? name || "test" : on);
    node._arfShows = test;
    node.hidden = !test();
    return node;
  }

  function reveal() {
    if (!tab || !tab.root) return;
    try {
      // A list with options that depend on another setting is drawn again.
      const lists = (tab.root as HTMLElement).querySelectorAll("[data-arf-opts]");
      for (let i = 0; i < lists.length; i++) {
        const fill = (lists[i] as any)._arfFill;
        if (typeof fill === "function") fill();
      }
      const rows = (tab.root as HTMLElement).querySelectorAll("[data-arf-row],[data-arf-hangs]");
      for (let i = 0; i < rows.length; i++) {
        const row: any = rows[i];
        const shows = row._arfShows as (() => boolean) | undefined;
        if (typeof shows !== "function") continue;
        const away = !shows();
        // What the row is on its way to, rather than what it is. A row halfway
        // through closing is still shown, and asking again whether it is shown
        // would start it closing a second time.
        const going = row._arfGoing === undefined ? row.hidden : row._arfGoing;
        if (going === away) continue;
        row._arfGoing = away;
        if (!away) {
          const wasHidden = row.hidden;
          row.hidden = false;
          // A close still running turns round from where it is.
          unfold(row, wasHidden);
          continue;
        }
        // Closing rather than vanishing. A switch turned off takes its rows
        // with it, and the panel below jumps up by their whole height in one
        // frame; this walks that height down instead, the same movement a
        // deleted block makes.
        foldAway(row, () => {
          // Unless the switch went back on while it was closing, in which case
          // the row is wanted after all and the close is dropped.
          if (row._arfGoing !== true) return;
          row.hidden = true;
        });
      }
    } catch (_) {}
  }

  // Which rows are showing, or on their way to showing, keyed by what each row
  // is. A change that rebuilds the card hands this to paint(), which builds
  // each row the way it was and then lets reveal() open or close it, so those
  // rows move the same way as rows shown and hidden without a rebuild. A key
  // held by more than one row is left out, since it cannot say which is which.
  function rowKey(row: any): string {
    const r = row && row.getAttribute ? row.getAttribute("data-arf-row") : null;
    if (r) return "row:" + r;
    const h = row && row.getAttribute ? row.getAttribute("data-arf-hangs") : null;
    return h ? "hangs:" + h : "";
  }
  function rowsByKey(root: HTMLElement): Map<string, any> {
    const out = new Map<string, any>();
    const twice = new Set<string>();
    const rows = root.querySelectorAll("[data-arf-row],[data-arf-hangs]");
    for (let i = 0; i < rows.length; i++) {
      const k = rowKey(rows[i]);
      if (!k) continue;
      if (out.has(k)) twice.add(k);
      out.set(k, rows[i]);
    }
    for (const k of twice) out.delete(k);
    return out;
  }
  function rowsShowing(): Map<string, boolean> | undefined {
    if (!tab || !tab.root) return undefined;
    const out = new Map<string, boolean>();
    for (const [k, row] of rowsByKey(tab.root as HTMLElement)) {
      const going = row._arfGoing === undefined ? row.hidden : row._arfGoing;
      out.set(k, !going);
    }
    return out;
  }

  // How many times the panel has been rebuilt. Anything holding a measurement
  // from before a rebuild has nothing to say about the panel after one.
  let paints = 0;

  // `was` is what rowsShowing() said before the change that called for this
  // rebuild. Without it every row is built as it should now be, with no
  // movement.
  // How solid the cards and the tab strip are over a pattern, set on the tab
  // itself. Called on every repaint, and while How solid the boxes are is
  // being typed, which repaints nothing.
  function showBoxSolid(v: any, on?: HTMLElement) {
    const el = on || (tab && (tab.root as HTMLElement));
    if (el && el.style) el.style.setProperty("--arf-box-layer", boxLayer(v));
  }

  function paint(was?: Map<string, boolean>) {
    // A rebuild while something is leaving would take it away in one step,
    // so it waits, and runs once when the last one has gone.
    if (leaving > 0) {
      paintOwed = true;
      return;
    }
    paints++;
    const from = was instanceof Map ? was : null;
    holdSide();
    // A rebuild from any other cause has already done what the pending log
    // repaint and the settle were waiting to do.
    if (logPaintSoon) {
      clearTimeout(logPaintSoon);
      logPaintSoon = null;
      logPaintedAt = Date.now();
    }
    // A rebuild from any other cause has already done what the settle was
    // waiting to do.
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    // The buttons in the host's slots show the same state this panel does, so
    // they are refreshed with it rather than on a timer of their own.
    paintSlots();
    // And the floating button. Painting it only from the live clock is not
    // enough: that clock runs while a refine runs, so walking out to the home
    // screen would leave the button looking ready to refine something that is
    // not on the page.
    paintFloat();
    if (!tab || !tab.root) return;
    const root = tab.root as HTMLElement;
    // Where you were reading. The panel is rebuilt from nothing on every
    // repaint, which resets the scroll to the top, so saving a preset from the
    // bottom of a long tab threw you back to the switch. Held and put back.
    const held = scrollers(root);
    // And what you were reading, so a panel that comes back a different height
    // can be corrected by however far that moved rather than left where the
    // pixel count lands.
    const held2 = anchorNow(root);
    // The rule boxes are rebuilt with everything else, so a repaint while
    // somebody is typing would take the cursor with it. Held and put back.
    const focusKey = (document.activeElement as any)?.getAttribute?.("data-arf-field");
    const caret = (document.activeElement as any)?.selectionStart;

    root.innerHTML = "";
    root.className = "arf";
    if (PATTERNS.indexOf(String(cfg.panelPattern)) > 0) root.setAttribute("data-arf-pattern", String(cfg.panelPattern));
    else root.removeAttribute("data-arf-pattern");
    showBoxSolid(cfg.boxSolid, root);
    pinWallpaper(root);
    liveEls = null;

    root.appendChild(buildHeader());
    // A refused permission that stops the whole thing is the answer to "why is
    // nothing happening", and it belongs where that question gets asked rather
    // than on a tab somebody has to go and find.
    for (const p of missing())
      if (p.fatal)
        root.appendChild(bad(p.label + " is refused, so nothing can be refined. " + p.without));
    // A default that moved under somebody who was following it. Said on every
    // tab rather than tucked into Setup, because it is about a number they are
    // running right now and did not choose.
    //
    // Only reaches a reader still holding the old value. Anybody who set their
    // own is told nothing, since nothing of theirs changed.
    const moved = movedForMe();
    if (moved.length) {
      const line = el("div", "arf-row arf-note");
      line.setAttribute("data-arf-moveddefault", "1");
      const what = el(
        "span",
        "",
        (moved.length === 1
          ? "A default setting has changed in this update, and you were on the old one. "
          : "Some default settings have changed in this update, and you were on the old ones. ") +
          moved.map((m) => m.label + ": " + m.why).join(" ") +
          " Yours is still the old value until you take the new one.",
      );
      what.style.flex = "1";
      line.appendChild(what);
      const take = button("Take it", true);
      take.setAttribute("data-arf-moveddefault", "take");
      take.addEventListener("click", () => {
        leaveThen(line);
        for (const m of moved) (cfg as any)[m.key] = (CONFIG as any)[m.key];
        markMovedSeen();
        persist(true);
        toast(moved.length === 1 ? "Taken the new default." : "Taken the new defaults.");
        paint();
      });
      line.appendChild(take);
      const keep = button("Keep mine", false);
      keep.setAttribute("data-arf-moveddefault", "keep");
      keep.addEventListener("click", () => {
        leaveThen(line);
        markMovedSeen();
        paint();
      });
      line.appendChild(keep);
      root.appendChild(line);
    }
    // First, above everything. A refine waiting on an answer is the one thing on
    // this panel that is holding something up.
    if (pending) root.appendChild(buildPendingCard());
    // Yours first when it is the newer of the two, so the top of the tab is
    // whatever just happened rather than whichever kind it was.
    const back = undoHere();
    const mine = draftBack();
    if (mine && (!back.length || mine.at >= back[0].at)) root.appendChild(buildLastDraft(mine));
    if (back.length) root.appendChild(buildLastRefine(back));
    if (mine && back.length && mine.at < back[0].at) root.appendChild(buildLastDraft(mine));
    root.appendChild(buildSearch());
    // The strip is not a way around while a search is on: what is below is
    // everything that matched, from every tab, so a tab to stand on would be
    // the wrong idea of where you are.
    //
    // It stays at the top of the drawer while the tab below it scrolls, and
    // goes back to its own place when the tab is scrolled back up.
    let stick: HTMLElement | null = null;
    if (!hunt.trim()) {
      stick = el("div", "arf-stick");
      stick.setAttribute("data-arf-stick", "1");
      stick.appendChild(buildTabs());
      root.appendChild(stick);
    }

    const body = el("div", "arf-body");
    if (hunt.trim()) {
      // Searching looks everywhere. A setting you cannot remember the home of
      // is exactly the one you are searching for, so filtering only the tab you
      // happen to be standing on would answer the wrong question.
      let hits = 0;
      for (const t of TABS) {
        const found = tabCards(t.id).filter((c) => matches(c));
        if (!found.length) continue;
        hits += found.length;
        body.appendChild(el("div", "arf-h", t.label));
        for (const c of found) body.appendChild(c);
      }
      lastHits = hits;
      if (!hits) body.appendChild(note("Nothing matched. Try a shorter word."));
    } else {
      for (const c of tabCards(tabNow())) body.appendChild(c);
    }
    root.appendChild(body);
    // Each row as it was before the change, for reveal() to move it from once
    // the panel has settled. Before the scroll is put back, so the scroll is
    // measured against the panel the reader was looking at.
    if (from)
      for (const [k, row] of rowsByKey(root)) if (from.has(k)) row.hidden = !from.get(k);
    // What the reader just added. Held out of the panel until the settle has
    // ended, since the settle turns transitions off, and then opened alone, so
    // nothing else on the panel moves but what is under it. With Reduce motion
    // it is drawn in its place at once.
    let coming: HTMLElement | null = null;
    if (arriving) {
      try {
        coming = root.querySelector(arriving) as HTMLElement | null;
      } catch (_) {}
      arriving = null;
      if (coming && (noMotion() || coming.hidden)) coming = null;
      if (coming) coming.hidden = true;
    }
    const arrive = () => {
      if (!coming || !coming.isConnected) return;
      coming.hidden = false;
      unfold(coming, true);
    };

    setScheme(root);
    // Before the frame is painted. The tree is already in the page, so asking
    // for a computed color lays it out there and then and the repair lands on
    // the first frame the reader sees. Running it a frame later instead painted
    // the panel once in the theme's own colors and once in the repaired ones,
    // which reads as a flicker on every press, and the tabs carry a color
    // transition so theirs faded across it.
    if (stick) {
      watchStuck(stick);
      onAnyScroll();
    }
    root.classList.add("arf-settling");
    sweepReadable(root);
    // Put back before the frame is painted, or the panel visibly jumps to the
    // top and back down.
    putBack(held);
    reAnchor(root, held2, held);
    // The strip is new and carries no shadow yet. Given one on the next frame
    // instead, the shadow would fade in again on every repaint made while the
    // strip is held at the top. Transitions are off while the panel settles,
    // so it is there at once.
    if (stick) markStuck();
    // A second pass a frame later, for anything whose color only settles once
    // the panel has been through a real layout. The scroll is set again there
    // and once more after: a panel that grows taller between the frames clamps
    // the earlier attempts to its old height.
    try {
      requestAnimationFrame(() => {
        sweepReadable(root);
        putBack(held, true);
        reAnchor(root, held2, held);
        requestAnimationFrame(() => {
          root.classList.remove("arf-settling");
          putBack(held, true);
          reAnchor(root, held2, held);
          // After the settle, because it turns transitions off and a row
          // folding away is a transition.
          if (from) reveal();
          arrive();
        });
      });
    } catch (_) {
      sweepReadable(root);
      root.classList.remove("arf-settling");
      putBack(held);
      reAnchor(root, held2, held);
      if (from) reveal();
      arrive();
    }

    if (focusKey) {
      const back = root.querySelector('[data-arf-field="' + focusKey + '"]') as any;
      if (back && typeof back.focus === "function") {
        // Without preventScroll the browser brings the box it just focused into
        // view, which on a panel that has changed height is a scroll nobody
        // asked for, landing after everything above has finished putting the
        // page back where it was.
        try {
          back.focus({ preventScroll: true });
        } catch (_) {
          back.focus();
        }
        try {
          if (caret != null && back.setSelectionRange) back.setSelectionRange(caret, caret);
        } catch (_) {}
      }
    }
    // Whatever this rebuild has just put on the screen, brought into line with
    // whether a refine is running. A repaint draws fresh marks at rest, so
    // changing tabs in the middle of a refine left the one on the panel shut
    // among a set that was reading.
    paintEyes(busy);
  }

  // The box for an instruction that goes with one refine started by hand. A
  // fold, so it costs one line until it is wanted. Opening it never focuses
  // the box: on a phone that would open the keyboard.
  const ONCE_TITLE = "An instruction for this refine";
  const ONCE_ROLES: Array<[string, string]> = [["block", "At {{instruction}}"], ["system", "System"], ["user", "User"], ["assistant", "Assistant"]];
  const ONCE_PLACES: Array<[string, string]> = [["end", "At the very end"], ["before_last", "Before the last message"], ["start", "At the very start"]];
  const ONCE_NOTE =
    "The default puts it where your prompt has {{instruction}}. An Assistant message at the very end is read as the start of the answer, and some models return an error for it.";
  // What is said when the instruction would go at {{instruction}} and a
  // prompt in use has no block with it, or an empty string.
  function onceMissing(forReplies: boolean, forMine: boolean): string {
    if (cfg.instructionRole !== "block") return "";
    const replies = forReplies && !takesInstruction(blockList("blocks"));
    const mine = forMine && !takesInstruction(blockList("userBlocks"));
    if (!replies && !mine) return "";
    return (
      (replies && mine ? "Neither of your prompts has" : replies ? "Your prompt for replies has no" : "Your prompt for your messages has no") +
      (replies && mine ? " a block with {{instruction}}" : " block with {{instruction}}") +
      ", so a refine with an instruction is refused. Load a built-in prompt again, or add a block with {{instruction}} in it."
    );
  }
  function buildInstruction(): HTMLElement {
    const f = fold(ONCE_TITLE, (body) => {
      body.appendChild(note("Sent once, with the next refine you start with a button. Then the box empties."));
      const ta = document.createElement("textarea");
      ta.className = "arf-field";
      ta.rows = 2;
      ta.maxLength = INSTRUCTION_MAX;
      ta.value = instruction;
      ta.placeholder = "The guard knows six words of the common tongue.";
      ta.setAttribute("data-arf-field", "instruction");
      ta.setAttribute("data-arf-instruction", "1");
      ta.setAttribute("aria-label", ONCE_TITLE);
      ta.addEventListener("input", () => {
        instruction = ta.value;
      });
      body.appendChild(ta);
      // How it is sent: in the block that holds {{instruction}}, or as a
      // message of its own with a role and a place. Saved at once, as any
      // setting is.
      const picks = el("div", "arf-oncepicks");
      const pickOne = (label: string, key: string, options: Array<[string, string]>, after: () => void) => {
        const wrapRow = el("label", "arf-col");
        wrapRow.appendChild(el("span", "arf-lab", label));
        const sel = document.createElement("select");
        sel.className = "arf-field";
        sel.setAttribute("data-arf-once-pick", key);
        for (const [v, t] of options) {
          const o = document.createElement("option");
          o.value = v;
          o.textContent = t;
          sel.appendChild(o);
        }
        sel.value = String((cfg as any)[key] || options[0][0]);
        sel.addEventListener("change", () => {
          (cfg as any)[key] = sel.value;
          persist(true);
          after();
        });
        wrapRow.appendChild(selectBox(sel));
        picks.appendChild(wrapRow);
        return wrapRow;
      };
      pickOne("Send it as", "instructionRole", ONCE_ROLES, () => reveal());
      // Only for a message of its own, so it opens and closes with that choice.
      hangsOff(pickOne("Where it goes", "instructionPlace", ONCE_PLACES, () => {}), () => cfg.instructionRole !== "block", "instructionOwn");
      body.appendChild(picks);
      body.appendChild(note(ONCE_NOTE));
      // A prompt with no block to carry it. The backend refuses such a
      // refine rather than send it without the instruction, so it is said
      // here before anything is pressed.
      const missing = onceMissing(refinesReplies(), refinesMine());
      if (missing) body.appendChild(warn(missing));
    });
    f.setAttribute("data-arf-once", "1");
    return f;
  }

  // ---- the control card, which never moves ----
  // Above the tabs, because the switch and the button are what somebody came
  // for. Looking through tabs for the master switch is slower than a single
  // list would have been.
  function buildHeader(): HTMLElement {
    headerHeldTurn = holdsTurn(blockList("blocks"));
    const wrap = card();
    // Findable, so it can be swapped on its own by something that has no reason
    // to rebuild the rest of the panel.
    wrap.setAttribute("data-arf-header", "1");
    const top = el("div", "arf-row");
    const mark = el("span", "arf-mark");
    // Shut, and it stays shut. This header is rebuilt on every repaint, a tab
    // switch included, and a fresh node replays a CSS animation from the start,
    // so a waking eye here blinked every time somebody moved between tabs.
    // Waking is for the marks that are drawn once and left alone.
    mark.innerHTML = eyeIcon("shut");
    const name = el("div", "arf-cardh arf-grow", "Auto Refine");
    const sw = document.createElement("input");
    sw.type = "checkbox";
    sw.checked = !!cfg.enabled;
    sw.setAttribute("aria-label", "Turn Auto Refine on");
    sw.className = "arf-box";
    sw.addEventListener("change", () => {
      cfg.enabled = !!sw.checked;
      persist(true);
      reveal();
      settle();
    });
    top.appendChild(mark);
    top.appendChild(name);
    top.appendChild(sw);
    wrap.appendChild(top);

    // Built as the clock would write it, so a repaint in the middle of a refine
    // does not throw the line back to what it said before the refine started.
    const shown = liveNow();
    const line = el("div", "arf-row arf-note arf-statusline");
    const dot = el("span", shown.dot);
    const words = el("span", "", shown.text);
    line.appendChild(dot);
    line.appendChild(words);
    wrap.appendChild(line);
    // Held so the running clock can be written straight into it. Repainting the
    // whole panel once a second to move one number would close every open
    // select and lose the caret in whatever box was being typed in.
    liveEls = { dot: dot, text: words };
    // Two lines of 1.45 until the clock first measures it.
    if (!busy && !sweep) delete holds.status;
    else words.style.minHeight = holds.status ? holds.status + "px" : "2.9em";

    const row = el("div", "arf-row");
    const stop = whyNot();
    // Your own messages are refined with their own prompt, so their buttons
    // can be held up by something that does not hold up the ones for replies.
    const stopMine = whyNot(true);

    // A run through the chat takes the place of the two buttons while it is
    // going, rather than being reported somewhere else: what it is doing and
    // the way to end it belong where the button that started it was.
    if (sweep) {
      const sweepWords = (at: number, saved: number, skipped: number) =>
        (sweepMine ? "Going through your messages: message " : "Going through the chat: reply ") +
        at + " of " + sweep!.of + ", " + saved + " refined, " + skipped + " left alone.";
      const said = note(sweepWords(sweep.at, sweep.saved, sweep.skipped));
      // Rebuilt for each message, and a count that gains a digit can take the
      // words onto another line. Held at the height of the longest the counts
      // can get, so the Stop button under it stays where it is.
      const top = Math.max(sweep.of, 1);
      if (holds.sweep) said.style.minHeight = holds.sweep + "px";
      requestAnimationFrame(() => holdTall(said, "sweep", 1, sweepWords(top, top, top)));
      wrap.appendChild(said);
      const halt = button("Stop", false);
      halt.setAttribute("data-arf-sweep-stop", "1");
      halt.title = "Ends the run after the reply it is on, so nothing is left half written.";
      halt.addEventListener("click", () => stopRefine());
      row.appendChild(halt);
      wrap.appendChild(row);
      return wrap;
    }

    // A refine that is running takes the place of the button that started it,
    // the same way a run through the chat does.
    //
    // Stopping belongs here as well as on the floating button, since that
    // button can be switched off and a panel that answers a running refine by
    // graying its buttons out says wait rather than saying there is a way out
    // of it.
    if (busy) {
      const halt = button("Stop this refine", true);
      halt.setAttribute("data-arf-stop", "1");
      halt.title = "Calls off the refine that is running. Nothing is saved and the reply is left as it is.";
      halt.addEventListener("click", () => cancelRefine());
      row.appendChild(halt);
      wrap.appendChild(row);
      return wrap;
    }

    // Two groups, each with a heading: what the model wrote, then what you
    // wrote. A button that only shows sometimes spans both columns, so it does
    // not leave a gap beside it when it is hidden.
    //
    // Both are built either way and hidden for a side you do not refine, so
    // they open and close when What to refine on the Setup tab changes.
    const group = (title: string, shows: () => boolean, name: string) => {
      const box = el("div", "arf-btngroup");
      box.appendChild(el("div", "arf-btngroup-h", title));
      const grid = el("div", "arf-btngrid");
      box.appendChild(grid);
      wrap.appendChild(hangsOff(box, shows, name));
      return grid;
    };
    const replies = group("Replies", () => refinesReplies(), "reply buttons");
    const now = button("Refine the latest reply", true);
    now.setAttribute("data-arf-now", "1");
    now.disabled = !!stop;
    now.style.opacity = now.disabled ? "0.5" : "1";
    now.style.cursor = now.disabled ? "not-allowed" : "pointer";
    if (stop) now.title = stop;
    now.addEventListener("click", () => refineNow());
    replies.appendChild(now);

    // The part you selected. Here as well as in the button's menu and the Extras
    // row, because the panel is the one way in nobody can switch off: somebody
    // with the floating button off and no Extras row could otherwise select part
    // of a reply and have nothing anywhere to press.
    //
    // Built either way and hidden while there is no selection, the same as every
    // other row that hangs off something, so it closes rather than vanishing.
    const part = button("Refine the part I selected", false);
    part.setAttribute("data-arf-part", "1");
    hangsOff(part, () => !!pickedHere(), "a selection");
    // Held up by the prompt for whichever side the selection is on.
    const stopPart = whyNot(pickedIsMine());
    part.disabled = !!stopPart;
    part.style.opacity = part.disabled ? "0.5" : "1";
    part.style.cursor = part.disabled ? "not-allowed" : "pointer";
    part.title = stopPart || "Rewrites what you highlighted and leaves the rest of the reply alone.";
    part.addEventListener("click", () => refinePicked());
    part.className += " arf-wide";

    // The whole chat, next to the one reply, and the only place it appears. A
    // chat written before the extension was installed is the ordinary reason
    // somebody opens this panel at all, so the button belongs where they are
    // already looking.
    const every = button("Refine every reply here", false);
    every.setAttribute("data-arf-sweep", "1");
    every.disabled = !!stop || lastChatId == null;
    every.style.opacity = every.disabled ? "0.5" : "1";
    every.style.cursor = every.disabled ? "not-allowed" : "pointer";
    every.title =
      stop || "Goes through this chat oldest first, one model call per reply. It asks first.";
    every.addEventListener("click", () => askSweep());
    replies.appendChild(every);

    // Word swaps, Cut filler and Fresh names on their own, with no refine.
    // Shown while one of them is on. Fresh names never changes your own
    // message, so it does not count for the button for your messages.
    const cutButton = (label: string, attr: string, mine: boolean, title: string) => {
      const cutsStop = whyNoCuts(mine);
      const b = button(label, false);
      b.setAttribute(attr, "1");
      b.disabled = !!cutsStop;
      b.style.opacity = b.disabled ? "0.5" : "1";
      b.style.cursor = b.disabled ? "not-allowed" : "pointer";
      b.title = cutsStop || title;
      b.addEventListener("click", () => swapOne(null, mine));
      b.className += " arf-wide";
      return hangsOff(b, () => cutsOn(mine), mine ? "word swaps or Cut filler on mine" : "word swaps, Cut filler or Fresh names");
    };
    replies.appendChild(
      cutButton(
        "Swaps, filler and names on the latest reply",
        "data-arf-cuts",
        false,
        "Makes your word swaps, Cut filler and Fresh names on the latest reply, with no refine.",
      ),
    );

    // The same two for your own messages, in a group of their own under the
    // ones for replies, so each way of refining a reply has one for your
    // messages in the same place.
    const mine = group("Your messages", () => refinesMine(), "your message buttons");
    const mineNow = button("Refine my latest message", false);
    mineNow.setAttribute("data-arf-mine", "1");
    mineNow.disabled = !!stopMine || lastChatId == null;
    mineNow.style.opacity = mineNow.disabled ? "0.5" : "1";
    mineNow.style.cursor = mineNow.disabled ? "not-allowed" : "pointer";
    mineNow.title = stopMine || "Refines the last message you sent in this chat, with the prompt for your messages.";
    mineNow.addEventListener("click", () => refineMineNow());
    mine.appendChild(mineNow);

    const mineAll = button("Refine all my messages here", false);
    mineAll.setAttribute("data-arf-mine-sweep", "1");
    mineAll.disabled = !!stopMine || lastChatId == null;
    mineAll.style.opacity = mineAll.disabled ? "0.5" : "1";
    mineAll.style.cursor = mineAll.disabled ? "not-allowed" : "pointer";
    mineAll.title =
      stopMine || "Goes through your messages in this chat oldest first, one model call each. It asks first.";
    mineAll.addEventListener("click", () => askSweep(true));
    mine.appendChild(mineAll);
    mine.appendChild(
      cutButton(
        "Swaps and filler on my latest message",
        "data-arf-cuts-mine",
        true,
        "Makes your word swaps and asks Cut filler about your latest message, with no refine.",
      ),
    );
    // A selection can be in a reply or in one of your messages, so this one
    // sits with whichever group is there, after the two that are always there.
    (refinesReplies() ? replies : mine).appendChild(part);

    // The third thing a refine can be pointed at, with your messages rather
    // than only in a menu over the chat or a row inside Extras. Both of those
    // take looking for. This one is already on screen while the panel is open.
    {
      const draft = button("Refine what I am typing", false);
      const noDraft = whyNotDraft();
      draft.setAttribute("data-arf-draft", "1");
      draft.disabled = !!noDraft || !!inputWaiting;
      draft.style.opacity = draft.disabled ? "0.5" : "1";
      draft.style.cursor = draft.disabled ? "not-allowed" : "pointer";
      draft.title = inputWaiting
        ? "Already refining your draft."
        : noDraft ||
          "Rewrites what is in the chat's input box, before you send it. Nothing is written to the chat.";
      draft.addEventListener("click", () => refineInput());
      // Built either way and hidden while the switch is off, so switching it on
      // brings the button out where it stands.
      draft.className += " arf-wide";
      mine.appendChild(hangsOff(draft, "inputRefine"));
    }
    wrap.appendChild(buildInstruction());

    // A row, not a label. Only the box switches the automatic pass. The words
    // and the space beside it do nothing when pressed, so a stray press on the
    // row cannot turn on refining every reply. The words still name the box
    // for a screen reader.
    const auto = document.createElement("div");
    auto.className = "arf-row arf-note";
    auto.style.cssText = "display:inline-flex;align-self:flex-start;width:fit-content;max-width:100%";
    const autoWords = el("span", "", "Refine every new reply automatically");
    autoWords.id = nextId() + "-name";
    const autoBox = document.createElement("input");
    autoBox.type = "checkbox";
    autoBox.setAttribute("aria-labelledby", autoWords.id);
    autoBox.checked = !!cfg.refineOn;
    autoBox.className = "arf-box";
    autoBox.addEventListener("change", () => {
      cfg.refineOn = !!autoBox.checked;
      persist(true);
      reveal();
      settle();
    });
    auto.appendChild(autoBox);
    auto.appendChild(autoWords);
    // Its own line at the end of the Replies group, since it is about replies,
    // rather than flowing after the buttons. As one more item in a row that
    // wraps, where it landed depended on how much room the buttons before it
    // had left, so it moved with the width of the panel. A switch that moves
    // while you are reaching for it is one you press by accident.
    // Only with replies: your own messages are never refined automatically.
    // It is hidden with the Replies group.
    (replies.parentElement || wrap).appendChild(auto);
    // Why the button is grayed out, said once rather than left to a tooltip
    // nobody sees on a phone. The master switch being off is not written out:
    // the switch is right there saying it.
    // So the reason is built with the switch off as well, hidden, and hangs
    // off the switch. Turning it on or off opens or closes the notice where it
    // stands, and the rebuild after the switch finds it already in place.
    const said = (refinesReplies() && whyNot(false, true)) || (refinesMine() && whyNot(true, true)) || "";
    if (said) wrap.appendChild(hangsOff(warn(said), () => !!cfg.enabled, "headerWhy"));
    if (outsideAnyChat())
      wrap.appendChild(
        note(
          "Refining runs inside a chat. On the home screen or a character page there is nothing to refine yet, so the panel waits here.",
        ),
      );
    return wrap;
  }

  // What the tab is mostly for. After a refine you want to see what it did to
  // your writing and be able to disagree, so this sits above the tabs and is
  // there whichever one you left open.
  // held is the thinking at the front of the message, which the backend held
  // back from the refine and put back as it was. The card leaves it out.
  type Undo = { chatId: any; messageId: any; before: string; after: string; at: number; held?: string; what?: Wrote };

  // What made a write, as the backend says: the prompt, a snip, or word swaps
  // and Cut filler alone, with how many swaps and cuts it holds, and whether
  // the message is the reader's own. A record kept from before this was sent
  // has none, and is titled Refined with no labels.
  type Wrote = { kind: "refine" | "snip" | "swap"; mine: boolean; words: number; cuts: number };
  function readWrote(one: any): Wrote | undefined {
    if (!one || (one.kind !== "refine" && one.kind !== "snip" && one.kind !== "swap")) return undefined;
    const count = (n: any) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 0);
    return { kind: one.kind, mine: one.mine === true, words: count(one.words), cuts: count(one.cuts) };
  }
  // The labels on a card, one for each part that changed the text, named as
  // the panel names them.
  function wroteParts(w?: Wrote): string[] {
    if (!w) return [];
    const out: string[] = [];
    if (w.kind === "refine") out.push("Prompt");
    if (w.kind === "snip") out.push("Take it out");
    if (w.words) out.push("Word swaps");
    if (w.cuts) out.push("Cut filler");
    return out;
  }
  // The card's title: what happened, and to whose message.
  function wroteTitle(w?: Wrote): string {
    if (!w) return "Refined";
    const whose = w.mine ? "your message" : "a reply";
    if (w.kind === "snip") return "Taken out of " + whose;
    if (w.kind === "swap") return w.cuts ? "Filler cut from " + whose : "Words swapped in " + whose;
    return w.mine ? "Your message refined" : "Reply refined";
  }
  // The notification says the title, then the other parts that ran, since it
  // has no labels.
  function wroteSays(w?: Wrote): string {
    const more: string[] = [];
    if (w && w.kind === "refine") {
      if (w.words) more.push("word swaps");
      if (w.cuts) more.push("Cut filler");
    } else if (w && w.kind === "swap" && w.cuts && w.words) more.push("word swaps");
    return wroteTitle(w) + (more.length ? ", with " + more.join(" and ") : "") + ".";
  }

  // Every refine in this chat that can still be put back, newest first. It used
  // to show one, which meant a second refine took away the way back from the
  // first without saying so.
  // A refine waiting on your yes. Held here so it exists whether or not the host
  // can draw a modal: without this, a Lumiverse with no showModal dropped the
  // whole refine on the floor and said nothing, which reads as the button not
  // working.
  // kind is swap for word swaps on their own, and swapped lists the swaps in
  // the write, so the question can say what it is.
  let pending: {
    chatId: any;
    messageId: any;
    before: string;
    after: string;
    at: number;
    held?: string;
    kind?: string;
    swapped?: string[];
    // How many of swapped are Cut filler, and how many are word swaps.
    cuts?: number;
    words?: number;
    // Whether the message is the reader's own.
    mine?: boolean;
    // The rewrite as the reader edited it, past the held thinking, once they
    // pressed Edit it. Accept it saves this in place of the rewrite.
    edited?: string;
    // Whether the card shows the box to edit in, rather than what changed.
    editing?: boolean;
  } | null = null;
  // What the question is about, in its own words.
  const pendingIsSwap = (one: { kind?: string } | null) => !!one && one.kind === "swap";
  // How many word swaps a write holds. A backend from before it said so
  // sends only the list, so the count is worked out from it.
  const swapCount = (one: { words?: number; cuts?: number; swapped?: string[] } | null): number => {
    if (!one) return 0;
    if (typeof one.words === "number") return Math.max(0, one.words);
    const cuts = Number(one.cuts) > 0 ? Number(one.cuts) : 0;
    return Math.max(0, (Array.isArray(one.swapped) ? one.swapped.length : 0) - cuts);
  };
  const pendingHasSwaps = (one: { words?: number; cuts?: number; swapped?: string[] } | null) => !!one && (swapCount(one) > 0 || Number(one.cuts) > 0);
  // Word swaps, filler cuts, or both, named for the question.
  const swapWhat = (one: { words?: number; cuts?: number; swapped?: string[] } | null): string => {
    const cuts = one && Number(one.cuts) > 0 ? Number(one.cuts) : 0;
    const words = swapCount(one);
    if (!cuts) return "word swaps";
    return words ? "word swaps and filler cuts" : "filler cuts";
  };
  // The question's labels, the same as the card's once it is saved.
  const pendingParts = (one: NonNullable<typeof pending>): string[] =>
    wroteParts({
      kind: one.kind === "swap" ? "swap" : "refine",
      mine: !!one.mine,
      words: swapCount(one),
      cuts: Number(one.cuts) || 0,
    });

  // The thinking held back at the front of the rewrite, which the box to edit
  // in leaves out and puts back on Accept it.
  const pendingHead = (one: NonNullable<typeof pending>): string =>
    one.held && one.held.trim() && one.after.indexOf(one.held) === 0 ? one.held : "";
  // The part of the rewrite the reader can edit: everything past that thinking.
  const pendingBody = (one: NonNullable<typeof pending>): string => one.after.slice(pendingHead(one).length);
  // Whether the reader changed the rewrite.
  const pendingEdited = (one: NonNullable<typeof pending>): boolean =>
    typeof one.edited === "string" && one.edited !== pendingBody(one);
  // What Accept it saves: the rewrite, or the reader's edit of it.
  const pendingAfter = (one: NonNullable<typeof pending>): string =>
    pendingEdited(one) ? pendingHead(one) + String(one.edited) : one.after;

  function takePending(yes: boolean) {
    // An edit that took everything out is not saved over the message. The
    // card stays, so the reader can type again or turn it down.
    if (yes && pending && pendingEdited(pending) && !String(pending.edited).trim()) {
      toast("The box is empty, so nothing was saved. Type the text to keep, or use the rewrite as it came.", true, "warning");
      return;
    }
    const one = pending;
    pending = null;
    // The Waiting for you card leaves first. Nothing in between paints it
    // again, since pending is already empty.
    // The answer goes at once. The panel is painted again once the card has
    // left.
    leaveThen(onTab("[data-arf-pending-kind]"));
    answerPending(one, yes);
  }
  function answerPending(one: typeof pending, yes: boolean) {
    // The question on screen is the same one, answered.
    if (popEl && popKey.indexOf("ask:") === 0) dropPop();
    if (!undoHere().length) setBadge(null);
    if (!one) return;
    if (yes) {
      const changed = pendingEdited(one);
      send({
        type: "apply_refine",
        requestId: newId(),
        chatId: one.chatId,
        messageId: one.messageId,
        // What the rewrite was made from, so the save can tell whether the
        // reply moved while this card was waiting for an answer.
        before: one.before,
        // The rewrite as the reader edited it, when they did.
        after: pendingAfter(one),
      });
      log(
        "answer",
        (pendingIsSwap(one) ? "accepted " + swapWhat(one) : "accepted a refine") + (changed ? ", as you edited it" : ""),
        true,
      );
    } else {
      log("answer", pendingIsSwap(one) ? "turned " + swapWhat(one) + " down" : "turned a refine down");
      toast("Left as it was.", true);
    }
    paint();
  }

  function buildPendingCard(): HTMLElement {
    const one = pending as NonNullable<typeof pending>;
    const wrap = card(
      "Waiting for you",
      pendingIsSwap(one)
        ? "These " + swapWhat(one) + " are made and nothing has been saved. Read both and say which one stands."
        : "This refine is written and nothing has been saved. Read both and say which one stands." +
            (pendingHasSwaps(one) ? " The rewrite includes " + swapWhat(one) + "." : ""),
      new Date(one.at).toTimeString().slice(0, 5),
    );
    wrap.setAttribute("data-arf-pending-kind", pendingIsSwap(one) ? "swap" : pendingHasSwaps(one) ? "refine-swaps" : "refine");
    const parts = wrotePills(pendingParts(one));
    if (parts) wrap.appendChild(parts);
    // Two views, both built, one shown: what changed, and the box to edit
    // the rewrite in. Edit it and Show what changed move between them in
    // place, so the rows below move with the change and nothing is rebuilt.
    //
    // What changed is marked the same way as every other before and after,
    // with the switch between the two views. With an edit, it is marked
    // against the edit, since that is what Accept it saves.
    const seen = el("div", "arf-col");
    seen.setAttribute("data-arf-pending-view", "changed");
    seen.appendChild(changedHead("What changed"));
    const well = diffWell(one.before, pendingAfter(one), one.held);
    seen.appendChild(well);
    const editedNote = note("You edited the rewrite. Accept it saves your version.");
    editedNote.setAttribute("data-arf-pending-edited", "1");
    editedNote.hidden = !pendingEdited(one);
    seen.appendChild(editedNote);
    seen.hidden = !!one.editing;
    wrap.appendChild(seen);

    const editor = el("div", "arf-col");
    editor.setAttribute("data-arf-pending-view", "edit");
    editor.appendChild(note("The rewrite as it will be saved, markup and all. Change it here, then press Accept it."));
    const box = document.createElement("textarea");
    box.className = "arf-field";
    box.rows = 8;
    box.value = typeof one.edited === "string" ? one.edited : pendingBody(one);
    box.setAttribute("data-arf-field", "pendingEdit");
    box.setAttribute("data-arf-pending-edit", "1");
    box.setAttribute("aria-label", "The rewrite, to edit before you accept it");
    box.addEventListener("input", () => {
      one.edited = box.value;
    });
    editor.appendChild(box);
    const back = button("Use the rewrite as it came", false);
    back.className = "arf-btn arf-mini2";
    back.setAttribute("data-arf-pending", "reset");
    back.addEventListener("click", () => {
      one.edited = undefined;
      box.value = pendingBody(one);
    });
    const backRow = el("div", "arf-row");
    backRow.appendChild(back);
    editor.appendChild(backRow);
    editor.hidden = !one.editing;
    wrap.appendChild(editor);

    const row = el("div", "arf-row");
    const yes = button("Accept it", true);
    yes.setAttribute("data-arf-pending", "accept");
    yes.addEventListener("click", () => takePending(true));
    const no = button("Turn it down", false);
    no.setAttribute("data-arf-pending", "decline");
    no.addEventListener("click", () => takePending(false));
    const edit = button(one.editing ? "Show what changed" : "Edit it", false);
    edit.setAttribute("data-arf-pending", "edit");
    edit.addEventListener("click", (e: any) => {
      const going = one.editing ? editor : seen;
      const coming = one.editing ? seen : editor;
      one.editing = !one.editing;
      if (!one.editing) {
        // Marked again against what the box holds now.
        const after = pendingAfter(one);
        fillDiff(well, one.before, after, one.held || "");
        diffTexts.set(well, { before: one.before, after: after, held: one.held || "" });
        clearInk(well);
        sweepReadable(well);
        editedNote.hidden = !pendingEdited(one);
      } else if (typeof one.edited !== "string") box.value = pendingBody(one);
      edit.textContent = one.editing ? "Show what changed" : "Edit it";
      edit.setAttribute("data-arf-btn", edit.textContent);
      foldAway(going, () => {
        going.hidden = true;
      });
      coming.hidden = false;
      unfold(coming, true);
      // The cursor goes in the box with a mouse only. On a touch screen it
      // would open the keyboard, which nobody asked for by pressing Edit it.
      if (one.editing && fromMouse(e) && lastPointer !== "touch")
        try {
          box.focus({ preventScroll: true } as any);
        } catch (_) {}
    });
    const big = button("Read it in full", false);
    big.addEventListener("click", () =>
      openBig(
        "Both versions",
        "As it is now\n\n" + one.before + "\n\n---\n\n" +
          (pendingEdited(one) ? "Your edit of the rewrite" : pendingIsSwap(one) ? "After the " + swapWhat(one) : "After the refine") +
          "\n\n" + pendingAfter(one),
      ),
    );
    row.appendChild(yes);
    row.appendChild(no);
    row.appendChild(edit);
    row.appendChild(big);
    wrap.appendChild(row);
    return wrap;
  }

  function buildLastRefine(list: Undo[]): HTMLElement {
    const wrap = card(
      list.length === 1 ? "The last refine" : "Refines you can put back",
      undefined,
      list.length > 1 ? String(list.length) : undefined,
    );
    wrap.setAttribute("data-arf-last", "1");
    // What leaves when a refine is put back or dismissed: the whole card for
    // the only one, and its own row or fold otherwise.
    if (list.length === 1) wrap.setAttribute("data-arf-undo-row", undoKey(list[0].chatId, list[0].messageId));

    // The newest is open. The rest go in one fold, each in a fold of its own
    // named by its time and first words, so the card stays one refine tall
    // until you ask for more.
    const top = buildUndoRow(list[0]);
    if (list.length > 1) top.setAttribute("data-arf-undo-row", undoKey(list[0].chatId, list[0].messageId));
    wrap.appendChild(top);
    if (list.length > 1)
      wrap.appendChild(
        fold("Older refines", (outer) => {
          outer.appendChild(note("The last " + UNDO_PER_CHAT + " refines in a chat are kept here. The oldest goes when a new one comes in."));
          for (let i = 1; i < list.length; i++) {
            const one = list[i];
            // The words of the reply, past the thinking that was held back
            // and without tags, as the before and after shows them.
            const held = one.held || "";
            const reply = held.trim() && one.after.indexOf(held) === 0 ? one.after.slice(held.length) : one.after;
            const first = forReading(reply).replace(/\s+/g, " ").trim();
            const words = first.length > 48 ? first.slice(0, 48).trim() + "..." : first;
            const older = fold(new Date(one.at).toTimeString().slice(0, 5) + ": " + words, (body) => {
              body.appendChild(buildUndoRow(one));
            });
            older.setAttribute("data-arf-undo-row", undoKey(one.chatId, one.messageId));
            outer.appendChild(older);
          }
        }),
      );
    // What a reload and an update do to this list, so nobody finds it empty
    // and thinks a refine was lost. The refined reply is in the chat either
    // way.
    const kept = note(
      (cfg.keepPutBack
        ? "This list is kept through a reload and an update."
        : "This list is kept through a reload. An update or a restart clears it. To keep it then too, turn on Keep them through an update on the Guardrails tab.") +
        (cfg.asSwipe ? " The original reply also stays one swipe back in the chat." : ""),
    );
    kept.setAttribute("data-arf-reloadnote", "1");
    wrap.appendChild(kept);
    if (list.length > 1) {
      const all = el("div", "arf-row");
      const clear = button("Dismiss them all", false);
      clear.setAttribute("data-arf-undo-all", "dismiss");
      clear.addEventListener("click", () => {
        // The whole card leaves, as it does when its only refine is
        // dismissed.
        leaveThen(onTab("[data-arf-last]"));
        for (const one of list) undoable.delete(undoKey(one.chatId, one.messageId));
        forgetUndo(list);
        if (!undoHere().length) setBadge(null);
        paint();
      });
      all.appendChild(clear);
      wrap.appendChild(all);
    }
    return wrap;
  }

  // ---- what actually changed ----
  // Two paragraphs side by side leave the reader to find the difference
  // themselves, which on a rewrite of one sentence in six is most of the work.
  // This marks it: taken out is struck through, put in is not, and everything
  // the rewrite left alone is drawn as ordinary text, because that is nearly
  // all of it and coloring it would drown the part that matters.
  //
  // By word, not by character. A character diff on prose finds the letters two
  // different words happen to share and marks half of each, which reads as
  // noise; a line diff on a paragraph marks the whole paragraph. Whitespace
  // travels with the word before it so the text still reads as text once the
  // pieces are put back together.
  function words(t: string): string[] {
    return String(t == null ? "" : t).match(/\s*\S+\s*|\s+/g) || [];
  }

  // The longest run of words the two have in common, which is what tells a
  // rewrite from a replacement.
  //
  // The table holds one cell per pair of words, so its size is what decides
  // the cost. Words are turned into numbers first, the start and end the two
  // share are taken off before the table is built, and the table is one block
  // of 16-bit cells. A long reply then marks in a few milliseconds. Past
  // DIFF_CELLS the two are split into paragraphs, the paragraphs are matched,
  // and only the paragraphs that changed are marked word by word.
  //
  // DIFF_MAX is the last guard, for text far longer than any reply. Past it
  // both are shown whole.
  const DIFF_MAX = 40000;
  const DIFF_CELLS = 4000000;

  function diffWords(a: string[], b: string[]): Array<{ how: -1 | 0 | 1; text: string }> {
    // Each word as a number. A run of spaces alone is never a match, so each
    // side gives those its own number, which the other side never has.
    const seen = new Map<string, number>();
    const ids = (list: string[], blank: number) =>
      list.map((w) => {
        const k = w.trim();
        if (!k) return blank;
        let v = seen.get(k);
        if (v == null) {
          v = seen.size;
          seen.set(k, v);
        }
        return v;
      });
    const x = ids(a, -1);
    const y = ids(b, -2);

    const out: Array<{ how: -1 | 0 | 1; text: string }> = [];
    const add = (how: -1 | 0 | 1, text: string) => {
      const last = out[out.length - 1];
      // Runs, not words. One span per word would be hundreds of elements and
      // would break the line wherever a word boundary fell.
      if (last && last.how === how) last.text += text;
      else out.push({ how: how, text: text });
    };
    const whole = (i0: number, i1: number, j0: number, j1: number) => {
      for (let i = i0; i < i1; i++) add(-1, a[i]);
      for (let j = j0; j < j1; j++) add(1, b[j]);
    };

    // Word by word over a[i0..i1) and b[j0..j1), with a table built from the
    // end back.
    const table = (i0: number, i1: number, j0: number, j1: number) => {
      const n = i1 - i0;
      const m = j1 - j0;
      const w = m + 1;
      const len = new Uint16Array((n + 1) * w);
      for (let i = n - 1; i >= 0; i--)
        for (let j = m - 1; j >= 0; j--)
          len[i * w + j] =
            x[i0 + i] === y[j0 + j]
              ? len[(i + 1) * w + j + 1] + 1
              : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (x[i0 + i] === y[j0 + j]) {
          add(0, b[j0 + j]);
          i++;
          j++;
        } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) {
          add(-1, a[i0 + i]);
          i++;
        } else {
          add(1, b[j0 + j]);
          j++;
        }
      }
      while (i < n) add(-1, a[i0 + i++]);
      while (j < m) add(1, b[j0 + j++]);
    };

    // Where each paragraph starts in a[i0..i1): a word that ends in a blank
    // line closes one.
    const paraStarts = (list: string[], i0: number, i1: number) => {
      const at = [i0];
      for (let i = i0; i < i1 - 1; i++) if (/\n\s*\n/.test(list[i])) at.push(i + 1);
      return at;
    };

    const range = (i0: number, i1: number, j0: number, j1: number, split: boolean) => {
      while (i0 < i1 && j0 < j1 && x[i0] === y[j0]) {
        add(0, b[j0]);
        i0++;
        j0++;
      }
      let e = i1;
      let f = j1;
      while (e > i0 && f > j0 && x[e - 1] === y[f - 1]) {
        e--;
        f--;
      }
      const n = e - i0;
      const m = f - j0;
      if (!n || !m) whole(i0, e, j0, f);
      else if (n * m <= DIFF_CELLS) table(i0, e, j0, f);
      else if (split) paragraphs(i0, e, j0, f);
      else whole(i0, e, j0, f);
      for (let k = 0; k < i1 - e; k++) add(0, b[f + k]);
    };

    // Paragraphs matched as whole units, then each stretch between two
    // matches marked word by word.
    const paragraphs = (i0: number, i1: number, j0: number, j1: number) => {
      const pa = paraStarts(a, i0, i1);
      const pb = paraStarts(b, j0, j1);
      const keyOf = (list: number[], at: number[], k: number, end: number) =>
        list.slice(at[k], k + 1 < at.length ? at[k + 1] : end).filter((v) => v >= 0).join(",");
      const ka = pa.map((_, k) => keyOf(x, pa, k, i1));
      const kb = pb.map((_, k) => keyOf(y, pb, k, j1));
      const P = ka.length;
      const Q = kb.length;
      const w = Q + 1;
      const len = new Uint16Array((P + 1) * w);
      for (let p = P - 1; p >= 0; p--)
        for (let q = Q - 1; q >= 0; q--)
          len[p * w + q] =
            ka[p] === kb[q] ? len[(p + 1) * w + q + 1] + 1 : Math.max(len[(p + 1) * w + q], len[p * w + q + 1]);
      const startA = (p: number) => (p < P ? pa[p] : i1);
      const startB = (q: number) => (q < Q ? pb[q] : j1);
      let p = 0;
      let q = 0;
      let fromA = i0;
      let fromB = j0;
      while (p < P && q < Q) {
        if (ka[p] === kb[q]) {
          range(fromA, startA(p), fromB, startB(q), false);
          range(startA(p), startA(p + 1), startB(q), startB(q + 1), false);
          p++;
          q++;
          fromA = startA(p);
          fromB = startB(q);
        } else if (len[(p + 1) * w + q] >= len[p * w + q + 1]) p++;
        else q++;
      }
      range(fromA, i1, fromB, j1, false);
    };

    range(0, x.length, 0, y.length, true);
    return out;
  }

  type DiffPart = { how: -1 | 0 | 1; text: string };

  // The two texts each before-and-after was drawn from, kept with the element
  // so the switch can draw it again. Pressing the switch on one redraws all of
  // them. Without this the card you pressed changes and the others stay as
  // they were, which reads as a button that only half worked.
  const diffTexts = new WeakMap<Element, { before: string; after: string; held: string }>();

  // Where a before-and-after can be: the page, and this tab's panel. Lumiverse
  // takes the panel out of the page while the drawer is shut or on another
  // tab, and puts the same panel back when it is opened, so a switch pressed
  // on the page's card in that time has to reach the panel as well.
  function diffScopes(): ParentNode[] {
    const out: ParentNode[] = [document];
    try {
      const root = tab && (tab.root as HTMLElement);
      if (root && !root.isConnected) out.push(root);
    } catch (_) {}
    return out;
  }

  // The words are built again, so the readability pass runs on them again.
  // Without it, a theme color too faint for the card, which the pass had made
  // readable, came back at its own color each time the view was switched.
  function redrawDiffs() {
    for (const scope of diffScopes()) {
      const all = scope.querySelectorAll("[data-arf-diff]");
      for (let i = 0; i < all.length; i++) {
        const wrap = all[i] as HTMLElement;
        const texts = diffTexts.get(wrap);
        if (!texts) continue;
        fillDiff(wrap, texts.before, texts.after, texts.held);
        clearInk(wrap);
        sweepReadable(wrap);
      }
    }
  }

  // One column of the side by side view. The before column keeps what was taken
  // out and leaves out what was put in; the after column does the opposite. Both
  // keep everything that did not change, so each column reads as the whole text
  // it stands for rather than a list of edits.
  function diffColumn(lab: string, whole: string, parts: DiffPart[] | null, keep: -1 | 1): HTMLElement {
    const col = el("div", "arf-sbs-col");
    col.appendChild(el("div", "arf-sbs-lab", lab));
    const well = el("div", "arf-well arf-scroll");
    well.setAttribute("data-arf-side", keep === -1 ? "before" : "after");
    // The heading above it is a line of text beside a box, which says nothing to
    // a screen reader about which box it belongs to. Named here as well, so the
    // column announces itself.
    well.setAttribute("aria-label", lab);
    if (!parts) well.appendChild(el("span", "", whole));
    else
      for (const p of parts) {
        if (p.how === 0) well.appendChild(el("span", "", p.text));
        else if (p.how === keep)
          well.appendChild(el("span", keep === -1 ? "arf-cut" : "arf-add", p.text));
      }
    col.appendChild(well);
    return col;
  }

  // The text as it reads in the chat, with markup tags such as <font> taken
  // out and the words inside them kept. Only a tag shaped like one is taken,
  // so a "<" in a sentence stays. A tag name is read as Lumiverse reads one: a
  // letter, then letters, digits, "_", ":" or "-". Color markup that another extension draws
  // as color is taken out the same way: [color=#hex] and [/color], and an
  // escaped font or span tag that sets a color. Read it in full still shows
  // the text as written.
  function forReading(t: string): string {
    return String(t == null ? "" : t)
      .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi, "")
      .replace(/\[color\s*=\s*["']?#[0-9a-f]{3}(?:[0-9a-f]{3})?["']?\]|\[\/color\]/gi, "")
      .replace(/&lt;(?:font\b(?:(?!&gt;)[^<>\n])*?\bcolor(?:(?!&gt;)[^<>\n])*|span\b(?:(?!&gt;)[^<>\n])*?\bstyle\s*=(?:(?!&gt;)[^<>\n])*?\bcolor\s*:(?:(?!&gt;)[^<>\n])*)&gt;|&lt;\/(?:font|span)\s*&gt;/gi, "");
  }

  // Tracker lines, by TRACKER_SHAPES, each as where its line starts and where
  // the line ends with its line break, and the line's text to match by.
  function trackerLines(text: string): Array<{ from: number; to: number; key: string }> {
    const found: Array<[number, number]> = [];
    for (const shape of TRACKER_SHAPES) {
      const re = new RegExp(shape.source, shape.flags.indexOf("g") >= 0 ? shape.flags : shape.flags + "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        if (!m[0]) {
          re.lastIndex++;
          continue;
        }
        // Out to the whole line, so the line leaves with its line break and
        // no gap is left where it was.
        let from = m.index;
        while (from > 0 && (text[from - 1] === " " || text[from - 1] === "\t")) from--;
        if (from > 0 && text[from - 1] !== "\n") continue;
        let to = m.index + m[0].length;
        while (to < text.length && (text[to] === " " || text[to] === "\t" || text[to] === "\r")) to++;
        if (to < text.length && text[to] !== "\n") continue;
        if (to < text.length) to++;
        found.push([from, to]);
      }
    }
    found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const out: Array<{ from: number; to: number; key: string }> = [];
    for (const [from, to] of found) {
      const last = out[out.length - 1];
      if (last && from < last.to) {
        if (to > last.to) {
          last.to = to;
          last.key = text.slice(last.from, to).trim();
        }
        continue;
      }
      out.push({ from: from, to: to, key: text.slice(from, to).trim() });
    }
    return out;
  }

  // Tracker lines that read the same before and after are taken out of both.
  // The refine model never sees them, so they never change, and What changed
  // is there to show what did. A tracker line that did change stays on both
  // sides, marked.
  function withoutTrackers(before: string, after: string): { before: string; after: string; left: boolean } {
    const a = trackerLines(before);
    const b = trackerLines(after);
    const inA = new Map<string, number>();
    const inB = new Map<string, number>();
    for (const x of a) inA.set(x.key, (inA.get(x.key) || 0) + 1);
    for (const x of b) inB.set(x.key, (inB.get(x.key) || 0) + 1);
    const take = (text: string, lines: Array<{ from: number; to: number; key: string }>, other: Map<string, number>) => {
      const room = new Map(other);
      let out = "";
      let at = 0;
      let gone = 0;
      for (const x of lines) {
        const n = room.get(x.key) || 0;
        if (!n) continue;
        room.set(x.key, n - 1);
        out += text.slice(at, x.from);
        at = x.to;
        gone++;
      }
      return { text: out + text.slice(at), gone: gone };
    };
    const ta = take(before, a, inB);
    const tb = take(after, b, inA);
    if (!ta.gone) return { before: before, after: after, left: false };
    return { before: ta.text, after: tb.text, left: true };
  }

  // Blank lines left where lines were taken out, such as the gap above a
  // tracker and the tags around it, closed to one blank line, and none at the
  // end. Done to both sides alike, so it marks nothing as changed.
  function closeGaps(t: string): string {
    return t.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").replace(/\s+$/, "");
  }

  // The thinking at the front, which the refine held back and put back as it
  // was, is left off both sides. Only when both start with it, so a card from
  // a refine that did change it still shows the change.
  function fillDiff(wrap: HTMLElement, rawBefore: string, rawAfter: string, held: string = "") {
    wrap.innerHTML = "";
    const off = !!held.trim() && rawBefore.indexOf(held) === 0 && rawAfter.indexOf(held) === 0;
    if (off) wrap.appendChild(el("div", "arf-note", "The thinking is left out here. It was not sent to the model and did not change."));
    const kept = withoutTrackers(off ? rawBefore.slice(held.length) : rawBefore, off ? rawAfter.slice(held.length) : rawAfter);
    if (kept.left) {
      const said = el("div", "arf-note", "Tracker lines that did not change are left out here.");
      said.setAttribute("data-arf-trackers-out", "1");
      wrap.appendChild(said);
    }
    const before = kept.left ? closeGaps(forReading(kept.before)) : forReading(kept.before);
    const after = kept.left ? closeGaps(forReading(kept.after)) : forReading(kept.after);
    const side = !!cfg.sideBySide;
    wrap.setAttribute("data-arf-diff-mode", side ? "side" : "inline");
    const a = words(before);
    const b = words(after);
    // Too big to mark word by word without a visible pause. Both are shown
    // whole, which is what this replaced, rather than nothing.
    const big = a.length + b.length > DIFF_MAX;
    const parts = big ? null : diffWords(a, b);

    if (side) {
      const cols = el("div", "arf-sbs");
      cols.appendChild(diffColumn("Before", before, parts, -1));
      cols.appendChild(diffColumn("After", after, parts, 1));
      wrap.appendChild(cols);
      if (big) wrap.appendChild(el("div", "arf-note", "Too long to mark up, so both are shown whole."));
      return;
    }

    const well = el("div", "arf-well arf-scroll");
    wrap.appendChild(well);
    if (!parts) {
      well.appendChild(el("div", "arf-note", "Too long to mark up. Before:"));
      well.appendChild(el("div", "arf-dim", before));
      well.appendChild(el("div", "arf-note", "After:"));
      well.appendChild(el("span", "", after));
      return;
    }
    // Nothing marked means the two are the same, which is worth saying rather
    // than showing an unmarked paragraph that looks like a failed diff.
    if (!parts.some((p) => p.how !== 0)) {
      well.appendChild(el("span", "", after));
      // The words are the same, but the markup around them may not be.
      if (rawBefore !== rawAfter)
        wrap.appendChild(el("div", "arf-note", "The words are the same. Only the markup around them changed, such as a color tag."));
      return;
    }
    for (const p of parts)
      well.appendChild(el("span", p.how === -1 ? "arf-cut" : p.how === 1 ? "arf-add" : "", p.text));
  }

  function diffWell(before: string, after: string, held?: string): HTMLElement {
    const wrap = el("div", "arf-diff");
    wrap.setAttribute("data-arf-diff", "1");
    fillDiff(wrap, before, after, held || "");
    diffTexts.set(wrap, { before: before, after: after, held: held || "" });
    return wrap;
  }

  function switchLabel(): string {
    return cfg.sideBySide ? "Read them together" : "Read them side by side";
  }

  // The button that flips every before-and-after on the screen between the two
  // views. It says what pressing it does rather than which view you are on, so
  // there is nothing to work out before pressing it.
  function diffSwitch(): HTMLButtonElement {
    const b = button(switchLabel(), false);
    b.className = "arf-btn arf-mini2";
    b.setAttribute("data-arf-diff-switch", "1");
    b.addEventListener("click", () => {
      cfg.sideBySide = !cfg.sideBySide;
      persist(true);
      redrawDiffs();
      for (const scope of diffScopes()) {
        const all = scope.querySelectorAll("[data-arf-diff-switch]");
        for (let i = 0; i < all.length; i++) {
          const one = all[i] as HTMLElement;
          one.textContent = switchLabel();
          one.setAttribute("data-arf-btn", switchLabel());
        }
      }
    });
    return b;
  }

  // The line above a before-and-after, with the switch on the end of it. The
  // switch lives beside what it changes rather than in the settings, since the
  // moment you want the other view is the moment you are looking at this one.
  function changedHead(label: string): HTMLElement {
    const row = el("div", "arf-between");
    row.appendChild(el("span", "arf-note arf-grow", label));
    row.appendChild(diffSwitch());
    return row;
  }

  // The same card a reply's refine gets, for the one you asked for on your own
  // draft. It is not in undoable with the replies, since a draft has no message
  // to be keyed by, so it is drawn from its own record and the tab would
  // otherwise have shown nothing at all for it.
  function buildLastDraft(one: { before: string; after: string; at: number }): HTMLElement {
    const wrap = card(
      "Your draft, refined",
      "Only while the box still holds it. Type over it and there is nothing to put back.",
      new Date(one.at).toTimeString().slice(0, 5),
    );
    wrap.setAttribute("data-arf-draft-undo", "1");
    wrap.appendChild(changedHead("What changed"));
    wrap.appendChild(diffWell(one.before, one.after));
    const row = el("div", "arf-row");
    const back = button("Put it back", false);
    back.addEventListener("click", () => putDraftBack());
    const seen = button("Dismiss", false);
    seen.addEventListener("click", () => {
      leaveThen(onTab("[data-arf-draft-undo]"));
      lastDraft = null;
      unwatchDraft();
      paintFloat();
      paint();
    });
    const big = button("Read it in full", false);
    big.addEventListener("click", () =>
      openBig(
        "Both versions",
        "As you wrote it\n\n" + one.before + "\n\n---\n\nAfter the refine\n\n" + one.after,
      ),
    );
    row.appendChild(back);
    row.appendChild(seen);
    row.appendChild(big);
    wrap.appendChild(row);
    return wrap;
  }

  // ---- putting back one change ----
  // The refine split into its changes, so each can go back on its own and
  // leave the rest. A change is one run of words taken out, put in, or both,
  // with unchanged words either side of it. Worked out from the text as it is
  // saved, markup and all, so the text written back is exact. The view above
  // it marks the words as they read in the chat.
  //
  // texts[i] is the whole message with change i undone and every other change
  // kept. Words that did not change are taken from the rewrite.
  type Change = { cut: string; add: string };
  function changesOf(one: { before: string; after: string; held?: string }): { list: Change[]; texts: string[] } | null {
    const held = String(one.held || "");
    const head = held.trim() && one.before.indexOf(held) === 0 && one.after.indexOf(held) === 0 ? held : "";
    const a = words(one.before.slice(head.length));
    const b = words(one.after.slice(head.length));
    if (a.length + b.length > DIFF_MAX) return null;
    const parts = diffWords(a, b);
    const hunkOf: number[] = [];
    const list: Change[] = [];
    let open = false;
    for (const p of parts) {
      if (p.how === 0 && p.text.trim()) {
        open = false;
        hunkOf.push(-1);
        continue;
      }
      // A run of spaces alone between two changes does not part them.
      if (p.how === 0) {
        hunkOf.push(open ? list.length - 1 : -1);
        continue;
      }
      if (!open) {
        list.push({ cut: "", add: "" });
        open = true;
      }
      const h = list.length - 1;
      hunkOf.push(h);
      if (p.how === -1) list[h].cut += p.text;
      else list[h].add += p.text;
    }
    const texts = list.map(
      (_, h) =>
        head +
        parts
          .map((p, i) => (p.how === 0 ? p.text : hunkOf[i] === h ? (p.how === -1 ? p.text : "") : p.how === 1 ? p.text : ""))
          .join(""),
    );
    return { list: list, texts: texts };
  }

  // The longest change shown in full in the list. A longer one is cut short
  // with "...", and Read it in full shows it.
  const CHANGE_SHOWN = 160;
  const CHANGES_SHOWN = 40;
  const clip = (t: string) => {
    const one = t.replace(/\s+/g, " ").trim();
    return one.length > CHANGE_SHOWN ? one.slice(0, CHANGE_SHOWN).trim() + "..." : one;
  };
  // A change put back and not yet answered, by message, so a second press
  // waits for the first.
  const partAsked = new Map<string, { chatId: any; messageId: any; at: number }>();

  // The fold under a before and after with each change and a Put this back
  // beside it. Null with fewer than two changes, where it would be the same
  // as Put it back.
  function changeFold(one: Undo): HTMLElement | null {
    const found = changesOf(one);
    if (!found || found.list.length < 2) return null;
    const f = fold("Put back one change at a time", (body) => {
      body.appendChild(note("Each change can go back on its own. The rest of the refine stays."));
      const shown = Math.min(found.list.length, CHANGES_SHOWN);
      for (let h = 0; h < shown; h++) {
        const c = found.list[h];
        const row = el("div", "arf-change");
        row.setAttribute("data-arf-change", String(h));
        const well = el("div", "arf-well arf-change-text");
        const cut = forReading(c.cut).trim() ? forReading(c.cut) : c.cut;
        const add = forReading(c.add).trim() ? forReading(c.add) : c.add;
        if (cut.trim()) well.appendChild(el("span", "arf-cut", clip(cut)));
        if (cut.trim() && add.trim()) well.appendChild(el("span", "", " "));
        if (add.trim()) well.appendChild(el("span", "arf-add", clip(add)));
        if (!cut.trim() && !add.trim()) well.appendChild(el("span", "arf-note", "A change to the spacing."));
        row.appendChild(well);
        const back = button("Put this back", false);
        back.className = "arf-btn arf-mini2";
        back.setAttribute("data-arf-change-back", String(h));
        back.setAttribute("aria-label", "Put this change back: " + clip(cut || add));
        back.addEventListener("click", () => askUndoPart(one, found.texts[h]));
        row.appendChild(back);
        body.appendChild(row);
      }
      if (found.list.length > shown)
        body.appendChild(note("The first " + shown + " of " + found.list.length + " changes are listed."));
    });
    f.setAttribute("data-arf-changes", String(found.list.length));
    return f;
  }

  function askUndoPart(one: Undo, text: string) {
    const k = undoKey(one.chatId, one.messageId);
    const waiting = partAsked.get(k);
    // A press while the one before is still on its way waits for it, since
    // it was worked out from the text that is about to change.
    if (waiting && Date.now() - waiting.at < 20000) return;
    // Every change put back is the whole message as it was.
    if (text === one.before) {
      askUndo(one.chatId, one.messageId);
      return;
    }
    const id = newId();
    partAsked.set(k, { chatId: one.chatId, messageId: one.messageId, at: Date.now() });
    send({ type: "undo_part", requestId: id, chatId: one.chatId, messageId: one.messageId, expect: one.after, text: text });
  }

  function buildUndoRow(one: Undo): HTMLElement {
    const box = el("div", "arf-col");
    // What made it and whose message it was, the same as on the card.
    if (one.what) {
      box.appendChild(el("div", "arf-lab", wroteTitle(one.what)));
      const parts = wrotePills(wroteParts(one.what));
      if (parts) box.appendChild(parts);
    }
    box.appendChild(changedHead("What changed"));
    box.appendChild(diffWell(one.before, one.after, one.held));
    const parts = changeFold(one);
    if (parts) box.appendChild(parts);
    const row = el("div", "arf-row");
    const back = button("Put it back", false);
    back.setAttribute("data-arf-undo", "back");
    back.addEventListener("click", () => {
      askUndo(one.chatId, one.messageId);
    });
    const seen = button("Dismiss", false);
    seen.setAttribute("data-arf-undo", "dismiss");
    seen.addEventListener("click", () => {
      const k = undoKey(one.chatId, one.messageId);
      leaveThen(onTab('[data-arf-undo-row="' + k + '"]'));
      undoable.delete(k);
      forgetUndo([one]);
      if (!undoHere().length) setBadge(null);
      paint();
    });
    // The before and after at the size of the screen.
    const big = button("Expand", false);
    big.setAttribute("aria-label", "Read this refine at full size");
    big.setAttribute("data-arf-btn", "Expand");
    big.setAttribute("data-arf-expand-refine", "1");
    big.addEventListener("click", () => {
      openDiffBig(
        "The refine at " + new Date(one.at).toTimeString().slice(0, 5),
        one.before,
        one.after,
        one.held,
      );
    });
    row.appendChild(back);
    row.appendChild(seen);
    row.appendChild(big);
    box.appendChild(row);
    return box;
  }


  // ---- the card that comes up on the page ----
  // A refine changes writing you were reading, and the panel is behind a tab.
  // Somebody who has not opened that tab had no way to see what changed and no
  // way back, other than a floating button that had turned into an undo
  // button without saying so. This puts the before, the after and the way back
  // in front of them, on the page, where the change happened.
  let popEl: any = null;
  let popShade: any = null;
  // The element the working is written into while it is being written.
  let popKey = "";

  // Every undo goes through here, and every one is written down against its
  // request. Reading the message out of the answer alone is not enough, since
  // an answer that does not name one leaves the panel's delete skipped: the
  // reply comes back restored while the panel goes on offering to restore it.
  const undoAsked = new Map<string, { chatId: any; messageId: any }>();
  function askUndo(chatId: any, messageId: any) {
    const id = newId();
    undoAsked.set(id, { chatId: chatId, messageId: messageId });
    // Bounded: an answer that never comes must not pile up for the session.
    while (undoAsked.size > 20) undoAsked.delete(undoAsked.keys().next().value as string);
    send({ type: "undo_refine", requestId: id, chatId: chatId, messageId: messageId });
  }

  // Takes a card or a dim off the page, fading it out first unless motion is
  // off or `now` is set. The timer removes it even if the fade never reports
  // its end, such as in a tab in the background.
  function leave(node: any, now?: boolean) {
    if (!node) return;
    const go = () => {
      try {
        node.remove();
      } catch (_) {}
    };
    if (now || noMotion() || !node.classList) return go();
    try {
      node.classList.add("arf-leaving");
      node.setAttribute("aria-hidden", "true");
      // What marks it as the open card or its dim comes off now, so nothing
      // that looks for the open card finds the one on its way out.
      node.removeAttribute("data-arf-pop");
      node.removeAttribute("data-arf-shade");
      node.addEventListener("animationend", (e: any) => {
        if (e && e.target === node) go();
      });
      setTimeout(go, 320);
    } catch (_) {
      go();
    }
  }

  function dropPopAt(now: boolean) {
    leave(popEl, now);
    leave(popShade, now);
    popEl = null;
    popShade = null;
    popKey = "";
  }
  // Also handed to click listeners, which pass an event, so it takes nothing.
  function dropPop() {
    dropPopAt(false);
  }
  disposers.push(() => dropPopAt(true));

  // The card is pinned to the bottom of the screen, so a card that gets shorter
  // moves its top edge down by the difference, all at once. Held at the height
  // it had and let down to the one it wants, so the edge travels instead.
  // Which run of this is the current one. Two refines close together resize the
  // same card twice, and the first run's fallback timer coming due in the middle
  // of the second would hand the card its own height back mid-travel, which is
  // the jump this exists to avoid.
  let settleTick = 0;

  function settleHeight(box: any, was: number) {
    try {
      if (!(was > 0) || !box || !box.style || noMotion()) return;
      const now = cssHeight(box);
      if (!(now > 0) || Math.abs(now - was) < 2) return;
      const mine = ++settleTick;
      box.style.height = was + "px";
      box.style.overflow = "hidden";
      // Read the layout between the two, or the browser sees one value being
      // set and nothing to travel between.
      void box.offsetWidth;
      box.style.transition = "height var(--lumiverse-transition-fast,180ms) ease-out";
      box.style.height = now + "px";
      const done = (e?: any) => {
        if (e && e.target !== box) return;
        if (mine !== settleTick) return;
        box.style.height = "";
        box.style.overflow = "";
        box.style.transition = "";
        try {
          box.removeEventListener("transitionend", done);
        } catch (_) {}
      };
      box.addEventListener("transitionend", done);
      // A transition that never runs, on a page that will not animate, must
      // still give the card its own height back.
      setTimeout(() => done(), 500);
    } catch (_) {}
  }

  // The other direction. Something arriving takes its full height in one frame
  // and pushes everything below it down by that much, which reads as the panel
  // losing its place under whatever you were reading. This opens its space
  // smoothly instead, so what is below moves down with it. The row fades in a
  // moment after its space starts to open, and slides 4px down into place.
  //
  // fromHidden is a box that was not on the panel, which opens from nothing.
  // Otherwise the box is part way through closing, and turns round from the
  // height it has reached.
  function unfold(node: any, fromHidden: boolean) {
    try {
      if (!node || !node.style || typeof node.getBoundingClientRect !== "function") return;
      const fromH = fromHidden ? 0 : cssHeight(node);
      const fromO = fromHidden ? 0 : parseFloat(getComputedStyle(node).opacity) || 0;
      // A close still running is dropped, and its hand-over with it.
      node._arfFold = null;
      clearFold(node);
      if (noMotion()) return;
      const cs = getComputedStyle(node);
      const tall = cssHeight(node);
      if (!(tall > 0)) return;
      const pads = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"];
      const want: Record<string, string> = {};
      let edges = 0;
      for (const k of pads) {
        want[k] = (cs as any)[k];
        edges += parseFloat(want[k]) || 0;
      }
      // Height is written as the box-sizing reads it. A content-box row
      // counts its padding and edge outside its height.
      const goal = cs.boxSizing === "border-box" ? tall : Math.max(0, tall - edges);
      // Read now. cs is live, and once the margin below is set it reads back
      // that value instead, which held the gap shut until the end and then
      // opened it in one step.
      const margin = cs.marginBottom;
      const marginTop = cs.marginTop;
      let gap = 0;
      try {
        const owner = node.parentElement;
        const how = owner ? getComputedStyle(owner) : null;
        if (how) gap = parseFloat(how.rowGap || how.gap || "0") || 0;
      } catch (_) {}
      holdOwnStyle(node);
      node.style.transition = "none";
      node.style.overflow = "hidden";
      // Held at the height it is given. In a box that scrolls, a flex item
      // with its overflow hidden may be shrunk to nothing, and it was: the
      // height moved where it could not be seen, and the box opened in one
      // step at the end.
      node.style.flexShrink = "0";
      // A button keeps a minimum height for a finger, and that minimum would
      // hold it at full size while its height opened from nothing.
      node.style.minHeight = "0px";
      node.setAttribute("data-arf-folding", "1");
      node.style.height = fromH + "px";
      node.style.opacity = String(fromO);
      if (fromHidden) {
        // The gap its parent puts under it, and its own padding and edge,
        // open with it, or they arrive in one step at the start.
        node.style.marginBottom = gap > 0 ? -gap + "px" : "0px";
        // A margin above it, such as a button's in a grid, opens with it too.
        node.style.marginTop = "0px";
        for (const k of pads) node.style[k] = "0px";
        node.style.transform = "translateY(-4px)";
      }
      void node.offsetWidth;
      // The curve the pop-up card uses: it moves on the first frame and lands
      // softly.
      const ease = "240ms cubic-bezier(.2,.8,.28,1)";
      node.style.transition =
        "height " + ease + ",margin-bottom " + ease + ",margin-top " + ease + ",padding-top " + ease + ",padding-bottom " + ease +
        ",border-top-width " + ease + ",border-bottom-width " + ease + ",transform " + ease +
        ",opacity 200ms ease-out 60ms";
      node.style.height = goal + "px";
      node.style.marginBottom = margin;
      node.style.marginTop = marginTop;
      for (const k of pads) node.style[k] = want[k];
      node.style.opacity = "1";
      node.style.transform = "none";
      const token = {};
      node._arfUnfold = token;
      const done = (e?: any) => {
        if (e && (e.target !== node || e.propertyName !== "height")) return;
        try {
          node.removeEventListener("transitionend", done);
        } catch (_) {}
        // A close started since then owns the styles now.
        if (node._arfUnfold !== token) return;
        node._arfUnfold = null;
        // Its own height back, or a block that grows as you type into it would
        // be held at whatever it measured on arrival.
        clearFold(node);
      };
      node.addEventListener("transitionend", done);
      setTimeout(() => done(), 500);
    } catch (_) {}
  }

  // A box's height in its own CSS pixels. getBoundingClientRect gives screen
  // pixels, and Lumiverse applies its UI Scale as a zoom, so the two differ.
  // A height read in screen pixels and written back as CSS pixels opened a
  // row too tall or too short, and it jumped to its real height at the end.
  // The scale comes from zoomOf.
  function cssHeight(node: any): number {
    const r = node.getBoundingClientRect();
    return r.height / zoomOf(node, r);
  }

  // What a fold or an open writes to a box.
  const FOLD_STYLES = ["height", "opacity", "overflow", "transition", "marginBottom", "marginTop", "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth", "transform", "flexShrink", "minHeight"];
  // A box can set some of these itself, such as a margin above it. They are
  // read before a fold or an open first writes over them, and put back when
  // it ends. Without that, the box loses them at the end and moves in one step.
  function holdOwnStyle(node: any) {
    try {
      if (node._ownStyle) return;
      const own: Record<string, string> = {};
      for (const k of FOLD_STYLES) own[k] = node.style[k] || "";
      node._ownStyle = own;
    } catch (_) {}
  }

  // Everything a fold or an open sets, taken back off, with the box's own
  // styles put back. Called at the end of one, and by anything that wants the
  // fold dropped rather than waited out: a row switched back on mid-close
  // would otherwise sit at no height until a travel it no longer needs
  // finished. With no fold running there is nothing of the fold's to take off,
  // and the box's own styles are left as they are.
  function clearFold(node: any) {
    try {
      const own = node._ownStyle;
      if (own) for (const k of FOLD_STYLES) node.style[k] = own[k] || "";
      node._ownStyle = null;
      if (node.removeAttribute) node.removeAttribute("data-arf-folding");
    } catch (_) {}
  }

  // A box let down to nothing and then handed over. done runs once, whether the
  // travel finished, was cut short by a second one, or never started because the
  // reader asked for no movement.
  // Anything taken off the panel leaves through here: it fades, slides 4px
  // and its space closes over several frames, so what is under it moves up
  // with it. With Reduce motion it goes at once. done runs once, after every
  // node has gone, and at once when there is nothing on screen to move.
  //
  // What the press does is done by the caller at once, after this starts:
  // telling the backend, clearing, answering. Only the drawing waits. A paint
  // asked for meanwhile runs once the last leave has ended, unless something
  // new has to be shown, which paintNow draws at once.
  function leaveThen(nodes: any, done?: () => void) {
    const list = (Array.isArray(nodes) ? nodes : [nodes]).filter((n: any) => n && n.isConnected);
    if (!list.length) {
      if (done) done();
      return;
    }
    let left = list.length;
    const gen = leaveGen;
    leaving++;
    for (const n of list)
      foldAway(n, () => {
        left--;
        if (left > 0) return;
        if (done) done();
        // Cut short by paintNow, which has drawn the panel already.
        if (gen !== leaveGen) return;
        leaving--;
        if (leaving === 0 && paintOwed) {
          paintOwed = false;
          paint();
        }
      });
  }
  // A paint that cannot wait for a leave to end: something new to show, or a
  // tab the reader pressed. Any leave still running is cut short.
  function paintNow(was?: Map<string, boolean>) {
    if (leaving > 0) {
      leaveGen++;
      leaving = 0;
      paintOwed = false;
    }
    paint(was);
  }

  // A row on the tab found by its mark, or null.
  const onTab = (sel: string): HTMLElement | null =>
    tab && tab.root ? ((tab.root as HTMLElement).querySelector(sel) as HTMLElement | null) : null;
  const allOnTab = (sel: string): HTMLElement[] =>
    tab && tab.root ? (Array.from((tab.root as HTMLElement).querySelectorAll(sel)) as HTMLElement[]) : [];

  function foldAway(node: any, done: () => void) {
    let ran = false;
    const token = {};
    node._arfFold = token;
    const finish = () => {
      if (ran) return;
      ran = true;
      // An open started since then owns the styles now, and the box is
      // wanted after all.
      if (node._arfFold !== token) return;
      node._arfFold = null;
      clearFold(node);
      done();
    };
    try {
      const still = noMotion();
      const tall = node && node.getBoundingClientRect ? cssHeight(node) : 0;
      if (still || !(tall > 0) || !node.style) {
        finish();
        return;
      }
      // The gap its parent puts under it, which is not the block's to shrink: a
      // box at no height with its padding and edge gone was still a gap tall,
      // and that last stretch went in one step at the end of the travel. Taken
      // off as a negative margin, which cancels it.
      let gap = 0;
      try {
        const owner = node.parentElement;
        const how = owner ? getComputedStyle(owner) : null;
        if (how) gap = parseFloat(how.rowGap || how.gap || "0") || 0;
      } catch (_) {}
      // An open still running stops where it is, and this closes from there.
      node._arfUnfold = null;
      const was = getComputedStyle(node).opacity;
      holdOwnStyle(node);
      node.style.transition = "none";
      node.style.flexShrink = "0";
      // Written as the box-sizing reads it. A content-box box counts its
      // padding and edge outside its height, so they come off first, or it
      // grew by them before it started to close.
      const how = getComputedStyle(node);
      const edges =
        how.boxSizing === "border-box"
          ? 0
          : ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce(
              (sum, k) => sum + (parseFloat((how as any)[k]) || 0),
              0,
            );
      node.style.height = Math.max(0, tall - edges) + "px";
      // The same minimum would hold a button at full size while its height
      // closed, and it would then go in one step at the end.
      node.style.minHeight = "0px";
      node.setAttribute("data-arf-folding", "1");
      node.style.overflow = "hidden";
      node.style.opacity = was;
      // Read the layout between the two, or the browser sees one value being set
      // and nothing to travel between.
      void node.offsetWidth;
      // Ease-out, so it moves on the first frame and lands softly. At 45 frames
      // a second each frame takes 16%, 15%, 14% and so on of the travel, and no
      // step is much bigger than the one before it.
      //
      // A curve that also eases in holds still for its first few frames and
      // then covers a quarter of the travel in one. On a phone that reads as
      // the row sticking and then jumping shut. Longer than the panel's other
      // movements because this one carries the page with it, and the same
      // distance over more frames is a smaller step in each.
      //
      // The words fade and slide 4px up over the same time as the space
      // closes, so they are seen until the end. A fade that ends first leaves
      // a tall fold as an empty gap that is still closing, which reads as the
      // fold being cut off partway.
      const ease = "220ms ease-out";
      node.style.transition =
        "height " + ease + ",margin-bottom " + ease + ",margin-top " + ease +
        ",padding-top " + ease + ",padding-bottom " + ease +
        ",border-top-width " + ease + ",border-bottom-width " + ease +
        ",opacity " + ease + ",transform " + ease;
      node.style.height = "0px";
      node.style.opacity = "0";
      node.style.transform = "translateY(-4px)";
      // The gap under it closes too, or the last few pixels go all at once.
      node.style.marginBottom = gap > 0 ? -gap + "px" : "0px";
      // And a margin above it, such as a button's in a grid.
      node.style.marginTop = "0px";
      // And its own padding and edge. A height of nothing still leaves those
      // standing, so a block let down to zero was thirty pixels tall and the
      // last thirty went in one frame at the end of the travel.
      node.style.paddingTop = "0px";
      node.style.paddingBottom = "0px";
      node.style.borderTopWidth = "0px";
      node.style.borderBottomWidth = "0px";
      // The height is the last to finish. The fade ends first and is not the
      // end of the fold.
      const end = (e?: any) => {
        if (e && (e.target !== node || e.propertyName !== "height")) return;
        try {
          node.removeEventListener("transitionend", end);
        } catch (_) {}
        finish();
      };
      node.addEventListener("transitionend", end);
      // A transition that never runs, on a page that will not animate, must
      // still hand the block over.
      setTimeout(finish, 600);
    } catch (_) {
      finish();
    }
  }

  // Anything that throws writing away asks first, in the host's own dialog, the
  // same one the reset uses and the same one Auto Retry uses for its presets.
  //
  // A host without that dialog is not a reason to delete on one tap, so the
  // button arms itself instead and says so. Keyed per button, because two
  // Deletes on the same tab each delete their own thing and arming one must not
  // arm the other. The arming lapses, or a second press somewhere else would
  // land on a button that had been waiting since yesterday.
  // The host's own dialog, with the reader's place in the panel held across it.
  // Yes and no come back as true and false; null means there was no dialog to
  // ask in, which is a different answer and has its own way out below.
  //
  // A dialog stops the page behind it scrolling, and the way that is done is to
  // stop the page scrolling at all, which sets its scroll to nought. Letting go
  // afterwards does not put it back, because by then nothing is left saying
  // where it was. So on a build where the page is what scrolls, and that is the
  // phone, pressing Delete threw the panel from wherever you were reading to the
  // top before the dialog had finished opening, and the deletion then landed
  // somewhere else again. Measured at thirteen hundred pixels on a full-length
  // prompt.
  // Whether the page itself can scroll, which is what decides what a dialog
  // costs.
  //
  // A dialog stops the page behind it scrolling, and the way that is done is to
  // stop the page scrolling at all, which sets its scroll to nought and loses
  // where the reader was. A panel in a scroll box of its own never notices; one
  // the page carries is thrown to the top the moment the question appears and
  // thrown back when it is answered. Measured at fourteen hundred pixels each
  // way on a full-length prompt.
  //
  // Asked of the page rather than by hunting up the panel's ancestors for a
  // scroll box. Which of them is the scroller is a judgment about somebody
  // else's layout and it came out wrong on the first build it met; whether the
  // page has a scroll to lose is the thing that actually decides the cost, and
  // it is one measurement.
  function pageScrolls(): boolean {
    try {
      const page: any = document.scrollingElement || document.documentElement;
      return !!page && page.scrollHeight > page.clientHeight + 4;
    } catch (_) {
      return false;
    }
  }

  // What a question is, which sets how Lumiverse draws it: danger for one that
  // deletes or loses something, warning for a caution that loses nothing, such
  // as a change with a cost, and default for a plain question. Auto Retry picks
  // the same way.
  type AskKind = "danger" | "warning" | "default";
  // The notification the in-panel ask uses, in the same color as the dialog.
  const ASK_NOTE: Record<AskKind, "error" | "warning" | "info"> = { danger: "error", warning: "warning", default: "info" };
  async function askHost(spec: {
    title: string;
    message: string;
    confirmLabel: string;
    variant: AskKind;
  }): Promise<boolean | null> {
    if (!(ctx && ctx.ui && typeof ctx.ui.showConfirm === "function")) return null;
    // Asked in the panel instead where the dialog would cost the reader their
    // place. The question is worth asking either way; throwing somebody to the
    // top of a long prompt and back to ask it is not worth the nicer box.
    if (pageScrolls()) return null;
    const held = scrollers(tab && tab.root);
    let answer: any;
    try {
      answer = await ctx.ui.showConfirm({
        title: spec.title,
        message: spec.message,
        variant: spec.variant,
        confirmLabel: spec.confirmLabel,
      });
    } catch (_) {
      return null;
    }
    // Before anything is thrown away, so the repaint that follows works out
    // where you were from the right place. Twice more over the next two frames,
    // since the dialog's hold on the page can outlast its answer.
    //
    // Those two stand down the moment the panel is rebuilt. What is held here
    // is where the reader was in the panel as it stood before the dialog, and
    // the answer to this question is usually something that changes the panel's
    // height, such as deleting a block or putting a preset back. A rebuild works out where to
    // put the reader from what is on screen after it, and writing a number from
    // before it over that, a frame later, is the jump this was meant to stop.
    const before = paints;
    putBack(held);
    try {
      requestAnimationFrame(() => {
        if (paints !== before) return;
        putBack(held);
        requestAnimationFrame(() => {
          if (paints !== before) return;
          putBack(held);
        });
      });
    } catch (_) {}
    return !!(answer && answer.confirmed);
  }

  const ARM_MS = 4000;
  const armedFor = new Map<string, any>();
  disposers.push(() => {
    armedFor.forEach((t) => {
      try {
        clearTimeout(t);
      } catch (_) {}
    });
    armedFor.clear();
  });
  // What a confirmed press does. A throw from it would go nowhere, since the
  // press has already been answered, so it is caught here and said.
  function doConfirmed(go: () => void) {
    try {
      go();
    } catch (e: any) {
      log("problem", "that did not work: " + ((e && e.message) || String(e)));
      toast("That did not work. The Log says why.", true, "warning");
    }
  }
  async function askFirst(
    key: string,
    spec: { title: string; message: string; confirmLabel: string; variant: AskKind },
    armSays: string,
    go: () => void,
  ) {
    const said = await askHost(spec);
    if (said !== null) {
      if (said) doConfirmed(go);
      return;
    }
    const waiting = armedFor.get(key);
    if (waiting) {
      clearTimeout(waiting);
      armedFor.delete(key);
      doConfirmed(go);
      return;
    }
    toast(armSays, true, ASK_NOTE[spec.variant]);
    armedFor.set(
      key,
      setTimeout(() => armedFor.delete(key), ARM_MS),
    );
  }

  function showPop(one: Undo, quiet?: boolean) {
    showCard({
      quiet: quiet,
      key: undoKey(one.chatId, one.messageId),
      title: wroteTitle(one.what),
      parts: wroteParts(one.what),
      before: one.before,
      after: one.after,
      held: one.held,
      back: () => askUndo(one.chatId, one.messageId),
      undo: one,
    });
  }

  // The labels for the parts that changed the text, in a row that wraps, or
  // null when there are none.
  function wrotePills(parts?: string[]): HTMLElement | null {
    if (!parts || !parts.length) return null;
    const row = el("div", "arf-parts");
    row.setAttribute("data-arf-parts", parts.join(","));
    for (const p of parts) row.appendChild(el("span", "arf-pill", p));
    return row;
  }

  // The same card for the draft in the input box. It is the same event from the
  // reader's side, a piece of their writing replaced by a rewrite, so it is the
  // same card: what changed, marked, with a way back on it. Putting this one
  // back is writing the old text into the box rather than asking the backend,
  // since the draft was never saved anywhere for the backend to hold.
  function showDraftPop(before: string, after: string) {
    showCard({
      key: "draft:" + Date.now(),
      title: "Your draft, refined",
      parts: ["Prompt"],
      before: before,
      after: after,
      // The same way back the widget uses, so putting it back from the card
      // also takes the arrow off the button. Two of these drifted apart is how
      // a button ends up offering to undo something already undone.
      back: putDraftBack,
    });
  }

  // A button on the card: what it says, the mark a check finds it by, and
  // what it does before the card closes.
  type CardButton = { label: string; mark: string; act: () => void };

  // Set while Pick it for me waits for a press. A card that comes up then, such
  // as a refine finishing, would put its dim over the page, and the press
  // meant for the box or button would land on the dim and close the card. It
  // waits in heldCard and comes up once the picker is done.
  let pickingNow = false;
  let heldCard: any = null;

  function showCard(spec: {
    key: string;
    title: string;
    // A label for each part that changed the text, under the title.
    parts?: string[];
    before: string;
    after: string;
    held?: string;
    back?: () => void;
    // The two buttons, the first drawn filled. A finished refine has Keep it
    // and Put it back. The question before a refine is saved brings its own.
    first?: CardButton;
    second?: CardButton;
    // Shown even with Show the before and after on screen off. The question
    // before a refine is saved is a question, so it is always asked.
    always?: boolean;
    // The refine this card is about, when it can be put back one change at
    // a time.
    undo?: Undo;
    // Filled in again after a change was put back, so the glow for a new
    // refine does not run.
    quiet?: boolean;
  }) {
    if (!cfg.popup && !spec.always) return;
    if (pickingNow) {
      heldCard = spec;
      return;
    }
    try {
      if (typeof document === "undefined" || !document.body) return;
      const key = spec.key;
      // The same refine twice is one card. A repaint or a second message about
      // a refine already on screen must not stack another one on top of it.
      // The working card is not the same refine and is always replaced.
      if (popEl && popKey === key) return;
      // Whatever card is up is this card, filled in rather than taken down and
      // put back up. The automatic pass lands one refine after another, and
      // both cards are pinned to the bottom of the screen at different heights:
      // the working one runs to about 370 pixels and this one to about 220.
      // Swapping the elements would make the tall one vanish and a shorter one
      // appear a hundred and fifty pixels lower, which reads as a second card
      // coming out from under the first. Keeping the box and the dim makes it
      // one card whose contents changed.
      const held: any = popEl;
      if (!held) dropPop();
      popKey = key;
      if (!held) {
        const shade = document.createElement("div");
        shade.className = "arf-shade";
        shade.setAttribute("data-arf-shade", "1");
        // A tap on the dim is the same as closing it, the way every sheet
        // works.
        shade.addEventListener("click", dropPop);
        document.body.appendChild(shade);
        popShade = shade;
      }

      const box = held || document.createElement("div");
      const wasTall = held ? cssHeight(held) : 0;
      if (held) box.innerHTML = "";
      box.className = "arf-pop arf";
      box.setAttribute("data-arf-pop", "1");
      box.setAttribute("role", "status");

      const top = el("div", "arf-between");
      top.appendChild(el("span", "arf-h", spec.title));
      const shut = document.createElement("button");
      shut.type = "button";
      shut.className = "arf-x";
      shut.setAttribute("aria-label", "Close");
      shut.textContent = "×";
      shut.addEventListener("click", dropPop);
      top.appendChild(shut);
      box.appendChild(top);
      const parts = wrotePills(spec.parts);
      if (parts) box.appendChild(parts);

      const body = el("div", "arf-pop-body");
      body.appendChild(changedHead("What changed"));
      body.appendChild(diffWell(spec.before, spec.after, spec.held));
      const one = spec.undo ? changeFold(spec.undo) : null;
      if (one) body.appendChild(one);
      // This card lands on top of the one that was showing the model's working,
      // which is a second of reading for something worth more than that. Said
      // rather than left to be missed twice.
      if (keptNotes)
        body.appendChild(el("div", "arf-note", "Its notes are on the Log tab, under What the model said outside the rewrite."));
      box.appendChild(body);

      const row = el("div", "arf-row arf-pop-row");
      // Keeping is not the same as forgetting: the refine stays in the Log,
      // where it can still be put back later. Keep it only closes the card.
      const first = spec.first || { label: "Keep it", mark: "data-arf-pop-keep", act: () => {} };
      const second = spec.second || { label: "Put it back", mark: "data-arf-pop-undo", act: () => spec.back && spec.back() };
      const keep = button(first.label, true);
      keep.setAttribute(first.mark, "1");
      keep.addEventListener("click", () => {
        first.act();
        dropPop();
      });
      const back = button(second.label, false);
      back.setAttribute(second.mark, "1");
      back.addEventListener("click", () => {
        second.act();
        dropPop();
      });
      row.appendChild(keep);
      row.appendChild(back);
      box.appendChild(row);

      if (!held) document.body.appendChild(box);
      else settleHeight(box, wasTall);
      popEl = box;
      // The glow, again for each refine that lands on a card already up.
      // Reading the layout between taking the class off and putting it back is
      // what makes the browser start it over.
      if (!noMotion() && !spec.quiet) {
        box.classList.remove("arf-glow");
        void box.offsetWidth;
        box.classList.add("arf-glow");
      }
      // Painted a frame later, once it is in the page and has a color behind
      // it to measure against, the same as the panel.
      try {
        requestAnimationFrame(() => {
          setScheme(box);
          sweepReadable(box);
        });
      } catch (_) {}
    } catch (_) {
      // A host that will not take an element is not a reason to lose the
      // refine: it is still in the Log, and the tab's badge still counts it.
      popEl = null;
      popKey = "";
    }
  }

  // The free scan: what it found, and which ask it belongs to.

  // No switch carries a list of what hangs off it. Every row is built whether
  // or not its switch is on, hidden when it is off, and a switch re-reads all
  // of them; the rebuild that catches up the rest of the card is behind
  // settle() above.
  //
  // A list is the thing to avoid here. Kept by hand it goes stale, and derived
  // from the field arrays it misses every row written inline in a card, which
  // leaves a row sitting under a switch that is off, offering a setting that
  // cannot do anything until you leave the tab and come back.

  // Whether the setting a row or an option needs holds what it asks for.
  function optionShows(needs: { key: string; is?: any; test?: (c: any) => boolean }): boolean {
    if (typeof needs.test === "function") return needs.test(cfg);
    const held = cfg[needs.key];
    const is = needs.is;
    return is === undefined ? !!held : Array.isArray(is) ? is.indexOf(held) >= 0 : held === is;
  }

  // Whether a row has anything to do where it sits.
  // A row also waits on whatever the row it hangs off waits on. What it
  // compares hangs off Also compare with the reply before it, and that hangs
  // off two models: checking only the switch left the box on screen with one
  // model, for anybody who had once switched it on.
  function fieldShows(f: Field, depth?: number): boolean {
    if (f.also && !optionShows(f.also)) return false;
    if (f.when && !f.when(cfg)) return false;
    if (!f.needs) return true;
    if (!optionShows(f.needs)) return false;
    const parent = FIELD_BY_KEY[f.needs.key];
    return !parent || (depth || 0) > 8 || fieldShows(parent, (depth || 0) + 1);
  }

  function fieldRow(f: Field): HTMLElement {
    // A row that says what it hangs off does not get drawn when that thing is
    // off, whoever asked for it. The lists filtered on the way in and the rows
    // written straight into a card did not, so Show me the words as they arrive
    // sat under Watch the rewrite arrive with the switch above it off, offering
    // a setting that could not do anything. Deciding it here means a row cannot
    // be added without its condition being read.
    //
    // Built either way and hidden when it has nothing to do, rather than left
    // out. A card is still one row per field to anything counting, the gap
    // between rows is not drawn around nothing, and the row is already standing
    // there when its switch goes on, so it appears without the panel being
    // rebuilt underneath the finger that switched it.
    const wrap = el("div", "arf-col" + (f.under ? " arf-under" : ""));
    wrap.setAttribute("data-arf-row", f.key);
    // What decides whether this row is on the panel, carried by the row itself.
    // One predicate per row and one pass that reads it: a list of which switches
    // have children goes stale, and asking each card to work it out is how a
    // row ends up built only while its switch is on, which is a row that cannot
    // fade because it was not there a moment ago.
    (wrap as any)._arfField = f;
    (wrap as any)._arfShows = () => fieldShows(f);
    wrap.hidden = !fieldShows(f);
    if (f.type === "bool") {
      // Only the switch flips the switch. The words beside it are not a second
      // way to press it: a row of settings is read by running a finger or a
      // pointer along it, and words that answered a press turned every stray
      // tap on a name into a setting changed without meaning to. The "?" is the
      // same, a press on it and nowhere else.
      //
      // The words still name the switch, for a screen reader, through
      // aria-labelledby rather than a label element, because a label is the one
      // thing that makes its words pressable.
      const row = el("div", "arf-between");
      const left = el("div", "arf-labrow arf-grow");
      const id = nextId();
      const lab = document.createElement("span");
      lab.className = "arf-lab";
      lab.id = id + "-name";
      lab.textContent = f.label;
      left.appendChild(lab);
      const q = hintButton(f.hint, f.label);
      if (q) left.appendChild(q);
      row.appendChild(left);
      const box = document.createElement("input");
      box.id = id;
      box.type = "checkbox";
      box.setAttribute("aria-labelledby", lab.id);
      box.checked = !!cfg[f.key];
      box.setAttribute("data-arf-field", f.key);
      box.className = "arf-box";
      box.addEventListener("change", () => {
        cfg[f.key] = !!box.checked;
        persist(true);
        // Switched on with nowhere to put its answer. Both, because they answer
        // two different moments: the pop-up is seen now, on whichever tab the
        // switch was flipped on, and the Log line is still there later when
        // somebody wonders why nothing changed. Forced past the pop-up setting,
        // since that setting is about refines rather than about this.
        if (f.key === "wornOn" && box.checked && noWornBlock()) {
          const why =
            "No block in your prompt has {{overused}} in it, so there is nowhere to put " +
            "the worn phrases. Add one under Prompt, or load one of the built-in prompts.";
          toast(why, true, "warning");
          log("problem", "worn phrases are on, but " + why.charAt(0).toLowerCase() + why.slice(1));
        }
        reveal();
        settle();
      });
      row.appendChild(box);
      wrap.appendChild(row);
    } else if (f.type === "text") {
      wrap.appendChild(labelRow(f));
      const box = document.createElement("input");
      box.type = "text";
      box.setAttribute("data-arf-field", f.key);
      box.setAttribute("aria-label", f.label);
      box.className = "arf-field arf-mono";
      // Off for all four. A selector is not prose, and a phone correcting one
      // to a capital or a smart quote gives back something that matches
      // nothing, with no sign of what went wrong.
      box.setAttribute("autocapitalize", "off");
      box.setAttribute("autocorrect", "off");
      box.setAttribute("autocomplete", "off");
      box.setAttribute("spellcheck", "false");
      const example = typeof f.placeholder === "function" ? f.placeholder(cfg) : f.placeholder;
      if (example) box.placeholder = example;
      box.value = String(cfg[f.key] == null ? "" : cfg[f.key]);
      box.addEventListener("input", () => {
        cfg[f.key] = box.value;
        persist();
      });
      box.addEventListener("blur", () => {
        cfg[f.key] = box.value;
        persist(true);
      });
      wrap.appendChild(box);
    } else if (f.type === "lines") {
      wrap.appendChild(labelRow(f));
      const ta = document.createElement("textarea");
      ta.setAttribute("data-arf-field", f.key);
      ta.setAttribute("aria-label", f.label);
      ta.className = "arf-field arf-mono";
      ta.rows = f.rows || 3;
      const example = typeof f.placeholder === "function" ? f.placeholder(cfg) : f.placeholder;
      if (example) ta.placeholder = example;
      // A setting whose default is a list is stored as one, one line per entry,
      // since that is what the backend and the account copy read. Stored as the
      // text in the box, it reached them as something that is not a list and
      // was dropped, so the passes never ran and no phrase was left alone.
      const isList = Array.isArray((CONFIG as any)[f.key]);
      const shown = cfg[f.key];
      ta.value = isList && Array.isArray(shown) ? shown.join("\n") : String(shown == null ? "" : shown);
      const take = () => (isList ? linesOf(ta.value) : ta.value);
      // Under the passes, a line naming any pass that will not run and why.
      // Nothing else on screen says so, and a pass that is skipped without a
      // word reads as a pass that ran and changed nothing.
      const said = f.key === "passNames" || f.key === "passNamesYours" ? el("div", "arf-note") : null;
      const sayPasses = (moving: boolean) => {
        if (!said) return;
        const text = passTrouble(take() as string[], f.key === "passNamesYours");
        const was = said.style.display !== "none";
        if (text) said.textContent = text;
        if (text && !was) {
          said.style.display = "";
          if (moving) unfold(said, true);
        } else if (!text && was) {
          if (moving) foldAway(said, () => (said.style.display = "none"));
          else said.style.display = "none";
        }
      };
      ta.addEventListener("input", () => {
        cfg[f.key] = take();
        persist();
        sayPasses(true);
      });
      ta.addEventListener("blur", () => {
        cfg[f.key] = take();
        persist(true);
      });
      wrap.appendChild(ta);
      if (said) {
        said.setAttribute("data-arf-passnote", f.key);
        said.style.display = "none";
        wrap.appendChild(said);
        sayPasses(false);
      }
    } else if (f.type === "pick") {
      wrap.appendChild(labelRow(f));
      const sel = document.createElement("select");
      sel.setAttribute("data-arf-field", f.key);
      sel.setAttribute("aria-label", f.label);
      sel.className = "arf-field";
      const opts =
        f.key === "connectionId" || f.key === "backupConnection"
          ? [
              {
                value: "",
                // With one connection, the chat can only be using that one,
                // so it is named here and not listed a second time below.
                label:
                  "The model I am chatting with" +
                  (connections.length === 1
                    ? " (" + (connections[0].name || connections[0].model || connections[0].provider) + ")"
                    : ""),
                group: "",
              },
            ]
              .concat(
                connections
                  .filter((c) => !(connections.length === 1 && String(cfg[f.key]) !== c.id))
                  .map((c) => ({
                  value: c.id,
                  label:
                    (c.name || c.provider || "Connection") +
                    (c.model ? " (" + c.model + ")" : "") +
                    (c.isDefault ? " - default" : ""),
                  // Sorted under whoever serves it. A list of profiles is a
                  // list of one provider's models several times over, so the
                  // provider is the thing that tells one run of them from the
                  // next.
                  group: String(c.provider || "Other"),
                })),
              )
              // A connection the settings name that the account does not have.
              // Kept in the list and said out loud, because a select given a
              // value none of its options carry shows nothing chosen at all:
              // the box read as though the default were picked while the
              // backend went on being handed the missing id, so every refine
              // went somewhere that was not there and the panel looked right.
              .concat(
                lostConnection(f.key)
                  ? [
                      {
                        value: String(cfg[f.key]),
                        label: "A connection that is gone",
                        group: "Not on this account",
                      },
                    ]
                  : [],
              )
          : f.key === "judgeConnection"
            ? [
                {
                  value: "",
                  // Named, so it is plain that it is the same connection as
                  // the one marked default below.
                  label: "Your default Decision connection" + ((d) => (d ? " (" + (d.name || d.model) + ")" : ""))(decisions.list.find((c) => c.isDefault)),
                  group: "",
                },
              ]
                .concat(
                  decisions.list
                    // One connection that is the default would be a second
                    // choice that does the same as the first, so it is left
                    // out unless it is the one picked.
                    .filter((c) => !(decisions.list.length === 1 && c.isDefault && String(cfg.judgeConnection) !== c.id))
                    .map((c) => ({
                    value: c.id,
                    label: (c.name || c.provider || "Decision connection") + (c.model ? " (" + c.model + ")" : "") + (c.isDefault ? " - default" : ""),
                    group: "",
                  })),
                )
                // Kept and said out loud, for the same reason as a lost chat
                // connection above.
                .concat(lostDecision() ? [{ value: String(cfg.judgeConnection), label: "A Decision connection that is gone", group: "" }] : [])
            : (f.options || []).map((o: any) => ({ value: o.value, label: o.label, group: "", needs: o.needs }));
      const fill = () => {
        sel.textContent = "";
        const shown = opts.filter((o: any) => !o.needs || optionShows(o.needs));
        // Under headings, but only where there is more than one heading to
        // draw. A single one over the whole list names nothing the list does
        // not already say, and is a row of chrome on a phone for no reason.
        const heads: string[] = [];
        for (const o of shown)
          if (o.group && heads.indexOf(o.group) < 0) heads.push(o.group);
        const grouped = heads.length > 1;
        const boxes: Record<string, any> = {};
        for (const o of shown) {
          const op = document.createElement("option");
          op.value = o.value;
          op.textContent = o.label;
          if (!grouped || !o.group) {
            sel.appendChild(op);
            continue;
          }
          if (!boxes[o.group]) {
            const head = document.createElement("optgroup");
            head.label = o.group;
            boxes[o.group] = head;
            sel.appendChild(head);
          }
          boxes[o.group].appendChild(op);
        }
        const held = String(cfg[f.key] == null ? "" : cfg[f.key]);
        // A held choice this host does not offer shows as the default, which
        // is what the backend sends in its place. The setting is kept, so it
        // comes back if the host that offers it is picked again.
        const offered = shown.some((o: any) => o.value === held) || !opts.some((o: any) => o.value === held);
        sel.value = offered ? held : String((CONFIG as any)[f.key]);
      };
      fill();
      if (opts.some((o: any) => o.needs)) {
        sel.setAttribute("data-arf-opts", "1");
        (sel as any)._arfFill = fill;
      }
      sel.addEventListener("change", () => {
        cfg[f.key] = sel.value;
        persist(true);
        // The Decision connection's model names the second model in the rows
        // around it, so changing it redraws the card rather than only showing
        // and hiding rows. The rows start the rebuild as they were, so the
        // ones that come or go still fade in and fold away like every other
        // row.
        if (f.key === "judgeConnection" || f.key === "refineSide") {
          paint(rowsShowing());
          return;
        }
        reveal();
        settle();
      });
      wrap.appendChild(selectBox(sel));
    } else {
      wrap.appendChild(labelRow(f));
      const num = document.createElement("input");
      num.type = "number";
      // A box with no step is one the browser holds to whole numbers, and
      // "numeric" is the keypad with no decimal point on it, so a price could
      // be neither typed on a phone nor accepted on a desktop.
      num.step = f.int ? "1" : "any";
      num.inputMode = f.int ? "numeric" : "decimal";
      if (f.min != null) num.min = String(f.min);
      if (f.max != null) num.max = String(f.max);
      num.value = String(cfg[f.key]);
      num.setAttribute("data-arf-field", f.key);
      num.setAttribute("aria-label", f.label);
      num.className = "arf-field";
      // A price is copied off a provider's own page, where it reads $5.00/M or
      // $0.075/M. A number box takes none of that: the paste lands as nothing
      // and the setting stays at its default, which reads as the
      // feature being broken. The number is lifted out of whatever was pasted.
      num.addEventListener("paste", (e: any) => {
        const raw = e && e.clipboardData && e.clipboardData.getData("text");
        if (!raw) return;
        const found = String(raw).replace(/,/g, "").match(/-?\d*\.?\d+/);
        if (!found) return;
        e.preventDefault();
        num.value = found[0];
        num.dispatchEvent(new Event("change", { bubbles: true }));
      });
      num.addEventListener("change", () => {
        let v = Number(num.value);
        if (f.int) v = Math.round(v);
        if (!Number.isFinite(v)) v = Number((CONFIG as any)[f.key]);
        if (f.min != null) v = Math.max(f.min, v);
        if (f.max != null) v = Math.min(f.max, v);
        cfg[f.key] = v;
        num.value = String(v);
        persist(true);
        if (f.key === "boxSolid") showBoxSolid(v);
      });
      // The boxes change as the number is typed, the same as in Auto Retry,
      // so the look can be judged before the box is left. It is saved when it
      // is left, as every number here is.
      if (f.key === "boxSolid")
        num.addEventListener("input", () => {
          if (String(num.value).trim() !== "") showBoxSolid(num.value);
        });
      wrap.appendChild(num);
    }
    // The description is behind the "?", so it is not in the page for the
    // search to read. It is stored on the row, where shownText picks it up, so
    // searching for words in a description still finds the setting.
    if (f.hint) (wrap as any)._arfHint = f.hint;
    return wrap;
  }

  // ---- Prompt ----
  // The stored list when there is one, the default otherwise, with the two
  // locked blocks put back if a hand-edited or imported file has lost them.
  // Everything that draws or edits the layout goes through here, so a bad
  // stored value cannot take the section down with it.
  // Nothing is forced back into the list. A block list is the reader's
  // prompt, and putting a block back into somebody's prompt because this file
  // thinks it belongs there is the wrong kind of help. What a missing piece
  // costs is said out loud instead: no {{message}} anywhere is a warning on the
  // card and a refusal to refine.
  // Which of the two prompts the editor is showing. Held for the session
  // rather than saved: it is where you are looking, not a setting.

  function blockList(which?: "blocks" | "userBlocks"): Block[] {
    const key = which || editing;
    const raw = Array.isArray(cfg[key]) ? cfg[key] : [];
    const list: Block[] = raw
      .filter((b: any) => b && typeof b === "object" && b.id)
      .slice(0, 60)
      .map((b: any) => ({
        id: String(b.id),
        on: b.on !== false,
        role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
        text: blockText(b.text),
        name: b.name == null ? "" : String(b.name),
      }));
    if (!list.length)
      return (key === "userBlocks" ? YOURS_DEFAULT : DEFAULT_BLOCKS).map((b) => ({ ...b }));
    return list;
  }

  function setBlocks(list: Block[], repaint?: boolean) {
    cfg[editing] = list;
    persist(true);
    if (repaint !== false) paint();
  }

  const blockLabel = (b: Block) => String(b.name || "").trim() || "Untitled block";

  // Whether a block is folded shut, and the switch for it. Keyed by which list
  // it is in, which preset the picker names, and the block's id. The list,
  // because the two prompts use the same ids for the same jobs. The preset,
  // because a preset saved from another keeps its block ids, and folding a
  // block in one would otherwise fold it in every preset made from it.
  //
  // A line break sits between the scope and the id because nothing typed into
  // the name box can hold one, so no preset's name can run into another's.
  const FOLDS_MAX = 400;
  const foldScope = (which: "blocks" | "userBlocks", preset: string) =>
    which + (preset ? "@" + preset : "") + "\n";
  const shutKey = (b: Block) =>
    foldScope(editingYours() ? "userBlocks" : "blocks", currentPick()) + String(b.id);
  const shutList = (): string[] => (Array.isArray(cfg.blocksShut) ? cfg.blocksShut : []);
  const isShut = (b: Block) => shutList().indexOf(shutKey(b)) >= 0;
  function setShut(b: Block, shut: boolean) {
    const k = shutKey(b);
    const next = shutList().filter((x) => x !== k);
    if (shut) next.push(k);
    cfg.blocksShut = next.slice(-FOLDS_MAX);
    persist();
    syncFoldAll();
  }
  // What one preset has folded, handed to another name. Saving a copy keeps the
  // folds you were looking at, and a rename takes them along. With no new name
  // they are dropped, which is what deleting the preset wants.
  function carryFolds(from: string, to: string | null, keep: boolean) {
    const heads = (["blocks", "userBlocks"] as const).map((w) => ({
      from: foldScope(w, from),
      to: to === null ? null : foldScope(w, to),
    }));
    const out: string[] = [];
    for (const k of shutList()) {
      const h = heads.find((x) => k.indexOf(x.from) === 0);
      if (!h || keep) out.push(k);
      if (h && h.to !== null) out.push(h.to + k.slice(h.from.length));
    }
    cfg.blocksShut = out.filter((k, i) => out.indexOf(k) === i).slice(-FOLDS_MAX);
    persist();
  }
  // The fold bar's words follow the folds. A block folded by its own caret does
  // not rebuild the list, so without this the bar kept offering to fold
  // everything after the last one had been folded by hand.
  function syncFoldAll(bar?: HTMLElement | null) {
    const at = bar || (document.querySelector("[data-arf-foldbar]") as HTMLElement | null);
    if (!at) return;
    const list = blockList();
    const shut = list.filter((b) => isShut(b)).length;
    const anyOpen = shut < list.length;
    const btn = at.querySelector("[data-arf-foldall]") as HTMLElement | null;
    const count = at.querySelector("[data-arf-foldcount]") as HTMLElement | null;
    if (btn) {
      btn.textContent = (anyOpen ? CARET_SHUT : CARET_OPEN) + " " + (anyOpen ? "Fold all" : "Open all");
      btn.setAttribute("aria-label", anyOpen ? "Fold every block" : "Open every block");
    }
    if (count)
      count.textContent =
        list.length + (list.length === 1 ? " block" : " blocks") + (shut ? ", " + shut + " folded" : "");
  }

  // Which saved prompt this one is, if it is one of them. The four that come with it
  // with the extension are looked at first, so the one it starts on is named as
  // itself rather than as whatever you later saved on top of it.
  function promptNamed(now: string, which: "blocks" | "userBlocks"): string | null {
    // Each built-in prompt is for one of the two lists, so only its own half is
    // worth comparing against: the four for replies and the four for your own
    // messages are different prompts and a match across the two would be
    // wrong. Their shapes are worked out once, at the top of this file, rather
    // than on every repaint.
    const mine = which === "userBlocks";
    for (const p of BUILT_IN_SHAPES) if (p.mine === mine && p.shape === now) return p.name;
    for (const p of presets) {
      const got = p.settings[which];
      if (!Array.isArray(got)) continue;
      if (promptShape(got) === now) return p.name;
    }
    return null;
  }

  // What is loaded, said where the prompt is rather than left to be worked out.
  // The picker on the card below says what you last chose there, which is a
  // different thing: loading a preset and then changing one line leaves the
  // picker naming a prompt this no longer is. Read off the blocks themselves,
  // so it cannot drift from them.
  function whatThisIs(): string {
    const yours = editingYours();
    const now = promptShape(blockList());
    const named = promptNamed(now, yours ? "userBlocks" : "blocks");
    if (named)
      return named === DEFAULT_PROMPT_NAME && !yours
        ? "This is " + named + ", the one it starts on."
        : "This is " + named + ".";
    if (now === promptShape(yours ? YOURS_DEFAULT : DEFAULT_BLOCKS))
      return yours
        ? "This is the one it starts on."
        : "This is " + DEFAULT_PROMPT_NAME + ", the one it starts on.";
    return (
      "This is your own, and nothing saved matches it. Back to the default puts " +
      (yours ? "the one it starts on" : DEFAULT_PROMPT_NAME) +
      " back."
    );
  }

  // Whether this prompt asks the model to write down what it is doing. The two
  // built-in prompts for a model that thinks do. Any other may not, and then the card
  // that shows the working while it writes has nothing to show, and somebody
  // waiting for it has no way of knowing why. Said here, where the prompt is.
  const asksForWorking = () =>
    blockList().some((b) => b.on && NOTES_TAG.test(String(b.text || "")));

  function aboutWorking(): string {
    if (asksForWorking())
      return cfg.popup
        ? "It asks the model for its working, which comes up on screen while it writes."
        : "It asks the model for its working, but Show the before and after on screen is off under When a refine finishes, and that card is where the working appears.";
    return "It does not ask the model for its working, so there is nothing to watch while it writes. The two for a model that thinks do.";
  }

  // A block switched on or off, taken in where it stands.
  //
  // Rebuilding the tab for this meant tearing down every box of prompt on it
  // and building them again, which is the flicker: the boxes hold thousands of
  // characters and they are the tallest thing on the panel. Switching a block
  // changes four things and nothing else, so those four are done by hand.
  //
  //   how the block is drawn      the switch does that itself
  //   how many are on             the count on the card
  //   whether the message is sent the warning under it, and with it whether a
  //                               refine can happen at all, which is the header
  //                               and the floating button
  //   which prompt this now is    the line naming it, since a block switched
  //                               off is a prompt no preset matches
  // What the header was last built believing. Compared rather than assumed, so
  // the header is left alone unless a block switch has actually changed it.
  let headerHeldTurn = true;

  function refreshBlocks() {
    if (!tab || !tab.root) return;
    try {
      const root = tab.root as HTMLElement;
      const list = blockList();
      const on = list.filter((b) => b.on).length;
      const pill = root.querySelector("[data-arf-blockcount]");
      if (pill) pill.textContent = on + " of " + list.length + " on";
      const said = root.querySelector("[data-arf-noturn]") as any;
      // The warning opens and closes with the switch that changed it.
      if (said) {
        const gone = holdsTurn(list);
        if (!gone && (said.hidden || said._arfFold)) {
          const wasHidden = said.hidden;
          said.hidden = false;
          unfold(said, wasHidden);
        } else if (gone && !said.hidden && !said._arfFold) {
          foldAway(said, () => {
            if (holdsTurn(blockList())) said.hidden = true;
          });
        }
      }
      const line = root.querySelector("[data-arf-whatthisis]") as any;
      if (line) line.textContent = whatThisIs() + " " + aboutWorking();
      // Only when the header would say something different. Switching a block
      // can change one thing up there, whether a refine can happen at all, and
      // swapping the header for every toggle takes the master switch down
      // mid-slide and restarts the live dot's pulse.
      const turn = holdsTurn(list);
      if (turn !== headerHeldTurn) {
        headerHeldTurn = turn;
        swapHeader();
      }
      paintFloat();
    } catch (_) {}
  }

  // The header on its own. It says whether a refine can happen and why not,
  // which a block switched off can change, and it is the one part of the panel
  // holding nothing anybody is part-way through typing into.
  function swapHeader() {
    if (!tab || !tab.root) return;
    try {
      const root = tab.root as HTMLElement;
      const was = root.querySelector("[data-arf-header]");
      if (!was || !was.parentNode) return;
      was.parentNode.replaceChild(buildHeader(), was);
    } catch (_) {}
  }

  function buildBlocksCard(): HTMLElement {
    holdSide();
    const list = blockList();
    const on = list.filter((b) => b.on).length;
    const wrap = card(
      "Your prompt",
      "This is the whole request a refine sends. Blocks go top to bottom. Two blocks in a row with the same role become one message, and an empty block is left out.",
      on + " of " + list.length + " on",
    );
    // Marked so switching a block off can bring it up to date where it stands.
    const pillEl = wrap.querySelector(".arf-cardh .arf-pill");
    if (pillEl) pillEl.setAttribute("data-arf-blockcount", "1");

    // Two prompts, because refining a reply and tidying your own message are
    // different jobs. One prompt hedged to do both does neither well. With
    // only one side refined, only its prompt is shown, and there is nothing to
    // switch between.
    const pick = el("div", "arf-seg");
    if (!refinesReplies() || !refinesMine()) pick.hidden = true;
    for (const one of [
      { id: "blocks", label: "For replies" },
      { id: "userBlocks", label: "For your messages" },
    ] as const) {
      const b2 = document.createElement("button");
      b2.type = "button";
      b2.className = "arf-segbtn";
      b2.textContent = one.label;
      b2.setAttribute("aria-pressed", editing === one.id ? "true" : "false");
      b2.setAttribute("data-arf-editing", one.id);
      b2.addEventListener("click", () => {
        editing = one.id;
        paint();
      });
      pick.appendChild(b2);
    }
    wrap.appendChild(pick);
    wrap.appendChild(
      note(
        editingYours()
          ? "Used when you refine one of your own messages, or the draft in your input box. Your own messages are never refined automatically, whatever else is switched on: it takes you asking."
          : "Used for every reply that comes back, whoever is speaking, by the automatic pass and by the refine button.",
      ),
    );
    const isLine = note(whatThisIs() + " " + aboutWorking());
    isLine.setAttribute("data-arf-whatthisis", "1");
    wrap.appendChild(isLine);

    // The prompts that come with the extension have changed since this reader
    // last took one. Said once, here, where the prompt is, and only to somebody
    // who has actually loaded one: a reader whose prompt is their own has
    // nothing to act on and does not need telling.
    //
    // It says what to do and nothing else. Loading one is the reader's to
    // decide, because it writes over whatever is in the list, and a line that
    // offered to do it for them would be a button that throws work away.
    if (builtInMoved()) {
      const moved = el("div", "arf-row arf-note");
      moved.setAttribute("data-arf-builtinmoved", "1");
      const what = el(
        "span",
        "",
        "The built-in prompts have changed since you last loaded one. Yours is untouched. To take the new wording, load one from the card below, which writes over the list you are on.",
      );
      what.style.flex = "1";
      moved.appendChild(what);
      const gotIt = button("Got it", false);
      gotIt.setAttribute("data-arf-builtinmoved", "dismiss");
      gotIt.addEventListener("click", () => {
        leaveThen(moved);
        markBuiltInSeen();
        paint();
      });
      moved.appendChild(gotIt);
      wrap.appendChild(moved);
    }

    // Built either way and hidden while the prompt is fine, so switching the
    // block that carries the message off can show it without the card being
    // rebuilt around it.
    {
      const noTurnSaid = bad(
        "No block has " +
          TURN_MACRO +
          " in it, so the model would never see the message it is meant to rewrite. Nothing here will be refined until one does.",
      );
      noTurnSaid.setAttribute("data-arf-noturn", "1");
      noTurnSaid.hidden = holdsTurn(list);
      wrap.appendChild(noTurnSaid);
    }
    // One press for the whole list, since folding twenty blocks one at a time is
    // the thing folding was meant to save.
    //
    // Above the list rather than in the row with Add a block and Back to the
    // default. Those two change the prompt and this changes how much of it you
    // are looking at, which is a different kind of thing; and standing it with
    // them made that row wrap when this label grew by a word, which moved Back
    // to the default onto a line of its own and back again on every press.
    //
    // A count on the left, so the row reads as the head of the list it acts on
    // and says how much of it is folded away out of sight.
    {
      const view = el("div", "arf-foldbar");
      view.setAttribute("data-arf-foldbar", "1");
      const count = el("span", "arf-foldcount");
      count.setAttribute("data-arf-foldcount", "1");
      view.appendChild(count);
      const foldAll = button("", false);
      foldAll.className += " arf-mini2 arf-foldall";
      foldAll.setAttribute("data-arf-foldall", "1");
      foldAll.addEventListener("click", () => {
        // Read at the press rather than when the bar was drawn, since a caret
        // on a block can have changed it in between.
        const anyOpen = list.some((b) => !isShut(b));
        const head = foldScope(editingYours() ? "userBlocks" : "blocks", currentPick());
        const others = shutList().filter((k) => k.indexOf(head) !== 0);
        cfg.blocksShut = anyOpen
          ? others.concat(list.map((b) => head + String(b.id))).slice(-FOLDS_MAX)
          : others;
        persist();
        syncFoldAll(view);
        // Each block folds where it stands, as its own caret does. A rebuild
        // would put every block in its new place with no movement.
        wrap.querySelectorAll("[data-arf-block]").forEach((node: any) => {
          if (typeof node._arfFoldTo === "function") node._arfFoldTo(anyOpen);
        });
      });
      view.appendChild(foldAll);
      syncFoldAll(view);
      wrap.appendChild(view);
    }
    for (let i = 0; i < list.length; i++) wrap.appendChild(buildBlockRow(list, i));

    const acts = el("div", "arf-row");
    // Said above the list, once, whenever the picker names a built-in prompt.
    // The fields below are locked and this is the only place that explains why,
    // so it does not wait for a change that can no longer be made.
    if (onBuiltInPrompt()) {
      const held = el("div", "arf-row arf-note");
      held.setAttribute("data-arf-promptlocked", "1");
      const what = el(
        "span",
        "",
        "You are looking at " +
          currentPick() +
          ", one of the prompts built in. It cannot be written over, so the blocks below are read-only. To change it, put a name in the box under Presets and press Save as new. The copy is yours and opens for editing.",
      );
      what.style.flex = "1";
      held.appendChild(what);
      wrap.appendChild(held);
    }

    const add = button("Add a block", false);
    if (onBuiltInPrompt()) lockForBuiltIn(add);
    add.addEventListener("click", () => {
      const next = blockList();
      const made: Block = {
        id: "own-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
        name: "New block",
        on: true,
        role: "system",
        // Empty. The prompts that come with it use XML tags because that is
        // what works, but a tag is a style and not everybody writes that way.
        // A new block is a blank page.
        text: "",
      };
      // Above the turn rather than at the end. Anything after the message reads
      // as an instruction about it, which is rarely what a new rule is for.
      const turnAt = next.findIndex((b) => String(b.text || "").indexOf(TURN_MACRO) >= 0);
      next.splice(turnAt < 0 ? next.length : turnAt, 0, made);
      arriving = '[data-arf-block="' + made.id + '"]';
      setBlocks(next);
    });
    const reset = button("Back to the default", false);
    reset.className += " arf-danger";
    reset.addEventListener("click", () => {
      const yours = editingYours();
      const want = (yours ? YOURS_DEFAULT : DEFAULT_BLOCKS).map((b) => ({ ...b }));
      // The default is one of the prompts that come with the extension, so the
      // picker has to say so. It is what the lock reads, and without it these
      // boxes held a prompt the panel would refuse to save over while every one
      // of them stayed open to type in. Named from the blocks about to be put
      // there rather than written down here, so the two cannot drift.
      //
      // Before setting them, not after: setting them draws the card again, and
      // a picker changed after that draw is one the lock on screen never saw.
      const named = promptNamed(promptShape(want), yours ? "userBlocks" : "blocks");
      if (named && isBuiltIn(named)) {
        pickPreset(named);
        presetSaid = sayLine("preset", null);
      }
      setBlocks(want);
      log("setup", "put the prompt back to the default", true);
    });
    acts.appendChild(add);
    acts.appendChild(reset);
    wrap.appendChild(acts);
    return wrap;
  }

  // Whether the picker is on one of the built-in prompts.
  //
  // Those cannot be written over, so editing the blocks while one is named
  // would be editing something the panel is about to refuse to save. Locking
  // the fields says that before the typing rather than after it.
  //
  // A fresh install is not in this state: the picker starts on nothing and is
  // only ever set by picking, so somebody who has never opened the list can
  // still type into every block.
  // Which of the prompts that come with the extension is loaded, or nothing.
  //
  // The picker and not the blocks. Two things hold the same words as a built-in
  // prompt without being one: a copy saved under a name of your own, which is
  // yours to edit, and a fresh install, which has chosen nothing yet and should
  // not open locked. Only the picker tells those apart from having loaded one.
  // What that leaves is every path that loads one without going through the
  // picker, and those set it themselves.
  function builtInNow(): string {
    return currentPick() && isBuiltIn(currentPick()) ? currentPick() : "";
  }

  function onBuiltInPrompt(): boolean {
    return !!builtInNow();
  }

  // Turns a control off and says why, so a screen reader gets the reason and
  // not just a dead field.
  function lockForBuiltIn(node: any) {
    try {
      node.disabled = true;
      node.style.opacity = "0.55";
      node.style.cursor = "not-allowed";
      node.title =
        "Part of " + (builtInNow() || currentPick()) + ", which cannot be changed. Save it as your own first.";
    } catch (_) {}
  }

  function buildBlockRow(list: Block[], i: number): HTMLElement {
    const b = list[i];
    const holdsTurn = String(b.text || "").indexOf(TURN_MACRO) >= 0;
    // Reading one is why somebody picked it, so the fold stays live and every
    // control that would change it does not.
    const locked = onBuiltInPrompt();

    const wrap = el("div", "arf-block" + (b.on ? "" : " arf-hushed"));
    wrap.setAttribute("data-arf-block", b.id);
    const top = el("div", "arf-between");

    const left = el("div", "arf-row arf-grow");

    // Folded shut, a block is its switch and its name and nothing else. A
    // prompt of twenty is twenty text boxes to scroll past otherwise, and every
    // one of them is a live textarea the browser is keeping up to date.
    const shut = isShut(b);
    const fold2 = document.createElement("button");
    fold2.type = "button";
    fold2.className = "arf-x arf-blockfold";
    fold2.textContent = shut ? CARET_SHUT : CARET_OPEN;
    fold2.setAttribute("aria-expanded", shut ? "false" : "true");
    fold2.setAttribute("aria-label", (shut ? "Open " : "Close ") + blockLabel(b));
    // Fold all calls this too, so every block folds and opens the same way,
    // whether by its own caret or all at once.
    const foldTo = (now: boolean) => {
      fold2.textContent = now ? CARET_SHUT : CARET_OPEN;
      fold2.setAttribute("aria-expanded", now ? "false" : "true");
      fold2.setAttribute("aria-label", (now ? "Open " : "Close ") + blockLabel(b));
      // Where it stands, rather than through a rebuild. The card holds every
      // box of prompt on the tab and tearing it down to hide one block is the
      // heaviest thing a press here could ask for. Its space opens and closes
      // over a moment, and a press while it moves turns it round.
      if (!now) {
        const wasHidden = rest.hidden;
        rest.hidden = false;
        unfold(rest, wasHidden);
      } else if (!rest.hidden) {
        foldAway(rest, () => {
          if (isShut(b)) rest.hidden = true;
        });
      }
    };
    (wrap as any)._arfFoldTo = foldTo;
    fold2.addEventListener("click", () => {
      const now = !isShut(b);
      setShut(b, now);
      foldTo(now);
    });
    left.appendChild(fold2);

    const box = document.createElement("input");
    box.type = "checkbox";
    // The one control that stays live on a prompt that comes with the
    // extension. Switching a block on or off chooses which of its parts go to
    // the model; it does not rewrite a word of what they say, which is what
    // cannot be written over. Locking it with the rest made the parts that come
    // switched off unreachable: Memories is one of them, so anybody
    // wanting their memories in the prompt had to save a copy under a name of
    // their own before they could turn it on, for a switch that was right there.
    //
    // A prompt with a different set of parts switched on is no longer the one
    // the picker names, and the line under the picker says so as soon as the
    // two part company.
    box.className = "arf-box";
    box.checked = b.on;
    box.setAttribute("aria-label", "Send " + blockLabel(b));
    box.addEventListener("change", () => {
      const next = blockList();
      next[i].on = !!box.checked;
      // Saved without a rebuild. This tab holds the whole prompt, several
      // boxes of it, and tearing all of that down to gray one block out was
      // the heaviest thing any switch on the panel did, and the flicker that
      // came with it. The graying is done here and the rest by refreshBlocks,
      // which brings the card's count, its warning, the line naming the prompt
      // and the header up to date without touching a single box of prompt.
      setBlocks(next, false);
      wrap.className = "arf-block" + (box.checked ? "" : " arf-hushed");
      refreshBlocks();
    });
    left.appendChild(box);

    // On a built-in prompt the name is plain text. A grayed box there looked
    // like a field to type in that refused the tap.
    if (locked) {
      const named = el("span", "arf-blockname arf-grow", blockLabel(b));
      named.setAttribute("data-arf-blockname", b.id);
      left.appendChild(named);
    }
    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "arf-field arf-grow";
    nameIn.value = b.name || "";
    nameIn.placeholder = "A name for this block";
    nameIn.setAttribute("aria-label", "Name for this block");
    nameIn.setAttribute("data-arf-field", "blockname:" + b.id);
    nameIn.addEventListener("change", () => {
      const next = blockList();
      next[i].name = nameIn.value;
      setBlocks(next, false);
    });
    if (!locked) left.appendChild(nameIn);
    top.appendChild(left);

    const moves = el("div", "arf-row");
    const move = (to: number, label: string, sign: string) => {
      const btn = button(sign, false);
      btn.className += " arf-mini";
      btn.setAttribute("aria-label", label + " " + blockLabel(b));
      btn.disabled = to < 0 || to >= list.length || locked;
      btn.style.opacity = btn.disabled ? "0.45" : "1";
      if (locked) lockForBuiltIn(btn);
      btn.addEventListener("click", () => {
        const next = blockList();
        const held = next[i];
        next.splice(i, 1);
        next.splice(to, 0, held);
        setBlocks(next);
      });
      return btn;
    };
    moves.appendChild(move(i - 1, "Move up", "\u2191"));
    moves.appendChild(move(i + 1, "Move down", "\u2193"));
    top.appendChild(moves);
    wrap.appendChild(top);

    // One box holding everything the fold hides, so folding is one element
    // going away rather than four.
    const rest = el("div", "arf-blockbody");
    rest.setAttribute("data-arf-blockbody", "1");
    rest.hidden = shut;
    wrap.appendChild(rest);

    const ta = document.createElement("textarea");
    ta.rows = Math.min(12, Math.max(3, String(b.text || "").split("\n").length + 1));
    ta.className = "arf-field arf-mono";
    ta.value = b.text || "";
    ta.placeholder = "What do you want this block to tell the model?";
    ta.setAttribute("aria-label", "Text for " + blockLabel(b));
    ta.setAttribute("data-arf-field", "blocktext:" + b.id);
    // Readable rather than disabled, so the text can still be selected and
    // copied out of a prompt somebody wants to borrow a line from.
    // No blinking cursor in it: it cannot be typed in, and a cursor says it can.
    if (locked) {
      ta.readOnly = true;
      ta.style.caretColor = "transparent";
      ta.style.opacity = "0.75";
      ta.title = "Part of " + currentPick() + ", which cannot be changed. Save it as your own first.";
    }
    ta.addEventListener("input", () => {
      const next = blockList();
      next[i].text = ta.value;
      cfg.blocks = next;
      persist();
    });
    ta.addEventListener("blur", () => {
      const next = blockList();
      next[i].text = ta.value;
      // Rebuilt on the way out, not compared against the state before the edit:
      // the input handler above has already written the new text into cfg, so
      // by the time this runs there is nothing left to compare against. One
      // edit can take {{message}} out of the whole prompt, which changes the
      // warning on this card and grays out the refine button, and both have to
      // be right the moment you leave the box.
      setBlocks(next);
    });
    rest.appendChild(ta);

    // One line at every UI Scale. A narrow drawer shrinks the role picker
    // rather than wrapping, which put Delete on a line of its own.
    const foot = el("div", "arf-row");
    foot.style.flexWrap = "nowrap";
    const sentAs = el("span", "arf-note", "Sent as");
    sentAs.style.cssText = "flex:none;white-space:nowrap";
    foot.appendChild(sentAs);
    const sel = document.createElement("select");
    sel.className = "arf-field";
    sel.setAttribute("aria-label", "Role for " + blockLabel(b));
    for (const o of ROLE_OPTIONS) {
      const op = document.createElement("option");
      op.value = o.value;
      op.textContent = o.label;
      sel.appendChild(op);
    }
    sel.value = b.role;
    sel.addEventListener("change", () => {
      const next = blockList();
      next[i].role = sel.value;
      setBlocks(next, false);
    });
    // On a built-in prompt the role is plain text, the same as the name.
    if (locked) {
      const role = ROLE_OPTIONS.find((o) => o.value === b.role);
      const said = el("span", "arf-blockrole", role ? role.label : String(b.role || ""));
      said.setAttribute("data-arf-blockrole", b.id);
      foot.appendChild(said);
    } else foot.appendChild(selectBox(sel, "flex:0 1 140px;min-width:0;max-width:140px"));
    // A gap that takes whatever is left, so Delete sits at the far edge of the
    // row rather than up against the picker.
    foot.appendChild(el("span", "arf-grow"));
    const drop = button("Delete", false);
    drop.className += " arf-danger";
    drop.style.flex = "none";
    drop.setAttribute("aria-label", "Delete " + blockLabel(b));
    if (locked) lockForBuiltIn(drop);
    drop.addEventListener("click", () => {
      askFirst(
        "block:" + b.id,
        {
          title: "Delete block",
          message:
            "Delete " + blockLabel(b) + " from this prompt? There is no undo, and what it says goes with it.",
          confirmLabel: "Delete",
          // Deletes, so it is drawn as danger.
          variant: "danger",
        },
        "Press Delete again to remove this block.",
        () => {
          const next = blockList();
          next.splice(i, 1);
          // Let its space close rather than taking it away between two frames.
          //
          // A block removed makes the panel shorter by its own height, and a
          // reader at the end of the list is then past the end of it, so the
          // page is pulled back by exactly that much. Nothing about where the
          // scroll is put can avoid that: the place they were looking at is not
          // there any more. Measured deleting the lowest block from the bottom
          // of the list, the panel moved 226 pixels in one frame while the
          // block's own position in it did not change at all.
          //
          // So the height goes down over a few frames instead, and the pull
          // back comes with it a few pixels at a time.
          foldAway(wrap, () => setBlocks(next));
        },
      );
    });
    foot.appendChild(drop);
    rest.appendChild(foot);
    // Under the row rather than in it. This says something about the block, not
    // something to press, and standing it between the picker and Delete put a
    // label in the way of the two controls it has nothing to do with.
    if (holdsTurn) {
      const mark = el("div", "arf-row");
      mark.appendChild(el("span", "arf-pill", "holds the turn"));
      rest.appendChild(mark);
    }
    return wrap;
  }

  // What a block can say, and who answers it. On screen rather than in a
  // document, because the block editor is for writing these, and a macro whose
  // name you cannot remember is a macro you do not use.
  function buildMacroCard(): HTMLElement {
    const wrap = card(
      "Macros you can use",
      "Tap one to copy it, then paste it into a block. Ones marked Lumiverse come from Lumiverse, and the rest come from this extension. The Lumiverse ones listed are the ones recommended for a refine, but any Lumiverse macro works.",
    );
    wrap.appendChild(
      fold("The list", (body) => {
        // Behind a ? like every other description on the panel, rather than
        // spelled out under each one. This is a list you scan for a name you
        // half remember, and ten paragraphs is not a list: {{protect_notes}}
        // alone runs longer than the other nine rows together.
        for (const m of MACROS) {
          const row = el("div", "arf-row");
          const tag = button(m.tag, false);
          tag.className += " arf-mono";
          tag.setAttribute("aria-label", "Copy " + m.tag);
          tag.addEventListener("click", () => {
            copyText(m.tag);
          });
          row.appendChild(tag);
          if (!m.ours) row.appendChild(el("span", "arf-pill", "Lumiverse"));
          const q = hintButton(m.what, m.tag);
          if (q) row.appendChild(q);
          // Marked as a row like every other one carrying a ?, which is what
          // the description anchors itself against. reveal() passes over it,
          // since a macro row has no field to be shown or hidden by.
          row.setAttribute("data-arf-row", "macro:" + m.tag);
          // The search reads a row's description off this, since a description
          // behind a ? is not among the children to walk. Without it, moving
          // these out of the row took them out of the search with them: a macro
          // whose name you cannot remember is exactly the one you search for by
          // what it does.
          (row as any)._arfHint = m.what;
          body.appendChild(row);
        }
        body.appendChild(
          note(
            "This list is not every macro. The ones marked Lumiverse are the host's own, and any other Lumiverse macro works here too, even if it is not listed, such as one you use in a character card or a preset. A macro nobody can answer is left as you typed it rather than being blanked.",
          ),
        );
      }),
    );
    return wrap;
  }

  function buildContextCard(): HTMLElement {
    const wrap = card(
      "How much it is told",
      "What the {{history}} and {{lore}} macros carry. Every one of these costs tokens on every single refine, so a feature that looks cheap can cost a lot over a long chat.",
    );
    wrap.appendChild(
      fieldRow({
        key: "contextMessages",
        int: true,
        label: "Messages of chat history to send",
        type: "num",
        min: 0,
        max: 40,
        hint: "How many messages before the one being refined. 0 sends none, which is fine for rules about wording and wrong for rules about continuity.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "nameSpeakers",
        label: "Name the speakers in the chat history",
        type: "bool",
        under: true,
        hint: "On by default. Puts the speaker's name before each earlier message. Turn it off if your messages already start with a name.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "maxHistoryTokens",
        int: true,
        label: "Most tokens of chat history",
        type: "num",
        min: 0,
        max: 200000,
        hint: "The same limit in tokens. Whole messages are dropped, oldest first, so the latest one is always kept.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "historyCut",
        label: "Leave out of the chat history",
        type: "lines",
        hint: "Optional. One regular expression per line, capitals ignored. What it matches is taken out of {{history}}. Your chat is not changed.",
      }),
    );
    if (historyBad.length)
      wrap.appendChild(bad("These patterns could not be read and are doing nothing: " + historyBad.join("; ")));
    wrap.appendChild(
      fieldRow({
        key: "maxLoreTokens",
        int: true,
        label: "Most tokens of lorebook",
        type: "num",
        min: 0,
        max: 200000,
        hint: "A ceiling on the entries this chat has active. Whole entries are kept or dropped. 0 sends none, which is the same as switching the block off.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "loreNames",
        label: "Name each lorebook entry",
        type: "bool",
        under: true,
        hint: "On by default. Puts each entry's name before its text in {{lore}}. Turn it off if your entries already say what they are about.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "maxThinkingTokens",
        int: true,
        label: "Most tokens of the reply's thinking",
        type: "num",
        min: 0,
        max: 200000,
        hint: "For {{reply_thinking}}, such as the Writers Plan block. Longer thinking keeps its end. 0 sends all of it.",
      }),
    );
    wrap.appendChild(
      note(
        "Counted with Lumiverse's own tokenizer where it will answer, and estimated at four characters a token where it will not.",
      ),
    );
    return wrap;
  }

  // The request a refine would send. Built by the backend with the same
  // function a real refine uses, so this cannot become a nice description of
  // something the extension does not actually send. What only a real refine
  // can fill in, what the checks found and the passes after the first, is named on
  // the card rather than shown.
  function buildPreviewCard(): HTMLElement {
    const wrap = card(
      "See what gets sent",
      "Builds the request for the reply you are looking at and shows it, message by message, without calling a model. Nothing is sent and nothing is charged.",
    );
    const row = el("div", "arf-row");
    const go = button(preview ? "Build it again" : "Show me the request", false);
    go.setAttribute("data-arf-preview", "build");
    go.disabled = previewBusy;
    go.style.opacity = previewBusy ? "0.5" : "1";
    go.addEventListener("click", () => {
      previewBusy = true;
      preview = null;
      const id = newId();
      previewWaiting = id;
      send({
        type: "preview_prompt",
        requestId: id,
        chatId: lastChatId,
        messageId: lastMessageId,
        // What the next refine by hand would send with it.
        instruction: instruction.trim(),
      });
      paint();
    });
    row.appendChild(go);
    if (preview && preview.ok) {
      // Two ways to look at the same thing. Rendered is the readable one, block
      // by block. Raw is the JSON that goes over the wire, which is what you
      // want when you are asking somebody else why a request did something.
      const flip = button(previewRaw ? "Rendered" : "Raw", false);
      flip.setAttribute("data-arf-preview", "flip");
      flip.setAttribute("aria-label", previewRaw ? "Show it rendered" : "Show the raw request");
      flip.addEventListener("click", () => {
        previewRaw = !previewRaw;
        paint();
      });
      row.appendChild(flip);
    }
    if (preview) {
      const copy = button("Copy it", false);
      copy.addEventListener("click", () => {
        // Takes what is on screen, so the raw view copies the raw thing.
        copyText(previewRaw ? previewAsRaw(preview) : previewAsText(preview));
      });
      row.appendChild(copy);
      // A request is longer than a drawer is wide. This is the same text at the
      // size of the screen, to read rather than to edit.
      const big = button("Expand", false);
      big.setAttribute("aria-label", "Read the request at full size");
      big.addEventListener("click", () => {
        openBig(
          previewRaw ? "The request, as data" : "The request",
          previewRaw ? previewAsRaw(preview) : previewAsText(preview),
        );
      });
      row.appendChild(big);
    }
    wrap.appendChild(row);

    if (previewBusy) {
      wrap.appendChild(note("Building..."));
      return wrap;
    }
    if (!preview) return wrap;
    if (!preview.ok) {
      wrap.appendChild(el("div", "arf-well arf-dim", String(preview.why || "It could not be built.")));
      return wrap;
    }

    // Which of the two prompt lists this was built from. The backend picks it
    // off the message being previewed: your own turn is built from the prompt
    // for your writing, a reply from the prompt for replies. Loading a preset
    // writes to one list and leaves the other alone, so somebody who loads a
    // reply preset while their own message is the newest one gets a preview of
    // the prompt they did not touch, and nothing here said so.
    const which = String(preview.which || "");
    // Not with several passes on: then neither list on the Prompt tab is sent,
    // and the line about passes below says what is.
    if (which && !(Array.isArray(preview.passes) && preview.passes.length)) {
      const line = note(
        which === "yours"
          ? "Built from your prompt for your own writing, because the message being previewed is yours. A preset loaded into the reply prompt will not show here."
          : "Built from your prompt for replies, because the message being previewed is a reply. A preset loaded into the prompt for your own writing will not show here.",
      );
      line.setAttribute("data-arf-preview", "which");
      wrap.appendChild(line);
    }

    // Said above the request in both views, the raw one included, since each
    // names something the request below does not hold.
    //
    // With several passes, what is shown is the first pass. The rest are named,
    // since each is sent the rewrite the pass before it wrote, and that does
    // not exist until a refine runs.
    const passNames: string[] = Array.isArray(preview.passes) ? preview.passes.map((x: any) => String(x)) : [];
    if (passNames.length) {
      const passLine = note(
        passNames.length === 1
          ? "Several passes are on, with one pass: " + passNames[0] + ". This is its request, not the prompt on the Prompt tab."
          : "Several passes are on, so this is pass 1 of " + passNames.length + ", " + passNames[0] +
              ". Each pass after it is sent the rewrite the pass before it wrote, so it cannot be shown until a refine runs. In order: " +
              passNames.join(", ") + ".",
      );
      passLine.setAttribute("data-arf-preview", "passes");
      wrap.appendChild(passLine);
    }
    // The preview never asks the second model, so a block holding {{checks_found}} is empty
    // here and left out. Without this line the card would show a request with
    // no findings in it and call that what gets sent.
    if (preview.jevFoundLeftOut) {
      const left = note(
        "What " + whoName() + " found is left out here. It is filled in only when " + whoName() + " reads the reply during a refine, and a preview does not ask it. The Log says when it was sent.",
      );
      left.setAttribute("data-arf-preview", "jevfound");
      wrap.appendChild(left);
    }
    // A block holding {{overused}} that came out empty is left out too, so the
    // card says why it is not there.
    const wornWhy = String(preview.wornLeftOut || "");
    if (wornWhy) {
      const said =
        wornWhy === "off"
          ? "The worn-out phrases are left out, because Find phrases this chat has worn out is off. It is on the Guardrails tab."
          : wornWhy === "few"
            ? "The worn-out phrases are left out, because there are fewer than " + (cfg.wornLeast || 3) + " replies before this one to compare."
            : "The worn-out phrases are left out, because no phrase is in " + (cfg.wornLeast || 3) + " or more of the replies before this one yet.";
      const left = note(said);
      left.setAttribute("data-arf-preview", "worn");
      wrap.appendChild(left);
    }

    const msgs = Array.isArray(preview.messages) ? preview.messages : [];
    let chars = 0;
    for (const m of msgs) chars += String((m && m.content) || "").length;
    // Counted on the way here where the tokenizer is. An older panel, or a host
    // whose tokenizer would not answer, leaves the estimate in place rather
    // than leaving the line off.
    const tok = preview.tokens && typeof preview.tokens === "object" ? preview.tokens : null;
    const totalTokens = tok ? Number(tok.total) || 0 : Math.ceil(chars / 4);
    const counted = tok ? !!tok.counted : false;
    // What each block came to, largest first. Which block is costing you is the
    // question this card exists to answer, and a list in prompt order buries a
    // lorebook the size of everything else halfway down it.
    const parts: Array<{ name: string; tokens: number }> =
      tok && Array.isArray(tok.parts)
        ? tok.parts
            .map((x: any) => ({
              name: String((x && x.name) || "").trim() || "a block with no name",
              tokens: Number(x && x.tokens) || 0,
            }))
            .sort((a: any, b: any) => b.tokens - a.tokens)
        : [];
    const size =
      msgs.length +
      (msgs.length === 1 ? " message, " : " messages, ") +
      tokenWord(totalTokens, counted) +
      ", " +
      chars.toLocaleString() +
      " characters";

    if (previewRaw) {
      wrap.appendChild(note(size + ". This is the request as a refine of this reply would send it, apart from anything named above."));
      wrap.appendChild(el("div", "arf-well arf-scroll arf-mono arf-tall", previewAsRaw(preview)));
      return wrap;
    }

    wrap.appendChild(
      note(
        size +
          (preview.real ? "" : ", with a stand-in where your reply would go, since no reply was found on screen"),
      ),
    );
    // What this one would cost, before it is spent. What comes back cannot be
    // known until it arrives, so it is taken as the same size as the passage:
    // a rewrite is the passage said better, and the length limits are what keep
    // that true.
    // A first pass on a model setup of its own is priced at that setup's
    // prices, not the Model tab's.
    const own = preview.prices && typeof preview.prices === "object" ? preview.prices : null;
    const priceIn = own ? Number(own.in) || 0 : Number(cfg.costIn) || 0;
    const priceOut = own ? Number(own.out) || 0 : Number(cfg.costOut) || 0;
    if (priceIn > 0 || priceOut > 0) {
      // The passage is counted on its own and comes down with the request, so
      // this does not depend on where in the order the block holding it sits.
      const back = tok && Number(tok.passage) > 0 ? Number(tok.passage) : Math.ceil(chars / 4);
      const one = (totalTokens / 1e6) * priceIn + (back / 1e6) * priceOut;
      // Which half of the sum is real. One price left at 0 is not a cost of
      // nothing on that side, it is a price nobody has given, and a total that
      // leaves half out is worse than one that says what it covers.
      const covers =
        priceIn <= 0
          ? " Only what the model writes back is priced, since the input price is 0."
          : priceOut <= 0
            ? " Only what is sent is priced, since the output price is 0."
            : " What comes back is taken as the same size as the passage.";
      wrap.appendChild(
        note(
          "About " +
            money(one) +
            " for this refine, or " +
            money(one * 100) +
            " across a hundred replies, at the prices " +
            (own ? "in the model setup " + String(preview.setup || "") : "on the Model tab") +
            "." +
            covers,
        ),
      );
    }
    // Where the tokens are going, block by block. This is the part worth having
    // before a change: a lorebook or a chat history that is two thirds of
    // every request does not look like anything in the messages below.
    if (parts.length) {
      const box = el("div", "arf-block");
      box.appendChild(el("div", "arf-note", "Where the tokens go"));
      for (const one of parts) {
        const row = el("div", "arf-between");
        row.appendChild(el("span", "arf-note", one.name));
        row.appendChild(
          el(
            "span",
            "arf-lab arf-mono",
            one.tokens.toLocaleString() +
              (totalTokens ? "  " + Math.round((one.tokens / totalTokens) * 100) + "%" : ""),
          ),
        );
        box.appendChild(row);
      }
      wrap.appendChild(box);
    }
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      const body = String((m && m.content) || "");
      const one = el("div", "arf-block");
      const head = el("div", "arf-between");
      head.appendChild(el("span", "arf-lab arf-mono", String((m && m.role) || "system")));
      head.appendChild(el("span", "arf-pill arf-mono", body.length.toLocaleString() + " chars"));
      one.appendChild(head);
      one.appendChild(el("div", "arf-well arf-scroll arf-mono", body));
      wrap.appendChild(one);
    }
    // The rest of the call, which is part of what gets sent and is otherwise
    // spread across two other tabs.
    const extras: string[] = [];
    if (preview.setup) extras.push("Model setup: " + String(preview.setup) + ", for pass 1");
    extras.push(
      "Connection: " +
        (preview.connectionId
          ? (connections.find((c) => c.id === preview.connectionId) || ({} as any)).name ||
            preview.connectionId
          : "the one you are chatting with"),
    );
    extras.push(
      "Thinking: " +
        (!preview.reasoning
          ? "whatever your connection is set to"
          : preview.reasoning.source === "off"
            ? "off"
            : "on, " + String(preview.reasoning.effort || "low") + " effort"),
    );
    extras.push(
      "Samplers: " +
        (preview.parameters
          ? Object.keys(preview.parameters)
              .map((k) => k + " " + preview.parameters[k])
              .join(", ")
          : "left to the connection"),
    );
    wrap.appendChild(el("div", "arf-well arf-dim arf-mono", extras.join("\n")));
    return wrap;
  }

  // The request as JSON, which is what a provider is actually handed.
  function previewAsRaw(p: any): string {
    try {
      const body: any = { messages: Array.isArray(p.messages) ? p.messages : [] };
      if (p.connectionId) body.connection_id = p.connectionId;
      if (p.parameters) body.parameters = p.parameters;
      if (p.reasoning) body.reasoning = p.reasoning;
      return JSON.stringify(body, null, 2);
    } catch (_) {
      return "This request could not be laid out as data. The rendered view still has it.";
    }
  }

  function previewAsText(p: any): string {
    const msgs = Array.isArray(p && p.messages) ? p.messages : [];
    return msgs
      .map((m: any) => "[" + String((m && m.role) || "") + "]\n" + String((m && m.content) || ""))
      .join("\n\n");
  }

  // ---- Model ----
  function buildConnectionCard(): HTMLElement {
    const wrap = card(
      "Which model refines",
      "A refine is a second model call on every reply, so these decide what it costs. They default to the cheap answer.",
    );
    for (const f of COST_FIELDS) wrap.appendChild(fieldRow(f));
    // Every cost on this panel is worked out here, so the one place to say what
    // it is worth is under the boxes that set it. Left off when no price is
    // typed, since nothing is being worked out to caveat.
    if (hasPrices())
      wrap.appendChild(
        note(
          "Every cost here is an estimate, not your bill. It prices every token at the full rate, so a provider discount, such as for cached tokens, makes the real cost lower. It is worked out from the prompt this extension builds, so anything your provider adds around it is left out. Lumiverse counts the tokens with its own tokenizer for the model, and your provider may count them differently.",
        ),
      );
    if (lostConnection())
      wrap.appendChild(
        bad(
          "The connection this is pointed at is not on your account any more, so nothing can be refined until you pick another one above.",
        ),
      );
    return wrap;
  }

  // Two-model mode. The second model is asked through one of the reader's
  // Decision connections in Lumiverse, which keeps the address and the key, so
  // nothing secret passes through this panel.
  let jevSaid = "";
  let jevAsk = "";
  // When Test was pressed, so its notification can say how long the answer
  // took. 0 when no test is waiting.
  let jevTestAt = 0;
  // While a test waits: the seconds are counted on the line under Test, and
  // after JEV_TEST_WAIT_S it is given up.
  const JEV_TEST_WAIT_S = 60;
  let jevTick: any = null;
  const jevAsking = () => "Asking " + whoName() + " one small question. " + Math.floor((Date.now() - jevTestAt) / 1000) + " s";
  function jevTestDone() {
    if (jevTick) clearInterval(jevTick);
    jevTick = null;
    jevTestAt = 0;
    jevAsk = "";
  }
  disposers.push(() => {
    if (jevTick) clearInterval(jevTick);
    jevTick = null;
  });

  // What stops the second model being asked, in words, or "" when nothing
  // does. Every one of these leaves each reply refined as it is with one model.
  // What stops the Decision connection being asked, in plain words, or
  // empty. `then` says what happens meanwhile, for the card it is shown on.
  function decisionProblem(then = " Until then, every reply is refined as it is with one model."): string {
    if (decisions.state === "old") return "This Lumiverse has no Decision connections for extensions. Update Lumiverse to use them." + then;
    if (decisions.state === "refused" || (!hasPerm("decisions") && granted))
      return "The Decision models permission is refused, so no Decision model can be asked." + then;
    if (decisions.state === "failed") return "Could not list your Decision connections: " + (decisions.why || "no reason given") + "." + then;
    if (decisions.state !== "ok") return "";
    if (!decisions.list.length)
      return "You have no Decision connections yet. Add one under Decision models in Lumiverse's Connections panel." + then;
    if (lostDecision()) return "The Decision connection picked is gone. Pick another one above." + then;
    const use = decisionInUse();
    if (!use) return "None of your Decision connections is the default. Pick one above, or set a default in Lumiverse." + then;
    if (!use.hasKey) return "That Decision connection has no key saved. Add its key in Lumiverse's Connections panel." + then;
    return "";
  }

  function buildJudgeCard(): HTMLElement {
    const wrap = card(
      "One model or two",
      "With two, a small second model reads each reply first. Only the replies it flags are sent to the refine model.",
      cfg.judgeMode === "two" ? "two" : "one",
    );
    // The answer to Test is about the connection picked in this card.
    wrap.setAttribute("data-arf-said-area", "");
    const checksAt = JUDGE_FIELDS.findIndex((f) => f.key === "judgeChecks");
    for (const f of JUDGE_FIELDS.slice(0, checksAt)) wrap.appendChild(fieldRow(f));

    // Always built, and hidden while nothing is wrong, so a pick or a new
    // list that brings it up opens it like any other row rather than popping
    // it in.
    const problem = decisionProblem();
    const n = bad(problem || " ");
    n.setAttribute("data-arf-decision", "problem");
    wrap.appendChild(hangsOff(n, () => cfg.judgeMode === "two" && !!decisionProblem(), "decision problem"));

    // One small question with nothing from any chat in it, so the connection
    // can be checked before a reply depends on it.
    const testRow = el("div", "arf-col");
    testRow.setAttribute("data-arf-jevtest", "1");
    const acts = el("div", "arf-row");
    const test = button("Test", false);
    test.setAttribute("data-arf-jev", "test");
    // Off while a test is waiting, so it cannot be asked twice at once.
    test.disabled = !!problem || decisions.state !== "ok" || !!jevTestAt;
    test.style.opacity = test.disabled ? "0.45" : "1";
    test.addEventListener("click", () => {
      if (jevTestAt) return;
      jevAsk = newId();
      jevTestAt = Date.now();
      jevSaid = jevAsking();
      // The seconds count while it waits, so nothing takes the line away.
      sayLine("jev", null);
      send({ type: "jev_test", requestId: jevAsk });
      if (jevTick) clearInterval(jevTick);
      jevTick = setInterval(() => {
        if (!jevTestAt) return;
        if (Date.now() - jevTestAt >= JEV_TEST_WAIT_S * 1000) {
          jevTestDone();
          jevSaid = WhoName() + " did not answer in " + JEV_TEST_WAIT_S + " s.";
          sayLine("jev", jevSaid, false, () => (jevSaid = ""));
          log("judge", "The test of " + whoName() + " got no answer in " + JEV_TEST_WAIT_S + " s", true);
          paint();
          return;
        }
        jevSaid = jevAsking();
        const line = tab && tab.root ? (tab.root as HTMLElement).querySelector("[data-arf-jevsaid]") : null;
        if (line) line.textContent = jevSaid;
      }, 1000);
      paint();
    });
    acts.appendChild(test);
    testRow.appendChild(acts);
    // An answer goes at the next press or edit in the card, and the line
    // then says what Test does.
    const testSays = problem ? "" : "Test asks " + whoName() + " one small question, with nothing from any chat in it.";
    const said = note(jevSaid || testSays);
    said.setAttribute("data-arf-jevsaid", "1");
    said.setAttribute("data-arf-said", "jev");
    if (testSays) said.setAttribute("data-arf-said-after", testSays);
    if (said.textContent) testRow.appendChild(said);
    wrap.appendChild(hangsOff(testRow, () => cfg.judgeMode === "two", "decision test"));

    const [checksField, ...afterChecks] = JUDGE_FIELDS.slice(checksAt);
    wrap.appendChild(fieldRow(checksField));
    wrap.appendChild(builtInRow("judgeChecks", JUDGE_CHECKS, "What the second model checks", "jevchecks", () => cfg.judgeMode === "two", "checks"));
    for (const f of afterChecks) {
      wrap.appendChild(fieldRow(f));
      if (f.key === "judgeBeforeChecks")
        wrap.appendChild(
          builtInRow("judgeBeforeChecks", BEFORE_CHECKS, "What it compares", "jevbefore", () => cfg.judgeMode === "two" && !!cfg.judgeBefore, "checks"),
        );
      if (f.key === "judgeWornCheck")
        wrap.appendChild(
          builtInRow("judgeWornCheck", WORN_CHECK, "How it asks", "jevworn", () => cfg.judgeMode === "two" && !!cfg.judgeWorn, "checks"),
        );
      if (f.key === "judgeFoundLead")
        wrap.appendChild(
          builtInRow("judgeFoundLead", FOUND_LEAD, "What the refine model is told about the checks", "jevlead", () => cfg.judgeMode === "two"),
        );
    }
    // Where the findings go is a block on the Prompt tab, which is a long way
    // from here. Shown only while nothing is set up to take them. Built either
    // way, so it opens and closes with How many models.
    const found = note(
      "What " + whoName() + " finds is not passed to the refine model. To pass it on, switch on Checks Found on the Prompt tab, or add a block with {{checks_found}} in it.",
    );
    found.setAttribute("data-arf-jevfound", "off");
    wrap.appendChild(hangsOff(found, () => cfg.judgeMode === "two" && noJevFoundBlock(), "checks found note"));
    return wrap;
  }

  // Named setups for the Model tab, so somebody running more than one custom
  // connection can move between them in one go rather than resetting five
  // fields by hand every time.
  function buildSetupCard(): HTMLElement {
    const wrap = card(
      "Saved model setups",
      "Saves everything on this tab under one name: the connection, thinking, wait time and samplers. Your prompt is not part of it.",
      setups.length ? String(setups.length) : undefined,
    );

    const chosen = () => setups.find((x) => x.name === setupPick) || null;

    const sel = document.createElement("select");
    sel.className = "arf-field";
    sel.setAttribute("aria-label", "Saved model setups");
    sel.setAttribute("data-arf-field", "setupPick");
    const none = document.createElement("option");
    none.value = "";
    none.textContent = setups.length ? "Pick a setup" : "Nothing saved yet";
    sel.appendChild(none);
    for (const one of setups) {
      const op = document.createElement("option");
      op.value = one.name;
      op.textContent = one.name;
      sel.appendChild(op);
    }
    sel.value = setupPick;
    sel.addEventListener("change", () => {
      const was = setupPick;
      setupPick = sel.value;
      setupName = sel.value;
      setupSaid = sayLine("setup", null);
      // Picking loads it, the same as the presets above, so Update selected
      // cannot save one setup over another.
      const now = setups.find((x) => x.name === sel.value);
      if (now) loadSetup(now, was);
      paint();
    });
    wrap.appendChild(selectBox(sel));

    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "arf-field";
    nameIn.placeholder = "A name for this setup";
    nameIn.value = setupName;
    nameIn.setAttribute("aria-label", "Setup name");
    nameIn.setAttribute("data-arf-field", "setupName");
    nameIn.addEventListener("input", () => {
      setupName = nameIn.value;
    });
    wrap.appendChild(nameIn);

    const row = el("div", "arf-row");

    // Picking already loads, so this is for loading the one already picked a
    // second time, which is how you throw away changes and get the saved
    // numbers back.
    const load = button("Load it again", false);
    load.setAttribute("data-arf-setup", "load");
    load.disabled = !chosen();
    load.style.opacity = load.disabled ? "0.45" : "1";
    load.addEventListener("click", () => {
      const one = chosen();
      if (!one) return;
      loadSetup(one);
      paint();
    });

    const putBack = button("Put it back", false);
    putBack.setAttribute("data-arf-setup", "undo");
    putBack.addEventListener("click", () => {
      const back = setupUndo;
      if (!back) return;
      if (back.pick === setupPick && sameSettings(back.settings, setupFromNow())) {
        setupUndo = null;
        setupSaid = sayLine("setup", "This is already what was here before. Nothing changed.", true, () => (setupSaid = null));
        paint();
        return;
      }
      applySetup({ name: "", at: 0, settings: back.settings });
      setupPick = back.pick;
      setupName = back.pick;
      setupUndo = null;
      setupSaid = sayLine("setup", "Put back what was here before.", true, () => (setupSaid = null));
      log("setup", "put back what the model setup replaced", true);
      paint();
    });

    const asNew = button("Save as new", false);
    asNew.setAttribute("data-arf-setup", "new");
    asNew.addEventListener("click", () => {
      const name = String(setupName || "").trim();
      if (!name) {
        setupSaid = sayLine("setup", "Give it a name first.", false, () => (setupSaid = null));
        paint();
        return;
      }
      if (setups.some((x) => x.name === name)) {
        setupSaid = sayLine("setup", "There is already a setup called that. Use Update selected, or pick another name.", false, () => (setupSaid = null));
        paint();
        return;
      }
      setups.push({ name: name, at: Date.now(), settings: setupFromNow() });
      setups = setups.slice(-40);
      saveSetups();
      setupPick = name;
      setupUndo = null;
      setupSaid = sayLine("setup", "Saved " + name + ".", true, () => (setupSaid = null));
      paint();
    });

    const update = button("Update selected", false);
    update.setAttribute("data-arf-setup", "update");
    update.disabled = !chosen();
    update.style.opacity = update.disabled ? "0.45" : "1";
    update.addEventListener("click", () => {
      const one = chosen();
      if (!one) return;
      if (sameSettings(one.settings, setupFromNow())) {
        setupSaid = sayLine("setup", one.name + " already holds these settings. Nothing changed.", true, () => (setupSaid = null));
        paint();
        return;
      }
      one.settings = setupFromNow();
      one.at = Date.now();
      saveSetups();
      setupUndo = null;
      setupSaid = sayLine("setup", "Updated " + one.name + ".", true, () => (setupSaid = null));
      paint();
    });

    const rename = button("Rename selected", false);
    rename.setAttribute("data-arf-setup", "rename");
    rename.disabled = !chosen();
    rename.style.opacity = rename.disabled ? "0.45" : "1";
    rename.addEventListener("click", () => {
      const one = chosen();
      const name = String(setupName || "").trim();
      if (!one) return;
      if (!name) {
        setupSaid = sayLine("setup", "Put the new name in the box first.", false, () => (setupSaid = null));
        paint();
        return;
      }
      if (name === one.name) {
        setupSaid = sayLine("setup", "That is already its name. Type a different one.", false, () => (setupSaid = null));
        paint();
        return;
      }
      if (setups.some((x) => x.name === name)) {
        setupSaid = sayLine("setup", "There is already a setup called that. Pick another name.", false, () => (setupSaid = null));
        paint();
        return;
      }
      one.name = name;
      saveSetups();
      setupPick = name;
      // The same as a preset: only the name changes, and the Model tab may
      // hold more than the setup does.
      const same = sameSettings(one.settings, setupFromNow());
      setupSaid = sayLine(
        "setup",
        same ? "Renamed." : "Renamed. Only the name changed, so your changes are not saved in it yet.",
        same,
        () => (setupSaid = null),
      );
      paint();
    });

    const drop = button("Delete", false);
    drop.className += " arf-danger";
    drop.setAttribute("data-arf-setup", "delete");
    drop.disabled = !chosen();
    drop.style.opacity = drop.disabled ? "0.45" : "1";
    drop.addEventListener("click", () => {
      const one = chosen();
      if (!one) return;
      askFirst(
        "setup:" + one.name,
        {
          title: "Delete setup",
          message: "Delete the setup " + one.name + "? There is no undo.",
          confirmLabel: "Delete",
          // Deletes, so it is drawn as danger.
          variant: "danger",
        },
        "Press Delete again to remove " + one.name + ".",
        () => {
          setups = setups.filter((x) => x !== one);
          saveSetups();
          setupPick = "";
          setupName = "";
          setupSaid = sayLine("setup", "Deleted " + one.name + ".", true, () => (setupSaid = null));
          paint();
        },
      );
    });

    if (setupUndo) row.appendChild(putBack);
    // Split the same way as the preset card's buttons, for the same reason.
    row.appendChild(load);
    row.appendChild(heldTogether(update, drop));
    wrap.appendChild(row);
    const named = el("div", "arf-row");
    named.appendChild(asNew);
    named.appendChild(rename);
    wrap.appendChild(named);

    // What the chosen one would actually do, since the fields below are what
    // is loaded now and not what is about to be.
    const one = chosen();
    if (one) {
      const named = (id: string) => {
        if (!id) return "the model you are chatting with";
        const c = connections.find((x) => x.id === id);
        return c ? (c.name || c.provider || "a connection") + (c.model ? " (" + c.model + ")" : "") : "a connection that is gone";
      };
      const set = SAMPLER_FIELDS.filter(
        (f) => one.settings.samplers && one.settings.samplers[f.id] != null,
      ).length;
      const what = note(
          "Refines with " + named(String(one.settings.connectionId || "")) + ". " +
            (one.settings.thinkingMode === "off"
              ? "No thinking."
              : one.settings.thinkingMode === "custom"
                ? "Thinking on " + String(one.settings.thinkingEffort || "low") + "."
                : "Thinking left to the connection.") +
            (set ? " " + set + (set === 1 ? " sampler" : " samplers") + " set." : " Samplers left alone."),
      );
      what.setAttribute("data-arf-setup-what", "1");
      wrap.appendChild(what);
      if (setupLost(one))
        wrap.appendChild(
          warn(
            "The connection this setup names is not on your account any more. Loading it would leave the refine pointed at nothing, so pick another connection above and update the setup.",
          ),
        );
    }
    if (setupSaid) {
      const said = note(setupSaid);
      said.setAttribute("data-arf-said", "setup");
      wrap.appendChild(said);
    }
    return wrap;
  }

  function buildSamplerCard(): HTMLElement {
    const set = SAMPLER_FIELDS.filter(
      (s) => cfg.samplers && cfg.samplers[s.id] != null && cfg.samplers[s.id] !== "",
    ).length;
    const wrap = card(
      "Samplers",
      "Leave these blank to use the values from the preset linked to the connection. A value you fill in is sent with the refine only, never with your chat.",
      set ? set + " set" : "all default",
    );
    wrap.appendChild(
      fold("Sampler values", (body) => {
        for (const s of SAMPLER_FIELDS) body.appendChild(samplerRow(s));
        const clear = button("Clear them all", false);
        clear.addEventListener("click", () => {
          cfg.samplers = {};
          persist(true);
          paint();
        });
        const clearRow = el("div", "arf-row");
        clearRow.appendChild(clear);
        body.appendChild(clearRow);
      }),
    );
    return wrap;
  }

  function samplerRow(s: {
    id: string;
    label: string;
    min: number;
    max: number;
    step: string;
    hint: string;
  }): HTMLElement {
    const wrap = el("div", "arf-col");
    // A sampler is a field like any other from here, so its description sits
    // behind the same "?" and its row is findable by the same search.
    wrap.setAttribute("data-arf-row", "sampler:" + s.id);
    wrap.appendChild(labelRow({ label: s.label, hint: s.hint }));
    const box = document.createElement("input");
    box.type = "number";
    box.min = String(s.min);
    box.max = String(s.max);
    box.step = s.step;
    box.className = "arf-field";
    box.placeholder = "Leave to the connection";
    box.setAttribute("aria-label", s.label);
    box.setAttribute("data-arf-field", "sampler:" + s.id);
    const held = cfg.samplers && cfg.samplers[s.id];
    box.value = held == null || held === "" ? "" : String(held);
    box.addEventListener("change", () => {
      const next = Object.assign({}, cfg.samplers || {});
      const raw = String(box.value).trim();
      // Cleared means handing it back to the connection, which is not the same
      // as sending zero, so the key goes rather than being set to 0.
      if (!raw) delete next[s.id];
      else {
        let v = Number(raw);
        if (!Number.isFinite(v)) {
          delete next[s.id];
          box.value = "";
        } else {
          v = Math.min(s.max, Math.max(s.min, v));
          next[s.id] = v;
          box.value = String(v);
        }
      }
      cfg.samplers = next;
      persist(true);
    });
    wrap.appendChild(box);
    if (s.hint) (wrap as any)._arfHint = s.hint;
    return wrap;
  }

  // The way back to the built-in text of a box, beside the box. Resetting the
  // whole part it belongs to would move every other setting in it too, which
  // is more than somebody who mistyped a line wants.
  // The checks a reader can add, in a fold under What the second model
  // checks. Each is shown in full, and Add them puts in the ones the box does
  // not already hold, at the end.
  function builtInRow(key: string, list: string, label: string, tag: string, shows: () => boolean, what: "checks" | "text" = "text"): any {
    const these = what === "checks" ? "the built-in checks" : "the built-in text";
    const row = el("div", "arf-row");
    const builtIn = button("Use " + these, false);
    builtIn.setAttribute("data-arf-" + tag, "builtin");
    const said = el("span", "arf-note");
    said.setAttribute("data-arf-" + tag, "said");
    said.setAttribute("data-arf-said", tag);
    said.hidden = true;
    builtIn.addEventListener("click", () => {
      if (sameAsWas((cfg as any)[key], list)) {
        alreadyBuiltIn(said, (what === "checks" ? "These are already " : "This is already ") + these + ". Nothing changed.");
        return;
      }
      askFirst(
        tag,
        {
          title: "Use " + these,
          message: "Replace what is in " + label + " with " + these + "? What you wrote there is not kept.",
          confirmLabel: "Replace",
          // What you wrote is lost, so it is drawn as danger.
          variant: "danger",
        },
        "Press Use " + these + " again to replace yours.",
        () => {
          // The box shows the built-in text again, so no notification is sent.
          (cfg as any)[key] = list;
          persist(true);
          paint();
        },
      );
    });
    row.appendChild(builtIn);
    row.appendChild(said);
    return hangsOff(row, shows, tag);
  }

  // ---- Guardrails, the tab with the id "limits" ----
  function buildProtectCard(): HTMLElement {
    const wrap = card(
      "Protecting what is not prose",
      "A model asked to improve writing can change color tags, code blocks or image links. These keep that kind of text exactly as it was.",
    );
    wrap.appendChild(
      fieldRow({
        key: "protectOn",
        label: "Hide markup from the model",
        type: "bool",
        hint: "On by default. Tags, code and image links are swapped out while the model works, then put back. A rewrite that loses one is dropped.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "protectInline",
        label: "Hide plain italic and bold too",
        type: "bool",
        needs: { key: "protectOn" },
        hint: "Off by default. Also hides plain tags like <i> and <b>. This leaves gaps in the sentences the model reads.",
      }),
    );
    wrap.appendChild(
      fieldRow(PROTECT_NOTE_FIELD),
    );
    wrap.appendChild(
      builtInRow("protectNote", PROTECT_NOTE, "What the model is told about the stand-ins", "protectnote", () => !!cfg.protectOn),
    );
    wrap.appendChild(
      fieldRow({
        key: "protectThinking",
        label: "Keep the reply's own reasoning out of the refine",
        type: "bool",
        hint: "On by default. Thinking left in the reply is taken out before the refine and put back after, so it is not rewritten.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "stripAnswerThinking",
        label: "Keep the refiner's own reasoning out of your chat",
        type: "bool",
        hint: "On by default. Stops the refining model's own thinking from being saved into your chat with the rewrite.",
      }),
    );
    // Folded. Three lists of text that most readers never open, sitting in
    // front of the switches everybody does. A search still reaches inside,
    // because fold opens itself while one is running.
    wrap.appendChild(
      hangsOff(
        fold("Reasoning tag names your model uses", (body) => {
          body.appendChild(
            fieldRow({
              key: "thinkTags",
              label: "Extra thinking tag names",
              type: "lines",
              hint: "Optional. One name per line, or several with commas. The common thinking tags are already known.",
              placeholder: "plan, aside",
            }),
          );
        }),
        "protectThinking",
      ),
    );
    wrap.appendChild(
      hangsOff(
        fold("Patterns of your own", (body) => {
          for (const f of SHIELD_FIELDS)
            body.appendChild(fieldRow({ ...f, needs: undefined, under: false }));
        }),
        "protectOn",
      ),
    );
    if (shieldBad.length)
      wrap.appendChild(
        bad(
          "These patterns could not be read and are doing nothing: " + shieldBad.join("; "),
        ),
      );
    // Built either way and hidden while protection is on, so the switch opens
    // and closes it where it stands.
    wrap.appendChild(
      hangsOff(
        warn("With this off, a rewrite can change or drop any formatting in your replies, and nothing warns you."),
        () => !cfg.protectOn,
        "protection off warning",
      ),
    );
    return wrap;
  }

  // Reading the answer, and watching it arrive. These sat in the protection
  // card, where they read as three more things being hidden from the model.
  // Nothing here hides anything.
  function buildReadCard(): HTMLElement {
    const wrap = card(
      "Reading the answer",
      "How the rewrite is taken out of what comes back, and whether you can watch it arrive.",
    );
    wrap.appendChild(
      fieldRow({
        key: "wrapOutput",
        label: "Take the answer from between the tags",
        type: "bool",
        hint: "On by default. When the answer has <REFINED> tags, only the text between them is saved. Off, the whole answer is saved.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "requireTags",
        label: "Drop an answer with no tags",
        type: "bool",
        needs: { key: "wrapOutput" },
        under: true,
        hint: "On by default. When your prompt asks for <REFINED> tags and the answer has none, the rewrite is thrown away.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "answerEdits",
        label: "Answer with edits",
        type: "bool",
        hint: "Off by default. The model sends only its changes, and they are made for it. Every word it does not quote stays as it was.",
      }),
    );
    wrap.appendChild(fieldRow(EDITS_FORMAT_FIELD));
    wrap.appendChild(
      builtInRow("editsFormat", EDITS_FORMAT, "How the model is told to write its edits", "editsformat", () => !!cfg.answerEdits),
    );
    // A prompt with no block for the edits asks for the whole passage, and
    // the switch would seem to do nothing. Built either way, so it opens and
    // closes with the switch.
    const noEdits = note(
      "No block in your prompt has {{edits_format}} in it, so the model is still asked for the whole passage. Load a built-in prompt again, or add a block with {{edits_format}} in it.",
    );
    noEdits.setAttribute("data-arf-editsblock", "missing");
    wrap.appendChild(hangsOff(noEdits, () => !!cfg.answerEdits && noEditsBlock(), "no edits block note"));
    wrap.appendChild(
      fieldRow({
        key: "streamProgress",
        label: "Say how much has come back",
        type: "bool",
        hint: "On by default. Streams the refine so the line under the switch can count what has arrived. The answer is judged when it is complete either way.",
      }),
    );
    return wrap;
  }

  // What goes under Send a note when it asks again: who the notes come from,
  // then the four notes in one fold, each with a way back to its built-in
  // text.
  function buildAskNotes(): HTMLElement[] {
    const role = GUARD_FIELDS.find((f) => f.key === "askNoteRole") as Field;
    const texts: Array<[string, string, string]> = [
      ["askNoteRefused", ASK_NOTE_REFUSED, "asknoterefused"],
      ["askNoteSoftened", ASK_NOTE_SOFTENED, "asknotesoftened"],
      ["askNoteEmpty", ASK_NOTE_EMPTY, "asknoteempty"],
      ["askNoteBroken", ASK_NOTE_BROKEN, "asknotebroken"],
    ];
    const shows = () => fieldShows(role);
    const notes = hangsOff(
      fold("What the notes say", (body) => {
        for (const [key, builtIn, tag] of texts) {
          const f = GUARD_FIELDS.find((g) => g.key === key) as Field;
          body.appendChild(fieldRow({ ...f, under: false }));
          body.appendChild(builtInRow(key, builtIn, f.label, tag, shows));
        }
      }),
      shows,
      "ask notes",
    );
    return [fieldRow(role), notes];
  }

  function buildGuardCard(): HTMLElement {
    const wrap = card(
      "What it refuses to save",
      "A rewrite that fails one of these checks is thrown away, and the reply stays as it was. The Log says which check stopped it. Each one can be switched off.",
    );
    for (const f of LIMIT_FIELDS.filter((f) => f.key === "maxGrowthPct" || f.key === "minShrinkPct"))
      wrap.appendChild(fieldRow(f));
    // The switches stay in front. What each one measures by is a number and a
    // word list, which belong behind a fold with the rest of the tuning.
    // Only the sanitizing check's tuning goes in the fold. Any other row that
    // waits on a switch, such as How many at once, sits straight under that
    // switch, where it shows as soon as the switch is on.
    const softens = (f: any) => !!f.under && !!f.needs && f.needs.key === "guardSoften";
    for (const f of GUARD_FIELDS) {
      if (f.under) continue;
      wrap.appendChild(fieldRow(f));
      for (const c of GUARD_FIELDS)
        if (c.under && !softens(c) && c.needs && c.needs.key === f.key) {
          wrap.appendChild(fieldRow(c));
          if (c.key === "askNote") for (const n of buildAskNotes()) wrap.appendChild(n);
        }
    }
    // Built whole and hidden as one, rather than built from whichever checks
    // happen to be on. Filtering here meant switching a check rebuilt the card
    // around its tuning, so the rows arrived and left between two frames with
    // nothing to watch, and the fold itself came and went the same way.
    const tuning = GUARD_FIELDS.filter(softens);
    if (tuning.length)
      wrap.appendChild(
        hangsOff(
          fold("What counts as sanitizing", (body) => {
            // Each keeps the switch it waits on, so one going off takes its own
            // rows with it while the fold stays for the others.
            for (const f of tuning) body.appendChild(fieldRow({ ...f, under: false }));
          }),
          () => tuning.some((f) => fieldShows(f)),
          "softening tuning",
        ),
      );
    // Built either way, so turning the last of the three off opens it where
    // it stands.
    wrap.appendChild(
      hangsOff(
        warn(
          "Every check on what the answer says is off. A refusal written by the model can now be saved over your reply, and the length limits are all that is left.",
        ),
        () => !cfg.guardRefusal && !cfg.guardPreamble && !cfg.guardSoften,
        "answer checks off warning",
      ),
    );
    return wrap;
  }

  function buildSafetyCard(): HTMLElement {
    const wrap = card("Before it writes");
    for (const f of LIMIT_FIELDS.filter(
      (f) => f.key !== "maxGrowthPct" && f.key !== "minShrinkPct" && f.key !== "toast",
    )) {
      wrap.appendChild(fieldRow(f));
      // Straight under the switch it belongs to rather than at the foot of the
      // card. A selector box three settings away from the thing it answers for
      // is a box nobody connects to that thing.
      if (f.key === "asSwipe") wrap.appendChild(buildSwipeChild());
      if (f.key === "refineGreeting")
        wrap.appendChild(
          hangsOff(
            bad(
              "The greeting is written by the card's author. A refine rewrites it, and can change its formatting or what it says. Put it back can undo it while Keep what a refine replaced is on.",
            ),
            "refineGreeting",
            "greeting warning",
          ),
        );
    }
    return wrap;
  }

  // Cut filler: the Decision model is asked about each sentence of a reply,
  // and the sentences it is sure enough are filler are taken out whole.
  function buildFillerCard(): HTMLElement {
    const wrap = card(
      "Cut filler",
      "Sentences your Decision model is sure are filler are taken out of each new reply. Nothing is rewritten.",
    );
    wrap.setAttribute("data-arf-filler", "1");
    wrap.appendChild(
      fieldRow({
        key: "fillerOn",
        label: "Cut filler from each reply",
        type: "bool",
        hint: "Off by default. On, each new reply's sentences go to your Decision model in one call, which costs one Decision call per reply.",
      }),
    );
    // Its connection first, with what is wrong with it under it. Built
    // either way and hidden while nothing is wrong, like the one on the
    // Model tab.
    wrap.appendChild(fieldRow(FILLER_CONNECTION));
    const fillerThen = " Until then, Cut filler cuts nothing.";
    const fillerProblem = bad(decisionProblem(fillerThen) || " ");
    fillerProblem.setAttribute("data-arf-decision", "filler");
    wrap.appendChild(hangsOff(fillerProblem, () => !!cfg.fillerOn && !!decisionProblem(fillerThen), "filler decision problem"));
    for (const f of FILLER_FIELDS) {
      wrap.appendChild(fieldRow(f));
      // Each question's button for the built-in text sits straight under its box.
      if (f.key === "fillerCheck")
        wrap.appendChild(builtInRow("fillerCheck", FILLER_CHECK, "What it asks about each sentence", "fillercheck", () => !!cfg.fillerOn));
      if (f.key === "fillerEndCheck")
        wrap.appendChild(
          builtInRow("fillerEndCheck", FILLER_END_CHECK, "What it asks about the end of a sentence", "fillerendcheck", () => !!cfg.fillerOn && !!cfg.fillerEnds),
        );
    }
    const where = note("The Log shows each cut and how sure it was.");
    where.setAttribute("data-arf-filler-where", "1");
    wrap.appendChild(hangsOff(where, "fillerOn", "filler connection note"));
    return wrap;
  }

  // Fresh names: a stock name a reply gives someone or somewhere new is
  // changed to a real name that fits. The Decision model says what kind of
  // name it is and which naming tradition fits, and the name is picked from
  // the backend's lists.
  function buildNamesCard(): HTMLElement {
    const wrap = card(
      "Fresh names",
      "Stock names a model gives the characters and places it makes up are changed to real names that fit. Names already in the story are kept.",
    );
    wrap.setAttribute("data-arf-names", "1");
    wrap.appendChild(
      fieldRow({
        key: "namesOn",
        label: "Give new characters fresh names",
        type: "bool",
        hint: "Off by default. What it costs depends on How it works out each name.",
      }),
    );
    wrap.appendChild(fieldRow(NAMES_BY));
    wrap.appendChild(fieldRow(NAMES_CONNECTION));
    const asks = () => !!cfg.namesOn && cfg.namesBy !== "free";
    const namesThen = " Until then, Fresh names changes only the names it can work out alone.";
    const namesProblem = bad(decisionProblem(namesThen) || " ");
    namesProblem.setAttribute("data-arf-decision", "names");
    wrap.appendChild(hangsOff(namesProblem, () => asks() && !!decisionProblem(namesThen), "names decision problem"));
    for (const f of NAMES_FIELDS) {
      wrap.appendChild(fieldRow(f));
      // Each box's button for the built-in text sits straight under it.
      if (f.key === "namesList")
        wrap.appendChild(builtInRow("namesList", NAMES_LIST, "Stock names", "nameslist", () => !!cfg.namesOn));
      if (f.key === "namesWhat")
        wrap.appendChild(builtInRow("namesWhat", NAMES_WHAT, "What it asks about each name", "nameswhat", asks));
      if (f.key === "namesWhere")
        wrap.appendChild(builtInRow("namesWhere", NAMES_WHERE, "What it asks about the naming tradition", "nameswhere", asks));
    }
    wrap.appendChild(
      hangsOff(
        fold("Naming traditions", (body) => {
          body.appendChild(note("The answers it can give. A name is picked from the people of the places named."));
          body.appendChild(partsPicker("namesFrom", NAME_TRADITIONS));
        }),
        "namesOn",
        "names traditions",
      ),
    );
    const where = note("The Log shows each name changed, and why.");
    wrap.appendChild(hangsOff(where, "namesOn", "names log note"));
    return wrap;
  }

  // Word swaps: each one a box with what to find, what to put instead, and
  // whether a chat keeps the same pick, under the switch for all of them.
  function buildSwapCard(): HTMLElement {
    const wrap = card(
      "Word swaps",
      "Words and phrases replaced in each reply with no model call, so they cost nothing.",
    );
    wrap.appendChild(
      fieldRow({
        key: "swapOn",
        label: "Swap words in each reply",
        type: "bool",
        hint: "Off by default. On, each new reply and each refine gets the swaps below. The Log says what was swapped.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "swapAsk",
        label: "Ask before swapping",
        type: "bool",
        needs: { key: "swapOn" },
        under: true,
        hint: "Off by default. On, a reply's swaps wait for your yes, the same way Ask before saving a refine does.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "swapCutMax",
        int: true,
        label: "Most of a reply a cut may take out (%)",
        type: "num",
        min: 1,
        max: 100,
        needs: { key: "swapOn" },
        under: true,
        hint: "30 by default. Counts swaps that take out a whole sentence or the end of one. A reply is never emptied.",
      }),
    );
    const under = hangsOff(el("div", "arf-col arf-under"), "swapOn", "word swaps");
    under.setAttribute("data-arf-swaps", "1");
    const list = el("div", "arf-col");
    under.appendChild(list);
    const swaps = (): Swap[] => (Array.isArray(cfg.swaps) ? cfg.swaps : []);
    // A long list of swaps is a long page to scroll. So each swap folds to
    // one line, what it finds and what it puts, and a search box above the
    // list shows only the swaps that hold what is typed.
    const findBox = document.createElement("input");
    findBox.type = "search";
    findBox.className = "arf-field";
    findBox.placeholder = "Search your swaps";
    findBox.setAttribute("aria-label", "Search your swaps");
    findBox.setAttribute("data-arf-swap-search", "1");
    findBox.value = swapSearch;
    const counted = el("div", "arf-note");
    counted.setAttribute("data-arf-swap-count", "1");
    const searchRow = el("div", "arf-col");
    searchRow.appendChild(findBox);
    searchRow.appendChild(counted);
    const swapText = (one: Swap) => (String(one.find || "") + "\n" + String(one.put || "")).toLowerCase();
    const filterSwaps = () => {
      const all = swaps();
      // In the page only once the list is long enough to need it.
      const wanted = all.length >= SWAP_SEARCH_FROM;
      if (wanted && !searchRow.parentNode) under.insertBefore(searchRow, list);
      else if (!wanted && searchRow.parentNode) searchRow.remove();
      const q = wanted ? findBox.value.trim().toLowerCase() : "";
      let shown = 0;
      for (const row of Array.from(list.children) as HTMLElement[]) {
        const one: Swap | undefined = (row as any)._arfSwap;
        if (!one) continue;
        const hit = !q || swapText(one).indexOf(q) >= 0;
        row.hidden = !hit;
        if (hit) shown++;
      }
      counted.textContent = q
        ? shown === 0
          ? "No swap holds that."
          : shown + " of " + all.length + " swaps."
        : all.length + (all.length === 1 ? " swap." : " swaps.");
    };
    findBox.addEventListener("input", () => {
      swapSearch = findBox.value;
      filterSwaps();
    });
    const add = button("Add a swap", false);
    add.setAttribute("data-arf-swap-add", "1");
    const sayFull = () => {
      add.disabled = swaps().length >= SWAPS_MAX;
    };
    const rowFor = (one: Swap): HTMLElement => {
      const box = el("div", "arf-block");
      box.setAttribute("data-arf-swap", "1");
      const save = (now: boolean) => {
        persist(now);
      };
      const area = (label: string, hint: string, part: "find" | "put", mark: string) => {
        const col = el("div", "arf-col");
        col.appendChild(labelRow({ label: label, hint: hint }));
        const ta = document.createElement("textarea");
        ta.className = "arf-field";
        ta.rows = 2;
        ta.setAttribute("aria-label", label);
        ta.setAttribute(mark, "1");
        ta.value = String(one[part] || "");
        ta.addEventListener("input", () => {
          one[part] = ta.value;
          save(false);
          const repaint = (box as any)._arfSwapHead;
          if (repaint) repaint();
          // What to take out shows only while there is nothing to put instead.
          if (part === "put") reveal();
        });
        ta.addEventListener("blur", () => {
          one[part] = ta.value;
          save(true);
        });
        col.appendChild(ta);
        return col;
      };
      // A tick box with its label and "?" on one row, at the foot of a swap.
      const tick = (label: string, hint: string, mark: string, read: () => boolean, write: (on: boolean) => void) => {
        const row = el("div", "arf-between");
        const left = el("div", "arf-labrow arf-grow");
        const tid = nextId();
        const tl = document.createElement("span");
        tl.className = "arf-lab";
        tl.id = tid + "-name";
        tl.textContent = label;
        left.appendChild(tl);
        const tq = hintButton(hint, label);
        if (tq) left.appendChild(tq);
        row.appendChild(left);
        const box = document.createElement("input");
        box.type = "checkbox";
        box.id = tid;
        box.className = "arf-box";
        box.setAttribute("aria-labelledby", tl.id);
        box.setAttribute(mark, "1");
        box.checked = read();
        box.addEventListener("change", () => {
          write(!!box.checked);
          save(true);
        });
        row.appendChild(box);
        return row;
      };
      box.appendChild(area("Find", "One word or phrase per line. Each is matched as whole words, with capitals ignored.", "find", "data-arf-swap-find"));
      box.appendChild(
        area("Put instead", "One choice per line, picked at random. Leave it empty to take the words out.", "put", "data-arf-swap-put"),
      );
      // What goes when there is nothing to put instead. Shown only then.
      const cutCol = hangsOff(el("div", "arf-col"), () => !String(one.put || "").trim(), "swap-cut");
      cutCol.setAttribute("data-arf-swap-cut-row", "1");
      cutCol.appendChild(
        labelRow({
          label: "What to take out",
          hint: "Only the words by default. The end of the sentence starts at the comma, dash or \"and\" before the words.",
        }),
      );
      const cutSel = document.createElement("select");
      cutSel.className = "arf-field";
      cutSel.setAttribute("aria-label", "What to take out");
      cutSel.setAttribute("data-arf-swap-cut", "1");
      for (const [value, text] of [
        ["words", "Only the words"],
        ["end", "The end of the sentence"],
        ["sentence", "The whole sentence"],
      ]) {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = text;
        cutSel.appendChild(o);
      }
      cutSel.value = one.cut === "end" || one.cut === "sentence" ? one.cut : "words";
      cutSel.addEventListener("change", () => {
        const v = cutSel.value;
        one.cut = v === "end" || v === "sentence" ? v : "words";
        save(true);
      });
      cutCol.appendChild(selectBox(cutSel));
      box.appendChild(cutCol);
      const foot = el("div", "arf-between");
      const left = el("div", "arf-labrow arf-grow");
      const id = nextId();
      const lab = document.createElement("span");
      lab.className = "arf-lab";
      lab.id = id + "-name";
      lab.textContent = "Keep the same pick in a chat";
      left.appendChild(lab);
      const q = hintButton(
        "On by default. A word swapped in a chat gets the same choice in every later reply, so a name stays the same.",
        "Keep the same pick in a chat",
      );
      if (q) left.appendChild(q);
      foot.appendChild(left);
      const same = document.createElement("input");
      same.type = "checkbox";
      same.id = id;
      same.className = "arf-box";
      same.setAttribute("aria-labelledby", lab.id);
      same.setAttribute("data-arf-swap-same", "1");
      same.checked = one.same !== false;
      same.addEventListener("change", () => {
        one.same = !!same.checked;
        save(true);
      });
      foot.appendChild(same);
      box.appendChild(foot);
      box.appendChild(
        tick(
          "Leave dialogue alone",
          "Off by default. On, the words are left as they are inside quotation marks.",
          "data-arf-swap-notalk",
          () => one.noTalk === true,
          (on) => {
            one.noTalk = on;
          },
        ),
      );
      const end = el("div", "arf-row");
      end.appendChild(el("span", "arf-grow"));
      const drop = button("Delete", false);
      drop.className += " arf-danger";
      drop.setAttribute("data-arf-swap-delete", "1");
      const named = () => {
        const first = String(one.find || "").split("\n").map((l) => l.trim()).filter(Boolean)[0];
        return first ? "the swap for " + first : "this swap";
      };
      drop.setAttribute("aria-label", "Delete " + named());
      drop.addEventListener("click", () => {
        askFirst(
          "swap:" + swaps().indexOf(one),
          {
            title: "Delete swap",
            message: "Delete " + named() + "? There is no undo.",
            confirmLabel: "Delete",
            // Deletes, so it is drawn as danger.
            variant: "danger",
          },
          "Press Delete again to remove this swap.",
          () => {
            foldAway(box, () => {
              cfg.swaps = swaps().filter((x) => x !== one);
              swapsOpen.delete(one);
              box.remove();
              persist(true);
              sayFull();
              filterSwaps();
            });
          },
        );
      });
      end.appendChild(drop);
      box.appendChild(end);
      // Everything above goes under a line that opens and closes it.
      const rest = el("div", "arf-col");
      while (box.firstChild) rest.appendChild(box.firstChild);
      const head = document.createElement("button");
      head.type = "button";
      head.className = "arf-swaphead";
      head.setAttribute("data-arf-swap-head", "1");
      const caret = el("span", "arf-blockfold", "");
      const sum = el("span", "arf-swapsum", "");
      head.appendChild(caret);
      head.appendChild(sum);
      const paintHead = () => {
        const open = swapsOpen.has(one);
        caret.textContent = open ? CARET_OPEN : CARET_SHUT;
        head.setAttribute("aria-expanded", open ? "true" : "false");
        const lines = (t: any) => String(t || "").split("\n").map((l) => l.trim()).filter(Boolean);
        const finds = lines(one.find);
        const puts = lines(one.put);
        const first = finds[0] || "(nothing to find yet)";
        const more = finds.length > 1 ? " and " + (finds.length - 1) + " more" : "";
        sum.textContent = first + more + " \u2192 " + (puts.length ? puts.join(", ") : "taken out");
        head.title = sum.textContent;
      };
      paintHead();
      (box as any)._arfSwapHead = paintHead;
      rest.hidden = !swapsOpen.has(one);
      head.addEventListener("click", () => {
        const open = !swapsOpen.has(one);
        if (open) swapsOpen.add(one);
        else swapsOpen.delete(one);
        paintHead();
        if (open) {
          const wasHidden = rest.hidden;
          rest.hidden = false;
          unfold(rest, wasHidden);
        } else if (!rest.hidden) {
          foldAway(rest, () => {
            if (!swapsOpen.has(one)) rest.hidden = true;
          });
        }
      });
      box.appendChild(head);
      box.appendChild(rest);
      (box as any)._arfSwap = one;
      return box;
    };
    for (const one of swaps()) list.appendChild(rowFor(one));
    filterSwaps();
    add.addEventListener("click", () => {
      if (swaps().length >= SWAPS_MAX) return;
      const one: Swap = { find: "", put: "", same: true, cut: "words", noTalk: false };
      cfg.swaps = swaps().concat([one]);
      // A new swap starts open, and the search is cleared so it can be seen.
      swapsOpen.add(one);
      if (findBox.value) {
        findBox.value = "";
        swapSearch = "";
      }
      const box = rowFor(one);
      box.hidden = true;
      list.appendChild(box);
      box.hidden = false;
      unfold(box, true);
      persist(true);
      sayFull();
      filterSwaps();
      // The new Find box gets the cursor with a mouse only. On a touch
      // screen a box with the cursor in it opens the keyboard, which nobody
      // asked for by adding a swap.
      let touchy = lastPointer === "touch";
      try {
        if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) touchy = true;
      } catch (_) {}
      const first = box.querySelector("textarea") as HTMLTextAreaElement | null;
      if (first && !touchy)
        try {
          first.focus({ preventScroll: true } as any);
        } catch (_) {}
    });
    sayFull();
    const foot = el("div", "arf-row");
    foot.appendChild(add);
    under.appendChild(foot);
    wrap.appendChild(under);
    return wrap;
  }

  // Patterns the backend could not compile, named so a typo is visible instead
  // of being a region somebody believes is shielded and is not.
  let shieldBad: string[] = [];
  let historyBad: string[] = [];

  // Which try is running, for the line that says so.
  let retryAt = 0;
  let retryOf = 0;

  // The wait in front of a retry, when the provider would not take the call.
  // When it ends, and which of the allowed waits this is.
  let waitUntil = 0;
  let waitAt = 0;
  let waitOf = 0;
  // Whether the wait is the gap between automatic refines rather than a
  // provider that turned the call down. The two count down the same way and
  // mean different things.
  let waitGap = false;

  // What is happening right now, which the panel could not say before: it knew
  // it was busy and nothing else, so a refine that took forty seconds looked
  // the same as one that had failed.
  function buildLiveCard(): HTMLElement {
    const st = statusLine();
    const wrap = card("Right now", undefined, st.tone === "busy" ? "working" : st.text);
    const rows: Array<[string, string]> = [];
    rows.push(["Chat", lastChatId == null ? "none open" : String(lastChatId).slice(0, 8)]);
    rows.push(["Refines saved", String(tally.saved)]);
    rows.push(["Rewrites dropped", String(tally.dropped)]);
    rows.push(["Put back", String(tally.undone)]);
    if (lastRun)
      rows.push([
        "Last refine took",
        (lastRun.ms / 1000).toFixed(1) + "s, " + (lastRun.ok ? "saved" : "dropped"),
      ]);
    // What that one actually put through the model, rather than what a preview
    // reckoned beforehand. A dropped rewrite is on this line too: the call was
    // made and paid for whether or not anything was saved.
    if (lastUsed) {
      // Input and output, the same two words the prices are named after, so a
      // reader can put the one against the other without translating.
      rows.push([
        "Last refine used",
        tokenWord(lastUsed.sent, lastUsed.counted) +
          " input, " +
          tokenWord(lastUsed.back, lastUsed.counted) +
          " output",
      ]);
      // The backend's figure where it sent one, since passes on different model
      // setups are priced at what each of those models charges.
      const spent = lastUsed.cost != null ? lastUsed.cost : costOf(lastUsed.sent, lastUsed.back);
      if (hasPrices() || spent > 0) rows.push(["Last refine cost", "about " + money(spent)]);
    }
    for (const [k, v] of rows) {
      const r = el("div", "arf-between");
      r.appendChild(el("span", "arf-note", k));
      r.appendChild(el("span", "arf-lab arf-mono", v));
      wrap.appendChild(r);
    }
    // What each pass of the last chain did. One before and one after, with three
    // calls somewhere in between, says a chain came out worse and never says
    // which link did it. Folded, because most refines are one pass and this is
    // only here when one was not.
    if (lastSteps.length > 1) {
      wrap.appendChild(el("div", "arf-rule"));
      wrap.appendChild(
        fold("What each pass changed", (body) => {
          body.appendChild(changedHead("Each pass, before and after"));
          for (let i = 0; i < lastSteps.length; i++) {
            const one = lastSteps[i];
            const head = el("div", "arf-between");
            head.appendChild(
              el("span", "arf-lab arf-grow", i + 1 + ". " + one.name + (one.setup ? ", on " + one.setup : "")),
            );
            // Measured rather than described. A pass that took a fifth out is
            // the thing a reader is looking for, and the number says it faster
            // than the marking does.
            const by = one.after.length - one.before.length;
            head.appendChild(
              el(
                "span",
                "arf-pill arf-mono",
                by === 0 ? "no change in length" : (by > 0 ? "+" : "") + by + " characters",
              ),
            );
            body.appendChild(head);
            body.appendChild(diffWell(one.before, one.after));
          }
        }),
      );
    }
    if (drops.size) {
      wrap.appendChild(el("div", "arf-rule"));
      wrap.appendChild(el("div", "arf-note", "Why rewrites were dropped"));
      const seen = Array.from(drops.values()).sort((a, b) => b.n - a.n);
      for (const one of seen.slice(0, 6)) {
        const r = el("div", "arf-between");
        r.style.alignItems = "flex-start";
        const why = el("span", "arf-note arf-grow", one.why);
        // An error from a host can be one long unbroken run, such as an
        // address, and has to wrap rather than run off a phone.
        why.style.overflowWrap = "anywhere";
        why.style.minWidth = "0";
        r.appendChild(why);
        r.appendChild(el("span", "arf-pill arf-mono", String(one.n)));
        wrap.appendChild(r);
      }
    }
    return wrap;
  }

  // Each check the second model answered about the last reply it read, as a bar against the
  // line, so somebody tuning the checks can see which one decided it and by
  // how much. Kept for the session only, like the Log.
  function buildJevCard(): HTMLElement {
    const last = jevLast;
    const wrap = card(
      "What " + whoName() + " decided",
      undefined,
      last
        ? last.test
          ? last.failed ? "test failed" : "test"
          : last.after
            ? last.failed ? "could not check" : last.refine ? "refined again" : "rewrite kept"
            : last.failed ? "could not decide" : last.refine ? "refined" : "left alone"
        : undefined,
    );
    wrap.setAttribute("data-arf-jevcard", "1");
    if (!last) {
      wrap.appendChild(note("Nothing yet. After " + whoName() + " reads a reply, each check and its score is shown here."));
      return wrap;
    }
    const when = new Date(last.at).toTimeString().slice(0, 8);
    const who = WhoName() + (last.model ? " (" + last.model + ")" : "");
    if (last.test) {
      wrap.setAttribute("data-arf-jevtest", last.failed ? "failed" : "ok");
      wrap.appendChild(
        note(
          last.failed
            ? "The test at " + when + " failed: " + last.why + "."
            : who + " answered the test at " + when + ". The test is one made-up question, not a reply from your chat. The cat does knock things off the table, so a score near 100% is right.",
        ),
      );
      if (last.test.through) {
        const sent = note("Asked through the Decision connection " + last.test.through + ".");
        sent.setAttribute("data-arf-jevsent", "1");
        sent.style.overflowWrap = "anywhere";
        wrap.appendChild(sent);
      }
    } else if (last.after) {
      wrap.appendChild(
        note(
          last.failed
            ? who + " could not read the rewrite at " + when + ": " + last.why + ". The rewrite was kept."
            : who + " read a rewrite at " + when + ". A check at " + last.over + "% or more means one more refine." +
              (last.refine ? " At least one did, so the reply was refined once more." : " None did, so the rewrite was kept."),
        ),
      );
    } else {
      wrap.appendChild(
        note(
          last.failed
            ? who + " could not decide at " + when + ": " + last.why + ". The reply was refined anyway."
            : who + " read a reply at " + when + ". A check at " + last.over + "% or more means refine." +
              (last.refine ? " At least one did, so the reply was refined." : " None did, so the reply was left alone."),
        ),
      );
      // Said where somebody looks when a reply they wanted refined was not.
      // The second model can miss a problem, and the way to refine this one
      // anyway is on the message itself.
      if (!last.failed && !last.refine) {
        const wrong = note(
          WhoName() + " can be wrong. To refine this reply anyway, press the refine button on the message. If it keeps missing one kind of problem, lower " +
            "Refine when a check reaches or add an example to that check.",
        );
        wrong.setAttribute("data-arf-jevwrong", "1");
        wrap.appendChild(wrong);
      }
    }
    for (const s of last.scores) {
      const hit = s.pct >= last.over;
      const row = el("div", "arf-col");
      row.setAttribute("data-arf-jevcheck", hit ? "over" : "under");
      const top = el("div", "arf-between");
      top.appendChild(el("span", "arf-note arf-grow" + (hit ? " arf-jevhit" : ""), s.check));
      top.appendChild(el("span", "arf-pill arf-mono", s.pct + "%"));
      row.appendChild(top);
      const bar = el("div", "arf-jevbar");
      bar.setAttribute("role", "img");
      bar.setAttribute("aria-label", s.pct + " percent" + (hit ? ", reached the line" : ""));
      const fill = el("span", hit ? "arf-jevfill arf-jevfill-hit" : "arf-jevfill");
      fill.style.width = s.pct + "%";
      bar.appendChild(fill);
      const line = el("span", "arf-jevline");
      line.style.left = last.over + "%";
      bar.appendChild(line);
      row.appendChild(bar);
      wrap.appendChild(row);
    }
    if (last.cost > 0) wrap.appendChild(note("Cost " + last.cost.toFixed(6) + "."));
    else if (last.test && !last.failed) wrap.appendChild(note("The provider reported no cost for it."));
    const t = jevTally;
    const sum = note(
      "Since this page opened, " + whoName() + " read " + t.read + (t.read === 1 ? " reply" : " replies") +
        " and left " + t.spared + " alone, so " + t.spared + (t.spared === 1 ? " refine was" : " refines were") + " not paid for." +
        (t.failed ? " It could not decide on " + t.failed + ", and those were refined." : "") +
        (t.rechecked
          ? " It read " + t.rechecked + (t.rechecked === 1 ? " rewrite" : " rewrites") + " and sent " + t.again + " back for one more refine."
          : "") +
        (t.cost > 0 ? " It cost " + t.cost.toFixed(6) + " in all." : ""),
    );
    sum.setAttribute("data-arf-jevtally", "1");
    // Only once a real reply is counted. A test alone would read as nothing
    // counted at all.
    if (t.read > 0) wrap.appendChild(sum);
    const rowB = el("div", "arf-row");
    const clear = button("Clear", false);
    clear.addEventListener("click", () => {
      // Everything under the card's heading leaves, then the card says
      // there is nothing yet.
      leaveThen(Array.from(wrap.children).filter((c: any) => !c.classList.contains("arf-cardh")));
      jevLast = null;
      jevTally.read = jevTally.spared = jevTally.failed = jevTally.cost = jevTally.rechecked = jevTally.again = 0;
      paint();
    });
    rowB.appendChild(clear);
    wrap.appendChild(rowB);
    return wrap;
  }

  // What the model wrote outside the rewrite in the last refine that finished.
  //
  // The card on the page shows this while it is being written and then the
  // before and after lands on top of it, which is a second of reading for
  // something worth more than a second. This is where it waits afterwards.
  function buildNotesCard(): HTMLElement {
    const wrap = card(
      "What the model said outside the rewrite",
      undefined,
      keptNotes ? (keptNotes.ok ? "saved" : "dropped") : undefined,
    );
    if (!keptNotes) {
      wrap.appendChild(
        note(
          asksForWorking()
            ? "Nothing yet. The working from the last refine that finishes is shown here, and a refine you stop leaves what is already here alone."
            : "Nothing yet. The prompt you are on does not ask the model for its working, but anything it writes outside its rewrite shows here, such as why it left a passage as it was.",
        ),
      );
      return wrap;
    }
    const when = new Date(keptNotes.at).toTimeString().slice(0, 8);
    const whose = keptNotes.mine ? "your draft" : "a reply";
    wrap.appendChild(
      note(
        keptNotes.ok
          ? "From the refine of " + whose + " at " + when + "."
          : "From the refine of " + whose + " at " + when +
            ", whose rewrite was dropped: " + keptNotes.why + ".",
      ),
    );
    const well = el("div", "arf-well arf-mono arf-scroll");
    well.setAttribute("data-arf-kept", "1");
    well.textContent = readable(keptNotes.text);
    wrap.appendChild(well);
    const row = el("div", "arf-row");
    const copy = button("Copy", false);
    // What is on the screen. Copying the tags out of a card that does not show
    // them would be handing over something else.
    copy.addEventListener("click", () => {
      copyText(keptNotes ? readable(keptNotes.text) : "");
    });
    // Working runs long, and a drawer is narrow. This is the same text at the
    // size of the screen, to read rather than to edit.
    const big = button("Expand", false);
    big.setAttribute("aria-label", "Read the working at full size");
    big.setAttribute("data-arf-btn", "Expand");
    big.addEventListener("click", () => {
      openBig("What the model said outside the rewrite", keptNotes ? readable(keptNotes.text) : "");
    });
    const clear = button("Clear", false);
    clear.addEventListener("click", () => {
      leaveThen(Array.from(wrap.children).filter((c: any) => !c.classList.contains("arf-cardh")));
      keptNotes = null;
      paint();
    });
    row.appendChild(copy);
    row.appendChild(big);
    row.appendChild(clear);
    wrap.appendChild(row);
    return wrap;
  }

  function buildActivityCard(): HTMLElement {
    const showsLine = (a: any) => !a.kind || partOn("logShow", a.kind);
    const shown = activity.filter(showsLine);
    const hidden = activity.length - shown.length;
    const wrap = card(
      "What it has been doing",
      undefined,
      activity.length ? String(shown.length) + (hidden ? " shown, " + hidden + " hidden" : "") : undefined,
    );
    if (!activity.length) wrap.appendChild(note("Nothing yet."));
    else
      wrap.appendChild(
        hangsOff(note("Every line here is of a kind you hid."), () => !activity.some(showsLine), "every log line hidden"),
      );
    // Every line is built, and a line of a hidden kind is hidden, so a kind
    // switched off below closes its lines and one switched on opens them.
    // Each has a name of its own, so the card built again finds it as it was.
    activity.forEach((a, i) => {
      const row = el("div", "arf-row arf-note arf-mono");
      row.setAttribute("data-arf-logline", a.kind || "other");
      row.appendChild(el("span", "arf-when", new Date(a.at).toTimeString().slice(0, 8)));
      row.appendChild(el("span", "arf-said arf-grow" + (a.good ? "" : " arf-dim"), a.text));
      wrap.appendChild(hangsOff(row, () => showsLine(a), "log line " + a.at + " " + i));
    });
    // What to show. Lines of a hidden kind are still kept, and a problem report
    // still carries them.
    wrap.appendChild(heading("Show in the Log"));
    wrap.appendChild(partsPicker("logShow", LOG_KINDS, true));
    return wrap;
  }

  function buildDebugCard(): HTMLElement {
    const chosen = DEBUG_PARTS.filter((p) => partOn("debugParts", p.id)).length;
    const wrap = card(
      "Debug info",
      "Optional. Adding this to a bug report helps show exactly what went wrong. It never includes what your blocks say, only their names, roles and macros.",
      chosen + " of " + DEBUG_PARTS.length,
    );
    const row = el("div", "arf-row");
    const copy = button("Copy", true);
    copy.addEventListener("click", () => {
      copyText(debugText());
      log("setup", "copied debug info", true);
    });
    const read = button("Build preview", false);
    read.addEventListener("click", () => {
      // Opened in the big editor rather than copied blind. Somebody pasting
      // this into a public issue should be able to read every line of it first,
      // and take out anything they would rather not post.
      openBig("Debug info", debugText(), (text) => {
        copyText(text);
        log("setup", "copied debug info", true);
      });
    });
    const clear = button("Clear the log", false);
    clear.className += " arf-danger";
    clear.addEventListener("click", () => {
      leaveThen(allOnTab("[data-arf-logline]").filter((n) => !n.hidden));
      clearTheLog();
    });
    const clearTheLog = () => {
      activity.length = 0;
      drops.clear();
      tally.saved = 0;
      tally.dropped = 0;
      tally.undone = 0;
      lastRun = null;
      log("setup", "cleared the log", true);
      paint();
    };
    row.appendChild(copy);
    row.appendChild(read);
    row.appendChild(clear);
    wrap.appendChild(row);
    wrap.appendChild(
      fold("What it carries", (body) => {
        body.appendChild(partsPicker("debugParts", DEBUG_PARTS));
      }),
    );
    wrap.appendChild(
      fold("Read it here", (body) => {
        body.appendChild(el("div", "arf-well arf-scroll arf-mono", debugText()));
      }),
    );
    return wrap;
  }

  // Whether the page is a secure one, which some browser features need. Said
  // as yes or no only, so the report carries no address or port.
  function securePageLine(): string {
    let https = false;
    let secure = false;
    try {
      https = location.protocol === "https:";
      secure = !!window.isSecureContext;
    } catch (_) {}
    return "secure page: " + (https ? "yes (https)" : secure ? "yes (Lumiverse is on this device)" : "no (plain http, reached over the network)");
  }

  // Settings and counts, never your writing. A bug report should be safe to
  // paste in public, and a block can hold anything.
  function debugText(): string {
    const on = (id: string) => partOn("debugParts", id);
    const lines: string[] = [];
    lines.push("Auto Refine " + VERSION);
    lines.push(
      "backend: " +
        (!backendVersion
          ? "has not answered"
          : backendVersion === VERSION
            ? "the same version"
            : backendVersion + ", which is not the version above"),
    );
    lines.push("when: " + localStamp(new Date()));
    // Lumiverse's own version, which a newer Lumiverse hands to extensions.
    // Much of what goes wrong depends on how that version behaves.
    let host = "";
    try { host = String(((ctx as any).host && (ctx as any).host.lumiverseVersion) || ""); } catch (_) {}
    lines.push("lumiverse: " + (host ? host.replace(/^v/, "") : "not reported by this Lumiverse"));
    lines.push(securePageLine());

    if (on("chat")) {
      lines.push("");
      lines.push("[where]");
      lines.push(
        "chat open: " +
          (outsideAnyChat() ? "no, outside a chat" : lastChatId == null ? "not known yet" : "yes"),
      );
      lines.push(
        "character: " + (character ? "named" : nameWithheld ? "withheld, no permission" : "none"),
      );
      lines.push("off in this chat: " + (chatIsOff(lastChatId) ? "yes" : "no"));
      lines.push("chats switched off: " + chatsOff.length);
    }

    if (on("settings")) {
      lines.push("");
      lines.push("[settings]");
      lines.push("on: " + (cfg.enabled ? "yes" : "no") + ", automatic: " + (cfg.refineOn ? "yes" : "no"));
      lines.push(
        "connection: " +
          (cfg.connectionId ? "picked" : "none picked, so the one the chat's replies use") +
          ", connections seen: " +
          connections.length,
      );
      lines.push(
        "other connection after a refusal: " +
          (cfg.backupOn ? "on, " + (cfg.backupConnection ? "picked" : "the one the chat's replies use") : "off"),
      );
      lines.push(
        "thinking: " +
          cfg.thinkingMode +
          (cfg.thinkingMode === "custom" ? " (" + cfg.thinkingEffort + ")" : "") +
          ", timeout: " +
          (waitCap() ? waitCap() + "s" : "off"),
      );
      lines.push(
      "chat history: " +
        cfg.contextMessages +
        " messages, " +
        cfg.maxHistoryTokens +
        " tokens; lore " +
        cfg.maxLoreTokens +
        " tokens; thinking " +
        (cfg.maxThinkingTokens ? cfg.maxThinkingTokens + " tokens" : "all"),
    );
      const set = SAMPLER_FIELDS.filter(
        (f) => cfg.samplers && cfg.samplers[f.id] != null && cfg.samplers[f.id] !== "",
      );
      lines.push(
        "samplers: " + (set.length ? set.map((f) => f.id + "=" + cfg.samplers[f.id]).join(", ") : "all default"),
      );
      lines.push(
        "limits: grow " +
          cfg.maxGrowthPct +
          "%, shrink " +
          cfg.minShrinkPct +
          "%, keep original " +
          (cfg.keepOriginal ? "yes" : "no") +
          ", ask first " +
          (cfg.confirmBeforeSave ? "yes" : "no"),
      );
      lines.push(
        "protect markup: " +
          (cfg.protectOn ? "yes" : "no") +
          ", protect thinking: " +
          (cfg.protectThinking ? "yes" : "no") +
          ", answer in tags: " +
          (cfg.wrapOutput ? "yes" : "no") +
          ", answer with edits: " +
          (cfg.answerEdits ? "yes" : "no"),
      );
      lines.push("what to refine: " + String(cfg.refineSide || "both"));
      lines.push("your own messages: refined only when you ask, never automatically");
      lines.push(
        "widget: " +
          (cfg.widgetOn ? (widgetFailed ? "on but refused" : "on") : "off") +
          ", input bar: " +
          (cfg.inputRefine ? "on" : "off") +
          ", sound: " +
          (cfg.soundOn ? (hasSound() ? "on" : "on but none chosen") : "off"),
      );
      lines.push("presets saved: " + presets.length);

      lines.push("");
      lines.push("[second model]");
      const two = cfg.judgeMode === "two";
      lines.push("in use: " + (two ? "yes" : "no") + " (judgeMode " + JSON.stringify(cfg.judgeMode) + ")");
      if (two) {
        const use = decisionInUse();
        lines.push(
          "Decision connection: " +
            (cfg.judgeConnection ? "one picked" : "the default") +
            (use ? ", provider " + JSON.stringify(use.provider) + ", model " + JSON.stringify(use.model) + (use.hasKey ? "" : ", no key saved") : ", not found") +
            " (list " + decisions.state + ")",
        );
        lines.push("refine when a check reaches: " + cfg.judgeOver + "% (judgeOver, default " + CONFIG.judgeOver + ")");
        const checks = String(cfg.judgeChecks || "").split("\n").filter((l) => l.trim()).length;
        lines.push("checks: " + checks + (sameAsWas(cfg.judgeChecks, CONFIG.judgeChecks) ? ", the built-in list" : ", your own list"));
        lines.push(
          "reads before the refine: " + (cfg.judgeBefore ? "yes" : "no") +
            ", reads the rewrite: " + (cfg.judgeAfter ? "yes" : "no") +
            ", worn phrases check: " + (cfg.judgeWorn ? "yes" : "no") +
            ", on a button press too: " + (cfg.judgeByHand ? "yes" : "no"),
        );
      }

      // Every setting that is not at its default, by its name in the code,
      // with the default beside it. The version line above says what every
      // other setting is.
      const changed = Object.keys(CONFIG).filter((k) => !sameAsWas(cfg[k], (CONFIG as any)[k]));
      lines.push("");
      lines.push("[changed from the default, " + changed.length + " of " + Object.keys(CONFIG).length + "]");
      for (const k of changed)
        lines.push("  " + k + ": " + reportValue(k, cfg[k]) + " (default: " + reportValue(k, (CONFIG as any)[k]) + ")");
      lines.push("every other setting is at its default for " + VERSION);
    }

    if (on("prompt")) {
      lines.push("");
      lines.push("[prompt shape]");
      const list = blockList("blocks");
      const yours = blockList("userBlocks");
      lines.push("blocks: " + list.length + ", on: " + list.filter((b) => b.on).length);
      lines.push(
        "own-messages prompt: " +
          (Array.isArray(cfg.userBlocks) && cfg.userBlocks.length
            ? yours.length + " blocks of your own"
            : "the default"),
      );
      for (const b of list) {
        // Names, roles and macros. Never the text: a block can hold anything,
        // and a bug report should be safe to paste where anyone can read it.
        const found = String(b.text || "").match(/\{\{\s*[a-z_]+\s*\}\}/gi) || [];
        lines.push(
          "  " +
            (b.on ? "on " : "off") +
            " " +
            b.role.padEnd(9) +
            " " +
            String(b.name || b.id).slice(0, 28).padEnd(28) +
            " " +
            String(b.text || "").length +
            " chars" +
            (found.length ? "  " + found.join(" ") : ""),
        );
      }
      if (noTurn()) lines.push("  NOTE: no block carries {{message}}");
      if (!holdsTurn(yours)) lines.push("  NOTE: the own-messages prompt carries no {{message}}");
    }

    if (on("counts")) {
      lines.push("");
      lines.push("[counts this session]");
      lines.push("saved: " + tally.saved + ", dropped: " + tally.dropped + ", put back: " + tally.undone);
      if (lastRun)
        lines.push(
          "last refine: " +
            (lastRun.ms / 1000).toFixed(1) +
            "s, " +
            (lastRun.ok ? "saved" : "dropped: " + lastRun.why),
        );
      if (drops.size) {
        lines.push("drops by reason:");
        for (const one of Array.from(drops.values()).sort((a, b) => b.n - a.n))
          lines.push("  " + one.n + "x " + one.why);
      }
    }

    if (on("log") && activity.length) {
      lines.push("");
      // Each line with its kind, the same names as LOG_KINDS.
      lines.push("[recent, newest first]");
      for (const a of activity.slice(0, 12))
        lines.push("  " + new Date(a.at).toTimeString().slice(0, 8) + " [" + a.kind + "] " + a.text);
    }

    if (on("browser")) {
      lines.push("");
      lines.push("[browser]");
      try {
        const nav: any = (globalThis as any).navigator;
        lines.push("agent: " + String((nav && nav.userAgent) || "unknown"));
        lines.push(
          "screen: " +
            String((globalThis as any).innerWidth || "?") +
            "x" +
            String((globalThis as any).innerHeight || "?") +
            ", touch: " +
            (nav && nav.maxTouchPoints > 0 ? "yes" : "no"),
        );
      } catch (_) {
        lines.push("agent: could not be read");
      }
    }

    if (lines.length <= 2) lines.push("", "Nothing is switched on under What it carries.");
    return lines.join("\n");
  }

  // A copy that works says nothing, since the phone or computer shows its own
  // notice for that. A copy that fails is the one case the reader cannot see,
  // so it is the only one with a notification.
  function copyText(text: string) {
    const failed = () => {
      if (!fallbackCopy(text)) toast("Could not copy here. Select the text and copy it by hand.", true, "warning");
    };
    try {
      const nav: any = (globalThis as any).navigator;
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
        nav.clipboard.writeText(text).catch(failed);
        return;
      }
    } catch (_) {}
    failed();
  }

  // For a page without the clipboard API, or one that refuses it because the
  // click was not close enough to a user gesture.
  function fallbackCopy(text: string): boolean {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0";
      // Read-only, so selecting it to copy does not raise a phone's keyboard.
      ta.readOnly = true;
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = !!(document as any).execCommand("copy");
      } catch (_) {}
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  // ---- Setup ----
  // What the host is letting it do, and what each refusal costs. Refusing one
  // is a choice somebody is allowed to make, so this names the cost once and
  // does not nag: when everything is granted it says so in one line.
  function buildPermsCard(): HTMLElement {
    const gone = missing();
    const wrap = card(
      "What it is allowed to do",
      undefined,
      granted ? (gone.length ? gone.length + " refused" : "all granted") : "asking",
    );
    if (!granted) {
      wrap.appendChild(note("Waiting for Lumiverse to say. This usually answers at once."));
      return wrap;
    }
    if (!gone.length) {
      wrap.appendChild(
        notice("good", "Everything it asks for is granted, so nothing here is held back."),
      );
      return wrap;
    }
    // The two it cannot work without are said loudly. The rest are a cost
    // rather than a fault, and are said plainly.
    for (const p of gone)
      wrap.appendChild(
        p.fatal
          ? bad(p.label + " is refused. " + p.without)
          : warn(p.label + " is refused. " + p.without),
      );
    wrap.appendChild(
      note(
        "Grant any of these in Lumiverse's own extension settings. Nothing here needs a reload: the panel notices the moment one changes.",
      ),
    );
    wrap.appendChild(
      fold("What each one is for", (body) => {
        for (const p of PERMS) {
          const row = el("div", "arf-between");
          row.appendChild(el("span", "arf-lab arf-grow", p.label));
          row.appendChild(el("span", "arf-pill", hasPerm(p.id) ? "granted" : "refused"));
          body.appendChild(row);
          // Only the first letter, since the text can name a setting or run on
          // into a second sentence.
          body.appendChild(note(p.why + " Without it: " + p.without.charAt(0).toLowerCase() + p.without.slice(1)));
        }
      }),
    );
    return wrap;
  }

  function buildChatCard(): HTMLElement {
    const known = lastChatId != null;
    const temp = isTemporary(lastChatId);
    const wrap = card("This chat", undefined, temp ? "temporary" : undefined);
    const top = el("div", "arf-between");
    top.appendChild(el("span", "arf-lab", "Auto Refine here"));
    const off = chatIsOff(lastChatId);
    const act = button(off ? "Turn on here" : "Turn off here", false);
    act.disabled = !known;
    act.style.opacity = known ? "1" : "0.45";
    act.style.cursor = known ? "pointer" : "not-allowed";
    act.addEventListener("click", () => setChatOff(lastChatId, !off));
    top.appendChild(act);
    wrap.appendChild(top);
    // Which chat, by name where there is one. A chat id is not an answer to
    // "which chat is this", and a card the characters permission was refused
    // for is a different thing from a chat with no card on it.
    if (known) {
      const who = character
        ? "You are in " + character + "'s chat."
        : nameWithheld
          ? "This chat has a character on it. Its name needs the characters permission, which is not granted."
          : temp
            ? "This is a temporary chat, so there is no character card to send. A refine goes without that block, which is what you want here: there is no character voice to keep."
            : "This chat has no character card on it, which is fine: a refine just goes without that block.";
      wrap.appendChild(note(who));
    }
    wrap.appendChild(
      note(
        !known
          ? outsideAnyChat()
            ? "You are not in a chat. Open one and this switch comes back."
            : "Waiting to be told which chat you are in."
          : off
            ? temp
              ? "Auto Refine is off in this temporary chat. Every other chat carries on as it is. This lasts while the chat is open and is not remembered, since the chat itself is not kept."
              : "Auto Refine is switched off in this chat. Every other chat carries on as it is."
            : temp
              ? "Switch Auto Refine off for this temporary chat. It lasts while the chat is open and is not remembered, since the chat itself is not kept."
              : "Leave one chat completely alone while every other chat carries on.",
      ),
    );
    if (chatsOff.length) {
      const row = el("div", "arf-between");
      row.appendChild(el("span", "arf-note arf-grow", chatsOff.length + " chat" + (chatsOff.length === 1 ? "" : "s") + " switched off"));
      const all = button("Turn them all back on", false);
      all.addEventListener("click", () => {
        chatsOff = [];
        saveChatsOff();
        paint();
      });
      row.appendChild(all);
      wrap.appendChild(row);
    }

    return wrap;
  }

  function buildAlertCard(): HTMLElement {
    const wrap = card("When a refine finishes", "How you find out, other than the tab's badge.");
    wrap.appendChild(
      fieldRow({
        key: "popup",
        label: "Show the before and after on screen",
        type: "bool",
        hint: "On by default. A card shows the reply before and after the refine, with a button to put it back.",
      }),
    );
    // A look at the card without refining anything. It is the real card, in
    // the theme and in its place, filled with made-up text. Nothing is sent
    // and nothing is changed, and its buttons only close it.
    {
      const tryIt = hangsOff(el("div", "arf-row arf-under"), "popup");
      const show = button("Show me the pop-up", false);
      show.setAttribute("data-arf-popdemo", "1");
      show.title = "Shows the card with made-up text. Nothing is refined.";
      show.addEventListener("click", () => {
        showCard({
          key: "example",
          title: "Reply refined (an example)",
          parts: ["Prompt", "Word swaps"],
          before: "The kettle began to whistle, and she turned away from the window very slowly, almost as if she did not want to.",
          after: "The kettle whistled. She turned from the window slowly, as if she did not want to.",
          back: () => {},
        });
      });
      tryIt.appendChild(show);
      tryIt.appendChild(note("Made-up text. Nothing is refined or sent."));
      wrap.appendChild(tryIt);
    }
    // The same field the Checks list holds, so the row and the line about its
    // moved default use one label.
    wrap.appendChild(fieldRow(FIELD_BY_KEY.toast));
    wrap.appendChild(
      fieldRow({
        key: "soundOn",
        label: "Play a sound",
        type: "bool",
        hint: "Off by default. Plays a short built-in sound, or a sound file you add below.",
      }),
    );
    // Built either way and hidden while the sound is off, so switching it on
    // brings these out where they stand rather than rebuilding the card around
    // them. Everything under a switch on this panel works this way.
    const sound = hangsOff(el("div", "arf-col"), "soundOn");
    {
      if (!hasSound())
        sound.appendChild(
          note("Using the built-in blip. Attach a file or paste a link below to use your own."),
        );

      const attached = /^data:/.test(String(cfg.soundUrl || ""));
      const picker = document.createElement("input");
      picker.type = "file";
      picker.setAttribute("data-arf-file", "sound");
      picker.accept = "audio/*";
      picker.style.display = "none";
      picker.addEventListener("change", () => {
        const file = picker.files && picker.files[0];
        picker.value = "";
        if (!file) return;
        if (file.size > SOUND_MAX) {
          soundSaid = sayLine("sound", "That file is " +
            Math.round(file.size / 1024) +
            "KB, over the " +
            Math.round(SOUND_MAX / 1024) +
            "KB limit. A short notification sound is well under it.", false, () => (soundSaid = null));
          paint();
          return;
        }
        readFileAsDataUrl(file, (url) => {
          if (!url || !/^data:audio\//.test(url)) {
            soundSaid = sayLine("sound", "That file could not be read as audio.", false, () => (soundSaid = null));
          } else {
            cfg.soundUrl = url;
            persist(true);
            soundSaid = sayLine("sound", "Attached " + file.name + ".", true, () => (soundSaid = null));
          }
          paint();
        });
      });

      const row = el("div", "arf-row");
      const pick = button(attached ? "Attach another file" : "Attach a file", false);
      pick.addEventListener("click", () => {
        try {
          picker.click();
        } catch (_) {
          soundSaid = sayLine("sound", "The browser would not open a file picker.", false, () => (soundSaid = null));
          paint();
        }
      });
      const tryIt = button("Play it", false);
      tryIt.addEventListener("click", () => {
        soundSaid = sayLine("sound", null);
        ping(true);
      });
      row.appendChild(pick);
      row.appendChild(tryIt);
      if (hasSound()) {
        const drop = button("Back to the built-in", false);
        drop.addEventListener("click", () => {
          cfg.soundUrl = "";
          persist(true);
          soundSaid = sayLine("sound", "Back to the built-in blip.", true, () => (soundSaid = null));
          paint();
        });
        row.appendChild(drop);
      }
      row.appendChild(picker);
      sound.appendChild(row);
      sound.appendChild(
        note(
          "An attached file is held with your settings as text, so it has to be small: " +
            Math.round(SOUND_MAX / 1024) +
            "KB at most. A link is not, and is the better answer for anything bigger.",
        ),
      );

      const link = document.createElement("input");
      link.type = "text";
      link.className = "arf-field";
      link.placeholder = "Or paste a link to a sound";
      link.setAttribute("aria-label", "Link to a sound");
      link.setAttribute("data-arf-field", "soundLink");
      link.value = attached ? "" : String(cfg.soundUrl || "");
      link.addEventListener("change", () => {
        const v = String(link.value || "").trim();
        if (!v) {
          if (!attached) {
            cfg.soundUrl = "";
            persist(true);
            soundSaid = sayLine("sound", null);
          }
          paint();
          return;
        }
        // Only a link a browser can actually load, and never one that runs
        // something: a sound is fetched, not executed.
        if (!/^https?:\/\//i.test(v) && !/^data:audio\//i.test(v)) {
          soundSaid = sayLine("sound", "That does not look like a link. It has to start with http:// or https://.", false, () => (soundSaid = null));
          paint();
          return;
        }
        cfg.soundUrl = v;
        persist(true);
        soundSaid = sayLine("sound", "Using that link.", true, () => (soundSaid = null));
        paint();
      });
      sound.appendChild(link);
      if (attached) sound.appendChild(note("A file is attached. Clear it above to use a link instead."));

      sound.appendChild(
        fieldRow({
          key: "soundVolume",
          int: true,
          label: "How loud (%)",
          type: "num",
          min: 0,
          max: 100,
          hint: "100 plays at your device's own volume. Lower is quieter.",
        }),
      );
      if (soundSaid) {
        const said = note(soundSaid);
        said.setAttribute("data-arf-said", "sound");
        sound.appendChild(said);
      }
    }
    wrap.appendChild(sound);
    return wrap;
  }

  // Lets someone point at the input box or the next arrow instead of writing a
  // selector. The drawer is closed through Lumiverse, so the chat behind it can
  // be reached, a bar on the page says what to do, and a press held on the box
  // or the arrow becomes the selector. The drawer then opens again on this tab,
  // which shows what was picked.
  //
  // Held rather than tapped, so the page carries on working while the picker
  // is up. The same as Auto Retry's picker.
  const HOLD_PICK_MS = 500;
  // How far a finger may wander and still count as a hold rather than a drag.
  const HOLD_PICK_SLIP = 10;
  // The picker's own way out, so teardown can take it down.
  let stopPicking: (() => void) | null = null;
  disposers.push(() => {
    if (stopPicking) stopPicking();
  });
  // What the card says after a pick, kept until the next Test or pick, since
  // the card is built again when the drawer opens.
  let pickSaid: { key: string; text: string; good: boolean } | null = null;
  // The ask to close the drawer that is waiting on an answer.
  let closeAsk = "";
  let pickBar: HTMLElement | null = null;
  const PICK_CLOSE_FIRST = "Close this panel first, then press and hold ";

  function showPickBar(text: string, cancel: () => void) {
    hidePickBar();
    const bar = el("div", "arf-pickbar");
    bar.setAttribute("data-arf-pickbar", "1");
    bar.setAttribute("role", "status");
    const words = el("span", "arf-grow", text);
    words.setAttribute("data-arf-pickbar-text", "1");
    bar.appendChild(words);
    const no = button("Cancel", false);
    no.setAttribute("data-arf-pickbar-cancel", "1");
    no.addEventListener("click", cancel);
    bar.appendChild(no);
    document.body.appendChild(bar);
    try {
      sweepReadable(bar);
    } catch (_) {}
    pickBar = bar;
    bar.setAttribute("data-arf-on", "1");
  }
  function pickBarSays(text: string) {
    const words = pickBar && pickBar.querySelector("[data-arf-pickbar-text]");
    if (words) words.textContent = text;
  }
  function hidePickBar() {
    const bar = pickBar;
    pickBar = null;
    if (bar) bar.remove();
  }
  disposers.push(() => hidePickBar());

  // The answer to the ask to close the drawer. A Lumiverse that cannot close it
  // leaves it to the reader, and the bar says so.
  function closeAnswered(msg: any) {
    if (!closeAsk || !msg || msg.requestId !== closeAsk) return;
    closeAsk = "";
    if (msg.ok) return;
    const what = pickBar ? pickBar.getAttribute("data-arf-pickbar-what") : "";
    if (what) pickBarSays(PICK_CLOSE_FIRST + what + ".");
  }

  function startPicking(key: "inputSelector" | "swipeSelector") {
    if (typeof document === "undefined") return;
    if (stopPicking) stopPicking();
    const input = key === "inputSelector";
    const what = input ? "the chat input box" : "the next / swipe arrow on a reply";
    pickSaid = null;
    let done = false;
    let held: any = null;
    // A press on the bar, or on this panel while the drawer is still open, is
    // not what is being pointed at.
    const ours = (t: any) => {
      try {
        return !!(t && t.closest && t.closest(".arf-pickbar, .arf"));
      } catch (_) {
        return false;
      }
    };
    const textField = (n: any): boolean => {
      try {
        return !!(n && n.closest && n.closest('textarea, input, [contenteditable=""], [contenteditable="true"]'));
      } catch (_) {
        return false;
      }
    };
    const letGo = () => {
      if (!held) return;
      try {
        clearTimeout(held.timer);
      } catch (_) {}
      held = null;
    };
    const unhook = () => {
      letGo();
      try {
        document.removeEventListener("keydown", onKey, true);
      } catch (_) {}
      for (const [type, fn] of [
        ["pointerdown", onDown],
        ["pointermove", onMove],
        ["pointerup", onUp],
        ["pointercancel", onCancel],
        ["touchend", onLift],
        ["contextmenu", onMenu],
      ] as Array<[string, any]>) {
        try {
          document.removeEventListener(type, fn, true);
        } catch (_) {}
      }
      try {
        document.documentElement.classList.remove("arf-picking");
      } catch (_) {}
      closeAsk = "";
      hidePickBar();
    };
    const finish = (sel: string | null, text: string, good: boolean) => {
      if (done) return;
      done = true;
      stopPicking = null;
      unhook();
      // A card that came up while the picker waited comes up now.
      pickingNow = false;
      const waiting = heldCard;
      heldCard = null;
      if (waiting) showCard(waiting);
      if (sel) {
        (cfg as any)[key] = sel;
        persist(true);
      }
      pickSaid = { key: key, text: text, good: good };
      // Kept until the next press or edit in its box.
      sayLine(key === "inputSelector" ? "testinput" : "testswipe", text, false, () => (pickSaid = null));
      paint();
      // The tab opens again on its own card, which shows what was picked. A
      // Lumiverse that cannot open it gets a notification in its place, since
      // nothing else on screen would say.
      let opened = false;
      try {
        if (tab && typeof tab.activate === "function") {
          tab.activate();
          opened = true;
        }
      } catch (e: any) {
        log("problem", "could not open the Auto Refine tab again: " + ((e && e.message) || "no reason given"));
      }
      if (!opened) toast(text, true, good ? "success" : "warning");
    };
    // The press that picked is still down, so a click can come for whatever
    // is under it. Eaten by a listener of its own, since the picker stands
    // down the moment it has its answer. A phone that took the press away
    // sends no click, so the next press ends the wait, and the tap after a
    // pick is never the one eaten.
    const eatClick = () => {
      const stop = () => {
        try {
          document.removeEventListener("click", eat, true);
          document.removeEventListener("pointerdown", stop, true);
        } catch (_) {}
      };
      const eat = (e: any) => {
        stop();
        try {
          e.preventDefault();
          e.stopPropagation();
        } catch (_) {}
      };
      document.addEventListener("click", eat, true);
      document.addEventListener("pointerdown", stop, true);
      setTimeout(stop, 1200);
    };
    const take = (node: any) => {
      held = null;
      eatClick();
      // Nothing is ever written into or pressed in another extension's part of
      // the page, so one picked there would never be used.
      let other = false;
      try {
        other = !!(node && node.closest && node.closest(OTHER_UI));
      } catch (_) {}
      if (other) {
        finish(null, "That belongs to another extension. Hold " + what + " in the chat itself.", false);
        return;
      }
      if (input && !textField(node)) {
        finish(null, "That is not a text box. Hold " + what + " itself.", false);
        return;
      }
      // The box was focused by the press, which brings up the keyboard on a
      // phone. It has done its job once it is picked.
      if (textField(node)) {
        try {
          node.blur();
        } catch (_) {}
      }
      const sel = deriveSelector(node);
      if (!sel) {
        finish(null, "Could not tell what that is. Hold " + what + " itself, not an icon inside it.", false);
        return;
      }
      finish(sel, "Set to " + sel, true);
    };
    // Nothing is stopped on the way down. A press that is not held does what
    // it always does.
    const onDown = (e: any) => {
      const t: any = e && e.target;
      if (ours(t)) return;
      letGo();
      held = {
        node: t,
        x: (e && e.clientX) || 0,
        y: (e && e.clientY) || 0,
        timer: setTimeout(() => take(t), HOLD_PICK_MS),
      };
    };
    const onMove = (e: any) => {
      if (!held) return;
      const dx = ((e && e.clientX) || 0) - held.x;
      const dy = ((e && e.clientY) || 0) - held.y;
      if (dx * dx + dy * dy > HOLD_PICK_SLIP * HOLD_PICK_SLIP) letGo();
    };
    const onUp = () => letGo();
    // A text box is held differently. Holding one, a phone starts its own
    // caret and paste menu, and takes the press away with no menu event to
    // catch. So a press on a text box is not let go when it is taken away,
    // only when the finger lifts, which the touch events still report.
    const onCancel = () => {
      if (held && textField(held.node)) return;
      letGo();
    };
    const onLift = () => {
      if (held && textField(held.node)) letGo();
    };
    // The browser raising its own menu on a long press is that same press,
    // recognized by something else first. Taken as the pick rather than
    // competed with, which also covers a right click on a desktop.
    const onMenu = (e: any) => {
      const node = held ? held.node : e && e.target;
      if (!node || ours(node)) return;
      try {
        e.preventDefault();
        e.stopPropagation();
      } catch (_) {}
      take(node);
    };
    const onKey = (e: any) => {
      if (e && e.key === "Escape") finish(null, "Picking canceled.", false);
    };
    // Canceled, not answered: teardown wants the listeners gone, not the tab
    // opened over a page the extension is leaving.
    stopPicking = () => {
      if (done) return;
      done = true;
      stopPicking = null;
      unhook();
      pickingNow = false;
      heldCard = null;
    };
    pickingNow = true;
    try {
      document.documentElement.classList.add("arf-picking");
    } catch (_) {}
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onCancel, true);
    document.addEventListener("touchend", onLift, true);
    document.addEventListener("contextmenu", onMenu, true);
    document.addEventListener("keydown", onKey, true);
    const keys = fromMouse();
    showPickBar(
      "Press and hold " + what + ". Everything else still works, so you can get to it. " +
        (keys ? "Esc or Cancel to stop." : "Or press Cancel."),
      () => finish(null, "Picking canceled.", false),
    );
    if (pickBar) pickBar.setAttribute("data-arf-pickbar-what", what);
    // Lumiverse closes the drawer when the backend asks it to. No answer in a
    // few seconds is taken as no.
    const id = newId();
    closeAsk = id;
    send({ type: "close_drawer", requestId: id });
    setTimeout(() => closeAnswered({ requestId: id, ok: false }), 3000);
  }

  // Use the built-in list asks first, the same as every other button that puts
  // a built-in back over what the reader wrote. The box shows the list again,
  // so no notification is sent.
  function askBuiltInList(key: string, label: string, go: () => void) {
    askFirst(
      key,
      {
        title: "Use the built-in list",
        message: "Replace what is in " + label + " with the built-in list? What you wrote there is not kept.",
        confirmLabel: "Replace",
        // What you wrote is lost, so it is drawn as danger.
        variant: "danger",
      },
      "Press Use the built-in list again to replace yours.",
      go,
    );
  }

  // The words under a selector box after a pick, until the next press or
  // edit in its box.
  function sayPicked(key: string, said: HTMLElement) {
    if (!pickSaid || pickSaid.key !== key) return;
    said.textContent = pickSaid.text;
    said.hidden = false;
    said.style.color = pickSaid.good
      ? "var(--lumiverse-success,#22c55e)"
      : "var(--lumiverse-text-muted,rgba(255,255,255,.65))";
  }

  // The next / swipe button, under the switch that puts a refine in beside the
  // reply rather than over it.
  //
  // A child of that switch rather than a card of its own: it answers for one
  // setting and means nothing with that setting off, so it hangs under it and
  // is out of the way until it is wanted. The card is built either way and
  // hidden, so turning the switch on reveals something already standing there.
  //
  // Everything here is the same shape as Where the input box is, on purpose.
  // Two boxes that do the same job and look different are two things to learn.
  function buildSwipeChild(): HTMLElement {
    const wrap = el("div", "arf-col arf-under");
    // A line under Test answers for the box above it too.
    wrap.setAttribute("data-arf-said-area", "");
    wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px";
    hangsOff(wrap, "asSwipe");
    wrap.appendChild(
      fieldRow({
        key: "swipeSelector",
        label: SWIPE_LABEL,
        type: "text",
        hint: "Only needed if a Lumiverse update renames the swipe arrows and refines stop appearing as swipes. Comma-separated. Yours are tried first, then the built-in list.",
      }),
    );

    const row = el("div", "arf-row");
    row.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap";
    const test = button("Test", false);
    const said = el("span", "arf-note");
    said.setAttribute("data-arf-said", "testswipe");
    said.hidden = true;
    const WORDS: Record<string, string> = {
      match: "found it, and it can be pressed",
      "found, not usable": "found something, but it cannot be pressed right now",
      "no match": "nothing on the page matches",
      invalid: "that is not a selector the browser can read",
      blank: "nothing here yet, so only the built-in list is used",
    };
    // Read when it is pressed rather than on a timer, the same as the input
    // box's. The arrows are only on a message that has swipes, so an answer
    // from a minute ago is an answer about a different page.
    const run = () => {
      pickSaid = null;
      const state = swipeSelectorState(String(cfg.swipeSelector || ""));
      sayIn(said, "testswipe", WORDS[state] || state);
      said.style.color =
        state === "match"
          ? "var(--lumiverse-success,#22c55e)"
          : state === "invalid"
            ? "var(--lumiverse-danger,#ef4444)"
            : "var(--lumiverse-text-muted,rgba(255,255,255,.65))";
      paintList();
    };
    test.addEventListener("click", run);
    test.setAttribute("data-arf-testswipe", "1");
    row.appendChild(test);
    const pick = button("Pick it for me", false);
    pick.setAttribute("data-arf-pickswipe", "1");
    pick.addEventListener("click", () => startPicking("swipeSelector"));
    row.appendChild(pick);
    const put = button("Use the built-in list", false);
    put.setAttribute("data-arf-resetswipe", "1");
    put.addEventListener("click", () => {
      pickSaid = null;
      if (sameSelectors(cfg.swipeSelector, SWIPE_PICKS)) {
        alreadyBuiltIn(said, "This is already the built-in list. Nothing changed.");
        return;
      }
      askBuiltInList("resetswipe", SWIPE_LABEL, () => {
        cfg.swipeSelector = SWIPE_PICKS.join(", ");
        persist(true);
        paint();
      });
    });
    row.appendChild(put);
    row.appendChild(said);
    sayPicked("swipeSelector", said);
    wrap.appendChild(row);

    const list = el("div", "arf-col");
    list.setAttribute("data-arf-swipelist", "1");
    list.style.cssText = "display:flex;flex-direction:column;gap:4px;margin-top:8px";
    // Every selector in the order it is tried, the reader's own marked so they
    // can see theirs went in front. Whether each one matches is filled in after
    // Test, since reading the page on every repaint would say no match while
    // the drawer is over the message the arrows are on.
    function paintList() {
      list.replaceChildren();
      const picks = swipePicks();
      list.setAttribute("data-arf-mine", String(picks.length));
      const blank = !splitSelectorList(String(cfg.swipeSelector || "")).length;
      list.appendChild(
        el(
          "div",
          "arf-note",
          blank ? "The box is empty, so the built-in list is used." : "Tried in this order.",
        ),
      );
      const bad: boolean[] = [];
      for (let i = 0; i < picks.length; i++) {
        try {
          document.querySelector(picks[i]);
          bad.push(false);
        } catch (_) {
          bad.push(true);
        }
      }
      let used = -1;
      for (let i = 0; i < picks.length && used < 0; i++) {
        if (bad[i]) continue;
        let found: any = null;
        try {
          found = document.querySelectorAll(picks[i]);
        } catch (_) {
          continue;
        }
        if (pressableIn(found)) used = i;
      }
      let anyBad = false;
      for (let i = 0; i < picks.length; i++) {
        const line = el("div", "arf-pick");
        if (i === used) line.className += " arf-pick-on";
        else if (bad[i]) {
          line.className += " arf-pick-bad";
          anyBad = true;
        }
        line.textContent = picks[i];
        line.setAttribute("data-arf-pick", i === used ? "on" : bad[i] ? "bad" : "off");
        list.appendChild(line);
      }
      const notes = [
        used < 0
          ? "None of them finds a button on this page right now."
          : "The highlighted one is the one in use.",
      ];
      if (anyBad) notes.push("The one marked in red is not a selector the browser can read.");
      list.appendChild(el("div", "arf-note", notes.join(" ")));
    }
    paintList();
    wrap.appendChild(list);
    return wrap;
  }

  // Where the input box is, under the switch for refining the draft.
  //
  // Refining a draft is the one part that reads Lumiverse's own layout, so a
  // release that moves the box stops that and nothing else. The selectors are
  // listed in full rather than described, because anybody who needs this is
  // reading their own page's markup and has to see what is already tried
  // before writing anything.
  //
  // A child of that switch, the same as the next / swipe button is of Add the
  // refine as a swipe: it answers for one setting and means nothing with that
  // setting off. Built either way and hidden, so turning the switch on reveals
  // something already standing there.
  //
  // Pick it for me closes the drawer and takes the box that is held next.
  function buildInputChild(): HTMLElement {
    const wrap = el("div", "arf-col arf-under");
    // A line under Test answers for the box above it too.
    wrap.setAttribute("data-arf-said-area", "");
    wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px";
    wrap.setAttribute("data-arf-inputchild", "1");
    hangsOff(wrap, "inputRefine");
    wrap.appendChild(
      fieldRow({
        key: "inputSelector",
        label: INPUT_LABEL,
        type: "text",
        hint: "Only needed if a Lumiverse update moves the input box and Refine what I am typing stops finding it. Comma-separated. Yours are tried first, then the built-in list.",
      }),
    );

    const row = el("div", "arf-row");
    row.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap";
    const test = button("Test", false);
    const said = el("span", "arf-note");
    said.setAttribute("data-arf-said", "testinput");
    said.hidden = true;
    const WORDS: Record<string, string> = {
      match: "found it, and it can be typed into",
      "found, not usable": "found something, but it cannot be typed into right now",
      "no match": "nothing on the page matches",
      invalid: "that is not a selector the browser can read",
      blank: "nothing here yet, so only the built-in list is used",
    };
    // Reads the page at the moment it is pressed rather than on a timer. The
    // answer is only true for what is on screen now, and a line that went stale
    // while somebody read it would be worse than no line.
    const run = () => {
      pickSaid = null;
      const state = inputSelectorState(String(cfg.inputSelector || ""));
      sayIn(said, "testinput", WORDS[state] || state);
      said.style.color =
        state === "match"
          ? "var(--lumiverse-success,#22c55e)"
          : state === "invalid"
            ? "var(--lumiverse-danger,#ef4444)"
            : "var(--lumiverse-text-muted,rgba(255,255,255,.65))";
      paintList();
    };
    test.addEventListener("click", run);
    test.setAttribute("data-arf-testinput", "1");
    row.appendChild(test);
    const pick = button("Pick it for me", false);
    pick.setAttribute("data-arf-pickinput", "1");
    pick.addEventListener("click", () => startPicking("inputSelector"));
    row.appendChild(pick);
    // The way back, beside the thing it puts back. Editing a selector is how
    // somebody ends up with a box that finds nothing, so the reset is here
    // rather than on another card.
    const put = button("Use the built-in list", false);
    put.setAttribute("data-arf-resetinput", "1");
    put.addEventListener("click", () => {
      pickSaid = null;
      if (sameSelectors(cfg.inputSelector, INPUT_PICKS)) {
        alreadyBuiltIn(said, "This is already the built-in list. Nothing changed.");
        return;
      }
      askBuiltInList("resetinput", INPUT_LABEL, () => {
        cfg.inputSelector = INPUT_PICKS.join(", ");
        persist(true);
        paint();
      });
    });
    row.appendChild(put);
    row.appendChild(said);
    sayPicked("inputSelector", said);
    wrap.appendChild(row);

    const list = el("div", "arf-col");
    list.setAttribute("data-arf-inputlist", "1");
    list.style.cssText = "display:flex;flex-direction:column;gap:4px;margin-top:8px";
    // Every selector in the order it is tried, with the reader's own marked so
    // they can see theirs went in front. Whether each one matches is only
    // filled in after Test, since reading the page on every repaint would say
    // "no match" while the drawer is over the input box.
    function paintList() {
      list.replaceChildren();
      const picks = inputPicks();
      list.setAttribute("data-arf-mine", String(picks.length));
      const blank = !splitSelectorList(String(cfg.inputSelector || "")).length;
      list.appendChild(
        el(
          "div",
          "arf-note",
          blank ? "The box is empty, so the built-in list is used." : "Tried in this order.",
        ),
      );
      // A selector the browser cannot read is a typo, and Test cannot point at
      // it: that answers for the box as a whole, and one bad selector among
      // several good ones leaves the whole box still reading as valid. So the
      // line carries it.
      const bad: boolean[] = [];
      for (let i = 0; i < picks.length; i++) {
        try {
          document.querySelector(picks[i]);
          bad.push(false);
        } catch (_) {
          bad.push(true);
        }
      }
      // Only the first one that finds the box is doing anything, and saying so
      // about one line is worth more than a state repeated down every line. The
      // rest are shown plainly because the order is the point.
      let used = -1;
      for (let i = 0; i < picks.length && used < 0; i++) {
        if (!bad[i] && boxUnder(picks[i])) used = i;
      }
      let anyBad = false;
      for (let i = 0; i < picks.length; i++) {
        const line = el("div", "arf-pick");
        if (i === used) line.className += " arf-pick-on";
        else if (bad[i]) {
          line.className += " arf-pick-bad";
          anyBad = true;
        }
        // Breaks at the spaces in a selector where it can, and inside one part
        // only when that part is wider than the card, so a long selector stays
        // readable on a phone instead of pushing the card sideways.
        line.textContent = picks[i];
        line.setAttribute("data-arf-pick", i === used ? "on" : bad[i] ? "bad" : "off");
        list.appendChild(line);
      }
      const notes = [
        used < 0
          ? "None of them finds a box on this page right now."
          : "The highlighted one is the one in use.",
      ];
      if (anyBad) notes.push("The one marked in red is not a selector the browser can read.");
      list.appendChild(el("div", "arf-note", notes.join(" ")));
    }
    paintList();
    wrap.appendChild(list);
    return wrap;
  }

  // Replies, your own messages, or both. Somebody who only ever tidies their
  // own writing has no use for the reply buttons and the reply prompt, and the
  // other way round, so the side not used is hidden rather than left to read
  // past.
  function buildSideCard(): HTMLElement {
    const wrap = card("What to refine", "The side you do not refine is hidden: its buttons, its menu entries and its prompt.");
    wrap.appendChild(
      fieldRow({
        key: "refineSide",
        label: "Refine",
        type: "pick",
        options: [
          { value: "both", label: "Replies and your messages" },
          { value: "replies", label: "Replies only" },
          { value: "mine", label: "Your messages only" },
        ],
        hint: "Both by default. With your messages only, nothing is refined automatically, since your messages never are.",
      }),
    );
    return wrap;
  }

  // A color for the words a before and after marks, with its own editor
  // rather than the browser's color input, which on a phone often has no
  // way to type a color code. The swatch opens the editor under the row: a
  // box for a code such as #ff0040, sliders for hue, saturation and
  // lightness, and a preview. Use the theme's color, beside the code, clears
  // it. It sits in the editor so the row stays one line on a phone. A color
  // picked here is shown exactly as it was picked, everywhere, so the
  // preview matches what the card shows.
  function colorRow(key: string, label: string, themeVar: string, fallback: string, cut: boolean): HTMLElement {
    const wrap = el("div", "arf-col");
    wrap.setAttribute("data-arf-row", key);
    const row = el("div", "arf-between");
    const left = el("div", "arf-labrow arf-grow");
    const lab = el("span", "arf-lab", label);
    lab.id = nextId() + "-name";
    left.appendChild(lab);
    const q = hintButton("Empty uses your theme's color. Tap the swatch to type a color code, pick one, or go back to the theme's color.", label);
    if (q) left.appendChild(q);
    row.appendChild(left);

    // A theme color, read off the page as #rrggbb.
    const read = (name: string, backup: string): string => {
      try {
        const probe = document.createElement("span");
        probe.style.color = "var(" + name + "," + backup + ")";
        document.body.appendChild(probe);
        const c = parseColor(getComputedStyle(probe).color);
        probe.remove();
        return c ? rgbHex(c.r, c.g, c.b) : backup;
      } catch (_) {
        return backup;
      }
    };
    const themed = () => read(themeVar, fallback);
    const own = () => /^#[0-9a-f]{6}$/i.test(String(cfg[key] || ""));
    const now = () => (own() ? String(cfg[key]).toLowerCase() : themed());

    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "arf-swatch";
    swatch.setAttribute("data-arf-colorswatch", key);
    swatch.setAttribute("aria-expanded", "false");
    swatch.setAttribute("aria-labelledby", lab.id);
    swatch.title = "Change the color";
    const back = button("Use the theme's color", false);
    back.classList.add("arf-mini2");
    back.setAttribute("data-arf-colorback", key);
    row.appendChild(swatch);
    wrap.appendChild(row);

    // The editor, built once and shown or hidden.
    const editor = el("div", "arf-col arf-under arf-coloredit");
    editor.hidden = true;
    const codeRow = el("div", "arf-row");
    const code = document.createElement("input");
    code.type = "text";
    code.className = "arf-field arf-mono arf-colorcode";
    code.setAttribute("data-arf-field", key);
    code.setAttribute("aria-label", label + ", color code");
    code.placeholder = "#ff0040";
    code.maxLength = 7;
    code.spellcheck = false;
    code.autocomplete = "off";
    code.setAttribute("autocapitalize", "off");
    codeRow.appendChild(code);
    codeRow.appendChild(back);
    // Says when the code typed is not a color. Not an arf-note: that class is
    // a description under a row, and this row's description is behind its ?.
    // It goes at the next press or edit in the editor.
    const bad = el("span", "arf-colorbad", "");
    bad.setAttribute("data-arf-colorbad", key);
    bad.hidden = true;
    codeRow.appendChild(bad);
    editor.appendChild(codeRow);

    const sliders: Record<string, HTMLInputElement> = {};
    const shown: Record<string, HTMLElement> = {};
    for (const [part, name, max] of [["h", "Hue", 360], ["s", "Saturation", 100], ["l", "Lightness", 100]] as Array<[string, string, number]>) {
      const line = el("div", "arf-colorline");
      const nameEl = el("span", "arf-colorname", name);
      const range = document.createElement("input");
      range.type = "range";
      range.min = "0";
      range.max = String(max);
      range.className = "arf-colorrange";
      range.setAttribute("data-arf-colorpart", part);
      range.setAttribute("aria-label", label + ", " + name);
      const value = el("span", "arf-colorvalue arf-mono", "");
      line.appendChild(nameEl);
      line.appendChild(range);
      line.appendChild(value);
      editor.appendChild(line);
      sliders[part] = range;
      shown[part] = value;
    }

    const sample = el("div", "arf-well", "");
    const sampleWord = el("span", cut ? "arf-cut" : "arf-add", cut ? "words that were cut" : "words that were added");
    sample.appendChild(document.createTextNode("A line with "));
    sample.appendChild(sampleWord);
    sample.appendChild(document.createTextNode(" in it."));
    editor.appendChild(sample);
    wrap.appendChild(editor);

    // The sliders keep their own hue, saturation and lightness. A color code
    // holds less than they do: hue 360 is the same red as hue 0, and with no
    // saturation there is no hue at all. Read back from the code, a slider at
    // its far end would jump to 0, and the other two would move a step each
    // time one of them was dragged. So the sliders set the code, and the code
    // sets the sliders only when it comes from somewhere else.
    let hsl = hexHsl(now());
    // Each track shows what its slider reaches from the color in use: every
    // hue, gray to full color, and black through the color to white.
    const showSliders = () => {
      const { h, s, l } = hsl;
      const hues = [0, 60, 120, 180, 240, 300, 360].map((x) => "hsl(" + x + "," + s + "%," + l + "%)").join(",");
      const tracks: Record<string, string> = {
        h: "linear-gradient(to right," + hues + ")",
        s: "linear-gradient(to right,hsl(" + h + ",0%," + l + "%),hsl(" + h + ",100%," + l + "%))",
        l: "linear-gradient(to right,hsl(" + h + "," + s + "%,0%),hsl(" + h + "," + s + "%,50%),hsl(" + h + "," + s + "%,100%))",
      };
      // The exact color in use. Built back from the rounded slider values it
      // can be a step off.
      const thumb = now();
      for (const part of ["h", "s", "l"] as Array<"h" | "s" | "l">) {
        sliders[part].value = String(hsl[part]);
        sliders[part].style.setProperty("--arf-track", tracks[part]);
        sliders[part].style.setProperty("--arf-thumb", thumb);
        shown[part].textContent = String(hsl[part]) + (part === "h" ? "" : "%");
      }
    };
    // Every part shows the color in use.
    const paint = (fromSliders?: boolean) => {
      const hex = now();
      swatch.style.background = hex;
      back.hidden = !own();
      if (document.activeElement !== code) code.value = hex;
      if (!fromSliders) hsl = hexHsl(hex);
      showSliders();
    };
    // A color taken from any part of the editor.
    function take(hex: string, save: boolean, fromSliders?: boolean) {
      cfg[key] = hex.toLowerCase();
      sayIn(bad, "color:" + key, "");
      paint(fromSliders);
      persist(save);
      reInkWords();
    }
    // While typing, only a whole six-digit code is shown. Partway through
    // one, the first three digits are a short code for another color, and
    // the swatch and preview would jump to it. The short form is taken when
    // typing ends, on change.
    code.addEventListener("input", () => {
      if (code.value.trim().replace(/^#/, "").length !== 6) return;
      const hex = colorCode(code.value);
      if (hex) take(hex, false);
    });
    code.addEventListener("change", () => {
      const hex = colorCode(code.value);
      if (hex) take(hex, true);
      else {
        sayIn(bad, "color:" + key, "Type a color code such as #ff0040.");
        code.value = now();
      }
    });
    for (const part of ["h", "s", "l"] as Array<"h" | "s" | "l">) {
      const slide = (save: boolean) => {
        hsl = { ...hsl, [part]: Number(sliders[part].value) };
        take(hslHex(hsl.h, hsl.s, hsl.l), save, true);
      };
      sliders[part].addEventListener("input", () => slide(false));
      sliders[part].addEventListener("change", () => slide(true));
    }
    back.addEventListener("click", () => {
      cfg[key] = "";
      sayIn(bad, "color:" + key, "");
      paint();
      persist(true);
      reInkWords();
    });
    // Read off what the swatch says rather than off the editor, which is
    // still shown while it closes. A press while it is closing opens it again
    // from where it is.
    swatch.addEventListener("click", () => {
      const open = swatch.getAttribute("aria-expanded") !== "true";
      swatch.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) openColorEditors.add(key);
      else openColorEditors.delete(key);
      if (open) {
        const wasHidden = editor.hidden;
        editor.hidden = false;
        paint();
        unfold(editor, wasHidden);
      } else foldAway(editor, () => (editor.hidden = swatch.getAttribute("aria-expanded") !== "true"));
    });
    // Open again, with no movement, when it was open before the panel was
    // drawn again.
    if (openColorEditors.has(key)) {
      swatch.setAttribute("aria-expanded", "true");
      editor.hidden = false;
    }
    paint();
    colorPainters.add({ row: wrap, paint: () => paint() });
    return wrap;
  }

  // Ways in other than the drawer. Both are off until asked for, so a fresh
  // install adds nothing to the screen.
  function buildReachCard(): HTMLElement {
    const wrap = card("Ways to reach it", "The drawer tab is always there. These are extra.");
    wrap.appendChild(
      fieldRow({
        key: "widgetOn",
        label: "A floating button",
        type: "bool",
        hint: "A round button over the chat. Tap it to refine the latest reply. Hold it, or right-click it, for the menu.",
      }),
    );
    if (cfg.widgetOn && widgetFailed)
      wrap.appendChild(
        bad(
          "The floating button could not be created. Check that the UI panels permission (ui_panels) is granted.",
        ),
      );
    // Its own settings, which are only shown while it is on. Built either way,
    // so switching the button on brings them out where they stand rather than
    // waiting for the panel to be built again around them.
    for (const f of WIDGET_FIELDS) wrap.appendChild(fieldRow(f));
    wrap.appendChild(
      fieldRow({
        key: "inputRefine",
        label: "Refining the draft in your input box",
        type: "bool",
        hint: "Off by default. Adds Refine what I am typing above the tabs and to the menus. It also puts Auto Refine's entries in the Extras menu.",
      }),
    );
    // Straight under the switch it belongs to, as the next / swipe button is.
    wrap.appendChild(buildInputChild());
    wrap.appendChild(
      fieldRow({
        key: "barButton",
        label: "A button in the chat's row of controls",
        type: "bool",
        hint: "One tap refines the latest reply. It goes in Lumiverse's own row of chat buttons, in the place the app leaves there for extensions.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "messageButton",
        label: "A button on every message",
        type: "bool",
        hint: "One tap refines that message, including an older one. It sits in the space Lumiverse leaves for extensions on each message.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "freeSelect",
        label: "Hold to select text in messages",
        type: "bool",
        hint: "Off by default. Holding message text selects it, even where another extension blocks it, with a bar to refine, take out or copy it.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "eyeStill",
        label: "Keep the eye still",
        type: "bool",
        hint: "The eye on every button stays shut, and opens without moving while a refine runs.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "reduceMotion",
        label: "Reduce motion",
        type: "bool",
        hint: "Off by default. On, nothing in Auto Refine moves or fades. Your device's own reduce motion setting does the same.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "panelPattern",
        label: "Pattern behind the panel",
        type: "pick",
        options: [
          { value: "", label: "None" },
          { value: "diamonds", label: "Diamonds" },
          { value: "stripes", label: "Stripes" },
          { value: "dots", label: "Dots" },
          { value: "hearts", label: "Hearts" },
          { value: "stars", label: "Stars" },
        ],
        hint: "None by default. A faint pattern in your theme's color, drawn behind the cards on this tab.",
      }),
    );
    wrap.appendChild(
      fieldRow({
        key: "boxSolid",
        label: "How solid the boxes are (%)",
        type: "num",
        int: true,
        min: 0,
        max: 100,
        under: true,
        when: (c) => PATTERNS.indexOf(String(c.panelPattern)) > 0,
        hint: "60 by default. Lower lets more of the pattern show through the cards and the tabs. Higher makes them more solid.",
      }),
    );
    wrap.appendChild(colorRow("cutColor", "Color of cut words", "--lumiverse-danger", "#ef4444", true));
    wrap.appendChild(colorRow("addColor", "Color of added words", "--lumiverse-success", "#22c55e", false));
    return wrap;
  }


  // ---- carrying a setup somewhere else ----
  // One file with everything in it: the rules, the layout, the samplers, the
  // lot. Not the chats you switched off, which name chats that do not exist on
  // the machine reading the file.
  function buildTransferCard(): HTMLElement {
    const wrap = card(
      "Your whole setup",
      "Save your settings to a file, or load them from one. Loading replaces what you have, so save a file first if you want a way back.",
    );

    const row = el("div", "arf-row");
    const out = button("Export to file", false);
    out.setAttribute("data-arf-transfer", "export");
    out.addEventListener("click", () => {
      const settings: Record<string, any> = {};
      for (const k of keysFor("exportParts"))
        settings[k] =
          k === "blocks" || k === "userBlocks"
            ? blockList(k).map((b) => ({ ...b }))
            : cfg[k];
      const body: any = {
        extension: "auto-refine",
        version: VERSION,
        savedAt: new Date().toISOString(),
        // What is in the file, named. A file that carries half your setup and
        // does not say so is one somebody imports and then wonders about.
        parts: transferParts()
          .filter((p) => partOn("exportParts", p.id))
          .map((p) => p.id),
        settings: settings,
      };
      if (partOn("exportParts", PART_PRESETS)) body.presets = presets;
      if (partOn("exportParts", PART_SETUPS)) body.setups = setups;
      if (partOn("exportParts", PART_CHATS)) body.chatsOff = chatsOff.slice();
      // What is actually going in, rather than what was ticked. A list with
      // nothing in it counts as nothing: ticking a part you have never saved
      // anything under would otherwise write a file holding an empty list and
      // report it as exported.
      const holds =
        Object.keys(settings).length > 0 ||
        (body.presets || []).length > 0 ||
        (body.setups || []).length > 0 ||
        (body.chatsOff || []).length > 0;
      if (!holds) {
        transferSaid = sayLine("transfer", body.parts.length
          ? "Nothing you chose has anything saved in it yet."
          : "Nothing is chosen, so there would be nothing in the file.", false, () => (transferSaid = null));
        paint();
        return;
      }
      const ok = downloadText("auto-refine-settings.json", JSON.stringify(body, null, 2));
      transferSaid = sayLine(
        "transfer",
        ok
          ? "Exported " + body.parts.length + " part" + (body.parts.length === 1 ? "" : "s") + "."
          : "The browser would not save the file. Some private windows block downloads.",
        ok,
        () => (transferSaid = null),
      );
      paint();
    });

    const picker = document.createElement("input");
    picker.type = "file";
    picker.setAttribute("data-arf-file", "import");
    picker.accept = "application/json,.json";
    // More than one at a time, because taking two files one after the other
    // reports each on its own and leaves you adding the numbers up yourself.
    picker.multiple = true;
    picker.style.display = "none";
    picker.addEventListener("change", () => {
      const files = picker.files ? Array.prototype.slice.call(picker.files) : [];
      picker.value = "";
      if (!files.length) return;
      readAllAsText(files, (texts) => {
        const bodies: any[] = [];
        for (let i = 0; i < texts.length; i++) {
          const one = readOne(texts[i]);
          if (one.error) {
            // Named, because with several picked at once "that file" leaves you
            // opening all of them to find out which. Nothing is taken from any
            // of them, so a bad file cannot leave half an import behind.
            transferSaid = sayLine("transfer", files.length === 1
                ? one.error
                : one.error.replace(/^That file/, String(files[i].name)) +
                  " Nothing was taken from any of them.", false, () => (transferSaid = null));
            paint();
            return;
          }
          bodies.push(one.body);
        }
        const took = applyImport(mergeBodies(bodies));
        transferSaid = sayLine("transfer", took, /so nothing changed\.$/.test(took), () => (transferSaid = null));
        paint();
      });
    });
    const inBtn = button("Import from files", false);
    inBtn.addEventListener("click", () => {
      try {
        picker.click();
      } catch (_) {
        transferSaid = sayLine("transfer", "The browser would not open a file picker.", false, () => (transferSaid = null));
        paint();
      }
    });
    row.appendChild(out);
    row.appendChild(inBtn);
    row.appendChild(picker);
    wrap.appendChild(row);
    if (transferSaid) {
      const said = note(transferSaid);
      said.setAttribute("data-arf-said", "transfer");
      wrap.appendChild(said);
    }
    wrap.appendChild(
      fold("What goes in the file", (body) => {
        body.appendChild(partsPicker("exportParts", transferParts()));
      }),
    );
    wrap.appendChild(
      fold("What to take from a file", (body) => {
        body.appendChild(
          note(
            "A file can hold more than you want back. Anything switched off here is skipped, whatever the file contains.",
          ),
        );
        body.appendChild(partsPicker("importParts", transferParts()));
      }),
    );
    // The other half of the same subject: this card is about your setup as a
    // whole, and throwing it away belongs next to carrying it somewhere.
    buildResetInto(wrap);
    return wrap;
  }

  // Reads a file back into the settings. Every value is checked against what it
  // is supposed to be rather than assigned: this is a file somebody was handed,
  // and one bad field should not leave the panel in a state it cannot repaint.
  // Two of these are the same when their name and everything they carry match.
  // Compared as JSON with keys in order, since two objects built in a different
  // order are still the same setup.
  function steady(v: any): string {
    if (v === null || typeof v !== "object") return JSON.stringify(v) || "null";
    if (Array.isArray(v)) return "[" + v.map(steady).join(",") + "]";
    return (
      "{" +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + steady(v[k]))
        .join(",") +
      "}"
    );
  }
  function sameThing(a: any, b: any): boolean {
    try {
      return steady(a) === steady(b);
    } catch (_) {
      return false;
    }
  }

  // One file, read and checked. Either what it holds, laid out the same way
  // every time, or the reason it cannot be used.
  function readOne(text: string | null): { body?: any; error?: string } {
    if (!text) return { error: "That file could not be read." };
    let raw: any = null;
    try {
      raw = JSON.parse(text);
    } catch (_) {
      return { error: "That file is not settings JSON." };
    }
    // A file is normally a wrapper with the settings inside it. One that is the
    // settings on their own is read as those settings, which is what lets a
    // hand written file work.
    const s = raw && raw.settings && typeof raw.settings === "object" ? raw.settings : raw;
    if (!s || typeof s !== "object") return { error: "That file has no settings in it." };
    if (raw && raw.extension && raw.extension !== "auto-refine")
      return { error: "That file is for a different extension." };
    return {
      body: {
        settings: s,
        presets: Array.isArray(raw.presets) ? raw.presets : [],
        setups: Array.isArray(raw.setups) ? raw.setups : [],
        chatsOff: Array.isArray(raw.chatsOff) ? raw.chatsOff : [],
      },
    };
  }

  // Several files handed over as one, so the count at the end is the real total
  // rather than whatever the last file happened to carry. Later files win a
  // settings key, and their presets and setups sit after the earlier ones, so
  // where two files name the same thing the last one is what stands.
  function mergeBodies(list: any[]): any {
    const out: any = { settings: {}, presets: [], setups: [], chatsOff: [] };
    for (const one of list) {
      for (const k of Object.keys(one.settings)) out.settings[k] = one.settings[k];
      out.presets = out.presets.concat(one.presets);
      out.setups = out.setups.concat(one.setups);
      for (const id of one.chatsOff) if (out.chatsOff.indexOf(id) < 0) out.chatsOff.push(id);
    }
    return out;
  }

  function applyImport(body: any): string {
    const s = carryOldNames(body.settings);

    // Only the keys the chosen parts cover. Everything else in the file is
    // read past, so a file carrying somebody's whole setup can be used to take
    // just their prompt.
    const wanted = keysFor("importParts");
    let took = 0;
    for (const key of Object.keys(CONFIG)) {
      if (wanted.indexOf(key) < 0) continue;
      if (!(key in s)) continue;
      const want = (CONFIG as any)[key];
      const got = (s as any)[key];
      if (key === "blocks" || key === "userBlocks") {
        if (!Array.isArray(got)) continue;
        cfg[key] = got
          .filter((b: any) => b && typeof b === "object" && b.id)
          .slice(0, 40)
          .map((b: any) => ({
            id: String(b.id),
            on: b.on !== false,
            role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
            text: blockText(b.text),
            name: b.name == null ? "" : String(b.name),
          }));
        took++;
      } else if (key === "samplers") {
        if (!got || typeof got !== "object" || Array.isArray(got)) continue;
        const clean: Record<string, number> = {};
        for (const f of SAMPLER_FIELDS) {
          const v = Number(got[f.id]);
          if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v)) continue;
          clean[f.id] = Math.min(f.max, Math.max(f.min, v));
        }
        cfg.samplers = clean;
        took++;
      } else if (key === "swaps") {
        if (!Array.isArray(got)) continue;
        cfg.swaps = cleanSwaps(got);
        took++;
      } else if (key === "soundUrl") {
        // A sound arrives as a data URL and could be anything. Only audio, and
        // only up to the same cap the picker enforces.
        if (typeof got !== "string") continue;
        cfg.soundUrl = /^data:audio\//.test(got) && got.length <= SOUND_MAX * 2 ? got : "";
        took++;
      } else if (typeof want === "boolean") {
        cfg[key] = !!got;
        took++;
      } else if (typeof want === "number") {
        const v = Number(got);
        if (Number.isFinite(v)) {
          cfg[key] = v;
          took++;
        }
      } else if (typeof want === "string") {
        if (typeof got === "string") {
          cfg[key] = got;
          took++;
        }
      }
    }
    // The two that are not settings.
    const extra: string[] = [];
    // Anything in the file that matched what is already here. Importing the
    // same file twice is a thing people do, and "nothing happened" is a worse
    // answer than saying it was already in.
    let alreadyHad = 0;
    if (partOn("importParts", PART_PRESETS) && Array.isArray(body.presets)) {
      const clean = body.presets
        .filter((x: any) => x && typeof x === "object" && x.name && !isBuiltIn(String(x.name)))
        .slice(0, 60)
        .map((x: any) => ({
          name: String(x.name),
          at: Number(x.at) || Date.now(),
          settings: x.settings && typeof x.settings === "object" ? x.settings : {},
          setup: typeof x.setup === "string" ? x.setup : undefined,
        }));
      if (clean.length) {
        // One name, one preset. A file is nearly always your own setup coming
        // back from another device, where a second copy under a "(copy)" name
        // leaves you two of everything and no way to tell which is current.
        // Auto Retry has worked this way all along.
        //
        // An identical one is not a replacement, so it is counted apart and
        // says so: importing the same file twice should read as nothing
        // happening, because nothing did.
        let took = 0;
        let over = 0;
        let same = 0;
        for (const one of clean) {
          const at = presets.findIndex((x) => x.name === one.name);
          if (at < 0) {
            presets.push(one);
            took++;
            continue;
          }
          const held = presets[at];
          if (sameThing(held.settings, one.settings) && (held.setup || "") === (one.setup || "")) {
            same++;
            continue;
          }
          presets[at] = one;
          over++;
        }
        if (took || over) {
          presets = presets.slice(-60);
          savePresets();
          if (took) extra.push(took + " preset" + (took === 1 ? "" : "s"));
          if (over)
            extra.push(
              over + (over === 1 ? " preset replaced" : " presets replaced") + " by the same name",
            );
        }
        alreadyHad += same;
      }
    }
    if (partOn("importParts", PART_SETUPS) && Array.isArray(body.setups)) {
      const clean = cleanSetups(body.setups);
      if (clean.length) {
        // One name, one setup, the same as presets above.
        let took = 0;
        let over = 0;
        for (const one of clean) {
          const at = setups.findIndex((x) => x.name === one.name);
          if (at < 0) {
            setups.push(one);
            took++;
            continue;
          }
          if (sameThing(setups[at], one)) {
            alreadyHad++;
            continue;
          }
          setups[at] = one;
          over++;
        }
        if (took || over) {
          setups = setups.slice(-40);
          saveSetups();
          if (took) extra.push(took + " model setup" + (took === 1 ? "" : "s"));
          if (over)
            extra.push(
              over + (over === 1 ? " model setup replaced" : " model setups replaced") + " by name",
            );
        }
      }
    }
    // Only when the file actually named a chat. Every file arrives with this
    // list present and usually empty, so counting it as taken would put "the
    // chats switched off" on the end of every import that never carried one.
    if (partOn("importParts", PART_CHATS) && body.chatsOff.length) {
      const ids = body.chatsOff.map((x: any) => String(x)).slice(0, 500);
      let added = 0;
      for (const id of ids)
        if (chatsOff.indexOf(id) < 0) {
          chatsOff.push(id);
          added++;
        }
      if (added) {
        saveChatsOff();
        extra.push("the chats switched off");
      } else {
        alreadyHad += ids.length;
      }
    }

    if (!took && !extra.length)
      return alreadyHad
        ? "Everything in that file was already here, so nothing changed."
        : wanted.length
          ? "Nothing in that file matched what you chose to take."
          : "Nothing is chosen under What to take from a file, so nothing was taken.";
    persist(true);
    syncExtras();
    const said = took ? took + " setting" + (took === 1 ? "" : "s") : "";
    const skipped = alreadyHad
      ? " " + alreadyHad + (alreadyHad === 1 ? " was" : " were") + " already here and left alone."
      : "";
    return "Imported " + [said].concat(extra).filter(Boolean).join(", ") + "." + skipped;
  }

  // Save text as a file. False if the browser refused, which some private
  // windows do, and which is worth saying rather than looking like nothing
  // happened.
  function downloadText(filename: string, text: string): boolean {
    try {
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
      }, 1000);
      return true;
    } catch (_) {
      return false;
    }
  }

  // Every file in a selection, read before any of them is applied, so one
  // import covers the lot and its count is the real total rather than the last
  // file's. Order is kept: where two files carry the same name, the later one
  // is the one that stands.
  function readAllAsText(files: any[], cb: (texts: Array<string | null>) => void): void {
    const out: Array<string | null> = new Array(files.length);
    let left = files.length;
    if (!left) {
      cb(out);
      return;
    }
    files.forEach((file, at) => {
      readFileAsText(file, (text) => {
        out[at] = text;
        left--;
        if (left === 0) cb(out);
      });
    });
  }

  function readFileAsText(file: any, cb: (text: string | null) => void): void {
    try {
      const reader = new FileReader();
      reader.onload = () => cb(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => cb(null);
      reader.readAsText(file);
    } catch (_) {
      cb(null);
    }
  }

  function readFileAsDataUrl(file: any, cb: (url: string | null) => void): void {
    try {
      const reader = new FileReader();
      reader.onload = () => cb(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => cb(null);
      reader.readAsDataURL(file);
    } catch (_) {
      cb(null);
    }
  }

  // ---- picking which parts ----
  // One builder for all four lists, so the checkbox that says "Your prompt"
  // means the same thing whether you are exporting it, importing it, resetting
  // it, or deciding what a bug report carries.
  //
  // An empty record means everything is on. That way a fresh install and
  // somebody who has never opened one of these behave the same, and the stored
  // value only ever holds a choice somebody actually made.
  // How long All and None hold the press before letting go, about as long
  // as a quick tap.
  const NUDGE_MS = 110;
  // How long the knob takes to slide and spring back, as the switch's
  // transition says.
  const KNOB_MS = 320;
  function motionStill(): boolean {
    try {
      if (cfg.reduceMotion) return true;
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_) {
      return false;
    }
  }

  function partOn(which: string, id: string): boolean {
    const held = cfg[which];
    if (!held || typeof held !== "object") return true;
    return held[id] !== false;
  }

  function setPart(which: string, id: string, on: boolean) {
    const next = Object.assign({}, cfg[which] || {});
    next[id] = on;
    cfg[which] = next;
    persist(true);
  }

  function partsPicker(
    which: string,
    list: Array<{ id: string; label: string; what: string }>,
    repaintOnChange?: boolean,
  ): HTMLElement {
    const wrap = el("div", "arf-col");
    wrap.setAttribute("data-arf-picker", which);

    const bar = el("div", "arf-row");
    const said = el("span", "arf-note arf-grow", "");
    const all = button("All", false);
    all.className += " arf-mini2";
    all.setAttribute("data-arf-pick", "all");
    const none = button("None", false);
    none.className += " arf-mini2";
    none.setAttribute("data-arf-pick", "none");
    const boxes: HTMLInputElement[] = [];
    const sayChosen = () => {
      const chosen = list.filter((p) => partOn(which, p.id)).length;
      said.textContent = chosen + " of " + list.length + " chosen";
      all.disabled = chosen === list.length;
      all.style.opacity = all.disabled ? "0.45" : "1";
      none.disabled = chosen === 0;
      none.style.opacity = none.disabled ? "0.45" : "1";
    };
    // Every box is turned where it stands, with the same press a finger
    // gives it: the knob stretches toward where it is going, then lets go and
    // springs into place. The rebuild waits for the knobs, as it does for one.
    // With Reduce motion on there is no stretch, so nothing waits for it.
    const pickAll = (on: boolean) => {
      const next: Record<string, boolean> = {};
      for (const p of list) next[p.id] = on;
      cfg[which] = next;
      persist(true);
      const moving = boxes.filter((b) => b.checked !== on);
      const flip = () => {
        for (const box of moving) {
          box.checked = on;
          box.classList.remove("arf-nudge");
        }
        sayChosen();
        // Anything that hangs off these parts opens or closes now.
        reveal();
        // Past the knob's whole slide, spring included, so the rebuild does
        // not cut the spring short.
        if (repaintOnChange !== false) settle(KNOB_MS + 60);
      };
      if (!moving.length || motionStill()) return flip();
      for (const box of moving) box.classList.add("arf-nudge");
      setTimeout(flip, NUDGE_MS);
    };
    all.addEventListener("click", () => pickAll(true));
    none.addEventListener("click", () => pickAll(false));
    sayChosen();
    bar.appendChild(said);
    bar.appendChild(all);
    bar.appendChild(none);
    wrap.appendChild(bar);

    for (const p of list) {
      const row = el("div", "arf-col");
      // The box and only the box, the same as every switch on the panel. These
      // lists include the reset one, where a stray press on a name would tick a
      // part for putting back without anybody meaning it to.
      const lab = el("div", "arf-between");
      lab.appendChild(el("span", "arf-lab arf-grow", p.label));
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "arf-box";
      box.checked = partOn(which, p.id);
      box.setAttribute("data-arf-part", which + ":" + p.id);
      box.setAttribute("aria-label", p.label);
      box.addEventListener("change", () => {
        setPart(which, p.id, !!box.checked);
        sayChosen();
        reveal();
        if (repaintOnChange !== false) settle();
      });
      boxes.push(box);
      lab.appendChild(box);
      row.appendChild(lab);
      if (p.what) row.appendChild(note(p.what));
      wrap.appendChild(row);
    }
    return wrap;
  }

  // The settings parts plus the two that are not settings, which is the list
  // import, export and reset all offer.
  function transferParts(): Array<{ id: string; label: string; what: string }> {
    return PARTS.map((p) => ({ id: p.id, label: p.label, what: p.what })).concat([
      {
        id: PART_PRESETS,
        label: "Saved presets",
        what: "The ones you saved. The four built in are always there and are never in a file.",
      },
      {
        id: PART_SETUPS,
        label: "Saved model setups",
        what: "Which connection refines, and the thinking and samplers with it. A connection id names nothing on another account, so a setup that crosses one needs its connection picked again.",
      },
      {
        id: PART_CHATS,
        label: "Chats you switched off",
        what: "A list of chat ids. Your account already keeps them for every device, so this is for a backup. The ids name chats that will not exist on another account.",
      },
    ]);
  }

  // Which settings keys a chosen set of parts covers.
  function keysFor(which: string): string[] {
    const out: string[] = [];
    for (const p of PARTS) if (partOn(which, p.id)) out.push.apply(out, p.keys);
    return out;
  }

  // ---- the big editor ----
  // A block's text is a paragraph or two, and a four-row box in a drawer is a
  // letterbox to write one in. This opens the same text in something the size
  // of the screen.
  //
  // It does not focus the box on the way in. Focusing a textarea is what raises
  // the keyboard on a phone, which covers the thing you opened, and somebody
  // who wants to type will tap it anyway.
  let closeBig: (() => void) | null = null;
  // The same, at once, for teardown, which leaves nothing behind to fade.
  let closeBigNow: (() => void) | null = null;

  // done is left out for a viewer: something to read at full size rather than
  // edit, which is what the preview wants.
  function openBig(label: string, initial: string, done?: (text: string) => void) {
    if (typeof document === "undefined") return;
    if (closeBig) {
      try {
        closeBig();
      } catch (_) {}
    }
    const over = el("div", "arf-over");
    const box = el("div", "arf-bigbox arf");
    const head = el("div", "arf-between");
    head.appendChild(el("span", "arf-cardh arf-grow", label));
    box.appendChild(head);

    const ta = document.createElement("textarea");
    ta.className = "arf-field arf-mono arf-bigta";
    ta.value = initial;
    ta.setAttribute("aria-label", label);
    // A viewer, opened with no done, is read only. It has no cursor either,
    // since a cursor says it can be typed in.
    if (!done) {
      ta.readOnly = true;
      ta.style.caretColor = "transparent";
    }
    box.appendChild(ta);

    const row = el("div", "arf-row");
    row.style.justifyContent = "flex-end";
    const copy = button("Copy", false);
    copy.addEventListener("click", () => {
      copyText(ta.value);
    });
    row.appendChild(copy);
    const cancel = button(done ? "Cancel" : "Close", false);
    row.appendChild(cancel);
    let save: any = null;
    if (done) {
      save = button("Done", true);
      row.appendChild(save);
    }
    box.appendChild(row);
    over.appendChild(box);
    const shut = showOver(over, box);
    cancel.addEventListener("click", shut);
    if (save && done)
      save.addEventListener("click", () => {
        const text = ta.value;
        shut();
        done(text);
      });
  }

  // Puts a full-size view on the page and answers the function that closes it.
  // Escape and a tap on the dark part close it too, the way every sheet on a
  // phone does. Only one is open at a time.
  function showOver(over: HTMLElement, box: HTMLElement): () => void {
    const onKey = (e: any) => {
      if (e && e.key === "Escape") shut();
    };
    function shutAt(now: boolean) {
      leave(over, now);
      try {
        document.removeEventListener("keydown", onKey);
      } catch (_) {}
      if (closeBig === shut) {
        closeBig = null;
        closeBigNow = null;
      }
    }
    // Also a click listener, so it takes nothing.
    function shut() {
      shutAt(false);
    }
    over.addEventListener("click", (e: any) => {
      if (e && e.target === over) shut();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(over);
    closeBig = shut;
    closeBigNow = () => shutAt(true);
    // The scheme and the readability sweep apply here too: this is a panel of
    // ours sitting on the page rather than inside the drawer.
    setScheme(box);
    try {
      requestAnimationFrame(() => sweepReadable(box));
    } catch (_) {}
    return shut;
  }

  // A refine's before and after at the size of the screen, marked the same way
  // as in its card, with the switch between the two views. The box in the card
  // shows a few lines at a time, which is not enough to read a long reply by.
  function openDiffBig(label: string, before: string, after: string, held?: string) {
    if (typeof document === "undefined") return;
    if (closeBig) {
      try {
        closeBig();
      } catch (_) {}
    }
    const over = el("div", "arf-over");
    const box = el("div", "arf-bigbox arf");
    box.setAttribute("data-arf-bigdiff", "1");
    const head = el("div", "arf-between");
    head.appendChild(el("span", "arf-cardh arf-grow", label));
    box.appendChild(head);
    box.appendChild(changedHead("What changed"));
    const body = el("div", "arf-bigdiff");
    body.appendChild(diffWell(before, after, held));
    box.appendChild(body);
    const row = el("div", "arf-row");
    row.style.justifyContent = "flex-end";
    const close = button("Close", false);
    row.appendChild(close);
    box.appendChild(row);
    over.appendChild(box);
    const shut = showOver(over, box);
    close.addEventListener("click", shut);
  }
  disposers.push(() => {
    if (closeBigNow) {
      try {
        closeBigNow();
      } catch (_) {}
    }
  });

  // ---- presets ----
  // A named copy of the refining setup, so somebody who writes one set of rules
  // for prose and another for dialogue can move between them without keeping
  // both in a text file somewhere.
  // setup is the name of a saved model setup to load with it, when one is
  // chosen. Held as a name rather than as the setup's values: a setup carries a
  // connection id, which names nothing on anybody else's account, so a preset
  // that carried the values could not be shared. A name that matches nothing on
  // the machine reading it is simply not loaded, and the card says so.
  let presetName = "";
  // The setup the picker is showing. Follows whichever preset is selected, so
  // choosing one in the list shows what that preset asks for rather than what
  // was left in the box from the last one looked at.
  let presetSetup = "";
  let presetSaid: string | null = null;
  // What the panel held before the last pick loaded a preset over it, so a pick
  // made to see what is in a preset can be taken back. One step, not a history:
  // anyone wanting the step before that has the preset itself to load again.
  // Cleared by a save, since Put it back after saving would mean two different
  // things at once.
  let presetUndo: {
    settings: Record<string, any>;
    setup: Record<string, any>;
    pick: string;
    list: "blocks" | "userBlocks";
  } | null = null;

  // The two that come with it, offered alongside your own. They are not stored
  // and cannot be renamed or deleted, so they are always there to go back to.
  function builtIn(): Preset[] {
    return BUILT_IN_PROMPTS.map((p) => ({
      name: p.name,
      at: 0,
      // Into the list it was written for, and only that one. A prompt for your
      // own turn loaded over the prompt for replies would be the wrong job
      // asked of every reply in the chat.
      //
      // The prompt and nothing else. thinkingMode belongs to a model setup, not
      // a preset, so applyPreset skips it. A preset keeps the prompt and a setup
      // keeps what runs it, so loading a prompt never changes your model.
      //
      // Which model a prompt is written for is still said, in its name and in
      // its description, because that is advice about what to pick rather than
      // a switch to flip on somebody's behalf.
      settings: p.mine
        ? { userBlocks: p.blocks.map((b) => ({ ...b })) }
        : { blocks: p.blocks.map((b) => ({ ...b })) },
    }));
  }
  const isBuiltIn = (name: string) => BUILT_IN.indexOf(name) >= 0;
  const allPresets = (): Preset[] => builtIn().concat(presets);

  function loadPresets() {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem(PRESETS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list))
        presets = list
          .filter((x: any) => x && typeof x === "object" && x.name)
          .slice(0, 60)
          .map((x: any) => ({
            name: String(x.name),
            at: Number(x.at) || 0,
            settings: x.settings && typeof x.settings === "object" ? x.settings : {},
            setup: typeof x.setup === "string" ? x.setup : undefined,
          }));
    } catch (_) {
      presets = [];
    }
  }
  loadPresets();

  function savePresets() {
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    } catch (_) {}
    // And up to the account, so a preset saved on a phone is there on a laptop.
    // Not while the account's presets could not be read.
    try {
      if (!unread.presets) send({ type: "save_presets", presets: presets });
    } catch (_) {}
    passesMoved();
  }

  // The passes are sent as the presets and setups they name, resolved. When
  // either changes, the backend is handed the passes again, held and not
  // written to the account, the same as when the panel opens.
  function passesMoved() {
    if (cfg.passMode !== "many") return;
    try {
      send({ type: "set_settings", settings: forBackend(), keep: true });
    } catch (_) {}
  }

  // ---- model setups ----
  // A named set of the Model tab: the connection, the thinking, the wait and
  // the samplers. Presets keep the prompt; these keep what runs it, so the same
  // prompt can be sent to a cheap model one minute and a good one the next
  // without either of them being edited to do it.
  let setupPick = "";
  let setupName = "";
  // The Model tab as it stood before the last pick loaded a setup over it. Same
  // one step back the presets get, for the same reason.
  let setupUndo: { settings: Record<string, any>; pick: string } | null = null;
  let setupSaid: string | null = null;

  function cleanSetups(list: any): Setup[] {
    return (Array.isArray(list) ? list : [])
      .filter((x: any) => x && typeof x === "object" && x.name)
      .slice(0, 40)
      .map((x: any) => ({
        name: String(x.name),
        at: Number(x.at) || 0,
        settings: x.settings && typeof x.settings === "object" ? x.settings : {},
      }));
  }

  function loadSetups() {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem(SETUPS_KEY);
      setups = cleanSetups(raw ? JSON.parse(raw) : []);
    } catch (_) {
      setups = [];
    }
  }
  loadSetups();

  function saveSetups() {
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem(SETUPS_KEY, JSON.stringify(setups));
    } catch (_) {}
    try {
      if (!unread["model setups"]) send({ type: "save_setups", setups: setups });
    } catch (_) {}
    passesMoved();
  }

  let setupAsk = "";
  function loadSetupsFromAccount() {
    setupAsk = "arf-setups-" + newId();
    send({ type: "load_setups", requestId: setupAsk });
  }

  function tookAccountSetups(msg: any): void {
    if (!msg || msg.requestId !== setupAsk) return;
    setupAsk = "";
    if (msg.failed) return readFailed("model setups", loadSetupsFromAccount);
    readWorked("model setups");
    // Another account's model setups in this browser are not used or sent up.
    if (!copyIsTheirs("setups", msg.who) && setups.length) {
      setups = [];
      try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(SETUPS_KEY);
      } catch (_) {}
      paint();
    }
    const clean = Array.isArray(msg.setups) ? cleanSetups(msg.setups) : [];
    if (clean.length) {
      setups = clean;
      try {
        if (typeof localStorage !== "undefined")
          localStorage.setItem(SETUPS_KEY, JSON.stringify(setups));
      } catch (_) {}
      passesMoved();
      log("setup",
        "brought " + clean.length + (clean.length === 1 ? " model setup" : " model setups") + " down from your account",
        true,
      );
      paint();
    } else if (setups.length) {
      saveSetups();
      log("setup",
        "sent " + setups.length + (setups.length === 1 ? " model setup" : " model setups") + " up to your account",
        true,
      );
    }
  }

  // What the Model tab says right now, copied rather than referenced so that
  // changing a sampler afterwards does not edit the setup it came from.
  function setupFromNow(): Record<string, any> {
    const out: Record<string, any> = {};
    for (const k of SETUP_KEYS)
      out[k] = k === "samplers" ? Object.assign({}, cfg.samplers || {}) : cfg[k];
    return out;
  }

  // A setup, put on. Every value is checked on the way in the same way the
  // fields themselves check it, so a hand-edited or out-of-date one cannot put
  // the panel into a state its own controls could not reach.
  function applySetup(one: Setup): number {
    let took = 0;
    for (const k of SETUP_KEYS) {
      if (!(k in one.settings)) continue;
      const got = one.settings[k];
      if (k === "samplers") {
        if (!got || typeof got !== "object" || Array.isArray(got)) continue;
        const clean: Record<string, number> = {};
        for (const f of SAMPLER_FIELDS) {
          const v = Number(got[f.id]);
          if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v)) continue;
          clean[f.id] = Math.min(f.max, Math.max(f.min, v));
        }
        cfg.samplers = clean;
        took++;
      } else if (k === "timeoutSecs") {
        const v = Number(got);
        if (!Number.isFinite(v)) continue;
        cfg.timeoutSecs = Math.min(3600, Math.max(0, Math.round(v)));
        took++;
      } else if (k === "costIn" || k === "costOut") {
        // Held to the same range the box is, and to a real number: a price is
        // the one setting here where a wrong value is not visible as a wrong
        // value, it is a plausible figure on the panel.
        const v = Number(got);
        if (!Number.isFinite(v)) continue;
        const field = COST_FIELDS.find((f) => f.key === k)!;
        cfg[k] = Math.min(field.max as number, Math.max(field.min as number, v));
        took++;
      } else if (typeof got === "string") {
        // A pick can only be given something it offers. A connection is the
        // exception: the list is the account's, not this file's, and a setup
        // saved before a connection was deleted still names it. That is said on
        // the card rather than corrected with no message, since the alternative is
        // refining with the wrong model.
        const field = COST_FIELDS.find((f) => f.key === k);
        const opts = field && field.options;
        if (k !== "connectionId" && opts && !opts.some((o) => o.value === got)) continue;
        cfg[k] = got;
        took++;
      }
    }
    if (took) persist(true);
    return took;
  }

  // Whether the connection a setting is pointed at, Refine using or the other
  // connection asked after a refusal, is one the account still has. Not asked
  // before the list has arrived, since not knowing yet and knowing it is gone
  // are different things to say.
  function lostConnection(key = "connectionId"): boolean {
    const id = String(cfg[key] || "");
    if (!id || !connections.length) return false;
    return !connections.some((c) => c.id === id);
  }

  // Whether a saved setup names a connection this account no longer has.
  function setupLost(one: Setup): boolean {
    const id = String(one.settings.connectionId || "");
    if (!id) return false;
    if (!connections.length) return false;
    return !connections.some((c) => c.id === id);
  }

  // The account's presets on load. The account wins when it has any; when it
  // has none and this browser does, this browser's go up. Same rule the
  // settings use, so the two cannot disagree about which copy is the real one.
  let presetAsk = "";

  function loadPresetsFromAccount() {
    presetAsk = "arf-presets-" + newId();
    send({ type: "load_presets", requestId: presetAsk });
  }

  function tookAccountPresets(msg: any): void {
    if (!msg || msg.requestId !== presetAsk) return;
    presetAsk = "";
    if (msg.failed) return readFailed("presets", loadPresetsFromAccount);
    readWorked("presets");
    presetsHeard = true;
    // Another account's presets in this browser are not used or sent up.
    if (!copyIsTheirs("presets", msg.who) && presets.length) {
      presets = [];
      try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(PRESETS_KEY);
      } catch (_) {}
      paint();
    }
    const list = Array.isArray(msg.presets) ? msg.presets : null;
    const clean = list
      ? list
          .filter((x: any) => x && typeof x === "object" && x.name)
          .slice(0, 60)
          .map((x: any) => ({
            name: String(x.name),
            at: Number(x.at) || 0,
            settings: x.settings && typeof x.settings === "object" ? x.settings : {},
            setup: typeof x.setup === "string" ? x.setup : undefined,
          }))
      : [];
    if (clean.length) {
      presets = clean;
      passesMoved();
      try {
        if (typeof localStorage !== "undefined")
          localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
      } catch (_) {}
      log("setup", "brought " + clean.length + (clean.length === 1 ? " preset" : " presets") + " down from your account", true);
      paint();
    } else if (presets.length) {
      savePresets();
      log("setup", "sent " + presets.length + (presets.length === 1 ? " preset" : " presets") + " up to your account", true);
    }
  }

  // Only the keys a preset owns, and each one copied rather than referenced, or
  // editing your rules would edit the preset you saved them from.
  function presetFromNow(): Record<string, any> {
    const out: Record<string, any> = {};
    for (const k of PRESET_KEYS) {
      if (k === "blocks") out.blocks = blockList("blocks").map((b) => ({ ...b }));
      else if (k === "userBlocks") out.userBlocks = blockList("userBlocks").map((b) => ({ ...b }));
      else if (k === "samplers") out.samplers = Object.assign({}, cfg.samplers || {});
      else out[k] = cfg[k];
    }
    return out;
  }

  // list is the prompt the load is for. A preset of yours holds both prompts,
  // as they were when it was saved, and only the one for the list it is loaded
  // into is taken. Taking both would put the other list back to how it stood
  // on the day the preset was saved, over whatever it holds now.
  function applyPreset(p: Preset, list: "blocks" | "userBlocks" = editing): number {
    let took = 0;
    for (const k of PRESET_KEYS) {
      if (!(k in p.settings)) continue;
      const got = p.settings[k];
      if (k === "blocks" || k === "userBlocks") {
        if (k !== list) continue;
        if (!Array.isArray(got)) continue;
        cfg[k] = got
          .filter((b: any) => b && typeof b === "object" && b.id)
          .slice(0, 40)
          .map((b: any) => ({
            id: String(b.id),
            on: b.on !== false,
            role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
            text: blockText(b.text),
            name: b.name == null ? "" : String(b.name),
          }));
        took++;
      } else if (k === "samplers") {
        if (!got || typeof got !== "object" || Array.isArray(got)) continue;
        const clean: Record<string, number> = {};
        for (const f of SAMPLER_FIELDS) {
          const v = Number(got[f.id]);
          if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v)) continue;
          clean[f.id] = Math.min(f.max, Math.max(f.min, v));
        }
        cfg.samplers = clean;
        took++;
      } else if (k === "contextMessages") {
        const v = Number(got);
        if (Number.isFinite(v)) {
          cfg.contextMessages = Math.min(40, Math.max(0, Math.round(v)));
          took++;
        }
      } else if (typeof got === "string") {
        cfg[k] = got;
        took++;
      }
    }
    if (took) persist(true);
    return took;
  }

  // Loading a preset, from a pick or from the button. One function, because a
  // pick that did a different thing from the button is how the panel and the
  // picker come apart in the first place.
  //
  // The state it replaces is kept first, so a pick made to look inside a preset
  // is not a one-way door.
  //
  // wasPick is the picker's value before the caller changed it. The change
  // handler sets the pick first, so reading it here would snapshot the preset
  // being loaded and leave Put it back pointing at the thing it just undid.
  function loadPreset(p: Preset, wasPick?: string): void {
    const before = {
      settings: presetFromNow(),
      setup: setupFromNow(),
      pick: wasPick === undefined ? currentPick() : wasPick,
      list: editing,
    };
    const took = applyPreset(p, editing);
    // Taking one of the eight marks them as seen. Changing them later is then
    // worth a line, and changing them for somebody who has never touched one
    // is not.
    if (took && isBuiltIn(p.name)) markBuiltInSeen();
    let alsoSaid = "";
    const wants = String(p.setup || "");
    if (wants) {
      const one = setups.find((x) => x.name === wants);
      if (one) {
        applySetup(one);
        alsoSaid = " Model setup " + wants + " went on with it.";
        log("setup", "loaded the model setup " + wants + " with the preset", true);
      } else {
        // Named but not here, which is what a shared preset looks like. Said
        // out loud rather than passed over: the reader picked a preset that
        // expects a particular model, and is now running it on whatever was
        // already set.
        alsoSaid =
          " It asks for the model setup " + wants + ", which is not saved on this device.";
      }
    }
    // Nothing changed means nothing to put back, and an offer to undo a load
    // that did nothing reads as though something happened.
    presetUndo = took ? before : null;
    // A short word, unless it also says something about the model setup.
    presetSaid = sayLine(
      "preset",
      took ? "Loaded " + p.name + "." + alsoSaid : "There was nothing in that preset to load." + alsoSaid,
      !alsoSaid,
      () => (presetSaid = null),
    );
    log("setup", "loaded the preset " + p.name, true);
  }

  // Loading a model setup, from a pick or from the button, keeping what it
  // replaces so the pick can be taken back.
  function loadSetup(one: Setup, wasPick?: string): void {
    const before = { settings: setupFromNow(), pick: wasPick === undefined ? setupPick : wasPick };
    const took = applySetup(one);
    setupUndo = took ? before : null;
    setupSaid = sayLine("setup", took ? "Loaded " + one.name + "." : "There was nothing in that setup to load.", true, () => (setupSaid = null));
    log("setup", "loaded the model setup " + one.name, true);
  }

  // The preset the box names, whether it comes with the extension or is one of
  // yours. Read in two places, so it is named once.
  function chosenPreset(): any {
    return allPresets().find((p: any) => p.name === currentPick()) || null;
  }

  function buildPresetCard(): HTMLElement {
    const wrap = card(
      "Presets",
      "Four are built in: one for replies and one for your own messages, each with a version for models that think. A preset you save holds both prompts, how many earlier messages are read, and the reading limits. Loading one changes only the prompt for the list you are on. Nothing from the Model tab is in it.",
      presets.length ? presets.length + " yours" : BUILT_IN.length + " built in",
    );

    const sel = document.createElement("select");
    sel.className = "arf-field";
    sel.setAttribute("aria-label", "Saved presets");
    sel.setAttribute("data-arf-field", "presetPick");
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "Pick a preset";
    sel.appendChild(none);
    // Under headings, because four that come with it and however many of your
    // own is a column nobody can read. A heading is not an option: the browser
    // draws it grayed and will not let it be picked, which is what makes it a
    // heading rather than an entry that does nothing.
    //
    // The two halves are told apart by which prompt they carry, not by name, so
    // one of yours goes under the heading it belongs to whichever list you were
    // editing when you saved it.
    const builtIns = new Map(BUILT_IN_PROMPTS.map((p) => [p.name, p]));
    const groups: Array<{ head: string; of: Preset[] }> = [
      { head: "For replies", of: [] },
      { head: "For your messages", of: [] },
      { head: "Yours", of: [] },
    ];
    for (const one of allPresets()) {
      const known = builtIns.get(one.name);
      // A built-in preset is written for one list or the other and carries only
      // that list, so loading the wrong one changes the prompt you are not
      // looking at and leaves the one you are looking at as it was. The list
      // you are not editing is left out rather than offered.
      //
      // Yours are not filtered. One of them can carry either list, or both, and
      // you are the one who saved it, so which tab you happen to be on is not
      // this menu's business.
      if (known && known.mine !== editingYours()) continue;
      if (known) groups[known.mine ? 1 : 0].of.push(one);
      else groups[2].of.push(one);
    }
    for (const group of groups) {
      if (!group.of.length) continue;
      const head = document.createElement("optgroup");
      head.label = group.head;
      for (const one of group.of) {
        const op = document.createElement("option");
        op.value = one.name;
        // The heading says which prompt it is for, so the entry under it does
        // not have to say it again.
        const known = builtIns.get(one.name);
        op.textContent = known ? known.label : one.name;
        head.appendChild(op);
      }
      sel.appendChild(head);
    }
    // Switching lists can take the chosen one out of the menu. Left as it was,
    // the box shows blank while every button beside it still acts on a preset
    // that is no longer on screen.
    if (presetsHeard && currentPick() && !groups.some((g) => g.of.some((x) => x.name === currentPick()))) {
      pickPreset("");
      presetSaid = sayLine("preset", null);
    }
    sel.value = currentPick();
    // Whether what is on screen still matches the preset the box names.
    //
    // Loading one sets the box, and changing a setting afterwards does not
    // clear it, so this is what lets the panel say the two differ. A built-in
    // preset's blocks are locked, but the thinking setting it carries is not,
    // so a built-in one can differ too.
    const driftedFromPick = () => {
      const p = chosenPreset();
      if (!p || !p.settings) return false;
      try {
        // Only the keys the preset actually carries. A built-in one holds the
        // block list it was written for and the thinking setting, and nothing
        // else, so measuring it against every setting on the panel would call
        // it changed the moment it loaded.
        // steady rather than JSON.stringify: loading a preset rebuilds every
        // block as id, on, role, text, name, and the built-in ones are written
        // id, name, on, role, text. Same values, different order, and a plain
        // stringify called them different the moment one was loaded.
        //
        // The other list's prompt is left out. A load never takes it, so it
        // can differ from the preset without anything on this list changing.
        const now: Record<string, any> = presetFromNow();
        const other = editingYours() ? "blocks" : "userBlocks";
        for (const k of Object.keys(p.settings)) {
          if (k === other) continue;
          if (steady(now[k]) !== steady(p.settings[k])) return true;
        }
        return false;
      } catch (_) {
        return false;
      }
    };
    sel.addEventListener("change", () => {
      const was = currentPick();
      pickPreset(sel.value);
      presetName = sel.value;
      const now = allPresets().find((p) => p.name === sel.value);
      presetSetup = String((now && now.setup) || "");
      presetSaid = sayLine("preset", null);
      // Picking loads it, so the prompt on screen is always the preset the
      // picker names, and Update selected cannot save one over another.
      if (now) loadPreset(now, was);
      paint();
    });
    wrap.appendChild(selectBox(sel));

    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "arf-field";
    nameIn.placeholder = "A name for this preset";
    nameIn.value = presetName;
    nameIn.setAttribute("aria-label", "Preset name");
    nameIn.setAttribute("data-arf-field", "presetName");
    nameIn.addEventListener("input", () => {
      presetName = nameIn.value;
    });
    wrap.appendChild(nameIn);

    const chosen = () => chosenPreset();
    const chosenIsYours = () => !!currentPick() && !isBuiltIn(currentPick());

    // Which saved model setup, if any, loads with this preset. Sits above the
    // buttons because it is part of what Save as new and Update selected write
    // down, not a thing you do to the preset afterwards.
    const withSetup = el("div", "arf-col arf-under");
    withSetup.setAttribute("data-arf-row", "presetSetup");
    withSetup.appendChild(
      labelRow({
        label: "Model setup to load with it",
        hint: "Optional. Loading this preset also loads this model setup. None leaves the Model tab as it is.",
      }),
    );
    const setupSel = document.createElement("select");
    setupSel.className = "arf-field";
    setupSel.setAttribute("aria-label", "Model setup to load with it");
    setupSel.setAttribute("data-arf-field", "presetSetup");
    const noSetup = document.createElement("option");
    noSetup.value = "";
    noSetup.textContent = setups.length ? "None" : "No setups saved yet";
    setupSel.appendChild(noSetup);
    for (const one of setups) {
      const o = document.createElement("option");
      o.value = one.name;
      o.textContent = one.name;
      setupSel.appendChild(o);
    }
    // A preset saved on another machine can name a setup this one has never
    // had. Kept in the list rather than reset to none with no message, so updating the
    // preset here does not throw the link away.
    if (presetSetup && !setups.some((x) => x.name === presetSetup)) {
      const o = document.createElement("option");
      o.value = presetSetup;
      o.textContent = presetSetup + " (not on this device)";
      setupSel.appendChild(o);
    }
    // The prompts that come with the extension cannot hold this. Picking one
    // here still works, because Save as new writes it onto the copy, but Update
    // selected is grayed out on a built-in prompt and switching the picker puts
    // the box back to what the next preset carries. Without this line the pick
    // looks like it took and then goes without a word.
    const builtInSaid = note(
      "A built-in prompt cannot hold this. Press Save as new and the copy keeps it.",
    );
    builtInSaid.setAttribute("data-arf-builtin-setup", "1");
    const sayBuiltIn = () => {
      builtInSaid.hidden = !presetSetup || !isBuiltIn(currentPick());
    };

    setupSel.value = presetSetup;
    setupSel.addEventListener("change", () => {
      presetSetup = setupSel.value;
      sayBuiltIn();
    });
    withSetup.appendChild(selectBox(setupSel));

    sayBuiltIn();
    withSetup.appendChild(builtInSaid);
    wrap.appendChild(withSetup);

    // Said once the prompt stops matching the preset the box names. A built-in
    // preset cannot be written over, so the way to keep a change is to save it
    // under a name of your own, and this is where somebody is told that while
    // it still matters.
    if (driftedFromPick()) {
      const drift = note(
        isBuiltIn(currentPick())
          ? "You have changed the prompt since loading " +
            currentPick() +
            ". A built-in prompt cannot be written over, so put a name in the box and press Save as new to keep this."
          : "You have changed the prompt since loading " +
            currentPick() +
            ". Press Update selected to keep it, or Save as new for a second copy.",
      );
      drift.setAttribute("data-arf-preset-drift", isBuiltIn(currentPick()) ? "built-in" : "yours");
      wrap.appendChild(drift);
    }

    const row = el("div", "arf-row");

    // Picking already loads, so this is only for loading the one already picked
    // a second time, which is how you throw away edits and get the saved
    // wording back. Named for that, because "Load" next to a picker that loads
    // reads as the thing you have to press to make the pick happen.
    const load = button("Load it again", false);
    load.setAttribute("data-arf-preset", "load");
    load.disabled = !chosen();
    load.style.opacity = load.disabled ? "0.45" : "1";
    load.addEventListener("click", () => {
      const p = chosen();
      if (!p) return;
      loadPreset(p);
      paint();
    });

    // Only there when a load has something behind it. A button offering to put
    // back nothing is worse than no button.
    const putBack = button("Put it back", false);
    putBack.setAttribute("data-arf-preset", "undo");
    putBack.addEventListener("click", () => {
      const back = presetUndo;
      if (!back) return;
      if (
        back.pick === currentPick() &&
        sameSettings(back.settings, presetFromNow()) &&
        sameSettings(back.setup, setupFromNow())
      ) {
        presetUndo = null;
        presetSaid = sayLine("preset", "This is already what was here before. Nothing changed.", true, () => (presetSaid = null));
        paint();
        return;
      }
      applyPreset({ name: "", at: 0, settings: back.settings }, back.list);
      applySetup({ name: "", at: 0, settings: back.setup });
      // The picker goes back with it. Leaving it on the preset that was just
      // undone is the same mismatch this whole change is here to stop.
      pickPreset(back.pick);
      presetName = back.pick;
      const was = allPresets().find((x) => x.name === back.pick);
      presetSetup = String((was && was.setup) || "");
      presetUndo = null;
      presetSaid = sayLine("preset", "Put back what was here before.", true, () => (presetSaid = null));
      log("setup", "put back what the preset replaced", true);
      paint();
    });

    const asNew = button("Save as new", false);
    asNew.setAttribute("data-arf-preset", "new");
    asNew.addEventListener("click", () => {
      const name = String(presetName || "").trim();
      if (!name) {
        presetSaid = sayLine("preset", "Give it a name first.", false, () => (presetSaid = null));
        paint();
        return;
      }
      if (isBuiltIn(name)) {
        presetSaid = sayLine("preset", "That name belongs to a built-in prompt. Pick another.", false, () => (presetSaid = null));
        paint();
        return;
      }
      if (presets.some((p) => p.name === name)) {
        presetSaid = sayLine("preset", "There is already a preset called that. Use Update selected, or pick another name.", false, () => (presetSaid = null));
        paint();
        return;
      }
      presets.push({ name: name, at: Date.now(), settings: presetFromNow(), setup: presetSetup || undefined });
      presets = presets.slice(-60);
      savePresets();
      carryFolds(currentPick(), name, true);
      pickPreset(name);
      presetUndo = null;
      presetSaid = sayLine("preset", "Saved " + name + ".", true, () => (presetSaid = null));
      paint();
    });

    const update = button("Update selected", false);
    update.setAttribute("data-arf-preset", "update");
    update.disabled = !chosenIsYours();
    update.style.opacity = update.disabled ? "0.45" : "1";
    update.addEventListener("click", () => {
      const p = chosen();
      if (!p || isBuiltIn(p.name)) return;
      if (sameSettings(p.settings, presetFromNow()) && String(p.setup || "") === String(presetSetup || "")) {
        presetSaid = sayLine("preset", p.name + " already holds these settings. Nothing changed.", true, () => (presetSaid = null));
        paint();
        return;
      }
      p.settings = presetFromNow();
      p.setup = presetSetup || undefined;
      p.at = Date.now();
      savePresets();
      presetUndo = null;
      presetSaid = sayLine("preset", "Updated " + p.name + ".", true, () => (presetSaid = null));
      paint();
    });

    const rename = button("Rename selected", false);
    rename.setAttribute("data-arf-preset", "rename");
    rename.disabled = !chosenIsYours();
    rename.style.opacity = rename.disabled ? "0.45" : "1";
    rename.addEventListener("click", () => {
      const p = chosen();
      const name = String(presetName || "").trim();
      if (!p || isBuiltIn(p.name)) return;
      if (!name) {
        presetSaid = sayLine("preset", "Put the new name in the box first.", false, () => (presetSaid = null));
        paint();
        return;
      }
      if (name === p.name) {
        presetSaid = sayLine("preset", "That is already its name. Type a different one.", false, () => (presetSaid = null));
        paint();
        return;
      }
      if (isBuiltIn(name) || presets.some((x) => x.name === name)) {
        presetSaid = sayLine("preset", "There is already a preset called that. Pick another name.", false, () => (presetSaid = null));
        paint();
        return;
      }
      carryFolds(p.name, name, false);
      repick(p.name, name);
      p.name = name;
      savePresets();
      // A rename keeps what the preset holds. Changes made since it was loaded
      // stay on the panel and are not in it, which a rename alone could hide,
      // so it says so.
      const drifted = driftedFromPick();
      presetSaid = sayLine(
        "preset",
        drifted ? "Renamed. Only the name changed, so your changes are not saved in it yet." : "Renamed.",
        !drifted,
        () => (presetSaid = null),
      );
      paint();
    });

    const drop = button("Delete", false);
    drop.className += " arf-danger";
    drop.setAttribute("data-arf-preset", "delete");
    drop.disabled = !chosenIsYours();
    drop.style.opacity = drop.disabled ? "0.45" : "1";
    drop.addEventListener("click", () => {
      const p = chosen();
      if (!p || isBuiltIn(p.name)) return;
      askFirst(
        "preset:" + p.name,
        {
          title: "Delete preset",
          message:
            "Delete the preset " + p.name + "? It holds a whole prompt, and there is no undo.",
          confirmLabel: "Delete",
          // Deletes, so it is drawn as danger.
          variant: "danger",
        },
        "Press Delete again to remove " + p.name + ".",
        () => {
          presets = presets.filter((x) => x !== p);
          savePresets();
          carryFolds(p.name, null, false);
          repick(p.name, "");
          presetName = "";
          presetSetup = "";
          presetSaid = sayLine("preset", "Deleted " + p.name + ".", true, () => (presetSaid = null));
          paint();
        },
      );
    });

    // Only on the list the load changed. The picker it puts back belongs to
    // that list, and from the other one it would name the wrong prompt.
    if (presetUndo && presetUndo.list === editing) row.appendChild(putBack);
    // The picked preset's own buttons on this row, and the two that use the
    // name box on the next, the same split Auto Retry's preset bar uses.
    // Update selected and Delete are held together, so a drawer narrowed by
    // UI Scale never leaves Delete on a line of its own.
    row.appendChild(load);
    row.appendChild(heldTogether(update, drop));
    wrap.appendChild(row);
    const named = el("div", "arf-row");
    named.appendChild(asNew);
    named.appendChild(rename);
    wrap.appendChild(named);
    if (currentPick() && isBuiltIn(currentPick())) {
      const which = BUILT_IN_PROMPTS.find((p) => p.name === currentPick());
      if (which) wrap.appendChild(note(which.what));
      wrap.appendChild(
        note(
          "One of the four built in. It cannot be changed. To change it, put a name in the box above and press Save as new. The copy is yours and opens for editing.",
        ),
      );
    }
    if (presetSaid) {
      const said = note(presetSaid);
      said.setAttribute("data-arf-said", "preset");
      wrap.appendChild(said);
    }
    return wrap;
  }

  // ---- putting everything back ----
  function buildResetInto(wrap: HTMLElement) {
    wrap.appendChild(el("div", "arf-rule"));
    const head = el("div", "arf-row");
    // No mark on the heading. The warning under it carries one, and the same
    // mark twice in one card reads as two separate warnings.
    head.appendChild(el("span", "arf-lab arf-grow", "Start again"));
    wrap.appendChild(head);
    wrap.appendChild(
      bad(
        "This cannot be undone. If your prompt is among the parts below, every block you wrote and every rule in them is gone. Export first if there is any chance you want it back.",
      ),
    );
    const chosen = transferParts().filter((p) => partOn("resetParts", p.id));
    const row = el("div", "arf-row");
    const go = button(
      chosen.length === transferParts().length ? "Reset everything" : "Reset the " + chosen.length + " chosen",
      false,
    );
    go.className += " arf-danger";
    go.setAttribute("data-arf-reset", "1");
    go.disabled = !chosen.length;
    go.style.opacity = chosen.length ? "1" : "0.45";
    go.addEventListener("click", () =>
      resetAll().catch((e: any) => {
        log("problem", "the reset did not finish: " + ((e && e.message) || String(e)));
        toast("The reset did not finish. The Log says why.", true, "warning");
      }),
    );
    row.appendChild(go);
    wrap.appendChild(row);
    if (resetSaid) {
      const said = resetArmed ? bad(resetSaid) : note(resetSaid);
      // Press it again waits on its own timer.
      if (!resetArmed) said.setAttribute("data-arf-said", "reset");
      wrap.appendChild(said);
    }
    wrap.appendChild(
      fold("What to put back", (body) => {
        body.appendChild(
          note(
            "Only what is switched on here is reset. Everything else is left exactly as it is, so you can start your prompt again without losing your connection, your limits and your presets.",
          ),
        );
        body.appendChild(partsPicker("resetParts", transferParts()));
      }),
    );
  }

  let resetSaid: string | null = null;

  async function resetAll() {
    const chosen = transferParts().filter((p) => partOn("resetParts", p.id));
    if (!chosen.length) return;
    // A confirmation, because this is the one control here that throws work
    // away. Everything else on the panel is a switch or a box you can put back.
    const names = chosen.map((p) => p.label.toLowerCase()).join(", ");
    const title = "Reset " + (chosen.length === transferParts().length ? "everything" : "these?");
    const message =
      "This puts back the defaults for: " +
      names +
      ". There is no undo, and your prompt is not recoverable unless you exported it.";
    const said = await askHost({ title: title, message: message, confirmLabel: "Reset", variant: "danger" });
    const asked = said !== null;
    let yes = said === true;
    if (!asked) {
      // A host with no confirm dialog, or one that refused. Asked in the panel
      // rather than resetting on a single tap. The same window as every other
      // "press it again" in the panel, so the wait never depends on which
      // button you are looking at.
      if (!resetArmed) {
        resetArmed = true;
        sayLine("reset", null);
        resetSaid =
          "Press it again to confirm. Everything goes back to its default and there is no undo.";
        paint();
        setTimeout(() => {
          if (!resetArmed) return;
          resetArmed = false;
          resetSaid = null;
          paint();
        }, ARM_MS);
        return;
      }
      yes = true;
    }
    if (!yes) {
      resetArmed = false;
      return;
    }
    resetArmed = false;
    // Only the keys the chosen parts cover. Which tab you were looking at is
    // never among them: putting that back would throw you off the page you
    // pressed the button on, which reads as the panel breaking.
    for (const k of keysFor("resetParts")) cfg[k] = (CONFIG as any)[k];
    if (partOn("resetParts", PART_PRESETS)) {
      presets = [];
      cfg.presetPick = "";
      cfg.presetPickYours = "";
      pickPreset("");
      presetName = "";
      presetSetup = "";
      savePresets();
    }
    if (partOn("resetParts", PART_SETUPS)) {
      setups = [];
      setupPick = "";
      setupName = "";
      saveSetups();
    }
    if (partOn("resetParts", PART_CHATS)) {
      chatsOff = [];
      saveChatsOff();
    }
    preview = null;
    persist(true);
    syncExtras();
    resetSaid = sayLine("reset", "Put back: " + chosen.map((p) => p.label.toLowerCase()).join(", ") + ".", true, () => (resetSaid = null));
    log("setup", "reset " + chosen.length + " part" + (chosen.length === 1 ? "" : "s"), true);
    paint();
  }
  let resetArmed = false;

  // ---- the sound ----
  // A short two-note blip when nothing else is chosen, synthesized rather than
  // built in so the repository holds no audio file and the switch still makes a
  // sound on its own. A file you attach or a link you paste replaces it.
  const hasSound = () => !!String(cfg.soundUrl || "").trim();

  function beep(vol: number) {
    try {
      const g: any = globalThis as any;
      const Ctx = g.AudioContext || g.webkitAudioContext;
      if (!Ctx) return;
      const ac = new Ctx();
      const at = ac.currentTime;
      const gain = ac.createGain();
      gain.connect(ac.destination);
      // Ramped rather than switched, or it clicks going in and out.
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.2), at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      const play = (freq: number, from: number, len: number) => {
        const osc = ac.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, at + from);
        osc.connect(gain);
        osc.start(at + from);
        osc.stop(at + from + len);
      };
      play(660, 0, 0.11);
      play(880, 0.11, 0.18);
      setTimeout(() => {
        try {
          ac.close();
        } catch (_) {}
      }, 900);
    } catch (_) {}
  }

  function ping(force?: boolean) {
    if (!cfg.soundOn && !force) return;
    const vol = Math.min(1, Math.max(0, Number(cfg.soundVolume) / 100));
    const url = String(cfg.soundUrl || "").trim();
    if (!url) {
      beep(Number.isFinite(vol) ? vol : 0.6);
      return;
    }
    try {
      const a: any = new (globalThis as any).Audio(url);
      a.volume = Number.isFinite(vol) ? vol : 0.6;
      a.addEventListener("error", () => {
        // A link that does not load. Worth saying, and worth still making a
        // sound: the point of the switch is to hear something.
        soundSaid = sayLine("sound", "That sound could not be played, so the built-in one was used instead.", false, () => (soundSaid = null));
        beep(Number.isFinite(vol) ? vol : 0.6);
        if (force) paint();
      });
      const p = a.play();
      // A browser that has not seen a gesture on this page refuses to play.
      // That is a refusal rather than a fault, so it is only reported when you
      // pressed Play yourself and are waiting to hear something.
      if (p && typeof p.catch === "function")
        p.catch((e: any) => {
          if (!force) return;
          soundSaid = sayLine("sound", e && e.name === "NotAllowedError"
              ? "The browser blocked it. Interact with the page once, then try again."
              : "That sound could not be played.", false, () => (soundSaid = null));
          paint();
        });
      else if (!p) beep(Number.isFinite(vol) ? vol : 0.6);
    } catch (_) {
      if (force) {
        soundSaid = sayLine("sound", "That sound could not be played.", false, () => (soundSaid = null));
        paint();
      }
    }
  }

  // ---- refining what you are typing ----
  // The one part of this extension that reaches into the page. Everything else
  // goes through the host's own APIs; there is none for the input box, so this
  // finds it, and this is what breaks if Lumiverse ever moves it.

  // Something a person can type in. Asked of every candidate, because a
  // selector matches whatever it matches and a button or a checkbox is no place
  // to write a message.
  function typeable(node: any): boolean {
    if (!node) return false;
    const tag = String(node.tagName || "").toLowerCase();
    if (tag === "textarea") return true;
    if (tag === "input") {
      const kind = String(node.type || "text").toLowerCase();
      // The ones that hold writing. A checkbox, a file field and a button are
      // all inputs and none of them is a box to type a message in.
      return (
        kind === "text" ||
        kind === "search" ||
        kind === "url" ||
        kind === "email" ||
        kind === "tel" ||
        kind === ""
      );
    }
    try {
      return node.isContentEditable === true;
    } catch (_) {
      return false;
    }
  }

  // ---- the next / swipe button on a message ----

  // Every selector that button is looked for under, the reader's first, the
  // same shape and for the same reason as the input box list.
  function swipePicks(): string[] {
    const out: string[] = [];
    for (const pick of splitSelectorList(String(cfg.swipeSelector || "")).concat(SWIPE_PICKS))
      if (out.indexOf(pick) < 0) out.push(pick);
    return out;
  }

  // The one match that can actually be pressed. A control this extension drew
  // is never it, and neither is one switched off or laid out at no size:
  // pressing either does nothing, and a card saying it found the button when
  // that is what it found would be worse than one saying it found nothing.
  function pressableIn(found: any, within?: Element | null): any | null {
    if (!found) return null;
    for (let i = 0; i < found.length; i++) {
      const node: any = found[i];
      try {
        if (!node || node.disabled) continue;
        if (node.closest && node.closest(".arf")) continue;
        if (node.closest && node.closest(OTHER_UI)) continue;
        if (node.hasAttribute && node.hasAttribute("data-arf-slot")) continue;
        if (within && within.contains && !within.contains(node)) continue;
        const box = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
        if (box && (!box.width || !box.height)) continue;
        return node;
      } catch (_) {}
    }
    return null;
  }

  // The button itself, looked for inside one message where one is named. The
  // arrows belong to a message, and the one to press is the one on the message
  // the refine went into rather than whichever is first on the page.
  function swipeButton(within?: Element | null): any | null {
    for (const pick of swipePicks()) {
      let found: any = null;
      try {
        found = document.querySelectorAll(pick);
      } catch (_) {
        continue;
      }
      const one = pressableIn(found, within || null);
      if (one) return one;
    }
    return null;
  }

  // Whether a selector finds that button right now, in the words the card
  // shows. Split from the finder for the same reason the input box's is: the
  // card has to say why nothing matched.
  function swipeSelectorState(sel: string): string {
    const raw = String(sel || "").trim();
    if (!raw) return "blank";
    const parts = splitSelectorList(raw);
    if (!parts.length) return "blank";
    let anyValid = false;
    let anyFound = false;
    for (const part of parts) {
      let found: any = null;
      try {
        found = document.querySelectorAll(part);
        anyValid = true;
      } catch (_) {
        continue;
      }
      if (found.length) anyFound = true;
      if (pressableIn(found)) return "match";
    }
    if (!anyValid) return "invalid";
    return anyFound ? "found, not usable" : "no match";
  }

  // The message with this id, however this build marks one. The bubble names it
  // outright and the other mode does not, so the mount's own scope is the way
  // in there: it is the host's label and it is on every message in both.
  // A message drawn inside another extension's part of the page is passed
  // over: that extension can draw its own chat with the same ids.
  function messageNode(id: any): Element | null {
    const want = String(id == null ? "" : id);
    if (!want) return null;
    try {
      const named = document.querySelectorAll('[data-message-id="' + want.replace(/"/g, '\\"') + '"]');
      for (let i = 0; i < named.length; i++) if (!named[i].closest(OTHER_UI)) return named[i];
      const mounts = document.querySelectorAll('[data-spindle-scope^="message:"]');
      for (let i = 0; i < mounts.length; i++) {
        if (mounts[i].closest(OTHER_UI)) continue;
        const parts = String(mounts[i].getAttribute("data-spindle-scope") || "").split(":");
        if (parts.length > 1 && parts[1] === want)
          return (mounts[i] as any).closest
            ? (mounts[i] as any).closest("[data-message-id]") || mounts[i].parentElement
            : mounts[i].parentElement;
      }
    } catch (_) {}
    return null;
  }

  // ---- The new text fades in ----
  // The backend says "landing" just before it writes a message's text. What
  // the message shows then is copied. When Lumiverse draws the new text, the
  // copy is laid over it and fades out while the new text fades in.
  //
  // The height is not moved. The message takes its new height at once, as it
  // does with no fade. Lumiverse keeps the bottom of its chat in place while
  // a message changes height, then puts the scroll back, so a height moved
  // over several frames would slide the chat down and back up by the
  // difference.
  const FADE_MS = 420;
  // How long a copy waits for the new text before it is dropped, such as when
  // the write fails or the chat was left.
  const LANDING_WAIT_MS = 4000;
  type Landing = {
    html: string;
    copy: HTMLElement;
    // A piece of the new text where it differs from the old, as letters and
    // digits, from the backend. Empty when the two read the same.
    mark: { text: string; at: number; end: boolean };
    // The box's height when it was copied, for its min-height while held.
    tall: number;
    watch: MutationObserver;
    timer: any;
    // Set while the old text is held over Lumiverse's rebuild of the message.
    held: { rows: HTMLElement[]; size: Animation | null } | null;
  };
  const landings = new Map<string, Landing>();
  const fading = new Set<{ copy: HTMLElement; runs: Animation[] }>();

  // The box Lumiverse draws a message's text in, in its own chat.
  function textBoxOf(id: any): HTMLElement | null {
    const row = messageNode(id);
    if (!row) return null;
    const box = row.querySelector('[data-component="MessageContent"]');
    if (!box || box.closest(OTHER_UI)) return null;
    return box as HTMLElement;
  }

  // A box that can be copied and faded. Another extension's part inside it is
  // never copied, and a frame, a video or a drawing would start again or show
  // blank in a copy, so a box holding one changes at once. So does a box that
  // is off screen or being edited.
  function canFade(box: HTMLElement): boolean {
    if (typeof box.animate !== "function") return false;
    if (box.querySelector(OTHER_UI + ",iframe,video,audio,canvas,object,embed,textarea")) return false;
    try {
      if (getComputedStyle(box).position === "static") return false;
    } catch (_) {
      return false;
    }
    const r = box.getBoundingClientRect();
    if (r.height <= 0 || r.bottom < 0 || r.top > (window.innerHeight || 0)) return false;
    return true;
  }

  // What Lumiverse put in the box, without a copy of this extension's.
  function ownChildren(box: HTMLElement): HTMLElement[] {
    return (Array.from(box.children) as HTMLElement[]).filter((c) => !c.hasAttribute("data-arf-landing"));
  }

  function ownHTML(box: HTMLElement): string {
    return ownChildren(box)
      .map((c) => c.outerHTML)
      .join("");
  }

  // Lumiverse marks a message whose display it is still building, such as
  // while display regex scripts run on new text. Until it is built, Lumiverse
  // hides the box, or empties it and hides the whole row.
  function rebuilding(box: HTMLElement): boolean {
    return box.hasAttribute("data-display-pending") || !!box.querySelector("[data-display-pending]");
  }

  // The new text is on screen once the piece of it the backend sent is there.
  // Any other change, such as the end of a reply still being drawn, is not the
  // write. A display regex script can change a word or two of what is drawn,
  // so a shorter piece is enough, as long as it holds the first letter that
  // differs and the letter before it. The old text never has those two
  // together. When the write took the end off, the new text ends with the
  // mark, and the old text, which went on past it, does not.
  const MARK_PIECE = 16;
  function showsMark(box: HTMLElement, mark: { text: string; at: number; end: boolean }): boolean {
    if (!mark.text) return true;
    const key = keyOf(
      ownChildren(box)
        .map((c) => textOutsideOthers(c))
        .join(""),
    );
    if (mark.end) return key.endsWith(mark.text);
    if (key.indexOf(mark.text) >= 0) return true;
    const first = Math.max(0, mark.at - MARK_PIECE + 1);
    const last = Math.min(mark.at - 1, mark.text.length - MARK_PIECE);
    for (let i = first; i <= last; i++) if (key.indexOf(mark.text.slice(i, i + MARK_PIECE)) >= 0) return true;
    return false;
  }

  function copyOf(box: HTMLElement): HTMLElement {
    const copy = document.createElement("div");
    copy.setAttribute("data-arf-landing", "");
    copy.setAttribute("aria-hidden", "true");
    copy.setAttribute("inert", "");
    for (const child of ownChildren(box)) {
      const twin = child.cloneNode(true) as HTMLElement;
      twin.removeAttribute("id");
      for (const named of Array.from(twin.querySelectorAll("[id]"))) named.removeAttribute("id");
      copy.appendChild(twin);
    }
    return copy;
  }

  // The copy goes where the box's own text starts, inside its padding, so the
  // old words sit where they were drawn.
  function placeCopy(copy: HTMLElement, box: HTMLElement) {
    let top = "0px";
    let left = "0px";
    let right = "0px";
    try {
      const cs = getComputedStyle(box);
      top = cs.paddingTop || top;
      left = cs.paddingLeft || left;
      right = cs.paddingRight || right;
    } catch (_) {}
    copy.style.cssText =
      "position:absolute;top:" + top + ";left:" + left + ";right:" + right + ";margin:0;pointer-events:none";
  }

  // The height the box's min-height has to be for the box to stay as tall.
  function innerTall(box: HTMLElement): number {
    let tall = box.offsetHeight;
    try {
      const cs = getComputedStyle(box);
      if (cs.boxSizing !== "border-box") {
        for (const side of ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"])
          tall -= parseFloat((cs as any)[side]) || 0;
      }
    } catch (_) {}
    return Math.max(0, Math.round(tall));
  }

  function letGo(was: Landing) {
    const held = was.held;
    if (!held) return;
    was.held = null;
    for (const row of held.rows) {
      try { row.removeAttribute("data-arf-holding"); } catch (_) {}
    }
    try { held.size && held.size.cancel(); } catch (_) {}
  }

  function dropLanding(key: string) {
    const was = landings.get(key);
    if (!was) return;
    landings.delete(key);
    try { was.watch.disconnect(); } catch (_) {}
    clearTimeout(was.timer);
    if (was.held) {
      letGo(was);
      try { was.copy.remove(); } catch (_) {}
    }
  }

  function landing(messageId: any, mark: any, at: any, end: any) {
    const key = String(messageId == null ? "" : messageId);
    if (!key) return;
    dropLanding(key);
    // With Reduce motion on, the old text is still held over Lumiverse's
    // rebuild, since a message that blinks out and back is a flash. The new
    // text then shows at once.
    const box = textBoxOf(key);
    if (!box) return;
    // A fade still running in this box ends first, so its copy is not copied.
    for (const item of Array.from(fading)) if (item.copy.parentElement === box) endFade(item);
    if (!canFade(box)) return;
    const row = box.closest("[data-message-id]") || box.parentElement || box;
    const watch = new MutationObserver(() => land(key));
    watch.observe(row, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-display-pending"],
    });
    landings.set(key, {
      html: ownHTML(box),
      copy: copyOf(box),
      mark: {
        text: typeof mark === "string" ? mark : "",
        at: typeof at === "number" && at >= 0 ? at : 0,
        end: end === true,
      },
      tall: innerTall(box),
      watch: watch,
      timer: setTimeout(() => dropLanding(key), LANDING_WAIT_MS),
      held: null,
    });
  }

  // The old text stays on screen while Lumiverse builds the new one. The row
  // is kept shown at its height, with the copy in its box, so the message
  // does not blink out and the chat does not jump while it is built.
  function hold(key: string, was: Landing, box: HTMLElement) {
    const copy = was.copy;
    if (copy.parentElement !== box) {
      placeCopy(copy, box);
      box.appendChild(copy);
    }
    if (was.held) return;
    const rows: HTMLElement[] = [];
    for (let el = box.parentElement; el; el = el.parentElement) {
      if (el.getAttribute("data-message-id") === key) {
        el.setAttribute("data-arf-holding", "");
        rows.push(el);
      }
    }
    let size: Animation | null = null;
    try {
      const tall = was.tall + "px";
      size = box.animate([{ minHeight: tall }, { minHeight: tall }], { duration: LANDING_WAIT_MS, fill: "forwards" });
    } catch (_) {}
    was.held = { rows: rows, size: size };
  }

  // Runs as soon as the message changes, before the browser draws it, so the
  // new text never shows at full strength first.
  function land(key: string) {
    const was = landings.get(key);
    if (!was) return;
    const box = textBoxOf(key);
    if (!box) return dropLanding(key);
    if (rebuilding(box)) return hold(key, was, box);
    if (ownHTML(box) === was.html) return;
    if (!showsMark(box, was.mark)) {
      // A change that is not the write. The copy is made again from it, so
      // the fade starts from what was on screen last. A message held over a
      // build that drew something else is let go, so the old text does not
      // stay over it.
      if (was.held) {
        letGo(was);
        try { was.copy.remove(); } catch (_) {}
      }
      was.copy = copyOf(box);
      was.html = ownHTML(box);
      was.tall = innerTall(box);
      return;
    }
    const copy = was.copy;
    const wasHeld = !!was.held;
    letGo(was);
    dropLanding(key);
    if (noMotion() || !canFade(box)) {
      if (wasHeld) {
        try { copy.remove(); } catch (_) {}
      }
      return;
    }
    const own = ownChildren(box);
    placeCopy(copy, box);
    box.appendChild(copy);
    const timing: KeyframeAnimationOptions = { duration: FADE_MS, easing: "ease-in-out" };
    const runs: Animation[] = [copy.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, fill: "forwards" })];
    for (const child of own) runs.push(child.animate([{ opacity: 0 }, { opacity: 1 }], timing));
    const item = { copy: copy, runs: runs };
    fading.add(item);
    runs[0].onfinish = () => endFade(item);
    runs[0].oncancel = () => endFade(item);
  }

  function endFade(item: { copy: HTMLElement; runs: Animation[] }) {
    if (!fading.delete(item)) return;
    for (const run of item.runs) {
      try { run.cancel(); } catch (_) {}
    }
    try { item.copy.remove(); } catch (_) {}
  }

  disposers.push(() => {
    for (const key of Array.from(landings.keys())) dropLanding(key);
    for (const item of Array.from(fading)) endFade(item);
  });

  // Two pieces of writing reduced to something that survives being drawn. What
  // is on screen went through Lumiverse's own markdown, so the asterisks and
  // underscores around a word are gone from it and still in what was sent. The
  // letters and digits are in both, in the same order, so those are what the
  // two are compared on.
  function textKey(raw: string): string {
    return keyOf(raw).slice(0, 240);
  }

  function keyOf(raw: string): string {
    return String(raw == null ? "" : raw)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  // Anything another extension put inside the reply, such as a card under it,
  // is left out. It is not the reply's words.
  function bodyKey(msg: Element | null): string {
    try {
      const body = msg && msg.querySelector ? msg.querySelector('[data-component="MessageContent"]') : null;
      if (!body) return "";
      return textKey(textOutsideOthers(body));
    } catch (_) {
      return "";
    }
  }

  // The text in a node, leaving out every part another extension marked.
  function textOutsideOthers(root: Element): string {
    const out: string[] = [];
    const walk = document.createTreeWalker(root, 4 /* text */, {
      acceptNode: (n: any) =>
        n.parentElement && n.parentElement.closest(OTHER_UI) && root.contains(n.parentElement.closest(OTHER_UI))
          ? 2 /* reject */
          : 1 /* accept */,
    } as any);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(String(n.nodeValue || ""));
    return out.join("");
  }

  // Bringing the swipe that was just written into view.
  //
  // The rewrite goes in beside the reply and the message is told that new swipe
  // is the one showing. A build that reads that back draws it on its own and
  // there is nothing here to do. A build that does not leaves you looking at
  // the reply you already had, with the refine one arrow away and nothing on
  // screen saying so, and that arrow is what this presses.
  //
  // Pressed only while the old writing is still on screen. On the last swipe
  // that button asks Lumiverse for a fresh reply, which costs a call and would
  // land on top of the refine, so it is never pressed on the chance that it
  // helps: the swipe being moved to is one this extension has just written, and
  // the reading of the message is what proves it is still ahead.
  const SWIPE_LOOK_MS = 320;
  const SWIPE_LOOKS = 6;
  // One wait per message rather than one for the panel. A sweep refines several
  // replies one after another, and a single slot meant each new one called off
  // the wait belonging to the reply before it: every message but the last was
  // left sitting on its old writing with nothing coming back for it.
  const swipeWaits = new Map<string, any>();
  disposers.push(() => {
    swipeWaits.forEach((t) => clearTimeout(t));
    swipeWaits.clear();
  });

  function showSwipe(messageId: any, before: string, after: string, left?: number) {
    if (typeof document === "undefined") return;
    const key = String(messageId == null ? "" : messageId);
    const togo = left == null ? SWIPE_LOOKS : left;
    const held = swipeWaits.get(key);
    if (held) {
      clearTimeout(held);
      swipeWaits.delete(key);
    }
    if (!key || togo <= 0) return;
    swipeWaits.set(key, setTimeout(() => {
      swipeWaits.delete(key);
      try {
        const msg = messageNode(messageId);
        // No message on screen to read is no answer either way, so it waits for
        // one rather than pressing into the dark.
        if (!msg) {
          showSwipe(messageId, before, after, togo - 1);
          return;
        }
        const now = bodyKey(msg);
        const want = textKey(after);
        // Already there. Either Lumiverse followed the write on its own or the
        // reader has swiped to it, and both of those are done.
        if (want && now.indexOf(want) >= 0) return;
        const was = textKey(before);
        // Anything other than the writing that was replaced, and this has no
        // business pressing: the message has moved on to something neither of
        // these knows about.
        if (!was || now.indexOf(was) < 0) {
          showSwipe(messageId, before, after, togo - 1);
          return;
        }
        const btn = swipeButton(msg);
        if (!btn) {
          showSwipe(messageId, before, after, togo - 1);
          return;
        }
        btn.click();
        log("refine", "moved the reply on to the swipe the refine went into");
        // Once, and then it stands down whatever happens next. Looking again
        // would find the old writing still on screen wherever the press did not
        // take, and press a second time, and by then the swipe this was moving
        // to is the one showing: the next press is a fresh reply asked for by
        // nobody, paid for by the reader.
      } catch (_) {}
    }, SWIPE_LOOK_MS));
  }

  // Every selector the box is looked for under, the reader's first. Duplicates
  // are dropped so a selector already in the built-in list is not tried twice
  // and does not appear twice on the card that lists them.
  //
  // The built-in list stands behind whatever was typed, as it does in Auto
  // Retry. A saved list is a copy of the defaults as they were when it was
  // saved, or one selector from Pick it for me, and either one alone would
  // stop finding the box the day Lumiverse renames it. An empty box is not an
  // instruction to stop looking either: it is what somebody clearing the box
  // leaves behind.
  function inputPicks(): string[] {
    const out: string[] = [];
    for (const pick of splitSelectorList(String(cfg.inputSelector || "")).concat(INPUT_PICKS))
      if (out.indexOf(pick) < 0) out.push(pick);
    return out;
  }

  // Whether a selector finds the input box right now, in the words the card
  // shows. Split from the finder because the card has to say why nothing
  // matched, and the finder only has to return the box or nothing.
  function inputSelectorState(sel: string): string {
    const raw = String(sel || "").trim();
    if (!raw) return "blank";
    const parts = splitSelectorList(raw);
    if (!parts.length) return "blank";
    let anyValid = false;
    let anyFound = false;
    for (const part of parts) {
      let found: any = null;
      try {
        found = document.querySelectorAll(part);
        anyValid = true;
      } catch (_) {
        continue;
      }
      if (found.length) anyFound = true;
      if (boxIn(found)) return "match";
    }
    if (!anyValid) return "invalid";
    return anyFound ? "found, not usable" : "no match";
  }

  // The one box in a list of matches that can actually be written into. Shared
  // so the card cannot say a selector is in use while the writer skips it.
  function boxIn(found: any): any | null {
    if (!found) return null;
    // The last on the page, since our own panel holds a textarea too and the
    // chat input sits below anything it could be confused with.
    for (let i = found.length - 1; i >= 0; i--) {
      const node: any = found[i];
      if (!node || node.disabled || node.readOnly) continue;
      if (!typeable(node)) continue;
      if (node.closest && node.closest(".arf")) continue;
      if (node.closest && node.closest(OTHER_UI)) continue;
      const box = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
      if (box && (!box.width || !box.height)) continue;
      return node;
    }
    return null;
  }

  // The box one selector finds, or nothing.
  function boxUnder(pick: string): any | null {
    try {
      return boxIn(document.querySelectorAll(pick));
    } catch (_) {
      return null;
    }
  }

  // The box to write into. Each selector is asked separately so the list keeps
  // its order: one query holding all of them answers in page order instead.
  function composer(): any | null {
    for (const pick of inputPicks()) {
      const node = boxUnder(pick);
      if (node) return node;
    }
    return null;
  }

  // Written through the native setter, then announced as an input event. A
  // plain assignment sets the DOM value and leaves the framework holding the
  // old one, so the box shows the new text and sends the old.
  function setComposer(node: any, text: string): boolean {
    try {
      const proto = Object.getPrototypeOf(node);
      const desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && desc.set) desc.set.call(node, text);
      else node.value = text;
      node.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    } catch (_) {
      return false;
    }
  }

  let inputWaiting: string | null = null;
  let inputNode: any = null;
  // The draft as it stood before the refine, so the card can put it back. It is
  // held here and nowhere else: a draft is not a saved message, so the backend
  // has no copy of it and there is nothing to ask for.
  let inputBefore = "";
  function refineInput() {
    const node = composer();
    if (!node) {
      toast("Could not find the input box on this page.", true, "warning");
      log("problem", "could not find the input box");
      return;
    }
    const text = String(node.value || "").trim();
    if (!text) {
      toast("There is nothing in the input box to refine.", true, "warning");
      return;
    }
    if (noTurnMine()) {
      toast("The prompt for your messages has no {{message}} block, so there is nothing to rewrite.", true, "warning");
      return;
    }
    // One at a time, the same rule the reply button follows. Two model calls at
    // once cost twice over, and everything on screen that says a refine is
    // running is one state, so a second refine
    // ending would clear it out from under the first while that one was still
    // going, taking the live line, the countdown and both watchdogs with it.
    if (busy) {
      toast("A refine is already running. Wait for it, or stop it first.", true, "warning");
      return;
    }
    if (inputWaiting) return;
    inputNode = node;
    inputBefore = text;
    const id = newId();
    inputWaiting = id;
    log("refine", "refining what you are typing");
    // Nothing is saved to the chat: the answer comes back and this puts it in
    // the box. The prompt used is the one for your own writing, since that is
    // what a draft is.
    send({ type: "try_refine", requestId: id, text: text, instruction: instructionFor(id) });
    // Running, from this moment, rather than from whenever the backend's first
    // progress message happens to land. Everything that shows a refine in
    // flight reads this: the status line, the clock, and the widget, which is
    // often the only part of the extension on screen. Setting it here rather
    // than there is the difference between the widget turning while the model
    // is working and it starting to turn as the answer arrives.
    markBusy(true, "asking");
    paint();
  }

  // ---- the floating button and the input bar row ----
  let widget: any = null;

  // Runs the listeners off the last button that was built. Null when there is
  // none to take down.
  let widgetOff: (() => void) | null = null;

  function dropWidget() {
    // The listeners first: destroy can throw, and a button that is gone with
    // its listeners still on the window is the shape of the leak this avoids.
    try {
      widgetOff && widgetOff();
    } catch (_) {}
    widgetOff = null;
    // A read still pending would land after the button has gone and write
    // whatever it found over a position that is already correct.
    if (widgetSettle) {
      clearTimeout(widgetSettle);
      widgetSettle = null;
    }
    try {
      widget && widget.destroy && widget.destroy();
    } catch (_) {}
    widget = null;
    floatBtn = null;
  }

  // Where this extension last put the button. A size change rebuilds the widget,
  // and the rebuild is handed this figure rather than a reading off the screen.
  // Measuring would make every resize depend on the host reporting a rect the
  // size of the button, and a host whose root does not carry that size reports a
  // middle that is too high, so each resize would nudge the button upward until
  // it reached the top. Nothing here is measured, so a hundred resizes land
  // where one does.
  let widgetPlaced: { x: number; y: number } | null = null;

  // The delayed read after a drag. Held out here so dropWidget can call it off:
  // it would otherwise fire against a button that has gone and write its last
  // position over a newer one.
  let widgetSettle: any = null;
  // Whether the eye on the button was reading last time it was painted, so the
  // moment a refine ends can be told from every other repaint that finds
  // nothing running.
  let eyeWasWorking = false;
  let eyeDoneTimer: any = null;
  // Whether the refine now ending was called off rather than finished.
  let eyeStopped = false;
  // Which of the three is running, so the floating button can show the mark for
  // the thing it is actually doing. Empty means a plain refine, which is the
  // eye. Refining a selection and taking one out have marks of their own, and a
  // button showing an eye while it cuts is a button describing something else.
  let runKind = "";
  disposers.push(() => {
    if (eyeDoneTimer) clearTimeout(eyeDoneTimer);
    eyeDoneTimer = null;
  });

  // Only the corner is taken from here, never the size: the size is widgetAt,
  // which is what this extension asked for. A box with nothing in any of the
  // four is a root that is not on screen and has nothing to say.
  function widgetPos(): { x: number; y: number } | null {
    try {
      const root = widget && widget.root;
      const r = root && root.getBoundingClientRect ? root.getBoundingClientRect() : null;
      if (!r) return null;
      if (!r.width && !r.height && !r.left && !r.top) return null;
      return { x: Math.round(r.left), y: Math.round(r.top) };
    } catch (_) {
      return null;
    }
  }

  function raiseWidget(at?: { x: number; y: number } | null) {
    if (widget) return;
    try {
      // Square, and the button fills it. The host sizes the container, so a
      // button drawing its own 50% radius against whatever shape that turns out
      // to be comes out as a squashed oval.
      const d = widgetWanted();
      // Nothing asked for means where it was left last time, if it was ever
      // moved. An explicit position wins, since that is a rebuild carrying the
      // button across a size change.
      if (!at && layout.float) at = layout.float;
      // Whatever is asked for, the whole button has to land on screen: a
      // position carried over from a smaller button, or saved on a wider window,
      // can sit past the edge otherwise.
      const start = at
        ? {
            x: Math.max(8, Math.min(at.x, vpW() - d - 8)),
            y: Math.max(8, Math.min(at.y, vpH() - d - 8)),
          }
        : { x: 16, y: Math.max(16, Math.min(160, vpH() - d - 8)) };
      // Remembered as asked for, before the host has a say. Snapping moves the
      // button afterwards, and this is only ever used to work out where the next
      // size should sit, which is a question about where it was put.
      widgetPlaced = { x: start.x, y: start.y };
      widget = (ctx as any).ui.createFloatWidget({
        width: d,
        height: d,
        initialPosition: start,
        snapToEdge: true,
        tooltip: "Auto Refine",
        chromeless: true,
      });
    } catch (_) {
      // ui_panels is not granted. The extension is fine without it; the button
      // is the only thing missing, and the panel says so rather than the
      // switch doing nothing with no message.
      widget = null;
      widgetFailed = true;
      log("problem", "could not create the floating button. Check that the UI panels permission (ui_panels) is granted.");
      return;
    }
    widgetFailed = false;
    widgetAt = widgetWanted();
    try {
      // The host's container is whatever shape it is, so this squares itself
      // rather than trusting it, and the icon is centered in a fixed box.
      const root = widget.root as HTMLElement;
      root.style.cssText = "width:100%;height:100%;display:flex;align-items:center;justify-content:center";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "arf-float";
      b.setAttribute("aria-label", "Auto Refine");
      // The mark sits in its own holder and the ring sits over the whole button.
      // Separated so repainting the mark does not throw the ring away mid-hold.
      const glyphBox = document.createElement("span");
      glyphBox.className = "arf-glyph";
      b.appendChild(glyphBox);
      b.insertAdjacentHTML("beforeend", holdRingSvg());
      paintFloat(b);

      // One tap does the main thing. A press and hold, or a right click, opens
      // the menu.
      //
      // The disarm listens on the window, in the capture phase, and a drag of
      // more than a few pixels cancels it too. Waiting for the button's own
      // pointerup does not work: the host captures the pointer to drag the
      // widget, so that pointerup never arrives, every tap becomes a hold, and
      // the click behind it is blocked by a flag nothing clears.
      let held: any = null;
      let downAt: { x: number; y: number } | null = null;
      let menuOpened = false;

      const disarm = () => {
        if (held) clearTimeout(held);
        held = null;
        downAt = null;
        try {
          b.removeAttribute("data-arf-holding");
        } catch (_) {}
      };
      const onMove = (e: any) => {
        if (!downAt || !held) return;
        const dx = Math.abs((e.clientX || 0) - downAt.x);
        const dy = Math.abs((e.clientY || 0) - downAt.y);
        // Moved: this is the host dragging the widget, not a hold. Ten pixels
        // rather than six, because a thumb resting on glass drifts further than
        // six and every one of those was a hold that did nothing. Auto
        // Retry allows the same.
        if (dx > HOLD_SLOP || dy > HOLD_SLOP) disarm();
      };
      // The host does the dragging and does not report where it finished, so the
      // only way to know is to look. Read after a delay rather than straight
      // away, because the button snaps to the nearest edge once it is let go and
      // the position wanted is the one it settles on, not the one your finger
      // left.
      const rememberWidget = () => {
        // Only ever one pending. Both events this is on can land from the same
        // gesture, and an untracked timer is one dropWidget cannot call off.
        if (widgetSettle) clearTimeout(widgetSettle);
        widgetSettle = setTimeout(() => {
          widgetSettle = null;
          const at = widgetPos();
          if (!at) return;
          // Dragging is the other thing that moves the button, so the next size
          // change has to grow it around where the drag left it rather than
          // where this extension last placed it.
          widgetPlaced = at;
          if (layout.float && layout.float.x === at.x && layout.float.y === at.y) return;
          layout.float = at;
          saveLayout();
        }, 400);
      };
      // Capture phase and on the window, so a pointer the host has captured
      // still gets here.
      const onUp = () => {
        disarm();
        rememberWidget();
      };
      try {
        (globalThis as any).addEventListener("pointerup", onUp, true);
        (globalThis as any).addEventListener("pointercancel", onUp, true);
        (globalThis as any).addEventListener("pointermove", onMove, true);
        // Held against this button rather than the session. It is rebuilt every
        // time its size changes and every time it is switched off and on, and
        // dropping these only at teardown would leave three more window
        // listeners per rebuild, each holding a button that is off screen, all
        // of them running on every pointermove across the page.
        widgetOff = () => {
          try {
            (globalThis as any).removeEventListener("pointerup", onUp, true);
            (globalThis as any).removeEventListener("pointercancel", onUp, true);
            (globalThis as any).removeEventListener("pointermove", onMove, true);
          } catch (_) {}
          disarm();
        };
      } catch (_) {}

      b.addEventListener("pointerdown", (e: any) => {
        // A button left after shutdown starts no hold, so it opens no menu. A
        // tap on it takes it away, below.
        if (tornDown) return;
        menuOpened = false;
        downAt = { x: (e && e.clientX) || 0, y: (e && e.clientY) || 0 };
        if (held) clearTimeout(held);
        // The ring starts filling now and closes exactly as the menu opens, so
        // the wait is something you watch rather than sit through. Letting go
        // early wipes it back in a fraction of the time.
        b.setAttribute("data-arf-holding", "1");
        held = setTimeout(() => {
          held = null;
          menuOpened = true;
          b.removeAttribute("data-arf-holding");
          widgetMenu().catch((e: any) => {
          log("problem", "the button's menu could not open: " + ((e && e.message) || String(e)));
          toast("The button's menu could not open. The Log says why.", true, "warning");
        });
        }, HOLD_MS);
      });

      b.addEventListener("click", (e: any) => {
        // A button left on the page after this copy was shut down. It has
        // nothing behind it, so it takes itself away instead of
        // starting a refine the running copy does not know about.
        if (tornDown) {
          try {
            b.remove();
          } catch (_) {}
          return;
        }
        disarm();
        // Only suppressed when the menu actually opened, rather than by a flag
        // that could be left set.
        if (menuOpened) {
          menuOpened = false;
          return;
        }
        try {
          e.preventDefault();
          e.stopPropagation();
        } catch (_) {}
        widgetTap();
      });

      b.addEventListener("contextmenu", (e: any) => {
        try {
          e.preventDefault();
        } catch (_) {}
        disarm();
        menuOpened = true;
        widgetMenu().catch((e: any) => {
          log("problem", "the button's menu could not open: " + ((e && e.message) || String(e)));
          toast("The button's menu could not open. The Log says why.", true, "warning");
        });
      });
      root.appendChild(b);
      floatBtn = b;
    } catch (_) {}
  }

  let floatBtn: any = null;
  let widgetAt = 0;
  const widgetWanted = () => Math.min(96, Math.max(28, Math.round(Number(cfg.widgetSize) || 44)));

  const widgetUp = (): boolean => !!widget && !!floatBtn;

  // Whether the floating button can actually take over the entries that hide
  // for it. Its menu is Lumiverse's, not ours: a host without showContextMenu
  // has no menu to put them in, and an entry that hid for a button with nowhere
  // to hold it would simply be gone.
  // Where the host should draw the menu: under the middle of the button.
  // Null when the button cannot be measured, and the host then places it
  // itself rather than being handed a wrong position.
  function anchorOf(): { x: number; y: number } | null {
    try {
      if (!floatBtn || typeof floatBtn.getBoundingClientRect !== "function") return null;
      const r = floatBtn.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom) };
    } catch (_) {
      return null;
    }
  }

  const widgetCarriesEntries = (): boolean => {
    try {
      return widgetUp() && typeof (ctx as any)?.ui?.showContextMenu === "function";
    } catch (_) {
      return false;
    }
  };

  // What one tap does: put the last refine back when there is one and you asked
  // for that, otherwise refine.
  function widgetTap() {
    // A refine is running, so the tap stops it. The button is showing a
    // spinner, and tapping the spinner to call it off is the thing anybody
    // tries first. Starting a second refine on top of the first is not.
    if (busy) {
      cancelRefine();
      return;
    }
    // A refine is holding for an answer. The tap opens the tab where both
    // versions are, since accepting a rewrite of somebody's writing on a stray
    // tap is the one thing this button must never do.
    if (pending) {
      try {
        tab && tab.activate && tab.activate();
      } catch (_) {}
      toast("A refine is waiting for you in the Auto Refine tab.", true);
      return;
    }
    if (refinesReplies()) refineNow();
    else refineMineNow();
  }

  // What the floating button shows, which is the same three states the message
  // button has: working, something to put back, or ready.
  function paintFloat(b?: any) {
    const el2 = b || floatBtn;
    if (!el2) return;
    // The stylesheet that draws the button's states lives in the page. An
    // update made while the page stays open can leave the button without it.
    // The button then still works, but shows none of its states. It is put
    // back here when it has gone.
    if (styleEl && !styleEl.isConnected) styleEl = null;
    injectStyle();
    try {
      const working = busy;
      // Why a tap would do nothing, when that is the answer. On the home screen
      // there is no chat to refine, and the button was still drawn ready for
      // one: the tap explained itself in a toast, but only after you had
      // pressed a button that looked willing.
      const stuck = working ? "" : whyNot(!refinesReplies());
      // The icons are written at a fixed 20px, which is most of a 28px button
      // and lost inside a 96px one. Just over half the button leaves the ring
      // around it looking even at either end of the range.
      const mark = String(Math.round(widgetWanted() * 0.52));
      // Written once, and only when the size changes. The eye is one shape that
      // moves between its states, so throwing it away and drawing a fresh one
      // leaves nothing old enough to move from: the lid would pop open rather
      // than open. This runs from the clock, two and a half times a second
      // while a refine is in flight, so that is every state change lost.
      // Which mark this button is showing. The eye at rest and for a plain
      // refine, and the selection mark while it refines a selection, which is a
      // model call and takes as long as one. Taking a selection out is not on
      // this list: it is over the moment it is pressed, so a mark for it would
      // be put up and taken down inside a frame.
      //
      // Held past the end of the refine, until the closing has played out.
      // Keyed on whether a refine is running, the mark was swapped back the
      // instant one stopped, so the selection mark vanished and a plain eye
      // appeared to do the closing. The mark you were watching has to be the
      // one that closes, and it can: it is the same eye underneath, with the
      // same lid and the same pupil, drawn narrower with a bracket either side.
      const doingNow = runKind === "part" ? "part" : "eye";
      const box = el2.querySelector && el2.querySelector(".arf-glyph");
      if (box && el2.getAttribute("data-arf-icon") !== mark + ":" + doingNow) {
        el2.setAttribute("data-arf-icon", mark + ":" + doingNow);
        // Shut from the first frame. Drawn without a state it would carry the
        // waking animation, and the button would open itself every time it was
        // resized while nothing was running.
        box.innerHTML =
          doingNow === "part" ? partIcon("read") : eyeIcon("shut", Number(mark));
        const drawn = box.querySelector("svg");
        if (drawn) {
          drawn.setAttribute("width", mark);
          drawn.setAttribute("height", mark);
        }
      }
      // Shut while nothing is running, open and reading while a refine is. The
      // state is a class on the eye rather than a different icon, which is what
      // lets the lid open rather than appear.
      //
      // A refine ending gets a state of its own on the way through: one long
      // blink, then shut. Dropping the lid the instant the answer lands says
      // nothing to anybody who was not already looking, and this is the one
      // moment the button has something to tell them. It is left alone while it
      // plays, because this runs from the clock two and a half times a second
      // and rewriting the class would restart the blink on every tick.
      const eye = el2.querySelector ? el2.querySelector(".arf-eye") : null;
      if (eye) {
        const now = String(eye.getAttribute("class") || "");
        if (working) {
          eyeWasWorking = true;
          wearEye(eye, "arf-eye arf-eye-read");
        } else if (eyeWasWorking) {
          eyeWasWorking = false;
          const how = eyeStopped ? "arf-eye-stop" : "arf-eye-done";
          // Held before the flag is cleared, since the wait to settle has to
          // match whichever of the two is actually playing.
          const overIn = eyeStopped ? EYE_STOP_MS : EYE_DONE_MS;
          eyeStopped = false;
          eye.setAttribute("class", "arf-eye " + how);
          if (eyeDoneTimer) clearTimeout(eyeDoneTimer);
          eyeDoneTimer = setTimeout(() => {
            eyeDoneTimer = null;
            try {
              const held = String(eye.getAttribute("class") || "");
              if (held.indexOf("arf-eye-done") >= 0 || held.indexOf("arf-eye-stop") >= 0)
                eye.setAttribute("class", "arf-eye arf-eye-shut");
            } catch (_) {}
            // Only now does the selection mark hand back to the plain one. Any
            // earlier and it would be taken off the screen mid-close.
            if (runKind) {
              runKind = "";
              paintFloat();
            }
          }, overIn + 60);
        } else if (
          now.indexOf("arf-eye-done") < 0 &&
          now.indexOf("arf-eye-stop") < 0 &&
          now !== "arf-eye arf-eye-shut"
        ) {
          eye.setAttribute("class", "arf-eye arf-eye-shut");
        }
      }
      el2.className =
        "arf-float" +
        (working ? " arf-working" : "") +
        (stuck ? " arf-idle" : "");
      el2.title = working
        ? "Refining. Tap to stop it."
        : stuck
          ? stuck + " Hold for more."
          : refinesReplies()
            ? "Refine the latest reply. Hold for more."
            : "Refine my latest message. Hold for more.";
      el2.setAttribute("aria-label", el2.title);
    } catch (_) {}
  }

  // One menu at a time. Android raises contextmenu on a long press as well as
  // running the hold timer, so this is asked for twice on the way to one
  // gesture. The host's menu cannot be taken down and rebuilt, so the second
  // ask is dropped rather than stacked on the first.
  let menuToken: object | null = null;

  // Held, or right clicked. Everything the button could do that one tap cannot,
  // drawn by Lumiverse rather than by us: a menu of ours over the chat would be
  // a second menu style on the same screen, and would have to guess at what a
  // pointer meant on a phone.
  async function widgetMenu() {
    if (tornDown) return;
    const menu = ctx && ctx.ui && (ctx.ui as any).showContextMenu;
    if (typeof menu !== "function") {
      // A Lumiverse without the API. Say where everything is rather than
      // opening nothing and looking broken. The Extras row is still registered
      // in this case, because widgetCarriesEntries answers no.
      log("problem", "this version of Lumiverse cannot open the button's menu");
      toast("Everything is in the Auto Refine tab in the drawer.", true);
      return;
    }
    if (menuToken) return;

    // Nothing that is a setting. The automatic pass and the per chat switch are
    // not here: they belong on the tab with their explanations next to them,
    // not in a menu opened over the chat where the label is all you get.
    //
    // Starting a refine is here, though a tap does it too. The row on a message
    // holds only the way back, so this menu and the Extras rows are where a
    // refine is asked for, and a tap is not a label anybody can read.
    //
    // Built in groups, with a line drawn between them. A menu of eight things
    // in one column is eight things to read; the same eight in three groups is
    // a decision to make, some things to do, and a way to put it away.
    type Item = { key: string; label: string; type?: string };
    const groups: Item[][] = [];

    // A refine holding for an answer comes before everything, because nothing
    // else is going to happen until it is settled.
    if (pending)
      groups.push([
        { key: "accept", label: "Accept the refine that is waiting" },
        { key: "decline", label: "Turn it down and keep the reply" },
      ]);

    // The panel. It is what somebody holding the button is most likely after,
    // and everything taken out of this list is in it.
    groups.push([{ key: "open", label: "Open the Auto Refine tab" }]);

    const doing: Item[] = [];
    // While it is running, stopping it is the only thing anybody opens this
    // menu for, and starting another is not offered at all.
    if (busy) doing.push({ key: "stop", label: "Stop this refine" });
    // Refining the latest reply is not in here: that is what a tap on the
    // button does, and a menu entry for the thing the button already does is
    // the same action twice with a hold in front of one of them.
    else {
      // It opens a box first, so nothing is refined by choosing it.
      if (refinesReplies()) doing.push({ key: "instruction", label: ONCE_LABEL });
      if (refinesReplies()) doing.push({ key: "all", label: "Refine every reply in this chat" });
      // With only your messages refined, a tap on the button already refines
      // your latest message, so the menu does not offer it twice.
      if (refinesMine() && refinesReplies()) doing.push({ key: "mine", label: "Refine my latest message" });
      if (refinesMine()) doing.push({ key: "allmine", label: "Refine all my messages in this chat" });
      if (cutsOn() && refinesReplies()) doing.push({ key: "cuts", label: "Swaps, filler and names on the latest reply" });
      if (cutsOn(true) && refinesMine()) doing.push({ key: "cutsmine", label: "Swaps and filler on my latest message" });
    }
    const back = newestBack();
    if (back)
      doing.push({
        key: "undo",
        label: back.kind === "draft" ? "Put your draft back" : "Put the last refine back",
      });
    // On the same terms as the Extras rows: their setting puts them there, and
    // this menu takes them over while the button is on screen.
    // Only while something is selected. An entry that is always there and
    // usually does nothing is an entry somebody presses once and stops trusting.
    if (!busy && pickedHere()) {
      doing.push({ key: "part", label: "Refine the part I selected" });
      // Beside it, on the same terms, so taking a selection out is offered
      // everywhere refining one is, even with the message button switched off.
      doing.push({ key: "snip", label: "Take out what I selected" });
    }
    // On the same terms as the panel button beside it: no chat means no input
    // box, and an entry that is always there and sometimes does nothing is one
    // people press once and stop trusting.
    // Your draft is one of your messages, so it follows What to refine.
    if (cfg.inputRefine && refinesMine() && !outsideAnyChat())
      doing.push({ key: "draft", label: "Refine what I am typing" });
    groups.push(doing);

    // Last, under everything else, because these two are the only entries that
    // take the button off the screen.
    groups.push([
      { key: "hide", label: "Hide this button" },
      { key: "off", label: "Turn Auto Refine off" },
    ]);

    // A line between one group and the next, and never above the first or below
    // the last: a menu that opens on a rule looks like it lost an entry.
    const items: Item[] = [];
    for (const group of groups) {
      if (!group.length) continue;
      if (items.length) items.push({ key: "line" + items.length, label: "", type: "divider" });
      for (const one of group) items.push(one);
    }

    const token = {};
    menuToken = token;
    let picked: string | null = null;
    try {
      // Anchored to the button. A hold means the finger is already over it, and
      // the menu is also reachable by right click, so the button is the one
      // place that is right for both.
      const at = anchorOf();
      const got = await menu.call(ctx.ui, at ? { position: at, items: items } : { items: items });
      picked = got && got.selectedKey ? String(got.selectedKey) : null;
    } catch (e: any) {
      log("problem", "the button's menu could not be opened: " + ((e && e.message) || String(e)));
    } finally {
      if (menuToken === token) menuToken = null;
    }
    if (!picked) return;
    if (picked === "hide") {
      cfg.widgetOn = false;
      persist(true);
      toast("The floating button is hidden. Switch it back on under Setup.", true);
      paint();
      return;
    }
    if (picked === "accept") takePending(true);
    else if (picked === "decline") takePending(false);
    else if (picked === "stop") cancelRefine();
    // Through askSweep, the same as the panel's button, so the menu asks first
    // too and says so when a refine is running or no chat is open.
    else if (picked === "all") askSweep();
    else if (picked === "mine") refineMineNow();
    else if (picked === "instruction") openInstructionRefine();
    else if (picked === "allmine") askSweep(true);
    else if (picked === "cuts") swapOne(null);
    else if (picked === "cutsmine") swapOne(null, true);
    else if (picked === "undo") {
      const back = newestBack();
      if (back && back.kind === "draft") putDraftBack();
      else if (back) askUndo(back.one.chatId, back.one.messageId);
    } else if (picked === "part") refinePicked();
    else if (picked === "snip") snipPicked();
    else if (picked === "draft") refineInput();
    else if (picked === "open") {
      try {
        tab && tab.activate && tab.activate();
      } catch (_) {}
    } else if (picked === "off") {
      cfg.enabled = false;
      persist(true);
      paint();
    }
  }

  function syncExtras() {
    // The floating button. Rebuilt when the size changes: the host sizes the
    // container when it is made and there is no asking it to resize.
    //
    // The place it was last put is carried across in widgetPlaced rather than
    // read back off the screen, or a size change would drop the button at the
    // default corner and lose wherever it had been dragged to. Worked out from
    // the middle, because the position a host is given is a top-left: carrying
    // that across unchanged pins the corner and lets the button grow away from
    // it, down and to the right. raiseWidget still clamps, so a button against
    // an edge that gets bigger comes back on screen.
    let moveTo: { x: number; y: number } | null = null;
    if (widget && widgetWanted() !== widgetAt) {
      const was = widgetPlaced;
      const d = widgetWanted();
      if (was)
        moveTo = {
          x: Math.round(was.x + widgetAt / 2 - d / 2),
          y: Math.round(was.y + widgetAt / 2 - d / 2),
        };
      dropWidget();
    }
    if (cfg.widgetOn && cfg.enabled) raiseWidget(moveTo);
    else dropWidget();
    // The button is settled before the Extras row is decided, because that
    // decision is "is there a button to hold this instead".

    // The Extras row.
    //
    // In one place at a time. While the floating button is on screen its menu
    // holds these, and Extras holds them only when there is no button to. One
    // way in at a time keeps a menu opened for something else short. With the
    // button off, or refused because ui_panels was not granted, Extras is the
    // only way to reach them on a phone, so they come back.
    //
    // Refining the latest reply comes with the row and has no switch of its
    // own. The row on a message holds only the way back, so somebody without
    // the floating button needs this to be somewhere, and anybody who has asked
    // for a row in Extras has asked for the whole row. Nothing appears on a
    // fresh install either way.
    const inExtras = !!cfg.enabled && !!cfg.inputRefine && !widgetCarriesEntries();
    extra("auto-refine-now", "Refine the latest reply", inExtras && refinesReplies(), () => refineNow());
    extra("auto-refine-instruction", ONCE_LABEL, inExtras && refinesReplies(), () => openInstructionRefine());
    extra("auto-refine-mine", "Refine my latest message", inExtras && refinesMine(), () => refineMineNow());
    extra("auto-refine-input", "Refine what I am typing", inExtras && refinesMine(), () => refineInput());
    // On the row's terms, not its own. Somebody who switched the row off wants an
    // empty Extras menu, and letting one entry back in would undo that for them.
    // Nobody is shut out by it either: the panel offers this whatever the row and
    // the floating button are doing, which is the point of it being there.
    //
    // Only while there is a selection, so it is never an entry that does nothing.
    extra("auto-refine-part", "Refine the part I selected", inExtras && !!pickedHere(), () =>
      refinePicked(),
    );
    extra("auto-refine-snip", "Take out what I selected", inExtras && !!pickedHere(), () =>
      snipPicked(),
    );

    // The two that live in the host's own slots. Last, because putting them up
    // means starting to watch the page, and that is the one thing here worth
    // not doing for somebody who has them off.
    watchSlots();
  }

  // One Extras entry, put up or taken down to match. Registered by id, so the
  // host is never handed two of the same one.
  const extras = new Map<string, any>();
  function extra(id: string, label: string, want: boolean, run: () => void) {
    const had = extras.get(id);
    if (want && !had) {
      try {
        if (ctx.ui && typeof ctx.ui.registerInputBarAction === "function") {
          const made = ctx.ui.registerInputBarAction({ id: id, label: label, iconSvg: refineIcon() });
          if (made && typeof made.onClick === "function") made.onClick(run);
          extras.set(id, made);
        }
      } catch (_) {
        extras.delete(id);
      }
    } else if (!want && had) {
      try {
        had.destroy && had.destroy();
      } catch (_) {}
      extras.delete(id);
    }
  }
  disposers.push(() => {
    dropWidget();
    extras.forEach((one) => {
      try {
        one && one.destroy && one.destroy();
      } catch (_) {}
    });
    extras.clear();
  });



  // ---- buttons in Lumiverse's own slots ----
  // The host leaves empty mount points in its chrome for extensions to fill,
  // each carrying the chat or the message it belongs to in its scope. That is
  // the supported way in. Finding a row by class name would break, because those
  // names carry a build hash that changes when Lumiverse rebuilds its CSS.
  //
  // The message one goes in the footer slot, which the host puts inside the
  // message. Where either of them lands on screen is not this file's to state:
  // a theme is CSS and can move anything, so nothing here says above or below.
  const BAR_SLOT = '[data-spindle-mount="chat_actions"]';
  // Two mounts, because a message carries two and which one it carries depends
  // on the display mode. The row of actions is the one to join: it is where the
  // host already puts everything you can do to a message, and standing in it
  // means one row of buttons rather than a second row under the first. The
  // footer is the fallback for a mode that lays no row out.
  const MSG_ACTIONS = '[data-spindle-mount="message_actions"]';
  const MSG_FOOT = '[data-spindle-mount="message_footer"]';
  const MSG_SLOT = MSG_ACTIONS + "," + MSG_FOOT;

  // The row the host puts a message's own buttons in. There is one in every
  // display mode and it is found differently in each: the bubble marks its row
  // with a component name, and the row in the other mode carries nothing but
  // hashed classes, so it is found from a button that is in it either way.
  // Whichever it turns out to be, the buttons belong in it, so that a message
  // has one row of things you can do to it rather than two.
  function actionBar(msg: Element): Element | null {
    try {
      const pill = msg.querySelector('[data-component="BubbleActions"]');
      if (pill) return pill;
      const edit = msg.querySelector('button[title="Edit"]');
      if (edit && edit.parentElement) return edit.parentElement;
    } catch (_) {}
    return null;
  }

  // Whether the host has opened this message for editing. While it is open the
  // row of actions is gone, swapped for a box to type in with its own two
  // buttons under it, and the footer mount stays where it was. A button falling
  // back to that mount therefore landed on its own under the editor, in a spot
  // nothing else on the page uses, which is where it was reported from. There
  // is nothing for it to do there either: what it would work on is the text as
  // it stands saved, not the text being typed over it.
  function beingEdited(msg: Element): boolean {
    try {
      // The host's own mark on an open editor comes first: it is there to say
      // exactly this, and it says it whatever the editor is made of. The box to
      // type in is the fallback, for a build that lays the editor out without
      // offering anything to hang a mount on.
      if (msg.querySelector('[data-spindle-mount="message_edit_actions"],textarea[name="message-edit-content"]')) return true;
      // A box another extension draws in the message, such as a card under
      // the reply, is not the host's editor, and neither is one of this
      // extension's own. Counting those took the buttons off a message that
      // was not being edited.
      const boxes = msg.querySelectorAll('textarea,[contenteditable="true"]');
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (box.closest(OTHER_UI) || box.closest('[class^="arf-"],[class*=" arf-"]')) continue;
        return true;
      }
    } catch (_) {}
    return false;
  }

  // The button the host put in a row, for the next one to be made in its image.
  // The first, because the last is often a delete carrying a warning color of
  // its own and the one before the end of the input bar is a gear with a class
  // of its own, and neither is what the rest of the row looks like.
  function hostButton(bar: Element): HTMLElement | null {
    try {
      const all = bar.querySelectorAll("button");
      for (let i = 0; i < all.length; i++) {
        const one = all[i] as HTMLElement;
        // Not one of this extension's, and not another extension's, which
        // may not look like the host's own.
        if (!one.hasAttribute("data-arf-slot") && !one.closest(OTHER_UI)) return one;
      }
    } catch (_) {}
    return null;
  }

  // How a button in one of the host's rows looks, taken off the button beside
  // it rather than written down in here.
  //
  // The host's classes carry a build hash, so they cannot be written into this
  // file: read off the live button they are on, they are right on every build,
  // and a build that changes them is followed rather than broken by. It also
  // means a theme, or CSS somebody wrote themselves, reaches these buttons the
  // same way it reaches the host's own, because to a stylesheet they are the
  // host's own. Matching the look by hand instead was four numbers guessed from
  // one screenshot, and it was only ever going to be right on that theme.
  //
  // The mark is sized and weighted from the host's too. It is drawn with a
  // finer stroke than the host uses, which is right where it is drawn large and
  // reads as the faint one in a row of heavier marks.
  function dressLikeHost(b: HTMLElement, like: HTMLElement | null): boolean {
    if (!like) return false;
    try {
      // Only when there is something to wear. The host's own buttons in one of
      // the display modes carry no class at all, because the row styles the
      // buttons in it, and a button of ours carrying an empty class attribute
      // where the host's carry none is one more thing that is not quite the
      // same as the rest of the row.
      const worn = String(like.className || "");
      if (worn) b.className = worn;
      const ours = b.querySelector("svg");
      const theirs = like.querySelector("svg");
      if (ours && theirs) {
        const carry = ["width", "height", "stroke-width"];
        for (let i = 0; i < carry.length; i++) {
          const v = theirs.getAttribute(carry[i]);
          if (v) ours.setAttribute(carry[i], v);
        }
      }
      return true;
    } catch (_) {}
    return false;
  }
  // Set while this is writing into the page, so the watcher below does not
  // answer its own insertions.
  let filling = false;
  // The messages the last pass found open for editing, kept so the watcher can
  // tell the moment one of them closes.
  let openEditors: Element[] = [];

  // Whether any message that had its button taken off has since closed its
  // editor, or been thrown away and redrawn, which is the same thing to answer.
  function editorClosed(): boolean {
    for (let i = 0; i < openEditors.length; i++) {
      const msg = openEditors[i] as any;
      try {
        if (!msg.isConnected || !beingEdited(msg)) return true;
      } catch (_) {
        return true;
      }
    }
    return false;
  }
  let slotEye: MutationObserver | null = null;
  let slotTimer: any = null;

  // A button in one of the host's own slots. The two refine buttons turn into
  // a stop while one is running, which is what the spinner on them was already
  // promising: a reader who can see it is working expects pressing it again to
  // call it off, and the panel saying "press it again to stop" was only ever
  // true of the panel's own button.
  function slotButton(
    kind: string,
    title: string,
    run: () => void,
    art?: () => string,
    like?: HTMLElement | null,
  ): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("data-arf-slot", kind);
    b.title = title;
    b.setAttribute("aria-label", title);
    b.innerHTML = art ? art() : eyeIcon();
    // Dressed as one of the host's own where there is one to copy, and left to
    // this extension's own look only where there is not.
    if (!dressLikeHost(b, like || null)) b.className = "arf-slot";
    // Marked as already drawn for the pass that keeps these in step with
    // whether a refine is running. Without it that pass found no mark on a
    // button it had just been handed, decided the icon was out of date and
    // wrote a fresh one over it, which threw away the waking eye before the
    // animation had a frame to play. The wake was dead on every button in the
    // chat and nothing said so, because a mark that never moves looks exactly
    // like a mark that has finished moving.
    if (!art) b.setAttribute("data-arf-icon", "ready");
    b.addEventListener("click", (e: any) => {
      try {
        e.preventDefault();
        e.stopPropagation();
      } catch (_) {}
      // Stopping comes first, and only on the buttons that start a refine.
      // The two selection buttons keep doing their own thing, since neither of
      // them is what is running.
      if (busy && !art) {
        cancelRefine();
        return;
      }
      run();
    });
    return b;
  }

  // The id the host wrote into the slot, which is the second field of a scope
  // shaped "message:<id>:...". Read from there rather than from anything around
  // it, for the same reason the selection code does: it is the host's own
  // label and it is not going to move.
  function slotId(node: Element): string {
    const parts = String(node.getAttribute("data-spindle-scope") || "").split(":");
    return parts.length > 1 && parts[1] ? String(parts[1]) : "";
  }

  // Whose each message is, for the chat on screen, so the button on a message
  // can follow What to refine. The page does not say, so the backend reads it
  // from the chat. Asked again when a message turns up that it has not seen.
  let roleChat = "";
  let roleById: Record<string, string> = {};
  let roleAsk = "";
  let roleSoon: any = null;
  // Each message asked about, when, and how many times. A message the answer
  // left out is asked about again after ROLE_WAIT_MS, so one the chat had not
  // saved yet when it was asked is not left without its buttons. After
  // ROLE_ASKS_MAX asks it is left as it is until the chat changes or the
  // backend says it is ready, so a message the page shows and the chat does
  // not have cannot keep the asking going.
  let roleAsked = new Map<string, { at: number; n: number }>();
  const ROLE_ASKS_MAX = 3;
  // When the ask waiting on an answer went out.
  let roleSentAt = 0;
  // An ask the backend never answers, because it was sent before the backend
  // was listening, is given up after a few seconds, so the next look at the
  // messages can ask again. The backend saying it is ready asks again at once.
  const ROLE_WAIT_MS = 5000;
  let roleGiveUp: any = null;
  function askRoles() {
    if (roleSoon || roleAsk || lastChatId == null) return;
    roleSoon = setTimeout(() => {
      roleSoon = null;
      if (lastChatId == null) return;
      const id = newId();
      roleAsk = id;
      roleSentAt = Date.now();
      send({ type: "message_roles", requestId: id, chatId: lastChatId });
      if (roleGiveUp) clearTimeout(roleGiveUp);
      roleGiveUp = setTimeout(() => {
        roleGiveUp = null;
        if (roleAsk !== id) return;
        roleAsk = "";
        roleAsked = new Map<string, { at: number; n: number }>();
        log("problem", "no answer about whose each message is yet, so it will be asked again");
        fillSlots();
      }, ROLE_WAIT_MS);
    }, 150);
  }
  // A message that has just finished, such as a new reply. While it was
  // being written the chat had not saved it, so the asks made then left it
  // out, and after three of them it was no longer asked about. Once it ends
  // it is saved, so whose it is can be read now.
  function messageLanded(id?: any) {
    if (refinesReplies() && refinesMine()) return;
    const k = id == null ? "" : String(id);
    if (k && roleChat === String(lastChatId) && roleById[k]) return;
    reaskRoles();
  }
  function reaskRoles() {
    roleAsk = "";
    roleAsked = new Map<string, { at: number; n: number }>();
    if (roleGiveUp) clearTimeout(roleGiveUp);
    roleGiveUp = null;
    fillSlots();
  }
  function takeRoles(msg: any) {
    if (!msg || msg.requestId !== roleAsk) return;
    roleAsk = "";
    if (roleGiveUp) clearTimeout(roleGiveUp);
    roleGiveUp = null;
    if (!msg.ok) {
      log("problem", "could not tell whose each message is, so the button stays off the messages What to refine leaves out");
      return;
    }
    const chat = String(msg.chatId == null ? "" : msg.chatId);
    // Cleared for another chat only. The first answer in this chat keeps what
    // was asked while it was out, so the count of asks carries on.
    if (chat !== roleChat && chat !== String(lastChatId)) roleAsked = new Map<string, { at: number; n: number }>();
    roleChat = chat;
    roleById = msg.roles && typeof msg.roles === "object" ? msg.roles : {};
    // A message first seen while this ask was out was not asked about, so
    // it is asked about now if the answer left it out.
    let missed = false;
    roleAsked.forEach((one, id) => {
      if (one.at >= roleSentAt && !roleById[id] && one.n < ROLE_ASKS_MAX) {
        one.n++;
        missed = true;
      }
    });
    if (missed) askRoles();
    fillSlots();
    // A selection made before this answer waited on it to know whose message
    // it is in, so the ways to refine it are brought into line now.
    if (pickedRun) {
      reveal();
      syncExtrasSoon();
      syncSelBarSoon();
    }
  }
  disposers.push(() => {
    if (roleSoon) clearTimeout(roleSoon);
    roleSoon = null;
    if (roleGiveUp) clearTimeout(roleGiveUp);
    roleGiveUp = null;
  });
  // Whether the button belongs on this message. With both sides refined it is
  // on every message. With one side off it waits until the backend has said
  // whose the message is, so it never shows on a message it would refuse.
  function buttonFor(id: string): boolean {
    if (refinesReplies() && refinesMine()) return true;
    if (roleChat !== String(lastChatId) || !roleById[id]) {
      // Counted only when a question goes out for it. Seen again while one is
      // already out, it waits for that answer.
      const had = roleAsked.get(id);
      const out = !!(roleSoon || roleAsk);
      if (!had) {
        roleAsked.set(id, { at: Date.now(), n: 1 });
        askRoles();
      } else if (!out && had.n < ROLE_ASKS_MAX && (roleChat !== String(lastChatId) || Date.now() - had.at > ROLE_WAIT_MS)) {
        had.at = Date.now();
        had.n++;
        askRoles();
      }
      return false;
    }
    return roleById[id] === "user" ? refinesMine() : refinesReplies();
  }

  // Both buttons, brought into line with the settings and with whatever the
  // host has just redrawn. Cheap to call: it is two queries and a walk over
  // what is already there.
  function fillSlots() {
    if (typeof document === "undefined") return;
    // The button in the chat's own row refines the latest reply, so it is only
    // there while replies are refined.
    const wantBar = !!cfg.enabled && !!cfg.barButton && refinesReplies();
    const wantMsg = !!cfg.enabled && !!cfg.messageButton;
    filling = true;
    try {
      // Anything not wanted any more comes out first, including the rows the
      // message buttons sit in. A button whose slot the host has thrown away
      // went with it, so there is nothing to clean up for those.
      if (!wantBar || !wantMsg) {
        const stale = document.querySelectorAll("[data-arf-slot]");
        for (let i = 0; i < stale.length; i++) {
          const one = stale[i] as HTMLElement;
          const kind = String(one.getAttribute("data-arf-slot") || "");
          // The toolbar carries three of these, so which setting a button
          // answers to is read from where it sits rather than from one name.
          if (kind.indexOf("bar") === 0 ? wantBar : wantMsg) continue;
          const row = one.parentElement;
          try {
            one.remove();
            if (row && row.classList && row.classList.contains("arf-slot-row")) row.remove();
          } catch (_) {}
        }
      }
      // Read once for both sets of buttons. The toolbar and the row under a
      // message are answering the same question, so they should be answering it
      // off the same reading of it.
      const holding = pickedHere();
      const editors: Element[] = [];
      if (wantBar) {
        const bar = document.querySelector(BAR_SLOT);
        if (bar && !bar.closest(OTHER_UI)) {
          // The host leaves this mount inside its own row of controls rather
          // than beside it, so what goes in it is laid out by that row. The
          // button to copy is therefore one of that row's, not one of the
          // mount's, which holds only ours.
          const like = hostButton(bar.parentElement || bar);
          if (!bar.querySelector('[data-arf-slot="bar"]'))
            bar.appendChild(
              slotButton("bar", "Refine the latest reply", () => refineNow(), undefined, like),
            );
          // The toolbar answers a selection the same way the row under a
          // message does. Somebody who would rather not have a button under
          // every reply can keep those switched off and still reach the two
          // that work on a selection, and what the marks mean does not change
          // between the two places they appear.
          const whole = bar.querySelector('[data-arf-slot="bar"]') as HTMLElement | null;
          if (whole) whole.style.display = holding ? "none" : "";
          const part = bar.querySelector('[data-arf-slot="bar-part"]');
          const snip = bar.querySelector('[data-arf-slot="bar-snip"]');
          if (holding && !part)
            bar.appendChild(
              slotButton(
                "bar-part",
                "Refine the part I selected",
                () => refinePicked(),
                partIcon,
                like,
              ),
            );
          if (holding && !snip)
            bar.appendChild(
              slotButton(
                "bar-snip",
                "Take out what I selected",
                () => snipPicked(),
                snipIcon,
                like,
              ),
            );
          if (!holding) {
            try {
              if (part) part.remove();
              if (snip) snip.remove();
            } catch (_) {}
          }
        }
      }
      if (wantMsg) {
        const slots = document.querySelectorAll(MSG_SLOT);
        // One message can offer both mounts, and only one of them gets the
        // buttons. Picked per message rather than once for the page, because a
        // mode change redraws the messages one at a time and a page holding
        // both for a moment would otherwise draw the buttons twice on one.
        // One message per id, whichever of its mounts was found first. The
        // mount is only how a message and its id are come by; where the buttons
        // actually go is decided from the message itself, below.
        const picked: Record<string, Element> = {};
        for (let i = 0; i < slots.length; i++) {
          const slot = slots[i];
          // Another extension can draw its own chat with the same mounts.
          if (slot.closest(OTHER_UI)) continue;
          const id = slotId(slot);
          if (!id || picked[id]) continue;
          picked[id] = slot;
        }
        for (const id in picked) {
          const slot = picked[id];
          // The message this mount belongs to, and the row of buttons the host
          // drew on it. Only one display mode leaves a mount inside that row,
          // and the row is there in both, so the row is what is looked for.
          const msg = (slot as any).closest
            ? (slot as any).closest("[data-message-id]") || slot.parentElement
            : slot.parentElement;
          // Open for editing: nothing of this extension's belongs on it until
          // the editor closes, and anything left over from before it opened
          // comes off now rather than waiting for the host to redraw.
          if (msg && beingEdited(msg)) {
            editors.push(msg);
            try {
              const on = msg.querySelectorAll("[data-arf-slot]");
              for (let k = 0; k < on.length; k++) (on[k] as HTMLElement).remove();
              const gone = msg.querySelectorAll(".arf-slot-row");
              for (let k = 0; k < gone.length; k++) (gone[k] as HTMLElement).remove();
            } catch (_) {}
            continue;
          }
          // A message on the side What to refine has off carries none of this
          // extension's buttons, and anything left from before comes off.
          if (!buttonFor(id)) {
            if (msg)
              try {
                const on = msg.querySelectorAll("[data-arf-slot]");
                for (let k = 0; k < on.length; k++) (on[k] as HTMLElement).remove();
                const gone = msg.querySelectorAll(".arf-slot-row");
                for (let k = 0; k < gone.length; k++) (gone[k] as HTMLElement).remove();
              } catch (_) {}
            continue;
          }
          const bar = msg ? actionBar(msg) : null;
          // Inside the row: the host's own mount when it left one there, and
          // the row itself when it did not. Either way the buttons end up laid
          // out by that row, beside the host's own.
          //
          // With no row at all, a row of this extension's own under the
          // message, which is what that row was always for.
          let into: Element;
          let like: HTMLElement | null = null;
          if (bar) {
            like = hostButton(bar);
            const mount = bar.querySelector(MSG_ACTIONS);
            into = mount || bar;
          } else {
            let row = slot.querySelector(".arf-slot-row") as HTMLElement | null;
            if (!row) {
              row = document.createElement("div");
              row.className = "arf-slot-row";
              slot.appendChild(row);
            }
            into = row;
          }
          // Anything this message is holding anywhere else, which is what a
          // change of display mode leaves behind: a row under a message that
          // has since grown one of its own, or buttons in a row that has since
          // gone away.
          if (msg)
            try {
              const stale2 = msg.querySelectorAll("[data-arf-slot]");
              for (let k = 0; k < stale2.length; k++) {
                const one = stale2[k] as HTMLElement;
                if (one.parentElement !== into) one.remove();
              }
              const rows = msg.querySelectorAll(".arf-slot-row");
              for (let k = 0; k < rows.length; k++) {
                const one = rows[k] as HTMLElement;
                if (one !== into && !one.querySelector("[data-arf-slot]")) one.remove();
              }
            } catch (_) {}
          // Lumiverse can reuse a message's row for another message, such as
          // after a delete. A button left from the message that was there
          // before would refine that one, so the buttons for another id are
          // replaced.
          const had = into.querySelector('[data-arf-slot="message"]') as HTMLElement | null;
          if (had && had.getAttribute("data-arf-message") !== id) {
            try {
              into.querySelectorAll("[data-arf-slot]").forEach((n: Element) => n.remove());
            } catch (_) {}
          }
          if (!into.querySelector('[data-arf-slot="message"]')) {
            const made = slotButton(
              "message",
              "Refine this message",
              () => refineOne(id),
              undefined,
              like,
            );
            made.setAttribute("data-arf-message", id);
            into.appendChild(made);
          }
          // The two that only make sense against a selection, and only on the
          // message the selection is in. A button that is always there and
          // usually does nothing is one people press once and stop trusting,
          // which is the same rule the menu entry follows.
          // Left as they are while a selection is still being dragged, as
          // a button added or taken away moves the text under the finger.
          if (!pickSettled) continue;
          const mine = !!holding && String(holding.messageId) === id;
          // While something is selected in this message, the button that
          // refines the whole of it steps aside. Three marks sat in a row, two
          // of them eyes, and the one that ignored the selection looked exactly
          // like the one that used it. What you are being offered while you
          // have text selected is what to do with that text.
          const whole = into.querySelector('[data-arf-slot="message"]') as HTMLElement | null;
          if (whole) whole.style.display = mine ? "none" : "";
          const part = into.querySelector('[data-arf-slot="part"]');
          const snip = into.querySelector('[data-arf-slot="snip"]');
          if (mine && !part)
            into.appendChild(
              slotButton(
                "part",
                "Refine the part I selected",
                () => refinePicked(),
                partIcon,
                like,
              ),
            );
          if (mine && !snip)
            into.appendChild(
              slotButton(
                "snip",
                "Take out what I selected",
                () => snipPicked(),
                snipIcon,
                like,
              ),
            );
          if (!mine) {
            try {
              if (part) part.remove();
              if (snip) snip.remove();
            } catch (_) {}
          }
        }
      }
      openEditors = editors;
      paintSlots();
      // Any mark this pass has just put on the page starts at rest, so one
      // drawn while a refine is already running would sit shut among a set that
      // is reading. A message arriving mid-refine is exactly when that happens.
      paintEyes(busy);
    } catch (_) {
    } finally {
      filling = false;
    }
  }

  function fillSlotsSoon() {
    if (slotTimer) return;
    slotTimer = setTimeout(() => {
      slotTimer = null;
      fillSlots();
    }, SETTLE_MS);
  }

  // What the buttons show while a refine is running. The icon is swapped only
  // when it would draw something different, or the spinner starts from the top
  // on every repaint and stutters instead of turning.
  function paintSlots() {
    if (typeof document === "undefined") return;
    let found: any = null;
    try {
      found = document.querySelectorAll("[data-arf-slot]");
    } catch (_) {
      return;
    }
    for (let i = 0; i < found.length; i++) {
      const one = found[i] as HTMLElement;
      const slot = String(one.getAttribute("data-arf-slot") || "");
      // The selection buttons draw their own mark and never spin: neither of
      // them is the thing that is running. Both places they sit in are read the
      // same way here, so a toolbar pair behaves like the pair under a message.
      const cuts = slot === "snip" || slot === "bar-snip";
      if (cuts || slot === "part" || slot === "bar-part") {
        const off = cuts ? snipping || busy : busy;
        if (off) one.setAttribute("aria-busy", "true");
        else one.removeAttribute("aria-busy");
        continue;
      }
      const kind = busy ? "working" : "ready";
      if (one.getAttribute("data-arf-icon") !== kind) {
        one.setAttribute("data-arf-icon", kind);
        // The mark itself is left alone. Swapping in a different drawing would
        // replace the element and stop any animation part way. Whether the eye
        // is reading is a class on it, set for every mark at once.
        // Named for what pressing it does now, so the label a screen reader
        // reads matches the mark beside it.
        const said = busy
          ? "Stop this refine"
          : slot === "bar"
            ? "Refine the latest reply"
            : "Refine this message";
        one.title = said;
        one.setAttribute("aria-label", said);
      }
      if (busy) one.setAttribute("aria-busy", "true");
      else one.removeAttribute("aria-busy");
    }
  }

  // The host redraws this chrome on its own terms: new replies, swipes, chat
  // changes, or re-renders with no visible cause. Watched only while a button is wanted,
  // because a chat that is streaming mutates constantly and there is no reason
  // to answer any of it for somebody who has both of these switched off.
  function watchSlots() {
    const want = !!cfg.enabled && (!!cfg.barButton || !!cfg.messageButton);
    if (want && !slotEye) {
      try {
        slotEye = new MutationObserver(() => {
          if (filling) return;
          // An editor closing is answered on the spot rather than after the
          // settle. The host puts its own buttons back with the row they live
          // in, so one of this extension's arriving a quarter of a second later
          // appeared beside controls that were already sitting there, which is
          // the one thing a button in somebody else's row must not do. Every
          // other change keeps the settle: a chat that is streaming mutates
          // constantly and none of it is worth answering that quickly.
          if (openEditors.length && editorClosed()) {
            if (slotTimer) {
              clearTimeout(slotTimer);
              slotTimer = null;
            }
            fillSlots();
            return;
          }
          fillSlotsSoon();
        });
        if (document.body) slotEye.observe(document.body, { childList: true, subtree: true });
      } catch (_) {
        slotEye = null;
      }
    } else if (!want && slotEye) {
      try {
        slotEye.disconnect();
      } catch (_) {}
      slotEye = null;
    }
    fillSlots();
  }

  disposers.push(() => {
    if (slotTimer) clearTimeout(slotTimer);
    slotTimer = null;
    try {
      slotEye && slotEye.disconnect();
    } catch (_) {}
    slotEye = null;
    try {
      const mine = document.querySelectorAll("[data-arf-slot]");
      for (let i = 0; i < mine.length; i++) {
        const one = mine[i] as HTMLElement;
        const row = one.parentElement;
        one.remove();
        if (row && row.classList && row.classList.contains("arf-slot-row")) row.remove();
      }
    } catch (_) {}
  });

  // Calls off whatever is running. Safe to press when nothing is: the backend
  // answers with how many it stopped, and the panel says so either way.
  //
  // A sweep counts as running even between two messages, where nothing is in
  // flight and busy is false. Without that, Stop on a sweep did nothing at the
  // one moment it was most likely to be pressed.
  function cancelRefine() {
    if (!busy && !sweep) return;
    // Noted before the answer comes back, so the eye shows a stopped refine
    // differently from a finished one. The same blink for both would say the
    // refine finished when it did not.
    eyeStopped = true;
    send({ type: "cancel_refine", requestId: newId() });
    log("refine", "asked it to stop");
  }
  const stopRefine = cancelRefine;

  // ---- every reply in the chat ----
  // What a sweep is doing, or null when none is running. Held rather than
  // written into the card, because the card is rebuilt on every repaint and the
  // progress has to survive that.
  let sweep: { at: number; of: number; saved: number; skipped: number } | null = null;
  let sweepAsk: string | null = null;
  // Whether the run is over your own messages rather than the replies, for
  // what the card and the ending say.
  let sweepMine = false;

  function askSweep(mine = false) {
    const why = whyNot(mine);
    if (why) {
      toast(why, true, "warning");
      return;
    }
    if (busy) {
      toast("A refine is already running. Let it finish first.", true, "warning");
      return;
    }
    if (lastChatId == null) {
      toast("No chat is open, so there is nothing to go through.", true, "warning");
      return;
    }
    // Asked first, always. This is the one action in the extension that writes
    // over a whole chat, and it costs a model call per reply. A button that did
    // that on one press would be a button somebody presses once by accident and
    // then has to undo forty times.
    confirmSweep(mine);
  }

  function startSweep(mine = false) {
    sweep = { at: 0, of: 0, saved: 0, skipped: 0 };
    sweepMine = mine;
    sweepAsk = newId();
    // The same five-second watchdog every other request gets. A backend that is
    // not running answers nothing at all, and without this the card would sit
    // there counting nothing for the rest of the session.
    armAck();
    log("refine", mine ? "going through your messages in this chat" : "going through every reply in this chat");
    send({ type: "refine_all", requestId: sweepAsk, chatId: lastChatId, mine: mine });
    paint();
  }

  // ---- refining part of a reply ----
  //
  // The last run of text selected inside a message. Remembered rather than read
  // when the refine is asked for, because asking for it means pressing
  // something, and pressing anything clears the selection: by the time a menu
  // entry runs there is nothing on screen to read.
  //
  // ahead is the text between the start of the message and the start of the
  // selection. The backend counts through it to work out which of several
  // identical runs was picked, so the counting and the finding use one set of
  // rules rather than two that can drift.
  let pickedRun: { chatId: any; messageId: any; text: string; ahead: string } | null = null;

  // The host's own mount points carry the message id, in a scope shaped
  // "message:<id>:...". Read from those rather than from a class name, because
  // the host's classes carry a build hash that changes when it rebuilds its CSS,
  // and rather than from another extension's attributes, which are not there for
  // somebody who does not have that extension.
  function messageUnder(node: any): { id: string; body: HTMLElement } | null {
    try {
      const el = node && node.nodeType === 3 ? node.parentElement : node;
      const body = el && el.closest ? el.closest('[data-component="MessageContent"]') : null;
      if (!body || !body.parentElement) return null;
      // A chat message drawn inside another extension's part is that
      // extension's copy, not the message in the chat. A card another
      // extension put inside a reply is not part of the reply either.
      if (body.closest(OTHER_UI) || (el.closest && el.closest(OTHER_UI))) return null;
      const mount = body.parentElement.querySelector('[data-spindle-scope^="message:"]');
      if (!mount) return null;
      const parts = String(mount.getAttribute("data-spindle-scope") || "").split(":");
      if (parts.length < 2 || !parts[1]) return null;
      return { id: parts[1], body: body as HTMLElement };
    } catch (_) {
      return null;
    }
  }

  // The part of the selection that is in one reply, or null. The reply's text
  // is the element Lumiverse marks MessageContent. The name, the line with the
  // number and date, the thinking and the buttons are all outside it.
  //
  // A drag often runs a little past the text, into blank space above or
  // below it, in either direction. That blank part is trimmed off. A drag
  // that takes in any words outside the reply, or reaches into two replies,
  // gives null, so selecting a name or a date never brings up the bar.
  function pickedRange(sel: any): { found: { id: string; body: HTMLElement }; range: Range; text: string } | null {
    try {
      if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
      const whole: Range = sel.getRangeAt(0);
      const atStart = messageUnder(whole.startContainer);
      const atEnd = messageUnder(whole.endContainer);
      let found = atStart && atEnd && atStart.id === atEnd.id ? atStart : null;
      let range = whole;
      let cutStart = false;
      let cutEnd = false;
      if (!found) {
        const hit: Array<{ id: string; body: HTMLElement }> = [];
        for (const body of Array.from(document.querySelectorAll('[data-component="MessageContent"]'))) {
          if (!whole.intersectsNode(body)) continue;
          const m = messageUnder(body);
          if (m && !hit.some((h) => h.id === m.id)) hit.push(m);
        }
        if (hit.length !== 1) return null;
        found = hit[0];
        range = whole.cloneRange();
        cutStart = !found.body.contains(whole.startContainer);
        cutEnd = !found.body.contains(whole.endContainer);
        if (cutStart) range.setStart(found.body, 0);
        if (cutEnd) range.setEnd(found.body, found.body.childNodes.length);
        // Only blank space may be trimmed off. A drag that takes in words
        // outside the reply, such as the character's name or the line with the
        // message's number and date, is somebody selecting those, not the reply.
        const outside = document.createRange();
        outside.setStart(whole.startContainer, whole.startOffset);
        outside.setEnd(range.startContainer, range.startOffset);
        if (String(outside.toString()).trim()) return null;
        outside.setStart(range.endContainer, range.endOffset);
        outside.setEnd(whole.endContainer, whole.endOffset);
        if (String(outside.toString()).trim()) return null;
      }
      // The selection's own text, with the spacing the page shows, which is
      // what the backend matches against the reply. A range's text has the
      // markup's spacing instead. What was trimmed off is blank, so only the
      // blank at that side is taken off.
      // Words in another extension's card inside the reply are outside the
      // reply, the same as the name or the date.
      for (const part of Array.from(found.body.querySelectorAll(OTHER_UI)))
        if (range.intersectsNode(part) && String(part.textContent || "").trim()) return null;
      let text = String(sel.toString());
      if (cutStart) text = text.replace(/^\s+/, "");
      if (cutEnd) text = text.replace(/\s+$/, "");
      if (!text.trim()) return null;
      return { found: found, range: range, text: text };
    } catch (_) {
      return null;
    }
  }

  // Whether the selection was made from its end back to its start, so the end
  // being moved is the first one on the page.
  function pickedBackward(sel: any): boolean {
    try {
      if (!sel || !sel.anchorNode || !sel.focusNode) return false;
      if (sel.anchorNode === sel.focusNode) return sel.focusOffset < sel.anchorOffset;
      const r = document.createRange();
      r.setStart(sel.anchorNode, sel.anchorOffset);
      r.setEnd(sel.focusNode, sel.focusOffset);
      return r.collapsed;
    } catch (_) {
      return false;
    }
  }

  // Read after the gesture rather than during it. A drag across a paragraph
  // fires many times on the way and only the end of it is a selection anybody
  // meant to make.
  // settled is false while a selection is still being dragged. The bar
  // follows it then, but the panel and the message's own buttons wait:
  // adding buttons to the message mid-drag moves the text under the finger
  // and the selection jumps. Whatever they owe is done once it settles.
  let pickOwed = false;
  // False from the first change of a drag until it settles. The message's
  // own selection buttons are left exactly as they are while it is false.
  let pickSettled = true;
  function pickRedraw(settled: boolean) {
    if (!settled) {
      pickOwed = true;
      return;
    }
    pickOwed = false;
    // Three different surfaces: paint redraws the panel's own button,
    // syncExtras puts the row in the chat input's menu up or takes it
    // down, and fillSlots does the same for the two buttons in the
    // toolbar and the two that sit on the message itself.
    paint();
    syncExtrasSoon();
    fillSlotsSoon();
  }
  function notePicked(settled: boolean = true) {
    pickSettled = settled;
    try {
      if (settled && pickOwed) pickRedraw(true);
      const sel = typeof getSelection === "function" ? getSelection() : null;
      // The part in one reply. Nothing, which is a click putting a selection
      // away, a selection outside every reply, or one across two replies,
      // clears the last one, so a way in is never offered for text that is no
      // longer selected. Outside a reply includes the model's own working: the
      // host draws that in a box of its own, outside the body.
      const got = pickedRange(sel);
      if (!got) {
        if (pickedRun) {
          pickedRun = null;
          pickRedraw(settled);
        }
        syncSelBarSoon(settled);
        return;
      }
      const found = got.found;
      const text = got.text;
      let ahead = "";
      try {
        // Measured to where the selection starts on the page. The anchor is
        // where the drag began, which is the end of a selection made from its
        // end back to its start, as dragging the start handle on a phone
        // makes. Measured to that, the text in front held the selection
        // itself, and the backend went looking for a second copy of it.
        const run = document.createRange();
        run.selectNodeContents(found.body);
        run.setEnd(got.range.startContainer, got.range.startOffset);
        ahead = String(run.toString());
      } catch (_) {
        // No readable range means no count, which the backend reads as the first
        // run. Worth sending: the common case is one occurrence.
        ahead = "";
      }
      const was = pickedRun;
      pickedRun = { chatId: lastChatId, messageId: found.id, text: text, ahead: ahead };
      // Only when the ways in have to change: the first selection, or a selection
      // moving to another reply. This runs on every selection anybody makes
      // anywhere on the page, and redrawing the panel for each one would be a
      // repaint per drag.
      if (!was || was.messageId !== pickedRun.messageId) pickRedraw(settled);
      syncSelBarSoon(settled);
    } catch (_) {}
  }

  // ---- hold to select text in messages ----
  // With the switch on, a hold on message text selects it. Lumiverse opens its
  // own menu after a hold, and on Android its handler also cancels the
  // device's selection, so the menu event is kept from reaching it while the
  // hold is on message text. A hold anywhere else on the message still opens
  // the menu, and a right-click with a mouse is left alone.
  let touchAt = 0;
  const HOLD_WINDOW_MS = 2500;
  function onMessageText(t: any): boolean {
    try {
      const el = t && t.nodeType === 3 ? t.parentElement : t;
      if (!el || !el.closest) return false;
      if (!el.closest('[data-component="MessageContent"]')) return false;
      // Another extension's card inside a reply keeps what a hold does to it.
      if (el.closest(OTHER_UI)) return false;
      // Links, buttons, fields and pictures keep what a hold does to them.
      return !el.closest("a,button,input,textarea,select,summary,img,video,[role=button]");
    } catch (_) {
      return false;
    }
  }
  try {
    if (typeof document !== "undefined") {
      const onTouch = (e: any) => {
        touchAt = cfg.freeSelect && onMessageText(e && e.target) ? Date.now() : 0;
      };
      const onMenu = (e: any) => {
        if (!cfg.freeSelect || !touchAt || Date.now() - touchAt > HOLD_WINDOW_MS) return;
        if (!onMessageText(e && e.target)) return;
        // Stopped before it reaches the page. The device's own event is not
        // canceled, so the selection it starts goes ahead. Lumiverse's own
        // event, sent to open its menu, is canceled as well.
        e.stopPropagation();
        if (!e.isTrusted) e.preventDefault();
      };
      document.addEventListener("touchstart", onTouch, { capture: true, passive: true });
      document.addEventListener("contextmenu", onMenu, true);
      disposers.push(() => {
        try {
          document.removeEventListener("touchstart", onTouch, true);
          document.removeEventListener("contextmenu", onMenu, true);
        } catch (_) {}
      });
    }
  } catch (_) {}

  // The bar by a selection, kept inside the screen. Positions are read in
  // screen pixels and written in CSS pixels, as Lumiverse's UI Scale zooms the
  // page.
  //
  // It sits by the end being moved: below the last line for a selection made
  // forwards, above the first line for one made backwards, and across from
  // that end. On a touch screen, once the drag stops, it settles below the
  // selection, clear of the phone's own copy menu, which comes up above it.
  let selBar: HTMLElement | null = null;
  let selBarFrame = 0;
  let selBarSnap: { chatId: any; messageId: any; text: string; ahead: string } | null = null;
  // Whether the selection was still moving at the last update. While it is,
  // the bar glides after it and lets touches through, so it can never be
  // what a dragging finger lands on.
  let selMoving = false;
  function syncSelBarSoon(settled: boolean = true) {
    selMoving = !settled;
    if (selBarFrame) return;
    try {
      selBarFrame = requestAnimationFrame(() => {
        selBarFrame = 0;
        syncSelBar();
      });
    } catch (_) {
      syncSelBar();
    }
  }
  function hideSelBar() {
    if (selBar) selBar.removeAttribute("data-arf-on");
  }
  function makeSelBar(): HTMLElement {
    const bar = el("div", "arf-selbar");
    bar.setAttribute("data-arf-selbar", "1");
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Auto Refine, for the text you selected");
    // A press on the bar keeps the selection, which a tap would otherwise put
    // away before the button heard it.
    const keep = (e: any) => {
      selBarSnap = pickedRun;
      try {
        e.preventDefault();
      } catch (_) {}
    };
    bar.addEventListener("pointerdown", keep);
    bar.addEventListener("mousedown", keep);
    const act = (label: string, mark: string, run: () => void) => {
      const b = button(label, false);
      b.className += " arf-mini2";
      b.setAttribute("data-arf-selbar-act", mark);
      b.addEventListener("click", () => {
        if (!pickedRun && selBarSnap) pickedRun = selBarSnap;
        selBarSnap = null;
        run();
        try {
          const sel = getSelection();
          if (sel) sel.removeAllRanges();
        } catch (_) {}
        hideSelBar();
      });
      bar.appendChild(b);
    };
    act("Refine it", "refine", () => refinePicked());
    act("Take it out", "snip", () => snipPicked());
    act("Copy", "copy", () => {
      const one = pickedRun;
      if (!one) return;
      copyText(one.text);
    });
    document.body.appendChild(bar);
    try {
      sweepReadable(bar);
    } catch (_) {}
    return bar;
  }
  function syncSelBar() {
    try {
      if (!cfg.freeSelect || !pickedHere()) return hideSelBar();
      const sel = getSelection();
      const got = pickedRange(sel);
      if (!got) return hideSelBar();
      const rects = Array.from(got.range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);
      if (!rects.length) return hideSelBar();
      if (!selBar || !selBar.isConnected) selBar = makeSelBar();
      const bar = selBar;
      const box = bar.getBoundingClientRect();
      const z = zoomOf(bar, box);
      const first = rects[0];
      const last = rects[rects.length - 1];
      // On a touch screen the selection's drag handles hang below the text,
      // so the bar sits further off, clear of them.
      let coarse = false;
      try {
        coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      } catch (_) {}
      const gap = coarse ? 30 : 10;
      const h = box.height;
      const w = box.width;
      // The window's size and the selection's place are both screen pixels.
      const screenH = window.innerHeight;
      const screenW = window.innerWidth;
      // Scrolled out of sight, the selection has nothing on screen to sit by.
      if (last.bottom < 0 || first.top > screenH) return hideSelBar();
      const backward = pickedBackward(sel);
      const above = backward && (selMoving || !coarse);
      const below = () => last.bottom + gap;
      const over = () => first.top - 10 - h;
      let top = above ? over() : below();
      if (above && top < 8) top = below();
      if (!above && top + h > screenH - 8) top = over();
      if (top < 8) top = Math.min(screenH - h - 8, below());
      // Across from the end being moved: the end of the last line, or the
      // start of the first.
      const x = backward ? first.left : last.right;
      let left = x - w / 2;
      left = Math.max(8, Math.min(left, screenW - w - 8));
      // Placed with a transform, so it glides from one place to the next.
      // The first time it comes up it is put in place first and then faded
      // in, rather than sliding over from wherever it last was.
      const shownBefore = bar.hasAttribute("data-arf-on");
      if (!shownBefore) bar.setAttribute("data-arf-place", "1");
      bar.style.setProperty("--arf-sel-x", left / z + "px");
      bar.style.setProperty("--arf-sel-y", top / z + "px");
      if (selMoving) bar.setAttribute("data-arf-moving", "1");
      else bar.removeAttribute("data-arf-moving");
      if (!shownBefore) {
        void bar.offsetWidth;
        bar.removeAttribute("data-arf-place");
      }
      bar.setAttribute("data-arf-on", "1");
    } catch (_) {
      hideSelBar();
    }
  }
  try {
    if (typeof window !== "undefined") {
      const onMove = () => {
        if (selBar && selBar.hasAttribute("data-arf-on")) syncSelBarSoon();
      };
      window.addEventListener("scroll", onMove, true);
      window.addEventListener("resize", onMove);
      disposers.push(() => {
        try {
          window.removeEventListener("scroll", onMove, true);
          window.removeEventListener("resize", onMove);
        } catch (_) {}
        try {
          if (selBarFrame) cancelAnimationFrame(selBarFrame);
        } catch (_) {}
        selBarFrame = 0;
        try {
          if (selBar) selBar.remove();
        } catch (_) {}
        selBar = null;
      });
    }
  } catch (_) {}

  // What is on screen to refine, if anything. A selection made in another chat
  // is not offered: the reply it was made in is not the one in front of you.
  // Whether the selection is in one of your own messages, as far as the
  // backend has said. Unknown counts as a reply, and the backend checks again
  // with the message itself.
  function pickedIsMine(): boolean {
    const one = pickedHere();
    if (!one || roleChat !== String(lastChatId)) return false;
    return roleById[String(one.messageId)] === "user";
  }

  function pickedHere(): { chatId: any; messageId: any; text: string; ahead: string } | null {
    if (!pickedRun) return null;
    if (lastChatId != null && pickedRun.chatId != null && pickedRun.chatId !== lastChatId) return null;
    // Only in a message on a side this panel refines. With only replies
    // refined, a selection in one of your own messages has nothing that would
    // act on it, so no way in is offered for it.
    if (!buttonFor(String(pickedRun.messageId))) return null;
    return pickedRun;
  }

  // Taking the selection out, with no model call. Guarded on its own rather
  // than on busy: a snip is a write and a refine is a write, so two at once
  // would race, but a snip is quick enough that it never needs the running
  // state a refine puts on screen.
  let snipping = false;
  let snipTimer: any = null;

  // The flag is what stops two snips overlapping, and nothing else clears it.
  // A backend that never answers would leave the button dead for the rest of
  // the session, so it is given the same five seconds every other request gets.
  function snipDone() {
    snipping = false;
    if (snipTimer) {
      clearTimeout(snipTimer);
      snipTimer = null;
    }
  }

  function snipPicked() {
    const one = pickedHere();
    if (!one) {
      toast("Select part of a reply first.", true, "warning");
      return;
    }
    if (snipping) return;
    if (busy) {
      toast("A refine is running. Let it finish, or stop it first.", true, "warning");
      return;
    }
    const why = whyNot();
    if (why) {
      toast(why, true, "warning");
      log("left", "nothing taken out: " + why.toLowerCase().replace(/\.$/, ""));
      return;
    }
    snipping = true;
    if (snipTimer) clearTimeout(snipTimer);
    snipTimer = setTimeout(() => {
      snipTimer = null;
      if (!snipping) return;
      snipping = false;
      log("problem", "no answer from the backend. Nothing was taken out.");
      toast("Auto Refine's backend is not answering. Nothing was taken out.", true, "error");
      paint();
      fillSlotsSoon();
    }, ACK_MS);
    paint();
    log("refine", "taking out the part you selected, " + one.text.trim().length + " characters of it");
    send({
      type: "snip_selection",
      requestId: newId(),
      chatId: one.chatId != null ? one.chatId : lastChatId,
      messageId: one.messageId,
      picked: one.text,
      ahead: one.ahead,
    });
  }

  function refinePicked() {
    const one = pickedHere();
    if (!one) {
      toast("Select part of a reply first, then open this again.", true, "warning");
      return;
    }
    if (busy) {
      toast("A refine is already running. Stop it first, or wait for it to finish.", true, "warning");
      return;
    }
    const why = whyNot(pickedIsMine());
    if (why) {
      toast(why, true, "warning");
      log("left", "nothing to refine: " + why.toLowerCase().replace(/\.$/, ""));
      return;
    }
    retryAt = 0;
    retryOf = 0;
    runKind = "part";
    markBusy(true);
    paint();
    log("refine", "refining the part you selected, " + one.text.trim().length + " characters of it");
    const ask = newId();
    send({
      type: "refine_selection",
      requestId: ask,
      chatId: one.chatId != null ? one.chatId : lastChatId,
      messageId: one.messageId,
      picked: one.text,
      ahead: one.ahead,
      instruction: instructionFor(ask),
    });
  }

  function refineNow() {
    refineOne(lastMessageId);
  }

  // One message, by id. No id means the latest reply, which is what the backend
  // works out: it holds the messages and the panel only knows what it happened
  // to watch arrive.
  function refineOne(messageId: any, mine = false) {
    // One at a time. Two against the same reply means whichever finishes last
    // wins, and which one that is cannot be predicted.
    if (busy) {
      toast("A refine is already running. Stop it first, or wait for it to finish.", true, "warning");
      return;
    }
    const why = whyNot(mine);
    if (why) {
      toast(why, true, "warning");
      log("left", "nothing to refine: " + why.toLowerCase().replace(/\.$/, ""));
      return;
    }
    retryAt = 0;
    retryOf = 0;
    markBusy(true);
    paint();
    const ask = newId();
    send({
      type: "refine_now",
      requestId: ask,
      chatId: lastChatId,
      messageId: messageId,
      mine: mine,
      instruction: instructionFor(ask),
    });
  }

  // Your latest message. The backend finds it, the same way it finds the
  // latest reply, since it holds the messages.
  function refineMineNow() {
    refineOne(null, true);
  }

  // Word swaps, Cut filler or Fresh names, any of which can run on a message
  // by hand.
  // A swap counts only with a word to find in it, as the backend reads them.
  // With mine set, for your own messages, which Fresh names never changes.
  function cutsOn(mine = false): boolean {
    const usable = Array.isArray(cfg.swaps) && cfg.swaps.some((r: any) => r && String(r.find == null ? "" : r.find).trim());
    return (!!cfg.swapOn && usable) || !!cfg.fillerOn || (!mine && !!cfg.namesOn);
  }
  // Why the swaps by hand cannot run now, or "" when they can. The prompt
  // does not matter to them, since they write nothing of a model's own.
  function whyNoCuts(mine = false): string {
    if (!cfg.enabled) return "Auto Refine is switched off.";
    if (outsideAnyChat()) return "No chat is open. Open one and this comes back.";
    if (lastChatId == null) return "Waiting to be told which chat you are in.";
    if (chatIsOff(lastChatId)) return "Auto Refine is switched off in this chat.";
    if (!cutsOn(mine)) return mine ? "Word swaps and Cut filler are both switched off." : "Word swaps, Cut filler and Fresh names are all switched off.";
    return "";
  }
  // Word swaps, Cut filler and Fresh names on one message, with no refine. No id means
  // the latest reply, or with mine set your latest message, which the backend
  // finds.
  function swapOne(messageId: any, mine = false) {
    if (busy) {
      toast("A refine is already running. Stop it first, or wait for it to finish.", true, "warning");
      return;
    }
    const why = whyNoCuts(mine);
    if (why) {
      toast(why, true, "warning");
      log("left", "no word swaps or Cut filler: " + why.toLowerCase().replace(/\.$/, ""));
      return;
    }
    markBusy(true);
    paint();
    send({ type: "swap_now", requestId: newId(), chatId: lastChatId, messageId: messageId, mine: mine });
  }

  // Both, because neither covers the other. A drag ends with pointerup and never
  // fires selectionchange on some builds; selecting with shift and the arrow keys
  // fires selectionchange and no pointer event at all.
  //
  // A selection still being dragged is read at once for the bar, which
  // follows it, and settled after it stops changing for everything else (see
  // notePicked). A pointerup is the end of a drag with a mouse, so it is
  // settled at once.
  const PICK_SETTLE_MS = 450;
  let pickTimer: any = null;
  try {
    if (typeof document !== "undefined") {
      // Where the selection's two ends were at the last change. A redraw of
      // the panel or the message's buttons fires selectionchange with the
      // selection where it was. Treating that as a drag would start the
      // settle over again each time it finished.
      let lastEnds = "";
      const endsNow = (): string => {
        try {
          const sel = getSelection();
          if (!sel || !sel.rangeCount) return "";
          const r = sel.getRangeAt(0);
          return [sel.anchorOffset, sel.focusOffset, r.toString().length, r.startOffset, r.endOffset].join(":") +
            ":" + String((sel.anchorNode as any) && (sel.anchorNode as any).nodeValue).slice(0, 20) +
            ":" + String((sel.focusNode as any) && (sel.focusNode as any).nodeValue).slice(0, 20);
        } catch (_) {
          return "";
        }
      };
      // A release records where the ends are, so the selectionchange the
      // browser sends just after it, with nothing moved, is not read as the
      // start of another drag.
      const onUp = () => {
        if (pickTimer) clearTimeout(pickTimer);
        pickTimer = null;
        lastEnds = endsNow();
        notePicked();
      };
      const onChange = () => {
        const ends = endsNow();
        if (ends === lastEnds) return;
        lastEnds = ends;
        notePicked(false);
        if (pickTimer) clearTimeout(pickTimer);
        pickTimer = setTimeout(() => {
          pickTimer = null;
          notePicked(true);
          // Settled, so the bar stops letting touches through, whatever
          // notePicked found.
          syncSelBarSoon(true);
        }, PICK_SETTLE_MS);
      };
      document.addEventListener("pointerup", onUp, true);
      document.addEventListener("selectionchange", onChange);
      disposers.push(() => {
        try {
          document.removeEventListener("pointerup", onUp, true);
          document.removeEventListener("selectionchange", onChange);
        } catch (_) {}
        if (pickTimer) clearTimeout(pickTimer);
        pickTimer = null;
        pickedRun = null;
      });
    }
  } catch (_) {}

  // A reroll Auto Retry added with Several tries at once, or a new reply it
  // added after a turn that saved none. Either is written to the chat
  // directly, so Lumiverse raises no end event for it, and Auto Retry says so
  // in the page instead. The automatic pass then treats it like any reply
  // that ended. It is always handed over: the backend decides, as for any
  // reply that ended, whether it gets a refine, only the word swaps and Cut
  // filler, or nothing, and it clears the retry it was holding the chat for.
  try {
    if (typeof window !== "undefined") {
      const onReroll = (e: any) => {
        try {
          const d = e && e.detail;
          if (!d || !d.chatId || !d.messageId) return;
          if (cfg.enabled && (cfg.refineOn || cutsOn()) && refinesReplies() && !chatIsOff(d.chatId)) {
            markBusy(true);
            paint();
          }
          send({ type: "reroll_added", chatId: d.chatId, messageId: d.messageId, swipe: d.swipe });
        } catch (_) {}
      };
      window.addEventListener(REROLL_EVENT, onReroll);
      disposers.push(() => {
        try { window.removeEventListener(REROLL_EVENT, onReroll); } catch (_) {}
      });
      // Handed over whatever the settings say, since the backend only holds a
      // note of it, and the automatic pass asks its own settings.
      // A retry can be a continue of a reply that was cut off, which Auto
      // Retry 5.30.0 and later marks with continue. Handed on as it came.
      const onRetry = (type: string) => (e: any) => {
        try {
          const d = e && e.detail;
          if (d && d.chatId) send({ type: type, chatId: String(d.chatId), continue: d.continue === true });
        } catch (_) {}
      };
      const onRetrying = onRetry("retry_pending");
      const onRetryOff = onRetry("retry_off");
      const onJudging = onRetry("retry_judging");
      const onJudged = onRetry("retry_judged");
      window.addEventListener(RETRYING_EVENT, onRetrying);
      window.addEventListener(RETRY_OFF_EVENT, onRetryOff);
      window.addEventListener(JUDGING_EVENT, onJudging);
      window.addEventListener(JUDGED_EVENT, onJudged);
      disposers.push(() => {
        try { window.removeEventListener(RETRYING_EVENT, onRetrying); } catch (_) {}
        try { window.removeEventListener(RETRY_OFF_EVENT, onRetryOff); } catch (_) {}
        try { window.removeEventListener(JUDGING_EVENT, onJudging); } catch (_) {}
        try { window.removeEventListener(JUDGED_EVENT, onJudged); } catch (_) {}
      });
    }
  } catch (_) {}

  // ---- host events ----
  try {
    const offs = [
      ctx.events.on("CHAT_CHANGED", (p: any) => {
        if (!p) return;
        // A null id here is the build saying you walked out, which is worth
        // believing: it is the only event that reports it directly.
        if (!p.chatId) leftTheChat();
        else sawChat(p.chatId);
        paint();
      }),
      ctx.events.on("CHAT_SWITCHED", (p: any) => {
        if (!p || typeof p.chatId === "undefined") return;
        if (!p.chatId) leftTheChat();
        else sawChat(p.chatId);
        paint();
      }),
      ctx.events.on("CHARACTER_MESSAGE_RENDERED", (p: any) => {
        if (!p || elsewhere(p.chatId)) return;
        sawChat(p.chatId, p.messageId);
        messageLanded(p.messageId);
        paint();
      }),
      ctx.events.on("USER_MESSAGE_RENDERED", (p: any) => {
        if (!p || elsewhere(p.chatId)) return;
        sawChat(p.chatId);
        messageLanded(p.messageId);
        paint();
      }),
      ctx.events.on("GENERATION_ENDED", (p: any) => {
        if (!p) return;
        // An impersonation writes your side, and the automatic pass leaves it
        // alone, so it does not show as working on one. It is still in this
        // chat, but it is not a reply to take note of.
        const impersonation = String(p.generationType || "").toLowerCase() === "impersonate" || !!p.impersonateDraft;
        if (!elsewhere(p.chatId)) {
          sawChat(p.chatId, impersonation ? undefined : p.messageId);
          messageLanded(p.messageId);
        }
        if (cfg.enabled && cfg.refineOn && refinesReplies() && !p.error && !impersonation && !chatIsOff(p.chatId)) {
          markBusy(true);
          paint();
        }
      }),
    ];
    for (const o of offs) if (typeof o === "function") disposers.push(o);
  } catch (_) {
    log("problem", "could not listen for replies. Check that the generation permission is granted.");
  }

  // ---- backend messages ----
  // The function that takes a message from the backend, kept so a message
  // missed while the tab was in the background can be taken late.
  let takeMessage: ((msg: any) => void) | null = null;
  let runCheck = "";
  // Back from the background with a run still showing. A phone pauses a tab
  // there, and the message that ended the run can be lost on the way, which
  // left the status at thinking until the wait ran out. The backend is asked
  // whether anything is still running, and for the messages that ended a run
  // lately.
  function checkRun() {
    if (!busy || (runCheck && Date.now() - checkAskedAt < CHECK_WAIT_MS)) return;
    runCheck = newId();
    checkAskedAt = Date.now();
    send({ type: "run_check", requestId: runCheck });
  }
  function caughtUp(msg: any) {
    if (msg.requestId !== runCheck) return;
    runCheck = "";
    if (!busy) return;
    // Only messages sent since this run started. The two clocks can differ,
    // so the age is worked out on the backend's clock.
    const since = Date.now() - runStartedAt + 2000;
    const ended = Array.isArray(msg.ended) ? msg.ended : [];
    for (const e of ended) {
      if (!busy) break;
      if (!e || !e.msg || Number(msg.now) - Number(e.at) > since) continue;
      if (e.msg.endMark && endsTaken.indexOf(String(e.msg.endMark)) >= 0) continue;
      log("refine", "took a message that did not reach the panel when it was sent");
      try {
        if (takeMessage) takeMessage(e.msg);
      } catch (_) {}
    }
    // Nothing is running and nothing ended it: it is not coming back.
    if (busy && !msg.running) giveUpWaiting();
    // Still running: the backend is there, which counts as hearing from it.
    else if (busy) {
      awayInRun = awayInRun && lookingAway();
      armDeadman(0, false, true);
    }
  }
  // The marks of the messages that ended a run, so one taken when it came is
  // not taken again from a run check.
  const endsTaken: string[] = [];

  try {
    if (ctx && typeof ctx.onBackendMessage === "function") {
      const off = ctx.onBackendMessage((takeMessage = (msg: any) => {
        try {
          if (!msg) return;
          if (msg.endMark) {
            const mark = String(msg.endMark);
            if (endsTaken.indexOf(mark) >= 0) return;
            endsTaken.push(mark);
            if (endsTaken.length > 50) endsTaken.shift();
          }
          if (msg.type === "run_check") {
            caughtUp(msg);
            return;
          }
          if (msg.type === "landing") {
            landing(msg.messageId, msg.mark, msg.at, msg.end);
            return;
          }
          if (msg.type === "close_drawer") {
            closeAnswered(msg);
            return;
          }
          if (msg.type === "message_roles") {
            takeRoles(msg);
            // A selection made before the answer came has a bar to show now.
            syncSelBarSoon();
            return;
          }
          if (msg.type === "backend_ready") {
            armBackend();
            // An ask sent before the backend was listening is never answered.
            // Without asking again, the panel would run on this browser's copy
            // for the whole visit, and its next save would write that copy over
            // the account's.
            if (accountAsk || unread.settings) loadFromAccount();
            if (presetAsk || unread.presets) loadPresetsFromAccount();
            if (setupAsk || unread["model setups"]) loadSetupsFromAccount();
            if (stateAsk || unread["chats switched off"]) loadStateFromAccount();
            askPermissions();
            askBackendVersion();
            reaskRoles();
            send({ type: "list_connections", requestId: newId() });
            send({ type: "list_decision_connections", requestId: newId() });
            return;
          }
          // What the second model found went into the request. A real request
          // is not shown anywhere, so this line is how somebody can tell it was
          // sent.
          if (msg.type === "instruction_sent") {
            log("refine", "your instruction for this refine went to the refine model: " + Math.max(0, Number(msg.chars) || 0) + " characters", true);
            return;
          }
          // What the edits in an answer came to. Each edit that could not be
          // made gets its own line, so a rewrite saved without one of them
          // says so.
          if (msg.type === "edits_made") {
            const sent = Math.max(0, Number(msg.sent) || 0);
            const made = Math.max(0, Number(msg.made) || 0);
            const failed = Array.isArray(msg.failed) ? msg.failed.slice(0, 12).map((x: any) => String(x == null ? "" : x).slice(0, 200)) : [];
            log("refine",
              "the model sent " + sent + (sent === 1 ? " edit" : " edits") + ", and " +
                (made === sent ? (sent === 1 ? "it was made" : "all were made") : made + " of them " + (made === 1 ? "was" : "were") + " made"),
              made === sent,
            );
            for (const f of failed) log("problem", f);
            return;
          }
          if (msg.type === "reply_thinking_sent") {
            const tokens = Math.max(0, Number(msg.tokens) || 0);
            const of = Math.max(0, Number(msg.of) || 0);
            log("refine",
              of > tokens
                ? "the reply's thinking went to the refine model: the last " + tokens + " tokens of " + of
                : "the reply's thinking went to the refine model: " + tokens + " tokens",
              true,
            );
            return;
          }
          if (msg.type === "jev_found_sent") {
            const n = Math.max(0, Number(msg.count) || 0);
            const checks = n + (n === 1 ? " check" : " checks");
            log("found",
              msg.after
                ? "what " + whoName() + " found in the rewrite went to the second refine: " + checks
                : "what " + whoName() + " found went to the refine model: " + checks,
              true,
            );
            return;
          }
          // The backend is still waiting or working on a refine. The panel's
          // give-up timer starts again, so it only gives up on a backend that
          // has gone quiet.
          if (msg.type === "refine_working") {
            if (busy) armDeadman(0, false, true);
            if (sweep) armSweepWatch();
            return;
          }
          // The refine connection refused, sent nothing or was cut off, and
          // the other connection is being asked. Done says it has answered.
          if (msg.type === "refine_backup") {
            if (msg.done) {
              onBackup = false;
              tickLive();
              return;
            }
            onBackup = true;
            log("refine", "the answer failed (" + String(msg.why || "no reason given") + "), so the other connection was asked");
            tickLive();
            return;
          }
          // A second refine after the second model read the rewrite, turned
          // down by a check. The first rewrite is what gets saved, and the Log
          // says why.
          if (msg.type === "refine_again_dropped") {
            log("recheck", "the second refine was not used (" + String(msg.why || "no reason given") + "), so the first rewrite is kept", true);
            return;
          }
          // The second model's answer on one reply, for the Log. Each check
          // with its percentage, so a reply left alone can be read back and the
          // line moved if it is letting too much through or too little.
          if (msg.type === "judge_said") {
            const list = Array.isArray(msg.scores) ? msg.scores : [];
            jevLast = {
              at: Date.now(),
              refine: !!msg.refine,
              failed: !!msg.failed,
              why: String(msg.why || ""),
              scores: list.slice(0, 30).map((x: any) => ({
                check: String(x.check || "").replace(/`/g, "").slice(0, 300),
                pct: Math.max(0, Math.min(100, Math.round(Number(x.pct) || 0))),
              })),
              over: Number(msg.over) || 50,
              model: String(msg.model || "").slice(0, 60),
              cost: Number(msg.cost) > 0 ? Number(msg.cost) : 0,
              after: !!msg.after,
            };
            if (msg.after) {
              jevTally.rechecked++;
              if (!msg.failed && msg.refine) jevTally.again++;
            } else {
              jevTally.read++;
              if (msg.failed) jevTally.failed++;
              else if (!msg.refine) jevTally.spared++;
            }
            jevTally.cost += jevLast.cost;
            const each = list
              .map((x: any) => String(x.check || "").replace(/`/g, "") + " " + Number(x.pct) + "%")
              .join("; ");
            const cost = Number(msg.cost) > 0 ? ", cost " + Number(msg.cost).toFixed(6) : "";
            const by = msg.model ? " (" + String(msg.model).slice(0, 60) + ")" : "";
            if (msg.after) {
              if (msg.failed)
                log("recheck", WhoName() + " could not read the rewrite (" + String(msg.why || "no reason given") + "), so the rewrite is kept", true);
              else if (msg.refine) log("recheck", WhoName() + by + " read the rewrite and a check still reached the line, so it is refined once more: " + each + cost, true);
              else log("recheck", WhoName() + by + " read the rewrite and found nothing more: " + each + cost, true);
              return;
            }
            if (msg.failed)
              log("judge", WhoName() + " could not decide (" + String(msg.why || "no reason given") + "), so the reply is refined anyway", true);
            else if (msg.refine) log("judge", WhoName() + by + " says refine: " + each + cost, true);
            else log("judge", WhoName() + by + " says leave it: " + each + cost, true);
            return;
          }
          if (msg.type === "decision_connections") {
            const list = Array.isArray(msg.list) ? msg.list : [];
            const next = {
              list: list.map((c: any) => ({
                id: String(c && c.id),
                name: String((c && c.name) || ""),
                provider: String((c && c.provider) || ""),
                model: String((c && c.model) || ""),
                isDefault: !!(c && c.isDefault),
                hasKey: !!(c && c.hasKey),
              })),
              state: ["ok", "old", "refused", "failed"].indexOf(String(msg.state)) >= 0 ? String(msg.state) : "failed",
              why: String(msg.why || ""),
            };
            const same = JSON.stringify(next) === JSON.stringify(decisions);
            const was = rowsShowing();
            decisions = next;
            if (!same) paint(was);
            return;
          }
          if (msg.type === "jev_tested") {
            if (msg.requestId && msg.requestId !== jevAsk) return;
            const pct = msg.pct == null ? NaN : Number(msg.pct);
            jevLast = {
              at: Date.now(),
              refine: false,
              failed: !msg.ok,
              why: String(msg.why || "no reason given"),
              scores: Number.isFinite(pct)
                ? [{ check: String(msg.check || "").replace(/`/g, "").slice(0, 300), pct: Math.max(0, Math.min(100, Math.round(pct))) }]
                : [],
              over: Number(msg.over) || 50,
              model: String(msg.model || "").slice(0, 60),
              cost: Number(msg.cost) > 0 ? Number(msg.cost) : 0,
              test: { through: (() => { const c = decisionInUse(); return c ? c.name || c.model : ""; })() },
            };
            jevSaid = msg.ok
              ? WhoName() + (msg.model ? " (" + String(msg.model).slice(0, 60) + ")" : "") +
                " answered. The Decision connection works. The Log tab shows the test under What " + whoName() + " decided."
              : WhoName() + " did not answer: " + String(msg.why || "no reason given") + ".";
            sayLine("jev", jevSaid, false, () => (jevSaid = ""));
            log("judge", msg.ok ? WhoName() + " answered a test question" : "The test of " + whoName() + " failed: " + String(msg.why || ""), true);
            // A notification as well, so the answer is seen without looking
            // for it on the panel: green with the model and the time when the
            // key works, red with the reason when it does not.
            const took = jevTestAt ? Date.now() - jevTestAt : 0;
            jevTestDone();
            toast(
              msg.ok
                ? WhoName() + (msg.model ? " (" + String(msg.model).slice(0, 60) + ")" : "") +
                    " answered" + (took ? " in " + took + " ms" : "") + ". The Decision connection works."
                : WhoName() + " did not answer: " + String(msg.why || "no reason given") + ".",
              true,
              msg.ok ? "success" : "error",
            );
            // A new result is shown at once, whatever is leaving.
            paintNow();
            return;
          }
          if (msg.type === "backend_version") {
            const said = typeof msg.version === "string" ? msg.version : "";
            // Logged only on a change, since this arrives on every panel load
            // and on every backend restart, and a line saying the halves agree
            // is one the reader has no use for.
            if (said && said !== backendVersion && said !== VERSION)
              log("problem", "the backend is running " + said + ", this panel is " + VERSION);
            backendVersion = said;
            return;
          }
          // Progress from the backend. A model that streams reports as it
          // goes; one that does not says asking and then checking, which is
          // still two states rather than one long silence.
          if (msg.type === "refine_progress") {
            // First, because this is what starts a run, and what starts a run
            // clears the counter and the working left over from the last one.
            // Reading them first meant the first progress message of a refine
            // wrote its working down and then wiped it a line later, so the
            // Log only ever kept what the second one carried.
            markBusy(true, msg.stage);
            // A backend reporting its progress is a backend that is answering,
            // which is the whole question the ack watchdog asks. It has to be
            // said here as well as on the ack, because markBusy arms the
            // watchdog whenever it turns busy on, and this is the line that
            // turns it on for a refine the panel did not start itself, which
            // is the draft in the input box. Its ack arrives and is cleared
            // before there is anything to clear, so without this the watchdog
            // armed here has nothing left to answer it, and fires five seconds
            // later calling a refine that is running perfectly well a backend
            // that is not installed.
            clearAck();
            if (msg.stage === "writing" && typeof msg.chars === "number") streamed = msg.chars;
            if (msg.stage === "asking" || msg.stage === "thinking") manyAtOnce = Math.max(0, Number(msg.atOnce) || 0);
            // Time spent waiting its turn is not time the backend has gone
            // missing for, so each of these gives the give-up timer more room.
            if (msg.stage === "queued") armDeadman(Number(msg.waitMs) || 8000);
            // A new call to the refine model has the whole wait again in the
            // backend, so the countdown and the give-up timer start again too.
            // The second model has its own shorter limit, and is given room
            // for it.
            if (msg.stage === "asking" || msg.stage === "thinking") {
              callFrom = Date.now();
              callWait = Number.isFinite(Number(msg.waitSecs)) && msg.waitSecs !== null && msg.waitSecs !== "" ? Number(msg.waitSecs) : null;
              armDeadman(0, true);
              if (sweep) armSweepWatch();
              // The backend gave this call longer than the wait, and says why.
              // Said once for each reason in a run, since every new call to
              // the same model would say it again.
              const why = typeof msg.waitWhy === "string" ? msg.waitWhy.trim() : "";
              if (why && why !== waitWhySaid) {
                waitWhySaid = why;
                log("refine", why);
              }
            }
            if (msg.stage === "judging" || msg.stage === "rechecking") armDeadman(JUDGE_ROOM_MS, true);
            // The working, as it is written. Empty on a prompt that does not
            // ask for any, which is most of them, and then nothing opens.
            // The working as it is written, already cut out of its tags by the
            // backend, kept for the Log rather than put on the page. A card of
            // its own would have to be handed over to the card saying what the
            // refine did, and a hand-over between two cards reads as a second
            // one popping up. The Log holds it at whatever pace suits.
            if (typeof msg.notes === "string" && msg.notes.trim()) liveNotes = msg.notes;
            if (msg.stage === "retrying") {
              retryAt = Number(msg.attempt) || 0;
              retryOf = Number(msg.of) || 0;
              log("refine",
                "an answer failed a check, asking again" +
                  (typeof msg.note === "string" && msg.note ? ", with the note " + msg.note : ""),
              );
            }
            if (msg.stage === "waiting") {
              const ms = Number(msg.waitMs) || 0;
              waitUntil = Date.now() + ms;
              waitAt = Number(msg.attempt) || 0;
              waitOf = Number(msg.of) || 0;
              waitGap = !!msg.gap;
              // The wait is the backend doing as it was told, so the panel's
              // own giving-up timer has to make room for it. Without this a
              // two-minute wait on a free tier fired the deadman and the panel
              // reported a refine that never came back while it was sitting
              // there waiting on purpose.
              armDeadman(ms);
              log("refine",
                waitGap
                  ? "a reply landed inside the gap between refines, waiting " + Math.round(ms / 1000) + "s"
                  : "the provider would not take the call, waiting " +
                      Math.round(ms / 1000) +
                      "s before trying again",
              );
            }
            // Written again now everything this message carried has been read.
            // markBusy above writes the line as its last act, which is before
            // the count, the working and the try number have been taken off the
            // message, so the line showed the numbers from the message before
            // this one until the clock came round four hundred milliseconds
            // later. On a model that reports once rather than streaming, that
            // was the whole of what the reader saw.
            tickLive();
            return;
          }
          if (msg.type === "permissions") {
            if (permsAsk && msg.requestId !== permsAsk) return;
            permsAsk = null;
            granted = msg.known && Array.isArray(msg.granted) ? msg.granted.map(String) : null;
            paint();
            return;
          }
          if (msg.type === "permissions_changed") {
            // A grant given or taken away while the page is open. Nothing
            // restarts, so the panel asks again rather than going stale.
            askPermissions();
            return;
          }
          if (msg.type === "active_chat") {
            // An answer for a question asked before the last chat change is
            // about a chat nobody is looking at any more.
            if (chatAsk && msg.requestId !== chatAsk) return;
            chatAsk = null;
            const shapeWas = chatShape();
            if (msg.resolved && !msg.chatId) {
              // It could look, and there is nothing open. The home screen, or a
              // character page with no chat started yet.
              //
              // Only the question of where you are takes that answer. Asked
              // who is in a chat we were already told about, "nothing is open"
              // is about the server's idea of the active chat and not about
              // that one, and believing it was what put the panel back on "No
              // chat open" the instant a character was tapped: on Lumiverse
              // that is the move that creates a chat, and a chat made a moment
              // ago is not the active one yet.
              if (chatAskWhy === "where") leftTheChat();
              return;
            }
            if (msg.chatId) {
              // An id read out of the address is not a chat until the backend
              // has found one under it. Without this, an address that happens
              // to carry something id-shaped in the remembered place would put
              // the panel in a chat that does not exist, which is worse than
              // the fault this is here to fix.
              if (chatAskWhy === "guess" && !msg.found) return;
              // The one stale answer worth dropping: the chat you just walked
              // out of, which the backend goes on naming while you stand on the
              // home screen. Anything else is taken, because a chat opened by
              // tapping a character can be named here a moment before its id
              // reaches the address bar, and refusing that answer was half of
              // why the panel sat there saying no chat was open.
              if (
                urlNamesChats &&
                leftBehind != null &&
                String(msg.chatId) === String(leftBehind) &&
                !urlHolds(msg.chatId)
              )
                return;
              // The same answer with nothing walked out of yet, which is where
              // the panel stands the moment it is set up: the extension being
              // updated rebuilds it in place, and it comes back knowing
              // nothing. Asked which chat is open, the backend answers with the
              // account's most recent one, and on the home screen that is the
              // chat you left before the update. leftBehind is empty, so the
              // check above has nothing to recognize it by, and the panel came
              // back saying it was ready to refine in a chat nobody was in.
              //
              // The address settles it on any build whose addresses name chats.
              // One that names none has only the backend to go on and cannot
              // tell the two apart; the asking below is what it has instead.
              if (chatAskWhy === "where" && urlSlot != null && !addressHas(msg.chatId)) {
                if (idInUrl() == null) leftTheChat();
                return;
              }
              sawChat(msg.chatId);
              character = msg.character ? String(msg.character) : null;
              // A chat with a card whose name did not come back is a chat the
              // characters permission was refused for, which is worth telling
              // apart from a chat that has no card.
              nameWithheld = !!msg.hasCharacter && !msg.character;
              // Only an answer from a backend that could actually look counts.
              // One from a backend that could not is not evidence of no card,
              // and treating it as such would call every chat temporary for the
              // rest of the page.
              if (msg.resolved) {
                if (msg.hasCharacter) cardless.delete(String(msg.chatId));
                else cardless.add(String(msg.chatId));
              }
            }
            // Only when the answer said something the panel is showing.
            if (chatShape() !== shapeWas) paint();
            return;
          }
          if (msg.type === "connections") {
            const list = Array.isArray(msg.list) ? msg.list : [];
            let same = list.length === connections.length;
            if (same)
              for (let i = 0; i < list.length; i++)
                if (JSON.stringify(list[i]) !== JSON.stringify(connections[i])) {
                  same = false;
                  break;
                }
            connections = list;
            if (!same) paint();
            return;
          }
          if (msg.type === "refined") {
            // A snip and a swap call no model, so they are not a refine for
            // the counts or the running state.
            const wasSwap = msg.kind === "swap";
            const wasSnip = msg.kind === "snip" || wasSwap;
            const swapSaid = Array.isArray(msg.swapped) ? msg.swapped.map((x: any) => String(x)).join("; ") : "";
            // Cut filler's cuts, of a whole sentence or of its end. Each one
            // ends the same way in the list of what changed.
            const filled = Array.isArray(msg.swapped) ? msg.swapped.filter((x: any) => / as filler, \d+% sure$/.test(String(x))).length : 0;
            // What made it and whose message it was, for the card, the
            // notification and the Log.
            const what: Wrote = readWrote(msg.what) || {
              kind: wasSwap ? "swap" : msg.kind === "snip" ? "snip" : "refine",
              mine: false,
              words: 0,
              cuts: filled,
            };
            const whose = what.mine ? "your message" : "a reply";
            if (!wasSnip) {
              announced = { key: String(msg.chatId) + ":" + String(msg.messageId), at: Date.now() };
              markBusy(false);
              keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
              tally.saved++;
              lastRun = { ms: lastRunMs, ok: true, why: "" };
            }
            // A refine is usually in the chat the reader is in, so this is
            // taken as the chat when nothing else has said so yet, or the
            // panel would hold a refine it could not show anybody. Not while
            // the address shows no chat: then the refine finished somewhere
            // else, such as another tab.
            if (msg.chatId != null && lastChatId == null && !elsewhere(msg.chatId)) lastChatId = msg.chatId;
            if (msg.chatId != null && msg.canUndo)
              {
                const k = undoKey(msg.chatId, msg.messageId);
                undoable.delete(k);
                undoable.set(k, {
                  chatId: msg.chatId,
                  messageId: msg.messageId,
                  before: String(msg.before || ""),
                  after: String(msg.after || ""),
                  at: Date.now(),
                  held: String(msg.held || ""),
                  what: what,
                });
                while (undoable.size > UNDO_MAX)
                  undoable.delete(undoable.keys().next().value as string);
                // Newest last in the map, so the first ones met for this chat
                // are its oldest.
                const here: string[] = [];
                undoable.forEach((v, key) => {
                  if (String(v.chatId) === String(msg.chatId)) here.push(key);
                });
                for (let i = 0; i < here.length - UNDO_PER_CHAT; i++) undoable.delete(here[i]);
                // Word swaps on their own come with every reply that has one,
                // so they are not brought up on a card. Put it back and what
                // changed are on the tab. Cut filler can take out whole
                // sentences, so a write with a filler cut in it has the card.
                if (!wasSwap || what.cuts > 0) showPop(undoable.get(k) as Undo);
              }
            // The badge is the point of the tab being closable: something
            // happened to your writing and you can see that without opening it.
            setBadge(String(undoHere().length || 1));
            if (wasSwap) {
              // Cut filler asks the Decision model, so the line only says no
              // model was called when there are no filler cuts in it.
              const cuts = what.cuts;
              const words = what.words;
              log(
                "refine",
                (cuts
                  ? words
                    ? "cut filler with the Decision model and swapped words in " + whose + ": "
                    : "cut filler from " + whose + " with the Decision model: "
                  : "swapped words in " + whose + ", with no model call: ") + (swapSaid || "nothing"),
                true,
              );
              // Cut filler can take out whole sentences, so it is said the
              // same way a refine is. Word swaps alone come with every reply
              // and are not.
              if (cuts && !sweep) toast(wroteSays(what));
            } else if (wasSnip) {
              const gone = String(msg.before || "").length - String(msg.after || "").length;
              // Said each time, because a snip sits among buttons that do call
              // the model, and nothing else on screen says this one does not.
              log("refine", "took " + (gone > 0 ? gone : 0) + " characters out of " + whose + ", with no model call", true);
              toast("Taken out. No model was asked, so it cost nothing. Put it back is on the card.");
            } else {
              // The Log line would paint the panel at once. The paint after
              // the frame, below, covers it, so the card is drawn first.
              logPaintedAt = Date.now();
              log(
                "refine",
                "refined " + whose + " in " + (lastRunMs / 1000).toFixed(1) + "s" + (swapSaid ? ", and swapped " + swapSaid : ""),
                true,
              );
              // Not for each reply of a run through the chat, which says how it
              // went once when it ends. One per reply would be a notification
              // for every reply, and Lumiverse drops all but five in ten seconds.
              if (!sweep) toast(wroteSays(what));
            }
            // The write went in beside the reply rather than over it, so the
            // reply on screen may still be the one it was written beside.
            if (!wasSnip && msg.swiped)
              showSwipe(msg.messageId, String(msg.before || ""), String(msg.after || ""));
            ping();
            paintAfterFrame();
            return;
          }
          if (msg.type === "loaded_settings") {
            tookAccountSettings(msg);
            return;
          }
          if (msg.type === "loaded_presets") {
            tookAccountPresets(msg);
            return;
          }
          if (msg.type === "loaded_setups") {
            tookAccountSetups(msg);
            return;
          }
          if (msg.type === "loaded_state") {
            tookAccountState(msg);
            return;
          }
          // Word swaps that could not be made or kept. Nothing else on screen
          // says so.
          if (msg.type === "swap_trouble") {
            const why = String(msg.why || "your word swaps ran into a problem");
            log("problem", why);
            toast(why.charAt(0).toUpperCase() + why.slice(1) + ".", true, "warning");
            return;
          }
          if (msg.type === "account_save_failed") {
            // Settings that look saved and are not is the worst shape this can
            // take, so it is said plainly rather than only logged.
            const what = String(msg.what || "settings");
            log("problem", "your " + what + " could not be saved to your account. They are still saved in this browser.");
            toast("Could not save your " + what + " to your account. They are saved in this browser only.", true, "error");
            paint();
            return;
          }
          if (msg.type === "snip_result") {
            snipDone();
            // The selection is not cleared from here. What is selected on the
            // page is the only thing that decides whether those two buttons are
            // up, and the host redrawing the message it came out of is what
            // ends it. Clearing it here as well would be undone by the next
            // selectionchange while the old text is still on screen.

            // The write itself arrives as "refined" with kind snip, which is
            // what registers the way back. This only has to report a refusal
            // and let the panel go again.
            if (!msg.ok) {
              const why = String(msg.why || "it could not be taken out");
              log("left", "nothing taken out: " + why);
              toast(why.charAt(0).toUpperCase() + why.slice(1), true, "warning");
            }
            paint();
            return;
          }
          if (msg.type === "refine_ack") {
            // The backend is there. From here on the deadman is the one
            // watching, because how long the model takes is its business.
            clearAck();
            return;
          }
          if (msg.type === "refine_stopped") {
            // Nothing was running, so nothing is claimed. The busy flag is
            // cleared regardless: if the panel thought something was running
            // and the backend says otherwise, the panel is the one that is
            // wrong, and leaving it spinning is the worse half of that.
            if (!msg.stopped) log("refine", "there was nothing running to stop");
            markBusy(false);
                  // Half-written working for a refine that will not finish. The Log
            // keeps what the last finished one worked out, untouched.
            liveNotes = "";
            paint();
            return;
          }
          if (msg.type === "shield_bad") {
            const was = shieldBad.join("\n");
            shieldBad = Array.isArray(msg.patterns) ? msg.patterns.map(String).slice(0, 10) : [];
            if (shieldBad.join("\n") === was) return;
            if (shieldBad.length) log("problem", "some shield patterns could not be read");
            paint();
            return;
          }
          if (msg.type === "history_bad") {
            const was = historyBad.join("\n");
            historyBad = Array.isArray(msg.patterns) ? msg.patterns.map(String).slice(0, 10) : [];
            if (historyBad.join("\n") === was) return;
            if (historyBad.length) log("problem", "some patterns in Leave out of the chat history could not be read");
            paint();
            return;
          }
          if (msg.type === "refine_steps") {
            // Only the last chain is kept. Two chains back is not a thing
            // anybody is comparing, and holding every one of them would grow
            // without a ceiling on a run through a long chat.
            const got = Array.isArray(msg.steps) ? msg.steps : [];
            lastSteps = got
              .map((one: any) => ({
                name: String((one && one.name) || ""),
                setup: String((one && one.setup) || ""),
                before: String((one && one.before) || ""),
                after: String((one && one.after) || ""),
              }))
              .filter((one: any) => one.name);
            paint();
            return;
          }
          if (msg.type === "refine_used") {
            // Counted after the answer landed, so this arrives a moment behind
            // the refine itself and simply replaces the figure on the Log tab.
            const sent = Number(msg.sent);
            const back = Number(msg.back);
            const cost = Number(msg.cost);
            if (Number.isFinite(sent) && Number.isFinite(back))
              lastUsed = { sent: sent, back: back, counted: !!msg.counted, cost: Number.isFinite(cost) ? cost : null };
            paint();
            return;
          }
          if (msg.type === "refine_notes") {
            // The whole of it, from the backend, rather than the tail the
            // stream was trimmed to. This lands just after the refine did, so
            // it replaces what was kept a moment ago rather than waiting for
            // the next one.
            tookNotes(msg);
            keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
            paint();
            return;
          }
          if (msg.type === "refine_stood_down") {
            // The pass looked at a reply and decided it was not its turn.
            // Nothing reached a model, so nothing is counted and nothing pops
            // up: the panel's spinner goes out and a line says why.
            //
            // This is what the spinner is waiting on. It goes on the moment a
            // reply lands rather than when this side answers, so every way the
            // backend can decide against a refine has to come back here.
            //
            // Only when the panel said a refine was coming. With the automatic
            // pass off it never did, so there is nothing to explain: a line on
            // every reply saying it was left alone read as the extension having
            // tried, and turning the spinner off here stopped the one for a
            // refine started by hand that was still running.
            if (!(cfg.enabled && cfg.refineOn && !chatIsOff(msg.chatId))) return;
            markBusy(false);
            lastRun = { ms: lastRunMs, ok: false, why: String(msg.why || "") };
            log("left", "left a reply alone: " + String(msg.why || "no reason given"));
            paint();
            return;
          }
          if (msg.type === "refine_skipped") {
            markBusy(false);
            const why = String(msg.why || "no reason given");
            tookNotes(msg);
            keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: false, why: why });
            // An answer that came back word for word the same is the prompt
            // being followed, not a refusal, so it is said plainly and left out
            // of the count of the ones that were turned down.
            if (!msg.same) {
              tally.dropped++;
              countDrop(why);
            }
            lastRun = { ms: lastRunMs, ok: false, why: why };
            log("left", msg.same ? "left a reply as it was: " + why : "left a reply alone: " + why);
            paint();
            return;
          }
          if (msg.type === "refine_result") {
            markBusy(false);
            // The instruction was used once the refine is saved or waits for
            // a yes, so the box empties. A refine that failed keeps it, to
            // press again.
            if (instructionAsk && msg.requestId === instructionAsk) {
              if (msg.ok || msg.waiting) instruction = "";
              instructionAsk = "";
            }
                  previewBusy = false;
            // A refine you asked for by hand ends here, and its working is
            // finished with it whichever way it went.
            tookNotes(msg);
            keepNotes({
              chatId: msg.chatId,
              messageId: msg.messageId,
              ok: !!msg.ok,
              why: String(msg.why || ""),
            });
            if (msg.ok) {
              lastRun = { ms: lastRunMs, ok: true, why: "" };
              // A saved refine is said once. The save itself already wrote the
              // Log line for this reply a moment ago, and the notification too
              // when notifications are on. With them off, the card and the
              // panel show the refine, so nothing more is sent. Both are still
              // said when the save was not heard, since then nothing on screen
              // shows it.
              const key = String(msg.chatId) + ":" + String(msg.messageId);
              if (!(announced && announced.key === key && Date.now() - announced.at < 10000)) {
                log("refine", "refined a reply on request in " + (lastRunMs / 1000).toFixed(1) + "s", true);
                toast("Reply refined.", true, "success");
              }
            } else {
              const why = String(msg.why || "no reason given");
              // Nothing was sent, so nothing is counted as turned down. It is
              // still said out loud: this one was asked for by hand, and a
              // button that does nothing without a word is the complaint.
              if (!msg.same && !msg.stood) {
                tally.dropped++;
                countDrop(why);
              }
              lastRun = { ms: lastRunMs, ok: false, why: why };
              log(msg.same ? "left" : "problem", msg.same ? "left a reply as it was: " + why : "could not refine: " + why);
              toast(msg.same ? "Left as it was: " + why : "Not refined: " + why, true, msg.same ? "info" : "warning");
            }
            paint();
            return;
          }
          if (msg.type === "swap_result") {
            markBusy(false);
            // A write that went through shows in the chat, and a cut by Cut
            // filler brings up its card, so only the other endings are said.
            if (msg.ok) log("refine", "made word swaps and Cut filler on request", true);
            else if (msg.waiting) log("refine", "word swaps and Cut filler are waiting for your yes");
            else {
              const why = String(msg.why || "no reason given");
              log(msg.same ? "left" : "problem", "word swaps and Cut filler by hand: " + why);
              toast((msg.same ? "Left as it was: " : "Nothing changed: ") + why, true, msg.same ? "info" : "warning");
            }
            paint();
            return;
          }
          if (msg.type === "try_result" && !msg.requestId) {
            // Same: an answer from the net rather than from the handler.
            markBusy(false);
            inputWaiting = null;
            paint();
            return;
          }
          if (msg.type === "try_result") {
            // The run is over. Nothing else clears this for a draft: the
            // endings that do belong to a refine of a saved reply, so without
            // this the widget would turn on and keep turning until the deadman
            // timer came due a minute and a half later.
            markBusy(false);
            if (inputWaiting === msg.requestId) {
              inputWaiting = null;
              // The box empties once the draft came back rewritten, the same
              // as for a refine of a message.
              if (instructionAsk && msg.requestId === instructionAsk) {
                if (msg.ok) instruction = "";
                instructionAsk = "";
              }
              const node = inputNode || composer();
              inputNode = null;
              // The working, kept the same way a reply's is. The backend sends
              // it on this message as well as on the progress messages, and
              // without keeping it here a draft refine is the one kind whose
              // working reaches the panel and never reaches the Log. Kept
              // whether the rewrite was saved or not, since the
              // working is most worth reading on the one that was refused.
              tookNotes(msg);
              keepNotes({ chatId: lastChatId, ok: !!msg.ok, why: String(msg.why || ""), mine: true });
              if (!msg.ok) {
                const why = String(msg.why || "no reason given");
                if (!msg.same) countDrop(why);
                log("left", msg.same ? "left your draft as it was: " + why : "did not touch your draft: " + why);
                toast(
                  msg.same ? "Left your draft as it was: " + why : "Left your draft alone: " + why,
                  true,
                  msg.same ? "info" : "warning",
                );
              } else if (!node) {
                log("problem", "the input box went away before the refine came back");
                toast("The input box went away before it came back.", true, "warning");
              } else if (setComposer(node, String(msg.after || ""))) {
                log("refine", "refined what you were typing", true);
                toast("Your draft was refined.");
                lastDraft = {
                  before: inputBefore,
                  after: String(msg.after || ""),
                  at: Date.now(),
                  node: node,
                };
                watchDraft(node);
                showDraftPop(inputBefore, String(msg.after || ""));
                ping();
              } else {
                log("problem", "could not write to the input box");
                toast("Could not write to the input box.", true, "error");
              }
              paint();
              return;
            }
            return;
          }
          // The refines the backend still holds, after a reload or a backend
          // restart. Each one already here stays as it is. The rest join in
          // order, kept to the same limits, with no card and no toast: they
          // are what was already there before the page went away.
          if (msg.type === "undoable_list") {
            const list = Array.isArray(msg.list) ? msg.list : [];
            let added = 0;
            const all: Undo[] = [];
            undoable.forEach((v) => all.push(v));
            for (const one of list) {
              if (!one || one.chatId == null || one.messageId == null) continue;
              if (undoable.has(undoKey(one.chatId, one.messageId))) continue;
              all.push({
                chatId: one.chatId,
                messageId: one.messageId,
                before: String(one.before == null ? "" : one.before),
                after: String(one.after == null ? "" : one.after),
                at: Number(one.at) || 0,
                held: String(one.held == null ? "" : one.held),
                what: readWrote(one.what),
              });
              added++;
            }
            if (!added) return;
            all.sort((a, b) => a.at - b.at);
            undoable.clear();
            for (const one of all) undoable.set(undoKey(one.chatId, one.messageId), one);
            while (undoable.size > UNDO_MAX) undoable.delete(undoable.keys().next().value as string);
            const perChat = new Map<string, string[]>();
            undoable.forEach((v, k) => {
              const c = String(v.chatId);
              if (!perChat.has(c)) perChat.set(c, []);
              (perChat.get(c) as string[]).push(k);
            });
            perChat.forEach((keys) => {
              for (let i = 0; i < keys.length - UNDO_PER_CHAT; i++) undoable.delete(keys[i]);
            });
            if (undoHere().length) setBadge(String(undoHere().length));
            paint();
            return;
          }
          if (msg.type === "undo_part_result") {
            const about = msg.messageId != null ? { chatId: msg.chatId, messageId: msg.messageId } : null;
            if (!about) return;
            const k = undoKey(about.chatId, about.messageId);
            partAsked.delete(k);
            const one = undoable.get(k);
            if (msg.ok && one && typeof msg.after === "string") {
              one.after = msg.after;
              log("answer", "put one change back and kept the rest of the refine", true);
              // The card on the page is filled in again where it is.
              if (popKey === k) {
                popKey = "";
                showPop(one, true);
              }
              paint();
              return;
            }
            const why = String(msg.why || "no reason given");
            log("problem", "could not put that change back: " + why);
            if (msg.gone) {
              leaveThen(onTab('[data-arf-undo-row="' + k + '"]'));
              undoable.delete(k);
              if (popKey === k) dropPop();
              if (!undoHere().length) setBadge(null);
              toast("That reply has moved on, so there is nothing to put back.", true, "warning");
            } else toast("That change was not put back: " + why, true, "warning");
            paint();
            return;
          }
          if (msg.type === "undo_result") {
            // What was asked about, which the panel wrote down when it asked.
            // The answer says so too now, and either will do; taking ours
            // first means a host that drops fields on the way through cannot
            // leave the panel unable to tell which message came back.
            const about =
              undoAsked.get(String(msg.requestId)) ||
              (msg.messageId != null ? { chatId: msg.chatId, messageId: msg.messageId } : null);
            undoAsked.delete(String(msg.requestId));
            // A row that goes leaves first, and the panel changes after, since
            // anything that paints would take the row away in one step.
            const goes = !!about && (msg.ok || !!msg.gone);
            leaveThen(goes ? onTab('[data-arf-undo-row="' + undoKey(about!.chatId, about!.messageId) + '"]') : null);
            {
            if (msg.ok) {
              if (about) undoable.delete(undoKey(about.chatId, about.messageId));
              // The card on the page is about this refine, and this refine is
              // gone. Closed whichever way the undo was asked for, so putting
              // one back from the Log does not leave the card offering to do
              // it again.
              if (about && popKey === undoKey(about.chatId, about.messageId)) dropPop();
              if (!undoHere().length) setBadge(null);
              tally.undone++;
              log("answer", "put a reply back the way it was", true);
              toast("Put back.", true, "success");
            } else {
              const why = String(msg.why || "no reason given");
              log("problem", "could not put it back: " + why);
              // Nothing to try again. The message was deleted, or swiped or
              // edited since the refine, so the text this was holding does not
              // belong in it any more. The row goes rather than staying on the
              // tab offering a button that cannot work.
              if (msg.gone && about) {
                undoable.delete(undoKey(about.chatId, about.messageId));
                if (popKey === undoKey(about.chatId, about.messageId)) dropPop();
                if (!undoHere().length) setBadge(null);
                toast("That reply has moved on, so there is nothing to put back.", true, "warning");
              }
            }
            paint();
            }
            return;
          }
          if (msg.type === "confirm_refine") {
            markBusy(false);
            // The model has finished and is waiting on your yes, so its working
            // is finished with it and belongs in the Log whichever way you
            // answer.
            keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
            pending = {
              chatId: msg.chatId,
              messageId: msg.messageId,
              before: String(msg.before || ""),
              after: String(msg.after || ""),
              at: Date.now(),
              held: String(msg.held || ""),
              kind: msg.kind === "swap" ? "swap" : "refine",
              swapped: Array.isArray(msg.swapped) ? msg.swapped.map((x: any) => String(x)) : [],
              cuts: Number(msg.cuts) > 0 ? Number(msg.cuts) : 0,
              words: swapCount(msg),
              mine: msg.mine === true,
            };
                  setBadge("1");
            log("answer", msg.kind === "swap" ? "word swaps are waiting for you" : "a refine is waiting for you", true);
            ping();
            // A new question is shown at once, whatever is leaving.
            paintNow();
            // And as a modal where the host can draw one, since this is a
            // question holding something up. The card is the same decision and
            // stays until one of them is answered.
            askToSave(msg);
            return;
          }
          if (msg.type === "refine_all_progress") {
            if (sweepAsk && msg.requestId !== sweepAsk) return;
            sweep = {
              at: Number(msg.at) || 0,
              of: Number(msg.of) || 0,
              saved: Number(msg.saved) || 0,
              skipped: Number(msg.skipped) || 0,
            };
            // Each message proves the sweep is alive, so the watchdog is set
            // again from here. One that never fires is one message going
            // missing rather than the whole run, which is the case the panel
            // could not otherwise tell from a very slow model.
            armSweepWatch(true);
            // No stage passed, so whatever the refine in flight last reported
            // stands. Naming one here would write "Refining" over "Thinking"
            // on every message and read as the run starting again.
            // And the deadman with it, per message rather than per sweep. It is
            // armed when busy turns on, and a sweep turns busy on once at the
            // first message and leaves it on to the end, so a run through forty
            // replies had one timer covering the lot: it came due partway and
            // reported a refine that never came back while the sweep was
            // working perfectly well.
            markBusy(true);
            armDeadman(0, true);
            clearAck();
            paint();
            return;
          }
          if (msg.type === "refine_all_done") {
            if (sweepAsk && msg.requestId !== sweepAsk) return;
            sweepAsk = null;
            sweep = null;
            clearSweepWatch();
            // The sweep is over, so the spinner goes out here.
            //
            // Nothing else was clearing it. A message refined inside a sweep
            // sends its own ending and that cleared it; a message left alone
            // sends nothing, because the sweep counts those itself rather than
            // reporting each one. So a run whose last reply was left alone
            // ended with the panel still marked busy, and with the wait
            // switched off there was no timer left to notice: the spinner
            // turned until the page was reloaded.
            markBusy(false);
            const saved = Number(msg.saved) || 0;
            const left = Number(msg.skipped) || 0;
            // Every ending says what happened to the chat, including the ones
            // where nothing happened. A sweep that finds nothing to do and says
            // nothing reads exactly like a button that did not work.
            const mine = sweepMine;
            sweepMine = false;
            const count =
              saved + left === 0
                ? mine
                  ? "There was no message of yours here to refine."
                  : "There was no reply here to refine."
                : saved +
                  (mine ? " of your messages refined" : saved === 1 ? " reply refined" : " replies refined") +
                  (left ? ", " + left + " left alone" : "") +
                  (msg.stopped ? ", stopped partway" : "") +
                  ".";
            const why = String(msg.why || "").trim();
            log("refine", count.toLowerCase().replace(/\.$/, ""), saved > 0);
            if (why) log("refine", "what stopped the rest: " + why);
            toast(count + (why ? " " + why + "." : ""), !saved, saved ? "success" : "warning");
            paint();
            return;
          }
          if (msg.type === "prompt_preview") {
            // A failure answered by the outer net carries no requestId, and it
            // still has to clear the spinner.
            if (msg.requestId && previewWaiting !== msg.requestId) return;
            previewWaiting = null;
            previewBusy = false;
            preview = msg;
            paint();
            return;
          }
        } catch (_) {}
      }));
      if (typeof off === "function") disposers.push(off);
    }
  } catch (_) {}

  // The second question worth a modal, for the same reason as the first: it is
  // asked before anything is written and the answer decides whether a whole
  // chat gets rewritten.
  //
  // A host with no modal is not a reason to skip the question. It falls back to
  // the browser's own confirm, and if there is not one of those either the
  // sweep does not run: going ahead unasked is the one answer that is wrong.
  function confirmSweep(mine = false) {
    const many = mine
      ? "This rewrites every message of yours in this chat, one model call each, with the prompt for your messages."
      : "This rewrites every reply in this chat, one model call each.";
    const back = mine
      ? "The replies and the greeting are left alone, and each rewrite can be put back from the Log."
      : cfg.refineGreeting
        ? "The greeting is refined too, as Refine the greeting is on. Your own messages are left alone, and each rewrite can be put back from the Log."
        : "The greeting and your own messages are left alone, and each rewrite can be put back from the Log.";
    try {
      if (ctx.ui && typeof (ctx.ui as any).showModal === "function") {
        const modal = (ctx.ui as any).showModal({ title: mine ? "Refine all your messages here?" : "Refine every reply here?" });
        const root = modal.root as HTMLElement;
        root.innerHTML = "";
        root.className = "arf";
        root.appendChild(el("div", "arf-well", many + " " + back));
        const bar = el("div", "arf-row");
        const yes = button("Go through the chat", true);
        yes.setAttribute("data-arf-sweep-yes", "1");
        const no = button("Not now", false);
        const shut = easeModal(modal);
        yes.addEventListener("click", () => {
          shut();
          startSweep(mine);
        });
        no.addEventListener("click", shut);
        bar.appendChild(yes);
        bar.appendChild(no);
        root.appendChild(bar);
        return;
      }
    } catch (_) {}
    try {
      if (typeof (globalThis as any).confirm === "function") {
        if ((globalThis as any).confirm(many + "\n\n" + back)) startSweep(mine);
        return;
      }
    } catch (_) {}
    toast("This build cannot ask you first, and this is not something to start unasked.", true, "warning");
  }

  // Refine with an instruction: a box for an instruction, then one refine of
  // the latest reply with it. Opened from the Extras menu and the floating
  // button's menu, the places Auto Retry offers Retry with a note. The text is
  // the same draft as the panel's An instruction for this refine, so what is
  // typed in one is in the other. Its two choices are the same settings, and a
  // change is saved at once. The box is focused by code only after a mouse
  // press. On a touch screen, focus would open the keyboard.
  const ONCE_LABEL = "Refine with an instruction";
  function openInstructionRefine() {
    if (tornDown || typeof document === "undefined") return;
    let modal: any = null;
    try {
      if (ctx.ui && typeof (ctx.ui as any).showModal === "function") modal = (ctx.ui as any).showModal({ title: ONCE_LABEL });
    } catch (_) {
      modal = null;
    }
    if (!modal || !modal.root) {
      // Without a box to type in, the panel's own box is the way.
      toast("This version of Lumiverse cannot open the box. Type the instruction in the Auto Refine tab, under " + ONCE_TITLE + ".", true, "warning");
      try {
        tab && tab.activate && tab.activate();
      } catch (_) {}
      return;
    }
    const root = modal.root as HTMLElement;
    root.innerHTML = "";
    root.className = "arf";
    root.setAttribute("data-arf-once-box", "1");
    root.appendChild(note("Refines the latest reply in this chat once, with this instruction, sent the way picked below. It is not written to your chat."));
    const ta = document.createElement("textarea");
    ta.className = "arf-field";
    ta.rows = 4;
    ta.maxLength = INSTRUCTION_MAX;
    ta.value = instruction;
    ta.placeholder = "Sela has not met the harbor master yet. Keep his name out of her thoughts.";
    ta.setAttribute("data-arf-instruction", "box");
    ta.setAttribute("aria-label", "Your instruction for this refine");
    // What stopped the refine, when something did. Said here, next to the
    // instruction, since the box stays open for another try.
    const said = el("div", "");
    said.setAttribute("role", "status");
    said.setAttribute("data-arf-once-said", "1");
    const say = (t: string) => {
      said.innerHTML = "";
      if (t) said.appendChild(warn(t));
    };
    ta.addEventListener("input", () => {
      instruction = ta.value;
      say("");
    });
    root.appendChild(ta);
    const picks = el("div", "arf-oncepicks");
    const missing = el("div", "");
    const paintMissing = () => {
      missing.innerHTML = "";
      const t = onceMissing(true, false);
      if (t) missing.appendChild(warn(t));
    };
    let placeRow: HTMLElement | null = null;
    const pickOne = (label: string, key: string, options: Array<[string, string]>) => {
      const wrapRow = el("label", "arf-col");
      wrapRow.appendChild(el("span", "arf-lab", label));
      const sel = document.createElement("select");
      sel.className = "arf-field";
      sel.setAttribute("data-arf-once-pick", key);
      for (const [v, t] of options) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = t;
        sel.appendChild(o);
      }
      sel.value = String((cfg as any)[key] || options[0][0]);
      sel.addEventListener("change", () => {
        (cfg as any)[key] = sel.value;
        persist(true);
        if (placeRow) placeRow.hidden = cfg.instructionRole === "block";
        paintMissing();
        reveal();
      });
      wrapRow.appendChild(selectBox(sel));
      picks.appendChild(wrapRow);
      return wrapRow;
    };
    pickOne("Send it as", "instructionRole", ONCE_ROLES);
    placeRow = pickOne("Where it goes", "instructionPlace", ONCE_PLACES);
    placeRow.hidden = cfg.instructionRole === "block";
    root.appendChild(picks);
    root.appendChild(note(ONCE_NOTE));
    paintMissing();
    root.appendChild(missing);
    root.appendChild(said);
    const bar = el("div", "arf-row");
    const go = button("Refine with this instruction", true);
    go.setAttribute("data-arf-once-go", "1");
    const no = button("Cancel", false);
    const shut = easeModal(modal);
    go.addEventListener("click", () => {
      instruction = ta.value;
      if (!instruction.trim()) return say("Write an instruction first.");
      if (busy) return say("A refine is already running. Stop it first, or wait for it to finish.");
      const why = whyNot(false);
      if (why) return say(why);
      const gap = onceMissing(true, false);
      if (gap) return say(gap);
      shut();
      refineNow();
    });
    no.addEventListener("click", shut);
    bar.appendChild(go);
    bar.appendChild(no);
    root.appendChild(bar);
    try {
      if (fromMouse()) ta.focus();
    } catch (_) {}
  }

  // Whether the Auto Refine tab is on screen: drawn, in a page that is in
  // front. A tab that is not drawn, while the drawer is shut or on another
  // tab, has no boxes to measure.
  function tabInView(): boolean {
    try {
      const root = tab && (tab.root as HTMLElement);
      if (!root || !root.isConnected || !root.getClientRects().length) return false;
      return typeof document === "undefined" || document.visibilityState !== "hidden";
    } catch (_) {
      return false;
    }
  }

  // The question before a refine is saved, on the same card a finished refine
  // comes up on: what changed, marked, in the reader's colors, with the
  // switch between the two views. Its buttons are the Waiting for you card's,
  // and both go through the same place, so answering either settles the
  // other. Closing it without an answer leaves the question waiting in the
  // tab.
  function askToSave(msg: any) {
    // With the tab open, the Waiting for you card at its top is already
    // asking. A pop-up over it would ask the same thing twice.
    if (tabInView()) return;
    showCard({
      key: "ask:" + undoKey(msg.chatId, msg.messageId),
      title: pendingIsSwap(msg) ? "Save these " + swapWhat(msg) + "?" : pendingHasSwaps(msg) ? "Save this refine and its " + swapWhat(msg) + "?" : "Save this refine?",
      parts: wroteParts({
        kind: pendingIsSwap(msg) ? "swap" : "refine",
        mine: msg.mine === true,
        words: swapCount(msg),
        cuts: Number(msg.cuts) || 0,
      }),
      before: String(msg.before || ""),
      after: String(msg.after || ""),
      held: String(msg.held || ""),
      always: true,
      first: { label: "Accept it", mark: "data-arf-ask-accept", act: () => takePending(true) },
      second: { label: "Turn it down", mark: "data-arf-ask-decline", act: () => takePending(false) },
    });
  }

  // ---- start ----
  try {
    if (ctx.ui && typeof ctx.ui.registerDrawerTab === "function") {
      tab = ctx.ui.registerDrawerTab({
        id: "auto-refine",
        title: "Auto Refine",
        shortName: "Refine",
        description: "Rewrite each reply to follow rules you write, and put one back if you disagree",
        // What the command palette searches, written for somebody who does not
        // already know the extension by name.
        keywords: ["refine", "rewrite", "polish", "edit", "prose", "style", "rules"],
        iconSvg: refineIcon(),
      });
      // Marks the tab, so the drawer's scroll bar is hidden while it shows.
      try {
        if (tab && tab.root) (tab.root as HTMLElement).setAttribute("data-arf-drawer", "");
      } catch (_) {}
      disposers.push(() => {
        try {
          tab && tab.destroy && tab.destroy();
        } catch (_) {}
      });
    }
  } catch (_) {}

  injectStyle();
  armBackend();
  watchTheme();
  syncExtras();
  askWhereWeAre();
  // And keep asking for the next few seconds. A backend asked the instant it
  // came up answers with what it knows then, which after the extension is
  // updated is nothing, and a single answer taken as final leaves the panel
  // wrong about the chat somebody is sitting in until they walk out and back
  // in. The chase stops the moment an answer names a chat.
  chasing = CHASE_TICKS;
  // From here rather than from the first chat seen. A tab opened on the home
  // screen has no chat to watch, and waiting for one would leave the move it
  // most needs to notice, a character being tapped, as the one move nothing is
  // looking for.
  startUrlWatch();
  askPermissions();
  askBackendVersion();
  // After armBackend, so the replies have somewhere to land. Both are
  // fire and forget: the panel is already drawn from the browser's cache, and
  // the account copy repaints it when it arrives.
  loadFromAccount();
  loadPresetsFromAccount();
  loadSetupsFromAccount();
  loadStateFromAccount();
  send({ type: "list_connections", requestId: newId() });
  send({ type: "list_decision_connections", requestId: newId() });
  log("setup", "ready v" + VERSION);
  paint();

  return () => {
    tornDown = true;
    for (const g of Array.from(modalGhosts)) g.remove();
    modalGhosts.clear();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    // A search typed into a moment before the tab closed would otherwise
    // repaint a panel that is no longer there.
    if (huntTimer) {
      clearTimeout(huntTimer);
      huntTimer = null;
    }
    if (snipTimer) {
      clearTimeout(snipTimer);
      snipTimer = null;
    }
    for (const d of disposers.splice(0)) {
      try {
        d();
      } catch (_) {}
    }
    tab = null;
  };
}

// The defaults and the fields built from them, so a check can hold the two
// against each other. A setting in one and not the other looks fine and
// never loads.
export const __testing = {
  boxLayer,
  LOG_KINDS,
  splitSelectorList,
  blockText,
  sameSettings,
  INPUT_PICKS,
  SWIPE_LABEL,
  CONFIG,
  PARTS,
  MOVED_DEFAULTS,
  PROTECT_NOTE_FIELD,
  EDITS_FORMAT_FIELD,
  EDITS_FORMAT,
  JUDGE_FIELDS,
  JUDGE_CHECKS,
  BEFORE_CHECKS,
  WORN_CHECK,
  FOUND_LEAD,
  PROTECT_NOTE,
  COST_FIELDS,
  LIMIT_FIELDS,
  FILLER_FIELDS,
  FILLER_CHECK,
  FILLER_END_CHECK,
  NAMES_FIELDS,
  NAMES_LIST,
  NAMES_WHAT,
  NAMES_WHERE,
  NAME_TRADITIONS,
  MACROS,
  BUILT_IN_PROMPTS,
  DEFAULT_BLOCKS,
  markShape,
  ROLE_OPTIONS,
  SAMPLER_FIELDS,
  refineIcon,
  VERSION,
  // Pure, so a theme with a light accent can be checked without a browser.
  parseColor,
  blendColor,
  relLuminance,
  contrastRatio,
  betterInk,
  TEXT_FLOOR,
  BIG_TEXT_FLOOR,
  FILL_FLOOR,
};
