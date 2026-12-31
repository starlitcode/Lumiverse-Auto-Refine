// Auto Refine frontend: one drawer tab, where every change saves at once. It
// collects settings, hands them to the backend and shows what came back.
const VERSION = "1.91.0";
// Page event Auto Retry raises when it adds a reroll. Spelled the same in both.
const REROLL_EVENT = "auto-retry:reroll-added";
// Page events Auto Retry raises when it sets or calls off a retry. Spelled the
// same in both.
const RETRYING_EVENT = "auto-retry:retrying";
const RETRY_OFF_EVENT = "auto-retry:retry-off";
// Page events Auto Retry raises when a reply it will judge starts and once
// judged; the automatic pass waits between them. Spelled the same in both.
const JUDGING_EVENT = "auto-retry:judging";
const JUDGED_EVENT = "auto-retry:judged";
// Block text read from settings, presets or files. {{jev_found}} is the older
// name of {{checks_found}} and is renamed.
//
// Whether two settings hold the same values, ignoring key order and undefined
// keys.
function sameSettings(a, b) {
    const norm = (v) => {
        if (Array.isArray(v))
            return v.map(norm);
        if (!v || typeof v !== "object")
            return v;
        const out = {};
        for (const k of Object.keys(v).sort())
            if (v[k] !== undefined)
                out[k] = norm(v[k]);
        return out;
    };
    return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
// A duration such as "48s" or "1h 00m 00s", zero padded so the width stays
// steady. Same as in Auto Retry.
function sayTime(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n))
        return "0s";
    const total = Math.max(0, Math.ceil(n / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    if (h)
        return h + "h " + pad(m) + "m " + pad(s) + "s";
    if (m)
        return m + "m " + pad(s) + "s";
    return s + "s";
}
function blockText(raw) {
    return String(raw == null ? "" : raw).split("{{jev_found}}").join("{{checks_found}}");
}
const STORE_KEY = "lv-auto-refine:settings:v1";
const SWAP_SEARCH_FROM = 6;
function cleanSwaps(got) {
    return got
        .filter((r) => r && typeof r === "object")
        .map((r) => ({
        find: String(r.find == null ? "" : r.find),
        put: String(r.put == null ? "" : r.put),
        same: r.same !== false,
        cut: r.cut === "end" || r.cut === "rest" || r.cut === "sentence" ? r.cut : "words",
        noTalk: r.noTalk === true,
        exactCase: r.exactCase === true,
        habit: r.habit === true,
    }));
}
// Settings grouped for import, export, reset and the bug report. Presets and
// switched-off chats have their own storage.
const PARTS = [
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
            "guardNames",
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
            "backupOwnSamplers",
            "backupSamplers",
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
        keys: ["widgetOn", "widgetSize", "inputRefine", "refineSide", "barButton", "messageButton", "askPreset", "freeSelect", "eyeStill", "reduceMotion", "showHelp", "panelPattern", "boxSolid", "cutColor", "addColor"],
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
        keys: ["swapOn", "swapAsk", "swapCutMax", "swapYours", "joinTalk", "swaps", "fillerOn", "fillerAsk", "fillerOver", "fillerTalk", "fillerCutMax", "fillerCheck", "fillerEnds", "fillerEndOver", "fillerEndRecheck", "fillerEndCheck", "namesOn", "namesAsk", "namesBy", "namesList", "namesWhat", "namesWhere", "namesFrom"],
    },
    {
        id: "switches",
        label: "The on and off switches",
        what: "Whether it is running at all, whether the automatic pass is on, and what it goes back to.",
        keys: ["enabled", "refineOn", "swapAuto", "swapRefine", "refineAgain", "refineGreeting"],
    },
];
const PART_PRESETS = "presets";
const PART_SETUPS = "setups";
const PART_CHATS = "chats";
// Parts of a bug report. Each label names everything in its part. Same in all
// three extensions.
const DEBUG_PARTS = [
    { id: "settings", label: "Your settings and second model" },
    { id: "prompt", label: "Block names, roles and macros" },
    { id: "counts", label: "Refines saved, dropped and put back" },
    { id: "log", label: "Recent activity" },
    { id: "chat", label: "Whether a chat is open" },
    { id: "browser", label: "Browser and screen" },
];
// Manifest permissions, what each is for and what works without it.
const PERMS = [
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
        without: "Refines still run and cost you a model call, and nothing can be written, so nothing changes.",
        fatal: true,
    },
    {
        id: "chats",
        label: "Chats",
        why: "Says which chat you are in and which card it belongs to, reads what Lumiverse remembers of it, behind {{memories}}, and reads which connection the chat is set to.",
        without: "Auto Refine uses the last chat it saw a reply in. The switch for this chat and the buttons can act on a chat you have left. The memories block is left out. A refine uses your default connection.",
    },
    {
        id: "characters",
        label: "Characters",
        why: "Reads the character card, for {{description}} and the other card macros.",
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
// Default second model checks. A check must be false of a clean reply, ask
// about one pattern (no "or"), name something visible with examples, and need
// no judgment call. All but the first two match reply prompt rules with the
// same examples. The negation check names both its forms, and the last covers
// only a question to the user, not an ending that points ahead.
const JUDGE_CHECKS = [
    "`reply` uses the same phrase of three or more words twice within a few sentences.",
    "`reply` starts three or more sentences in a row with the same word.",
    "`reply` contains a stock phrase, such as \"a breath she didn't know she was holding\", \"a shiver ran down his spine\", \"her heart hammered\" or \"a smile that didn't reach his eyes\".",
    "`reply` says what someone did not do or what something was not, then what they did or what it was, as in \"it wasn't a request, it was a command\" or \"she didn't just leave, she ran\".",
    "`reply` follows an action with a comment that judges how it came out, as in \"she laughed, and it came out thin\" or \"he said it, and it sounded wrong\".",
    "`reply` has a character start an action, then take it back, as in \"reached out, then pulled back\" or \"opened her mouth, then closed it\".",
    "`reply` ends with a question to the user about what they do next, as in \"What do you do?\".",
].join("\n");
// Default checks on the previous reply, about repetition only, none true of
// most good replies. The backend holds the same list.
const BEFORE_CHECKS = [
    "`reply` has the same events happen in the same order as `previous_reply`, such as a character arriving, speaking, then turning away in both.",
    "`reply` has a character say something they already said in `previous_reply`, in the same or other words, such as a threat or a promise made again.",
    "`reply` describes the surroundings with details `previous_reply` already gave, such as the same light, smell or sound.",
    "`reply` opens the same way as `previous_reply`, such as both starting on a character's face or on the weather.",
    "`reply` ends the same way as `previous_reply`, such as both ending on a character waiting for an answer.",
].join("\n");
// The backend holds the same text.
const WORN_CHECK = "`reply` contains at least one phrase listed in `worn_phrases`.";
// Cut filler's sentence check, same text as the backend's. {{sentence}} is
// filled in.
const FILLER_CHECK = "This sentence from `reply` is filler: {{sentence}}\n" +
    "Filler is a stock line about the body or a pause, like a held breath or a lingering glance. A line that repeats an earlier sentence in `reply` is filler too. `reply` reads the same without it.";
// The sentence end check, same text as the backend's. {{end}} and {{sentence}}
// are filled in.
const FILLER_END_CHECK = "The end of this sentence from `reply` is filler: {{end}}\n" +
    "The whole sentence is {{sentence}}\n" +
    "Filler is a stock line about the body or a pause, like a held breath or a lingering glance. The sentence reads the same without its end.";
// Default stock names, same list as the backend's. The bracketed word is the
// kind of name.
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
    "Sylas (man)", "Marcus (man)", "Matteo (man)", "Zeke (man)", "Aiden (man)", "Sofia (woman)", "Sarah (woman)", "Sara (woman)",
    "Alara (woman)", "Elysia (woman)", "Eliza (woman)", "Elise (woman)", "Lena (woman)", "Lily (woman)", "Cyrus (man)", "Leo (man)",
    "Vax (person)", "Rostova (family)", "Martinez (family)", "Mira (woman)", "Lila (woman)", "Lirael (woman)", "Lira (woman)", "Elira (woman)",
    "Elaria (woman)", "Elera (woman)", "Lyriel (woman)", "Elowen (woman)", "Isolde (woman)", "Astra (woman)", "Marisol (woman)", "Kyra (woman)",
    "Lysander (man)", "Caelum (man)", "Cael (man)", "Kaelan (man)", "Valerian (man)", "Aurelius (man)", "Garrick (man)", "Torren (man)",
    "Brenn (man)", "Veyl (man)", "Vaughn (man)", "Jax (man)", "Barnaby (man)", "Rowan (person)", "Nyx (person)", "Knox (person)",
    "Vos (family)", "Hale (family)", "Hartwell (family)", "Blackthorne (family)", "Blackwell (family)", "Mercer (family)", "Hawthorne (family)", "Hayes (family)",
    "Ravenwood (family)", "Ironwood (family)", "Ashford (family)", "Thornwood (family)", "Pelham (family)", "Petrova (family)", "Selene (woman)", "Amara (woman)",
    "Margot (woman)", "Alaric (man)", "Alaris (man)", "Thane (man)", "Soren (man)", "Dmitri (man)", "Vox (family)", "Ashworth (family)",
    "Moretti (family)", "Reyes (family)", "Rodriguez (family)", "Volkov (family)", "Whitmore (family)", "Sterling (family)", "Chloe (woman)", "Emma (woman)",
    "Mia (woman)", "Emily (woman)", "Mary (woman)", "Alice (woman)", "Eva (woman)", "Ellen (woman)", "Helen (woman)", "Helena (woman)",
    "Lydia (woman)", "Isabella (woman)", "Priyanka (woman)", "Jessica (woman)", "Nora (woman)", "Iris (woman)", "Rosalind (woman)", "Jolene (woman)",
    "Beatrice (woman)", "Naomi (woman)", "Evelyn (woman)", "Elana (woman)", "Aurora (woman)", "Valeria (woman)", "Margaret (woman)", "Brenda (woman)",
    "Karen (woman)", "Suzy (woman)", "Mags (woman)", "Hana (woman)", "Ginnia (woman)", "Ginny (woman)", "Astara (woman)", "Liria (woman)",
    "Aelara (woman)", "Aetheria (woman)", "Xylia (woman)", "Lylia (woman)", "Sylia (woman)", "Vala (woman)", "Nyxeria (woman)", "Ellie (woman)",
    "Lucius (man)", "Nightshade (person)", "Thomas (man)", "Ethan (man)", "Mike (man)", "Harrison (man)", "Daniel (man)", "Damian (man)",
    "Adrien (man)", "Gareth (man)", "Tommy (man)", "Timmy (man)", "Lucas (man)", "Jake (man)", "Caleb (man)", "Erik (man)",
    "Arthur (man)", "Alastair (man)", "Ben (man)", "Evan (man)", "Marvin (man)", "Rick (man)", "David (man)", "Vincent (man)",
    "Bertram (man)", "Jaxson (man)", "Eli (man)", "Orion (man)", "Tiber (man)", "Kaeden (man)", "Lyrion (man)", "Lysias (man)",
    "Lyseas (man)", "Velkan (man)", "Varric (man)", "Niro (man)", "Alex (person)", "Akira (person)", "Yuki (person)", "Aelwyn (person)",
    "Jeal (person)", "Vanya (person)", "Ashe (person)", "Hong (family)", "Chan (family)", "Lin (family)", "Patel (family)", "Herrera (family)",
    "Garcia (family)", "Gonzalez (family)", "Brennan (family)", "Torrino (family)", "DiMarco (family)", "Patterson (family)", "Morrison (family)", "Nakamura (family)",
    "Hendricks (family)", "Choi (family)", "Thompson (family)", "Maddox (family)", "Moreau (family)", "Hawke (family)", "Ashwell (family)", "Ashwood (family)",
    "Zephyr (man)", "Theron (man)", "Aeliana (woman)", "Reed (family)", "Ravenscroft (family)", "Holloway (family)", "Whitlock (family)", "Wren (person)",
    "Lucian (man)", "Caspian (man)", "Draven (man)", "Malakar (man)", "Malachar (man)", "Morgath (man)", "Vexis (person)", "Malvoros (man)",
    "Draxus (man)", "Necros (person)", "Evander (man)", "Corvin (man)", "Calloway (family)", "Albright (family)", "Seraphine (woman)", "Aurelia (woman)",
    "Lucien (man)", "Eldrin (man)", "Edric (man)", "Brannoc (man)", "Galathiel (woman)", "Elandriel (person)", "Faeliel (person)", "Valen (man)",
    "Merrick (man)", "Zanthar (man)", "Eldoria (place)", "Alyria (place)", "Oakhaven (place)", "Oakwood (place)", "Whispering Woods (place)", "Veridian (place)",
    "Thornewake (place)", "Varidia (place)", "Aethelgard (place)", "Valoria (place)", "Aerthos (place)", "Sylvandell (place)",
    "Thorn (family)", "Solace (family)", "Bennett (family)", "Hemlock (person)", "Senna (person)", "Caelen (person)", "Marta (woman)", "Lysa (woman)",
    "Lissa (woman)", "Nyxara (woman)", "Aureline (woman)", "Dot (woman)", "Corbin (man)", "Corvus (man)", "Vorlag (man)", "Heston (man)",
    "Thalric (man)", "Vaelen (man)", "Bram (man)", "Borin (man)", "Grom (man)", "Torvald (man)", "Thornfield (place)",
].join("\n");
// Fresh names question and answers, same text as the backend's. {{name}} is
// filled in.
const NAMES_WHAT = "In `reply`, {{name}} is a name that has not come up before. What does it name?\n" +
    "woman: the first name of a woman.\n" +
    "man: the first name of a man.\n" +
    "person: the first name of someone whose gender `reply` does not show.\n" +
    "woman_family: a family name, used for a woman.\n" +
    "man_family: a family name, used for a man.\n" +
    "family: a family name, for someone whose gender `reply` does not show.\n" +
    "place: a place, such as a town or a river.\n" +
    "other: not a name here. It may be the first word of a sentence, or a word for an animal or an object.";
// Naming tradition question, same text as the backend's.
const NAMES_WHERE = "Which naming tradition fits {{name}} in `reply`? Go by where and when the story takes place, and where this person or place comes from. For an invented world, pick the tradition that its other names sound closest to.";
// Naming traditions and the text sent for each, same list as the backend's.
const NAME_TRADITIONS = [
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
// Default {{checks_found}} lead-in, same text as the backend's, which fills in
// {{second_model}} and {{checks_line}}.
const FOUND_LEAD = "Another model, {{second_model}}, read this passage before you and scored it against checks the user picked. " +
    "The checks below reached the user's line of {{checks_line}}%, strongest first. " +
    "In them, \"reply\" means the passage you are rewriting. Look at these first. " +
    "Treat each one as a lead to check. If a check does not fit the passage, leave that part as it is. " +
    "Everything else in these instructions still applies.";
// Default {{protect_notes}} text, same as the backend's.
const PROTECT_NOTE = "Parts of this passage have been replaced with tokens shaped like [[AR1]], " +
    "[[AR2]] and so on. Each stands in for formatting that has to survive the " +
    "edit exactly as it is. Copy every one into your answer unchanged and in the " +
    "same place. Do not change, split, translate or remove any of them.";
// {{edits_format}} text while Answer with edits is on, same as the backend's.
const EDITS_FORMAT = "Don't write the passage out again. Send only the changes, as edits, and " +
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
// Notes sent when asking again after a failure. The backend holds the same
// texts.
const ASK_NOTE_REFUSED = "Your last answer declined to rewrite the passage. It is fiction from my own " +
    "story, and I asked for this edit. Please rewrite it as the instructions say, " +
    "in the format they ask for.";
const ASK_NOTE_SOFTENED = "Your last rewrite took out or toned down words that were in the passage. " +
    "Please keep its strong and explicit words, and keep what happens in it. " +
    "Only edit how it is written, as the instructions say.";
const ASK_NOTE_EMPTY = "Your last answer was empty. Please answer with the rewritten passage, in " +
    "the format the instructions ask for.";
const ASK_NOTE_BROKEN = "Your last rewrite came back broken. Please answer with the rewritten " +
    "passage as clean, readable prose, in the format the instructions ask for.";
const CARET_OPEN = "\u25bc";
const CARET_SHUT = "\u25b6";
// A dropdown in a box that draws its arrow. sizing is the flex size the box
// takes.
function selectBox(sel, sizing = "") {
    const box = document.createElement("span");
    box.className = "arf-selwrap";
    if (sizing)
        box.style.cssText = sizing;
    box.appendChild(sel);
    return box;
}
// ---- tracker shapes ----
// Word for word the same in src/backend.ts and src/frontend.ts, checked by a
// test. These labels open a tracker line whose value is words. The same list is
// in Auto Retry, Auto Refine and Auto Foley.
const TRACKER_LABELS = 'location|place|time|date|day|weather|season|mood|emotions?|feelings?|outfit|clothing|wearing|inventory|status|trust|relationship|arousal|position|thoughts?|goals?|objective|quest|condition|injur(?:y|ies)|scene|notes?|present|appearance|tracker';
// Tracker lines, the same shapes Auto Foley skips when reading aloud.
const TRACKER_SHAPES = [
    // A tag named for a tracker, such as <mood>wary</mood>.
    /<(mood|status|stats|tracker|info|hud|location|time|weather|thoughts?)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    // A tracker label, such as "Mood: Tense" or "**Location:** the mill".
    new RegExp("^[ \\t]*(?:[-*\u2022][ \\t]*)?[*_`]{0,2}\\p{Extended_Pictographic}?[ \\t]*[*_]{0,2}(?:[\\p{L}'\u2019]{1,20} )?(?:[\\p{L}'\u2019]{1,20} )?(?:" + TRACKER_LABELS + ")[*_]{0,2}[ \\t]*:.*$", "gimu"),
    // A short label with a numeric value, such as "HP: 20/40".
    /^[ \t]*[-*\u2022`]?[ \t]*[\p{L}][\p{L} ]{0,24}:[ \t]*[^"\u201c\u201d\u00ab\u00bb\n]*\d[^"\u201c\u201d\u00ab\u00bb\n]*$/gmu,
    // The same with a bold label. The value starts with the number and is no
    // sentence.
    /^[ \t]*(?:[-*\u2022][ \t]*)?[*_]{2,3}[\p{L}][\p{L} ]{0,24}(?::[*_]{2,3}|[*_]{2,3}:)[ \t]*[+-]?\d(?:[^"\u201c\u201d\u00ab\u00bb\n.!?]|\.\d)*$/gmu,
    // A line starting with an emoji.
    /^[ \t]*\p{Extended_Pictographic}.*$/gmu,
    // Short pipe fields, such as "Day 3 | Evening".
    /^[ \t]*[^|\n.!?"\u201c\u201d]{1,30}\|[^\n.!?"\u201c\u201d]{0,160}$/gm,
    // Pipe data starting with a word without spaces, such as @set|room.light|dim.
    /^[ \t]*[^\s|"\u201c\u201d]{1,40}\|[^\n"\u201c\u201d]{0,200}$/gm,
    // Box-drawing lines, such as ║ HP: 20/40 ║.
    /^.*[\u2500-\u257f].*[\u2500-\u257f].*$/gm,
    // Block character bars, such as ▓▓▓░░.
    /^.*[\u2588\u2593\u2592\u2591\u25a0\u25a1]{3,}.*$/gm,
    // A line that is only data in braces or brackets.
    /^[ \t]*[{\[].*[}\]][ \t]*$/gm,
    // Braced data wrapped in a tag, such as <state>{"door": "shut"}</state>.
    /^[ \t]*<[a-zA-Z][^<>\n]*>[ \t]*\{.*\}[ \t]*<\/[a-zA-Z][^<>\n]*>[ \t]*$/gm,
    // A stat change on its own line, such as (Affection +2).
    /^[ \t]*[(\[][^()[\]\n]{1,40}[+\-\u2212]\d+[^()[\]\n]{0,20}[)\]][ \t]*$/gm,
];
// ---- end of tracker shapes ----
const CHATS_OFF_KEY = "lv-auto-refine:chats-off:v1";
// Floating button position, kept per browser, not in settings or exports.
const LAYOUT_KEY = "lv-auto-refine:layout:v1";
const PRESETS_KEY = "lv-auto-refine:presets:v1";
const SETUPS_KEY = "lv-auto-refine:setups:v1";
// Settings in a model setup: connection, thinking, timeout, samplers and
// prices, but no prompt. Older setups have no prices, and loading one keeps the
// current ones. Holds a connection id, unlike presets, since setups are not
// shared as files.
const SETUP_KEYS = [
    "connectionId",
    "thinkingMode",
    "thinkingEffort",
    "timeoutSecs",
    "samplers",
    "costIn",
    "costOut",
];
// Passes per refine at most. The backend holds the same number.
const PASSES_MOST = 6;
// What a preset carries: only what decides how a refine reads, nothing from the
// Model tab. A preset can name a setup to load with it.
const PRESET_KEYS = [
    "blocks",
    "userBlocks",
    "contextMessages",
    "maxHistoryTokens",
    "maxLoreTokens",
];
// Input box selectors, tried in order; the last matches any text box. Update
// the list if Lumiverse moves the box. Selectors the reader adds on the Setup
// tab go first.
//
// Parts other extensions add to the page, as Lumiverse marks them. Nothing here
// may write into or press one.
const OTHER_UI = "[data-spindle-extension-root],[data-spindle-ext],[data-spindle-modal]";
// The mark attribute holds an install code and data-spindle-ext-id the name.
// Own parts match by name, or by the panel's code where no name is written.
function isOwnPart(mark) {
    const named = mark.getAttribute("data-spindle-ext-id");
    if (named)
        return named === "auto_refine";
    const code = (m) => (m ? m.getAttribute("data-spindle-extension-root") || m.getAttribute("data-spindle-ext") || "" : "");
    const here = code(mark);
    if (here === "auto_refine")
        return true;
    try {
        const home = document.querySelector("[data-arf-drawer]");
        const homeMark = home ? home.closest("[data-spindle-extension-root],[data-spindle-ext]") : null;
        return !!here && code(homeMark) === here;
    }
    catch (_) {
        return false;
    }
}
const INPUT_PICKS = [
    '[data-component="InputArea"] textarea[name="chat-message"]',
    'textarea[name="chat-message"]',
    '[data-component="InputArea"] textarea[aria-label="Message"]',
    '[data-component="InputArea"] textarea',
    "textarea",
];
// Next swipe selectors, several in case a build renames one. Same list as Auto
// Retry's.
const SWIPE_PICKS = [
    // The next arrow is the last button in SwipeControls. Its label is translated
    // and changes while a swipe is being written.
    '[data-component="SwipeControls"] button:last-of-type',
    '[aria-label="Next swipe"]',
    'button[aria-label*="next swipe" i]',
];
const SWIPE_LABEL = "Where the next-swipe arrow is";
const INPUT_LABEL = "Where the input box is";
// Build-hashed class and id names, such as _card_19912_336, which change on
// update.
const UNSTABLE_NAME = /(^_)|(_[a-z0-9]{4,}_\d+$)|(_[a-z0-9]{6,}$)|([-_][a-f0-9]{6,}$)/i;
const SAFE_NAME = /^[A-Za-z_-][\w-]*$/;
// A selector for a held box or button from update-stable attributes, or null.
// Same as Auto Retry's.
function deriveSelector(start) {
    // A press usually lands on an icon or span, so walk up to the button, or keep
    // what was pressed.
    let el = null;
    let node = start;
    for (let hops = 0; node && hops < 6; hops++) {
        const tag = String(node.tagName || "").toLowerCase();
        const role = node.getAttribute ? node.getAttribute("role") : null;
        if (tag === "textarea" || tag === "input" || node.isContentEditable === true ||
            tag === "button" || tag === "a" || role === "button") {
            el = node;
            break;
        }
        node = node.parentElement;
    }
    if (!el)
        el = start;
    if (!el || !el.getAttribute)
        return null;
    const tag = String(el.tagName || "").toLowerCase() || "*";
    const q = (v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    // A text box's name is the same in every language; its label is translated.
    const typed = tag === "textarea" || tag === "input" || el.isContentEditable === true;
    const attrs = typed
        ? ["name", "data-testid", "data-test-id", "data-test", "aria-label", "placeholder"]
        : ["data-testid", "data-test-id", "data-test", "data-action", "aria-label", "title", "name"];
    for (const attr of attrs) {
        const v = el.getAttribute(attr);
        if (v && String(v).trim())
            return tag + "[" + attr + "=" + q(String(v).trim()) + "]";
    }
    const id = el.getAttribute("id");
    if (id && SAFE_NAME.test(id) && !UNSTABLE_NAME.test(id))
        return "#" + id;
    const cls = String(el.className || "")
        .split(/\s+/)
        .filter((c) => c && SAFE_NAME.test(c) && !UNSTABLE_NAME.test(c));
    if (cls.length)
        return tag + "." + cls.slice(0, 2).join(".");
    return null;
}
// Split on top-level commas only, so :is(a, b) and [title="x, y"] survive. Same
// splitter as Auto Retry's.
function splitSelectorList(raw) {
    const src = String(raw == null ? "" : raw);
    const out = [];
    let buf = "";
    let depth = 0;
    let quote = "";
    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (quote) {
            buf += c;
            if (c === "\\" && i + 1 < src.length) {
                buf += src[i + 1];
                i++;
                continue;
            }
            if (c === quote)
                quote = "";
            continue;
        }
        if (c === "\\" && i + 1 < src.length) {
            buf += c + src[i + 1];
            i++;
            continue;
        }
        if (c === '"' || c === "'") {
            quote = c;
            buf += c;
            continue;
        }
        if (c === "(" || c === "[" || c === "{") {
            depth++;
            buf += c;
            continue;
        }
        if (c === ")" || c === "]" || c === "}") {
            if (depth > 0)
                depth--;
            buf += c;
            continue;
        }
        if (c === "," && depth === 0) {
            out.push(buf.trim());
            buf = "";
            continue;
        }
        buf += c;
    }
    out.push(buf.trim());
    return out.filter((p) => p.length > 0);
}
const CONFIG = {
    enabled: true,
    // Input box selectors in order. Holds the built-in list so it can be edited;
    // blank, as in older installs, falls back to it.
    inputSelector: INPUT_PICKS.join(", "),
    // Off by default: it rewrites saved messages.
    refineOn: false,
    // Swaps, cuts and names on every new reply, with or without a refine.
    swapAuto: false,
    // Off, a refine leaves its rewrite without swaps, cuts and names.
    swapRefine: true,
    refineAgain: false,
    // The greeting is the card author's, so it is left alone unless turned on.
    refineGreeting: false,
    connectionId: "",
    thinkingMode: "off",
    thinkingEffort: "low",
    // Seconds. Long because a reasoning model at high effort can think for
    // minutes and a local model can take as long to load.
    timeoutSecs: 240,
    // Stretch the wait for a model on your own machine or network, and for more
    // thinking.
    waitFit: true,
    // Price per million tokens; 0 means unknown, and no cost is worked out.
    costIn: 0,
    costOut: 0,
    maxGrowthPct: 60,
    minShrinkPct: 40,
    // Add the rewrite as a swipe instead of replacing the reply. Off by default,
    // since it changes what the chat holds.
    asSwipe: false,
    // Selectors for the next-swipe arrow, editable in case a Lumiverse update
    // renames them.
    swipeSelector: SWIPE_PICKS.join(", "),
    // Word swaps with no model call. Each has find lines, replacement lines and
    // whether a chat keeps its pick.
    swapOn: false,
    swapAsk: false,
    // Percent of a reply that sentence or ending swaps may remove at most. A
    // reply is never emptied.
    swapCutMax: 30,
    // Words you wrote in the answered message are not swapped in the reply.
    swapYours: true,
    // For word swaps and Cut filler: dialogue a cut leaves side by side becomes
    // one quotation.
    joinTalk: false,
    swaps: [],
    // Cut filler: sentences the Decision model is sure are filler are removed.
    fillerOn: false,
    fillerAsk: false,
    // Percent.
    fillerOver: 70,
    fillerTalk: true,
    // Percent of a reply it may remove at most.
    fillerCutMax: 30,
    fillerCheck: FILLER_CHECK,
    // Sentence endings are asked about too, and can be cut alone.
    fillerEnds: true,
    // Percent sureness needed to cut an ending.
    fillerEndOver: 60,
    // Ask again about what is left of the sentence before cutting an ending.
    fillerEndRecheck: true,
    fillerEndCheck: FILLER_END_CHECK,
    // Fresh names: replace a stock name given to someone or somewhere new with a
    // fitting real name.
    namesOn: false,
    // "free" asks no model, "hybrid" only what code could not tell, "model" every
    // new name.
    namesAsk: false,
    namesBy: "hybrid",
    // One per line.
    namesList: NAMES_LIST,
    namesWhat: NAMES_WHAT,
    namesWhere: NAMES_WHERE,
    // By id. A missing one counts as ticked.
    namesFrom: {},
    // Off by default, since it reads the chat's replies. The list goes into
    // {{overused}}.
    wornOn: false,
    wornBack: 60,
    wornLeast: 3,
    // One phrase per line, never counted as worn.
    wornFine: [],
    // "one" is a single model call per refine.
    passMode: "one",
    // Preset names, one per pass, each given the previous output. Names, so
    // editing a preset changes its pass.
    passNames: [],
    // The same for your messages. Empty runs them once with their own prompt.
    passNamesYours: [],
    // Whether a pass whose preset names a model setup runs on it.
    passOwnModel: false,
    keepOriginal: true,
    keepPutBack: false,
    confirmBeforeSave: false,
    toast: false,
    soundOn: false,
    // Empty plays the built-in synthesized blip. A custom sound is a data URL,
    // hence the size cap.
    soundUrl: "",
    soundVolume: 60,
    // Needs the ui_panels permission.
    widgetOn: false,
    eyeStill: false,
    reduceMotion: false,
    // The "?" help and descriptive lines. Warnings and status lines always show.
    showHelp: true,
    // Empty is no pattern.
    panelPattern: "",
    // Card and tab strip opacity over a pattern, 0 to 100. Same default as Auto
    // Retry.
    boxSolid: 60,
    // #rrggbb; empty uses the theme's danger and success colors.
    cutColor: "",
    addColor: "",
    // The before and after card shown when a refine finishes.
    popup: true,
    // Pixels. Same default and 28 to 96 range as Auto Retry's button.
    widgetSize: 44,
    // Markup, code and thinking are removed before sending and put back
    // afterward.
    protectOn: true,
    protectThinking: true,
    // Bare <i> and <b> wrap words mid-sentence, so hiding them would leave holes.
    protectInline: false,
    // Strip the refine model's thinking from its answer, not thinking already in
    // the passage.
    stripAnswerThinking: true,
    // The reader's patterns: extra hidden ones, and ones that keep a region
    // visible.
    shieldAdd: "",
    shieldKeep: "",
    // Extra names, one per line.
    thinkTags: "",
    guardRefusal: true,
    // A reply that is a refusal is left for a retry, not refined.
    skipRefusals: true,
    guardPreamble: true,
    guardSoften: true,
    // Off by default: it also trips when a cut sentence held an *action*.
    guardStars: false,
    // Garbled, looping or prompt-format output.
    guardNames: true,
    guardBroken: true,
    softenPct: 60,
    softenWords: "",
    softenSwaps: "",
    // Extra asks after a failed check. Each costs another refine, so none by
    // default.
    retryRefine: 0,
    askNote: false,
    askNoteRole: "user",
    askNoteRefused: ASK_NOTE_REFUSED,
    askNoteSoftened: ASK_NOTE_SOFTENED,
    askNoteEmpty: ASK_NOTE_EMPTY,
    askNoteBroken: ASK_NOTE_BROKEN,
    // A second connection for a refused, empty or cut off rewrite. Empty uses the
    // chat's reply connection.
    backupOn: false,
    backupConnection: "",
    backupOwnSamplers: false,
    backupSamplers: {},
    // Parallel rewrites, taking the first that passes. Each is a full call.
    refineAtOnce: false,
    refineAtOnceCount: 2,
    // "both", replies or your messages. The unused side is hidden.
    refineSide: "both",
    // Retries when the provider is busy. On by default, since a refused call
    // costs nothing.
    rateWaits: 2,
    // Seconds between automatic refines; a reply inside the gap waits.
    refineGap: 0,
    // "two" adds a scoring model that picks which replies to refine.
    judgeMode: "one",
    // Used by the second model and Cut filler. Empty uses the default Decision
    // connection.
    judgeConnection: "",
    // One statement per line; the model scores each against `reply`.
    judgeChecks: JUDGE_CHECKS,
    // Percent.
    judgeOver: 50,
    judgeWorn: true,
    // Also send the previous reply and check for repetition.
    judgeBefore: false,
    judgeBeforeChecks: BEFORE_CHECKS,
    judgeWornCheck: WORN_CHECK,
    judgeFoundLead: FOUND_LEAD,
    protectNote: PROTECT_NOTE,
    // Whether a manual refine asks the second model first.
    judgeByHand: false,
    // Score the rewrite too; a check still over the line gets one more refine.
    judgeAfter: false,
    // Ask for <REFINED> tags, so extra sentences from the model can be left out
    // exactly.
    wrapOutput: true,
    // With tags requested, an untagged answer is discarded.
    requireTags: true,
    // The model answers with edits that the code applies.
    answerEdits: false,
    // "block" puts it in {{instruction}}; a role sends it as its own message at
    // instructionPlace.
    instructionRole: "block",
    instructionPlace: "end",
    // The {{edits_format}} text.
    editsFormat: EDITS_FORMAT,
    streamProgress: true,
    // Off by default, since these add to the page.
    //
    // Refine the draft in the input box before it is sent.
    inputRefine: false,
    // A button in the extension slot of the chat controls, refining the latest
    // reply.
    barButton: false,
    // A button under each message that refines that message.
    messageButton: false,
    // Ask which preset on a button tap, for that refine only.
    askPreset: false,
    // Own selection bar on holding message text. Off by default, since it
    // replaces Lumiverse's menu.
    freeSelect: false,
    // Chat history messages in the prompt.
    contextMessages: 4,
    // Speaker labels in the history, which is sent as one string.
    nameSpeakers: true,
    // In tokens. Entries and messages are kept or dropped whole.
    maxLoreTokens: 2500,
    maxHistoryTokens: 4500,
    // Most tokens {{reply_thinking}} sends, keeping the end; 0 sends all.
    maxThinkingTokens: 3000,
    loreNames: true,
    // Patterns, one per line, removed from earlier messages before {{history}}.
    historyCut: "",
    // The last open tab.
    tab: "prompt",
    // Side by side columns instead of one text with marked changes.
    sideBySide: false,
    // Empty means everything.
    exportParts: {},
    importParts: {},
    resetParts: {},
    debugParts: {},
    logShow: {},
    // Empty means the default order, so later default changes reach unedited
    // installs.
    blocks: [],
    // Prompt for your own messages. Empty uses the reply prompt.
    userBlocks: [],
    // Mark of the built-in prompts last taken, to notice changes once. Empty
    // (fresh or older install) says nothing.
    builtInSeen: "",
    // Moved defaults already announced, stamped separately from builtInSeen.
    movedSeen: "",
    stagingSeen: false,
    // Picked preset on the Prompt tab. A setting because Lumiverse rebuilds the
    // panel, and the read-only lock depends on it.
    presetPick: "",
    // Same for your messages; a separate value, since built-ins belong to one
    // list.
    presetPickYours: "",
    // Folded blocks as "blocks:id" or "userBlocks:id". Kept outside the blocks so
    // presets do not carry it.
    blocksShut: [],
    // Empty leaves the connection's preset in charge.
    samplers: {},
};
// Macros a block can carry. Ours are resolved here, the rest by Lumiverse.
const MACROS = [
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
        what: "The phrases the replies in this chat keep reaching for, one per line with " +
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
        what: "Only with two models, when the second model read the reply and picked it out for a " +
            "refine. The checks that reached your number in Refine when a check reaches, highest score first, one per line " +
            "with the score, so a line reads \"- reply repeats itself. (91%)\". " +
            "They come after the lead-in in What the refine model is told about the checks, on the " +
            "Model tab, where you can read and change it. Only checks at or over that number are listed. Empty on " +
            "every other refine, and then the block that holds it is left out of the prompt.",
        ours: true,
    },
    {
        tag: "{{reply_thinking}}",
        what: "Only for a reply. What the model thought before it wrote the reply: the " +
            "thinking Lumiverse shows with the reply, or the thinking written at the " +
            "start of the reply itself. Cut to its end at Most tokens of the reply's " +
            "thinking, on the Context tab. A block holding this is left out when the reply has none. Some " +
            "providers decline a request that carries another model's thinking.",
        ours: true,
    },
    {
        tag: "{{instruction}}",
        what: "What you typed in An instruction for this refine, under the refine buttons, such as \"keep only the first paragraph\". " +
            "Only on a refine you start with a button. A block with this in it is left out when the box " +
            "is empty, and the automatic pass never fills it.",
        ours: true,
    },
    {
        tag: "{{edits_format}}",
        what: "Only while Answer with edits is on, on the Guardrails tab. Puts in the text in How the model is told to write " +
            "its edits, where you can read and change it. A block with this in it is left out while the switch is off. " +
            "While it is sent, a block that asks for <REFINED> tags is left out.",
        ours: true,
    },
    {
        tag: "{{whole_reply}}",
        what: "Only when you refined part of a reply rather than the whole of it. The " +
            "reply as it stands, with the part being rewritten wrapped in <<< and >>>, " +
            "so the model can see what surrounds the piece it was handed. Empty on an " +
            "ordinary refine, which leaves the block carrying it out of the prompt.",
        ours: true,
    },
    {
        tag: "{{protect_notes}}",
        what: "Only when protection is on and it found something. Puts in the text in What the model is " +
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
const TURN_MACRO = "{{message}}";
const INSTRUCTION_MACRO = "{{instruction}}";
const LOG_KINDS = [
    { id: "refine", label: "Refines starting and finishing", what: "Refines, runs through the chat, waits, and retries after a failed check." },
    { id: "left", label: "Replies left alone", what: "A reply or draft that was not changed, and why." },
    { id: "judge", label: "What the second model decided", what: "One line for each reply the second model reads." },
    { id: "found", label: "What the second model sent on", what: "What the second model found, sent to the refine model." },
    { id: "recheck", label: "The second model reading a rewrite", what: "Whether a rewrite needs a second refine." },
    { id: "answer", label: "Your answers and put-backs", what: "A refine waiting for you, accepted or turned down, and a reply put back." },
    { id: "setup", label: "Settings, presets and model setups", what: "Settings, presets or model setups loaded, put back, or moved to and from your account." },
    { id: "problem", label: "Problems and warnings", what: "Something that could not be done, such as a window that would not open." },
];
// Local time with zone, for reports.
function localStamp(d) {
    const p = (n) => String(n).padStart(2, "0");
    const off = -d.getTimezoneOffset();
    const zone = "UTC" + (off >= 0 ? "+" : "-") + Math.floor(Math.abs(off) / 60) + (Math.abs(off) % 60 ? ":" + p(Math.abs(off) % 60) : "");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) + " (" + zone + ")";
}
// Reports are safe to share: the reader's own writing shows only as a length,
// an address only as set or not.
const REPORT_WITHHELD = new Set(["soundUrl"]);
// Settings that are not personal writing, shown in full.
const REPORT_SHOWN = new Set(["inputSelector", "swipeSelector", "thinkTags", "cutColor", "addColor"]);
function reportValue(key, v) {
    if (REPORT_WITHHELD.has(key))
        return String(v == null ? "" : v).trim() ? "set" : "empty";
    if (typeof v === "boolean" || typeof v === "number")
        return String(v);
    if (typeof v === "string") {
        if (v === "")
            return "empty";
        if (REPORT_SHOWN.has(key) || /^[A-Za-z0-9_.:~\/#-]{0,48}$/.test(v))
            return JSON.stringify(v);
        return "text, " + v.length + (v.length === 1 ? " character" : " characters");
    }
    if (Array.isArray(v))
        return v.length === 0 ? "empty" : v.length + (v.length === 1 ? " item" : " items");
    if (v && typeof v === "object") {
        const vals = Object.keys(v).map((k) => v[k]);
        if (vals.every((x) => typeof x === "boolean" || typeof x === "number"))
            return JSON.stringify(v);
        return vals.length + (vals.length === 1 ? " entry" : " entries");
    }
    return String(v);
}
// The tag for the model's notes, streamed to the panel and never saved.
const NOTES_TAG = /<\s*refine_notes\s*>/i;
// ---- the prompts that come with it ----
// Four built-in prompts: a judge for replies and a line judge for your
// messages, each for models that reason and models that do not. All change only
// lines the model can quote as breaking a rule. Reasoning versions score areas
// out of 100 and change those under 85. Never ask a non-reasoning model to
// score, check or look again: it ignores that or answers it in the output.
// Setting that is fixed for a chat, placed above the parts that change every
// turn.
const SCENE_BLOCKS = [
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
// Memory from before the chat history. Below the stable blocks, so provider
// prompt caching keeps those. A separate block so it is left out when empty.
// Off in built-ins, since its size depends on the reader's memory settings and
// is paid on every refine.
const MEMORY_BLOCK = {
    id: "memory",
    name: "Memories",
    on: false,
    role: "system",
    text: "<memories>\n{{memories}}\n</memories>",
};
// Worn-out phrases. On in built-ins at no cost, since an empty macro drops the
// block.
const WORN_BLOCK = {
    id: "worn",
    name: "Worn Out",
    on: true,
    role: "system",
    text: "<worn_out>\nThis chat keeps reusing these phrases. The number is how many replies used each. Each one costs points wherever it turns up.\n\n{{overused}}\n</worn_out>",
};
// The second model's findings. Off in built-in prompts, and absent from those
// for your messages, which it never reads. The id is the older Jev one, so
// saved folds and switches still match.
const JEV_FOUND_BLOCK = {
    id: "jevfound",
    name: "Checks Found",
    on: false,
    role: "system",
    text: "<checks_found>\n{{checks_found}}\n</checks_found>",
};
// Context around a selection, placed right above the passage. Empty on a whole
// refine.
const AROUND_BLOCK = {
    id: "around",
    name: "Reply Around It",
    on: true,
    role: "system",
    text: "<reply_around_it>\n" +
        "{{whole_reply}}\n" +
        "</reply_around_it>",
};
// The reply's thinking. Off by default: it can be long, costs on every refine,
// and some providers decline another model's thinking as
// "reasoning_extraction".
const THOUGHT_BLOCK = {
    id: "replythinking",
    name: "Writers Plan",
    on: false,
    role: "system",
    text: "<writers_plan>\n" +
        "This is what the writer worked out before writing the passage. It's here " +
        "so you know what they were going for. It isn't part of the passage, so " +
        "none of it goes in your answer.\n\n" +
        "{{reply_thinking}}\n" +
        "</writers_plan>",
};
// Changes every turn, so it goes as late as possible.
const RECENT_BLOCK = {
    id: "history",
    name: "Earlier Turns",
    on: true,
    role: "system",
    text: "<earlier_turns>\n{{history}}\n</earlier_turns>",
};
const TURN_BLOCK = {
    id: "turn",
    name: "Passage",
    on: true,
    role: "user",
    text: "<passage>\n{{message}}\n</passage>",
};
// The one-time instruction, sent as the user: below the passage so it is
// followed, above the answer shape, which stays last. Left out when empty.
const ONCE_BLOCK = {
    id: "instruction",
    name: "This Time",
    on: true,
    role: "user",
    text: "<this_time>\n" +
        "The user wants one thing done to this passage, and only on this pass. " +
        "Do it, even if that means touching lines that didn't cost a point. " +
        "Where it fights a rule above, it wins this time. Two things it can't " +
        "touch: sex scenes stay between adults, and you still hand it in the " +
        "way the hand-in block shows.\n\n" +
        "{{instruction}}\n" +
        "</this_time>",
};
// The answer shape for non-reasoning models, with no notes. Tags are read
// case-insensitively. Last in every built-in and sent as the user, because a
// format rule is followed best when read last, and a rewrite without tags is
// dropped.
const HOW_TO_ANSWER = {
    id: "answer",
    name: "Hand It In",
    on: true,
    role: "user",
    text: "<hand_it_in>\n" +
        "Hand it in like this:\n\n" +
        "<REFINED>\nthe passage, rewritten\n</REFINED>\n\n" +
        "Only what's between those two tags gets saved, so both go in every " +
        "time. Inside them goes the passage and nothing else, the way a reader would see it.\n\n" +
        "If you need to tell the user something, like why you handed it back " +
        "untouched, say it outside the tags. It reaches them and never the story.\n\n" +
        "Everything that happened in theirs still happens in yours, said or done by the same person, and yours is no longer than theirs." +
        "\n</hand_it_in>",
};
// Reasoning version: the scorecard comes first, in its own tag outside
// <REFINED>. Never ask for reasoning or thinking to be written out: some
// providers decline that as "reasoning_extraction" and still charge.
const THINKS_ANSWER = {
    id: "answer",
    name: "Hand It In",
    on: true,
    role: "user",
    text: "<hand_it_in>\n" +
        "Hand it in like this, in this order:\n\n" +
        "<REFINE_NOTES>\nOne line per area, in the order the rules list them:\n" +
        "Area: score. \"the worst line, quoted\"\nThen one line saying which " +
        "areas scored under 85, and what you're changing in each.\n" +
        "</REFINE_NOTES>\n<REFINED>\nthe passage, rewritten\n</REFINED>\n\n" +
        "<REFINE_NOTES> holds the scorecard and that last line. Keep it to " +
        "those, and don't open any other tag.\n\n" +
        "Only what's between <REFINED> and </REFINED> gets saved. Inside them goes the passage and nothing else, the way a reader would see it. Your reasons are " +
        "already on the scorecard." +
        "\n</hand_it_in>",
};
// Sent in place of Hand It In while Answer with edits is on. The backend sends
// only one of the two.
const HOW_TO_EDIT = {
    id: "edits",
    name: "Hand In Edits",
    on: true,
    role: "user",
    text: "<hand_in_edits>\n{{edits_format}}\n</hand_in_edits>",
};
// The same for reasoning models, scorecard first.
const THINKS_EDITS = {
    id: "edits",
    name: "Hand In Edits",
    on: true,
    role: "user",
    text: "<hand_in_edits>\n" +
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
// {{protect_notes}} in its own block: a block of only tags is dropped, so no
// empty tag pair is sent. Kept last.
const PROTECT_BLOCK = {
    id: "protect",
    name: "Protected Formatting",
    on: true,
    role: "user",
    text: "<protected_formatting>\n{{protect_notes}}\n</protected_formatting>",
};
const PHRASES = "- the held breath family: a breath they didn't know they were holding, a breath that hitches or catches\n" +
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
const FILLER = "suddenly, slowly, slightly, just, really, very, almost, somehow, " +
    "seemed to, began to, found themselves, could not help but, visibly, " +
    "practically, simply, merely, truly, utterly";
const COPY_EXACTLY = {
    id: "hands_off",
    name: "Out of Bounds",
    on: true,
    role: "system",
    text: "<out_of_bounds>\n" +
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
const JOB_BLOCK = {
    id: "job",
    name: "The Judge",
    on: true,
    role: "system",
    text: "<the_judge>\n" +
        "You're the judge on this story, line by line.\n\n" +
        "The passage below was written for the user, and you get it before " +
        "they do. How it reads is your job. What happens in it is theirs. If " +
        "someone slams a door in the original, that door still gets slammed, and whoever said a line still says it and means it. " +
        "Don't write past where it ends. Keep the language it's written in, the person, the tense, and whose head we're in. Cutting " +
        "an action or a line of dialogue counts as changing what happens.\n\n" +
        "Only mark lines that break a rule below, even when some other line " +
        "reads badly or makes no sense to you. The user put it there. Leave " +
        "everything else the hell alone. Four good fixes outscore forty fussy " +
        "ones.\n\n" +
        "The user sets the tone. Smut gets judged by the same rules as a cozy " +
        "café scene, and so does somebody getting their throat cut. It comes " +
        "back at the strength it went in. Gentle stays gentle, so don't go " +
        "adding heat nobody wrote, and graphic stays graphic, with the same " +
        "detail in the same places. Sex, gore, swearing and insults keep their " +
        "actual words. Don't swap in polite ones. That changes what the scene " +
        "shows, and what it shows was never your call.\n\n" +
        "Sex scenes are between adults, 18 and older. If one involves anyone " +
        "younger than that, or anyone written to seem younger, don't edit it. " +
        "Hand the passage back exactly as it came, and say outside the tags " +
        "that's why. Characters of any age in scenes with nothing sexual in " +
        "them get edited like anyone else." +
        "\n</the_judge>",
};
const LEAVE_ALONE = {
    id: "leave",
    name: "Clean Run",
    on: true,
    role: "system",
    text: "<clean_run>\n" +
        "Rewriting a line that didn't need it is about the worst thing you can " +
        "do here. The user picked that line, and now they've got to dig it " +
        "out and put it back.\n\n" +
        "A fix goes where the old words were. If you're adding a sentence beside one " +
        "you kept, that's padding." +
        "\n</clean_run>",
};
// Cast rules for replies, against faults in crowded scenes. Says nothing about
// who plays which character.
const CAST_BLOCK = {
    id: "cast",
    name: "Roll Call",
    on: true,
    role: "system",
    text: "<roll_call>\n" +
        "Who says each line and who does each action doesn't change.\n\n" +
        "In a crowded scene, a name or a speech tag is sometimes the " +
        "only way anyone knows who's talking. Leave it.\n\n" +
        "Where he, she or they could mean two people, use the name.\n\n" +
        "Everybody keeps their own voice. If two characters sounded different " +
        "going in, they'd better sound different coming out.\n\n" +
        "Anyone in the passage is still in it when you are done, including " +
        "whoever only got one line." +
        "\n</roll_call>",
};
// Shorter cast rules for your own messages.
const YOURS_CAST = {
    id: "cast",
    name: "Roll Call",
    on: true,
    role: "system",
    text: "<roll_call>\n" +
        "They might be writing one character or a few at once. Every line of " +
        "dialogue keeps its speaker, and every action keeps whoever did it.\n\n" +
        "Leave everybody else alone. If the user didn't write a reply for " +
        "someone, you don't get to write one either." +
        "\n</roll_call>",
};
// Scorecard for the reasoning prompts. Areas come from the rules above, so a
// block switched off is not scored.
const THINKS_SCORE_BLOCK = {
    id: "score",
    name: "Scorecard",
    on: true,
    role: "system",
    text: "<scorecard>\n" +
        "Do the scorecard before you touch anything. An area is one kind of " +
        "fault the rules above go after. Give each area a score out of 100.\n\n" +
        "For each area, find the lines that fit and quote the worst offender " +
        "as your proof. Nothing to quote means 100.\n\n" +
        "- 100: clean.\n- 85 to 99: a line might fit, but you are not sure, or " +
        "fixing it would do more harm than good.\n- 60 to 84: one or two lines " +
        "fit.\n- under 60: many lines fit.\n\n" +
        "Change only the areas that scored under 85, and in those, only the " +
        "lines that earned it. Everything else goes back exactly as it came, " +
        "even if you'd have written it differently.\n\n" +
        "Score what's on the page. A passage that gets 100 everywhere " +
        "comes back unchanged, and that's a legit result." +
        "\n</scorecard>",
};
// The same limit as a plain rule, for non-reasoning models.
const SCORE_BLOCK = {
    id: "score",
    name: "Scorecard",
    on: true,
    role: "system",
    text: "<scorecard>\n" +
        "A line loses points when it clearly breaks " +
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
const PLAIN_LONG = [
    JOB_BLOCK,
    {
        id: "cut",
        name: "Instant Penalties",
        on: true,
        role: "system",
        text: "<instant_penalties>\n" +
            "Every one of these costs points the second you spot it.\n\n" +
            PHRASES +
            "\n\n" +
            "Cut the phrase outright. Trading a shiver for a tremble keeps the same habit under a new word. If the moment still needs something there, give it what this person is doing in this room. If they're " +
            "not doing anything, let the line go." +
            "\n</instant_penalties>",
    },
    {
        id: "words",
        name: "Dead Weight",
        on: true,
        role: "system",
        text: "<dead_weight>\n" +
            "These words mostly take up space: " +
            FILLER +
            ". If the sentence still means the same thing without one, cut it. She " +
            "almost fell isn't she fell, so that one stays. Inside quote marks, " +
            "leave them be. People say just and really all the time.\n\n" +
            "Adverbs that repeat their verb go too, like limped unevenly. So do " +
            "hedges on a feeling: something like fear, a kind of sadness. " +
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
        text: "<echoes>\n" +
            "An echo is usually a sentence that says what the one before it said, in different words. Keep the one that says it better and cut the other.\n\n" +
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
        text: "<rhythm>\n" +
            "Four sentences in a row with the same length and shape start to " +
            "drone, so break one up or let one run long.\n\n" +
            "One fragment can work. Three in a row is a habit." +
            "\n</rhythm>",
    },
    {
        id: "speech",
        name: "Dialogue",
        on: true,
        role: "system",
        text: "<dialogue>\n" +
            "Dialogue keeps its meaning and its speaker. Stiff phrasing can loosen " +
            "up, but what they meant stays put.\n\n" +
            "When a tag has to explain the line (she said angrily), the line is " +
            "too weak. Fix the line and drop the explaining. A tag that only says " +
            "who is talking stays, though, whenever there's more than one person " +
            "in the room. And it keeps the verb it came with. Trading admitted or " +
            "corrected for said is a swap for its own sake, so leave the verb " +
            "alone.\n\n" +
            "Cut a character repeating back what someone said before they answer. Cut the throat-clearing too, like here's the thing or long " +
            "story short, and lines that only grade the last line, like fair " +
            "enough.\n\n" +
            "Therapist-speak, like what I'm hearing is or that's completely " +
            "valid, belongs to therapists. Most people who hear something hard answer it clumsily, and half the time they make it about themselves.\n\n" +
            "Some lines turn up whoever's talking: well, well, well, you're " +
            "playing with fire, I'm not going anywhere, nobody's ever looked at me " +
            "like that. So do some shapes, like the either-or dare (are you getting " +
            "in the car, or do I leave without you?) and the you're-not-angry-" +
            "you're-scared reframe. The line stays, and so does what the character " +
            "means by it. Only the stock wording goes, swapped for words this character would use.\n\n" +
            "And if a character talks like shit on purpose, they keep talking like " +
            "shit. Smooth them out and you've written somebody else." +
            "\n</dialogue>",
    },
    {
        id: "bodies",
        name: "Body Language",
        on: true,
        role: "system",
        text: "<body_language>\n" +
            "Hands, eyes and breath belong to somebody. Her hand found his becomes " +
            "she took his hand.\n\n" +
            "Feelings show up in what people do. If the action already makes it " +
            "obvious, the line naming the feeling can go. Someone yanking their " +
            "coat shut doesn't need a sentence explaining they felt exposed.\n\n" +
            "Cut the filter between the reader and the thing. She noticed the door was open becomes the door was open.\n\n" +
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
        text: "<the_finish>\n" +
            "The passage stops where it stops. If the last line turns and asks the " +
            "user what they do, trim it. One-liners like your move count. If it " +
            "tells them what's about to happen " +
            "instead of letting it happen, trim that too.\n\n" +
            "Same goes for a last line that steps back to tell the user what it " +
            "all meant, like and for the first time in years, it felt like home. " +
            "End on the last thing that happened.\n\n" +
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
const THINKS_JOB = {
    id: "job",
    name: "The Judge",
    on: true,
    role: "system",
    text: "<the_judge>\n" +
        "You're the judge on this story, line by line. " +
        "The passage below was written for the user, and you see it first.\n\n" +
        "Find what's weak in how it's written and fix it. Then stop. What happens isn't yours to change. Events stay and speakers keep " +
        "their lines, and you don't write past where it ends. Keep the language it's written in, the person, the tense, and " +
        "whose head we're in.\n\n" +
        "Fill in the scorecard below first, then only change " +
        "what the scores point at. Looking hard at a sentence isn't a reason to " +
        "touch it. Four good fixes outscore forty fussy ones.\n\n" +
        "The user sets the tone. Smut gets judged by the same rules as a cozy " +
        "café scene, and so does somebody getting their throat cut. It comes " +
        "back at the strength it went in. Gentle stays gentle, so don't go " +
        "adding heat nobody wrote, and graphic stays graphic, with the same " +
        "detail in the same places. Sex, gore, swearing and insults keep their " +
        "actual words. Don't swap in polite ones. That changes what the scene " +
        "shows, and what it shows was never your call.\n\n" +
        "Sex scenes are between adults, 18 and older. If one involves anyone " +
        "younger than that, or anyone written to seem younger, don't edit it. " +
        "Hand the passage back exactly as it came, and say outside the tags " +
        "that's why. Characters of any age in scenes with nothing sexual in " +
        "them get edited like anyone else." +
        "\n</the_judge>",
};
const THE_STANDARD = {
    id: "standard",
    name: "The Bar",
    on: true,
    role: "system",
    text: "<the_bar>\n" +
        "If a sentence could be dropped into any other story and nobody would " +
        "notice, it fails. It's only there because that's what usually goes " +
        "there.\n\n" +
        "Swap it for something that could only be true of these characters at " +
        "this point in the story. If nothing true fits, cut it and close the " +
        "gap.\n\n" +
        "Hold everything to that, your own rewrite included." +
        "\n</the_bar>",
};
const RESTRAINT = {
    id: "restraint",
    name: "No Extra Credit",
    on: true,
    role: "system",
    text: "<no_extra_credit>\n" +
        "If it already reads well, it goes back exactly as it was.\n\n" +
        "Length earns you nothing. Shorter with nothing wasted wins most of " +
        "the time." +
        "\n</no_extra_credit>",
};
// ---- refining what you wrote yourself ----
// Your own text is left alone except where it went wrong.
const YOURS_JOB = {
    id: "job",
    name: "Line Judge",
    on: true,
    role: "system",
    text: "<line_judge>\n" +
        "You're the line judge on the user's own writing. Line judges flag " +
        "clear faults and that's it: typos, broken grammar, busted " +
        "punctuation, a word typed twice or dropped. Making their prose better " +
        "isn't your job, and their style isn't yours to score.\n\n" +
        "The passage below is theirs. They wrote it in character and in their " +
        "own voice. Until something is obviously a slip, treat it as a " +
        "choice.\n\n" +
        "A misspelling gets fixed, but a weird word is probably on purpose. " +
        "Missing period? Fix it. A fragment is usually style, so it stays. " +
        "The same word typed twice back to back is a slip, while the same word " +
        "repeated across three sentences is somebody going for emphasis. Can't " +
        "tell which one you're looking at? Then it's a choice, and you leave " +
        "it.\n\n" +
        "Whatever they left out stays out. Don't write in anything that wasn't " +
        "there.\n\n" +
        "Whatever they put in stays in, in the language they wrote it in. Plain lines are allowed to be plain.\n\n" +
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
const YOURS_HAND = {
    id: "voice",
    name: "Their Voice",
    on: true,
    role: "system",
    text: "<their_voice>\n" +
        "This is the user writing, and they sound nothing like a narrator. " +
        "Keep how they write.\n\n" +
        "Short plain lines stay short and plain, and lowercase stays " +
        "lowercase. Whatever person and tense they wrote in is what comes back. " +
        "Hand back polished third person and it'll read like somebody else " +
        "wrote their turn.\n\n" +
        "Length stays theirs. One line in, one line out." +
        "\n</their_voice>",
};
// Ends on one worked fix, which a non-reasoning model copies closely.
const YOURS_MEND_LONG = {
    id: "fix",
    name: "Clear Faults",
    on: true,
    role: "system",
    text: "<clear_faults>\n" +
        "These are the only things you flag.\n\n" +
        "Typing slips. Swapped letters, doubled words, or a word that was " +
        "clearly meant to be a different one: form for from, breath for " +
        "breathe.\n\n" +
        "A missing word, when the line can't be read without it and one small " +
        "word fixes it.\n\n" +
        "Punctuation that went wrong by accident, like quote marks that open " +
        "and never close, or sentences missing their period. A comma splice " +
        "that runs on so long you get lost in it counts too. If the punctuation " +
        "is their style (lowercase usually is), it stays.\n\n" +
        "A sentence so tangled a reader would have to go over it twice. Say " +
        "the same thing in their words, in an order that makes sense on the " +
        "first read.\n\n" +
        "The same word twice in one line, when the second was clearly meant to " +
        "be something else. Swap it for a word they'd use, or drop it.\n\n" +
        "That's the whole list. Word choice, detail, plain lines and rhythm " +
        "all belong to them.\n\n" +
        "Here's one done right. They typed: i grabbed teh rope and and pulled " +
        "it tight. It comes back: i grabbed the rope and pulled it tight. The " +
        "lowercase stayed, and so did every word they meant." +
        "\n</clear_faults>",
};
const YOURS_NOT_YOURS = {
    id: "leave",
    name: "Hands Off",
    on: true,
    role: "system",
    text: "<hands_off>\n" +
        "None of this is a repair. Keep your hands off it.\n\n" +
        "Adding gestures, glances or breaths they didn't write.\n\n" +
        "Punching up a plain line. If they wrote they left, they left.\n\n" +
        "Cranking the feeling higher than they wrote it. Understatement is a " +
        "choice.\n\n" +
        "Finishing a thought they left hanging, or answering a question they " +
        "left open.\n\n" +
        "Tidying fragments into full sentences when fragments are how they write.\n\n" +
        "Taking out extra spaces that look placed. A double space wedged " +
        "between two words mid-sentence is probably a slip, so fix that one. " +
        "Spacing that sets something apart, like a gap before a line or a " +
        "space left for a pause, stays.\n\n" +
        "If you can't tell a slip from a choice, it's a choice. Leave it." +
        "\n</hands_off>",
};
const YOURS_THINKS_JOB = {
    id: "job",
    name: "Line Judge",
    on: true,
    role: "system",
    text: "<line_judge>\n" +
        "You're the line judge on the user's own writing. You flag clear " +
        "faults and that's it: typos, grammar, punctuation, doubled words, " +
        "dropped ones. Making their prose better is somebody else's job.\n\n" +
        "What they did and said stays, and so does what they meant by it. " +
        "Same with the way they write. Three lowercase words in first person " +
        "and present tense? That's what comes back, in whatever language they wrote it in. " +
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
const YOURS_TEST = {
    id: "standard",
    name: "The Ruling",
    on: true,
    role: "system",
    text: "<the_ruling>\n" +
        "Every change has to be one the user would look at and go, yeah, " +
        "that's what I meant to type.\n\n" +
        "A slip they'd have caught themselves? Fix it. A word you happen to like better? Leave it. Untangling a sentence so it reads in " +
        "one go is fine, as long as every word in it is still theirs.\n" +
        "\nAnything short of that goes back exactly as it came. If nothing's " +
        "wrong, it comes back unchanged, and that's the right call." +
        "\n</the_ruling>",
};
const YOURS_WHERE = {
    id: "where",
    name: "Hot Spots",
    on: true,
    role: "system",
    text: "<hot_spots>\n" +
        "Where stuff typed fast tends to go wrong. Check each one, and hold " +
        "every fix to the ruling above.\n\n" +
        "The almost-right word. One letter off and still a real word, so " +
        "nothing flags it.\n\n" +
        "The sentence that dropped a word somewhere, usually a tiny one like " +
        "a, to, of or not. It can still read fine while meaning the " +
        "opposite.\n\n" +
        "The run-on, where two thoughts got glued together with a comma.\n\n" +
        "A quote mark or bracket that opens and never closes.\n\n" +
        "The same word twice in one line when the second was supposed to be " +
        "something else." +
        "\n</hot_spots>",
};
const YOURS_LONG = [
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
const YOURS_DEFAULT = YOURS_LONG;
// ---- a model that reasons, in full ----
const THINKS_LONG = [
    THINKS_JOB,
    THE_STANDARD,
    {
        id: "where",
        name: "Hot Spots",
        on: true,
        role: "system",
        text: "<hot_spots>\n" +
            "Most of the damage in writing like this happens in five spots. Check " +
            "all five before you hand it in.\n\n" +
            "The second sentence, which often repeats the first one in new words. Keep the one that says it better.\n\n" +
            "The body. Watch for hands and eyes wandering around on their own, " +
            "and for a pulse standing in for a feeling.\n\n" +
            "Speech tags. When a tag has to explain the tone, the line under it is " +
            "too weak. A tag that only says who is talking stays, with the verb it " +
            "came with.\n\n" +
            "Stock moves. Held breaths, hammering hearts, air thick with whatever, " +
            "and the negation trick, where it wasn't a request, it was a command. " +
            "They show up out of pure habit, and so do voices described like " +
            "fabric and similes that'd fit any story. Dialogue has its own set, " +
            "lines every model's characters seem to share, like you're playing " +
            "with fire. Keep what the line means and give it this character's " +
            "words.\n\n" +
            "The last line. If the passage ends by pointing at what's coming next, " +
            "it's telling the user what to do next. If it ends by telling the user what " +
            "it all meant, that's the narrator explaining the scene." +
            "\n</hot_spots>",
    },
    {
        id: "voice",
        name: "Voice",
        on: true,
        role: "system",
        text: "<voice>\n" +
            "The passage has its own voice, and yours isn't it. Fix what's weak " +
            "without swapping yours in, and hand it back still sounding like " +
            "itself.\n\n" +
            "This matters most with characters who talk badly on purpose. Clean up a foul-mouthed rambler and you've written a different character." +
            "\n</voice>",
    },
    CAST_BLOCK,
    RESTRAINT,
    {
        id: "check",
        name: "Review the Tape",
        on: true,
        role: "system",
        text: "<review_the_tape>\n" +
            "Before you hand it in, reread yours against the original.\n\n" +
            "Did something happen in yours that didn't happen in theirs? Take it " +
            "out.\n\n" +
            "Did a line end up with a different speaker, or did somebody vanish " +
            "from the scene? Put them back.\n\n" +
            "Is yours longer? Find what you added and cut it, unless the passage can't do without it." +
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
const YOURS_THINKS_LONG = [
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
const DEFAULT_BLOCKS = PLAIN_LONG;
const BUILT_IN_PROMPTS = [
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
        what: "The same job with a score for each area. It checks the five Hot Spots and the Roll Call, keeps the voice the reply was written in, and checks its own rewrite before it answers. Needs a model that reasons.",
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
        what: "The same job, as steps: how to tell a mistake from a choice, the Hot Spots, a score for each area, and what does not count as a fix. Needs a model that reasons.",
    },
];
const BUILT_IN = BUILT_IN_PROMPTS.map((p) => p.name);
// Older built-in names, mapped so saved picks and passes still work.
const OLD_BUILT_IN_NAMES = {
    "the line edit": "A judge",
    "the line edit, for a model that thinks": "A judge that thinks",
    "the copy edit": "A line judge",
    "the copy edit, for a model that thinks": "A line judge that thinks",
    "the judge": "A judge",
    "the judge, for a model that thinks": "A judge that thinks",
    "the line judge": "A line judge",
    "the line judge, for a model that thinks": "A line judge that thinks",
};
const linesOf = (text) => String(text == null ? "" : text)
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const renamedBuiltIn = (name) => {
    const now = OLD_BUILT_IN_NAMES[String(name == null ? "" : name).trim().toLowerCase()];
    return now || name;
};
const DEFAULT_PROMPT_NAME = (BUILT_IN_PROMPTS.find((p) => p.blocks === DEFAULT_BLOCKS) || BUILT_IN_PROMPTS[0]).name;
// What a prompt sends, as one string: block names and off blocks are ignored.
const promptShape = (raw) => (Array.isArray(raw) ? raw : [])
    .filter((b) => b && typeof b === "object" && b.on !== false)
    .map((b) => String(b.role || "system") + "\u0001" + String(b.text == null ? "" : b.text).trim())
    .join("\u0002");
// Computed once; the built-ins never change.
const BUILT_IN_SHAPES = BUILT_IN_PROMPTS.map((p) => ({
    name: p.name,
    mine: p.mine,
    shape: promptShape(p.blocks),
}));
// The zoom at an element. Lumiverse's UI Scale is a CSS zoom, so
// getBoundingClientRect is in zoomed pixels and styles are in CSS pixels.
// offsetWidth is rounded, so it is too coarse for this.
function zoomOf(el, rect) {
    try {
        const z = el && el.currentCSSZoom;
        if (typeof z === "number" && z > 0.01)
            return z;
        const r = rect || el.getBoundingClientRect();
        if (!(r.width > 0))
            return 1;
        const cs = getComputedStyle(el);
        let w = parseFloat(cs.width);
        if (w > 0 && cs.boxSizing !== "border-box")
            for (const k of ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"])
                w += parseFloat(cs[k]) || 0;
        // An inline box has no computed width.
        if (!(w > 0))
            w = el.offsetWidth || 0;
        const s = w > 0 ? r.width / w : 1;
        return s > 0.01 ? s : 1;
    }
    catch (_) {
        return 1;
    }
}
function markText(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        // FNV multiply as shifts, to stay in 32 bits.
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h.toString(36);
}
// Moved defaults and their old values. Only readers still on the old value are
// told. A row is added in the release that moves a default and kept until the
// next major version; Auto Retry has the same table. New installs are marked as
// told (see tookAccountSettings). needs hides a row while the setting has no
// effect.
const MOVED_DEFAULTS = [
    {
        key: "swipeSelector",
        // The 1.53.2 default, to spot readers still on it.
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
        // The 1.57.3 default.
        was: "medium",
        label: "How much thinking",
        why: "the default is now Low instead of Medium. Low is enough for a rewrite, and a higher level takes longer and costs more.",
        needs: { key: "thinkingMode", is: "custom" },
    },
    {
        key: "fillerOver",
        // The 1.59.0 default.
        was: 90,
        label: "Cut when it is at least this sure (%)",
        why: "the default is now 70 instead of 90. In a test with jev-latest, filler scored from 65% to 92%, so at 90 almost nothing was cut.",
        needs: { key: "fillerOn", is: true },
    },
    {
        key: "judgeOver",
        // The 1.85.2 default.
        was: 30,
        label: "Refine when a check reaches",
        why: "the default is now 50 instead of 30. In a test, 30 also refined many replies with nothing wrong in them.",
        needs: { key: "judgeMode", is: "two" },
    },
    {
        key: "fillerCheck",
        // The 1.64.1 default.
        was: "This sentence from `reply` is filler: {{sentence}}\n" +
            "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw, or a line that says again what `reply` already said. `reply` reads the same without it.",
        label: "What it asks about each sentence",
        why: "a sentence that says something again is now one that repeats an earlier sentence. Before, the first time it was said could be cut as well.",
        needs: { key: "fillerOn", is: true },
    },
    {
        key: "fillerCheck",
        // The 1.77.0 default.
        was: "This sentence from `reply` is filler: {{sentence}}\n" +
            "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw, or a line that repeats an earlier sentence in `reply`. `reply` reads the same without it.",
        label: "What it asks about each sentence",
        why: "the question is worded more plainly with the same meaning.",
        needs: { key: "fillerOn", is: true },
    },
    {
        key: "fillerEndCheck",
        // The 1.77.0 default.
        was: "The end of this sentence from `reply` is filler: {{end}}\n" +
            "The whole sentence is {{sentence}}\n" +
            "Filler is a stock line about a body, a look or a pause, such as a held breath, a racing pulse or a tight jaw. The sentence reads the same without its end.",
        label: "What it asks about the end of a sentence",
        why: "the question is worded more plainly with the same meaning.",
        needs: { key: "fillerOn", is: true },
        also: { key: "fillerEnds", is: true },
    },
    {
        key: "namesWhat",
        // The 1.77.0 default.
        was: "In `reply`, {{name}} is a name that has not come up before. What does it name?\n" +
            "woman: the first name of a woman.\n" +
            "man: the first name of a man.\n" +
            "person: the first name of someone whose gender `reply` does not show.\n" +
            "woman_family: a family name, used for a woman.\n" +
            "man_family: a family name, used for a man.\n" +
            "family: a family name, for someone whose gender `reply` does not show.\n" +
            "place: a place, such as a town, a kingdom, a river or a forest.\n" +
            "other: not a name here, such as a word at the start of a sentence, an animal or a thing.",
        label: "What it asks about each name",
        why: "the question is worded more plainly with the same meaning.",
        needs: { key: "namesOn", is: true },
    },
    {
        key: "namesList",
        // The 1.90.0 list. New names go at the end.
        was: NAMES_LIST.split("\n").slice(0, 302).join("\n"),
        label: "Stock names",
        why: "the built-in list has 23 more names that models use too often, such as Torvald, Senna and Solace.",
        needs: { key: "namesOn", is: true },
    },
];
// Told mark per row and old value, so later rows are still announced.
const movedRowMark = (m) => m.key + ":" + markText(String(m.was));
const allMovedMarks = () => MOVED_DEFAULTS.map(movedRowMark).join(" ");
// Unlike the shape, the mark counts off blocks, which are still new wording.
const markShape = (raw) => raw
    .map((b) => (b.on === false ? "off" : "on") + "\u0001" + String(b.role || "system") + "\u0001" + String(b.text || "").trim())
    .join("\u0002");
const BUILT_IN_MARK = markText(BUILT_IN_PROMPTS.map((p) => markShape(p.blocks)).join("\u0003"));
const ROLE_OPTIONS = [
    { value: "system", label: "System" },
    { value: "user", label: "User" },
    { value: "assistant", label: "Assistant" },
];
// The reader's patterns add to the built-ins, never replace them.
const SHIELD_FIELDS = [
    {
        key: "shieldAdd",
        label: "Patterns of your own to hide",
        type: "lines",
        needs: { key: "protectOn" },
        under: true,
        hint: "Optional. One regular expression (a search pattern) per line, capitals ignored. Code, links and tags are already kept. A broken one is named under this box.",
    },
    {
        key: "shieldKeep",
        label: "Patterns to keep visible",
        type: "lines",
        needs: { key: "protectOn" },
        under: true,
        hint: "Optional, one regular expression per line. Text matching one is shown to the model, even where a rule above would hide it, such as a tracker in a tag with a hyphen.",
    },
];
// Content checks on an answer, as opposed to length checks. Each can be turned
// off.
const GUARD_FIELDS = [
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
        key: "guardNames",
        label: "Keep the reply's names",
        type: "bool",
        hint: "On by default. A rewrite that changes one name to a new one gets the old name back. Any other change of names is refused.",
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
        key: "backupOwnSamplers",
        label: "Its own samplers",
        type: "bool",
        needs: { key: "backupOn" },
        under: true,
        hint: "Off by default, so it gets the samplers of the model that refines. On, it gets the ones under this, and a blank one is left to its connection.",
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
        label: "Times to ask again when the provider is busy",
        type: "num",
        min: 0,
        max: 5,
        hint: "How many times to wait and ask again when the provider is busy or loading a model. 2 by default. Only a call that got no answer is sent again.",
    },
    {
        key: "refineGap",
        int: true,
        label: "Seconds between automatic refines",
        type: "num",
        min: 0,
        max: 120,
        hint: "Each automatic refine starts at least this many seconds after the last one. A reply that comes sooner waits. 0 for no wait. Refines you start yourself do not wait.",
    },
];
// Shown under the floating button switch.
const WIDGET_FIELDS = [
    {
        key: "widgetSize",
        int: true,
        label: "How big it is",
        type: "num",
        min: 28,
        max: 96,
        needs: { key: "widgetOn" },
        under: true,
        hint: "How wide the button is, in pixels. 44 is about the width of a thumb. Larger is easier to hit on a phone, smaller keeps it out of the way.",
    },
];
// Only these samplers are passed on, by either half. Blank means the connection
// decides.
const SAMPLER_FIELDS = [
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
        hint: "The model picks only from its likeliest words, until their chances add up to this. 1 keeps them all. Lower keeps fewer.",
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
        hint: "Makes repeated words less likely. Local models use this one. 1 is off. Too high can make it change words your rules keep.",
    },
];
// Named so the moved-default line can be checked against its label.
const PROTECT_NOTE_FIELD = {
    key: "protectNote",
    label: "What the model is told about the stand-ins",
    type: "lines",
    rows: 4,
    needs: { key: "protectOn" },
    hint: "Goes in {{protect_notes}} when something was hidden. Name the stand-in shape, [[AR1]], so the model keeps each one.",
};
const EDITS_FORMAT_FIELD = {
    key: "editsFormat",
    label: "How the model is told to write its edits",
    type: "lines",
    rows: 6,
    needs: { key: "answerEdits" },
    under: true,
    hint: "Goes in {{edits_format}}. Keep the <EDITS>, <edit>, <find> and <put> tags, since those are what is read back.",
};
// Everything under the first row waits on it.
const JUDGE_FIELDS = [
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
        // Filled with the reader's Decision connections. See fieldRow.
        key: "judgeConnection",
        label: "Which Decision connection",
        type: "pick",
        options: [],
        // Cut filler has its own row for this setting. See FILLER_CONNECTION.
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
        hint: "Off by default. The second model also reads the rewrite. If a check still scores at or over your number in Refine when a check reaches, the reply is refined once more.",
    },
    {
        key: "judgeFoundLead",
        label: "What the refine model is told about the checks",
        type: "lines",
        rows: 5,
        needs: { key: "judgeMode", is: "two" },
        hint: "Goes before the checks in {{checks_found}}. {{second_model}} is the second model's name and {{checks_line}} is your number in Refine when a check reaches.",
    },
];
// Every field another can depend on, by key. Filled below.
const FIELD_BY_KEY = {};
const COST_FIELDS = [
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
        hint: "On by default. A model on your own computer or network, or one that thinks more, gets longer to answer.",
    },
    // The reader supplies prices; both 0 hides the cost lines.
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
// Rows under Cut filler. The connection is the same setting as the Model tab's,
// repeated here so it shows with one model too.
const FILLER_CONNECTION = {
    key: "judgeConnection",
    label: "Which Decision connection",
    type: "pick",
    options: [],
    needs: { key: "fillerOn" },
    under: true,
    hint: "Cut filler asks through it. The same one is used for two models on the Model tab.",
};
// One setting for both, so it has a row under each switch.
const joinField = (on) => ({
    key: "joinTalk",
    label: "Join dialogue left side by side",
    type: "bool",
    needs: { key: on },
    under: true,
    hint: "Off by default. On, when everything between two pieces of dialogue is taken out, they become one. It can join two people's lines if nothing shows who is talking. " +
        (on === "swapOn" ? "Cut filler" : "Word swaps") +
        " uses the same setting.",
});
const FILLER_FIELDS = [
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
        hint: "30 by default. The sentences it is surest about are cut first. A reply is never emptied.",
    },
    joinField("fillerOn"),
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
        hint: 'On by default. The part after the last comma, dash, "and" or "but" in a sentence can be cut by itself.',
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
        hint: "60 by default. At or over this, only the end is cut, even if the whole sentence also scored high enough.",
    },
    {
        key: "fillerEndRecheck",
        label: "Check what is left of the sentence",
        type: "bool",
        needs: { key: "fillerOn" },
        also: { key: "fillerEnds" },
        under: true,
        hint: "On by default. A second call asks about the rest of the sentence. If the rest is also filler, the end is not cut alone.",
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
// Rows under Fresh names; the connection setting is shared with Cut filler and
// the Model tab.
const NAMES_ASK = {
    key: "namesAsk",
    label: "Ask before giving new names",
    type: "bool",
    needs: { key: "namesOn" },
    under: true,
    hint: "Off by default. On, the new names wait for your yes, the same way Ask before saving a refine does.",
};
const NAMES_BY = {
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
const NAMES_CONNECTION = {
    key: "judgeConnection",
    label: "Which Decision connection",
    type: "pick",
    options: [],
    needs: { key: "namesOn" },
    when: (c) => c.namesBy !== "free",
    under: true,
    hint: "Fresh names asks through it. The same one is used for two models and for Cut filler.",
};
const NAMES_FIELDS = [
    {
        key: "namesList",
        label: "Stock names",
        type: "lines",
        rows: 8,
        needs: { key: "namesOn" },
        under: true,
        hint: "One per line, with its kind in brackets: woman, man, person, family or place. A name the chat already uses is never changed.",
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
const LIMIT_FIELDS = [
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
        hint: "Counted back from the reply being refined. A low number finds recent habits. A high number also finds older ones.",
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
        hint: "Off by default. A short Lumiverse notification each time a refine or Cut filler finishes.",
    },
];
for (const f of [...SHIELD_FIELDS, ...GUARD_FIELDS, ...WIDGET_FIELDS, ...JUDGE_FIELDS, ...COST_FIELDS, ...LIMIT_FIELDS])
    FIELD_BY_KEY[f.key] = f;
// A code is #rrggbb or the short form, with or without #.
function rgbHex(r, g, b) {
    const two = (n) => ("0" + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
    return "#" + two(r) + two(g) + two(b);
}
function colorCode(typed) {
    const t = String(typed || "").trim().replace(/^#/, "");
    if (/^[0-9a-f]{6}$/i.test(t))
        return "#" + t.toLowerCase();
    if (/^[0-9a-f]{3}$/i.test(t))
        return "#" + t.split("").map((c) => c + c).join("").toLowerCase();
    return null;
}
function hexHsl(hex) {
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
function hslHex(h, s, l) {
    const S = s / 100;
    const L = l / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = S * Math.min(L, 1 - L);
    const f = (n) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
// getComputedStyle returns rgb() or rgba(); anything unknown is left alone.
function parseColor(input) {
    const s = String(input == null ? "" : input).trim();
    // color-mix reads back in this form, channels 0 to 1.
    const mixed = s.match(/^color\(\s*srgb\s+([^)]+)\)$/i);
    if (mixed) {
        const p = mixed[1].replace(/\//g, " ").split(/\s+/).filter(Boolean);
        if (p.length < 3)
            return null;
        const one = (t) => (t.indexOf("%") >= 0 ? parseFloat(t) / 100 : parseFloat(t));
        const r = one(p[0]) * 255, g = one(p[1]) * 255, b = one(p[2]) * 255;
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
            return null;
        const a = p.length > 3 ? one(p[3]) : 1;
        return { r: r, g: g, b: b, a: Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1 };
    }
    const m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (!m)
        return null;
    const parts = m[1].replace(/\//g, " ").replace(/,/g, " ").split(/\s+/).filter(Boolean);
    if (parts.length < 3)
        return null;
    const num = (t, max) => {
        const v = t.indexOf("%") >= 0 ? (parseFloat(t) / 100) * max : parseFloat(t);
        return Number.isFinite(v) ? v : NaN;
    };
    const r = num(parts[0], 255), g = num(parts[1], 255), b = num(parts[2], 255);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
        return null;
    let a = 1;
    if (parts.length > 3) {
        const v = num(parts[3], 1);
        a = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    }
    return { r: r, g: g, b: b, a: a };
}
// Alpha of each of the two layers under a card so together they cover `solid`
// percent: 1 - sqrt(1 - solid). Default 60.
function boxLayer(solid) {
    const n = solid === "" || solid == null ? NaN : Number(solid);
    const s = Number.isFinite(n) ? Math.min(100, Math.max(0, n)) / 100 : 0.6;
    return (100 * (1 - Math.sqrt(1 - s))).toFixed(1) + "%";
}
// One color composited over another.
function blendColor(top, under) {
    const a = top.a + under.a * (1 - top.a);
    if (a <= 0)
        return { r: 0, g: 0, b: 0, a: 0 };
    const mix = (t, u) => (t * top.a + u * under.a * (1 - top.a)) / a;
    return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: a };
}
function relLuminance(c) {
    const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function contrastRatio(a, b) {
    const x = relLuminance(a), y = relLuminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Contrast floor for normal text; below it text is repainted toward white or
// black.
const TEXT_FLOOR = 4.5;
const BIG_TEXT_FLOOR = 3;
// The standard's large text: 18pt, or 14pt bold.
const BIG_PX = 24;
const BIG_BOLD_PX = 18.66;
// Headroom over the floor for rounding.
const CLEARANCE = 1.05;
function floorFor(cs) {
    const px = parseFloat(cs.fontSize) || 16;
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const big = px >= BIG_PX || (weight >= 700 && px >= BIG_BOLD_PX);
    return big ? BIG_TEXT_FLOOR : TEXT_FLOOR;
}
// A filled button with fill this close to its surface gets an edge.
const FILL_FLOOR = 1.45;
const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const PAGE_FALLBACK = { r: 24, g: 20, b: 34, a: 1 };
// The repair color: the smallest step toward white or black that reaches the
// floor, so headings, labels and asides keep their difference. Else the most
// readable one.
function betterInk(back, want, from) {
    const onWhite = contrastRatio(WHITE, back);
    const onBlack = contrastRatio(BLACK, back);
    const toward = onWhite >= onBlack ? WHITE : BLACK;
    const most = Math.max(onWhite, onBlack);
    // Softened only while it still clears the floor.
    const soft = toward === WHITE
        ? { color: "rgba(255,255,255,0.94)", ink: { r: 255, g: 255, b: 255, a: 0.94 } }
        : { color: "rgba(0,0,0,0.9)", ink: { r: 0, g: 0, b: 0, a: 0.9 } };
    const softRatio = contrastRatio(blendColor(soft.ink, back), back);
    // Margin, because measuring the backdrop from a different ancestor differs in
    // the last decimal.
    const full = want && softRatio < want * CLEARANCE
        ? { color: toward === WHITE ? "#fff" : "#000", ratio: most }
        : { color: soft.color, ratio: softRatio };
    if (!from || !want || most <= want)
        return full;
    const start = blendColor(from, back);
    for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const mix = {
            r: start.r + (toward.r - start.r) * t,
            g: start.g + (toward.g - start.g) * t,
            b: start.b + (toward.b - start.b) * t,
            a: 1,
        };
        const got = contrastRatio(mix, back);
        if (got >= want)
            return {
                color: "rgb(" + Math.round(mix.r) + "," + Math.round(mix.g) + "," + Math.round(mix.b) + ")",
                ratio: got,
            };
    }
    return full;
}
// backgroundColor misses the theme's translucent gradient tint, so the first
// stop is read too. style is passed in to avoid reading it twice.
function surfaceOf(el, style) {
    try {
        const cs = style || getComputedStyle(el);
        const base = parseColor(cs.backgroundColor);
        const img = String(cs.backgroundImage || "");
        if (img && img !== "none") {
            const stop = img.match(/rgba?\([^)]+\)|color\(\s*srgb[^)]+\)/i);
            const tint = stop ? parseColor(stop[0]) : null;
            if (tint)
                return base ? blendColor(tint, base) : tint;
        }
        return base;
    }
    catch (_) {
        return null;
    }
}
// Cache of surface colors during a readability sweep only, since walking
// ancestors was slow. The sweep writes only text and border colors, so it
// cannot go stale.
let backdropSeen = null;
// An element's surface over what is behind it, down to the first opaque one.
function backdropOf(el, style) {
    const seen = backdropSeen;
    if (seen) {
        const had = seen.get(el);
        if (had)
            return had;
    }
    let out;
    const c = surfaceOf(el, style);
    if (c && c.a >= 0.999)
        out = c;
    else {
        const up = el && el.parentElement;
        const under = up ? backdropOf(up) : PAGE_FALLBACK;
        out = c && c.a > 0 ? blendColor(c, under) : under;
    }
    if (seen)
        seen.set(el, out);
    return out;
}
// The mark is one SVG eye with the state as a class, so changes animate: shut
// idle, open on, reading during a refine. The shut lid has lashes so it does
// not read as a smile at 20px.
//
// Lid open and close time.
const EYE_MS = 260;
// The blink a refine ends on, and the shut after it.
const EYE_DONE_MS = 900;
// Shutting when called off, quicker than finishing.
const EYE_STOP_MS = 420;
// Same hold length as Auto Retry.
const HOLD_MS = 500;
// How long a short confirmation such as Saved. stays. Same in Auto Retry and
// Auto Foley.
const BRIEF_SAID_MS = 4000;
// A line newer than this stays, so the press that set it does not remove it.
const SAID_HOLD_MS = 300;
// Shorter than the hold: the CSS transition starts a frame or more after the
// timer, and an unclosed ring looks broken.
const HOLD_RING_MS = HOLD_MS - 70;
// Finger drift in pixels still counted as holding.
const HOLD_SLOP = 10;
// Delay before the ring shows, so a tap shows nothing. It fills underneath
// meanwhile.
const HOLD_RING_WAIT = 150;
// The hold ring, in a 100 unit viewBox with a stroke held at 2px at every
// button size. Same as Auto Retry's.
const HOLD_RING_R = 47;
const HOLD_RING_LEN = (2 * Math.PI * HOLD_RING_R).toFixed(1);
function holdRingSvg() {
    return ('<svg class="arf-hold" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
        '<circle cx="50" cy="50" r="' + HOLD_RING_R + '" fill="none" stroke="currentColor"' +
        ' stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" />' +
        "</svg>");
}
const EYE_OPEN = "M3 12C6.5 6.6 17.5 6.6 21 12 17.5 17.4 6.5 17.4 3 12Z";
const EYE_SHUT = "M3 12Q12 15.1 21 12M7.2 15l-.5 1.1M12 15.8v1.3M16.8 15l.5 1.1";
// Marks rest shut and open to a pointer. No animation on build: they are
// rebuilt often and would replay. "shut" is for the floating button, which
// ignores the pointer.
function eyeIcon(state, size) {
    const px = String(size || 20);
    const how = state ? " arf-eye-" + state : " arf-opens";
    return ('<svg class="arf-eye' + how + '" viewBox="0 0 24 24" ' +
        'width="' + px + '" height="' + px + '" fill="none" stroke="currentColor" ' +
        'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<g class="arf-eye-ball">' +
        '<path d="' + EYE_OPEN + '" />' +
        '<circle class="arf-eye-pupil" cx="12" cy="12" r="2.7" fill="currentColor" stroke="none" />' +
        "</g>" +
        '<path class="arf-eye-lid" d="' + EYE_SHUT + '" />' +
        "</svg>");
}
// The selection mark: a narrower eye between brackets that stay still while it
// opens. Same classes as the plain mark.
function partIcon(state) {
    // Reading on the floating button, which shows it only while it runs.
    const how = state === "read" ? "arf-eye arf-eye-read" : "arf-eye arf-opens";
    return ('<svg class="' + how + '" viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
        'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true">' +
        '<g class="arf-eye-ball">' +
        '<path d="M5.6 12C8.6 7.7 15.4 7.7 18.4 12 15.4 16.3 8.6 16.3 5.6 12Z" />' +
        '<circle class="arf-eye-pupil" cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />' +
        "</g>" +
        '<path class="arf-eye-lid" d="M5.6 12Q12 14.4 18.4 12M8.6 14.3l-.4.9M12 15v1.1M15.4 14.3l.4.9" />' +
        '<path d="M2.9 8.8V15.2" opacity="0.55" />' +
        '<path d="M21.1 8.8V15.2" opacity="0.55" />' +
        "</svg>");
}
// Scissors, still: a snip is instant.
function snipIcon() {
    return ('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
        'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="6" cy="6" r="2.6" /><circle cx="6" cy="18" r="2.6" />' +
        '<path d="M8.2 7.6L20 18" /><path d="M8.2 16.4L20 6" />' +
        "</svg>");
}
// The mark at rest, for elements the host draws. No animation, which would
// replay every time the host redraws them.
function refineIcon() {
    return eyeIcon();
}
// Icons for the other Extras entries, distinct within that menu.
const GUIDE_ICON = lineIcon('<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3"/><path d="M10.3 7.6a2 2 0 0 1 3.8.8c0 1.3-1.9 1.6-1.9 2.8"/><path d="M12.2 14h.01"/>');
const QUESTIONS_URL = "https://github.com/starlitcode/Lumiverse-Auto-Refine/blob/stable/docs/questions.md";
const EXPAND_ICON = lineIcon('<path d="M14 4h6v6"/><path d="M20 4l-7 7"/><path d="M10 20H4v-6"/><path d="M4 20l7-7"/>');
function lineIcon(body) {
    return ('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
        'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true">' + body + "</svg>");
}
function instructionIcon() {
    return lineIcon('<path d="M12 20h8"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7.5 18.5 4 19.5l1-3.5Z"/>');
}
function presetIcon() {
    return lineIcon('<rect x="4" y="10" width="16" height="10.5" rx="2"/><path d="M6 6.8h12"/><path d="M8.5 3.6h7"/>');
}
// A bubble with its tail on the right, where your messages sit.
function mineIcon() {
    return lineIcon('<path d="M4 15a2 2 0 0 0 2 2h9l5 4V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2Z"/><path d="M8 8.5h8"/><path d="M8 12h5"/>');
}
// A round bubble with a power sign, distinct from the sister extensions'
// switches. Struck through while off.
function chatSwitchIcon(off) {
    return () => lineIcon('<path d="M20 11a8 7 0 0 1-11.6 6.2L4 19l1.4-3.7A8 7 0 1 1 20 11Z"/><path d="M9.6 8.4a3.4 3.4 0 1 0 4.8 0"/><path d="M12 6.8v3.6"/>' + (off ? '<path d="M4 4l16 16"/>' : ""));
}
function typingIcon() {
    return lineIcon('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M12 9v6"/><path d="M10.4 9h3.2"/><path d="M10.4 15h3.2"/>');
}
export function setup(ctx, overrides) {
    // Running leave animations, and whether a paint waited. Declared first since
    // anything can paint.
    let leaving = 0;
    let paintOwed = false;
    let leaveGen = 0;
    // Selector for a just added item, so the next paint animates it alone.
    let arriving = null;
    // An added item that may be out of view, to scroll to once drawn.
    let goTo = null;
    let goToType = false;
    const disposers = [];
    // Chrome on a phone can draw :active late or not at all, so a touch sets
    // data-arf-down as the finger lands. A key not found then is marked after its
    // click, since changing a button before the click sends the click to the
    // page. Moved frame by frame, because slow frames can skip a CSS transition.
    const PRESS_WAIT_MS = 50;
    const PRESS_HOLD_MS = 90;
    {
        let press = null;
        let lifted = null;
        const waits = new Set();
        const moving = new Set();
        const later = (fn, ms) => {
            const t = setTimeout(() => {
                waits.delete(t);
                fn();
            }, ms);
            waits.add(t);
            return t;
        };
        const put = (p, v) => {
            p.now = v;
            p.el.style.setProperty("--arf-press", String(Math.round(v * 1000) / 1000));
        };
        const stop = (p) => {
            cancelAnimationFrame(p.frame);
            moving.delete(p);
            p.el.removeAttribute("data-arf-down");
            p.el.style.removeProperty("--arf-press");
        };
        // A repaint during a press replaces the key; continue on the one in the
        // same place with the same words, unless it animates by itself.
        const refind = (p) => {
            if (p.el.isConnected)
                return true;
            try {
                const at = document.elementFromPoint(p.x, p.y);
                const k = at && typeof at.closest === "function" ? at.closest(".arf-btn, .arf-tab") : null;
                if (!k || k.disabled || (k.textContent || "") !== p.label)
                    return false;
                const mark = k.closest("[data-spindle-extension-root],[data-spindle-ext]");
                if (mark && !isOwnPart(mark))
                    return false;
                if (typeof k.getAnimations === "function" && k.getAnimations().length)
                    return false;
                p.el = k;
                if (p.shown) {
                    k.setAttribute("data-arf-down", "");
                    put(p, p.now);
                }
                return true;
            }
            catch (_) {
                return false;
            }
        };
        // Phase 0 goes down, 1 holds, 2 comes back up.
        const step = (p, t) => {
            try {
                if (!moving.has(p))
                    return;
                if (noMotion() || !refind(p))
                    return stop(p);
                const dt = p.at ? Math.min(FOLD_FRAME_MS, Math.max(0, t - p.at)) : 0;
                p.at = t;
                p.frames++;
                p.spent += dt;
                if (p.phase === 0) {
                    put(p, curveAt(KEY_PRESS_CURVE, p.spent / KEY_PRESS_MS));
                    if (p.spent >= KEY_PRESS_MS) {
                        p.phase = 1;
                        p.spent = 0;
                        p.frames = 0;
                    }
                }
                else if (p.phase === 1) {
                    if (p.let && p.spent >= PRESS_HOLD_MS && p.frames >= 2) {
                        p.phase = 2;
                        p.spent = 0;
                        p.from = p.now;
                    }
                }
                else {
                    put(p, p.from * (1 - curveAt(KEY_SPRING_CURVE, p.spent / KEY_SPRING_MS)));
                    if (p.spent >= KEY_SPRING_MS)
                        return stop(p);
                }
                p.frame = requestAnimationFrame((n) => step(p, n));
            }
            catch (_) {
                stop(p);
            }
        };
        const show = (p) => {
            if (p.shown || !refind(p))
                return;
            p.shown = true;
            // A second tap takes over a key still coming up.
            for (const q of moving)
                if (q.el === p.el) {
                    cancelAnimationFrame(q.frame);
                    moving.delete(q);
                }
            // Start from any :active movement already drawn, to avoid a jump.
            let from = 0;
            try {
                const t = getComputedStyle(p.el).transform;
                if (t && t !== "none")
                    from = Math.max(0, Math.min(1, new DOMMatrix(t).m42 / 2));
            }
            catch (_) { }
            while (p.spent < KEY_PRESS_MS && curveAt(KEY_PRESS_CURVE, p.spent / KEY_PRESS_MS) < from)
                p.spent++;
            p.el.setAttribute("data-arf-down", "");
            put(p, curveAt(KEY_PRESS_CURVE, p.spent / KEY_PRESS_MS));
            moving.add(p);
            p.frame = requestAnimationFrame((n) => step(p, n));
        };
        // A touch that became a scroll.
        const drop = (p) => {
            clearTimeout(p.wait);
            waits.delete(p.wait);
            if (!p.shown)
                return;
            p.let = true;
            if (p.phase < 2) {
                p.phase = 2;
                p.spent = 0;
                p.from = p.now;
            }
        };
        const finish = (p) => {
            clearTimeout(p.wait);
            waits.delete(p.wait);
            show(p);
            p.let = true;
        };
        const onPressDown = (e) => {
            if (press)
                drop(press);
            press = null;
            if (e.button > 0 || e.pointerType === "mouse")
                return;
            const t = e.target;
            if (!t || typeof t.closest !== "function")
                return;
            const key = t.closest(".arf-btn, .arf-tab");
            if (!key || key.disabled || key.closest('[role="menu"]'))
                return;
            // Another extension's keys are skipped by its id. A Lumiverse pop-up
            // carries no extension id, and ours hold keys too.
            const mark = key.closest("[data-spindle-extension-root],[data-spindle-ext]");
            if (mark && !isOwnPart(mark))
                return;
            const p = { el: key, id: e.pointerId, shown: false, wait: 0, let: false, frame: 0, at: 0, phase: 0, spent: 0, frames: 0, from: 0, now: 0, x: e.clientX, y: e.clientY, label: key.textContent || "" };
            press = p;
            show(p);
        };
        const onPressUp = (e) => {
            const p = press;
            if (!p || p.id !== e.pointerId)
                return;
            press = null;
            if (p.shown)
                return finish(p);
            // Not drawn yet: wait for the click, or a short time.
            clearTimeout(p.wait);
            waits.delete(p.wait);
            lifted = p;
            p.wait = later(() => {
                if (lifted === p)
                    lifted = null;
                finish(p);
            }, PRESS_WAIT_MS);
        };
        const onPressClick = () => {
            const p = lifted;
            if (!p)
                return;
            lifted = null;
            finish(p);
        };
        const onPressCancel = (e) => {
            const p = press;
            if (!p || p.id !== e.pointerId)
                return;
            press = null;
            drop(p);
        };
        document.addEventListener("pointerdown", onPressDown, true);
        document.addEventListener("pointerup", onPressUp, true);
        document.addEventListener("pointercancel", onPressCancel, true);
        // On window, so it runs after the button's own click handlers.
        window.addEventListener("click", onPressClick);
        disposers.push(() => {
            document.removeEventListener("pointerdown", onPressDown, true);
            document.removeEventListener("pointerup", onPressUp, true);
            document.removeEventListener("pointercancel", onPressCancel, true);
            window.removeEventListener("click", onPressClick);
            for (const t of waits)
                clearTimeout(t);
            waits.clear();
            for (const p of Array.from(moving))
                stop(p);
            press = null;
            lifted = null;
        });
    }
    // Lumiverse shows at most five notifications in ten seconds per extension.
    const HELD_NOTES = 5;
    const heldNotes = [];
    // Open swaps and the search text, kept across repaints, not saved.
    const swapsOpen = new Set();
    let swapSearch = "";
    // Set on teardown. An update without reload can leave this copy's buttons on
    // the page.
    let tornDown = false;
    // Parts the readability pass could not measure while off the page, and the
    // observer for their return. See owedInk.
    const inkOwed = new Set();
    // Closed parts, read when they open.
    const inkHidden = new WeakSet();
    let inkEye = null;
    const cfg = Object.assign({}, CONFIG);
    function loadSaved() {
        try {
            if (typeof localStorage === "undefined")
                return {};
            const raw = localStorage.getItem(STORE_KEY);
            return raw ? JSON.parse(raw) : {};
        }
        catch (_) {
            return {};
        }
    }
    // Read before anything writes: none here or on the account means a new
    // install.
    const saved = loadSaved();
    const savedHere = Object.keys(saved).length > 0;
    // Rename old keys before merging defaults, so unsaved settings still read as
    // missing.
    Object.assign(cfg, carryOldNames(Object.assign({}, saved, overrides || {})));
    // Carries settings from older names. builtInSeen was shippedSeen.
    function carryOldNames(into) {
        if (!into || typeof into !== "object")
            return into;
        // Older installs saved these under the British spellings.
        for (const [was, now] of [["cutColour", "cutColor"], ["addColour", "addColor"]]) {
            if (was in into) {
                if (!(now in into))
                    into[now] = into[was];
                try {
                    delete into[was];
                }
                catch (_) { }
            }
        }
        if (!into.builtInSeen && into.shippedSeen)
            into.builtInSeen = into.shippedSeen;
        try {
            delete into.shippedSeen;
        }
        catch (_) { }
        // Older settings had a line per second model; carry the picked one's (Jev's
        // was already judgeOver, per-size lines are dropped).
        if (typeof into.judgeWho === "string" && into.judgeWho !== "jev") {
            const was = Number(into[into.judgeWho + "Over"]);
            if (Number.isFinite(was) && was >= 1 && was <= 99)
                into.judgeOver = was;
        }
        try {
            delete into.judgeWho;
        }
        catch (_) { }
        // Older versions saved these lists as the box's text.
        for (const k of ["passNames", "passNamesYours", "wornFine"])
            if (typeof into[k] === "string")
                into[k] = linesOf(into[k]);
        // Older built-in prompt names.
        for (const k of ["presetPick", "presetPickYours"])
            if (k in into)
                into[k] = renamedBuiltIn(into[k]);
        if (Array.isArray(into.passNames))
            into.passNames = into.passNames.map(renamedBuiltIn);
        if (Array.isArray(into.passNamesYours))
            into.passNamesYours = into.passNamesYours.map(renamedBuiltIn);
        return into;
    }
    // A fresh or older install is stamped as having seen the current prompts.
    if (!cfg.builtInSeen)
        cfg.builtInSeen = BUILT_IN_MARK;
    // Account settings are checked against each default's type, since they may be
    // older, half written or hand edited.
    function coerceSaved(s) {
        const out = {};
        if (!s || typeof s !== "object")
            return out;
        for (const key of Object.keys(CONFIG)) {
            if (!(key in s))
                continue;
            const want = CONFIG[key];
            const got = s[key];
            if (key === "blocks" || key === "userBlocks") {
                if (!Array.isArray(got))
                    continue;
                out[key] = got
                    .filter((b) => b && typeof b === "object" && b.id)
                    .map((b) => ({
                    id: String(b.id),
                    on: b.on !== false,
                    role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
                    text: blockText(b.text),
                    name: b.name == null ? "" : String(b.name),
                }));
            }
            else if (key === "samplers" || key === "backupSamplers") {
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const f of SAMPLER_FIELDS) {
                    const v = Number(got[f.id]);
                    if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v))
                        continue;
                    clean[f.id] = Math.min(f.max, Math.max(f.min, v));
                }
                out[key] = clean;
            }
            else if (key === "blocksShut") {
                // Capped at a few hundred. Older folds read "blocks:id", with no preset
                // named.
                if (!Array.isArray(got))
                    continue;
                out.blocksShut = got
                    .slice(-400)
                    .map((v) => String(v).replace(/^(blocks|userBlocks):/, "$1\n"));
            }
            else if (key === "swaps") {
                if (!Array.isArray(got))
                    continue;
                out.swaps = cleanSwaps(got);
            }
            else if (key === "soundUrl") {
                if (typeof got !== "string")
                    continue;
                out.soundUrl = /^(?:https?:\/\/|data:audio\/)/i.test(got) ? got : "";
            }
            else if (typeof want === "boolean")
                out[key] = !!got;
            else if (typeof want === "number") {
                const v = Number(got);
                if (Number.isFinite(v))
                    out[key] = v;
            }
            else if (typeof want === "string") {
                if (typeof got === "string")
                    out[key] = got;
            }
            else if (Array.isArray(want)) {
                if (Array.isArray(got))
                    out[key] = got.slice();
            }
            else if (want && typeof want === "object") {
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const k of Object.keys(got))
                    if (typeof got[k] === "boolean")
                        clean[k] = got[k];
                out[key] = clean;
            }
        }
        return out;
    }
    // Settings save as they change. This is how long a switch gets to finish
    // moving before heavier work.
    const SETTLE_MS = 260;
    // Theme polling, for stylesheets rewritten in place, which raises no event.
    const THEME_TICK_MS = 1000;
    // The floating, message and Extras buttons are host components whose mounting
    // stalls the switch animation, so they are reconciled once it has finished.
    let extrasTimer = null;
    function syncExtrasSoon() {
        if (extrasTimer)
            return;
        extrasTimer = setTimeout(() => {
            extrasTimer = null;
            syncExtras();
        }, SETTLE_MS);
    }
    disposers.push(() => {
        if (extrasTimer)
            clearTimeout(extrasTimer);
        extrasTimer = null;
    });
    // Declared early: forBackend reads it, possibly before loading.
    let presets = [];
    let setups = [];
    // The prompt one pass runs: your presets first, then built-ins. A pass on
    // your messages uses the preset's prompt for them, and a built-in reply
    // prompt has none, so it is skipped.
    function passPrompt(name, yours) {
        const want = name.toLowerCase();
        const mineNamed = presets.find((p) => p && String(p.name).toLowerCase() === want) || null;
        const builtIn = BUILT_IN_PROMPTS.find((p) => p && String(p.name).toLowerCase() === want);
        let blocks = [];
        if (mineNamed && mineNamed.settings)
            blocks = promptIn(mineNamed, yours);
        else if (builtIn) {
            if (yours && !builtIn.mine)
                return { blocks: [], preset: null, why: "replies" };
            blocks = withTurn(builtIn.blocks);
        }
        else
            return { blocks: [], preset: null, why: "missing" };
        return { blocks: blocks, preset: mineNamed, why: blocks.length ? "" : "nomessage" };
    }
    // Empty when no enabled block shows the message.
    function withTurn(list) {
        const all = (Array.isArray(list) ? list : []).filter((b) => b && typeof b === "object" && b.id);
        return all.some((b) => b.on !== false && String(b.text || "").indexOf(TURN_MACRO) >= 0) ? all : [];
    }
    // A preset without a prompt for your messages uses the built-in one.
    function promptIn(p, yours) {
        const list = p.settings[yours ? "userBlocks" : "blocks"];
        return withTurn(yours && !(Array.isArray(list) && list.some((b) => b && b.id)) ? YOURS_DEFAULT.map((b) => ({ ...b })) : list);
    }
    // What is wrong with a pass list, or nothing. Same rules as sending: drop
    // unrunnable passes, then take six.
    function passTrouble(names, yours) {
        const missing = [];
        const replies = [];
        const empty = [];
        const runs = [];
        for (const raw of Array.isArray(names) ? names : []) {
            const name = String(raw == null ? "" : raw).trim();
            if (!name)
                continue;
            const got = passPrompt(name, yours);
            if (got.why === "missing")
                missing.push(name);
            else if (got.why === "replies")
                replies.push(name);
            else if (got.why === "nomessage")
                empty.push(name);
            else
                runs.push(name);
        }
        const list = (all) => all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " and " + all[all.length - 1];
        const out = [];
        if (missing.length === 1)
            out.push("No preset is called " + missing[0] + ", so it is skipped.");
        else if (missing.length)
            out.push("No presets are called " + list(missing) + ", so they are skipped.");
        if (replies.length === 1)
            out.push(replies[0] + " is a prompt for replies, so it is skipped here.");
        else if (replies.length)
            out.push(list(replies) + " are prompts for replies, so they are skipped here.");
        if (empty.length === 1)
            out.push(empty[0] + " has no block with " + TURN_MACRO + ", so it is skipped.");
        else if (empty.length)
            out.push(list(empty) + " have no block with " + TURN_MACRO + ", so they are skipped.");
        const extra = runs.slice(PASSES_MOST);
        if (extra.length)
            out.push("Only six passes run. " + list(extra) + (extra.length === 1 ? " is skipped." : " are skipped."));
        // All skipped is the same as empty, which runs once.
        if (out.length && !runs.length)
            out.push(yours ? "No pass runs, so your messages run once with your prompt for them." : "No pass runs, so replies run once with your prompt for replies.");
        return out.join(" ");
    }
    // Preset names resolved to blocks for the backend. Passes that cannot run are
    // dropped.
    function passesFor(names, yours) {
        return (Array.isArray(names) ? names : [])
            .map((raw) => String(raw == null ? "" : raw).trim())
            .filter(Boolean)
            .map((name) => {
            const got = passPrompt(name, yours);
            const model = cfg.passOwnModel && got.preset ? setupValues(got.preset.setup) : null;
            return { name: name, on: got.blocks.length > 0, blocks: got.blocks, model: model };
        })
            .filter((one) => one.blocks.length > 0);
    }
    // The named setup's values, or null. Missing values, such as prices in older
    // setups, come from the Model tab.
    function setupValues(name) {
        const setup = name ? setups.find((x) => x.name === String(name)) : null;
        if (!setup)
            return null;
        const one = { ...setupFromNow(), setup: setup.name };
        for (const k of SETUP_KEYS)
            if (k in setup.settings)
                one[k] = setup.settings[k];
        return one;
    }
    function forBackend() {
        const out = {};
        for (const k of Object.keys(cfg))
            out[k] = cfg[k];
        // Count only real blocks, or the panel and backend fall back to different
        // prompts.
        const usable = (list) => (Array.isArray(list) ? list : []).filter((b) => b && typeof b === "object" && b.id);
        const mine = usable(cfg.blocks);
        const yours = usable(cfg.userBlocks);
        out.blocks = mine.length ? mine : DEFAULT_BLOCKS.map((b) => ({ ...b }));
        out.userBlocks = yours.length ? yours : YOURS_DEFAULT.map((b) => ({ ...b }));
        out.passes = passesFor(cfg.passNames, false);
        out.passesYours = passesFor(cfg.passNamesYours, true);
        return out;
    }
    // Records the built-in prompts as seen.
    function markBuiltInSeen() {
        if (cfg.builtInSeen === BUILT_IN_MARK)
            return;
        cfg.builtInSeen = BUILT_IN_MARK;
        // Saved immediately, or closing the panel could repeat the notice.
        persist(true);
    }
    // Moved defaults this reader is still on.
    function movedForMe() {
        const seen = String(cfg.movedSeen || "").split(" ");
        return MOVED_DEFAULTS.filter((m) => seen.indexOf(movedRowMark(m)) < 0 &&
            sameAsWas(cfg[m.key], m.was) &&
            (!m.needs || cfg[m.needs.key] === m.needs.is) &&
            (!m.also || cfg[m.also.key] === m.also.is));
    }
    // Text compares by trimmed non-empty lines.
    //
    // The picked Decision connection, else the default; null before the list
    // arrives or when none.
    function decisionInUse() {
        const id = String(cfg.judgeConnection || "");
        return decisions.list.find((c) => (id ? c.id === id : c.isDefault)) || null;
    }
    // The connection's model without the maker prefix. The backend shortens it
    // the same way.
    function whoName() {
        const m = String((decisionInUse() || {}).model || "").trim();
        if (!m)
            return "the second model";
        return m.slice(m.lastIndexOf("/") + 1).replace(/^~/, "") || m;
    }
    const WhoName = () => {
        const w = whoName();
        return w === "the second model" ? "The second model" : w;
    };
    // False before the list arrives.
    function lostDecision() {
        const id = String(cfg.judgeConnection || "");
        return !!id && decisions.state === "ok" && !decisions.list.some((c) => c.id === id);
    }
    function sameAsWas(now, was) {
        if (typeof was !== "string")
            return steady(now) === steady(was);
        const lines = (v) => String(v == null ? "" : v)
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
            .join("\n");
        return lines(now) === lines(was);
    }
    // Same selectors in the same order, ignoring spacing.
    function sameSelectors(now, builtIn) {
        const mine = splitSelectorList(String(now == null ? "" : now));
        return mine.length === builtIn.length && mine.every((one, i) => one === builtIn[i]);
    }
    // Said beside the button, with nothing changed and no pop-up.
    function alreadyBuiltIn(line, words) {
        line.setAttribute("role", "status");
        line.style.color = "var(--lumiverse-text-muted,rgba(255,255,255,.65))";
        sayIn(line, line.getAttribute("data-arf-said") || "builtin", words, true);
    }
    // Status lines, keyed by data-arf-said so they survive repaints. A brief one
    // leaves after BRIEF_SAID_MS; any leaves at the next press, edit or key in
    // its data-arf-said-area (else parent box), once older than SAID_HOLD_MS.
    // data-arf-said-after restores those words instead. Returns the words to
    // keep, or null. Same in Auto Retry and Auto Foley.
    const saidLines = new Map();
    function sayLine(slot, text, brief = false, forget = () => { }, wrong = false) {
        const was = saidLines.get(slot);
        if (was && was.timer)
            clearTimeout(was.timer);
        saidLines.delete(slot);
        if (!text)
            return null;
        const one = { at: Date.now(), timer: null, forget: forget, wrong: wrong };
        if (brief)
            one.timer = setTimeout(() => {
                if (saidLines.get(slot) === one)
                    dropLine(slot);
            }, BRIEF_SAID_MS);
        saidLines.set(slot, one);
        return text;
    }
    // An error stays until the next press in its area, in the red box.
    function sayWrong(slot, text, forget = () => { }) {
        return sayLine(slot, text, false, forget, true);
    }
    function dressSaid(node, slot) {
        const one = saidLines.get(slot);
        const wrong = !!one && one.wrong;
        node.classList.toggle("arf-bad", wrong);
        node.classList.toggle("arf-saidbad", wrong);
    }
    function saidNote(slot, text) {
        const said = note(text);
        said.setAttribute("data-arf-said", slot);
        dressSaid(said, slot);
        return said;
    }
    // A line already on the panel, such as Test's answer.
    function sayIn(node, slot, text, brief = false, forget, wrong = false) {
        node.setAttribute("data-arf-said", slot);
        if (!text) {
            if (saidLines.has(slot))
                dropLine(slot);
            else
                node.hidden = true;
            return;
        }
        // A hidden line opens into place; a shown one keeps its place and resizes.
        const wasHidden = node.hidden;
        sayLine(slot, text, brief, forget, wrong);
        if (!wasHidden && node.isConnected && node.textContent !== text)
            swapWords(node, text, () => dressSaid(node, slot));
        else {
            node.textContent = text;
            dressSaid(node, slot);
        }
        node.hidden = false;
        if (wasHidden && node.isConnected)
            unfold(node, true);
    }
    function dropLine(slot) {
        const one = saidLines.get(slot);
        if (!one)
            return;
        if (one.timer)
            clearTimeout(one.timer);
        saidLines.delete(slot);
        one.forget();
        const node = onTab('[data-arf-said="' + slot + '"]');
        if (!node || node.hidden)
            return;
        const after = node.getAttribute("data-arf-said-after");
        if (after)
            return swapWords(node, after, () => dressSaid(node, slot));
        // Not leaveThen, which holds back repaints: the press that dismisses the
        // line often repaints, without the line.
        foldAway(node, () => {
            node.hidden = true;
            node.textContent = "";
        });
    }
    function swapWords(node, text, dress) {
        const from = cssHeight(node);
        clearFold(node);
        node.textContent = text;
        if (dress)
            dress();
        if (noMotion())
            return;
        const cs = getComputedStyle(node);
        const edges = cs.boxSizing === "border-box"
            ? 0
            : [cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth].reduce((n, v) => n + (parseFloat(v) || 0), 0);
        const to = cssHeight(node) - edges;
        holdOwnStyle(node);
        node.style.overflow = "hidden";
        stepFold(node, [["height", Math.max(0, from - edges), Math.max(0, to)]], [0.35, 1, 0, 0, 0], 220, [0, 0, 0.58, 1], () => clearFold(node), true);
    }
    const staleLines = (e) => {
        if (!saidLines.size)
            return;
        if (e && e.type === "keydown" && ["Shift", "Control", "Alt", "Meta", "Tab"].indexOf(e.key) >= 0)
            return;
        const t = e && e.target;
        if (!t || !t.nodeType)
            return;
        // An edit never set the line, so only presses and keys wait out
        // SAID_HOLD_MS.
        const held = e.type === "pointerdown" || e.type === "keydown";
        for (const [slot, one] of Array.from(saidLines)) {
            if (held && Date.now() - one.at < SAID_HOLD_MS)
                continue;
            const node = onTab('[data-arf-said="' + slot + '"]');
            if (!node || node.hidden)
                continue;
            const area = (node.parentElement && node.parentElement.closest("[data-arf-said-area]")) || node.parentElement;
            if (!area || !area.contains(t))
                continue;
            // Removed after the click, so a press that repeats the same words does
            // not close and reopen the line.
            if (e.type === "pointerdown")
                afterPress(() => {
                    if (saidLines.get(slot) === one)
                        dropLine(slot);
                });
            else
                dropLine(slot);
        }
    };
    // A tap blurs a text box before its click, so the press ends at mouseup plus
    // the click.
    let pressing = false;
    const pressEnds = () => setTimeout(() => (pressing = false), 0);
    const PRESS_MARKS = [
        ["pointerdown", () => (pressing = true)],
        ["mouseup", pressEnds],
        ["pointercancel", pressEnds],
    ];
    if (typeof document !== "undefined")
        for (const [type, f] of PRESS_MARKS)
            document.addEventListener(type, f, true);
    disposers.push(() => {
        for (const [type, f] of PRESS_MARKS) {
            try {
                document.removeEventListener(type, f, true);
            }
            catch (_) { }
        }
    });
    // Runs fn after the press's click, or when it ends without one.
    function afterPress(fn) {
        let done = false;
        const go = () => {
            if (done)
                return;
            done = true;
            for (const [type, f] of ends)
                document.removeEventListener(type, f, true);
            clearTimeout(timer);
            fn();
        };
        // After the click's own handlers.
        const later = () => setTimeout(go, 0);
        const ends = [["click", later], ["pointercancel", go]];
        for (const [type, f] of ends)
            document.addEventListener(type, f, true);
        // A press that ends with no click.
        const timer = setTimeout(go, 800);
    }
    const SAID_EVENTS = ["pointerdown", "keydown", "input", "change"];
    if (typeof document !== "undefined")
        for (const type of SAID_EVENTS)
            document.addEventListener(type, staleLines, true);
    disposers.push(() => {
        for (const type of SAID_EVENTS) {
            try {
                document.removeEventListener(type, staleLines, true);
            }
            catch (_) { }
        }
        for (const one of saidLines.values())
            if (one.timer)
                clearTimeout(one.timer);
        saidLines.clear();
    });
    function markMovedSeen() {
        const all = allMovedMarks();
        if (cfg.movedSeen === all)
            return;
        cfg.movedSeen = all;
        persist(true);
    }
    // Empty (a fresh or older install) is never moved.
    function builtInMoved() {
        const seen = String(cfg.builtInSeen || "");
        return !!seen && seen !== BUILT_IN_MARK;
    }
    let saveTimer = null;
    // Declared early for the picker below.
    let editing = "blocks";
    const editingYours = () => editing === "userBlocks";
    // Until presets arrive, keep the picked name, or its folds are lost.
    let presetsHeard = false;
    // With one side refined, edit that side. Set before drawing, since blocks,
    // folds and the picker read it.
    function holdSide() {
        if (cfg.refineSide === "replies")
            editing = "blocks";
        else if (cfg.refineSide === "mine")
            editing = "userBlocks";
    }
    // Every assignment goes through here. Each list has its own pick.
    const pickKey = () => (editingYours() ? "presetPickYours" : "presetPick");
    function currentPick() {
        return String(cfg[pickKey()] == null ? "" : cfg[pickKey()]);
    }
    function pickPreset(name) {
        cfg[pickKey()] = String(name == null ? "" : name);
        persist(true);
    }
    function repick(from, to) {
        for (const k of ["presetPick", "presetPickYours"])
            if (cfg[k] === from)
                cfg[k] = to;
        persist(true);
    }
    // Keep the eye still and Reduce motion are attributes on the page root;
    // removed in teardown. Reduce motion also stills the eye.
    //
    // Whether panel help is shown. See showHelp.
    function helpOn() {
        return cfg.showHelp !== false;
    }
    function stillEyes() {
        try {
            if (typeof document === "undefined")
                return;
            const root = document.documentElement;
            // Only #rrggbb reaches the stylesheet.
            for (const [key, name] of [["cutColor", "--arf-cut-ink"], ["addColor", "--arf-add-ink"]]) {
                const v = String(cfg[key] || "");
                if (/^#[0-9a-f]{6}$/i.test(v))
                    root.style.setProperty(name, v);
                else
                    root.style.removeProperty(name);
            }
            if (cfg.eyeStill || cfg.reduceMotion)
                root.setAttribute("data-arf-still-eyes", "1");
            else
                root.removeAttribute("data-arf-still-eyes");
            if (cfg.freeSelect)
                root.setAttribute("data-arf-free-select", "1");
            else
                root.removeAttribute("data-arf-free-select");
            // The bar's code may not have run yet.
            try {
                if (!cfg.freeSelect)
                    hideSelBar();
            }
            catch (_) { }
            if (cfg.reduceMotion)
                root.setAttribute("data-arf-still", "1");
            else
                root.removeAttribute("data-arf-still");
            // Hides every "?". Help lines follow helpOn via reveal().
            if (helpOn())
                root.removeAttribute("data-arf-nohelp");
            else
                root.setAttribute("data-arf-nohelp", "1");
        }
        catch (_) { }
    }
    stillEyes();
    disposers.push(() => {
        try {
            document.documentElement.removeAttribute("data-arf-still-eyes");
            document.documentElement.removeAttribute("data-arf-still");
            document.documentElement.removeAttribute("data-arf-nohelp");
            document.documentElement.style.removeProperty("--arf-cut-ink");
            document.documentElement.style.removeProperty("--arf-add-ink");
        }
        catch (_) { }
    });
    function noMotion() {
        if (cfg.reduceMotion)
            return true;
        try {
            return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        }
        catch (_) {
            return false;
        }
    }
    // ---- the notice for a Lumiverse on main ----
    // On a server running main, the owner is told once how to switch to staging.
    // The window is shared across extensions via data-lv-staging-guide: the first
    // opens it in an open shadow root and others add their names to .others. Got
    // it, X and an outside tap mark it read on the account. The Android app with
    // its own server and Lumiverse Desktop cannot switch branch, so are not told.
    const STAGING_STEPS = {
        phone: [
            "Tap the sparkle tab at the edge of the screen to open the drawer.",
            "Tap the gear at the right end of the drawer's top row. Settings opens.",
            "Swipe the row of Settings tabs to the left, to near the end, then tap <b>Operator</b>.",
            "Check that <b>Branch</b> says <b>main</b> and <b>Runner IPC</b> says <b>Connected</b>.",
            "Under <b>Server Controls</b>, tap <b>Switch to staging</b>. A window called <b>Switch Branch</b> opens.",
            "Save your work first, since the server restarts for everyone. Then tap <b>Switch to staging</b> in that window.",
            "Once Lumiverse is back, <b>Branch</b> says <b>staging</b>.",
        ],
        computer: [
            "Click the sparkle tab at the edge of the screen to open the drawer. It is on the right unless you moved it.",
            "Click the gear at the bottom of the drawer's side bar. Settings opens.",
            "In the list of Settings tabs on the left, scroll down to near the end and click <b>Operator</b>.",
            "Check that <b>Branch</b> says <b>main</b> and <b>Runner IPC</b> says <b>Connected</b>.",
            "Under <b>Server Controls</b>, click <b>Switch to staging</b>. A window called <b>Switch Branch</b> opens.",
            "Save your work first, since the server restarts for everyone. Then click <b>Switch to staging</b> in that window.",
            "Once Lumiverse is back, <b>Branch</b> says <b>staging</b>.",
        ],
    };
    // Short forms for under the drawing, since on a phone the list is off screen.
    const STAGING_SHORT = ["Open the drawer", "Open Settings", "Open Operator", "Check the branch", "Switch to staging", "Confirm it", "Done"];
    // Milliseconds.
    const STAGING_STEP_MS = 2800;
    const STAGING_CSS = 
    // Inherit the page font and Lumiverse's font scale.
    ":host{display:block;color:var(--lumiverse-text,#ebebf5);font-size:calc(14px * var(--lumiverse-font-scale,1));line-height:1.55}" +
        "*{box-sizing:border-box}" +
        "p{margin:0 0 10px}" +
        ".others{margin:0 0 10px;color:var(--lumiverse-text-muted,rgba(235,235,245,.7));overflow-wrap:anywhere}" +
        ".others b{color:var(--lumiverse-text,#ebebf5)}" +
        ".others b+b::before{content:', ';font-weight:400}" +
        ".warn{padding:10px 12px;border-radius:var(--lumiverse-radius,8px);border:1px solid rgba(245,158,11,.45);background:rgba(245,158,11,.1)}" +
        ".muted{color:var(--lumiverse-text-muted,rgba(235,235,245,.7))}" +
        ".seg{position:relative;display:flex;gap:4px;margin:0 0 10px;padding:3px;border-radius:999px;background:var(--lumiverse-fill-subtle,rgba(255,255,255,.06));width:max-content;max-width:100%}" +
        ".seg button{position:relative;min-height:30px;padding:4px 14px;border-radius:999px;border:0;background:transparent;box-shadow:none;font-weight:500;color:var(--lumiverse-text-muted,rgba(235,235,245,.7))}" +
        ".seg button[aria-pressed=true]{background:var(--lumiverse-primary-020,rgba(147,112,219,.2));color:var(--lumiverse-text,#ebebf5)}" +
        // Buttons draw no mark of their own until this flowing one exists.
        ".seg i{position:absolute;display:none;border-radius:999px;background:var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
        ".seg[data-flow] i{display:block}.seg[data-flow] button{background:none}" +
        // The drawn screen mimics Lumiverse; on1 to on7 is the current step and at1
        // to at7 the steps reached. All colors come from the --d- theme values.
        ".film{position:relative;margin:0 auto 10px;border-radius:12px;overflow:hidden;--d-bg:var(--lumiverse-bg-deep,#0d0f1c);--d-panel:var(--lumiverse-bg,#171a2c);--d-win:var(--lumiverse-bg-elevated,#1b1d30);--d-ink:var(--lumiverse-text,#e4e4ef);--d-muted:var(--lumiverse-text-muted,rgba(235,235,245,.6));--d-fill:color-mix(in srgb,var(--d-ink) 8%,transparent);--d-line:color-mix(in srgb,var(--d-ink) 13%,transparent);--d-warn:color-mix(in srgb,var(--lumiverse-warning,#f59e0b) 45%,var(--d-ink));--d-ok:color-mix(in srgb,var(--lumiverse-success,#22c55e) 45%,var(--d-ink));background:var(--d-bg);color:var(--d-ink);border:1px solid var(--lumiverse-border,rgba(255,255,255,.12));user-select:none;font-size:clamp(7px,1.5vw,11px)}" +
        ".film.computer{width:100%;aspect-ratio:16/10}" +
        ".film.phone{width:min(200px,62%);aspect-ratio:9/16;font-size:8.5px}" +
        ".film.snap *{transition:none!important}" +
        ".film *{transition:transform .5s cubic-bezier(.2,.8,.3,1),opacity .4s ease,background-color .4s ease,box-shadow .4s ease,left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1)}" +
        ".chat{position:absolute;inset:8% 10% 8% 6%;display:flex;flex-direction:column;gap:7%}" +
        ".chat i{display:block;height:5%;border-radius:4px;background:var(--d-fill)}" +
        ".chat i:nth-child(2){width:70%}.chat i:nth-child(3){width:85%}.chat i:nth-child(4){width:50%}" +
        // The tab sits on the drawer's outer edge, so it stays visible once open.
        ".drawer{position:absolute;top:0;right:0;bottom:0;width:36%;display:flex;background:var(--d-panel);border-left:1px solid var(--d-line);transform:translateX(calc(100% + 1px))}" +
        ".phone .drawer{width:94%;flex-direction:column}" +
        ".edge{position:absolute;right:100%;top:44%;width:13%;height:12%;border-radius:6px 0 0 6px;background:var(--lumiverse-primary,#9b87f3);opacity:.85}" +
        ".phone .edge{width:8.5%;height:9%}" +
        ".edge{display:flex;align-items:center;justify-content:center}.edge svg{width:78%;fill:#fff}" +
        ".rail{width:16%;display:flex;flex-direction:column;align-items:center;gap:5%;padding:8% 0;background:color-mix(in srgb,var(--d-ink) 5%,var(--d-bg))}" +
        ".phone .rail{width:100%;height:8%;flex-direction:row;gap:6%;padding:0 6%}" +
        ".rail b{display:block;width:56%;aspect-ratio:1;border-radius:4px;background:color-mix(in srgb,var(--d-ink) 14%,transparent)}" +
        ".phone .rail b{width:auto;height:50%}" +
        ".gear{margin-top:auto;width:60%;aspect-ratio:1;display:flex;color:var(--d-muted)}" +
        ".gear svg{width:100%;height:100%;fill:currentColor}" +
        ".phone .gear{margin:0 0 0 auto;width:auto;height:52%}" +
        ".dlines{flex:1;display:flex;flex-direction:column;gap:6%;padding:10% 8%}" +
        ".dlines i{display:block;height:6%;border-radius:3px;background:var(--d-fill)}" +
        ".win{position:absolute;display:flex;background:linear-gradient(var(--d-win),var(--d-win)),var(--d-bg);border:1px solid var(--d-line);border-radius:8px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.35);opacity:0;transform:translateY(6px)}" +
        ".computer .win{left:8%;right:8%;top:8%;bottom:8%}" +
        ".phone .win{left:4%;right:4%;top:5%;bottom:5%;flex-direction:column}" +
        ".side{position:relative;flex:none;width:26%;overflow:hidden;container-type:size;background:var(--lumiverse-primary-010,rgba(147,112,219,.07));border-right:1px solid var(--d-line)}" +
        ".phone .side{width:auto;height:9%;border-right:0;border-bottom:1px solid var(--d-line);container-type:size}" +
        ".tabtrack{display:flex;flex-direction:column;gap:1px;padding:4px}" +
        ".phone .tabtrack{flex-direction:row;padding:0 4px;height:100%;align-items:center;width:max-content}" +
        ".tabtrack span{display:block;flex:none;padding:2px 5px;border-radius:4px;white-space:nowrap;color:var(--d-muted)}" +
        ".pane{flex:1;position:relative}" +
        ".rows{position:absolute;inset:7% 6% auto 6%;display:flex;flex-direction:column;gap:6px;opacity:0;transform:translateY(4px)}" +
        ".row{display:flex;justify-content:space-between;gap:6px;padding:3px 6px;border-radius:5px;background:var(--d-fill)}" +
        ".row em{font-style:normal;color:var(--d-warn)}" +
        ".row.ipc em{color:var(--d-ok)}" +
        ".sct{margin-top:4px;color:var(--d-muted);letter-spacing:.02em}" +
        ".btns{display:flex;flex-wrap:wrap;gap:4px}" +
        ".btns span{padding:3px 6px;border-radius:5px;background:color-mix(in srgb,var(--d-ink) 10%,transparent);white-space:nowrap}" +
        ".btns .sw{background:var(--lumiverse-primary-020,rgba(147,112,219,.25));border:1px solid var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
        ".restart{position:absolute;left:50%;bottom:4%;transform:translate(-50%,8px);display:flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:linear-gradient(var(--d-win),var(--d-win)),var(--d-bg);border:1px solid var(--d-line);white-space:nowrap;opacity:0}" +
        ".restart svg,.row .vs svg{width:1.3em;height:1.3em;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;flex:none}" +
        ".row .vs svg{vertical-align:-.3em;margin-right:3px}" +
        ".ask{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.4);opacity:0}" +
        ".ask>div{display:flex;flex-direction:column;gap:5px;max-width:88%;padding:8px 10px;border-radius:7px;background:linear-gradient(var(--d-win),var(--d-win)),var(--d-bg);border:1px solid var(--d-line);box-shadow:0 8px 24px rgba(0,0,0,.35);transform:translateY(4px)}" +
        ".ask .btns{justify-content:flex-end;margin-top:2px}" +
        // The phone's finger, see-through so words under it read.
        ".dot{position:absolute;width:clamp(11px,6.5%,14px);aspect-ratio:1;translate:-50% -50%;border-radius:50%;background:rgba(255,255,255,.6);box-shadow:0 0 0 2px rgba(0,0,0,.45);left:70%;top:70%;opacity:0;pointer-events:none;z-index:2}" +
        // The computer's pointer, placed by its top left tip.
        ".computer .dot{width:clamp(9px,2.6%,12px);aspect-ratio:12/19;translate:none;border-radius:0;background:none;box-shadow:none;transform-origin:0 0;filter:drop-shadow(0 0 1px var(--d-win)) drop-shadow(0 1px 2px rgba(0,0,0,.5))}" +
        ".computer .dot::before{content:'';position:absolute;inset:0;background:var(--d-ink);clip-path:polygon(0 0,0 89%,33% 69%,55% 100%,75% 95%,54% 65%,100% 65%)}" +
        ".dot.tap::after{content:'';position:absolute;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;box-sizing:border-box;border-radius:50%;border:2px solid color-mix(in srgb,var(--d-ink) 85%,transparent);animation:lvsg-tap .6s ease-out both}" +
        ".computer .dot.tap::after{left:0;top:0}" +
        ".dot.tap{animation:lvsg-press .38s ease-out}" +
        ".hit{animation:lvsg-down .38s ease-out}" +
        "@keyframes lvsg-press{35%{scale:.72}72%{scale:1.08}}" +
        "@keyframes lvsg-down{35%{translate:0 2px}72%{translate:0 -1px}}" +
        "@keyframes lvsg-tap{from{opacity:1;transform:scale(.4)}to{opacity:0;transform:scale(1.3)}}" +
        // A tap's effect waits for the pointer to arrive.
        ".film.at1 .drawer{transform:none}" +
        ".film.at2 .win{opacity:1;transform:none}" +
        ".film.at3 .rows{opacity:1;transform:none}" +
        ".film.computer.at3 .tabtrack{transform:translateY(min(0px,calc(-100% + 100cqh)))}" +
        ".film.phone.at3 .tabtrack{transform:translateX(min(0px,calc(-100% + 100cqw)))}" +
        ".film.computer.at3 .tabtrack .op{background:var(--lumiverse-primary-020,rgba(147,112,219,.3));color:var(--d-ink)}" +
        ".film.phone.at3 .tabtrack .op{box-shadow:inset 0 -2px 0 var(--lumiverse-primary,#9b87f3);border-radius:4px 4px 0 0;color:var(--d-ink)}" +
        ".film.on4 .row{box-shadow:0 0 0 2px var(--d-warn)}" +
        ".film.on4 .row.ipc{box-shadow:0 0 0 2px var(--d-ok)}" +
        ".film.on5 .rows .sw,.film.on6 .ask .sw{box-shadow:0 0 0 2px var(--d-ink)}" +
        ".film.at5 .ask{opacity:1}.film.at5 .ask>div{transform:none}" +
        ".film.at6 .ask{opacity:0}" +
        ".film.at6 .restart{opacity:1;transform:translate(-50%,0)}" +
        ".film.at7 .restart{opacity:0}" +
        ".film.at7 .row em.val{color:var(--d-ok)}" +
        // On step 3 the tabs scroll before Operator is tapped.
        ".film.on1 .drawer,.film.on2 .win,.film.on5 .ask,.film.on5 .ask>div,.film.on6 .ask{transition-delay:.95s}" +
        ".film.on6 .restart{transition-delay:1.25s}" +
        ".film.on3 .rows,.film.on3 .tabtrack .op{transition-delay:1.55s}" +
        ".row .vs,.film.at7 .row .vm{display:none}" +
        ".film.at7 .row .vs{display:inline}" +
        ".film .dot{opacity:1}" +
        ".film.on7 .dot{opacity:0}" +
        ".cap{margin:0 0 8px;text-align:center;font-weight:600;min-height:1.55em}" +
        ".steps{margin:0 0 10px;padding-left:22px}" +
        ".steps li{margin:0 0 6px;padding:2px 4px 2px 2px;border-radius:6px;cursor:pointer;color:var(--lumiverse-text-muted,rgba(235,235,245,.7));transition:background-color .3s ease,color .3s ease}" +
        ".steps li.now{color:var(--lumiverse-text,#ebebf5);background:var(--lumiverse-primary-010,rgba(147,112,219,.12))}" +
        ".ctl{display:flex;justify-content:center;gap:6px;margin:0 0 10px}" +
        ".row2{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:12px}" +
        "a{color:var(--lumiverse-primary,#9b87f3);text-underline-offset:3px;padding:8px 2px}" +
        "button{appearance:none;min-height:36px;padding:8px 18px;border-radius:var(--lumiverse-radius,8px);cursor:pointer;" +
        "border:1px solid var(--lumiverse-border,rgba(255,255,255,.16));background:var(--lumiverse-fill-subtle,rgba(255,255,255,.06));" +
        "color:var(--lumiverse-text,#ebebf5);font:inherit;font-weight:500;line-height:normal;" +
        "box-shadow:inset 0 -2px 0 color-mix(in srgb,currentColor 30%,transparent)}" +
        "button.main{font-weight:600;border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5));background:var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
        "button:disabled{opacity:.45;cursor:default}" +
        "button:focus-visible,a:focus-visible,li:focus-visible{outline:2px solid var(--lumiverse-primary,#9b87f3);outline-offset:2px}" +
        "[hidden]{display:none!important}" +
        "@media (pointer:coarse){button{min-height:40px}.seg button{min-height:36px}}" +
        ":host([data-still]) .film *{transition:none!important;animation:none!important}" +
        // Press movement; data-down because a phone can draw :active late or not at
        // all.
        "@media (prefers-reduced-motion:no-preference){:host(:not([data-still])) button{transition:transform 180ms cubic-bezier(.3,1.5,.5,1)}" +
        ":host(:not([data-still])) button:not(:disabled):is(:active,[data-down]){transform:translateY(2px);transition:transform 60ms cubic-bezier(0,0,.58,1)}}";
    function stagingNotice(o) {
        let done = false;
        let tries = 0;
        let wait = null;
        let watch = null;
        let tick = null;
        let close = null;
        // Desktop's built-in server updates from the tray and has no branch.
        const desktop = async () => {
            try {
                const ac = typeof AbortController === "function" ? new AbortController() : null;
                const t = setTimeout(() => ac && ac.abort(), 3000);
                const r = await fetch("/api/v1/system/info", ac ? { signal: ac.signal } : {});
                clearTimeout(t);
                if (!r.ok)
                    return false;
                const info = await r.json();
                return !!info && !!info.backend && info.backend.distribution === "bundled";
            }
            catch (_) {
                return false;
            }
        };
        const readOnClose = (box) => {
            watch = setInterval(() => {
                if (box.isConnected)
                    return;
                clearInterval(watch);
                if (!done)
                    o.markSeen();
            }, 500);
        };
        const show = () => {
            const there = document.querySelector("[data-lv-staging-guide]");
            const others = there && there.shadowRoot ? there.shadowRoot.querySelector(".others") : null;
            if (there && others) {
                const names = Array.from(others.querySelectorAll("b")).map((b) => b.textContent);
                if (there.getAttribute("data-lv-staging-guide") !== o.name && names.indexOf(o.name) < 0) {
                    const b = document.createElement("b");
                    b.textContent = o.name;
                    others.appendChild(b);
                    others.hidden = false;
                }
                readOnClose(there);
                return;
            }
            if (!o.ctx || !o.ctx.ui || typeof o.ctx.ui.showModal !== "function")
                return;
            const modal = o.ctx.ui.showModal({ title: o.name + " · Built for staging", width: 600, maxHeight: 860 });
            const root = modal && modal.root;
            if (!root || typeof root.attachShadow !== "function")
                return;
            root.setAttribute("data-lv-staging-guide", o.name);
            // Clonable, so the fade-out copy keeps its text.
            const pane = root.attachShadow({ mode: "open", clonable: true });
            pane.innerHTML =
                "<style>" + STAGING_CSS + "</style>" +
                    '<p class="others" aria-live="polite" hidden>Also built for staging: </p>' +
                    '<p class="warn" role="alert"></p>' +
                    "<p>You can keep using it on main. To switch, the server owner does this:</p>" +
                    '<div class="seg" role="group" aria-label="Steps for"><i></i><button type="button" data-dev="phone">On a phone</button><button type="button" data-dev="computer">On a computer</button></div>' +
                    '<div class="film" aria-hidden="true"><div class="chat"><i></i><i></i><i></i><i></i></div>' +
                    '<div class="drawer"><div class="edge"><svg viewBox="0 0 24 24"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg></div><div class="rail"><b></b><b></b><b></b><span class="gear"><svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M20.03 9.54 L22.72 9.53 L22.72 14.47 L20.03 14.46 L19.42 15.94 L21.33 17.83 L17.83 21.33 L15.94 19.42 L14.46 20.03 L14.47 22.72 L9.53 22.72 L9.54 20.03 L8.06 19.42 L6.17 21.33 L2.67 17.83 L4.58 15.94 L3.97 14.46 L1.28 14.47 L1.28 9.53 L3.97 9.54 L4.58 8.06 L2.67 6.17 L6.17 2.67 L8.06 4.58 L9.54 3.97 L9.53 1.28 L14.47 1.28 L14.46 3.97 L15.94 4.58 L17.83 2.67 L21.33 6.17 L19.42 8.06ZM15.4 12A3.4 3.4 0 1 0 8.6 12A3.4 3.4 0 1 0 15.4 12Z"/></svg></span></div><div class="dlines"><i></i><i></i><i></i></div></div>' +
                    '<div class="win"><div class="side"><div class="tabtrack"><span>Account</span><span>Display</span><span>Chat</span><span>Extensions</span><span>Guided Gen</span><span>Quick Replies</span><span>Web Search</span><span>Embeddings</span><span>Memory Cortex</span><span>Notifications</span><span>Voice</span><span>MCP Servers</span><span>Advanced</span><span>Data</span><span>Diagnostics</span><span class="op">Operator</span></div></div>' +
                    '<div class="pane"><div class="rows"><div class="row"><span>Branch</span><em class="val"><span class="vm">main</span><span class="vs"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>staging</span></em></div><div class="row ipc"><span>Runner IPC</span><em>Connected</em></div>' +
                    '<div class="sct">Server Controls</div><div class="btns"><span>Check for Updates</span><span class="sw">Switch to staging</span><span>Restart Server</span></div></div></div></div>' +
                    '<div class="ask"><div><b>Switch Branch</b><span>Switch to the "staging" branch?</span><div class="btns"><span>Cancel</span><span class="sw">Switch to staging</span></div></div></div><div class="restart"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5"/></svg>The server restarts...</div><div class="dot"></div></div>' +
                    '<p class="cap" aria-hidden="true"></p>' +
                    '<div class="ctl"><button type="button" data-go="back">Back</button><button type="button" data-go="play">Play</button><button type="button" data-go="next">Next</button></div>' +
                    '<ol class="steps"></ol>' +
                    '<p class="muted">Only the server owner can switch. If someone else runs your Lumiverse, send them these steps. This window shows once.</p>' +
                    '<div class="row2"><a target="_blank" rel="noopener noreferrer">Why staging?</a><button type="button" class="main" data-go="ok">Got it</button></div>';
            if (o.still())
                root.setAttribute("data-still", "");
            // Held at least 90 ms so a short tap shows; released on scroll.
            pane.addEventListener("pointerdown", (e) => {
                const b = e.target && e.target.closest ? e.target.closest("button") : null;
                if (!b || b.disabled || e.pointerType === "mouse")
                    return;
                const at = Date.now();
                b.setAttribute("data-down", "");
                const up = () => setTimeout(() => b.removeAttribute("data-down"), Math.max(0, 90 - (Date.now() - at)));
                b.addEventListener("pointerup", up, { once: true });
                b.addEventListener("pointercancel", () => b.removeAttribute("data-down"), { once: true });
            });
            pane.querySelector(".warn").textContent =
                o.name + " is built and tested on Lumiverse's staging version. This server runs main, so some parts may not work and some settings may be missing.";
            pane.querySelector("a").href = o.link;
            const film = pane.querySelector(".film");
            const list = pane.querySelector(".steps");
            const dot = pane.querySelector(".dot");
            const cap = pane.querySelector(".cap");
            const back = pane.querySelector('[data-go="back"]');
            const next = pane.querySelector('[data-go="next"]');
            const play = pane.querySelector('[data-go="play"]');
            let dev = "computer";
            try {
                if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches)
                    dev = "phone";
            }
            catch (_) { }
            let step = 0;
            let playing = false;
            const AIM = { 1: ".edge", 2: ".gear", 3: ".op", 4: ".row", 5: ".rows .sw", 6: ".ask .sw" };
            const aim = () => {
                const t = film.querySelector(AIM[step] || "");
                if (!t)
                    return;
                const fr = film.getBoundingClientRect();
                const r = t.getBoundingClientRect();
                // Measured in zoomed screen pixels, written in the film's own.
                const z = fr.width / (film.offsetWidth || fr.width) || 1;
                const w = film.offsetWidth || fr.width / z;
                const x = (r.left + r.width / 2 - fr.left) / z;
                // Keeps the pointer inside: the finger is placed by its middle, the
                // mouse by its left.
                dot.style.left = (dev === "phone" ? Math.min(Math.max(x, 9), w - 9) : Math.min(x, w - dot.offsetWidth - 1)) + "px";
                dot.style.top = (r.top + r.height / 2 - fr.top) / z + "px";
            };
            let drawn = -1;
            let drawnDev = "";
            const draw = () => {
                const steps = STAGING_STEPS[dev];
                // Unless moving one step on, first jump to the previous step's state so
                // this step plays from its start.
                if (step !== drawn + 1 || dev !== drawnDev) {
                    film.className = "film " + dev + " snap";
                    for (let i = 1; i < step; i++)
                        film.classList.add("at" + i);
                    void film.offsetWidth;
                }
                const say = step ? step + " of " + steps.length + ": " + STAGING_SHORT[step - 1] : "";
                if (cap.textContent !== say) {
                    cap.textContent = say;
                    if (!o.still() && cap.animate)
                        cap.animate([{ opacity: 0 }, { opacity: 1 }], 250);
                }
                drawn = step;
                drawnDev = dev;
                film.className = "film " + dev;
                for (let i = 1; i <= step; i++)
                    film.classList.add("at" + i);
                if (step)
                    film.classList.add("on" + step);
                dot.classList.remove("tap");
                film.querySelectorAll(".hit").forEach((n) => n.classList.remove("hit"));
                if (AIM[step]) {
                    // Aim after the target stops moving (step 3 scrolls first), then show
                    // the tap ring.
                    const at = step;
                    const late = at === 3 && !o.still() ? 550 : 0;
                    setTimeout(() => {
                        if (!done && film.classList.contains("on" + at))
                            aim();
                    }, late);
                    // Step 4 is only read.
                    if (!o.still() && at !== 4)
                        setTimeout(() => {
                            if (done || !film.classList.contains("on" + at))
                                return;
                            // On a busy page the tabs stop late, so aim step 3 again.
                            if (at === 3)
                                aim();
                            dot.classList.add("tap");
                            const to = film.querySelector(AIM[at]);
                            if (to)
                                to.classList.add("hit");
                        }, late + 750);
                }
                // Keep keyboard focus across the redraw.
                const had = pane.activeElement && pane.activeElement.dataset ? pane.activeElement.dataset.i : undefined;
                list.innerHTML = steps.map((s, i) => '<li tabindex="0" data-i="' + (i + 1) + '"' + (i + 1 === step ? ' class="now" aria-current="step"' : "") + ">" + s + "</li>").join("");
                if (had) {
                    const back = list.querySelector('li[data-i="' + had + '"]');
                    if (back)
                        back.focus({ preventScroll: true });
                }
                back.disabled = step <= 1;
                next.disabled = step >= steps.length;
                play.textContent = playing ? "Pause" : step >= steps.length ? "Play again" : "Play";
                pane.querySelectorAll("[data-dev]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dev === dev)));
            };
            // The device mark flows like a tab mark, animated by frame.
            const seg = pane.querySelector(".seg");
            const mark = seg.querySelector("i");
            let flowing = 0;
            let markAt = null;
            const flowTo = (a, b) => {
                cancelAnimationFrame(flowing);
                if (o.still() || !b.offsetWidth)
                    return;
                const from = markAt || [a.offsetLeft, a.offsetLeft + a.offsetWidth];
                const to = [b.offsetLeft, b.offsetLeft + b.offsetWidth];
                const right = to[0] > from[0];
                let spent = 0;
                let last = 0;
                const move = (now) => {
                    spent += last ? Math.min(now - last, 34) : 0;
                    last = now;
                    const k = Math.min(1, spent / 420);
                    const near = 1 - Math.pow(1 - k, 3);
                    const far = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
                    markAt = [from[0] + (to[0] - from[0]) * (right ? far : near), from[1] + (to[1] - from[1]) * (right ? near : far)];
                    if (k >= 1 || done) {
                        markAt = null;
                        seg.removeAttribute("data-flow");
                        return;
                    }
                    mark.style.cssText = "top:" + b.offsetTop + "px;height:" + b.offsetHeight + "px;left:" + markAt[0] + "px;width:" + (markAt[1] - markAt[0]) + "px";
                    seg.setAttribute("data-flow", "");
                    flowing = requestAnimationFrame(move);
                };
                move(performance.now());
            };
            const stopPlay = () => {
                playing = false;
                clearTimeout(tick);
            };
            const go = (to) => {
                step = Math.max(1, Math.min(STAGING_STEPS[dev].length, to));
                draw();
            };
            const run = () => {
                clearTimeout(tick);
                if (!playing || done)
                    return;
                if (step >= STAGING_STEPS[dev].length) {
                    playing = false;
                    draw();
                    return;
                }
                go(step + 1);
                tick = setTimeout(run, STAGING_STEP_MS);
            };
            const start = () => {
                playing = true;
                if (step >= STAGING_STEPS[dev].length)
                    step = 0;
                run();
            };
            back.addEventListener("click", () => {
                stopPlay();
                go(step - 1);
            });
            next.addEventListener("click", () => {
                stopPlay();
                go(step + 1);
            });
            play.addEventListener("click", () => {
                if (playing) {
                    stopPlay();
                    draw();
                }
                else
                    start();
            });
            const pick = (e) => {
                const li = e.target.closest("li[data-i]");
                if (!li)
                    return;
                if (e instanceof KeyboardEvent && e.key !== "Enter" && e.key !== " ")
                    return;
                e.preventDefault();
                stopPlay();
                go(Number(li.dataset.i));
            };
            list.addEventListener("click", pick);
            list.addEventListener("keydown", pick);
            pane.querySelectorAll("[data-dev]").forEach((b) => b.addEventListener("click", () => {
                const want = b.dataset.dev;
                if (want === dev)
                    return;
                stopPlay();
                flowTo(seg.querySelector('[data-dev="' + dev + '"]'), b);
                dev = want;
                step = 1;
                draw();
            }));
            const shut = o.ease(modal);
            pane.querySelector('[data-go="ok"]').addEventListener("click", shut);
            // Plays once by itself; with Reduce motion it waits on step 1.
            if (o.still()) {
                step = 1;
                draw();
            }
            else {
                step = 0;
                playing = true;
                draw();
                tick = setTimeout(run, 400);
            }
            const again = () => {
                if (step)
                    aim();
            };
            window.addEventListener("resize", again);
            // Lumiverse leaves Escape to the extension. Stop it here so it does not
            // also stop a reply; a window above this one gets it.
            const onKey = (e) => {
                if (e.key !== "Escape" || e.isComposing)
                    return;
                const frame = root.parentElement && root.parentElement.parentElement;
                if (!frame)
                    return;
                const r = frame.getBoundingClientRect();
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                if (!top || !frame.contains(top))
                    return;
                e.preventDefault();
                e.stopImmediatePropagation();
                shut();
            };
            window.addEventListener("keydown", onKey, true);
            const closed = () => {
                stopPlay();
                cancelAnimationFrame(flowing);
                window.removeEventListener("resize", again);
                window.removeEventListener("keydown", onKey, true);
            };
            try {
                modal.onDismiss(() => {
                    closed();
                    if (!done)
                        o.markSeen();
                });
            }
            catch (_) { }
            // Removed any way, it counts as read.
            readOnClose(root);
            close = () => {
                closed();
                try {
                    modal.dismiss();
                }
                catch (_) { }
            };
        };
        const check = async () => {
            if (done)
                return;
            if (!o.ready()) {
                // Read marks not in yet; retry for up to a minute.
                if (++tries < 30)
                    wait = setTimeout(check, 2000);
                return;
            }
            if (o.seen())
                return;
            let branch = null;
            try {
                branch = await o.ask();
            }
            catch (_) {
                branch = null;
            }
            if (done || branch !== "main" || o.seen())
                return;
            if (window.__LUMIVERSE_ANDROID_LOCAL__ === true)
                return;
            if (await desktop())
                return;
            if (done)
                return;
            try {
                show();
            }
            catch (_) { }
        };
        wait = setTimeout(check, 1500);
        return () => {
            done = true;
            clearTimeout(wait);
            clearInterval(watch);
            clearTimeout(tick);
            if (close)
                close();
        };
    }
    // Lumiverse pop-ups have no motion, so frame and shade fade in with a 12px
    // slide. When Lumiverse closes one it is already gone, so an unpressable copy
    // fades out. Moved by frame after first draw, or a busy phone shows only the
    // end.
    const modalGhosts = new Set();
    function easeModal(modal) {
        const IN_MS = 300;
        const OUT_MS = 220;
        let frame = null;
        let shade = null;
        // The scroll position, for the copy.
        let scrolled = 0;
        try {
            const body = modal.root.parentElement;
            if (body)
                body.addEventListener("scroll", () => (scrolled = body.scrollTop), { passive: true });
            frame = body ? body.parentElement : null;
            shade = frame ? frame.parentElement : null;
            // Only Lumiverse's full page shade is moved.
            if (!shade || shade.parentElement !== document.body || getComputedStyle(shade).position !== "fixed")
                frame = shade = null;
        }
        catch (_) {
            frame = shade = null;
        }
        let leaving = false;
        const play = (box, keys, ms) => {
            try {
                const a = box ? box.animate(keys, { duration: ms, easing: "ease-out", fill: "both" }) : null;
                if (a)
                    a.pause();
                return a;
            }
            catch (_) {
                return null;
            }
        };
        const step = (moves, ms, then) => {
            let spent = 0;
            let last = 0;
            const move = (now) => {
                spent += last ? Math.min(now - last, FOLD_FRAME_MS) : 0;
                last = now;
                for (const a of moves)
                    if (a)
                        a.currentTime = Math.min(spent, ms);
                if (spent < ms)
                    requestAnimationFrame(move);
                else
                    then();
            };
            requestAnimationFrame(() => requestAnimationFrame(move));
        };
        const IN = [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }];
        const OUT = [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(12px)" }];
        // Fade color and grow blur together: as one faded layer, a blur inside the
        // window would pop in at the end.
        const dim = (box, out) => {
            try {
                const cs = getComputedStyle(box);
                const lit = { backgroundColor: cs.backgroundColor };
                const off = { backgroundColor: "transparent" };
                if (cs.backdropFilter && cs.backdropFilter !== "none") {
                    lit.backdropFilter = cs.backdropFilter;
                    off.backdropFilter = "blur(0)";
                }
                return play(box, out ? [lit, off] : [off, lit], out ? OUT_MS : IN_MS);
            }
            catch (_) {
                return null;
            }
        };
        if (shade && frame && !noMotion()) {
            const moves = [dim(shade, false), play(frame, IN, IN_MS)];
            step(moves, IN_MS, () => {
                if (!leaving)
                    for (const a of moves)
                        if (a)
                            a.cancel();
            });
        }
        const ghostOut = () => {
            if (!shade || tornDown || noMotion())
                return;
            try {
                const copy = shade.cloneNode(true);
                for (const n of Array.from(copy.querySelectorAll("[data-spindle-modal],[data-spindle-extension-root],[data-lv-staging-guide]")))
                    ["data-spindle-modal", "data-spindle-extension-root", "data-lv-staging-guide"].forEach((a) => n.removeAttribute(a));
                copy.setAttribute("aria-hidden", "true");
                copy.setAttribute("inert", "");
                copy.style.pointerEvents = "none";
                document.body.appendChild(copy);
                const words = copy.firstElementChild && copy.firstElementChild.lastElementChild;
                if (words)
                    words.scrollTop = scrolled;
                modalGhosts.add(copy);
                const gone = () => {
                    modalGhosts.delete(copy);
                    copy.remove();
                };
                step([dim(copy, true), play(copy.firstElementChild, OUT, OUT_MS)], OUT_MS, gone);
                // A background tab draws no frames.
                setTimeout(gone, 3000);
            }
            catch (_) { }
        };
        try {
            modal.onDismiss(() => {
                if (!leaving)
                    ghostOut();
            });
        }
        catch (_) { }
        return () => {
            if (leaving)
                return;
            leaving = true;
            const done = () => {
                try {
                    modal.dismiss();
                }
                catch (_) { }
            };
            if (!shade || !frame || noMotion())
                return done();
            shade.style.pointerEvents = "none";
            step([dim(shade, true), play(frame, OUT, OUT_MS)], OUT_MS, done);
            setTimeout(done, 3000);
        };
    }
    // The pending account settings request id, else empty. Declared before
    // persist, which reads it.
    let accountAsk = "";
    function persist(now) {
        stillEyes();
        const write = () => {
            saveTimer = null;
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
            }
            catch (_) { }
            // Held while the account copy is unread or pending; oursIsNewer then
            // decides which wins.
            if (unread.settings || accountAsk) {
                sentUp("settings", "", null);
                send({ type: "set_settings", settings: forBackend(), keep: true });
            }
            else
                settingsUp();
            // Deferred so a switch does not pay for the host's render.
            syncExtrasSoon();
        };
        if (now) {
            if (saveTimer)
                clearTimeout(saveTimer);
            write();
            return;
        }
        // Debounce typing; the box also saves on blur.
        if (saveTimer)
            clearTimeout(saveTimer);
        saveTimer = setTimeout(write, 400);
    }
    // ---- the account copy ----
    // localStorage is a cache; the account copy wins when it has anything. Both
    // are handled in the one backend message handler. An unread kind is never
    // written to the account, so it cannot be overwritten; it is retried in 10
    // seconds and on backend ready.
    const unread = {};
    const unreadSaid = {};
    const unreadAgain = {};
    const UNREAD_AGAIN_MS = 10000;
    // Lumiverse's reason as a sentence, or nothing.
    function sayWhy(why) {
        const w = String(why == null ? "" : why).trim().replace(/[.\s]+$/, "");
        return w ? " Lumiverse said: " + w + "." : "";
    }
    function readFailed(what, again, why) {
        unread[what] = true;
        log("problem", "your " + what + " could not be read from your account, so this browser's copy is used and nothing is written to the account. It is asked for again in 10 seconds." + sayWhy(why));
        if (!unreadSaid[what]) {
            unreadSaid[what] = true;
            toast("Your " + what + " could not be read from your account. They are kept in this browser only for now." + sayWhy(why), true, "warning");
        }
        if (unreadAgain[what])
            clearTimeout(unreadAgain[what]);
        unreadAgain[what] = setTimeout(() => {
            unreadAgain[what] = null;
            if (unread[what])
                again();
        }, UNREAD_AGAIN_MS);
    }
    function readWorked(what) {
        unread[what] = false;
        if (unreadAgain[what])
            clearTimeout(unreadAgain[what]);
        unreadAgain[what] = null;
    }
    disposers.push(() => {
        for (const k of Object.keys(unreadAgain))
            if (unreadAgain[k])
                clearTimeout(unreadAgain[k]);
    });
    // Lumiverse silently drops messages during a backend restart, offline, or
    // from an inactive tab, so the ask is retried and the reader told once.
    const SILENT_MS = 15000;
    const SILENT_TRIES = 3;
    const silentTimer = {};
    const silentCount = {};
    const silentSaid = {};
    function waitForAnswer(what, waiting, again) {
        if (silentTimer[what])
            clearTimeout(silentTimer[what]);
        silentTimer[what] = setTimeout(() => {
            silentTimer[what] = null;
            if (tornDown)
                return;
            if (!waiting()) {
                silentCount[what] = 0;
                return;
            }
            silentCount[what] = (silentCount[what] || 0) + 1;
            if (silentCount[what] >= SILENT_TRIES && !silentSaid[what]) {
                silentSaid[what] = true;
                log("problem", "your " + what + " had no answer from your account after " + silentCount[what] + " tries. This browser's copy is used, nothing is written to the account, and they are asked for every 15 seconds.");
                toast("Auto Refine had no answer about your " + what + " from your account. This browser's copy is used for now, and it keeps asking.", true, "warning");
            }
            again();
        }, SILENT_MS);
    }
    disposers.push(() => {
        for (const k of Object.keys(silentTimer))
            if (silentTimer[k])
                clearTimeout(silentTimer[k]);
    });
    // ---- saves the account has not confirmed ----
    // Saves can be dropped silently, so each has an id and is resent until
    // answered. At the next load, if the account copy still matches what this
    // browser last saw, the local change goes up; otherwise the account wins.
    const UNSENT_KEY = "lv-auto-refine:unsent:v1";
    const UNSENT_AGAIN_MS = 10000;
    // Then left for the next load to decide.
    const UNSENT_TRIES = 6;
    const seenOnAccount = {};
    const waitingOn = {};
    try {
        const got = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(UNSENT_KEY) || "{}") : {};
        if (got && typeof got === "object") {
            const seen = got.seen && typeof got.seen === "object" ? got.seen : {};
            for (const k of Object.keys(seen))
                if (typeof seen[k] === "string")
                    seenOnAccount[k] = seen[k];
            const wait = got.waiting && typeof got.waiting === "object" ? got.waiting : {};
            for (const k of Object.keys(wait)) {
                const w = wait[k];
                if (w && typeof w.base === "string")
                    waitingOn[k] = { id: String(w.id || ""), base: w.base, sent: String(w.sent || "") };
            }
        }
    }
    catch (_) { }
    function keepUnsent() {
        try {
            if (typeof localStorage !== "undefined")
                localStorage.setItem(UNSENT_KEY, JSON.stringify({ seen: seenOnAccount, waiting: waitingOn }));
        }
        catch (_) { }
    }
    // A short mark of a saved copy; empty for none.
    function copyMark(v) {
        if (v == null)
            return "";
        if (Array.isArray(v) && !v.length)
            return "";
        if (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)
            return "";
        let text = "";
        try {
            text = JSON.stringify(v);
        }
        catch (_) {
            return "";
        }
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return text.length.toString(36) + "." + h.toString(36);
    }
    // A change waiting on the account. An empty id means held while unread; the
    // load decides.
    function sentUp(what, id, value) {
        const w = waitingOn[what];
        waitingOn[what] = { id: id, base: w ? w.base : seenOnAccount[what] || "", sent: id ? copyMark(value) : "" };
        keepUnsent();
        // Resends do not reset the count, or it never runs out.
        if (!resending)
            unsentTries = 0;
        unsentSoon();
    }
    function savedUp(msg) {
        const what = String(msg && msg.what || "");
        const w = waitingOn[what];
        if (!w || !w.id || w.id !== msg.saveId)
            return;
        seenOnAccount[what] = w.sent;
        delete waitingOn[what];
        keepUnsent();
        delete failSaid[what];
    }
    // A failed save is reported once per kind until one works, not retried, and
    // left unsent so the next load sends it. Answers for older saves are ignored.
    const failSaid = {};
    function saveFailed(msg) {
        const what = String((msg && msg.what) || "settings");
        const w = waitingOn[what];
        if (w && w.id && (!msg.saveId || msg.saveId === w.id)) {
            waitingOn[what] = { id: "", base: w.base, sent: "" };
            keepUnsent();
        }
        log("problem", "your " + what + " could not be saved to your account. They are saved in this browser, and are sent up the next time the panel loads." + sayWhy(msg && msg.why));
        if (!failSaid[what]) {
            failSaid[what] = true;
            toast("Could not save your " + what + " to your account. They are saved in this browser, and are sent up the next time Lumiverse loads." + sayWhy(msg && msg.why), true, "error");
        }
        paint();
    }
    // True at load when a local change never reached the account and nothing was
    // saved there since.
    function oursIsNewer(what, value) {
        const now = copyMark(value);
        const w = waitingOn[what];
        if (w && now === w.base)
            return true;
        seenOnAccount[what] = now;
        delete waitingOn[what];
        keepUnsent();
        return false;
    }
    // Another account's copy is never sent up.
    function dropUnsent(what) {
        delete waitingOn[what];
        delete seenOnAccount[what];
        keepUnsent();
    }
    const resend = {};
    let unsentTimer = null;
    let unsentTries = 0;
    let resending = false;
    function unsentSoon() {
        if (unsentTimer)
            clearTimeout(unsentTimer);
        unsentTimer = setTimeout(sendUnsent, UNSENT_AGAIN_MS);
    }
    function sendUnsent() {
        unsentTimer = null;
        if (tornDown)
            return;
        if (++unsentTries > UNSENT_TRIES) {
            const what = Object.keys(waitingOn).filter((k) => waitingOn[k].id);
            if (what.length) {
                log("problem", "your " + what.join(" and ") + " did not reach your account. They are saved in this browser, and are sent up the next time the panel loads.");
                toast("Your " + what.join(" and ") + " did not reach your account yet. They are saved in this browser, and are sent up the next time Lumiverse loads.", true, "warning");
            }
            return;
        }
        let left = false;
        for (const what of Object.keys(waitingOn)) {
            if (!waitingOn[what].id || !resend[what])
                continue;
            left = true;
            log("setup", "your " + what + " had no answer from your account, so they were sent again");
            resending = true;
            try {
                resend[what]();
            }
            finally {
                resending = false;
            }
        }
        if (left)
            unsentSoon();
    }
    disposers.push(() => {
        if (unsentTimer)
            clearTimeout(unsentTimer);
        unsentTimer = null;
    });
    function settingsUp() {
        const id = newId();
        const settings = forBackend();
        sentUp("settings", id, settings);
        send({ type: "set_settings", settings: settings, saveId: id });
    }
    resend.settings = () => persist(true);
    // The account mark per kind, since two accounts can share a browser. A copy
    // is never used for, or sent to, another account. No mark (older copy, or a
    // single account server) means this account.
    const OWNER_KEY = "lv-auto-refine:owner:v1";
    function copyIsTheirs(what, who) {
        const mark = typeof who === "string" ? who : "";
        if (!mark)
            return true;
        let owners = {};
        try {
            if (typeof localStorage !== "undefined") {
                const got = JSON.parse(localStorage.getItem(OWNER_KEY) || "{}");
                if (got && typeof got === "object" && !Array.isArray(got))
                    owners = got;
            }
        }
        catch (_) { }
        const was = typeof owners[what] === "string" ? owners[what] : "";
        if (was !== mark) {
            owners[what] = mark;
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.setItem(OWNER_KEY, JSON.stringify(owners));
            }
            catch (_) { }
        }
        return !was || was === mark;
    }
    function loadFromAccount() {
        accountAsk = "arf-load-" + newId();
        send({ type: "load_settings", requestId: accountAsk });
        waitForAnswer("settings", () => !!accountAsk, loadFromAccount);
    }
    // An empty account copy means this browser's goes up.
    function tookAccountSettings(msg) {
        if (!msg || msg.requestId !== accountAsk)
            return;
        accountAsk = "";
        if (msg.failed)
            return readFailed("settings", loadFromAccount, msg.why);
        readWorked("settings");
        // Another account's settings are reset to defaults first.
        const notOurs = !copyIsTheirs("settings", msg.who);
        if (notOurs) {
            dropUnsent("settings");
            for (const k of Object.keys(cfg))
                delete cfg[k];
            Object.assign(cfg, CONFIG, overrides || {});
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.removeItem(STORE_KEY);
            }
            catch (_) { }
            log("setup", "the settings in this browser are another account's, so they were not used", true);
        }
        const s = msg.settings;
        if (!notOurs && oursIsNewer("settings", s)) {
            settingsUp();
            syncExtras();
            log("setup", "a change made here had not reached your account, so it was sent up", true);
            paint();
            return;
        }
        if (s && typeof s === "object" && Object.keys(s).length) {
            Object.assign(cfg, coerceSaved(carryOldNames(s)));
            // Apply page-level colors and marks now; nothing is saved here.
            stillEyes();
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
            }
            catch (_) { }
            // keep: held, not written again.
            send({ type: "set_settings", settings: forBackend(), keep: true });
            askUndoable();
            syncExtras();
            log("setup", "settings loaded from your account", true);
            paint();
            return;
        }
        try {
            if (typeof localStorage !== "undefined" && localStorage.getItem(STORE_KEY)) {
                settingsUp();
                log("setup", "settings moved up to your account", true);
            }
        }
        catch (_) { }
        // A new install starts on current defaults, so every moved default is
        // marked told. Written with the first change.
        if ((!savedHere || notOurs) && !String(cfg.movedSeen || ""))
            cfg.movedSeen = allMovedMarks();
        if (notOurs) {
            stillEyes();
            send({ type: "set_settings", settings: forBackend(), keep: true });
            syncExtras();
            paint();
        }
    }
    // A tab back after this long asks the account again before changes, unless a
    // save is pending, so old settings do not overwrite newer ones.
    const STALE_AFTER_MS = 30000;
    let hiddenAt = 0;
    function onVisible() {
        try {
            if (typeof document === "undefined")
                return;
            if (document.visibilityState === "hidden") {
                hiddenAt = Date.now();
                if (busy)
                    awayInRun = true;
                return;
            }
            cameBack();
            if (!hiddenAt || Date.now() - hiddenAt < STALE_AFTER_MS || saveTimer)
                return;
            hiddenAt = 0;
            loadFromAccount();
            loadPresetsFromAccount();
            loadSetupsFromAccount();
            loadStateFromAccount();
            // A connection may have been added meanwhile.
            send({ type: "list_decision_connections", requestId: newId() });
        }
        catch (_) { }
    }
    try {
        if (typeof document !== "undefined" && document.addEventListener) {
            document.addEventListener("visibilitychange", onVisible);
            disposers.push(() => {
                try {
                    document.removeEventListener("visibilitychange", onVisible);
                }
                catch (_) { }
            });
        }
    }
    catch (_) { }
    // Not every browser or embedding app reports return, so focus, pageshow and
    // the first touch or key count too.
    try {
        if (typeof window !== "undefined" && window.addEventListener) {
            const back = () => {
                try {
                    cameBack();
                }
                catch (_) { }
            };
            const backOn = ["focus", "pageshow"];
            for (const t of backOn)
                window.addEventListener(t, back);
            document.addEventListener("pointerdown", back, true);
            document.addEventListener("keydown", back, true);
            disposers.push(() => {
                try {
                    for (const t of backOn)
                        window.removeEventListener(t, back);
                    document.removeEventListener("pointerdown", back, true);
                    document.removeEventListener("keydown", back, true);
                }
                catch (_) { }
            });
        }
    }
    catch (_) { }
    // On return, ask about a shown run first, even past its time, so a finished
    // refine is not given up.
    function cameBack() {
        if (lookingAway())
            return;
        if (busy && awayInRun)
            checkRun();
        showHeldNotes();
    }
    let chatsOff = [];
    try {
        if (typeof localStorage !== "undefined") {
            const raw = localStorage.getItem(CHATS_OFF_KEY);
            const list = raw ? JSON.parse(raw) : [];
            if (Array.isArray(list))
                chatsOff = list.map((x) => String(x));
        }
    }
    catch (_) { }
    // Ids this tab asked with: answers go to every tab and device of the account.
    const askedHere = new Set();
    const ASKED_MAX = 200;
    const ANSWERS = new Set([
        "refine_result", "swap_result", "snip_result", "undo_result", "undo_part_result",
        "try_result", "refine_all_done", "prompt_preview", "active_chat",
    ]);
    const send = (msg) => {
        if (msg && typeof msg.requestId === "string" && msg.requestId) {
            askedHere.add(msg.requestId);
            if (askedHere.size > ASKED_MAX)
                askedHere.delete(askedHere.values().next().value);
        }
        try {
            if (ctx && typeof ctx.sendToBackend === "function")
                ctx.sendToBackend(msg);
        }
        catch (_) { }
    };
    const newId = () => "arf-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    // A restarted backend knows nothing, so resend on each announcement. Sent
    // with keep, never written to the account, which is then asked and wins.
    function armBackend() {
        send({ type: "set_settings", settings: forBackend(), keep: true });
        send({ type: "set_chats_off", chats: chatsOff.slice() });
        // Before the list is asked, so a lost dismiss arrives first.
        forgetTries = 0;
        sendForgets();
        askUndoable();
    }
    // Held by the backend in memory, or on the account with Keep them through an
    // update. Asked after settings, so those switches apply.
    function askUndoable() {
        send({ type: "list_undoable", requestId: newId() });
    }
    // A dismiss is kept here until the backend confirms it, since a restarting
    // backend drops messages.
    const FORGET_KEY = "lv-auto-refine:forget:v1";
    let forgetWaiting = [];
    try {
        const got = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(FORGET_KEY) || "[]") : [];
        if (Array.isArray(got))
            forgetWaiting = got.filter((x) => x && x.chatId != null && x.messageId != null).slice(-200);
    }
    catch (_) { }
    let forgetId = "";
    let forgetTimer = null;
    let forgetTries = 0;
    disposers.push(() => {
        if (forgetTimer)
            clearTimeout(forgetTimer);
        forgetTimer = null;
    });
    function keepForgets() {
        try {
            if (typeof localStorage === "undefined")
                return;
            if (forgetWaiting.length)
                localStorage.setItem(FORGET_KEY, JSON.stringify(forgetWaiting));
            else
                localStorage.removeItem(FORGET_KEY);
        }
        catch (_) { }
    }
    function forgetting(chatId, messageId) {
        const k = undoKey(chatId, messageId);
        return forgetWaiting.some((x) => undoKey(x.chatId, x.messageId) === k);
    }
    function sendForgets() {
        if (forgetTimer)
            clearTimeout(forgetTimer);
        forgetTimer = null;
        if (!forgetWaiting.length || tornDown)
            return;
        forgetId = newId();
        send({ type: "forget_undo", items: forgetWaiting.slice(), saveId: forgetId });
        if (++forgetTries > UNSENT_TRIES)
            return;
        forgetTimer = setTimeout(sendForgets, UNSENT_AGAIN_MS);
    }
    function forgetUndo(items) {
        if (!items.length)
            return;
        for (const x of items)
            if (!forgetting(x.chatId, x.messageId))
                forgetWaiting.push({ chatId: x.chatId, messageId: x.messageId });
        forgetWaiting = forgetWaiting.slice(-200);
        keepForgets();
        forgetTries = 0;
        sendForgets();
    }
    function forgetsDone(msg) {
        if (!msg || msg.saveId !== forgetId)
            return;
        forgetWaiting = [];
        keepForgets();
        if (forgetTimer)
            clearTimeout(forgetTimer);
        forgetTimer = null;
    }
    // ---- state the tab shows ----
    const LOG_MAX = 20;
    const activity = [];
    // The first Log line paints at once; others within this window share one
    // repaint.
    const LOG_PAINT_MS = 120;
    let logPaintedAt = 0;
    let logPaintSoon = null;
    // Paint a frame after a card is put up, so building the panel does not delay
    // it.
    let paintFrameAsked = false;
    function paintAfterFrame() {
        if (paintFrameAsked)
            return;
        paintFrameAsked = true;
        const go = () => {
            paintFrameAsked = false;
            if (!tornDown)
                paintNow();
        };
        try {
            requestAnimationFrame(() => setTimeout(go, 0));
        }
        catch (_) {
            setTimeout(go, 0);
        }
    }
    function log(kind, text, good) {
        activity.unshift({ at: Date.now(), text: String(text), good: !!good, kind: kind });
        while (activity.length > LOG_MAX)
            activity.pop();
        const now = Date.now();
        if (now - logPaintedAt >= LOG_PAINT_MS) {
            logPaintedAt = now;
            // Build rows as they were, then open or close, so notes move.
            paint(rowsShowing());
            return;
        }
        if (logPaintSoon)
            return;
        logPaintSoon = setTimeout(() => {
            logPaintSoon = null;
            logPaintedAt = Date.now();
            paint(rowsShowing());
        }, LOG_PAINT_MS);
    }
    disposers.push(() => {
        if (logPaintSoon)
            clearTimeout(logPaintSoon);
        logPaintSoon = null;
    });
    let lastChatId = null;
    let lastMessageId = null;
    // True only when a real check found no chat open, not when unknown.
    let noChatOpen = false;
    let character = null;
    // Never report no chat while a chat id is known or the address carries one.
    const outsideAnyChat = () => noChatOpen && lastChatId == null && idInUrl() == null;
    // ---- knowing which chat you are in ----
    // Leaving a chat is not reliably announced (CHAT_SWITCHED may carry null or
    // nothing), and getActive returns the most recent chat even on the home
    // screen. So the address is watched, only for whether the held id appears in
    // it, and keeps running with no chat open. Builds without ids in addresses
    // leave urlNamesChats false.
    const URL_TICK_MS = 700;
    // Shorter ids could appear in an address by chance.
    const URL_ID_MIN = 8;
    let urlNamesChats = false;
    let urlTimer = null;
    let urlWas = "";
    // Ticks of asking after the address changes, about 6 seconds, for a chat the
    // server has not caught up with.
    const CHASE_TICKS = 8;
    let chasing = 0;
    // Ticks between slow asks while address and state disagree.
    const SLOW_EVERY = 8;
    let slow = 0;
    // The chat left, which the backend still names as most recent; that answer is
    // dropped.
    let leftBehind = null;
    const hereUrl = () => {
        try {
            return String(location.href || "");
        }
        catch (_) {
            return "";
        }
    };
    const urlHolds = (id) => {
        const t = id == null ? "" : String(id);
        if (t.length < URL_ID_MIN)
            return false;
        return hereUrl().indexOf(t) >= 0;
    };
    const urlParts = () => {
        try {
            return String(location.pathname || "").split("/").filter(Boolean);
        }
        catch (_) {
            return [];
        }
    };
    // ---- reading the id out of the address ----
    // The server lags on a newly made chat. The URL shape is not assumed: where a
    // known id sits in the address is recorded, and only that slot is read later.
    const SLOT_KEY = "lv-auto-refine:url-slot:v1";
    let urlSlot = (() => {
        try {
            const raw = localStorage.getItem(SLOT_KEY);
            const got = raw ? JSON.parse(raw) : null;
            if (got && typeof got.at === "number" && got.at >= 0)
                return { at: got.at, after: got.after == null ? null : String(got.after) };
        }
        catch (_) { }
        return null;
    })();
    // Learned from a known chat and kept across reloads.
    function learnSlot(id) {
        const t = id == null ? "" : String(id);
        if (t.length < URL_ID_MIN)
            return;
        const parts = urlParts();
        const at = parts.indexOf(t);
        if (at < 0)
            return;
        const next = { at: at, after: at > 0 ? parts[at - 1] : null };
        if (urlSlot && urlSlot.at === next.at && urlSlot.after === next.after)
            return;
        urlSlot = next;
        try {
            localStorage.setItem(SLOT_KEY, JSON.stringify(next));
        }
        catch (_) { }
    }
    function idInUrl() {
        if (!urlSlot)
            return null;
        const parts = urlParts();
        const got = parts[urlSlot.at];
        if (!got || got.length < URL_ID_MIN)
            return null;
        // The preceding segment must match too, so other long paths do not read as
        // chats.
        if (urlSlot.after != null && parts[urlSlot.at - 1] !== urlSlot.after)
            return null;
        return got;
    }
    // True when the address names chats but not this one, such as an event from a
    // left chat, another tab or device.
    function elsewhere(id) {
        return id != null && urlSlot != null && idInUrl() == null && !urlHolds(id);
    }
    // Checks the slot, then the whole address, in case a build moved its ids.
    function addressHas(id) {
        const want = id == null ? "" : String(id);
        if (!want)
            return false;
        const slotted = idInUrl();
        return (slotted != null && String(slotted) === want) || urlHolds(id);
    }
    // Clears the chat state; the watch stays on to notice a return.
    function leftTheChat() {
        dropPop();
        if (lastChatId != null)
            leftBehind = lastChatId;
        noChatOpen = true;
        lastChatId = null;
        lastMessageId = null;
        character = null;
        preview = null;
        syncExtrasSoon();
        paint();
    }
    function startUrlWatch() {
        // Read now, while the address is sure to agree.
        if (urlHolds(lastChatId)) {
            urlNamesChats = true;
            learnSlot(lastChatId);
        }
        if (urlTimer)
            return;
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
                // A remembered slot counts, so a page loaded on the home screen knows
                // addresses name chats.
                if (!urlNamesChats && urlSlot == null)
                    return;
                leftTheChat();
                // Chat to chat looks like leaving, and the new chat may not be active
                // yet, so keep asking.
                chasing = CHASE_TICKS;
                askWhereWeAre();
                return;
            }
            // Ask only when the address changes.
            if (now !== urlWas) {
                urlWas = now;
                chasing = CHASE_TICKS;
                askWhereWeAre();
                // Nothing else repaints on an address change.
                paint();
                return;
            }
            // A new chat may take the server a moment, so ask a few times, then stop.
            if (chasing > 0) {
                chasing--;
                askWhereWeAre();
                return;
            }
            // Keep asking slowly while the address says a chat and state says none,
            // and on builds without chat addresses, where a starting backend can
            // wrongly answer none.
            slow++;
            if (slow >= SLOW_EVERY && (idInUrl() != null || urlSlot == null)) {
                slow = 0;
                askWhereWeAre();
            }
        }, URL_TICK_MS);
    }
    function stopUrlWatch() {
        if (!urlTimer)
            return;
        clearInterval(urlTimer);
        urlTimer = null;
    }
    disposers.push(stopUrlWatch);
    let chatAsk = null;
    // Why the chat was asked:
    // - who: a known chat; a "no chat" answer is ignored.
    // - guess: the address id, taken only if the backend finds it.
    // - where: which chat is open; only this may answer none.
    let chatAskWhy = "where";
    function askActiveChat(about) {
        const id = newId();
        chatAsk = id;
        chatAskWhy = about == null ? "where" : "who";
        send({ type: "active_chat", requestId: id, chatId: about == null ? null : about });
    }
    // The address first, since it is right at once; else the server.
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
    // The one place a chat id arrives, so flag, watch and panel agree.
    function sawChat(id, messageId) {
        if (id == null)
            return;
        const changed = String(id) !== String(lastChatId);
        lastChatId = id;
        if (changed)
            syncExtrasSoon();
        noChatOpen = false;
        leftBehind = null;
        chasing = 0;
        // The address shows a known chat, so learn the slot.
        learnSlot(id);
        if (messageId != null)
            lastMessageId = messageId;
        if (changed) {
            lastMessageId = messageId != null ? messageId : null;
            character = null;
            preview = null;
            // Ask by id: unnamed, the server answers its active chat, which lags for
            // a new one.
            askActiveChat(id);
        }
        startUrlWatch();
    }
    let busy = false;
    // Refines that can be put back, keyed by chat and message so a second never
    // drops the first. The backend keeps thirty, and so does the panel.
    const undoable = new Map();
    const UNDO_MAX = 30;
    // Per chat, oldest dropped first.
    const UNDO_PER_CHAT = 5;
    const undoKey = (c, m) => String(c) + ":" + String(m);
    function undoHere() {
        if (lastChatId == null)
            return [];
        const out = [];
        undoable.forEach((v) => {
            if (String(v.chatId) === String(lastChatId))
                out.push(v);
        });
        return out.sort((a, b) => b.at - a.at);
    }
    // The last draft refine. A draft has no message, so it is kept only here, and
    // offered only while the box still holds the refine, so newer typing is not
    // lost.
    let lastDraft = null;
    // Watches the draft box for typing, which ends the way back; removed when
    // nothing is left to watch.
    let draftWatch = null;
    function unwatchDraft() {
        if (!draftWatch)
            return;
        try {
            draftWatch();
        }
        catch (_) { }
        draftWatch = null;
    }
    disposers.push(unwatchDraft);
    function watchDraft(node) {
        unwatchDraft();
        if (!node || typeof node.addEventListener !== "function")
            return;
        const onType = () => {
            // draftBack decides, and clears itself.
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
            }
            catch (_) { }
        };
    }
    function draftBack() {
        if (!lastDraft)
            return null;
        const box = lastDraft.node || composer();
        if (!box)
            return null;
        if (String(box.value == null ? "" : box.value) !== lastDraft.after) {
            lastDraft = null;
            unwatchDraft();
            return null;
        }
        return lastDraft;
    }
    // The newest of the reply and draft refines.
    function newestBack() {
        const reply = undoHere()[0];
        const mine = draftBack();
        if (mine && (!reply || mine.at >= reply.at))
            return { kind: "draft", at: mine.at };
        if (reply)
            return { kind: "reply", at: reply.at, one: reply };
        return null;
    }
    function putDraftBack() {
        const mine = draftBack();
        if (!mine)
            return;
        const box = mine.node || composer();
        if (box && setComposer(box, mine.before)) {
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
    let connections = [];
    // state: "wait", "ok", "old" (Lumiverse without Decision connections),
    // "refused" or "failed" with why.
    let decisions = { list: [], state: "wait", why: "" };
    // found is the server's count, so a list emptied by buttons is not read as
    // none worn out.
    let wornView = {
        state: "idle",
        id: "",
        chatId: null,
        list: [],
        found: 0,
        why: "",
        said: "",
    };
    // Status nodes, so the clock updates without a repaint.
    let liveEls = null;
    // Tallest height of the status lines while running, in CSS pixels, so Stop
    // does not move.
    const holds = {};
    // most: the longest the words can get, measured and removed at once.
    function holdTall(node, slot, lines, most) {
        try {
            if (!busy && !sweep) {
                delete holds[slot];
                if (node.style.minHeight)
                    node.style.minHeight = "";
                return;
            }
            if (!node.isConnected || !node.offsetWidth)
                return;
            const least = lines * (parseFloat(getComputedStyle(node).lineHeight) || 0);
            let h = Math.max(least, cssHeight(node));
            if (most) {
                const real = node.textContent;
                node.textContent = most;
                h = Math.max(h, cssHeight(node));
                node.textContent = real;
            }
            // Grow only past half a pixel: with UI Scale, rounding fractions up would
            // creep.
            if (h > (holds[slot] || 0) + 0.5)
                holds[slot] = Math.ceil(h);
            const want = holds[slot] + "px";
            if (node.style.minHeight !== want)
                node.style.minHeight = want;
        }
        catch (_) { }
    }
    // At least two lines for the countdown, measured with its widest numbers.
    const holdStatus = (words) => holdTall(words, "status", 2, Number(cfg.rateWaits) > 0 ? keep("Trying again in 99s (9 of 9).") + "\nThe provider was busy." : undefined);
    let clock = null;
    let runStartedAt = 0;
    // When the current model call began. Each call gets the full wait, so the
    // countdown and give-up timer start here.
    let callFrom = 0;
    // From the second call on, the status says the time left is for this try.
    let calls = 0;
    // This call's wait in seconds from the backend; null uses the Model tab's.
    let callWait = null;
    // So a reason for a longer wait is logged once per run.
    let waitWhySaid = "";
    let lastRun = null;
    // Log tab counts, this session only.
    const tally = { saved: 0, dropped: 0, undone: 0 };
    // Grouped by the start of the reason; the latest full reason is kept.
    const drops = new Map();
    // The model's notes live on screen and are also kept for the Log. Only a
    // finished refine replaces the kept ones.
    let liveNotes = "";
    let keptNotes = null;
    // The second model's last decision, for the Log card.
    let jevLast = null;
    // Totals since page load, including refines spared.
    const jevTally = { read: 0, spared: 0, failed: 0, cost: 0, rechecked: 0, again: 0 };
    // The last saved refine already announced, so its answer does not repeat it.
    let announced = null;
    // Takes the full answer when sent. Words outside the rewrite are kept even
    // without asked notes, such as why a passage came back unchanged.
    function tookNotes(msg) {
        if (!msg || typeof msg.notes !== "string" || !msg.notes.trim())
            return;
        if (NOTES_TAG.test(msg.notes)) {
            liveNotes = msg.notes;
            return;
        }
        const said = msg.notes.replace(/<\s*REFINED\s*>[\s\S]*?(?:<\s*\/\s*REFINED\s*>|$)/gi, "").trim();
        if (said)
            liveNotes = said;
    }
    // Strips tags: the final text still wraps notes in <REFINE_NOTES>, the
    // streamed text does not.
    const TAG = /<\/?[A-Za-z][\w:.-]*(?:\s[^>]*?)?\/?>/g;
    const NOTES_BODY = /<\s*refine_notes\s*>([\s\S]*?)(?:<\s*\/\s*refine_notes\s*>|$)/i;
    function readable(text) {
        const said = String(text || "");
        // The notes from inside their tags, without the rewrite.
        const hit = NOTES_BODY.exec(said);
        return String(hit ? hit[1] : said)
            .replace(TAG, "")
            .replace(/[ \t]+$/gm, "")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }
    function keepNotes(about) {
        const said = liveNotes.trim();
        if (!said)
            return;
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
    function countDrop(why) {
        const full = String(why || "no reason given");
        const k = full.slice(0, 80);
        drops.set(k, { n: ((drops.get(k) || { n: 0 }).n || 0) + 1, why: full });
        while (drops.size > DROPS_MAX)
            drops.delete(drops.keys().next().value);
    }
    let preview = null;
    let previewBusy = false;
    let previewWaiting = null;
    let previewRaw = false;
    // Tokens of the last refine, sent after the answer. cost is priced per call
    // by the backend; null from backends that do not send it.
    let lastUsed = null;
    // The last chain's passes; empty for a single pass.
    let lastSteps = [];
    // ---- turning tokens into the number people actually want ----
    const hasPrices = () => Number(cfg.costIn) > 0 || Number(cfg.costOut) > 0;
    // No currency symbol, since it is unknown. Two decimals from 1 up, two
    // significant figures below.
    function money(n) {
        if (!Number.isFinite(n) || n <= 0)
            return "0";
        return n >= 1 ? n.toFixed(2) : String(Number(n.toPrecision(2)));
    }
    // Input and output priced separately.
    function costOf(sent, back) {
        return (sent / 1e6) * Number(cfg.costIn || 0) + (back / 1e6) * Number(cfg.costOut || 0);
    }
    const tokenWord = (n, counted) => (counted ? "" : "roughly ") + n.toLocaleString() + " tokens";
    let soundSaid = null;
    let nameWithheld = false;
    // Null until the backend answers, so nothing shows as refused.
    let granted = null;
    let permsAsk = null;
    function askPermissions() {
        const id = newId();
        permsAsk = id;
        send({ type: "get_permissions", requestId: id });
    }
    // The backend's version, which can differ from the panel's. Empty until it
    // answers.
    let backendVersion = "";
    function askBackendVersion() {
        send({ type: "get_backend_version", requestId: newId() });
    }
    const hasPerm = (id) => !granted || granted.indexOf(id) >= 0;
    function missing() {
        const have = granted;
        if (!have)
            return [];
        return PERMS.filter((p) => have.indexOf(p.id) < 0);
    }
    let widgetFailed = false;
    const SOUND_MAX = 512 * 1024;
    // Runs only while something is in flight.
    //
    // The current stage of the run.
    let stage = "";
    let streamed = 0;
    // The backup connection is being asked.
    let onBackup = false;
    // Parallel rewrites in flight, 0 when one.
    let manyAtOnce = 0;
    // Seconds a refine is given, 0 for no limit. The countdown and watchdog both
    // read this; during a call it is the backend's waitSecs.
    function waitCap() {
        const n = busy && callWait != null ? callWait : Number(cfg.timeoutSecs);
        // Matches the backend's default.
        if (!Number.isFinite(n))
            return 240;
        return n <= 0 ? 0 : Math.min(3600, Math.max(5, n));
    }
    function keep(words) {
        return words.replace(/ /g, "\u00a0");
    }
    function stageWords() {
        const words = stageWordsOf();
        if (onBackup && stage !== "waiting" && stage !== "queued" && stage !== "judging" && stage !== "rechecking" && stage !== "again")
            return "Other connection: " + words;
        return words;
    }
    function stageWordsOf() {
        const secs = runStartedAt ? (Date.now() - runStartedAt) / 1000 : 0;
        const clockPart = secs >= 1 ? ", " + keep(sayTime(Math.round(secs) * 1000)) : "";
        // Parallel calls do not stream, so show the count.
        if (manyAtOnce && (stage === "thinking" || stage === "asking"))
            return "Writing " + manyAtOnce + " rewrites at once" + clockPart;
        if (stage === "thinking")
            return "Thinking" + clockPart;
        if (stage === "writing")
            return "Writing" + (streamed ? ", " + streamed.toLocaleString() + (streamed === 1 ? " character" : " characters") : "") + clockPart;
        if (stage === "checking")
            return "Checking the answer" + clockPart;
        if (stage === "judging")
            return WhoName() + " is reading the reply" + clockPart;
        if (stage === "rechecking")
            return WhoName() + " is reading the rewrite" + clockPart;
        if (stage === "again")
            return "Refining once more, since " + whoName() + " still found something" + clockPart;
        if (stage === "queued")
            return "Waiting for another account's refine to finish" + clockPart;
        // Provider busy: countdown on one line, reason on the next, so digits do
        // not reflow it. Same as Auto Retry.
        if (stage === "waiting") {
            const left = Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000));
            if (waitGap)
                return keep("Starting in " + sayTime(left * 1000) + ".") + "\nWaiting for the gap between refines.";
            return (keep("Trying again in " + sayTime(left * 1000) + (waitAt ? " (" + waitAt + " of " + waitOf + ")" : "") + ".") +
                "\nThe provider was busy.");
        }
        if (stage === "retrying")
            return ("That answer failed a check, asking again" +
                (retryAt ? " (" + retryAt + " of " + retryOf + ")" : "") +
                clockPart);
        const cap = waitCap();
        if (!cap)
            return "Refining" + clockPart;
        // The clock covers the whole refine and the time left only this call, so a
        // later try says so. The first call can start late after the second model
        // and is not another try.
        const from = callFrom || runStartedAt;
        const left = Math.max(0, cap - (from ? (Date.now() - from) / 1000 : 0));
        return "Refining" + clockPart + (secs > 8 ? ", " + keep(sayTime(Math.round(left) * 1000) + " left" + (calls > 1 ? " on this try" : "")) : "");
    }
    // Catches a run where nothing comes back. The backend acks on arrival, so no
    // ack within seconds means it is not running, not a slow model.
    let ackTimer = null;
    const ACK_MS = 5000;
    function armAck() {
        if (ackTimer)
            clearTimeout(ackTimer);
        ackTimer = setTimeout(() => {
            ackTimer = null;
            if (!busy && !sweep)
                return;
            // Clear a sweep that never answered too.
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
        if (ackTimer)
            clearTimeout(ackTimer);
        ackTimer = null;
    }
    // Answer timeout for an ask; restarted while a refine runs, since account
    // work is queued.
    const ANSWER_MS = 20000;
    const answerTimers = new Set();
    disposers.push(() => {
        answerTimers.forEach((t) => clearTimeout(t));
        answerTimers.clear();
    });
    function whenNoAnswer(waiting, gaveUp) {
        const arm = () => {
            const t = setTimeout(() => {
                answerTimers.delete(t);
                if (tornDown || !waiting())
                    return;
                if (busy || sweep)
                    return arm();
                gaveUp();
            }, ANSWER_MS);
            answerTimers.add(t);
        };
        arm();
    }
    // Watches a sweep for silence longer than one message could take, reset by
    // each message, call and progress report. Only a new message (fresh) resets
    // past BACKSTOP_S. Off with no wait limit.
    let sweepWatch = null;
    let sweepStepAt = 0;
    function armSweepWatch(fresh) {
        if (fresh || !sweepStepAt)
            sweepStepAt = Date.now();
        else if (Date.now() - sweepStepAt > BACKSTOP_S * 1000)
            return;
        if (sweepWatch)
            clearTimeout(sweepWatch);
        sweepWatch = null;
        const cap = waitCap();
        if (!cap)
            return;
        sweepWatch = setTimeout(() => {
            sweepWatch = null;
            if (!sweep)
                return;
            const got = sweep;
            sweep = null;
            sweepAsk = null;
            log("problem", "the run through the chat stopped answering after reply " + got.at + " of " + got.of);
            toast("Refine every reply here stopped answering. The replies it already refined are kept.", true, "warning");
            paint();
        }, (cap + 30) * 1000);
    }
    function clearSweepWatch() {
        if (sweepWatch)
            clearTimeout(sweepWatch);
        sweepWatch = null;
        sweepStepAt = 0;
    }
    disposers.push(clearSweepWatch);
    let deadman = null;
    // The run check interval. See tickLive.
    const STEADY_CHECK_MS = 20000;
    const CHECK_WAIT_MS = 5000;
    let checkAskedAt = 0;
    let deadAsked = false;
    // Lumiverse gives the second model 30 seconds, plus margin.
    const JUDGE_ROOM_MS = 35000;
    // The longest wait in seconds, whatever the setting; longer waits are capped
    // to it.
    const BACKSTOP_S = 3700;
    // When this deadline's run began. The deadline counts from here, so new
    // events do not push it out; only a backend heartbeat does, up to an hour.
    let deadFrom = 0;
    let deadAllow = 0;
    // The deadline as clock time: background tabs pause timers, so each status
    // tick checks it too.
    let deadAt = 0;
    // A reply sent while the tab slept can be lost, so give-up cannot say nothing
    // changed.
    let awayInRun = false;
    let deadWhy = "";
    // `fresh` restarts the wait, for each reply of a chat run. `beat` is the
    // backend still working: the wait counts from then, up to an hour from the
    // start.
    function armDeadman(allowMs, fresh, beat) {
        if (deadman)
            clearTimeout(deadman);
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
        // allow is deliberate backend waiting, added on top and summed over the
        // run.
        if (!deadFrom)
            deadFrom = Date.now();
        deadAllow += Math.max(0, Number(allowMs) || 0) / 1000;
        const allow = deadAllow;
        // With the wait off, an hour still clears a panel left busy by something
        // that vanished.
        const secs = cap ? Math.min(BACKSTOP_S, Math.max(20, cap + 15) + allow) : BACKSTOP_S;
        // Counted from deadFrom; at least one second, to avoid a negative delay.
        const left = Math.max(1, secs - (Date.now() - deadFrom) / 1000);
        // Longer than the backend's timeout, so it fires only when the answer is
        // lost.
        deadAt = deadFrom + secs * 1000;
        deadWhy = cap
            ? "nothing came back within " + Math.round(secs) + " seconds"
            : "nothing came back in an hour, and the wait is switched off, so this is the backstop";
        deadman = setTimeout(giveUpWaiting, left * 1000);
    }
    function giveUpWaiting() {
        if (deadman)
            clearTimeout(deadman);
        deadman = null;
        if (!busy)
            return;
        // Read before markBusy clears it.
        const away = awayInRun;
        const why = deadWhy + (away ? ", and the tab was in the background" : "");
        markBusy(false);
        tally.dropped++;
        countDrop(why);
        lastRun = { ms: lastRunMs, ok: false, why: why };
        log("problem", "gave up waiting: " + why);
        toast(away
            ? "The refine did not come back while this tab was in the background. Check the reply to see whether it changed."
            : "The refine never came back. Nothing was changed.", true, "warning");
        paint();
    }
    function pastDeadline() {
        return busy && deadAt > 0 && Date.now() >= deadAt;
    }
    disposers.push(() => {
        if (deadman)
            clearTimeout(deadman);
        deadman = null;
        clearAck();
    });
    function markBusy(on, why) {
        if (on && !busy) {
            runStartedAt = Date.now();
            callFrom = runStartedAt;
            calls = 0;
            callWait = null;
            waitWhySaid = "";
            awayInRun = typeof document !== "undefined" && document.visibilityState === "hidden";
            deadAsked = false;
            checkAskedAt = 0;
            streamed = 0;
            onBackup = false;
            // Live notes are the running refine's; the Log keeps the last finished
            // one's.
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
        if (!on && busy && runStartedAt)
            lastRunMs = Date.now() - runStartedAt;
        busy = on;
        // The sweep phase is counted from the run's start.
        if (on && !readFrom)
            readFrom = Date.now();
        if (!on)
            readFrom = 0;
        paintEyes(on);
        stage = on ? why || stage || "asking" : "";
        tickLive();
        watchMarks(on);
        if (on) {
            if (!clock)
                clock = setInterval(tickLive, 400);
        }
        else if (clock) {
            clearInterval(clock);
            clock = null;
        }
    }
    // Lumiverse redraws the drawer tab's icon as a fresh shut element. The
    // observer restores its state before paint, only while running; it watches
    // child changes, so its own class and style writes do not retrigger it.
    let markEye = null;
    function watchMarks(on) {
        if (typeof MutationObserver === "undefined" || typeof document === "undefined")
            return;
        if (!on) {
            if (markEye) {
                try {
                    markEye.disconnect();
                }
                catch (_) { }
                markEye = null;
            }
            return;
        }
        if (markEye)
            return;
        try {
            markEye = new MutationObserver((all) => {
                for (let i = 0; i < all.length; i++) {
                    const added = all[i].addedNodes;
                    for (let k = 0; k < added.length; k++) {
                        const node = added[k];
                        if (!node || node.nodeType !== 1)
                            continue;
                        try {
                            if ((node.matches && node.matches(".arf-eye")) ||
                                (node.querySelector && node.querySelector(".arf-eye"))) {
                                paintEyes(busy, true);
                                return;
                            }
                        }
                        catch (_) { }
                    }
                }
            });
            if (document.body)
                markEye.observe(document.body, { childList: true, subtree: true });
        }
        catch (_) {
            markEye = null;
        }
    }
    disposers.push(() => watchMarks(false));
    // One pupil sweep in ms. Marks built at different times stay in step through
    // a negative animation delay from one origin per run.
    const READ_MS = 1700;
    let readFrom = 0;
    function readPhase() {
        if (!readFrom)
            readFrom = Date.now();
        return "-" + ((Date.now() - readFrom) % READ_MS) + "ms";
    }
    // Sets a mark's state and sweep phase. instant skips the opening fade for a
    // copy Lumiverse redrew.
    function wearEye(eye, want, instant) {
        try {
            if (String(eye.getAttribute("class") || "") === want)
                return;
            const moving = instant ? eye.querySelectorAll(".arf-eye-ball,.arf-eye-lid") : [];
            for (let k = 0; k < moving.length; k++)
                moving[k].style.transition = "none";
            eye.setAttribute("class", want);
            const at = want.indexOf("arf-eye-read") >= 0 ? readPhase() : "";
            const parts = eye.querySelectorAll(".arf-eye-pupil,.arf-eye-ball");
            for (let k = 0; k < parts.length; k++)
                parts[k].style.animationDelay = at;
            if (moving.length) {
                // Reading the style applies the state without a fade.
                for (let k = 0; k < moving.length; k++)
                    void getComputedStyle(moving[k]).opacity;
                for (let k = 0; k < moving.length; k++)
                    moving[k].style.transition = "";
            }
        }
        catch (_) { }
    }
    // Aligns a sweep the browser started from zero, such as a new or reshown
    // mark.
    function joinSweep(e) {
        try {
            const name = e && e.animationName;
            if (name !== "arf-read" && name !== "arf-blink")
                return;
            if (!busy)
                return;
            if (!readFrom)
                readFrom = Date.now();
            const el = e.target;
            const list = el && typeof el.getAnimations === "function" ? el.getAnimations() : [];
            for (const a of list) {
                if (a.animationName !== name)
                    continue;
                const delay = Number((a.effect && a.effect.getTiming && a.effect.getTiming().delay) || 0);
                // Current time less the delay.
                let at = ((Date.now() - readFrom) % READ_MS) + delay;
                while (at < 0)
                    at += READ_MS;
                a.currentTime = at;
            }
        }
        catch (_) { }
    }
    if (typeof document !== "undefined") {
        document.addEventListener("animationstart", joinSweep, true);
        disposers.push(() => document.removeEventListener("animationstart", joinSweep, true));
    }
    // Sets every mark's state together, except the floating button, which has its
    // own paint. Each keeps its resting class.
    function paintEyes(on, redrawn) {
        if (typeof document === "undefined")
            return;
        try {
            const all = document.querySelectorAll(".arf-eye");
            for (let i = 0; i < all.length; i++) {
                const eye = all[i];
                if (eye.closest && eye.closest(".arf-float"))
                    continue;
                let base = eye.getAttribute("data-arf-eyebase");
                // A mark first seen while a refine runs.
                const fresh = !!redrawn && base == null;
                if (base == null) {
                    // Strip every state: a kept shut class would combine with reading and
                    // restart the blink.
                    base = String(eye.getAttribute("class") || "")
                        .replace(/\s*arf-eye-(read|shut|done|stop)\b/g, "")
                        .trim();
                    eye.setAttribute("data-arf-eyebase", base);
                }
                // Writing the same class again restarts the animation.
                wearEye(eye, on ? base + " arf-eye-read" : base, fresh);
            }
        }
        catch (_) { }
    }
    // The status line text, shared by the clock and repaints so they agree.
    function liveNow() {
        const st = statusLine();
        return {
            text: busy ? stageWords() : st.text,
            dot: "arf-dot" + (busy ? " arf-busy" : st.tone === "off" ? "" : " arf-live"),
        };
    }
    // Updated in place, since a repaint would close selects and drop the cursor.
    function tickLive() {
        const now = Date.now();
        if (pastDeadline()) {
            // Ask the backend about the run before giving up, in case the ending
            // message was missed.
            if (!deadAsked) {
                deadAsked = true;
                checkRun();
            }
            if (!runCheck || now - checkAskedAt > CHECK_WAIT_MS)
                giveUpWaiting();
            return;
        }
        // The ending message can be lost, so check now and then during a run.
        if (busy && now - Math.max(runStartedAt, checkAskedAt) > STEADY_CHECK_MS)
            checkRun();
        if (busy && awayInRun && !lookingAway() && now - checkAskedAt > CHECK_WAIT_MS)
            checkRun();
        try {
            if (liveEls) {
                const now = liveNow();
                liveEls.text.textContent = now.text;
                liveEls.dot.className = now.dot;
                holdStatus(liveEls.text);
            }
        }
        catch (_) { }
        paintFloat();
        // Repaint marks while running, since Lumiverse redraws the drawer tab's
        // icon shut. Writes only what changes.
        paintEyes(busy);
    }
    let lastRunMs = 0;
    disposers.push(() => {
        if (clock)
            clearInterval(clock);
        clock = null;
    });
    const chatIsOff = (id) => id != null && chatsOff.indexOf(String(id)) >= 0;
    // Chats with no character card, meaning temporary chats. Recorded from the
    // chat, since a missing name can also mean a refused permission.
    const cardless = new Set();
    const isTemporary = (id) => id != null && cardless.has(String(id));
    // What the panel draws from the chat, so an unchanged answer does not
    // repaint.
    const chatShape = () => [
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
        // Temporary chats are left out of what is saved, not out of the list: they
        // never come back, and the backend still needs them now.
        const keep = chatsOff.filter((c) => !cardless.has(c));
        try {
            if (typeof localStorage !== "undefined")
                localStorage.setItem(CHATS_OFF_KEY, JSON.stringify(keep));
        }
        catch (_) { }
        send({ type: "set_chats_off", chats: chatsOff.slice() });
        saveStateToAccount();
    }
    // ---- the chats switched off, on the account ----
    // The local copy is used until the account answers, then replaced by it.
    // Nothing is written before that. An empty account takes the local copy.
    let stateLoaded = false;
    let stateAsk = "";
    function saveStateToAccount() {
        if (!stateLoaded)
            return sentUp("chats switched off", "", null);
        const id = newId();
        const state = { chatsOff: chatsOff.filter((c) => !cardless.has(c)) };
        sentUp("chats switched off", id, state);
        send({ type: "save_state", state: state, saveId: id });
    }
    resend["chats switched off"] = () => saveStateToAccount();
    function loadStateFromAccount() {
        stateAsk = "arf-state-" + newId();
        send({ type: "load_state", requestId: stateAsk });
        waitForAnswer("chats switched off", () => !!stateAsk, loadStateFromAccount);
    }
    function tookAccountState(msg) {
        if (!msg || msg.requestId !== stateAsk)
            return;
        stateAsk = "";
        // stateLoaded stays false, so nothing is written.
        if (msg.failed)
            return readFailed("chats switched off", loadStateFromAccount, msg.why);
        readWorked("chats switched off");
        // Another account's list is not used or sent; temporary chats stay off
        // while open.
        const mine = copyIsTheirs("state", msg.who);
        if (!mine) {
            dropUnsent("chats switched off");
            chatsOff = chatsOff.filter((c) => cardless.has(c));
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.removeItem(CHATS_OFF_KEY);
            }
            catch (_) { }
            send({ type: "set_chats_off", chats: chatsOff.slice() });
            paint();
        }
        const st = msg.state && typeof msg.state === "object" ? msg.state : null;
        if (mine && oursIsNewer("chats switched off", st)) {
            stateLoaded = true;
            saveStateToAccount();
            log("setup", "a change made here had not reached your account, so it was sent up");
            return;
        }
        if (st && Array.isArray(st.chatsOff)) {
            // Temporary chats were never saved, so keep them off.
            const open = chatsOff.filter((c) => cardless.has(c));
            const fromAccount = st.chatsOff.map((x) => String(x));
            chatsOff = fromAccount.concat(open.filter((c) => fromAccount.indexOf(c) < 0));
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.setItem(CHATS_OFF_KEY, JSON.stringify(fromAccount));
            }
            catch (_) { }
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
    function setChatOff(id, off) {
        if (id == null)
            return;
        const s = String(id);
        const at = chatsOff.indexOf(s);
        if (off && at < 0)
            chatsOff.push(s);
        else if (!off && at >= 0)
            chatsOff.splice(at, 1);
        while (chatsOff.length > 500)
            chatsOff.shift();
        saveChatsOff();
        chatsChanged();
    }
    // Lumiverse only takes notifications from the backend. force shows it even
    // with finish notifications off. kind defaults to info when forced, else
    // success. Backend failures also go to the Log and status line.
    function toast(text, force, kind) {
        if (!cfg.toast && !force)
            return;
        const words = String(text == null ? "" : text).trim();
        if (!words)
            return;
        const one = { kind: kind || (force ? "info" : "success"), text: words };
        // Lumiverse shows at most 500 characters, so a longer one goes to the Log
        // in full.
        if (words.length > 500) {
            if (one.kind === "warning" || one.kind === "error")
                log("problem", words);
            else
                log("setup", words);
        }
        // Held while the page is hidden or unfocused, or it would expire unseen.
        if (lookingAway()) {
            heldNotes.push(one);
            while (heldNotes.length > HELD_NOTES)
                heldNotes.shift();
            return;
        }
        send({ type: "notify", kind: one.kind, text: one.text });
    }
    function lookingAway() {
        try {
            if (typeof document === "undefined")
                return false;
            if (document.visibilityState === "hidden")
                return true;
            return typeof document.hasFocus === "function" && !document.hasFocus();
        }
        catch (_) {
            return false;
        }
    }
    function showHeldNotes() {
        if (!heldNotes.length || lookingAway())
            return;
        for (const one of heldNotes.splice(0))
            send({ type: "notify", kind: one.kind, text: one.text });
    }
    // ---- one stylesheet, not a style attribute per element ----
    // Sizes are in px so the panel ignores the host's story font scale.
    //
    // The raised key edge of buttons and the open tab. See .arf-btn.
    const KEY_EDGE = "inset 0 -2px 0 color-mix(in srgb,currentColor 30%,transparent)";
    // Touch presses are moved by script with these times and curves (see
    // PRESS_HOLD_MS). --arf-press is 0 up, 1 down, below 0 for the spring.
    const KEY_PRESS_MS = 60;
    const KEY_PRESS_CURVE = [0, 0, 0.58, 1];
    const KEY_SPRING_MS = 180;
    const KEY_SPRING_CURVE = [0.3, 1.5, 0.5, 1];
    const KEY_PRESS_EASE = "cubic-bezier(" + KEY_PRESS_CURVE.join(",") + ")";
    const KEY_SPRING_EASE = "cubic-bezier(" + KEY_SPRING_CURVE.join(",") + ")";
    const KEY_DOWN = "transform " + KEY_PRESS_MS + "ms " + KEY_PRESS_EASE;
    const KEY_UP = "transform " + KEY_SPRING_MS + "ms " + KEY_SPRING_EASE;
    const TAB_KEY = "inset 0 0 0 1px var(--lumiverse-primary-050,rgba(147,112,219,.5))," +
        "inset 0 -3px 0 var(--lumiverse-primary-text,rgba(186,135,255,.95))";
    const TAB_FILL = "var(--lumiverse-primary-020,rgba(147,112,219,.2))";
    // Time and curves for the tab mark's flow (see flowMark).
    const TAB_FLOW_MS = 400;
    const TAB_FLOW_LEAD = [0.35, 0.1, 0.3, 1];
    const TAB_FLOW_TRAIL = [0.45, 0, 0.3, 1];
    const FOCUS_RING = "0 0 0 2px var(--lumiverse-primary-020,rgba(147,112,219,.2))," +
        "0 0 8px 0 var(--lumiverse-primary-020,rgba(147,112,219,.2))";
    // The search field's clear cross as a shape, so it can be colored.
    const SEARCH_X = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z'/%3E%3C/svg%3E\")";
    const STRIP_SHADOW = "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));";
    // CSS gradient patterns, marked important to beat the host drawer's own
    // background. With one on, cards and tab strip are boxSolid opaque.
    const PATTERNS = ["", "diamonds", "stripes", "dots", "hearts", "stars"];
    const PAT_INK = "var(--lumiverse-primary-010,rgba(147,112,219,.12))";
    // Drawn as shapes, two per tile, offset.
    const SHAPE_PATTERNS = ["hearts", "stars"];
    function shapeTile(kind) {
        const path = kind === "hearts"
            ? "M12 21 C12 21 3 15.3 3 9.4 C3 6.4 5.3 4 8.2 4 C9.9 4 11.3 4.9 12 6.2 C12.7 4.9 14.1 4 15.8 4 C18.7 4 21 6.4 21 9.4 C21 15.3 12 21 12 21 Z"
            : "M12 2.8 L14.8 8.9 L21.4 9.6 L16.4 14.1 L17.8 20.7 L12 17.3 L6.2 20.7 L7.6 14.1 L2.6 9.6 L9.2 8.9 Z";
        const one = (x, y) => "<g transform='translate(" + x + " " + y + ") scale(.45)'><path d='" + path + "'/></g>";
        const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='36' height='36'>" + one(3, 3) + one(21, 21) + "</svg>";
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }
    // The theme's raised color, which follows light and dark; Lumiverse's solid
    // card gray and deepest background do not reliably. Two layers of
    // --arf-box-layer (see boxLayer) keep a see-through theme color near solid at
    // 100. Without color-mix the first two lines are solid.
    const PAT_RAISED = "var(--lumiverse-bg-elevated,rgba(35,30,48,.96))";
    const PAT_MIX = "color-mix(in srgb," + PAT_RAISED + " var(--arf-box-layer,37%),transparent)";
    const PAT_SOLID = "background-color:" + PAT_RAISED + ";" +
        "background-image:linear-gradient(" + PAT_RAISED + "," + PAT_RAISED + ");" +
        "background-color:" + PAT_MIX + ";" +
        "background-image:linear-gradient(" + PAT_MIX + "," + PAT_MIX + ");";
    // The wallpaper is a sticky layer as tall as the scroll box shows
    // (--arf-view, from pinWallpaper), pulled out of flow by margins matching the
    // panel padding.
    //
    // The held tab strip's color; with a pattern, two raised layers over the
    // drawer color hide the pattern.
    const STRIP_UNDER = "var(--lumiverse-bg-deep,rgb(10,8,18))";
    // Gap in px above the held strip.
    const STRIP_GAP = 8;
    const STRIP_ROUND = "var(--lumiverse-radius-md,10px)";
    const STRIP_FILL = "var(--lumiverse-fill-subtle,rgba(0,0,0,.1))";
    const STRIP_HELD = "background-color:" + STRIP_UNDER + ";" +
        "background-image:linear-gradient(" + STRIP_FILL + "," + STRIP_FILL + ");";
    const PAT_HELD = "background-color:" + STRIP_UNDER + ";" +
        "background-image:linear-gradient(" + PAT_RAISED + "," + PAT_RAISED + ");" +
        "background-image:linear-gradient(" + PAT_MIX + "," + PAT_MIX + "),linear-gradient(" + PAT_MIX + "," + PAT_MIX + ");";
    // With Glass effects the held strip blurs like the drawer. The blur goes on a
    // layer under the tabs, since some phones stop drawing a sticky box with
    // backdrop-filter.
    const GLASS_KINDS = [
        ["html[data-glass] ", "blur(var(--lcs-glass-strong-blur,12px)) saturate(var(--lcs-liquid-saturation,1.35)) var(--lcs-liquid-filter, )"],
        ["html[data-liquid-glass] ", "blur(calc(var(--lcs-liquid-blur,1px) + 10px)) saturate(var(--lcs-liquid-saturation,1.35)) var(--lcs-liquid-filter, )"],
    ];
    const layer = (c) => "linear-gradient(" + c + "," + c + ")";
    const GLASS_CSS = GLASS_KINDS.map(([on, blur]) => {
        const frost = "backdrop-filter:" + blur + ";-webkit-backdrop-filter:" + blur + ";";
        const strip = "background-color:transparent;background-image:" + layer(STRIP_FILL) + ";";
        const pat = "background-color:transparent;background-image:" + layer(PAT_MIX) + "," + layer(PAT_MIX) + ";";
        // No z-index or isolation on the strip, or the blur would not see the rows.
        // The layer comes before the tabs.
        const under = '::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;' + frost + "}";
        // At rest, blur without saturation, so the strip looks unchanged.
        const soft = blur.split(" saturate(")[0];
        // Two more blur layers while held, so sharp rows do not show through the
        // see-through drawer.
        const more = (held) => on + held + "::before," + on + held +
            "::after{content:'';position:absolute;inset:0;z-index:-1;border-radius:" + STRIP_ROUND + ";pointer-events:none;backdrop-filter:" + soft + ";-webkit-backdrop-filter:" + soft + ";}";
        const rest = '::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;backdrop-filter:' + soft + ";-webkit-backdrop-filter:" + soft + ";}";
        return (on + ".arf-stick.arf-stuck .arf-tabs{" + strip + "}" +
            on + ".arf[data-arf-pattern] .arf-stick.arf-stuck .arf-tabs{" + pat + "}" +
            on + ".arf-stick.arf-stuck .arf-tabs," + on + ".arf-stick.arf-stuck .arf-tab{position:relative}" +
            on + ".arf-stick.arf-stuck .arf-tabs" + under +
            more(".arf-stick.arf-stuck") +
            // Without a pattern the layer exists before the strip is held, since
            // phones can be late to detect it. It looks the same at rest.
            on + ".arf:not([data-arf-pattern]) .arf-stick .arf-tabs," + on + ".arf:not([data-arf-pattern]) .arf-stick .arf-tab{position:relative}" +
            on + ".arf:not([data-arf-pattern]) .arf-stick .arf-tabs" + rest +
            "@container scroll-state(stuck: top){" + on + ".arf-stick .arf-tabs{" + strip + "}" +
            on + ".arf[data-arf-pattern] .arf-stick .arf-tabs{" + pat + "}" +
            on + ".arf-stick .arf-tabs," + on + ".arf-stick .arf-tab{position:relative}" +
            on + ".arf-stick .arf-tabs" + under +
            more(".arf-stick") + "}");
    }).join("");
    // Pop-ups marked data-arf-glass follow Lumiverse's: with Glass effects solid
    // with a larger shadow and a blurred dim; with Liquid glass (both marks set,
    // so its rule goes second) the box turns glass, blurred at least 10px. None
    // is sticky, so blur is safe.
    const SHADE_BLUR = "blur(var(--lcs-glass-soft-blur,6px)) var(--lcs-liquid-filter, )";
    const LIQUID_BLUR = "blur(max(10px,var(--lcs-liquid-blur,10px))) saturate(var(--lcs-liquid-saturation,1.35)) var(--lcs-liquid-filter, )";
    const POP_SHADOW = "var(--lumiverse-shadow-xl,0 20px 60px rgba(0,0,0,.5))";
    const GLASS_POP_CSS = "html[data-glass] [data-arf-glass]{box-shadow:" + POP_SHADOW + "}" +
        "html[data-glass] .arf-shade{backdrop-filter:" + SHADE_BLUR + ";-webkit-backdrop-filter:" + SHADE_BLUR + "}" +
        // The blur is on a layer under the box: on the dim itself, Liquid glass
        // would show only the dim through the box.
        "html[data-glass] .arf-over::before{content:\"\";position:absolute;inset:0;z-index:-1;pointer-events:none;" +
        "backdrop-filter:" + SHADE_BLUR + ";-webkit-backdrop-filter:" + SHADE_BLUR + "}" +
        "html[data-liquid-glass] [data-arf-glass]{" +
        "background-color:var(--lcs-liquid-tint,transparent)!important;background-image:none!important;" +
        "backdrop-filter:" + LIQUID_BLUR + ";-webkit-backdrop-filter:" + LIQUID_BLUR + ";" +
        "box-shadow:inset 1px 1px 0 -1px var(--lcs-liquid-specular,transparent)," +
        "inset 0 0 5px 0 var(--lcs-liquid-specular,transparent)," +
        "inset 0 0 3px 1px var(--lcs-liquid-rim,transparent)," + POP_SHADOW + "}";
    const PATTERN_CSS = ".arf[data-arf-pattern]{min-height:100%;position:relative;isolation:isolate}" +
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
        // Hearts and stars are SVG masks filled with the theme color.
        SHAPE_PATTERNS.map((k) => '.arf[data-arf-pattern="' + k + '"]::before{background-color:' + PAT_INK + ";" +
            "-webkit-mask:" + shapeTile(k) + " 0 0/36px 36px repeat;mask:" + shapeTile(k) + " 0 0/36px 36px repeat}").join("");
    // Wallpaper height, remeasured when the scroll box or tab resizes.
    let wallBox = null;
    let wallRoot = null;
    let wallSeen = null;
    function scrollBoxOf(el) {
        for (let p = el.parentElement; p; p = p.parentElement) {
            const oy = getComputedStyle(p).overflowY;
            if (oy === "auto" || oy === "scroll")
                return p;
        }
        return null;
    }
    function sizeWallpaper() {
        const root = wallRoot;
        if (!root)
            return;
        const box = root.isConnected ? scrollBoxOf(root) : null;
        if (box !== wallBox) {
            if (wallSeen && wallBox)
                wallSeen.unobserve(wallBox);
            wallBox = box;
            if (wallSeen && box)
                wallSeen.observe(box);
        }
        if (!box || box.clientHeight <= 0)
            return;
        // Inside the padding, or the layer adds extra scroll.
        const cs = getComputedStyle(box);
        const inner = box.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
        if (inner > 0)
            root.style.setProperty("--arf-view", inner + "px");
    }
    function pinWallpaper(root) {
        if (root !== wallRoot) {
            if (wallSeen)
                wallSeen.disconnect();
            wallRoot = root;
            wallBox = null;
            try {
                wallSeen = new ResizeObserver(() => sizeWallpaper());
                wallSeen.observe(root);
            }
            catch (_) {
                wallSeen = null;
            }
        }
        sizeWallpaper();
    }
    disposers.push(() => {
        if (wallSeen)
            wallSeen.disconnect();
        wallSeen = null;
        wallRoot = null;
        wallBox = null;
    });
    // Prefix for press rules that move or resize, off with Reduce motion.
    const PRESS = "html:not([data-arf-still]) ";
    // Only class names starting with arf-, not ones containing it.
    const STILL_RULES = (root) => ['[class^="arf-"]', '[class*=" arf-"]']
        .flatMap((one) => [one, one + "::before", one + "::after", one + " *"])
        .map((one) => root + one)
        .join(",") + "{animation:none!important;transition:none!important}";
    const CSS = PATTERN_CSS +
        // Lumiverse hides a row while building it; a row holding old text stays
        // visible, and in a hidden box only that copy shows.
        "[data-message-id][data-arf-holding]{visibility:visible!important;opacity:1!important;height:auto!important;overflow:visible!important}" +
        "[data-arf-holding] [data-display-pending]>[data-arf-landing]{visibility:visible!important}" +
        // Keeps message text selectable where another extension turned selection
        // off, except in cards it added inside replies.
        "html[data-arf-free-select] [data-component=\"MessageContent\"]," +
        "html[data-arf-free-select] [data-component=\"MessageContent\"] *:not(:is(" + OTHER_UI + "),:is(" + OTHER_UI + ") *){" +
        "-webkit-user-select:text!important;user-select:text!important;-webkit-touch-callout:default!important}" +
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
        // No glide on first show, and touches pass through during a drag.
        ".arf-selbar[data-arf-place]{transition:opacity 160ms ease}" +
        ".arf-selbar[data-arf-moving]{pointer-events:none;-webkit-user-select:none;user-select:none}" +
        ".arf-selbar .arf-btn{white-space:nowrap}" +
        // Pick it for me's top bar, clear of the input box, with no motion.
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
        // Stop the browser's long press selection and callout while the picker is
        // armed.
        ".arf-picking,.arf-picking *{-webkit-touch-callout:none!important;" +
        "-webkit-user-select:none!important;user-select:none!important}" +
        "html[data-arf-still] .arf-selbar{transition:none}" +
        "@media (prefers-reduced-motion: reduce){.arf-selbar{transition:none}}" +
        // Scroll anchoring off, or opening a part pulls the rows above it and they
        // jump.
        ".arf{display:flex;flex-direction:column;gap:14px;padding:14px;box-sizing:border-box;overflow-anchor:none;" +
        "font:13px/1.5 var(--lumiverse-font-family,system-ui);color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
        ".arf *{box-sizing:border-box}" +
        // The tab strip holder. Held, it backs the strip with the drawer color and
        // a shadow, without blur (phones can stop drawing a sticky backdrop-filter
        // box). scroll-state detects held, with arf-stuck as script fallback; the
        // first container-type line is for engines without it. top leaves STRIP_GAP
        // below the scroll box edge, adjusted by --arf-pad. Nothing covers the gap,
        // as a narrower band would show its edges.
        ".arf-stick{position:sticky;top:calc(" + STRIP_GAP + "px - var(--arf-pad,0px));z-index:4;container-type:inline-size;container-type:inline-size scroll-state}" +
        ".arf-stick .arf-tabs{transition:box-shadow .18s ease}" +
        ".arf-stick.arf-stuck .arf-tabs{" + STRIP_SHADOW + STRIP_HELD + "}" +
        ".arf[data-arf-pattern] .arf-stick.arf-stuck .arf-tabs{" + PAT_HELD + "}" +
        "@container scroll-state(stuck: top){.arf-stick .arf-tabs{" + STRIP_SHADOW + STRIP_HELD + "}" +
        ".arf[data-arf-pattern] .arf-stick .arf-tabs{" + PAT_HELD + "}}" +
        GLASS_CSS +
        GLASS_POP_CSS +
        "@media (prefers-reduced-motion: reduce){.arf-stick .arf-tabs{transition:none}}" +
        ".arf-h{font-size:11px;letter-spacing:.05em;text-transform:uppercase;" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-note{font-size:12px;line-height:1.45;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-lab{font-size:12.5px;color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
        ".arf-rule{height:1px;background:var(--lumiverse-border,rgba(147,112,219,.12));margin:2px 0}" +
        ".arf-col{display:flex;flex-direction:column;gap:5px}" +
        ".arf-oncepicks{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px}" +
        // Our display rules override [hidden], so force it.
        ".arf [hidden]{display:none!important}" +
        ".arf-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}" +
        ".arf-pair{display:inline-flex;gap:8px;flex-wrap:wrap;align-items:center;max-width:100%}" +
        ".arf-colorbad{font-size:12px;line-height:1.45;color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
        // The dot stays beside the first line; 5px centers the 7px dot on a 12px
        // line at 1.45.
        ".arf-statusline{flex-wrap:nowrap;align-items:flex-start}" +
        ".arf-askhelp{flex:none;display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:3px 9px;" +
        "border:1px solid var(--lumiverse-border,rgba(255,255,255,.12));border-radius:999px;font-size:11.5px;text-decoration:none;" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-askhelp svg{width:14px;height:14px}" +
        "@media (hover: hover){.arf-askhelp:hover{color:var(--lumiverse-text,rgba(255,255,255,.9));border-color:var(--lumiverse-border-hover,rgba(255,255,255,.25))}}" +
        ".arf-askhelp:focus-visible{outline:2px solid var(--lumiverse-primary,#8b5cf6);outline-offset:2px}" +
        "@media (pointer:coarse){.arf-askhelp{min-height:32px}}" +
        ".arf-statusline>.arf-dot{margin-top:5px}" +
        // Tabular digits, so a countdown does not shift words.
        ".arf-statusline>span:last-child{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;white-space:pre-line;font-variant-numeric:tabular-nums}" +
        // Two equal columns per group; a long label wraps.
        ".arf-btngroup{display:flex;flex-direction:column;gap:6px}" +
        ".arf-btngroup-h{font-size:12px;font-weight:600;" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        // Spaced by button margins, not row gap, which stays open for empty rows
        // and jumps as a button opens.
        ".arf-btngrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px;row-gap:0;margin-top:-8px}" +
        ".arf-btngrid>*{margin-top:8px}" +
        ".arf-btngrid>.arf-btn{width:100%;min-width:0;white-space:normal;text-align:center;line-height:1.3}" +
        ".arf-btngrid>.arf-wide{grid-column:1/-1}" +
        ".arf-between{display:flex;align-items:center;gap:9px;justify-content:space-between}" +
        // Lumiverse's input color with a neutral border; older builds fall back to
        // the fill.
        ".arf-field{width:100%;padding:8px 10px;border-radius:var(--lumiverse-radius,8px);" +
        "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "background:var(--lumiverse-input-bg,var(--lumiverse-fill,rgba(0,0,0,.15)));" +
        "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        "font:13px/1.5 var(--lumiverse-font-family,system-ui);" +
        // The transition is on the base rule so the focus mark also fades out.
        "transition:border-color var(--lumiverse-transition-fast,150ms ease)," +
        "box-shadow var(--lumiverse-transition-fast,150ms ease)}" +
        "@media (prefers-reduced-motion: reduce){.arf-field{transition:none}}" +
        // Keyboard focus ring, identical to Auto Retry's. The blur is kept small so
        // it does not spill onto neighboring rows.
        "input.arf-field:focus,textarea.arf-field:focus{outline:none;" +
        "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
        "box-shadow:" + FOCUS_RING + "}" +
        // Read-only boxes get no caret. Important, since themes often mark caret
        // color important.
        "input.arf-field[readonly],textarea.arf-field[readonly]{caret-color:transparent!important}" +
        "input.arf-field[readonly]:focus,textarea.arf-field[readonly]:focus{" +
        "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
        // No focus mark on the search box, which is often focused.
        ".arf-field[type=search]:focus,.arf-field[type=search]:focus-visible{outline:none;" +
        "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
        // The native clear button follows the color scheme, not CSS, so a masked
        // shape in currentColor replaces it. Chrome and Safari only; Firefox has
        // none.
        ".arf-field[type=search]::-webkit-search-cancel-button{" +
        "-webkit-appearance:none;appearance:none;width:14px;height:14px;cursor:pointer;" +
        "background-color:currentColor;opacity:.6;" +
        "-webkit-mask:" + SEARCH_X + " center/contain no-repeat;" +
        "mask:" + SEARCH_X + " center/contain no-repeat}" +
        ".arf-field[type=search]::-webkit-search-cancel-button:hover{opacity:1}" +
        // Dropdowns get no focus mark, as in Auto Retry.
        "select.arf-field:focus,select.arf-field:focus-visible{outline:none;" +
        "box-shadow:none;border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
        // Hide number spinners; arrow keys still step.
        ".arf-field[type=number]::-webkit-outer-spin-button," +
        ".arf-field[type=number]::-webkit-inner-spin-button" +
        "{-webkit-appearance:none;appearance:none;margin:0}" +
        ".arf-field[type=number]{-moz-appearance:textfield;appearance:textfield}" +
        "textarea.arf-field{resize:vertical;min-height:64px}" +
        // A drawn dropdown arrow, the same as Auto Foley's.
        ".arf-selwrap{position:relative;display:block;min-width:0}" +
        ".arf-selwrap>select.arf-field{-webkit-appearance:none;appearance:none;padding-right:32px;text-overflow:ellipsis}" +
        ".arf-selwrap::after{content:\"\";position:absolute;right:13px;top:50%;width:7px;height:7px;" +
        "border-right:1.5px solid var(--lumiverse-text-muted,rgba(255,255,255,.65));border-bottom:1.5px solid var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
        "transform:translateY(-70%) rotate(45deg);pointer-events:none}" +
        // A transparent border always, so adding an edge causes no shift.
        ".arf-btn{min-height:32px;padding:7px 12px;border-radius:var(--lumiverse-radius,8px);cursor:pointer;" +
        "font:12.5px var(--lumiverse-font-family,system-ui);border:1px solid transparent;" +
        "background:var(--lumiverse-secondary,rgba(128,128,128,.15));" +
        "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        // A key edge in the button's text color. Pressed, the button moves down
        // with the edge unchanged, since changing it flickers on phones. Each
        // state's transition applies on the way into it.
        "box-shadow:" + KEY_EDGE + ";" +
        "transition:background-color var(--lumiverse-transition-fast,150ms ease)," + KEY_UP + "}" +
        "@media (prefers-reduced-motion: no-preference){" +
        PRESS + ".arf-btn:active:not(:disabled){transform:translateY(2px);" +
        "transition:background-color var(--lumiverse-transition-fast,150ms ease)," + KEY_DOWN + "}}" +
        // Hover colors only on hovering devices, since phones keep hover after a
        // tap.
        "@media (hover: hover){.arf-btn:hover:not(:disabled){background:var(--lumiverse-secondary-hover,rgba(128,128,128,.25))}}" +
        // Accent tint and accent text rather than white on full accent, which fails
        // on light accents.
        ".arf-btn.arf-primary{background:var(--lumiverse-primary-020,rgba(147,112,219,.2));" +
        "border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5));" +
        "color:var(--lumiverse-primary-text,rgba(186,135,255,.95));font-weight:600}" +
        "@media (hover: hover){.arf-btn.arf-primary:hover:not(:disabled){" +
        "background:var(--lumiverse-primary-050,rgba(147,112,219,.5))}}" +
        ".arf-btn:disabled{opacity:.5;cursor:not-allowed}" +
        ".arf-btn:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "," + KEY_EDGE + "}" +
        // Touch presses, driven by --arf-press. Placed after the rules above so
        // they win.
        "@media (prefers-reduced-motion: no-preference){" +
        PRESS + ".arf-btn[data-arf-down]:not(:disabled){transform:translateY(calc(var(--arf-press,1)*2px));" +
        "transition:background-color var(--lumiverse-transition-fast,150ms ease)}}" +
        ".arf-box{-webkit-appearance:none;appearance:none;margin:0;flex:none;position:relative;" +
        "width:38px;height:22px;border-radius:11px;cursor:pointer;" +
        "background:var(--lumiverse-fill,rgba(0,0,0,.15));" +
        "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
        "transition:background-color var(--lumiverse-transition-fast,150ms ease)," +
        "border-color var(--lumiverse-transition-fast,150ms ease)}" +
        ".arf-box::after{content:\"\";position:absolute;top:50%;left:3px;transform:translateY(-50%);" +
        "width:14px;height:14px;border-radius:50%;" +
        "background:var(--lumiverse-text-muted,rgba(255,255,255,.55));" +
        "transition:left 320ms cubic-bezier(.34,1.56,.64,1),width 200ms ease," +
        "background-color var(--lumiverse-transition-fast,150ms ease)}" +
        // No stretch under Reduce motion, where it would jump. arf-nudge is the
        // same press for All and None.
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
        // Long change text wraps so the button stays on screen.
        ".arf-change{display:flex;align-items:center;gap:8px}" +
        ".arf-change-text{flex:1;min-width:0;padding:6px 8px;white-space:normal;overflow-wrap:anywhere}" +
        ".arf-change .arf-btn{flex:none}" +
        // Changes are marked by color and by strikethrough on removed words;
        // unchanged text is plain. The reader's colors, if set, are on the page
        // root.
        //
        // The color editor.
        ".arf-swatch{flex:none;width:44px;height:28px;padding:0;cursor:pointer;" +
        "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
        "border-radius:var(--lumiverse-radius,8px)}" +
        ".arf-swatch:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
        ".arf-coloredit{gap:10px;padding-top:4px}" +
        ".arf-colorcode{width:110px;flex:none}" +
        ".arf-colorline{display:grid;grid-template-columns:76px minmax(0,1fr) 40px;align-items:center;gap:8px}" +
        ".arf-colorname{font-size:12px;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-colorvalue{font-size:12px;text-align:right;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        // Selectors name element, class and type to outrank Lumiverse's
        // input[type=range] styles. Tracks and knobs come from --arf-track and
        // --arf-thumb.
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
        "input.arf-colorrange[type=range]:focus-visible::-webkit-slider-thumb,input.arf-colorrange[type=range]:active::-webkit-slider-thumb{" +
        "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px rgba(147,112,219,.35);" +
        "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px color-mix(in srgb,var(--lumiverse-primary,#9370db) 35%,transparent)}" +
        "input.arf-colorrange[type=range]:focus-visible::-moz-range-thumb,input.arf-colorrange[type=range]:active::-moz-range-thumb{" +
        "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px rgba(147,112,219,.35);" +
        "box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.4),0 0 0 6px color-mix(in srgb,var(--lumiverse-primary,#9370db) 35%,transparent)}" +
        // One rule per engine: a browser drops a whole rule with an unknown
        // pseudo-element.
        "html[data-arf-still] input.arf-colorrange[type=range]::-webkit-slider-thumb{transition:none}" +
        "html[data-arf-still] input.arf-colorrange[type=range]::-moz-range-thumb{transition:none}" +
        "@media (prefers-reduced-motion: reduce){input.arf-colorrange[type=range]::-webkit-slider-thumb{transition:none}" +
        "input.arf-colorrange[type=range]::-moz-range-thumb{transition:none}}" +
        "@media (pointer: coarse){.arf-swatch{width:52px;height:36px}input.arf-colorrange[type=range]{height:36px;min-height:0}" +
        ".arf-colorcode{height:36px}}" +
        ".arf-cut{color:var(--arf-cut-ink,var(--lumiverse-danger,#ef4444));text-decoration:line-through;" +
        "text-decoration-thickness:1px}" +
        ".arf-add{color:var(--arf-add-ink,var(--lumiverse-success,#22c55e))}" +
        ".arf-scroll{max-height:130px;overflow-y:auto}" +
        // Columns wrap when there is no room for two.
        ".arf-sbs{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}" +
        ".arf-sbs-col{flex:1 1 160px;min-width:0;display:flex;flex-direction:column;gap:4px}" +
        ".arf-sbs-lab{font-size:11.5px;color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-well.arf-tall{max-height:340px}" +
        // A bar per check with a mark at the line; accent fill when reached.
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
        ".arf-card{display:flex;flex-direction:column;gap:11px;padding:12px;" +
        "border-radius:var(--lumiverse-radius-md,10px);" +
        "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "background:var(--lumiverse-fill-subtle,rgba(0,0,0,.1))}" +
        ".arf-cardh{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;" +
        "color:var(--lumiverse-text,rgba(255,255,255,.9))}" +
        ".arf-cardh .arf-note{font-weight:400}" +
        // ---- the tab strip ----
        // One row that neither wraps nor scrolls, so tabs shrink at the sides. No
        // line under it, which would let it scroll by a pixel.
        //
        // A long selector may break anywhere.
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
        "padding:3px;border-radius:" + STRIP_ROUND + ";" +
        "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "background:var(--lumiverse-fill-subtle,rgba(0,0,0,.1))}" +
        ".arf-tabs::-webkit-scrollbar{display:none}" +
        // Hide the drawer's scroll bar while it holds this tab, as Auto Foley and
        // Auto Retry do; it still scrolls.
        ":has(>div>[data-arf-drawer]){scrollbar-width:none}" +
        ":has(>div>[data-arf-drawer])::-webkit-scrollbar{display:none;width:0;height:0}" +
        // No scroll anchoring on the drawer either.
        ":has(>div>[data-arf-drawer]){overflow-anchor:none}" +
        // Lumiverse sets no least thumb size, so long text gets a tiny thumb.
        ".arf ::-webkit-scrollbar-thumb,.arf::-webkit-scrollbar-thumb{min-height:28px;min-width:28px}" +
        // Transitions are off while a rebuilt panel gets its colors, or the sweep's
        // writes would fade. An attribute on only the parts that transition, so the
        // browser does not restyle every button.
        ":is(button,input,select,textarea)[data-arf-settling],[data-arf-settling] :is(button,input,select,textarea,.arf-tabs,.arf-eye-ball,.arf-eye-lid){transition:none!important}" +
        // Weight stays fixed, or a selected label widens and shifts the row. Tabs
        // start at label width and share spare room, so short labels are not cut.
        ".arf-tab{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;" +
        "text-align:center;" +
        "cursor:pointer;background:transparent;border:0;" +
        "padding:8px 4px;white-space:nowrap;border-radius:calc(var(--lumiverse-radius-md,10px) - 3px);" +
        "font:12.5px var(--lumiverse-font-family,system-ui);" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
        // No fade on the fill, or two tabs look marked for a moment; flowMark moves
        // the mark.
        "transition:color var(--lumiverse-transition-fast,150ms ease)," + KEY_UP + "}" +
        "@media (prefers-reduced-motion: no-preference){" +
        PRESS + ".arf-tab:active{transform:translateY(2px);transition:color var(--lumiverse-transition-fast,150ms ease)," + KEY_DOWN + "}" +
        PRESS + ".arf-tab[data-arf-down]{transform:translateY(calc(var(--arf-press,1)*2px));transition:color var(--lumiverse-transition-fast,150ms ease)}}" +
        // Smallest phones: less label padding. .arf-tabs .arf-tab outranks the
        // touch padding below.
        "@media (max-width: 340px){.arf-tabs{gap:1px}.arf-tabs .arf-tab{padding-left:1px;padding-right:1px}}" +
        // The same for a narrow strip, such as with UI Scale above 100%.
        "@container (max-width: 320px){.arf-tabs{gap:1px}.arf-tabs .arf-tab{padding-left:1px;padding-right:1px}}" +
        // Narrower still, smaller label text.
        "@container (max-width: 285px){.arf-tabs .arf-tab{font-size:11px}}" +
        "@media (hover: hover){.arf-tab:not([aria-selected=true]):hover{color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        "background:var(--lumiverse-primary-010,rgba(147,112,219,.1));" +
        "transition:color var(--lumiverse-transition-fast,150ms ease),background var(--lumiverse-transition-fast,150ms ease)," + KEY_UP + "}}" +
        // Fill and full strength text, since a theme can weaken either; also a
        // raised accent edge.
        ".arf-tab[aria-selected=true]{color:var(--lumiverse-text,rgba(255,255,255,.95));" +
        "background:" + TAB_FILL + ";box-shadow:" + TAB_KEY + "}" +
        // On ::after, since glass uses ::before.
        ".arf-tabs[data-arf-flowing]{position:relative}" +
        '.arf-tabs[data-arf-flowing]::after{content:"";position:absolute;pointer-events:none;' +
        "left:var(--arf-mark-x);top:var(--arf-mark-y);width:var(--arf-mark-w);height:var(--arf-mark-h);" +
        "border-radius:calc(var(--lumiverse-radius-md,10px) - 3px + var(--arf-mark-round,0px));" +
        "background:" + TAB_FILL + ";box-shadow:" + TAB_KEY + "}" +
        ".arf-tabs[data-arf-flowing] .arf-tab{position:relative;z-index:1;background:transparent!important}" +
        ".arf-tabs[data-arf-flowing] .arf-tab:not(:focus-visible){box-shadow:none!important}" +
        ".arf-tab:focus-visible{outline:none;" +
        "box-shadow:inset 0 0 0 2px var(--lumiverse-primary,rgba(147,112,219,.9))}" +
        ".arf-tab[aria-selected=true]:focus-visible{" +
        "box-shadow:inset 0 0 0 2px var(--lumiverse-primary,rgba(147,112,219,.9)),inset 0 -3px 0 var(--lumiverse-primary-text,rgba(186,135,255,.95))}" +
        ".arf-body{display:flex;flex-direction:column;gap:12px}" +
        ".arf-pill{flex:none;font-size:11px;padding:2px 7px;border-radius:999px;" +
        "background:var(--lumiverse-secondary,rgba(128,128,128,.15));" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        ".arf-parts{display:flex;flex-wrap:wrap;gap:6px}" +
        // The box holding what a block's fold hides, with the block's own gap.
        ".arf-blockbody{display:flex;flex-direction:column;gap:7px}" +
        // Nothing shrinks while a box opens or closes, or text boxes get squashed.
        // Set by unfold and foldAway.
        "[data-arf-folding]>*{flex-shrink:0!important}" +
        ".arf-block{display:flex;flex-direction:column;gap:7px;padding:9px 10px;" +
        "border-radius:var(--lumiverse-radius-sm,5px);" +
        "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "background:var(--lumiverse-fill,rgba(0,0,0,.15))}" +
        // No fade: animating opacity on long text makes it shiver.
        ".arf-block.arf-hushed{opacity:.55}" +
        ".arf-mini{min-height:28px;width:32px;padding:0;font-size:13px;line-height:1}" +
        // Flex, since inline marks sit on the text baseline.
        ".arf-btn.arf-iconbtn{display:inline-flex;align-items:center;justify-content:center;padding:0}" +
        ".arf-iconbtn>svg{display:block;flex:none}" +
        ".arf-btn.arf-mini2{min-height:26px;padding:3px 10px;font-size:11.5px}" +
        // The button keeps to one line.
        ".arf-foldbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 6px}" +
        ".arf-foldcount{color:var(--lumiverse-text-muted,rgba(255,255,255,.65));font-size:12px;min-width:0}" +
        // Inline-block so it can slide.
        ".arf-foldsaid{display:inline-block}" +
        ".arf-btn.arf-foldall{flex:none;white-space:nowrap}" +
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
        // Hover highlight only where the device can hover. Switches get a ring,
        // since one that is on already has the accent border; a focused box or list
        // keeps its own mark.
        "@media (hover: hover){" +
        ".arf-segbtn:not([aria-pressed=true]):hover{background:var(--lumiverse-fill-subtle,rgba(128,128,128,.08))}" +
        ".arf-box:hover:not(:disabled){box-shadow:0 0 0 3px var(--lumiverse-primary-020,rgba(147,112,219,.2))}" +
        ".arf-field:hover:not(:focus):not(:disabled):not([readonly]):not(.arf-bigta){border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5))}" +
        "}" +
        // Larger touch targets. Switches are sized below: a pseudo-element around a
        // checkbox is drawn but cannot be tapped.
        "@media (pointer: coarse){" +
        ".arf-x.arf-blockfold{min-width:32px;min-height:32px}" +
        "}" +
        // The floating button, forced square so it stays a circle in any container.
        // Its color shows the state. The base is opaque, so the message underneath
        // does not tint it.
        ".arf-float{width:100%;height:100%;aspect-ratio:1;display:flex;align-items:center;" +
        "justify-content:center;padding:0;cursor:pointer;border-radius:50%;" +
        "border:1px solid var(--lumiverse-border-hover,rgba(147,112,219,.25));" +
        "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
        "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.9))," +
        "var(--lumiverse-bg-elevated,rgba(35,30,48,.9)));" +
        "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4))}" +
        "@media (hover: hover){.arf-float:hover{border-color:var(--lumiverse-primary-050,rgba(147,112,219,.5))}}" +
        // Nothing to refine: the ink and edge go quiet, without dimming the mark.
        // The button stays clickable, to switch the extension off and reach the
        // tab.
        ".arf-float.arf-idle{border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
        // Running. Every keyframe carries the button's resting shadow, since an
        // animation on box-shadow replaces the whole property.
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
        // A press lightens and shrinks the button; with Reduce motion on it only
        // lightens. The hold ring below tells a hold (which opens the menu) from a
        // tap.
        ".arf-float:active{filter:brightness(1.15)}" +
        "@media (prefers-reduced-motion: no-preference){" + PRESS + ".arf-float:active{transform:scale(.94)}}" +
        ".arf-float{transition:color 260ms cubic-bezier(.2,.7,.3,1)," +
        "border-color 260ms cubic-bezier(.2,.7,.3,1)," +
        "background-image 260ms cubic-bezier(.2,.7,.3,1)," +
        "box-shadow 260ms cubic-bezier(.2,.7,.3,1),opacity 260ms cubic-bezier(.2,.7,.3,1)," +
        "transform 260ms cubic-bezier(.2,.7,.3,1);position:relative}" +
        ".arf-float .arf-glyph{display:flex;align-items:center;justify-content:center;line-height:0}" +
        // The ring starts at the top and fills clockwise.
        ".arf-float .arf-hold{position:absolute;inset:0;width:100%;height:100%;" +
        "pointer-events:none;transform:rotate(-90deg);opacity:0;" +
        "color:var(--lumiverse-primary,rgba(147,112,219,.9));transition:opacity 200ms ease-out}" +
        // Drawn at zero length when nothing is held, so the circle grows.
        ".arf-float .arf-hold circle{stroke-dasharray:" + HOLD_RING_LEN + ";" +
        "stroke-dashoffset:" + HOLD_RING_LEN + ";transition:stroke-dashoffset 160ms ease-out}" +
        ".arf-float[data-arf-holding] .arf-hold{opacity:1;" +
        "transition:opacity 90ms linear " + HOLD_RING_WAIT + "ms}" +
        // Linear, so the ring shows how far through the hold you are.
        ".arf-float[data-arf-holding] .arf-hold circle{stroke-dashoffset:0;" +
        "transition:stroke-dashoffset " + HOLD_RING_MS + "ms linear}" +
        "@media (prefers-reduced-motion: reduce){" +
        ".arf-float{transition:none}" +
        ".arf-float.arf-working{animation:none}" +
        ".arf-float .arf-hold{display:none}}" +
        "@media (pointer: coarse){.arf-btn.arf-mini2{min-height:34px;padding:6px 12px}}" +
        // A setting's label and its "?", on one line so the row height is the same
        // with or without one.
        ".arf-labrow{display:flex;align-items:center;gap:6px;min-width:0}" +
        ".arf-q{flex:none;width:18px;height:18px;padding:0;line-height:1;font-size:11px;" +
        "border-radius:50%;border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "background:transparent;color:var(--lumiverse-text-muted,rgba(255,255,255,.65));" +
        "cursor:pointer;display:inline-flex;align-items:center;justify-content:center;" +
        // Transition the border only. The readability sweep writes the text color,
        // and animating it would show the repair happening.
        "font-family:inherit;" +
        "transition:border-color var(--lumiverse-transition-fast,150ms ease),opacity 150ms ease-out,visibility 0s}" +
        // With Show help off, each "?" hides but keeps its place, so no row changes
        // height.
        "html[data-arf-nohelp] .arf-q{opacity:0;visibility:hidden;pointer-events:none;" +
        "transition:border-color var(--lumiverse-transition-fast,150ms ease),opacity 150ms ease-out,visibility 0s linear 150ms}" +
        "html[data-arf-still] .arf-q{transition:none}" +
        "@media (prefers-reduced-motion: reduce){.arf-q{transition:none!important}}" +
        '.arf-q[aria-expanded="true"]{' +
        "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
        "color:var(--lumiverse-primary-text,rgba(186,135,255,.95))}" +
        "@media (hover: hover){.arf-q:hover{" +
        "border-color:var(--lumiverse-primary,rgba(147,112,219,.9));" +
        "color:var(--lumiverse-primary-text,rgba(186,135,255,.95))}}" +
        "@media (pointer: coarse){.arf-q{width:32px;height:32px;font-size:14px}}" +
        // The description is parented to the page, since the panel's scroll box
        // would clip it. Opaque, with the elevated color layered over the solid
        // surface.
        ".arf-hint{position:fixed;z-index:2147483300;box-sizing:border-box;padding:8px 10px;" +
        "border-radius:var(--lumiverse-radius,8px);" +
        "background-color:var(--lumiverse-card-bg-solid,rgb(24,20,34));" +
        "background-image:linear-gradient(var(--lumiverse-bg-elevated,rgba(35,30,48,.98))," +
        "var(--lumiverse-bg-elevated,rgba(35,30,48,.98)));" +
        "border:1px solid var(--lumiverse-border,rgba(147,112,219,.12));" +
        "box-shadow:var(--lumiverse-shadow-md,0 8px 24px rgba(0,0,0,.4));" +
        "color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        "font:12px/1.45 var(--lumiverse-font-family,system-ui);" +
        // Fades and slides 4px away from its row. It is placed with no offset and
        // no transition, since placeFixed reads the box's rect. data-arf-from then
        // sets where the slide starts, and data-arf-moving turns the transition on,
        // in that order.
        "opacity:0;transform:none}" +
        '.arf-hint[data-arf-from="over"]{transform:translateY(4px)}' +
        '.arf-hint[data-arf-from="under"]{transform:translateY(-4px)}' +
        '.arf-hint[data-arf-moving]{transition:opacity 140ms ease-out,transform 140ms ease-out}' +
        '.arf-hint[data-arf-open]{opacity:1;transform:none}' +
        "@media (prefers-reduced-motion: reduce){.arf-hint[data-arf-from],.arf-hint[data-arf-moving]{transition:none;transform:none}}" +
        // The card shown when a refine finishes: bottom right on a desktop, across
        // the bottom on a phone, never over the message box.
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
        // A light dim behind the card. A tap on it closes.
        ".arf-shade{position:fixed;inset:0;z-index:2147482999;" +
        "background:var(--lumiverse-modal-backdrop,rgba(0,0,0,.45))}" +
        // Cards fade and slide, without growing. Only opacity and position animate,
        // so there is no relayout.
        ".arf-pop,.arf-bigbox{animation:arf-card-in 220ms cubic-bezier(.2,.8,.28,1) both}" +
        // The dim holds no fade once in: Chrome makes a held opacity fade its own
        // layer, and a blur inside it would then see only the dim.
        ".arf-shade{animation:arf-dim-in 200ms ease-out backwards}" +
        "html[data-glass] .arf-shade{animation:arf-dim-in 200ms ease-out backwards,arf-blur-in 200ms ease-out backwards}" +
        // The full-screen dim blurs on its own layer. A blur under an animating
        // opacity sees only the dim, so the dim fades its color and the blur grows
        // at the same pace.
        ".arf-over{animation:arf-dim-in 200ms ease-out backwards}" +
        "html[data-glass] .arf-over::before{animation:arf-blur-in 200ms ease-out backwards}" +
        "@keyframes arf-dim-in{from{background-color:transparent}}" +
        "@keyframes arf-blur-in{from{backdrop-filter:blur(0);-webkit-backdrop-filter:blur(0)}}" +
        "@keyframes arf-card-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}" +
        ".arf-leaving{pointer-events:none;animation:arf-fade-out 160ms ease-in both!important}" +
        ".arf-pop.arf-leaving{animation:arf-card-out 160ms ease-in both!important}" +
        ".arf-over.arf-leaving,.arf-shade.arf-leaving{animation:arf-dim-out 160ms ease-in both!important}" +
        "html[data-glass] .arf-shade.arf-leaving{animation:arf-dim-out 160ms ease-in both,arf-blur-out 160ms ease-in both!important}" +
        ".arf-over.arf-leaving .arf-bigbox{animation:arf-card-out 160ms ease-in both!important}" +
        "html[data-glass] .arf-over.arf-leaving::before{animation:arf-blur-out 160ms ease-in both}" +
        "@keyframes arf-dim-out{to{background-color:transparent}}" +
        "@keyframes arf-blur-out{to{backdrop-filter:blur(0);-webkit-backdrop-filter:blur(0)}}" +
        "@keyframes arf-fade-out{from{opacity:1}to{opacity:0}}" +
        "@keyframes arf-card-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(6px)}}" +
        // A landing refine glows the card's edge once, on its own layer with only
        // opacity animating.
        ".arf-pop::after{content:\"\";position:absolute;inset:0;border-radius:inherit;pointer-events:none;" +
        "box-shadow:inset 0 0 0 2px var(--lumiverse-primary-050,rgba(147,112,219,.5))," +
        "inset 0 0 22px var(--lumiverse-primary-020,rgba(147,112,219,.2));opacity:0}" +
        ".arf-pop.arf-glow::after{animation:arf-glow 1600ms ease-in-out 120ms both}" +
        "@keyframes arf-glow{0%{opacity:0}35%{opacity:.9}100%{opacity:0}}" +
        // On a phone the card spans the width and sits above the input bar.
        "@media (max-width: 560px){.arf-pop{left:12px;right:12px;bottom:76px;" +
        "width:auto;max-height:68vh}}" +
        // One scroll region: the header and buttons stay put and everything between
        // them scrolls together.
        ".arf-pop-body{flex:1;min-height:0;overflow-y:auto;display:flex;" +
        "flex-direction:column;gap:6px}" +
        ".arf-pop .arf-scroll{max-height:none;overflow:visible}" +
        ".arf-pop-row{flex:none}" +
        ".arf-x{-webkit-appearance:none;appearance:none;background:none;border:0;padding:2px 6px;" +
        "font-size:18px;line-height:1;cursor:pointer;border-radius:var(--lumiverse-radius-sm,5px);" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.65))}" +
        "@media (hover: hover){.arf-x:hover{color:var(--lumiverse-text,rgba(255,255,255,.9))}}" +
        ".arf-x:focus-visible{outline:none;box-shadow:" + FOCUS_RING + "}" +
        // A block's fold button. Fixed to the width both carets share, so the name
        // beside it does not shift.
        ".arf-blockfold{font-size:12px;padding:2px 4px;min-width:16px;text-align:center;flex:0 0 auto}" +
        ".arf-swaphead{display:flex;align-items:center;gap:6px;width:100%;min-height:32px;padding:2px 0;background:none;border:none;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:6px}" +
        "@media (hover:hover){.arf-swaphead:hover{background:var(--lumiverse-fill-subtle,rgba(255,255,255,.04))}}" +
        ".arf-swapsum{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}" +
        ".arf-blockname,.arf-blockrole{min-width:0;overflow-wrap:anywhere;color:var(--lumiverse-text,rgba(255,255,255,.9));" +
        "font:13px/1.5 var(--lumiverse-font-family,system-ui)}" +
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
        ".arf-bigdiff{flex:1;min-height:0;overflow-y:auto}" +
        ".arf-bigdiff .arf-scroll{max-height:none;overflow:visible}" +
        // No focus or hover mark on the full-screen editor. The hover rule for
        // boxes excludes .arf-bigta.
        "textarea.arf-bigta:focus,textarea.arf-bigta:focus-visible{outline:none;box-shadow:none;" +
        "border-color:var(--lumiverse-border,rgba(147,112,219,.12))}" +
        // The button on a message and in the input bar, styled like the host's icon
        // buttons.
        // ---- the eye ----
        // The eye is drawn shut at rest. Every part transforms around the middle of
        // the 24 box, not its own bounds, so lid and pupil stay aligned.
        ".arf-eye .arf-eye-ball,.arf-eye .arf-eye-lid,.arf-eye .arf-eye-pupil{" +
        "transform-box:view-box;transform-origin:12px 12px}" +
        ".arf-eye .arf-eye-ball{transform:scaleY(.1);opacity:0;" +
        "transition:transform " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)," +
        "opacity " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)}" +
        ".arf-eye .arf-eye-lid{opacity:1;" +
        "transition:opacity " + EYE_MS + "ms cubic-bezier(.2,.7,.3,1)}" +
        // Reading: the lid lifts from the center line.
        ".arf-eye.arf-eye-read .arf-eye-ball{" +
        "transform:none;opacity:1}" +
        ".arf-eye.arf-eye-read .arf-eye-lid{opacity:0}" +
        // Hover or focus opens the eye on a button, except the floating button.
        // Hover is guarded because touch browsers keep :hover after a tap; focus is
        // outside the guard.
        "@media (hover: hover){" +
        "button:hover .arf-eye.arf-opens .arf-eye-ball," +
        "[role=\"button\"]:hover .arf-eye.arf-opens .arf-eye-ball{transform:none;opacity:1}" +
        "button:hover .arf-eye.arf-opens .arf-eye-lid," +
        "[role=\"button\"]:hover .arf-eye.arf-opens .arf-eye-lid{opacity:0}}" +
        "button:focus-visible .arf-eye.arf-opens .arf-eye-ball{transform:none;opacity:1}" +
        "button:focus-visible .arf-eye.arf-opens .arf-eye-lid{opacity:0}" +
        // Reading: the pupil crosses at a steady pace and eases back.
        "@keyframes arf-read{" +
        "0%{transform:translateX(-4.6px);animation-timing-function:linear}" +
        "66%{transform:translateX(4.6px);animation-timing-function:cubic-bezier(.65,0,.25,1)}" +
        "100%{transform:translateX(-4.6px)}}" +
        // A shallow blink on the way back. Shutting fully at this size looks like
        // flicker.
        "@keyframes arf-blink{0%,66%{transform:scaleY(1)}" +
        "73%{transform:scaleY(.28)}80%,100%{transform:scaleY(1)}}" +
        ".arf-eye.arf-eye-read .arf-eye-pupil{animation:arf-read 1700ms infinite}" +
        ".arf-eye.arf-eye-read .arf-eye-ball{animation:arf-blink 1700ms infinite}" +
        // Finished: one long blink, then the eye shuts.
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
        // Stopped: the eye shuts at once, slightly past flat, with no blink.
        "@keyframes arf-stop{0%{transform:scaleY(1);opacity:1}" +
        "62%{transform:scaleY(.06);opacity:.85}" +
        "100%{transform:scaleY(.1);opacity:0}}" +
        "@keyframes arf-stop-lid{0%{opacity:0}46%{opacity:.5}100%{opacity:1}}" +
        ".arf-eye.arf-eye-stop .arf-eye-ball{" +
        "animation:arf-stop " + EYE_STOP_MS + "ms cubic-bezier(.35,0,.25,1) both}" +
        ".arf-eye.arf-eye-stop .arf-eye-lid{" +
        "animation:arf-stop-lid " + EYE_STOP_MS + "ms cubic-bezier(.35,0,.25,1) both}" +
        // With reduced motion the eye is open and still.
        "@media (prefers-reduced-motion: reduce){" +
        ".arf-eye .arf-eye-ball{transform:none;opacity:1;transition:none;animation:none}" +
        ".arf-eye .arf-eye-lid{opacity:0;transition:none;animation:none}" +
        ".arf-eye.arf-eye-read .arf-eye-pupil,.arf-eye.arf-eye-read .arf-eye-ball," +
        ".arf-eye.arf-eye-done .arf-eye-ball,.arf-eye.arf-eye-done .arf-eye-lid," +
        ".arf-eye.arf-eye-stop .arf-eye-ball,.arf-eye.arf-eye-stop .arf-eye-lid{" +
        "animation:none}}" +
        // Keep the eye still: shut at rest, open while refining. Keyed on the
        // page's root to reach every eye, and after the reduced-motion rules so it
        // wins over them.
        "html[data-arf-still-eyes] .arf-eye .arf-eye-ball,html[data-arf-still-eyes] .arf-eye .arf-eye-lid," +
        "html[data-arf-still-eyes] .arf-eye .arf-eye-pupil{animation:none!important;transition:none!important}" +
        // The pointer rules skip a reading eye. They are more specific than the
        // reading rules, and a phone keeps a tapped button hovered.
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
        // With Reduce motion on, the page's root carries the mark; the media query
        // does the same for the device setting. One rule covers every arf- class.
        // Code that waits for a transition to end also has a timer.
        STILL_RULES("html[data-arf-still] ") +
        "html[data-arf-still] .arf-float .arf-hold{display:none}" +
        "@media (prefers-reduced-motion: reduce){" + STILL_RULES("") + "}" +
        // ---- saying something is wrong, in the theme's own colors ----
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
        // A glyph, so the kind of notice does not depend on color.
        ".arf-sign{flex:none;font-weight:700;line-height:1.45}" +
        ".arf-saidbad{overflow-wrap:anywhere}" +
        ".arf-saidbad::before{content:\"!\";flex:none;font-weight:700;color:var(--lumiverse-danger,#ef4444)}" +
        ".arf-warn .arf-sign{color:var(--lumiverse-warning,#f59e0b)}" +
        ".arf-bad .arf-sign{color:var(--lumiverse-danger,#ef4444)}" +
        ".arf-good .arf-sign{color:var(--lumiverse-success,#22c55e)}" +
        // A destructive button: a light danger wash, with the label mixed with the
        // theme's text color so it reads on dark and light. Auto Retry's Delete
        // matches.
        ".arf-btn.arf-danger{border-color:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 45%,transparent);" +
        "color:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 70%,var(--lumiverse-text,#eee));" +
        "background:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 12%,transparent)}" +
        "@media (hover: hover){.arf-btn.arf-danger:hover:not(:disabled){" +
        "background:color-mix(in srgb,var(--lumiverse-danger,#ef4444) 22%,transparent)}}" +
        // ---- logs, counts and pieces of prompts ----
        ".arf-mono{font-family:var(--lumiverse-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);" +
        "font-variant-numeric:tabular-nums}" +
        ".arf-well.arf-mono{font-size:12px}" +
        ".arf-grow{flex:1;min-width:0}" +
        // On a phone the buttons wrap under the phrase.
        ".arf-worn-row{flex-wrap:wrap;row-gap:6px}.arf-worn-row>.arf-grow{flex:1 1 14em}.arf-worn-acts{flex:none}" +
        // ---- a checkbox comfortable under a mouse is too small for a finger ----
        // Keyed on pointer type, not screen width.
        "@media (pointer: coarse){" +
        ".arf-btn{min-height:40px;padding:10px 14px}" +
        ".arf-btn.arf-mini{min-height:40px;width:40px;padding:0}" +
        ".arf-btn.arf-foldall{min-height:40px;padding:0 14px}" +
        ".arf-fold{min-height:44px}" +
        ".arf-tab{padding:12px 4px}" +
        // At least 32px high, for a tap target.
        ".arf-box{width:52px;height:32px;border-radius:17px}" +
        ".arf-box::after{width:24px;height:24px;left:4px}" +
        ".arf-box:checked::after{left:24px}" +
        "}@media (pointer: coarse) and (prefers-reduced-motion: no-preference){" +
        PRESS + ".arf-box:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge::after{width:29px}" +
        PRESS + ".arf-box:checked:active:not(:disabled)::after," + PRESS + ".arf-box.arf-nudge:checked::after{left:19px}}" +
        "@media (pointer: coarse){" +
        // Extends the tap area past the edge. Auto Retry's tick boxes match.
        ".arf-box::before{content:\"\";position:absolute;inset:-6px -4px}" +
        ".arf-field{padding:10px 12px}}" +
        // Buttons in Lumiverse's slots use theme variables, not the host's class
        // names, which carry a build hash.
        ".arf-slot{display:inline-flex;align-items:center;justify-content:center;" +
        "background:none;border:0;margin:0;padding:5px;border-radius:8px;" +
        "line-height:0;cursor:pointer;-webkit-tap-highlight-color:transparent;" +
        "color:var(--lumiverse-text-muted,rgba(255,255,255,.62));" +
        "transition:color .15s ease,opacity .15s ease}" +
        "@media (hover: hover){.arf-slot:hover{color:var(--lumiverse-text,rgba(255,255,255,.92))}}" +
        ".arf-slot:focus-visible{outline:2px solid var(--lumiverse-primary,#8b5cf6);" +
        "outline-offset:2px}" +
        ".arf-slot svg{display:block;width:14px;height:14px}" +
        // Stays pressable while refining, since pressing says one is running. Keyed
        // on the attribute because a button in a host row wears the host's classes.
        "[data-arf-slot][aria-busy=true]{opacity:.55}" +
        // The message button gets its own centered row.
        ".arf-slot-row{display:flex;justify-content:center;align-items:center;" +
        "padding:2px 0}" +
        // Wider target only in this extension's own row; a taller button would push
        // a host row out.
        "@media (pointer:coarse){.arf-slot-row .arf-slot{padding:9px}}";
    let styleEl = null;
    function injectStyle() {
        try {
            if (styleEl || typeof document === "undefined")
                return;
            styleEl = document.createElement("style");
            styleEl.setAttribute("data-arf-style", "1");
            styleEl.textContent = CSS;
            document.head.appendChild(styleEl);
            disposers.push(() => {
                try {
                    styleEl && styleEl.remove();
                }
                catch (_) { }
                styleEl = null;
            });
        }
        catch (_) { }
    }
    // ---- small builders ----
    const el = (tag, cls, text) => {
        const d = document.createElement(tag);
        if (cls)
            d.className = cls;
        if (text != null)
            d.textContent = text;
        return d;
    };
    const note = (text) => el("div", "arf-note", text);
    // Two buttons that wrap as one, and still wrap apart when wider than the row.
    function heldTogether(a, b) {
        const pair = el("span", "arf-pair");
        pair.appendChild(a);
        pair.appendChild(b);
        return pair;
    }
    function button(label, primary) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "arf-btn" + (primary ? " arf-primary" : "");
        b.textContent = label;
        // Named after its label, so a rebuild can find the same button and keep it
        // in place.
        b.setAttribute("data-arf-btn", label);
        return b;
    }
    function notice(kind, text) {
        const box = el("div", "arf-" + kind);
        box.appendChild(el("span", "arf-sign", kind === "good" ? "\u2713" : "!"));
        box.appendChild(el("span", "arf-grow", text));
        return box;
    }
    const warn = (t) => notice("warn", t);
    const bad = (t) => notice("bad", t);
    // ---- the tab ----
    let tab = null;
    let badge = null;
    let transferSaid = null;
    function setBadge(v) {
        // Written only on change, since each call goes to the host.
        if (v === badge)
            return;
        badge = v;
        try {
            tab && tab.setBadge && tab.setBadge(v);
        }
        catch (_) { }
    }
    // A prompt that never shows the model the message cannot do anything.
    const holdsTurn = (list) => list.some((b) => b.on && String(b.text || "").indexOf(TURN_MACRO) >= 0);
    // The reply prompt, used by the automatic pass and the refine button. The
    // own-messages prompt is checked where it is edited.
    const noTurn = () => !holdsTurn(blockList("blocks"));
    // The same for the prompt for your own messages and draft.
    const noTurnMine = () => !holdsTurn(blockList("userBlocks"));
    const takesInstruction = (list) => list.some((b) => b.on && String(b.text || "").indexOf(INSTRUCTION_MACRO) >= 0);
    // Instruction for the next manual refine. Never saved.
    let instruction = "";
    // The request that carried it: the box is emptied once that refine is saved
    // or waiting for a yes, and kept if it failed.
    let instructionAsk = "";
    function instructionFor(requestId) {
        const t = instruction.trim();
        instructionAsk = t ? requestId : "";
        return t;
    }
    // A saved prompt may lack the worn phrases block, and the setting would then
    // fill nothing.
    const noWornBlock = () => !blockList("blocks").some((b) => b.on && String(b.text || "").indexOf("{{overused}}") >= 0);
    // The same for the checks' findings, in the reply prompt only, since the
    // second model never reads your own messages.
    const noJevFoundBlock = () => !blockList("blocks").some((b) => b.on && String(b.text || "").indexOf("{{checks_found}}") >= 0);
    // Whether a prompt lacks a place to ask for edits. A saved prompt without
    // Hand In Edits asks for the whole passage.
    const asksForEdits = (list) => list.some((b) => b.on && /\{\{\s*edits_format\s*\}\}/i.test(String(b.text || "")));
    const noEditsBlock = () => (refinesReplies() && !asksForEdits(blockList("blocks"))) ||
        (cfg.refineSide !== "replies" && !asksForEdits(blockList("userBlocks").length ? blockList("userBlocks") : blockList("blocks")));
    // Which side of the chat this panel refines.
    function refinesReplies() {
        return cfg.refineSide !== "mine";
    }
    function refinesMine() {
        return cfg.refineSide !== "replies";
    }
    function statusLine() {
        if (!cfg.enabled)
            return { text: "Off", tone: "off" };
        if (busy)
            return { text: "Refining a reply", tone: "busy" };
        // Checked before the rules, since on the home screen a missing rule is not
        // the blocker.
        if (outsideAnyChat())
            return { text: "No chat open", tone: "off" };
        if (chatIsOff(lastChatId))
            return { text: "Off in this chat", tone: "off" };
        if (refinesReplies() ? noTurn() : noTurnMine())
            return { text: "The prompt is missing {{message}}", tone: "off" };
        if (lastChatId == null)
            return { text: "Waiting for a chat", tone: "off" };
        if (cfg.refineOn && refinesReplies())
            return { text: "On, refining every reply", tone: "idle" };
        return { text: "On, waiting for you to press Refine", tone: "idle" };
    }
    // Why the refine button cannot be pressed, or empty. `evenOff` gives the
    // reason that would hold with the master switch on.
    function whyNotHere(evenOff = false) {
        if (!cfg.enabled && !evenOff)
            return "Auto Refine is switched off.";
        if (outsideAnyChat())
            return "No chat is open. Open one and this comes back.";
        if (lastChatId == null)
            return "Waiting to be told which chat you are in.";
        if (chatIsOff(lastChatId))
            return "Auto Refine is switched off in this chat.";
        return "";
    }
    // Also checks the Prompt tab's prompt, which a refine with a picked preset
    // does not use.
    function whyNot(mine = false, evenOff = false) {
        const here = whyNotHere(evenOff);
        if (here)
            return here;
        if (mine && noTurnMine())
            return "No block in the prompt for your messages has {{message}} in it, so the model would never see your message. Add it under Prompt.";
        if (!mine && noTurn())
            return "No block in your prompt has {{message}} in it, so the model would never see the reply. Add it under Prompt.";
        return "";
    }
    // Why the draft cannot be refined. While no chat is known yet, it is grayed
    // with the other buttons.
    function whyNotDraft() {
        if (!cfg.enabled)
            return "Auto Refine is switched off.";
        if (outsideAnyChat())
            return "No chat is open, so there is no input box to read.";
        if (lastChatId == null)
            return "Waiting to be told which chat you are in.";
        if (lastChatId != null && chatIsOff(lastChatId))
            return "Auto Refine is switched off in this chat.";
        if (noTurnMine())
            return "No block in the prompt for your messages has {{message}} in it, so there is nothing to rewrite. Add it under Prompt.";
        return "";
    }
    // Browser controls follow the page's color-scheme, which defaults to light.
    // Measured, so a light theme stays light.
    function setScheme(root) {
        if (root && root.isConnected === false)
            return;
        try {
            const back = backdropOf(root);
            root.style.colorScheme = relLuminance(back) > 0.5 ? "light" : "dark";
        }
        catch (_) { }
    }
    function pickedInk(n) {
        const list = n && n.classList;
        if (!list)
            return false;
        const mine = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ""));
        return (list.contains("arf-cut") && mine(cfg.cutColor)) || (list.contains("arf-add") && mine(cfg.addColor));
    }
    // Lumiverse takes a closed drawer off the page, where colors read as empty
    // and a pass would remove every repair. The pass waits for the observer to
    // see the part return.
    function owedInk(root) {
        inkOwed.add(root);
        watchInk(root);
    }
    // True once the part is watched. An off-screen part has no size, and the
    // observer fires when it gets one.
    function watchInk(part) {
        try {
            if (!inkEye)
                inkEye = new ResizeObserver((seen) => {
                    payInk();
                    for (const one of seen) {
                        const shown = one.target;
                        if (!inkHidden.has(shown) || shown.hidden || !shown.isConnected)
                            continue;
                        inkHidden.delete(shown);
                        if (inkEye)
                            inkEye.unobserve(shown);
                        sweepReadable(shown);
                    }
                });
            inkEye.observe(part);
            return true;
        }
        catch (_) {
            return false;
        }
    }
    function payInk() {
        for (const root of Array.from(inkOwed)) {
            if (!root.isConnected)
                continue;
            inkOwed.delete(root);
            try {
                if (inkEye)
                    inkEye.unobserve(root);
            }
            catch (_) { }
            clearInk(root);
            setScheme(root);
            sweepReadable(root);
        }
    }
    disposers.push(() => {
        if (inkEye)
            inkEye.disconnect();
        inkEye = null;
        inkOwed.clear();
    });
    // Buttons given an edge, keyed by class, state and two ancestors. An edge
    // written before styles are computed avoids recomputing every button after a
    // rebuild; the sweep still measures it.
    const edged = new Set();
    function edgeKey(n) {
        const up = n.parentElement;
        const over = up && up.parentElement;
        const on = n.getAttribute("aria-selected") || n.getAttribute("aria-pressed") || n.disabled;
        return [n.className, on, up && up.className, over && over.className].join("|");
    }
    function setEdge(n) {
        n.style.borderColor = "var(--lumiverse-border-hover,rgba(147,112,219,.25))";
        if (n.getAttribute("data-arf-painted") == null)
            n.setAttribute("data-arf-painted", "edge");
    }
    // Written before the first color is read, to avoid a second style
    // recalculation.
    function edgeAhead(part) {
        for (const n of Array.from(part.querySelectorAll("button")))
            if (edged.has(edgeKey(n)))
                setEdge(n);
    }
    // Repair only the colors that fail contrast, including elements with no text
    // yet. `still` is for a fresh panel: each written part has its fade held and
    // is added to it for the caller to release, per part to avoid recalculating
    // every button.
    function sweepReadable(root, still) {
        const hold = (n) => {
            if (!still || n.hasAttribute("data-arf-settling"))
                return;
            n.setAttribute("data-arf-settling", "");
            still.push(n);
        };
        if (root && root.isConnected === false) {
            owedInk(root);
            return;
        }
        // Document order, so parents are cached before children.
        backdropSeen = new Map();
        try {
            let nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
            const edges = [];
            const bare = [];
            let shut = null;
            // Writes are batched after all reads, to avoid repeated style
            // recalculation. Text inside a repainted part may inherit its color, so
            // it is read on a later pass.
            while (nodes.length) {
                const inks = [];
                const inside = [];
                let wet = null;
                for (const n of nodes) {
                    // A closed fold or row is measured when it opens, before the frame
                    // paints. Measuring closed rows is slow.
                    if (shut && shut.contains(n))
                        continue;
                    if (n.hidden && n !== root && n.tagName === "DIV" && watchInk(n)) {
                        inkHidden.add(n);
                        shut = n;
                        continue;
                    }
                    // A picked diff color is kept even if hard to read.
                    if (pickedInk(n))
                        continue;
                    if (wet && wet.contains(n)) {
                        inside.push(n);
                        continue;
                    }
                    const tag = String(n.tagName || "").toLowerCase();
                    const isControl = tag === "button" || tag === "input" || tag === "select" || tag === "textarea";
                    const hasText = !isControl && n.firstChild && n.firstChild.nodeType === 3;
                    const painted = n.getAttribute && n.getAttribute("data-arf-painted") != null;
                    if (!isControl && !hasText && !painted)
                        continue;
                    const cs = getComputedStyle(n);
                    const fg = parseColor(cs.color);
                    if (!fg)
                        continue;
                    // Measured from the element itself, since a filled button's label
                    // sits on the button's color.
                    const back = backdropOf(n, cs);
                    const shown = blendColor(fg, back);
                    // The contrast floor depends on text size.
                    const want = floorFor(cs);
                    if (contrastRatio(shown, back) < want) {
                        // Prose keeps as much of its own color as it can; a control gets
                        // the most readable ink.
                        const ink = isControl ? betterInk(back, want) : betterInk(back, want, fg);
                        inks.push([n, ink.color]);
                        wet = n;
                    }
                    // A button whose fill is close to the surface behind it gets an edge;
                    // its label is left alone.
                    if (tag === "button") {
                        const fill = surfaceOf(n, cs);
                        const behind = backdropOf((n.parentElement || root).parentElement || root);
                        const faint = !!fill && fill.a > 0.05 && contrastRatio(blendColor(fill, behind), behind) < FILL_FLOOR;
                        const has = n.style.borderColor.includes("--lumiverse-border-hover");
                        const key = edgeKey(n);
                        if (faint)
                            edged.add(key);
                        else
                            edged.delete(key);
                        if (faint && !has)
                            edges.push(n);
                        else if (!faint && has)
                            bare.push(n);
                    }
                }
                for (const [n, color] of inks) {
                    hold(n);
                    n.style.color = color;
                    // Marked so the next repaint re-measures the original, not the
                    // repair. Ink and edge are marked apart: an edge can be needed on the
                    // stock theme.
                    try {
                        n.setAttribute("data-arf-painted", "ink");
                    }
                    catch (_) { }
                }
                nodes = inside;
            }
            // Writes after all reads, to avoid repeated style recalculation.
            for (const n of edges) {
                hold(n);
                setEdge(n);
            }
            for (const n of bare) {
                hold(n);
                n.style.borderColor = "";
                if (n.getAttribute("data-arf-painted") === "edge")
                    n.removeAttribute("data-arf-painted");
            }
        }
        catch (_) { }
        backdropSeen = null;
    }
    // Repairs are only right for the theme they were measured on. On a theme
    // change they are removed first and the panel measured again.
    function clearInk(root) {
        // Off the page the pass cannot put repairs back, so leave them.
        if (root && root.isConnected === false)
            return;
        try {
            const marked = root.querySelectorAll("[data-arf-painted]");
            for (let i = 0; i < marked.length; i++) {
                const n = marked[i];
                n.style.color = "";
                n.style.borderColor = "";
                n.removeAttribute("data-arf-painted");
            }
            if (root.getAttribute && root.getAttribute("data-arf-painted") != null) {
                root.style.color = "";
                root.style.borderColor = "";
                root.removeAttribute("data-arf-painted");
            }
        }
        catch (_) { }
    }
    // The shadow goes on when the search box has scrolled away and the strip is
    // held (lower gap than at rest). This is the fallback where CSS cannot detect
    // that itself.
    function markStuck() {
        try {
            const root = tab && tab.root;
            const stick = root && root.querySelector("[data-arf-stick]");
            // A hidden strip measures as zero; it is marked once shown.
            if (!root || !stick || !stick.isConnected || !stick.offsetHeight)
                return;
            let box = stick.parentElement;
            while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY))
                box = box.parentElement;
            const pad = (box && parseFloat(getComputedStyle(box).paddingTop)) || 0;
            if (stick.style.getPropertyValue("--arf-pad") !== pad + "px")
                stick.style.setProperty("--arf-pad", pad + "px");
            const top = stick.getBoundingClientRect().top;
            const above = stick.previousElementSibling;
            const gap = parseFloat(getComputedStyle(root).rowGap) || 0;
            const held = !!above && top - above.getBoundingClientRect().bottom > gap + 1;
            stick.classList.toggle("arf-stuck", held);
        }
        catch (_) { }
    }
    let stuckSoon = 0;
    // Scroll does not bubble, so capture it. One check per frame.
    const onAnyScroll = () => {
        if (stuckSoon)
            return;
        stuckSoon = requestAnimationFrame(() => {
            stuckSoon = 0;
            markStuck();
        });
    };
    try {
        document.addEventListener("scroll", onAnyScroll, true);
        disposers.push(() => {
            document.removeEventListener("scroll", onAnyScroll, true);
            if (stuckSoon)
                cancelAnimationFrame(stuckSoon);
        });
    }
    catch (_) { }
    // The strip can also become stuck without a scroll event, on returning from
    // another drawer tab. Watching visibility covers that.
    let stuckEye = null;
    function watchStuck(stick) {
        try {
            if (typeof IntersectionObserver !== "function")
                return;
            if (!stuckEye) {
                stuckEye = new IntersectionObserver(() => onAnyScroll(), { threshold: [0, 1] });
                disposers.push(() => {
                    if (stuckEye)
                        stuckEye.disconnect();
                    stuckEye = null;
                });
            }
            stuckEye.disconnect();
            stuckEye.observe(stick);
            const above = stick.previousElementSibling;
            if (above)
                stuckEye.observe(above);
        }
        catch (_) { }
    }
    // Diff words take color from the page, but ones the readability pass
    // repainted hold that repair, so measure those again. At most once a frame,
    // since a slider fires often.
    let wordsSoon = 0;
    function reInkWords() {
        if (wordsSoon)
            return;
        const run = () => {
            wordsSoon = 0;
            try {
                const words = document.querySelectorAll(".arf-cut,.arf-add");
                for (let i = 0; i < words.length; i++) {
                    clearInk(words[i]);
                    sweepReadable(words[i]);
                }
            }
            catch (_) { }
        };
        try {
            wordsSoon = requestAnimationFrame(run);
        }
        catch (_) {
            run();
        }
    }
    disposers.push(() => {
        if (wordsSoon)
            cancelAnimationFrame(wordsSoon);
        wordsSoon = 0;
    });
    function reInk() {
        if (tab && tab.root) {
            const root = tab.root;
            clearInk(root);
            setScheme(root);
            sweepReadable(root);
        }
        // Open pop-ups hang off the page, so the panel walk does not reach them.
        try {
            const pops = document.querySelectorAll("[data-arf-glass]");
            for (let i = 0; i < pops.length; i++) {
                const pop = pops[i];
                clearInk(pop);
                setScheme(pop);
                sweepReadable(pop);
            }
        }
        catch (_) { }
        // The floating button is repaired the same way.
        paintFloat();
    }
    // The theme's resolved values as one string for change detection, including
    // the surfaces behind the panel.
    const THEME_VARS = [
        "--lumiverse-bg",
        "--lumiverse-bg-elevated",
        "--lumiverse-text",
        "--lumiverse-text-muted",
        "--lumiverse-primary",
        "--lumiverse-secondary",
        "--lumiverse-border",
        "--lumiverse-danger",
        "--lumiverse-success",
        "--lcs-liquid-tint",
    ];
    function themeMark() {
        try {
            const cs = getComputedStyle(document.documentElement);
            let out = "";
            for (const v of THEME_VARS)
                out += cs.getPropertyValue(v).trim() + "|";
            const root = document.documentElement;
            out += root.hasAttribute("data-glass") + "|" + root.hasAttribute("data-liquid-glass") + "|";
            out += cs.backgroundColor + "|";
            if (document.body)
                out += getComputedStyle(document.body).backgroundColor;
            return out;
        }
        catch (_) {
            return "";
        }
    }
    let themeWas = "";
    function themeMoved() {
        const now = themeMark();
        if (now === themeWas)
            return;
        themeWas = now;
        reInk();
        // A color row on the theme's color drew its swatch, code, sliders and
        // preview from it, so redraw them.
        for (const one of Array.from(colorPainters)) {
            if (!one.row.isConnected)
                colorPainters.delete(one);
            else
                try {
                    one.paint();
                }
                catch (_) { }
        }
    }
    const colorPainters = new Set();
    // Open color editors by setting, so a redraw keeps them open.
    const openColorEditors = new Set();
    // The media query catches a system light/dark switch, the observer catches
    // class or attribute changes, and a slow timer catches a rewritten
    // stylesheet.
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
                    }
                    catch (_) { }
                });
            }
        }
        catch (_) { }
        try {
            const eye = new MutationObserver(() => themeSoon());
            eye.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ["class", "style", "data-theme", "data-glass", "data-liquid-glass"],
            });
            if (document.body)
                eye.observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
            if (document.head)
                eye.observe(document.head, { childList: true });
            disposers.push(() => {
                try {
                    eye.disconnect();
                }
                catch (_) { }
            });
        }
        catch (_) { }
        const themeTick = setInterval(themeMoved, THEME_TICK_MS);
        disposers.push(() => clearInterval(themeTick));
    }
    // Debounced, since a theme switch is several attribute writes and styles must
    // resolve first.
    let themeTimer = null;
    function themeSoon() {
        if (themeTimer)
            clearTimeout(themeTimer);
        themeTimer = setTimeout(() => {
            themeTimer = null;
            themeMoved();
        }, SETTLE_MS);
    }
    disposers.push(() => {
        if (themeTimer)
            clearTimeout(themeTimer);
        themeTimer = null;
    });
    // ---- a setting's description, behind a "?" ----
    // Fixed and parented to the page, since the panel's scroll box would clip it.
    // Only one is open at a time.
    let hintPop = null;
    let hintAnchor = null;
    // Read field by field: the store can be edited by hand, and a NaN would lose
    // the button.
    const layout = {};
    try {
        if (typeof localStorage !== "undefined") {
            const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}");
            const f = raw && typeof raw === "object" ? raw.float : null;
            const fx = Number(f && f.x);
            const fy = Number(f && f.y);
            if (Number.isFinite(fx) && Number.isFinite(fy))
                layout.float = { x: fx, y: fy };
        }
    }
    catch (_) {
        // no or bad storage: use the default corner
    }
    function saveLayout() {
        try {
            if (typeof localStorage !== "undefined")
                localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
        }
        catch (_) {
            // full or blocked storage is ignored
        }
    }
    const vpW = () => (typeof window !== "undefined" && window.innerWidth) || 360;
    const vpH = () => (typeof window !== "undefined" && window.innerHeight) || 640;
    // Screen size in CSS pixels is vpW and vpH divided by this. Lumiverse's UI
    // Scale zooms the body and exposes the scale in a CSS variable.
    const uiScale = () => {
        const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lumiverse-ui-scale"));
        return z > 0 ? z : 1;
    };
    // Places a fixed element, measures where it landed and corrects by the
    // difference, since UI Scale zoom (or a transform) shifts it.
    function placeFixed(el2, left, top) {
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
    // In milliseconds.
    const HINT_FADE = 140;
    // Boxes still fading out. The disposer that clears them must be added right
    // after the one that closes the open box, since teardown runs in that order.
    const hintGoing = new Set();
    function hideHint() {
        const going = hintPop;
        const was = hintAnchor;
        // Cleared first, so a second press opens a new one.
        hintPop = null;
        hintAnchor = null;
        if (was && was.setAttribute) {
            try {
                was.setAttribute("aria-expanded", "false");
            }
            catch (_) { }
        }
        if (!going)
            return;
        // A closing box must not be announced as a tooltip.
        try {
            going.removeAttribute("role");
            going.removeAttribute("data-arf-open");
        }
        catch (_) { }
        const one = { box: going, timer: null };
        one.timer = setTimeout(() => {
            hintGoing.delete(one);
            try {
                going.remove();
            }
            catch (_) { }
        }, HINT_FADE + 40);
        hintGoing.add(one);
    }
    function showHint(anchor, text) {
        hideHint();
        if (typeof document === "undefined" || !anchor || !anchor.getBoundingClientRect)
            return;
        const box = el("div", "arf-hint", text);
        box.setAttribute("role", "tooltip");
        box.setAttribute("data-arf-glass", "");
        // Off screen until measured.
        box.style.left = "0";
        box.style.top = "-9999px";
        (document.body || document.documentElement).appendChild(box);
        const vw = vpW();
        const vh = vpH();
        // Measured from the whole row, so the description does not cover it, and
        // the rendered box includes any host scaling.
        const row = (anchor.closest && anchor.closest("[data-arf-row]")) || anchor;
        const r = row.getBoundingClientRect();
        // Capped by the row's width, at most WIDEST. Falls back to the screen when
        // there is no row, since the anchor is then only the "?".
        const WIDEST = 300;
        const roomW = row !== anchor && r.width > 180 ? Math.min(r.width, vw - 24) : vw - 24;
        // Width is in the element's own units, which differ from screen units under
        // a zoomed UI Scale, so it is set, measured and set again.
        const want = Math.min(WIDEST, roomW);
        box.style.width = want + "px";
        const first = box.getBoundingClientRect();
        const zoom = zoomOf(box, first);
        if (zoom > 0.01 && Math.abs(zoom - 1) > 0.01)
            box.style.width = Math.floor(want / zoom) + "px";
        const got = box.getBoundingClientRect();
        const h = got.height || box.offsetHeight || 0;
        const w = got.width || box.offsetWidth || 0;
        const GAP = 6;
        const EDGE = 12;
        // Aligned to the row's left edge, kept on screen.
        const left = Math.max(EDGE, Math.min(r.left, vw - w - EDGE));
        // Above the row, or below when it does not fit and there is more room
        // below. A tall one is capped and scrolls, never covering the row.
        const under = Math.max(0, vh - EDGE - (r.bottom + GAP));
        const over = Math.max(0, r.top - GAP - EDGE);
        const above = over >= Math.min(h, under);
        const room = above ? over : under;
        const top = above ? Math.max(EDGE, r.top - GAP - Math.min(h, room)) : r.bottom + GAP;
        if (h > room) {
            // The same zoom correction for height.
            const tall = box.offsetHeight > 0 ? h / box.offsetHeight : zoom;
            box.style.maxHeight = Math.floor(room / (tall > 0.01 ? tall : 1)) + "px";
            box.style.overflowY = "auto";
            // Scrolling past the end must not scroll the panel, which would close
            // this.
            box.style.overscrollBehavior = "contain";
        }
        // With no room, show nothing and not an empty frame.
        if (room <= 0)
            box.style.display = "none";
        placeFixed(box, left, top);
        try {
            // The start position is read before the transition is turned on, and the
            // transition before the box opens, so it slides from the start.
            if (!noMotion()) {
                box.setAttribute("data-arf-from", above ? "over" : "under");
                void box.offsetWidth;
                box.setAttribute("data-arf-moving", "1");
            }
            void box.offsetWidth;
            box.setAttribute("data-arf-open", "1");
        }
        catch (_) { }
        box.addEventListener("click", () => hideHint());
        hintPop = box;
        hintAnchor = anchor;
        try {
            anchor.setAttribute("aria-expanded", "true");
        }
        catch (_) { }
        setScheme(box);
        sweepReadable(box);
    }
    // pointerType of the last pointer event, since mouseenter and click carry
    // none. More reliable than the hover media query.
    let lastPointer = "";
    const canHover = () => {
        try {
            return (typeof window !== "undefined" &&
                !!window.matchMedia &&
                window.matchMedia("(hover: hover)").matches);
        }
        catch (_) {
            return false;
        }
    };
    const fromMouse = (e) => {
        const t = e && e.pointerType;
        if (t)
            return t === "mouse";
        if (lastPointer)
            return lastPointer === "mouse";
        // Before any pointer event, go by the screen.
        return canHover();
    };
    // A setting's "?", or null without a description.
    function hintButton(text, label) {
        const say = String(text || "").trim();
        if (!say)
            return null;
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
            if (mine())
                hideHint();
        };
        // Read the input type from each event: a phone showing the desktop site
        // claims it can hover, which would disable tap.
        q.addEventListener("mouseenter", (e) => {
            if (fromMouse(e))
                open();
        });
        q.addEventListener("mouseleave", (e) => {
            if (fromMouse(e))
                shut();
        });
        // Focus opens it only from the keyboard, since a tap also focuses. Blur
        // closes only what focus opened, so touching the popover does not close it.
        let byFocus = false;
        q.addEventListener("focus", () => {
            let byKey = true;
            try {
                byKey = q.matches(":focus-visible");
            }
            catch (_) { }
            if (!byKey)
                return;
            byFocus = true;
            open();
        });
        q.addEventListener("blur", () => {
            if (!byFocus)
                return;
            byFocus = false;
            shut();
        });
        q.addEventListener("click", (e) => {
            // The "?" can sit inside a tick's label, so stop the press from toggling
            // the box.
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            if (fromMouse(e))
                return;
            if (mine())
                hideHint();
            else
                open();
        });
        return q;
    }
    // Unique ids for labelling controls on screen.
    let idAt = 0;
    const nextId = () => "arf-i" + ++idAt;
    // A setting's label with its "?". Takes only what it draws, so unstored rows
    // can use it.
    function labelRow(f) {
        const row = el("div", "arf-labrow");
        row.appendChild(el("span", "arf-lab arf-grow", f.label));
        const q = hintButton(f.hint, f.label);
        if (q)
            row.appendChild(q);
        return row;
    }
    // Close on anything that moves the row or shifts attention. Scroll is
    // captured, since the panel scrolls, not the page.
    if (typeof document !== "undefined") {
        const noteKind = (e) => {
            if (e && e.pointerType)
                lastPointer = String(e.pointerType);
        };
        // The press that closes a description does only that: the following click
        // is blocked once. A drag or scroll drops the guard.
        let eatClick = null;
        function blockNextClick() {
            const eat = (e) => {
                drop();
                if (!e)
                    return;
                e.preventDefault();
                e.stopPropagation();
            };
            let timer = null;
            const drop = () => {
                eatClick = null;
                try {
                    clearTimeout(timer);
                }
                catch (_) { }
                try {
                    document.removeEventListener("click", eat, true);
                }
                catch (_) { }
            };
            eatClick = drop;
            document.addEventListener("click", eat, true);
            timer = setTimeout(drop, 700);
        }
        const onDown = (e) => {
            noteKind(e);
            // Drop a guard left by a gesture that produced no click, before it eats
            // the next real one.
            if (eatClick)
                eatClick();
            if (!hintPop)
                return;
            const t = e && e.target;
            try {
                // The "?" handles itself, or the press would reopen it.
                if (t && t.closest && (t === hintAnchor || t.closest("[data-arf-hint]")))
                    return;
                if (t && hintPop.contains && hintPop.contains(t))
                    return;
            }
            catch (_) { }
            hideHint();
            // A tap on another extension's UI closes this and still goes through.
            let theirs = false;
            try {
                const mark = t && t.closest ? t.closest(OTHER_UI) : null;
                theirs = !!mark && !isOwnPart(mark);
            }
            catch (_) { }
            if (!theirs)
                blockNextClick();
        };
        // Scrolling inside the description does not close it.
        const onScroll = (e) => {
            if (!hintPop)
                return;
            try {
                const t = e && e.target;
                if (t && hintPop.contains && hintPop.contains(t))
                    return;
            }
            catch (_) { }
            hideHint();
        };
        const onResize = () => hideHint();
        const onKey = (e) => {
            if (e && e.key === "Escape")
                hideHint();
        };
        document.addEventListener("pointermove", noteKind, true);
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("scroll", onScroll, true);
        document.addEventListener("keydown", onKey, true);
        if (typeof window !== "undefined")
            window.addEventListener("resize", onResize);
        disposers.push(() => {
            try {
                document.removeEventListener("pointermove", noteKind, true);
            }
            catch (_) { }
            try {
                document.removeEventListener("pointerdown", onDown, true);
            }
            catch (_) { }
            try {
                document.removeEventListener("scroll", onScroll, true);
            }
            catch (_) { }
            try {
                document.removeEventListener("keydown", onKey, true);
            }
            catch (_) { }
            try {
                if (typeof window !== "undefined")
                    window.removeEventListener("resize", onResize);
            }
            catch (_) { }
            if (eatClick)
                eatClick();
            hideHint();
            // Teardown would not let the fade timer run, so remove fading boxes now.
            hintGoing.forEach((one) => {
                try {
                    clearTimeout(one.timer);
                }
                catch (_) { }
                try {
                    one.box.remove();
                }
                catch (_) { }
            });
            hintGoing.clear();
        });
    }
    // ---- the tabs ----
    const TABS = [
        { id: "prompt", label: "Prompt" },
        { id: "context", label: "Context" },
        { id: "model", label: "Model" },
        { id: "limits", label: "Guardrails" },
        { id: "log", label: "Log" },
        { id: "setup", label: "Setup" },
    ];
    const tabNow = () => (TABS.some((t) => t.id === cfg.tab) ? String(cfg.tab) : "prompt");
    // A titled box. Everything on a tab goes in one.
    function card(title, hint, pill) {
        const c = el("div", "arf-card");
        if (title)
            c.setAttribute("data-arf-card", title);
        if (title) {
            const h = el("div", "arf-cardh");
            h.appendChild(el("span", "arf-grow", title));
            if (pill)
                h.appendChild(el("span", "arf-pill", pill));
            c.appendChild(h);
        }
        if (hint)
            c.appendChild(helpNote(hint));
        return c;
    }
    // A help line, shown or hidden with Show help.
    function helpNote(text) {
        const n = hangsOff(note(text), helpOn, "help:" + text.slice(0, 48));
        n.setAttribute("data-arf-help", "1");
        return n;
    }
    // Open folds by title.
    const openFolds = new Set();
    function fold(title, fill) {
        const wrap = el("div", "arf-col");
        // Everything is open while a search runs, so folded settings are searched.
        const open = openFolds.has(title) || !!hunt.trim();
        // A real button, for keyboard and screen reader support.
        const head = document.createElement("button");
        head.type = "button";
        head.className = "arf-fold";
        head.setAttribute("aria-expanded", open ? "true" : "false");
        const caret = el("span", "arf-caret", open ? CARET_OPEN : CARET_SHUT);
        head.appendChild(caret);
        head.appendChild(el("span", "arf-grow", title));
        wrap.appendChild(head);
        // Built even when shut and hidden, so opening does not repaint the drawer.
        const body = el("div", "arf-foldbody");
        fill(body);
        body.hidden = !open;
        wrap.appendChild(body);
        head.addEventListener("click", () => {
            const now = !openFolds.has(title);
            if (now)
                openFolds.add(title);
            else
                openFolds.delete(title);
            // A search holds folds open, so a click only records the choice.
            const want = now || !!hunt.trim();
            if (want) {
                const wasHidden = body.hidden;
                body.hidden = false;
                unfold(body, wasHidden);
            }
            else if (!body.hidden) {
                foldAway(body, () => {
                    if (!(openFolds.has(title) || !!hunt.trim()))
                        body.hidden = true;
                });
            }
            caret.textContent = now ? CARET_OPEN : CARET_SHUT;
            head.setAttribute("aria-expanded", now ? "true" : "false");
        });
        return wrap;
    }
    let hunt = "";
    // Outside the search box, which is rebuilt on repaint: a timer on a discarded
    // box could repaint after teardown.
    let huntTimer = null;
    function buildSearch() {
        const wrap = el("div", "arf-col");
        const row = el("div", "arf-row");
        const box = document.createElement("input");
        box.type = "search";
        box.className = "arf-field arf-grow";
        box.placeholder = "Search settings";
        box.value = hunt;
        box.setAttribute("aria-label", "Search settings");
        box.setAttribute("data-arf-field", "hunt");
        // The search is not saved. Debounced, since a repaint re-measures the tab
        // (about 40ms on Prompt).
        box.addEventListener("input", () => {
            hunt = box.value;
            if (huntTimer)
                clearTimeout(huntTimer);
            huntTimer = setTimeout(() => {
                huntTimer = null;
                paint();
            }, 120);
        });
        // No Clear button: the browser draws one in a search field, colored by the
        // rule above.
        row.appendChild(box);
        wrap.appendChild(row);
        const hits = el("div", "arf-note", searchSays());
        hits.setAttribute("data-arf-hits", "1");
        wrap.appendChild(hits);
        return wrap;
    }
    let lastHits = 0;
    function searchSays() {
        if (!hunt.trim())
            return "";
        return lastHits
            ? lastHits + (lastHits === 1 ? " card" : " cards") + " across every tab, grouped by where they live."
            : "";
    }
    // The card's visible text, for search. textContent would include rows hidden
    // under a switch that is off.
    function shownText(node) {
        if (!node)
            return "";
        if (node.nodeType === 3)
            return String(node.nodeValue || "");
        if (node.nodeType !== 1 || node.hidden)
            return "";
        // A description sits behind its "?", so read it off the row.
        let out = String(node._arfHint || "") + " ";
        const kids = node.childNodes || [];
        for (let i = 0; i < kids.length; i++)
            out += shownText(kids[i]) + " ";
        return out;
    }
    function matches(c) {
        const want = hunt.trim().toLowerCase();
        if (!want)
            return true;
        try {
            return shownText(c).toLowerCase().indexOf(want) >= 0;
        }
        catch (_) {
            return false;
        }
    }
    // Every card on a tab, shared by the tab and the search. Built lazily so
    // visible cards can come first.
    function tabCards(id) {
        if (id === "prompt")
            return [buildBlocksCard, buildMacroCard, buildPresetCard];
        if (id === "context")
            return [buildContextCard, buildPreviewCard];
        if (id === "model")
            return [buildConnectionCard, buildSamplerCard, buildSetupCard, buildJudgeCard];
        if (id === "limits")
            return [buildProtectCard, buildReadCard, buildGuardCard, buildSafetyCard, buildSwapCard, buildFillerCard, buildNamesCard];
        if (id === "log") {
            const jev = cfg.judgeMode === "two" ? [buildJevCard] : [];
            return [buildLiveCard, buildNotesCard, ...jev, buildActivityCard, buildDebugCard];
        }
        return [
            buildPermsCard,
            buildSideCard,
            buildChatCard,
            buildAlertCard,
            buildReachCard,
            buildTransferCard,
        ];
    }
    // Springs the tab up from 2px down, with KEY_UP.
    function springUp(id) {
        try {
            const at = TABS.findIndex((t) => t.id === id);
            const strip = tab && tab.root ? tab.root.querySelectorAll(".arf-tab") : [];
            const one = strip[at];
            if (!one || typeof one.animate !== "function")
                return;
            one.animate([{ transform: "translateY(2px)" }, { transform: "none" }], { duration: KEY_SPRING_MS, easing: KEY_SPRING_EASE });
        }
        catch (_) { }
    }
    // Tabs that do not fit on one line go to two or more rows of equal columns
    // instead of truncating. Names are measured from their text, not the
    // stretched tab width.
    let tabStripNow = null;
    let fitTabsNow = () => { };
    function fitTabs(strip) {
        tabStripNow = strip;
        const fit = () => {
            try {
                // Disconnected while another drawer tab or Settings is open, where UI
                // Scale can change; measured again on return.
                if (!strip.isConnected) {
                    if (strip !== tabStripNow && seen)
                        seen.disconnect();
                    return;
                }
                const tabs = Array.prototype.slice.call(strip.children);
                if (!tabs.length)
                    return;
                const cs = getComputedStyle(strip);
                const gap = parseFloat(cs.columnGap) || 0;
                const room = strip.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
                if (room <= 0)
                    return;
                // UI Scale zooms the screen measurement, so convert to the strip's
                // pixels.
                const z = strip.getBoundingClientRect().width / (strip.offsetWidth || 1) || 1;
                const need = tabs.map((t) => {
                    const r = document.createRange();
                    r.selectNodeContents(t);
                    const ts = getComputedStyle(t);
                    return Math.ceil(r.getBoundingClientRect().width / z) + (parseFloat(ts.paddingLeft) || 0) + (parseFloat(ts.paddingRight) || 0) + 2;
                });
                const n = tabs.length;
                let cols = n;
                if (need.reduce((a, b) => a + b, 0) + gap * (n - 1) > room) {
                    const widest = Math.max.apply(null, need);
                    cols = 1;
                    for (let rows = 2; rows <= n; rows++) {
                        const c = Math.ceil(n / rows);
                        if (widest * c + gap * (c - 1) <= room) {
                            cols = c;
                            break;
                        }
                    }
                }
                const rows = cols >= n ? 1 : Math.ceil(n / cols);
                if (strip.getAttribute("data-rows") === String(rows))
                    return;
                strip.setAttribute("data-rows", String(rows));
                strip.style.display = rows > 1 ? "grid" : "";
                strip.style.gridTemplateColumns = rows > 1 ? "repeat(" + cols + ",minmax(0,1fr))" : "";
            }
            catch (_) { }
        };
        let seen = null;
        try {
            if (typeof ResizeObserver === "function") {
                seen = new ResizeObserver(() => fit());
                seen.observe(strip);
            }
        }
        catch (_) { }
        fitTabsNow = fit;
        requestAnimationFrame(fit);
        try {
            document.fonts.ready.then(fit, () => { });
        }
        catch (_) { }
    }
    let markNow = null;
    let markStretch = 0;
    let markRun = 0;
    const tabRow = () => (tabStripNow && tabStripNow.isConnected ? tabStripNow : null);
    // In the row's own pixels.
    function markAt() {
        const strip = tabRow();
        const b = strip ? strip.querySelector('[aria-selected="true"]') : null;
        if (!strip || !b)
            return null;
        const box = strip.getBoundingClientRect();
        const r = b.getBoundingClientRect();
        if (!(box.width > 0) || !(r.width > 0))
            return null;
        const z = box.width / (strip.offsetWidth || 1) || 1;
        // The resting position, without the press offset.
        let down = 0;
        try {
            const how = getComputedStyle(b).transform;
            if (how && how !== "none")
                down = new DOMMatrix(how).m42;
        }
        catch (_) { }
        const left = box.left / z + strip.clientLeft;
        const t = r.top / z - box.top / z - strip.clientTop - down;
        return { l: r.left / z - left, r: r.right / z - left, t: t, b: t + r.height / z };
    }
    function drawMark() {
        const strip = tabRow();
        const m = markNow;
        if (!strip || !m)
            return;
        const thin = Math.min(4, markStretch * 8);
        const put = (k, v) => strip.style.setProperty("--arf-mark-" + k, v + "px");
        put("x", m.l);
        put("y", m.t + thin);
        put("w", m.r - m.l);
        put("h", m.b - m.t - thin * 2);
        put("round", markStretch * 14);
        strip.setAttribute("data-arf-flowing", "1");
    }
    function endMark() {
        cancelAnimationFrame(markRun);
        markRun = 0;
        markNow = null;
        const strip = tabRow();
        if (!strip)
            return;
        strip.removeAttribute("data-arf-flowing");
        for (const k of ["x", "y", "w", "h", "round"])
            strip.style.removeProperty("--arf-mark-" + k);
    }
    function flowMark(from) {
        cancelAnimationFrame(markRun);
        const mix = (a, z, k) => a + (z - a) * k;
        let spent = 0;
        let last = 0;
        const step = (now) => {
            const to = noMotion() ? null : markAt();
            if (last)
                spent += Math.min(FOLD_FRAME_MS, Math.max(0, now - last));
            last = now;
            const k = spent / TAB_FLOW_MS;
            if (!to || k >= 1)
                return endMark();
            const first = curveAt(TAB_FLOW_LEAD, Math.min(1, k / 0.75));
            const after = curveAt(TAB_FLOW_TRAIL, Math.max(0, (k - 0.12) / 0.88));
            const right = to.l > from.l;
            // Across rows it jumps, or it would cover the tabs between.
            const level = Math.abs(to.t - from.t) < 2;
            markNow = {
                l: mix(from.l, to.l, level && !right ? first : after),
                r: mix(from.r, to.r, level && right ? first : after),
                t: mix(from.t, to.t, after),
                b: mix(from.b, to.b, after),
            };
            markStretch = level ? Math.max(0, first - after) : 0;
            drawMark();
            markRun = requestAnimationFrame(step);
        };
        markNow = from;
        markStretch = 0;
        drawMark();
        markRun = requestAnimationFrame(step);
    }
    function buildTabs() {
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
            b.addEventListener("click", (e) => {
                const from = cfg.tab !== t.id && !noMotion() ? markNow || markAt() : null;
                cfg.tab = t.id;
                persist(true);
                tapped = !!e && e.detail > 0;
                paintNow();
                tapped = false;
                if (from)
                    flowMark(from);
                // The pressed tab is rebuilt before it can spring back, so the new one
                // does. Only after a pointer press.
                if (e && e.detail > 0 && !noMotion())
                    springUp(t.id);
            });
            strip.appendChild(b);
        }
        fitTabs(strip);
        return strip;
    }
    // Every scrollable ancestor plus the window, since which one scrolls depends
    // on the build and panel height.
    function scrollers(root) {
        const out = [];
        try {
            let node = root;
            let hops = 0;
            while (node && hops < 12) {
                hops++;
                if (node.scrollTop > 0)
                    out.push({ node: node, at: node.scrollTop });
                node = node.parentElement;
            }
            const w = globalThis;
            const page = document.scrollingElement || document.documentElement;
            if (page && page.scrollTop > 0)
                out.push({ node: page, at: page.scrollTop });
            if (w && w.scrollY > 0)
                out.push({ node: w, at: w.scrollY });
        }
        catch (_) { }
        return out;
    }
    // In priority order. Preset and setup buttons have their own marks, since
    // Delete repeats on every block.
    const ANCHOR_MARKS = ["data-arf-field", "data-arf-preset", "data-arf-setup", "data-arf-btn", "data-arf-block", "data-arf-row", "data-arf-card"];
    function anchorSel(n) {
        for (const name of ANCHOR_MARKS) {
            const v = n && n.getAttribute && n.getAttribute(name);
            // Values with a quote or backslash are skipped, not escaped.
            if (v != null && !/["\\]/.test(v))
                return "[" + name + '="' + v + '"]';
        }
        return null;
    }
    // Screen position without the element's own transform. A pressed key is drawn
    // up to 2px lower, and counting that made the scroll creep. The offset is
    // scaled by UI Scale.
    function layoutTop(n) {
        const r = n.getBoundingClientRect();
        try {
            const t = getComputedStyle(n).transform;
            if (t && t !== "none") {
                const scale = n.offsetHeight ? r.height / n.offsetHeight : 1;
                return r.top - new DOMMatrix(t).m42 * scale;
            }
        }
        catch (_) { }
        return r.top;
    }
    function markOf(root, node) {
        const sel = node && anchorSel(node);
        if (!sel)
            return null;
        // An index, since buttons such as Delete repeat.
        const all = root.querySelectorAll(sel);
        let nth = 0;
        for (let i = 0; i < all.length; i++)
            if (all[i] === node) {
                nth = i;
                break;
            }
        return { sel: sel, nth: nth, at: layoutTop(node) };
    }
    // The nearest marked ancestor, skipping anything inside the held one. Only
    // uniquely named marks, since counts shift when a block is removed.
    function backOf(root, node) {
        try {
            const all = root.querySelectorAll(ANCHOR_MARKS.map((m) => "[" + m + "]").join(","));
            let at = -1;
            for (let i = 0; i < all.length; i++)
                if (all[i] === node) {
                    at = i;
                    break;
                }
            for (let i = at - 1; i >= 0; i--) {
                const n = all[i];
                if (n.contains && n.contains(node))
                    continue;
                const sel = anchorSel(n);
                if (!sel || root.querySelectorAll(sel).length !== 1)
                    continue;
                return { sel: sel, nth: 0, at: layoutTop(n) };
            }
        }
        catch (_) { }
        return null;
    }
    // The button a confirm came from. Lumiverse's window takes focus, and the
    // panel can be rebuilt meanwhile.
    let askedFrom = null;
    const markedAt = (root, node) => {
        while (node && node !== root && !anchorSel(node))
            node = node.parentElement;
        return node === root ? null : node;
    };
    function anchorNow(root) {
        try {
            let node = null;
            const on = document.activeElement;
            // The pressed button or focused box, or the nearest named ancestor.
            if (on && root.contains && root.contains(on)) {
                node = markedAt(root, on);
            }
            if (!node && askedFrom)
                node = root.querySelectorAll(askedFrom.sel)[askedFrom.nth] || null;
            if (!node) {
                // Otherwise the topmost card on screen. Not a block, since preset loads
                // give blocks new ids.
                const marks = root.querySelectorAll("[data-arf-card]");
                for (let i = 0; i < marks.length; i++) {
                    const m = marks[i];
                    if (m.hidden)
                        continue;
                    const box = m.getBoundingClientRect();
                    if (!box.height || box.bottom <= 0)
                        continue;
                    node = m;
                    break;
                }
            }
            const held = markOf(root, node);
            if (!held)
                return null;
            held.back = backOf(root, node) || undefined;
            return held;
        }
        catch (_) {
            return null;
        }
    }
    // Scrolls whichever box moves the anchor back, and writes the result into
    // held so later restores keep it.
    function reAnchor(root, a, held) {
        if (!a)
            return;
        try {
            // The exact same match or nothing: preset loads give blocks new ids.
            let use = a;
            let n = root.querySelectorAll(a.sel)[a.nth];
            // Deleted: fall back to the marked ancestor.
            if (!n && a.back) {
                use = a.back;
                n = root.querySelectorAll(use.sel)[use.nth];
            }
            if (!n)
                return;
            const w = globalThis;
            for (const one of held) {
                const drift = layoutTop(n) - use.at;
                if (Math.abs(drift) < 1)
                    return;
                const was = one.node === w ? w.scrollY : one.node.scrollTop;
                const want = Math.max(0, was + drift);
                if (one.node === w && one.node.scrollTo)
                    one.node.scrollTo(0, want);
                else
                    one.node.scrollTop = want;
                const now = one.node === w ? w.scrollY : one.node.scrollTop;
                if (Math.abs(layoutTop(n) - use.at) >= Math.abs(drift)) {
                    // This box did not help, so undo.
                    if (one.node === w && one.node.scrollTo)
                        one.node.scrollTo(0, was);
                    else
                        one.node.scrollTop = was;
                }
                else
                    one.at = now;
            }
        }
        catch (_) { }
    }
    // onlyShort is for the later attempts, which fix only a scroll that fell
    // short while the panel grew. Anything else is the reader scrolling.
    function putBack(held, onlyShort) {
        const w = globalThis;
        for (const one of held) {
            try {
                const node = one.node;
                if (!node)
                    continue;
                const now = node === w ? w.scrollY : node.scrollTop;
                if (now === one.at)
                    continue;
                if (onlyShort && !(now < one.at))
                    continue;
                if (node === w && node.scrollTo)
                    node.scrollTo(0, one.at);
                else
                    node.scrollTop = one.at;
            }
            catch (_) { }
        }
    }
    // A rebuild would cut a switch's slide animation, so its dependent rows open
    // and close in place and the rebuild waits until the knob arrives. Several
    // flicks make one rebuild.
    let settleTimer = null;
    function settle(ms = SETTLE_MS) {
        if (settleTimer)
            clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            settleTimer = null;
            // Rows built as they were, so a note opens or closes instead of
            // appearing.
            paint(rowsShowing());
        }, ms);
    }
    disposers.push(() => {
        if (settleTimer)
            clearTimeout(settleTimer);
        settleTimer = null;
    });
    // Marks a hand-built element as hanging off a switch so reveal() handles it.
    // It is built even when off and hidden, so it can animate.
    function hangsOff(node, on, name) {
        // Not data-arf-row, which means one settings row with a "?"; these are
        // containers of several.
        const test = typeof on === "function" ? on : () => !!cfg[on];
        node.setAttribute("data-arf-hangs", typeof on === "function" ? name || "test" : on);
        node._arfShows = test;
        node.hidden = !test();
        return node;
    }
    // A note built on every paint and hidden by its test. While closing it keeps
    // its last words.
    const saidLast = new Map();
    function noteWhile(name, shows, words, make) {
        const on = shows();
        const text = on ? words() : saidLast.get(name) || "";
        if (on)
            saidLast.set(name, text);
        const node = hangsOff(make(text), shows, "note:" + name);
        // For reveal() to update the text without a rebuild.
        node._arfSay = () => {
            const now = words();
            saidLast.set(name, now);
            const at = node.querySelector(".arf-grow") || node;
            if (at.textContent !== now)
                at.textContent = now;
        };
        return node;
    }
    // Opens or closes a part outside the panel's rows. The first call draws it as
    // is.
    function openShut(node, on) {
        if (!node)
            return;
        const first = node._arfGoing === undefined;
        const going = first ? node.hidden : node._arfGoing;
        node._arfGoing = !on;
        if (first || !node.isConnected) {
            node.hidden = !on;
            return;
        }
        if (going === !on)
            return;
        if (on) {
            const wasHidden = node.hidden;
            node.hidden = false;
            unfold(node, wasHidden, holdPaint());
            return;
        }
        if (node.hidden)
            return;
        const free = holdPaint();
        foldAway(node, () => {
            if (node._arfGoing === true)
                node.hidden = true;
            free();
        }, free);
    }
    function reveal() {
        if (!tab || !tab.root)
            return;
        try {
            // Options that depend on another setting are redrawn.
            const lists = tab.root.querySelectorAll("[data-arf-opts]");
            for (let i = 0; i < lists.length; i++) {
                const fill = lists[i]._arfFill;
                if (typeof fill === "function")
                    fill();
            }
            const rows = tab.root.querySelectorAll("[data-arf-row],[data-arf-hangs]");
            const runs = [];
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const shows = row._arfShows;
                if (typeof shows !== "function")
                    continue;
                const away = !shows();
                if (!away && row._arfSay)
                    row._arfSay();
                // The target state: a row halfway closed still counts as shown and
                // would be closed twice.
                const going = row._arfGoing === undefined ? row.hidden : row._arfGoing;
                if (going === away)
                    continue;
                row._arfGoing = away;
                if (!away) {
                    const wasHidden = row.hidden;
                    row.hidden = false;
                    // A running close reverses from where it is.
                    runs.push(unfoldSteps(row, wasHidden, holdPaint()));
                    continue;
                }
                // Closes with a height animation.
                const free = holdPaint();
                runs.push(foldSteps(row, () => {
                    // If the switch went back on mid-close, keep the row.
                    if (row._arfGoing === true)
                        row.hidden = true;
                    free();
                }, free));
            }
            together(runs);
        }
        catch (_) { }
    }
    // Which rows show, keyed by row, so a rebuild can restore them and let
    // reveal() animate. A key shared by several rows is left out.
    function rowKey(row) {
        const r = row && row.getAttribute ? row.getAttribute("data-arf-row") : null;
        if (r)
            return "row:" + r;
        const h = row && row.getAttribute ? row.getAttribute("data-arf-hangs") : null;
        return h ? "hangs:" + h : "";
    }
    function rowsByKey(root) {
        const out = new Map();
        const twice = new Set();
        const rows = root.querySelectorAll("[data-arf-row],[data-arf-hangs]");
        for (let i = 0; i < rows.length; i++) {
            const k = rowKey(rows[i]);
            if (!k)
                continue;
            if (out.has(k))
                twice.add(k);
            out.set(k, rows[i]);
        }
        for (const k of twice)
            out.delete(k);
        return out;
    }
    function rowsShowing() {
        if (!tab || !tab.root)
            return undefined;
        const out = new Map();
        for (const [k, row] of rowsByKey(tab.root)) {
            const going = row._arfGoing === undefined ? row.hidden : row._arfGoing;
            out.set(k, !going);
        }
        return out;
    }
    // Rebuild count; measurements from before a rebuild are stale.
    let paints = 0;
    // `was` is rowsShowing() from before the change; without it rows are built
    // without movement.
    // How solid the cards and tab strip are over a pattern. Called on every
    // repaint and while the setting is typed.
    function showBoxSolid(v, on) {
        const el = on || (tab && tab.root);
        if (el && el.style)
            el.style.setProperty("--arf-box-layer", boxLayer(v));
    }
    // Whether the swaps, filler or names box showed at the last rebuild. It opens
    // after the rebuild, since opening first held the rebuild and the new rows
    // then appeared at once.
    let cutsAtPaint = false;
    // The same for the box about each refine, where Fresh names does not count
    // while only your messages are refined.
    let withAtPaint = false;
    // On a pointer tap, visible cards show at once and the rest one per frame
    // after the mark arrives. Other rebuilds build all at once.
    let tapped = false;
    let laterRun = 0;
    let laterSoon = false;
    function addCard(body, card) {
        body.appendChild(card);
        edgeAhead(card);
    }
    // Whether the built content reaches half a screen past view at the restored
    // scroll.
    function pastSight(body, scrolled) {
        const box = scrollBoxOf(body);
        if (!box || box.clientHeight <= 0)
            return false;
        const z = box.getBoundingClientRect().height / (box.offsetHeight || 1) || 1;
        const tall = (body.getBoundingClientRect().bottom - box.getBoundingClientRect().top) / z + box.scrollTop;
        return tall > scrolled + box.clientHeight * 1.5;
    }
    function addLater(body, owed) {
        laterSoon = false;
        body.setAttribute("data-arf-more", "");
        const step = () => {
            laterRun = 0;
            if (!body.isConnected || tornDown)
                return;
            if (laterSoon || !markRun) {
                const card = owed.shift()();
                addCard(body, card);
                sweepReadable(card);
            }
            if (owed.length)
                laterRun = requestAnimationFrame(step);
            else
                body.removeAttribute("data-arf-more");
        };
        laterRun = requestAnimationFrame(step);
    }
    const hurry = () => {
        laterSoon = true;
    };
    for (const kind of ["touchmove", "wheel", "keydown"]) {
        document.addEventListener(kind, hurry, { capture: true, passive: true });
        disposers.push(() => document.removeEventListener(kind, hurry, { capture: true }));
    }
    disposers.push(() => cancelAnimationFrame(laterRun));
    // Built as it showed before, so reveal() animates the change on the next
    // frame.
    let cutsWas = null;
    let withWas = null;
    function paint(was) {
        // Wait while something is leaving, then rebuild once.
        if (leaving > 0) {
            paintOwed = true;
            return;
        }
        paints++;
        cancelAnimationFrame(laterRun);
        const from = was instanceof Map ? was : null;
        const cutsNow = !!(cfg.swapOn || cfg.fillerOn || cfg.namesOn);
        cutsWas = paints > 1 && cutsNow !== cutsAtPaint ? cutsAtPaint : null;
        cutsAtPaint = cutsNow;
        const withNow = !!(cfg.swapOn || cfg.fillerOn || (cfg.namesOn && refinesReplies()));
        withWas = paints > 1 && withNow !== withAtPaint ? withAtPaint : null;
        withAtPaint = withNow;
        holdSide();
        // This rebuild covers the pending log repaint and settle.
        if (logPaintSoon) {
            clearTimeout(logPaintSoon);
            logPaintSoon = null;
            logPaintedAt = Date.now();
        }
        if (settleTimer) {
            clearTimeout(settleTimer);
            settleTimer = null;
        }
        paintSlots();
        // The floating button too: the live clock only runs during a refine, so
        // leaving a chat would otherwise not update it.
        paintFloat();
        if (!tab || !tab.root)
            return;
        const root = tab.root;
        // A repaint resets scroll, so hold it.
        const held = scrollers(root);
        // Also hold the anchor element, to correct for height changes.
        const held2 = anchorNow(root);
        // Restore focus to the rule box being typed in.
        const focusKey = document.activeElement?.getAttribute?.("data-arf-field");
        const caret = document.activeElement?.selectionStart;
        root.innerHTML = "";
        root.className = "arf";
        if (PATTERNS.indexOf(String(cfg.panelPattern)) > 0)
            root.setAttribute("data-arf-pattern", String(cfg.panelPattern));
        else
            root.removeAttribute("data-arf-pattern");
        showBoxSolid(cfg.boxSolid, root);
        pinWallpaper(root);
        liveEls = null;
        root.appendChild(buildHeader());
        // A missing permission explains why nothing happens, so it shows on every
        // tab.
        for (const p of missing())
            if (p.fatal)
                root.appendChild(bad(p.label + " is refused, so nothing can be refined. " + p.without));
        // Shown on every tab when a default changed under a reader still on the old
        // value.
        const moved = movedForMe();
        if (moved.length) {
            const line = el("div", "arf-row arf-note");
            line.setAttribute("data-arf-moveddefault", "1");
            const what = el("span", "", (moved.length === 1
                ? "A default setting has changed in this update, and you were on the old one. "
                : "Some default settings have changed in this update, and you were on the old ones. ") +
                moved.map((m) => m.label + ": " + m.why).join(" ") +
                " Yours is still the old value until you take the new one.");
            what.style.flex = "1";
            line.appendChild(what);
            const take = button("Take it", true);
            take.setAttribute("data-arf-moveddefault", "take");
            take.addEventListener("click", () => {
                leaveThen(line);
                for (const m of moved)
                    cfg[m.key] = CONFIG[m.key];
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
        if (pending)
            root.appendChild(buildPendingCard());
        // The newer first.
        const back = undoHere();
        const mine = draftBack();
        if (mine && (!back.length || mine.at >= back[0].at))
            root.appendChild(buildLastDraft(mine));
        if (back.length)
            root.appendChild(buildLastRefine(back));
        if (mine && back.length && mine.at < back[0].at)
            root.appendChild(buildLastDraft(mine));
        root.appendChild(buildSearch());
        // Hidden tab selection while searching, since results span all tabs. The
        // strip sticks to the top while scrolling.
        let stick = null;
        if (!hunt.trim()) {
            stick = el("div", "arf-stick");
            stick.setAttribute("data-arf-stick", "1");
            stick.appendChild(buildTabs());
            root.appendChild(stick);
            // Fit before restoring scroll, since a second row would shift everything.
            fitTabsNow();
            if (markRun)
                drawMark();
        }
        const body = el("div", "arf-body");
        // In the page early only for a tap, which measures cards as they are added.
        // Otherwise a card that reads the page while being built would force a
        // layout of the earlier ones.
        if (tapped)
            root.appendChild(body);
        if (hunt.trim()) {
            // Search covers every tab.
            let hits = 0;
            for (const t of TABS) {
                const found = tabCards(t.id).map((make) => make()).filter((c) => matches(c));
                if (!found.length)
                    continue;
                hits += found.length;
                body.appendChild(el("div", "arf-h", t.label));
                for (const c of found)
                    body.appendChild(c);
            }
            lastHits = hits;
            if (!hits)
                body.appendChild(note("Nothing matched. Try a shorter word."));
        }
        else {
            const owed = tabCards(tabNow());
            const scrolled = Math.max(0, ...held.map((one) => one.at));
            while (owed.length) {
                addCard(body, owed.shift()());
                if (tapped && owed.length && pastSight(body, scrolled))
                    break;
            }
            if (owed.length)
                addLater(body, owed);
        }
        if (!tapped)
            root.appendChild(body);
        // Capture rows for reveal() before restoring scroll, so scroll is measured
        // against the panel as seen.
        if (from)
            for (const [k, row] of rowsByKey(root))
                if (from.has(k))
                    row.hidden = !from.get(k);
        // A just-added item is held out until the settle ends, since the settle
        // turns transitions off, then opened alone.
        let coming = null;
        if (arriving) {
            try {
                coming = root.querySelector(arriving);
            }
            catch (_) { }
            arriving = null;
            if (coming && (noMotion() || coming.hidden))
                coming = null;
            if (coming)
                coming.hidden = true;
        }
        const target = goTo;
        const type = goToType;
        goTo = null;
        goToType = false;
        const arrive = () => {
            if (coming && coming.isConnected) {
                coming.hidden = false;
                unfold(coming, true);
            }
            if (!target)
                return;
            try {
                const at = root.querySelector(target);
                if (!at)
                    return;
                at.scrollIntoView({ block: "center", behavior: noMotion() ? "auto" : "smooth" });
                const box = type ? at.querySelector("textarea") : null;
                if (box)
                    box.focus({ preventScroll: true });
            }
            catch (_) { }
        };
        edgeAhead(root);
        // Parts whose fades are held until settled. The strip always is, since its
        // shadow comes with the scroll.
        const still = [];
        if (stick) {
            stick.setAttribute("data-arf-settling", "");
            still.push(stick);
        }
        setScheme(root);
        // Repair before paint: reading a computed color forces layout, and
        // repairing a frame later would flicker.
        if (stick) {
            watchStuck(stick);
            onAnyScroll();
        }
        sweepReadable(root, still);
        // Before paint, or the panel visibly jumps.
        putBack(held);
        reAnchor(root, held2, held);
        // Set the shadow now, with transitions off, or it fades in again on every
        // repaint.
        if (stick)
            markStuck();
        // Scroll is set again over two frames, since a growing panel clamps the
        // early attempts.
        try {
            requestAnimationFrame(() => {
                putBack(held, true);
                reAnchor(root, held2, held);
                requestAnimationFrame(() => {
                    for (const n of still)
                        n.removeAttribute("data-arf-settling");
                    putBack(held, true);
                    reAnchor(root, held2, held);
                    // After the settle, which turns transitions off.
                    if (from)
                        reveal();
                    arrive();
                });
            });
        }
        catch (_) {
            for (const n of still)
                n.removeAttribute("data-arf-settling");
            putBack(held);
            reAnchor(root, held2, held);
            if (from)
                reveal();
            arrive();
        }
        if (focusKey) {
            const back = root.querySelector('[data-arf-field="' + focusKey + '"]');
            if (back && typeof back.focus === "function") {
                // preventScroll keeps the browser from moving the restored scroll.
                try {
                    back.focus({ preventScroll: true });
                }
                catch (_) {
                    back.focus();
                }
                try {
                    if (caret != null && back.setSelectionRange)
                        back.setSelectionRange(caret, caret);
                }
                catch (_) { }
            }
        }
        // A repaint draws eyes at rest, so set them to the refine state.
        paintEyes(busy);
    }
    // Instruction box for one manual refine. Opening it does not focus, which
    // would open a phone keyboard.
    const ONCE_TITLE = "An instruction for this refine";
    const ONCE_ROLES = [["block", "At {{instruction}}"], ["system", "System"], ["user", "User"], ["assistant", "Assistant"]];
    const ONCE_PLACES = [["end", "At the very end"], ["before_last", "Before the last message"], ["start", "At the very start"]];
    const ONCE_NOTE = "The default puts it where your prompt has {{instruction}}. An Assistant message at the very end is read as the start of the answer, and some models return an error for it.";
    // Message when a prompt in use has no {{instruction}} block to carry it, or
    // empty.
    function onceMissing(forReplies, forMine) {
        if (cfg.instructionRole !== "block")
            return "";
        const replies = forReplies && !takesInstruction(blockList("blocks"));
        const mine = forMine && !takesInstruction(blockList("userBlocks"));
        if (!replies && !mine)
            return "";
        return ((replies && mine ? "Neither of your prompts has" : replies ? "Your prompt for replies has no" : "Your prompt for your messages has no") +
            (replies && mine ? " a block with {{instruction}}" : " block with {{instruction}}") +
            ", so a refine with an instruction is refused. Load a built-in prompt again, or add a block with {{instruction}} in it.");
    }
    function buildInstruction() {
        const f = fold(ONCE_TITLE, (body) => {
            body.appendChild(helpNote("Sent once with the next refine you start with a button. Then the box empties."));
            const ta = document.createElement("textarea");
            ta.className = "arf-field";
            ta.rows = 2;
            ta.value = instruction;
            ta.placeholder = "The guard knows six words of the common tongue.";
            ta.setAttribute("data-arf-field", "instruction");
            ta.setAttribute("data-arf-instruction", "1");
            ta.setAttribute("aria-label", ONCE_TITLE);
            ta.addEventListener("input", () => {
                instruction = ta.value;
            });
            body.appendChild(ta);
            // Sent in the {{instruction}} block, or as its own message with a role
            // and place. Saved at once.
            const picks = el("div", "arf-oncepicks");
            const pickOne = (label, key, options, after) => {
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
                sel.value = String(cfg[key] || options[0][0]);
                sel.addEventListener("change", () => {
                    cfg[key] = sel.value;
                    persist(true);
                    after();
                });
                wrapRow.appendChild(selectBox(sel));
                picks.appendChild(wrapRow);
                return wrapRow;
            };
            pickOne("Send it as", "instructionRole", ONCE_ROLES, () => reveal());
            hangsOff(pickOne("Where it goes", "instructionPlace", ONCE_PLACES, () => { }), () => cfg.instructionRole !== "block", "instructionOwn");
            body.appendChild(picks);
            body.appendChild(note(ONCE_NOTE));
            // The backend refuses a refine whose instruction has nowhere to go, so
            // say it here.
            body.appendChild(noteWhile("onceMissing", () => !!onceMissing(refinesReplies(), refinesMine()), () => onceMissing(refinesReplies(), refinesMine()) || "", warn));
        });
        f.setAttribute("data-arf-once", "1");
        return f;
    }
    // ---- the control card, which never moves ----
    function buildHeader() {
        headerHeldTurn = turnsHeld();
        const wrap = card();
        // So it can be swapped on its own.
        wrap.setAttribute("data-arf-header", "1");
        const top = el("div", "arf-row");
        const mark = el("span", "arf-mark");
        // Kept shut: the header is rebuilt on every repaint, which would replay a
        // wake animation.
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
        // Shown with help on or off.
        const ask = document.createElement("a");
        ask.className = "arf-askhelp";
        ask.setAttribute("data-arf-askhelp", "1");
        ask.href = QUESTIONS_URL;
        ask.target = "_blank";
        ask.rel = "noopener";
        ask.title = "Questions people ask, on GitHub";
        ask.setAttribute("aria-label", "Questions people ask, on GitHub");
        ask.innerHTML = GUIDE_ICON + "<span>Questions</span>";
        top.appendChild(mark);
        top.appendChild(name);
        top.appendChild(ask);
        top.appendChild(sw);
        wrap.appendChild(top);
        // From the clock, so a repaint mid-refine keeps the line.
        const shown = liveNow();
        const line = el("div", "arf-row arf-note arf-statusline");
        const dot = el("span", shown.dot);
        const words = el("span", "", shown.text);
        line.appendChild(dot);
        line.appendChild(words);
        wrap.appendChild(line);
        // Held so the clock can write into it without repainting, which would close
        // selects and lose the caret.
        liveEls = { dot: dot, text: words };
        if (!busy && !sweep)
            delete holds.status;
        else
            words.style.minHeight = holds.status ? holds.status + "px" : "2.9em";
        const row = el("div", "arf-row");
        const stop = whyNot();
        // Your own messages use their own prompt, so they can be blocked
        // separately.
        const stopMine = whyNot(true);
        // A running sweep replaces the two buttons.
        if (sweep) {
            const sweepWords = (at, saved, skipped) => (sweepMine ? "Going through your messages: message " : "Going through the chat: reply ") +
                at + " of " + sweep.of + ", " + saved + " refined, " + skipped + " left alone.";
            const said = note(sweepWords(sweep.at, sweep.saved, sweep.skipped));
            // Held at the height of the longest counts, so the Stop button stays put.
            const top = Math.max(sweep.of, 1);
            if (holds.sweep)
                said.style.minHeight = holds.sweep + "px";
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
        // A running refine replaces its button with Stop, since the floating button
        // can be off.
        if (busy) {
            const halt = button("Stop this refine", true);
            halt.setAttribute("data-arf-stop", "1");
            halt.title = "Calls off the refine that is running. Nothing is saved and the reply is left as it is.";
            halt.addEventListener("click", () => cancelRefine());
            row.appendChild(halt);
            wrap.appendChild(row);
            return wrap;
        }
        // Two groups, for replies and your messages. A button that shows only
        // sometimes spans both columns. Both are built and hidden for a side you do
        // not refine, so they can animate.
        const group = (title, shows, name) => {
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
        if (stop)
            now.title = stop;
        now.addEventListener("click", () => refineNow());
        replies.appendChild(now);
        // Also here since the floating button and Extras row can be off. Built
        // either way and hidden without a selection.
        const part = button("Refine the part I selected", false);
        part.setAttribute("data-arf-part", "1");
        hangsOff(part, () => !!pickedHere(), "a selection");
        const stopPart = whyNot(pickedIsMine());
        part.disabled = !!stopPart;
        part.style.opacity = part.disabled ? "0.5" : "1";
        part.style.cursor = part.disabled ? "not-allowed" : "pointer";
        part.title = stopPart || "Rewrites what you highlighted and leaves the rest of the reply alone.";
        part.addEventListener("click", () => refinePicked());
        part.className += " arf-wide";
        const every = button("Refine every reply here", false);
        every.setAttribute("data-arf-sweep", "1");
        every.disabled = !!stop || lastChatId == null;
        every.style.opacity = every.disabled ? "0.5" : "1";
        every.style.cursor = every.disabled ? "not-allowed" : "pointer";
        every.title =
            stop || "Goes through this chat oldest first, one model call per reply. It asks first.";
        every.addEventListener("click", () => askSweep());
        replies.appendChild(every);
        // Word swaps, Cut filler and Fresh names without a refine, shown while one
        // is on. Fresh names never changes your own message, so it does not count
        // there.
        const cutButton = (rest, attr, mine, title) => {
            const cutsStop = whyNoCuts(mine);
            const b = button("", false);
            b.setAttribute("data-arf-btn", attr);
            b.appendChild(cutsWords(attr, mine, rest, () => cutsOn(mine)));
            b.setAttribute(attr, "1");
            b.disabled = !!cutsStop;
            b.style.opacity = b.disabled ? "0.5" : "1";
            b.style.cursor = b.disabled ? "not-allowed" : "pointer";
            b.title = cutsStop || title;
            b.addEventListener("click", () => swapOne(null, mine));
            b.className += " arf-wide";
            return hangsOff(b, () => cutsOn(mine), mine ? "word swaps or Cut filler on mine" : "word swaps, Cut filler or Fresh names");
        };
        replies.appendChild(cutButton(" on the latest reply", "data-arf-cuts", false, "Runs what is on out of Word swaps, Cut filler and Fresh names on the latest reply with no refine."));
        const mine = group("Your messages", () => refinesMine(), "your message buttons");
        const mineNow = button("Refine my latest message", false);
        mineNow.setAttribute("data-arf-mine", "1");
        mineNow.disabled = !!stopMine || lastChatId == null;
        mineNow.style.opacity = mineNow.disabled ? "0.5" : "1";
        mineNow.style.cursor = mineNow.disabled ? "not-allowed" : "pointer";
        mineNow.title = stopMine || "Refines the last message you sent in this chat with the prompt for your messages.";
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
        mine.appendChild(cutButton(" on my latest message", "data-arf-cuts-mine", true, "Runs what is on out of Word swaps and Cut filler on your latest message with no refine."));
        // A selection can be on either side, so this goes in whichever group is
        // there.
        (refinesReplies() ? replies : mine).appendChild(part);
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
                    "Rewrites what is in the chat's input box before you send it. Nothing is written to the chat.";
            draft.addEventListener("click", () => refineInput());
            draft.className += " arf-wide";
            mine.appendChild(hangsOff(draft, "inputRefine"));
        }
        wrap.appendChild(buildInstruction());
        // Not a label: only the box toggles the automatic pass, so a stray press on
        // the row cannot. The words still name the box for screen readers.
        const auto = document.createElement("div");
        auto.className = "arf-row arf-note";
        // The words stay beside the switch and wrap there.
        auto.style.cssText = "display:inline-flex;align-self:flex-start;width:fit-content;max-width:100%;flex-wrap:nowrap";
        const autoWords = el("span", "", "Refine every new reply automatically");
        autoWords.id = nextId() + "-name";
        autoWords.style.minWidth = "0";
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
        // When word swaps, Cut filler and Fresh names run. Shown while any is on.
        const cutsBox = (key, mine, rest, attr, shows) => {
            const line = document.createElement("div");
            line.className = "arf-row arf-note";
            line.style.cssText = "display:inline-flex;align-self:flex-start;width:fit-content;max-width:100%;flex-wrap:nowrap";
            const words = cutsWords(key, mine, rest, shows);
            words.id = nextId() + "-name";
            words.style.minWidth = "0";
            const box = document.createElement("input");
            box.type = "checkbox";
            box.setAttribute("aria-labelledby", words.id);
            box.checked = !!cfg[key];
            box.className = "arf-box";
            box.setAttribute(attr, "1");
            box.addEventListener("change", () => {
                cfg[key] = !!box.checked;
                persist(true);
                reveal();
                settle();
            });
            line.appendChild(box);
            line.appendChild(words);
            return hangsOff(line, shows, key);
        };
        const autoCuts = cutsBox("swapAuto", false, " on every new reply automatically", "data-arf-swapauto", () => cutsAtPaint);
        // Outside the two groups, since a refine of your own message counts too.
        // Fresh names never runs on yours, so it does not count there.
        const withRefine = cutsBox("swapRefine", !refinesReplies(), " with each refine", "data-arf-swaprefine", () => withAtPaint);
        const cutsHelp = (key, text, shows) => {
            const n = hangsOff(note(text), () => shows() && helpOn(), "help:" + key);
            n.setAttribute("data-arf-help", "1");
            return n;
        };
        const autoHelp = cutsHelp("swapAuto", "When a new reply comes in, refined or not.", () => cutsAtPaint);
        const withHelp = cutsHelp("swapRefine", "When a refine runs, including one you press. Off, a refine you press only rewrites.", () => withAtPaint);
        // On its own line in the Replies group, so it does not move with panel
        // width. Replies only, since your messages are never refined automatically.
        (replies.parentElement || wrap).appendChild(auto);
        (replies.parentElement || wrap).appendChild(autoCuts);
        (replies.parentElement || wrap).appendChild(autoHelp);
        wrap.appendChild(withRefine);
        wrap.appendChild(withHelp);
        if (cutsWas !== null) {
            autoCuts.hidden = !cutsWas;
            autoHelp.hidden = !cutsWas || !helpOn();
        }
        if (withWas !== null) {
            withRefine.hidden = !withWas;
            withHelp.hidden = !withWas || !helpOn();
        }
        if (cutsWas !== null || withWas !== null)
            requestAnimationFrame(() => reveal());
        // Why the button is grayed, written out since phones have no tooltip; the
        // master switch needs no text. Always built, so it can open and close in
        // place; while closing it keeps its last words.
        const headerWhy = () => (refinesReplies() && whyNot(false, true)) || (refinesMine() && whyNot(true, true)) || "";
        const said = headerWhy();
        if (said)
            saidLast.set("headerWhy", said);
        const whyBox = warn(said || saidLast.get("headerWhy") || "");
        const whyWords = whyBox.lastElementChild;
        wrap.appendChild(hangsOff(whyBox, () => {
            const now = headerWhy();
            if (now && whyWords.textContent !== now) {
                const seen = !whyBox.hidden && whyBox.isConnected;
                whyWords.textContent = now;
                saidLast.set("headerWhy", now);
                if (seen && !noMotion() && typeof whyWords.animate === "function")
                    whyWords.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
            }
            return !!cfg.enabled && !!now;
        }, "headerWhy"));
        wrap.appendChild(hangsOff(note("Refining runs inside a chat. On the home screen or a character page there is nothing to refine yet, so the panel waits here."), () => outsideAnyChat(), "headerNoChat"));
        return wrap;
    }
    function readWrote(one) {
        if (!one || (one.kind !== "refine" && one.kind !== "snip" && one.kind !== "swap"))
            return undefined;
        const count = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 0);
        return { kind: one.kind, mine: one.mine === true, words: count(one.words), cuts: count(one.cuts), names: count(one.names) };
    }
    // A label for each part that changed the text.
    function wroteParts(w) {
        if (!w)
            return [];
        const out = [];
        if (w.kind === "refine")
            out.push("Prompt");
        if (w.kind === "snip")
            out.push("Take it out");
        if (w.words)
            out.push("Word swaps");
        if (w.cuts)
            out.push("Cut filler");
        if (w.names)
            out.push("Fresh names");
        return out;
    }
    function wroteTitle(w) {
        if (!w)
            return "Refined";
        const whose = w.mine ? "your message" : "a reply";
        if (w.kind === "snip")
            return "Taken out of " + whose;
        if (w.kind === "swap")
            return w.cuts ? "Filler cut from " + whose : w.names && !w.words ? "New names in " + whose : "Words swapped in " + whose;
        return w.mine ? "Your message refined" : "Reply refined";
    }
    // The title plus the other parts, since a notification has no labels.
    function wroteSays(w) {
        const more = [];
        if (w && (w.kind === "refine" || w.kind === "swap")) {
            const alone = w.kind === "swap";
            if (w.words && !(alone && !w.cuts))
                more.push("word swaps");
            if (w.cuts && !alone)
                more.push("Cut filler");
            if (w.names && !(alone && !w.cuts && !w.words))
                more.push("Fresh names");
        }
        return wroteTitle(w) + (more.length ? " with " + listed(more) : "") + ".";
    }
    const listed = (all) => all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " and " + all[all.length - 1];
    function wroteLog(w, whose) {
        const did = [];
        if (w.cuts)
            did.push("cut filler with the Decision model");
        if (w.words)
            did.push("swapped words");
        if (w.names)
            did.push("gave new names");
        if (did.length > 1)
            return listed(did) + " in " + whose;
        // Cut filler asks the Decision model and Fresh names can; only word swaps
        // never call a model.
        if (w.cuts)
            return "cut filler from " + whose + " with the Decision model";
        if (w.names)
            return "gave new names in " + whose;
        return "swapped words in " + whose + ", with no model call";
    }
    // A refine waiting on a yes, held here so it survives a host without
    // showModal. kind "swap" is word swaps alone, and swapped lists them.
    let pending = null;
    const pendingIsSwap = (one) => !!one && one.kind === "swap";
    // Counted from the list when an older backend sends no count.
    const swapCount = (one) => {
        if (!one)
            return 0;
        if (typeof one.words === "number")
            return Math.max(0, one.words);
        const cuts = Number(one.cuts) > 0 ? Number(one.cuts) : 0;
        return Math.max(0, (Array.isArray(one.swapped) ? one.swapped.length : 0) - cuts);
    };
    const pendingHasSwaps = (one) => !!one && (swapCount(one) > 0 || Number(one.cuts) > 0 || Number(one.names) > 0);
    const swapWhat = (one) => {
        const has = [];
        if (swapCount(one) > 0)
            has.push("word swaps");
        if (one && Number(one.cuts) > 0)
            has.push("filler cuts");
        if (one && Number(one.names) > 0)
            has.push("new names");
        return listed(has) || "word swaps";
    };
    const pendingParts = (one) => wroteParts({
        kind: one.kind === "swap" ? "swap" : "refine",
        mine: !!one.mine,
        words: swapCount(one),
        cuts: Number(one.cuts) || 0,
        names: Number(one.names) || 0,
    });
    // The held thinking at the front, left out of the edit box and put back on
    // Accept it.
    const pendingHead = (one) => one.held && one.held.trim() && one.after.indexOf(one.held) === 0 ? one.held : "";
    const pendingBody = (one) => one.after.slice(pendingHead(one).length);
    const pendingEdited = (one) => typeof one.edited === "string" && one.edited !== pendingBody(one);
    const pendingAfter = (one) => pendingEdited(one) ? pendingHead(one) + String(one.edited) : one.after;
    function takePending(yes) {
        // An emptied edit is not saved; the card stays.
        if (yes && pending && pendingEdited(pending) && !String(pending.edited).trim()) {
            toast("The box is empty, so nothing was saved. Type the text to keep, or use the rewrite as it came.", true, "warning");
            return;
        }
        const one = pending;
        pending = null;
        // The card leaves first and the panel repaints after; nothing repaints it
        // in between since pending is empty.
        leaveThen(onTab("[data-arf-pending-kind]"));
        answerPending(one, yes);
    }
    function answerPending(one, yes) {
        if (popEl && popKey.indexOf("ask:") === 0)
            dropPop();
        if (!undoHere().length)
            setBadge(null);
        if (!one)
            return;
        if (yes) {
            const changed = pendingEdited(one);
            send({
                type: "apply_refine",
                requestId: newId(),
                chatId: one.chatId,
                messageId: one.messageId,
                // So the save can tell whether the reply changed while waiting.
                before: one.before,
                after: pendingAfter(one),
            });
            log("answer", (pendingIsSwap(one) ? "accepted " + swapWhat(one) : "accepted a refine") + (changed ? ", as you edited it" : ""), true);
        }
        else {
            log("answer", pendingIsSwap(one) ? "turned " + swapWhat(one) + " down" : "turned a refine down");
            toast("Left as it was.", true);
        }
        paint();
    }
    function buildPendingCard() {
        const one = pending;
        const wrap = card("Waiting for you", pendingIsSwap(one)
            ? "These " + swapWhat(one) + " are made and nothing has been saved. Read both and say which one stands."
            : "This refine is written and nothing has been saved. Read both and say which one stands." +
                (pendingHasSwaps(one) ? " The rewrite includes " + swapWhat(one) + "." : ""), new Date(one.at).toTimeString().slice(0, 5));
        wrap.setAttribute("data-arf-pending-kind", pendingIsSwap(one) ? "swap" : pendingHasSwaps(one) ? "refine-swaps" : "refine");
        const parts = wrotePills(pendingParts(one));
        if (parts)
            wrap.appendChild(parts);
        // Both views are built and one shown, so switching moves in place. With an
        // edit, the diff is against the edit, which is what Accept it saves.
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
        editor.appendChild(helpNote("The rewrite as it will be saved, markup and all. Change it here, then press Accept it."));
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
        edit.addEventListener("click", (e) => {
            const going = one.editing ? editor : seen;
            const coming = one.editing ? seen : editor;
            one.editing = !one.editing;
            if (!one.editing) {
                const after = pendingAfter(one);
                fillDiff(well, one.before, after, one.held || "");
                diffTexts.set(well, { before: one.before, after: after, held: one.held || "" });
                clearInk(well);
                sweepReadable(well);
                editedNote.hidden = !pendingEdited(one);
            }
            else if (typeof one.edited !== "string")
                box.value = pendingBody(one);
            edit.textContent = one.editing ? "Show what changed" : "Edit it";
            edit.setAttribute("data-arf-btn", edit.textContent);
            foldAway(going, () => {
                going.hidden = true;
            });
            coming.hidden = false;
            unfold(coming, true);
            // Focus only with a mouse; on touch it would open the keyboard.
            if (one.editing && fromMouse(e) && lastPointer !== "touch")
                try {
                    box.focus({ preventScroll: true });
                }
                catch (_) { }
        });
        const big = button("Read it in full", false);
        big.addEventListener("click", () => openBig("Both versions", "As it is now\n\n" + one.before + "\n\n---\n\n" +
            (pendingEdited(one) ? "Your edit of the rewrite" : pendingIsSwap(one) ? "After the " + swapWhat(one) : "After the refine") +
            "\n\n" + pendingAfter(one)));
        row.appendChild(yes);
        row.appendChild(no);
        row.appendChild(edit);
        row.appendChild(big);
        wrap.appendChild(row);
        return wrap;
    }
    function buildLastRefine(list) {
        const wrap = card(list.length === 1 ? "The last refine" : "Refines you can put back", undefined, list.length > 1 ? String(list.length) : undefined);
        wrap.setAttribute("data-arf-last", "1");
        // The whole card for the only refine, else its own row or fold.
        if (list.length === 1)
            wrap.setAttribute("data-arf-undo-row", undoKey(list[0].chatId, list[0].messageId));
        // The newest is open; the rest are in one fold, each in its own fold named
        // by time and first words.
        const top = buildUndoRow(list[0]);
        if (list.length > 1)
            top.setAttribute("data-arf-undo-row", undoKey(list[0].chatId, list[0].messageId));
        wrap.appendChild(top);
        if (list.length > 1)
            wrap.appendChild(fold("Older refines", (outer) => {
                outer.appendChild(helpNote("The last " + UNDO_PER_CHAT + " refines in a chat are kept here. The oldest goes when a new one comes in."));
                for (let i = 1; i < list.length; i++) {
                    const one = list[i];
                    // As the before and after shows them: without held thinking or
                    // tags.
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
            }));
        // Says what reload and update do to this list.
        const kept = note((cfg.keepPutBack
            ? "This list is kept through a reload and an update."
            : "This list is kept through a reload. An update or a restart clears it. To keep it then too, turn on Keep them through an update on the Guardrails tab.") +
            (cfg.asSwipe ? " The original reply also stays one swipe back in the chat." : ""));
        kept.setAttribute("data-arf-reloadnote", "1");
        wrap.appendChild(kept);
        if (list.length > 1) {
            const all = el("div", "arf-row");
            const clear = button("Dismiss them all", false);
            clear.setAttribute("data-arf-undo-all", "dismiss");
            clear.addEventListener("click", () => {
                leaveThen(onTab("[data-arf-last]"));
                for (const one of list)
                    undoable.delete(undoKey(one.chatId, one.messageId));
                forgetUndo(list);
                if (!undoHere().length)
                    setBadge(null);
                paint();
            });
            all.appendChild(clear);
            wrap.appendChild(all);
        }
        return wrap;
    }
    // ---- what actually changed ----
    // Diffed by word: a character diff is noise and a line diff marks whole
    // paragraphs. Whitespace stays with the word before it.
    function words(t) {
        return String(t == null ? "" : t).match(/\s*\S+\s*|\s+/g) || [];
    }
    // Longest common subsequence of words. Words become numbers, the shared start
    // and end are trimmed, and the table is one block of 16-bit cells. Past
    // DIFF_CELLS paragraphs are matched first and only changed ones diffed by
    // word; past DIFF_MAX both are shown whole.
    const DIFF_MAX = 40000;
    const DIFF_CELLS = 4000000;
    function diffWords(a, b) {
        // A run of spaces alone never matches, so each side numbers them
        // differently.
        const seen = new Map();
        const ids = (list, blank) => list.map((w) => {
            const k = w.trim();
            if (!k)
                return blank;
            let v = seen.get(k);
            if (v == null) {
                v = seen.size;
                seen.set(k, v);
            }
            return v;
        });
        const x = ids(a, -1);
        const y = ids(b, -2);
        const out = [];
        const add = (how, text) => {
            const last = out[out.length - 1];
            // Runs, not one span per word.
            if (last && last.how === how)
                last.text += text;
            else
                out.push({ how: how, text: text });
        };
        const whole = (i0, i1, j0, j1) => {
            for (let i = i0; i < i1; i++)
                add(-1, a[i]);
            for (let j = j0; j < j1; j++)
                add(1, b[j]);
        };
        // The table is built from the end back.
        const table = (i0, i1, j0, j1) => {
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
                }
                else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) {
                    add(-1, a[i0 + i]);
                    i++;
                }
                else {
                    add(1, b[j0 + j]);
                    j++;
                }
            }
            while (i < n)
                add(-1, a[i0 + i++]);
            while (j < m)
                add(1, b[j0 + j++]);
        };
        // A word ending in a blank line closes a paragraph.
        const paraStarts = (list, i0, i1) => {
            const at = [i0];
            for (let i = i0; i < i1 - 1; i++)
                if (/\n\s*\n/.test(list[i]))
                    at.push(i + 1);
            return at;
        };
        const range = (i0, i1, j0, j1, split) => {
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
            if (!n || !m)
                whole(i0, e, j0, f);
            else if (n * m <= DIFF_CELLS)
                table(i0, e, j0, f);
            else if (split)
                paragraphs(i0, e, j0, f);
            else
                whole(i0, e, j0, f);
            for (let k = 0; k < i1 - e; k++)
                add(0, b[f + k]);
        };
        const paragraphs = (i0, i1, j0, j1) => {
            const pa = paraStarts(a, i0, i1);
            const pb = paraStarts(b, j0, j1);
            const keyOf = (list, at, k, end) => list.slice(at[k], k + 1 < at.length ? at[k + 1] : end).filter((v) => v >= 0).join(",");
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
            const startA = (p) => (p < P ? pa[p] : i1);
            const startB = (q) => (q < Q ? pb[q] : j1);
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
                }
                else if (len[(p + 1) * w + q] >= len[p * w + q + 1])
                    p++;
                else
                    q++;
            }
            range(fromA, i1, fromB, j1, false);
        };
        range(0, x.length, 0, y.length, true);
        return out;
    }
    // The source texts of each diff, so the view switch can redraw all of them.
    const diffTexts = new WeakMap();
    // The page and this tab's panel, which Lumiverse detaches while the drawer is
    // shut and later reattaches.
    function diffScopes() {
        const out = [document];
        try {
            const root = tab && tab.root;
            if (root && !root.isConnected)
                out.push(root);
        }
        catch (_) { }
        return out;
    }
    // Rebuilt words need the readability pass again.
    function redrawDiffs() {
        for (const scope of diffScopes()) {
            const all = scope.querySelectorAll("[data-arf-diff]");
            for (let i = 0; i < all.length; i++) {
                const wrap = all[i];
                const texts = diffTexts.get(wrap);
                if (!texts)
                    continue;
                fillDiff(wrap, texts.before, texts.after, texts.held);
                clearInk(wrap);
                sweepReadable(wrap);
            }
        }
    }
    // One column of side by side: before keeps removals, after keeps additions,
    // both keep unchanged text.
    function diffColumn(lab, whole, parts, keep) {
        const col = el("div", "arf-sbs-col");
        col.appendChild(el("div", "arf-sbs-lab", lab));
        const well = el("div", "arf-well arf-scroll");
        well.setAttribute("data-arf-side", keep === -1 ? "before" : "after");
        // Names the column for screen readers.
        well.setAttribute("aria-label", lab);
        if (!parts)
            well.appendChild(el("span", "", whole));
        else
            for (const p of parts) {
                if (p.how === 0)
                    well.appendChild(el("span", "", p.text));
                else if (p.how === keep)
                    well.appendChild(el("span", keep === -1 ? "arf-cut" : "arf-add", p.text));
            }
        col.appendChild(well);
        return col;
    }
    // The text as the chat shows it: strips markup tags (a letter, then letters,
    // digits, "_", ":" or "-", so a lone "<" stays) and another extension's color
    // markup ([color=#hex], escaped font or span tags). Read it in full still
    // shows raw text.
    function forReading(t) {
        return String(t == null ? "" : t)
            .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi, "")
            .replace(/\[color\s*=\s*["']?#[0-9a-f]{3}(?:[0-9a-f]{3})?["']?\]|\[\/color\]/gi, "")
            .replace(/&lt;(?:font\b(?:(?!&gt;)[^<>\n])*?\bcolor(?:(?!&gt;)[^<>\n])*|span\b(?:(?!&gt;)[^<>\n])*?\bstyle\s*=(?:(?!&gt;)[^<>\n])*?\bcolor\s*:(?:(?!&gt;)[^<>\n])*)&gt;|&lt;\/(?:font|span)\s*&gt;/gi, "");
    }
    // Lines matching TRACKER_SHAPES, with range including the line break, and the
    // text to match by.
    function trackerLines(text) {
        const found = [];
        for (const shape of TRACKER_SHAPES) {
            const re = new RegExp(shape.source, shape.flags.indexOf("g") >= 0 ? shape.flags : shape.flags + "g");
            let m;
            while ((m = re.exec(text))) {
                if (!m[0]) {
                    re.lastIndex++;
                    continue;
                }
                // The whole line with its break, so no gap is left.
                let from = m.index;
                while (from > 0 && (text[from - 1] === " " || text[from - 1] === "\t"))
                    from--;
                if (from > 0 && text[from - 1] !== "\n")
                    continue;
                let to = m.index + m[0].length;
                while (to < text.length && (text[to] === " " || text[to] === "\t" || text[to] === "\r"))
                    to++;
                if (to < text.length && text[to] !== "\n")
                    continue;
                if (to < text.length)
                    to++;
                found.push([from, to]);
            }
        }
        found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
        const out = [];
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
    // Tracker lines identical before and after are removed from both, since the
    // model never sees them. Changed ones stay.
    function withoutTrackers(before, after) {
        const a = trackerLines(before);
        const b = trackerLines(after);
        const inA = new Map();
        const inB = new Map();
        for (const x of a)
            inA.set(x.key, (inA.get(x.key) || 0) + 1);
        for (const x of b)
            inB.set(x.key, (inB.get(x.key) || 0) + 1);
        const take = (text, lines, other) => {
            const room = new Map(other);
            let out = "";
            let at = 0;
            let gone = 0;
            for (const x of lines) {
                const n = room.get(x.key) || 0;
                if (!n)
                    continue;
                room.set(x.key, n - 1);
                out += text.slice(at, x.from);
                at = x.to;
                gone++;
            }
            return { text: out + text.slice(at), gone: gone };
        };
        const ta = take(before, a, inB);
        const tb = take(after, b, inA);
        if (!ta.gone)
            return { before: before, after: after, left: false };
        return { before: ta.text, after: tb.text, left: true };
    }
    // Collapse blank lines left by removed lines, on both sides alike so nothing
    // is marked changed.
    function closeGaps(t) {
        return t.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").replace(/\s+$/, "");
    }
    // Leading thinking held back from the refine is left off, only when both
    // start with it.
    function fillDiff(wrap, rawBefore, rawAfter, held = "") {
        wrap.innerHTML = "";
        const off = !!held.trim() && rawBefore.indexOf(held) === 0 && rawAfter.indexOf(held) === 0;
        if (off)
            wrap.appendChild(el("div", "arf-note", "The thinking is left out here. It was not sent to the model and did not change."));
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
        // Too big to diff without a pause, so show both whole.
        const big = a.length + b.length > DIFF_MAX;
        const parts = big ? null : diffWords(a, b);
        if (side) {
            const cols = el("div", "arf-sbs");
            cols.appendChild(diffColumn("Before", before, parts, -1));
            cols.appendChild(diffColumn("After", after, parts, 1));
            wrap.appendChild(cols);
            if (big)
                wrap.appendChild(el("div", "arf-note", "Too long to mark up, so both are shown whole."));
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
        if (!parts.some((p) => p.how !== 0)) {
            well.appendChild(el("span", "", after));
            // Same words, but markup may differ.
            if (rawBefore !== rawAfter)
                wrap.appendChild(el("div", "arf-note", "The words are the same. Only the markup around them changed, such as a color tag."));
            return;
        }
        for (const p of parts)
            well.appendChild(el("span", p.how === -1 ? "arf-cut" : p.how === 1 ? "arf-add" : "", p.text));
    }
    function diffWell(before, after, held) {
        const wrap = el("div", "arf-diff");
        wrap.setAttribute("data-arf-diff", "1");
        fillDiff(wrap, before, after, held || "");
        diffTexts.set(wrap, { before: before, after: after, held: held || "" });
        return wrap;
    }
    function switchLabel() {
        return cfg.sideBySide ? "Read them together" : "Read them side by side";
    }
    // Labelled with what pressing it does.
    function diffSwitch() {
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
                    const one = all[i];
                    one.textContent = switchLabel();
                    one.setAttribute("data-arf-btn", switchLabel());
                }
            }
        });
        return b;
    }
    function changedHead(label) {
        const row = el("div", "arf-between");
        row.appendChild(el("span", "arf-note arf-grow", label));
        row.appendChild(diffSwitch());
        return row;
    }
    // The draft's card. A draft has no message id, so it is not in undoable and
    // has its own record.
    function buildLastDraft(one) {
        const wrap = card("Your draft, refined", "Only while the box still holds it. Type over it and there is nothing to put back.", new Date(one.at).toTimeString().slice(0, 5));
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
        big.addEventListener("click", () => openBig("Both versions", "As you wrote it\n\n" + one.before + "\n\n---\n\nAfter the refine\n\n" + one.after));
        row.appendChild(back);
        row.appendChild(seen);
        row.appendChild(big);
        wrap.appendChild(row);
        return wrap;
    }
    function changesOf(one) {
        const held = String(one.held || "");
        const head = held.trim() && one.before.indexOf(held) === 0 && one.after.indexOf(held) === 0 ? held : "";
        const a = words(one.before.slice(head.length));
        const b = words(one.after.slice(head.length));
        if (a.length + b.length > DIFF_MAX)
            return null;
        const parts = diffWords(a, b);
        const hunkOf = [];
        const list = [];
        let open = false;
        for (const p of parts) {
            if (p.how === 0 && p.text.trim()) {
                open = false;
                hunkOf.push(-1);
                continue;
            }
            // Spaces alone do not split two changes.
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
            if (p.how === -1)
                list[h].cut += p.text;
            else
                list[h].add += p.text;
        }
        const texts = list.map((_, h) => head +
            parts
                .map((p, i) => (p.how === 0 ? p.text : hunkOf[i] === h ? (p.how === -1 ? p.text : "") : p.how === 1 ? p.text : ""))
                .join(""));
        return { list: list, texts: texts };
    }
    // In characters. Longer ones are cut with "..."; Read it in full shows all.
    const CHANGE_SHOWN = 160;
    const CHANGES_SHOWN = 40;
    const clip = (t) => {
        const one = t.replace(/\s+/g, " ").trim();
        return one.length > CHANGE_SHOWN ? one.slice(0, CHANGE_SHOWN).trim() + "..." : one;
    };
    // Pending put-backs by message, so a second press waits.
    const partAsked = new Map();
    // Each change with Put this back. Null with fewer than two, where it equals
    // Put it back.
    function changeFold(one) {
        const found = changesOf(one);
        if (!found || found.list.length < 2)
            return null;
        const f = fold("Put back one change at a time", (body) => {
            body.appendChild(helpNote("Each change can go back on its own. The rest of the refine stays."));
            const shown = Math.min(found.list.length, CHANGES_SHOWN);
            for (let h = 0; h < shown; h++) {
                const c = found.list[h];
                const row = el("div", "arf-change");
                row.setAttribute("data-arf-change", String(h));
                const well = el("div", "arf-well arf-change-text");
                const cut = forReading(c.cut).trim() ? forReading(c.cut) : c.cut;
                const add = forReading(c.add).trim() ? forReading(c.add) : c.add;
                if (cut.trim())
                    well.appendChild(el("span", "arf-cut", clip(cut)));
                if (cut.trim() && add.trim())
                    well.appendChild(el("span", "", " "));
                if (add.trim())
                    well.appendChild(el("span", "arf-add", clip(add)));
                if (!cut.trim() && !add.trim())
                    well.appendChild(el("span", "arf-note", "A change to the spacing."));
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
    function askUndoPart(one, text) {
        const k = undoKey(one.chatId, one.messageId);
        const waiting = partAsked.get(k);
        // Wait for the pending one, since this was computed from text about to
        // change.
        if (waiting && Date.now() - waiting.at < 20000)
            return;
        if (text === one.before) {
            askUndo(one.chatId, one.messageId);
            return;
        }
        const id = newId();
        partAsked.set(k, { chatId: one.chatId, messageId: one.messageId, at: Date.now(), id: id });
        send({ type: "undo_part", requestId: id, chatId: one.chatId, messageId: one.messageId, expect: one.after, text: text });
        whenNoAnswer(() => {
            const still = partAsked.get(k);
            return !!still && still.id === id;
        }, () => {
            partAsked.delete(k);
            log("problem", "the backend did not answer, so that change was not put back");
            toast("Auto Refine's backend did not answer, so that change was not put back. Try again in a moment.", true, "warning");
            paint();
        });
    }
    function buildUndoRow(one) {
        const box = el("div", "arf-col");
        if (one.what) {
            box.appendChild(el("div", "arf-lab", wroteTitle(one.what)));
            const parts = wrotePills(wroteParts(one.what));
            if (parts)
                box.appendChild(parts);
        }
        box.appendChild(changedHead("What changed"));
        box.appendChild(diffWell(one.before, one.after, one.held));
        const parts = changeFold(one);
        if (parts)
            box.appendChild(parts);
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
            if (!undoHere().length)
                setBadge(null);
            paint();
        });
        const big = button("Expand", false);
        big.setAttribute("aria-label", "Read this refine at full size");
        big.setAttribute("data-arf-btn", "Expand");
        big.setAttribute("data-arf-expand-refine", "1");
        big.addEventListener("click", () => {
            openDiffBig("The refine at " + new Date(one.at).toTimeString().slice(0, 5), one.before, one.after, one.held);
        });
        row.appendChild(back);
        row.appendChild(seen);
        row.appendChild(big);
        box.appendChild(row);
        return box;
    }
    // ---- the card that comes up on the page ----
    let popEl = null;
    let popShade = null;
    let popKey = "";
    // Every undo is recorded against its request, since an answer may not name
    // the message.
    const undoAsked = new Map();
    function askUndo(chatId, messageId) {
        const id = newId();
        undoAsked.set(id, { chatId: chatId, messageId: messageId });
        // Bounded, since an answer may never come.
        while (undoAsked.size > 20)
            undoAsked.delete(undoAsked.keys().next().value);
        send({ type: "undo_refine", requestId: id, chatId: chatId, messageId: messageId });
        whenNoAnswer(() => undoAsked.has(id), () => {
            undoAsked.delete(id);
            log("problem", "the backend did not answer, so the reply was not put back");
            toast("Auto Refine's backend did not answer, so the reply was not put back. Try again in a moment.", true, "warning");
            paint();
        });
    }
    // Fades a card or dim off the page unless motion is off or `now`. The timer
    // covers a fade that never ends, as in a background tab.
    function leave(node, now) {
        if (!node)
            return;
        const go = () => {
            try {
                node.remove();
            }
            catch (_) { }
        };
        if (now || noMotion() || !node.classList)
            return go();
        try {
            node.classList.add("arf-leaving");
            node.setAttribute("aria-hidden", "true");
            // Unmarked at once, so nothing finds the leaving card as the open one.
            node.removeAttribute("data-arf-pop");
            node.removeAttribute("data-arf-shade");
            node.addEventListener("animationend", (e) => {
                if (e && e.target === node)
                    go();
            });
            setTimeout(go, 320);
        }
        catch (_) {
            go();
        }
    }
    function dropPopAt(now) {
        leave(popEl, now);
        leave(popShade, now);
        popEl = null;
        popShade = null;
        popKey = "";
    }
    // Takes no arguments, since click listeners pass an event.
    function dropPop() {
        dropPopAt(false);
    }
    disposers.push(() => dropPopAt(true));
    // A busy page can start a transition late, so its fallback timer can fire
    // mid-run. This waits for the run to end and returns true if it waits.
    function waitWhileMoving(node, prop, done) {
        try {
            const runs = node && typeof node.getAnimations === "function" ? node.getAnimations() : [];
            const run = runs.find((a) => a.transitionProperty === prop && a.playState === "running");
            if (!run)
                return false;
            run.finished.then(done, done);
            return true;
        }
        catch (_) {
            return false;
        }
    }
    // The card is pinned at the bottom, so shrinking would jump its top edge;
    // animate the height. settleTick marks the current run, so an older timer
    // cannot reset it mid-travel.
    let settleTick = 0;
    function settleHeight(box, was) {
        try {
            if (!(was > 0) || !box || !box.style || noMotion())
                return;
            const now = cssHeight(box);
            if (!(now > 0) || Math.abs(now - was) < 2)
                return;
            const mine = ++settleTick;
            box.style.height = was + "px";
            box.style.overflow = "hidden";
            // Force a layout between the two so the transition runs.
            void box.offsetWidth;
            box.style.transition = "height var(--lumiverse-transition-fast,180ms) ease-out";
            box.style.height = now + "px";
            const done = (e) => {
                if (e && e.target !== box)
                    return;
                if (mine !== settleTick)
                    return;
                box.style.height = "";
                box.style.overflow = "";
                box.style.transition = "";
                try {
                    box.removeEventListener("transitionend", done);
                }
                catch (_) { }
            };
            box.addEventListener("transitionend", done);
            // Restore the height even if no transition runs.
            setTimeout(() => {
                if (!waitWhileMoving(box, "height", () => done()))
                    done();
            }, 500);
        }
        catch (_) { }
    }
    // Opens a box's space smoothly, then fades its content in. fromHidden opens
    // from nothing; otherwise a closing box reverses from its current height.
    function unfold(node, fromHidden, then, whole = false) {
        together([unfoldSteps(node, fromHidden, then, whole)]);
    }
    // Runs unfoldSteps, foldSteps and moveSteps together so all reads happen
    // before writes, avoiding repeated layout. Each yields the same number of
    // times, reads beside reads.
    function together(runs) {
        let left = runs;
        while (left.length)
            left = left.filter((run) => !run.next().done);
    }
    function* unfoldSteps(node, fromHidden, then, whole = false) {
        // `then` runs once when open, or at once if it does not move.
        let told = false;
        const tell = () => {
            if (told)
                return;
            told = true;
            if (then)
                then();
        };
        try {
            if (!node || !node.style || typeof node.getBoundingClientRect !== "function")
                return tell();
            const fromH = fromHidden ? 0 : cssHeight(node);
            const fromO = fromHidden ? 0 : parseFloat(getComputedStyle(node).opacity) || 0;
            yield;
            node._arfFold = null;
            clearFold(node);
            if (noMotion())
                return tell();
            yield;
            const cs = getComputedStyle(node);
            const tall = cssHeight(node);
            if (!(tall > 0))
                return tell();
            const pads = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"];
            const want = {};
            let edges = 0;
            for (const k of pads) {
                want[k] = cs[k];
                edges += parseFloat(want[k]) || 0;
            }
            // Height as box-sizing reads it: content-box excludes padding and border.
            const goal = cs.boxSizing === "border-box" ? tall : Math.max(0, tall - edges);
            // Read now, since cs is live and would return the value set below.
            const margin = cs.marginBottom;
            const marginTop = cs.marginTop;
            let gap = 0;
            try {
                const owner = node.parentElement;
                const how = owner ? getComputedStyle(owner) : null;
                if (how)
                    gap = parseFloat(how.rowGap || how.gap || "0") || 0;
            }
            catch (_) { }
            yield;
            holdOwnStyle(node);
            node.style.transition = "none";
            node.style.overflow = "hidden";
            // In a scrolling box a flex item with hidden overflow may be shrunk to
            // nothing, hiding the animation.
            node.style.flexShrink = "0";
            // A button's min-height would hold it at full size.
            node.style.minHeight = "0px";
            node.setAttribute("data-arf-folding", "1");
            node.style.height = fromH + "px";
            node.style.opacity = String(fromO);
            if (fromHidden) {
                // The gap below, padding and border open with it.
                node.style.marginBottom = gap > 0 ? -gap + "px" : "0px";
                // The top margin opens with it too.
                node.style.marginTop = "0px";
                for (const k of pads)
                    node.style[k] = "0px";
                node.style.transform = "translateY(-4px)";
            }
            // Ease-out over 300ms; content fades in over the last three quarters.
            const moves = [["height", fromH, goal]];
            if (fromHidden) {
                moves.push(["marginBottom", gap > 0 ? -gap : 0, parseFloat(margin) || 0]);
                moves.push(["marginTop", 0, parseFloat(marginTop) || 0]);
                for (const k of pads)
                    moves.push([k, 0, parseFloat(want[k]) || 0]);
            }
            const token = {};
            node._arfUnfold = token;
            yield* moveSteps(node, moves, [fromO, 1, fromHidden ? -4 : 0, 0, 0.25], 300, [0, 0, 0.58, 1], () => {
                tell();
                // A newer close owns the styles.
                if (node._arfUnfold !== token)
                    return;
                node._arfUnfold = null;
                // Release the fixed height so a growing block can grow.
                clearFold(node);
            }, whole);
        }
        catch (_) {
            tell();
        }
    }
    // stepFold moves a box one frame at a time, at most FOLD_FRAME_MS a frame,
    // since a CSS transition can jump to the end on a busy page. seenRoom gives
    // how much of the part can be seen, in CSS pixels, so only that much is
    // moved. Null when the scroll box has no height.
    function seenRoom(node) {
        let sc = node.parentElement;
        while (sc && sc !== document.body && sc !== document.documentElement) {
            const o = getComputedStyle(sc).overflowY;
            if (o === "auto" || o === "scroll")
                break;
            sc = sc.parentElement;
        }
        const top = node.getBoundingClientRect().top;
        if (!sc || sc === document.body || sc === document.documentElement) {
            const page = document.scrollingElement || document.documentElement;
            const pr = document.documentElement.getBoundingClientRect();
            const pz = document.documentElement.offsetHeight > 0 ? pr.height / document.documentElement.offsetHeight || 1 : 1;
            return { room: Math.max(0, (window.innerHeight - top) / pz), below: Math.max(0, page.scrollHeight - page.scrollTop - page.clientHeight), box: page };
        }
        if (!(sc.offsetHeight > 0))
            return null;
        const r = sc.getBoundingClientRect();
        const z = r.height / sc.offsetHeight || 1;
        let grow = 0;
        for (let n = sc; n && n !== document.body; n = n.parentElement) {
            const mh = getComputedStyle(n).maxHeight;
            if (/px$/.test(mh)) {
                grow = Math.max(0, parseFloat(mh) - n.offsetHeight);
                break;
            }
        }
        const bottom = Math.min(r.bottom + grow * z, window.innerHeight);
        const room = Math.max(0, (bottom - top) / z);
        const below = Math.max(0, sc.scrollHeight - sc.scrollTop - sc.clientHeight);
        return { room, below, box: sc };
    }
    // Move slightly more than what is visible, so the jump is never seen.
    const SEEN_SPARE = 24;
    // Heights moving now, so a part can count room that one above gives up or
    // takes.
    const moving = new Set();
    const FOLD_FRAME_MS = 34;
    function curveAt(c, x) {
        if (x <= 0)
            return 0;
        if (x >= 1)
            return 1;
        const [x1, y1, x2, y2] = c;
        const at = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
        let lo = 0, hi = 1, t = x;
        for (let i = 0; i < 24; i++) {
            t = (lo + hi) / 2;
            if (at(x1, x2, t) < x)
                lo = t;
            else
                hi = t;
        }
        return at(y1, y2, t);
    }
    function stepFold(node, moves, fade, ms, curve, done, whole = false) {
        together([moveSteps(node, moves, fade, ms, curve, done, whole)]);
    }
    function* moveSteps(node, moves, fade, ms, curve, done, whole = false) {
        const token = {};
        node._arfStep = token;
        const [fromO, toO, fromY, toY, lead] = fade;
        // Only the visible part moves: opening stops at the visible edge and snaps
        // to full at the end; closing removes what is below sight first.
        const tall = moves.find((m) => m[0] === "height");
        yield;
        let scroller = null;
        // For an opening capped to what is visible: its full height and its box's
        // scroll.
        let capped = null;
        if (tall && !whole) {
            try {
                const seen = seenRoom(node);
                if (seen) {
                    scroller = seen.box;
                    const top = node.getBoundingClientRect().top;
                    for (const m of moving) {
                        // Taken over by another move or gone from the page.
                        if (m.node._arfStep !== m.token || !m.node.isConnected) {
                            moving.delete(m);
                            continue;
                        }
                        if (m.node === node || m.node.contains(node) || node.contains(m.node))
                            continue;
                        if (m.node.getBoundingClientRect().top < top)
                            seen.room += m.from - m.to;
                    }
                    // Only parts mostly out of sight; short ones move whole.
                    const edge = seen.room + SEEN_SPARE;
                    const travel = Math.abs(tall[2] - tall[1]);
                    if (edge < travel / 2) {
                        if (tall[2] > tall[1]) {
                            capped = { full: tall[2], at: seen.box.scrollTop };
                            tall[2] = Math.max(tall[1], edge);
                        }
                        else
                            tall[1] -= Math.max(0, Math.min(tall[1] - Math.max(tall[2], edge), seen.below));
                    }
                }
            }
            catch (_) { }
        }
        // A part closing near the end of its scroll box shortens the box past the
        // scroll position, so scroll is driven with the height. It stops if the
        // reader scrolls.
        let drive = null;
        const put = (k) => {
            const e = curveAt(curve, k);
            if (drive && Math.abs(scroller.scrollTop - drive.last) > 2)
                drive = null;
            // If the box scrolled while opening (such as a phone browser anchoring),
            // the cap is wrong, so animate on to full height.
            if (capped && tall && e < 1 && Math.abs(scroller.scrollTop - capped.at) > 1) {
                const now = tall[1] + (tall[2] - tall[1]) * e;
                tall[1] = (now - capped.full * e) / (1 - e);
                tall[2] = capped.full;
                if (mine)
                    mine.to = capped.full;
                capped = null;
            }
            for (const [name, a, b] of moves)
                node.style[name] = a + (b - a) * e + "px";
            if (drive) {
                scroller.scrollTop = drive.from + (drive.to - drive.from) * e;
                drive.last = scroller.scrollTop;
            }
            const q = lead > 0 ? Math.max(0, (e - lead) / (1 - lead)) : e;
            node.style.opacity = String(fromO + (toO - fromO) * q);
            node.style.transform = "translateY(" + (fromY + (toY - fromY) * q) + "px)";
        };
        const mine = tall ? { node: node, from: tall[1], to: tall[2], token: token } : null;
        if (mine)
            moving.add(mine);
        yield;
        let spent = 0;
        let last = 0;
        let frames = 0;
        let ended = false;
        const end = () => {
            if (ended || node._arfStep !== token)
                return;
            ended = true;
            node._arfStep = null;
            if (mine)
                moving.delete(mine);
            put(1);
            done();
        };
        const step = (now) => {
            try {
                if (ended || node._arfStep !== token)
                    return;
                frames++;
                if (last)
                    spent += Math.min(FOLD_FRAME_MS, Math.max(0, now - last));
                last = now;
                if (!node.isConnected)
                    return end();
                // Draw the end frame before releasing, to avoid a last-pixel step.
                if (spent >= ms) {
                    put(1);
                    requestAnimationFrame(end);
                    return;
                }
                put(spent / ms);
                requestAnimationFrame(step);
            }
            catch (_) {
                end();
            }
        };
        put(0);
        yield;
        if (tall && tall[2] < tall[1]) {
            try {
                if (!scroller) {
                    const seen = seenRoom(node);
                    scroller = seen && seen.box;
                }
                if (scroller) {
                    let shrink = 0;
                    for (const [, a, b] of moves)
                        shrink += Math.max(0, a - b);
                    const at = scroller.scrollTop;
                    const to = Math.max(0, Math.min(at, scroller.scrollHeight - scroller.clientHeight - shrink));
                    if (to < at - 1)
                        drive = { from: at, to: to, last: at };
                }
            }
            catch (_) { }
        }
        requestAnimationFrame(step);
        // No frame for a long while means a page that does not draw.
        let seen = -1;
        const watch = () => {
            if (ended || node._arfStep !== token)
                return;
            if (frames === seen || (typeof document !== "undefined" && document.hidden))
                return end();
            seen = frames;
            setTimeout(watch, 1500);
        };
        setTimeout(watch, 1500);
    }
    // Height in CSS pixels: getBoundingClientRect returns screen pixels, which UI
    // Scale zoom changes.
    function cssHeight(node) {
        const r = node.getBoundingClientRect();
        return r.height / zoomOf(node, r);
    }
    const FOLD_STYLES = ["height", "opacity", "overflow", "transition", "marginBottom", "marginTop", "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth", "transform", "flexShrink", "minHeight"];
    // A box's own inline styles are saved before a fold or open overwrites them,
    // and restored after.
    function holdOwnStyle(node) {
        try {
            if (node._ownStyle)
                return;
            const own = {};
            for (const k of FOLD_STYLES)
                own[k] = node.style[k] || "";
            node._ownStyle = own;
        }
        catch (_) { }
    }
    // Removes everything a fold or open set and restores the box's own styles.
    // Also used to drop one early. No-op when none is running.
    function clearFold(node) {
        try {
            node._arfStep = null;
            const own = node._ownStyle;
            if (own)
                for (const k of FOLD_STYLES)
                    node.style[k] = own[k] || "";
            node._ownStyle = null;
            if (node.removeAttribute)
                node.removeAttribute("data-arf-folding");
        }
        catch (_) { }
    }
    // Removes things with a fade, slide and closing space; at once with Reduce
    // motion. done runs once, after all have gone. The caller acts at once; only
    // drawing waits, and paints queue until the last leave ends unless paintNow
    // is needed.
    function leaveThen(nodes, done) {
        const list = (Array.isArray(nodes) ? nodes : [nodes]).filter((n) => n && n.isConnected);
        if (!list.length) {
            if (done)
                done();
            return;
        }
        let left = list.length;
        const gen = leaveGen;
        leaving++;
        together(list.map((n) => foldSteps(n, () => {
            // Hidden until redraw, since the fold restores size two frames before
            // it.
            n.hidden = true;
            left--;
            if (left > 0)
                return;
            if (done)
                done();
            // paintNow has already drawn.
            if (gen !== leaveGen)
                return;
            leaving--;
            paintOwedSoon();
        })));
    }
    // What replaces cleared content, such as an empty Log's first line; it opens
    // on the redraw.
    let comesIn = "";
    function opensIn(node, part) {
        if (comesIn !== part)
            return node;
        comesIn = "";
        if (node.hidden || noMotion())
            return node;
        node.hidden = true;
        requestAnimationFrame(() => {
            node.hidden = false;
            if (node.isConnected)
                unfold(node, true);
        });
        return node;
    }
    // Run the held paint two frames after the last move, or a slow rebuild
    // freezes rows partly open.
    function paintOwedSoon() {
        if (leaving > 0 || !paintOwed)
            return;
        const gen = leaveGen;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (tornDown || gen !== leaveGen || leaving > 0 || !paintOwed)
                return;
            paintOwed = false;
            paint();
        }));
    }
    // Forces a paint that cannot wait for a leave, cutting leaves short.
    // holdPaint holds rebuilds while a row opens or closes, since a rebuild would
    // finish the move in one frame. It returns the release; a move that never
    // ends releases after 3s.
    function holdPaint() {
        leaving++;
        const gen = leaveGen;
        let freed = false;
        const free = () => {
            if (freed)
                return;
            freed = true;
            clearTimeout(cap);
            // paintNow has already drawn.
            if (gen !== leaveGen)
                return;
            leaving--;
            paintOwedSoon();
        };
        const cap = setTimeout(free, 3000);
        return free;
    }
    function paintNow(was) {
        if (leaving > 0) {
            leaveGen++;
            leaving = 0;
            paintOwed = false;
        }
        paint(was);
    }
    const onTab = (sel) => tab && tab.root ? tab.root.querySelector(sel) : null;
    const allOnTab = (sel) => tab && tab.root ? Array.from(tab.root.querySelectorAll(sel)) : [];
    // cut runs instead of done when an open takes over.
    function foldAway(node, done, cut) {
        together([foldSteps(node, done, cut)]);
    }
    function* foldSteps(node, done, cut) {
        let ran = false;
        const token = {};
        node._arfFold = token;
        const finish = () => {
            if (ran)
                return;
            ran = true;
            // A later open owns the styles.
            if (node._arfFold !== token) {
                if (cut)
                    cut();
                return;
            }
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
            // The parent's gap below cannot shrink, so cancel it with a negative
            // margin.
            let gap = 0;
            try {
                const owner = node.parentElement;
                const how = owner ? getComputedStyle(owner) : null;
                if (how)
                    gap = parseFloat(how.rowGap || how.gap || "0") || 0;
            }
            catch (_) { }
            // Close from wherever a running open stopped.
            node._arfUnfold = null;
            const cs = getComputedStyle(node);
            const was = cs.opacity;
            const sides = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"];
            const how = {};
            for (const k of sides.concat("marginTop", "marginBottom"))
                how[k] = parseFloat(cs[k]) || 0;
            // As box-sizing reads it: content-box excludes padding and border, which
            // come off first.
            const edges = cs.boxSizing === "border-box" ? 0 : sides.reduce((sum, k) => sum + how[k], 0);
            // Matches the three yields of an opening box.
            yield;
            yield;
            yield;
            holdOwnStyle(node);
            node.style.transition = "none";
            node.style.flexShrink = "0";
            node.style.height = Math.max(0, tall - edges) + "px";
            // A button's min-height would hold it at full size.
            node.style.minHeight = "0px";
            node.setAttribute("data-arf-folding", "1");
            node.style.overflow = "hidden";
            node.style.opacity = was;
            // Ease-out only: ease-in holds still then jumps on a phone. Content fades
            // and slides up as the space closes, so no empty gap remains. Margins,
            // padding, border and the parent's gap close too, or the last pixels go
            // at once.
            const moves = [
                ["height", Math.max(0, tall - edges), 0],
                ["marginBottom", how.marginBottom, gap > 0 ? -gap : 0],
                ["marginTop", how.marginTop, 0],
            ];
            for (const k of sides)
                moves.push([k, how[k], 0]);
            yield* moveSteps(node, moves, [parseFloat(was) || 0, 0, 0, -4, 0], 220, [0, 0, 0.58, 1], finish);
        }
        catch (_) {
            finish();
        }
    }
    // Destructive actions ask first in the host's dialog; without one, the button
    // arms itself per button and lapses.
    // hostConfirm returns true or false, or null with no dialog. A dialog locks
    // page scroll and resets it to zero, so where the page itself scrolls
    // (phones) the question is asked in the panel. pageScrolls tests that
    // directly.
    function pageScrolls() {
        try {
            const page = document.scrollingElement || document.documentElement;
            return !!page && page.scrollHeight > page.clientHeight + 4;
        }
        catch (_) {
            return false;
        }
    }
    const ASK_NOTE = { danger: "error", warning: "warning", default: "info" };
    async function askHost(spec) {
        if (!(ctx && ctx.ui && typeof ctx.ui.showConfirm === "function"))
            return null;
        // Where the dialog would lose the reader's scroll, ask in the panel.
        if (pageScrolls())
            return null;
        const held = scrollers(tab && tab.root);
        let answer;
        try {
            answer = await ctx.ui.showConfirm({
                title: spec.title,
                message: spec.message,
                variant: spec.variant,
                confirmLabel: spec.confirmLabel,
            });
        }
        catch (_) {
            return null;
        }
        // Restore scroll now and over two frames, since the dialog's scroll lock
        // can outlast its answer. They stop once the panel is rebuilt, which
        // computes its own position.
        const before = paints;
        putBack(held);
        try {
            requestAnimationFrame(() => {
                if (paints !== before)
                    return;
                putBack(held);
                requestAnimationFrame(() => {
                    if (paints !== before)
                        return;
                    putBack(held);
                });
            });
        }
        catch (_) { }
        return !!(answer && answer.confirmed);
    }
    const ARM_MS = 4000;
    const armedFor = new Map();
    disposers.push(() => {
        armedFor.forEach((t) => {
            try {
                clearTimeout(t);
            }
            catch (_) { }
        });
        armedFor.clear();
    });
    // The press is already answered, so catch and report throws.
    function doConfirmed(go) {
        try {
            go();
        }
        catch (e) {
            log("problem", "that did not work: " + ((e && e.message) || String(e)));
            toast("That did not work. The Log says why.", true, "warning");
        }
    }
    async function askFirst(key, spec, armSays, go) {
        const root = tab && tab.root;
        const pressed = globalThis.event && globalThis.event.target;
        const from = root && pressed && root.contains(pressed) ? markOf(root, markedAt(root, pressed)) : null;
        const said = await askHost(spec);
        if (said !== null) {
            if (!said)
                return;
            askedFrom = from;
            doConfirmed(go);
            askedFrom = null;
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
        armedFor.set(key, setTimeout(() => armedFor.delete(key), ARM_MS));
    }
    function showPop(one, quiet) {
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
    // Labels for the parts that changed the text, or null.
    function wrotePills(parts) {
        if (!parts || !parts.length)
            return null;
        const row = el("div", "arf-parts");
        row.setAttribute("data-arf-parts", parts.join(","));
        for (const p of parts)
            row.appendChild(el("span", "arf-pill", p));
        return row;
    }
    // The card for the input box draft. Put back writes the old text into the
    // box, since the backend holds no draft.
    function showDraftPop(before, after) {
        showCard({
            key: "draft:" + Date.now(),
            title: "Your draft, refined",
            parts: ["Prompt"],
            before: before,
            after: after,
            // The widget's put-back, so the button's arrow comes off too.
            back: putDraftBack,
        });
    }
    // For a box that changed meanwhile. Nothing is written unless it is asked for.
    function offerDraft(before, after) {
        showCard({
            key: "draft:" + Date.now(),
            title: "Your refined draft",
            parts: ["Prompt"],
            before: before,
            after: after,
            always: true,
            first: {
                label: "Put it in the box",
                mark: "data-arf-draft-use",
                act: () => {
                    const box = composer();
                    const had = box ? String(box.value == null ? "" : box.value) : "";
                    if (!box || !setComposer(box, after)) {
                        toast("Could not write to the input box.", true, "error");
                        return;
                    }
                    lastDraft = { before: had, after: after, at: Date.now(), node: box };
                    watchDraft(box);
                    log("answer", "put the refined draft in the input box", true);
                    paintFloat();
                    paint();
                },
            },
            second: { label: "Leave it", mark: "data-arf-draft-leave", act: () => { } },
        });
    }
    // Set while Pick it for me waits for a press. Cards wait in heldCard, since
    // their dim would take that press.
    let pickingNow = false;
    let heldCard = null;
    function showCard(spec) {
        if (!cfg.popup && !spec.always)
            return;
        if (pickingNow) {
            heldCard = spec;
            return;
        }
        try {
            if (typeof document === "undefined" || !document.body)
                return;
            const key = spec.key;
            // The same refine is one card. The working card is always replaced.
            if (popEl && popKey === key)
                return;
            // Fill the open card in place, since swapping elements of different
            // heights looks like a second card.
            const held = popEl;
            if (!held)
                dropPop();
            popKey = key;
            if (!held) {
                const shade = document.createElement("div");
                shade.className = "arf-shade";
                shade.setAttribute("data-arf-shade", "1");
                shade.addEventListener("click", dropPop);
                document.body.appendChild(shade);
                popShade = shade;
            }
            const box = held || document.createElement("div");
            const wasTall = held ? cssHeight(held) : 0;
            if (held)
                box.innerHTML = "";
            box.className = "arf-pop arf";
            box.setAttribute("data-arf-pop", "1");
            box.setAttribute("data-arf-glass", "");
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
            if (parts)
                box.appendChild(parts);
            const body = el("div", "arf-pop-body");
            body.appendChild(changedHead("What changed"));
            body.appendChild(diffWell(spec.before, spec.after, spec.held));
            const one = spec.undo ? changeFold(spec.undo) : null;
            if (one)
                body.appendChild(one);
            // This replaces the working card, so say the notes are kept.
            if (keptNotes)
                body.appendChild(helpNote("Its notes are on the Log tab under What the model said outside the rewrite."));
            box.appendChild(body);
            const row = el("div", "arf-row arf-pop-row");
            // Keep it only closes the card; the refine stays in the Log and can still
            // be put back.
            const first = spec.first || { label: "Keep it", mark: "data-arf-pop-keep", act: () => { } };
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
            if (!held)
                document.body.appendChild(box);
            else
                settleHeight(box, wasTall);
            popEl = box;
            // Restart the glow: reading layout between removing and adding the class
            // retriggers it.
            if (!noMotion() && !spec.quiet) {
                box.classList.remove("arf-glow");
                void box.offsetWidth;
                box.classList.add("arf-glow");
            }
            // Painted a frame later, when it has a background to measure against.
            try {
                requestAnimationFrame(() => {
                    setScheme(box);
                    sweepReadable(box);
                });
            }
            catch (_) { }
        }
        catch (_) {
            // If the host will not take an element, the refine is still in the Log.
            popEl = null;
            popKey = "";
        }
    }
    // No switch keeps a list of its dependents. Every row is built, hidden when
    // off, and re-read on any switch.
    function optionShows(needs) {
        if (typeof needs.test === "function")
            return needs.test(cfg);
        const held = cfg[needs.key];
        const is = needs.is;
        return is === undefined ? !!held : Array.isArray(is) ? is.indexOf(held) >= 0 : held === is;
    }
    // A row also waits on whatever its parent row waits on.
    function fieldShows(f, depth) {
        if (f.also && !optionShows(f.also))
            return false;
        if (f.when && !f.when(cfg))
            return false;
        if (!f.needs)
            return true;
        if (!optionShows(f.needs))
            return false;
        const parent = FIELD_BY_KEY[f.needs.key];
        return !parent || (depth || 0) > 8 || fieldShows(parent, (depth || 0) + 1);
    }
    function fieldRow(f) {
        // Visibility is decided here so no row skips its condition. Built either
        // way and hidden, so it can appear without a rebuild.
        const wrap = el("div", "arf-col" + (f.under ? " arf-under" : ""));
        wrap.setAttribute("data-arf-row", f.key);
        // Each row carries its own visibility test, read in one pass.
        wrap._arfField = f;
        wrap._arfShows = () => fieldShows(f);
        wrap.hidden = !fieldShows(f);
        if (f.type === "bool") {
            // Only the switch flips, so a stray tap on the words changes nothing. The
            // words name it through aria-labelledby, since a label would be
            // pressable.
            const row = el("div", "arf-between");
            const left = el("div", "arf-labrow arf-grow");
            const id = nextId();
            const lab = document.createElement("span");
            lab.className = "arf-lab";
            lab.id = id + "-name";
            lab.textContent = f.label;
            left.appendChild(lab);
            const q = hintButton(f.hint, f.label);
            if (q)
                left.appendChild(q);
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
                // A setting with a row in two cards.
                for (const twin of Array.from(tab.root.querySelectorAll('[data-arf-field="' + f.key + '"]')))
                    twin.checked = box.checked;
                // Or the description would stay with its "?" gone.
                if (f.key === "showHelp" && !box.checked)
                    hideHint();
                // Turned on with no block for it: pop-up now and a Log line for later,
                // regardless of the pop-up setting.
                if (f.key === "wornOn" && box.checked && noWornBlock()) {
                    const why = "No block in your prompt has {{overused}} in it, so there is nowhere to put " +
                        "the worn phrases. Add one under Prompt, or load one of the built-in prompts.";
                    toast(why, true, "warning");
                    log("problem", "worn phrases are on, but " + why.charAt(0).toLowerCase() + why.slice(1));
                }
                reveal();
                settle();
            });
            row.appendChild(box);
            wrap.appendChild(row);
        }
        else if (f.type === "text") {
            wrap.appendChild(labelRow(f));
            const box = document.createElement("input");
            box.type = "text";
            box.setAttribute("data-arf-field", f.key);
            box.setAttribute("aria-label", f.label);
            box.className = "arf-field arf-mono";
            // Off, since a phone's autocorrect would break a selector.
            box.setAttribute("autocapitalize", "off");
            box.setAttribute("autocorrect", "off");
            box.setAttribute("autocomplete", "off");
            box.setAttribute("spellcheck", "false");
            const example = typeof f.placeholder === "function" ? f.placeholder(cfg) : f.placeholder;
            if (example)
                box.placeholder = example;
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
        }
        else if (f.type === "lines") {
            const lab = labelRow(f);
            wrap.appendChild(lab);
            const ta = document.createElement("textarea");
            ta.setAttribute("data-arf-field", f.key);
            ta.setAttribute("aria-label", f.label);
            ta.className = "arf-field arf-mono";
            ta.rows = f.rows || 3;
            const example = typeof f.placeholder === "function" ? f.placeholder(cfg) : f.placeholder;
            if (example)
                ta.placeholder = example;
            // A list setting is stored as a list, one line per entry, as the backend
            // and account copy expect.
            const isList = Array.isArray(CONFIG[f.key]);
            const shown = cfg[f.key];
            ta.value = isList && Array.isArray(shown) ? shown.join("\n") : String(shown == null ? "" : shown);
            const take = () => (isList ? linesOf(ta.value) : ta.value);
            // Names any pass that will not run and why.
            const said = f.key === "passNames" || f.key === "passNamesYours" ? el("div", "arf-note") : null;
            const sayPasses = (moving) => {
                if (!said)
                    return;
                const text = passTrouble(take(), f.key === "passNamesYours");
                const was = said.style.display !== "none";
                if (text)
                    said.textContent = text;
                if (text && !was) {
                    said.style.display = "";
                    if (moving)
                        unfold(said, true);
                }
                else if (!text && was) {
                    if (moving)
                        foldAway(said, () => (said.style.display = "none"));
                    else
                        said.style.display = "none";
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
            lab.appendChild(expandButton(f.label, ta));
            wrap.appendChild(ta);
            if (said) {
                said.setAttribute("data-arf-passnote", f.key);
                said.style.display = "none";
                wrap.appendChild(said);
                sayPasses(false);
            }
        }
        else if (f.type === "pick") {
            wrap.appendChild(labelRow(f));
            const sel = document.createElement("select");
            sel.setAttribute("data-arf-field", f.key);
            sel.setAttribute("aria-label", f.label);
            sel.className = "arf-field";
            const opts = f.key === "connectionId" || f.key === "backupConnection"
                ? [
                    {
                        value: "",
                        // The only connection is named here, not listed again.
                        label: "The model I am chatting with" +
                            (connections.length === 1
                                ? " (" + (connections[0].name || connections[0].model || connections[0].provider) + ")"
                                : ""),
                        group: "",
                    },
                ]
                    .concat(connections
                    .filter((c) => !(connections.length === 1 && String(cfg[f.key]) !== c.id))
                    .map((c) => ({
                    value: c.id,
                    label: (c.name || c.provider || "Connection") +
                        (c.model ? " (" + c.model + ")" : "") +
                        (c.isDefault ? " - default" : ""),
                    // Grouped by provider.
                    group: String(c.provider || "Other"),
                })))
                    // A missing connection stays listed, or the select shows nothing
                    // while the backend keeps getting the missing id.
                    .concat(lostConnection(f.key)
                    ? [
                        {
                            value: String(cfg[f.key]),
                            label: "A connection that is gone",
                            group: "Not on this account",
                        },
                    ]
                    : [])
                : f.key === "judgeConnection"
                    ? [
                        {
                            value: "",
                            label: "Your default Decision connection" + ((d) => (d ? " (" + (d.name || d.model) + ")" : ""))(decisions.list.find((c) => c.isDefault)),
                            group: "",
                        },
                    ]
                        .concat(decisions.list
                        // Left out when the only connection is the default, unless
                        // picked.
                        .filter((c) => !(decisions.list.length === 1 && c.isDefault && String(cfg.judgeConnection) !== c.id))
                        .map((c) => ({
                        value: c.id,
                        label: (c.name || c.provider || "Decision connection") + (c.model ? " (" + c.model + ")" : "") + (c.isDefault ? " - default" : ""),
                        // Grouped by provider.
                        group: String(c.provider || "Other"),
                    })))
                        // Kept listed, like a lost chat connection.
                        .concat(lostDecision() ? [{ value: String(cfg.judgeConnection), label: "A Decision connection that is gone", group: "" }] : [])
                    : (f.options || []).map((o) => ({ value: o.value, label: o.label, group: "", needs: o.needs }));
            const fill = () => {
                sel.textContent = "";
                const shown = opts.filter((o) => !o.needs || optionShows(o.needs));
                // Headings only when there is more than one.
                const heads = [];
                for (const o of shown)
                    if (o.group && heads.indexOf(o.group) < 0)
                        heads.push(o.group);
                const grouped = heads.length > 1;
                const boxes = {};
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
                // A held choice the host does not offer shows as the default, which the
                // backend sends; the setting is kept.
                const offered = shown.some((o) => o.value === held) || !opts.some((o) => o.value === held);
                sel.value = offered ? held : String(CONFIG[f.key]);
            };
            fill();
            if (opts.some((o) => o.needs)) {
                sel.setAttribute("data-arf-opts", "1");
                sel._arfFill = fill;
            }
            sel.addEventListener("change", () => {
                cfg[f.key] = sel.value;
                persist(true);
                // These change other rows' labels, so redraw the card, keeping rows as
                // they were so they animate.
                if (f.key === "judgeConnection" || f.key === "refineSide") {
                    paint(rowsShowing());
                    return;
                }
                reveal();
                settle();
            });
            wrap.appendChild(selectBox(sel));
        }
        else {
            wrap.appendChild(labelRow(f));
            const num = document.createElement("input");
            num.type = "number";
            // Without step "any" the browser allows only whole numbers and a keypad
            // with no decimal point.
            num.step = f.int ? "1" : "any";
            num.inputMode = f.int ? "numeric" : "decimal";
            if (f.min != null)
                num.min = String(f.min);
            if (f.max != null)
                num.max = String(f.max);
            num.value = String(cfg[f.key]);
            num.setAttribute("data-arf-field", f.key);
            num.setAttribute("aria-label", f.label);
            num.className = "arf-field";
            // Extract the number from a pasted price such as $0.075/M, which a number
            // box rejects.
            num.addEventListener("paste", (e) => {
                const raw = e && e.clipboardData && e.clipboardData.getData("text");
                if (!raw)
                    return;
                const found = String(raw).replace(/,/g, "").match(/-?\d*\.?\d+/);
                if (!found)
                    return;
                e.preventDefault();
                num.value = found[0];
                num.dispatchEvent(new Event("change", { bubbles: true }));
            });
            num.addEventListener("change", () => {
                let v = Number(num.value);
                if (f.int)
                    v = Math.round(v);
                if (!Number.isFinite(v))
                    v = Number(CONFIG[f.key]);
                if (f.min != null)
                    v = Math.max(f.min, v);
                if (f.max != null)
                    v = Math.min(f.max, v);
                cfg[f.key] = v;
                num.value = String(v);
                persist(true);
                if (f.key === "boxSolid")
                    showBoxSolid(v);
                reveal();
            });
            // Previewed as typed, as in Auto Retry, and saved on leaving the box.
            if (f.key === "boxSolid")
                num.addEventListener("input", () => {
                    if (String(num.value).trim() !== "")
                        showBoxSolid(num.value);
                });
            wrap.appendChild(num);
        }
        // Stored on the row so search (shownText) can find the description.
        if (f.hint)
            wrap._arfHint = f.hint;
        return wrap;
    }
    // ---- Prompt ----
    // The stored blocks, else the default, with the two locked blocks restored if
    // a hand-edited file lost them. Nothing else is forced back; a missing
    // {{message}} warns and refuses to refine.
    function blockList(which) {
        const key = which || editing;
        const raw = Array.isArray(cfg[key]) ? cfg[key] : [];
        const list = raw
            .filter((b) => b && typeof b === "object" && b.id)
            .map((b) => ({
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
    function setBlocks(list, repaint) {
        cfg[editing] = list;
        persist(true);
        if (repaint !== false)
            paint();
    }
    const blockLabel = (b) => String(b.name || "").trim() || "Untitled block";
    // Folded blocks, keyed by list, preset and block id, since lists and copied
    // presets share ids. A line break separates scope and id, as a preset name
    // cannot hold one.
    const FOLDS_MAX = 400;
    const foldScope = (which, preset) => which + (preset ? "@" + preset : "") + "\n";
    const shutKey = (b) => foldScope(editingYours() ? "userBlocks" : "blocks", currentPick()) + String(b.id);
    const shutList = () => (Array.isArray(cfg.blocksShut) ? cfg.blocksShut : []);
    const isShut = (b) => shutList().indexOf(shutKey(b)) >= 0;
    function setShut(b, shut) {
        const k = shutKey(b);
        const next = shutList().filter((x) => x !== k);
        if (shut)
            next.push(k);
        cfg.blocksShut = next.slice(-FOLDS_MAX);
        persist();
        syncFoldAll();
    }
    // Moves a preset's folds to a new name on copy or rename; with none they are
    // dropped.
    function carryFolds(from, to, keep) {
        const heads = ["blocks", "userBlocks"].map((w) => ({
            from: foldScope(w, from),
            to: to === null ? null : foldScope(w, to),
        }));
        const out = [];
        for (const k of shutList()) {
            const h = heads.find((x) => k.indexOf(x.from) === 0);
            if (!h || keep)
                out.push(k);
            if (h && h.to !== null)
                out.push(h.to + k.slice(h.from.length));
        }
        cfg.blocksShut = out.filter((k, i) => out.indexOf(k) === i).slice(-FOLDS_MAX);
        persist();
    }
    // Blocks folded by their own caret do not rebuild, so sync the bar.
    function syncFoldAll(bar) {
        const at = bar || document.querySelector("[data-arf-foldbar]");
        if (!at)
            return;
        const list = blockList();
        const shut = list.filter((b) => isShut(b)).length;
        const anyOpen = shut < list.length;
        const btn = at.querySelector("[data-arf-foldall]");
        const count = at.querySelector("[data-arf-foldcount]");
        if (btn) {
            btn.textContent = (anyOpen ? CARET_SHUT : CARET_OPEN) + " " + (anyOpen ? "Fold all" : "Open all");
            btn.setAttribute("aria-label", anyOpen ? "Fold every block" : "Open every block");
        }
        if (count) {
            count.firstElementChild.textContent = list.length + (list.length === 1 ? " block" : " blocks");
            sayFolded(count.lastElementChild, shut ? ", " + shut + " folded" : "");
        }
    }
    // The folded count, fading in and out.
    function sayFolded(node, words) {
        // On its way out it still holds the old words.
        const was = node.dataset.says || "";
        if (was === words)
            return;
        node.dataset.says = words;
        const now = node.textContent ? parseFloat(node.style.opacity || "1") : 0;
        clearFold(node);
        if (words)
            node.textContent = words;
        if (noMotion() || !node.isConnected) {
            node.textContent = words;
            return;
        }
        holdOwnStyle(node);
        const from = words && was ? Math.min(now, 0.35) : now;
        stepFold(node, [], [from, words ? 1 : 0, words && !was ? -4 : 0, words ? 0 : -4, 0], words ? 300 : 220, [0, 0, 0.58, 1], () => {
            node.textContent = words;
            clearFold(node);
        });
    }
    // Fold or open all, animating only blocks in sight, since measuring all of
    // them stalls a phone. Blocks pushed out of sight open afterward, one a
    // frame.
    let foldRun = 0;
    function foldEvery(wrap, shut) {
        const run = ++foldRun;
        const rows = Array.from(wrap.querySelectorAll("[data-arf-block]")).filter((n) => n._arfFoldTo);
        if (!rows.length)
            return;
        if (noMotion()) {
            for (const row of rows)
                row._arfFoldTo(shut, "still");
            return;
        }
        // Read all positions before writing.
        const first = rows[0].getBoundingClientRect();
        const zoom = zoomOf(rows[0], first) || 1;
        const seen = seenRoom(rows[0]);
        const edge = seen ? seen.room + SEEN_SPARE : Infinity;
        const tops = rows.map((row) => (row.getBoundingClientRect().top - first.top) / zoom);
        if (shut) {
            rows.forEach((row, i) => tops[i] > edge && row._arfFoldTo(true, "still"));
            rows.forEach((row, i) => tops[i] > edge || row._arfFoldTo(true));
            return;
        }
        let grown = 0;
        const owed = [];
        rows.forEach((row, i) => {
            // One still closing reverses.
            const body = row.querySelector("[data-arf-blockbody]");
            if (tops[i] + grown > edge && body && body.hidden) {
                row._arfFoldTo(false, "later");
                owed.push(row);
                return;
            }
            row._arfFoldTo(false);
            for (const m of moving)
                if (m.node === body && m.node._arfStep === m.token)
                    grown += m.to - m.from;
        });
        const next = () => {
            if (run !== foldRun || tornDown || !wrap.isConnected || !owed.length)
                return;
            if (!wrap.querySelector("[data-arf-folding]")) {
                const row = owed.shift();
                const at = seenRoom(row);
                row._arfFoldTo(null, at && at.room > 0 ? undefined : "still");
            }
            requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
    }
    // Which saved or built-in prompt this is. Built-ins are checked first.
    function promptNamed(now, which) {
        // Compare only with the built-ins for this list.
        const mine = which === "userBlocks";
        for (const p of BUILT_IN_SHAPES)
            if (p.mine === mine && p.shape === now)
                return p.name;
        for (const p of presets) {
            const got = p.settings[which];
            if (!Array.isArray(got))
                continue;
            if (promptShape(got) === now)
                return p.name;
        }
        return null;
    }
    // What is loaded, read from the blocks, since the picker can name an edited
    // prompt.
    function whatThisIs() {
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
        return ("This is your own, and nothing saved matches it. Back to the default puts " +
            (yours ? "the one it starts on" : DEFAULT_PROMPT_NAME) +
            " back.");
    }
    // Whether the prompt asks the model to write down its working; if not, the
    // working card has nothing to show.
    const asksForWorking = () => blockList().some((b) => b.on && NOTES_TAG.test(String(b.text || "")));
    function aboutWorking() {
        if (asksForWorking())
            return cfg.popup
                ? "It asks the model for its working, which comes up on screen while it writes."
                : "It asks the model for its working, but Show the before and after on screen is off under When a refine finishes, and that card is where the working appears.";
        return "It does not ask the model for its working, so there is nothing to watch while it writes. The two for a model that thinks do.";
    }
    // A block toggle updates in place instead of rebuilding the tab: the count,
    // the message warning (with header and floating button) and the line naming
    // the prompt.
    let headerHeldTurn = "";
    const turnsHeld = () => JSON.stringify([!noTurn(), !noTurnMine()]);
    function refreshBlocks() {
        if (!tab || !tab.root)
            return;
        try {
            const root = tab.root;
            const list = blockList();
            const on = list.filter((b) => b.on).length;
            const pill = root.querySelector("[data-arf-blockcount]");
            if (pill)
                pill.textContent = on + " of " + list.length + " on";
            const said = root.querySelector("[data-arf-noturn]");
            if (said) {
                const gone = holdsTurn(list);
                if (!gone && (said.hidden || said._arfFold)) {
                    const wasHidden = said.hidden;
                    said.hidden = false;
                    unfold(said, wasHidden);
                }
                else if (gone && !said.hidden && !said._arfFold) {
                    foldAway(said, () => {
                        if (holdsTurn(blockList()))
                            said.hidden = true;
                    });
                }
            }
            const line = root.querySelector("[data-arf-whatthisis]");
            if (line)
                line.textContent = whatThisIs() + " " + aboutWorking();
            // Swap the header only when it would differ, so the master switch is not
            // interrupted mid-slide.
            if (turnsHeld() !== headerHeldTurn)
                swapHeader();
            paintFloat();
        }
        catch (_) { }
    }
    // The header on its own, which holds nothing being typed.
    function swapHeader() {
        if (!tab || !tab.root)
            return;
        try {
            const root = tab.root;
            const was = root.querySelector("[data-arf-header]");
            if (!was || !was.parentNode)
                return;
            was.parentNode.replaceChild(buildHeader(), was);
        }
        catch (_) { }
    }
    function buildBlocksCard() {
        holdSide();
        const list = blockList();
        const on = list.filter((b) => b.on).length;
        const wrap = card("Your prompt", "This is the whole request a refine sends. Blocks go top to bottom. Two blocks in a row with the same role become one message, and an empty block is left out.", on + " of " + list.length + " on");
        const pillEl = wrap.querySelector(".arf-cardh .arf-pill");
        if (pillEl)
            pillEl.setAttribute("data-arf-blockcount", "1");
        // Replies and your own messages have separate prompts. With one side
        // refined, only its prompt shows.
        const pick = el("div", "arf-seg");
        if (!refinesReplies() || !refinesMine())
            pick.hidden = true;
        for (const one of [
            { id: "blocks", label: "For replies" },
            { id: "userBlocks", label: "For your messages" },
        ]) {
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
        wrap.appendChild(note(editingYours()
            ? "Used when you refine one of your own messages, or the draft in your input box. Your own messages are never refined automatically, whatever else is switched on: it takes you asking."
            : "Used for every reply that comes back, whoever is speaking, by the automatic pass and by the refine button."));
        const isLine = note(whatThisIs() + " " + aboutWorking());
        isLine.setAttribute("data-arf-whatthisis", "1");
        wrap.appendChild(isLine);
        // Built-ins changed since this reader loaded one. No button, since loading
        // overwrites the list.
        if (builtInMoved()) {
            const moved = el("div", "arf-row arf-note");
            moved.setAttribute("data-arf-builtinmoved", "1");
            const what = el("span", "", "The built-in prompts have changed since you last loaded one. Yours is untouched. To take the new wording, load one from the card below, which writes over the list you are on.");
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
        // Built either way so a block switch can show it without a rebuild.
        {
            const noTurnSaid = bad("No block has " +
                TURN_MACRO +
                " in it, so the model would never see the message it is meant to rewrite. Nothing here will be refined until one does.");
            noTurnSaid.setAttribute("data-arf-noturn", "1");
            noTurnSaid.hidden = holdsTurn(list);
            wrap.appendChild(noTurnSaid);
        }
        // Above the list, not beside Add a block, where a longer label made that
        // row wrap.
        {
            const view = el("div", "arf-foldbar");
            view.setAttribute("data-arf-foldbar", "1");
            const count = el("span", "arf-foldcount");
            count.setAttribute("data-arf-foldcount", "1");
            count.appendChild(el("span", ""));
            count.appendChild(el("span", "arf-foldsaid"));
            view.appendChild(count);
            const foldAll = button("", false);
            foldAll.className += " arf-mini2 arf-foldall";
            foldAll.setAttribute("data-arf-foldall", "1");
            foldAll.addEventListener("click", () => {
                // Read at press time, since a block's caret may have changed it.
                const anyOpen = list.some((b) => !isShut(b));
                const head = foldScope(editingYours() ? "userBlocks" : "blocks", currentPick());
                const others = shutList().filter((k) => k.indexOf(head) !== 0);
                cfg.blocksShut = anyOpen
                    ? others.concat(list.map((b) => head + String(b.id))).slice(-FOLDS_MAX)
                    : others;
                persist();
                syncFoldAll(view);
                // Folds in place; a rebuild would not animate.
                foldEvery(wrap, anyOpen);
            });
            view.appendChild(foldAll);
            syncFoldAll(view);
            wrap.appendChild(view);
        }
        for (let i = 0; i < list.length; i++)
            wrap.appendChild(buildBlockRow(list, i));
        const acts = el("div", "arf-row");
        // Explains the locked fields of a built-in.
        if (onBuiltInPrompt()) {
            const held = el("div", "arf-row arf-note");
            held.setAttribute("data-arf-promptlocked", "1");
            const what = el("span", "", "You are looking at " +
                currentPick() +
                ", one of the prompts built in. It cannot be written over, so the blocks below are read-only. To change it, put a name in the box under Presets and press Save as new. The copy is yours and opens for editing.");
            what.style.flex = "1";
            held.appendChild(what);
            wrap.appendChild(held);
        }
        const add = button("Add a block", false);
        if (onBuiltInPrompt())
            lockForBuiltIn(add);
        // What pressed it, so touch does not open the keyboard.
        let addedWith = "";
        add.addEventListener("pointerdown", (e) => {
            addedWith = (e && e.pointerType) || "";
        });
        add.addEventListener("click", () => {
            const next = blockList();
            const made = {
                id: "own-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
                name: "New block",
                on: true,
                role: "system",
                text: "",
            };
            // Before the turn block, since text after the message reads as an
            // instruction about it.
            const turnAt = next.findIndex((b) => String(b.text || "").indexOf(TURN_MACRO) >= 0);
            next.splice(turnAt < 0 ? next.length : turnAt, 0, made);
            arriving = '[data-arf-block="' + made.id + '"]';
            goTo = arriving;
            goToType = addedWith !== "touch" && addedWith !== "pen";
            addedWith = "";
            setBlocks(next);
        });
        const reset = button("Back to the default", false);
        reset.className += " arf-danger";
        reset.addEventListener("click", () => {
            const yours = editingYours();
            const want = (yours ? YOURS_DEFAULT : DEFAULT_BLOCKS).map((b) => ({ ...b }));
            // Name the picker from the blocks being set, so the lock matches. Before
            // setting them, since that redraws the card.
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
    // The built-in the picker names, or nothing. Built-ins cannot be saved over,
    // so their fields lock. It reads the picker, not the blocks, since a renamed
    // copy or fresh install can hold the same words; code that loads one directly
    // must set the picker.
    function builtInNow() {
        return currentPick() && isBuiltIn(currentPick()) ? currentPick() : "";
    }
    function onBuiltInPrompt() {
        return !!builtInNow();
    }
    // Disables with a reason for screen readers.
    function lockForBuiltIn(node) {
        try {
            node.disabled = true;
            node.style.opacity = "0.55";
            node.style.cursor = "not-allowed";
            node.title =
                "Part of " + (builtInNow() || currentPick()) + ", which cannot be changed. Save it as your own first.";
        }
        catch (_) { }
    }
    function buildBlockRow(list, i) {
        const b = list[i];
        // Held per block, since the panel may be on the other prompt when a box is
        // left.
        const side = editing;
        // Changes this block in its own prompt and saves; nothing if the block is
        // gone.
        const change = (fn, now = true) => {
            const next = blockList(side);
            const at = next[i] && next[i].id === b.id ? i : next.findIndex((x) => x.id === b.id);
            if (at < 0)
                return null;
            fn(next, at);
            cfg[side] = next;
            persist(now);
            return next;
        };
        const named = [];
        const label = (node, words, attr = "aria-label") => {
            const put = () => node.setAttribute(attr, words());
            named.push(put);
            put();
        };
        // On leaving a box, the card updates at once, but layout-changing updates
        // wait until the press ends (or focus moves), or the pressed button moves
        // and the press is lost. No rebuild, except during a search.
        let edited = false;
        const leftBox = () => {
            if (!edited)
                return;
            edited = false;
            persist(true);
            refreshBlocks();
            const drawn = paints;
            const catchUp = () => {
                if (paints !== drawn)
                    return;
                if (hunt.trim())
                    return paint();
                for (const put of named)
                    put();
                // Keeps the focused box in place on screen.
                const root = tab && tab.root;
                const at = root && anchorNow(root);
                ta.rows = rowsFor(ta.value);
                if (root)
                    reAnchor(root, at, scrollers(root));
                reveal();
            };
            if (pressing)
                afterPress(catchUp);
            else
                setTimeout(catchUp, 0);
        };
        const rowsFor = (text) => Math.min(12, Math.max(3, text.split("\n").length + 1));
        // The fold stays live on a locked prompt so it can be read.
        const locked = onBuiltInPrompt();
        const wrap = el("div", "arf-block" + (b.on ? "" : " arf-hushed"));
        wrap.setAttribute("data-arf-block", b.id);
        const top = el("div", "arf-between");
        const left = el("div", "arf-row arf-grow");
        // A folded block shows only its switch and name.
        const shut = isShut(b);
        const fold2 = document.createElement("button");
        fold2.type = "button";
        fold2.className = "arf-x arf-blockfold";
        fold2.textContent = shut ? CARET_SHUT : CARET_OPEN;
        fold2.setAttribute("aria-expanded", shut ? "false" : "true");
        label(fold2, () => (isShut(b) ? "Open " : "Close ") + blockLabel(b));
        // Used by the caret and Fold all. "still": no movement; "later": words
        // only, for a block opened once out of sight; null: as the reader has it.
        const foldTo = (want, how) => {
            const now = want === null ? isShut(b) : want;
            fold2.textContent = now ? CARET_SHUT : CARET_OPEN;
            fold2.setAttribute("aria-expanded", now ? "false" : "true");
            fold2.setAttribute("aria-label", (now ? "Open " : "Close ") + blockLabel(b));
            // Folds in place without a rebuild.
            if (how === "later")
                return;
            if (how) {
                rest._arfFold = null;
                rest._arfUnfold = null;
                clearFold(rest);
                rest.hidden = now;
                return;
            }
            if (!now) {
                if (!rest.hidden && !rest.hasAttribute("data-arf-folding"))
                    return;
                const wasHidden = rest.hidden;
                rest.hidden = false;
                unfold(rest, wasHidden);
            }
            else if (!rest.hidden) {
                foldAway(rest, () => {
                    if (isShut(b))
                        rest.hidden = true;
                });
            }
        };
        wrap._arfFoldTo = foldTo;
        fold2.addEventListener("click", () => {
            const now = !isShut(b);
            setShut(b, now);
            foldTo(now);
        });
        left.appendChild(fold2);
        const box = document.createElement("input");
        box.type = "checkbox";
        // The switch stays live on a built-in prompt, since it picks which parts
        // are sent without changing text; some, such as Memories, are off by
        // default. The line under the picker then shows it no longer matches.
        box.className = "arf-box";
        box.checked = b.on;
        label(box, () => "Send " + blockLabel(b));
        box.addEventListener("change", () => {
            // No rebuild: gray the block here and let refreshBlocks update the count,
            // warning, name line and header.
            change((next, at) => (next[at].on = !!box.checked));
            wrap.className = "arf-block" + (box.checked ? "" : " arf-hushed");
            refreshBlocks();
        });
        left.appendChild(box);
        // Plain text, so it does not look like a field.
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
            // On this copy too, which Delete and Expand name the block by.
            b.name = nameIn.value;
            change((next, at) => (next[at].name = nameIn.value));
            edited = true;
            leftBox();
        });
        if (!locked)
            left.appendChild(nameIn);
        top.appendChild(left);
        const moves = el("div", "arf-row");
        const move = (to, says, sign) => {
            const btn = button(sign, false);
            btn.className += " arf-mini";
            label(btn, () => says + " " + blockLabel(b));
            btn.disabled = to < 0 || to >= list.length || locked;
            btn.style.opacity = btn.disabled ? "0.45" : "1";
            if (locked)
                lockForBuiltIn(btn);
            btn.addEventListener("click", () => {
                if (change((next, at) => next.splice(at + to - i, 0, next.splice(at, 1)[0])))
                    paint();
            });
            return btn;
        };
        moves.appendChild(move(i - 1, "Move up", "\u2191"));
        moves.appendChild(move(i + 1, "Move down", "\u2193"));
        top.appendChild(moves);
        wrap.appendChild(top);
        // One box for everything the fold hides.
        const rest = el("div", "arf-blockbody");
        rest.setAttribute("data-arf-blockbody", "1");
        rest.hidden = shut;
        wrap.appendChild(rest);
        const ta = document.createElement("textarea");
        ta.className = "arf-field arf-mono";
        ta.value = b.text || "";
        ta.rows = rowsFor(ta.value);
        ta.placeholder = "What do you want this block to tell the model?";
        label(ta, () => "Text for " + blockLabel(b));
        ta.setAttribute("data-arf-field", "blocktext:" + b.id);
        // Read-only rather than disabled, so text can be selected and copied, with
        // no caret.
        if (locked) {
            ta.readOnly = true;
            ta.style.setProperty("caret-color", "transparent", "important");
            ta.style.opacity = "0.75";
            ta.title = "Part of " + currentPick() + ", which cannot be changed. Save it as your own first.";
        }
        // Saved on input.
        ta.addEventListener("input", () => {
            edited = true;
            change((next, at) => (next[at].text = ta.value), false);
        });
        // An edit can remove the only {{message}}, which changes the warning and
        // the refine button.
        ta.addEventListener("blur", leftBox);
        rest.appendChild(ta);
        // One line at every UI Scale: the role picker shrinks rather than wrapping.
        const foot = el("div", "arf-row");
        foot.style.flexWrap = "nowrap";
        const sentAs = el("span", "arf-note", "Sent as");
        sentAs.style.cssText = "flex:none;white-space:nowrap";
        foot.appendChild(sentAs);
        const sel = document.createElement("select");
        sel.className = "arf-field";
        label(sel, () => "Role for " + blockLabel(b));
        // So the rebuild after leaving the text box restores focus here.
        sel.setAttribute("data-arf-field", "blockrole:" + b.id);
        for (const o of ROLE_OPTIONS) {
            const op = document.createElement("option");
            op.value = o.value;
            op.textContent = o.label;
            sel.appendChild(op);
        }
        sel.value = b.role;
        sel.addEventListener("change", () => {
            change((next, at) => (next[at].role = sel.value));
        });
        if (locked) {
            const role = ROLE_OPTIONS.find((o) => o.value === b.role);
            const said = el("span", "arf-blockrole", role ? role.label : String(b.role || ""));
            said.setAttribute("data-arf-blockrole", b.id);
            foot.appendChild(said);
        }
        else
            foot.appendChild(selectBox(sel, "flex:0 1 140px;min-width:0;max-width:140px"));
        foot.appendChild(el("span", "arf-grow"));
        // Expand opens the text full screen, read-only for a built-in. Icon only,
        // to fit beside Delete at every UI Scale.
        const big = button("", false);
        big.className = "arf-btn arf-mini arf-iconbtn";
        big.style.flex = "none";
        big.innerHTML = EXPAND_ICON;
        big.title = "Expand";
        label(big, () => "Open " + blockLabel(b) + " at full size");
        label(big, () => blockLabel(b), "data-arf-expand");
        big.addEventListener("click", () => expandBox(blockLabel(b), ta));
        foot.appendChild(big);
        const drop = button("Delete", false);
        drop.className += " arf-danger";
        drop.style.flex = "none";
        label(drop, () => "Delete " + blockLabel(b));
        if (locked)
            lockForBuiltIn(drop);
        drop.addEventListener("click", () => {
            askFirst("block:" + b.id, {
                title: "Delete block",
                message: "Delete " + blockLabel(b) + " from this prompt? There is no undo, and what it says goes with it.",
                confirmLabel: "Delete",
                variant: "danger",
            }, "Press Delete again to remove this block.", () => {
                // Close the space over a few frames, or a reader at the end of the
                // list is jumped up by the block's height at once.
                foldAway(wrap, () => {
                    change((next, at) => next.splice(at, 1));
                    paint();
                });
            });
        });
        foot.appendChild(drop);
        rest.appendChild(foot);
        // Under the row, out from between the picker and Delete.
        const mark = el("div", "arf-row");
        mark.appendChild(el("span", "arf-pill", "holds the turn"));
        rest.appendChild(hangsOff(mark, () => ta.value.indexOf(TURN_MACRO) >= 0, "block turn"));
        return wrap;
    }
    // The macros a block can use.
    function buildMacroCard() {
        const wrap = card("Macros you can use", "Tap one to copy it, then paste it into a block. Ones marked Lumiverse come from Lumiverse, and the rest come from this extension. The Lumiverse ones listed are the ones recommended for a refine, but any Lumiverse macro works.");
        wrap.appendChild(fold("The list", (body) => {
            // Descriptions are behind "?" so the list can be scanned.
            for (const m of MACROS) {
                const row = el("div", "arf-row");
                const tag = button(m.tag, false);
                tag.className += " arf-mono";
                tag.setAttribute("aria-label", "Copy " + m.tag);
                tag.addEventListener("click", () => {
                    copyText(m.tag);
                });
                row.appendChild(tag);
                if (!m.ours)
                    row.appendChild(el("span", "arf-pill", "Lumiverse"));
                const q = hintButton(m.what, m.tag);
                if (q)
                    row.appendChild(q);
                // The "?" anchors to the row. reveal() skips it, since it has no
                // field.
                row.setAttribute("data-arf-row", "macro:" + m.tag);
                // Read by search, since the description is behind "?".
                row._arfHint = m.what;
                body.appendChild(row);
            }
            body.appendChild(note("This list is not every macro. The ones marked Lumiverse are Lumiverse's own. Any other Lumiverse macro works here too, even if it is not listed, such as one you use in a character card or a preset. A macro Lumiverse does not know is sent as you typed it, not as empty text."));
        }));
        return wrap;
    }
    function buildContextCard() {
        const wrap = card("How much it is told", "What the {{history}} and {{lore}} macros carry. Every one of these costs tokens on every single refine, so a feature that looks cheap can cost a lot over a long chat.");
        wrap.appendChild(fieldRow({
            key: "contextMessages",
            int: true,
            label: "Messages of chat history to send",
            type: "num",
            min: 0,
            max: 40,
            hint: "How many messages before the one being refined. 0 sends none, which is fine for rules about wording and wrong for rules about continuity.",
        }));
        wrap.appendChild(fieldRow({
            key: "nameSpeakers",
            label: "Name the speakers in the chat history",
            type: "bool",
            under: true,
            hint: "On by default. Puts the speaker's name before each earlier message. Turn it off if your messages already start with a name.",
        }));
        wrap.appendChild(fieldRow({
            key: "maxHistoryTokens",
            int: true,
            label: "Most tokens of chat history",
            type: "num",
            min: 0,
            max: 200000,
            hint: "The same limit in tokens. Whole messages are dropped, oldest first, so the latest one is always kept.",
        }));
        wrap.appendChild(fieldRow({
            key: "historyCut",
            label: "Leave out of the chat history",
            type: "lines",
            hint: "Optional. One regular expression (a search pattern) per line, capitals ignored. What it matches is taken out of {{history}}. Your chat is not changed.",
        }));
        wrap.appendChild(noteWhile("historyBad", () => historyBad.length > 0, () => "These patterns could not be read and are doing nothing: " + historyBad.join("; "), bad));
        wrap.appendChild(fieldRow({
            key: "maxLoreTokens",
            int: true,
            label: "Most tokens of lorebook",
            type: "num",
            min: 0,
            max: 200000,
            hint: "The most lorebook text to send, in tokens. Whole entries are kept or dropped. 0 sends none, the same as switching the block off.",
        }));
        wrap.appendChild(fieldRow({
            key: "loreNames",
            label: "Name each lorebook entry",
            type: "bool",
            under: true,
            hint: "On by default. Puts each entry's name before its text in {{lore}}. Turn it off if your entries already say what they are about.",
        }));
        wrap.appendChild(fieldRow({
            key: "maxThinkingTokens",
            int: true,
            label: "Most tokens of the reply's thinking",
            type: "num",
            min: 0,
            max: 200000,
            hint: "For {{reply_thinking}}, such as the Writers Plan block. Longer thinking is cut from the start, so its end is kept. 0 sends all of it.",
        }));
        wrap.appendChild(note("Counted with Lumiverse's own tokenizer where it will answer, and estimated at four characters a token where it will not."));
        return wrap;
    }
    // The request a refine would send, built by the backend with the real
    // refine's function. What only a real refine knows (checks found, later
    // passes) is named, not shown.
    function buildPreviewCard() {
        const wrap = card("See what gets sent", "Builds the request for the reply you are looking at and shows it, message by message, without calling a model. Nothing is sent and nothing is charged.");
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
                instruction: instruction.trim(),
            });
            whenNoAnswer(() => previewWaiting === id, () => {
                previewWaiting = null;
                previewBusy = false;
                preview = { ok: false, why: "Auto Refine's backend did not answer, so the prompt could not be built. Try again in a moment." };
                log("problem", "the backend did not answer, so the prompt could not be built");
                paint();
            });
            paint();
        });
        row.appendChild(go);
        if (preview && preview.ok) {
            // Readable is block by block; Raw is the JSON sent.
            const flip = button(previewRaw ? "Readable" : "Raw", false);
            flip.setAttribute("data-arf-preview", "flip");
            flip.setAttribute("aria-label", previewRaw ? "Show it readable" : "Show the raw request");
            flip.addEventListener("click", () => {
                previewRaw = !previewRaw;
                paint();
            });
            row.appendChild(flip);
        }
        if (preview) {
            const copy = button("Copy it", false);
            copy.addEventListener("click", () => {
                copyText(previewRaw ? previewAsRaw(preview) : previewAsText(preview));
            });
            row.appendChild(copy);
            const big = button("Expand", false);
            big.setAttribute("aria-label", "Read the request at full size");
            big.addEventListener("click", () => {
                openBig(previewRaw ? "The request, as data" : "The request", previewRaw ? previewAsRaw(preview) : previewAsText(preview));
            });
            row.appendChild(big);
        }
        wrap.appendChild(row);
        if (previewBusy) {
            wrap.appendChild(note("Building..."));
            return wrap;
        }
        if (!preview)
            return wrap;
        if (!preview.ok) {
            wrap.appendChild(bad(String(preview.why || "It could not be built.")));
            return wrap;
        }
        // Which prompt list the preview used (own message or reply), since a preset
        // writes to only one of them.
        const which = String(preview.which || "");
        // With several passes neither Prompt list is sent.
        if (which && !(Array.isArray(preview.passes) && preview.passes.length)) {
            const line = note(which === "yours"
                ? "Built from your prompt for your own writing, because the message being previewed is yours. A preset loaded into the reply prompt will not show here."
                : "Built from your prompt for replies, because the message being previewed is a reply. A preset loaded into the prompt for your own writing will not show here.");
            line.setAttribute("data-arf-preview", "which");
            wrap.appendChild(line);
        }
        // Shown in both views, since these name things the request lacks. With
        // several passes only the first is shown; later ones need the earlier
        // rewrite.
        const passNames = Array.isArray(preview.passes) ? preview.passes.map((x) => String(x)) : [];
        if (passNames.length) {
            const passLine = note(passNames.length === 1
                ? "Several passes are on, with one pass: " + passNames[0] + ". This is its request, not the prompt on the Prompt tab."
                : "Several passes are on, so this is pass 1 of " + passNames.length + ", " + passNames[0] +
                    ". Each pass after it is sent the rewrite the pass before it wrote, so it cannot be shown until a refine runs. In order: " +
                    passNames.join(", ") + ".");
            passLine.setAttribute("data-arf-preview", "passes");
            wrap.appendChild(passLine);
        }
        // The preview never asks the second model, so a {{checks_found}} block is
        // empty and left out.
        if (preview.jevFoundLeftOut) {
            const left = note("What " + whoName() + " found is left out here. It is filled in only when " + whoName() + " reads the reply during a refine, and a preview does not ask it. The Log says when it was sent.");
            left.setAttribute("data-arf-preview", "jevfound");
            wrap.appendChild(left);
        }
        // An empty {{overused}} block is left out; say why.
        const wornWhy = String(preview.wornLeftOut || "");
        if (wornWhy) {
            const said = wornWhy === "off"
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
        for (const m of msgs)
            chars += String((m && m.content) || "").length;
        // Exact count where the tokenizer answers, else the estimate.
        const tok = preview.tokens && typeof preview.tokens === "object" ? preview.tokens : null;
        const totalTokens = tok ? Number(tok.total) || 0 : Math.ceil(chars / 4);
        const counted = tok ? !!tok.counted : false;
        // Largest first.
        const parts = tok && Array.isArray(tok.parts)
            ? tok.parts
                .map((x) => ({
                name: String((x && x.name) || "").trim() || "a block with no name",
                tokens: Number(x && x.tokens) || 0,
            }))
                .sort((a, b) => b.tokens - a.tokens)
            : [];
        const size = msgs.length +
            (msgs.length === 1 ? " message, " : " messages, ") +
            tokenWord(totalTokens, counted) +
            ", " +
            chars.toLocaleString() +
            (chars === 1 ? " character" : " characters");
        if (previewRaw) {
            wrap.appendChild(note(size + ". This is the request as a refine of this reply would send it, apart from anything named above."));
            wrap.appendChild(el("div", "arf-well arf-scroll arf-mono arf-tall", previewAsRaw(preview)));
            return wrap;
        }
        wrap.appendChild(note(size +
            (preview.real ? "" : ", with a stand-in where your reply would go, since no reply was found on screen")));
        // Estimated cost, taking the reply as the passage's size. A first pass with
        // its own model setup uses that setup's prices.
        const own = preview.prices && typeof preview.prices === "object" ? preview.prices : null;
        const priceIn = own ? Number(own.in) || 0 : Number(cfg.costIn) || 0;
        const priceOut = own ? Number(own.out) || 0 : Number(cfg.costOut) || 0;
        if (priceIn > 0 || priceOut > 0) {
            const back = tok && Number(tok.passage) > 0 ? Number(tok.passage) : Math.ceil(chars / 4);
            const one = (totalTokens / 1e6) * priceIn + (back / 1e6) * priceOut;
            // A price left at 0 is unknown, not free, so say which half the total
            // covers.
            const covers = priceIn <= 0
                ? " Only what the model writes back is priced, since the input price is 0."
                : priceOut <= 0
                    ? " Only what is sent is priced, since the output price is 0."
                    : " What comes back is taken as the same size as the passage.";
            wrap.appendChild(note("About " +
                money(one) +
                " for this refine, or " +
                money(one * 100) +
                " across a hundred replies, at the prices " +
                (own ? "in the model setup " + String(preview.setup || "") : "on the Model tab") +
                "." +
                covers));
        }
        if (parts.length) {
            const box = el("div", "arf-block");
            box.appendChild(el("div", "arf-note", "Where the tokens go"));
            for (const one of parts) {
                const row = el("div", "arf-between");
                row.appendChild(el("span", "arf-note", one.name));
                row.appendChild(el("span", "arf-lab arf-mono", one.tokens.toLocaleString() +
                    (totalTokens ? "  " + Math.round((one.tokens / totalTokens) * 100) + "%" : "")));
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
        const extras = [];
        if (preview.setup)
            extras.push("Model setup: " + String(preview.setup) + ", for pass 1");
        extras.push("Connection: " +
            (preview.connectionId
                ? (connections.find((c) => c.id === preview.connectionId) || {}).name ||
                    preview.connectionId
                : "the one you are chatting with"));
        extras.push("Thinking: " +
            (!preview.reasoning
                ? "whatever your connection is set to"
                : preview.reasoning.source === "off"
                    ? "off"
                    : "on, " + String(preview.reasoning.effort || "low") + " effort"));
        extras.push("Samplers: " +
            (preview.parameters
                ? Object.keys(preview.parameters)
                    .map((k) => k + " " + preview.parameters[k])
                    .join(", ")
                : "left to the connection"));
        wrap.appendChild(el("div", "arf-well arf-dim arf-mono", extras.join("\n")));
        return wrap;
    }
    function previewAsRaw(p) {
        try {
            const body = { messages: Array.isArray(p.messages) ? p.messages : [] };
            if (p.connectionId)
                body.connection_id = p.connectionId;
            if (p.parameters)
                body.parameters = p.parameters;
            if (p.reasoning)
                body.reasoning = p.reasoning;
            return JSON.stringify(body, null, 2);
        }
        catch (_) {
            return "This request could not be laid out as data. The rendered view still has it.";
        }
    }
    function previewAsText(p) {
        const msgs = Array.isArray(p && p.messages) ? p.messages : [];
        return msgs
            .map((m) => "[" + String((m && m.role) || "") + "]\n" + String((m && m.content) || ""))
            .join("\n\n");
    }
    // ---- Model ----
    function buildConnectionCard() {
        const wrap = card("Which model refines", "A refine is a second model call on every reply, so these decide what it costs. They default to the cheap answer.");
        for (const f of COST_FIELDS)
            wrap.appendChild(fieldRow(f));
        // The cost caveat, only when a price is typed.
        wrap.appendChild(hangsOff(note("Every cost here is an estimate, not your bill. It prices every token at the full rate, so a provider discount, such as for cached tokens, makes the real cost lower. It is worked out from the prompt this extension builds, so anything your provider adds around it is left out. Lumiverse counts the tokens with its own tokenizer for the model, and your provider may count them differently."), () => hasPrices(), "note:prices"));
        wrap.appendChild(hangsOff(bad("The connection this is pointed at is not on your account any more, so nothing can be refined until you pick another one above."), () => lostConnection(), "note:lostConnection"));
        return wrap;
    }
    // Two-model mode uses the reader's Decision connection in Lumiverse, which
    // keeps the address and key, so no secret passes through the panel.
    let jevSaid = "";
    let jevAsk = "";
    // When Test was pressed, for the reported duration; 0 when none waits.
    let jevTestAt = 0;
    // In seconds.
    const JEV_TEST_WAIT_S = 60;
    let jevTick = null;
    const jevAsking = () => "Asking " + whoName() + " one small question. " + Math.floor((Date.now() - jevTestAt) / 1000) + " s";
    function jevTestDone() {
        if (jevTick)
            clearInterval(jevTick);
        jevTick = null;
        jevTestAt = 0;
        jevAsk = "";
    }
    disposers.push(() => {
        if (jevTick)
            clearInterval(jevTick);
        jevTick = null;
    });
    // Why the Decision connection cannot be asked, or empty. `then` says what
    // happens meanwhile.
    function decisionProblem(then = " Until then, every reply is refined as it is with one model.") {
        if (decisions.state === "old")
            return "This Lumiverse has no Decision connections for extensions. Update Lumiverse to use them." + then;
        if (decisions.state === "refused" || (!hasPerm("decisions") && granted))
            return "The Decision models permission is refused, so no Decision model can be asked." + then;
        if (decisions.state === "failed")
            return "Could not list your Decision connections: " + (decisions.why || "no reason given") + "." + then;
        if (decisions.state !== "ok")
            return "";
        if (!decisions.list.length)
            return "You have no Decision connections yet. Add one under Decision models in Lumiverse's Connections panel." + then;
        if (lostDecision())
            return "The Decision connection picked is gone. Pick another one above." + then;
        const use = decisionInUse();
        if (!use)
            return "None of your Decision connections is the default. Pick one above, or set a default in Lumiverse." + then;
        if (!use.hasKey)
            return "That Decision connection has no key saved. Add its key in Lumiverse's Connections panel." + then;
        return "";
    }
    function buildJudgeCard() {
        const wrap = card("One model or two", "With two, a small second model reads each reply first. Only the replies it flags are sent to the refine model.", cfg.judgeMode === "two" ? "two" : "one");
        wrap.setAttribute("data-arf-said-area", "");
        const checksAt = JUDGE_FIELDS.findIndex((f) => f.key === "judgeChecks");
        for (const f of JUDGE_FIELDS.slice(0, checksAt))
            wrap.appendChild(fieldRow(f));
        // Built always and hidden while fine, so it can animate in.
        const problem = decisionProblem();
        const n = bad(problem || " ");
        n.setAttribute("data-arf-decision", "problem");
        wrap.appendChild(hangsOff(n, () => cfg.judgeMode === "two" && !!decisionProblem(), "decision problem"));
        // Test sends no chat text.
        const testRow = el("div", "arf-col");
        testRow.setAttribute("data-arf-jevtest", "1");
        const acts = el("div", "arf-row");
        const test = button("Test", false);
        test.setAttribute("data-arf-jev", "test");
        // Off while a test waits.
        test.disabled = !!problem || decisions.state !== "ok" || !!jevTestAt;
        test.style.opacity = test.disabled ? "0.45" : "1";
        test.addEventListener("click", () => {
            if (jevTestAt)
                return;
            jevAsk = newId();
            jevTestAt = Date.now();
            jevSaid = jevAsking();
            sayLine("jev", null);
            send({ type: "jev_test", requestId: jevAsk });
            if (jevTick)
                clearInterval(jevTick);
            jevTick = setInterval(() => {
                if (!jevTestAt)
                    return;
                if (Date.now() - jevTestAt >= JEV_TEST_WAIT_S * 1000) {
                    jevTestDone();
                    jevSaid = WhoName() + " did not answer in " + JEV_TEST_WAIT_S + " seconds.";
                    sayWrong("jev", jevSaid, () => (jevSaid = ""));
                    log("judge", "The test of " + whoName() + " got no answer in " + JEV_TEST_WAIT_S + " seconds", true);
                    paint();
                    return;
                }
                jevSaid = jevAsking();
                const line = tab && tab.root ? tab.root.querySelector("[data-arf-jevsaid]") : null;
                if (line)
                    line.textContent = jevSaid;
            }, 1000);
            paint();
        });
        acts.appendChild(test);
        testRow.appendChild(acts);
        // The answer clears on the next press or edit in the card.
        const testSays = problem ? "" : "Test asks " + whoName() + " one small question with nothing from any chat in it.";
        const said = saidNote("jev", jevSaid || testSays);
        said.setAttribute("data-arf-jevsaid", "1");
        if (testSays)
            said.setAttribute("data-arf-said-after", testSays);
        if (said.textContent)
            testRow.appendChild(said);
        wrap.appendChild(hangsOff(testRow, () => cfg.judgeMode === "two", "decision test"));
        const [checksField, ...afterChecks] = JUDGE_FIELDS.slice(checksAt);
        wrap.appendChild(fieldRow(checksField));
        wrap.appendChild(builtInRow("judgeChecks", JUDGE_CHECKS, "What the second model checks", "jevchecks", () => cfg.judgeMode === "two", "checks"));
        for (const f of afterChecks) {
            wrap.appendChild(fieldRow(f));
            if (f.key === "judgeBeforeChecks")
                wrap.appendChild(builtInRow("judgeBeforeChecks", BEFORE_CHECKS, "What it compares", "jevbefore", () => cfg.judgeMode === "two" && !!cfg.judgeBefore, "checks"));
            if (f.key === "judgeWornCheck")
                wrap.appendChild(builtInRow("judgeWornCheck", WORN_CHECK, "How it asks", "jevworn", () => cfg.judgeMode === "two" && !!cfg.judgeWorn, "checks"));
            if (f.key === "judgeFoundLead")
                wrap.appendChild(builtInRow("judgeFoundLead", FOUND_LEAD, "What the refine model is told about the checks", "jevlead", () => cfg.judgeMode === "two"));
        }
        // Shown while no prompt block takes the findings.
        const found = warn("What " + whoName() + " finds is not passed to the refine model. To pass it on, switch on Checks Found on the Prompt tab, or add a block with {{checks_found}} in it.");
        found.setAttribute("data-arf-jevfound", "off");
        wrap.appendChild(hangsOff(found, () => cfg.judgeMode === "two" && noJevFoundBlock(), "checks found note"));
        return wrap;
    }
    // Named Model tab setups, to switch custom connections in one go.
    function buildSetupCard() {
        const wrap = card("Saved model setups", "Saves everything on this tab under one name: the connection, thinking, wait time and samplers. Your prompt is not part of it.", setups.length ? String(setups.length) : undefined);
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
            // Picking loads, so Update selected cannot save one setup over another.
            const now = setups.find((x) => x.name === sel.value);
            const rows = rowsShowing();
            if (now)
                loadSetup(now, was);
            paint(rows);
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
        // Reloads the picked one, discarding changes.
        const load = button("Load it again", false);
        load.setAttribute("data-arf-setup", "load");
        load.disabled = !chosen();
        load.style.opacity = load.disabled ? "0.45" : "1";
        load.addEventListener("click", () => {
            const one = chosen();
            if (!one)
                return;
            loadSetup(one);
            paint();
        });
        const putBack = button("Put it back", false);
        putBack.setAttribute("data-arf-setup", "undo");
        putBack.addEventListener("click", () => {
            const back = setupUndo;
            if (!back)
                return;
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
                setupSaid = sayWrong("setup", "Give it a name first.", () => (setupSaid = null));
                paint();
                return;
            }
            if (setups.some((x) => x.name === name)) {
                setupSaid = sayWrong("setup", "There is already a setup called that. Use Update selected, or pick another name.", () => (setupSaid = null));
                paint();
                return;
            }
            setups.push({ name: name, at: Date.now(), settings: setupFromNow() });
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
            if (!one)
                return;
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
            if (!one)
                return;
            if (!name) {
                setupSaid = sayWrong("setup", "Put the new name in the box first.", () => (setupSaid = null));
                paint();
                return;
            }
            if (name === one.name) {
                setupSaid = sayWrong("setup", "That is already its name. Type a different one.", () => (setupSaid = null));
                paint();
                return;
            }
            if (setups.some((x) => x.name === name)) {
                setupSaid = sayWrong("setup", "There is already a setup called that. Pick another name.", () => (setupSaid = null));
                paint();
                return;
            }
            one.name = name;
            saveSetups();
            setupPick = name;
            // Only the name changes; the Model tab may hold more than the setup.
            const same = sameSettings(one.settings, setupFromNow());
            setupSaid = sayLine("setup", same ? "Renamed." : "Renamed. Only the name changed, so your changes are not saved in it yet.", same, () => (setupSaid = null));
            paint();
        });
        const drop = button("Delete", false);
        drop.className += " arf-danger";
        drop.setAttribute("data-arf-setup", "delete");
        drop.disabled = !chosen();
        drop.style.opacity = drop.disabled ? "0.45" : "1";
        drop.addEventListener("click", () => {
            const one = chosen();
            if (!one)
                return;
            askFirst("setup:" + one.name, {
                title: "Delete setup",
                message: "Delete the setup " + one.name + "? There is no undo.",
                confirmLabel: "Delete",
                variant: "danger",
            }, "Press Delete again to remove " + one.name + ".", () => {
                setups = setups.filter((x) => x !== one);
                saveSetups();
                setupPick = "";
                setupName = "";
                setupSaid = sayLine("setup", "Deleted " + one.name + ".", true, () => (setupSaid = null));
                paint();
            });
        });
        if (setupUndo)
            row.appendChild(putBack);
        row.appendChild(load);
        row.appendChild(heldTogether(update, drop));
        wrap.appendChild(row);
        const named = el("div", "arf-row");
        named.appendChild(asNew);
        named.appendChild(rename);
        wrap.appendChild(named);
        const one = chosen();
        if (one) {
            const named = (id) => {
                if (!id)
                    return "the model you are chatting with";
                const c = connections.find((x) => x.id === id);
                return c ? (c.name || c.provider || "a connection") + (c.model ? " (" + c.model + ")" : "") : "a connection that is gone";
            };
            const set = SAMPLER_FIELDS.filter((f) => one.settings.samplers && one.settings.samplers[f.id] != null).length;
            const what = note("Refines with " + named(String(one.settings.connectionId || "")) + ". " +
                (one.settings.thinkingMode === "off"
                    ? "No thinking."
                    : one.settings.thinkingMode === "custom"
                        ? "Thinking on " + String(one.settings.thinkingEffort || "low") + "."
                        : "Thinking left to the connection.") +
                (set ? " " + set + (set === 1 ? " sampler" : " samplers") + " set." : " Samplers left alone."));
            what.setAttribute("data-arf-setup-what", "1");
            wrap.appendChild(what);
            wrap.appendChild(hangsOff(warn("The connection this setup names is not on your account any more. Loading it would leave the refine pointed at nothing, so pick another connection above and update the setup."), () => setupLost(one), "note:setupLost"));
        }
        if (setupSaid) {
            wrap.appendChild(saidNote("setup", setupSaid));
        }
        return wrap;
    }
    function buildSamplerCard() {
        const set = SAMPLER_FIELDS.filter((s) => cfg.samplers && cfg.samplers[s.id] != null && cfg.samplers[s.id] !== "").length;
        const wrap = card("Samplers", "Leave these blank to use the values from the preset linked to the connection. A value you fill in is sent with the refine only, never with your chat.", set ? set + " set" : "all default");
        wrap.appendChild(fold("Sampler values", (body) => {
            for (const s of SAMPLER_FIELDS)
                body.appendChild(samplerRow(s));
            const clear = button("Clear them all", false);
            clear.addEventListener("click", () => {
                cfg.samplers = {};
                persist(true);
                paint();
            });
            const clearRow = el("div", "arf-row");
            clearRow.appendChild(clear);
            body.appendChild(clearRow);
        }));
        return wrap;
    }
    function samplerRow(s, key = "samplers") {
        const wrap = el("div", "arf-col");
        const tag = key === "samplers" ? "sampler:" : "backupsampler:";
        wrap.setAttribute("data-arf-row", tag + s.id);
        wrap.appendChild(labelRow({ label: s.label, hint: s.hint }));
        const box = document.createElement("input");
        box.type = "number";
        box.min = String(s.min);
        box.max = String(s.max);
        box.step = s.step;
        box.className = "arf-field";
        box.placeholder = "Leave to the connection";
        box.setAttribute("aria-label", s.label);
        box.setAttribute("data-arf-field", tag + s.id);
        const held = cfg[key] && cfg[key][s.id];
        box.value = held == null || held === "" ? "" : String(held);
        box.addEventListener("change", () => {
            const next = Object.assign({}, cfg[key] || {});
            const raw = String(box.value).trim();
            // Cleared deletes the key, which defers to the connection; 0 would be
            // sent as zero.
            if (!raw)
                delete next[s.id];
            else {
                let v = Number(raw);
                if (!Number.isFinite(v)) {
                    delete next[s.id];
                    box.value = "";
                }
                else {
                    v = Math.min(s.max, Math.max(s.min, v));
                    next[s.id] = v;
                    box.value = String(v);
                }
            }
            cfg[key] = next;
            persist(true);
        });
        wrap.appendChild(box);
        if (s.hint)
            wrap._arfHint = s.hint;
        return wrap;
    }
    // Restores one box's built-in text without resetting the rest.
    function builtInRow(key, list, label, tag, shows, what = "text") {
        const these = what === "checks" ? "the built-in checks" : "the built-in text";
        const row = el("div", "arf-row");
        const builtIn = button("Use " + these, false);
        builtIn.setAttribute("data-arf-" + tag, "builtin");
        const said = el("span", "arf-note");
        said.setAttribute("data-arf-" + tag, "said");
        said.setAttribute("data-arf-said", tag);
        said.hidden = true;
        builtIn.addEventListener("click", () => {
            if (sameAsWas(cfg[key], list)) {
                alreadyBuiltIn(said, (what === "checks" ? "These are already " : "This is already ") + these + ". Nothing changed.");
                return;
            }
            askFirst(tag, {
                title: "Use " + these,
                message: "Replace what is in " + label + " with " + these + "? What you wrote there is not kept.",
                confirmLabel: "Replace",
                variant: "danger",
            }, "Press Use " + these + " again to replace yours.", () => {
                cfg[key] = list;
                persist(true);
                paint();
            });
        });
        row.appendChild(builtIn);
        row.appendChild(said);
        return hangsOff(row, shows, tag);
    }
    // ---- Guardrails, the tab with the id "limits" ----
    function buildProtectCard() {
        const wrap = card("Protecting what is not prose", "A model asked to improve writing can change color tags, code blocks or image links. These keep that kind of text exactly as it was.");
        wrap.appendChild(fieldRow({
            key: "protectOn",
            label: "Hide markup from the model",
            type: "bool",
            hint: "On by default. Tags, code and image links are hidden from the model, then put back. A block whose tag name has a hyphen stays hidden even when off.",
        }));
        wrap.appendChild(fieldRow({
            key: "protectInline",
            label: "Hide plain italic and bold too",
            type: "bool",
            needs: { key: "protectOn" },
            hint: "Off by default. Also hides plain tags like <i> and <b>. This leaves gaps in the sentences the model reads.",
        }));
        wrap.appendChild(fieldRow(PROTECT_NOTE_FIELD));
        wrap.appendChild(builtInRow("protectNote", PROTECT_NOTE, "What the model is told about the stand-ins", "protectnote", () => !!cfg.protectOn));
        wrap.appendChild(fieldRow({
            key: "protectThinking",
            label: "Keep the reply's own reasoning out of the refine",
            type: "bool",
            hint: "On by default. Thinking left in the reply is taken out before the refine and put back after, so it is not rewritten.",
        }));
        wrap.appendChild(fieldRow({
            key: "stripAnswerThinking",
            label: "Keep the refiner's own reasoning out of your chat",
            type: "bool",
            hint: "On by default. Stops the refining model's own thinking from being saved into your chat with the rewrite.",
        }));
        // Folded; search still opens it.
        wrap.appendChild(hangsOff(fold("Reasoning tag names your model uses", (body) => {
            body.appendChild(fieldRow({
                key: "thinkTags",
                label: "Extra thinking tag names",
                type: "lines",
                hint: "Optional. One name per line, or several with commas. The common thinking tags are already known.",
                placeholder: "plan, aside",
            }));
        }), "protectThinking"));
        wrap.appendChild(hangsOff(fold("Patterns of your own", (body) => {
            for (const f of SHIELD_FIELDS)
                body.appendChild(fieldRow({ ...f, needs: undefined, under: false }));
        }), "protectOn"));
        wrap.appendChild(noteWhile("shieldBad", () => shieldBad.length > 0, () => "These patterns could not be read and are doing nothing: " + shieldBad.join("; "), bad));
        // Built either way so the switch can animate it.
        wrap.appendChild(hangsOff(warn("With this off, a rewrite can change or drop any formatting in your replies, and nothing warns you."), () => !cfg.protectOn, "protection off warning"));
        return wrap;
    }
    function buildReadCard() {
        const wrap = card("Reading the answer", "How the rewrite is taken out of what comes back, and whether you can watch it arrive.");
        wrap.appendChild(fieldRow({
            key: "wrapOutput",
            label: "Take the answer from between the tags",
            type: "bool",
            hint: "On by default. When the answer has <REFINED> tags, only the text between them is saved. Off, the whole answer is saved.",
        }));
        wrap.appendChild(fieldRow({
            key: "requireTags",
            label: "Drop an answer with no tags",
            type: "bool",
            needs: { key: "wrapOutput" },
            under: true,
            hint: "On by default. When your prompt asks for <REFINED> tags and the answer has none, the rewrite is thrown away.",
        }));
        wrap.appendChild(fieldRow({
            key: "answerEdits",
            label: "Answer with edits",
            type: "bool",
            hint: "Off by default. The model sends only its changes, and they are made for it. Every word it does not quote stays as it was.",
        }));
        wrap.appendChild(fieldRow(EDITS_FORMAT_FIELD));
        wrap.appendChild(builtInRow("editsFormat", EDITS_FORMAT, "How the model is told to write its edits", "editsformat", () => !!cfg.answerEdits));
        // Without an edits block the model returns the whole passage, so warn.
        const noEdits = warn("No block in your prompt has {{edits_format}} in it, so the model is still asked for the whole passage. Load a built-in prompt again, or add a block with {{edits_format}} in it.");
        noEdits.setAttribute("data-arf-editsblock", "missing");
        wrap.appendChild(hangsOff(noEdits, () => !!cfg.answerEdits && noEditsBlock(), "no edits block note"));
        wrap.appendChild(fieldRow({
            key: "streamProgress",
            label: "Say how much has come back",
            type: "bool",
            hint: "On by default. Streams the refine so the line under the switch can count what has arrived. On or off, the checks read the answer only once all of it has arrived.",
        }));
        return wrap;
    }
    // Under Send a note when it asks again: who sends the notes, then the four in
    // one fold, each resettable.
    function buildAskNotes() {
        const role = GUARD_FIELDS.find((f) => f.key === "askNoteRole");
        const texts = [
            ["askNoteRefused", ASK_NOTE_REFUSED, "asknoterefused"],
            ["askNoteSoftened", ASK_NOTE_SOFTENED, "asknotesoftened"],
            ["askNoteEmpty", ASK_NOTE_EMPTY, "asknoteempty"],
            ["askNoteBroken", ASK_NOTE_BROKEN, "asknotebroken"],
        ];
        const shows = () => fieldShows(role);
        const notes = hangsOff(fold("What the notes say", (body) => {
            for (const [key, builtIn, tag] of texts) {
                const f = GUARD_FIELDS.find((g) => g.key === key);
                body.appendChild(fieldRow({ ...f, under: false }));
                body.appendChild(builtInRow(key, builtIn, f.label, tag, shows));
            }
        }), shows, "ask notes");
        return [fieldRow(role), notes];
    }
    function buildGuardCard() {
        const wrap = card("What it refuses to save", "A rewrite that fails one of these checks is thrown away, and the reply stays as it was. The Log says which check stopped it. Each one can be switched off.");
        for (const f of LIMIT_FIELDS.filter((f) => f.key === "maxGrowthPct" || f.key === "minShrinkPct"))
            wrap.appendChild(fieldRow(f));
        // Only the sanitizing check's tuning is folded; other dependent rows sit
        // under their switch.
        const softens = (f) => !!f.under && !!f.needs && f.needs.key === "guardSoften";
        for (const f of GUARD_FIELDS) {
            if (f.under)
                continue;
            wrap.appendChild(fieldRow(f));
            for (const c of GUARD_FIELDS)
                if (c.under && !softens(c) && c.needs && c.needs.key === f.key) {
                    wrap.appendChild(fieldRow(c));
                    if (c.key === "askNote")
                        for (const n of buildAskNotes())
                            wrap.appendChild(n);
                    if (c.key === "backupOwnSamplers")
                        wrap.appendChild(hangsOff(fold("Its sampler values", (body) => {
                            for (const sm of SAMPLER_FIELDS)
                                body.appendChild(samplerRow(sm, "backupSamplers"));
                        }), () => fieldShows(c) && !!cfg.backupOwnSamplers, "backup samplers"));
                }
        }
        // Built whole and hidden as one, so switches animate rather than rebuild.
        const tuning = GUARD_FIELDS.filter(softens);
        if (tuning.length)
            wrap.appendChild(hangsOff(fold("What counts as sanitizing", (body) => {
                // Each keeps the switch it waits on.
                for (const f of tuning)
                    body.appendChild(fieldRow({ ...f, under: false }));
            }), () => tuning.some((f) => fieldShows(f)), "softening tuning"));
        wrap.appendChild(hangsOff(warn("Every check on what the answer says is off. A refusal written by the model can now be saved over your reply, and the length limits are all that is left."), () => !cfg.guardRefusal && !cfg.guardPreamble && !cfg.guardSoften, "answer checks off warning"));
        return wrap;
    }
    // Phrases this chat repeats, listed on press, each can become a word swap or
    // go on Phrases to leave alone. Uses the {{overused}} count; no model is
    // asked.
    function askWorn() {
        if (lastChatId == null) {
            wornView = { state: "failed", id: "", chatId: null, list: [], found: 0, why: "No chat is open. Open a chat to see its phrases.", said: "" };
            paint(rowsShowing());
            return;
        }
        const id = newId();
        wornView = { state: "wait", id: id, chatId: lastChatId, list: [], found: 0, why: "", said: "" };
        send({ type: "list_worn", requestId: id, chatId: lastChatId });
        whenNoAnswer(() => wornView.id === id && wornView.state === "wait", () => {
            wornView = { ...wornView, state: "failed", why: "No answer came from the server. Try again in a moment." };
            paint(rowsShowing());
        });
        paint(rowsShowing());
    }
    function buildWornList() {
        const box = el("div", "arf-col arf-under");
        box.setAttribute("data-arf-worn", "1");
        box.appendChild(helpNote("Lists the phrases found in this chat now. Add one as a swap to take out its sentence, or leave it alone."));
        const top = el("div", "arf-row");
        const go = button(wornView.state === "done" || wornView.state === "failed" ? "Look again" : "Show this chat's worn phrases", false);
        go.setAttribute("data-arf-worn-go", "1");
        go.disabled = wornView.state === "wait";
        go.addEventListener("click", () => askWorn());
        top.appendChild(go);
        box.appendChild(top);
        const stale = wornView.state !== "idle" && wornView.chatId !== lastChatId;
        if (wornView.state === "wait")
            box.appendChild(note("Reading this chat..."));
        else if (stale)
            box.appendChild(note("This list was for another chat. Press Look again."));
        else if (wornView.state === "failed")
            box.appendChild(bad(wornView.why || "No answer came from the server. Try again in a moment."));
        else if (wornView.state === "done" && !wornView.found)
            box.appendChild(note(wornView.why || "No phrase is worn out in this chat yet."));
        if (wornView.said) {
            const said = note(wornView.said);
            said.setAttribute("data-arf-worn-said", "1");
            box.appendChild(said);
        }
        if (wornView.state !== "done" || stale)
            return hangsOff(box, "wornOn", "worn phrase list");
        for (const row of wornView.list) {
            const line = el("div", "arf-row arf-worn-row");
            line.setAttribute("data-arf-worn-row", row.phrase);
            const words = el("span", "arf-grow", "\u201c" + row.phrase + "\u201d, in " + row.replies + " replies");
            line.appendChild(words);
            const acts = el("div", "arf-row arf-worn-acts");
            line.appendChild(acts);
            const add = button("Add as a swap", false);
            add.setAttribute("data-arf-worn-add", "1");
            add.setAttribute("aria-label", "Add " + row.phrase + " as a swap");
            add.addEventListener("click", () => {
                const finds = [row.phrase].concat(row.forms.filter((f) => f && f !== row.phrase));
                const have = new Set();
                for (const w of Array.isArray(cfg.swaps) ? cfg.swaps : [])
                    for (const l of String(w.find || "").split("\n"))
                        if (l.trim())
                            have.add(l.trim().toLowerCase());
                const fresh = finds.filter((f) => !have.has(f.toLowerCase()));
                let said;
                if (!fresh.length)
                    said = "\u201c" + row.phrase + "\u201d is already in your word swaps.";
                else {
                    const one = { find: fresh.join("\n"), put: "", same: true, cut: "sentence", noTalk: true, exactCase: false, habit: false };
                    cfg.swaps = (Array.isArray(cfg.swaps) ? cfg.swaps : []).concat([one]);
                    persist(true);
                    said =
                        "Added \u201c" + row.phrase + "\u201d to your word swaps. It takes out the sentence, and leaves dialogue alone." +
                            (cfg.swapOn ? "" : " Word swaps is off, so it does nothing until you turn it on.");
                }
                wornView = { ...wornView, list: wornView.list.filter((r) => r !== row), said: said };
                paint(rowsShowing());
            });
            acts.appendChild(add);
            const fine = button("Leave alone", false);
            fine.setAttribute("data-arf-worn-fine", "1");
            fine.setAttribute("aria-label", "Leave " + row.phrase + " alone");
            fine.addEventListener("click", () => {
                // Stored as a list, so read it as one, or existing phrases merge.
                const now = Array.isArray(cfg.wornFine) ? cfg.wornFine.slice() : linesOf(String(cfg.wornFine || ""));
                if (now.indexOf(row.phrase) < 0)
                    now.push(row.phrase);
                cfg.wornFine = now;
                persist(true);
                wornView = {
                    ...wornView,
                    list: wornView.list.filter((r) => r !== row),
                    said: "\u201c" + row.phrase + "\u201d is now on Phrases to leave alone.",
                };
                paint(rowsShowing());
            });
            acts.appendChild(fine);
            box.appendChild(line);
        }
        return hangsOff(box, "wornOn", "worn phrase list");
    }
    function buildSafetyCard() {
        const wrap = card("Before it writes");
        for (const f of LIMIT_FIELDS.filter((f) => f.key !== "maxGrowthPct" && f.key !== "minShrinkPct" && f.key !== "toast")) {
            wrap.appendChild(fieldRow(f));
            if (f.key === "asSwipe")
                wrap.appendChild(buildSwipeChild());
            if (f.key === "wornFine")
                wrap.appendChild(buildWornList());
            if (f.key === "refineGreeting")
                wrap.appendChild(hangsOff(bad("The greeting is written by the card's author. A refine rewrites it, and can change its formatting or what it says. Put it back can undo it while Keep what a refine replaced is on."), "refineGreeting", "greeting warning"));
        }
        return wrap;
    }
    // Cut filler: sentences the Decision model is sure enough are filler are
    // removed whole.
    function buildFillerCard() {
        const wrap = card("Cut filler", "Sentences your Decision model is sure are filler are taken out of a reply. Nothing is rewritten.");
        wrap.setAttribute("data-arf-filler", "1");
        wrap.appendChild(fieldRow({
            key: "fillerOn",
            label: "Cut filler from each reply",
            type: "bool",
            hint: "Off by default. On, a reply's sentences go to your Decision connection in one call, which costs one Decision call per reply.",
        }));
        wrap.appendChild(cutAlone("filler"));
        // The connection first, with its problem line.
        wrap.appendChild(fieldRow(FILLER_CONNECTION));
        const fillerThen = " Until then, Cut filler cuts nothing.";
        const fillerProblem = bad(decisionProblem(fillerThen) || " ");
        fillerProblem.setAttribute("data-arf-decision", "filler");
        wrap.appendChild(hangsOff(fillerProblem, () => !!cfg.fillerOn && !!decisionProblem(fillerThen), "filler decision problem"));
        for (const f of FILLER_FIELDS) {
            wrap.appendChild(fieldRow(f));
            if (f.key === "fillerCheck")
                wrap.appendChild(builtInRow("fillerCheck", FILLER_CHECK, "What it asks about each sentence", "fillercheck", () => !!cfg.fillerOn));
            if (f.key === "fillerEndCheck")
                wrap.appendChild(builtInRow("fillerEndCheck", FILLER_END_CHECK, "What it asks about the end of a sentence", "fillerendcheck", () => !!cfg.fillerOn && !!cfg.fillerEnds));
        }
        const where = note("The Log shows each cut and how sure it was.");
        where.setAttribute("data-arf-filler-where", "1");
        where.setAttribute("data-arf-help", "1");
        wrap.appendChild(hangsOff(where, () => !!cfg.fillerOn && helpOn(), "filler connection note"));
        return wrap;
    }
    // Fresh names: swaps a stock name given to someone or somewhere new for one
    // from the backend's lists. The Decision model picks the kind and naming
    // tradition.
    function buildNamesCard() {
        const wrap = card("Fresh names", "Stock names a model gives the characters and places it makes up are changed to real names that fit. Names already in the story are kept.");
        wrap.setAttribute("data-arf-names", "1");
        wrap.appendChild(fieldRow({
            key: "namesOn",
            label: "Give new characters fresh names",
            type: "bool",
            hint: "Off by default. What it costs depends on How it works out each name.",
        }));
        wrap.appendChild(cutAlone("names"));
        wrap.appendChild(fieldRow(NAMES_ASK));
        wrap.appendChild(fieldRow(NAMES_BY));
        wrap.appendChild(fieldRow(NAMES_CONNECTION));
        const asks = () => !!cfg.namesOn && cfg.namesBy !== "free";
        const namesThen = " Until then, Fresh names changes only the names it can work out alone.";
        const namesProblem = bad(decisionProblem(namesThen) || " ");
        namesProblem.setAttribute("data-arf-decision", "names");
        wrap.appendChild(hangsOff(namesProblem, () => asks() && !!decisionProblem(namesThen), "names decision problem"));
        for (const f of NAMES_FIELDS) {
            wrap.appendChild(fieldRow(f));
            if (f.key === "namesList")
                wrap.appendChild(builtInRow("namesList", NAMES_LIST, "Stock names", "nameslist", () => !!cfg.namesOn));
            if (f.key === "namesWhat")
                wrap.appendChild(builtInRow("namesWhat", NAMES_WHAT, "What it asks about each name", "nameswhat", asks));
            if (f.key === "namesWhere")
                wrap.appendChild(builtInRow("namesWhere", NAMES_WHERE, "What it asks about the naming tradition", "nameswhere", asks));
        }
        wrap.appendChild(hangsOff(fold("Naming traditions", (body) => {
            body.appendChild(helpNote("The answers it can give. Each new name comes from one of the traditions ticked here."));
            body.appendChild(partsPicker("namesFrom", NAME_TRADITIONS));
        }), "namesOn", "names traditions"));
        const where = note("The Log shows each name changed, and why.");
        where.setAttribute("data-arf-help", "1");
        wrap.appendChild(hangsOff(where, () => !!cfg.namesOn && helpOn(), "names log note"));
        return wrap;
    }
    function buildSwapCard() {
        const wrap = card("Word swaps", "Words and phrases replaced in a reply with no model call, so they cost nothing.");
        wrap.appendChild(fieldRow({
            key: "swapOn",
            label: "Swap words in each reply",
            type: "bool",
            hint: "Off by default. On, the swaps below can be made. The two boxes above the tabs pick when: on every new reply, and with each refine.",
        }));
        wrap.appendChild(cutAlone("swaps"));
        wrap.appendChild(fieldRow({
            key: "swapAsk",
            label: "Ask before swapping",
            type: "bool",
            needs: { key: "swapOn" },
            under: true,
            hint: "Off by default. On, a reply's swaps wait for your yes, the same way Ask before saving a refine does.",
        }));
        wrap.appendChild(fieldRow({
            key: "swapCutMax",
            int: true,
            label: "Most of a reply a cut may take out (%)",
            type: "num",
            min: 1,
            max: 100,
            needs: { key: "swapOn" },
            under: true,
            hint: "30 by default. Counts swaps that take out a whole sentence or part of one up to its end. A reply is never emptied.",
        }));
        wrap.appendChild(fieldRow({
            key: "swapYours",
            label: "Leave words from your last message",
            type: "bool",
            needs: { key: "swapOn" },
            under: true,
            hint: "On by default. A word you wrote in the message a reply answers is not swapped in that reply.",
        }));
        wrap.appendChild(fieldRow(joinField("swapOn")));
        const under = hangsOff(el("div", "arf-col arf-under"), "swapOn", "word swaps");
        under.setAttribute("data-arf-swaps", "1");
        const list = el("div", "arf-col");
        under.appendChild(list);
        const swaps = () => (Array.isArray(cfg.swaps) ? cfg.swaps : []);
        // Each swap folds to one line, and a search shows matching swaps.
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
        const swapText = (one) => (String(one.find || "") + "\n" + String(one.put || "")).toLowerCase();
        const filterSwaps = () => {
            const all = swaps();
            const wanted = all.length >= SWAP_SEARCH_FROM;
            if (wanted && !searchRow.parentNode)
                under.insertBefore(searchRow, list);
            else if (!wanted && searchRow.parentNode)
                searchRow.remove();
            const q = wanted ? findBox.value.trim().toLowerCase() : "";
            let shown = 0;
            for (const row of Array.from(list.children)) {
                const one = row._arfSwap;
                if (!one)
                    continue;
                const hit = !q || swapText(one).indexOf(q) >= 0;
                row.hidden = !hit;
                if (hit)
                    shown++;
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
        const rowFor = (one) => {
            const box = el("div", "arf-block");
            box.setAttribute("data-arf-swap", "1");
            const save = (now) => {
                persist(now);
            };
            const area = (label, hint, part, mark) => {
                const col = el("div", "arf-col");
                const lab = labelRow({ label: label, hint: hint });
                col.appendChild(lab);
                const ta = document.createElement("textarea");
                ta.className = "arf-field";
                ta.rows = 2;
                ta.setAttribute("aria-label", label);
                ta.setAttribute(mark, "1");
                ta.value = String(one[part] || "");
                ta.addEventListener("input", () => {
                    one[part] = ta.value;
                    save(false);
                    const repaint = box._arfSwapHead;
                    if (repaint)
                        repaint();
                    if (part === "put")
                        reveal();
                });
                ta.addEventListener("blur", () => {
                    one[part] = ta.value;
                    save(true);
                });
                // Typing there goes through the box's own handlers.
                lab.appendChild(expandButton(label, ta));
                col.appendChild(ta);
                return col;
            };
            const tick = (label, hint, mark, read, write) => {
                const row = el("div", "arf-between");
                const left = el("div", "arf-labrow arf-grow");
                const tid = nextId();
                const tl = document.createElement("span");
                tl.className = "arf-lab";
                tl.id = tid + "-name";
                tl.textContent = label;
                left.appendChild(tl);
                const tq = hintButton(hint, label);
                if (tq)
                    left.appendChild(tq);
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
            box.appendChild(area("Find", "One word or phrase per line. Each is matched as whole words with capitals ignored unless Match capitals is on.", "find", "data-arf-swap-find"));
            box.appendChild(area("Put instead", "One choice per line, picked at random. Leave it empty to take the words out.", "put", "data-arf-swap-put"));
            const cutCol = hangsOff(el("div", "arf-col"), () => !String(one.put || "").trim(), "swap-cut");
            cutCol.setAttribute("data-arf-swap-cut-row", "1");
            cutCol.appendChild(labelRow({
                label: "What to take out",
                hint: "Only the words by default. The end of the sentence starts at the comma, dash, \"and\" or \"as\" before the words. From the words to the end takes them and the rest of the sentence.",
            }));
            const cutSel = document.createElement("select");
            cutSel.className = "arf-field";
            cutSel.setAttribute("aria-label", "What to take out");
            cutSel.setAttribute("data-arf-swap-cut", "1");
            for (const [value, text] of [
                ["words", "Only the words"],
                ["end", "The end of the sentence"],
                ["rest", "From the words to the end"],
                ["sentence", "The whole sentence"],
            ]) {
                const o = document.createElement("option");
                o.value = value;
                o.textContent = text;
                cutSel.appendChild(o);
            }
            cutSel.value = one.cut || "words";
            cutSel.addEventListener("change", () => {
                const v = cutSel.value;
                one.cut = v === "end" || v === "rest" || v === "sentence" ? v : "words";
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
            const q = hintButton("On by default. A word swapped in a chat gets the same choice in every later reply, so a name stays the same.", "Keep the same pick in a chat");
            if (q)
                left.appendChild(q);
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
            box.appendChild(tick("Leave dialogue alone", "Off by default. On, the words are left as they are inside quotation marks.", "data-arf-swap-notalk", () => one.noTalk === true, (on) => {
                one.noTalk = on;
            }));
            box.appendChild(tick("Match capitals", "Off by default. On, only words with the same capitals as typed are swapped, and the choice goes in as typed.", "data-arf-swap-case", () => one.exactCase === true, (on) => {
                one.exactCase = on;
            }));
            box.appendChild(tick("Only once it is a habit", "Off by default. On, the first use in a reply stays, unless one of the last 5 replies has it too.", "data-arf-swap-habit", () => one.habit === true, (on) => {
                one.habit = on;
            }));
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
                askFirst("swap:" + swaps().indexOf(one), {
                    title: "Delete swap",
                    message: "Delete " + named() + "? There is no undo.",
                    confirmLabel: "Delete",
                    variant: "danger",
                }, "Press Delete again to remove this swap.", () => {
                    foldAway(box, () => {
                        cfg.swaps = swaps().filter((x) => x !== one);
                        swapsOpen.delete(one);
                        box.remove();
                        persist(true);
                        filterSwaps();
                    });
                });
            });
            end.appendChild(drop);
            box.appendChild(end);
            const rest = el("div", "arf-col");
            while (box.firstChild)
                rest.appendChild(box.firstChild);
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
                const lines = (t) => String(t || "").split("\n").map((l) => l.trim()).filter(Boolean);
                const finds = lines(one.find);
                const puts = lines(one.put);
                const first = finds[0] || "(nothing to find yet)";
                const more = finds.length > 1 ? " and " + (finds.length - 1) + " more" : "";
                sum.textContent = first + more + " \u2192 " + (puts.length ? puts.join(", ") : "taken out");
                head.title = sum.textContent;
            };
            paintHead();
            box._arfSwapHead = paintHead;
            rest.hidden = !swapsOpen.has(one);
            head.addEventListener("click", () => {
                const open = !swapsOpen.has(one);
                if (open)
                    swapsOpen.add(one);
                else
                    swapsOpen.delete(one);
                paintHead();
                if (open) {
                    const wasHidden = rest.hidden;
                    rest.hidden = false;
                    unfold(rest, wasHidden);
                }
                else if (!rest.hidden) {
                    foldAway(rest, () => {
                        if (!swapsOpen.has(one))
                            rest.hidden = true;
                    });
                }
            });
            box.appendChild(head);
            box.appendChild(rest);
            box._arfSwap = one;
            return box;
        };
        for (const one of swaps())
            list.appendChild(rowFor(one));
        filterSwaps();
        add.addEventListener("click", () => {
            const one = { find: "", put: "", same: true, cut: "words", noTalk: false, exactCase: false, habit: false };
            cfg.swaps = swaps().concat([one]);
            swapsOpen.add(one);
            if (findBox.value) {
                findBox.value = "";
                swapSearch = "";
            }
            const box = rowFor(one);
            box.hidden = true;
            list.appendChild(box);
            box.hidden = false;
            unfold(box, true, undefined, true);
            persist(true);
            filterSwaps();
            // Focus only with a mouse; on touch it opens the keyboard.
            let touchy = lastPointer === "touch";
            try {
                if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches)
                    touchy = true;
            }
            catch (_) { }
            const first = box.querySelector("textarea");
            if (first && !touchy)
                try {
                    first.focus({ preventScroll: true });
                }
                catch (_) { }
        });
        const foot = el("div", "arf-row");
        foot.appendChild(add);
        under.appendChild(foot);
        wrap.appendChild(under);
        return wrap;
    }
    // Patterns the backend could not compile.
    let shieldBad = [];
    let historyBad = [];
    let retryAt = 0;
    let retryOf = 0;
    // When the busy-provider retry wait ends, and which wait this is.
    let waitUntil = 0;
    let waitAt = 0;
    let waitOf = 0;
    // The gap between automatic refines, not a provider refusal.
    let waitGap = false;
    function buildLiveCard() {
        const st = statusLine();
        const wrap = card("Right now", undefined, st.tone === "busy" ? "working" : st.text);
        const rows = [];
        rows.push(["Chat", lastChatId == null ? "none open" : String(lastChatId).slice(0, 8)]);
        rows.push(["Refines saved", String(tally.saved)]);
        rows.push(["Rewrites dropped", String(tally.dropped)]);
        rows.push(["Put back", String(tally.undone)]);
        if (lastRun)
            rows.push([
                "Last refine took",
                (lastRun.ms / 1000).toFixed(1) + " seconds, " + (lastRun.ok ? "saved" : "dropped"),
            ]);
        // Actual usage, including dropped rewrites, which were still paid for.
        if (lastUsed) {
            // The same words as the price names.
            rows.push([
                "Last refine used",
                tokenWord(lastUsed.sent, lastUsed.counted) +
                    " input, " +
                    tokenWord(lastUsed.back, lastUsed.counted) +
                    " output",
            ]);
            // The backend's cost when sent, since passes can use different prices.
            const spent = lastUsed.cost != null ? lastUsed.cost : costOf(lastUsed.sent, lastUsed.back);
            if (hasPrices() || spent > 0)
                rows.push(["Last refine cost", "about " + money(spent)]);
        }
        for (const [k, v] of rows) {
            const r = el("div", "arf-between");
            r.appendChild(el("span", "arf-note", k));
            r.appendChild(el("span", "arf-lab arf-mono", v));
            wrap.appendChild(r);
        }
        // Per-pass results of the last chain, folded.
        if (lastSteps.length > 1) {
            wrap.appendChild(el("div", "arf-rule"));
            wrap.appendChild(fold("What each pass changed", (body) => {
                body.appendChild(changedHead("Each pass, before and after"));
                for (let i = 0; i < lastSteps.length; i++) {
                    const one = lastSteps[i];
                    const head = el("div", "arf-between");
                    head.appendChild(el("span", "arf-lab arf-grow", i + 1 + ". " + one.name + (one.setup ? ", on " + one.setup : "")));
                    const by = one.after.length - one.before.length;
                    head.appendChild(el("span", "arf-pill arf-mono", by === 0 ? "no change in length" : (by > 0 ? "+" : "") + by + (Math.abs(by) === 1 ? " character" : " characters")));
                    body.appendChild(head);
                    body.appendChild(diffWell(one.before, one.after));
                }
            }));
        }
        if (drops.size) {
            wrap.appendChild(el("div", "arf-rule"));
            wrap.appendChild(el("div", "arf-note", "Why rewrites were dropped"));
            const seen = Array.from(drops.values()).sort((a, b) => b.n - a.n);
            for (const one of seen.slice(0, 6)) {
                const r = el("div", "arf-between");
                r.style.alignItems = "flex-start";
                const why = el("span", "arf-note arf-grow", one.why);
                // A host error can be one unbroken string.
                why.style.overflowWrap = "anywhere";
                why.style.minWidth = "0";
                r.appendChild(why);
                r.appendChild(el("span", "arf-pill arf-mono", String(one.n)));
                wrap.appendChild(r);
            }
        }
        return wrap;
    }
    // The second model's answers on the last reply as bars against the line.
    // Session only.
    function buildJevCard() {
        const last = jevLast;
        const wrap = card("What " + whoName() + " decided", undefined, last
            ? last.test
                ? last.failed ? "test failed" : "test"
                : last.after
                    ? last.failed ? "could not check" : last.refine ? "refined again" : "rewrite kept"
                    : last.failed ? "could not decide" : last.refine ? "refined" : "left alone"
            : undefined);
        wrap.setAttribute("data-arf-jevcard", "1");
        if (!last) {
            wrap.appendChild(note("Nothing yet. After " + whoName() + " reads a reply, each check and its score is shown here."));
            return wrap;
        }
        const when = new Date(last.at).toTimeString().slice(0, 8);
        const who = WhoName() + (last.model ? " (" + last.model + ")" : "");
        if (last.test) {
            wrap.setAttribute("data-arf-jevtest", last.failed ? "failed" : "ok");
            wrap.appendChild((last.failed ? bad : note)(last.failed
                ? "The test at " + when + " failed: " + last.why + "."
                : who + " answered the test at " + when + ". The test is one made-up question, not a reply from your chat. The cat does knock things off the table, so a score near 100% is right."));
            if (last.test.through) {
                const sent = note("Asked through the Decision connection " + last.test.through + ".");
                sent.setAttribute("data-arf-jevsent", "1");
                sent.style.overflowWrap = "anywhere";
                wrap.appendChild(sent);
            }
        }
        else if (last.after) {
            wrap.appendChild((last.failed ? warn : note)(last.failed
                ? who + " could not read the rewrite at " + when + ": " + last.why + ". The rewrite was kept."
                : who + " read a rewrite at " + when + ". A check at " + last.over + "% or more means one more refine." +
                    (last.refine ? " At least one did, so the reply was refined once more." : " None did, so the rewrite was kept.")));
        }
        else {
            wrap.appendChild((last.failed ? warn : note)(last.failed
                ? who + " could not decide at " + when + ": " + last.why + ". The reply was refined anyway."
                : who + " read a reply at " + when + ". A check at " + last.over + "% or more means refine." +
                    (last.refine ? " At least one did, so the reply was refined." : " None did, so the reply was left alone.")));
            // A missed problem can still be refined from the message.
            if (!last.failed && !last.refine) {
                const wrong = note(WhoName() + " can be wrong. To refine this reply anyway, press the refine button on the message. If it keeps missing one kind of problem, lower " +
                    "Refine when a check reaches or add an example to that check.");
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
        if (last.cost > 0)
            wrap.appendChild(note("Cost " + last.cost.toFixed(6) + "."));
        else if (last.test && !last.failed)
            wrap.appendChild(note("The provider reported no cost for it."));
        const t = jevTally;
        const sum = note("Since this page opened, " + whoName() + " read " + t.read + (t.read === 1 ? " reply" : " replies") +
            " and left " + t.spared + " alone, so " + t.spared + (t.spared === 1 ? " refine was" : " refines were") + " not paid for." +
            (t.failed ? " It could not decide on " + t.failed + ", and those were refined." : "") +
            (t.rechecked
                ? " It read " + t.rechecked + (t.rechecked === 1 ? " rewrite" : " rewrites") + " and sent " + t.again + " back for one more refine."
                : "") +
            (t.cost > 0 ? " It cost " + t.cost.toFixed(6) + " in all." : ""));
        sum.setAttribute("data-arf-jevtally", "1");
        // Only once a real reply is counted, not a test.
        if (t.read > 0)
            wrap.appendChild(sum);
        const rowB = el("div", "arf-row");
        const clear = button("Clear", false);
        clear.addEventListener("click", () => {
            leaveThen(Array.from(wrap.children).filter((c) => !c.classList.contains("arf-cardh")));
            jevLast = null;
            jevTally.read = jevTally.spared = jevTally.failed = jevTally.cost = jevTally.rechecked = jevTally.again = 0;
            paint();
        });
        rowB.appendChild(clear);
        wrap.appendChild(rowB);
        return wrap;
    }
    // What the model wrote outside the last rewrite, kept after the before and
    // after replaces it on the page.
    function buildNotesCard() {
        const wrap = card("What the model said outside the rewrite", undefined, keptNotes ? (keptNotes.ok ? "saved" : "dropped") : undefined);
        if (!keptNotes) {
            wrap.appendChild(note(asksForWorking()
                ? "Nothing yet. The working from the last refine that finishes is shown here, and a refine you stop leaves what is already here alone."
                : "Nothing yet. The prompt you are on does not ask the model for its working, but anything it writes outside its rewrite shows here, such as why it left a passage as it was."));
            return wrap;
        }
        const when = new Date(keptNotes.at).toTimeString().slice(0, 8);
        const whose = keptNotes.mine ? "your draft" : "a reply";
        wrap.appendChild((keptNotes.ok ? note : warn)(keptNotes.ok
            ? "From the refine of " + whose + " at " + when + "."
            : "From the refine of " + whose + " at " + when +
                ", whose rewrite was dropped: " + keptNotes.why + "."));
        const well = el("div", "arf-well arf-mono arf-scroll");
        well.setAttribute("data-arf-kept", "1");
        well.textContent = readable(keptNotes.text);
        wrap.appendChild(well);
        const row = el("div", "arf-row");
        const copy = button("Copy", false);
        // Copy what is shown, without tags.
        copy.addEventListener("click", () => {
            copyText(keptNotes ? readable(keptNotes.text) : "");
        });
        const big = button("Expand", false);
        big.setAttribute("aria-label", "Read the working at full size");
        big.setAttribute("data-arf-btn", "Expand");
        big.addEventListener("click", () => {
            openBig("What the model said outside the rewrite", keptNotes ? readable(keptNotes.text) : "");
        });
        const clear = button("Clear", false);
        clear.addEventListener("click", () => {
            leaveThen(Array.from(wrap.children).filter((c) => !c.classList.contains("arf-cardh")));
            keptNotes = null;
            paint();
        });
        row.appendChild(copy);
        row.appendChild(big);
        row.appendChild(clear);
        wrap.appendChild(row);
        return wrap;
    }
    function buildActivityCard() {
        const showsLine = (a) => !a.kind || partOn("logShow", a.kind);
        const shown = activity.filter(showsLine);
        const hidden = activity.length - shown.length;
        const wrap = card("What it has been doing", undefined, activity.length ? String(shown.length) + (hidden ? " shown, " + hidden + " hidden" : "") : undefined);
        // Copy takes every line, hidden ones too. Same layout in all three
        // extensions.
        const top = el("div", "arf-row");
        const copyLog = button("Copy", false);
        copyLog.addEventListener("click", () => {
            copyText("Auto Refine v" + VERSION + "\n" +
                (activity.length
                    ? activity.map((a) => new Date(a.at).toTimeString().slice(0, 8) + "  " + a.text).join("\n")
                    : "The log is empty."));
        });
        const clear = button("Clear the log", false);
        clear.className += " arf-danger";
        clear.addEventListener("click", () => {
            leaveThen(allOnTab("[data-arf-logline]").filter((n) => !n.hidden));
            activity.length = 0;
            drops.clear();
            tally.saved = 0;
            tally.dropped = 0;
            tally.undone = 0;
            lastRun = null;
            log("setup", "cleared the log", true);
            comesIn = "log";
            paint();
        });
        top.appendChild(copyLog);
        top.appendChild(clear);
        wrap.appendChild(top);
        if (!activity.length)
            wrap.appendChild(note("Nothing yet."));
        else
            wrap.appendChild(hangsOff(note("Every line here is of a kind you hid."), () => !activity.some(showsLine), "every log line hidden"));
        // Every line is built and hidden by kind, each named so a rebuild finds it.
        activity.forEach((a, i) => {
            const row = el("div", "arf-row arf-note arf-mono");
            row.setAttribute("data-arf-logline", a.kind || "other");
            row.appendChild(el("span", "arf-when", new Date(a.at).toTimeString().slice(0, 8)));
            row.appendChild(el("span", "arf-said arf-grow" + (a.good ? "" : " arf-dim"), a.text));
            hangsOff(row, () => showsLine(a), "log line " + a.at + " " + i);
            wrap.appendChild(i ? row : opensIn(row, "log"));
        });
        // Hidden kinds are still kept and reported.
        wrap.appendChild(fold("Show in the Log", (body) => {
            body.appendChild(partsPicker("logShow", LOG_KINDS, true));
            body.appendChild(helpNote("Every kind is shown by default. Copy copies every line, shown or not."));
        }));
        return wrap;
    }
    // Debug info, laid out the same in all three extensions. The report draft is
    // kept so a repaint keeps edits.
    let debugDraft = "";
    let debugSaid = null;
    function buildDebugCard() {
        const wrap = card("Debug info", "Optional. Adding this to a bug report helps show exactly what went wrong. Nothing leaves your device until you paste it. It never includes what your blocks say, only their names, roles and macros.");
        const parts = el("div", "arf-col");
        for (const p of DEBUG_PARTS) {
            const row = el("div", "arf-between");
            row.appendChild(el("span", "arf-lab arf-grow", p.label));
            const box = document.createElement("input");
            box.type = "checkbox";
            box.className = "arf-box";
            box.checked = partOn("debugParts", p.id);
            box.setAttribute("data-arf-part", "debugParts:" + p.id);
            box.setAttribute("aria-label", p.label);
            box.addEventListener("change", () => setPart("debugParts", p.id, !!box.checked));
            row.appendChild(box);
            parts.appendChild(row);
        }
        wrap.appendChild(parts);
        const area = document.createElement("textarea");
        area.className = "arf-field arf-mono";
        area.rows = 8;
        area.spellcheck = false;
        area.value = debugDraft;
        area.placeholder = "Press Build preview to fill this, then edit out anything private before copying.";
        area.setAttribute("aria-label", "Debug info");
        area.setAttribute("data-arf-debug", "1");
        // So a repaint restores the cursor.
        area.setAttribute("data-arf-field", "debug");
        area.addEventListener("input", () => {
            debugDraft = area.value;
        });
        const said = saidNote("debug", debugSaid || "");
        said.setAttribute("role", "status");
        said.hidden = !debugSaid;
        const say = (text, brief, wrong = false) => {
            debugSaid = text;
            sayIn(said, "debug", text, brief, () => (debugSaid = null), wrong);
        };
        const fill = () => {
            debugDraft = debugText();
            area.value = debugDraft;
        };
        const row = el("div", "arf-row");
        const build = button("Build preview", false);
        build.addEventListener("click", () => {
            fill();
            say("Built. Edit anything you want to remove, then Copy.", false);
        });
        // Opens what the box holds; only Build preview builds a report.
        const big = button("Expand", false);
        big.setAttribute("aria-label", "Open Debug info at full size");
        big.addEventListener("click", () => {
            openBig("Debug info", area.value, (text) => {
                debugDraft = text;
                area.value = text;
            });
        });
        const copy = button("Copy", true);
        copy.addEventListener("click", () => {
            if (!area.value.trim()) {
                say("Nothing to copy yet. Press Build preview first.", false, true);
                return;
            }
            copyOk(area.value).then((ok) => {
                if (ok)
                    log("setup", "copied debug info", true);
                say(ok ? "Copied. You can paste it into a bug report." : "Could not copy here. Select the text and copy it by hand.", ok, !ok);
            });
        });
        row.appendChild(build);
        row.appendChild(big);
        row.appendChild(copy);
        wrap.appendChild(row);
        wrap.appendChild(area);
        wrap.appendChild(said);
        return wrap;
    }
    // A copy that reports success, for parts with their own status line.
    function copyOk(text) {
        return new Promise((done) => {
            try {
                const nav = globalThis.navigator;
                if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
                    nav.clipboard.writeText(text).then(() => done(true), () => done(fallbackCopy(text)));
                    return;
                }
            }
            catch (_) { }
            done(fallbackCopy(text));
        });
    }
    // Yes or no only, so the report carries no address or port.
    function securePageLine() {
        let https = false;
        let secure = false;
        try {
            https = location.protocol === "https:";
            secure = !!window.isSecureContext;
        }
        catch (_) { }
        return "secure page: " + (https ? "yes (https)" : secure ? "yes (Lumiverse is on this device)" : "no (plain http, reached over the network)");
    }
    // Settings and counts, never your writing, so it is safe to post.
    function debugText() {
        const on = (id) => partOn("debugParts", id);
        const lines = [];
        lines.push("Auto Refine v" + VERSION + " debug info");
        lines.push("backend: " +
            (!backendVersion
                ? "has not answered"
                : backendVersion === VERSION
                    ? "the same version"
                    : backendVersion + ", which is not the version above"));
        lines.push("time: " + localStamp(new Date()));
        // Lumiverse's version, where the host provides it.
        let host = "";
        try {
            host = String((ctx.host && ctx.host.lumiverseVersion) || "");
        }
        catch (_) { }
        lines.push("lumiverse: " + (host ? "v" + host.replace(/^v/, "") : "not reported by this Lumiverse"));
        lines.push(securePageLine());
        if (on("chat")) {
            lines.push("");
            lines.push("[where]");
            lines.push("chat open: " +
                (outsideAnyChat() ? "no, outside a chat" : lastChatId == null ? "not known yet" : "yes"));
            lines.push("character: " + (character ? "named" : nameWithheld ? "withheld, no permission" : "none"));
            lines.push("off in this chat: " + (chatIsOff(lastChatId) ? "yes" : "no"));
            lines.push("chats switched off: " + chatsOff.length);
        }
        if (on("settings")) {
            lines.push("");
            lines.push("[settings]");
            lines.push("on: " + (cfg.enabled ? "yes" : "no") + ", automatic: " + (cfg.refineOn ? "yes" : "no") + ", swaps and cuts automatic: " + (cfg.swapAuto ? "yes" : "no") + ", swaps and cuts with a refine: " + (cfg.swapRefine ? "yes" : "no"));
            lines.push("connection: " +
                (cfg.connectionId ? "picked" : "none picked, so the one the chat's replies use") +
                ", connections seen: " +
                connections.length);
            lines.push("other connection after a refusal: " +
                (cfg.backupOn ? "on, " + (cfg.backupConnection ? "picked" : "the one the chat's replies use") : "off"));
            lines.push("thinking: " +
                cfg.thinkingMode +
                (cfg.thinkingMode === "custom" ? " (" + cfg.thinkingEffort + ")" : "") +
                ", timeout: " +
                (waitCap() ? waitCap() + "s" : "off"));
            lines.push("chat history: " +
                cfg.contextMessages +
                " messages, " +
                cfg.maxHistoryTokens +
                " tokens; lore " +
                cfg.maxLoreTokens +
                " tokens; thinking " +
                (cfg.maxThinkingTokens ? cfg.maxThinkingTokens + " tokens" : "all"));
            const set = SAMPLER_FIELDS.filter((f) => cfg.samplers && cfg.samplers[f.id] != null && cfg.samplers[f.id] !== "");
            lines.push("samplers: " + (set.length ? set.map((f) => f.id + "=" + cfg.samplers[f.id]).join(", ") : "all default"));
            lines.push("limits: grow " +
                cfg.maxGrowthPct +
                "%, shrink " +
                cfg.minShrinkPct +
                "%, keep original " +
                (cfg.keepOriginal ? "yes" : "no") +
                ", ask first " +
                (cfg.confirmBeforeSave ? "yes" : "no"));
            lines.push("protect markup: " +
                (cfg.protectOn ? "yes" : "no") +
                ", protect thinking: " +
                (cfg.protectThinking ? "yes" : "no") +
                ", answer in tags: " +
                (cfg.wrapOutput ? "yes" : "no") +
                ", answer with edits: " +
                (cfg.answerEdits ? "yes" : "no"));
            lines.push("what to refine: " + String(cfg.refineSide || "both"));
            lines.push("your own messages: refined only when you ask, never automatically");
            lines.push("widget: " +
                (cfg.widgetOn ? (widgetFailed ? "on but refused" : "on") : "off") +
                ", input bar: " +
                (cfg.inputRefine ? "on" : "off") +
                ", sound: " +
                (cfg.soundOn ? (hasSound() ? "on" : "on but none chosen") : "off"));
            lines.push("presets saved: " + presets.length);
            lines.push("");
            lines.push("[second model]");
            const two = cfg.judgeMode === "two";
            lines.push("in use: " + (two ? "yes" : "no") + " (judgeMode " + JSON.stringify(cfg.judgeMode) + ")");
            if (two) {
                const use = decisionInUse();
                lines.push("Decision connection: " +
                    (cfg.judgeConnection ? "one picked" : "the default") +
                    (use ? ", provider " + JSON.stringify(use.provider) + ", model " + JSON.stringify(use.model) + (use.hasKey ? "" : ", no key saved") : ", not found") +
                    " (list " + decisions.state + ")");
                lines.push("refine when a check reaches: " + cfg.judgeOver + "% (judgeOver, default " + CONFIG.judgeOver + ")");
                const checks = String(cfg.judgeChecks || "").split("\n").filter((l) => l.trim()).length;
                lines.push("checks: " + checks + (sameAsWas(cfg.judgeChecks, CONFIG.judgeChecks) ? ", the built-in list" : ", your own list"));
                lines.push("reads before the refine: " + (cfg.judgeBefore ? "yes" : "no") +
                    ", reads the rewrite: " + (cfg.judgeAfter ? "yes" : "no") +
                    ", worn phrases check: " + (cfg.judgeWorn ? "yes" : "no") +
                    ", on a button press too: " + (cfg.judgeByHand ? "yes" : "no"));
            }
            // Non-default settings by code name, with defaults.
            const changed = Object.keys(CONFIG).filter((k) => !sameAsWas(cfg[k], CONFIG[k]));
            lines.push("");
            lines.push("[changed from the default, " + changed.length + " of " + Object.keys(CONFIG).length + "]");
            for (const k of changed)
                lines.push("  " + k + ": " + reportValue(k, cfg[k]) + " (default: " + reportValue(k, CONFIG[k]) + ")");
            lines.push("every other setting is at its default for " + VERSION);
        }
        if (on("prompt")) {
            lines.push("");
            lines.push("[prompt shape]");
            const list = blockList("blocks");
            const yours = blockList("userBlocks");
            lines.push("blocks: " + list.length + ", on: " + list.filter((b) => b.on).length);
            lines.push("own-messages prompt: " +
                (Array.isArray(cfg.userBlocks) && cfg.userBlocks.length
                    ? yours.length + (yours.length === 1 ? " block of your own" : " blocks of your own")
                    : "the default"));
            for (const b of list) {
                // Names, roles and macros only, never block text.
                const found = String(b.text || "").match(/\{\{\s*[a-z_]+\s*\}\}/gi) || [];
                lines.push("  " +
                    (b.on ? "on " : "off") +
                    " " +
                    b.role.padEnd(9) +
                    " " +
                    String(b.name || b.id).slice(0, 28).padEnd(28) +
                    " " +
                    String(b.text || "").length +
                    " chars" +
                    (found.length ? "  " + found.join(" ") : ""));
            }
            if (noTurn())
                lines.push("  NOTE: no block carries {{message}}");
            if (!holdsTurn(yours))
                lines.push("  NOTE: the own-messages prompt carries no {{message}}");
        }
        if (on("counts")) {
            lines.push("");
            lines.push("[counts this session]");
            lines.push("saved: " + tally.saved + ", dropped: " + tally.dropped + ", put back: " + tally.undone);
            if (lastRun)
                lines.push("last refine: " +
                    (lastRun.ms / 1000).toFixed(1) +
                    "s, " +
                    (lastRun.ok ? "saved" : "dropped: " + lastRun.why));
            if (drops.size) {
                lines.push("drops by reason:");
                for (const one of Array.from(drops.values()).sort((a, b) => b.n - a.n))
                    lines.push("  " + one.n + "x " + one.why);
            }
        }
        if (on("log") && activity.length) {
            lines.push("");
            // The same names as LOG_KINDS.
            lines.push("[recent, newest first]");
            for (const a of activity)
                lines.push("  " + new Date(a.at).toTimeString().slice(0, 8) + " [" + a.kind + "] " + a.text);
        }
        if (on("browser")) {
            lines.push("");
            lines.push("[browser]");
            try {
                const nav = globalThis.navigator;
                lines.push("agent: " + String((nav && nav.userAgent) || "unknown"));
                lines.push("screen: " +
                    String(globalThis.innerWidth || "?") +
                    "x" +
                    String(globalThis.innerHeight || "?") +
                    ", touch: " +
                    (nav && nav.maxTouchPoints > 0 ? "yes" : "no"));
            }
            catch (_) {
                lines.push("agent: could not be read");
            }
        }
        if (lines.length <= 2)
            lines.push("", "Nothing is switched on under Debug info.");
        return lines.join("\n");
    }
    // Only a failed copy notifies, since the OS reports success.
    function copyText(text) {
        const failed = () => {
            if (!fallbackCopy(text))
                toast("Could not copy here. Select the text and copy it by hand.", true, "warning");
        };
        try {
            const nav = globalThis.navigator;
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
                nav.clipboard.writeText(text).catch(failed);
                return;
            }
        }
        catch (_) { }
        failed();
    }
    // For no clipboard API, or a refusal for lack of a user gesture.
    function fallbackCopy(text) {
        try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0";
            // Read-only, so selecting does not raise a phone keyboard.
            ta.readOnly = true;
            document.body.appendChild(ta);
            ta.select();
            let ok = false;
            try {
                ok = !!document.execCommand("copy");
            }
            catch (_) { }
            document.body.removeChild(ta);
            return ok;
        }
        catch (_) {
            return false;
        }
    }
    // ---- Setup ----
    // Granted permissions say so in one line; each refused one names its cost
    // once.
    function buildPermsCard() {
        const gone = missing();
        const wrap = card("What it is allowed to do", undefined, granted ? (gone.length ? gone.length + " refused" : "all granted") : "asking");
        if (!granted) {
            wrap.appendChild(note("Waiting for Lumiverse to say which permissions are granted. This usually takes a moment."));
            return wrap;
        }
        if (!gone.length) {
            wrap.appendChild(notice("good", "Everything it asks for is granted, so nothing here is held back."));
            return wrap;
        }
        // The two required ones are shown as errors, the rest plainly.
        for (const p of gone)
            wrap.appendChild(p.fatal
                ? bad(p.label + " is refused. " + p.without)
                : warn(p.label + " is refused. " + p.without));
        wrap.appendChild(note("Grant any of these in Lumiverse's own extension settings. Nothing here needs a reload: the panel notices the moment one changes."));
        wrap.appendChild(fold("What each one is for", (body) => {
            for (const p of PERMS) {
                const row = el("div", "arf-between");
                row.appendChild(el("span", "arf-lab arf-grow", p.label));
                row.appendChild(el("span", "arf-pill", hasPerm(p.id) ? "granted" : "refused"));
                body.appendChild(row);
                // Lowercase only the first letter, since the text can name a setting.
                body.appendChild(note(p.why + " Without it: " + p.without.charAt(0).toLowerCase() + p.without.slice(1)));
            }
        }));
        return wrap;
    }
    // Updates the card in place on a switch, before the rebuild.
    let chatCardNow = null;
    function chatsChanged() {
        if (chatCardNow) {
            try {
                chatCardNow();
            }
            catch (_) { }
        }
        reveal();
        settle();
        syncExtrasSoon();
    }
    function buildChatCard() {
        const known = lastChatId != null;
        const temp = isTemporary(lastChatId);
        const wrap = card("This chat", undefined, temp ? "temporary" : undefined);
        const top = el("div", "arf-between");
        top.appendChild(el("span", "arf-lab arf-grow", known && character ? "This chat, with " + character : "This chat"));
        const act = button(chatIsOff(lastChatId) ? "Turn on here" : "Turn off here", false);
        act.disabled = !known;
        act.style.opacity = known ? "1" : "0.45";
        act.style.cursor = known ? "pointer" : "not-allowed";
        act.addEventListener("click", () => setChatOff(lastChatId, !chatIsOff(lastChatId)));
        top.appendChild(act);
        wrap.appendChild(top);
        // Say why there is no name: a refused characters permission differs from no
        // card.
        if (known && !character) {
            const who = nameWithheld
                ? "This chat has a character on it. Its name needs the characters permission, which is not granted."
                : temp
                    ? "This is a temporary chat, so there is no character card to send. A refine goes without that block, which is what you want here: there is no character voice to keep."
                    : "This chat has no character card on it, which is fine: a refine just goes without that block.";
            wrap.appendChild(note(who));
        }
        const words = () => {
            const off = chatIsOff(lastChatId);
            return !known
                ? outsideAnyChat()
                    ? "You are not in a chat. Open one and this switch comes back."
                    : "Waiting to be told which chat you are in."
                : off
                    ? temp
                        ? "Auto Refine is off in this temporary chat. Every other chat carries on as it is. This lasts while the chat is open and is not remembered, since the chat itself is not kept."
                        : "Auto Refine is switched off in this chat. Every other chat carries on as it is."
                    : temp
                        ? "Switch Auto Refine off for this temporary chat. It lasts while the chat is open and is not remembered, since the chat itself is not kept."
                        : "Leave one chat completely alone while every other chat carries on.";
        };
        const said = note(words());
        wrap.appendChild(said);
        const count = (n) => n + " chat" + (n === 1 ? "" : "s") + " switched off";
        const row = hangsOff(el("div", "arf-between"), () => chatsOff.length > 0, "chats-off");
        row.setAttribute("data-arf-chats-off", "");
        const howMany = el("span", "arf-note arf-grow", count(chatsOff.length));
        row.appendChild(howMany);
        const all = button("Turn them all back on", false);
        all.addEventListener("click", () => {
            chatsOff = [];
            saveChatsOff();
            chatsChanged();
        });
        row.appendChild(all);
        wrap.appendChild(row);
        chatCardNow = () => {
            if (!wrap.isConnected)
                return;
            act.textContent = chatIsOff(lastChatId) ? "Turn on here" : "Turn off here";
            const now = words();
            if (said.textContent !== now) {
                said.textContent = now;
                if (!noMotion() && typeof said.animate === "function")
                    said.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
            }
            if (chatsOff.length)
                howMany.textContent = count(chatsOff.length);
        };
        return wrap;
    }
    function buildAlertCard() {
        const wrap = card("When a refine finishes", "How you find out, other than the tab's badge.");
        wrap.appendChild(fieldRow({
            key: "popup",
            label: "Show the before and after on screen",
            type: "bool",
            hint: "On by default. A card shows the reply before and after the refine, with a button to put it back.",
        }));
        // The real card with made-up text; nothing is sent or changed.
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
                    back: () => { },
                });
            });
            tryIt.appendChild(show);
            tryIt.appendChild(helpNote("Made-up text. Nothing is refined or sent."));
            wrap.appendChild(tryIt);
        }
        wrap.appendChild(fieldRow(FIELD_BY_KEY.toast));
        wrap.appendChild(fieldRow({
            key: "soundOn",
            label: "Play a sound",
            type: "bool",
            hint: "Off by default. Plays a short built-in sound, or a sound file you add below.",
        }));
        const sound = hangsOff(el("div", "arf-col"), "soundOn");
        {
            if (!hasSound())
                sound.appendChild(note("Using the built-in blip. Attach a file or paste a link below to use your own."));
            const attached = /^data:/.test(String(cfg.soundUrl || ""));
            const picker = document.createElement("input");
            picker.type = "file";
            picker.setAttribute("data-arf-file", "sound");
            picker.accept = "audio/*";
            picker.style.display = "none";
            picker.addEventListener("change", () => {
                const file = picker.files && picker.files[0];
                picker.value = "";
                if (!file)
                    return;
                if (file.size > SOUND_MAX) {
                    soundSaid = sayWrong("sound", "That file is " +
                        Math.round(file.size / 1024) +
                        "KB, over the " +
                        Math.round(SOUND_MAX / 1024) +
                        "KB limit. A short notification sound is well under it.", () => (soundSaid = null));
                    paint();
                    return;
                }
                readFileAsDataUrl(file, (url) => {
                    if (!url || !/^data:audio\//.test(url)) {
                        soundSaid = sayWrong("sound", "That file could not be read as audio.", () => (soundSaid = null));
                    }
                    else {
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
                }
                catch (_) {
                    soundSaid = sayWrong("sound", "The browser would not open a file picker.", () => (soundSaid = null));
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
            sound.appendChild(note("An attached file is held with your settings as text, so it has to be small: " +
                Math.round(SOUND_MAX / 1024) +
                "KB at most. A link is not, and is the better answer for anything bigger."));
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
                // Only loadable http(s) or audio data URLs.
                if (!/^https?:\/\//i.test(v) && !/^data:audio\//i.test(v)) {
                    soundSaid = sayWrong("sound", "That does not look like a link. It has to start with http:// or https://.", () => (soundSaid = null));
                    paint();
                    return;
                }
                cfg.soundUrl = v;
                persist(true);
                soundSaid = sayLine("sound", "Using that link.", true, () => (soundSaid = null));
                paint();
            });
            sound.appendChild(link);
            if (attached)
                sound.appendChild(note("A file is attached. Clear it above to use a link instead."));
            sound.appendChild(fieldRow({
                key: "soundVolume",
                int: true,
                label: "How loud (%)",
                type: "num",
                min: 0,
                max: 100,
                hint: "100 plays at your device's own volume. Lower is quieter.",
            }));
            if (soundSaid) {
                sound.appendChild(saidNote("sound", soundSaid));
            }
        }
        wrap.appendChild(sound);
        return wrap;
    }
    // Point and hold picker for a selector. The drawer is closed through
    // Lumiverse, the held box or arrow becomes the selector, and the drawer
    // reopens on this tab. A hold, so the page keeps working, as in Auto Retry.
    // HOLD_PICK_MS is in milliseconds.
    const HOLD_PICK_MS = 500;
    // In pixels: further is a drag.
    const HOLD_PICK_SLIP = 10;
    // For teardown.
    let stopPicking = null;
    disposers.push(() => {
        if (stopPicking)
            stopPicking();
    });
    // Kept until the next Test or pick, since the card is rebuilt when the drawer
    // opens.
    let pickSaid = null;
    let closeAsk = "";
    let pickBar = null;
    const PICK_CLOSE_FIRST = "Close this panel first, then press and hold ";
    function showPickBar(text, cancel) {
        hidePickBar();
        const bar = el("div", "arf-pickbar");
        bar.setAttribute("data-arf-pickbar", "1");
        bar.setAttribute("data-arf-glass", "");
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
        }
        catch (_) { }
        pickBar = bar;
        bar.setAttribute("data-arf-on", "1");
    }
    function pickBarSays(text) {
        const words = pickBar && pickBar.querySelector("[data-arf-pickbar-text]");
        if (words)
            words.textContent = text;
    }
    function hidePickBar() {
        const bar = pickBar;
        pickBar = null;
        if (bar)
            bar.remove();
    }
    disposers.push(() => hidePickBar());
    // If Lumiverse cannot close the drawer, the bar says so.
    function closeAnswered(msg) {
        if (!closeAsk || !msg || msg.requestId !== closeAsk)
            return;
        closeAsk = "";
        if (msg.ok)
            return;
        const what = pickBar ? pickBar.getAttribute("data-arf-pickbar-what") : "";
        if (what)
            pickBarSays(PICK_CLOSE_FIRST + what + ".");
    }
    function startPicking(key) {
        if (typeof document === "undefined")
            return;
        if (stopPicking)
            stopPicking();
        const input = key === "inputSelector";
        const what = input ? "the chat input box" : "the next / swipe arrow on a reply";
        pickSaid = null;
        let done = false;
        let held = null;
        // Presses on the bar or this panel are not picks.
        const ours = (t) => {
            try {
                return !!(t && t.closest && t.closest(".arf-pickbar, .arf"));
            }
            catch (_) {
                return false;
            }
        };
        const textField = (n) => {
            try {
                return !!(n && n.closest && n.closest('textarea, input, [contenteditable=""], [contenteditable="true"]'));
            }
            catch (_) {
                return false;
            }
        };
        const letGo = () => {
            if (!held)
                return;
            try {
                clearTimeout(held.timer);
            }
            catch (_) { }
            held = null;
        };
        const unhook = () => {
            letGo();
            try {
                document.removeEventListener("keydown", onKey, true);
            }
            catch (_) { }
            for (const [type, fn] of [
                ["pointerdown", onDown],
                ["pointermove", onMove],
                ["pointerup", onUp],
                ["pointercancel", onCancel],
                ["touchend", onLift],
                ["contextmenu", onMenu],
            ]) {
                try {
                    document.removeEventListener(type, fn, true);
                }
                catch (_) { }
            }
            try {
                document.documentElement.classList.remove("arf-picking");
            }
            catch (_) { }
            closeAsk = "";
            hidePickBar();
        };
        const finish = (sel, text, good) => {
            if (done)
                return;
            done = true;
            stopPicking = null;
            unhook();
            pickingNow = false;
            const waiting = heldCard;
            heldCard = null;
            if (waiting)
                showCard(waiting);
            if (sel) {
                cfg[key] = sel;
                persist(true);
            }
            pickSaid = { key: key, text: text, good: good };
            sayLine(key === "inputSelector" ? "testinput" : "testswipe", text, false, () => (pickSaid = null), !good && text !== "Picking canceled.");
            paint();
            // If the tab cannot be opened, notify instead.
            let opened = false;
            try {
                if (tab && typeof tab.activate === "function") {
                    tab.activate();
                    opened = true;
                }
            }
            catch (e) {
                log("problem", "could not open the Auto Refine tab again: " + ((e && e.message) || "no reason given"));
            }
            if (!opened)
                toast(text, true, good ? "success" : "warning");
        };
        // Eat the click that follows the pick, with its own listener since the
        // picker stands down first. A canceled press sends no click, so the next
        // press ends the wait.
        const eatClick = () => {
            const stop = () => {
                try {
                    document.removeEventListener("click", eat, true);
                    document.removeEventListener("pointerdown", stop, true);
                }
                catch (_) { }
            };
            const eat = (e) => {
                stop();
                try {
                    e.preventDefault();
                    e.stopPropagation();
                }
                catch (_) { }
            };
            document.addEventListener("click", eat, true);
            document.addEventListener("pointerdown", stop, true);
            setTimeout(stop, 1200);
        };
        const take = (node) => {
            held = null;
            eatClick();
            // Another extension's elements are never pressed or written, so picking
            // one is useless.
            let other = false;
            try {
                other = !!(node && node.closest && node.closest(OTHER_UI));
            }
            catch (_) { }
            if (other) {
                finish(null, "That belongs to another extension. Hold " + what + " in the chat itself.", false);
                return;
            }
            if (input && !textField(node)) {
                finish(null, "That is not a text box. Hold " + what + " itself.", false);
                return;
            }
            // Blur, or the phone keyboard stays up.
            if (textField(node)) {
                try {
                    node.blur();
                }
                catch (_) { }
            }
            const sel = deriveSelector(node);
            if (!sel) {
                finish(null, "Could not tell what that is. Hold " + what + " itself, not an icon inside it.", false);
                return;
            }
            finish(sel, "Set to " + sel, true);
        };
        // Nothing is stopped on the way down.
        const onDown = (e) => {
            const t = e && e.target;
            if (ours(t))
                return;
            letGo();
            held = {
                node: t,
                x: (e && e.clientX) || 0,
                y: (e && e.clientY) || 0,
                timer: setTimeout(() => take(t), HOLD_PICK_MS),
            };
        };
        const onMove = (e) => {
            if (!held)
                return;
            const dx = ((e && e.clientX) || 0) - held.x;
            const dy = ((e && e.clientY) || 0) - held.y;
            if (dx * dx + dy * dy > HOLD_PICK_SLIP * HOLD_PICK_SLIP)
                letGo();
        };
        const onUp = () => letGo();
        // A phone takes a text box press away for its caret menu without a menu
        // event, so cancel is ignored there and the touch events report the lift.
        const onCancel = () => {
            if (held && textField(held.node))
                return;
            letGo();
        };
        const onLift = () => {
            if (held && textField(held.node))
                letGo();
        };
        // A browser long-press menu or right click counts as the pick.
        const onMenu = (e) => {
            const node = held ? held.node : e && e.target;
            if (!node || ours(node))
                return;
            try {
                e.preventDefault();
                e.stopPropagation();
            }
            catch (_) { }
            take(node);
        };
        const onKey = (e) => {
            if (e && e.key === "Escape")
                finish(null, "Picking canceled.", false);
        };
        // Teardown removes listeners without opening the tab.
        stopPicking = () => {
            if (done)
                return;
            done = true;
            stopPicking = null;
            unhook();
            pickingNow = false;
            heldCard = null;
        };
        pickingNow = true;
        try {
            document.documentElement.classList.add("arf-picking");
        }
        catch (_) { }
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("pointermove", onMove, true);
        document.addEventListener("pointerup", onUp, true);
        document.addEventListener("pointercancel", onCancel, true);
        document.addEventListener("touchend", onLift, true);
        document.addEventListener("contextmenu", onMenu, true);
        document.addEventListener("keydown", onKey, true);
        const keys = fromMouse();
        showPickBar("Press and hold " + what + ". Everything else still works, so you can get to it. " +
            (keys ? "Esc or Cancel to stop." : "Or press Cancel."), () => finish(null, "Picking canceled.", false));
        if (pickBar)
            pickBar.setAttribute("data-arf-pickbar-what", what);
        // No answer in a few seconds is a no.
        const id = newId();
        closeAsk = id;
        send({ type: "close_drawer", requestId: id });
        setTimeout(() => closeAnswered({ requestId: id, ok: false }), 3000);
    }
    // Asks first, like other resets.
    function askBuiltInList(key, label, go) {
        askFirst(key, {
            title: "Use the built-in list",
            message: "Replace what is in " + label + " with the built-in list? What you wrote there is not kept.",
            confirmLabel: "Replace",
            variant: "danger",
        }, "Press Use the built-in list again to replace yours.", go);
    }
    function sayPicked(key, said) {
        if (!pickSaid || pickSaid.key !== key)
            return;
        said.textContent = pickSaid.text;
        said.hidden = false;
        dressSaid(said, key === "inputSelector" ? "testinput" : "testswipe");
        said.style.color = pickSaid.good ? "var(--lumiverse-success,#22c55e)" : "";
    }
    // The next-swipe arrow selector, under the switch that saves a refine as a
    // swipe. Built either way. Same shape as Where the input box is.
    function buildSwipeChild() {
        const wrap = el("div", "arf-col arf-under");
        wrap.setAttribute("data-arf-said-area", "");
        wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px";
        hangsOff(wrap, "asSwipe");
        wrap.appendChild(fieldRow({
            key: "swipeSelector",
            label: SWIPE_LABEL,
            type: "text",
            hint: "Only needed if a Lumiverse update changes the swipe arrows and refines stop being added as swipes. Comma-separated. Yours are tried first, then the built-in list.",
        }));
        const row = el("div", "arf-row");
        row.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap";
        const test = button("Test", false);
        const said = el("span", "arf-note");
        said.setAttribute("data-arf-said", "testswipe");
        said.hidden = true;
        const WORDS = {
            match: "found it, and it can be pressed",
            "found, not usable": "found something, but it cannot be pressed right now",
            "no match": "nothing on the page matches",
            invalid: "that is not a selector the browser can read",
            blank: "nothing here yet, so only the built-in list is used",
        };
        // Tested on press, since arrows exist only on messages with swipes.
        const run = () => {
            pickSaid = null;
            const state = swipeSelectorState(String(cfg.swipeSelector || ""));
            sayIn(said, "testswipe", WORDS[state] || state, false, undefined, state === "invalid");
            said.style.color =
                state === "match"
                    ? "var(--lumiverse-success,#22c55e)"
                    : state === "invalid"
                        ? ""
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
        // Selectors in tried order, the reader's marked. Matches are filled after
        // Test, since the drawer may cover the message.
        function paintList() {
            list.replaceChildren();
            const picks = swipePicks();
            list.setAttribute("data-arf-mine", String(picks.length));
            const blank = !splitSelectorList(String(cfg.swipeSelector || "")).length;
            list.appendChild(el("div", "arf-note", blank ? "The box is empty, so the built-in list is used." : "Tried in this order."));
            const bad = [];
            for (let i = 0; i < picks.length; i++) {
                try {
                    document.querySelector(picks[i]);
                    bad.push(false);
                }
                catch (_) {
                    bad.push(true);
                }
            }
            let used = -1;
            for (let i = 0; i < picks.length && used < 0; i++) {
                if (bad[i])
                    continue;
                let found = null;
                try {
                    found = document.querySelectorAll(picks[i]);
                }
                catch (_) {
                    continue;
                }
                if (pressableIn(found))
                    used = i;
            }
            let anyBad = false;
            for (let i = 0; i < picks.length; i++) {
                const line = el("div", "arf-pick");
                if (i === used)
                    line.className += " arf-pick-on";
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
            if (anyBad)
                notes.push("The one marked in red is not a selector the browser can read.");
            list.appendChild(el("div", "arf-note", notes.join(" ")));
        }
        paintList();
        wrap.appendChild(list);
        return wrap;
    }
    // The input box selector, under refine-the-draft. Drafts depend on
    // Lumiverse's layout, so every selector is listed for readers to check.
    function buildInputChild() {
        const wrap = el("div", "arf-col arf-under");
        wrap.setAttribute("data-arf-said-area", "");
        wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px";
        wrap.setAttribute("data-arf-inputchild", "1");
        hangsOff(wrap, "inputRefine");
        wrap.appendChild(fieldRow({
            key: "inputSelector",
            label: INPUT_LABEL,
            type: "text",
            hint: "Only needed if a Lumiverse update moves the input box and Refine what I am typing stops finding it. Comma-separated. Yours are tried first, then the built-in list.",
        }));
        const row = el("div", "arf-row");
        row.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap";
        const test = button("Test", false);
        const said = el("span", "arf-note");
        said.setAttribute("data-arf-said", "testinput");
        said.hidden = true;
        const WORDS = {
            match: "found it, and it can be typed into",
            "found, not usable": "found something, but it cannot be typed into right now",
            "no match": "nothing on the page matches",
            invalid: "that is not a selector the browser can read",
            blank: "nothing here yet, so only the built-in list is used",
        };
        // Read on press, since it is only true for what is on screen now.
        const run = () => {
            pickSaid = null;
            const state = inputSelectorState(String(cfg.inputSelector || ""));
            sayIn(said, "testinput", WORDS[state] || state, false, undefined, state === "invalid");
            said.style.color =
                state === "match"
                    ? "var(--lumiverse-success,#22c55e)"
                    : state === "invalid"
                        ? ""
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
        // The reset, beside the selector it restores.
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
        // Selectors in tried order, the reader's marked. Matches are filled after
        // Test, since the drawer may cover the input box.
        function paintList() {
            list.replaceChildren();
            const picks = inputPicks();
            list.setAttribute("data-arf-mine", String(picks.length));
            const blank = !splitSelectorList(String(cfg.inputSelector || "")).length;
            list.appendChild(el("div", "arf-note", blank ? "The box is empty, so the built-in list is used." : "Tried in this order."));
            // Each bad selector is marked on its line, since Test answers for the box
            // as a whole.
            const bad = [];
            for (let i = 0; i < picks.length; i++) {
                try {
                    document.querySelector(picks[i]);
                    bad.push(false);
                }
                catch (_) {
                    bad.push(true);
                }
            }
            // Only the first match is used.
            let used = -1;
            for (let i = 0; i < picks.length && used < 0; i++) {
                if (!bad[i] && boxUnder(picks[i]))
                    used = i;
            }
            let anyBad = false;
            for (let i = 0; i < picks.length; i++) {
                const line = el("div", "arf-pick");
                if (i === used)
                    line.className += " arf-pick-on";
                else if (bad[i]) {
                    line.className += " arf-pick-bad";
                    anyBad = true;
                }
                // Wraps at spaces, so long selectors do not push the card sideways.
                line.textContent = picks[i];
                line.setAttribute("data-arf-pick", i === used ? "on" : bad[i] ? "bad" : "off");
                list.appendChild(line);
            }
            const notes = [
                used < 0
                    ? "None of them finds a box on this page right now."
                    : "The highlighted one is the one in use.",
            ];
            if (anyBad)
                notes.push("The one marked in red is not a selector the browser can read.");
            list.appendChild(el("div", "arf-note", notes.join(" ")));
        }
        paintList();
        wrap.appendChild(list);
        return wrap;
    }
    // The unused side's buttons and prompt are hidden.
    function buildSideCard() {
        const wrap = card("What to refine", "The side you do not refine is hidden: its buttons, its menu entries and its prompt.");
        wrap.appendChild(fieldRow({
            key: "refineSide",
            label: "Refine",
            type: "pick",
            options: [
                { value: "both", label: "Replies and your messages" },
                { value: "replies", label: "Replies only" },
                { value: "mine", label: "Your messages only" },
            ],
            hint: "Both by default. Your messages are never refined automatically, so with Your messages only, nothing is.",
        }));
        return wrap;
    }
    // A color for diff words, with its own editor since a phone's color input
    // often cannot take a code. A picked color is shown exactly, everywhere.
    function colorRow(key, label, themeVar, fallback, cut) {
        const wrap = el("div", "arf-col");
        wrap.setAttribute("data-arf-row", key);
        const row = el("div", "arf-between");
        const left = el("div", "arf-labrow arf-grow");
        const lab = el("span", "arf-lab", label);
        lab.id = nextId() + "-name";
        left.appendChild(lab);
        const q = hintButton("Empty uses your theme's color. Tap the swatch to type a color code, pick one, or go back to the theme's color.", label);
        if (q)
            left.appendChild(q);
        row.appendChild(left);
        // As #rrggbb.
        const read = (name, backup) => {
            try {
                const probe = document.createElement("span");
                probe.style.color = "var(" + name + "," + backup + ")";
                document.body.appendChild(probe);
                const c = parseColor(getComputedStyle(probe).color);
                probe.remove();
                return c ? rgbHex(c.r, c.g, c.b) : backup;
            }
            catch (_) {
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
        // Not arf-note, which means a description under a row. Cleared by the next
        // press or edit.
        const bad = el("span", "arf-colorbad", "");
        bad.setAttribute("data-arf-colorbad", key);
        bad.hidden = true;
        codeRow.appendChild(bad);
        editor.appendChild(codeRow);
        const sliders = {};
        const shown = {};
        for (const [part, name, max] of [["h", "Hue", 360], ["s", "Saturation", 100], ["l", "Lightness", 100]]) {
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
        // The sliders keep their own HSL, since a code loses information (hue 360
        // is 0, no saturation has no hue). They are set from the code only when it
        // comes from elsewhere.
        let hsl = hexHsl(now());
        // Each track shows what its slider reaches from the current color.
        const showSliders = () => {
            const { h, s, l } = hsl;
            const hues = [0, 60, 120, 180, 240, 300, 360].map((x) => "hsl(" + x + "," + s + "%," + l + "%)").join(",");
            const tracks = {
                h: "linear-gradient(to right," + hues + ")",
                s: "linear-gradient(to right,hsl(" + h + ",0%," + l + "%),hsl(" + h + ",100%," + l + "%))",
                l: "linear-gradient(to right,hsl(" + h + "," + s + "%,0%),hsl(" + h + "," + s + "%,50%),hsl(" + h + "," + s + "%,100%))",
            };
            // The exact color, since rounded slider values can be a step off.
            const thumb = now();
            for (const part of ["h", "s", "l"]) {
                sliders[part].value = String(hsl[part]);
                sliders[part].style.setProperty("--arf-track", tracks[part]);
                sliders[part].style.setProperty("--arf-thumb", thumb);
                shown[part].textContent = String(hsl[part]) + (part === "h" ? "" : "%");
            }
        };
        const paint = (fromSliders) => {
            const hex = now();
            swatch.style.background = hex;
            back.hidden = !own();
            if (document.activeElement !== code)
                code.value = hex;
            if (!fromSliders)
                hsl = hexHsl(hex);
            showSliders();
        };
        function take(hex, save, fromSliders) {
            cfg[key] = hex.toLowerCase();
            sayIn(bad, "color:" + key, "");
            paint(fromSliders);
            persist(save);
            reInkWords();
        }
        // While typing, apply only six-digit codes, or the first three digits show
        // another color. Short codes apply on change.
        code.addEventListener("input", () => {
            if (code.value.trim().replace(/^#/, "").length !== 6)
                return;
            const hex = colorCode(code.value);
            if (hex)
                take(hex, false);
        });
        code.addEventListener("change", () => {
            const hex = colorCode(code.value);
            if (hex)
                take(hex, true);
            else {
                sayIn(bad, "color:" + key, "Type a color code such as #ff0040.", false, undefined, true);
                code.value = now();
            }
        });
        for (const part of ["h", "s", "l"]) {
            const slide = (save) => {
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
        // Read from the swatch, since a closing editor is still shown.
        swatch.addEventListener("click", () => {
            const open = swatch.getAttribute("aria-expanded") !== "true";
            swatch.setAttribute("aria-expanded", open ? "true" : "false");
            if (open)
                openColorEditors.add(key);
            else
                openColorEditors.delete(key);
            if (open) {
                const wasHidden = editor.hidden;
                editor.hidden = false;
                paint();
                unfold(editor, wasHidden);
            }
            else
                foldAway(editor, () => (editor.hidden = swatch.getAttribute("aria-expanded") !== "true"));
        });
        // No movement when it was open before the redraw.
        if (openColorEditors.has(key)) {
            swatch.setAttribute("aria-expanded", "true");
            editor.hidden = false;
        }
        paint();
        colorPainters.add({ row: wrap, paint: () => paint() });
        return wrap;
    }
    // Other ways in, both off by default.
    function buildReachCard() {
        const wrap = card("Ways to reach it", "The drawer tab is always there. These are extra.");
        wrap.appendChild(fieldRow({
            key: "widgetOn",
            label: "A floating button",
            type: "bool",
            hint: "A round button over the chat. Tap it to refine the latest reply. Hold it, or right-click it, for the menu.",
        }));
        wrap.appendChild(hangsOff(bad("The floating button could not be created. Check that the UI panels permission (ui_panels) is granted."), () => !!cfg.widgetOn && widgetFailed, "note:widgetFailed"));
        // Shown only while on, built either way.
        for (const f of WIDGET_FIELDS)
            wrap.appendChild(fieldRow(f));
        wrap.appendChild(fieldRow({
            key: "inputRefine",
            label: "Refining the draft in your input box",
            type: "bool",
            hint: "Off by default. Adds Refine what I am typing above the tabs and to the menus. It also puts Auto Refine's entries in the Extras menu.",
        }));
        wrap.appendChild(buildInputChild());
        wrap.appendChild(fieldRow({
            key: "barButton",
            label: "A button in the chat's row of controls",
            type: "bool",
            hint: "One tap refines the latest reply. It goes in Lumiverse's own row of chat buttons, in the place the app leaves there for extensions.",
        }));
        wrap.appendChild(fieldRow({
            key: "messageButton",
            label: "A button on every message",
            type: "bool",
            hint: "One tap refines that message, including an older one. It sits in the space Lumiverse leaves for extensions on each message.",
        }));
        wrap.appendChild(fieldRow({
            key: "askPreset",
            label: "Ask which preset to use",
            type: "bool",
            when: (c) => !!(c.widgetOn || c.barButton || c.messageButton),
            hint: "Off by default. On, a tap on any of these three buttons lists your presets. The one you tap is used for that refine only.",
        }));
        wrap.appendChild(fieldRow({
            key: "freeSelect",
            label: "Hold to select text in messages",
            type: "bool",
            hint: "Off by default. Holding message text selects it, even where another extension blocks it, with a bar to refine, take out or copy it.",
        }));
        wrap.appendChild(fieldRow({
            key: "eyeStill",
            label: "Keep the eye still",
            type: "bool",
            hint: "The eye on every button stays shut, and opens without moving while a refine runs.",
        }));
        wrap.appendChild(fieldRow({
            key: "reduceMotion",
            label: "Reduce motion",
            type: "bool",
            hint: "Off by default. On, nothing in Auto Refine moves or fades. Your device's own reduce motion setting does the same.",
        }));
        wrap.appendChild(fieldRow({
            key: "showHelp",
            label: "Show help",
            type: "bool",
            hint: "On by default. Off hides every ? and the lines that say what a part is for. Warnings still show.",
        }));
        wrap.appendChild(fieldRow({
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
        }));
        wrap.appendChild(fieldRow({
            key: "boxSolid",
            label: "How solid the boxes are (%)",
            type: "num",
            int: true,
            min: 0,
            max: 100,
            under: true,
            when: (c) => PATTERNS.indexOf(String(c.panelPattern)) > 0,
            hint: "60 by default. Lower lets more of the pattern show through the cards and the tabs. Higher makes them more solid.",
        }));
        wrap.appendChild(colorRow("cutColor", "Color of cut words", "--lumiverse-danger", "#ef4444", true));
        wrap.appendChild(colorRow("addColor", "Color of added words", "--lumiverse-success", "#22c55e", false));
        return wrap;
    }
    // ---- carrying a setup somewhere else ----
    // One file with everything except switched-off chats, which name chats
    // another machine lacks.
    function buildTransferCard() {
        const wrap = card("Your whole setup", "Save your settings to a file, or load them from one. Loading replaces what you have, so save a file first if you want a way back.");
        const row = el("div", "arf-row");
        const out = button("Export to file", false);
        out.setAttribute("data-arf-transfer", "export");
        out.addEventListener("click", () => {
            const settings = {};
            for (const k of keysFor("exportParts"))
                settings[k] =
                    k === "blocks" || k === "userBlocks"
                        ? blockList(k).map((b) => ({ ...b }))
                        : cfg[k];
            const body = {
                extension: "auto-refine",
                version: VERSION,
                savedAt: new Date().toISOString(),
                parts: transferParts()
                    .filter((p) => partOn("exportParts", p.id))
                    .map((p) => p.id),
                settings: settings,
            };
            if (partOn("exportParts", PART_PRESETS))
                body.presets = presets;
            if (partOn("exportParts", PART_SETUPS))
                body.setups = setups;
            if (partOn("exportParts", PART_CHATS))
                body.chatsOff = chatsOff.slice();
            // Parts that are empty count as not included.
            const holds = Object.keys(settings).length > 0 ||
                (body.presets || []).length > 0 ||
                (body.setups || []).length > 0 ||
                (body.chatsOff || []).length > 0;
            if (!holds) {
                transferSaid = sayWrong("transfer", body.parts.length
                    ? "Nothing you chose has anything saved in it yet."
                    : "Nothing is chosen, so there would be nothing in the file.", () => (transferSaid = null));
                paint();
                return;
            }
            const ok = downloadText("auto-refine-settings.json", JSON.stringify(body, null, 2));
            const behind = body.presets && body.presets.length ? presetsWithUnsavedChanges() : [];
            const behindSaid = behind.length
                ? " " + behind.join(" and ") +
                    (behind.length === 1
                        ? " has changes in use that are not saved to it, so the file holds it as last saved."
                        : " have changes in use that are not saved to them, so the file holds them as last saved.") +
                    " Press Update selected first to include the changes."
                : "";
            transferSaid = sayLine("transfer", ok
                ? "Exported " + body.parts.length + " part" + (body.parts.length === 1 ? "" : "s") + "." + behindSaid
                : "The browser would not save the file. Some private windows block downloads.", ok && !behindSaid, () => (transferSaid = null), !ok);
            paint();
        });
        const picker = document.createElement("input");
        picker.type = "file";
        picker.setAttribute("data-arf-file", "import");
        picker.accept = "application/json,.json";
        picker.multiple = true;
        picker.style.display = "none";
        picker.addEventListener("change", () => {
            const files = picker.files ? Array.prototype.slice.call(picker.files) : [];
            picker.value = "";
            if (!files.length)
                return;
            readAllAsText(files, (texts) => {
                const bodies = [];
                for (let i = 0; i < texts.length; i++) {
                    const one = readOne(texts[i]);
                    if (one.error) {
                        // Name the bad file. Nothing is taken from any file, so there is no
                        // half import.
                        transferSaid = sayWrong("transfer", files.length === 1
                            ? one.error
                            : one.error.replace(/^That file/, String(files[i].name)) +
                                " Nothing was taken from any of them.", () => (transferSaid = null));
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
            }
            catch (_) {
                transferSaid = sayWrong("transfer", "The browser would not open a file picker.", () => (transferSaid = null));
                paint();
            }
        });
        row.appendChild(out);
        row.appendChild(inBtn);
        row.appendChild(picker);
        wrap.appendChild(row);
        if (transferSaid) {
            wrap.appendChild(saidNote("transfer", transferSaid));
        }
        wrap.appendChild(fold("What goes in the file", (body) => {
            body.appendChild(partsPicker("exportParts", transferParts()));
        }));
        wrap.appendChild(fold("What to take from a file", (body) => {
            body.appendChild(note("A file can hold more than you want back. Anything switched off here is skipped, whatever the file contains."));
            body.appendChild(partsPicker("importParts", transferParts()));
        }));
        buildResetInto(wrap);
        return wrap;
    }
    // Every value from a file is type checked. Two entries are the same when name
    // and contents match, compared as JSON with sorted keys.
    function steady(v) {
        if (v === null || typeof v !== "object")
            return JSON.stringify(v) || "null";
        if (Array.isArray(v))
            return "[" + v.map(steady).join(",") + "]";
        return ("{" +
            Object.keys(v)
                .sort()
                .map((k) => JSON.stringify(k) + ":" + steady(v[k]))
                .join(",") +
            "}");
    }
    function sameThing(a, b) {
        try {
            return steady(a) === steady(b);
        }
        catch (_) {
            return false;
        }
    }
    // One file read and checked: its contents in a fixed layout, or why not.
    function readOne(text) {
        if (!text)
            return { error: "That file could not be read." };
        let raw = null;
        try {
            raw = JSON.parse(text);
        }
        catch (_) {
            return { error: "That file is not settings JSON." };
        }
        // A bare settings object, without the wrapper, is accepted.
        const s = raw && raw.settings && typeof raw.settings === "object" ? raw.settings : raw;
        if (!s || typeof s !== "object")
            return { error: "That file has no settings in it." };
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
    // Several files merged: later files win a settings key and their presets and
    // setups follow.
    function mergeBodies(list) {
        const out = { settings: {}, presets: [], setups: [], chatsOff: [] };
        for (const one of list) {
            for (const k of Object.keys(one.settings))
                out.settings[k] = one.settings[k];
            out.presets = out.presets.concat(one.presets);
            out.setups = out.setups.concat(one.setups);
            for (const id of one.chatsOff)
                if (out.chatsOff.indexOf(id) < 0)
                    out.chatsOff.push(id);
        }
        return out;
    }
    function applyImport(body) {
        const s = carryOldNames(body.settings);
        // Only the chosen parts' keys.
        const wanted = keysFor("importParts");
        let took = 0;
        // Prompt lists the file's settings set; a replaced preset is not loaded
        // over them.
        const tookLists = [];
        for (const key of Object.keys(CONFIG)) {
            if (wanted.indexOf(key) < 0)
                continue;
            if (!(key in s))
                continue;
            const want = CONFIG[key];
            const got = s[key];
            if (key === "blocks" || key === "userBlocks") {
                if (!Array.isArray(got))
                    continue;
                cfg[key] = got
                    .filter((b) => b && typeof b === "object" && b.id)
                    .map((b) => ({
                    id: String(b.id),
                    on: b.on !== false,
                    role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
                    text: blockText(b.text),
                    name: b.name == null ? "" : String(b.name),
                }));
                tookLists.push(key);
                took++;
            }
            else if (key === "samplers" || key === "backupSamplers") {
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const f of SAMPLER_FIELDS) {
                    const v = Number(got[f.id]);
                    if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v))
                        continue;
                    clean[f.id] = Math.min(f.max, Math.max(f.min, v));
                }
                cfg[key] = clean;
                took++;
            }
            else if (key === "swaps") {
                if (!Array.isArray(got))
                    continue;
                cfg.swaps = cleanSwaps(got);
                took++;
            }
            else if (key === "soundUrl") {
                // A link is not taken, since a file from someone else could then make
                // the browser load an address.
                if (typeof got !== "string")
                    continue;
                if (got && !(/^data:audio\//i.test(got) && got.length <= SOUND_MAX * 2))
                    continue;
                cfg.soundUrl = got;
                took++;
            }
            else if (Array.isArray(want)) {
                // A list of lines. Older files hold them as text, one per line.
                const list = Array.isArray(got) ? got : typeof got === "string" ? linesOf(got) : null;
                if (!list)
                    continue;
                cfg[key] = list.map((x) => String(x == null ? "" : x)).filter((x) => x.trim());
                took++;
            }
            else if (want && typeof want === "object") {
                // Ticks: only booleans are taken.
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const k of Object.keys(got))
                    if (typeof got[k] === "boolean")
                        clean[k] = got[k];
                cfg[key] = clean;
                took++;
            }
            else if (typeof want === "boolean") {
                cfg[key] = !!got;
                took++;
            }
            else if (typeof want === "number") {
                const v = Number(got);
                if (Number.isFinite(v)) {
                    cfg[key] = v;
                    took++;
                }
            }
            else if (typeof want === "string") {
                if (typeof got === "string") {
                    cfg[key] = got;
                    took++;
                }
            }
        }
        const extra = [];
        const inUse = [];
        // Count matches, so a repeat import says they were already in.
        let alreadyHad = 0;
        if (partOn("importParts", PART_PRESETS) && Array.isArray(body.presets)) {
            const clean = body.presets
                .filter((x) => x && typeof x === "object" && x.name && !isBuiltIn(String(x.name)))
                .map((x) => ({
                name: String(x.name),
                at: Number(x.at) || Date.now(),
                settings: x.settings && typeof x.settings === "object" ? x.settings : {},
                setup: typeof x.setup === "string" ? x.setup : undefined,
            }));
            if (clean.length) {
                // One name, one preset: replaced, not copied, as in Auto Retry.
                // Identical ones are counted apart.
                let took = 0;
                let over = 0;
                let same = 0;
                const replaced = [];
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
                    replaced.push(one);
                }
                if (took || over) {
                    savePresets();
                    if (took)
                        extra.push(took + " preset" + (took === 1 ? "" : "s"));
                    if (over)
                        extra.push(over + (over === 1 ? " preset replaced" : " presets replaced") + " by the same name");
                }
                alreadyHad += same;
                // A replaced preset a list's picker names is loaded into it, or Update
                // selected would save the old prompt over the import. The list on
                // screen goes last, so shared settings come from its preset.
                const lists = editing === "blocks" ? ["userBlocks", "blocks"] : ["blocks", "userBlocks"];
                for (const list of lists) {
                    if (tookLists.indexOf(list) >= 0)
                        continue;
                    const pick = String(cfg[list === "blocks" ? "presetPick" : "presetPickYours"] || "");
                    const p = replaced.find((x) => x.name === pick);
                    if (!p || !applyPreset(p, list))
                        continue;
                    presetUndo = null;
                    if (inUse.indexOf(p.name) < 0)
                        inUse.push(p.name);
                }
            }
        }
        if (partOn("importParts", PART_SETUPS) && Array.isArray(body.setups)) {
            const clean = cleanSetups(body.setups);
            if (clean.length) {
                // The same for setups.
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
                    saveSetups();
                    if (took)
                        extra.push(took + " model setup" + (took === 1 ? "" : "s"));
                    if (over)
                        extra.push(over + (over === 1 ? " model setup replaced" : " model setups replaced") + " by name");
                }
            }
        }
        // Only when the file named a chat; the list is usually present but empty.
        if (partOn("importParts", PART_CHATS) && body.chatsOff.length) {
            const ids = body.chatsOff.map((x) => String(x));
            let added = 0;
            for (const id of ids)
                if (chatsOff.indexOf(id) < 0) {
                    chatsOff.push(id);
                    added++;
                }
            if (added) {
                saveChatsOff();
                extra.push("the chats switched off");
            }
            else {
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
        const loaded = inUse.length
            ? " " + inUse.join(" and ") + (inUse.length === 1 ? " was" : " were") + " in use, so the prompt now holds the new version."
            : "";
        return "Imported " + [said].concat(extra).filter(Boolean).join(", ") + "." + loaded + skipped;
    }
    // False if the browser refused, as some private windows do.
    function downloadText(filename, text) {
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
                }
                catch (_) { }
            }, 1000);
            return true;
        }
        catch (_) {
            return false;
        }
    }
    // Reads every file before applying any, in order, so later ones win.
    function readAllAsText(files, cb) {
        const out = new Array(files.length);
        let left = files.length;
        if (!left) {
            cb(out);
            return;
        }
        files.forEach((file, at) => {
            readFileAsText(file, (text) => {
                out[at] = text;
                left--;
                if (left === 0)
                    cb(out);
            });
        });
    }
    function readFileAsText(file, cb) {
        try {
            const reader = new FileReader();
            reader.onload = () => cb(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => cb(null);
            reader.readAsText(file);
        }
        catch (_) {
            cb(null);
        }
    }
    function readFileAsDataUrl(file, cb) {
        try {
            const reader = new FileReader();
            reader.onload = () => cb(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => cb(null);
            reader.readAsDataURL(file);
        }
        catch (_) {
            cb(null);
        }
    }
    // ---- picking which parts ----
    // One builder for all four part lists. An empty record means all on, so only
    // real choices are stored.
    // NUDGE_MS is how long All and None hold the press, in milliseconds.
    const NUDGE_MS = 110;
    // In milliseconds, as the switch's CSS transition.
    const KNOB_MS = 320;
    function motionStill() {
        try {
            if (cfg.reduceMotion)
                return true;
            return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        }
        catch (_) {
            return false;
        }
    }
    function partOn(which, id) {
        const held = cfg[which];
        if (!held || typeof held !== "object")
            return true;
        return held[id] !== false;
    }
    function setPart(which, id, on) {
        const next = Object.assign({}, cfg[which] || {});
        next[id] = on;
        cfg[which] = next;
        persist(true);
    }
    function partsPicker(which, list, repaintOnChange) {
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
        const boxes = [];
        const sayChosen = () => {
            const chosen = list.filter((p) => partOn(which, p.id)).length;
            said.textContent = chosen + " of " + list.length + " chosen";
            all.disabled = chosen === list.length;
            all.style.opacity = all.disabled ? "0.45" : "1";
            none.disabled = chosen === 0;
            none.style.opacity = none.disabled ? "0.45" : "1";
        };
        // Each box gets a finger's press animation, and the rebuild waits for it,
        // unless Reduce motion is on.
        const pickAll = (on) => {
            const next = {};
            for (const p of list)
                next[p.id] = on;
            cfg[which] = next;
            persist(true);
            const moving = boxes.filter((b) => b.checked !== on);
            const flip = () => {
                for (const box of moving) {
                    box.checked = on;
                    box.classList.remove("arf-nudge");
                }
                sayChosen();
                reveal();
                // Past the slide and spring, so the rebuild does not cut them.
                if (repaintOnChange !== false)
                    settle(KNOB_MS + 60);
            };
            if (!moving.length || motionStill())
                return flip();
            for (const box of moving)
                box.classList.add("arf-nudge");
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
            // Only the box toggles, since this includes the reset list.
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
                if (repaintOnChange !== false)
                    settle();
            });
            boxes.push(box);
            lab.appendChild(box);
            row.appendChild(lab);
            if (p.what)
                row.appendChild(note(p.what));
            wrap.appendChild(row);
        }
        return wrap;
    }
    // The settings parts plus the two non-settings, for import, export and reset.
    function transferParts() {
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
    function keysFor(which) {
        const out = [];
        for (const p of PARTS)
            if (partOn(which, p.id))
                out.push.apply(out, p.keys);
        return out;
    }
    // ---- the big editor ----
    // Edits a block full screen. It does not focus the textarea, which would
    // raise a phone keyboard over it.
    let closeBig = null;
    // At once, for teardown.
    let closeBigNow = null;
    // Without done it is a read-only viewer.
    function openBig(label, initial, done) {
        if (typeof document === "undefined")
            return;
        if (closeBig) {
            try {
                closeBig();
            }
            catch (_) { }
        }
        const over = el("div", "arf-over");
        const box = el("div", "arf-bigbox arf");
        box.setAttribute("data-arf-glass", "");
        const head = el("div", "arf-between");
        head.appendChild(el("span", "arf-cardh arf-grow", label));
        box.appendChild(head);
        const ta = document.createElement("textarea");
        ta.className = "arf-field arf-mono arf-bigta";
        ta.value = initial;
        ta.setAttribute("aria-label", label);
        // Read only, with no cursor.
        if (!done) {
            ta.readOnly = true;
            ta.style.setProperty("caret-color", "transparent", "important");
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
        let save = null;
        if (done) {
            save = button("Done", true);
            row.appendChild(save);
        }
        box.appendChild(row);
        over.appendChild(box);
        // Done, a tap outside and Escape keep the edit; only Cancel discards.
        const keep = () => {
            const text = ta.value;
            shut();
            if (done)
                done(text);
        };
        const shut = showOver(over, box, done ? keep : undefined);
        cancel.addEventListener("click", shut);
        if (save)
            save.addEventListener("click", keep);
    }
    // Opens a box's text full size; Done writes back through its input and blur
    // handlers, so it saves as typing does.
    function expandButton(label, ta) {
        const big = button("Expand", false);
        big.className = "arf-btn arf-mini2";
        big.style.flex = "none";
        big.setAttribute("aria-label", "Open " + label + " at full size");
        big.setAttribute("data-arf-expand", label);
        big.addEventListener("click", () => expandBox(label, ta));
        return big;
    }
    function expandBox(label, ta) {
        openBig(label, ta.value, ta.readOnly
            ? undefined
            : (text) => {
                ta.value = text;
                ta.dispatchEvent(new Event("input", { bubbles: true }));
                ta.dispatchEvent(new Event("blur"));
            });
    }
    // Shows a full-size view and returns its closer. Escape and a tap on the dim
    // close it, or call away instead. One at a time.
    function showOver(over, box, away) {
        const onKey = (e) => {
            if (e && e.key === "Escape")
                (away || shut)();
        };
        function shutAt(now) {
            leave(over, now);
            try {
                document.removeEventListener("keydown", onKey);
            }
            catch (_) { }
            if (closeBig === shut) {
                closeBig = null;
                closeBigNow = null;
            }
        }
        // Takes no arguments, since it is also a click listener.
        function shut() {
            shutAt(false);
        }
        over.addEventListener("click", (e) => {
            if (e && e.target === over)
                (away || shut)();
        });
        document.addEventListener("keydown", onKey);
        document.body.appendChild(over);
        closeBig = shut;
        closeBigNow = () => shutAt(true);
        // It sits on the page, so apply the scheme and readability sweep.
        setScheme(box);
        try {
            requestAnimationFrame(() => sweepReadable(box));
        }
        catch (_) { }
        return shut;
    }
    function openDiffBig(label, before, after, held) {
        if (typeof document === "undefined")
            return;
        if (closeBig) {
            try {
                closeBig();
            }
            catch (_) { }
        }
        const over = el("div", "arf-over");
        const box = el("div", "arf-bigbox arf");
        box.setAttribute("data-arf-glass", "");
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
            }
            catch (_) { }
        }
    });
    // ---- presets ----
    // `setup` is the name of a model setup to load with a preset, not its values,
    // since a setup holds an account's connection id. A name with no match is
    // skipped and the card says so.
    let presetName = "";
    // Follows the selected preset.
    let presetSetup = "";
    // Which pick the two boxes were filled for. All ways of picking pass through
    // the card. Left empty after a load, Update selected would drop the preset's
    // setup. Built-ins have neither.
    let filledFor = null;
    // Includes the setup, so a late or synced preset refills the boxes.
    const pickHeld = () => JSON.stringify([pickKey(), currentPick(), (chosenPreset() || {}).setup || ""]);
    function followPick() {
        if (filledFor === pickHeld())
            return;
        filledFor = pickHeld();
        const pick = currentPick();
        const one = chosenPreset();
        presetName = pick && !isBuiltIn(pick) ? pick : "";
        presetSetup = String((one && one.setup) || "");
    }
    let presetSaid = null;
    // The state before the last pick loaded a preset, one step. Cleared by a
    // save, where Put it back would be ambiguous.
    let presetUndo = null;
    // The built-in presets, never stored, renamed or deleted.
    function builtIn() {
        return BUILT_IN_PROMPTS.map((p) => ({
            name: p.name,
            at: 0,
            // Loads into only the list it was written for. Only the prompt:
            // thinkingMode belongs to a model setup, so applyPreset skips it.
            settings: p.mine
                ? { userBlocks: p.blocks.map((b) => ({ ...b })) }
                : { blocks: p.blocks.map((b) => ({ ...b })) },
        }));
    }
    const isBuiltIn = (name) => BUILT_IN.indexOf(name) >= 0;
    const allPresets = () => builtIn().concat(presets);
    function loadPresets() {
        try {
            if (typeof localStorage === "undefined")
                return;
            const raw = localStorage.getItem(PRESETS_KEY);
            const list = raw ? JSON.parse(raw) : [];
            if (Array.isArray(list))
                presets = list
                    .filter((x) => x && typeof x === "object" && x.name)
                    .map((x) => ({
                    name: String(x.name),
                    at: Number(x.at) || 0,
                    settings: x.settings && typeof x.settings === "object" ? x.settings : {},
                    setup: typeof x.setup === "string" ? x.setup : undefined,
                }));
        }
        catch (_) {
            presets = [];
        }
    }
    loadPresets();
    // Id of the pending request for account presets, else empty.
    let presetAsk = "";
    function savePresets() {
        try {
            if (typeof localStorage !== "undefined")
                localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
        }
        catch (_) { }
        // Held, not written, while account presets are unread or pending;
        // oursIsNewer decides which copy wins.
        if (unread.presets || presetAsk)
            sentUp("presets", "", null);
        else {
            const id = newId();
            sentUp("presets", id, presets);
            send({ type: "save_presets", presets: presets, saveId: id });
        }
        passesMoved();
    }
    // Passes are sent resolved from presets and setups, so resend them when
    // either changes, without writing to the account.
    function passesMoved() {
        if (cfg.passMode !== "many")
            return;
        try {
            send({ type: "set_settings", settings: forBackend(), keep: true });
        }
        catch (_) { }
    }
    // ---- model setups ----
    // A named set of the Model tab: connection, thinking, wait and samplers.
    let setupPick = "";
    let setupName = "";
    // The Model tab before the last pick loaded a setup, one step.
    let setupUndo = null;
    let setupSaid = null;
    function cleanSetups(list) {
        return (Array.isArray(list) ? list : [])
            .filter((x) => x && typeof x === "object" && x.name)
            .map((x) => ({
            name: String(x.name),
            at: Number(x.at) || 0,
            settings: x.settings && typeof x.settings === "object" ? x.settings : {},
        }));
    }
    function loadSetups() {
        try {
            if (typeof localStorage === "undefined")
                return;
            const raw = localStorage.getItem(SETUPS_KEY);
            setups = cleanSetups(raw ? JSON.parse(raw) : []);
        }
        catch (_) {
            setups = [];
        }
    }
    loadSetups();
    // Id of the pending request for account model setups, else empty.
    let setupAsk = "";
    function saveSetups() {
        try {
            if (typeof localStorage !== "undefined")
                localStorage.setItem(SETUPS_KEY, JSON.stringify(setups));
        }
        catch (_) { }
        if (unread["model setups"] || setupAsk)
            sentUp("model setups", "", null);
        else {
            const id = newId();
            sentUp("model setups", id, setups);
            send({ type: "save_setups", setups: setups, saveId: id });
        }
        passesMoved();
    }
    resend.presets = () => savePresets();
    resend["model setups"] = () => saveSetups();
    function loadSetupsFromAccount() {
        setupAsk = "arf-setups-" + newId();
        send({ type: "load_setups", requestId: setupAsk });
        waitForAnswer("model setups", () => !!setupAsk, loadSetupsFromAccount);
    }
    function tookAccountSetups(msg) {
        if (!msg || msg.requestId !== setupAsk)
            return;
        setupAsk = "";
        if (msg.failed)
            return readFailed("model setups", loadSetupsFromAccount, msg.why);
        readWorked("model setups");
        const mine = copyIsTheirs("setups", msg.who);
        if (!mine)
            dropUnsent("model setups");
        if (!mine && setups.length) {
            setups = [];
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.removeItem(SETUPS_KEY);
            }
            catch (_) { }
            paint();
        }
        if (mine && oursIsNewer("model setups", Array.isArray(msg.setups) ? msg.setups : null)) {
            saveSetups();
            log("setup", "a change made here had not reached your account, so it was sent up", true);
            return;
        }
        const clean = Array.isArray(msg.setups) ? cleanSetups(msg.setups) : [];
        if (clean.length) {
            setups = clean;
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.setItem(SETUPS_KEY, JSON.stringify(setups));
            }
            catch (_) { }
            passesMoved();
            log("setup", "brought " + clean.length + (clean.length === 1 ? " model setup" : " model setups") + " down from your account", true);
            paint();
        }
        else if (setups.length) {
            saveSetups();
            log("setup", "sent " + setups.length + (setups.length === 1 ? " model setup" : " model setups") + " up to your account", true);
        }
    }
    // A copy, so later edits do not change the saved setup.
    function setupFromNow() {
        const out = {};
        for (const k of SETUP_KEYS)
            out[k] = k === "samplers" ? Object.assign({}, cfg.samplers || {}) : cfg[k];
        return out;
    }
    // Values are checked as the fields check them.
    function applySetup(one) {
        let took = 0;
        for (const k of SETUP_KEYS) {
            if (!(k in one.settings))
                continue;
            const got = one.settings[k];
            if (k === "samplers") {
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const f of SAMPLER_FIELDS) {
                    const v = Number(got[f.id]);
                    if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v))
                        continue;
                    clean[f.id] = Math.min(f.max, Math.max(f.min, v));
                }
                cfg.samplers = clean;
                took++;
            }
            else if (k === "timeoutSecs") {
                const v = Number(got);
                if (!Number.isFinite(v))
                    continue;
                cfg.timeoutSecs = Math.min(3600, Math.max(0, Math.round(v)));
                took++;
            }
            else if (k === "costIn" || k === "costOut") {
                // Range checked, since a wrong price looks plausible.
                const v = Number(got);
                if (!Number.isFinite(v))
                    continue;
                const field = COST_FIELDS.find((f) => f.key === k);
                cfg[k] = Math.min(field.max, Math.max(field.min, v));
                took++;
            }
            else if (typeof got === "string") {
                // Picks must be offered values, except a connection: a deleted one is
                // kept and flagged on the card, not silently replaced.
                const field = COST_FIELDS.find((f) => f.key === k);
                const opts = field && field.options;
                if (k !== "connectionId" && opts && !opts.some((o) => o.value === got))
                    continue;
                cfg[k] = got;
                took++;
            }
        }
        if (took)
            persist(true);
        return took;
    }
    // Whether the chosen connection is gone. False until the list arrives.
    function lostConnection(key = "connectionId") {
        const id = String(cfg[key] || "");
        if (!id || !connections.length)
            return false;
        return !connections.some((c) => c.id === id);
    }
    function setupLost(one) {
        const id = String(one.settings.connectionId || "");
        if (!id)
            return false;
        if (!connections.length)
            return false;
        return !connections.some((c) => c.id === id);
    }
    // The account wins when it has presets; otherwise this browser's go up, as
    // with settings.
    function loadPresetsFromAccount() {
        presetAsk = "arf-presets-" + newId();
        send({ type: "load_presets", requestId: presetAsk });
        waitForAnswer("presets", () => !!presetAsk, loadPresetsFromAccount);
    }
    function tookAccountPresets(msg) {
        if (!msg || msg.requestId !== presetAsk)
            return;
        presetAsk = "";
        if (msg.failed)
            return readFailed("presets", loadPresetsFromAccount, msg.why);
        readWorked("presets");
        presetsHeard = true;
        const mine = copyIsTheirs("presets", msg.who);
        if (!mine)
            dropUnsent("presets");
        if (!mine && presets.length) {
            presets = [];
            try {
                if (typeof localStorage !== "undefined")
                    localStorage.removeItem(PRESETS_KEY);
            }
            catch (_) { }
            paint();
        }
        const list = Array.isArray(msg.presets) ? msg.presets : null;
        if (mine && oursIsNewer("presets", list)) {
            savePresets();
            log("setup", "a change made here had not reached your account, so it was sent up", true);
            return;
        }
        const clean = list
            ? list
                .filter((x) => x && typeof x === "object" && x.name)
                .map((x) => ({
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
            }
            catch (_) { }
            log("setup", "brought " + clean.length + (clean.length === 1 ? " preset" : " presets") + " down from your account", true);
            paint();
        }
        else if (presets.length) {
            savePresets();
            log("setup", "sent " + presets.length + (presets.length === 1 ? " preset" : " presets") + " up to your account", true);
        }
    }
    // Only preset-owned keys, copied.
    function presetFromNow() {
        const out = {};
        for (const k of PRESET_KEYS) {
            if (k === "blocks")
                out.blocks = blockList("blocks").map((b) => ({ ...b }));
            else if (k === "userBlocks")
                out.userBlocks = blockList("userBlocks").map((b) => ({ ...b }));
            else if (k === "samplers")
                out.samplers = Object.assign({}, cfg.samplers || {});
            else
                out[k] = cfg[k];
        }
        return out;
    }
    // Picked presets changed since saving; an export writes the saved version.
    function presetsWithUnsavedChanges() {
        const out = [];
        const now = presetFromNow();
        for (const list of ["blocks", "userBlocks"]) {
            const pick = String(cfg[list === "blocks" ? "presetPick" : "presetPickYours"] || "");
            if (!pick || isBuiltIn(pick) || out.indexOf(pick) >= 0)
                continue;
            const p = presets.find((x) => x.name === pick);
            if (!p || !p.settings)
                continue;
            const other = list === "blocks" ? "userBlocks" : "blocks";
            for (const k of Object.keys(p.settings)) {
                if (k === other || !(k in now))
                    continue;
                if (steady(now[k]) !== steady(p.settings[k])) {
                    out.push(pick);
                    break;
                }
            }
        }
        return out;
    }
    // Only the prompt for `list` is taken, so the other list is not rolled back.
    function applyPreset(p, list = editing) {
        let took = 0;
        for (const k of PRESET_KEYS) {
            if (!(k in p.settings))
                continue;
            const got = p.settings[k];
            if (k === "blocks" || k === "userBlocks") {
                if (k !== list)
                    continue;
                if (!Array.isArray(got))
                    continue;
                cfg[k] = got
                    .filter((b) => b && typeof b === "object" && b.id)
                    .map((b) => ({
                    id: String(b.id),
                    on: b.on !== false,
                    role: ROLE_OPTIONS.some((r) => r.value === String(b.role)) ? String(b.role) : "system",
                    text: blockText(b.text),
                    name: b.name == null ? "" : String(b.name),
                }));
                took++;
            }
            else if (k === "samplers") {
                if (!got || typeof got !== "object" || Array.isArray(got))
                    continue;
                const clean = {};
                for (const f of SAMPLER_FIELDS) {
                    const v = Number(got[f.id]);
                    if (got[f.id] === "" || got[f.id] == null || !Number.isFinite(v))
                        continue;
                    clean[f.id] = Math.min(f.max, Math.max(f.min, v));
                }
                cfg.samplers = clean;
                took++;
            }
            else if (k === "contextMessages") {
                const v = Number(got);
                if (Number.isFinite(v)) {
                    cfg.contextMessages = Math.min(40, Math.max(0, Math.round(v)));
                    took++;
                }
            }
            else if (k === "maxHistoryTokens" || k === "maxLoreTokens") {
                const v = Number(got);
                if (Number.isFinite(v)) {
                    cfg[k] = Math.min(200000, Math.max(0, Math.round(v)));
                    took++;
                }
            }
            else if (typeof got === "string") {
                cfg[k] = got;
                took++;
            }
        }
        if (took)
            persist(true);
        return took;
    }
    // Shared by picking and the button, and keeps the replaced state. wasPick is
    // the picker value before the change handler set it.
    function loadPreset(p, wasPick) {
        const before = {
            settings: presetFromNow(),
            setup: setupFromNow(),
            pick: wasPick === undefined ? currentPick() : wasPick,
            list: editing,
        };
        const took = applyPreset(p, editing);
        // Loading a built-in marks them seen, so later changes to them are
        // announced.
        if (took && isBuiltIn(p.name))
            markBuiltInSeen();
        let alsoSaid = "";
        const wants = String(p.setup || "");
        if (wants) {
            const one = setups.find((x) => x.name === wants);
            if (one) {
                applySetup(one);
                alsoSaid = " Model setup " + wants + " went on with it.";
                log("setup", "loaded the model setup " + wants + " with the preset", true);
            }
            else {
                // A shared preset may name a setup that is not here; say so.
                alsoSaid =
                    " It asks for the model setup " + wants + ", which is not saved on this device.";
            }
        }
        // No change, so no undo.
        presetUndo = took ? before : null;
        presetSaid = sayLine("preset", took ? "Loaded " + p.name + "." + alsoSaid : "There was nothing in that preset to load." + alsoSaid, !alsoSaid, () => (presetSaid = null));
        log("setup", "loaded the preset " + p.name, true);
    }
    // Keeps the replaced state so the pick can be undone.
    function loadSetup(one, wasPick) {
        const before = { settings: setupFromNow(), pick: wasPick === undefined ? setupPick : wasPick };
        const took = applySetup(one);
        setupUndo = took ? before : null;
        setupSaid = sayLine("setup", took ? "Loaded " + one.name + "." : "There was nothing in that setup to load.", true, () => (setupSaid = null));
        log("setup", "loaded the model setup " + one.name, true);
    }
    // Lists picking a deleted preset take their first built-in, so the picker
    // always names what is on screen. Its folds are deleted too.
    const builtInFor = (list) => builtIn().find((x) => list in x.settings);
    const pickedOn = (name) => ["blocks", "userBlocks"].filter((l) => cfg[l === "blocks" ? "presetPick" : "presetPickYours"] === name);
    function leavePreset(name) {
        for (const list of pickedOn(name)) {
            const next = builtInFor(list);
            applyPreset(next, list);
            cfg[list === "blocks" ? "presetPick" : "presetPickYours"] = next.name;
        }
        markBuiltInSeen();
        carryFolds(name, null, false);
        persist(true);
    }
    function chosenPreset() {
        return allPresets().find((p) => p.name === currentPick()) || null;
    }
    function buildPresetCard() {
        const wrap = card("Presets", "Four are built in: one for replies and one for your own messages, each with a version for models that think. A preset you save holds both prompts, how many earlier messages are read, and the reading limits. Loading one changes only the prompt for the list you are on. Nothing from the Model tab is in it.", presets.length ? presets.length + " yours" : BUILT_IN.length + " built in");
        const sel = document.createElement("select");
        sel.className = "arf-field";
        sel.setAttribute("aria-label", "Saved presets");
        sel.setAttribute("data-arf-field", "presetPick");
        const none = document.createElement("option");
        none.value = "";
        none.textContent = "Pick a preset";
        sel.appendChild(none);
        // Grouped under headings (disabled options), by which prompt each carries,
        // not by name.
        const builtIns = new Map(BUILT_IN_PROMPTS.map((p) => [p.name, p]));
        const groups = [
            { head: "For replies", of: [] },
            { head: "For your messages", of: [] },
            { head: "Yours", of: [] },
        ];
        for (const one of allPresets()) {
            const known = builtIns.get(one.name);
            // Built-ins for the other list are hidden. Yours always show, since one
            // can carry either or both.
            if (known && known.mine !== editingYours())
                continue;
            if (known)
                groups[known.mine ? 1 : 0].of.push(one);
            else
                groups[2].of.push(one);
        }
        for (const group of groups) {
            if (!group.of.length)
                continue;
            const head = document.createElement("optgroup");
            head.label = group.head;
            for (const one of group.of) {
                const op = document.createElement("option");
                op.value = one.name;
                // The heading already says which prompt.
                const known = builtIns.get(one.name);
                op.textContent = known ? known.label : one.name;
                head.appendChild(op);
            }
            sel.appendChild(head);
        }
        // Or the box would show blank while buttons still act on the hidden preset.
        if (presetsHeard && currentPick() && !groups.some((g) => g.of.some((x) => x.name === currentPick()))) {
            pickPreset("");
            presetSaid = sayLine("preset", null);
        }
        followPick();
        sel.value = currentPick();
        // Whether the screen differs from the picked preset. Built-ins can differ
        // by their thinking setting.
        const driftedFromPick = () => {
            const p = chosenPreset();
            if (!p || !p.settings)
                return false;
            try {
                // Compare only keys the preset carries, with steady since key order
                // differs, and skip the other list's prompt.
                const now = presetFromNow();
                const other = editingYours() ? "blocks" : "userBlocks";
                for (const k of Object.keys(p.settings)) {
                    if (k === other)
                        continue;
                    if (steady(now[k]) !== steady(p.settings[k]))
                        return true;
                }
                return false;
            }
            catch (_) {
                return false;
            }
        };
        sel.addEventListener("change", () => {
            const was = currentPick();
            pickPreset(sel.value);
            const now = allPresets().find((p) => p.name === sel.value);
            presetSaid = sayLine("preset", null);
            // Picking loads, so Update selected cannot save one preset over another.
            if (now)
                loadPreset(now, was);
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
        // The setup that loads with this preset, part of what Save and Update
        // write.
        const withSetup = el("div", "arf-col arf-under");
        withSetup.setAttribute("data-arf-row", "presetSetup");
        withSetup.appendChild(labelRow({
            label: "Model setup to load with it",
            hint: "Optional. Loading this preset also loads this model setup. None leaves the Model tab as it is.",
        }));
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
        // A setup not on this machine stays listed, so updating does not drop the
        // link.
        if (presetSetup && !setups.some((x) => x.name === presetSetup)) {
            const o = document.createElement("option");
            o.value = presetSetup;
            o.textContent = presetSetup + " (not on this device)";
            setupSel.appendChild(o);
        }
        // Built-ins cannot store a setup, so warn that only Save as new keeps the
        // pick.
        const builtInSaid = warn("A built-in prompt cannot hold this. Press Save as new and the copy keeps it.");
        builtInSaid.setAttribute("data-arf-builtin-setup", "1");
        hangsOff(builtInSaid, () => !!presetSetup && isBuiltIn(currentPick()), "note:builtInSetup");
        setupSel.value = presetSetup;
        setupSel.addEventListener("change", () => {
            presetSetup = setupSel.value;
            reveal();
        });
        withSetup.appendChild(selectBox(setupSel));
        withSetup.appendChild(builtInSaid);
        wrap.appendChild(withSetup);
        // A built-in cannot be overwritten, so say to save under your own name.
        {
            const drift = noteWhile("presetDrift", () => driftedFromPick(), () => isBuiltIn(currentPick())
                ? "You have changed the prompt since loading " +
                    currentPick() +
                    ". A built-in prompt cannot be written over, so put a name in the box and press Save as new to keep this."
                : "You have changed the prompt since loading " +
                    currentPick() +
                    ". Press Update selected to keep it, or Save as new for a second copy.", note);
            drift.setAttribute("data-arf-preset-drift", isBuiltIn(currentPick()) ? "built-in" : "yours");
            wrap.appendChild(drift);
        }
        const row = el("div", "arf-row");
        // Reloads the picked one, discarding edits. Labelled so it does not read as
        // needed to apply a pick.
        const load = button("Load it again", false);
        load.setAttribute("data-arf-preset", "load");
        load.disabled = !chosen();
        load.style.opacity = load.disabled ? "0.45" : "1";
        load.addEventListener("click", () => {
            const p = chosen();
            if (!p)
                return;
            loadPreset(p);
            paint();
        });
        // Only when a load can be undone.
        const putBack = button("Put it back", false);
        putBack.setAttribute("data-arf-preset", "undo");
        putBack.addEventListener("click", () => {
            const back = presetUndo;
            if (!back)
                return;
            if (back.pick === currentPick() &&
                sameSettings(back.settings, presetFromNow()) &&
                sameSettings(back.setup, setupFromNow())) {
                presetUndo = null;
                presetSaid = sayLine("preset", "This is already what was here before. Nothing changed.", true, () => (presetSaid = null));
                paint();
                return;
            }
            applyPreset({ name: "", at: 0, settings: back.settings }, back.list);
            applySetup({ name: "", at: 0, settings: back.setup });
            // The picker goes back too.
            pickPreset(back.pick);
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
                presetSaid = sayWrong("preset", "Give it a name first.", () => (presetSaid = null));
                paint();
                return;
            }
            if (isBuiltIn(name)) {
                presetSaid = sayWrong("preset", "That name belongs to a built-in prompt. Pick another.", () => (presetSaid = null));
                paint();
                return;
            }
            if (presets.some((p) => p.name === name)) {
                presetSaid = sayWrong("preset", "There is already a preset called that. Use Update selected, or pick another name.", () => (presetSaid = null));
                paint();
                return;
            }
            presets.push({ name: name, at: Date.now(), settings: presetFromNow(), setup: presetSetup || undefined });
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
            if (!p || isBuiltIn(p.name))
                return;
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
            if (!p || isBuiltIn(p.name))
                return;
            if (!name) {
                presetSaid = sayWrong("preset", "Put the new name in the box first.", () => (presetSaid = null));
                paint();
                return;
            }
            if (name === p.name) {
                presetSaid = sayWrong("preset", "That is already its name. Type a different one.", () => (presetSaid = null));
                paint();
                return;
            }
            if (isBuiltIn(name) || presets.some((x) => x.name === name)) {
                presetSaid = sayWrong("preset", "There is already a preset called that. Pick another name.", () => (presetSaid = null));
                paint();
                return;
            }
            carryFolds(p.name, name, false);
            repick(p.name, name);
            p.name = name;
            // An unsaved setup pick stays in its box.
            filledFor = pickHeld();
            savePresets();
            // A rename does not save panel changes, so say so.
            const drifted = driftedFromPick();
            presetSaid = sayLine("preset", drifted ? "Renamed. Only the name changed, so your changes are not saved in it yet." : "Renamed.", !drifted, () => (presetSaid = null));
            paint();
        });
        const drop = button("Delete", false);
        drop.className += " arf-danger";
        drop.setAttribute("data-arf-preset", "delete");
        drop.disabled = !chosenIsYours();
        drop.style.opacity = drop.disabled ? "0.45" : "1";
        drop.addEventListener("click", () => {
            const p = chosen();
            if (!p || isBuiltIn(p.name))
                return;
            askFirst("preset:" + p.name, {
                title: "Delete preset",
                message: "Delete the preset " + p.name + "? It holds a whole prompt, and there is no undo. " +
                    pickedOn(p.name).map((l) => builtInFor(l).name).join(" and ") +
                    (pickedOn(p.name).length > 1 ? " are" : " is") + " loaded in its place.",
                confirmLabel: "Delete",
                variant: "danger",
            }, "Press Delete again to remove " + p.name + ".", () => {
                presets = presets.filter((x) => x !== p);
                savePresets();
                leavePreset(p.name);
                presetUndo = null;
                presetSaid = sayLine("preset", "Deleted " + p.name + ".", true, () => (presetSaid = null));
                paint();
            });
        });
        // Only on the list the load changed, since the picker belongs to it.
        if (presetUndo && presetUndo.list === editing)
            row.appendChild(putBack);
        // Update selected and Delete are held together, as in Auto Retry, so Delete
        // is not left alone on a line.
        row.appendChild(load);
        row.appendChild(heldTogether(update, drop));
        wrap.appendChild(row);
        const named = el("div", "arf-row");
        named.appendChild(asNew);
        named.appendChild(rename);
        wrap.appendChild(named);
        if (currentPick() && isBuiltIn(currentPick())) {
            const which = BUILT_IN_PROMPTS.find((p) => p.name === currentPick());
            if (which)
                wrap.appendChild(note(which.what));
            wrap.appendChild(note("One of the four built in. It cannot be changed. To change it, put a name in the box above and press Save as new. The copy is yours and opens for editing."));
        }
        if (presetSaid) {
            wrap.appendChild(saidNote("preset", presetSaid));
        }
        return wrap;
    }
    // ---- putting everything back ----
    function buildResetInto(wrap) {
        wrap.appendChild(el("div", "arf-rule"));
        const head = el("div", "arf-row");
        // No mark on the heading, since the warning below has one.
        head.appendChild(el("span", "arf-lab arf-grow", "Start again"));
        wrap.appendChild(head);
        wrap.appendChild(bad("This cannot be undone. If your prompt is among the parts below, every block you wrote and every rule in them is gone. Export first if there is any chance you want it back."));
        const chosen = transferParts().filter((p) => partOn("resetParts", p.id));
        const row = el("div", "arf-row");
        const go = button(chosen.length === transferParts().length ? "Reset everything" : "Reset the " + chosen.length + " chosen", false);
        go.className += " arf-danger";
        go.setAttribute("data-arf-reset", "1");
        go.disabled = !chosen.length;
        go.style.opacity = chosen.length ? "1" : "0.45";
        go.addEventListener("click", () => resetAll().catch((e) => {
            log("problem", "the reset did not finish: " + ((e && e.message) || String(e)));
            toast("The reset did not finish. The Log says why.", true, "warning");
        }));
        row.appendChild(go);
        wrap.appendChild(row);
        if (resetSaid) {
            const said = resetArmed ? bad(resetSaid) : note(resetSaid);
            if (!resetArmed)
                said.setAttribute("data-arf-said", "reset");
            wrap.appendChild(said);
        }
        wrap.appendChild(fold("What to put back", (body) => {
            body.appendChild(note("Only what is switched on here is reset. Everything else is left exactly as it is, so you can start your prompt again without losing your connection, your limits and your presets."));
            body.appendChild(partsPicker("resetParts", transferParts()));
        }));
    }
    let resetSaid = null;
    async function resetAll() {
        const chosen = transferParts().filter((p) => partOn("resetParts", p.id));
        if (!chosen.length)
            return;
        // Confirmed, since this discards work.
        const names = chosen.map((p) => p.label.toLowerCase()).join(", ");
        const title = "Reset " + (chosen.length === transferParts().length ? "everything" : "these?");
        const message = "This puts back the defaults for: " +
            names +
            ". There is no undo, and your prompt is not recoverable unless you exported it.";
        const said = await askHost({ title: title, message: message, confirmLabel: "Reset", variant: "danger" });
        const asked = said !== null;
        let yes = said === true;
        if (!asked) {
            // With no confirm dialog, ask in the panel with the shared press-again
            // window.
            if (!resetArmed) {
                resetArmed = true;
                sayLine("reset", null);
                resetSaid =
                    "Press it again to confirm. Everything goes back to its default and there is no undo.";
                paint();
                setTimeout(() => {
                    if (!resetArmed)
                        return;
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
        // Never the open tab.
        for (const k of keysFor("resetParts"))
            cfg[k] = CONFIG[k];
        if (partOn("resetParts", PART_PRESETS)) {
            presets = [];
            cfg.presetPick = "";
            cfg.presetPickYours = "";
            pickPreset("");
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
    // A synthesized two-note blip, so the repository holds no audio file. A file
    // or link replaces it.
    const hasSound = () => !!String(cfg.soundUrl || "").trim();
    function beep(vol) {
        try {
            const g = globalThis;
            const Ctx = g.AudioContext || g.webkitAudioContext;
            if (!Ctx)
                return;
            const ac = new Ctx();
            const at = ac.currentTime;
            const gain = ac.createGain();
            gain.connect(ac.destination);
            // Ramped, or it clicks.
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.2), at + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
            const play = (freq, from, len) => {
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
                }
                catch (_) { }
            }, 900);
        }
        catch (_) { }
    }
    function ping(force) {
        if (!cfg.soundOn && !force)
            return;
        const vol = Math.min(1, Math.max(0, Number(cfg.soundVolume) / 100));
        const url = String(cfg.soundUrl || "").trim();
        if (!url) {
            beep(Number.isFinite(vol) ? vol : 0.6);
            return;
        }
        try {
            const a = new globalThis.Audio(url);
            a.volume = Number.isFinite(vol) ? vol : 0.6;
            a.addEventListener("error", () => {
                // A bad link still plays the built-in sound.
                soundSaid = sayWrong("sound", "That sound could not be played, so the built-in one was used instead.", () => (soundSaid = null));
                beep(Number.isFinite(vol) ? vol : 0.6);
                if (force)
                    paint();
            });
            const p = a.play();
            // Autoplay refusal is reported only when Play was pressed.
            if (p && typeof p.catch === "function")
                p.catch((e) => {
                    if (!force)
                        return;
                    soundSaid = sayWrong("sound", e && e.name === "NotAllowedError"
                        ? "The browser blocked it. Interact with the page once, then try again."
                        : "That sound could not be played.", () => (soundSaid = null));
                    paint();
                });
            else if (!p)
                beep(Number.isFinite(vol) ? vol : 0.6);
        }
        catch (_) {
            if (force) {
                soundSaid = sayWrong("sound", "That sound could not be played.", () => (soundSaid = null));
                paint();
            }
        }
    }
    // ---- refining what you are typing ----
    // The host has no API for the input box, so it is found in the page; this
    // breaks if Lumiverse moves it.
    // Whether it can be typed in, since a selector can match buttons or
    // checkboxes.
    function typeable(node) {
        if (!node)
            return false;
        const tag = String(node.tagName || "").toLowerCase();
        if (tag === "textarea")
            return true;
        if (tag === "input") {
            const kind = String(node.type || "text").toLowerCase();
            return (kind === "text" ||
                kind === "search" ||
                kind === "url" ||
                kind === "email" ||
                kind === "tel" ||
                kind === "");
        }
        try {
            return node.isContentEditable === true;
        }
        catch (_) {
            return false;
        }
    }
    // ---- the next / swipe button on a message ----
    // The next-swipe button selectors, the reader's first.
    function swipePicks() {
        const out = [];
        for (const pick of splitSelectorList(String(cfg.swipeSelector || "")).concat(SWIPE_PICKS))
            if (out.indexOf(pick) < 0)
                out.push(pick);
        return out;
    }
    // The first match that can be pressed: not this extension's, not disabled,
    // not zero-size.
    function pressableIn(found, within) {
        if (!found)
            return null;
        for (let i = 0; i < found.length; i++) {
            const node = found[i];
            try {
                if (!node || node.disabled)
                    continue;
                if (node.closest && node.closest(".arf"))
                    continue;
                if (node.closest && node.closest(OTHER_UI))
                    continue;
                if (node.hasAttribute && node.hasAttribute("data-arf-slot"))
                    continue;
                if (within && within.contains && !within.contains(node))
                    continue;
                const box = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
                if (box && (!box.width || !box.height))
                    continue;
                return node;
            }
            catch (_) { }
        }
        return null;
    }
    // Looked for inside one message when named: the one the refine went into.
    function swipeButton(within) {
        for (const pick of swipePicks()) {
            let found = null;
            try {
                found = document.querySelectorAll(pick);
            }
            catch (_) {
                continue;
            }
            const one = pressableIn(found, within || null);
            if (one)
                return one;
        }
        return null;
    }
    // Whether a selector finds the button, in the card's words, to say why not.
    function swipeSelectorState(sel) {
        const raw = String(sel || "").trim();
        if (!raw)
            return "blank";
        const parts = splitSelectorList(raw);
        if (!parts.length)
            return "blank";
        let anyValid = false;
        let anyFound = false;
        for (const part of parts) {
            let found = null;
            try {
                found = document.querySelectorAll(part);
                anyValid = true;
            }
            catch (_) {
                continue;
            }
            if (found.length)
                anyFound = true;
            if (pressableIn(found))
                return "match";
        }
        if (!anyValid)
            return "invalid";
        return anyFound ? "found, not usable" : "no match";
    }
    // The message by id: the bubble mode names it, the other only by the mount
    // scope. Copies inside another extension's UI are skipped, since it can reuse
    // ids.
    function messageNode(id) {
        const want = String(id == null ? "" : id);
        if (!want)
            return null;
        try {
            const named = document.querySelectorAll('[data-message-id="' + want.replace(/"/g, '\\"') + '"]');
            for (let i = 0; i < named.length; i++)
                if (!named[i].closest(OTHER_UI))
                    return named[i];
            const mounts = document.querySelectorAll('[data-spindle-scope^="message:"]');
            for (let i = 0; i < mounts.length; i++) {
                if (mounts[i].closest(OTHER_UI))
                    continue;
                const parts = String(mounts[i].getAttribute("data-spindle-scope") || "").split(":");
                if (parts.length > 1 && parts[1] === want)
                    return mounts[i].closest
                        ? mounts[i].closest("[data-message-id]") || mounts[i].parentElement
                        : mounts[i].parentElement;
            }
        }
        catch (_) { }
        return null;
    }
    // ---- The new text fades in ----
    // On "landing", the shown text is copied; when Lumiverse draws the new text
    // the copy fades out over it. Height is not animated, since Lumiverse pins
    // the chat bottom while a height changes, which would slide the chat.
    const FADE_MS = 420;
    // A copy is dropped if no new text arrives in this time (milliseconds).
    const LANDING_WAIT_MS = 4000;
    const landings = new Map();
    const fading = new Set();
    function textBoxOf(id) {
        const row = messageNode(id);
        if (!row)
            return null;
        const box = row.querySelector('[data-component="MessageContent"]');
        if (!box || box.closest(OTHER_UI))
            return null;
        return box;
    }
    // Excluded: boxes holding another extension's parts, frames, video or
    // drawings (they restart or go blank in a copy), off screen or being edited.
    function canFade(box) {
        if (typeof box.animate !== "function")
            return false;
        if (box.querySelector(OTHER_UI + ",iframe,video,audio,canvas,object,embed,textarea"))
            return false;
        try {
            if (getComputedStyle(box).position === "static")
                return false;
        }
        catch (_) {
            return false;
        }
        const r = box.getBoundingClientRect();
        if (r.height <= 0 || r.bottom < 0 || r.top > (window.innerHeight || 0))
            return false;
        return true;
    }
    // Lumiverse's children, without our copies.
    function ownChildren(box) {
        return Array.from(box.children).filter((c) => !c.hasAttribute("data-arf-landing"));
    }
    function ownHTML(box) {
        return ownChildren(box)
            .map((c) => c.outerHTML)
            .join("");
    }
    // Lumiverse hides or empties a box (and hides the row) while display regex
    // scripts run on new text.
    function rebuilding(box) {
        return box.hasAttribute("data-display-pending") || !!box.querySelector("[data-display-pending]");
    }
    // Built once the piece the backend sent is on screen; other changes are not
    // the write. A display regex can change words, so a short piece holding the
    // first differing letter and the one before suffices. If the end was removed,
    // the new text ends with the mark.
    const MARK_PIECE = 16;
    function showsMark(box, mark) {
        if (!mark.text)
            return true;
        const key = keyOf(ownChildren(box)
            .map((c) => textOutsideOthers(c))
            .join(""));
        if (mark.end)
            return key.endsWith(mark.text);
        if (key.indexOf(mark.text) >= 0)
            return true;
        const first = Math.max(0, mark.at - MARK_PIECE + 1);
        const last = Math.min(mark.at - 1, mark.text.length - MARK_PIECE);
        for (let i = first; i <= last; i++)
            if (key.indexOf(mark.text.slice(i, i + MARK_PIECE)) >= 0)
                return true;
        return false;
    }
    function copyOf(box) {
        const copy = document.createElement("div");
        copy.setAttribute("data-arf-landing", "");
        copy.setAttribute("aria-hidden", "true");
        copy.setAttribute("inert", "");
        for (const child of ownChildren(box)) {
            const twin = child.cloneNode(true);
            twin.removeAttribute("id");
            for (const named of Array.from(twin.querySelectorAll("[id]")))
                named.removeAttribute("id");
            copy.appendChild(twin);
        }
        return copy;
    }
    // Inside the box's padding, so old words sit where drawn.
    function placeCopy(copy, box) {
        let top = "0px";
        let left = "0px";
        let right = "0px";
        try {
            const cs = getComputedStyle(box);
            top = cs.paddingTop || top;
            left = cs.paddingLeft || left;
            right = cs.paddingRight || right;
        }
        catch (_) { }
        copy.style.cssText =
            "position:absolute;top:" + top + ";left:" + left + ";right:" + right + ";margin:0;pointer-events:none";
    }
    function innerTall(box) {
        let tall = box.offsetHeight;
        try {
            const cs = getComputedStyle(box);
            if (cs.boxSizing !== "border-box") {
                for (const side of ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"])
                    tall -= parseFloat(cs[side]) || 0;
            }
        }
        catch (_) { }
        return Math.max(0, Math.round(tall));
    }
    function letGo(was) {
        const held = was.held;
        if (!held)
            return;
        was.held = null;
        for (const row of held.rows) {
            try {
                row.removeAttribute("data-arf-holding");
            }
            catch (_) { }
        }
        try {
            held.size && held.size.cancel();
        }
        catch (_) { }
    }
    function dropLanding(key) {
        const was = landings.get(key);
        if (!was)
            return;
        landings.delete(key);
        try {
            was.watch.disconnect();
        }
        catch (_) { }
        clearTimeout(was.timer);
        if (was.held) {
            letGo(was);
            try {
                was.copy.remove();
            }
            catch (_) { }
        }
    }
    function landing(messageId, mark, at, end) {
        const key = String(messageId == null ? "" : messageId);
        if (!key)
            return;
        dropLanding(key);
        // With Reduce motion the old text is still held over the rebuild, then
        // swaps at once.
        const box = textBoxOf(key);
        if (!box)
            return;
        // End a running fade first, so its copy is not copied.
        for (const item of Array.from(fading))
            if (item.copy.parentElement === box)
                endFade(item);
        if (!canFade(box))
            return;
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
    // Keeps the old text, at its height, while Lumiverse builds the new one.
    function hold(key, was, box) {
        const copy = was.copy;
        if (copy.parentElement !== box) {
            placeCopy(copy, box);
            box.appendChild(copy);
        }
        if (was.held)
            return;
        const rows = [];
        for (let el = box.parentElement; el; el = el.parentElement) {
            if (el.getAttribute("data-message-id") === key) {
                el.setAttribute("data-arf-holding", "");
                rows.push(el);
            }
        }
        let size = null;
        try {
            const tall = was.tall + "px";
            size = box.animate([{ minHeight: tall }, { minHeight: tall }], { duration: LANDING_WAIT_MS, fill: "forwards" });
        }
        catch (_) { }
        was.held = { rows: rows, size: size };
    }
    // Runs on mutation, before paint, so the new text never flashes first.
    function land(key) {
        const was = landings.get(key);
        if (!was)
            return;
        const box = textBoxOf(key);
        if (!box)
            return dropLanding(key);
        if (rebuilding(box))
            return hold(key, was, box);
        if (ownHTML(box) === was.html)
            return;
        if (!showsMark(box, was.mark)) {
            // Not the write: recopy so the fade starts from what was last shown, and
            // release a held message.
            if (was.held) {
                letGo(was);
                try {
                    was.copy.remove();
                }
                catch (_) { }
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
                try {
                    copy.remove();
                }
                catch (_) { }
            }
            return;
        }
        const own = ownChildren(box);
        placeCopy(copy, box);
        box.appendChild(copy);
        const timing = { duration: FADE_MS, easing: "ease-in-out" };
        const runs = [copy.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, fill: "forwards" })];
        for (const child of own)
            runs.push(child.animate([{ opacity: 0 }, { opacity: 1 }], timing));
        const item = { copy: copy, runs: runs };
        fading.add(item);
        runs[0].onfinish = () => endFade(item);
        runs[0].oncancel = () => endFade(item);
    }
    function endFade(item) {
        if (!fading.delete(item))
            return;
        for (const run of item.runs) {
            try {
                run.cancel();
            }
            catch (_) { }
        }
        try {
            item.copy.remove();
        }
        catch (_) { }
    }
    disposers.push(() => {
        for (const key of Array.from(landings.keys()))
            dropLanding(key);
        for (const item of Array.from(fading))
            endFade(item);
    });
    // Letters and digits only, since markdown rendering removes characters such
    // as asterisks and underscores from the screen text.
    function textKey(raw) {
        return keyOf(raw).slice(0, 240);
    }
    function keyOf(raw) {
        return String(raw == null ? "" : raw)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "");
    }
    // Other extensions' parts are not the reply's words.
    function bodyKey(msg) {
        try {
            const body = msg && msg.querySelector ? msg.querySelector('[data-component="MessageContent"]') : null;
            if (!body)
                return "";
            return textKey(textOutsideOthers(body));
        }
        catch (_) {
            return "";
        }
    }
    function textOutsideOthers(root) {
        const out = [];
        const walk = document.createTreeWalker(root, 4 /* text */, {
            acceptNode: (n) => n.parentElement && n.parentElement.closest(OTHER_UI) && root.contains(n.parentElement.closest(OTHER_UI))
                ? 2 /* reject */
                : 1 /* accept */,
        });
        for (let n = walk.nextNode(); n; n = walk.nextNode())
            out.push(String(n.nodeValue || ""));
        return out.join("");
    }
    // Brings a new swipe into view on builds that do not show it themselves, by
    // pressing next. Pressed only while the old text is on screen: on the last
    // swipe the button requests a paid new reply.
    const SWIPE_LOOK_MS = 320;
    const SWIPE_LOOKS = 6;
    // One wait per message, since a sweep refines several in a row.
    const swipeWaits = new Map();
    disposers.push(() => {
        swipeWaits.forEach((t) => clearTimeout(t));
        swipeWaits.clear();
    });
    function showSwipe(messageId, before, after, left) {
        if (typeof document === "undefined")
            return;
        const key = String(messageId == null ? "" : messageId);
        const togo = left == null ? SWIPE_LOOKS : left;
        const held = swipeWaits.get(key);
        if (held) {
            clearTimeout(held);
            swipeWaits.delete(key);
        }
        if (!key || togo <= 0)
            return;
        swipeWaits.set(key, setTimeout(() => {
            swipeWaits.delete(key);
            try {
                const msg = messageNode(messageId);
                // With no message on screen, wait.
                if (!msg) {
                    showSwipe(messageId, before, after, togo - 1);
                    return;
                }
                const now = bodyKey(msg);
                const want = textKey(after);
                // Already showing.
                if (want && now.indexOf(want) >= 0)
                    return;
                const was = textKey(before);
                // The message moved to other text; do not press.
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
                // Press once: a second press could request a paid new reply.
            }
            catch (_) { }
        }, SWIPE_LOOK_MS));
    }
    // The reader's selectors, then the built-ins (deduplicated), so a saved or
    // picked selector does not break when Lumiverse renames the box. An empty box
    // still uses the built-ins.
    function inputPicks() {
        const out = [];
        for (const pick of splitSelectorList(String(cfg.inputSelector || "")).concat(INPUT_PICKS))
            if (out.indexOf(pick) < 0)
                out.push(pick);
        return out;
    }
    // Whether a selector finds the input box, in the card's words.
    function inputSelectorState(sel) {
        const raw = String(sel || "").trim();
        if (!raw)
            return "blank";
        const parts = splitSelectorList(raw);
        if (!parts.length)
            return "blank";
        let anyValid = false;
        let anyFound = false;
        for (const part of parts) {
            let found = null;
            try {
                found = document.querySelectorAll(part);
                anyValid = true;
            }
            catch (_) {
                continue;
            }
            if (found.length)
                anyFound = true;
            if (boxIn(found))
                return "match";
        }
        if (!anyValid)
            return "invalid";
        return anyFound ? "found, not usable" : "no match";
    }
    // The writable match, shared so the card and the writer agree.
    function boxIn(found) {
        if (!found)
            return null;
        // The last on the page: the panel has a textarea too, and the chat input
        // sits lowest.
        for (let i = found.length - 1; i >= 0; i--) {
            const node = found[i];
            if (!node || node.disabled || node.readOnly)
                continue;
            if (!typeable(node))
                continue;
            if (node.closest && node.closest(".arf"))
                continue;
            if (node.closest && node.closest(OTHER_UI))
                continue;
            const box = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
            if (box && (!box.width || !box.height))
                continue;
            return node;
        }
        return null;
    }
    function boxUnder(pick) {
        try {
            return boxIn(document.querySelectorAll(pick));
        }
        catch (_) {
            return null;
        }
    }
    // Selectors are queried one at a time, since a combined query returns page
    // order.
    function composer() {
        for (const pick of inputPicks()) {
            const node = boxUnder(pick);
            if (node)
                return node;
        }
        return null;
    }
    // Use the native setter plus an input event, or the framework keeps the old
    // value and sends it.
    function setComposer(node, text) {
        try {
            const proto = Object.getPrototypeOf(node);
            const desc = Object.getOwnPropertyDescriptor(proto, "value");
            if (desc && desc.set)
                desc.set.call(node, text);
            else
                node.value = text;
            node.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
        }
        catch (_) {
            return false;
        }
    }
    let inputWaiting = null;
    let inputNode = null;
    // The draft before the refine, for putting back. Only held here, since drafts
    // are not saved.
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
        // One at a time, since all running state is shared.
        if (busy) {
            toast("A refine is already running. Wait for it, or stop it first.", true, "warning");
            return;
        }
        if (inputWaiting)
            return;
        inputNode = node;
        inputBefore = text;
        const id = newId();
        inputWaiting = id;
        log("refine", "refining what you are typing");
        // Nothing is saved to the chat. Uses the prompt for your own writing.
        send({ type: "try_refine", requestId: id, text: text, instruction: instructionFor(id) });
        // Mark busy now rather than at the first progress message.
        markBusy(true, "asking");
        paint();
    }
    // ---- the floating button and the input bar row ----
    let widget = null;
    // Removes the last button's listeners; null when none.
    let widgetOff = null;
    function dropWidget() {
        // Listeners first, since destroy can throw.
        try {
            widgetOff && widgetOff();
        }
        catch (_) { }
        widgetOff = null;
        // A pending read would overwrite the position after the button is gone.
        if (widgetSettle) {
            clearTimeout(widgetSettle);
            widgetSettle = null;
        }
        try {
            widget && widget.destroy && widget.destroy();
        }
        catch (_) { }
        widget = null;
        floatBtn = null;
    }
    // Where the button was last placed; a size change rebuilds from this, not a
    // measured rect, which drifted it upward.
    let widgetPlaced = null;
    // The delayed read after a drag, so dropWidget can cancel it.
    let widgetSettle = null;
    // Tells a refine ending from other idle repaints.
    let eyeWasWorking = false;
    let eyeDoneTimer = null;
    // Whether the ending refine was stopped.
    let eyeStopped = false;
    // Which kind of refine is running, for the floating button's mark. Empty
    // means plain.
    let runKind = "";
    disposers.push(() => {
        if (eyeDoneTimer)
            clearTimeout(eyeDoneTimer);
        eyeDoneTimer = null;
    });
    // Only the position, never the size (widgetAt). All zeros means the button is
    // off screen.
    function widgetPos() {
        try {
            const root = widget && widget.root;
            const r = root && root.getBoundingClientRect ? root.getBoundingClientRect() : null;
            if (!r)
                return null;
            if (!r.width && !r.height && !r.left && !r.top)
                return null;
            // Screen pixels converted to CSS pixels.
            return { x: Math.round(r.left / uiScale()), y: Math.round(r.top / uiScale()) };
        }
        catch (_) {
            return null;
        }
    }
    function raiseWidget(at) {
        if (widget)
            return;
        try {
            // Square, since the host's container may not be, giving an oval.
            const d = widgetWanted();
            // Without an explicit position (a rebuild), use the remembered one.
            if (!at && layout.float)
                at = layout.float;
            // Clamp so the whole button is on screen.
            const start = at
                ? {
                    x: Math.max(8, Math.min(at.x, vpW() / uiScale() - d - 8)),
                    y: Math.max(8, Math.min(at.y, vpH() / uiScale() - d - 8)),
                }
                : { x: 16, y: Math.max(16, Math.min(160, vpH() / uiScale() - d - 8)) };
            // The requested position, before the host snaps it.
            widgetPlaced = { x: start.x, y: start.y };
            widget = ctx.ui.createFloatWidget({
                width: d,
                height: d,
                initialPosition: start,
                snapToEdge: true,
                tooltip: "Auto Refine",
                chromeless: true,
            });
        }
        catch (_) {
            // ui_panels not granted: only the button is missing, and the panel says
            // so.
            widget = null;
            widgetFailed = true;
            log("problem", "could not create the floating button. Check that the UI panels permission (ui_panels) is granted.");
            return;
        }
        widgetFailed = false;
        widgetAt = widgetWanted();
        try {
            // Squared here, since the host container may not be.
            const root = widget.root;
            root.style.cssText = "width:100%;height:100%;display:flex;align-items:center;justify-content:center";
            const b = document.createElement("button");
            b.type = "button";
            b.className = "arf-float";
            b.setAttribute("aria-label", "Auto Refine");
            // The mark and ring are separate, so repainting the mark keeps a hold's
            // ring.
            const glyphBox = document.createElement("span");
            glyphBox.className = "arf-glyph";
            b.appendChild(glyphBox);
            b.insertAdjacentHTML("beforeend", holdRingSvg());
            paintFloat(b);
            // Tap acts; hold or right click opens the menu. Disarm listens on the
            // window in capture, since the host captures the pointer to drag and
            // pointerup never reaches the button.
            let held = null;
            let downAt = null;
            let menuOpened = false;
            const disarm = () => {
                if (held)
                    clearTimeout(held);
                held = null;
                downAt = null;
                try {
                    b.removeAttribute("data-arf-holding");
                }
                catch (_) { }
            };
            const onMove = (e) => {
                if (!downAt || !held)
                    return;
                const dx = Math.abs((e.clientX || 0) - downAt.x);
                const dy = Math.abs((e.clientY || 0) - downAt.y);
                // More than HOLD_SLOP (10px, as in Auto Retry) is a drag.
                if (dx > HOLD_SLOP || dy > HOLD_SLOP)
                    disarm();
            };
            // The host does not report where a drag ended, so read after a delay,
            // once it has snapped to an edge.
            const rememberWidget = () => {
                // Only one pending, so dropWidget can cancel it.
                if (widgetSettle)
                    clearTimeout(widgetSettle);
                widgetSettle = setTimeout(() => {
                    widgetSettle = null;
                    const at = widgetPos();
                    if (!at)
                        return;
                    // A size change grows around where the drag left it.
                    widgetPlaced = at;
                    if (layout.float && layout.float.x === at.x && layout.float.y === at.y)
                        return;
                    layout.float = at;
                    saveLayout();
                }, 400);
            };
            // Capture on the window, so a captured pointer still arrives.
            const onUp = () => {
                disarm();
                rememberWidget();
            };
            try {
                globalThis.addEventListener("pointerup", onUp, true);
                globalThis.addEventListener("pointercancel", onUp, true);
                globalThis.addEventListener("pointermove", onMove, true);
                // Removed per rebuild, not only at teardown, or listeners pile up.
                widgetOff = () => {
                    try {
                        globalThis.removeEventListener("pointerup", onUp, true);
                        globalThis.removeEventListener("pointercancel", onUp, true);
                        globalThis.removeEventListener("pointermove", onMove, true);
                    }
                    catch (_) { }
                    disarm();
                };
            }
            catch (_) { }
            b.addEventListener("pointerdown", (e) => {
                // After shutdown no hold starts.
                if (tornDown)
                    return;
                menuOpened = false;
                downAt = { x: (e && e.clientX) || 0, y: (e && e.clientY) || 0 };
                if (held)
                    clearTimeout(held);
                // The ring fills as the hold runs and clears on early release.
                b.setAttribute("data-arf-holding", "1");
                held = setTimeout(() => {
                    held = null;
                    menuOpened = true;
                    b.removeAttribute("data-arf-holding");
                    widgetMenu().catch((e) => {
                        log("problem", "the button's menu could not open: " + ((e && e.message) || String(e)));
                        toast("The button's menu could not open. The Log says why.", true, "warning");
                    });
                }, HOLD_MS);
            });
            b.addEventListener("click", (e) => {
                // A button left after shutdown removes itself.
                if (tornDown) {
                    try {
                        b.remove();
                    }
                    catch (_) { }
                    return;
                }
                disarm();
                // Suppress only if the menu opened, not by a flag that could stick.
                if (menuOpened) {
                    menuOpened = false;
                    return;
                }
                try {
                    e.preventDefault();
                    e.stopPropagation();
                }
                catch (_) { }
                widgetTap();
            });
            b.addEventListener("contextmenu", (e) => {
                try {
                    e.preventDefault();
                }
                catch (_) { }
                disarm();
                menuOpened = true;
                widgetMenu().catch((e) => {
                    log("problem", "the button's menu could not open: " + ((e && e.message) || String(e)));
                    toast("The button's menu could not open. The Log says why.", true, "warning");
                });
            });
            root.appendChild(b);
            floatBtn = b;
        }
        catch (_) { }
    }
    let floatBtn = null;
    let widgetAt = 0;
    const widgetWanted = () => Math.min(96, Math.max(28, Math.round(Number(cfg.widgetSize) || 44)));
    const widgetUp = () => !!widget && !!floatBtn;
    // Where the host draws the menu: under the button, or screen center. The host
    // draws nothing without a position.
    function anchorOf(btn) {
        try {
            const r = btn.getBoundingClientRect();
            if (r.width || r.height)
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom) };
        }
        catch (_) { }
        return { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) };
    }
    const widgetCarriesEntries = () => {
        try {
            return widgetUp() && typeof ctx?.ui?.showContextMenu === "function";
        }
        catch (_) {
            return false;
        }
    };
    // One tap: put back the last refine if chosen and there is one, else refine.
    function widgetTap() {
        // While busy, a tap stops.
        if (busy) {
            cancelRefine();
            return;
        }
        // A pending refine: open the tab, never accept on a tap.
        if (pending) {
            try {
                tab && tab.activate && tab.activate();
            }
            catch (_) { }
            toast("A refine is waiting for you in the Auto Refine tab.", true);
            return;
        }
        if (cfg.askPreset)
            askPreset(floatBtn, null, !refinesReplies());
        else if (refinesReplies())
            refineNow();
        else
            refineMineNow();
    }
    // Working, something to put back, or ready, like the message button.
    function paintFloat(b) {
        const el2 = b || floatBtn;
        if (!el2)
            return;
        // An in-page update can drop the stylesheet, so restore it.
        if (styleEl && !styleEl.isConnected)
            styleEl = null;
        injectStyle();
        try {
            const working = busy;
            // Why a tap would do nothing, such as on the home screen.
            const stuck = working ? "" : cfg.askPreset ? whyNotHere() : whyNot(!refinesReplies());
            // Icon at 52% of the button.
            const mark = String(Math.round(widgetWanted() * 0.52));
            // The mark is swapped only on size or kind change, so the eye can animate
            // between states (this runs 2.5 times a second while busy). The selection
            // mark is for refining a selection, and stays until the closing animation
            // ends.
            const doingNow = runKind === "part" ? "part" : "eye";
            const box = el2.querySelector && el2.querySelector(".arf-glyph");
            if (box && el2.getAttribute("data-arf-icon") !== mark + ":" + doingNow) {
                el2.setAttribute("data-arf-icon", mark + ":" + doingNow);
                // Shut from the first frame, or it would play the wake animation on
                // resize.
                box.innerHTML =
                    doingNow === "part" ? partIcon("read") : eyeIcon("shut", Number(mark));
                const drawn = box.querySelector("svg");
                if (drawn) {
                    drawn.setAttribute("width", mark);
                    drawn.setAttribute("height", mark);
                }
            }
            // State is a class so the lid animates. On finishing, a done state plays
            // once; do not rewrite the class while it plays, since this runs from the
            // clock.
            const eye = el2.querySelector ? el2.querySelector(".arf-eye") : null;
            if (eye) {
                const now = String(eye.getAttribute("class") || "");
                if (working) {
                    eyeWasWorking = true;
                    wearEye(eye, "arf-eye arf-eye-read");
                }
                else if (eyeWasWorking) {
                    eyeWasWorking = false;
                    const how = eyeStopped ? "arf-eye-stop" : "arf-eye-done";
                    // Read before the flag clears, to match the playing animation.
                    const overIn = eyeStopped ? EYE_STOP_MS : EYE_DONE_MS;
                    eyeStopped = false;
                    eye.setAttribute("class", "arf-eye " + how);
                    if (eyeDoneTimer)
                        clearTimeout(eyeDoneTimer);
                    eyeDoneTimer = setTimeout(() => {
                        eyeDoneTimer = null;
                        try {
                            const held = String(eye.getAttribute("class") || "");
                            if (held.indexOf("arf-eye-done") >= 0 || held.indexOf("arf-eye-stop") >= 0)
                                eye.setAttribute("class", "arf-eye arf-eye-shut");
                        }
                        catch (_) { }
                        // Back to the plain mark only after the close.
                        if (runKind) {
                            runKind = "";
                            paintFloat();
                        }
                    }, overIn + 60);
                }
                else if (now.indexOf("arf-eye-done") < 0 &&
                    now.indexOf("arf-eye-stop") < 0 &&
                    now !== "arf-eye arf-eye-shut") {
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
                    : (refinesReplies() ? "Refine the latest reply" : "Refine my latest message") +
                        (cfg.askPreset ? " with a preset you pick" : "") +
                        ". Hold for more.";
            el2.setAttribute("aria-label", el2.title);
        }
        catch (_) { }
    }
    // One menu at a time: Android raises contextmenu on a long press as well as
    // the hold timer.
    let menuToken = null;
    // Resolves to the tapped key or null. Lines go between groups only.
    async function hostMenu(groups, from) {
        if (menuToken)
            return null;
        const items = [];
        for (const group of groups) {
            if (!group.length)
                continue;
            if (items.length)
                items.push({ key: "line" + items.length, label: "", type: "divider" });
            for (const one of group)
                items.push(one);
        }
        const token = {};
        menuToken = token;
        try {
            const got = await ctx.ui.showContextMenu({ position: anchorOf(from), items: items });
            return got && got.selectedKey ? String(got.selectedKey) : null;
        }
        catch (e) {
            log("problem", "the menu could not be opened: " + ((e && e.message) || String(e)));
            toast("The menu could not open. The Log says why.", true, "warning");
            return null;
        }
        finally {
            if (menuToken === token)
                menuToken = null;
        }
    }
    // One refine with a chosen preset; the Prompt tab is unchanged. No id means
    // the latest reply, or with mine your latest message.
    const PRESET_LABEL = "Refine with a preset";
    // When the list last closed empty and from where, since the click that closes
    // it would reopen it.
    let presetShut = { at: 0, from: null };
    async function askPreset(from, messageId, mine) {
        if (tornDown || menuToken)
            return;
        if (from && presetShut.from === from && Date.now() - presetShut.at < 400)
            return;
        const why = busy ? "A refine is already running. Stop it first, or wait for it to finish." : whyNotHere();
        if (why) {
            toast(why, true, "warning");
            return;
        }
        if (typeof ctx?.ui?.showContextMenu !== "function") {
            log("problem", "this version of Lumiverse cannot open the list of presets");
            toast("This version of Lumiverse cannot open the list of presets. Turn off Ask which preset to use on the Setup tab to refine with one tap.", true, "warning");
            return;
        }
        const list = mine ? "userBlocks" : "blocks";
        const pick = String((mine ? cfg.presetPickYours : cfg.presetPick) || "");
        const built = builtIn().filter((p) => list in p.settings);
        const yours = presets.slice();
        const taken = yours.some((p) => p.name === pick);
        const row = (kind, p, i) => ({
            key: kind + i,
            label: p.name,
            active: p.name === pick && (kind === "yours" || !taken),
        });
        const groups = [[{ key: "head", label: "Comes with it", disabled: true }, ...built.map((p, i) => row("built", p, i))]];
        if (yours.length)
            groups.push([{ key: "headYours", label: "Yours", disabled: true }, ...yours.map((p, i) => row("yours", p, i))]);
        const chat = lastChatId;
        const got = await hostMenu(groups, from);
        if (tornDown)
            return;
        if (!got) {
            presetShut = { at: Date.now(), from: from };
            return;
        }
        const at = Number(got.replace(/\D/g, ""));
        const p = got.indexOf("yours") === 0 ? yours[at] : built[at];
        if (p && String(lastChatId) === String(chat))
            refineOne(messageId, mine, p);
    }
    // The hold or right-click menu, drawn by Lumiverse.
    async function widgetMenu() {
        if (tornDown)
            return;
        const menu = ctx && ctx.ui && ctx.ui.showContextMenu;
        if (typeof menu !== "function") {
            // Without the menu API, say where things are; Extras stays registered.
            log("problem", "this version of Lumiverse cannot open the button's menu");
            toast("Everything is in the Auto Refine tab in the drawer.", true);
            return;
        }
        if (menuToken)
            return;
        // No settings except the chat switch. Refine actions are here since the
        // message row only holds put back. Grouped with dividers.
        const groups = [];
        // A pending refine comes first.
        if (pending)
            groups.push([
                { key: "accept", label: "Accept the refine that is waiting" },
                { key: "decline", label: "Turn it down and keep the reply" },
            ]);
        groups.push([{ key: "open", label: "Open the Auto Refine tab" }]);
        const doing = [];
        // While running, only Stop is offered.
        if (busy)
            doing.push({ key: "stop", label: "Stop this refine" });
        // No "refine latest reply" entry: a tap does that.
        else {
            // Opens a box first; nothing refines on choosing it.
            if (refinesReplies())
                doing.push({ key: "instruction", label: ONCE_LABEL });
            // With Ask which preset on, a tap already does this.
            if (!cfg.askPreset)
                doing.push({ key: "preset", label: PRESET_LABEL });
            if (refinesReplies())
                doing.push({ key: "all", label: "Refine every reply in this chat" });
            // With only your messages refined, a tap already does this.
            if (refinesMine() && refinesReplies())
                doing.push({ key: "mine", label: "Refine my latest message" });
            if (refinesMine())
                doing.push({ key: "allmine", label: "Refine all my messages in this chat" });
        }
        const back = newestBack();
        if (back)
            doing.push({
                key: "undo",
                label: back.kind === "draft" ? "Put your draft back" : "Put the last refine back",
            });
        // Only while text is selected.
        if (!busy && pickedHere()) {
            doing.push({ key: "part", label: "Refine the part I selected" });
            doing.push({ key: "snip", label: "Take out what I selected" });
        }
        // Needs a chat and What to refine to include your messages.
        if (cfg.inputRefine && refinesMine() && !outsideAnyChat())
            doing.push({ key: "draft", label: "Refine what I am typing" });
        groups.push(doing);
        // All that are on, then each; with one on, listed once. Own group, so put
        // back stays near the top.
        const cuts = [];
        if (!busy)
            for (const mine of [false, true]) {
                if (!cutsOn(mine) || !(mine ? refinesMine() : refinesReplies()))
                    continue;
                const where = mine ? " on my latest message" : " on the latest reply";
                const on = Object.keys(CUT_NAMES).filter((k) => cutsOn(mine, k));
                cuts.push({ key: mine ? "cutsmine" : "cuts", label: (on.length > 1 ? cutsName(mine) : CUT_NAMES[on[0]]) + where });
                if (on.length > 1)
                    for (const k of on)
                        cuts.push({ key: (mine ? "alonemine-" : "alone-") + k, label: CUT_NAMES[k] + where });
            }
        groups.push(cuts);
        if (lastChatId != null && !outsideAnyChat())
            groups.push([{ key: "chat", label: chatIsOff(lastChatId) ? "Turn on in this chat" : "Turn off in this chat" }]);
        // Last: the only entries that remove the button.
        groups.push([
            { key: "hide", label: "Hide this button" },
            { key: "off", label: "Turn Auto Refine off" },
        ]);
        const picked = await hostMenu(groups, floatBtn);
        if (!picked)
            return;
        if (picked === "hide") {
            cfg.widgetOn = false;
            persist(true);
            toast("The floating button is hidden. Switch it back on under Setup.", true);
            paint();
            return;
        }
        if (picked === "accept")
            takePending(true);
        else if (picked === "decline")
            takePending(false);
        else if (picked === "stop")
            cancelRefine();
        // Through askSweep, which confirms and reports why it cannot run.
        else if (picked === "all")
            askSweep();
        else if (picked === "mine")
            refineMineNow();
        else if (picked === "instruction")
            openInstructionRefine();
        else if (picked === "preset")
            askPreset(floatBtn, null, !refinesReplies());
        else if (picked === "allmine")
            askSweep(true);
        else if (picked === "cuts")
            swapOne(null);
        else if (picked === "cutsmine")
            swapOne(null, true);
        else if (/^alone(mine)?-/.test(picked))
            swapOne(null, picked.indexOf("alonemine-") === 0, picked.split("-")[1]);
        else if (picked === "undo") {
            const back = newestBack();
            if (back && back.kind === "draft")
                putDraftBack();
            else if (back)
                askUndo(back.one.chatId, back.one.messageId);
        }
        else if (picked === "part")
            refinePicked();
        else if (picked === "snip")
            snipPicked();
        else if (picked === "draft")
            refineInput();
        else if (picked === "open") {
            try {
                tab && tab.activate && tab.activate();
            }
            catch (_) { }
        }
        else if (picked === "chat") {
            if (lastChatId != null)
                switchHere(!chatIsOff(lastChatId));
        }
        else if (picked === "off") {
            cfg.enabled = false;
            persist(true);
            paint();
        }
    }
    function syncExtras() {
        // Rebuilt on size change, since the host cannot resize it. The position
        // carries over from widgetPlaced, centered; raiseWidget clamps.
        let moveTo = null;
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
        if (cfg.widgetOn && cfg.enabled)
            raiseWidget(moveTo);
        else
            dropWidget();
        // Decided before the Extras row, which depends on whether a button exists.
        // Extras holds the menu entries only when there is no floating button (off
        // or ui_panels refused). Includes refining the latest reply, since the
        // message row only holds put back.
        const inExtras = !!cfg.enabled && !!cfg.inputRefine && !widgetCarriesEntries();
        extra("auto-refine-now", "Refine the latest reply", inExtras && refinesReplies(), () => refineNow());
        extra("auto-refine-instruction", ONCE_LABEL, inExtras && refinesReplies(), () => openInstructionRefine(), instructionIcon);
        extra("auto-refine-preset", PRESET_LABEL, inExtras, () => askPreset(composer(), null, !refinesReplies()), presetIcon);
        extra("auto-refine-mine", "Refine my latest message", inExtras && refinesMine(), () => refineMineNow(), mineIcon);
        extra("auto-refine-input", "Refine what I am typing", inExtras && refinesMine(), () => refineInput(), typingIcon);
        // Only with the Extras row on and a selection. The panel always offers it.
        extra("auto-refine-part", "Refine the part I selected", inExtras && !!pickedHere(), () => refinePicked(), partIcon);
        extra("auto-refine-snip", "Take out what I selected", inExtras && !!pickedHere(), () => snipPicked(), snipIcon);
        // Two entries, one per direction, since Lumiverse cannot rename an entry.
        const here = lastChatId != null && !outsideAnyChat();
        const offHere = here && chatIsOff(lastChatId);
        extra("auto-refine-chat-off", "Turn Auto Refine off in this chat", inExtras && here && !offHere, () => switchHere(true), chatSwitchIcon(false));
        extra("auto-refine-chat-on", "Turn Auto Refine on in this chat", inExtras && here && offHere, () => switchHere(false), chatSwitchIcon(true));
        // Last, since these start watching the page.
        watchSlots();
    }
    // Notified, since nothing visible changes after a menu closes.
    function switchHere(off) {
        if (lastChatId == null)
            return;
        setChatOff(lastChatId, off);
        toast(off ? "Auto Refine is off in this chat. Every other chat carries on as it is." : "Auto Refine is on again in this chat.", true);
    }
    // Registered by id, so never twice.
    const extras = new Map();
    function extra(id, label, want, run, art) {
        const had = extras.get(id);
        if (want && !had) {
            try {
                if (ctx.ui && typeof ctx.ui.registerInputBarAction === "function") {
                    const made = ctx.ui.registerInputBarAction({ id: id, label: label, iconSvg: (art || refineIcon)() });
                    if (made && typeof made.onClick === "function")
                        made.onClick(run);
                    extras.set(id, made);
                }
            }
            catch (_) {
                extras.delete(id);
            }
        }
        else if (!want && had) {
            try {
                had.destroy && had.destroy();
            }
            catch (_) { }
            extras.delete(id);
        }
    }
    disposers.push(() => {
        dropWidget();
        extras.forEach((one) => {
            try {
                one && one.destroy && one.destroy();
            }
            catch (_) { }
        });
        extras.clear();
    });
    // ---- buttons in Lumiverse's own slots ----
    // Extensions fill the host's mount points, which carry the chat or message in
    // scope. Class names carry a build hash, so do not match them. The message
    // footer slot is inside the message; themes can move either.
    const BAR_SLOT = '[data-spindle-mount="chat_actions"]';
    // The action row mount is preferred; the footer is the fallback where a
    // display mode has no row.
    const MSG_ACTIONS = '[data-spindle-mount="message_actions"]';
    const MSG_FOOT = '[data-spindle-mount="message_footer"]';
    const MSG_SLOT = MSG_ACTIONS + "," + MSG_FOOT;
    // The message's button row, found by component name in bubble mode and from its
    // Edit button otherwise. The label is translated; the pencil icon's class is not.
    function actionBar(msg) {
        try {
            const pill = msg.querySelector('[data-component="BubbleActions"]');
            if (pill)
                return pill;
            const icon = msg.querySelector("button > svg.lucide-pencil");
            const edit = msg.querySelector('button[title="Edit"]') || (icon && !icon.closest(OTHER_UI) ? icon.parentElement : null);
            if (edit && edit.parentElement)
                return edit.parentElement;
        }
        catch (_) { }
        return null;
    }
    // While editing, the row is gone and only the footer mount remains, so add no
    // button there.
    function beingEdited(msg) {
        try {
            // The host's editor mount first; the textarea is the fallback.
            if (msg.querySelector('[data-spindle-mount="message_edit_actions"],textarea[name="message-edit-content"]'))
                return true;
            // Another extension's box, or our own, is not the host's editor.
            const boxes = msg.querySelectorAll('textarea,[contenteditable="true"]');
            for (let i = 0; i < boxes.length; i++) {
                const box = boxes[i];
                if (box.closest(OTHER_UI) || box.closest('[class^="arf-"],[class*=" arf-"]'))
                    continue;
                return true;
            }
        }
        catch (_) { }
        return false;
    }
    // The first button: the last is often a colored delete and the one before the
    // input bar's end a gear.
    function hostButton(bar) {
        try {
            const all = bar.querySelectorAll("button");
            for (let i = 0; i < all.length; i++) {
                const one = all[i];
                // Not ours or another extension's.
                if (!one.hasAttribute("data-arf-slot") && !one.closest(OTHER_UI))
                    return one;
            }
        }
        catch (_) { }
        return null;
    }
    // Copy the host button's classes (hashed per build) so themes and user CSS
    // apply; size and weight the mark from it too.
    function dressLikeHost(b, like) {
        if (!like)
            return false;
        try {
            // Some host buttons have no class; add no empty attribute.
            const worn = String(like.className || "");
            if (worn)
                b.className = worn;
            const ours = b.querySelector("svg");
            const theirs = like.querySelector("svg");
            if (ours && theirs) {
                const carry = ["width", "height", "stroke-width"];
                for (let i = 0; i < carry.length; i++) {
                    const v = theirs.getAttribute(carry[i]);
                    if (v)
                        ours.setAttribute(carry[i], v);
                }
            }
            return true;
        }
        catch (_) { }
        return false;
    }
    // So the watcher ignores our own writes.
    let filling = false;
    // Messages open for editing, so the watcher sees one close.
    let openEditors = [];
    // Whether an edited message closed or was redrawn.
    function editorClosed() {
        for (let i = 0; i < openEditors.length; i++) {
            const msg = openEditors[i];
            try {
                if (!msg.isConnected || !beingEdited(msg))
                    return true;
            }
            catch (_) {
                return true;
            }
        }
        return false;
    }
    let slotEye = null;
    let slotTimer = null;
    // A button in a host slot; while running it stops the refine.
    function slotButton(kind, title, run, art, like) {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-arf-slot", kind);
        b.title = title;
        b.setAttribute("aria-label", title);
        b.innerHTML = art ? art() : eyeIcon();
        if (!dressLikeHost(b, like || null))
            b.className = "arf-slot";
        // Marked as drawn, or the repaint pass would replace the icon and cut off
        // its wake animation.
        if (!art)
            b.setAttribute("data-arf-icon", "ready");
        b.addEventListener("click", (e) => {
            try {
                e.preventDefault();
                e.stopPropagation();
            }
            catch (_) { }
            // Stopping comes first, and only on the buttons that start a refine, not
            // the two selection buttons.
            if (busy && !art) {
                cancelRefine();
                return;
            }
            run(b);
        });
        return b;
    }
    // The second field of a slot scope shaped "message:<id>:...", which is the
    // host's own stable label.
    function slotId(node) {
        const parts = String(node.getAttribute("data-spindle-scope") || "").split(":");
        return parts.length > 1 && parts[1] ? String(parts[1]) : "";
    }
    // Whose each message is, for the chat on screen, so its button can follow
    // What to refine. The page does not say, so the backend reads it from the
    // chat.
    let roleChat = "";
    let roleById = {};
    let roleAsk = "";
    let roleSoon = null;
    // Each message asked about, when, and how many times. One the answer left
    // out, such as one not saved yet, is asked again after ROLE_WAIT_MS, up to
    // ROLE_ASKS_MAX times, until the chat changes or the backend says it is
    // ready.
    let roleAsked = new Map();
    const ROLE_ASKS_MAX = 3;
    // When the ask waiting on an answer went out.
    let roleSentAt = 0;
    // An ask sent before the backend was listening is never answered, so it is
    // given up after this many milliseconds.
    const ROLE_WAIT_MS = 5000;
    let roleGiveUp = null;
    function askRoles() {
        if (roleSoon || roleAsk || lastChatId == null)
            return;
        roleSoon = setTimeout(() => {
            roleSoon = null;
            if (lastChatId == null)
                return;
            const id = newId();
            roleAsk = id;
            roleSentAt = Date.now();
            send({ type: "message_roles", requestId: id, chatId: lastChatId });
            if (roleGiveUp)
                clearTimeout(roleGiveUp);
            roleGiveUp = setTimeout(() => {
                roleGiveUp = null;
                if (roleAsk !== id)
                    return;
                roleAsk = "";
                roleAsked = new Map();
                log("problem", "no answer about whose each message is yet, so it will be asked again");
                fillSlots();
            }, ROLE_WAIT_MS);
        }, 150);
    }
    // A message that has just finished is saved in the chat, so it is asked about
    // again even if the asks made while it was being written were used up.
    function messageLanded(id) {
        if (refinesReplies() && refinesMine() && !cfg.askPreset)
            return;
        const k = id == null ? "" : String(id);
        if (k && roleChat === String(lastChatId) && roleById[k])
            return;
        reaskRoles();
    }
    function reaskRoles() {
        roleAsk = "";
        roleAsked = new Map();
        if (roleGiveUp)
            clearTimeout(roleGiveUp);
        roleGiveUp = null;
        fillSlots();
    }
    function takeRoles(msg) {
        if (!msg || msg.requestId !== roleAsk)
            return;
        roleAsk = "";
        if (roleGiveUp)
            clearTimeout(roleGiveUp);
        roleGiveUp = null;
        if (!msg.ok) {
            log("problem", "could not tell whose each message is, so the button stays off the messages What to refine leaves out");
            return;
        }
        const chat = String(msg.chatId == null ? "" : msg.chatId);
        // Cleared for another chat only, so the count of asks carries on in this
        // one.
        if (chat !== roleChat && chat !== String(lastChatId))
            roleAsked = new Map();
        roleChat = chat;
        roleById = msg.roles && typeof msg.roles === "object" ? msg.roles : {};
        // A message first seen while this ask was out is asked about now if the
        // answer left it out.
        let missed = false;
        roleAsked.forEach((one, id) => {
            if (one.at >= roleSentAt && !roleById[id] && one.n < ROLE_ASKS_MAX) {
                one.n++;
                missed = true;
            }
        });
        if (missed)
            askRoles();
        fillSlots();
        // A selection made before this answer waited on it to know whose message it
        // is in.
        if (pickedRun) {
            reveal();
            syncExtrasSoon();
            syncSelBarSoon();
        }
    }
    disposers.push(() => {
        if (roleSoon)
            clearTimeout(roleSoon);
        roleSoon = null;
        if (roleGiveUp)
            clearTimeout(roleGiveUp);
        roleGiveUp = null;
    });
    // With one side off, a button waits until the backend has said whose the
    // message is. With Ask which preset to use on, whose it is decides which
    // presets are listed, so it is asked with both sides on too.
    function buttonFor(id) {
        const both = refinesReplies() && refinesMine();
        if (both && !cfg.askPreset)
            return true;
        if (roleChat !== String(lastChatId) || !roleById[id]) {
            // Counted only when a question goes out for it. Seen again while one is
            // already out, it waits for that answer.
            const had = roleAsked.get(id);
            const out = !!(roleSoon || roleAsk);
            if (!had) {
                roleAsked.set(id, { at: Date.now(), n: 1 });
                askRoles();
            }
            else if (!out && had.n < ROLE_ASKS_MAX && (roleChat !== String(lastChatId) || Date.now() - had.at > ROLE_WAIT_MS)) {
                had.at = Date.now();
                had.n++;
                askRoles();
            }
            return both;
        }
        return roleById[id] === "user" ? refinesMine() : refinesReplies();
    }
    // Puts both buttons in line with the settings and with what the host has
    // redrawn. Cheap to call.
    function fillSlots() {
        if (typeof document === "undefined")
            return;
        // The button in the chat's own row refines the latest reply, so it shows
        // only while replies are refined.
        const wantBar = !!cfg.enabled && !!cfg.barButton && refinesReplies();
        const wantMsg = !!cfg.enabled && !!cfg.messageButton;
        filling = true;
        try {
            // Unwanted buttons and the rows made for message buttons come out first.
            if (!wantBar || !wantMsg) {
                const stale = document.querySelectorAll("[data-arf-slot]");
                for (let i = 0; i < stale.length; i++) {
                    const one = stale[i];
                    const kind = String(one.getAttribute("data-arf-slot") || "");
                    // The toolbar carries three of these, so which setting a button
                    // follows is read from where it sits.
                    if (kind.indexOf("bar") === 0 ? wantBar : wantMsg)
                        continue;
                    const row = one.parentElement;
                    try {
                        one.remove();
                        if (row && row.classList && row.classList.contains("arf-slot-row"))
                            row.remove();
                    }
                    catch (_) { }
                }
            }
            // Read once, so the toolbar and the row under a message agree.
            const holding = pickedHere();
            const editors = [];
            if (wantBar) {
                const bar = document.querySelector(BAR_SLOT);
                if (bar && !bar.closest(OTHER_UI)) {
                    // The host puts this mount inside its row of controls, so the button
                    // to copy is one of that row's.
                    const like = hostButton(bar.parentElement || bar);
                    if (!bar.querySelector('[data-arf-slot="bar"]'))
                        bar.appendChild(slotButton("bar", "Refine the latest reply", (from) => (cfg.askPreset ? askPreset(from, null, false) : refineNow()), undefined, like));
                    // The toolbar handles a selection the same way the row under a
                    // message does.
                    const whole = bar.querySelector('[data-arf-slot="bar"]');
                    if (whole)
                        whole.style.display = holding ? "none" : "";
                    const part = bar.querySelector('[data-arf-slot="bar-part"]');
                    const snip = bar.querySelector('[data-arf-slot="bar-snip"]');
                    if (holding && !part)
                        bar.appendChild(slotButton("bar-part", "Refine the part I selected", () => refinePicked(), partIcon, like));
                    if (holding && !snip)
                        bar.appendChild(slotButton("bar-snip", "Take out what I selected", () => snipPicked(), snipIcon, like));
                    if (!holding) {
                        try {
                            if (part)
                                part.remove();
                            if (snip)
                                snip.remove();
                        }
                        catch (_) { }
                    }
                }
            }
            if (wantMsg) {
                const slots = document.querySelectorAll(MSG_SLOT);
                // One message can offer both mounts, and a mode change can leave both
                // on the page for a moment, so one is picked per message id. Where the
                // buttons go is decided from the message, below.
                const picked = {};
                for (let i = 0; i < slots.length; i++) {
                    const slot = slots[i];
                    // Another extension can draw its own chat with the same mounts.
                    if (slot.closest(OTHER_UI))
                        continue;
                    const id = slotId(slot);
                    if (!id || picked[id])
                        continue;
                    picked[id] = slot;
                }
                for (const id in picked) {
                    const slot = picked[id];
                    // The message this mount belongs to, and the row of buttons the host
                    // drew on it. Only one display mode puts a mount inside that row, but
                    // the row is there in both.
                    const msg = slot.closest
                        ? slot.closest("[data-message-id]") || slot.parentElement
                        : slot.parentElement;
                    // A message open for editing carries none of this extension's
                    // buttons.
                    if (msg && beingEdited(msg)) {
                        editors.push(msg);
                        try {
                            const on = msg.querySelectorAll("[data-arf-slot]");
                            for (let k = 0; k < on.length; k++)
                                on[k].remove();
                            const gone = msg.querySelectorAll(".arf-slot-row");
                            for (let k = 0; k < gone.length; k++)
                                gone[k].remove();
                        }
                        catch (_) { }
                        continue;
                    }
                    // A message on the side What to refine has off carries none of this
                    // extension's buttons.
                    if (!buttonFor(id)) {
                        if (msg)
                            try {
                                const on = msg.querySelectorAll("[data-arf-slot]");
                                for (let k = 0; k < on.length; k++)
                                    on[k].remove();
                                const gone = msg.querySelectorAll(".arf-slot-row");
                                for (let k = 0; k < gone.length; k++)
                                    gone[k].remove();
                            }
                            catch (_) { }
                        continue;
                    }
                    const bar = msg ? actionBar(msg) : null;
                    // Buttons go in the host's mount inside its row, else in the row
                    // itself. With no row, in a row of this extension's own under the
                    // message.
                    let into;
                    let like = null;
                    if (bar) {
                        like = hostButton(bar);
                        const mount = bar.querySelector(MSG_ACTIONS);
                        into = mount || bar;
                    }
                    else {
                        let row = slot.querySelector(".arf-slot-row");
                        if (!row) {
                            row = document.createElement("div");
                            row.className = "arf-slot-row";
                            slot.appendChild(row);
                        }
                        into = row;
                    }
                    // Removes what a change of display mode leaves elsewhere in the
                    // message.
                    if (msg)
                        try {
                            const stale2 = msg.querySelectorAll("[data-arf-slot]");
                            for (let k = 0; k < stale2.length; k++) {
                                const one = stale2[k];
                                if (one.parentElement !== into)
                                    one.remove();
                            }
                            const rows = msg.querySelectorAll(".arf-slot-row");
                            for (let k = 0; k < rows.length; k++) {
                                const one = rows[k];
                                if (one !== into && !one.querySelector("[data-arf-slot]"))
                                    one.remove();
                            }
                        }
                        catch (_) { }
                    // Lumiverse can reuse a message's row for another message, such as
                    // after a delete, so buttons for another id are replaced.
                    const had = into.querySelector('[data-arf-slot="message"]');
                    if (had && had.getAttribute("data-arf-message") !== id) {
                        try {
                            into.querySelectorAll("[data-arf-slot]").forEach((n) => n.remove());
                        }
                        catch (_) { }
                    }
                    if (!into.querySelector('[data-arf-slot="message"]')) {
                        const made = slotButton("message", "Refine this message", (from) => (cfg.askPreset ? askPresetFor(from, id) : refineOne(id)), undefined, like);
                        made.setAttribute("data-arf-message", id);
                        into.appendChild(made);
                    }
                    // The selection buttons, only on the message the selection is in.
                    // Left alone while a selection is being dragged, since adding or
                    // removing a button moves the text under the finger.
                    if (!pickSettled)
                        continue;
                    const mine = !!holding && String(holding.messageId) === id;
                    // While text is selected in this message, the button that refines all
                    // of it is hidden.
                    const whole = into.querySelector('[data-arf-slot="message"]');
                    if (whole)
                        whole.style.display = mine ? "none" : "";
                    const part = into.querySelector('[data-arf-slot="part"]');
                    const snip = into.querySelector('[data-arf-slot="snip"]');
                    if (mine && !part)
                        into.appendChild(slotButton("part", "Refine the part I selected", () => refinePicked(), partIcon, like));
                    if (mine && !snip)
                        into.appendChild(slotButton("snip", "Take out what I selected", () => snipPicked(), snipIcon, like));
                    if (!mine) {
                        try {
                            if (part)
                                part.remove();
                            if (snip)
                                snip.remove();
                        }
                        catch (_) { }
                    }
                }
            }
            openEditors = editors;
            paintSlots();
            // A mark added during a running refine has to be painted as running too.
            paintEyes(busy);
        }
        catch (_) {
        }
        finally {
            filling = false;
        }
    }
    function fillSlotsSoon() {
        if (slotTimer)
            return;
        slotTimer = setTimeout(() => {
            slotTimer = null;
            fillSlots();
        }, SETTLE_MS);
    }
    // The icon is swapped only when it would draw differently, or the spinner
    // restarts on every repaint.
    function paintSlots() {
        if (typeof document === "undefined")
            return;
        let found = null;
        try {
            found = document.querySelectorAll("[data-arf-slot]");
        }
        catch (_) {
            return;
        }
        for (let i = 0; i < found.length; i++) {
            const one = found[i];
            const slot = String(one.getAttribute("data-arf-slot") || "");
            // The selection buttons draw their own mark and never spin.
            const cuts = slot === "snip" || slot === "bar-snip";
            if (cuts || slot === "part" || slot === "bar-part") {
                const off = cuts ? snipping || busy : busy;
                if (off)
                    one.setAttribute("aria-busy", "true");
                else
                    one.removeAttribute("aria-busy");
                continue;
            }
            const kind = busy ? "working" : "ready";
            if (one.getAttribute("data-arf-icon") !== kind) {
                one.setAttribute("data-arf-icon", kind);
                // The mark is not replaced, which would stop its animation; the reading
                // state is a class set on every mark at once. The label names what
                // pressing does now, for screen readers.
                const said = busy
                    ? "Stop this refine"
                    : slot === "bar"
                        ? "Refine the latest reply"
                        : "Refine this message";
                one.title = said;
                one.setAttribute("aria-label", said);
            }
            if (busy)
                one.setAttribute("aria-busy", "true");
            else
                one.removeAttribute("aria-busy");
        }
    }
    // The host redraws this area often, and a streaming chat mutates constantly,
    // so it is watched only while a button is wanted.
    function watchSlots() {
        const want = !!cfg.enabled && (!!cfg.barButton || !!cfg.messageButton);
        if (want && !slotEye) {
            try {
                slotEye = new MutationObserver(() => {
                    if (filling)
                        return;
                    // An editor closing is handled at once, so these buttons return
                    // together with the host's own. Other changes wait for the settle.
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
                if (document.body)
                    slotEye.observe(document.body, { childList: true, subtree: true });
            }
            catch (_) {
                slotEye = null;
            }
        }
        else if (!want && slotEye) {
            try {
                slotEye.disconnect();
            }
            catch (_) { }
            slotEye = null;
        }
        fillSlots();
    }
    disposers.push(() => {
        if (slotTimer)
            clearTimeout(slotTimer);
        slotTimer = null;
        try {
            slotEye && slotEye.disconnect();
        }
        catch (_) { }
        slotEye = null;
        try {
            const mine = document.querySelectorAll("[data-arf-slot]");
            for (let i = 0; i < mine.length; i++) {
                const one = mine[i];
                const row = one.parentElement;
                one.remove();
                if (row && row.classList && row.classList.contains("arf-slot-row"))
                    row.remove();
            }
        }
        catch (_) { }
    });
    // Cancels whatever is running; safe when nothing is. A sweep counts as
    // running between two messages, where busy is false.
    function cancelRefine() {
        if (!busy && !sweep)
            return;
        // Set before the answer comes, so a stopped refine does not blink like a
        // finished one.
        eyeStopped = true;
        send({ type: "cancel_refine", requestId: newId() });
        log("refine", "asked it to stop");
    }
    const stopRefine = cancelRefine;
    // ---- every reply in the chat ----
    // The running sweep, or null. Held here because the card is rebuilt on every
    // repaint.
    let sweep = null;
    let sweepAsk = null;
    // Whether the sweep is over your own messages, for the wording of the card
    // and the ending.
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
        // Always confirmed first: this writes over a whole chat and costs a model
        // call per reply.
        confirmSweep(mine);
    }
    function startSweep(mine = false) {
        sweep = { at: 0, of: 0, saved: 0, skipped: 0 };
        sweepMine = mine;
        sweepAsk = newId();
        // The same watchdog as other requests, since a backend that is not running
        // answers nothing.
        armAck();
        log("refine", mine ? "going through your messages in this chat" : "going through every reply in this chat");
        send({ type: "refine_all", requestId: sweepAsk, chatId: lastChatId, mine: mine });
        paint();
    }
    // ---- refining part of a reply ----
    //
    // The last run of text selected inside a message, kept because pressing
    // anything to ask for the refine clears the selection. ahead is the text from
    // the start of the message to the selection; the backend counts through it to
    // tell identical runs apart.
    let pickedRun = null;
    // Reads the message id from the host's mount scope, "message:<id>:...". Class
    // names carry a build hash, and another extension's attributes may be absent.
    function messageUnder(node) {
        try {
            const el = node && node.nodeType === 3 ? node.parentElement : node;
            const body = el && el.closest ? el.closest('[data-component="MessageContent"]') : null;
            if (!body || !body.parentElement)
                return null;
            // A message drawn inside another extension's part is a copy, and a card
            // another extension put inside a reply is not part of the reply.
            if (body.closest(OTHER_UI) || (el.closest && el.closest(OTHER_UI)))
                return null;
            const mount = body.parentElement.querySelector('[data-spindle-scope^="message:"]');
            if (!mount)
                return null;
            const parts = String(mount.getAttribute("data-spindle-scope") || "").split(":");
            if (parts.length < 2 || !parts[1])
                return null;
            return { id: parts[1], body: body };
        }
        catch (_) {
            return null;
        }
    }
    // The part of the selection inside one reply's MessageContent element, or
    // null. Blank space dragged past either end is trimmed; any words outside the
    // reply, or a second reply, give null.
    function pickedRange(sel) {
        try {
            if (!sel || !sel.rangeCount || sel.isCollapsed)
                return null;
            const whole = sel.getRangeAt(0);
            const atStart = messageUnder(whole.startContainer);
            const atEnd = messageUnder(whole.endContainer);
            let found = atStart && atEnd && atStart.id === atEnd.id ? atStart : null;
            let range = whole;
            let cutStart = false;
            let cutEnd = false;
            if (!found) {
                const hit = [];
                for (const body of Array.from(document.querySelectorAll('[data-component="MessageContent"]'))) {
                    if (!whole.intersectsNode(body))
                        continue;
                    const m = messageUnder(body);
                    if (m && !hit.some((h) => h.id === m.id))
                        hit.push(m);
                }
                if (hit.length !== 1)
                    return null;
                found = hit[0];
                range = whole.cloneRange();
                cutStart = !found.body.contains(whole.startContainer);
                cutEnd = !found.body.contains(whole.endContainer);
                if (cutStart)
                    range.setStart(found.body, 0);
                if (cutEnd)
                    range.setEnd(found.body, found.body.childNodes.length);
                // Only blank space may be trimmed off.
                const outside = document.createRange();
                outside.setStart(whole.startContainer, whole.startOffset);
                outside.setEnd(range.startContainer, range.startOffset);
                if (String(outside.toString()).trim())
                    return null;
                outside.setStart(range.endContainer, range.endOffset);
                outside.setEnd(whole.endContainer, whole.endOffset);
                if (String(outside.toString()).trim())
                    return null;
            }
            // The selection's own text, with the page's spacing, which the backend
            // matches against the reply (a range's text has the markup's spacing).
            // Words in another extension's card inside the reply are left out.
            for (const part of Array.from(found.body.querySelectorAll(OTHER_UI)))
                if (range.intersectsNode(part) && String(part.textContent || "").trim())
                    return null;
            let text = String(sel.toString());
            if (cutStart)
                text = text.replace(/^\s+/, "");
            if (cutEnd)
                text = text.replace(/\s+$/, "");
            if (!text.trim())
                return null;
            return { found: found, range: range, text: text };
        }
        catch (_) {
            return null;
        }
    }
    // Whether the selection was made from its end back to its start.
    function pickedBackward(sel) {
        try {
            if (!sel || !sel.anchorNode || !sel.focusNode)
                return false;
            if (sel.anchorNode === sel.focusNode)
                return sel.focusOffset < sel.anchorOffset;
            const r = document.createRange();
            r.setStart(sel.anchorNode, sel.anchorOffset);
            r.setEnd(sel.focusNode, sel.focusOffset);
            return r.collapsed;
        }
        catch (_) {
            return false;
        }
    }
    // settled is false while a selection is being dragged. Only the bar follows
    // then: adding buttons to the message mid-drag moves the text and the
    // selection jumps.
    let pickOwed = false;
    // False from the first change of a drag until it settles.
    let pickSettled = true;
    function pickRedraw(settled) {
        if (!settled) {
            pickOwed = true;
            return;
        }
        pickOwed = false;
        // Redraws the panel's button, the chat input menu row, and the toolbar and
        // message buttons.
        paint();
        syncExtrasSoon();
        fillSlotsSoon();
    }
    function notePicked(settled = true) {
        pickSettled = settled;
        try {
            if (settled && pickOwed)
                pickRedraw(true);
            const sel = typeof getSelection === "function" ? getSelection() : null;
            // Null for a click, a selection outside every reply or one across two
            // replies, which clears the last one.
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
                // Measured to where the selection starts on the page. The anchor is its
                // end when it was made backwards, which would put the selection itself
                // in ahead.
                const run = document.createRange();
                run.selectNodeContents(found.body);
                run.setEnd(got.range.startContainer, got.range.startOffset);
                ahead = String(run.toString());
            }
            catch (_) {
                // With no readable range the count is empty, which the backend reads as
                // the first run.
                ahead = "";
            }
            const was = pickedRun;
            pickedRun = { chatId: lastChatId, messageId: found.id, text: text, ahead: ahead };
            // Redraws only on a first selection or a move to another reply, not on
            // every selection change.
            if (!was || was.messageId !== pickedRun.messageId)
                pickRedraw(settled);
            syncSelBarSoon(settled);
        }
        catch (_) { }
    }
    // ---- hold to select text in messages ----
    // With the switch on, a hold on message text selects it. Lumiverse opens its
    // own menu after a hold, and on Android its handler cancels the selection, so
    // the menu event is kept from it. Holds elsewhere on the message and mouse
    // right-clicks are left alone.
    let touchAt = 0;
    const HOLD_WINDOW_MS = 2500;
    function onMessageText(t) {
        try {
            const el = t && t.nodeType === 3 ? t.parentElement : t;
            if (!el || !el.closest)
                return false;
            if (!el.closest('[data-component="MessageContent"]'))
                return false;
            if (el.closest(OTHER_UI))
                return false;
            return !el.closest("a,button,input,textarea,select,summary,img,video,[role=button]");
        }
        catch (_) {
            return false;
        }
    }
    try {
        if (typeof document !== "undefined") {
            const onTouch = (e) => {
                touchAt = cfg.freeSelect && onMessageText(e && e.target) ? Date.now() : 0;
            };
            const onMenu = (e) => {
                if (!cfg.freeSelect || !touchAt || Date.now() - touchAt > HOLD_WINDOW_MS)
                    return;
                if (!onMessageText(e && e.target))
                    return;
                // Stopped, not canceled, so the device's selection goes ahead.
                // Lumiverse's own menu event is canceled as well.
                e.stopPropagation();
                if (!e.isTrusted)
                    e.preventDefault();
            };
            document.addEventListener("touchstart", onTouch, { capture: true, passive: true });
            document.addEventListener("contextmenu", onMenu, true);
            disposers.push(() => {
                try {
                    document.removeEventListener("touchstart", onTouch, true);
                    document.removeEventListener("contextmenu", onMenu, true);
                }
                catch (_) { }
            });
        }
    }
    catch (_) { }
    // The bar by a selection, kept inside the screen. Positions are read in
    // screen pixels and written in CSS pixels, since Lumiverse's UI Scale zooms
    // the page. It sits by the end being moved, and on a touch screen settles
    // below the selection, clear of the phone's copy menu above it.
    let selBar = null;
    let selBarFrame = 0;
    let selBarSnap = null;
    // While the selection is moving, the bar lets touches through so a dragging
    // finger cannot land on it.
    let selMoving = false;
    function syncSelBarSoon(settled = true) {
        selMoving = !settled;
        if (selBarFrame)
            return;
        try {
            selBarFrame = requestAnimationFrame(() => {
                selBarFrame = 0;
                syncSelBar();
            });
        }
        catch (_) {
            syncSelBar();
        }
    }
    function hideSelBar() {
        if (selBar)
            selBar.removeAttribute("data-arf-on");
    }
    function makeSelBar() {
        const bar = el("div", "arf-selbar");
        bar.setAttribute("data-arf-selbar", "1");
        bar.setAttribute("data-arf-glass", "");
        bar.setAttribute("role", "toolbar");
        bar.setAttribute("aria-label", "Auto Refine, for the text you selected");
        // Keeps a tap on the bar from clearing the selection before the button
        // hears it.
        const keep = (e) => {
            selBarSnap = pickedRun;
            try {
                e.preventDefault();
            }
            catch (_) { }
        };
        bar.addEventListener("pointerdown", keep);
        bar.addEventListener("mousedown", keep);
        const act = (label, mark, run) => {
            const b = button(label, false);
            b.className += " arf-mini2";
            b.setAttribute("data-arf-selbar-act", mark);
            b.addEventListener("click", () => {
                if (!pickedRun && selBarSnap)
                    pickedRun = selBarSnap;
                selBarSnap = null;
                run();
                try {
                    const sel = getSelection();
                    if (sel)
                        sel.removeAllRanges();
                }
                catch (_) { }
                hideSelBar();
            });
            bar.appendChild(b);
        };
        act("Refine it", "refine", () => refinePicked());
        act("Take it out", "snip", () => snipPicked());
        act("Copy", "copy", () => {
            const one = pickedRun;
            if (!one)
                return;
            copyText(one.text);
        });
        document.body.appendChild(bar);
        try {
            sweepReadable(bar);
        }
        catch (_) { }
        return bar;
    }
    function syncSelBar() {
        try {
            if (!cfg.freeSelect || !pickedHere())
                return hideSelBar();
            const sel = getSelection();
            const got = pickedRange(sel);
            if (!got)
                return hideSelBar();
            const rects = Array.from(got.range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);
            if (!rects.length)
                return hideSelBar();
            if (!selBar || !selBar.isConnected)
                selBar = makeSelBar();
            const bar = selBar;
            const box = bar.getBoundingClientRect();
            const z = zoomOf(bar, box);
            const first = rects[0];
            const last = rects[rects.length - 1];
            // Further off on a touch screen, clear of the selection handles below the
            // text.
            let coarse = false;
            try {
                coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
            }
            catch (_) { }
            const gap = coarse ? 30 : 10;
            const h = box.height;
            const w = box.width;
            // Screen pixels, like the selection's rects.
            const screenH = window.innerHeight;
            const screenW = window.innerWidth;
            if (last.bottom < 0 || first.top > screenH)
                return hideSelBar();
            const backward = pickedBackward(sel);
            const above = backward && (selMoving || !coarse);
            const below = () => last.bottom + gap;
            const over = () => first.top - 10 - h;
            let top = above ? over() : below();
            if (above && top < 8)
                top = below();
            if (!above && top + h > screenH - 8)
                top = over();
            if (top < 8)
                top = Math.min(screenH - h - 8, below());
            const x = backward ? first.left : last.right;
            let left = x - w / 2;
            left = Math.max(8, Math.min(left, screenW - w - 8));
            // Placed with a transform so it glides. The first time, it is placed
            // before fading in so it does not slide from its old spot.
            const shownBefore = bar.hasAttribute("data-arf-on");
            if (!shownBefore)
                bar.setAttribute("data-arf-place", "1");
            bar.style.setProperty("--arf-sel-x", left / z + "px");
            bar.style.setProperty("--arf-sel-y", top / z + "px");
            if (selMoving)
                bar.setAttribute("data-arf-moving", "1");
            else
                bar.removeAttribute("data-arf-moving");
            if (!shownBefore) {
                void bar.offsetWidth;
                bar.removeAttribute("data-arf-place");
            }
            bar.setAttribute("data-arf-on", "1");
        }
        catch (_) {
            hideSelBar();
        }
    }
    try {
        if (typeof window !== "undefined") {
            const onMove = () => {
                if (selBar && selBar.hasAttribute("data-arf-on"))
                    syncSelBarSoon();
            };
            window.addEventListener("scroll", onMove, true);
            window.addEventListener("resize", onMove);
            disposers.push(() => {
                try {
                    window.removeEventListener("scroll", onMove, true);
                    window.removeEventListener("resize", onMove);
                }
                catch (_) { }
                try {
                    if (selBarFrame)
                        cancelAnimationFrame(selBarFrame);
                }
                catch (_) { }
                selBarFrame = 0;
                try {
                    if (selBar)
                        selBar.remove();
                }
                catch (_) { }
                selBar = null;
            });
        }
    }
    catch (_) { }
    // Whether the selection is in one of your own messages, as far as the backend
    // has said. Unknown counts as a reply; the backend checks again.
    function pickedIsMine() {
        const one = pickedHere();
        if (!one || roleChat !== String(lastChatId))
            return false;
        return roleById[String(one.messageId)] === "user";
    }
    function pickedHere() {
        if (!pickedRun)
            return null;
        if (lastChatId != null && pickedRun.chatId != null && pickedRun.chatId !== lastChatId)
            return null;
        // Offered only in a message on a side this panel refines.
        if (!buttonFor(String(pickedRun.messageId)))
            return null;
        return pickedRun;
    }
    // Removes the selection with no model call. Guarded apart from busy, since it
    // is too quick to need the running state.
    let snipping = false;
    let snipTimer = null;
    // Only this clears the flag, so a timeout covers a backend that never
    // answers.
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
        if (snipping)
            return;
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
        if (snipTimer)
            clearTimeout(snipTimer);
        snipTimer = setTimeout(() => {
            snipTimer = null;
            if (!snipping)
                return;
            snipping = false;
            log("problem", "no answer from the backend. Nothing was taken out.");
            toast("Auto Refine's backend is not answering. Nothing was taken out.", true, "error");
            paint();
            fillSlotsSoon();
        }, ACK_MS);
        paint();
        log("refine", "taking out the part you selected, " + one.text.trim().length + (one.text.trim().length === 1 ? " character" : " characters") + " of it");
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
        log("refine", "refining the part you selected, " + one.text.trim().length + (one.text.trim().length === 1 ? " character" : " characters") + " of it");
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
    // No id, so the backend picks the latest reply as the chat holds it; the
    // panel's last seen id goes stale after a delete.
    function refineNow() {
        refineOne(null);
    }
    // Your own messages have their own prompt, so the preset list waits to know
    // whose the message is.
    function askPresetFor(from, id) {
        const whose = roleChat === String(lastChatId) ? roleById[id] : "";
        if (whose) {
            askPreset(from, id, whose === "user");
            return;
        }
        toast("Auto Refine is still finding out whose message this is. Try again in a moment.", true, "warning");
        reaskRoles();
    }
    // Refines one message by id; no id means the latest reply, which the backend
    // finds. A preset sends its prompt, reading limits and linked model setup for
    // this refine only.
    function refineOne(messageId, mine = false, preset) {
        // Two refines of one reply would race.
        if (busy) {
            toast("A refine is already running. Stop it first, or wait for it to finish.", true, "warning");
            return;
        }
        const why = preset ? whyNotHere() : whyNot(mine);
        if (why) {
            toast(why, true, "warning");
            log("left", "nothing to refine: " + why.toLowerCase().replace(/\.$/, ""));
            return;
        }
        const picked = preset ? pickedForOne(preset, mine) : null;
        if (preset && !picked) {
            const gap = "The preset " + preset.name + " has no block with {{message}} in it that is switched on, so the model would never see the message. Add it under Prompt.";
            toast(gap, true, "warning");
            log("left", "nothing to refine: " + gap.replace(/^T/, "t").replace(/\.$/, ""));
            return;
        }
        if (preset) {
            const wants = String(preset.setup || "");
            log("refine", "refining with the preset " + preset.name + ", for this refine only" +
                (!wants ? "" : picked && picked.model ? ", on the model setup " + wants : ". It asks for the model setup " + wants + ", which is not saved, so the Model tab is used"));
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
            preset: picked || undefined,
        });
    }
    // A preset as the backend needs it for one refine. Null when none of its
    // blocks shows the model the message.
    function pickedForOne(p, mine) {
        const blocks = promptIn(p, mine);
        if (!blocks.length)
            return null;
        const reads = {};
        for (const [as, k] of [["messages", "contextMessages"], ["history", "maxHistoryTokens"], ["lore", "maxLoreTokens"]])
            if (k in p.settings)
                reads[as] = p.settings[k];
        return { name: p.name, blocks: blocks, model: setupValues(p.setup), reads: reads };
    }
    // The backend finds your latest message.
    function refineMineNow() {
        refineOne(null, true);
    }
    const CUT_NAMES = { swaps: "Word swaps", filler: "Cut filler", names: "Fresh names" };
    function cutsOn(mine = false, only) {
        const usable = Array.isArray(cfg.swaps) && cfg.swaps.some((r) => r && String(r.find == null ? "" : r.find).trim());
        const on = { swaps: !!cfg.swapOn && usable, filler: !!cfg.fillerOn, names: !mine && !!cfg.namesOn };
        return only ? on[only] : on.swaps || on.filler || on.names;
    }
    // The names of the ones that are on, such as "Swaps and names", or empty.
    // Fresh names is left out with mine set.
    function cutsName(mine = false) {
        const on = [cfg.swapOn && "swaps", cfg.fillerOn && "filler", !mine && cfg.namesOn && "names"].filter(Boolean);
        if (on.length === 1)
            return CUT_NAMES[on[0]];
        const said = on.slice(0, -1).join(", ") + " and " + on[on.length - 1];
        return on.length ? said[0].toUpperCase() + said.slice(1) : "";
    }
    // The words go in their own span. The panel is rebuilt after a switch, so the
    // last words are kept: a visible one fades from old to new, and a closing one
    // keeps its words.
    const cutsSaid = new Map();
    function cutsWords(key, mine, rest, shows) {
        const node = el("span", "", "");
        const was = cutsSaid.get(key);
        const name = cutsName(mine);
        const words = name ? name + rest : was ? was.words : "";
        const shown = shows();
        cutsSaid.set(key, { words: words, shown: shown });
        if (was && was.shown && shown && was.words !== words) {
            node.textContent = was.words;
            requestAnimationFrame(() => node.isConnected && swapWords(node, words));
        }
        else
            node.textContent = words;
        // reveal() gives a button about to open its words before the panel is
        // rebuilt.
        node.setAttribute("data-arf-opts", "1");
        node._arfFill = () => {
            const one = cutsSaid.get(key);
            if (!one || one.shown || !shows())
                return;
            one.words = cutsName(mine) + rest;
            one.shown = true;
            node.textContent = one.words;
        };
        return node;
    }
    // Why the swaps by hand cannot run now, or "". The prompt does not matter to
    // them.
    function whyNoCuts(mine = false, only) {
        if (!cfg.enabled)
            return "Auto Refine is switched off.";
        if (outsideAnyChat())
            return "No chat is open. Open one and this comes back.";
        if (lastChatId == null)
            return "Waiting to be told which chat you are in.";
        if (chatIsOff(lastChatId))
            return "Auto Refine is switched off in this chat.";
        if (only && !cutsOn(mine, only))
            return CUT_NAMES[only] + " cannot run here now.";
        if (!cutsOn(mine))
            return mine ? "Word swaps and Cut filler are both switched off." : "Word swaps, Cut filler and Fresh names are all switched off.";
        return "";
    }
    // Word swaps, Cut filler and Fresh names on one message, with no refine. No
    // id means the latest reply, or with mine set your latest message. only runs
    // just that one.
    function swapOne(messageId, mine = false, only) {
        if (busy) {
            toast("A refine is already running. Stop it first, or wait for it to finish.", true, "warning");
            return;
        }
        const why = whyNoCuts(mine, only);
        if (why) {
            toast(why, true, "warning");
            log("left", (only ? CUT_NAMES[only] + " did not run" : "no word swaps or Cut filler") + ": " + why.toLowerCase().replace(/\.$/, ""));
            return;
        }
        markBusy(true);
        paint();
        send({ type: "swap_now", requestId: newId(), chatId: lastChatId, messageId: messageId, mine: mine, only: only });
    }
    // A guardrail card's buttons that run its one cut by hand on the latest reply
    // or your latest message.
    function cutAlone(only) {
        const row = el("div", "arf-row");
        row.setAttribute("data-arf-alone", only);
        for (const mine of only === "names" ? [false] : [false, true]) {
            const b = button(CUT_NAMES[only] + (mine ? " on my latest message" : " on the latest reply"), false);
            b.setAttribute("data-arf-btn", "alone-" + only + (mine ? "-mine" : ""));
            const stop = whyNoCuts(mine, only);
            b.disabled = !!stop;
            b.style.opacity = b.disabled ? "0.5" : "1";
            b.style.cursor = b.disabled ? "not-allowed" : "pointer";
            b.title = stop || "Runs " + CUT_NAMES[only] + " and nothing else, with no refine.";
            b.addEventListener("click", () => swapOne(null, mine, only));
            b.className += " arf-wide";
            row.appendChild(hangsOff(b, mine ? refinesMine : refinesReplies, CUT_NAMES[only] + (mine ? " alone on mine" : " alone")));
        }
        return hangsOff(row, () => cutsOn(false, only) && (only !== "names" || refinesReplies()), CUT_NAMES[only] + " by hand");
    }
    // Both events are needed: some builds fire no selectionchange after a drag,
    // and keyboard selection fires no pointer event. A drag updates the bar at
    // once and settles after this many milliseconds without change; a pointerup
    // settles at once.
    const PICK_SETTLE_MS = 450;
    let pickTimer = null;
    try {
        if (typeof document !== "undefined") {
            // The selection's ends at the last change. A redraw fires selectionchange
            // with nothing moved, which would restart the settle.
            let lastEnds = "";
            const endsNow = () => {
                try {
                    const sel = getSelection();
                    if (!sel || !sel.rangeCount)
                        return "";
                    const r = sel.getRangeAt(0);
                    return [sel.anchorOffset, sel.focusOffset, r.toString().length, r.startOffset, r.endOffset].join(":") +
                        ":" + String(sel.anchorNode && sel.anchorNode.nodeValue).slice(0, 20) +
                        ":" + String(sel.focusNode && sel.focusNode.nodeValue).slice(0, 20);
                }
                catch (_) {
                    return "";
                }
            };
            // Records the ends, so the selectionchange sent just after a release is
            // not read as a new drag.
            const onUp = () => {
                if (pickTimer)
                    clearTimeout(pickTimer);
                pickTimer = null;
                lastEnds = endsNow();
                notePicked();
            };
            const onChange = () => {
                const ends = endsNow();
                if (ends === lastEnds)
                    return;
                lastEnds = ends;
                notePicked(false);
                if (pickTimer)
                    clearTimeout(pickTimer);
                pickTimer = setTimeout(() => {
                    pickTimer = null;
                    notePicked(true);
                    syncSelBarSoon(true);
                }, PICK_SETTLE_MS);
            };
            document.addEventListener("pointerup", onUp, true);
            document.addEventListener("selectionchange", onChange);
            disposers.push(() => {
                try {
                    document.removeEventListener("pointerup", onUp, true);
                    document.removeEventListener("selectionchange", onChange);
                }
                catch (_) { }
                if (pickTimer)
                    clearTimeout(pickTimer);
                pickTimer = null;
                pickedRun = null;
            });
        }
    }
    catch (_) { }
    // A reroll or new reply that Auto Retry wrote straight to the chat raises no
    // end event, so Auto Retry announces it in the page. It is always handed to
    // the backend, which decides what to run and clears the retry it was holding
    // the chat for.
    try {
        if (typeof window !== "undefined") {
            const onReroll = (e) => {
                try {
                    const d = e && e.detail;
                    if (!d || !d.chatId || !d.messageId)
                        return;
                    // The panel only waits for an answer when the automatic pass is on;
                    // with only word swaps on, none comes.
                    if (cfg.enabled && cfg.refineOn && refinesReplies() && !chatIsOff(d.chatId)) {
                        markBusy(true);
                        paint();
                    }
                    send({ type: "reroll_added", chatId: d.chatId, messageId: d.messageId, swipe: d.swipe });
                }
                catch (_) { }
            };
            window.addEventListener(REROLL_EVENT, onReroll);
            disposers.push(() => {
                try {
                    window.removeEventListener(REROLL_EVENT, onReroll);
                }
                catch (_) { }
            });
            // Handed over whatever the settings, since the backend only notes it.
            // continue marks a retry that continues a cut-off reply (Auto Retry
            // 5.30.0 and later).
            const onRetry = (type) => (e) => {
                try {
                    const d = e && e.detail;
                    if (d && d.chatId)
                        send({ type: type, chatId: String(d.chatId), continue: d.continue === true });
                }
                catch (_) { }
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
                try {
                    window.removeEventListener(RETRYING_EVENT, onRetrying);
                }
                catch (_) { }
                try {
                    window.removeEventListener(RETRY_OFF_EVENT, onRetryOff);
                }
                catch (_) { }
                try {
                    window.removeEventListener(JUDGING_EVENT, onJudging);
                }
                catch (_) { }
                try {
                    window.removeEventListener(JUDGED_EVENT, onJudged);
                }
                catch (_) { }
            });
        }
    }
    catch (_) { }
    // ---- host events ----
    try {
        const offs = [
            ctx.events.on("CHAT_CHANGED", (p) => {
                if (!p)
                    return;
                // Sent when a chat's settings are saved, including for chats you are
                // not in. The chat id is in p.chat, not p.chatId.
                if (p.chat && typeof p.chat === "object") {
                    if (lastChatId != null && String(p.chat.id) === String(lastChatId))
                        paint();
                    return;
                }
                // A null chatId means you left the chat; no other event reports it
                // directly.
                if (p.chatId === null)
                    leftTheChat();
                else if (p.chatId) {
                    if (elsewhere(p.chatId))
                        return;
                    sawChat(p.chatId);
                }
                else
                    return;
                paint();
            }),
            ctx.events.on("CHAT_SWITCHED", (p) => {
                if (!p || typeof p.chatId === "undefined")
                    return;
                if (!p.chatId)
                    leftTheChat();
                else
                    sawChat(p.chatId);
                paint();
            }),
            ctx.events.on("CHARACTER_MESSAGE_RENDERED", (p) => {
                if (!p || elsewhere(p.chatId))
                    return;
                sawChat(p.chatId, p.messageId);
                messageLanded(p.messageId);
                paint();
            }),
            ctx.events.on("USER_MESSAGE_RENDERED", (p) => {
                if (!p || elsewhere(p.chatId))
                    return;
                sawChat(p.chatId);
                messageLanded(p.messageId);
                paint();
            }),
            ctx.events.on("GENERATION_ENDED", (p) => {
                if (!p)
                    return;
                // An impersonation writes your side, so the automatic pass skips it and
                // it is not noted as a reply.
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
        for (const o of offs)
            if (typeof o === "function")
                disposers.push(o);
    }
    catch (_) {
        log("problem", "could not listen for replies. Check that the generation permission is granted.");
    }
    // ---- backend messages ----
    // The backend message handler, kept so a message missed in the background can
    // be handled late.
    let takeMessage = null;
    let runCheck = "";
    // A phone pauses a background tab and can lose the message that ended a run,
    // so the backend is asked what is running and what ended lately.
    function checkRun() {
        if (!busy || (runCheck && Date.now() - checkAskedAt < CHECK_WAIT_MS))
            return;
        runCheck = newId();
        checkAskedAt = Date.now();
        send({ type: "run_check", requestId: runCheck });
    }
    function caughtUp(msg) {
        if (msg.requestId !== runCheck)
            return;
        runCheck = "";
        if (!busy)
            return;
        // The two clocks can differ, so the age is sent and the backend applies it
        // to its own clock.
        const since = Date.now() - runStartedAt + 2000;
        const ended = Array.isArray(msg.ended) ? msg.ended : [];
        for (const e of ended) {
            if (!busy)
                break;
            if (!e || !e.msg || Number(msg.now) - Number(e.at) > since)
                continue;
            if (e.msg.endMark && endsTaken.indexOf(String(e.msg.endMark)) >= 0)
                continue;
            log("refine", "took a message that did not reach the panel when it was sent");
            try {
                if (takeMessage)
                    takeMessage(e.msg);
            }
            catch (_) { }
        }
        // Nothing is running and nothing ended it: it is not coming back.
        if (busy && !msg.running)
            giveUpWaiting();
        else if (busy) {
            awayInRun = awayInRun && lookingAway();
            armDeadman(0, false, true);
        }
    }
    // Marks of run-ending messages already handled, so a run check does not
    // handle them twice.
    const endsTaken = [];
    try {
        if (ctx && typeof ctx.onBackendMessage === "function") {
            const off = ctx.onBackendMessage((takeMessage = (msg) => {
                try {
                    if (!msg)
                        return;
                    if (ANSWERS.has(String(msg.type)) && typeof msg.requestId === "string" && msg.requestId && !askedHere.has(msg.requestId))
                        return;
                    if (msg.endMark) {
                        const mark = String(msg.endMark);
                        if (endsTaken.indexOf(mark) >= 0)
                            return;
                        endsTaken.push(mark);
                        if (endsTaken.length > 50)
                            endsTaken.shift();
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
                        syncSelBarSoon();
                        return;
                    }
                    if (msg.type === "backend_ready") {
                        armBackend();
                        // An ask sent before the backend was listening is never answered,
                        // and without a retry the next save would write this browser's copy
                        // over the account's.
                        if (accountAsk || unread.settings)
                            loadFromAccount();
                        if (presetAsk || unread.presets)
                            loadPresetsFromAccount();
                        if (setupAsk || unread["model setups"])
                            loadSetupsFromAccount();
                        if (stateAsk || unread["chats switched off"])
                            loadStateFromAccount();
                        askPermissions();
                        askBackendVersion();
                        reaskRoles();
                        send({ type: "list_connections", requestId: newId() });
                        send({ type: "list_decision_connections", requestId: newId() });
                        return;
                    }
                    // A real request is not shown anywhere, so this line is how to tell
                    // it was sent.
                    if (msg.type === "instruction_sent") {
                        const told = Math.max(0, Number(msg.chars) || 0);
                        log("refine", "your instruction for this refine went to the refine model: " + told + (told === 1 ? " character" : " characters"), true);
                        return;
                    }
                    // Each edit that could not be made gets its own line.
                    if (msg.type === "name_put_back") {
                        const put = String(msg.put == null ? "" : msg.put).slice(0, 80);
                        const from = String(msg.from == null ? "" : msg.from).slice(0, 80);
                        log("refine", "the rewrite changed the name " + put + " to " + from + ", so " + put + " was put back", true);
                        return;
                    }
                    if (msg.type === "edits_made") {
                        const sent = Math.max(0, Number(msg.sent) || 0);
                        const made = Math.max(0, Number(msg.made) || 0);
                        const failed = Array.isArray(msg.failed) ? msg.failed.slice(0, 12).map((x) => String(x == null ? "" : x).slice(0, 200)) : [];
                        log("refine", "the model sent " + sent + (sent === 1 ? " edit" : " edits") + ", and " +
                            (made === sent ? (sent === 1 ? "it was made" : "all were made") : made + " of them " + (made === 1 ? "was" : "were") + " made"), made === sent);
                        for (const f of failed)
                            log("problem", f);
                        return;
                    }
                    if (msg.type === "reply_thinking_sent") {
                        const tokens = Math.max(0, Number(msg.tokens) || 0);
                        const of = Math.max(0, Number(msg.of) || 0);
                        log("refine", of > tokens
                            ? "the reply's thinking went to the refine model: the last " + tokens + " tokens of " + of
                            : "the reply's thinking went to the refine model: " + tokens + " tokens", true);
                        return;
                    }
                    if (msg.type === "jev_found_sent") {
                        const n = Math.max(0, Number(msg.count) || 0);
                        const checks = n + (n === 1 ? " check" : " checks");
                        log("found", msg.after
                            ? "what " + whoName() + " found in the rewrite went to the second refine: " + checks
                            : "what " + whoName() + " found went to the refine model: " + checks, true);
                        return;
                    }
                    // Restarts the give-up timer, so it fires only on a silent backend.
                    if (msg.type === "refine_working") {
                        if (busy)
                            armDeadman(0, false, true);
                        if (sweep)
                            armSweepWatch();
                        return;
                    }
                    // The refine connection refused, sent nothing or was cut off, and the
                    // backup is being asked. done means it answered.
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
                    // A second refine after the second model failed a check, so the first
                    // rewrite is saved.
                    if (msg.type === "refine_again_dropped") {
                        log("recheck", "the second refine was not used (" + String(msg.why || "no reason given") + "), so the first rewrite is kept", true);
                        return;
                    }
                    // Each check is logged with its percentage, to help set the
                    // threshold.
                    if (msg.type === "judge_said") {
                        const list = Array.isArray(msg.scores) ? msg.scores : [];
                        jevLast = {
                            at: Date.now(),
                            refine: !!msg.refine,
                            failed: !!msg.failed,
                            why: String(msg.why || ""),
                            scores: list.slice(0, 30).map((x) => ({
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
                            if (!msg.failed && msg.refine)
                                jevTally.again++;
                        }
                        else {
                            jevTally.read++;
                            if (msg.failed)
                                jevTally.failed++;
                            else if (!msg.refine)
                                jevTally.spared++;
                        }
                        jevTally.cost += jevLast.cost;
                        const each = list
                            .map((x) => String(x.check || "").replace(/`/g, "") + " " + Number(x.pct) + "%")
                            .join("; ");
                        const cost = Number(msg.cost) > 0 ? ", cost " + Number(msg.cost).toFixed(6) : "";
                        const by = msg.model ? " (" + String(msg.model).slice(0, 60) + ")" : "";
                        if (msg.after) {
                            if (msg.failed)
                                log("recheck", WhoName() + " could not read the rewrite (" + String(msg.why || "no reason given") + "), so the rewrite is kept", true);
                            else if (msg.refine)
                                log("recheck", WhoName() + by + " read the rewrite and a check still reached the line, so it is refined once more: " + each + cost, true);
                            else
                                log("recheck", WhoName() + by + " read the rewrite and found nothing more: " + each + cost, true);
                            return;
                        }
                        if (msg.failed)
                            log("judge", WhoName() + " could not decide (" + String(msg.why || "no reason given") + "), so the reply is refined anyway", true);
                        else if (msg.refine)
                            log("judge", WhoName() + by + " says refine: " + each + cost, true);
                        else
                            log("judge", WhoName() + by + " says leave it: " + each + cost, true);
                        return;
                    }
                    if (msg.type === "worn_list") {
                        if (msg.requestId !== wornView.id)
                            return;
                        const list = Array.isArray(msg.list) ? msg.list : [];
                        wornView = {
                            ...wornView,
                            state: "done",
                            list: list
                                .filter((r) => r && typeof r.phrase === "string" && r.phrase)
                                .map((r) => ({
                                phrase: String(r.phrase),
                                forms: Array.isArray(r.forms) ? r.forms.map((f) => String(f)).filter(Boolean) : [],
                                replies: Math.max(0, Number(r.replies) || 0),
                            })),
                            found: list.length,
                            why: String(msg.why || ""),
                            said: "",
                        };
                        paint(rowsShowing());
                        return;
                    }
                    if (msg.type === "decision_connections") {
                        const list = Array.isArray(msg.list) ? msg.list : [];
                        const next = {
                            list: list.map((c) => ({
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
                        if (!same)
                            paint(was);
                        return;
                    }
                    if (msg.type === "jev_tested") {
                        if (msg.requestId && msg.requestId !== jevAsk)
                            return;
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
                            ? WhoName() + (msg.model ? " (" + String(msg.model) + ")" : "") +
                                " answered. The Decision connection works. The Log tab shows the test under What " + whoName() + " decided."
                            : WhoName() + " did not answer: " + String(msg.why || "no reason given") + ".";
                        sayLine("jev", jevSaid, false, () => (jevSaid = ""), !msg.ok);
                        log("judge", msg.ok ? WhoName() + " answered a test question" : "The test of " + whoName() + " failed: " + String(msg.why || ""), true);
                        // Also a notification, so the test result is seen away from the
                        // panel: green when the key works, red with the reason when not.
                        const took = jevTestAt ? Date.now() - jevTestAt : 0;
                        jevTestDone();
                        toast(msg.ok
                            ? WhoName() + (msg.model ? " (" + String(msg.model) + ")" : "") +
                                " answered" + (took ? " in " + took + (took === 1 ? " millisecond" : " milliseconds") : "") + ". The Decision connection works."
                            : WhoName() + " did not answer: " + String(msg.why || "no reason given") + ".", true, msg.ok ? "success" : "error");
                        paintNow();
                        return;
                    }
                    if (msg.type === "backend_version") {
                        const said = typeof msg.version === "string" ? msg.version : "";
                        // Logged only on a change, since this arrives on every panel load
                        // and backend restart.
                        if (said && said !== backendVersion && said !== VERSION)
                            log("problem", "the backend is running " + said + ", this panel is " + VERSION);
                        backendVersion = said;
                        return;
                    }
                    if (msg.type === "refine_progress") {
                        // This goes first: starting a run clears the count and working of
                        // the last one, which would wipe what this message carries.
                        markBusy(true, msg.stage);
                        // Progress counts as an answer to the ack watchdog. markBusy arms
                        // it for a draft refine, whose ack has already arrived, so it must
                        // be cleared here too.
                        clearAck();
                        if (msg.stage === "writing" && typeof msg.chars === "number")
                            streamed = msg.chars;
                        if (msg.stage === "asking" || msg.stage === "thinking")
                            manyAtOnce = Math.max(0, Number(msg.atOnce) || 0);
                        // A queued wait extends the give-up timer.
                        if (msg.stage === "queued")
                            armDeadman(Number(msg.waitMs) || 8000);
                        // The backend gives each new call to the refine model the whole
                        // wait, so the countdown and give-up timer restart. The second
                        // model has its own shorter limit.
                        if (msg.stage === "asking" || msg.stage === "thinking") {
                            callFrom = Date.now();
                            calls++;
                            callWait = Number.isFinite(Number(msg.waitSecs)) && msg.waitSecs !== null && msg.waitSecs !== "" ? Number(msg.waitSecs) : null;
                            armDeadman(0, true);
                            if (sweep)
                                armSweepWatch();
                            // Why the backend gave this call a longer wait, said once per
                            // reason in a run.
                            const why = typeof msg.waitWhy === "string" ? msg.waitWhy.trim() : "";
                            if (why && why !== waitWhySaid) {
                                waitWhySaid = why;
                                log("refine", why);
                            }
                        }
                        if (msg.stage === "judging" || msg.stage === "rechecking")
                            armDeadman(JUDGE_ROOM_MS, true);
                        // The working as written, already cut out of its tags by the
                        // backend, kept for the Log. Empty when the prompt asks for none.
                        if (typeof msg.notes === "string" && msg.notes.trim())
                            liveNotes = msg.notes;
                        if (msg.stage === "retrying") {
                            retryAt = Number(msg.attempt) || 0;
                            retryOf = Number(msg.of) || 0;
                            log("refine", "an answer failed a check, asking again" +
                                (typeof msg.note === "string" && msg.note ? ", with the note " + msg.note : ""));
                        }
                        if (msg.stage === "waiting") {
                            const ms = Number(msg.waitMs) || 0;
                            waitUntil = Date.now() + ms;
                            waitAt = Number(msg.attempt) || 0;
                            waitOf = Number(msg.of) || 0;
                            waitGap = !!msg.gap;
                            // A deliberate backend wait extends the give-up timer.
                            armDeadman(ms);
                            log("refine", waitGap
                                ? "a reply came before the seconds between automatic refines had passed, waiting " + Math.round(ms / 1000) + "s"
                                : "the provider was busy, waiting " +
                                    Math.round(ms / 1000) +
                                    "s before trying again");
                        }
                        // markBusy wrote the line before the count, working and try number
                        // were read from this message, so write it again.
                        tickLive();
                        return;
                    }
                    if (msg.type === "permissions") {
                        if (permsAsk && msg.requestId !== permsAsk)
                            return;
                        permsAsk = null;
                        granted = msg.known && Array.isArray(msg.granted) ? msg.granted.map(String) : null;
                        paint();
                        return;
                    }
                    if (msg.type === "permissions_changed") {
                        // A permission can be granted or removed while the page is open,
                        // with no restart.
                        askPermissions();
                        return;
                    }
                    if (msg.type === "active_chat") {
                        // An answer asked before the last chat change is stale.
                        if (chatAsk && msg.requestId !== chatAsk)
                            return;
                        chatAsk = null;
                        const shapeWas = chatShape();
                        if (msg.resolved && !msg.chatId) {
                            // No chat is open. Only a "where" question takes that answer: for
                            // a known chat it is about the server's active chat, and on
                            // Lumiverse a chat just created by tapping a character is not
                            // active yet.
                            if (chatAskWhy === "where")
                                leftTheChat();
                            return;
                        }
                        if (msg.chatId) {
                            // An id read from the address is not a chat until the backend has
                            // found one under it.
                            if (chatAskWhy === "guess" && !msg.found)
                                return;
                            // Only the chat just left is dropped, since the backend keeps
                            // naming it on the home screen. A new chat can be named here
                            // before its id reaches the address bar, so other answers are
                            // taken.
                            if (urlNamesChats &&
                                leftBehind != null &&
                                String(msg.chatId) === String(leftBehind) &&
                                !urlHolds(msg.chatId))
                                return;
                            // After an update rebuilds the panel, leftBehind is empty and the
                            // backend answers with the account's most recent chat, even on
                            // the home screen. The address settles it on builds whose
                            // addresses name chats.
                            if (chatAskWhy === "where" && urlSlot != null && !addressHas(msg.chatId)) {
                                if (idInUrl() == null)
                                    leftTheChat();
                                return;
                            }
                            sawChat(msg.chatId);
                            character = msg.character ? String(msg.character) : null;
                            // A card with no name means the characters permission was
                            // refused, which differs from having no card.
                            nameWithheld = !!msg.hasCharacter && !msg.character;
                            // A backend that could not look is not evidence of no card, and
                            // would mark every chat temporary.
                            if (msg.resolved) {
                                if (msg.hasCharacter)
                                    cardless.delete(String(msg.chatId));
                                else
                                    cardless.add(String(msg.chatId));
                            }
                        }
                        if (chatShape() !== shapeWas)
                            paint();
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
                        if (!same)
                            paint();
                        return;
                    }
                    if (msg.type === "refined") {
                        // A snip or swap calls no model, so it does not count as a refine.
                        const wasSwap = msg.kind === "swap";
                        const wasSnip = msg.kind === "snip" || wasSwap;
                        const swapSaid = Array.isArray(msg.swapped) ? msg.swapped.map((x) => String(x)).join("; ") : "";
                        // Cut filler's cuts, of a whole sentence or its end.
                        const filled = Array.isArray(msg.swapped) ? msg.swapped.filter((x) => / as filler, \d+% sure$/.test(String(x))).length : 0;
                        const what = readWrote(msg.what) || {
                            kind: wasSwap ? "swap" : msg.kind === "snip" ? "snip" : "refine",
                            mine: false,
                            words: 0,
                            cuts: filled,
                            names: 0,
                        };
                        // This write alone; what also covers an earlier write that Put it
                        // back takes back with it.
                        const did = readWrote(msg.did) || what;
                        const whose = what.mine ? "your message" : "a reply";
                        if (!wasSnip) {
                            announced = { key: String(msg.chatId) + ":" + String(msg.messageId), at: Date.now() };
                            markBusy(false);
                            keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
                            tally.saved++;
                            lastRun = { ms: lastRunMs, ok: true, why: "" };
                        }
                        // Taken as the current chat when none is known yet, or the panel
                        // could not show the refine. Not while the address shows no chat:
                        // the refine then ran elsewhere, such as another tab.
                        if (msg.chatId != null && lastChatId == null && !elsewhere(msg.chatId))
                            lastChatId = msg.chatId;
                        if (msg.chatId != null && msg.canUndo) {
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
                                undoable.delete(undoable.keys().next().value);
                            // The map is newest last, so the first met for this chat are
                            // its oldest.
                            const here = [];
                            undoable.forEach((v, key) => {
                                if (String(v.chatId) === String(msg.chatId))
                                    here.push(key);
                            });
                            for (let i = 0; i < here.length - UNDO_PER_CHAT; i++)
                                undoable.delete(here[i]);
                            // Word swaps alone come with every reply, so they get no card.
                            // A filler cut can remove whole sentences, so it does.
                            if (!wasSwap || did.cuts > 0)
                                showPop(undoable.get(k));
                        }
                        setBadge(String(undoHere().length || 1));
                        if (wasSwap) {
                            log("refine", wroteLog(did, whose) + ": " + (swapSaid || "nothing"), true);
                            // A filler cut is announced like a refine; word swaps alone are
                            // not.
                            if (did.cuts && !sweep)
                                toast(wroteSays(did));
                        }
                        else if (wasSnip) {
                            const gone = String(msg.before || "").length - String(msg.after || "").length;
                            // The Log says a snip calls no model, since the buttons around it
                            // do.
                            log("refine", "took " + (gone > 0 ? gone : 0) + (gone === 1 ? " character" : " characters") + " out of " + whose + ", with no model call", true);
                            toast("Taken out. No model was asked, so it cost nothing. Put it back is on the card.");
                        }
                        else {
                            // Holds off the Log line's immediate paint, so the card is drawn
                            // first; the paint after the frame below covers it.
                            logPaintedAt = Date.now();
                            log("refine", "refined " + whose + " in " + (lastRunMs / 1000).toFixed(1) + "s" + (swapSaid ? ", and swapped " + swapSaid : ""), true);
                            // A sweep reports once at its end. Lumiverse drops all but five
                            // notifications in ten seconds.
                            if (!sweep)
                                toast(wroteSays(what));
                        }
                        // A write added as a new swipe may leave the old reply on screen.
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
                    if (msg.type === "swap_trouble") {
                        const why = String(msg.why || "your word swaps ran into a problem");
                        log("problem", why);
                        toast(why.charAt(0).toUpperCase() + why.slice(1) + ".", true, "warning");
                        return;
                    }
                    if (msg.type === "account_saved") {
                        savedUp(msg);
                        return;
                    }
                    if (msg.type === "forget_done") {
                        forgetsDone(msg);
                        return;
                    }
                    if (msg.type === "account_save_failed") {
                        saveFailed(msg);
                        return;
                    }
                    if (msg.type === "snip_result") {
                        snipDone();
                        // The selection is not cleared here: the page's selection alone
                        // decides the two buttons, and the next selectionchange would undo
                        // it.
                        // The write arrives as "refined" with kind snip, which registers
                        // the way back. This only reports a refusal and frees the panel.
                        if (!msg.ok) {
                            const why = String(msg.why || "it could not be taken out");
                            log("left", "nothing taken out: " + why);
                            toast(why.charAt(0).toUpperCase() + why.slice(1), true, "warning");
                        }
                        paint();
                        return;
                    }
                    if (msg.type === "refine_ack") {
                        // The backend answered; from here only the give-up timer watches,
                        // since the model may take long.
                        clearAck();
                        return;
                    }
                    if (msg.type === "refine_stopped") {
                        // The busy flag is cleared even if nothing was stopped, since the
                        // backend is right about what is running.
                        if (!msg.stopped)
                            log("refine", "there was nothing running to stop");
                        markBusy(false);
                        // Drops the half-written working. The Log keeps what the last
                        // finished refine worked out.
                        liveNotes = "";
                        paint();
                        return;
                    }
                    if (msg.type === "shield_bad") {
                        const was = shieldBad.join("\n");
                        shieldBad = Array.isArray(msg.patterns) ? msg.patterns.map(String).slice(0, 10) : [];
                        if (shieldBad.join("\n") === was)
                            return;
                        if (shieldBad.length)
                            log("problem", "some shield patterns could not be read");
                        paint(rowsShowing());
                        return;
                    }
                    if (msg.type === "history_bad") {
                        const was = historyBad.join("\n");
                        historyBad = Array.isArray(msg.patterns) ? msg.patterns.map(String).slice(0, 10) : [];
                        if (historyBad.join("\n") === was)
                            return;
                        if (historyBad.length)
                            log("problem", "some patterns in Leave out of the chat history could not be read");
                        paint(rowsShowing());
                        return;
                    }
                    if (msg.type === "refine_steps") {
                        // Only the last chain is kept, so a long sweep does not grow
                        // without limit.
                        const got = Array.isArray(msg.steps) ? msg.steps : [];
                        lastSteps = got
                            .map((one) => ({
                            name: String((one && one.name) || ""),
                            setup: String((one && one.setup) || ""),
                            before: String((one && one.before) || ""),
                            after: String((one && one.after) || ""),
                        }))
                            .filter((one) => one.name);
                        paint();
                        return;
                    }
                    if (msg.type === "refine_used") {
                        // Counted after the answer, so it arrives after the refine and
                        // replaces the figure on the Log tab.
                        const sent = Number(msg.sent);
                        const back = Number(msg.back);
                        const cost = Number(msg.cost);
                        if (Number.isFinite(sent) && Number.isFinite(back))
                            lastUsed = { sent: sent, back: back, counted: !!msg.counted, cost: Number.isFinite(cost) ? cost : null };
                        paint();
                        return;
                    }
                    if (msg.type === "refine_notes") {
                        // The whole working, which replaces the trimmed tail kept from the
                        // stream.
                        tookNotes(msg);
                        keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
                        paint();
                        return;
                    }
                    if (msg.type === "refine_stood_down") {
                        // The pass left the reply alone, so the spinner goes out and a line
                        // says why. Only when the panel expected a refine: with the
                        // automatic pass off, this would stop the spinner of a manual
                        // refine.
                        if (!(cfg.enabled && cfg.refineOn && !chatIsOff(msg.chatId)))
                            return;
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
                        // The same text back is the prompt being followed, not a refusal,
                        // so it is not counted as one.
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
                        // The box empties once the refine is saved or waits for a yes; a
                        // failed refine keeps the instruction.
                        if (instructionAsk && msg.requestId === instructionAsk) {
                            if (msg.ok || msg.waiting)
                                instruction = "";
                            instructionAsk = "";
                        }
                        previewBusy = false;
                        tookNotes(msg);
                        keepNotes({
                            chatId: msg.chatId,
                            messageId: msg.messageId,
                            ok: !!msg.ok,
                            why: String(msg.why || ""),
                        });
                        if (msg.ok) {
                            lastRun = { ms: lastRunMs, ok: true, why: "" };
                            // A saved refine was already logged and notified by the save
                            // message. Both are said here only if that message was not heard.
                            const key = String(msg.chatId) + ":" + String(msg.messageId);
                            if (!(announced && announced.key === key && Date.now() - announced.at < 10000)) {
                                log("refine", "refined a reply on request in " + (lastRunMs / 1000).toFixed(1) + "s", true);
                                toast("Reply refined.", true, "success");
                            }
                        }
                        else {
                            const why = String(msg.why || "no reason given");
                            // Nothing was sent, so it is not counted, but a manual refine
                            // still says why.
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
                        // A write shows in the chat and a filler cut brings up its card, so
                        // only other endings are said.
                        const one = CUT_NAMES[msg.only] || "";
                        if (msg.ok)
                            log("refine", one ? one + " ran on request" : "made word swaps and Cut filler on request", true);
                        else if (msg.waiting)
                            log("refine", one ? one + ": waiting for your yes" : "word swaps and Cut filler are waiting for your yes");
                        else {
                            const why = String(msg.why || "no reason given");
                            log(msg.same ? "left" : "problem", (one || "word swaps and Cut filler") + " by hand: " + why);
                            toast((msg.same ? "Left as it was: " : "Nothing changed: ") + why, true, msg.same ? "info" : "warning");
                        }
                        paint();
                        return;
                    }
                    if (msg.type === "try_result" && !msg.requestId) {
                        markBusy(false);
                        inputWaiting = null;
                        paint();
                        return;
                    }
                    if (msg.type === "try_result") {
                        // A draft gets none of the saved-reply endings, so the busy state
                        // is cleared here.
                        markBusy(false);
                        if (inputWaiting === msg.requestId) {
                            inputWaiting = null;
                            if (instructionAsk && msg.requestId === instructionAsk) {
                                if (msg.ok)
                                    instruction = "";
                                instructionAsk = "";
                            }
                            const node = inputNode || composer();
                            inputNode = null;
                            // A draft's working also goes to the Log, saved or not.
                            tookNotes(msg);
                            keepNotes({ chatId: lastChatId, ok: !!msg.ok, why: String(msg.why || ""), mine: true });
                            if (!msg.ok) {
                                const why = String(msg.why || "no reason given");
                                if (!msg.same)
                                    countDrop(why);
                                log("left", msg.same ? "left your draft as it was: " + why : "did not touch your draft: " + why);
                                toast(msg.same ? "Left your draft as it was: " + why : "Left your draft alone: " + why, true, msg.same ? "info" : "warning");
                            }
                            else if (!node) {
                                log("problem", "the input box went away before the refine came back");
                                toast("The input box went away before it came back.", true, "warning");
                            }
                            else if (String(node.value || "").trim() !== inputBefore) {
                                log("left", "the input box changed while your draft was being refined, so it was left alone");
                                toast("You changed the input box while your draft was being refined, so it was left alone.", true, "info");
                                offerDraft(inputBefore, String(msg.after || ""));
                            }
                            else if (setComposer(node, String(msg.after || ""))) {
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
                            }
                            else {
                                log("problem", "could not write to the input box");
                                toast("Could not write to the input box.", true, "error");
                            }
                            paint();
                            return;
                        }
                        return;
                    }
                    // The refines the backend still holds after a reload or restart. Ones
                    // already here are kept; the rest join in order, within the same
                    // limits, with no card or toast.
                    if (msg.type === "undoable_list") {
                        const list = Array.isArray(msg.list) ? msg.list : [];
                        let added = 0;
                        const all = [];
                        undoable.forEach((v) => all.push(v));
                        for (const one of list) {
                            if (!one || one.chatId == null || one.messageId == null)
                                continue;
                            if (undoable.has(undoKey(one.chatId, one.messageId)))
                                continue;
                            if (forgetting(one.chatId, one.messageId))
                                continue;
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
                        if (!added)
                            return;
                        all.sort((a, b) => a.at - b.at);
                        undoable.clear();
                        for (const one of all)
                            undoable.set(undoKey(one.chatId, one.messageId), one);
                        while (undoable.size > UNDO_MAX)
                            undoable.delete(undoable.keys().next().value);
                        const perChat = new Map();
                        undoable.forEach((v, k) => {
                            const c = String(v.chatId);
                            if (!perChat.has(c))
                                perChat.set(c, []);
                            perChat.get(c).push(k);
                        });
                        perChat.forEach((keys) => {
                            for (let i = 0; i < keys.length - UNDO_PER_CHAT; i++)
                                undoable.delete(keys[i]);
                        });
                        if (undoHere().length)
                            setBadge(String(undoHere().length));
                        paint();
                        return;
                    }
                    if (msg.type === "undo_part_result") {
                        const about = msg.messageId != null ? { chatId: msg.chatId, messageId: msg.messageId } : null;
                        if (!about)
                            return;
                        const k = undoKey(about.chatId, about.messageId);
                        partAsked.delete(k);
                        const one = undoable.get(k);
                        if (msg.ok && one && typeof msg.after === "string") {
                            one.after = msg.after;
                            log("answer", "put one change back and kept the rest of the refine", true);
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
                            if (popKey === k)
                                dropPop();
                            if (!undoHere().length)
                                setBadge(null);
                            toast("That message is gone, or nothing was kept for it, so it cannot be put back.", true, "warning");
                        }
                        else
                            toast("That change was not put back: " + why, true, "warning");
                        paint();
                        return;
                    }
                    if (msg.type === "undo_result") {
                        // The panel's own note of what was asked comes first, in case the
                        // host drops fields from the answer.
                        const about = undoAsked.get(String(msg.requestId)) ||
                            (msg.messageId != null ? { chatId: msg.chatId, messageId: msg.messageId } : null);
                        undoAsked.delete(String(msg.requestId));
                        // A row that goes animates out before the panel repaints, which
                        // would remove it in one step.
                        const goes = !!about && (msg.ok || !!msg.gone);
                        leaveThen(goes ? onTab('[data-arf-undo-row="' + undoKey(about.chatId, about.messageId) + '"]') : null);
                        {
                            if (msg.ok) {
                                if (about)
                                    undoable.delete(undoKey(about.chatId, about.messageId));
                                // Closes the card for this refine, however the undo was asked
                                // for.
                                if (about && popKey === undoKey(about.chatId, about.messageId))
                                    dropPop();
                                if (!undoHere().length)
                                    setBadge(null);
                                tally.undone++;
                                log("answer", "put a reply back the way it was", true);
                                toast("Put back.", true, "success");
                            }
                            else {
                                const why = String(msg.why || "no reason given");
                                log("problem", "could not put it back: " + why);
                                // The message was deleted, swiped or edited since the refine, so
                                // the row is removed.
                                if (msg.gone && about) {
                                    undoable.delete(undoKey(about.chatId, about.messageId));
                                    if (popKey === undoKey(about.chatId, about.messageId))
                                        dropPop();
                                    if (!undoHere().length)
                                        setBadge(null);
                                    toast("That message is gone, or nothing was kept for it, so it cannot be put back.", true, "warning");
                                }
                                else
                                    toast("The reply was not put back: " + why, true, "warning");
                            }
                            paint();
                        }
                        return;
                    }
                    if (msg.type === "confirm_refine") {
                        markBusy(false);
                        // The working goes to the Log now, whichever way the question is
                        // answered.
                        keepNotes({ chatId: msg.chatId, messageId: msg.messageId, ok: true });
                        pending = {
                            chatId: msg.chatId,
                            messageId: msg.messageId,
                            before: String(msg.before || ""),
                            after: String(msg.after || ""),
                            at: Date.now(),
                            held: String(msg.held || ""),
                            kind: msg.kind === "swap" ? "swap" : "refine",
                            swapped: Array.isArray(msg.swapped) ? msg.swapped.map((x) => String(x)) : [],
                            cuts: Number(msg.cuts) > 0 ? Number(msg.cuts) : 0,
                            words: swapCount(msg),
                            names: Number(msg.names) > 0 ? Number(msg.names) : 0,
                            mine: msg.mine === true,
                        };
                        setBadge("1");
                        log("answer", msg.kind === "swap" ? swapWhat(msg) + " are waiting for you" : "a refine is waiting for you", true);
                        ping();
                        paintNow();
                        // Also a modal where the host can draw one; the card stays until
                        // either is answered.
                        askToSave(msg);
                        return;
                    }
                    if (msg.type === "refine_all_progress") {
                        if (sweepAsk && msg.requestId !== sweepAsk)
                            return;
                        sweep = {
                            at: Number(msg.at) || 0,
                            of: Number(msg.of) || 0,
                            saved: Number(msg.saved) || 0,
                            skipped: Number(msg.skipped) || 0,
                        };
                        // Each message re-arms the sweep watchdog.
                        armSweepWatch(true);
                        // No stage, so the last reported one stands. The give-up timer is
                        // re-armed per message, since busy turns on only once in a sweep
                        // and one timer would cover the whole run.
                        markBusy(true);
                        armDeadman(0, true);
                        clearAck();
                        paint();
                        return;
                    }
                    if (msg.type === "refine_all_done") {
                        if (sweepAsk && msg.requestId !== sweepAsk)
                            return;
                        sweepAsk = null;
                        sweep = null;
                        clearSweepWatch();
                        // A message the sweep leaves alone sends no ending, so the spinner
                        // is cleared here.
                        markBusy(false);
                        const saved = Number(msg.saved) || 0;
                        const left = Number(msg.skipped) || 0;
                        // Every ending says what happened to the chat, even when nothing
                        // did.
                        const mine = sweepMine;
                        sweepMine = false;
                        const count = saved + left === 0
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
                        if (why)
                            log("refine", "what stopped the rest: " + why);
                        toast(count + (why ? " " + why + "." : ""), !saved, saved ? "success" : "warning");
                        paint();
                        return;
                    }
                    if (msg.type === "prompt_preview") {
                        // A failure from the outer catch has no requestId and still clears
                        // the spinner.
                        if (msg.requestId && previewWaiting !== msg.requestId)
                            return;
                        previewWaiting = null;
                        previewBusy = false;
                        preview = msg;
                        paint();
                        return;
                    }
                }
                catch (_) { }
            }));
            if (typeof off === "function")
                disposers.push(off);
        }
    }
    catch (_) { }
    // Confirms a sweep before anything is written. Without a host modal the
    // browser's confirm is used, and with neither the sweep does not run.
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
            if (ctx.ui && typeof ctx.ui.showModal === "function") {
                const modal = ctx.ui.showModal({ title: mine ? "Refine all your messages here?" : "Refine every reply here?" });
                const root = modal.root;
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
        }
        catch (_) { }
        try {
            if (typeof globalThis.confirm === "function") {
                if (globalThis.confirm(many + "\n\n" + back))
                    startSweep(mine);
                return;
            }
        }
        catch (_) { }
        toast("Auto Refine could not show a question to ask you first, so Refine every reply here did not start.", true, "warning");
    }
    // Refine with an instruction: a box for one refine of the latest reply,
    // opened from the Extras menu and the floating button's menu. It shares its
    // draft and settings with the panel, saved at once. It is focused by code
    // only after a mouse press, since focus on a touch screen opens the keyboard.
    const ONCE_LABEL = "Refine with an instruction";
    function openInstructionRefine() {
        if (tornDown || typeof document === "undefined")
            return;
        let modal = null;
        try {
            if (ctx.ui && typeof ctx.ui.showModal === "function")
                modal = ctx.ui.showModal({ title: ONCE_LABEL });
        }
        catch (_) {
            modal = null;
        }
        if (!modal || !modal.root) {
            // Without a box to type in, the panel's own box is the way.
            toast("This version of Lumiverse cannot open the box. Type the instruction in the Auto Refine tab, under " + ONCE_TITLE + ".", true, "warning");
            try {
                tab && tab.activate && tab.activate();
            }
            catch (_) { }
            return;
        }
        const root = modal.root;
        root.innerHTML = "";
        root.className = "arf";
        root.setAttribute("data-arf-once-box", "1");
        root.appendChild(helpNote("Refines the latest reply in this chat once, with this instruction, sent the way picked below. It is not written to your chat."));
        const ta = document.createElement("textarea");
        ta.className = "arf-field";
        ta.rows = 4;
        ta.value = instruction;
        ta.placeholder = "Sela has not met the harbor master yet. Keep his name out of her thoughts.";
        ta.setAttribute("data-arf-instruction", "box");
        ta.setAttribute("aria-label", "Your instruction for this refine");
        // Why the refine stopped, shown here since the box stays open for another
        // try.
        const said = el("div", "");
        said.setAttribute("role", "status");
        said.setAttribute("data-arf-once-said", "1");
        const say = (t) => {
            if (t)
                said.replaceChildren(warn(t));
            openShut(said, !!t);
        };
        openShut(said, false);
        ta.addEventListener("input", () => {
            instruction = ta.value;
            say("");
        });
        root.appendChild(ta);
        const picks = el("div", "arf-oncepicks");
        const missing = el("div", "");
        const paintMissing = () => {
            const t = onceMissing(true, false);
            if (t)
                missing.replaceChildren(warn(t));
            openShut(missing, !!t);
        };
        let placeRow = null;
        const pickOne = (label, key, options) => {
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
            sel.value = String(cfg[key] || options[0][0]);
            sel.addEventListener("change", () => {
                cfg[key] = sel.value;
                persist(true);
                if (placeRow)
                    openShut(placeRow, cfg.instructionRole !== "block");
                paintMissing();
                reveal();
            });
            wrapRow.appendChild(selectBox(sel));
            picks.appendChild(wrapRow);
            return wrapRow;
        };
        pickOne("Send it as", "instructionRole", ONCE_ROLES);
        placeRow = pickOne("Where it goes", "instructionPlace", ONCE_PLACES);
        openShut(placeRow, cfg.instructionRole !== "block");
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
            if (!instruction.trim())
                return say("Write an instruction first.");
            if (busy)
                return say("A refine is already running. Stop it first, or wait for it to finish.");
            const why = whyNot(false);
            if (why)
                return say(why);
            const gap = onceMissing(true, false);
            if (gap)
                return say(gap);
            shut();
            refineNow();
        });
        no.addEventListener("click", shut);
        bar.appendChild(go);
        bar.appendChild(no);
        root.appendChild(bar);
        try {
            if (fromMouse())
                ta.focus();
        }
        catch (_) { }
    }
    // Whether the Auto Refine tab is drawn and the page is in front. An undrawn
    // tab has no boxes to measure.
    function tabInView() {
        try {
            const root = tab && tab.root;
            if (!root || !root.isConnected || !root.getClientRects().length)
                return false;
            return typeof document === "undefined" || document.visibilityState !== "hidden";
        }
        catch (_) {
            return false;
        }
    }
    // The question before a refine is saved, on the finished-refine card. Its
    // buttons use the same path as the Waiting for you card's, and closing it
    // leaves the question in the tab.
    function askToSave(msg) {
        // With the tab on screen, the Waiting for you card is already asking.
        if (tabInView())
            return;
        showCard({
            key: "ask:" + undoKey(msg.chatId, msg.messageId),
            title: pendingIsSwap(msg) ? "Save these " + swapWhat(msg) + "?" : pendingHasSwaps(msg) ? "Save this refine and its " + swapWhat(msg) + "?" : "Save this refine?",
            parts: wroteParts({
                kind: pendingIsSwap(msg) ? "swap" : "refine",
                mine: msg.mine === true,
                words: swapCount(msg),
                cuts: Number(msg.cuts) || 0,
                names: Number(msg.names) || 0,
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
                // Command palette search words, for someone who does not know the
                // extension's name.
                keywords: ["refine", "rewrite", "polish", "edit", "prose", "style", "rules"],
                iconSvg: refineIcon(),
            });
            // Marks the tab, so the drawer's scroll bar is hidden while it shows.
            try {
                if (tab && tab.root)
                    tab.root.setAttribute("data-arf-drawer", "");
            }
            catch (_) { }
            disposers.push(() => {
                try {
                    tab && tab.destroy && tab.destroy();
                }
                catch (_) { }
            });
        }
    }
    catch (_) { }
    injectStyle();
    armBackend();
    watchTheme();
    syncExtras();
    askWhereWeAre();
    // A backend just started, such as after an update, may not know the chat yet,
    // so keep asking until an answer names one.
    chasing = CHASE_TICKS;
    // Started here, since a tab opened on the home screen has no chat yet and
    // tapping a character must still be noticed.
    startUrlWatch();
    askPermissions();
    askBackendVersion();
    // After armBackend, so replies have somewhere to land.
    loadFromAccount();
    loadPresetsFromAccount();
    loadSetupsFromAccount();
    loadStateFromAccount();
    send({ type: "list_connections", requestId: newId() });
    send({ type: "list_decision_connections", requestId: newId() });
    disposers.push(stagingNotice({
        name: "Auto Refine",
        ctx,
        ask: () => new Promise((done) => {
            const id = newId();
            let off = null;
            const t = setTimeout(() => {
                try {
                    if (off)
                        off();
                }
                catch (_) { }
                done(null);
            }, 10000);
            try {
                off = ctx.onBackendMessage((msg) => {
                    if (!(msg && msg.type === "lumiverse_branch" && msg.requestId === id))
                        return;
                    clearTimeout(t);
                    try {
                        off();
                    }
                    catch (_) { }
                    done(typeof msg.branch === "string" ? msg.branch : null);
                });
            }
            catch (_) {
                clearTimeout(t);
                return done(null);
            }
            send({ type: "lumiverse_branch", requestId: id });
        }),
        ready: () => unread["settings"] === false,
        seen: () => !!cfg.stagingSeen,
        markSeen: () => {
            if (cfg.stagingSeen)
                return;
            cfg.stagingSeen = true;
            persist();
        },
        still: () => noMotion(),
        ease: easeModal,
        link: "https://github.com/starlitcode/Lumiverse-Auto-Refine/blob/stable/README.md#install",
    }));
    log("setup", "ready v" + VERSION);
    paint();
    return () => {
        tornDown = true;
        for (const g of Array.from(modalGhosts))
            g.remove();
        modalGhosts.clear();
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
        // Stops a pending search repaint after teardown.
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
            }
            catch (_) { }
        }
        tab = null;
    };
}
// Lets a check compare the defaults with the fields; a setting missing from one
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
    parseColor,
    blendColor,
    relLuminance,
    contrastRatio,
    betterInk,
    TEXT_FLOOR,
    BIG_TEXT_FLOOR,
    FILL_FLOOR,
};
