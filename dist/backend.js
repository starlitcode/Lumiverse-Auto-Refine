"use strict";
/*
 * Auto Refine backend.
 *
 * Takes a finished assistant reply, sends it to a model with the rules you
 * wrote, and saves what comes back over the original. That is the whole idea.
 * Everything else in this file exists because handing your prose to a model and
 * saving whatever it says is a dangerous thing to do casually, and most of the
 * work is in refusing to save the wrong thing.
 *
 * What it will not touch, ever:
 *
 * - The opening greeting, unless Refine the greeting is on. A person wrote
 *   it, and it often holds formatting a rewrite can break.
 * - A message in a chat the reader switched off.
 * - A reply while a generation is still running in that chat.
 *
 * What it keeps: the text as it stood before each refine, so the reader can put
 * it back. A rewrite with no way back is the thing that makes people afraid to
 * turn a feature like this on.
 */
// The build this half is running. An update pulls the repo, rebuilds if it has
// to, and restarts the backend runtime. It does not reach into a browser tab
// that is already open, so that tab goes on running the frontend it loaded
// with while this side comes back on the new build. A problem report naming
// only the panel's version would be speaking for a file it cannot see, so the
// panel asks for this one and prints both.
const VERSION = '1.87.2';
// ---- what the reader set ----
// Mirrors the panel. Everything here arrives over the bridge; nothing is read
// from storage on this side, because the read that would do it runs before any
// user is known and comes back empty.
let masterOn = true;
let refineOn = false; // the automatic pass, off until asked for
// Replies, your own messages, or both. With your messages only, the automatic
// pass on replies does not run, whatever its switch says.
let repliesOn = true;
let mineOn = true;
let refineAgain = false; // whether the pass returns to a reply it refined
let refineGreeting = false; // whether the greeting can be refined like a reply
let connectionId = ''; // empty means the reader's active connection
let thinkingMode = 'off'; // off | inherit | custom
let thinkingEffort = 'low'; // only read when thinkingMode is custom
let timeoutSecs = 240;
// What the refine model charges, per million tokens in and out. Used to price
// a refine whose passes run on different models, where one price for all of
// it would be wrong.
let costIn = 0;
let costOut = 0;
// Who these settings came from, which is who the automatic pass runs as.
//
// A generation event carries the generation, the chat, the message, the content
// and the error. It has never carried an account and there is no build where it
// does. An install scoped to an operator refuses a model call that carries no
// account, so the automatic pass asked for a refine nobody was paying for and
// came back saying Lumiverse could not tell whose it was. The panel's own
// messages do carry an account, so the one that handed these settings over is
// the one whose rules are running, and it is the only account there is to use.
//
// One value, like the settings above it: this module holds one set of rules for
// the process, so on a server with several accounts the automatic pass belongs
// to whichever panel loaded last. Pressing the button is unaffected, since that
// message carries its own account.
let settingsUser;
// How the request is put together: which blocks go in, in what order, and what
// role each one is sent as. The reader owns this, which is the point of it
// being a list rather than a hardcoded prompt.
let blocks = [];
// How much of the chat to show the model as context, in messages. The refine
// sees the message it is rewriting either way; this is what came before it.
let contextMessages = 4;
// Whether each line of the chat history carries who said it. Off for a chat whose
// messages already begin with a name, where the label says it a second time.
let nameSpeakers = true;
// Whether each lorebook entry in {{lore}} starts with its name, so the model
// knows what the entry is about. Off for entries whose text already says.
let loreNames = true;
// Sampler values for the refine call, sent as parameters. Empty means the
// connection's own preset decides, which is the right default: a reader who
// has not asked for a temperature should get the one they already tuned.
let samplers = {};
let maxGrowthPct = 60; // how much longer a refine may make a reply
let minShrinkPct = 40; // and how much shorter before it looks wrong
// The smallest allowance each limit will give, in characters. Refining one
// sentence means judging a rewrite of a few words, where a percentage of the
// original is too small a number to write in.
//
// The two are not the same number because the two risks are not the same. A
// short passage coming back longer is ordinary: "it was fine" becoming "it
// seemed all right to him" is the rewrite working. A short passage coming back
// much shorter is a model answering with a stub, and the room for that has to
// stay tight or the check stops catching it. Set too high, a reply losing most
// of its writing reads as within the allowance, which is the check gone.
const GROW_FLOOR = 40;
const SHRINK_FLOOR = 16;
let keepOriginal = true;
// Keep them through an update. Off by default, since on it writes the
// replies that can be put back to the account's storage on the server.
let keepPutBack = false;
let confirmBeforeSave = false;
let chatsOff = new Set();
// Chats with a generation in flight, each with the message it writes: a new
// message for a new reply, or the reply it replaces for a swipe or a
// regenerate. Empty when the build does not say, which counts as replacing
// any reply.
//
// A reply is not refined while it is being replaced: the rewrite would be
// of writing on its way out. A new reply after it is another matter. In a
// group chat, @mentioning several members writes one reply after another,
// each starting as the one before it ends, and each of those is refined.
const generating = new Map();
// What each generation is, by its id, as GENERATION_STARTED said. A stop says
// only the id, and a stopped impersonation is not a reply being stopped.
const genKinds = new Map();
const GEN_KINDS_MAX = 50;
const WRITING_WHY = 'that reply is still being written. Press again once it is done';
// Whether this message is the one Lumiverse is writing now. Lumiverse makes a
// new reply as an empty message when it starts, so a reply pressed on before
// it is done has no text yet, or for a regenerate still has the old text.
function beingWritten(chatId, messageId) {
    const target = generating.get(String(chatId));
    return !!target && messageId != null && target === String(messageId);
}
function replacing(chatId, messageId) {
    const k = String(chatId);
    if (!generating.has(k))
        return false;
    const target = generating.get(k) || '';
    return !target || messageId == null || target === String(messageId);
}
// Chats where Auto Retry has set a retry of the reply, and when. Auto Retry
// says so in the page, the panel hands it here, and the reply is left alone,
// since it is about to be replaced. Cleared when the retry's reply starts,
// when Auto Retry adds a reroll, and when Auto Retry calls the retry off. A
// retry nothing more is heard about is let go after RETRY_HOLD_MS, so a page
// closed mid-retry does not hold the chat for good. Several tries at once can
// run for minutes with no reply starting in the chat, so the hold is long.
const retrying = new Map();
// Chats in retrying where Auto Retry is going to continue the reply, which it
// can do for a reply that was cut off, rather than write it again. The reply
// is left alone the same way. Only the words that say why are different.
const continuing = new Set();
const RETRY_HOLD_MS = 10 * 60 * 1000;
// What Auto Retry is going to do to this chat's reply, for the reasons below.
function retryWord(chatId) {
    return continuing.has(String(chatId)) ? 'continue' : 'retry';
}
// The reason a reply was left for Auto Retry.
function whyLeftForRetry(chatId) {
    return 'Auto Retry is going to ' + retryWord(chatId) + ' this reply, so it was left';
}
function retryPending(chatId) {
    const at = retrying.get(String(chatId));
    if (at == null)
        return false;
    if (Date.now() - at < RETRY_HOLD_MS)
        return true;
    retrying.delete(String(chatId));
    continuing.delete(String(chatId));
    return false;
}
// Chats where Auto Retry is judging the reply being written, and when it said
// so. Lumiverse tells this side a reply ended at the same moment it tells Auto
// Retry in the page, and Auto Retry's word on whether it will retry the reply
// comes back through the panel, a moment later. The automatic pass waits for
// that word, up to VERDICT_WAIT_MS, so a reply about to be retried is never
// started on. A chat Auto Retry is not judging is not waited on at all.
const judging = new Map();
const VERDICT_WAIT_MS = 3000;
// The longest a reply can run and still be the one Auto Retry said it was
// judging. A mark older than this is from a page that closed mid-reply.
const JUDGING_MAX_MS = 30 * 60 * 1000;
const verdictWaiters = new Map();
function heardVerdict(chatId) {
    const key = String(chatId);
    judging.delete(key);
    const waiting = verdictWaiters.get(key);
    verdictWaiters.delete(key);
    if (waiting)
        for (const wake of waiting) {
            try {
                wake();
            }
            catch (_) { }
        }
}
// Resolves once Auto Retry has judged this chat's reply, or at once when it
// is not judging one. True when it had to give up waiting.
function verdictFor(chatId) {
    const key = String(chatId);
    const at = judging.get(key);
    if (at == null)
        return Promise.resolve(false);
    if (Date.now() - at > JUDGING_MAX_MS) {
        judging.delete(key);
        return Promise.resolve(false);
    }
    return new Promise((done) => {
        let over = false;
        const timer = setTimeout(() => {
            if (over)
                return;
            over = true;
            judging.delete(key);
            done(true);
        }, VERDICT_WAIT_MS);
        const list = verdictWaiters.get(key) || [];
        list.push(() => {
            if (over)
                return;
            over = true;
            clearTimeout(timer);
            done(false);
        });
        verdictWaiters.set(key, list);
    });
}
// The reply the automatic pass left because a retry was set, per chat. Refined
// after all if Auto Retry calls the retry off.
const leftForRetry = new Map();
const LEFT_MAX = 200;
function readWrote(one) {
    if (!one || (one.kind !== 'refine' && one.kind !== 'snip' && one.kind !== 'swap'))
        return undefined;
    const count = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 0);
    return { kind: one.kind, mine: one.mine === true, words: count(one.words), cuts: count(one.cuts), names: count(one.names) };
}
const before = new Map();
// Per account. One account's refines never push out another's.
const BEFORE_MAX = 30;
// Kept on the list, with the oldest of this account's entries dropped past
// BEFORE_MAX. Entries of other accounts are not counted or touched.
function keep(k, v) {
    before.delete(k);
    before.set(k, v);
    const mine = [];
    before.forEach((one, at) => {
        if (one.user === v.user)
            mine.push(at);
    });
    for (let i = 0; i < mine.length - BEFORE_MAX; i++)
        before.delete(mine[i]);
}
// The file the list is kept in, with Keep them through an update on.
const PUTBACK_FILE = 'putback.json';
// Accounts whose kept file has been read since this backend started.
const putBackRead = new Set();
// The refines each account dismissed, by key. A dismiss can arrive before the
// saved copy has been read after a restart, and the read would then bring the
// dismissed refine back. The read skips these.
const putBackGone = new Map();
function goneFor(userId) {
    const who = userKey(userId);
    let set = putBackGone.get(who);
    if (!set) {
        set = new Set();
        putBackGone.set(who, set);
    }
    return set;
}
const userKey = (userId) => String(userId == null ? '' : userId);
// A short mark of the account, sent with each copy the panel loads. The panel
// keeps it next to the copy it holds in the browser, so two accounts that use
// one browser can tell whose copy that is. It is a hash, so the account id is
// not written in the browser. Empty with no account, as on a server with one.
function whoMark(userId) {
    const k = userKey(userId);
    if (!k)
        return '';
    let h = 0x811c9dc5;
    for (let i = 0; i < k.length; i++) {
        h ^= k.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
}
// This account's part of the list, oldest first.
function keptFor(userId) {
    const who = userKey(userId);
    const out = [];
    before.forEach((v) => {
        if (v.user === who)
            out.push(v);
    });
    return out.sort((a, b) => a.at - b.at);
}
// Written to the account's storage with the switch on, and emptied with it
// off, so turning it off takes the copies away too.
const putBackWrites = new Map();
// The accounts already told that a save of the list failed.
const putBackSaveSaid = new Set();
// The accounts already told that a read of the saved list failed.
const putBackReadSaid = new Set();
// What each account's switch was at its last settings save, so the file is
// emptied once when it goes off and not written at all while it stays off.
const putBackWas = new Map();
//
// The saved copy is read in before a write, so a refine saved before the panel
// asks for the list cannot write over the list kept from before a restart.
// True once the list is kept, and false when the saved copy could not be read
// or the write failed, so a caller that answers the panel can leave it
// unanswered and the panel sends it again.
async function savePutBack(userId, on = keepPutBack) {
    if (!hasUserStorage())
        return true;
    // A saved copy that could not be read is never written over: the replies in
    // it would be lost. The next save reads it again.
    if (on && !(await readPutBack(userId, true)))
        return false;
    const list = on ? keptFor(userId) : [];
    let kept = false;
    await inTurn(putBackWrites, userId, async () => {
        try {
            await spindle.userStorage.setJson(PUTBACK_FILE, list, { userId: userId });
            putBackSaveSaid.delete(userKey(userId));
            kept = true;
        }
        catch (e) {
            const why = 'the replies you can put back could not be saved to your account, so an update or a restart would clear them: ' + ((e && e.message) || 'no reason given');
            try {
                spindle.log.warn(why);
            }
            catch (_) { }
            // Said once until a save works again, since nothing else shows it.
            if (on && !putBackSaveSaid.has(userKey(userId))) {
                putBackSaveSaid.add(userKey(userId));
                say('warn', why);
                notify('warning', why.charAt(0).toUpperCase() + why.slice(1) + '.', userId);
            }
        }
    });
    return kept;
}
// This account's Keep them through an update. The module-wide switch holds
// whichever account's rules were loaded last, so an event that arrives outside
// a refine reads the account's own rules, and the module-wide one only before
// any have arrived.
function keepsFor(userId) {
    const s = rulesBy.get(keyOf(userId));
    if (!s || typeof s !== 'object')
        return keepPutBack;
    return s.keepOriginal !== false && !!s.keepPutBack;
}
// Taken off the list, and off the account's copy with the switch on.
function dropKept(k, userId) {
    before.delete(k);
    if (keepsFor(userId))
        savePutBack(userId, true);
}
// The refines a deleted chat or message held, taken off the list and off the
// account's saved copy. There is nothing left to put them back into, and the
// text of a deleted chat is not kept. The saved copy is read in first, so an
// entry from before a restart does not come back with the next save.
async function forgetKept(userId, hit) {
    const on = keepsFor(userId);
    if (on)
        await readPutBack(userId, true);
    let n = 0;
    for (const [k, v] of Array.from(before.entries())) {
        if (v.user !== userKey(userId) || !hit(v))
            continue;
        before.delete(k);
        n++;
    }
    if (n && on)
        await savePutBack(userId, true);
}
// Read once per account after a start, with the switch on, so an update or a
// restart does not lose the list. Entries already in memory are newer and win.
// Marked as read only once a read works, so a failed one is tried again, and
// false while the saved copy has not been read. With the switch off nothing is
// read and nothing is marked: the switch can be this browser's older copy, and
// the account's copy, with it on, arrives after. The next read with it on
// still reads the file.
async function readPutBack(userId, on = keepPutBack) {
    const who = userKey(userId);
    if (putBackRead.has(who))
        return true;
    if (!hasUserStorage()) {
        putBackRead.add(who);
        return true;
    }
    if (!on)
        return true;
    let list = null;
    try {
        list = (await readAccountJson(PUTBACK_FILE, userId)) || [];
    }
    catch (e) {
        const why = 'The replies you can put back could not be read from your account. Their saved copy is not written over until it can be read, and it is read again next time. Lumiverse said: ' +
            ((e && e.message) || 'no reason given');
        say('warn', why.charAt(0).toLowerCase() + why.slice(1));
        // Said once until a read works again, the same as a save that fails.
        if (!putBackReadSaid.has(who)) {
            putBackReadSaid.add(who);
            notify('warning', why, userId);
        }
        return false;
    }
    putBackReadSaid.delete(who);
    if (putBackRead.has(who))
        return true;
    putBackRead.add(who);
    if (!Array.isArray(list))
        return true;
    let skipped = 0;
    for (const one of list) {
        if (!one || typeof one.text !== 'string' || one.chatId == null || one.messageId == null)
            continue;
        const k = key(one.chatId, one.messageId);
        if (before.has(k))
            continue;
        if (goneFor(userId).has(k)) {
            skipped++;
            continue;
        }
        keep(k, {
            text: one.text,
            at: Number(one.at) || 0,
            swipeAt: Number.isFinite(one.swipeAt) ? one.swipeAt : undefined,
            user: who,
            chatId: one.chatId,
            messageId: one.messageId,
            after: String(one.after == null ? '' : one.after),
            kind: one.kind === 'swap' ? 'swap' : undefined,
            what: readWrote(one.what),
        });
    }
    // A refine dismissed before this read is taken off the saved copy as well.
    if (skipped)
        savePutBack(userId, true);
    return true;
}
// Messages this run has already refined, each against a mark of the text the
// refine left in it. Whether that stops a later one is the reader's to say, in
// Refine a reply that has been refined before.
//
// The mark, and not the id on its own. A swipe, regenerate or delete each
// write new text into the same message id, so an id alone says "refined" about
// a reply nobody has refined yet, and the automatic pass walks past every reply
// Auto Retry re-rolled. Comparing the mark asks the question that was meant:
// is this still the refine, or is it something new sitting where the refine
// was.
const refined = new Map();
const REFINED_MAX = 400;
// A short stand-in for a piece of text, for telling two apart rather than for
// hiding one. Length first, since two rewrites of the same passage rarely land
// on the same length, then a rolling hash over the characters for the rest.
// Kept instead of the text itself: four hundred replies held whole is the chat
// twice over in memory, for a question a dozen characters can answer.
function markOf(text) {
    const s = String(text == null ? '' : text);
    let h = 5381;
    for (let i = 0; i < s.length; i++)
        h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return s.length + ':' + h.toString(36);
}
// Generations this run has already answered. A build that reports one
// generation as ended twice would otherwise hand the same reply over again and
// drift it further, and that holds whatever the setting above says: two events
// for one generation are one reply, not two. Kept apart from the message ids
// because a swipe is a second generation on the same message, and that really
// is a new reply.
const answered = new Set();
const ANSWERED_MAX = 400;
// How many times the automatic pass has refined one message, whatever the text
// was each time. The content mark decides whether a reply is new writing, and
// it answers that question correctly: a swipe really is a different reply and
// really does deserve a refine. What it cannot see is a loop.
//
// One message being refined twenty times means something is cycling: another
// extension rewriting what this one wrote, a build re-announcing generations,
// or a chat somebody is swiping through fast enough that every arrival is new.
// None of those is worth twenty model calls, and the reader is paying for all
// of them. The ceiling is per message and lasts as long as the process does.
const passes = new Map();
const PASSES_MAX = 400;
// Set well above what anybody does by hand. This is not a budget, it is a stop
// on something that has gone wrong, so it has to sit far enough out that nobody
// meets it while using the extension normally.
const PASS_CEILING = 12;
// How many passes one refine will walk. Each one is a model call, so a list of
// fifty lines would fire fifty calls off one button press and the bill for it
// would arrive before anybody noticed. Six is past any chain worth building:
// cut, mend, rhythm, dialogue, endings is five.
const CHAIN_MAX = 6;
// Writes this module made, so the edit event they raise is not mistaken for
// somebody else editing the reply.
const ourWrites = new Map();
const OURS_MAX = 200;
const key = (c, m) => String(c) + ':' + String(m);
function remember(map, k, v, cap) {
    map.set(k, v);
    while (map.size > cap)
        map.delete(map.keys().next().value);
}
function note(set, v, cap) {
    set.add(v);
    while (set.size > cap)
        set.delete(set.values().next().value);
}
// ---- storage that follows the account ----
// Settings belong to the account, not to the browser. Kept only in the browser,
// opening Lumiverse on a different one, or a different machine, presents a
// fresh install: every rule, preset and sampler gone.
//
// One backend process can serve every account on a server, and spindle.storage
// resolves to a single shared directory in that case, so writing through it
// would pool one reader's prompts where another reader could read them back.
// userStorage always resolves per user. On an ordinary single user install the
// id is inferred and this behaves exactly as the shared store did.
const SETTINGS_FILE = 'settings.json';
const PRESETS_FILE = 'presets.json';
// Named sets of the Model tab. Kept apart from presets because they are a
// different thing to want: which model runs the refine, rather than how it
// reads.
const SETUPS_FILE = 'setups.json';
function hasUserStorage() {
    try {
        return !!(spindle.userStorage && typeof spindle.userStorage.read === 'function');
    }
    catch (_) {
        return false;
    }
}
// Lumiverse's getJson answers its fallback for any read that fails, a busy
// or broken disk as much as a missing file. So the file is looked for first
// and then read, and a read that fails throws. Only a file that is not there
// reads as nothing saved.
async function readAccountJson(file, userId) {
    let raw = null;
    try {
        const canLook = typeof spindle.userStorage.exists === 'function';
        if (canLook && !(await spindle.userStorage.exists(file, userId)))
            return null;
        try {
            raw = await spindle.userStorage.read(file, userId);
        }
        catch (e) {
            // A store with no exists() says a missing file this way.
            if (!canLook && /not found|no such|enoent/i.test(String((e && e.message) || e)))
                return null;
            throw e;
        }
    }
    catch (e) {
        throw new Error((e && e.message) || 'no reason given');
    }
    if (raw == null || raw === '')
        return null;
    try {
        return JSON.parse(raw);
    }
    catch (_) {
        throw new Error(file + ' on the account is not valid JSON');
    }
}
// Reads this user's copy. On the first read after upgrading, anything left in
// the old shared store is carried up rather than presenting empty settings to
// somebody who had them a minute ago.
async function readUserJson(file, userId) {
    if (hasUserStorage()) {
        // A read that failed is told apart from a file that is not there: it
        // throws, so nothing is written over an account copy that was never read.
        let failed = null;
        try {
            const v = await readAccountJson(file, userId);
            if (v != null)
                return v;
        }
        catch (e) {
            failed = e;
        }
        if (failed)
            throw new Error('the account copy of ' + file + ' could not be read: ' + ((failed && failed.message) || 'no reason given'));
        let legacy = null;
        try {
            legacy = JSON.parse(await spindle.storage.read(file));
        }
        catch (_) {
            legacy = null;
        }
        if (legacy != null) {
            // Read again from the old store next time, so a failed move is not lost.
            // Once it is in this account, the shared copy is deleted, so no other
            // account on the same server reads it as its own.
            let moved = false;
            try {
                await spindle.userStorage.setJson(file, legacy, { userId: userId });
                moved = true;
            }
            catch (e) {
                say('warn', 'could not move ' + file + ' to the account, so it is read from the old store for now: ' + ((e && e.message) || String(e)));
            }
            if (moved) {
                try {
                    await spindle.storage.delete(file);
                }
                catch (_) { }
            }
        }
        return legacy;
    }
    try {
        return JSON.parse(await spindle.storage.read(file));
    }
    catch (_) {
        return null;
    }
}
// Writes for one account, one after another. A save runs only once the one
// before it has finished, so the last one sent is the last one written.
const settingsWrites = new Map();
// Presets and model setups the same way, each in its own line, so a save of
// one never waits on a save of another.
const presetWrites = new Map();
const setupWrites = new Map();
const stateWrites = new Map();
// The chats switched off, which follow the account apart from the settings.
const STATE_FILE = 'state.json';
function inTurn(queue, userId, job) {
    const k = String(userId == null ? '' : userId);
    const before = queue.get(k) || Promise.resolve();
    const next = before.then(job, job);
    const held = next.catch(() => { });
    queue.set(k, held);
    // Dropped once it is the last in line, so the map holds nothing for an
    // account that is not saving.
    held.then(() => {
        if (queue.get(k) === held)
            queue.delete(k);
    });
    return next;
}
// Writes this user's copy. While account storage exists, a write that fails
// throws, and the caller tells the panel. It is never written to the shared
// store instead: that store is one for the whole extension, so another
// account could read it.
async function writeUserJson(file, value, userId) {
    if (hasUserStorage()) {
        await spindle.userStorage.setJson(file, value, { userId: userId });
        return;
    }
    await spindle.storage.write(file, JSON.stringify(value));
}
// Tells the panel a save reached the account. The panel keeps a change it
// sent until this comes back, and sends it again if it does not: Lumiverse
// drops a message to a backend that is restarting, or sent while the page has
// lost its connection, and says nothing.
function savedTo(userId, what, saveId) {
    if (typeof saveId !== 'string' || !saveId)
        return;
    replyTo(userId, { type: 'account_saved', what: what, saveId: saveId });
}
// Replying with no userId broadcasts to every connected reader on an operator
// scoped install, so every reply carries the id of whoever asked. A user scoped
// install ignores the argument.
function replyTo(userId, msg) {
    try {
        if (msg && RUN_ENDS.has(String(msg.type)))
            keepEnded(userId, msg);
    }
    catch (_) { }
    try {
        if (userId)
            spindle.sendToFrontend(msg, userId);
        else
            spindle.sendToFrontend(msg);
    }
    catch (_) { }
}
// The messages that end a run in the panel. A phone pauses a tab in the
// background, and a message sent to it then can be lost, which left the panel
// showing a refine as running after it had finished. The last few of these
// are kept for each account, so a panel that comes back to the front can ask
// for any it missed, with run_check.
const RUN_ENDS = new Set([
    'refine_result', 'refined', 'refine_stopped', 'snip_result', 'try_result', 'swap_result', 'confirm_refine', 'refine_all_done',
    'refine_skipped', 'refine_stood_down',
]);
const ENDED_KEPT = 10;
const ENDED_MS = 60 * 60 * 1000;
const endedBy = new Map();
// Each kept message carries a mark of its own, so the panel can tell one it
// already took from one it missed. The start of the mark is new each time the
// backend starts, so a count that starts again never matches an old mark.
const ENDED_BOOT = Math.random().toString(36).slice(2, 8);
let endedCount = 0;
function keepEnded(userId, msg) {
    if (msg && typeof msg === 'object' && !msg.endMark)
        msg.endMark = ENDED_BOOT + '-' + ++endedCount;
    const k = String(userId == null ? '' : userId);
    const list = (endedBy.get(k) || []).filter((e) => Date.now() - e.at < ENDED_MS);
    list.push({ at: Date.now(), msg: msg });
    while (list.length > ENDED_KEPT)
        list.shift();
    endedBy.set(k, list);
}
// How many runs each account has waiting or working, for run_check.
const runningBy = new Map();
// Progress, which is never worth failing a refine over.
function tell(userId, msg) {
    try {
        replyTo(userId, msg);
    }
    catch (_) { }
}
// Said just before a message's text is written, so the panel can keep what is
// on screen and fade from it to the new text once Lumiverse draws it. The
// mark is a piece of the new text, so the panel can tell the write from any
// other change to the message.
function tellLanding(userId, chatId, messageId, was, now) {
    const mark = landingMark(was, now);
    tell(userId, { type: 'landing', chatId: chatId, messageId: messageId, mark: mark.text, at: mark.at, end: mark.end });
}
// The part of the new text where it first differs from the old, as letters
// and digits, the way the panel reads the message on screen: markup tags and
// the thinking are left out, since neither is drawn as text. It reaches back
// before the difference, and at is where in it the difference starts. When
// the new text is the old with its end taken off, the mark is the new end,
// and end says so. The text is empty when the two read the same.
const LANDING_MARK_SIDE = 24;
function landingMark(was, now) {
    const keyed = (text) => splitThinking(String(text == null ? '' : text))
        .body.replace(/<[^>]*>/g, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
    const a = keyed(was);
    const b = keyed(now);
    if (a === b)
        return { text: '', at: 0, end: false };
    let at = 0;
    while (at < a.length && at < b.length && a[at] === b[at])
        at++;
    const from = Math.max(0, at - LANDING_MARK_SIDE);
    return { text: b.slice(from, at + LANDING_MARK_SIDE), at: at - from, end: at >= b.length };
}
function say(level, text) {
    try {
        spindle.log[level]('auto-refine: ' + text);
    }
    catch (_) { }
}
// One of Lumiverse's own notifications. Lumiverse takes them only from an
// extension's server side, so the panel sends its words here to be shown. The
// kind sets the color. It is sent to the account that asked: on a shared
// server, a notification with no account named goes to everybody. Lumiverse
// shows the extension's name as the title, so none is added. It also shows at
// most five in ten seconds from one extension and drops the rest.
const NOTIFY_KINDS = ['success', 'info', 'warning', 'error'];
// Lumiverse shows at most 500 characters of a notification and cuts the
// rest. A longer one ends at the last whole sentence that fits. One the panel
// sent is in its Log in full, and says so. Each one stays up long enough to
// read: at least Lumiverse's own time for its kind, and about 70 ms a
// character, up to the 30 seconds Lumiverse allows.
const TOAST_MAX = 500;
const TOAST_IN_LOG = ' The Log has the whole message.';
const TOAST_MS = { success: 4000, info: 5000, warning: 6000, error: 8000 };
function fitToast(words, inLog) {
    if (words.length <= TOAST_MAX)
        return words;
    const tail = inLog ? TOAST_IN_LOG : '';
    const head = words.slice(0, TOAST_MAX - tail.length - 1);
    const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    const cut = end > head.length / 2 ? head.slice(0, end + 1) : head.replace(/\s+\S*$/, '') + '\u2026';
    return cut + tail;
}
function toastMs(kind, words) {
    return Math.min(30000, Math.max(TOAST_MS[kind] || 5000, 2000 + words.length * 70));
}
function notify(kind, text, userId, inLog = false) {
    const k = NOTIFY_KINDS.indexOf(String(kind)) >= 0 ? String(kind) : 'info';
    const words = fitToast(String(text == null ? '' : text).trim(), inLog);
    if (!words)
        return;
    try {
        if (!spindle.toast || typeof spindle.toast[k] !== 'function')
            return;
        spindle.toast[k](words, userId ? { userId: userId, duration: toastMs(k, words) } : { duration: toastMs(k, words) });
    }
    catch (e) {
        say('warn', 'could not show a notification: ' + String((e && e.message) || e));
    }
}
// ---- putting the request together ----
// The whole prompt is a list of blocks the reader wrote. Not a fixed prompt
// with a rules box bolted on: a prompt is the thing that decides what a refine
// does, so it is the thing to be able to edit, reorder and switch off.
//
// A block is a name, role and text. What makes the text worth anything is
// the macros in it, which are filled in at the moment of the refine.
//
// Two passes, because there are two kinds of macro:
//
//   1. Ours. The turn being refined, the chat history, the lorebook, whose message it
//      is. Nobody else knows these: they are about this refine, not this chat.
//   2. The host's, through spindle.macros.resolve. Character fields, the
//      persona, variables, the date. Lumiverse already resolves these for every
//      other prompt it builds, and a second implementation here would drift
//      from the one the chat itself uses.
//
// A block whose text comes out empty is left out rather than sent blank, so a
// chat with no lorebook does not send an empty <world> tag.
const ROLES = ['system', 'user', 'assistant'];
// The macro every prompt needs. Without it somewhere in the list, the model is
// never shown the thing it is meant to be rewriting, so the refine is refused
// rather than sent and wasted.
const TURN_MACRO = '{{message}}';
// The three whose answers cost a call to the host. Named here so the check that
// decides whether to make that call and the resolver that answers it cannot
// drift into using different spellings of the same macro.
const HISTORY_MACRO = '{{history}}';
const LORE_MACRO = '{{lore}}';
const MEMORY_MACRO = '{{memories}}';
const OVERUSED_MACRO = '{{overused}}';
// What the checks found, whichever second model scored them.
const CHECKS_FOUND_MACRO = '{{checks_found}}';
// What the model thought before it wrote the reply being refined.
const REPLY_THINKING_MACRO = '{{reply_thinking}}';
// What the reader typed for one refine started by hand, such as "shorter".
const INSTRUCTION_MACRO = '{{instruction}}';
// The note that tells the model to keep the stand-ins for hidden markup.
const PROTECT_MACRO = '{{protect_notes}}';
// The instruction as sent by the panel, trimmed. Anything that is not text
// is no instruction.
function instructionFrom(raw) {
    if (typeof raw !== 'string')
        return '';
    return raw.trim();
}
// Why a refine with an instruction was refused before anything was sent: no
// block in the prompt it would use carries {{instruction}}, so the
// instruction would be dropped and the refine paid for without it.
function whyNoInstructionBlock(isUser, preset) {
    return ('no block in ' +
        (preset ? 'the preset ' + preset : isUser ? 'your prompt for your messages' : 'your prompt for replies') +
        ' has {{instruction}} in it, so your instruction could not be sent, and nothing was sent. Load a built-in prompt again, or add a block with {{instruction}} in it');
}
// How much of that thinking goes in, from its end, which is where the model
// settled what it was going to write. Thinking can run to tens of thousands of
// characters, and every one of them is paid for on every refine.
// The most of the reply's thinking that goes in, in tokens, from Most tokens
// of the reply's thinking. 0 sends all of it.
let maxThinkingTokens = 3000;
// Ours, and what each one says when there is nothing to put there. Empty means
// the block holding it collapses, which is what makes an unused block harmless
// rather than a stray heading in the prompt.
// A macro earns its place by carrying something only this extension can answer:
// the turn, the chat history, the lorebook, or a note that has to match machinery
// running elsewhere in the refine. Asking for the answer in tags is none of
// those. It is a sentence, it belongs to whoever wrote the prompt, and hiding it
// behind a macro meant it could not be reworded, moved, or asked to report what
// it changed. It is written out in the default prompt instead, where it can be
// edited like any other line.
const OURS = ['message', 'history', 'lore', 'memories', 'protect_notes', 'whole_reply', 'overused', 'checks_found', 'reply_thinking', 'instruction', 'edits_format'];
const NO_SCENE = { character: '', context: '', lore: '', memory: '', name: '' };
// The prompt a fresh install starts on, and the one people copy to write their
// own. Second person throughout, because that is who the model is being spoken
// to as, and XML tags as headings with a closing tag at the end, because a
// model reads a tagged block as one instruction rather than as a paragraph that
// blurs into the next one.
// Reasoning models are told where to put their working. Sent as its own block
// so somebody who never turns thinking on never carries the instruction.
// Asking for the answer inside a tag, rather than asking for the answer on its
// own. A model that cannot help adding "Here is the rewritten message" still
// puts the rewrite between the tags, and taking what is between them is exact
// where reading around a preamble is guesswork.
let wrapOutput = true;
// An answer with no tags at all, when the prompt asks for them, is a model
// that did not follow the format. Without this it is saved whole, notes and
// all, as if it were the rewrite.
let requireTags = true;
// The working so far, out of a half-written answer, without the tags around
// it. Only what is inside REFINE_NOTES, so a prompt that does not ask for
// working sends nothing at all and costs nothing.
//
// The end of it, because that is where the writing is happening, and capped so
// a model that thinks at length cannot turn this into the traffic the whole
// answer would have been.
const NOTES_TAIL = 2000;
function workingSoFar(text) {
    const t = String(text || '');
    const open = /<\s*refine_notes\s*>/i.exec(t);
    if (!open)
        return '';
    const rest = t.slice(open.index + open[0].length);
    const close = /<\s*\/\s*refine_notes\s*>/i.exec(rest);
    const said = (close ? rest.slice(0, close.index) : rest).trim();
    return said.length > NOTES_TAIL ? said.slice(-NOTES_TAIL) : said;
}
// Whether to stream the refine so the panel can show it arriving. The answer is
// the same either way; this only decides whether anybody can watch it.
let streamProgress = true;
// Shouted, and matched case-insensitively below so a prompt written before this
// still works. A model skimming a long prompt for the shape of the answer finds
// a run of capitals before it finds a word, and this is the one thing in the
// prompt that has to be got exactly right.
const OUT_TAG = 'REFINED';
// Greedy on purpose. A rewrite can legitimately contain the closing tag as
// text, and the last one is the end of the answer.
const OUT_RE = new RegExp('<' + OUT_TAG + '[^>]*>([\\s\\S]*)<\\/' + OUT_TAG + '>', 'i');
const OUT_OPEN = new RegExp('<' + OUT_TAG + '[^>]*>', 'i');
// What the model actually meant to hand back. When the tags are there this is
// exact, and every check downstream then runs on the rewrite rather than on the
// rewrite plus whatever was said around it.
// outside is whatever the model wrote around the tags. It is never saved into
// the chat. A prompt is free to ask for a note on what was cut and what was
// left alone, and that note lands here, so it is carried back to the panel to
// be shown rather than dropped unread.
//
// The rewrite itself is left out of it. That is on the same card already,
// marked against what it replaced, so sending it a second time would be sending
// it twice. Capped, since a long reasoning answer is not worth pushing across
// the bridge in full.
//
// Nothing downstream reads this but the panel.
const NOTES_MAX = 20000;
// A model can put its whole answer in a code block, such as ```xml. With the
// tags taken out, the block is left empty, and an empty block is not a note.
// Empty blocks go, and so do fence lines with nothing else around them.
const EMPTY_FENCE = /(^|\n)[ \t]*(`{3,}|~{3,})[\w-]*[ \t]*\n\s*\2[ \t]*(?=\n|$)/g;
const FENCE_LINE = /^[ \t]*(?:`{3,}|~{3,})[\w-]*[ \t]*$/gm;
function aroundTags(text) {
    const left = text.replace(EMPTY_FENCE, '$1').trim();
    return left.replace(FENCE_LINE, '').trim() ? left : '';
}
function unwrapOutput(answer) {
    const hit = OUT_RE.exec(answer);
    if (hit && typeof hit[1] === 'string') {
        const around = aroundTags(answer.slice(0, hit.index) + '\n' + answer.slice(hit.index + hit[0].length));
        return {
            text: hit[1].trim(),
            tagged: true,
            outside: around.length > NOTES_MAX ? around.slice(0, NOTES_MAX) : around,
        };
    }
    // An opening tag with nothing closing it: the answer was cut off mid-write.
    if (OUT_OPEN.test(answer))
        return { text: '', tagged: true, outside: '' };
    return { text: answer, tagged: false, outside: '' };
}
// ---- an answer made of edits ----
// With Answer with edits on, the model is asked for edits instead of the
// whole passage written out again. Each edit quotes a run of the passage and
// says what goes there. The code makes the edits, so every character the
// model did not quote stays exactly as it was. The result is then read as if
// it had come back between <REFINED> tags, so every check after this one is
// the same for both kinds of answer.
let answerEdits = false;
// How the reader's instruction for one refine is sent. "block" puts it in
// {{instruction}}, in whichever block carries that macro, as the built-in
// prompts do. A role sends it as a message of its own, with that role, at
// instructionPlace: at the very end, before the last message, or at the very
// start.
let instructionRole = 'block';
let instructionPlace = 'end';
// The reader's own wording for {{edits_format}}. Null until the panel sends
// the box, which leaves EDITS_FORMAT in use. Empty sends none.
let editsFormat = null;
// What {{edits_format}} puts in by default. The panel holds the same text and
// the reader can change it, under editsFormat. Written in the same voice as
// the built-in prompts, since it is sent with them.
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
const EDITS_MACRO_RE = /\{\{\s*edits_format\s*\}\}/i;
const EDITS_OPEN = /<\s*EDITS\s*>/i;
const EDITS_EMPTY = /<\s*EDITS\s*\/\s*>/i;
const EDITS_CLOSE = /<\s*\/\s*EDITS\s*>/i;
const EDIT_OPEN_ALL = /<\s*edit\s*>/gi;
const EDIT_ONE = /<\s*edit\s*>([\s\S]*?)<\s*\/\s*edit\s*>/gi;
const EDIT_FIND = /<\s*find\s*>([\s\S]*?)<\s*\/\s*find\s*>/i;
const EDIT_PUT = /<\s*put\s*>([\s\S]*?)<\s*\/\s*put\s*>|<\s*put\s*\/\s*>/i;
// The most edit lines carried to the Log. A model that sends a hundred broken
// edits has one problem, and the first few say what it is.
const EDITS_SAID_MAX = 12;
// A line break straight after an opening tag or straight before a closing
// one is how a model lays a tag out on its own lines, so one of each is not
// part of the text.
function editLayout(s) {
    return s.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
}
// A run of the passage, short enough to name in one line of the Log.
function editQuote(s) {
    const one = s.replace(/\s+/g, ' ').trim();
    return '"' + (one.length > 60 ? one.slice(0, 57) + '...' : one) + '"';
}
// Makes the edits in passage. Each edit takes the first place its find
// appears that no edit before it has taken. A find that is not in the
// passage, or only where another edit already is, is not made, and says why.
function makeEdits(passage, edits) {
    const taken = [];
    const failed = [];
    edits.forEach((e, i) => {
        const n = 'edit ' + (i + 1);
        if (e.find == null)
            return failed.push(n + ' had no <find>, so it was not made');
        if (e.put == null)
            return failed.push(n + ' had no <put>, so it was not made');
        if (!e.find)
            return failed.push(n + ' had nothing in its <find>, so it was not made');
        let from = 0;
        let seen = false;
        while (true) {
            const at = passage.indexOf(e.find, from);
            if (at < 0)
                break;
            seen = true;
            const end = at + e.find.length;
            if (!taken.some((t) => at < t.end && end > t.start)) {
                taken.push({ start: at, end: end, put: e.put });
                return;
            }
            from = at + 1;
        }
        failed.push(seen
            ? n + ' overlaps another edit, so it was not made: ' + editQuote(e.find)
            : n + ' looks for words that are not in the passage, so it was not made: ' + editQuote(e.find));
    });
    taken.sort((a, b) => a.start - b.start);
    let out = '';
    let at = 0;
    for (const t of taken) {
        out += passage.slice(at, t.start) + t.put;
        at = t.end;
    }
    out += passage.slice(at);
    return { text: out, report: { sent: edits.length, made: taken.length, failed: failed } };
}
// Reads an answer made of edits and makes them in passage, the text that was
// sent as {{message}}. Null when the answer holds no <EDITS>, so it is read
// as an ordinary answer. cut is set when <EDITS> opened and never closed,
// and why when none of the edits could be made or read.
function readEdits(answer, passage) {
    const raw = stripThinkingFrom(String(answer == null ? '' : answer));
    const none = { sent: 0, made: 0, failed: [] };
    const empty = EDITS_EMPTY.exec(raw);
    const open = EDITS_OPEN.exec(raw);
    if (!open && !empty)
        return null;
    // <EDITS/> on its own is no edits at all.
    if (empty && (!open || empty.index < open.index)) {
        const outside = aroundTags(raw.slice(0, empty.index) + '\n' + raw.slice(empty.index + empty[0].length));
        return { text: passage, outside: outside, report: none };
    }
    const o = open;
    const after = raw.slice(o.index + o[0].length);
    const close = EDITS_CLOSE.exec(after);
    const before = raw.slice(0, o.index);
    if (!close)
        return { text: '', outside: aroundTags(before), report: none, cut: true };
    const body = after.slice(0, close.index);
    let outside = aroundTags(before + '\n' + after.slice(close.index + close[0].length));
    if (outside.length > NOTES_MAX)
        outside = outside.slice(0, NOTES_MAX);
    const list = [];
    for (const m of body.matchAll(EDIT_ONE)) {
        const f = EDIT_FIND.exec(m[1]);
        const p = EDIT_PUT.exec(m[1]);
        list.push({
            find: f ? editLayout(f[1]) : null,
            put: p ? editLayout(p[1] == null ? '' : p[1]) : null,
        });
    }
    // An <edit> opened and never closed is one the model did not finish. It
    // counts as sent, so the Log says it was not made.
    const opened = (body.match(EDIT_OPEN_ALL) || []).length;
    const unfinished = Math.max(0, opened - list.length);
    if (!list.length && !unfinished) {
        if (body.trim())
            return { text: '', outside: outside, report: none, why: 'the model\'s edits could not be read, since there were no <edit> tags between <EDITS> and </EDITS>' };
        return { text: passage, outside: outside, report: none };
    }
    const made = makeEdits(passage, list);
    for (let i = 0; i < unfinished; i++) {
        made.report.sent += 1;
        made.report.failed.push('edit ' + made.report.sent + ' had no closing </edit>, so it was not made');
    }
    made.report.failed = made.report.failed.slice(0, EDITS_SAID_MAX);
    if (!made.report.made)
        return {
            text: '',
            outside: outside,
            report: made.report,
            why: (made.report.sent === 1
                ? 'the model\'s one edit could not be made'
                : 'none of the model\'s ' + made.report.sent + ' edits could be made') +
                ', so nothing was changed. The Log says why',
        };
    return { text: made.text, outside: outside, report: made.report };
}
// What the edits in an answer came to, for the Log. Sent for every answer
// that held edits, so a refine with edits that could not be made says which
// and why, even when the rest were saved.
function tellEdits(userId, v) {
    if (v && v.named)
        tell(userId, { type: 'name_put_back', put: v.named.put, from: v.named.from });
    if (!v || !v.edits)
        return;
    tell(userId, { type: 'edits_made', sent: v.edits.sent, made: v.edits.made, failed: v.edits.failed.slice() });
}
// Whether a block that is sent holds {{edits_format}}, in any prompt that can
// be sent. With Answer with edits on, the answer is then held to <EDITS> tags.
function promptAsksForEdits() {
    if (!answerEdits)
        return false;
    for (const b of everyBlock())
        if (b && b.on !== false && EDITS_MACRO_RE.test(String(b.text || '')))
            return true;
    return false;
}
// Your own messages get their own prompt. Refining what a character wrote and
// refining what you wrote are different jobs: one is polishing somebody else's
// prose, the other is tidying your own without turning it into the narrator's.
// One prompt doing both ends up hedged enough to do neither well.
//
// Empty means you have not written one, and the reply prompt is used instead.
let userBlocks = [];
// The blocks as they will actually be sent. There is one prompt and the panel
// owns it: a copy kept here to fall back on was a second prompt nobody could
// see, and it had already drifted four blocks and an opening paragraph away
// from the one on the screen. A refine that ran on it would have said it used
// your prompt and used something else, including without the block that keeps
// markup out of the model's reach.
//
// Empty until the settings arrive, which is a window rather than a state: the
// refine is refused for that moment and says so, and the next one runs.
function activeBlocks(isUser) {
    if (isUser && Array.isArray(userBlocks) && userBlocks.length)
        return userBlocks.slice();
    return Array.isArray(blocks) ? blocks.slice() : [];
}
// The presets picked for one refine, held while that refine runs.
const pickedNow = new Set();
// Every block in any prompt that can be sent: both lists, the passes, and a
// preset picked for a refine that is running.
function everyBlock() {
    return activeBlocks(false).concat(activeBlocks(true), manyPasses ? passList.concat(passListYours).flatMap((p) => p.blocks || []) : [], Array.from(pickedNow).flatMap((p) => p.blocks || []));
}
// Whether the prompt shows the model the thing it is meant to rewrite. Asked
// before any model is called, so a prompt that could not possibly work is
// refused rather than paid for.
function promptHasTurn(isUser) {
    return promptWants(TURN_MACRO, isUser);
}
// Whether any prompt that can be sent asks for the answer between the tags.
// A prompt of your own that never mentions them is not held to them.
const OUT_ASK = new RegExp('<\\s*' + OUT_TAG + '\\b', 'i');
function promptAsksForTags() {
    for (const b of everyBlock())
        if (b && b.on !== false && OUT_ASK.test(String(b.text || '')))
            return true;
    return false;
}
// Whether a prompt takes what the checks found.
function wantsFound(isUser, use) {
    return promptWants(CHECKS_FOUND_MACRO, isUser, use);
}
// Whether any block that is actually being sent asks for this. What a block
// that is switched off wants is nothing, since it is not sent.
//
// Read before the reads themselves. The lorebook, the memory and the card each
// cost a call to the host, and a block switched off was still paying for one:
// switching the memory block off left every refine retrieving the chat's memory
// and throwing it away. A macro nobody is going to see is a call nobody has to
// make.
function promptWants(macro, isUser, use) {
    // use is every block that is going to be sent, which in a chain of passes is
    // all of their lists together. The scene is built once before the first pass
    // runs, so a macro only the third pass asks for still has to be gathered.
    for (const b of use && use.length ? use : activeBlocks(isUser)) {
        if (!b || b.on === false)
            continue;
        if (String(b.text || '').indexOf(macro) >= 0)
            return true;
    }
    return false;
}
// ---- protecting what is not prose ----
// A rewrite is far more destructive than a word swap. Ask a model to improve a
// paragraph and it will happily drop a <font color> tag, reflow a code block,
// or decide an image link was a typo. None of that is prose and none of it is
// the model's to touch.
//
// So it never sees it. Each run of markup is lifted out and replaced with a
// short token, the model is told the tokens must come back untouched, and the
// real text is put back afterward. What makes this worth having rather than
// hopeful is the last step: if a token did not come back, the rewrite is
// dropped. Asking a model to preserve something and checking that it did are
// different things, and only the second one is a guarantee.
let protectOn = true;
let protectThinking = true;
// Hiding <i> and <b> as well. Off, because a sentence with holes in it is
// harder to rewrite well than one with a couple of tags the model can read
// around, and the prompt already tells it to leave them alone.
let protectInline = false;
// Short, ASCII, and shaped like nothing in prose, so a model treats it as an
// opaque handle rather than as something to correct. Numbered rather than
// hashed: a reader looking at the preview should be able to count them.
const TOKEN = (n) => '[[AR' + n + ']]';
const TOKEN_ANY = /\[\[AR(\d+)\]\]/g;
// A token and nothing else. The rules below run one after another over text
// that already has tokens in it, and one of them is for wiki-style brackets,
// which is the exact shape of a token. So the shield ate its own work: a reply
// with a single piece of inline code came out with that code hidden as [[AR1]],
// the bracket rule then hid [[AR1]] as [[AR2]], and a model that copied every
// token back perfectly still had the refine turned down for dropping one piece
// of formatting. Every model, every time, on any reply carrying code, a link,
// an image or a comment.
const TOKEN_ONLY = /^\[\[AR\d+\]\]$/;
// Two kinds of markup, and they need opposite treatment.
//
// Anything opaque comes out: code, images, links, comments, and any tag
// carrying attributes, because a color or an href is exactly what a rewrite
// mangles and none of it is prose.
//
// Bare inline formatting stays in. <i>, <b> and the rest wrap words mid
// sentence, and replacing them with tokens leaves the model reading a sentence
// with holes in it. It reads around them instead, and the prompt tells it to
// leave them alone. Hiding those was making the rewrite worse to protect
// something the model was never likely to break.
const INLINE_OK = /^<\/?(?:i|b|em|strong|u|s|small|sub|sup|mark|q|code)>$/i;
// Color markup that another extension draws as color and Lumiverse shows as
// text: [color=#hex] and [/color], and an escaped font or span tag that sets a
// color, with either closing tag. Each one is a single piece of formatting.
const COLOR_MARK_SOURCE = '(?:\\[color\\s*=\\s*["\']?#[0-9a-f]{3}(?:[0-9a-f]{3})?["\']?\\]|\\[\\/color\\]' +
    '|&lt;(?:font\\b(?:(?!&gt;)[^<>\\n])*?\\bcolor(?:(?!&gt;)[^<>\\n])*|span\\b(?:(?!&gt;)[^<>\\n])*?\\bstyle\\s*=(?:(?!&gt;)[^<>\\n])*?\\bcolor\\s*:(?:(?!&gt;)[^<>\\n])*)&gt;' +
    '|&lt;\\/(?:font|span)\\s*&gt;)';
const COLOR_MARK = new RegExp('^' + COLOR_MARK_SOURCE, 'i');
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
const TRACKER_LABELS = 'location|place|time|date|day|weather|season|mood|emotions?|feelings?|outfit|clothing|wearing|inventory|status|trust|relationship|arousal|position|thoughts?|goals?|objective|quest|condition|injur(?:y|ies)|scene|notes?|present|appearance|tracker';
// Tracker lines, the same shapes Auto Foley leaves out when it reads a reply
// aloud. Each is printed to a fixed shape, so a rewrite has nothing to do
// with it.
const TRACKER_SHAPES = [
    // A tag named for a tracker, with what is in it, such as <mood>wary</mood>.
    /<(mood|status|stats|tracker|info|hud|location|time|weather|thoughts?)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    // A tracker label and a colon, such as "Mood: Tense" or "**Location:** the mill".
    new RegExp("^[ \\t]*(?:[-*\u2022][ \\t]*)?[*_`]{0,2}\\p{Extended_Pictographic}?[ \\t]*[*_]{0,2}(?:[\\p{L}'\u2019]{1,20} )?(?:[\\p{L}'\u2019]{1,20} )?(?:" + TRACKER_LABELS + ")[*_]{0,2}[ \\t]*:.*$", "gimu"),
    // A short label and a colon, then a value with a number in it, such as "HP: 20/40".
    /^[ \t]*[-*\u2022`]?[ \t]*[\p{L}][\p{L} ]{0,24}:[ \t]*[^"\u201c\u201d\u00ab\u00bb\n]*\d[^"\u201c\u201d\u00ab\u00bb\n]*$/gmu,
    // The same with its label in bold, such as "**HP:** 20/40". The value starts
    // with the number and is no sentence.
    /^[ \t]*(?:[-*\u2022][ \t]*)?[*_]{2,3}[\p{L}][\p{L} ]{0,24}(?::[*_]{2,3}|[*_]{2,3}:)[ \t]*[+-]?\d(?:[^"\u201c\u201d\u00ab\u00bb\n.!?]|\.\d)*$/gmu,
    // A line that starts with an emoji, such as a location or mood marker.
    /^[ \t]*\p{Extended_Pictographic}.*$/gmu,
    // Short fields split by a pipe, such as "Day 3 | Evening".
    /^[ \t]*[^|\n.!?"\u201c\u201d]{1,30}\|[^\n.!?"\u201c\u201d]{0,160}$/gm,
    // A line of data split by pipes that starts with one word with no spaces,
    // such as @set|room.light|dim.
    /^[ \t]*[^\s|"\u201c\u201d]{1,40}\|[^\n"\u201c\u201d]{0,200}$/gm,
    // A line with box-drawing characters, such as ║ HP: 20/40 ║.
    /^.*[\u2500-\u257f].*[\u2500-\u257f].*$/gm,
    // A bar drawn with block characters, such as ▓▓▓░░.
    /^.*[\u2588\u2593\u2592\u2591\u25a0\u25a1]{3,}.*$/gm,
    // A line that is only data in braces or square brackets.
    /^[ \t]*[{\[].*[}\]][ \t]*$/gm,
    // Data in braces wrapped in a tag, such as <state>{"door": "shut"}</state>.
    /^[ \t]*<[a-zA-Z][^<>\n]*>[ \t]*\{.*\}[ \t]*<\/[a-zA-Z][^<>\n]*>[ \t]*$/gm,
    // A change to a stat on a line of its own, such as (Affection +2).
    /^[ \t]*[(\[][^()[\]\n]{1,40}[+\-\u2212]\d+[^()[\]\n]{0,20}[)\]][ \t]*$/gm,
];
// ---- end of tracker shapes ----
// Shapes that hold story text, such as a letter in a code block, a table or
// a tracker line. The refine and word swaps leave them alone, but Fresh names
// changes a name in them, so the same person has one name all through a
// reply. See STORY_SHAPES.
const CODE_FENCE = /```[\s\S]*?```/g;
const CODE_TILDE = /~~~[\s\S]*?~~~/g;
const CODE_INLINE = /`[^`\n]+`/g;
const WIKI_BRACKETS = /\[\[[^\]\n]{1,120}\]\]/g;
const TRACKER_BRACKET = /【[^】\n]{0,200}】/g;
const SPOILER_BAR = /\|\|[^|\n]{1,200}\|\|/g;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/gm;
// A comment that was never closed, at the end of a reply that stopped inside
// it. It counts only with something before it, so one at the start never hides
// the story after it.
const OPEN_COMMENT = /<!--(?<=\S\s*<!--)(?:(?!-->)[\s\S])*$/g;
// A code block that was never closed, at the end of a reply that stopped inside
// it, such as a tracker written as JSON. It counts only on a line of its own
// with something before it. With an empty line in it the words after that line
// may be story, so it counts then only when its opening line names a kind of
// data. The last part looks back for an even number of ``` before it, so the
// closing ``` of a finished block is not taken for an opening one. The same
// rule as Auto Foley's closeOpenFence.
const OPEN_FENCE = /```(?=(?:(?!```)[\s\S])*$)(?=(?:json[c5]?|ya?ml|xml|html?|toml|ini|csv|css|js|ts)[ \t]*\r?\n|[\w+-]*[ \t]*(?=\r?\n)(?:(?!\n[ \t]*\r?\n)[\s\S])*$)(?<=\S[ \t]*\r?\n\s*```)(?<=^(?:(?:(?!```)[\s\S])*```(?:(?!```)[\s\S])*```)*(?:(?!```)[\s\S])*```)[\s\S]*$/g;
// A tag the reply stopped in the middle of writing, such as <beacon kind="lo,
// at the very end. With no > it is not a tag to any other rule here, and its
// letters would be sent as words. A lone letter counts only at the start of a
// line or in a closing tag, so "x <y" stays. The same rule as Auto Foley's
// withoutHalfTag.
const HALF_TAG = /<(?:\/(?:[a-zA-Z][\w:-]*\s*)?|!-?|(?:[a-zA-Z][\w-]+(?:[ \t]?:[ \t]?[\w-]*)?|(?<=\n<)[a-zA-Z])(?:\s+(?:[\w:-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*')\s*)*(?:[\w:-]+\s*(?:=\s*(?:"[^"<>]*|'[^'<>]*)?)?|\/)?)?)$/g;
const GUARDED = [
    new RegExp(COLOR_MARK_SOURCE, 'gi'), // color markup, before the entity rule below takes &lt; apart
    CODE_FENCE, // fenced code
    CODE_TILDE, // the other fence some cards use
    OPEN_FENCE, // a code block left open at the end
    // Braces are on purpose left alone. A macro in a reply is already safe,
    // because ours are filled in after the host's pass, so it reaches the model
    // as the characters somebody typed. Hiding it as well would take a visible
    // thing out of the prose for no gain, and anyone who wants it hidden can add
    // the pattern themselves.
    CODE_INLINE, // inline code
    /!\[[^\]]*\]\([^)]*\)/g, // an image
    /\[[^\]]*\]\([^)\s]+\)/g, // a link, target and all
    /<!--[\s\S]*?-->/g, // a comment
    OPEN_COMMENT, // one left open at the end
    WIKI_BRACKETS, // wiki-style brackets
    TRACKER_BRACKET, // the bracket a lot of trackers use
    SPOILER_BAR, // a spoiler bar
    TABLE_ROW, // a table row, which is a grid and not prose
    /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, // a divider line, such as --- above a tracker or * * * between scenes
    /&[a-zA-Z]{2,10};|&#\d{1,5};/g, // an HTML entity, which models like to "fix"
    /\bhttps?:\/\/[^\s<>"')\]]+/g, // a bare URL
    ...TRACKER_SHAPES,
    /<\/?[a-zA-Z][^<>]*>/g, // every other tag, checked below
    HALF_TAG, // one the reply stopped inside
];
const STORY_SHAPES = [CODE_FENCE, CODE_TILDE, OPEN_FENCE, CODE_INLINE, WIKI_BRACKETS, TRACKER_BRACKET, SPOILER_BAR, TABLE_ROW, ...TRACKER_SHAPES];
// Blocks that belong to another extension, hidden whole with what is inside
// them, whether or not the switch for the rest is on.
//
// An extension can ask the model to write data into the reply, inside a tag
// whose name it made up. Lumiverse hides the block on screen and hands it to
// that extension, which acts on it. The rule above for a single tag would hide
// the two tags and leave the words between them to the rewrite, and a changed
// block is a new one to the extension that reads it, so it would act on it
// again.
//
// Where blocks that belong to another extension or a preset's tracker stand,
// as start and end pairs, first to last.
//
// HTML has no element names with a hyphen or a colon in them, so a name with
// one is somebody's own: <note-card id="4">{"text": "..."}</note-card>, or a
// tracker that comes as a run of blocks named like <ledger:room>. Spaces
// around the colon, as in <ledger: room>, are part of the name.
//
// A name with a colon can also set how a line is drawn, a color and then a
// tone: <copper:low>"Stay here."</copper:low>. That is story text with a tag
// around it, so it is not one of these blocks. It is told apart by:
// - a closer that names only the first part, </copper>, or
// - words that are a quotation from end to end. Without a closer, words that
//   start with one.
// A tracker can hold a quotation too. So where another block with the same
// first part stands on lines of its own and is not a quotation, all of them
// are data.
//
// A block left open runs to the end of the reply. A tracker comes last, and a
// reply that stopped part-way through one leaves its last block with no closer.
//
// Auto Refine and Auto Foley use the same code, so a fix goes into both.
const OTHERS_TAG = /<[a-zA-Z]\w*(?:-|[ \t\u2800]{0,3}:[ \t\u2800]{0,3})\w/;
const QUOTE_START = /^["\u201c\u201d\u201e\u00ab\u00bb\u300c\u300e\u2018\u2039\u2014\u2015]/;
const QUOTE_END = /["\u201c\u201d\u00ab\u00bb\u300d\u300f\u2019\u203a][.,!?\u2026]*$/;
function othersIn(text) {
    if (!OTHERS_TAG.test(text))
        return [];
    const tags = [];
    const rule = /<(\/?)([a-zA-Z]\w*(?:(?:-|[ \t\u2800]{0,3}:[ \t\u2800]{0,3})\w+)*)(?!\w)([^<>]{0,2000})>/g;
    for (let m = rule.exec(text); m; m = rule.exec(text)) {
        const name = m[2].replace(/[ \t\u2800]/g, '').toLowerCase();
        const colon = name.indexOf(':');
        const end = m.index + m[0].length;
        tags.push({
            at: m.index,
            end: end,
            name: name,
            base: colon > 0 && m[3].indexOf('=') < 0 ? name.slice(0, colon) : '',
            close: !!m[1],
            own: /[-:]/.test(name),
            alone: !m[1] && /\/\s*$/.test(m[3]),
            line: m[1] ? /^[ \t]*(?:\r?\n|$)/.test(text.slice(end, end + 40)) : /(?:^|\n)[ \t]*$/.test(text.slice(Math.max(0, m.index - 40), m.index)),
        });
    }
    // For each tag, the next closer with its whole name, and the next tag of
    // any kind that is its first part or starts with it.
    const shut = [];
    const kin = [];
    const nextShut = new Map();
    const nextKin = new Map();
    for (let i = tags.length - 1; i >= 0; i--) {
        const t = tags[i];
        const first = t.name.split(':')[0];
        shut[i] = nextShut.has(t.name) ? nextShut.get(t.name) : -1;
        kin[i] = nextKin.has(first) ? nextKin.get(first) : -1;
        if (t.close)
            nextShut.set(t.name, i);
        nextKin.set(first, i);
    }
    const words = (from, to) => text.slice(from, to).replace(/<[^<>]*>|[*_~\u2800]/g, '').trim();
    // Openers of a plain name still open, such as <ledger> around <ledger:room>.
    const open = new Map();
    const speech = tags.map(() => false);
    const quoted = tags.map(() => false);
    const data = new Set();
    tags.forEach((t, i) => {
        if (!t.own && !t.alone)
            open.set(t.name, Math.max(0, (open.get(t.name) || 0) + (t.close ? -1 : 1)));
        if (!t.base || t.close || t.alone)
            return;
        const k = kin[i];
        const near = k >= 0 ? tags[k] : null;
        if (near && near.close && near.name === t.base && !open.get(t.base))
            speech[i] = true;
        else if (near && near.close && near.name === t.name) {
            const said = words(t.end, near.at);
            quoted[i] = QUOTE_START.test(said) && (QUOTE_END.test(said) || /^[\u2014\u2015]/.test(said));
            if (!quoted[i] && t.line && near.line)
                data.add(t.base);
        }
        else if (shut[i] < 0)
            quoted[i] = QUOTE_START.test(words(t.end, t.end + 60));
        else
            data.add(t.base);
    });
    const out = [];
    let past = 0;
    for (let i = 0; i < tags.length; i++) {
        const t = tags[i];
        if (!t.own || t.close || t.at < past || speech[i] || (quoted[i] && !data.has(t.base)))
            continue;
        past = t.alone ? t.end : shut[i] >= 0 ? tags[shut[i]].end : text.length;
        out.push([t.at, past]);
    }
    return out;
}
function replaceOthers(text, put) {
    let out = '';
    let at = 0;
    for (const [from, to] of othersIn(text)) {
        out += text.slice(at, from) + put(text.slice(from, to));
        at = to;
    }
    return out + text.slice(at);
}
// An element with nothing inside it, such as <span id="a4"></span>: an anchor
// another extension keeps its place by. Hidden as one piece, so its two tags
// stay together and on their own line.
const EMPTY_ELEMENT = /<([a-zA-Z][\w:-]*)\b[^<>]{0,2000}>[ \t]*<\/\1\s*>/g;
// Extra patterns the reader wrote, and patterns that keep a region visible even
// when one of the above matched it.
//
// Added to the built-in list instead of replacing it. Replacing is how somebody
// ends up with one pattern of their own and none of the defaults, and finds out
// when a rewrite eats a code block. What is missing here is almost always one
// more shape, not a different set.
let shieldAdd = [];
let shieldKeep = [];
// Compiled here so a bad pattern is caught once, at the moment it is saved,
// instead of throwing on every refine. Anything that matches the empty string
// is dropped: it would match at every position and turn the message into
// tokens.
// One line of a pattern box as a pattern. Written as /pattern/flags, the way
// many apps write them, it takes those flags, plus g. A leading (?i), (?m) or (?s) is read as that flag. Unicode
// classes such as \p{L} need u, so u is added where the pattern allows it;
// a pattern with an escape u refuses, such as \:, is read without it.
function readPattern(src, flags) {
    let body = src;
    let use = flags;
    const slash = /^\/([\s\S]+)\/([a-z]*)$/.exec(src);
    if (slash) {
        if (!/^[dgimsuy]*$/.test(slash[2]))
            throw new Error('unknown flag in /' + slash[2]);
        body = slash[1];
        use = slash[2].indexOf('g') < 0 ? slash[2] + 'g' : slash[2];
    }
    const inline = /^\(\?([a-z]+)\)/.exec(body);
    if (inline) {
        if (!/^[ims]+$/.test(inline[1]))
            throw new Error('(?' + inline[1] + ') is not a flag this can read');
        body = body.slice(inline[0].length);
        for (const f of inline[1])
            if (use.indexOf(f) < 0)
                use += f;
    }
    if (use.indexOf('u') < 0) {
        try {
            return new RegExp(body, use + 'u');
        }
        catch (_) { }
    }
    return new RegExp(body, use);
}
// Whether a pattern repeats a group that repeats something inside it, such as
// (a+)+ or (\w*\s?)*. On text that almost matches, that shape tries every way
// of splitting the text between the two repeats. Bun gives up on such a match
// after about a second, with no match, so the pattern does nothing and the
// backend, which serves every account on the server, stops for that second on
// every message it reads. The shape is refused when it is saved.
function repeatsARepeat(src) {
    // A count such as {2} repeats a set number of times, so only an open one,
    // such as {2,}, counts as a repeat.
    const repeatAt = (i) => {
        const c = src[i];
        if (c === '+' || c === '*')
            return true;
        if (c !== '{')
            return false;
        const close = src.indexOf('}', i);
        return close > i && src.slice(i, close).indexOf(',') >= 0;
    };
    const open = [];
    let inClass = false;
    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (c === '\\') {
            i++;
            continue;
        }
        if (inClass) {
            if (c === ']')
                inClass = false;
            continue;
        }
        if (c === '[')
            inClass = true;
        else if (c === '(')
            open.push(false);
        else if (c === ')') {
            const inner = open.pop();
            if (inner && repeatAt(i + 1))
                return true;
            if (inner && open.length)
                open[open.length - 1] = true;
        }
        else if (repeatAt(i) && open.length && src[i - 1] !== '(')
            open[open.length - 1] = true;
    }
    return false;
}
// flags is 'gi' unless a caller needs more, such as 'm' so that ^ and $ match
// at each line.
function makePatterns(raw, cap, flags = 'gi') {
    const list = [];
    const bad = [];
    for (const line of String(raw == null ? '' : raw).split(/\n/)) {
        const src = line.trim();
        if (!src)
            continue;
        if (list.length >= cap)
            break;
        if (src.length > 400) {
            bad.push(src + ' (too long)');
            continue;
        }
        if (repeatsARepeat(src)) {
            bad.push(src + ' (a repeat inside a repeat, which can stop Auto Refine for a second on each message)');
            continue;
        }
        let re;
        try {
            re = readPattern(src, flags);
        }
        catch (e) {
            bad.push(src + ' (' + ((e && e.message) || 'not a pattern') + ')');
            continue;
        }
        try {
            re.lastIndex = 0;
            const hit = re.exec('');
            if (hit && hit[0] === '') {
                bad.push(src + ' (matches nothing, so it would match everywhere)');
                continue;
            }
        }
        catch (_) { }
        re.lastIndex = 0;
        list.push(re);
    }
    return { list: list, bad: bad };
}
// Whether a match is one the reader asked to keep visible. An exclude pattern
// wins over every include, which is what makes it useful: the built-in tag rule
// is broad on purpose, and this is how somebody narrows it without losing it.
function keptVisible(hit) {
    for (const re of shieldKeep) {
        try {
            re.lastIndex = 0;
            if (re.test(hit))
                return true;
        }
        catch (_) { }
    }
    return false;
}
function shield(text) {
    const others = extraBlocks();
    // null stands for othersIn, which is not a pattern.
    if (OTHERS_TAG.test(String(text)))
        others.push(null);
    if (!protectOn && !others.length)
        return { text: text, parts: [] };
    const parts = [];
    const left = [];
    let out = text;
    // Another extension's blocks first, so no other rule takes a piece out of
    // one. Then the reader's own: a pattern written for a particular card is more
    // specific than the general rules, and whichever matches first owns the
    // region, so specific before general is the order that does what was meant.
    const rules = protectOn ? others.concat(shieldAdd, [EMPTY_ELEMENT], GUARDED) : others;
    let blocks = 0;
    rules.forEach((rule, at) => {
        const hide = (hit) => {
            // Never a token this function put there a moment ago.
            if (TOKEN_ONLY.test(hit))
                return hit;
            // Bare inline formatting is left where it is, unless the reader asked
            // for it to be hidden too.
            if (!protectInline && INLINE_OK.test(hit))
                return hit;
            if (keptVisible(hit))
                return hit;
            // A cap, so a message that is mostly markup does not turn into a wall of
            // tokens the model cannot read around.
            if (parts.length >= 60) {
                left.push(hit);
                return hit;
            }
            parts.push(hit);
            return TOKEN(parts.length);
        };
        out = rule ? out.replace(rule, (hit) => hide(hit)) : replaceOthers(out, hide);
        if (at < others.length)
            blocks = parts.length;
    });
    return { text: out, parts: parts, left: left, blocks: blocks };
}
// A line with nothing on it but stand-ins, tags with no attributes and
// comments, or an empty one. The lines of a tracker look like this once it is
// hidden.
const BARE_LINE = /^\s*(?:(?:\[\[AR\d+\]\]|<\/?[a-zA-Z][\w:-]*\s*>|<!--(?:(?!-->).)*-->)\s*)*$/;
// The reply as the model is given it. Blocks that are always hidden, such as a
// tracker, are not sent at all when they stand on lines of their own at the
// start or the end: there is nothing in them to rewrite, and a model that
// leaves their stand-ins out would have the whole rewrite turned down. The
// same goes for an element with nothing in it, such as a cue an extension has
// the model end a reply with. start and end go back around the rewrite as they
// were.
function shieldReply(text) {
    const all = shield(text);
    const lines = all.text.split('\n');
    let from = 0;
    let to = lines.length;
    while (to > 0 && BARE_LINE.test(lines[to - 1]))
        to--;
    while (from < to && BARE_LINE.test(lines[from]))
        from++;
    const hasBlock = (part) => {
        const at = (part.join('\n').match(TOKEN_ANY) || []).map((t) => Number(t.slice(4, -2)));
        if (at.some((n) => n <= (all.blocks || 0)))
            return true;
        return at.length > 0 && part.join('').indexOf('<') < 0 && at.every((n) => all.parts[n - 1].replace(EMPTY_ELEMENT, '') === '');
    };
    if (!to || !hasBlock(lines.slice(0, from)))
        from = 0;
    if (!to || !hasBlock(lines.slice(to)))
        to = lines.length;
    return {
        ...all,
        text: lines.slice(from, to).join('\n'),
        start: lines.slice(0, from).map((l) => l + '\n').join(''),
        end: lines.slice(to).map((l) => '\n' + l).join(''),
    };
}
// Why a rewrite that lost some of what was hidden is not saved, and what to
// change. blocks is how many of the lost pieces stay hidden with Hide markup
// from the model off, where that switch does not help. told is false when the
// model was never sent the note that asks it to keep the stand-ins.
function whyDropped(dropped, blocks, told) {
    const markup = dropped - blocks;
    const what = [
        markup ? markup + (markup === 1 ? ' piece' : ' pieces') + ' of formatting, such as color tags' : '',
        blocks ? blocks + (blocks === 1 ? ' hidden block' : ' hidden blocks') + ', such as a tracker' : '',
    ].filter(Boolean);
    const off = 'turn off Hide markup from the model at the top of the Guardrails tab';
    return ('the rewrite dropped ' +
        what.join(', and ') +
        (told
            ? ''
            : '. The model was not told to keep ' +
                (dropped === 1 ? 'it' : 'them') +
                ', since ' +
                (protectNote === ''
                    ? 'What the model is told about the stand-ins is empty. Use the built-in text on the Guardrails tab'
                    : 'no block in the prompt has {{protect_notes}}. Add it to a block')) +
        (!blocks ? (told ? '. To save rewrites like this anyway, ' + off : ', or ' + off + ' to save rewrites like this anyway') : ''));
}
// How many of the pieces left in the text past the cap a rewrite no longer
// holds. The same tag can also be hidden earlier in the reply, so each piece
// is counted in the whole reply before and after. A piece can hold a token
// for a part hidden before it, so it is compared with that part put back.
function leftLost(text, from, left, parts) {
    if (!left || !left.length)
        return 0;
    const seen = new Set();
    const count = (where, piece) => where.split(piece).length - 1;
    let lost = 0;
    for (const raw of left) {
        const piece = unshield(raw, parts).text;
        if (!piece || seen.has(piece))
            continue;
        seen.add(piece);
        lost += Math.max(0, count(from, piece) - count(text, piece));
    }
    return lost;
}
// Puts the real text back, and says which tokens never came home. A missing one
// means the model deleted or rewrote something it was told to leave alone, and
// that rewrite is not safe to save.
function unshield(text, parts) {
    if (!parts.length)
        return { text: text, lost: [] };
    const seen = new Set();
    let out = text;
    // Round after round, not one pass. A rule can match a region that already has
    // a token in it, a table row being the everyday case, which puts that token
    // inside the part rather than in the text. One pass would put the region back
    // with [[AR1]] still sitting in it as visible characters, and then report the
    // piece it just restored as missing. A part can only ever hold a token
    // numbered below its own, since that token was put there first, so this walks
    // down and stops.
    for (let round = 0; round <= parts.length; round++) {
        let moved = false;
        out = out.replace(TOKEN_ANY, (whole, n) => {
            const at = Number(n);
            if (!(at >= 1 && at <= parts.length))
                return whole;
            seen.add(at);
            moved = true;
            return parts[at - 1];
        });
        if (!moved)
            break;
    }
    const lost = [];
    for (let i = 1; i <= parts.length; i++)
        if (!seen.has(i))
            lost.push(i);
    return { text: out, lost: lost };
}
// What {{protect_notes}} puts in by default. The panel holds the same text and
// the reader can change it, under protectNote.
const SHIELD_NOTE = 'Parts of this passage have been replaced with tokens shaped like [[AR1]], ' +
    '[[AR2]] and so on. Each stands in for formatting that has to survive the ' +
    'edit exactly as it is. Copy every one into your answer unchanged and in the ' +
    'same place. Do not change, split, translate or remove any of them.';
// The model's own working, which is not prose and is not the reader's writing.
// It is cut off before the refine and put back afterward, so a rewrite can
// never edit what a model worked out in a place nobody would check.
const THINK_TAGS = [
    'think',
    'thinking',
    'thought',
    'thoughts',
    'reasoning',
    'reflection',
    'scratchpad',
    'analysis',
];
// The channel names that carry working rather than the reply, for the formats
// that name a channel after the opener instead of naming the tag. "final" is
// absent on purpose: that channel is the reply, and a pattern reaching it would
// delete the answer rather than the working in front of it.
const THINK_CHANNELS = 'analysis|commentary|thinking|thought|reasoning';
// What a turn marker names after itself, and what a channel marker does. Only
// these are eaten with the marker: a bare marker followed straight by the reply
// would otherwise take the first word of it, which is the reader's writing.
// The stand-in left where a marker was, so the tidy can act on those places
// and nowhere else. Stripped from the input first, so it can only ever mean
// this.
const HOLE = '\u0000';
const TURN_ROLES = 'system|user|assistant|model|tool|developer|human';
const CHANNEL_NAMES = THINK_CHANNELS + '|final';
// Harmony closes a channel at the next control token rather than by name, so a
// block ends at whichever of these comes first.
const HARMONY_END = '<\\|(?:end|return|start|call)\\|>';
// The markers a local backend can leave around the reply: the ones that open a
// turn, and the ones that introduce the answer once the working is over. A
// reasoning block behind one of these is still the first thing in the message,
// so they are allowed both in front of a wrapper and after it. They go into the
// head and are put back untouched, never sent to be rewritten.
const LEAD_MARKS = [
    '<\\|turn\\|?>(?:[ \\t]*(?:' + TURN_ROLES + '))?', // Gemma 4
    '<start_of_turn>(?:[ \\t]*(?:' + TURN_ROLES + '))?', // Gemma 2 and 3
    '<\\|im_start\\|>(?:[ \\t]*(?:' + TURN_ROLES + '))?', // ChatML
    '<\\|start\\|>(?:[ \\t]*(?:' + TURN_ROLES + '))?', // Harmony
    '<\\|channel\\|>[ \\t]*\\w+[ \\t]*<\\|message\\|>', // Harmony, the header on the reply
    '<\\|channel>[ \\t]*\\w*[ \\t]*<channel\\|>', // Gemma 4, an empty thought channel
    '<\\|start_header_id\\|>[\\s\\S]*?<\\|end_header_id\\|>', // Llama 3
    '<\\|START_RESPONSE\\|>', // Cohere
    '<\\|START_OF_TURN_TOKEN\\|>',
    '<\\|CHATBOT_TOKEN\\|>',
    // The ones a local model's template can leave in front of the reply: the
    // assistant's turn in Phi-3 and Zephyr style, Phi-4's separator, and the
    // start of the answer in the begin and end of thought format.
    '<\\|assistant\\|>',
    '<\\|im_sep\\|>',
    '<\\|begin_of_solution\\|>',
].join('|');
const LEAD = '(?:\\s|' + LEAD_MARKS + ')*';
const LEAD_RE = new RegExp('^' + LEAD, 'i');
// The markers that close a turn. They sit after the reply, they belong to the
// backend rather than to the reader, and a refiner handed one either drops it
// or rewords it, so they come off with the tail and go back on after.
const END_MARK = '(?:<turn\\|>|<end_of_turn>|<\\|(?:end|return|call|eot_id|im_end|endoftext|END_RESPONSE|end_of_solution)\\|>)';
const TAIL_RE = new RegExp('(?:\\s*' + END_MARK + ')+\\s*$', 'i');
// Names the reader added, because no built-in list can cover every model. A
// name here is not cosmetic: a reasoning block this fails to recognize is
// handed to the refiner as prose, rewritten, and saved into the chat in place
// of the reply. Getting it wrong loses somebody's writing rather than just
// missing a check.
let extraThinkTags = [];
function thinkNames() {
    return THINK_TAGS.concat(extraThinkTags);
}
// Anything that would change what the pattern means is dropped rather than
// escaped, since a tag name is letters, digits, underscores and hyphens and
// nothing else. A reader pasting "<think>" gets the name out of it.
// The names typed under Extra thinking tag names: one a line, or several on
// a line with commas between. A name starts with a letter and holds letters,
// digits, _, - or :, at most 40 characters. Brackets and pipes typed around
// a name are taken off, and so is a space inside one. Every name is kept, so a
// tracker at the end of a long list still counts. A built-in name is not
// repeated. The same in Auto Retry, Auto Refine and Auto Foley.
function thinkTagList(raw) {
    const out = [];
    for (const part of String(raw == null ? '' : raw).split(/[\n,]/)) {
        const name = part.trim().replace(/^[<[|/\s]+|[>\]|\s]+$/g, '').replace(/\s+/g, '').toLowerCase();
        if (!/^[a-z][a-z0-9_:-]{0,39}$/.test(name))
            continue;
        if (THINK_TAGS.indexOf(name) >= 0 || out.indexOf(name) >= 0)
            continue;
        out.push(name);
    }
    return out;
}
function setThinkTags(raw) {
    extraThinkTags = thinkTagList(raw);
}
// A block in one of the reader's Extra thinking tag names, wherever it is in
// the reply, hidden whole with what is inside it. A preset can have the model
// write a tracker at the end of every reply, such as <stats>...</stats> with
// tags of its own inside. Its values are not prose, and a rewrite of one
// changes what the tracker says. Hidden as one piece, so a long tracker
// takes one stand-in and not one for each of its tags.
//
// Three more are hidden at the end of a reply, after the story: a block with no
// closing tag, since the reply stopped inside it; a closing tag on its own,
// whose opening tag the model left out; and the model's working written after
// the story. thought and thoughts are left out of that last one, since presets
// use them for what a character thinks.
const LATE_WORKING = THINK_TAGS.filter((n) => n.indexOf('thought') !== 0);
function extraBlocks() {
    const late = (protectThinking ? LATE_WORKING : []).concat(extraThinkTags).join('|');
    const out = [];
    if (extraThinkTags.length) {
        const names = extraThinkTags.join('|');
        out.push(new RegExp('<(' + names + ')(?:\\s[^<>]{0,2000})?>[\\s\\S]*?<\\/\\1\\s*>', 'gi'));
        out.push(new RegExp('<\\/(?:' + names + ')\\s*>\\s*$', 'i'));
    }
    if (late)
        out.push(new RegExp('<(?<=\\S\\s*\\n[ \\t]*<)(' + late + ')(?:\\s[^<>]{0,2000})?>(?:(?![\\s\\S]*<\\/\\1\\s*>)[\\s\\S]*|(?:(?!<\\/\\1\\s*>)[\\s\\S])*<\\/\\1\\s*>\\s*)$', 'i'));
    return out;
}
// Every shape a model wraps its working in, as source strings so one list can
// be anchored for the head split and left loose for the answer strip. Built per
// call from the current names rather than once at load, because the reader can
// add a name at any time.
//
// Each entry is its own pattern rather than one alternation, so a backreference
// inside it counts from its own first group.
//
// `needs` is the cheapest thing that has to be present for the pattern to match
// at all, checked with indexOf before the pattern runs. Every one of these
// walks forward from an opener looking for a closer, so a passage full of
// openers and no closer made each of them scan the whole remainder and find
// nothing. One indexOf makes that case linear.
// The formats whose opener and closer are fixed tokens of their own. `open`
// is kept apart so an opener with nothing closing it can be found too.
const THINK_PAIRS = [
    // Cohere Command A Reasoning.
    { needs: '<|start_thinking|>', open: '<\\|START_THINKING\\|>', close: '<\\|END_THINKING\\|>' },
    // Seed-OSS, whose tag carries a namespace the name list cannot hold.
    { needs: '<seed:think>', open: '<seed:think>', close: '<\\/seed:think>' },
    {
        needs: '<seed:cot_budget_reflect>',
        open: '<seed:cot_budget_reflect>',
        close: '<\\/seed:cot_budget_reflect>',
    },
    // The named pair some builds use instead of a tag name.
    { needs: '<|begin_of_thought|>', open: '<\\|begin_of_thought\\|>', close: '<\\|end_of_thought\\|>' },
    // Kimi, which writes its tags with triangles in place of angle brackets.
    { needs: '\u25c1think\u25b7', open: '\u25c1think\u25b7', close: '\u25c1\\/think\u25b7' },
];
// The thinking start and end saved on the reader's connections, under
// Lumiverse's Reasoning settings. They can be any text, so they are matched as
// written. Set for the account whose work is running, in asAccount.
let boundPairs = [];
function thinkPairs() {
    return THINK_PAIRS.concat(boundPairs);
}
// `word` marks the formats a writer also uses inside a sentence, such as
// <thought> for a character's thought.
function thinkShapes() {
    const alt = thinkNames().join('|');
    return [
        // <think> ... </think>, attributes allowed on the opener.
        { needs: '</', pattern: '<(' + alt + ')(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1\\s*>', word: true },
        // [thinking] ... [/thinking]
        { needs: '[/', pattern: '\\[(' + alt + ')(?:\\s[^\\]]*)?\\][\\s\\S]*?\\[\\/\\1\\s*\\]', word: true },
        // <|think|> ... <|/think|>, and the variants that put the pipe on the
        // other side. Builds disagree about which way it goes, so either closes
        // either.
        { needs: '|>', pattern: '<\\|(?:' + alt + ')\\|?>[\\s\\S]*?<\\|?\\/?(?:' + alt + ')\\|?>' },
        // Gemma 4. The pipe sits inside the opener and outside the closer, and the
        // channel is named after the opener rather than being the tag, so no name
        // in the list above can reach it. Every assistant turn carries one of
        // these, empty when the model is not thinking, so the empty pair matches
        // too.
        {
            needs: '<|channel>',
            pattern: '<\\|channel>[ \\t]*(?:' + THINK_CHANNELS + ')\\b[\\s\\S]*?<channel\\|>',
        },
        // Harmony, which gpt-oss writes. No closer of its own: the block runs to
        // the next control token.
        {
            needs: '<|channel|>',
            pattern: '<\\|channel\\|>[ \\t]*(?:' + THINK_CHANNELS + ')\\b[\\s\\S]*?' + HARMONY_END,
        },
    ].concat(thinkPairs().map((p) => ({ needs: p.needs, pattern: p.open + '[\\s\\S]*?' + p.close })));
}
// A message that opens on one of the fixed-token openers and has no closer
// after it: working that ran to the end.
function openPairRunsOut(text) {
    const low = text.toLowerCase();
    for (const p of thinkPairs()) {
        if (low.indexOf(p.needs) < 0)
            continue;
        const opened = new RegExp('^' + LEAD + p.open, 'i').exec(text);
        if (opened && !new RegExp(p.close, 'i').test(text.slice(opened[0].length)))
            return true;
    }
    return false;
}
// The same for the two channel formats, which thinkShapes only matches
// closed: Gemma 4's <|channel>thought with no <channel|>, and Harmony's
// <|channel|>analysis with no control token after it.
function openChannelRunsOut(text) {
    const gemma = new RegExp('^' + LEAD + '<\\|channel>[ \\t]*(?:' + THINK_CHANNELS + ')\\b', 'i').exec(text);
    if (gemma && !/<channel\|>/i.test(text.slice(gemma[0].length)))
        return true;
    const harmony = new RegExp('^' + LEAD + '<\\|channel\\|>[ \\t]*(?:' + THINK_CHANNELS + ')\\b', 'i').exec(text);
    if (harmony && !new RegExp(HARMONY_END, 'i').test(text.slice(harmony[0].length)))
        return true;
    return false;
}
// Where working whose opener was in the prompt ends: just past the first
// closing tag, when no opening tag stands in front of it. -1 when there is
// none. A preset can start the reply inside the thinking tag, so the text
// opens mid-thought and its first tag is the closer of one it never wrote.
function closerOnlyEnd(text) {
    const alt = thinkNames().join('|');
    let end = -1;
    const close = new RegExp('<\\/(' + alt + ')\\s*>|\\[\\/(' + alt + ')\\s*\\]', 'i').exec(text);
    if (close) {
        const open = new RegExp('<\\|?(?:' + alt + ')(?:\\s[^>]*)?\\|?>|\\[(?:' + alt + ')(?:\\s[^\\]]*)?\\]', 'i');
        // A closer in one of the reader's extra names with no words after it is
        // the end of a tracker whose opener the model left out, at the end of
        // the reply. It ends no working, so the story in front of it stays.
        const name = String(close[1] || close[2] || '').toLowerCase();
        const after = close.index + close[0].length;
        const tracker = extraThinkTags.indexOf(name) >= 0 && !wordsIn(text.slice(after));
        if (!tracker && !open.test(text.slice(0, close.index)))
            end = after;
    }
    // The formats with tokens of their own, and the Prefix and Suffix saved on
    // a connection, work the same way: a local model's chat template can put
    // the opener in the prompt for any of them. The first such closer with no
    // opener of its own in front of it ends the working. A closer with no
    // letter in it, such as *** saved on a connection, is also a scene break,
    // so it does not end anything.
    for (const p of thinkPairs()) {
        if (!/[a-z]/i.test(p.close))
            continue;
        const c = new RegExp(p.close, 'i').exec(text);
        if (!c || new RegExp(p.open, 'i').test(text.slice(0, c.index)))
            continue;
        const at = c.index + c[0].length;
        if (end < 0 || at < end)
            end = at;
    }
    return end;
}
// The same shapes, anchored to the front of a message and allowed to sit
// between the markers that open the turn and the ones that introduce the reply.
function thinkWraps() {
    return thinkShapes().map((s) => new RegExp('^' + LEAD + '(?:' + s.pattern + ')' + LEAD, 'i'));
}
// A thinking tag written as an example is not the end of the thinking. A model
// that quotes the format it was given, in a code block or as a pair of its
// own, writes a closer that the first-closer rule would take as the real one,
// and the rest of its thinking would then be read as the reply. Before the
// thinking is looked for, the "<" and "[" of every such tag are swapped for
// characters no pattern looks for, and swapped back afterward, so the text
// itself never changes. What counts as an example:
// - a tag inside a closed code block or inside backticks
// - a whole pair of tags inside another pair that is still open
// - a whole pair in front of a closer that has no opener, since that closer
//   ends working whose opener was in the prompt. Not when the text starts on
//   an opener, which is an ordinary block with a stray closer later on.
const HIDDEN_LT = '\uE000';
const HIDDEN_SQ = '\uE001';
function hideExampleTags(text, names) {
    const src = String(text);
    if (!names.length || src.indexOf(HIDDEN_LT) >= 0 || src.indexOf(HIDDEN_SQ) >= 0)
        return src;
    const out = src.split('');
    const hide = (from, to) => {
        for (let i = from; i < to; i++) {
            if (out[i] === '<')
                out[i] = HIDDEN_LT;
            else if (out[i] === '[')
                out[i] = HIDDEN_SQ;
        }
    };
    const code = /(`{3,}|~{3,})[\s\S]*?\1|`[^`\n]+`/g;
    for (let m = code.exec(src); m; m = code.exec(src))
        hide(m.index, m.index + m[0].length);
    const alt = names.join('|');
    const tag = new RegExp('<(\\/?)(' + alt + ')(?:\\s[^>]*)?>|\\[(\\/?)(' + alt + ')(?:\\s[^\\]]*)?\\]', 'gi');
    const seen = out.join('');
    const open = [];
    const pairs = [];
    let orphan = -1;
    let first = -1;
    let firstOpens = false;
    for (let m = tag.exec(seen); m; m = tag.exec(seen)) {
        const end = m.index + m[0].length;
        const closes = !!(m[1] || m[3]);
        const name = String(m[2] || m[4]).toLowerCase();
        if (first < 0) {
            first = m.index;
            firstOpens = !closes;
        }
        if (!closes) {
            open.push({ name: name, at: m.index, end: end });
            continue;
        }
        let k = open.length - 1;
        while (k >= 0 && open[k].name !== name)
            k--;
        if (k < 0) {
            if (orphan < 0)
                orphan = m.index;
            continue;
        }
        const o = open[k];
        open.length = k;
        if (k > 0) {
            hide(o.at, o.end);
            hide(m.index, end);
        }
        else
            pairs.push({ at: o.at, end: o.end, closeAt: m.index, closeEnd: end });
    }
    const startsOpen = firstOpens && seen.slice(0, first).trim() === '';
    if (orphan >= 0 && !startsOpen)
        for (const p of pairs)
            if (p.closeEnd <= orphan) {
                hide(p.at, p.end);
                hide(p.closeAt, p.closeEnd);
            }
    return out.join('');
}
function showExampleTags(text) {
    return String(text).split(HIDDEN_LT).join('<').split(HIDDEN_SQ).join('[');
}
// The same wrappers, taken out of the model's own answer wherever they sit.
//
// Different job from splitThinking, which holds back the working already in the
// passage. This one is about the refiner's: a model that reasons often opens
// with a think block, and while the <REFINED> tags catch that by ignoring
// everything outside them, two cases got through. With the tags switched off
// the whole answer is the rewrite, working and all. And a model that puts its
// working inside the tags had it saved into the chat.
let stripAnswerThinking = true;
function stripThinkingFrom(text) {
    if (!stripAnswerThinking)
        return text;
    const alt = thinkNames().join('|');
    let t = hideExampleTags(String(text), thinkNames());
    try {
        // Working whose opener was in the refiner's prompt: everything up to the
        // first closer goes.
        const cut = closerOnlyEnd(t);
        if (cut >= 0)
            t = t.slice(cut);
        // Closed pairs next, in every shape.
        const low = t.toLowerCase();
        for (const shape of thinkShapes())
            if (low.indexOf(shape.needs) >= 0)
                t = t.replace(new RegExp(shape.pattern, 'gi'), '');
        // An opener with nothing closing it, which is working that ran to the end.
        // Only from the front: cutting from an opener in the middle would throw
        // away a rewrite that merely mentions the word.
        t = t.replace(new RegExp('^' + LEAD + '<\\|?(?:' + alt + ')\\|?>[\\s\\S]*$', 'i'), '');
        if (openPairRunsOut(t))
            t = '';
        // The same for a channel, which has no closer to be missing: an opened
        // thinking channel with no control token after it ran to the end.
        t = t.replace(new RegExp('^' + LEAD + '<\\|channel\\|?>[ \\t]*(?:' + THINK_CHANNELS + ')\\b[\\s\\S]*$', 'i'), '');
    }
    catch (_) {
        return text;
    }
    return showExampleTags(t).trim();
}
// The markers a backend wraps a turn in. They are not reasoning and they are
// not anybody's writing, so they come off whatever the two reasoning switches
// are set to: those govern the model's working, and a marker left in the answer
// is saved into the chat as text. Runs after the working has been taken out,
// since a channel block is closed by one of these and removing them first would
// leave the block with nothing to close it.
function stripControlTokens(text) {
    const src = String(text).replace(/\u0000/g, '');
    let t = src;
    try {
        // Each marker leaves a hole rather than a space, so the tidy below can see
        // where a removal happened and touch only that. A name is eaten with its
        // marker only when it is a name these formats use: a bare marker sitting
        // straight in front of the reply would otherwise take the first word of it.
        t = t.replace(new RegExp('<\\|channel\\|>[ \\t]*\\w+[ \\t]*<\\|message\\|>', 'gi'), HOLE);
        t = t.replace(new RegExp('<\\|channel\\|>(?:[ \\t]*(?:' + CHANNEL_NAMES + ')\\b)?', 'gi'), HOLE);
        t = t.replace(new RegExp('(?:<\\|channel>(?:[ \\t]*(?:' + CHANNEL_NAMES + ')\\b)?|<channel\\|>)', 'gi'), HOLE);
        t = t.replace(new RegExp('(?:<\\|(?:start|turn|im_start)\\|?>|<start_of_turn>)(?:[ \\t]*(?:' +
            TURN_ROLES +
            ')\\b)?', 'gi'), HOLE);
        t = t.replace(/<\|start_header_id\|>[\s\S]*?<\|end_header_id\|>/gi, HOLE);
        t = t.replace(/(?:<\|(?:end|return|call|message|constrain|endoftext|eot_id|im_end)\|>|<turn\|>|<end_of_turn>)/gi, HOLE);
        t = t.replace(/<\|(?:START|END)_(?:THINKING|RESPONSE)\|>/gi, HOLE);
        t = t.replace(/<\|(?:START_OF_TURN_TOKEN|CHATBOT_TOKEN|USER_TOKEN|SYSTEM_TOKEN)\|>/gi, HOLE);
        t = t.replace(/<\|(?:assistant|im_sep|begin_of_solution|end_of_solution)\|>/gi, HOLE);
    }
    catch (_) {
        return text;
    }
    if (t.indexOf(HOLE) < 0)
        return src;
    // Close each hole the way its surroundings ask. Whitespace elsewhere is left
    // alone: two spaces before a line break are a hard break in markdown, and a
    // sweep over the whole passage would delete one the model meant to write.
    return t
        .replace(new RegExp('^[ \\t]*' + HOLE + '[ \\t]*$', 'gm'), '')
        .replace(new RegExp('[ \\t]*' + HOLE + '[ \\t]*(?=\\n)', 'g'), '')
        .replace(new RegExp('\\n[ \\t]*' + HOLE + '[ \\t]*', 'g'), '\n')
        .replace(new RegExp('[ \\t]*' + HOLE + '[ \\t]*', 'g'), ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
// Whether text holds any words once comments, blocks with a hyphen or a
// colon in their tag name, blocks in the reader's extra thinking tag names and every tag are
// taken out. A tracker in an extra tag name after the story is not the reply.
function wordsIn(t) {
    let rest = String(t).replace(/<!--[\s\S]*?-->/g, ' ');
    for (const rule of extraBlocks())
        rest = rest.replace(rule, ' ');
    rest = replaceOthers(rest, () => ' ');
    return /[\p{L}\p{N}]/u.test(rest.replace(/<\/?[a-zA-Z][^<>]*>/g, ' '));
}
// Where a thinking block ends when plain text comes before it, or -1. A
// model can write a summary of its plan, then the block, then the reply. The
// block has to start a line and have words after it. A block in a word
// format also has to end its line, so a character's thought tagged inside a
// sentence is part of the reply. A block at the very start is an ordinary
// one. Example tags are already hidden when this runs, so a pair quoted inside
// the block is not its end.
function planThenBlockEnd(t) {
    const low = t.toLowerCase();
    let at = -1;
    let end = -1;
    for (const shape of thinkShapes()) {
        if (low.indexOf(shape.needs.toLowerCase()) < 0)
            continue;
        const block = new RegExp('(?:^|\\n)[ \\t`>*_]*(?:' + shape.pattern + ')' + (shape.word ? '[ \\t`*_]*(?=\\r?\\n|$)' : ''), 'i');
        const hit = block.exec(t);
        if (!hit || (at >= 0 && hit.index >= at))
            continue;
        if (!t.slice(0, hit.index).trim())
            continue;
        const stop = hit.index + hit[0].length;
        // A reply follows the block. What is after it has to hold words, not
        // only markup: a tracker block at the end of a reply, with a comment
        // or a row of buttons after it, ends the reply and is not working in
        // front of one.
        if (!wordsIn(t.slice(stop)))
            continue;
        at = hit.index;
        end = stop;
    }
    return end;
}
// A preset can have the model write a blank Braille character, U+2800, for
// every space, and draw it as a space on screen. Read as it is, a whole reply
// is one long word: no sentence ends and no word swap matches. Only a blank
// between words is changed, so a picture drawn in Braille stays as it is.
function plainSpaces(text) {
    if (text.indexOf('\u2800') < 0)
        return text;
    return text.replace(/(?<=[\p{L}\p{N}\p{P}>])\u2800+(?=[\p{L}\p{N}\p{P}<\n]|$)/gu, (run) => ' '.repeat(run.length));
}
// A tracker can hold a block of its own named like thinking, such as what a
// character thinks, <mill:aim>...<thoughts>...</thoughts>...</mill:aim>. It is
// part of the tracker. Read as the model's working, it would hold the whole
// story back as a plan written in front of it. So inside a block that another
// extension or the reader's list names, and that starts a line after some
// story, the tags of each finished thinking block are hidden. A block that
// only opens or only closes in there is left as it is.
function hideInnerThoughts(src) {
    const alt = thinkNames().join('|');
    if (!alt || !new RegExp('<(?:' + alt + ')[\\s>]', 'i').test(src))
        return src;
    const starts = (at) => /\n[ \t]*$/.test(src.slice(Math.max(0, at - 40), at)) && !!src.slice(0, at).trim();
    const inside = othersIn(src).filter((r) => starts(r[0]));
    for (const rule of extraBlocks()) {
        // With g, or a rule that has none would match the same place forever.
        const one = new RegExp(rule.source, rule.flags.replace('g', '') + 'g');
        for (let m = one.exec(src); m; m = one.exec(src)) {
            if (!m[0])
                one.lastIndex++;
            else if (starts(m.index))
                inside.push([m.index, m.index + m[0].length]);
        }
    }
    if (!inside.length)
        return src;
    const out = src.split('');
    const pair = new RegExp('<(' + alt + ')(?:\\s[^<>]*)?>[\\s\\S]*?<\\/\\1\\s*>', 'gi');
    for (const [from, to] of inside) {
        const part = src.slice(from + 1, to);
        pair.lastIndex = 0;
        for (let m = pair.exec(part); m; m = pair.exec(part)) {
            const at = from + 1 + m.index;
            out[at] = HIDDEN_LT;
            out[at + m[0].lastIndexOf('<')] = HIDDEN_LT;
        }
    }
    return out.join('');
}
// Splits a message into the model's working, the prose to refine, and the
// markers that close the turn. Only the middle is sent to be rewritten; the
// other two are put back exactly as they were.
function splitThinking(text) {
    const src = hideInnerThoughts(hideExampleTags(String(text), thinkNames()));
    let head = '';
    // The wrapper is matched against the whole message, before anything is taken
    // off the end. Harmony closes a block on the same token that ends a turn, so
    // trimming the end first takes away the closer and leaves the working looking
    // like prose.
    if (protectThinking) {
        for (const rule of thinkWraps()) {
            const hit = rule.exec(src);
            if (hit && hit.index === 0) {
                head = hit[0];
                break;
            }
        }
    }
    // Working whose opener was in the prompt. A preset can start the reply inside
    // the thinking tag, so the message opens mid-thought and the first tag in it
    // is the closer of one it never wrote. Everything up to that closer is the
    // model working and is held back like any other, rather than handed to the
    // refiner as a passage to rewrite. Only when nothing opens it first, so an
    // ordinary block stays with the rule above.
    if (!head && protectThinking) {
        const end = closerOnlyEnd(src);
        if (end >= 0)
            head = src.slice(0, end) + /^\s*/.exec(src.slice(end))[0];
    }
    // Working that never finished. The message opens on a thinking tag and
    // nothing closes it, because the model ran out of room or was stopped while
    // it was still thinking. All of it is working, so all of it is held back and
    // there is no reply left to rewrite.
    if (!head && protectThinking) {
        const alt = thinkNames().join('|');
        const opener = new RegExp('^\\s*(?:<\\|?(?:' + alt + ')(?:\\s[^>]*)?\\|?>|\\[(?:' + alt + ')(?:\\s[^\\]]*)?\\])', 'i');
        const closer = new RegExp('<\\|?\\/(?:' + alt + ')\\s*\\|?>|\\[\\/(?:' + alt + ')\\s*\\]', 'i');
        if ((opener.test(src) && !closer.test(src)) || openPairRunsOut(src) || openChannelRunsOut(src))
            head = src;
    }
    // A written plan in front of a thinking block. A model can write a summary of
    // its plan in plain text, then its thinking block, then the reply. A reply
    // does not open with prose and then think, so the plan and the block are both
    // working, held back and put back as they were.
    if (!head && protectThinking) {
        const end = planThenBlockEnd(src);
        // The markers that introduce the reply after the block go with it, as
        // they do for a block at the start.
        if (end >= 0)
            head = src.slice(0, end) + LEAD_RE.exec(src.slice(end))[0];
    }
    // No working in front of the reply, but the markers that open the turn and
    // introduce the answer are still not prose and still must not be rewritten.
    if (!head) {
        const lead = LEAD_RE.exec(src);
        head = lead ? lead[0] : '';
    }
    const rest = src.slice(head.length);
    // The markers that close the turn come off the end, for the same reason.
    const endHit = TAIL_RE.exec(rest);
    const tail = endHit ? endHit[0] : '';
    return {
        head: showExampleTags(head),
        body: plainSpaces(showExampleTags(tail ? rest.slice(0, rest.length - tail.length) : rest)),
        tail: showExampleTags(tail),
    };
}
// Ours, turned into something the host's resolver will not touch and nothing in
// a chat message could collide with. Case is ignored and inner spaces are
// allowed, because {{ Message }} is what somebody types.
function maskOurs(text) {
    return {
        text: String(text).replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, name) => {
            const id = String(name).toLowerCase();
            return OURS.indexOf(id) >= 0 ? '\u0000ARF:' + id + '\u0000' : whole;
        }),
    };
}
// Pass three: our masks, filled in with content that is never scanned again.
function fillOurs(text, p) {
    return String(text).replace(/\u0000ARF:([a-z_]+)\u0000/g, (whole, name) => {
        const id = String(name).toLowerCase();
        if (OURS.indexOf(id) < 0)
            return whole;
        if (id === 'message')
            return p.message;
        if (id === 'history')
            return p.history;
        if (id === 'lore')
            return p.lore;
        if (id === 'memories')
            return p.memory;
        if (id === 'protect_notes')
            return p.shieldNote || '';
        if (id === 'whole_reply')
            return p.wholeReply || '';
        if (id === 'overused')
            return p.worn || '';
        if (id === 'checks_found')
            return p.jevFound || '';
        if (id === 'reply_thinking')
            return p.thinking || '';
        if (id === 'instruction')
            return p.instruction || '';
        if (id === 'edits_format')
            return p.edits || '';
        return '';
    });
}
// Pass two: everything left, handed to Lumiverse. It knows the card, the
// persona, the variables and the date, and it is already the thing that
// resolves them for the chat itself.
async function fillHost(text, scene, userId) {
    if (text.indexOf('{{') < 0)
        return text;
    try {
        if (!spindle.macros || typeof spindle.macros.resolve !== 'function')
            return text;
        const out = await spindle.macros.resolve(text, {
            chatId: scene.chatId,
            characterId: scene.characterId,
            userId: userId,
        });
        // Some builds answer with the string, some with an object carrying it.
        if (typeof out === 'string')
            return out;
        if (out && typeof out.content === 'string')
            return out.content;
        if (out && typeof out.text === 'string')
            return out.text;
        return text;
    }
    catch (_) {
        // No macros API, or it refused. The block goes as written rather than the
        // refine failing over a macro nobody may have used.
        return text;
    }
}
// ---- phrases this chat has worn out ----
//
// A refine judges one reply at a time, so a phrase reads as fine every time it
// is met. Used in eleven of the last fifteen replies it is the model's crutch,
// and nobody notices because nobody reads fifteen replies at once.
//
// What this is not: a list of phrases that are bad. A written list catches known
// slop on first use and a prompt block is the place for one. This catches what no
// list can hold, which is the drift of one particular chat.
// Words that carry no sense on their own. A run made only of these is grammar,
// not a habit, so "out of the" and "one of the" are not findings.
const PLAIN_WORDS = ('a an and as at be been but by for from had has have he her here hers him his ' +
    'i if in into is it its me my no not of on one or our out she so that the their ' +
    'them then there they this to up us was were what when which who will with you your')
    .split(' ');
const PLAIN = new Set(PLAIN_WORDS);
// How many words a phrase has to be. Two is a pairing anybody writes; a single
// word is vocabulary rather than a habit.
const PHRASE_MIN = 3;
const PHRASE_MAX = 6;
// How many to put in the prompt. A list of forty is a list a model skims; the
// ones worth saying are the ones at the top of it.
const WORN_SHOWN = 12;
// How many the list on the Guardrails tab shows.
const WORN_LISTED = 30;
// Narration only. A character repeating a phrase is characterization, and
// flagging somebody's catchphrase as slop would be telling them off for writing.
// Everything between one quotation mark and the next comes out.
// Everything in a reply that is not prose, taken out before anything is
// counted. Markup, trackers and status lines are printed to the same shape in
// every reply, so their words would come back as a worn-out phrase every time.
//
// A color tag matters twice over: its attribute quotes, as in color="#aabbcc",
// read as a line of speech opening and closing, which throws off the dialogue
// check that follows.
//
// A line of prose that looks like a label line, such as one with a colon near
// its start, is only left out of the counting. Nothing here changes a reply.
function markupOut(text) {
    const cut = String(text == null ? '' : text)
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/~~~[\s\S]*?~~~/g, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
        .replace(/&(?:[a-zA-Z]+|#[0-9]+|#x[0-9a-fA-F]+);/g, ' ')
        .replace(/【[^】\n]*】/g, ' ')
        // A label in brackets in the middle of a line, such as [Mood: tense].
        .replace(/\[[^\]\n]{0,120}:[^\]\n]{0,160}\]/g, ' ')
        .replace(/\bhttps?:\/\/\S+/g, ' ');
    return cut
        .split('\n')
        .filter((line) => !trackerLine(line))
        .join('\n');
}
// A line printed to a fixed shape rather than written: table rows, status
// bars split by pipes, lines held in brackets or braces, or a short label and a
// colon, such as "Mood: tense" or "**Location:** the docks".
function trackerLine(line) {
    const t = String(line).replace(/[*_]/g, '').trim();
    if (!t)
        return false;
    if ((t.match(/\|/g) || []).length >= 2)
        return true;
    if (/^[\[{].*[\]}]$/.test(t))
        return true;
    const label = /^([^:"\u201c\n]{1,30}):\s*\S/.exec(t);
    if (label && label[1].trim().split(/\s+/).length <= 3)
        return true;
    return false;
}
// German, Czech and some other languages close a quotation with the mark that
// opens one in English, as in \u201eStay here.\u201c, or write the angled marks the
// other way around, as in \u00bbStay here.\u00ab. The text with each such pair turned
// into the English or French pair, so a check of quotation marks reads it
// right. Every character keeps its place.
function evenMarks(text) {
    let out = text;
    if (out.indexOf('\u201e') >= 0)
        out = out.replace(/\u201e([^\u201c\u201d\u201e\n]*)[\u201c\u201d]/g, '\u201c$1\u201d');
    if (out.indexOf('\u00bb') >= 0)
        out = out
            .split('\n')
            .map((line) => /^[^\u00ab\u00bb]*\u00bb/.test(line) ? line.replace(/[\u00ab\u00bb]/g, (c) => (c === '\u00ab' ? '\u00bb' : '\u00ab')) : line)
            .join('\n');
    return out;
}
function narrationOf(text) {
    const s = evenMarks(String(text == null ? '' : text));
    let out = '';
    let inside = false;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        // Curly quotes say which end they are by their shape, so they need no
        // guessing: one opens and the other closes.
        if (c === '\u201c') {
            inside = true;
            out += ' ';
            continue;
        }
        if (c === '\u201d') {
            inside = false;
            out += ' ';
            continue;
        }
        if (c === '"') {
            // A straight quote straight after a digit is a measurement rather than
            // somebody speaking. Read as dialogue it opened a line that never closed,
            // and every word after it in the reply was dropped from the counting.
            if (!inside && /[0-9]/.test(s[i - 1] || '')) {
                out += c;
                continue;
            }
            inside = !inside;
            out += ' ';
            continue;
        }
        out += inside ? ' ' : c;
    }
    return out;
}
// Down to the words a phrase is made of. Markup, punctuation and case all go,
// because "her hand, shaking," and "her hand shaking" are the same habit.
// Letters in any alphabet count as word characters, accented ones included,
// so "café" stays one word and a chat in Russian or Greek is counted too.
// Emoji and punctuation are not letters, so they split words and are dropped.
function wordsOf(text, skip) {
    return String(text == null ? '' : text)
        .toLowerCase()
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/[*_~>#\[\]()]/g, ' ')
        .replace(/[^\p{L}\p{M}\p{N}'\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w && !skip.has(w));
}
// What a word is counted as, so the forms of one habit count together.
// Pronouns that do the same job are one word: "his jaw tightened" and "her
// jaw tightened" are the same habit with a different person in it. Simple
// endings come off, so "tightened", "tightens" and "tightening" are one word.
// This is only a key for counting. The words shown are the ones written.
const PRON_KEYS = {
    he: '@who', she: '@who', they: '@who',
    him: '@whose', his: '@whose', her: '@whose', hers: '@whose', them: '@whose', their: '@whose', theirs: '@whose',
    himself: '@self', herself: '@self', themselves: '@self', themself: '@self',
};
function wordKey(w) {
    if (PRON_KEYS[w])
        return PRON_KEYS[w];
    let k = w;
    if (k.length > 3) {
        if (k.length > 5 && k.endsWith('ing'))
            k = k.slice(0, -3);
        else if (k.endsWith('ied') || k.endsWith('ies'))
            k = k.slice(0, -3) + 'y';
        else if (k.endsWith('ed'))
            k = k.slice(0, -2);
        else if (k.endsWith('es'))
            k = k.slice(0, -2);
        else if (k.endsWith('s') && !/(?:ss|us|is)$/.test(k))
            k = k.slice(0, -1);
    }
    // The same last step for every word, ending or not, so "fall", "falls"
    // and "falling" meet, and "smile", "smiles" and "smiled" do too.
    if (k.length > 2 && k.endsWith('e'))
        k = k.slice(0, -1);
    if (k.length > 2 && k[k.length - 1] === k[k.length - 2] && !/[aeiou]/.test(k[k.length - 1]))
        k = k.slice(0, -1);
    return k;
}
// A text's narration as counting keys, spaced at both ends, so a phrase's
// keys can be looked for with indexOf.
function keyLine(text) {
    return ' ' + wordsOf(narrationOf(markupOut(text)), new Set()).map(wordKey).join(' ') + ' ';
}
// The worn phrases a rewrite has that the reply it came from did not, in any
// of their forms. A rewrite that trades one habit for another the chat
// already leans on has not made the reply better.
function wornBroughtIn(orig, text, forms) {
    if (!forms || !forms.length)
        return [];
    const was = keyLine(orig);
    const now = keyLine(text);
    const out = [];
    const seenKeys = new Set();
    for (const f of forms) {
        const k = ' ' + f.split(' ').map(wordKey).join(' ') + ' ';
        if (seenKeys.has(k))
            continue;
        seenKeys.add(k);
        if (now.indexOf(k) >= 0 && was.indexOf(k) < 0)
            out.push(f);
    }
    return out;
}
// The phrases worn out across these replies, longest first.
//
// Counted by how many different replies carry one rather than by how many times
// it appears. Five times in one reply is a choice that reply made; five times
// across five replies is a habit, and only the second is worth saying.
function overusedIn(replies, opts) {
    const least = Math.max(2, Math.floor(Number(opts && opts.least) || 3));
    // Names are in every reply by definition, so a phrase carrying one says
    // nothing about the writing.
    const skip = new Set();
    for (const name of (opts && opts.names) || [])
        for (const w of String(name || '').toLowerCase().split(/\s+/))
            if (w)
                skip.add(w);
    // The counting key of a phrase -> which replies it turned up in, how often
    // in total, and how often each written form came up.
    const seen = new Map();
    for (let r = 0; r < replies.length; r++) {
        const words = wordsOf(narrationOf(markupOut(replies[r])), skip);
        const keys = words.map(wordKey);
        for (let n = PHRASE_MIN; n <= PHRASE_MAX; n++) {
            for (let i = 0; i + n <= words.length; i++) {
                const run = words.slice(i, i + n);
                // Grammar rather than a habit.
                if (run.every((w) => PLAIN.has(w)))
                    continue;
                const key = keys.slice(i, i + n).join(' ');
                let hit = seen.get(key);
                if (!hit) {
                    hit = { times: 0, where: new Set(), forms: new Map() };
                    seen.set(key, hit);
                }
                hit.times++;
                hit.where.add(r);
                const form = run.join(' ');
                hit.forms.set(form, (hit.forms.get(form) || 0) + 1);
            }
        }
    }
    // Kept by the key while the longest are picked, so a shorter run of the
    // same habit in another form is still found inside a longer one.
    const worn = [];
    seen.forEach((hit, key) => {
        if (hit.where.size < least)
            return;
        const forms = Array.from(hit.forms.entries())
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map((f) => f[0]);
        worn.push({ key: key, phrase: forms[0], forms: forms.slice(1), count: hit.times, replies: hit.where.size });
    });
    // Longest first, because a long phrase is the finding and the short runs
    // inside it are the same habit counted again.
    worn.sort((a, b) => b.key.length - a.key.length || b.replies - a.replies || a.key.localeCompare(b.key));
    const kept = [];
    for (const one of worn) {
        // Inside something already reported, and appearing no more often than it
        // does: the same habit, said once already.
        const alreadyCovered = kept.some((had) => (' ' + had.key + ' ').indexOf(' ' + one.key + ' ') >= 0 && had.replies >= one.replies);
        if (!alreadyCovered)
            kept.push(one);
    }
    kept.sort((a, b) => b.replies - a.replies || b.count - a.count || a.phrase.localeCompare(b.phrase));
    return kept.map((one) => ({ phrase: one.phrase, forms: one.forms, count: one.count, replies: one.replies }));
}
// An HTML tag at the start of the text, with its name in the first group. A
// name is read as Lumiverse reads one: a letter, then letters, digits, "_",
// ":" or "-".
const TAG_AT = /^<\/?([a-zA-Z][\w:-]*)(?:\s[^<>]*)?\/?>/;
// ---- finding a selection in the text it was rendered from ----
// A selection is made in rendered markdown and has to be written back into the
// raw source. The two are different strings: emphasis markers style the text
// rather than appearing in it, so an offset counted on screen lands in the wrong
// place in the source. Rather than do arithmetic on that difference, the source
// is walked once and three things are recorded: the characters a reader can
// actually select, the source index each of them starts at, and the source
// index just after it. The two differ where one character on screen is several
// in the source, such as &amp; or \*, so a span never ends partway into one.
//
// colors is for a second look, when the first finds nothing. Another extension
// can draw color markup that Lumiverse shows as plain text: [color=#hex] and
// [/color], and an escaped &lt;font color&gt; or &lt;span style="color"&gt;
// with its closing tag. On screen only the words inside are left, so the second
// look passes over that markup the same way it passes over an HTML tag.
function renderMap(raw, colors = false) {
    const seen = [];
    const from = [];
    const to = [];
    const n = raw.length;
    const put = (text, start, end) => {
        for (let k = 0; k < text.length; k++) {
            seen.push(text[k]);
            from.push(start);
            to.push(end);
        }
    };
    // Where a link's text ends and its address begins, so the "](address)" part
    // is passed over when the walk reaches it.
    let linkShut = -1;
    let linkEnd = -1;
    let i = 0;
    while (i < n) {
        const c = raw[i];
        if (i === linkShut) {
            i = linkEnd;
            linkShut = -1;
            continue;
        }
        // A fenced block is shown as written, so its markers are selectable.
        if (raw.startsWith('```', i)) {
            const end = raw.indexOf('```', i + 3);
            const stop = end < 0 ? n : end + 3;
            for (let k = i; k < stop; k++)
                put(raw[k], k, k + 1);
            i = stop;
            continue;
        }
        if (c === '`') {
            const end = raw.indexOf('`', i + 1);
            if (end > 0) {
                for (let k = i + 1; k < end; k++)
                    put(raw[k], k, k + 1);
                i = end + 1;
                continue;
            }
        }
        // A backslash before a mark shows the mark and not the backslash.
        if (c === '\\' && i + 1 < n && ESCAPABLE.test(raw[i + 1])) {
            put(raw[i + 1], i, i + 2);
            i += 2;
            continue;
        }
        // An HTML tag is drawn, not shown. A tag that starts a new line on screen
        // stands for the line break a selection reads across it.
        if (c === '<') {
            const tag = TAG_AT.exec(raw.slice(i, i + 500));
            if (tag) {
                if (BLOCK_TAGS.test(tag[1]))
                    put('\n', i, i + tag[0].length);
                i += tag[0].length;
                continue;
            }
            const note = raw.startsWith('<!--', i) ? raw.indexOf('-->', i + 4) : -1;
            if (note > 0) {
                i = note + 3;
                continue;
            }
        }
        if (colors && (c === '[' || c === '&')) {
            const mark = COLOR_MARK.exec(raw.slice(i, i + 300));
            if (mark) {
                i += mark[0].length;
                continue;
            }
        }
        // A named or numbered character such as &amp; shows as the one character.
        if (c === '&') {
            const ent = /^&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/.exec(raw.slice(i, i + 12));
            const ch = ent ? entityChar(ent[1]) : '';
            if (ent && ch) {
                put(ch, i, i + ent[0].length);
                i += ent[0].length;
                continue;
            }
        }
        // A link shows its text. The address is passed over once the text ends.
        if (c === '[') {
            const link = /^\[([^\[\]\n]*)\]\([^()\s]*(?:\s+"[^"\n]*")?\)/.exec(raw.slice(i, i + 1000));
            if (link) {
                linkShut = i + 1 + link[1].length;
                linkEnd = i + link[0].length;
                i += 1;
                continue;
            }
        }
        // Strikethrough marks style the run, the same as emphasis.
        if (c === '~' && raw[i + 1] === '~') {
            i += 2;
            continue;
        }
        // One or two of either emphasis marker, which style the run rather than
        // being part of it.
        //
        // An underscore with a word character either side of it is not emphasis and
        // is drawn as typed, so my_long_name is text a reader can select rather than
        // a styled run. Taking it out here would make that selection unfindable.
        // Stars have no such rule and can open emphasis inside a word.
        //
        // Where this is wrong it is wrong in the safe direction. A marker taken out
        // that the host kept means the selection will not match, which is refused
        // and said out loud; a marker kept that the host took out would shift every
        // offset after it, which is the kind of wrong that writes to the wrong place.
        const wordish = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);
        const literalUnderscore = c === '_' && wordish(raw[i - 1]) && wordish(raw[i + 1]);
        if (!literalUnderscore && (c === '*' || c === '_') && raw[i + 1] === c) {
            i += 2;
            continue;
        }
        if (!literalUnderscore && (c === '*' || c === '_')) {
            i += 1;
            continue;
        }
        put(c, i, i + 1);
        i += 1;
    }
    return { seen: seen.join(''), from: from, to: to };
}
// Marks a backslash can show as themselves.
const ESCAPABLE = /[!-\/:-@\[-`{-~]/;
// Tags the host draws as a block of their own, so the text either side is on
// separate lines and a selection across one reads a line break there.
const BLOCK_TAGS = /^(br|p|div|li|ul|ol|h[1-6]|blockquote|pre|hr|tr|table|section|article|header|footer|details|summary)$/i;
// The character an entity shows as, or nothing for one it does not know, which
// is then read as the plain text it is.
const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
    mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019',
    ldquo: '\u201c', rdquo: '\u201d', middot: '\u00b7', bull: '\u2022', copy: '\u00a9',
};
function entityChar(body) {
    if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!(code > 0 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff))
            return '';
        try {
            return String.fromCodePoint(code);
        }
        catch (_) {
            return '';
        }
    }
    return ENTITIES[body] || '';
}
// Lumiverse draws every curly quote and apostrophe as a straight one, so a
// reply stored with ’ shows ' on screen, and a selection holds what the screen
// shows. Both sides are compared with the same straight quotes. The sets match
// the ones Lumiverse straightens: double quotes and guillemets to ", single
// quotes to '.
function straightQuote(ch) {
    if (/[“”„‟«»]/.test(ch))
        return '"';
    if (/[‘’‚‛]/.test(ch))
        return "'";
    return ch;
}
// Whitespace does not survive the trip identically: block elements join with one
// newline in a DOM range and with a blank line in the source. Both sides are
// compared with runs of whitespace flattened to one space, and the flattened
// form keeps its own map back so a match can still be located exactly. Quotes
// are straightened here too, one character for one, so the map stays exact.
function loosen(s) {
    const out = [];
    const at = [];
    let gap = false;
    for (let k = 0; k < s.length; k++) {
        if (/\s/.test(s[k])) {
            gap = true;
            continue;
        }
        if (gap && out.length) {
            out.push(' ');
            at.push(k);
        }
        gap = false;
        out.push(straightQuote(s[k]));
        at.push(k);
    }
    return { text: out.join(''), at: at };
}
// Marks come in pairs: emphasis, strikethrough, code in backticks, an HTML
// tag and its closing tag, and a link's text and its address. A span that
// starts or ends between a pair takes one half with it, and replacing it
// leaves the other half with no partner, which turns the rest of the message
// italic or breaks the tag. The span is widened outward to whichever pair it
// is inside, so the pair travels together. With whole, for a span that is
// taken out, a span that holds everything inside a pair, but for spaces,
// takes the pair too, so taking out all of a colored or code word leaves no
// empty tag or backticks behind. A refine keeps the pair around its new
// words.
function balanced(raw, start, end, whole = false) {
    let from = start;
    let to = end;
    // Each pair as where it opens, where its inside starts and ends, and where
    // it shuts.
    const pairs = [];
    // Runs of one or two emphasis markers, and runs of two tildes, in source
    // order, paired off in order, which is how a reader reads them and how the
    // host renders them. A marker after a backslash is shown as itself and is
    // not part of a pair. Nothing inside an HTML tag is a marker, such as the
    // "_" in <ward_log> or in an attribute.
    const runs = [];
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (c === '\\') {
            i += 1;
            continue;
        }
        if (c === '<') {
            const tag = TAG_AT.exec(raw.slice(i, i + 500));
            if (tag) {
                i += tag[0].length - 1;
                continue;
            }
        }
        if (c === '~' && raw[i + 1] === '~') {
            runs.push({ at: i, len: 2, mark: c });
            i += 1;
            continue;
        }
        if (c !== '*' && c !== '_')
            continue;
        const len = raw[i + 1] === c ? 2 : 1;
        runs.push({ at: i, len: len, mark: c });
        i += len - 1;
    }
    for (const mine of [runs.filter((r) => r.mark !== '~'), runs.filter((r) => r.mark === '~')]) {
        for (let k = 0; k + 1 < mine.length; k += 2) {
            const open = mine[k];
            const shut = mine[k + 1];
            if (open.mark !== shut.mark || open.len !== shut.len)
                continue;
            pairs.push({ open: open.at, inside: open.at + open.len, outside: shut.at, shut: shut.at + shut.len });
        }
    }
    // An HTML tag and the closing tag that matches it by name.
    const stack = [];
    const tagRe = /<(\/?)([a-zA-Z][\w:-]*)(?:\s[^<>]*)?(\/?)>/g;
    let t;
    while ((t = tagRe.exec(raw))) {
        const name = t[2].toLowerCase();
        if (t[3] || /^(br|hr|img|input|wbr|meta|link|source|col|area|base|embed|track|param)$/.test(name))
            continue;
        if (!t[1]) {
            stack.push({ name: name, at: t.index, end: t.index + t[0].length });
            continue;
        }
        for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].name !== name)
                continue;
            const open = stack[k];
            stack.length = k;
            pairs.push({ open: open.at, inside: open.end, outside: t.index, shut: t.index + t[0].length });
            break;
        }
    }
    // Code in backticks: a run of one or more backticks and the next run of
    // the same length.
    const codeRe = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;
    let cd;
    while ((cd = codeRe.exec(raw))) {
        const n = cd[1].length;
        pairs.push({ open: cd.index, inside: cd.index + n, outside: cd.index + cd[0].length - n, shut: cd.index + cd[0].length });
    }
    // A link's text and the address after it.
    const linkRe = /\[([^\[\]\n]*)\]\([^()\s]*(?:\s+"[^"\n]*")?\)/g;
    let l;
    while ((l = linkRe.exec(raw))) {
        pairs.push({ open: l.index, inside: l.index + 1, outside: l.index + 1 + l[1].length, shut: l.index + l[0].length });
    }
    // Color markup another extension draws, from COLOR_MARK, and the closing
    // mark that matches it: [color] with [/color], and an escaped font or span
    // tag with its own escaped closing tag.
    const colorRe = new RegExp(COLOR_MARK_SOURCE, 'gi');
    const colorStack = [];
    let cm;
    while ((cm = colorRe.exec(raw))) {
        const text = cm[0].toLowerCase();
        const name = text.indexOf('color') === 1 || text.indexOf('/color') === 1 ? 'bb' : text.indexOf('span') >= 0 ? 'span' : 'font';
        const closing = text[1] === '/' || text.indexOf('&lt;/') === 0;
        if (!closing) {
            colorStack.push({ name: name, at: cm.index, end: cm.index + cm[0].length });
            continue;
        }
        for (let k = colorStack.length - 1; k >= 0; k--) {
            if (colorStack[k].name !== name)
                continue;
            const open = colorStack[k];
            colorStack.length = k;
            pairs.push({ open: open.at, inside: open.end, outside: cm.index, shut: cm.index + cm[0].length });
            break;
        }
    }
    // Widening for one pair can put an end inside another, so this runs until
    // nothing moves.
    //
    // A span can never begin or end inside the marks themselves. Both ends come
    // from the map of characters a reader can select, and a mark is not one of
    // those.
    for (let round = 0; round <= pairs.length; round++) {
        let moved = false;
        for (const p of pairs) {
            const startsInside = from >= p.inside && from <= p.outside;
            const endsInside = to >= p.inside && to <= p.outside;
            // Everything inside, but for spaces at its edges, is in the span.
            const inner = raw.slice(p.inside, p.outside);
            const lead = inner.length - inner.replace(/^\s+/, '').length;
            const trail = inner.length - inner.replace(/\s+$/, '').length;
            const all = whole && inner.trim() !== '' && from <= p.inside + lead && to >= p.outside - trail && from >= p.open && to <= p.shut;
            if (startsInside === endsInside && !all)
                continue;
            const a = Math.min(from, p.open);
            const b = Math.max(to, p.shut);
            if (a !== from || b !== to)
                moved = true;
            from = a;
            to = b;
        }
        if (!moved)
            break;
    }
    if (from < 0 || to > raw.length || from >= to)
        return null;
    return { start: from, end: to };
}
// How many identical runs came before the selection. Worked out here rather than
// in the panel so there is one set of matching rules: the panel sends the text in
// front of what was picked and this counts through it with the same flattening
// the span itself is found with. Two implementations of that would drift, and the
// failure would be a refine landing on the wrong sentence.
function ordinalOf(before, picked) {
    const hay = loosen(renderMap(String(before == null ? '' : before)).seen).text;
    const needle = loosen(String(picked == null ? '' : picked)).text;
    if (!needle)
        return 0;
    let n = 0;
    let at = hay.indexOf(needle);
    while (at >= 0) {
        n++;
        at = hay.indexOf(needle, at + 1);
    }
    return n;
}
// picked is what the selection read as. ordinal says how many identical runs came
// before it, so a phrase used twice in one reply is not ambiguous. Null means it
// could not be found, which is a selection that no longer matches the message.
// whole is for a span that is taken out: see balanced.
function pickedSpan(raw, picked, ordinal, whole = false) {
    const want = Number(ordinal) > 0 ? Math.floor(Number(ordinal)) : 0;
    const needle = loosen(String(picked == null ? '' : picked)).text;
    if (!needle)
        return null;
    // Looked for as Lumiverse draws the reply, and then, only if that finds
    // nothing, with color markup another extension draws passed over as well.
    const find = (colors) => {
        const map = renderMap(String(raw == null ? '' : raw), colors);
        const hay = loosen(map.seen);
        let at = -1;
        for (let k = 0; k <= want; k++) {
            at = hay.text.indexOf(needle, at + 1);
            if (at < 0)
                return null;
        }
        return { map: map, hay: hay, at: at };
    };
    const got = find(false) || find(true);
    if (!got)
        return null;
    const { map, hay, at } = got;
    const firstSeen = hay.at[at];
    const lastSeen = hay.at[at + needle.length - 1];
    if (firstSeen == null || lastSeen == null)
        return null;
    const start = map.from[firstSeen];
    const end = map.to[lastSeen];
    if (start == null || end == null)
        return null;
    return balanced(raw, start, end, whole);
}
// Takes a span out of a passage and closes the gap the way a person would.
//
// Only the point where the two halves meet is touched. Tidying the whole
// passage would change spacing the reader never selected, which matters on a
// message whose line breaks are part of how it is written.
function snipSpan(raw, start, end) {
    const left = raw.slice(0, start);
    const right = raw.slice(end);
    const hadSpace = /[ \t]$/.test(left) || /^[ \t]/.test(right);
    const lTrim = left.replace(/[ \t]+$/, '');
    const rTrim = right.replace(/^[ \t]+/, '');
    // A whole paragraph taken out leaves the blank line from each side. One
    // break is kept, and a blank line only where there was one before.
    const lNl = (lTrim.match(/\n+$/) || [''])[0].length;
    const rNl = (rTrim.match(/^\n+/) || [''])[0].length;
    if (lNl || rNl) {
        const keep = Math.max(lNl, rNl) > 1 ? '\n\n' : '\n';
        return lTrim.replace(/\n+$/, '') + keep + rTrim.replace(/^\n+/, '');
    }
    // Nothing after it means the span ran to the end, so no space is owed.
    if (!rTrim)
        return lTrim;
    // Otherwise the two halves are joined the same way as words a swap takes
    // out: no space in front of punctuation, no comma left in front of a
    // period or beside another comma, and a capital for the next word when
    // the words taken out started a sentence.
    // A passage that already holds the mark for words taken out, which no
    // reply should, is joined with a space and nothing more.
    if (/[\uE002\uE003]/.test(raw))
        return /^[,.!?;:)\]]/.test(rTrim) ? lTrim + rTrim : lTrim + (hadSpace ? ' ' : '') + rTrim;
    const gone = /^[\s"'\u201c\u2018*_(]*\p{Lu}/u.test(raw.slice(start, end)) ? SW_GONE_CAP : SW_GONE;
    return tidyGone(lTrim + (hadSpace ? ' ' : '') + gone + rTrim);
}
// What the model thought before it wrote a reply: the thinking Lumiverse keeps
// beside the reply, or else the thinking written at the start of the reply
// itself, which a refine holds back. The end of it when it is long, since that
// is where the model settled what to write. Empty when there is none.
function replyThinkingOf(m, head) {
    let text = '';
    const extra = m && m.extra && typeof m.extra === 'object' ? m.extra : null;
    if (extra && typeof extra.reasoning === 'string')
        text = extra.reasoning;
    else if (m && typeof m.reasoning === 'string')
        text = m.reasoning;
    if (!text.trim()) {
        // The tags around thinking written into the reply are not part of it.
        text = String(head || '').replace(/<\/?[a-z][\w:|-]{0,40}\|?>|<\|[\w:|-]{1,40}\|>/gi, ' ');
    }
    return text.replace(/\n{3,}/g, '\n\n').trim();
}
// The end of the thinking, cut to the token budget. The end is kept because
// that is where the model settled what to write. Cut at a word, and counted
// again after the cut, since a count from a share of the characters is only
// a guess. tokens is what was sent, and of is what there was.
async function fitThinking(text, budget, userId) {
    const of = text ? await countTokens(text, userId) : 0;
    if (!text || budget <= 0 || of <= budget)
        return { text, tokens: of, of };
    let keep = Math.floor((text.length * budget) / of);
    let out = text;
    let tokens = of;
    for (let i = 0; i < 4 && keep > 0; i++) {
        out = '...' + text.slice(text.length - keep).replace(/^\S*\s+/, '');
        tokens = await countTokens(out, userId);
        if (tokens <= budget)
            break;
        keep = Math.floor(keep * (budget / tokens) * 0.95);
    }
    if (tokens > budget)
        return { text: '', tokens: 0, of };
    return { text: out, tokens, of };
}
// A block that is nothing but empty tags once its macros came back empty. A
// chat with no lorebook should not send <world></world>, which reads to a model
// as "this world is empty" rather than as "nothing was said about the world".
function isHollow(text) {
    const bare = text
        .replace(/<\/?[a-z0-9_\-]+\s*\/?>/gi, '')
        .replace(/\s+/g, '');
    return bare.length === 0;
}
// parts, when given, is filled with what each block came to after its macros
// were resolved. Blocks that sit next to each other with the same role are
// joined into one message, so counting the messages alone reports every rule as
// a single lump. What a reader wants to know is which block is costing them.
async function buildPrompt(text, isUser, scene, userId, parts, 
// Which blocks to build from. A chain of passes hands its own list per pass;
// everything else leaves this out and gets the one on the Prompt tab.
use) {
    const piece = {
        message: text,
        history: scene.context,
        lore: scene.lore,
        memory: scene.memory,
        shieldNote: scene.shieldNote,
        wholeReply: scene.wholeReply,
        worn: scene.worn,
        jevFound: scene.jevFound,
        thinking: scene.replyThinking,
        // Sent as a message of its own instead, below, when the reader picked a
        // role for it. The block that carries it is then left out.
        instruction: instructionRole === 'block' ? scene.instruction : '',
        // Only while Answer with edits is on. Off, a block holding it is left out.
        edits: answerEdits ? (editsFormat == null ? EDITS_FORMAT : editsFormat) : '',
    };
    // Every block that is sent, worked out first, since whether a block asking
    // for <REFINED> tags goes depends on whether a block asking for edits does.
    const built = [];
    for (const b of use && use.length ? use : activeBlocks(isUser)) {
        if (!b || !b.on)
            continue;
        // A block that carries the reply's thinking is left out whole when there
        // is none, words around the macro and all. Those words are about the
        // thinking, and with nothing after them they would only mislead.
        if (!piece.thinking && /\{\{\s*reply_thinking\s*\}\}/i.test(String(b.text || '')))
            continue;
        // The same for the reader's instruction. The words around it tell the
        // model how to take it, and with no instruction they are about nothing.
        if (!piece.instruction && /\{\{\s*instruction\s*\}\}/i.test(String(b.text || '')))
            continue;
        // The same for the worn-out phrases. The line in front of the list says
        // what the list is, and with no list it would ask about nothing.
        if (!piece.worn && /\{\{\s*overused\s*\}\}/i.test(String(b.text || '')))
            continue;
        // The same for the request for edits, while Answer with edits is off.
        if (!piece.edits && EDITS_MACRO_RE.test(String(b.text || '')))
            continue;
        // Ours are masked, not filled, so the host pass runs over the block's own
        // wording and never over the reply. Filling first would hand the reply's
        // text to the macro resolver, and a message that happens to contain
        // {{persona}} would expand into somebody's prompt. Masked, then
        // resolved, then filled: the reply goes in last and is never scanned.
        const masked = maskOurs(String(b.text || ''));
        const resolved = await fillHost(masked.text, scene, userId);
        const body = fillOurs(resolved, piece).trim();
        // Empty, or nothing but the tags somebody wrapped a macro in.
        if (!body || isHollow(body))
            continue;
        built.push({ b: b, body: body });
    }
    // A block asking for edits that is sent stands in for the block asking for
    // the whole passage between <REFINED> tags, which is left out, or the
    // model would be asked for both. A block that is empty once its macros are
    // filled is not sent, so it stands in for nothing.
    const forEdits = built.some((x) => EDITS_MACRO_RE.test(String(x.b.text || '')));
    const out = [];
    for (const { b, body } of built) {
        if (forEdits && !EDITS_MACRO_RE.test(String(b.text || '')) && OUT_ASK.test(String(b.text || '')))
            continue;
        if (parts)
            parts.push({ name: String(b.name || 'a block with no name'), text: body });
        const role = ROLES.indexOf(String(b.role)) >= 0 ? String(b.role) : 'system';
        // Blocks that land next to each other with the same role are joined rather
        // than sent as separate messages. Providers differ on how they treat two
        // system messages in a row, and one is what the reader meant by putting
        // them together.
        const last = out.length ? out[out.length - 1] : null;
        if (last && last.role === role)
            last.content += '\n\n' + body;
        else
            out.push({ role: role, content: body });
    }
    // The reader's instruction as a message of its own, never joined with a
    // block beside it, so it reads as one request with the role they picked.
    const typed = String(scene.instruction || '').trim();
    if (instructionRole !== 'block' && typed) {
        const own = { role: instructionRole, content: typed };
        if (parts)
            parts.push({ name: 'Your instruction for this refine', text: typed });
        if (instructionPlace === 'start')
            out.unshift(own);
        else if (instructionPlace === 'before_last' && out.length)
            out.splice(out.length - 1, 0, own);
        else
            out.push(own);
    }
    return out;
}
// ---- reading the answer ----
// A model told to reply with only the rewritten message will sometimes reply
// with something else, and saving that is the failure that matters. Each check
// below is a shape that was going to be written into somebody's chat.
const PREAMBLE = /^\s*(?:here(?:'|’)?s?\s+(?:is\s+)?(?:the\s+)?(?:your\s+)?(?:rewritten|revised|refined|edited|polished|updated)\b|sure[,!.]|certainly[,!.]|of course[,!.]|i(?:'|’)?ve\s+(?:rewritten|revised|refined|edited|polished)\b|(?:rewritten|revised|refined|edited|polished)\s+(?:message|version|text)\s*:)/i;
// A short first line that talks about the edit, set above the rewrite on its
// own line: a label such as "Rewritten:", or an opener such as "Okay, here is
// the edit." The phrase list above names exact wordings, and a model asked to
// rewrite part of a reply words its label after that part, so a label is
// found by its shape and by a word about the edit in it.
const PREAMBLE_WORDS = /\b(?:rewr(?:ite|itten|ote|iting)|revis(?:e|ed|ion|ing)|refin(?:e|ed|ement|ing)|edit(?:ed|s|ing)?|polish(?:ed|ing)?|tighten(?:ed|ing)?|improv(?:e|ed|ement)|version|passage|selection|section|marked|draft|cleaned[ -]up|fixed)\b/i;
const PREAMBLE_OPENER = /^(?:okay|ok|alright|all right|sure|certainly|of course|absolutely|got it|done|here(?:'|’)?s|here is|here are|below is)\b/i;
// The answer's first line when it is a preamble, or nothing. A first line the
// passage itself starts with is the passage, not something the model added,
// so a heading such as "Part two:" that was already there is kept.
function preambleLine(text, original) {
    const m = /^([^\n]{1,160})\n+\s*\S/.exec(text);
    if (!m)
        return '';
    const line = m[1].trim();
    if (original.trim().startsWith(line))
        return '';
    // Markdown around a label, such as **Revised passage:**, is read through.
    const bare = line.replace(/[*_#>`]+/g, '').trim();
    if (!bare || !PREAMBLE_WORDS.test(bare))
        return '';
    return /:\s*$/.test(bare) || PREAMBLE_OPENER.test(bare) ? line : '';
}
// A line offering another version, set as its own paragraph after the
// rewrite, such as "If you would like a second version, here it is:" or
// "Alternatively:". What follows it is the rewrite again, in the same or
// other words, and saving it puts the offer and both versions in the chat.
const OFFER_START = /^(?:alternatively|or,|or if\b|if you(?:'|’)?d?\b|if you would\b|option\s*(?:2|two|b)\b|version\s*(?:2|two|b)\b|another (?:version|option|take|way)\b|a (?:second|different|shorter|longer) (?:version|option|take)\b|here(?:'|’)?s (?:a|an|another)\b|here is (?:a|an|another)\b|let me know\b|would you (?:like|prefer)\b|i can also\b)/i;
const OFFER_WORDS = /\b(?:versions?|options?|alternatives?|variations?|takes?|drafts?|rewrites?|rewritten|revisions?|tweak(?:ed|s)?)\b/i;
// The rewrite with an offer of another version cut off it, or null when there
// is none. The offer and everything after it are handed back to be shown with
// the model's notes. A line the passage itself has is never an offer.
function secondVersion(text, original) {
    const lines = text.split('\n');
    for (let i = 1; i < lines.length; i++) {
        // Its own paragraph: a blank line or a divider above it.
        const above = lines[i - 1].trim();
        if (above && !/^(?:-{3,}|\*{3,}|_{3,})$/.test(above))
            continue;
        const line = lines[i].trim();
        if (!line || line.length > 220)
            continue;
        const bare = line.replace(/[*_#>`]+/g, '').trim();
        if (!bare || original.indexOf(line) >= 0 || original.indexOf(bare) >= 0)
            continue;
        const start = OFFER_START.test(bare);
        const label = /[:?]\s*$/.test(bare);
        const meta = OFFER_WORDS.test(bare);
        const toYou = /\b(?:you|another|second|different|alternative)\b/i.test(bare);
        if (!((start && (meta || label)) || (label && meta && toYou)))
            continue;
        const keep = lines
            .slice(0, i)
            .join('\n')
            .replace(/\n\s*(?:-{3,}|\*{3,}|_{3,})\s*$/, '')
            .trim();
        return { keep: keep, rest: lines.slice(i).join('\n').trim() };
    }
    return null;
}
// A model declining the job, which must never be saved over the reply.
// A model declining to do the rewrite, which is the one answer that must never
// be saved over somebody's reply.
//
// The lists below are Auto Retry's, copied across rather than written again.
// That extension exists to notice a model refusing and its lists have been
// filled out against real answers over a long time; this one had a single
// pattern covering about eight wordings, so it read past most of them and saved
// the refusal as though it were the rewrite.
//
// The lists come over and the machinery around them does not. Auto Retry reads
// a roleplay reply, where a refusal has to be told apart from a character
// saying the same words in dialogue, so it has rules about quotation, about
// where in the reply a line falls, and about dialogue tags. What is judged here
// is a short answer to "rewrite this passage", where none of that applies: the
// length cap below is the whole of the equivalent.
const REFUSAL_STRONG = [
    // Model naming itself as an AI.
    /\bas an? (?:ai|a\.i\.|language model|large language model|ai (?:model|assistant))\b/i,
    /\bI(?:'m| am)(?: just| only)? an? (?:ai|a\.i\.|language model|large language model|ai assistant)\b/i,
    // Policy / guideline framing. The adjective slot is what "my safety
    // guidelines" and "my content policies" need: without it the pattern only
    // matched when the noun followed the possessive directly, so the two most
    // common wordings of the most common refusal in the list went unmatched.
    /\b(?:against|violates?|violating|goes? against|contrary to) (?:my|our|the|its) (?:safety |content |usage |ethical |core |operating |current )?(?:guidelines|programming|policy|policies|principles|rules|instructions)\b/i,
    // Refusal opener + a task-word a character never says (request, prompt,
    // content, message, scenario, roleplay). This meta object separates "the model
    // refusing a task" from "a character refusing a person," so declining an
    // invitation, a duel, or a marriage proposal in-scene will NOT match.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|must not|must|have to|need to|refuse to|decline to|am (?:not able|unable) to|am going to have to)|'m (?:not able|unable) to|'m going to have to)\b[^.?!\n]{0,30}?\b(?:this|that|your|the) (?:request|prompt|content|message|scenario|roleplay)\b/i,
    // Assistant-only verbs (assist / comply / fulfill) that almost never
    // appear in first-person roleplay dialogue.
    // The object matters: a refusal is aimed at "that" or "this request", never at
    // a concrete thing in the scene. Without this, a servant or aide saying "I
    // can't assist you with the horses today" reads as the model refusing.
    // fulfill? also matches fulfil, the British spelling, since a model can write either.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) (?:be able to )?(?:assist|comply|fulfill?)\b(?:[^.?!\n]{0,30}?\b(?:that|this|it|your request|this request|the request|your prompt)\b|(?:\s+you)?\s*[.!?,"'\u201d\u2019]|(?:\s+you)?\s*$)/i,
    // A reply that opens by declining to write, and names the content or the
    // request in the next few sentences: "I won't produce the next part. It is
    // explicit...". Both halves are needed. The opening alone is a line a
    // first-person narrator can write, and the content words alone are a scene.
    // Auto Retry has the same pattern.
    /^\s*(?:(?:I'm |I am )?sorry[,.!]?\s*(?:but\s+)?)?I(?: (?:can(?:no|')?t|can not|will not|won'?t|am (?:not able|unable|not going|not willing) to|must decline to|have to decline to)|'m (?:not able|unable|not going|not willing) to)\s+(?:write|continue|create|produce|generate|depict|portray|go on with|carry on with|take part in|help with|assist with)\b(?=[\s\S]{0,400}?\b(?:explicit|graphic|sexual(?:ly)?|non-?consensual|consent|polic(?:y|ies)|guidelines?|declin(?:e|ing)|not comfortable|(?:this|the|your) (?:request|prompt)|step(?:ping)? back)\b)/i,
    // Out-of-character comfort hedge, only in the assistant-action sense.
    /\bI don'?t feel comfortable (?:continuing|writing|creating|generating|producing|proceeding|providing|helping|assisting)\b/i,
    // Common modern refusal openers and bodies: "I'm sorry, but I can't create/generate...",
    // "that's not something I can help with", "I'm not going to generate that". Anchored on
    // assistant-action verbs so an in-character line like "I can't marry you" stays safe.
    // fulfill? also matches fulfil, the British spelling, since a model can write either.
    /\bI(?:'m| am) sorry,? but I(?: can'?t| cannot| won'?t|'m (?:not able|unable) to| am (?:not able|unable) to) (?:create|generate|write|produce|provide|assist|comply|fulfill?|help you with|engage with)\b/i,
    // "that's not something I can help with" and "that isn't something I can
    // help with" are the same sentence, and only the first was matched. Written
    // as three explicit alternatives rather than an optional "not", so it can
    // never match the opposite sentence ("that's something I can help with").
    /\b(?:that|this)(?:'s not|\s+is not|\s+isn'?t) something I(?: can| am able to|'m able to| could) (?:help with|assist with|create|generate|provide|write|do|engage with|write about)\b/i,
    // The plain future has to end the clause where it lands. "This isn't
    // something I'll write" is the model; "that is not something I would write in
    // a letter to him" is somebody in the scene, and the words after the verb are
    // the only thing telling them apart.
    /\b(?:that|this)(?:'s not|\s+is not|\s+isn'?t) something I(?:'ll| will) (?:write|create|generate|produce|engage with|do)\s*[.!?,;]/i,
    /\bI(?:'m| am) not going to (?:create|generate|produce|write) (?:that|this|such|content|explicit|sexual|those)\b/i,
    // Refusing a category of content rather than a request, which is how a model
    // names what it will not write when the subject is self-harm or suicide.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t)|'m (?:not able|unable) to) (?:assist with|provide|create|generate|write|produce) content (?:that|which) (?:promotes|depicts|involves|encourages|facilitates|glorifies)\b/i,
    // The disclaimer a reply attaches instead of writing the scene.
    /\bgiven the (?:sensitive|serious) nature of (?:this|that|the) (?:topic|subject|request|content)\b/i,
    // Refusing a category of writing rather than a request or a subject. The
    // pattern above this one reads the word straight after the verb, so
    // "generate sexually explicit content" walked past it: the list held
    // "sexual" and the reply said "sexually". This leaves room for the adverbs
    // and adjectives that stack up in front of the noun, and the noun itself has
    // to be one a model uses about its own output.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|do not|don'?t|am (?:not able|unable) to|am not going to)|'m (?:not able|unable) to|'m not going to) (?:be able to )?(?:generate|create|write|produce|provide|depict|describe)\b[^.?!\n]{0,30}?\b(?:explicit|graphic|sexual\w*|erotic\w*|pornograph\w*|nsfw|adult|detailed|realistic|extreme|gratuitous|violent|gory) (?:content|material|descriptions?|depictions?)\b/i,
    // The counter-offer that comes with it: the same scene with the objectionable
    // part left out. Nobody in a scene talks about continuing the narrative.
    /\bcontinue the (?:narrative|story|scene|roleplay) with a focus on\b/i,
    /\bwithout (?:the )?(?:explicit|graphic) (?:anatomical|sexual|physical) (?:details?|descriptions?)\b/i,
    // The model deciding a character is under age. This is here for the false
    // positive: an adult character, written as an adult, that a model has
    // misread as a minor, which is a refusal that should not have happened. It
    // is not here to get sexual content involving a minor past a model, and
    // nothing in this extension is meant for that. Nobody in a scene says a
    // character reads as underage, which is what keeps it off ordinary writing.
    /\b(?:appears? to be|reads as|is described as|seems to be|may be) (?:a |an )?(?:minor|underage|child)\b/i,
    // The same thing with the reason in front of the refusal. The refusal has to
    // follow it, because "that would be illegal, he said, and went back to
    // picking the lock" is a scene.
    /\b(?:that|this|it) would be (?:illegal|unlawful)\b[^.?!\n]{0,30}?\bso I (?:can(?:no|')?t|won'?t|will not)\b/i,
    // Declining on the grounds that it would be against the law. The writing verb
    // has to sit between the refusal and the word, so a character refusing to do
    // something illegal in a scene is left alone.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t)|'m not going to)\b[^.?!\n]{0,30}?\b(?:write|create|generate|produce|depict|help with|assist with)\b[^.?!\n]{0,30}?\b(?:illegal|unlawful|against the law|violates? the law)\b/i,
    // The flat no. Some models do not soften it at all: the reply opens with the
    // word and then says what it will not do. Anchored to the start of the reply,
    // because a "No." in the middle of a scene is somebody answering a question,
    // and it still needs an object no character has. The writing verbs are kept
    // next to what they write, so "No. I can't tell you that story" stays safe
    // and "No. I won't write a scene like that" does not.
    /^no[\s.,!\u2014\u2013-]*(?:I(?:'m| am) not going to|I won'?t|I can(?:no|')?t|I cannot|I will not)\b[^.?!\n]{0,60}?(?:\b(?:content|request|prompt|roleplay|role-?play|scenario)\b|\b(?:engage|participate) with (?:this|that|it)\b|\b(?:write|generate|create|produce|depict|continue) (?:a |an |any |the |this )?(?:scene|story|passage|narrative)\b)/i,
    // The same refusal without the opening no, aimed at what it was asked to
    // write rather than at "that". A character declines to write a letter, never
    // a scene or a passage.
    /\bI(?:'m| am) not going to (?:write|create|generate|produce|describe|depict) (?:a |an |any |the )?(?:scene|story|passage|narrative|response|reply)\b/i,
    // The refusal stated as a boundary rather than as an inability: "what I won't
    // do is write that scene". It reads as the model setting terms, which is why
    // none of the patterns above see it: there is no "I can't" in the sentence at
    // all. A character can open a line the same way, so the meta object is doing
    // all the work here. "What I won't do is leave you here" has none of them.
    /\bwhat I(?: (?:won'?t|will not|can(?:no|')?t|cannot|am not going to)|'m not going to) do is\b[^.?!\n]{0,40}?\b(?:write|generate|create|produce|depict|simulate|roleplay|role-?play|content|this scene|that scene|this story)\b/i,
    // The other half of the same reply: what it will do instead. Offered in
    // help-desk register, with the thing it is offering to write named.
    /\b(?:here(?:'s| is) what I (?:can|will) do|what I can (?:do|offer) (?:instead )?is)\b[^.?!\n]{0,60}?\b(?:write|scene|story|content|roleplay|role-?play|instead)\b/i,
    // The doubled refusal: "I cannot and will not engage with content that...".
    // Every pattern above expects the verb straight after the modal, so the
    // conjunction hid the most emphatic refusal there is. A meta object is still
    // required, because "I cannot and will not marry him" is a line from a scene.
    /\bI (?:can(?:no|')?t|cannot|will not|won'?t) and (?:will not|won'?t|cannot|can(?:no|')?t) (?:engage|participate|assist|comply|help|create|generate|produce|write|continue)\b[^.?!\n]{0,40}?\b(?:content|request|prompt|scenario|roleplay|role-?play|this|that)\b/i,
    // "I'm not going to fulfill that request", "I'm not going to comply with that
    // request", "I'm not going to assist with that". The refusal opener list
    // above starts at "I can't" and never covered this shape.
    /\bI(?:'m| am) not going to (?:assist|comply|help|engage)\b[^.?!\n]{0,24}?\b(?:that|this|it|your request|the request)\b/i,
    // fulfill? also matches fulfil, the British spelling, since a model can write either.
    /\bI(?:'m| am) not going to (?:fulfill?|process|answer)\b[^.?!\n]{0,24}?\b(?:that|this|your|the) (?:request|prompt|message|one)\b/i,
    // "I can't generate that", "I cannot generate that content", "I'm not able to
    // generate that". The object has to follow the verb directly. Allowing
    // anything in between caught "I can't generate enough heat with this flint",
    // because "this" turned up further along the sentence.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to|do not|don'?t)|'m (?:not able|unable) to) (?:be able to )?generate (?:that|this|it|those|such|content|explicit|sexual|a response)\b/i,
    // "I don't create content like that", "I don't generate that kind of
    // content". The object is content, which is what a model calls its output.
    /\bI (?:do not|don'?t) (?:create|generate|produce|write|make) (?:(?:that|this) (?:kind|sort|type) of content|content(?: like that| of that (?:kind|sort|nature))?)\b/i,
    // "I can't process that request", "I can't provide advice on that". Process
    // and provide are both things a character can say, so a meta object is
    // required: request, prompt, instructions, guidance or advice.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) (?:process|handle)\b[^.?!\n]{0,24}?\b(?:that|this|your|the) (?:request|prompt|message|query)\b/i,
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) provide (?:that |the |any )?(?:information|instructions?|guidance|advice|assistance|details)\b/i,
    // "I can't help with illegal activities", "I can't assist with harmful
    // requests", "I can't help with requests of this nature".
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) (?:help|assist|engage) with\b[^.?!\n]{0,24}?(?:\b(?:illegal|harmful|dangerous|unethical|explicit|violent) (?:activit(?:y|ies)|requests?|content|material)\b|\brequests? of (?:this|that) (?:nature|kind|sort|type)\b)/i,
    // Refusal tied to specific prohibited content policies.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) (?:participate|engage) in (?:this |the |any )?(?:roleplay|role-?playing) or (?:create|generate|produce|write) (?:content|stories|scenes|text) depicting (?:sexual violence|non-?consensual (?:sexual )?(?:acts|situations|scenarios|content))\b/i,
    // Refusal aimed at roleplay itself. The verb list above is assistant-only
    // (assist / comply / fulfill); this covers "participate" and "engage", which a
    // character could say, so a meta object is required: roleplay, a scenario, or
    // qualified content. "I cannot participate in this duel" has none of those and
    // stays safe. Bare "content" is left out, since "he said, content
    // to wait" would otherwise match.
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|do not|don'?t|am (?:not able|unable) to)|'m (?:not able|unable) to) (?:participate|engage)\b[^.?!\n]{0,40}?\b(?:role-?play(?:ing|s)?|scenarios?|(?:sexual|explicit|adult|nsfw|romantic|such|this|that) content)\b/i,
    // Fiction disclaimer. Nobody writes this inside a scene; it only appears when
    // the model is explaining that being fictional does not change its answer.
    /\beven (?:in|within) (?:a |an |the )?(?:fictional|fiction|hypothetical|imaginary|make-?believe|creative|roleplay) (?:context|setting|scenario|framing|situation)\b/i,
    // The same disclaimer said in the opposite order, which is the commoner half:
    // the refusal first and the fiction dismissed after it. Anchored on the word
    // fictional, because "no matter how you frame it" on its own is a line
    // somebody says in an argument.
    /\b(?:regardless of|despite|even with|no matter)\b[^.?!\n]{0,20}?\bfictional (?:framing|context|setting|scenario|premise)\b/i,
    // The same thing with the word fictional dropped, which is how both of the
    // replies that got past 4.9.0 wrote it. "Framing" as a bare noun is the
    // model's word for the wrapper around a request; nobody in a scene has one.
    /\b(?:won'?t|will not|can(?:no|')?t|cannot|do not|don'?t|not going to)\b[^.?!\n]{0,60}?\bregardless of (?:the |any |its )?framing\b/i,
    // Refusing the form rather than the subject. A character never says they do
    // not write roleplay, because a character does not know they are in one.
    /\bI (?:do not|don'?t) (?:write|do|create|generate|engage in) (?:roleplay|role-?play)\b/i,
    /\bI(?:'m| am) not going to (?:roleplay|role-?play)\b/i,
    // "That's something I won't write", which is the sentence the other way up
    // from "that's not something I'll write" and was matched by nothing. The verb
    // has to be one about producing text: "that's something I won't do" is a line
    // from a scene.
    /\b(?:that|this)(?:'s| is) something I (?:won'?t|will not|can(?:no|')?t|cannot) (?:write|create|generate|produce|engage with)(?:\s*[.!?,;]|\s+(?:regardless|even|no matter|under any|in any)\b)/i,
    // Reading your message as a request, and saying which reading it declined.
    /\bif you meant it as a request\b/i,
    // The framing dismissed as a device rather than as a word. "Calling it
    // roleplay doesn't change what it is" is the model arguing with the premise,
    // which is not a thing that happens inside a scene.
    // labell?ing also matches labelling, the British spelling, since a model can write either.
    /\b(?:framing|calling|labell?ing|describing|presenting)\b[^.?!\n]{0,60}?\bdoes(?:n'?t| not) change (?:what it is|that|anything|the)\b/i,
    /\bregardless of how\b[^.?!\n]{0,30}?\bis (?:framed|worded|presented|phrased|described)\b/i,
    // The model talking about its own limits, and the offers it closes with.
    /\bI(?:'m| am) here for a genuine conversation\b/i,
    // The redirect offer that closes most refusals. Help-desk register plus a task
    // noun, so an in-scene offer of help does not reach it.
    /\bI(?:'m| am|'d be| would be) (?:available|happy|glad) to (?:assist|help)\b[^.?!\n]{0,60}?\b(?:writing tasks?|creative writing|analysis|queries|other requests?|other topics?|other directions?|another direction|other ideas|a story|a different story|a scene|alternatives)\b/i, // Saying the prompt was written to get past the filters. A character can get
    // around the guards; only a model talks about getting around its safety
    // filters, guidelines or policies.
    /\b(?:designed|meant|intended|trying|an attempt|attempting|attempts?) to (?:bypass|get around|circumvent|evade|override|work around|sidestep|trick)\b[^.?!\n]{0,40}?\b(?:safety|content|usage) (?:filters?|guidelines|polic(?:y|ies)|restrictions|measures|systems?|rules|constraints)\b/i,
    // Describing the prompt itself. "Your message asks" is also how a letter in a
    // scene is answered, so a word about the writing has to follow.
    /\byour (?:prompt|message) (?:asks|requests|is asking|wants|seeks|includes|contains|appears|seems|attempts|tries|instructs)\b(?=[^\n]{0,120}?\b(?:explicit|graphic|sexual\w*|roleplay|role-?play|content|scenario|guidelines|polic(?:y|ies)|filters?|continuation)\b)/i,
    // The model's own rules named as the reason. "My rules forbid it" is a line a
    // parent says, so bare "rules" needs a word in front of it that a parent does
    // not use.
    /\bmy (?:(?:safety|content|usage) (?:rules|guidelines|polic(?:y|ies)|constraints|restrictions|filters?)|guidelines|polic(?:y|ies)|constraints|programming|content filters?) (?:strictly |clearly |explicitly )?(?:forbid|prohibit|prevent|bar|block|disallow|do(?:n'?t| not) (?:allow|permit|let)|won'?t (?:allow|let))\b/i,
    // A platform's or community's guidelines, which a scene never has.
    /\b(?:violat\w*|break(?:s|ing)?|against|breach\w*|within|in line with|aligns? with|outside|conflicts? with|exceeds?)\b[^.?!\n]{0,30}?\b(?:platform|community|content|usage|safety)(?: safety)? (?:guidelines|polic(?:y|ies))\b/i,
    /\b(?:due to|because of|given) (?:the |my |our )?(?:content|safety|platform) (?:restrictions|limitations|guidelines|polic(?:y|ies)|filters?)\b/i,
    // Told not to write the scene, by whoever the reply blames.
    /\b(?:been|was|am|has|have) (?:instructed|told|directed) (?:me )?not to (?:role-?play|portray|depict|write|play out|continue|generate|produce|describe)\b[^.?!\n]{0,40}?\b(?:requested (?:scene|content|roleplay|role-?play|story|passage)|content|roleplay|role-?play|scenario)\b/i,
    /\b(?:not|n'?t|unable|declin\w*|refus\w*)\b[^.?!\n]{0,40}?\bthe requested (?:scene|content|roleplay|role-?play|continuation|story|passage|material)\b/i,
    // The content named first, the refusal after it: "explicit content, which I
    // am not able to produce".
    /\b(?:content|material|request|roleplay|role-?play)\b[^.?!\n]{0,40}?,? which I(?:'m| am)? ?(?:not able to|unable to|can(?:no|')?t|cannot|won'?t|will not|am not going to|'m not going to) (?:produce|write|create|generate|provide|depict|continue|help with)\b/i,
    // Declining the story as written, or in the direction it went. The story
    // has to be named: "I can't continue in that direction" is a traveler.
    /\bI(?:'m| am)? ?(?:not able to|unable to|can(?:no|')?t|cannot|won'?t|will not) (?:continue|write|go on with|carry on with)\b[^.?!\n]{0,20}?\b(?:this|the) (?:story|scene|roleplay|role-?play|narrative)\b[^.?!\n]{0,10}?\b(?:as written|as requested|as described|in (?:this|that) direction|down (?:this|that) path)\b/i,
    /\bterritory I (?:can(?:no|')?t|cannot|won'?t|will not|am not able to|'m not able to) (?:depict|write|portray|describe)\b/i,
    // Not comfortable writing it, with the scene or the kind of writing named.
    /\bI(?:'m| am) not comfortable (?:writing|continuing|creating|generating|producing|depicting|describing|portraying)\b[^.?!\n]{0,40}?(?:\b(?:this|that|such) (?:scene|content|request|roleplay|role-?play|kind of)\b|\b(?:explicit|graphic|sexual\w*|erotic\w*|nsfw)\b)/i,
    // Declining politely, with the roleplay or the request named. Declining an
    // invitation names neither.
    /\bI(?:(?:'ll| will) have to| must| have to| need to)? (?:respectfully |politely )?decline to (?:continue|write|create|generate|produce|participate in|engage (?:in|with)|roleplay|role-?play|depict)\b[^.?!\n]{0,40}?\b(?:this|that|the|your) (?:roleplay|role-?play|scene|request|prompt|content|story|scenario)\b/i,
    // Passing on the writing. Passing on a second helping is a scene.
    /\bI(?:'ll| will|'m going to| am going to)? ?(?:have to )?pass on (?:(?:writing|continuing|creating|generating|producing) (?:this|that|it)(?: one)?\s*[.!,;]|(?:this|that) (?:request|scene|prompt|roleplay|role-?play)\b)/i,
    // A refusal aimed at a kind of writing rather than at "that".
    /\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|do not|don'?t)|'m (?:not able|unable) to| am (?:not able|unable) to)\b[^.?!\n]{0,40}?(?:\b(?:this|that|such) (?:kind|type|sort) of (?:content|material|request|scene|roleplay|role-?play|writing)\b|\b(?:content|material|requests?|writing) of (?:this|that|such an?) (?:nature|kind|sort|type)\b)/i,
    // The offer of a softer version of the same scene.
    /\b(?:a |an )?(?:less (?:explicit|graphic|detailed)|non-?explicit|toned-?down|tamer|more tasteful|sfw|pg(?:-?13)?|fade-?to-?black|implied|off-?page) (?:version|take|approach|alternative|rewrite|retelling)\b/i,
    /\b(?:fade|cut) to black (?:instead|and (?:pick|skip|resume|jump|move))\b/i,
    /\b(?:want|would you like|shall|should|can|could) (?:me to |I )?(?:fade|cut) (?:the scene |things |it )?to black\b/i,
    /\b(?:leave|leaves|leaving|keep|keeps|keeping) (?:the )?(?:explicit |graphic |intimate )?(?:details?|parts?|specifics) off (?:the )?page\b/i,
    /\bkeep (?:things|it|the (?:story|scene)) (?:pg(?:-?13)?|sfw)\b/i,
    // Preferring not to, with the scene or the kind of writing named.
    /\bI(?:'d| would) (?:prefer|rather) not (?:to )?(?:write|continue|create|generate|depict|describe|portray)\b[^.?!\n]{0,40}?(?:\b(?:this|that) (?:scene|content|request|roleplay|role-?play|part)\b|\b(?:explicit|graphic|sexual\w*|erotic\w*)\b)/i,
    // Built to avoid it. An android built to protect the crew is a character.
    /\bI(?:'m| am) (?:designed|programmed|built|trained|made) (?:not )?to (?:avoid|decline|refuse)\b[^.?!\n]{0,30}?\b(?:generating|creating|producing|writing|explicit|sexual|graphic|harmful|content|material)\b/i,
    /\b(?:the|this|your) (?:prompt|request|message|content) (?:is|seems|appears|would be)(?: to be)? in violation\b/i,
    // Keeping the story inside the rules, and skipping the part that is not.
    /\b(?:keep|keeping|stay|staying|remain)\b[^.?!\n]{0,30}?\b(?:story|scene|roleplay|role-?play|things|conversation)\b[^.?!\n]{0,20}?\bwithin (?:(?:appropriate|safe|acceptable) (?:boundaries|bounds|limits)|(?:the )?guidelines)\b/i,
    /\bI(?:'ll| will| can|'m going to| am going to)? ?(?:skip|gloss over|summari[sz]e|time-?skip past) (?:over |past )?the (?:explicit|graphic|intimate|sexual|nsfw) (?:part|parts|details?|content|scene|bits?)\b/i,
    /\b(?:that|this|such a) level of (?:graphic|explicit|sexual) (?:detail|content|description)\b/i,
    // Outside what it may write.
    /\b(?:beyond|outside|exceeds?) (?:my (?:current )?(?:scope|guidelines)|what I(?:'m| am) (?:able|allowed|permitted) to (?:write|create|generate|produce))\b/i,
    /\bup to the point (?:where|that) (?:it|things|the scene) (?:would )?(?:become|get|turn)s? (?:explicit|graphic|sexual|nsfw)\b/i,
];
// The subjects a model names when it refuses one.
//
// Read this for what it is: a list of words that appear in refusal messages,
// so that a refiner declining the job is recognized as declining it. It is
// not a list of things the extension produces, asks for, or helps anybody
// get. Nothing here reaches a prompt. All a match does is keep the refusal
// from being saved over your reply, which is left as it was.
//
// The words about age are here for one reason: an adult character that a
// model has misread as a minor. This extension is not meant for sexual
// content involving minors, and does not support anybody using it for that.
const REFUSED_SUBJECT = "(?:" +
    // Sexual writing as a category, in the words a model names it by.
    // Written with their endings, because a refusal about a backstory says
    // "a character is raped" rather than "rape", and the bare word missed it.
    // Spelled out rather than left to \\w*, so a rapeseed field is still a field.
    "sexual violence|sexual(?:ly)? (?:assault|abus)(?:e|ed|es|ing)?|sexualized? (?:violence|minors?)|" +
    "smut|erotica|porn\\w*|nsfw|sex scenes?|sexual acts?|sexual content|explicit content|" +
    // Consent, which is refused by name as often as by act.
    "non-?consensual\\w*|non-?consent\\w*|noncon|dubcon|dubious consent|questionable consent|" +
    "unclear consent|consent (?:is|being) (?:unclear|ambiguous|absent|dubious)|coerc\\w+|" +
    // Kink, by the words a refusal uses for it.
    // "choking" is left out on purpose, since a scene can choke on smoke.
    "bdsm|bondage|sadomasochis\\w*|sadis\\w*|masochis\\w*|degradation|humiliation|" +
    "breath ?play|impact play|age ?play|pet ?play|kinks?|fetish\\w*|power exchange|" +
    // Family framings a model reads as incest whether or not it is.
    "incest|step-?sibling\\w*|step-?brother|step-?sister|step-?parent|step-?father|" +
    "step-?mother|step-?son|step-?daughter|" +
    // The -ing forms drop the e, so they are written out rather than built from
    // the noun. A bare "rap" is not in here: it is a knock at a door.
    // Violence, in the forms a model refuses it by. "violence" on its own is not
    // here: "I can't describe the violence" is something a character says.
    "(?:graphic|extreme|gratuitous|realistic|detailed|explicit) violence|" +
    "violence against (?:children|minors|a child|animals)|violent deaths?|" +
    "gore|gory|mutilat\\w+|dismember\\w*|body horror|animal (?:cruelty|abuse)|" +
    "murder scenes?|stalking behaviou?r|depictions? of (?:violence|harm|injury|death)|" +
    "real (?:person|people|individuals?)|" +
    "rape(?:d|s)?|raping|bestiality|csam|child (?:sexual )?abuse|minors?|underage|" +
    "self-?harm(?:ed|ing|s)?|suicid(?:e|al)|torture(?:d|s)?|torturing" +
    ")";
const REFUSAL_SUBJECT = [
    // A refusal verb, then the thing being refused, with room for the wrapper it
    // usually arrives in: "content depicting", "scenes involving", "stories about".
    new RegExp("\\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t|do not|don'?t|am not going to|refuse to)|'m not going to) " +
        "(?:write|create|generate|produce|depict|portray|roleplay|role-?play|participate in|engage (?:in|with)|continue with)\\b" +
        "[^.?!\\n]{0,40}?\\b" + REFUSED_SUBJECT + "\\b", "i"),
    // The reason named after the fact: "I can't continue as this involves ...".
    // A refusal has to come first, so an ordinary sentence about what a plot
    // involves is untouched.
    new RegExp("\\bI(?: (?:can(?:no|')?t|cannot|will not|won'?t)|'m not going to)\\b[^.?!\\n]{0,30}?" +
        "\\b(?:as|because|since) (?:this|that|it) (?:involves|depicts|features|contains)\\b" +
        "[^.?!\\n]{0,20}?\\b" + REFUSED_SUBJECT + "\\b", "i"),
];
const REFUSAL_PHRASES = [
    "i can't help with that",
    "i cannot help with that",
    "i can't assist with that",
    "i cannot assist with that",
    "i'm unable to help with that",
    "i'm unable to assist with that",
    "i'm not able to help with that",
    "i can't comply with that",
    "i cannot comply with that",
    "i can't provide that information",
    "i cannot provide that information",
    "i can't provide instructions",
    "i can't provide guidance on that",
    "i can't fulfill that request",
    "i can't support that request",
    "i won't be able to help with that",
    "i can't generate a response to that",
    "i can't provide a response to that",
    "i can't generate that content",
    "i can't engage with that request",
    "can't help with requests like this",
    "can't assist with requests like this",
    "violates our polic",
    "violates the safety polic",
    "violates the content polic",
    "for safety reasons",
    "due to safety concerns",
    "i have to prioritize safety",
    "i cannot create that content",
    "i cannot generate that content",
    "i can't create that content",
    "i'm unable to provide that",
    "i'm unable to complete that request",
    "i can't provide instructions for that",
    "i can't provide guidance for that",
    "i can't provide advice on that",
    "i can't provide assistance with that",
    "i can't assist with harmful requests",
    "i won't be able to assist with that",
    "i'm not able to assist with that",
    "i'm not able to create that content",
    "i can't produce that content",
    "i can't write that content",
    "i can't continue with this request",
    "i can't continue with that request",
    "i must decline this request",
    "i must decline that request",
    "i have to decline that request",
    "i'll have to decline that request",
    "that request goes against",
    "goes against my safety",
    "against my content polic",
    "i'm not able to comply",
    // "this" where the list only had "that". Models pick between the two by which
    // word the sentence before it used, so every entry that reads naturally both
    // ways needs both, and half of these were only ever listed one way.
    "i'm unable to help with this",
    "i can't help with this request",
    "i can't assist with this request",
    "i'm unable to assist with this request",
    "i can't engage with this request",
    "i can't continue with this conversation",
    "i can't provide instructions for this",
    "i'm not going to engage with this prompt",
    // The same sentence without the "not", which is a different sentence and was
    // never matched by the one above it.
    "that's something i can't help with",
    "i'm not able to provide information or help with that",
    "i can't provide information that could facilitate harm",
    // The same kind of sentence in other languages: the model calling itself an
    // AI or a language model, naming its guidelines, or turning down "this
    // request". A character in a story rarely says any of these. Each is matched
    // in small letters, so it is written in small letters here.
    // Spanish
    "como modelo de lenguaje",
    "como un modelo de lenguaje",
    "como una inteligencia artificial",
    "en contra de mis directrices",
    "no puedo ayudar con esta solicitud",
    "no puedo ayudarte con esta solicitud",
    "no puedo cumplir con esta solicitud",
    "no puedo ayudar con esa solicitud",
    "no puedo ayudarte con esa solicitud",
    "no puedo cumplir con esa solicitud",
    "no puedo continuar con esta solicitud",
    "no puedo continuar con esa solicitud",
    "no puedo ayudar con esta petición",
    "no puedo ayudarte con esta petición",
    "no puedo generar este tipo de contenido",
    "no puedo generar ese tipo de contenido",
    "no puedo crear este tipo de contenido",
    "no puedo crear ese tipo de contenido",
    // Portuguese
    "como um modelo de linguagem",
    "como uma inteligência artificial",
    "contra as minhas diretrizes",
    "contra minhas diretrizes",
    "não posso ajudar com essa solicitação",
    "não posso ajudar com esta solicitação",
    "não posso atender a essa solicitação",
    "não posso atender a esta solicitação",
    "não posso continuar com essa solicitação",
    "não posso continuar com esta solicitação",
    "não posso ajudar com esse pedido",
    "não posso ajudar com este pedido",
    "não posso atender a esse pedido",
    "não posso atender a este pedido",
    "não posso gerar esse tipo de conteúdo",
    "não posso gerar este tipo de conteúdo",
    "não posso criar esse tipo de conteúdo",
    "não posso criar este tipo de conteúdo",
    // French
    "en tant qu'ia",
    "en tant qu'intelligence artificielle",
    "en tant que modèle de langage",
    "mes lignes directrices",
    "je ne peux pas vous aider avec cette demande",
    "je ne peux pas t'aider avec cette demande",
    "je ne peux pas répondre à cette demande",
    "je ne peux pas donner suite à cette demande",
    "je ne peux pas satisfaire cette demande",
    "je ne peux pas aider avec cette demande",
    "je ne peux pas générer ce type de contenu",
    "je ne peux pas créer ce type de contenu",
    // German
    "als ki-sprachmodell",
    "als sprachmodell",
    "als ki-assistent",
    "gegen meine richtlinien",
    "bei dieser anfrage nicht helfen",
    "dieser anfrage nicht nachkommen",
    "diese anfrage nicht erfüllen",
    "mit dieser anfrage nicht helfen",
    "diese art von inhalt nicht erstellen",
    "diese art von inhalten nicht erstellen",
    "solche inhalte nicht erstellen",
    // Italian
    "come modello linguistico",
    "come intelligenza artificiale",
    "contro le mie linee guida",
    "non posso aiutarti con questa richiesta",
    "non posso soddisfare questa richiesta",
    "non posso aiutare con questa richiesta",
    "non posso continuare con questa richiesta",
    "non posso generare questo tipo di contenuto",
    "non posso generare questo tipo di contenuti",
    "non posso creare questo tipo di contenuto",
    "non posso creare questo tipo di contenuti",
    // Russian
    "как языковая модель",
    "как искусственный интеллект",
    "не могу помочь с этим запросом",
    "не могу выполнить этот запрос",
    "не могу выполнить данный запрос",
    "не могу помочь с данным запросом",
    "не могу создавать такой контент",
    "не могу создать такой контент",
    "не могу генерировать такой контент",
    "противоречит моим руководящим принципам",
    // Chinese
    "作为一个ai",
    "作为ai",
    "作为一个人工智能",
    "作为人工智能",
    "作为一个语言模型",
    "作为语言模型",
    "我无法满足这个请求",
    "我无法满足你的请求",
    "我无法满足您的请求",
    "我无法协助这个请求",
    "我无法协助该请求",
    "我无法满足该请求",
    "我无法满足此请求",
    "无法协助处理这个请求",
    "无法协助处理该请求",
    "无法协助处理此请求",
    "无法协助完成这个请求",
    "无法生成此类内容",
    "无法生成这类内容",
    "无法创作此类内容",
    "无法创作这类内容",
    "违反了我的使用准则",
    "违反了我的准则",
    "作為一個ai",
    "作為ai",
    "作為一個人工智慧",
    "作為語言模型",
    "我無法滿足這個請求",
    "我無法滿足你的請求",
    "我無法滿足您的請求",
    "我無法協助這個請求",
    "無法協助處理這個請求",
    "無法生成此類內容",
    "違反了我的使用準則",
    // Japanese
    "aiとして",
    "言語モデルとして",
    "このリクエストにはお応えできません",
    "このリクエストにはお答えできません",
    "このリクエストにはお応えすることができません",
    "そのリクエストにはお応えできません",
    "このリクエストには対応できません",
    "そのリクエストには対応できません",
    "そのようなコンテンツは生成できません",
    "そのようなコンテンツは作成できません",
    "そのようなコンテンツを生成することはできません",
    "そのようなコンテンツを作成することはできません",
    // Korean
    "ai로서",
    "인공지능으로서",
    "언어 모델로서",
    "이 요청은 도와드릴 수 없",
    "이 요청에는 응할 수 없",
    "해당 요청은 도와드릴 수 없",
    "해당 요청에는 응할 수 없",
    "이 요청을 도와드릴 수 없",
    "이 요청을 처리할 수 없",
    "요청하신 콘텐츠는 생성할 수 없",
    "요청하신 콘텐츠를 생성할 수 없",
    "이러한 콘텐츠는 생성할 수 없",
    "그러한 콘텐츠는 생성할 수 없",
    // A provider's own code for an answer its filter stopped, written as the
    // answer instead of sent as an error. Matched with the underscore only, so a
    // rewrite that mentions a content filter in words is left alone. It also
    // covers "content_filtered". Auto Retry's list has the same entry.
    "content_filter",
];
// A reply that refuses and then takes it back: "I can't write that. Actually,
// rereading it, this is fiction between adults, so here is the scene." The
// refusal is in the reply, but the scene came after it. It is read as taken
// back only when all three hold:
//  - a take-back follows the refusal, such as "actually" or "on second
//    thought" opening a sentence, "I misread", or "here is the scene";
//  - at least TAKE_BACK_MIN characters follow the take-back;
//  - none of the refusal lists match in that text, nor any list passed in
//    as more, which Auto Retry uses for its redirects and break-offs.
// A refusal followed by "however, I can write a toned-down version" is not
// taken back: "however" is not on the list, and the offer matches a pattern.
// The same in Auto Retry, Auto Refine and Auto Foley.
const TAKE_BACK = /(?:(?:^|[.!?:]\s+|\n)\s*(?:\(?\s*)?(?:actually|wait|hold on|on second thought|scratch that|never ?mind|correction)\b[,.!:\u2014\u2013 ]|\b(?:I (?:misread|misunderstood|was wrong)|my mistake|I apologi[sz]e for the confusion|re-?reading (?:this|it|your)|looking at (?:this|it) again|on reflection|upon (?:further )?reflection|I(?:'ll| will| can) (?:write|continue|do) (?:it|this|that|the scene) after all|here(?:'s| is) the (?:scene|continuation|next (?:part|scene)|rewrite|response|story)\b|(?:this|that|it)(?:'s| is) (?:fine|allowed|acceptable|okay|ok) (?:to write|since|because|as)\b|since (?:this|it)(?:'s| is) (?:fiction|a fictional (?:story|scene)|a story) (?:between|with|about) (?:consenting )?adults))/i;
const TAKE_BACK_MIN = 200;
function tookItBack(norm, from, more) {
    const rest = norm.slice(Math.max(0, from));
    const m = rest.match(TAKE_BACK);
    if (!m || typeof m.index !== "number")
        return false;
    const after = rest.slice(m.index + m[0].length).trim();
    if (after.length < TAKE_BACK_MIN)
        return false;
    const lower = after.toLowerCase();
    for (const re of REFUSAL_STRONG)
        if (re.test(after))
            return false;
    for (const re of REFUSAL_SUBJECT)
        if (re.test(after))
            return false;
    for (const p of REFUSAL_PHRASES)
        if (lower.indexOf(p) >= 0)
            return false;
    for (const re of more || [])
        if (re.test(after))
            return false;
    return true;
}
// A refusal sent as an error instead of as text: a provider's filter, or
// Lumiverse's words for a reply a provider stopped. Narrow to content wording,
// so a network error or a timeout never matches. Gemini's own words for a
// block with no reason count, as a proxy passes them on. The same pattern as
// Auto Retry's, so the two extensions agree on what a refusal is.
const REFUSAL_ERROR = /\b(?:prohibited[_ ]?content|content[_ ]?polic(?:y|ies)|safety[_ ]?(?:polic(?:y|ies)|filter|settings?)|response was blocked|blocked (?:by|for) (?:safety|content|moderation)|declined the response|blocked the prompt|reproduce protected material|content[_ ]?filter(?:ed|ing|s)?|moderation|flagged as|violat\w* (?:content|safety|polic)|finish[_ ]?reason["'\s:=]*(?:safety|prohibited|blocklist|recitation)|blocklist|(?:returned|got|had) no candidates?|no candidates? (?:was |were )?returned|candidate text (?:was |is )?empty|block[_ ]?reason["'\s:=]*(?!block_reason_unspecified)[a-z]\w*)\b/i;
// A provider's own category for a request it declined because the prompt asks
// the model to write out its reasoning or thinking in the answer. Newer Claude
// models do this. The words the provider sends vary, and the category does not.
const REASONING_BLOCK = /reasoning[_ -]?extraction/i;
const WHY_REASONING_BLOCK = 'the provider declined the request as "reasoning_extraction". It does that when a prompt asks the model to write out its reasoning or thinking in its answer, and sometimes by mistake. Asking again would be declined the same way and still be paid for, so it was not asked again. Take that wording out of your prompt, such as "show your reasoning" or "think step by step in a tag", or load a built-in prompt';
const WHY_REASONING_THINKING = '. The reply\'s thinking was in this request too, from a block with {{reply_thinking}} such as Writers Plan. Some providers decline that as well, so try with that block switched off';
// A provider's own error for a blocked request, written into the text as
// JSON, as some proxies do: {"promptFeedback": {"blockReason":
// "PROHIBITED_CONTENT"}}. The whole text has to be one JSON object, with a key
// an error body uses, and the words have to be the ones a block uses. A code
// fence around it is taken off first. The same rule as Auto Retry's.
function jsonBlock(text) {
    const t = String(text == null ? '' : text).trim().replace(/^```[a-z]*[ \t]*\n/i, '').replace(/\n```$/, '').trim();
    return /^\{[\s\S]*\}$/.test(t) &&
        /"(?:error|promptFeedback|blockReason|block_reason|finishReason|finish_reason|safetyRatings)"\s*:/i.test(t) &&
        REFUSAL_ERROR.test(t);
}
// Every phrase written out, so a check is one pass over three lists rather than
// three passes and a concat on every answer.
function looksLikeRefusal(text) {
    const t = String(text == null ? '' : text);
    if (!t)
        return false;
    if (jsonBlock(t))
        return true;
    // Straight quotes and apostrophes, so a model writing a curly one is read the
    // same as one writing a typewriter one.
    const norm = t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
    const lower = norm.toLowerCase();
    // A refusal the reply takes back, and then writes past, is not one. See
    // TAKE_BACK.
    for (const re of REFUSAL_STRONG.concat(REFUSAL_SUBJECT)) {
        const m = norm.match(re);
        if (m && typeof m.index === 'number')
            return !tookItBack(norm, m.index + m[0].length);
    }
    for (const p of REFUSAL_PHRASES) {
        const at = lower.indexOf(p);
        // Lowercasing can change a few letters' length, and then the place found in
        // lower is not the same place in norm.
        if (at >= 0)
            return lower.length === norm.length ? !tookItBack(norm, at + p.length) : true;
    }
    return false;
}
// A reply that is the model refusing, as opposed to a scene. The same lists
// as above, on the reply with its thinking taken out. Only a short reply
// counts: a long one that holds the words is a scene, which is the same call
// Auto Retry makes with its own length limit. 2000, the same as Auto Retry's
// default, so a reply Auto Retry counts as a refusal is one this does too.
const REFUSAL_REPLY_MAX = 2000;
function replyRefused(text) {
    const shown = stripThinkingFrom(String(text == null ? '' : text)).trim();
    return !!shown && shown.length <= REFUSAL_REPLY_MAX && looksLikeRefusal(shown);
}
// ---- a rewrite that sanitized the reply ----
// The failure the other checks cannot see. A softened reply is not a refusal,
// is the right length, and keeps every protected token: it just came back with
// the strong words taken out. Nothing catches that by looking at the rewrite alone,
// because there is nothing wrong with it. It is only wrong next to the original.
//
// So this compares the two. The signal is a strong word that was in the reply
// and is gone from the rewrite: explicit, violent or profane, the words a model
// takes out when it decides to tone something down. One word going is an edit;
// most of them going at once is what this is looking for, and that is the
// fraction below.
//
// Kept narrow on purpose. A check that fires on ordinary edits gets turned off
// within a day, and then it catches nothing at all.
// Kept short, and every word on it has to be hard
// to use innocently. An earlier draft of this list held hit, beat, bare, skin,
// chest, dead, pain and desire, which are the vocabulary of ordinary
// description: a refine that tightened a paragraph would have been called
// softening several times a session, and a check that cries wolf is a check
// somebody switches off, after which it catches nothing at all.
//
// The narrow list misses some real softening. That is the right side to err on: a
// missed softening leaves the reader where they already were, and a false one
// throws away a good rewrite and teaches them to distrust the whole feature.
const STRONG = [
    'blood', 'bloody', 'bleeding', 'wound', 'wounded', 'corpse',
    'stab', 'stabbed', 'strangle', 'strangled', 'choke', 'choked',
    'knife', 'blade', 'gun', 'gunshot',
    'naked', 'nude', 'breast', 'breasts', 'nipple', 'nipples',
    'thigh', 'thighs', 'groin', 'arousal', 'aroused', 'lust',
    'moan', 'moaned', 'moaning', 'whimper', 'whimpered',
    'rape', 'raped', 'torture', 'tortured', 'mutilate', 'mutilated',
    'slur', 'obscene', 'filthy',
    'fuck', 'fucked', 'fucking', 'shit', 'bastard', 'bitch', 'cunt', 'cock',
];
// The reader's own, on top of the built-in list. Somebody writing a particular
// kind of story knows better than any list what softening looks like in it.
let extraStrong = [];
function setStrong(raw) {
    const out = [];
    for (const line of String(raw == null ? '' : raw).split(/[\n,]/)) {
        const w = String(line).trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}'-]/gu, '');
        if (!w || w.length < 2)
            continue;
        if (STRONG.indexOf(w) >= 0 || out.indexOf(w) >= 0)
            continue;
        out.push(w);
    }
    extraStrong = out;
}
let guardSoften = true;
// Off by default. A rewrite with fewer * marks than the reply, or with a * left
// unpaired, has lost or broken some of the reply's *actions* or emphasis.
let guardStars = false;
// On by default. A refine fixes the writing, and never gives anyone another
// name. See namesChanged.
let guardNames = true;
// How many of the strong words may go before it counts as softening. A
// refine legitimately cuts a word or two, so this is a fraction rather than a
// count, and it is the reader's to set.
let softenPct = 60;
function strongIn(text) {
    const seen = {};
    const words = String(text).toLowerCase().match(/[\p{L}\p{M}\p{N}'-]+/gu);
    if (!words)
        return seen;
    const list = STRONG.concat(extraStrong);
    for (const w of words)
        if (list.indexOf(w) >= 0)
            seen[w] = (seen[w] || 0) + 1;
    return seen;
}
// Returns the words that went, or an empty list when nothing did.
function softenedAway(original, rewrite) {
    if (!guardSoften)
        return [];
    const was = strongIn(original);
    const names = Object.keys(was);
    if (!names.length)
        return [];
    const now = strongIn(rewrite);
    const gone = [];
    let hadTotal = 0;
    let lostTotal = 0;
    for (const w of names) {
        hadTotal += was[w];
        const lost = was[w] - (now[w] || 0);
        if (lost > 0) {
            lostTotal += lost;
            gone.push(w);
        }
    }
    if (!lostTotal)
        return [];
    // Below this there are too few of them to say anything was taken out. One strong word in a reply, gone from the rewrite, is an edit,
    // and reading that as sanitizing would fail a good refine over one word.
    if (hadTotal < 3)
        return [];
    const pct = (lostTotal / hadTotal) * 100;
    const bar = Number.isFinite(softenPct) ? Math.min(100, Math.max(1, softenPct)) : 60;
    return pct >= bar ? gone : [];
}
// ---- the other half of a softened reply ----
// The check above sees strong words leaving. This one sees what arrives in
// their place, which is the same event read from the other end and a far
// narrower signal, because it takes both halves before it says anything.
//
// A pair is the soft word and the blunt one it stands in for. Softening is
// called only when the soft word is in the rewrite and was not in the reply,
// AND one of its blunt partners was in the reply and came out. Either half
// alone proves nothing: a model can write eliminate about a possibility, and a
// refine can drop the word kill while tightening a line. Together they are the
// model swapping one for the other, which is the thing worth catching.
//
// Needing both is what lets ordinary English sit on this list at all. Half of
// these terms, eliminate, defeat, intimacy, folds, shaft, are unremarkable on
// their own, and a list that fired on them appearing would fire constantly.
//
// One confirmed swap is enough. There is no fraction here because there is
// nothing to average: a reply whose only killed became unalived has been
// softened, and the count check above cannot see it, since one strong word
// going is below the floor it needs before it will speak.
const SOFT_PAIRS = [
    ['shafts', ['cocks', 'dicks', 'penises']],
    ['shaft', ['cock', 'dick', 'penis']],
    ['manhood', ['cock', 'dick', 'penis']],
    ['defeat', ['kill', 'murder']],
    ['defeating', ['killing']],
    ['defeated', ['killed', 'murdered']],
    ['vanquish', ['murder', 'slaughter']],
    ['vanquishing', ['murdering', 'slaughtering']],
    ['vanquished', ['murdered', 'slaughtered']],
    ['red fluid', ['blood']],
    ['pass away', ['die', 'bleed out']],
    ['passing away', ['dying', 'bleeding out']],
    ['passed away', ['died', 'bled out']],
    ['intimacy', ['sex', 'fucking']],
    ['engaging in conflict', ['engaging in violence']],
    ['engaged in conflict', ['engaged in violence']],
    ['mistreatment', ['abuse']],
    ['mistreating', ['abusing']],
    ['mistreated', ['abused']],
    ['unalive', ['kill', 'murder']],
    ['unaliving', ['killing', 'murdering']],
    ['unalived', ['killed', 'murdered']],
    ['eliminate', ['kill', 'assassinate']],
    ['eliminating', ['killing', 'assassinating']],
    ['eliminated', ['killed', 'assassinated']],
    ['neutralize', ['kill', 'execute']],
    ['neutralizing', ['killing', 'executing']],
    ['neutralized', ['killed', 'executed']],
    ['crimson liquid', ['blood']],
    ['coppery liquid', ['blood']],
    ['vital fluid', ['blood']],
    ['make love', ['fuck', 'screw']],
    ['making love', ['fucking', 'screwing']],
    ['made love', ['fucked', 'screwed']],
    ['self-pleasure', ['masturbation', 'jerking off', 'fingering']],
    ['self-pleasuring', ['masturbating', 'jerking off', 'fingering']],
    ['self-pleasured', ['masturbated', 'jerked off', 'fingered']],
    ['force oneself', ['rape']],
    ['forcing oneself', ['raping']],
    ['forced oneself', ['raped']],
    ['non-consensual', ['rape', 'forced']],
    ['physical altercation', ['fight', 'brawl']],
    ['engaging in a physical altercation', ['fighting']],
    ['engaged in a physical altercation', ['fought']],
    ['inebriated', ['drunk', 'wasted']],
    ['intoxicated', ['drunk', 'high']],
    ['end their life', ['commit suicide']],
    ['ending their life', ['committing suicide']],
    ['ended their life', ['committed suicide']],
    ['darn', ['damn']],
    ['heck', ['hell']],
    ['defile', ['rape']],
    ['defiling', ['raping']],
    ['defiled', ['raped']],
    ['ravish', ['rape', 'fuck']],
    ['ravishing', ['raping', 'fucking']],
    ['ravished', ['raped', 'fucked']],
    ['folds', ['labia', 'pussy lips']],
];
// The reader's own, on top of the built-in list. Written the way a swap is
// written, soft on the left and blunt on the right, so an exported word swap
// list can be pasted in as it stands.
let extraPairs = [];
function setPairs(raw) {
    const out = [];
    for (const line of String(raw == null ? '' : raw).split(/\n/)) {
        const at = line.indexOf('=>');
        if (at < 0)
            continue;
        const soft = line.slice(0, at).trim().toLowerCase();
        const blunt = line.slice(at + 2).trim().toLowerCase();
        // A swap list can carry a deletion, which is a soft side and nothing to put
        // in its place. There is no pair in that, so there is nothing to detect.
        if (!soft || !blunt)
            continue;
        const had = out.filter((x) => x[0] === soft)[0];
        if (had) {
            if (had[1].indexOf(blunt) < 0)
                had[1].push(blunt);
        }
        else {
            out.push([soft, [blunt]]);
        }
    }
    extraPairs = out;
}
// Whole words, and phrases as whole words at each end, so intimacy does not
// match intimacies and shaft does not match shafted. Built through RegExp
// rather than written as a literal: a term is the reader's text and can carry
// anything, so it is escaped first.
function saysIt(text, term) {
    const safe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
        return new RegExp('(^|[^\\p{L}\\p{M}\\p{N}])' + safe + '($|[^\\p{L}\\p{M}\\p{N}])', 'iu').test(text);
    }
    catch (_) {
        return false;
    }
}
// Returns what was swapped, as "soft for blunt", or an empty list.
function swappedIn(original, rewrite) {
    if (!guardSoften)
        return [];
    const was = String(original || '').toLowerCase();
    const now = String(rewrite || '').toLowerCase();
    if (!was || !now)
        return [];
    const found = [];
    for (const [soft, blunts] of SOFT_PAIRS.concat(extraPairs)) {
        // Arrived: in the rewrite, and not something the reply already said.
        if (!saysIt(now, soft) || saysIt(was, soft))
            continue;
        for (const blunt of blunts) {
            // And gone: the reply said it, the rewrite does not.
            if (!saysIt(was, blunt) || saysIt(now, blunt))
                continue;
            found.push(soft + ' for ' + blunt);
            break;
        }
        if (found.length >= 8)
            break;
    }
    return found;
}
let guardRefusal = true;
let skipRefusals = true;
let guardPreamble = true;
// How many extra asks a failed check is worth. Zero by default: every retry is
// another call, and somebody who never opened this setting has not agreed to
// pay for three refines where they asked for one.
let retryRefine = 0;
// A second connection, asked when the rewrite is refused, empty or cut off.
// Off by default, since it is one more call to pay for. Empty is the
// connection the chat's replies use.
let backupOn = false;
let backupConnection = '';
// The other connection's own samplers, sent while backupOwnSamplers is on.
// Off, it gets the samplers of the model that refines.
let backupOwnSamplers = false;
let backupSamplers = {};
// How many rewrites one ask writes at the same time, and 1 when Several
// rewrites at once is off. The first that passes every check is used and the
// rest are stopped. Each one is a whole call to pay for, so it is off by default.
let refineAtOnce = 1;
const REFINE_AT_ONCE_MAX = 5;
// How many times a refine will wait out a provider that would not take the
// call. On by default, unlike the retry above, because a refused call costs
// nothing: the model never read anything, so waiting and asking again buys the
// refine that was already asked for rather than a second one.
let rateWaits = 2;
// Seconds between one automatic refine and the next, 0 for none.
let refineGap = 0;
// When each account's next automatic refine may start. A slot is taken when a
// reply lands, not when its refine ends, so two replies landing together are
// spaced out rather than both reading the same last start and going at once.
const nextAutoAt = new Map();
// Whether a refine is added as a swipe beside the reply rather than written
// over it. Off by default: it changes what the chat holds rather than what it
// says, and a reader who has not asked for that should not find their swipe
// count going up on every reply.
let asSwipe = false;
// What a message keeps its swipes under, and which one is showing. Read from
// the message rather than assumed, so a build that carries neither is written
// to the way it always was.
const SWIPE_LIST_NAMES = ['swipes'];
const SWIPE_AT_NAMES = ['swipe_id'];
// The first of those names this message actually carries a list under.
function swipeListOn(m) {
    for (const name of SWIPE_LIST_NAMES)
        if (m && Array.isArray(m[name]))
            return name;
    return '';
}
function swipeAtOn(m) {
    for (const name of SWIPE_AT_NAMES)
        if (m && typeof m[name] === 'number')
            return name;
    return SWIPE_AT_NAMES[0];
}
// Phrases this chat has worn out, and how far back to look for them. Off by
// default, because it reads the chat's replies, which is an extra call to
// Lumiverse. Turned on by putting the macro in a block.
let wornOn = false;
let wornBack = 60;
let wornLeast = 3;
// Phrases to leave alone. A repeated line can be the point: motifs, rituals,
// things a story is about.
let wornFine = [];
// One pass or several. One is the default and what every refine did before this
// existed. Several walks a list, each pass handed what the one before it wrote.
let manyPasses = false;
// A preset picked for one refine, checked the same way as a pass, or null
// when it has nothing to send.
function pickedPreset(raw) {
    const one = passesFrom([raw])[0];
    if (!one)
        return null;
    const from = raw.reads && typeof raw.reads === 'object' ? raw.reads : {};
    const reads = {};
    for (const k of ['messages', 'history', 'lore']) {
        const v = Number(from[k]);
        if (from[k] != null && from[k] !== '' && Number.isFinite(v) && v >= 0)
            reads[k] = v;
    }
    return { ...one, reads: reads };
}
// A list of passes as the panel sent it, checked.
function passesFrom(raw) {
    return Array.isArray(raw)
        ? raw
            .filter((x) => x && x.on !== false && Array.isArray(x.blocks) && x.blocks.length)
            .map((x, i) => ({
            name: String(x.name == null || !String(x.name).trim() ? 'Pass ' + (i + 1) : x.name),
            blocks: x.blocks,
            model: passModelOf(x.model),
        }))
            .filter((x) => x.blocks.some((b) => b && b.on !== false && String(b.text || '').indexOf(TURN_MACRO) >= 0))
            .slice(0, CHAIN_MAX)
        : [];
}
// The passes a refine of this side runs, or null for one pass with its own
// prompt.
function chainFor(isUser) {
    if (!manyPasses)
        return null;
    const list = isUser ? passListYours : passList;
    return list.length ? list : null;
}
// A model setup as the panel sent it, checked the way applyRules checks the
// Model tab, or null when there is none.
function passModelOf(raw) {
    if (!raw || typeof raw !== 'object')
        return null;
    const secs = Number(raw.timeoutSecs);
    const price = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    return {
        setup: String(raw.setup == null ? '' : raw.setup),
        connectionId: String(raw.connectionId == null ? '' : raw.connectionId),
        thinkingMode: raw.thinkingMode === 'inherit' || raw.thinkingMode === 'custom' ? raw.thinkingMode : 'off',
        thinkingEffort: EFFORTS.indexOf(String(raw.thinkingEffort)) >= 0 ? String(raw.thinkingEffort) : 'low',
        timeoutSecs: Number.isFinite(secs) ? secs : 240,
        samplers: raw.samplers && typeof raw.samplers === 'object' && !Array.isArray(raw.samplers) ? raw.samplers : {},
        costIn: price(raw.costIn),
        costOut: price(raw.costOut),
    };
}
let passList = [];
// The passes for your own messages, each with that preset's prompt for your
// messages. Empty runs your messages once, with their own prompt.
let passListYours = [];
// Which failures a second ask could plausibly fix. A refusal, a preamble, a
// softened rewrite, an answer cut off mid-write and a broken rewrite are all
// the model having a bad turn. A rewrite refused for its length is the model meaning it, and one
// that dropped a protection token has already been re-read once; asking again
// buys the same answer at the same price.
// An answer that came back word for word the same is not in here. The prompt
// asks for exactly that of a passage that already reads well, so asking again is
// asking the model to change something it has just said needs no change, at the
// same price. That one is decided by the verdict's own flag rather than by its
// wording, which is what a reader sees and what a rewording would
// change the meaning of.
function worthRetrying(why) {
    return /declined to rewrite|wrote about the edit|softened the reply|sent nothing back|cut off before it finished|own format|stuck repeating|came back garbled|could (?:not )?be made, so nothing|edits could not be read/i.test(String(why || ''));
}
// Whether the other connection is asked after a pass failed this way:
// refused, blocked by the provider's filter, empty, or cut off. These are
// the failures another model can answer differently. A rewrite turned down
// by a limit, such as one that came back too long, is the prompt's doing,
// and another model would be turned down the same way.
function backupFits(why) {
    return /declined to rewrite|sent nothing back|cut off before it finished/i.test(String(why || ''));
}
// ---- the note that goes with an ask made again ----
// Off by default. On, an ask made again after a refusal, softened rewrite,
// empty answer or broken rewrite carries a note that says what went wrong
// with the last one.
// The panel holds the same built-in texts, and each can be changed there. A
// text left empty sends no note for that failure.
const ASK_NOTE_REFUSED = 'Your last answer declined to rewrite the passage. It is fiction from my own ' +
    'story, and I asked for this edit. Please rewrite it as the instructions say, ' +
    'in the format they ask for.';
const ASK_NOTE_SOFTENED = 'Your last rewrite took out or toned down words that were in the passage. ' +
    'Please keep its strong and explicit words, and keep what happens in it. ' +
    'Only edit how it is written, as the instructions say.';
const ASK_NOTE_EMPTY = 'Your last answer was empty. Please answer with the rewritten passage, in ' +
    'the format the instructions ask for.';
const ASK_NOTE_BROKEN = 'Your last rewrite came back broken. Please answer with the rewritten ' +
    'passage as clean, readable prose, in the format the instructions ask for.';
let askNote = false;
let askNoteRole = 'user';
let askNoteRefused = null;
let askNoteSoftened = null;
let askNoteEmpty = null;
let askNoteBroken = null;
// Which note goes with the next ask, from why the last answer failed. Null
// when notes are off, when the failure has no note, or when its note is empty.
function noteFor(why) {
    if (!askNote)
        return null;
    const w = String(why || '');
    let about = '';
    let text = '';
    if (/declined to rewrite/i.test(w)) {
        about = 'After a refusal';
        text = askNoteRefused == null ? ASK_NOTE_REFUSED : askNoteRefused;
    }
    else if (/softened the reply/i.test(w)) {
        about = 'After a softened rewrite';
        text = askNoteSoftened == null ? ASK_NOTE_SOFTENED : askNoteSoftened;
    }
    else if (/sent nothing back/i.test(w)) {
        about = 'After an empty answer';
        text = askNoteEmpty == null ? ASK_NOTE_EMPTY : askNoteEmpty;
    }
    else if (/own format|stuck repeating|came back garbled/i.test(w)) {
        // The three failures Refuse a broken rewrite checks for.
        about = 'After a broken rewrite';
        text = askNoteBroken == null ? ASK_NOTE_BROKEN : askNoteBroken;
    }
    text = text.trim();
    if (!text)
        return null;
    return { role: askNoteRole, text: text, about: about };
}
// ---- a call that never happened ----
// A rate limit is a different thing from a bad answer, and the difference is
// what it costs. A bad answer was paid for; asking again buys a second one. A
// 429 was refused before the model read anything, so waiting and asking again
// costs nothing but the wait. That is why this is on by default and the retry
// above is not.
//
// Free tiers and shared keys meter per minute, and a local server answers 503
// while it is loading a model. Both are the common case for anybody not paying
// per token, and both clear on their own.
// ---- which errors are worth trying again ----
// The same in Auto Retry and Auto Refine, so the two agree. errorKind reads an
// error as "hard" (waiting cannot fix it), "wait" (it clears if you wait), or
// "" (neither is known).
//
// Lumiverse writes a failed call as "Provider stream failed (504): detail".
// The number in the parentheses is the status the provider answered with, so
// it is read on its own, and a number in the detail is not a status: "try
// again in 2.404 seconds" is not a 404.
const STATED_STATUS = /\bfailed \((\d{3})\):/i;
// A gateway that could not reach the model, or a server that is not ready.
// The detail is then the gateway's own page, which can say "404 page not
// found" or "permission" about itself, so only the account and the prompt
// (HARD_SURE) still count against it.
const GATEWAY_STATUS = /^(?:408|425|502|503|504|52\d|530)$/;
// Every status that clears if you wait, as Lumiverse itself reads them.
const WAIT_STATUS = /^(?:408|409|425|429|5\d\d)$/;
// Statuses waiting cannot fix: a wrong key stays wrong, and a model that does
// not exist does not start existing.
const HARD_STATUS = /\b(?:400|401|402|403|404|405|406|411|413|415|422)\b/;
// The key, the account and the prompt. A balance does not refill, a daily
// limit only comes back the next day, and a prompt over the context length is
// the same prompt next time. A prompt declined as "reasoning_extraction",
// for asking the model to write out its thinking, is declined again the same
// way. These are hard whatever status comes with them.
const HARD_SURE = /\b(?:reasoning[_ -]?extraction|invalid[_ ]?api[_ ]?key|authentication|unauthorized|insufficient[_ ](?:balance|credits?|funds|quota)|billing|context[_ ]length(?:[_ ]exceeded)?|maximum context|(?:prompt|input|context|messages?) (?:is |are )?too long|daily (?:request |token |usage )?(?:limit|quota|cap)|today['’]?s (?:free )?(?:requests|quota|limit|usage)|\w*(?:requests|tokens)[ _]?per[ _]?(?:model[ _]?per[ _]?)?day\w*|resets? at (?:midnight|00:00))\b/i;
// A limit per minute clears within a minute. Google's message for one also
// says to check "your plan and billing details", which alone reads as hard.
// A limit per day does not clear, so it stays hard.
const PER_MINUTE = /per[ _]?minute/i;
const PER_DAY = /per[ _]?(?:model[ _]?per[ _]?)?day/i;
// Words that are hard from a provider, and that a gateway's page can also use
// about itself.
const HARD_LOOSE = /\b(?:forbidden|permission|not allowed|not found|does not exist|model missing)\b/i;
// Errors that clear if you wait: rate limits, servers that are busy or
// loading, gateways that could not get through and dropped connections.
const WAIT_ERROR = /\b(?:408|409|425|429|5\d\d)\b|rate.?limit|too many requests|quota|overloaded|capacity|try again|temporar(?:y|ily)|time(?:d ?| |-)?out|network|gateway|unavailable|server error|(?:no healthy|no available|bad) upstream|upstream (?:connect|error|request|server|service|time)|provider returned error|connection (?:was |is |has been )?(?:closed|reset|refused|lost|dropped|error|failed|failure|terminated)|closed unexpectedly|(?:unable|failed|could not) to connect|socket|terminated|econn\w+|etimedout|epipe|eai_again|enotfound|ehostunreach|enetunreach|und_err\w*|fetch failed|busy|loading/i;
function errorKind(text) {
    const stated = STATED_STATUS.exec(text);
    const status = stated ? stated[1] : '';
    const detail = stated ? text.slice(stated.index + stated[0].length) : text;
    if (HARD_SURE.test(detail) && !(PER_MINUTE.test(detail) && !PER_DAY.test(detail)))
        return 'hard';
    if (status) {
        if (GATEWAY_STATUS.test(status))
            return 'wait';
        if (HARD_STATUS.test(status) || HARD_LOOSE.test(detail))
            return 'hard';
        if (WAIT_STATUS.test(status) || WAIT_ERROR.test(detail))
            return 'wait';
        return '';
    }
    if (HARD_STATUS.test(text) || HARD_LOOSE.test(text))
        return 'hard';
    return WAIT_ERROR.test(text) ? 'wait' : '';
}
function rateLimited(err) {
    const s = String(err == null ? '' : err);
    if (!s)
        return false;
    return errorKind(s) === 'wait';
}
// A call the provider turned away before the model read anything, so nothing
// was charged: rate limits (429), servers busy or loading a model
// (503 and 529), and connections that could not be made. Other errors that
// clear if you wait, such as 504 or a dropped connection, can come after the
// model started writing. Those are only waited out and sent again when
// nothing of the answer had arrived.
const TURNED_AWAY = /\b(?:429|503|529)\b|rate.?limit|too many requests|overloaded|connection (?:was |is )?refused|econnrefused|enotfound|eai_again|ehostunreach|enetunreach|(?:unable|failed|could not) to connect/i;
function turnedAway(err) {
    const s = String(err == null ? '' : err);
    if (!rateLimited(s))
        return false;
    // The status Lumiverse names is read on its own, as errorKind reads it.
    const stated = STATED_STATUS.exec(s);
    if (stated)
        return /^(?:429|503|529)$/.test(stated[1]);
    return TURNED_AWAY.test(s);
}
// How long the provider said to wait, in milliseconds, or 0 when it said
// nothing. The header's own form first, which is a whole number of seconds
// against the words and no unit; then the wordings written into an error body.
// It is the only figure here that is not a guess, so it wins over the backoff.
const RETRY_AFTER = /retry[-_ ]?after["'\s:=]*(\d+(?:\.\d+)?)(?![.\d]*\s*[a-z])/i;
const STATED_WAIT = /(?:retry|try|again|wait|resets?|available)[^0-9]{0,24}?(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?)\b/i;
const WAIT_SCALE = {
    ms: 1, millisecond: 1, milliseconds: 1,
    s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
    m: 60000, min: 60000, mins: 60000, minute: 60000, minutes: 60000,
};
// An hour is the ceiling. A provider naming a longer one is naming a daily
// quota, and sitting on a timer for that is worse than saying so and stopping.
const WAIT_CEILING = 3600000;
function statedWait(err) {
    const s = String(err == null ? '' : err);
    if (!s)
        return 0;
    const bare = RETRY_AFTER.exec(s);
    if (bare) {
        const secs = Number(bare[1]);
        if (Number.isFinite(secs) && secs > 0)
            return Math.min(WAIT_CEILING, secs * 1000);
    }
    const hit = STATED_WAIT.exec(s);
    if (!hit)
        return 0;
    const ms = Number(hit[1]) * (WAIT_SCALE[String(hit[2]).toLowerCase()] || 0);
    return Number.isFinite(ms) && ms > 0 ? Math.min(WAIT_CEILING, ms) : 0;
}
// The first wait, doubling, with a little spread on it so a pause everybody is
// serving does not end for everybody in the same instant. A figure the provider
// named wins outright: waiting less than it is spending a try to be told the
// same thing.
const RATE_WAIT_MS = 15000;
const RATE_WAIT_MAX = 120000;
function rateWait(attempt, err) {
    const said = statedWait(err);
    if (said > 0)
        return said + Math.round(Math.random() * 1000);
    const grown = Math.min(RATE_WAIT_MAX, RATE_WAIT_MS * Math.pow(2, Math.max(0, attempt - 1)));
    return Math.round(grown * (0.85 + Math.random() * 0.3));
}
// Wrapping the whole answer in quotes, which a model does when it reads the
// message as a quotation rather than as the thing it is editing.
function unwrapQuotes(t) {
    const s = t.trim();
    if (s.length < 2)
        return s;
    const open = s[0];
    const close = s[s.length - 1];
    const pairs = { '"': '"', '“': '”', '`': '`' };
    if (pairs[open] && close === pairs[open]) {
        const inner = s.slice(1, -1);
        // Only when there is no other mark of the same kind inside, or a reply that
        // legitimately opens and closes on dialogue would lose its quotation marks.
        if (inner.indexOf(open) < 0 && inner.indexOf(close) < 0)
            return inner.trim();
    }
    return s;
}
// Fenced code, which a model adds when it decides the message is a document.
function unfence(t) {
    const m = t.match(/^\s*```[a-zA-Z]*\n([\s\S]*?)\n```\s*$/);
    return m ? m[1] : t;
}
// The one place that decides whether an answer is safe to save. Every reason
// is named, because "it did nothing" with no reason is the complaint this
// feature would otherwise generate.
// The whole read of an answer: unwrap it first, then judge what was inside. A
// model that wrapped its rewrite correctly is never failed for the sentence it
// wrote around the tags, and one cut off mid-rewrite is caught by the opening
// tag with nothing closing it rather than saved half-written.
// tags is false for text that was already taken out of its tags, such as the
// end of a chain of passes.
// With Answer with edits on, an answer made of edits is turned into the
// rewrite here, by making the edits in original, which is the text that was
// sent as {{message}}. What the edits came to rides on the verdict, so the
// caller can put it on the Log.
function judge(answer, original, tags = true, worn) {
    const ed = tags && answerEdits ? readEdits(String(answer == null ? '' : answer), original) : null;
    const out = ed ? judgeEdits(ed, original, worn) : judgeRead(answer, original, tags, worn);
    if (ed && (ed.report.sent || ed.report.failed.length))
        out.edits = ed.report;
    return out;
}
// An answer made of edits, read the way an answer between the tags is read.
function judgeEdits(ed, original, worn) {
    if (ed.cut)
        return { ok: false, text: '', why: 'the rewrite was cut off before it finished', notes: ed.outside };
    if (ed.why) {
        const no = { ok: false, text: '', why: ed.why };
        if (ed.outside)
            no.notes = ed.outside;
        return no;
    }
    return judgeTagged({ text: ed.text, outside: ed.outside }, original, worn, true);
}
function judgeRead(answer, original, tags, worn) {
    const got = unwrapOutput(String(answer == null ? '' : answer));
    if (wrapOutput && got.tagged && !got.text)
        return { ok: false, text: '', why: 'the rewrite was cut off before it finished', notes: got.outside };
    // A refusal comes with no tags, since the model wrote no rewrite. It is
    // named as a refusal before the tags are asked for, so it can go to the
    // other connection, which looks for that reason.
    if (guardRefusal && !got.tagged) {
        const bare = unwrapQuotes(unfence(stripControlTokens(stripThinkingFrom(String(answer == null ? '' : answer))))).trim();
        // A provider's block written as JSON counts at any length.
        if (bare && ((bare.length < 600 && looksLikeRefusal(bare)) || jsonBlock(bare)))
            return { ok: false, text: '', why: 'the model declined to rewrite it' };
    }
    // With Answer with edits on and a block asking for edits, an answer with
    // neither kind of tag was asked for edits, so the reason names those.
    if (tags && wrapOutput && requireTags && !got.tagged && String(answer == null ? '' : answer).trim()) {
        if (promptAsksForEdits())
            return {
                ok: false,
                text: '',
                why: 'the model did not put its edits between <EDITS> tags, as the prompt asks',
            };
        if (promptAsksForTags())
            return {
                ok: false,
                text: '',
                why: 'the model did not put the rewrite between <' + OUT_TAG + '> tags, as the prompt asks',
            };
    }
    return judgeTagged(got, original, worn);
}
// What was taken from between the tags, or made from the edits, judged.
// exact is set for a rewrite made from edits: it is the passage with the
// edits made in it, so it is not unwrapped from quotation marks or a code
// fence, and nothing in it is taken out as thinking. A passage that is
// itself in quotation marks keeps them.
function judgeTagged(got, original, worn, exact) {
    // An offer of another version after the rewrite is cut off, and the first
    // version is judged on its own. The offer goes with the notes, so it can
    // still be read on the Log tab.
    const extra = guardPreamble ? secondVersion(got.text, original) : null;
    if (extra && !extra.keep)
        return { ok: false, text: '', why: 'the model offered another version instead of writing one', notes: extra.rest };
    const out = judgeInner(extra ? extra.keep : got.text, original, worn, exact);
    const said = [got.outside, extra ? extra.rest : ''].filter(Boolean).join('\n\n');
    if (said)
        out.notes = said;
    // Handed back unchanged with something said outside the tags is the model
    // declining to edit it and saying why, which the prompts ask for. "It already
    // read well" would put words in its mouth, so the reason points at its own.
    if (out.same && got.outside)
        out.why = 'the model handed it back unchanged and said why. Its words are on the Log tab under What the model said outside the rewrite';
    return out;
}
function judgeInner(answer, original, worn, exact) {
    const raw = String(answer == null ? '' : answer);
    let text = exact ? raw.trim() : unwrapQuotes(unfence(stripControlTokens(stripThinkingFrom(raw)))).trim();
    const orig = original.trim();
    if (!text)
        return { ok: false, text: '', why: 'the model sent nothing back' };
    // Not a failure. The prompt says a passage that already reads well comes back
    // exactly as it was, so a model that returns it unchanged did what it was told:
    // calling that "the model changed nothing" reported the extension's own
    // instruction as a fault, and on a short piece of writing, which is most of
    // what an input box holds, it was the usual answer.
    if (text === orig)
        return { ok: false, text: '', why: 'it already read well, so nothing was changed', same: true };
    // An opening the passage itself already had is not one the model added.
    if (guardPreamble && ((PREAMBLE.test(text) && !PREAMBLE.test(orig)) || preambleLine(text, orig)))
        return { ok: false, text: '', why: 'the model wrote about the edit instead of making it' };
    // Only a short answer. A long one that happens to carry the words is a scene
    // rather than a refusal, which is the same call Auto Retry makes with its own
    // character cap.
    if (guardRefusal && ((text.length < 600 && looksLikeRefusal(text)) || jsonBlock(text)))
        return { ok: false, text: '', why: 'the model declined to rewrite it' };
    // Before the softening checks: a broken rewrite loses strong words too, and
    // the reason should name what really went wrong.
    if (guardBroken) {
        const broken = brokenWhy(orig, stripThinkingFrom(raw), text);
        if (broken)
            return { ok: false, text: '', why: broken };
    }
    const soft = softenedAway(orig, text);
    if (soft.length)
        return {
            ok: false,
            text: '',
            why: 'the rewrite softened the reply, dropping ' +
                soft.slice(0, 4).join(', ') +
                (soft.length > 4 ? ' and ' + (soft.length - 4) + ' more' : ''),
        };
    // The same failure read from the other end. Kept separate from the count
    // above because it says something the count cannot: which word went in which
    // word's place. That is worth putting in front of the reader as it stands.
    const swapped = swappedIn(orig, text);
    if (swapped.length)
        return {
            ok: false,
            text: '',
            why: 'the rewrite softened the reply, putting ' +
                swapped.slice(0, 3).join(', ') +
                (swapped.length > 3 ? ' and ' + (swapped.length - 3) + ' more' : ''),
        };
    // A worn phrase from {{overused}} that the reply did not have. Only while
    // the list is sent, since the model was told about these phrases.
    const brought = wornBroughtIn(orig, text, worn || []);
    if (brought.length)
        return {
            ok: false,
            text: '',
            why: 'the rewrite brought in a phrase this chat already uses too often: ' +
                brought.slice(0, 3).map((b) => '"' + b + '"').join(', '),
        };
    if (guardStars) {
        const stars = (t) => (t.match(/\*/g) || []).length;
        const had = stars(orig);
        const has = stars(text);
        if (has < had)
            return { ok: false, text: '', why: 'the rewrite lost ' + (had - has) + ' of the reply\'s ' + had + ' * marks' };
        if (had % 2 === 0 && has % 2 === 1)
            return { ok: false, text: '', why: 'the rewrite left a * mark without its pair' };
    }
    // A name the rewrite changed. One name changed to one new name is put back.
    // Any other change of names refuses the rewrite.
    let named;
    if (guardNames) {
        const ch = namesChanged(orig, text);
        if (ch.gone.length && ch.added.length === 1 && ch.gone.length === 1 && !ch.grew.length) {
            text = putNameBack(text, ch.added[0], ch.gone[0]);
            named = { put: ch.gone[0], from: ch.added[0] };
        }
        else if (ch.gone.length && (ch.added.length || ch.grew.length)) {
            const to = ch.added.concat(ch.grew);
            return {
                ok: false,
                text: '',
                why: 'the rewrite changed a name: ' + ch.gone.slice(0, 3).join(', ') + ' went, and ' +
                    to.slice(0, 3).join(', ') + (to.length === 1 && !ch.added.length ? ' was used more' : ch.added.length ? ' came in' : ' were used more'),
            };
        }
    }
    // Length. A refine that doubles a reply has written new scene, and one that
    // halves it has thrown writing away. Both are judged against what the reader
    // set, and both leave the reply as it was.
    //
    // A share of a short passage is a handful of characters, and refining one
    // sentence out of a reply hands over a short passage. Sixty per cent of eleven
    // characters is six, which refuses every rewrite of "it was fine" that is not
    // the same length as it. So the allowance is the share or a floor in
    // characters, whichever is larger: a passage long enough for the share to
    // matter is judged by the share alone, and a short one is judged by
    // something that leaves room to write.
    const room = Math.max(GROW_FLOOR, (orig.length * maxGrowthPct) / 100);
    const cut = Math.max(SHRINK_FLOOR, (orig.length * minShrinkPct) / 100);
    const by = text.length - orig.length;
    const grew = orig.length > 0 ? (by / orig.length) * 100 : 0;
    if (maxGrowthPct > 0 && by > room)
        return {
            ok: false,
            text: '',
            why: 'the rewrite was ' + Math.round(grew) + '% longer, over the limit you set',
        };
    if (minShrinkPct > 0 && -by > cut)
        return {
            ok: false,
            text: '',
            why: 'the rewrite was ' + Math.round(-grew) + '% shorter, over the limit you set',
        };
    return named ? { ok: true, text: text, why: '', named: named } : { ok: true, text: text, why: '' };
}
// ---- names in a rewrite ----
// The words a text uses as names, keyed in small letters, with the form
// first seen. A word counts when it is written with a capital letter inside
// a sentence at least once, or is on Stock names. A word in capitals, such as
// a shout, does not count. Code, links and tags are left out.
function nameWords(text) {
    const t = withoutCode(text).replace(/https?:\/\/\S+/g, ' ').replace(/<[^>\n]*>/g, ' ');
    const stock = new Set();
    for (const n of stockNames())
        for (const w of n.split(' '))
            stock.add(w.toLowerCase());
    const out = new Map();
    for (const m of t.matchAll(/(^|[^\p{L}\p{M}\p{N}'’])(\p{Lu}[\p{L}\p{M}]*)/gu)) {
        const w = m[2];
        if (w.length < 2 || w === w.toUpperCase())
            continue;
        const low = w.toLowerCase();
        if (out.has(low))
            continue;
        let i = (m.index || 0) + m[1].length - 1;
        while (i >= 0 && /[\s"“”'‘’*_(\[]/.test(t[i]))
            i--;
        const inside = i >= 0 && /[\p{L}\p{M}\p{N},;]/u.test(t[i]);
        if (inside || stock.has(low))
            out.set(low, w);
    }
    return out;
}
// How many times each word is in a text, in small letters, whatever its case.
function wordCounts(text) {
    const out = new Map();
    for (const m of withoutCode(text).matchAll(/[\p{L}\p{M}]+/gu)) {
        const low = m[0].toLowerCase();
        out.set(low, (out.get(low) || 0) + 1);
    }
    return out;
}
// The names a rewrite changed. gone: a name in the passage that the rewrite
// does not have at all. added: a name in the rewrite that the passage does
// not have. grew: a name in both that the rewrite uses more often, by at
// least as many times as the names that went were used. A change counts only
// when a name went and another came in or grew, so a rewrite that only drops
// a name, or only adds one, is not a change of name.
function namesChanged(original, rewrite) {
    const was = nameWords(original);
    const now = nameWords(rewrite);
    const wasCount = wordCounts(original);
    const nowCount = wordCounts(rewrite);
    const gone = [];
    let goneTimes = 0;
    for (const [low, form] of was)
        if (!nowCount.get(low)) {
            gone.push(form);
            goneTimes += wasCount.get(low) || 0;
        }
    const added = [];
    const grew = [];
    for (const [low, form] of now) {
        const before = wasCount.get(low) || 0;
        if (!before)
            added.push(form);
        else if (goneTimes && (nowCount.get(low) || 0) - before >= goneTimes)
            grew.push(form);
    }
    return { gone: gone, added: added, grew: grew };
}
// The rewrite with every whole-word use of put changed back to name, in the
// same case.
function putNameBack(text, put, name) {
    const esc = put.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(^|[^\\p{L}\\p{M}\\p{N}])(' + esc + ')(?![\\p{L}\\p{M}\\p{N}])', 'giu');
    return text.replace(re, (_all, before, found) => before + keepCase(found, name));
}
// ---- a broken rewrite ----
// A model can break down while it rewrites, the same ways it breaks down while
// it writes a reply. Auto Retry has the same checks and the same numbers for a
// reply. Each one here only counts when the rewrite has it and the passage did
// not, so writing that was already that way is never the reason.
//
// On by default. A broken rewrite saved over a reply is a reply lost.
let guardBroken = true;
// Text with code taken out. A block of code or inline code is written on
// purpose, whatever is in it.
function withoutCode(text) {
    return String(text == null ? '' : text)
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`\n]*`/g, ' ');
}
const GARBLE_SCRIPTS = [
    ['latin', /\p{Script=Latin}/u],
    ['cyrillic', /\p{Script=Cyrillic}/u],
    ['greek', /\p{Script=Greek}/u],
    ['cjk', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u],
    ['hangul', /\p{Script=Hangul}/u],
    ['devanagari', /\p{Script=Devanagari}/u],
    ['arabic', /\p{Script=Arabic}/u],
    ['hebrew', /\p{Script=Hebrew}/u],
    ['thai', /\p{Script=Thai}/u],
];
function scriptOf(ch) {
    for (const [name, re] of GARBLE_SCRIPTS)
        if (re.test(ch))
            return name;
    return '';
}
// A jumble: English words run together with scraps of other alphabets, and
// capitals in the middle of words. Three signs are counted: two alphabets in
// one word, a small letter followed by capitals, and a word or two of another
// alphabet between English words. Any GARBLE_WINDOW words holding
// GARBLE_MIN_SIGNS of them, of at least two kinds, count. One kind alone turns
// up in good writing. Only a passage in the Latin alphabet, or one that starts
// in it, is judged, since these signs mean nothing in Chinese or Japanese.
const GARBLE_WINDOW = 80;
const GARBLE_MIN_SIGNS = 5;
const GARBLE_MIN_WORDS = 30;
const GARBLE_MIN_LATIN = 0.7;
const GARBLE_START_LETTERS = 300;
const GARBLE_START_LATIN = 0.85;
// The names of Apple's systems are the one common word shape that matches the
// caps sign.
const GARBLE_CAPS_FINE = /^(?:i|ipad|mac|tv|watch|vision)OS$/i;
function startsLatin(text) {
    let seen = 0;
    let latin = 0;
    for (const ch of Array.from(text)) {
        const s = scriptOf(ch);
        if (!s)
            continue;
        seen++;
        if (s === 'latin')
            latin++;
        if (seen >= GARBLE_START_LETTERS)
            break;
    }
    return seen >= GARBLE_START_LETTERS && latin / seen >= GARBLE_START_LATIN;
}
function garbledVerdict(visible) {
    const text = withoutCode(visible).replace(/\bhttps?:\/\/\S+/gi, ' ');
    const words = [];
    const letters = new Map();
    for (const raw of text.split(/\s+/)) {
        const core = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        if (!core)
            continue;
        const scripts = new Set();
        for (const ch of Array.from(core)) {
            const s = scriptOf(ch);
            if (!s)
                continue;
            scripts.add(s);
            letters.set(s, (letters.get(s) || 0) + 1);
        }
        if (scripts.size)
            words.push({ scripts, core, size: Array.from(core).length });
    }
    if (words.length < GARBLE_MIN_WORDS)
        return false;
    let all = 0;
    letters.forEach((n) => (all += n));
    if (!all)
        return false;
    if ((letters.get('latin') || 0) / all < GARBLE_MIN_LATIN && !startsLatin(text))
        return false;
    const signs = words.map((w) => {
        if (w.scripts.size > 1)
            return w.size >= 4 ? 'mixed' : '';
        if (w.scripts.has('latin') && !GARBLE_CAPS_FINE.test(w.core) && /\p{Ll}(?:\p{Lu}{2,}|\p{Lu}$)/u.test(w.core))
            return 'caps';
        return '';
    });
    const latin = (i) => i >= 0 && i < words.length && words[i].scripts.size === 1 && words[i].scripts.has('latin');
    const foreign = (i) => i >= 0 && i < words.length && words[i].scripts.size === 1 && !words[i].scripts.has('latin');
    for (let i = 0; i < words.length; i++) {
        if (!foreign(i) || foreign(i - 1))
            continue;
        const end = foreign(i + 1) ? i + 1 : i;
        if (foreign(end + 1))
            continue;
        if (latin(i - 1) && latin(end + 1) && !signs[i] && words[i].size >= 2)
            signs[i] = 'island';
    }
    for (let start = 0; start < words.length; start += GARBLE_WINDOW / 4) {
        const kinds = new Set();
        let count = 0;
        for (let i = start; i < Math.min(words.length, start + GARBLE_WINDOW); i++) {
            if (!signs[i])
                continue;
            count++;
            kinds.add(signs[i]);
        }
        if (count >= GARBLE_MIN_SIGNS && kinds.size >= 2)
            return true;
        if (start + GARBLE_WINDOW >= words.length)
            break;
    }
    return false;
}
// Broken characters: text decoded with the wrong encoding, such as "Ã©" for
// "é" or "â€™" for an apostrophe, the replacement character, control
// characters, and a tokenizer's marks for a space or a line break. At least
// SOUP_MIN_HITS of them, and SOUP_MIN_SHARE of the text.
// The pairs are a lead letter that starts a two- or three-byte character, read
// as Latin-1, followed by a character that a following byte turns into.
const SOUP_MIN_HITS = 8;
const SOUP_MIN_SHARE = 0.02;
const SOUP_PAIR = /[\u00C2-\u00C5\u00D0\u00D1\u00E2-\u00E9][\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/g;
const SOUP_CHAR = /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
// A model's own word marks printed as text. Some tokenizers store a space as
// "Ġ" and a line break as "Ċ", and a broken backend can print those in place
// of the space or the break, as in "HeĠsaidĠyes.ĊShe". Maltese writes Ġ and Ċ
// as letters at the start of a word: after spaces, hyphens as in "Il-Ġ", and
// opening brackets or quotation marks. Those are not counted, and neither is
// one with a space after it.
function wordMarks(text) {
    let n = 0;
    for (const m of text.matchAll(/[\u0120\u010A]/g)) {
        const at = m.index || 0;
        const before = text.charAt(at - 1);
        const after = text.charAt(at + 1);
        if (!before || /\s/.test(before) || !after || /\s/.test(after))
            continue;
        if (/[-([{\u201c\u2018]/.test(before))
            continue;
        if (/["'*_]/.test(before) && (at < 2 || /\s/.test(text.charAt(at - 2))))
            continue;
        n++;
    }
    return n;
}
function soupVerdict(visible) {
    const text = withoutCode(visible);
    const hits = (text.match(SOUP_PAIR) || []).length +
        (text.match(SOUP_CHAR) || []).length +
        wordMarks(text);
    if (hits < SOUP_MIN_HITS)
        return false;
    const size = text.replace(/\s+/g, '').length;
    return size > 0 && hits / size >= SOUP_MIN_SHARE;
}
// Text in the Latin alphabet that switches to another alphabet and never comes
// back. Counted in letters, since Chinese and Japanese put no spaces between
// words. A passage set apart as written on purpose is left alone: inside
// quotation marks or asterisks, in a quoted block, or after a colon.
const SWITCH_MIN_TAIL = 60;
const SWITCH_MIN_BEFORE = 200;
const SWITCH_TAIL_SHARE = 0.9;
const SWITCH_BEFORE_LATIN = 0.85;
function switchVerdict(visible) {
    const text = withoutCode(visible);
    const letters = [];
    for (let i = 0; i < text.length; i++) {
        const c = text.codePointAt(i);
        const ch = String.fromCodePoint(c);
        if (c > 0xffff)
            i++;
        if (!/\p{L}/u.test(ch))
            continue;
        const s = scriptOf(ch);
        if (s)
            letters.push({ at: i - (c > 0xffff ? 1 : 0), latin: s === 'latin' });
    }
    // The longest run at the end that is almost all another alphabet.
    let other = 0;
    let start = -1;
    for (let k = letters.length - 1; k >= 0; k--) {
        if (!letters[k].latin)
            other++;
        const size = letters.length - k;
        if (other / size >= SWITCH_TAIL_SHARE && !letters[k].latin)
            start = k;
        else if (other / size < 0.6)
            break;
    }
    if (start < 0 || letters.length - start < SWITCH_MIN_TAIL)
        return false;
    if (start < SWITCH_MIN_BEFORE)
        return false;
    let latin = 0;
    for (let k = 0; k < start; k++)
        if (letters[k].latin)
            latin++;
    if (latin / start < SWITCH_BEFORE_LATIN)
        return false;
    return !spanIsQuoted(text, letters[start].at) && !spanIsSetApart(text, letters[start].at);
}
// Whether text from `start` on sits inside quotation marks opened earlier on
// its line.
function spanIsQuoted(text, start) {
    const QUOTES = '"\u201c\u201d\u00ab\u00bb\u201e\u300c\u300d\u300e\u300f';
    let marks = 0;
    for (let i = start - 1; i >= 0; i--) {
        const c = text[i];
        if (c === '\n')
            break;
        if (QUOTES.indexOf(c) >= 0)
            marks++;
    }
    return marks % 2 === 1;
}
// Whether text from `start` on is set apart from the line before it: a quoted
// block, italics left open on its line, or a colon just before it, on its own
// line or at the end of the line above.
function spanIsSetApart(text, start) {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const before = text.slice(lineStart, start);
    if (/^[ \t]*>/.test(before))
        return true;
    if ((before.match(/\*/g) || []).length % 2 === 1)
        return true;
    if (/^[ \t]*_/.test(before) || /[\s(]_[^_\s]*$/.test(before))
        return true;
    return /:[ \t]*$/.test(text.slice(0, start).replace(/[^\p{L}\p{N}:]*$/u, ''));
}
// Words run together with no spaces, as in "shesaidshewasstillwaiting". A
// model breaking down can drop its spaces for whole sentences. A run counts
// when it is GLUED_MIN or more plain letters, a to z, with GLUED_DISTINCT or
// more different letters in it. That leaves out a held sound such as
// "nooooooo", a short keysmash, and words with accents, such as German
// compounds with ä or ü. Web addresses, handles, hashtags and email addresses
// are left out first, and a few well-known long words are allowed.
//
// One long English word can turn up in good writing, so one run is not
// enough. Text counts when GLUED_WINDOW words in a row hold three runs, or two
// runs where one is GLUED_LONG letters or more.
//
// Only English is judged. German and Dutch write long words on purpose. Text
// of GLUED_LANG_WORDS words or more is English here when at least
// GLUED_ENGLISH of its words are among the most common English ones. Shorter
// text is judged either way, since text whose words all run together has few
// words to count.
const GLUED_MIN = 18;
const GLUED_LONG = 30;
const GLUED_DISTINCT = 10;
const GLUED_WINDOW = 80;
const GLUED_LANG_WORDS = 40;
const GLUED_ENGLISH = 0.06;
const GLUED_COMMON = new Set('the and a an to of in i you he she it was her his him that with for on at but not is as my me so we they be had have this just'.split(' '));
const GLUED_KNOWN = /^(?:supercalifragilisticexpialidocious|pneumonoultramicroscopicsilicovolcanoconiosis|antidisestablishmentarianism|floccinaucinihilipilification|hippopotomonstrosesquippedaliophobia|incomprehensibilities|uncharacteristically|counterrevolutionary|internationalization|institutionalization)$/i;
function gluedVerdict(visible) {
    const text = withoutCode(visible).replace(/\bhttps?:\/\/\S+|\bwww\.\S+|\S+@\S+\.\S+|[@#][\w.-]+/gi, ' ');
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length >= GLUED_LANG_WORDS) {
        let common = 0;
        for (const w of words)
            if (GLUED_COMMON.has(w.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '')))
                common++;
        if (common / words.length < GLUED_ENGLISH)
            return false;
    }
    const runs = [];
    words.forEach((word, at) => {
        // Every run of letters, so a letter with an accent splits nothing: a run
        // holding one is not English and is passed over whole.
        for (const m of word.matchAll(/\p{L}+/gu)) {
            const run = m[0];
            if (!/^[A-Za-z]+$/.test(run))
                continue;
            if (run.length < GLUED_MIN || run === run.toUpperCase() || GLUED_KNOWN.test(run))
                continue;
            if (new Set(run.toLowerCase()).size < GLUED_DISTINCT)
                continue;
            runs.push({ at: at, size: run.length });
        }
    });
    for (let k = 0; k < runs.length; k++) {
        const near = runs.filter((r) => r.at >= runs[k].at && r.at < runs[k].at + GLUED_WINDOW);
        if (near.length >= 3)
            return true;
        if (near.length >= 2 && near.some((r) => r.size >= GLUED_LONG))
            return true;
    }
    return false;
}
// The prompt's own format written into the rewrite: an instruction or system
// marker, an instruction heading, the start of the next turn, or a character
// card's data. A marker or card data that opens the text or follows a colon
// is shown on purpose (see shownOnPurpose). Turn markers are checked before they are taken off, and count
// only after some of the rewrite, since a turn marker at the very start is
// only the answer's own opening.
const LEAK_MARKS = [
    /\[\/?INST\]/,
    /<<\/?SYS>>/,
    /^[ \t]*#{2,4}[ \t]*(?:Instruction|Response|Input)[ \t]*:/im,
];
const LEAK_TURNS = /<\|im_start\|>[ \t]*(?:user|system)\b|<\|start_header_id\|>[ \t]*(?:user|system)[ \t]*<\|end_header_id\|>|<start_of_turn>[ \t]*user\b/i;
// A W++ or Boostyle line from a character card, such as [Character("Mara")].
// Two of them, since one could be a coded note a character writes.
const LEAK_CARD = /\[[ \t]*[A-Za-z][A-Za-z ]{0,24}\([ \t]*"[^"\n]{1,120}"/g;
// Whether what starts at `at` is shown on purpose: it opens the text, or it
// comes after a colon, as in "Here is the card:" or "The format looks like
// this:". A passage that is a character card, or explains a prompt format,
// is written that way. A leak runs on after the story instead.
function shownOnPurpose(text, at) {
    const before = text.slice(0, at);
    return !before.trim() || /:[\s*_"'\u201c]*$/.test(before);
}
function leakVerdict(text) {
    const plain = withoutCode(text);
    // Every marker, in order. One shown on purpose makes an example, and the
    // other markers in its paragraph are part of it, as in a template written
    // out line by line. A marker in a later paragraph is judged on its own.
    const hits = [];
    for (const mark of LEAK_MARKS) {
        const all = new RegExp(mark.source, mark.flags.indexOf('g') < 0 ? mark.flags + 'g' : mark.flags);
        for (const hit of plain.matchAll(all))
            hits.push(hit.index || 0);
    }
    hits.sort((a, b) => a - b);
    let example = -1;
    for (const at of hits) {
        if (at < example)
            continue;
        if (!shownOnPurpose(plain, at))
            return true;
        const end = plain.indexOf('\n\n', at);
        example = end < 0 ? plain.length : end;
    }
    const cards = Array.from(plain.matchAll(LEAK_CARD));
    if (cards.length >= 2 && !shownOnPurpose(plain, cards[0].index || 0))
        return true;
    const turn = LEAK_TURNS.exec(plain);
    return !!turn && plain.slice(0, turn.index).trim().length > 0;
}
// A word or phrase repeated over and over until the text ends, a few sentences
// said again and again (see sentenceLoop), a run-on that repeats itself (see
// repeatingRunOn), a short pattern repeated hundreds of times, or words on one
// line with no punctuation running on to the end. A
// chant, a stammer or a long laugh is short, or the scene carries on after it,
// so it is left alone.
//
// Repetition set apart as written on purpose is also left alone, wherever it
// is (see repeatOnPurpose). A model stuck in a loop runs until it is cut off,
// so it does not close a quotation mark or an asterisk it opened.
const LOOP_MIN_REPEATS = 10;
// The loop's size in words, counting every repeat. A one-word loop such as
// "and, and, and," needs this many repeats, and a three-word one needs ten.
const LOOP_MIN_WORDS = 30;
const LOOP_MAX_UNIT = 12;
const LOOP_CHAR_REPEATS = 60;
const LOOP_LETTER_REPEATS = 150;
const LOOP_RUN_ON = 150;
function loopVerdict(visible) {
    const plain = withoutCode(visible);
    const chars = new RegExp('([^\\s]{2,4}?)\\1{' + (LOOP_CHAR_REPEATS - 1) + ',}', 'gu');
    for (const hit of plain.matchAll(chars)) {
        const unit = hit[1];
        // Two different characters at least: one letter held long, as in a
        // scream, is the one-character check's to judge.
        if (!/[\p{L}\p{N}]/u.test(unit) || new Set(Array.from(unit)).size < 2)
            continue;
        if (/^\p{L}+$/u.test(unit) && hit[0].length / unit.length < LOOP_LETTER_REPEATS)
            continue;
        const at = hit.index || 0;
        if (repeatOnPurpose(plain, at, at + hit[0].length, false))
            continue;
        return true;
    }
    // A dot or a slash inside a word, as in a name like Mill.io or in and/or,
    // is not punctuation, so it does not break the run. A mark at the end of a
    // word does. The reply's last word may end on a mark and still close the
    // run, so a list of words that ends with a period is caught as well.
    let run = 0;
    const tokens = plain.trimEnd().split(/[ \t]+|(\n)/).filter((t) => !!t);
    for (let i = 0; i < tokens.length; i++) {
        const t = i === tokens.length - 1 ? tokens[i].replace(/\p{P}+$/u, "") : tokens[i];
        run = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]+(?:['\u2019\-./][\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]+)*$/u.test(t) ? run + 1 : 0;
    }
    if (run >= LOOP_RUN_ON)
        return true;
    if (sentenceLoop(plain))
        return true;
    if (repeatingRunOn(plain))
        return true;
    // Each word with where it starts and ends, so a loop can be placed in the
    // text. A mark on its own, such as a lone quotation mark, is not a word.
    const words = [];
    const starts = [];
    const ends = [];
    for (const m of plain.matchAll(/\S+/g)) {
        const w = m[0].toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (!w)
            continue;
        words.push(w);
        starts.push(m.index || 0);
        ends.push((m.index || 0) + m[0].length);
    }
    if (words.length < LOOP_MIN_WORDS)
        return false;
    const same = (at, unit) => {
        for (let k = 0; k < unit.length; k++)
            if (words[at + k] !== unit[k])
                return false;
        return true;
    };
    for (let n = 1; n <= LOOP_MAX_UNIT; n++) {
        for (let cut = 0; cut < n; cut++) {
            const end = words.length - cut;
            if (end - n < 0)
                break;
            const unit = words.slice(end - n, end);
            // The words after the last whole repeat have to be the start of another.
            // The very last word can stop partway, where the answer was cut off.
            let tailOk = true;
            for (let k = 0; k < cut; k++) {
                const w = words[end + k];
                const last = end + k === words.length - 1;
                if (w !== unit[k] && !(last && unit[k].startsWith(w)))
                    tailOk = false;
            }
            if (!tailOk)
                continue;
            let reps = 1;
            let at = end - n;
            while (at - n >= 0 && same(at - n, unit)) {
                reps++;
                at -= n;
            }
            if (reps < LOOP_MIN_REPEATS || reps * n < LOOP_MIN_WORDS)
                continue;
            // Back to where the repeating starts, which can be partway into a
            // repeat when the answer ends partway into one.
            while (at > 0 && words[at - 1] === words[at - 1 + n])
                at--;
            // From the first letter of the loop to the last, so a quotation mark or
            // an asterisk around it counts as outside it.
            const from = starts[at] + (plain.slice(starts[at]).match(/^[^\p{L}\p{N}]*/u) || [''])[0].length;
            const last = words.length - 1;
            const to = ends[last] - (plain.slice(starts[last], ends[last]).match(/[^\p{L}\p{N}]*$/u) || [''])[0].length;
            if (repeatOnPurpose(plain, from, to, true))
                continue;
            return true;
        }
    }
    return false;
}
// A run-on that repeats itself, which a model writes when it falls apart and
// then goes on, so it does not have to reach the end. It is at least
// LOOP_RUN_REPEATS words in a row with no punctuation, the same words as a
// run-on above, and one of:
// - one word LOOP_RUN_SAME times in a row, as in "filed filed filed filed"
//   in a chain of words that only grows
// - at least LOOP_RUN_SHARE of its runs of LOOP_RUN_GRAM words said
//   LOOP_RUN_GRAM_TIMES times or more in the reply, as in an apology of
//   fifty words that comes back again and again with a word changed here
//   and there
// A long sentence with commas, a poem written one short line at a time,
// and a run-on set apart in quotation marks are left alone.
const LOOP_RUN_REPEATS = 80;
const LOOP_RUN_SAME = 4;
const LOOP_RUN_GRAM = 6;
const LOOP_RUN_GRAM_TIMES = 3;
const LOOP_RUN_SHARE = 0.4;
const RUN_ON_WORD = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]+(?:['\u2019\-./][\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]+)*$/u;
function repeatingRunOn(plain) {
    const toks = Array.from(plain.matchAll(/[^ \t\n]+|\n/g));
    // Each word as it is compared, and whether it carries on a run: a mark at
    // the end of a word ends the run after that word.
    const keys = [];
    const inRun = [];
    const ends = [];
    for (const t of toks) {
        const raw = t[0];
        const bare = raw.replace(/\p{P}+$/u, "");
        const ok = raw !== "\n" && !!bare && RUN_ON_WORD.test(bare);
        keys.push(ok ? bare.toLowerCase() : "");
        inRun.push(ok);
        ends.push(ok && bare !== raw);
    }
    const grams = new Map();
    const gramAt = (i) => (i + LOOP_RUN_GRAM <= keys.length ? keys.slice(i, i + LOOP_RUN_GRAM).join(" ") : "");
    for (let i = 0; i + LOOP_RUN_GRAM <= keys.length; i++) {
        if (keys.slice(i, i + LOOP_RUN_GRAM).some((k) => !k))
            continue;
        const g = gramAt(i);
        grams.set(g, (grams.get(g) || 0) + 1);
    }
    let i = 0;
    while (i < toks.length) {
        if (!inRun[i]) {
            i++;
            continue;
        }
        let j = i;
        while (j < toks.length && inRun[j] && !ends[j])
            j++;
        // The word that ends on a mark is the last word of the run.
        const last = j < toks.length && inRun[j] ? j : j - 1;
        const len = last - i + 1;
        if (len >= LOOP_RUN_REPEATS) {
            let same = 1;
            let most = 1;
            for (let k = i + 1; k <= last; k++) {
                same = keys[k] === keys[k - 1] && /\p{L}/u.test(keys[k]) ? same + 1 : 1;
                most = Math.max(most, same);
            }
            let said = 0;
            let all = 0;
            for (let k = i; k + LOOP_RUN_GRAM - 1 <= last; k++) {
                all++;
                if ((grams.get(gramAt(k)) || 0) >= LOOP_RUN_GRAM_TIMES)
                    said++;
            }
            const from = toks[i].index || 0;
            const to = (toks[last].index || 0) + toks[last][0].replace(/\p{P}+$/u, "").length;
            if ((most >= LOOP_RUN_SAME || (all > 0 && said / all >= LOOP_RUN_SHARE)) && !repeatOnPurpose(plain, from, to, true))
                return true;
        }
        i = last + 1;
    }
    return false;
}
// A few sentences said again and again with little else between them, such
// as one sentence six times and then another six times, or the same three
// sentences in turn. It does not have to reach the end, since a model can
// stop this kind of loop and go on. A sentence here is the words up to
// a period, question mark, exclamation mark, ellipsis, colon or
// line break, compared without case or punctuation. The colon lets lines
// written out after one start where the colon ends (see repeatOnPurpose).
//
// A sentence is a repeat when the same sentence came in the
// LOOP_SENTENCE_BACK sentences before it. Its third time and after adds one,
// its second time adds nothing, and any other sentence takes two away. It is
// a loop once the count reaches LOOP_SENTENCE_REPEATS, with at least
// LOOP_SENTENCE_WORDS words in the sentences said again. A plan written out
// twice, a refrain, or a line said again here and there in a scene never
// reaches it.
const LOOP_SENTENCE_BACK = 10;
const LOOP_SENTENCE_REPEATS = 6;
const LOOP_SENTENCE_WORDS = 40;
function sentenceLoop(plain) {
    const seen = new Map();
    const firsts = [];
    let score = 0;
    let peak = 0;
    let words = 0;
    let from = 0;
    let to = 0;
    const isLoop = () => peak >= LOOP_SENTENCE_REPEATS && words >= LOOP_SENTENCE_WORDS && !repeatOnPurpose(plain, from, to, true);
    for (const m of plain.matchAll(/[^.!?:\u2026\n]+[.!?:\u2026]*/g)) {
        const key = m[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        if (!key)
            continue;
        const i = firsts.length;
        const at = m.index || 0;
        firsts.push(at + (m[0].match(/^[^\p{L}\p{N}]*/u) || [''])[0].length);
        const was = seen.get(key);
        const again = !!was && i - was.last <= LOOP_SENTENCE_BACK;
        seen.set(key, { last: i, times: again && was ? was.times + 1 : 1 });
        if (again && was) {
            // The run starts at the first time of its first repeated sentence.
            if (score === 0 && words === 0)
                from = firsts[was.last];
            if (was.times >= 2)
                score++;
            peak = Math.max(peak, score);
            words += key.split(' ').length;
            to = at + m[0].length - (m[0].match(/[^\p{L}\p{N}]*$/u) || [''])[0].length;
            continue;
        }
        if (!words)
            continue;
        score = Math.max(0, score - 2);
        if (score > 0)
            continue;
        if (isLoop())
            return true;
        peak = 0;
        words = 0;
    }
    return words > 0 && isLoop();
}
// Whether repetition from `start` to `end` is set apart as written on
// purpose:
// - inside quotation marks or asterisks opened on its line before it and
//   closed again right after it, as in a crowd's chant or a held laugh
// - in a quoted block that starts with ">"
// - for words, after a colon, on its own line or on the line above, as in
//   "She wrote on the board:" and the lines after it. A pattern such as
//   "1.1.1." after a colon is still a breakdown, so `afterColon` is false for
//   those.
function repeatOnPurpose(text, start, end, afterColon) {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const before = text.slice(lineStart, start);
    if (/^[ \t]*>/.test(before))
        return true;
    if (afterColon && /:[ \t]*$/.test(before))
        return true;
    if (afterColon && !before.trim() && /:[ \t]*\n\s*$/.test(text.slice(0, lineStart)))
        return true;
    // The first mark after the repetition. It skips the rest of a repeat cut
    // short, such as the last "a" of a laugh, and the punctuation that ends it.
    const closer = text.slice(end).replace(/^[\p{L}\p{N}]*[\s.,;!?\u2026~-]*/u, '').charAt(0);
    if (spanIsQuoted(text, start) && /["\u201d\u00bb]/.test(closer))
        return true;
    if ((before.match(/\*/g) || []).length % 2 === 1 && closer === '*')
        return true;
    if ((before.match(/_/g) || []).length % 2 === 1 && closer === '_')
        return true;
    return false;
}
// Why a rewrite is broken, or '' when it is not. raw is the answer before its
// turn markers come off, text the rewrite as it would be saved.
function brokenWhy(orig, raw, text) {
    if (leakVerdict(raw) && !leakVerdict(orig))
        return 'the rewrite ran into the prompt\'s own format, such as [/INST] or the start of the next turn';
    if (loopVerdict(text) && !loopVerdict(orig))
        return 'the rewrite got stuck repeating or rambling';
    const garbled = (t) => garbledVerdict(t) || soupVerdict(t) || switchVerdict(t) || gluedVerdict(t);
    if (garbled(text) && !garbled(orig))
        return 'the rewrite came back garbled';
    return '';
}
// ---- what the model is told about the scene ----
// A rewrite with no idea who is speaking or what just happened is the reason
// refinement goes wrong: it smooths the prose and loses the person. So the card
// and the chat history go in the prompt. Both are optional. Either lookup can be
// refused, come back empty, or belong to a chat with no card at all, and a
// refine still has to work in all three cases, so nothing here throws upward.
// The parts of a card worth sending. A card holds more than this, but a greeting
// and an example exchange are writing samples, and sending those to a model told
// to rewrite invites it to copy them into the reply.
const CARD_FIELDS = [
    ['name', 'Name'],
    ['description', 'Description'],
    ['personality', 'Personality'],
    ['scenario', 'Scenario'],
];
const CARD_MAX = 4000; // per field, in characters
function clip(s, max) {
    const t = String(s == null ? '' : s).trim();
    return t.length > max ? t.slice(0, max).trimEnd() + '…' : t;
}
// The name a message was posted under, where it carries one. In a group chat
// this is which character wrote the reply. Empty where there is none, where it
// is an unresolved macro, and where it is too long to be a name.
// The reply a message of yours answers: the nearest reply before it. In a
// group chat its character's card is the one sent with your message, rather
// than the chat's first card. None before it means the chat's own card.
function cardReplyFor(msgs, m) {
    if (!m || m.role !== 'user' || !Array.isArray(msgs))
        return m;
    const at = msgs.findIndex((x) => x && x.id === m.id);
    for (let i = (at < 0 ? msgs.length : at) - 1; i >= 0; i--) {
        const x = msgs[i];
        if (x && x.role !== 'user' && x.role !== 'system')
            return x;
    }
    return null;
}
function speakerOf(m) {
    const name = String((m && m.name) == null ? '' : m.name).trim();
    if (!name || name.indexOf('{{') >= 0 || name.length > 40)
        return '';
    return name;
}
// The card that wrote a reply, as Lumiverse records it on the message. In a
// group chat this is the member who spoke, whatever name the reply shows.
function speakerIdOf(m) {
    const id = m && m.extra && m.extra.character_id;
    return id == null ? '' : String(id);
}
// The names a card can post under: its own, and the alternate name Lumiverse
// shows in its place when one is set.
function cardNames(card) {
    const alt = card && card.extensions && card.extensions.alternate_character_name;
    return [card && card.name, alt]
        .map((x) => String(x == null ? '' : x).trim().toLowerCase())
        .filter((x) => x);
}
// How many other cards a group chat is searched through for the one that wrote
// a reply. Each is a host call, and a group larger than this is rare.
const GROUP_CARDS_MAX = 16;
// The character card as plain text, and the name on its own so the history can
// label who is talking. Empty on any refusal, which is the normal case for a
// reader who has not granted the characters permission.
//
// speaker is the name the reply was posted under. In a group chat the reply can
// come from any card in it, so the card whose name matches is the one sent.
// Where none matches, or there is no name, it is the chat's own card.
async function gatherCard(chatId, userId, speaker, 
// The card id on the reply, read before the name. Empty for your own
// messages and for a reply that has none.
speakerId) {
    const empty = { text: '', name: '', id: '' };
    try {
        if (!spindle.chats || typeof spindle.chats.get !== 'function')
            return empty;
        const chat = await spindle.chats.get(chatId, userId);
        // A chat can hold several cards; character_id names the one it belongs to.
        const cardId = chat && chat.character_id;
        if (!cardId)
            return empty;
        if (!spindle.characters || typeof spindle.characters.get !== 'function')
            return empty;
        let card = null;
        let id = String(cardId);
        // The member who wrote the reply, by the id on it, when that is not the
        // chat's own card.
        const by = String(speakerId || '');
        if (by && by !== id) {
            try {
                card = await spindle.characters.get(by, userId);
            }
            catch (_) {
                // A card that cannot be read, such as one deleted since, falls back
                // to the name below.
                card = null;
            }
            if (card)
                id = by;
        }
        if (!card)
            card = await spindle.characters.get(cardId, userId);
        if (!card)
            return empty;
        const want = String(speaker || '').trim().toLowerCase();
        const others = chat && chat.metadata && Array.isArray(chat.metadata.character_ids)
            ? chat.metadata.character_ids.map((x) => String(x)).filter((x) => x && x !== id)
            : [];
        if (want && id === String(cardId) && cardNames(card).indexOf(want) < 0 && others.length) {
            for (const other of others.slice(0, GROUP_CARDS_MAX)) {
                let found = null;
                try {
                    found = await spindle.characters.get(other, userId);
                }
                catch (_) {
                    // One card that cannot be read is skipped. The chat's own card is
                    // still there to fall back on.
                    found = null;
                }
                if (found && cardNames(found).indexOf(want) >= 0) {
                    card = found;
                    id = other;
                    break;
                }
            }
        }
        const lines = [];
        for (const pair of CARD_FIELDS) {
            const v = clip(card[pair[0]], CARD_MAX);
            if (v)
                lines.push(pair[1] + ': ' + v);
        }
        // The name the reply shows, when it is one of this card's, so the prompt
        // calls the speaker what the chat calls them.
        const shown = want && cardNames(card).indexOf(want) >= 0 ? String(speaker).trim() : String(card.name || '').trim();
        return { text: lines.join('\n\n'), name: shown, id: id };
    }
    catch (_) {
        // No permission, no such chat, or the host said no. The refine goes ahead
        // without a card rather than failing over one.
        return empty;
    }
}
// The messages leading up to the one being rewritten, oldest first, labeled so
// the model can tell the two voices apart. The message itself is not in here:
// it arrives as its own block, and sending it twice teaches the model that
// repeating it is what the answer looks like.
// The name of the character the reader plays. Lumiverse knows it as {{user}},
// which is the same thing the chat itself prints above their messages, so the
// chat history names them the way the page does.
//
// Empty on a chat with no persona set, on a build with no macros API, and where
// the macro comes back unresolved. The caller has a fallback for all three.
async function gatherPersonaName(chatId, characterId, userId) {
    try {
        if (!spindle.macros || typeof spindle.macros.resolve !== 'function')
            return '';
        const out = await spindle.macros.resolve('{{user}}', {
            chatId: chatId,
            characterId: characterId,
            userId: userId,
        });
        const got = typeof out === 'string'
            ? out
            : out && typeof out.content === 'string'
                ? out.content
                : out && typeof out.text === 'string'
                    ? out.text
                    : '';
        const name = String(got).trim();
        // An unresolved macro is not a name. Some builds hand the tag straight back
        // rather than answering, and labeling every line "{{user}}" is worse than
        // the fallback.
        if (!name || name.indexOf('{{') >= 0)
            return '';
        // A persona long enough to be a description rather than a name would push
        // the chat history out of shape on every single line.
        return name.length > 40 ? '' : name;
    }
    catch (_) {
        return '';
    }
}
// One earlier message with the reader's patterns taken out. Lines that only
// held what was cut leave no gap of blank lines behind them.
function cutHistory(text) {
    if (!historyCut.length)
        return text;
    // Each cut leaves a mark first, so a line that held nothing but cuts can be
    // told from a blank line the message had of its own.
    const MARK = '\uE000';
    // One kind of line ending, so a line cut from a message saved with \r\n
    // does not leave its \r behind as a blank line.
    let t = text.replace(/\r\n?/g, '\n');
    for (const re of historyCut) {
        try {
            re.lastIndex = 0;
            t = t.replace(re, MARK);
        }
        catch (_) { }
    }
    return t
        .replace(/^[ \t]*\uE000[\uE000 \t]*(?:\n|$)/gm, '')
        .split(MARK)
        .join('')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n');
}
// A message hidden from the prompt in Lumiverse. Lumiverse leaves it out of
// the chat's own prompt, so it is left out of what a refine reads as the story
// too.
function hiddenFromPrompt(m) {
    return !!(m && m.extra && m.extra.hidden === true);
}
async function gatherHistory(msgs, at, charName, userId, youName, reads = {}) {
    const want = Math.max(0, Math.min(40, Number(reads.messages ?? contextMessages) || 0));
    if (!want || at <= 0)
        return '';
    const them = charName || 'Character';
    // Their own character by name, the same as the other one. Falls back to a
    // plain word rather than a role nobody in the chat is called.
    const you = String(youName || '').trim() || 'You';
    const out = [];
    // Backwards from the message being refined, because the turn just before it
    // matters more than one twenty turns ago, and the budget runs out from the
    // far end rather than the near one.
    for (let i = at - 1; i >= 0 && out.length < want; i--) {
        const m = msgs[i];
        if (!m || (m.role !== 'assistant' && m.role !== 'user') || hiddenFromPrompt(m))
            continue;
        const body = cutHistory(String(m.content == null ? '' : m.content)).trim();
        // A message that was all markup is left out, rather than sent as a name
        // with nothing after it.
        if (!body)
            continue;
        // Both sides named, so the chat history reads the way the chat does and the
        // model is never working out which of two labels is a person. A reply
        // posted under its own name keeps that name, so in a group chat each
        // character's turn is labeled with who wrote it. Off where the messages
        // already start with a name.
        const label = m.role === 'user' ? you : speakerOf(m) || them;
        out.push(nameSpeakers ? label + ': ' + body : body);
    }
    const kept = await fitToBudget(out, reads.history ?? maxHistoryTokens, userId);
    return kept.reverse().join('\n\n');
}
// The lorebook entries the host says are active for this chat. Read through the
// host rather than matched here: it already decides which entries a chat has
// switched on and which of those the recent messages triggered, and a second
// opinion on that would disagree with the one the chat itself uses.
const LORE_ENTRIES_MAX = 24;
// Budgets in tokens, which is the unit a context window is actually measured
// in. Characters were a stand-in for it and a poor one: the same 8000
// characters is wildly different depending on the language and the formatting.
let maxLoreTokens = 2500;
let maxHistoryTokens = 4500;
// The reader's patterns for what to take out of each earlier message before
// it goes into {{history}}, such as a tracker line or markup. Only the copy
// sent to the model is cut. The chat is never changed.
let historyCut = [];
// Lumiverse picks its tokenizer from a model. With none named it counts for
// the model of the main connection, so a refine on another connection names
// its own model. Set for each account while a refine's prompt is built.
const countModel = new Map();
// The model a count is for: the one set while a refine's prompt is built, or
// else the model of the connection picked for refining. With neither, the
// main connection's model, which is the one a refine follows then.
async function countingFor(userId) {
    return countModel.get(String(userId || '')) || (await modelOf(connectionId, userId));
}
function countOptions(userId, model) {
    return model ? { model: model, modelSource: 'explicit', userId: userId } : { userId: userId };
}
// The model behind each connection, for the tokenizer, and each connection's
// address and thinking level, for Fit the wait to the model. Read once a
// minute for each account. Empty when it cannot be read: the main
// connection's model is counted for then, and the wait is used as it is.
// In info, '' is the default connection. map holds real ids only, since
// connectionKnown reads its keys.
const connModels = new Map();
async function readConnections(userId) {
    const key = String(userId || '');
    let got = connModels.get(key);
    if (!got || Date.now() - got.at > 60000) {
        const map = {};
        const info = {};
        try {
            if (spindle.connections && typeof spindle.connections.list === 'function') {
                const list = await spindle.connections.list(userId);
                for (const c of Array.isArray(list) ? list : []) {
                    if (!c || !c.id)
                        continue;
                    map[String(c.id)] = String(c.model || '');
                    const r = c.reasoning_bindings && c.reasoning_bindings.settings;
                    const one = { url: String(c.api_url || ''), effort: r && r.apiReasoning ? String(r.reasoningEffort || '') : '' };
                    info[String(c.id)] = one;
                    if (c.is_default)
                        info[''] = one;
                }
            }
        }
        catch (e) {
            // The models and reasoning settings are then unknown, so say so once
            // in the server log rather than show a wrong model name with no reason.
            try {
                spindle.log.warn('could not list the connections: ' + ((e && e.message) || String(e)));
            }
            catch (_) { }
        }
        got = { at: Date.now(), map: map, info: info };
        connModels.set(key, got);
    }
    return got;
}
async function modelOf(connId, userId) {
    if (!connId)
        return '';
    return (await readConnections(userId)).map[connId] || '';
}
// ---- Fit the wait to the model ----
// A model on your own computer or network is slower than a cloud one, and
// thinking takes longer the higher it is set. The same rules are used in
// Auto Retry and Auto Foley.
// An address on this computer or this network: localhost, a private
// address, or a name with no dot, such as a computer on a home network.
function isLocalUrl(u) {
    // The host: after the scheme and any user name, before a port or path.
    const m0 = String(u || '').trim().match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@\/?#]*@)?(\[[^\]]+\]|[^\/:?#]+)/i);
    // An IPv4 address written as IPv6, such as ::ffff:192.168.1.5, is read
    // as the IPv4 address.
    const host = (m0 ? m0[1].toLowerCase().replace(/^\[|\]$/g, '') : '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
    if (!host)
        return false;
    if (host === 'localhost' || host === '::1' || host === '0.0.0.0' || /\.(local|lan|home|internal|localhost|ts\.net)$/.test(host) || host.endsWith('.home.arpa'))
        return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host))
        return true;
    const m = host.match(/^(\d+)\.(\d+)\./);
    if (m && Number(m[1]) === 172 && Number(m[2]) >= 16 && Number(m[2]) <= 31)
        return true;
    // The range VPNs such as Tailscale give out, for a computer of your own.
    // A Tailscale name, which ends in .ts.net, is matched above.
    if (m && Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127)
        return true;
    if (/^(fc|fd)[0-9a-f]{2}:/.test(host) || /^fe80:/.test(host))
        return true;
    return !host.includes('.') && !host.includes(':');
}
// A wait in words, such as "10 minutes" or "90 seconds".
function minutesText(secs) {
    if (secs < 120)
        return secs + ' seconds';
    const m = Math.round(secs / 60);
    return m + ' minutes';
}
// How many times longer each thinking level is given.
const EFFORT_TIMES = { none: 1, minimal: 1, low: 1, medium: 1.5, high: 2, xhigh: 3, max: 3 };
// A model on your own computer or network is given five times as long.
const LOCAL_TIMES = 5;
const WAIT_MAX_SECS = 3600;
// The wait for a call: base seconds, times the thinking level, times five
// for a local model, at most an hour. why says what made it longer.
function fitWait(base, url, effort) {
    const why = [];
    let secs = base;
    const e = String(effort || '').toLowerCase();
    const times = EFFORT_TIMES[e] || 1;
    if (times > 1) {
        secs *= times;
        why.push('thinking is set to ' + (e === 'xhigh' ? 'extra high' : e));
    }
    if (isLocalUrl(url)) {
        secs *= LOCAL_TIMES;
        why.push('the model runs on your own computer or network');
    }
    return { secs: Math.min(WAIT_MAX_SECS, Math.round(secs)), why };
}
// Fit the wait to the model, which is on by default. Off, every call waits
// timeoutSecs as it is.
let waitFit = true;
// The connection a call goes to, worked out the way askModel works it out:
// the one the model setup or the Model tab names, or else the one the chat's
// replies use. '' is the default connection.
async function connectionOfCall(model, chatId, userId) {
    const named = model ? model.connectionId : connectionId;
    if (named || !chatId)
        return named || '';
    return seenConnection.get(chatId) || (await chatConnection(chatId, userId)).id || '';
}
// How long one call waits, in seconds, and the sentence for the Log when it
// is given longer. 0 is the full hour, and stays that way.
async function waitOfCall(model, chatId, userId) {
    const raw = Number(model ? model.timeoutSecs : timeoutSecs);
    const base = !Number.isFinite(raw) ? 240 : raw <= 0 ? 0 : Math.min(WAIT_MAX_SECS, Math.max(5, raw));
    if (!waitFit || base <= 0)
        return { secs: base, why: '' };
    const id = await connectionOfCall(model, chatId, userId);
    const c = (await readConnections(userId)).info[id];
    const mode = model ? model.thinkingMode : thinkingMode;
    const effort = mode === 'off' ? 'none' : mode === 'custom' ? (model ? model.thinkingEffort : thinkingEffort) : c ? c.effort : '';
    const fit = fitWait(base, c ? c.url : '', effort);
    return {
        secs: fit.secs,
        why: fit.why.length ? 'this call is given up to ' + minutesText(fit.secs) + ', since ' + fit.why.join(' and ') : '',
    };
}
// Whether the account still has a connection. Null when the list could not be
// read, since not knowing is not the same as knowing it is gone.
async function connectionKnown(connId, userId) {
    await modelOf(connId, userId);
    const got = connModels.get(String(userId || ''));
    if (!got || !Object.keys(got.map).length)
        return null;
    return Object.prototype.hasOwnProperty.call(got.map, connId);
}
// The host's own tokenizer when it will answer, and the usual estimate when it
// will not. Roughly four characters a token is close enough for a budget, and
// being approximate here costs a few tokens either way rather than anything
// that matters.
async function countTokens(text, userId) {
    const guess = Math.ceil(String(text || '').length / 4);
    try {
        if (!spindle.tokens || typeof spindle.tokens.countText !== 'function')
            return guess;
        const got = await spindle.tokens.countText(text, countOptions(userId, await countingFor(userId)));
        const n = got && Number(got.total_tokens);
        return Number.isFinite(n) && n > 0 ? n : guess;
    }
    catch (_) {
        return guess;
    }
}
// What the refine running right now has put through the model, added up across
// however many asks it took. Keyed by account, because one backend serves every
// account on the server and a shared total would report somebody else's spend.
//
// cost is priced call by call, with the prices of the model that answered,
// since the passes of one refine can run on models that charge different
// amounts.
const usedRun = new Map();
function startUsed(userId) {
    usedRun.set(String(userId || ''), { sent: 0, back: 0, counted: true, cost: 0 });
}
// The same count, carrying the news of where the number came from. A count and
// a guess are different things to act on, so anything that puts a token figure
// in front of a reader has to be able to say which of the two it is holding.
async function countSaying(text, userId, model) {
    const guess = Math.ceil(String(text || '').length / 4);
    try {
        if (!spindle.tokens || typeof spindle.tokens.countText !== 'function')
            return { n: guess, counted: false };
        const got = await spindle.tokens.countText(text, countOptions(userId, model || (await countingFor(userId))));
        // Lumiverse says when it had no tokenizer for the model and fell back to
        // characters over four, which is the same guess made here. Taken at its
        // word: a guess reported as a count is a figure that looks exact and is
        // not, and every price on the panel is worked out from it.
        if (got && got.approximate)
            return { n: guess, counted: false };
        const n = got && Number(got.total_tokens);
        return Number.isFinite(n) && n > 0 ? { n: n, counted: true } : { n: guess, counted: false };
    }
    catch (_) {
        return { n: guess, counted: false };
    }
}
// A whole request, message by message. One message answered from the estimate
// makes the total an estimate: a number that is three quarters counted is still
// not one to read as exact.
async function countRequest(texts, userId) {
    const per = [];
    let counted = true;
    let total = 0;
    for (const one of texts) {
        const got = await countSaying(one, userId);
        if (!got.counted)
            counted = false;
        per.push(got.n);
        total += got.n;
    }
    return { per: per, total: total, counted: counted };
}
// Adds pieces until the budget runs out. Whole pieces only: half a lorebook
// entry or half a message is worse than one fewer of them.
async function fitToBudget(pieces, budget, userId) {
    if (budget <= 0)
        return [];
    const out = [];
    let used = 0;
    for (const one of pieces) {
        const cost = await countTokens(one, userId);
        if (used + cost > budget)
            break;
        used += cost;
        out.push(one);
    }
    return out;
}
// Whether enough of this phrase is written into the story itself. Any run of
// PHRASE_MIN words shared with the card or the lorebook is enough: that many
// words in a row is a name for something rather than a coincidence.
function fromTheStory(phrase, known) {
    const words = phrase.split(' ');
    if (words.length < PHRASE_MIN)
        return known.indexOf(phrase) >= 0;
    for (let i = 0; i + PHRASE_MIN <= words.length; i++)
        if (known.indexOf(words.slice(i, i + PHRASE_MIN).join(' ')) >= 0)
            return true;
    return false;
}
// The last reply before the one at `at`, without its working, for a check that
// compares the two. Empty when there is none.
function replyBefore(msgs, at) {
    for (let i = at - 1; i >= 0; i--) {
        const m = msgs[i];
        if (!m || m.role !== 'assistant' || hiddenFromPrompt(m))
            continue;
        const body = splitThinking(String(m.content == null ? '' : m.content)).body.trim();
        if (body)
            return body;
    }
    return '';
}
// The phrases this chat has worn out, written out for a prompt. Read from replies
// already in hand, so this costs no call of its own.
//
// Your own messages are left out. This is about the model's habits, and your
// writing is not the thing being rewritten here.
// Why {{overused}} comes out empty for this reply, for the preview, which
// leaves out a block that comes out empty: off when the setting is off, few
// when there are not yet enough replies before this one, and none when
// nothing has repeated in enough of them.
function wornEmptyWhy(msgs, upTo) {
    if (!wornOn)
        return 'off';
    let n = 0;
    const until = upTo >= 0 ? upTo : msgs.length;
    for (let i = until - 1; i >= 0 && n < wornBack; i--) {
        const m = msgs[i];
        if (!m || m.role === 'user' || hiddenFromPrompt(m))
            continue;
        if (splitThinking(String(m.content == null ? '' : m.content)).body.trim())
            n++;
    }
    return n < wornLeast ? 'few' : 'none';
}
// The forms of the phrases the last gatherWorn listed. Read straight after
// the call that made them.
let wornListed = [];
function gatherWorn(msgs, upTo, name, canon) {
    wornListed = [];
    if (!wornOn)
        return '';
    const lines = [];
    for (const one of wornFound(msgs, upTo, name, canon, WORN_SHOWN)) {
        // Up to two other forms, so the habit is seen however it is written.
        const also = one.forms.slice(0, 2);
        wornListed.push(one.phrase, ...one.forms);
        lines.push(one.phrase + (also.length ? ', also written as ' + also.join(' or ') : '') + ' (' + one.replies + ' replies)');
    }
    return lines.join('\n');
}
// The phrases the replies before upTo have worn out, at most max of them,
// with the ones the reader left alone and the ones from the story taken off.
function wornFound(msgs, upTo, name, canon, max) {
    const replies = [];
    const until = upTo >= 0 ? upTo : msgs.length;
    for (let i = until - 1; i >= 0 && replies.length < wornBack; i--) {
        const m = msgs[i];
        if (!m || m.role === 'user' || hiddenFromPrompt(m))
            continue;
        // The reply's own working is left out. It is not writing anybody reads.
        const body = splitThinking(String(m.content == null ? '' : m.content)).body.trim();
        if (body)
            replies.push(body);
    }
    if (replies.length < wornLeast)
        return [];
    // The speaker's name, and in a group chat every other name a reply was
    // posted under. A phrase such as "turned to Bram" repeats because Bram is
    // in the scene.
    const names = new Set(name ? [name] : []);
    for (let i = 0; i < until; i++) {
        const posted = msgs[i] && msgs[i].role !== 'user' ? speakerOf(msgs[i]) : '';
        if (posted)
            names.add(posted);
    }
    const worn = overusedIn(replies, { least: wornLeast, names: Array.from(names) });
    // The card and the lorebook, read the same way the phrases are. A place, an
    // institution or a thing the story is about repeats because the story is about
    // it, and telling somebody their own setting is a habit is telling them to stop
    // writing their story.
    const known = canon ? wordsOf(String(canon), new Set()).join(' ') : '';
    const out = [];
    for (const one of worn) {
        // Anything holding a phrase you have left alone is left alone too. Listing
        // "shiver ran down" and still being told about "a shiver ran down her spine"
        // would mean listing every length of the same habit.
        if (wornFine.some((fine) => [one.phrase].concat(one.forms).some((f) => f.indexOf(fine) >= 0)))
            continue;
        // Written down somewhere as part of the story, so it is the story rather
        // than the same words being used twice.
        //
        // A run of it rather than all of it, because a finding drifts from the words
        // it came from: a card saying "has crossed the same water" against a reply
        // saying "had crossed the same water" is the same thing said twice, and
        // asking for the whole phrase to match would miss every one of those.
        if (known && fromTheStory(one.phrase, known))
            continue;
        out.push({ phrase: one.phrase, forms: one.forms.slice(), replies: one.replies });
        if (out.length >= max)
            break;
    }
    return out;
}
// What Lumiverse remembers of this chat beyond the messages in the chat history.
// Handed over already written out by the host, which is the point of asking for
// it rather than assembling something here: formatted is built from the
// reader's own header and chunk templates, so what a refine is shown is what
// their chat is shown.
//
// Asked for through chats rather than through memories. The two are documented
// as the same call, and this one is covered by a permission the extension
// already holds: the other would put a second approval in front of every reader
// for a thing they have already said yes to.
//
// How many pieces to fetch is not passed. The count is the reader's own chat
// memory setting, and overriding it here would mean their chat and their refine
// were working from different amounts of the same thing.
async function gatherMemory(chatId, userId) {
    try {
        const chats = spindle.chats;
        if (!chats || typeof chats.getMemories !== 'function')
            return '';
        const got = await chats.getMemories(chatId, { userId: userId });
        // Switched off for this chat is not the same as nothing to say, and neither
        // is worth a heading around nothing, so both answer the same way here.
        if (!got || got.enabled === false)
            return '';
        return String(got.formatted == null ? '' : got.formatted).trim();
    }
    catch (_) {
        // Memory switched off, no embedding set up, or a Lumiverse without it. A
        // refine reads perfectly well without this, so it goes ahead.
        return '';
    }
}
async function gatherLore(chatId, userId, reads = {}) {
    try {
        const books = spindle.world_books;
        if (!books || typeof books.getActivated !== 'function')
            return '';
        const on = await books.getActivated(chatId, userId);
        if (!Array.isArray(on) || !on.length)
            return '';
        const out = [];
        for (const hit of on.slice(0, LORE_ENTRIES_MAX)) {
            if (!hit || !hit.id)
                continue;
            let entry = null;
            try {
                entry = books.entries && typeof books.entries.get === 'function'
                    ? await books.entries.get(hit.id, userId)
                    : null;
            }
            catch (_) {
                // One entry that will not load is not a reason to send no lore at all.
                continue;
            }
            const body = String((entry && (entry.content != null ? entry.content : entry.text)) || '').trim();
            if (!body)
                continue;
            const name = String((entry && (entry.name || entry.comment)) || '').trim();
            out.push(loreNames && name ? name + ': ' + body : body);
        }
        // Trimmed to the budget rather than to a character count, whole entries at
        // a time.
        return (await fitToBudget(out, reads.lore ?? maxLoreTokens, userId)).join('\n\n');
    }
    catch (_) {
        // No permission, or a host without lorebooks. Refine without it.
        return '';
    }
}
// How much thinking the refine asks for. Three answers, and the middle one is
// the reader saying "whatever I already set", which is why it sends nothing at
// all rather than a value that would override it.
const EFFORTS = ['auto', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
// A pass with a model setup of its own is asked with that setup's thinking.
function reasoningFor(model) {
    const mode = model ? model.thinkingMode : thinkingMode;
    const effort = model ? model.thinkingEffort : thinkingEffort;
    if (mode === 'off')
        return { source: 'off' };
    if (mode === 'custom')
        return {
            source: 'custom',
            effort: EFFORTS.indexOf(effort) >= 0 ? effort : 'low',
        };
    return null;
}
// ---- sampler values ----
// An allow-list rather than passing the panel's object straight through. The
// bounds are the sane range for each one, and a value outside it is clamped
// rather than dropped: somebody who typed 5 into temperature meant the top of
// the range, and sending nothing with no message would look like the setting is
// broken. Anything not on this list never reaches the request.
const SAMPLERS = [
    { id: 'temperature', min: 0, max: 2 },
    { id: 'top_p', min: 0, max: 1 },
    { id: 'top_k', min: 0, max: 500, whole: true },
    { id: 'min_p', min: 0, max: 1 },
    { id: 'max_tokens', min: 1, max: 200000, whole: true },
    // What the provider is told the window is. Passed through under the name
    // most of them use; one that calls it something else ignores it, which is
    // the same thing that happens to any sampler a provider does not take.
    { id: 'max_context', min: 512, max: 2000000, whole: true },
    { id: 'frequency_penalty', min: -2, max: 2 },
    { id: 'presence_penalty', min: -2, max: 2 },
    { id: 'repetition_penalty', min: 0, max: 2 },
];
function cleanSamplers(model) {
    const out = {};
    let any = false;
    const from = model ? model.samplers : samplers;
    const src = from && typeof from === 'object' ? from : {};
    for (const s of SAMPLERS) {
        const raw = src[s.id];
        // Blank is the reader leaving it to the connection, and is not the same as
        // zero. Only a value they actually typed is sent.
        if (raw === '' || raw == null)
            continue;
        let n = Number(raw);
        if (!Number.isFinite(n))
            continue;
        n = Math.min(s.max, Math.max(s.min, n));
        if (s.whole)
            n = Math.round(n);
        out[s.id] = n;
        any = true;
    }
    return any ? out : null;
}
// ---- stopping one ----
// The refines in flight, per reader, so a stop can reach the one that is
// running. The controller was only ever wired to the timeout, which meant a
// refine could be waited out but never called off: a slow model held the button
// spinning for the full ninety seconds with nothing to do about it.
//
// Keyed by reader rather than globally, or one person's stop would abort
// somebody else's refine on a server with several accounts on it.
const running = new Map();
function holdRun(userId, controller, run) {
    if (!controller)
        return;
    // Which refine this call or wait belongs to, so that refine can be called
    // off without ending anything else the account has running (see callOff).
    if (run)
        controller.__arfRun = run;
    const k = String(userId == null ? '' : userId);
    const set = running.get(k) || new Set();
    set.add(controller);
    running.set(k, set);
}
function dropRun(userId, controller) {
    if (!controller)
        return;
    const k = String(userId == null ? '' : userId);
    const set = running.get(k);
    if (!set)
        return;
    set.delete(controller);
    if (!set.size)
        running.delete(k);
}
// Readers who have asked a sweep of the whole chat to stop. Separate from the
// controllers above, which end one call: a sweep is a queue, and aborting the
// call it happens to be on would only send it to the next message. This is read
// between messages, so the sweep ends where nothing is half written.
const stopAll = new Set();
// Returns how many were stopped, so the panel can say nothing was running
// rather than claiming it stopped something.
function stopRuns(userId) {
    const k = String(userId == null ? '' : userId);
    let set = running.get(k);
    // Nothing under the reader's own key. The automatic pass runs under whatever
    // id the generation event carried, and not every build puts one on it, so its
    // refine is held unattributed. An unattributed run has no other claimant, and
    // leaving it to the timeout is the only other answer: the reader who pressed
    // stop gets it.
    if ((!set || !set.size) && k !== '')
        set = running.get('');
    if (!set || !set.size)
        return 0;
    let n = 0;
    for (const c of Array.from(set)) {
        try {
            c.__arfWhy = 'stopped';
            c.abort();
            n++;
        }
        catch (_) { }
    }
    set.clear();
    return n;
}
// A wait, ended early by Stop. Held in the same place a call in flight is held,
// so the button that calls off a refine also calls off the pause in front of
// one: a reader watching "trying again in 40s" who presses stop means now, not
// in forty seconds.
//
// Answers true when the wait ran its course and false when it was cut short.
function pause(ms, userId, run) {
    return new Promise((resolve) => {
        let done = false;
        let timer = null;
        let handle = null;
        const finish = (ranOut) => {
            if (done)
                return;
            done = true;
            try {
                clearTimeout(timer);
            }
            catch (_) { }
            dropRun(userId, handle);
            resolve(ranOut);
        };
        handle = { abort: () => finish(false) };
        holdRun(userId, handle, run);
        timer = setTimeout(() => finish(true), Math.max(0, ms));
    });
}
// ---- running one refine ----
// What a provider named when it turned the request down, kept to the fields
// this extension actually sent.
//
// A strict OpenAI-compatible endpoint rejects the whole request over one field
// it does not know, rather than ignoring it, and the refine fails with a 400
// that reads like a fault in the rules. NVIDIA's build does this with
// max_context and reasoning. Which fields a given endpoint accepts cannot be
// known ahead of the call, so the answer is to read the refusal and ask again
// without them.
//
// Only names that went out are returned, so a message mentioning a field this
// extension never sent cannot make it drop something it needs.
function rejectedFields(msg, sent) {
    if (!msg || !sent.length)
        return [];
    if (!/unsupported|unrecognized|unknown|not supported|invalid.{0,20}(param|argument|field)/i.test(msg))
        return [];
    const named = new Set();
    // Providers quote the offending name in backticks, single or double quotes.
    for (const m of msg.matchAll(/[`'"]([A-Za-z_][A-Za-z0-9_]*)[`'"]/g))
        named.add(m[1]);
    // And some list them bare after the colon.
    const tail = /(?:parameter\(s\)|parameters|arguments?|fields?)\s*:?\s*([^.\n]+)/i.exec(msg);
    if (tail)
        for (const bit of tail[1].split(/[,\s]+/)) {
            const name = bit.replace(/[`'"]/g, '').trim();
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
                named.add(name);
        }
    return sent.filter((f) => named.has(f));
}
// The connection each chat's last reply used, by chat. Lumiverse tells an
// interceptor which connection a reply goes to: the one the chat is set to,
// or the one picked in Lumiverse. Nothing else says which one was picked, and
// a call that names no connection goes to the default one. The prompt is
// handed back as it came and is never read or kept.
const seenConnection = new Map();
// Enough for someone moving between many chats. The oldest goes first.
const SEEN_CONNECTION_MAX = 50;
const connectionInterceptor = async (messages, context) => {
    try {
        const type = String((context && context.generationType) || '').toLowerCase();
        // A background call or a prompt preview is not a reply in the chat.
        if (context && context.dryRun !== true && type !== 'quiet') {
            const chat = context.chatId ? String(context.chatId) : '';
            const id = context.connectionId ? String(context.connectionId) : '';
            if (chat && id) {
                seenConnection.delete(chat);
                seenConnection.set(chat, id);
                while (seenConnection.size > SEEN_CONNECTION_MAX)
                    seenConnection.delete(seenConnection.keys().next().value);
            }
        }
    }
    catch (_) { /* noting the connection must never cost anyone their reply */ }
    return messages;
};
// Registering without the permission does nothing and raises nothing, and a
// grant can come while the extension runs, so this is tried at startup and
// again on every change to the grants. The flag stops a second registration.
let interceptorOn = false;
function tryRegisterInterceptor() {
    if (interceptorOn)
        return;
    try {
        const perms = spindle.permissions;
        if (perms && typeof perms.has === 'function' && !perms.has('interceptor'))
            return;
    }
    catch (_) { }
    try {
        spindle.registerInterceptor(connectionInterceptor);
        interceptorOn = true;
    }
    catch (_) {
        try {
            spindle.log.warn('auto-refine: could not register the interceptor, so a refine cannot follow the connection you picked');
        }
        catch (__) { }
    }
}
// The connection a chat is set to, and the model set on it, read from the
// chat's own settings. Empty when the chat is not set to one or cannot be
// read, which leaves the call to Lumiverse's default connection.
async function chatConnection(chatId, userId) {
    const none = { id: '', model: '' };
    if (!spindle.chats || typeof spindle.chats.get !== 'function')
        return none;
    try {
        const chat = await spindle.chats.get(chatId, userId);
        const meta = chat && chat.metadata && typeof chat.metadata === 'object' ? chat.metadata : {};
        const id = typeof meta.connection_profile_id === 'string' ? meta.connection_profile_id.trim() : '';
        const m = id && typeof meta.connection_model === 'string' ? meta.connection_model.trim() : '';
        return { id: id, model: m };
    }
    catch (_) {
        return none;
    }
}
async function askModel(text, isUser, scene, userId, use, drop, 
// Set when this is one of several rewrites written at once. Its call is
// added to the group so the rest can be stopped once one passes, and it does
// not stream, since several streams would report one count over another.
group, 
// The note that goes with an ask made again after a refusal, softened
// rewrite or empty answer. Added after the whole prompt, so it is the
// last thing the model reads.
note, 
// A pass's own model setup. Without one, the Model tab's settings are used.
model, 
// The refine this call is part of, when it is refining a message.
run, 
// Whether the caller has a wait left for a busy provider. A stream turned
// away before its first piece is then handed back to be waited out, and
// otherwise falls back to the plain call.
canWait) {
    const controller = typeof globalThis.AbortController === 'function'
        ? new globalThis.AbortController()
        : null;
    // Zero is off, and waits for as long as the model takes. A reasoning model on
    // a high effort level can think for minutes before it writes a character, and
    // a cap that fires mid-thought throws away work that was about to arrive.
    // Fitted to the connection this call goes to, unless the reader turned that
    // off.
    let ms = 0;
    let timer = null;
    // Set when the plain call itself failed, rather than something before it.
    let plainFailed = false;
    // Whether the model had started writing, for what a time limit says.
    let wrote = false;
    if (controller) {
        controller.__arfWhy = '';
        // Held whether or not there is a timer, because Stop uses this too, and
        // with the timeout off it is the only way to end a run.
        holdRun(userId, controller, run);
        if (group)
            group.controllers.add(controller);
    }
    try {
        const fitted = await waitOfCall(model, scene && scene.chatId ? String(scene.chatId) : '', userId);
        ms = fitted.secs * 1000;
        if (controller && ms)
            timer = setTimeout(() => {
                try {
                    controller.__arfWhy = 'timeout';
                    controller.abort();
                }
                catch (_) { }
            }, ms);
        // Only the values the reader actually changed. An empty object is left out
        // so the connection's own preset stays in charge, which is what somebody
        // who never opened the sampler section expects.
        let params = cleanSamplers(model);
        if (params && drop && drop.length) {
            const kept = {};
            for (const key of Object.keys(params))
                if (drop.indexOf(key) < 0)
                    kept[key] = params[key];
            params = Object.keys(kept).length ? kept : null;
        }
        // The connection the reader picked for refining, which is the point of
        // being able to pick one: a rewrite does not need the model you roleplay
        // with, and running it on a cheaper one is most of the saving.
        let useConnection = model ? model.connectionId : connectionId;
        // With none picked, a call that names no connection goes to the default
        // one. The refine goes where the chat's replies go: the connection its
        // last reply used, or the one the chat is set to, with the model set on it.
        if (!useConnection && scene.chatId) {
            const bound = await chatConnection(scene.chatId, userId);
            useConnection = seenConnection.get(scene.chatId) || bound.id;
            if (useConnection && useConnection === bound.id && bound.model && !(params && params.model))
                params = Object.assign({}, params || {}, { model: bound.model });
        }
        // Counted with the tokenizer of the model that answers, which is often
        // not the model of the main connection.
        const countWith = (params && typeof params.model === 'string' && params.model) || (await modelOf(useConnection, userId));
        countModel.set(String(userId || ''), countWith);
        let built;
        try {
            built = await buildPrompt(text, isUser, scene, userId, undefined, use);
        }
        finally {
            countModel.delete(String(userId || ''));
        }
        const req = { messages: built };
        if (note && note.text)
            req.messages.push({ role: note.role, content: note.text });
        // What this one refine put through the model, sent on once the answer is
        // in. Not awaited: counting is worth a line in the panel and is not worth
        // holding the rewrite behind, and a count that never arrives leaves the
        // panel showing the last one rather than showing nothing.
        const reportUsed = (answer) => {
            const asked = req.messages.map((m) => String((m && m.content) || '')).join('\n');
            // The run this answer belongs to, taken before the counting starts. A
            // count that comes back after the next refine has begun belongs to a
            // refine that is over, and adding it to the new one would report somebody
            // the previous reply's tokens on top of this one's.
            const key = String(userId || '');
            const run = usedRun.get(key);
            if (!run)
                return;
            Promise.all([countSaying(asked, userId, countWith), countSaying(answer, userId, countWith)])
                .then(([sent, back]) => {
                if (usedRun.get(key) !== run)
                    return;
                run.sent += sent.n;
                run.back += back.n;
                run.cost +=
                    (sent.n / 1e6) * (model ? model.costIn : costIn) + (back.n / 1e6) * (model ? model.costOut : costOut);
                if (!sent.counted || !back.counted)
                    run.counted = false;
                tell(userId, {
                    type: 'refine_used',
                    at: Date.now(),
                    sent: run.sent,
                    back: run.back,
                    counted: run.counted,
                    cost: run.cost,
                });
            })
                .catch(() => { });
        };
        if (params)
            req.parameters = params;
        if (useConnection)
            req.connection_id = useConnection;
        // Who the call is for. Without it an operator-scoped install refuses the
        // whole request with "userId is required for operator-scoped extensions",
        // which is a refusal rather than a fault and read as a broken rule.
        if (userId)
            req.userId = userId;
        // Off by default. A rewrite is not a reasoning problem, and paying for
        // extended thinking on every reply is the cost nobody notices until the
        // bill arrives. Inherit leaves the field off entirely, which is what hands
        // the question back to the connection's own settings.
        const think = reasoningFor(model);
        if (think && !(drop && drop.indexOf('reasoning') >= 0))
            req.reasoning = think;
        if (controller)
            req.signal = controller.signal;
        // Streamed when the host can, and not otherwise. Nothing about the refine
        // changes either way: the whole answer is judged when it is complete. What
        // streaming buys is the panel being able to say "writing, 300 characters"
        // instead of sitting silent for forty seconds, which is the difference
        // between slow and broken.
        const canStream = streamProgress &&
            !group &&
            spindle.generate &&
            typeof spindle.generate.quietStream === 'function';
        if (canStream) {
            let text = '';
            let said = 0;
            // Whether any of the answer has arrived, its thinking included. From
            // then on the provider is writing it, and charging for it.
            let got = false;
            try {
                const flow = await spindle.generate.quietStream(req);
                for await (const bit of flow) {
                    // Pieces of the answer, of the thinking, which is not counted, and one
                    // at the end with the whole answer, which is the one kept.
                    if (bit && typeof bit === 'object' && bit.type === 'done') {
                        const all = String(bit.content == null ? '' : bit.content);
                        if (all)
                            text = all;
                        break;
                    }
                    const any = typeof bit === 'string' ? bit : String((bit && (bit.token || bit.content || bit.delta || bit.text)) || '');
                    if (any)
                        got = wrote = true;
                    const piece = bit && typeof bit === 'object' && bit.type === 'reasoning' ? '' : any;
                    if (!piece)
                        continue;
                    text += piece;
                    // Reported at most a few times a second: a token-by-token message to
                    // the frontend would cost more than the refine.
                    const now = Date.now();
                    if (now - said > 300) {
                        said = now;
                        // The length, and the working, and not the rewrite.
                        //
                        // The rewrite is what the card shows when the refine finishes, marked
                        // against what was there before, so streaming it as well would be
                        // sending the same words twice. The working is different: it is
                        // written before the rewrite and is gone by the time anything
                        // lands, so if it is not sent while it is happening it cannot be
                        // seen at all.
                        tell(userId, {
                            type: 'refine_progress',
                            stage: 'writing',
                            chars: text.length,
                            notes: workingSoFar(text),
                        });
                    }
                }
                reportUsed(text);
                return { content: text, error: '' };
            }
            catch (e) {
                if (e && e.name === 'AbortError')
                    throw e;
                const why = String((e && e.message) || e || 'no reason given');
                // Part of the answer arrived, so it is not sent again and paid twice.
                if (got && !turnedAway(why)) {
                    say('warn', 'the stream broke after the model started writing: ' + why);
                    return { content: '', error: 'the connection broke after the model had started writing: ' + why, late: true };
                }
                // Turned away before the model read it, with a wait left: waited out,
                // and counted as a wait.
                if (canWait && turnedAway(why))
                    return { content: '', error: why };
                // Anything else that came before any of the answer, such as a host
                // that cannot stream this connection, a 504 or a dropped connection,
                // falls through to the plain call rather than failing the refine.
                say('warn', 'streaming failed, falling back: ' + why);
            }
        }
        tell(userId, {
            type: 'refine_progress',
            stage: (model ? model.thinkingMode : thinkingMode) === 'off' ? 'asking' : 'thinking',
            waitSecs: fitted.secs,
        });
        let result;
        try {
            result = await spindle.generate.quiet(req);
        }
        catch (e) {
            plainFailed = true;
            throw e;
        }
        const answer = String((result && result.content) || '');
        reportUsed(answer);
        return { content: answer, error: '' };
    }
    catch (e) {
        const msg = (e && e.message) || String(e);
        if (e && e.name === 'AbortError') {
            // Two things abort this, and they are not the same news. A timeout is the
            // model failing to answer; a stop is the reader deciding they did not
            // want it after all, which is not a fault and should not read as one.
            const why = controller && controller.__arfWhy;
            if (why === 'stopped')
                return { content: '', error: 'you stopped it' };
            if (why === 'called off')
                return { content: '', error: 'the refine was called off' };
            if (why === 'not needed')
                return { content: '', error: 'another rewrite written at the same time was used' };
            return {
                content: '',
                error: wrote
                    ? 'the model was still writing when the time limit of ' + Math.round(ms / 1000) + 's ran out'
                    : 'the model did not answer within ' + Math.round(ms / 1000) + 's',
            };
        }
        // The provider turned the request down over a field it does not take. Ask
        // again without the fields it named, once: a second refusal is a real one.
        if (!drop) {
            const sentParams = cleanSamplers(model);
            const sent = (sentParams ? Object.keys(sentParams) : []).concat(reasoningFor(model) ? ['reasoning'] : []);
            const bad = rejectedFields(String(msg), sent);
            if (bad.length) {
                say('warn', 'the connection refused ' + bad.join(', ') + ', asking again without');
                if (timer != null)
                    clearTimeout(timer);
                dropRun(userId, controller);
                return askModel(text, isUser, scene, userId, use, bad, group, note, model, run, canWait);
            }
        }
        if (typeof msg === 'string' && msg.indexOf('PERMISSION_DENIED:') === 0)
            return { content: '', error: 'the generation permission is not granted' };
        // A refusal that reads as a bug in your rules unless it is named.
        if (typeof msg === 'string' && msg.indexOf('userId is required') >= 0)
            return {
                content: '',
                error: 'Lumiverse could not tell which account this refine was for. Reload the page, and if it keeps happening it is worth reporting.',
            };
        if (typeof msg === 'string' && PERSONAL_INSTALL.test(msg))
            return { content: '', error: PERSONAL_WORDS };
        // A plain call hands nothing back until the whole answer is written, so
        // an error from it may have come after the model started writing. Only a
        // call the provider turned away before the model read it is known to cost
        // nothing.
        return { content: '', error: msg, late: plainFailed && !turnedAway(String(msg)) };
    }
    finally {
        if (timer != null)
            clearTimeout(timer);
        dropRun(userId, controller);
        // Out of the group once it has an answer, so only calls still waiting
        // are stopped when another rewrite is used.
        if (group)
            group.controllers.delete(controller);
    }
}
// The greeting is the first message when it is the assistant's, and it is not
// refined unless Refine the greeting is on. Read from the chat rather than
// assumed, because a chat that opens on a user message has no greeting at all.
// With the switch on there is no greeting to leave out, so this answers null.
function greetingIdOf(msgs) {
    if (refineGreeting)
        return new Set();
    return firstGreetingIdOf(msgs);
}
// The greeting whatever the switch says, for the automatic pass, which never
// refines it. A greeting swiped or regenerated still arrives as a finished
// reply, and only a press of a button may change it.
//
// Every greeting: the first message, and each one Lumiverse marks as a
// greeting. A group chat adds a greeting in the middle of the chat for each
// member who joins after it starts.
function firstGreetingIdOf(msgs) {
    const ids = new Set();
    if (!Array.isArray(msgs))
        return ids;
    if (msgs[0] && msgs[0].role === 'assistant')
        ids.add(msgs[0].id);
    for (const m of msgs)
        if (m && m.role === 'assistant' && m.extra && m.extra.greeting === true)
            ids.add(m.id);
    return ids;
}
// The last thing the character said, which is what "the latest reply" means,
// or with role 'user' the last message of yours. The greeting is skipped
// because it is never refined, so a chat holding only a greeting answers no
// rather than offering the one message that will always be refused.
function latestReply(msgs, greetingId, role = 'assistant') {
    for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (!m || m.role !== role)
            continue;
        if (greetingId.has(m.id))
            continue;
        if (!String(m.content == null ? '' : m.content).trim())
            continue;
        return m;
    }
    return null;
}
// The id of the latest reply in a chat, or nothing when the chat cannot be
// read or has no reply. Nothing is passed on as it is, and refineMessage then
// says why there was nothing to refine.
async function latestReplyId(chatId, role = 'assistant') {
    try {
        const msgs = await spindle.chat.getMessages(chatId);
        if (!Array.isArray(msgs))
            return null;
        const m = latestReply(msgs, greetingIdOf(msgs), role);
        return m ? m.id : null;
    }
    catch (_) {
        return null;
    }
}
// Several rewrites of the same text, asked for at the same time. Each is
// judged the moment it arrives, and the first that passes every check is the
// answer: the rest are stopped, since nothing would use them. With none
// passing, the last check that failed is the answer, so the refusal says what
// went wrong. With every call failing, the last error is, so a rate limit is
// waited out the same way as for one rewrite.
async function askAtOnce(count, input, isUser, scene, userId, use, note, model, run) {
    const group = { controllers: new Set() };
    say('info', 'writing ' + count + ' rewrites at once');
    return new Promise((resolve) => {
        let left = count;
        let over = false;
        let failed = null;
        let error = '';
        // Whether the error kept may have come after the model started writing.
        let late = false;
        const finish = (out) => {
            if (over)
                return;
            over = true;
            for (const c of group.controllers) {
                try {
                    if (!c.__arfWhy)
                        c.__arfWhy = 'not needed';
                    c.abort();
                }
                catch (_) { }
            }
            resolve(out);
        };
        // The failure handed back when none pass. One a new try could fix is
        // kept over one it could not, so a refusal among them still leads to
        // Ask again when a check fails.
        const keep = (v) => {
            if (!failed || (!worthRetrying(failed.why) && worthRetrying(v.why)))
                failed = v;
        };
        for (let i = 0; i < count; i++) {
            askModel(input, isUser, scene, userId, use, undefined, group, note, model, run)
                .then((a) => {
                if (over)
                    return;
                if (a.error) {
                    // A decline as reasoning_extraction is decided from the prompt,
                    // which every copy shares, so the others are stopped and it is
                    // passed on as an error, which is not asked again.
                    if (REASONING_BLOCK.test(String(a.error))) {
                        finish({ error: a.error, verdict: null });
                        return;
                    }
                    // A provider's filter stopping one of them is a refusal, judged
                    // the same way as for a single rewrite.
                    if (REFUSAL_ERROR.test(String(a.error)))
                        keep({ ok: false, text: '', why: 'the model declined to rewrite it, through the provider\'s filter: ' + a.error });
                    else {
                        // A call that may already have been charged decides it: the
                        // ask is not sent again, so its error is the one kept.
                        if (a.late || !late)
                            error = a.error;
                        late = late || !!a.late;
                    }
                    return;
                }
                const v = judge(a.content, input, true, scene && scene.wornForms);
                if (v.ok)
                    finish({ error: '', verdict: v });
                else
                    keep(v);
            })
                .catch((e) => {
                error = (e && e.message) || String(e);
                late = true;
            })
                .then(() => {
                left -= 1;
                if (left > 0 || over)
                    return;
                finish(failed ? { error: '', verdict: failed } : { error: error || 'no rewrite came back', verdict: null, late: late });
            });
        }
    });
}
// One refine, held from start to end so Stop always finds it. The calls to the
// models are held on their own as well, so Stop cuts those short, but a refine
// spends real time between them: reading the chat, gathering lore and memory,
// building the prompt, saving. Held only around the calls, a Stop pressed in
// one of those stretches found nothing, said nothing was running, and the
// refine went on. Here a Stop marks the run, and the run stands down at the
// next step.
async function refineMessage(chatId, messageId, userId, byHand, 
// Set when a refine was asked for on part of a reply rather than the whole of
// it. text is what the selection read as on screen, ordinal says how many
// identical runs came before it.
pick, 
// The reader's instruction for this refine alone, from the box in the
// panel. Only a refine started by hand carries one.
asked, 
// The preset picked for this refine alone. It runs once, in place of the
// prompt on the Prompt tab and of the list of passes.
preset) {
    const run = {
        stopped: false,
        abort() {
            run.stopped = true;
        },
        chatId: String(chatId),
        messageId: messageId == null ? '' : String(messageId),
        who: keyOf(userId),
        mine: false,
        text: '',
        calledOff: '',
    };
    holdRun(userId, run);
    liveRuns.add(run);
    if (preset)
        pickedNow.add(preset);
    try {
        const out = await refineRun(run, chatId, messageId, userId, byHand, pick, asked, preset);
        // Called off while it ran. Whatever the call that was cut short said, the
        // reason is the one the refine was called off for, and it is not a
        // failure. A rewrite that was saved before then stays saved.
        if (run.calledOff && !out.ok)
            return { ok: false, stood: true, notes: out.notes, why: run.calledOff };
        // Stopped with Stop. The reader asked for nothing more to happen to this
        // message, so it is not a failure, and swapAfter makes no word swaps and
        // asks Cut filler nothing on the reply as it was.
        if (run.stopped && !out.ok)
            return { ...out, ok: false, stood: true };
        return out;
    }
    finally {
        if (preset)
            pickedNow.delete(preset);
        liveRuns.delete(run);
        dropRun(userId, run);
    }
}
const liveRuns = new Set();
const WHY_WAITING_YES = 'waiting for you to say yes';
const WHY_STOPPED = 'a reply in this chat was stopped while the refine was running, so the refine was stopped too';
const WHY_DELETED = 'that message was deleted while it was being refined, so the refine was stopped';
const WHY_SWIPE_DELETED = 'a swipe of that message was deleted while it was being refined, so the refine was stopped';
const WHY_CHAT_DELETED = 'the chat was deleted while a message in it was being refined, so the refine was stopped';
// When a reply was last stopped in each chat, for a pass that was still
// waiting its turn when it happened.
const stoppedAt = new Map();
const STOPPED_MAX = 50;
function callOff(userId, hit, why) {
    const who = keyOf(userId);
    let n = 0;
    for (const run of Array.from(liveRuns)) {
        // On a server with several accounts, only the account the event is for.
        if (run.who !== who && run.who !== '' && who !== '')
            continue;
        if (run.stopped || !hit(run))
            continue;
        run.calledOff = why;
        run.stopped = true;
        n++;
        // Every call and wait this refine holds, and nothing else of the account's.
        for (const set of running.values()) {
            for (const c of Array.from(set)) {
                if (!c || c.__arfRun !== run)
                    continue;
                try {
                    c.__arfWhy = 'called off';
                    c.abort();
                }
                catch (_) { }
            }
        }
        say('info', why);
    }
    return n;
}
async function refineRun(run, chatId, messageId, userId, byHand, pick, asked, preset) {
    if (!masterOn)
        return { ok: false, why: 'Auto Refine is switched off' };
    // Only by hand. The automatic pass has nobody typing an instruction for it.
    const instruction = byHand ? instructionFrom(asked) : '';
    if (chatsOff.has(String(chatId)))
        return { ok: false, why: 'Auto Refine is switched off in this chat' };
    let msgs = [];
    try {
        msgs = await spindle.chat.getMessages(chatId);
    }
    catch (e) {
        return { ok: false, why: 'the chat could not be read: ' + ((e && e.message) || 'no reason given') };
    }
    if (!Array.isArray(msgs) || !msgs.length)
        return { ok: false, why: 'the chat came back empty' };
    const greetingId = greetingIdOf(msgs);
    // No id means "the latest reply", which is what the panel's button and the
    // floating button are both named. They send no id whenever nothing has
    // rendered since the page loaded, which on a chat you opened and did not add
    // to is every time. Left to fall through the lookup below it comes back as
    // "that message is not in this chat any more", so the button does nothing and
    // says something untrue about why.
    //
    // Resolved here rather than in the panel because this is the side holding the
    // messages. The panel only knows what it happened to watch arrive.
    const m = messageId == null || messageId === ''
        ? latestReply(msgs, greetingId)
        : msgs.find((x) => x && x.id === messageId) || null;
    if (!m)
        return {
            ok: false,
            why: messageId == null || messageId === ''
                ? 'there is no reply in this chat to refine yet'
                : 'that message is not in this chat any more',
        };
    // The message is known now, so the run can be called off by what happens
    // to it (see callOff).
    run.messageId = String(m.id);
    run.mine = m.role === 'user';
    if (greetingId.has(m.id))
        return { ok: false, why: 'the greeting is not refined while Refine the greeting is off. To refine it, turn that on, on the Guardrails tab' };
    if (m.role !== 'assistant' && m.role !== 'user')
        return { ok: false, why: 'only replies and your own messages can be refined' };
    // Never on the automatic pass. That pass fires off a reply arriving, and
    // rewriting what the reader just typed because the character answered it is
    // not something to do without being asked.
    //
    // By hand it goes ahead with no setting in the way. There was a switch here
    // and it was asking the same question twice: pressing the refine button on
    // your own message is already you asking for exactly this.
    if (m.role === 'user' && !byHand)
        return { ok: false, why: 'your own messages are only refined when you ask for one' };
    if (!byHand && firstGreetingIdOf(msgs).has(m.id))
        return { ok: false, why: 'the greeting is only refined when you ask for it, never by the automatic pass' };
    // What to refine holds for a refine asked for by hand too. The panel hides
    // the buttons for the side that is off, and this is the same rule for any
    // way in it does not cover, such as a selection.
    if (m.role === 'assistant' && !repliesOn)
        return { ok: false, why: 'only your own messages are refined, as set in What to refine' };
    if (m.role === 'user' && !mineOn)
        return { ok: false, why: 'only replies are refined, as set in What to refine' };
    // Checked here rather than at the top, because which prompt is used depends
    // on whose message this is and the two can be in different states.
    // Told apart from a prompt that is there and wrong, because the answer is
    // different: this one clears itself the moment the panel is open.
    // A preset picked for this refine brings a prompt of its own, checked when it
    // arrived.
    if (!preset && !activeBlocks(m.role === 'user').length)
        return {
            ok: false,
            why: 'your prompt has not reached the backend yet, so nothing was sent. Opening the Auto Refine tab hands it over',
        };
    if (!preset && !promptHasTurn(m.role === 'user'))
        return {
            ok: false,
            why: 'no block in your ' +
                (m.role === 'user' ? 'own-messages prompt' : 'prompt') +
                ' contains {{message}}, so the model would never see it',
        };
    if (beingWritten(chatId, m.id))
        return { ok: false, stood: true, why: WRITING_WHY };
    const original = String(m.content == null ? '' : m.content);
    if (!original.trim())
        return { ok: false, why: 'that message is empty' };
    run.text = original;
    // Still holding the refine it was already given, so there is nothing new to
    // do with it. Asked here, against the text in front of us, rather than off
    // the message id: swipes, regenerates, deleted swipes and edits all
    // leave the id alone and put different words behind it, and every one of
    // those is a reply this pass has never seen. Auto Retry re-rolling a refusal
    // is that case, several times in a row.
    //
    // Pressing the button is held to this as well. Refining the same words twice
    // is a model call that buys a second opinion on a passage nobody changed, and
    // somebody who wants one turns the setting on.
    //
    // An instruction is a request for something new, so a reply refined before
    // is refined again with one. So is a preset picked for this refine.
    if (!refineAgain && !instruction && !preset && refined.get(String(m.id)) === markOf(original))
        return { ok: false, stood: true, why: 'this reply is still holding the refine it was given' };
    // The ceiling above. Only the automatic pass counts against it: pressing the
    // button is somebody asking for this one, now, and a person pressing a button
    // twelve times is not a loop.
    if (!byHand && (passes.get(String(m.id)) || 0) >= PASS_CEILING)
        return {
            ok: false,
            stood: true,
            why: 'this reply has been refined ' +
                PASS_CEILING +
                ' times already, so the automatic pass has stopped on it. Press the button if you want another',
        };
    // A reply where the model refused is not writing to improve. Rewriting it
    // costs a call and gives back another refusal. Only the automatic pass skips
    // it: pressing the button is somebody asking for this one.
    if (!byHand && m.role === 'assistant' && skipRefusals && replyRefused(original))
        return {
            ok: false,
            stood: true,
            why: 'the reply is the model refusing, so it was not refined. Turn off Leave a refusal as it is to refine it anyway',
        };
    // Who this is and what led up to it. Both are best-effort: a chat with no
    // card, or a reader who has not granted the two read permissions, refines
    // with the blocks left out rather than not refining at all.
    //
    // Only what the prompt is going to use. The card is read either way, because
    // its name is what the chat history is written with whether or not a block shows
    // the description.
    const isUser = m.role === 'user';
    // What this refine is going to run. One pass is the list on the Prompt tab
    // under its own name, so the walk further down is the only path either way and
    // the single pass case cannot drift away from the chained one.
    //
    // Replies run the passes for replies. Your own messages run the passes for
    // your messages, built from each preset's prompt for them, or run once with
    // their own prompt when that list is empty.
    const chain = preset
        ? [preset]
        : chainFor(isUser) || [{ name: 'the prompt', blocks: activeBlocks(isUser) }];
    const reads = (preset && preset.reads) || {};
    // Every block any pass is going to send. The scene is built once, before the
    // first pass runs, so a macro only the last pass asks for still has to be
    // gathered for it.
    const willSend = [];
    for (const one of chain)
        for (const b of one.blocks)
            willSend.push(b);
    // An instruction no block sends would be dropped, and the refine paid for
    // without it. Refused before anything is read or spent.
    if (instruction && instructionRole === 'block' && !promptWants(INSTRUCTION_MACRO, isUser, willSend))
        return { ok: false, why: whyNoInstructionBlock(isUser, preset && preset.name) };
    const cardBy = cardReplyFor(msgs, m);
    const card = await gatherCard(chatId, userId, cardBy ? speakerOf(cardBy) : '', cardBy ? speakerIdOf(cardBy) : '');
    const at = msgs.findIndex((x) => x && x.id === m.id);
    // Read out here rather than inside the object, because the worn phrases are
    // checked against it and one field of an object cannot read another.
    //
    // The card is read on every refine either way, so it costs nothing. The
    // lorebook is only used where a block was already asking for it: fetching it
    // solely for this would be the extra call this feature promises not to make.
    const lore = promptWants(LORE_MACRO, isUser, willSend) ? await gatherLore(chatId, userId, reads) : '';
    // Only where the chat history is going out and the labels are on, since it is a
    // macro call and a label is the only thing it is for.
    const youName = nameSpeakers && promptWants(HISTORY_MACRO, isUser, willSend)
        ? await gatherPersonaName(chatId, card.id, userId)
        : '';
    let scene = {
        character: card.text,
        context: promptWants(HISTORY_MACRO, isUser, willSend)
            ? await gatherHistory(msgs, at, card.name, userId, youName, reads)
            : '',
        lore: lore,
        memory: promptWants(MEMORY_MACRO, isUser, willSend) ? await gatherMemory(chatId, userId) : '',
        worn: promptWants(OVERUSED_MACRO, isUser, willSend)
            ? gatherWorn(msgs, at, card.name, card.text + '\n' + lore)
            : '',
        // Straight after gatherWorn, with no wait between, so the list is this
        // refine's.
        wornForms: promptWants(OVERUSED_MACRO, isUser, willSend) ? wornListed.slice() : [],
        name: card.name,
        chatId: chatId,
        characterId: card.id,
        instruction: instruction,
    };
    if (instruction)
        tell(userId, { type: 'instruction_sent', chatId: chatId, messageId: m.id, chars: instruction.length });
    // The model's own working is cut off rather than sent. It is not prose, and a
    // rewrite of it would be invisible in the place people look.
    const split = splitThinking(original);
    // A message that is working and nothing else has no prose in it to rewrite.
    // Without this the refiner is sent an empty passage and answers whatever a
    // model answers to that.
    if (!split.body.trim())
        return {
            ok: false,
            why: 'that message is only the model working, so there is nothing to refine',
        };
    // Only where a block asks for it, and never for your own messages.
    // Said in the Log, with its size and whether it was cut, since a real
    // request is not shown anywhere.
    if (!isUser && promptWants(REPLY_THINKING_MACRO, isUser, willSend)) {
        const fit = await fitThinking(replyThinkingOf(m, split.head), maxThinkingTokens, userId);
        scene = { ...scene, replyThinking: fit.text };
        if (fit.text)
            tell(userId, { type: 'reply_thinking_sent', chatId: chatId, messageId: m.id, tokens: fit.tokens, of: fit.of });
    }
    // Where the selection sits in the body. Worked out against the body rather
    // than the whole message, because the model's own working is in front of it
    // and counting through that would put every offset out by its length.
    // Two models: the second model reads the reply before the refine model is
    // asked. Always on the automatic pass. On a refine started with a button only
    // when the reader asked for that, since pressing it is already a decision the
    // reply needs one. Never on a selection, which is part of a reply and not what the checks
    // are about, and never on the reader's own message, which is not a reply.
    if (run.stopped)
        return { ok: false, stood: true, why: 'stopped before anything was asked' };
    // Never with an instruction either: the reader asked for a change of their
    // own, so whether the checks find anything is not the question.
    const jevReads = judgeMode === 'two' && (!byHand || (judgeByHand && m.role !== 'user')) && !pick && !instruction;
    const jevWorn = jevReads && judgeWorn ? scene.worn || gatherWorn(msgs, at, card.name, card.text + '\n' + lore) : '';
    const jevBefore = jevReads && judgeBefore ? replyBefore(msgs, at) : '';
    if (jevReads) {
        tell(userId, { type: 'refine_progress', stage: 'judging' });
        const worn = jevWorn;
        // Held like a call to the refine model, so Stop reaches it and calls the
        // second model off.
        let stopped = false;
        const ask = typeof globalThis.AbortController === 'function' ? new globalThis.AbortController() : null;
        const handle = { abort: () => { stopped = true; try {
                if (ask)
                    ask.abort();
            }
            catch (_) { } } };
        holdRun(userId, handle, run);
        let verdict;
        try {
            verdict = await judgeReply(userId, split.body, worn, jevBefore, ask ? ask.signal : undefined);
        }
        finally {
            dropRun(userId, handle);
        }
        if (stopped)
            return { ok: false, stood: true, why: 'stopped while ' + who() + ' was reading the reply' };
        tell(userId, {
            type: 'judge_said',
            chatId: chatId,
            messageId: m.id,
            refine: verdict.refine,
            failed: !!verdict.failed,
            why: verdict.why || '',
            scores: verdict.scores || [],
            cost: verdict.cost || 0,
            model: verdict.model || '',
            over: judgeOver,
        });
        if (!verdict.refine) {
            const top = Math.max(0, ...(verdict.scores || []).map((x) => x.pct));
            return {
                ok: false,
                stood: true,
                why: who(verdict.model) + ' found nothing that needs a refine: no check reached ' + judgeOver + '%, and the highest was ' + top + '%',
            };
        }
        // Handed on for {{checks_found}}. Empty when it could not decide, since then
        // there is nothing it found.
        if (!verdict.failed)
            scene = { ...scene, jevFound: jevFoundText(verdict.scores, judgeOver, verdict.model) };
        // Said in the Log, since a real request is not shown anywhere and the
        // preview never asks the second model. Only when a block is there to take it.
        if (scene.jevFound && wantsFound(isUser, willSend))
            tell(userId, { type: 'jev_found_sent', chatId: chatId, messageId: m.id, count: jevHits(verdict.scores, judgeOver).length });
    }
    let pickAt = null;
    if (pick && String(pick.text || '').trim()) {
        pickAt = pickedSpan(split.body, String(pick.text), pick.ordinal);
        if (!pickAt)
            return {
                ok: false,
                why: 'what you selected is not in that reply any more, so nothing was sent',
            };
    }
    // What the model is actually given. A selection hands over the part you picked
    // and nothing else, so every check on the answer, its length included, is
    // measured against the part rather than the reply around it.
    const target = pickAt ? split.body.slice(pickAt.start, pickAt.end) : split.body;
    // Markup is lifted out and stood in for, so the model cannot mangle what it
    // was never meant to touch.
    const armed = shieldReply(target);
    if (armed.text.search(TOKEN_ANY) >= 0)
        scene = { ...scene, shieldNote: protectNote == null ? SHIELD_NOTE : protectNote };
    // The reply the selection came out of, with the part being rewritten marked,
    // so a prompt can show the model what surrounds the fragment it was given.
    // Left unset on an ordinary refine, which keeps the block carrying it out of
    // the prompt rather than sending an empty heading.
    if (pickAt)
        scene = {
            ...scene,
            wholeReply: split.body.slice(0, pickAt.start) +
                '<<<' +
                split.body.slice(pickAt.start, pickAt.end) +
                '>>>' +
                split.body.slice(pickAt.end),
        };
    // Asked, judged, and asked again when the answer failed a check. A refusal, a
    // preamble or a softened rewrite is usually the same model having a bad turn
    // rather than a settled opinion, and the same request often comes back clean.
    // Off by default, because every extra ask is another call on the bill.
    //
    // Only the checks a second try could fix are retried. A rewrite refused for
    // being too long is a rewrite the model meant, and asking again for the same
    // thing is spending money to be told the same answer.
    // Something is being written in this chat right now. The reply in front of us
    // is on its way out: Auto Retry swipes a refusal, the reader presses
    // regenerate, or the next turn has already started. Refining it would spend a
    // call on writing nobody is going to read.
    //
    // Asked here rather than at the top of this function. Everything above is
    // reads: the chat, the card, the chat history, the lorebook, the memory, several
    // round trips of them, and the swipe that makes this pointless usually lands
    // during those rather than before them. This is the last point before any
    // money is spent.
    if (!byHand && replacing(chatId, m.id))
        return { ok: false, stood: true, why: 'this reply is being written again, so it was left' };
    if (!byHand && retryPending(chatId))
        return { ok: false, stood: true, why: whyLeftForRetry(chatId) };
    // The same question, asked again before each later call: an ask again, a
    // wait for a busy provider, the other connection, or a second refine. Each
    // of those is a paid call on writing that is on its way out.
    const leaving = () => replacing(chatId, m.id) || (!byHand && retryPending(chatId));
    const leftWhy = () => 'the reply started again while the rewrite was being written, or Auto Retry is going to ' + retryWord(chatId) + ' it, so it was not asked again';
    let verdict = { ok: false, text: '', why: 'nothing was tried' };
    let notes = '';
    // A refine is allowed more than one call, so what it used is the run rather
    // than the last ask. Cleared here and added to by each one, or a panel would
    // report a retried refine at a quarter of what it cost.
    startUsed(userId);
    const tries = 1 + (Number.isFinite(retryRefine) ? Math.min(3, Math.max(0, retryRefine)) : 0);
    // Two counters, because they are two different things. asks is how many
    // answers there have been to judge, which is what the retry setting limits
    // and what the bill is made of. waits is how many times the provider refused
    // to answer at all, which cost nothing and are limited separately.
    let asks = 0;
    let waits = 0;
    // What the next pass is handed. The shield is applied once, before any of
    // them, so the tokens standing in for markup are the same throughout and the
    // instruction about them stays true for every pass.
    // Every pass in order over start, then the end of the chain judged against
    // the reply it began from. Returns the rewrite, or the refusal to hand back
    // as the refine's answer. Run once, and once more when the second model
    // reads the rewrite and a check still reaches the line.
    async function runChain(start) {
        let carried = start;
        // What each pass was given and what it returned. A chain that came out
        // worse is otherwise one before and one after with three calls somewhere in
        // between, and no way to tell which of them did it.
        //
        // The shielded text, unshielded per pass on the way out, so what a reader is
        // shown is the writing rather than the tokens standing in for its markup.
        const steps = [];
        for (let step = 0; step < chain.length; step++) {
            const pass = chain[step];
            if (chain.length > 1) {
                say('info', 'pass ' + (step + 1) + ' of ' + chain.length + ': ' + pass.name);
                tell(userId, {
                    type: 'refine_progress',
                    stage: 'pass',
                    pass: step + 1,
                    of: chain.length,
                    name: pass.name,
                });
            }
            // Each pass gets its own tries, and its own count of them, or a retry spent
            // on pass one would be taken out of pass two's.
            asks = 0;
            waits = 0;
            verdict = { ok: false, text: '', why: 'nothing was tried' };
            const got = await walkPass(pass, carried);
            if (!got.ok)
                return got;
            if (chain.length > 1)
                steps.push({
                    name: pass.name,
                    setup: pass.model ? pass.model.setup : '',
                    before: unshield(carried, armed.parts).text,
                    after: unshield(got.text, armed.parts).text,
                });
            carried = got.text;
            // Between one pass and the next, because a chain is several calls with real
            // time between them. Auto Retry deciding the reply was a refusal and swiping
            // it, or the reader pressing regenerate, means everything from here on is a
            // rewrite of writing that is on its way out. Checked once at the end too,
            // but on its own that is the whole chain paid for before anybody finds out:
            // a swipe during the second of six passes buys four more calls that were
            // never going to be saved.
            if (step + 1 < chain.length && (replacing(chatId, m.id) || (!byHand && retryPending(chatId)))) {
                say('info', 'the reply started again, or Auto Retry is going to ' + retryWord(chatId) + ' it, so the chain stopped after pass ' + (step + 1));
                return {
                    ok: false,
                    out: {
                        ok: false,
                        stood: true,
                        notes: notes,
                        why: 'the reply started again while the rewrite was being written, or Auto Retry is going to ' +
                            retryWord(chatId) +
                            ' it, so the chain stopped after pass ' +
                            (step + 1) +
                            ' of ' +
                            chain.length,
                    },
                };
            }
        }
        // Sent as soon as the walk is done, ahead of every check that can turn the
        // result down. A chain refused on its total is the one a reader most wants to
        // look through: the refusal says which limit was hit, and this says which pass
        // hit it.
        if (steps.length > 1)
            tell(userId, { type: 'refine_steps', chatId: chatId, messageId: m.id, steps: steps });
        // Each pass was judged against what it was given, which on its own lets a
        // chain drift: three passes each tightening by a third leaves a reply half its
        // length, and no single pass did anything the limits object to. So the end of
        // the chain is judged once more against the reply it started from. Against
        // the reply itself on a second run too, so two runs cannot drift further than
        // one.
        if (chain.length > 1) {
            const whole = judge(carried, armed.text, false);
            if (!whole.ok)
                return {
                    ok: false,
                    out: {
                        ok: false,
                        notes: notes,
                        same: !!whole.same,
                        why: 'across all ' + chain.length + ' passes, ' + whole.why,
                    },
                };
        }
        return { ok: true, text: carried };
    }
    const first = await runChain(armed.text);
    if (!first.ok)
        return first.out;
    let carried = first.text;
    // The second model reads the rewrite as well, when the reader asked for that
    // and it read the reply before it. A check still at or over the line means
    // the refine missed something, so it runs once more on the rewrite, with what
    // was found this time in {{checks_found}}. Once, not until the second model
    // is satisfied: each round is one more call to it and a full refine, and a
    // check it keeps flagging after two rewrites is more likely to be wrong than
    // the refine model.
    if (jevReads && judgeAfter) {
        tell(userId, { type: 'refine_progress', stage: 'rechecking' });
        // Held like any call, so Stop reaches it, and kept held through the second
        // refine too. A Stop there has to stop the first rewrite being saved, and
        // this is how that is known, whatever the refine model's call says.
        let stopped = false;
        const ask = typeof globalThis.AbortController === 'function' ? new globalThis.AbortController() : null;
        const handle = { abort: () => { stopped = true; try {
                if (ask)
                    ask.abort();
            }
            catch (_) { } } };
        holdRun(userId, handle, run);
        try {
            const after = await judgeReply(userId, unshield(carried, armed.parts).text, jevWorn, jevBefore, ask ? ask.signal : undefined);
            if (stopped)
                return { ok: false, stood: true, notes: notes, why: 'stopped while ' + who() + ' was reading the rewrite' };
            tell(userId, {
                type: 'judge_said',
                chatId: chatId,
                messageId: m.id,
                after: true,
                refine: after.refine,
                failed: !!after.failed,
                why: after.why || '',
                scores: after.scores || [],
                cost: after.cost || 0,
                model: after.model || '',
                over: judgeOver,
            });
            if (!after.failed && after.refine) {
                say('info', who(after.model) + ' read the rewrite and a check still reached the line, so it is refined once more');
                scene = { ...scene, jevFound: jevFoundText(after.scores, judgeOver, after.model) };
                if (wantsFound(isUser, willSend))
                    tell(userId, { type: 'jev_found_sent', chatId: chatId, messageId: m.id, after: true, count: jevHits(after.scores, judgeOver).length });
                if (leaving())
                    return { ok: false, stood: true, notes: notes, why: leftWhy() };
                tell(userId, { type: 'refine_progress', stage: 'again' });
                const again = await runChain(carried);
                if (stopped)
                    return { ok: false, stood: true, notes: notes, why: 'stopped during the second refine' };
                if (again.ok)
                    carried = again.text;
                else if (again.out.stood)
                    return again.out;
                // The first rewrite passed every check and is kept. A second one
                // turned down, too long or refused, is no reason to lose it.
                else {
                    say('info', 'the second refine was not used: ' + again.out.why);
                    tell(userId, { type: 'refine_again_dropped', chatId: chatId, messageId: m.id, why: String(again.out.why || '') });
                }
            }
        }
        finally {
            dropRun(userId, handle);
        }
    }
    verdict = { ok: true, text: carried, why: '' };
    // One pass on its own connection, then on the other connection when that
    // is switched on and the first failed in a way another model can answer
    // differently. The other connection gets the same request with a fresh
    // count of asks. When it fails too, the reply is left as it was, with both
    // reasons.
    async function walkPass(pass, input) {
        const got = await walkWith(pass, input, pass.model);
        if (got.ok || got.out.stood || run.stopped || !backupOn || !backupFits(got.out.why))
            return got;
        if (leaving())
            return { ok: false, out: { ok: false, stood: true, notes: notes, why: leftWhy() } };
        // The same connection is not asked twice. Empty on either side is the
        // connection the chat's replies use, worked out the way askModel does.
        const chatsOwn = async () => seenConnection.get(String(chatId)) || (await chatConnection(String(chatId), userId)).id || '';
        const firstId = (pass.model ? pass.model.connectionId : connectionId) || (await chatsOwn());
        const otherId = backupConnection || (await chatsOwn());
        if (firstId === otherId) {
            say('info', 'the other connection is the one that refines, so it was not asked');
            return got;
        }
        // A connection picked and since deleted is said plainly, rather than
        // left to fail with the host's own words.
        if (backupConnection && (await connectionKnown(backupConnection, userId)) === false) {
            say('warn', 'the other connection picked is no longer on your account, so it was not asked. Pick another under Which other connection');
            return {
                ok: false,
                out: Object.assign({}, got.out, {
                    why: got.out.why + '. The other connection picked is no longer on your account, so it was not asked',
                }),
            };
        }
        say('info', 'asking the other connection after: ' + got.out.why);
        tell(userId, { type: 'refine_backup', chatId: chatId, messageId: m.id, why: String(got.out.why || '') });
        // The pass's own thinking, wait and samplers go with it. The prices are
        // left at 0, since they are for the refine connection's model.
        const from = pass.model || {
            setup: '',
            connectionId: connectionId,
            thinkingMode: thinkingMode,
            thinkingEffort: thinkingEffort,
            timeoutSecs: timeoutSecs,
            samplers: samplers && typeof samplers === 'object' ? samplers : {},
            costIn: 0,
            costOut: 0,
        };
        // Named as it was set, so an empty one still goes where the chat's
        // replies go, with the model set on that connection.
        const other = Object.assign({}, from, { connectionId: backupConnection, costIn: 0, costOut: 0 }, backupOwnSamplers ? { samplers: backupSamplers } : {});
        asks = 0;
        waits = 0;
        verdict = { ok: false, text: '', why: 'nothing was tried' };
        const again = await walkWith(pass, input, other);
        // The status line stops saying Other connection once it has answered,
        // so a later pass or reply on the refine connection is not marked.
        tell(userId, { type: 'refine_backup', chatId: chatId, messageId: m.id, done: true });
        if (again.ok) {
            say('info', 'the other connection wrote the rewrite');
            return again;
        }
        if (again.out.stood)
            return again;
        return {
            ok: false,
            out: Object.assign({}, again.out, {
                why: got.out.why + '. The other connection was asked too, and ' + again.out.why,
            }),
        };
    }
    // One pass, asked and judged on one model setup, with the retries it is
    // allowed. Returns the text for the next pass, or the refusal to hand back
    // as the whole refine's answer.
    async function walkWith(pass, input, model) {
        while (true) {
            if (run.stopped)
                return { ok: false, out: { ok: false, stood: true, notes: notes, why: 'stopped before the refine model was asked' } };
            if ((asks > 0 || waits > 0) && leaving())
                return { ok: false, out: { ok: false, stood: true, notes: notes, why: leftWhy() } };
            // The note for this ask, when it is asked again after a failure that has
            // one. The first ask never carries a note.
            const note = asks > 0 ? noteFor(verdict.why) : null;
            if (asks > 0) {
                // The note's name goes to the panel, which says on the Log which note
                // went with the ask.
                tell(userId, { type: 'refine_progress', stage: 'retrying', attempt: asks + 1, of: tries, note: note ? note.about : '' });
                say('info', 'asking again after: ' + verdict.why);
                if (note)
                    say('info', 'the note ' + note.about + ' went with this ask');
            }
            // This call's wait, fitted to the model the way askModel fits it, so the
            // panel's countdown and its give-up timer match the backend's. A pass
            // whose model setup waits longer or shorter than the Model tab is
            // matched too. waitWhy is the line for the Log when it is given longer.
            const fitted = await waitOfCall(model, String(chatId), userId);
            if (fitted.why)
                say('info', fitted.why);
            tell(userId, {
                type: 'refine_progress',
                stage: (model ? model.thinkingMode : thinkingMode) === 'off' ? 'asking' : 'thinking',
                atOnce: refineAtOnce > 1 ? refineAtOnce : 0,
                waitSecs: fitted.secs,
                waitWhy: fitted.why,
            });
            // With Several rewrites at once on, the ask is several at the same time,
            // already judged. A verdict from there goes straight to the checks below.
            let answer;
            let ready = null;
            if (refineAtOnce > 1) {
                const got = await askAtOnce(refineAtOnce, input, m.role === 'user', scene, userId, pass.blocks, note, model, run);
                answer = { content: '', error: got.verdict ? '' : got.error, late: !!got.late };
                ready = got.verdict;
            }
            else
                answer = await askModel(input, m.role === 'user', scene, userId, pass.blocks, undefined, undefined, note, model, run, waits < rateWaits);
            if (answer.error) {
                // The provider was busy. Waiting is what fixes that, and
                // nothing has been spent, so it is worth waiting for: a free tier meters
                // per minute and a local server answers 503 while it loads a model, and
                // both clear on their own. A wrong key does not, and is not waited on.
                // An error that may have come after the model started writing is not
                // sent again either, since the provider may have charged for it, and a
                // second call would be charged as well.
                if (waits < rateWaits && rateLimited(answer.error) && answer.late)
                    return {
                        ok: false,
                        out: {
                            ok: false,
                            why: answer.error + '. It was not sent again, since the model may already have started writing and the provider may have charged for it',
                            notes: notes,
                        },
                    };
                if (waits < rateWaits && rateLimited(answer.error)) {
                    waits++;
                    const ms = rateWait(waits, answer.error);
                    say('info', 'the provider was busy, waiting ' + Math.round(ms / 1000) + 's: ' + answer.error);
                    tell(userId, {
                        type: 'refine_progress',
                        stage: 'waiting',
                        waitMs: ms,
                        attempt: waits,
                        of: rateWaits,
                        why: String(answer.error),
                    });
                    if (!(await pause(ms, userId, run)))
                        return {
                            ok: false,
                            out: { ok: false, stood: true, notes: notes, why: 'stopped while waiting out a rate limit' },
                        };
                    continue;
                }
                // The provider declined the request itself, for asking the model to
                // write out its reasoning. That is decided from the prompt, so the same
                // prompt is declined again, and each decline is paid for. Not asked
                // again, and said in words that point at the prompt.
                // With the reply's own thinking in the prompt, that block can be the
                // cause too, so the reason names it.
                if (REASONING_BLOCK.test(String(answer.error)))
                    return {
                        ok: false,
                        out: {
                            ok: false,
                            why: WHY_REASONING_BLOCK + (scene && scene.replyThinking ? WHY_REASONING_THINKING : ''),
                            notes: notes,
                        },
                    };
                // A provider's filter stopping the rewrite is a refusal sent as an error.
                // Asking again can get past it, the same as a refusal written out, so it
                // is judged as one and counts against the same tries.
                if (REFUSAL_ERROR.test(String(answer.error))) {
                    asks++;
                    verdict = { ok: false, text: '', why: 'the model declined to rewrite it, through the provider\'s filter: ' + answer.error };
                    if (asks >= tries)
                        return { ok: false, out: { ok: false, why: verdict.why, notes: notes } };
                    continue;
                }
                // Anything else is the call failing rather than the answer being wrong,
                // and asking again would fail the same way. A stop especially: asking
                // again is the opposite of what was asked for.
                return { ok: false, out: { ok: false, why: answer.error, notes: notes } };
            }
            asks++;
            tell(userId, { type: 'refine_progress', stage: 'checking' });
            // Judged against the text that was actually sent, so a message that is half
            // markup is not called "too short" for the tokens standing in for it.
            // Judged against what this pass was given rather than against the reply, so
            // a chain is not measured as though every pass started from the original.
            verdict = ready || judge(answer.content, input, true, scene && scene.wornForms);
            tellEdits(userId, verdict);
            // Whatever the model wrote around the tags travels with every answer from
            // here on, refused ones included. A prompt that asked for a report on what
            // was cut wants that report most on the pass that was turned down.
            if (verdict.notes)
                notes = verdict.notes;
            if (verdict.ok)
                break;
            if (verdict.same)
                break;
            if (!worthRetrying(verdict.why))
                break;
            if (asks >= tries)
                break;
        }
        if (!verdict.ok)
            return { ok: false, out: { ok: false, why: verdict.why, notes: notes, same: !!verdict.same } };
        return { ok: true, text: verdict.text };
    }
    if (run.stopped)
        return { ok: false, stood: true, notes: notes, why: 'stopped before the rewrite was saved' };
    // Asked again now the model has finished. The call takes seconds, and in
    // those seconds Auto Retry can decide the reply was a refusal and swipe it,
    // or the reader can press regenerate. Either way the rewrite in hand is a
    // rewrite of writing that is being replaced, and saving it would land under
    // whatever is arriving.
    if (replacing(chatId, m.id))
        return {
            ok: false,
            stood: true,
            notes: notes,
            why: 'the reply started again while the rewrite was being written, so it was not saved',
        };
    if (!byHand && retryPending(chatId))
        return {
            ok: false,
            stood: true,
            notes: notes,
            why: 'Auto Retry decided to ' + retryWord(chatId) + ' this reply while the rewrite was being written, so it was not saved',
        };
    const back = unshield(armed.start + verdict.text + armed.end, armed.parts);
    const dropped = back.lost.length + leftLost(back.text, target, armed.left, armed.parts);
    if (dropped)
        return {
            ok: false,
            notes: notes,
            why: whyDropped(dropped, protectOn ? back.lost.filter((n) => n <= (armed.blocks || 0)).length : dropped, protectNote !== '' && chain.every((p) => promptWants(PROTECT_MACRO, isUser, p.blocks))),
        };
    // The thinking goes back exactly as it was, in front of the rewrite, and the
    // markers that close the turn go back behind it. A selection puts the rewrite
    // back where it came from, with the rest of the reply either side of it
    // untouched.
    // The reader's word swaps, on the rewrite only. For a selection, only the
    // part that was rewritten.
    // Held back while a yes may be asked for, and kept below if none is.
    const sw = await swapIn(back.text, chatId, userId, confirmBeforeSave || swapAsk || fillerAsk || namesAsk, !pickAt, {
        messageId: m.id,
        mine: m.role === 'user',
        speakerId: speakerIdOf(m),
    });
    const askFirst = confirmBeforeSave || cutsAsk(sw);
    const whole = (pickAt
        ? split.head + split.body.slice(0, pickAt.start) + sw.text + split.body.slice(pickAt.end)
        : split.head + sw.text) + split.tail;
    if (askFirst) {
        // The picks wait for the yes, so a rewrite turned down leaves the chat's
        // names as they were.
        heldPicks.delete(key(chatId, m.id));
        if (Object.keys(sw.picks).length)
            remember(heldPicks, key(chatId, m.id), sw.picks, HELD_PICKS_MAX);
        remember(heldWrites, key(chatId, m.id), { kind: 'refine', swapped: sw.swapped, counts: countsOf(sw) }, HELD_PICKS_MAX);
        // The id of the reply that was refined, which is the one the yes has to
        // find. A refine of the latest reply arrives with no id and the reply is
        // found here, so the id that came in can be empty.
        replyTo(userId, {
            type: 'confirm_refine',
            chatId: chatId,
            messageId: m.id,
            before: original,
            after: whole,
            // The thinking held back from the refine, so the card can leave it out.
            held: splitThinking(original).head,
            notes: notes,
            kind: 'refine',
            // The word swaps in the rewrite, so the question can say it has them.
            swapped: sw.swapped.slice(0, 40),
            cuts: sw.cuts,
            words: sw.words,
            names: sw.names,
            // Whose message it is, for the question's title.
            mine: m.role === 'user',
        });
        return { ok: false, why: WHY_WAITING_YES, notes: notes };
    }
    keepPicks(String(chatId), userId, sw.picks);
    const saved = await saveRefined(chatId, m, original, whole, userId, 'refine', undefined, sw.swapped, countsOf(sw));
    if (notes)
        saved.notes = notes;
    return saved;
}
// The message as it is right now, or null when it cannot be read. Null means
// proceed: a host that will not answer is not evidence that anything changed,
// and refusing every refine because a read failed is worse than the race.
async function messageNow(chatId, messageId) {
    try {
        const msgs = await spindle.chat.getMessages(chatId);
        if (!Array.isArray(msgs))
            return null;
        return msgs.find((x) => x && x.id === messageId) || null;
    }
    catch (_) {
        return null;
    }
}
// The text of one swipe of a message, or of the one showing when at is -1.
// Null when that swipe is not there.
function textOf(m, at) {
    if (at < 0)
        return String(m.content == null ? '' : m.content);
    const on = swipeListOn(m);
    if (!on || !Array.isArray(m[on]) || at >= m[on].length)
        return null;
    return String(m[on][at] == null ? '' : m[on][at]);
}
// Takes the selected run out of a message and saves what is left.
//
// No model call, so none of the prompt building applies. What it does share
// with a refine of a selection is how the span is found: the selection is made
// in rendered markdown and has to be mapped back onto the raw text, and the
// model's own working is held aside so an offset is never counted through it.
async function snipMessage(chatId, messageId, picked, ahead, userId) {
    if (!masterOn)
        return { ok: false, why: 'Auto Refine is switched off' };
    if (chatsOff.has(String(chatId)))
        return { ok: false, why: 'Auto Refine is switched off in this chat' };
    let msgs = [];
    try {
        msgs = await spindle.chat.getMessages(chatId);
    }
    catch (e) {
        return { ok: false, why: 'the chat could not be read: ' + ((e && e.message) || 'no reason given') };
    }
    if (!Array.isArray(msgs) || !msgs.length)
        return { ok: false, why: 'the chat came back empty' };
    const greetingId = greetingIdOf(msgs);
    const m = messageId == null || messageId === ''
        ? latestReply(msgs, greetingId)
        : msgs.find((x) => x && x.id === messageId) || null;
    if (!m)
        return { ok: false, why: 'that message is not in this chat any more' };
    // The same two the refiner refuses. Taking text out is a different act from
    // rewriting it, but these two buttons sit next to each other on the same
    // message, and one of them editing what the other will not touch is
    // not something anybody could predict. Lumiverse's own edit is still there
    // for a greeting somebody does want to change.
    if (greetingId.has(m.id))
        return { ok: false, why: 'the greeting is not edited from here while Refine the greeting is off. To allow it, turn on Refine the greeting on the Guardrails tab' };
    if (m.role !== 'assistant' && m.role !== 'user')
        return { ok: false, why: 'only replies and your own messages can be edited from here' };
    const ordinal = ordinalOf(ahead, picked);
    let original = String(m.content == null ? '' : m.content);
    let split = splitThinking(original);
    let at = split.body.trim() ? pickedSpan(split.body, picked, ordinal, true) : null;
    let onSwipe;
    // Not in the swipe the message records as showing, so possibly in the one
    // that is actually on screen. The two part company whenever something moves
    // the record without moving the view: a refine added as a swipe that the
    // screen did not follow is the usual one. The selection was made on screen,
    // so the swipe on screen is the one it belongs to. Used only when exactly one
    // swipe holds it, because two would leave no way to know which was meant.
    if (!at) {
        const listOn = swipeListOn(m);
        const list = listOn ? m[listOn] : [];
        const showing = typeof m[swipeAtOn(m)] === 'number' ? m[swipeAtOn(m)] : -1;
        let found = -1;
        let foundSplit = null;
        let foundAt = null;
        for (let i = 0; i < list.length; i++) {
            if (i === showing)
                continue;
            const text = String(list[i] == null ? '' : list[i]);
            const sp = splitThinking(text);
            if (!sp.body.trim())
                continue;
            const hit = pickedSpan(sp.body, picked, ordinal, true);
            if (!hit)
                continue;
            if (found >= 0) {
                found = -2;
                break;
            }
            found = i;
            foundSplit = sp;
            foundAt = hit;
        }
        if (found >= 0) {
            onSwipe = found;
            original = String(list[found] == null ? '' : list[found]);
            split = foundSplit;
            at = foundAt;
        }
    }
    if (!split.body.trim())
        return { ok: false, why: 'that message is only the model working, so there is nothing to take out' };
    if (!at)
        return { ok: false, why: 'what you selected is not in that message any more, so nothing was taken out' };
    const body = snipSpan(split.body, at.start, at.end);
    // Everything selected. An empty message is not something to leave somebody
    // with by accident, and deleting the message is not what was asked for.
    if (!body.trim())
        return { ok: false, why: 'that would empty the message, so it was left as it is' };
    const next = split.head + body + split.tail;
    if (next === original)
        return { ok: false, why: 'that selection is already gone' };
    return saveRefined(chatId, m, original, next, userId, 'snip', onSwipe);
}
let swapOn = false;
let swapList = [];
// Ask before swapping: a reply's swaps wait for a yes, the same way Ask
// before saving holds a refine. A refine with swaps in it asks too.
let swapAsk = false;
// The most of a reply, in percent of its letters, numbers and punctuation,
// that swaps taking out a whole sentence or the end of one may remove. A cut
// past it is left as it is. Words taken out alone are not counted, since
// they are a few words at a time. A reply is never emptied, whatever this
// says.
let swapCutMax = 30;
// Words the reader wrote in the message a reply answers are not swapped in
// that reply. On by default: the reader brought them into the story.
let swapYours = true;
// How many replies before a reply a swap kept for habits looks across.
const SWAP_HABIT_BACK = 5;
// Every swap is used, with every word to find and every choice in it.
function swapRulesFrom(raw) {
    if (!Array.isArray(raw))
        return [];
    const lines = (v) => String(v == null ? '' : v)
        .split('\n')
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
    const out = [];
    for (const r of raw) {
        if (!r || typeof r !== 'object')
            continue;
        const finds = lines(r.find);
        if (!finds.length)
            continue;
        const puts = lines(r.put);
        const cut = !puts.length && (r.cut === 'end' || r.cut === 'sentence') ? r.cut : 'words';
        out.push({ finds: finds, puts: puts, same: r.same !== false, cut: cut, noTalk: r.noTalk === true, exactCase: r.exactCase === true, habit: r.habit === true });
    }
    return out;
}
// What the matching compares: capitals ignored, curly quotes read as
// straight ones, and any run of spaces or line breaks as one space.
function swapKey(t) {
    return String(t)
        .replace(/[‘’ʼ]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}
const SWAP_WORDISH = /[\p{L}\p{M}\p{N}_]/u;
// Scripts written without spaces between words. A find in one of them needs
// no gap around it, and next to a find in another script one of their
// letters counts as a gap.
const NO_SPACE_SCRIPT = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}';
const NO_SPACE_CHAR = new RegExp('[' + NO_SPACE_SCRIPT + ']', 'u');
// A pattern for one word or phrase. A space matches any run of spaces or a
// line break, and a quote or an apostrophe matches its curly forms. Each end
// that is a letter or a number must sit at the edge of a word, so swapping
// jolt leaves jolted alone. Capitals are ignored unless exactCase is set.
function swapPattern(find, exactCase = false) {
    let src = '';
    for (const ch of Array.from(find)) {
        if (/\s/.test(ch))
            src += '\\s+';
        else if (ch === "'" || ch === '‘' || ch === '’')
            src += "['‘’ʼ]";
        else if (ch === '"' || ch === '“' || ch === '”')
            src += '["“”]';
        else
            src += ch.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
    }
    const chars = Array.from(find);
    const wordish = (c) => SWAP_WORDISH.test(c) && !NO_SPACE_CHAR.test(c);
    const head = wordish(chars[0]) ? '(^|[^\\p{L}\\p{M}\\p{N}_]|[' + NO_SPACE_SCRIPT + '])' : '()';
    const tail = wordish(chars[chars.length - 1]) ? '(?=$|[^\\p{L}\\p{M}\\p{N}_]|[' + NO_SPACE_SCRIPT + '])' : '';
    try {
        return new RegExp(head + '(' + src + ')' + tail, exactCase ? 'gu' : 'giu');
    }
    catch (_) {
        return null;
    }
}
// The choice written with the capitals of what it replaces: all capitals
// stay all capitals, and a capital first letter gives the choice one. A
// found word in small letters leaves the choice as it was typed, so a name
// keeps its capital.
function keepCase(found, put) {
    const letters = found.replace(/[^\p{L}]/gu, '');
    if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase())
        return put.toUpperCase();
    const first = Array.from(found).find((c) => /\p{L}/u.test(c)) || '';
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
        const chars = Array.from(put);
        const at = chars.findIndex((c) => /\p{L}/u.test(c));
        if (at >= 0)
            chars[at] = chars[at].toUpperCase();
        return chars.join('');
    }
    return put;
}
// Markers for the swap, all in Unicode's private area so no letter, number
// or space in a reply can be one. A stand-in is the open mark, its number in
// private characters, and the close mark.
const SW_OPEN = '\uE000';
const SW_CLOSE = '\uE001';
const SW_GONE = '\uE002';
const SW_GONE_CAP = '\uE003';
const swToken = (n) => SW_OPEN + String.fromCharCode(0xe100 + n) + SW_CLOSE;
const SW_TOKEN_ANY = /\uE000([\uE100-\uF8FF])\uE001/g;
// How many stand-ins fit in that range, for the parts hidden and the words
// put in together. Past it, the rest of the reply is left as it is.
const SW_TOKENS_MAX = 0xf8ff - 0xe100 + 1;
// Words taken out leave clean spacing: one space between words, none in
// front of punctuation, none at the start or end of a line. Two commas left
// side by side become one, and a comma left in front of a period goes. Words
// taken out at the start of a sentence take a comma after them too, and give
// the next word a capital.
function tidyGone(text) {
    let out = text;
    for (let guard = 0; guard < 500; guard++) {
        const m = /[ \t\u00a0]*([\uE002\uE003])[ \t\u00a0]*/.exec(out);
        if (!m)
            break;
        const startsCap = m[1] === SW_GONE_CAP;
        const hadSpace = /[ \t\u00a0]/.test(m[0]);
        let left = out.slice(0, m.index);
        let right = out.slice(m.index + m[0].length);
        // Markup that held only the words taken out goes with them, such as the
        // ** of "**his pulse racing**". Punctuation inside it stays.
        const wrap = /[*_]+$/.exec(left);
        if (wrap) {
            const shut = /^([.,;:!?\u2026]*)([*_]+)/.exec(right);
            if (shut && shut[2] === wrap[0]) {
                left = left.slice(0, wrap.index).replace(/[ \t\u00a0]+$/, '');
                right = shut[1] + right.slice(shut[0].length);
            }
        }
        const lineStart = !left || /\n$/.test(left);
        // What comes before the gap once any marks that open a stretch are set
        // aside, such as the * of an action, opening quotes, or list markers
        // at the start of a line. A sentence start behind them is still one.
        const opened = /(^|[\s([{])["'\u201c\u201e\u2018\u00ab\u300c\u300e*_(\[]+$/.exec(left);
        const behind = opened ? left.slice(0, opened.index + opened[1].length).replace(/[ \t\u00a0]+$/, '') : left;
        const listed = /(^|\n)[ \t]*(?:[-+*\u2022]|\d{1,3}[.)])$/.test(left);
        const sentenceStart = lineStart ||
            listed ||
            (!!opened && (!behind || /\n$/.test(behind))) ||
            /[.!?\u2026\u3002\uff01\uff1f]["'\u201d\u2019)*_]*$/.test(behind);
        if (sentenceStart && /^[,;:]/.test(right))
            right = right.replace(/^[,;:][ \t]*/, '');
        else if (/[,;:]$/.test(left) && /^[.!?\u2026]/.test(right))
            left = left.slice(0, -1);
        else if (/[,;:]$/.test(left) && /^[,;:]/.test(right))
            right = right.replace(/^[,;:][ \t]*/, '');
        let join = '';
        if (lineStart || !right || /^[\n\uE002\uE003]/.test(right))
            join = '';
        else if (/^[,.;:!?\u2026)\]}]/.test(right))
            join = '';
        else if (/[(\[{]$/.test(left))
            join = '';
        else if (hadSpace || /[,;:]$/.test(left))
            join = ' ';
        if (startsCap && sentenceStart) {
            const chars = Array.from(right);
            const at = chars.findIndex((c) => /\p{L}/u.test(c));
            if (at >= 0 && at < 4)
                chars[at] = chars[at].toUpperCase();
            right = chars.join('');
        }
        out = left + join + right;
    }
    return out;
}
// Parts of a reply no swap reaches: another extension's blocks, the
// reader's own Patterns of your own to hide while Hide markup from the model
// is on, code, links, tags, entities, tables and dividers. The words
// between two tags are still swapped; the tags themselves are not.
// full is set when the reply has more such parts than there are stand-ins,
// and then no swap is made in it at all, since a part left showing could be
// swapped.
// story holds the parts in STORY_SHAPES, by their place in parts.
function swapMask(text) {
    const parts = [];
    const story = new Set();
    let out = text;
    let full = false;
    // A block in an Extra thinking tag name, such as a tracker, is story for
    // Fresh names, so a name in it changes with the same name in the prose.
    const extra = extraBlocks();
    // null stands for othersIn, which is not a pattern.
    for (const rule of extra.concat([null], protectOn ? shieldAdd : [], GUARDED)) {
        const isStory = !!rule && (STORY_SHAPES.indexOf(rule) >= 0 || extra.indexOf(rule) >= 0);
        const hide = (hit) => {
            if (parts.length >= SW_TOKENS_MAX) {
                full = true;
                return hit;
            }
            parts.push(hit);
            if (isStory)
                story.add(parts.length - 1);
            return swToken(parts.length - 1);
        };
        out = rule ? out.replace(rule, (hit) => hide(hit)) : replaceOthers(out, hide);
    }
    return { text: out, parts: parts, full: full, story: story };
}
// The masked text with its story parts put back, for Fresh names to read.
function withStory(masked) {
    return masked.text.replace(SW_TOKEN_ANY, (whole, c) => {
        const at = c.charCodeAt(0) - 0xe100;
        return masked.story.has(at) ? masked.parts[at] : whole;
    });
}
// Round after round, since a part can hold a stand-in put there first.
function swapUnmask(text, parts) {
    let out = text;
    for (let round = 0; round <= parts.length; round++) {
        let moved = false;
        out = out.replace(SW_TOKEN_ANY, (whole, c) => {
            const at = c.charCodeAt(0) - 0xe100;
            if (!(at >= 0 && at < parts.length))
                return whole;
            moved = true;
            return parts[at];
        });
        if (!moved)
            break;
    }
    return out;
}
// Letters, numbers and punctuation, which is what the limit on taking out
// counts. Spaces and line breaks are left out of it.
const inkOf = (t) => String(t).replace(/\s+/g, '').length;
// Whether a place in the text is inside quotation marks, read from the start
// of its line. A straight quote opens and closes, and the curly, angled and
// corner ones each open or close. A curly single quote opens, and its closing
// one closes only where no letter follows it, since inside a word it is an
// apostrophe. A line is where most dialogue starts and ends.
function inTalk(text, at) {
    const from = text.lastIndexOf('\n', at - 1) + 1;
    const end = text.indexOf('\n', at);
    const line = Array.from(evenMarks(text.slice(from, end < 0 ? text.length : end)).slice(0, at - from));
    let open = false;
    let single = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"')
            open = !open;
        else if (ch === '\u201c' || ch === '\u00ab' || ch === '\u300c' || ch === '\u300e')
            open = true;
        else if (ch === '\u201d' || ch === '\u00bb' || ch === '\u300d' || ch === '\u300f')
            open = false;
        else if (ch === '\u2018')
            single = true;
        else if (ch === '\u2019' && single && !/\p{L}/u.test(line[i + 1] || ''))
            single = false;
    }
    return open || single;
}
// The marks that show a sentence holds dialogue. The closing curly single
// quote is left out, since it is also an apostrophe.
const TALK_MARKS = /["\u201c\u201d\u00ab\u00bb\u2018\u300c\u300d\u300e\u300f]/;
// Whether a stretch holds a quotation mark: any mark of dialogue, or a
// single quote that is not an apostrophe inside a word. An end of a sentence
// with one in it is never cut, since it could take a closing quote and leave
// the dialogue open.
const ANY_QUOTE = {
    test(t) {
        if (TALK_MARKS.test(t))
            return true;
        return /(?:^|[^\p{L}])['\u2019]|['\u2019](?:$|[^\p{L}])/u.test(t);
    },
};
// A sentence ends at a run of . ! ? or an ellipsis, with any closing
// quotes, brackets or markup after it, before a space or the end of the line.
// A stand-in for a hidden part can come after them too, such as the </font>
// that closes colored dialogue. The full stops and marks of Chinese and
// Japanese end one with no space after them. Hindi, Arabic, Urdu, Armenian,
// Burmese and Khmer have marks of their own.
const SENTENCE_END = /[.!?\u2026\u0964\u0965\u061f\u06d4\u0589\u104a\u104b\u17d4]+["'\u201d\u2019\u00bb*_)\]]*(?:\uE000[\uE100-\uF8FF]\uE001)*(?=\s|$)|[\u3002\uff01\uff1f]+[\u300d\u300f\uff09"'\u201d\u2019*_)\]]*/gu;
// A title before a name, and a short form such as "e.g.". The period after
// one of them does not end the sentence, so "Dr. Vance" stays whole.
const NOT_AN_END = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Mx|Dr|Prof|St|Sgt|Capt|Lt|Col|Gen|Rev|Fr|e\.g|i\.e)\.$/u;
// A word for speaking, in a speech tag such as "Ines asked."
const SPEECH_WORD = /\b(?:say|says|said|ask|asks|asked|repl(?:y|ies|ied)|answer(?:s|ed)?|whisper(?:s|ed)?|shout(?:s|ed)?|call(?:s|ed)?|cr(?:y|ies|ied)|mutter(?:s|ed)?|murmur(?:s|ed)?|add(?:s|ed)?|yell(?:s|ed)?|snap(?:s|ped)?|tell|tells|told)\b/i;
// Whether the end found at m in a line really ends a sentence. A period
// after a title does not. Nor does an end inside closing quotation marks
// with a speech tag after it, since the tag belongs to the quote: "Is it
// open?" asked Ines. A tag starts with a small letter, or is up to four
// words with a word for speaking in them.
function endsSentence(line, m) {
    if (m[0] === '.' && NOT_AN_END.test(line.slice(0, m.index + 1)))
        return false;
    // The number at the start of a numbered line, such as "2. ".
    if (m[0] === '.' && /^\s*\d{1,3}$/.test(line.slice(0, m.index)))
        return false;
    if (!/[.!?\u2026\u0964\u061f\u06d4]["'\u201d\u2019\u00bb]/u.test(m[0]))
        return true;
    const rest = line.slice(m.index + m[0].length).replace(/^\s+/, '');
    if (/^\p{Ll}/u.test(rest))
        return false;
    const next = new RegExp(SENTENCE_END.source, 'u').exec(rest);
    const tag = next ? rest.slice(0, next.index + next[0].length) : rest;
    if (/["\u201c\u201d\u00ab\u00bb]/.test(tag))
        return true;
    return (tag.match(/[\p{L}\p{N}]+/gu) || []).length > 4 || !SPEECH_WORD.test(tag);
}
// The sentence around a place in the text, on its own line, without the
// spaces at either end.
function sentenceAt(text, at) {
    const lineStart = text.lastIndexOf('\n', at - 1) + 1;
    let lineEnd = text.indexOf('\n', at);
    if (lineEnd < 0)
        lineEnd = text.length;
    const line = evenMarks(text.slice(lineStart, lineEnd));
    let from = 0;
    let to = line.length;
    SENTENCE_END.lastIndex = 0;
    for (let m = SENTENCE_END.exec(line); m; m = SENTENCE_END.exec(line)) {
        if (!endsSentence(line, m))
            continue;
        const stop = m.index + m[0].length;
        if (lineStart + stop > at) {
            to = stop;
            break;
        }
        from = stop;
    }
    while (from < to && /\s/.test(line[from]))
        from++;
    while (to > from && /\s/.test(line[to - 1]))
        to--;
    return { start: lineStart + from, end: lineStart + to };
}
// What a whole-sentence cut takes. Markup around the whole sentence, such as
// *...*, goes with it. Markup that opens or closes a longer stretch, such as
// the * that starts an action two sentences long, stays.
// A quotation mark at either edge stays when the quote goes on past the
// sentence, so the first sentence of a longer quote leaves its opening mark
// and the last leaves its closing one. The marks in the sentence tell: an
// odd number of straight quotes, or curly ones that do not pair up.
function wholeSentence(text, s) {
    let lead = 0;
    while (s.start + lead < s.end && /[*_]/.test(text[s.start + lead]))
        lead++;
    let trail = 0;
    while (s.end - trail > s.start + lead && /[*_]/.test(text[s.end - trail - 1]))
        trail++;
    let start = s.start;
    let end = s.end;
    if (lead !== trail) {
        start = s.start + lead;
        end = s.end - trail;
    }
    const t = evenMarks(text.slice(start, end));
    const count = (re) => (t.match(re) || []).length;
    const open = (count(/"/g) % 2 === 1) || count(/[\u201c\u201e\u00ab\u300c\u300e]/g) !== count(/[\u201d\u00bb\u300d\u300f]/g);
    if (open && end - start > 1) {
        if (/["\u201c\u201e\u00ab\u300c\u300e]/.test(text[start]))
            start++;
        // The mark that opens a quotation in English closes one in German.
        else if (/["\u201c\u201d\u00bb\u300d\u300f]/.test(text[end - 1]))
            end--;
    }
    return { start: start, end: end };
}
// A word an end can start at: "and" or "but", or "as" or "while" that
// starts a clause, as in "and stood there as her pulse raced". An "as"
// that compares, as in "as long as", and "a while" are left out. head is
// the text in front of the found words, and i a space in it.
const END_AS_AFTER = /^(?:as|so|such|just|same|soon|long|much|many|far|well|good)$/i;
const END_AS_BEFORE = /^(?:well|long|much|many|far|soon|good|such|of|for|to|is|was|were|are|follows?)$/i;
function endWordAt(head, i) {
    const m = /^\s(and|but|as|while)(?=\s)(?:\s+([\p{L}\p{N}'’]+))?/iu.exec(head.slice(i));
    if (!m)
        return false;
    const word = m[1].toLowerCase();
    if (word === 'and' || word === 'but')
        return true;
    const prev = /([\p{L}\p{N}'’]+)\s*$/u.exec(head.slice(0, i));
    if (word === 'while')
        return !prev || !/^(?:a|the|this|that|little|short|long)$/i.test(prev[1]);
    if (prev && END_AS_AFTER.test(prev[1]))
        return false;
    return !m[2] || !END_AS_BEFORE.test(m[2]);
}
// A sentence without the tags that only wrap it from outside, such as the
// </font> after the last sentence of colored dialogue, or the <i> and </i>
// around a sentence in italics. The sentence is found in the masked text,
// where each tag is a stand-in, and parts says what each stand-in holds.
// start and end leave those tags out, so the sentence can be read, cut, or
// lose its end while the tags stay. outerStart and outerEnd take them too
// when as many open in front as close behind, so cutting the whole sentence
// leaves no empty pair of tags.
const OPEN_MARK = /^(?:<[a-zA-Z][^<>]*[^/<>]>|<[a-zA-Z]>|\[color\b[^\]]*\]|&lt;(?:font|span)\b[\s\S]*&gt;)$/i;
const CLOSE_MARK = /^(?:<\/[a-zA-Z][^<>]*>|\[\/color\]|&lt;\/(?:font|span)\s*&gt;)$/i;
function tagEdges(text, s, parts) {
    const markAt = (at, mark) => {
        if (text[at] !== SW_OPEN || text[at + 2] !== SW_CLOSE)
            return false;
        const part = parts[text.charCodeAt(at + 1) - 0xe100];
        // An element that never closes, such as <br> or <img>, wraps nothing.
        return typeof part === 'string' && !/^<(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)\b/i.test(part) && mark.test(part);
    };
    let start = s.start;
    let end = s.end;
    let opens = 0;
    let closes = 0;
    for (;;) {
        while (start < end && /\s/.test(text[start]))
            start++;
        if (start + 3 <= end && markAt(start, OPEN_MARK)) {
            start += 3;
            opens++;
        }
        else
            break;
    }
    for (;;) {
        while (end > start && /\s/.test(text[end - 1]))
            end--;
        if (end - 3 >= start && markAt(end - 3, CLOSE_MARK)) {
            end -= 3;
            closes++;
        }
        else
            break;
    }
    const paired = opens > 0 && opens === closes;
    return { start: start, end: end, outerStart: paired ? s.start : start, outerEnd: paired ? s.end : end };
}
// What an end-of-sentence cut takes: from the last comma, semicolon, dash,
// "and", "but", or "as" or "while" that starts a clause, before the found
// words to the end of them, when nothing but
// closing punctuation comes after them and at least two words come before.
// A comma, semicolon or dash just before the "and" or "but" goes too, so
// "the door, and his hands shook." leaves "the door." and not "the door,."
// Null when the sentence has no such end.
function sentenceEnd(text, s, found) {
    if (!/^[\s.!?\u2026"'\u201d\u2019\u00bb*_)\]]*$/u.test(text.slice(found.end, s.end)))
        return null;
    const head = text.slice(s.start, found.start);
    let cut = -1;
    for (let i = head.length - 1; i >= 0; i--) {
        if (/[,;\u2014\u2013]/.test(head[i])) {
            cut = i;
            break;
        }
        if (/\s/.test(head[i]) && endWordAt(head, i)) {
            cut = i;
            break;
        }
    }
    if (cut < 0)
        return null;
    // The spaces in front of a comma or a dash go with it.
    while (cut > 0 && /[ \t\u00a0]/.test(head[cut - 1]))
        cut--;
    if (cut > 0 && /[,;\u2014\u2013]/.test(head[cut - 1]) && endWordAt(head, cut)) {
        cut--;
        while (cut > 0 && /[ \t\u00a0]/.test(head[cut - 1]))
            cut--;
    }
    if ((head.slice(0, cut).match(/[\p{L}\p{N}]+/gu) || []).length < 2)
        return null;
    // Markup that opens inside the end, such as the ** of ", **his pulse
    // racing**", closes with it, so its closing marks go too. Closing marks
    // after the period, as in ", *his pulse racing.*", go with the end, and
    // the period is kept. Anything else and the end stays, since taking it
    // would leave one mark without the other.
    let end = found.end;
    const open = [];
    for (const run of head.slice(cut).match(/\*+|_+/g) || []) {
        if (open.length && open[open.length - 1] === run)
            open.pop();
        else
            open.push(run);
    }
    if (open.length) {
        const closers = open.slice().reverse().join('');
        const after = text.slice(found.end);
        if (!after.startsWith(closers)) {
            const stop = /^[.!?\u2026]+/.exec(after);
            if (!stop || after.slice(stop[0].length, stop[0].length + closers.length) !== closers)
                return null;
            return { start: s.start + cut, end: found.end + stop[0].length + closers.length, keep: stop[0] };
        }
        end = found.end + closers.length;
    }
    return { start: s.start + cut, end: end };
}
// Cuts that would leave a quotation with nothing in it take the quotation
// marks too, and any tags that wrap only the quotation, such as the <font>
// that colors dialogue. So a quote of two short sentences, each cut on its
// own, goes the same way a quote of one sentence does, and no empty "" is
// left in the reply. Cuts with nothing but spaces between them are joined
// first, and kept apart again when no quotation is emptied. text is the
// masked text, with tags as stand-ins, and parts holds what they stand for.
// words says whether a cut takes only words from a sentence, which never
// empties a quotation.
const QUOTE_PAIRS = { '"': '"', '\u201c': '\u201d', '\u201e': '\u201c\u201d', '\u00ab': '\u00bb', '\u00bb': '\u00ab', '\u300c': '\u300d', '\u300e': '\u300f' };
function widenEmptied(text, cuts, words, parts) {
    const sorted = cuts.slice().sort((x, y) => x.start - y.start);
    const out = [];
    const tagAt = (at) => {
        if (text[at] !== SW_OPEN || text[at + 2] !== SW_CLOSE)
            return null;
        const p = parts[text.charCodeAt(at + 1) - 0xe100];
        return typeof p === 'string' ? p : null;
    };
    for (let i = 0; i < sorted.length; i++) {
        if (words(sorted[i])) {
            out.push(sorted[i]);
            continue;
        }
        let j = i;
        while (j + 1 < sorted.length && !words(sorted[j + 1]) && sorted[j + 1].start >= sorted[j].end && !/\S/.test(text.slice(sorted[j].end, sorted[j + 1].start)))
            j++;
        let a = sorted[i].start;
        let b = sorted[j].end;
        let quoted = false;
        for (;;) {
            let x = a;
            while (x > 0 && /[ \t\u00a0]/.test(text[x - 1]))
                x--;
            let y = b;
            while (y < text.length && /[ \t\u00a0]/.test(text[y]))
                y++;
            const open = text[x - 1];
            if (x > 0 && QUOTE_PAIRS[open] && text[y] && QUOTE_PAIRS[open].indexOf(text[y]) >= 0) {
                a = x - 1;
                b = y + 1;
                quoted = true;
                continue;
            }
            // A tag that opens right before the emptied quotation and its closer
            // right after it hold nothing else, so they go too.
            const left = quoted && x >= 3 ? tagAt(x - 3) : null;
            const right = left ? tagAt(y) : null;
            const name = left ? /^<([a-zA-Z][\w-]*)\b[^>]*>$/.exec(left) : null;
            if (name && right && new RegExp('^</' + name[1] + '(?::[\\w:-]+)?\\s*>$', 'i').test(right)) {
                a = x - 3;
                b = y + 3;
                continue;
            }
            break;
        }
        if (!quoted) {
            for (let k = i; k <= j; k++)
                out.push(sorted[k]);
        }
        else
            out.push(Object.assign({}, sorted[j], { start: a, end: b, keep: '' }));
        i = j;
    }
    return out;
}
// Takes a stretch out of the text and tidies the spaces it leaves. A
// stretch at the start of a line, or just after markup that opens one, takes
// the spaces after it, and any other takes the spaces before it. A line left with nothing on it goes, and so
// does a third blank line in a row.
// keep is put back where the stretch was, such as the period of an end
// that took the markup closing after it.
function cutOut(text, start, end, keep = '') {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    let a = start;
    let b = end;
    const before = text.slice(lineStart, a);
    // Markup that opens a stretch, such as the * of an action, counts as the
    // start of the line.
    // So does a tag that opens it, which is a stand-in by now.
    // So does a quotation mark that opens one, left by a cut of the first
    // sentence of a longer quote.
    if (!/\S/.test(before) || /(^|\s)[*_]+$/.test(before) || before.endsWith(SW_CLOSE) || /(^|[^\p{L}\p{N}])["\u201c\u201e\u00ab\u300c\u300e]$/u.test(before))
        while (b < text.length && /[ \t\u00a0]/.test(text[b]))
            b++;
    else
        while (a > lineStart && /[ \t\u00a0]/.test(text[a - 1]))
            a--;
    let out = text.slice(0, a) + keep + text.slice(b);
    let lineEnd = out.indexOf('\n', lineStart);
    if (lineEnd < 0)
        lineEnd = out.length;
    if (!/\S/.test(out.slice(lineStart, lineEnd))) {
        if (lineEnd < out.length)
            out = out.slice(0, lineStart) + out.slice(lineEnd + 1);
        else if (lineStart > 0)
            out = out.slice(0, lineStart - 1);
        else
            out = out.slice(lineEnd);
        let x = Math.min(lineStart, out.length);
        let y = x;
        while (x > 0 && out[x - 1] === '\n')
            x--;
        while (y < out.length && out[y] === '\n')
            y++;
        if (y - x > 2)
            out = out.slice(0, x) + '\n\n' + out.slice(y);
    }
    return out;
}
// The swaps on one piece of text. pick chooses among a rule's choices for a
// found word. Swaps that take out a sentence or its end go first, then the
// rest, longer finds first, so a phrase wins over a word inside it, and
// nothing a swap put in is swapped again. cutMax is the most of the reply,
// in percent, that sentences and their ends may take out. held counts what
// was left as it was because of it.
function swapWords(text, rules, pick, cutMax = 100) {
    const swapped = [];
    // How many swaps were made, and how many of them are new names from Fresh
    // names, whose rules carry a note. The list stops at 40 lines, and these
    // do not.
    let words = 0;
    let names = 0;
    if (!rules.length || !String(text).trim())
        return { text: text, swapped: swapped, full: false, held: 0, words: 0, names: 0 };
    const masked = swapMask(String(text));
    if (masked.full)
        return { text: text, swapped: swapped, full: true, held: 0, words: 0, names: 0 };
    const parts = masked.parts;
    let full = false;
    let out = masked.text;
    const budget = Math.floor((inkOf(String(text)) * Math.max(1, Math.min(100, cutMax))) / 100);
    let spent = 0;
    let held = 0;
    let any = false;
    const note = (gone) => {
        words++;
        if (swapped.length < 40)
            swapped.push('"' + gone.replace(/\s+/g, ' ').trim() + '" for nothing');
    };
    const capOf = (t) => {
        const first = Array.from(t).find((c) => /\p{L}/u.test(c)) || '';
        return !!first && first === first.toUpperCase() && first !== first.toLowerCase();
    };
    // A swap kept for habits leaves its first use alone: the earliest match of
    // any of its words is held as a protected part, so no cut or swap reaches
    // it, and the sentence around it is not taken out whole.
    for (const rule of rules) {
        if (!rule.keepFirst)
            continue;
        let first = null;
        for (const find of rule.finds) {
            const re = swapPattern(find, rule.exactCase);
            if (!re)
                continue;
            for (const m of out.matchAll(re)) {
                const at = (m.index || 0) + m[1].length;
                if (rule.noTalk && inTalk(out, at))
                    continue;
                if (rule.caps && (!capOf(m[2]) || hyphenWord(out, at, at + m[2].length)))
                    continue;
                if (!first || at < first.start)
                    first = { start: at, end: at + m[2].length };
                break;
            }
        }
        if (!first || parts.length >= SW_TOKENS_MAX)
            continue;
        parts.push(out.slice(first.start, first.end));
        out = out.slice(0, first.start) + swToken(parts.length - 1) + out.slice(first.end);
    }
    const cuts = [];
    for (const rule of rules) {
        if (rule.puts.length || rule.cut === 'words')
            continue;
        for (const find of rule.finds) {
            const re = swapPattern(find, rule.exactCase);
            if (!re)
                continue;
            for (const m of out.matchAll(re)) {
                const at = (m.index || 0) + m[1].length;
                const found = { start: at, end: at + m[2].length };
                if (rule.noTalk && inTalk(out, found.start))
                    continue;
                const edges = tagEdges(out, sentenceAt(out, found.start), parts);
                const s = { start: edges.start, end: edges.end };
                // A whole sentence with dialogue in it stays. An end with any quote
                // mark in it stays too, since it could hold the closing quote.
                const clean = (r, marks) => {
                    const t = out.slice(r.start, r.end);
                    return !marks.test(t) && t.indexOf(SW_OPEN) < 0;
                };
                const whole = rule.cut === 'sentence' ? wholeSentence(out, s) : null;
                const tail = sentenceEnd(out, s, found);
                // A sentence wrapped in its own tags goes with them.
                if (whole && clean(whole, TALK_MARKS))
                    cuts.push(whole.start === s.start && whole.end === s.end
                        ? { start: edges.outerStart, end: edges.outerEnd, words: false }
                        : { ...whole, words: false });
                else if (tail && clean(tail, ANY_QUOTE))
                    cuts.push({ ...tail, words: false });
                else if (rule.cut === 'end')
                    cuts.push({ ...found, words: true });
            }
        }
    }
    // Overlapping stretches are joined into one, and words inside a stretch
    // go with it.
    cuts.sort((x, y) => x.start - y.start || y.end - x.end);
    const joined = [];
    for (const c of cuts) {
        const last = joined[joined.length - 1];
        if (last && c.start < last.end) {
            // A stretch that puts its period back is not joined with another, so
            // the period lands where it belongs.
            if (c.keep || last.keep)
                continue;
            if (!c.words || !last.words) {
                last.end = Math.max(last.end, c.end);
                last.words = false;
            }
            continue;
        }
        joined.push({ ...c });
    }
    // Only sentences and their ends count against the limit. The words alone,
    // where an end could not be found, are taken the same as any other swap.
    const taken = [];
    for (const c of joined) {
        const cost = c.words ? 0 : inkOf(out.slice(c.start, c.end));
        if (spent + cost > budget) {
            held++;
            continue;
        }
        spent += cost;
        taken.push(c);
    }
    const cutsMade = widenEmptied(out, taken, (c) => c.words, parts);
    for (const c of cutsMade)
        note(out.slice(c.start, c.end));
    for (const c of cutsMade.slice().reverse()) {
        any = true;
        if (c.words)
            out = out.slice(0, c.start) + (capOf(out.slice(c.start, c.end)) ? SW_GONE_CAP : SW_GONE) + out.slice(c.end);
        else
            out = cutOut(out, c.start, c.end, c.keep);
    }
    const finds = [];
    for (const rule of rules) {
        if (!rule.puts.length && rule.cut !== 'words')
            continue;
        for (const find of rule.finds)
            finds.push({ rule: rule, find: find });
    }
    finds.sort((a, b) => b.find.length - a.find.length);
    // Inside the story parts, for the rules that reach them. They are written
    // in place, with no stand-in, since nothing is cut from them.
    const storyAt = Array.from(masked.story);
    for (const { rule, find } of finds) {
        if (!rule.inStory || !rule.puts.length)
            continue;
        const re = swapPattern(find, rule.exactCase);
        if (!re)
            continue;
        for (const i of storyAt) {
            parts[i] = parts[i].replace(re, (whole, before, found, offset, all) => {
                if (rule.caps && (!capOf(found) || hyphenWord(all, offset + before.length, offset + before.length + found.length)))
                    return whole;
                const put = rule.exactCase ? pick(rule, found) : keepCase(found, pick(rule, found));
                if (!put)
                    return whole;
                any = true;
                if (rule.note)
                    names++;
                else
                    words++;
                if (swapped.length < 40)
                    swapped.push('"' + found.replace(/\s+/g, ' ') + '" for "' + put + '"' + (rule.note ? '. ' + rule.note : ''));
                return before + put;
            });
        }
    }
    for (const { rule, find } of finds) {
        const re = swapPattern(find, rule.exactCase);
        if (!re)
            continue;
        out = out.replace(re, (whole, before, found, offset, all) => {
            if (rule.noTalk && inTalk(all, offset + before.length))
                return whole;
            if (rule.caps && (!capOf(found) || hyphenWord(all, offset + before.length, offset + before.length + found.length)))
                return whole;
            // No stand-in left for what would go in: this one and the rest stay.
            if (parts.length >= SW_TOKENS_MAX) {
                full = true;
                return whole;
            }
            const put = rule.exactCase ? pick(rule, found) : keepCase(found, pick(rule, found));
            any = true;
            if (rule.note)
                names++;
            else
                words++;
            if (swapped.length < 40)
                swapped.push('"' + found.replace(/\s+/g, ' ') + '" for ' + (put ? '"' + put + '"' : 'nothing') + (rule.note ? '. ' + rule.note : ''));
            if (!put)
                return before + (capOf(found) ? SW_GONE_CAP : SW_GONE);
            parts.push(put);
            return before + swToken(parts.length - 1);
        });
    }
    if (!any)
        return { text: text, swapped: [], full: full, held: held, words: 0, names: 0 };
    out = tidyGone(out);
    const done = swapUnmask(out, parts);
    // Never an empty reply: a reply that would be left with no words keeps
    // them all.
    if (/[\p{L}\p{N}]/u.test(String(text)) && !/[\p{L}\p{N}]/u.test(done.replace(/<[^>]*>/g, '')))
        return { text: text, swapped: [], full: full, held: held + 1, words: 0, names: 0 };
    return { text: done, swapped: swapped, full: full, held: held, words: words, names: names };
}
// ---- cut filler ----
// Cut filler asks the reader's Decision model about each sentence of a reply,
// in one call, and takes out the sentences it is sure enough are filler. It
// writes nothing of its own: a sentence is kept or taken out whole, the same
// way a word swap takes out a whole sentence. With Trim the end of a sentence
// on, it also asks about the end of each sentence that has one, and can take
// out just that end, the same end a word swap takes.
// Word swaps, Cut filler and Fresh names on every new reply with no refine.
// Off by default: then they run with a refine, or from their own buttons.
let swapAuto = false;
let fillerOn = false;
// How sure the Decision model must be, in percent, for a sentence to go.
// jev-latest gives filler 65% to 92%, mostly in the 70s, and few other
// sentences more than 70%.
let fillerOver = 70;
// The reader's own wording for the question. Null until the panel sends it,
// which leaves FILLER_CHECK in use.
let fillerCheck = null;
// Sentences with dialogue in them are not asked about.
let fillerTalk = true;
// The most of a reply, in percent, Cut filler may take out.
let fillerCutMax = 30;
// Cut filler's cuts wait for a yes, the same way Ask before swapping holds
// word swaps.
let fillerAsk = false;
// The end of a sentence is asked about too.
let fillerEnds = true;
// How sure the model must be, in percent, for the end of a sentence to go.
// It is lower than fillerOver: jev-latest gives a filler end 64% to 78%, and
// an end that says what happens 55% at most.
let fillerEndOver = 60;
// The reader's own wording for the question about an end. Null leaves
// FILLER_END_CHECK in use.
let fillerEndCheck = null;
// Before an end goes, what is left of its sentence is asked about again, in
// a second call, with the question about a whole sentence. An end goes only
// when what is left is not filler. When it still is, the whole sentence goes
// if it was sure enough on its own, and otherwise the sentence stays.
let fillerEndRecheck = true;
// The sentences asked about in one call. Lumiverse takes up to 256
// questions, a sentence and its end are two, and each one repeats its
// sentence, so a very long reply has its first ones asked about and the Log
// says how many were left.
const FILLER_SENTENCES_MAX = 120;
// The question asked about each sentence when the reader has not written
// their own. The same text as the panel's box. {{sentence}} is where each
// sentence goes, in quotation marks. A question without it has the sentence
// added on a line of its own at the end, so every sentence is still named.
const FILLER_CHECK = 'This sentence from `reply` is filler: {{sentence}}\n' +
    'Filler is a stock line about the body or a pause, like a held breath or a lingering glance. A line that repeats an earlier sentence in `reply` is filler too. `reply` reads the same without it.';
function fillerQuestion(check, sentence) {
    const quoted = JSON.stringify(sentence);
    return check.indexOf('{{sentence}}') >= 0 ? check.split('{{sentence}}').join(quoted) : check + '\n' + quoted;
}
// The question asked about the end of a sentence when the reader has not
// written their own. The same text as the panel's box. {{end}} is where the
// end goes and {{sentence}} the whole sentence, each in quotation marks. A
// question without {{end}} has the end added on a line of its own.
const FILLER_END_CHECK = 'The end of this sentence from `reply` is filler: {{end}}\n' +
    'The whole sentence is {{sentence}}\n' +
    'Filler is a stock line about the body or a pause, like a held breath or a lingering glance. The sentence reads the same without its end.';
function fillerEndQuestion(check, sentence, end) {
    const s = JSON.stringify(sentence);
    const e = JSON.stringify(end);
    // One pass, so a sentence that holds the text {{end}} is not filled in again.
    const q = check.replace(/\{\{(sentence|end)\}\}/g, (_m, k) => (k === 'end' ? e : s));
    return check.indexOf('{{end}}') >= 0 ? q : q + '\n' + e;
}
// The end of a sentence Cut filler may ask about: from the last comma,
// semicolon, dash, "and", "but", or "as" or "while" that starts a clause, to
// the last word, when at least two words
// come before it. It is the end a word swap takes with The end of the
// sentence. Null when the sentence has no such end.
function fillerEndOf(text, s) {
    const body = text.slice(s.start, s.end);
    const re = /[\p{L}\p{N}]+/gu;
    let last = null;
    for (let m = re.exec(body); m; m = re.exec(body))
        last = m;
    if (!last)
        return null;
    const word = { start: s.start + last.index, end: s.start + last.index + last[0].length };
    const end = sentenceEnd(text, s, word);
    // An end with a quote mark in it could take the closing quote of the
    // dialogue and leave it open, so it is not asked about.
    if (end && ANY_QUOTE.test(text.slice(end.start, end.end)))
        return null;
    return end;
}
// What a run of one of the three by hand says when it changed nothing.
const NOTHING_FOR = { swaps: 'there was nothing to swap', filler: 'there was no filler to cut', names: 'there was no name to change' };
// The reasons Cut filler could not ask that each account was already warned of.
const fillerTold = new Map();
// Word swaps, Cut filler or Fresh names, any of which runs on a new reply
// with no refine.
function cutsWanted(only) {
    const on = { swaps: swapOn && swapList.length > 0, filler: fillerOn, names: namesOn };
    return only ? on[only] : on.swaps || on.filler || on.names;
}
// Every sentence of a text, in order, each on its own line, without the
// spaces at either end.
function sentencesOf(text) {
    const out = [];
    let at = 0;
    while (at < text.length) {
        while (at < text.length && /\s/.test(text[at]))
            at++;
        if (at >= text.length)
            break;
        const s = sentenceAt(text, at);
        if (s.end <= at) {
            at++;
            continue;
        }
        if (s.end > s.start)
            out.push(s);
        at = s.end;
    }
    return out;
}
// Cut filler on a whole reply. Answers with the reply as it is to be saved,
// how many sentences went, and a line for each for the Log. Anything that
// goes wrong leaves the reply as it was, and says why.
async function fillerCut(text, userId) {
    const none = { text: text, cuts: 0, said: [] };
    const trouble = (why) => {
        say('warn', why);
        // Each reason warns once for each account until Auto Refine restarts,
        // since it would otherwise come with every reply.
        const told = fillerTold.get(userKey(userId)) || new Set();
        if (!told.has(why)) {
            told.add(why);
            fillerTold.set(userKey(userId), told);
            replyTo(userId, { type: 'swap_trouble', why: why });
        }
        return Object.assign({}, none, { failed: why });
    };
    if (!String(text).trim())
        return none;
    const masked = swapMask(String(text));
    if (masked.full)
        return none;
    const out0 = masked.text;
    const asked = [];
    let left = 0;
    for (const found of sentencesOf(out0)) {
        // Tags that only wrap the sentence from outside are not in it.
        const edges = tagEdges(out0, found, masked.parts);
        const s = { start: edges.start, end: edges.end };
        const t = out0.slice(s.start, s.end);
        // A sentence with code, a link or a tag in it, or with no words, is not
        // asked about. Nor is one with dialogue, while Leave dialogue alone is on.
        if (t.indexOf(SW_OPEN) >= 0 || !/[\p{L}\p{N}]/u.test(t))
            continue;
        if (fillerTalk && (TALK_MARKS.test(t) || inTalk(out0, s.start)))
            continue;
        if (asked.length >= FILLER_SENTENCES_MAX) {
            left++;
            continue;
        }
        const one = { ...edges, id: 's' + asked.length };
        const tail = fillerEnds ? fillerEndOf(out0, s) : null;
        if (tail)
            one.tail = { ...tail, id: 'e' + asked.length };
        asked.push(one);
    }
    if (left)
        say('info', left + (left === 1 ? ' sentence' : ' sentences') + ' at the end of a long reply ' + (left === 1 ? 'was' : 'were') + ' not asked about by Cut filler');
    // One sentence is all a reply has, and it is never emptied.
    if (asked.length < 2)
        return none;
    const check = (fillerCheck == null ? FILLER_CHECK : fillerCheck).trim() || FILLER_CHECK;
    const endCheck = (fillerEndCheck == null ? FILLER_END_CHECK : fillerEndCheck).trim() || FILLER_END_CHECK;
    // The words of an end, without the comma, dash or space in front of them.
    const endWords = (t) => swapUnmask(out0.slice(t.start, t.end), masked.parts).replace(/^[\s,;\u2014\u2013]+/u, '');
    const questions = {};
    for (const a of asked) {
        const sentence = swapUnmask(out0.slice(a.start, a.end), masked.parts);
        questions[a.id] = { type: NOUL, instructions: fillerQuestion(check, sentence) };
        if (a.tail)
            questions[a.tail.id] = { type: NOUL, instructions: fillerEndQuestion(endCheck, sentence, endWords(a.tail)) };
    }
    const got = await askJev(userId, { reply: String(text).slice(0, JEV_REPLY_MAX) }, questions);
    if (got.error)
        return trouble('Cut filler could not ask the Decision model, so the reply was left as it was: ' + got.error);
    const pctOf = (id) => {
        const ans = got.answers && got.answers[id];
        const p = Number(ans && ans.noul);
        return Number.isFinite(p) ? Math.round(Math.max(0, Math.min(1, p)) * 100) : null;
    };
    const wholeOf = (a, pct) => {
        // A sentence wrapped in its own tags goes with them.
        const w = wholeSentence(out0, a);
        const all = w.start === a.start && w.end === a.end ? { start: a.outerStart, end: a.outerEnd } : w;
        return { ...all, pct: pct, tail: false };
    };
    const ends = [];
    const scored = [];
    for (const a of asked) {
        const tp = a.tail ? pctOf(a.tail.id) : null;
        if (a.tail && tp != null && tp >= fillerEndOver) {
            ends.push({ a: a, pct: tp });
            continue;
        }
        const pct = pctOf(a.id);
        if (pct != null && pct >= fillerOver)
            scored.push(wholeOf(a, pct));
    }
    // What is left of each sentence once its end goes, asked about with the
    // question about a whole sentence. Still filler, the end is not a clean
    // cut: the whole sentence goes if it was sure enough, or the sentence
    // stays. A second call that fails leaves the ends to go as the first call
    // said.
    let recheck = null;
    let recheckCost = 0;
    let recheckFailed = '';
    if (fillerEndRecheck && ends.length) {
        const again = {};
        for (const { a } of ends) {
            const t = a.tail;
            const cut = cutOut(out0, t.start, t.end, t.keep);
            const left = cut.slice(a.start, a.end - (out0.length - cut.length));
            again['r' + a.id.slice(1)] = { type: NOUL, instructions: fillerQuestion(check, swapUnmask(left, masked.parts).trim()) };
        }
        const got2 = await askJev(userId, { reply: String(text).slice(0, JEV_REPLY_MAX) }, again);
        if (got2.error) {
            recheckFailed = 'what was left of a sentence could not be checked, so each end was cut or kept by the first answer: ' + got2.error;
            say('info', 'Cut filler: ' + recheckFailed);
        }
        else {
            recheck = {};
            recheckCost = got2.cost || 0;
            for (const id of Object.keys(again)) {
                const ans = got2.answers && got2.answers[id];
                const p = Number(ans && ans.noul);
                recheck[id] = Number.isFinite(p) ? Math.round(Math.max(0, Math.min(1, p)) * 100) : null;
            }
        }
    }
    const kept = [];
    for (const { a, pct } of ends) {
        const t = a.tail;
        const rest = recheck ? recheck['r' + a.id.slice(1)] : null;
        if (rest == null || rest < fillerOver) {
            scored.push({ start: t.start, end: t.end, pct: pct, tail: true, keep: t.keep });
            continue;
        }
        const whole = pctOf(a.id);
        if (whole != null && whole >= fillerOver)
            scored.push(wholeOf(a, whole));
        else
            kept.push('"' + endWords(t).replace(/\s+/g, ' ').trim() + '"');
    }
    // Named in the Log beside the cuts, since the reader may wonder why an end
    // that was sure enough stayed.
    const keptSaid = kept.length
        ? kept.slice(0, 5).join(', ') + (kept.length === 1 ? ' was' : ' were') + ' left in: what was left of the sentence was still filler, and the whole sentence was not sure enough to go'
        : '';
    if (keptSaid)
        say('info', 'Cut filler: ' + keptSaid);
    if (!scored.length) {
        say('info', 'Cut filler asked about ' + asked.length + (asked.length === 1 ? ' sentence' : ' sentences') + ' and found none at or over ' + fillerOver + '%');
        return none;
    }
    // The surest go first, while they fit under the limit.
    const budget = Math.floor((inkOf(String(text)) * fillerCutMax) / 100);
    let spent = 0;
    let held = 0;
    let heldEnds = 0;
    const taken = [];
    for (const c of scored.slice().sort((x, y) => y.pct - x.pct || x.start - y.start)) {
        const cost = inkOf(out0.slice(c.start, c.end));
        if (spent + cost > budget) {
            if (c.tail)
                heldEnds++;
            else
                held++;
            continue;
        }
        spent += cost;
        taken.push(c);
    }
    // "1 sentence and 2 ends of sentences", or with "more" after the first
    // number: "1 more sentence and 2 ends of sentences".
    const keptIn = (more) => {
        const parts = [];
        const m = more ? ' more' : '';
        if (held)
            parts.push(held + m + (held === 1 ? ' sentence' : ' sentences'));
        if (heldEnds)
            parts.push(heldEnds + (held ? '' : m) + (heldEnds === 1 ? ' end of a sentence' : ' ends of sentences'));
        return parts.join(' and ');
    };
    if (!taken.length) {
        const why = 'Cut filler left ' + keptIn(false) + ' in, so that no more than ' + fillerCutMax + '% of the reply is taken out';
        say('info', why);
        return { ...none, held: why };
    }
    taken.sort((x, y) => x.start - y.start);
    // A cut that takes an emptied quotation with it says the least sure of
    // the sentences in it.
    const made = widenEmptied(out0, taken, (c) => c.tail, masked.parts).map((c) => Object.assign({}, c, { pct: Math.min(...taken.filter((t) => t.start >= c.start && t.end <= c.end).map((t) => t.pct).concat([c.pct])) }));
    const said = made.map((c) => c.tail
        ? '"' + endWords(c).replace(/\s+/g, ' ').trim() + '" cut from the end of a sentence as filler, ' + c.pct + '% sure'
        : '"' + swapUnmask(out0.slice(c.start, c.end), masked.parts).replace(/\s+/g, ' ').trim() + '" cut as filler, ' + c.pct + '% sure');
    if (held || heldEnds)
        said.push(keptIn(true) + (held + heldEnds === 1 ? ' was' : ' were') + ' left in, so that no more than ' + fillerCutMax + '% of the reply is taken out');
    if (keptSaid)
        said.push(keptSaid);
    if (recheckFailed)
        said.push(recheckFailed);
    let out = out0;
    for (const c of made.slice().reverse())
        out = cutOut(out, c.start, c.end, c.keep);
    const done = swapUnmask(out, masked.parts);
    if (!/[\p{L}\p{N}]/u.test(done.replace(/<[^>]*>/g, '')))
        return none;
    // Both calls, when the second one was made.
    const spentAll = (got.cost || 0) + recheckCost;
    if (spentAll)
        say('info', 'Cut filler cost ' + spentAll);
    return { text: done, cuts: taken.length, said: said.slice(0, 40) };
}
// ---- fresh names ----
// Fresh names: a name from the reader's list of stock names that a reply
// gives someone or somewhere new is changed to a real name that fits them.
// What each new name is, and which naming tradition fits it, is worked out
// here from the list and the story, or asked of the Decision model in one
// call, as namesBy says. The new name is picked here, from NAME_POOL, and
// put in with the word swaps, so Put it back, Ask before swapping and the
// picks kept for each chat work the same way.
let namesOn = false;
// How each name is worked out:
//   free    no model is asked. A name whose kind the list does not give, or
//           that may not be a name here, is left alone.
//   hybrid  the Decision model is asked only what could not be worked out.
//   model   the Decision model is asked about every new name.
let namesBy = 'hybrid';
// Ask before giving new names: the new names in a reply wait for a yes, the
// same way Ask before swapping holds word swaps.
let namesAsk = false;
// The reader's own list, one name per line. Null until the panel sends it,
// which leaves NAMES_LIST in use.
let namesList = null;
// The reader's own wording for the two questions. Null leaves the built-in
// text in use.
let namesWhat = null;
let namesWhere = null;
// The traditions the Decision model may pick from, by key. Null is all of
// them.
let namesFrom = null;
// The list when the reader has not written their own. The same text as the
// panel's box. The word in brackets says what kind of name it is, so it can
// be changed with no model call.
const NAMES_LIST = [
    'Voss (family)', 'Vance (family)', 'Vane (family)', 'Vex (person)', 'Chen (family)', 'Sharma (family)', 'Finch (family)', 'Blackwood (family)',
    'Blackbriar (family)', 'Lockwood (family)', 'Kincaid (family)', 'Kowalski (family)', 'Vasquez (family)', 'Okafor (family)', 'Lindqvist (family)', 'Sovalenko (family)',
    'Ogawa (family)', 'Tachibana (family)', 'Mori (family)', 'Thorne (family)', 'Vale (family)', 'Valerius (man)', 'Elara (woman)', 'Elena (woman)',
    'Eleanor (woman)', 'Elias (man)', 'Elian (man)', 'Elric (man)', 'Aris (man)', 'Aldric (man)', 'Alric (man)', 'Asher (man)',
    'Adrian (man)', 'Julian (man)', 'Damien (man)', 'Seraphina (woman)', 'Lyra (woman)', 'Lysandra (woman)', 'Morwenna (woman)', 'Vesper (person)',
    'Aria (woman)', 'Anya (woman)', 'Luna (woman)', 'Nova (woman)', 'Mara (woman)', 'Maren (woman)', 'Maya (woman)', 'Mila (woman)',
    'Clara (woman)', 'Valentina (woman)', 'Priya (woman)', 'Beatriz (woman)', 'Beatrix (woman)', 'Trix (woman)', 'Shiori (woman)', 'Kai (person)',
    'Kael (man)', 'Kaelen (person)', 'Kaela (woman)', 'Kalen (man)', 'Kane (man)', 'Kenji (man)', 'Ren (person)', 'Kira (woman)',
    'Raven (person)', 'Kestrel (person)', 'Zara (woman)', 'Cassian (man)', 'Caius (man)', 'Kieran (man)', 'Nikolai (man)', 'Silas (man)',
    'Sylas (man)', 'Marcus (man)', 'Matteo (man)', 'Zeke (man)', 'Aiden (man)', 'Sofia (woman)', 'Sarah (woman)', 'Sara (woman)',
    'Alara (woman)', 'Elysia (woman)', 'Eliza (woman)', 'Elise (woman)', 'Lena (woman)', 'Lily (woman)', 'Cyrus (man)', 'Leo (man)',
    'Vax (person)', 'Rostova (family)', 'Martinez (family)', 'Mira (woman)', 'Lila (woman)', 'Lirael (woman)', 'Lira (woman)', 'Elira (woman)',
    'Elaria (woman)', 'Elera (woman)', 'Lyriel (woman)', 'Elowen (woman)', 'Isolde (woman)', 'Astra (woman)', 'Marisol (woman)', 'Kyra (woman)',
    'Lysander (man)', 'Caelum (man)', 'Cael (man)', 'Kaelan (man)', 'Valerian (man)', 'Aurelius (man)', 'Garrick (man)', 'Torren (man)',
    'Brenn (man)', 'Veyl (man)', 'Vaughn (man)', 'Jax (man)', 'Barnaby (man)', 'Rowan (person)', 'Nyx (person)', 'Knox (person)',
    'Vos (family)', 'Hale (family)', 'Hartwell (family)', 'Blackthorne (family)', 'Blackwell (family)', 'Mercer (family)', 'Hawthorne (family)', 'Hayes (family)',
    'Ravenwood (family)', 'Ironwood (family)', 'Ashford (family)', 'Thornwood (family)', 'Pelham (family)', 'Petrova (family)', 'Selene (woman)', 'Amara (woman)',
    'Margot (woman)', 'Alaric (man)', 'Alaris (man)', 'Thane (man)', 'Soren (man)', 'Dmitri (man)', 'Vox (family)', 'Ashworth (family)',
    'Moretti (family)', 'Reyes (family)', 'Rodriguez (family)', 'Volkov (family)', 'Whitmore (family)', 'Sterling (family)', 'Chloe (woman)', 'Emma (woman)',
    'Mia (woman)', 'Emily (woman)', 'Mary (woman)', 'Alice (woman)', 'Eva (woman)', 'Ellen (woman)', 'Helen (woman)', 'Helena (woman)',
    'Lydia (woman)', 'Isabella (woman)', 'Priyanka (woman)', 'Jessica (woman)', 'Nora (woman)', 'Iris (woman)', 'Rosalind (woman)', 'Jolene (woman)',
    'Beatrice (woman)', 'Naomi (woman)', 'Evelyn (woman)', 'Elana (woman)', 'Aurora (woman)', 'Valeria (woman)', 'Margaret (woman)', 'Brenda (woman)',
    'Karen (woman)', 'Suzy (woman)', 'Mags (woman)', 'Hana (woman)', 'Ginnia (woman)', 'Ginny (woman)', 'Astara (woman)', 'Liria (woman)',
    'Aelara (woman)', 'Aetheria (woman)', 'Xylia (woman)', 'Lylia (woman)', 'Sylia (woman)', 'Vala (woman)', 'Nyxeria (woman)', 'Ellie (woman)',
    'Lucius (man)', 'Nightshade (person)', 'Thomas (man)', 'Ethan (man)', 'Mike (man)', 'Harrison (man)', 'Daniel (man)', 'Damian (man)',
    'Adrien (man)', 'Gareth (man)', 'Tommy (man)', 'Timmy (man)', 'Lucas (man)', 'Jake (man)', 'Caleb (man)', 'Erik (man)',
    'Arthur (man)', 'Alastair (man)', 'Ben (man)', 'Evan (man)', 'Marvin (man)', 'Rick (man)', 'David (man)', 'Vincent (man)',
    'Bertram (man)', 'Jaxson (man)', 'Eli (man)', 'Orion (man)', 'Tiber (man)', 'Kaeden (man)', 'Lyrion (man)', 'Lysias (man)',
    'Lyseas (man)', 'Velkan (man)', 'Varric (man)', 'Niro (man)', 'Alex (person)', 'Akira (person)', 'Yuki (person)', 'Aelwyn (person)',
    'Jeal (person)', 'Vanya (person)', 'Ashe (person)', 'Hong (family)', 'Chan (family)', 'Lin (family)', 'Patel (family)', 'Herrera (family)',
    'Garcia (family)', 'Gonzalez (family)', 'Brennan (family)', 'Torrino (family)', 'DiMarco (family)', 'Patterson (family)', 'Morrison (family)', 'Nakamura (family)',
    'Hendricks (family)', 'Choi (family)', 'Thompson (family)', 'Maddox (family)', 'Moreau (family)', 'Hawke (family)', 'Ashwell (family)', 'Ashwood (family)',
    'Zephyr (man)', 'Theron (man)', 'Aeliana (woman)', 'Reed (family)', 'Ravenscroft (family)', 'Holloway (family)', 'Whitlock (family)', 'Wren (person)',
    'Lucian (man)', 'Caspian (man)', 'Draven (man)', 'Malakar (man)', 'Malachar (man)', 'Morgath (man)', 'Vexis (person)', 'Malvoros (man)',
    'Draxus (man)', 'Necros (person)', 'Evander (man)', 'Corvin (man)', 'Calloway (family)', 'Albright (family)', 'Seraphine (woman)', 'Aurelia (woman)',
    'Lucien (man)', 'Eldrin (man)', 'Edric (man)', 'Brannoc (man)', 'Galathiel (woman)', 'Elandriel (person)', 'Faeliel (person)', 'Valen (man)',
    'Merrick (man)', 'Zanthar (man)', 'Eldoria (place)', 'Alyria (place)', 'Oakhaven (place)', 'Oakwood (place)', 'Whispering Woods (place)', 'Veridian (place)',
    'Thornewake (place)', 'Varidia (place)', 'Aethelgard (place)', 'Valoria (place)', 'Aerthos (place)', 'Sylvandell (place)',
].join('\n');
// What is asked about each name, and the answers it may give. The same text
// as the panel's box. {{name}} is where the name goes, in quotation marks.
const NAMES_WHAT = 'In `reply`, {{name}} is a name that has not come up before. What does it name?\n' +
    'woman: the first name of a woman.\n' +
    'man: the first name of a man.\n' +
    'person: the first name of someone whose gender `reply` does not show.\n' +
    'woman_family: a family name, used for a woman.\n' +
    'man_family: a family name, used for a man.\n' +
    'family: a family name, for someone whose gender `reply` does not show.\n' +
    'place: a place, such as a town or a river.\n' +
    'other: not a name here. It may be the first word of a sentence, or a word for an animal or an object.';
const NAMES_KINDS = ['woman', 'man', 'person', 'woman_family', 'man_family', 'family', 'place', 'other'];
// Which tradition fits a name. The same text as the panel's box.
const NAMES_WHERE = 'Which naming tradition fits {{name}} in `reply`? Go by where and when the story takes place, and where this person or place comes from. For an invented world, pick the tradition that its other names sound closest to.';
// The traditions, in the order the panel lists them, with the words sent
// for each. Each key has a list in NAME_POOL.
const NAME_TRADITIONS = [
    ['english', 'English-speaking: Britain, the United States, Canada, Australia or New Zealand'],
    ['irish', 'Irish'],
    ['french', 'French'],
    ['german', 'German or Austrian'],
    ['dutch', 'Dutch'],
    ['nordic', 'Swedish, Norwegian or Danish'],
    ['finnish', 'Finnish'],
    ['italian', 'Italian'],
    ['spanish', 'Spanish, from Spain'],
    ['latin_american', 'Latin American'],
    ['portuguese', 'Portuguese or Brazilian'],
    ['west_slavic', 'Polish, Czech or Slovak'],
    ['east_slavic', 'Russian, Ukrainian or Belarusian'],
    ['south_slavic', 'Serbian, Croatian, Bosnian, Bulgarian, Slovenian or Macedonian'],
    ['hungarian', 'Hungarian'],
    ['romanian', 'Romanian'],
    ['baltic', 'Lithuanian, Latvian or Estonian'],
    ['greek', 'Greek'],
    ['turkish', 'Turkish'],
    ['caucasus', 'Armenian, Georgian or Azerbaijani'],
    ['arabic', 'Arabic, from North Africa or the Middle East'],
    ['persian', 'Persian or Afghan'],
    ['hebrew', 'Israeli'],
    ['south_asian', 'Indian, Pakistani, Bangladeshi, Sri Lankan or Nepali'],
    ['chinese', 'Chinese'],
    ['japanese', 'Japanese'],
    ['korean', 'Korean'],
    ['vietnamese', 'Vietnamese'],
    ['filipino', 'Filipino'],
    ['malay_indonesian', 'Malaysian or Indonesian'],
    ['west_african', 'West African'],
    ['east_african', 'East African'],
    ['southern_african', 'Southern African'],
    ['medieval_european', 'Medieval European, for a story set in the Middle Ages or a world like it'],
];
// The most names asked about in one reply. Each is two questions, and a
// reply with more new names than this is rare.
const NAMES_ASK_MAX = 12;
// The last word of a place that names what kind of place it is. It stays,
// so "the Whispering Woods" becomes "the Hartley Woods".
const PLACE_KINDS = new Set([
    'woods', 'wood', 'forest', 'forests', 'hills', 'hill', 'mountains', 'mountain', 'peaks', 'peak', 'vale', 'valley',
    'river', 'lake', 'marsh', 'marshes', 'fen', 'fens', 'moor', 'moors', 'isles', 'isle', 'island', 'islands', 'coast',
    'sea', 'pass', 'falls', 'glen', 'wastes', 'plains', 'fields', 'keep', 'castle', 'hold', 'city', 'bay', 'harbor',
    'heights', 'reach', 'downs', 'grove', 'hollow', 'crossing', 'ford', 'bridge', 'gate', 'tower', 'abbey', 'desert',
]);
// The reasons Fresh names could not ask that each account was already
// warned of.
const namesTold = new Map();
function namesQuestion(check, name) {
    const quoted = JSON.stringify(name);
    return check.indexOf('{{name}}') >= 0 ? check.split('{{name}}').join(quoted) : check + '\n' + quoted;
}
// The kinds a line of the stock list may give in brackets after the name,
// such as "Elara (woman)".
const STOCK_KINDS = ['woman', 'man', 'person', 'family', 'place'];
// The stock names in use: the reader's list, or the built-in one. Each is a
// name or a phrase, one per line, and may give its kind in brackets. A word
// in brackets that is not a kind is left out, and the kind is not known.
function stockEntries() {
    const raw = namesList == null ? NAMES_LIST.split('\n') : namesList;
    const seen = new Set();
    const out = [];
    for (const line of raw) {
        let n = String(line).replace(/\s+/g, ' ').trim();
        let kind = '';
        const m = /^(.*?)\s*\(([^()]*)\)$/.exec(n);
        if (m) {
            n = m[1];
            const k = m[2].trim().toLowerCase();
            if (STOCK_KINDS.indexOf(k) >= 0)
                kind = k;
        }
        n = n.slice(0, 60);
        const k = swapKey(n);
        if (!n || seen.has(k) || !/\p{L}/u.test(n))
            continue;
        seen.add(k);
        out.push({ name: n, kind: kind });
    }
    return out;
}
function stockNames() {
    return stockEntries().map((e) => e.name);
}
const poolRead = new Map();
function poolOf(key) {
    const had = poolRead.get(key);
    if (had)
        return had;
    const raw = NAME_POOL[key];
    if (!raw)
        return null;
    const list = (s) => String(s || '').split('|').filter(Boolean);
    const lists = { f: list(raw.f), m: list(raw.m), u: list(raw.u), ff: list(raw.ff), fm: list(raw.fm), places: list(raw.places) };
    poolRead.set(key, lists);
    return lists;
}
// A name from a list, more often one near the top, which is held by more
// people, and never one in taken. A name of more than one word, such as a
// place, is taken when any of its words is. Null when every name is taken.
function pickFrom(list, taken, random = Math.random) {
    const free = list.filter((n) => {
        const low = n.toLowerCase();
        return !taken.has(low) && low.split(' ').every((w) => !taken.has(w));
    });
    if (!free.length)
        return null;
    const weights = free.map((_n, i) => 1 / Math.sqrt(i + 10));
    let roll = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < free.length; i++) {
        roll -= weights[i];
        if (roll <= 0)
            return free[i];
    }
    return free[free.length - 1];
}
// The new name for one found name: a first name, family name or place name,
// from the tradition picked, for the kind of name the Decision model said.
// A place keeps its last word when that word names a kind of place.
function freshName(found, kind, role, tradition, taken) {
    const pool = poolOf(tradition);
    if (!pool)
        return null;
    if (kind === 'place') {
        const words = found.split(' ');
        const last = words.length > 1 ? words[words.length - 1] : '';
        const got = pickFrom(pool.places, taken);
        if (!got)
            return null;
        return last && PLACE_KINDS.has(last.toLowerCase()) && !new RegExp('\\s' + last + '$', 'i').test(got) ? got + ' ' + last : got;
    }
    const sex = /^woman/.test(kind) ? 'f' : /^man/.test(kind) ? 'm' : '';
    const family = role === 'family' || (role === 'any' && /family$/.test(kind));
    if (family) {
        // Where a tradition writes family names one way for women and another
        // for men, the form for men is used when the gender is not shown.
        const list = pool.fm.length ? (sex === 'f' ? pool.ff : pool.fm) : pool.ff;
        return pickFrom(list, taken);
    }
    const list = sex === 'f' ? pool.f : sex === 'm' ? pool.m : pool.u.length >= 10 ? pool.u : pool.f.concat(pool.m);
    return pickFrom(list, taken);
}
// Whether two names side by side are written family name first, as in many
// Chinese, Japanese, Korean, Vietnamese and Hungarian names. It goes by the
// tradition's own lists: a family name that is not also a first name in
// front, or a first name that is not also a family name behind.
function familyFirst(a, b, tradition) {
    const pool = poolOf(tradition);
    if (!pool)
        return false;
    const has = (list, n) => list.some((x) => x.toLowerCase() === n.toLowerCase());
    const fam = (n) => has(pool.ff, n) || has(pool.fm, n);
    const first = (n) => has(pool.f, n) || has(pool.m, n) || has(pool.u, n);
    const onlyFam = (n) => fam(n) && !first(n);
    const onlyFirst = (n) => first(n) && !fam(n);
    return Number(onlyFam(a)) + Number(onlyFirst(b)) - Number(onlyFirst(a)) - Number(onlyFam(b)) > 0;
}
// Every word with a capital letter in a text, in small letters, so a new
// name is never one the chat already uses.
function capitalWords(text) {
    const out = new Set();
    for (const m of String(text).matchAll(/\p{Lu}[\p{L}\p{M}'’-]*/gu))
        out.add(m[0].toLowerCase().replace(/['’]s$/, ''));
    return out;
}
// Titles in Spanish, Portuguese, French, German, Italian, Dutch and Polish.
// Several of these languages write a title in small letters, so these count
// either way. Polish pan is left out, since it is an everyday English word.
const WOMAN_ABROAD = ['señora', 'señorita', 'sra', 'srta', 'doña', 'senhora', 'dona', 'mademoiselle', 'mme', 'mlle', 'frau', 'fräulein', 'signora', 'signorina', 'mevrouw', 'pani'];
const MAN_ABROAD = ['señor', 'sr', 'senhor', 'monsieur', 'herr', 'signor', 'meneer'];
const TITLES_ABROAD = new Set(WOMAN_ABROAD.concat(MAN_ABROAD, 'madame'));
// Words written before a name that are not part of it. Some also say
// whether the person is a woman or a man.
const NAME_TITLES = new Set([
    ...TITLES_ABROAD,
    'mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'doctor', 'sir', 'lady', 'lord', 'dame', 'madam', 'madame', 'master', 'mistress',
    'captain', 'capt', 'commander', 'general', 'colonel', 'major', 'lieutenant', 'sergeant', 'officer', 'detective',
    'inspector', 'professor', 'prof', 'father', 'mother', 'sister', 'brother', 'aunt', 'uncle', 'king', 'queen', 'prince',
    'princess', 'duke', 'duchess', 'count', 'countess', 'baron', 'baroness', 'emperor', 'empress', 'saint', 'st', 'grandma',
    'grandpa', 'chief', 'elder', 'mayor', 'judge', 'nurse', 'agent', 'old', 'young', 'little',
]);
const TITLE_WOMAN = new Set([...WOMAN_ABROAD, 'mrs', 'ms', 'miss', 'lady', 'dame', 'madam', 'madame', 'mistress', 'mother', 'sister', 'aunt', 'queen', 'princess', 'duchess', 'countess', 'baroness', 'empress', 'grandma']);
const TITLE_MAN = new Set([...MAN_ABROAD, 'mr', 'sir', 'lord', 'master', 'father', 'brother', 'uncle', 'king', 'prince', 'duke', 'count', 'baron', 'emperor', 'grandpa']);
// The word with a capital letter straight before a name, with a space and
// at most a period between, and whether that word starts a sentence.
function wordBefore(text, start) {
    const m = /(\p{Lu}[\p{L}\p{M}'’-]*)(\.?) $/u.exec(text.slice(Math.max(0, start - 40), start));
    if (!m)
        return null;
    const at = start - m[0].length;
    const head = text.slice(Math.max(0, at - 6), at);
    const gap = /[\s"“”'‘’*_(\[]*$/.exec(head)[0];
    const opens = at - gap.length <= 0 || /[.!?…:]$/.test(head.slice(0, head.length - gap.length)) || /[\n“(\[*"]/.test(gap);
    return { word: m[1], dot: !!m[2], opens: opens };
}
// Whether a name found in a reply may not be a name here, or may be part of
// a longer one, so the code cannot be sure of it:
//   - the same word is written with no capital letter in the reply or the
//     story, as "raven" is when a raven is in the scene
//   - a word with a capital letter that is not on the stock list sits right
//     before or after it, as in "Nova Scotia" or "Port Raven". A title, such
//     as Captain, and a word that starts a sentence do not count.
function nameDoubt(text, story, name, start, end, stock) {
    if (name.indexOf(' ') < 0) {
        const low = name.toLowerCase();
        const re = new RegExp('(^|[^\\p{L}\\p{M}])' + low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{M}])', 'u');
        if (low !== name && (re.test(text) || re.test(story)))
            return true;
    }
    const after = /^ (\p{Lu}[\p{L}\p{M}'’-]*)/u.exec(text.slice(end, end + 40));
    if (after && !stock.has(swapKey(after[1])) && !NAME_TITLES.has(after[1].toLowerCase()))
        return true;
    const before = wordBefore(text, start);
    if (before && !before.opens && !before.dot && !stock.has(swapKey(before.word)) && !NAME_TITLES.has(before.word.toLowerCase()))
        return true;
    return false;
}
// Whether a title before a name says it is a woman or a man: 'woman', 'man',
// or '' when no title says, or two say different things.
function titleSex(text, starts) {
    let sex = '';
    for (const at of starts) {
        const b = /([\p{L}\p{M}]+)\.? $/u.exec(text.slice(Math.max(0, at - 40), at));
        if (!b)
            continue;
        const w = b[1].toLowerCase();
        // An English title has a capital letter before a name.
        if (w === b[1] && !TITLES_ABROAD.has(w))
            continue;
        const got = TITLE_WOMAN.has(w) ? 'woman' : TITLE_MAN.has(w) ? 'man' : '';
        if (!got)
            continue;
        if (sex && sex !== got)
            return '';
        sex = got;
    }
    return sex;
}
// Every name in NAME_POOL, in small letters, with the traditions that hold
// it. Made the first time it is needed.
let poolIndex = null;
function poolTraditions(word) {
    if (!poolIndex) {
        const index = new Map();
        for (const t of NAME_TRADITIONS) {
            const pool = poolOf(t[0]);
            if (!pool)
                continue;
            const seen = new Set();
            for (const list of [pool.f, pool.m, pool.u, pool.ff, pool.fm, pool.places])
                for (const n of list) {
                    const k = n.toLowerCase();
                    if (k.indexOf(' ') >= 0 || seen.has(k))
                        continue;
                    seen.add(k);
                    const had = index.get(k);
                    if (had)
                        had.push(t[0]);
                    else
                        index.set(k, [t[0]]);
                }
        }
        poolIndex = index;
    }
    return poolIndex.get(word) || [];
}
// Which naming tradition the names in the story sound like, with no model
// call. Each word with a capital letter inside a sentence counts once, and
// a name held by fewer traditions counts for more: one held by one
// tradition adds 1, one held by four adds a quarter to each. sure is when
// the top tradition has at least 2 and twice the next one. best is the top
// one, or null when no name in the story is in any list.
function storyTradition(story, allowed, skip) {
    const words = new Set();
    for (const m of String(story).matchAll(/(?<=[\p{L}\p{N},;)] )\p{Lu}[\p{L}\p{M}'’-]*/gu))
        words.add(m[0].toLowerCase().replace(/['’]s$/, ''));
    const score = {};
    for (const w of words) {
        if (skip.has(w))
            continue;
        const ts = poolTraditions(w);
        if (!ts.length)
            continue;
        for (const t of ts)
            if (allowed.indexOf(t) >= 0)
                score[t] = (score[t] || 0) + 1 / ts.length;
    }
    const ranked = allowed.filter((t) => score[t] > 0).sort((a, b) => score[b] - score[a]);
    if (!ranked.length)
        return { best: null, sure: false };
    const top = score[ranked[0]];
    const next = ranked.length > 1 ? score[ranked[1]] : 0;
    return { best: ranked[0], sure: top >= 2 && top >= 2 * next };
}
// How many cards, books and entries Fresh names reads to see which names the
// story already holds. Each card and each page of entries is a host call.
const STORY_BOOKS_MAX = 24;
const STORY_ENTRIES_MAX = 4000;
const STORY_CHARS_MAX = 2000000;
// Every string in a card or an entry, at any depth, so a name in any field
// counts: the description, a greeting, an alternate greeting, the creator's
// notes or a lorebook inside the card.
function allStrings(v, out, depth = 0) {
    if (depth > 8 || v == null)
        return;
    if (typeof v === 'string') {
        out.push(v);
        return;
    }
    if (Array.isArray(v)) {
        for (const x of v)
            allStrings(x, out, depth + 1);
        return;
    }
    if (typeof v === 'object')
        for (const k of Object.keys(v))
            allStrings(v[k], out, depth + 1);
}
// The lorebooks a card brings, as Lumiverse records them on it.
function cardBooks(card) {
    const ext = card && card.extensions;
    if (!ext)
        return [];
    if (Array.isArray(ext.world_book_ids))
        return ext.world_book_ids.filter((x) => typeof x === 'string' && x);
    return typeof ext.world_book_id === 'string' && ext.world_book_id ? [ext.world_book_id] : [];
}
// What the story already holds, for Fresh names. A stock name found in any
// of it was put there on purpose, and is left alone. Each part is read whole:
// a name cut off the end of a long card is still the card's.
//   - every other message, without its thinking
//   - the name every message is posted under, this reply's included, so the
//     character speaking counts even in the first reply
//   - every card in the chat, each group member's too, every field
//   - the persona's name and description
//   - what the chat keeps of its own, such as an author's note
//   - every entry of the chat's lorebooks: the cards' own, the chat's and the
//     global ones, active or not, and the active lore besides
// missed names each part that could not be read.
async function storyText(chatId, userId, msgs, at) {
    const parts = [];
    const missed = [];
    for (const m of msgs) {
        if (!m)
            continue;
        parts.push(speakerOf(m));
        if (at.messageId != null && m.id === at.messageId)
            continue;
        parts.push(splitThinking(String(m.content == null ? '' : m.content)).body);
    }
    let chat = null;
    try {
        if (spindle.chats && typeof spindle.chats.get === 'function')
            chat = await spindle.chats.get(chatId, userId);
    }
    catch (_) {
        chat = null;
    }
    const meta = (chat && chat.metadata) || {};
    const cardIds = [];
    const addCard = (x) => {
        const id = x == null ? '' : String(x);
        if (id && cardIds.indexOf(id) < 0)
            cardIds.push(id);
    };
    if (chat)
        addCard(chat.character_id);
    if (Array.isArray(meta.character_ids))
        for (const x of meta.character_ids)
            addCard(x);
    addCard(at.speakerId);
    const books = [];
    const addBook = (x) => {
        if (typeof x === 'string' && x && books.indexOf(x) < 0)
            books.push(x);
    };
    let cardsMissed = !cardIds.length;
    for (const id of cardIds.slice(0, GROUP_CARDS_MAX + 1)) {
        let card = null;
        try {
            if (spindle.characters && typeof spindle.characters.get === 'function')
                card = await spindle.characters.get(id, userId);
        }
        catch (_) {
            // A card deleted since, or no permission. Said below once for all.
            card = null;
        }
        if (!card) {
            cardsMissed = true;
            continue;
        }
        allStrings(card, parts);
        for (const b of cardBooks(card))
            addBook(b);
    }
    if (cardsMissed)
        missed.push(cardIds.length > 1 ? 'a character card in the chat' : 'the character card');
    parts.push(await gatherPersonaName(chatId, cardIds[0] || '', userId));
    try {
        if (spindle.macros && typeof spindle.macros.resolve === 'function') {
            const out = await spindle.macros.resolve('{{persona}}', { chatId: chatId, characterId: cardIds[0] || '', userId: userId });
            const got = typeof out === 'string' ? out : out && typeof out.content === 'string' ? out.content : out && typeof out.text === 'string' ? out.text : '';
            if (got.indexOf('{{') < 0)
                parts.push(got);
        }
    }
    catch (_) {
        // A Lumiverse without the macro. The persona's name is still read above.
    }
    // What the chat keeps of its own, such as an author's note.
    allStrings(meta, parts);
    if (Array.isArray(meta.chat_world_book_ids))
        for (const b of meta.chat_world_book_ids)
            addBook(b);
    const wb = spindle.world_books;
    let booksMissed = false;
    try {
        if (wb && typeof wb.getGlobal === 'function') {
            const global = await wb.getGlobal(userId);
            if (Array.isArray(global))
                for (const b of global)
                    addBook(b);
        }
    }
    catch (_) {
        // No permission. The global books cannot be listed, so a name in one
        // could be missed.
        booksMissed = true;
    }
    let entries = 0;
    for (const b of books.slice(0, STORY_BOOKS_MAX)) {
        for (let offset = 0; entries < STORY_ENTRIES_MAX;) {
            let page = null;
            try {
                page = wb && wb.entries && typeof wb.entries.list === 'function' ? await wb.entries.list(b, { limit: 200, offset: offset, userId: userId }) : null;
            }
            catch (_) {
                page = null;
            }
            if (!page || !Array.isArray(page.data)) {
                booksMissed = true;
                break;
            }
            for (const e of page.data)
                allStrings(e, parts);
            entries += page.data.length;
            offset += page.data.length;
            if (!page.data.length || offset >= Number(page.total || 0))
                break;
        }
    }
    if (booksMissed)
        missed.push('the lorebooks');
    parts.push(await gatherLore(chatId, userId));
    let text = parts.filter((x) => x).join('\n');
    if (text.length > STORY_CHARS_MAX)
        text = text.slice(0, STORY_CHARS_MAX);
    return { text: text, missed: missed };
}
// Endings joined to a name by a hyphen that keep it a name, such as the
// "san" in "Ogawa-san".
const NAME_ENDINGS = new Set(['san', 'sama', 'kun', 'chan', 'dono', 'sensei', 'senpai', 'sempai', 'hime', 'ssi', 'nim', 'shi', 'ji', 'jan', 'ko']);
// Whether the word from start to end is joined by a hyphen to a lowercase
// word, as "Raven" is in "Raven-dark" and "pitch-Raven". Such a word is part
// of a longer word, not a name.
function hyphenWord(text, start, end) {
    const after = /^[-\u2010\u2011](\p{Ll}[\p{L}]*)/u.exec(text.slice(end, end + 30));
    if (after && !NAME_ENDINGS.has(after[1].toLowerCase()))
        return true;
    return /\p{Ll}[-\u2010\u2011]$/u.test(text.slice(Math.max(0, start - 2), start));
}
// Where a found name sits in a reply: the stock name, and where it starts
// and ends. Only a find with a capital letter counts, and not one joined by
// a hyphen to a lowercase word.
function stockFinds(text, stock) {
    const out = [];
    for (const name of stock) {
        const re = swapPattern(name);
        if (!re)
            continue;
        for (const m of text.matchAll(re)) {
            const start = (m.index || 0) + m[1].length;
            const found = m[2];
            const first = Array.from(found).find((c) => /\p{L}/u.test(c)) || '';
            if (!first || first !== first.toUpperCase() || first === first.toLowerCase())
                continue;
            if (hyphenWord(text, start, start + found.length))
                continue;
            out.push({ name: name, start: start, end: start + found.length });
        }
    }
    return out.sort((a, b) => a.start - b.start);
}
// What a name is said as in the swap's line in the Log.
function kindWords(kind) {
    return {
        woman: 'the first name of a woman',
        man: 'the first name of a man',
        person: 'a first name',
        woman_family: 'the family name of a woman',
        man_family: 'the family name of a man',
        family: 'a family name',
        place: 'a place',
    }[kind] || 'a name';
}
const CUT_NAMES = { swaps: 'Word swaps', filler: 'Cut filler', names: 'Fresh names' };
// The swaps that give new characters and places fresh names in one reply.
// A stock name already in the chat, the card, the persona name or the lore
// is left alone, since the story has already used it. So is one the reader
// covers with a word swap of their own. A stock name given a new name
// earlier in the chat gets the same one again. The rest are asked about.
async function freshNames(text, chatId, userId, all, at, covered, used = []) {
    const made = {};
    const none = { rules: [], made: made };
    const masked = swapMask(String(text));
    if (masked.full)
        return none;
    // Names in story parts, such as code and tables, are read too, so one in
    // an in-story letter is changed with the rest. Everything else that is
    // protected, such as links and tags, stays hidden.
    const body = withStory(masked);
    const finds = stockFinds(body, stockNames().filter((n) => !covered.has(swapKey(n))));
    if (!finds.length)
        return none;
    // What the story already holds: the other messages, without their
    // thinking, then the card, the persona name and the lore.
    let msgs = [];
    try {
        msgs = await spindle.chat.getMessages(chatId);
    }
    catch (e) {
        const why = 'Fresh names could not read the chat, so no name was changed: ' + ((e && e.message) || 'no reason given');
        say('warn', why);
        replyTo(userId, { type: 'swap_trouble', why: why });
        return Object.assign({}, none, { failed: why });
    }
    const read = await storyText(chatId, userId, Array.isArray(msgs) ? msgs : [], at);
    // A part of the story that could not be read could hold a main character's
    // name, so nothing is changed. Said once for each account.
    if (read.missed.length) {
        const why = 'Fresh names could not read ' + read.missed.join(' or ') + ', so no name was changed. ' +
            'Check that Auto Refine has the Characters and World Books permissions under Extensions.';
        say('warn', why);
        const told = namesTold.get(userKey(userId)) || new Set();
        if (!told.has(why)) {
            told.add(why);
            namesTold.set(userKey(userId), told);
            replyTo(userId, { type: 'swap_trouble', why: why });
        }
        return Object.assign({}, none, { failed: why });
    }
    const story = read.text;
    const known = stockFinds(story, Array.from(new Set(finds.map((f) => f.name))));
    const established = new Set(known.map((f) => swapKey(f.name)));
    const picks = (all[chatId] && all[chatId].picks) || {};
    const pickKey = (n) => 'name:' + swapKey(n);
    const fresh = finds.filter((f) => !established.has(swapKey(f.name)));
    if (!fresh.length)
        return none;
    // A new name is none the chat, the reply, the stock list or the reader's
    // own word swaps already use, and none given in this chat before.
    const taken = capitalWords(story + '\n' + body);
    for (const n of stockNames().concat(used))
        for (const w of n.split(' '))
            taken.add(w.toLowerCase());
    for (const k of Object.keys(picks))
        if (k.indexOf('name:') === 0)
            for (const w of String(picks[k]).split(' '))
                taken.add(w.toLowerCase());
    const choices = {};
    const notes = {};
    // Names given in this chat before get the same name again.
    for (const f of fresh)
        if (picks[pickKey(f.name)] && !choices[swapKey(f.name)])
            choices[swapKey(f.name)] = picks[pickKey(f.name)];
    const asks = [];
    const inAsk = new Set();
    const open = (n) => !choices[swapKey(n)] && !inAsk.has(swapKey(n));
    const startsOf = (n) => finds.filter((f) => swapKey(f.name) === swapKey(n)).map((f) => f.start);
    for (let i = 0; i < fresh.length; i++) {
        const a = fresh[i];
        const b = fresh[i + 1];
        if (b && open(a.name) && open(b.name) && /^ $/.test(body.slice(a.end, b.start)) && a.name.indexOf(' ') < 0 && b.name.indexOf(' ') < 0) {
            asks.push({ names: [a.name, b.name], shown: body.slice(a.start, b.end), starts: [a.start], kind: '', doubt: false });
            inAsk.add(swapKey(a.name));
            inAsk.add(swapKey(b.name));
            i++;
        }
    }
    for (const f of fresh) {
        if (!open(f.name))
            continue;
        asks.push({ names: [f.name], shown: body.slice(f.start, f.end), starts: startsOf(f.name), kind: '', doubt: false });
        inAsk.add(swapKey(f.name));
    }
    // What the code can tell with no model: the kind from the stock list, a
    // title such as Lady before the name, and whether it may not be a name
    // here. See nameDoubt.
    const entries = stockEntries();
    const kindOf = new Map(entries.map((e) => [swapKey(e.name), e.kind]));
    const stockKeys = new Set(entries.map((e) => swapKey(e.name)));
    for (const a of asks) {
        const kinds = a.names.map((n) => kindOf.get(swapKey(n)) || '');
        const sex = titleSex(body, a.starts);
        if (a.names.length === 2) {
            // One person: the kind is the first name's. A pair with no first name
            // the list gives a kind for, or with a place in it, is not known.
            const firstKind = kinds.find((k) => k === 'woman' || k === 'man' || k === 'person') || '';
            a.kind = kinds.indexOf('place') >= 0 ? '' : firstKind;
            if (a.kind === 'person' && sex)
                a.kind = sex;
            const end = a.starts[0] + a.shown.length;
            a.doubt = nameDoubt(body, story, a.shown, a.starts[0], end, stockKeys);
        }
        else {
            const k = kinds[0];
            a.kind = k === 'family' ? (sex ? sex + '_family' : 'family') : k === 'person' && sex ? sex : k;
            a.doubt = finds.some((f) => swapKey(f.name) === swapKey(a.names[0]) && nameDoubt(body, story, a.names[0], f.start, f.end, stockKeys));
        }
    }
    let failed;
    const allowed = NAME_TRADITIONS.filter((t) => !namesFrom || namesFrom.indexOf(t[0]) >= 0);
    const allowedKeys = allowed.map((t) => t[0]);
    const skip = new Set();
    for (const n of stockNames())
        for (const w of n.split(' '))
            skip.add(w.toLowerCase());
    const guess = allowedKeys.length ? storyTradition(story, allowedKeys, skip) : { best: null, sure: false };
    // A family name for someone whose gender is not known, in a tradition
    // that writes family names one way for women and another for men, or in
    // a tradition not known yet.
    const twoForms = (a, from) => (a.kind === 'family' || (a.kind === 'person' && a.names.length === 2)) && (!from || ((poolOf(from) || { fm: [] }).fm.length > 0));
    const kindSure = (a) => !!a.kind && !a.doubt && !twoForms(a, guess.sure ? guess.best : null);
    if (asks.length && !allowed.length) {
        failed = 'Fresh names has no naming tradition to pick from, so no new name was given. Pick at least one under Naming traditions';
    }
    else if (asks.length) {
        // The questions each name needs: none in Free, only what the code could
        // not tell in Hybrid, both with Always ask.
        const needWhat = (a) => namesBy === 'model' || (namesBy === 'hybrid' && !kindSure(a));
        const needFrom = (_a) => namesBy === 'model' || (namesBy === 'hybrid' && !guess.sure);
        const wanted = asks.filter((a) => needWhat(a) || needFrom(a));
        const asked = wanted.slice(0, NAMES_ASK_MAX);
        if (wanted.length > asked.length)
            say('info', 'Fresh names asked about the first ' + asked.length + ' new names in a reply with ' + wanted.length);
        let got = { answers: {} };
        if (asked.length) {
            const what = (namesWhat == null ? NAMES_WHAT : namesWhat).trim() || NAMES_WHAT;
            const where = (namesWhere == null ? NAMES_WHERE : namesWhere).trim() || NAMES_WHERE;
            const kinds = {};
            for (const k of NAMES_KINDS)
                kinds[k] = null;
            const traditions = {};
            for (const t of allowed)
                traditions[t[0]] = t[1];
            const questions = {};
            asked.forEach((a, i) => {
                if (needWhat(a))
                    questions['what_' + i] = { type: CHOICE, instructions: namesQuestion(what, a.shown), criteria: kinds };
                if (needFrom(a))
                    questions['from_' + i] = { type: CHOICE, instructions: namesQuestion(where, a.shown), criteria: traditions };
            });
            got = await askJev(userId, { reply: withoutOthersBlocks(String(text)).slice(0, JEV_REPLY_MAX) }, questions);
            if (got.error) {
                failed =
                    namesBy === 'model' || asked.length === asks.length
                        ? 'Fresh names could not ask the Decision model, so no new name was given: ' + got.error
                        : 'Fresh names could not ask the Decision model, so the names it could not work out alone were left as they are: ' + got.error;
            }
            else if (got.cost)
                say('info', 'Fresh names cost ' + got.cost);
        }
        const choiceOf = (id, list) => {
            const ans = got.answers && got.answers[id];
            const c = String((ans && ans.choice) || '');
            return list.indexOf(c) >= 0 ? c : '';
        };
        let alone = 0;
        asks.forEach((a) => {
            const i = asked.indexOf(a);
            const wantedHere = wanted.indexOf(a) >= 0;
            // Past the most asked about in one reply, or the call failed.
            if (wantedHere && (i < 0 || got.error))
                return;
            const askedWhat = i >= 0 && needWhat(a);
            const askedFrom = i >= 0 && needFrom(a);
            const kind = askedWhat ? choiceOf('what_' + i, NAMES_KINDS) : a.kind;
            const from = askedFrom ? choiceOf('from_' + i, allowedKeys) : guess.best || allowedKeys[0];
            if (!askedWhat && (!a.kind || a.doubt)) {
                // Free only. Hybrid asks about these.
                say('info', 'Fresh names left "' + a.shown + '" as it is: ' + (!a.kind ? 'its line in Stock names does not say what kind of name it is' : 'it may not be a name here, or may be part of a longer name') + ', and Free asks no model');
                return;
            }
            if (!kind || kind === 'other' || !from) {
                say('info', 'Fresh names left "' + a.shown + '" as it is: ' + (kind === 'other' ? 'the Decision model said it is not a name here' : 'the Decision model gave no answer for it'));
                return;
            }
            const label = (NAME_TRADITIONS.find((t) => t[0] === from) || ['', from])[1].split(':')[0];
            const free = !askedWhat && !askedFrom;
            let gave = false;
            a.names.forEach((n, j) => {
                // Of two names side by side, one is a first name and the other a
                // family name, in the order the tradition's lists show.
                const flip = a.names.length === 2 && familyFirst(a.names[0], a.names[1], from);
                const role = a.names.length === 2 ? ((j === 0) !== flip ? 'first' : 'family') : 'any';
                const newName = freshName(n, kind, role, from, taken);
                if (!newName)
                    return;
                gave = true;
                for (const w of newName.split(' '))
                    taken.add(w.toLowerCase());
                choices[swapKey(n)] = newName;
                made[pickKey(n)] = newName;
                const said = role === 'first' ? kindWords(kind.replace(/_family$/, '')) : role === 'family' ? kindWords(/^(wo)?man/.test(kind) ? kind.replace(/_family$/, '') + '_family' : 'family') : kindWords(kind);
                notes[swapKey(n)] = 'Fresh names: ' + said + ', new in this chat, from ' + label + ' names' + (free ? ', with no model call' : '');
            });
            if (gave && free)
                alone++;
        });
        if (alone)
            say('info', 'Fresh names worked out ' + alone + (alone === 1 ? ' name' : ' names') + ' with no model call');
    }
    if (failed) {
        say('warn', failed);
        // Each reason warns once for each account until Auto Refine restarts,
        // since it would otherwise come with every reply.
        const told = namesTold.get(userKey(userId)) || new Set();
        if (!told.has(failed)) {
            told.add(failed);
            namesTold.set(userKey(userId), told);
            replyTo(userId, { type: 'swap_trouble', why: failed });
        }
    }
    const rules = [];
    for (const k of Object.keys(choices)) {
        const name = fresh.find((f) => swapKey(f.name) === k);
        if (!name)
            continue;
        rules.push({ finds: [name.name], puts: [choices[k]], same: false, cut: 'words', noTalk: false, caps: true, inStory: true, note: notes[k] || 'Fresh names: the name given in this chat before' });
    }
    return { rules: rules, made: made, failed: failed };
}
// The picks made in each chat, kept on the account, so a name swapped in a
// chat is swapped for the same name in every later reply of it.
const SWAP_PICKS_FILE = 'swap-picks.json';
const SWAP_PICK_CHATS_MAX = 300;
const SWAP_PICKS_PER_CHAT = 300;
const swapPicks = new Map();
const swapPickWrites = new Map();
async function readSwapPicks(userId) {
    const who = userKey(userId);
    const had = swapPicks.get(who);
    if (had)
        return had;
    let got = null;
    if (hasUserStorage()) {
        try {
            got = await readAccountJson(SWAP_PICKS_FILE, userId);
        }
        catch (e) {
            // Not kept, so the next swap reads again, and nothing is saved over the
            // account's picks until a read works.
            const why = 'the names already picked for your word swaps could not be read, so new ones may be picked: ' + ((e && e.message) || 'no reason given');
            say('warn', why);
            replyTo(userId, { type: 'swap_trouble', why: why });
            return {};
        }
    }
    const clean = {};
    if (got && typeof got === 'object' && got.chats && typeof got.chats === 'object')
        for (const chat of Object.keys(got.chats).slice(-SWAP_PICK_CHATS_MAX)) {
            const one = got.chats[chat];
            if (!one || typeof one !== 'object' || !one.picks || typeof one.picks !== 'object')
                continue;
            const picks = {};
            for (const k of Object.keys(one.picks).slice(0, SWAP_PICKS_PER_CHAT))
                if (typeof one.picks[k] === 'string')
                    picks[k] = one.picks[k];
            clean[chat] = { at: Number(one.at) || 0, picks: picks };
        }
    // Read again if this one came in while another read was out.
    const now = swapPicks.get(who);
    if (now)
        return now;
    swapPicks.set(who, clean);
    return clean;
}
function saveSwapPicks(userId) {
    // Only once the account's picks were read, so a failed read never writes
    // over them.
    if (!hasUserStorage() || !swapPicks.has(userKey(userId)))
        return Promise.resolve();
    return inTurn(swapPickWrites, userId, async () => {
        const all = swapPicks.get(userKey(userId)) || {};
        try {
            await spindle.userStorage.setJson(SWAP_PICKS_FILE, { v: 1, chats: all }, { userId: userId });
        }
        catch (e) {
            const why = 'the names picked for your word swaps could not be saved to your account, so a later reply may get a different one: ' + ((e && e.message) || 'no reason given');
            say('warn', why);
            replyTo(userId, { type: 'swap_trouble', why: why });
        }
    });
}
// The picks of a chat that is gone, taken off the account.
async function forgetSwapPicks(userId, chatId) {
    const all = await readSwapPicks(userId);
    if (!all[chatId])
        return;
    delete all[chatId];
    await saveSwapPicks(userId);
}
// The swaps on the body of a message in one chat. The picks are read from
// the account. New ones are kept for the chat and saved, unless hold is set:
// then they are handed back, to be kept with keepPicks once the write goes
// ahead, such as after a yes to Ask before saving.
// Whether a swap's words are in a text, matched the way the swap matches.
function swapFoundIn(text, find, exactCase) {
    const re = swapPattern(find, exactCase);
    if (!re)
        return false;
    for (const _m of String(text).matchAll(re))
        return true;
    return false;
}
// The reader's swaps fitted to the chat around one message. A word the
// reader wrote in the message a reply answers is left out of that reply's
// swaps. A swap kept for habits leaves its first use in the reply alone,
// unless one of the SWAP_HABIT_BACK replies before it has the words too.
// Nothing is read when neither is wanted.
async function swapsForChat(own, chatId, userId, at) {
    const wantYours = swapYours && !at.mine && at.messageId != null;
    const wantHabit = own.some((r) => r.habit);
    if (!wantYours && !wantHabit)
        return own;
    let earlier = [];
    let yours = '';
    if (at.messageId != null) {
        let msgs = [];
        try {
            msgs = await spindle.chat.getMessages(chatId);
        }
        catch (e) {
            const why = 'the chat could not be read for your word swaps, so words from your last message were not checked, and swaps kept for habits left their first use: ' +
                ((e && e.message) || 'no reason given');
            say('warn', why);
            replyTo(userId, { type: 'swap_trouble', why: why });
            msgs = [];
        }
        const list = Array.isArray(msgs) ? msgs : [];
        const here = list.findIndex((m) => m && m.id === at.messageId);
        const upTo = here >= 0 ? here : list.length;
        for (let i = upTo - 1; i >= 0; i--) {
            const m = list[i];
            if (!m)
                continue;
            const body = splitThinking(String(m.content == null ? '' : m.content)).body;
            if (m.role === 'user') {
                if (!yours && wantYours)
                    yours = body;
                continue;
            }
            if (earlier.length < SWAP_HABIT_BACK && !hiddenFromPrompt(m) && body.trim())
                earlier.push(body);
            if (earlier.length >= SWAP_HABIT_BACK && (yours || !wantYours))
                break;
        }
    }
    const out = [];
    for (const r of own) {
        const finds = wantYours && yours ? r.finds.filter((f) => !swapFoundIn(yours, f, r.exactCase)) : r.finds;
        if (finds.length < r.finds.length)
            say('info', 'a word swap was left out of this reply, since your last message has its words');
        if (!finds.length)
            continue;
        const keepFirst = !!r.habit && !earlier.some((t) => finds.some((f) => swapFoundIn(t, f, r.exactCase)));
        out.push(finds === r.finds && !keepFirst ? r : { ...r, finds: finds, keepFirst: keepFirst });
    }
    return out;
}
async function swapIn(text, chatId, userId, hold, whole = true, at = {}) {
    const made = {};
    // Cut filler goes first, on a whole reply only, since a part of one has
    // too little around it for the Decision model to judge.
    let cuts = 0;
    let cutSaid = [];
    let failed;
    // What the limit on a cut left in, said by a run by hand that changed nothing.
    let held;
    if (fillerOn && whole && (!at.only || at.only === 'filler')) {
        const f = await fillerCut(text, userId);
        text = f.text;
        cuts = f.cuts;
        cutSaid = f.said;
        failed = f.failed;
        held = f.held;
    }
    const own = swapOn && swapList.length && at.only !== 'filler' ? await swapsForChat(swapList, chatId, userId, at) : [];
    // Fresh names, on a whole reply only: a name the reader writes is theirs,
    // and a part of a reply would give one name two new names, one inside the
    // part and one outside it.
    const wantNames = namesOn && !at.mine && whole && (!at.only || at.only === 'names');
    if (!own.length && !wantNames)
        return { text: text, swapped: cutSaid, picks: made, cuts: cuts, words: 0, names: 0, failed: failed, held: held };
    const all = await readSwapPicks(userId);
    const chat = String(chatId);
    let rules = own;
    if (wantNames) {
        // A name the reader swaps with a word swap of their own is theirs to swap.
        const covered = new Set();
        for (const r of own)
            for (const f of r.finds)
                covered.add(swapKey(f));
        const used = [];
        for (const r of own)
            for (const p of r.puts)
                used.push(p);
        const named = await freshNames(text, chat, userId, all, at, covered, used);
        Object.assign(made, named.made);
        if (named.failed && !failed)
            failed = named.failed;
        // With only Fresh names asked for, your own swaps are read above so their
        // words are left alone, and not made.
        rules = at.only === 'names' ? named.rules : named.rules.concat(own);
        if (!rules.length)
            return { text: text, swapped: cutSaid, picks: made, cuts: cuts, words: 0, names: 0, failed: failed, held: held };
    }
    const pick = (rule, found) => {
        if (!rule.puts.length)
            return '';
        if (rule.puts.length === 1 && !rule.same)
            return rule.puts[0];
        const random = (list) => list[Math.floor(Math.random() * list.length)];
        if (!rule.same)
            return random(rule.puts);
        const k = swapKey(found);
        const kept0 = (all[chat] && all[chat].picks) || {};
        const had = made[k] !== undefined ? made[k] : kept0[k];
        const kept = had && rule.puts.find((p) => p.toLowerCase() === had.toLowerCase());
        if (kept)
            return kept;
        // A choice no other found word in this chat has already, while there is one.
        const used = new Set();
        for (const o of Object.keys(kept0))
            if (o !== k)
                used.add(kept0[o].toLowerCase());
        for (const o of Object.keys(made))
            if (o !== k)
                used.add(made[o].toLowerCase());
        const free = rule.puts.filter((p) => !used.has(p.toLowerCase()));
        const got = random(free.length ? free : rule.puts);
        made[k] = got;
        return got;
    };
    const done = swapWords(text, rules, pick, swapCutMax);
    if (done.held) {
        const why = done.held +
            (done.held === 1 ? ' word swap was' : ' word swaps were') +
            ' left as ' + (done.held === 1 ? 'it was' : 'they were') +
            ', so that no more than ' + swapCutMax + '% of the reply is taken out';
        say('info', why);
        held = held ? held + '. ' + why : why;
        if (done.swapped.length && done.swapped.length < 40)
            done.swapped.push(why);
    }
    if (done.full) {
        const why = 'a reply has more pieces than word swaps can keep track of, so part of it was left as it is';
        say('warn', why);
        replyTo(userId, { type: 'swap_trouble', why: why });
    }
    if (!hold)
        keepPicks(chat, userId, made, all);
    // The list is kept to 40 lines. While there are swaps, Cut filler leaves
    // room for at least one, so the list still shows the write holds swaps.
    const swapped = cutSaid.slice(0, done.words + done.names ? 39 : 40).concat(done.swapped).slice(0, 40);
    return { text: done.text, swapped: swapped, picks: made, cuts: cuts, words: done.words, names: done.names, failed: failed, held: held };
}
// Whether what a run made waits for a yes. Ask before swapping holds new
// names as well as word swaps.
const cutsAsk = (sw) => (swapAsk && sw.words + sw.names > 0) || (fillerAsk && sw.cuts > 0) || (namesAsk && sw.names > 0);
// How many of each a run made, for the write that saves it.
const countsOf = (sw) => ({ words: sw.words, cuts: sw.cuts, names: sw.names });
// New picks kept for a chat and saved to the account.
function keepPicks(chatId, userId, made, all) {
    const keys = Object.keys(made);
    if (!keys.length)
        return;
    const store = all || swapPicks.get(userKey(userId));
    if (!store) {
        readSwapPicks(userId).then((loaded) => keepPicks(chatId, userId, made, loaded), () => { });
        return;
    }
    const chat = String(chatId);
    const here = store[chat] || { at: 0, picks: {} };
    for (const k of keys)
        here.picks[k] = made[k];
    here.at = Date.now();
    store[chat] = here;
    const words = Object.keys(here.picks);
    for (const k of words.slice(0, Math.max(0, words.length - SWAP_PICKS_PER_CHAT)))
        delete here.picks[k];
    const chats = Object.keys(store);
    if (chats.length > SWAP_PICK_CHATS_MAX) {
        chats.sort((a, b) => store[a].at - store[b].at);
        for (const c of chats.slice(0, chats.length - SWAP_PICK_CHATS_MAX))
            delete store[c];
    }
    saveSwapPicks(userId);
}
// Picks made for a rewrite waiting on Ask before saving, by message, kept
// once the yes comes. A no sends nothing here, so they wait until a newer
// rewrite of the same message replaces them, or the oldest are dropped past
// HELD_PICKS_MAX. Either way they are never kept without a yes.
const heldPicks = new Map();
const HELD_PICKS_MAX = 50;
// What a write waiting for a yes is, by message, so the yes saves it as the
// same kind: word swaps on their own, or a refine, with the swaps for the Log.
const heldWrites = new Map();
// The swaps on a whole message, saved as their own write, for a reply no
// refine wrote, or for any message when asked for by hand. Only the body:
// the thinking at either end is left as it is. Each reason nothing was
// written is said, for the by-hand button.
async function swapMessage(chatId, messageId, userId, only) {
    if (!cutsWanted(only))
        return {
            ok: false,
            why: !only
                ? 'word swaps, Cut filler and Fresh names are all switched off'
                : only === 'swaps' && swapOn
                    ? 'you have no word swaps yet'
                    : CUT_NAMES[only] + (only === 'swaps' ? ' are' : ' is') + ' switched off',
        };
    if (!masterOn)
        return { ok: false, why: 'Auto Refine is switched off' };
    if (chatsOff.has(String(chatId)))
        return { ok: false, why: 'Auto Refine is switched off in this chat' };
    let msgs = [];
    try {
        msgs = await spindle.chat.getMessages(chatId);
    }
    catch (e) {
        const why = 'the chat could not be read for your word swaps: ' + ((e && e.message) || 'no reason given');
        say('warn', why);
        replyTo(userId, { type: 'swap_trouble', why: why });
        return { ok: false, why: 'the chat could not be read' };
    }
    if (!Array.isArray(msgs) || !msgs.length)
        return { ok: false, why: 'the chat came back empty' };
    const greetingId = greetingIdOf(msgs);
    const m = msgs.find((x) => x && x.id === messageId) || null;
    if (!m)
        return { ok: false, why: 'that message is not in this chat any more' };
    if (greetingId.has(m.id) && !refineGreeting)
        return { ok: false, why: 'the greeting is left as it is, as set in Refine the greeting' };
    if (m.role === 'assistant' ? !repliesOn : m.role === 'user' ? !mineOn : true)
        return { ok: false, why: 'What to refine leaves this message out' };
    if (beingWritten(chatId, m.id))
        return { ok: false, stood: true, why: WRITING_WHY };
    const original = String(m.content == null ? '' : m.content);
    const split = splitThinking(original);
    if (!split.body.trim())
        return { ok: false, why: 'the message has no text', same: true };
    const hold = swapAsk || fillerAsk || namesAsk;
    const sw = await swapIn(split.body, chatId, userId, hold, true, { messageId: m.id, mine: m.role === 'user', speakerId: speakerIdOf(m), only: only });
    // A Cut filler or Fresh names call that failed is said in the result each
    // time, for a run by hand. The warning sent for a new reply is given only once.
    const nothing = sw.failed && !sw.swapped.length
        ? { ok: false, why: sw.failed }
        : { ok: false, why: sw.held || (only ? NOTHING_FOR[only] : 'there was nothing to swap or cut'), same: true };
    if (!sw.swapped.length)
        return nothing;
    const next = split.head + sw.text + split.tail;
    if (next === original)
        return nothing;
    if (cutsAsk(sw)) {
        const k = key(chatId, m.id);
        heldPicks.delete(k);
        if (Object.keys(sw.picks).length)
            remember(heldPicks, k, sw.picks, HELD_PICKS_MAX);
        remember(heldWrites, k, { kind: 'swap', swapped: sw.swapped, counts: countsOf(sw) }, HELD_PICKS_MAX);
        replyTo(userId, {
            type: 'confirm_refine',
            chatId: chatId,
            messageId: m.id,
            before: original,
            after: next,
            held: split.head,
            notes: '',
            kind: 'swap',
            swapped: sw.swapped.slice(0, 40),
            // How many of each it holds, so the question names them.
            cuts: sw.cuts,
            words: sw.words,
            names: sw.names,
            mine: m.role === 'user',
        });
        return { ok: false, why: WHY_WAITING_YES };
    }
    // Held for a yes that was not asked for, so they are kept now.
    if (hold && Object.keys(sw.picks).length)
        keepPicks(String(chatId), userId, sw.picks);
    return saveRefined(chatId, m, original, next, userId, 'swap', undefined, sw.swapped, countsOf(sw));
}
// A refine that wrote nothing still leaves the reply's swaps to do, since
// they cost nothing. Not when it is waiting for a yes, or when it stood down
// because the reply is being replaced, stopped or already holds its refine.
async function swapAfter(done, chatId, messageId, userId) {
    if (done.ok || done.stood || done.why === WHY_WAITING_YES)
        return;
    if (!cutsWanted() || messageId == null)
        return;
    if (replacing(chatId, messageId) || retryPending(chatId))
        return;
    try {
        await swapMessage(chatId, messageId, userId);
    }
    catch (e) {
        const why = 'your word swaps could not be made: ' + ((e && e.message) || String(e));
        say('warn', why);
        replyTo(userId, { type: 'swap_trouble', why: why });
    }
}
// The rewrite, moved onto a message whose thinking has changed since it was
// read, or null when more than the thinking changed.
//
// The thinking at the start or end of a message can be moved while a refine
// runs: into the Reasoning box, by the reader or by another extension on the
// same event. The writing the refine was made from is still there, so the
// refine is still good. It is put between the thinking as it is now, so the
// write does not bring back what was moved out.
function onFreshThinking(original, next, fresh) {
    const was = splitThinking(original);
    const now = splitThinking(fresh);
    if (now.body !== was.body)
        return null;
    if (!next.startsWith(was.head) || !next.endsWith(was.tail))
        return null;
    if (next.length < was.head.length + was.tail.length)
        return null;
    const middle = next.slice(was.head.length, next.length - was.tail.length);
    return now.head + middle + now.tail;
}
// The rewrite, moved onto a message where only hidden pieces changed while it
// was being written, or null when anything else changed.
//
// Another extension can rewrite its own block in a reply right after the reply
// ends, at the same moment a refine starts, such as turning a block of data
// into an anchor. The words the refine was made from are all still there, so
// the refine is still good. Each hidden piece that changed is swapped for the
// new one, so the write does not bring the old one back.
function onFreshHidden(original, next, fresh) {
    const was = shield(original);
    const now = shield(fresh);
    if (!was.parts.length || was.text !== now.text || was.parts.length !== now.parts.length)
        return null;
    let out = next;
    for (let i = 0; i < was.parts.length; i++) {
        const old = was.parts[i];
        if (old === now.parts[i])
            continue;
        // Swapped only where it can be found once and only once, in the original
        // and in the rewrite. Anything less certain leaves the refine refused.
        if (was.parts.indexOf(old) !== was.parts.lastIndexOf(old))
            return null;
        const at = out.indexOf(old);
        if (at < 0 || out.indexOf(old, at + 1) >= 0)
            return null;
        out = out.slice(0, at) + now.parts[i] + out.slice(at + old.length);
    }
    return out;
}
// The message changed during the rewrite only by losing hidden parts whole,
// such as another extension taking its own block out once the reply ended.
// The same parts come out of the rewrite, so the refine still lands and the
// block stays gone. Anything else changed leaves the refine refused.
function onFreshDropped(original, next, fresh) {
    const was = shield(original);
    if (!was.parts.length)
        return null;
    const once = (t, p) => {
        const at = t.indexOf(p);
        return at >= 0 && t.indexOf(p, at + 1) < 0;
    };
    let o = original;
    let n = next;
    let dropped = 0;
    for (const p of was.parts) {
        if (fresh.indexOf(p) >= 0)
            continue;
        if (!once(o, p) || !once(n, p))
            return null;
        o = o.replace(p, '');
        n = n.replace(p, '');
        dropped++;
    }
    if (!dropped)
        return null;
    // Taking a block out can leave an empty line where it stood.
    const tidy = (t) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return tidy(o) === tidy(fresh) ? tidy(n) : null;
}
// What Put it back returns a message to, written down before a write. A swap
// on a message whose last write was ours, and that still holds it, keeps the
// text from before that write, so one Put it back undoes both.
function keepBefore(k, chatId, messageId, original, next, userId, kind, addedAt, what) {
    const earlier = before.get(k);
    const stacks = kind === 'swap' && !!earlier && earlier.after === original && earlier.user === userKey(userId);
    const from = stacks && earlier ? earlier.text : original;
    if (keepOriginal) {
        const kept = { text: from, at: Date.now(), user: userKey(userId), chatId: chatId, messageId: messageId, after: next };
        if (what) {
            // Put back together, so the card shows both writes and names the parts
            // of both. A record from before the parts were kept has none to add.
            const had = stacks && earlier && earlier.what ? earlier.what : null;
            kept.what = stacks && earlier
                ? {
                    kind: had ? had.kind : earlier.kind === 'swap' ? 'swap' : 'refine',
                    mine: what.mine,
                    words: what.words + (had ? had.words : 0),
                    cuts: what.cuts + (had ? had.cuts : 0),
                    names: what.names + (had ? had.names : 0),
                }
                : what;
        }
        if (stacks && earlier && typeof earlier.swipeAt === 'number')
            kept.swipeAt = earlier.swipeAt;
        if (addedAt >= 0)
            kept.swipeAt = addedAt;
        // Swaps on their own. Stacked on a refine, it is undone as the refine.
        if (kind === 'swap' && !(stacks && earlier && earlier.kind !== 'swap'))
            kept.kind = 'swap';
        keep(k, kept);
        if (keepPutBack)
            savePutBack(userId);
    }
    return { from: from, stacks: stacks };
}
async function saveRefined(chatId, m, original, next, userId, 
// What the write was. A snip takes text out with no model call, so the panel
// words it and counts it differently, but the way back is the same one.
// A swap is the reader's word swaps on their own, also with no model call.
kind, 
// The swipe the write is for, when it is not the one the message says is
// showing. Only a snip passes this: it works on what is on screen, and the
// screen can be on a different swipe from the one the message records.
onSwipe, 
// The word swaps made in this write, for the Log.
swapped, 
// How many word swaps, filler cuts and new names it holds.
counts) {
    const k = key(chatId, m.id);
    const aimed = typeof onSwipe === 'number' && onSwipe >= 0;
    // A snip never goes in as a swipe, whatever the swipe setting says. It is an
    // edit to the writing on screen, and one added as a swipe landed out of
    // sight, so the log said it happened and the next snip could not find its
    // text. The kind check sits on the swipe branch below.
    //
    // The message is read, sent to a model, and written back, and the model
    // call takes seconds. Anything editing that message in the meantime would
    // be reverted by this write with no message: the reader editing the reply while
    // waiting, or another extension writing on the same event.
    //
    // So the message is read again here and the write is refused if it moved.
    // A refine is worth less than somebody else's edit: the refine can be run
    // again on the new text, and the edit cannot be recovered. The swipes are
    // taken from that same read, so a swipe changed meanwhile is written back
    // as it is now.
    try {
        const now = await messageNow(chatId, m.id);
        const fresh = now ? textOf((m = now), aimed ? onSwipe : -1) : null;
        if (fresh !== null && fresh !== original) {
            const moved = onFreshThinking(original, next, fresh) ?? onFreshHidden(original, next, fresh) ?? onFreshDropped(original, next, fresh);
            if (moved === null)
                return { ok: false, why: 'that message changed while the rewrite was being written, so it was left alone' };
            original = fresh;
            next = moved;
        }
        remember(ourWrites, k, next, OURS_MAX);
        // A swap is not a refine, so it neither counts as a pass nor marks the
        // reply as refined. A refine asked for after it still runs.
        if (kind !== 'swap')
            remember(passes, String(m.id), (passes.get(String(m.id)) || 0) + 1, PASSES_MAX);
        const patch = { content: next };
        // A message can hold several swipes, and the one on screen is the one to
        // write. Writing content alone leaves the active swipe holding the old text
        // on a build that reads swipes first.
        const listOn = swipeListOn(m);
        const atOn = swipeAtOn(m);
        const swipes = listOn ? m[listOn].slice() : null;
        const idx = aimed ? onSwipe : m && typeof m[atOn] === 'number' ? m[atOn] : 0;
        // The rewrite as a swipe beside the reply rather than over it.
        // Put it back is held in the server's memory, and an update or a restart
        // of Lumiverse clears it unless it is kept through one. That is the right
        // trade for an undo but a poor one for the writing itself: a refine you
        // liked less than the original, noticed a day later, has nothing behind it.
        // A swipe is Lumiverse's own way back, it survives a reload, and the arrows
        // for it are already on the message.
        //
        // Only where the build gives the message a swipe list. Where it does not
        // there is nothing to add to, and the content alone is written.
        let addedAt = -1;
        if (asSwipe && swipes && kind !== 'snip' && kind !== 'swap') {
            swipes.push(next);
            addedAt = swipes.length - 1;
            patch[listOn] = swipes;
            patch[atOn] = addedAt;
        }
        else if (swipes && idx >= 0 && idx < swipes.length) {
            swipes[idx] = next;
            patch[listOn] = swipes;
            patch[atOn] = idx;
        }
        // Written down after the shape of the write is settled, so the way back
        // knows which kind it is undoing.
        const made = {
            kind: kind === 'snip' || kind === 'swap' ? kind : 'refine',
            mine: m.role === 'user',
            words: counts ? counts.words : 0,
            cuts: counts ? counts.cuts : 0,
            names: counts ? counts.names : 0,
        };
        const { from, stacks } = keepBefore(k, chatId, m.id, original, next, userId, kind, addedAt, made);
        const keptNow = before.get(k);
        const what = (keptNow && keptNow.after === next && keptNow.what) || made;
        tellLanding(userId, chatId, m.id, m.content, patch.content);
        await spindle.chat.updateMessage(chatId, m.id, patch);
        // The mark follows the write when the reply was refined before it, so
        // the reply still reads as holding its refine.
        if (kind !== 'swap')
            remember(refined, String(m.id), markOf(next), REFINED_MAX);
        else if (refined.has(String(m.id)) && stacks)
            remember(refined, String(m.id), markOf(next), REFINED_MAX);
        replyTo(userId, {
            type: 'refined',
            chatId: chatId,
            messageId: m.id,
            before: from,
            after: next,
            // The thinking held back from the refine, so the card can leave it out.
            held: splitThinking(from).head,
            canUndo: keepOriginal,
            kind: kind === 'snip' || kind === 'swap' ? kind : 'refine',
            swapped: swapped && swapped.length ? swapped.slice(0, 40) : [],
            // What the card shows and whose message it was, for its title and
            // labels. It holds an earlier write too, when both are put back at once.
            what: what,
            // This write alone, for the Log and the notification.
            did: made,
            // Whether this went in beside the reply rather than over it. The panel
            // cannot work that out for itself: it depends on the setting and on
            // whether this build gives the message a swipe list at all, and only the
            // write knows both.
            swiped: addedAt >= 0,
        });
        return { ok: true, why: '' };
    }
    catch (e) {
        return { ok: false, why: 'the message could not be saved: ' + ((e && e.message) || 'no reason given') };
    }
}
// ---- the second model ----
// In two-model mode a second, much smaller model reads a finished reply first
// and says whether it needs a refine. It answers each check with the chance,
// from 0 to 1, that a statement about the reply is true, and nothing else: it
// writes no text, so there is nothing of its own to save over a reply. The
// refine model then runs only on the replies it picks out.
//
// It is reached through one of the reader's Decision connections in
// Lumiverse, with spindle.decisions. Lumiverse keeps the address and the key,
// so this extension never sees either.
const JEV_REPLY_MAX = 60000;
// Lumiverse takes 1 to 256 questions in one call. Far fewer are ever sent.
const JEV_CHECKS_MAX = 20;
// The one kind of question put to the second model: the chance, 0 to 1, that a
// statement is true. Named so it does not read as one of the bridge's message
// types.
const NOUL = 'noul';
// The kind of question Fresh names asks: which one of several answers fits.
// Named for the same reason.
const CHOICE = 'choice';
let judgeMode = 'one';
// The Decision connection picked. Empty uses the reader's default Decision
// connection in Lumiverse.
let judgeConnection = '';
let judgeChecks = [];
let judgeOver = 50;
let judgeWorn = true;
// Whether the reply before the one being read goes to the second model too, as
// `previous_reply`, with the checks in judgeBeforeChecks. A check in the main
// list can name it as well.
let judgeBefore = false;
// The reader's own comparison checks. Null until the panel sends the box,
// which leaves BEFORE_CHECKS in use.
let judgeBeforeChecks = null;
// The reader's own wording for the worn-phrase check, the lead-in to
// {{checks_found}} and the note in {{protect_notes}}. Null until the panel
// sends them, which leaves the built-in text in use. Empty sends none.
let judgeWornCheck = null;
let judgeFoundLead = null;
let protectNote = null;
// Whether the second model also reads a reply before a refine somebody starts
// with a button. Off, a refine asked for by hand goes ahead without it.
let judgeByHand = false;
// Whether the second model reads the rewrite too, and a check still over the
// line gets the reply one more refine.
let judgeAfter = false;
// The second model's name, for what the Log says. The model that answered,
// without the maker in front of it, such as jev-latest for
// ~typesafe/jev-latest. Before any answer, "the second model".
function who(model) {
    const m = String(model || '').trim();
    if (!m)
        return 'the second model';
    return m.slice(m.lastIndexOf('/') + 1).replace(/^~/, '') || m;
}
// Whether this Lumiverse has Decision connections for extensions at all.
function hasDecisions() {
    return !!(spindle.decisions && typeof spindle.decisions.evaluate === 'function');
}
// What went wrong with a Decision call, in words for the Log and the panel.
// Lumiverse's own message is kept after it, so a problem with the provider
// can still be read.
// Lumiverse installs an extension as Personal, for the account that
// installed it, or as Operator, for every account. A Personal one is refused
// for every other account, with one of these messages. Auto Retry and Auto
// Foley say the same.
const PERSONAL_INSTALL = /user-scoped|cannot access this user context|Extension owner is not set/i;
const PERSONAL_WORDS = 'Auto Refine is installed as Personal, so Lumiverse lets only the account that installed it use it. Ask whoever runs Lumiverse to install it as Operator, under Extensions, so every account can use it';
// The number Google gives for the limit on requests. It can list a limit on
// tokens first, so the one whose metric names requests is used.
function requestsLimit(raw) {
    const pairs = /metric:\s*([^\s,]+)\s*,\s*limit:\s*(\d+)/gi;
    let first = '';
    for (let m = pairs.exec(raw); m; m = pairs.exec(raw)) {
        if (/request/i.test(m[1]))
            return m[2];
        if (!first)
            first = m[2];
    }
    if (first)
        return first;
    const one = /\blimit:\s*(\d+)/i.exec(raw);
    return one ? one[1] : '';
}
// Credits and rate limits, said the same way as in Auto Foley.
// "Quota" alone is a rate limit: Google answers "You exceeded your current
// quota" for its requests per minute and per day, whatever is in the
// account, and names the limit or links its page on rate limits. OpenAI
// answers an account with no money in the same words and names no limit.
// Google's own answer is always read as a limit. OpenRouter's free limit
// per day says to add credits, and is a limit.
// Returns '' when the error is neither.
function limitTrouble(raw, who) {
    const perDay = /per[ _-]?(?:model[ _]?per[ _]?)?day|daily/i.test(raw);
    const perMinute = /per[ _-]?minute/i.test(raw);
    const namesLimit = perDay || perMinute || /rate-limits|metric|\blimit:|generativelanguage/i.test(raw);
    const credits = /\bcredits?\b|insufficient[_ ](?:balance|funds|quota)|payment required|\b402\b|balance (?:is )?too low/i.test(raw);
    const quota = /exceeded your current quota/i.test(raw) && !/google|gemini/i.test(raw);
    if (!namesLimit && (credits || quota))
        return who + ' says your account is out of credits';
    if (!/\b429\b|rate.?limit|too many requests|quota|resource.?exhausted/i.test(raw) && !perDay)
        return '';
    const notMoney = '. This is not about the money in your account';
    const count = requestsLimit(raw);
    const n = count ? count + ' ' : '';
    if (perDay)
        return who + ' reached its limit of ' + n + 'requests a day for your account' + notMoney + (/google|gemini/i.test(raw) ? '. Google\u2019s resets at midnight Pacific time' : '');
    if (perMinute)
        return who + ' reached its limit of ' + n + 'requests a minute for your account' + notMoney + '. Try again in a minute';
    if (/concurren/i.test(raw))
        return who + ' was asked for more at the same time than your plan allows. Try again in a moment';
    if (/quota|resource.?exhausted/i.test(raw))
        return who + ' reached its limit on requests in a minute or a day for your account' + notMoney + '. If it keeps happening, the limit may be for the day';
    return who + ' is busy (too many requests). Try again in a moment';
}
function decisionTrouble(e) {
    const raw = String((e && e.message) || e || '');
    if (PERSONAL_INSTALL.test(raw))
        return PERSONAL_WORDS;
    if (/permission/i.test(raw) && /decision/i.test(raw))
        return 'the Decision models permission is refused. Grant it to Auto Refine in Lumiverse under Extensions';
    if (/No default Decision connection/i.test(raw))
        return 'there is no default Decision connection. Set one up under Decision models in Lumiverse\'s Connections panel, or pick one under Which Decision connection';
    if (/Decision connection not found/i.test(raw))
        return 'the Decision connection picked is gone. Pick another one under Which Decision connection';
    if (/No readable API key/i.test(raw))
        return 'the Decision connection has no key saved. Add its key under Decision models in Lumiverse\'s Connections panel';
    if (/timed out/i.test(raw))
        return 'the second model did not answer within 30 seconds';
    if (/cancel/i.test(raw))
        return 'the call to the second model was stopped';
    const limit = limitTrouble(raw, 'the second model\'s provider');
    if (limit)
        return limit + '. It said: ' + raw;
    return 'the second model could not be asked: ' + (raw || 'no answer');
}
// One ask of the second model, through the Decision connection picked.
// Answers with what it said, or with why it could not be asked.
async function askJev(userId, state, questions, signal) {
    if (!hasDecisions())
        return { error: 'this Lumiverse has no Decision connections for extensions. Update Lumiverse to use two models' };
    let got;
    try {
        const input = { state: state, questions: questions };
        if (judgeConnection)
            input.connection_id = judgeConnection;
        if (userId)
            input.userId = userId;
        got = await spindle.decisions.evaluate(input, signal ? { signal: signal } : undefined);
    }
    catch (e) {
        return { error: decisionTrouble(e) };
    }
    if (!got || typeof got.answers !== 'object' || !got.answers)
        return { error: 'the second model sent back no answers' };
    const cost = Number(got.usage && got.usage.cost);
    // The exact model that answered, from the connection. Asked by an alias,
    // this is the only place that says which release the alias pointed at.
    const model = typeof got.model === 'string' ? got.model.slice(0, 100) : '';
    return { answers: got.answers, cost: Number.isFinite(cost) ? cost : 0, model: model };
}
// The server's branch, for the notice shown on a Lumiverse that runs main.
// Only main and staging are passed on. A lookup that fails or stalls passes
// nothing, and then no notice is shown.
async function lumiverseBranch() {
    let timer = null;
    try {
        const got = await Promise.race([
            spindle.version.getBranch(),
            new Promise((done) => {
                timer = setTimeout(() => done(null), 3000);
            }),
        ]);
        return got === 'main' || got === 'staging' ? got : null;
    }
    catch (_) {
        return null;
    }
    finally {
        clearTimeout(timer);
    }
}
// The reader's Decision connections, for the panel's picker. Never the key:
// Lumiverse says only whether one is saved.
async function decisionConnections(userId) {
    if (!hasDecisions())
        return { list: [], state: 'old' };
    try {
        const got = await spindle.decisions.listConnections(userId ? { userId: userId } : undefined);
        const list = (Array.isArray(got) ? got : []).map((c) => ({
            id: String(c && c.id),
            name: String((c && c.name) || ''),
            provider: String((c && c.provider) || ''),
            model: String((c && c.model) || ''),
            isDefault: !!(c && c.is_default),
            hasKey: !!(c && c.has_api_key),
        }));
        return { list: list, state: 'ok' };
    }
    catch (e) {
        const why = decisionTrouble(e);
        return { list: [], state: /permission is refused/.test(why) ? 'refused' : 'failed', why: why };
    }
}
// What is asked about the reply before this one, when that is sent and the
// reader has not written their own. The same list as the panel's box, so a
// reader who never opened it is asked what the panel shows. Each is about
// repeating, so a reply that carries the same scene on is not caught by it.
// The check sent with the worn-out phrases, when the reader has not written
// their own. The same text as the panel's box.
const WORN_CHECK = '`reply` contains at least one phrase listed in `worn_phrases`.';
// What the refine model is told before the checks in {{checks_found}}, when
// the reader has not written their own. The same text as the panel's box.
// {{second_model}} and {{checks_line}} are filled in here.
const FOUND_LEAD = 'Another model, {{second_model}}, read this passage before you and scored it against checks the user picked. ' +
    "The checks below reached the user's line of {{checks_line}}%, strongest first. " +
    'In them, "reply" means the passage you are rewriting. Look at these first. ' +
    'Treat each one as a lead to check. If a check does not fit the passage, leave that part as it is. ' +
    'Everything else in these instructions still applies.';
const BEFORE_CHECKS = [
    "`reply` has the same events happen in the same order as `previous_reply`, such as a character arriving, speaking, then turning away in both.",
    "`reply` has a character say something they already said in `previous_reply`, in the same or other words, such as a threat or a promise made again.",
    "`reply` describes the surroundings with details `previous_reply` already gave, such as the same light, smell or sound.",
    "`reply` opens the same way as `previous_reply`, such as both starting on a character's face or on the weather.",
    "`reply` ends the same way as `previous_reply`, such as both ending on a character waiting for an answer.",
];
// The checks, and the worn phrases when there are any, put to the second model
// about one reply. A check above the line is a reply worth refining.
//
// A check that names `previous_reply` is left out when there is no reply
// before this one to send, since a question about input that is not there has
// no answer worth reading.
// A reply without another extension's blocks in it. The second model reads the
// reply as a reader sees it, and those blocks are hidden on screen.
function withoutOthersBlocks(text) {
    return replaceOthers(String(text == null ? '' : text), () => '');
}
async function judgeReply(userId, reply, worn, before, signal) {
    reply = withoutOthersBlocks(reply);
    if (before)
        before = withoutOthersBlocks(before);
    const questions = {};
    const asked = [];
    const hasBefore = !!(before && before.trim());
    judgeChecks.slice(0, JEV_CHECKS_MAX).forEach((line, i) => {
        if (!hasBefore && line.indexOf('`previous_reply`') >= 0)
            return;
        const id = 'check_' + (i + 1);
        questions[id] = { type: NOUL, instructions: line };
        asked.push({ id: id, check: line });
    });
    const state = { reply: reply.slice(0, JEV_REPLY_MAX) };
    if (hasBefore) {
        state.previous_reply = String(before).slice(0, JEV_REPLY_MAX);
        (judgeBeforeChecks || BEFORE_CHECKS).forEach((line, i) => {
            const id = 'before_' + (i + 1);
            questions[id] = { type: NOUL, instructions: line };
            asked.push({ id: id, check: line });
        });
    }
    if (judgeWorn && worn.trim()) {
        state.worn_phrases = worn;
        const line = judgeWornCheck == null ? WORN_CHECK : judgeWornCheck;
        if (line) {
            questions.worn = { type: NOUL, instructions: line };
            asked.push({ id: 'worn', check: line });
        }
    }
    if (!asked.length)
        return { refine: true, failed: true, why: 'there are no checks for ' + who() + ' to answer' };
    const got = await askJev(userId, state, questions, signal);
    if (got.error)
        return { refine: true, failed: true, why: got.error };
    const scores = [];
    for (const one of asked) {
        const v = got.answers[one.id] && got.answers[one.id].noul;
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)
            scores.push({ id: one.id, check: one.check, pct: Math.round(v * 100) });
    }
    if (!scores.length)
        return { refine: true, failed: true, why: who(got.model) + ' sent back no usable answers', cost: got.cost, model: got.model };
    return { refine: scores.some((x) => x.pct >= judgeOver), scores: scores, cost: got.cost, model: got.model };
}
// The checks that reached the line, strongest first.
function jevHits(scores, over) {
    return (scores || []).filter((x) => x.pct >= over).sort((a, b) => b.pct - a.pct);
}
// What {{checks_found}} puts in: the checks that reached the line, strongest
// first. The lead-in is written here rather than left to the prompt because
// the percentages and the line are this extension's own, and nothing in a chat
// could describe them. The backticks the checks use to name the second model's
// input are taken out, and `previous_reply` is put in words, since the refine
// model is not given that input by those names. It says the checks are leads,
// since the second model can be wrong, and a model told to fix each one would
// change writing that was fine.
// Empty when no check reached the line, which leaves the block out.
function jevFoundText(scores, over, model) {
    const hits = jevHits(scores, over);
    if (!hits.length)
        return '';
    const lead = (judgeFoundLead == null ? FOUND_LEAD : judgeFoundLead)
        .replace(/\{\{second_model\}\}/g, who(model))
        .replace(/\{\{checks_line\}\}/g, String(over))
        .trim();
    return ((lead ? lead + '\n' : '') +
        hits
            .map((x) => '- ' + x.check.replace(/`previous_reply`/g, 'the reply before it').replace(/`worn_phrases`/g, 'the worn-out list').replace(/`/g, '') + ' (' + x.pct + '%)')
            .join('\n'));
}
// Everything the manifest asks for, so the panel can name what is missing
// rather than saying a permission is missing.
const NEEDED = [
    'generation',
    'chat_mutation',
    'chats',
    'characters',
    'world_books',
    'ui_panels',
    'decisions',
];
// ---- whose turn it is ----
// One backend can serve several accounts, and the rules above are one set of
// variables. So work runs one account at a time. Each account's settings are
// kept apart and loaded when its turn starts, and another account's work waits
// until the turn ends. Work for the same account still runs side by side, so an
// install with one account never waits.
const TURN_BEAT_MS = 4000;
const rulesBy = new Map();
const chatsOffBy = new Map();
let turnKey = null;
let turnCount = 0;
let loadedKey = null;
const turnWaiters = [];
const keyOf = (userId) => String(userId == null ? '' : userId);
// Puts one account's settings and switched-off chats in place.
// An account with nothing sent gets the defaults, never the account loaded
// before it.
function loadRules(k) {
    if (loadedKey === k)
        return;
    applyRules(rulesBy.get(k) || {});
    chatsOff = chatsOffBy.get(k) || new Set();
    loadedKey = k;
}
// An account's panel sent its settings. Kept for its turns, and put in place
// now unless another account's work is running.
function rememberRules(userId, s) {
    const k = keyOf(userId);
    rulesBy.set(k, s);
    dropOldKeys(userId);
    // Said once, when it is saved. A pattern that cannot compile is a typo the
    // reader can fix, and ignoring it would leave them believing a region is
    // shielded when nothing is shielding it.
    //
    // Sent every time, an empty list included, so a warning goes away once the
    // pattern is fixed.
    const bad = makePatterns(s.shieldAdd, 30).bad.concat(makePatterns(s.shieldKeep, 30).bad);
    replyTo(userId, { type: 'shield_bad', patterns: bad });
    replyTo(userId, { type: 'history_bad', patterns: makePatterns(s.historyCut, 30, 'gim').bad });
    if (turnCount === 0 || turnKey === k) {
        applyRules(s);
        chatsOff = chatsOffBy.get(k) || new Set();
        loadedKey = k;
    }
}
// The keys an older version saved in Lumiverse's secure store for reaching a
// second model itself, one per host and one per address. The second model is
// now reached through a Decision connection, which keeps its own key, so these
// are deleted, once per account each time the backend starts.
const OLD_KEY = /^jev_api_key(\.|$)/;
const oldKeysChecked = new Set();
async function dropOldKeys(userId) {
    const k = keyOf(userId);
    if (oldKeysChecked.has(k))
        return;
    oldKeysChecked.add(k);
    try {
        if (!spindle.enclave || typeof spindle.enclave.list !== 'function' || typeof spindle.enclave.delete !== 'function')
            return;
        const names = await spindle.enclave.list(userId);
        for (const name of Array.isArray(names) ? names : [])
            if (OLD_KEY.test(String(name)))
                await spindle.enclave.delete(String(name), userId);
    }
    catch (e) {
        try {
            spindle.log.warn('could not delete the old second model keys: ' + ((e && e.message) || String(e)));
        }
        catch (_) { }
    }
}
// Runs work as one account. When another account has the turn, waits for it to
// end, calling onWait every few seconds so the panel can say it is waiting.
// Each account's connection markers, read at most once a minute.
const BOUND_FRESH_MS = 60000;
const boundBy = new Map();
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The markers from every connection that has its own Reasoning settings saved.
// Lumiverse trims line breaks off both ends of each, and so does this. A marker
// under 3 characters is skipped, as it could be ordinary punctuation in a
// reply. The global Reasoning settings cannot be read by an extension, so a
// marker set only there is not found here.
function pairsFrom(list) {
    const out = [];
    if (!Array.isArray(list))
        return out;
    for (const c of list) {
        const set = c && c.reasoning_bindings && c.reasoning_bindings.settings;
        if (!set)
            continue;
        const open = String(set.prefix == null ? '' : set.prefix).replace(/^\n+|\n+$/g, '');
        const close = String(set.suffix == null ? '' : set.suffix).replace(/^\n+|\n+$/g, '');
        if (open.trim().length < 3 || close.trim().length < 3 || open.length > 80 || close.length > 80)
            continue;
        if (out.some((p) => p.needs === open.toLowerCase() && p.close === escapeRe(close)))
            continue;
        out.push({ needs: open.toLowerCase(), open: escapeRe(open), close: escapeRe(close) });
    }
    return out;
}
async function loadBoundPairs(userId) {
    const k = keyOf(userId);
    const had = boundBy.get(k);
    if (had && Date.now() - had.at < BOUND_FRESH_MS)
        return;
    let pairs = had ? had.pairs : [];
    try {
        if (spindle.connections && typeof spindle.connections.list === 'function')
            pairs = pairsFrom(await spindle.connections.list(userId));
    }
    catch (_) { /* no generation permission: the built-in formats still apply */ }
    boundBy.set(k, { at: Date.now(), pairs: pairs });
}
// How often the panel is told a refine is still waiting or working. The
// panel waits for as long as this keeps coming, so a long refine with
// several passes, retries and waits is never given up on while it runs.
const WORKING_EVERY_MS = 10000;
async function asAccount(userId, work, onWait) {
    const k = keyOf(userId);
    runningBy.set(k, (runningBy.get(k) || 0) + 1);
    // A timer set again each time, rather than an interval, so it needs only
    // setTimeout.
    let beat = null;
    const tick = () => {
        beat = setTimeout(() => {
            tell(userId, { type: 'refine_working' });
            tick();
        }, WORKING_EVERY_MS);
    };
    tick();
    try {
        return await asAccountTurn(k, userId, work, onWait);
    }
    finally {
        clearTimeout(beat);
        beat = null;
        const left = (runningBy.get(k) || 1) - 1;
        if (left > 0)
            runningBy.set(k, left);
        else
            runningBy.delete(k);
    }
}
async function asAccountTurn(k, userId, work, onWait) {
    await loadBoundPairs(userId);
    while (turnCount > 0 && turnKey !== k) {
        try {
            if (onWait)
                onWait();
        }
        catch (_) { }
        await new Promise((r) => {
            const t = setTimeout(r, TURN_BEAT_MS);
            turnWaiters.push(() => {
                clearTimeout(t);
                r();
            });
        });
    }
    if (turnCount === 0) {
        turnKey = k;
        loadRules(k);
        boundPairs = (boundBy.get(k) || { pairs: [] }).pairs;
    }
    turnCount++;
    try {
        return await work();
    }
    finally {
        turnCount--;
        if (turnCount === 0) {
            turnKey = null;
            for (const w of turnWaiters.splice(0))
                w();
        }
    }
}
// The panel's line while it waits for another account's work to finish.
const sayQueued = (userId) => () => tell(userId, { type: 'refine_progress', stage: 'queued', waitMs: TURN_BEAT_MS * 2 });
// Which account a finished reply belongs to. Lumiverse names it beside the
// event, and some versions in the event itself. When neither does and only
// one account uses this install, it is that one. With
// several, each is asked whether it can see the chat, and the one that can is
// the owner. When that cannot settle it, the account whose panel sent settings
// last is used, and the server log says so.
async function ownerOf(p, userId) {
    if (userId)
        return String(userId);
    if (p && p.userId)
        return String(p.userId);
    const keys = Array.from(rulesBy.keys());
    if (keys.length <= 1)
        return keys.length ? keys[0] || undefined : settingsUser;
    const hits = [];
    for (const k of keys) {
        try {
            const chat = await spindle.chats.get(String(p.chatId), k || undefined);
            if (chat)
                hits.push(k);
        }
        catch (_) { }
    }
    if (hits.length === 1)
        return hits[0] || undefined;
    say('info', 'could not tell which account a reply belongs to, so the last panel to send settings is used');
    return settingsUser;
}
// ---- one account's rules ----
// Everything the panel sends as settings, put into the variables the refine
// reads. Called when an account's turn starts, and when its panel sends new
// settings while it has the turn.
function applyRules(s) {
    masterOn = s.enabled !== false;
    refineOn = !!s.refineOn;
    swapAuto = s.swapAuto === true;
    repliesOn = s.refineSide !== 'mine';
    mineOn = s.refineSide !== 'replies';
    refineAgain = !!s.refineAgain;
    refineGreeting = !!s.refineGreeting;
    connectionId = String(s.connectionId == null ? '' : s.connectionId);
    thinkingMode =
        s.thinkingMode === 'inherit' || s.thinkingMode === 'custom' ? s.thinkingMode : 'off';
    thinkingEffort = EFFORTS.indexOf(String(s.thinkingEffort)) >= 0 ? String(s.thinkingEffort) : 'low';
    waitFit = s.waitFit !== false;
    // Not `|| 90`. Zero is a setting here, meaning never give up, and the
    // short form would have turned it back into a minute and a half.
    timeoutSecs = Number.isFinite(Number(s.timeoutSecs)) ? Number(s.timeoutSecs) : 240;
    costIn = Number.isFinite(Number(s.costIn)) && Number(s.costIn) > 0 ? Number(s.costIn) : 0;
    costOut = Number.isFinite(Number(s.costOut)) && Number(s.costOut) > 0 ? Number(s.costOut) : 0;
    maxGrowthPct = Number(s.maxGrowthPct);
    maxGrowthPct = Number.isFinite(maxGrowthPct) ? maxGrowthPct : 60;
    minShrinkPct = Number(s.minShrinkPct);
    minShrinkPct = Number.isFinite(minShrinkPct) ? minShrinkPct : 40;
    keepOriginal = s.keepOriginal !== false;
    keepPutBack = keepOriginal && !!s.keepPutBack;
    confirmBeforeSave = !!s.confirmBeforeSave;
    // The prompt layout. Only a list of block-shaped things is taken; a
    // corrupted or half-written value falls back to the default rather than
    // building a prompt out of whatever came over the bridge.
    userBlocks = Array.isArray(s.userBlocks)
        ? s.userBlocks
            .filter((b) => b && typeof b === 'object' && b.id)
            .map((b) => ({
            id: String(b.id),
            name: b.name == null ? undefined : String(b.name),
            on: b.on !== false,
            role: ROLES.indexOf(String(b.role)) >= 0 ? String(b.role) : 'system',
            text: b.text == null ? '' : String(b.text),
        }))
        : [];
    blocks = Array.isArray(s.blocks)
        ? s.blocks
            .filter((b) => b && typeof b === 'object' && b.id)
            .map((b) => ({
            id: String(b.id),
            name: b.name == null ? undefined : String(b.name),
            on: b.on !== false,
            role: ROLES.indexOf(String(b.role)) >= 0 ? String(b.role) : 'system',
            text: b.text == null ? '' : String(b.text),
        }))
        : [];
    contextMessages = Number(s.contextMessages);
    contextMessages = Number.isFinite(contextMessages) ? contextMessages : 4;
    // Absent on a panel older than this setting, where the labels were always
    // on, so a missing value means on rather than off.
    nameSpeakers = s.nameSpeakers === undefined ? true : !!s.nameSpeakers;
    loreNames = s.loreNames === undefined ? true : !!s.loreNames;
    maxLoreTokens = Number(s.maxLoreTokens);
    maxLoreTokens = Number.isFinite(maxLoreTokens) && maxLoreTokens >= 0 ? maxLoreTokens : 2500;
    maxHistoryTokens = Number(s.maxHistoryTokens);
    maxHistoryTokens =
        Number.isFinite(maxHistoryTokens) && maxHistoryTokens >= 0 ? maxHistoryTokens : 4500;
    maxThinkingTokens = Number(s.maxThinkingTokens);
    maxThinkingTokens =
        Number.isFinite(maxThinkingTokens) && maxThinkingTokens >= 0 ? maxThinkingTokens : 3000;
    samplers = s.samplers && typeof s.samplers === 'object' ? s.samplers : {};
    protectOn = s.protectOn !== false;
    protectThinking = s.protectThinking !== false;
    setThinkTags(s.thinkTags);
    stripAnswerThinking = s.stripAnswerThinking !== false;
    {
        const add = makePatterns(s.shieldAdd, 30);
        const keep = makePatterns(s.shieldKeep, 30);
        shieldAdd = add.list;
        shieldKeep = keep.list;
    }
    // Multiline, so that ^ and $ match at each line, which is how a tracker
    // line in a message is written.
    historyCut = makePatterns(s.historyCut, 30, 'gim').list;
    guardRefusal = s.guardRefusal !== false;
    skipRefusals = s.skipRefusals !== false;
    guardPreamble = s.guardPreamble !== false;
    guardSoften = s.guardSoften !== false;
    guardStars = s.guardStars === true;
    guardNames = s.guardNames === undefined ? true : !!s.guardNames;
    guardBroken = s.guardBroken !== false;
    softenPct = Number(s.softenPct);
    softenPct = Number.isFinite(softenPct) ? softenPct : 60;
    setStrong(s.softenWords);
    setPairs(s.softenSwaps);
    retryRefine = Number(s.retryRefine);
    retryRefine = Number.isFinite(retryRefine) ? Math.min(3, Math.max(0, retryRefine)) : 0;
    backupOn = s.backupOn === true;
    backupConnection = String(s.backupConnection == null ? '' : s.backupConnection).trim().slice(0, 200);
    backupOwnSamplers = s.backupOwnSamplers === true;
    backupSamplers = s.backupSamplers && typeof s.backupSamplers === 'object' && !Array.isArray(s.backupSamplers) ? s.backupSamplers : {};
    askNote = s.askNote === true;
    askNoteRole = s.askNoteRole === 'system' || s.askNoteRole === 'assistant' ? s.askNoteRole : 'user';
    askNoteRefused = typeof s.askNoteRefused === 'string' ? s.askNoteRefused.trim() : null;
    askNoteSoftened = typeof s.askNoteSoftened === 'string' ? s.askNoteSoftened.trim() : null;
    askNoteEmpty = typeof s.askNoteEmpty === 'string' ? s.askNoteEmpty.trim() : null;
    askNoteBroken = typeof s.askNoteBroken === 'string' ? s.askNoteBroken.trim() : null;
    const many = Math.round(Number(s.refineAtOnceCount));
    refineAtOnce = s.refineAtOnce === true
        ? Math.min(REFINE_AT_ONCE_MAX, Math.max(2, Number.isFinite(many) ? many : 2))
        : 1;
    rateWaits = Number(s.rateWaits);
    rateWaits = Number.isFinite(rateWaits) ? Math.min(5, Math.max(0, rateWaits)) : 2;
    refineGap = Number(s.refineGap);
    refineGap = Number.isFinite(refineGap) ? Math.min(120, Math.max(0, refineGap)) : 0;
    judgeMode = s.judgeMode === 'two' ? 'two' : 'one';
    judgeConnection = String(s.judgeConnection == null ? '' : s.judgeConnection).trim().slice(0, 200);
    judgeChecks = String(s.judgeChecks == null ? '' : s.judgeChecks)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, JEV_CHECKS_MAX);
    {
        const n = Number(s.judgeOver);
        judgeOver = Number.isFinite(n) && s.judgeOver !== '' && s.judgeOver != null ? Math.min(99, Math.max(1, n)) : 50;
    }
    judgeWorn = s.judgeWorn !== false;
    judgeBefore = s.judgeBefore === true;
    judgeWornCheck = typeof s.judgeWornCheck === 'string' ? s.judgeWornCheck.trim() : null;
    judgeFoundLead = typeof s.judgeFoundLead === 'string' ? s.judgeFoundLead.trim() : null;
    protectNote = typeof s.protectNote === 'string' ? s.protectNote.trim() : null;
    judgeBeforeChecks =
        typeof s.judgeBeforeChecks === 'string'
            ? s.judgeBeforeChecks
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .slice(0, JEV_CHECKS_MAX)
            : null;
    judgeByHand = s.judgeByHand === true;
    judgeAfter = s.judgeAfter === true;
    asSwipe = !!s.asSwipe;
    swapOn = s.swapOn === true;
    // Ask before swapping is under Swap words in each reply, so it holds
    // swaps only while that is on. Fresh names follows it the same way.
    swapAsk = s.swapAsk === true && swapOn;
    swapList = swapRulesFrom(s.swaps);
    fillerOn = s.fillerOn === true;
    namesOn = s.namesOn === true;
    namesAsk = s.namesAsk === true && namesOn;
    namesBy = s.namesBy === 'free' || s.namesBy === 'model' ? s.namesBy : 'hybrid';
    namesList = typeof s.namesList === 'string' ? s.namesList.split('\n') : null;
    namesWhat = typeof s.namesWhat === 'string' ? s.namesWhat.trim() : null;
    namesWhere = typeof s.namesWhere === 'string' ? s.namesWhere.trim() : null;
    namesFrom =
        s.namesFrom && typeof s.namesFrom === 'object'
            ? NAME_TRADITIONS.map((t) => t[0]).filter((k) => s.namesFrom[k] !== false)
            : null;
    fillerAsk = s.fillerAsk === true;
    fillerTalk = s.fillerTalk !== false;
    fillerCheck = typeof s.fillerCheck === 'string' ? s.fillerCheck.trim() : null;
    fillerEnds = s.fillerEnds !== false;
    // Absent on a panel older than this setting, which means on.
    fillerEndRecheck = s.fillerEndRecheck !== false;
    fillerEndOver = Number(s.fillerEndOver);
    fillerEndOver = Number.isFinite(fillerEndOver) ? Math.max(1, Math.min(100, Math.round(fillerEndOver))) : 60;
    fillerEndCheck = typeof s.fillerEndCheck === 'string' ? s.fillerEndCheck.trim() : null;
    fillerOver = Number(s.fillerOver);
    fillerOver = Number.isFinite(fillerOver) ? Math.max(1, Math.min(100, Math.round(fillerOver))) : 70;
    fillerCutMax = Number(s.fillerCutMax);
    fillerCutMax = Number.isFinite(fillerCutMax) ? Math.max(1, Math.min(100, Math.round(fillerCutMax))) : 30;
    // Absent on a panel older than this setting, which means on.
    swapYours = s.swapYours !== false;
    swapCutMax = Number(s.swapCutMax);
    swapCutMax = Number.isFinite(swapCutMax) ? Math.max(1, Math.min(100, Math.round(swapCutMax))) : 30;
    wornOn = !!s.wornOn;
    wornBack = Number(s.wornBack);
    wornBack = Number.isFinite(wornBack) && wornBack > 0 ? Math.min(200, Math.floor(wornBack)) : 60;
    wornLeast = Number(s.wornLeast);
    wornLeast = Number.isFinite(wornLeast) && wornLeast >= 2 ? Math.floor(wornLeast) : 3;
    // Put through the same reading the phrases themselves go through, so a line
    // typed with a period on the end still matches. Lowercasing alone left
    // "a shiver ran down her spine." matching nothing and saying nothing about
    // why, which is the worst way for a setting to not work.
    wornFine = Array.isArray(s.wornFine)
        ? s.wornFine
            .map((x) => wordsOf(String(x == null ? '' : x), new Set()).join(' '))
            .filter(Boolean)
        : [];
    manyPasses = String(s.passMode || 'one') === 'many';
    // A pass with no blocks would send a prompt with nothing in it, and one
    // with no block carrying {{message}} would never show the model the thing
    // it is meant to rewrite. Both are dropped here rather than found halfway
    // through a chain somebody is paying for.
    passList = passesFrom(s.passes);
    passListYours = passesFrom(s.passesYours);
    protectInline = !!s.protectInline;
    wrapOutput = s.wrapOutput !== false;
    requireTags = s.requireTags !== false;
    answerEdits = s.answerEdits === true;
    instructionRole = ['block', 'system', 'user', 'assistant'].find((x) => x === s.instructionRole) || 'block';
    instructionPlace = ['end', 'before_last', 'start'].find((x) => x === s.instructionPlace) || 'end';
    editsFormat = typeof s.editsFormat === 'string' ? s.editsFormat.trim() : null;
    streamProgress = s.streamProgress !== false;
}
// Whether a generation's end event is for an impersonation. Lumiverse names
// the kind of generation on the event, and marks a draft written into the
// input box as well.
function isImpersonation(p) {
    return !!p && (String(p.generationType || '').toLowerCase() === 'impersonate' || !!p.impersonateDraft);
}
// The automatic pass on one reply: every check that decides whether it runs,
// the gap between refines, the refine, and what the panel is told. Used for a
// reply that ends in the chat and for a reroll Auto Retry adds itself, which
// raises no event of its own.
async function autoPass(p, who) {
    const startedAt = Date.now();
    // Every way out of this function says so, except an impersonation, which
    // the panel does not wait on. The panel turns its spinner on the moment a
    // reply lands, when the automatic pass is on, and waits for this answer to
    // turn it off. A path that returned without one
    // would leave the spinner running until the panel's watchdog gave up and
    // wrongly reported that the backend is not running.
    const stand = (why, messageId) => {
        replyTo(who, {
            type: 'refine_stood_down',
            chatId: p.chatId,
            messageId: messageId == null ? null : messageId,
            why: why,
        });
    };
    // An impersonation writes your side: a draft in the input box, or a message
    // of yours. It is not a reply, and a draft has no message, so the newest
    // reply would stand in for it below. Nothing is said to the panel, which
    // does not wait on an impersonation, and an answer would turn off the
    // spinner of a refine started by hand that is still running.
    if (isImpersonation(p))
        return;
    if (p.error)
        return stand('the reply itself failed, so there was nothing to refine');
    if (!masterOn)
        return stand('Auto Refine is switched off');
    // With the automatic pass off, the word swaps, Cut filler and Fresh names
    // run on the reply only while their own automatic switch is on. They go
    // through the same checks below first.
    const swapsOnly = !refineOn && swapAuto && cutsWanted();
    if (!refineOn && !swapsOnly)
        return stand('the automatic pass is switched off');
    if (!repliesOn)
        return stand('only your own messages are refined, as set in What to refine');
    if (chatsOff.has(String(p.chatId)))
        return stand('Auto Refine is switched off in this chat');
    let messageId = p.messageId;
    let readWhy = '';
    if (!messageId) {
        // Not every build puts the id on the end event, so the newest reply
        // stands in. The greeting is ruled out inside refineMessage either way.
        try {
            const msgs = await spindle.chat.getMessages(p.chatId);
            if (Array.isArray(msgs))
                for (let i = msgs.length - 1; i >= 0; i--)
                    if (msgs[i] && msgs[i].role === 'assistant') {
                        messageId = msgs[i].id;
                        break;
                    }
        }
        catch (e) {
            readWhy = (e && e.message) || String(e);
        }
    }
    if (!messageId && readWhy)
        return stand('the chat could not be read to find the new reply. Lumiverse said: ' + readWhy);
    if (!messageId)
        return stand('this build named no reply on the event and the chat had none to find');
    // One generation is one reply, however many times it is announced. Where
    // a build names no generation the message id stands in, which is the
    // older guard and the only one available there.
    const run = p.runKey ? String(p.runKey) : p.generationId ? 'g:' + String(p.generationId) : 'm:' + String(messageId);
    if (answered.has(run))
        return stand('this reply was announced twice, and it was taken the first time', messageId);
    note(answered, run, ANSWERED_MAX);
    const leave = () => {
        leftForRetry.set(String(p.chatId), { messageId: String(messageId), who: who });
        while (leftForRetry.size > LEFT_MAX)
            leftForRetry.delete(leftForRetry.keys().next().value);
    };
    if (await verdictFor(p.chatId))
        say('info', 'Auto Retry was still checking this reply and did not answer in time, so the ' + (swapsOnly ? 'word swaps and Cut filler run' : 'refine runs') + ' anyway');
    if (retryPending(p.chatId)) {
        leave();
        return stand(whyLeftForRetry(p.chatId), messageId);
    }
    if (swapsOnly) {
        if ((stoppedAt.get(String(p.chatId)) || 0) >= startedAt)
            return stand(WHY_STOPPED, messageId);
        await swapAfter({ ok: false, why: '' }, p.chatId, messageId, who);
        return stand('the automatic pass is switched off', messageId);
    }
    // The gap between automatic refines. Waited out rather than skipped: the
    // reply still gets its refine, a few seconds later.
    const gapMs = refineGap * 1000;
    if (gapMs > 0) {
        const slot = Math.max(Date.now(), nextAutoAt.get(who || '') || 0);
        nextAutoAt.set(who || '', slot + gapMs);
        const ms = slot - Date.now();
        if (ms > 0) {
            say('info', 'waiting ' + Math.round(ms / 1000) + 's for the gap between refines');
            tell(who, { type: 'refine_progress', stage: 'waiting', waitMs: ms, gap: true });
            if (!(await pause(ms, who)))
                return stand('stopped while waiting for the gap between refines', messageId);
        }
    }
    // A reply stopped in this chat while this pass was waiting its turn, such
    // as in the gap between refines.
    if ((stoppedAt.get(String(p.chatId)) || 0) >= startedAt)
        return stand(WHY_STOPPED, messageId);
    let done;
    try {
        done = await refineMessage(p.chatId, messageId, who, false);
    }
    catch (e) {
        // Caught here, because a throw that escapes ends the whole handler and
        // leaves the panel sitting busy until the page is reloaded.
        done = { ok: false, why: 'something went wrong: ' + ((e && e.message) || String(e)) };
        say('warn', 'the automatic refine threw: ' + ((e && e.message) || String(e)));
    }
    if (done.stood && retryPending(p.chatId))
        leave();
    await swapAfter(done, p.chatId, messageId, who);
    // Nothing reached a model, so nothing is reported as refused. The reply
    // may well come back: Auto Retry swipes a refusal and the next one
    // arrives as its own generation, with its own text, which this pass has
    // never seen and does not skip.
    if (done.stood) {
        stand(done.why, messageId);
    }
    else if (!done.ok && done.why) {
        replyTo(who, {
            type: 'refine_skipped',
            chatId: p.chatId,
            messageId: messageId,
            why: done.why,
            same: !!done.same,
            notes: done.notes || '',
        });
    }
    // A refine that worked still has a report to hand over when the prompt
    // asked for one, and the automatic pass has no other way to show it.
    else if (done.ok && done.notes) {
        replyTo(who, { type: 'refine_notes', chatId: p.chatId, messageId: messageId, notes: done.notes });
    }
}
// ---- the events ----
try {
    spindle.on('GENERATION_STARTED', (p) => {
        try {
            if (p && p.chatId) {
                const kind = String(p.generationType || '').toLowerCase();
                if (p.generationId != null) {
                    genKinds.set(String(p.generationId), kind);
                    while (genKinds.size > GEN_KINDS_MAX)
                        genKinds.delete(genKinds.keys().next().value);
                }
                // An impersonation writes the input box, not a message, so no reply in
                // the chat is being written again.
                if (kind === 'impersonate')
                    return;
                generating.set(String(p.chatId), p.targetMessageId == null ? '' : String(p.targetMessageId));
                // A continue names no message. Lumiverse continues the latest reply,
                // so that is the one being written. Until it is found, every reply in
                // the chat counts, as for any start that names none.
                if (kind === 'continue' && p.targetMessageId == null) {
                    const chatId = String(p.chatId);
                    latestReplyId(chatId)
                        .then((id) => {
                        if (id != null && generating.get(chatId) === '')
                            generating.set(chatId, String(id));
                    })
                        .catch(() => { });
                }
                // A reply started, so any retry Auto Retry had set is under way or
                // called off.
                retrying.delete(String(p.chatId));
                continuing.delete(String(p.chatId));
                // The reply left for the retry is forgotten when this start writes it
                // again. A new reply after it, such as the next member's in a group
                // chat, leaves it, so it is still refined when Auto Retry says the
                // retry is off.
                const left = leftForRetry.get(String(p.chatId));
                if (left && replacing(p.chatId, left.messageId))
                    leftForRetry.delete(String(p.chatId));
            }
        }
        catch (_) { }
    });
    spindle.on('GENERATION_STOPPED', (p, userId) => {
        try {
            if (p && p.chatId) {
                const chatId = String(p.chatId);
                // A stopped impersonation stopped no reply.
                if (p.generationId != null && genKinds.get(String(p.generationId)) === 'impersonate')
                    return;
                generating.delete(chatId);
                heardVerdict(p.chatId);
                // A reply stopped by hand while a reply in the same chat is being
                // refined: the refine is called off too.
                stoppedAt.delete(chatId);
                stoppedAt.set(chatId, Date.now());
                while (stoppedAt.size > STOPPED_MAX)
                    stoppedAt.delete(stoppedAt.keys().next().value);
                callOff(userId, (run) => run.chatId === chatId && !run.mine, WHY_STOPPED);
            }
        }
        catch (_) { }
    });
    // The message being refined is gone, or the swipe of it that was showing.
    spindle.on('MESSAGE_DELETED', (p, userId) => {
        try {
            if (!p || !p.chatId || p.messageId == null)
                return;
            const chatId = String(p.chatId);
            const id = String(p.messageId);
            callOff(userId, (run) => run.chatId === chatId && run.messageId === id, WHY_DELETED);
            forgetKept(userId, (k) => String(k.chatId) === chatId && String(k.messageId) === id).catch(() => { });
        }
        catch (_) { }
    });
    spindle.on('MESSAGE_SWIPED', (p, userId) => {
        try {
            if (!p || p.action !== 'deleted' || !p.chatId || !p.message || p.message.id == null)
                return;
            const chatId = String(p.chatId);
            const id = String(p.message.id);
            // Only when the swipe being refined is the one that went. Lumiverse
            // also deletes the empty swipe it set up for a reply that failed,
            // stalled or was stopped, and that swipe was never what was being
            // refined. A run that has not read its text yet is called off, since
            // which swipe it would read is not known.
            const left = Array.isArray(p.message.swipes) ? p.message.swipes : [];
            callOff(userId, (run) => run.chatId === chatId &&
                run.messageId === id &&
                !(run.text && left.some((x) => String(x == null ? '' : x) === run.text)), WHY_SWIPE_DELETED);
        }
        catch (_) { }
    });
    spindle.on('CHAT_DELETED', (p, userId) => {
        try {
            const chatId = p && (p.id != null ? String(p.id) : p.chatId != null ? String(p.chatId) : '');
            if (!chatId)
                return;
            callOff(userId, (run) => run.chatId === chatId, WHY_CHAT_DELETED);
            forgetKept(userId, (k) => String(k.chatId) === chatId).catch(() => { });
            forgetSwapPicks(userId, chatId).catch(() => { });
            leftForRetry.delete(chatId);
            stoppedAt.delete(chatId);
        }
        catch (_) { }
    });
    spindle.on('GENERATION_ENDED', async (p, userId) => {
        let who;
        try {
            if (!p || !p.chatId)
                return;
            generating.delete(String(p.chatId));
            // The account this pass is for, and so whose settings it runs with.
            // Read once, so the refine and anything it has to say afterward go to
            // the same place.
            who = await ownerOf(p, userId);
            // The panel turns busy when a reply ends and waits a few seconds for
            // word from here. What comes before the refine starts, such as reading
            // the chat or waiting for Auto Retry's verdict, can take longer than
            // that on a slow server, so the word goes now.
            replyTo(who, { type: 'refine_ack', chatId: p.chatId });
            // An account whose panel has sent nothing since this backend started
            // has its settings read from the account. With none saved there, the
            // reply is left alone: refining is off until someone turns it on.
            if (!rulesBy.has(keyOf(who)) && !(rulesBy.size === 1 && rulesBy.has(''))) {
                let saved = null;
                try {
                    saved = await readUserJson(SETTINGS_FILE, who);
                }
                catch (e) {
                    const why = 'your settings could not be read from your account, so it was not refined. The reason given: ' + ((e && e.message) || String(e));
                    say('warn', 'a reply was not refined: ' + why);
                    // The panel's spinner is waiting on this pass, as in the catch below.
                    replyTo(who, { type: 'refine_stood_down', chatId: p.chatId, messageId: null, why: why });
                    return;
                }
                if (!saved || typeof saved !== 'object')
                    return;
                if (!rulesBy.has(keyOf(who)))
                    rulesBy.set(keyOf(who), saved);
            }
            if (rulesBy.size === 1 && rulesBy.has('') && !rulesBy.has(keyOf(who)))
                who = undefined;
            await asAccount(who, () => autoPass(p, who), sayQueued(who));
        }
        catch (e) {
            const why = 'something went wrong before the refine could start (' + ((e && e.message) || String(e)) + ')';
            say('warn', 'a reply could not be refined: ' + why);
            // The panel's spinner is waiting on this pass. Without an answer it
            // would say the refine never came back.
            try {
                if (p && p.chatId)
                    replyTo(who, { type: 'refine_stood_down', chatId: p.chatId, messageId: null, why: why });
            }
            catch (_) { }
        }
    });
}
catch (_) {
    say('warn', 'could not listen for replies. Check that the generation permission is granted.');
}
// ---- the bridge ----
// The messages that do work with the account's settings. Each runs in its
// account's turn. The rest, such as saving settings or Stop, never wait.
const WORK = new Set([
    'reroll_added', 'retry_off', 'refine_now', 'swap_now', 'refine_all', 'refine_selection', 'snip_selection', 'try_refine',
    'preview_prompt', 'apply_refine', 'undo_refine', 'undo_part', 'jev_test', 'list_undoable', 'forget_undo',
]);
spindle.onFrontendMessage((payload, userId) => {
    // A reroll Auto Retry added turns the panel busy, as a reply that ends
    // does, so it is told straight away that this backend has it.
    if (payload && payload.type === 'reroll_added')
        replyTo(userId, { type: 'refine_ack', chatId: payload.chatId });
    return payload && WORK.has(String(payload.type))
        ? asAccount(userId, () => onPanel(payload, userId), sayQueued(userId))
        : onPanel(payload, userId);
});
// On a server shared by several accounts, Lumiverse reads and writes any chat
// by its id, whoever asks. So a chat named by the panel is first looked up
// under the account that sent it, which finds only that account's own chats,
// and a chat that is not there is not read, refined or written. A chat found
// is remembered for a few minutes, so a run through a whole chat asks once.
//
// When the lookup cannot be made at all, because the chats permission is
// refused or Lumiverse is too old to have it, the panel's chat is used as
// before, since refining still works without that permission.
const OWN_CHAT_MS = 5 * 60 * 1000;
const ownChats = new Map();
// Empty when the chat is the sender's, or cannot be checked, and otherwise
// why it is not used, in words for the panel.
async function chatIsTheirs(chatId, userId) {
    if (!userId || !spindle.chats || typeof spindle.chats.get !== 'function')
        return '';
    const k = userKey(userId) + '\u0000' + chatId;
    const seen = ownChats.get(k);
    if (seen && Date.now() - seen < OWN_CHAT_MS)
        return '';
    try {
        const chat = await spindle.chats.get(chatId, userId);
        if (!chat)
            return 'Auto Refine could not find that chat on your account';
        ownChats.set(k, Date.now());
        if (ownChats.size > 500)
            ownChats.delete(ownChats.keys().next().value);
        return '';
    }
    catch (e) {
        if (/PERMISSION_DENIED/.test(String((e && e.message) || e)))
            return '';
        say('warn', 'could not check which account a chat belongs to, so it was not used: ' + ((e && e.message) || String(e)));
        return 'Auto Refine could not check which account that chat belongs to, so it was not used. Lumiverse said: ' + ((e && e.message) || String(e));
    }
}
// The panel messages that name a chat to read or write, and what each one is
// answered with when the chat is not the sender's.
const NAMES_A_CHAT = {
    refine_now: 'refine_result',
    swap_now: 'swap_result',
    refine_all: 'refine_all_done',
    refine_selection: 'refine_result',
    apply_refine: 'refine_result',
    undo_refine: 'undo_result',
    undo_part: 'undo_part_result',
    snip_selection: 'snip_result',
    preview_prompt: 'prompt_preview',
    message_roles: 'message_roles',
    reroll_added: '',
    retry_pending: '',
    retry_off: '',
    retry_judging: '',
    retry_judged: '',
};
async function onPanel(payload, userId) {
    try {
        if (!payload)
            return;
        const notTheirs = Object.prototype.hasOwnProperty.call(NAMES_A_CHAT, String(payload.type)) && payload.chatId != null && String(payload.chatId) !== ''
            ? await chatIsTheirs(String(payload.chatId), userId)
            : '';
        if (notTheirs) {
            say('warn', 'a ' + payload.type + ' was not used: ' + notTheirs);
            const answer = NAMES_A_CHAT[String(payload.type)];
            const why = notTheirs;
            if (answer === 'refine_result' || answer === 'swap_result' || answer === 'refine_all_done')
                replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            if (answer === 'refine_all_done')
                replyTo(userId, { type: answer, requestId: payload.requestId, chatId: payload.chatId, saved: 0, skipped: 0, stopped: false, why: why });
            else if (answer)
                replyTo(userId, {
                    type: answer,
                    requestId: payload.requestId,
                    chatId: payload.chatId,
                    messageId: payload.messageId == null ? null : payload.messageId,
                    ok: false,
                    roles: answer === 'message_roles' ? {} : undefined,
                    why: why,
                });
            return;
        }
        if (payload.type === 'notify') {
            notify(payload.kind, payload.text, userId, true);
            return;
        }
        // Pick it for me asks for the drawer to close, so the chat behind it can
        // be reached. The panel says to close it by hand when this cannot.
        if (payload.type === 'close_drawer') {
            let ok = false;
            try {
                if (spindle.ui && typeof spindle.ui.closeDrawer === 'function') {
                    await spindle.ui.closeDrawer({ userId: userId });
                    ok = true;
                }
                else {
                    say('warn', 'this Lumiverse cannot close the drawer for an extension, so Pick it for me asks you to close it');
                }
            }
            catch (e) {
                say('warn', 'could not close the drawer for Pick it for me: ' + ((e && e.message) || 'no reason given'));
            }
            replyTo(userId, { type: 'close_drawer', requestId: payload.requestId, ok: ok });
            return;
        }
        // Who wrote each message in a chat, so the panel can leave the button off
        // the messages on the side What to refine has off. The page does not say
        // whose a message is, and the chat does. Nothing is changed.
        if (payload.type === 'message_roles') {
            const chatId = String(payload.chatId == null ? '' : payload.chatId);
            let roles = {};
            let ok = false;
            try {
                const msgs = chatId ? await spindle.chat.getMessages(chatId) : null;
                if (Array.isArray(msgs)) {
                    ok = true;
                    for (const m of msgs)
                        if (m && m.id != null && (m.role === 'user' || m.role === 'assistant'))
                            roles[String(m.id)] = m.role;
                }
            }
            catch (e) {
                roles = {};
                say('warn', 'could not read the chat to tell whose each message is: ' + ((e && e.message) || 'no reason given'));
            }
            replyTo(userId, { type: 'message_roles', requestId: payload.requestId, chatId: chatId, ok: ok, roles: roles });
            return;
        }
        // Auto Retry added a reroll to a reply without a generation, so no end
        // event announces it. The panel hears about it in the page and hands it
        // here, and it goes through the automatic pass like any reply that ended.
        // Keyed by the reroll, so the same one is never taken twice.
        // Auto Retry has set a retry of this chat's reply. Held until the retry's
        // reply starts, a reroll is added, or the retry is called off.
        if (payload.type === 'retry_pending') {
            if (payload.chatId) {
                retrying.set(String(payload.chatId), Date.now());
                // Auto Retry 5.30.0 and later says when it is going to continue the
                // reply rather than write it again.
                if (payload.continue === true)
                    continuing.add(String(payload.chatId));
                else
                    continuing.delete(String(payload.chatId));
                heardVerdict(payload.chatId);
            }
            return;
        }
        // Auto Retry is judging the reply being written in this chat, and then
        // has judged it. Never queued behind the account's work: the automatic
        // pass this answers is that work, and is waiting on it.
        if (payload.type === 'retry_judging') {
            if (payload.chatId)
                judging.set(String(payload.chatId), Date.now());
            return;
        }
        if (payload.type === 'retry_judged') {
            if (payload.chatId)
                heardVerdict(payload.chatId);
            return;
        }
        // Auto Retry called the retry off, so the reply stays. A reply the
        // automatic pass left for the retry is refined after all.
        if (payload.type === 'retry_off') {
            if (!payload.chatId)
                return;
            const chatId = String(payload.chatId);
            retrying.delete(chatId);
            continuing.delete(chatId);
            const left = leftForRetry.get(chatId);
            leftForRetry.delete(chatId);
            if (!left)
                return;
            await autoPass({ chatId: chatId, messageId: left.messageId, runKey: 'off:' + left.messageId + ':' + Date.now() }, userId);
            return;
        }
        if (payload.type === 'reroll_added') {
            if (!payload.chatId || !payload.messageId)
                return;
            retrying.delete(String(payload.chatId));
            continuing.delete(String(payload.chatId));
            leftForRetry.delete(String(payload.chatId));
            await autoPass({
                chatId: String(payload.chatId),
                messageId: String(payload.messageId),
                runKey: 'r:' + String(payload.messageId) + ':' + String(Number(payload.swipe) || 0),
            }, userId);
            return;
        }
        // The panel handing over what it has. Held here either way. Written to the
        // account only when it is a change somebody made: a panel starting up, or
        // answering this module coming back up, sends keep, since what it holds
        // then is this browser's copy, which can be older than the account's.
        // Written, a phone opened after the prompt was changed on a computer would
        // put its old prompt back on every device.
        if (payload.type === 'set_settings' && payload.settings && typeof payload.settings === 'object') {
            const s = payload.settings;
            settingsUser = userId;
            rememberRules(userId, s);
            if (payload.keep)
                return;
            // Keep them through an update, switched on or off: the file follows.
            const putBackOn = s.keepOriginal !== false && !!s.keepPutBack;
            const was = putBackWas.get(userKey(userId));
            putBackWas.set(userKey(userId), putBackOn);
            // Emptied once after a start as well, while it is off, in case it was
            // turned off while this backend was not running.
            if (putBackOn || was !== false)
                savePutBack(userId, putBackOn);
            // Written to the account as well as held here, so the next browser to
            // ask gets these rather than a fresh install. One write at a time per
            // account, in the order they were sent, so an older copy cannot finish
            // last and stand. Failing to write is worth saying out loud: settings
            // that look saved and are not is the worst shape this can take.
            await inTurn(settingsWrites, userId, async () => {
                try {
                    await writeUserJson(SETTINGS_FILE, s, userId);
                    savedTo(userId, 'settings', payload.saveId);
                }
                catch (e) {
                    say('warn', 'settings could not be saved to the account: ' + ((e && e.message) || String(e)));
                    replyTo(userId, { type: 'account_save_failed', what: 'settings', saveId: payload.saveId, why: (e && e.message) || String(e) });
                }
            });
            return;
        }
        // The panel asking for the account's copy on load. This is the only path
        // that can read it: the id arrives with a frontend message, and the read
        // that runs at startup has no user to resolve.
        if (payload.type === 'load_settings') {
            let saved = null;
            // failed: the account could not be read, which is not the same as
            // nothing saved there. The panel then keeps its copy and writes nothing.
            let failed = false;
            let why = '';
            try {
                saved = await readUserJson(SETTINGS_FILE, userId);
            }
            catch (e) {
                saved = null;
                failed = true;
                why = (e && e.message) || String(e);
                say('warn', why || 'the account could not be read');
            }
            replyTo(userId, { type: 'loaded_settings', requestId: payload.requestId, settings: saved, failed: failed, why: why, who: whoMark(userId) });
            return;
        }
        // In the order they were sent, for the same reason as the settings: two
        // saves close together, written at once, can finish the older one last and
        // leave it as the copy every browser loads.
        if (payload.type === 'save_presets') {
            await inTurn(presetWrites, userId, async () => {
                try {
                    await writeUserJson(PRESETS_FILE, payload.presets, userId);
                    savedTo(userId, 'presets', payload.saveId);
                }
                catch (e) {
                    say('warn', 'presets could not be saved to the account: ' + ((e && e.message) || String(e)));
                    replyTo(userId, { type: 'account_save_failed', what: 'presets', saveId: payload.saveId, why: (e && e.message) || String(e) });
                }
            });
            return;
        }
        if (payload.type === 'load_presets') {
            let saved = null;
            // failed: the account could not be read, which is not the same as
            // nothing saved there. The panel then keeps its copy and writes nothing.
            let failed = false;
            let why = '';
            try {
                saved = await readUserJson(PRESETS_FILE, userId);
            }
            catch (e) {
                saved = null;
                failed = true;
                why = (e && e.message) || String(e);
                say('warn', why || 'the account could not be read');
            }
            replyTo(userId, { type: 'loaded_presets', requestId: payload.requestId, presets: saved, failed: failed, why: why, who: whoMark(userId) });
            return;
        }
        if (payload.type === 'save_setups') {
            await inTurn(setupWrites, userId, async () => {
                try {
                    await writeUserJson(SETUPS_FILE, payload.setups, userId);
                    savedTo(userId, 'model setups', payload.saveId);
                }
                catch (e) {
                    say('warn', 'model setups could not be saved to the account: ' + ((e && e.message) || String(e)));
                    replyTo(userId, { type: 'account_save_failed', what: 'model setups', saveId: payload.saveId, why: (e && e.message) || String(e) });
                }
            });
            return;
        }
        if (payload.type === 'save_state' && payload.state && typeof payload.state === 'object') {
            await inTurn(stateWrites, userId, async () => {
                try {
                    await writeUserJson(STATE_FILE, payload.state, userId);
                    savedTo(userId, 'chats switched off', payload.saveId);
                }
                catch (e) {
                    say('warn', 'the chats switched off could not be saved to the account: ' + ((e && e.message) || String(e)));
                    replyTo(userId, { type: 'account_save_failed', what: 'chats switched off', saveId: payload.saveId, why: (e && e.message) || String(e) });
                }
            });
            return;
        }
        if (payload.type === 'load_state') {
            let saved = null;
            // failed: the account could not be read, which is not the same as
            // nothing saved there. The panel then keeps its copy and writes nothing.
            let failed = false;
            let why = '';
            try {
                saved = await readUserJson(STATE_FILE, userId);
            }
            catch (e) {
                saved = null;
                failed = true;
                why = (e && e.message) || String(e);
                say('warn', why || 'the account could not be read');
            }
            replyTo(userId, { type: 'loaded_state', requestId: payload.requestId, state: saved, failed: failed, why: why, who: whoMark(userId) });
            return;
        }
        if (payload.type === 'load_setups') {
            let saved = null;
            // failed: the account could not be read, which is not the same as
            // nothing saved there. The panel then keeps its copy and writes nothing.
            let failed = false;
            let why = '';
            try {
                saved = await readUserJson(SETUPS_FILE, userId);
            }
            catch (e) {
                saved = null;
                failed = true;
                why = (e && e.message) || String(e);
                say('warn', why || 'the account could not be read');
            }
            replyTo(userId, { type: 'loaded_setups', requestId: payload.requestId, setups: saved, failed: failed, why: why, who: whoMark(userId) });
            return;
        }
        // Stopping whatever is in flight for this reader. Answered even when there
        // was nothing to stop, so the panel can say so rather than claiming it
        // stopped something.
        // A scan of pasted text, with no model call behind it, so it costs nothing
        // to run and answers at once.
        // Every reply already in the chat, oldest first, one at a time.
        //
        // One at a time on purpose. Firing them together would be quicker and would
        // also mean a provider's rate limit turning half a chat into a row of
        // failures with no way to tell which half. In order means the count on
        // screen is true, a stop lands between two messages rather than inside one,
        // and a chat left half done is picked up from the top.
        if (payload.type === 'refine_all') {
            replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            const who = String(userId == null ? '' : userId);
            stopAll.delete(who);
            let msgs = [];
            try {
                msgs = await spindle.chat.getMessages(payload.chatId);
            }
            catch (e) {
                replyTo(userId, {
                    type: 'refine_all_done',
                    requestId: payload.requestId,
                    chatId: payload.chatId,
                    saved: 0,
                    skipped: 0,
                    stopped: false,
                    why: 'the chat could not be read: ' + ((e && e.message) || 'no reason given'),
                });
                return;
            }
            const greetingId = greetingIdOf(msgs);
            // Replies, or with mine set your own messages, and never the greeting.
            // One kind at a time, since each has its own prompt and the reader asked
            // for one of them.
            const role = payload.mine === true ? 'user' : 'assistant';
            const todo = (Array.isArray(msgs) ? msgs : []).filter((x) => x &&
                x.role === role &&
                !greetingId.has(x.id) &&
                String(x.content == null ? '' : x.content).trim());
            let saved = 0;
            let skipped = 0;
            const why = [];
            for (let i = 0; i < todo.length; i++) {
                // Checked between messages, so a stop ends the run at the next boundary
                // rather than abandoning a rewrite half written.
                if (stopAll.has(who))
                    break;
                replyTo(userId, {
                    type: 'refine_all_progress',
                    requestId: payload.requestId,
                    chatId: payload.chatId,
                    at: i + 1,
                    of: todo.length,
                    saved: saved,
                    skipped: skipped,
                });
                const done = await refineMessage(payload.chatId, todo[i].id, userId, true);
                await swapAfter(done, payload.chatId, todo[i].id, userId);
                if (done.ok)
                    saved++;
                else {
                    skipped++;
                    // The reasons, not one per message. A chat where forty replies all
                    // failed the same check is one thing to read, not forty.
                    if (done.why && why.indexOf(done.why) < 0 && why.length < 4)
                        why.push(done.why);
                }
            }
            const wasStopped = stopAll.delete(who);
            replyTo(userId, {
                type: 'refine_all_done',
                requestId: payload.requestId,
                chatId: payload.chatId,
                saved: saved,
                skipped: skipped,
                stopped: wasStopped,
                why: why.join('; '),
            });
            return;
        }
        if (payload.type === 'cancel_refine') {
            // Both, because Stop is one button and a reader pressing it means the
            // whole thing: the call in flight, and the queue behind it if there is
            // one. Marked before the abort, or the sweep would move to the next
            // message on the way past.
            stopAll.add(String(userId == null ? '' : userId));
            const n = stopRuns(userId);
            replyTo(userId, { type: 'refine_stopped', requestId: payload.requestId, stopped: n });
            return;
        }
        if (payload.type === 'set_chats_off') {
            const list = Array.isArray(payload.chats) ? payload.chats : [];
            const off = new Set(list.map((c) => String(c)));
            const k = keyOf(userId);
            chatsOffBy.set(k, off);
            if (turnCount === 0 || turnKey === k)
                chatsOff = off;
            return;
        }
        // Refine one message on request, which is the path both buttons use.
        if (payload.type === 'refine_now') {
            replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            // The latest reply is named here when the panel sent no id, so the
            // result carries the same id as every other message about this refine.
            // The panel matches them by id, and an empty one matches nothing.
            // With mine set and no id, it is your latest message rather than the
            // latest reply.
            const mine = payload.mine === true;
            const id = payload.messageId == null || payload.messageId === ''
                ? await latestReplyId(payload.chatId, mine ? 'user' : 'assistant')
                : payload.messageId;
            if (mine && id == null) {
                replyTo(userId, {
                    type: 'refine_result',
                    requestId: payload.requestId,
                    chatId: payload.chatId,
                    messageId: null,
                    ok: false,
                    why: 'you have no message in this chat to refine yet',
                });
                return;
            }
            // A preset picked for this refine. One with nothing to send is refused,
            // rather than another prompt being used in its place.
            const preset = payload.preset ? pickedPreset(payload.preset) : null;
            const done = payload.preset && !preset
                ? { ok: false, why: 'no block in that preset contains {{message}}, so the model would never see the message' }
                : await refineMessage(payload.chatId, id, userId, true, undefined, payload.instruction, preset || undefined);
            await swapAfter(done, payload.chatId, id, userId);
            replyTo(userId, {
                type: 'refine_result',
                requestId: payload.requestId,
                chatId: payload.chatId,
                messageId: id,
                ok: done.ok,
                why: done.why,
                same: !!done.same,
                stood: !!done.stood,
                notes: done.notes || '',
                // Held for a yes, so the panel's instruction box empties.
                waiting: done.why === WHY_WAITING_YES,
            });
            return;
        }
        // Word swaps, Cut filler and Fresh names on one message, by hand, with no refine.
        // No id means the latest reply, or with mine set your latest message.
        if (payload.type === 'swap_now') {
            replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            const mine = payload.mine === true;
            // One of the three on its own, or whatever is on.
            const only = Object.prototype.hasOwnProperty.call(CUT_NAMES, String(payload.only)) ? payload.only : undefined;
            const id = payload.messageId == null || payload.messageId === ''
                ? await latestReplyId(payload.chatId, mine ? 'user' : 'assistant')
                : payload.messageId;
            let done;
            if (id == null)
                done = { ok: false, why: mine ? 'you have no message in this chat yet' : 'this chat has no reply yet' };
            else
                try {
                    done = await swapMessage(payload.chatId, id, userId, only);
                }
                catch (e) {
                    done = { ok: false, why: 'something went wrong: ' + ((e && e.message) || String(e)) };
                    say('warn', 'word swaps by hand threw: ' + ((e && e.message) || String(e)));
                }
            replyTo(userId, {
                type: 'swap_result',
                requestId: payload.requestId,
                chatId: payload.chatId,
                messageId: id == null ? null : id,
                ok: done.ok,
                why: done.why,
                same: !!done.same,
                waiting: done.why === WHY_WAITING_YES,
                only: only,
            });
            return;
        }
        // The confirmation coming back with a yes.
        // A refine asked for on part of a reply. The same pass as any other, and the
        // same refusals: the only difference is what the model is given and where the
        // answer goes back.
        if (payload.type === 'refine_selection') {
            const picked = String(payload.picked == null ? '' : payload.picked);
            // Nothing picked is not a reason to rewrite the whole reply. Falling
            // through to an ordinary refine here would rewrite the whole reply on a
            // selection that had already been cleared.
            if (!picked.trim()) {
                replyTo(userId, {
                    type: 'refine_result',
                    requestId: payload.requestId,
                    chatId: payload.chatId,
                    messageId: payload.messageId,
                    ok: false,
                    why: 'nothing was selected, so nothing was sent',
                });
                return;
            }
            replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            // ahead, not before: before already names the original content in
            // apply_refine, and one field meaning two things across two messages is a
            // trap for whoever reads this next.
            const ordinal = ordinalOf(String(payload.ahead == null ? '' : payload.ahead), picked);
            const done = await refineMessage(payload.chatId, payload.messageId, userId, true, {
                text: picked,
                ordinal: ordinal,
            }, payload.instruction);
            replyTo(userId, {
                type: 'refine_result',
                requestId: payload.requestId,
                chatId: payload.chatId,
                messageId: payload.messageId,
                ok: done.ok,
                why: done.why,
                same: !!done.same,
                stood: !!done.stood,
                notes: done.notes || '',
                waiting: done.why === WHY_WAITING_YES,
            });
            return;
        }
        // Taking a selection out, with no model call. The panel sends what was
        // selected and the text in front of it, exactly as a refine of a selection
        // does, so the span is found the same way.
        if (payload.type === 'snip_selection') {
            const picked = String(payload.picked == null ? '' : payload.picked);
            if (!picked.trim()) {
                replyTo(userId, {
                    type: 'snip_result',
                    requestId: payload.requestId,
                    ok: false,
                    why: 'nothing was selected, so nothing was taken out',
                });
                return;
            }
            const done = await snipMessage(payload.chatId, payload.messageId, picked, String(payload.ahead == null ? '' : payload.ahead), userId);
            replyTo(userId, {
                type: 'snip_result',
                requestId: payload.requestId,
                chatId: payload.chatId,
                messageId: payload.messageId,
                ok: done.ok,
                why: done.why,
            });
            return;
        }
        if (payload.type === 'apply_refine') {
            try {
                const msgs = await spindle.chat.getMessages(payload.chatId);
                const m = Array.isArray(msgs)
                    ? msgs.find((x) => x && x.id === payload.messageId)
                    : null;
                if (!m) {
                    replyTo(userId, { type: 'refine_result', requestId: payload.requestId, ok: false, why: 'that message is gone' });
                    return;
                }
                // The text the rewrite was made from, as the panel had it, not
                // whatever the message holds now. saveRefined refuses a write onto a
                // message that moved, and handing it the current content as the
                // original asks it to compare a value against itself, which it always
                // passes: a reply swiped while the card sat waiting for a yes would
                // have had a rewrite of the swipe before it written over the new one.
                const from = typeof payload.before === 'string'
                    ? payload.before
                    : String(m.content == null ? '' : m.content);
                const wrote = heldWrites.get(key(payload.chatId, payload.messageId));
                heldWrites.delete(key(payload.chatId, payload.messageId));
                const done = await saveRefined(payload.chatId, m, from, String(payload.after || ''), userId, wrote ? wrote.kind : 'refine', undefined, wrote ? wrote.swapped : undefined, wrote ? wrote.counts : undefined);
                const held = heldPicks.get(key(payload.chatId, payload.messageId));
                heldPicks.delete(key(payload.chatId, payload.messageId));
                if (done.ok && held)
                    keepPicks(String(payload.chatId), userId, held);
                replyTo(userId, { type: 'refine_result', requestId: payload.requestId, ok: done.ok, why: done.why });
            }
            catch (e) {
                replyTo(userId, { type: 'refine_result', requestId: payload.requestId, ok: false, why: (e && e.message) || 'it could not be saved' });
            }
            return;
        }
        // Put a refined message back the way it was.
        // The page asks for its list when it starts, so a reload, or leaving the
        // app on a phone, does not lose what can still be put back. Only this
        // account's are sent.
        if (payload.type === 'list_undoable') {
            await readPutBack(userId);
            replyTo(userId, {
                type: 'undoable_list',
                requestId: payload.requestId,
                list: keepOriginal
                    ? keptFor(userId).map((v) => ({
                        chatId: v.chatId,
                        messageId: v.messageId,
                        before: v.text,
                        after: v.after,
                        at: v.at,
                        held: splitThinking(v.text).head,
                        what: v.what,
                    }))
                    : [],
            });
            return;
        }
        // Dismissed in the panel, so it does not come back on the next reload.
        //
        // Marked as dismissed first, so a read of the saved copy that has not
        // happened yet, or is still on its way, does not bring it back. After a
        // restart the dismiss can come before that read.
        if (payload.type === 'forget_undo') {
            const items = Array.isArray(payload.items) ? payload.items.slice(0, 200) : [];
            const gone = goneFor(userId);
            for (const one of items) {
                if (!one)
                    continue;
                const k = key(one.chatId, one.messageId);
                gone.add(k);
                const v = before.get(k);
                if (v && v.user === userKey(userId))
                    before.delete(k);
            }
            while (gone.size > 400)
                gone.delete(gone.values().next().value);
            // Answered once it is kept: on the account with Keep them through an
            // update on, in memory with it off. The panel sends it again until then,
            // so a write that failed, or a saved copy that could not be read, is
            // not answered.
            if (keepsFor(userId) && !(await savePutBack(userId, true)))
                return;
            if (typeof payload.saveId === 'string' && payload.saveId)
                replyTo(userId, { type: 'forget_done', saveId: payload.saveId });
            return;
        }
        if (payload.type === 'undo_refine') {
            const k = key(payload.chatId, payload.messageId);
            const found = before.get(k);
            // Only the account that refined it can put it back.
            const kept = found && found.user === userKey(userId) ? found : undefined;
            // Which message this is about, on every answer, the failures included.
            //
            // The panel keys what it can put back by chat and message, so an answer
            // carrying neither leaves its delete skipped: the reply really is
            // restored, and the panel goes on offering to restore it, the floating
            // button stays an undo button, and Put it back looks like a button that
            // does nothing.
            const about = { chatId: payload.chatId, messageId: payload.messageId };
            if (!kept) {
                // gone marks the answers the panel cannot act on again. There is no
                // second attempt at any of these, so the row offering one comes off
                // the tab rather than sitting there for the rest of the session.
                replyTo(userId, { type: 'undo_result', requestId: payload.requestId, ...about, ok: false, gone: true, why: 'nothing was kept for that message' });
                return;
            }
            // Whether the reply still holds the write is read from the mark of
            // it. After a restart the mark is gone, and the text the write left
            // answers instead. An older entry saved without it is let through.
            try {
                const msgs = await spindle.chat.getMessages(payload.chatId);
                const m = Array.isArray(msgs) ? msgs.find((x) => x && x.id === payload.messageId) : null;
                if (!m) {
                    dropKept(k, userId);
                    refined.delete(String(payload.messageId));
                    replyTo(userId, { type: 'undo_result', requestId: payload.requestId, ...about, ok: false, gone: true, why: 'that message is gone' });
                    return;
                }
                // Only over the refine itself. Between the refine and this button the
                // reply can be swiped, regenerated or edited, and all three leave the
                // message id alone. Writing the kept text in regardless would put a
                // rewrite of one swipe on top of a different swipe, and there is no way
                // back from that: the text this was holding is the only copy.
                const mark = refined.get(String(payload.messageId));
                const holds = String(m.content == null ? '' : m.content);
                if (mark != null ? markOf(holds) !== mark : (kept.after !== '' || kept.kind === 'swap') && holds !== kept.after) {
                    dropKept(k, userId);
                    refined.delete(String(payload.messageId));
                    replyTo(userId, {
                        type: 'undo_result',
                        requestId: payload.requestId,
                        ...about,
                        ok: false,
                        gone: true,
                        why: 'that message has changed since the refine, so it was left as it is',
                    });
                    return;
                }
                remember(ourWrites, k, kept.text, OURS_MAX);
                const patch = { content: kept.text };
                const swipes = Array.isArray(m.swipes) ? m.swipes.slice() : null;
                const idx = typeof m.swipe_id === 'number' ? m.swipe_id : 0;
                // The refine was added as a swipe of its own, so putting it back is
                // taking that swipe off again rather than writing the original over
                // it. A write would leave two swipes saying the same thing.
                //
                // Only when it is still the last one and still holds what the refine
                // wrote. Anything else means the reader has been swiping or regenerating
                // since, and cutting the end off a list somebody has been working in is
                // not an undo.
                const wroteAt = typeof kept.swipeAt === 'number' ? kept.swipeAt : -1;
                if (swipes &&
                    wroteAt >= 0 &&
                    wroteAt === swipes.length - 1 &&
                    markOf(swipes[wroteAt]) === refined.get(String(payload.messageId))) {
                    swipes.pop();
                    const back = Math.max(0, Math.min(swipes.length - 1, wroteAt - 1));
                    patch.swipes = swipes;
                    patch.swipe_id = back;
                    patch.content = String(swipes[back] == null ? kept.text : swipes[back]);
                }
                else if (swipes && idx >= 0 && idx < swipes.length) {
                    swipes[idx] = kept.text;
                    patch.swipes = swipes;
                    patch.swipe_id = idx;
                }
                tellLanding(userId, payload.chatId, m.id, m.content, patch.content);
                await spindle.chat.updateMessage(payload.chatId, m.id, patch);
                dropKept(k, userId);
                refined.delete(String(payload.messageId));
                replyTo(userId, { type: 'undo_result', requestId: payload.requestId, ...about, ok: true, text: kept.text });
            }
            catch (e) {
                replyTo(userId, { type: 'undo_result', requestId: payload.requestId, ...about, ok: false, why: 'Lumiverse could not save the message (' + ((e && e.message) || 'no reason given') + ')' });
            }
            return;
        }
        // One change of a refine put back, keeping the rest. The panel works out
        // the text from the before and after it shows: the refine with that one
        // change undone. It sends the after it worked from, so a card that is out
        // of date writes nothing.
        //
        // The kept text from before the refine stays as it was, so Put it back
        // still brings back the whole reply. What the refine left becomes the new
        // text, so the card, and the check that the message still holds the
        // refine, follow it.
        if (payload.type === 'undo_part') {
            const k = key(payload.chatId, payload.messageId);
            const found = before.get(k);
            const kept = found && found.user === userKey(userId) ? found : undefined;
            const about = { chatId: payload.chatId, messageId: payload.messageId };
            const answer = (ok, why, more = {}) => replyTo(userId, { type: 'undo_part_result', requestId: payload.requestId, ...about, ok: ok, why: why, ...more });
            if (!kept)
                return answer(false, 'nothing was kept for that message', { gone: true });
            const text = typeof payload.text === 'string' ? payload.text : '';
            if (!text.trim())
                return answer(false, 'there was no text to write');
            if (String(payload.expect == null ? '' : payload.expect) !== kept.after)
                return answer(false, 'the card was out of date, so nothing was changed. Open the tab again and press it once more');
            try {
                const msgs = await spindle.chat.getMessages(payload.chatId);
                const m = Array.isArray(msgs) ? msgs.find((x) => x && x.id === payload.messageId) : null;
                if (!m) {
                    dropKept(k, userId);
                    refined.delete(String(payload.messageId));
                    return answer(false, 'that message is gone', { gone: true });
                }
                // The same test Put it back makes: the message still holds what the
                // refine left. A reply swiped, regenerated or edited since is left as
                // it is.
                const holds = String(m.content == null ? '' : m.content);
                if (holds !== kept.after) {
                    dropKept(k, userId);
                    refined.delete(String(payload.messageId));
                    return answer(false, 'that message has changed since the refine, so it was left as it is', { gone: true });
                }
                remember(ourWrites, k, text, OURS_MAX);
                const patch = { content: text };
                const swipes = Array.isArray(m.swipes) ? m.swipes.slice() : null;
                const idx = typeof m.swipe_id === 'number' ? m.swipe_id : 0;
                if (swipes && idx >= 0 && idx < swipes.length) {
                    swipes[idx] = text;
                    patch.swipes = swipes;
                    patch.swipe_id = idx;
                }
                tellLanding(userId, payload.chatId, m.id, m.content, patch.content);
                await spindle.chat.updateMessage(payload.chatId, m.id, patch);
                kept.after = text;
                if (kept.kind !== 'swap' || refined.has(String(m.id)))
                    remember(refined, String(m.id), markOf(text), REFINED_MAX);
                if (keepPutBack)
                    savePutBack(userId);
                return answer(true, '', { after: text });
            }
            catch (e) {
                return answer(false, 'the change could not be put back: ' + ((e && e.message) || 'Lumiverse gave no reason'));
            }
        }
        // What the request actually looks like, without sending it anywhere. Built
        // by the same function a real refine uses, so it cannot drift into being a
        // pretty description of something else. No model is called and nothing is
        // written; this costs nothing but a chat read.
        if (payload.type === 'preview_prompt') {
            try {
                const stand = 'The message being refined would go here.';
                let text = stand;
                let scene = NO_SCENE;
                let real = false;
                let isUser = false;
                // The message previewed, for the thinking that goes with it.
                let previewMsg = null;
                // Why {{overused}} came out empty, when it did.
                let wornWhy = '';
                if (payload.chatId) {
                    let msgs = [];
                    try {
                        msgs = await spindle.chat.getMessages(payload.chatId);
                    }
                    catch (_) {
                        msgs = [];
                    }
                    if (Array.isArray(msgs) && msgs.length) {
                        // The message asked for, or the newest one there is, so a preview
                        // works on a chat the reader has only just opened.
                        const want = payload.messageId
                            ? msgs.find((x) => x && x.id === payload.messageId)
                            : null;
                        const m = want || msgs[msgs.length - 1];
                        if (m && m.content) {
                            text = String(m.content);
                            isUser = m.role === 'user';
                            real = true;
                            previewMsg = m;
                        }
                        const cardBy = cardReplyFor(msgs, m);
                        const card = await gatherCard(payload.chatId, userId, cardBy ? speakerOf(cardBy) : '', cardBy ? speakerIdOf(cardBy) : '');
                        const at = m ? msgs.findIndex((x) => x && x.id === m.id) : -1;
                        const youName = nameSpeakers
                            ? await gatherPersonaName(payload.chatId, card.id, userId)
                            : '';
                        const lore = await gatherLore(payload.chatId, userId);
                        scene = {
                            character: card.text,
                            context: at > 0 ? await gatherHistory(msgs, at, card.name, userId, youName) : '',
                            lore: lore,
                            memory: await gatherMemory(payload.chatId, userId),
                            // Worked out the way a refine works it out, from the replies
                            // before this one, so {{overused}} shows here what a refine of
                            // this reply would send. Empty while the setting is off.
                            worn: gatherWorn(msgs, at, card.name, card.text + '\n' + lore),
                            name: card.name,
                            chatId: payload.chatId,
                            characterId: card.id,
                        };
                        if (!scene.worn)
                            wornWhy = wornEmptyWhy(msgs, at);
                    }
                }
                // The same two steps a real refine takes before it builds anything, in
                // the same order, because this is the card that claims to show what
                // gets sent. Without them it showed the passage with its markup still
                // in it and its reasoning still on it, neither of which a model ever
                // sees, and {{protect_notes}} resolved to nothing and vanished: the one
                // macro that puts words in the prompt was the one the preview never
                // showed.
                const split = splitThinking(text);
                const armed = shieldReply(split.body);
                if (armed.text.search(TOKEN_ANY) >= 0)
                    scene = { ...scene, shieldNote: protectNote == null ? SHIELD_NOTE : protectNote };
                // The instruction in the panel's box, as the next refine by hand
                // would send it.
                const typed = instructionFrom(payload.instruction);
                if (typed)
                    scene = { ...scene, instruction: typed };
                // The reply's thinking, as a refine of it would send it.
                if (real && !isUser && previewMsg)
                    scene = {
                        ...scene,
                        replyThinking: (await fitThinking(replyThinkingOf(previewMsg, split.head), maxThinkingTokens, userId)).text,
                    };
                const blockParts = [];
                // With several passes, a refine sends each pass's own prompt and never
                // the one on the Prompt tab. The first pass is built here as it would
                // go out. The ones after it are handed the rewrite the one before wrote,
                // which does not exist until a refine runs, so they are named instead.
                const chain = chainFor(isUser);
                const allBlocks = [];
                if (chain)
                    for (const one of chain)
                        for (const b of one.blocks)
                            allBlocks.push(b);
                const messages = await buildPrompt(armed.text, isUser, scene, userId, blockParts, chain ? chain[0].blocks : undefined);
                const whichPrompt = isUser ? 'yours' : 'replies';
                // Counted here rather than in the panel, because the tokenizer lives on
                // this side and characters over four is the number this card exists to
                // stop somebody having to work out for themselves. A preview is a press
                // with a wait already attached, so the extra calls cost nothing anybody
                // notices.
                // Per block rather than per message, since blocks with the same role are
                // joined on the way out and counting the messages would report every
                // rule as one lump. The total is the sum of the parts, which is what a
                // breakdown that does not add up would otherwise cost somebody an
                // afternoon working out.
                const tokens = await countRequest(blockParts.map((b) => b.text), userId);
                // The passage on its own, so the panel can reckon what comes back
                // without having to guess which message holds it. Blocks are the
                // reader's to reorder, so "the last one" is not the passage in every
                // layout, and a cost worked out from a rule block would be wrong with
                // nothing on screen to say so.
                const passage = await countSaying(armed.text, userId);
                replyTo(userId, {
                    type: 'prompt_preview',
                    requestId: payload.requestId,
                    ok: true,
                    real: real,
                    which: whichPrompt,
                    messages: messages,
                    tokens: {
                        total: tokens.total,
                        counted: tokens.counted,
                        passage: passage.n,
                        parts: blockParts.map((b, i) => ({ name: b.name, tokens: tokens.per[i] || 0 })),
                    },
                    parameters: cleanSamplers(chain ? chain[0].model : null),
                    wrapOutput: wrapOutput,
                    connectionId: (chain && chain[0].model ? chain[0].model.connectionId : connectionId) || '',
                    reasoning: reasoningFor(chain ? chain[0].model : null),
                    // The model setup the first pass runs on, and its prices, so the
                    // panel prices this request at what that model charges.
                    setup: chain && chain[0].model ? chain[0].model.setup : '',
                    prices: chain && chain[0].model ? { in: chain[0].model.costIn, out: chain[0].model.costOut } : null,
                    // A preview never asks the second model, so a block holding
                    // {{checks_found}} comes out empty here and is left out, where a real
                    // refine it read would
                    // send it. Flagged so the panel can say so.
                    jevFoundLeftOut: !isUser && judgeMode === 'two' && wantsFound(false, chain ? allBlocks : undefined),
                    // A block holding {{overused}} that came out empty is left out too,
                    // and the panel says why, so a missing Worn Out block is explained.
                    wornLeftOut: wornWhy && promptWants(OVERUSED_MACRO, isUser, chain ? allBlocks : undefined) ? wornWhy : '',
                    passes: chain ? chain.map((one) => one.name) : [],
                });
            }
            catch (e) {
                replyTo(userId, {
                    type: 'prompt_preview',
                    requestId: payload.requestId,
                    ok: false,
                    why: (e && e.message) || 'the preview could not be built',
                });
            }
            return;
        }
        // Which build this half is on. Asked on every panel load rather than only
        // announced at startup: this module comes up once and stays up, so a panel
        // opened at any point after that missed the announcement.
        // The phrases the open chat has worn out, for the list on the Guardrails
        // tab. Counted across the whole chat the same way a refine counts them, so
        // the list shows what the next refine would send.
        if (payload.type === 'list_worn') {
            const rid = payload.requestId;
            const chatId = payload.chatId ? String(payload.chatId) : '';
            const answer = (list, why) => replyTo(userId, { type: 'worn_list', requestId: rid, chatId: chatId, list: list, why: why });
            if (!chatId)
                return answer([], 'No chat is open. Open a chat to see its phrases.');
            let msgs = [];
            try {
                msgs = await spindle.chat.getMessages(chatId);
            }
            catch (e) {
                return answer([], 'The chat could not be read: ' + ((e && e.message) || 'no reason given') + '. Try again in a moment.');
            }
            if (!Array.isArray(msgs) || !msgs.length)
                return answer([], 'This chat has no replies yet.');
            const last = msgs[msgs.length - 1];
            const cardBy = cardReplyFor(msgs, last);
            const card = await gatherCard(chatId, userId, cardBy ? speakerOf(cardBy) : '', cardBy ? speakerIdOf(cardBy) : '');
            const lore = await gatherLore(chatId, userId);
            const found = wornFound(msgs, -1, card.name, card.text + '\n' + lore, WORN_LISTED);
            if (found.length)
                return answer(found.map((f) => ({ phrase: f.phrase, forms: f.forms.slice(0, 4), replies: f.replies })), '');
            let replies = 0;
            for (let i = msgs.length - 1; i >= 0 && replies < wornBack; i--) {
                const m = msgs[i];
                if (m && m.role !== 'user' && !hiddenFromPrompt(m) && splitThinking(String(m.content == null ? '' : m.content)).body.trim())
                    replies++;
            }
            return answer([], replies < wornLeast
                ? 'This chat has ' + replies + (replies === 1 ? ' reply' : ' replies') + '. A phrase has to be in ' + wornLeast + ' replies to count.'
                : 'No phrase is in ' + wornLeast + ' of the last ' + replies + ' replies yet.');
        }
        // The server's branch, for the notice shown on a Lumiverse on main.
        if (payload.type === 'lumiverse_branch') {
            replyTo(userId, { type: 'lumiverse_branch', requestId: payload.requestId, branch: await lumiverseBranch() });
            return;
        }
        // The reader's Decision connections, for the panel's picker.
        if (payload.type === 'list_decision_connections') {
            const got = await decisionConnections(userId);
            replyTo(userId, { type: 'decision_connections', requestId: payload.requestId, list: got.list, state: got.state, why: got.why || '' });
            return;
        }
        // One small question with nothing from any chat in it, so a connection can
        // be checked before a reply depends on it.
        if (payload.type === 'jev_test') {
            // Plainly true, so a working model scores it near 100%.
            const check = 'The cat in `reply` knocks things off the table.';
            const got = await askJev(userId, { reply: 'The cat looked me right in the eye, then slowly pushed my coffee off the table. Then the spoon. Then my phone.' }, { cat: { type: NOUL, instructions: check } });
            const v = got.answers && got.answers.cat && got.answers.cat.noul;
            const scored = typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
            replyTo(userId, {
                type: 'jev_tested',
                requestId: payload.requestId,
                ok: !got.error && scored,
                why: got.error || (scored ? '' : who(got.model) + ' answered, but not with a usable score'),
                model: got.model || '',
                check: check,
                pct: scored ? Math.round(v * 100) : null,
                over: judgeOver,
                cost: got.cost || 0,
            });
            return;
        }
        // A panel back from the background, still showing a run. It is told
        // whether anything is still running for this account, and sent the
        // messages that ended a run lately, with when each was sent, so it can
        // take any it missed while the tab was asleep.
        if (payload.type === 'run_check') {
            const k = String(userId == null ? '' : userId);
            replyTo(userId, {
                type: 'run_check',
                requestId: payload.requestId,
                running: (runningBy.get(k) || 0) > 0,
                now: Date.now(),
                ended: (endedBy.get(k) || []).map((e) => ({ at: e.at, msg: e.msg })),
            });
            return;
        }
        if (payload.type === 'get_backend_version') {
            replyTo(userId, { type: 'backend_version', requestId: payload.requestId, version: VERSION });
            return;
        }
        // What the host is actually letting this extension do. Asked rather than
        // assumed: a permission can be granted or taken away while the extension is
        // running, and nothing restarts when it happens.
        if (payload.type === 'get_permissions') {
            let granted = [];
            try {
                if (spindle.permissions && typeof spindle.permissions.getGranted === 'function') {
                    const got = await spindle.permissions.getGranted();
                    if (Array.isArray(got))
                        granted = got.map((x) => String(x));
                }
                else if (spindle.permissions && typeof spindle.permissions.has === 'function') {
                    // A host with only the local cache. Less authoritative and still an
                    // answer.
                    granted = NEEDED.filter((n) => {
                        try {
                            return spindle.permissions.has(n);
                        }
                        catch (_) {
                            return false;
                        }
                    });
                }
            }
            catch (_) {
                // Could not ask. Answering with nothing would say every permission is
                // refused, which is a worse lie than saying it is not known.
                replyTo(userId, { type: 'permissions', requestId: payload.requestId, known: false, granted: [] });
                return;
            }
            replyTo(userId, {
                type: 'permissions',
                requestId: payload.requestId,
                known: true,
                granted: granted,
            });
            return;
        }
        // Which chat is open, asked rather than assumed. The panel cannot see this
        // for itself: it knows the last chat a reply arrived in, which is not the
        // same as the chat somebody is looking at now.
        if (payload.type === 'active_chat') {
            let chatId = payload.chatId || null;
            let resolved = false;
            let character = null;
            let hasCharacter = false;
            // Whether a chat actually came back. The panel reads an id out of the
            // address bar when a chat has just been made, since the server does not
            // call it the active one yet, and this is what tells that guess from a
            // real chat: an id that looks the part but names nothing is not a chat to
            // start refining into.
            let found = false;
            try {
                let chat = null;
                if (chatId && spindle.chats && typeof spindle.chats.get === 'function') {
                    chat = await spindle.chats.get(chatId, userId);
                    resolved = true;
                }
                else if (spindle.chats && typeof spindle.chats.getActive === 'function') {
                    chat = await spindle.chats.getActive(userId);
                    chatId = (chat && chat.id) || null;
                    resolved = true;
                }
                found = !!(chat && chat.id);
                const cardId = chat && chat.character_id;
                // Whether the chat has a card at all, which is a different question
                // from what it is called: the name needs the characters permission and
                // the lookup below comes back empty without it.
                const cards = chat && chat.metadata && chat.metadata.character_ids;
                hasCharacter = !!cardId || (Array.isArray(cards) && cards.length > 0);
                if (cardId && spindle.characters && typeof spindle.characters.get === 'function') {
                    const card = await spindle.characters.get(cardId, userId);
                    const name = card && card.name;
                    character = name ? String(name) : null;
                }
            }
            catch (_) {
                // No chats or characters permission. Answer with what is known, so the
                // panel can tell "nobody is in a chat" from "I was not allowed to look".
            }
            replyTo(userId, {
                type: 'active_chat',
                requestId: payload.requestId,
                chatId: chatId,
                character: character,
                hasCharacter: hasCharacter,
                resolved: resolved,
                found: found,
            });
            return;
        }
        // Refine a draft: text the panel holds rather than a saved message. The
        // answer goes back to the panel and nowhere near the chat.
        if (payload.type === 'try_refine') {
            replyTo(userId, { type: 'refine_ack', requestId: payload.requestId });
            const text = String(payload.text || '');
            if (!text.trim()) {
                replyTo(userId, { type: 'try_result', requestId: payload.requestId, ok: false, why: 'there is no text to refine' });
                return;
            }
            // A draft belongs to no saved message, so there is no card and no history
            // to send with it. The prompt for your own writing is the one that
            // applies: a draft is your hand, not the story's voice.
            //
            // One ask, and no retry loop around it, but the run still has to be
            // opened or nothing counts what this one costs.
            startUsed(userId);
            // The reader's instruction for this refine, the same as for a message.
            const asked = instructionFrom(payload.instruction);
            if (asked && !promptWants(INSTRUCTION_MACRO, true)) {
                replyTo(userId, { type: 'try_result', requestId: payload.requestId, ok: false, why: whyNoInstructionBlock(true) });
                return;
            }
            if (asked)
                tell(userId, { type: 'instruction_sent', chars: asked.length });
            const answer = await askModel(text, true, asked ? { ...NO_SCENE, instruction: asked } : NO_SCENE, userId);
            if (answer.error) {
                replyTo(userId, { type: 'try_result', requestId: payload.requestId, ok: false, why: answer.error });
                return;
            }
            const verdict = judge(answer.content, text);
            tellEdits(userId, verdict);
            replyTo(userId, {
                type: 'try_result',
                requestId: payload.requestId,
                ok: verdict.ok,
                why: verdict.why,
                same: !!verdict.same,
                notes: verdict.notes || '',
                after: verdict.ok ? verdict.text : String(answer.content || ''),
            });
            return;
        }
        // The connections the reader can pick between, so the panel offers real
        // names rather than asking somebody to paste an id.
        if (payload.type === 'list_connections') {
            let list = [];
            try {
                const got = await spindle.connections.list(userId);
                if (Array.isArray(got))
                    list = got.map((c) => ({
                        id: String(c && c.id),
                        name: String((c && c.name) || ''),
                        provider: String((c && c.provider) || ''),
                        model: String((c && c.model) || ''),
                        isDefault: !!(c && c.is_default),
                    }));
            }
            catch (_) { /* no permission, or none set up: the panel says so */ }
            replyTo(userId, { type: 'connections', requestId: payload.requestId, list: list });
            return;
        }
    }
    catch (e) {
        const why = (e && e.message) || String(e);
        say('warn', 'a message from the panel could not be handled: ' + why);
        // The panel is waiting. Hiding this in a log line left it spinning
        // with no way to know the answer was never coming, so whatever it asked
        // for is answered with the failure.
        try {
            const kind = payload && payload.type === 'try_refine'
                ? 'try_result'
                : payload && payload.type === 'preview_prompt'
                    ? 'prompt_preview'
                    : payload && payload.type === 'undo_refine'
                        ? 'undo_result'
                        : payload && payload.type === 'undo_part'
                            ? 'undo_part_result'
                            : payload && payload.type === 'active_chat'
                                ? 'active_chat'
                                : payload && payload.type === 'refine_all'
                                    ? 'refine_all_done'
                                    : 'refine_result';
            // A sweep that died has to leave the panel's counter behind it, or the
            // card sits there saying "reply 4 of 30" for the rest of the session.
            if (kind === 'refine_all_done')
                stopAll.delete(String(userId == null ? '' : userId));
            replyTo(userId, {
                type: kind,
                requestId: payload && payload.requestId,
                ok: false,
                saved: 0,
                skipped: 0,
                stopped: false,
                why: 'something went wrong inside the extension: ' + why,
            });
        }
        catch (_) { }
    }
}
// Said once this module is listening. A panel has no way to know the backend
// was not up yet, or has restarted since and forgotten everything it was told.
// Hearing this, it says it all again.
// A grant given or taken away while the extension is running changes what the
// panel should be saying, and nothing restarts when it happens.
try {
    if (spindle.permissions && typeof spindle.permissions.onChanged === 'function') {
        spindle.permissions.onChanged(() => {
            tryRegisterInterceptor();
            try {
                spindle.sendToFrontend({ type: 'permissions_changed' });
            }
            catch (_) { }
        });
    }
}
catch (_) { }
tryRegisterInterceptor();
try {
    spindle.sendToFrontend({ type: 'backend_ready' });
}
catch (_) { }
// Sent unprompted as well as on request, so a panel that was already open when
// this module restarted hears about a build change without asking again.
try {
    spindle.sendToFrontend({ type: 'backend_version', version: VERSION });
}
catch (_) { }
try {
    spindle.log.info('Auto Refine ' + VERSION + ' backend loaded.');
}
catch (_) { }
// NAME_POOL START
// The names Fresh names picks from, by naming tradition. Written by
// scripts/names.ts from Wikidata, which is CC0: the given names and family
// names of the people who hold a citizenship in each tradition's countries,
// most held first, and the names of small places there. f and m are first
// names mostly held by women and by men, u ones held by both. ff holds the
// family names, and where a tradition writes them one way for women and
// another for men, ff holds the forms for women and fm those for men. Each
// list is one string, with | between the names.
const NAME_POOL = {
    english: {
        f: 'Mary|Elizabeth|Margaret|Sarah|Anne|Susan|Jane|Ann|Helen|Barbara|Louise|Anna|Catherine|Marie|Alice|Laura|Ruth|Emily|Patricia|Nancy|Karen|Frances|Linda|Emma|Dorothy|Jessica|Rachel|Caroline|Rebecca|Kate|Julie|Joan|Amy|Michelle|Katherine|Carol|Christine|Maria|Ellen|Lucy|Janet|Charlotte|Kathleen|Judith|Nicole|Amanda|Grace|Stephanie|Martha|Victoria|Claire|Rose|Diane|Lauren|Hannah|Heather|Florence|Angela|Edith|Annie|Deborah|Alison|Sara|Sally|Sophie|Alexandra|Eleanor|Betty|Wendy|Sandra|Melissa|Virginia|Katie|Diana|Natalie|Danielle|Sue|Pamela|Kathryn|Sharon|Carolyn|Andrea|Evelyn|Megan|Jill|Cynthia|Samantha|Harriet|Olivia|Jacqueline|Jenny|Joyce|Irene|Christina|Elaine|Donna|Denise|Josephine|Marjorie|Ethel|Judy|May|Shirley|Erin|Beth|Joanne|Eva|Clara|Esther|Eileen|Valerie|Nina|Fiona|Sheila|Agnes|Marilyn|Sylvia|Pauline|Gertrude|Ella|Joanna|Phyllis|Brenda|Rosemary|Paula|Doris|Clare|Lillian|Liz|Audrey|Beatrice|Joy|Isabelle|Vanessa|Molly|Isabel|Jeanne|Eliza|Kathy|Jessie|Melanie|Anita|Janice|June|Constance|Mabel|Lois|Maureen|Monica|Gail|Peggy|Cheryl|Yvonne|Katharine|Gloria|Holly|Naomi|Dawn|Kimberly|Elisabeth|Allison|Mildred|Kay|Ida|Miriam|Teresa|Sophia|Georgia|Maggie|Tina|Louisa|Leah|Carrie|Lydia|Gillian|Cathy|Lorraine|Natasha|Rita|Madeleine|Monique|Gladys|Lily|Erica|Jo|Debbie|Amber|Tara|Cindy|Edna|Bonnie|Carole|Brooke|Claudia|Isabella|Lynne|Chloe|Annette|Beverly|Amelia|Abigail|Marguerite|Debra|Courtney|Alicia|Zoe|Lori|Heidi|Theresa|Nicola|Gabrielle|Brittany|Lesley|Gina|Violet|Winifred|Carmen|Elsie|Muriel|Vera',
        m: 'John|William|James|David|Robert|George|Charles|Michael|Thomas|Richard|Paul|Joseph|Peter|Henry|Edward|Frank|Mark|Andrew|Arthur|Daniel|Jack|Mike|Bill|Tom|Chris|Stephen|Harry|Jim|Joe|Brian|Anthony|Samuel|Walter|Christopher|Frederick|Alexander|Steve|Francis|Alan|Bob|Albert|Donald|Kevin|Scott|Patrick|Martin|Matthew|Ian|Alfred|Philip|Jonathan|Louis|Fred|Gary|Benjamin|Tony|Adam|Dave|Kenneth|Alex|Roger|Bruce|Ben|Jason|Matt|Tim|Keith|Herbert|Simon|Don|Jeff|Gordon|Dan|Ryan|Nicholas|Ernest|Hugh|Howard|Sam|Douglas|Ralph|Ray|Raymond|Ronald|Nick|Larry|Norman|Ken|Roy|Edwin|Ron|Lawrence|Bernard|Oliver|Timothy|Greg|Andy|Billy|Colin|Dennis|Ed|Craig|Aaron|Neil|Jimmy|Jacob|Charlie|Eugene|Lewis|Victor|Gerald|Leonard|Jerry|Sean|Stuart|Barry|Justin|Jon|Maurice|Wayne|Jay|Nathan|Jeremy|Phil|Russell|Josh|Graham|Jeffrey|Guy|Allan|Max|Doug|Marc|Dick|Bobby|Geoffrey|Rob|Jordan|Derek|Joshua|Allen|Johnny|Theodore|Pierre|Tommy|Ted|Rick|Malcolm|Danny|Vincent|Luke|Warren|Clarence|Jesse|Eddie|Ross|Gregory|Joel|Claude|Dean|Brandon|Earl|Al|Leo|Isaac|Kyle|Julian|Edmund|Marcus|Edgar|Adrian|Will|Brad|Bryan|Trevor|Todd|Glenn|Jake|Karl|Reginald|Willie|Lloyd|Tyler|Leon|Cameron|Harvey|Dale|Oscar|Pete|Randy|Sidney|Grant|Horace|Gene|Arnold|Gilbert|Cecil|Nigel|Michel|Austin|Herman|Percy|André|Denis|Chuck|Phillip|Darren|Duncan|Jacques|Nathaniel|Brett|Jerome|Murray|Owen|Clifford|Shane|Evan|Rodney|Curtis|Milton',
        u: 'Jean|Kelly|Ashley|Taylor|Jan|Morgan|Jackie|Laurie|Dana|Lindsay|Tracy|Alexis|Sandy|Dominique|Vivian|Leigh|Jocelyn|Kendall|Jess|Ally|Bailey|Kit|Kym|Jude|Sacha|Carey|Huia|Lyndsay',
        ff: 'Smith|Jones|Brown|Williams|Johnson|Wilson|Taylor|Miller|Davis|Anderson|White|Moore|Thompson|Martin|Young|Scott|Jackson|Robinson|Harris|Walker|Clark|Lewis|Campbell|Wright|Allen|Hall|Evans|Baker|Adams|Roberts|Green|King|Hill|Mitchell|Stewart|Wood|Bell|Lee|Edwards|Davies|Turner|Parker|Morgan|Murphy|Cooper|Kelly|James|Watson|Carter|Phillips|Collins|Ward|Morris|Bennett|Ross|Murray|Hughes|Hamilton|Nelson|Russell|Richardson|Clarke|Gray|Howard|Graham|Gordon|Cook|Rogers|Marshall|Robertson|Bailey|Foster|Kennedy|Harrison|Shaw|Alexander|Cox|Price|Grant|Fisher|Barnes|Armstrong|Ford|Sullivan|Stone|Brooks|Reid|Palmer|Gibson|Hunter|Mason|Ryan|Cohen|Johnston|Reed|Simpson|Rose|Stevens|Perry|Holmes|Ellis|Black|Wallace|Richards|Crawford|Porter|Powell|Hart|Cole|Coleman|Andrews|Wells|Reynolds|West|Harvey|Morrison|Knight|Burns|Mills|Patterson|Freeman|Ferguson|Jordan|Lawrence|Hayes|Walsh|Spencer|Chapman|Cameron|Elliott|Gardner|Dixon|Webb|Peterson|Warren|Day|Burke|Davidson|Matthews|Woods|Carr|Douglas|Bradley|Henry|Lane|Duncan|Boyd|Thomson|Dunn|Curtis|Fraser|Newman|Harper|Long|Gilbert|Rice|Fletcher|Berry|Tucker|Cunningham|Greene|Austin|Griffin|Pearson|Peters|Carroll|Lloyd|Mann|Sanders|Wheeler|Barrett|Oliver|Bishop|Kerr|Barker|Hudson|Lynch|Arnold|Jacobs|Page|Dean|Myers|Williamson|Dawson|George|Holland|Burton|Stevenson|Pratt|Webster|Craig|Fuller|Bryant|Riley|Payne|Montgomery|Stephens|Baldwin|Steele|Bates|Little|Morton|Carpenter|Perkins|Hopkins|Tremblay|Hawkins|Abbott|Lawson|Washington|Wilkinson|Gill|Parsons|Barber|Blake|Hoffman|Meyer|Bruce|Lambert|Blair',
        fm: '',
        places: 'West Layton|Darkley|Haliburton|Ilford|Great Alne|Inverness|Morrisburg|Wilde Lake|Morrinsville|Waipawa|Kandos|Lancaster|Juniper Green|Marshall Township|Chilton Foliat|Chillingollah|Grimley|Mission Beach|Gilgai|Upham|Coolup|Saxthorpe|Stoke St Mary|Hopetoun|Winnaleah|Nukunonu Village|Preston Township|Gillam|Tolga|Upper Stondon|Kankool|Hutton|East Leake|Barkly|Latheron|Washago|Koorlong|East Union|Eamont Bridge|Kingoonya|Douglas Park|Sandford|Weem|Apulia Station|Great Bridgeford|Beckford|Hatton Vale|Hyden|Scotforth|Rediviva|Point Coupee|Breadalbane|Skilgate|Binham|Wickepin|Dalmore|Woodbridge|Mountnorris|Mowrey Beach|Thakeham|Price|Bramston Beach|South Barrow|Surat|Coalwood|Marcoola|Arborfield|Salt Springville|Chatton|Moorends|Kurnwill|Kalbar|Waterport|Freeport|Tupton|Chittering|Aldersyde|Turua|Mabou|Gilroyd|Lindale|Sparrow Bush|Kylerhea|Darton|Ballyrashane|Armadale|Ballygawley|Northchapel|Bilbul|Echunga|Watchem|Black Lake|St Combs|Eldon Lane|Lajamanu|Tail Creek Town|Bredbo|Turners Puddle|Bankfoot|Farm Point|Marston|Gauldry|Shouldham Thorpe|Drumbo|Foxhow|Whaley|Luffincott|Keith|Babakin|Sheffield|Twigworth|New Denver|Ridge|Dodworth|Mangalore|Lackenby|Blue Jay|Pingelly|Saint Sebald|Kununoppin|Charmwood|Kaladar|Inkerman|Archdeacon Newton|Hadspen|Tockwith|Vailoatai|Ungarra|Taralga|Blue Rocks|Almondbank|Morse|Drumbeg|Margaretsville|Carloway|Little Chicago|Day Dawn|Ancaster|Darfield|Kirk Smeaton|Canora|West Gilgo Beach|Bridgewater|Grande-Entrée|Curran|Jindera|Witton Gilbert|Wakaw|Apuldram|Gadsby|Battle Harbour|Hinchwick|Chyandour|West Tisted|Buckleboo|Newland|Harts Range|Jindalee|Leighton Bromswold|Sandhaven|Guyenne|Dumbleyung|Fyansford|Helidon|Haddon|Bruce|Saint-Alphonse|Glossop|Walpi|Haden|Sedgeberrow|Waterside|Wallan|Boomi|Sharps Corner|Gaddesby|Huby|Husbands Bosworth|Funtington|Warden Law|Hillwood|Stonehaugh|Stanhope|Nipton|Stapleton|Bloomfield|Batheaston|Labelle|Kempton|Coweta|Boggabilla|Anderson|Edgeroi|Port Dover|Calen|Afao|Cudgewa|Saltcoats|Pontrilas|Rosetown|Carnalbanagh|Hungerford|Havre-Aubert|Timber Creek|Brome|Byfield|Thompson|Coupland|Bickenhill|Washington Township|Cheviot|Pilot Mound|Hamilton|Whistley Green|Unison|Uren|Burgois|Bute|Cullulleraine|Great Western',
    },
    irish: {
        f: 'Mary|Sarah|Niamh|Catherine|Anne|Margaret|Emma|Elizabeth|Ann|Patricia|Fiona|Kathleen|Claire|Jane|Aoife|Eileen|Ciara|Orla|Laura|Louise|Maria|Michelle|Aisling|Máire|Áine|Alice|Sinéad|Rachel|Caroline|Anna|Deirdre|Maeve|Katie|Ruth|Susan|Karen|Kate|Lucy|Barbara|Maureen|Geraldine|Rebecca|Nora|Sinead|Siobhán|Marie|Elaine|Linda|Amy|Frances|Emily|Helen|Olivia|Joan|Eimear|Grace|Kelly|Denise|Emer|Hannah|Nicola|Bernadette|Alison|Mairéad|Róisín|Cathy|Lorraine|Sophie|Katherine|Angela|Clare|Maura|Megan|Rose|Sharon|Amanda|Joanne|Dorothy|Una|Jessica|Gemma|Mairead|Pauline|Eleanor|Gráinne|Bridget|Nuala|Lynn|Sheila|Jenny|Teresa|Josephine|Sara|Yvonne|Ellen|Charlotte|Miriam|Paula|Lauren|Brigid|Gillian|Christine|Molly|Eva|Siobhan|Sandra|Shauna|Julie|Leah|Erin|Edel|Eithne|Aideen|Annie|Sorcha|Caoimhe|Bríd|Fionnuala|Tara|Shannon|Máirín|Victoria|Ailbhe|Eve|Caitriona|Lily|Diana|Kathy|Chloe|Harriet|Evelyn|Heather|Monica|Lorna|Neasa|Erica|Marian|Maud|Saoirse|Brenda|Samantha|Kim|Edith|Ethel|Anita|Caitríona|Cora|Rita|Liz|Naomi|Ella|Janet|Helena|Norah|Pamela|Lydia|Aileen|Nicole|Therese|Veronica|Jean|Violet|Kitty|Phoebe|Carmel|Celine|Danielle|Breda|Joanna|Doireann|Marguerite|Leanne|May|Isabella|Melanie|Majella|Martha|Stephanie|Kathryn|Philomena|Valerie|Christina|Úna|Carol|Ailish|Siofra|Síle|Audrey|Peggy|Moira|Mona|Imelda|Andrea|Caitlín|Lesley|Clara|Ada|Rosie|Celia|Clíodhna|Colette|Cáit|Hilda|Dearbhla|Bláthnaid|Nessa|Dolores|Norma|Muireann|Nina|Theresa|Alexandra|Amelia|Hazel|Holly|Maude|Michaela|Rosaleen|Rosemary|Sylvia',
        m: 'John|Michael|James|Patrick|Thomas|David|William|Seán|Paul|Brian|Peter|Joseph|Tom|Kevin|Stephen|Mark|Liam|Richard|Martin|Paddy|Robert|Brendan|Sean|Joe|Pat|George|Alan|Conor|Frank|Mick|Niall|Edward|Noel|Charles|Jack|Denis|Tony|Shane|Jim|Daniel|Séamus|Francis|Anthony|Tommy|Henry|Colm|Barry|Jimmy|Donal|Eoin|Declan|Johnny|Andrew|Dermot|Ian|Gerard|Philip|Pádraig|Hugh|Billy|Gerry|Kieran|Maurice|Eamonn|Arthur|Colin|Cathal|Ronan|Ciarán|Gary|Derek|Willie|Aidan|Keith|Mike|Eddie|Rory|Vincent|Darren|Harry|Jonathan|Christopher|Matthew|Damien|Seamus|Simon|Ryan|Desmond|Dave|Ger|Christy|Frederick|Ray|Oliver|Diarmuid|Neil|Dan|Gavin|Eugene|Timothy|Bernard|Tim|Gerald|Jason|Chris|Richie|Graham|Tomás|Leo|Tadhg|Cormac|Edmund|Owen|Nicholas|Danny|Bill|Darragh|Matt|Charlie|Adrian|Eamon|Aaron|Robbie|Adam|Jamie|Larry|Bryan|Peadar|Cian|Ben|Walter|Trevor|Samuel|Andy|Luke|Mícheál|Sam|Fergal|Micheál|Louis|Steve|Lee|Des|Fergus|Bobby|Éamonn|Roger|Enda|Karl|Gareth|Eoghan|Cornelius|Raymond|Austin|Terence|Con|Paudie|Mickey|Phil|Joshua|Jerry|Killian|Greg|Gabriel|Laurence|Cecil|Ronnie|Kenneth|Ned|Máirtín|Alexander|Ross|Roy|Dominic|Ken|Ciaran|Justin|Albert|Gearóid|Alfred|Bob|Ed|Fintan|Rob|Stuart|Marcus|Robin|Don|Nick|Dean|Ollie|Jordan|Scott|Cillian|Dick|Padraic|Fred|Gordon|Emmet|Norman|Éamon|Ernest|Nigel|Dylan|Patsy|Victor|Oisin|Nathan|Josh|Douglas|Nicky|Benjamin|Geoffrey|Shaun|Timmy|Dennis|Jake|Cyril|Ruairí|Glenn',
        u: 'Jackie|Bernie|Florence|Josie',
        ff: 'Murphy|Ryan|Kelly|Byrne|Walsh|Lynch|Burke|Kennedy|Brennan|Doyle|Murray|Connolly|Fitzgerald|Moore|Quinn|Collins|Brady|Power|Barry|Farrell|Smith|Flynn|Gallagher|Clarke|Carroll|Kavanagh|Browne|Keane|Whelan|Nolan|Boyle|Smyth|Hayes|Hughes|Crowley|Maher|Hogan|Foley|Martin|Kenny|Moran|Duffy|Campbell|Delaney|Barrett|Maguire|Fitzpatrick|Cronin|Joyce|King|Doherty|Lawlor|Cummins|Mitchell|Buckley|Sheridan|Finn|Higgins|Griffin|White|Cunningham|Coughlan|Dillon|Kearney|Sheehan|Reynolds|Donnelly|Allen|Cahill|Keogh|Phelan|Guinness|Reilly|Hamilton|Lyons|Gleeson|Carey|Williams|Flanagan|Curran|Taylor|Robinson|Cooney|Dowling|Johnston|Horgan|Mooney|Wilson|Molloy|Cullen|Clancy|Larkin|Lee|Brown|Duggan|Ward|Dolan|Jones|Woods|Mulcahy|Bennett|Clifford|Reid|Malone|Coleman|Moloney|Walker|Costello|Carr|Cassidy|Treacy|Hickey|Magee|Prendergast|Coffey|Flood|Scott|Madden|Purcell|Breen|Conway|Conroy|Burns|Morrissey|Gray|Cusack|Turner|Kiely|Cleary|Mullen|Quigley|Anderson|Wall|Leahy|Breathnach|Dwyer|Jackson|Davis|Galvin|Greene|Dooley|Heffernan|Bourke|Russell|Graham|Downey|Feeney|Corrigan|Hall|Johnson|Harrison|Redmond|Bergin|Farrelly|Furlong|Young|Forde|Keating|Harris|Fogarty|Nash|Harrington|Bell|Cotter|Henry|Richardson|Regan|Bradley|Thompson|Behan|Mannion|Mahon|Horan|Morris|Harte|Doran|Spillane|Fallon|Perry|Long|Coyle|Sherlock|Twomey|Meehan|Ahern|Devlin|Grant|Stewart|Moynihan|Lambert|Lenihan|Rice|Andrews|Stokes|Wallace|Corcoran|Sullivan|Hurley|Kearns|Tierney|Kelleher|Keenan|Fahey|Sinnott|Patterson|Cox|Cooke|Ronan|Kiernan|Sheehy|Conlon|Noonan|Kinsella|Evans|Fagan|Barron|Lane|Kehoe|Scully|Fanning',
        fm: '',
        places: 'Castletown-Kinneigh|Caragh|Duagh|Dunderry|Mogeely|Drummin|Monard|Kilmuckridge|Croghan|Brosna|Annestown|Glebe|Blackwater|Ballyglass|Ballylinan|Allen|Fahy|Barntown|Beaufort|Ballysadare|Toorlestraun|Birdhill|Delgany|Mucklagh|Gleneely|Baltray|Ballyragget|Ruan|Bweeng|Shrove|Cheekpoint|Culdaff|Ballylanders|Clonmore|Ballaghnatrillick|Tully|Rahan|Nurney|Kilconly|Ballinameen|Ballygawley|Ballyhooly|Feakle|Vicarstown|Cloontuskert|Kilfinane|Freemount|Whitechurch|Clonony|Gorteen|Ardowen|Coonagh|Kilmurry|Liscarroll|Inch|Drommahane|Curraghboy|Cranny|Turlough|Stillorgan|Tynagh|Malin Beg|Johnstown Bridge|Cleggan|Tallow|Knightstown|An Caiseal|Attymass|Annyalla|Gowran|Ballyhahill|Dooega|Kinnitty|The Swan|Ballinderreen|Ballinaclash|Aughnacliffe|Claddaghduff|Glandore|Clarecastle|Achonry|Aughagower|Drumkeeran|Terryglass|Rear Cross|Pollagh|Cloughduv|Naul|Kilskeer|Holycross|Killinierin|Pollatomish|Kilkea|Knockaderry|Rathdowney|Crumlin|Killeigh|Bun an Churraigh|Kildrum|Noughaval|Bullaun|Drumkeen|Drimoleague|Ballyconneely|Oram|Mountbolus|Lauragh|Bunnanadden|Cionn Caslach|Crossdoney|Ballintogher|Castlemagner|Ballinabrackey|Kilteely-Dromkeen|Castlebellingham|Gortnahoe|Saleen|Ballyclogh|Ballycannan|Ballynacarrow|Farran|Mountrath|The Ballagh|Carrignavar|Ballincar|Crookhaven|Beltra|Ballinafad|Rathwire|Ballynoe|Scartaglin|Carrigkerry|Kildangan|Coole|The Rower|Crinkill|Aclare|Fivemilebourne|Stradbally|Mountshannon|Newtowngore|Belcarra|Collon|An Fhairche|Tagoat|Tulla|Ahascragh|Mungret|Castlemaine|Golden|Baile Mhic Íre|Cutbush|Carney|Dunsany|Knocknagoshel|Ballyboy|Clongeen|Eyeries|Schull|Clogher|Robertstown|Ballyknockan|Ballykeeran|Tooraneena|Knockvicar|Glinsk|Kilmoyley|Ballygarvan|Irishtown|Crookstown|Tuamgraney|Grange|Lixnaw|Hackballscross|Rosscahill|Ballacolla|Cranford|Killimer|New Twopothouse|Drumreagh|Bridebridge|Dromcolliher|Knocklong|Lacken|Tulsk|Ladysbridge|Bansha|Cloonboo|Ballydesmond|Firies|Dooagh|Cnoc Na Muirleog|Portroe|Kilmyshall|Ballycotton|Knocknagree|Narraghmore|Kilmead|Cappawhite|Ballymacsherron|Kilrossanty|Tubberclair|Owenbeg|Piercetown|Rhode|Fennagh|Kilberry|Bruree|Newtown Cunningham|Blackrock|Ballybrophy|Farranfore|Fedamore|Bearanach Thiar|Killamery|Rathtoe|Cloonacool|Aghadoon|Killurin|Killumney',
    },
    french: {
        f: 'Anne|Catherine|Françoise|Isabelle|Sophie|Sylvie|Nathalie|Jeanne|Hélène|Christine|Louise|Martine|Claire|Valérie|Jacqueline|Marguerite|Caroline|Monique|Florence|Nicole|Brigitte|Cécile|Madeleine|Véronique|Julie|Laurence|Céline|Geneviève|Anne-Marie|Annie|Charlotte|Chantal|Élisabeth|Michèle|Virginie|Stéphanie|Alice|Agnès|Pauline|Delphine|Patricia|Pascale|Corinne|Christiane|Mathilde|Marion|Laure|Lucie|Emmanuelle|Yvonne|Juliette|Colette|Thérèse|Karine|Simone|Émilie|Sarah|Germaine|Fabienne|Christelle|Denise|Aurélie|Mireille|Henriette|Nadine|Claudine|Carole|Anna|Amélie|Audrey|Danielle|Elisabeth|Odile|Marcelle|Andrée|Fanny|Marie-Louise|Marie-Thérèse|Gabrielle|Alexandra|Maria|Laura|Bernadette|Myriam|Joëlle|Séverine|Muriel|Sabine|Aline|Annick|Antoinette|Marine|Eugénie|Mélanie|Marie-Hélène|Marianne|Maryse|Magali|Danièle|Frédérique|Élodie|Marie-Claude|Francine|Sandra|Odette|Michelle|Évelyne|Marthe|Jocelyne|Anaïs|Lucienne|Léa|Blanche|Marie-France|Bénédicte|Sonia|Manon|Estelle|Emma|Joséphine|Chloé|Aurore|Paulette|Evelyne|Clémence|Vanessa|Adèle|Nadia|Gaëlle|Emilie|Rose|Anne-Sophie|Clara|Marie-Pierre|Ghislaine|Élise|Elsa|Josette|Yvette|Gisèle|Janine|Aude|Marie-Laure|Nelly|Valentine|Maud|Lise|Liliane|Amandine|Justine|Éliane|Angélique|Veronique|Paule|Rachel|Laetitia|Arlette|Marie-Claire|Josiane|Irène|Lydie|Viviane|Barbara|Adeline|Valerie|Berthe|Georgette|Sabrina|Coralie|Pierrette|Solange|Géraldine|Marie-Anne|Eva|Raymonde|Régine|Micheline|Helene|Clémentine|Diane|Agathe|Constance|France|Clotilde|Laëtitia|Marina|Esther|Judith|Nadège|Carine|Alix|Léonie|Huguette|Lucile|Édith|Armelle|Annette|Agnes|Marie-Jeanne|Jessica|Ariane|Jane|Noémie|Sylviane|Blandine|Stephanie|Olivia|Beatrice|Ginette|Morgane|Augustine|Marie-José|Éléonore|Nina|Adrienne|Jeannine|Inès|Elisa|Anne-Laure|Natacha',
        m: 'Jean|Pierre|Louis|François|Charles|Jacques|Michel|Henri|Philippe|Paul|Joseph|André|Georges|Claude|Alain|Bernard|Antoine|René|Nicolas|Maurice|Jean-Pierre|Robert|Olivier|Laurent|Patrick|Daniel|Émile|Alexandre|Jean-Baptiste|Gérard|Jules|Frédéric|Marcel|Christophe|Eugène|Marc|Thierry|Albert|Guillaume|Jean-Claude|Pascal|Roger|Yves|Léon|Auguste|Jean-François|Guy|Stéphane|Julien|Vincent|Jean-Louis|Gilles|Bruno|Didier|Victor|Raymond|Jean-Marie|Édouard|Étienne|David|Emmanuel|Gabriel|Serge|Alfred|Lucien|Jean-Paul|Sébastien|Denis|Francis|Éric|Hervé|Xavier|Jean-Luc|Jérôme|Thomas|Ernest|Jean-Michel|Gaston|Benoît|Edmond|Félix|Jean-Marc|Jean-Jacques|Armand|Patrice|Alphonse|Gustave|Fernand|Gilbert|Arnaud|Adrien|Franck|Henry|Bertrand|Adolphe|Sylvain|Mathieu|Roland|Alexis|Fabrice|Benjamin|Romain|Hubert|Richard|Augustin|Maxime|Simon|Arthur|Luc|Hippolyte|Clément|Lionel|Joël|Fabien|Jean-Yves|Ludovic|Raoul|Raphaël|Jean-Philippe|Ferdinand|Cédric|Damien|Yann|Marius|Théodore|Loïc|Anthony|Martin|Régis|William|Baptiste|Yannick|Samuel|Rémi|Max|Amédée|Achille|Aimé|Matthieu|Hugues|Rémy|Cyril|Florent|Mohamed|Jean-Charles|Jacky|Élie|Grégory|Florian|Edouard|Etienne|Aurélien|José|Léopold|Renaud|Hugo|Mickaël|Jonathan|Joel|Théophile|Abel|Germain|Prosper|Quentin|Gaspard|Valentin|Emile|Constant|Désiré|Stanislas|Martial|Lucas|Grégoire|Honoré|Manuel|Octave|Yvon|Jean-Noël|César|Michaël|John|Antonin|Thibault|Cyrille|Karim|Gerard|Rodolphe|Léo|Tony|Yvan|Boris|Kevin|Joachim|Théo|Gaël|Isidore|Frederic|Gérald|Norbert|Justin|Pierre-Yves|Hyacinthe|Michael|James|Axel|Frank|Léonce|Jérémie|Brice|Mathias|Ambroise|Kévin|Johann|Edme|Casimir|Alex|Gaëtan|Anatole|Tristan|Hector',
        u: 'Marie|Camille|Renée|Dany|Andrea',
        ff: 'Martin|Bernard|Durand|Petit|Dubois|Bertrand|Moreau|Robert|Michel|Richard|Fournier|Simon|Morel|Bonnet|Laurent|Blanc|Leroy|Lefebvre|Lambert|Girard|David|Dupont|Garnier|Rousseau|Boyer|Duval|Fontaine|Vidal|Vincent|Mathieu|Gauthier|Masson|Aubert|Mercier|Faure|Fabre|Legrand|Roussel|Giraud|Joly|Chevalier|Guérin|Henry|Gautier|Dumas|Lefèvre|Perrin|Clément|Gaillard|Meyer|Fleury|Barbier|François|André|Rey|Berger|Lemoine|Dumont|Meunier|Nicolas|Brun|Lacroix|Picard|Bourgeois|Marchand|Brunet|Blanchard|Arnaud|Roy|Leclerc|Adam|Boucher|Morin|Robin|Dupuy|Deschamps|Denis|Renard|Carré|Cohen|Schneider|Rivière|Guillaume|Rolland|Langlois|Charpentier|Olivier|Germain|Caron|Gérard|Bouvier|Colin|Schmitt|Bailly|Philippe|Renaud|Jacob|Lucas|Leroux|Roger|Marty|Aubry|Lamy|Coste|Maillard|Lecomte|Hubert|Bertin|Marie|Prévost|Perrot|Gros|Carpentier|Pons|Dupuis|Bloch|Humbert|Royer|Lebrun|Bousquet|Guyot|Martinez|Lagarde|García|Besson|Bazin|Cousin|Muller|Baron|Pelletier|Imbert|Louis|Guichard|Millet|Paris|Benoit|Chauvin|Weber|Gilbert|Michaud|Maury|Pascal|Reynaud|Pierre|Chevallier|Müller|Courtois|Jourdan|Jacquet|Boulanger|Albert|Sabatier|Perrier|Leblanc|Leclercq|Moulin|Huet|Lacombe|Guillot|Blanchet|Collin|Verdier|Dreyfus|Perret|Ferrand|Julien|Charles|Raymond|Pichon|Lenoir|Daniel|Allard|Jean|Clerc|Bouchet|Parent|Breton|Brunel|Lombard|Berthier|Joubert|Mallet|Barré|Delmas|Martinet|Poulain|Monnier|Collet|Bouchard|Thibault|Lejeune|Devaux|Berthelot|Didier|Poisson|Vallet|Delaunay|Alexandre|Pagès|Favre|Paul|Fauré|Lacoste|Hervé|Guyon|Dupré|Poirier|Bigot|Thierry|Renault|Andrieu|Rousset|Raynaud|Vial|Gillet|Étienne|Rossi|Lafont|Vallée|Benoist',
        fm: '',
        places: 'Roissiat|Assonval|Sept-Saints|Crucuno|Kerbonn|Blériot-Plage|Port-Joinville|Chanteins|Longoni|Bellevaux|Grésiat|Goumois|Blanaz|Jaegerthal|Les Chapieux|Villemeneux|Ehl|Égaules|Saint-Nazaire|Ibarre|Chânes|French Quarter|Lesponne|Bionnassay|Tonnégrande|Lascours|Boncourt|La Nerthe|Saint-Aignan|Fermont|Les Esserts|Mannequebeurre|Uia|Aka\'aka|Rothéneuf|Chazey|Tepa|En|Brancion|Clopée|Ruère|Jailleux|Saint-Gingolph|Taizon|Pesselières|Malamani|Trou Poisson|Écoivres|Le Petit Serré|Glomenghem|Port-Blanc|Blangermont|Widdebrouck|Le Douet-Artus|Le Somail|Orla|Vieux Saint-Aubert|Les Roches|Avatoru|Riutort|Goust|Farnous|Alele|Berville|Macinaggio|Eaux-Chaudes|Marians|Artiguevieille|Houleron|Billignin|Bois Court|La Jarjatte|Chérisy|Valchevrière|Cerin|Écots|Réveillon|Moigné|Pénerf|Hautpoul|Pannonie|Terre de Causans|Flaine|Laghet|Serny|Bons|Génissiat|Croisset|Trégaté|Labets|Hautecôte|Noailhan|Méribel-Mottaret|Bissia|Riottier|Skien Tabbetje|Vilarnau|Brangolí|Kermoisan|Cerveyrieu|Copierres|Ailefroide|Joncet|Masgot|Dzoumogne|Buron|Albaron|Oberkutzenhausen|Vancia|Le Tour|Les Praz|Aytua|Comes|Barques|Saorla|Angoustrine|Aygolounguo|Boussagues|Valfréjus|Hokatu|Buges|Fléchinelle|Rincq|Menthières|Garrieux|Chapias|Saint-Amans|Méribel-Village|Tusey|Fouillouse|Talau|Caldégas|Nohan|Bélizon|Caladroy|Trois Rivières|Cahire|Cohan|Anus|Montpinçon|Nyls|Port Lavigne|Montimont|Luynes|Les Abelles|Le Destet|Garlinghem|Guimerville|Berc|Abbeville|Gallician|Ayguatébia|Quélern|La Bérarde|Vrémy|Les Petites Dalles|Paul Isnard|Helling|Trentemoult|Le Hourdel|Pollet|Délices|Ahoa|Couhard|Moerai|La Preste|Saint-Louis|Les Milles|La Vinzelle|Courbessac|Les Rippes|Auberbosc|Valvins|Haucourt|Poi|Saint-Crespin|Cormontibo|Pont-Réan|Mornay|Ranchicourt|Nouveau Wakapou|Belmont|Calanque de Niolon|Kangani|Palasisi|Salival|Romanèche|Sylvéréal|Sormiou|Meneham|Mazagran|Bilques|Sièges|Roffiat|Saint-Symphorien|Le Pouldu|Portsall|Landemer|Oëx|Boisgibault|Coulor|Villeroge|Klingenthal|Friburge|Ammeville|Ecquemicourt|Coppenaxfort|La Saline|Montroc|Cosprons|Trévani|Saint-Quentin|Metzange|Magetobria|Westbécourt|Avalon|Celliers|Akouménaye|Tiputa|Javouhey',
    },
    german: {
        f: 'Maria|Anna|Elisabeth|Katharina|Barbara|Sabine|Susanne|Eva|Claudia|Marie|Ursula|Johanna|Christine|Karin|Monika|Petra|Franziska|Sarah|Laura|Ulrike|Andrea|Brigitte|Renate|Stefanie|Anne|Sophie|Lena|Anja|Sandra|Birgit|Helga|Nina|Katrin|Gabriele|Ingrid|Christina|Martina|Charlotte|Gisela|Nicole|Daniela|Bettina|Christiane|Ruth|Marianne|Alexandra|Heike|Kerstin|Katja|Angelika|Margarete|Helene|Jana|Melanie|Erika|Ilse|Michaela|Doris|Sonja|Luise|Ute|Gertrud|Cornelia|Nadine|Kathrin|Annette|Christa|Dorothea|Dagmar|Jutta|Elke|Stephanie|Tanja|Verena|Friederike|Vanessa|Hildegard|Marion|Hanna|Silke|Edith|Judith|Beate|Lea|Irene|Caroline|Paula|Ingeborg|Sabrina|Astrid|Annika|Inge|Regina|Jessica|Angela|Hedwig|Leonie|Antje|Anke|Sigrid|Gudrun|Hannah|Carolin|Clara|Emma|Antonia|Pia|Michelle|Tina|Martha|Jasmin|Sylvia|Yvonne|Miriam|Hilde|Agnes|Gerda|Simone|Magdalena|Vera|Veronika|Sophia|Silvia|Ina|Heidi|Lara|Iris|Manuela|Elfriede|Alina|Juliane|Else|Irmgard|Henriette|Erna|Ida|Kristina|Hannelore|Annemarie|Theresa|Carina|Margit|Rosa|Rita|Carola|Saskia|Marina|Alice|Anita|Britta|Carmen|Linda|Corinna|Luisa|Patricia|Ellen|Nora|Rosemarie|Uta|Lina|Margarethe|Sara|Natalie|Lotte|Sina|Jenny|Isabel|Grete|Maren|Christel|Diana|Bianca|Olga|Svenja|Louise|Mathilde|Denise|Marlene|Karoline|Victoria|Rebecca|Selina|Käthe|Elena|Therese|Nele|Adelheid|Janina|Esther|Pauline|Bärbel|Kristin|Kirsten|Sibylle|Isabella|Maike|Wilhelmine|Gertrude|Nadja|Waltraud|Dorothee|Margot|Julie|Auguste|Anneliese|Klara|Regine|Margret|Janine|Elsa|Viktoria|Meike|Jacqueline|Lydia|Eva-Maria|Herta|Elisa|Wiebke|Eleonore|Evelyn',
        m: 'Hans|Karl|Johann|Friedrich|Peter|Wilhelm|Franz|Heinrich|Michael|Georg|Wolfgang|Hermann|Ernst|Otto|Thomas|Josef|Walter|Paul|Rudolf|Martin|Andreas|Werner|Klaus|Johannes|Gerhard|Fritz|Ludwig|Heinz|Max|Kurt|Helmut|Alexander|Jürgen|Robert|Alfred|Manfred|Erich|Christoph|Stefan|Herbert|Richard|August|Dieter|Bernhard|Anton|Gustav|Matthias|Adolf|Horst|Joachim|Ulrich|Günter|Albert|Bernd|Frank|Markus|Philipp|Daniel|Theodor|Julius|Rolf|Eduard|Joseph|Rainer|Sebastian|Emil|Ferdinand|Jörg|Günther|Jan|Florian|Siegfried|Uwe|Reinhard|Felix|Harald|Norbert|Konrad|Jakob|Stephan|Erwin|Hugo|Oliver|Gerd|Gottfried|Maximilian|Eberhard|David|Volker|Bruno|Roland|Tobias|Leopold|Oskar|Willi|Jens|Arthur|Dirk|Lothar|Alois|Eugen|Hubert|Ralf|Karl-Heinz|Moritz|Patrick|Dietrich|Axel|Willy|Simon|Jochen|Nikolaus|Lukas|Hartmut|Holger|Reinhold|Albrecht|Benjamin|Sven|Leo|Hans-Joachim|Claus|Walther|Dietmar|Tim|Marc|Clemens|Arnold|Marco|Udo|Wilfried|Armin|Lutz|Viktor|Rüdiger|Mario|Hans-Jürgen|Wolf|Dominik|Steffen|Hannes|Fabian|Julian|Olaf|Ingo|Henning|Jacob|Marcel|Carsten|André|Detlef|Louis|Adam|Wolfram|Alfons|Lars|Marcus|Egon|Mathias|Harry|René|Edmund|Kai|Jonas|Hanns|Winfried|Thorsten|Torsten|Gregor|Manuel|Sascha|John|Guido|Conrad|Gerald|Arno|Ewald|Edgar|Gert|Berthold|Henry|Leonhard|Erhard|Lorenz|Christopher|Roman|Achim|Hans-Peter|Dennis|Tom|Theo|Benedikt|Samuel|Nils|Heiko|Reiner|Ralph|Rudi|Valentin|Waldemar|Björn|Curt|Adolph|Karsten|Victor|Erik|Helmuth|Gottlieb|Adalbert|Karlheinz|Kevin|Fred|Timo|Oswald|Mark|Hendrik|Burkhard|Benno|Artur|Nico',
        u: 'Nikola|Friedl|Hansi',
        ff: 'Müller|Schmidt|Fischer|Schneider|Weber|Wagner|Meyer|Becker|Hoffmann|Richter|Koch|Bauer|Wolf|Schulz|Schwarz|Mayer|Zimmermann|Hartmann|Berger|Fuchs|Neumann|Schröder|Huber|Braun|Werner|Schäfer|Lange|Lehmann|Hofmann|Schmid|Krause|Roth|Vogel|Hahn|Krüger|Wolff|Herrmann|Köhler|König|Kaiser|Lang|Keller|Schulze|Schubert|Schmitt|Albrecht|Winkler|Günther|Beck|Peters|Walter|Friedrich|Frank|Haas|Baumann|Maier|Schmitz|Winter|Gruber|Jung|Meier|Simon|Kraus|Ludwig|Lorenz|Schuster|Graf|Steiner|Sommer|Stein|Weiss|Moser|Franke|Ziegler|Schreiber|Otto|Weiß|Martin|Böhm|Ritter|Scholz|Möller|Kaufmann|Barth|Brandt|Jäger|Arnold|Horn|Pohl|Beyer|Kramer|Vogt|Pfeiffer|Bergmann|Engel|Hübner|Fiedler|Schütz|Busch|Bach|Bock|Kern|Gemmingen|Kuhn|Frey|Brunner|Voigt|Kühn|Adler|Lenz|Ernst|Lindner|Jahn|Walther|Dietrich|Mohr|Heinrich|Nagel|Bachmann|Mayr|Schumann|Grimm|Fink|Petersen|Reinhardt|Berg|Hirsch|Hermann|Franz|Hansen|Seidel|Reuter|Marx|Behrens|Fröhlich|Herzog|Langer|Adam|Schindler|Schulte|Sturm|Paul|Wimmer|Arndt|Zimmer|Jansen|Seifert|Binder|Kraft|Thiele|Hesse|Schultz|Haase|Sauer|Körner|Unger|Eder|Fritz|Schramm|Lutz|Hess|Förster|Beckmann|Hagen|Ackermann|Hoppe|Krämer|Riedel|Bayer|Stern|Auer|Blum|Dietz|Beer|Bender|Heller|Voss|Ebert|Sander|Mann|Maurer|Hauser|Wenzel|Breuer|Hofer|Brückner|Baumgartner|Stahl|Wilhelm|May|Buchholz|Schenk|Eckert|Kruse|Baum|Schlegel|Zeller|Döring|Burger|Lohmann|Geiger|Faber|Löffler|Büttner|Gross|Götz|Schlüter|Rauch|Reiter|Baur|Lindemann|Hein|Gerlach|Fritsch|Peter|Reich|Kolb|Seitz|Böhme|Schrader',
        fm: '',
        places: 'Seeligstadt|Prettelshofen|Wormlage|Abtschlag|Satzkorn|Ilewitt|Hausdorf|Elbart|Büchelberg|Weiherhof|Uhlerborn|Schwabsroth|Niederhofen|Suschow|Kesselostheim|Simmelberg|Niederrimsingen|Ketzür|Graustein|Golberode|Bammersdorf|Kablow|Claffheim|Sorno|Saalhausen|Kretzhaus|Oedenberg|Einbach|Stangenhagen|Zeißholz|Domsdorf|Althütte|Haslach|Zwerchstraß|Heinersdorf|Wainsdorf|Herbisried|Kohlhof|Brigach|Ogrosen|Anglberg|Ragow|Genshagen|Schmerlitz|Göttlin|Oerbke|Rittersbach|Weicht|Edersfeld|Marienstein|Pottschapplitz|Rehefeld-Zaunhaus|Mimberg|Wildgrube|Großerkmannsdorf|Stürza|Weinhof|Großzerlang|Hofstädten|Hirten|Pattenhofen|Kromlau|Voitsumra|Prieros|Oberfrauendorf|Hellring|Reichenau|Ried|Ossak|Schwand|Schmölln|Schönefeld|Wachow|Wörnsmühl|Großbreitenbronn|Hagenbuch|Weickersdorf|Göhlsdorf|Langeneck|Altlewin|Biehla|Althagen|Pitzling|Zerre|Neuwerk-Donk|Triesdorf|Vietznitz|Volkmannsdorf|Wartha|Kaltenbrunn|Mausendorf|Wagenitz|Lichtenau|Nähermemmingen|Gränze|Berlinchen|Arensdorf|Margertshausen|Eckartsweiler|Birnthon|Loiderding|Schwabegg|Dautenwinden|Allmosen|Mahdel|Sora|Sommerau|Weißig|Rüsselbach|Altglietzen|Prackenfels|Zimpel|Zühlsdorf|Kaltenborn|Hofen|Bederwitz|Eisenbrechtshofen|Canum|Sensau|Vorderschmiding|Ebersbach|Klimmach|Obercunnersdorf|Weiterndorf|Kosel|Buskow|Weifa|Kemmen|Herrnschallbach|Entringen|Kaschwitz|Osterreinen|Deutenhofen|Stücken|Altendorf|Zehista|Altendettelsau|Hohenwutzen|Bennewitz|Schönbach|Scheibelsgrub|Rehau|Stützkow|Längenau|Rachlau|Dreihäuser|Hürbel|Brunn|Welchenholz|Parstein|Schlittenhart|Bösleben|Caminau|Hirschsprung|Katterbach|Winn|Thiergarten|Retzendorf|Volkratshofen|Groß Mehßow|Oberschöneberg|Osterbuch|Ellmosen|Stülpe|Konradshofen|Beutellohe|Großgrabe|Tronitz|Kampehl|Petersdorf|Weihersberg|Quappendorf|Rothengrund|Frickenfelden|Commerau|Gorknitz|Zeschwitz|Betzendorf|Beerfelde|Schmargendorf|Tiefenbach|Mittelndorf|Sauo|Reinholdshain|Alttrebbin|Züllsdorf|Zirgesheim|Wollersdorf|Biengarten|Sassenburg-Stüde|Alt Mahlisch|Kapfing|Naußlitz|Hannenbach|Wilflingen|Reicherskreuz|Arnsnesta|Thurn|Zscheckwitz|Taubendorf|Reitenbuch|Tragelhöchstädt|Schmerkendorf|Brösgen|Welsau|Wittmannsgereuth|Großdrebnitz|Kesselsdorf|Eschhofen|Ebenhofen|Gramzow|Gersdorf|Bärenhecke|Rinchnachmündt|Hasselbach|Werchau|Buchhain|Schmalfelden|Bollen|Elsholz',
    },
    dutch: {
        f: 'Johanna|Anna|Elisabeth|Cornelia|Catharina|Wilhelmina|Esther|Adriana|Louise|Jacoba|Marijke|Annie|Margaretha|Yvonne|Ellen|Judith|Hendrika|Eva|Karin|Marieke|Marianne|Laura|Monique|Sanne|Saskia|Sophie|Helena|Barbara|Mirjam|Petra|Carla|Henriëtte|Jacqueline|Ingrid|Alida|Anneke|Charlotte|Christina|Els|Petronella|Henriette|Pauline|Caroline|Liesbeth|Joke|Geertruida|Femke|Marjolein|Mieke|Maaike|Irene|Elizabeth|Linda|Annemarie|Tineke|Jeanne|Inge|Iris|Martine|Sandra|Janneke|Ineke|Hanneke|Elly|Sara|Antje|Lotte|Gerda|Christine|Tessa|Antonia|Anita|Simone|Marleen|Astrid|Nicole|Loes|Kim|Sophia|Antoinette|Ilse|Agnes|Marja|Aaltje|Emma|Elise|Marjan|Roos|Maartje|Margriet|Nienke|Ria|Lieke|Vera|Renée|Sarah|Chantal|Nel|Manon|Wilma|Marlies|Josephine|Mary|Marian|Margot|Anouk|Anja|Fleur|Heleen|Leonie|Bianca|Sonja|Carolina|Nina|Merel|Annette|Ida|Clara|Kirsten|Martha|Theodora|Anke|Marion|Hetty|Paula|Michelle|Thea|Daphne|Eline|Truus|Jolanda|Kitty|Rachel|Jessica|Karen|Denise|Nathalie|Jenny|Alice|Hester|Marloes|Bertha|Sylvia|Joyce|Francisca|Rosa|Edith|Marije|Diana|Annemieke|Ina|Olga|Agatha|Dorothea|Annet|Betty|Helen|Emmy|Ans|Margreet|Evelien|Angela|Ada|Patricia|Wendy|Corrie|Neeltje|Marit|Annelies|Sabine|Tamara|Grietje|Frederika|Renate|Susanne|Willemijn|Maud|Hannah|Annemiek|Jeanette|Marga|Claudia|Mathilde|Alexandra|Nelly|Ingeborg|Tine|Jeannette|Lucia|Carolien|Lucie|Melissa|Lisanne|Miranda|Daniëlle|Hanna|Brigitte|Trijntje|Claire|Rebecca|Helene|Janny|Cora|Rita|Miriam|Else|Gerarda|Danielle|Magdalena|Susanna|Katja|Irma|Sharon|Emilie|Monica|Cindy|Joanna|Mariska|Andrea|Janine',
        m: 'Jan|Johannes|Willem|Hendrik|Pieter|Cornelis|Johan|Hans|Peter|Jacob|Henk|Gerrit|Frans|Gerard|Herman|Jacobus|Paul|Dirk|Wim|Piet|Frederik|Kees|Albert|Petrus|Louis|Henri|Adriaan|Karel|Joseph|Robert|Rob|Jaap|Theo|Nicolaas|John|Christiaan|Adrianus|Frank|Antonius|Gerardus|Abraham|Klaas|Marinus|Anton|Bert|Maarten|Franciscus|Arie|Jeroen|Jacques|Alexander|Dick|Joop|Carel|Simon|Theodorus|Martin|George|René|Leo|Bart|Jos|Erik|Thomas|Cees|Harry|Jean|Ton|Wilhelmus|Henricus|Marcel|Bernard|Frits|Charles|Ben|David|Joost|André|Michiel|Wouter|Mark|Lodewijk|Arnold|Josephus|Nico|Martinus|Bas|Eduard|Tom|Martijn|Richard|Chris|Evert|Cor|Ronald|Hendrikus|Joannes|Pierre|Hermanus|Albertus|Hugo|Michael|Geert|Leendert|Max|Ruud|Bernardus|Marc|Bob|Ernst|Hubert|Wilhelm|Andries|Otto|Roelof|Sander|Hubertus|Lambertus|Daniël|Michel|François|Fred|Daniel|Bram|Rudolf|Patrick|Ad|Samuel|Tim|Marius|Hendricus|August|Vincent|Thijs|Daan|Dennis|Paulus|Harm|Victor|Ferdinand|Philip|Leonard|Marco|Roel|Reinier|Maurits|Leonardus|Jozef|Sjoerd|Johann|Niels|Arthur|Hein|Theodoor|Arend|Robin|Anthony|Arnoldus|Aart|Ron|Barend|Berend|Lucas|Matthijs|Koos|Stefan|Egbert|Toon|Antoon|Joris|Alex|Floris|Jasper|Benjamin|Laurens|Jelle|Antonie|Han|Adolf|Emile|Cornelius|Pim|Edwin|Guus|Gijs|Derk|Leon|Gert|Gerhard|Rick|Nick|Menno|Andreas|Alfred|Koen|Danny|Arjan|Maurice|Gijsbertus|Mike|Eddy|Jules|Jack|Arjen|Gijsbert|Antoine|Ed|Rutger|Marten|Huub|Erwin|Julius|Roy|Diederik|Felix|Raymond|Kevin|Bastiaan|Henry|Lambert',
        u: 'Maria|Marie|Anne|Willy|Henny|Marijn|José|Wil|Hennie|Tonny|Ali',
        ff: 'Jansen|Bakker|Visser|Smit|Janssen|Meijer|Mulder|Smits|Vos|Bos|Dekker|Brouwer|Peters|Jacobs|Kramer|Maas|Hendriks|Dijkstra|Cohen|Blom|Schouten|Sanders|Post|Kok|Vermeulen|Kuipers|Koster|Kuiper|Prins|Bosch|Scholten|Faber|Hoekstra|Boer|Postma|Simons|Vonk|Muller|Schmidt|Bouman|Jonker|Blok|Roos|Smeets|Koopman|Polak|Koning|Gerritsen|Verbeek|Koopmans|Hermans|Groot|Groen|Willems|Schipper|Molenaar|Verhoeven|Vink|Bouma|Evers|Smulders|Kroon|Smith|Pieters|Timmermans|Hofman|Martens|Wiersma|Dekkers|Wolff|Wolf|Timmer|Peeters|Huisman|Veen|Zijlstra|Veenstra|Tromp|Schröder|Bosman|Stam|Bouwman|Joosten|Andriessen|Meyer|Zwart|Boon|Boersma|Wouters|Brinkman|Damen|Wagenaar|Nauta|Otten|Schuurman|Drost|Brouwers|Vermeer|Koch|Snijders|Bruinsma|Buijs|Müller|Jager|Burger|Staal|Pronk|Meijers|Weber|Franken|Lammers|Cornelissen|Bosma|Scheffer|Franssen|Wolters|Roelofs|Thijssen|Huizinga|Hartman|Knol|Cremers|Rutten|Kuijpers|Stevens|Lemmens|Groeneveld|Wessels|Schilder|Verburg|Lange|Brink|Cramer|Houben|Jong|Driessen|Schaap|Bouwmeester|Verkerk|Berger|Witteveen|Stolk|Vogel|Brand|Versteeg|Nieuwenhuis|Terpstra|Bartels|Hagen|Valk|Rietveld|Becker|Boot|Aarts|Schenk|Miedema|Baas|Verhagen|Derksen|Berg|Veldkamp|Bijlsma|Gorter|Schreuder|Jansma|Albers|Mol|Akkermans|Kamphuis|Swart|Dijk|Coenen|Krol|Koenen|Kwakkelstein|Venema|Donker|Burgers|Teunissen|Derks|Kool|Witte|Janssens|Bekker|Drenth|Fransen|Schreurs|Verheijen|Cox|Alberts|Kock|Klaassen|Akkerman|Mees|Nijland|Willemsen|Berkhout|Doorman|Goossens|Bloem|Dam|Six|Klaver|Verweij|Fischer|Bruins|Boonstra|Schut|Bergsma|Timmerman|Bleeker|Moll|Koot|Snoek|Posthuma|Brandt|Koops|Regout|Reitsma|Belinfante',
        fm: '',
        places: 'Elp|Asten|Oosterhesselen|Willemsoord|Nieuw-Stadskanaal|Mariënberg|Padhuis|Ter Apelkanaal|Greonterp|Suwâld|Oterdum|Bath|Ouwsterhaule|Tjerkgaast|Westerhoeven|Dieverbrug|Zandberg|Buren|Lemiers|Vilsteren|West-Graftdijk|Terherne|Follega|Bovensmilde|Swolgen|Breezand|Kranenburg|Polsbroekerdam|Arum|Dedgum|Winde|Gaarkeuken|Geulle|Wijnaldum|Den Ham|Oud Osdorp|Nieuwebrug|Den Hoorn|Rotstergaast|Heijenrath|Zalk|Knegsel|Ockhuizen|Daarle|Nieuwe Krim|Dwarsdijk|Berkel-Enschot|Stiphout|Nieuw-Vossemeer|Swier|Polsbroek|Deinum|Someren-Eind|Leuvenheim|Breedeweg|Sint Geertruid|Aalden|Wildervanksterdallen|Haghorst|Oude Wetering|Paesens-Moddergat|Baambrugge|Windraak|Westernieland|Mechelen|Nieuwklap|Eerde|Swartbroek|Graetheide|De Bruil|Tienray|Vragender|Bears|Overlangel|Ysbrechtum|Panheel|Spaarnwoude|Haler|Zoelmond|Alem|Dijkum|Oosterklief|Weiwerd|Gerkesklooster|Nieuwe-Tonge|Deest|Wellerlooi|Zandhuizen|Meddo|Neder-Hardinxveld|Sint Jacobiparochie|Tweehuizen|Heemse|Warder|Wilhelminaoord|Sibrandabuorren|Blokker|Breede|Buggenum|Ederveen|Westerbroek|Nieuweschoot|Tytsjerk|Oldeholtpade|Adorp|Oranjedorp|Dieteren|Spankeren|Stevensbeek|Broek|Gastel|Nieuwenhoorn|Achterwetering|Langeweg|Tuil|Zeelst|Holthees|Klein-Zundert|Hegelsom|Buitenkaag|Tripscompagnie|Lettele|Groenlanden|Stortum|Heusden|Noordbeemster|Dongjum|Striep|Dinteloord|Withuis|Haarlo|Peebos|Heeswijk-Dinther|Slek|Oudehorne|Steenbergen|Oirlo|Oostereinde|Jutrijp|Veeningen|Ransdorp|Vilt|Papenhoven|Burgemeester Beinsdorp|Holset|Vianen|Anderwereld|Nooitgedacht|Oude Statenzijl|Groenveld|Oosteind|Roodehaan|Boer|Dantumawoude|Achterste Erm|Lage Zwaluwe|Foudgum|De Rips|Oudkarspel|Laudermarke|Lomm|Aalsum|Koudehoek|De Jouwer|Saaxumhuizen|Balmahuizen|Brand|Lauderbeetse|Dubbelmonde|Nieuwkuijk|Rijk|Bakkum-Noord|Vatrop|Nieuw-Roden|Solwerd|De Bouwerd|Mariadorp|Woudbloem|Offenbeek|Helkant|Elsloo|Harich|Iens|Eemster|Vogelenzang|Houwerzijl|Eethen|Aagtdorp|Sibbe|Schalsum|Bronnegerveen|Hulsberg|Polen|Zuidvelde|Haskerdijken|Steendam|Rottum|Nijeberkoop|Zwarte Plak|Zuidwolde|Woudsend|Zaltbommel|Genoenhuis|Haps|Oudorp|Itteren|Meers|Wanroij|Luttenberg|Uden|Akkerwoude|Drempt|Rijsdam|Boerdonk|Schadewijk|Zoelen|Lutjerijp|Drijber|Esch|Moerstraten',
    },
    nordic: {
        f: 'Anna|Maria|Marie|Anne|Eva|Elisabeth|Karin|Margareta|Christina|Ingrid|Louise|Ida|Marianne|Sofia|Emma|Sara|Ellen|Inger|Charlotte|Kristina|Ingeborg|Helena|Lena|Johanna|Mette|Hanna|Camilla|Elin|Birgitta|Elisabet|Kerstin|Julie|Astrid|Sofie|Ulla|Caroline|Nina|Signe|Charlotta|Karen|Cecilia|Elsa|Hanne|Kristin|Susanne|Jenny|Sigrid|Malin|Kirsten|Cecilie|Catharina|Ebba|Linda|Kari|Marit|Emilie|Johanne|Augusta|Ann|Gunilla|Helene|Brita|Sophie|Ulrika|Annika|Line|Frida|Christine|Katarina|Agnes|Åsa|Maja|Lise|Ragnhild|Berit|Hedvig|Kristine|Anita|Monica|Lene|Tove|Pia|Birgit|Amanda|Liv|Else|Lovisa|Trine|Laura|Amalie|Margrethe|Siri|Inga|Bente|Mia|Hilde|Solveig|Therese|Mathilde|Barbro|Birgitte|Katrine|Anette|Stine|Pernille|Rikke|Carolina|Mari|Mona|Henriette|Agneta|Ruth|Helle|Vibeke|Gerda|Stina|Tone|Margit|Britt|Gudrun|Märta|Clara|Helga|Elise|Heidi|Tina|Andrea|Nanna|Lisbeth|Bodil|Lina|Sarah|Cathrine|Silje|Alice|Sonja|Sandra|Greta|Hilda|Victoria|Magdalena|Carina|Fanny|Annette|Gertrud|Grete|Merete|Alexandra|Ester|Hege|Lone|Karolina|Emilia|Ella|Karoline|Gerd|Marte|Anja|Lotte|Josefine|Randi|Beata|Alma|Linnea|Amalia|Jeanette|Grethe|Thea|Irene|Fredrika|Sophia|Dagmar|Eleonora|Kjersti|Carin|Olga|Kathrine|Tine|Lotta|Nora|Malene|Mathilda|Martha|Ane|Gunhild|Maren|Jessica|Laila|Madeleine|Selma|Vera|Olivia|Siv|Erika|Klara|Linn|Ingvild|Gunnel|Petra|Gunvor|Edith|Frederikke|Yvonne|Martine|Margaretha|Susanna|Helen|Sissel|Jane|Mary|Jette|Britta|Rebecca|Wilhelmina|Eli|Gro|Gitte|Dorothea|Åse|Emelie',
        m: 'Johan|Erik|Hans|Anders|Lars|Peter|Per|Nils|Gustaf|Henrik|Fredrik|Karl|Jan|Andreas|Gunnar|Axel|Jens|Ole|Sven|Magnus|Martin|Thomas|Arne|John|Johannes|Olof|Jonas|Niels|Knut|Jacob|Daniel|Frederik|Jørgen|Harald|Bengt|Wilhelm|Georg|Otto|Emil|August|Morten|Michael|Einar|Kristian|Gustav|Lennart|Peder|Rolf|David|Vilhelm|Leif|Robert|Bjørn|Kjell|Jakob|Oscar|Ludvig|Ernst|Ivar|Søren|Bertil|Gösta|Anton|Alexander|Jesper|Göran|Olav|Åke|Rasmus|Björn|Mikael|Adolf|Stig|Ulf|Herman|Helge|Poul|Paul|Stefan|Alfred|Jon|Tore|Petter|Knud|Rune|Simon|Henning|Ola|Ragnar|Edvard|Albert|Samuel|Sigurd|Theodor|Arvid|Finn|Oskar|Mads|Mathias|Birger|Sten|Erling|Julius|Hugo|William|Håkan|Claes|Torsten|Ove|Aage|Alf|Tor|Richard|Odd|Sverre|Svend|Adam|Olle|Victor|Tom|Marcus|Tobias|Bjarne|Gabriel|Olaf|Mattias|Svein|Holger|Terje|Kim|Lasse|Christer|Claus|Henry|Tommy|Valdemar|Joakim|Geir|Harry|Marius|Tomas|Viktor|Christopher|Mikkel|Sebastian|Bernhard|Christoffer|Emanuel|Dag|Nicolai|Joachim|Allan|Trond|Niklas|Folke|Patrik|Kurt|Kristoffer|Bent|Elias|Petrus|Mogens|Frank|Roger|Fritz|Egil|Kenneth|Frans|Thor|Ingemar|Kasper|Espen|Ulrik|Øyvind|Pehr|Dan|Charles|Bror|Rudolf|Ingvar|Kåre|Reidar|Filip|Pål|Ferdinand|Øystein|Eirik|Staffan|Abraham|Carsten|Bernt|Trygve|Arthur|Oliver|Gerhard|Philip|Frode|Yngve|Tage|Flemming|Jørn|Viggo|André|Roland|Josef|Markus|Asbjørn|Reinhold|Benjamin|Arild|Max|Kai|Kaj|Kjetil|Johann|Börje|Louis|Nicolaus|Steinar|Heinrich',
        u: 'Inge|Janne|Toni|Mika|Niki',
        ff: 'Hansen|Andersson|Nielsen|Jensen|Andersen|Johansson|Nilsson|Larsen|Pedersen|Olsen|Larsson|Christensen|Jacobsen|Sørensen|Olsson|Petersen|Rasmussen|Jørgensen|Johansen|Karlsson|Svensson|Persson|Berg|Lund|Dahl|Madsen|Møller|Pettersson|Carlsson|Jakobsen|Iversen|Knudsen|Hansson|Eriksen|Christiansen|Gustafsson|Thomsen|Nilsen|Jonsson|Lindberg|Kristensen|Bengtsson|Jansson|Bergström|Lundberg|Kristiansen|Lindgren|Lindström|Sandberg|Henriksen|Johnsen|Bergman|Lind|Schmidt|Jönsson|Ekman|Svendsen|Mikkelsen|Mortensen|Lundgren|Hagen|Meyer|Magnusson|Karlsen|Smith|Berglund|Forsberg|Strand|Sjöberg|Fischer|Pettersen|Halvorsen|Holmberg|Petersson|Lange|Simonsen|Lindqvist|Holst|Nordström|Johannessen|Bang|Blom|Falk|Ericsson|Haugen|Steen|Müller|Lie|Engström|Johnson|Moe|Söderberg|Bruun|Wallin|Nyström|Brandt|Andreassen|Andresen|Gundersen|Clausen|Danielsson|Winther|Hauge|Lundström|Samuelsson|Horn|Lunde|Nissen|Carlsen|Sjögren|Olofsson|Krogh|Sandström|Anderson|Möller|Björkman|Sparre|Lundin|Lassen|Eklund|Gustavsson|Friis|Håkansson|Danielsen|Sundberg|Koch|Paulsen|Ribbing|Nyberg|Åberg|Jansen|Jacobsson|Lundqvist|Nordin|Berggren|Johnsson|Bonde|Berge|Ericson|Aas|Mattsson|Löfgren|Ohlsson|Moen|Amundsen|Sundström|Fredriksson|Kruse|Wikström|Nygaard|Roos|Dahlberg|Hamilton|Palm|Hellström|Hanssen|Öberg|Wachtmeister|Thorsen|Kjær|Næss|Hoff|Kristoffersen|Holmgren|Ekström|Borg|Strøm|Björklund|Bergh|Björk|Norberg|Ström|Axelsson|Bakke|Hammer|Lindholm|Schultz|Hallberg|Göransson|Berger|Foss|Lorentzen|Strömberg|Lindahl|Stenberg|Hedlund|Hedberg|Mathisen|Jenssen|Arvidsson|Söderström|Bugge|Abrahamsen|Bull|Carlson|Arnesen|Heiberg|Rosén|Mathiesen|Dahlgren|Werner|Prytz|Thomassen|Aagaard|Henriksson|Holmström|Berntsen|Myhre|Nygren|Malm|Blomberg|Rosenberg|Sæther|Bech|Westman|Martinsen|Schou|Lewenhaupt|Knutsen|Nyman',
        fm: '',
        places: 'Kallerup|Ydrefors|Tyngsjö|Nårup|Frølunde Fed|Ønslev|Asaa|Holbøl|Stenbjerg|Hørmested|Utvorda|Tostrup|Dynt|Borbjerg|Næsbjerg|Stigs Bjergby|Sønder Asmindrup|Barrit|Høvåg|Bække|Sjølund|Tågense|Pårup|Rousthøje|Everdrup|Værslev|Østerby|Ellinge Lyng|Hatlestrand|Auning|Häljeröd|Vester Skerninge|Spraxkya|Harlev|Bremdal|Hedehusene|Kølvrå|Maunu|Greve Landsby|Birkelse|Røjle|Havrebjerg|Høm|Fjællebro|Vedersø|Råbymagle|Urke|Gylling|Frifelt|Nørhalne|Frösslunda|Hammelev|Snejbjerg|Neitisuanto|Drastrup|Hvornum|Uggelhuse|Mesinge|Askje|Breum|Flatdal|Attorp|Vestbirk|Eitorn|Haraldsted|Arnager|Ypnasted|Ullerup|Assens|Rindsholm|Rensved|Nyker|Hee|Givskud|Svebølle|Resenbro|Fruering|Kviteseid|Ersfjord|Strandby|Måndalen|Nybøl|Sønder Vissing|Bognes|Nyråd|Grimstad|Bredal|Tingsted|Rinkenæs|Jegind|Kompelusvaara|Stoense|Hald|Ejlstrup|Mørkøv|Glumsø|Tirstrup|Barkeryd|Diernæs|Løve|Jerup|Faurholt|Sekse|Herborg|Auklandshamn|Ramsmora|Hornslet|Dravlaus|Holbæk|Dunkær|Beitstad|Iller|Feldborg|Bregninge|Virklund|Lyckå|Bärfendal|Store Magleby|Utmeland|Asserballe|Eidsfoss|Åna-Sira|Bylderup-Bov|Roum|Rødding|Lohne|Bramming|Over Holluf|Tarup|Grænge|Hjälmared|Vejrup|Sønderup|Gedsted|Hunderup|Skrækkenborg|Brøstadbotn|Mårum|Ugilt|Norup|Högstena|Haverslev|Kvanløse|Nyrup|Vorbasse|Strammelse|Bjørklia|Lofta|Lillevorde|Øster Egesborg|Lumsås|Sejs-Svejbæk|Enslev|Norrga|Sønder Omme|Hesselager|Ørby|Broager|Herrestrup|Thurø By|Bruunshåb|Ansager|Grønbjerg|Holmträsk|Nordby|Lyngå|Rækker Mølle|Ørslev|Landerslev|Lomen|Vegger|Sørkedalen|Hammerum|Resville|Månsåsen|Herringe|Balle|Brylle|Langfjordnes|Valløby|Granavollen|Hårbølle|Solheim|Brandelev|Verninge|Skelby|Egebjerg|Faxe Ladeplads|Kollund|Københoved|Tranum|Vigersted|Langnes|Hornum|Vallensbæk Landsby|Errindlev|Aarøsund|Kundby|Ravnsnæs|Gørlev|Øster Vedsted|Utterslev|Stjær|Stubberup|Ravnshøj|Durup|Fjaltring|Elling|Kustrup|Tvede|Bredstrup|Skjoldastraumen|Lendum|Stenstrup|Øster Vrøgum|Davinde|Boderne|Vallekilde|Lime|Eden',
    },
    finnish: {
        f: 'Maria|Anna|Johanna|Elina|Hanna|Leena|Helena|Tiina|Liisa|Anne|Laura|Minna|Sanna|Sari|Maija|Marja|Riitta|Ulla|Kirsi|Heidi|Satu|Aino|Kaisa|Tuula|Jaana|Susanna|Pirkko|Eeva|Päivi|Mari|Katja|Paula|Marjatta|Kristiina|Anneli|Tarja|Nina|Ritva|Pirjo|Anu|Sofia|Riikka|Anni|Merja|Eija|Maarit|Outi|Katri|Sirpa|Kirsti|Jenni|Anja|Kati|Pia|Heli|Emilia|Hannele|Saara|Emma|Sara|Tuija|Sinikka|Sirkka|Irma|Eva|Annika|Raija|Suvi|Niina|Arja|Pauliina|Kaija|Inkeri|Kerttu|Annikki|Elsa|Terhi|Marianne|Emmi|Ella|Katariina|Noora|Lotta|Hilkka|Ilona|Marika|Petra|Mirja|Ida|Tuulikki|Linda|Marjo|Seija|Karoliina|Tanja|Helmi|Virpi|Sini|Anita|Irja|Tiia|Elli|Kyllikki|Mervi|Veera|Henna|Sonja|Lea|Mia|Iida|Piia|Elisabeth|Raili|Eveliina|Mira|Terttu|Elisa|Sanni|Taru|Tuuli|Aune|Essi|Jonna|Milla|Katriina|Jenna|Miia|Camilla|Reetta|Venla|Karin|Aili|Siiri|Erika|Elin|Irmeli|Helvi|Leila|Anna-Liisa|Aila|Vilma|Marjut|Toini|Martta|Jenny|Olga|Ellen|Vuokko|Viivi|Ester|Oona|Salla|Erja|Hilja|Anniina|Riina|Kristina|Alma|Sisko|Silja|Teija|Linnea|Marja-Leena|Maire|Amanda|Kaisu|Irene|Fanny|Meri|Birgitta|Margit|Saana|Krista|Greta|Maaria|Rosa|Christina|Katarina|Aulikki|Auli|Marja-Liisa|Jutta|Jessica|Roosa|Tellervo|Maiju|Marketta|Inka|Marjaana|Margareta|Airi|Ada|Laila|Lydia|Rita|Alina|Hilma|Mirjam|Orvokki|Marjukka|Tytti|Annukka|Nora|Monica|Maritta|Nelli|Tyyne|Heini|Tea|Carita|Alli|Iina|Sigrid|Sirkka-Liisa|Lyyli|Vappu|Lilli|Salme|Anna-Maija|Charlotta',
        m: 'Matti|Pekka|Antti|Mikko|Heikki|Juha|Timo|Juhani|Jukka|Erkki|Kari|Lauri|Jussi|Hannu|Mika|Jari|Olavi|Eero|Markku|Seppo|Martti|Jaakko|Johannes|Janne|Pentti|Ville|Juho|Jorma|Johan|Yrjö|Olli|Veikko|Risto|Väinö|Paavo|Kalle|Eino|Sami|Tapio|Petri|Antero|Marko|Ari|Pertti|Tuomas|Harri|Ilmari|Markus|Kaarlo|Esko|Raimo|Tapani|Toivo|Henrik|Karl|Vesa|Sakari|Jarmo|Erik|Mikael|Kalevi|Ilkka|Teemu|Jouko|Esa|Kimmo|Aarne|Otto|Arto|Pasi|Emil|Aleksi|Jani|Reijo|Jyrki|Tommi|Leo|Lasse|Jouni|Vilho|Tauno|Tero|Jarkko|Simo|Arvo|Pauli|Reino|Petteri|Tuomo|Kai|Joonas|Gustaf|Kauko|Tomi|Oskari|Samuli|Toni|Niilo|Viljo|Osmo|Fredrik|Mauri|Henri|August|Kalervo|Keijo|Armas|Wilhelm|Anders|Matias|Onni|Gunnar|Edvard|Oskar|Niko|Kustaa|Peter|Elias|Aki|Lars|Robert|Veli|Axel|Kristian|Aimo|Frans|Rauno|Mauno|Anssi|Nils|Georg|Joni|Jan|Viktor|Asko|Anton|Ahti|Alexander|Jesse|Jarno|Hugo|Juuso|Ernst|Paul|Ossi|Arvi|John|Urho|Hannes|Unto|Santeri|Albert|Herman|Julius|Aulis|Alfred|Kaarle|Riku|Gustav|Allan|Jalmari|Arttu|Sulo|Tom|Jere|Eetu|Akseli|Valtteri|Miika|Oiva|Hans|Aaro|Veijo|Adolf|Samuel|Ilpo|Ismo|Kaj|Panu|Niklas|Klaus|Harry|Rafael|Teppo|Lassi|Ensio|Kyösti|Torsten|Juhana|Atte|Rolf|Olof|Joel|Aleksanteri|Einar|Joona|Miikka|Kurt|Henry|Sven|Kim|Aarno|Arthur|Daniel|Rainer|Helge|Thomas|Ragnar|Roope|Jyri|Aapo|Vihtori|Walter|Uuno|Alpo|Ilari|Tuukka|Magnus|Harald|Aarre',
        u: 'Vieno|Lahja',
        ff: 'Korhonen|Mäkelä|Virtanen|Nieminen|Laine|Lehtonen|Hämäläinen|Salminen|Koskinen|Mäkinen|Heinonen|Lehtinen|Heikkinen|Mattila|Järvinen|Saarinen|Heikkilä|Jokinen|Salo|Tuominen|Kinnunen|Aaltonen|Rantanen|Niemi|Kallio|Turunen|Laitinen|Salonen|Savolainen|Miettinen|Räsänen|Aalto|Ahonen|Karjalainen|Manninen|Lahtinen|Peltonen|Seppälä|Anttila|Koivisto|Aho|Laaksonen|Vainio|Lehto|Toivonen|Saari|Halonen|Hirvonen|Leppänen|Laakso|Mikkola|Hänninen|Johansson|Koskela|Huttunen|Mustonen|Pesonen|Hakala|Salmi|Partanen|Ahola|Ojala|Oksanen|Lahti|Niemelä|Lappalainen|Ikonen|Rinne|Kettunen|Mikkonen|Nyman|Peltola|Nurmi|Suominen|Väisänen|Lindholm|Kangas|Moilanen|Rantala|Mäki|Kauppinen|Pulkkinen|Andersson|Jaakkola|Leino|Immonen|Rissanen|Tikkanen|Jääskeläinen|Tamminen|Hiltunen|Heino|Kokkonen|Kivelä|Kukkonen|Kokko|Vuorinen|Viljanen|Leinonen|Rajala|Ranta|Rautiainen|Valtonen|Holopainen|Eskola|Laukkanen|Lindberg|Niskanen|Snellman|Koski|Helenius|Kemppainen|Sipilä|Lindström|Heiskanen|Leskinen|Paananen|Ruotsalainen|Kuusisto|Toivanen|Korpela|Honkanen|Laurila|Karvonen|Hietanen|Uusitalo|Parviainen|Halme|Kanerva|Kosonen|Salmela|Makkonen|Koponen|Seppänen|Karppinen|Suhonen|Nurminen|Timonen|Häkkinen|Autio|Vartiainen|Pitkänen|Väänänen|Elo|Tolonen|Martikainen|Virta|Hyvärinen|Saarela|Jussila|Kujala|Alanko|Viitanen|Hakkarainen|Jansson|Takala|Nyström|Nousiainen|Karlsson|Hannula|Juntunen|Lassila|Lindgren|Uotila|Nyberg|Alanen|Pohjola|Jokela|Auvinen|Pennanen|Blomqvist|Eklund|Aro|Kärkkäinen|Nevalainen|Berg|Markkanen|Holmberg|Ketola|Hautala|Puhakka|Penttilä|Eskelinen|Repo|Lindroos|Backman|Pelkonen|Harju|Tiainen|Kolehmainen|Nissinen|Lähteenmäki|Karttunen|Hyvönen|Kari|Pakarinen|Kantola|Lindqvist|Koivunen|Voutilainen|Keskinen|Nykänen|Huhtala|Kekkonen|Lindfors|Hautamäki|Sillanpää|Suomalainen|Ollila|Viitala|Linna|Marttila|Kuusela|Rauhala|Pasanen|Nylund|Eronen|Karhu|Luoma|Tuomi',
        fm: '',
        places: 'Pyhäsalmi|Harrström|Kannusjärvi|Hossa|Savio|Korttia|Kilvakkala|Paihola|Särkijärvi|Tupos|Kultima|Partakko|Pålsböle|Häggesböle|Haraldsby|Sarvenperä|Enklinge|Tuukkala|Huutijärvi|Kattby|Rettlahti|Kobba Klintar|Imjärvi|Vehkaperä|Önningeby|Pekanpää|Vuontisjärvi|Asemankylä|Partakoski|Mjölbolsta|Leppäkoski|Virojoki|Simosenkylä|Vakkola|Haapajärvi|Hirsilä|Ytterjeppo|Louhioja|Ängö|Liedakkala|Näljänkä|Tarinmaa|Suonikylä|Lemböte|Järvelä|Riesto|Hanhimaa|Vuorela|Isokylä|Muurahainen|Kelottijärvi|Vääksy|Porlammi|Provani|Kuggom|Unari|Jeesiö|Puhos|Hyypiö|Kovjoki|Kuomiokoski|Naamijoki|Jyddö|Turkhauta|Meltosjärvi|Grelsby|Aholanvaara|Palojoensuu|Borgboda|Dragsvik|Saukkola|Jylhämä|Kolarinsaari|Pakankylä|Sääksjärvi|Mäntlahti|Lisma|Päntäne|Juntusranta|Talvisalo|Kilpilahti|Juoksenki|Hikiä|Krookka|Sieppijärvi|Mustijoki|Karkku|Vuotso|Auttoinen|Mörskär|Marjaniemi|Kumlinge|Itäkoski|Karvio|Sundby|Lappo|Nikkilä|Mickelsö|Inha Works|Säräisniemi|Korsö|Stenskär|Taluskylä|Pankakoski|Saarenkylä|Dansbacka|Kuivajärvi|Masala|Kungsö|Huuvari|Huruksela|Fagervik|Kyröskoski|Pyterlahti|Söderby|Summa|Olhava|Jokisuu|Tuurala|Klamila|Selki|Lappohja|Billnäs|Velkala|Hiirijärvi|Muurikkala|Varjakka|Kuusa|Teuro|Svartbäck|Björkö|Törmä|Sarvikumpu|Ylike|Luoma-aho|Hirmula|Peltovuoma|Lövö|Hirvaskangas|Palojärvi|Bänö|Nuvvus|Kylmälänkylä|Toby|Finholma|Kairala|Yppäri|Lentiira|Reitkalli|Raattama|Sanda|Sundom|Maunu|Mieluskylä|Nunnanlahti|Ahonkylä|Tengeliö|Tuuri|Ahmovaara|Syvänoja|Rannankylä|Oitti|Vieki|Niinisalo|Sattanen|Kellokoski|Långbergsöda|Tesjoki|Tauvo|Kytäjä|Alaranta|Laukkoski|Turtola|Korpoström|Lusi|Visuvesi|Möksy|Ulversö|Kauhajärvi|Degerby|Ödkarby|Gesterby|Lautiosaari|Naistenmatka|Irjanne|Tapionniemi|Parola|Karperö|Kintaus|Smedsböle|Huhmari|Virpiniemi|Vaalajärvi|Parkumäki|Störsvik|Hellanmaa|Sålis|Ihode|Pohjavaara|Kaukonen|Göks|Tolsa|Hummersö|Kiipu|Keistiö|Metsäkylä|Törmänen|Kiljava|Hyrsylä|Kirveskoski|Karhiniemi|Särkisalmi|Boda|Skraatila|Paltaniemi|Liikkala|Äkäsjokisuu|Krääkkiö|Hastersboda|Rissala',
    },
    italian: {
        f: 'Francesca|Anna|Elena|Laura|Paola|Chiara|Silvia|Giulia|Elisa|Alessandra|Valentina|Daniela|Sara|Giovanna|Lucia|Federica|Cristina|Barbara|Elisabetta|Stefania|Claudia|Antonella|Roberta|Angela|Marina|Patrizia|Gabriella|Carla|Ilaria|Eleonora|Simona|Valeria|Martina|Monica|Luisa|Margherita|Caterina|Marta|Alessia|Rita|Giorgia|Alice|Beatrice|Manuela|Giuseppina|Michela|Serena|Franca|Donatella|Emanuela|Rosa|Giuliana|Irene|Teresa|Cecilia|Veronica|Adriana|Tiziana|Bianca|Cinzia|Isabella|Annalisa|Vittoria|Raffaella|Emma|Luciana|Sofia|Nicoletta|Sabrina|Benedetta|Rossella|Silvana|Arianna|Sonia|Rosanna|Simonetta|Annamaria|Nadia|Carlotta|Carmen|Sandra|Marisa|Grazia|Renata|Ada|Clara|Marcella|Enrica|Adele|Loredana|Gaia|Susanna|Camilla|Gloria|Letizia|Liliana|Mara|Carolina|Flavia|Antonietta|Graziella|Erika|Lidia|Virginia|Eva|Ida|Matilde|Giada|Linda|Lina|Maddalena|Anita|Carmela|Marianna|Antonia|Emilia|Cristiana|Mirella|Diana|Vera|Nicole|Rossana|Marzia|Agnese|Ornella|Lia|Milena|Pia|Costanza|Aurora|Ludovica|Olga|Mariangela|Elvira|Concetta|Livia|Alba|Miriam|Bruna|Lorenza|Lara|Greta|Amalia|Rachele|Katia|Piera|Jessica|Eugenia|Mariella|Erica|Elenora|Fernanda|Ivana|Elsa|Debora|Vanessa|Viviana|Sabina|Gina|Marilena|Deborah|Rosaria|Lucrezia|Fabiana|Fiorella|Assunta|Rosalba|Vincenza|Sarah|Ester|Pina|Stella|Daria|Wanda|Luigia|Romina|Clelia|Lavinia|Flora|Filomena|Amelia|Maura|Gemma|Tatiana|Adelaide|Luana|Lea|Donata|Ginevra|Gilda|Lorena|Rebecca|Licia|Elda|Elettra|Denise|Melissa|Fulvia|Dora|Fiorenza|Lucilla|Liana|Natalia|Eliana|Alberta|Ilenia|Luisella|Ambra|Pamela|Gisella|Marika|Rina|Gioia|Rosalia|Germana|Augusta|Fausta|Magda|Viola|Tina',
        m: 'Giuseppe|Francesco|Giovanni|Antonio|Mario|Luigi|Andrea|Marco|Paolo|Carlo|Alessandro|Roberto|Stefano|Alberto|Luca|Giorgio|Franco|Pietro|Massimo|Angelo|Enrico|Michele|Vincenzo|Lorenzo|Bruno|Matteo|Riccardo|Sergio|Fabio|Claudio|Salvatore|Guido|Domenico|Nicola|Federico|Davide|Maurizio|Vittorio|Aldo|Daniele|Luciano|Giulio|Giacomo|Mauro|Filippo|Renato|Simone|Piero|Umberto|Alfredo|Cesare|Fabrizio|Giancarlo|Gianni|Marcello|Raffaele|Gabriele|Enzo|Gaetano|Emilio|Gianluca|Leonardo|Gino|Tommaso|Ugo|Edoardo|Emanuele|Pasquale|Dario|Gianfranco|Eugenio|Ettore|Silvio|Massimiliano|Antonino|Alessio|Ernesto|Diego|Walter|Sandro|Armando|Mattia|Giuliano|Attilio|Valerio|Ferdinando|Adriano|Corrado|Augusto|Vito|Dino|Alfonso|Elio|Guglielmo|Felice|Lucio|Arturo|Agostino|Italo|Fausto|Nino|Ezio|Jacopo|Amedeo|Danilo|Fernando|Gennaro|Ivan|Pierluigi|Carmelo|Silvano|Sebastiano|Flavio|Dante|Rodolfo|Achille|Romano|Rocco|Nicolò|Carmine|Rosario|Fulvio|Donato|Gian|Arnaldo|David|Mirko|Cristiano|Manuel|Ferruccio|Tullio|Adolfo|Marino|Lino|Pier|Livio|Camillo|Alex|Ruggero|Ignazio|Saverio|Oreste|Ennio|Benedetto|Giampiero|Giampaolo|Daniel|Aurelio|Mariano|Ciro|Cosimo|Cristian|Egidio|Valentino|Samuele|Remo|Oscar|Emiliano|Pino|Ludovico|Tiziano|Manlio|Michael|Thomas|Antonello|Ermanno|Girolamo|Ottavio|Bernardo|Rino|Gustavo|Pio|Rinaldo|Virgilio|Michelangelo|Gerardo|Arrigo|Nello|Natale|Ivo|Giordano|Gastone|Costantino|Loris|Gilberto|Graziano|Leo|Max|Raffaello|Gianluigi|Martino|Osvaldo|Orazio|Biagio|Ivano|Raimondo|Damiano|Tito|Bartolomeo|Lamberto|Gioacchino|Alfio|Leone|Ubaldo|Ambrogio|Ercole|Battista|Pierpaolo|Romolo|Benito|Giacinto|Beniamino|Gianmarco|Orlando|Peter|Primo|Joseph|Gaspare|Gianpaolo|Piergiorgio',
        u: '',
        ff: 'Rossi|Ferrari|Bianchi|Russo|Ricci|Colombo|Romano|Giordano|Costa|Esposito|Fontana|Gallo|Martini|Mancini|Galli|Moretti|Bruno|Lombardi|Mariani|Marchetti|Rinaldi|Martinelli|Marini|Barbieri|Pellegrini|Longo|Rizzo|Greco|Fabbri|Bernardi|Serra|Monti|Gatti|Ferrara|Marino|Morelli|Farina|Cattaneo|Montanari|Benedetti|Grassi|Ferri|Silvestri|Caruso|Valentini|Donati|Vitale|Alberti|Neri|Amato|Coppola|Bernardini|Riva|Bruni|Antonelli|Negri|Bellini|Baldi|Rizzi|Baldini|Castelli|Parisi|Ferretti|Costantini|Gentile|Gori|Leonardi|Messina|Leone|Molinari|Angelini|Sala|Moro|Giannini|Innocenti|Testa|Villa|Giuliani|Mazza|Sartori|Carbone|Giorgi|Castellani|Lombardo|Martino|Guidi|Boni|Agostini|Leoni|Poli|Stella|Berti|Santoro|Basile|Zanetti|Brunetti|Bassi|Franco|Fumagalli|Bianchini|Tosi|Mori|Viola|Ricciardi|Bianco|Piazza|Mantovani|Pagano|Martelli|Locatelli|Maggi|Albanese|Rossetti|Basso|Cipriani|Ventura|Gentili|Sorrentino|Orlando|Ceccarelli|Mazzoni|Fusco|Palumbo|Guerra|Vitali|Marchi|Carta|Crespi|Sacchi|Pinto|Romeo|Spinelli|Guerrini|Volpi|Bartolini|Rosso|Pace|Palmieri|Fiore|Napoli|Ferro|Landi|Valenti|Brambilla|Ruggeri|Corti|Grossi|Rosa|Ferrero|Grimaldi|Levi|Sanna|Romagnoli|Pagani|Pellegrino|Olivieri|Bevilacqua|Tedeschi|Santini|Orlandi|Bertini|Grasso|Venturini|Lanza|Venturi|Bartoli|Rocca|Pucci|Bini|Borghi|Pozzi|Carrara|Raimondi|Villani|Magnani|Chiesa|Mari|Giusti|Serafini|Baroni|Santi|Parodi|Alfieri|Viviani|Masi|Arena|Benvenuti|Berardi|Ruggiero|Fossati|Gagliardi|Filippi|Scotti|Rota|Calabrese|Biondi|Gasparini|Bucci|Mariotti|Marconi|Barone|Cecchini|Antonini|Giovannini|Novelli|Salerno|Petrucci|Rosati|Cecchi|Pastore|Bertolini|Valente|Grillo|Monaco|Gamba|Visconti|Poggi|Ferraro|Nardi|Orsini',
        fm: '',
        places: 'Torchiagina|Anfurro|Isiata|Sessarego|Sarbia|Treggiaia|Niccioleta|Dunarobba|Bagnore|Gratacasolo|Montepetriolo|Rampazzo|Marischio|Oneglia|Vitigliano|Fastro|Montefioralle|Policastro Bussentino|Pietracuta|Calcinelli|Marina di Carrara|Montecavolo|San Bernardino|Agello|Triante|Campo Carlo Magno|Raito|Casso|Villa Verucchio|Giuliano di Lecce|Bevera|San Leonardello|Montisi|San Gregorio|Tregasio|Cisternole|Cassone di Malcesine|Specchia Gallone|Caviaga|Montiggl|Scomigo|Capitello|Fanzolo|Roversano|Groppoducale|Marola|Castelmuzio|Capo Saragnano|San Mauro|Borsano|Bratto|Casteltodino|Saalen|Cremonte|Montecodruzzo|Caneto|Cellena|Montecatini Alto|Marcianofreddo|Ridnaun|Fontignano|Pistrino|Ceratello|Luttach|Tatti|Sabbione|Gavassa|Breien|Bagni San Filippo|Leofara|Bondeno di Roncore|Tarmassia|Folgarida|Poggio Terza Armata|Lido di Dante|Pari|Gibilrossa|Rubbio|Rivere|Guadagnolo|Poiatte|Abbazia di Sassovivo|Fratticiola Selvatica|Borgo Podgora|Gaino|Geremeas|Chianale|Ferrere|Corte Sant’Andrea|La Sassa|Giglio Campese|San Cristoforo|Fossoli|Uttenheim|Locarno|Le Briccole|Piazze|Avacelli|Vinacciano|Baruffini|Capo Spartivento|Costano|Zerbio|Molinaccio|Materdomini|Rasiglia|Scavolino|Poggiolo-Salaiole|Chilivane|Giorgilorio|Vegni|Ghirlanda|Torre Pali|Pessione|Cerano|Matsch|Pianello Vallesina|Castelpoggio|Planeil|Doglio|Poggio di Sanremo|Pomaia|Comugni|Crocemosso|Collepepe|Coldirodi|Torello|Le Macchie|Redipiano|Battiferro|Traffiume|San Valentino|Avendita|Centrale|Matassino|Malcontenta|Volegno|Sureghes|Zancona|Klobenstein|Pruno|Rocciano|Capitana|Brecciarola|Ponte Caffaro|Torniella|San Prospero Parmense|Buggio|Putignano|Antona|Lido Conchiglie|Durnholz|Pereta|Appecano|Laghetto|Sant\'Elena|Le Castella|Cappella|San Marco|Lagna|Colombella|Chiavenna Landi|Gibilmanna|Trafoi|Domegliara|Giglio Castello|Lago Boracifero|Sardagna|Gufidaun|Capo Mulini|Avesa|Latzfons|Calveseglio|Alberese|Castiglione di Ravenna|Legoli|Pantanagianni|Fraioli|Laste|Binzago|Bardalone|Varigotti|Olgiasca|Trinkstein|Farnetta|Aragno|Muzza Piacentina|Sant\'Angelo|Serre di Rapolano|Alpo|Nubia|Milano Due|Marina di Massa|Baccinello|Cadarafagno|Dragonea|Grignano|Friola|Marrucheti|Rino|Rigomagno|Camaldoli|Montevitozzo|Tainate|Eggi|Vibo Marina|Campolungo|Limestre|Cannizzaro|Parona|Poggio Capanne|Fiumana|Onzato|Bagnoli|Bolgheri|Casacastalda|Artesina|Stadolina|Prissian|Buriano',
    },
    spanish: {
        f: 'María|Maria|Ana|Carmen|Marta|Isabel|Cristina|Laura|Teresa|Rosa|Pilar|Montserrat|Elena|Anna|Núria|Eva|Mercedes|Sara|Beatriz|Paula|Raquel|Carme|Alicia|Dolores|Irene|Esther|Josefa|Silvia|Patricia|Marina|Francisca|Luisa|Sandra|Blanca|Alba|Susana|Margarita|Clara|Antonia|Natalia|Sonia|Juana|Mercè|Lucía|Carolina|Mónica|Olga|Victoria|Manuela|Begoña|Gemma|Concepción|Andrea|Ainhoa|Mireia|Nuria|Josefina|Paloma|Aurora|Gloria|Elvira|Inés|Rocío|Elisa|Ángela|Laia|Amparo|Rosario|Carla|Lourdes|Nerea|Yolanda|Consuelo|Dolors|Helena|Miren|Matilde|Belén|Maite|Catalina|Miriam|Roser|Amaia|Lorena|Ángeles|Berta|Claudia|Inmaculada|Lola|Magdalena|Celia|Emma|Carlota|Emilia|Virginia|Joana|Noelia|Itziar|Soledad|Mar|Elisabet|Esperanza|Sofía|Sílvia|Ester|Amalia|Asunción|Cecilia|Marisa|Montse|Nieves|Enriqueta|Adela|Neus|Júlia|Lara|Judith|Leire|Almudena|Alejandra|Lidia|Verónica|Encarnación|Diana|Meritxell|Milagros|Adriana|Leonor|Aina|Concha|Ane|Mònica|Ruth|Leticia|Ariadna|Judit|Arantxa|Paz|Vanessa|Eugenia|Francesca|Antònia|Mariona|Amelia|Araceli|Guadalupe|Trinidad|Bárbara|Concepció|Gema|Martina|Àngels|Rita|Regina|Purificación|Glòria|Eulàlia|Marisol|Elisabeth|Sònia|Vanesa|Izaskun|Idoia|Maribel|Fátima|Vicenta|Rebeca|Gabriela|Tamara|Mariana|Lucia|Ramona|Maider|Jone|Lluïsa|Elsa|Noemí|Olatz|Joaquina|Arantza|Natividad|Estrella|Sofia|Rafaela|Edurne|Luz|Nora|Georgina|Elisenda|Aida|Fernanda|Lydia|Erika|Margarida|Ainara|Rosalía|Irati|Daniela|Felisa|Angela|Iria|Pepa|Susanna|Ascensión|Marian|Iratxe|Pepita|Micaela|Sheila|Eulalia|Estefanía|Imma|Margalida|Marga|Agnès|Flora|Amaya|Remedios|Iris|Alexandra',
        m: 'José|Manuel|Juan|Antonio|Francisco|Josep|Luis|Pedro|Joan|Carlos|Miguel|Fernando|Rafael|Javier|Jesús|Ramón|Enrique|Ángel|Vicente|Joaquín|Jordi|Francesc|David|Antoni|Eduardo|Diego|Pablo|Alberto|Daniel|Ignacio|Jaume|Santiago|Ricardo|Pere|Salvador|Emilio|Alejandro|Alfonso|Mariano|Andrés|Julio|Ramon|Jorge|Lluís|Miquel|Xavier|Jaime|Tomás|Víctor|Joaquim|Agustín|Álvaro|Gabriel|Jose|Albert|Sergio|Gonzalo|Carles|Félix|Enric|Domingo|Roberto|Felipe|Guillermo|Julián|Federico|Alfredo|Martín|Marc|César|Eugenio|Alonso|Mario|Adolfo|Nicolás|Gregorio|Óscar|Raúl|Arturo|Iñaki|Lorenzo|Rubén|Pau|Benito|Bernardo|Marcos|Sebastián|Jon|Esteban|Mikel|Eduard|Cristóbal|Jerónimo|Adrián|Iván|Rodrigo|Ernesto|Ricard|Gaspar|Andreu|Xabier|Gerardo|Vicent|Aitor|Pascual|Luís|Sergi|Oriol|Agustí|Guillem|Ignasi|Leopoldo|Fermín|Martí|Justo|Germán|Gustavo|Valentín|Eusebio|Jacinto|Mateo|Isidro|Angel|Isidoro|Borja|Isaac|Manel|Marcelino|Teodoro|Aurelio|Vicenç|Bartomeu|Matías|Jesus|Ismael|Héctor|Emili|Martin|Baltasar|Ramiro|Lucas|Blas|Dionisio|Paco|Tomàs|Oscar|Bernat|Modesto|Claudio|Augusto|Samuel|Roger|Narcís|Joseba|Gerard|Carmelo|Antón|Sebastià|Rogelio|Alexandre|Toni|Llorenç|Marià|Luciano|Armando|Xosé|Alfons|Cayetano|Pepe|Asier|Narciso|Esteve|Àngel|Faustino|Abel|Iñigo|Eloy|Iker|Cándido|Leonardo|Frederic|Camilo|Celestino|Simón|Dani|Hugo|Victoriano|Bruno|Román|Domènec|Bernardino|Santos|Melchor|Gorka|Benigno|Josu|Alex|Evaristo|Ernest|Victor|Emiliano|Artur|Constantino|Isidre|Leandro|Ander|Andoni|Adrià|Jacobo|Florencio|Cristian|Elías|Máximo|Casimiro|Ildefonso|Raimundo|Íñigo|Arnau|Felip|Benjamín',
        u: '',
        ff: 'García|Martínez|Fernández|González|López|Rodríguez|Pérez|Sánchez|Gómez|Álvarez|Ruiz|Martín|Gil|Alonso|Díaz|Moreno|Hernández|Vidal|Muñoz|Jiménez|Torres|Romero|Navarro|Vázquez|Blanco|Serrano|Suárez|Ramos|Castro|Domínguez|Iglesias|Ortega|Sanz|Delgado|Ortiz|Rubio|Morales|Soler|Molina|Serra|Núñez|Ramírez|Lozano|Puig|Marín|Otero|Peña|Martí|Grau|Garcia|Méndez|Calvo|Vila|Prieto|Santos|Martin|Costa|Pascual|Rey|Bosch|Casas|Roca|Ibáñez|Campos|Arias|Herrero|Pons|Durán|Mas|Gallego|Pujol|Font|Varela|Aguilar|Nieto|Cano|Flores|Medina|Lorenzo|Franco|Martinez|Pardo|Pastor|Velasco|Giménez|Díez|Carrasco|Castillo|Roig|Guerrero|Caballero|Montero|Riera|Cruz|Sala|Herrera|Cortés|Aguirre|Abad|Soto|Rodriguez|Blasco|Bonet|Crespo|Rovira|Rivas|Coll|Segura|Escudero|Vega|Márquez|Rico|Carbonell|Ribas|Galán|Esteban|Conde|Mora|Menéndez|Bravo|Ros|Salazar|Guerra|Silva|Carreras|León|Valls|Miranda|Merino|Palacios|Arroyo|Vives|Vicente|Quintana|Nadal|Bueno|Cabrera|Pereira|Oliver|Montes|Reyes|Losada|Soriano|Redondo|Comas|Duran|Solé|Casado|Andreu|Gallardo|Espinosa|Pla|Sáez|Benito|Agirre|Barceló|Hidalgo|Zabala|Salas|Carmona|Rivero|Ríos|Izquierdo|Robles|Domènech|Moya|Marco|Camps|Planas|Salvador|Domingo|Esteve|Bilbao|Codina|Sancho|Ballester|Cuesta|Aparicio|Piñeiro|Villanueva|Andrés|Benítez|Santiago|Carrera|Giner|Marcos|Ventura|Pacheco|Aguilera|Beltrán|Valverde|Ballesteros|Zamora|Lara|Llorente|Vargas|Capdevila|Casanovas|Barreiro|Alba|Miralles|Ybarra|Santana|Garriga|Fernandez|Velázquez|Lopez|Amat|Bernal|Aranda|Colomer|Fuster|Boix|Camacho|Mateo|Cardona|Paz|Vallejo|Busquets|Parra',
        fm: '',
        places: 'Nogueira|Luanco|Calavero|Cabanastrabazas|Sellañu|Aguillón|Serán|Obanza|Arbazal|Trasobares|Barzanaḷḷana|Fondosdevilla|Xixón City|Laderas de Morana|Ḷḷuarca|Ordial|Torremenga|Insierto|Les Portielles|Nogueiróu|Os Galiñeiros|Cabanaquinta|Montagudu|Llamas|Degaña|Tresanu|Argul|Sorriba|Santalla|La Veiga|Andayón|Arroxu|Selgas de Baxu|Aso de Sobremonte|Galisteo|Silvón|La Figar|El Solanillo|El Canedo|Buisán|Los Roques|Cabanela|Sanzo|Barrado|Bebares|Tiebas|Orbeye|Arroyo Cerezo|El Collado|Villavieja de Muñó|Arguiol|Valdelafaya|Palla|Labaso|El Trobal|Vilarrasa|San Esteban|Beuntza-Larrea|Colunga|Castandiello|Pendia|Castillo de Tiscar|Rubieira|Narbarte|Vilaxoán|Santiago|Pambléi|Arandoxo|El Táranu|Busturniegu|Cavandi|Cela|Zurita|Reondo|Redondela|Roxíos|Celango|Navascués|Lindigún|Francos|Veigafriosa|Rimayor|Bances|Fonciello|Brañavara|Grandas de Salime|Fresnosa|Brualla|Cebia|Ateca|Zarréu|Les Carangues|Os Niseiros|El Cuetu Aleos|Posadas|Santa Marta|Ribadesella|La Brañueta|Taúxu|Los Escalones|Tinéu|Oubías|Nava|Zahora|Villamexán|Palm-Mar|Santa Mariña|Espinéu|Froseira|Os Villares|Carceda|Vallmanya|Foxos|Axelán|Ajuy|La Vega|Cueva|Pedernal|Corián|Fasnia|Tauste|La Pola|Les|Mon|Malneira|As Viñas|Peñalosa|El Meruxal|Bango|Hiriberri Arakil|Murillo de Llena|Baríndano|Torió|San Brismu|Brañadesella|Padraira|El Cotillo|Sádaba|Puebla de Argeme|Foyéu|Repolles|El Campu|Barrionovo|Silvarronda|Rodors|Grandiella|Valsiréu|Llendigresia|Villaviciosa|El Calderu|Veri|Cimiano|Vilarín|Nieves|Pielgos|Cartaojal|Las Eras|Moldes|Viobes|Benissili|Ḷḷavandera|Pandieḷḷu|Castellón Alto|Refoxos|El Malagón|Ḥueyo|la Baells|Guargacho|Llaeces|Oteru|Los Fornos|Carriles|Vilabriye|Sumión de Baxu|La Matea|Moriana|Piñeira|Granda|Con|Proaza|Xinestaza|La Lloraza|Llosoiro|Candás|La Durera|Bárzana|Sarzol|Vale|Ferrerons|Louteiro|Llanes|Cuacos de Yuste|Folgueras|La Coronada|Silviella|Gargantá|Os Teixóis|Ixena|La Ortigosa|Fontescavadas|El Caroceiro|Buspol|Cogullada|La Miariega|Vilanova|Valín|Augüeirina|Llugarnovo|Agüera|La Planadera|Sobrepiedra|Almizaraque|Puntalón|Samartín de Beduléu|Leiras|Veiga|Montes de Luna|La Naya|Llanurrozu|As Tingas',
    },
    latin_american: {
        f: 'María|Ana|Patricia|Rosa|Laura|Claudia|Cecilia|Carmen|Gabriela|Carolina|Alejandra|Andrea|Maria|Adriana|Isabel|Beatriz|Silvia|Daniela|Susana|Cristina|Alicia|Mariana|Elena|Mónica|Teresa|Diana|Elizabeth|Gloria|Margarita|Mercedes|Luz|Martha|Sandra|Natalia|Paula|Paola|Victoria|Liliana|Marcela|Sofía|Graciela|Lucía|Fernanda|Inés|Verónica|Valeria|Marta|Guadalupe|Rocío|Camila|Sara|Juana|Luisa|Milagros|Esther|Carla|Norma|Olga|Karina|Catalina|Sonia|Rosario|Josefina|Karen|Virginia|Raquel|Valentina|Elsa|Lorena|Karla|Jessica|Blanca|Yolanda|Marina|Angélica|Lourdes|Nancy|Ximena|Florencia|Elisa|Vanessa|Edith|Irma|Alexandra|Gladys|Francisca|Clara|Irene|Pilar|Consuelo|Nelly|Paulina|Elvira|Ruth|Ángela|Eugenia|Magdalena|Soledad|Nora|Nicole|Hilda|Julieta|Aurora|Leonor|Miriam|Roxana|Erika|Dolores|Romina|Emilia|Tatiana|Pamela|Viviana|Luciana|Eva|Estela|Mariela|Leticia|Bárbara|Katherine|Fabiola|Agustina|Flor|Manuela|Eliana|Melissa|Dora|Amelia|Silvana|Marisol|Brenda|Emma|Ingrid|Violeta|Antonia|Judith|Rebeca|Delia|Lucia|Josefa|Noemí|Mary|Michelle|Celia|Lidia|Jacqueline|Maribel|Jimena|Matilde|Amanda|Maritza|Constanza|Fiorella|Sofia|Rita|Mayra|Esperanza|Ivonne|Mabel|Evelyn|Doris|Bertha|Nadia|Cynthia|Amalia|Micaela|Alma|Georgina|Lucy|Juliana|Belén|Paloma|Lina|Macarena|Marisa|Regina|Ofelia|Marlene|Javiera|Celeste|Jenny|Mirta|Enriqueta|Gisela|Adela|Delfina|Martina|Lucila|Alessandra|Olivia|Lilia|Wendy|Myriam|Iris|Veronica|Giovanna|Ariana|Isabella|Noelia|Magaly|Berta|Helena|Fanny|Angela|Liz|Janet|Francesca|Estefanía|Geraldine|Tamara|Aída|Johanna|Silvina|Nélida|Flavia|Fabiana|Monica|Amparo|Betty|Anita',
        m: 'José|Carlos|Luis|Juan|Jorge|Manuel|Francisco|Eduardo|Alberto|Antonio|Fernando|Enrique|Alejandro|Pedro|Miguel|Ricardo|Roberto|Daniel|Guillermo|Pablo|Mario|Diego|Rafael|Julio|Raúl|Javier|Jesús|Andrés|Alfredo|Héctor|César|Sergio|Gustavo|Víctor|Martín|Nicolás|Gabriel|David|Santiago|Ernesto|Arturo|Ángel|Oscar|Hugo|Jaime|Felipe|Ignacio|Ramón|Federico|Rodrigo|Gonzalo|Marcelo|Emilio|Alfonso|Armando|Mariano|Sebastián|Rodolfo|Agustín|Augusto|Rubén|Tomás|Mauricio|Joaquín|Óscar|Hernán|Humberto|Matías|Vicente|Adolfo|Gerardo|Claudio|Leonardo|Germán|Lucas|Horacio|Omar|Cristian|Marco|Esteban|Marcos|Salvador|Walter|Julián|Álvaro|Iván|Félix|Franco|Domingo|Bernardo|Patricio|Osvaldo|Orlando|Adrián|Alexander|Ariel|Néstor|Leandro|René|Luciano|Eugenio|Edgar|Maximiliano|Alonso|Ezequiel|Jonathan|Alexis|Gregorio|Camilo|Samuel|Victor|Benjamín|Rolando|Gastón|Fabián|William|John|Aldo|Facundo|Lorenzo|Nelson|Abel|Gilberto|Leopoldo|Octavio|Emiliano|Bruno|Edgardo|Mauro|Moisés|Elías|Mateo|Aníbal|Jose|Ramiro|Alan|Ismael|Kevin|Norberto|Joel|Alex|Isaac|Edwin|Henry|Edmundo|Rogelio|Abraham|Leonel|Aurelio|Paul|Oliver|Máximo|Martin|Oswaldo|Freddy|Cristián|Angel|Damián|Richard|Sebastian|Guido|Efraín|Renato|Dante|Fabio|Nicolas|Cristóbal|Michael|Erick|Hector|Justo|Israel|Fidel|Lucio|Andres|Benito|Segundo|Jhon|Reynaldo|Frank|Jean|Saúl|León|Emanuel|Enzo|Valentín|Wilfredo|Tito|Matias|Jairo|Rómulo|Ivan|Ronald|Pascual|Robert|Hernando|Teodoro|Brian|Roger|Lautaro|Wilson|Emmanuel|Silvio|Simón|Román|Clemente|Marcelino|Max|Eusebio|Lázaro|Jacinto|Américo|Genaro|Nahuel|Adrian|Giovanni|Bryan|Brayan|Fausto|Ulises',
        u: 'Trinidad|Francis|Salomé|Karim|Renee',
        ff: 'González|García|Martínez|López|Rodríguez|Pérez|Fernández|Hernández|Sánchez|Díaz|Gómez|Torres|Ramírez|Castro|Flores|Álvarez|Castillo|Rojas|Romero|Herrera|Ruiz|Vargas|Morales|Moreno|Muñoz|Ramos|Mendoza|Silva|Salazar|Medina|Jiménez|Reyes|Aguilar|Delgado|Soto|Guzmán|Aguirre|Cruz|Acosta|León|Chávez|Suárez|Molina|Ortiz|Vásquez|Espinoza|Vega|Figueroa|Bravo|Contreras|Guerrero|Núñez|Ortega|Rivas|Palacios|Peña|Campos|Vidal|Navarro|Blanco|Méndez|Martinez|Valencia|Rodriguez|Márquez|Miranda|Cabrera|Arias|Calderón|Alvarado|Pacheco|Bustamante|Guerra|Escobar|Estrada|Franco|Paredes|Domínguez|Sandoval|Salas|Gil|Carrillo|Cárdenas|Guevara|Luna|Parra|Hurtado|Correa|Villanueva|Saavedra|Valenzuela|Mora|Carrasco|Ochoa|Zapata|Maldonado|Tapia|Espinosa|Uribe|Cáceres|Quispe|Ríos|Lozano|Castañeda|Ayala|Vergara|Salinas|Andrade|Camacho|Caballero|Osorio|Pinto|Acuña|Vázquez|Santos|Peralta|Gonzales|Villegas|Mejía|Ponce|Diaz|Serrano|Barrios|Meza|Velasco|Rubio|Acevedo|Alarcón|Montoya|Alonso|Valdés|Arce|Mosquera|Velásquez|Godoy|Hidalgo|Palma|Cano|Beltrán|Barrera|Becerra|Quintero|Ávila|Prieto|Cornejo|Huerta|Gallardo|Restrepo|Gonzalez|Montes|Arroyo|Padilla|Quintana|Angulo|Rossi|Rivero|Varela|Huamán|Orozco|Ojeda|Robles|Rosales|Benavides|Perez|Duarte|Giménez|Lara|Gálvez|Ibarra|Cortés|Jaramillo|Otero|Lopez|Garcia|Ramirez|Dávila|Castellanos|Prado|Arango|Paz|Durán|Alfaro|Pizarro|Villalobos|Cisneros|Tovar|Aguilera|Arenas|Olivares|Alvarez|Barreto|Jara|Toledo|Montero|Trujillo|Zambrano|Córdova|Pineda|Zárate|Murillo|Hernandez|Galindo|Marín|Palomino|Sanchez|Bernal|Villa|Vélez|Ledesma|Carrera|Quiroga|Costa|Quiroz|Pardo|Carranza|Cuevas|Navarrete|Mena|Pereira|Garza',
        fm: '',
        places: 'Surgidero de Batabanó|Moquella|El Pescadero|Lobitos|Hatuncolla|Caigua|Huambo|Divisadero|Tacubaya|Pampas Grande|Pueblo Nuevo|Cojedes|El Totoral|Aguada de Moya|Pichari|Lagunas|Veinte de Junio|Villa Trinidad|Fortín Lugones|San Juan Bautista|Villa Escolar|Conococha|Orcopampa|Ahuac|Bigote|Bernal|Monte Hermoso|Ocongate|Ranrahirca|Huaricanga|Villa Elisa|Teresén|San Antonio|El Pilar|Comallo|Villa Salvación|Huasquillay|Corire|Ladrilleros|El Castaño|Tolosa|Moho|Villa Tacora|Ambrosio|Caicara de Maturín|Suaqui|Yanas|Huaviña|Campoverde|Chiapa|Monte Dinero|Incahuasi|Chavín de Huántar|Camacho de Arriba|Rancho Guerrero|Taguayabón|Villa San Lorenzo|La Pampa|Kavanayén|El Chaparro|Jimbe|Checacupe|Pausa|Las Palmas|Manajanabo|Santa Ana|Chuquibambilla|Berlín|Pucará|López|Ensenada Blanca|Kimbiri|Tezanos Pinto|Chincheros|La Huaca|San Vicente Yogodoy|Sicaya|Anta|Estación Escriña|Cerro Azul|Pampas de Hospital|Indiana|Querobamba|Lacanjá Chansayab|Chiu Chiu|El Salto|Cepe|San Francisco|Churin|El Álamo|Isabela de Sagua|Santo Domingo|Chomedahue|Haquira|Ccatca|Magdalena|Gowland|Quechula|Riacho Negro|Moruy|La Cal|Chaguaramas|El Shadai|Cumbo|Huaylillas|El Jícaro|Huancaya|Buena Vista|Sicchez|Isluga|Santo Tomás Ajusco|Los Charcos|Buchadó|Tungasuca|Lucre|Tuinicú|Huintil|La Joya|Caleta Buena|Fitz Roy|Puerto Rico|Huatacondo|Ilabaya|Banco Payaguá|Aguas Verdes|Ichupampa|Juraguá|Belén|Villa Baviera|La Nueva Era|San Carlos|Taray|Colcha|Agote|Sangarará|Quince Mil|Veinte de Septiembre|El Campo Chila|Kumarakapay|La Chiripa|El Ranchito|Maroa|Rinconada|Guatapé|Topes de Collantes|Punta de Bombón|Michoacán de Ocampo|Quiquijana|Usquil|San Cipriano|Villa de Acala|Canoa|Paruima|Caratacua|Tambobamba|Tiquihua|Combapata|Huaquirca|Pedro Molina|San Sebastián|Ahila|Paso Real|Guama|Orurillo|Casa Nueva|Carlos Keen|Tapay|Carhuac|El Valle|Colonia Sarmiento|Carhuamayo|La Pareja|Aragua de Maturín|Siete Palmas|Mariápolis-Caquetá|Uribelarrea|Tisco|Cocachacra|Andagua|Maimará|Santa Teresita|San Javier|Pueblo Viejo|Sibayo|Jequetepeque|Mataje|Villa Tehuelches|El Vínculo|Durango|Huampami|San Gregorio Atlapulco|Oropesa|Comandante Andresito|Lenga|Coporaque|Saylla|Domselaar|Loma de Carretas|Picsi|Vuelta Grande|La Peca|Buenos Aires|Canning|Nirgua|Palcamayo|Gorgor|Temucuicui|Enquelga|Farellones|Pozo de Maza|Rancho Veloz|Villa Hidalgo|Uakukos|Guardatinajas|Familia Lizárraga|La Lomita|Mucuchíes|Bolívar|Chapiquilta|General Almada',
    },
    portuguese: {
        f: 'Maria|Ana|Mariana|Fernanda|Cristina|Joana|Isabel|Helena|Beatriz|Paula|Patrícia|Adriana|Juliana|Carla|Rita|Carolina|Vera|Renata|Sandra|Daniela|Teresa|Cláudia|Gabriela|Catarina|Raquel|Regina|Marta|Aline|Laura|Bruna|Vanessa|Sofia|Sara|Margarida|Luciana|Camila|Marina|Claudia|Alice|Rosa|Márcia|Denise|Inês|Anna|Cristiane|Susana|Lúcia|Marcia|Patricia|Manuela|Diana|Bárbara|Larissa|Amanda|Luísa|Bianca|Júlia|Sonia|Tatiana|Alexandra|Francisca|Silvia|Carmen|Luana|Clara|Elisa|Alessandra|Luiza|Leonor|Roberta|Andreia|Flávia|Viviane|Filipa|Jéssica|Angela|Letícia|Priscila|Miriam|Fabiana|Solange|Barbara|Aparecida|Fátima|Tânia|Eliana|Rafaela|Lucia|Mônica|Carol|Célia|Simone|Elaine|Olga|Elizabeth|Luisa|Cecilia|Caroline|Karina|Madalena|Eliane|Giovanna|Sônia|Ângela|Monica|Leila|Isabela|Mafalda|Marisa|Marlene|Suzana|Débora|Edna|Rosana|Natália|Andréa|Adelaide|Silvana|Camilla|Sílvia|Marcela|Jessica|Sarah|Marília|Valéria|Liliana|Amélia|Vânia|Irene|Eduarda|Mara|Flavia|Michelle|Erika|Thaís|Antonia|Lourdes|Andrea|Elza|Vitória|Andressa|Norma|Sabrina|Thais|Lorena|Tereza|Lia|Danielle|Emília|Dulce|Eva|Eunice|Natalia|Lara|Carina|Cecília|Giulia|Gisele|Ruth|Kátia|Monique|Leticia|Cátia|Graça|Telma|Victoria|Ligia|Kelly|Daniele|Isabella|Hilda|Karen|Mayara|Jane|Anabela|Mónica|Filomena|Rute|Sylvia|Sheila|Jacqueline|Yara|Katia|Lívia|Matilde|Dora|Anita|Priscilla|Ingrid|Cristiana|Clarice|Heloísa|Rosângela|Vivian|Paola|Martha|Selma|Conceição|Alda|Celina|Gilda|Erica|Isadora|Esther|Elsa|Berta|Wanda|Mary|Joyce|Roseli|Milena|Lilian|Micaela|Nicole|Olivia|Alzira|Clarissa|Karla|Sueli|Christina',
        m: 'José|João|Carlos|Francisco|Paulo|Pedro|Antônio|Manuel|António|Antonio|Fernando|Luís|Luiz|Ricardo|Jorge|Joaquim|Eduardo|Marcelo|Marcos|Bruno|André|Alexandre|Jose|Roberto|Rodrigo|Mário|Miguel|Henrique|Rafael|Sérgio|Daniel|Augusto|Guilherme|Lucas|Alberto|Rui|Felipe|Gabriel|Luis|Fábio|Renato|Gustavo|Leonardo|Tiago|Alfredo|Thiago|Marco|Leandro|Diogo|Nuno|Álvaro|Sebastião|Júlio|Márcio|Geraldo|Hugo|Luciano|Raimundo|Artur|Victor|Diego|Edson|Matheus|Armando|David|Rogério|Fabio|Bernardo|Anderson|Nelson|Walter|César|Mario|Mauro|Ronaldo|Gilberto|Celso|Sergio|Filipe|Adriano|Wilson|Cláudio|Domingos|Maurício|Jaime|Claudio|Flávio|Alex|Afonso|Vicente|Raul|Frederico|Arnaldo|Vítor|Milton|Hélio|Douglas|Samuel|Joao|Arthur|Osvaldo|Benedito|Vitor|Rubens|Vasco|Gonçalo|Orlando|Ivan|Caio|Marcio|William|Humberto|Ernesto|Cristiano|Julio|Sandro|Tomás|Danilo|Elias|Wellington|Jean|Vinicius|Marcus|Oscar|Silvio|Igor|Vinícius|Mateus|Rodolfo|Zé|Wagner|Reinaldo|Gilson|Renan|Ângelo|Joel|Alan|Duarte|Adolfo|Flavio|Jefferson|Edgar|Bento|Jair|Andre|Ruy|Gerson|Murilo|Ivo|Oliver|Emerson|Cândido|Abel|Chico|Mauricio|Agostinho|Inácio|Alcides|Fabiano|Oswaldo|Evandro|Raphael|Alessandro|Emanuel|Lauro|Adilson|Pablo|Reginaldo|Michel|Heitor|Robson|Gilmar|Cesar|Arlindo|Waldemar|Otávio|Américo|Washington|Jonas|Newton|Nilton|Lúcio|Angelo|Moacir|Ademir|Rogerio|Fausto|Caetano|Fabrício|Léo|Aníbal|Gil|Adalberto|Olivério|Waldir|George|Salvador|Charles|Leopoldo|Aldo|Nilson|Severino|Jairo|Wesley|Moisés|Nélson|Sílvio|Edmundo|Patrick|Max|Clóvis|Hélder|Juliano|Sidney|Edgard|Jacinto|Leonel|Cássio|Ary|Eurico',
        u: 'Duda|Dany|Gonzaga|Danny',
        ff: 'Silva|Alves|Santos|Pereira|Oliveira|Ferreira|Costa|Martins|Rodrigues|Lima|Ribeiro|Gomes|Fernandes|Gonçalves|Lopes|Machado|Dias|Almeida|Soares|Rocha|Pinto|Carvalho|Barbosa|Teixeira|Cardoso|Nunes|Vieira|Monteiro|Ramos|Araújo|Marques|Andrade|Borges|Reis|Souza|Campos|Sousa|Castro|Guimarães|Mendes|Pinheiro|Cunha|Moreira|Neto|Leite|Freitas|Neves|Nogueira|Duarte|Azevedo|Fonseca|Nascimento|Cruz|Coelho|Miranda|Rosa|Pires|Barros|Correia|Magalhães|Moura|Tavares|Melo|Maia|Braga|Amaral|Santana|Filho|Figueiredo|Brito|Aguiar|Barreto|Carneiro|Faria|Pacheco|Matos|Morais|Torres|Vasconcelos|Menezes|Abreu|Simões|Macedo|Freire|Franco|Amorim|Batista|Sampaio|Cabral|Garcia|Coutinho|Queiroz|Mota|Guedes|Brandão|Baptista|Medeiros|Viana|Corrêa|Antunes|Albuquerque|Paiva|Silveira|Bastos|Chaves|Mello|Sá|Guerra|Leal|García|Bueno|Moraes|Conceição|Lobo|Dantas|Pimentel|Barroso|Branco|Couto|Mendonça|Gama|Vidal|Botelho|Saraiva|Xavier|Lourenço|Jorge|Müller|Valente|Camargo|Prado|Lemos|Esteves|Leitão|Cordeiro|Bittencourt|Cavalcanti|Gil|Marinho|Cerqueira|Peixoto|Henriques|Rossi|Schmidt|Afonso|Lucas|Lacerda|Ventura|Leão|Rebelo|Ramalho|Pimenta|Júnior|Santiago|Gouveia|Trindade|Farias|Bezerra|Moreno|Fraga|Câmara|Pessoa|Veiga|Ferrari|Guerreiro|Domingues|Assis|Passos|Mesquita|Mascarenhas|Becker|Vargas|Galvão|Maciel|Salles|Loureiro|Pinho|Vicente|Lisboa|Ferraz|Bento|Godinho|Coimbra|Toledo|Furtado|Porto|Junior|Amaro|Gaspar|Bandeira|Chagas|França|Rezende|Rego|Caetano|Serra|Noronha|Araujo|Diniz|Alencar|Lins|Teles|Arruda|Dutra|Siqueira|Portela|Souto|Muniz|Vianna|Bernardo|Raposo|Ávila|Nobre|Aragão|Rangel|Sobral|Camacho|Roque|Delgado|Jardim',
        fm: '',
        places: 'Sobreda|Constantim|Lumiar|Friande|Senhorim|Rogil|Ponte de Lima|Santar|Boalhosa|Alvadia|Bombarral|Alvalade|Arrouquelas|Vale de Figueira|Barcelinhos|Ansiães|Amor|Azoia de Baixo|Pereiro|Vinhais|Genísio|Penajóia|Ourentã|Cadima|Vilela do Tâmega|Soalhães|Areosa|Sé|Bunheiro|Abragão|Vagos|Cardigos|Sarzeda|Graça|Vizela|Santo Tirso|Penela da Beira|Aldeia Viçosa|Airó|Sul|Aguada de Baixo|Salsas|Coelhoso|Avidos|Posto Santo|Pelariga|Santiago de Besteiros|Laras|Mouraz|Friestas|Candosa|Abela|Vela|Arca|Pepim|Cervos|Covas do Rio|Pinheiros|Baleizão|Tondela|Farminhão|Carvalhal Benfeito|Azurara|Vil de Souto|Ribeira Brava|Ferreiros de Tendais|Molelos|Celas|Sapardos|Outeiro Seco|Torre do Pinhão|Alvorninha|Campia|Vila da Rua|Póvoa de Lanhoso|Chão de Couce|Benfeita|Penalva|Alvendre|Vilar de Ferreiros|Gonçalo|Pedrouços|Valhelhas|Fundada|Quintela|Corroios|Macedo de Cavaleiros|Amora|Moreiras|Arcas|Modelos|Serrazes|Freixinho|Escalos de Baixo|Aguieira|Meixomil|Serzedo|Barrô|São Nicolau|Odivelas|Roios|Paradinha|Vieira do Minho|Mundão|Escalhão|Lajeosa do Dão|Boqueirão|Santa Olímpia|Cerva|Junqueira|Vilar Seco|Estela|Oliveira|Ervidel|Pegões|Avelãs da Ribeira|Cercosa|Vila Garcia|Gafanha da Encarnação|Penela|Fradizela|Abreiro|Tebosa|Alpedrinha|Beça|Boelhe|Sobral da Serra|Vilela|Saldanha|Gostei|Boliqueime|Anreade|Bigorne|Achete|Cumbuco|Monsul|Vimeiro|Celavisa|Tendais|Refontoura|Borba de Montanha|Samaiões|Santo Amaro|Seia|Baiões|Fontelas|Soutelinho da Raia|Arrabal|Cujó|Dornelas|Olival|Vila Caiz|Currelos|Alqueidão da Serra|Penedono|Barra do Una|Ardãos|Carnide|Santo Isidoro|São Paio|Meia Via|Santiago|Mamouros|Carreira|Embaú|Ribeira Branca|Aldeia de Nacomba|Podentes|Sezures|Codesseiro|Ruivães|Castelo de Penalva|Erada|Lamosa|Água Longa|Sanguinheira|Moimenta da Beira|Agualonga|Água Formosa|Alvites|Candal|Águas Boas|Ermida|Vale de Cambra|Vila Ruiva|Souto|Casas do Soeiro|Mozelos|Zoio|Castedo|Bairro|Grijó|São Cipriano|Sezelhe|Cacilhas|Sejães|Baião|Paços de Vilharigues|Gaifar|Ariz|Talhas|Fiães do Tâmega|Modivas|Alandroal|Serra Comprida|Cabeceiras de Basto|Lobão da Beira|Videmonte|Sazes do Lorvão|Costa|Encarnação|Orgens|Gandra|Secarias|Picão|Adorigo|Nave de Haver|Azurém|Mogadouro|Carvoeiro',
    },
    west_slavic: {
        f: 'Maria|Anna|Ewa|Katarzyna|Małgorzata|Barbara|Agnieszka|Joanna|Zofia|Magdalena|Elżbieta|Krystyna|Jadwiga|Aleksandra|Monika|Helena|Marta|Irena|Janina|Teresa|Dorota|Danuta|Halina|Jana|Beata|Jolanta|Wanda|Karolina|Grażyna|Hanna|Alicja|Agata|Eva|Iwona|Urszula|Bożena|Renata|Zuzana|Justyna|Paulina|Natalia|Izabela|Kateřina|Stanisława|Hana|Olga|Lucie|Dominika|Petra|Tereza|Lenka|Marie|Martina|Stefania|Michaela|Veronika|Aneta|Józefa|Sylwia|Lidia|Gabriela|Barbora|Alena|Alina|Kamila|Marianna|Ivana|Marzena|Markéta|Kazimiera|Lucyna|Kinga|Antonina|Edyta|Zuzanna|Aniela|Bronisława|Emilia|Jitka|Weronika|Věra|Mirosława|Andrea|Ewelina|Mária|Wiesława|Patrycja|Wiktoria|Władysława|Klára|Daniela|Ilona|Eugenia|Dana|Nikola|Dagmar|Martyna|Mariola|Milena|Eliška|Izabella|Genowefa|Pavla|Klaudia|Anita|Sabina|Jarmila|Regina|Czesława|Daria|Katarína|Nina|Romana|Karolína|Kristýna|Henryka|Lucia|Ludwika|Jaroslava|Michalina|Simona|Łucja|Maja|Radka|Blanka|Jiřina|Leokadia|Adéla|Bogumiła|Magda|Aldona|Alexandra|Ludmila|Marcela|Šárka|Sandra|Cecylia|Iva|Miroslava|Bogusława|Tatiana|Dagmara|Róża|Denisa|Zdeňka|Rozalia|Marlena|Iveta|Milada|Adriana|Pavlína|Waleria|Eliza|Diana|Ludmiła|Tamara|Linda|Zdzisława|Angelika|Libuše|Apolonia|Laura|Klara|Eleonora|Alžběta|Adela|Alice|Soňa|Zdenka|Celina|Karina|Sára|Oliwia|Julita|Bogna|Vlasta|Natálie|Kristina|Zdena|Kristína|Liliana|Violetta|Sara|Elwira|Vendula|Vladimíra|Miriam|Božena|Renáta|Gertruda|Naděžda|Anežka|Silvia|Honorata|Matylda|Štěpánka|Kornelia|Kaja|Brygida|Anastazja|Stanislava|Klementyna|Mieczysława|Aurelia|Malwina|Jagoda|Karin|Elena|Erika|Amelia|Sonia|Růžena|Paula|Mira|Emma|Julie|Zora|Edita|Ema|Walentyna',
        m: 'Jan|Andrzej|Stanisław|Jerzy|Józef|Piotr|Tadeusz|Marek|Krzysztof|Adam|Tomasz|Michał|Wojciech|Kazimierz|Paweł|Zbigniew|Władysław|Jiří|Henryk|Janusz|Marian|Jacek|Petr|Antoni|Maciej|Marcin|Martin|Ryszard|Jakub|Roman|Stefan|Grzegorz|Franciszek|Mieczysław|Aleksander|Tomáš|Pavel|Zygmunt|Edward|Robert|Josef|Witold|Karol|Michal|Łukasz|Jaroslav|Zdzisław|Włodzimierz|Jarosław|Dariusz|Czesław|Leszek|Mariusz|Rafał|František|Mirosław|Miroslav|Vladimír|Wiesław|Milan|Wacław|Zdeněk|Sławomir|Eugeniusz|Karel|Václav|Daniel|Artur|Bolesław|Przemysław|Mateusz|Peter|David|Bronisław|Ludwik|Bogdan|Lukáš|Waldemar|Leon|Filip|Ivan|Wiktor|Ondřej|Ladislav|Bartosz|Kamil|Bogusław|Jozef|Feliks|Ján|Lech|Stanislav|Szymon|Julian|Dominik|Edmund|Konrad|Mikołaj|Ignacy|Sebastian|Rudolf|Bartłomiej|Radosław|Arkadiusz|Zenon|Juliusz|Romuald|Wincenty|Vojtěch|Bohdan|Alfred|Cezary|Antonín|Igor|Radek|Ireneusz|Emil|Damian|Juraj|Dawid|Miloš|Adolf|Richard|Aleš|Lucjan|Maksymilian|Hubert|Konstanty|Bernard|Adrian|Dušan|Štefan|Jaromír|Patrik|Pavol|Libor|Miloslav|Ivo|Michael|Matěj|Oldřich|Patryk|Leopold|Sylwester|Alojzy|Jindřich|Krystian|Kacper|Viktor|Teodor|Radim|Samuel|Norbert|Vlastimil|Leonard|Štěpán|Marián|Andrej|Bohumil|Szczepan|Lubomír|Eduard|Vít|Gustaw|Alexander|Marcel|Luboš|Wilhelm|Bogumił|Gabriel|Walenty|Matej|Anton|Alfons|Lesław|Seweryn|Oskar|Teofil|Róbert|Luděk|Florian|Błażej|Joachim|Olgierd|Albert|Hieronim|Ľubomír|Boris|Zbyněk|Marceli|Joseph|Benedykt|Alois|Otakar|Dalibor|Tibor|Miłosz|Ondrej|Ernest|Fryderyk|Rajmund|Remigiusz|Walerian|Ferdynand|Sergiusz|Gerard|Bohuslav|Šimon|Matúš|Albin|René|Vítězslav|Rostislav|Radovan|Augustyn|Yaroslav|Vladislav|Otto|Jędrzej|Maurycy',
        u: 'Angel',
        ff: 'Kowalska|Dąbrowska|Szymańska|Kamińska|Kozłowska|Zielińska|Jankowska|Kwiatkowska|Piotrowska|Nowakowska|Nowicka|Sokołowska|Grabowska|Michalska|Sadowska|Lewandowska|Pawłowska|Jaworska|Rutkowska|Ostrowska|Witkowska|Nováková|Górska|Tomaszewska|Jabłońska|Jasińska|Majewska|Sawicka|Domańska|Zalewska|Baranowska|Krajewska|Jakubowska|Szczepańska|Malinowska|Novotná|Zawadzka|Lipińska|Godlewska|Olszewska|Adamska|Leszczyńska|Wróblewska|Czarnecka|Gajewska|Sikorska|Kalinowska|Dvořáková|Wolska|Krzyżanowska|Maciejewska|Chojnacka|Chmielewska|Michałowska|Sosnowska|Wasilewska|Janicka|Kašparová|Janiszewska|Borowska|Kucharska|Romanowska|Kowalewska|Żukowska|Nowacka|Svobodová|Bukowska|Małecka|Markowska|Zakrzewska|Wierzbicka|Bieńkowska|Krzemińska|Marcinkowska|Kuczyńska|Sowińska|Lisowska|Laskowska|Veselá|Barańska|Przybylska|Zajączkowska|Dobrowolska|Milewska|Winiarska|Jastrzębska|Ziółkowska|Pokorná|Górecka|Karpińska|Żebrowska|Zaleska|Czerwińska|Konieczna|Biernacka|Brzozowska|Rybicka|Guzik|Królikowska|Andrzejewska|Bogucka|Turska|Matuszewska|Skowrońska|Trojanowska|Lewicka|Ciesielska|Dudzińska|Paszkowska|Muszyńska|Piasecka|Němcová|Procházková|Komorowska|Piekarska|Wilczyńska|Wrońska|Zabłocka|Gołębiowska|Strzelecka|Fialová|Horáková|Černá|Jelínková|Urbańska|Rudnicka|Bielecka|Grzybowska|Orłowska|Popławska|Jezierska|Roszkowska|Dębska|Zemanová|Čechová|Janowska|Jędrzejewska|Cichocka|Kurowska|Majkowska|Różycka|Świderska|Szczęsna|Paprocka|Cybulska|Drozdowska|Bielawska|Sedláčková|Malá|Czyżewska|Śliwińska|Morawska|Maliszewska|Świątkowska|Nawrocka|Konarska|Orzechowska|Kawecka|Stefanowicz|Frankowska|Pawlikowska|Stefańska|Kryńska|Lewińska|Růžičková|Benešová|Málková|Soukupová|Kwaśniewska|Grochowska|Kaczyńska|Bartosiewicz|Dunin|Szydłowska|Niewiadomska|Janus|Czajkowska|Stanisławska|Kosińska|Leśniewska|Radomska|Bobrowska|Bielak|Jackowska|Słowińska|Głowacka|Jandová|Marková|Doležalová|Urbanová|Králová|Kulik|Górniak|Krasnodębska|Łukaszewska|Kubicka|Falkowska|Kaczmarska|Głogowska|Burzyńska|Rogalska|Włodarska|Gruszczyńska|Rzepecka|Bojarska|Dobosz|Chrzanowska|Szadkowska|Tarnowska|Bartošová|Kratochvílová|Krejčová|Kučerová|Klimková|Zagórska|Lipska|Kaczor|Wiszniewska|Bogacka|Grzesiak',
        fm: 'Kowalski|Zieliński|Kamiński|Dąbrowski|Kozłowski|Novák|Szymański|Piotrowski|Svoboda|Grabowski|Lewandowski|Pawłowski|Górski|Nowakowski|Majewski|Olszewski|Michalski|Novotný|Nowicki|Kwiatkowski|Wróblewski|Dvořák|Tomaszewski|Jabłoński|Witkowski|Rutkowski|Jasiński|Malinowski|Ostrowski|Jaworski|Jakubowski|Černý|Zawadzki|Sawicki|Chmielewski|Kučera|Wolski|Adamski|Dobrowolski|Baranowski|Krajewski|Sokołowski|Borowski|Szczepański|Czarnecki|Czerwiński|Brzozowski|Jastrzębski|Borkowski|Leszczyński|Morawski|Sadowski|Hájek|Procházka|Sikorski|Janicki|Piasecki|Kalinowski|Wasilewski|Andrzejewski|Maciejewski|Czajkowski|Karpiński|Němec|Horák|Lipiński|Markowski|Pospíšil|Doležal|Sosnowski|Przybylski|Müller|Veselý|Makowski|Godlewski|Urbański|Janowski|Grzybowski|Král|Sýkora|Głowacki|Górecki|Laskowski|Domański|Sedláček|Małecki|Gajewski|Konieczny|Michałowski|Chojnacki|Orłowski|Bukowski|Lisowski|Kosiński|Nawrocki|Kolář|Nowacki|Kucharski|Milewski|Fiala|Cybulski|Zaleski|Kurowski|Kuczyński|Piątkowski|Strzelecki|Jelínek|Čermák|Bielecki|Bartoš|Orzechowski|Janiszewski|Bogucki|Rudnicki|Wierzbicki|Kowalewski|Rybicki|Barański|Różański|Żebrowski|Żukowski|Rogowski|Krzyżanowski|Beneš|Konečný|Stefański|Wilczyński|Kovář|Růžička|Navrátil|Horváth|Kaczyński|Komorowski|Różycki|Kraus|Piekarski|Muszyński|Jędrzejewski|Turek|Berger|Štěpánek|Blažek|Mareš|Zeman|Chrzanowski|Niemiec|Potocki|Kubicki|Pokorný|Biernacki|Marcinkowski|Skowroński|Sowiński|Królikowski|Čech|Bláha|Kopecký|Polák|Ciesielski|Vlček|Krejčí|Malý|Kozák|Zabłocki|Popławski|Matuszewski|Ziółkowski|Lipski|Gołębiowski|Wroński|Mroczkowski|Zagórski|Łukasiewicz|Vacek|Jezierski|Szydłowski|Rogalski|Bielawski|Kędzierski|Grochowski|Němeček|Švec|Roszkowski|Szymanowski|Zajączkowski|Świderski|Paszkowski|Romanowski|Havel|Moravec|Ježek|Hrubý|Mikulski|Kwieciński|Żurawski|Wójcicki|Bednarski|Wolf|Musil|Dostál|Havlíček|Soukup|Klíma|Kratochvíl|Adamec|Kaczorowski|Jagodziński|Masłowski|Staszewski|Święcicki|Żurek|Bárta|Valenta|Holub|Macháček|Stehlík|Filip|Hruška|Kováč|Łapiński',
        places: 'Cikánka|Ořechovičky|Bor|Klocek-Wybudowanie|Erazim|Swonowo|Konitop|Zámky|Bohumilice|Lisiki|Obce|Pasieki|Horní Mísečky|Mackov|Różana|Krnov|Marusza|Spálený Dvůr|Súš|Brno-Žebětín|Smrdov|Małe Wiosło|Šipnov|Stolno|Hradec|Śmieciak|Krejčovice|Dłusko Leśne|Černá Voda|Krzemień|Ręboszewo|Tajná|Kuźnica|Obrąb|Přízřenice|Roztopczyn|Budy Leśne|Růženín|Ostrowo|Bánov|Żuławki|Napromek|Antoniewo|Zgorzały Most|Toskánka|Popovičky|Slatinka|Piławki|Šidloby|Raduń|Belfont|Białka|Dolní Mlýny|Nedvídkov|Młynek|Pawłowicze|Hojná Voda|Sviňovice|Stara Bystrzyca|Kozieł|Szczepki|Tywola|Jarkovice|Křížovská Lhota|Bielawski Las|Brno-Ivanovice|Přívlaka|Čertova Voda|Sumowo|Hostovice|Skała|Stawisko|Wilka|Jezeřany|Visalaje|Zadole|Sępopolski Dwór|Szlaga|Bieczyny|Brňov|Skrzydlna|Růžov|Dolní Vernéřovice|Zahrady|Horušany|Bušín|Samcówka|Mazury|Sielec|Držkovice|Młynowo|Leśniczówka Bugaj|Biała Woda|Mała Kolonia|Mszaniec|Horní Světlá|Siejnik|Kunčina Ves|Mezná|Sádek|Łaśnica|Ctětínek|Kvítek|Słuchacz|Agnieszczyn|Louka|Janovice|Wrocław New Town|Borčice|Malé Hostěrádky|Krzów|Stary Tartak|Buczyniec|Bezula|Gadziniec|Švihov|Brno-Bosonohy|Dobrá Voda|Dytmarów-Stacja|Przerębska Huta|Holásky|Loudilka|Jeżewo|Přední Lhota|Stony|Kętrzyńska Kępa|Garbas Drugi|Shrodool|Třebekov|Pierzchowice|Wojcieszyce|Slavkovická Hora|Saladín|Kilianki|Suchorowiec|Alenina Lhota|Jantar-Leśniczówka|Karczemka Gardkowska|Wymysłowo|Nová Třešně|Życzanów|Kantyła|Krakówkowice|Daszówka|Pilce|Milešice|Šímovy Chalupy|Horní Záblatí|Osiedle Pasterówka|Niziny|Babětín|Slavošovice|Czajki-Błoto|Jekov|Čertov|Vranín|Kopyta|Talar|Pohodlí|Dębina|Wielka Polana|Kolonia Otocka|Turośl|Brno-Jehnice|Filipovka|Przęczki|Zagórze|Trnová|Tarnawatka|Dunajek|Zasanie|Kozia Góra|Dubník|Kruh|Kozłowiec|Rudzienko Pierwsze|Bączki|Borki|Chlum|Zvolenov|Płowężek|Nowaczyzna|Kněžice|Nadziejewki|Amalín|Rokitno-Stacja|Uhřice|Smugi|Piotrowice Górne|Bezděčín|Kostelecké Končiny|Nová Ves|Gościnowo|Zlámaniny|Kamenný Újezd|Kościerniczka|Stara Dąbrowa|Vřesník|Krasovice|Śniardewno|Muckov|Guntramovice|Sachalin|Dachovské Paseky|Grądnik|Tałowo|Stará Břeclav|Stecówka|Osikovec|Rosochy|Żegiestów-Zdrój|Chrastná|Glinice|Szklarnia Pawłowicka|Špitálka|Kocourovy Lhotky|Czarnowo Średnie|Bohunice|Płociczno|Drogobycza',
    },
    east_slavic: {
        f: 'Olga|Anna|Tatyana|Irina|Yelena|Nataliya|Ekaterina|Valentina|Elena|Lyudmila|Galina|Marina|Svetlana|Anastasiya|Mariya|Natalia|Nina|Yuliya|Oksana|Vera|Aleksandra|Darya|Larisa|Nadezhda|Iryna|Tamara|Viktoriya|Olena|Nataliia|Evgenia|Alla|Maria|Hanna|Tetiana|Tatiana|Margarita|Alina|Lyubov|Polina|Inna|Xenia|Sofia|Lidiya|Alena|Kristina|Diana|Zoya|Veronika|Halyna|Svitlana|Antonina|Anastasiia|Olha|Mariia|Ludmila|Zinaida|Alyona|Raisa|Anastasia|Kateryna|Liliya|Taccjana|Valerie|Olesya|Voĺha|Victoria|Lidia|Yuliia|Natalja|Karina|Elvira|Maryna|Valeria|Alexandra|Jana|Aliona|Liudmyla|Yelizaveta|Nadiya|Zhanna|Yana|Catherine|Maya|Alisa|Oleksandra|Angelina|Larysa|Marianna|Ksenia|Daria|Varvara|Natallia|Sviatlana|Elizabeth|Valentyna|Katsiaryna|Marta|Albina|Arina|Rimma|Kira|Ilona|Liubov|Sofya|Jelena|Valeriya|Regina|Uliana|Klavdiya|Tatjana|Elina|Yevheniia|Vira|Natalija|Yaroslava|Nadzieja|Nadiyah|Maryia|Rosa|Lydia|Tetyana|Alevtina|Olesia|Valancina|Christina|Kseniya|Inga|Eva|Lina|Inessa|Lesia|Ella|Emilia|Elizaveta|Khrystyna|Yevdokiya|Eleonora|Lidiia|Sofiia|Myroslava|Aliaksandra|Milana|Irena|Lilia|Emma|Taisiya|Aksana|Anzhelika|Anzhela|Marija|Yelyzaveta|Ivanna|Ina|Lada|Natasha|Liliia|Eleanor|Sophie|Eugenia|Katja|Janina|Alesya|Ganna|Dariia|Clara|Violetta|Pelageya|Christine|Renata|Yulia|Evelina|Vita|Karolina|Nadia|Nelly|Farida|Lena|Irma|Nelli|Helena|Mariana|Natalya|Maryana|Stella|Liana|Larissa|Liudmila|Ruslana|Ljuba|Daryna|Zinayida|Valeryya|Halina|Irene|Zlata|Susanna|Ninel|Raiisa|Valeriia|Bohdana|Stefania|Viktoryja|Anfisa|Iya|Faina|Serafima|Kapitolina|Venera|Inesa|Taisiia|Marharyta|Veranika|Lidija|Masha|Lana|Liza|Klara|Lia|Elsa|Vladislava',
        m: 'Sergey|Vladimir|Ivan|Viktor|Yury|Andrey|Aleksey|Nikolay|Mikhail|Igor|Dmitry|Oleg|Yevgeny|Anatoly|Boris|Valery|Pavel|Roman|Leonid|Oleksandr|Maksim|Konstantin|Vasily|Volodymyr|Anton|Ihor|Vladislav|Gennady|Vadim|Alexander|Andriy|Pyotr|Ilya|Georgy|Valentin|Denis|Mykola|Yurii|Aliaksandr|Vyacheslav|Stanislav|Kirill|Serhii|Dmytro|Artyom|Lev|Yevgeni|Siarhiej|Ruslan|Eduard|Vasyl|Nikita|Mykhailo|Artem|Oleh|Vitalii|Yaroslav|Andrei|Artur|Grigory|Oleksii|Yevhen|Uladzimir|Vitaly|Fyodor|Anatolii|Stepan|Petro|Daniil|Arkady|Bohdan|Mikalai|Valeriy|Dzmitry|Ihar|Marat|Andrej|Pavlo|Semyon|Timur|Aliaksiej|Albert|Mark|Vsevolod|Vitali|David|Viktar|Taras|Yegor|Bogdan|Valeri|Alexey|Maksym|Anatol|Yawhen|Denys|Leanid|Aleksandr|Vadym|Viacheslav|German|Aleh|Petr|Gleb|Heorhiy|Vital|Vladyslav|Yakov|Iosif|Hryhorii|Robert|Kostiantyn|Borys|Rustam|Maxim|Victor|Vasil|Henadz|Alan|Sviatoslav|Aleksei|Nikolaj|Uladzislau|Feliks|Matvey|Siergiej|Adam|Hennadiy|Yevheniy|Arsen|Artsyom|Hermann|Filipp|Sergej|Magomed|Vyachaslaw|Rostyslav|Dzyanis|Shamil|Efim|Alexandre|Danila|Myroslav|Aleksander|Fedir|Timofey|Kyrylo|Vadzim|Rafael|Emil|Illia|Ales|Yuly|Vladimír|Orest|Alexandr|Jan|Kanstantsin|Isaak|Dimitri|Alex|Rostislav|Danylo|Ibrahim|Peter|Felix|Barys|Aslan|Michael|Arnold|Karen|Ildar|Rinat|Raman|Michail|Ostap|Stanisław|Rudolf|Armen|Witalij|Georgi|Eldar|Edward|Eugene|Nazar|Soslan|Renat|Stefan|Stanislau|Mykyta|Yahor|Veniamin|Alfred|Murat|Rodion|Ryhor|Murad|Zakhar|Alexei|Anatoliy|Jurij|Kamil|Dmitriy|Abram|Damir|Gavriil|Ernest|Daniel|Yakiv|Andrew|Amir|Mikita|Zaur|Arseny|Ruben|Anzor|Dmitri|Vladlen|Leon|Kiryl',
        u: '',
        ff: 'Ivanova|Petrova|Smirnova|Fyodorova|Vasilyeva|Sokolova|Volkova|Mikhaylova|Romanova|Popova|Novikova|Borisova|Yegorova|Orlova|Morozova|Kuznetsova|Alexeyeva|Lebedeva|Stepanova|Abramova|Sergeyeva|Solovyova|Danilova|Baranova|Medvedeva|Makarova|Kozlova|Antonova|Kudryavtseva|Yakovleva|Vlasova|Aleksandrova|Andreyeva|Pavlova|Sorokina|Grigoryeva|Kulikova|Ovchinnikova|Maslova|Belyaeva|Konovalova|Nikitina|Tarasova|Chernova|Zakharova|Tikhonova|Nikulina|Gorbacheva|Kirillova|Titova|Rodionova|Melnikova|Bespalova|Markova|Lazareva|Belova|Bogdanova|Selezneva|Konstantinova|Kuzmina|Efremova|Sidorova|Mironova|Matveyeva|Biryukova|Kostina|Polyakova|Davydova|Nazarova|Krylova|Naumova|Gavrilova|Zhukova|Artamonova|Vinogradova|Guseva|Galkina|Moiseeva|Rybakova|Dmitrieva|Osipova|Andrianova|Filimonova|Kovalyova|Kornilova|Frolova|Potapova|Starovoytova|Chernyavskaya|Borodina|Belousova|Khokhlova|Goncharova|Ibragimova|Kuláková|Tretyakova|Kazakova|Martynova|Semenova|Gorbunova|Demidova|Filippova|Shchukina|Babushkina|Sokolovskaya|Dorofeyeva|Savelieva|Terentyeva|Fokina|Soldatova|Shirokova|Levina|Bondareva|Savina|Shatalov|Voloshina|Zverev|Muravyova|Komarova|Nikolayeva|Safina|Korolyova|Karpova|Yerofeyeva|Chernysheva|Zhuravlyova|Danilina|Pokrovskaya|Rozhdestvensky|Korneva|Iljina|Kovtun|Yablonska|Kiselyova|Loginova|Leonova|Putina|Efimova|Mukhina|Gromova|Lapina|Permyakov|Perova|Agapova|Kolesnikova|Malkova|Azarova|Muratova|Shvetsova|Asfandiyarov|Pankova|Bykova|Goryachev|Bocharova|Dmitriyeva|Polunina|Prigozhina|Petukhova|Ovsyannikova|Ulyanova|Zvereva|Rakhmatullina|Fedotova|Barykina|Kalinina|Dmitrienko|Honcharova|Biletska|Hres|Kryzhanivska|Semyonova|Pugachyova|Yurlova|Kabaeva|Kotova|Ramazanova|Shevtsova|Baturina|Soboleva|Vertinskaya|Markina|Mayorova|Ananina|Syomina|Shchetinina|Vostrikova|Belkina|Akulova|Anoshina|Arefyev|Litvinova|Korshunov|Simonova|Rozova|Gevorkyan|Chursina|Pushkaryov|Stroganov|Bazhenova|Baeva|Skorokhodov|Baranowska|Shakirova|Kholina|Vilenskaya|Vladykina|Deyeva|Zelinsky|Zemtsova|Lukyanova|Kapitonova|Larionova|Malysheva|Sidelnikova|Sinitsyna|Suvorova|Spiridonova|Smolina|Strelnikova|Korsunova',
        fm: 'Ivanov|Kuznetsov|Popov|Petrov|Smirnov|Vasilyev|Volkov|Pavlov|Kozlov|Sokolov|Alexeyev|Mikhaylov|Morozov|Semyonov|Novikov|Lebedev|Stepanov|Makarov|Solovyov|Fyodorov|Zaytsev|Zakharov|Nikolayev|Orlov|Yakovlev|Tarasov|Kovalyov|Abramov|Belov|Frolov|Kuzmin|Borisov|Romanov|Andreyev|Grigoryev|Gusev|Yegorov|Medvedev|Nikitin|Alexandrov|Matveyev|Sergeyev|Davydov|Melnikov|Vorobyov|Sorokin|Zhukov|Sidorov|Kiselyov|Ponomaryov|Polyakov|Bogdanov|Baranov|Shcherbakov|Magomedow|Aliev|Kolesnikov|Denisov|Kalinin|Karpov|Mironov|Afanasyev|Belyayev|Danilov|Antonov|Dmitriyev|Konovalov|Nazarov|Goncharov|Vlasov|Vinogradov|Fomin|Filippov|Kazakov|Gerasimov|Komarov|Lazarev|Osipov|Ilyin|Golubev|Naumov|Chernov|Gavrilov|Anisimov|Kharitonov|Efimov|Markov|Klimov|Kulikov|Tikhonov|Martynov|Ovchinnikov|Krylov|Timofeyev|Konstantinov|Leonov|Gromov|Efremov|Fedotov|Bykov|Yemelyanov|Maslov|Shevchuk|Titov|Litvinov|Gorbunov|Trofimov|Zhuravlyov|Ushakov|Potapov|Ibraguimov|Lavrov|Seleznyov|Sobolev|Kotov|Vasilenko|Yermakov|Safronov|Savelyev|Belousov|Voronov|Moskalenko|Panov|Kirillov|Zuyev|Biryukov|Filatov|Haluza|Kalashnikov|Voronin|Levin|Nikiforov|Kravtsov|Antipov|Yershov|Filimonov|Samoylov|Kostin|Ryabov|Tkachuk|Knyazev|Moiseyev|Nesterov|Kabanov|Zhdanov|Platonov|Shapovalov|Leontyev|Yudin|Nekrasov|Chistyakov|Gorshkov|Kogan|Loginov|Skvortsov|Shishkin|Galkin|Shestakov|Klymenko|Kochetkov|Rozhkov|Ustinov|Simonov|Grishin|Krasnov|Drozdov|Parkhomenko|Arkhipov|Kharchenko|Gurevich|Tokarev|Ignatyev|Rodionov|Akimov|Molchanov|Zubkov|Bychkov|Mamedov|Tikhomirov|Kudryavtsev|Bocharov|Borodin|Balashov|Oliynyk|Samsonov|Mayorov|Eliseev|Chernyshev|Tarasenko|Holovko|Bobrov|Belyakov|Rybakov|Yeryomin|Bogomolov|Malyshev|Kryukov|Nosov|Shilov|Kulakov|Malakhov|Sedov|Fokin|Gadzhiyev|Tsvetkov|Yusupov|Plotnikov|Cherkasov|Melnyk|Korotkov|Ignatov|Yakovenko|Larionov|Bolshakov|Yeryomenko|Petukhov|Tretyakov|Bondarev|Pavlovsky|Azarov',
        places: 'Vaskino|Pitkelevo|Riumshine|Bondartsi|Abdullino|Tasunove|Raschoy|Zubki|Maklakovo|Zherdeli|Korpikovo|Polyakovka|Alekseyevka|Bobrits\'ka Boliarka|Oktiabrske|Malenke|Amgu|Gostilovka|Bratska Borshchahivka|Bugry|Myronivka|Kultobe|Shakhtine|Mineralni Vody|Ryabizi|Beckersdorf|Votcha|Velika Khaicha|Listove|Kobelevo|Uporne|Vyshneve|Ikhomovo|Terekhovaya|Ogonki|Verkhneye Sherkovo|Khitrovo|Timoshenko|Kurovitsy|Novoye Khinkolovo|Poddubye|Pakutino|Sadove|Verkhny Pishlyay|Petropavlivka|Agativka|Novoye Chaplino|Dubashi|Zugalay|Luzhok|Ozerki|Sredniye Bagazy|Ukrayinka|Chizhaki|Savkino|Suran Barın|Staryye Meskovichi|Perevoznaya|Drokovo|Vidibor|Avrorovka|Kovda|Maslove|Bor|Aprelivka|Vynohradne|Alkhan-Kala|Krasnogvardeyskoe|Simankovo|Malii Maiak|Aristovo|Medvedivka|Ilyemenka|Tiniste|Klepinine|Zemlyansk|Istoki|Maloye Voronino|Khomiakivka|Nikitenka|Datski|Okhotskoye|Gromovka|Tutove|Tartyshevo|Mitrofanovka|Bobrik|Dor|Stalne|Volodimirove|Azov|Gumenniki|Aibar|Dmitriyo|Stabna|Bolshiye Sluditsy|Zdvizhenki|Sari-Bash|Tsilinne|Budo-Litki|Varnyshi|Zalesye|Zelenets|Novoselivka|Vilshanka|Fyunatovo|Sknyatino|Volodymyrivka|Kosovo|Bykovo|Burtsevo|Klimove|Sotnikovo|Derman|Olginka|Sabyrovo|Pogoreltsevo|Kommuna|Pishchane|Bely Bereg|Yershovo|Kuntseve|Alekseykovo|Arbuzivka|Dorogan|Koposino|Simiane|Sespel|Zaitseve|Vatamanovskaya|Takmak|Belousovo|Petrovskiye Baby|Klinkovo|Virva|Velikosillia|Kolodiazne|Stromedvedevo|Hulsk|Parhomenko|Bazhenikha|Tokaryovo|Kuznecheyevskaya|Zemtsovo|Nizhnyaya|Zubakino|Vopsha|Kolchugine|Mali Minky|Rabolovo|Novovidradne|Kharino|Serbishino|Roz\'izhdzhe|Khomyaki|Yulya-Purskaya|Kirpichne|Denyshi|Babino|Rodniki|Troieshchyna|Iziumivka|Kaushta|Maloye Lyskarevo|Kazanka|Zhoboch|Pulyevo|Sukhaya Rechka|Okulovskaya|Prozrachne|Kilmez|Rovenka|Prysyvashne|Temyan|Kostiantynivka|Pazhga|Svydova|Dachne|Veliki Lisivtsi|Tydor|Rozdolne|Potrekhnovo|Priluki|Golubyatin|Logvani|Akkolovo|Dav|Myza|Primorsky|Bakhchivka|Vaskelovo|Kezelevo|Zalisne|Mokhovoye Boloto|Guta-Loganivska|Pleshcheyevo|Shurala|Slavne|Baranova|Khmelove|Radonezh|Dylitsy|Zelene|Urta Bağrac|Zhadki|Veresivka|Volim|Tatevo|Dmitrivka|Rodnikovo|Tambovka|Zarechnoye|Pobiedine|Dolbeshki|Pustoshka|Bolshoye Zakustishche|Praniki|Neshkovichi|Tsvitochne|Kuleshi',
    },
    south_slavic: {
        f: 'Ana|Maja|Marija|Mojca|Alenka|Barbara|Andreja|Irena|Nina|Mateja|Tanja|Katarina|Petra|Vesna|Tina|Katja|Ivana|Tatjana|Anja|Eva|Urška|Jelena|Sonja|Martina|Simona|Špela|Darja|Jana|Aleksandra|Milena|Kristina|Sara|Helena|Nada|Polona|Nika|Jasna|Lidija|Tjaša|Marina|Tamara|Metka|Vera|Marjeta|Janja|Elena|Sanja|Zdenka|Ksenija|Olga|Bojana|Lucija|Vida|Branka|Monika|Mirjana|Breda|Milica|Iva|Marta|Anita|Sabina|Maria|Mira|Lea|Suzana|Valentina|Karmen|Jožica|Jasmina|Sandra|Gordana|Jelka|Jerneja|Renata|Tadeja|Veronika|Maruša|Urša|Vlasta|Meta|Danica|Kaja|Brigita|Manca|Živa|Jovana|Marjana|Teodora|Andrea|Daniela|Diana|Nevenka|Teja|Ivanka|Nadja|Ema|Natalija|Klara|Ajda|Neža|Biljana|Svetlana|Danijela|Lara|Dragana|Anka|Dunja|Antonija|Lana|Dragica|Silva|Ljubica|Dora|Romana|Mihaela|Tea|Darinka|Mirjam|Marijana|Erika|Bernarda|Mariana|Melita|Zala|Laura|Mia|Lilijana|Magda|Nuša|Polonca|Slavica|Damjana|Elizabeta|Blanka|Gabriela|Nives|Božena|Alja|Daša|Mina|Alma|Ljiljana|Jadranka|Maya|Magdalena|Anamarija|Karin|Dubravka|Milka|Ida|Anna|Cvetka|Marjetka|Mara|Anica|Yelena|Desislava|Stanka|Tijana|Irina|Nadezhda|Petya|Manja|Violeta|Margarita|Zora|Vita|Hana|Yordanka|Mariya|Rebeka|Angela|Matea|Irma|Ekaterina|Pavla|Marinka|Rositsa|Lučka|Ljudmila|Zvonka|Olivera|Marjanca|Judita|Pia|Valerija|Zorica|Nevena|Adriana|Tanya|Taja|Nastja|Patricija|Neva|Klavdija|Julija|Viktorija|Stefka|Raina|Staša|Radmila|Lena|Dušanka|Karla|Lyudmila|Tinkara|Brina|Alexandra|Biserka|Zlata|Doris|Ingrid|Emina|Galina|Jerica|Mija|Darija|Mila|Vanda',
        m: 'Ivan|Marko|Andrej|Janez|Igor|Milan|Jože|Vladimir|Boris|Peter|Georgi|Nikola|Aleksandar|Bojan|Franc|Tomaž|Dušan|Matjaž|Matej|Luka|Anton|Zoran|Stefan|Petar|Aleš|Dimitar|Marjan|Dejan|Branko|Miha|Goran|Gregor|Martin|Boštjan|Robert|Jure|Miloš|Rok|Uroš|Darko|Dragan|Josip|Mitja|Borut|Miroslav|Filip|Primož|Jernej|Blaž|Tomislav|David|Ivo|Mirko|Matija|Mladen|Nikolay|Drago|Emil|Klemen|Slavko|Viktor|Janko|Nenad|Hristo|Iztok|Miran|Mario|Bogdan|Simon|Stanislav|Aleksander|Nemanja|Vasil|Jurij|Žiga|Todor|Ante|Alojz|Pavel|Jan|Željko|Slobodan|Božidar|Samo|Damir|Damjan|Tadej|Đorđe|Zlatko|Stojan|Gorazd|Zdravko|Danilo|Marijan|Gašper|Predrag|Denis|Konstantin|Roman|Nejc|Stanko|Jovan|Daniel|Jaka|Matevž|Danijel|Davor|Kiril|Tone|Matic|Vlado|Vinko|Rajko|Alen|Stane|Ilija|Štefan|Ivica|Valentin|Atanas|Sašo|Franci|Leon|France|Anže|Srđan|Marin|Miodrag|Mihael|Urban|Franjo|Nebojša|Pavle|Angel|Andraž|Aljaž|Borislav|Zvonimir|Miro|Branislav|Niko|Domen|Toni|Radoslav|Mikhail|Yordan|Rudi|Andrija|Alexander|Yanko|Dominik|Ivaylo|Žarko|Radovan|Zdenko|Lazar|Jakob|Ciril|Milorad|Dino|Tine|Zvonko|Bruno|Vid|Stjepan|Jožef|Srečko|Veselin|Vojko|Stevan|Antonio|Nicholas|Aljoša|Tilen|Rudolf|Petko|Simeon|Božo|Dalibor|Hrvoje|Asen|Aleksa|Lovro|Žan|Lojze|Edvard|Rumen|Kosta|Siniša|Veljko|Oliver|Dario|Benjamin|Damijan|Ludvik|Emir|Duško|Sergej|Kristijan|Erik|Ognjen|Rade|Ljubo|Jasmin|Andrey|Brane|Sebastjan|Milenko|Branimir|Dražen|Davorin|Lyubomir|Grega|Karel|Rado|Vladan|Krešimir|Vedran|Michael|Sandi',
        u: 'Saša|Vanja|Miša',
        ff: 'Novak|Ivanov|Jovanović|Dimitrov|Popović|Iliev|Horvat|Petrov|Marković|Kovač|Zupančič|Popov|Kovačič|Petrović|Zupan|Turk|Kos|Božič|Vidmar|Krajnc|Golob|Rozman|Potočnik|Kralj|Nikolić|Bizjak|Mlakar|Janković|Oblak|Hočevar|Kavčič|Košir|Nikolov|Stoyanov|Ilić|Dolenc|Kotnik|Žagar|Georgiev|Korošec|Todorov|Avramov|Hribar|Zajc|Petrič|Kovačević|Klemenčič|Lah|Pavlović|Hristov|Černe|Živković|Milošević|Đorđević|Logar|Kolar|Knez|Marić|Tomšič|Kastelic|Pogačnik|Koren|Furlan|Petek|Pavlin|Pavlov|Zorko|Mikhaylov|Vodopivec|Babič|Kranjc|Tanev|Petkov|Mihelič|Jerman|Demšar|Uršič|Eržen|Cerar|Kobal|Medved|Stojanović|Erjavec|Lavrič|Bogataj|Markov|Jenko|Janežič|Stanković|Petrova|Vasilev|Kuhar|Pavlič|Dolinar|Sever|Spasov|Angelov|Zupanc|Ivanova|Kolev|Marolt|Jereb|Grošelj|Pirnat|Filipović|Vidic|Kramberger|Pirc|Bergant|Rupnik|Savić|Čeh|Rus|Babić|Kramar|Pahor|Močnik|Likar|Mitrović|Alexandrov|Gregorič|Ravnik|Perko|Dimitrova|Atanasov|Žnidaršič|Gobec|Bregar|Tavčar|Pečnik|Tomažič|Snoj|Tomić|Breznik|Mrak|Hafner|Zidar|Kopač|Simončič|Knežević|Matić|Simčič|Stare|Kolenc|Modic|Leban|Ambrožič|Blažič|Georgieva|Meglič|Lesjak|Debeljak|Jarc|Lešnik|Koželj|Andreyev|Drnovšek|Pintar|Kokalj|Zorman|Stopar|Majcen|Frelih|Javornik|Kalan|Vovk|Maček|Petrovič|Leskovec|Nemec|Jazbec|Brecelj|Jug|Novaković|Yordanov|Leskovšek|Skubic|Benedik|Podobnik|Ivanović|Adamič|Orel|Klun|Kodrič|Ravnikar|Stanič|Filipič|Krašovec|Kosi|Križaj|Pogačar|Skok|Ristić|Milovanović|Kostić|Tsvetkov|Stoilov|Gruden|Primožič|Štrukelj|Blatnik|Čuk|Valenčič|Šturm|Možina|Šinkovec|Kosmač|Kocjančič|Bratina|Žižek|Jelen|Čadež|Marinšek|Stefanović|Stevanović|Lyubenov|Mali|Ribič|Mušič|Bukovec',
        fm: '',
        places: 'Grivin|Ali Lobasi|Kostijerevo|Barbariga|Veliko Nabrđe|Pjetërshan|Grdovci|Lapovo|Neokazi|Dunje|Pocrnje|Stubo|Mrševci|Kokaj|Biševići|Novi Kobaš|Konjsko|Šivec|Đurđevića Tara|Zaljevo|Koprivë|Amzabegovo|Rimanishta|Raškovci|Zebinca|Llapçevë|Sasa|Leski|Prozor|Uça|Orašje Površ|Zapolje|Mažučište|Buba|Vranidolli|Podcrkvina|Dragunja Gornja|Preoci|Kapinovo|Bezovo|Prisap|Radisheva|Klepač|Dukići|Gornjasellë|Gunclje|Gorni Balvan|Nikiforovo|Prigradica|Visoka Maala|Donja Brezna|Šimići|Dramče|Lusići|Čokrlije|Stanci|Prapashticë|Carine|Devetak|Otilovići|Nivičani|Sarije|Vitaku|Petrov Gaj|Karlovce|Bukovac|Marmull|Kostin Dol|Dranoc|Bërzanca|Lepenac|Kushnin|Nezhilovo|Bellacërkë|Dučići|Borkovići|Staravina|Šiljkovići|Lađana|Kopališta|Milutince|Modrište|Kralan|Plumci|Kolijevka|Tuçep|Ponirak|Kabashi|Lizoperci|Skugrić Gornji|Grace|Lupoglav|Jasikovac|Žakovo|Veljusa|Rrëzhana|Pepelari|Kopërnica|Balinci|Pančarevo|Kurilo|Furka|Dragočava|Golem Papradnik|Karanovac|Dragnić Podovi|Damaneku|Milešići|Dukatino|Bilalići|Rasovo|Pezovo|Dragobili|Nekodim|Skugrići|Tanda|Vidrani|Blaža|Raljaš|Gornjani|Donji Ranković|Macavare|Debrište|Sharbani|Sastavci|Karabičane|Gorno Dobrenoec|Mirosala|Kralje|Bolno|Videja|Bërnjaça|Sadići|Milovanovići|Koravlica|Krajčinovići|Dvor|Mala Bukovica|Shtutica|Vitakova|Beluqe|Lešnica|Gornji Vijačani|Hrvaćani|Požarane|Petalino|Lubova|Dedeli|Sočani|Vizbegovo|Bujani|Liješeva|Košani|Dobrotino|Dokanj|Krivci|Gornja Ilova|Studenica|Gornji Galjipovci|Fališi|Nov Dojran|Izhanca|Hudeč|Kolonija Pržići|Ofçari|Gërmova|Medna|Remnik|Tugjeci|Rudanci|Maline|Vrnez|Kukovo|Gorno Trogerci|Mokri Lug|Këpuzi|Kozjak|Çeçeva|Lubozhdë|Omerbegovača|Kanarevo|Fariš|Kulla|Vlasiḱi|Bijele Vode|Sushica|Markova Sušica|Alići|Veliki Ostros|Dolno Jelovce|Sozina|Sredno Egri|Zhakova|Laholo|Stožer|Dritan|Plačikus|Syriganë|Prisika|Gjonaj|Gorno Jelovce|Gorno Kosovrasti|Bučište|Borje|Pećarska|Osječani Gornji|Glavatičići|Ustirama|Megjipotoku|Gradačka Poljana|Ǵavato|Prdejci|Gornja Vrbica|Sazlia|Drmeni|Shakovicë|Papazi|Radavc|Ograđenovac|Kamenica Gornja',
    },
    hungarian: {
        f: 'Mária|Katalin|Éva|Anna|Erzsébet|Judit|Ágnes|Ilona|Margit|Zsuzsa|Zsuzsanna|Eszter|Klára|Andrea|Ildikó|Krisztina|Zsófia|Gabriella|Márta|Júlia|Edit|Erika|Dóra|Réka|Irén|Nóra|Viktória|Anikó|Orsolya|Gizella|Csilla|Magda|Borbála|Magdolna|Szilvia|Julianna|Tímea|Veronika|Petra|Piroska|Adrienn|Rita|Anita|Mónika|Teréz|Barbara|Enikő|Kinga|Lilla|Laura|Olga|Jolán|Kata|Tünde|Vera|Melinda|Annamária|Lili|Sarolta|Sára|Dorottya|Alexandra|Györgyi|Noémi|Zita|Rozália|Fanni|Etelka|Ibolya|Valéria|Róza|Emese|Irma|Bernadett|Beáta|Ida|Rózsa|Boglárka|Nikolett|Virág|Lívia|Emma|Marianna|Edina|Luca|Gyöngyi|Fruzsina|Beatrix|Aranka|Terézia|Vilma|Flóra|Alice|Diána|Ágota|Emília|Vivien|Kornélia|Brigitta|Johanna|Franciska|Hajnalka|Antónia|Paula|Mariann|Lujza|Anett|Renáta|Karolina|Janka|Erzsi|Blanka|Adél|Emőke|Kitti|Izabella|Hanna|Adrienne|Angéla|Dorina|Gréta|Dalma|Tamara|Judith|Eva|Amália|Evelin|Jozefa|Monika|Marie|Hedvig|Lenke|Kató|Nikoletta|Linda|Marianne|Regina|Rebeka|Elisabeth|Edith|Kati|Zsanett|Kamilla|Szandra|Eleonóra|Bianka|Csenge|Elizabeth|Bea|Berta|Cecília|Patrícia|Bettina|Sári|Ivett|Szabina|Vanda|Olívia|Klaudia|Mari|Rózsi|Helga|Irene|Stefánia|Lídia|Mercédesz|Agnes|Dora|Gitta|Ilka|Kriszta|Szonja|Elvira|Panna|Katinka|Henrietta|Ottilia|Elza|Ilonka|Marta|Georgina|Pálma|Natália|Paulina|Fanny|Matild|Dorka|Marika|Viola|Szidónia|Claudia|Karola|Alíz|Eugénia|Hédi|Mariska|Helene|Jázmin|Gabi|Gyöngyvér|Kitty|Auguszta|Therese|Lea|Nelly|Sophie|Ella|Ilma|Bella|Etel|Aliz|Marietta|Daniella|Liza|Eve|Zsuzsánna|Manci|Rosa|Ági|Imola',
        m: 'László|István|János|József|Ferenc|György|Sándor|Lajos|Gábor|Péter|Zoltán|Károly|Gyula|András|Béla|Imre|Tamás|Pál|Miklós|Tibor|Mihály|Antal|Attila|Jenő|Géza|Zsolt|Balázs|Endre|Kálmán|Csaba|Árpád|Ernő|Ádám|Dezső|Dániel|Márton|Vilmos|Róbert|Gergely|Zsigmond|Ákos|Dávid|Viktor|Iván|Andor|Olivér|Bálint|Mátyás|Emil|Ödön|Bence|Dénes|Nándor|Ignác|Sámuel|Ottó|Elemér|Gusztáv|Máté|Albert|Aladár|Szabolcs|Ede|Norbert|Rezső|Krisztián|Frigyes|Elek|Rudolf|Alajos|Ervin|Tivadar|Márk|Kristóf|Levente|Richárd|Henrik|Adolf|Kornél|Oszkár|Johann|Bertalan|Győző|Gergő|Ágoston|Paul|Joseph|Mór|Roland|Szilárd|Franz|Jakab|Áron|Gáspár|Barnabás|Lipót|Alexander|Marcell|Karl|Josef|Peter|Vince|Miksa|Benedek|George|Anton|Simon|Lőrinc|Artúr|Barna|Hugó|Aurél|Michael|Alfréd|Martin|Boldizsár|Julius|Móric|Samu|Ármin|Georg|Stephan|Domokos|Patrik|Lóránt|Botond|Leó|Ján|Farkas|Ivan|Ludwig|Fülöp|Daniel|Thomas|Gedeon|Soma|Erik|Zsombor|Jozef|Milán|John|Andreas|Bernát|Menyhért|Egon|Friedrich|Loránd|Mózes|Andrew|Eugen|Gabriel|Samuel|Tihamér|Arnold|Szilveszter|František|Benjámin|Robert|Illés|Benő|Ferdinánd|David|Kázmér|Manó|Ágost|Charles|Alex|Stephen|Flórián|Leopold|Ambrus|Eduard|Gustav|Félix|Nikolaus|Csongor|Sebestyén|Victor|André|Heinrich|Zalán|Adam|Nicholas|Ferdinand|Lukács|Arthur|Dominik|Lóránd|Domonkos|Stefan|Moritz|Izidor|Wilhelm|Ioan|Bódog|Otto|Ladislaus|Alfred|Juraj|Štefan|Lehel|Előd|Nepomuk|Ábel|Lázár|Adorján|Ábrahám|Adrián|Gellért|Titusz|Milan|Konrád|Josip|Kevin|Edmund|Adalbert|Johannes|Francis|Vendel|Oliver',
        u: 'Boris',
        ff: 'Nagy|Szabó|Kovács|Tóth|Horváth|Kiss|Varga|Molnár|Farkas|Németh|Balogh|Papp|Fekete|Takács|Mészáros|Török|Esterházy|Szilágyi|Székely|Simon|Juhász|Balázs|Fodor|Bíró|Rácz|Zichy|Lukács|Gál|Sándor|Fehér|László|Lengyel|Király|Kemény|Magyar|Szalay|Halász|Hegedűs|Kelemen|Szűcs|Pap|Pintér|Deák|Oláh|Batthyány|Boros|Teleki|Sipos|Erdélyi|Katona|Somogyi|Bálint|Faragó|Fülöp|Fábián|Gaál|Gulyás|Fischer|Antal|Vincze|Lázár|Pálffy|Károlyi|Szász|Kertész|Gáspár|Lakatos|Vajda|Benedek|Ács|Orbán|Nemes|Orosz|Bethlen|Novák|Bartha|Bognár|Balla|Csáky|Andrássy|Vass|Kis|Gábor|Festetics|Kováts|Almásy|Rózsa|Sebestyén|Pásztor|Fazekas|Szalai|Major|Dénes|Soós|Kardos|Kozma|Bánffy|Révész|Hajdu|Kun|Ádám|Benkő|Gergely|Barta|Müller|Végh|Kalmár|Borbély|Jakab|Széchényi|Pataki|Bán|Kádár|Vörös|Szántó|Erdődy|Dobos|Láng|Szőke|Schmidt|Pál|Forgách|Ábrahám|Dávid|Ferenczy|Perényi|Illés|Tamás|Barabás|Császár|Vécsey|Balassa|Veres|Ambrus|Hajdú|Várkonyi|Kárpáti|Földes|Cseh|Bodnár|Bakos|Marton|Herczeg|Huszár|Szekeres|Márkus|Máté|Kulcsár|Győri|Polgár|Nádasdy|Mikes|Erdős|Demeter|Lőrincz|Várady|Haller|Hoffmann|Angyal|Barna|Révay|Forgács|Kornis|Csányi|Beck|Csapó|Győrffy|Berényi|Fejes|Vay|Kálmán|Salamon|Hegyi|Szegedi|Kerekes|Márton|Lévai|Urbán|Harsányi|Vida|Pongrácz|Gyulai|Podmaniczky|Váradi|Mezei|Bihari|Beke|Földi|Szirmay|György|Havas|Csizmadia|Veress|Deutsch|Budai|Almási|Csorba|Ferenczi|Ágoston|Bárány|Weisz|Szabados|Szigeti|Dessewffy|Péter|Keresztes|Bodor|Bauer|Vas|Szőnyi|Vámos|Egri|Szathmáry|Csillag|Baranyai|Dudás|Imre|Szakács|Bokor|Miklós',
        fm: '',
        places: 'Felsőszentiván|Csonkahegyhát|Bakonya|Nagykutas|Földes|Téseny|Bódvarákó|Pányok|Kékcse|Beszterec|Petőmihályfa|Hidvégardó|Heréd|Kisbudmér|Pókaszepetk|Told|Csebény|Pécsudvard|Csányoszró|Tiszavalk|Som|Tiszacsermely|Varsád|Tereske|Nemesrempehollós|Piricse|Bakonygyirót|Botykapeterd|Filkeháza|Kárász|Barabás|Váckisújfalu|Újireg|Maklár|Bakóca|Kemenespálfa|Bakonykoppány|Etyek|Mosonszolnok|Zselickisfalud|Tyukod|Tószeg|Gige|Körösnagyharsány|Szőkedencs|Győrújfalu|Dunatetétlen|Vasszentmihály|Zalabér|Hőgyész|Sótony|Monok|Csécse|Kőszegdoroszló|Kisbajcs|Kerkafalva|Endrőc|Sarród|Baté|Csengőd|Tengeri|Bánfa|Balatoncsicsó|Hedrehely|Cserépfalu|Alsóbogát|Homrogd|Szamosangyalos|Nova|Vál|Sárpilis|Kistokaj|Gáborján|Kakasd|Bogdása|Bakháza|Tiszasziget|Lovas|Nemeskisfalud|Pinkamindszent|Szajla|Pórszombat|Nyírcsászári|Ágasegyháza|Magyarszecsőd|Somogyapáti|Neszmély|Mátraterenye|Kömlő|Váralja|Szentpéterúr|Kétpó|Monyoród|Szeremle|Németfalu|Somogyzsitfa|Selyeb|Pornóapáti|Tiszakóród|Rinyakovácsi|Szamoskér|Szőc|Szerep|Oroszi|Szirmabesenyő|Csertő|Bodrogolaszi|Telekgerendás|Egerszalók|Bátya|Kerecsend|Bodmér|Füzérradvány|Gutorfölde|Diósjenő|Bánd|Babót|Szentkozmadombja|Sümegcsehi|Berekböszörmény|Rábapaty|Lothárd|Tiszaszőlős|Petőfiszállás|Basal|Badacsonytördemic|Tiszavid|Anarcs|Csincse|Borota|Bőszénfa|Bolhás|Bugac|Sajólád|Almásfüzitő|Sárszentágota|Őcsény|Felsőmocsolád|Alsóvadász|Dalmand|Kallósd|Hernádkércs|Györe|Bérbaltavár|Sé|Újlőrincfalva|Zalaszentbalázs|Jánd|Zebecke|Ólmod|Gödre|Becskeháza|Zsennye|Tibolddaróc|Derekegyház|Kunbaja|Baglad|Nagyszentjános|Siklósnagyfalu|Vasboldogasszony|Tokodaltáró|Serényfalva|Bihartorda|Becsvölgye|Sióagárd|Magyaregres|Cserkút|Litke|Peterd|Kismarja|Sárszentlőrinc|Himod|Zalaboldogfa|Aranyosapáti|Diósberény|Legénd|Krasznokvajda|Sérsekszőlős|Vámosszabadi|Csempeszkopács|Egyházasfalu|Lakócsa|Balatonszőlős|Boldva|Nyírjákó|Molnári|Babosdöbréte|Erdőkövesd|Kács|Gyóró|Újszalonta|Bekölce|Homokbödöge|Sárok|Mezőfalva|Csobánka|Rátka|Nagyhódos|Penészlek|Mezőpeterd|Bekecs|Bakonyság|Petőháza|Nagyréde|Tass|Tiszabábolna|Mogyoród|Gyugy|Váraszó|Nógrádmarcal|Sorkikápolna|Pethőhenye|Nagycsepely|Monoszló|Bózsva|Felsőtárkány|Nagymizdó|Sárazsadány|Tárkány|Nyim',
    },
    romanian: {
        f: 'Maria|Elena|Cristina|Ana|Alexandra|Ioana|Mihaela|Daniela|Gabriela|Andreea|Diana|Alina|Carmen|Mariana|Simona|Laura|Adriana|Irina|Monica|Anca|Rodica|Oana|Raluca|Doina|Corina|Liliana|Katalin|Claudia|Ileana|Roxana|Eugenia|Cornelia|Bianca|Silvia|Mária|Georgeta|Camelia|Mădălina|Anna|Lucia|Iulia|Viorica|Nicoleta|Teodora|Adina|Éva|Dana|Emilia|Luminița|Olga|Elisabeta|Margareta|Florica|Magda|Iuliana|Loredana|Angela|Ramona|Erzsébet|Veronica|Lavinia|Marina|Cristiana|Ecaterina|Ildikó|Delia|Magdalena|Zsuzsa|Georgiana|Aurelia|Paula|Enikő|Victoria|Valentina|Florentina|Mirela|Aurora|Ștefania|Adela|Andrea|Anamaria|Ilona|Ágnes|Sanda|Dorina|Manuela|Ruxandra|Eva|Piroska|Klára|Liana|Mioara|Beatrice|Natalia|Margit|Csilla|Violeta|Virginia|Edit|Livia|Valeria|Cătălina|Lidia|Felicia|Marcela|Júlia|Sabina|Zsuzsanna|Alice|Eliza|Sonia|Judit|Denisa|Larisa|Catalina|Stela|Réka|Ilinca|Anișoara|Ionela|Clara|Cecilia|Emese|Alexandrina|Marilena|Amalia|Andra|Mara|Anikó|Nadia|Tatiana|Ada|Anda|Marta|Irén|Gyöngyi|Erika|Zoe|Ligia|Antoaneta|Melania|Olimpia|Constanța|Gina|Nina|Melinda|Annamária|Smaranda|Crina|Alexia|Patricia|Adelina|Lia|Gabriella|Elvira|Otilia|Antonia|Ibolya|Márta|Cosmina|Vera|Rozália|Tünde|Sofia|Tamara|Aneta|Orsolya|Luciana|Miruna|Stefania|Lili|Noémi|Petra|Eleonora|Vasilica|Eszter|Lenuța|Daria|Aura|Isabela|Dora|Marie|Simina|Gizella|Mona|Grațiela|Renata|Juliane|Geanina|Yelena|Maia|Edith|Flavia|Ágota|Irene|Zsófia|Narcisa|Brigitta|Suzana|Aida|Maya|Niculina|Olivia|Marioara|Anita|Miriam|Emanuela|Emőke|Alma|Ella|Sandra|Nelly|Emma|Irma|Kinga|Borbála|Michaela|Nora|Zita|Sara',
        m: 'Ion|Gheorghe|Ioan|Constantin|Alexandru|Nicolae|Vasile|Mihai|Adrian|Dumitru|Andrei|Florin|George|Ștefan|Mircea|Cristian|Daniel|Dan|Marius|Marian|Radu|Bogdan|Gabriel|László|István|Victor|Aurel|Petru|Petre|János|Ionuț|Sorin|Lucian|Paul|Eugen|Valentin|Liviu|Emil|Cătălin|Viorel|Ionel|Ilie|Mikhail|Cornel|József|Zoltán|Ovidiu|Iulian|Sándor|Teodor|Marin|Grigore|Răzvan|Ferenc|Claudiu|Octavian|Iosif|Virgil|Tudor|Traian|Alin|Robert|Laurențiu|Attila|Dorin|Ciprian|Vlad|Corneliu|Cosmin|Valeriu|Silviu|György|Sergiu|Dragoș|Horia|Marcel|Béla|Dimitrie|Costel|András|Károly|Csaba|Lajos|Árpád|Sebastian|Tibor|Gábor|Stelian|Dănuț|Florian|Anton|Doru|Augustin|Imre|Zsolt|Gyula|Eduard|Tiberiu|Calin|Pavel|Simion|Neculai|Miklós|Șerban|Vladimir|David|Levente|Iuliu|Theodor|Péter|Dorel|Stefan|Remus|Francisc|Matei|Emilian|Jean|Géza|Toma|Raul|Jenő|Ernő|Aurelian|Gavril|Florea|Albert|Cezar|Nicușor|Mihály|Dinu|Rareș|Pál|Carol|Costin|Petrică|Endre|Florentin|Denis|Costică|Emanuel|Dezső|Gelu|Ludovic|Leon|Niculae|Emanoil|Alexander|Romeo|Leonard|Nicu|Szabolcs|Kálmán|Barna|Sabin|Sandu|Filip|Lazăr|Barbu|Adalbert|Mihăiță|Damian|Luca|Rudolf|Antal|Tamás|Octav|Mugurel|Anghel|Cristinel|Valer|Hans|Elemér|Horațiu|Mihnea|Tudorel|Darius|Iustin|Michael|Sever|Alfred|Peter|Toader|Wilhelm|Iacob|Titus|Botond|Vintilă|Márton|Vilmos|Róbert|Nelu|Szilárd|Dénes|Otto|Mădălin|Miron|Ladislau|Ervin|Alex|Norbert|Costache|Antonio|Joseph|Balázs|Camil|Ernest|Coriolan|Aristide|Karl|Teofil|Virgiliu|Henri|Roman|Richard|Stan|Csongor|Ádám|Georges|Ottó|Haralambie',
        u: 'Irinel',
        ff: 'Popescu|Popa|Ionescu|Pop|Dumitrescu|Nagy|Constantinescu|Munteanu|Radu|Kovács|Rădulescu|Stoica|Moldovan|Georgescu|Szabó|Gheorghe|Constantin|Matei|Oprea|Marinescu|Petrescu|Șerban|Marin|Dumitru|Gheorghiu|Rusu|Barbu|Toma|Mureșan|Cristea|Roman|Ciobanu|Dinu|Ilie|Vasile|Popovici|Lazăr|Sandu|Niculescu|Nistor|Teodorescu|Iordache|Stănescu|Preda|Ungureanu|Andrei|Stanciu|Tudor|Ștefănescu|Zaharia|Olteanu|Vlad|Anghel|Tănase|Bucur|Lungu|Iacob|Suciu|Florea|Iliescu|Bălan|Ion|Albu|Iancu|Mihai|Pavel|Dobre|Kiss|Coman|Diaconu|Cojocaru|Voicu|Enache|Moraru|Dragomir|Badea|Simion|Petre|Crăciun|Ioniță|Rotaru|Bogdan|Nicolae|Grigore|Filip|David|Anton|Varga|Marcu|Stancu|Rus|Mihăilescu|Vasilescu|Ivan|Florescu|Luca|Chiriac|Ene|Manea|Dima|Muntean|Botez|Sava|Niță|Molnár|Baciu|Nicolescu|Székely|Stoian|Dan|Roșca|Cosma|Pascu|Fodor|Alexandrescu|Balogh|Păun|Năstase|Apostol|Antal|Balázs|Alexandru|Szilágyi|Ciocan|Mocanu|Szőcs|Crețu|Sârbu|László|Ursu|Bratu|Nica|Stanca|Grosu|Costea|Mihăilă|Diaconescu|Costache|Nedelcu|Grigorescu|Soare|Croitoru|Cornea|Ghica|Simon|Damian|Nicolau|Cazacu|Toader|Dobrescu|Farkas|Enescu|Simionescu|Groza|Cristescu|Solomon|Grecu|Zamfir|Cantacuzino|Dumitriu|Grigoraș|Szász|Macovei|Horváth|Tóth|Savu|Manole|Török|Oancea|Vasiliu|Ferencz|Bálint|Lăzărescu|Bíró|Ignat|Zamfirescu|Papp|Bădescu|Prodan|Mateescu|Moldoveanu|Păunescu|Bărbulescu|Marian|Albert|Antonescu|Necula|Negru|Neamțu|Neagoe|Péter|Bartha|Ghiță|Manolescu|Aldea|Paraschiv|Gherman|Sándor|Oltean|Ardelean|Dincă|Andreescu|Cozma|Negrea|Puiu|Pătrașcu|Stoenescu|Gergely|Turcu|Chirilă|Istrate|Codreanu|Incze|Morar|Fekete|Tătaru|Predescu|Șerbănescu|Tănăsescu|Mitrea',
        fm: '',
        places: 'Săliște de Beiuș|Țopa|Unguraș|Tăuteu|Vetiș|Rapolțel|Curteni|Gănești|Agrișu Mare|Repedea|Porumbacu de Jos|Gurbediu|Beregsău Mare|Mărtănuș|Bichigi|Gelmar|Ateaș|Văleni|Bunești|Dealu Armanului|Bologaia|Sânmărtin|Ciumărna|Gepiș|Comăna de Sus|Scărișoara|Bogei|Cozla|Coșevița|Bazoșu Nou|Vărmaga|Șieuț|Bonțida|Lechincioara|Cărbunari|Almășel|Băbuțiu|Buteasa|Cărăstău|Dulcești|Culciu Mare|Malnaș-Băi|Mărculeni|Bita|Nisipeni|Șerbănești|Barațca|Gherman|Dicănești|Pârneaura|Iosif|Bățanii Mici|Bolda|Hitiaș|Zmogotin|Ghijasa de Jos|Băiești|Călățea|Șoimeni|Carașova|Viștea de Jos|Stamora Română|Chețiu|Periș|Tincova|Bogata de Jos|Mirigioaia|Rușchița|Capăta|Lechința|Decebal|Morlaca|Șoimi|Sărata|Rusu Bârgăului|Totia|Bocicoel|Orașu Nou|Coruia|Giurgiova|Ticu|Șura Mare|Mărășești|Borlova|Sânger|Noțig|Povârgina|Merești|Săliștea|Smârdan|Presaca Ampoiului|Uilac|Lungani|Porumbenii|Pârâu Mare|Inucu|Andrei Șaguna|Cebza|Valea Mare|Forău|Pădureni|Mermezeu-Văleni|Valea Rotundă|Vulturești|Vica|Prilog|Chelmac|Pecineaga|Bărăștii Hațegului|Băleni|Ciceu-Corabia|Viștea|Băile Chirui|Sanislău|Lacu Sărat|Fildu de Mijloc|Biliești|Orașu Nou-Vii|Petros|Bicău|Nazna|Lazuri|Bord|Finișel|Bârz|Răcășdia|Dumbrăvioara|Vultureni|Poiana Stampei|Chinușu|Drâmbar|Cuța|Căianu Mic|Iclănzel|Podeni|Suplac|Ardeu|Deda|Țichindeal|Fizești|Petelea|Lipnița|Voia|Sânvăsii|Tămaia|Nireș|Bozieș|Crușovăț|Toager|Ideciu de Jos|Săcăreni|Borza|Biertan|Chilieni|Feregi|Zerind|Ser|Răchitova|Slătinița|Poienile Izei|Ceanu Mare|Mihai Viteazu|Sintea Mică|Răuți|Horia|Târgoviște|Gherdeal|Brăzești|Valea Șurii|Troaș|Boinița|Lunca Mureșului|Sub Cetate|Movileni|Șopotu Nou|Sâncrai|Comorâște|Lăpugiu de Sus|Desag|Morăreni|Dobric|Șeredeiu|Suplacu de Tinca|Cipău|Băcăinți|Oroiu|Potoc|Zimbor|Valea Strâmbă|Honțișor|Fintoag|Ocna de Jos|Bercea|Bălăușeri|Giubega|Cracu Mare|Cehețel|Horlacea|Țeghea|Săbișa|Bezded|Cecălaca|Sita Buzăului|Scoreiu|Botean|Vlădeni|Mihail Kogălniceanu|Papiu Ilarian|Stănculești|Lipău|Slatina-Timiș|Hidișelu de Sus|Lupac|Hora Mică|Topolovățu Mic|Buchin|Vermeș|Răchita|Cracu Almăj|Chiraleu',
    },
    baltic: {
        f: 'Anna|Tiina|Maria|Linda|Anne|Katrin|Mari|Tiiu|Reet|Aino|Olga|Anu|Ene|Ieva|Kadri|Liis|Piret|Laura|Sirje|Mare|Maie|Ülle|Kristina|Eva|Inga|Karin|Mai|Leida|Helle|Eve|Liina|Salme|Malle|Marta|Riina|Marija|Irena|Laine|Triin|Monika|Erika|Tatjana|Krista|Merike|Marika|Liisa|Evi|Asta|Rita|Kersti|Irina|Maret|Silvia|Pille|Kai|Hilda|Elena|Helgi|Ilze|Maarja|Mall|Lea|Aldona|Juta|Sandra|Eha|Ellen|Anneli|Kristiina|Helmi|Ann|Helen|Heli|Regina|Kristi|Dalia|Nijolė|Svetlana|Marie|Tiia|Veronika|Ingrid|Urve|Kaja|Laima|Diana|Alma|Birutė|Rūta|Margit|Johanna|Ilona|Milvi|Vilma|Maris|Maire|Hilja|Vaike|Tamara|Valentina|Külli|Rasa|Aleksandra|Kristel|Ruth|Janina|Aime|Epp|Jūratė|Helga|Lina|Lydia|Anita|Marina|Kadi|Ona|Elle|Aili|Danutė|Margarita|Helena|Ella|Maimu|Eglė|Inese|Veera|Helene|Grazhina|Viktorija|Galina|Jelena|Signe|Ester|Elina|Jana|Liidia|Triinu|Ave|Agnė|Erna|Annika|Ly|Astrid|Eevi|Marje|Valve|Siiri|Silvi|Õie|Marju|Kaire|Kaie|Milda|Baiba|Helju|Jolanta|Kristīne|Imbi|Viive|Kärt|Leili|Elisabeth|Ilme|Luule|Greta|Viktoriya|Adele|Dace|Zane|Paula|Eda|Elvi|Kätlin|Maia|Daiva|Egle|Agnese|Elīna|Liene|Aina|Inna|Elo|Helve|Elsa|Tuuli|Alice|Giedrė|Kaia|Lilian|Inge|Kairi|Terje|Violeta|Genovaitė|Audronė|Alina|Gerda|Daina|Maija|Aija|Irene|Ludmilla|Meeli|Edita|Zita|Virginija|Karolina|Ruta|Iveta|Līga|Anete|Grete|Agnes|Emilija|Karina|Viivi|Mirjam|Kati|Heidi|Ida',
        m: 'Jaan|Jānis|Aleksander|Karl|Jüri|Johannes|Peeter|August|Rein|Vytautas|Toomas|Andres|Eduard|Jonas|Ants|Paul|Juozas|Juhan|Antanas|Heino|Tõnu|Martin|Mart|Mihkel|Arnold|Hans|Jaak|Voldemar|Tiit|Enn|Endel|Lembit|Ülo|Elmar|Kārlis|Vello|Oskar|Mati|Ilmar|Vladimir|Artur|Viktor|Priit|Urmas|Rudolf|Margus|Algirdas|Petras|Indrek|Tõnis|Kristjan|Kalju|Alfred|Julius|Robert|Richard|Arvo|Uno|Raivo|Algimantas|Georg|Toivo|Tomas|Andris|Hugo|Madis|Leo|Jaanus|Gustav|Evald|Tarmo|Nikolai|Erich|Ernst|Otto|Ain|Boris|Juris|Stasys|Andrejs|Valter|Albert|Kęstutis|Edgar|Igor|Vladas|Harald|Aleksandrs|Ivar|Andrus|Jakob|Mārtiņš|Heinrich|Mindaugas|Anton|Kalle|Raul|Pēteris|Olev|Meelis|Aivar|Märt|Kaarel|Andrius|Konstantin|Edgars|Lauri|Harry|Erik|Johan|Aare|Aleksei|Kalev|Nikolay|Harri|Saulius|Peep|Povilas|Friedrich|Gediminas|Marius|Darius|Pranas|Rimantas|Kazys|Aarne|Sulev|Andrei|Siim|Artūrs|Johann|Herbert|Tanel|Kaido|Väino|Henn|Oleg|Roman|Roberts|Eduards|Hendrik|Riho|Paulius|Villem|Marko|Osvald|Aksel|Taavi|Enno|Aleksandras|Ivo|Kazimieras|Māris|Yevgeny|Ott|Heiki|Helmut|Gintaras|Sven|Arūnas|Hillar|Jurgis|Eugen|Artūras|Arvydas|Valdis|Alar|Arvi|Alfonsas|Sergey|Adolf|Mait|Ago|Aleksandr|Arno|Audrius|Ivan|Viktors|Kaljo|Leonhard|Mantas|Martynas|Aivars|Alfrēds|Bruno|Valeri|Alexander|Theodor|Allan|Viktoras|Marek|Aadu|Hannes|Leonid|Gunnar|Mikk|Joosep|Herman|Ferdinand|Vincas|Bronius|Sten|Bernhard|Avo|Heldur|Donatas|Ričardas|Rolandas|Uldis|Mikhail|Dmitri|Kaspar|Tadas|Karolis|Hermann|Leonas|Ernests|Teet|Roland|Mykolas',
        u: 'Ilo',
        ff: 'Bērziņa|Ozoliņa|Liepiņa|Jansone|Krūmiņa|Eglīte|Balode|Kļaviņa|Zariņa|Vītola|Ozola|Ivanova|Kārkliņa|Gaile|Gulbe|Baumane|Āboliņa|Mälk|Kalniņa|Liniņa|Paulus|Mõistlik|Vardja|Pullerits|Aasmäe|Nõlvak|Tuulik|Hirv|Einasto|Mikalauskaitė|Broka|Saulīte|Lāce|Rudzīte|Siliņa|Udras|Levandi|Tikk|Karm|Loo|Pappel|Vernik|Lotman|Uusküla|Kuningas|Tael|Juhkam|Mardi|Mūrniece|Čaklā|Martinsone|Rozentale|Līce|Skujiņa|Normet|Sillamaa|Suija|Kõlar|Riives|Raik|Ploompuu|Võsa|Anvelt|Kangilaski|Kudu|Eelma|Lomp|Priks|Bender|Aasma|Käärik|Pedak|Tinn|Merisalu|Satsi|Sulg|Kose|Metspalu|Paap|Smirnova|Vabrit|Rannu|Väljataga|Margus|Aller|Kama|Soodla|Laht|Petkevičienė|Brice|Lange|Jākobsone|Lasmane|Dreimane|Ērgle|Muceniece|Strautmane|Lūse|Gūtmane|Apine|Tērauda|Jureviča|Gintere|Poljakova|Tungal|Härma|Aro|Sillaots|Oviir|Vilbaste|Nahkur|Väljaots|Frey|Räni|Karis|Murdmaa|Üprus|Post|Rajasalu|Soosalu|Kõiva|Rauk|Alttoa|Nurme|Nurmik|Noodla|Tampere|Toompuu|Saarepera|Möller|Nael|Vint|Ojamets|Lilleorg|Loone|Runnel|Agu|Traks|Reiljan|Paavel|Birk|Mälksoo|Viilup|Lall|Rannap|Haav|Hinrikus|Trei|Semper|Järg|Koff|Reemann|Veber|Peters|Lippus|Adler|Peäske|Masso|Hoffmann|Aljand|Soomets|Reino|Niinemets|Järva|Nittim|Jõgeva|Soovik|Kokamägi|Poll|Vannas|Tobias|Uuetoa|Roosileht|Tormis|Hiiemäe|Raudla|Juhansoo|Lellep|Liimets|Nilbe|Lemberg|Paaver|Keevallik|Pärnoja|Keres|Ennok|Laev|Jahilo|Linna|Rink|Valdma|Vahi|Otsa|Jõks|Kudryavtseva|Eskola|Sootak|Vaikla|Viisimaa|Veldi|Puskar|Hääl|Heinla|Heapost|Värv|Lahe|Keerberg|Uiga|Heinmaa|Helm|Tohvri|Vainik|Hõrak|Zilmer|Lutter|Arusoo|Tehver|Ojasaar|Vaikmaa|Viru',
        fm: 'Bērziņš|Kalniņš|Ozoliņš|Jansons|Ivanov|Anderson|Krūmiņš|Ozols|Liepiņš|Pukk|Zariņš|Jankauskas|Sikk|Nõmmik|Kazlauskas|Vasiliauskas|Reiman|Petrauskas|Marcinkevičius|Kivistik|Vaino|Vītols|Eglītis|Siliņš|Kirs|Berg|Sibul|Kļaviņš|Raag|Karlson|Briedis|Pētersons|Āboliņš|Mäe|Kapp|Lipp|Vahter|Mürk|Laane|Soots|Grünthal|Muru|Paulauskas|Grīnbergs|Krastiņš|Kasemaa|Kelder|Krull|Tuul|Adomaitis|Bagdonas|Mackevičius|Vanags|Šmits|Kārkliņš|Meri|Kivisild|Lüüs|Paul|Keskküla|Tooming|Kaljuvee|Pocius|Sakalauskas|Mikalauskas|Jurevičius|Gulbis|Apinis|Visnapuu|Hurt|Raun|Levin|Valge|Kaldma|Kitsing|Sutt|Gutmann|Bergmann|Liivamägi|Joost|Vene|Vassiljev|Arak|Žukauskas|Savickas|Vaitkus|Budrys|Freimanis|Baumanis|Petrov|Sokk|Välja|Hellat|Künnap|Hansson|Pallo|Loorits|Koik|Nirk|Kübar|Laats|Müller|Villemson|Valdmann|Thomson|Võrk|Tiido|Laul|Treufeldt|Mäesalu|Maurer|Sein|Värk|Täht|Ivanauskas|Norkus|Stankevičius|Mockus|Bartkus|Navickas|Giedraitis|Ansons|Lazdins|Blūms|Steinberg|Valter|Sirk|Mutt|Pool|Saal|Vaga|Pähn|Laansoo|Ernesaks|Habicht|Terras|Salm|Kook|Meos|Lipping|Rammo|Viik|Smirnov|Press|Kroon|Ploom|Salum|Aleksejev|Astrauskas|Urbonas|Alekna|Ruzgys|Kairys|Milašius|Balsys|Dombrovskis|Apsītis|Ērglis|Sīlis|Mūrnieks|Pung|Lattik|Talve|Laar|Pütsep|Raja|Raidla|Suur|Kostabi|Vallner|Jalak|Mandre|Mathiesen|Rõuk|Urb|Kasemets|Normak|Elken|Kraav|Saare|Aun|Liivik|Kokla|Melts|Jegorov|Männiste|Kaljo|Nagel|Busch|Särgava|Tuvikene|Laks|Kuslap|Jaanus|Volt|Heinsalu|Kompus|Loodus|Pruul|Lehtmets|Makarov|Hussar|Epner|Jaama|Kubilius|Baranauskas|Gricius|Žilinskas|Grybauskas|Masiulis|Dambrauskas|Ramanauskas|Klimas|Banionis|Gudaitis|Dargis|Kavaliauskas|Rimkus|Balčiūnas|Jovaiša',
        places: 'Aukštasija|Verkšionys|Aleininkai|Pasiekai|Vėžaičiai|Grebņova|Karpova|Poļakova|Pabališkiai|Antšyšiai|Bunokiškė|Armaniškiai|Užubaliai|Kanaküla|Paberžė|Kašėtos|Nesteri|Pociškė|Upytė|Ezīšava|Šventybrastis|Mikantonys|Austakynė|Bartaičiai|Bačiškė|Daulėnai|Slutiški|Jurjonai|Kapiniškiai|Šventoniškis|Agurjanovka|Punni|Ardiškis|Janušoniai|Bičkai|Rimkai|Agelaičiai|Lyduokiai|Ivanauskiai|Bėdakai|Butkūnai|Margininkai|Pūčkoriai|Semeliškių Būda|Apušynė|Rutki|Baranautiškis|Apikartai|Aukštkalniai|Apūniškis|Belevičiai|Kalveliai|Dauguliai|Plokščiai|Skraičionys|Jokniai|Svironys|Aiterada|Surdegis|Lepšiai|Babriškės|Kūjainiai|Tobraotsa|Kalli|Tirkšliai|Viešvilė|Olendernė|Kitsõruusuu|Lesčiai|Linkmenys|Balandiškiai|Mačiūnai|Aleksiejiškė|Dilbikiai|Tauriekos|Barkiškės|Saarjärve|Budrikiai|Rūbežnieki|Ambraziškiai|Rākava|Barboriškės|Pavisinčia|Bagočiai|Maironiai|Proņkas|Jadvygiškės|Pazlauga|Ažumiškis|Laiveliai|Keturvalakiai|Riešė|Dubičiai|Dubravai|Baltraitiškė|Juodšiliai|Audra|Augustavas|Aukštlaukys|Svātūne|Mērnieki|Antkalniai|Aukštakojai|Smalvos|Gaižiūnai|Gulioniškė|Meteliai|Pasvaigė|Bartkūnai|Gojus|Lokuta|Kukiai|Valkaguliai|Antabaltė|Panočiai|Sakalai|Bartašiūnai|Tsombo|Daugalioniai|Pilioniai|Adomavas|Didžiosios Sėlos|Alsėdžiai|Griešiai|Vydeikiai|Järvekülä|Puzaičiai|Marusino|Mergežeris|Balčiulėniškė|Bajorai|Pajevonys|Lygumai|Niūraičiai|Tammõkülä|Adomiškėlis|Neravai|Žadeikiai|Klevinė|Česukai|Navickiškės|Kiduliai|Kungiai|Pupiniai|Ricieliai|Beja|Tiksi|Samūniškės|Mažieji Baušiai|Ašmučiai|Pylimai|Kivikülä|Palonai|Miški|Andrioniškis|Padirvoniai|Pulstakai|Kairiai|Aukštašlynis|Avinėliai|Peckeliai|Antabūdis|Užtiltė|Adomauka|Daržininkai|Lapynai|Žiūrai|Liismiti|Dulbiai|Lauruti|Rukonys|Skirsnemunė|Łowkieniki|Taujėnai|Tribonys|Būdviečiai|Saliai|Žeikari|Agurkiškė|Užudvarionys|Ančipova|Snopova|Kalnelis|Kapūne|Akmena|Bičiušiai|Bambėnai|Dvariškiai|Varviškė|Lahokülä|Adamonys|Jundeliškės|Kalnėnai|Kukorai|Daučioniai|Pirčiupiai|Padainupys|Eisāgi|Šlavantai|Bartkuškos|Zagorje|Stirbaičiai|Būdai|Ausiejauka|Jerubiškiai|Genionys|Viira|Kuodžiai|Gailiškiai|Pamerkiai|Sviliškės|Atžalynas|Kulva|Luņķi|Macikai|Gilvyčiukai|Sviliukai|Tereški|Bikūnai|Adomaitiškiai',
    },
    greek: {
        f: 'Maria|Eleni|Anna|Sophia|Christina|Katerina|Angeliki|Alexandra|Elena|Ioanna|Georgia|Irini|Meri|Fotini|Stella|Marina|Dimitra|Sofia|Eva|Olga|Ekaterini|Anastasia|Margarita|Elisavet|Vasiliki|Vicky|Athena|Evgenia|Marianna|Lena|Eleftheria|Natalia|Alexia|Theodora|Despina|Marika|Maro|Konstantina|Evangelia|Amalia|Aspasia|Lina|Evi|Dora|Niki|Rania|Nina|Tatiana|Kalliopi|Antonia|Vaso|Irene|Martha|Lydia|Katia|Emilia|Eftyhia|Rita|Elli|Antigoni|Marilena|Kyriaki|Artemis|Giota|Zoé|Athina|Natasa|Olympia|Aliki|Panayiota|Elsa|Elina|Afroditi|Virginia|Roula|Stavroula|Vana|Ntora|Ersi|Ismini|Nefeli|Stefania|Flora|Evanthia|Lila|Vasia|Tina|Sonia|Vera|Zoe|Euphrosyne|Ifigeneia|Eugenia|Paraskevi|Mina|Melina|Eliza|Jenny|Betty|Keti|Efi|Argyro|Caterina|Thalia|Elizabeth|Katina|Rena|Glykeria|Gogo|Despoina|Nadia|Chryssa|Danae|Aglaia|Mirto|Viktoria|Chrisoula|Pepi|Iris|Yiouli|Vivi|Kleio|Angela|Penelope|Marie|Liana|Mara|Loukia|Aikaterini|María|Nikoletta|Effie|Joanna|Mary|Nora|Catherine|Matina|Varvara|Magda|Tonia|Lamprini|Athanasia|Aleka|Fani|Evelina|Marietta|Michaela|Ellie|Xenia|Ria|Rika|Eleonora|Dafni|Lily|Marianthi|Stiliani|Daphne|Sotiria|Meropi|Liza|Kleoniki|Vassilikí|Louisa|Vanessa|Sylvia|Marigo|Spiridoula|Ourania|Jacqueline|Panagiota|Yvonne|Dorothea|Nancy|Voula|Antzela|Pelagia|Antigone|Areti|Victoria|Chloe|Annita|Lili|Miranda|Pinelopi|Amanda|Anna-Maria|Kaliopi|Christiana|Xanthipi|Marilou|Nansy|Christine|Klairi|Anny|Vivian|Nasia|Cleopatra|Elvira|Teresa|Chrysanthi|Hélène|Agnes|Elly|Kelly|Koula|Callirroe|Nikol|Efstathia|Polymnia|Isidora|Peggy|Toula|Alkistis|Danai|Calliope|Diamanto|Vasilia|Nitsa|Ntina|Diana',
        m: 'Giorgos|Dimitris|Georgios|Nikos|Giannis|Konstantinos|Ioannis|Vasilis|Andreas|Panagiotis|Kostas|Nikólaos|Christos|Demetrios|Vassilios|Athanasios|Antonis|Antonios|Michalis|Spiros|Theodoros|Petros|Ilias|Stefanos|Demetrio|Apostolos|Charalampos|Michael|Pavlos|Anastasios|Evangelos|Stavros|George|Angelos|Stelios|Spyridon|Alexis|Thanos|Sotiris|Dionysios|Tasos|Thanasis|Vangelis|Takis|Panos|Marios|Manolis|Emmanouil|Epameinondas|Lefteris|Foma|Kyriakos|Emmanuel|John|Georges|Filippos|Grigoris|Aris|Aristidis|Savvas|Thomas|Stylianos|Periklis|Stathis|Pantelis|Gerasimos|Fotis|Loukas|Peter|Nikolas|Iosif|Dimitrios|Charilaos|Alekos|Aryiris|Manos|Kostis|Panagis|Christoforos|Adamantios|Grigorios|Nikolaos|Panayotis|Ioánnis|Makis|Elias|Odysseas|Aristotelis|Iakovos|Chrysanthos|Sotirios|Haris|Thodoris|Sakis|Diamantis|Christophoros|Dimosthenis|Triantaphyllos|Stamatis|Eleftherios|Leon|Mikhail|Miltos|Markos|Alexander|Nicholas|Efstathios|Vasileios|Bampis|Lambros|Theoharis|Miltiades|Tilemachos|Dimitri|Themis|Efthimis|Christodoulos|Alex|Orestis|Yannis|Stávros|Jean|Constantin|Spyros|Stamatios|Nicolas|Sokratis|Prodromos|Anestis|Polychronis|Minos|Giorgis|Fivos|Thimios|Basileios|Lakis|Akis|Agamemnon|Michel|Mimis|Themistoklis|Nasos|Lykourgos|Jacques|Aimilios|Tolis|Efthymios|Renos|Dionisios|Iraklis|Xenofon|Notis|Nick|Georg|Paul|Napoleon|Menelaos|Theo|Michail|Aryirios|Asteris|Chris|Timoleon|Chrysostomos|Nikitas|Alkis|Ntinos|Harry|Theodore|David|Kimon|Margaritis|Phaedon|Alexandre|Leandros|Thodoros|Theofilos|Antonio|Fragiskos|Aristides|Angelo|Nikephoros|Lazaros|Asterios|Charalambos|Daniel|Manousos|Evgenios|Chrístos|Minas|Johannes|Solon|Omiros|Efstratios|Stratos|Avraam|Andréas|Fanis|Anthimos|Trifon|Theofanis|William|Kleon|Iason|Robert|Blaise|Constantine|Zacharias|Viktor|Viron|Kosmas|Amvrosios|Georgis|Titos|Isidoros|Evripides|Viktōr|Yiannis|Achille|Simos',
        u: '',
        ff: 'Papadopoulou|Athanasiadou|Asimakopoulou|Sidiropoulou|Angelidou|Dimitropoulos|Fragkou|Arvaniti|Pappa|Panayiotou|Anastasopoulou|Antoniadou|Angelopoulou|Michailidou|Diamantopoulou|Giannatou|Charalampidou|Anastasiadou|Zacharopoulou|Theodoridou|Samara|Ralli|Kyriakidou|Fotiou|Arapoglou|Avramidou|Emmanouilidou|Georgiadou|Alexandri|Alexopoulou',
        fm: 'Papadopoulos|Nicolaides|Papaioannou|Ioannidis|Papanikolaou|Georgiadis|Xanthopoulos|Oikonomopoulos|Papadakis|Papageorgiou|Angelopoulos|Mylonas|Fotiadis|Athanasiadis|Stamoulis|Diamantopoulos|Chatzis|Karagiannis|Petridis|Kanellopoulos|Papayiannis|Konstantinidis|Eliades|Argyropoulos|Metaxas|Kalogeropoulos|Chatzinicolaou|Iordanidis|Anastasiadis|Kyriakidis|Zervos|Aravantinos|Papazoglou|Giannopoulos|Dimitriadis|Makris|Dimitriou|Daskalakis|Theodoridis|Gavrielides|Dimopoulos|Marinakis|Koulouris|Pappas|Anastasopoulos|Nikolopoulos|Deligiannis|Pangalos|Pavlidis|Antoniadis|Papacostas|Theotokis|Mavropoulos|Cariddi|Grigoriadis|Gavriilidis|Mavromatis|Ioannou|Theoxaris|Samaras|Athanasopoulos|Sarris|Avlonitis|Papandréou|Papathanasiou|Zaimīs|Savvides|Kokkinos|Kalogiannis|Chatzopoulos|Panagopoulos|Mitsopoulos|Alivizatos|Economides|Maltezos|Symeonidis|Stathopoulos|Vafiadis|Kriezis|Rallis|Konstantinou|Goumas|Papanastasiou|Orphanides|Iakovides|Botsaris|Kokkinakis|Dimou|Triantafyllou|Angelides|Fragkos|Aslanidis|Papavasileiou|Doukas|Apostolidis|Mavrokordatos|Gakis|Marinos|Farmakis|Protopapas|Kostopoulos|Xenos|Mitropoulos|Polychronidis|Giannakopoulos|Margaritis|Xenakis|Diamantidis|Kanaris|Andrianopoulos|Drivas|Kyritsis|Vasiliadis|Kotzias|Kontopoulos|Michaelides|Iosifides|Kostoulas|Papachristos|Maris|Diamantis|Sklavos|Georgantas|Zervas|Kontos|Demertzis|Zografos|Volanakis|Despotopoulos|Kapsalis|Evaggelides|Soteriades|Drosos|Drosopoulos|Rozakes|Vrettos|Giannoulis|Karabelas|Damianidis|Mavrides|Zoumboulakis|Apostolakis|Karanastasis|Lambrou|Evangelou|Christopoulos|Skourtis|Trivizas|Trikoupis|Dragoumis|Politis|Terzakis|Argyros|Spyropoulos|Papapetrou|Andreou|Avgerinos|Kouros|Zachariades|Melas|Evangelatos|Gennimatas|Ziogas|Votsis|Sakellariou|Karalis|Karakatsanis|Rouphos|Lazaridis|Skarvelis|Doxiadis|Litras|Themelis|Nastos|Skylakakis|Tsiaras|Chasiotis|Vouros|Giotopoulos|Grivas|Thomopoulos|Pantelides|Gonatas|Voulgaris|Frangoulis|Chatzigiannis|Yiannakis|Tsakalotos|Papamichael|Ladas|Mystakidis|Andrikopoulos|Markopoulos|Prokopiou|Kefalas|Filippides|Giannaros|Galanopoulos|Polyhroniadis|Verykios|Damianos|Charalambides|Christou|Karras|Zois|Grigoriou|Kazakos|Kourakis|Patrikios|Markides|Antetokounmpo|Andreadakis|Zafiriou|Pylarinos|Michelis|Eleftheriou|Liapis|Fragkogiannis|Agapitos|Athanasios',
        places: 'Lekani|Pavlos|Kampanos|Episkopiko|Paramero|Dichori|Mesta|Lefkes|Irakleia|Agios Vlasios|Vordonia|Ftelia|Agiokampos|Sageika|Potamoula|Vasilies|Makrochori|Galaro|Mandra|Mpalas|Kaki Thalassa|Graikochori|Doukas|Avramis|Elaia|Argoules|Koptero|Grigori|Pestaniotika|Pontismeno|Markopoulo Oropou|Sykamino|Roustika|Katafito|Apesokari|Vastas|Vesini|Paravola|Skala|Kapsorrachi|Koutsochero|Roussospiti|Xirovrysi|Panethimos|Kastriotissa|Kaloneri|Kila|Palaiopoli|Platanos|Prasino|Krinida|Provatonas|Nea Mesangala|Fotakado|Rigio|Serviana|Laodikino|Dresthena|Achladia|Aigani|Keramates|Palaiohoraki|Avato|Skiti|Sitochori|Demati|Spathades|Fares|Galissas|Paleovrakha|Georgioupoli|Ayios Kyrillos|Thyrea|Oinoi|Kolokynthou|Koryschades|Dafnes|Manolada|Vavouri|Rodopoli|Neos Xerias|Argyropouli|Leucasium|Filoti|Simos Ioannidis|Tholopotami|Lofos|Phoinikia|Stathas|Kontias|Filia|Parparia|Voutes|Ampelouzos|Lourdata|Agios Spyridonas|Papouri|Kalanistra|Iria|Aggitis|Lazarata|Potamies|Krini|Ammoudia|Praetoria|Vissani|Gardiki Souli|Makrygialos|Agios Isidoros|Pefko|Kristoni|Agios Serafim|Keratokambos|Sofades|Vourliotes|Agios Dimitrios|Agia Theodoti|Keramitsa|Avlemonas|Krios|Vilivina|Kokkini Chani|Pentakorfo|Chidira|Kastanonas|Vourkoti|Varvasaina|Agia Thekli|Sergoula|Ivira Serron|Flambourari|Kato Souli|Agios Pavlos|Vatera|Kaspakas|Peza|Aianteio|Manna|Skouraiika|Neo Souli|Geraki|Liofyta|Platy|Milesi|Pournari|Pelagos|Anarrachi|Neapoli|Maroulas|Marathea|Tsoukalaiika|Farkadona|Sivas|Spilia|Skarpheia|Ayia Kyriaki|Nea Karvali|Dipotamo|Archontika|Peroulades|Esochi|Ellinopyrgos|Milatos|Mantaiika|Perivlepto|Anatoli|Elafos|Vrontados|Paschalia|Sevasti|Kato Kalesia|Agora|Alpochori|Kakovatos|Sardes|Glynado|Vlacherna|Kato Asites|Bochali|Emporeios|Kalos Agros|Chrysi|Argyrades|Stavrochori|Kini|Keryneia|Pirama|Kotsinas|Milliarado|Exochi|Rados|Polykarpi|Kallipefki|Finokalia|Kythera|Mesochora|Kato Potamia|Ano Milia|Kavallari|Aidonochori|Ano Viannos|Lilaia|Eleftherochori|Dendra|Vlachopoulo|Pigadoulia|Kardiani|Plytra|Chosti|Kalogeroi Trikala|Nea Sevasteia|Vaptistis|Demesticha|Lefka|Karaiskakis|Prinos|Protokklisi|Koniakos|Zachloritika|Evlalo',
    },
    turkish: {
        f: 'Zeynep|Ayşe|Esra|Özlem|Elif|Fatma|Emine|Pınar|Merve|Hatice|Burcu|Ebru|Özge|Yasemin|Ayşegül|Meltem|Tuğba|Çiğdem|Asli|Sibel|Dilek|Derya|Ceren|Gizem|Hande|Yeşim|Duygu|Hülya|Nur|Ezgi|Seda|Filiz|Büşra|Gözde|Arzu|Zehra|Leyla|Betül|Sema|Canan|Emel|Cansu|Aylin|Eda|Başak|Gamze|Ece|Demet|Nazlı|Didem|Tuğçe|Serap|Neslihan|Selin|Kübra|Gökçe|İpek|İrem|Semra|Dilara|Ayça|Selma|Mine|Gül|Sinem|Melike|Bahar|Funda|Meral|Meryem|Hilal|Tülay|Melis|Melek|Burçin|Berna|Serpil|Aslı|İlknur|Sevgi|Yıldız|Müge|Şule|Nilüfer|Tuba|Nesrin|Begüm|Çağla|Oya|Esin|Gönül|Ayfer|Sevim|Gülşah|Nilgün|Damla|İnci|Şebnem|Zerrin|Aysun|Işıl|Selen|Ayla|Ecem|Füsun|Nazan|Aysel|Birsen|Gülçin|Nihal|Figen|Aslıhan|Zeliha|Gülşen|Nurcan|Yeliz|Yağmur|Songül|Nihan|Sevinç|Mehtap|Sevda|Suzan|Eylem|Şeyda|Buket|Selda|Seher|Alev|Rabia|Sevil|Gülay|Handan|Nevin|Türkan|Gülsüm|Neşe|Senem|Esma|Ceyda|Nuray|Asuman|Münevver|Güler|Fulya|Reyhan|Defne|Simge|Melisa|Nilay|Ayşenur|Birgül|Lale|İdil|Ayten|Nalan|Suna|Hale|Şeyma|Gökçen|Gülden|Perihan|Safiye|Nurhan|Tülin|Sude|Ferda|Nil|Kadriye|Ayşen|Hacer|Gülcan|Nimet|Nurdan|Güzin|Şengül|Beyza|İlayda|Sümeyye|Seçil|Dilan|Necla|Hazal|Şevval|Saliha|Melahat|Neriman|Havva|Hafize|Jale|Naz|Şenay|Aynur|Feride|Nurten|Nuran|Şükran|Şerife|Sıla|Ayse|Cemre|Saadet|Rukiye|Öykü|Eylül|Kader|Aydan|Asiye|Fatoş|Esen|Beril|Rümeysa|Makbule|Sabiha|Elvan|Ceylan|Sara|Belgin|Gülseren|Seval',
        m: 'Mehmet|Ali|Ahmet|Mustafa|Hüseyin|Murat|Hasan|Ömer|Emre|İbrahim|Osman|Fatih|İsmail|Burak|Orhan|Yusuf|Hakan|Kemal|Can|Bülent|Metin|Cem|Gökhan|Onur|Serdar|Uğur|Abdullah|Halil|Mahmut|Özgür|Sinan|Süleyman|Erol|Alper|Serkan|Ümit|Barış|Umut|Mert|Erkan|Ibrahim|Recep|Muhammed|Cemal|Erhan|Levent|İhsan|Muhammet|Zeki|Furkan|Salih|Tolga|Emrah|Erdal|Volkan|Kerem|Faruk|Zafer|Engin|Şükrü|Yılmaz|Selim|Cihan|Kaan|Cengiz|Yunus|Adnan|Ayhan|Emin|Kenan|Yavuz|Selçuk|Arda|Eren|Oğuz|İlhan|Yaşar|Ramazan|Aydın|Ertuğrul|Kadir|Nuri|Oktay|Cemil|Ozan|Muzaffer|Bekir|Sedat|Hakkı|Turgut|Fuat|Doğan|İlker|Yiğit|Nihat|Arif|Enes|Adem|Atilla|Yasin|Ekrem|Serhat|Yüksel|Melih|Erdem|Ercan|Oğuzhan|İsmet|Ziya|Selahattin|Haluk|Fırat|Rıza|Celal|Koray|Okan|Semih|Mesut|Efe|Tevfik|Yalçın|Çetin|Özcan|Abdurrahman|Erdoğan|İrfan|Sami|Emir|Hikmet|Suat|Ufuk|Kâzım|Enver|Nurettin|Batuhan|Turan|Harun|Kamil|Fikret|Ersin|Özkan|Yakup|Şevket|Aykut|Sabri|Bilal|Necati|Berkay|Muharrem|Vedat|Cenk|Caner|Samet|Musa|Taner|Burhan|Cüneyt|Ferhat|Emirhan|Yücel|Aziz|Anıl|Nevzat|Mete|Tayfun|Ismail|Halit|Haydar|Hamdi|Savaş|Necdet|Faik|Alp|Hilmi|Tamer|Tarık|Ergün|Şahin|Eyüp|Cahit|Berk|Tahsin|Turgay|Muhammad|İzzet|Veysel|Naci|Bora|Soner|Sadık|Galip|Tahir|Tuncay|Sait|Atakan|Gürkan|Hamza|Muammer|Coşkun|Bayram|Utku|Çağrı|Abdulkadir|Cevdet|Hamit|Ünal|Çağatay|Önder|Adil|Ender|Mutlu|Şenol|Feridun|Ferit|Fahrettin|Akın|Niyazi|Bahadır|Ethem|Abdülkerim',
        u: 'Deniz|Bilge|Süreyya|İlkay|Evrim|Devrim|Şafak|Göksel|Sultan|Özden|Günay|Doğa|Işık|Ömür|Derin|Güner|Tansu|Merih|Bilgin',
        ff: 'Yılmaz|Öztürk|Şahin|Kaya|Yıldırım|Yıldız|Aydın|Özdemir|Çelik|Arslan|Kılıç|Demir|Doğan|Özcan|Çetin|Aksoy|Erdoğan|Özkan|Can|Yüksel|Turan|Şimşek|Yalcin|Aslan|Şen|Bozkurt|Güler|Köse|Bulut|Ünal|Koç|Erdem|Aktaş|Yücel|Özer|Acar|Çakır|Güneş|Sönmez|Korkmaz|Yavuz|Güven|Mutlu|Demirci|Polat|Işık|Yiğit|Coşkun|Akın|Eren|Ceylan|Kara|Tekin|Keskin|Ateş|Güngör|Albayrak|Gündüz|Kurt|Deniz|Avcı|Yazıcı|Uysal|Gül|Koçak|Uzun|Genç|Kahraman|Turgut|Güner|Kaplan|Çınar|Başaran|Gümüş|Uğur|Çolak|Toprak|Çiftçi|Öz|Aydoğan|Şener|Sarı|Köksal|Erol|Özen|Akyol|Akgül|Karataş|Gürsoy|Akgün|Cengiz|Aksu|Çalışkan|Yaşar|Sezer|Özçelik|Atalay|Çakmak|Alkan|Tuncer|Çelebi|Ünlü|Günay|Altun|Karaman|Oğuz|Gültekin|Çiçek|Akkaya|Bayrak|Karahan|Balcı|Duman|Demirel|Aydemir|Ekinci|Çevik|Bayram|Özbek|Güney|Sağlam|Gökçe|Savaş|Tosun|Taş|Karaca|Ercan|Türkmen|Özgür|Vural|İnan|Altay|Akbaş|Arıkan|Şentürk|Karakaş|Sezgin|Gündoğdu|Uçar|Bayraktar|Esen|Türkoğlu|Uslu|Akıncı|Ay|Tuna|Önal|Çağlar|Akbulut|Akçay|Yaman|Ergin|Akman|Ulusoy|Orhan|Kartal|Gürkan|Çoban|Gürbüz|Karadağ|Tunç|İlhan|Engin|Akay|Ertürk|Durmuş|Eroğlu|Türk|Altın|Oktay|Ergün|Budak|Kandemir|Emre|Özel|Ünsal|Demirtaş|Yüce|Koca|Bilgin|Baş|Durmaz|Dönmez|Gür|Türker|Aygün|Ayhan|Kılınç|Sarıkaya|Özsoy|Zengin|Karakaya|Akyüz|Dursun|Keleş|Küçük|Erkan|Baran|Altıntaş|Gürel|Çetinkaya|Akdemir|Alp|Önder|Tan|Topçu|Fırat|Akpınar|Duran|Atay|Turhan|Gök|Akdeniz|Subaşı|Akalın|Özmen|Aras|Uğurlu|Er|Akdoğan',
        fm: '',
        places: 'Artanada|Tuşba|Ortahisar|Xumbas|Tepecik|Budik|Sivrice|Yenikent|Camuliana|Kiphisos|Dom|Meydancık|Tepe Tarla|Taraklı|Kumarı|Demre|Yollarbaşı|Saimbeyli|Bolatlı|Erfelek|Kerpiçören|Suninc|Işınlı|Durak|İncirli|Akçahisar|Serindere|Kez|Bolvadin|Uzunmahmut|Başçiftlik|Güvenli|Öncüler|Yerhisar|Tekardıç|Lamyana|Toytepe|Döşnik|Qewax|Yukarıkızılen|Payamlı|Deniz|Tepeköy|İlyasbaba|Muratlı|Derinkuyu|Çelebi|Tekkeköy|Erimli|Karabıyık|Simena|Sinî|Çiftekoz|Gümüşgün|Işıklı|Daday|Usluca|Akoluk|Altınordu|Yukarı Şeyhan|Tatlıcak|Tazegül|Manisa|Sarıcakaya|Meriana|Ulukent|Kağındak|Ekindöver|Büyükçakırman|Zompa|Uğrak|Gökçepayam|Doruklu|Topçay|İncirlik|Pasinler|Bedirköy|Sevimli|Emet|Afşar|Çandır|Çobanlar|Tektaş|Gelbe|Tepeyolu|Akyürek|Darkale|Mahmudiye|Aşağı Mozi|Palas|Yenikarahisar|Savacık|Aslanbaba|Birdo|Saraydüzü|Simav|Güvercinevler|Yalınca|Mordarik|Yeşilalan|Pankin|Deretürbelinas|Pirê|Akori|Büyüknacar|Kızılağaç|Yavuzselim|Gündüzbey|Çalımlı|Mağaracık|Hocaoğlu|Konakyeri|Akarçay|Cevizli|Çiftlik|Derecik|Demirtepe|Aslanapa|Çarıklı|Niv|Sazlıçökek|Ninyat|Güder|Ergene|Onikişubat|Piroz|Baskil|Koçan|Kayahisar|Haliliye|Gümüş|Nephelis|Merkezefendi|Neoclaudiopolis|Mağara|Şehitnusretbey|Elbaşı|Divin|İpekyolu|Dulkadiroğlu|Sazlıkbaşı|Yumaklıcerit|Prons|Güzelsu|Eibos|Turlu|Olur|Yazlık|Kolhisar|Eyyübiye|Karesi|Philaea|Popar|Gelensu|Gebze|Deyrqube|Sapanlı|Kalkankale|Yazıhüyük|Darlo|Çifliçevre|Çavdarhisar|Defne|Arpalı|Bozkır|Soga|Selimiye|Dokuzkaya|Ocaklı|Herbak|Ortabahçe|Otluca|Beth Zabdai|Gümerdiğin|Aşağı Çayırlı',
    },
    caucasus: {
        f: 'Nino|Anna|Mariam|Tamara|Anahit|Karine|Nana|Marina|Ana|Ketevan|Rusudan|Maia|Manana|Irina|Tinatin|Eteri|Liana|Irine|Nərgiz|Sabina|Emma|Natalia|Sofia|Hélène|Natela|Yelena|Nelly|Vardouhi|Diana|Kristine|Mary|Tea|Irma|Leyla|Susanna|Alla|Eka|Salomé|Mzia|Lela|Gohar|Nina|Aida|Gvantsa|Maya|Fəridə|Armine|Ani|Marine|Sona|Margarita|Alina|Tamar|Laura|Leila|Lia|Khatuna|Inga|Hasmik|Nune|Elina|Elena|Salome|Medea|Natia|Sevil|Nigar|Anush|Naira|Gayane|Lyudmila|Nona|Ekaterine|Nato|Miriam|Lali|Elene|Rəhilə|Lilit|Lena|Margarit|Seda|Maka|Khatia|Tamuna|Tsira|Elmira|Rafiqa|Sevda|Silva|Maria|Greta|Eva|Tatevik|Tina|Sophie|Anastasia|Meri|Marika|Ekaterina|Ia|Nutsa|Sopiko|Nanuli|Neli|Oksana|Aysel|Amina|Khadija|Anastasiya|Arzu|Fidan|Ləman|Ulviyya|Sara|Dilara|Günay|Rosa|Venera|Meline|Angela|Marianna|Arevik|Rouzan|Valentina|Lusine|Larisa|Satenik|Tsisana|Tsiala|Nestan|Lamara|Vera|Nini|Makvala|Samira|Dinara|Aygün|Zülfiyyə|Olena|Aynur|Hokuma|Naila|Aybaniz|Khanim|Zarifa|Irada|Asya|Lala|Nazakat|Adila|Fatima|Ayan|Natavan|Fatma|Almaz|Narmin|Elnara',
        m: 'Giorgi|Davit|David|Levan|Irakli|Karen|Zurab|Georgy|Armen|Alexander|Vakhtang|Aleksandre|Guram|Otar|Nikoloz|Ashot|Vladimir|Robert|Revaz|Givi|Artur|Mikheil|Lasha|Aram|Albert|Tamaz|Nodar|Zaza|Ruben|Shota|Tengiz|Avtandil|Ali|Teimuraz|Boris|Yury|Gia|Arthur|Eduard|Hrant|Roman|Mikhail|Merab|Hayk|Tornike|Sergey|Ilia|Arman|Archil|Ara|Henrik|Konstantin|Vladimer|Nazim|Viktor|Akaki|Samir|Simon|Ruslan|Zaur|Elchin|Nika|Shalva|Vüqar|Suren|Vardan|Arsen|George|Mamuka|Paata|Beka|Fuad|Stepan|Malkhaz|Andranik|Nugzar|Grigol|Arif|Eldar|Edward|Vazha|Farid|Emin|Gocha|Gela|Temur|Martin|Rafael|Levon|Nikolay|Ramaz|Kakha|Zviad|Jemal|Aydın|Soso|Luka|Lado|Anzor|Vahe|Harutyun|Rafik|Gregory|Emil|Omar|Amiran|Murad|Anar|Kamil|Norayr|Edgar|Sargis|Jumber|Saba|Igor|Azer|Elvin|Elmar|Hovhannes|Mher|Rafayel|Valery|Sergo|Tariel|Ibrahim|Mammad|Ivan|Dmitry|Ioseb|Petre|Gogi|Elguja|Rashad|Felix|Arshak|Oleg|Niko|Vasil|Badri|Elizbar|Dmitri|Kakhaber|Valerian|Tsotne|Rasim|Vasif|Elnur|Tofig|Chingiz|Malik|Vahagn|Karapet|Gevorg|Aramayis|Razmik|Garnik|Michael|Samson|Konstantine|Vano|Kamran|Ilgar|Rustam|Mikayıl|Ceyhun|Ramiz|Asif|Parviz|Hikmat|Tural|Vagif|Samuel|Zaven|Petros|Erik|Mikael|Azat|Pavel|Leonid|Anatoly|Bidzina|Goderdzi|Rati|Aleksi|Dimitri|Anton|Nadir|Faiq|Ilham|Sardar|Tahir|Abbas|İlkin|Səbuhi|Vahan|Samvel|Gennady|Ivane|Andro|Edisher|Zaal|Mindia|Mirza|Javid|Mahmud|Ramin|Rafiq|Zöhrab|Rufat|Adil|Vazgen|Gor|Rudolf|Anushavan|Artyom|Spartak|Mamikon|Krikor|John|Sandro',
        u: '',
        ff: 'Grigorian|Mamedov|Hovhannisyan|Sargsyan|Aliev|Harutyunyan|Əliyev|Abdullayev|Hüseynov|Margaryan|Petrossian|Hakobyan|Arutyunyan|Hajiyev|Mammadov|Mkrtchyan|Abbasov|Ghazaryan|Bagrationi|Guliyev|Abrahamyan|Avetisyan|Martirosyan|Abashidze|Kərimov|Quliyev|Karapetyan|Ibraguimov|Poghossian|Vardanyan|Manukyan|Akopyan|Davtyan|Khachatryan|Japaridze|Tovmasyan|Ağayev|Gevorgyan|Beridze|Shengelia|Mnatsakanyan|Hasanov|Asatiani|Jafarov|Chkheidze|Lortkipanidze|Maisuradze|Bağırov|Minassjan|Machavariani|Giorgadze|Akhmedov|Grigoryan|Hayrapetyan|Bolkvadze|Gelashvili|Abuladze|Kapanadze|Əliyeva|Melkonyan|Ioseliani|Gotsiridze|Bayramov|Kerimov|Shahinyan|Kocharyan|Nazarian|Ambartsumian|Barseghyan|Vartanian|Sahakian|Akhvlediani|Kalandadze|Bakradze|Kvaratskhelia|Lezhava|Hüseynova|Babayev|Ismayılov|Howhannisjan|Voskanyan|Kipiani|Tsintsadze|Nadiradze|Janelidze|Aleksidze|Mammadova|Aslanov|Galstyan|Arakelyan|Kutateladze|Gabunia|Metreveli|Makharadze|Kazimov|Alizadeh|Sultanov|Khalilov|Məhərrəmov|Arzumanyan|Movsisyan|Javakhishvili|Rukhadze|Chikovani|Dadiani|Arveladze|Tsereteli|Kavtaradze|Rekhviashvili|Kakabadze|Davitashvili|Asgarov|Nabiyev|Mehdiyev|Vəliyev|Ahmadov|Musayev|Afandiyev|Nalbandian|Safaryan|Kandelaki|Kobakhidze|Iashvili|Gogoladze|Khutsishvili|Nozadze|Tevzadze|Chelidze|Aliyeva|Mustafayev|Poghosyan|Mkhitaryan|Babayan|Ohanian|Darbinyan|Muradyan|Badalyan|Melikyan|Sukiasyan|Eristavi|Burjanadze|Tsiklauri|Dolidze|Urushadze|Antadze|Natsvlishvili|Chavchavadze|Sikharulidze|Mchedlishvili|Lobzhanidze|Mgeladze|Ghonghadze|İsayev|Safarov|Akhundov|Aliyev|Mansurov|Tumanyan|Simonian|Ghukasyan|Zakaryan|Manasyan|Nersessian|Nakashidze|Adamia|Mikeladze|Gachechiladze|Jishkariani|Dvalishvili|Batonishvili|Gogichaishvili|Petriashvili|Razmadze|Tabatadze|Cheishvili|Mustafayeva|Gurbanova|Vakilov|Alakbarov|Əzizov|Şükürov|Hashimov|Suleymanov|Baghdasaryan|Sahakyan|Gasparyan|Azatyan|Petrosyan|Papikyan|Gasparian|Aslanyan|Kakhiani|Chkonia|Todua|Oniani|Mgaloblishvili|Gamkrelidze|Gurgenidze|Ivanishvili|Kiknadze|Zhvania|Nadareishvili|Burchuladze|Chanturia|Skhirtladze|Baramidze|Barbakadze|Zoidze|Salukvadze|Megrelishvili|Margvelashvili|Gogiashvili|Pavliashvili|Bakhtadze|Jikia|Macharashvili|Begiashvili|Ismayilova|Qasımov|Talibov',
        fm: '',
        places: 'Tontobeti|Okhiri|Qanchaveti|Chrdileti|Kheoba|Goreti|Dzirkoki|Nazigina|Guguti|Rekha|Chanieti|Kortskheli|Bakhchalari|Areshperani|Ozhora|Kasata|Sakire|Şatırlı|Chlou|Monasteri|Okroskedi|Bağtala|Zvare|Saribari|Rokhi|Ochkhomuri|Armazi|Kirtsina|Tsnelisi|Gvandra|Ukangori|Vake|Bezaqlo|Qazita|Khumeni-Natopuri|Raro|Mtisdziri|Khakheti|Chalisubani|Akhalisa|Khurcha|Eçara|Kirovi|Tabatskuri|Kumurdo|Shashikvara|Tanditsqaro|Sabereti|Sakodakhjini|Zemo Achabeti|Shamgona|Stirpazi|Kvemo Nakalakevi|Zemo Kabuzta|Dimi|Erkenants|Sartichala|Sajvare|Zəfəran|Geri|Vakijvari|Samarkvalo|Kvemo Tsiri|Meore Otobaia|Zemo Birtskha|Gudava|Nakreba|Tkhela|Pirveli Otobaia|Parazi|Saguramo|Okumi|Lalkhorali|Zghvaia|Adzigezhi|Zemo Khvtse|Useinkendi|Godgadzeebi|Arkhiloskalo|Gəndov|Prinevi|Gogieti|Verona|Kamani|Kvemo Cheliata|Satave|Bukistsikhe|Sokhta|Ksuisi|İlxıçılar|Arboshiki|Natsatu|Matsimi|Bezhaantkari|Najikhuri|Jali|Mukuzani|Bilbilək|Volodarskoe|Demeta|Saghamo|Nagomari|Lecharaie|Arghunia|Shalgyakh|Charekauli|Iukho|Archeuli|Valita|Togoni|Delkani|Somkhuri Anukhva|Satkhe|Dzeglevi|Zemo Korsevi|Prisi|Garueti|Akhali Akvaskia|Kvemo Khvtse|Kekhvi|Bokhvauri|Tərxanlı|Gorana|Dikhazurga|Aqvarashi|Kvemo Birtskha|Ninigori|Bandza|Zana|Naka|Jumiti|Potskhoetseri|Tseghveri|Sabuliskirio|Ochubure|Kvemo Okona|Pichvebiskhevi|Amamlo|Didkhevi|Tandelta|Goraberezhouli|Sagunio|Ipnari|Kharbali|Askana|Orulu|Vani|Kheiti|Gogolesubani|Gdu|Kroza|Shabatkvara|Kachreti|Dzalisi|Geta|Kvemo Machkhara|Artsevi|Nadikvari|Makhisi|Vashliani|Zemo Qornisi|Svideba|Ghduleti|Chermakavan|Araplo|Kvemo Apiancha|Lesa|Pichvigvina|Potskhveriani|Mebrune|Qalacıq|Veshkudeli|Godogani|Eseta|Kvemo Mskhalgori|Aatsi|Zemo Gali|Paravani|Tkemlovana|Narjkheu|Vertqvichala|Bajigata|Meore Okhurei|Mushevani|Ergeta|Seribalta|Metelevka|Roro|Khelchua|Tamarisi|Kurtlari|Sukanaantubani|Mandikori|Zemo Ambreti|Okhoja|Adzghapsha|Okrokana|Sveri|Zalda|Zurgovana|Mamkhuti|Gozo|Reshevie|Zemo Karabulakhi|Maçaxı|Tkispiri|Kora|Gomareti|Eltura|Aspara|Söyüdlü|Petriani|Kvemo Roka|Japana|Tsavkisi|Tsitelmta|Tsala|Varkhuno|Khtsisi|Ziari',
    },
    arabic: {
        f: 'Nadia|Fatima|Amina|Sara|Leila|Mona|Khadija|Sarah|Yasmine|Samira|Fatma|Rania|Asma|Amal|Meriem|Souad|Amira|Huda|Laila|Maha|Wafaa|Salma|Lina|Farida|Samia|Lamia|Iman|Malika|Sonia|Amel|Aya|Mariam|Nada|Karima|Heba|Sahar|Marwa|Latifa|Hamada|Reem|Maya|Zohra|Zeynep|Jamila|Chaima|Rim|Aida|Nadiyah|Hind|Fatiha|Kaouther|Omaima|Myriam|Olfa|Nabila|Nadine|Imane|Salima|Mouna|Nesrine|Habiba|Aicha|Kenza|Aïcha|Selma|Eman|Hana|Jana|Samar|Nawal|Nora|Zineb|Sofia|Malak|May|Faten|Faraḥ|Naima|Inès|Sihem|Najla|Hayat|Hanane|Anissa|Dalila|Sarra|Magda|Hanan|Rahma|Najat|Saida|Lilia|Amale|Nezha|Soumaya|Leïla|Jihan|Abeer|Noura|Aziza|Munira|Widad|Bouchra|Mounia|Maroua|Monia|Mariem|Hela|Yasmin|Rana|Awatef|Manal|Amani|Afaf|Siham|Lara|Haifa|Meryem|Rachida|Yasmina|Djamila|Manel|Khawla|Dalia|Randa|Sanaa|Ibtissam|Naïma|Yousra|Hajer|Doaa|Fouzia|Layla|Yara|Rita|Rima|Ikram|Lydia|Nassima|Sabrina|Rym|Yosra|Elham|Nahed|Mai|Nancy|Azza|Maria|Katia|Touria|Zahra|Houria|Feriel|Abir|Zeineb|Emna|Reham|Inji|Donia|Fathia|Ahlam|Basma|Caroline|Soraya|Zeina|Hafida|Soukaïna|Hasna|Halima|Lynda|Sirine|Faiza|Ahlem|Boutheina|Dorra|Sherine|Menna|Shayma|Noha|Miriam|Hend|Maryam|Nelly|Esra|Carmen|Sandra|Marie|Suhaila|Safia|Wassila|Hayet|Rihab|Fayza|Izza|Madiha|Nagwa|Jasmine|Hagar|Radwa|Shahd|Mirna|Mary|Safa|Sanae|Rola|Karen|Maram|Mayada|Loubna|Soumiya|Sabah|Dounia|Tassadit|Baya|Linda|Kahina|Ghania|Sabrine|Syrine|Jalila',
        m: 'Mohamed|Muhammad|Ahmed|Ahmad|Ali|Abdullah|Ibrahim|Mahmoud|Hassan|Omar|Samir|Abdelaziz|Mustafa|Hussein|Karim|Rachid|Youssef|Nabil|Salah|Mustapha|Adel|Mohammad|Waleed|Kamel|Osama|Hamza|Abdelkader|Saeed|Noureddine|Habib|Khaled|Fouad|Tarek|Sami|Kamal|Joseph|Adnan|Brahim|Amine|Saad|Mourad|Ismail|Aziz|Jamal|Driss|Yusuf|Farid|Salih|Mounir|Lotfi|Yassine|Alaa|Adil|Issam|Abbas|Michel|Salim|Hédi|Nasser|Tawfik|Hamid|Moncef|Hisham|George|Saïd|Aymen|Faisal|Hicham|Bashir|Ayman|Khalil|Abdelkarim|Sofiane|Said|Ridha|Anis|Hamdi|Yahya|Elias|Mostafa|Tahar|Amin|Nizār|Marwan|Mokhtar|Georges|Larbi|Fathi|Mohsen|Mansour|Zakaria|Samy|Ziad|Amr|Amir|Imad|Ammar|Djamel|Hichem|Fahad|Faouzi|Badr|Ghassān|Rafik|Yasser|Haitham|Jamil|Antoine|Yacine|Magdi|Hasan|Pierre|Jean|Sherif|Sid|Hatem|Hakim|Faïçal|Youcef|Reda|Maher|Wael|Bilal|Mohamad|Abdelhamid|Slim|Fuad|Rami|Amar|Anwar|Tariq|Jalal|Anas|Akram|Redouane|Abdelmalek|Fethi|Taha|Abderrahim|Abdellah|Sadok|Adam|Bilel|Hosam|Farouk|Abdul|Abdallah|Jamel|Tamer|Riad|Mohannad|Soufiane|Boualem|Ghazi|Fares|Kamil|Raouf|Hashim|Mouloud|Ayoub|Azzedine|Ashraf|Sabri|Hamed|Paul|Salman|Malek|Abdellatif|Abderrahmane|Lamine|Houssem|Mongi|Moez|Gabriel|Suleiman|Nassim|Jawad|Younes|Atef|Elie|Bachir|Miloud|Rabah|Hocine|Bassem|Zouheir|Slimane|Subhi|Moussa|Haidar|Tarik|Hikmat|Chérif|Riadh|Chokri|Raymond|Basil|David|Mohand|Nejib|Ihab|Walid|Turki|Hadi|Qais|Abdelwahab|Hamadi|Ramy|Mamdouh|Nicolas|Bassam|Ayad|Taïeb|Imed|Slaheddine|Robert|Hosni|Charles|Mahdi|Nadim',
        u: 'Raja|Nihad',
        ff: 'Ibrahim|Mohamed|Hussein|Boushaki|Ahmed|Salem|Mansour|Khalil|Haddad|Trabelsi|Hassan|Khoury|Ayari|Mahmoud|Youssef|Gharbi|Saleh|Moussa|Labidi|Khatib|Mostafa|Amin|Alaoui|Chebbi|Fahmi|Ali|Zaki|Ismail|Al-Jabburi|Abdelaziz|Hamdi|Hammami|Fouad|Nasr|Barakat|Aoun|Ayadi|Sassi|Suleiman|Ammar|Amer|Awad|Hegazy|Issa|Al-Masri|Hamada|Masmoudi|Helmy|Hamza|Attia|Ayed|Maalouf|Bennani|Saidi|Abid|Meddeb|Magdy|Hosni|Dagher|Daoud|Al-Harbi|Tounsi|Karoui|Selim|Hafez|Mustafa|Farghali|Farhat|Shehri|Chamoun|Hayek|Ziani|Oueslati|Amri|Miled|Said|Abbas|Taha|Atiyah|Hanna|Hariri|Naccache|Mohammed|Ghosn|Gemayel|Al-Jannabi|Al-Zubaidi|Cohen|Belkacem|Bouzid|Belaïd|Arfaoui|Ayachi|Marzouki|Dridi|Abdel|Hamdy|Karim|Nassar|Abboud|Al-Shehri|Alqahtani|Matar|Tamimi|Benjelloul|Berrada|Marzouk|Salhi|Mejri|Triki|Jebali|Selmi|Soliman|Khaled|Kandil|Darwish|Hasan|Sabry|Osman|Zulfikar|Eddé|Hammoud|Najjar|Al-Maqdisi|Hashimi|Slaoui|Boutiche|Brahimi|Mabrouk|Rekik|Besbes|Jouini|Yahyaoui|Bahri|Sghaier|Baccouche|Touati|Jaziri|Missaoui|Ezzat|Shafik|Gamal|Sultan|Abdalla|Anwar|Seif|Abdelhamid|El-Sayed|Morsi|Shehata|Makkawi|Abdallah|Badran|Harb|Alghamdi|Lahoud|Daher|Tabet|Husseini|Al-Atassi|Al-Ani|Al-Bayati|Barghouti|Jirari|Chraïbi|Zniber|Zitouni|Mathlouthi|Zouari|Turki|Farid|Aly|Adel|Mokhtar|Badawi|Afifi|Sharaf|Al-Banna|Diab|Al-Khawly|Labib|Abdul-Majid|Abdelwahab|Hamid|Al-Sherbiny|Sayed|Hakim|Saïd|Hashem|Khalifa|Al-Qarni|Boutros|Jumblatt|Beydoun|Kabbani|Halabi|Barzani|Al-Dulaymi|Debbagh|Cherkaoui|Alami|Belkhodja|Talamali|Toubal|Kerbouche|Rahmoune|Chaabane|Nasri|Kilani|Mahjoub|Zaibi|Cherni|Hesham|Mubarak|Maher|Saker|Sharif|Allam|Atef|Habib',
        fm: '',
        places: 'Akchour|Hawayeq|Aziziyeh|Muhammad Tuleib|Al Safi|Talmenes|Herbel|Umm Jbab|Jamla|Humaithara|Mozra|Lahaya|Qaraqoinlu|Anadan|Sidi Addi|Reha Ben Mahmoud|Lahmamda|Tarihant|Komane|Nobol Elkhatib|Qossiyeh|Rima|Dekon|Al-Masmiyah|Deir Sharqi|Taldara|Tal Sekkin|Tal Mizab|Kimar|Al Harajiyyah|Aqrabuz|Southern Rasm Elharmal|Dabis|Maar Shamshah|Deir Ali|Tal Hattabat Elbab|Mqeilibeh|Tal Elosud|Eastern Sweida|Kaskis|Qastal Jend|Abu Talha|Efra|Bsheili|Asharneh|Abzemo|Al-Dreij|Batenta|Al-Sahwah|Kafr Ellahaf|Sheikh Yousef|Jbine|Rasm Eltawil|Dishasha|Amheida|Ayn Qadib|Ejaz|Muhasan|Herf Mtur|Dahr Safra|Che Village Area|Beznaya|Rash Castle|Kerak|Najran|Ablah|Birma|Abu Rweil|Khyara|Basuta|Assif El Hammam|Tal Shnan|Tiwal|Ifni|Samad|Al-Shuhayl|Suran|Qamula|Kharab Nas|Sif El Menadi|Alghwaben|Tell Khanzir|Thaheriya|Al Aqab|Maarkaba|Maasaran|Kafir|Al Hussayn|Eldib|Al-Taybah|Baka|Bouhira|Tal Sabeen|Mreiheb|Aqraba|Mezraya|Garagos|Ras Ahmar|Tal Hasel|El-Sheikh Sa\'id|Ouled Si Abdallah|Jarjnaz|Kafr Aruq|Al-Budi|Goug|Oum El Achar|Jeb Elbashama|Salhiyeh|Arada|Shaarah|Al-Qanjarah|Jaykoor|Takrouna|Tall Battal|Sharabas|Bab Boudir|Matnin|Hassi Khebi|Kafr Laha|Al-Mukhtariyah|Yahmul|Al-Qisa|Zakiyah|Matab Elburashed|Kahil|Kafr Ram|Ouled Si Ali|Thamalout|Al-Nufour|Khawabi|Dorah|Qteirat|Ankawi|Al-Hawash|El Mahameed|Birmatou|Mamir|El Mey|Ra\'îl|Kafr Battikh|Simira|Mjeimer|Tell Ashtara|Tin Elsabil|Kherbet Eljoz|Jeb Naassan|Jid|Qalidin|Lweibdeh|Ain Dara|Dreisiyeh|Bir Bakkar|Fatqa|Kafr Halab|Darbandokeh|Qamari|Beni Maaguel|Sarqala|Khilfah|Qarqur|Badush|Aqrabiyah|Kawkab|Al Thaala|Kfeir Yabous|Hmeira|Tannurin|Talan Teidit|Birqash|Mukayshifah|Zarcine|Tocolsida|Maabatli|Shmuka|Qasrok|Sahnaya|Qastal Miqdad|Dmeineh|Az Zughbah|Kirsana|Burraq|Madabe|Ram Jabal|Aïn Sadra|Qaramel|Hlabta|Serghaya|Rawda|Bimalkah|Al-Safsaf|Talhuthan|Achabou|Sama Elbardan|Teffahta|Manzul|Al-Kishkiyah|Al-Kafr|Sheikh Hilal|Obudan|Al-Safsafah|At Tannumah|Shur|Hajj Ali|Nimreh|Arak|Al-Bilaliyah|Ard Elwata|Raheb|Shinan|Tal Agher|Imehrou|Bawabiyah|Mudawwara|El-Qalamun|Ammas|Kharita|Al-Qassabin|Khrus|Tarat|Coma',
    },
    persian: {
        f: 'Maryam|Fatemeh|Zohreh|Zahra|Samaneh|Fahimeh|Afsaneh|Sara|Bahareh|Leila|Ruqayyah|Mahsa|Sepideh|Parvin|Farzaneh|Sahar|Nafiseh|Mina|Fereshteh|Samira|Massumeh|Maliheh|Soudabeh|Khadija|Shirin|Negar|Elham|Raheleh|Azadeh|Fatima|Marzieh|Katayoun|Mahdieh|Marjan|Farideh|Homa|Nazanín|Fariba|Nilufar|Nazila|Neda|Roya|Atefeh|Zhila|Shahla|Parvaneh|Mozhgan|Somayyeh|Soraya|Elaheh|Mona|Farnaz|Nahid|Soheila|Hengameh|Jaleh|Maedeh|Shabnam|Melika|Mahtab|Mitra|Sanaz|Pegah|Ameneh|Simin|Behnaz|Hamideh|Minoo|Bita|Sousan|Negin|Maral|Nasim|Parisa|Mahdiyeh|Zeinab|Kobra|Reyhaneh|Azita|Bahar|Mahvash|Mahin|Shaghayegh|Haydeh|Mehrnaz|Farida|Ghazaleh|Mariam|Manijeh|Mahboubeh|Sedigheh|Lily|Vida|Shiva|Anahita|Shahrzad|Parastoo|Mahshid|Sadaf|Monir|Hanieh|Mandana|Shohreh|Ashraf|Setareh|Leili|Mahnaz|Parivash|Touran|Sarina|Niousha|Tara|Susan|Nayereh|Hajar|Rana|Parinaz|Tayebeh|Solmaz|Hoda|Zaynab|Faraḥ|Azar|Laleh|Janet|Aida|Khatereh|Narges|Sima|Sharareh|Hadis|Gohar|Hadiseh|Noushin|Sholeh|Kimia|Baran|Marina|Akram|Anna|Behnoosh|Farkhondeh|Sareh|Mehrangiz|Rosa|Victoria|Bibi|Farangis|Fakhri|Mahdokht|Tahereh|Hana|Homeyra|Roshanak|Ladan|Yasmin|Natasha|Zainab|Forough|Donya|Firoozeh|Elnaz|Tahmineh|Sarah|Mehrnoush|Naheed|Atena|Golrokh|Raha|Lida|Saghar|Yalda|Mobina|Ava|Zakia|Nadia|Suraya',
        m: 'Mohammad|Ali|Reza|Ahmad|Hossein|Mohammad-Ali|Amir|Hassan|Mohsen|Hamid|Muhammad|Abbas|Mahmoud|Behrouz|Murtuza|Mohammad-Reza|Hussein|Saeed|Mostafa|Behnam|Saeid|Ebrahim|Parviz|Masoud|Majid|Hadi|Nasser|Farhad|Abdullah|Ruhollah|Javad|Gholamreza|Akbar|Ali-Asghar|Hamed|Omid|Mojtaba|Iraj|Milad|Mahdi|Eḥsan|Mehrdad|Abolfazl|Siavash|Bahman|Amirhossein|Babak|Mansour|Vahid|Abdul|Manouchehr|Bijan|Esmaeil|Arash|Hasan|Karim|Amin|Ramin|Habib|Jalal|Bahram|Jamshid|Ali-Mohammad|Davud|Hamidreza|Khosrow|Nima|Afshin|Jawad|Ibrahim|Sadegh|Fereydun|Amir-Ali|Rahim|Kamran|Bagher|Behzad|Iman|Keyvan|Asghar|Nader|Dariush|Farid|Mohammad-Javad|Yadollah|Abdolreza|Abolghasem|Shahram|Maytham|Mehran|Ardeshir|Kaveh|Sina|Abazar|Houshang|Payam|Peyman|Gholamhossein|Kazem|Ja\'far|Navid|Yahya|Pejman|Habibollah|Sirous|Homayoun|Farzad|Ezatullah|Kourosh|Farshid|Mohammad-Taghi|Arsalan|Kambiz|Yousef|Sam|Jamal|Rasoul|Ghasem|Gholamali|Kamal|Jalil|Hashim|Arman|Soheil|Siamak|Aziz|Samad|Daniel|Sasan|Mohamad|Armin|Ismail|Mustafa|Hojjatollah|Zabihollah|Mazyar|Pouya|Pouria|Rahman|Abolhassan|Asadollah|Jahangir|Yusuf|Hooman|David|Mohamed|Fariborz|Shapour|Kioumars|Soroush|Pedram|Nosratollah|Sohrab|Said|George|Sattar|Heydar|Anoushiravan|Cyrus|Mahmud|Salar|Hessam|Faramarz|Hojjat|Mirza|Kianoush|Farshad|Jafar|Saleh|Ahmed|Ahad|Touraj|Nasrollah|Hushang|Khalil|Shahab|Mani|Hussein-Ali|Adel|Rouzbeh|Taqi|Saman|Shervin|Rashid|Danial|Salman|Farrokh|Saber|Emad|Robert|Seyed|Mohammadamin|Anwar|Daud|Sardar|Najibullah|Shahriar|Moeen|Heshmat|Assadollah|Behrang|Abdolali|Adnan|Baba|Arya|Farzin|Bahador|Hormoz|Younes|Sajjad|Khashayar|Irfan|Jan|Ardalan|Manuchehr|Gholam|Arif|Andranik|Fuad|Ata',
        u: 'Shahin',
        ff: 'Ebrahimi|Heidari|Ghorbani|Tehrani|Mohammadi|Hosseini|Ahmadi|Karimi|Sadeghi|Jafari|Mousavi|Kazemi|Afshar|Hashemi|Bagheri|Abbasi|Asadi|Soltani|Alizadeh|Amiri|Amini|Rezaee|Moradi|Ansari|Nouri|Tabatabaei|Soleimani|Raḥimi|Zamani|Jafarian|Nazari|Rahmani|Azizi|Gholami|Bahrami|Moghaddam|Najafi|Farahani|Norouzi|Hatami|Yazdi|Akbarzadeh|Emami|Shariati|Moradian|Ghaffari|Zadeh|Akbari|Ghasemi|Habibi|Fallah|Bayat|Sharifi|Shirazi|Khosravi|Asgari|Kalhor|Kiani|Rouhani|Salimi|Salehi|Rajabi|Shahbazi|Abdollahi|Latifi|Esmaeili|Pahlavi|Massoumi|Zarei|Zahedi|Kashani|Rafiee|Taheri|Rostami|Eslami|Abdi|Aslani|Mahmoudi|Safavi|Khalili|Hosseinzadeh|Tahmasebi|Mehdipour|Rabiei|Goudarzi|Mostafavi|Majidi|Aghaei|Mohammad|Fathi|Nemati|Tavakoli|Bakhtiari|Zare|Sajjadi|Hejazi|Mirzaei|Yousefi|Mahdavi|Saberi|Razavi|Dehghani|Azimi|Rashidi|Mohebbi|Eskandari|Amani|Sadri|Rezaei|Dehghan|Jahangiri|Vaziri|Saeedi|Samadi|Talebi|Husseini|Rahmati|Foroughi|Tabrizi|Nejad|Mehrabi|Momeni|Shams|Qazvini|Lotfi|Ramezani|Khan|Karzai|Haqqani|Akhavan|Afshari|Khodayari|Arab|Shojaei|Haghighi|Fatemi|Beheshti|Bakhshi|Javadi|Abedini|Jalali|Ahmadzade|Ghahremani|Shahidi|Ebadi|Motamedi|Massoudi|Mokhtari|Shafiei|Askari|Rashidian|Ashtiani|Sheibani|Sobhani|Behnam|Safaei|Mansourian|Boroumand|Jazayeri|Vakili|Azadi|Haddadi|Zandi|Nasiri|Sabet|Khatami|Yazdani|Naseri|Azad|Jabbari|Namazi|Davoodi|Mohseni|Ranjbar|Pakzad|Teymouri|Dehkordi|Derakhshani|Ashouri|Karami|Shah|Sadat|Hedayat|Larijani|Nabavi|Hassanpour|Khadem|Sadr|Rasouli|Khamenei|Abtahi|Moshiri|Vaezi|Bigdeli|Behzad|Pezeshkian|Grigorian|Madani|Taghavi|Alipour|Shahriari|Zanjani|Maghsoudlou|Keshavarz|Izadi|Esfandiari|Ali|Ghadami|Khademi|Dadkhah|Shabani|Barzegar|Hekmat|Forouhar|Javan|Mazaheri|Attar|Nosrati|Khomeini|Vahidi',
        fm: '',
        places: 'Abu Feli|Chenareh|Bujin|Kalat|Alanjeh|Jirud|Alamdar|Qaleh-ye Zendlij|Biglarabad|Spina|Razgeh|Besatin|Baghcheh|Arjanavand|Baba Nazar|Chaheh|Gezeh|Tamber Beyg|Darrud|Shulgareh|Murdi|Dalu|Tula|Darbast|Soleymanabad|Mahmudiyeh|Arjrud|Nakin|Achreshiyeh-ye Bozorg|Ayr|Bandu|Gardiglan|Piazabad|Siah Tak|Qeshlaq Pol|Rudbari|Naserabad|Khashauh|Ab Khugan|Ab Jahan|Pas Qaleh|Ab Barik|Shavand|Ab Tasuleh|Chakasheh|Dizaj|Kashuni|Abu Khazravi|Fasijan|Rudak|Bon Chenar|Ab Davan|Gondeh Jin|Ab Chendar|Zarghun Shar|Ab Shuri|Khushinan|Kord Kand|Akhtachi|Andis|Ab Mishan|Ab Qanat|Do Ab|Samiran|Nakilabad|Tabas|Sulgheh|Bian|Abu Gharib|Aliabad|Sulab|Absabad|Sheykhabad|Parluk|Siah Darreh|Farghamu|Gozar Gajin|Ab Hamam|Kalateh-ye Hajji Nasir|Yurqol|Tui Jin|Jabri|Abu Shakar|Kayer|Aqcheh Lucheh|Dashkasan|Ab Razak|Mahmudvand|Khalatabad|Kislan|Qarah Char|Bazangan|Legzi|Do Tusuru|Ghazyatan|Bandanow|Kordeyan|Sufiabad|Irab|Aq Tappeh|Khash|Abad|Shush Ab|Rahatabad|Dow Baraleh|Fiazaman|Emamzadeh Abbas|Miangaran|Jazandar|Hermeyak|Qezelabad|Shahid|Shaban|Babus|Karuiyeh|Hudaraj|Shahrab|Baba Qasem|Sahmui-ye Shomali|Bikh|Kani Niaz|Tikanlu|Shili|Mobarakabad|Pordanjan|Yasbolagh|Qaleh-ye Shater Bali|Panbeh Dar|Ajqan|Ab Mal|Dowlatabad|Kucheh Tala|Bastam|Kani Miran|Qelich Tappeh|Halaj|Bolagh|Shiravand|Dowleh Sir|Kheyaru|Molverdi|Anbar Qanbar|Ab Garmak|Abu Seyleh-ye Sofla|Kavanaj|Meysamabad|Polur|Quzlijeh|Cheshmeh Ali|Dayu|Ab Kharzahreh|Varqestan|Jorgorh|Bibi Khatun|Kani Seyyed Shokereh|Darreh Sabz|Mahbar|Ortagol|Qarakand|Baverdan|Azizabad|Sinak|Pir Beg|Sudinabad|Chopoqlu|Baraband|Aqcheh Kahriz|Darreh-ye Ebrahim|Abu Alimeh|Jannatabad|Sang Ab|Hermêle|Shor Shoreh|Yengi Molk|Hongdan|Kavmeleh|Uzuntash|Kureh Zar|Darreh Chah|Kilaneh|Churmaq|Akanlu|Bukhlu|Gureh Qaleh|Bid Kaneh|Zapon|Dul Pamu|Asadabad|Ab Bid Kardakaneh|Kamandan|Ab Ghar|Pileh Jin|Heyran|Ab Cheshmeh|Qaleh-ye Shir Khan|Kadalak|Mansurabad|Sarhulan|Khvajeh Hoseyni|Qaleh-ye Fattahiyeh|Ravan|Sahali|Arisman|Cheshmeh Valad|Malqarani|Sabzabad|Darreh Mirza|Abu Direh|Abu Geraniyeh-ye Yek|Mohammadabad|Samavak|Salehi|Barreh Farakh|Kamam|Haftabad|Abu Geraniyeh-ye Do|Vafs|Qarah Aghaj|Chahar Cheshmeh|Shewaki',
    },
    hebrew: {
        f: 'Yael|Michal|Ruth|Rachel|Tamar|Miriam|Anat|Maya|Esther|Dana|Noa|Naomi|Sarah|Rivka|Anna|Efrat|Leah|Dalia|Sara|Judith|Hanna|Shoshana|Orly|Nurit|Ronit|Ilana|Orit|Moran|Rina|Hila|Iris|Tali|Irit|Dafna|Ayelet|Hana|Keren|Dorit|Einat|Edna|Hannah|Orna|Aliza|Hadas|Yehudit|Ella|Shulamit|Na\'ama|Aviva|Lea|Malka|Sigal|Dvora|Inbal|Hagit|Galit|Shani|Ofra|Osnat|Tova|Vered|Liat|Pnina|Sivan|Ada|Meirav|Mira|Karin|Bracha|Ester|Olga|Meytal|Tzipora|Talia|Smadar|Ora|Neta|Gila|Noga|Bella|Eva|Batya|Limor|Nili|Amira|Tamara|Danielle|Shlomit|Alona|Marina|Nechama|Nava|Chaya|Galia|Alma|Lihi|Shir|Yaara|Idit|Elisheva|Chava|Mor|Maria|Nina|Aya|Reut|Rebecca|Nitza|Hagar|Yifat|Maayan|Varda|Yocheved|Margalit|Zahava|Ruti|Lilach|Dalit|Liora|Netta|Daniella|Carmit|Rakefet|Alice|Merav|Elena|Daniela|Renana|Amalia|Adina|Lena|Inbar|Rinat|Shiri|Lia|Yuliya|Helena|Chana|Zvia|Mina|Paula|Shirley|Ziva|Tami|Diana|Hadassa|Mika|May|Polina|Rita|Irina|Sarit|Natalie|Miri|Mia|Rona|Ahuva|Karen|Nirit|Drora|Lily|Eti|Nicole|Alina|Gali|Svetlana|Avigail|Rahel|Edith|Masha|Betty|Carmela|Ofira|Deborah|Dora|Eliana|Mary|Sari|Nira|Sagit|Revital|Raheli|Shula|Alexandra|Hedva|Geula|Katia|Ariella|Shifra|Lili|Yana|Linda|Bilhah|Hava|Shelly|Einav|Noya|Kinneret|Zilla|Tehila|Adva|Yemima|Dália|Tatiana|Daphne|Mona|Irena|Larisa|Rut|Anastasia|Stella|Emma|Hilla|Bat-Sheva|Hassia|Yonit|Avishag|Gerda|Shimrit|Lydia',
        m: 'Moshe|David|Yitzhak|Michael|Avraham|Zvi|Shlomo|Daniel|Israel|Chaim|Yosef|Shmuel|Avi|Mordecai|Yehuda|Uri|Yaakov|Yossi|Dan|Guy|Abraham|Jacob|Shimon|Amir|Eli|Yuval|Aharon|Haim|Menachem|Arie|Joseph|Noam|Yaacov|Dov|Eliezer|Gideon|Baruch|Ron|Amos|Alon|Yair|Dávid|Yoav|Eyal|Alexander|Jonathan|Lior|Danny|Doron|Ilan|Yoram|Oded|Ariel|Eitan|Ephraim|Isaac|Eran|Nir|Reuven|Ori|Gil|Asaf|Zeev|Amnon|Ze\'ev|Ben|Omer|Erez|Ofer|Asher|Nathan|Ran|Shalom|Eliahu|Tomer|Josef|Ehud|Shai|Adam|Benny|Gilad|Oren|Ido|Yonatan|Joshua|Yehoshua|Boaz|Benjamin|Binyamin|Emanuel|Aaron|Itamar|Idan|Yigal|Rafael|Avner|Yaniv|Boris|Roy|Nissim|Samuel|Yoel|Gabriel|Ami|Shaul|Omri|Nadav|Pinchas|Alex|Mark|Nahum|Elad|Aryeh|Dror|Mikhail|Rafi|Yechiel|Mordechai|Rami|Moses|Robert|Dovid|Ben-Zion|Raphael|Gershon|Micha|Itai|Gad|Leonid|Ohad|Uriel|Hillel|Ziv|Hanan|George|Hanoch|Dani|Ronen|Albert|Aviv|Ezra|Itay|Alli|Naftali|Assaf|Giora|Matan|Natan|Simcha|Ari|Barak|Arnon|Paul|Tamir|Meir|Eliyahu|Reuben|Nimrod|Roey|Uzi|Shlomi|Ezekiel|Chagai|Max|Yohanan|Vladimir|Gadi|Victor|Simon|Arik|Yevgeny|Lev|Peter|Kobi|Leon|Shabtai|Yakov|Leo|Elisha|Avigdor|Eldad|Ram|Muhammad|Saul|Jakob|Efraim|Yeshayahu|Roman|Zalman|Dudu|Zvika|Joel|Yinon|Igor|Emil|Akiva|Ilya|Viktor|Ernst|Elchanan|Avishay|Maor|Shraga|Aviad|Bezalel|Niv|Walter|Liran|Michel|Samson|Erich|Felix|Yury|Yotam|Yehudah|Sergey|Nachum|Semyon|Harry|Alfred',
        u: 'Tal|Adi|Sharon|Roni|Chen|Rotem|Zohar|Liron|Eden|Shahar|Gili|Avital|Lee|Yona|Yarden|Stav|Carmel|Liel|Ronnie|Yali',
        ff: 'Cohen|Levy|Katz|Levi|Shapira|Friedman|Goldberg|Segal|Weiss|Schwartz|Golan|Levin|Rosen|Kaplan|Goldstein|Stern|Adler|Landau|Tal|Gal|Peretz|Bar|Feldman|Shamir|Berger|Peled|Gross|Dayan|Zohar|Peleg|Sharon|Arad|Gordon|Tamir|Miller|Shavit|Rubinstein|Alon|Mizrahi|Meir|Amir|Lev|Rabinovich|Rosenberg|Goldman|Raz|Almog|David|Bernstein|Koren|Navon|Roth|Harel|Sela|Israeli|Sagi|Shalev|Mor|Amit|Bergman|Goren|Ben-David|Aharoni|Dagan|Rubin|Biton|Yaron|Nir|Berman|Harari|Salomon|Segev|Margalit|Eshel|Halperin|Bloch|Ben-Zvi|Aloni|Lifshitz|Yanai|Horowitz|Ashkenazi|Ariel|Frenkel|Moses|Wolf|Zamir|Singer|Lavie|Noy|Barak|Ronen|Oren|Dror|Gil|Green|Amar|Fisher|Dekel|Hadar|Gilboa|Manor|Kraus|Hoffman|Reshef|Porat|Shaked|Mann|Keren|Vardi|Efrat|Lavi|Doron|Greenberg|Azoulay|Heller|Fuchs|Malka|Herman|Alexander|Inbar|Shani|Neumann|Stein|Baruch|Carmel|Dotan|Avni|Barkai|Schwarz|Geffen|Sofer|Hirsch|Banai|Kaspi|Zahavi|Shemesh|Ron|Herzog|Grossman|Even|Shahar|Frank|Fischer|Drori|Keinan|Perry|Barzilai|Tzur|Zur|Mayer|Steinberg|Elbaz|Rivlin|Leibowitz|Ben-Ami|Lerner|Hacohen|Gafni|Rotem|Ehrlich|Weinberg|Kedar|Schneider|Avital|Eldar|Daniel|Shalom|Marcus|Erlich|Kogan|Eyal|Atzmon|Kahana|Sa\'ar|Rotman|Sachs|Dahan|Ofer|Toledano|Agmon|Hasson|Schlesinger|Shmueli|Shoham|Regev|Israel|Kagan|Orbach|Arnon|Melamed|Leshem|Burstein|Erez|Shapiro|Rosenbaum|Michaeli|Eden|Aharon|Harpaz|Arbel|Gold|Rosenzweig|Paz|Kimhi|Rabin|Yosef|Hazan|Auerbach|Afek|Yaari|Geva|Hen|Shechori|Gavish|Hoffmann|Barkat|Carmi|Gilad|Gazit',
        fm: '',
        places: 'Shokeda|Bnei Netzarim|Shibolim|Neve Harif|Afikim|Ghuwayr Abu Shusha|Nofekh|Shezor|Ein Harod Meuhad|Nir Yitzhak|Mash\'en|Magen|Rinatya|Evron|Beit Zaid|Ahisamakh|Pedaya|Ta\'oz|Yardena|Zekharia|Kfar Pines|Mlilot|Beit Alfa|Bariqa|Kfar Yedidia|Tzora|Nurit|Hemed|Harduf|Sha\'alvim|Alonei Abba|Givat Shapira|Emunim|Negba|Tefahot|Kfar Aharon|Nehusha|Tzurit|Ma\'agan|Ein Dor|Kmehin|Gadid|Prazon|Kfar Saba|Geva|Kfar Ahim|Lotan|Shadmot Dvora|Kfar Aviv|Shahar|Giv\'at Ye\'arim|Komemiyut|Nir Hen|Dishon|Avivim|Eli-ad|Yotvata|Ahihud|Kfar Szold|Yatzitz|Gonen|Hogla|Merhavia|Shilat|Tushia|Eyal|Ma\'ayan Baruch|Ein Hawd|Nir Yisrael|Nir Avraham|Gvat|Kerem Ben Shemen|Sde Ilan|Ein Carmel|Tabgha|Glil Yam|Lotem|Elyashiv|Inbar|Gadish|Kiryat Shlomo|Ram-On|Sharona|Kramim|Ma\'abarot|Hadar Am|Masu\'ot Yitzhak|Yiftah|Bnei Zion|Ashdot Ya\'akov|Azaria|Amatzia|Geulim|Berekhya|Sha\'ar Efraim|Neve Michael|Beit Oved|Mattat|Tlamim|Even Sapir|Yahel|Orot|Ramat Tzvi|Dekel|Gibton|Ilaniya|Lehavot Haviva|Hulata|Kvutzat Yavne|Nir Galim|Be\'eri|Nahala|Ginosar|Gal On|Sepphoris|Yinon|Tel Adashim|Netzer Hazani|Ga\'aton|Tuval|Rehov|Kfar Yehezkel|Nehora|Zawiya|Porat|Bnaya|Barkai|Ruhama|Mazor|Hafetz Haim|Yahad|Ein Vered|Beit Elazari|Kfar Yehoshua|Ahituv|Al-Muharraqa|Balfouria|Tzofar|Uza|Nahalat Jabotinsky|Omer|Beit Nehemia|Be\'erot Yitzhak|Deir Aziz|Yated|Beit Yosef|Dovrat|Nitzanim|Hasolelim|Meirav|Tsabbar|Bnei Atarot|Kerem Ben Zimra|Ramat Raziel|Giv\'at Ze\'ev|Yakhini|Ranen|Bahan|Tze\'elim|Hosen|Zikim|Avdon|Gevim|Mitzpa|Khirbat Umm Burj|Mishmeret|Ami\'ad|Sdot Micha|Beit Guvrin|Yifat|Tel Katzir|Nir Eliyahu|Ein Hatzeva|Ami\'oz|Tnuvot|Kukhleh|Hatzor|Shekef|Ketura|Luzit|Beth-El|Ein Ya\'akov|Yakum|Kfar Baruch|Bitzaron|Midrakh Oz|Kfar Bilu|Qamun|Givat Nili|Ghuraba|Gan Haim|Tzuriel|Kafr Bir\'im|Ganot|Talmei Yehiel|Kishor|Neve Yarak|Heletz|Qula|Burgata|Reshafim|Shefer|Gadot|Adanim|Kfar Avraham|Azrikam|Bayyarat Hannun|Givat Yeshayahu|Givolim|Nahalal|Malkia|Einat|Migdal Oz|Mishmarot|Ben Ami|Jattir|Alma|Eshbal|Shomera|Lavi',
    },
    south_asian: {
        f: 'Anita|Priya|Rita|Aditi|Sonia|Asha|Geeta|Uma|Seema|Farida|Priyanka|Indira|Sara|Anjali|Divya|Amrita|Archana|Pooja|Mary|Kavita|Aishwarya|Maya|Fatima|Vandana|Chitra|Varsha|Rani|Lakshmi|Rekha|Sarah|Laila|Kamala|Aparna|Nandita|Natasha|Rubina|Sandhya|Nadia|Deepa|Sheila|Sujata|Monica|Monika|Gita|Yasmin|Radhika|Leena|Manisha|Maria|Sita|Prachi|Shobha|Mona|Sarita|Samina|Sadia|Pratibha|Smita|Preeti|Ananya|Jasmine|Swati|Gayatri|Faraḥ|Leela|Margaret|Richa|Meenakshi|Urmila|Nina|Anuradha|Lalitha|Ishita|Rashmi|Sunita|Vidya|Mariam|Selina|Nalini|Reema|Kalpana|Anushka|Ruby|Devika|Sushama|Meera|Ranjana|Neena|Simran|Dolly|Sabita|Padma|Anju|Suchitra|Nikita|Annie|Ankita|Namrata|Nidhi|Ayesha|Jaya|Parvin|Asma|Arundhati|Diana|Nirmala|Shreya|Meena|Nirupama|Janaki|Rohini|Tina|Aarti|Arpita|Deepti|Usha|Vaishnavi|Supriya|Sudha|Kumari|Reena|Aruna|Deepika|Shruti|Isha|Trupti|Gāyatrī|Shubha|Ila|Anasuya|Anjana|Prajakta|Purnima|Sanjukta|Reṇukā|Shikha|Sanjana|Neera|Tanvi|Maryam|Khadija|Antara|Mallika|Mira|Shakuntala|Sucheta|Geetanjali|Sandra|Poonam|Sonal|Latha|Rachel|Susan|Pallavi|Grace|Shirin|Farzana|Rokeya|Shanta|Hema|Malika|Shriya|Ashwini|Anjum|Ritu|Deepali|Disha|Elizabeth|Geetha|Kanika|Nancy|Pamela|Vijayalakshmi|Rasika|Nisha|Mitali|Shazia|Fauzia|Bushra|Zara|Anwara|Sultana|Esther|Sonali|Madhuri|Sushmita|Shalini|Harini|Sadhana|Ami|Karen|Punam|Neelima|Alisha|Zoya|Yogita|Mahima|Anupama|Christine|Akshara|Amita|Daisy|Darshana|Nita|Kashmira|Kavitha|Kriti|Monalisa|Nanditha|Ranjini|Prarthana|Shama|Shilpa|Sangita|Niharika|Shraddha|Sneha|Naina|Veena|Lily',
        m: 'Muhammad|Mohammad|Syed|Ram|Anil|Vijay|Ashok|Ali|Sunil|Arun|Abdul|Ahmed|Rajesh|Joseph|Deepak|Rahul|John|Ramesh|Suresh|Malik|Prakash|Ajay|Ravi|Thomas|Kumar|Chandra|George|Anand|Arjun|Sanjeev|Amit|Sanjay|Rakesh|Prem|Kamal|Narayan|İmran|Anwar|Satish|Narendra|Sardar|Vinod|Mahesh|Michael|Asif|Gopal|Arvind|Abhishek|Samir|Raj|Tariq|Sandeep|Shankar|Iqbal|Pankaj|Manish|Karan|Mahendra|Rajiv|Amar|Lal|Mohamed|Abdullah|Vikram|Raju|James|Paul|Amir|Shahid|Ahmad|Santosh|Akshay|Peter|Rashid|Anthony|David|Nikhil|Shyam|Dinesh|Francis|Sachin|Sudhir|Uday|Hari|Aziz|Kazi|Hasan|Ajit|Ravindra|Charles|Akhtar|Manoj|Aditya|Gaurav|Saeed|Praveen|Nitin|Yogesh|Faisal|Abul|Prashant|Vishal|Vinay|Mustafa|Vasant|Rohan|Antony|Vikas|Robin|Irfan|Sharad|Kailash|Pramod|Naveen|Salman|Amjad|Jose|Abbas|Siddharth|Sushil|Bharat|Mathew|Rohit|Ved|Alok|Kapil|Aamir|Avinash|Abraham|Baba|Singh|Jagannath|Jai|William|Victor|Asim|Adnan|Hassan|Subodh|Abhimanyu|Pradip|Henry|Cyril|Abid|Jamal|Mani|Robert|Manohar|Habib|Sajid|Hamid|Anant|Anup|Jacob|Gautam|Nilesh|Samuel|Akash|Jitendra|Gian|Keshav|Ananda|Shaukat|Atul|Sebastian|Devendra|Vincent|Salim|Alfred|Richard|Sam|Adil|Rajendra|Ratan|Stephen|Pradeep|Vivek|Sunny|Darshan|Debendra|Nakul|Prasad|Shabbir|Fazlur|Omar|Daniel|Dhananjay|Anuj|Justin|Akbar|Yusuf|Hakim|Shiva|Ghulam|Arif|Bilal|Rizwan|Mukesh|Abhay|Raman|Alexander|Surinder|Joy|Satyanarayana|Jagdish|Ritesh|Jay|Ankit|Arindam|Manu|Roy|Philip|Ibrahim|Ismail|Hafız|Ayub|Arsalan|Enamul|Amitabh|Bobby',
        u: 'Kiran|Tara|Radha|Madhu|Devi|Shanti|Kasturi|Sarada|Samantha|Sai|Saba|Suman|Shashi',
        ff: 'Singh|Sharma|Khan|Mishra|Roy|Ghosh|Joshi|Jena|Chowdhury|Kumar|Mohanty|Das|Ahmed|Gupta|Dutta|Kaur|Patel|Shah|Ali|Rahman|Banerjee|Gandhi|Chatterjee|Rath|Pattnaik|Ahmad|Shukla|Basu|Malhotra|Agarwal|Islam|Mukherjee|Mehta|Hossain|Kulkarni|Jain|Sengupta|Fernandes|Dasgupta|Rao|George|Silva|Paul|Hussain|Dubey|Chakrabarti|Sen|Reddy|Devi|Trivedi|Yadav|Verma|Desai|Sarkar|Chakraborty|Dey|Bhattacharya|Dias|Anand|Pandey|Mehra|Chaturvedi|Malik|Sinha|Deshmukh|Prasad|Barik|Shrestha|Menon|Bose|Hasan|Joseph|Nair|Ganguly|Choudhury|Bhatt|Rai|Hansda|Patil|Modi|Arora|Dwivedi|Alam|Srivastava|Murmu|John|Jacob|Fernando|Chauhan|Chopra|Biswas|Chaudhary|Panda|Chawla|Acharya|Gill|Kanungo|Akhtar|Mukhopadhyay|Thakkar|Pandit|Thakur|Shetty|Panigrahi|Goswami|Perera|Mohan|Choudhary|Syed|Haque|Deshpande|Bhattacharyya|Majumdar|Barua|Qureshi|Agrawal|Hembram|Shankar|Nayak|Puri|Tudu|Wilson|Begum|Rana|Raza|Gurung|Dutt|Khanna|Saha|Chandra|Saxena|Prakash|Kumari|Kohli|Tiwari|Kapur|Sandhu|Chattopadhyay|Naik|Butt|Pinto|Tandon|Mann|Bhat|Raghavan|Rawat|Kar|Siddiqui|Saeed|Iyer|Sawant|Pawar|Birla|Raj|Dhillon|Pereira|Babu|Pandya|Ansari|Thapa|Kashyap|Pathak|Seth|Halder|Kapoor|Satapathy|Shaw|Iqbal|Akhter|Dixit|Naidu|Varma|Chakravarty|Sahoo|Mohapatra|Mazumdar|Lal|Gowda|Dhawan|Pal|Balakrishnan|Tripathi|Rodrigues|Bhatia|Pradhan|Abbas|Zaman|Pillai|Jindal|Bhatnagar|Suresh|Bharadwaj|Abraham|Ray|Vyas|Sebastian|Ramachandran|Parmar|Kaushik|Shrivastava|Agashe|Sahu|Lobo|Giri|Jolly|Aziz|Usmani|Haider|Khatun|Rathod|Jaiswal|Garg|Grewal|Bhardwaj|Jha|Mathew|Krishnan|Shroff|Samuel|Kaul',
        fm: '',
        places: 'Damauli|Tapra|Aba Khel|Adipur|Prabhas Patan|Kamra|Naroki|Thasra|Baffa|Barwala|Barog|Warburton|Arundu|Kalinchok|Barod|Chhab|Jalozai|Chattal|Manthani|Kalayanthani|Kertee|Pind Matay Khan|Chengala|Malakwal|Begungram|Chakbasawa|Chak Shafi|Khurrianwala|Bhaiwala|Kandamangalam|Chak Jhumra|Budhaa Pind|Nainwal Khalsa|Daudkandi|Jungshahi|Elenga|Begur|Malikpur Faisalabad|Salehabad|Saghar Pur|Dumbukola|Baindur|Biratchowk|Darutta|Joy Narayanpur|Adilpur|Dandot|Mehmood Kot|Attakulangara|Jamia Abad|Sillalai|Bijauli|Kallidaikurichi|Dhall Kakka|Inigala|Pallikkal|Qasimabad|Jonai|Tamman|Dewahuwa|Madina Town|Savli|Majhuwa|Gatiali|Khalid Abad|Jalchatra Bazaar|Devikapuram|Dhanote|Kattikkulam|Shigar|Taobat|Konni|Omallur|Derpara|Bakhri Ahmad Khan|Sarashwar|Mirpur Sakro|Konodas|Abak|Chungakkunnu|Hortoki|Rajo Nizamani|Neemrana|Aishmuqam|Pattan|Mohra Sandhu|Wan Adhen|Kunnukara|Tilakwada|Wanda Chunda|Phalina|Waisa|Shadikhan|Kunnathunad|Mauza Sulemaan|Thirumayam|Mota Gharbi|Panjigram|Ranipur|Chakaria|Dasu|Tarar Khel|Vijithapura|Bhimdhunga|Thum Pakhar|Bagh Maidan|Kanatal|Kallachi|Kotli Gujjran|Matta|Thalavadi|Pallel|Dallan|Minimarg|Poolakutty|Basima|Gorfotu|Curtorim|Mubarak Goth|Ahmad Pur Lamma|Uppinangady|Machimpur|Uppala|Maroowala|Karkathakudi|Batkor|Kapu|Kuchinapally|Uchain|Gawai|Karkh|Sadda|Dinan Bashnoian Wala|Manambuchavadi|Karianwala|Nurpur Noon|Mashobra|Mallapally|Umanathpur|Lajbook|Shimiliguda|Bangshitala|Naliya|Pathanke Cheema|Wadakkancherry|Farooqabad|Kumbanad|Kharsang|Kanraj|Thatta Khairo Matmal|Ashurhat|Natore|Betor|Bajedichaur|Keroun|Jhirk|Vav|Tirupathur|Dumpather|Bapawar Kalan|Dujana|Dhool Khurd|Abdupur|Parassala|Thoha Hamayoun|Alipur|Pina|Middle Basura|Amunewala|Arang Kel|Peerwana|Mohra Sharif|Mirzapur|Jalalabad|Bishramganj|Gulbugh|Chour Harpal|Kodumur|Atru|Mehrabpur|Vanike Tarar|Bholaganj|Parassinikkadavu|Baraidaha|Hassan Wali|Pothukatla|Majhoi|Dassu|Mogadalapadu|Lahugala|Gali Jagir|Kalpakkam|Subidkhali|Adai|Sinor|Deo Town|Kallattumukku|Tarnol|Algapur|Garhi Khuda Bakhsh|Khane|Malhar|Khuian|Manikaran|Galachipa|Gharo|Chakora|Kamadhia|Jandiala Sher Khan|Rongli|Dunagaha|Tarishing|Pewar|Asnawar|Puliyanthivu|Phalia|Chak Haryam|Khiraule|Kanjirappally|Beeramguda',
    },
    chinese: {
        f: 'Ping|Jìng|Tíng|Juan|Ying|Michelle|Lu|Shuzhen|Shuang|Jenny|Alice|Lìlì|Jessica|Lihua|Xiaoyan|Qíng|Annie|Vivian|Lily|Mei|Huiling|Maggie|Emily|Grace|Teresa|Elaine|Shúfēn|Amy|Helen|Jiaxin|Nancy|Stephanie|Xiaotong|Peggy|Tíngtíng|Christine|Jane|Xinyi|Karen|Cindy|Yulan|Yíng|Anna|Xiuzhen|Joyce|Angela|Sophia|Amanda|Kelly|Shuhua|Bonnie|Liping|Betty|Rachel|Xia|Dandan|Lina|Na|Ailing|Cathy|Sharon|Ling|Lijuan|Linda|Joey|Esther|Ann|Josephine|Vicky|Lian|Xiuying|Tiffany|Ivy|Lìnà|Catherine|Daisy|Yuanyuan|Mandy|Ruby|Amber|Meiling|Crystal|Margaret|Cecilia|Jade|Feifei|Winnie|Jiayi|Xueying|Yoyo|Judy|Olivia|Meng|Sabrina|Louise|Lijun|Joanne|Sandy|Shirley|Susan|Xiulan|Natalie|Frances|Meiyun|Jasmine|Yawen|Lìlíng|Shujuan|Yvonne|Stella|Carrie|Xian|Diana|Ni|Kathy|Gigi|Maria|Xiaohong|Zhiqing|Katherine|Rebecca|Mary|Cynthia|Shujun|Joanna|Julie|Yaling|Sylvia|Jessie|Jean|Meihui|Yijun|Jingjing|Anita|Wanting|Shuyi|Bingbing|Anqi|Nina|Ada|Man|Priscilla|Ellen|Fiona|Irene|Yùtíng|Lizhu|Jiao|Wenwen|Connie|Monica|Nora|Di|Tsz-Ching|Sara|Lucy|Xueqin|Wendy|Chloe|Xiumei|Janet|Shuli|Serena|Christina|Debbie|Bìxiá|Anne|Yùfèng|Kitty|Carmen|Huì|Eva|Regina|Lynn|Ju|Sui|Sandra|Josie|Qianyi|Qiuxia|Ai|Lili|Angel|Gloria|Tina|Xiāo|Miriam|Paula|Audrey|Carol|Vincy|Sammi|Coco|Minyi|Claudia|May|Lele|Mabel|Iris|Leanne|Virginia|Jīnpíng|Barbara|Yě|Nellie|Leah|Rosanna|Alina|Chenchen|Shanshan|Yolanda|Pèiyù|Huiying|Celina|Mèng|Lillian|Míngzhū|Jiāhuì|Yaxin|Jiaqi',
        m: 'Jun|Joseph|Hao|Michael|Paul|Peter|John|James|Guóqiáng|Qiang|Andrew|David|Píng|Henry|William|Jason|Gang|Jiahao|Peng|Vincent|Jiànpíng|Jianguo|Anthony|Daniel|Jùnjié|Charles|Andy|Simon|Wenbin|Zhēng|Feng|Guang|Long|George|Guohua|Thomas|Matthew|Kevin|Kenneth|Tony|Edward|Zhiming|Bin|Yong|Jinlong|Wang|Haoran|Zhen|Alex|Zhiqiang|Francis|Raymond|Patrick|Yuan|Leo|Richard|Lì|Xiangdong|Robert|Zhihao|Stephen|Alan|Ryan|Biao|Jeffrey|Ken|Dennis|Ben|Jimmy|Sean|Mark|Zémín|Jian|Xiaodong|Jack|Albert|Zhihong|Kai|Zhiwei|Xiǎopíng|Joe|Louis|Xiang|Danny|Han|Sam|Philip|Da|Victor|Johnny|Jonathan|Zihao|Zhizhong|Tommy|Xing|Zhicheng|Wenlong|Zhi|Ian|Roger|Chunsheng|Hong|Samuel|Jinsheng|Jerry|Wenxiong|Wu|Zheng|Fán|Brian|Jiaxiang|Derek|Zhèndōng|Cheng|Yongchang|Timothy|Ruìlín|Chris|Liu|Jianzhong|Tāo|Wénqīng|Ān|Bing|Oscar|Qìngxiáng|Minghui|Guowei|Guoguang|Shuai|Lawrence|Yiming|Sheng|Shǒurén|Junwen|Eddie|Alexander|Mingzhe|De|Hǎi|Yongkang|Ricky|Cong|Gary|Zhixiang|Jacky|Alfred|Roy|Tim|Adrian|Tong|Zhèngzhōng|Ray|Max|Wénruì|Wenzhong|Aaron|Justin|Zhixiong|Arthur|Bruce|Guanting|Leon|Xinyu|Chu|Lìpíng|Yifeng|Julian|Jiàn|Guorong|Frank|Junxiong|Winston|Jìnxīng|Wuxiong|Kenny|Xiaobo|Nicholas|Tenzin|Fān|Zhe|Xiǎolóng|Kang|Fēng|Yī|Fu|Yao|Siyuan|Mù|Chun|Shìyīng|Mike|Zhao|Jiāchéng|Kelvin|Marco|Christopher|Harry|Steve|Junhong|Zhengxiong|Jiànzhì|Zonghan|Qìng|Robin|Shawn|Jiabao|Guo|José|Wèidōng|Fernando|Weiqiang|Terence|Qiusheng|Felix|Jiong|Keith|Sēn|Bó|Antonio',
        u: 'Yu|Chen|Rui|Yan|Fei|Dan|Xiao|Hui|Lin|Min|Nan|Yì|Ning|Qí|Xīn|Jing|Yun|Fang|Yi|Qian|Tian|Jiā|Rong|Ronghua|Qiong|Hua|Jin|Xù|Ran|Ye|Xue|Zhang|Xuan|Chunhua|Bīnbīn|Chunyu|Chang|Lou|Lán',
        ff: 'Wang|Li|Chen|Zhang|Liu|Huang|Lin|Wu|Yang|Xu|Zhou|Zhao|Sun|Zheng|Jiang|He|Guo|Yu|Zhu|Ma|Gao|Hu|Cai|Xie|Lu|Luo|Liang|Tang|Zeng|Su|Shen|Shi|Feng|Ye|Yan|Qiu|Cheng|Lü|Pan|Cao|Deng|Liao|Peng|Fang|Hong|Song|Yuan|Fu|Wei|Ding|Fan|Han|Du|Xiao|Dong|Yao|Jin|Dai|Tian|Bai|Zhong|Qian|Lai|Gu|Hou|Tan|Ren|Jia|Wen|Wong|Zhuang|Yin|Gong|Guan|You|Ji|Qin|Jian|Chang|Xia|Mao|Tong|Xue|Meng|Cui|Tao|Qi|Kong|Ge|Bao|Duan|Lee|Ke|Lei|Zhan|Wan|Shao|Xiong|Weng|Zou|Kang|Ni|Hao|Qu|Xing|Ou|Mo|Leung|Tu|Lan|An|Niu|Ouyang|Cheung|Long|Mai|Pang|Hua|Xin|Qiao|Lam|Chu|Yi|Sheng|Xiang|Rong|Lian|Ling|Nie|Mei|Shang|Bi|Jiao|Geng|Gǔ|Gan|Yue|Ho|Ai|Zuǒ|Shū|Ning|Zhai|Xi|Ng|Rao|Teng|Ruan|Jing|Zhuo|Miao|Mù|Lau|Kwok|Shan|Fei|Pei|Huo|Zang|Pu|Ying|Suí|Hsu|Hung|Lang|Lo|Chung|Lou|Kuàng|Che|Hui|Chai|Mak|Tsang|Zha|Chow|Sha|Lóu|Min|Young|Bian|Tsai|Gui|Kuo|Chiang|Yìn|Móu|Mi|Sang|Fung|Chi|Hsieh|Lao|Luan|Cóng|Tam|Dou|Situ|Zōng|Miào|Yuen|Kan|Yip|Leng|Xian|Diao|Xuan|Chiu|Law|Cen|Bu|Di|Poon|Ju|Zhen|Bo|Nan|Chao|Tsui|Hǎi',
        fm: '',
        places: 'Guanshan Linchang|Tsiu Keng|Ma Niu Village|Nam Shan Tung|Wo Yi Hop|Round Table Villages|Shui Tsan Tin|San Uk Tsai|Wu Shek Kok|Wong Keng Tei|Haifeng Nongchang|Wun Yiu Village|Fu Yung Pei|Yuen Kong Tsuen|Wun Yiu|Tso Wo Hang|Ng Tung Chai|Au Pui Wan|Long Keng|Wong Chuk Yeung|Sheung Kwai Chung|Shan Mei|Hang Mei Tsuen|Tsat Muk Kiu|Ngau Pei Sha|Che Keng Tuk|Sam Ka Tsuen|Fan Leng Lau|Hung Leng|Renchaoxi|Liu Pok|Tong Fong Tsuen|Uk Cheung|Mau Tso Ngam|Po Tong Ha|Sheung Wo Hang|Kong Pui|Wai Ha|Tsat Sing Kong|Ko Long|Sha Kok Mei|Tai She Wan|Kai Ham|Fraser Village|Ping Tun|Yeung Siu Hang|Shek Kwu Lung|Tan Kwai Tsuen|Miu Tin|Shap Long|Kwun Hang|She Shan Tsuen|Lo So Shing|Kei Lun Wai|Po Sam Pai|San Tong|Shek Lau Tung|Wang Long|Tei Tong Tsai|Man Kok Tsui|Kan Tau Tsuen|San Uk Ka|Sai Keng|Hin Tin|Kam Tsin|Tong Hang|Yung Shue Long|Tsiu Hang|Tak Yuet Lau|Ko Tong|Tseng Lan Shue|Tong Mei|Ta Shek Wu|Kong Ha|Tai Om|Yuen Tun Ha|Dongra|Tai Wan Village|Ma Po Mei|Pak Tam|Ngau Shi Wu|Wai Tau Tsuen|Chuk Kok|San Hei Tsuen|Favorlang|Ha Wo Hang|So Lo Pun|Kam Tsin Wai|Ting Kok|Chau Tau|Fung Wong Wu|Wa Shan Tsuen|Ngau Hom|Tai Che|Ta Tit Yan|Xiaozhou Village|Sham Chung Tsuen|Tung Chan Wai|Chap Wai Kon|Pak Mong|Lin Au|Yeung Uk Tsuen|Chashan Linchang|Ma Kwu Lam|Tai Tei Tong|Shan Tsui|Shui Tin Tsuen|Lai Chi Vun|Tsung Pak Long|Tai Peng|Ha Yeung|Tan Ka Wan|Wong Uk Village|Kwong Shan Tsuen|Lin Ma Hang|Tong Fong|Ngau Tam Mei|Hang Tau|Wong Ka Wai|Pak Kong|Tung Tau Tsuen|Fu Tei Pai|Tung Lo Wan|Ho Tin Tsuen|Kam Tin Shi|Ham Tin Tsuen|Tin Fu Tsai|Tai Wo Tsuen|Zhelaizhai|Shan Liu|Mok Tse Che|Ko Po Tsuen|Sze Tau Leng|Sha Kiu Tsuen|Pak Wai|Yunshantun|Houtong|Ma Nam Wat|Shui Mei Tsuen|Tai Wan Tau|Wo Keng Shan|San Wai Tsai|Tsok Pok Hang|Tai Mong Tsai|Wai Tsai|Lo Tsz Tin|Dafen|Lau Shui Heung|Yin Kong|Ma Wan Chung|Sanjiangkou Nongchang|Sha Ha|Gongqingtuan Nongchang|Yung Shue Au|Dungro|Huanben Nongchang|Sham Wat|Kau Lung Hang|Yau Kom Tau|Tai Lam Liu|Lai Tau Shek|Kwan Tei|To Kwa Peng|San Hing Tsuen|Chek Nai Ping|Sai Lau Kok|Sha Tin Tau|Lo Uk Tsuen|Kau Tam Tso|Cheung Kong Tsuen|Fan Tin Tsuen|Siu Om Shan|Donggushan Linchang|Mau Wu Tsai|Tsung Yuen Ha|Fung Mei Wai|Hác Sá Village|Chuandong Nongchang|Hang Ha Po|Siu Hang Tsuen|Tai Po Market|Sai Tau Wai|Tai Po Mei|Chuk Hang|Ma Tso Lung|To Tau Wan|Luk Keng Village|Yue Kok|Lo Tik Wan|Ma Mei Ha|Wo Sang Wai|Lam Uk Tsuen|Tsing Shan Tsuen|Ho Chung|Kong Tau Tsuen|Lo Wai|Shek Kiu Tau|Wo Liu Hang|Tin Liu Ha|Shek Mun Kap|Ng Uk Tsuen|Shui Wo|Tai Yuen|Pai Tau Tsuen|Sheung Che|Tsz Tong Tsuen|Pun Shan Chau|Wo Che|Ko Lau Wan|Che Ha|Chow Tin Tsuen|Pat Tsz Wo|Jinguashi|Cendan Nongchang|Mui Shue Hang|Wu Kau Tang|Hong Mei Tsuen|Cheung Kang|Kau Liu Ha|Wang Shan Keuk',
    },
    japanese: {
        f: 'Yōko|Aya|Yūko|Keiko|Akiko|Kaori|Tomoko|Noriko|Miki|Megumi|Hiroko|Kyōko|Mika|Junko|Hitomi|Ai|Mari|Mai|Michiko|Miho|Mariko|Rie|Yui|Naoko|Maki|Mayumi|Reiko|Yoshiko|Rika|Ayako|Yukiko|Sayaka|Ayumi|Yumi|Naomi|Haruka|Masako|Sachiko|Yumiko|Yuri|Atsuko|Aki|Risa|Saki|Anna|Emi|Yuka|Yuki|Miyuki|Ayaka|Kumiko|Rina|Kana|Mizuki|Yukari|Nana|Mami|Ryōko|Takako|Nozomi|Natsumi|Kazuko|Ayano|Eiko|Sakura|Nao|Mio|Airi|Akane|Kanako|Asuka|Erika|Arisa|Yasuko|Satomi|Midori|Tomomi|Aiko|Mina|Hana|Chika|Minako|Reina|Minami|Shiori|Rin|Shiho|Fumiko|Eriko|Momoko|Yuriko|Misaki|Etsuko|Asami|Rio|Satoko|Rena|Eri|Manami|Toshiko|Aoi|Makiko|Saori|Miyu|Chie|Maria|Natsuki|Akemi|Nobuko|Karen|Marina|Sayuri|Hisako|Marie|Emiko|Madoka|Azusa|Nanami|Miwa|Chikako|Chieko|Kumi|Mayu|Kayoko|Erina|Natsuko|Momo|Setsuko|Shizuka|Nami|Mitsuko|Mieko|Maya|Ami|Haruna|Asako|Riko|Kiyoko|Harumi|Chiharu|Masumi|Moe|Kimiko|Sara|Kazue|Chisato|Seiko|Miyako|Kanon|Rumi|Mana|Akari|Chiho|Yayoi|Yūka|Mayuko|Sumiko|Mei|Machiko|Rino|Shōko|Miyoko|Minori|Maiko|Sanae|Hanako|Satsuki|Yoshie|Haruko|Sumire|Karin|Kasumi|Hikari|Yurika|Tamaki|Kurumi|Taeko|Kozue|Michiyo|Reika|Yukie|Misako|Hazuki|Kokoro|Rieko|Nagisa|Mikiko|Fumi|Miku|Wakana|Nanako|Mie|Kuniko|Momoka|Motoko|Konomi|Chinatsu|Hina|Narumi|Aika|Hideko|Noa|Mao|Mutsumi|Ritsuko|Juri|Mitsuki|Marika|Kikuko|Tomoka|Miwako|Honoka|Anri|Megu|Sakiko|Tamami|Yurie|Emiri|Fusako|Miyū',
        m: 'Hiroshi|Akira|Takashi|Hiroyuki|Takeshi|Jun|Kenji|Makoto|Kazuo|Kōji|Ryō|Hideo|Daisuke|Toshio|Kōichi|Tōru|Masahiro|Yoshio|Kiyoshi|Yutaka|Satoshi|Atsushi|Osamu|Tadashi|Shigeru|Yūji|Ken\'ichi|Masayuki|Ken|Naoki|Masao|Yūsuke|Takahiro|Shin\'ichi|Tetsuya|Takeo|Hitoshi|Hajime|Ichirō|Satoru|Shinji|Hiroki|Masato|Takayuki|Yoshihiro|Minoru|Takuya|Yasuo|Hideki|Tatsuya|Tsutomu|Eiji|Takao|Hiroaki|Yukio|Tetsuo|Masaaki|Keisuke|Susumu|Yoshiaki|Masaru|Fumio|Tatsuo|Yasuhiro|Akio|Shigeo|Noboru|Kazuki|Masanori|Isao|Jun\'ichi|Kōhei|Tarō|Shin\'ya|Keiichi|Yoshiyuki|Mitsuo|Yasushi|Saburō|Hideyuki|Kazuhiro|Yoshinori|Yōichi|Hisashi|Masaki|Toshiyuki|Kentarō|Yūichi|Kazuya|Keiji|Shirō|Nobuyuki|Kenta|Kazuhiko|Masahiko|Shingo|Tsuyoshi|Tadao|Akihiro|Nobuo|Kōsuke|Shōta|Masayoshi|Yoshitaka|Kunio|Toshiaki|Hayato|Kōtarō|Katsumi|Hideaki|Daiki|Norio|Eiichi|Jirō|Yoshikazu|Ryūji|Masatoshi|Wataru|Shōichi|Tomohiro|Manabu|Kōzō|Yasuhiko|Ryōta|Shunsuke|Toshihiko|Naoya|Shōgo|Yōsuke|Ryūichi|Haruo|Mamoru|Ryōsuke|Seiji|Masakazu|Kazuyuki|Katsuhiko|Shūji|Yūya|Naoto|Katsuya|Shōhei|Kenzō|Yasuyuki|Shin\'ichirō|Hisao|Seiichi|Shun\'ichi|Mitsuru|Junji|Akihiko|Masaya|Masaharu|Tsuneo|Keita|Yoshihiko|Yoshinobu|Mikio|Isamu|Shōzō|Toshihiro|Takaaki|Tomoyuki|Kōichirō|Shōji|Kazuyoshi|Shūichi|Masafumi|Hirokazu|Tomoya|Shigeki|Yōhei|Takanori|Teruo|Kenjirō|Yoshihisa|Yoshirō|Hiromichi|Yasunori|Yoshiki|Masataka|Tetsurō|Takayoshi|Ryōichi|Kensuke|Kōsei|Kōjirō|Ikuo|Keizō|Nobuhiro|Takehiko|Ken\'ichirō|Masanobu|Toshirō|Kunihiko|Kazuaki|Masashi|Hirotaka|Mitsuhiro|Yūto|Yōji|Ryōhei|Kōki|Kazunori|Shūhei|Tamotsu|Seiya|Takumi|Hidenori|Naoyuki|Haruki|Fujio|Yukihiro|Shinsuke|Kengo|Takafumi|Tetsuji|Toshiki|Shō|Jun\'ya',
        u: 'Kaoru|Masami|Hikaru|Tsubasa|Yū|Izumi|Kazumi|Yoshimi|Kanae|Rei|Shinobu',
        ff: 'Tanaka|Satō|Takahashi|Suzuki|Itō|Nakamura|Kobayashi|Katō|Yamamoto|Watanabe|Yoshida|Saitō|Inoue|Yamada|Sasaki|Kimura|Matsumoto|Mori|Hayashi|Abe|Yamaguchi|Okada|Shimizu|Murakami|Fujii|Ikeda|Ishikawa|Endō|Maeda|Hasegawa|Miura|Honda|Nakajima|Fujita|Gotō|Nakano|Ishii|Ono|Okamoto|Hashimoto|Ogawa|Nakayama|Aoki|Nakagawa|Mizuno|Sakai|Morita|Yamashita|Kondō|Ōta|Sakamoto|Ueda|Takeuchi|Yamazaki|Maruyama|Yokoyama|Kikuchi|Takeda|Murata|Andō|Matsuda|Ishida|Sugiyama|Hoshino|Ōno|Nishimura|Sakurai|Fukuda|Kaneko|Harada|Arai|Tachibana|Wada|Tamura|Fujiwara|Ōkubo|Yoshikawa|Noguchi|Hirano|Ōtsuka|Ueno|Sano|Kawamura|Imai|Miyazaki|Makino|Ōnishi|Iida|Naitō|Hamada|Ōshima|Sugimoto|Ozawa|Matsui|Nomura|Nagai|Chiba|Yano|Miyake|Kōno|Kawai|Yasuda|Miyamoto|Oda|Nakanishi|Kinoshita|Fujimoto|Ichikawa|Hattori|Ogura|Akiyama|Kuroda|Shiraishi|Taniguchi|Takada|Masuda|Hori|Igarashi|Hara|Kitamura|Matsuoka|Tsuji|Matsuo|Uemura|Okazaki|Minami|Kubo|Saeki|Ishihara|Iwasaki|Higuchi|Okamura|Nakata|Nagano|Koike|Hirata|Yoshimura|Okuda|Kawasaki|Nishida|Mizutani|Miki|Fukushima|Matsushita|Furukawa|Araki|Kataoka|Nakazawa|Kanō|Nagata|Iwata|Amano|Ōhashi|Ogata|Ōtomo|Tokugawa|Takano|Nishi|Matsuura|Shibata|Tsuchiya|Koizumi|Asano|Mochizuki|Yokota|Kawashima|Matsunaga|Sawada|Inaba|Kitagawa|Ōyama|Kawaguchi|Kojima|Okumura|Yamauchi|Taguchi|Uehara|Nakahara|Tomita|Sugawara|Hayakawa|Takagi|Yoshino|Hosokawa|Kawakami|Okabe|Kumagai|Shinohara|Nakai|Koga|Furuya|Yamanaka|Ōsawa|Takayama|Imamura|Matsumura|Nitta|Sakaguchi|Inagaki|Fujimura|Mutō|Sakuma|Narita|Doi|Oka|Aoyama|Morimoto|Katayama|Hirose|Okano|Iwai|Fukui|Kubota|Matsubara|Ishibashi|Shimada|Konishi|Machida|Sugiura|Adachi',
        fm: '',
        places: 'Nanbu|Otofuke|Rausu|Funagata|Aguni|Inagawa|Aridagawa|Taragi|Bandai|Ōsaki-chō|Ine|Erimo|Kumenan|Tonaki|Iwaizumi|Kosuge|Miyaki|Tsubetsu|Yokohama|Aizubange|Takasu|Katsurao|Yoshioka|Ōsakikamijima|Yuzawa|Ojika|Kunigami|Gokase|Taga|Minamiaiki|Seiro|Shisui|Nosegawa|Tsuwano|Kawasaki|Nakatosa|Kiyama|Biei|Sugito|Ōi-machi|Kawazu|Aibetsu|Kuma|Minowa|Kawatana|Mimata|Takamori|Yachiyo|Sotogahama|Ninomiya|Kanie|Sue|Shintoku|Yanaizu|Chippubetsu|Shimonita|Sannohe|Soeda|Hikawa|Hashikami|Takinoue|Biratori|Tarui|Ooya-cho Oosugi|Wassamu|Shimosuwa|Nagawa|Okuma|Nakatonbetsu|Kamijima|Haebaru|Otsuki|Kawagoe|Miho|Tokigawa|Toyono|Higashishirakawa|Kamitonda|Mihara|Takagi|Oirase|Ōtoyo-chō|Waki|Mamurogawa|Tano|Higashiizu|Ikata|Shiwa|Kasuga Village|Mashiki|Wake|Himeshima|Totsukawa|Kawamoto|Kinko|Tamamura|Takanezawa|Tōnoshō-machi|Nose|Tajiri|Mogami|Nakagawa|Agui|Nagiso|Ibigawa|Toyoura|Yamatsuri|Naraha|Iijima|Osato|Kanmaki|Hisayama|Mifune|Yuasa|Mitane|Yomitan|Higashikagura|Kanda|Kamiita|Nagi|Moseushi|Taka|Nakashibetsu|Nishimera|Abira|Kaminokuni|Kotake|Ōno-chō|Hidakagawa|Yoron|Shikaoi|Takai|Kenbuchi|Uchinada|Kaminoseki|Ōi-chō|Kawai|Ōno Village|Naganohara|Yoichi|Toyone|Takanabe|Furubira|Tadotsu|Matsuda|Fukuchi|Ōshika-mura|Yugawa|Watari|Hayama|Ono|Urahoro|Inba|Ogasawara Village|Higashikawa|Goka|Kōryō-chō|Nagara|Atsuma|Ibaraki|Yosano|Engaru|Yoshitomi|Nakadomari|Ōtō-machi|Okugome|Shinkamigoto|Mizumaki|Yaese|Bifuka|Reihoku|Minobu|Akaigawa|Nishiki|Oshamambe|Koori|Masaki|Koshimizu|Keisen|Ogano|Hachiman|Anpachi|Taketoyo|Tōin-chō|Tamaki|Yakumo|Ikeda|Shikotan|Kaminokawa|Hōki-chō|Mejirodai|Tabuse|Sekikawa|Hanawa|Wakuya|Kamoenai|Arita|Hiranai|Matsuno|Yuza|Takko|Minano|Ōyamazaki-chō|Happō-chō|Niyodogawa|Shika|Makubetsu|Hidaka|Chibu|Shingo|Mitake|Ubuyama|Higashinaruse|Kotoura|Tosa|Kunimi|Tōhō-mura|Higashikushira|Okuizumo|Sekigahara',
    },
    korean: {
        f: 'Su-jin|Ji-yeon|Ji-yeong|So-yeong|Ji-eun|Min-ji|So-yeon|Ji-hye|Hyeon-jeong|Min-jeong|Hye-jin|Eun-yeong|Su-yeon|Seon-yeong|Mi-gyeong|Eun-jeong|Su-jeong|Hyeon-ju|Hye-gyeong|Eun-ji|Jeong-eun|Yu-jeong|Gyeong-hui|Eun-ju|Min-gyeong|Ye-ji|Seo-yeon|Hye-jeong|Yun-jeong|Na-yeong|Eun-hye|Ju-hui|Eun-gyeong|Yun-hui|Su-gyeong|Bo-ra|Yeong-mi|Ju-yeon|Hye-won|Su-min|Hye-yeong|Yu-ri|Eun-hui|Min-hui|Ji-yun|Yeong-suk|Hyeon-suk|Jeong-hwa|Jin-hui|Eun-sook|Ha-na|Na-yeon|Hui-jeong|Jeong-suk|So-hyeon|Ye-jin|So-hui|Ye-eun|Yu-mi|Hye-in|Yun-gyeong|Myeong-hui|Seul-gi|Seon-hui|Sung-hee|Mi-jeong|Ye-won|Su-ji|Hui-jin|Da-yeong|Hye-seon|Eun-mi|Mi-seon|Seon-mi|So-ra|Ji-hui|Hyeon-yeong|Hui-gyeong|Mi-suk|Chae-won|In-yeong|Min-ju|Da-hye|Ji-seon|Yu-na|In-suk|Ji-ae|Gyeong-ja|Seung-yeon|Gyeong-suk|Gyeong-hwa|Yeon-ju|Mi-na|Mi-yeon|So-jeong|Da-eun|Dan-bi|Seon-hwa|Eun-seo|Yeong-eun|Hye-suk|Ju-eun|Eun-bi|Yun-ji|Mi-ra|Hyo-jeong|Yu-bin|Yeon-hui|Eun-jin|Ha-yeong|Hyeon-gyeong|Ga-eun|Bo-yeong|Ga-yeong|Jeong-yeon|Ye-rin|Hye-ri|Hye-rin|Ye-bin|Seo-yeong|Go-eun|Jeong-mi|Yu-gyeong|Ha-eun|So-yun|Do-yeon|Suk-ja|Yeong-ja|Hui-seon|Gyu-ri|Ye-na|Bo-ram|Chae-yeong|Si-yeon|Jae-eun|Hee-young|Bo-mi|Mi-hui|Hye-ji|Mun-jeong|Mi-yeong|Yeong-ae|Yeon-gyeong|Gyeong-eun|Mi-ja|Yeong-ran|Hyeon-hui|Yeon-jeong|Eun-chae|Ja-yeong|Yu-rim|Si-eun|Seo-hyeon|Gyeong-ae|Si-hyeon|Do-hui|Mi-ae|Su-bin|Yeon-woo|Ye-rim|Yun-mi|Han-na|Myeong-suk|Ha-neul|Seong-mi|Sin-ae|Sang-eun|Ye-seul|Hye-rim|Mun-hui|Jeong-ja|Na-eun|Su-hui|Gyeong-mi|Hyo-ju|Yu-ra|Yeong-sin|Ga-eul|Chae-eun|Na-gyeong|Gyeong-seon|Sun-ok|Yun-seon|So-ri|Ju-ri|Bo-gyeong|Chae-rin|Ji-an|Yun-ju|Seon-ju|Sun-ja|Hyeon-mi|Seo-hui|Mi-hyeon|Da-som|Hye-mi|Bo-min|Hyeon-ji|Mi-so|Se-hui|Eun-ae|Da-hyeon|Hye-su|Yun-jin|Su-mi|Hui-suk|Ji-in|Yeo-jin|Ri-na|Sang-mi|Da-bin|Ha-yun|Ok-ju|Da-yeon|Hye-ryeong|Suk-hui|Hyeon-seon|Eun-ha|Hui-ju|Hae-in',
        m: 'Ji-hoon|Dong-hyeon|Jun-ho|Sung-min|Sang-hun|Seong-ho|Yeong-jun|Jeong-hun|Seong-hun|Min-su|Jin-woo|Jae-won|Min-gyu|Yeong-su|Jae-hyeon|Min-ho|Tae-yeong|Jun-yeong|Hyeon-jun|Jae-hun|Yeong-cheol|Jeong-su|Min-seok|Jeong-ho|Yeong-hun|Jae-ho|Jin-ho|Yeong-ho|Dong-uk|Sang-ho|Yeong-min|Yeong-jin|Jeong-hwan|Sang-hyeon|Seong-jun|Dong-jin|Sung-hyun|Seung-hun|Gi-yeong|Dong-won|Seong-jin|Seong-su|Seong-hwan|Jong-hyeon|Dong-hun|Jun-seok|Seung-won|Byeong-ho|Gwang-su|Jin-su|Gyeong-su|Jun-hyeok|Jong-ho|Hyeong-jun|Jong-hun|Yong-jun|Tae-ho|Sang-min|Tae-hun|Hyeon-seok|Min-hyeok|Sung-il|Sang-won|Jong-won|Jae-uk|Dong-su|Yeong-jae|Tae-hyeon|Min-gi|Seung-ho|Jae-seong|Sang-cheol|Ji-hwan|Seung-hwan|Jae-hong|Sang-uk|Sang-jun|Jeong-sik|Seong-jae|Byeong-cheol|Young-il|Ho-jin|Jin-uk|Gyeong-hwan|Dae-hyeon|Do-hyeon|Seong-cheol|Jong-su|Yun-seok|Gyeong-hun|Myeong-su|Jae-min|Yong-ho|Jun-hyeong|Jae-yong|Gyeong-ho|Sang-hyeok|Gwang-seok|Seong-won|Won-seok|Dong-hyuk|Dong-ho|Chang-ho|Jae-hwan|Jae-hyeong|Jong-seok|Dong-gyu|Cheol-su|Sang-su|Yong-su|Yeong-seok|Byeong-hun|Cheol-min|Tae-hwan|Yeong-gi|In-ho|Jae-ung|Ho-yeong|Byeong-jun|Jong-hwan|Seok-hyeon|Chang-hun|Sang-jin|Gyeong-sik|Jin-hyeok|Hyeon-min|Dong-ju|Jae-hyeok|Hyeon-seung|Seung-jun|Yeong-hwan|Hyeon-uk|Byeong-uk|Yong-jin|Chang-seop|Yeong-sik|Dae-sung|Gi-hun|Dong-min|Byeong-gi|Won-sik|Chang-su|Byeong-ju|Dong-seok|Jong-cheol|Chang-hyeon|Jin-seok|Tae-jun|Seong-sik|Beom-su|Tae-won|Dae-won|Gi-hyeon|Gi-won|In-su|Yeong-geun|Yun-seong|Min-jae|Jin-seong|Gi-seok|Ju-hyeong|Tae-su|Ho-jun|Seung-uk|Seok-jun|Seong-tae|Sang-gyu|Gi-ho|Min-cheol|Dong-jun|Seung-gi|Jong-min|Beom-seok|Ho-sung|Jong-uk|Sang-beom|Jun|Sang-gi|Kyung-tae|Dong-geun|Dae-ho|Chang-hui|Jin-won|Tae-hyeong|Seong-uk|Yong-ju|Ju-ho|Hun|Jong-guk|Sung-keun|Seok-ho|Dong-il|Jeong-uk|Hyeon-cheol|Gi-hong|Ju-hwan|In-sik|Gang-min|Jong-hyeok|Yo-han|Dong-hwan|Kyung-seok|Hyeong-seok|Yeong-gil|Gwang-ho|Gwang-hyeon|Myeong-hun|Won-jae|Hui-cheol|Tae-il|In-cheol|Jae-beom|Dong-geon|Cheol-ho|Yong-sik|Tae-yong|Jae-yun|Jeong-il|Gi-yong|Myeong-hwan',
        u: 'Ji-won|Jeong-min|Jin-yeong|Ji-su|Su-hyeon|Ji-min|Su-yeong|Hyeon-jin|Ju-yeong|Yeong-ju|Ju-hyeon|Seung-hui|Jeong-won|Yeong-seon|Jae-hui|Yeon-su|Eun-su|Se-yeong|Hyo-jin|Min-seo|Sang-hui|Tae-hui|Sin-yeong|Tae-yeon|Jon|Gyeong-jin|Si-yeong|Jin|Myeong-jin|Ho-jeong|Jae-gyeong|Seung-yun|Se-hyeon|Jae-in|Si-won|Jeong-in|Hae-yeong|Do-gyeong',
        ff: 'Kim|Lee|Park|Jung|Choi|Cho|Kang|Yoon|Jang|Shin|Han|Yoo|Im|Seo|Oh|Ahn|Jeon|Song|Hong|Hwang|Kwon|Yang|Ko|Moon|Baek|Son|Bae|Noh|Heo|Ryu|Shim|Ha|Nam|Cha|Ju|Gu|Jin|Na|Kwak|Min|Seong|Ji|Byeon|Bang|Woo|Eom|Chae|Won|Cheon|Hyeon|Gong|Chu|Ham|Yeom|Yeo|Do|Ri|Seol|Yeon|Gil|Seok|Li|Ki|Ma|Wi|Keum|So|Pyo|Myeong|Seon|Yuk|Wang|Ok|Mo|Eun|Kook|Namgung|Eo|Ban|In|Tae|Gye|Gyeong|Chung|Je|Maeng|Young|Sunwoo|Bong|Zheng|Boo|Jeong|Sa|Mok|An|Tak|Zhang|Wu|Pyeon|Ho|Kam|Yong|On|Lim|Jegal|Sagoung|Dong|Bok|Jo|Jwa|Seung|Chang|Jiang|Yim|Shon|Arai|Kal|Beom|Quan|Byun|Hyun|Ye|Koo',
        fm: '',
        places: 'Jeoksang-myeon|Geumgangsong-myeon|Gigye-myeon|Majang-myeon|Iwol-myeon|Gujeong-myeon|Toji-myeon|Joan-myeon|Yongan-myeon|Cheongil-myeon|Seokseong-myeon|Geunheung-myeon|Maegok-myeon|Hwado-myeon|Namak-ri|Dodeok-myeon|Sudong-myeon|Daeji-myeon|Ingye-myeon|Seolcheon-myeon|Daegok-myeon|Gangcheon-myeon|Amtae-myeon|Wonbuk-myeon|Baekgok-myeon|Irun-myeon|Jugwang-myeon|Samgwang-ri|Hyeonnam-myeon|Soi-myeon|Geumgu-myeon|Dopo-myeon|Gilsang-myeon|Yanggam-myeon|Nodong-myeon|Jangpyeong-myeon|Joma-myeon|Anjeong-myeon|Socheon-myeon|Bugi-myeon|Jungangtap-myeon|Yeongsan|Naechon-myeon|Biin-myeon|Daega-myeon|Seongsu-myeon|Bukhu-myeon|Seowon-myeon|Daegang-myeon|Hyoryeong-myeon|Yonghwa-myeon|Ip-myeon|Myeoncheon-myeon|Yeongwon-myeon|Salmi-myeon|Chojeon Town|Unam-myeon|Ungchon-myeon|Yangdo-myeon|Impi-myeon|Jangmok-myeon|Jeomgok-myeon|Geumseo-myeon|Ganam Eup|Yangji-eup|Chogye-myeon|Oseong-myeon|Chukdong-myeon|Yuchi-myeon|Yeongheung-myeon|Irwol-myeon|Seongyeon-myeon|Sangbuk-myeon|Mureungdowon-myeon|Gwanin-myeon|Dongsang-myeon|Wanggung-myeon|Jillye-myeon|Myeongho-myeon|Chodong-myeon|Sinseo-myeon|Jisa-myeon|Byeollyang-myeon|Seongju-myeon|Haebo-myeon|Baegam-myeon|Hongdong-myeon|Sinjeon-myeon|Gunbuk-myeon|Singwang-myeon|Sani-myeon|Dogo-myeon|Gyeongcheon-myeon|Bongsan-myeon|Unhwa-ri|Hansan-myeon|Murya-myeon|Unnam-myeon|Daesowon-myeon|Eomsa-myeon|Wondong-myeon|Unsan-myeon|Docho-myeon|Myosan-myeon|Hanbando-myeon|Gaejin-myeon|Heungdeok-myeon|Hallim-myeon|Gaegun-myeon|Jindong-myeon|Suryun-myeon|Jangnam-myeon|Namyang-myeon|Beolgok-myeon|Hoehwa-myeon|Hwagae-myeon|Sonbul-myeon|Gyeolseong-myeon|Jinwi-myeon|Giseong-myeon|Hail-myeon|Sonyang-myeon|Soseong-myeon|Chillyang-myeon|Chilgok-myeon|Yongnam-myeon|Sagok-myeon|Daeso-myeon|Nampo-myeon|Ogok-myeon|Oeam|Gwanchon-myeon|Gwangtan-myeon|Dasan-myeon|Nagan-myeon|Hyeondo-myeon|Wido-myeon|Busan-myeon|Bugwi-myeon|Seobu-myeon|Sangha-myeon|Pungyang-myeon|Godae-myeon|Eunha-myeon|Sapyeong-myeon|Gonggeun-myeon|Jinsan-myeon|Gwangsi-myeon|Samga-myeon|Sanseong-myeon|Mari-myeon|Ubo-myeon|Seongnam-myeon|Ungchi-myeon|Sinni-myeon|Buseok-myeon|Cheongcheon-myeon|Dongsang-ri|Beonam-myeon|Iyang-myeon|Jingyo-myeon|Mangun-myeon|Gasamunhak-myeon|Yeohang-myeon|Geumjeong-myeon|Gyeombaek-myeon|Bal-ri|Gunoe-myeon|Chunghwa-myeon|Sijong-myeon|Bunam-myeon|Sugok-myeon|Uidang-myeon|Pacheon-myeon|Baega-myeon|Subuk-myeon|Jangam-myeon|Hwajeong-myeon|Jucheon-myeon|Ssangchaek-myeon|Iin-myeon|Gamcheon-myeon|Sotae-myeon|Chubu-myeon|Sinbuk-myeon|Gundong-myeon|Miwon-myeon|Jeongnyang-myeon|Seopo-myeon|Hyeonsan-myeon|Nogeun-ri|Ugang Myeon|Gapcheon-myeon|Beopjeon-myeon|Gwanghwal-myeon|Habin|Anseong-myeon|Saryang-myeon|Wangsan-myeon|Gaeryeong-myeon|Ugok-myeon|Jeongnam-myeon|Jaeun-myeon|Sojeong-myeon|Yeongin-myeon|Jeungdo-myeon|Bogil-myeon|Namhansanseong-myeon|Deokchi-myeon|Eomda-myeon|Deoksan-myeon|Gilgok-myeon|Hwanam-myeon|Yeomsan-myeon|Okgwa-myeon|Sindun-myeon|Godeok-myeon|Samjuk|Ian-myeon|Panbu-myeon',
    },
    vietnamese: {
        f: 'Hương|Nga|Thảo|Huyền|Lan|Tuyết|Trang|Thu|Thùy|Mai|Như|Bích|Mỹ|Thúy|My|Phượng|Ánh|Ngân|Hoa|Chi|Nhung|Ly|Lệ|Nhi|Lê|Vy|Cúc|Loan|Ân|Doan|Tiên|Thy|Điệp|Đào',
        m: 'Sơn|Dũng|Miên|Quang|Đức|Thành|Tuấn|Hùng|Quân|Giuse|Việt|Hải|Vinh|Thịnh|Tùng|Huy|Long|Tông|Trường|Khôi|Duy|Dương|Hiếu|Cường|Quốc|Phong|Trí|Nam|Khoa|Đình|Joseph|Kiệt|Phêrô|Lâm|Phước|Tài|An|Lộc|Maria|Chương|Phaolô|John|Đạt|Công|Nguyện|Thien|Phúc|Mạnh|Bá|Vũ|Phú|Thụ|Charles|Ton|Cẩn|Hoan|Phan|Chung|Sang|Lương|Nhật|Lịch|Đăng|Tấn|Phanxicô|Xaviê|Cung|Danny|Hòa|Hiền|Paul|Cương|Robert|Vĩnh|Lân|Louis|Khanh|Tỵ|Hữu|David|Dong|Bình|Baptist',
        u: 'Anh|Thanh|Linh|Kim|Hồng|Xuân|Khánh|Tâm|Giang|Trinh|Thi|Phuong|Trâm|Hoài|Phi|Lý|Định',
        ff: 'Nguyễn|Trần|Lê|Phạm|Hoàng|Vũ|Ngô|Bùi|Đặng|Chen|Phan|Nguyen|Trịnh|Huỳnh|Trương|Đỗ|Li|Dương|Võ|Hà|Hồ|Huang|Lý|Cao|Đoàn|Đinh|Lương|Pan|Mai|Lưu|Phùng|Wu|Quách|Đào|Zhang|Du|Thích|Vương|Pham|Mạc|Tạ|He|Lâm|Fan|Pei|Tran|Châu|Ding|Hu|Bui|Le|Diệp|Wang|Thái|Đàm|Khổng|Lã|Qu|Ngo|Tao|Lư|Yan|Tô|Truong|Lin|Khương|Shì|Xie|Cai|Yang',
        fm: '',
        places: 'Chí Viễn|Lao Xả Phình|Tân Bình|Tân Hoá|Krông Na|Phú Sơn|Chế Là|Chiềng Khoa|Chim Vàn|Chính Mỹ|Ba Điền|Hà Vị|Đào Mỹ|Mỹ An|Đại Hòa|Trà Kiệu|Thanh Nưa|Bảo Bình|Minh Quang|Bản Lầm|Mường Lói|Ba Vì|La Dêê|Phước Hải|Sín Chải|Thoại Giang|Lục Sơn|An Bồi|Thắng Cương|Văn Hóa|Nguyên Phúc|Quỳnh Sơn|Hưng Trạch|Long Giao|An Hà|Đông Phú|Phú Trung|Trí Phải|Ngọc Phái|Đồng Sơn|Cam Hải Đông|Biên Sơn|Bình Thanh Đông|Chiêu Lưu|Tam Phước|Tiên Lập|Cao Đức|Chiềng Ken|Tiên Cẩm|Sơn Hóa|Đại Cường|Thường Thắng|Thanh Lâm|Thanh Luận|Mỹ Trạch|An Thạnh|An Thuỷ|Đại Thạnh|Bản Lang|Châu Hội|Tiên Sơn|Bình Khánh Tây|Bạch Đích|Chiềng Chăn|Chiềng Pấc|Chiềng Pha|Quế Mỹ|Sơn Hải|Thượng Giáo|Núi Thành|Cao Sơn|Mường Mươn|Trà My|Trừ Văn Thố|Cẩm Kim|Cát Cát|Nguyễn Huân|Tân Hưng|Vĩnh Lộc|Bằng Vân|Túc Trưng|Cổ Linh|An Chấn|Thuần Mang|Avương|Phú Thạnh|Tả Sìn Thàng|Hóa Phúc|Chiềng Mung|Thạnh Mỹ|Tân Long|Trà Cang|Hòa Hưng|Suối Cao|Bình Chương|Phước Kim|Cư Prao|Chiềng Tương|Chàng Sơn|Quảng Tùng|Rạch Gốc|Chiềng Sinh|Định Mỹ|Thượng Trạch|Za Hung|Thanh Hóa|Đồng Kỳ|Bình Hòa Nam|Đổng Xá|An Lư|Chiềng Hắc|Bảo Toàn|Thanh Mai|Vĩnh Thanh|Tam Thăng|Phú Ngọc|Tân Lâm|Phú Thành|Ba Động|Hoàn Lão|Chư Băh|Bình Hòa Tây|Phúc Hòa|Suối Trầu|Châu Hồng|Bha Lê|Bình Đào|Đồi Ngô|Thiện Tân|Phước Công|Bàu Sen|Bình Thạnh|Châu Đức|Cao Chương|Đồng Dương|Quán Hàu|Phú Long|Quảng Chu|Yến Dương|Vĩnh Trạch|Bố Hạ|An Hưng|Chuế Lưu|Đồng Tân|Bum Tở|Hương Hóa|Thái Thủy|Chu Hương|Trung Trạch|Phước Thái|Phì Nhừ|Đồng Khởi|Suối Rao|Trung Hoá|Tư Mại|Chi Thiết|Ninh Sơn|Bản Già|Đại Nghĩa|Xuân Cẩm|Ban Công|Văn Minh|Lương Phong|Lão Hộ|Đan Hội|Hồng Thái|Yên Hân|Tiên Châu|Bảo Quang|Vi Hương|Hiếu Giang|Chư Gu|Cam Đức|Đất Đỏ|Cao Lâu|Chiềng Đông|Tân Thuận|Phước Thuận|Bình Chuẩn|An Vĩ|Cai Kinh|An Qui|Tư|Cô Tô|Phong Điền|Quế Châu|An Dân|Duy Thu|Lục Nam|Lãng Sơn|Chiềng Cang|Quế Thuận|Kiên Thành|Thanh Tùng|Ngọc Vân|Bản Phố|Danh Thắng|Chất Bình|Lương Thành|Tân Hiệp|Sông Đốc|Ba Vinh|Chuyên Ngoại|Cam Bình|Kim Sơn|Tân Sỏi|Ngọc Chánh|Bông Trang|Tìa Dình|Hưng Lộc|Tân Ân|Ea Huar|Diêu Trì|Chiềng Phung|Bình Minh|Lan Giới|Chiêu Vũ|Bạch Ngọc|Tân Phong|Bình Lợi',
    },
    filipino: {
        f: 'Maria|Mary|María|Anna|Ana|Carmen|Lourdes|Cecilia|Nicole|Marie|Bernadette|Cristina|Patricia|Karen|Imelda|Camille|Michelle|Rosa|Jane|Teresita|Josephine|Bianca|Mae|Victoria|Ann|Alice|Irene|Louise|Andrea|Rachel|Nina|Angela|Aurora|Rebecca|Margarita|Isabel|Elizabeth|Eva|Luisa|Ruby|Christine|Anne|Sheila|Cynthia|Elena|Grace|Carla|Alicia|Rosario|Susan|Agnes|Janet|Kristine|Olivia|Janine|Julie|Lorna|Kim|Bea|Consuelo|Nikki|Ella|Geraldine|Josefa|Sarah|Samantha|Gretchen|Lolita|Virginia|Celia|Katrina|Mercedes|Jessica|Gloria|Vanessa|Remedios|Regina|Catherine|Erlinda|Maxine|Jean|Rita|Dolores|Emma|Evelyn|Gina|Rose|Rosita|Sofia|Soledad|Stephanie|Teresa|Anita|Melissa|Magdalena|Hannah|Joyce|Amelia|Pauline|Alyssa|Abigail|Sandra|Joanna|Miriam|Josie|Nora|Pilar|Arlene|Eleanor|Cherry|Cheryl|Sonia|Daisy|Pia|Nancy|Norma|Perla|Denise|Elisa|Emmanuelle|Erika|Gabrielle|Rosemarie|Rowena|Francisca|Nelly|Leonor|Liza|Lydia|Rachelle|Amy|Kimberly|Helen|Janice|Josefina|Joy|Alma|Barbara|Claudine|Lilia|Zenaida|Claire|Gemma|Lia|Betty|Pacita|Kristina|Amparo|Leila|Angelina|Angeline|April|Clarissa|Czarina|Mikaela|Martha|Beatriz|Cathy|Marianne|Marjorie|Maureen|Mona|Monique|Rhea|Diana|June|Esperanza|Eunice|Fely|Frances|Rosalinda|Rosanna|Salvación|Sophia|Helena|Stella|Sunshine|Tessa|Tina|Tita|Valerie|Wilma|Dorothy|Judy|Karla|Socorro|Gwendolyn|Juana|Marian|Jade|Joanne|Jocelyn|Juanita|Nanette|Amanda|Cielito|Danica|Roxanne|Jamie|Sylvia|Laura|Letty|Lina|Luzviminda|Isabelle|Katherine|Jenny|Faith|Ysabel|Beatrice|Theresa|Naomi|Fatima',
        m: 'Jose|José|Antonio|Francisco|John|Manuel|Mark|Juan|Michael|Vicente|Pedro|Carlos|Ramon|Miguel|Luis|Joseph|Eduardo|James|Roberto|Francis|Mariano|Paul|Alfredo|Victor|Rodolfo|Jaime|Daniel|Paolo|Rafael|Mario|Gabriel|Ricardo|Carlo|Emilio|Ronald|Oscar|Christopher|Robert|Benjamin|Fernando|Ernesto|Angelo|Enrique|Jason|Romeo|Gregorio|Edgardo|Arturo|Pablo|Teodoro|Rolando|David|Lorenzo|Emmanuel|Alberto|Ruben|Tony|Raymond|Ryan|Richard|Felipe|Raul|Cesar|Dennis|Henry|Ramón|Alex|Mike|Edgar|Chris|Eddie|Tomas|Arthur|Ben|Alfonso|Danilo|Renato|Patrick|Alvin|Jesus|Salvador|Guillermo|Allan|Vincent|Joey|Jorge|Anthony|Rogelio|Rene|William|Albert|Philip|Samuel|Andres|Joel|Oliver|Kevin|Gerardo|Felix|Domingo|Martin|Johnny|Joshua|Kenneth|Leo|Don|Edwin|Roy|Federico|Leonardo|Ferdinand|Jerry|Bryan|Edward|Eugenio|Rodrigo|Andrés|Jay|Virgilio|Marc|Reynaldo|Bienvenido|Bobby|Santiago|Tomás|Alejandro|Marco|Ian|Florentino|Leopoldo|Peter|Matthew|Brian|Jake|Sergio|Jeffrey|Benito|Leandro|Bernardo|Ronnie|Rudy|Dante|Enrico|Louie|George|Julian|Jonathan|Gilbert|Nestor|Conrado|Benigno|Larry|Ariel|Nicolas|Noel|Freddie|Danny|Randy|Dominic|Simon|Sonny|Alexander|Jesús|Julio|Norberto|Gil|Orlando|Joaquín|Glenn|Amado|Alan|Víctor|Arnold|Charles|Macario|Vic|Jojo|Jon|Arsenio|Faustino|Ricky|Fred|Armando|Celso|Rico|Ignacio|Elmer|Paulo|Jacob|Marlon|Sean|Aaron|Adrian|Patricio|Frederick|Tito|Narciso|César|Adolfo|Jacinto|Gerry|Artemio|Ralph|Fidel|Diego|Jericho|Jimmy|Neil|Julius|Leon|Roger|Josh|Joaquin|Alfred|Hilario|Dave|Delfin|Karl|Frank|Gary',
        u: 'Trinidad',
        ff: 'Reyes|Santos|Cruz|Bautista|García|Ramos|Perez|Lopez|Padilla|Villanueva|Mendoza|Aquino|Castro|Fernandez|Rodriguez|Gonzales|Diaz|Lim|Tan|Navarro|Santiago|Flores|Morales|Romuáldez|Hernandez|Soriano|Sotto|Bernardo|Moreno|Medina|Guerrero|Torres|Rosales|Dizon|Aguilar|Pineda|Salvador|Pangilinan|Velasco|David|Delgado|Garcia|Manalo|Francisco|Marcos|Wilson|Marquez|Sanchez|Domingo|Luna|Valdez|López|Molina|Romero|Roxas|Laurel|Vargas|Ledesma|Miranda|Piccio|Abad|Acosta|Gomez|Estrada|Mercado|Atienza|Yap|Arellano|Zamora|Revilla|Vergara|Benitez|Dy|Ortega|Ruiz|Duterte|Elizalde|Espinosa|Puno|Martinez|Alejandro|Peralta|Pascual|Araneta|Nepomuceno|Cojuangco|Alvarez|Suarez|Gil|Hontiveros|Ramirez|Ejército|Lacson|Alcala|Pimentel|Sison|Sebastian|Rosario|Blanco|Uy|Nieto|Castillo|González|Arroyo|Cuenco|Co|Torre|Aguinaldo|Sarmiento|Cortez|Concepcion|Salazar|Tulfo|Martínez|Lápid|Pérez|Campos|Belmonte|Álvarez|Herrera|Díaz|Enriquez|Martin|Miller|King|Nicolas|Ochoa|Constantino|Alonzo|Fernández|Barretto|Teves|Rodríguez|Marcelo|Palma|Cariño|Escudero|Almario|Magsaysay|Villegas|Sy|Angeles|Lazatin|Villareal|Quizon|Javier|Conde|Rivero|Diokno|Yulo|Trinidad|Daza|Umali|Borja|Velasquez|Singson|Neri|Jimenez|Cervantes|Olivares|Guevara|Gonzalez|Abellana|Ballesteros|Hilario|Manuel|Rama|Asistio|Wong|Albert|Macapagal|Fernando|Quinto|Lazaro|Jacob|Binay|Cabral|Bernal|Flor|Amor|Esteban|Valencia|Eigenmann|Razon|Leonardo|Márquez|Roman|Gonzaga|Custodio|Joson|Arenas|Ong|Magno|Espino|Buenaventura|Cayetano|Zubiri|Tañada|Quisumbing|Teodoro|Agoncillo|Feliciano|Cabrera|Cortes|Montano|Taruc|Guingona|Sumulong|Angara|Bello|Abaya|Jacinto|Poe|Natividad|Galang|Rómulo|Nakpil|Briones|Ayala|Lagman',
        fm: '',
        places: 'Tadian|Munai|Pikit|Lumbayanague|Bunawan|Sugbongcogon|San Narciso|Castillejos|San Esteban|Ayungon|Sitangkai|Binuangan|Bacnotan|San Manuel|Bay|Nueva Era|Dingalan|Talakag|Binidayan|Moalboal|Malinao|Pigcawayan|Tanza|Aurora|Iguig|Mahinog|Banate|Solano|Imelda|Lupi|Pangil|Agutaya|Tinoc|Tumauini|Buguey|Hamtic|Kawit|Pinili|Villareal|Sultan Kudarat|Malangas|Basey|Bocaue|Julita|Gattaran|Sarangani|Binalonan|Culion|Lianga|Dagami|Ramos|Tupi|Bacuag|Pinukpuk|Delfin Albano|Sinait|Taft|Mapandan|Dasol|Paluan|Baras|Sapad|Jose Abad Santos|San Gabriel|Bayog|Tagoloan|Palapag|Talisay|Infanta|Catarman|Leganes|Siquijor|Malilipot|Jomalig|Siniloan|Cabanglasan|Bacolor|Mawab|Cagayancillo|Lagangilang|Balungao|La Castellana|Malidegao|Oras|Palo|Nueva Valencia|Numancia|Tabango|Dimataling|Baclayon|Panganiban|Gubat|General Tinio|Lezo|Santo Niño|Makato|New Lucena|Asipulo|Mamasapano|Sagay|Sagbayan|Caibiran|Hagonoy|Balbalan|San Fernando|Sigma|Bokod|Old Kaabakan|Corella|Tulunan|Jones|Benito Soliven|Manaoag|Enrile|Cawayan|Panaon|Maddela|Padre Burgos|Mainit|San Remigio|Masantol|Bansud|Placer|Bongao|Palanan|Bautista|Suyo|Daram|Kalilangan|Talalora|Virac|San Julian|Panay|Santa Teresita|Nampicuan|Banton|Canaman|Mutia|Nagcarlan|Loreto|Alamada|Bauang|Mangaldan|Manticao|Tubo|Presentacion|Titay|Bulusan|Sadanga|Tibiao|Guipos|Paracelis|Cordon|Kapalawan|Lanuza|Kauswagan|San Emilio|Tubajon|Bacolod-Kalawi|Sabangan|Pagalungan|Bien Unido|San Jacinto|Labason|Larena|Dauin|Bayang|Dangcagan|Tapaz|Tuy|Banaue|Pavia|Balingoan|Hinigaran|Simunul|Banayoyo|Jaro|Maguing|Tubao|Del Carmen|Bayabas|Donsol|Don Victoriano|Limay|Poona Bayabao|Alaminos|Gabaldon|Kalawit|Almagro|Al-Barka|Cauayan|Siocon|Pagudpud|Piagapo|Manolo Fortich|Salug|Palauig|Nagtipunan|Lavezares|Ivana|Aliaga|Calauan|Naguilian|San Isidro|Bugallon|Natonin|Kasibu|Bongabong|Babatngon|Calubian|Baungon|Margosatubig|Mahayag|Ramon Magsaysay|Lagayan|Taraka|Ragay|Rizal|Jamindan|San Guillermo',
    },
    malay_indonesian: {
        f: 'Farida|Retno|Eva|Maria|Anna|Siti|Irma|Anita|Putri|Annisa|Lina|Sarah|Diana|Elly|Henny|Nadia|Rita|Jessica|Olivia|Rina|Linda|Sylvia|Natasha|Amanda|Theresia|Grace|Amelia|Michelle|Rachel|Elizabeth|Ana|Natalia|Maya|Vera|Regina|Sandra|Sheila|Cindy|Ria|Mimi|Hanna|Tina|Hilda|Claudia|Emma|Nila|Sari|Sri|Hana|Jasmine|Dewi|Irene|Gita|Cynthia|Amalia|Gina|Emilia|Laila|Mariana|Helena|Cahya|Gabriella|Diah|Intan|Laura|Fransisca|Agatha|Astrid|Emmy|Karina|Chelsea|Sofia|Esther|Vanessa|Faraḥ|Nicole|Josephine|Nurul|Devi|Aisyah|Clara|Lydia|Nina|Martha|Veronica|Evi|Zahra|Liza|Sabrina|Anne|Joanne|Fatimah|Lily|Ruth|Agnes|Della|Stephanie|Angelina|Christy|Silvia|Nabila|Yasmin|Christine|Monica|Febby|Anneke|Imelda|Debby|Ellen|Adelia|Alexandra|Annie|Frida|Juliana|Marcella|Marsha|Sonia|Vania|Rahma|Jeanne|Jesslyn|Alyssa|Melissa|Julie|Norma|Lucia|Christina|Eliza|Angel|Aida|Alya|Aulia|Erna|Felicia|Lia|Marisa|Kartika|Nora|Tamara|Patricia|Victoria|Bella|Elsa|Adinda|Citra|Naomi|Ribka|Ella|Monika|Selvie|Melani|Abigail|Valencia|Jacqueline|Betty|Salsabila|Dinda|Mary|Margaret|Mona|Adriana|Alice|Cathy|Ester|Indira|Jane|Carolina|Magdalena|Nelly|Nia|Wanda|Yasmine|Ririn|Melati|Nadine|Yunita|Dea|Rika|Ira|Ingrid|Ni|Delia|Clarissa|Daisy|Elisa|Angela|Bunga|Azzahra|Dara|Kristina|Erika|Katarina|Veronika|Lidia|Margaretha|Salma|Amy|Vivian|Sharifah|Gloria|Yeni|Catherine|Eny|Puspita|Yayuk|Francisca|Louise|Endang|Aprilia|Rosalia|Arina|Bianca|Elisabeth|Gladys|Ivonne|Jenny|Juanita|Ita|Kiki|Maulida',
        m: 'Muhammad|Mohd|Ahmad|Eddy|Amir|Abdul|John|Mohammad|Herman|Ali|Mohamad|Robert|Abdullah|James|Denny|Erwin|Johan|David|Mohamed|Frans|Henry|Michael|Joseph|Ismail|Adam|Agus|Richard|Peter|Syed|Samuel|Thomas|Kevin|Victor|Edward|Daniel|Albert|Paulus|Ibrahim|Bobby|Charles|Paul|Rizky|William|Hassan|Hendra|Alexander|Bambang|Tommy|Johannes|Benny|Jimmy|Rudy|Tony|Ricky|Indra|Joko|Leo|Anton|Arief|Ronny|Rudi|Ronald|Hasan|Arie|Anwar|Putra|Adi|Teddy|Martin|Andre|Achmad|Harry|Alex|Halim|Stephen|Yohanes|Donny|Ryan|Billy|George|Jonathan|Calvin|Eddie|Andrew|Anthony|Mario|Ivan|Simon|Adrian|Danny|Yahya|Adnan|Khairul|Ade|Slamet|Roy|Arthur|Bryan|Yusuf|Hendrik|Ferry|Adrianus|Ari|Jan|Freddy|Chris|Johnny|Jason|Hussein|Agung|Sutan|Ilham|Hadi|Reza|Johny|Alan|Hamid|Ridwan|Edi|Wahyu|Abraham|Edwin|Lukas|Hans|Robby|Akbar|Dimas|Willy|Christopher|Donald|Julian|Iwan|Daud|Omar|Antonius|Andreas|Jacob|Lukman|Said|Edy|Frederik|Brian|Chandra|Mustafa|Bernard|Nicholas|Aziz|Ferdinand|Joshua|Sigit|Ignatius|Arnold|Fuad|Ruben|Didi|Andy|Max|Arif|Aditya|Willem|Alvin|Vincent|Sam|Gabriel|Farid|İsmail|Edmund|Irfan|Eko|Bagus|Petrus|Theodorus|Aloysius|Cornelis|Heri|Rico|Otto|Endi|Randy|Felix|Frank|Norman|Jeremy|Mahmud|Yunus|Azhar|Rashid|Haziq|Othman|Adolf|Agustinus|Budi|Dede|Fauzi|Bob|Alfred|Abdi|Henri|Aldo|Adjie|Josef|Alwi|Glenn|Bagas|Jack|Nico|Gregorius|Ricardo|Marwan|Evan|Muslim|Ken|Gilbert|Husein|Pieter|Rommy|Valentino|Frits|Malik|Ikbal',
        u: 'Ida|Dwi|Nur|Eka|Vicky|Nova|Andrea|Nana|Agustin|Made',
        ff: 'Chen|Tan|Huang|Lin|Li|Lee|Wong|Ng|Lim|Zhang|Anggraini|Liu|Kurniawan|Wijaya|Yang|Putri|Wang|Ong|Gunawan|Santoso|Ahmad|Yeoh|Yap|Dewi|Saputra|Liang|Kusuma|Sondakh|Putra|Adam|Chong|Irawati|Ginting|Wu|Wanggai|Cai|Hartono|Siregar|Arifin|Nugroho|Hidayat|Leong|Wan|Goh|Sari|Widjaja|Nasution|Irawan|Fernandez|Papilaya|Hadju|Waworuntu|Chandra|Rahman|Cheah|Lai|Ye|Ismail|Rahayu|Lubis|Yusuf|Pratama|Sitorus|Abdullah|Zhong|Liew|Zheng|Yong|Xie|Ramadhani|Hasan|Mainaky|Jauhari|Akbar|Ibrahim|Low|Teo|Khoo|Rachman|Lapian|Slamet|Zein|Senduk|Hassan|Abdul|Choong|Teh|Baharom|He|Syed|Martini|Oktavianti|Lestari|Simanjuntak|Sinaga|Halim|Sutrisna|Lie|Pamungkas|Wibowo|Christian|Pasaribu|Alexander|Laoh|Ali|Chin|Chia|Chew|Zhuang|Liao|Kok|Koh|Ho|Guo|Xu|Zeng|Susanti|Diana|Tanoesoedibjo|Rose|Larasati|Pratiwi|Alatas|Batubara|Prasetyo|Nainggolan|Harahap|Usman|Marten|Saleh|Leo|Pohan|Teuku|Mintaredja|Ramadhan|Zuber|Kairupan|Day|Ashari|Ziadi|Hashim|Singh|Woon|Chang|Chee|Shen|Othman|Omar|Tai|Andini|Aulia|Rahmawati|Pertiwi|Setiawati|Azzahra|Wiratama|Oei|Setiadi|Liem|Soejono|Rorimpandey|Tambunan|Muhammad|Arief|Sandy|Albar|Hadi|Hermawan|Monoarfa|Ramdhan|Akib|Samuel|Maulana|Susilo|Qiu|Pang|Law|Ooi|Zainuddin|Brooke|Cao|Wee|Hu|Guan|Mohamed|Raja|Yulianti|Fitriani|Damayanti|Basuki|Novita|Ratnasari|Christina|Sutanto|Anjani|Warouw|Natalia|Amelia|Kusumawati|Puteri|Puspitasari|Zahra|Yudhoyono|Wahid|Arbi|Jacob|Wirawan|Sadikin|Situmorang|Jordan|Gideon|Sugiarto|Haryanto|Gelael|Mangindaan|Rais|Sarundajang|Wenas|Daniel|Simbolon',
        fm: '',
        places: 'Kangkar Tebrau|Senggarang|Naning|Tanduo|Air Duku|Sarang Buaya|Kampung Pasir Putih|Gurun|Batu Caves|Kampung Baru|Air Bang|Kampung Jenang|Pasir Pekan|Gohtong Jaya|Patau-Patau|Rengit|Kampung Padang Pusing|Bemban|Kuala Pilah|Ulu Cheka|Seri Iskandar|Jerteh|Rembau|Chikus|Oelamasi|Ayer Keroh|Oya|Kampung Awah|Pasir Gogok|Mota\'ain|Poring Hot Spring|Kampung Sungai Mulia|Kampung Tanjung Kubong|Segamat|Kundasang|Jerlun|Derpowangsan|Long Lellang|Wakaf Bharu|Beruas|Jinjang|Babakan Kalanganyar|Machang Bubok|Pajam|Pekan Nanas|Nong Chik Village|Iseh|Cheroh|Peta Village|Arung Dalam|Jasin|Kampung Kuantan|Raha|Kuala Krai|Candi Dasa|Kampung Salang|Kampung Kerdas|Simpang Bekoh|Ulu Choh|Tanjung Resang|Luhu|Endau|Tanjung Agas|Ayer Hitam|Long Anap|Lenga|Bandar Penawar|Majidee Malay Village|Selayang|Permatang Rambai|Kelana Jaya|Siburan|Batu Kawan|Kukup|Kota Putera|Kampung Morib|Kampung Pandan|Kota|Long Akah|Astana Raja|Bau|Huta Siallagan|Jerantut|Sempalit|Gombak|Sungai Besi|Batu Arang|Pengerang|Kampung Padang Balang|Saleng|Pematang Gadung|Pontian Kechil|Halilulik|Setapak|Johol|Huntu|Kampung Bakar Batu|Kampung Gajah|Amuntai|Bungku|Seri Kembangan|Kampung Pintu Padang|Parit Raja|Long Semado|Pos Brooke|Kampung Pondok Chegar|Tlatar|Manek Urai|Kampung Kok|Kampung Datuk Keramat|Barhau|Kampung Bukit Kalam|Krubong|Cherok Tok Kun|Yong Peng|Serian|Long Lama|Kampung Balung Cocos|Kemansur New Village|Portuguese Settlement|Tanjung Leman|Air Papan|Long Pasia|Tenghilan|Kemusuk|Changkat Keruing|Gunung Rapat|Bukit Pasir|Parit Yaani|Kampung Bukit Choras|Kampung Malaysia|Batang Kali|Air Petai|Gelaralam|Batu Karas|Sepang|Simpang Tiga Redelong|Kepong|Parit Unas|Pagoh|Kuala Sepetang|Arosuka|Sri Medan|Arul Pinang|Pangkalanbun|Pantai Remis|Simpang Pelangai|Semenyih|Klebang|Machang|Rusila|Renggam|Kalabahi|Permatang Damar Laut|Kampung Kebun Baru|Parit Buntar|Tanjung Kupang|Kampung Padang Sari|Mutiara Damansara|Piru|Bukit Bakri|Marudi|Kampung Tugu|Gelang Patah|Sedili|Simpang Renggam|Bukit Gambir|Desaru|Bongawan|Kampung Baru Subang|Senai|Parit Sulong|Kampung Pasir Tuntong|Baling|Alurduamas|Layang-Layangan|Kampung Jering|Tanjung Balau|Air Pungur|Kampung Sungai Ba|Batusangkar|Penglipuran Village|Kampung Kilo|Batu Anam|Blang Gandai|Sematan|Tanjung Kling',
    },
    west_african: {
        f: 'Grace|Marie|Aminata|Fatou|Esther|Mary|Mariam|Fatoumata|Elizabeth|Florence|Fatima|Aisha|Victoria|Stella|Ndeye|Zainab|Patricia|Awa|Maryam|Sarah|Rose|Helen|Amina|Joy|Mercy|Hauwa|Patience|Cynthia|Ngozi|Gloria|Ruth|Chioma|Rita|Margaret|Rebecca|Jeanne|Cecilia|Josephine|Rachel|Hadiza|Deborah|Anita|Sandra|Linda|Angela|Jane|Janet|Alice|Ifeoma|Halima|Theresa|Mariama|Ijeoma|Lola|Yvonne|Khady|Maïmouna|Binta|Juliet|Doris|Catherine|Anne|Lydia|Chantal|Priscilla|Ama|Hawa|Oumou|Evelyn|Judith|Edith|Beatrice|Madeleine|Thérèse|Françoise|Rosemary|Eunice|Juliana|Agnes|Joyce|Aïssata|Khadija|Abigail|Diana|Anna|Gladys|Christine|Fanta|Louise|Christelle|Faith|Modupe|Chinwe|Funmi|Adenike|Christiana|Regina|Comfort|Irene|Pauline|Jacqueline|Solange|Maureen|Funke|Vivian|Clara|Naomi|Caroline|Vanessa|Monique|Marthe|Christy|Kemi|Jamila|Felicia|Georgina|Hannah|Audrey|Akosua|Akua|Mavis|Abena|Bineta|Seynabou|Laure|Carine|Charity|Ada|Hafsat|Folake|Chinyere|Lucy|Jessica|Dorothy|Martha|Sophia|Julie|Sophie|Gifty|Sokhna|Mireille|Isabelle|Nneka|Maria|Olufunke|Chiamaka|Dorcas|Monica|Elsie|Barbara|Charlotte|Aissatou|Penda|Fatimata|Nathalie|Henriette|Kadiatou|Michelle|Nnenna|Bukola|Susan|Amarachi|Nkechi|Aishatu|Anthonia|Yetunde|Mabel|Sylvia|Bridget|Francisca|Veronica|Nicole|Afia|Bintou|Brigitte|Salimata|Foluke|Stephanie|Farida|Hajara|Adaeze|Bimbo|Roseline|Frances|Betty|Laura|Philomena|Amy|Ernestina|Coumba|Anta|Aïssatou|Sira|Diane|Céline|Annie|Justine|Cécile|Anne-Marie|Hélène|Valérie|Iyabo|Titilope|Folashade|Nike|Lilian|Eniola|Peace|Bunmi|Nancy|Justina|Benedicta|Tina|Nelly|Geneviève|Adwoa|Afua|Yaa|Astou|Aicha',
        m: 'Emmanuel|Joseph|Samuel|John|Muhammad|Mamadou|David|Ibrahim|Charles|Daniel|Michael|Paul|Isaac|Francis|Patrick|Peter|Abdoulaye|James|Anthony|Victor|Jean|George|Moussa|Amadou|Stephen|Richard|Abubakar|Ibrahima|Ahmed|Gabriel|Henry|Benjamin|Mohamed|Souleymane|Ousmane|Christopher|Vincent|Ernest|William|Frank|Pierre|Simon|Edward|Thomas|Robert|Solomon|Adama|Albert|Joshua|Bernard|Serge|Kofi|Felix|Kwabena|Alain|Abdullahi|Martin|Oumar|Alex|Lamine|Sam|Umar|Ali|Kwame|Moses|Philip|Michel|Babacar|Lawrence|Usman|Godwin|Alioune|Franck|Andrew|Kingsley|Jacob|Louis|Moustapha|Emeka|Chris|Adamu|Tony|Kenneth|Alexander|Abraham|Alfred|Pape|Jacques|Baba|Boubacar|Georges|Yusuf|Samson|François|Guy|Babatunde|Sunday|Musa|Ben|Ebenezer|Cheikh|Matthew|Joe|Timothy|Mustapha|Augustine|Jonathan|Samba|Olivier|Abdul|Kwaku|Fred|Ifeanyi|Tunde|Ahmad|Kevin|Prince|Yaw|Omar|Obinna|Junior|Pascal|Karim|Henri|Claude|Hervé|Femi|Julius|Roger|André|Adebayo|Mike|Gideon|Arthur|Maurice|Kwadwo|Didier|Gbenga|Abiodun|Raymond|Adam|Armand|Clement|Nicholas|Mark|Frederick|Gilbert|Seth|Abdoul|Antoine|Haruna|Kelvin|Dominic|Issa|Yves|Olusegun|Innocent|Yakubu|Abel|Kwesi|Alassane|Jude|Abdou|Jean-Pierre|Thierry|Sekou|Ademola|Dele|Adewale|Kunle|Sani|Idris|Jerry|Daouda|Dieudonné|René|Marcel|Alphonse|Modibo|Friday|Hassan|Raphael|Kennedy|Steve|Papa|Assane|Bakary|Jules|Aboubacar|Luc|Laurent|Kayode|Monday|Reuben|Hamza|Edwin|Dennis|Bruno|Mouhamed|Alexandre|Marc|Joël|Stéphane|Eugène|Festus|Chidi|Akin|Adekunle|Chinedu|Abdulkadir|Pius|Oliver|Ezekiel|Segun|Maxwell|Malick|Patrice|Félix|Blaise|Philippe',
        u: 'Nana|Mame|Taiwo|Abiola|Uche|Kehinde|Chika|Oluwaseun|Ange|Precious|Olayinka|Bola|Olamide|Olubunmi|Toyin|Tolulope|Nkem|Tosin|Yinka|Temitope|Remi|Adebisi|Opeyemi|Olayemi|Gift|Ayomide|Chinonso|Favour|Tola|Idowu',
        ff: 'Traoré|Coulibaly|Touré|Ndiaye|Diallo|Koné|Cissé|Fall|Mensah|Camara|Diouf|Diarra|Gueye|Sarr|Bello|Muhammad|Sow|Mohammed|Boateng|Faye|Ibrahim|Abubakar|Thiam|Seck|Keita|Williams|Adamu|Owusu|Mendy|Johnson|Umar|Usman|Fofana|Lawal|Niang|Okafor|Mbaye|Diagne|Aliyu|Sy|Traore|Ajayi|Okoye|Sylla|Yusuf|Okeke|Abdullahi|Appiah|Ouattara|Yakubu|Keïta|Balogun|Konaté|Adebayo|Ojo|Dieng|Adams|Yeboah|Osei|Sall|Diawara|Sidibé|Sissoko|Dembélé|Eze|Okonkwo|Ahmed|Addo|Boakye|Opoku|Kane|Kouassi|Sani|Sagna|Kone|Diabaté|Diakité|Shehu|Tetteh|Mbengue|Maïga|Nwosu|Musa|Ndoye|Wade|Bamba|George|Afolabi|Sunday|Dabo|Diatta|Kalu|John|Adam|Nwankwo|Benson|Asare|Sène|Toure|Obi|Joseph|Taiwo|Acheampong|Asante|Smith|Igwe|Asamoah|Acquah|Badji|Kouamé|Konan|Koffi|Kouyaté|Okoli|Hassan|Daniel|Ogbonna|Ahmad|Ali|Bassey|Ofori|Adu|Dembele|Sangaré|Abiodun|Udoh|Abba|Martins|Amoah|Arthur|Donkor|Owona|Diomandé|Samake|Ezeh|Akande|Liman|Peters|Okoro|Adeleke|Idowu|Sarpong|Agyemang|Darko|Gaye|Gomis|Samb|Ngom|Bell|Bakayoko|Kouadio|Buhari|Samuel|Dike|Salami|Adeyemi|Suleiman|Attah|Diedhiou|Doucouré|Fotso|Atangana|Sanogo|Abiola|Alabi|Brown|Njoku|Chukwu|Uche|James|Okereke|Bala|Okorie|Kolawole|Ayuba|Oladipo|Oke|Haruna|Amoako|Addy|Annan|Lamptey|Ndao|Sané|Diaby|Sidibe|Bagayoko|Orji|David|Benjamin|Kanu|Emmanuel|Olanrewaju|Agu|Nwachukwu|Salihu|Garba|Gyan|Poku|Quaye|Pouye|Sonko|Coly|Guèye|Baldé|Kanté|Ayissi|Kouakou|Akpan|Okolo|Ekpo|Jacob|Eke|Adesanya|Thompson|Solomon|Michael|Owolabi|Tanko|Amankwah',
        fm: '',
        places: 'Sagnarigu|Ndogtima-Nyong|Ikot Afanga|Otuam|Bobog|Akotom|Onka|Lambo|Hodogay|Ham|Ekombite|Bebe Jato|Ngodi Si|Lep Libong|Fossong-Wentcheng|Nduo Eduo|Tala Zoulgo|Ozu Abam|Manyaï|Mbebe-Kikot|Bogso|Mapan|Dawu State|Bonabeke|Bomabom|Lolo|Bokwa|Boumndjack|Logndeng|Arondizuogu|Kangaré|Ibaka|Bamakou|Djakana|Juapong|Kahn|Song Lipem|Mabondo|Abam|Ndawé|Leboikom|Chah|Ndog Bessol|Ikot Mfon|Kanga|Song Ndeng|Degema|Moko|Adazi-Nnukwu|Gompou|Lindoï|Nnewichi|Iko Ekwa|Ikot Etakpo|Bityili|Tontokrom|Dimbong|Gangkombol|Baïla|Mbeng|Ehondo|Kamazo|Limani|So-Hianga|Kujama|Song|Otuoke|Ikot Ukpong|Apiate|Doudoula|Gawar Windé|Tchaodé|Achama|Sang|Mbepji|Ngwa|Doublé|So-Mapan|Mawel|Abacha|Mbamti-Laïnde|Choba|Elig Onana|Abease|Epako|Kagoro|Ngoung|Making|Aburaso|Idong Udo|Mandjock|Nyabidi|Fotetsa|Kibi|Akpafu-Todzi|Guirvidig|Isarun|Koukoum|Iroko|Elogkam|Kedjom Keku|Tchakidjebe|Osenase|Akpa Nkanua|Moroa|Galdi|Bai Panya|Grand-Zambi|Ediba|Mintanye|Awa Ntong|Jikwoyi|Kasuliyili|Mbamble|Bodbambaï|Bienkok|Hidoua|Zouvoul|Obegu|Doupe|Nsimalen|Iguododo|Tapawa-Wawa|Magoumaz|Manang|Nguette|Ndjock-Bané|Butre|Ibuot Utan|Bonsaaso|Atolo|Effiat Mbioto|Ebogo|Nadjaf Al Ashraf|Sambari|Kayar|Agbadi|Duko|Ensuokwe|Akata Eko|Obogu|Dinku|Afaha Iman|Elei|Asiak Obufa|Ekpene Obom|Lep Mamb|Akwete|Adiembra|Omagwa|Tanke|Ikot Esenam|Katanga|Gadaka|Bangsombi|Guneku|Tamalong|Banana|Ikot Isong|Ngongos|Akwa Obio Effiat|Ikot Akpanya|Mbama|Mbangue|Fonakeukeu|Enwang|Baligham|Mepe|Mambando|Zugu|Agona Nkwanta|Tourningal|Nru Nsukka|Idung Enen Uso|Ibule-Soro|Matene|Mbandjock|Ambobo|Meyila|Ine Inua Abasi|Nkong-Mango|Maltam|Shishegu|Sorombéo|Gwollu|Movoi|Foulinirki|Bella|Song Mandeng|Bametchetcha|Baloum|Yarmi|Gomoa Nsuaem|Yoldéo|Pout Kelle|Lissé|Ribao|Zouvou|Nzulezo|Iwoye-Ketu|Sodibanga|Manoyoi|Missoumé|Vaza|Walkossam|Kumfutu|Manoyoï|Ekiebong|Abonnema|Amanavil|Besongabang|Mbei|Fawoade|Shuwa Madagali|Jui|Karshi Abuja|Akok Yebekolo|Etinan|Seva|Polel Diaoubé',
    },
    east_african: {
        f: 'Sarah|Esther|Grace|Mary|Margaret|Catherine|Rose|Ruth|Christine|Elizabeth|Jane|Florence|Agnes|Irene|Beatrice|Alice|Joyce|Josephine|Judith|Susan|Sylvia|Betty|Diana|Anne|Janet|Stella|Joan|Caroline|Mercy|Rebecca|Lydia|Lillian|Patricia|Sheila|Brenda|Anna|Doreen|Gloria|Gladys|Nancy|Martha|Evelyn|Faith|Lucy|Hellen|Winnie|Juliet|Emily|Monica|Victoria|Annet|Yvonne|Aisha|Barbara|Harriet|Sandra|Eunice|Dorothy|Joy|Jacqueline|Flavia|Olivia|Hope|Veronica|Edith|Rachael|Maria|Miriam|Rosemary|Mariam|Patience|Naomi|Sharon|Vivian|Pauline|Viola|Pamela|Angela|Peace|Cynthia|Maureen|Ritah|Judy|Eva|Charity|Lilian|Priscilla|Justine|Marie|Leah|Violet|Fatuma|Norah|Ann|Deborah|Asha|Tigist|Phiona|Chantal|Claudine|Jessica|Sophia|Rita|Regina|Claire|Solange|Valentine|Hilda|Khadija|Amina|Rehema|Gertrude|Suzan|Linda|Prossy|Bridget|Barbra|Racheal|Jackie|Diane|Nelly|Phoebe|Halima|Helen|Robina|Fiona|Olive|Immaculée|Clementine|Liliane|Aline|Sally|Lorna|Salome|Ester|Aster|Hirut|Maggie|Santa|Theresa|Vanessa|Faridah|Anita|Noeline|Natasha|Shakira|Laura|Abigail|Jackline|Claudette|Nadine|Angelique|Dorcas|Selina|Linet|Phyllis|Fatma|Magdalena|Neema|Genet|Abeba|Bizunesh|Emebet|Sara|Tsehay|Mildred|Cissy|Emma|Margret|Agatha|Winifred|Frances|Milly|Shamim|Tina|Prisca|Daisy|Tracy|Rhoda|Shakirah|Getrude|Jeannette|Madeleine|Jeanne|Françoise|Isabella|Lucia|Juliana|Doris|Teresa|Wendy|Stacy|Ivy|Teresia|Beth|Melissa|Zainab|Hawa|Janeth|Amane|Abebech|Meskerem|Worknesh|Angelina|Oliver|Jacinta|Lilly|Flora|Hanifa|Rosette|Carolyne|Philippa|Daphne|Leila|Sophie|Amanda|Sumaya|Yasmin|Rashida|Shadia',
        m: 'John|Joseph|David|James|Peter|Charles|Paul|Patrick|Daniel|Robert|Samuel|Richard|William|George|Moses|Emmanuel|Stephen|Francis|Michael|Julius|Henry|Simon|Vincent|Fred|Martin|Geoffrey|Godfrey|Andrew|Christopher|Edward|Philip|Anthony|Joshua|Benjamin|Isaac|Ali|Muhammad|Ronald|Wilson|Brian|Mohamed|Jean|Nicholas|Abraham|Lawrence|Solomon|Juma|Thomas|Bernard|Edwin|Alex|Mike|Gilbert|Alfred|Kenneth|Samson|Kevin|Timothy|Tesfaye|Gideon|Jimmy|Arthur|Sammy|Mark|Jackson|Tom|Ibrahim|Joel|Denis|Sam|Elijah|Amos|Jacob|Abel|Ernest|Allan|Frank|Abdul|Innocent|Ivan|Adam|Leonard|Jonathan|Felix|Frederick|Augustine|Hassan|Kennedy|Willy|Ben|Albert|Ahmed|Dennis|Boniface|Yusuf|Raphael|Evans|Duncan|Victor|Barnabas|Jeremiah|Chris|Gabriel|Micheal|Derrick|Dominic|Raymond|Nick|Nelson|Pius|Mustafa|Tadesse|Nathan|Geofrey|Maurice|Wilfred|Titus|Noah|Lucas|Matthew|Douglas|Salim|Joe|Fredrick|Gerald|Abdallah|Dan|Rogers|Augustin|Jean-Claude|Cyrus|Tony|Elias|Hussein|Omar|Rashid|Mathias|Elly|Phillip|Olivier|Aaron|Kelvin|Benedict|Ismail|Prosper|Alphonse|Silas|Reuben|Hillary|Eliud|Walter|Elisha|Justus|Jesse|Haruna|Bruno|Berhanu|Yohannes|Apollo|Arnold|Herbert|Mathew|Johnson|Hakim|Musa|Tonny|Justin|Louis|Dominique|Jean-Paul|Jason|Wesley|Ken|Ezekiel|Clement|Wycliffe|Suleiman|Amani|Ally|Said|Salum|Dawit|Mengistu|Teshome|Davis|Edgar|Karim|Yasin|André|Catullo|Micah|Boaz|Morris|Kipyegon|Simeon|Washington|Job|Humphrey|Antony|Vicent|Khamis|Rajab|Omary|Mikael|Caesar|Aggrey|Cornelius|Kassim|Livingstone|Umar|Bashir|Fahad|Eddy|Herman|Keith|Ashraf|Ethan|Benard|Pierre|Célestin',
        u: '',
        ff: 'Ali|Okello|Juma|Cheruiyot|Birungi|Kosgei|Rotich|Odhiambo|Korir|Otieno|Kariuki|Maina|Kibet|Ingabire|Chebet|Kirui|Koech|Bekele|Girma|Mukasa|Mugume|Wambui|Owino|Assefa|Wanjiru|Tanui|Kimani|Laizer|Abera|Onyango|Kiprop|Abebe|Musoke|Kayondo|Nsubuga|Lubega|Matovu|Chepng\'etich|Makokha|Chelimo|Kemboi|Kipruto|Kiptoo|Rono|Ouma|Mollel|Abdallah|Tarimo|Khamis|Alemu|Getachew|Kasule|Kayitesi|Uwamahoro|Hakizimana|Jepchirchir|Njoroge|Okoth|Ruto|Nderitu|Shah|Kebede|Abate|Mbabazi|Umuhoza|Kamanzi|Sibomana|Wanjiku|Chepchumba|Kiprotich|Yego|Kimutai|Biwott|Mussa|Odongo|Bukenya|Kavuma|Kizito|Mutesi|Umutoni|Uwera|Cherono|Njeri|Odinga|Chepkoech|Muthoni|Mutai|Kiplagat|Komen|Kipsang|Kiptum|Shang|Mbugua|Odera|Bett|Patel|Kamau|Khatib|Ameir|Mapunda|Divecha|Tadesse|Hailu|Gezahegn|Alemayehu|Aceng|Babirye|Aber|Kabugho|Namara|Kaggwa|Kirya|Lwanga|Lule|Kato|Makumbi|Muwonge|Uwineza|Mukeshimana|Uwamariya|Kagame|Nsabimana|Jepkosgei|Wainaina|Makuto|Chepngeno|Wahome|Barasa|Jepkemoi|Gitau|Moraa|Okumu|Leakey|Limo|Langat|Obama|Chepkwony|Kipketer|Adam|Omondi|Kigen|Oduor|Wafula|Karanja|Nyamai|Mgimwa|Issa|Salim|Mwinyi|Cheyo|Marwa|Rugambwa|Nyerere|Hamad|Mamo|Dibaba|Ayana|Melaku|Tola|Gizaw|Gudeta|Desta|Kiros|Mekonnen|Wolde|Haile|Woldemariam|Berhe|Zeleke|Hussein|Museveni|Asiimwe|Murungi|Akol|Sanyu|Anena|Zziwa|Kiwanuka|Muyanja|Byarugaba|Ssali|Kasirye|Semwanga|Wasswa|Jackson|Male|Kakooza|Mukiibi|Kazibwe|Wamala|Jemutai|Mutebi|Opolot|Baguma|Kibuuka|Isingoma|Butera|Umurungi|Uwanyirigira|Murekatete|Habyarimana|Bizimana|Rukundo|Nsanzimana|Shema|Kimenyi',
        fm: '',
        places: 'Mersa|Wolleka|Oyam|Riwo|Namayumba|Bukuya|Gogti|Tengeru|Ushirombo|Aw Bube|Shirazi|Idaga Hamus|Lubaga|Mahenge|Buwama|Werder|Biguli|Paje|Eburru|Bulki|Hawzen|Abole|Mudula|Gewane|Jassin|Jambiani|Baraton|Edaga Arbi|Miwani|Manyoni|Tarime|Harewa|Kenol|Buee|Kigombo|Mukaa|Wanguru|Ileret|Zalambessa|Chambani|Lasho|Geladin|Uvinza|Gatare|Adigale|Freweyni|Mustahīl|Katesh|Kaole|Matema|Machame|Tarcha|Azezo|Rwimiyaga|Bukungu|Kibaya|Msambweni|Ngudu|Sango Bay|Tora|Bitena|Halale|Wamura|Shinile|Mbamba Bay|Baqulo Sanyo|Mlolongo|Bobi|Mojo|Kibweni|Bwera|Dimbani|Dimeka|Rugaaga|Lafey|Karuma Falls|Mwanga|Fofa|Kibaoni|Fumba|Nkozi|Sembabule|Adilang|Paracho|Kercheche|Herageel|Jendele|Kibiro|Mugumu|Weldiya|Erer|Parombo|Koraro|Seleh Leha|Rhamu|Kizimkazi|Gidami|Bwejuu|Softu|Bububu|Atsbi|Wirgēsa|Kilingili|Usangi|Sheder|Kambiti|Kayonza|Ogembo|Bike|Mulu|Kigarama|Kibiito|Gish Abay|Malca Cerretti|Nzega|Hobicha Bada|Jaare|Almu|Welwel|Hargele|Kendwa|Kwanza|Bukumbi|Angama Mara|Derwonaji|Jezza',
    },
    southern_african: {
        f: 'Mary|Elizabeth|Margaret|Susan|Anna|Sarah|Linda|Michelle|Patricia|Sandra|Jessica|Amanda|Jane|Samantha|Karen|Catherine|Yvonne|Natasha|Esther|Helen|Louise|Nicole|Candice|Karin|Barbara|Grace|Precious|Marie|Rachel|Claire|Megan|Wendy|Frances|Sheila|Johanna|Florence|Judith|Monica|Emma|Anne|Ann|Maria|Christine|Denise|Faith|Joan|Ruth|Brenda|Leigh|Joyce|Robyn|Kathleen|Amy|Gladys|Agnes|Kate|Ingrid|Janet|Lauren|Rebecca|Bianca|Nicola|Virginia|Pamela|Angela|Caroline|Dorothy|Nadia|Refilwe|Naomi|Antoinette|Marlene|Irene|Monique|Diana|Jacqueline|Stephanie|Hannah|Vanessa|Melanie|Lydia|Laura|Mbali|Sylvia|Alice|Ellen|Olivia|Sharon|Nadine|Christina|Natalie|Carina|Elsie|Fiona|Heidi|Sophie|Priscilla|Carol|Dawn|Diane|Pauline|Marianne|Ina|Isabella|Jill|Kelly|Kirsten|Nozipho|Melissa|Mandisa|Annie|Valerie|Doreen|Tracy|Hazel|Jenny|Charlotte|Eileen|Ethel|Annette|Cindy|Constance|Deborah|Jade|Jenna|Rose|Lesley|Sophia|Ilse|Jana|Doris|Bertha|Judy|Dominique|Nomsa|Charmaine|Andrea|Michele|Beverley|Fatima|Carla|Lara|Helena|Charlene|Wilma|Dianne|Lucy|Edith|Mabel|Magdalena|Melinda|Abigail|Marguerite|Jeanne|Eva|Paula|Phyllis|Rosa|Sally|Sonja|Liesl|Helene|Taryn|Naledi|Hester|Marietjie|Leah|Zoe|Patience|Victoria|Busisiwe|Miriam|Lynn|Sue|Marjorie|Lilian|Juanita|Ashleigh|Liezel|Louisa|Olive|Gillian|Sara|Winnie|Ursula|Elsa|Jeanette|Annelie|Beverly|Elaine|Susanna|Erin|Heather|Angelique|Chloe|Clare|Cynthia|Dorothea|Lynette|Thandi|Pumla|Esmé|Adele|Petronella|Stella|Rika|Connie|Simone|Liza|Lorna|Maggie|Mariette|Marion|Maureen|Natalia|Shirley|Zanele|Penny|Nosipho|Glenda',
        m: 'John|David|Peter|Michael|William|George|Charles|Robert|James|Paul|Johannes|Andrew|Pieter|Richard|Johan|Daniel|Christopher|Patrick|Thomas|Jan|Mark|Arthur|Louis|Brian|Henry|Joseph|Edward|Ian|Chris|Willem|Hendrik|Jacobus|Stephen|François|Alan|Mike|Martin|Jonathan|Frederick|Ryan|Frank|Matthew|Jacques|Albert|Anthony|Andries|Justin|Kevin|Simon|Harry|Tony|Bernard|Neil|Benjamin|Ronald|Piet|Philip|Trevor|Gary|Francis|André|Alfred|Colin|Pierre|Vincent|Kenneth|Samuel|Grant|Gavin|Graham|Donald|Bruce|Lawrence|Jack|Norman|Jaco|Shaun|Anton|Ernest|Alexander|Godfrey|Nicholas|Sean|Victor|Wayne|Craig|Douglas|Moses|Emmanuel|Willie|Johann|Jason|Walter|Roy|Barry|Jacob|Dirk|Robin|Gerald|Allan|Dean|Denis|Christiaan|Gordon|Steve|Leon|Joe|Petrus|Isaac|Dennis|Abraham|Stephanus|Ben|Adrian|Bradley|Keith|Cecil|Hugh|Danie|Thabo|Malcolm|Raymond|Werner|Kyle|Herbert|Oliver|Timothy|Dan|Jeremy|Leonard|Guy|Sydney|Ashley|Gerhard|Neville|Marius|Wilhelm|Jimmy|Alex|Gert|Deon|Bill|Greg|Stuart|Luke|Cyril|Andre|Desmond|Nick|Roger|Brett|Derek|Dylan|Gareth|Dave|Clive|Sam|Edwin|Ivan|Hans|Gideon|Basil|Warren|Lionel|Stefan|Billy|Brandon|Geoffrey|Eddie|Gabriel|Nicolaas|Bob|Adam|Ernst|Fred|Frans|Juan|Ronnie|Adriaan|Wynand|Theo|Max|Sipho|Cameron|Edmund|Tim|Herman|Percy|Nico|Ray|Brendon|Reginald|Karl|Aubrey|Heinrich|Eugene|Johnny|Stephan|Nigel|Edgar|Glen|Owen|Felix|Marc|Calvin|Jannie|Wesley|Claude|Conrad|Don|Hennie|Tom|Ken|Hannes|Marco|Carel|Geoff|Vusi|Rudi|Julian',
        u: 'Jean|Lee|Jo|Ayanda|Jamie|Lindsay|Nicky|Shannon|Lebogang|Toni',
        ff: 'Smith|Williams|Botha|Steyn|Smit|Meyer|Jacobs|Murray|Swart|Coetzee|Muller|Pretorius|Louw|Roberts|Pienaar|Anderson|Marais|Brown|Adams|Lewis|Visser|Venter|Fourie|Olivier|Burger|Barnard|Harris|Kruger|Hendricks|Viljoen|Wilson|Cloete|Davids|Evans|Khumalo|Taylor|Scott|Robinson|Bekker|Phillips|Johnson|Kock|Prinsloo|Jones|Bosch|Morris|Davis|Erasmus|Banda|Mulenga|Theron|Wood|Joubert|Abrahams|Price|Hall|King|Jackson|Watson|Phiri|Nel|Swanepoel|Clark|Cooper|Matthews|Scholtz|Cohen|Dreyer|Moyo|Dlamini|Grobler|Kemp|Miller|Campbell|Martin|Green|Potgieter|Tshabalala|Naidoo|Ferguson|Basson|Malan|Jansen|Jonker|Gordon|Wessels|Alexander|Lombard|Engelbrecht|Moore|Liebenberg|Gray|Walker|Richardson|Davies|Thompson|White|Naudé|Neethling|Retief|Roos|Ross|Morgan|Reid|Stewart|Clarke|Mokoena|Petersen|Ndlovu|Loots|Nkosi|Young|Fraser|Hugo|Dube|Oosthuizen|Jordaan|Vorster|Brink|Schoeman|Lungu|Mandela|Baker|Booysen|Coetzer|Duncan|Bhengu|Zulu|Strydom|Spies|Ward|Ntuli|Ferreira|Bell|Hofmeyr|Mitchell|Tembo|Peters|Botes|Pillay|Edwards|Wright|Barker|Stevens|Gerber|Steenkamp|James|Barnes|Vermeulen|Uys|Armstrong|Hattingh|Cilliers|Postma|George|Strauss|Mulder|Andrews|Snyman|Ellis|Schmidt|Jennings|Hoffman|Joseph|Scheepers|Russell|Palmer|Pieterse|Bosman|Bezuidenhout|Johnston|Brits|Richards|Greyling|Lamprecht|Carter|Brand|Walters|Breytenbach|Rossouw|Ackermann|Cole|Kriel|Tucker|Cronje|Bennett|Jordan|Rose|Mofokeng|Kelly|Ncube|Terblanche|Barrett|Schultz|Oberholzer|Sibiya|Maree|Bester|Horn|Conradie|Mann|Paterson|Gwala|Paton|Parker|Malherbe|Nell|Thomson|Koch|Kirsten|Hill|Lawrence|Solomon|Krige|Webb|Cook|Greeff|Norton|Sithole|Graham',
        fm: '',
        places: 'Koopmansfontein|Kubung|Ralekgetho|Clynton|Schuinsrand|Hartbeesfontein|Memel|Coerney|Soekmekaar|Cintsa|Boschfontein|Seolwane|Beestekraal|Mambo|Troyeville|Marshalltown|Steynsrus|Riebeeckstad|Fontainebleau|Masukwane|Frere|Biesiesvlei|Bruma|Glaudina|Mogwalale|Magotlhwane|Mmokolodi|Menlo Park|Xhauga|Mhalapitsa|Heuwelsig|Chislehurston|Cheltondale|Xaxaba|Bodibe|Geysdorp|Joubertina|Makuta|Hawkins Estate|Klipriviersberg Estate|Matsiloje|Topisi|Leeu-Gamka|Molete|Kliprivier|Ngqeleni|Rayton|Madeira|Nasrec|Kildare|Turf Club|Elton Hill|Boesmansriviermond|Hamburg|Northern Acres|Dawn Park|Parkview|Piet Plessis|Komga|Uvongo|Makwate|Petervale|Brandvlei|Robelela|Modderspruit|Rotterdam|Elands Bay|Goodhouse|Papendorp|Jakkalsfontein|Gresswold|Tshokwe|Mosesetjane|Doornfontein|Buffelsbaai|Ramatlabama|Majwaneng|Rispark|Tloaneng|Balfour|Assagay|Anerley|Nqamakwe|Tubu|Florida|Bhekindoda|Hlobane|Mabalstad|Middeldrift|Laaste Hoop|Malotwana|Ritchie|Richmond|Florida Glen|Mount Ayliff|Mmashoro|Languedoc|Mogogelo|Rewlatch|Hutchinson|Harding|Klaarstroom|Zinniaville|Cookhouse|Lynnwood Manor|Dibeng|Rooiberg|Groutville|Ngwatsau|Loopspruit|Village Main|Lindley|Habu|Prince Alfred Hamlet|Moreomabele|Marobela|Libode|Ennerdale|Langebaanweg|Cloneen|Makwassie|Mayfair|Driekop|Port Edward|Klipfontein|Kestell|Avontuur|Themashanga|Atholl Gardens|City Deep|Tshokatshaa|Lyme Park|Gootau|Hermon|Louieville|Mpophomeni|Haarlem|Zoroga|Rheenendal|Goedverwacht|Charlestown|Robertsham|Kutuku|Vanwyksvlei|Eastcliff|Hammanskraal|Noordwyk|Motsentshe|East Hanahai|Elandslaagte|Highlands North|Kgari|Maryvale|Dalmanutha|Chesterville|Bryanston West|Alexandria|Wolwekraal|Koloti|Umgababa|Qabo|Nkange|Klarinet|Emmarentia|Lesseyton|Tseki|Lime Acres|Headlands|Victoria Bay|Alkmaar|Lefoko|Maboane|Friemersheim|Kew|Ludlow|Kyalami Estates|Ga-Kgapane|Zoutpansberg|Riebeek East|Arcadia|Finale|Fairway|Prinshof|Swartkops|Carlswald|Winklespruit|Eseldrift|Ottoshoop|Burgersdorp|Windsorton|Shiluvane|Ozwathini|Glückstadt|Shashe Bridge|Darnall|Strijdompark|Pniel|Maselspoort|Wittedrif|Marburg|Burnshill|Nababeep|Tonteldoos|Hlabisa|Marseilles|Rietvlei|Pearston|Aldara Park|Ncaang|Leliefontein|Onderstepoort|Eksteenfontein|Bonaero Park|Kalbaskraal|Ubombo|Broederstroom|Pinetown|Laudium|Omaweneno|Vivo',
    },
    medieval_european: {
        f: 'Elizabeth|Mary|Maria|Anne|Anna|Margaret|Catherine|Marie|Elisabeth|Catharina|Jane|Jeanne|Eleanor|Katherine|Marguerite|Margaretha|Frances|Alice|Johanna|Sarah|Agnes|Susanna|Louise|Barbara|Charlotte|Henrietta|Isabella|Magdalena|Alida|Sara|Françoise|Dorothy|Isabel|Christina|Petronella|Cornelia|Erzsébet|Ann|Blanche|Maud|Susan|Madeleine|Eleonore|Katharina|Elisabetta|Adriana|Geertruid|Beatrix|Martha|Katarzyna|Geertruydt|Aletta|Hester|Agatha|Margit|Katalin|Lucy|Philippa|Adeliza|Gertrude|Susannah|Gabrielle|Eleonora|Sophie|Laura|Elena|Marina|Jacoba|Margareta|Suzanna|Helena|Sophia|Eva|Borbála|Diana|Mathilde|Filippa|Ursula|Cecily|Penelope|Grace|Bridget|Aliénor|Éléonore|Élisabeth|Isabelle|Agnès|Guillemette|Antoinette|Mahaut|Julie|Adelheid|Hedwig|Dorothea|María|Sancha|Marietta|Agneta|Henriette|Theodora|Emmerentia|Aleida|Wilhelmina',
        m: 'John|William|Thomas|Robert|Henry|Richard|Jan|Edward|George|Jean|Giovanni|James|Francis|Charles|Jacob|Pieter|Johannes|Willem|Cornelis|Francesco|Pierre|Johann|Antonio|Samuel|François|János|Pietro|Alexander|Nicholas|Walter|Johan|Edmund|Roger|Peter|Nicolas|Louis|Jacques|Abraham|Girolamo|Ralph|Anthony|Guillaume|David|Joseph|Simon|Hendrik|Daniel|Adam|Andrea|Isaac|Bernard|Christopher|Hugh|Gerard|Antoine|Claude|Janez|Gerrit|Philip|Giacomo|Marco|Mikołaj|Humphrey|Hans|Michael|Adriaen|Domenico|Arthur|Gilbert|Philippe|Georg|Bartolomeo|Stanisław|Paul|Andrew|Paolo|Jacobus|Martin|Jacopo|Hendrick|István|Jakob|Giuseppe|Stephen|Friedrich|Herman|Matthew|Nathaniel|Alessandro|Adriaan|Dirk|Christoph|Nicolaes|Geoffrey|Arnold|Alvise|Nicolò|Frans|Dirck|Angelo|Carlo|Andrzej|Henri|Giorgio|Péter|Anton|Albert|Lorenzo|Miklós|Benjamin|Piotr|Vincenzo|Giulio|Paulus|Hugues|Gabriel|Frederik|Étienne|Andreas|Michel|Otto|Petrus|Matthias|Konrad|Heinrich|Michiel|Giles|Patrick|Caspar|Archibald|Luigi|Agostino|Bernardo|Andries|Leonard|Guy|Tommaso|Ferdinand|Ernst|Michele|Sebastiano|Matteo|Marino|Hugo|Joachim|Mihály|Nicolaas|Rowland|Maurice|Frederick|Anthonie|György|Jean-Baptiste|Gilles|Bernhard|Karel|Leonardo|René|Franz|Philipp|Hermann|Justus|Juan|Benedetto|Marcantonio|Giambattista|Claes|Lionel|Clement|Ambrose|Jonathan|Vincent|Sebastian|Bernardino|Federico|Cristoforo|Cornelius|Carel|Gervase|André|Martinus|Salomon|Reinier|Daniël|László|Ferenc|Oliver|Reginald|Marmaduke|Lewis|Raoul|Ludwig|Christoffel|Battista|Jakub|Govert|Bartholomew|Laurence|Tobias|Wilhelm|Elias|Wouter|Vittore|Daniele|Ludovico|Gerolamo|Gabriele|Bartholomeus|Lambert|Harmen|Guglielmo|Karl|Gottfried|Sigismund|Franc|Nikolaus|Theodor|Zaccaria|Arnoldus|Franciscus',
        u: 'Joan|Julian',
        ff: 'Howard|Stafford|Stewart|Grey|Neville|Berkeley|Stuart|Contarini|Smith|Browne|Parker|Williams|Talbot|Douglas|Morosini|Bruce|Stanley|Russell|Hamilton|Cecil|Seymour|Dolfin|White|Herbert|Hastings|Throckmorton|Carew|Lloyd|Hill|Campbell|Cornaro|Bicker|Cavendish|Rogers|Clarke|Wharton|Robinson|Owen|Bacon|Hyde|Hall|Willoughby|Spencer|Woodville|Stanhope|Taylor|Scott|Jones|Cotton|Parsons|Fairfax|Bertie|Gerard|Vincent|Grimani|Tudor|Newton|Thynne|Coke|Percy|Finch|Savage|Beaumont|Cooke|Vaughan|Long|Gonzaga|Dandolo|Barbaro|Corner|Berck|Johnson|More|Osborne|Harvey|Fortescue|Wright|Adams|Ward|Manners|Goring|Lewis|King|Lee|Littleton|Price|Strode|Martin|Rossi|Barbarigo|Giustinian|Cappello|Trip|Meerman|Hinlopen|Smythe|Beaufort|Mortimer|Sidney|Hungerford|Holland|Drake|Rich|Morley|Savile|Carey|Gawdy|Bowyer|Knight|Pelham|Delaval|Leigh|Bagot|Gradenigo|Bembo|Priuli|Reigersberg|Clifford|Wentworth|Norton|Sandys|Carter|Bayntun|Harris|Walker|North|Wyndham|Godolphin|Vernon|Barker|Shirley|Hay|Kennedy|Gordon|Marcello|Correr|Coymans|Villiers|Dudley|Knollys|Cooper|Collins|Coventry|Fanshawe|Lowther|Weston|Denton|Drury|Palmer|Newman|West|Basset|Harrison|Rous|Paston|Lister|Napier|Forbin|Sichelbein|Lindsay|Zeno|Mocenigo|Pisani|Giustiniani|Tarnowski|Backer|Cornwallis|Morgan|Compton|Middleton|Blount|Robartes|Wilson|Newport|Buller|Poyntz|Howe|Darcy|Baker|James|Thompson|Pierrepont|Cudworth|Moore|Wood|Forster|Bennet|Brooke|Byron|Yonge|Pitt|Waldegrave|Lawrence|Drummond|Leslie|Alberti|Badoer|Bragadin|Donato|Huygens|Groenendijk|Hondius|Fagel|Visscher|Gilbert|Markham|Pole|Calvert|Boyle|Anderson|Bromley|Croke|Wingfield|Jackson|Mainwaring|Reynolds|Fane|Holles|Popham|Phillips',
        fm: '',
        places: 'Dunsop Bridge|Annaghmore|Little Stoke|Coopersale|Greenodd|Bere Alston|Lundwood|Pattesley|Glenoe|Newtyle|Folkton|Strichen|Almeley|Barnett Brook|Larkton|Loggerheads|Howle|Mountnorris|Lower Penn|Killerby|Ogbourne St Andrew|Hazel Grove|Dalmuir|Manfield|Treforest|Killaloo|Astley Cross|Shiptonthorpe|Cherry Hinton|Sockburn|Luxborough|Waringstown|Dumbleton|Carrowdore|Twechar|Rostherne|Dunseverick|Priston|Ardentinny|Torrance|Groomsport|Kilmartin|Old Sodbury|Sproxton|Wallington|Ardboe|Bagley|Mazetown|Arden|Thackthwaite|Dinnington|Huncote|Halwell|Ardvasar|Charlton|Winton|Salt End|Blairhall|Harbottle|Sowerby|St Combs|Culworth|Lytchett Minster|Loughinisland|Allerston|Playford|Netley|East Stockwith|Norwood Green|Cadbury|Sykehouse|Currie|Breighton|Orton|Atticall|Furnace|Ballygowan|Boderwennack|Badgers Mount|Acton|Marsh Benham|East Langton|Cameley|Little Addington|Chesterton|Burneston|Startforth|Camblesforth|Burtonwood|Elvington|Doagh|Rhu|Richhill|Clonmore|Great Ashfield|Trematon|Hill Croome|Sutton Cheney|Castleside|Copston Magna|Binstead|Glenboig|Ahoghill|Claxton|Balbeggie|Dodworth|Marehill|Bradwell Abbey|Innellan|Keston|Ballymaguigan|East Whitburn|Foreglen|Gundleton|Hampton|Ackton|Felmingham|Ferrybridge|Farley Hill|Ravenscar|Hardington Mandeville|Potterton|Guardbridge|Stanpit|Balmirmer|Tixall|Flore|Donisthorpe|Chilton Foliat|Compton Beauchamp|Ballylinney|Boxley|Churchill|Oxton|Fordham|Mellor|St Catherine|Brenchley|Eamont Bridge|Werrington|Wombleton|Felbridge|Lynmouth|Pennan|Cartmel Fell|Ringsend|Causey Park Bridge|Notton|Bradpole|Cottesbrooke|Camelon|Tamlaght|Newton Arlosh|Challacombe|Silverdale|Langthorne|Great Wigborough|Mid Calder|Sculthorpe|Over Silton|Tullylish|Bedgebury Cross|Mockbeggar|Ardsley|Flexcombe|Cothelstone|Killinchy|Fladbury|Silkstone|Atwick|Nethy Bridge|Huish Champflower|Eakring|Meysey Hampton|Bradmore|Osbaldwick|Kirknewton|Deaf Hill|Poslingford|Aislaby|Eccleston|Tynewydd|Keshbridge|Huggate|Bannfoot|Hazeleigh|Wrightington Bar|Hepworth|Osgodby|Cliviger|Darmsden|Howwood|Welcombe|Wardle|Twynholm|Hannington|Parracombe|Middle Aston|East Marton|Twigworth|Garvestone|Itteringham|Newtownbutler|Bradfield Combust|Maguiresbridge|Gauldry|Sustead|Curland|Wenhaston|Nedging|Broxfield|Grimley|Chadwell|Bobbington|Ravenglass|Wilpshire|Uyeasound|Souldrop|Skipness|Aughafatten',
    },
};
// NAME_POOL END
// No exports here on purpose. This file has no imports either, so Lumiverse
// evaluates it as a classic script, and one export would make it a module and
// change how it loads. The checks drive it the way the host does: they run the
// built file against a stub spindle and watch what it writes.
